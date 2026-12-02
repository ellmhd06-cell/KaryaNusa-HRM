import React, { useMemo, useState } from 'react';
import { Camera, Clock, MapPin, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  ApiConflictError,
  createShift,
  deleteOfficeLocation,
  deleteShift,
  updateAttendanceLog,
  updateOfficeLocation,
  updateShift,
  upsertOfficeLocation,
} from '../../services/hrmRepository';
import { formatDateIndo, formatHoursMinutesLong } from '../../shared/hrmLogic';
import {
  ATTENDANCE_STATUS_LABELS,
  WORK_MODE_LABELS,
  type AttendanceLog,
  type AttendanceStatus,
  type OfficeLocation,
  type Shift,
} from '../../shared/types';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const AttendanceShiftModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const { attendanceLogs, officeLocations, shifts, refreshData } = useHrmData();

  const [tab, setTab] = useState<'logs' | 'geofence' | 'shifts'>('logs');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showAddLoc, setShowAddLoc] = useState(false);
  const [showAddShift, setShowAddShift] = useState(false);
  const [editingLog, setEditingLog] = useState<AttendanceLog | null>(null);
  const [editLogForm, setEditLogForm] = useState<{
    checkInTime: string;
    checkOutTime: string;
    status: AttendanceStatus;
    notes: string;
  }>({
    checkInTime: '08:00',
    checkOutTime: '17:00',
    status: 'on_time',
    notes: '',
  });
  const [photoPreview, setPhotoPreview] = useState<{ name: string; url: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingLoc, setEditingLoc] = useState<OfficeLocation | null>(null);
  const [deleteLocTarget, setDeleteLocTarget] = useState<OfficeLocation | null>(null);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<Shift | null>(null);

  const [locForm, setLocForm] = useState({
    name: '',
    address: '',
    latitude: -6.2246,
    longitude: 106.8097,
    radiusMeters: 250,
    isActive: true,
  });

  const [shiftForm, setShiftForm] = useState({
    name: '',
    code: '',
    startTime: '08:00',
    endTime: '17:00',
    graceMinutes: 15,
    workDaysLabel: 'Senin - Jumat',
  });

  const canManagePresensi = can('presensi.manage');

  const filteredLogs = useMemo(() => {
    if (statusFilter === 'all') return attendanceLogs;
    return attendanceLogs.filter((l) => l.status === statusFilter);
  }, [attendanceLogs, statusFilter]);

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount) return;
    setSaving(true);
    setErrorMsg(null);
    setConflictMsg(null);
    try {
      if (editingLoc) {
        await updateOfficeLocation({
          locationId: editingLoc.id,
          expectedVersion: editingLoc.version,
          patch: {
            name: locForm.name.trim(),
            address: locForm.address.trim(),
            latitude: Number(locForm.latitude),
            longitude: Number(locForm.longitude),
            radiusMeters: Number(locForm.radiusMeters),
            isActive: locForm.isActive,
          },
        });
        setNotice(`Titik geofence "${locForm.name.trim()}" berhasil diperbarui.`);
      } else {
        await upsertOfficeLocation({
          data: {
            name: locForm.name.trim(),
            address: locForm.address.trim(),
            latitude: Number(locForm.latitude),
            longitude: Number(locForm.longitude),
            radiusMeters: Number(locForm.radiusMeters),
            isActive: true,
          },
          actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
        });
        setNotice('Titik geofence kantor berhasil ditambahkan.');
      }
      setShowAddLoc(false);
      setEditingLoc(null);
      setLocForm({
        name: '',
        address: '',
        latitude: -6.2246,
        longitude: 106.8097,
        radiusMeters: 250,
        isActive: true,
      });
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan lokasi kantor.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLocationActive = async (loc: OfficeLocation) => {
    if (!canManagePresensi) return;
    setSaving(true);
    setErrorMsg(null);
    setConflictMsg(null);
    try {
      await updateOfficeLocation({
        locationId: loc.id,
        expectedVersion: loc.version,
        patch: { isActive: !loc.isActive },
      });
      setNotice(
        `Lokasi "${loc.name}" diubah menjadi ${!loc.isActive ? 'Aktif' : 'Nonaktif'}.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status lokasi.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount) return;
    setSaving(true);
    setErrorMsg(null);
    setConflictMsg(null);
    try {
      if (editingShift) {
        await updateShift({
          shiftId: editingShift.id,
          expectedVersion: editingShift.version,
          patch: {
            name: shiftForm.name.trim(),
            code: shiftForm.code.trim().toUpperCase(),
            startTime: shiftForm.startTime,
            endTime: shiftForm.endTime,
            graceMinutes: Number(shiftForm.graceMinutes),
            workDaysLabel: shiftForm.workDaysLabel.trim(),
          },
        });
        setNotice(`Jadwal shift "${shiftForm.name.trim()}" berhasil diperbarui.`);
      } else {
        await createShift({
          data: {
            name: shiftForm.name.trim(),
            code: shiftForm.code.trim().toUpperCase(),
            startTime: shiftForm.startTime,
            endTime: shiftForm.endTime,
            graceMinutes: Number(shiftForm.graceMinutes),
            workDaysLabel: shiftForm.workDaysLabel.trim(),
          },
          actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
        });
        setNotice('Jadwal shift baru berhasil disimpan.');
      }
      setShowAddShift(false);
      setEditingShift(null);
      setShiftForm({
        name: '',
        code: '',
        startTime: '08:00',
        endTime: '17:00',
        graceMinutes: 15,
        workDaysLabel: 'Senin - Jumat',
      });
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan shift kerja.');
      }
    } finally {
      setSaving(false);
    }
  };

  const openEditLog = (log: AttendanceLog) => {
    setConflictMsg(null);
    setErrorMsg(null);
    setEditingLog(log);
    setEditLogForm({
      checkInTime: log.checkInTime || '08:00',
      checkOutTime: log.checkOutTime || '',
      status: log.status,
      notes: log.notes || '',
    });
  };

  const handleSaveLogCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog) return;
    setSaving(true);
    setConflictMsg(null);
    setErrorMsg(null);
    try {
      await updateAttendanceLog({
        attendanceId: editingLog.id,
        checkInTime: editLogForm.checkInTime,
        checkOutTime: editLogForm.checkOutTime,
        status: editLogForm.status,
        notes: editLogForm.notes,
        expectedVersion: editingLog.version,
      });
      setNotice(
        `Catatan presensi ${editingLog.employeeName} (${formatDateIndo(editingLog.date)}) berhasil dikoreksi.`,
      );
      setEditingLog(null);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        const latest = err.latest as AttendanceLog | undefined;
        setConflictMsg(
          err.message ||
            'Catatan presensi ini baru diubah dari perangkat lain. Muat data terbaru untuk melanjutkan.',
        );
        if (latest && latest.id === editingLog.id) {
          setEditingLog(latest);
          setEditLogForm({
            checkInTime: latest.checkInTime || '08:00',
            checkOutTime: latest.checkOutTime || '',
            status: latest.status,
            notes: latest.notes || '',
          });
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan koreksi presensi.');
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
            void refreshData().then(() => {
              setConflictMsg(null);
            });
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
            onClick={() => setTab('logs')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'logs'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Log Presensi GPS
          </button>
          <button
            type="button"
            onClick={() => setTab('geofence')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'geofence'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lokasi Geofence ({officeLocations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('shifts')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'shifts'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jadwal Shift ({shifts.length})
          </button>
        </div>

        {canManagePresensi && tab === 'geofence' && (
          <button
            type="button"
            onClick={() => {
              setEditingLoc(null);
              setLocForm({
                name: '',
                address: '',
                latitude: -6.2246,
                longitude: 106.8097,
                radiusMeters: 250,
                isActive: true,
              });
              setShowAddLoc(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Lokasi Kantor</span>
          </button>
        )}

        {canManagePresensi && tab === 'shifts' && (
          <button
            type="button"
            onClick={() => {
              setEditingShift(null);
              setShiftForm({
                name: '',
                code: '',
                startTime: '08:00',
                endTime: '17:00',
                graceMinutes: 15,
                workDaysLabel: 'Senin - Jumat',
              });
              setShowAddShift(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Shift</span>
          </button>
        )}
      </div>

      {tab === 'logs' && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Catatan Presensi Terpusat ({filteredLogs.length})
            </h3>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="on_time">Tepat Waktu</option>
              <option value="late">Terlambat</option>
              <option value="outside_radius">Di Luar Radius</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Tanggal</th>
                  <th className="px-4 py-3">Karyawan</th>
                  <th className="px-4 py-3">Shift & Mode</th>
                  <th className="px-4 py-3">Masuk / Pulang</th>
                  <th className="px-4 py-3 text-right">Durasi & Keterangan Waktu</th>
                  <th className="px-4 py-3">Catatan Presensi</th>
                  <th className="px-4 py-3 text-right">Jarak & Foto Presensi</th>
                  <th className="px-4 py-3 text-right">Status</th>
                  {canManagePresensi && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateIndo(log.date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{log.employeeName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {log.shiftName} · {WORK_MODE_LABELS[log.workMode]}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-900 whitespace-nowrap">
                      {log.checkInTime} — {log.checkOutTime || 'Aktif'}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-mono tabular-nums text-slate-700">
                      <span>{formatHoursMinutesLong(log.workDurationMinutes)}</span>
                      {log.overtimeMinutes ? (
                        <p className="text-[11px] font-sans text-emerald-700">
                          Pulang lebih lama: {formatHoursMinutesLong(log.overtimeMinutes)}
                        </p>
                      ) : log.earlyLeaveMinutes ? (
                        <p className="text-[11px] font-sans text-amber-700">
                          Pulang lebih awal: {formatHoursMinutesLong(log.earlyLeaveMinutes)}
                        </p>
                      ) : null}
                    </td>
                    <td className="max-w-[240px] px-4 py-3 text-xs text-slate-600">
                      <p className="line-clamp-2" title={log.notes || ''}>
                        {log.notes ? log.notes : <span className="text-slate-400">Tidak ada catatan</span>}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2.5">
                        {log.photoDataUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPhotoPreview({ name: log.employeeName, url: log.photoDataUrl || '' })
                            }
                            title={`Lihat foto ukuran penuh (${log.employeeName})`}
                            className="group relative inline-flex shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-xs transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                          >
                            <img
                              src={log.photoDataUrl}
                              alt={`Foto presensi ${log.employeeName}`}
                              className="h-12 w-14 object-cover"
                            />
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-200 bg-slate-50 px-2 py-1 font-sans text-[10px] text-slate-400">
                            <Camera className="h-3 w-3" />
                            <span>Tanpa foto</span>
                          </span>
                        )}
                        <span className="font-mono text-xs tabular-nums text-slate-700">
                          {log.distanceMeters} m
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          log.status === 'on_time'
                            ? 'text-emerald-700'
                            : log.status === 'late'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {ATTENDANCE_STATUS_LABELS[log.status]}
                      </span>
                    </td>
                    {canManagePresensi && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditLog(log)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Koreksi</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td
                      colSpan={canManagePresensi ? 9 : 8}
                      className="px-5 py-10 text-center text-sm text-slate-500"
                    >
                      Belum ada data presensi pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'geofence' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {officeLocations.map((loc) => (
            <div key={loc.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">{loc.name}</h4>
                    <p className="mt-0.5 text-xs text-slate-500">{loc.address}</p>
                  </div>
                </div>
                <span
                  className={`text-xs font-medium ${
                    loc.isActive ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {loc.isActive ? 'Aktif' : 'Nonaktif'}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap gap-4 font-mono text-xs tabular-nums text-slate-600">
                  <span>Lat: {loc.latitude}</span>
                  <span>Lng: {loc.longitude}</span>
                  <span>Radius: {loc.radiusMeters} m</span>
                </div>
                {canManagePresensi && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleToggleLocationActive(loc)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Power className="h-3 w-3" />
                      <span>{loc.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLoc(loc);
                        setLocForm({
                          name: loc.name,
                          address: loc.address,
                          latitude: loc.latitude,
                          longitude: loc.longitude,
                          radiusMeters: loc.radiusMeters,
                          isActive: loc.isActive,
                        });
                        setShowAddLoc(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteLocTarget(loc)}
                      aria-label={`Hapus lokasi ${loc.name}`}
                      className="inline-flex items-center rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {officeLocations.length === 0 && (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white">
              <EmptyState
                icon={<MapPin className="h-5 w-5" />}
                title="Belum ada lokasi geofence"
                description="Tambahkan lokasi kantor agar radius presensi GPS dapat divalidasi."
              />
            </div>
          )}
        </div>
      )}

      {tab === 'shifts' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {shifts.map((shift) => (
            <div key={shift.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-mono text-xs font-semibold text-blue-700">{shift.code}</p>
                    <h4 className="mt-0.5 text-sm font-semibold text-slate-900">{shift.name}</h4>
                    <p className="mt-0.5 text-xs text-slate-500">{shift.workDaysLabel}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-bold tabular-nums text-slate-900">
                    {shift.startTime} — {shift.endTime}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Toleransi {shift.graceMinutes} menit
                  </p>
                </div>
              </div>
              {canManagePresensi && (
                <div className="mt-4 flex justify-end gap-1.5 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingShift(shift);
                      setShiftForm({
                        name: shift.name,
                        code: shift.code,
                        startTime: shift.startTime,
                        endTime: shift.endTime,
                        graceMinutes: shift.graceMinutes,
                        workDaysLabel: shift.workDaysLabel,
                      });
                      setShowAddShift(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteShiftTarget(shift)}
                    aria-label={`Hapus shift ${shift.name}`}
                    className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Hapus</span>
                  </button>
                </div>
              )}
            </div>
          ))}
          {shifts.length === 0 && (
            <div className="col-span-full rounded-xl border border-slate-200 bg-white">
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="Belum ada jadwal shift"
                description="Tambahkan jadwal shift kerja perusahaan di sini."
              />
            </div>
          )}
        </div>
      )}

      {showAddLoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSaveLocation(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingLoc ? `Edit Lokasi · ${editingLoc.name}` : 'Tambah Lokasi Geofence'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddLoc(false);
                  setEditingLoc(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Lokasi</label>
                <input
                  required
                  value={locForm.name}
                  onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                  placeholder="Contoh: Kantor Cabang Surabaya"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Alamat Lengkap</label>
                <input
                  required
                  value={locForm.address}
                  onChange={(e) => setLocForm({ ...locForm, address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Latitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={locForm.latitude}
                    onChange={(e) => setLocForm({ ...locForm, latitude: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Longitude</label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={locForm.longitude}
                    onChange={(e) => setLocForm({ ...locForm, longitude: Number(e.target.value) })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Radius (m)</label>
                  <input
                    type="number"
                    min={20}
                    max={10000}
                    required
                    value={locForm.radiusMeters}
                    onChange={(e) =>
                      setLocForm({ ...locForm, radiusMeters: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAddLoc(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Simpan Lokasi
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSaveShift(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingShift ? `Edit Shift · ${editingShift.code}` : 'Tambah Jadwal Shift'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddShift(false);
                  setEditingShift(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Nama Shift</label>
                  <input
                    required
                    value={shiftForm.name}
                    onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                    placeholder="Contoh: Shift Operasional"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kode</label>
                  <input
                    required
                    value={shiftForm.code}
                    onChange={(e) => setShiftForm({ ...shiftForm, code: e.target.value })}
                    placeholder="OPS-03"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jam Masuk</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.startTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jam Pulang</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.endTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Toleransi (m)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    required
                    value={shiftForm.graceMinutes}
                    onChange={(e) =>
                      setShiftForm({ ...shiftForm, graceMinutes: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Hari Kerja</label>
                <input
                  required
                  value={shiftForm.workDaysLabel}
                  onChange={(e) => setShiftForm({ ...shiftForm, workDaysLabel: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAddShift(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Simpan Shift
              </button>
            </div>
          </form>
        </div>
      )}

      {editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSaveLogCorrection(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Koreksi Catatan Presensi</h3>
                <p className="text-xs text-slate-500">
                  {editingLog.employeeName} · {formatDateIndo(editingLog.date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jam Masuk</label>
                  <input
                    type="time"
                    required
                    value={editLogForm.checkInTime}
                    onChange={(e) =>
                      setEditLogForm({ ...editLogForm, checkInTime: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jam Pulang</label>
                  <input
                    type="time"
                    value={editLogForm.checkOutTime}
                    onChange={(e) =>
                      setEditLogForm({ ...editLogForm, checkOutTime: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Status Kehadiran</label>
                <select
                  value={editLogForm.status}
                  onChange={(e) =>
                    setEditLogForm({
                      ...editLogForm,
                      status: e.target.value as AttendanceStatus,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="on_time">Tepat Waktu</option>
                  <option value="late">Terlambat</option>
                  <option value="outside_radius">Di Luar Radius</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Catatan Presensi</label>
                <textarea
                  rows={2}
                  value={editLogForm.notes}
                  onChange={(e) => setEditLogForm({ ...editLogForm, notes: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Koreksi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {photoPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Dokumentasi Presensi · {photoPreview.name}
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
              alt={`Dokumentasi presensi ${photoPreview.name}`}
              className="mt-3 max-h-80 w-full rounded-xl object-cover"
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteLocTarget)}
        title="Hapus Lokasi Geofence?"
        description={
          deleteLocTarget
            ? `Lokasi "${deleteLocTarget.name}" akan dihapus permanen. Pastikan tidak ada karyawan aktif yang terhubung ke lokasi ini.`
            : ''
        }
        confirmLabel="Ya, Hapus Lokasi"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteLocTarget(null)}
        onConfirm={async () => {
          if (!deleteLocTarget) return;
          const target = deleteLocTarget;
          setDeleteLocTarget(null);
          setSaving(true);
          try {
            await deleteOfficeLocation(target.id);
            setNotice(`Lokasi "${target.name}" berhasil dihapus.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus lokasi.');
          } finally {
            setSaving(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteShiftTarget)}
        title="Hapus Jadwal Shift?"
        description={
          deleteShiftTarget
            ? `Shift "${deleteShiftTarget.name}" (${deleteShiftTarget.code}) akan dihapus permanen.`
            : ''
        }
        confirmLabel="Ya, Hapus Shift"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteShiftTarget(null)}
        onConfirm={async () => {
          if (!deleteShiftTarget) return;
          const target = deleteShiftTarget;
          setDeleteShiftTarget(null);
          setSaving(true);
          try {
            await deleteShift(target.id);
            setNotice(`Shift "${target.name}" berhasil dihapus.`);
          } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus shift.');
          } finally {
            setSaving(false);
          }
        }}
      />
    </div>
  );
};
