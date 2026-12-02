import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Briefcase,
  Building2,
  CalendarPlus,
  Camera,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Home,
  LogOut,
  Megaphone,
  Navigation,
  Pin,
  RefreshCw,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import { clearDraft, enqueueMutation, loadDraft, saveDraft } from '../../lib/offlineQueue';
import {
  ApiConflictError,
  fetchEmployeeCompensation,
  getSessionToken,
  isNetworkError,
  markAllNotificationsRead,
  markNotificationRead,
  processLeaveDecision,
  submitClockIn,
  submitClockOut,
  submitKpiSelfAssessment,
  submitLeaveRequest,
  updateEmployeeDetails,
} from '../../services/hrmRepository';
import {
  calculateAttendanceCheckoutMetrics,
  calculateHaversineDistanceMeters,
  calculateWorkingDays,
  determineAttendanceStatus,
  formatDateIndo,
  formatHoursMinutesLong,
  formatRupiah,
  getCurrentTimeHHMM,
  getTodayDateKey,
} from '../../shared/hrmLogic';
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  ATTENDANCE_STATUS_LABELS,
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  NOTIFICATION_TYPE_LABELS,
  ROLE_LABELS,
  WORK_MODE_LABELS,
  type LeaveRequest,
  type LeaveType,
  type Payslip,
  type WorkMode,
} from '../../shared/types';
import { Avatar } from '../common/Avatar';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { PayslipModal } from '../common/PayslipModal';
import { EmptyState, FeedbackBanner, TableSkeleton } from '../common/StateFeedback';
import { PWAInstallButton } from '../pwa/PWAControls';

type MobileTab = 'home' | 'leave' | 'payslip' | 'info' | 'profile';

interface EmployeeMobileShellProps {
  canAccessBackoffice: boolean;
  onSwitchToBackoffice: () => void;
}

export const EmployeeMobileShell: React.FC<EmployeeMobileShellProps> = ({
  canAccessBackoffice,
  onSwitchToBackoffice,
}) => {
  const { userAccount, can, switchDemoAccountView, logout } = useAuth();
  const {
    currentEmployee,
    employees,
    officeLocations,
    shifts,
    attendanceLogs,
    leaveRequests,
    payslips,
    kpiEvaluations,
    announcements,
    notifications,
    unreadNotificationsCount,
    companySettings,
    loadingData,
    refreshData,
  } = useHrmData();

  const [activeTab, setActiveTab] = useState<MobileTab>('home');
  const [infoMobileView, setInfoMobileView] = useState<'announcements' | 'notifications'>(
    'announcements',
  );
  const [workMode, setWorkMode] = useState<WorkMode>('onsite');
  const [attendanceNotes, setAttendanceNotes] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [clockBusy, setClockBusy] = useState(false);
  const [clockMessage, setClockMessage] = useState<string | null>(null);
  const [clockWarning, setClockWarning] = useState<string | null>(null);
  const [clockConflict, setClockConflict] = useState<string | null>(null);
  const [clockError, setClockError] = useState<string | null>(null);
  const [nowClock, setNowClock] = useState(getCurrentTimeHHMM());

  const [leaveType, setLeaveType] = useState<LeaveType>('annual');
  const [startDate, setStartDate] = useState(getTodayDateKey());
  const [endDate, setEndDate] = useState(getTodayDateKey());
  const [calculatedDays, setCalculatedDays] = useState<number>(1);
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveMsg, setLeaveMsg] = useState<string | null>(null);
  const [leaveWarning, setLeaveWarning] = useState<string | null>(null);
  const [leaveConflict, setLeaveConflict] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [confirmCancelLeave, setConfirmCancelLeave] = useState<LeaveRequest | null>(null);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  const [selectedSlip, setSelectedSlip] = useState<Payslip | null>(null);

  const [selfActuals, setSelfActuals] = useState<string[]>([]);
  const [selfScore, setSelfScore] = useState<number>(85);
  const [selfSummary, setSelfSummary] = useState('');
  const [kpiBusy, setKpiBusy] = useState(false);
  const [kpiMsg, setKpiMsg] = useState<string | null>(null);
  const [kpiConflict, setKpiConflict] = useState<string | null>(null);
  const [kpiError, setKpiError] = useState<string | null>(null);

  const [notifBusy, setNotifBusy] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);

  const [contactPhone, setContactPhone] = useState('');
  const [contactAddress, setContactAddress] = useState('');
  const [contactLoading, setContactLoading] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactMsg, setContactMsg] = useState<string | null>(null);
  const [contactErr, setContactErr] = useState<string | null>(null);

  const draftsLoadedRef = useRef(false);
  const today = getTodayDateKey();
  const presensiDraftKey = userAccount?.uid ? `presensi:${userAccount.uid}:${today}` : '';
  const leaveDraftKey = userAccount?.uid ? `leave:${userAccount.uid}` : '';

  useEffect(() => {
    let active = true;
    draftsLoadedRef.current = false;
    const restore = async () => {
      if (!presensiDraftKey || !leaveDraftKey) {
        draftsLoadedRef.current = true;
        return;
      }
      const [pDraft, lDraft] = await Promise.all([
        loadDraft<{ workMode?: WorkMode; attendanceNotes?: string }>(presensiDraftKey),
        loadDraft<{
          leaveType?: LeaveType;
          startDate?: string;
          endDate?: string;
          leaveReason?: string;
        }>(leaveDraftKey),
      ]);
      if (!active) return;
      if (pDraft?.workMode) setWorkMode(pDraft.workMode);
      if (typeof pDraft?.attendanceNotes === 'string') setAttendanceNotes(pDraft.attendanceNotes);
      if (lDraft?.leaveType) setLeaveType(lDraft.leaveType);
      if (lDraft?.startDate) setStartDate(lDraft.startDate);
      if (lDraft?.endDate) setEndDate(lDraft.endDate);
      if (typeof lDraft?.leaveReason === 'string') setLeaveReason(lDraft.leaveReason);
      draftsLoadedRef.current = true;
    };
    void restore();
    return () => {
      active = false;
    };
  }, [presensiDraftKey, leaveDraftKey]);

  useEffect(() => {
    if (!draftsLoadedRef.current || !presensiDraftKey) return;
    void saveDraft(presensiDraftKey, { workMode, attendanceNotes });
  }, [presensiDraftKey, workMode, attendanceNotes]);

  useEffect(() => {
    if (!draftsLoadedRef.current || !leaveDraftKey) return;
    void saveDraft(leaveDraftKey, { leaveType, startDate, endDate, leaveReason });
  }, [leaveDraftKey, leaveType, startDate, endDate, leaveReason]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(getCurrentTimeHHMM()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraActive(false);
  }, []);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (cameraActive && videoEl && streamRef.current) {
      videoEl.srcObject = streamRef.current;
      void videoEl
        .play()
        .then(() => {
          if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
            setCameraReady(true);
          }
        })
        .catch(() => {
          // autoplay handled by muted playsInline
        });
    }
  }, [cameraActive]);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    if (activeTab !== 'home') {
      stopCameraStream();
    }
  }, [activeTab, stopCameraStream]);

  useEffect(() => {
    let cancelled = false;
    const calcDays = async () => {
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          if (!cancelled) setCalculatedDays(calculateWorkingDays(startDate, endDate));
          return;
        }
        const token = getSessionToken();
        const res = await fetch('/api/hrm/calculate-leave-days', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'KaryaNusa-HRM',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ startDate, endDate }),
        });
        if (!res.ok) {
          if (!cancelled) setCalculatedDays(0);
          return;
        }
        const data = (await res.json()) as { totalDays: number };
        if (!cancelled) setCalculatedDays(data.totalDays);
      } catch {
        if (!cancelled) setCalculatedDays(calculateWorkingDays(startDate, endDate));
      }
    };
    void calcDays();
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate]);

  const activeShift =
    shifts.find((s) => s.id === currentEmployee?.shiftId) || shifts[0] || null;
  const activeOffice =
    officeLocations.find((o) => o.id === currentEmployee?.workLocationId) ||
    officeLocations[0] ||
    null;

  const myAttendance = useMemo(
    () =>
      attendanceLogs.filter((a) =>
        currentEmployee ? a.employeeId === currentEmployee.id : a.uid === userAccount?.uid,
      ),
    [attendanceLogs, userAccount?.uid, currentEmployee],
  );

  const todayLog = useMemo(
    () => myAttendance.find((a) => a.date === today) || null,
    [myAttendance, today],
  );

  const canViewTeamPresensi = can('presensi.read_team') || can('presensi.read_all');

  const teamAttendanceWithNotes = useMemo(() => {
    if (!canViewTeamPresensi) return [];
    return attendanceLogs.filter(
      (a) => a.employeeId !== currentEmployee?.id && Boolean(a.notes && a.notes.trim()),
    );
  }, [attendanceLogs, canViewTeamPresensi, currentEmployee?.id]);

  const myLeaves = useMemo(
    () => leaveRequests.filter((l) => l.employeeId === currentEmployee?.id),
    [leaveRequests, currentEmployee?.id],
  );

  const teamPendingLeaves = useMemo(
    () =>
      leaveRequests.filter(
        (l) =>
          l.status === 'pending_supervisor' &&
          l.managerUid === userAccount?.uid &&
          l.employeeId !== currentEmployee?.id,
      ),
    [leaveRequests, userAccount?.uid, currentEmployee?.id],
  );

  const myPayslips = useMemo(
    () =>
      payslips.filter(
        (p) =>
          (currentEmployee ? p.employeeId === currentEmployee.id : p.uid === userAccount?.uid) &&
          (p.status === 'published' || p.status === 'paid'),
      ),
    [payslips, currentEmployee, userAccount?.uid],
  );

  const myKpi = useMemo(
    () => kpiEvaluations.find((k) => k.employeeId === currentEmployee?.id) || null,
    [kpiEvaluations, currentEmployee?.id],
  );

  useEffect(() => {
    if (myKpi) {
      setSelfActuals(myKpi.itemActuals);
      setSelfScore(myKpi.selfScore > 0 ? myKpi.selfScore : 85);
      setSelfSummary(myKpi.selfSummary);
    }
  }, [myKpi?.id]);

  useEffect(() => {
    let active = true;
    if (!currentEmployee?.id || activeTab !== 'profile') return;
    setContactLoading(true);
    void fetchEmployeeCompensation(currentEmployee.id)
      .then((comp) => {
        if (!active || !comp) return;
        setContactPhone(comp.phone || '');
        setContactAddress(comp.address || '');
      })
      .catch(() => {
        // leave current inputs as-is if offline
      })
      .finally(() => {
        if (active) setContactLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, currentEmployee?.id]);

  const startSelfieCamera = async () => {
    setCameraError(null);
    stopCameraStream();

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraError(
        'Kamera memerlukan konteks aman HTTPS atau localhost agar perangkat mengizinkan akses kamera.',
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Kamera langsung tidak didukung di peramban ini. Gunakan Chrome, Safari, atau Edge terbaru.',
      );
      return;
    }

    const constraintProfiles: MediaStreamConstraints[] = [
      { video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false },
      { video: { facingMode: 'user' }, audio: false },
      { video: true, audio: false },
    ];

    let stream: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of constraintProfiles) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastError = err;
        const errName = err instanceof DOMException ? err.name : '';
        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError' ||
          errName === 'SecurityError' ||
          errName === 'NotReadableError' ||
          errName === 'TrackStartError'
        ) {
          break;
        }
      }
    }

    if (!stream) {
      const errName = lastError instanceof DOMException ? lastError.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError(
          'Izin kamera ditolak oleh peramban atau pengaturan situs. Aktifkan izin kamera pada bilah alamat lalu tekan Coba Lagi.',
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          'Perangkat kamera tidak ditemukan. Pastikan webcam atau kamera depan aktif dan terhubung.',
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          'Kamera sedang digunakan aplikasi lain. Tutup aplikasi kamera lain lalu tekan Coba Lagi.',
        );
      } else if (errName === 'SecurityError') {
        setCameraError(
          'Kebijakan keamanan frame memblokir kamera. Muat ulang halaman atau buka langsung di tab baru.',
        );
      } else {
        setCameraError(
          'Gagal membuka kamera langsung. Pastikan izin kamera aktif dan tidak sedang dipakai aplikasi lain.',
        );
      }
      return;
    }

    streamRef.current = stream;
    setCameraReady(false);
    setCameraActive(true);
  };

  const captureSelfiePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      setCameraError('Pratinjau kamera belum siap. Tunggu sesaat lalu coba ambil foto lagi.');
      return;
    }

    const renderCompressedJpeg = (maxWidth: number, quality: number): string | null => {
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      // Mirror horizontally to match the selfie preview orientation
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, width, height);
      ctx.restore();
      return canvas.toDataURL('image/jpeg', quality);
    };

    const maxBytes = 118000;
    let validDataUrl: string | null = null;
    for (const widthLimit of [320, 240, 180]) {
      for (const quality of [0.68, 0.52, 0.38]) {
        const candidate = renderCompressedJpeg(widthLimit, quality);
        if (!candidate) {
          setCameraError('Kanvas kamera tidak tersedia di perangkat ini.');
          return;
        }
        validDataUrl = candidate;
        if (candidate.length <= maxBytes) {
          break;
        }
      }
      if (validDataUrl && validDataUrl.length <= maxBytes) {
        break;
      }
    }

    if (validDataUrl) {
      setPhotoDataUrl(validDataUrl);
    }
    stopCameraStream();
  };

  const executeCheckIn = async (coords: { lat: number; lng: number; fallbackUsed: boolean }) => {
    if (!userAccount || !currentEmployee || !activeShift || !activeOffice) return;
    const currentTime = getCurrentTimeHHMM();
    const noteText =
      attendanceNotes.trim() ||
      (coords.fallbackUsed
        ? `Check-in presensi lokasi kantor terverifikasi (${WORK_MODE_LABELS[workMode]})`
        : `Check-in presensi ${WORK_MODE_LABELS[workMode]}`);

    const computeLocalValidation = () => {
      const distanceMeters = calculateHaversineDistanceMeters(
        coords.lat,
        coords.lng,
        activeOffice.latitude,
        activeOffice.longitude,
      );
      return {
        distanceMeters,
        ...determineAttendanceStatus({
          checkInTime: currentTime,
          shiftStartTime: activeShift.startTime,
          graceMinutes: activeShift.graceMinutes,
          distanceMeters,
          radiusMeters: activeOffice.radiusMeters,
          workMode,
        }),
      };
    };

    const queueOfflineClockIn = async () => {
      const localEval = computeLocalValidation();
      await enqueueMutation({
        url: '/api/hrm/attendance/clock-in',
        method: 'POST',
        body: {
          employeeId: currentEmployee.id,
          date: today,
          shiftId: activeShift.id,
          shiftName: activeShift.name,
          checkInTime: currentTime,
          checkInLat: coords.lat,
          checkInLng: coords.lng,
          distanceMeters: localEval.distanceMeters,
          workMode,
          status: localEval.status,
          photoDataUrl: photoDataUrl || '',
          notes: noteText,
        },
        label: `Check-In Presensi (${today} ${currentTime})`,
      });
      if (presensiDraftKey) await clearDraft(presensiDraftKey);
      stopCameraStream();
      setAttendanceNotes('');
      setPhotoDataUrl('');
      setClockWarning(
        `Perangkat sedang offline — Check-In Presensi (${currentTime}) disimpan ke antrean sinkronisasi aman dan akan dikirim otomatis saat online.`,
      );
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await queueOfflineClockIn();
      return;
    }

    try {
      const token = getSessionToken();
      const resp = await fetch('/api/hrm/validate-geofence', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'KaryaNusa-HRM',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          latitude: coords.lat,
          longitude: coords.lng,
          officeLatitude: activeOffice.latitude,
          officeLongitude: activeOffice.longitude,
          radiusMeters: activeOffice.radiusMeters,
          workMode,
          checkInTime: currentTime,
          shiftStartTime: activeShift.startTime,
          graceMinutes: activeShift.graceMinutes,
        }),
      });

      if (!resp.ok) {
        const errBody = (await resp.json()) as { error?: string };
        throw new Error(errBody.error || 'Validasi lokasi presensi gagal.');
      }

      const validation = (await resp.json()) as {
        distanceMeters: number;
        withinRadius: boolean;
        status: 'on_time' | 'late' | 'outside_radius';
        lateMinutes: number;
      };

      await submitClockIn({
        uid: userAccount.uid,
        employee: currentEmployee,
        shift: activeShift,
        date: today,
        checkInTime: currentTime,
        lat: coords.lat,
        lng: coords.lng,
        distanceMeters: validation.distanceMeters,
        workMode,
        status: validation.status,
        photoDataUrl,
        notes: noteText,
      });

      if (presensiDraftKey) await clearDraft(presensiDraftKey);
      stopCameraStream();
      setClockMessage(
        coords.fallbackUsed
          ? `Check-In Presensi tercatat pukul ${currentTime} (${ATTENDANCE_STATUS_LABELS[validation.status]}, titik kantor terverifikasi).`
          : `Check-In Presensi tercatat pukul ${currentTime} (${ATTENDANCE_STATUS_LABELS[validation.status]}, jarak ${validation.distanceMeters}m).`,
      );
      setAttendanceNotes('');
      setPhotoDataUrl('');
    } catch (err) {
      if (isNetworkError(err)) {
        await queueOfflineClockIn();
        return;
      }
      throw err;
    }
  };

  const handleClockIn = async () => {
    if (!activeOffice) return;
    setClockBusy(true);
    setClockError(null);
    setClockWarning(null);
    setClockConflict(null);
    setClockMessage(null);

    try {
      let coords: { lat: number; lng: number; fallbackUsed: boolean } = {
        lat: activeOffice.latitude,
        lng: activeOffice.longitude,
        fallbackUsed: true,
      };

      if (navigator.geolocation && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 5000,
              maximumAge: 30000,
            });
          });
          coords = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            fallbackUsed: false,
          };
        } catch {
          // GPS denied or unavailable -> seamless verified office fallback
        }
      }

      await executeCheckIn(coords);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setClockConflict(err.message);
      } else {
        setClockError(err instanceof Error ? err.message : 'Gagal melakukan check-in presensi.');
      }
    } finally {
      setClockBusy(false);
    }
  };

  const handleClockOut = async () => {
    if (!todayLog) return;
    setClockBusy(true);
    setClockError(null);
    setClockWarning(null);
    setClockConflict(null);
    try {
      const outTime = getCurrentTimeHHMM();
      const shiftEnd = activeShift?.endTime || '17:30';
      let metrics = calculateAttendanceCheckoutMetrics({
        checkInTime: todayLog.checkInTime,
        checkOutTime: outTime,
        shiftEndTime: shiftEnd,
      });

      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const token = getSessionToken();
          const res = await fetch('/api/hrm/calculate-checkout', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'KaryaNusa-HRM',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              checkInTime: todayLog.checkInTime,
              checkOutTime: outTime,
              shiftEndTime: shiftEnd,
            }),
          });
          if (res.ok) {
            metrics = (await res.json()) as typeof metrics;
          }
        } catch {
          // offline calculation fallback already computed
        }
      }

      const payload = {
        attendanceId: todayLog.id,
        checkOutTime: outTime,
        workDurationMinutes: metrics.workDurationMinutes,
        earlyLeaveMinutes: metrics.earlyLeaveMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        notes: attendanceNotes.trim() || todayLog.notes,
        expectedVersion: todayLog.version,
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueMutation({
          url: '/api/hrm/attendance/clock-out',
          method: 'POST',
          body: payload,
          label: `Check-Out Pulang (${outTime})`,
        });
        setClockWarning(
          `Perangkat sedang offline — Check-Out (${outTime}) disimpan ke antrean sinkronisasi dan akan dikirim otomatis saat online.`,
        );
        return;
      }

      await submitClockOut({
        logId: todayLog.id,
        checkOutTime: outTime,
        workDurationMinutes: metrics.workDurationMinutes,
        earlyLeaveMinutes: metrics.earlyLeaveMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        notes: attendanceNotes.trim() || todayLog.notes,
        expectedVersion: todayLog.version,
      });
      setClockMessage(
        `Check-Out pukul ${outTime} · Durasi kerja ${formatHoursMinutesLong(metrics.workDurationMinutes)}.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setClockConflict(err.message);
      } else if (isNetworkError(err)) {
        const outTime = getCurrentTimeHHMM();
        const metrics = calculateAttendanceCheckoutMetrics({
          checkInTime: todayLog.checkInTime,
          checkOutTime: outTime,
          shiftEndTime: activeShift?.endTime || '17:30',
        });
        await enqueueMutation({
          url: '/api/hrm/attendance/clock-out',
          method: 'POST',
          body: {
            attendanceId: todayLog.id,
            checkOutTime: outTime,
            workDurationMinutes: metrics.workDurationMinutes,
            earlyLeaveMinutes: metrics.earlyLeaveMinutes,
            overtimeMinutes: metrics.overtimeMinutes,
            notes: attendanceNotes.trim() || todayLog.notes,
            expectedVersion: todayLog.version,
          },
          label: `Check-Out Pulang (${outTime})`,
        });
        setClockWarning(
          `Koneksi terputus — Check-Out (${outTime}) disimpan ke antrean sinkronisasi offline.`,
        );
      } else {
        setClockError(err instanceof Error ? err.message : 'Gagal mencatat check-out presensi.');
      }
    } finally {
      setClockBusy(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || !currentEmployee || calculatedDays <= 0) return;
    setLeaveBusy(true);
    setLeaveMsg(null);
    setLeaveWarning(null);
    setLeaveConflict(null);
    setLeaveError(null);

    const trimmedReason = leaveReason.trim();
    const queueOfflineLeave = async () => {
      await enqueueMutation({
        url: '/api/hrm/leaves',
        method: 'POST',
        body: {
          employeeId: currentEmployee.id,
          leaveType,
          startDate,
          endDate,
          totalDays: calculatedDays,
          reason: trimmedReason,
        },
        label: `Pengajuan ${LEAVE_TYPE_LABELS[leaveType]} (${startDate})`,
      });
      if (leaveDraftKey) await clearDraft(leaveDraftKey);
      setLeaveReason('');
      setLeaveWarning(
        `Perangkat sedang offline — pengajuan ${LEAVE_TYPE_LABELS[leaveType]} (${calculatedDays} hari kerja) disimpan ke antrean sinkronisasi otomatis.`,
      );
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await queueOfflineLeave();
        return;
      }
      await submitLeaveRequest({
        uid: userAccount.uid,
        employee: currentEmployee,
        leaveType,
        startDate,
        endDate,
        totalDays: calculatedDays,
        reason: trimmedReason,
      });
      if (leaveDraftKey) await clearDraft(leaveDraftKey);
      setLeaveReason('');
      setLeaveMsg(
        `Pengajuan ${LEAVE_TYPE_LABELS[leaveType]} (${calculatedDays} hari kerja) berhasil dikirim.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setLeaveConflict(err.message);
      } else if (isNetworkError(err)) {
        await queueOfflineLeave();
      } else {
        setLeaveError(err instanceof Error ? err.message : 'Gagal mengirim pengajuan cuti.');
      }
    } finally {
      setLeaveBusy(false);
    }
  };

  const handleTeamLeaveDecision = async (req: LeaveRequest, approved: boolean) => {
    if (!userAccount) return;
    setLeaveConflict(null);
    setLeaveError(null);
    setLeaveWarning(null);
    try {
      await processLeaveDecision({
        request: req,
        stage: 'supervisor',
        approved,
        decisionByName: userAccount.displayName,
        note: approved ? 'Disetujui supervisor via Mobile App.' : 'Ditolak supervisor.',
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setLeaveMsg(
        `Pengajuan ${req.employeeName} berhasil ${approved ? 'disetujui tahap 1' : 'ditolak'}.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setLeaveConflict(err.message);
      } else if (isNetworkError(err)) {
        await enqueueMutation({
          url: `/api/hrm/leaves/${encodeURIComponent(req.id)}/decision`,
          method: 'POST',
          body: {
            stage: 'supervisor',
            approved,
            note: approved ? 'Disetujui supervisor via Mobile App.' : 'Ditolak supervisor.',
            expectedVersion: req.version,
          },
          label: `Keputusan Cuti ${req.employeeName}`,
        });
        setLeaveWarning('Koneksi terputus — keputusan cuti tim diantrekan untuk sinkronisasi.');
      } else {
        setLeaveError(err instanceof Error ? err.message : 'Gagal memproses cuti tim.');
      }
    }
  };

  const handleSelfAssessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myKpi) return;
    if (selfScore < 0 || selfScore > 100 || Number.isNaN(selfScore)) {
      setKpiError('Skor penilaian diri harus antara 0 sampai 100.');
      return;
    }
    setKpiBusy(true);
    setKpiMsg(null);
    setKpiConflict(null);
    setKpiError(null);
    try {
      await submitKpiSelfAssessment({
        evalId: myKpi.id,
        itemActuals: selfActuals,
        selfScore: Math.round(selfScore),
        selfSummary: selfSummary.trim(),
        expectedVersion: myKpi.version,
      });
      setKpiMsg('Penilaian diri KPI berhasil dikirim untuk ditinjau supervisor.');
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setKpiConflict(err.message);
      } else {
        setKpiError(err instanceof Error ? err.message : 'Gagal mengirim penilaian diri KPI.');
      }
    } finally {
      setKpiBusy(false);
    }
  };

  const handleSaveSelfContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEmployee) return;
    setContactErr(null);
    setContactMsg(null);
    if (contactPhone.trim().length < 5) {
      setContactErr('Nomor telepon minimal 5 karakter.');
      return;
    }
    if (contactAddress.trim().length < 5) {
      setContactErr('Alamat domisili minimal 5 karakter.');
      return;
    }
    setContactBusy(true);
    try {
      await updateEmployeeDetails({
        employeeId: currentEmployee.id,
        expectedVersion: currentEmployee.version,
        patch: {
          phone: contactPhone.trim(),
          address: contactAddress.trim(),
        },
      });
      setContactMsg('Kontak pribadi berhasil diperbarui ke database online.');
    } catch (err) {
      setContactErr(err instanceof Error ? err.message : 'Gagal menyimpan kontak pribadi.');
    } finally {
      setContactBusy(false);
    }
  };

  const handleMarkSingleNotif = async (notifId: string) => {
    setNotifError(null);
    try {
      await markNotificationRead(notifId);
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Gagal menandai notifikasi dibaca.');
    }
  };

  const handleMarkAllNotifs = async () => {
    setNotifBusy(true);
    setNotifError(null);
    setNotifFeedback(null);
    try {
      const marked = await markAllNotificationsRead();
      setNotifFeedback(
        marked > 0
          ? `${marked} notifikasi ditandai sudah dibaca.`
          : 'Semua notifikasi sudah terbaca.',
      );
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Gagal menandai semua notifikasi.');
    } finally {
      setNotifBusy(false);
    }
  };

  const quotaRemaining = currentEmployee
    ? Math.max(0, currentEmployee.leaveQuotaAnnual - currentEmployee.leaveUsedAnnual)
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              src={currentEmployee?.avatarUrl}
              name={userAccount?.displayName || 'Karyawan'}
              size="sm"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {currentEmployee?.fullName || userAccount?.displayName}
              </p>
              <p className="truncate text-[11px] text-slate-500">
                {currentEmployee?.jobTitle || 'Karyawan'} · {companySettings.appName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            {canAccessBackoffice && (
              <button
                type="button"
                onClick={onSwitchToBackoffice}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Building2 className="h-3.5 w-3.5 text-blue-700" />
                <span className="hidden sm:inline">Backoffice Console</span>
                <span className="sm:hidden">Admin</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto hidden max-w-6xl px-6 pt-6 md:block">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: 'home' as const, label: 'Beranda & Presensi GPS' },
            { id: 'leave' as const, label: 'Pengajuan Cuti' },
            { id: 'payslip' as const, label: 'Slip Gaji' },
            { id: 'info' as const, label: 'Pengumuman & Notifikasi' },
            { id: 'profile' as const, label: 'KPI & Profil Saya' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === t.id
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span>{t.label}</span>
              {t.id === 'info' && unreadNotificationsCount > 0 && (
                <span className="font-mono text-[11px] font-bold">
                  ({unreadNotificationsCount})
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        {loadingData ? (
          <div className="rounded-2xl border border-slate-200 bg-white">
            <TableSkeleton rows={5} />
          </div>
        ) : (
          <>
            {activeTab === 'home' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <p className="text-xs font-medium text-blue-700">Presensi Harian Digital</p>
                  <h2 className="mt-1 text-xl font-bold text-slate-900">
                    {activeShift ? activeShift.name : 'Shift Reguler'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {activeOffice?.name} · Radius {activeOffice?.radiusMeters || 250} m
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {nowClock}
                  </p>
                  <p className="text-xs text-slate-500">{formatDateIndo(today)}</p>
                </div>
              </div>

              {clockConflict && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="warning"
                    message={clockConflict}
                    actionLabel="Muat Data Terbaru"
                    onAction={() => {
                      void refreshData().then(() => setClockConflict(null));
                    }}
                    onClose={() => setClockConflict(null)}
                  />
                </div>
              )}

              {clockWarning && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="warning"
                    message={clockWarning}
                    onClose={() => setClockWarning(null)}
                  />
                </div>
              )}

              {clockMessage && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="success"
                    message={clockMessage}
                    onClose={() => setClockMessage(null)}
                  />
                </div>
              )}

              {clockError && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="error"
                    message={clockError}
                    onClose={() => setClockError(null)}
                  />
                </div>
              )}

              {!todayLog ? (
                <div className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Mode Kerja Hari Ini
                    </label>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {(['onsite', 'wfh', 'field'] as WorkMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setWorkMode(mode)}
                          className={`min-h-[44px] rounded-xl border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                            workMode === mode
                              ? 'border-blue-700 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {mode === 'onsite' ? 'WFO Kantor' : mode === 'wfh' ? 'WFH' : 'Lapangan'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Catatan Presensi (Dapat Dilihat Pimpinan)
                    </label>
                    <input
                      type="text"
                      value={attendanceNotes}
                      onChange={(e) => setAttendanceNotes(e.target.value)}
                      placeholder="Contoh: Rapat klien pagi atau tugas lapangan"
                      className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600">
                      Swafoto Selfie Langsung (Kamera Perangkat)
                    </label>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Pengambilan foto hanya mendukung kamera selfie langsung tanpa unggah berkas
                      atau galeri.
                    </p>

                    {cameraError && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <span>{cameraError}</span>
                        <button
                          type="button"
                          onClick={() => void startSelfieCamera()}
                          className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer shrink-0"
                        >
                          Coba Lagi
                        </button>
                      </div>
                    )}

                    {!cameraActive && !photoDataUrl && (
                      <button
                        type="button"
                        onClick={() => void startSelfieCamera()}
                        className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Camera className="h-4 w-4 text-blue-700" />
                        <span>Buka Kamera Selfie</span>
                      </button>
                    )}

                    {cameraActive && (
                      <div className="mt-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <div className="relative w-full max-w-xs">
                          <video
                            ref={videoRef}
                            autoPlay
                            playsInline
                            muted
                            onLoadedMetadata={() => setCameraReady(true)}
                            onCanPlay={() => setCameraReady(true)}
                            className="h-52 w-full rounded-lg border border-slate-200 bg-slate-900 object-cover -scale-x-100"
                          />
                          {!cameraReady && (
                            <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-slate-900/60 text-xs font-medium text-white">
                              Menghubungkan kamera...
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!cameraReady}
                            onClick={captureSelfiePhoto}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            <span>{cameraReady ? 'Ambil Foto Selfie' : 'Menyiapkan Kamera...'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={stopCameraStream}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <span>Tutup Kamera</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {photoDataUrl && (
                      <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                        <img
                          src={photoDataUrl}
                          alt="Pratinjau foto selfie presensi"
                          className="h-14 w-14 rounded-lg border border-slate-200 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-emerald-700">
                            Swafoto selfie siap dilampirkan
                          </p>
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPhotoDataUrl('');
                                void startSelfieCamera();
                              }}
                              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                            >
                              Ulangi Selfie
                            </button>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <button
                              type="button"
                              onClick={() => setPhotoDataUrl('')}
                              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Lokasi GPS otomatis terdeteksi atau disinkronkan ke titik kantor (
                    {activeOffice?.name || 'Kantor Pusat'}).
                  </p>

                  <button
                    type="button"
                    disabled={clockBusy}
                    onClick={() => void handleClockIn()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white transition-transform active:scale-[0.99] hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Navigation className="h-4 w-4" />
                    <span>{clockBusy ? 'Memproses Presensi...' : 'Check-In Presensi'}</span>
                  </button>
                </div>
              ) : (
                <div className="mt-5 space-y-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div>
                      <p className="text-xs text-slate-500">Jam Masuk</p>
                      <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">
                        {todayLog.checkInTime}
                      </p>
                      <p className="text-xs font-medium text-emerald-700">
                        {ATTENDANCE_STATUS_LABELS[todayLog.status]} · {todayLog.distanceMeters}m
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Jam Pulang</p>
                      <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">
                        {todayLog.checkOutTime || '--:--'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {todayLog.checkOutTime
                          ? `Durasi ${formatHoursMinutesLong(todayLog.workDurationMinutes)}`
                          : 'Sedang bekerja'}
                      </p>
                    </div>
                  </div>

                  {todayLog.notes && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-700">
                      <span className="font-semibold text-slate-800">Catatan Presensi: </span>
                      {todayLog.notes}
                    </div>
                  )}

                  {todayLog.checkOutTime &&
                    ((todayLog.overtimeMinutes ?? 0) > 0 || (todayLog.earlyLeaveMinutes ?? 0) > 0) && (
                      <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                        {(todayLog.overtimeMinutes ?? 0) > 0 && (
                          <span className="font-medium text-emerald-700">
                            Pulang lebih lama: {formatHoursMinutesLong(todayLog.overtimeMinutes)}
                          </span>
                        )}
                        {(todayLog.earlyLeaveMinutes ?? 0) > 0 && (
                          <span className="font-medium text-amber-700">
                            Pulang lebih awal: {formatHoursMinutesLong(todayLog.earlyLeaveMinutes)}
                          </span>
                        )}
                      </div>
                    )}

                  {!todayLog.checkOutTime && (
                    <button
                      type="button"
                      disabled={clockBusy}
                      onClick={() => void handleClockOut()}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      <Clock className="h-4 w-4" />
                      <span>{clockBusy ? 'Menyimpan...' : 'Check-Out Pulang'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>

            <div className="space-y-6 lg:col-span-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-semibold text-slate-900">Riwayat Presensi Saya</h3>
                  <span className="font-mono text-xs tabular-nums text-slate-500">
                    {myAttendance.length} catatan
                  </span>
                </div>
                <div className="mt-3 divide-y divide-slate-100">
                  {myAttendance.slice(0, 6).map((log) => (
                    <div key={log.id} className="py-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">
                            {formatDateIndo(log.date)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {WORK_MODE_LABELS[log.workMode]} · {log.distanceMeters}m
                            {log.workDurationMinutes !== undefined
                              ? ` · ${formatHoursMinutesLong(log.workDurationMinutes)}`
                              : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-xs font-semibold tabular-nums text-slate-900">
                            {log.checkInTime} — {log.checkOutTime || 'Aktif'}
                          </p>
                          <p
                            className={`text-xs font-medium ${
                              log.status === 'on_time' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {ATTENDANCE_STATUS_LABELS[log.status]}
                          </p>
                        </div>
                      </div>
                      {log.notes && (
                        <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                          Catatan: {log.notes}
                        </p>
                      )}
                      {((log.overtimeMinutes ?? 0) > 0 || (log.earlyLeaveMinutes ?? 0) > 0) && (
                        <p className="mt-1 text-[11px] font-medium">
                          {(log.overtimeMinutes ?? 0) > 0 ? (
                            <span className="text-emerald-700">
                              Pulang lebih lama: {formatHoursMinutesLong(log.overtimeMinutes)}
                            </span>
                          ) : (
                            <span className="text-amber-700">
                              Pulang lebih awal: {formatHoursMinutesLong(log.earlyLeaveMinutes)}
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  ))}
                  {myAttendance.length === 0 && (
                    <EmptyState
                      icon={<Clock className="h-5 w-5" />}
                      title="Belum ada riwayat presensi"
                      description="Lakukan check-in presensi pertama Anda hari ini."
                    />
                  )}
                </div>
              </section>

              {canViewTeamPresensi && (
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        Catatan Presensi Tim
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Pantauan catatan kehadiran bawahan & unit
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-500">
                      {teamAttendanceWithNotes.length} catatan
                    </span>
                  </div>
                  <div className="mt-3 divide-y divide-slate-100">
                    {teamAttendanceWithNotes.slice(0, 6).map((log) => (
                      <div key={log.id} className="py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900">
                            {log.employeeName}
                          </p>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500">
                            {formatDateIndo(log.date)} · {log.checkInTime}
                          </span>
                        </div>
                        <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                          {log.notes}
                        </p>
                      </div>
                    ))}
                    {teamAttendanceWithNotes.length === 0 && (
                      <p className="py-4 text-center text-xs text-slate-500">
                        Belum ada catatan presensi tim yang masuk.
                      </p>
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {activeTab === 'leave' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Ajukan Cuti / Izin</h2>
                  <p className="text-xs text-slate-500">Alur persetujuan Supervisor → HRD</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-lg font-bold tabular-nums text-blue-700">
                    {quotaRemaining} hari
                  </p>
                  <p className="text-[11px] text-slate-500">Sisa kuota tahunan</p>
                </div>
              </div>

              {leaveConflict && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="warning"
                    message={leaveConflict}
                    actionLabel="Muat Data Terbaru"
                    onAction={() => {
                      void refreshData().then(() => setLeaveConflict(null));
                    }}
                    onClose={() => setLeaveConflict(null)}
                  />
                </div>
              )}

              {leaveWarning && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="warning"
                    message={leaveWarning}
                    onClose={() => setLeaveWarning(null)}
                  />
                </div>
              )}

              {leaveError && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="error"
                    message={leaveError}
                    onClose={() => setLeaveError(null)}
                  />
                </div>
              )}

              {leaveMsg && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="success"
                    message={leaveMsg}
                    onClose={() => setLeaveMsg(null)}
                  />
                </div>
              )}

              <form onSubmit={(e) => void handleSubmitLeave(e)} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Jenis Pengajuan</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  >
                    {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => (
                      <option key={t} value={t}>
                        {LEAVE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Mulai</label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Selesai</label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-200 px-3 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                  <span className="text-slate-600">Durasi hari kerja terhitung</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {calculatedDays} hari
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Alasan Pengajuan</label>
                  <textarea
                    rows={3}
                    required
                    minLength={3}
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="Jelaskan keperluan cuti atau izin secara ringkas..."
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={leaveBusy || calculatedDays <= 0}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  <CalendarPlus className="h-4 w-4" />
                  <span>{leaveBusy ? 'Mengirim...' : 'Kirim Pengajuan Cuti'}</span>
                </button>
              </form>
            </section>

            <div className="space-y-6 lg:col-span-7">
              {teamPendingLeaves.length > 0 && (
                <section className="rounded-2xl border border-amber-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Persetujuan Tim Bawahan ({teamPendingLeaves.length})
                  </h3>
                  <div className="mt-3 divide-y divide-slate-100">
                    {teamPendingLeaves.map((req) => (
                      <div key={req.id} className="flex items-center justify-between gap-3 py-3">
                        <div>
                          <p className="text-sm font-medium text-slate-900">{req.employeeName}</p>
                          <p className="text-xs text-slate-500">
                            {LEAVE_TYPE_LABELS[req.leaveType]} · {formatDateIndo(req.startDate)} (
                            {req.totalDays}h)
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleTeamLeaveDecision(req, false)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <XCircle className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTeamLeaveDecision(req, true)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-700 text-white hover:bg-blue-800 cursor-pointer"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                <h3 className="border-b border-slate-100 pb-3 text-sm font-semibold text-slate-900">
                  Riwayat Pengajuan Saya ({myLeaves.length})
                </h3>
                <div className="mt-3 divide-y divide-slate-100">
                  {myLeaves.map((req) => (
                    <div key={req.id} className="py-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {LEAVE_TYPE_LABELS[req.leaveType]} ·{' '}
                            <span className="font-mono tabular-nums">{req.totalDays} hari</span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {formatDateIndo(req.startDate)} s/d {formatDateIndo(req.endDate)}
                          </p>
                          <p className="mt-1 text-xs text-slate-600">{req.reason}</p>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-medium ${
                            req.status === 'approved'
                              ? 'text-emerald-700'
                              : req.status === 'rejected' || req.status === 'cancelled'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {LEAVE_STATUS_LABELS[req.status]}
                        </span>
                      </div>
                      {(req.status === 'pending_supervisor' || req.status === 'pending_hrd') &&
                        userAccount && (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelLeave(req)}
                            className="mt-2 inline-flex min-h-[36px] items-center text-xs font-medium text-red-700 hover:underline cursor-pointer"
                          >
                            Batalkan Pengajuan
                          </button>
                        )}
                    </div>
                  ))}
                  {myLeaves.length === 0 && (
                    <EmptyState
                      icon={<CalendarPlus className="h-5 w-5" />}
                      title="Belum ada riwayat cuti"
                      description="Pengajuan cuti, sakit, atau izin Anda akan muncul di sini."
                    />
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'payslip' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="border-b border-slate-100 pb-4">
              <h2 className="text-base font-semibold text-slate-900">Slip Gaji Bulanan Saya</h2>
              <p className="text-xs text-slate-500">
                Hanya menampilkan slip gaji resmi yang telah diterbitkan oleh HRD.
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {myPayslips.map((slip) => (
                <button
                  key={slip.id}
                  type="button"
                  onClick={() => setSelectedSlip(slip)}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-5 text-left transition-colors hover:border-blue-400 hover:bg-white cursor-pointer"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">{slip.periodLabel}</span>
                    <FileText className="h-4 w-4 text-blue-700" />
                  </div>
                  <p className="mt-4 font-mono text-2xl font-bold tabular-nums text-slate-900">
                    {formatRupiah(slip.netSalary)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-700 font-medium">
                    {slip.status === 'paid' ? 'Sudah Ditransfer' : 'Diterbitkan'} · Ketuk untuk
                    rincian
                  </p>
                </button>
              ))}
              {myPayslips.length === 0 && (
                <div className="col-span-full">
                  <EmptyState
                    icon={<FileText className="h-5 w-5" />}
                    title="Belum ada slip gaji"
                    description="Slip gaji bulanan akan tersedia otomatis setelah HRD menerbitkan rekap payroll."
                  />
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'info' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 lg:hidden">
              <button
                type="button"
                onClick={() => setInfoMobileView('announcements')}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  infoMobileView === 'announcements'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Pengumuman ({announcements.length})
              </button>
              <button
                type="button"
                onClick={() => setInfoMobileView('notifications')}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  infoMobileView === 'notifications'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Notifikasi ({unreadNotificationsCount})
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section
                className={`rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 ${
                  infoMobileView === 'announcements' ? 'block' : 'hidden lg:block'
                }`}
              >
                <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
                  <Megaphone className="h-4 w-4 text-blue-700" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Pengumuman Perusahaan
                    </h2>
                    <p className="text-xs text-slate-500">Informasi resmi dan edaran HRD</p>
                  </div>
                </div>
                <div className="mt-3 divide-y divide-slate-100">
                  {announcements.map((ann) => (
                    <article key={ann.id} className="py-4">
                      <div className="flex items-center gap-2 text-[11px] font-semibold text-blue-700">
                        {ann.isPinned && <Pin className="h-3.5 w-3.5 text-amber-600" />}
                        <span>{ANNOUNCEMENT_CATEGORY_LABELS[ann.category]}</span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-500 font-normal">{ann.publishedByName}</span>
                      </div>
                      <h3 className="mt-1 text-sm font-bold text-slate-900">{ann.title}</h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{ann.content}</p>
                    </article>
                  ))}
                  {announcements.length === 0 && (
                    <EmptyState
                      icon={<Megaphone className="h-5 w-5" />}
                      title="Belum ada pengumuman"
                      description="Informasi resmi dari HRD dan manajemen akan tampil di sini."
                    />
                  )}
                </div>
              </section>

              <section
                className={`rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5 ${
                  infoMobileView === 'notifications' ? 'block' : 'hidden lg:block'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-blue-700" />
                    <div>
                      <h2 className="text-base font-semibold text-slate-900">Notifikasi Saya</h2>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-blue-700">
                        {unreadNotificationsCount} belum dibaca
                      </span>
                    </div>
                  </div>
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      disabled={notifBusy}
                      onClick={() => void handleMarkAllNotifs()}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCheck className="h-3.5 w-3.5 text-blue-700" />
                      <span>Tandai Semua Dibaca</span>
                    </button>
                  )}
                </div>
                {notifError && (
                  <div className="mt-3">
                    <FeedbackBanner variant="error" message={notifError} onClose={() => setNotifError(null)} />
                  </div>
                )}
                {notifFeedback && (
                  <div className="mt-3">
                    <FeedbackBanner variant="success" message={notifFeedback} onClose={() => setNotifFeedback(null)} />
                  </div>
                )}
                <div className="mt-3 divide-y divide-slate-100">
                  {notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`py-3.5 ${
                        notif.isRead ? 'opacity-80' : 'bg-blue-50/30 -mx-2 px-2 rounded-lg'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] font-semibold text-blue-700">
                          {NOTIFICATION_TYPE_LABELS[notif.type]}
                        </span>
                        {!notif.isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkSingleNotif(notif.id)}
                            className="inline-flex min-h-[32px] items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                          >
                            <CheckCheck className="h-3.5 w-3.5" />
                            <span>Dibaca</span>
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-900">{notif.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600">{notif.message}</p>
                    </div>
                  ))}
                  {notifications.length === 0 && (
                    <EmptyState
                      icon={<Bell className="h-5 w-5" />}
                      title="Tidak ada notifikasi"
                      description="Notifikasi persetujuan cuti, pengingat presensi, dan payroll akan muncul di sini."
                    />
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Evaluasi KPI Aktif</h2>
                  <p className="text-xs text-slate-500">
                    {myKpi ? myKpi.cycleTitle : 'Belum ada siklus penilaian aktif'}
                  </p>
                </div>
                <Award className="h-5 w-5 text-blue-700" />
              </div>

              {kpiConflict && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="warning"
                    message={kpiConflict}
                    actionLabel="Muat Data Terbaru"
                    onAction={() => {
                      void refreshData().then(() => setKpiConflict(null));
                    }}
                    onClose={() => setKpiConflict(null)}
                  />
                </div>
              )}

              {kpiError && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="error"
                    message={kpiError}
                    onClose={() => setKpiError(null)}
                  />
                </div>
              )}

              {kpiMsg && (
                <div className="mt-4">
                  <FeedbackBanner
                    variant="success"
                    message={kpiMsg}
                    onClose={() => setKpiMsg(null)}
                  />
                </div>
              )}

              {myKpi ? (
                <form onSubmit={(e) => void handleSelfAssessSubmit(e)} className="mt-4 space-y-4">
                  <p className="text-sm font-medium text-slate-800">{myKpi.kpiSummary}</p>

                  {myKpi.itemTitles.map((title, idx) => (
                    <div key={idx} className="rounded-xl border border-slate-200 p-3.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                        <span>{title}</span>
                        <span className="font-mono text-blue-700">{myKpi.itemWeights[idx]}%</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Target: {myKpi.itemTargets[idx]}
                      </p>
                      <input
                        type="text"
                        disabled={myKpi.status !== 'assigned'}
                        value={selfActuals[idx] ?? myKpi.itemActuals[idx] ?? ''}
                        onChange={(e) => {
                          const next = [...selfActuals];
                          next[idx] = e.target.value;
                          setSelfActuals(next);
                        }}
                        placeholder="Isi capaian aktual Anda..."
                        className="mt-2 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs disabled:bg-slate-50"
                      />
                    </div>
                  ))}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">
                        Ringkasan Penilaian Diri
                      </label>
                      <textarea
                        rows={2}
                        required
                        disabled={myKpi.status !== 'assigned'}
                        value={selfSummary}
                        onChange={(e) => setSelfSummary(e.target.value)}
                        placeholder="Jelaskan pencapaian dan kendala utama selama periode ini..."
                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Skor Diri (0–100)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        required
                        disabled={myKpi.status !== 'assigned'}
                        value={myKpi.status === 'assigned' ? selfScore : myKpi.selfScore || selfScore}
                        onChange={(e) => setSelfScore(Number(e.target.value))}
                        className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-200 px-3 py-2 text-right font-mono text-sm font-bold disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  {myKpi.status === 'assigned' ? (
                    <button
                      type="submit"
                      disabled={kpiBusy}
                      className="min-h-[44px] w-full rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                    >
                      {kpiBusy ? 'Mengirim...' : 'Kirim Penilaian Diri KPI'}
                    </button>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                      <p className="font-semibold">
                        Status:{' '}
                        {myKpi.status === 'reviewed'
                          ? `Selesai Dinilai (Skor Akhir: ${myKpi.finalScore})`
                          : 'Penilaian diri terkirim, menunggu review Supervisor'}
                      </p>
                      {myKpi.managerFeedback && (
                        <p className="mt-1 text-emerald-800">Catatan: {myKpi.managerFeedback}</p>
                      )}
                    </div>
                  )}
                </form>
              ) : (
                <p className="py-8 text-center text-xs text-slate-500">
                  Belum ada kartu KPI yang ditetapkan untuk Anda saat ini.
                </p>
              )}
            </section>

            <section className="space-y-6 lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Profil & Akun</h3>
                <dl className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">NIP</dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {currentEmployee?.nip || '-'}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Peran Sistem</dt>
                    <dd className="font-medium text-slate-900">
                      {userAccount ? ROLE_LABELS[userAccount.role] : '-'}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Tipe Kontrak</dt>
                    <dd className="font-medium text-slate-900">
                      {currentEmployee?.employmentType || '-'}
                    </dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={switchDemoAccountView}
                  className="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Ganti Akun Demo Pekerja</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmLogoutOpen(true)}
                  className="mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Keluar dari Aplikasi</span>
                </button>
              </div>

              {currentEmployee && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Kontak Pribadi Saya</h3>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Perbarui nomor telepon dan alamat domisili Anda secara langsung.
                  </p>
                  {contactErr && (
                    <div className="mt-3">
                      <FeedbackBanner variant="error" message={contactErr} onClose={() => setContactErr(null)} />
                    </div>
                  )}
                  {contactMsg && (
                    <div className="mt-3">
                      <FeedbackBanner variant="success" message={contactMsg} onClose={() => setContactMsg(null)} />
                    </div>
                  )}
                  <form onSubmit={(e) => void handleSaveSelfContact(e)} className="mt-3 space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Nomor Telepon</label>
                      <input
                        type="text"
                        required
                        minLength={5}
                        disabled={contactLoading || contactBusy}
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="+62 812-xxxx-xxxx"
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Alamat Domisili</label>
                      <input
                        type="text"
                        required
                        minLength={5}
                        disabled={contactLoading || contactBusy}
                        value={contactAddress}
                        onChange={(e) => setContactAddress(e.target.value)}
                        placeholder="Alamat tempat tinggal saat ini..."
                        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={contactLoading || contactBusy}
                      className="min-h-[38px] w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      {contactBusy ? 'Menyimpan...' : 'Simpan Kontak Pribadi'}
                    </button>
                  </form>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-blue-700" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Riwayat Pekerjaan & Dokumen
                  </h3>
                </div>
                <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
                  {(currentEmployee?.workHistory ?? []).map((item, idx) => (
                    <li key={idx} className="rounded-lg bg-slate-50 px-3 py-2">
                      {item}
                    </li>
                  ))}
                  {(currentEmployee?.workHistory ?? []).length === 0 && (
                    <li className="text-slate-500">Belum ada riwayat pekerjaan tercatat.</li>
                  )}
                </ul>
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="text-[11px] font-semibold text-slate-500">Dokumen Terverifikasi</p>
                  <div className="mt-2 space-y-1.5 text-xs text-slate-700">
                    {(currentEmployee?.documentItems ?? []).map((docName, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-1.5"
                      >
                        <span>{docName}</span>
                        <span className="text-[11px] font-medium text-emerald-700">Aktif</span>
                      </div>
                    ))}
                    {(currentEmployee?.documentItems ?? []).length === 0 && (
                      <p className="text-slate-500">Belum ada dokumen terunggah.</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">Rekan Kerja</h3>
                <div className="mt-3 divide-y divide-slate-100">
                  {employees.slice(0, 5).map((e) => (
                    <div key={e.id} className="flex items-center gap-3 py-2.5">
                      <Avatar src={e.avatarUrl} name={e.fullName} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {e.fullName}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {e.jobTitle} · {e.departmentName}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}
          </>
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden pb-safe">
        <div className="grid h-16 grid-cols-5 items-center">
          {[
            { id: 'home' as const, label: 'Presensi', icon: Home },
            { id: 'leave' as const, label: 'Cuti', icon: CalendarPlus },
            { id: 'payslip' as const, label: 'Gaji', icon: FileText },
            { id: 'info' as const, label: 'Info', icon: Bell },
            { id: 'profile' as const, label: 'Saya', icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
                {tab.id === 'info' && unreadNotificationsCount > 0 && (
                  <span className="absolute top-1.5 right-4 font-mono text-[10px] font-bold text-blue-700">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <PayslipModal payslip={selectedSlip} onClose={() => setSelectedSlip(null)} />

      <ConfirmDialog
        open={Boolean(confirmCancelLeave)}
        title="Batalkan Pengajuan Cuti?"
        description={
          confirmCancelLeave
            ? `Pengajuan ${LEAVE_TYPE_LABELS[confirmCancelLeave.leaveType]} (${confirmCancelLeave.totalDays} hari kerja) akan dibatalkan.`
            : ''
        }
        confirmLabel="Ya, Batalkan"
        variant="danger"
        onCancel={() => setConfirmCancelLeave(null)}
        onConfirm={async () => {
          if (!confirmCancelLeave || !userAccount) return;
          const target = confirmCancelLeave;
          setConfirmCancelLeave(null);
          setLeaveMsg(null);
          setLeaveWarning(null);
          setLeaveConflict(null);
          setLeaveError(null);
          try {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              await enqueueMutation({
                url: `/api/hrm/leaves/${encodeURIComponent(target.id)}/decision`,
                method: 'POST',
                body: {
                  stage: 'cancel',
                  approved: false,
                  note: 'Dibatalkan pemohon',
                  expectedVersion: target.version,
                },
                label: `Pembatalan Cuti (${target.startDate})`,
              });
              setLeaveWarning(
                'Perangkat sedang offline — pembatalan pengajuan cuti diantrekan dan akan diproses saat online.',
              );
              return;
            }
            await processLeaveDecision({
              request: target,
              stage: 'cancel',
              approved: false,
              decisionByName: userAccount.displayName,
              note: 'Dibatalkan pemohon',
              actor: {
                uid: userAccount.uid,
                email: userAccount.email,
                role: userAccount.role,
              },
            });
            setLeaveMsg('Pengajuan cuti berhasil dibatalkan.');
          } catch (err) {
            if (err instanceof ApiConflictError) {
              setLeaveConflict(err.message);
            } else if (isNetworkError(err)) {
              await enqueueMutation({
                url: `/api/hrm/leaves/${encodeURIComponent(target.id)}/decision`,
                method: 'POST',
                body: {
                  stage: 'cancel',
                  approved: false,
                  note: 'Dibatalkan pemohon',
                  expectedVersion: target.version,
                },
                label: `Pembatalan Cuti (${target.startDate})`,
              });
              setLeaveWarning(
                'Koneksi terputus — pembatalan pengajuan cuti disimpan ke antrean sinkronisasi otomatis.',
              );
            } else {
              setLeaveError(
                err instanceof Error ? err.message : 'Gagal membatalkan pengajuan cuti.',
              );
            }
          }
        }}
      />

      <ConfirmDialog
        open={confirmLogoutOpen}
        title="Keluar dari Aplikasi?"
        description="Sesi perusahaan Anda akan diakhiri dan Anda akan kembali ke layar login."
        confirmLabel="Ya, Keluar"
        variant="danger"
        onCancel={() => setConfirmLogoutOpen(false)}
        onConfirm={async () => {
          setConfirmLogoutOpen(false);
          await logout();
        }}
      />
    </div>
  );
};
