import { Router } from 'express';
import { requireDeviceAuth } from '../../middleware/auth.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { ingestHeartbeat, ingestTelemetry } from './ingestion.service.js';

export const ingestionRouter = Router();

ingestionRouter.post('/', requireDeviceAuth, async (req, res, next) => {
  try {
    const result = await ingestTelemetry(req.deviceAuth!, req.body);
    return sendSuccess(req, res, result, result.status === 'ACCEPTED' ? 201 : 200);
  } catch (err) {
    next(err);
  }
});

ingestionRouter.post('/heartbeat', requireDeviceAuth, async (req, res, next) => {
  try {
    const observedAt =
      typeof req.body?.observedAt === 'string' && !Number.isNaN(Date.parse(req.body.observedAt))
        ? new Date(req.body.observedAt)
        : new Date();
    const result = await ingestHeartbeat(req.deviceAuth!, observedAt);
    return sendSuccess(req, res, result);
  } catch (err) {
    next(err);
  }
});

