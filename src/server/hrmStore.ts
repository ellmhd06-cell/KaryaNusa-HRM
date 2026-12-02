import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  calculateMonthlyPayslip,
  getTodayDateKey,
  shiftDateKey,
} from '../shared/hrmLogic.ts';
import type {
  Announcement,
  AppNotification,
  AttendanceLog,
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
  LeaveTypeRecord,
  OfficeLocation,
  PayrollRun,
  Payslip,
  PermissionCode,
  PermissionRecord,
  Position,
  RolePermissionMatrix,
  Shift,
  UserAccount,
} from '../shared/types.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../shared/types.ts';

export interface StoredUserAccount extends UserAccount {
  passwordHash?: string;
}

export interface PasswordResetTokenRecord {
  token: string;
  uid: string;
  email: string;
  expiresAt: string;
}

export interface IdempotencyRecord {
  key: string;
  actorUid: string;
  method: string;
  path: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
  createdAt: string;
  expiresAt: number;
}

export interface HrmDatabaseState {
  users: StoredUserAccount[];
  permissions: PermissionRecord[];
  rolePermissions: RolePermissionMatrix;
  passwordResetTokens: PasswordResetTokenRecord[];
  revokedSessionJtis: Record<string, number>;
  revokedUserUidsAfter: Record<string, number>;
  idempotencyKeys: Record<string, IdempotencyRecord>;
  departments: Department[];
  positions: Position[];
  employees: Employee[];
  compensations: Record<string, EmployeeCompensation>;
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
  auditLogs: AuditLog[];
  companySettings: CompanySettings;
}

let activeStorePath = process.env.HRM_STORE_PATH
  ? path.resolve(process.env.HRM_STORE_PATH)
  : path.resolve(process.cwd(), 'data', 'karyanusa_hrm.json');

let cachedState: HrmDatabaseState | null = null;
let txQueue: Promise<unknown> = Promise.resolve();

export function setStorePathForTests(customPath: string): void {
  activeStorePath = path.resolve(customPath);
  cachedState = null;
}

export function resetStoreCacheForTests(): void {
  cachedState = null;
}

export function createEntityId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expectedBuf = Buffer.from(hexHash, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function sanitizeUserForClient(user: StoredUserAccount): UserAccount {
  const { passwordHash: _omitted, ...safeUser } = user;
  return safeUser;
}

function createInitialSeedState(): HrmDatabaseState {
  const nowIso = new Date().toISOString();
  const today = getTodayDateKey();
  const d1 = shiftDateKey(today, -1);
  const d2 = shiftDateKey(today, -2);
  const d3 = shiftDateKey(today, -3);
  const d4 = shiftDateKey(today, -4);
  const d5 = shiftDateKey(today, -5);
  const d6 = shiftDateKey(today, -6);

  const defaultDemoPass = process.env.DEMO_DEFAULT_PASSWORD || 'KaryaNusa#2026';

  const users: StoredUserAccount[] = [
    {
      id: 'usr-admin-utama',
      uid: 'usr-admin-utama',
      email: 'fadelmhdpasha@gmail.com',
      displayName: 'Fadel Pasha',
      role: 'super_admin',
      employeeId: 'emp-admin-utama',
      status: 'active',
      passwordHash: hashPasswordScrypt(defaultDemoPass),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-nadia-hr',
      uid: 'usr-nadia-hr',
      email: 'nadia.kusuma@karyanusa.co.id',
      displayName: 'Nadia Kusuma',
      role: 'hrd',
      employeeId: 'emp-nadia-hr',
      status: 'active',
      passwordHash: hashPasswordScrypt(defaultDemoPass),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-ratna-fin',
      uid: 'usr-ratna-fin',
      email: 'ratna.wijaya@karyanusa.co.id',
      displayName: 'Ratna Wijaya',
      role: 'management',
      employeeId: 'emp-ratna-fin',
      status: 'active',
      passwordHash: hashPasswordScrypt(defaultDemoPass),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-bagas-tech',
      uid: 'usr-bagas-tech',
      email: 'bagas.pratama@karyanusa.co.id',
      displayName: 'Bagas Pratama',
      role: 'supervisor',
      employeeId: 'emp-bagas-tech',
      status: 'active',
      passwordHash: hashPasswordScrypt(defaultDemoPass),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'usr-sinta-eng',
      uid: 'usr-sinta-eng',
      email: 'sinta.maharani@karyanusa.co.id',
      displayName: 'Sinta Maharani',
      role: 'employee',
      employeeId: 'emp-sinta-eng',
      status: 'active',
      passwordHash: hashPasswordScrypt(defaultDemoPass),
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const permissions: PermissionRecord[] = [
    { id: 'perm-1', code: 'company.manage', module: 'Perusahaan', action: 'Kelola pengaturan perusahaan & tarif sistem', description: 'Khusus Super Admin untuk mengubah profil perusahaan dan parameter global.' },
    { id: 'perm-2', code: 'users.manage', module: 'Akun Pengguna', action: 'Kelola status akun, peran & reset kata sandi', description: 'Mengaktifkan/menonaktifkan akun pekerja serta mengatur ulang kata sandi.' },
    { id: 'perm-3', code: 'roles.manage', module: 'Role & Permission', action: 'Atur matriks role dan izin akses API', description: 'Mengonfigurasi izin granular setiap peran di server.' },
    { id: 'perm-4', code: 'employees.manage', module: 'Direktori & Karyawan', action: 'Tambah & ubah data karyawan beserta kontrak', description: 'Mengelola master karyawan, akun otomatis, dan kompensasi.' },
    { id: 'perm-5', code: 'employees.read_all', module: 'Direktori & Karyawan', action: 'Lihat seluruh data karyawan perusahaan', description: 'Akses baca seluruh direktori karyawan.' },
    { id: 'perm-6', code: 'employees.read_team', module: 'Direktori & Karyawan', action: 'Lihat anggota tim bawahan langsung', description: 'Khusus Supervisor memantau anggota tim yang melapor kepadanya.' },
    { id: 'perm-7', code: 'organization.manage', module: 'Organisasi & Jabatan', action: 'Kelola departemen & master jabatan', description: 'Menambah dan memperbarui unit departemen dan grade jabatan.' },
    { id: 'perm-8', code: 'presensi.manage', module: 'Presensi & Shift', action: 'Kelola lokasi GPS, shift & koreksi presensi', description: 'Mengedit titik geofence, shift kerja, dan koreksi catatan presensi.' },
    { id: 'perm-9', code: 'presensi.read_all', module: 'Presensi & Shift', action: 'Pantau seluruh log & catatan presensi', description: 'Melihat catatan kehadiran seluruh karyawan perusahaan.' },
    { id: 'perm-10', code: 'presensi.read_team', module: 'Presensi & Shift', action: 'Pantau presensi & catatan tim', description: 'Melihat log presensi dan catatan kehadiran anggota tim langsung.' },
    { id: 'perm-11', code: 'presensi.self', module: 'Presensi & Shift', action: 'Check-in selfie kamera & check-out pribadi', description: 'Melakukan presensi harian dengan kamera selfie langsung dan GPS.' },
    { id: 'perm-12', code: 'leaves.approve_supervisor', module: 'Cuti & Persetujuan', action: 'Persetujuan tahap 1 cuti anggota tim', description: 'Menyetujui atau menolak pengajuan cuti bawahan langsung.' },
    { id: 'perm-13', code: 'leaves.approve_hrd', module: 'Cuti & Persetujuan', action: 'Persetujuan final HR & pemotongan kuota', description: 'Verifikasi final pengajuan cuti seluruh karyawan.' },
    { id: 'perm-14', code: 'leaves.read_all', module: 'Cuti & Persetujuan', action: 'Lihat seluruh riwayat pengajuan cuti', description: 'Akses baca pengajuan cuti lintas departemen.' },
    { id: 'perm-15', code: 'leaves.self', module: 'Cuti & Persetujuan', action: 'Ajukan & batalkan cuti pribadi', description: 'Mengirim pengajuan cuti/izin milik sendiri.' },
    { id: 'perm-16', code: 'payroll.manage', module: 'Payroll & Slip Gaji', action: 'Hitung gaji bulanan, rilis & tandai lunas', description: 'Menjalankan proses penggajian dan menerbitkan slip gaji.' },
    { id: 'perm-17', code: 'payroll.read_all', module: 'Payroll & Slip Gaji', action: 'Lihat rekapitulasi payroll perusahaan', description: 'Melihat ringkasan payroll dan komponen slip gaji seluruh tim.' },
    { id: 'perm-18', code: 'payslip.self', module: 'Payroll & Slip Gaji', action: 'Lihat & cetak slip gaji pribadi', description: 'Mengakses slip gaji resmi milik sendiri yang sudah terbit.' },
    { id: 'perm-19', code: 'kpi.manage', module: 'Kinerja & KPI', action: 'Tetapkan target & review KPI perusahaan', description: 'Mengelola siklus KPI dan meninjau evaluasi kinerja.' },
    { id: 'perm-20', code: 'kpi.read_all', module: 'Kinerja & KPI', action: 'Lihat performa KPI seluruh perusahaan', description: 'Memantau skor dan progres evaluasi kinerja perusahaan.' },
    { id: 'perm-21', code: 'kpi.manage_team', module: 'Kinerja & KPI', action: 'Tetapkan & nilai KPI anggota tim', description: 'Khusus Supervisor untuk menilai kinerja anggota tim langsung.' },
    { id: 'perm-22', code: 'kpi.self', module: 'Kinerja & KPI', action: 'Isi penilaian diri KPI pribadi', description: 'Mengirimkan capaian aktual KPI pribadi.' },
    { id: 'perm-23', code: 'communications.manage', module: 'Pengumuman & Notifikasi', action: 'Terbitkan pengumuman & pengingat presensi', description: 'Menyiarkan pengumuman perusahaan dan pengingat massal.' },
    { id: 'perm-24', code: 'communications.read', module: 'Pengumuman & Notifikasi', action: 'Baca pengumuman & notifikasi pribadi', description: 'Melihat papan pengumuman resmi dan pusat notifikasi.' },
    { id: 'perm-25', code: 'reports.read', module: 'Laporan HRM', action: 'Lihat laporan operasional perusahaan', description: 'Mengakses laporan presensi, cuti, dan SDM sesuai kewenangan.' },
    { id: 'perm-26', code: 'audit.read', module: 'Laporan & Audit', action: 'Tinjau jejak audit sistem', description: 'Melihat catatan aktivitas keamanan dan perubahan data.' },
    { id: 'perm-27', code: 'profile.self', module: 'Profil Pribadi', action: 'Lihat & perbarui kontak profil pribadi', description: 'Melihat profil pribadi serta memperbarui nomor telepon dan alamat.' },
  ];

  const rolePermissions: RolePermissionMatrix = {
    super_admin: [...DEFAULT_ROLE_PERMISSIONS.super_admin],
    hrd: [...DEFAULT_ROLE_PERMISSIONS.hrd],
    management: [...DEFAULT_ROLE_PERMISSIONS.management],
    supervisor: [...DEFAULT_ROLE_PERMISSIONS.supervisor],
    employee: [...DEFAULT_ROLE_PERMISSIONS.employee],
  };

  const departments: Department[] = [
    {
      id: 'dept-ops',
      name: 'SDM & Operasional',
      code: 'OPS',
      divisionName: 'Divisi Korporat & People',
      headName: 'Nadia Kusuma',
      headUid: 'usr-nadia-hr',
      description: 'Tata kelola talenta, hubungan industrial, dan kepatuhan operasional.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'dept-tech',
      name: 'Teknologi & Produk',
      code: 'TECH',
      divisionName: 'Divisi Digital & Inovasi',
      headName: 'Bagas Pratama',
      headUid: 'usr-bagas-tech',
      description: 'Pengembangan platform enterprise dan infrastruktur cloud.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'dept-fin',
      name: 'Keuangan & Akuntansi',
      code: 'FIN',
      divisionName: 'Divisi Keuangan Korporat',
      headName: 'Ratna Wijaya',
      headUid: 'usr-ratna-fin',
      description: 'Pengendalian anggaran, payroll, dan pelaporan pajak PPh 21.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const positions: Position[] = [
    {
      id: 'pos-vp-people',
      code: 'VP-PPL',
      title: 'VP People & Architecture',
      departmentId: 'dept-ops',
      departmentName: 'SDM & Operasional',
      gradeLevel: 'E1',
      baseSalaryMin: 25000000,
      baseSalaryMax: 42000000,
      isLeadership: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'pos-hr-mgr',
      code: 'MGR-HR',
      title: 'HRD Operations Manager',
      departmentId: 'dept-ops',
      departmentName: 'SDM & Operasional',
      gradeLevel: 'M2',
      baseSalaryMin: 18000000,
      baseSalaryMax: 28000000,
      isLeadership: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'pos-fin-lead',
      code: 'LEAD-FIN',
      title: 'Finance & Compliance Lead',
      departmentId: 'dept-fin',
      departmentName: 'Keuangan & Akuntansi',
      gradeLevel: 'M2',
      baseSalaryMin: 20000000,
      baseSalaryMax: 32000000,
      isLeadership: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'pos-eng-supv',
      code: 'SUPV-ENG',
      title: 'Engineering Supervisor',
      departmentId: 'dept-tech',
      departmentName: 'Teknologi & Produk',
      gradeLevel: 'S1',
      baseSalaryMin: 16000000,
      baseSalaryMax: 24000000,
      isLeadership: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'pos-sr-fe',
      code: 'SR-FE',
      title: 'Senior Frontend Engineer',
      departmentId: 'dept-tech',
      departmentName: 'Teknologi & Produk',
      gradeLevel: 'P3',
      baseSalaryMin: 13000000,
      baseSalaryMax: 19500000,
      isLeadership: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const officeLocations: OfficeLocation[] = [
    {
      id: 'loc-jakarta-hq',
      name: 'Kantor Pusat Sudirman',
      address: 'Jl. Jend. Sudirman Kav. 52-53, Jakarta Selatan',
      latitude: -6.2246,
      longitude: 106.8097,
      radiusMeters: 350,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'loc-bandung-hub',
      name: 'Bandung Tech Hub',
      address: 'Jl. Ir. H. Juanda No. 120, Bandung',
      latitude: -6.8898,
      longitude: 107.6131,
      radiusMeters: 300,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const shifts: Shift[] = [
    {
      id: 'shift-reguler',
      name: 'Shift Reguler Pagi',
      code: 'REG-08',
      startTime: '08:30',
      endTime: '17:30',
      graceMinutes: 15,
      workDaysLabel: 'Senin - Jumat',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'shift-fleksibel',
      name: 'Shift Fleksibel Tech',
      code: 'FLX-09',
      startTime: '09:30',
      endTime: '18:30',
      graceMinutes: 20,
      workDaysLabel: 'Senin - Jumat',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const employees: Employee[] = [
    {
      id: 'emp-admin-utama',
      uid: 'usr-admin-utama',
      nip: 'KN-2024001',
      fullName: 'Fadel Pasha',
      jobTitle: 'VP People & Architecture',
      departmentId: 'dept-ops',
      departmentName: 'SDM & Operasional',
      managerEmployeeId: '',
      managerUid: '',
      shiftId: 'shift-reguler',
      workLocationId: 'loc-jakarta-hq',
      employmentType: 'Tetap',
      joinDate: '2023-01-10',
      status: 'active',
      avatarUrl: '/src/assets/images/avatar_super_admin_1796082528305.jpg',
      leaveQuotaAnnual: 12,
      leaveUsedAnnual: 0,
      workHistory: ['2023-01 — Bergabung sebagai VP People & Architecture'],
      documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', 'SK Pengangkatan Direksi'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-nadia-hr',
      uid: 'usr-nadia-hr',
      nip: 'KN-2024002',
      fullName: 'Nadia Kusuma',
      jobTitle: 'HRD Operations Manager',
      departmentId: 'dept-ops',
      departmentName: 'SDM & Operasional',
      managerEmployeeId: 'emp-admin-utama',
      managerUid: 'usr-admin-utama',
      shiftId: 'shift-reguler',
      workLocationId: 'loc-jakarta-hq',
      employmentType: 'Tetap',
      joinDate: '2023-04-03',
      status: 'active',
      avatarUrl: '/src/assets/images/avatar_hr_director_1796013539214.jpg',
      leaveQuotaAnnual: 12,
      leaveUsedAnnual: 1,
      workHistory: [
        '2023-04 — Senior HR Specialist',
        '2025-01 — Promosi HRD Operations Manager',
      ],
      documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', 'Sertifikasi CHRP'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-ratna-fin',
      uid: 'usr-ratna-fin',
      nip: 'KN-2024005',
      fullName: 'Ratna Wijaya',
      jobTitle: 'Finance & Compliance Lead',
      departmentId: 'dept-fin',
      departmentName: 'Keuangan & Akuntansi',
      managerEmployeeId: 'emp-admin-utama',
      managerUid: 'usr-admin-utama',
      shiftId: 'shift-reguler',
      workLocationId: 'loc-jakarta-hq',
      employmentType: 'Tetap',
      joinDate: '2023-06-15',
      status: 'active',
      avatarUrl: '/src/assets/images/avatar_finance_exec_1796082528318.jpg',
      leaveQuotaAnnual: 12,
      leaveUsedAnnual: 1,
      workHistory: [
        '2023-06 — Tax & Payroll Specialist',
        '2025-03 — Finance & Compliance Lead',
      ],
      documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', 'Sertifikat Brevet A/B'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-bagas-tech',
      uid: 'usr-bagas-tech',
      nip: 'KN-2024003',
      fullName: 'Bagas Pratama',
      jobTitle: 'Engineering Supervisor',
      departmentId: 'dept-tech',
      departmentName: 'Teknologi & Produk',
      managerEmployeeId: 'emp-admin-utama',
      managerUid: 'usr-admin-utama',
      shiftId: 'shift-fleksibel',
      workLocationId: 'loc-jakarta-hq',
      employmentType: 'Tetap',
      joinDate: '2023-09-04',
      status: 'active',
      avatarUrl: '/src/assets/images/avatar_tech_lead_1796013539468.jpg',
      leaveQuotaAnnual: 12,
      leaveUsedAnnual: 0,
      workHistory: [
        '2023-09 — Senior Fullstack Engineer',
        '2025-02 — Promosi Engineering Supervisor',
      ],
      documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', 'Kontrak Kerja Tetap PKWTT'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'emp-sinta-eng',
      uid: 'usr-sinta-eng',
      nip: 'KN-2024004',
      fullName: 'Sinta Maharani',
      jobTitle: 'Senior Frontend Engineer',
      departmentId: 'dept-tech',
      departmentName: 'Teknologi & Produk',
      managerEmployeeId: 'emp-bagas-tech',
      managerUid: 'usr-bagas-tech',
      shiftId: 'shift-fleksibel',
      workLocationId: 'loc-jakarta-hq',
      employmentType: 'Tetap',
      joinDate: '2024-02-05',
      status: 'active',
      avatarUrl: '/src/assets/images/avatar_staff_member_1796013539166.jpg',
      leaveQuotaAnnual: 12,
      leaveUsedAnnual: 2,
      workHistory: [
        '2024-02 — Frontend Engineer',
        '2026-01 — Promosi Senior Frontend Engineer',
      ],
      documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', 'Kontrak Kerja Tetap PKWTT'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const compensations: Record<string, EmployeeCompensation> = {
    'emp-admin-utama': {
      uid: 'usr-admin-utama',
      phone: '+62 811-9000-001',
      address: 'SCBD Lot 28, Jakarta Selatan',
      bankName: 'BCA',
      bankAccountMasked: '****-****-8801',
      baseSalary: 30000000,
      fixedAllowance: 5000000,
      mealAllowancePerDay: 75000,
      transportAllowancePerDay: 60000,
      updatedAt: nowIso,
    },
    'emp-nadia-hr': {
      uid: 'usr-nadia-hr',
      phone: '+62 812-8801-1102',
      address: 'Jl. Kemang Timur No. 18, Jakarta Selatan',
      bankName: 'Mandiri',
      bankAccountMasked: '****-****-4410',
      baseSalary: 22000000,
      fixedAllowance: 3500000,
      mealAllowancePerDay: 60000,
      transportAllowancePerDay: 50000,
      updatedAt: nowIso,
    },
    'emp-ratna-fin': {
      uid: 'usr-ratna-fin',
      phone: '+62 813-7721-5520',
      address: 'Jl. Menteng Raya No. 41, Jakarta Pusat',
      bankName: 'BCA',
      bankAccountMasked: '****-****-9930',
      baseSalary: 25000000,
      fixedAllowance: 4000000,
      mealAllowancePerDay: 60000,
      transportAllowancePerDay: 50000,
      updatedAt: nowIso,
    },
    'emp-bagas-tech': {
      uid: 'usr-bagas-tech',
      phone: '+62 812-4412-9034',
      address: 'Jl. Tebet Barat Dalam IV No. 9, Jakarta Selatan',
      bankName: 'BNI',
      bankAccountMasked: '****-****-2190',
      baseSalary: 19500000,
      fixedAllowance: 2500000,
      mealAllowancePerDay: 50000,
      transportAllowancePerDay: 40000,
      updatedAt: nowIso,
    },
    'emp-sinta-eng': {
      uid: 'usr-sinta-eng',
      phone: '+62 815-9901-3345',
      address: 'Jl. Setiabudi Tengah No. 22, Jakarta Selatan',
      bankName: 'BCA',
      bankAccountMasked: '****-****-7752',
      baseSalary: 15500000,
      fixedAllowance: 1800000,
      mealAllowancePerDay: 50000,
      transportAllowancePerDay: 40000,
      updatedAt: nowIso,
    },
  };

  const employmentContracts: EmploymentContract[] = employees.map((emp, idx) => {
    const comp = compensations[emp.id];
    return {
      id: `ctr-${emp.id}`,
      contractNumber: `CTR-2024-00${idx + 1}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      contractType: emp.employmentType,
      startDate: emp.joinDate,
      endDate: '',
      baseSalary: comp.baseSalary,
      fixedAllowance: comp.fixedAllowance,
      mealAllowancePerDay: comp.mealAllowancePerDay,
      transportAllowancePerDay: comp.transportAllowancePerDay,
      isCurrent: true,
      notes: 'Perjanjian Kerja Waktu Tidak Tertentu aktif.',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  const attendanceLogs: AttendanceLog[] = [
    {
      id: 'att-seed-1',
      uid: 'usr-nadia-hr',
      employeeId: 'emp-nadia-hr',
      employeeName: 'Nadia Kusuma',
      departmentId: 'dept-ops',
      managerUid: 'usr-admin-utama',
      date: today,
      shiftId: 'shift-reguler',
      shiftName: 'Shift Reguler Pagi',
      checkInTime: '08:22',
      checkOutTime: '',
      checkInLat: -6.2247,
      checkInLng: 106.8096,
      distanceMeters: 28,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      photoDataUrl: '',
      notes: 'Hadir tepat waktu di Kantor Pusat Sudirman',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-2',
      uid: 'usr-bagas-tech',
      employeeId: 'emp-bagas-tech',
      employeeName: 'Bagas Pratama',
      departmentId: 'dept-tech',
      managerUid: 'usr-admin-utama',
      date: today,
      shiftId: 'shift-fleksibel',
      shiftName: 'Shift Fleksibel Tech',
      checkInTime: '09:18',
      checkOutTime: '',
      checkInLat: -6.2248,
      checkInLng: 106.8098,
      distanceMeters: 35,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      photoDataUrl: '',
      notes: 'Standup harian tim engineering',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-3',
      uid: 'usr-sinta-eng',
      employeeId: 'emp-sinta-eng',
      employeeName: 'Sinta Maharani',
      departmentId: 'dept-tech',
      managerUid: 'usr-bagas-tech',
      date: d1,
      shiftId: 'shift-fleksibel',
      shiftName: 'Shift Fleksibel Tech',
      checkInTime: '09:56',
      checkOutTime: '19:10',
      checkInLat: -6.2249,
      checkInLng: 106.8099,
      distanceMeters: 42,
      workMode: 'onsite',
      status: 'late',
      workDurationMinutes: 554,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 40,
      photoDataUrl: '',
      notes: 'Terlambat 6 menit karena kendala MRT, lembur rilis modul PWA',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-4',
      uid: 'usr-ratna-fin',
      employeeId: 'emp-ratna-fin',
      employeeName: 'Ratna Wijaya',
      departmentId: 'dept-fin',
      managerUid: 'usr-admin-utama',
      date: d1,
      shiftId: 'shift-reguler',
      shiftName: 'Shift Reguler Pagi',
      checkInTime: '08:15',
      checkOutTime: '17:45',
      checkInLat: -6.2245,
      checkInLng: 106.8095,
      distanceMeters: 22,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 570,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 15,
      photoDataUrl: '',
      notes: 'Rekonsiliasi payroll bulanan',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-5',
      uid: 'usr-nadia-hr',
      employeeId: 'emp-nadia-hr',
      employeeName: 'Nadia Kusuma',
      departmentId: 'dept-ops',
      managerUid: 'usr-admin-utama',
      date: d2,
      shiftId: 'shift-reguler',
      shiftName: 'Shift Reguler Pagi',
      checkInTime: '08:25',
      checkOutTime: '17:35',
      checkInLat: -6.2246,
      checkInLng: 106.8097,
      distanceMeters: 18,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 550,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 5,
      photoDataUrl: '',
      notes: 'Sesi wawancara kandidat',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-6',
      uid: 'usr-sinta-eng',
      employeeId: 'emp-sinta-eng',
      employeeName: 'Sinta Maharani',
      departmentId: 'dept-tech',
      managerUid: 'usr-bagas-tech',
      date: d3,
      shiftId: 'shift-fleksibel',
      shiftName: 'Shift Fleksibel Tech',
      checkInTime: '09:12',
      checkOutTime: '18:30',
      checkInLat: -6.2246,
      checkInLng: 106.8097,
      distanceMeters: 15,
      workMode: 'wfh',
      status: 'on_time',
      workDurationMinutes: 558,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      photoDataUrl: '',
      notes: 'WFH sprint planning',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-7',
      uid: 'usr-bagas-tech',
      employeeId: 'emp-bagas-tech',
      employeeName: 'Bagas Pratama',
      departmentId: 'dept-tech',
      managerUid: 'usr-admin-utama',
      date: d4,
      shiftId: 'shift-fleksibel',
      shiftName: 'Shift Fleksibel Tech',
      checkInTime: '09:29',
      checkOutTime: '18:45',
      checkInLat: -6.2247,
      checkInLng: 106.8098,
      distanceMeters: 31,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 556,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 15,
      photoDataUrl: '',
      notes: 'Code review arsitektur',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-8',
      uid: 'usr-ratna-fin',
      employeeId: 'emp-ratna-fin',
      employeeName: 'Ratna Wijaya',
      departmentId: 'dept-fin',
      managerUid: 'usr-admin-utama',
      date: d5,
      shiftId: 'shift-reguler',
      shiftName: 'Shift Reguler Pagi',
      checkInTime: '08:52',
      checkOutTime: '17:30',
      checkInLat: -6.2249,
      checkInLng: 106.81,
      distanceMeters: 48,
      workMode: 'onsite',
      status: 'late',
      workDurationMinutes: 518,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      photoDataUrl: '',
      notes: 'Terlambat 7 menit',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'att-seed-9',
      uid: 'usr-sinta-eng',
      employeeId: 'emp-sinta-eng',
      employeeName: 'Sinta Maharani',
      departmentId: 'dept-tech',
      managerUid: 'usr-bagas-tech',
      date: d6,
      shiftId: 'shift-fleksibel',
      shiftName: 'Shift Fleksibel Tech',
      checkInTime: '09:14',
      checkOutTime: '18:35',
      checkInLat: -6.2247,
      checkInLng: 106.8096,
      distanceMeters: 20,
      workMode: 'onsite',
      status: 'on_time',
      workDurationMinutes: 561,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 5,
      photoDataUrl: '',
      notes: 'Pengujian UI/UX',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const leaveTypes: LeaveTypeRecord[] = [
    {
      id: 'lt-annual',
      code: 'annual',
      name: 'Cuti Tahunan',
      defaultQuota: 12,
      isPaid: true,
      requiresHrApproval: true,
      deductsAnnualQuota: true,
    },
    {
      id: 'lt-sick',
      code: 'sick',
      name: 'Sakit',
      defaultQuota: 14,
      isPaid: true,
      requiresHrApproval: true,
      deductsAnnualQuota: false,
    },
    {
      id: 'lt-permission',
      code: 'permission',
      name: 'Izin Tidak Masuk',
      defaultQuota: 5,
      isPaid: true,
      requiresHrApproval: true,
      deductsAnnualQuota: false,
    },
    {
      id: 'lt-maternity',
      code: 'maternity',
      name: 'Cuti Melahirkan',
      defaultQuota: 90,
      isPaid: true,
      requiresHrApproval: true,
      deductsAnnualQuota: false,
    },
  ];

  const leaveBalances: LeaveBalanceRecord[] = employees.map((emp) => ({
    id: `lb-${emp.id}-2026`,
    employeeId: emp.id,
    leaveTypeCode: 'annual',
    year: 2026,
    totalQuota: emp.leaveQuotaAnnual,
    usedDays: emp.leaveUsedAnnual,
  }));

  const leaveRequests: LeaveRequest[] = [
    {
      id: 'lv-seed-1',
      uid: 'usr-sinta-eng',
      employeeId: 'emp-sinta-eng',
      employeeName: 'Sinta Maharani',
      departmentId: 'dept-tech',
      managerUid: 'usr-bagas-tech',
      leaveType: 'annual',
      startDate: shiftDateKey(today, 4),
      endDate: shiftDateKey(today, 5),
      totalDays: 2,
      reason: 'Acara keluarga di Yogyakarta; handover sprint sudah selesai.',
      status: 'pending_supervisor',
      supervisorDecisionBy: '',
      supervisorDecisionNote: '',
      hrdDecisionBy: '',
      hrdDecisionNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'lv-seed-2',
      uid: 'usr-ratna-fin',
      employeeId: 'emp-ratna-fin',
      employeeName: 'Ratna Wijaya',
      departmentId: 'dept-fin',
      managerUid: 'usr-admin-utama',
      leaveType: 'sick',
      startDate: shiftDateKey(today, -1),
      endDate: shiftDateKey(today, -1),
      totalDays: 1,
      reason: 'Kontrol kesehatan berkala dan istirahat sesuai surat dokter.',
      status: 'pending_hrd',
      supervisorDecisionBy: 'Fadel Pasha',
      supervisorDecisionNote: 'Disetujui tahap 1, diteruskan ke HRD.',
      hrdDecisionBy: '',
      hrdDecisionNote: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const payslips: Payslip[] = employees.map((emp) => {
    const comp = compensations[emp.id];
    const calc = calculateMonthlyPayslip({
      employeeId: emp.id,
      baseSalary: comp.baseSalary,
      fixedAllowance: comp.fixedAllowance,
      mealAllowancePerDay: comp.mealAllowancePerDay,
      transportAllowancePerDay: comp.transportAllowancePerDay,
      presentDays: 22,
      lateCount: emp.id === 'emp-sinta-eng' ? 1 : 0,
      overtimeHours: emp.id === 'emp-sinta-eng' ? 2 : 0,
    });
    return {
      id: `slip-202610-${emp.id}`,
      payrollRunId: 'run-2026-10',
      periodKey: '2026-10',
      periodLabel: 'Oktober 2026',
      uid: emp.uid,
      employeeId: emp.id,
      employeeName: emp.fullName,
      nip: emp.nip,
      departmentName: emp.departmentName,
      jobTitle: emp.jobTitle,
      presentDays: 22,
      lateCount: emp.id === 'emp-sinta-eng' ? 1 : 0,
      leaveDays: emp.leaveUsedAnnual,
      baseSalary: comp.baseSalary,
      fixedAllowance: comp.fixedAllowance,
      attendanceAllowance: calc.attendanceAllowance,
      overtimePay: calc.overtimePay,
      lateDeduction: calc.lateDeduction,
      bpjsDeduction: calc.bpjsDeduction,
      taxPph21: calc.taxPph21,
      netSalary: calc.netSalary,
      status: 'paid',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  const totalGrossPay = payslips.reduce(
    (s, p) => s + p.baseSalary + p.fixedAllowance + p.attendanceAllowance + p.overtimePay,
    0,
  );
  const totalDeductions = payslips.reduce(
    (s, p) => s + p.lateDeduction + p.bpjsDeduction + p.taxPph21,
    0,
  );
  const totalNetPay = payslips.reduce((s, p) => s + p.netSalary, 0);

  const payrollRuns: PayrollRun[] = [
    {
      id: 'run-2026-10',
      periodKey: '2026-10',
      periodLabel: 'Oktober 2026',
      status: 'paid',
      totalEmployees: payslips.length,
      totalGrossPay,
      totalDeductions,
      totalNetPay,
      createdByUid: 'usr-admin-utama',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const kpiCycles: KpiCycle[] = [
    {
      id: 'cycle-2026-q4',
      title: 'Evaluasi Kinerja Kuartal IV 2026',
      periodLabel: 'Okt - Des 2026',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const kpiEvaluations: KpiEvaluation[] = [
    {
      id: 'kpi-sinta-q4',
      cycleId: 'cycle-2026-q4',
      cycleTitle: 'Evaluasi Kinerja Kuartal IV 2026',
      uid: 'usr-sinta-eng',
      employeeId: 'emp-sinta-eng',
      employeeName: 'Sinta Maharani',
      departmentId: 'dept-tech',
      managerUid: 'usr-bagas-tech',
      kpiSummary: 'Kecepatan rilis UI & stabilitas sistem HRM',
      itemTitles: [
        'Pengiriman modul frontend tepat waktu',
        'Kualitas aksesibilitas & bug pasca rilis',
      ],
      itemWeights: [60, 40],
      itemTargets: ['>= 95% sprint tepat waktu', '<= 2 bug minor per rilis'],
      itemActuals: ['97% rilis selesai sesuai target', '1 bug minor terselesaikan'],
      itemScores: [92, 90],
      selfScore: 91,
      managerScore: 91.2,
      finalScore: 91.1,
      selfSummary: 'Berhasil menyelesaikan modul presensi mobile dan pelaporan tepat waktu.',
      managerFeedback: 'Kinerja sangat konsisten dan proaktif membantu rekan tim.',
      status: 'reviewed',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'kpi-bagas-q4',
      cycleId: 'cycle-2026-q4',
      cycleTitle: 'Evaluasi Kinerja Kuartal IV 2026',
      uid: 'usr-bagas-tech',
      employeeId: 'emp-bagas-tech',
      employeeName: 'Bagas Pratama',
      departmentId: 'dept-tech',
      managerUid: 'usr-admin-utama',
      kpiSummary: 'Kepemimpinan tim & reliabilitas infrastruktur',
      itemTitles: ['Uptime sistem produksi', 'Kecepatan review PR & pembinaan tim'],
      itemWeights: [50, 50],
      itemTargets: ['>= 99.9% uptime bulanan', '< 4 jam SLA review PR'],
      itemActuals: ['99.96% uptime tercapai', 'Rata-rata 2.5 jam'],
      itemScores: [0, 0],
      selfScore: 93,
      managerScore: 0,
      finalScore: 0,
      selfSummary: 'Seluruh rilis Q4 berjalan tanpa downtime dan 100% tim mencapai target.',
      managerFeedback: '',
      status: 'self_submitted',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const announcements: Announcement[] = [
    {
      id: 'ann-seed-1',
      title: 'Pembaruan Kebijakan Jam Kerja & Toleransi Presensi GPS',
      category: 'kebijakan',
      content:
        'Efektif bulan ini, seluruh karyawan WFO wajib melakukan clock-in GPS dalam radius kantor terdaftar dengan toleransi keterlambatan sesuai jadwal shift masing-masing.',
      targetRole: 'all',
      isPinned: true,
      publishedByName: 'Nadia Kusuma (HRD)',
      publishedByUid: 'usr-nadia-hr',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'ann-seed-2',
      title: 'Batas Akhir Pengisian Penilaian Diri KPI Kuartal IV',
      category: 'hr_info',
      content:
        'Seluruh karyawan dan supervisor dimohon menyelesaikan pengisian capaian aktual KPI paling lambat tanggal 20 bulan berjalan sebelum periode review atasan dimulai.',
      targetRole: 'all',
      isPinned: false,
      publishedByName: 'Fadel Pasha',
      publishedByUid: 'usr-admin-utama',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'ann-seed-3',
      title: 'Jadwal Townhall Perusahaan & Apresiasi Kinerja Tahunan',
      category: 'acara',
      content:
        'Townhall Q4 akan dilaksanakan secara hybrid dari Ruang Serbaguna Lt. 8 Kantor Pusat Sudirman pukul 14.00 WIB.',
      targetRole: 'all',
      isPinned: false,
      publishedByName: 'Nadia Kusuma (HRD)',
      publishedByUid: 'usr-nadia-hr',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'notif-seed-1',
      recipientUid: 'usr-sinta-eng',
      recipientEmployeeId: 'emp-sinta-eng',
      type: 'attendance_reminder',
      title: 'Pengingat Presensi Harian',
      message: 'Jangan lupa melakukan clock-in selfie dan GPS sesuai shift fleksibel Anda hari ini.',
      isRead: false,
      relatedModule: 'attendance',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'notif-seed-2',
      recipientUid: 'usr-ratna-fin',
      recipientEmployeeId: 'emp-ratna-fin',
      type: 'approval_update',
      title: 'Pengajuan Sakit Diteruskan ke HRD',
      message: 'Pengajuan Anda telah disetujui tahap 1 dan sedang ditinjau oleh HRD.',
      isRead: false,
      relatedModule: 'leaves',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'notif-seed-3',
      recipientUid: 'usr-admin-utama',
      recipientEmployeeId: 'emp-admin-utama',
      type: 'payroll_info',
      title: 'Rekap Payroll Oktober 2026 Lunas',
      message: 'Pembayaran gaji periode Oktober 2026 telah selesai ditransfer ke rekening terdaftar.',
      isRead: true,
      relatedModule: 'payroll',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-seed-1',
      actorUid: 'usr-admin-utama',
      actorEmail: 'fadelmhdpasha@gmail.com',
      actorRole: 'super_admin',
      action: 'SEED_DATABASE',
      targetType: 'system',
      targetId: 'karyanusa-hrm',
      summary: 'Inisialisasi 21 entitas relasional KaryaNusa HRM dan akun pekerja.',
      createdAt: nowIso,
    },
  ];

  const companySettings: CompanySettings = {
    id: 'company-default',
    companyName: 'PT KaryaNusa Teknologi',
    appName: 'KaryaNusa HRM',
    officeCity: 'Jakarta',
    defaultWorkHours: 8,
    lateDeductionPerIncident: 50000,
    overtimeRatePerHour: 75000,
    bpjsEmployeePercent: 2,
    pph21FlatPercent: 3.5,
    updatedByName: 'Fadel Pasha',
    updatedAt: nowIso,
  };

  return {
    users: withDefaultVersion(users),
    permissions,
    rolePermissions,
    passwordResetTokens: [],
    revokedSessionJtis: {},
    revokedUserUidsAfter: {},
    idempotencyKeys: {},
    departments: withDefaultVersion(departments),
    positions,
    employees: withDefaultVersion(employees),
    compensations,
    employmentContracts,
    officeLocations: withDefaultVersion(officeLocations),
    shifts: withDefaultVersion(shifts),
    attendanceLogs: withDefaultVersion(attendanceLogs),
    leaveTypes,
    leaveBalances,
    leaveRequests: withDefaultVersion(leaveRequests),
    payrollRuns: withDefaultVersion(payrollRuns),
    payslips,
    kpiCycles,
    kpiEvaluations: withDefaultVersion(kpiEvaluations),
    announcements: withDefaultVersion(announcements),
    notifications,
    auditLogs,
    companySettings: { ...companySettings, version: 1 },
  };
}

function withDefaultVersion<T extends { version?: number }>(items: T[]): T[] {
  return items.map((item) => ({
    ...item,
    version: typeof item.version === 'number' && item.version >= 1 ? item.version : 1,
  }));
}

function hydrateState(seed: HrmDatabaseState, parsed: Partial<HrmDatabaseState>): HrmDatabaseState {
  const defaultDemoPass = process.env.DEMO_DEFAULT_PASSWORD || 'KaryaNusa#2026';
  const rawUsers = Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : seed.users;
  const users: StoredUserAccount[] = rawUsers.map((u) => ({
    ...u,
    status: u.status || 'active',
    version: typeof u.version === 'number' && u.version >= 1 ? u.version : 1,
    passwordHash: u.passwordHash || hashPasswordScrypt(defaultDemoPass),
  }));

  const parsedMatrix = (parsed.rolePermissions || {}) as Partial<RolePermissionMatrix>;
  const rolePermissions: RolePermissionMatrix = {
    super_admin: Array.isArray(parsedMatrix.super_admin)
      ? (parsedMatrix.super_admin as PermissionCode[])
      : [...seed.rolePermissions.super_admin],
    hrd: Array.isArray(parsedMatrix.hrd)
      ? (parsedMatrix.hrd as PermissionCode[])
      : [...seed.rolePermissions.hrd],
    management: Array.isArray(parsedMatrix.management)
      ? (parsedMatrix.management as PermissionCode[])
      : [...seed.rolePermissions.management],
    supervisor: Array.isArray(parsedMatrix.supervisor)
      ? (parsedMatrix.supervisor as PermissionCode[])
      : [...seed.rolePermissions.supervisor],
    employee: Array.isArray(parsedMatrix.employee)
      ? (parsedMatrix.employee as PermissionCode[])
      : [...seed.rolePermissions.employee],
  };

  if (!rolePermissions.super_admin.includes('roles.manage')) {
    rolePermissions.super_admin = [...seed.rolePermissions.super_admin];
  }

  const nowMs = Date.now();
  const revokedSessionJtis: Record<string, number> = {};
  if (parsed.revokedSessionJtis && typeof parsed.revokedSessionJtis === 'object') {
    for (const [jti, exp] of Object.entries(parsed.revokedSessionJtis)) {
      if (typeof exp === 'number' && exp > nowMs) {
        revokedSessionJtis[jti] = exp;
      }
    }
  }

  const revokedUserUidsAfter: Record<string, number> = {};
  if (parsed.revokedUserUidsAfter && typeof parsed.revokedUserUidsAfter === 'object') {
    for (const [uid, ts] of Object.entries(parsed.revokedUserUidsAfter)) {
      if (typeof ts === 'number' && ts > 0) {
        revokedUserUidsAfter[uid] = ts;
      }
    }
  }

  const idempotencyKeys: Record<string, IdempotencyRecord> = {};
  if (parsed.idempotencyKeys && typeof parsed.idempotencyKeys === 'object') {
    for (const [k, rec] of Object.entries(parsed.idempotencyKeys)) {
      if (rec && typeof rec.expiresAt === 'number' && rec.expiresAt > nowMs) {
        idempotencyKeys[k] = rec;
      }
    }
  }

  const passwordResetTokens = Array.isArray(parsed.passwordResetTokens)
    ? parsed.passwordResetTokens.filter((t) => new Date(t.expiresAt).getTime() > nowMs)
    : [];

  const announcements = withDefaultVersion(
    (Array.isArray(parsed.announcements) ? parsed.announcements : seed.announcements).map((a) => ({
      ...a,
      title: a.title.replace(/Absensi/g, 'Presensi'),
    })),
  );

  const notifications = (Array.isArray(parsed.notifications) ? parsed.notifications : seed.notifications).map((n) => ({
    ...n,
    title: n.title.replace(/Absensi/g, 'Presensi'),
  }));

  return {
    ...seed,
    ...parsed,
    users,
    departments: withDefaultVersion(Array.isArray(parsed.departments) ? parsed.departments : seed.departments),
    employees: withDefaultVersion(Array.isArray(parsed.employees) ? parsed.employees : seed.employees),
    officeLocations: withDefaultVersion(Array.isArray(parsed.officeLocations) ? parsed.officeLocations : seed.officeLocations),
    shifts: withDefaultVersion(Array.isArray(parsed.shifts) ? parsed.shifts : seed.shifts),
    attendanceLogs: withDefaultVersion(Array.isArray(parsed.attendanceLogs) ? parsed.attendanceLogs : seed.attendanceLogs),
    leaveRequests: withDefaultVersion(Array.isArray(parsed.leaveRequests) ? parsed.leaveRequests : seed.leaveRequests),
    payrollRuns: withDefaultVersion(Array.isArray(parsed.payrollRuns) ? parsed.payrollRuns : seed.payrollRuns),
    kpiEvaluations: withDefaultVersion(Array.isArray(parsed.kpiEvaluations) ? parsed.kpiEvaluations : seed.kpiEvaluations),
    permissions: seed.permissions,
    rolePermissions,
    passwordResetTokens,
    revokedSessionJtis,
    revokedUserUidsAfter,
    idempotencyKeys,
    announcements,
    notifications,
    companySettings: {
      ...seed.companySettings,
      ...(parsed.companySettings || {}),
      version:
        typeof parsed.companySettings?.version === 'number' && parsed.companySettings.version >= 1
          ? parsed.companySettings.version
          : 1,
    },
  };
}

export function getStoreState(): HrmDatabaseState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(activeStorePath)) {
      const raw = fs.readFileSync(activeStorePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<HrmDatabaseState>;
      const seed = createInitialSeedState();
      cachedState = hydrateState(seed, parsed);
      return cachedState;
    }
  } catch (err) {
    console.error('Gagal membaca store HRM, membuat seed awal:', err);
  }
  cachedState = createInitialSeedState();
  saveStoreState(cachedState);
  return cachedState;
}

export function saveStoreState(next: HrmDatabaseState): void {
  cachedState = next;
  const dir = path.dirname(activeStorePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${activeStorePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpPath, activeStorePath);
}

/**
 * Serialized ACID transaction wrapper:
 * - Queues concurrent transactions sequentially to avoid race conditions
 * - Clones current state into an isolated draft
 * - Rolls back completely if callback throws (no memory or disk mutation)
 * - Commits atomically via temp file + rename on success
 */
export function runInTransaction<T>(
  fn: (draft: HrmDatabaseState) => Promise<T> | T,
): Promise<T> {
  const execute = async (): Promise<T> => {
    const current = getStoreState();
    const draft = structuredClone(current);
    const result = await fn(draft);
    // Prune expired idempotency records & jtis on commit
    const nowMs = Date.now();
    for (const [k, rec] of Object.entries(draft.idempotencyKeys)) {
      if (rec.expiresAt <= nowMs) delete draft.idempotencyKeys[k];
    }
    for (const [jti, exp] of Object.entries(draft.revokedSessionJtis)) {
      if (exp <= nowMs) delete draft.revokedSessionJtis[jti];
    }
    saveStoreState(draft);
    return result;
  };

  const nextTask = txQueue.then(execute, execute);
  txQueue = nextTask.catch(() => undefined);
  return nextTask;
}

export function appendAudit(
  state: HrmDatabaseState,
  params: {
    actorUid: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
  },
): void {
  state.auditLogs.unshift({
    id: createEntityId('aud'),
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: params.summary.slice(0, 295),
    createdAt: new Date().toISOString(),
  });
  if (state.auditLogs.length > 300) {
    state.auditLogs = state.auditLogs.slice(0, 300);
  }
}
