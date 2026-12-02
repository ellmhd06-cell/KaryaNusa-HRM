import { Router } from 'express';
import { calculateWorkingDays } from '../../shared/hrmLogic.ts';
import { hasPermissionCode, type LeaveRequest } from '../../shared/types.ts';
import {
  leaveCreateSchema,
  leaveDaysSchema,
  leaveDecisionSchema,
} from '../../shared/validators.ts';
import { appendAudit, createEntityId, getStoreState } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import {
  assertExpectedVersion,
  asyncHandler,
  ConflictError,
  ForbiddenError,
  fromZodError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { executeIdempotentTransaction } from '../middleware/idempotency.ts';
import { broadcastHrmEvent } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated, sendSuccess } from '../utils/queryHelpers.ts';

export function createLeaveRouter(): Router {
  const router = Router();

  // Module 3: Paginated & role-scoped Leave Requests
  router.get(
    '/api/hrm/leaves',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'startDate', sortDir: 'desc', limit: 25 });

      const canReadAll =
        hasPermissionCode(perms, 'leaves.read_all') || hasPermissionCode(perms, 'leaves.approve_hrd');
      const canApproveSupv = hasPermissionCode(perms, 'leaves.approve_supervisor');

      let rows = canReadAll
        ? state.leaveRequests
        : state.leaveRequests.filter(
            (l) =>
              l.uid === user.uid ||
              l.employeeId === user.employeeId ||
              (canApproveSupv && l.managerUid === user.uid),
          );

      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const typeFilter = typeof req.query.leaveType === 'string' ? req.query.leaveType.trim() : '';
      const empFilter = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : '';
      const deptFilter = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';

      if (statusFilter) rows = rows.filter((l) => l.status === statusFilter);
      if (typeFilter) rows = rows.filter((l) => l.leaveType === typeFilter);
      if (empFilter) rows = rows.filter((l) => l.employeeId === empFilter);
      if (deptFilter) rows = rows.filter((l) => l.departmentId === deptFilter);
      if (query.search) {
        rows = rows.filter(
          (l) =>
            l.employeeName.toLowerCase().includes(query.search) ||
            l.reason.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['startDate', 'createdAt', 'employeeName', 'status', 'totalDays', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as LeaveRequest[], paged.meta);
    }),
  );

  // Leave Balances
  router.get(
    '/api/hrm/leaves/balances',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const canReadAll =
        hasPermissionCode(perms, 'leaves.read_all') || hasPermissionCode(perms, 'leaves.approve_hrd');
      const balances = canReadAll
        ? state.leaveBalances
        : state.leaveBalances.filter((b) => b.employeeId === user.employeeId);
      return sendSuccess(res, { leaveBalances: balances });
    }),
  );

  // Submit Leave Request
  router.post(
    '/api/hrm/leaves',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      requirePermission(
        req,
        'Tidak memiliki izin mengajukan cuti atau izin.',
        'leaves.self',
        'leaves.approve_hrd',
      );

      const parsed = leaveCreateSchema.safeParse({
        ...req.body,
        totalDays: Number(req.body?.totalDays ?? 1),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pengajuan cuti tidak valid.');
      }

      const calculatedDays = calculateWorkingDays(parsed.data.startDate, parsed.data.endDate);
      if (calculatedDays <= 0) {
        throw new ValidationError('Rentang tanggal tidak menghasilkan hari kerja valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const emp =
          (parsed.data.employeeId
            ? draft.employees.find((e) => e.id === parsed.data.employeeId)
            : undefined) || draft.employees.find((e) => e.id === user.employeeId);
        if (!emp) throw new NotFoundError('Karyawan tidak ditemukan.');
        if (emp.status === 'inactive' || emp.deletedAt) {
          throw new ForbiddenError('Karyawan nonaktif tidak dapat mengajukan cuti.');
        }

        const canSubmitForOthers = hasPermissionCode(perms, 'leaves.approve_hrd');
        if (!canSubmitForOthers && emp.uid !== user.uid && emp.id !== user.employeeId) {
          throw new ForbiddenError('Tidak dapat mengajukan cuti atas nama orang lain.');
        }

        const overlapping = draft.leaveRequests.find(
          (existing) =>
            existing.employeeId === emp.id &&
            ['pending_supervisor', 'pending_hrd', 'approved'].includes(existing.status) &&
            !(parsed.data.endDate < existing.startDate || parsed.data.startDate > existing.endDate),
        );
        if (overlapping) {
          throw new ValidationError(
            `Tanggal pengajuan (${parsed.data.startDate} s.d. ${parsed.data.endDate}) bertabrakan dengan pengajuan cuti yang sudah tercatat.`,
          );
        }

        if (parsed.data.leaveType === 'annual') {
          const pendingAnnualDays = draft.leaveRequests
            .filter(
              (existing) =>
                existing.employeeId === emp.id &&
                existing.leaveType === 'annual' &&
                (existing.status === 'pending_supervisor' || existing.status === 'pending_hrd'),
            )
            .reduce((sum, existing) => sum + existing.totalDays, 0);
          const availableQuota = Math.max(
            0,
            emp.leaveQuotaAnnual - emp.leaveUsedAnnual - pendingAnnualDays,
          );
          if (calculatedDays > availableQuota) {
            throw new ValidationError(
              `Sisa kuota cuti tahunan efektif tidak mencukupi (tersisa ${availableQuota} hari kerja setelah memperhitungkan pengajuan tertunda).`,
            );
          }
        }

        const nowIso = new Date().toISOString();
        const initialStatus = emp.managerUid ? 'pending_supervisor' : 'pending_hrd';
        const leaveReq: LeaveRequest = {
          id: createEntityId('lv'),
          uid: emp.uid,
          employeeId: emp.id,
          employeeName: emp.fullName,
          departmentId: emp.departmentId,
          managerUid: emp.managerUid,
          leaveType: parsed.data.leaveType,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          totalDays: calculatedDays,
          reason: parsed.data.reason,
          status: initialStatus,
          supervisorDecisionBy: '',
          supervisorDecisionNote: '',
          hrdDecisionBy: '',
          hrdDecisionNote: '',
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        draft.leaveRequests.unshift(leaveReq);
        if (emp.managerUid) {
          const mgrEmp = draft.employees.find((e) => e.uid === emp.managerUid);
          draft.notifications.unshift({
            id: createEntityId('notif'),
            recipientUid: emp.managerUid,
            recipientEmployeeId: mgrEmp?.id || emp.managerEmployeeId || emp.id,
            type: 'approval_update',
            title: `Pengajuan Baru dari ${emp.fullName}`,
            message: `${emp.fullName} mengajukan izin/cuti selama ${leaveReq.totalDays} hari mulai ${leaveReq.startDate}.`,
            isRead: false,
            relatedModule: 'leaves',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'SUBMIT_LEAVE_REQUEST',
          targetType: 'leaveRequests',
          targetId: leaveReq.id,
          summary: `${emp.fullName} mengajukan ${leaveReq.leaveType} (${leaveReq.totalDays} hari)`,
        });

        return {
          statusCode: 201,
          body: { leaveRequest: leaveReq },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'leaves', entityId: leaveReq.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // 2-Tier Transactional Approval with Optimistic Concurrency Control
  router.post(
    '/api/hrm/leaves/:id/decision',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];

      const parsed = leaveDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Payload keputusan cuti tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const leaveReq = draft.leaveRequests.find((l) => l.id === req.params.id);
        if (!leaveReq) throw new NotFoundError('Pengajuan cuti tidak ditemukan.');

        assertExpectedVersion(leaveReq, parsed.data.expectedVersion);

        if (['approved', 'rejected', 'cancelled'].includes(leaveReq.status)) {
          throw new ConflictError({
            code: 'VERSION_CONFLICT',
            message: `Pengajuan cuti sudah berstatus final (${leaveReq.status}) oleh pemrosesan lain.`,
            latest: leaveReq,
            currentVersion: leaveReq.version || 1,
          });
        }

        const { stage, approved, note } = parsed.data;
        const nowIso = new Date().toISOString();
        const canApproveHrd = hasPermissionCode(perms, 'leaves.approve_hrd');
        const canApproveSupv = hasPermissionCode(perms, 'leaves.approve_supervisor');

        if (stage === 'cancel') {
          const isOwner = leaveReq.uid === user.uid || leaveReq.employeeId === user.employeeId;
          if (!canApproveHrd && !isOwner) {
            throw new ForbiddenError('Tidak dapat membatalkan pengajuan milik orang lain.');
          }
          leaveReq.status = 'cancelled';
        } else if (stage === 'supervisor') {
          const isSelfLeave =
            leaveReq.uid === user.uid || leaveReq.employeeId === user.employeeId;
          if (isSelfLeave && !canApproveHrd) {
            throw new ForbiddenError(
              'Tidak dapat menyetujui pengajuan cuti milik sendiri pada tahap supervisor.',
            );
          }
          const isDirectSupervisor = canApproveSupv && leaveReq.managerUid === user.uid;
          if (!canApproveHrd && !isDirectSupervisor) {
            throw new ForbiddenError(
              'Hanya atasan langsung anggota tim atau HR Admin / Super Admin yang dapat memproses tahap ini.',
            );
          }
          if (leaveReq.status !== 'pending_supervisor') {
            throw new ConflictError({
              code: 'VERSION_CONFLICT',
              message: 'Tahap supervisor sudah diproses sebelumnya. Muat data terbaru.',
              latest: leaveReq,
              currentVersion: leaveReq.version || 1,
            });
          }
          leaveReq.status = approved ? 'pending_hrd' : 'rejected';
          leaveReq.supervisorDecisionBy = user.displayName;
          leaveReq.supervisorDecisionNote = note;
        } else {
          if (!canApproveHrd) {
            throw new ForbiddenError(
              'Keputusan final cuti memerlukan izin HR Admin atau Super Admin.',
            );
          }
          if (approved && leaveReq.leaveType === 'annual') {
            const emp = draft.employees.find((e) => e.id === leaveReq.employeeId);
            if (emp) {
              const remaining = Math.max(0, emp.leaveQuotaAnnual - emp.leaveUsedAnnual);
              if (leaveReq.totalDays > remaining) {
                throw new ValidationError(
                  `Kuota cuti tahunan ${emp.fullName} tidak mencukupi (tersisa ${remaining} hari, diminta ${leaveReq.totalDays} hari).`,
                );
              }
              emp.leaveUsedAnnual = emp.leaveUsedAnnual + leaveReq.totalDays;
              emp.version = (emp.version || 1) + 1;
              emp.updatedAt = nowIso;
              const bal = draft.leaveBalances.find((b) => b.employeeId === emp.id);
              if (bal) bal.usedDays = emp.leaveUsedAnnual;
            }
          }
          leaveReq.status = approved ? 'approved' : 'rejected';
          leaveReq.hrdDecisionBy = user.displayName;
          leaveReq.hrdDecisionNote = note;
        }

        leaveReq.version = (leaveReq.version || 1) + 1;
        leaveReq.updatedAt = nowIso;

        draft.notifications.unshift({
          id: createEntityId('notif'),
          recipientUid: leaveReq.uid,
          recipientEmployeeId: leaveReq.employeeId,
          type: 'approval_update',
          title:
            stage === 'cancel'
              ? 'Pengajuan Cuti Dibatalkan'
              : !approved
                ? 'Pengajuan Cuti/Izin Ditolak'
                : stage === 'supervisor'
                  ? 'Disetujui Supervisor, Menunggu HRD'
                  : 'Pengajuan Cuti/Izin Disetujui',
          message: `Pengajuan ${leaveReq.startDate} (${leaveReq.totalDays} hari): ${note || leaveReq.status}.`,
          isRead: false,
          relatedModule: 'leaves',
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: `LEAVE_${stage.toUpperCase()}`,
          targetType: 'leaveRequests',
          targetId: leaveReq.id,
          summary: `${stage} -> ${leaveReq.status} untuk ${leaveReq.employeeName}`,
        });

        return {
          statusCode: 200,
          body: { leaveRequest: leaveReq },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'leaves', entityId: leaveReq.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.post(
    '/api/hrm/calculate-leave-days',
    requireSession,
    asyncHandler((req, res) => {
      const parsed = leaveDaysSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Format tanggal cuti harus YYYY-MM-DD.');
      }
      const totalDays = calculateWorkingDays(parsed.data.startDate, parsed.data.endDate);
      if (totalDays <= 0) {
        throw new ValidationError('Rentang tanggal tidak menghasilkan hari kerja valid.');
      }
      return sendSuccess(res, { totalDays });
    }),
  );

  return router;
}
