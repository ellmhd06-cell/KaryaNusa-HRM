import { Router } from 'express';
import {
  ALL_PERMISSION_CODES,
  hasPermissionCode,
  type Employee,
  type PermissionCode,
  type UserRole,
} from '../../shared/types.ts';
import {
  adminResetPasswordSchema,
  employeeUpdateSchema,
  newEmployeeSchema,
  rolePermissionsUpdateSchema,
  terminateEmployeeSchema,
  userStatusSchema,
} from '../../shared/validators.ts';
import {
  appendAudit,
  createEntityId,
  getStoreState,
  hashPasswordScrypt,
  sanitizeUserForClient,
  type HrmDatabaseState,
  type StoredUserAccount,
} from '../hrmStore.ts';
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
import { broadcastHrmEvent, broadcastSessionRevoked } from '../services/realtimeBus.ts';
import type { AuthedRequest } from '../types.ts';
import { applySortAndPagination, parseListQuery, sendPaginated, sendSuccess } from '../utils/queryHelpers.ts';

function generateUniqueCompanyEmail(state: HrmDatabaseState, fullName: string, nip: string): string {
  const slug =
    fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 32) || 'karyawan';
  let candidate = `${slug}@karyanusa.co.id`;
  if (!state.users.some((u) => u.email.toLowerCase() === candidate)) {
    return candidate;
  }
  const nipSuffix = nip.toLowerCase().replace(/[^a-z0-9]/g, '');
  candidate = `${slug}.${nipSuffix || Date.now().toString().slice(-4)}@karyanusa.co.id`;
  return candidate;
}

function getVisibleEmployeesForActor(
  state: HrmDatabaseState,
  user: StoredUserAccount,
  perms: PermissionCode[],
): Employee[] {
  const canReadAll =
    hasPermissionCode(perms, 'employees.read_all') || hasPermissionCode(perms, 'employees.manage');
  if (canReadAll) return state.employees;

  const selfEmp = state.employees.find((e) => e.id === user.employeeId || e.uid === user.uid);
  const canReadTeam = hasPermissionCode(perms, 'employees.read_team');
  if (canReadTeam) {
    return state.employees.filter(
      (e) =>
        e.uid === user.uid ||
        e.id === user.employeeId ||
        e.managerUid === user.uid ||
        e.managerEmployeeId === user.employeeId ||
        (selfEmp?.managerEmployeeId ? e.id === selfEmp.managerEmployeeId : false),
    );
  }
  return state.employees.filter(
    (e) =>
      e.uid === user.uid ||
      e.id === user.employeeId ||
      (selfEmp?.managerEmployeeId ? e.id === selfEmp.managerEmployeeId : false),
  );
}

export function createEmployeeRouter(): Router {
  const router = Router();

  // Module 1: List employees with role scoping, filter, search, sort & pagination
  router.get(
    '/api/hrm/employees',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const query = parseListQuery(req, { sortBy: 'fullName', sortDir: 'asc', limit: 25 });

      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
      const departmentIdFilter =
        typeof req.query.departmentId === 'string' ? req.query.departmentId.trim() : '';
      const employmentTypeFilter =
        typeof req.query.employmentType === 'string' ? req.query.employmentType.trim() : '';

      let rows = getVisibleEmployeesForActor(state, user, perms);

      if (statusFilter && statusFilter !== 'all') {
        rows = rows.filter((e) => e.status === statusFilter);
      }
      if (departmentIdFilter) {
        rows = rows.filter((e) => e.departmentId === departmentIdFilter);
      }
      if (employmentTypeFilter) {
        rows = rows.filter((e) => e.employmentType === employmentTypeFilter);
      }
      if (query.search) {
        rows = rows.filter(
          (e) =>
            e.fullName.toLowerCase().includes(query.search) ||
            e.nip.toLowerCase().includes(query.search) ||
            e.jobTitle.toLowerCase().includes(query.search) ||
            e.departmentName.toLowerCase().includes(query.search),
        );
      }

      const paged = applySortAndPagination(
        rows as unknown as Record<string, unknown>[],
        query,
        ['fullName', 'nip', 'joinDate', 'departmentName', 'status', 'updatedAt'],
      );
      return sendPaginated(res, paged.items as unknown as Employee[], paged.meta);
    }),
  );

  // Single employee detail (role-scoped)
  router.get(
    '/api/hrm/employees/:id',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const visible = getVisibleEmployeesForActor(state, user, perms);
      const emp = visible.find((e) => e.id === req.params.id);
      if (!emp) {
        const exists = state.employees.some((e) => e.id === req.params.id);
        if (exists) {
          throw new ForbiddenError('Anda tidak memiliki izin melihat profil karyawan ini.');
        }
        throw new NotFoundError('Karyawan tidak ditemukan.');
      }
      return sendSuccess(res, { employee: emp });
    }),
  );

  // Employee compensation
  router.get(
    '/api/hrm/employees/:id/compensation',
    requireSession,
    asyncHandler((req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const state = getStoreState();
      const emp = state.employees.find((e) => e.id === req.params.id);
      if (!emp) throw new NotFoundError('Karyawan tidak ditemukan.');

      const canView =
        hasPermissionCode(perms, 'employees.manage') ||
        hasPermissionCode(perms, 'payroll.manage') ||
        hasPermissionCode(perms, 'payroll.read_all') ||
        emp.uid === user.uid ||
        emp.id === user.employeeId;

      if (!canView) {
        throw new ForbiddenError('Akses data kompensasi dibatasi.');
      }
      return sendSuccess(res, { compensation: state.compensations[emp.id] || null });
    }),
  );

  // Create Employee + Compensation + Contract + Leave Balance + Auto Active Demo Account
  router.post(
    '/api/hrm/employees',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat menambah data karyawan.',
        'employees.manage',
      );

      const parsed = newEmployeeSchema.safeParse({
        nip: req.body?.nip,
        fullName: req.body?.fullName,
        jobTitle: req.body?.jobTitle,
        departmentId: req.body?.departmentId,
        employmentType: req.body?.employmentType,
        joinDate: req.body?.joinDate,
        baseSalary: Number(req.body?.baseSalary),
        fixedAllowance: Number(req.body?.fixedAllowance),
        bankName: req.body?.bankName || 'BCA',
        bankAccountMasked: req.body?.bankAccountMasked || '****-****-1029',
        role: req.body?.role || 'employee',
      });
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Data karyawan tidak valid.');
      }

      const assignedRole: UserRole = parsed.data.role || 'employee';
      if (assignedRole === 'super_admin' && user.role !== 'super_admin') {
        throw new ForbiddenError('Hanya Super Admin yang dapat membuat akun Super Admin.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        if (draft.employees.some((e) => e.nip.toLowerCase() === parsed.data.nip.toLowerCase())) {
          throw new ConflictError({
            code: 'DUPLICATE_RECORD',
            message: `NIP ${parsed.data.nip} sudah terdaftar.`,
          });
        }

        const dept = draft.departments.find((d) => d.id === parsed.data.departmentId);
        if (!dept) {
          throw new ValidationError('Departemen tidak ditemukan.');
        }

        const managerEmp = draft.employees.find((e) => e.id === req.body?.managerEmployeeId);
        const nowIso = new Date().toISOString();
        const empId = createEntityId('emp');
        const uid = createEntityId('usr');
        const defaultDemoPass = process.env.DEMO_DEFAULT_PASSWORD || 'KaryaNusa#2026';
        const userEmail = generateUniqueCompanyEmail(draft, parsed.data.fullName, parsed.data.nip);

        const newEmployee: Employee = {
          id: empId,
          uid,
          nip: parsed.data.nip,
          fullName: parsed.data.fullName,
          jobTitle: parsed.data.jobTitle,
          departmentId: dept.id,
          departmentName: dept.name,
          managerEmployeeId: managerEmp?.id || '',
          managerUid: managerEmp?.uid || dept.headUid || '',
          shiftId:
            draft.shifts.find((s) => s.id === req.body?.shiftId)?.id ||
            draft.shifts[0]?.id ||
            'shift-reguler',
          workLocationId:
            draft.officeLocations.find((l) => l.id === req.body?.workLocationId)?.id ||
            draft.officeLocations[0]?.id ||
            'loc-jakarta-hq',
          employmentType: parsed.data.employmentType,
          joinDate: parsed.data.joinDate,
          status: 'active',
          version: 1,
          deletedAt: null,
          avatarUrl: '/src/assets/images/avatar_staff_member_1796013539166.jpg',
          leaveQuotaAnnual: 12,
          leaveUsedAnnual: 0,
          workHistory: [`${parsed.data.joinDate} — Bergabung sebagai ${parsed.data.jobTitle}`],
          documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', `Kontrak ${parsed.data.employmentType}`],
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const newUserAccount: StoredUserAccount = {
          id: uid,
          uid,
          email: userEmail,
          displayName: newEmployee.fullName,
          role: assignedRole,
          employeeId: empId,
          status: 'active',
          version: 1,
          deletedAt: null,
          passwordHash: hashPasswordScrypt(defaultDemoPass),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        draft.employees.push(newEmployee);
        draft.users.push(newUserAccount);
        draft.compensations[empId] = {
          uid,
          phone: String(req.body?.phone || '+62 812-0000-0000'),
          address: String(req.body?.address || 'Jakarta, Indonesia'),
          bankName: parsed.data.bankName,
          bankAccountMasked: parsed.data.bankAccountMasked,
          baseSalary: parsed.data.baseSalary,
          fixedAllowance: parsed.data.fixedAllowance,
          mealAllowancePerDay: Number(req.body?.mealAllowancePerDay ?? 50000),
          transportAllowancePerDay: Number(req.body?.transportAllowancePerDay ?? 40000),
          updatedAt: nowIso,
        };
        draft.employmentContracts.push({
          id: createEntityId('ctr'),
          contractNumber: `CTR-${new Date().getFullYear()}-${String(draft.employmentContracts.length + 1).padStart(3, '0')}`,
          employeeId: empId,
          employeeName: newEmployee.fullName,
          contractType: newEmployee.employmentType,
          startDate: newEmployee.joinDate,
          endDate: '',
          baseSalary: parsed.data.baseSalary,
          fixedAllowance: parsed.data.fixedAllowance,
          mealAllowancePerDay: 50000,
          transportAllowancePerDay: 40000,
          isCurrent: true,
          notes: 'Kontrak awal terdaftar.',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        draft.leaveBalances.push({
          id: createEntityId('lb'),
          employeeId: empId,
          leaveTypeCode: 'annual',
          year: new Date().getFullYear(),
          totalQuota: 12,
          usedDays: 0,
        });

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'CREATE_EMPLOYEE',
          targetType: 'employees',
          targetId: empId,
          summary: `Menambahkan karyawan ${newEmployee.fullName} (${newEmployee.nip}) sekaligus akun demo aktif (${assignedRole})`,
        });

        return {
          statusCode: 201,
          body: {
            employee: newEmployee,
            demoAccountCreated: true,
            userAccount: sanitizeUserForClient(newUserAccount),
          },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'employees', entityId: empId, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Update Employee Details + Optimistic Concurrency Control
  router.patch(
    '/api/hrm/employees/:id',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      const perms = req.sessionPermissions || [];
      const canManageEmployees = hasPermissionCode(perms, 'employees.manage');

      return executeIdempotentTransaction(req, res, (draft) => {
        const idx = draft.employees.findIndex((e) => e.id === req.params.id);
        if (idx < 0) throw new NotFoundError('Karyawan tidak ditemukan.');

        const emp = draft.employees[idx];
        const isSelf =
          (emp.uid === user.uid || emp.id === user.employeeId) &&
          hasPermissionCode(perms, 'profile.self');

        if (!canManageEmployees && !isSelf) {
          throw new ForbiddenError('Tidak memiliki izin mengubah profil karyawan ini.');
        }

        const parsed = employeeUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
          throw fromZodError(parsed.error, 'Input pembaruan karyawan tidak valid.');
        }
        const patch = parsed.data;

        assertExpectedVersion(emp, patch.expectedVersion, patch.expectedUpdatedAt);

        const nowIso = new Date().toISOString();
        if (canManageEmployees) {
          if (patch.departmentId) {
            const dept = draft.departments.find((d) => d.id === patch.departmentId);
            if (!dept) throw new ValidationError('Departemen tidak ditemukan.');
            emp.departmentId = dept.id;
            emp.departmentName = dept.name;
          }
          if (patch.fullName) emp.fullName = patch.fullName;
          if (patch.jobTitle) emp.jobTitle = patch.jobTitle;
          if (patch.managerEmployeeId !== undefined) {
            const mgr = draft.employees.find((m) => m.id === patch.managerEmployeeId);
            emp.managerEmployeeId = mgr?.id || '';
            emp.managerUid = mgr?.uid || '';
          }
          if (patch.shiftId) emp.shiftId = patch.shiftId;
          if (patch.workLocationId) emp.workLocationId = patch.workLocationId;
          if (patch.employmentType) emp.employmentType = patch.employmentType;
          if (patch.status) emp.status = patch.status;
          if (typeof patch.leaveQuotaAnnual === 'number') {
            emp.leaveQuotaAnnual = patch.leaveQuotaAnnual;
          }
          if (Array.isArray(patch.workHistory)) {
            emp.workHistory = patch.workHistory.slice(0, 20);
          }
          if (Array.isArray(patch.documentItems)) {
            emp.documentItems = patch.documentItems.slice(0, 20);
          }

          const existingComp = draft.compensations[emp.id] || {
            uid: emp.uid,
            phone: '',
            address: '',
            bankName: 'BCA',
            bankAccountMasked: '****-****-0000',
            baseSalary: 10000000,
            fixedAllowance: 0,
            mealAllowancePerDay: 50000,
            transportAllowancePerDay: 40000,
          };
          draft.compensations[emp.id] = {
            ...existingComp,
            phone: patch.phone ?? existingComp.phone,
            address: patch.address ?? existingComp.address,
            bankName: patch.bankName ?? existingComp.bankName,
            bankAccountMasked: patch.bankAccountMasked ?? existingComp.bankAccountMasked,
            baseSalary: patch.baseSalary ?? existingComp.baseSalary,
            fixedAllowance: patch.fixedAllowance ?? existingComp.fixedAllowance,
            updatedAt: nowIso,
          };

          const linkedUser = draft.users.find((u) => u.employeeId === emp.id || u.uid === emp.uid);
          if (linkedUser && patch.fullName) {
            linkedUser.displayName = patch.fullName;
            linkedUser.version = (linkedUser.version || 1) + 1;
            linkedUser.updatedAt = nowIso;
          }
        } else if (isSelf) {
          const existingComp = draft.compensations[emp.id];
          if (existingComp) {
            if (typeof patch.phone === 'string') existingComp.phone = patch.phone.slice(0, 32);
            if (typeof patch.address === 'string') existingComp.address = patch.address.slice(0, 300);
            existingComp.updatedAt = nowIso;
          }
        }

        emp.version = (emp.version || 1) + 1;
        emp.updatedAt = nowIso;
        draft.employees[idx] = emp;

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_EMPLOYEE',
          targetType: 'employees',
          targetId: emp.id,
          summary: `Memperbarui data karyawan ${emp.fullName} (v${emp.version})`,
        });

        return {
          statusCode: 200,
          body: { employee: emp },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'employees', entityId: emp.id, actorName: user.displayName });
          },
        };
      });
    }),
  );

  // Offboarding / Termination (Soft Delete + Real-Time Demo Account Deactivation + Session Revocation)
  async function handleTerminateEmployee(req: AuthedRequest, res: Parameters<typeof sendSuccess>[0]) {
    const user = req.sessionUser!;
    requirePermission(
      req,
      'Hanya HR Admin atau Super Admin yang dapat mengurangi atau memberhentikan karyawan.',
      'employees.manage',
    );

    const parsed = terminateEmployeeSchema.safeParse({
      reason: req.body?.reason || 'Masa kerja berakhir sesuai keputusan manajemen',
      expectedVersion: req.body?.expectedVersion,
    });
    if (!parsed.success) {
      throw fromZodError(parsed.error, 'Alasan pemberhentian karyawan tidak valid.');
    }

    return executeIdempotentTransaction(req, res, (draft) => {
      const idx = draft.employees.findIndex((e) => e.id === req.params.id);
      if (idx < 0) throw new NotFoundError('Karyawan tidak ditemukan.');

      const emp = draft.employees[idx];
      if (emp.status === 'inactive' && emp.deletedAt) {
        throw new ConflictError({
          code: 'VERSION_CONFLICT',
          message: 'Karyawan ini sudah dinonaktifkan sebelumnya.',
          latest: emp,
          currentVersion: emp.version || 1,
        });
      }

      if (emp.uid === user.uid || emp.id === user.employeeId) {
        throw new ValidationError('Anda tidak dapat memberhentikan akun milik sendiri yang sedang aktif.');
      }

      assertExpectedVersion(emp, parsed.data.expectedVersion);

      const linkedUser = draft.users.find((u) => u.employeeId === emp.id || u.uid === emp.uid);
      if (linkedUser?.role === 'super_admin') {
        const activeSuperAdmins = draft.users.filter(
          (u) => u.role === 'super_admin' && u.status === 'active' && !u.deletedAt,
        ).length;
        if (activeSuperAdmins <= 1) {
          throw new ValidationError('Minimal harus terdapat satu Super Admin aktif di sistem.');
        }
      }

      const nowIso = new Date().toISOString();
      emp.status = 'inactive';
      emp.deletedAt = nowIso;
      emp.terminationReason = parsed.data.reason;
      emp.terminatedByUid = user.uid;
      emp.version = (emp.version || 1) + 1;
      emp.updatedAt = nowIso;
      emp.workHistory = [
        ...(emp.workHistory || []),
        `${nowIso.slice(0, 10)} — Berhenti / Nonaktif: ${parsed.data.reason}`,
      ].slice(-20);
      draft.employees[idx] = emp;

      // Close active employment contracts while retaining historical payroll & attendance logs
      for (const ctr of draft.employmentContracts) {
        if (ctr.employeeId === emp.id && ctr.isCurrent) {
          ctr.isCurrent = false;
          ctr.endDate = nowIso.slice(0, 10);
          ctr.notes = `${ctr.notes ? `${ctr.notes} | ` : ''}Diakhiri: ${parsed.data.reason}`;
          ctr.updatedAt = nowIso;
        }
      }

      let revokedUid: string | null = null;
      if (linkedUser) {
        linkedUser.status = 'inactive';
        linkedUser.deletedAt = nowIso;
        linkedUser.terminationReason = parsed.data.reason;
        linkedUser.version = (linkedUser.version || 1) + 1;
        linkedUser.updatedAt = nowIso;
        draft.revokedUserUidsAfter[linkedUser.uid] = Date.now();
        revokedUid = linkedUser.uid;
      }

      appendAudit(draft, {
        actorUid: user.uid,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'TERMINATE_EMPLOYEE',
        targetType: 'employees',
        targetId: emp.id,
        summary: `Memberhentikan karyawan ${emp.fullName} (${emp.nip}) & menonaktifkan akun demo secara real-time. Alasan: ${parsed.data.reason}`,
      });

      return {
        statusCode: 200,
        body: {
          employee: emp,
          demoAccountDeactivated: Boolean(revokedUid),
          sessionRevoked: Boolean(revokedUid),
        },
        afterCommit: () => {
          broadcastHrmEvent({ scope: 'employees', entityId: emp.id, actorName: user.displayName });
          broadcastHrmEvent({ scope: 'users', entityId: revokedUid || emp.uid, actorName: user.displayName });
          if (revokedUid) {
            broadcastSessionRevoked(
              revokedUid,
              `Akun Anda telah dinonaktifkan oleh ${user.displayName}. Alasan: ${parsed.data.reason}`,
            );
          }
        },
      };
    });
  }

  router.post('/api/hrm/employees/:id/terminate', requireSession, asyncHandler(handleTerminateEmployee));
  router.delete('/api/hrm/employees/:id', requireSession, asyncHandler(handleTerminateEmployee));

  // Reactivate Soft-Deleted Employee + Demo Account
  router.post(
    '/api/hrm/employees/:id/reactivate',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya HR Admin atau Super Admin yang dapat mengaktifkan kembali karyawan.',
        'employees.manage',
      );

      return executeIdempotentTransaction(req, res, (draft) => {
        const idx = draft.employees.findIndex((e) => e.id === req.params.id);
        if (idx < 0) throw new NotFoundError('Karyawan tidak ditemukan.');
        const emp = draft.employees[idx];

        assertExpectedVersion(emp, req.body?.expectedVersion);

        const nowIso = new Date().toISOString();
        emp.status = 'active';
        emp.deletedAt = null;
        emp.terminationReason = '';
        emp.terminatedByUid = '';
        emp.version = (emp.version || 1) + 1;
        emp.updatedAt = nowIso;
        emp.workHistory = [
          ...(emp.workHistory || []),
          `${nowIso.slice(0, 10)} — Diaktifkan kembali oleh ${user.displayName}`,
        ].slice(-20);
        draft.employees[idx] = emp;

        const linkedUser = draft.users.find((u) => u.employeeId === emp.id || u.uid === emp.uid);
        if (linkedUser) {
          linkedUser.status = 'active';
          linkedUser.deletedAt = null;
          linkedUser.terminationReason = '';
          linkedUser.version = (linkedUser.version || 1) + 1;
          linkedUser.updatedAt = nowIso;
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'REACTIVATE_EMPLOYEE',
          targetType: 'employees',
          targetId: emp.id,
          summary: `Mengaktifkan kembali karyawan ${emp.fullName} dan akun demo terkait`,
        });

        return {
          statusCode: 200,
          body: { employee: emp },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'employees', entityId: emp.id, actorName: user.displayName });
            if (linkedUser) {
              broadcastHrmEvent({ scope: 'users', entityId: linkedUser.uid, actorName: user.displayName });
            }
          },
        };
      });
    }),
  );

  // User Role, Status, Admin Password Reset & Permission Matrix (Super Admin)
  router.patch(
    '/api/hrm/users/:uid/role',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya Super Admin yang berwenang mengubah peran akun pengguna.',
        'users.manage',
      );
      const nextRole = req.body?.role as UserRole;
      if (!['super_admin', 'hrd', 'management', 'supervisor', 'employee'].includes(nextRole)) {
        throw new ValidationError('Peran RBAC tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const target = draft.users.find((u) => u.uid === req.params.uid || u.id === req.params.uid);
        if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

        assertExpectedVersion(target, req.body?.expectedVersion);

        if (target.role === 'super_admin' && nextRole !== 'super_admin') {
          const activeSuperAdmins = draft.users.filter(
            (u) => u.role === 'super_admin' && u.status === 'active' && !u.deletedAt,
          ).length;
          if (activeSuperAdmins <= 1) {
            throw new ValidationError('Minimal harus terdapat satu Super Admin aktif di sistem.');
          }
        }

        target.role = nextRole;
        target.version = (target.version || 1) + 1;
        target.updatedAt = new Date().toISOString();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_USER_ROLE',
          targetType: 'users',
          targetId: target.uid,
          summary: `Mengubah peran ${target.displayName} menjadi ${nextRole}`,
        });

        return {
          statusCode: 200,
          body: { user: sanitizeUserForClient(target) },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'users', entityId: target.uid, actorName: user.displayName });
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/users/:uid/status',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya Super Admin yang berwenang mengaktifkan/menonaktifkan akun.',
        'users.manage',
      );
      const parsed = userStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Status akun harus active atau inactive.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const target = draft.users.find((u) => u.uid === req.params.uid || u.id === req.params.uid);
        if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

        assertExpectedVersion(target, parsed.data.expectedVersion);

        if (target.uid === user.uid && parsed.data.status === 'inactive') {
          throw new ValidationError('Tidak dapat menonaktifkan akun yang sedang dipakai.');
        }
        if (target.role === 'super_admin' && parsed.data.status === 'inactive') {
          const activeSuperAdmins = draft.users.filter(
            (u) => u.role === 'super_admin' && u.status === 'active' && !u.deletedAt,
          ).length;
          if (activeSuperAdmins <= 1) {
            throw new ValidationError('Minimal harus terdapat satu Super Admin aktif.');
          }
        }
        if (parsed.data.status === 'active') {
          const linkedEmp = draft.employees.find(
            (e) => e.id === target.employeeId || e.uid === target.uid,
          );
          if (linkedEmp && (linkedEmp.status === 'inactive' || linkedEmp.deletedAt)) {
            throw new ValidationError(
              'Aktifkan terlebih dahulu data karyawan di Direktori Karyawan sebelum mengaktifkan akun login.',
            );
          }
        }

        const nowIso = new Date().toISOString();
        target.status = parsed.data.status;
        target.deletedAt = parsed.data.status === 'inactive' ? nowIso : null;
        target.version = (target.version || 1) + 1;
        target.updatedAt = nowIso;

        if (parsed.data.status === 'inactive') {
          draft.revokedUserUidsAfter[target.uid] = Date.now();
        }

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_USER_STATUS',
          targetType: 'users',
          targetId: target.uid,
          summary: `Mengubah status akun ${target.displayName} menjadi ${target.status}`,
        });

        return {
          statusCode: 200,
          body: { user: sanitizeUserForClient(target) },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'users', entityId: target.uid, actorName: user.displayName });
            if (parsed.data.status === 'inactive') {
              broadcastSessionRevoked(target.uid, 'Akun pengguna Anda dinonaktifkan oleh Super Admin.');
            }
          },
        };
      });
    }),
  );

  router.post(
    '/api/hrm/users/:uid/reset-password',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya Super Admin yang dapat mengatur ulang kata sandi pengguna.',
        'users.manage',
      );
      const parsed = adminResetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Kata sandi baru tidak valid.');
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        const target = draft.users.find((u) => u.uid === req.params.uid || u.id === req.params.uid);
        if (!target) throw new NotFoundError('Pengguna tidak ditemukan.');

        target.passwordHash = hashPasswordScrypt(parsed.data.newPassword);
        target.version = (target.version || 1) + 1;
        target.updatedAt = new Date().toISOString();
        draft.revokedUserUidsAfter[target.uid] = Date.now();

        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'ADMIN_RESET_PASSWORD',
          targetType: 'users',
          targetId: target.uid,
          summary: `Super Admin mengatur ulang kata sandi untuk ${target.displayName}`,
        });

        return {
          statusCode: 200,
          body: { ok: true },
          afterCommit: () => {
            broadcastSessionRevoked(target.uid, 'Kata sandi direset oleh administrator. Silakan masuk ulang.');
          },
        };
      });
    }),
  );

  router.patch(
    '/api/hrm/roles/:role/permissions',
    requireSession,
    asyncHandler(async (req: AuthedRequest, res) => {
      const user = req.sessionUser!;
      requirePermission(
        req,
        'Hanya Super Admin yang berwenang mengatur matriks role & permission.',
        'roles.manage',
      );
      const targetRole = req.params.role as UserRole;
      if (!['super_admin', 'hrd', 'management', 'supervisor', 'employee'].includes(targetRole)) {
        throw new ValidationError('Role tidak dikenal.');
      }
      const parsed = rolePermissionsUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw fromZodError(parsed.error, 'Daftar permission tidak valid.');
      }

      const validSet = new Set<PermissionCode>(ALL_PERMISSION_CODES);
      const cleaned = Array.from(
        new Set(
          parsed.data.permissions.filter((p): p is PermissionCode => validSet.has(p as PermissionCode)),
        ),
      );
      if (targetRole === 'super_admin') {
        for (const critical of ['roles.manage', 'users.manage', 'company.manage'] as PermissionCode[]) {
          if (!cleaned.includes(critical)) cleaned.push(critical);
        }
      }

      return executeIdempotentTransaction(req, res, (draft) => {
        draft.rolePermissions[targetRole] = cleaned;
        appendAudit(draft, {
          actorUid: user.uid,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'UPDATE_ROLE_PERMISSIONS',
          targetType: 'rolePermissions',
          targetId: targetRole,
          summary: `Memperbarui ${cleaned.length} permission untuk role ${targetRole}`,
        });

        return {
          statusCode: 200,
          body: { role: targetRole, permissions: cleaned },
          afterCommit: () => {
            broadcastHrmEvent({ scope: 'users', entityId: targetRole, actorName: user.displayName });
          },
        };
      });
    }),
  );

  return router;
}
