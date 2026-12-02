import { Router } from 'express';
import { calculateWeightedKpiScore } from '../../shared/hrmLogic.ts';
import { hasPermissionCode, type KpiCycle, type KpiEvaluation } from '../../shared/types.ts';
import {
  kpiCalculateSchema,
  kpiCreateSchema,
  kpiCycleSchema,
  kpiCycleUpdateSchema,
  kpiReviewSchema,
  kpiSelfSchema,
} from '../../shared/validators.ts';
import { appendAudit, createEntityId, getStoreState } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import {
  assertExpectedVersion,
  asyncHandler,
  ForbiddenError,
  fromZodError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { executeIdempotentTransaction } from '../middleware/idempotency.ts';
import { broadcastHrmEvent } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated, sendSuccess } from '../utils/queryHelpers.ts';

export function createPerformanceRouter(): Router {
  const router = Router();

  // Module 6: List KPI Cycles & Evaluations
  router.get(
    '/api/hrm/kpi/cycles',
    requireSession,
    asyncHandler((_req, res) => {
      const state = getStoreState();
      return sendSuccess(res, { kpiCycles: state.kpiCycles });
    }),
  );

  router.post(
    '/api/hrm/kpi/cycles',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat membuat siklus evaluasi KPI.',
        'kpi.manage',
      );
      const parsed = kpiCycleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data siklus KPI tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const nowIso = new Date().toISOString();
        const cycle: KpiCycle = {
          id: createEntityId('cycle'),
          title: parsed.data.title,
          periodLabel: parsed.data.periodLabel,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          status: parsed.data.status,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.kpiCycles.unshift(cycle);
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_KPI_CYCLE',
          targetType: 'kpiCycles',
          targetId: cycle.id,
          summary: `Membuka siklus KPI ${cycle.title} (${cycle.periodLabel})`,
        });
        return {
          statusCode: 201,
          body: { kpiCycle: cycle },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: cycle.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/kpi/cycles/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat memperbarui siklus KPI.',
        'kpi.manage',
      );
      const parsed = kpiCycleUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan siklus KPI tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const cycle = draft.kpiCycles.find((c) => c.id === req.params.id);
        if (!cycle) throw new NotFoundError('Siklus KPI tidak ditemukan.');
        assertExpectedVersion(cycle, parsed.data.expectedVersion);

        if (parsed.data.title) cycle.title = parsed.data.title;
        if (parsed.data.periodLabel) cycle.periodLabel = parsed.data.periodLabel;
        if (parsed.data.startDate) cycle.startDate = parsed.data.startDate;
        if (parsed.data.endDate) cycle.endDate = parsed.data.endDate;
        if (parsed.data.status) cycle.status = parsed.data.status;
        cycle.version = (cycle.version || 1) + 1;
        cycle.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_KPI_CYCLE',
          targetType: 'kpiCycles',
          targetId: cycle.id,
          summary: `Memperbarui status siklus KPI ${cycle.title} menjadi ${cycle.status}`,
        });

        return {
          statusCode: 200,
          body: { kpiCycle: cycle },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: cycle.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.get(
    '/api/hrm/kpi',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'updatedAt', sortDir: 'desc', limit: 25 });

      const canReadAll =
        hasPermissionCode(perms, 'kpi.read_all') || hasPermissionCode(perms, 'kpi.manage');
      const canManageTeam = hasPermissionCode(perms, 'kpi.manage_team');

      let rows = canReadAll
        ? state.kpiEvaluations
        : state.kpiEvaluations.filter(
            (k) =>
              k.uid === user.uid ||
              k.employeeId === user.employeeId ||
              (canManageTeam && k.managerUid === user.uid),
          );

      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const cycleFilter = typeof req.query.cycleId === 'string' ? req.query.cycleId.trim() : '';
      const deptFilter = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
      if (statusFilter) rows = rows.filter((k) => k.status === statusFilter);
      if (cycleFilter) rows = rows.filter((k) => k.cycleId === cycleFilter);
      if (deptFilter) rows = rows.filter((k) => k.departmentId === deptFilter);
      if (query.search) {
        rows = rows.filter(
          (k) =>
            k.employeeName.toLowerCase().includes(query.search) ||
            k.kpiSummary.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['updatedAt', 'employeeName', 'finalScore', 'status'],
      );
      return sendPaginated(res, paged.items as unknown as KpiEvaluation[], paged.meta);
    }),
  );

  // Assign KPI Target
  router.post(
    '/api/hrm/kpi',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      requirePermission(
        req,
        'Tidak memiliki izin menetapkan target KPI.',
        'kpi.manage',
        'kpi.manage_team',
      );

      const parsed = kpiCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data target KPI tidak valid.');
      }
      if (
        parsed.data.itemTitles.length !== parsed.data.itemWeights.length ||
        parsed.data.itemTitles.length !== parsed.data.itemTargets.length
      ) {
        throw new ValidationError(
          'Jumlah judul indikator, bobot, dan target KPI harus sama persis.',
        );
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const targetEmp = draft.employees.find(
          (e) => e.id === parsed.data.employeeId || e.uid === parsed.data.uid,
        );
        if (!targetEmp) throw new NotFoundError('Karyawan target KPI tidak ditemukan.');

        const canManageAllKpi = hasPermissionCode(perms, 'kpi.manage');
        const isDirectManager =
          targetEmp.managerUid === user.uid || targetEmp.managerEmployeeId === user.employeeId;
        if (!canManageAllKpi && !isDirectManager) {
          throw new ForbiddenError(
            'Supervisor hanya dapat menetapkan KPI untuk anggota tim bawahan langsung.',
          );
        }

        const nowIso = new Date().toISOString();
        const kpi: KpiEvaluation = {
          id: createEntityId('kpi'),
          cycleId: parsed.data.cycleId || draft.kpiCycles[0]?.id || 'cycle-2026-q4',
          cycleTitle: parsed.data.cycleTitle || draft.kpiCycles[0]?.title || 'Evaluasi KPI',
          uid: targetEmp.uid,
          employeeId: targetEmp.id,
          employeeName: targetEmp.fullName,
          departmentId: targetEmp.departmentId,
          managerUid: targetEmp.managerUid || user.uid,
          kpiSummary: parsed.data.kpiSummary,
          itemTitles: parsed.data.itemTitles,
          itemWeights: parsed.data.itemWeights,
          itemTargets: parsed.data.itemTargets,
          itemActuals: parsed.data.itemTitles.map(() => ''),
          itemScores: parsed.data.itemTitles.map(() => 0),
          selfScore: 0,
          managerScore: 0,
          finalScore: 0,
          selfSummary: '',
          managerFeedback: '',
          status: 'assigned',
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        draft.kpiEvaluations.unshift(kpi);
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'ASSIGN_KPI',
          targetType: 'kpiEvaluations',
          targetId: kpi.id,
          summary: `Menetapkan target KPI untuk ${kpi.employeeName}`,
        });

        return {
          statusCode: 201,
          body: { kpiEvaluation: kpi },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: kpi.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Self-Assessment Submission
  router.post(
    '/api/hrm/kpi/:id/self',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];

      const parsed = kpiSelfSchema.safeParse({
        ...req.body,
        selfScore: Number(req.body?.selfScore ?? 0),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Input penilaian diri KPI tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const kpi = draft.kpiEvaluations.find((k) => k.id === req.params.id);
        if (!kpi) throw new NotFoundError('Evaluasi KPI tidak ditemukan.');

        const isOwner = kpi.uid === user.uid || kpi.employeeId === user.employeeId;
        if (!hasPermissionCode(perms, 'kpi.manage') && !(isOwner && hasPermissionCode(perms, 'kpi.self'))) {
          throw new ForbiddenError('Tidak dapat mengisi KPI milik karyawan lain.');
        }

        assertExpectedVersion(kpi, parsed.data.expectedVersion);

        kpi.itemActuals = parsed.data.itemActuals;
        kpi.selfScore = parsed.data.selfScore;
        kpi.selfSummary = parsed.data.selfSummary;
        kpi.status = 'self_submitted';
        kpi.version = (kpi.version || 1) + 1;
        kpi.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'SUBMIT_SELF_KPI',
          targetType: 'kpiEvaluations',
          targetId: kpi.id,
          summary: `${kpi.employeeName} mengirim penilaian diri KPI (${kpi.selfScore})`,
        });

        return {
          statusCode: 200,
          body: { kpiEvaluation: kpi },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: kpi.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Manager / HR Review
  router.post(
    '/api/hrm/kpi/:id/review',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];

      const parsed = kpiReviewSchema.safeParse({
        ...req.body,
        managerScore: Number(req.body?.managerScore ?? 0),
        finalScore: Number(req.body?.finalScore ?? 0),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Input penilaian akhir KPI tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const kpi = draft.kpiEvaluations.find((k) => k.id === req.params.id);
        if (!kpi) throw new NotFoundError('Evaluasi KPI tidak ditemukan.');

        const canManageAllKpi = hasPermissionCode(perms, 'kpi.manage');
        const canManageTeamKpi =
          hasPermissionCode(perms, 'kpi.manage_team') && kpi.managerUid === user.uid;
        if (!canManageAllKpi && !canManageTeamKpi) {
          throw new ForbiddenError(
            'Hanya atasan langsung tim atau HR Admin yang dapat menilai KPI.',
          );
        }

        assertExpectedVersion(kpi, parsed.data.expectedVersion);

        kpi.itemScores = parsed.data.itemScores;
        kpi.managerScore = parsed.data.managerScore;
        kpi.finalScore = parsed.data.finalScore;
        kpi.managerFeedback = parsed.data.managerFeedback;
        kpi.status = 'reviewed';
        kpi.version = (kpi.version || 1) + 1;
        kpi.updatedAt = new Date().toISOString();

        draft.notifications.unshift({
          id: createEntityId('notif'),
          recipientUid: kpi.uid,
          recipientEmployeeId: kpi.employeeId,
          type: 'kpi_update',
          title: 'Penilaian KPI Selesai',
          message: `Evaluasi KPI Anda telah dinilai dengan skor akhir ${kpi.finalScore}.`,
          isRead: false,
          relatedModule: 'profile',
          createdAt: kpi.updatedAt,
          updatedAt: kpi.updatedAt,
        });

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'REVIEW_KPI',
          targetType: 'kpiEvaluations',
          targetId: kpi.id,
          summary: `Menilai KPI ${kpi.employeeName} dengan skor akhir ${kpi.finalScore}`,
        });

        return {
          statusCode: 200,
          body: { kpiEvaluation: kpi },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: kpi.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/kpi/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      requirePermission(
        req,
        'Tidak memiliki izin menghapus target KPI.',
        'kpi.manage',
        'kpi.manage_team',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const kpi = draft.kpiEvaluations.find((k) => k.id === req.params.id);
        if (!kpi) throw new NotFoundError('Evaluasi KPI tidak ditemukan.');

        const canManageAllKpi = hasPermissionCode(perms, 'kpi.manage');
        const canManageTeamKpi =
          hasPermissionCode(perms, 'kpi.manage_team') && kpi.managerUid === user.uid;
        if (!canManageAllKpi && !canManageTeamKpi) {
          throw new ForbiddenError('Anda hanya dapat menghapus KPI anggota tim Anda.');
        }
        if (kpi.status === 'reviewed') {
          throw new ValidationError('Evaluasi KPI yang sudah selesai dinilai tidak dapat dihapus.');
        }

        draft.kpiEvaluations = draft.kpiEvaluations.filter((k) => k.id !== kpi.id);
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_KPI',
          targetType: 'kpiEvaluations',
          targetId: kpi.id,
          summary: `Menghapus kartu KPI ${kpi.employeeName} (${kpi.cycleTitle})`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'kpi', entityId: kpi.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.post(
    '/api/hrm/calculate-kpi',
    requireSession,
    asyncHandler((req, res) => {
      const parsed = kpiCalculateSchema.safeParse(req.body);
      if (!parsed.success || parsed.data.weights.length !== parsed.data.scores.length) {
        throw new ValidationError('Bobot dan nilai KPI harus memiliki panjang yang sama.');
      }
      return sendSuccess(res, {
        weightedScore: calculateWeightedKpiScore(parsed.data.weights, parsed.data.scores),
      });
    }),
  );

  return router;
}
