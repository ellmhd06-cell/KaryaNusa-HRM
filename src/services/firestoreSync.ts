import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import type { BootstrapPayload } from './hrmRepository';
import type { UserAccount } from '../shared/types';

function cleanStr(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

/**
 * Ensures the authenticated Firebase user document exists in Cloud Firestore
 * while respecting strict firestore.rules validation.
 */
export async function ensureFirebaseUserProfile(userAccount: UserAccount | null): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return;

  const userRef = doc(db, 'users', fbUser.uid);
  try {
    const existing = await getDoc(userRef);
    if (!existing.exists()) {
      const email = fbUser.email || userAccount?.email || '';
      const isBootstrapAdmin = email === 'fadelmhdpasha@gmail.com';
      const role = isBootstrapAdmin ? 'super_admin' : 'employee';
      await setDoc(userRef, {
        uid: fbUser.uid,
        email,
        displayName: (fbUser.displayName || userAccount?.displayName || 'Pengguna').slice(0, 120),
        role,
        employeeId: userAccount?.employeeId || fbUser.uid.slice(0, 32),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${fbUser.uid}`);
  }
}

/**
 * Syncs core operational entities from the REST API snapshot to Cloud Firestore
 * when signed in as a verified HR Admin or Super Admin Firebase user.
 */
export async function syncSnapshotToCloudFirestore(snapshot: BootstrapPayload): Promise<number> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return 0;

  let syncedDocs = 0;

  try {
    // Sync Departments
    for (const dept of snapshot.departments.slice(0, 25)) {
      const ref = doc(db, 'departments', dept.id);
      const existing = await getDoc(ref);
      const payload = {
        name: cleanStr(dept.name, 'Departemen').slice(0, 100),
        code: cleanStr(dept.code, 'DEPT').slice(0, 24),
        divisionName: cleanStr(dept.divisionName, 'Divisi Operasional').slice(0, 100),
        headName: cleanStr(dept.headName, 'Pimpinan Unit').slice(0, 120),
        headUid: cleanStr(dept.headUid, '').slice(0, 128),
        description: cleanStr(dept.description, '').slice(0, 300),
        createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      syncedDocs += 1;
    }

    // Sync Office Locations
    for (const loc of snapshot.officeLocations.slice(0, 25)) {
      const ref = doc(db, 'officeLocations', loc.id);
      const existing = await getDoc(ref);
      await setDoc(ref, {
        name: cleanStr(loc.name, 'Kantor').slice(0, 100),
        address: cleanStr(loc.address, 'Jakarta').slice(0, 240),
        latitude: Number(loc.latitude),
        longitude: Number(loc.longitude),
        radiusMeters: Math.max(20, Math.min(10000, Number(loc.radiusMeters) || 250)),
        isActive: Boolean(loc.isActive),
        createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedDocs += 1;
    }

    // Sync Shifts
    for (const shift of snapshot.shifts.slice(0, 25)) {
      const ref = doc(db, 'shifts', shift.id);
      const existing = await getDoc(ref);
      await setDoc(ref, {
        name: cleanStr(shift.name, 'Shift').slice(0, 80),
        code: cleanStr(shift.code, 'SHF').slice(0, 20),
        startTime: cleanStr(shift.startTime, '08:00').slice(0, 5),
        endTime: cleanStr(shift.endTime, '17:00').slice(0, 5),
        graceMinutes: Math.max(0, Math.min(120, Number(shift.graceMinutes) || 15)),
        workDaysLabel: cleanStr(shift.workDaysLabel, 'Senin - Jumat').slice(0, 60),
        createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedDocs += 1;
    }

    // Sync Employees Directory
    for (const emp of snapshot.employees.slice(0, 40)) {
      const ref = doc(db, 'employees', emp.id);
      const existing = await getDoc(ref);
      await setDoc(ref, {
        uid: cleanStr(emp.uid, '').slice(0, 128),
        nip: cleanStr(emp.nip, 'KN-000').slice(0, 32),
        fullName: cleanStr(emp.fullName, 'Karyawan').slice(0, 120),
        jobTitle: cleanStr(emp.jobTitle, 'Staf').slice(0, 100),
        departmentId: cleanStr(emp.departmentId, 'dept-ops').slice(0, 64),
        departmentName: cleanStr(emp.departmentName, 'Operasional').slice(0, 100),
        managerEmployeeId: cleanStr(emp.managerEmployeeId, '').slice(0, 64),
        managerUid: cleanStr(emp.managerUid, '').slice(0, 128),
        shiftId: cleanStr(emp.shiftId, 'shift-reguler').slice(0, 64),
        workLocationId: cleanStr(emp.workLocationId, 'loc-jakarta-hq').slice(0, 64),
        employmentType: emp.employmentType || 'Tetap',
        joinDate: cleanStr(emp.joinDate, '2025-01-01').slice(0, 10),
        status: emp.status || 'active',
        avatarUrl: cleanStr(emp.avatarUrl, '').slice(0, 300),
        leaveQuotaAnnual: Number(emp.leaveQuotaAnnual ?? 12),
        leaveUsedAnnual: Number(emp.leaveUsedAnnual ?? 0),
        workHistory: (emp.workHistory || []).slice(0, 8),
        documentItems: (emp.documentItems || []).slice(0, 8),
        createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedDocs += 1;
    }

    // Sync KPI Cycles
    for (const cycle of snapshot.kpiCycles.slice(0, 10)) {
      const ref = doc(db, 'kpiCycles', cycle.id);
      const existing = await getDoc(ref);
      await setDoc(ref, {
        title: cleanStr(cycle.title, 'Evaluasi KPI').slice(0, 120),
        periodLabel: cleanStr(cycle.periodLabel, '2026').slice(0, 60),
        startDate: cleanStr(cycle.startDate, '2026-01-01').slice(0, 10),
        endDate: cleanStr(cycle.endDate, '2026-12-31').slice(0, 10),
        status: cycle.status || 'active',
        createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedDocs += 1;
    }

    return syncedDocs;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'syncSnapshotToCloudFirestore');
  }
}

/**
 * Subscribes to Cloud Firestore real-time updates when Firebase Auth session is active.
 */
export function subscribeCloudFirestoreSignals(
  userAccount: UserAccount,
  onRemoteSignal: () => void,
): Unsubscribe {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    return () => {};
  }

  const unsubscribers: Unsubscribe[] = [];
  let initializedAnnouncements = false;
  let initializedNotifications = false;

  const annUnsub = onSnapshot(
    collection(db, 'announcements'),
    () => {
      if (initializedAnnouncements) onRemoteSignal();
      initializedAnnouncements = true;
    },
    (error) => {
      console.warn('Firestore announcements listener warning:', error.message);
    },
  );
  unsubscribers.push(annUnsub);

  const notifQuery = query(
    collection(db, 'notifications'),
    where('recipientUid', '==', fbUser.uid || userAccount.uid),
  );
  const notifUnsub = onSnapshot(
    notifQuery,
    () => {
      if (initializedNotifications) onRemoteSignal();
      initializedNotifications = true;
    },
    (error) => {
      console.warn('Firestore notifications listener warning:', error.message);
    },
  );
  unsubscribers.push(notifUnsub);

  return () => {
    unsubscribers.forEach((u) => u());
  };
}
