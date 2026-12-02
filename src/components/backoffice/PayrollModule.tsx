import React, { useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Download, FileText, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  deletePayrollRun,
  generatePayrollRun,
  markPayrollRunPaid,
} from '../../services/hrmRepository';
import { formatRupiah } from '../../shared/hrmLogic';
import { type PayrollRun, type Payslip } from '../../shared/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { PayslipModal } from '../common/PayslipModal';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const PayrollModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { employees, payrollRuns, payslips, companySettings } = useHrmData();

  const [periodKey, setPeriodKey] = useState('2026-11');
  const [generating, setGenerating] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [selectedSlip, setSelectedSlip] = useState<Payslip | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string>('all');
  const [confirmPaidRun, setConfirmPaidRun] = useState<PayrollRun | null>(null);
  const [confirmDeleteRun, setConfirmDeleteRun] = useState<PayrollRun | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canManagePayroll = can('payroll.manage');

  const sortedRuns = useMemo(
    () => [...payrollRuns].sort((a, b) => b.periodKey.localeCompare(a.periodKey)),
    [payrollRuns],
  );

  const visibleSlips = useMemo(() => {
    if (selectedRunId === 'all') return payslips;
    return payslips.filter((s) => s.payrollRunId === selectedRunId);
  }, [payslips, selectedRunId]);

  const formatPeriodLabel = (key: string): string => {
    const [year, month] = key.split('-');
    const date = new Date(Number(year), Number(month) - 1, 1);
    return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(date);
  };

  const handleGeneratePayroll = async () => {
    if (!userAccount || !canManagePayroll) return;
    setGenerating(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      const activeEmployees = employees.filter((e) => e.status === 'active');
      if (activeEmployees.length === 0) {
        setErrorMsg('Belum ada karyawan aktif untuk diproses.');
        return;
      }

      const periodLabel = formatPeriodLabel(periodKey);
      const { payrollRun } = await generatePayrollRun({
        periodKey,
        periodLabel,
      });

      setSelectedRunId(payrollRun.id);
      setFeedback(
        `Rekap payroll ${periodLabel} berhasil dihitung di server dan diterbitkan ke ${payrollRun.totalEmployees} karyawan.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menerbitkan payroll.');
    } finally {
      setGenerating(false);
    }
  };

  const handleExportSlipsCsv = () => {
    if (visibleSlips.length === 0) return;
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Periode',
      'NIP',
      'Nama Karyawan',
      'Departemen',
      'Gaji Pokok',
      'Tunjangan Tetap',
      'Tunjangan Kehadiran',
      'Lembur',
      'Potongan Telat',
      'Potongan BPJS',
      'PPh21',
      'Gaji Bersih',
      'Status',
    ];
    const rows = visibleSlips.map((s) => [
      s.periodLabel,
      s.nip,
      s.employeeName,
      s.departmentName,
      s.baseSalary,
      s.fixedAllowance,
      s.attendanceAllowance,
      s.overtimePay,
      s.lateDeduction,
      s.bpjsDeduction,
      s.taxPph21,
      s.netSalary,
      s.status,
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `slip-gaji-${selectedRunId === 'all' ? 'semua-periode' : selectedRunId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <FeedbackBanner variant="success" message={feedback} onClose={() => setFeedback(null)} />
      )}

      {errorMsg && (
        <FeedbackBanner variant="error" message={errorMsg} onClose={() => setErrorMsg(null)} />
      )}

      {canManagePayroll && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Generator Rekap Payroll Bulanan
            </h2>
            <p className="text-xs text-slate-500">
              Menghitung gaji pokok, tunjangan kehadiran, BPJS {companySettings.bpjsEmployeePercent}%,
              dan estimasi PPh21 {companySettings.pph21FlatPercent}% secara terpusat di server.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={periodKey}
              onChange={(e) => setPeriodKey(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-mono focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGeneratePayroll()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calculator className="h-4 w-4" />
              <span>{generating ? 'Menghitung...' : 'Hitung & Terbitkan Slip'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {sortedRuns.map((run) => (
          <div
            key={run.id}
            onClick={() => setSelectedRunId(run.id)}
            className={`rounded-xl border bg-white p-5 transition-colors cursor-pointer ${
              selectedRunId === run.id ? 'border-blue-600' : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">{run.periodLabel}</span>
              <span
                className={`text-xs font-medium ${
                  run.status === 'paid' ? 'text-emerald-700' : 'text-blue-700'
                }`}
              >
                {run.status === 'paid' ? 'Lunas (Paid)' : 'Diterbitkan'}
              </span>
            </div>
            <p className="mt-3 font-mono text-xl font-bold tabular-nums text-slate-900">
              {formatRupiah(run.totalNetPay)}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {run.totalEmployees} karyawan · Potongan {formatRupiah(run.totalDeductions)}
            </p>
            {canManagePayroll && run.status !== 'paid' && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmPaidRun(run);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Tandai Lunas</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteRun(run);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-900 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Batalkan</span>
                </button>
              </div>
            )}
          </div>
        ))}
        {sortedRuns.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white">
            <EmptyState
              icon={<Calculator className="h-5 w-5" />}
              title="Belum ada batch payroll"
              description="Gunakan generator rekap payroll bulanan untuk menghitung dan menerbitkan slip gaji."
            />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Rincian Slip Gaji ({visibleSlips.length})
          </h3>
          <div className="flex items-center gap-3">
            {visibleSlips.length > 0 && (
              <button
                type="button"
                onClick={handleExportSlipsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-blue-700" />
                <span>Unduh CSV Slip</span>
              </button>
            )}
            {selectedRunId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedRunId('all')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                Tampilkan Semua Periode
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Periode</th>
                <th className="px-4 py-3">Karyawan</th>
                <th className="px-4 py-3 text-right">Gaji Pokok + Tunjangan</th>
                <th className="px-4 py-3 text-right">Potongan</th>
                <th className="px-4 py-3 text-right">Gaji Bersih</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSlips.map((slip) => (
                <tr key={slip.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 text-xs font-medium text-slate-700">
                    {slip.periodLabel}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{slip.employeeName}</p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{slip.nip}</span> · {slip.departmentName}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                    {formatRupiah(
                      slip.baseSalary + slip.fixedAllowance + slip.attendanceAllowance,
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-red-700">
                    -{formatRupiah(slip.lateDeduction + slip.bpjsDeduction + slip.taxPph21)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {formatRupiah(slip.netSalary)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedSlip(slip)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Lihat Slip</span>
                    </button>
                  </td>
                </tr>
              ))}
              {visibleSlips.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<FileText className="h-5 w-5" />}
                      title="Belum ada slip gaji"
                      description="Pilih batch payroll lain atau terbitkan slip gaji untuk periode baru."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PayslipModal payslip={selectedSlip} onClose={() => setSelectedSlip(null)} />

      <ConfirmDialog
        open={Boolean(confirmPaidRun)}
        title="Konfirmasi Transfer Payroll?"
        description={
          confirmPaidRun
            ? `Status seluruh slip gaji pada periode ${confirmPaidRun.periodLabel} (${confirmPaidRun.totalEmployees} karyawan) akan diubah menjadi Lunas (Paid).`
            : ''
        }
        confirmLabel="Ya, Tandai Lunas"
        loading={busyAction}
        onCancel={() => setConfirmPaidRun(null)}
        onConfirm={async () => {
          if (!confirmPaidRun || !userAccount) return;
          const targetRun = confirmPaidRun;
          setConfirmPaidRun(null);
          setBusyAction(true);
          setErrorMsg(null);
          try {
            await markPayrollRunPaid({
              payrollRunId: targetRun.id,
              expectedVersion: targetRun.version,
            });
            setFeedback(`Payroll periode ${targetRun.periodLabel} telah ditandai lunas.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status payroll.');
          } finally {
            setBusyAction(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteRun)}
        title="Batalkan & Hapus Batch Payroll?"
        description={
          confirmDeleteRun
            ? `Batch payroll "${confirmDeleteRun.periodLabel}" beserta ${confirmDeleteRun.totalEmployees} slip gaji yang belum dibayar akan dihapus.`
            : ''
        }
        confirmLabel="Ya, Hapus Batch"
        variant="danger"
        loading={busyAction}
        onCancel={() => setConfirmDeleteRun(null)}
        onConfirm={async () => {
          if (!confirmDeleteRun) return;
          const targetRun = confirmDeleteRun;
          setConfirmDeleteRun(null);
          setBusyAction(true);
          setErrorMsg(null);
          try {
            await deletePayrollRun(targetRun.id);
            if (selectedRunId === targetRun.id) setSelectedRunId('all');
            setFeedback(`Batch payroll ${targetRun.periodLabel} berhasil dibatalkan dan dihapus.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus batch payroll.');
          } finally {
            setBusyAction(false);
          }
        }}
      />
    </div>
  );
};
