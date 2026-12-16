import mongoose, { Schema, Types } from 'mongoose';

export interface ITelemetryMessage {
  _id: Types.ObjectId;
  device_id: Types.ObjectId;
  message_id: string;
  observed_at: Date;
  received_at: Date;
  payload_version: string;
}

const telemetryMessageSchema = new Schema<ITelemetryMessage>(
  {
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    message_id: { type: String, required: true, trim: true },
    observed_at: { type: Date, required: true },
    received_at: { type: Date, default: () => new Date(), required: true },
    payload_version: { type: String, default: 'v1', required: true },
  },
  { collection: 'telemetry_messages' }
);

telemetryMessageSchema.index({ device_id: 1, message_id: 1 }, { unique: true });

export const TelemetryMessage = mongoose.model<ITelemetryMessage>(
  'TelemetryMessage',
  telemetryMessageSchema
);

export type ReadingQuality = 'VALID' | 'FLAGGED_RANGE' | 'UNCERTAIN' | 'STALE';

export interface ISensorReading {
  _id: Types.ObjectId;
  device_id: Types.ObjectId;
  building_id: Types.ObjectId;
  floor_id: Types.ObjectId | null;
  zone_id: Types.ObjectId | null;
  message_id: string;
  metric: string;
  reading_value: number;
  unit: string;
  observed_at: Date;
  received_at: Date;
  quality: ReadingQuality;
  source_type: 'SIMULATED' | 'MEASURED';
}

const sensorReadingSchema = new Schema<ISensorReading>(
  {
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    floor_id: { type: Schema.Types.ObjectId, ref: 'Floor', default: null },
    zone_id: { type: Schema.Types.ObjectId, ref: 'Zone', default: null },
    message_id: { type: String, required: true },
    metric: { type: String, required: true },
    reading_value: { type: Number, required: true },
    unit: { type: String, required: true },
    observed_at: { type: Date, required: true },
    received_at: { type: Date, default: () => new Date(), required: true },
    quality: {
      type: String,
      enum: ['VALID', 'FLAGGED_RANGE', 'UNCERTAIN', 'STALE'],
      default: 'VALID',
      required: true,
    },
    source_type: {
      type: String,
      enum: ['SIMULATED', 'MEASURED'],
      default: 'SIMULATED',
      required: true,
    },
  },
  { collection: 'sensor_readings' }
);

sensorReadingSchema.index({ device_id: 1, observed_at: -1 });
sensorReadingSchema.index({ metric: 1, observed_at: -1 });
sensorReadingSchema.index({ building_id: 1, metric: 1, observed_at: -1 });

export const SensorReading = mongoose.model<ISensorReading>(
  'SensorReading',
  sensorReadingSchema
);

export type IntervalQuality = 'MEASURED' | 'ESTIMATED' | 'UNCERTAIN';

export interface IEnergyInterval {
  _id: Types.ObjectId;
  device_id: Types.ObjectId;
  building_id: Types.ObjectId;
  floor_id: Types.ObjectId | null;
  zone_id: Types.ObjectId | null;
  meter_role: 'MAIN' | 'SUBMETER' | 'NONE';
  start_at: Date;
  end_at: Date;
  energy_kwh: mongoose.Types.Decimal128;
  avg_power_kw: mongoose.Types.Decimal128 | null;
  quality: IntervalQuality;
  source_type: 'SIMULATED' | 'MEASURED';
  segment_id: string;
}

const energyIntervalSchema = new Schema<IEnergyInterval>(
  {
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    floor_id: { type: Schema.Types.ObjectId, ref: 'Floor', default: null },
    zone_id: { type: Schema.Types.ObjectId, ref: 'Zone', default: null },
    meter_role: {
      type: String,
      enum: ['MAIN', 'SUBMETER', 'NONE'],
      default: 'NONE',
      required: true,
    },
    start_at: { type: Date, required: true },
    end_at: { type: Date, required: true },
    energy_kwh: { type: Schema.Types.Decimal128, required: true },
    avg_power_kw: { type: Schema.Types.Decimal128, default: null },
    quality: {
      type: String,
      enum: ['MEASURED', 'ESTIMATED', 'UNCERTAIN'],
      default: 'MEASURED',
      required: true,
    },
    source_type: {
      type: String,
      enum: ['SIMULATED', 'MEASURED'],
      default: 'SIMULATED',
      required: true,
    },
    segment_id: { type: String, required: true },
  },
  { collection: 'energy_intervals' }
);

energyIntervalSchema.index({ device_id: 1, start_at: 1, end_at: 1 }, { unique: true });
energyIntervalSchema.index({ building_id: 1, start_at: 1 });

export const EnergyInterval = mongoose.model<IEnergyInterval>(
  'EnergyInterval',
  energyIntervalSchema
);

