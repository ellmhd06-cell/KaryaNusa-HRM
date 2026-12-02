import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  CalendarCheck,
  Clock,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  RefreshCw,
  Settings,
  Smartphone,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import { ROLE_LABELS, type PermissionCode } from '../../shared/types';
import { AnnouncementModule } from '../backoffice/AnnouncementModule';
import { AttendanceShiftModule } from '../backoffice/AttendanceShiftModule';
import { BackofficeOverview, type BackofficeTab } from '../backoffice/BackofficeOverview';
import { CompanySettingsModule } from '../backoffice/CompanySettingsModule';
import { DirectoryModule } from '../backoffice/DirectoryModule';
import { KpiAuditModule } from '../backoffice/KpiAuditModule';
import { LeaveApprovalModule } from '../backoffice/LeaveApprovalModule';
import { NotificationCenterPopover } from '../backoffice/NotificationCenterPopover';
import { PayrollModule } from '../backoffice/PayrollModule';
import { ReportingModule } from '../backoffice/ReportingModule';
import { Avatar } from '../common/Avatar';
import { BrandLogo } from '../common/BrandLogo';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { TableSkeleton } from '../common/StateFeedback';
import { PWAInstallButton } from '../pwa/PWAControls';

interface BackofficeShellProps {
  onSwitchToEmployee: () => void;
}

const BASE_NAV_ITEMS: Array<{
  id: BackofficeTab;
  label: string;
  icon: React.FC<{ className?: string }>;
  requiredAny?: PermissionCode[];
}> = [
  { id: 'overview', label: 'Ringkasan Eksekutif', icon: LayoutDashboard },
  {
    id: 'directory',
    label: 'Direktori & Organisasi',
    icon: Users,
    requiredAny: ['employees.read_all', 'employees.read_team', 'employees.manage'],
  },
  {
    id: 'attendance',
    label: 'Presensi & Shift',
    icon: Clock,
    requiredAny: ['presensi.read_all', 'presensi.read_team', 'presensi.manage'],
  },
  {
    id: 'leaves',
    label: 'Cuti & Persetujuan',
    icon: CalendarCheck,
    requiredAny: ['leaves.read_all', 'leaves.approve_hrd', 'leaves.approve_supervisor'],
  },
  {
    id: 'payroll',
    label: 'Payroll & Slip Gaji',
    icon: Wallet,
    requiredAny: ['payroll.read_all', 'payroll.manage'],
  },
  {
    id: 'kpi',
    label: 'Kinerja KPI & Audit',
    icon: Award,
    requiredAny: ['kpi.read_all', 'kpi.manage', 'kpi.manage_team', 'audit.read'],
  },
  {
    id: 'announcements',
    label: 'Pengumuman & Notifikasi',
    icon: Megaphone,
    requiredAny: ['communications.read', 'communications.manage'],
  },
  {
    id: 'reports',
    label: 'Laporan HRM',
    icon: BarChart3,
    requiredAny: ['reports.read'],
  },
  {
    id: 'settings',
    label: 'Pengaturan Perusahaan',
    icon: Settings,
    requiredAny: ['company.manage'],
  },
];

export const BackofficeShell: React.FC<BackofficeShellProps> = ({ onSwitchToEmployee }) => {
  const { userAccount, can, switchDemoAccountView, logout } = useAuth();
  const {
    currentEmployee,
    leaveRequests,
    unreadNotificationsCount,
    companySettings,
    loadingData,
  } = useHrmData();
  const [activeTab, setActiveTab] = useState<BackofficeTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  const pendingLeavesCount = leaveRequests.filter(
    (l) => l.status === 'pending_supervisor' || l.status === 'pending_hrd',
  ).length;

  const visibleNavItems = BASE_NAV_ITEMS.filter(
    (item) => !item.requiredAny || item.requiredAny.some((code) => can(code)),
  );
  const resolvedActiveTab = visibleNavItems.some((n) => n.id === activeTab)
    ? activeTab
    : visibleNavItems[0]?.id || 'overview';
  const activeNav = visibleNavItems.find((n) => n.id === resolvedActiveTab) || visibleNavItems[0];

  const renderContent = () => {
    if (loadingData) {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white">
            <TableSkeleton rows={5} />
          </div>
        </div>
      );
    }

    switch (resolvedActiveTab) {
      case 'overview':
        return <BackofficeOverview onNavigate={setActiveTab} />;
      case 'directory':
        return <DirectoryModule />;
      case 'attendance':
        return <AttendanceShiftModule />;
      case 'leaves':
        return <LeaveApprovalModule />;
      case 'payroll':
        return <PayrollModule />;
      case 'kpi':
        return <KpiAuditModule />;
      case 'announcements':
        return <AnnouncementModule />;
      case 'reports':
        return <ReportingModule />;
      case 'settings':
        return <CompanySettingsModule />;
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden print:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:translate-x-0 print:hidden ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <BrandLogo size="sm" appName={companySettings.appName} />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex min-h-[42px] w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-400'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'leaves' && pendingLeavesCount > 0 && (
                  <span className="font-mono text-xs font-semibold tabular-nums text-amber-700">
                    {pendingLeavesCount}
                  </span>
                )}
                {item.id === 'announcements' && unreadNotificationsCount > 0 && (
                  <span className="font-mono text-xs font-semibold tabular-nums text-blue-700">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-2.5">
          <button
            type="button"
            onClick={onSwitchToEmployee}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
          >
            <Smartphone className="h-4 w-4 text-blue-700 shrink-0" />
            <span>Buka Mode Karyawan PWA</span>
          </button>

          <button
            type="button"
            onClick={switchDemoAccountView}
            className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Ganti Pekerja Demo</span>
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar
                src={currentEmployee?.avatarUrl}
                name={userAccount?.displayName || 'User'}
                size="sm"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {userAccount?.displayName}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {userAccount ? ROLE_LABELS[userAccount.role] : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmLogoutOpen(true)}
              title="Keluar"
              aria-label="Keluar dari akun"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-6 border-b border-slate-200 bg-white px-6 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                Backoffice Web
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="truncate font-semibold text-slate-900">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationCenterPopover onOpenAll={() => setActiveTab('announcements')} />
            <PWAInstallButton compact />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-5 sm:p-6 lg:p-8">
          {renderContent()}
        </main>
      </div>

      <ConfirmDialog
        open={confirmLogoutOpen}
        title="Keluar dari Sesi Perusahaan?"
        description="Anda akan keluar dari sesi pekerja aktif dan kembali ke halaman login portal perusahaan."
        confirmLabel="Ya, Keluar Sesi"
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
