import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, Save, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import { ApiConflictError, updateCompanySettings } from '../../services/hrmRepository';
import { formatRupiah } from '../../shared/hrmLogic';
import { ROLE_LABELS } from '../../shared/types';
import { companySettingsSchema } from '../../shared/validators';
import { FeedbackBanner } from '../common/StateFeedback';

export const CompanySettingsModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { companySettings, permissions, leaveTypes, refreshData } = useHrmData();

  const [form, setForm] = useState({
    companyName: companySettings.companyName,
    appName: companySettings.appName,
    officeCity: companySettings.officeCity,
    defaultWorkHours: companySettings.defaultWorkHours,
    lateDeductionPerIncident: companySettings.lateDeductionPerIncident,
    overtimeRatePerHour: companySettings.overtimeRatePerHour,
    bpjsEmployeePercent: companySettings.bpjsEmployeePercent,
    pph21FlatPercent: companySettings.pph21FlatPercent,
  });

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm({
      companyName: companySettings.companyName,
      appName: companySettings.appName,
      officeCity: companySettings.officeCity,
      defaultWorkHours: companySettings.defaultWorkHours,
      lateDeductionPerIncident: companySettings.lateDeductionPerIncident,
      overtimeRatePerHour: companySettings.overtimeRatePerHour,
      bpjsEmployeePercent: companySettings.bpjsEmployeePercent,
      pph21FlatPercent: companySettings.pph21FlatPercent,
    });
  }, [companySettings]);

  const canEdit = can('company.manage');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    setConflictMsg(null);
    setFeedback(null);

    const parsed = companySettingsSchema.safeParse({
      ...form,
      defaultWorkHours: Number(form.defaultWorkHours),
      lateDeductionPerIncident: Number(form.lateDeductionPerIncident),
      overtimeRatePerHour: Number(form.overtimeRatePerHour),
      bpjsEmployeePercent: Number(form.bpjsEmployeePercent),
      pph21FlatPercent: Number(form.pph21FlatPercent),
      expectedVersion: companySettings.version,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message || 'Periksa kembali parameter pengaturan.');
      return;
    }

    setSaving(true);
    try {
      await updateCompanySettings({
        ...parsed.data,
        expectedVersion: companySettings.version,
      });
      setFeedback(
        `Pengaturan ${parsed.data.companyName} (${parsed.data.appName}) berhasil disimpan dan langsung tersinkron ke seluruh pengguna.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(
          err.message ||
            'Pengaturan perusahaan baru saja diubah oleh administrator lain. Muat data terbaru sebelum menyimpan ulang.',
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan perusahaan.');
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
      {feedback && (
        <FeedbackBanner variant="success" message={feedback} onClose={() => setFeedback(null)} />
      )}
      {errorMsg && (
        <FeedbackBanner variant="error" message={errorMsg} onClose={() => setErrorMsg(null)} />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Identitas & Parameter Kebijakan Perusahaan
                </h2>
                <p className="text-xs text-slate-500">
                  Perubahan nama perusahaan, nama aplikasi, dan tarif payroll langsung berlaku
                  real-time di seluruh portal.
                </p>
              </div>
            </div>
            {userAccount && (
              <span className="text-xs font-medium text-blue-700 shrink-0">
                {ROLE_LABELS[userAccount.role]}
              </span>
            )}
          </div>

          {!canEdit && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              Mode baca-saja: hanya peran <strong>Super Admin</strong> yang berwenang mengubah
              identitas perusahaan dan parameter kebijakan.
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Perusahaan</label>
                <input
                  required
                  disabled={!canEdit}
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Aplikasi HRM</label>
                <input
                  required
                  disabled={!canEdit}
                  value={form.appName}
                  onChange={(e) => setForm({ ...form, appName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Kota Kantor Pusat</label>
                <input
                  required
                  disabled={!canEdit}
                  value={form.officeCity}
                  onChange={(e) => setForm({ ...form, officeCity: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Jam Kerja Standar / Hari
                </label>
                <input
                  type="number"
                  min={4}
                  max={14}
                  required
                  disabled={!canEdit}
                  value={form.defaultWorkHours}
                  onChange={(e) =>
                    setForm({ ...form, defaultWorkHours: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Potongan Terlambat / Kejadian (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  required
                  disabled={!canEdit}
                  value={form.lateDeductionPerIncident}
                  onChange={(e) =>
                    setForm({ ...form, lateDeductionPerIncident: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tarif Lembur / Jam (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  required
                  disabled={!canEdit}
                  value={form.overtimeRatePerHour}
                  onChange={(e) =>
                    setForm({ ...form, overtimeRatePerHour: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Iuran BPJS Karyawan (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  required
                  disabled={!canEdit}
                  value={form.bpjsEmployeePercent}
                  onChange={(e) =>
                    setForm({ ...form, bpjsEmployeePercent: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Estimasi PPh21 Flat (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={35}
                  step={0.5}
                  required
                  disabled={!canEdit}
                  value={form.pph21FlatPercent}
                  onChange={(e) =>
                    setForm({ ...form, pph21FlatPercent: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="text-xs text-slate-500">
                Terakhir diperbarui oleh{' '}
                <span className="font-semibold text-slate-700">
                  {companySettings.updatedByName}
                </span>
              </p>
              {canEdit && (
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan & Sinkronkan Live'}</span>
                </button>
              )}
            </div>
          </form>
        </section>

        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <ShieldCheck className="h-4 w-4 text-blue-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Jenis Cuti Terdaftar ({leaveTypes.length})
              </h3>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {leaveTypes.map((lt) => (
                <div key={lt.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{lt.name}</p>
                    <p className="text-slate-500">
                      {lt.isPaid ? 'Dibayar penuh' : 'Unpaid'} ·{' '}
                      {lt.requiresHrApproval ? 'Perlu verifikasi HRD' : 'Otomatis'}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-blue-700">
                    {lt.defaultQuota} hari/thn
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <KeyRound className="h-4 w-4 text-blue-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Katalog Izin Granular ({permissions.length})
              </h3>
            </div>
            <div className="mt-3 max-h-64 divide-y divide-slate-100 overflow-y-auto">
              {permissions.map((perm) => (
                <div key={perm.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">{perm.code}</span>
                    <span className="text-[11px] font-medium text-slate-500">{perm.module}</span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{perm.description}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              Tarif aktif: potongan terlambat{' '}
              <span className="font-mono text-slate-700">
                {formatRupiah(companySettings.lateDeductionPerIncident)}
              </span>{' '}
              · BPJS{' '}
              <span className="font-mono text-slate-700">
                {companySettings.bpjsEmployeePercent}%
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
