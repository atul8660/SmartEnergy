import mongoose, { Schema, Types } from 'mongoose';

export interface IZone {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  floor_id: Types.ObjectId;
  zone_name: string;
  zone_type: string;
  is_life_safety: boolean;
  capacity: number | null;
  status: 'ACTIVE' | 'ARCHIVED';
  created_at: Date;
  updated_at: Date;
}

const zoneSchema = new Schema<IZone>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    floor_id: { type: Schema.Types.ObjectId, ref: 'Floor', required: true },
    zone_name: { type: String, required: true, trim: true, maxlength: 120 },
    zone_type: { type: String, default: 'GENERAL', trim: true },
    is_life_safety: { type: Boolean, default: false, required: true },
    capacity: { type: Number, default: null },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
  },
  {
    collection: 'zones',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

zoneSchema.index({ floor_id: 1, zone_name: 1 }, { unique: true });

export const Zone = mongoose.model<IZone>('Zone', zoneSchema);

