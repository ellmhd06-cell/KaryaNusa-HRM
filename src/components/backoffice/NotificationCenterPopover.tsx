import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, CheckCheck } from 'lucide-react';
import { useHrmData } from '../../context/HrmDataContext';
import { markAllNotificationsRead, markNotificationRead } from '../../services/hrmRepository';
import { NOTIFICATION_TYPE_LABELS } from '../../shared/types';
import { EmptyState } from '../common/StateFeedback';

interface NotificationCenterPopoverProps {
  onOpenAll: () => void;
}

export const NotificationCenterPopover: React.FC<NotificationCenterPopoverProps> = ({
  onOpenAll,
}) => {
  const { notifications, unreadNotificationsCount } = useHrmData();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const recentNotifications = notifications.slice(0, 5);

  const handleMarkAll = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await markAllNotificationsRead();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menandai notifikasi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Buka pusat notifikasi"
        className="relative flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <Bell className="h-4 w-4 text-slate-600" />
        <span className="hidden sm:inline">Notifikasi</span>
        {unreadNotificationsCount > 0 && (
          <span className="font-mono text-xs font-bold tabular-nums text-blue-700">
            {unreadNotificationsCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Pusat Notifikasi</h3>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {unreadNotificationsCount} belum dibaca
              </p>
            </div>
            <div className="flex items-center gap-2">
              {unreadNotificationsCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleMarkAll()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3 text-blue-700" />
                  <span>Semua</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenAll();
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                <span>Kelola</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {errMsg && (
            <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-[11px] font-medium text-rose-700">
              {errMsg}
            </div>
          )}

          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {recentNotifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" />}
                title="Belum ada notifikasi"
                description="Pembaruan persetujuan cuti, pengingat presensi, dan pengumuman akan tampil di sini."
              />
            ) : (
              recentNotifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`px-4 py-3 ${notif.isRead ? 'bg-white' : 'bg-blue-50/40'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-700">
                      {NOTIFICATION_TYPE_LABELS[notif.type]}
                    </span>
                    {!notif.isRead && (
                      <button
                        type="button"
                        onClick={() =>
                          void markNotificationRead(notif.id).catch((err) =>
                            setErrMsg(
                              err instanceof Error ? err.message : 'Gagal menandai notifikasi.',
                            ),
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>Dibaca</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-900">{notif.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{notif.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
