import React, { useMemo, useState } from 'react';
import { CalendarCheck, Check, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import { ApiConflictError, processLeaveDecision } from '../../services/hrmRepository';
import { formatDateIndo } from '../../shared/hrmLogic';
import {
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  type LeaveRequest,
} from '../../shared/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const LeaveApprovalModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { leaveRequests, employees, refreshData } = useHrmData();

  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmRejectReq, setConfirmRejectReq] = useState<LeaveRequest | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canApproveHrd = can('leaves.approve_hrd');
  const canApproveSupervisor = can('leaves.approve_supervisor');

  const visibleRequests = useMemo(() => {
    if (filter === 'all') return leaveRequests;
    return leaveRequests.filter(
      (r) => r.status === 'pending_supervisor' || r.status === 'pending_hrd',
    );
  }, [leaveRequests, filter]);

  const canApproveStage = (req: LeaveRequest): 'supervisor' | 'hrd' | null => {
    if (!userAccount) return null;
    const isSelfRequest =
      req.uid === userAccount.uid ||
      (userAccount.employeeId ? req.employeeId === userAccount.employeeId : false);
    if (isSelfRequest && !canApproveHrd) {
      return null;
    }
    if (
      req.status === 'pending_supervisor' &&
      req.managerUid === userAccount.uid &&
      canApproveSupervisor
    ) {
      return 'supervisor';
    }
    if ((req.status === 'pending_hrd' || req.status === 'pending_supervisor') && canApproveHrd) {
      return req.status === 'pending_supervisor' &&
        req.managerUid === userAccount.uid &&
        canApproveSupervisor
        ? 'supervisor'
        : 'hrd';
    }
    return null;
  };

  const handleDecision = async (req: LeaveRequest, approved: boolean) => {
    if (!userAccount) return;
    const stage = canApproveStage(req);
    if (!stage) return;

    setProcessingId(req.id);
    setConflictMsg(null);
    setErrorMsg(null);
    try {
      await processLeaveDecision({
        request: req,
        stage,
        approved,
        decisionByName: userAccount.displayName,
        note:
          notesById[req.id] ||
          (approved ? 'Disetujui sesuai kebijakan perusahaan.' : 'Belum dapat disetujui saat ini.'),
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setFeedback(
        `Pengajuan ${req.employeeName} berhasil ${approved ? 'disetujui' : 'ditolak'} (${stage === 'supervisor' ? 'Tahap 1 Supervisor' : 'Tahap Final HRD'}).`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(
          err.message ||
            'Pengajuan cuti ini baru saja diproses dari perangkat lain. Muat data terbaru untuk melihat status terkini.',
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses keputusan cuti.');
      }
    } finally {
      setProcessingId(null);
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
      {feedback && (
        <FeedbackBanner variant="success" message={feedback} onClose={() => setFeedback(null)} />
      )}

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Persetujuan Cuti & Izin Berjenjang
          </h2>
          <p className="text-xs text-slate-500">
            Tahap 1 oleh Supervisor langsung, dilanjutkan verifikasi final & pemotongan kuota oleh
            HRD.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'pending'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Perlu Tindakan
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'all'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Semua Riwayat ({leaveRequests.length})
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {visibleRequests.map((req) => {
          const stage = canApproveStage(req);
          const emp = employees.find((e) => e.id === req.employeeId);
          return (
            <div key={req.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="text-sm font-semibold text-slate-900">
                      {req.employeeName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{LEAVE_TYPE_LABELS[req.leaveType]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDateIndo(req.startDate)} s/d {formatDateIndo(req.endDate)} (
                      {req.totalDays} hari kerja)
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{req.reason}</p>
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                    <span>
                      Status:{' '}
                      <strong
                        className={
                          req.status === 'approved'
                            ? 'text-emerald-700'
                            : req.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }
                      >
                        {LEAVE_STATUS_LABELS[req.status]}
                      </strong>
                    </span>
                    {emp && (
                      <span className="font-mono tabular-nums">
                        Sisa kuota tahunan: {Math.max(0, emp.leaveQuotaAnnual - emp.leaveUsedAnnual)}{' '}
                        hari
                      </span>
                    )}
                    {req.supervisorDecisionBy && (
                      <span>Supervisor: {req.supervisorDecisionBy}</span>
                    )}
                    {req.hrdDecisionBy && <span>HRD: {req.hrdDecisionBy}</span>}
                  </div>
                </div>

                {stage && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:w-96">
                    <input
                      type="text"
                      value={notesById[req.id] || ''}
                      onChange={(e) => setNotesById({ ...notesById, [req.id]: e.target.value })}
                      placeholder="Catatan peninjau (opsional)"
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={processingId === req.id}
                        onClick={() => setConfirmRejectReq(req)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Tolak</span>
                      </button>
                      <button
                        type="button"
                        disabled={processingId === req.id}
                        onClick={() => void handleDecision(req, true)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{stage === 'supervisor' ? 'Setujui Tahap 1' : 'Setujui Final'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {visibleRequests.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white">
            <EmptyState
              icon={<CalendarCheck className="h-5 w-5" />}
              title="Tidak ada pengajuan cuti yang perlu ditinjau"
              description="Seluruh permohonan cuti atau izin telah selesai diproses."
              actionLabel={filter === 'pending' ? 'Lihat Semua Riwayat' : undefined}
              onAction={filter === 'pending' ? () => setFilter('all') : undefined}
            />
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmRejectReq)}
        title="Tolak Pengajuan Cuti?"
        description={
          confirmRejectReq
            ? `Pengajuan ${LEAVE_TYPE_LABELS[confirmRejectReq.leaveType]} dari ${confirmRejectReq.employeeName} (${confirmRejectReq.totalDays} hari kerja) akan ditolak dan pemohon mendapat notifikasi.`
            : ''
        }
        confirmLabel="Ya, Tolak Pengajuan"
        variant="danger"
        loading={Boolean(confirmRejectReq && processingId === confirmRejectReq.id)}
        onCancel={() => setConfirmRejectReq(null)}
        onConfirm={async () => {
          if (!confirmRejectReq) return;
          const target = confirmRejectReq;
          setConfirmRejectReq(null);
          await handleDecision(target, false);
        }}
      />
    </div>
  );
};
