import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { Building } from '../../models/Building.js';
import { BuildingUser } from '../../models/BuildingUser.js';
import { PasswordReset } from '../../models/PasswordReset.js';
import { Session } from '../../models/Session.js';
import { User, UserRole } from '../../models/User.js';
import { requireAuth } from '../../middleware/auth.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { recordAuditEvent } from '../../utils/audit.js';
import { generateOpaqueToken, sha256 } from '../../utils/crypto.js';
import { AppError } from '../../utils/errors.js';
import { assertNoMongoOperators } from '../../utils/sanitize.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(512),
});

const forgotSchema = z.object({
  email: z.string().trim().email().max(254),
});

const resetSchema = z.object({
  token: z.string().min(16).max(512),
  newPassword: z.string().min(8).max(128),
});

function signAccessToken(userId: string, role: UserRole): string {
  return jwt.sign({ sub: userId, role, typ: 'access' }, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessTtlSeconds,
  });
}

async function getPermittedBuildings(userId: unknown) {
  const links = await BuildingUser.find({ user_id: userId, active: true }).lean();
  const buildingIds = links.map((l) => l.building_id);
  const buildings = await Building.find({
    _id: { $in: buildingIds },
    status: 'ACTIVE',
  })
    .select('_id building_code building_name building_type timezone status settings')
    .sort({ building_code: 1 })
    .lean();
  return buildings.map((b) => ({
    id: String(b._id),
    buildingCode: b.building_code,
    name: b.building_name,
    type: b.building_type,
    timezone: b.timezone,
    status: b.status,
    settings: b.settings,
  }));
}

authRouter.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = registerSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const existing = await User.findOne({ email });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const password_hash = await bcrypt.hash(parsed.password, 10);
    const user = await User.create({
      name: parsed.name,
      email,
      password_hash,
      role: null,
      status: 'PENDING',
      version: 1,
    });

    await recordAuditEvent({
      actorType: 'USER',
      actorId: String(user._id),
      action: 'USER_REGISTERED',
      resourceType: 'USER',
      resourceId: String(user._id),
      outcome: 'SUCCESS',
      requestId: req.requestId,
      changeSummary: { status: 'PENDING' },
    });

    return sendSuccess(
      req,
      res,
      {
        id: String(user._id),
        name: user.name,
        email: user.email,
        status: user.status,
        message: 'Account created and pending administrator approval',
      },
      201
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const user = await User.findOne({ email });
    if (!user) {
      await recordAuditEvent({
        actorType: 'USER',
        actorId: 'anonymous',
        action: 'LOGIN_FAILED',
        resourceType: 'SESSION',
        resourceId: 'unknown',
        outcome: 'DENIED',
        requestId: req.requestId,
        changeSummary: { reason: 'INVALID_CREDENTIALS' },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const valid = await bcrypt.compare(parsed.password, user.password_hash);
    if (!valid || user.status !== 'ACTIVE' || !user.role) {
      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(user._id),
        action: 'LOGIN_FAILED',
        resourceType: 'SESSION',
        resourceId: String(user._id),
        outcome: 'DENIED',
        requestId: req.requestId,
        changeSummary: {
          reason: !valid ? 'INVALID_CREDENTIALS' : `STATUS_${user.status}`,
        },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const accessToken = signAccessToken(String(user._id), user.role);
    const rawRefresh = generateOpaqueToken(32);
    const tokenFamily = generateOpaqueToken(16);

    await Session.create({
      user_id: user._id,
      refresh_hash: sha256(rawRefresh),
      token_family: tokenFamily,
      expires_at: new Date(Date.now() + env.jwtRefreshTtlSeconds * 1000),
      revoked_at: null,
    });

    const buildings = await getPermittedBuildings(user._id);

    await recordAuditEvent({
      actorType: 'USER',
      actorId: String(user._id),
      action: 'LOGIN_SUCCESS',
      resourceType: 'SESSION',
      resourceId: tokenFamily,
      outcome: 'SUCCESS',
      requestId: req.requestId,
      changeSummary: { role: user.role },
    });

    return sendSuccess(req, res, {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: env.jwtAccessTtlSeconds,
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
      buildings,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', authRateLimiter, async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = refreshSchema.parse(req.body);
    const hash = sha256(parsed.refreshToken);

    const existing = await Session.findOne({ refresh_hash: hash });
    if (!existing) {
      throw new AppError(401, 'INVALID_REFRESH', 'Invalid or expired refresh session');
    }

    if (existing.revoked_at) {
      // Token reuse detected -> revoke entire token family
      await Session.updateMany(
        { token_family: existing.token_family, revoked_at: null },
        { $set: { revoked_at: new Date() } }
      );
      throw new AppError(401, 'SESSION_REVOKED', 'Refresh session has been revoked');
    }

    if (existing.expires_at.getTime() <= Date.now()) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Refresh session expired');
    }

    const user = await User.findById(existing.user_id);
    if (!user || user.status !== 'ACTIVE' || !user.role) {
      await Session.updateMany(
        { user_id: existing.user_id, revoked_at: null },
        { $set: { revoked_at: new Date() } }
      );
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive');
    }

    // Rotate refresh token atomically
    const newRawRefresh = generateOpaqueToken(32);
    existing.revoked_at = new Date();
    await existing.save();

    await Session.create({
      user_id: user._id,
      refresh_hash: sha256(newRawRefresh),
      token_family: existing.token_family,
      expires_at: new Date(Date.now() + env.jwtRefreshTtlSeconds * 1000),
      revoked_at: null,
    });

    const accessToken = signAccessToken(String(user._id), user.role);
    return sendSuccess(req, res, {
      accessToken,
      refreshToken: newRawRefresh,
      expiresIn: env.jwtAccessTtlSeconds,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const refreshToken =
      typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;

    if (refreshToken) {
      const session = await Session.findOne({ refresh_hash: sha256(refreshToken) });
      if (session) {
        await Session.updateMany(
          { token_family: session.token_family, revoked_at: null },
          { $set: { revoked_at: new Date() } }
        );
      }
    }

    return sendSuccess(req, res, { loggedOut: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = forgotSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const user = await User.findOne({ email, status: 'ACTIVE' });
    if (user) {
      const rawToken = generateOpaqueToken(24);
      await PasswordReset.create({
        user_id: user._id,
        token_hash: sha256(rawToken),
        expires_at: new Date(Date.now() + 30 * 60 * 1000),
        used_at: null,
      });

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(user._id),
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'USER',
        resourceId: String(user._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { delivery: 'CONFIGURED_CHANNEL_OR_FIXTURE' },
      });
    }

    return sendSuccess(
      req,
      res,
      {
        accepted: true,
        message:
          'If an active account matches that email, a password reset link has been queued through the configured channel.',
      },
      202
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = resetSchema.parse(req.body);
    const tokenHash = sha256(parsed.token);

    // Atomically mark unused, unexpired reset token as used (single-use enforcement)
    const now = new Date();
    const resetDoc = await PasswordReset.findOneAndUpdate(
      {
        token_hash: tokenHash,
        used_at: null,
        expires_at: { $gt: now },
      },
      { $set: { used_at: now } },
      { new: true }
    );

    if (!resetDoc) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset token is invalid, expired, or already used');
    }

    const user = await User.findById(resetDoc.user_id);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Account cannot be reset');
    }

    user.password_hash = await bcrypt.hash(parsed.newPassword, 10);
    user.version += 1;
    await user.save();

    // Revoke active refresh sessions after password change
    await Session.updateMany(
      { user_id: user._id, revoked_at: null },
      { $set: { revoked_at: now } }
    );

    await recordAuditEvent({
      actorType: 'USER',
      actorId: String(user._id),
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'USER',
      resourceId: String(user._id),
      outcome: 'SUCCESS',
      requestId: req.requestId,
      changeSummary: { sessionsRevoked: true },
    });

    return sendSuccess(req, res, { reset: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/profile', requireAuth, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const buildings = await getPermittedBuildings(auth.userId);
    return sendSuccess(req, res, {
      user: {
        id: String(auth.user._id),
        name: auth.user.name,
        email: auth.user.email,
        role: auth.user.role,
        status: auth.user.status,
      },
      buildings,
    });
  } catch (err) {
    next(err);
  }
});

