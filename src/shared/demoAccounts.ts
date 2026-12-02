import type { UserRole } from './types';

export interface DemoWorkerAccount {
  id: string;
  uid: string;
  email: string;
  employeeId: string;
  nip: string;
  fullName: string;
  jobTitle: string;
  departmentName: string;
  role: UserRole;
  avatarUrl: string;
}

export const DEMO_WORKERS: DemoWorkerAccount[] = [
  {
    id: 'demo-admin',
    uid: 'usr-admin-utama',
    email: 'fadelmhdpasha@gmail.com',
    employeeId: 'emp-admin-utama',
    nip: 'KN-2024001',
    fullName: 'Fadel Pasha',
    jobTitle: 'VP People & Architecture',
    departmentName: 'SDM & Operasional',
    role: 'super_admin',
    avatarUrl: '/src/assets/images/avatar_super_admin_1796082528305.jpg',
  },
  {
    id: 'demo-hrd',
    uid: 'usr-nadia-hr',
    email: 'nadia.kusuma@karyanusa.co.id',
    employeeId: 'emp-nadia-hr',
    nip: 'KN-2024002',
    fullName: 'Nadia Kusuma',
    jobTitle: 'HRD Operations Manager',
    departmentName: 'SDM & Operasional',
    role: 'hrd',
    avatarUrl: '/src/assets/images/avatar_hr_director_1796013539214.jpg',
  },
  {
    id: 'demo-management',
    uid: 'usr-ratna-fin',
    email: 'ratna.wijaya@karyanusa.co.id',
    employeeId: 'emp-ratna-fin',
    nip: 'KN-2024005',
    fullName: 'Ratna Wijaya',
    jobTitle: 'Finance & Compliance Lead',
    departmentName: 'Keuangan & Akuntansi',
    role: 'management',
    avatarUrl: '/src/assets/images/avatar_finance_exec_1796082528318.jpg',
  },
  {
    id: 'demo-supervisor',
    uid: 'usr-bagas-tech',
    email: 'bagas.pratama@karyanusa.co.id',
    employeeId: 'emp-bagas-tech',
    nip: 'KN-2024003',
    fullName: 'Bagas Pratama',
    jobTitle: 'Engineering Supervisor',
    departmentName: 'Teknologi & Produk',
    role: 'supervisor',
    avatarUrl: '/src/assets/images/avatar_tech_lead_1796013539468.jpg',
  },
  {
    id: 'demo-employee',
    uid: 'usr-sinta-eng',
    email: 'sinta.maharani@karyanusa.co.id',
    employeeId: 'emp-sinta-eng',
    nip: 'KN-2024004',
    fullName: 'Sinta Maharani',
    jobTitle: 'Senior Frontend Engineer',
    departmentName: 'Teknologi & Produk',
    role: 'employee',
    avatarUrl: '/src/assets/images/avatar_staff_member_1796013539166.jpg',
  },
];
