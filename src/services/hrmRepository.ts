import {
  listPendingMutations,
  removePendingMutation,
  updatePendingMutation,
} from '../lib/offlineQueue';
import type {
  Announcement,
  AnnouncementCategory,
  ApiConflictDetails,
  AppNotification,
  AttendanceLog,
  AttendanceStatus,
  AuditLog,
  CompanySettings,
  Department,
  Employee,
  EmployeeCompensation,
  EmploymentContract,
  KpiCycle,
  KpiEvaluation,
  LeaveBalanceRecord,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  LeaveTypeRecord,
  NotificationType,
  OfficeLocation,
  PayrollRun,
  Payslip,
  PermissionCode,
  PermissionRecord,
  Position,
  PublicDemoWorker,
  RolePermissionMatrix,
  Shift,
  UserAccount,
  UserRole,
  WorkMode,
} from '../shared/types';

export interface BootstrapPayload {
  departments: Department[];
  positions: Position[];
  employees: Employee[];
  employmentContracts: EmploymentContract[];
  officeLocations: OfficeLocation[];
  shifts: Shift[];
  attendanceLogs: AttendanceLog[];
  leaveTypes: LeaveTypeRecord[];
  leaveBalances: LeaveBalanceRecord[];
  leaveRequests: LeaveRequest[];
  payrollRuns: PayrollRun[];
  payslips: Payslip[];
  kpiCycles: KpiCycle[];
  kpiEvaluations: KpiEvaluation[];
  announcements: Announcement[];
  notifications: AppNotification[];
  usersList: UserAccount[];
  permissions: PermissionRecord[];
  userPermissions: PermissionCode[];
  rolePermissions: Partial<RolePermissionMatrix>;
  auditLogs: AuditLog[];
  companySettings: CompanySettings;
}

export class ApiConflictError<T = unknown> extends Error {
  code: ApiConflictDetails<T>['code'];
  latest?: T;
  expectedVersion?: number;
  currentVersion?: number;

  constructor(details: ApiConflictDetails<T>) {
    super(details.message);
    this.name = 'ApiConflictError';
    this.code = details.code;
    this.latest = details.latest;
    this.expectedVersion = details.expectedVersion;
    this.currentVersion = details.currentVersion;
  }
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  if (err instanceof Error && /failed to fetch|network|offline|load failed/i.test(err.message)) {
    return true;
  }
  return false;
}

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `idem-${crypto.randomUUID()}`;
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function apiFetch<T>(
  url: string,
  init: RequestInit & { idempotencyKey?: string } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'KaryaNusa-HRM');
  const method = (init.method || 'GET').toUpperCase();
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', init.idempotencyKey || createIdempotencyKey());
  }
  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    let errorMessage = `Permintaan gagal (${response.status})`;
    let payload: Record<string, unknown> | null = null;
    try {
      payload = (await response.json()) as Record<string, unknown>;
      if (typeof payload?.error === 'string' && payload.error) {
        errorMessage = payload.error;
      }
    } catch {
      // ignore json parse failure
    }

    if (response.status === 401 && url.startsWith('/api/hrm/')) {
      setSessionToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('kn:session-revoked', { detail: errorMessage }));
      }
    }

    if (response.status === 409) {
      throw new ApiConflictError({
        code: (payload?.code as ApiConflictDetails['code']) || 'VERSION_CONFLICT',
        message: errorMessage,
        latest: payload?.latest,
        expectedVersion:
          typeof payload?.expectedVersion === 'number' ? payload.expectedVersion : undefined,
        currentVersion:
          typeof payload?.currentVersion === 'number' ? payload.currentVersion : undefined,
      });
    }

    throw new Error(errorMessage);
  }

  return (await response.json()) as T;
}

export async function flushOfflineMutationQueue(): Promise<{
  synced: number;
  conflicts: number;
  remaining: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const items = await listPendingMutations();
    return { synced: 0, conflicts: 0, remaining: items.length };
  }

  const items = await listPendingMutations();
  let synced = 0;
  let conflicts = 0;

  for (const item of items) {
    if (item.status === 'conflict') {
      conflicts += 1;
      continue;
    }

    try {
      await updatePendingMutation({ ...item, status: 'syncing' });
      await apiFetch(item.url, {
        method: item.method,
        body: JSON.stringify(item.body),
        idempotencyKey: item.idempotencyKey,
      });
      await removePendingMutation(item.id);
      synced += 1;
    } catch (err) {
      if (err instanceof ApiConflictError) {
        if (err.code === 'DUPLICATE_RECORD') {
          await removePendingMutation(item.id);
          synced += 1;
        } else {
          await updatePendingMutation({
            ...item,
            status: 'conflict',
            conflictMessage: err.message,
          });
          conflicts += 1;
        }
      } else if (isNetworkError(err)) {
        await updatePendingMutation({ ...item, status: 'pending' });
        break;
      } else {
        await updatePendingMutation({
          ...item,
          status: 'conflict',
          conflictMessage: err instanceof Error ? err.message : 'Gagal sinkronisasi.',
        });
        conflicts += 1;
      }
    }
  }

  const after = await listPendingMutations();
  return { synced, conflicts, remaining: after.length };
}

export async function fetchPublicBranding(): Promise<{
  companyName: string;
  appName: string;
  officeCity: string;
}> {
  return apiFetch('/api/public/branding');
}

export async function fetchPublicDemoWorkers(): Promise<PublicDemoWorker[]> {
  const res = await apiFetch<{ workers: PublicDemoWorker[] }>('/api/public/demo-workers');
  return res.workers;
}

export async function loginDemoWorkerApi(
  workerId: string,
): Promise<{ token: string; userAccount: UserAccount; permissions: PermissionCode[] }> {
  const data = await apiFetch<{
    token: string;
    userAccount: UserAccount;
    permissions: PermissionCode[];
  }>('/api/auth/demo-login', {
    method: 'POST',
    body: JSON.stringify({ workerId }),
  });
  setSessionToken(data.token);
  return data;
}

export async function loginWithEmailPasswordApi(params: {
  email: string;
  password: string;
}): Promise<{ token: string; userAccount: UserAccount; permissions: PermissionCode[] }> {
  const data = await apiFetch<{
    token: string;
    userAccount: UserAccount;
    permissions: PermissionCode[];
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  setSessionToken(data.token);
  return data;
}

export async function requestPasswordResetApi(email: string): Promise<{ ok: boolean; message: string }> {
  return apiFetch<{ ok: boolean; message: string }>('/api/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function confirmPasswordResetApi(params: {
  token: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return apiFetch<{ ok: boolean; message: string }>('/api/auth/password-reset/confirm', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function restoreSessionApi(): Promise<{
  authenticated: boolean;
  userAccount: UserAccount | null;
  permissions: PermissionCode[];
  token: string | null;
}> {
  const data = await apiFetch<{
    authenticated: boolean;
    userAccount: UserAccount | null;
    permissions: PermissionCode[];
    token: string | null;
  }>('/api/auth/session');
  if (data.authenticated && data.token) {
    setSessionToken(data.token);
  } else {
    setSessionToken(null);
  }
  return data;
}

export async function logoutSessionApi(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setSessionToken(null);
  }
}

export async function fetchBootstrapSnapshot(): Promise<BootstrapPayload> {
  return apiFetch<BootstrapPayload>('/api/hrm/bootstrap');
}

export async function fetchEmployeeCompensation(
  employeeId: string,
): Promise<EmployeeCompensation | null> {
  const data = await apiFetch<{ compensation: EmployeeCompensation | null }>(
    `/api/hrm/employees/${encodeURIComponent(employeeId)}/compensation`,
  );
  return data.compensation;
}

export async function upsertEmployeeWithCompensation(params: {
  data: Omit<Employee, 'id' | 'createdAt' | 'updatedAt'>;
  compensation: Omit<EmployeeCompensation, 'updatedAt'>;
  role?: UserRole;
  actor: { uid: string; email: string; role: string };
}): Promise<{ employeeId: string; demoAccountCreated: boolean }> {
  const res = await apiFetch<{ employee: Employee; demoAccountCreated?: boolean }>(
    '/api/hrm/employees',
    {
      method: 'POST',
      body: JSON.stringify({
        ...params.data,
        ...params.compensation,
        role: params.role || 'employee',
      }),
    },
  );
  return {
    employeeId: res.employee.id,
    demoAccountCreated: Boolean(res.demoAccountCreated),
  };
}

export async function updateEmployeeDetails(params: {
  employeeId: string;
  patch: Record<string, unknown>;
  expectedVersion?: number;
}): Promise<Employee> {
  const res = await apiFetch<{ employee: Employee }>(
    `/api/hrm/employees/${encodeURIComponent(params.employeeId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.employee;
}

export async function updateEmployeeRecords(params: {
  employeeId: string;
  workHistory: string[];
  documentItems: string[];
  expectedVersion?: number;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch(`/api/hrm/employees/${encodeURIComponent(params.employeeId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      workHistory: params.workHistory,
      documentItems: params.documentItems,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function terminateEmployee(params: {
  employeeId: string;
  reason: string;
  expectedVersion?: number;
}): Promise<{ employee: Employee; demoAccountDeactivated: boolean }> {
  return apiFetch<{ employee: Employee; demoAccountDeactivated: boolean }>(
    `/api/hrm/employees/${encodeURIComponent(params.employeeId)}/terminate`,
    {
      method: 'POST',
      body: JSON.stringify({
        reason: params.reason,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
}

export async function reactivateEmployee(params: {
  employeeId: string;
  expectedVersion?: number;
}): Promise<Employee> {
  const res = await apiFetch<{ employee: Employee }>(
    `/api/hrm/employees/${encodeURIComponent(params.employeeId)}/reactivate`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.employee;
}

export async function updateUserRole(params: {
  targetUserId: string;
  role: UserRole;
  expectedVersion?: number;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch(`/api/hrm/users/${encodeURIComponent(params.targetUserId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({
      role: params.role,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function updateUserStatus(params: {
  targetUserId: string;
  status: 'active' | 'inactive';
  expectedVersion?: number;
}): Promise<void> {
  await apiFetch(`/api/hrm/users/${encodeURIComponent(params.targetUserId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: params.status,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function adminResetUserPassword(params: {
  targetUserId: string;
  newPassword: string;
}): Promise<void> {
  await apiFetch(`/api/hrm/users/${encodeURIComponent(params.targetUserId)}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ newPassword: params.newPassword }),
  });
}

export async function updateRolePermissions(params: {
  role: UserRole;
  permissions: PermissionCode[];
}): Promise<void> {
  await apiFetch(`/api/hrm/roles/${encodeURIComponent(params.role)}/permissions`, {
    method: 'PATCH',
    body: JSON.stringify({ permissions: params.permissions }),
  });
}

export async function createDepartment(params: {
  data: Omit<Department, 'id' | 'createdAt' | 'updatedAt'>;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch('/api/hrm/departments', {
    method: 'POST',
    body: JSON.stringify(params.data),
  });
}

export async function updateDepartment(params: {
  departmentId: string;
  patch: Partial<Omit<Department, 'id' | 'createdAt' | 'updatedAt'>>;
  expectedVersion?: number;
}): Promise<Department> {
  const res = await apiFetch<{ department: Department }>(
    `/api/hrm/departments/${encodeURIComponent(params.departmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.department;
}

export async function deleteDepartment(departmentId: string): Promise<void> {
  await apiFetch(`/api/hrm/departments/${encodeURIComponent(departmentId)}`, {
    method: 'DELETE',
  });
}

export async function createPosition(params: {
  code: string;
  title: string;
  departmentId: string;
  gradeLevel: string;
  baseSalaryMin: number;
  baseSalaryMax: number;
  isLeadership: boolean;
}): Promise<void> {
  await apiFetch('/api/hrm/positions', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function updatePosition(params: {
  positionId: string;
  patch: Partial<Omit<Position, 'id' | 'departmentName' | 'createdAt' | 'updatedAt'>>;
  expectedVersion?: number;
}): Promise<Position> {
  const res = await apiFetch<{ position: Position }>(
    `/api/hrm/positions/${encodeURIComponent(params.positionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.position;
}

export async function deletePosition(positionId: string): Promise<void> {
  await apiFetch(`/api/hrm/positions/${encodeURIComponent(positionId)}`, {
    method: 'DELETE',
  });
}

export async function upsertOfficeLocation(params: {
  data: Omit<OfficeLocation, 'id' | 'createdAt' | 'updatedAt'>;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch('/api/hrm/locations', {
    method: 'POST',
    body: JSON.stringify(params.data),
  });
}

export async function updateOfficeLocation(params: {
  locationId: string;
  patch: Partial<Omit<OfficeLocation, 'id' | 'createdAt' | 'updatedAt'>>;
  expectedVersion?: number;
}): Promise<OfficeLocation> {
  const res = await apiFetch<{ location: OfficeLocation }>(
    `/api/hrm/locations/${encodeURIComponent(params.locationId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.location;
}

export async function deleteOfficeLocation(locationId: string): Promise<void> {
  await apiFetch(`/api/hrm/locations/${encodeURIComponent(locationId)}`, {
    method: 'DELETE',
  });
}

export async function createShift(params: {
  data: Omit<Shift, 'id' | 'createdAt' | 'updatedAt'>;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch('/api/hrm/shifts', {
    method: 'POST',
    body: JSON.stringify(params.data),
  });
}

export async function updateShift(params: {
  shiftId: string;
  patch: Partial<Omit<Shift, 'id' | 'createdAt' | 'updatedAt'>>;
  expectedVersion?: number;
}): Promise<Shift> {
  const res = await apiFetch<{ shift: Shift }>(
    `/api/hrm/shifts/${encodeURIComponent(params.shiftId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.shift;
}

export async function deleteShift(shiftId: string): Promise<void> {
  await apiFetch(`/api/hrm/shifts/${encodeURIComponent(shiftId)}`, {
    method: 'DELETE',
  });
}

export async function submitClockIn(params: {
  uid: string;
  employee: Employee;
  date: string;
  shift: Shift;
  checkInTime: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  workMode: WorkMode;
  status: AttendanceStatus;
  photoDataUrl?: string;
  notes: string;
}): Promise<void> {
  await apiFetch('/api/hrm/attendance/clock-in', {
    method: 'POST',
    body: JSON.stringify({
      employeeId: params.employee.id,
      date: params.date,
      shiftId: params.shift.id,
      shiftName: params.shift.name,
      checkInTime: params.checkInTime,
      checkInLat: params.lat,
      checkInLng: params.lng,
      distanceMeters: params.distanceMeters,
      workMode: params.workMode,
      status: params.status,
      photoDataUrl: params.photoDataUrl || '',
      notes: params.notes,
    }),
  });
}

export async function submitClockOut(params: {
  logId: string;
  checkOutTime: string;
  workDurationMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  notes?: string;
  expectedVersion?: number;
}): Promise<void> {
  await apiFetch('/api/hrm/attendance/clock-out', {
    method: 'POST',
    body: JSON.stringify({
      attendanceId: params.logId,
      checkOutTime: params.checkOutTime,
      workDurationMinutes: params.workDurationMinutes,
      earlyLeaveMinutes: params.earlyLeaveMinutes,
      overtimeMinutes: params.overtimeMinutes,
      notes: params.notes,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function updateAttendanceLog(params: {
  attendanceId: string;
  checkInTime: string;
  checkOutTime: string;
  status: AttendanceStatus;
  notes: string;
  expectedVersion?: number;
}): Promise<void> {
  await apiFetch(`/api/hrm/attendance/${encodeURIComponent(params.attendanceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      checkInTime: params.checkInTime,
      checkOutTime: params.checkOutTime,
      status: params.status,
      notes: params.notes,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function submitLeaveRequest(params: {
  uid: string;
  employee: Employee;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
}): Promise<void> {
  await apiFetch('/api/hrm/leaves', {
    method: 'POST',
    body: JSON.stringify({
      employeeId: params.employee.id,
      leaveType: params.leaveType,
      startDate: params.startDate,
      endDate: params.endDate,
      totalDays: params.totalDays,
      reason: params.reason,
    }),
  });
}

export async function sendNotification(_params: {
  recipientUid: string;
  recipientEmployeeId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedModule: string;
}): Promise<void> {
  // Handled automatically server-side by domain mutations
}

export async function markNotificationRead(notifId: string): Promise<void> {
  await apiFetch(`/api/hrm/notifications/${encodeURIComponent(notifId)}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsRead(): Promise<number> {
  const res = await apiFetch<{ marked: number }>('/api/hrm/notifications/read-all', {
    method: 'PATCH',
  });
  return res.marked;
}

export async function publishAnnouncement(params: {
  title: string;
  category: AnnouncementCategory;
  content: string;
  targetRole: 'all' | UserRole;
  isPinned: boolean;
  employees: Employee[];
  actor: { uid: string; email: string; displayName: string; role: string };
}): Promise<void> {
  await apiFetch('/api/hrm/announcements', {
    method: 'POST',
    body: JSON.stringify({
      title: params.title,
      category: params.category,
      content: params.content,
      targetRole: params.targetRole,
      isPinned: params.isPinned,
    }),
  });
}

export async function updateAnnouncement(params: {
  announcementId: string;
  patch: Partial<{
    title: string;
    category: AnnouncementCategory;
    content: string;
    targetRole: 'all' | UserRole;
    isPinned: boolean;
  }>;
  expectedVersion?: number;
}): Promise<Announcement> {
  const res = await apiFetch<{ announcement: Announcement }>(
    `/api/hrm/announcements/${encodeURIComponent(params.announcementId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.announcement;
}

export async function deleteAnnouncement(announcementId: string): Promise<void> {
  await apiFetch(`/api/hrm/announcements/${encodeURIComponent(announcementId)}`, {
    method: 'DELETE',
  });
}

export async function sendAttendanceReminderBatch(params: {
  employees: Employee[];
  message: string;
  actor: { uid: string; email: string; role: string };
}): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/hrm/notifications/reminder-batch', {
    method: 'POST',
    body: JSON.stringify({ message: params.message }),
  });
  return res.count;
}

export async function processLeaveDecision(params: {
  request: LeaveRequest;
  stage: 'supervisor' | 'hrd' | 'cancel';
  approved: boolean;
  decisionByName: string;
  note: string;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch(`/api/hrm/leaves/${encodeURIComponent(params.request.id)}/decision`, {
    method: 'POST',
    body: JSON.stringify({
      stage: params.stage,
      approved: params.approved,
      note: params.note,
      ...(typeof params.request.version === 'number'
        ? { expectedVersion: params.request.version }
        : {}),
    }),
  });
}

export async function generatePayrollRun(params: {
  periodKey: string;
  periodLabel: string;
}): Promise<{ payrollRun: PayrollRun; payslips: Payslip[] }> {
  return apiFetch<{ payrollRun: PayrollRun; payslips: Payslip[] }>('/api/hrm/payroll/generate', {
    method: 'POST',
    body: JSON.stringify({
      periodKey: params.periodKey,
      periodLabel: params.periodLabel,
    }),
  });
}

export async function markPayrollRunPaid(params: {
  payrollRunId: string;
  expectedVersion?: number;
}): Promise<void> {
  await apiFetch(`/api/hrm/payroll/${encodeURIComponent(params.payrollRunId)}/mark-paid`, {
    method: 'POST',
    body: JSON.stringify({
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function deletePayrollRun(payrollRunId: string): Promise<void> {
  await apiFetch(`/api/hrm/payroll/${encodeURIComponent(payrollRunId)}`, {
    method: 'DELETE',
  });
}

export async function createKpiCycle(params: {
  title: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  status?: 'active' | 'closed';
}): Promise<KpiCycle> {
  const res = await apiFetch<{ kpiCycle: KpiCycle }>('/api/hrm/kpi/cycles', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return res.kpiCycle;
}

export async function updateKpiCycle(params: {
  cycleId: string;
  patch: Partial<Pick<KpiCycle, 'title' | 'periodLabel' | 'startDate' | 'endDate' | 'status'>>;
  expectedVersion?: number;
}): Promise<KpiCycle> {
  const res = await apiFetch<{ kpiCycle: KpiCycle }>(
    `/api/hrm/kpi/cycles/${encodeURIComponent(params.cycleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        ...params.patch,
        ...(typeof params.expectedVersion === 'number'
          ? { expectedVersion: params.expectedVersion }
          : {}),
      }),
    },
  );
  return res.kpiCycle;
}

export async function createKpiEvaluation(params: {
  data: Omit<KpiEvaluation, 'id' | 'createdAt' | 'updatedAt'>;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch('/api/hrm/kpi', {
    method: 'POST',
    body: JSON.stringify(params.data),
  });
}

export async function deleteKpiEvaluation(evalId: string): Promise<void> {
  await apiFetch(`/api/hrm/kpi/${encodeURIComponent(evalId)}`, {
    method: 'DELETE',
  });
}

export async function submitKpiSelfAssessment(params: {
  evalId: string;
  itemActuals: string[];
  selfScore: number;
  selfSummary: string;
  expectedVersion?: number;
}): Promise<void> {
  await apiFetch(`/api/hrm/kpi/${encodeURIComponent(params.evalId)}/self`, {
    method: 'POST',
    body: JSON.stringify({
      itemActuals: params.itemActuals,
      selfScore: params.selfScore,
      selfSummary: params.selfSummary,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function submitKpiManagerReview(params: {
  evalId: string;
  employeeName: string;
  itemScores: number[];
  managerScore: number;
  finalScore: number;
  managerFeedback: string;
  expectedVersion?: number;
  actor: { uid: string; email: string; role: string };
}): Promise<void> {
  await apiFetch(`/api/hrm/kpi/${encodeURIComponent(params.evalId)}/review`, {
    method: 'POST',
    body: JSON.stringify({
      itemScores: params.itemScores,
      managerScore: params.managerScore,
      finalScore: params.finalScore,
      managerFeedback: params.managerFeedback,
      ...(typeof params.expectedVersion === 'number'
        ? { expectedVersion: params.expectedVersion }
        : {}),
    }),
  });
}

export async function updateCompanySettings(
  settings: Omit<CompanySettings, 'id' | 'updatedByName' | 'updatedAt'> & {
    expectedVersion?: number;
  },
): Promise<CompanySettings> {
  const res = await apiFetch<{ companySettings: CompanySettings }>('/api/hrm/company-settings', {
    method: 'PATCH',
    body: JSON.stringify(settings),
  });
  return res.companySettings;
}

export type { LeaveStatus };
