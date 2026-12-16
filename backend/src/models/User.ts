import mongoose, { Schema, Types } from 'mongoose';

export type UserRole =
  | 'SYSTEM_ADMIN'
  | 'BUILDING_ADMIN'
  | 'FACILITY_MANAGER'
  | 'ENERGY_MANAGER';

export type UserStatus = 'PENDING' | 'ACTIVE' | 'DISABLED';

export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole | null;
  status: UserStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    password_hash: { type: String, required: true },
    role: {
      type: String,
      enum: ['SYSTEM_ADMIN', 'BUILDING_ADMIN', 'FACILITY_MANAGER', 'ENERGY_MANAGER', null],
      default: null,
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACTIVE', 'DISABLED'],
      default: 'PENDING',
      required: true,
    },
    version: { type: Number, default: 1, required: true },
  },
  {
    collection: 'users',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

userSchema.index({ status: 1, role: 1 });

export const User = mongoose.model<IUser>('User', userSchema);

