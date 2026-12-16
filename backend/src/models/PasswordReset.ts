import mongoose, { Schema, Types } from 'mongoose';

export interface IPasswordReset {
  _id: Types.ObjectId;
  user_id: Types.ObjectId;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
}

const passwordResetSchema = new Schema<IPasswordReset>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    token_hash: { type: String, required: true, unique: true },
    expires_at: { type: Date, required: true },
    used_at: { type: Date, default: null },
  },
  {
    collection: 'password_resets',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  }
);

export const PasswordReset = mongoose.model<IPasswordReset>(
  'PasswordReset',
  passwordResetSchema
);

