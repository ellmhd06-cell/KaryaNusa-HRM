import { Router } from 'express';
import { hasPermissionCode, type AppNotification } from '../../shared/types.ts';
import { reminderBatchSchema } from '../../shared/validators.ts';
import { appendAudit, createEntityId, getStoreState } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import { asyncHandler, ForbiddenError, fromZodError, NotFoundError } from '../middleware/errorHandler.ts';
import { executeIdempotentTransaction } from '../middleware/idempotency.ts';
import { broadcastHrmEvent } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated } from '../utils/queryHelpers.ts';

export function createNotificationRouter(): Router {
  const router = Router();

  // Module 8: List Notifications (role-scoped, filtered, sorted, paginated)
  router.get(
    '/api/hrm/notifications',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'createdAt', sortDir: 'desc', limit: 30 });

      const canManageComms = hasPermissionCode(perms, 'communications.manage');
      let rows = canManageComms
        ? state.notifications
        : state.notifications.filter(
            (n) => n.recipientUid === user.uid || n.recipientEmployeeId === user.employeeId,
          );

      const unreadOnly = req.query.unreadOnly === 'true';
      const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
      if (unreadOnly) rows = rows.filter((n) => !n.isRead);
      if (typeFilter) rows = rows.filter((n) => n.type === typeFilter);
      if (query.search) {
        rows = rows.filter(
          (n) =>
            n.title.toLowerCase().includes(query.search) ||
            n.message.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['createdAt', 'isRead', 'type', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as AppNotification[], paged.meta);
    }),
  );

  // Batch Attendance Reminder to Active Staff
  router.post(
    '/api/hrm/notifications/reminder-batch',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengirim pengingat presensi massal.',
        'communications.manage',
      );

      const parsed = reminderBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Pesan pengingat terlalu pendek.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const nowIso = new Date().toISOString();
        let count = 0;
        for (const emp of draft.employees) {
          if (!emp.uid || emp.status === 'inactive' || emp.deletedAt) continue;
          draft.notifications.unshift({
            id: createEntityId('notif'),
            recipientUid: emp.uid,
            recipientEmployeeId: emp.id,
            type: 'attendance_reminder',
            title: 'Pengingat Presensi Karyawan',
            message: parsed.data.message,
            isRead: false,
            relatedModule: 'attendance',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          count += 1;
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'SEND_ATTENDANCE_REMINDER',
          targetType: 'notifications',
          targetId: 'batch',
          summary: `Mengirim pengingat presensi ke ${count} karyawan aktif`,
        });

        return {
          statusCode: 200,
          body: { count },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'notifications', actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/notifications/:id/read',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];

      return executeIdempotentTransaction(req, res, (draft) => {
        const notif = draft.notifications.find((n) => n.id === req.params.id);
        if (!notif) throw new NotFoundError('Notifikasi tidak ditemukan.');

        if (
          !hasPermissionCode(perms, 'communications.manage') &&
          notif.recipientUid !== user.uid &&
          notif.recipientEmployeeId !== user.employeeId
        ) {
          throw new ForbiddenError('Tidak memiliki izin menandai notifikasi ini.');
        }

        notif.isRead = true;
        notif.updatedAt = new Date().toISOString();

        return {
          statusCode: 200,
          body: { notification: notif },
          afterCommit: () => {
            broadcastHrmEvent({
              scope: 'notifications',
              entityId: notif.id,
              actorName: user.displayName,
            });
          },
        };
      });
    }),
  );

  const markAllNotificationsHandler = asyncHandler(async (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    return executeIdempotentTransaction(req, res, (draft) => {
      const nowIso = new Date().toISOString();
      let marked = 0;
      for (const n of draft.notifications) {
        if ((n.recipientUid === user.uid || n.recipientEmployeeId === user.employeeId) && !n.isRead) {
          n.isRead = true;
          n.updatedAt = nowIso;
          marked += 1;
        }
      }
      return {
        statusCode: 200,
        body: { marked },
        afterCommit: () => {
          broadcastHrmEvent({ scope: 'notifications', actorName: user.displayName });
        },
      };
    });
  });

  router.post('/api/hrm/notifications/read-all', requireSession, markAllNotificationsHandler);
  router.patch('/api/hrm/notifications/read-all', requireSession, markAllNotificationsHandler);

  return router;
}
