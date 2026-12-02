import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Building,
  FileBadge2,
  FileText,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useHrmData } from '../../context/HrmDataContext';
import {
  adminResetUserPassword,
  ApiConflictError,
  createDepartment,
  createPosition,
  deleteDepartment,
  deletePosition,
  fetchEmployeeCompensation,
  reactivateEmployee,
  terminateEmployee,
  updateDepartment,
  updateEmployeeDetails,
  updateEmployeeRecords,
  updatePosition,
  updateRolePermissions,
  updateUserRole,
  updateUserStatus,
  upsertEmployeeWithCompensation,
} from '../../services/hrmRepository';
import { formatDateIndo, formatRupiah, getTodayDateKey } from '../../shared/hrmLogic';
import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_LABELS,
  type Department,
  type Employee,
  type EmployeeCompensation,
  type EmployeeStatus,
  type EmploymentType,
  type PermissionCode,
  type Position,
  type UserAccount,
  type UserRole,
} from '../../shared/types';
import { newEmployeeSchema } from '../../shared/validators';
import { Avatar } from '../common/Avatar';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState, FeedbackBanner } from '../common/StateFeedback';

export const DirectoryModule: React.FC = () => {
  const { userAccount, can } = useAuth();
  const {
    employees,
    departments,
    positions,
    employmentContracts,
    shifts,
    officeLocations,
    usersList,
    permissions,
    rolePermissions,
    refreshData,
  } = useHrmData();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EmployeeStatus>('all');
  const [viewMode, setViewMode] = useState<'table' | 'org' | 'positions' | 'rbac'>('table');
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);
  const [selectedComp, setSelectedComp] = useState<EmployeeCompensation | null>(null);
  const [loadingComp, setLoadingComp] = useState(false);

  const [showAddEmp, setShowAddEmp] = useState(false);
  const [showEditEmp, setShowEditEmp] = useState(false);
  const [showAddDept, setShowAddDept] = useState(false);
  const [showAddPos, setShowAddPos] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [editConflict, setEditConflict] = useState(false);
  const [terminateTarget, setTerminateTarget] = useState<Employee | null>(null);
  const [terminateReason, setTerminateReason] = useState('');
  const [terminateError, setTerminateError] = useState<string | null>(null);
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    uid: string;
    name: string;
    nextRole: UserRole;
  } | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<UserAccount | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [selectedMatrixRole, setSelectedMatrixRole] = useState<UserRole>('hrd');
  const [matrixDraft, setMatrixDraft] = useState<PermissionCode[]>([]);

  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [deleteDeptTarget, setDeleteDeptTarget] = useState<Department | null>(null);
  const [editingPos, setEditingPos] = useState<Position | null>(null);
  const [deletePosTarget, setDeletePosTarget] = useState<Position | null>(null);

  const [empForm, setEmpForm] = useState({
    nip: `KN-${String(Date.now()).slice(-6)}`,
    fullName: '',
    jobTitle: '',
    departmentId: departments[0]?.id || 'dept-ops',
    managerEmployeeId: employees[0]?.id || '',
    shiftId: shifts[0]?.id || 'shift-reguler',
    workLocationId: officeLocations[0]?.id || 'loc-jakarta-hq',
    employmentType: 'Tetap' as EmploymentType,
    role: 'employee' as UserRole,
    joinDate: getTodayDateKey(),
    baseSalary: 12000000,
    fixedAllowance: 1500000,
    bankName: 'BCA',
    bankAccountMasked: '****-****-1029',
  });

  const [editEmpForm, setEditEmpForm] = useState({
    fullName: '',
    jobTitle: '',
    departmentId: '',
    managerEmployeeId: '',
    shiftId: '',
    workLocationId: '',
    employmentType: 'Tetap' as EmploymentType,
    status: 'active' as EmployeeStatus,
    leaveQuotaAnnual: 12,
    baseSalary: 0,
    fixedAllowance: 0,
    phone: '',
    address: '',
    bankName: 'BCA',
    bankAccountMasked: '',
  });

  const [deptForm, setDeptForm] = useState({
    name: '',
    code: '',
    divisionName: 'Divisi Operasional',
    headName: '',
    description: '',
  });

  const [posForm, setPosForm] = useState({
    code: '',
    title: '',
    departmentId: departments[0]?.id || 'dept-ops',
    gradeLevel: 'L3',
    baseSalaryMin: 9000000,
    baseSalaryMax: 15000000,
    isLeadership: false,
  });

  const [newHistoryItem, setNewHistoryItem] = useState('');
  const [newDocItem, setNewDocItem] = useState('');

  const canManageEmployees = can('employees.manage');
  const canManageOrg = can('organization.manage');
  const canManageUsers = can('users.manage');
  const canManageRoles = can('roles.manage');
  const canManageUsersOrRoles = canManageUsers || canManageRoles;
  const canReadCompensation =
    can('employees.read_all') || can('employees.manage') || can('payroll.read_all');

  const activeMatrixPermissions = useMemo(() => {
    if (matrixDraft.length > 0) return matrixDraft;
    return rolePermissions[selectedMatrixRole] || DEFAULT_ROLE_PERMISSIONS[selectedMatrixRole] || [];
  }, [matrixDraft, rolePermissions, selectedMatrixRole]);

  const handleSelectMatrixRole = (role: UserRole) => {
    setSelectedMatrixRole(role);
    setMatrixDraft(rolePermissions[role] || DEFAULT_ROLE_PERMISSIONS[role] || []);
  };

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((e) => {
      const matchDept = selectedDept === 'all' || e.departmentId === selectedDept;
      const matchStatus = statusFilter === 'all' || e.status === statusFilter;
      const matchText =
        !q ||
        e.fullName.toLowerCase().includes(q) ||
        e.nip.toLowerCase().includes(q) ||
        e.jobTitle.toLowerCase().includes(q) ||
        e.departmentName.toLowerCase().includes(q);
      return matchDept && matchStatus && matchText;
    });
  }, [employees, searchQuery, selectedDept, statusFilter]);

  const handleReloadLatest = async (empId?: string) => {
    await refreshData();
    setConflictMsg(null);
    setEditConflict(false);
    setFormError(null);
    if (empId) {
      const latestComp = await fetchEmployeeCompensation(empId).catch(() => null);
      if (latestComp) setSelectedComp(latestComp);
    }
  };

  const handleOpenEmployee = async (emp: Employee) => {
    setSelectedEmp(emp);
    setSelectedComp(null);
    if (canReadCompensation || emp.uid === userAccount?.uid) {
      setLoadingComp(true);
      try {
        const comp = await fetchEmployeeCompensation(emp.id);
        setSelectedComp(comp);
      } finally {
        setLoadingComp(false);
      }
    }
  };

  const openEditEmployeeModal = () => {
    if (!selectedEmp) return;
    setFormError(null);
    setEditConflict(false);
    setEditEmpForm({
      fullName: selectedEmp.fullName,
      jobTitle: selectedEmp.jobTitle,
      departmentId: selectedEmp.departmentId,
      managerEmployeeId: selectedEmp.managerEmployeeId || '',
      shiftId: selectedEmp.shiftId,
      workLocationId: selectedEmp.workLocationId,
      employmentType: selectedEmp.employmentType,
      status: selectedEmp.status,
      leaveQuotaAnnual: selectedEmp.leaveQuotaAnnual,
      baseSalary: selectedComp?.baseSalary ?? 10000000,
      fixedAllowance: selectedComp?.fixedAllowance ?? 1000000,
      phone: selectedComp?.phone ?? '',
      address: selectedComp?.address ?? '',
      bankName: selectedComp?.bankName ?? 'BCA',
      bankAccountMasked: selectedComp?.bankAccountMasked ?? '****-****-1029',
    });
    setShowEditEmp(true);
  };

  const handleSaveEditEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmp) return;
    setFormError(null);
    setEditConflict(false);
    setConflictMsg(null);
    setSaving(true);
    try {
      const updated = await updateEmployeeDetails({
        employeeId: selectedEmp.id,
        expectedVersion: selectedEmp.version,
        patch: {
          ...editEmpForm,
          leaveQuotaAnnual: Number(editEmpForm.leaveQuotaAnnual),
          baseSalary: Number(editEmpForm.baseSalary),
          fixedAllowance: Number(editEmpForm.fixedAllowance),
        },
      });
      setSelectedEmp(updated);
      const refreshedComp = await fetchEmployeeCompensation(updated.id);
      setSelectedComp(refreshedComp);
      setShowEditEmp(false);
      setFeedbackMsg(`Data & kompensasi ${updated.fullName} berhasil diperbarui secara online.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setEditConflict(true);
        const msg =
          err.message ||
          'Data karyawan telah diubah dari perangkat lain. Muat data terbaru sebelum menyimpan ulang.';
        setFormError(msg);
        setConflictMsg(msg);
        const latestEmp = err.latest as Employee | undefined;
        if (latestEmp && latestEmp.id === selectedEmp.id) {
          setSelectedEmp(latestEmp);
        }
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal memperbarui data karyawan.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePosition = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      if (editingPos) {
        await updatePosition({
          positionId: editingPos.id,
          expectedVersion: editingPos.version,
          patch: {
            code: posForm.code.trim().toUpperCase(),
            title: posForm.title.trim(),
            departmentId: posForm.departmentId,
            gradeLevel: posForm.gradeLevel.trim(),
            baseSalaryMin: Number(posForm.baseSalaryMin),
            baseSalaryMax: Number(posForm.baseSalaryMax),
            isLeadership: posForm.isLeadership,
          },
        });
        setFeedbackMsg(`Master jabatan ${posForm.title.trim()} berhasil diperbarui.`);
      } else {
        await createPosition({
          code: posForm.code.trim().toUpperCase(),
          title: posForm.title.trim(),
          departmentId: posForm.departmentId,
          gradeLevel: posForm.gradeLevel.trim(),
          baseSalaryMin: Number(posForm.baseSalaryMin),
          baseSalaryMax: Number(posForm.baseSalaryMax),
          isLeadership: posForm.isLeadership,
        });
        setFeedbackMsg('Master jabatan baru berhasil ditambahkan.');
      }
      setShowAddPos(false);
      setEditingPos(null);
      setPosForm({
        code: '',
        title: '',
        departmentId: departments[0]?.id || 'dept-ops',
        gradeLevel: 'L3',
        baseSalaryMin: 9000000,
        baseSalaryMax: 15000000,
        isLeadership: false,
      });
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      }
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan master jabatan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount) return;
    setFormError(null);

    const parsed = newEmployeeSchema.safeParse(empForm);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Periksa kembali isian formulir karyawan.');
      return;
    }

    const dept = departments.find((d) => d.id === empForm.departmentId);
    const manager = employees.find((m) => m.id === empForm.managerEmployeeId);

    setSaving(true);
    try {
      const created = await upsertEmployeeWithCompensation({
        data: {
          uid: '',
          nip: empForm.nip,
          fullName: empForm.fullName,
          jobTitle: empForm.jobTitle,
          departmentId: empForm.departmentId,
          departmentName: dept?.name || 'Umum',
          managerEmployeeId: empForm.managerEmployeeId,
          managerUid: manager?.uid || userAccount.uid,
          shiftId: empForm.shiftId || shifts[0]?.id || 'shift-reguler',
          workLocationId: empForm.workLocationId || officeLocations[0]?.id || 'loc-jakarta-hq',
          employmentType: empForm.employmentType,
          joinDate: empForm.joinDate,
          status: 'active',
          avatarUrl: '/src/assets/images/avatar_staff_member_1796013539166.jpg',
          leaveQuotaAnnual: 12,
          leaveUsedAnnual: 0,
          workHistory: [`${empForm.joinDate} — Bergabung sebagai ${empForm.jobTitle}`],
          documentItems: ['KTP Terverifikasi', 'NPWP Pribadi', `Kontrak ${empForm.employmentType}`],
        },
        compensation: {
          uid: '',
          phone: '+62 812-0000-0000',
          address: 'Jakarta, Indonesia',
          bankName: empForm.bankName,
          bankAccountMasked: empForm.bankAccountMasked,
          baseSalary: Number(empForm.baseSalary),
          fixedAllowance: Number(empForm.fixedAllowance),
          mealAllowancePerDay: 50000,
          transportAllowancePerDay: 40000,
        },
        role: empForm.role,
        actor: {
          uid: userAccount.uid,
          email: userAccount.email,
          role: userAccount.role,
        },
      });
      setShowAddEmp(false);
      setFeedbackMsg(
        created.demoAccountCreated
          ? `Karyawan ${empForm.fullName} ditambahkan & akun demo login instan (${ROLE_LABELS[empForm.role]}) langsung aktif secara online.`
          : `Karyawan ${empForm.fullName} berhasil ditambahkan ke database terpusat.`,
      );
      setEmpForm((prev) => ({
        ...prev,
        nip: `KN-${String(Date.now()).slice(-6)}`,
        fullName: '',
        jobTitle: '',
        role: 'employee',
      }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || deptForm.name.trim().length < 2 || deptForm.code.trim().length < 2) {
      setFormError('Nama dan kode departemen minimal 2 karakter.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editingDept) {
        await updateDepartment({
          departmentId: editingDept.id,
          expectedVersion: editingDept.version,
          patch: {
            name: deptForm.name.trim(),
            code: deptForm.code.trim().toUpperCase(),
            divisionName: deptForm.divisionName.trim() || 'Divisi Operasional',
            headName: deptForm.headName.trim() || userAccount.displayName,
            description: deptForm.description.trim() || 'Unit operasional perusahaan.',
          },
        });
        setFeedbackMsg(`Departemen ${deptForm.name.trim()} berhasil diperbarui.`);
      } else {
        await createDepartment({
          data: {
            name: deptForm.name.trim(),
            code: deptForm.code.trim().toUpperCase(),
            divisionName: deptForm.divisionName.trim() || 'Divisi Operasional',
            headName: deptForm.headName.trim() || userAccount.displayName,
            headUid: userAccount.uid,
            description: deptForm.description.trim() || 'Unit operasional perusahaan.',
          },
          actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
        });
        setFeedbackMsg('Departemen baru berhasil ditambahkan.');
      }
      setShowAddDept(false);
      setEditingDept(null);
      setDeptForm({
        name: '',
        code: '',
        divisionName: 'Divisi Operasional',
        headName: '',
        description: '',
      });
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      }
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan departemen.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWorkHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || !selectedEmp || newHistoryItem.trim().length < 3) return;
    const nextHistory = [...(selectedEmp.workHistory ?? []), newHistoryItem.trim()];
    const nextDocs = selectedEmp.documentItems ?? [];
    try {
      await updateEmployeeRecords({
        employeeId: selectedEmp.id,
        workHistory: nextHistory,
        documentItems: nextDocs,
        expectedVersion: selectedEmp.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setSelectedEmp({
        ...selectedEmp,
        workHistory: nextHistory,
        version: (selectedEmp.version || 1) + 1,
      });
      setNewHistoryItem('');
      setFeedbackMsg(`Riwayat pekerjaan ${selectedEmp.fullName} diperbarui.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal menambah riwayat pekerjaan.');
      }
    }
  };

  const handleRemoveWorkHistory = async (index: number) => {
    if (!userAccount || !selectedEmp) return;
    const nextHistory = (selectedEmp.workHistory ?? []).filter((_, idx) => idx !== index);
    const nextDocs = selectedEmp.documentItems ?? [];
    try {
      await updateEmployeeRecords({
        employeeId: selectedEmp.id,
        workHistory: nextHistory,
        documentItems: nextDocs,
        expectedVersion: selectedEmp.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setSelectedEmp({
        ...selectedEmp,
        workHistory: nextHistory,
        version: (selectedEmp.version || 1) + 1,
      });
      setFeedbackMsg(`Riwayat pekerjaan ${selectedEmp.fullName} dihapus.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal menghapus riwayat pekerjaan.');
      }
    }
  };

  const handleAddDocumentItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userAccount || !selectedEmp || newDocItem.trim().length < 2) return;
    const nextHistory = selectedEmp.workHistory ?? [];
    const nextDocs = [...(selectedEmp.documentItems ?? []), newDocItem.trim()];
    try {
      await updateEmployeeRecords({
        employeeId: selectedEmp.id,
        workHistory: nextHistory,
        documentItems: nextDocs,
        expectedVersion: selectedEmp.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setSelectedEmp({
        ...selectedEmp,
        documentItems: nextDocs,
        version: (selectedEmp.version || 1) + 1,
      });
      setNewDocItem('');
      setFeedbackMsg(`Dokumen karyawan ${selectedEmp.fullName} ditambahkan.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal menambahkan dokumen.');
      }
    }
  };

  const handleRemoveDocumentItem = async (index: number) => {
    if (!userAccount || !selectedEmp) return;
    const nextHistory = selectedEmp.workHistory ?? [];
    const nextDocs = (selectedEmp.documentItems ?? []).filter((_, idx) => idx !== index);
    try {
      await updateEmployeeRecords({
        employeeId: selectedEmp.id,
        workHistory: nextHistory,
        documentItems: nextDocs,
        expectedVersion: selectedEmp.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setSelectedEmp({
        ...selectedEmp,
        documentItems: nextDocs,
        version: (selectedEmp.version || 1) + 1,
      });
      setFeedbackMsg(`Dokumen karyawan ${selectedEmp.fullName} dihapus.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal menghapus dokumen.');
      }
    }
  };

  const handleConfirmTerminate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!terminateTarget) return;
    if (terminateReason.trim().length < 3) {
      setTerminateError('Tuliskan alasan pemberhentian minimal 3 karakter.');
      return;
    }
    setSaving(true);
    setTerminateError(null);
    setConflictMsg(null);
    try {
      const res = await terminateEmployee({
        employeeId: terminateTarget.id,
        reason: terminateReason.trim(),
        expectedVersion: terminateTarget.version,
      });
      setSelectedEmp(res.employee);
      setTerminateTarget(null);
      setTerminateReason('');
      setFeedbackMsg(
        res.demoAccountDeactivated
          ? `Karyawan ${res.employee.fullName} diberhentikan (soft delete). Akun demo login instan dinonaktifkan & riwayat gaji/presensi tetap tersimpan.`
          : `Karyawan ${res.employee.fullName} diberhentikan (soft delete) dengan riwayat tetap tersimpan.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
        setTerminateError(err.message);
      } else {
        setTerminateError(err instanceof Error ? err.message : 'Gagal memberhentikan karyawan.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReactivateEmployee = async (emp: Employee) => {
    setSaving(true);
    setConflictMsg(null);
    try {
      const updated = await reactivateEmployee({
        employeeId: emp.id,
        expectedVersion: emp.version,
      });
      setSelectedEmp(updated);
      setFeedbackMsg(
        `Karyawan ${updated.fullName} beserta akun demo login instannya telah diaktifkan kembali.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal mengaktifkan kembali karyawan.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (targetUid: string, nextRole: UserRole) => {
    if (!userAccount) return;
    const targetUser = usersList.find((u) => u.uid === targetUid);
    try {
      await updateUserRole({
        targetUserId: targetUid,
        role: nextRole,
        expectedVersion: targetUser?.version,
        actor: { uid: userAccount.uid, email: userAccount.email, role: userAccount.role },
      });
      setFeedbackMsg(`Peran RBAC berhasil diperbarui menjadi ${ROLE_LABELS[nextRole]}.`);
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal mengubah peran pengguna.');
      }
    }
  };

  const handleToggleUserStatus = async (target: UserAccount) => {
    if (!canManageUsers) return;
    const nextStatus = target.status === 'active' ? 'inactive' : 'active';
    try {
      await updateUserStatus({
        targetUserId: target.uid,
        status: nextStatus,
        expectedVersion: target.version,
      });
      setFeedbackMsg(
        `Status akun ${target.displayName} diubah menjadi ${nextStatus === 'active' ? 'Aktif' : 'Nonaktif'}.`,
      );
    } catch (err) {
      if (err instanceof ApiConflictError) {
        setConflictMsg(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Gagal mengubah status pengguna.');
      }
    }
  };

  const handleAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordTarget || newPasswordInput.trim().length < 6) return;
    setSaving(true);
    setFormError(null);
    try {
      await adminResetUserPassword({
        targetUserId: resetPasswordTarget.uid,
        newPassword: newPasswordInput.trim(),
      });
      setFeedbackMsg(`Kata sandi akun ${resetPasswordTarget.displayName} berhasil direset.`);
      setResetPasswordTarget(null);
      setNewPasswordInput('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mereset kata sandi.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRolePermissions = async () => {
    if (!canManageRoles) return;
    setSaving(true);
    try {
      await updateRolePermissions({
        role: selectedMatrixRole,
        permissions: activeMatrixPermissions,
      });
      setFeedbackMsg(
        `Matriks izin untuk peran ${ROLE_LABELS[selectedMatrixRole]} berhasil disimpan & tersinkron real-time.`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal memperbarui izin peran.');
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
            void handleReloadLatest(selectedEmp?.id);
          }}
          onClose={() => setConflictMsg(null)}
        />
      )}
      {feedbackMsg && (
        <FeedbackBanner
          variant="success"
          message={feedbackMsg}
          onClose={() => setFeedbackMsg(null)}
        />
      )}

      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Direktori Karyawan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('org')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'org'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              <span>Struktur Organisasi</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('positions')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'positions'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileBadge2 className="h-3.5 w-3.5" />
              <span>Jabatan & Kontrak</span>
            </button>
            {canManageUsersOrRoles && (
              <button
                type="button"
                onClick={() => {
                  setViewMode('rbac');
                  handleSelectMatrixRole(selectedMatrixRole);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'rbac'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Hak Akses RBAC</span>
              </button>
            )}
          </div>
        </div>

        {(canManageOrg || canManageEmployees) && (
          <div className="flex flex-wrap items-center gap-2">
            {canManageOrg && viewMode === 'positions' && (
              <button
                type="button"
                onClick={() => {
                  setEditingPos(null);
                  setFormError(null);
                  setPosForm({
                    code: '',
                    title: '',
                    departmentId: departments[0]?.id || 'dept-ops',
                    gradeLevel: 'L3',
                    baseSalaryMin: 9000000,
                    baseSalaryMax: 15000000,
                    isLeadership: false,
                  });
                  setShowAddPos(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Jabatan</span>
              </button>
            )}
            {canManageOrg && (
              <button
                type="button"
                onClick={() => {
                  setEditingDept(null);
                  setFormError(null);
                  setDeptForm({
                    name: '',
                    code: '',
                    divisionName: 'Divisi Operasional',
                    headName: '',
                    description: '',
                  });
                  setShowAddDept(true);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Building className="h-4 w-4" />
                <span>Tambah Departemen</span>
              </button>
            )}
            {canManageEmployees && (
              <button
                type="button"
                onClick={() => setShowAddEmp(true)}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                <span>Tambah Karyawan</span>
              </button>
            )}
          </div>
        )}
      </div>

      {viewMode === 'table' && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIP, jabatan, atau departemen..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | EmployeeStatus)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">Semua Status ({employees.length})</option>
                <option value="active">Aktif</option>
                <option value="on_leave">Sedang Cuti</option>
                <option value="inactive">Nonaktif / Diberhentikan</option>
              </select>

              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="all">Semua Departemen</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3">Karyawan</th>
                  <th className="px-4 py-3">NIP</th>
                  <th className="px-4 py-3">Departemen & Jabatan</th>
                  <th className="px-4 py-3">Tipe & Gabung</th>
                  <th className="px-4 py-3 text-right">Sisa Cuti</th>
                  <th className="px-4 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => (
                  <tr
                    key={emp.id}
                    onClick={() => void handleOpenEmployee(emp)}
                    className={`transition-colors hover:bg-slate-50 cursor-pointer ${
                      emp.status === 'inactive' ? 'bg-slate-50/60 opacity-80' : ''
                    }`}
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar src={emp.avatarUrl} name={emp.fullName} size="sm" />
                        <span className="font-medium text-slate-900">{emp.fullName}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-600">
                      {emp.nip}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{emp.jobTitle}</p>
                      <p className="text-xs text-slate-500">{emp.departmentName}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {emp.employmentType} · {formatDateIndo(emp.joinDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800">
                      {Math.max(0, emp.leaveQuotaAnnual - emp.leaveUsedAnnual)} /{' '}
                      {emp.leaveQuotaAnnual} hari
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-medium">
                      <span
                        className={
                          emp.status === 'active'
                            ? 'text-emerald-700'
                            : emp.status === 'on_leave'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {emp.status === 'active'
                          ? 'Aktif'
                          : emp.status === 'on_leave'
                            ? 'Sedang Cuti'
                            : emp.deletedAt
                              ? 'Diberhentikan'
                              : 'Nonaktif'}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={6}>
                      <EmptyState
                        title="Data karyawan tidak ditemukan"
                        description="Ubah kata kunci pencarian atau pilih departemen lain."
                        actionLabel={
                          searchQuery || selectedDept !== 'all' || statusFilter !== 'all'
                            ? 'Reset Filter'
                            : undefined
                        }
                        onAction={() => {
                          setSearchQuery('');
                          setSelectedDept('all');
                          setStatusFilter('all');
                        }}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewMode === 'org' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {departments.map((dept) => {
            const members = employees.filter((e) => e.departmentId === dept.id);
            return (
              <div key={dept.id} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="font-mono text-xs font-semibold text-blue-700">
                      {dept.code} · {dept.divisionName || 'Divisi Operasional'}
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-slate-900">{dept.name}</h3>
                    <p className="mt-1 text-xs text-slate-500">{dept.description}</p>
                  </div>
                  <div className="text-right shrink-0 space-y-1.5">
                    <div>
                      <p className="text-xs text-slate-500">Kepala Unit</p>
                      <p className="text-xs font-semibold text-slate-900">{dept.headName}</p>
                    </div>
                    {canManageOrg && (
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDept(dept);
                            setFormError(null);
                            setDeptForm({
                              name: dept.name,
                              code: dept.code,
                              divisionName: dept.divisionName || 'Divisi Operasional',
                              headName: dept.headName,
                              description: dept.description || '',
                            });
                            setShowAddDept(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteDeptTarget(dept)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 space-y-2.5">
                  {members.map((m) => {
                    const mgr = employees.find((x) => x.id === m.managerEmployeeId);
                    return (
                      <div
                        key={m.id}
                        onClick={() => void handleOpenEmployee(m)}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 hover:border-blue-300 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={m.avatarUrl} name={m.fullName} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">
                              {m.fullName}
                            </p>
                            <p className="truncate text-xs text-slate-500">{m.jobTitle}</p>
                          </div>
                        </div>
                        <p className="text-right text-xs text-slate-500 shrink-0">
                          {mgr ? `Lapor ke ${mgr.fullName}` : 'Pimpinan Puncak'}
                        </p>
                      </div>
                    );
                  })}
                  {members.length === 0 && (
                    <p className="text-xs text-slate-500">Belum ada karyawan di departemen ini.</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'positions' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Master Jabatan & Rentang Grade ({positions.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="px-5 py-3">Kode</th>
                    <th className="px-4 py-3">Nama Jabatan</th>
                    <th className="px-4 py-3">Departemen</th>
                    <th className="px-4 py-3">Grade</th>
                    <th className="px-4 py-3 text-right">Rentang Gaji</th>
                    {canManageOrg && <th className="px-4 py-3 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {positions.map((pos) => (
                    <tr key={pos.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-mono font-semibold text-blue-700">{pos.code}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {pos.title}
                        {pos.isLeadership && (
                          <span className="ml-2 text-[11px] font-medium text-amber-700">
                            · Pimpinan
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{pos.departmentName}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{pos.gradeLevel}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatRupiah(pos.baseSalaryMin)} — {formatRupiah(pos.baseSalaryMax)}
                      </td>
                      {canManageOrg && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPos(pos);
                                setFormError(null);
                                setPosForm({
                                  code: pos.code,
                                  title: pos.title,
                                  departmentId: pos.departmentId,
                                  gradeLevel: pos.gradeLevel,
                                  baseSalaryMin: pos.baseSalaryMin,
                                  baseSalaryMax: pos.baseSalaryMax,
                                  isLeadership: pos.isLeadership,
                                });
                                setShowAddPos(true);
                              }}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletePosTarget(pos)}
                              className="inline-flex items-center rounded px-1.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              aria-label={`Hapus jabatan ${pos.title}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Kontrak Kerja Aktif ({employmentContracts.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              {employmentContracts.map((ctr) => (
                <div key={ctr.id} className="px-5 py-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{ctr.employeeName}</span>
                    <span className="font-mono text-blue-700">{ctr.contractNumber}</span>
                  </div>
                  <p className="mt-1 text-slate-500">
                    {ctr.contractType} · Mulai {formatDateIndo(ctr.startDate)}
                  </p>
                  <p className="mt-1 font-mono tabular-nums text-slate-800">
                    Pokok {formatRupiah(ctr.baseSalary)} · Tunjangan {formatRupiah(ctr.fixedAllowance)}
                  </p>
                </div>
              ))}
              {employmentContracts.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  Kontrak kerja tersedia untuk peran HRD, Manajemen, dan Super Admin.
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {viewMode === 'rbac' && canManageUsersOrRoles && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                Manajemen Akun & Peran RBAC ({usersList.length})
              </h3>
              <p className="text-xs text-slate-500">
                Setiap perubahan peran, status aktif, atau reset sandi langsung divalidasi di server
                dan tersiar real-time ke seluruh sesi aktif.
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {usersList.map((u) => (
                <div
                  key={u.id}
                  className="flex flex-col justify-between gap-4 px-6 py-4 lg:flex-row lg:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{u.displayName}</p>
                      <span
                        className={`text-[11px] font-semibold ${
                          u.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        · {u.status === 'active' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      {u.email} · ID Karyawan <span className="font-mono">{u.employeeId}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={u.role}
                      disabled={
                        !canManageUsers ||
                        (u.uid === userAccount?.uid && userAccount.role === 'super_admin')
                      }
                      onChange={(e) =>
                        setPendingRoleChange({
                          uid: u.uid,
                          name: u.displayName,
                          nextRole: e.target.value as UserRole,
                        })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                    >
                      {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    {canManageUsers && u.uid !== userAccount?.uid && (
                      <button
                        type="button"
                        onClick={() => void handleToggleUserStatus(u)}
                        className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          u.status === 'active'
                            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {u.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    )}
                    {canManageUsers && (
                      <button
                        type="button"
                        onClick={() => {
                          setResetPasswordTarget(u);
                          setNewPasswordInput('');
                          setFormError(null);
                        }}
                        className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Reset Sandi
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Matriks Izin Granular per Peran ({permissions.length} Izin)
                </h4>
                <p className="text-xs text-slate-500">
                  Pilih peran untuk meninjau atau memperbarui izin API & navigasi secara terpusat.
                </p>
              </div>
              {canManageRoles && selectedMatrixRole !== 'super_admin' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveRolePermissions()}
                  className="min-h-[38px] rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  {saving
                    ? 'Menyimpan...'
                    : `Simpan Izin ${ROLE_LABELS[selectedMatrixRole]}`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 px-6 py-3">
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => handleSelectMatrixRole(role)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    selectedMatrixRole === role
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
              {permissions.map((perm) => {
                const enabled = activeMatrixPermissions.includes(perm.code);
                const editable = canManageRoles && selectedMatrixRole !== 'super_admin';
                return (
                  <label
                    key={perm.id}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                      enabled
                        ? 'border-blue-200 bg-blue-50/40'
                        : 'border-slate-200 bg-slate-50/60'
                    } ${editable ? 'cursor-pointer hover:border-blue-300' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={!editable}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setMatrixDraft((prev) => {
                          const base =
                            prev.length > 0
                              ? prev
                              : rolePermissions[selectedMatrixRole] ||
                                DEFAULT_ROLE_PERMISSIONS[selectedMatrixRole] ||
                                [];
                          if (checked) {
                            return base.includes(perm.code) ? base : [...base, perm.code];
                          }
                          return base.filter((c) => c !== perm.code);
                        });
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-blue-700">{perm.code}</p>
                      <p className="mt-0.5 text-xs font-medium text-slate-900">
                        {perm.module} · {perm.action}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{perm.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {selectedEmp && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="h-full w-full max-w-md overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <Avatar src={selectedEmp.avatarUrl} name={selectedEmp.fullName} size="lg" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{selectedEmp.fullName}</h3>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono">{selectedEmp.nip}</span> · {selectedEmp.jobTitle}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {canManageEmployees && (
                  <button
                    type="button"
                    onClick={openEditEmployeeModal}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                )}
                {canManageEmployees &&
                  selectedEmp.status !== 'inactive' &&
                  selectedEmp.uid !== userAccount?.uid && (
                    <button
                      type="button"
                      onClick={() => {
                        setTerminateTarget(selectedEmp);
                        setTerminateReason('');
                        setTerminateError(null);
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      <span>Berhentikan</span>
                    </button>
                  )}
                {canManageEmployees && selectedEmp.status === 'inactive' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleReactivateEmployee(selectedEmp)}
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Aktifkan</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedEmp(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {selectedEmp.status === 'inactive' && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                <p className="font-semibold">Status: Nonaktif / Diberhentikan</p>
                {selectedEmp.terminationReason && (
                  <p className="mt-1 text-red-800">Alasan: {selectedEmp.terminationReason}</p>
                )}
                <p className="mt-1 text-[11px] text-red-700">
                  Akun demo login instan dinonaktifkan; riwayat slip gaji dan presensi tetap
                  terjaga untuk kebutuhan audit.
                </p>
              </div>
            )}

            <dl className="mt-5 space-y-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Departemen</dt>
                <dd className="font-medium text-slate-900">{selectedEmp.departmentName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Status Kerja</dt>
                <dd className="font-medium text-slate-900">{selectedEmp.employmentType}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Tanggal Bergabung</dt>
                <dd className="font-mono text-slate-900">{formatDateIndo(selectedEmp.joinDate)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Kuota Cuti Tahunan</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  Terpakai {selectedEmp.leaveUsedAnnual} / {selectedEmp.leaveQuotaAnnual} hari
                </dd>
              </div>
            </dl>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <h4 className="text-xs font-semibold tracking-wide text-slate-500">
                Data Kompensasi & Kontak Terisolasi
              </h4>
              {!canReadCompensation && selectedEmp.uid !== userAccount?.uid ? (
                <p className="mt-2 text-xs text-slate-500">
                  Data gaji dan kontak pribadi dilindungi aturan isolasi PII dan hanya dapat diakses
                  oleh karyawan bersangkutan, HR Admin, Manajemen, atau Super Admin.
                </p>
              ) : loadingComp ? (
                <p className="mt-3 text-xs text-slate-500">Memuat data kompensasi terproteksi...</p>
              ) : selectedComp ? (
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Gaji Pokok</dt>
                    <dd className="font-mono font-semibold tabular-nums text-slate-900">
                      {formatRupiah(selectedComp.baseSalary)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Tunjangan Tetap</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {formatRupiah(selectedComp.fixedAllowance)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Rekening Payroll</dt>
                    <dd className="font-mono text-xs text-slate-900">
                      {selectedComp.bankName} · {selectedComp.bankAccountMasked}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Telepon</dt>
                    <dd className="font-mono text-xs text-slate-900">{selectedComp.phone}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-500">Domisili</dt>
                    <dd className="text-right text-xs text-slate-800">{selectedComp.address}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  Belum ada rincian kompensasi tercatat.
                </p>
              )}
            </div>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <div className="flex items-center gap-2">
                <Briefcase className="h-3.5 w-3.5 text-blue-700" />
                <h4 className="text-xs font-semibold tracking-wide text-slate-700">
                  Riwayat Pekerjaan
                </h4>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                {(selectedEmp.workHistory ?? []).map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                  >
                    <span>{item}</span>
                    {canManageEmployees && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveWorkHistory(idx)}
                        aria-label="Hapus riwayat pekerjaan"
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-700 cursor-pointer shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
                {(selectedEmp.workHistory ?? []).length === 0 && (
                  <li className="text-slate-500">Belum ada catatan riwayat pekerjaan.</li>
                )}
              </ul>
              {canManageEmployees && (
                <form onSubmit={(e) => void handleAddWorkHistory(e)} className="mt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={newHistoryItem}
                    onChange={(e) => setNewHistoryItem(e.target.value)}
                    placeholder="Tambah riwayat jabatan..."
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Tambah
                  </button>
                </form>
              )}
            </div>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <div className="flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-blue-700" />
                <h4 className="text-xs font-semibold tracking-wide text-slate-700">
                  Dokumen Karyawan
                </h4>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700">
                {(selectedEmp.documentItems ?? []).map((docName, idx) => (
                  <li
                    key={idx}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"
                  >
                    <span>{docName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-medium text-emerald-700">Terverifikasi</span>
                      {canManageEmployees && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveDocumentItem(idx)}
                          aria-label={`Hapus dokumen ${docName}`}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-red-700 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
                {(selectedEmp.documentItems ?? []).length === 0 && (
                  <li className="text-slate-500">Belum ada dokumen terdata.</li>
                )}
              </ul>
              {canManageEmployees && (
                <form onSubmit={(e) => void handleAddDocumentItem(e)} className="mt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={newDocItem}
                    onChange={(e) => setNewDocItem(e.target.value)}
                    placeholder="Tambah nama dokumen (mis. BPJS/SK)..."
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Simpan
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {showAddEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleCreateEmployee(e)}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Tambah Karyawan Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddEmp(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">NIP</label>
                <input
                  required
                  value={empForm.nip}
                  onChange={(e) => setEmpForm({ ...empForm, nip: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Lengkap</label>
                <input
                  required
                  value={empForm.fullName}
                  onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })}
                  placeholder="Contoh: Reza Pratama"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Jabatan</label>
                <input
                  required
                  value={empForm.jobTitle}
                  onChange={(e) => setEmpForm({ ...empForm, jobTitle: e.target.value })}
                  placeholder="Contoh: Product Analyst"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Departemen</label>
                <select
                  value={empForm.departmentId}
                  onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Status Kerja</label>
                <select
                  value={empForm.employmentType}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, employmentType: e.target.value as EmploymentType })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="Tetap">Tetap</option>
                  <option value="Kontrak">Kontrak</option>
                  <option value="Probation">Probation</option>
                  <option value="Magang">Magang</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tanggal Bergabung
                </label>
                <input
                  type="date"
                  required
                  value={empForm.joinDate}
                  onChange={(e) => setEmpForm({ ...empForm, joinDate: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Gaji Pokok (IDR)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={empForm.baseSalary}
                  onChange={(e) => setEmpForm({ ...empForm, baseSalary: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tunjangan Tetap (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={empForm.fixedAllowance}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, fixedAllowance: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  Peran Akun Demo Online (Langsung Aktif untuk Login 1-Klik)
                </label>
                <select
                  value={empForm.role}
                  onChange={(e) =>
                    setEmpForm({ ...empForm, role: e.target.value as UserRole })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  {(Object.keys(ROLE_LABELS) as UserRole[])
                    .filter((r) => r !== 'super_admin' || userAccount?.role === 'super_admin')
                    .map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Setelah disimpan, kartu login demo instan untuk karyawan baru langsung muncul di
                  halaman masuk secara real-time.
                </p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAddEmp(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Karyawan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleCreateDept(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingDept ? `Edit Departemen · ${editingDept.code}` : 'Tambah Departemen'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddDept(false);
                  setEditingDept(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}
            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Departemen</label>
                <input
                  required
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  placeholder="Contoh: Riset & Inovasi"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Kode Singkat</label>
                <input
                  required
                  maxLength={12}
                  value={deptForm.code}
                  onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                  placeholder="Contoh: RND"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Divisi Induk</label>
                <input
                  required
                  value={deptForm.divisionName}
                  onChange={(e) => setDeptForm({ ...deptForm, divisionName: e.target.value })}
                  placeholder="Contoh: Divisi Digital & Inovasi"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Kepala Departemen
                </label>
                <input
                  required
                  value={deptForm.headName}
                  onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })}
                  placeholder="Nama penanggung jawab"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Deskripsi</label>
                <textarea
                  rows={2}
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAddDept(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Simpan</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {showEditEmp && selectedEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleSaveEditEmployee(e)}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Edit Data & Kompensasi Karyawan
                </h3>
                <p className="text-xs text-slate-500 font-mono">{selectedEmp.nip}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditEmp(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                <span>{formError}</span>
                {editConflict && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleReloadLatest(selectedEmp.id).then(() => {
                        setShowEditEmp(false);
                      });
                    }}
                    className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
                  >
                    Muat Data Terbaru
                  </button>
                )}
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Lengkap</label>
                <input
                  required
                  value={editEmpForm.fullName}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, fullName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Jabatan</label>
                <input
                  required
                  value={editEmpForm.jobTitle}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, jobTitle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Departemen</label>
                <select
                  value={editEmpForm.departmentId}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, departmentId: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Atasan Langsung</label>
                <select
                  value={editEmpForm.managerEmployeeId}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, managerEmployeeId: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">Pimpinan Puncak (Tanpa Atasan)</option>
                  {employees
                    .filter((m) => m.id !== selectedEmp.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.jobTitle})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Tipe Kerja</label>
                <select
                  value={editEmpForm.employmentType}
                  onChange={(e) =>
                    setEditEmpForm({
                      ...editEmpForm,
                      employmentType: e.target.value as EmploymentType,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="Tetap">Tetap</option>
                  <option value="Kontrak">Kontrak</option>
                  <option value="Probation">Probation</option>
                  <option value="Magang">Magang</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Status</label>
                <select
                  value={editEmpForm.status}
                  onChange={(e) =>
                    setEditEmpForm({
                      ...editEmpForm,
                      status: e.target.value as EmployeeStatus,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="active">Aktif</option>
                  <option value="on_leave">Sedang Cuti</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Shift Kerja</label>
                <select
                  value={editEmpForm.shiftId}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, shiftId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime}-{s.endTime})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Kuota Cuti Tahunan (Hari)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={editEmpForm.leaveQuotaAnnual}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, leaveQuotaAnnual: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Gaji Pokok (IDR)</label>
                <input
                  type="number"
                  min={0}
                  value={editEmpForm.baseSalary}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, baseSalary: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tunjangan Tetap (IDR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editEmpForm.fixedAllowance}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, fixedAllowance: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Telepon</label>
                <input
                  value={editEmpForm.phone}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Rekening Payroll</label>
                <input
                  value={editEmpForm.bankAccountMasked}
                  onChange={(e) =>
                    setEditEmpForm({ ...editEmpForm, bankAccountMasked: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">Domisili</label>
                <input
                  value={editEmpForm.address}
                  onChange={(e) => setEditEmpForm({ ...editEmpForm, address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowEditEmp(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleCreatePosition(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingPos ? `Edit Jabatan · ${editingPos.code}` : 'Tambah Master Jabatan'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddPos(false);
                  setEditingPos(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Kode Jabatan</label>
                  <input
                    required
                    value={posForm.code}
                    onChange={(e) => setPosForm({ ...posForm, code: e.target.value })}
                    placeholder="OPS-LEAD"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Grade</label>
                  <input
                    required
                    value={posForm.gradeLevel}
                    onChange={(e) => setPosForm({ ...posForm, gradeLevel: e.target.value })}
                    placeholder="L4"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Nama Jabatan</label>
                <input
                  required
                  value={posForm.title}
                  onChange={(e) => setPosForm({ ...posForm, title: e.target.value })}
                  placeholder="Contoh: Operations Lead"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Departemen</label>
                <select
                  value={posForm.departmentId}
                  onChange={(e) => setPosForm({ ...posForm, departmentId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Gaji Min (IDR)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={posForm.baseSalaryMin}
                    onChange={(e) =>
                      setPosForm({ ...posForm, baseSalaryMin: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Gaji Maks (IDR)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={posForm.baseSalaryMax}
                    onChange={(e) =>
                      setPosForm({ ...posForm, baseSalaryMax: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={posForm.isLeadership}
                  onChange={(e) => setPosForm({ ...posForm, isLeadership: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Jabatan Pimpinan / Struktural</span>
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setShowAddPos(false)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Jabatan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {resetPasswordTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleAdminResetPassword(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Reset Kata Sandi Akun</h3>
                <p className="text-xs text-slate-500">
                  {resetPasswordTarget.displayName} ({resetPasswordTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetPasswordTarget(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {formError}
              </div>
            )}
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700">
                Kata Sandi Baru (Minimal 6 karakter)
              </label>
              <input
                type="password"
                minLength={6}
                required
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Masukkan kata sandi baru..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setResetPasswordTarget(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Sandi Baru'}
              </button>
            </div>
          </form>
        </div>
      )}

      {terminateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={(e) => void handleConfirmTerminate(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Berhentikan / Nonaktifkan Karyawan
                </h3>
                <p className="text-xs text-slate-500">
                  {terminateTarget.fullName} ({terminateTarget.nip})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTerminateTarget(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {terminateError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                {terminateError}
              </div>
            )}

            <div className="mt-4 space-y-3">
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 leading-relaxed">
                Tindakan ini melakukan <strong>soft delete</strong>: akun demo instan langsung
                dinonaktifkan dan sesi aktif dicabut real-time, sedangkan riwayat slip gaji,
                presensi, dan cuti tetap tersimpan utuh.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Alasan Pemberhentian / Pengurangan (Wajib)
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={terminateReason}
                  onChange={(e) => setTerminateReason(e.target.value)}
                  placeholder="Contoh: Kontrak selesai / PHK sesuai keputusan manajemen..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setTerminateTarget(null)}
                className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Memproses...' : 'Konfirmasi Berhentikan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRoleChange)}
        title="Ubah Hak Akses RBAC?"
        description={
          pendingRoleChange
            ? `Peran akun ${pendingRoleChange.name} akan diubah menjadi ${ROLE_LABELS[pendingRoleChange.nextRole]} dan langsung berlaku di database.`
            : ''
        }
        confirmLabel="Ya, Ubah Peran"
        onCancel={() => setPendingRoleChange(null)}
        onConfirm={async () => {
          if (!pendingRoleChange) return;
          const target = pendingRoleChange;
          setPendingRoleChange(null);
          await handleRoleChange(target.uid, target.nextRole);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteDeptTarget)}
        title="Hapus Departemen?"
        description={
          deleteDeptTarget
            ? `Departemen "${deleteDeptTarget.name}" (${deleteDeptTarget.code}) akan dihapus permanen. Pastikan tidak ada karyawan atau jabatan aktif di dalamnya.`
            : ''
        }
        confirmLabel="Ya, Hapus Departemen"
        variant="danger"
        loading={saving}
        onCancel={() => setDeleteDeptTarget(null)}
        onConfirm={async () => {
          if (!deleteDeptTarget) return;
          const target = deleteDeptTarget;
          setDeleteDeptTarget(null);
          setSaving(true);
          try {
            await deleteDepartment(target.id);
            setFeedbackMsg(`Departemen "${target.name}" berhasil dihapus.`);
          } catch (err) {
            setConflictMsg(err instanceof Error ? err.message : 'Gagal menghapus departemen.');
          } finally {
            setSaving(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deletePosTarget)}
        title="Hapus Master Jabatan?"
        description={
          deletePosTarget
            ? `Master jabatan "${deletePosTarget.title}" (${deletePosTarget.code}) akan dihapus permanen.`
            : ''
        }
        confirmLabel="Ya, Hapus Jabatan"
        variant="danger"
        loading={saving}
        onCancel={() => setDeletePosTarget(null)}
        onConfirm={async () => {
          if (!deletePosTarget) return;
          const target = deletePosTarget;
          setDeletePosTarget(null);
          setSaving(true);
          try {
            await deletePosition(target.id);
            setFeedbackMsg(`Master jabatan "${target.title}" berhasil dihapus.`);
          } catch (err) {
            setConflictMsg(err instanceof Error ? err.message : 'Gagal menghapus jabatan.');
          } finally {
            setSaving(false);
          }
        }}
      />
    </div>
  );
};
