import crypto from 'crypto';
import type { Response } from 'express';
import { runInTransaction, type HrmDatabaseState } from '../hrmStore.ts';
import type { AuthedRequest } from '../types.ts';
import { ConflictError } from './errorHandler.ts';

function computeRequestHash(body: unknown): string {
  const serialized = JSON.stringify(body ?? {});
  return crypto.createHash('sha256').update(serialized).digest('hex');
}

export interface IdempotentResult<T> {
  statusCode: number;
  body: T;
  replayed?: boolean;
  afterCommit?: () => void;
}

/**
 * Executes a state-mutating request inside a serialized ACID transaction
 * with optional Idempotency-Key deduplication.
 * If the same actor replays the same Idempotency-Key + path + payload hash,
 * returns the exact previously committed response without re-running side effects.
 */
export async function executeIdempotentTransaction<T extends Record<string, unknown>>(
  req: AuthedRequest,
  res: Response,
  handler: (draft: HrmDatabaseState) => Promise<IdempotentResult<T>> | IdempotentResult<T>,
): Promise<Response> {
  const rawKey = req.headers['idempotency-key'];
  const idempotencyKey =
    typeof rawKey === 'string' && rawKey.trim().length >= 8 ? rawKey.trim().slice(0, 128) : null;
  const actorUid = req.sessionUser?.uid || 'anonymous';
  const normalizedPath = req.baseUrl ? `${req.baseUrl}${req.path}` : req.path;
  const compositeKey = idempotencyKey
    ? `${actorUid}:${req.method}:${normalizedPath}:${idempotencyKey}`
    : null;
  const requestHash = compositeKey ? computeRequestHash(req.body) : '';

  let postCommitHook: (() => void) | undefined;

  const outcome = await runInTransaction(async (draft) => {
    if (compositeKey) {
      const existing = draft.idempotencyKeys[compositeKey];
      if (existing && existing.expiresAt > Date.now()) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictError({
            code: 'IDEMPOTENCY_CONFLICT',
            message:
              'Kunci idempotensi sudah dipakai untuk muatan permintaan yang berbeda.',
          });
        }
        return {
          statusCode: existing.statusCode,
          body: existing.responseBody as T,
          replayed: true,
        };
      }
    }

    const resData = await handler(draft);
    postCommitHook = resData.afterCommit;

    const finalPayload = {
      success: true,
      ...resData.body,
      timestamp: new Date().toISOString(),
    };

    if (compositeKey) {
      draft.idempotencyKeys[compositeKey] = {
        key: idempotencyKey!,
        actorUid,
        method: req.method,
        path: normalizedPath,
        requestHash,
        statusCode: resData.statusCode,
        responseBody: finalPayload,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + 1000 * 60 * 60 * 24,
      };
    }

    return {
      statusCode: resData.statusCode,
      body: finalPayload,
      replayed: false,
    };
  });

  if (outcome.replayed) {
    res.setHeader('X-Idempotent-Replay', 'true');
  } else {
    postCommitHook?.();
  }

  return res.status(outcome.statusCode).json(outcome.body);
}
