import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, Megaphone, Pencil, Pin, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  ApiConflictError,
  deleteAnnouncement,
  markAllNotificationsRead,
  markNotificationRead,
  publishAnnouncement,
  sendAttendanceReminderBatch,
  updateAnnouncement,
} from '../../services/hrmRepository';
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  NOTIFICATION_TYPE_LABELS,
  ROLE_LABELS,
  type Announcement,
  type AnnouncementCategory,
  type UserRole,
} from '../../shared/types';
import { announcementSchema } from '../../shared/validators';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const AnnouncementModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { announcements, notifications, employees, unreadNotificationsCount } = useHrmData();

  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [showNewAnn, setShowNewAnn] = useState(false);
  const [editingAnn, setEditingAnn] = useState<Announcement | null>(null);
  const [reminderMsg, setReminderMsg] = useState(
    'Mohon segera melakukan check-in presensi sesuai jadwal shift aktif hari ini.',
  );
  const [busy, setBusy] = useState(false);
  const [confirmReminderOpen, setConfirmReminderOpen] = useState(false);
  const [confirmDeleteAnn, setConfirmDeleteAnn] = useState<Announcement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [formErr, setFormErr] = useState<string | null>(null);

  const [annForm, setAnnForm] = useState<{
    title: string;
    category: AnnouncementCategory;
    content: string;
    targetRole: 'all' | UserRole;
    isPinned: boolean;
  }>({
    title: '',
    category: 'hr_info',
    content: '',
    targetRole: 'all',
    isPinned: false,
  });

  const canManageComms = can('communications.manage');

  const filteredNotifications = useMemo(() => {
    if (notifFilter === 'unread') {
      return notifications.filter((n) => !n.isRead);
    }
    return notifications;
  }, [notifications, notifFilter]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount) return;
    setFormErr(null);

    const parsed = announcementSchema.safeParse(annForm);
    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || 'Periksa kembali isi pengumuman.');
      return;
    }

    setBusy(true);
    try {
      if (editingAnn) {
        await updateAnnouncement({
          announcementId: editingAnn.id,
          expectedVersion: editingAnn.version,
          patch: {
            title: parsed.data.title,
            category: parsed.data.category,
            content: parsed.data.content,
            targetRole: parsed.data.targetRole,
            isPinned: parsed.data.isPinned,
          },
        });
        setNotice(`Pengumuman "${parsed.data.title}" berhasil diperbarui.`);
      } else {
        await publishAnnouncement({
          title: parsed.data.title,
          category: parsed.data.category,
          content: parsed.data.content,
          targetRole: parsed.data.targetRole,
          isPinned: parsed.data.isPinned,
          employees,
          actor: {
            uid: userAccount.uid,
            email: userAccount.email,
            displayName: userAccount.displayName,
            role: userAccount.role,
          },
        });
        setNotice('Pengumuman perusahaan diterbitkan dan notifikasi dikirim ke karyawan.');
      }
      setShowNewAnn(false);
      setEditingAnn(null);
      setAnnForm({
        title: '',
        category: 'hr_info',
        content: '',
        targetRole: 'all',
        isPinned: false,
      });
    } catch (err) {
      setFormErr(
        err instanceof ApiConflictError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal menyimpan pengumuman.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePin = async (ann: Announcement) => {
    if (!canManageComms) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateAnnouncement({
        announcementId: ann.id,
        expectedVersion: ann.version,
        patch: { isPinned: !ann.isPinned },
      });
      setNotice(
        ann.isPinned
          ? `Sematkan pada "${ann.title}" dilepas.`
          : `Pengumuman "${ann.title}" disematkan di atas.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status pin pengumuman.');
    } finally {
      setBusy(false);
    }
  };

  const executeSendReminder = async () => {
    if (!userAccount || reminderMsg.trim().length < 5) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const sent = await sendAttendanceReminderBatch({
        employees,
        message: reminderMsg.trim(),
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setNotice(`Pengingat presensi berhasil dikirim ke ${sent} karyawan aktif.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pengingat presensi.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || reminderMsg.trim().length < 5) return;
    setConfirmReminderOpen(true);
  };

  const handleMarkAllRead = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const marked = await markAllNotificationsRead();
      setNotice(
        marked > 0
          ? `${marked} notifikasi ditandai sudah dibaca.`
          : 'Seluruh notifikasi sudah terbaca.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menandai semua notifikasi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <FeedbackBanner variant="error" message={errorMsg} onClose={() => setErrorMsg(null)} />
      )}
      {notice && (
        <FeedbackBanner variant="success" message={notice} onClose={() => setNotice(null)} />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Papan Pengumuman & Informasi HR
              </h2>
              <p className="text-xs text-slate-500">
                Kebijakan perusahaan, agenda kantor, dan edaran resmi ({announcements.length} item)
              </p>
            </div>
            {canManageComms && (
              <button
                type="button"
                onClick={() => {
                  setEditingAnn(null);
                  setFormErr(null);
                  setAnnForm({
                    title: '',
                    category: 'hr_info',
                    content: '',
                    targetRole: 'all',
                    isPinned: false,
                  });
                  setShowNewAnn(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Megaphone className="h-4 w-4" />
                <span>Terbitkan Pengumuman</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {announcements.map((ann) => (
              <article key={ann.id} className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
                    {ann.isPinned && <Pin className="h-3.5 w-3.5 text-amber-600" />}
                    <span>{ANNOUNCEMENT_CATEGORY_LABELS[ann.category]}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">
                      Target: {ann.targetRole === 'all' ? 'Semua Karyawan' : ROLE_LABELS[ann.targetRole]}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500">Oleh {ann.publishedByName}</span>
                    {canManageComms && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTogglePin(ann)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Pin className="h-3 w-3 text-amber-600" />
                          <span>{ann.isPinned ? 'Lepas Pin' : 'Sematkan'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAnn(ann);
                            setFormErr(null);
                            setAnnForm({
                              title: ann.title,
                              category: ann.category,
                              content: ann.content,
                              targetRole: ann.targetRole,
                              isPinned: ann.isPinned,
                            });
                            setShowNewAnn(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAnn(ann)}
                          aria-label={`Hapus pengumuman ${ann.title}`}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <h3 className="mt-2 text-base font-bold text-slate-900">{ann.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{ann.content}</p>
              </article>
            ))}

            {announcements.length === 0 && (
              <EmptyState
                icon={<Megaphone className="h-5 w-5" />}
                title="Belum ada pengumuman"
                description="Terbitkan pengumuman perusahaan untuk menyebarkan informasi resmi kepada karyawan."
              />
            )}
          </div>
        </section>

        <div className="space-y-6 lg:col-span-5">
          {canManageComms && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">
                Kirim Pengingat Presensi Massal
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Kirim notifikasi pengingat check-in presensi ke seluruh karyawan berstatus aktif.
              </p>
              <form onSubmit={handleSendReminder} className="mt-3 space-y-3">
                <textarea
                  rows={2}
                  required
                  value={reminderMsg}
                  onChange={(e) => setReminderMsg(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5 text-blue-700" />
                  <span>{busy ? 'Mengirim...' : 'Kirim Pengingat Sekarang'}</span>
                </button>
              </form>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Pusat Notifikasi ({unreadNotificationsCount} belum dibaca)
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {unreadNotificationsCount > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleMarkAllRead()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <CheckCheck className="h-3 w-3 text-blue-700" />
                    <span>Tandai Semua</span>
                  </button>
                )}
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setNotifFilter('all')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      notifFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifFilter('unread')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      notifFilter === 'unread'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Belum Dibaca
                  </button>
                </div>
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[480px] overflow-y-auto">
              {filteredNotifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`p-4 transition-colors ${notif.isRead ? 'bg-white' : 'bg-blue-50/40'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-semibold text-blue-700">
                      {NOTIFICATION_TYPE_LABELS[notif.type]}
                    </span>
                    {!notif.isRead && (
                      <button
                        type="button"
                        onClick={() =>
                          void markNotificationRead(notif.id).catch((err) =>
                            setErrorMsg(
                              err instanceof Error
                                ? err.message
                                : 'Gagal menandai notifikasi dibaca.',
                            ),
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>Tandai Dibaca</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{notif.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{notif.message}</p>
                </div>
              ))}
              {filteredNotifications.length === 0 && (
                <EmptyState
                  icon={<Bell className="h-5 w-5" />}
                  title="Tidak ada notifikasi"
                  description="Belum ada notifikasi pada kategori yang dipilih."
                />
              )}
            </div>
          </section>
        </div>
      </div>

      {showNewAnn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handlePublish(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingAnn
                  ? 'Edit Pengumuman Perusahaan'
                  : 'Terbitkan Pengumuman Perusahaan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewAnn(false);
                  setEditingAnn(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formErr && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formErr}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Judul Pengumuman</label>
                <input
                  required
                  value={annForm.title}
                  onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                  placeholder="Contoh: Jadwal Cuti Bersama Akhir Tahun"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kategori</label>
                  <select
                    value={annForm.category}
                    onChange={(e) =>
                      setAnnForm({ ...annForm, category: e.target.value as AnnouncementCategory })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    {(Object.keys(ANNOUNCEMENT_CATEGORY_LABELS) as AnnouncementCategory[]).map(
                      (c) => (
                        <option key={c} value={c}>
                          {ANNOUNCEMENT_CATEGORY_LABELS[c]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Target Penerima</label>
                  <select
                    value={annForm.targetRole}
                    onChange={(e) =>
                      setAnnForm({ ...annForm, targetRole: e.target.value as 'all' | UserRole })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="all">Semua Karyawan</option>
                    {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Isi Pengumuman</label>
                <textarea
                  rows={4}
                  required
                  value={annForm.content}
                  onChange={(e) => setAnnForm({ ...annForm, content: e.target.value })}
                  placeholder="Tulis detail informasi resmi untuk seluruh karyawan..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={annForm.isPinned}
                  onChange={(e) => setAnnForm({ ...annForm, isPinned: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Sematkan di bagian atas papan pengumuman</span>
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => {
                  setShowNewAnn(false);
                  setEditingAnn(null);
                }}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {busy
                  ? 'Menyimpan...'
                  : editingAnn
                    ? 'Simpan Perubahan'
                    : 'Terbitkan Sekarang'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmReminderOpen}
        title="Kirim Pengingat Presensi Massal?"
        description="Notifikasi pengingat check-in presensi akan dikirim ke seluruh karyawan berstatus aktif saat ini."
        confirmLabel="Ya, Kirim Pengingat"
        loading={busy}
        onCancel={() => setConfirmReminderOpen(false)}
        onConfirm={async () => {
          setConfirmReminderOpen(false);
          await executeSendReminder();
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteAnn)}
        title="Hapus Pengumuman?"
        description={
          confirmDeleteAnn
            ? `Pengumuman "${confirmDeleteAnn.title}" akan dihapus secara real-time untuk seluruh pengguna.`
            : ''
        }
        confirmLabel="Ya, Hapus"
        variant="danger"
        loading={busy}
        onCancel={() => setConfirmDeleteAnn(null)}
        onConfirm={async () => {
          if (!confirmDeleteAnn) return;
          const target = confirmDeleteAnn;
          setConfirmDeleteAnn(null);
          setBusy(true);
          setErrorMsg(null);
          try {
            await deleteAnnouncement(target.id);
            setNotice(`Pengumuman "${target.title}" berhasil dihapus.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus pengumuman.');
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
};
