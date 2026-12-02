import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';
import type { AuthedRequest } from '../types.ts';

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Sesi belum terautentikasi. Silakan masuk terlebih dahulu.') {
    super(401, 'UNAUTHORIZED', message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Anda tidak memiliki izin untuk mengakses sumber daya ini.') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Data yang diminta tidak ditemukan.') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError<T = unknown> extends AppError {
  latest?: T;
  expectedVersion?: number;
  currentVersion?: number;

  constructor(params: {
    code?: 'VERSION_CONFLICT' | 'IDEMPOTENCY_CONFLICT' | 'DUPLICATE_RECORD';
    message: string;
    latest?: T;
    expectedVersion?: number;
    currentVersion?: number;
  }) {
    super(409, params.code || 'VERSION_CONFLICT', params.message, {
      code: params.code || 'VERSION_CONFLICT',
      latest: params.latest,
      expectedVersion: params.expectedVersion,
      currentVersion: params.currentVersion,
    });
    this.latest = params.latest;
    this.expectedVersion = params.expectedVersion;
    this.currentVersion = params.currentVersion;
  }
}

export function fromZodError(err: ZodError, fallback = 'Input tidak valid.'): ValidationError {
  return new ValidationError(err.issues[0]?.message || fallback, err.issues);
}

export function assertExpectedVersion<T extends { version?: number; updatedAt?: unknown }>(
  current: T,
  expectedVersion?: number,
  expectedUpdatedAt?: string,
): void {
  const currentVersion = typeof current.version === 'number' ? current.version : 1;
  if (typeof expectedVersion === 'number' && expectedVersion !== currentVersion) {
    throw new ConflictError({
      code: 'VERSION_CONFLICT',
      message:
        'Data telah diperbarui oleh pengguna atau perangkat lain. Muat data terbaru sebelum menyimpan ulang.',
      latest: current,
      expectedVersion,
      currentVersion,
    });
  }
  if (expectedUpdatedAt && current.updatedAt && String(current.updatedAt) !== expectedUpdatedAt) {
    throw new ConflictError({
      code: 'VERSION_CONFLICT',
      message:
        'Terdeteksi pembaruan terbaru pada data ini di server. Muat data terbaru sebelum menyimpan.',
      latest: current,
      expectedVersion,
      currentVersion,
    });
  }
}

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const authedReq = req as AuthedRequest;
  const requestId = authedReq.requestId || 'unknown';

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      console.error(
        JSON.stringify({
          level: 'error',
          requestId,
          method: req.method,
          path: req.originalUrl,
          code: err.code,
          message: err.message,
        }),
      );
    }
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      code: err.code,
      details: err.details,
      ...(err instanceof ConflictError
        ? {
            latest: err.latest,
            expectedVersion: err.expectedVersion,
            currentVersion: err.currentVersion,
          }
        : {}),
      requestId,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  console.error(
    JSON.stringify({
      level: 'error',
      requestId,
      method: req.method,
      path: req.originalUrl,
      message: err instanceof Error ? err.message : 'Unhandled server error',
    }),
  );

  res.status(500).json({
    success: false,
    error: 'Terjadi gangguan internal pada server. Silakan coba kembali.',
    code: 'INTERNAL_SERVER_ERROR',
    requestId,
    timestamp: new Date().toISOString(),
  });
}

export function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown> | unknown,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}
