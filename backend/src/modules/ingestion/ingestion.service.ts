import mongoose, { HydratedDocument } from 'mongoose';
import { z } from 'zod';
import { withOptionalTransaction } from '../../config/database.js';
import { Device, IDevice } from '../../models/Device.js';
import {
  EnergyInterval,
  ReadingQuality,
  SensorReading,
  TelemetryMessage,
} from '../../models/Telemetry.js';
import { Alert } from '../../models/Operations.js';
import { AppError } from '../../utils/errors.js';
import { assertNoMongoOperators } from '../../utils/sanitize.js';

const METRIC_SPECS: Record<
  string,
  { units: string[]; min: number; max: number; flagMin?: number; flagMax?: number }
> = {
  power_kw: { units: ['kW'], min: 0, max: 50000 },
  energy_total_kwh: { units: ['kWh'], min: 0, max: 1_000_000_000 },
  energy_interval_kwh: { units: ['kWh'], min: 0, max: 50000 },
  temperature_c: { units: ['C', '°C'], min: -40, max: 85, flagMin: 0, flagMax: 50 },
  humidity_pct: { units: ['%'], min: 0, max: 100, flagMin: 5, flagMax: 95 },
  occupancy_state: { units: ['state', 'bool'], min: 0, max: 1 },
  occupancy_count: { units: ['count'], min: 0, max: 5000 },
  hvac_state: { units: ['state', 'bool'], min: 0, max: 1 },
  lighting_state: { units: ['state', 'bool'], min: 0, max: 1 },
  daylight_lux: { units: ['lux'], min: 0, max: 200000 },
};

export const telemetryPayloadSchema = z.object({
  messageId: z.string().trim().min(1).max(120),
  deviceId: z.string().trim().min(1).max(120),
  observedAt: z.string().min(1),
  source: z.string().optional(),
  readings: z
    .array(
      z.object({
        metric: z.string().trim().min(1).max(60),
        value: z.number().finite(),
        unit: z.string().trim().min(1).max(20),
      })
    )
    .min(1)
    .max(25),
});

export type TelemetryPayload = z.infer<typeof telemetryPayloadSchema>;

export interface IngestResult {
  status: 'ACCEPTED' | 'DUPLICATE';
  deviceCode: string;
  messageId: string;
  readingsStored: number;
  intervalsStored: number;
  sourceType: 'SIMULATED' | 'MEASURED';
}

export async function ingestTelemetry(
  device: IDevice,
  rawPayload: unknown
): Promise<IngestResult> {
  assertNoMongoOperators(rawPayload);
  const parsed = telemetryPayloadSchema.parse(rawPayload);

  // Enforce authenticated device identity (TC-17)
  if (parsed.deviceId !== device.device_code && parsed.deviceId !== String(device._id)) {
    throw new AppError(
      403,
      'DEVICE_IDENTITY_MISMATCH',
      'Payload deviceId does not match authenticated device'
    );
  }

  if (device.status === 'DISABLED' || device.status === 'ARCHIVED') {
    throw new AppError(403, 'DEVICE_DISABLED', 'Device is disabled or archived');
  }

  const observedAt = new Date(parsed.observedAt);
  if (Number.isNaN(observedAt.getTime())) {
    throw new AppError(422, 'INVALID_TIMESTAMP', 'observedAt must be a valid ISO 8601 timestamp');
  }

  // Reject unreasonable future timestamps (> 5 minutes ahead)
  const maxFutureMs = Date.now() + 5 * 60 * 1000;
  if (observedAt.getTime() > maxFutureMs) {
    throw new AppError(
      422,
      'FUTURE_TIMESTAMP',
      'observedAt cannot be more than 5 minutes in the future'
    );
  }

  // Validate every reading against supported metrics, units, and physical limits (TC-16)
  const validatedReadings: Array<{
    metric: string;
    value: number;
    unit: string;
    quality: ReadingQuality;
  }> = [];

  for (const r of parsed.readings) {
    const spec = METRIC_SPECS[r.metric];
    if (!spec) {
      throw new AppError(422, 'UNSUPPORTED_METRIC', `Unsupported metric: ${r.metric}`);
    }
    if (!spec.units.includes(r.unit)) {
      throw new AppError(
        422,
        'INVALID_UNIT',
        `Invalid unit ${r.unit} for metric ${r.metric}`
      );
    }

    const effectiveMin =
      r.metric === 'power_kw' && device.supports_signed_power ? -spec.max : spec.min;
    if (!Number.isFinite(r.value) || r.value < effectiveMin || r.value > spec.max) {
      throw new AppError(
        422,
        'VALUE_OUT_OF_RANGE',
        `Value ${r.value} out of acceptable range for ${r.metric}`
      );
    }

    let quality: ReadingQuality = 'VALID';
    if (
      (spec.flagMin !== undefined && r.value < spec.flagMin) ||
      (spec.flagMax !== undefined && r.value > spec.flagMax)
    ) {
      quality = 'FLAGGED_RANGE';
    }

    validatedReadings.push({
      metric: r.metric,
      value: r.value,
      unit: r.unit,
      quality,
    });
  }

  const receivedAt = new Date();
  // Source always derived from device registry, never trusted from client
  const sourceType = device.source_type;

  return withOptionalTransaction(async (session) => {
    // Idempotency check via unique (device_id, message_id)
    try {
      await TelemetryMessage.create(
        [
          {
            device_id: device._id,
            message_id: parsed.messageId,
            observed_at: observedAt,
            received_at: receivedAt,
            payload_version: 'v1',
          },
        ],
        { session: session ?? undefined }
      );
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: number }).code === 11000
      ) {
        return {
          status: 'DUPLICATE',
          deviceCode: device.device_code,
          messageId: parsed.messageId,
          readingsStored: 0,
          intervalsStored: 0,
          sourceType,
        };
      }
      throw err;
    }

    const readingDocs = validatedReadings.map((r) => ({
      device_id: device._id,
      building_id: device.building_id,
      floor_id: device.floor_id,
      zone_id: device.zone_id,
      message_id: parsed.messageId,
      metric: r.metric,
      reading_value: r.value,
      unit: r.unit,
      observed_at: observedAt,
      received_at: receivedAt,
      quality: r.quality,
      source_type: sourceType,
    }));

    await SensorReading.insertMany(readingDocs, { session: session ?? undefined });

    let intervalsStored = 0;

    // Derive energy_intervals cleanly
    const intervalReading = validatedReadings.find(
      (r) => r.metric === 'energy_interval_kwh'
    );
    const totalReading = validatedReadings.find(
      (r) => r.metric === 'energy_total_kwh'
    );
    const powerReading = validatedReadings.find((r) => r.metric === 'power_kw');

    if (intervalReading) {
      const startAt = new Date(observedAt.getTime() - 60 * 1000);
      await EnergyInterval.updateOne(
        { device_id: device._id, start_at: startAt, end_at: observedAt },
        {
          $setOnInsert: {
            device_id: device._id,
            building_id: device.building_id,
            floor_id: device.floor_id,
            zone_id: device.zone_id,
            meter_role: device.meter_role,
            start_at: startAt,
            end_at: observedAt,
            energy_kwh: mongoose.Types.Decimal128.fromString(
              intervalReading.value.toFixed(6)
            ),
            avg_power_kw: powerReading
              ? mongoose.Types.Decimal128.fromString(powerReading.value.toFixed(4))
              : null,
            quality: 'MEASURED',
            source_type: sourceType,
            segment_id: `${device.device_code}-seg-1`,
          },
        },
        { upsert: true, session: session ?? undefined }
      );
      intervalsStored += 1;
    } else if (totalReading) {
      const prev = await SensorReading.findOne({
        device_id: device._id,
        metric: 'energy_total_kwh',
        observed_at: { $lt: observedAt },
      })
        .sort({ observed_at: -1 })
        .session(session ?? null)
        .lean();

      if (prev) {
        const deltaHours =
          (observedAt.getTime() - new Date(prev.observed_at).getTime()) / 3600000;
        if (deltaHours > 0 && deltaHours <= 2) {
          const deltaKwh = totalReading.value - prev.reading_value;
          const isReset = deltaKwh < 0;

          // On counter reset (TC-21), mark crossing interval UNCERTAIN with 0 energy and new segment
          const prevInterval = await EnergyInterval.findOne({ device_id: device._id })
            .sort({ end_at: -1 })
            .session(session ?? null)
            .lean();
          const segmentIndex = prevInterval
            ? Number(prevInterval.segment_id.split('-seg-')[1] ?? 1) + (isReset ? 1 : 0)
            : 1;
          const segmentId = `${device.device_code}-seg-${segmentIndex}`;

          const storedKwh = isReset ? 0 : deltaKwh;
          const avgKw = isReset
            ? powerReading?.value ?? null
            : powerReading?.value ?? storedKwh / deltaHours;

          await EnergyInterval.updateOne(
            {
              device_id: device._id,
              start_at: new Date(prev.observed_at),
              end_at: observedAt,
            },
            {
              $setOnInsert: {
                device_id: device._id,
                building_id: device.building_id,
                floor_id: device.floor_id,
                zone_id: device.zone_id,
                meter_role: device.meter_role,
                start_at: new Date(prev.observed_at),
                end_at: observedAt,
                energy_kwh: mongoose.Types.Decimal128.fromString(storedKwh.toFixed(6)),
                avg_power_kw:
                  avgKw !== null
                    ? mongoose.Types.Decimal128.fromString(avgKw.toFixed(4))
                    : null,
                quality: isReset ? 'UNCERTAIN' : 'MEASURED',
                source_type: sourceType,
                segment_id: segmentId,
              },
            },
            { upsert: true, session: session ?? undefined }
          );
          intervalsStored += 1;

          if (isReset) {
            const fingerprint = `METER_RESET:${String(device.building_id)}:${String(device._id)}`;
            await Alert.updateOne(
              { fingerprint, status: { $in: ['OPEN', 'ACKNOWLEDGED'] } },
              {
                $setOnInsert: {
                  building_id: device.building_id,
                  device_id: device._id,
                  zone_id: device.zone_id,
                  type: 'METER_RESET',
                  category: 'DATA_QUALITY',
                  severity: 'WARNING',
                  title: `Counter reset detected on ${device.name}`,
                  description: `Cumulative counter decreased from ${prev.reading_value} kWh to ${totalReading.value} kWh. Crossing interval marked UNCERTAIN.`,
                  status: 'OPEN',
                  fingerprint,
                  evidence: {
                    previousKwh: prev.reading_value,
                    currentKwh: totalReading.value,
                    observedAt: observedAt.toISOString(),
                  },
                },
                $set: { last_seen: receivedAt },
                $inc: { occurrence_count: 1 },
              },
              { upsert: true, session: session ?? undefined }
            );
          }
        }
      }
    }

    // Update last_seen only if this reading is newer (out-of-order protection TC-18)
    const shouldAdvanceLastSeen =
      !device.last_seen || observedAt.getTime() >= device.last_seen.getTime();
    if (shouldAdvanceLastSeen) {
      await Device.updateOne(
        { _id: device._id },
        {
          $set: {
            last_seen: observedAt,
            status: 'ONLINE',
          },
        },
        { session: session ?? undefined }
      );
    }

    return {
      status: 'ACCEPTED',
      deviceCode: device.device_code,
      messageId: parsed.messageId,
      readingsStored: readingDocs.length,
      intervalsStored,
      sourceType,
    };
  });
}

export async function ingestHeartbeat(
  device: HydratedDocument<IDevice>,
  observedAt = new Date()
): Promise<{ deviceCode: string; status: string; lastSeen: Date }> {
  if (device.status === 'DISABLED' || device.status === 'ARCHIVED') {
    throw new AppError(403, 'DEVICE_DISABLED', 'Device is disabled or archived');
  }
  const shouldAdvance =
    !device.last_seen || observedAt.getTime() >= device.last_seen.getTime();
  if (shouldAdvance) {
    device.last_seen = observedAt;
    device.status = 'ONLINE';
    await device.save();
  }
  return {
    deviceCode: device.device_code,
    status: device.status,
    lastSeen: device.last_seen ?? observedAt,
  };
}
