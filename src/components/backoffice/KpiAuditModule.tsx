import React, { useMemo, useState } from 'react';
import { Award, CalendarRange, Lock, Plus, Search, ShieldAlert, Trash2, Unlock, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  ApiConflictError,
  createKpiCycle,
  createKpiEvaluation,
  deleteKpiEvaluation,
  getSessionToken,
  submitKpiManagerReview,
  updateKpiCycle,
} from '../../services/hrmRepository';
import { getTodayDateKey } from '../../shared/hrmLogic';
import type { KpiCycle, KpiEvaluation } from '../../shared/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const KpiAuditModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { kpiCycles, kpiEvaluations, employees, auditLogs, refreshData } = useHrmData();

  const [subTab, setSubTab] = useState<'kpi' | 'audit'>('kpi');
  const [selectedCycleId, setSelectedCycleId] = useState<string>('all');
  const [auditQuery, setAuditQuery] = useState('');
  const [reviewing, setReviewing] = useState<KpiEvaluation | null>(null);
  const [reviewScores, setReviewScores] = useState<number[]>([]);
  const [reviewFeedback, setReviewFeedback] = useState('');
  const [showAssign, setShowAssign] = useState(false);
  const [showCycleModal, setShowCycleModal] = useState(false);
  const [deleteEvalTarget, setDeleteEvalTarget] = useState<KpiEvaluation | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canManageAllKpi = can('kpi.manage');
  const canManageTeamKpi = can('kpi.manage_team');
  const canReadAudit = can('audit.read');
  const canAssignKpi = canManageAllKpi || canManageTeamKpi;

  const assignableEmployees = canManageAllKpi
    ? employees.filter((e) => e.status !== 'inactive')
    : employees.filter((e) => e.managerUid === userAccount?.uid && e.status !== 'inactive');

  const canReviewEval = (ev: KpiEvaluation) =>
    canManageAllKpi || (canManageTeamKpi && ev.managerUid === userAccount?.uid);

  const activeCycle = useMemo(
    () => kpiCycles.find((c) => c.status === 'active') || kpiCycles[0] || null,
    [kpiCycles],
  );

  const visibleEvaluations = useMemo(() => {
    if (selectedCycleId === 'all') return kpiEvaluations;
    return kpiEvaluations.filter((e) => e.cycleId === selectedCycleId);
  }, [kpiEvaluations, selectedCycleId]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        log.summary.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.targetType.toLowerCase().includes(q),
    );
  }, [auditLogs, auditQuery]);

  const [assignForm, setAssignForm] = useState({
    employeeId: assignableEmployees[0]?.id || employees[0]?.id || '',
    cycleId: activeCycle?.id || '',
    kpiSummary: '',
    title1: 'Pencapaian Target Operasional Utama',
    weight1: 50,
    target1: '>= 95% penyelesaian tepat waktu',
    title2: 'Kualitas Kolaborasi & Kepatuhan SOP',
    weight2: 50,
    target2: 'Nihil temuan audit & umpan balik positif',
  });

  const [cycleForm, setCycleForm] = useState({
    title: '',
    periodLabel: '2026',
    startDate: getTodayDateKey(),
    endDate: '2026-12-31',
  });

  const openReviewModal = (item: KpiEvaluation) => {
    setConflictMsg(null);
    setErrorMsg(null);
    setReviewing(item);
    setReviewScores(
      item.itemScores.map((s, idx) => (s > 0 ? s : item.selfScore || 85 - idx * 2)),
    );
    setReviewFeedback(item.managerFeedback || '');
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || !reviewing) return;
    setSaving(true);
    setConflictMsg(null);
    setErrorMsg(null);
    try {
      const token = getSessionToken();
      const resp = await fetch('/api/hrm/calculate-kpi', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'KaryaNusa-HRM',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          weights: reviewing.itemWeights,
          scores: reviewScores,
        }),
      });
      if (!resp.ok) {
        throw new Error('Gagal menghitung skor tertimbang KPI.');
      }
      const data = (await resp.json()) as { weightedScore: number };
      const managerScore = data.weightedScore;
      const finalScore =
        reviewing.selfScore > 0
          ? Math.round((managerScore * 0.7 + reviewing.selfScore * 0.3) * 10) / 10
          : managerScore;

      await submitKpiManagerReview({
        evalId: reviewing.id,
        employeeName: reviewing.employeeName,
        itemScores: reviewScores,
        managerScore,
        finalScore,
        managerFeedback: reviewFeedback || 'Evaluasi selesai sesuai capaian kuartal.',
        expectedVersion: reviewing.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });

      setReviewing(null);
      setNotice(`Penilaian KPI ${reviewing.employeeName} selesai dengan skor akhir ${finalScore}.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(
          err.message ||
            'Evaluasi KPI ini telah diperbarui oleh pengguna lain. Muat data terbaru sebelum menyimpan penilaian.',
        );
        setReviewing(null);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penilaian KPI.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAssignKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount) return;
    const emp = employees.find((x) => x.id === assignForm.employeeId);
    const cycle =
      kpiCycles.find((c) => c.id === assignForm.cycleId) || activeCycle;
    if (!emp || !cycle) {
      setErrorMsg('Pilih karyawan dan siklus KPI aktif terlebih dahulu.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      await createKpiEvaluation({
        data: {
          cycleId: cycle.id,
          cycleTitle: cycle.title,
          uid: emp.uid || userAccount.uid,
          employeeId: emp.id,
          employeeName: emp.fullName,
          departmentId: emp.departmentId,
          managerUid: emp.managerUid || userAccount.uid,
          kpiSummary: assignForm.kpiSummary.trim(),
          itemTitles: [assignForm.title1.trim(), assignForm.title2.trim()],
          itemWeights: [Number(assignForm.weight1), Number(assignForm.weight2)],
          itemTargets: [assignForm.target1.trim(), assignForm.target2.trim()],
          itemActuals: ['Belum diisi', 'Belum diisi'],
          itemScores: [0, 0],
          selfScore: 0,
          managerScore: 0,
          finalScore: 0,
          selfSummary: '',
          managerFeedback: '',
          status: 'assigned',
        },
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setShowAssign(false);
      setNotice(`Target KPI baru berhasil ditetapkan untuk ${emp.fullName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menetapkan target KPI.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const created = await createKpiCycle({
        title: cycleForm.title.trim(),
        periodLabel: cycleForm.periodLabel.trim(),
        startDate: cycleForm.startDate,
        endDate: cycleForm.endDate,
        status: 'active',
      });
      setShowCycleModal(false);
      setCycleForm({
        title: '',
        periodLabel: '2026',
        startDate: getTodayDateKey(),
        endDate: '2026-12-31',
      });
      setSelectedCycleId(created.id);
      setNotice(`Siklus KPI "${created.title}" berhasil dibuat.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat siklus KPI.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCycleStatus = async (cycle: KpiCycle) => {
    if (!canManageAllKpi) return;
    setSaving(true);
    setErrorMsg(null);
    setConflictMsg(null);
    const nextStatus = cycle.status === 'active' ? 'closed' : 'active';
    try {
      await updateKpiCycle({
        cycleId: cycle.id,
        expectedVersion: cycle.version,
        patch: { status: nextStatus },
      });
      setNotice(
        `Siklus "${cycle.title}" diubah menjadi ${nextStatus === 'active' ? 'Aktif' : 'Ditutup'}.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status siklus KPI.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {conflictMsg && (
        <FeedbackBanner
          variant="warning"
          message={conflictMsg}
          actionLabel="Muat Data Terbaru"
          onAction={() => {
            void refreshData().then(() => setConflictMsg(null));
          }}
          onClose={() => setConflictMsg(null)}
        />
      )}
      {errorMsg && (
        <FeedbackBanner variant="error" message={errorMsg} onClose={() => setErrorMsg(null)} />
      )}
      {notice && (
        <FeedbackBanner variant="success" message={notice} onClose={() => setNotice(null)} />
      )}

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('kpi')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'kpi'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Evaluasi Kinerja & KPI ({visibleEvaluations.length})
          </button>
          {canReadAudit && (
            <button
              type="button"
              onClick={() => setSubTab('audit')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'audit'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Log Audit Kepatuhan ({auditLogs.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageAllKpi && subTab === 'kpi' && (
            <button
              type="button"
              onClick={() => setShowCycleModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CalendarRange className="h-4 w-4 text-blue-700" />
              <span>Siklus KPI Baru</span>
            </button>
          )}
          {canAssignKpi && assignableEmployees.length > 0 && subTab === 'kpi' && (
            <button
              type="button"
              onClick={() => {
                setAssignForm((prev) => ({
                  ...prev,
                  employeeId: assignableEmployees.some((e) => e.id === prev.employeeId)
                    ? prev.employeeId
                    : assignableEmployees[0]?.id || '',
                  cycleId: prev.cycleId || activeCycle?.id || '',
                }));
                setShowAssign(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Tetapkan Target KPI</span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'kpi' && (
        <div className="space-y-4">
          {kpiCycles.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Siklus KPI:</span>
                <button
                  type="button"
                  onClick={() => setSelectedCycleId('all')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    selectedCycleId === 'all'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Semua ({kpiEvaluations.length})
                </button>
                {kpiCycles.map((cycle) => (
                  <div key={cycle.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedCycleId(cycle.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        selectedCycleId === cycle.id
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {cycle.title} ({cycle.status === 'active' ? 'Aktif' : 'Ditutup'})
                    </button>
                    {canManageAllKpi && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleToggleCycleStatus(cycle)}
                        title={cycle.status === 'active' ? 'Tutup Siklus' : 'Buka Kembali Siklus'}
                        className="rounded-md border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                      >
                        {cycle.status === 'active' ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleEvaluations.map((ev) => (
              <div key={ev.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-xs text-slate-500">{ev.cycleTitle}</p>
                    <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                      {ev.employeeName}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">{ev.kpiSummary}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                      {ev.finalScore > 0 ? ev.finalScore : ev.selfScore || '-'}
                    </p>
                    <p
                      className={`mt-0.5 text-xs font-medium ${
                        ev.status === 'reviewed'
                          ? 'text-emerald-700'
                          : ev.status === 'self_submitted'
                            ? 'text-blue-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {ev.status === 'reviewed'
                        ? 'Selesai Dinilai'
                        : ev.status === 'self_submitted'
                          ? 'Menunggu Review Atasan'
                          : 'Target Ditetapkan'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {ev.itemTitles.map((title, idx) => (
                    <div
                      key={`${ev.id}-${idx}`}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">{title}</p>
                        <p className="truncate text-slate-500">
                          Target: {ev.itemTargets[idx]} · Aktual: {ev.itemActuals[idx]}
                        </p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-slate-700 shrink-0">
                        {ev.itemWeights[idx]}% · Skor {ev.itemScores[idx] || '-'}
                      </span>
                    </div>
                  ))}
                </div>

                {canReviewEval(ev) && ev.status !== 'reviewed' && (
                  <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    {canAssignKpi && (
                      <button
                        type="button"
                        onClick={() => setDeleteEvalTarget(ev)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openReviewModal(ev)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Award className="h-3.5 w-3.5" />
                      <span>Beri Penilaian KPI</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
            {visibleEvaluations.length === 0 && (
              <div className="col-span-full rounded-xl border border-slate-200 bg-white">
                <EmptyState
                  icon={<Award className="h-5 w-5" />}
                  title="Belum ada kartu evaluasi KPI"
                  description="Tetapkan target KPI baru untuk karyawan pada siklus penilaian aktif."
                />
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'audit' && canReadAudit && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-blue-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Jejak Audit Sistem (Append-Only · {filteredAuditLogs.length})
              </h3>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Cari aksi, email, atau modul..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {filteredAuditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-2 px-5 py-3.5 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900">{log.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {log.actorEmail} · Peran {log.actorRole} · Target{' '}
                    <span className="font-mono">{log.targetType}</span>
                  </p>
                </div>
                <span className="font-mono text-xs font-medium text-slate-600 shrink-0">
                  {log.action}
                </span>
              </div>
            ))}
            {filteredAuditLogs.length === 0 && (
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" />}
                title="Tidak ada catatan audit"
                description="Sesuaikan kata kunci pencarian atau lakukan transaksi sistem terlebih dahulu."
              />
            )}
          </div>
        </div>
      )}

      {reviewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSubmitReview(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Penilaian KPI: {reviewing.employeeName}
              </h3>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {reviewing.itemTitles.map((title, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">{title}</p>
                    <p className="text-xs text-slate-500">
                      Bobot {reviewing.itemWeights[idx]}% · Aktual: {reviewing.itemActuals[idx]}
                    </p>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={reviewScores[idx] ?? 85}
                    onChange={(e) => {
                      const next = [...reviewScores];
                      next[idx] = Number(e.target.value);
                      setReviewScores(next);
                    }}
                    className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right font-mono text-sm"
                  />
                </div>
              ))}

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Umpan Balik Supervisor / HRD
                </label>
                <textarea
                  rows={3}
                  required
                  value={reviewFeedback}
                  onChange={(e) => setReviewFeedback(e.target.value)}
                  placeholder="Tuliskan apresiasi dan poin pengembangan..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Finalisasi Skor KPI'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showAssign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleAssignKpi(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Tetapkan Target KPI Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowAssign(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Karyawan</label>
                  <select
                    value={assignForm.employeeId}
                    onChange={(e) => setAssignForm({ ...assignForm, employeeId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {assignableEmployees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} — {e.jobTitle}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Siklus KPI</label>
                  <select
                    value={assignForm.cycleId}
                    onChange={(e) => setAssignForm({ ...assignForm, cycleId: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {kpiCycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Fokus Objektif Kuartal
                </label>
                <input
                  required
                  value={assignForm.kpiSummary}
                  onChange={(e) => setAssignForm({ ...assignForm, kpiSummary: e.target.value })}
                  placeholder="Contoh: Peningkatan efisiensi operasional divisi"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  required
                  value={assignForm.title1}
                  onChange={(e) => setAssignForm({ ...assignForm, title1: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={assignForm.target1}
                  onChange={(e) => setAssignForm({ ...assignForm, target1: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={assignForm.title2}
                  onChange={(e) => setAssignForm({ ...assignForm, title2: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={assignForm.target2}
                  onChange={(e) => setAssignForm({ ...assignForm, target2: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAssign(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Simpan KPI
              </button>
            </div>
          </form>
        </div>
      )}

      {showCycleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleCreateCycle(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Buat Siklus KPI Baru</h3>
              <button
                type="button"
                onClick={() => setShowCycleModal(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Judul Siklus</label>
                <input
                  required
                  value={cycleForm.title}
                  onChange={(e) => setCycleForm({ ...cycleForm, title: e.target.value })}
                  placeholder="Contoh: Evaluasi KPI Q4 2026"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Label Periode</label>
                <input
                  required
                  value={cycleForm.periodLabel}
                  onChange={(e) => setCycleForm({ ...cycleForm, periodLabel: e.target.value })}
                  placeholder="Contoh: Kuartal IV 2026"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Tanggal Mulai</label>
                  <input
                    type="date"
                    required
                    value={cycleForm.startDate}
                    onChange={(e) => setCycleForm({ ...cycleForm, startDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Tanggal Selesai</label>
                  <input
                    type="date"
                    required
                    value={cycleForm.endDate}
                    onChange={(e) => setCycleForm({ ...cycleForm, endDate: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowCycleModal(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Siklus'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteEvalTarget)}
        title="Hapus Kartu KPI?"
        description={
          deleteEvalTarget
            ? `Target KPI untuk ${deleteEvalTarget.employeeName} (${deleteEvalTarget.cycleTitle}) akan dihapus permanen.`
            : ''
        }
        confirmLabel="Ya, Hapus KPI"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteEvalTarget(null)}
        onConfirm={async () => {
          if (!deleteEvalTarget) return;
          const target = deleteEvalTarget;
          setDeleteEvalTarget(null);
          setSaving(true);
          try {
            await deleteKpiEvaluation(target.id);
            setNotice(`Kartu KPI untuk ${target.employeeName} berhasil dihapus.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus kartu KPI.');
          } finally {
            setSaving(false);
          }
        }}
      />
    </div>
  );
};
