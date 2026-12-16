import mongoose, { Schema, Types } from 'mongoose';

export type DeviceType =
  | 'SMART_METER'
  | 'SUBMETER'
  | 'TEMP_HUMIDITY_SENSOR'
  | 'OCCUPANCY_SENSOR'
  | 'HVAC_MONITOR'
  | 'LIGHTING_MONITOR';

export type SourceType = 'SIMULATED' | 'MEASURED';
export type DeviceStatus = 'PENDING' | 'ONLINE' | 'OFFLINE' | 'DISABLED' | 'ARCHIVED';

export interface IDevice {
  _id: Types.ObjectId;
  device_code: string;
  building_id: Types.ObjectId;
  floor_id: Types.ObjectId | null;
  zone_id: Types.ObjectId | null;
  name: string;
  device_type: DeviceType;
  meter_role: 'MAIN' | 'SUBMETER' | 'NONE';
  source_type: SourceType;
  status: DeviceStatus;
  command_capable: boolean;
  commissioned: boolean;
  is_emergency_egress: boolean;
  supports_signed_power: boolean;
  credential_hash: string | null;
  installation_date: Date;
  last_seen: Date | null;
  created_at: Date;
  updated_at: Date;
}

const deviceSchema = new Schema<IDevice>(
  {
    device_code: { type: String, required: true, unique: true, trim: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    floor_id: { type: Schema.Types.ObjectId, ref: 'Floor', default: null },
    zone_id: { type: Schema.Types.ObjectId, ref: 'Zone', default: null },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    device_type: {
      type: String,
      enum: [
        'SMART_METER',
        'SUBMETER',
        'TEMP_HUMIDITY_SENSOR',
        'OCCUPANCY_SENSOR',
        'HVAC_MONITOR',
        'LIGHTING_MONITOR',
      ],
      required: true,
    },
    meter_role: {
      type: String,
      enum: ['MAIN', 'SUBMETER', 'NONE'],
      default: 'NONE',
      required: true,
    },
    source_type: {
      type: String,
      enum: ['SIMULATED', 'MEASURED'],
      default: 'SIMULATED',
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ONLINE', 'OFFLINE', 'DISABLED', 'ARCHIVED'],
      default: 'PENDING',
      required: true,
    },
    command_capable: { type: Boolean, default: false, required: true },
    commissioned: { type: Boolean, default: false, required: true },
    is_emergency_egress: { type: Boolean, default: false, required: true },
    supports_signed_power: { type: Boolean, default: false, required: true },
    credential_hash: { type: String, default: null },
    installation_date: { type: Date, default: () => new Date(), required: true },
    last_seen: { type: Date, default: null },
  },
  {
    collection: 'devices',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

deviceSchema.index({ building_id: 1, status: 1, device_type: 1 });

export const Device = mongoose.model<IDevice>('Device', deviceSchema);

