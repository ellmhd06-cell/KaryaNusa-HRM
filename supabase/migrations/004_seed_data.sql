-- ============================================================================
-- KaryaNusa HRM - PostgreSQL / Supabase Migration 004: Development Seed Data
-- ============================================================================

INSERT INTO public.roles (id, code, name, description, hierarchy_level) VALUES
  ('10000000-0000-0000-0000-000000000001', 'super_admin', 'Super Admin', 'Kendali penuh seluruh modul, RBAC, dan konfigurasi perusahaan', 100),
  ('10000000-0000-0000-0000-000000000002', 'hrd', 'HRD & People Ops', 'Operasional SDM, kontrak, cuti final, payroll, dan pengumuman', 90),
  ('10000000-0000-0000-0000-000000000003', 'management', 'Manajemen Eksekutif', 'Manajer puncak dengan kendali edit strategis lintas unit', 85),
  ('10000000-0000-0000-0000-000000000004', 'supervisor', 'Supervisor', 'Persetujuan cuti tahap 1 dan evaluasi KPI anggota tim', 50),
  ('10000000-0000-0000-0000-000000000005', 'employee', 'Karyawan', 'Akses mandiri absensi GPS, cuti, slip gaji, pengumuman, dan profil', 10)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (id, code, module, action, description) VALUES
  ('20000000-0000-0000-0000-000000000001', 'employees.manage', 'employees', 'manage', 'Tambah, ubah, dan kelola data induk karyawan & kontrak'),
  ('20000000-0000-0000-0000-000000000002', 'organization.manage', 'organization', 'manage', 'Kelola departemen, divisi, jabatan, dan hierarki atasan'),
  ('20000000-0000-0000-0000-000000000003', 'attendance.manage', 'attendance', 'manage', 'Kelola shift, geofence GPS, dan koreksi absensi'),
  ('20000000-0000-0000-0000-000000000004', 'leaves.approve_final', 'leaves', 'approve_final', 'Persetujuan final cuti dan sinkronisasi saldo kuota'),
  ('20000000-0000-0000-0000-000000000005', 'payroll.manage', 'payroll', 'manage', 'Hitung payroll bulanan, terbitkan slip gaji, dan tandai lunas'),
  ('20000000-0000-0000-0000-000000000006', 'performance.manage', 'performance', 'manage', 'Tetapkan siklus KPI dan lakukan penilaian berkala'),
  ('20000000-0000-0000-0000-000000000007', 'communications.manage', 'communications', 'manage', 'Terbitkan pengumuman dan pengingat absensi massal'),
  ('20000000-0000-0000-0000-000000000008', 'settings.manage', 'settings', 'manage', 'Ubah pengaturan perusahaan, tarif lembur/pajak, dan hak akses RBAC')
ON CONFLICT (code) DO NOTHING;

-- Assign all permissions to super_admin, hrd, management
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code IN ('super_admin', 'hrd', 'management')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Profiles (5 demo accounts)
INSERT INTO public.profiles (id, external_uid, email, display_name, avatar_url, role_id) VALUES
  ('30000000-0000-0000-0000-000000000001', 'usr-admin-utama', 'fadelmhdpasha@gmail.com', 'Fadel Pasha', '/src/assets/images/avatar_super_admin_1796082528305.jpg', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', 'usr-nadia-hr', 'nadia.kusuma@karyanusa.co.id', 'Nadia Kusuma', '/src/assets/images/avatar_hr_director_1796013539214.jpg', '10000000-0000-0000-0000-000000000002'),
  ('30000000-0000-0000-0000-000000000003', 'usr-ratna-fin', 'ratna.wijaya@karyanusa.co.id', 'Ratna Wijaya', '/src/assets/images/avatar_finance_exec_1796082528318.jpg', '10000000-0000-0000-0000-000000000003'),
  ('30000000-0000-0000-0000-000000000004', 'usr-bagas-tech', 'bagas.pratama@karyanusa.co.id', 'Bagas Pratama', '/src/assets/images/avatar_tech_lead_1796013539468.jpg', '10000000-0000-0000-0000-000000000004'),
  ('30000000-0000-0000-0000-000000000005', 'usr-sinta-eng', 'sinta.maharani@karyanusa.co.id', 'Sinta Maharani', '/src/assets/images/avatar_staff_member_1796013539166.jpg', '10000000-0000-0000-0000-000000000005')
ON CONFLICT (external_uid) DO NOTHING;

-- Departments
INSERT INTO public.departments (id, code, name, division_name, head_profile_id, head_name, description) VALUES
  ('40000000-0000-0000-0000-000000000001', 'OPS', 'SDM & Operasional', 'Divisi Korporat & People', '30000000-0000-0000-0000-000000000002', 'Nadia Kusuma', 'Tata kelola talenta, hubungan industrial, dan kepatuhan operasional.'),
  ('40000000-0000-0000-0000-000000000002', 'TECH', 'Teknologi & Produk', 'Divisi Digital & Inovasi', '30000000-0000-0000-0000-000000000004', 'Bagas Pratama', 'Pengembangan platform enterprise dan infrastruktur cloud.'),
  ('40000000-0000-0000-0000-000000000003', 'FIN', 'Keuangan & Akuntansi', 'Divisi Keuangan Korporat', '30000000-0000-0000-0000-000000000003', 'Ratna Wijaya', 'Pengendalian anggaran, payroll, dan pelaporan pajak PPh 21.')
ON CONFLICT (code) DO NOTHING;

-- Positions
INSERT INTO public.positions (id, code, title, department_id, grade_level, base_salary_min, base_salary_max, is_leadership) VALUES
  ('50000000-0000-0000-0000-000000000001', 'VP-PPL', 'VP People & Architecture', '40000000-0000-0000-0000-000000000001', 'E1', 25000000, 40000000, TRUE),
  ('50000000-0000-0000-0000-000000000002', 'MGR-HR', 'HRD Operations Manager', '40000000-0000-0000-0000-000000000001', 'M2', 18000000, 28000000, TRUE),
  ('50000000-0000-0000-0000-000000000003', 'LEAD-FIN', 'Finance & Compliance Lead', '40000000-0000-0000-0000-000000000003', 'M2', 20000000, 32000000, TRUE),
  ('50000000-0000-0000-0000-000000000004', 'SUPV-ENG', 'Engineering Supervisor', '40000000-0000-0000-0000-000000000002', 'S1', 15000000, 24000000, TRUE),
  ('50000000-0000-0000-0000-000000000005', 'SR-FE', 'Senior Frontend Engineer', '40000000-0000-0000-0000-000000000002', 'P3', 12000000, 19000000, FALSE)
ON CONFLICT (code) DO NOTHING;

-- Attendance Locations & Shifts
INSERT INTO public.attendance_locations (id, code, name, address, latitude, longitude, radius_meters, is_active) VALUES
  ('60000000-0000-0000-0000-000000000001', 'HQ-JKT', 'Kantor Pusat Sudirman', 'Jl. Jend. Sudirman Kav. 52-53, Jakarta Selatan', -6.224600, 106.809700, 350, TRUE),
  ('60000000-0000-0000-0000-000000000002', 'HUB-BDG', 'Bandung Tech Hub', 'Jl. Ir. H. Juanda No. 120, Bandung', -6.889800, 107.613100, 300, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.shifts (id, code, name, start_time, end_time, grace_minutes, work_days_label) VALUES
  ('70000000-0000-0000-0000-000000000001', 'REG-08', 'Shift Reguler Pagi', '08:30', '17:30', 15, 'Senin - Jumat'),
  ('70000000-0000-0000-0000-000000000002', 'FLX-09', 'Shift Fleksibel Tech', '09:30', '18:30', 20, 'Senin - Jumat')
ON CONFLICT (code) DO NOTHING;

-- Employees
INSERT INTO public.employees (
  id, profile_id, nip, full_name, phone, address, department_id, position_id, job_title,
  manager_employee_id, shift_id, work_location_id, employment_type, join_date, status, avatar_url,
  bank_name, bank_account_masked, work_history, document_items
) VALUES
  ('80000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'KN-2024001', 'Fadel Pasha', '+62 811-9000-001', 'SCBD Lot 28, Jakarta Selatan', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'VP People & Architecture', NULL, '70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Tetap', '2023-01-10', 'active', '/src/assets/images/avatar_super_admin_1796082528305.jpg', 'BCA', '****-****-8801', '["2023-01 — VP People & Architecture"]'::jsonb, '["KTP Terverifikasi", "NPWP", "SK Direksi"]'::jsonb),
  ('80000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'KN-2024002', 'Nadia Kusuma', '+62 812-8801-1102', 'Jl. Kemang Timur No. 18, Jakarta Selatan', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'HRD Operations Manager', '80000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Tetap', '2023-04-03', 'active', '/src/assets/images/avatar_hr_director_1796013539214.jpg', 'Mandiri', '****-****-4410', '["2023-04 — HRD Operations Manager"]'::jsonb, '["KTP Terverifikasi", "NPWP", "Sertifikasi CHRP"]'::jsonb),
  ('80000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', 'KN-2024005', 'Ratna Wijaya', '+62 813-7721-5520', 'Jl. Menteng Raya No. 41, Jakarta Pusat', '40000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000003', 'Finance & Compliance Lead', '80000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', 'Tetap', '2023-06-15', 'active', '/src/assets/images/avatar_finance_exec_1796082528318.jpg', 'BCA', '****-****-9930', '["2023-06 — Finance & Compliance Lead"]'::jsonb, '["KTP Terverifikasi", "NPWP", "Brevet A/B Pajak"]'::jsonb),
  ('80000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-000000000004', 'KN-2024003', 'Bagas Pratama', '+62 812-4412-9034', 'Jl. Tebet Barat Dalam IV No. 9, Jakarta Selatan', '40000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000004', 'Engineering Supervisor', '80000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 'Tetap', '2023-09-04', 'active', '/src/assets/images/avatar_tech_lead_1796013539468.jpg', 'BNI', '****-****-2190', '["2023-09 — Engineering Supervisor"]'::jsonb, '["KTP Terverifikasi", "NPWP", "PKWTT"]'::jsonb),
  ('80000000-0000-0000-0000-000000000005', '30000000-0000-0000-0000-000000000005', 'KN-2024004', 'Sinta Maharani', '+62 815-9901-3345', 'Jl. Setiabudi Tengah No. 22, Jakarta Selatan', '40000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000005', 'Senior Frontend Engineer', '80000000-0000-0000-0000-000000000004', '70000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', 'Tetap', '2024-02-05', 'active', '/src/assets/images/avatar_staff_member_1796013539166.jpg', 'BCA', '****-****-7752', '["2024-02 — Senior Frontend Engineer"]'::jsonb, '["KTP Terverifikasi", "NPWP", "PKWTT"]'::jsonb)
ON CONFLICT (nip) DO NOTHING;

-- Employment Contracts
INSERT INTO public.employment_contracts (contract_number, employee_id, contract_type, start_date, base_salary, fixed_allowance, is_current) VALUES
  ('CTR-2024-001', '80000000-0000-0000-0000-000000000001', 'Tetap', '2023-01-10', 30000000, 5000000, TRUE),
  ('CTR-2024-002', '80000000-0000-0000-0000-000000000002', 'Tetap', '2023-04-03', 22000000, 3500000, TRUE),
  ('CTR-2024-003', '80000000-0000-0000-0000-000000000003', 'Tetap', '2023-06-15', 25000000, 4000000, TRUE),
  ('CTR-2024-004', '80000000-0000-0000-0000-000000000004', 'Tetap', '2023-09-04', 19500000, 2500000, TRUE),
  ('CTR-2024-005', '80000000-0000-0000-0000-000000000005', 'Tetap', '2024-02-05', 15500000, 1800000, TRUE)
ON CONFLICT (contract_number) DO NOTHING;

-- Leave Types & Balances
INSERT INTO public.leave_types (id, code, name, default_quota, is_paid, requires_hr_approval, deducts_annual_quota) VALUES
  ('90000000-0000-0000-0000-000000000001', 'annual', 'Cuti Tahunan', 12, TRUE, TRUE, TRUE),
  ('90000000-0000-0000-0000-000000000002', 'sick', 'Sakit', 14, TRUE, TRUE, FALSE),
  ('90000000-0000-0000-0000-000000000003', 'permission', 'Izin Tidak Masuk', 5, TRUE, TRUE, FALSE),
  ('90000000-0000-0000-0000-000000000004', 'maternity', 'Cuti Melahirkan', 90, TRUE, TRUE, FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.leave_balances (employee_id, leave_type_id, year, total_quota, used_days)
SELECT e.id, '90000000-0000-0000-0000-000000000001', 2026, 12,
  CASE WHEN e.nip = 'KN-2024004' THEN 2 WHEN e.nip IN ('KN-2024002', 'KN-2024003') THEN 1 ELSE 0 END
FROM public.employees e
ON CONFLICT (employee_id, leave_type_id, year) DO NOTHING;

-- Company Settings
INSERT INTO public.company_settings (
  id, company_name, app_name, office_city, default_work_hours,
  late_deduction_per_incident, overtime_rate_per_hour, bpjs_employee_percent, pph21_flat_percent,
  updated_by_profile_id
) VALUES (
  'a0000000-0000-0000-0000-000000000001',
  'PT KaryaNusa Teknologi',
  'KaryaNusa HRM',
  'Jakarta',
  8.00,
  50000,
  75000,
  2.00,
  3.50,
  '30000000-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

-- Sample Announcements
INSERT INTO public.announcements (title, category, content, target_role_code, is_pinned, published_by_profile_id) VALUES
  ('Pembaruan Kebijakan Jam Kerja & Toleransi Absensi GPS', 'kebijakan', 'Efektif bulan ini, seluruh karyawan WFO wajib melakukan clock-in GPS dalam radius kantor terdaftar dengan toleransi keterlambatan sesuai jadwal shift masing-masing.', 'all', TRUE, '30000000-0000-0000-0000-000000000002'),
  ('Batas Akhir Pengisian Penilaian Diri KPI Kuartal IV', 'hr_info', 'Seluruh karyawan dan supervisor dimohon menyelesaikan pengisian capaian aktual KPI paling lambat tanggal 20 bulan berjalan.', 'all', FALSE, '30000000-0000-0000-0000-000000000001')
ON CONFLICT DO NOTHING;
