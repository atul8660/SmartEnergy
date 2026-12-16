import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

export function sendSuccess(
  req: Request,
  res: Response,
  data: unknown,
  statusCode = 200
): Response {
  return res.status(statusCode).json({
    data,
    meta: { requestId: req.requestId },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  const requestId = req.requestId ?? 'req-unknown';

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.fields ? { fields: err.fields } : {}),
      },
      meta: { requestId },
    });
  }

  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || 'body';
      fields[key] = issue.message;
    }
    return res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fields,
      },
      meta: { requestId },
    });
  }

  // Mongoose duplicate key
  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    return res.status(409).json({
      error: {
        code: 'CONFLICT',
        message: 'Resource already exists or conflicts with an existing record',
      },
      meta: { requestId },
    });
  }

  // Invalid JSON body
  if (err instanceof SyntaxError && 'status' in err) {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
      meta: { requestId },
    });
  }

  console.error('Unhandled error', {
    requestId,
    path: req.path,
    method: req.method,
    message: err instanceof Error ? err.message : 'Unexpected failure',
  });

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An internal error occurred',
    },
    meta: { requestId },
  });
}

