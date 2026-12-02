import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock,
  Megaphone,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import { formatDateIndo, formatRupiah, getTodayDateKey } from '../../shared/hrmLogic';
import { ATTENDANCE_STATUS_LABELS, LEAVE_STATUS_LABELS, LEAVE_TYPE_LABELS } from '../../shared/types';
import { EmptyState } from '../common/StateFeedback';
import { AnalyticsCharts } from './AnalyticsCharts';

export type BackofficeTab =
  | 'overview'
  | 'directory'
  | 'attendance'
  | 'leaves'
  | 'payroll'
  | 'kpi'
  | 'announcements'
  | 'reports'
  | 'settings';

interface BackofficeOverviewProps {
  onNavigate: (tab: BackofficeTab) => void;
}

export const BackofficeOverview: React.FC<BackofficeOverviewProps> = ({ onNavigate }) => {
  const { can } = useAuth();
  const {
    employees,
    attendanceLogs,
    leaveRequests,
    payrollRuns,
    kpiEvaluations,
    departments,
    announcements,
  } = useHrmData();

  const [photoPreview, setPhotoPreview] = useState<{ name: string; url: string } | null>(null);
  const pinnedAnnouncement = announcements.find((a) => a.isPinned) || announcements[0] || null;
  const today = getTodayDateKey();

  const metrics = useMemo(() => {
    const activeEmployees = employees.filter((e) => e.status === 'active').length;
    const todayLogs = attendanceLogs.filter((a) => a.date === today);
    const pendingLeaves = leaveRequests.filter(
      (l) => l.status === 'pending_supervisor' || l.status === 'pending_hrd',
    );
    const latestRun = [...payrollRuns].sort((a, b) =>
      b.periodKey.localeCompare(a.periodKey),
    )[0];
    const reviewedKpis = kpiEvaluations.filter((k) => k.status === 'reviewed');
    const avgKpi =
      reviewedKpis.length > 0
        ? Math.round(
            (reviewedKpis.reduce((sum, k) => sum + k.finalScore, 0) / reviewedKpis.length) * 10,
          ) / 10
        : 0;

    return {
      activeEmployees,
      todayPresent: todayLogs.length,
      todayOnTime: todayLogs.filter((l) => l.status === 'on_time').length,
      pendingLeaveCount: pendingLeaves.length,
      latestRun,
      avgKpi,
      reviewedCount: reviewedKpis.length,
    };
  }, [employees, attendanceLogs, leaveRequests, payrollRuns, kpiEvaluations, today]);

  const recentLeaves = useMemo(
    () =>
      leaveRequests
        .filter((l) => l.status === 'pending_supervisor' || l.status === 'pending_hrd')
        .slice(0, 5),
    [leaveRequests],
  );

  const todayAttendance = useMemo(
    () => attendanceLogs.filter((a) => a.date === today).slice(0, 6),
    [attendanceLogs, today],
  );

  return (
    <div className="space-y-6">
      {pinnedAnnouncement && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-5 py-3.5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3 min-w-0">
            <Megaphone className="mt-0.5 h-4 w-4 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-blue-900">{pinnedAnnouncement.title}</p>
              <p className="mt-0.5 line-clamp-1 text-xs text-slate-600">
                {pinnedAnnouncement.content}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('announcements')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Lihat Pengumuman</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('directory')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Karyawan Aktif</span>
            <Users className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {metrics.activeEmployees}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {departments.length} departemen terdaftar
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Kehadiran Hari Ini</span>
            <Clock className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {metrics.todayPresent}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.todayOnTime} tepat waktu · {today}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('leaves')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Antrean Cuti</span>
            <CalendarClock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {metrics.pendingLeaveCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Menunggu persetujuan berjenjang</p>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate(can('payroll.read_all') || can('payroll.manage') ? 'payroll' : 'kpi')
          }
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{can('payroll.read_all') || can('payroll.manage') ? 'Payroll & KPI' : 'Skor Rata-rata KPI'}</span>
            <Wallet className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-3 font-mono text-xl font-bold tabular-nums text-slate-900">
            {can('payroll.read_all') || can('payroll.manage')
              ? metrics.latestRun
                ? formatRupiah(metrics.latestRun.totalNetPay)
                : 'Rp 0'
              : `Skor ${metrics.avgKpi || '-'}`}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {can('payroll.read_all') || can('payroll.manage')
              ? `${metrics.latestRun ? metrics.latestRun.periodLabel : 'Belum ada periode'} · KPI ${metrics.avgKpi || '-'}`
              : `${metrics.reviewedCount} evaluasi KPI selesai`}
          </p>
        </button>
      </div>

      <AnalyticsCharts
        attendanceLogs={attendanceLogs}
        departments={departments}
        employees={employees}
        kpiEvaluations={kpiEvaluations}
        latestPayrollRun={metrics.latestRun}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Antrean Persetujuan Cuti
              </h2>
              <p className="text-xs text-slate-500">
                Alur berjenjang Supervisor ke HRD secara realtime
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('leaves')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Kelola Semua</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentLeaves.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
              title="Tidak ada pengajuan cuti tertunda"
              description="Seluruh pengajuan cuti tim sudah diproses."
              actionLabel="Lihat Semua Riwayat"
              onAction={() => onNavigate('leaves')}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {recentLeaves.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-4 px-6 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {req.employeeName}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {LEAVE_TYPE_LABELS[req.leaveType]} · {formatDateIndo(req.startDate)} (
                      <span className="font-mono tabular-nums">{req.totalDays}h</span>)
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-medium ${
                      req.status === 'pending_supervisor' ? 'text-amber-700' : 'text-blue-700'
                    }`}
                  >
                    {LEAVE_STATUS_LABELS[req.status]}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Log Presensi GPS Hari Ini
              </h2>
              <p className="text-xs text-slate-500">
                Pemantauan check-in & catatan kehadiran dari Mobile PWA
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Detail Shift</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {todayAttendance.length === 0 ? (
            <EmptyState
              icon={<Clock className="h-5 w-5" />}
              title="Belum ada catatan presensi hari ini"
              description="Karyawan yang melakukan check-in via Mobile PWA akan muncul langsung di sini."
              actionLabel="Kelola Shift & Lokasi"
              onAction={() => onNavigate('attendance')}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {todayAttendance.map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-4 px-6 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    {log.photoDataUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoPreview({ name: log.employeeName, url: log.photoDataUrl || '' })
                        }
                        title={`Perbesar foto presensi ${log.employeeName}`}
                        className="shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-xs transition-transform hover:scale-105 cursor-pointer"
                      >
                        <img
                          src={log.photoDataUrl}
                          alt={`Foto presensi ${log.employeeName}`}
                          className="h-11 w-14 object-cover"
                        />
                      </button>
                    ) : (
                      <div
                        className="flex h-11 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400"
                        title="Tidak ada foto presensi"
                      >
                        <Camera className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {log.employeeName}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {log.shiftName} · Jarak{' '}
                        <span className="font-mono tabular-nums">{log.distanceMeters}m</span>
                      </p>
                      {log.notes && (
                        <p className="mt-1 line-clamp-1 text-xs text-slate-600">
                          Catatan: {log.notes}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {log.checkInTime}
                      {log.checkOutTime ? ` — ${log.checkOutTime}` : ''}
                    </p>
                    <p
                      className={`mt-0.5 text-xs font-medium ${
                        log.status === 'on_time'
                          ? 'text-emerald-700'
                          : log.status === 'late'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {ATTENDANCE_STATUS_LABELS[log.status]}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Ringkasan Unit Kerja & Evaluasi KPI
            </h2>
            <p className="text-xs text-slate-500">
              Struktur divisi aktif dan cakupan evaluasi KPI ({metrics.reviewedCount} selesai)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('kpi')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <TrendingUp className="h-4 w-4 text-blue-700" />
            <span>Buka Evaluasi KPI</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {departments.map((dept) => {
            const count = employees.filter((e) => e.departmentId === dept.id).length;
            return (
              <div
                key={dept.id}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-blue-700">{dept.code}</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    {count} org
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-900">{dept.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">Kepala: {dept.headName}</p>
              </div>
            );
          })}
        </div>
      </section>

      {photoPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Foto Presensi · {photoPreview.name}
              </h4>
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={photoPreview.url}
              alt={`Foto presensi ${photoPreview.name}`}
              className="mt-3 max-h-80 w-full rounded-xl object-cover"
            />
          </div>
        </div>
      )}
    </div>
  );
};
