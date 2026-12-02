/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { LoginScreen } from './components/auth/LoginScreen';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { FeedbackBanner } from './components/common/StateFeedback';
import { OfflineIndicator } from './components/pwa/PWAControls';
import { BackofficeShell } from './components/shells/BackofficeShell';
import { EmployeeMobileShell } from './components/shells/EmployeeMobileShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { HrmDataProvider, useHrmData } from './context/HrmDataContext';

const AdaptiveWorkspace: React.FC = () => {
  const { userAccount, authReady, can } = useAuth();
  const { dataError, retryLoad } = useHrmData();
  const [preferredMode, setPreferredMode] = useState<'auto' | 'backoffice' | 'employee'>('auto');
  const [isMobileViewport, setIsMobileViewport] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    setPreferredMode('auto');
  }, [userAccount?.employeeId, userAccount?.role]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <p className="font-display text-lg font-bold text-slate-900">KaryaNusa HRM</p>
          <p className="mt-1 text-xs text-slate-500">Memuat portal perusahaan...</p>
        </div>
      </div>
    );
  }

  if (!userAccount) {
    return <LoginScreen />;
  }

  const canAccessBackoffice =
    userAccount.role !== 'employee' ||
    can('employees.read_all') ||
    can('employees.read_team') ||
    can('presensi.read_all') ||
    can('presensi.read_team') ||
    can('reports.read');

  const showBackoffice =
    canAccessBackoffice &&
    (preferredMode === 'backoffice' || (preferredMode === 'auto' && !isMobileViewport));

  return (
    <>
      {dataError && (
        <div className="fixed inset-x-0 top-3 z-50 mx-auto max-w-xl px-4">
          <FeedbackBanner
            variant="error"
            message={dataError}
            actionLabel="Muat Ulang"
            onAction={() => void retryLoad()}
          />
        </div>
      )}
      {showBackoffice ? (
        <BackofficeShell onSwitchToEmployee={() => setPreferredMode('employee')} />
      ) : (
        <EmployeeMobileShell
          canAccessBackoffice={canAccessBackoffice}
          onSwitchToBackoffice={() => setPreferredMode('backoffice')}
        />
      )}
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <HrmDataProvider>
          <AdaptiveWorkspace />
          <OfflineIndicator />
        </HrmDataProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
