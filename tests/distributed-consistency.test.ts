import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createHrmApp } from '../server.ts';
import { resetStoreCacheForTests, setStorePathForTests } from '../src/server/hrmStore.ts';

function nextWorkingMonday(offsetWeeks = 1): { start: string; end: string } {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetWeeks * 7);
  // Shift to Monday (day 1)
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  const start = d.toISOString().slice(0, 10);
  const d2 = new Date(d);
  d2.setUTCDate(d2.getUTCDate() + 1); // Tuesday
  const end = d2.toISOString().slice(0, 10);
  return { start, end };
}

describe('KaryaNusa HRM Distributed Consistency & RBAC Integration Suite', () => {
  let tmpDir = '';
  let server: Server;
  let baseUrl = '';

  const tokens: Record<string, string> = {};

  async function apiJson<T = Record<string, unknown>>(
    urlPath: string,
    options: {
      method?: string;
      token?: string;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<{ status: number; headers: Headers; data: T }> {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.headers || {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    const data = (text ? JSON.parse(text) : {}) as T;
    return { status: res.status, headers: res.headers, data };
  }

  async function demoLogin(workerId: string): Promise<string> {
    const res = await apiJson<{ token: string }>('/api/auth/demo-login', {
      method: 'POST',
      body: { workerId },
    });
    assert.equal(res.status, 200, `Demo login failed for ${workerId}`);
    assert.ok(res.data.token);
    return res.data.token;
  }

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karyanusa-hrm-test-'));
    const storeFile = path.join(tmpDir, 'hrm-test-store.json');
    setStorePathForTests(storeFile);
    resetStoreCacheForTests();

    const app = createHrmApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Authenticate all 5 enterprise roles
    tokens.super_admin = await demoLogin('usr-admin-utama');
    tokens.hrd = await demoLogin('usr-nadia-hr');
    tokens.management = await demoLogin('usr-ratna-fin');
    tokens.supervisor = await demoLogin('usr-bagas-tech');
    tokens.employee = await demoLogin('usr-sinta-eng');
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    resetStoreCacheForTests();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Scenario 1: Optimistic concurrency rejects stale multi-device Employee edit with 409 VERSION_CONFLICT and returns latest snapshot', async () => {
    const detail = await apiJson<{ employee: { id: string; version: number; jobTitle: string } }>(
      '/api/hrm/employees/emp-sinta-eng',
      { token: tokens.hrd },
    );
    assert.equal(detail.status, 200);
    const initialVersion = detail.data.employee.version;

    // Device A (HR Admin) saves successfully -> version increments
    const patchA = await apiJson<{ employee: { version: number; jobTitle: string } }>(
      '/api/hrm/employees/emp-sinta-eng',
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: {
          jobTitle: 'Senior Backend Engineer',
          expectedVersion: initialVersion,
        },
      },
    );
    assert.equal(patchA.status, 200);
    assert.equal(patchA.data.employee.version, initialVersion + 1);
    assert.equal(patchA.data.employee.jobTitle, 'Senior Backend Engineer');

    // Device B (Super Admin) still holds stale initialVersion -> rejected 409
    const patchBStale = await apiJson<{
      code: string;
      currentVersion: number;
      latest: { version: number; jobTitle: string };
    }>('/api/hrm/employees/emp-sinta-eng', {
      method: 'PATCH',
      token: tokens.super_admin,
      body: {
        jobTitle: 'Staff Infrastructure Engineer',
        expectedVersion: initialVersion,
      },
    });
    assert.equal(patchBStale.status, 409);
    assert.equal(patchBStale.data.code, 'VERSION_CONFLICT');
    assert.equal(patchBStale.data.currentVersion, initialVersion + 1);
    assert.equal(patchBStale.data.latest.jobTitle, 'Senior Backend Engineer');

    // Device B reloads latest version and retries -> succeeds
    const patchBRetry = await apiJson<{ employee: { version: number; jobTitle: string } }>(
      '/api/hrm/employees/emp-sinta-eng',
      {
        method: 'PATCH',
        token: tokens.super_admin,
        body: {
          jobTitle: 'Staff Infrastructure Engineer',
          expectedVersion: patchBStale.data.currentVersion,
        },
      },
    );
    assert.equal(patchBRetry.status, 200);
    assert.equal(patchBRetry.data.employee.version, initialVersion + 2);
  });

  it('Scenario 2: Concurrent Leave Approval race deducts annual leave quota strictly once and rejects duplicate decision with 409', async () => {
    const empBeforeRes = await apiJson<{ employee: { leaveUsedAnnual: number } }>(
      '/api/hrm/employees/emp-sinta-eng',
      { token: tokens.hrd },
    );
    const usedBefore = empBeforeRes.data.employee.leaveUsedAnnual;

    const { start, end } = nextWorkingMonday(3);
    const submitRes = await apiJson<{ leaveRequest: { id: string; version: number; totalDays: number } }>(
      '/api/hrm/leaves',
      {
        method: 'POST',
        token: tokens.employee,
        body: {
          leaveType: 'annual',
          startDate: start,
          endDate: end,
          totalDays: 2,
          reason: 'Cuti keluarga terencana untuk pengujian konkurensi',
        },
      },
    );
    assert.equal(submitRes.status, 201);
    const leaveId = submitRes.data.leaveRequest.id;
    const days = submitRes.data.leaveRequest.totalDays;

    // Supervisor approves stage 1
    const supvRes = await apiJson<{ leaveRequest: { version: number; status: string } }>(
      `/api/hrm/leaves/${leaveId}/decision`,
      {
        method: 'POST',
        token: tokens.supervisor,
        body: {
          stage: 'supervisor',
          approved: true,
          note: 'Disetujui atasan langsung',
          expectedVersion: submitRes.data.leaveRequest.version,
        },
      },
    );
    assert.equal(supvRes.status, 200);
    assert.equal(supvRes.data.leaveRequest.status, 'pending_hrd');
    const pendingHrdVersion = supvRes.data.leaveRequest.version;

    // Concurrent HRD + Super Admin final approvals with same expectedVersion
    const [resHrd, resAdmin] = await Promise.all([
      apiJson(`/api/hrm/leaves/${leaveId}/decision`, {
        method: 'POST',
        token: tokens.hrd,
        body: {
          stage: 'hrd',
          approved: true,
          note: 'Persetujuan HRD',
          expectedVersion: pendingHrdVersion,
        },
      }),
      apiJson(`/api/hrm/leaves/${leaveId}/decision`, {
        method: 'POST',
        token: tokens.super_admin,
        body: {
          stage: 'hrd',
          approved: true,
          note: 'Persetujuan Super Admin paralel',
          expectedVersion: pendingHrdVersion,
        },
      }),
    ]);

    const statuses = [resHrd.status, resAdmin.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const empAfterRes = await apiJson<{ employee: { leaveUsedAnnual: number } }>(
      '/api/hrm/employees/emp-sinta-eng',
      { token: tokens.hrd },
    );
    assert.equal(empAfterRes.data.employee.leaveUsedAnnual, usedBefore + days);
  });

  it('Scenario 3: Idempotency-Key deduplicates offline retries without duplicate records and rejects payload mismatch with 409 IDEMPOTENCY_CONFLICT', async () => {
    const idemKey = `idem-test-dept-${Date.now()}`;
    const payload = {
      name: 'Divisi Keamanan Informasi',
      code: `SEC${String(Date.now()).slice(-3)}`,
      divisionName: 'Divisi Teknologi & Keamanan',
      description: 'Pengelolaan keamanan siber perusahaan',
    };

    const first = await apiJson<{ department: { id: string; code: string } }>(
      '/api/hrm/departments',
      {
        method: 'POST',
        token: tokens.hrd,
        headers: { 'Idempotency-Key': idemKey },
        body: payload,
      },
    );
    assert.equal(first.status, 201);
    assert.equal(first.headers.get('x-idempotent-replay'), null);

    // Exact replay from offline sync queue -> 201 + X-Idempotent-Replay: true, same department ID
    const replay = await apiJson<{ department: { id: string; code: string } }>(
      '/api/hrm/departments',
      {
        method: 'POST',
        token: tokens.hrd,
        headers: { 'Idempotency-Key': idemKey },
        body: payload,
      },
    );
    assert.equal(replay.status, 201);
    assert.equal(replay.headers.get('x-idempotent-replay'), 'true');
    assert.equal(replay.data.department.id, first.data.department.id);

    // Reusing the same Idempotency-Key with different payload -> 409 IDEMPOTENCY_CONFLICT
    const mismatch = await apiJson<{ code: string }>('/api/hrm/departments', {
      method: 'POST',
      token: tokens.hrd,
      headers: { 'Idempotency-Key': idemKey },
      body: { ...payload, name: 'Divisi Lain Berbeda' },
    });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.data.code, 'IDEMPOTENCY_CONFLICT');
  });

  it('Scenario 4: Employee creation provisions instant demo login, and termination revokes active sessions, removes demo worker, preserves historical payslips, and excludes from new payroll', async () => {
    const uniqueNip = `KN-2026-${String(Date.now()).slice(-4)}`;
    const createRes = await apiJson<{
      employee: { id: string; uid: string; version: number; fullName: string };
      demoAccountCreated: boolean;
    }>('/api/hrm/employees', {
      method: 'POST',
      token: tokens.hrd,
      body: {
        nip: uniqueNip,
        fullName: 'Raka Mahendra',
        jobTitle: 'Product QA Engineer',
        departmentId: 'dept-ops',
        employmentType: 'Tetap',
        joinDate: '2026-06-01',
        baseSalary: 11000000,
        fixedAllowance: 1500000,
        role: 'employee',
      },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.data.demoAccountCreated, true);
    const newEmp = createRes.data.employee;

    // Verify new employee appears in public demo workers & can instantly 1-click login
    const demoListBefore = await apiJson<{ workers: Array<{ uid: string }> }>(
      '/api/public/demo-workers',
    );
    assert.ok(demoListBefore.data.workers.some((w) => w.uid === newEmp.uid));

    const newEmpToken = await demoLogin(newEmp.uid);

    // Generate historical payroll for period 2026-08 while employee is active
    const payrollAug = await apiJson<{ payslips: Array<{ employeeId: string }> }>(
      '/api/hrm/payroll/generate',
      {
        method: 'POST',
        token: tokens.hrd,
        body: { periodKey: '2026-08', periodLabel: 'Agustus 2026' },
      },
    );
    assert.equal(payrollAug.status, 201);
    assert.ok(payrollAug.data.payslips.some((s) => s.employeeId === newEmp.id));

    // Terminate employee (soft-delete + real-time demo account deactivation)
    const termRes = await apiJson<{
      employee: { status: string; deletedAt: string | null; terminationReason: string };
      demoAccountDeactivated: boolean;
      sessionRevoked: boolean;
    }>(`/api/hrm/employees/${newEmp.id}/terminate`, {
      method: 'POST',
      token: tokens.hrd,
      body: {
        reason: 'Kontrak proyek uji coba selesai',
        expectedVersion: newEmp.version,
      },
    });
    assert.equal(termRes.status, 200);
    assert.equal(termRes.data.employee.status, 'inactive');
    assert.ok(termRes.data.employee.deletedAt);
    assert.equal(termRes.data.demoAccountDeactivated, true);
    assert.equal(termRes.data.sessionRevoked, true);

    // Verify removed from public demo-workers & active token immediately rejected with 401
    const demoListAfter = await apiJson<{ workers: Array<{ uid: string }> }>(
      '/api/public/demo-workers',
    );
    assert.equal(demoListAfter.data.workers.some((w) => w.uid === newEmp.uid), false);

    const revokedBootstrap = await apiJson('/api/hrm/bootstrap', { token: newEmpToken });
    assert.equal(revokedBootstrap.status, 401);

    // Demo login also blocked for terminated worker
    const blockedDemoLogin = await apiJson('/api/auth/demo-login', {
      method: 'POST',
      body: { workerId: newEmp.uid },
    });
    assert.equal(blockedDemoLogin.status, 403);

    // Historical payslips (2026-08) remain preserved for HR/Management audit
    const historicalSlips = await apiJson<{ data: Array<{ employeeId: string; periodKey: string }> }>(
      `/api/hrm/payroll/payslips?employeeId=${newEmp.id}`,
      { token: tokens.hrd },
    );
    assert.equal(historicalSlips.status, 200);
    assert.ok(
      historicalSlips.data.data.some(
        (s) => s.employeeId === newEmp.id && s.periodKey === '2026-08',
      ),
    );

    // New payroll run (2026-09) automatically excludes terminated employee
    const payrollSep = await apiJson<{ payslips: Array<{ employeeId: string }> }>(
      '/api/hrm/payroll/generate',
      {
        method: 'POST',
        token: tokens.hrd,
        body: { periodKey: '2026-09', periodLabel: 'September 2026' },
      },
    );
    assert.equal(payrollSep.status, 201);
    assert.equal(payrollSep.data.payslips.some((s) => s.employeeId === newEmp.id), false);
  });

  it('Scenario 5: Server-side RBAC blocks privilege escalation across all 5 roles (403 Forbidden)', async () => {
    // Employee & Supervisor cannot terminate employees, generate payroll, read audit logs, or edit company settings
    for (const lowPrivRole of ['employee', 'supervisor'] as const) {
      const tok = tokens[lowPrivRole];

      const termAttempt = await apiJson('/api/hrm/employees/emp-sinta-eng/terminate', {
        method: 'POST',
        token: tok,
        body: { reason: 'Percobaan eskalasi tidak sah' },
      });
      assert.equal(termAttempt.status, 403, `${lowPrivRole} should not terminate employees`);

      const payrollAttempt = await apiJson('/api/hrm/payroll/generate', {
        method: 'POST',
        token: tok,
        body: { periodKey: '2026-10', periodLabel: 'Oktober 2026' },
      });
      assert.equal(payrollAttempt.status, 403, `${lowPrivRole} should not generate payroll`);

      const auditAttempt = await apiJson('/api/hrm/audit-logs', { token: tok });
      assert.equal(auditAttempt.status, 403, `${lowPrivRole} should not read audit logs`);

      const settingsAttempt = await apiJson('/api/hrm/company-settings', {
        method: 'PATCH',
        token: tok,
        body: {
          companyName: 'Perusahaan Bajakan',
          appName: 'X',
          officeCity: 'X',
          defaultWorkHours: 8,
          lateDeductionPerIncident: 0,
          overtimeRatePerHour: 0,
          bpjsEmployeePercent: 1,
          pph21FlatPercent: 1,
        },
      });
      assert.equal(settingsAttempt.status, 403, `${lowPrivRole} should not edit company settings`);
    }

    // Employee cannot edit another colleague's profile
    const editOtherEmp = await apiJson('/api/hrm/employees/emp-bagas-tech', {
      method: 'PATCH',
      token: tokens.employee,
      body: { jobTitle: 'Direktur' },
    });
    assert.equal(editOtherEmp.status, 403);

    // Management (read-only executive) cannot mutate employees or approve HRD leave
    const mgmtCreateEmp = await apiJson('/api/hrm/employees', {
      method: 'POST',
      token: tokens.management,
      body: {
        nip: 'KN-9999',
        fullName: 'Bypass Management',
        jobTitle: 'Analis',
        departmentId: 'dept-ops',
        employmentType: 'Tetap',
        joinDate: '2026-07-01',
        baseSalary: 9000000,
        fixedAllowance: 500000,
      },
    });
    assert.equal(mgmtCreateEmp.status, 403);

    // HR Admin cannot alter RBAC matrix or company-wide settings (Super Admin exclusive)
    const hrSettingsAttempt = await apiJson('/api/hrm/company-settings', {
      method: 'PATCH',
      token: tokens.hrd,
      body: {
        companyName: 'PT KaryaNusa Teknologi',
        appName: 'KaryaNusa HRM',
        officeCity: 'Jakarta',
        defaultWorkHours: 8,
        lateDeductionPerIncident: 50000,
        overtimeRatePerHour: 75000,
        bpjsEmployeePercent: 2,
        pph21FlatPercent: 3.5,
      },
    });
    assert.equal(hrSettingsAttempt.status, 403);

    // Super Admin succeeds on company-settings update
    const currentSettings = await apiJson<{ companySettings: { version: number; companyName: string } }>(
      '/api/hrm/company-settings',
      { token: tokens.super_admin },
    );
    const adminSettingsUpdate = await apiJson<{ companySettings: { officeCity: string } }>(
      '/api/hrm/company-settings',
      {
        method: 'PATCH',
        token: tokens.super_admin,
        body: {
          companyName: currentSettings.data.companySettings.companyName,
          appName: 'KaryaNusa HRM',
          officeCity: 'Jakarta Selatan',
          defaultWorkHours: 8,
          lateDeductionPerIncident: 50000,
          overtimeRatePerHour: 75000,
          bpjsEmployeePercent: 2,
          pph21FlatPercent: 3.5,
          expectedVersion: currentSettings.data.companySettings.version,
        },
      },
    );
    assert.equal(adminSettingsUpdate.status, 200);
    assert.equal(adminSettingsUpdate.data.companySettings.officeCity, 'Jakarta Selatan');
  });

  it('Scenario 6: Pagination, filtering, sorting, and offline clock-in/out queue replay preserve exact consistency', async () => {
    // Filter inactive employees (terminated in Scenario 4) with pagination & sorting
    const inactivePage = await apiJson<{
      data: Array<{ status: string; fullName: string }>;
      meta: { page: number; limit: number; total: number };
    }>('/api/hrm/employees?status=inactive&page=1&limit=5&sortBy=fullName&sortDir=asc', {
      token: tokens.hrd,
    });
    assert.equal(inactivePage.status, 200);
    assert.ok(inactivePage.data.data.length >= 1);
    assert.ok(inactivePage.data.data.every((e) => e.status === 'inactive'));
    assert.equal(inactivePage.data.meta.page, 1);
    assert.equal(inactivePage.data.meta.limit, 5);

    // Simulate offline PWA queued clock-in + retry replay with same Idempotency-Key
    const testDate = '2026-11-18';
    const clockInIdem = `idem-clockin-${Date.now()}`;
    const clockInPayload = {
      employeeId: 'emp-sinta-eng',
      date: testDate,
      shiftId: 'shift-reguler',
      shiftName: 'Reguler Kantor',
      checkInTime: '08:05',
      checkInLat: -6.2088,
      checkInLng: 106.8456,
      distanceMeters: 25,
      workMode: 'onsite',
      status: 'on_time',
      notes: 'Presensi offline tersinkron otomatis saat online',
    };

    const firstClockIn = await apiJson<{ log: { id: string; version: number } }>(
      '/api/hrm/attendance/clock-in',
      {
        method: 'POST',
        token: tokens.employee,
        headers: { 'Idempotency-Key': clockInIdem },
        body: clockInPayload,
      },
    );
    assert.equal(firstClockIn.status, 201);

    const replayClockIn = await apiJson<{ log: { id: string } }>(
      '/api/hrm/attendance/clock-in',
      {
        method: 'POST',
        token: tokens.employee,
        headers: { 'Idempotency-Key': clockInIdem },
        body: clockInPayload,
      },
    );
    assert.equal(replayClockIn.status, 201);
    assert.equal(replayClockIn.headers.get('x-idempotent-replay'), 'true');
    assert.equal(replayClockIn.data.log.id, firstClockIn.data.log.id);

    // Verify attendance filter by date + formatted attendance report
    const reportRes = await apiJson<{
      data: Array<{ id: string; workDurationLabel: string }>;
    }>(`/api/hrm/reports/attendance?startDate=${testDate}&endDate=${testDate}`, {
      token: tokens.supervisor,
    });
    assert.equal(reportRes.status, 200);
    assert.ok(reportRes.data.data.some((r) => r.id === firstClockIn.data.log.id));
  });

  it('Scenario 7: DB-only demo-login rejects unknown IDs with 404 and Organization CRUD enforces optimistic locks & reference guards', async () => {
    // 1. Unknown worker ID is rejected cleanly without static fallback
    const missingDemo = await apiJson('/api/auth/demo-login', {
      method: 'POST',
      body: { workerId: 'usr-tidak-ada-di-db' },
    });
    assert.equal(missingDemo.status, 404);

    // 2. Department create -> patch -> stale version 409 -> delete
    const deptCreate = await apiJson<{ department: { id: string; version: number; name: string } }>(
      '/api/hrm/departments',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          name: 'Divisi Riset Produk',
          code: `RND${String(Date.now()).slice(-3)}`,
          divisionName: 'Divisi Inovasi',
          description: 'Pengembangan fitur HRM generasi berikutnya',
        },
      },
    );
    assert.equal(deptCreate.status, 201);
    const deptId = deptCreate.data.department.id;

    const deptPatch = await apiJson<{ department: { version: number; name: string } }>(
      `/api/hrm/departments/${deptId}`,
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: {
          name: 'Divisi Riset & Analitik',
          expectedVersion: deptCreate.data.department.version,
        },
      },
    );
    assert.equal(deptPatch.status, 200);
    assert.equal(deptPatch.data.department.name, 'Divisi Riset & Analitik');

    const deptStalePatch = await apiJson<{ code: string }>(`/api/hrm/departments/${deptId}`, {
      method: 'PATCH',
      token: tokens.super_admin,
      body: { name: 'Stale Dept', expectedVersion: deptCreate.data.department.version },
    });
    assert.equal(deptStalePatch.status, 409);
    assert.equal(deptStalePatch.data.code, 'VERSION_CONFLICT');

    // Position inside department -> blocks department delete until position is deleted
    const posCreate = await apiJson<{ position: { id: string; version?: number } }>(
      '/api/hrm/positions',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          code: `POS${String(Date.now()).slice(-3)}`,
          title: 'Product Researcher',
          departmentId: deptId,
          gradeLevel: 'S2',
          baseSalaryMin: 9000000,
          baseSalaryMax: 13000000,
          isLeadership: false,
        },
      },
    );
    assert.equal(posCreate.status, 201);
    const posId = posCreate.data.position.id;

    const blockedDeptDelete = await apiJson(`/api/hrm/departments/${deptId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(blockedDeptDelete.status, 400);

    const posPatch = await apiJson<{ position: { title: string } }>(`/api/hrm/positions/${posId}`, {
      method: 'PATCH',
      token: tokens.hrd,
      body: { title: 'Lead Product Researcher' },
    });
    assert.equal(posPatch.status, 200);
    assert.equal(posPatch.data.position.title, 'Lead Product Researcher');

    const posDelete = await apiJson(`/api/hrm/positions/${posId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(posDelete.status, 200);

    const deptDelete = await apiJson(`/api/hrm/departments/${deptId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(deptDelete.status, 200);

    // 3. Location & Shift CRUD
    const locCreate = await apiJson<{ location: { id: string; version: number } }>(
      '/api/hrm/locations',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          name: 'Kantor Cabang Bandung',
          address: 'Jl. Asia Afrika No. 10, Bandung',
          latitude: -6.9218,
          longitude: 107.6071,
          radiusMeters: 200,
          isActive: true,
        },
      },
    );
    assert.equal(locCreate.status, 201);
    const locId = locCreate.data.location.id;

    const locPatch = await apiJson<{ location: { isActive: boolean } }>(
      `/api/hrm/locations/${locId}`,
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: { isActive: false, expectedVersion: locCreate.data.location.version },
      },
    );
    assert.equal(locPatch.status, 200);
    assert.equal(locPatch.data.location.isActive, false);

    const locDelete = await apiJson(`/api/hrm/locations/${locId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(locDelete.status, 200);

    const shiftCreate = await apiJson<{ shift: { id: string; version: number } }>(
      '/api/hrm/shifts',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          name: 'Shift Siang Uji',
          code: `SHF${String(Date.now()).slice(-3)}`,
          startTime: '13:00',
          endTime: '21:00',
          graceMinutes: 10,
          workDaysLabel: 'Senin - Jumat',
        },
      },
    );
    assert.equal(shiftCreate.status, 201);
    const shiftId = shiftCreate.data.shift.id;

    const shiftPatch = await apiJson<{ shift: { graceMinutes: number } }>(
      `/api/hrm/shifts/${shiftId}`,
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: { graceMinutes: 20, expectedVersion: shiftCreate.data.shift.version },
      },
    );
    assert.equal(shiftPatch.status, 200);
    assert.equal(shiftPatch.data.shift.graceMinutes, 20);

    const shiftDelete = await apiJson(`/api/hrm/shifts/${shiftId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(shiftDelete.status, 200);
  });

  it('Scenario 8: Payroll delete guards paid runs, KPI cycle/card CRUD, announcement update, and PATCH read-all notifications', async () => {
    // 1. Create non-paid payroll run -> delete succeeds; paid run -> delete rejected 400
    const genTemp = await apiJson<{ payrollRun: { id: string; version: number } }>(
      '/api/hrm/payroll/generate',
      {
        method: 'POST',
        token: tokens.hrd,
        body: { periodKey: '2026-11', periodLabel: 'November 2026' },
      },
    );
    assert.equal(genTemp.status, 201);
    const novRunId = genTemp.data.payrollRun.id;

    const deleteDraftPayroll = await apiJson(`/api/hrm/payroll/${novRunId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(deleteDraftPayroll.status, 200);

    const genPaid = await apiJson<{ payrollRun: { id: string; version: number } }>(
      '/api/hrm/payroll/generate',
      {
        method: 'POST',
        token: tokens.hrd,
        body: { periodKey: '2026-12', periodLabel: 'Desember 2026' },
      },
    );
    assert.equal(genPaid.status, 201);
    const decRunId = genPaid.data.payrollRun.id;

    const markPaid = await apiJson(`/api/hrm/payroll/${decRunId}/mark-paid`, {
      method: 'POST',
      token: tokens.hrd,
      body: { expectedVersion: genPaid.data.payrollRun.version },
    });
    assert.equal(markPaid.status, 200);

    const blockedPaidDelete = await apiJson(`/api/hrm/payroll/${decRunId}`, {
      method: 'DELETE',
      token: tokens.hrd,
    });
    assert.equal(blockedPaidDelete.status, 400);

    // 2. KPI Cycle create/patch + KPI card delete
    const cycleRes = await apiJson<{ kpiCycle: { id: string; version: number; status: string } }>(
      '/api/hrm/kpi/cycles',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          title: 'Evaluasi KPI Q1 2027',
          periodLabel: 'Jan - Mar 2027',
          startDate: '2027-01-01',
          endDate: '2027-03-31',
          status: 'active',
        },
      },
    );
    assert.equal(cycleRes.status, 201);
    const cycleId = cycleRes.data.kpiCycle.id;

    const cyclePatch = await apiJson<{ kpiCycle: { status: string } }>(
      `/api/hrm/kpi/cycles/${cycleId}`,
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: { status: 'closed', expectedVersion: cycleRes.data.kpiCycle.version },
      },
    );
    assert.equal(cyclePatch.status, 200);
    assert.equal(cyclePatch.data.kpiCycle.status, 'closed');

    const kpiCreate = await apiJson<{ kpiEvaluation: { id: string } }>('/api/hrm/kpi', {
      method: 'POST',
      token: tokens.supervisor,
      body: {
        cycleId,
        cycleTitle: 'Evaluasi KPI Q1 2027',
        employeeId: 'emp-sinta-eng',
        uid: 'usr-sinta-eng',
        kpiSummary: 'Target uptime API 99.9%',
        itemTitles: ['API Reliability'],
        itemWeights: [100],
        itemTargets: ['99.9% uptime'],
      },
    });
    assert.equal(kpiCreate.status, 201);

    const kpiDelete = await apiJson(`/api/hrm/kpi/${kpiCreate.data.kpiEvaluation.id}`, {
      method: 'DELETE',
      token: tokens.supervisor,
    });
    assert.equal(kpiDelete.status, 200);

    // 3. Announcement create + PATCH edit/pin + PATCH notifications read-all
    const annCreate = await apiJson<{ announcement: { id: string; version: number; isPinned: boolean } }>(
      '/api/hrm/announcements',
      {
        method: 'POST',
        token: tokens.hrd,
        body: {
          title: 'Pembaruan Kebijakan Presensi',
          category: 'kebijakan',
          content: 'Seluruh karyawan wajib melakukan presensi selfie langsung melalui aplikasi.',
          targetRole: 'all',
          isPinned: false,
        },
      },
    );
    assert.equal(annCreate.status, 201);

    const annPatch = await apiJson<{ announcement: { isPinned: boolean; title: string } }>(
      `/api/hrm/announcements/${annCreate.data.announcement.id}`,
      {
        method: 'PATCH',
        token: tokens.hrd,
        body: {
          isPinned: true,
          title: 'Pembaruan Wajib Presensi Selfie',
          expectedVersion: annCreate.data.announcement.version,
        },
      },
    );
    assert.equal(annPatch.status, 200);
    assert.equal(annPatch.data.announcement.isPinned, true);

    const readAllPatch = await apiJson<{ marked: number }>('/api/hrm/notifications/read-all', {
      method: 'PATCH',
      token: tokens.employee,
    });
    assert.equal(readAllPatch.status, 200);
    assert.ok(readAllPatch.data.marked >= 1);
  });
});

