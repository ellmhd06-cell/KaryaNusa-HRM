import type { Request } from 'express';
import type { PermissionCode } from '../shared/types.ts';
import type { StoredUserAccount } from './hrmStore.ts';

export interface SessionClaims {
  uid: string;
  email: string;
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthedRequest extends Request {
  requestId?: string;
  sessionUser?: StoredUserAccount;
  sessionToken?: string;
  sessionClaims?: SessionClaims;
  sessionPermissions?: PermissionCode[];
}
