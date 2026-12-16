import mongoose, { Schema, Types } from 'mongoose';

export interface ISession {
  _id: Types.ObjectId;
  user_id: Types.ObjectId;
  refresh_hash: string;
  token_family: string;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
}

const sessionSchema = new Schema<ISession>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    refresh_hash: { type: String, required: true, unique: true },
    token_family: { type: String, required: true, index: true },
    expires_at: { type: Date, required: true },
    revoked_at: { type: Date, default: null },
  },
  {
    collection: 'sessions',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  }
);

export const Session = mongoose.model<ISession>('Session', sessionSchema);

