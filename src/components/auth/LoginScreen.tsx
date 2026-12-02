import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchPublicBranding, fetchPublicDemoWorkers } from '../../services/hrmRepository';
import { ROLE_LABELS, type PublicDemoWorker } from '../../shared/types';
import { Avatar } from '../common/Avatar';
import { BrandLogo } from '../common/BrandLogo';
import { EmptyState, FeedbackBanner, TableSkeleton } from '../common/StateFeedback';
import { PWAInstallButton } from '../pwa/PWAControls';

export const LoginScreen: React.FC = () => {
  const {
    loginWithDemoWorker,
    loginWithEmailPassword,
    requestPasswordReset,
    confirmPasswordReset,
    clearAuthError,
    authLoading,
    authError,
  } = useAuth();

  const [heroLoaded, setHeroLoaded] = useState(true);
  const [activeClickId, setActiveClickId] = useState<string | null>(null);
  const [workers, setWorkers] = useState<PublicDemoWorker[]>([]);
  const [loadingWorkers, setLoadingWorkers] = useState(true);
  const [workersError, setWorkersError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [authTab, setAuthTab] = useState<'instant' | 'password'>('instant');

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [formValidationError, setFormValidationError] = useState<string | null>(null);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetFeedback, setResetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const [branding, setBranding] = useState({
    companyName: 'PT KaryaNusa Teknologi',
    appName: 'KaryaNusa HRM',
    officeCity: 'Jakarta',
  });

  const loadPublicState = useCallback(async (showLoader = false) => {
    if (showLoader) setLoadingWorkers(true);
    setWorkersError(null);
    try {
      const [brandData, workerList] = await Promise.all([
        fetchPublicBranding(),
        fetchPublicDemoWorkers(),
      ]);
      if (brandData?.companyName && brandData?.appName) {
        setBranding(brandData);
      }
      setWorkers(Array.isArray(workerList) ? workerList : []);
    } catch (err) {
      setWorkersError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat daftar pekerja dari database online.',
      );
    } finally {
      setLoadingWorkers(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicState(true);

    let disposed = false;
    let source: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      source = new EventSource('/api/public/events');
      source.addEventListener('public_changed', () => {
        if (!disposed) void loadPublicState(false);
      });
    }

    const onFocus = () => {
      if (!disposed) void loadPublicState(false);
    };
    window.addEventListener('focus', onFocus);

    return () => {
      disposed = true;
      source?.close();
      window.removeEventListener('focus', onFocus);
    };
  }, [loadPublicState]);

  const filteredWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workers;
    return workers.filter(
      (w) =>
        w.fullName.toLowerCase().includes(q) ||
        w.jobTitle.toLowerCase().includes(q) ||
        w.departmentName.toLowerCase().includes(q) ||
        ROLE_LABELS[w.role].toLowerCase().includes(q),
    );
  }, [searchQuery, workers]);

  const handleSelectWorker = (worker: PublicDemoWorker) => {
    if (authLoading) return;
    setFormValidationError(null);
    setActiveClickId(worker.uid);
    void loginWithDemoWorker(worker);
  };

  const handleEmailLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormValidationError(null);
    clearAuthError();

    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setFormValidationError('Masukkan alamat email perusahaan yang valid.');
      return;
    }
    if (passwordInput.length < 6) {
      setFormValidationError('Kata sandi minimal 6 karakter.');
      return;
    }

    await loginWithEmailPassword(trimmedEmail, passwordInput);
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    if (!resetEmail.trim() || !resetEmail.includes('@')) {
      setResetFeedback({ type: 'error', text: 'Masukkan alamat email yang valid.' });
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await requestPasswordReset(resetEmail.trim());
      setResetFeedback({ type: 'success', text: res.message });
      setResetStep('confirm');
    } catch (err) {
      setResetFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses permintaan reset.',
      });
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetFeedback(null);
    if (resetToken.trim().length < 10) {
      setResetFeedback({ type: 'error', text: 'Masukkan token reset kata sandi yang valid.' });
      return;
    }
    if (resetNewPassword.length < 8) {
      setResetFeedback({ type: 'error', text: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await confirmPasswordReset(resetToken.trim(), resetNewPassword);
      setResetFeedback({ type: 'success', text: res.message });
      setResetToken('');
      setResetNewPassword('');
    } catch (err) {
      setResetFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.',
      });
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-6 sm:px-6 lg:max-w-5xl lg:py-10">
        <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid-cols-12">
          <section className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-6">
            <div>
              <div className="flex justify-end">
                <PWAInstallButton compact />
              </div>

              <div className="mt-1 flex flex-col items-center text-center">
                <BrandLogo
                  size="md"
                  centered
                  showCompanySubtitle
                  appName={branding.appName}
                  companyName={branding.companyName}
                />
                <h1 className="mt-4 font-display text-base font-semibold tracking-tight text-slate-900">
                  Masuk Portal SDM Perusahaan
                </h1>
                <p className="mt-1 max-w-xs text-xs text-slate-500">
                  Pilih akun pekerja terdaftar dari database online untuk login instan atau masuk
                  menggunakan email &amp; kata sandi.
                </p>
              </div>

              <div className="mt-4 grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('instant');
                    setFormValidationError(null);
                    clearAuthError();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    authTab === 'instant'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Login Instan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('password');
                    setFormValidationError(null);
                    clearAuthError();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    authTab === 'password'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Email &amp; Sandi</span>
                </button>
              </div>

              {(authError || formValidationError) && (
                <div className="mt-4">
                  <FeedbackBanner variant="error" message={formValidationError || authError || ''} />
                </div>
              )}

              {authTab === 'instant' ? (
                <div className="mt-4 space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama, jabatan, atau peran..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  {workersError ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center">
                      <p className="text-xs font-medium text-rose-800">{workersError}</p>
                      <button
                        type="button"
                        onClick={() => void loadPublicState(true)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Muat Ulang Daftar Pekerja
                      </button>
                    </div>
                  ) : loadingWorkers ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <TableSkeleton rows={4} />
                    </div>
                  ) : filteredWorkers.length === 0 ? (
                    <EmptyState
                      icon={<Users className="h-5 w-5" />}
                      title="Tidak ada akun pekerja yang cocok"
                      description={
                        searchQuery.trim()
                          ? 'Ubah kata kunci pencarian Anda untuk menemukan pekerja aktif.'
                          : 'Belum ada pekerja aktif yang terdaftar di database online.'
                      }
                    />
                  ) : (
                    <div className="max-h-[340px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                      {filteredWorkers.map((worker) => {
                        const isPending = authLoading && activeClickId === worker.uid;
                        return (
                          <button
                            key={worker.uid}
                            type="button"
                            disabled={authLoading}
                            onClick={() => handleSelectWorker(worker)}
                            className="group flex min-h-[58px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-blue-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 cursor-pointer"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Avatar src={worker.avatarUrl} name={worker.fullName} size="md" />
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {worker.fullName}
                                </p>
                                <p className="truncate text-xs text-slate-500">
                                  {worker.jobTitle} ·{' '}
                                  <span className="font-medium text-blue-700">
                                    {ROLE_LABELS[worker.role]}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-blue-700">
                              <span>{isPending ? 'Masuk...' : 'Masuk'}</span>
                              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleEmailLoginSubmit} className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Email Perusahaan
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="email"
                        required
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="nama@karyanusa.id"
                        className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">Kata Sandi</label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(emailInput);
                          setResetFeedback(null);
                          setResetStep('request');
                          setResetModalOpen(true);
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                      >
                        Lupa kata sandi?
                      </button>
                    </div>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    <span>{authLoading ? 'Memverifikasi...' : 'Masuk dengan Email'}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>

            <p className="mt-6 text-center text-[11px] text-slate-400">
              {branding.companyName} · Sinkronisasi database online real-time lintas perangkat
            </p>
          </section>

          <aside className="relative hidden overflow-hidden bg-slate-900 lg:col-span-6 lg:block lg:min-h-[540px]">
            {heroLoaded ? (
              <img
                src="/src/assets/images/login_office_hero_1796013538259.jpg"
                alt={`Suasana kerja modern kantor pusat ${branding.companyName}`}
                referrerPolicy="no-referrer"
                onError={() => setHeroLoaded(false)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 via-blue-950 to-slate-900 p-8 text-white">
                <div className="text-center">
                  <Building2 className="mx-auto h-10 w-10 text-blue-300" />
                  <p className="mt-2 text-sm font-medium text-blue-100">{branding.companyName}</p>
                </div>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-6 text-white">
              <p className="text-xs font-medium text-blue-200">
                {branding.companyName} · Kantor Pusat {branding.officeCity}
              </p>
              <p className="mt-1 text-sm font-semibold leading-snug text-white">
                Sistem SDM terintegrasi untuk manajemen presensi, cuti berjenjang, payroll, dan
                kinerja karyawan secara real-time.
              </p>
            </div>
          </aside>
        </div>
      </div>

      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="font-display text-base font-bold text-slate-900">
                Reset Kata Sandi Akun
              </h2>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {resetFeedback && (
              <div className="mt-3">
                <FeedbackBanner variant={resetFeedback.type} message={resetFeedback.text} />
              </div>
            )}

            {resetStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="mt-4 space-y-3">
                <p className="text-xs text-slate-600">
                  Masukkan email akun karyawan Anda untuk mengajukan token pengaturan ulang kata sandi
                  atau hubungi Super Admin untuk reset langsung.
                </p>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="nama@karyanusa.id"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetStep('confirm')}
                    className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Sudah punya token reset?
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    {resetSubmitting ? 'Mengirim...' : 'Ajukan Reset'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Token Reset</label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Tempel token reset..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Kata Sandi Baru (min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetStep('request')}
                    className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
                  >
                    Kembali
                  </button>
                  <button
                    type="submit"
                    disabled={resetSubmitting}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    {resetSubmitting ? 'Menyimpan...' : 'Simpan Kata Sandi'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
