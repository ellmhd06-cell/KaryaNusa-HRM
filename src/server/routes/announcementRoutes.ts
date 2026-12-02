import { Router } from 'express';
import { hasPermissionCode, type Announcement } from '../../shared/types.ts';
import { announcementSchema, announcementUpdateSchema } from '../../shared/validators.ts';
import { appendAudit, createEntityId, getStoreState } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import {
  assertExpectedVersion,
  asyncHandler,
  fromZodError,
  NotFoundError,
} from '../middleware/errorHandler.ts';
import { executeIdempotentTransaction } from '../middleware/idempotency.ts';
import { broadcastHrmEvent } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated } from '../utils/queryHelpers.ts';

export function createAnnouncementRouter(): Router {
  const router = Router();

  // Module 7: List Announcements (Role-scoped, filtered, sorted, paginated)
  router.get(
    '/api/hrm/announcements',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'createdAt', sortDir: 'desc', limit: 25 });

      const canManageComms = hasPermissionCode(perms, 'communications.manage');
      const canReadAllEmployees = hasPermissionCode(perms, 'employees.read_all');

      let rows = state.announcements.filter(
        (a) =>
          canManageComms || canReadAllEmployees || a.targetRole === 'all' || a.targetRole === user.role,
      );

      const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      if (categoryFilter) rows = rows.filter((a) => a.category === categoryFilter);
      if (req.query.isPinned === 'true') rows = rows.filter((a) => a.isPinned);
      if (query.search) {
        rows = rows.filter(
          (a) =>
            a.title.toLowerCase().includes(query.search) ||
            a.content.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['createdAt', 'isPinned', 'title', 'category', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Announcement[], paged.meta);
    }),
  );

  // Publish Announcement + Broadcast Notifications to Active Staff
  router.post(
    '/api/hrm/announcements',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menerbitkan pengumuman.',
        'communications.manage',
      );

      const parsed = announcementSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Isi pengumuman tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const nowIso = new Date().toISOString();
        const ann: Announcement = {
          id: createEntityId('ann'),
          title: parsed.data.title,
          category: parsed.data.category,
          content: parsed.data.content,
          targetRole: parsed.data.targetRole,
          isPinned: parsed.data.isPinned,
          publishedByName: user.displayName,
          publishedByUid: user.uid,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.announcements.unshift(ann);

        const targets = draft.employees.filter(
          (e) => Boolean(e.uid) && e.status === 'active' && !e.deletedAt,
        );
        for (const emp of targets) {
          draft.notifications.unshift({
            id: createEntityId('notif'),
            recipientUid: emp.uid,
            recipientEmployeeId: emp.id,
            type: 'announcement',
            title: `Pengumuman: ${ann.title}`.slice(0, 118),
            message: ann.content.slice(0, 180),
            isRead: false,
            relatedModule: 'announcements',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'PUBLISH_ANNOUNCEMENT',
          targetType: 'announcements',
          targetId: ann.id,
          summary: `Menerbitkan pengumuman "${ann.title}"`,
        });

        return {
          statusCode: 201,
          body: { announcement: ann },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'announcements', entityId: ann.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/announcements/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat memperbarui pengumuman.',
        'communications.manage',
      );
      const parsed = announcementUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan pengumuman tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const ann = draft.announcements.find((a) => a.id === req.params.id);
        if (!ann) throw new NotFoundError('Pengumuman tidak ditemukan.');
        assertExpectedVersion(ann, parsed.data.expectedVersion);

        if (parsed.data.title) ann.title = parsed.data.title;
        if (parsed.data.category) ann.category = parsed.data.category;
        if (parsed.data.content) ann.content = parsed.data.content;
        if (parsed.data.targetRole) ann.targetRole = parsed.data.targetRole;
        if (typeof parsed.data.isPinned === 'boolean') ann.isPinned = parsed.data.isPinned;
        ann.version = (ann.version || 1) + 1;
        ann.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_ANNOUNCEMENT',
          targetType: 'announcements',
          targetId: ann.id,
          summary: `Memperbarui pengumuman "${ann.title}"`,
        });

        return {
          statusCode: 200,
          body: { announcement: ann },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'announcements', entityId: ann.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/announcements/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menghapus pengumuman.',
        'communications.manage',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const prevLen = draft.announcements.length;
        draft.announcements = draft.announcements.filter((a) => a.id !== req.params.id);
        if (draft.announcements.length === prevLen) {
          throw new NotFoundError('Pengumuman tidak ditemukan.');
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_ANNOUNCEMENT',
          targetType: 'announcements',
          targetId: req.params.id,
          summary: `Menghapus pengumuman ${req.params.id}`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({
              scope: 'announcements',
              entityId: req.params.id,
              actorName: user.displayName,
            });
          },
        };
      });
    }),
  );

  return router;
}
