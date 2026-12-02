import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  formatDateIndo,
  formatHoursMinutesLong,
  formatRupiah,
} from '../../shared/hrmLogic';
import {
  ATTENDANCE_STATUS_LABELS,
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  WORK_MODE_LABELS,
} from '../../shared/types';

type ReportTab = 'attendance' | 'leave' | 'employee' | 'lateness' | 'payroll';

export const ReportingModule: React.FC = () => {
  const { can } = useAuth();
  const {
    employees,
    departments,
    attendanceLogs,
    leaveRequests,
    payrollRuns,
    payslips,
    companySettings,
  } = useHrmData();

  const [activeReport, setActiveReport] = useState<ReportTab>('attendance');
  const [selectedDeptId, setSelectedDeptId] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [printPreviewMode, setPrintPreviewMode] = useState(false);

  const canViewPayrollReport = can('payroll.read_all') || can('payroll.manage');

  const deptById = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d) => map.set(d.id, d.name));
    return map;
  }, [departments]);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    attendanceLogs.forEach((l) => months.add(l.date.slice(0, 7)));
    leaveRequests.forEach((l) => months.add(l.startDate.slice(0, 7)));
    payslips.forEach((p) => months.add(p.periodKey));
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [attendanceLogs, leaveRequests, payslips]);

  const filteredEmployees = useMemo(
    () =>
      employees.filter(
        (e) => selectedDeptId === 'all' || e.departmentId === selectedDeptId,
      ),
    [employees, selectedDeptId],
  );

  const filteredAttendance = useMemo(
    () =>
      attendanceLogs.filter((l) => {
        const matchDept = selectedDeptId === 'all' || l.departmentId === selectedDeptId;
        const matchMonth = selectedMonth === 'all' || l.date.startsWith(selectedMonth);
        return matchDept && matchMonth;
      }),
    [attendanceLogs, selectedDeptId, selectedMonth],
  );

  const filteredLateness = useMemo(
    () => filteredAttendance.filter((l) => l.status === 'late' || l.status === 'outside_radius'),
    [filteredAttendance],
  );

  const filteredLeaves = useMemo(
    () =>
      leaveRequests.filter((l) => {
        const matchDept = selectedDeptId === 'all' || l.departmentId === selectedDeptId;
        const matchMonth = selectedMonth === 'all' || l.startDate.startsWith(selectedMonth);
        return matchDept && matchMonth;
      }),
    [leaveRequests, selectedDeptId, selectedMonth],
  );

  const filteredPayslips = useMemo(() => {
    const deptName = selectedDeptId === 'all' ? null : deptById.get(selectedDeptId);
    return payslips.filter((p) => {
      const matchDept = !deptName || p.departmentName === deptName;
      const matchMonth = selectedMonth === 'all' || p.periodKey === selectedMonth;
      return matchDept && matchMonth;
    });
  }, [payslips, selectedDeptId, selectedMonth, deptById]);

  const payrollTotalNet = useMemo(
    () => filteredPayslips.reduce((sum, p) => sum + p.netSalary, 0),
    [filteredPayslips],
  );

  const reportTitles: Record<ReportTab, string> = {
    attendance: 'Laporan Rekapitulasi Presensi',
    leave: 'Laporan Pengajuan & Saldo Cuti',
    employee: 'Laporan Induk Data Karyawan',
    lateness: 'Laporan Keterlambatan & Anomali Lokasi',
    payroll: 'Laporan Rekapitulasi Payroll',
  };

  const handleDownloadCsv = () => {
    const esc = (v: string | number | undefined | null) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    let headers: string[] = [];
    let rows: Array<Array<string | number | undefined | null>> = [];

    if (activeReport === 'attendance') {
      headers = [
        'Tanggal',
        'Nama Karyawan',
        'Shift',
        'Mode Kerja',
        'Masuk',
        'Pulang',
        'Durasi Kerja',
        'Selisih Waktu',
        'Catatan Presensi',
        'Status',
      ];
      rows = filteredAttendance.map((log) => [
        log.date,
        log.employeeName,
        log.shiftName,
        WORK_MODE_LABELS[log.workMode],
        log.checkInTime,
        log.checkOutTime || '-',
        log.workDurationMinutes !== undefined
          ? formatHoursMinutesLong(log.workDurationMinutes)
          : '-',
        (log.overtimeMinutes ?? 0) > 0
          ? `Pulang lebih lama: ${formatHoursMinutesLong(log.overtimeMinutes)}`
          : (log.earlyLeaveMinutes ?? 0) > 0
            ? `Pulang lebih awal: ${formatHoursMinutesLong(log.earlyLeaveMinutes)}`
            : '-',
        log.notes || '-',
        ATTENDANCE_STATUS_LABELS[log.status],
      ]);
    } else if (activeReport === 'leave') {
      headers = [
        'Karyawan',
        'Jenis Pengajuan',
        'Tanggal Mulai',
        'Tanggal Selesai',
        'Durasi (Hari)',
        'Persetujuan Supervisor',
        'Persetujuan HRD',
        'Status Akhir',
      ];
      rows = filteredLeaves.map((req) => [
        req.employeeName,
        LEAVE_TYPE_LABELS[req.leaveType],
        req.startDate,
        req.endDate,
        req.totalDays,
        req.supervisorDecisionBy || '-',
        req.hrdDecisionBy || '-',
        LEAVE_STATUS_LABELS[req.status],
      ]);
    } else if (activeReport === 'employee') {
      headers = [
        'NIP',
        'Nama Lengkap',
        'Departemen',
        'Jabatan',
        'Kontrak',
        'Bergabung',
        'Sisa Cuti (Hari)',
        'Status',
      ];
      rows = filteredEmployees.map((emp) => [
        emp.nip,
        emp.fullName,
        emp.departmentName,
        emp.jobTitle,
        emp.employmentType,
        emp.joinDate,
        Math.max(0, emp.leaveQuotaAnnual - emp.leaveUsedAnnual),
        emp.status === 'active' ? 'Aktif' : emp.status === 'on_leave' ? 'Cuti' : 'Nonaktif',
      ]);
    } else if (activeReport === 'lateness') {
      headers = [
        'Tanggal',
        'Karyawan',
        'Shift',
        'Jam Masuk',
        'Jarak GPS (m)',
        'Catatan Presensi',
        'Kategori',
      ];
      rows = filteredLateness.map((log) => [
        log.date,
        log.employeeName,
        log.shiftName,
        log.checkInTime,
        log.distanceMeters,
        log.notes || '-',
        ATTENDANCE_STATUS_LABELS[log.status],
      ]);
    } else if (activeReport === 'payroll' && canViewPayrollReport) {
      headers = [
        'Periode',
        'NIP',
        'Karyawan',
        'Departemen',
        'Gaji Pokok',
        'Tunjangan + Lembur',
        'Potongan',
        'Gaji Bersih',
      ];
      rows = filteredPayslips.map((p) => [
        p.periodLabel,
        p.nip,
        p.employeeName,
        p.departmentName,
        p.baseSalary,
        p.fixedAllowance + p.attendanceAllowance + p.overtimePay,
        p.lateDeduction + p.bpjsDeduction + p.taxPph21,
        p.netSalary,
      ]);
    }

    if (headers.length === 0) return;
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-${activeReport}-${selectedMonth === 'all' ? 'semua' : selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'attendance', label: 'Presensi' },
                { id: 'leave', label: 'Cuti' },
                { id: 'employee', label: 'Karyawan' },
                { id: 'lateness', label: 'Keterlambatan' },
                { id: 'payroll', label: 'Payroll' },
              ] as Array<{ id: ReportTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveReport(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeReport === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={activeReport === 'payroll' && !canViewPayrollReport}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-4 w-4 text-blue-700" />
              <span>Unduh CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintPreviewMode((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <span>{printPreviewMode ? 'Mode Normal' : 'Pratinjau Siap Export'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Cetak / Simpan PDF</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <select
            value={selectedDeptId}
            onChange={(e) => setSelectedDeptId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">Semua Departemen</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 font-mono"
          >
            <option value="all">Semua Periode</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                Periode {m}
              </option>
            ))}
          </select>

          <span className="text-xs text-slate-500">
            Pratinjau tabel terstruktur standar kolom Excel & PDF
          </span>
        </div>
      </div>

      <section
        className={`rounded-xl border border-slate-200 bg-white ${
          printPreviewMode ? 'p-8 shadow-sm' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
              {companySettings.appName} · {companySettings.companyName}
            </p>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">
              {reportTitles[activeReport]}
            </h2>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p>
              Departemen:{' '}
              <span className="font-semibold text-slate-800">
                {selectedDeptId === 'all' ? 'Semua' : deptById.get(selectedDeptId) || '-'}
              </span>
            </p>
            <p className="font-mono">
              Periode: {selectedMonth === 'all' ? 'Semua Data' : selectedMonth}
            </p>
          </div>
        </div>

        {activeReport === 'attendance' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-5 py-3">Tanggal</th>
                  <th className="px-4 py-3">Nama Karyawan</th>
                  <th className="px-4 py-3">Shift & Mode</th>
                  <th className="px-4 py-3">Masuk</th>
                  <th className="px-4 py-3">Pulang</th>
                  <th className="px-4 py-3 text-right">Jam Kerja</th>
                  <th className="px-4 py-3">Selisih Waktu</th>
                  <th className="px-4 py-3">Catatan Presensi</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAttendance.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono tabular-nums">{formatDateIndo(log.date)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{log.employeeName}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {log.shiftName} · {WORK_MODE_LABELS[log.workMode]}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">{log.checkInTime}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {log.checkOutTime || '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {log.workDurationMinutes !== undefined
                        ? formatHoursMinutesLong(log.workDurationMinutes)
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {(log.overtimeMinutes ?? 0) > 0 ? (
                        <span className="font-medium text-emerald-700">
                          Pulang lebih lama: {formatHoursMinutesLong(log.overtimeMinutes)}
                        </span>
                      ) : (log.earlyLeaveMinutes ?? 0) > 0 ? (
                        <span className="font-medium text-amber-700">
                          Pulang lebih awal: {formatHoursMinutesLong(log.earlyLeaveMinutes)}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-slate-600" title={log.notes || ''}>
                      {log.notes || '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      {ATTENDANCE_STATUS_LABELS[log.status]}
                    </td>
                  </tr>
                ))}
                {filteredAttendance.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                      Tidak ada data presensi pada filter yang dipilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === 'leave' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-5 py-3">Karyawan</th>
                  <th className="px-4 py-3">Jenis Pengajuan</th>
                  <th className="px-4 py-3">Rentang Tanggal</th>
                  <th className="px-4 py-3 text-right">Durasi</th>
                  <th className="px-4 py-3">Persetujuan Supervisor</th>
                  <th className="px-4 py-3">Persetujuan HRD</th>
                  <th className="px-4 py-3 text-right">Status Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeaves.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-medium text-slate-900">{req.employeeName}</td>
                    <td className="px-4 py-3">{LEAVE_TYPE_LABELS[req.leaveType]}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {formatDateIndo(req.startDate)} — {formatDateIndo(req.endDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {req.totalDays} hari
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {req.supervisorDecisionBy || '-'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{req.hrdDecisionBy || '-'}</td>
                    <td className="px-4 py-3 text-right font-medium">
                      {LEAVE_STATUS_LABELS[req.status]}
                    </td>
                  </tr>
                ))}
                {filteredLeaves.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      Tidak ada catatan pengajuan cuti pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === 'employee' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-5 py-3">NIP</th>
                  <th className="px-4 py-3">Nama Lengkap</th>
                  <th className="px-4 py-3">Departemen</th>
                  <th className="px-4 py-3">Jabatan</th>
                  <th className="px-4 py-3">Kontrak</th>
                  <th className="px-4 py-3">Bergabung</th>
                  <th className="px-4 py-3 text-right">Sisa Cuti</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-700">{emp.nip}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{emp.fullName}</td>
                    <td className="px-4 py-3">{emp.departmentName}</td>
                    <td className="px-4 py-3">{emp.jobTitle}</td>
                    <td className="px-4 py-3">{emp.employmentType}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {formatDateIndo(emp.joinDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {Math.max(0, emp.leaveQuotaAnnual - emp.leaveUsedAnnual)} hari
                    </td>
                    <td className="px-4 py-3 text-right font-medium">
                      {emp.status === 'active'
                        ? 'Aktif'
                        : emp.status === 'on_leave'
                          ? 'Cuti'
                          : 'Nonaktif'}
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-slate-500">
                      Tidak ada data karyawan pada departemen yang dipilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === 'lateness' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-5 py-3">Tanggal</th>
                  <th className="px-4 py-3">Karyawan</th>
                  <th className="px-4 py-3">Shift</th>
                  <th className="px-4 py-3">Jam Masuk</th>
                  <th className="px-4 py-3 text-right">Jarak GPS</th>
                  <th className="px-4 py-3">Catatan Presensi</th>
                  <th className="px-4 py-3 text-right">Kategori</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLateness.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono tabular-nums">{formatDateIndo(log.date)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{log.employeeName}</td>
                    <td className="px-4 py-3">{log.shiftName}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-amber-700 font-semibold">
                      {log.checkInTime}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {log.distanceMeters} m
                    </td>
                    <td className="px-4 py-3 text-slate-600">{log.notes || '-'}</td>
                    <td className="px-4 py-3 text-right font-medium text-amber-700">
                      {ATTENDANCE_STATUS_LABELS[log.status]}
                    </td>
                  </tr>
                ))}
                {filteredLateness.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                      Tidak ada catatan keterlambatan atau anomali lokasi pada periode ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === 'payroll' &&
          (!canViewPayrollReport ? (
            <div className="p-10 text-center">
              <ShieldAlert className="mx-auto h-8 w-8 text-amber-600" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                Akses Terbatas RBAC
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Laporan rekapitulasi payroll hanya dapat diakses oleh HRD, Manajemen Eksekutif, atau
                Super Admin.
              </p>
            </div>
          ) : (
            <div>
              <div className="grid grid-cols-1 gap-4 border-b border-slate-100 bg-slate-50/50 p-5 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">Total Periode Diproses</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {payrollRuns.length} batch
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Jumlah Slip Gaji</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {filteredPayslips.length} slip
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Total Take-Home Pay</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-blue-700">
                    {formatRupiah(payrollTotalNet)}
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                      <th className="px-5 py-3">Periode</th>
                      <th className="px-4 py-3">NIP</th>
                      <th className="px-4 py-3">Karyawan</th>
                      <th className="px-4 py-3">Departemen</th>
                      <th className="px-4 py-3 text-right">Gaji Pokok</th>
                      <th className="px-4 py-3 text-right">Tunjangan + Lembur</th>
                      <th className="px-4 py-3 text-right">Potongan</th>
                      <th className="px-4 py-3 text-right">Gaji Bersih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayslips.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3 font-medium text-slate-900">{p.periodLabel}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-600">{p.nip}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{p.employeeName}</td>
                        <td className="px-4 py-3 text-slate-600">{p.departmentName}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatRupiah(p.baseSalary)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                          {formatRupiah(p.fixedAllowance + p.attendanceAllowance + p.overtimePay)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700">
                          -{formatRupiah(p.lateDeduction + p.bpjsDeduction + p.taxPph21)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          {formatRupiah(p.netSalary)}
                        </td>
                      </tr>
                    ))}
                    {filteredPayslips.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-5 py-8 text-center text-slate-500">
                          Belum ada data slip gaji untuk filter yang dipilih.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
      </section>
    </div>
  );
};
