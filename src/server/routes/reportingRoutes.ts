import { Router } from 'express';
import { formatHoursMinutesLong } from '../../shared/hrmLogic.ts';
import { hasPermissionCode, type AuditLog } from '../../shared/types.ts';
import { getStoreState, sanitizeUserForClient } from '../hrmStore.ts';
import { requirePermission, requireSession } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';
import { registerAuthedSseClient } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated, sendSuccess } from '../utils/queryHelpers.ts';

export function createReportingRouter(): Router {
  const router = Router();

  // Live SSE Real-Time Synchronization Stream (Authenticated, targeted session_revoked capable)
  router.get('/api/hrm/events', requireSession, (req: AuthedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const uid = req.sessionUser?.uid || '';
    res.write(`event: connected\ndata: ${JSON.stringify({ uid })}\n\n`);
    const unregister = registerAuthedSseClient(res, uid);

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

  // Permission-Scoped Real-Time Bootstrap Snapshot
  router.get(
    '/api/hrm/bootstrap',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();

      const canReadAllEmployees =
        hasPermissionCode(perms, 'employees.read_all') || hasPermissionCode(perms, 'employees.manage');
      const canReadTeamEmployees = hasPermissionCode(perms, 'employees.read_team');

      const canReadAllPresensi =
        hasPermissionCode(perms, 'presensi.read_all') || hasPermissionCode(perms, 'presensi.manage');
      const canReadTeamPresensi = hasPermissionCode(perms, 'presensi.read_team');

      const canReadAllLeaves =
        hasPermissionCode(perms, 'leaves.read_all') || hasPermissionCode(perms, 'leaves.approve_hrd');
      const canApproveSupvLeaves = hasPermissionCode(perms, 'leaves.approve_supervisor');

      const canReadPayroll =
        hasPermissionCode(perms, 'payroll.read_all') || hasPermissionCode(perms, 'payroll.manage');

      const canReadAllKpi =
        hasPermissionCode(perms, 'kpi.read_all') || hasPermissionCode(perms, 'kpi.manage');
      const canManageTeamKpi = hasPermissionCode(perms, 'kpi.manage_team');

      const canManageComms = hasPermissionCode(perms, 'communications.manage');
      const canReadAudit = hasPermissionCode(perms, 'audit.read');
      const canManageUsersOrRoles =
        hasPermissionCode(perms, 'users.manage') || hasPermissionCode(perms, 'roles.manage');

      const selfEmp = state.employees.find((e) => e.id === user.employeeId || e.uid === user.uid);

      const employees = canReadAllEmployees
        ? state.employees
        : canReadTeamEmployees
          ? state.employees.filter(
              (e) =>
                e.uid === user.uid ||
                e.id === user.employeeId ||
                e.managerUid === user.uid ||
                e.managerEmployeeId === user.employeeId ||
                (selfEmp?.managerEmployeeId ? e.id === selfEmp.managerEmployeeId : false),
            )
          : state.employees.filter(
              (e) =>
                e.uid === user.uid ||
                e.id === user.employeeId ||
                (selfEmp?.managerEmployeeId ? e.id === selfEmp.managerEmployeeId : false),
            );

      const attendanceLogs = canReadAllPresensi
        ? state.attendanceLogs
        : state.attendanceLogs.filter(
            (a) =>
              a.uid === user.uid ||
              a.employeeId === user.employeeId ||
              (canReadTeamPresensi && a.managerUid === user.uid),
          );

      const leaveRequests = canReadAllLeaves
        ? state.leaveRequests
        : state.leaveRequests.filter(
            (l) =>
              l.uid === user.uid ||
              l.employeeId === user.employeeId ||
              (canApproveSupvLeaves && l.managerUid === user.uid),
          );

      const payslips = canReadPayroll
        ? state.payslips
        : state.payslips.filter(
            (p) =>
              (p.uid === user.uid || p.employeeId === user.employeeId) &&
              (p.status === 'published' || p.status === 'paid'),
          );

      const kpiEvaluations = canReadAllKpi
        ? state.kpiEvaluations
        : state.kpiEvaluations.filter(
            (k) =>
              k.uid === user.uid ||
              k.employeeId === user.employeeId ||
              (canManageTeamKpi && k.managerUid === user.uid),
          );

      const announcements = state.announcements.filter(
        (a) =>
          canManageComms || canReadAllEmployees || a.targetRole === 'all' || a.targetRole === user.role,
      );

      const notifications = canManageComms
        ? state.notifications
        : state.notifications.filter(
            (n) => n.recipientUid === user.uid || n.recipientEmployeeId === user.employeeId,
          );

      return res.json({
        departments: state.departments,
        positions: state.positions,
        employees,
        employmentContracts: canReadAllEmployees
          ? state.employmentContracts
          : state.employmentContracts.filter((c) => c.employeeId === user.employeeId),
        officeLocations: state.officeLocations,
        shifts: state.shifts,
        attendanceLogs: [...attendanceLogs].sort((a, b) =>
          `${b.date}${b.checkInTime}`.localeCompare(`${a.date}${a.checkInTime}`),
        ),
        leaveTypes: state.leaveTypes,
        leaveBalances: canReadAllLeaves
          ? state.leaveBalances
          : state.leaveBalances.filter((b) => b.employeeId === user.employeeId),
        leaveRequests: [...leaveRequests].sort((a, b) => b.startDate.localeCompare(a.startDate)),
        payrollRuns: canReadPayroll ? state.payrollRuns : [],
        payslips,
        kpiCycles: state.kpiCycles,
        kpiEvaluations,
        announcements: [...announcements].sort((a, b) => Number(b.isPinned) - Number(a.isPinned)),
        notifications,
        usersList: canManageUsersOrRoles
          ? state.users.map(sanitizeUserForClient)
          : [sanitizeUserForClient(user)],
        permissions: state.permissions,
        userPermissions: perms,
        rolePermissions: canManageUsersOrRoles ? state.rolePermissions : { [user.role]: perms },
        auditLogs: canReadAudit ? state.auditLogs : [],
        companySettings: state.companySettings,
      });
    }),
  );

  // Module 9: Company Summary Report
  router.get(
    '/api/hrm/reports/summary',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(req, 'Akses laporan HRM dibatasi.', 'reports.read');
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();

      const canReadAllEmp =
        hasPermissionCode(perms, 'employees.read_all') || hasPermissionCode(perms, 'employees.manage');
      const scopedEmps = canReadAllEmp
        ? state.employees
        : state.employees.filter((e) => e.managerUid === user.uid || e.uid === user.uid);

      const activeCount = scopedEmps.filter((e) => e.status === 'active' && !e.deletedAt).length;
      const inactiveCount = scopedEmps.filter((e) => e.status === 'inactive' || Boolean(e.deletedAt)).length;
      const canReadAllPresensi =
        hasPermissionCode(perms, 'presensi.read_all') || hasPermissionCode(perms, 'presensi.manage');
      const scopedLogs = canReadAllPresensi
        ? state.attendanceLogs
        : state.attendanceLogs.filter((a) => a.managerUid === user.uid || a.uid === user.uid);

      return sendSuccess(res, {
        summary: {
          totalEmployees: scopedEmps.length,
          activeEmployees: activeCount,
          inactiveEmployees: inactiveCount,
          totalAttendanceRecords: scopedLogs.length,
          onTimeCount: scopedLogs.filter((l) => l.status === 'on_time').length,
          lateCount: scopedLogs.filter((l) => l.status === 'late').length,
          outsideRadiusCount: scopedLogs.filter((l) => l.status === 'outside_radius').length,
          pendingLeaves: state.leaveRequests.filter((l) => l.status.startsWith('pending_')).length,
        },
      });
    }),
  );

  // Attendance Report with "X Jam Y Menit" formatting
  router.get(
    '/api/hrm/reports/attendance',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(req, 'Akses laporan presensi dibatasi.', 'reports.read');
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'date', sortDir: 'desc', limit: 30 });

      const canReadAll =
        hasPermissionCode(perms, 'presensi.read_all') || hasPermissionCode(perms, 'presensi.manage');
      let logs = canReadAll
        ? state.attendanceLogs
        : state.attendanceLogs.filter((a) => a.managerUid === user.uid || a.uid === user.uid);

      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      if (startDate) logs = logs.filter((l) => l.date >= startDate);
      if (endDate) logs = logs.filter((l) => l.date <= endDate);

      const enriched = logs.map((l) => ({
        ...l,
        earlyLeaveLabel: l.earlyLeaveMinutes ? `Pulang lebih awal: ${formatHoursMinutesLong(l.earlyLeaveMinutes)}` : '',
        overtimeLabel: l.overtimeMinutes ? `Pulang lebih lama: ${formatHoursMinutesLong(l.overtimeMinutes)}` : '',
        workDurationLabel: l.workDurationMinutes ? formatHoursMinutesLong(l.workDurationMinutes) : '-',
      }));

      const paged = applySortAndPagination(
        enriched as unknown as Record<string, unknown>[],
        query,
        ['date', 'employeeName', 'status', 'workDurationMinutes'],
      );
      return sendPaginated(res, paged.items, paged.meta);
    }),
  );

  router.get(
    '/api/hrm/reports/leaves',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(req, 'Akses laporan cuti dibatasi.', 'reports.read');
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const canReadAll =
        hasPermissionCode(perms, 'leaves.read_all') || hasPermissionCode(perms, 'leaves.approve_hrd');
      const rows = canReadAll
        ? state.leaveRequests
        : state.leaveRequests.filter((l) => l.managerUid === user.uid || l.uid === user.uid);
      return sendSuccess(res, {
        leaves: rows,
        totalsByStatus: {
          pending_supervisor: rows.filter((r) => r.status === 'pending_supervisor').length,
          pending_hrd: rows.filter((r) => r.status === 'pending_hrd').length,
          approved: rows.filter((r) => r.status === 'approved').length,
          rejected: rows.filter((r) => r.status === 'rejected').length,
        },
      });
    }),
  );

  router.get(
    '/api/hrm/reports/payroll',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(
        req,
        'Akses laporan payroll hanya untuk HR Admin, Payroll, dan Management.',
        'payroll.read_all',
        'payroll.manage',
      );
      const state = getStoreState();
      return sendSuccess(res, { payrollRuns: state.payrollRuns });
    }),
  );

  router.get(
    '/api/hrm/reports/kpi',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(req, 'Akses laporan KPI dibatasi.', 'reports.read');
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const canReadAll = hasPermissionCode(perms, 'kpi.read_all') || hasPermissionCode(perms, 'kpi.manage');
      const rows = canReadAll
        ? state.kpiEvaluations
        : state.kpiEvaluations.filter((k) => k.managerUid === user.uid || k.uid === user.uid);
      return sendSuccess(res, { kpiEvaluations: rows });
    }),
  );

  // Paginated Security Audit Logs
  router.get(
    '/api/hrm/audit-logs',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      requirePermission(req, 'Akses jejak audit dibatasi.', 'audit.read');
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'createdAt', sortDir: 'desc', limit: 40 });
      let rows = state.auditLogs;

      const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
      if (actionFilter) rows = rows.filter((a) => a.action === actionFilter);
      if (query.search) {
        rows = rows.filter(
          (a) =>
            a.summary.toLowerCase().includes(query.search) ||
            a.actorEmail.toLowerCase().includes(query.search) ||
            a.action.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['createdAt', 'action', 'actorRole', 'targetType'],
      );
      return sendPaginated(res, paged.items as unknown as AuditLog[], paged.meta);
    }),
  );

  return router;
}
