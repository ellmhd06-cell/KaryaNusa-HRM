import { z } from 'zod';

export const geofenceValidationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  officeLatitude: z.number().min(-90).max(90),
  officeLongitude: z.number().min(-180).max(180),
  radiusMeters: z.number().min(20).max(10000),
  workMode: z.enum(['onsite', 'wfh', 'field']),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/),
  shiftStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().min(0).max(120),
});

export const checkoutCalculationSchema = z.object({
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/),
  shiftEndTime: z.string().regex(/^\d{2}:\d{2}$/),
});

export const leaveDaysSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const payrollCalculateSchema = z.object({
  items: z
    .array(
      z.object({
        employeeId: z.string().min(1).max(64),
        baseSalary: z.number().min(0),
        fixedAllowance: z.number().min(0),
        mealAllowancePerDay: z.number().min(0),
        transportAllowancePerDay: z.number().min(0),
        presentDays: z.number().min(0).max(31),
        lateCount: z.number().min(0).max(31),
        overtimeHours: z.number().min(0).max(200).default(0),
      }),
    )
    .min(1)
    .max(200),
});

export const kpiCalculateSchema = z.object({
  weights: z.array(z.number().min(0).max(100)).min(1).max(8),
  scores: z.array(z.number().min(0).max(100)).min(1).max(8),
});

export const newEmployeeSchema = z.object({
  nip: z.string().trim().min(2).max(32),
  fullName: z.string().trim().min(2).max(120),
  jobTitle: z.string().trim().min(2).max(100),
  departmentId: z.string().min(1).max(64),
  employmentType: z.enum(['Tetap', 'Kontrak', 'Probation', 'Magang']),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseSalary: z.number().min(0),
  fixedAllowance: z.number().min(0),
  bankName: z.string().trim().min(2).max(60),
  bankAccountMasked: z.string().trim().min(3).max(40),
  role: z.enum(['super_admin', 'hrd', 'management', 'supervisor', 'employee']).optional(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(3).max(140),
  category: z.enum(['kebijakan', 'hr_info', 'acara', 'darurat']),
  content: z.string().trim().min(5).max(1200),
  targetRole: z.enum(['all', 'super_admin', 'hrd', 'management', 'supervisor', 'employee']),
  isPinned: z.boolean(),
});

export const companySettingsSchema = z.object({
  companyName: z.string().trim().min(2).max(140),
  appName: z.string().trim().min(2).max(80),
  officeCity: z.string().trim().min(2).max(80),
  defaultWorkHours: z.number().min(4).max(12),
  lateDeductionPerIncident: z.number().min(0).max(5000000),
  overtimeRatePerHour: z.number().min(0).max(2000000),
  bpjsEmployeePercent: z.number().min(0).max(15),
  pph21FlatPercent: z.number().min(0).max(35),
  expectedVersion: z.number().int().positive().optional(),
});

export const employeeUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  jobTitle: z.string().trim().min(2).max(100).optional(),
  departmentId: z.string().min(1).max(64).optional(),
  managerEmployeeId: z.string().max(64).optional(),
  shiftId: z.string().min(1).max(64).optional(),
  workLocationId: z.string().min(1).max(64).optional(),
  employmentType: z.enum(['Tetap', 'Kontrak', 'Probation', 'Magang']).optional(),
  status: z.enum(['active', 'on_leave', 'inactive']).optional(),
  leaveQuotaAnnual: z.number().min(0).max(60).optional(),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(300).optional(),
  bankName: z.string().trim().min(1).max(60).optional(),
  bankAccountMasked: z.string().trim().min(2).max(40).optional(),
  baseSalary: z.number().min(0).optional(),
  fixedAllowance: z.number().min(0).optional(),
  workHistory: z.array(z.string().max(240)).max(20).optional(),
  documentItems: z.array(z.string().max(240)).max(20).optional(),
  expectedVersion: z.number().int().positive().optional(),
  expectedUpdatedAt: z.string().optional(),
});

export const terminateEmployeeSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan pemberhentian minimal 3 karakter.').max(280),
  expectedVersion: z.number().int().positive().optional(),
});

export const positionSchema = z.object({
  code: z.string().trim().min(2).max(32),
  title: z.string().trim().min(2).max(100),
  departmentId: z.string().min(1).max(64),
  gradeLevel: z.string().trim().min(1).max(20),
  baseSalaryMin: z.number().min(0),
  baseSalaryMax: z.number().min(0),
  isLeadership: z.boolean(),
});

export const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(24),
  divisionName: z.string().trim().min(2).max(100).default('Divisi Operasional'),
  headName: z.string().trim().max(120).optional(),
  headUid: z.string().max(128).optional(),
  description: z.string().trim().max(300).default('Unit operasional perusahaan.'),
});

export const officeLocationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  address: z.string().trim().min(2).max(240),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMeters: z.number().min(20).max(10000).default(250),
  isActive: z.boolean().default(true),
});

export const shiftSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(20),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().min(0).max(120).default(15),
  workDaysLabel: z.string().trim().min(2).max(60).default('Senin - Jumat'),
});

export const clockInSchema = z.object({
  employeeId: z.string().min(1).max(64).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shiftId: z.string().min(1).max(64),
  shiftName: z.string().min(1).max(80),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/),
  checkInLat: z.number().min(-90).max(90).default(0),
  checkInLng: z.number().min(-180).max(180).default(0),
  distanceMeters: z.number().min(0).default(0),
  workMode: z.enum(['onsite', 'wfh', 'field']).default('onsite'),
  status: z.enum(['on_time', 'late', 'outside_radius']).default('on_time'),
  photoDataUrl: z.string().max(160000).optional(),
  notes: z.string().max(240).default(''),
});

export const clockOutSchema = z.object({
  attendanceId: z.string().min(1).max(64),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/),
  workDurationMinutes: z.number().min(0).max(1440).optional(),
  earlyLeaveMinutes: z.number().min(0).max(1440).optional(),
  overtimeMinutes: z.number().min(0).max(720).optional(),
  notes: z.string().max(240).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const attendanceUpdateSchema = z.object({
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  checkOutTime: z.union([z.string().regex(/^\d{2}:\d{2}$/), z.literal('')]).optional(),
  status: z.enum(['on_time', 'late', 'outside_radius']).optional(),
  notes: z.string().max(240).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const leaveCreateSchema = z.object({
  employeeId: z.string().min(1).max(64).optional(),
  leaveType: z.enum(['annual', 'sick', 'permission', 'maternity']).default('annual'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalDays: z.number().int().min(1).max(90),
  reason: z.string().trim().min(3, 'Alasan cuti minimal 3 karakter.').max(400),
});

export const leaveDecisionSchema = z.object({
  stage: z.enum(['supervisor', 'hrd', 'cancel']),
  approved: z.boolean().default(false),
  note: z.string().max(240).default(''),
  expectedVersion: z.number().int().positive().optional(),
});

export const payrollGenerateSchema = z.object({
  periodKey: z.string().regex(/^\d{4}-\d{2}$/, 'Format periode payroll harus YYYY-MM.'),
  periodLabel: z.string().trim().min(3).max(60),
});

export const kpiCreateSchema = z.object({
  employeeId: z.string().min(1).max(64).optional(),
  uid: z.string().min(1).max(128).optional(),
  cycleId: z.string().min(1).max(64).optional(),
  cycleTitle: z.string().min(2).max(120).optional(),
  kpiSummary: z.string().trim().min(3).max(200),
  itemTitles: z.array(z.string().min(1).max(140)).min(1).max(8),
  itemWeights: z.array(z.number().min(0).max(100)).min(1).max(8),
  itemTargets: z.array(z.string().max(120)).min(1).max(8),
});

export const kpiSelfSchema = z.object({
  itemActuals: z.array(z.string().max(160)).min(1).max(8),
  selfScore: z.number().min(0).max(100),
  selfSummary: z.string().max(400).default(''),
  expectedVersion: z.number().int().positive().optional(),
});

export const kpiReviewSchema = z.object({
  itemScores: z.array(z.number().min(0).max(100)).min(1).max(8),
  managerScore: z.number().min(0).max(100),
  finalScore: z.number().min(0).max(100),
  managerFeedback: z.string().max(400).default(''),
  expectedVersion: z.number().int().positive().optional(),
});

export const reminderBatchSchema = z.object({
  message: z.string().trim().min(3, 'Pesan pengingat terlalu pendek.').max(380),
});

export const emailLoginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid.').max(140),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter.').max(128),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email('Format email tidak valid.').max(140),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(8, 'Token reset tidak valid.').max(128),
  newPassword: z.string().min(8, 'Kata sandi baru minimal 8 karakter.').max(128),
});

export const userStatusSchema = z.object({
  status: z.enum(['active', 'inactive']),
  expectedVersion: z.number().int().positive().optional(),
});

export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Kata sandi baru minimal 8 karakter.').max(128),
});

export const rolePermissionsUpdateSchema = z.object({
  permissions: z.array(z.string().min(3).max(64)).max(40),
});

export const departmentUpdateSchema = departmentSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

export const positionUpdateSchema = positionSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

export const officeLocationUpdateSchema = officeLocationSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

export const shiftUpdateSchema = shiftSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

export const kpiCycleSchema = z.object({
  title: z.string().trim().min(3).max(120),
  periodLabel: z.string().trim().min(2).max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['active', 'closed']).default('active'),
});

export const kpiCycleUpdateSchema = kpiCycleSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});

export const announcementUpdateSchema = announcementSchema.partial().extend({
  expectedVersion: z.number().int().positive().optional(),
});
