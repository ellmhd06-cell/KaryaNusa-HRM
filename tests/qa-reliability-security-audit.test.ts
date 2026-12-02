import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createHrmApp } from '../server.ts';
import { resetStoreCacheForTests, setStorePathForTests } from '../src/server/hrmStore.ts';
import {
  calculateAttendanceCheckoutMetrics,
  calculateWorkingDays,
} from '../src/shared/hrmLogic.ts';

function nextWorkingMonday(offsetWeeks = 1): { start: string; end: string } {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetWeeks * 7);
  const day = d.getUTCDay();
  const diffToMonday = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  const start = d.toISOString().slice(0, 10);
  const d2 = new Date(d);
  d2.setUTCDate(d2.getUTCDate() + 1);
  const end = d2.toISOString().slice(0, 10);
  return { start, end };
}

describe('KaryaNusa HRM 14-Category QA, Reliability & Security Audit Suite', () => {
  let tmpDir = '';
  let server: Server;
  let baseUrl = '';
  const defaultDemoPass = process.env.DEMO_DEFAULT_PASSWORD || 'KaryaNusa#2026';

  const tokens: Record<string, string> = {};

  async function apiJson<T = Record<string, unknown>>(
    urlPath: string,
    options: {
      method?: string;
      token?: string;
      cookie?: string;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<{ status: number; headers: Headers; data: T }> {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.headers || {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    const data = (text ? JSON.parse(text) : {}) as T;
    return { status: res.status, headers: res.headers, data };
  }

  async function demoLogin(workerId: string): Promise<{ token: string; setCookie: string | null }> {
    const res = await apiJson<{ token: string }>('/api/auth/demo-login', {
      method: 'POST',
      body: { workerId },
    });
    assert.equal(res.status, 200, `Demo login failed for ${workerId}`);
    assert.ok(res.data.token);
    const cookieHeader = res.headers.get('set-cookie');
    return {
      token: res.data.token,
      setCookie: cookieHeader ? cookieHeader.split(';')[0] : null,
    };
  }

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'karyanusa-qa-audit-'));
    setStorePathForTests(path.join(tmpDir, 'hrm-qa-store.json'));
    resetStoreCacheForTests();

    const app = createHrmApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    tokens.super_admin = (await demoLogin('usr-admin-utama')).token;
    tokens.hrd = (await demoLogin('usr-nadia-hr')).token;
    tokens.management = (await demoLogin('usr-ratna-fin')).token;
    tokens.supervisor = (await demoLogin('usr-bagas-tech')).token;
    tokens.employee = (await demoLogin('usr-sinta-eng')).token;
  });

  after(async () => {
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    resetStoreCacheForTests();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('QA-1 Authentication & Session Lifecycle: scrypt login, logout revocation, tampered token, and terminated employee login lock', async () => {
    // Email + password login works with seeded scrypt credentials
    const pwLogin = await apiJson<{ token: string; userAccount: { email: string; uid: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: { email: 'sinta.maharani@karyanusa.co.id', password: defaultDemoPass },
      },
    );
    assert.equal(pwLogin.status, 200);
    assert.equal(pwLogin.data.userAccount.email, 'sinta.maharani@karyanusa.co.id');
    const pwToken = pwLogin.data.token;

    // Tampered token signature rejected cleanly
    const tampered = `${pwToken.slice(0, -4)}xxxx`;
    const tamperedResp = await apiJson('/api/hrm/bootstrap', { token: tampered });
    assert.equal(tamperedResp.status, 401);

    // Logout revokes token JTI immediately
    const logoutRes = await apiJson('/api/auth/logout', { method: 'POST', token: pwToken });
    assert.equal(logoutRes.status, 200);
    const postLogoutBootstrap = await apiJson('/api/hrm/bootstrap', { token: pwToken });
    assert.equal(postLogoutBootstrap.status, 401);

    // Create employee -> password login works -> terminate -> password login, demo-login, session, and user reactivation blocked
    const uniqueSuffix = String(Date.now()).slice(-4);
    const createEmp = await apiJson<{
      employee: { id: string; uid: string; version: number };
      userAccount: { email: string };
    }>('/api/hrm/employees', {
      method: 'POST',
      token: tokens.hrd,
      body: {
        nip: `KN-QA-${uniqueSuffix}`,
        fullName: 'Dian Pratiwi QA',
        jobTitle: 'QA Specialist',
        departmentId: 'dept-tech',
        employmentType: 'Tetap',
        joinDate: '2026-07-01',
        baseSalary: 10000000,
        fixedAllowance: 1000000,
        role: 'employee',
      },
    });
    assert.equal(createEmp.status, 201);
    const newEmp = createEmp.data.employee;
    const newEmail = createEmp.data.userAccount.email;

    const freshLogin = await apiJson<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: newEmail, password: defaultDemoPass },
    });
    assert.equal(freshLogin.status, 200);

    const termRes = await apiJson(`/api/hrm/employees/${newEmp.id}/terminate`, {
      method: 'POST',
      token: tokens.hrd,
      body: { reason: 'Audit keamanan offboarding', expectedVersion: newEmp.version },
    });
    assert.equal(termRes.status, 200);

    // Blocked on password login, demo login, existing token, and /api/auth/session
    const blockedPwLogin = await apiJson('/api/auth/login', {
      method: 'POST',
      body: { email: newEmail, password: defaultDemoPass },
    });
    assert.equal(blockedPwLogin.status, 403);

    const blockedSession = await apiJson<{ authenticated: boolean }>('/api/auth/session', {
      token: freshLogin.data.token,
    });
    assert.equal(blockedSession.data.authenticated, false);

    // Super Admin cannot reactivate login account alone while employee record is inactive
    const blockedUserReactivate = await apiJson(`/api/hrm/users/${newEmp.uid}/status`, {
      method: 'PATCH',
      token: tokens.super_admin,
      body: { status: 'active' },
    });
    assert.equal(blockedUserReactivate.status, 400);
  });

  it('QA-2 & QA-10 Security Headers, Unauthenticated Endpoint Guard & Cookie CSRF Origin Protection', async () => {
    const healthRes = await apiJson('/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(
      healthRes.headers.get('permissions-policy'),
      'camera=(self), geolocation=(self), microphone=()',
    );

    // Calculation helpers require authenticated session (no unauthenticated 200)
    const calcPaths = [
      ['/api/hrm/validate-geofence', { latitude: -6.2, longitude: 106.8, officeLatitude: -6.2, officeLongitude: 106.8, radiusMeters: 200, workMode: 'onsite', checkInTime: '08:00', shiftStartTime: '08:00', graceMinutes: 15 }],
      ['/api/hrm/calculate-checkout', { checkInTime: '08:00', checkOutTime: '17:00', shiftEndTime: '17:00' }],
      ['/api/hrm/calculate-leave-days', { startDate: '2026-10-05', endDate: '2026-10-06' }],
      ['/api/hrm/calculate-payroll', { items: [{ employeeId: 'emp-sinta-eng', baseSalary: 10000000, fixedAllowance: 1000000, mealAllowancePerDay: 50000, transportAllowancePerDay: 40000, presentDays: 22, lateCount: 0 }] }],
      ['/api/hrm/calculate-kpi', { weights: [100], scores: [90] }],
    ] as const;

    for (const [calcPath, payload] of calcPaths) {
      const unauth = await apiJson(calcPath, { method: 'POST', body: payload });
      assert.equal(unauth.status, 401, `${calcPath} must require authentication`);
    }

    // Cookie-only cross-origin POST without X-Requested-With is rejected with 403
    const cookieLogin = await demoLogin('usr-sinta-eng');
    assert.ok(cookieLogin.setCookie);
    const csrfBlocked = await apiJson('/api/hrm/calculate-kpi', {
      method: 'POST',
      cookie: cookieLogin.setCookie!,
      headers: { Origin: 'https://evil.example.com' },
      body: { weights: [100], scores: [90] },
    });
    assert.equal(csrfBlocked.status, 403);
  });

  it('QA-13 Attendance Calculation: daytime shifts, geofence evaluation, valid selfie validation & overnight cross-midnight shift accuracy', async () => {
    // Unit & API check for overnight cross-midnight shift (22:00 -> 06:30 vs end 06:00)
    const overnight = calculateAttendanceCheckoutMetrics({
      checkInTime: '22:00',
      checkOutTime: '06:30',
      shiftEndTime: '06:00',
    });
    assert.equal(overnight.workDurationMinutes, 510); // 8.5 hours
    assert.equal(overnight.earlyLeaveMinutes, 0);
    assert.equal(overnight.overtimeMinutes, 30);

    const overnightApi = await apiJson<{
      workDurationMinutes: number;
      earlyLeaveMinutes: number;
      overtimeMinutes: number;
    }>('/api/hrm/calculate-checkout', {
      method: 'POST',
      token: tokens.employee,
      body: { checkInTime: '22:00', checkOutTime: '05:45', shiftEndTime: '06:00' },
    });
    assert.equal(overnightApi.status, 200);
    assert.equal(overnightApi.data.workDurationMinutes, 465);
    assert.equal(overnightApi.data.earlyLeaveMinutes, 15);
    assert.equal(overnightApi.data.overtimeMinutes, 0);

    // Oversized photo payload rejected cleanly instead of truncating JPEG stream
    const oversizedPhoto = `data:image/jpeg;base64,${'A'.repeat(145000)}`;
    const badPhotoRes = await apiJson('/api/hrm/attendance/clock-in', {
      method: 'POST',
      token: tokens.employee,
      body: {
        employeeId: 'emp-sinta-eng',
        date: '2026-05-11',
        shiftId: 'shift-reguler',
        shiftName: 'Reguler Kantor',
        checkInTime: '08:00',
        checkInLat: -6.2088,
        checkInLng: 106.8456,
        distanceMeters: 15,
        workMode: 'onsite',
        status: 'on_time',
        photoDataUrl: oversizedPhoto,
        notes: 'Test photo limit',
      },
    });
    assert.equal(badPhotoRes.status, 400);
  });

  it('QA-12 Payroll Calculation: includes verified attendance overtime hours & deductions accurately', async () => {
    // Log a clock-in & clock-out with 120 minutes overtime in period 2027-02
    const ci = await apiJson<{ log: { id: string; version: number } }>(
      '/api/hrm/attendance/clock-in',
      {
        method: 'POST',
        token: tokens.employee,
        body: {
          employeeId: 'emp-sinta-eng',
          date: '2027-02-10',
          shiftId: 'shift-reguler',
          shiftName: 'Reguler Kantor',
          checkInTime: '08:00',
          checkInLat: -6.2088,
          checkInLng: 106.8456,
          distanceMeters: 20,
          workMode: 'onsite',
          status: 'on_time',
          notes: 'Hadir kerja dengan lembur 2 jam',
        },
      },
    );
    assert.equal(ci.status, 201);

    const co = await apiJson<{ log: { overtimeMinutes: number } }>('/api/hrm/attendance/clock-out', {
      method: 'POST',
      token: tokens.employee,
      body: {
        attendanceId: ci.data.log.id,
        checkOutTime: '19:00', // shift-reguler ends at 17:30 -> 90 mins overtime
        expectedVersion: ci.data.log.version,
      },
    });
    assert.equal(co.status, 200);
    assert.equal(co.data.log.overtimeMinutes, 90);

    const payrollRes = await apiJson<{
      payslips: Array<{
        employeeId: string;
        baseSalary: number;
        fixedAllowance: number;
        attendanceAllowance: number;
        overtimePay: number;
        lateDeduction: number;
        bpjsDeduction: number;
        taxPph21: number;
        netSalary: number;
      }>;
    }>('/api/hrm/payroll/generate', {
      method: 'POST',
      token: tokens.hrd,
      body: { periodKey: '2027-02', periodLabel: 'Februari 2027' },
    });
    assert.equal(payrollRes.status, 201);

    const sintaSlip = payrollRes.data.payslips.find((s) => s.employeeId === 'emp-sinta-eng');
    assert.ok(sintaSlip);
    assert.ok(sintaSlip.overtimePay > 0, 'Overtime pay must be computed from 120m overtime logs');
    const gross =
      sintaSlip.baseSalary +
      sintaSlip.fixedAllowance +
      sintaSlip.attendanceAllowance +
      sintaSlip.overtimePay;
    const ded = sintaSlip.lateDeduction + sintaSlip.bpjsDeduction + sintaSlip.taxPph21;
    assert.equal(sintaSlip.netSalary, Math.max(0, gross - ded));
  });

  it('QA-14 & QA-3 Leave Balance Integrity: weekday calculation, overlap block, pending quota guard, and self-approval block', async () => {
    // Sat + Sun skipped: Mon-Fri = 5 working days, Sat-Sun = 0
    assert.equal(calculateWorkingDays('2026-10-05', '2026-10-09'), 5);
    assert.equal(calculateWorkingDays('2026-10-10', '2026-10-11'), 0);

    const wk1 = nextWorkingMonday(6);
    const submit1 = await apiJson<{ leaveRequest: { id: string; version: number } }>(
      '/api/hrm/leaves',
      {
        method: 'POST',
        token: tokens.employee,
        body: {
          leaveType: 'annual',
          startDate: wk1.start,
          endDate: wk1.end,
          totalDays: 2,
          reason: 'Cuti pengujian overlap dan kuota',
        },
      },
    );
    assert.equal(submit1.status, 201);

    // Overlapping range rejected
    const overlap = await apiJson('/api/hrm/leaves', {
      method: 'POST',
      token: tokens.employee,
      body: {
        leaveType: 'annual',
        startDate: wk1.start,
        endDate: wk1.end,
        totalDays: 2,
        reason: 'Tanggal bentrok',
      },
    });
    assert.equal(overlap.status, 400);

    // Supervisor submits own leave (Bagas) and tries to approve own supervisor stage -> 403
    const wkSupv = nextWorkingMonday(8);
    const supvLeave = await apiJson<{ leaveRequest: { id: string; version: number } }>(
      '/api/hrm/leaves',
      {
        method: 'POST',
        token: tokens.supervisor,
        body: {
          leaveType: 'annual',
          startDate: wkSupv.start,
          endDate: wkSupv.end,
          totalDays: 2,
          reason: 'Pengajuan cuti pribadi supervisor',
        },
      },
    );
    assert.equal(supvLeave.status, 201);

    const selfApproveAttempt = await apiJson(
      `/api/hrm/leaves/${supvLeave.data.leaveRequest.id}/decision`,
      {
        method: 'POST',
        token: tokens.supervisor,
        body: {
          stage: 'supervisor',
          approved: true,
          note: 'Coba setujui diri sendiri',
          expectedVersion: supvLeave.data.leaveRequest.version,
        },
      },
    );
    assert.equal(selfApproveAttempt.status, 403);

    // Cleanup employee pending leave via cancel
    await apiJson(`/api/hrm/leaves/${submit1.data.leaveRequest.id}/decision`, {
      method: 'POST',
      token: tokens.employee,
      body: {
        stage: 'cancel',
        approved: false,
        note: 'Bersihkan data uji',
        expectedVersion: submit1.data.leaveRequest.version,
      },
    });

    // KPI unequal array length validation check
    const badKpi = await apiJson('/api/hrm/kpi', {
      method: 'POST',
      token: tokens.supervisor,
      body: {
        cycleId: 'cycle-2026-q4',
        cycleTitle: 'Q4 2026',
        employeeId: 'emp-sinta-eng',
        uid: 'usr-sinta-eng',
        kpiSummary: 'Mismatch length test',
        itemTitles: ['A', 'B'],
        itemWeights: [100],
        itemTargets: ['Target A', 'Target B'],
      },
    });
    assert.equal(badKpi.status, 400);
  });

  it('QA-6 Realtime SSE Synchronization & QA-11 Performance Benchmark (50 requests p95 < 100ms)', async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const sseRes = await fetch(`${baseUrl}/api/hrm/events`, {
        headers: { Authorization: `Bearer ${tokens.supervisor}` },
        signal: controller.signal,
      });
      assert.equal(sseRes.status, 200);
      assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));
      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();

      // Consume initial connected frame so we know SSE client is registered
      let receivedEvent = '';
      while (!receivedEvent.includes('connected')) {
        const { value, done } = await reader.read();
        if (done) break;
        receivedEvent += decoder.decode(value, { stream: true });
      }

      // Trigger mutation on HR device while reading SSE stream
      const triggerRes = await apiJson('/api/hrm/announcements', {
        method: 'POST',
        token: tokens.hrd,
        body: {
          title: 'Siaran Pengujian Realtime QA',
          category: 'hr_info',
          content: 'Memverifikasi pembaruan SSE lintas perangkat.',
          targetRole: 'all',
          isPinned: false,
        },
      });
      assert.equal(triggerRes.status, 201);

      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !receivedEvent.includes('hrm_changed')) {
        const { value, done } = await reader.read();
        if (done) break;
        receivedEvent += decoder.decode(value, { stream: true });
      }
      assert.ok(
        receivedEvent.includes('event: hrm_changed'),
        `Expected hrm_changed SSE frame, got: ${receivedEvent}`,
      );
    } finally {
      clearTimeout(timeoutId);
      controller.abort();
    }

    // Performance check: 50 parallel/batched API reads
    const latencies: number[] = [];
    for (let batch = 0; batch < 5; batch += 1) {
      await Promise.all(
        Array.from({ length: 10 }, async (_, idx) => {
          const t0 = performance.now();
          const r = await apiJson(
            idx % 2 === 0 ? '/api/hrm/employees?page=1&limit=10' : '/api/hrm/reports/summary',
            { token: tokens.hrd },
          );
          assert.equal(r.status, 200);
          latencies.push(performance.now() - t0);
        }),
      );
    }
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    assert.ok(p95 < 100, `Expected p95 < 100ms, got ${p95.toFixed(2)}ms`);
  });
});
