import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthedRequest } from '../types.ts';

export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!req.originalUrl.startsWith('/api/')) {
    return next();
  }

  const startedAt = Date.now();
  const requestId =
    (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].slice(0, 64)) ||
    crypto.randomUUID().slice(0, 12);

  (req as AuthedRequest).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    // Skip noisy SSE connection close logs unless error
    if (req.originalUrl.includes('/events') && res.statusCode < 400) {
      return;
    }
    const authed = req as AuthedRequest;
    const entry = {
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      requestId,
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
      actorUid: authed.sessionUser?.uid || null,
      actorRole: authed.sessionUser?.role || null,
      timestamp: new Date().toISOString(),
    };
    console.log(JSON.stringify(entry));
  });

  return next();
}
