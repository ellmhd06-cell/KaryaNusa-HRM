import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { checkFirestoreOnlineStatus } from '../lib/firebase';
import {
  listPendingMutations,
  loadSnapshotCache,
  saveSnapshotCache,
} from '../lib/offlineQueue';
import {
  subscribeCloudFirestoreSignals,
  syncSnapshotToCloudFirestore,
} from '../services/firestoreSync';
import {
  fetchBootstrapSnapshot,
  flushOfflineMutationQueue,
  isNetworkError,
  type BootstrapPayload,
} from '../services/hrmRepository';
import { useAuth } from './AuthContext';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type Announcement,
  type AppNotification,
  type AttendanceLog,
  type AuditLog,
  type CompanySettings,
  type Department,
  type Employee,
  type EmploymentContract,
  type KpiCycle,
  type KpiEvaluation,
  type LeaveBalanceRecord,
  type LeaveRequest,
  type LeaveTypeRecord,
  type OfficeLocation,
  type PayrollRun,
  type Payslip,
  type PermissionCode,
  type PermissionRecord,
  type Position,
  type RolePermissionMatrix,
  type Shift,
  type UserAccount,
} from '../shared/types';

interface HrmDataContextValue {
  departments: Department[];
  positions: Position[];
  employees: Employee[];
  employmentContracts: EmploymentContract[];
  officeLocations: OfficeLocation[];
  shifts: Shift[];
  attendanceLogs: AttendanceLog[];
  leaveTypes: LeaveTypeRecord[];
  leaveBalances: LeaveBalanceRecord[];
  leaveRequests: LeaveRequest[];
  payrollRuns: PayrollRun[];
  payslips: Payslip[];
  kpiCycles: KpiCycle[];
  kpiEvaluations: KpiEvaluation[];
  announcements: Announcement[];
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  usersList: UserAccount[];
  permissions: PermissionRecord[];
  userPermissions: PermissionCode[];
  rolePermissions: Partial<RolePermissionMatrix>;
  auditLogs: AuditLog[];
  companySettings: CompanySettings;
  currentEmployee: Employee | null;
  loadingData: boolean;
  dataError: string | null;
  firestoreOnline: boolean;
  realtimeConnected: boolean;
  pendingOfflineCount: number;
  conflictOfflineCount: number;
  syncingOffline: boolean;
  syncOfflineQueueNow: () => Promise<{ synced: number; conflicts: number; remaining: number }>;
  syncToFirestoreNow: () => Promise<number>;
  retryLoad: () => Promise<void>;
  refreshData: () => Promise<void>;
}

const DEFAULT_SETTINGS: CompanySettings = {
  id: 'company-default',
  companyName: 'PT KaryaNusa Teknologi',
  appName: 'KaryaNusa HRM',
  officeCity: 'Jakarta',
  defaultWorkHours: 8,
  lateDeductionPerIncident: 50000,
  overtimeRatePerHour: 75000,
  bpjsEmployeePercent: 2,
  pph21FlatPercent: 3.5,
  updatedByName: 'Fadel Pasha',
};

const HrmDataContext = createContext<HrmDataContextValue | null>(null);

export const HrmDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { userAccount, authReady, firebaseUserEmail } = useAuth();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employmentContracts, setEmploymentContracts] = useState<EmploymentContract[]>([]);
  const [officeLocations, setOfficeLocations] = useState<OfficeLocation[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeRecord[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [payslips, setPayslips] = useState<Payslip[]>([]);
  const [kpiCycles, setKpiCycles] = useState<KpiCycle[]>([]);
  const [kpiEvaluations, setKpiEvaluations] = useState<KpiEvaluation[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [permissions, setPermissions] = useState<PermissionRecord[]>([]);
  const [userPermissions, setUserPermissions] = useState<PermissionCode[]>([]);
  const [rolePermissions, setRolePermissions] = useState<Partial<RolePermissionMatrix>>(
    DEFAULT_ROLE_PERMISSIONS,
  );
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [companySettings, setCompanySettings] = useState<CompanySettings>(DEFAULT_SETTINGS);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [conflictOfflineCount, setConflictOfflineCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const latestSnapshotRef = useRef<BootstrapPayload | null>(null);

  const applySnapshot = useCallback((snap: BootstrapPayload) => {
    latestSnapshotRef.current = snap;
    setDepartments(snap.departments);
    setPositions(snap.positions);
    setEmployees(snap.employees);
    setEmploymentContracts(snap.employmentContracts);
    setOfficeLocations(snap.officeLocations);
    setShifts(snap.shifts);
    setAttendanceLogs(snap.attendanceLogs);
    setLeaveTypes(snap.leaveTypes);
    setLeaveBalances(snap.leaveBalances);
    setLeaveRequests(snap.leaveRequests);
    setPayrollRuns(snap.payrollRuns);
    setPayslips(snap.payslips);
    setKpiCycles(snap.kpiCycles);
    setKpiEvaluations(snap.kpiEvaluations);
    setAnnouncements(snap.announcements);
    setNotifications(snap.notifications);
    setUsersList(snap.usersList);
    setPermissions(snap.permissions);
    setUserPermissions(snap.userPermissions || []);
    setRolePermissions(snap.rolePermissions || DEFAULT_ROLE_PERMISSIONS);
    setAuditLogs(snap.auditLogs);
    setCompanySettings(snap.companySettings);
  }, []);

  const refreshQueueMetrics = useCallback(async () => {
    const items = await listPendingMutations();
    setPendingOfflineCount(items.filter((i) => i.status !== 'conflict').length);
    setConflictOfflineCount(items.filter((i) => i.status === 'conflict').length);
  }, []);

  const loadSnapshot = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoadingData(true);
      setDataError(null);
      try {
        const snap = await fetchBootstrapSnapshot();
        applySnapshot(snap);
        if (userAccount?.uid) {
          void saveSnapshotCache(userAccount.uid, snap);
        }
        if (
          firebaseUserEmail &&
          (userAccount?.role === 'super_admin' || userAccount?.role === 'hrd')
        ) {
          void syncSnapshotToCloudFirestore(snap).catch(() => undefined);
        }
      } catch (err) {
        if (isNetworkError(err) && userAccount?.uid) {
          const cached = await loadSnapshotCache<BootstrapPayload>(userAccount.uid);
          if (cached) {
            applySnapshot(cached);
          } else {
            setDataError('Koneksi terputus dan belum ada salinan data tersimpan di perangkat ini.');
          }
        } else {
          setDataError(
            err instanceof Error ? err.message : 'Gagal memuat data operasional dari server online.',
          );
        }
      } finally {
        setLoadingData(false);
      }
    },
    [applySnapshot, firebaseUserEmail, userAccount?.role, userAccount?.uid],
  );

  const syncOfflineQueueNow = useCallback(async () => {
    setSyncingOffline(true);
    try {
      const result = await flushOfflineMutationQueue();
      await refreshQueueMetrics();
      if (result.synced > 0) {
        await loadSnapshot(false);
      }
      return result;
    } finally {
      setSyncingOffline(false);
    }
  }, [loadSnapshot, refreshQueueMetrics]);

  const syncToFirestoreNow = useCallback(async () => {
    if (!latestSnapshotRef.current) return 0;
    return syncSnapshotToCloudFirestore(latestSnapshotRef.current);
  }, []);

  const retryLoad = useCallback(async () => {
    const status = await checkFirestoreOnlineStatus();
    setFirestoreOnline(status.reachable);
    await loadSnapshot(true);
  }, [loadSnapshot]);

  useEffect(() => {
    void refreshQueueMetrics();
    const handleQueueChanged = () => {
      void refreshQueueMetrics();
    };
    window.addEventListener('kn:offline-queue-changed', handleQueueChanged);
    return () => window.removeEventListener('kn:offline-queue-changed', handleQueueChanged);
  }, [refreshQueueMetrics]);

  useEffect(() => {
    let active = true;
    const verifyFirestore = async () => {
      const res = await checkFirestoreOnlineStatus();
      if (active) setFirestoreOnline(res.reachable);
    };
    void verifyFirestore();
    return () => {
      active = false;
    };
  }, [userAccount?.uid]);

  useEffect(() => {
    if (!authReady || !userAccount) {
      latestSnapshotRef.current = null;
      setDepartments([]);
      setPositions([]);
      setEmployees([]);
      setEmploymentContracts([]);
      setOfficeLocations([]);
      setShifts([]);
      setAttendanceLogs([]);
      setLeaveTypes([]);
      setLeaveBalances([]);
      setLeaveRequests([]);
      setPayrollRuns([]);
      setPayslips([]);
      setKpiCycles([]);
      setKpiEvaluations([]);
      setAnnouncements([]);
      setNotifications([]);
      setUsersList([]);
      setPermissions([]);
      setUserPermissions([]);
      setRolePermissions(DEFAULT_ROLE_PERMISSIONS);
      setAuditLogs([]);
      setDataError(null);
      setRealtimeConnected(false);
      setLoadingData(false);
      return;
    }

    void loadSnapshot(true);

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void syncOfflineQueueNow();
    }

    const handleOnline = () => {
      void checkFirestoreOnlineStatus().then((r) => setFirestoreOnline(r.reachable));
      void syncOfflineQueueNow();
    };
    window.addEventListener('online', handleOnline);

    let disposed = false;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const connectSse = () => {
      if (disposed || typeof EventSource === 'undefined') return;
      source = new EventSource('/api/hrm/events', { withCredentials: true });
      source.addEventListener('connected', () => {
        if (!disposed) setRealtimeConnected(true);
      });
      source.addEventListener('hrm_changed', () => {
        if (!disposed) void loadSnapshot(false);
      });
      source.addEventListener('session_revoked', (ev) => {
        if (disposed) return;
        let reason = 'Akun Anda telah dinonaktifkan oleh administrator.';
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as { reason?: string };
          if (payload?.reason) reason = payload.reason;
        } catch {
          // ignore
        }
        window.dispatchEvent(new CustomEvent('kn:session-revoked', { detail: reason }));
      });
      source.onerror = () => {
        if (disposed) return;
        setRealtimeConnected(false);
        source?.close();
        source = null;
        reconnectTimer = window.setTimeout(connectSse, 3000);
      };
    };

    connectSse();

    const firestoreUnsub = subscribeCloudFirestoreSignals(userAccount, () => {
      if (!disposed) void loadSnapshot(false);
    });

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      source?.close();
      firestoreUnsub();
      setRealtimeConnected(false);
    };
  }, [authReady, userAccount?.uid, userAccount?.role, firebaseUserEmail, loadSnapshot, syncOfflineQueueNow]);

  const currentEmployee = useMemo(() => {
    if (!userAccount) return null;
    return (
      employees.find((e) => e.id === userAccount.employeeId) ||
      employees.find((e) => e.uid === userAccount.uid) ||
      null
    );
  }, [employees, userAccount]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  return (
    <HrmDataContext.Provider
      value={{
        departments,
        positions,
        employees,
        employmentContracts,
        officeLocations,
        shifts,
        attendanceLogs,
        leaveTypes,
        leaveBalances,
        leaveRequests,
        payrollRuns,
        payslips,
        kpiCycles,
        kpiEvaluations,
        announcements,
        notifications,
        unreadNotificationsCount,
        usersList,
        permissions,
        userPermissions,
        rolePermissions,
        auditLogs,
        companySettings,
        currentEmployee,
        loadingData,
        dataError,
        firestoreOnline,
        realtimeConnected,
        pendingOfflineCount,
        conflictOfflineCount,
        syncingOffline,
        syncOfflineQueueNow,
        syncToFirestoreNow,
        retryLoad,
        refreshData: () => loadSnapshot(false),
      }}
    >
      {children}
    </HrmDataContext.Provider>
  );
};

export function useHrmData(): HrmDataContextValue {
  const ctx = useContext(HrmDataContext);
  if (!ctx) {
    throw new Error('useHrmData harus digunakan di dalam HrmDataProvider.');
  }
  return ctx;
}
