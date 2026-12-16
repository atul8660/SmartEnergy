import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HydratedDocument, Types } from 'mongoose';
import { env } from '../config/env.js';
import { BuildingUser } from '../models/BuildingUser.js';
import { Device, IDevice } from '../models/Device.js';
import { IUser, User, UserRole } from '../models/User.js';
import { sha256 } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

export interface AuthContext {
  user: IUser;
  userId: Types.ObjectId;
  role: UserRole;
  assignedBuildingIds: Types.ObjectId[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      deviceAuth?: HydratedDocument<IDevice>;
    }
  }
}

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  typ: 'access';
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const token = authHeader.slice(7).trim();
    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(token, env.jwtAccessSecret) as AccessTokenPayload;
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired');
    }

    if (payload.typ !== 'access' || !payload.sub) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid token type');
    }

    const user = await User.findById(payload.sub);
    if (!user || user.status !== 'ACTIVE' || !user.role) {
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive or unauthorized');
    }

    const assignments = await BuildingUser.find({
      user_id: user._id,
      active: true,
    }).lean();

    req.auth = {
      user,
      userId: user._id,
      role: user.role,
      assignedBuildingIds: assignments.map((a) => a.building_id),
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.auth.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient role permissions'));
      return;
    }
    next();
  };
}

export function hasBuildingAccess(auth: AuthContext, buildingId: Types.ObjectId | string): boolean {
  const target = String(buildingId);
  return auth.assignedBuildingIds.some((id) => String(id) === target);
}

export function assertBuildingAccess(
  auth: AuthContext,
  buildingId: Types.ObjectId | string
): void {
  if (!hasBuildingAccess(auth, buildingId)) {
    throw new AppError(404, 'NOT_FOUND', 'Building not found or access not granted');
  }
}

export async function requireDeviceAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const deviceCode = req.header('x-device-id');
    const deviceKey = req.header('x-device-key');

    if (!deviceCode || !deviceKey) {
      throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Device credentials required');
    }

    const device = await Device.findOne({ device_code: deviceCode });
    if (!device || !device.credential_hash) {
      throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Invalid device credentials');
    }

    if (device.status === 'DISABLED' || device.status === 'ARCHIVED') {
      throw new AppError(403, 'DEVICE_DISABLED', 'Device ingestion is disabled or archived');
    }

    if (sha256(deviceKey) !== device.credential_hash) {
      throw new AppError(401, 'DEVICE_UNAUTHORIZED', 'Invalid device credentials');
    }

    req.deviceAuth = device;
    next();
  } catch (err) {
    next(err);
  }
}
