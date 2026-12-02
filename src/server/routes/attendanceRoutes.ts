import { Router } from 'express';
import {
  calculateAttendanceCheckoutMetrics,
  calculateHaversineDistanceMeters,
  determineAttendanceStatus,
} from '../../shared/hrmLogic.ts';
import { hasPermissionCode, type AttendanceLog } from '../../shared/types.ts';
import {
  attendanceUpdateSchema,
  checkoutCalculationSchema,
  clockInSchema,
  clockOutSchema,
  geofenceValidationSchema,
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

export function createAttendanceRouter(): Router {
  const router = Router();

  // Module 2: Paginated & role-scoped Presensi listing
  router.get(
    '/api/hrm/attendance',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'date', sortDir: 'desc', limit: 30 });

      const canReadAll =
        hasPermissionCode(perms, 'presensi.read_all') || hasPermissionCode(perms, 'presensi.manage');
      const canReadTeam = hasPermissionCode(perms, 'presensi.read_team');

      let rows = canReadAll
        ? state.attendanceLogs
        : state.attendanceLogs.filter(
            (a) =>
              a.uid === user.uid ||
              a.employeeId === user.employeeId ||
              (canReadTeam && a.managerUid === user.uid),
          );

      const dateFilter = typeof req.query.date === 'string' ? req.query.date.trim() : '';
      const deptFilter = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
      const empFilter = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : '';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const workModeFilter = typeof req.query.workMode === 'string' ? req.query.workMode.trim() : '';

      if (dateFilter) rows = rows.filter((a) => a.date === dateFilter);
      if (deptFilter) rows = rows.filter((a) => a.departmentId === deptFilter);
      if (empFilter) rows = rows.filter((a) => a.employeeId === empFilter);
      if (statusFilter) rows = rows.filter((a) => a.status === statusFilter);
      if (workModeFilter) rows = rows.filter((a) => a.workMode === workModeFilter);
      if (query.search) {
        rows = rows.filter(
          (a) =>
            a.employeeName.toLowerCase().includes(query.search) ||
            a.notes.toLowerCase().includes(query.search) ||
            a.shiftName.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['date', 'checkInTime', 'employeeName', 'status', 'workMode', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as AttendanceLog[], paged.meta);
    }),
  );

  // Clock-In Presensi (Live Selfie + Simplified GPS + Idempotent + Unique Per Day)
  router.post(
    '/api/hrm/attendance/clock-in',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      requirePermission(
        req,
        'Tidak memiliki izin melakukan presensi.',
        'presensi.self',
        'presensi.manage',
      );

      const parsed = clockInSchema.safeParse({
        ...req.body,
        checkInLat: Number(req.body?.checkInLat ?? 0),
        checkInLng: Number(req.body?.checkInLng ?? 0),
        distanceMeters: Number(req.body?.distanceMeters ?? 0),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data presensi masuk tidak valid.');
      }

      const rawPhoto = (parsed.data.photoDataUrl || '').trim();
      if (rawPhoto && !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawPhoto)) {
        throw new ValidationError('Format foto selfie presensi tidak valid.');
      }
      if (rawPhoto.length > 140000) {
        throw new ValidationError('Ukuran foto selfie presensi melebihi batas maksimal 140KB.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const employee =
          (parsed.data.employeeId
            ? draft.employees.find((e) => e.id === parsed.data.employeeId)
            : undefined) || draft.employees.find((e) => e.id === user.employeeId);
        if (!employee) throw new NotFoundError('Data karyawan tidak ditemukan.');
        if (employee.status === 'inactive' || employee.deletedAt) {
          throw new ForbiddenError('Karyawan nonaktif tidak dapat mencatat presensi.');
        }

        const canManagePresensi = hasPermissionCode(perms, 'presensi.manage');
        if (!canManagePresensi && employee.uid !== user.uid && employee.id !== user.employeeId) {
          throw new ForbiddenError('Tidak dapat melakukan clock-in presensi untuk karyawan lain.');
        }

        const existing = draft.attendanceLogs.find(
          (a) => a.employeeId === employee.id && a.date === parsed.data.date,
        );
        if (existing) {
          throw new ConflictError({
            code: 'DUPLICATE_RECORD',
            message: 'Presensi masuk untuk tanggal ini sudah tercatat.',
            latest: existing,
            currentVersion: existing.version || 1,
          });
        }

        const shift = draft.shifts.find((s) => s.id === parsed.data.shiftId);
        const office =
          draft.officeLocations.find((o) => o.id === employee.workLocationId) ||
          draft.officeLocations[0];
        let computedStatus = parsed.data.status;
        let computedDistance = parsed.data.distanceMeters;
        if (shift && office) {
          computedDistance = calculateHaversineDistanceMeters(
            parsed.data.checkInLat || office.latitude,
            parsed.data.checkInLng || office.longitude,
            office.latitude,
            office.longitude,
          );
          const evalRes = determineAttendanceStatus({
            checkInTime: parsed.data.checkInTime,
            shiftStartTime: shift.startTime,
            graceMinutes: shift.graceMinutes,
            distanceMeters: computedDistance,
            radiusMeters: office.radiusMeters,
            workMode: parsed.data.workMode,
          });
          computedStatus = evalRes.status;
        }

        const nowIso = new Date().toISOString();
        const log: AttendanceLog = {
          id: createEntityId('att'),
          uid: employee.uid,
          employeeId: employee.id,
          employeeName: employee.fullName,
          departmentId: employee.departmentId,
          managerUid: employee.managerUid,
          date: parsed.data.date,
          shiftId: parsed.data.shiftId,
          shiftName: parsed.data.shiftName,
          checkInTime: parsed.data.checkInTime,
          checkOutTime: '',
          checkInLat: parsed.data.checkInLat,
          checkInLng: parsed.data.checkInLng,
          distanceMeters: computedDistance,
          workMode: parsed.data.workMode,
          status: computedStatus,
          workDurationMinutes: 0,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
          photoDataUrl: rawPhoto,
          notes: parsed.data.notes.slice(0, 240),
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        draft.attendanceLogs.unshift(log);
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'ATTENDANCE_CLOCK_IN',
          targetType: 'attendanceLogs',
          targetId: log.id,
          summary: `Clock-in presensi ${log.employeeName} (${log.workMode}, jarak ${log.distanceMeters}m)`,
        });

        return {
          statusCode: 201,
          body: { log },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'attendance', entityId: log.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Clock-Out Presensi (with Version Check + Server Duration Calculation)
  router.post(
    '/api/hrm/attendance/clock-out',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      requirePermission(
        req,
        'Tidak memiliki izin melakukan presensi pulang.',
        'presensi.self',
        'presensi.manage',
      );

      const parsed = clockOutSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data presensi pulang tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const log = draft.attendanceLogs.find((a) => a.id === parsed.data.attendanceId);
        if (!log) throw new NotFoundError('Catatan presensi tidak ditemukan.');

        const canManagePresensi = hasPermissionCode(perms, 'presensi.manage');
        if (!canManagePresensi && log.uid !== user.uid && log.employeeId !== user.employeeId) {
          throw new ForbiddenError('Tidak dapat melakukan clock-out presensi untuk akun lain.');
        }

        assertExpectedVersion(log, parsed.data.expectedVersion);

        const shift = draft.shifts.find((s) => s.id === log.shiftId);
        const metrics =
          shift && /^\d{2}:\d{2}$/.test(log.checkInTime)
            ? calculateAttendanceCheckoutMetrics({
                checkInTime: log.checkInTime,
                checkOutTime: parsed.data.checkOutTime,
                shiftEndTime: shift.endTime,
              })
            : {
                workDurationMinutes: Number(parsed.data.workDurationMinutes || 0),
                earlyLeaveMinutes: Number(parsed.data.earlyLeaveMinutes || 0),
                overtimeMinutes: Number(parsed.data.overtimeMinutes || 0),
              };

        log.checkOutTime = parsed.data.checkOutTime;
        log.workDurationMinutes = metrics.workDurationMinutes;
        log.earlyLeaveMinutes = metrics.earlyLeaveMinutes;
        log.overtimeMinutes = metrics.overtimeMinutes;
        if (parsed.data.notes !== undefined) log.notes = parsed.data.notes.slice(0, 240);
        log.version = (log.version || 1) + 1;
        log.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'ATTENDANCE_CLOCK_OUT',
          targetType: 'attendanceLogs',
          targetId: log.id,
          summary: `Clock-out presensi ${log.employeeName} (${log.checkOutTime})`,
        });

        return {
          statusCode: 200,
          body: { log },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'attendance', entityId: log.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // HR/Admin Correction with Optimistic Concurrency Control
  router.patch(
    '/api/hrm/attendance/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Koreksi log presensi hanya untuk HR Admin atau Super Admin.',
        'presensi.manage',
      );

      const parsed = attendanceUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Input koreksi presensi tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const log = draft.attendanceLogs.find((a) => a.id === req.params.id);
        if (!log) throw new NotFoundError('Log presensi tidak ditemukan.');

        assertExpectedVersion(log, parsed.data.expectedVersion);

        if (parsed.data.checkInTime !== undefined) log.checkInTime = parsed.data.checkInTime;
        if (parsed.data.checkOutTime !== undefined) log.checkOutTime = parsed.data.checkOutTime;
        if (parsed.data.status !== undefined) log.status = parsed.data.status;
        if (parsed.data.notes !== undefined) log.notes = parsed.data.notes.slice(0, 240);

        const shift = draft.shifts.find((s) => s.id === log.shiftId);
        if (shift && /^\d{2}:\d{2}$/.test(log.checkInTime) && /^\d{2}:\d{2}$/.test(log.checkOutTime)) {
          const m = calculateAttendanceCheckoutMetrics({
            checkInTime: log.checkInTime,
            checkOutTime: log.checkOutTime,
            shiftEndTime: shift.endTime,
          });
          log.workDurationMinutes = m.workDurationMinutes;
          log.earlyLeaveMinutes = m.earlyLeaveMinutes;
          log.overtimeMinutes = m.overtimeMinutes;
        }

        log.version = (log.version || 1) + 1;
        log.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CORRECT_ATTENDANCE',
          targetType: 'attendanceLogs',
          targetId: log.id,
          summary: `Koreksi presensi ${log.employeeName} (${log.date}) oleh ${user.displayName}`,
        });

        return {
          statusCode: 200,
          body: { log },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'attendance', entityId: log.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Server-side Geofence & Checkout Calculation Helpers
  router.post(
    '/api/hrm/validate-geofence',
    requireSession,
    asyncHandler((req, res) => {
      const parsed = geofenceValidationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data koordinat atau jadwal shift tidak valid.');
      }

      const data = parsed.data;
      const distanceMeters = calculateHaversineDistanceMeters(
        data.latitude,
        data.longitude,
        data.officeLatitude,
        data.officeLongitude,
      );
      const evaluation = determineAttendanceStatus({
        checkInTime: data.checkInTime,
        shiftStartTime: data.shiftStartTime,
        graceMinutes: data.graceMinutes,
        distanceMeters,
        radiusMeters: data.radiusMeters,
        workMode: data.workMode,
      });

      return sendSuccess(res, {
        distanceMeters,
        withinRadius: evaluation.withinRadius,
        status: evaluation.status,
        lateMinutes: evaluation.lateMinutes,
      });
    }),
  );

  router.post(
    '/api/hrm/calculate-checkout',
    requireSession,
    asyncHandler((req, res) => {
      const parsed = checkoutCalculationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Format jam masuk/pulang atau shift tidak valid.');
      }
      return sendSuccess(res, calculateAttendanceCheckoutMetrics(parsed.data));
    }),
  );

  return router;
}
