import crypto from 'crypto';
import { Router, type Response } from 'express';
import type { PublicDemoWorker } from '../../shared/types.ts';
import {
  emailLoginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
} from '../../shared/validators.ts';
import {
  appendAudit,
  getStoreState,
  hashPasswordScrypt,
  runInTransaction,
  sanitizeUserForClient,
  verifyPasswordScrypt,
} from '../hrmStore.ts';
import {
  callSupabaseAuthBridge,
  clearSessionCookie,
  extractToken,
  getPermissionsForRole,
  issueSessionForUser,
  isTokenRevoked,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  verifySessionToken,
} from '../middleware/auth.ts';
import {
  asyncHandler,
  ForbiddenError,
  fromZodError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { registerPublicSseClient } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { sendSuccess } from '../utils/queryHelpers.ts';

export function createAuthRouter(): Router {
  const router = Router();

  router.get('/api/health', (_req, res) => {
    res.json({
      success: true,
      ok: true,
      service: 'karyanusa-hrm-api',
      supabaseBridgeEnabled: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/api/public/branding', (_req, res) => {
    const state = getStoreState();
    res.json({
      companyName: state.companySettings.companyName,
      appName: state.companySettings.appName,
      officeCity: state.companySettings.officeCity,
    });
  });

  router.get('/api/public/demo-workers', (_req, res) => {
    const state = getStoreState();
    const workers: PublicDemoWorker[] = state.users
      .filter((u) => u.status === 'active' && !u.deletedAt)
      .map((u) => {
        const emp = state.employees.find(
          (e) => (e.id === u.employeeId || e.uid === u.uid) && e.status !== 'inactive' && !e.deletedAt,
        );
        if (!emp) return null;
        return {
          id: u.uid,
          uid: u.uid,
          employeeId: u.employeeId,
          fullName: emp.fullName || u.displayName,
          jobTitle: emp.jobTitle || 'Anggota Tim',
          departmentName: emp.departmentName || 'Operasional',
          role: u.role,
          avatarUrl: emp.avatarUrl || '/src/assets/images/avatar_staff_member_1796013539166.jpg',
        };
      })
      .filter((w): w is PublicDemoWorker => w !== null);
    res.json({ workers });
  });

  router.get('/api/public/events', (req, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('event: connected\ndata: {"public":true}\n\n');
    const unregister = registerPublicSseClient(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        unregister();
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregister();
    });
  });

  router.post(
    '/api/auth/demo-login',
    asyncHandler(async (req, res) => {
      const workerId = typeof req.body?.workerId === 'string' ? req.body.workerId.trim() : '';
      if (!workerId) {
        throw new ValidationError('Pilih akun pekerja demo terlebih dahulu.');
      }

      const issued = await runInTransaction((draft) => {
        const user = draft.users.find(
          (u) => u.uid === workerId || u.id === workerId || u.employeeId === workerId,
        );

        if (!user) {
          throw new NotFoundError('Akun pekerja demo tidak ditemukan di database.');
        }

        const linkedEmp = draft.employees.find(
          (e) => e.id === user.employeeId || e.uid === user.uid,
        );
        if (user.status !== 'active' || user.deletedAt || linkedEmp?.status === 'inactive' || linkedEmp?.deletedAt) {
          throw new ForbiddenError('Akun pekerja ini telah dinonaktifkan atau diberhentikan.');
        }

        return issueSessionForUser(res, draft, user);
      });

      return sendSuccess(res, issued);
    }),
  );

  router.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const parsed = emailLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Email atau kata sandi tidak valid.');
      }

      const emailNormalized = parsed.data.email.toLowerCase();
      const state = getStoreState();
      const user = state.users.find((u) => u.email.toLowerCase() === emailNormalized);
      if (!user) {
        throw new UnauthorizedError('Email atau kata sandi tidak cocok.');
      }
      if (user.status !== 'active' || user.deletedAt) {
        throw new ForbiddenError('Akun ini sedang dinonaktifkan.');
      }
      const linkedEmp = state.employees.find(
        (e) => e.id === user.employeeId || e.uid === user.uid,
      );
      if (linkedEmp && (linkedEmp.status === 'inactive' || linkedEmp.deletedAt)) {
        throw new ForbiddenError('Akun pekerja ini telah dinonaktifkan atau diberhentikan.');
      }

      let verified = verifyPasswordScrypt(parsed.data.password, user.passwordHash);
      if (!verified && SUPABASE_URL && SUPABASE_ANON_KEY) {
        const sbRes = await callSupabaseAuthBridge('/auth/v1/token?grant_type=password', {
          body: { email: parsed.data.email, password: parsed.data.password },
        });
        if (sbRes.ok) verified = true;
      }

      if (!verified) {
        throw new UnauthorizedError('Email atau kata sandi tidak cocok.');
      }

      const issued = issueSessionForUser(res, state, user);
      return sendSuccess(res, issued);
    }),
  );

  router.post(
    '/api/auth/password-reset/request',
    asyncHandler(async (req, res) => {
      const parsed = passwordResetRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Format email tidak valid.');
      }

      const emailNormalized = parsed.data.email.toLowerCase();
      let matchedEmail: string | null = null;

      await runInTransaction((draft) => {
        const user = draft.users.find(
          (u) => u.email.toLowerCase() === emailNormalized && u.status === 'active' && !u.deletedAt,
        );
        if (!user) return;
        matchedEmail = user.email;
        const resetToken = crypto.randomBytes(24).toString('hex');
        draft.passwordResetTokens = (draft.passwordResetTokens || []).filter(
          (t) => t.uid !== user.uid && new Date(t.expiresAt).getTime() > Date.now(),
        );
        draft.passwordResetTokens.push({
          token: resetToken,
          uid: user.uid,
          email: user.email,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        });
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'PASSWORD_RESET_REQUEST',
          targetType: 'users',
          targetId: user.uid,
          summary: `Permintaan reset kata sandi untuk ${user.email}`,
        });
      });

      if (matchedEmail && SUPABASE_URL && SUPABASE_ANON_KEY) {
        void callSupabaseAuthBridge('/auth/v1/recover', {
          body: { email: matchedEmail },
        });
      }

      return sendSuccess(res, {
        ok: true,
        message: 'Jika email terdaftar, instruksi pengaturan ulang kata sandi telah diproses.',
      });
    }),
  );

  router.post(
    '/api/auth/password-reset/confirm',
    asyncHandler(async (req, res) => {
      const parsed = passwordResetConfirmSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Token atau kata sandi baru tidak valid.');
      }

      await runInTransaction((draft) => {
        const nowMs = Date.now();
        const tokenRecord = (draft.passwordResetTokens || []).find(
          (t) => t.token === parsed.data.token && new Date(t.expiresAt).getTime() > nowMs,
        );
        if (!tokenRecord) {
          throw new ValidationError('Token reset kata sandi tidak valid atau telah kedaluwarsa.');
        }

        const user = draft.users.find(
          (u) => u.uid === tokenRecord.uid && u.status === 'active' && !u.deletedAt,
        );
        if (!user) {
          throw new NotFoundError('Akun pekerja tidak ditemukan atau sedang nonaktif.');
        }

        user.passwordHash = hashPasswordScrypt(parsed.data.newPassword);
        user.version = (user.version || 1) + 1;
        user.updatedAt = new Date().toISOString();
        draft.passwordResetTokens = draft.passwordResetTokens.filter(
          (t) => t.token !== tokenRecord.token,
        );
        draft.revokedUserUidsAfter[user.uid] = Date.now();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'PASSWORD_RESET_CONFIRM',
          targetType: 'users',
          targetId: user.uid,
          summary: `Kata sandi berhasil diperbarui melalui token reset untuk ${user.email}`,
        });
      });

      return sendSuccess(res, { ok: true, message: 'Kata sandi berhasil diperbarui.' });
    }),
  );

  router.get('/api/auth/session', (req: AuthedRequest, res) => {
    const { token } = extractToken(req);
    if (!token) {
      return res.json({ authenticated: false, userAccount: null, permissions: [], token: null });
    }
    const claims = verifySessionToken(token);
    if (!claims) {
      clearSessionCookie(res);
      return res.json({ authenticated: false, userAccount: null, permissions: [], token: null });
    }
    const state = getStoreState();
    if (isTokenRevoked(state, claims)) {
      clearSessionCookie(res);
      return res.json({ authenticated: false, userAccount: null, permissions: [], token: null });
    }
    const user = state.users.find(
      (u) => u.uid === claims.uid && u.status === 'active' && !u.deletedAt,
    );
    const linkedEmp = user
      ? state.employees.find((e) => e.id === user.employeeId || e.uid === user.uid)
      : undefined;
    if (!user || (linkedEmp && (linkedEmp.status === 'inactive' || linkedEmp.deletedAt))) {
      clearSessionCookie(res);
      return res.json({ authenticated: false, userAccount: null, permissions: [], token: null });
    }
    return res.json({
      authenticated: true,
      userAccount: sanitizeUserForClient(user),
      permissions: getPermissionsForRole(state, user.role),
      token,
    });
  });

  router.post(
    '/api/auth/logout',
    asyncHandler(async (req, res) => {
      const { token } = extractToken(req);
      if (token) {
        const claims = verifySessionToken(token);
        if (claims?.jti) {
          await runInTransaction((draft) => {
            draft.revokedSessionJtis = draft.revokedSessionJtis || {};
            draft.revokedSessionJtis[claims.jti] = claims.exp;
          });
        }
        if (SUPABASE_URL && SUPABASE_ANON_KEY) {
          void callSupabaseAuthBridge('/auth/v1/logout', { bearer: token });
        }
      }
      clearSessionCookie(res);
      return sendSuccess(res, { ok: true });
    }),
  );

  return router;
}
