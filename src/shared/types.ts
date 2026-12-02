export type UserRole = 'super_admin' | 'hrd' | 'management' | 'supervisor' | 'employee';

export type EmploymentType = 'Tetap' | 'Kontrak' | 'Probation' | 'Magang';

export type EmployeeStatus = 'active' | 'on_leave' | 'inactive';

export type WorkMode = 'onsite' | 'wfh' | 'field';

export type AttendanceStatus = 'on_time' | 'late' | 'outside_radius';

export type LeaveType = 'annual' | 'sick' | 'permission' | 'maternity';

export type LeaveStatus =
  | 'pending_supervisor'
  | 'pending_hrd'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type PayrollRunStatus = 'draft' | 'finalized' | 'paid';

export type PayslipStatus = 'draft' | 'published' | 'paid';

export type KpiCycleStatus = 'active' | 'closed';

export type KpiEvaluationStatus = 'assigned' | 'self_submitted' | 'reviewed';

export type AnnouncementCategory = 'kebijakan' | 'hr_info' | 'acara' | 'darurat';

export type NotificationType =
  | 'approval_update'
  | 'attendance_reminder'
  | 'announcement'
  | 'payroll_info'
  | 'kpi_update';

export interface UserAccount {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  employeeId: string;
  status: 'active' | 'inactive';
  version?: number;
  deletedAt?: string | null;
  terminationReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  divisionName?: string;
  headName: string;
  headUid: string;
  description: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Employee {
  id: string;
  uid: string;
  nip: string;
  fullName: string;
  jobTitle: string;
  departmentId: string;
  departmentName: string;
  managerEmployeeId: string;
  managerUid: string;
  shiftId: string;
  workLocationId: string;
  employmentType: EmploymentType;
  joinDate: string;
  status: EmployeeStatus;
  avatarUrl: string;
  leaveQuotaAnnual: number;
  leaveUsedAnnual: number;
  workHistory?: string[];
  documentItems?: string[];
  version?: number;
  deletedAt?: string | null;
  terminationReason?: string;
  terminatedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmployeeCompensation {
  uid: string;
  phone: string;
  address: string;
  bankName: string;
  bankAccountMasked: string;
  baseSalary: number;
  fixedAllowance: number;
  mealAllowancePerDay: number;
  transportAllowancePerDay: number;
  updatedAt?: unknown;
}

export interface OfficeLocation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive: boolean;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Shift {
  id: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  workDaysLabel: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceLog {
  id: string;
  uid: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  managerUid: string;
  date: string;
  shiftId: string;
  shiftName: string;
  checkInTime: string;
  checkOutTime: string;
  checkInLat: number;
  checkInLng: number;
  distanceMeters: number;
  workMode: WorkMode;
  status: AttendanceStatus;
  workDurationMinutes?: number;
  earlyLeaveMinutes?: number;
  overtimeMinutes?: number;
  photoDataUrl?: string;
  notes: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaveRequest {
  id: string;
  uid: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  managerUid: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: LeaveStatus;
  supervisorDecisionBy: string;
  supervisorDecisionNote: string;
  hrdDecisionBy: string;
  hrdDecisionNote: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PayrollRun {
  id: string;
  periodKey: string;
  periodLabel: string;
  status: PayrollRunStatus;
  totalEmployees: number;
  totalGrossPay: number;
  totalDeductions: number;
  totalNetPay: number;
  createdByUid: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Payslip {
  id: string;
  payrollRunId: string;
  periodKey: string;
  periodLabel: string;
  uid: string;
  employeeId: string;
  employeeName: string;
  nip: string;
  departmentName: string;
  jobTitle: string;
  presentDays: number;
  lateCount: number;
  leaveDays: number;
  baseSalary: number;
  fixedAllowance: number;
  attendanceAllowance: number;
  overtimePay: number;
  lateDeduction: number;
  bpjsDeduction: number;
  taxPph21: number;
  netSalary: number;
  status: PayslipStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KpiCycle {
  id: string;
  title: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  status: KpiCycleStatus;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KpiEvaluation {
  id: string;
  cycleId: string;
  cycleTitle: string;
  uid: string;
  employeeId: string;
  employeeName: string;
  departmentId: string;
  managerUid: string;
  kpiSummary: string;
  itemTitles: string[];
  itemWeights: number[];
  itemTargets: string[];
  itemActuals: string[];
  itemScores: number[];
  selfScore: number;
  managerScore: number;
  finalScore: number;
  selfSummary: string;
  managerFeedback: string;
  status: KpiEvaluationStatus;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Announcement {
  id: string;
  title: string;
  category: AnnouncementCategory;
  content: string;
  targetRole: 'all' | UserRole;
  isPinned: boolean;
  publishedByName: string;
  publishedByUid: string;
  version?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  recipientEmployeeId: string;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  relatedModule: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export interface Position {
  id: string;
  code: string;
  title: string;
  departmentId: string;
  departmentName: string;
  gradeLevel: string;
  baseSalaryMin: number;
  baseSalaryMax: number;
  isLeadership: boolean;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface EmploymentContract {
  id: string;
  contractNumber: string;
  employeeId: string;
  employeeName: string;
  contractType: EmploymentType;
  startDate: string;
  endDate: string;
  baseSalary: number;
  fixedAllowance: number;
  mealAllowancePerDay: number;
  transportAllowancePerDay: number;
  isCurrent: boolean;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface LeaveTypeRecord {
  id: string;
  code: LeaveType;
  name: string;
  defaultQuota: number;
  isPaid: boolean;
  requiresHrApproval: boolean;
  deductsAnnualQuota: boolean;
}

export interface LeaveBalanceRecord {
  id: string;
  employeeId: string;
  leaveTypeCode: LeaveType;
  year: number;
  totalQuota: number;
  usedDays: number;
}

export interface PermissionRecord {
  id: string;
  code: PermissionCode;
  module: string;
  action: string;
  description: string;
}

export type PermissionCode =
  | 'company.manage'
  | 'users.manage'
  | 'roles.manage'
  | 'employees.manage'
  | 'employees.read_all'
  | 'employees.read_team'
  | 'organization.manage'
  | 'presensi.manage'
  | 'presensi.read_all'
  | 'presensi.read_team'
  | 'presensi.self'
  | 'leaves.approve_supervisor'
  | 'leaves.approve_hrd'
  | 'leaves.read_all'
  | 'leaves.self'
  | 'payroll.manage'
  | 'payroll.read_all'
  | 'payslip.self'
  | 'kpi.manage'
  | 'kpi.read_all'
  | 'kpi.manage_team'
  | 'kpi.self'
  | 'communications.manage'
  | 'communications.read'
  | 'reports.read'
  | 'audit.read'
  | 'profile.self';

export type RolePermissionMatrix = Record<UserRole, PermissionCode[]>;

export interface PublicDemoWorker {
  id: string;
  uid: string;
  employeeId: string;
  fullName: string;
  jobTitle: string;
  departmentName: string;
  role: UserRole;
  avatarUrl: string;
}

export const ALL_PERMISSION_CODES: PermissionCode[] = [
  'company.manage',
  'users.manage',
  'roles.manage',
  'employees.manage',
  'employees.read_all',
  'employees.read_team',
  'organization.manage',
  'presensi.manage',
  'presensi.read_all',
  'presensi.read_team',
  'presensi.self',
  'leaves.approve_supervisor',
  'leaves.approve_hrd',
  'leaves.read_all',
  'leaves.self',
  'payroll.manage',
  'payroll.read_all',
  'payslip.self',
  'kpi.manage',
  'kpi.read_all',
  'kpi.manage_team',
  'kpi.self',
  'communications.manage',
  'communications.read',
  'reports.read',
  'audit.read',
  'profile.self',
];

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionMatrix = {
  super_admin: [...ALL_PERMISSION_CODES],
  hrd: [
    'employees.manage',
    'employees.read_all',
    'organization.manage',
    'presensi.manage',
    'presensi.read_all',
    'presensi.self',
    'leaves.approve_hrd',
    'leaves.read_all',
    'leaves.self',
    'payroll.manage',
    'payroll.read_all',
    'payslip.self',
    'kpi.manage',
    'kpi.read_all',
    'kpi.self',
    'communications.manage',
    'communications.read',
    'reports.read',
    'audit.read',
    'profile.self',
  ],
  management: [
    'employees.read_all',
    'presensi.read_all',
    'presensi.self',
    'leaves.read_all',
    'leaves.self',
    'payroll.read_all',
    'payslip.self',
    'kpi.read_all',
    'kpi.self',
    'communications.read',
    'reports.read',
    'audit.read',
    'profile.self',
  ],
  supervisor: [
    'employees.read_team',
    'presensi.read_team',
    'presensi.self',
    'leaves.approve_supervisor',
    'leaves.self',
    'payslip.self',
    'kpi.manage_team',
    'kpi.self',
    'communications.read',
    'reports.read',
    'profile.self',
  ],
  employee: [
    'profile.self',
    'presensi.self',
    'leaves.self',
    'payslip.self',
    'kpi.self',
    'communications.read',
  ],
};

export function hasPermissionCode(
  permissions: readonly PermissionCode[] | undefined | null,
  code: PermissionCode,
): boolean {
  if (!permissions) return false;
  return permissions.includes(code);
}

export interface CompanySettings {
  id: string;
  companyName: string;
  appName: string;
  officeCity: string;
  defaultWorkHours: number;
  lateDeductionPerIncident: number;
  overtimeRatePerHour: number;
  bpjsEmployeePercent: number;
  pph21FlatPercent: number;
  updatedByName: string;
  version?: number;
  updatedAt?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface ApiConflictDetails<T = unknown> {
  code: 'VERSION_CONFLICT' | 'IDEMPOTENCY_CONFLICT' | 'DUPLICATE_RECORD';
  message: string;
  latest?: T;
  expectedVersion?: number;
  currentVersion?: number;
}

export function isElevatedRole(role?: UserRole | null): boolean {
  return role === 'super_admin' || role === 'hrd' || role === 'management';
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  hrd: 'HR Admin',
  management: 'Management',
  supervisor: 'Supervisor',
  employee: 'Karyawan',
};

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  annual: 'Cuti Tahunan',
  sick: 'Sakit',
  permission: 'Izin Tidak Masuk',
  maternity: 'Cuti Melahirkan',
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending_supervisor: 'Menunggu Supervisor',
  pending_hrd: 'Menunggu HRD',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
};

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  onsite: 'Kantor (WFO)',
  wfh: 'Kerja Jarak Jauh (WFH)',
  field: 'Tugas Lapangan',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  on_time: 'Tepat Waktu',
  late: 'Terlambat',
  outside_radius: 'Di Luar Radius',
};

export const ANNOUNCEMENT_CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  kebijakan: 'Kebijakan Perusahaan',
  hr_info: 'Informasi HR',
  acara: 'Agenda & Acara',
  darurat: 'Pemberitahuan Penting',
};

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  approval_update: 'Status Persetujuan',
  attendance_reminder: 'Pengingat Presensi',
  announcement: 'Pengumuman Baru',
  payroll_info: 'Informasi Payroll',
  kpi_update: 'Evaluasi KPI',
};
