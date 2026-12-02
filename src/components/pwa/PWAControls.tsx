import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWA';
import { listPendingMutations } from '../../lib/offlineQueue';
import { flushOfflineMutationQueue } from '../../services/hrmRepository';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-2 rounded-lg bg-blue-700 font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'min-h-[40px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-4 py-2 text-sm'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Pasang Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="h-4 w-4 shrink-0 text-blue-700" />
          <span>Pasang di iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Pasang KaryaNusa di iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600">
                <li>1. Ketuk tombol Bagikan (ikon kotak dengan panah ke atas) di bilah Safari.</li>
                <li>2. Gulir ke bawah dan pilih Tambah ke Layar Utama (Add to Home Screen).</li>
                <li>3. Ketuk Tambah untuk menjalankan KaryaNusa layaknya aplikasi mobile native.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-blue-700 py-2.5 text-sm font-medium text-white hover:bg-blue-800"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [pendingCount, setPendingCount] = useState(0);
  const [conflictCount, setConflictCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const syncCounts = async () => {
      const items = await listPendingMutations();
      setPendingCount(items.filter((i) => i.status !== 'conflict').length);
      setConflictCount(items.filter((i) => i.status === 'conflict').length);
    };
    void syncCounts();
    window.addEventListener('kn:offline-queue-changed', syncCounts);
    return () => window.removeEventListener('kn:offline-queue-changed', syncCounts);
  }, []);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      await flushOfflineMutationQueue();
    } finally {
      setSyncing(false);
    }
  };

  if (isOnline && pendingCount === 0 && conflictCount === 0) return null;

  return (
    <div
      role="status"
      className={`fixed bottom-20 left-4 z-50 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-md sm:bottom-4 ${
        conflictCount > 0
          ? 'border-rose-300 bg-rose-50 text-rose-900'
          : 'border-amber-300 bg-amber-50 text-amber-900'
      }`}
    >
      {!isOnline ? (
        <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
      ) : conflictCount > 0 ? (
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
      ) : (
        <RefreshCw className={`h-4 w-4 shrink-0 text-amber-700 ${syncing ? 'animate-spin' : ''}`} />
      )}

      <span>
        {!isOnline
          ? `Mode Offline — ${pendingCount > 0 ? `${pendingCount} antrean menunggu koneksi` : 'Menampilkan data cache terakhir'}`
          : conflictCount > 0
            ? `${conflictCount} perubahan offline bentrok dengan data terbaru`
            : `${pendingCount} perubahan offline siap disinkronkan`}
      </span>

      {isOnline && pendingCount > 0 && (
        <button
          type="button"
          onClick={() => void handleManualSync()}
          disabled={syncing}
          className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
        >
          {syncing ? 'Menyinkronkan...' : 'Sinkronkan'}
        </button>
      )}
    </div>
  );
};
