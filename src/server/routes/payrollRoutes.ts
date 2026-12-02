import { Router } from 'express';
import { calculateMonthlyPayslip } from '../../shared/hrmLogic.ts';
import { hasPermissionCode, type PayrollRun, type Payslip } from '../../shared/types.ts';
import { payrollCalculateSchema, payrollGenerateSchema } from '../../shared/validators.ts';
import { appendAudit, createEntityId, getStoreState } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import {
  assertExpectedVersion,
  asyncHandler,
  ConflictError,
  fromZodError,
  NotFoundError,
  ValidationError,
} from '../middleware/errorHandler.ts';
import { executeIdempotentTransaction } from '../middleware/idempotency.ts';
import { broadcastHrmEvent } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated, sendSuccess } from '../utils/queryHelpers.ts';

export function createPayrollRouter(): Router {
  const router = Router();

  // Module 4: List Payroll Runs (HR / Payroll / Management)
  router.get(
    '/api/hrm/payroll/runs',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(
        req,
        'Akses rekapitulasi payroll dibatasi.',
        'payroll.read_all',
        'payroll.manage',
      );
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'periodKey', sortDir: 'desc', limit: 24 });
      let rows = state.payrollRuns;

      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const periodFilter = typeof req.query.periodKey === 'string' ? req.query.periodKey.trim() : '';
      if (statusFilter) rows = rows.filter((r) => r.status === statusFilter);
      if (periodFilter) rows = rows.filter((r) => r.periodKey === periodFilter);
      if (query.search) {
        rows = rows.filter(
          (r) =>
            r.periodLabel.toLowerCase().includes(query.search) ||
            r.periodKey.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['periodKey', 'createdAt', 'totalNetPay', 'status', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as PayrollRun[], paged.meta);
    }),
  );

  // List Payslips (role-scoped; preserves historical payslips even for terminated employees)
  router.get(
    '/api/hrm/payroll/payslips',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'periodKey', sortDir: 'desc', limit: 30 });

      const canReadAll =
        hasPermissionCode(perms, 'payroll.read_all') || hasPermissionCode(perms, 'payroll.manage');

      let rows = canReadAll
        ? state.payslips
        : state.payslips.filter(
            (p) =>
              (p.uid === user.uid || p.employeeId === user.employeeId) &&
              (p.status === 'published' || p.status === 'paid'),
          );

      const periodFilter = typeof req.query.periodKey === 'string' ? req.query.periodKey.trim() : '';
      const empFilter = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : '';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      if (periodFilter) rows = rows.filter((p) => p.periodKey === periodFilter);
      if (empFilter && canReadAll) rows = rows.filter((p) => p.employeeId === empFilter);
      if (statusFilter) rows = rows.filter((p) => p.status === statusFilter);
      if (query.search) {
        rows = rows.filter(
          (p) =>
            p.employeeName.toLowerCase().includes(query.search) ||
            p.nip.toLowerCase().includes(query.search) ||
            p.periodLabel.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['periodKey', 'employeeName', 'netSalary', 'status', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Payslip[], paged.meta);
    }),
  );

  // Generate Payroll for Active Employees Only (preserving past runs/slips for offboarded staff)
  router.post(
    '/api/hrm/payroll/generate',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menjalankan proses payroll.',
        'payroll.manage',
      );

      const parsed = payrollGenerateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Format periode payroll tidak valid.');
      }

      const { periodKey, periodLabel } = parsed.data;

      return executeIdempotentTransaction(req, res, (draft) => {
        const existingRun = draft.payrollRuns.find((r) => r.periodKey === periodKey);
        if (existingRun) {
          throw new ConflictError({
            code: 'DUPLICATE_RECORD',
            message: `Payroll periode ${periodLabel} sudah dibuat.`,
            latest: existingRun,
            currentVersion: existingRun.version || 1,
          });
        }

        const activeEmployees = draft.employees.filter(
          (e) => e.status === 'active' && !e.deletedAt,
        );
        const nowIso = new Date().toISOString();
        const runId = createEntityId('run');

        const newSlips: Payslip[] = activeEmployees.map((emp) => {
          const comp = draft.compensations[emp.id] || {
            baseSalary: 10000000,
            fixedAllowance: 1000000,
            mealAllowancePerDay: 50000,
            transportAllowancePerDay: 40000,
          };
          const empLogs = draft.attendanceLogs.filter(
            (a) => a.employeeId === emp.id && a.date.startsWith(periodKey),
          );
          const empLeaves = draft.leaveRequests.filter(
            (l) =>
              l.employeeId === emp.id &&
              l.status === 'approved' &&
              l.startDate.startsWith(periodKey),
          );
          const presentDays = empLogs.length > 0 ? empLogs.length : 22;
          const lateCount = empLogs.filter((l) => l.status === 'late').length;
          const totalOvertimeMinutes = empLogs.reduce((s, l) => s + (l.overtimeMinutes || 0), 0);
          const overtimeHours = Math.round((totalOvertimeMinutes / 60) * 100) / 100;
          const leaveDays = empLeaves.reduce((s, l) => s + l.totalDays, 0);

          const calc = calculateMonthlyPayslip({
            employeeId: emp.id,
            baseSalary: comp.baseSalary,
            fixedAllowance: comp.fixedAllowance,
            mealAllowancePerDay: comp.mealAllowancePerDay,
            transportAllowancePerDay: comp.transportAllowancePerDay,
            presentDays,
            lateCount,
            overtimeHours,
            lateDeductionPerIncident: draft.companySettings.lateDeductionPerIncident,
            bpjsRatePercent: draft.companySettings.bpjsEmployeePercent,
            pph21RatePercent: draft.companySettings.pph21FlatPercent,
          });

          return {
            id: createEntityId('slip'),
            payrollRunId: runId,
            periodKey,
            periodLabel,
            uid: emp.uid,
            employeeId: emp.id,
            employeeName: emp.fullName,
            nip: emp.nip,
            departmentName: emp.departmentName,
            jobTitle: emp.jobTitle,
            presentDays,
            lateCount,
            leaveDays,
            baseSalary: comp.baseSalary,
            fixedAllowance: comp.fixedAllowance,
            attendanceAllowance: calc.attendanceAllowance,
            overtimePay: calc.overtimePay,
            lateDeduction: calc.lateDeduction,
            bpjsDeduction: calc.bpjsDeduction,
            taxPph21: calc.taxPph21,
            netSalary: calc.netSalary,
            status: 'published',
            createdAt: nowIso,
            updatedAt: nowIso,
          };
        });

        const totalGrossPay = newSlips.reduce(
          (s, p) => s + p.baseSalary + p.fixedAllowance + p.attendanceAllowance + p.overtimePay,
          0,
        );
        const totalDeductions = newSlips.reduce(
          (s, p) => s + p.lateDeduction + p.bpjsDeduction + p.taxPph21,
          0,
        );
        const totalNetPay = newSlips.reduce((s, p) => s + p.netSalary, 0);

        const run: PayrollRun = {
          id: runId,
          periodKey,
          periodLabel,
          status: 'finalized',
          totalEmployees: newSlips.length,
          totalGrossPay,
          totalDeductions,
          totalNetPay,
          createdByUid: user.uid,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        draft.payrollRuns.unshift(run);
        draft.payslips.unshift(...newSlips);

        for (const slip of newSlips) {
          draft.notifications.unshift({
            id: createEntityId('notif'),
            recipientUid: slip.uid,
            recipientEmployeeId: slip.employeeId,
            type: 'payroll_info',
            title: `Slip Gaji ${periodLabel} Tersedia`,
            message: `Slip gaji Anda untuk periode ${periodLabel} telah diterbitkan.`,
            isRead: false,
            relatedModule: 'payslip',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'GENERATE_PAYROLL',
          targetType: 'payrollRuns',
          targetId: runId,
          summary: `Menerbitkan payroll ${periodLabel} (${newSlips.length} slip gaji)`,
        });

        return {
          statusCode: 201,
          body: { payrollRun: run, payslips: newSlips },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'payroll', entityId: runId, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Mark Payroll Paid (Atomic + Optimistic Version)
  router.post(
    '/api/hrm/payroll/:id/mark-paid',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menandai payroll lunas.',
        'payroll.manage',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const run = draft.payrollRuns.find((r) => r.id === req.params.id);
        if (!run) throw new NotFoundError('Periode payroll tidak ditemukan.');

        assertExpectedVersion(run, req.body?.expectedVersion);

        const nowIso = new Date().toISOString();
        run.status = 'paid';
        run.version = (run.version || 1) + 1;
        run.updatedAt = nowIso;
        for (const slip of draft.payslips) {
          if (slip.payrollRunId === run.id) {
            slip.status = 'paid';
            slip.updatedAt = nowIso;
          }
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'MARK_PAYROLL_PAID',
          targetType: 'payrollRuns',
          targetId: run.id,
          summary: `Menandai lunas payroll ${run.periodLabel}`,
        });

        return {
          statusCode: 200,
          body: { payrollRun: run },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'payroll', entityId: run.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Delete / Revert Non-Paid Payroll Run
  router.delete(
    '/api/hrm/payroll/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat membatalkan batch payroll.',
        'payroll.manage',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const run = draft.payrollRuns.find((r) => r.id === req.params.id);
        if (!run) throw new NotFoundError('Periode payroll tidak ditemukan.');
        if (run.status === 'paid') {
          throw new ValidationError(
            'Batch payroll yang sudah berstatus Lunas (Paid) tidak dapat dihapus untuk menjaga audit keuangan.',
          );
        }

        draft.payrollRuns = draft.payrollRuns.filter((r) => r.id !== run.id);
        draft.payslips = draft.payslips.filter((s) => s.payrollRunId !== run.id);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_PAYROLL_RUN',
          targetType: 'payrollRuns',
          targetId: run.id,
          summary: `Membatalkan batch payroll ${run.periodLabel} (${run.totalEmployees} slip)`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'payroll', entityId: run.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Server-side Batch Payroll Calculator
  router.post(
    '/api/hrm/calculate-payroll',
    requireSession,
    asyncHandler((req, res) => {
      const parsed = payrollCalculateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Parameter kalkulasi payroll tidak valid.');
      }

      const results = parsed.data.items.map((item) => calculateMonthlyPayslip(item));
      const summary = results.reduce(
        (acc, row) => ({
          totalEmployees: acc.totalEmployees + 1,
          totalGrossPay: acc.totalGrossPay + row.grossPay,
          totalDeductions: acc.totalDeductions + row.totalDeductions,
          totalNetPay: acc.totalNetPay + row.netSalary,
        }),
        { totalEmployees: 0, totalGrossPay: 0, totalDeductions: 0, totalNetPay: 0 },
      );
      return sendSuccess(res, { results, summary });
    }),
  );

  return router;
}
