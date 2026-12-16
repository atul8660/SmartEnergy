import { NextFunction, Request, Response } from 'express';
import { generateShortId } from '../utils/crypto.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const reqId =
    incoming && /^[a-zA-Z0-9_-]{4,64}$/.test(incoming) ? incoming : generateShortId('req');
  req.requestId = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
}

