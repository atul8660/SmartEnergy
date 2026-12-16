import mongoose, { Schema, Types } from 'mongoose';

export interface IDeviceAssignment {
  _id: Types.ObjectId;
  device_id: Types.ObjectId;
  building_id: Types.ObjectId;
  floor_id: Types.ObjectId | null;
  zone_id: Types.ObjectId | null;
  effective_from: Date;
  effective_to: Date | null;
}

const deviceAssignmentSchema = new Schema<IDeviceAssignment>(
  {
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    floor_id: { type: Schema.Types.ObjectId, ref: 'Floor', default: null },
    zone_id: { type: Schema.Types.ObjectId, ref: 'Zone', default: null },
    effective_from: { type: Date, required: true },
    effective_to: { type: Date, default: null },
  },
  { collection: 'device_assignments' }
);

deviceAssignmentSchema.index({ device_id: 1, effective_from: -1 });

export const DeviceAssignment = mongoose.model<IDeviceAssignment>(
  'DeviceAssignment',
  deviceAssignmentSchema
);

export interface IMeterLink {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  parent_device_id: Types.ObjectId;
  child_device_id: Types.ObjectId;
  effective_from: Date;
  effective_to: Date | null;
}

const meterLinkSchema = new Schema<IMeterLink>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    parent_device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    child_device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    effective_from: { type: Date, required: true },
    effective_to: { type: Date, default: null },
  },
  { collection: 'meter_links' }
);

meterLinkSchema.index({ parent_device_id: 1, child_device_id: 1, effective_from: -1 });

export const MeterLink = mongoose.model<IMeterLink>('MeterLink', meterLinkSchema);

