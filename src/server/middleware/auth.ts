import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  DEFAULT_ROLE_PERMISSIONS,
  hasPermissionCode,
  type PermissionCode,
  type UserAccount,
  type UserRole,
} from '../../shared/types.ts';
import {
  getStoreState,
  sanitizeUserForClient,
  type HrmDatabaseState,
  type StoredUserAccount,
} from '../hrmStore.ts';
import type { AuthedRequest, SessionClaims } from '../types.ts';
import { ForbiddenError, UnauthorizedError } from './errorHandler.ts';

export const SESSION_COOKIE_NAME = 'kn_session';
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
export const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || '').trim();

export function getPermissionsForRole(state: HrmDatabaseState, role: UserRole): PermissionCode[] {
  return state.rolePermissions?.[role] || DEFAULT_ROLE_PERMISSIONS[role] || [];
}

export function signSessionToken(claims: SessionClaims): string {
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const claims = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as SessionClaims;
    if (!claims.uid || !claims.jti || typeof claims.exp !== 'number' || Date.now() > claims.exp) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function isTokenRevoked(state: HrmDatabaseState, claims: SessionClaims): boolean {
  const jtiExp = state.revokedSessionJtis?.[claims.jti];
  if (typeof jtiExp === 'number' && jtiExp > Date.now()) {
    return true;
  }
  const userRevokedAt = state.revokedUserUidsAfter?.[claims.uid];
  if (typeof userRevokedAt === 'number' && (claims.iat || 0) <= userRevokedAt) {
    return true;
  }
  return false;
}

export async function callSupabaseAuthBridge(
  endpoint: string,
  options: { method?: string; body?: unknown; bearer?: string },
): Promise<{ ok: boolean; data?: Record<string, unknown> }> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { ok: false };
  }
  try {
    const headers: Record<string, string> = {
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    };
    if (options.bearer) {
      headers.Authorization = `Bearer ${options.bearer}`;
    }
    const resp = await fetch(`${SUPABASE_URL}${endpoint}`, {
      method: options.method || 'POST',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return { ok: false };
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function setSessionCookie(res: Response, token: string): void {
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${60 * 60 * 24}`,
  ];
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`,
  );
}

function verifyMutationOrigin(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'KaryaNusa-HRM') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
    .toString()
    .split(',')[0]
    .trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function extractToken(req: Request): { token: string | null; viaCookieOnly: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return { token: authHeader.slice(7).trim(), viaCookieOnly: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], viaCookieOnly: true };
  }
  return { token: null, viaCookieOnly: false };
}

export function requireSession(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const { token, viaCookieOnly } = extractToken(req);
  if (!token) {
    throw new UnauthorizedError('Sesi belum terautentikasi. Silakan masuk terlebih dahulu.');
  }
  if (viaCookieOnly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!verifyMutationOrigin(req)) {
      throw new ForbiddenError('Permintaan lintas domain tidak diizinkan.');
    }
  }
  const claims = verifySessionToken(token);
  if (!claims) {
    throw new UnauthorizedError('Token sesi tidak valid atau telah kedaluwarsa.');
  }
  const state = getStoreState();
  if (isTokenRevoked(state, claims)) {
    throw new UnauthorizedError('Sesi telah dihentikan. Silakan masuk kembali.');
  }
  const user = state.users.find(
    (u) => u.uid === claims.uid && u.status === 'active' && !u.deletedAt,
  );
  if (!user) {
    throw new UnauthorizedError('Akun pekerja tidak ditemukan atau sedang nonaktif.');
  }
  const linkedEmp = state.employees.find(
    (e) => e.id === user.employeeId || e.uid === user.uid,
  );
  if (linkedEmp && (linkedEmp.status === 'inactive' || linkedEmp.deletedAt)) {
    throw new UnauthorizedError('Status karyawan tidak aktif atau telah diberhentikan.');
  }
  req.sessionUser = user;
  req.sessionToken = token;
  req.sessionClaims = claims;
  req.sessionPermissions = getPermissionsForRole(state, user.role);
  next();
}

export function requirePermission(
  req: AuthedRequest,
  errorMessage: string,
  ...allowedCodes: PermissionCode[]
): void {
  const perms = req.sessionPermissions || [];
  const allowed = allowedCodes.some((code) => hasPermissionCode(perms, code));
  if (!allowed) {
    throw new ForbiddenError(errorMessage);
  }
}

export function issueSessionForUser(
  res: Response,
  state: HrmDatabaseState,
  user: StoredUserAccount,
): { token: string; userAccount: UserAccount; permissions: PermissionCode[] } {
  const now = Date.now();
  const token = signSessionToken({
    uid: user.uid,
    email: user.email,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + 1000 * 60 * 60 * 24,
  });
  setSessionCookie(res, token);
  return {
    token,
    userAccount: sanitizeUserForClient(user),
    permissions: getPermissionsForRole(state, user.role),
  };
}
