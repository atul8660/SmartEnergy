import mongoose, { Schema, Types } from 'mongoose';

export interface IFloor {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  floor_name: string;
  floor_number: number;
  status: 'ACTIVE' | 'ARCHIVED';
  created_at: Date;
  updated_at: Date;
}

const floorSchema = new Schema<IFloor>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    floor_name: { type: String, required: true, trim: true, maxlength: 100 },
    floor_number: { type: Number, required: true },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
  },
  {
    collection: 'floors',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

floorSchema.index({ building_id: 1, floor_number: 1 }, { unique: true });

export const Floor = mongoose.model<IFloor>('Floor', floorSchema);

