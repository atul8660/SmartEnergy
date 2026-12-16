import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { Building } from '../../models/Building.js';
import { Device } from '../../models/Device.js';
import { DeviceAssignment, MeterLink } from '../../models/DeviceAssignment.js';
import { Floor } from '../../models/Floor.js';
import { SensorReading } from '../../models/Telemetry.js';
import { Zone } from '../../models/Zone.js';
import {
  assertBuildingAccess,
  requireAuth,
  requireRoles,
} from '../../middleware/auth.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { recordAuditEvent } from '../../utils/audit.js';
import { generateOpaqueToken, sha256 } from '../../utils/crypto.js';
import { AppError, isValidObjectIdString } from '../../utils/errors.js';
import { resolveBuilding, resolveDevice } from '../../utils/resolveIds.js';
import { assertNoMongoOperators } from '../../utils/sanitize.js';

export const devicesRouter = Router();
devicesRouter.use(requireAuth);

const createDeviceSchema = z.object({
  deviceCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,40}$/)
    .optional(),
  buildingId: z.string().min(1),
  floorId: z.string().nullable().optional(),
  zoneId: z.string().nullable().optional(),
  name: z.string().trim().min(2).max(140),
  type: z.enum([
    'SMART_METER',
    'SUBMETER',
    'TEMP_HUMIDITY_SENSOR',
    'OCCUPANCY_SENSOR',
    'HVAC_MONITOR',
    'LIGHTING_MONITOR',
  ]),
  meterRole: z.enum(['MAIN', 'SUBMETER', 'NONE']).optional(),
  sourceType: z.enum(['SIMULATED', 'MEASURED']).default('SIMULATED'),
  commandCapable: z.boolean().optional(),
  isEmergencyEgress: z.boolean().optional(),
  parentDeviceId: z.string().nullable().optional(),
});

async function validatePlacement(
  buildingId: Types.ObjectId,
  floorId?: string | null,
  zoneId?: string | null
): Promise<{ floorObjId: Types.ObjectId | null; zoneObjId: Types.ObjectId | null }> {
  let floorObjId: Types.ObjectId | null = null;
  let zoneObjId: Types.ObjectId | null = null;

  if (floorId) {
    if (!isValidObjectIdString(floorId)) {
      throw new AppError(400, 'INVALID_FLOOR', 'Invalid floorId');
    }
    const floor = await Floor.findById(floorId);
    if (!floor || String(floor.building_id) !== String(buildingId)) {
      throw new AppError(
        422,
        'HIERARCHY_MISMATCH',
        'Floor does not belong to the specified building'
      );
    }
    if (floor.status === 'ARCHIVED') {
      throw new AppError(409, 'FLOOR_ARCHIVED', 'Cannot assign device to archived floor');
    }
    floorObjId = floor._id;
  }

  if (zoneId) {
    if (!isValidObjectIdString(zoneId)) {
      throw new AppError(400, 'INVALID_ZONE', 'Invalid zoneId');
    }
    const zone = await Zone.findById(zoneId);
    if (!zone || String(zone.building_id) !== String(buildingId)) {
      throw new AppError(
        422,
        'HIERARCHY_MISMATCH',
        'Zone does not belong to the specified building'
      );
    }
    if (floorObjId && String(zone.floor_id) !== String(floorObjId)) {
      throw new AppError(
        422,
        'HIERARCHY_MISMATCH',
        'Zone does not belong to the specified floor'
      );
    }
    if (zone.status === 'ARCHIVED') {
      throw new AppError(409, 'ZONE_ARCHIVED', 'Cannot assign device to archived zone');
    }
    floorObjId = floorObjId ?? zone.floor_id;
    zoneObjId = zone._id;
  }

  return { floorObjId, zoneObjId };
}

devicesRouter.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const filter: Record<string, unknown> = {
      building_id: { $in: auth.assignedBuildingIds },
    };

    if (typeof req.query.buildingId === 'string' && req.query.buildingId) {
      const b = await resolveBuilding(req.query.buildingId);
      assertBuildingAccess(auth, b._id);
      filter.building_id = b._id;
    }

    if (typeof req.query.type === 'string' && req.query.type) {
      filter.device_type = req.query.type;
    }
    if (typeof req.query.status === 'string' && req.query.status) {
      filter.status = req.query.status;
    } else if (req.query.includeArchived !== 'true') {
      filter.status = { $ne: 'ARCHIVED' };
    }

    const limit = Math.min(Math.max(Number(req.query.limit ?? 200), 1), 500);
    const devices = await Device.find(filter)
      .select('-credential_hash')
      .sort({ device_code: 1 })
      .limit(limit)
      .lean();

    const [buildings, floors, zones] = await Promise.all([
      Building.find({ _id: { $in: devices.map((d) => d.building_id) } }).lean(),
      Floor.find({ _id: { $in: devices.map((d) => d.floor_id).filter(Boolean) } }).lean(),
      Zone.find({ _id: { $in: devices.map((d) => d.zone_id).filter(Boolean) } }).lean(),
    ]);
    const bMap = new Map(buildings.map((b) => [String(b._id), b]));
    const fMap = new Map(floors.map((f) => [String(f._id), f]));
    const zMap = new Map(zones.map((z) => [String(z._id), z]));

    return sendSuccess(req, res, {
      items: devices.map((d) => {
        const b = bMap.get(String(d.building_id));
        const f = d.floor_id ? fMap.get(String(d.floor_id)) : null;
        const z = d.zone_id ? zMap.get(String(d.zone_id)) : null;
        return {
          id: String(d._id),
          deviceCode: d.device_code,
          buildingId: String(d.building_id),
          buildingCode: b?.building_code ?? null,
          floorId: d.floor_id ? String(d.floor_id) : null,
          floorName: f?.floor_name ?? null,
          zoneId: d.zone_id ? String(d.zone_id) : null,
          zoneName: z?.zone_name ?? null,
          name: d.name,
          type: d.device_type,
          meterRole: d.meter_role,
          sourceType: d.source_type,
          status: d.status,
          commandCapable: d.command_capable,
          commissioned: d.commissioned,
          isEmergencyEgress: d.is_emergency_egress,
          lastSeen: d.last_seen,
          installationDate: d.installation_date,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

devicesRouter.post(
  '/',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      const parsed = createDeviceSchema.parse(req.body);
      const auth = req.auth!;

      const building = await resolveBuilding(parsed.buildingId);
      assertBuildingAccess(auth, building._id);
      if (building.status === 'ARCHIVED') {
        throw new AppError(409, 'BUILDING_ARCHIVED', 'Cannot register device in an archived building');
      }

      const { floorObjId, zoneObjId } = await validatePlacement(
        building._id,
        parsed.floorId,
        parsed.zoneId
      );

      const count = await Device.countDocuments();
      const deviceCode = parsed.deviceCode ?? `dev-${100 + count + 1}`;
      const meterRole =
        parsed.meterRole ??
        (parsed.type === 'SMART_METER'
          ? 'MAIN'
          : parsed.type === 'SUBMETER'
            ? 'SUBMETER'
            : 'NONE');

      // Initial software release keeps physical commissioning disabled by default
      const device = await Device.create({
        device_code: deviceCode,
        building_id: building._id,
        floor_id: floorObjId,
        zone_id: zoneObjId,
        name: parsed.name,
        device_type: parsed.type,
        meter_role: meterRole,
        source_type: parsed.sourceType,
        status: 'PENDING',
        command_capable: parsed.commandCapable ?? false,
        commissioned: false,
        is_emergency_egress: parsed.isEmergencyEgress ?? false,
        credential_hash: null,
      });

      await DeviceAssignment.create({
        device_id: device._id,
        building_id: building._id,
        floor_id: floorObjId,
        zone_id: zoneObjId,
        effective_from: new Date(),
        effective_to: null,
      });

      if (parsed.parentDeviceId) {
        const parent = await resolveDevice(parsed.parentDeviceId);
        if (String(parent.building_id) !== String(building._id)) {
          throw new AppError(422, 'HIERARCHY_MISMATCH', 'Parent meter must belong to the same building');
        }
        if (String(parent._id) === String(device._id)) {
          throw new AppError(422, 'CYCLE_DETECTED', 'Meter cannot be its own parent');
        }
        await MeterLink.create({
          building_id: building._id,
          parent_device_id: parent._id,
          child_device_id: device._id,
          effective_from: new Date(),
          effective_to: null,
        });
      }

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(auth.userId),
        buildingId: building._id,
        action: 'DEVICE_REGISTERED',
        resourceType: 'DEVICE',
        resourceId: String(device._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: {
          deviceCode: device.device_code,
          type: device.device_type,
          sourceType: device.source_type,
        },
      });

      return sendSuccess(
        req,
        res,
        {
          id: String(device._id),
          deviceCode: device.device_code,
          buildingId: String(device.building_id),
          floorId: device.floor_id ? String(device.floor_id) : null,
          zoneId: device.zone_id ? String(device.zone_id) : null,
          name: device.name,
          type: device.device_type,
          meterRole: device.meter_role,
          sourceType: device.source_type,
          status: device.status,
          commissioned: device.commissioned,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

devicesRouter.get('/:id', async (req, res, next) => {
  try {
    const device = await resolveDevice(req.params.id);
    assertBuildingAccess(req.auth!, device.building_id);

    const [assignments, latestReadings] = await Promise.all([
      DeviceAssignment.find({ device_id: device._id }).sort({ effective_from: -1 }).lean(),
      SensorReading.find({ device_id: device._id })
        .sort({ observed_at: -1 })
        .limit(20)
        .lean(),
    ]);

    return sendSuccess(req, res, {
      id: String(device._id),
      deviceCode: device.device_code,
      buildingId: String(device.building_id),
      floorId: device.floor_id ? String(device.floor_id) : null,
      zoneId: device.zone_id ? String(device.zone_id) : null,
      name: device.name,
      type: device.device_type,
      meterRole: device.meter_role,
      sourceType: device.source_type,
      status: device.status,
      commandCapable: device.command_capable,
      commissioned: device.commissioned,
      isEmergencyEgress: device.is_emergency_egress,
      hasCredentials: Boolean(device.credential_hash),
      lastSeen: device.last_seen,
      installationDate: device.installation_date,
      assignments: assignments.map((a) => ({
        floorId: a.floor_id ? String(a.floor_id) : null,
        zoneId: a.zone_id ? String(a.zone_id) : null,
        effectiveFrom: a.effective_from,
        effectiveTo: a.effective_to,
      })),
      recentReadings: latestReadings.map((r) => ({
        metric: r.metric,
        value: r.reading_value,
        unit: r.unit,
        observedAt: r.observed_at,
        quality: r.quality,
        sourceType: r.source_type,
      })),
    });
  } catch (err) {
    next(err);
  }
});

const updateDeviceSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  floorId: z.string().nullable().optional(),
  zoneId: z.string().nullable().optional(),
  status: z.enum(['ONLINE', 'OFFLINE', 'DISABLED', 'ARCHIVED']).optional(),
});

devicesRouter.put(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      const device = await resolveDevice(req.params.id);
      assertBuildingAccess(req.auth!, device.building_id);

      const parsed = updateDeviceSchema.parse(req.body);
      if (parsed.name !== undefined) device.name = parsed.name;

      if (parsed.floorId !== undefined || parsed.zoneId !== undefined) {
        const { floorObjId, zoneObjId } = await validatePlacement(
          device.building_id,
          parsed.floorId ?? (device.floor_id ? String(device.floor_id) : null),
          parsed.zoneId !== undefined
            ? parsed.zoneId
            : device.zone_id
              ? String(device.zone_id)
              : null
        );
        const now = new Date();
        await DeviceAssignment.updateMany(
          { device_id: device._id, effective_to: null },
          { $set: { effective_to: now } }
        );
        await DeviceAssignment.create({
          device_id: device._id,
          building_id: device.building_id,
          floor_id: floorObjId,
          zone_id: zoneObjId,
          effective_from: now,
          effective_to: null,
        });
        device.floor_id = floorObjId;
        device.zone_id = zoneObjId;
      }

      if (parsed.status !== undefined) {
        device.status = parsed.status;
      }

      await device.save();

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: device.building_id,
        action: 'DEVICE_UPDATED',
        resourceType: 'DEVICE',
        resourceId: String(device._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { status: device.status, name: device.name },
      });

      return sendSuccess(req, res, {
        id: String(device._id),
        deviceCode: device.device_code,
        name: device.name,
        status: device.status,
        floorId: device.floor_id ? String(device.floor_id) : null,
        zoneId: device.zone_id ? String(device.zone_id) : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

devicesRouter.delete(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      const device = await resolveDevice(req.params.id);
      assertBuildingAccess(req.auth!, device.building_id);

      device.status = req.query.disable === 'true' ? 'DISABLED' : 'ARCHIVED';
      await device.save();

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: device.building_id,
        action: device.status === 'DISABLED' ? 'DEVICE_DISABLED' : 'DEVICE_ARCHIVED',
        resourceType: 'DEVICE',
        resourceId: String(device._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { deviceCode: device.device_code, status: device.status },
      });

      return sendSuccess(req, res, {
        id: String(device._id),
        deviceCode: device.device_code,
        status: device.status,
      });
    } catch (err) {
      next(err);
    }
  }
);

devicesRouter.post(
  '/:id/credentials/rotate',
  requireRoles('SYSTEM_ADMIN'),
  async (req, res, next) => {
    try {
      const device = await resolveDevice(req.params.id);
      assertBuildingAccess(req.auth!, device.building_id);

      const newSecret = generateOpaqueToken(24);
      device.credential_hash = sha256(newSecret);
      await device.save();

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: device.building_id,
        action: 'DEVICE_CREDENTIALS_ROTATED',
        resourceType: 'DEVICE',
        resourceId: String(device._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { deviceCode: device.device_code, rotated: true },
      });

      return sendSuccess(req, res, {
        deviceId: String(device._id),
        deviceCode: device.device_code,
        deviceKey: newSecret,
        note: 'Store this credential securely; it will not be shown again.',
      });
    } catch (err) {
      next(err);
    }
  }
);

devicesRouter.get('/:id/readings', async (req, res, next) => {
  try {
    const device = await resolveDevice(req.params.id);
    assertBuildingAccess(req.auth!, device.building_id);

    const filter: Record<string, unknown> = { device_id: device._id };
    if (typeof req.query.metric === 'string' && req.query.metric) {
      filter.metric = req.query.metric;
    }

    if (typeof req.query.start === 'string' || typeof req.query.end === 'string') {
      const range: Record<string, Date> = {};
      if (typeof req.query.start === 'string') {
        const d = new Date(req.query.start);
        if (Number.isNaN(d.getTime())) throw new AppError(400, 'INVALID_DATE', 'Invalid start date');
        range.$gte = d;
      }
      if (typeof req.query.end === 'string') {
        const d = new Date(req.query.end);
        if (Number.isNaN(d.getTime())) throw new AppError(400, 'INVALID_DATE', 'Invalid end date');
        range.$lt = d;
      }
      filter.observed_at = range;
    }

    const limit = Math.min(Math.max(Number(req.query.limit ?? 100), 1), 500);
    const readings = await SensorReading.find(filter)
      .sort({ observed_at: -1 })
      .limit(limit)
      .lean();

    return sendSuccess(req, res, {
      deviceCode: device.device_code,
      items: readings.map((r) => ({
        id: String(r._id),
        messageId: r.message_id,
        metric: r.metric,
        value: r.reading_value,
        unit: r.unit,
        observedAt: r.observed_at,
        receivedAt: r.received_at,
        quality: r.quality,
        sourceType: r.source_type,
      })),
    });
  } catch (err) {
    next(err);
  }
});

