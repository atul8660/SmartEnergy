import rateLimit from 'express-rate-limit';
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const passThrough = (_req: Request, _res: Response, next: NextFunction) => next();

export const authRateLimiter = env.disableRateLimit
  ? passThrough
  : rateLimit({
      windowMs: 60 * 1000,
      max: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 20),
      standardHeaders: true,
      legacyHeaders: false,
      handler: (req, res) => {
        res.status(429).json({
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many authentication requests; please retry shortly',
          },
          meta: { requestId: req.requestId },
        });
      },
    });

export const apiRateLimiter = env.disableRateLimit
  ? passThrough
  : rateLimit({
      windowMs: 60 * 1000,
      max: Number(process.env.API_RATE_LIMIT_MAX ?? 600),
      standardHeaders: true,
      legacyHeaders: false,
      handler: (req, res) => {
        res.status(429).json({
          error: {
            code: 'RATE_LIMITED',
            message: 'Rate limit exceeded; please retry shortly',
          },
          meta: { requestId: req.requestId },
        });
      },
    });

