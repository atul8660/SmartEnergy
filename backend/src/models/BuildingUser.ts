import mongoose, { Schema, Types } from 'mongoose';

export interface IBuildingUser {
  _id: Types.ObjectId;
  user_id: Types.ObjectId;
  building_id: Types.ObjectId;
  granted_by: Types.ObjectId;
  granted_at: Date;
  active: boolean;
}

const buildingUserSchema = new Schema<IBuildingUser>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    granted_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    granted_at: { type: Date, default: () => new Date(), required: true },
    active: { type: Boolean, default: true, required: true },
  },
  { collection: 'building_users' }
);

buildingUserSchema.index({ user_id: 1, building_id: 1 }, { unique: true });
buildingUserSchema.index({ building_id: 1, active: 1 });

export const BuildingUser = mongoose.model<IBuildingUser>('BuildingUser', buildingUserSchema);

