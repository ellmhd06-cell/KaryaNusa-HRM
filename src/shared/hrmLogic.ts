import type { AttendanceStatus, WorkMode } from './types.ts';

const EARTH_RADIUS_METERS = 6371000;

export function calculateHaversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function timeStringToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr ?? 0);
  const m = Number(mStr ?? 0);
  return h * 60 + m;
}

export function determineAttendanceStatus(params: {
  checkInTime: string;
  shiftStartTime: string;
  graceMinutes: number;
  distanceMeters: number;
  radiusMeters: number;
  workMode: WorkMode;
}): {
  status: AttendanceStatus;
  withinRadius: boolean;
  lateMinutes: number;
} {
  const checkInMin = timeStringToMinutes(params.checkInTime);
  const deadlineMin = timeStringToMinutes(params.shiftStartTime) + params.graceMinutes;
  const lateMinutes = Math.max(0, checkInMin - deadlineMin);
  const withinRadius = params.distanceMeters <= params.radiusMeters;

  if (params.workMode === 'onsite' && !withinRadius) {
    return { status: 'outside_radius', withinRadius: false, lateMinutes };
  }
  if (lateMinutes > 0) {
    return { status: 'late', withinRadius, lateMinutes };
  }
  return { status: 'on_time', withinRadius, lateMinutes: 0 };
}

export function calculateAttendanceCheckoutMetrics(params: {
  checkInTime: string;
  checkOutTime: string;
  shiftEndTime: string;
}): {
  workDurationMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
} {
  const inMin = timeStringToMinutes(params.checkInTime);
  let outMin = timeStringToMinutes(params.checkOutTime);
  let endMin = timeStringToMinutes(params.shiftEndTime);

  const isOvernightShift = endMin <= inMin;
  if (isOvernightShift) {
    endMin += 1440;
    if (outMin < inMin) {
      outMin += 1440;
    }
  } else if (outMin < inMin && inMin - outMin > 360) {
    outMin += 1440;
  }

  const workDurationMinutes = Math.max(0, outMin - inMin);
  const earlyLeaveMinutes = outMin < endMin ? endMin - outMin : 0;
  const overtimeMinutes = outMin > endMin ? Math.min(720, outMin - endMin) : 0;

  return {
    workDurationMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
  };
}

export function formatHoursMinutesLong(minutes?: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes ?? 0));
  const h = Math.floor(safeMinutes / 60);
  const m = safeMinutes % 60;
  return `${h} Jam ${m} Menit`;
}

export function formatDurationMinutes(minutes?: number): string {
  return formatHoursMinutesLong(minutes);
}

export function calculateWorkingDays(startDateStr: string, endDateStr: string): number {
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return 0;
  }

  let count = 0;
  const cursor = new Date(start);
  while (cursor <= end && count < 120) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

export interface PayslipCalculationInput {
  employeeId: string;
  baseSalary: number;
  fixedAllowance: number;
  mealAllowancePerDay: number;
  transportAllowancePerDay: number;
  presentDays: number;
  lateCount: number;
  overtimeHours?: number;
  lateDeductionPerIncident?: number;
  bpjsRatePercent?: number;
  pph21RatePercent?: number;
}

export interface PayslipCalculationOutput {
  employeeId: string;
  attendanceAllowance: number;
  overtimePay: number;
  lateDeduction: number;
  bpjsDeduction: number;
  taxPph21: number;
  grossPay: number;
  totalDeductions: number;
  netSalary: number;
}

export function calculateMonthlyPayslip(
  input: PayslipCalculationInput,
): PayslipCalculationOutput {
  const attendanceAllowance = Math.round(
    input.presentDays * (input.mealAllowancePerDay + input.transportAllowancePerDay),
  );
  const hourlyRate = input.baseSalary / 173;
  const overtimePay = Math.round((input.overtimeHours ?? 0) * hourlyRate * 1.5);
  const grossPay = Math.round(
    input.baseSalary + input.fixedAllowance + attendanceAllowance + overtimePay,
  );

  // Potongan keterlambatan proporsional sesuai kebijakan perusahaan (default Rp50.000/insiden)
  const lateRate = input.lateDeductionPerIncident ?? 50000;
  const lateDeduction = Math.round(input.lateCount * lateRate);
  // Iuran BPJS karyawan (default 3% dari gaji + tunjangan tetap)
  const bpjsBase = input.baseSalary + input.fixedAllowance;
  const bpjsPct = (input.bpjsRatePercent ?? 3) / 100;
  const bpjsDeduction = Math.round(bpjsBase * bpjsPct);
  // Estimasi PPh21 TER sederhana untuk penghasilan di atas PTKP bulanan
  const taxableApprox = Math.max(0, grossPay - 4500000);
  const taxPct = (input.pph21RatePercent ?? 2.5) / 100;
  const taxPph21 = Math.round(taxableApprox * taxPct);

  const totalDeductions = lateDeduction + bpjsDeduction + taxPph21;
  const netSalary = Math.max(0, grossPay - totalDeductions);

  return {
    employeeId: input.employeeId,
    attendanceAllowance,
    overtimePay,
    lateDeduction,
    bpjsDeduction,
    taxPph21,
    grossPay,
    totalDeductions,
    netSalary,
  };
}

export function calculateWeightedKpiScore(weights: number[], scores: number[]): number {
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) return 0;
  const weightedSum = weights.reduce((acc, w, idx) => acc + w * (scores[idx] ?? 0), 0);
  return Math.round((weightedSum / totalWeight) * 10) / 10;
}

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDateIndo(dateStr: string): string {
  if (!dateStr) return '-';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const base = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return dateKey;
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

export function getCurrentTimeHHMM(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}
