import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { ensureFirebaseUserProfile } from '../services/firestoreSync';
import {
  confirmPasswordResetApi,
  loginDemoWorkerApi,
  loginWithEmailPasswordApi,
  logoutSessionApi,
  requestPasswordResetApi,
  restoreSessionApi,
  setSessionToken,
} from '../services/hrmRepository';
import {
  DEFAULT_ROLE_PERMISSIONS,
  hasPermissionCode,
  type PermissionCode,
  type PublicDemoWorker,
  type UserAccount,
} from '../shared/types';

interface AuthContextValue {
  userAccount: UserAccount | null;
  userPermissions: PermissionCode[];
  can: (code: PermissionCode) => boolean;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  firebaseUserEmail: string | null;
  clearAuthError: () => void;
  loginWithDemoWorker: (worker: Pick<PublicDemoWorker, 'id' | 'uid' | 'employeeId'>) => Promise<void>;
  loginWithEmailPassword: (email: string, password: string) => Promise<boolean>;
  requestPasswordReset: (email: string) => Promise<{ ok: boolean; message: string }>;
  confirmPasswordReset: (token: string, newPassword: string) => Promise<{ ok: boolean; message: string }>;
  linkGoogleFirestoreSync: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  switchDemoAccountView: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [userPermissions, setUserPermissions] = useState<PermissionCode[]>([]);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);

  useEffect(() => {
    const unsubFb = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUserEmail(fbUser?.email || null);
    });
    return () => unsubFb();
  }, []);

  useEffect(() => {
    let active = true;
    const initSession = async () => {
      try {
        const res = await restoreSessionApi();
        if (!active) return;
        if (res.authenticated && res.userAccount) {
          setUserAccount(res.userAccount);
          setUserPermissions(
            res.permissions && res.permissions.length > 0
              ? res.permissions
              : DEFAULT_ROLE_PERMISSIONS[res.userAccount.role] || [],
          );
        } else {
          setUserAccount(null);
          setUserPermissions([]);
        }
      } catch {
        if (active) {
          setUserAccount(null);
          setUserPermissions([]);
        }
      } finally {
        if (active) setAuthReady(true);
      }
    };
    void initSession();

    const handleSessionRevoked = (ev: Event) => {
      if (!active) return;
      const customEv = ev as CustomEvent<string>;
      setSessionToken(null);
      setUserAccount(null);
      setUserPermissions([]);
      if (customEv.detail) {
        setAuthError(customEv.detail);
      }
    };
    window.addEventListener('kn:session-revoked', handleSessionRevoked);

    return () => {
      active = false;
      window.removeEventListener('kn:session-revoked', handleSessionRevoked);
    };
  }, []);

  const can = useCallback(
    (code: PermissionCode) => hasPermissionCode(userPermissions, code),
    [userPermissions],
  );

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const loginWithDemoWorker = async (
    worker: Pick<PublicDemoWorker, 'id' | 'uid' | 'employeeId'>,
  ) => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await loginDemoWorkerApi(worker.uid || worker.id || worker.employeeId);
      setUserAccount(res.userAccount);
      setUserPermissions(
        res.permissions && res.permissions.length > 0
          ? res.permissions
          : DEFAULT_ROLE_PERMISSIONS[res.userAccount.role] || [],
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke sesi pekerja.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
      setAuthReady(true);
    }
  };

  const loginWithEmailPassword = async (email: string, password: string): Promise<boolean> => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await loginWithEmailPasswordApi({ email, password });
      setUserAccount(res.userAccount);
      setUserPermissions(
        res.permissions && res.permissions.length > 0
          ? res.permissions
          : DEFAULT_ROLE_PERMISSIONS[res.userAccount.role] || [],
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email atau kata sandi tidak cocok.';
      setAuthError(msg);
      return false;
    } finally {
      setAuthLoading(false);
      setAuthReady(true);
    }
  };

  const requestPasswordReset = async (email: string) => {
    return requestPasswordResetApi(email);
  };

  const confirmPasswordReset = async (token: string, newPassword: string) => {
    return confirmPasswordResetApi({ token, newPassword });
  };

  const linkGoogleFirestoreSync = async (): Promise<{
    ok: boolean;
    email?: string;
    error?: string;
  }> => {
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await ensureFirebaseUserProfile(userAccount);
      setFirebaseUserEmail(cred.user.email || null);
      return { ok: true, email: cred.user.email || undefined };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menghubungkan sinkronisasi Cloud Firestore.',
      };
    }
  };

  const switchDemoAccountView = () => {
    setSessionToken(null);
    setUserAccount(null);
    setUserPermissions([]);
  };

  const logout = async () => {
    setAuthLoading(true);
    try {
      await logoutSessionApi();
      if (auth.currentUser) {
        await signOut(auth).catch(() => undefined);
      }
      setUserAccount(null);
      setUserPermissions([]);
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        userAccount,
        userPermissions,
        can,
        authReady,
        authLoading,
        authError,
        firebaseUserEmail,
        clearAuthError,
        loginWithDemoWorker,
        loginWithEmailPassword,
        requestPasswordReset,
        confirmPasswordReset,
        linkGoogleFirestoreSync,
        switchDemoAccountView,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
