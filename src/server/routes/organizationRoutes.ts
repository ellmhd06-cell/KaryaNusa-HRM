import { Router } from 'express';
import type { Department, OfficeLocation, Position, Shift } from '../../shared/types.ts';
import {
  companySettingsSchema,
  departmentSchema,
  departmentUpdateSchema,
  officeLocationSchema,
  officeLocationUpdateSchema,
  positionSchema,
  positionUpdateSchema,
  shiftSchema,
  shiftUpdateSchema,
} from '../../shared/validators.ts';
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

export function createOrganizationRouter(): Router {
  const router = Router();

  // Module 5: Departments
  router.get(
    '/api/hrm/departments',
    requireSession,
    asyncHandler((req, res) => {
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'name', sortDir: 'asc', limit: 50 });
      let rows = state.departments;
      if (query.search) {
        rows = rows.filter(
          (d) =>
            d.name.toLowerCase().includes(query.search) ||
            d.code.toLowerCase().includes(query.search),
        );
      }
      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['name', 'code', 'createdAt', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Department[], paged.meta);
    }),
  );

  router.post(
    '/api/hrm/departments',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengelola departemen.',
        'organization.manage',
      );

      const parsed = departmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Nama dan kode departemen wajib diisi.');
      }
      const code = parsed.data.code.toUpperCase();

      return executeIdempotentTransaction(req, res, (draft) => {
        if (draft.departments.some((d) => d.code === code)) {
          throw new ConflictError({
            code: 'DUPLICATE_RECORD',
            message: `Kode departemen ${code} sudah digunakan.`,
          });
        }

        const nowIso = new Date().toISOString();
        const dept: Department = {
          id: createEntityId('dept'),
          name: parsed.data.name,
          code,
          divisionName: parsed.data.divisionName,
          headName: parsed.data.headName || user.displayName,
          headUid: parsed.data.headUid || user.uid,
          description: parsed.data.description,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.departments.push(dept);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_DEPARTMENT',
          targetType: 'departments',
          targetId: dept.id,
          summary: `Menambahkan departemen ${dept.name} (${dept.code})`,
        });

        return {
          statusCode: 201,
          body: { department: dept },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'departments', entityId: dept.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/departments/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengubah departemen.',
        'organization.manage',
      );
      const parsed = departmentUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan departemen tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const dept = draft.departments.find((d) => d.id === req.params.id);
        if (!dept) throw new NotFoundError('Departemen tidak ditemukan.');

        assertExpectedVersion(dept, parsed.data.expectedVersion);

        if (parsed.data.code) {
          const nextCode = parsed.data.code.toUpperCase();
          if (draft.departments.some((d) => d.id !== dept.id && d.code === nextCode)) {
            throw new ConflictError({
              code: 'DUPLICATE_RECORD',
              message: `Kode departemen ${nextCode} sudah digunakan.`,
            });
          }
          dept.code = nextCode;
        }
        if (parsed.data.name) {
          dept.name = parsed.data.name;
          for (const emp of draft.employees) {
            if (emp.departmentId === dept.id) emp.departmentName = dept.name;
          }
          for (const pos of draft.positions) {
            if (pos.departmentId === dept.id) pos.departmentName = dept.name;
          }
        }
        if (parsed.data.divisionName) dept.divisionName = parsed.data.divisionName;
        if (parsed.data.headName !== undefined) dept.headName = parsed.data.headName;
        if (parsed.data.headUid !== undefined) dept.headUid = parsed.data.headUid;
        if (parsed.data.description !== undefined) dept.description = parsed.data.description;
        dept.version = (dept.version || 1) + 1;
        dept.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_DEPARTMENT',
          targetType: 'departments',
          targetId: dept.id,
          summary: `Memperbarui departemen ${dept.name} (${dept.code})`,
        });

        return {
          statusCode: 200,
          body: { department: dept },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'departments', entityId: dept.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/departments/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menghapus departemen.',
        'organization.manage',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const dept = draft.departments.find((d) => d.id === req.params.id);
        if (!dept) throw new NotFoundError('Departemen tidak ditemukan.');
        if (draft.employees.some((e) => e.departmentId === dept.id && !e.deletedAt)) {
          throw new ValidationError(
            'Departemen tidak dapat dihapus karena masih memiliki karyawan aktif.',
          );
        }
        if (draft.positions.some((p) => p.departmentId === dept.id)) {
          throw new ValidationError(
            'Hapus atau pindahkan master jabatan pada departemen ini terlebih dahulu.',
          );
        }

        draft.departments = draft.departments.filter((d) => d.id !== dept.id);
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_DEPARTMENT',
          targetType: 'departments',
          targetId: dept.id,
          summary: `Menghapus departemen ${dept.name} (${dept.code})`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'departments', entityId: dept.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Positions
  router.get(
    '/api/hrm/positions',
    requireSession,
    asyncHandler((req, res) => {
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'title', sortDir: 'asc', limit: 50 });
      let rows = state.positions;
      const deptFilter = typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
      if (deptFilter) rows = rows.filter((p) => p.departmentId === deptFilter);
      if (query.search) {
        rows = rows.filter(
          (p) =>
            p.title.toLowerCase().includes(query.search) ||
            p.code.toLowerCase().includes(query.search),
        );
      }
      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['title', 'code', 'gradeLevel', 'createdAt', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Position[], paged.meta);
    }),
  );

  router.post(
    '/api/hrm/positions',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengelola master jabatan.',
        'organization.manage',
      );

      const parsed = positionSchema.safeParse({
        ...req.body,
        baseSalaryMin: Number(req.body?.baseSalaryMin),
        baseSalaryMax: Number(req.body?.baseSalaryMax),
        isLeadership: Boolean(req.body?.isLeadership),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data jabatan tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const dept = draft.departments.find((d) => d.id === parsed.data.departmentId);
        if (!dept) throw new ValidationError('Departemen tidak ditemukan.');

        const nowIso = new Date().toISOString();
        const pos: Position = {
          id: createEntityId('pos'),
          code: parsed.data.code.toUpperCase(),
          title: parsed.data.title,
          departmentId: dept.id,
          departmentName: dept.name,
          gradeLevel: parsed.data.gradeLevel,
          baseSalaryMin: parsed.data.baseSalaryMin,
          baseSalaryMax: Math.max(parsed.data.baseSalaryMin, parsed.data.baseSalaryMax),
          isLeadership: parsed.data.isLeadership,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.positions.push(pos);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_POSITION',
          targetType: 'positions',
          targetId: pos.id,
          summary: `Menambahkan jabatan ${pos.title} (${pos.code})`,
        });

        return {
          statusCode: 201,
          body: { position: pos },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'positions', entityId: pos.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/positions/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengubah master jabatan.',
        'organization.manage',
      );
      const parsed = positionUpdateSchema.safeParse({
        ...req.body,
        ...(req.body?.baseSalaryMin !== undefined
          ? { baseSalaryMin: Number(req.body.baseSalaryMin) }
          : {}),
        ...(req.body?.baseSalaryMax !== undefined
          ? { baseSalaryMax: Number(req.body.baseSalaryMax) }
          : {}),
        ...(req.body?.isLeadership !== undefined
          ? { isLeadership: Boolean(req.body.isLeadership) }
          : {}),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan jabatan tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const pos = draft.positions.find((p) => p.id === req.params.id);
        if (!pos) throw new NotFoundError('Jabatan tidak ditemukan.');
        assertExpectedVersion(pos, parsed.data.expectedVersion);

        if (parsed.data.departmentId) {
          const dept = draft.departments.find((d) => d.id === parsed.data.departmentId);
          if (!dept) throw new ValidationError('Departemen tidak ditemukan.');
          pos.departmentId = dept.id;
          pos.departmentName = dept.name;
        }
        if (parsed.data.code) pos.code = parsed.data.code.toUpperCase();
        if (parsed.data.title) pos.title = parsed.data.title;
        if (parsed.data.gradeLevel) pos.gradeLevel = parsed.data.gradeLevel;
        if (typeof parsed.data.baseSalaryMin === 'number') {
          pos.baseSalaryMin = parsed.data.baseSalaryMin;
        }
        if (typeof parsed.data.baseSalaryMax === 'number') {
          pos.baseSalaryMax = Math.max(pos.baseSalaryMin, parsed.data.baseSalaryMax);
        }
        if (typeof parsed.data.isLeadership === 'boolean') {
          pos.isLeadership = parsed.data.isLeadership;
        }
        pos.version = (pos.version || 1) + 1;
        pos.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_POSITION',
          targetType: 'positions',
          targetId: pos.id,
          summary: `Memperbarui jabatan ${pos.title} (${pos.code})`,
        });

        return {
          statusCode: 200,
          body: { position: pos },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'positions', entityId: pos.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/positions/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menghapus master jabatan.',
        'organization.manage',
      );
      return executeIdempotentTransaction(req, res, (draft) => {
        const pos = draft.positions.find((p) => p.id === req.params.id);
        if (!pos) throw new NotFoundError('Jabatan tidak ditemukan.');
        draft.positions = draft.positions.filter((p) => p.id !== pos.id);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_POSITION',
          targetType: 'positions',
          targetId: pos.id,
          summary: `Menghapus jabatan ${pos.title} (${pos.code})`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'positions', entityId: pos.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Office Locations
  router.get(
    '/api/hrm/locations',
    requireSession,
    asyncHandler((req, res) => {
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'name', sortDir: 'asc', limit: 50 });
      const paged = applySortAndPagination(
        state.officeLocations as unknown as Record<string, unknown>[],
        query,
        ['name', 'radiusMeters', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as OfficeLocation[], paged.meta);
    }),
  );

  router.post(
    '/api/hrm/locations',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses mengelola lokasi presensi terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );

      const parsed = officeLocationSchema.safeParse({
        ...req.body,
        latitude: Number(req.body?.latitude),
        longitude: Number(req.body?.longitude),
        radiusMeters: Number(req.body?.radiusMeters ?? 250),
        isActive: req.body?.isActive !== false,
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Koordinat atau nama lokasi tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const nowIso = new Date().toISOString();
        const loc: OfficeLocation = {
          id: createEntityId('loc'),
          name: parsed.data.name,
          address: parsed.data.address,
          latitude: parsed.data.latitude,
          longitude: parsed.data.longitude,
          radiusMeters: parsed.data.radiusMeters,
          isActive: parsed.data.isActive,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.officeLocations.push(loc);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_OFFICE_LOCATION',
          targetType: 'officeLocations',
          targetId: loc.id,
          summary: `Menambahkan lokasi presensi GPS ${loc.name} (radius ${loc.radiusMeters}m)`,
        });

        return {
          statusCode: 201,
          body: { location: loc },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'locations', entityId: loc.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/locations/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses mengelola lokasi presensi terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );
      const parsed = officeLocationUpdateSchema.safeParse({
        ...req.body,
        ...(req.body?.latitude !== undefined ? { latitude: Number(req.body.latitude) } : {}),
        ...(req.body?.longitude !== undefined ? { longitude: Number(req.body.longitude) } : {}),
        ...(req.body?.radiusMeters !== undefined
          ? { radiusMeters: Number(req.body.radiusMeters) }
          : {}),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan lokasi kantor tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const loc = draft.officeLocations.find((l) => l.id === req.params.id);
        if (!loc) throw new NotFoundError('Lokasi kantor tidak ditemukan.');
        assertExpectedVersion(loc, parsed.data.expectedVersion);

        if (parsed.data.name) loc.name = parsed.data.name;
        if (parsed.data.address) loc.address = parsed.data.address;
        if (typeof parsed.data.latitude === 'number') loc.latitude = parsed.data.latitude;
        if (typeof parsed.data.longitude === 'number') loc.longitude = parsed.data.longitude;
        if (typeof parsed.data.radiusMeters === 'number') loc.radiusMeters = parsed.data.radiusMeters;
        if (typeof parsed.data.isActive === 'boolean') loc.isActive = parsed.data.isActive;
        loc.version = (loc.version || 1) + 1;
        loc.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_OFFICE_LOCATION',
          targetType: 'officeLocations',
          targetId: loc.id,
          summary: `Memperbarui lokasi geofence ${loc.name} (${loc.isActive ? 'Aktif' : 'Nonaktif'})`,
        });

        return {
          statusCode: 200,
          body: { location: loc },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'locations', entityId: loc.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/locations/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses menghapus lokasi presensi terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );
      return executeIdempotentTransaction(req, res, (draft) => {
        if (draft.officeLocations.length <= 1) {
          throw new ValidationError('Minimal harus tersedia satu lokasi kantor aktif di sistem.');
        }
        const loc = draft.officeLocations.find((l) => l.id === req.params.id);
        if (!loc) throw new NotFoundError('Lokasi kantor tidak ditemukan.');
        if (draft.employees.some((e) => e.workLocationId === loc.id && !e.deletedAt)) {
          throw new ValidationError(
            'Lokasi tidak dapat dihapus karena masih digunakan sebagai lokasi kerja karyawan aktif.',
          );
        }
        draft.officeLocations = draft.officeLocations.filter((l) => l.id !== loc.id);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_OFFICE_LOCATION',
          targetType: 'officeLocations',
          targetId: loc.id,
          summary: `Menghapus lokasi geofence ${loc.name}`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'locations', entityId: loc.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Shifts
  router.get(
    '/api/hrm/shifts',
    requireSession,
    asyncHandler((req, res) => {
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'name', sortDir: 'asc', limit: 50 });
      const paged = applySortAndPagination(
        state.shifts as unknown as Record<string, unknown>[],
        query,
        ['name', 'code', 'startTime', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Shift[], paged.meta);
    }),
  );

  router.post(
    '/api/hrm/shifts',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses mengelola shift kerja terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );

      const parsed = shiftSchema.safeParse({
        ...req.body,
        graceMinutes: Number(req.body?.graceMinutes ?? 15),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Nama dan kode shift wajib diisi.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const nowIso = new Date().toISOString();
        const shift: Shift = {
          id: createEntityId('shift'),
          name: parsed.data.name,
          code: parsed.data.code.toUpperCase(),
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
          graceMinutes: parsed.data.graceMinutes,
          workDaysLabel: parsed.data.workDaysLabel,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.shifts.push(shift);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_SHIFT',
          targetType: 'shifts',
          targetId: shift.id,
          summary: `Menambahkan shift presensi ${shift.name} (${shift.startTime}-${shift.endTime})`,
        });

        return {
          statusCode: 201,
          body: { shift },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'shifts', entityId: shift.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/shifts/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses mengelola shift kerja terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );
      const parsed = shiftUpdateSchema.safeParse({
        ...req.body,
        ...(req.body?.graceMinutes !== undefined
          ? { graceMinutes: Number(req.body.graceMinutes) }
          : {}),
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data pembaruan shift kerja tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const shift = draft.shifts.find((s) => s.id === req.params.id);
        if (!shift) throw new NotFoundError('Jadwal shift tidak ditemukan.');
        assertExpectedVersion(shift, parsed.data.expectedVersion);

        if (parsed.data.name) shift.name = parsed.data.name;
        if (parsed.data.code) shift.code = parsed.data.code.toUpperCase();
        if (parsed.data.startTime) shift.startTime = parsed.data.startTime;
        if (parsed.data.endTime) shift.endTime = parsed.data.endTime;
        if (typeof parsed.data.graceMinutes === 'number') {
          shift.graceMinutes = parsed.data.graceMinutes;
        }
        if (parsed.data.workDaysLabel) shift.workDaysLabel = parsed.data.workDaysLabel;
        shift.version = (shift.version || 1) + 1;
        shift.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_SHIFT',
          targetType: 'shifts',
          targetId: shift.id,
          summary: `Memperbarui shift ${shift.name} (${shift.startTime}-${shift.endTime})`,
        });

        return {
          statusCode: 200,
          body: { shift },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'shifts', entityId: shift.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.delete(
    '/api/hrm/shifts/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Akses menghapus shift kerja terbatas untuk HR Admin / Super Admin.',
        'presensi.manage',
      );
      return executeIdempotentTransaction(req, res, (draft) => {
        if (draft.shifts.length <= 1) {
          throw new ValidationError('Minimal harus tersedia satu jadwal shift di sistem.');
        }
        const shift = draft.shifts.find((s) => s.id === req.params.id);
        if (!shift) throw new NotFoundError('Jadwal shift tidak ditemukan.');
        if (draft.employees.some((e) => e.shiftId === shift.id && !e.deletedAt)) {
          throw new ValidationError(
            'Shift tidak dapat dihapus karena masih digunakan oleh karyawan aktif.',
          );
        }
        draft.shifts = draft.shifts.filter((s) => s.id !== shift.id);

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'DELETE_SHIFT',
          targetType: 'shifts',
          targetId: shift.id,
          summary: `Menghapus shift ${shift.name} (${shift.code})`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'shifts', entityId: shift.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Company Settings (Strictly Super Admin Only + Optimistic Concurrency)
  router.get(
    '/api/hrm/company-settings',
    requireSession,
    asyncHandler((_req, res) => {
      const state = getStoreState();
      return sendSuccess(res, { companySettings: state.companySettings });
    }),
  );

  router.patch(
    '/api/hrm/company-settings',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya Super Admin yang dapat mengubah pengaturan perusahaan dan tarif sistem.',
        'company.manage',
      );

      const parsed = companySettingsSchema.safeParse({
        companyName: req.body?.companyName,
        appName: req.body?.appName,
        officeCity: req.body?.officeCity,
        defaultWorkHours: Number(req.body?.defaultWorkHours),
        lateDeductionPerIncident: Number(req.body?.lateDeductionPerIncident),
        overtimeRatePerHour: Number(req.body?.overtimeRatePerHour),
        bpjsEmployeePercent: Number(req.body?.bpjsEmployeePercent),
        pph21FlatPercent: Number(req.body?.pph21FlatPercent),
        expectedVersion: req.body?.expectedVersion,
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Pengaturan perusahaan tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        assertExpectedVersion(draft.companySettings, parsed.data.expectedVersion);

        const { expectedVersion: _v, ...fields } = parsed.data;
        draft.companySettings = {
          ...draft.companySettings,
          ...fields,
          updatedByName: user.displayName,
          version: (draft.companySettings.version || 1) + 1,
          updatedAt: new Date().toISOString(),
        };

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_COMPANY_SETTINGS',
          targetType: 'companySettings',
          targetId: draft.companySettings.id,
          summary: `Memperbarui konfigurasi perusahaan ${draft.companySettings.companyName} (${draft.companySettings.appName})`,
        });

        return {
          statusCode: 200,
          body: { companySettings: draft.companySettings },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'companySettings', actorName: user.displayName });
          },
        };
      });
    }),
  );

  return router;
}
