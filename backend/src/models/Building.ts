import mongoose, { Schema, Types } from 'mongoose';

export type BuildingStatus = 'ACTIVE' | 'ARCHIVED';

export interface IBuildingSettings {
  working_hours_start: string;
  working_hours_end: string;
  working_days: number[];
  base_load_kw: number;
  spike_threshold_kw: number;
  comfort_temp_min_c: number;
  comfort_temp_max_c: number;
  inactivity_delay_minutes: number;
  default_dashboard_period: 'today' | '7d' | '30d';
  notifications_in_app: boolean;
}

export interface IBuilding {
  _id: Types.ObjectId;
  building_code: string;
  building_name: string;
  address: string;
  building_type: string;
  timezone: string;
  status: BuildingStatus;
  settings: IBuildingSettings;
  created_at: Date;
  updated_at: Date;
}

const buildingSchema = new Schema<IBuilding>(
  {
    building_code: { type: String, required: true, unique: true, trim: true },
    building_name: { type: String, required: true, trim: true, maxlength: 160 },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    building_type: { type: String, required: true, trim: true, maxlength: 80 },
    timezone: { type: String, required: true, default: 'UTC' },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
    settings: {
      working_hours_start: { type: String, default: '08:00' },
      working_hours_end: { type: String, default: '19:00' },
      working_days: { type: [Number], default: [1, 2, 3, 4, 5] },
      base_load_kw: { type: Number, default: 18 },
      spike_threshold_kw: { type: Number, default: 65 },
      comfort_temp_min_c: { type: Number, default: 21 },
      comfort_temp_max_c: { type: Number, default: 25.5 },
      inactivity_delay_minutes: { type: Number, default: 15 },
      default_dashboard_period: {
        type: String,
        enum: ['today', '7d', '30d'],
        default: 'today',
      },
      notifications_in_app: { type: Boolean, default: true },
    },
  },
  {
    collection: 'buildings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

export const Building = mongoose.model<IBuilding>('Building', buildingSchema);

