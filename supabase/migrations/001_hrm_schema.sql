-- ============================================================================
-- KaryaNusa HRM - PostgreSQL / Supabase Migration 001: Core Schema (21 Tables)
-- ============================================================================
-- Memenuhi 20+ tabel relasional dengan UUID PK, Foreign Key, Unique Constraints,
-- Timestamps (created_at, updated_at), Soft Delete (deleted_at), serta
-- fungsi transaksional PL/pgSQL untuk proses kritikal (cuti & payroll).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ----------------------------------------------------------------------------
-- 1. roles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  hierarchy_level SMALLINT NOT NULL DEFAULT 10,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_roles_code CHECK (code IN ('super_admin', 'hrd', 'management', 'supervisor', 'employee'))
);

-- ----------------------------------------------------------------------------
-- 2. permissions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  module VARCHAR(50) NOT NULL,
  action VARCHAR(40) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2b. role_permissions (M:N junction antara roles & permissions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_role_permission UNIQUE (role_id, permission_id)
);

-- ----------------------------------------------------------------------------
-- 3. profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  external_uid VARCHAR(128) NOT NULL UNIQUE,
  email VARCHAR(160) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_profiles_status CHECK (status IN ('active', 'inactive'))
);

-- ----------------------------------------------------------------------------
-- 4. departments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(24) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  division_name VARCHAR(100) NOT NULL DEFAULT 'Divisi Operasional',
  head_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  head_name VARCHAR(120) NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 5. positions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.positions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  title VARCHAR(100) NOT NULL,
  department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  grade_level VARCHAR(20) NOT NULL DEFAULT 'L3',
  base_salary_min NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (base_salary_min >= 0),
  base_salary_max NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (base_salary_max >= base_salary_min),
  is_leadership BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 6. attendance_locations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  address VARCHAR(240) NOT NULL,
  latitude NUMERIC(9, 6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9, 6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_meters INTEGER NOT NULL DEFAULT 250 CHECK (radius_meters BETWEEN 20 AND 10000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 7. shifts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  grace_minutes SMALLINT NOT NULL DEFAULT 15 CHECK (grace_minutes BETWEEN 0 AND 120),
  work_days_label VARCHAR(60) NOT NULL DEFAULT 'Senin - Jumat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

-- ----------------------------------------------------------------------------
-- 8. employees
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  nip VARCHAR(32) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  national_id_masked VARCHAR(32) NOT NULL DEFAULT '',
  phone VARCHAR(32) NOT NULL DEFAULT '',
  address VARCHAR(300) NOT NULL DEFAULT '',
  department_id UUID NOT NULL REFERENCES public.departments(id) ON DELETE RESTRICT,
  position_id UUID REFERENCES public.positions(id) ON DELETE SET NULL,
  job_title VARCHAR(100) NOT NULL,
  manager_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  shift_id UUID NOT NULL REFERENCES public.shifts(id) ON DELETE RESTRICT,
  work_location_id UUID NOT NULL REFERENCES public.attendance_locations(id) ON DELETE RESTRICT,
  employment_type VARCHAR(20) NOT NULL DEFAULT 'Tetap',
  join_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  avatar_url TEXT NOT NULL DEFAULT '',
  bank_name VARCHAR(60) NOT NULL DEFAULT 'BCA',
  bank_account_masked VARCHAR(40) NOT NULL DEFAULT '****-****-0000',
  work_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  document_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_employees_type CHECK (employment_type IN ('Tetap', 'Kontrak', 'Probation', 'Magang')),
  CONSTRAINT chk_employees_status CHECK (status IN ('active', 'on_leave', 'inactive')),
  CONSTRAINT chk_employees_no_self_mgr CHECK (manager_employee_id IS NULL OR manager_employee_id <> id)
);

-- ----------------------------------------------------------------------------
-- 9. employment_contracts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employment_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_number VARCHAR(48) NOT NULL UNIQUE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  contract_type VARCHAR(20) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  base_salary NUMERIC(14, 2) NOT NULL CHECK (base_salary >= 0),
  fixed_allowance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (fixed_allowance >= 0),
  meal_allowance_per_day NUMERIC(12, 2) NOT NULL DEFAULT 50000 CHECK (meal_allowance_per_day >= 0),
  transport_allowance_per_day NUMERIC(12, 2) NOT NULL DEFAULT 40000 CHECK (transport_allowance_per_day >= 0),
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  document_url TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_contract_type CHECK (contract_type IN ('Tetap', 'Kontrak', 'Probation', 'Magang')),
  CONSTRAINT chk_contract_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

-- ----------------------------------------------------------------------------
-- 10. attendance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  shift_id UUID NOT NULL REFERENCES public.shifts(id) ON DELETE RESTRICT,
  location_id UUID NOT NULL REFERENCES public.attendance_locations(id) ON DELETE RESTRICT,
  work_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL,
  check_out_at TIMESTAMPTZ,
  check_in_lat NUMERIC(9, 6) NOT NULL CHECK (check_in_lat BETWEEN -90 AND 90),
  check_in_lng NUMERIC(9, 6) NOT NULL CHECK (check_in_lng BETWEEN -180 AND 180),
  distance_meters INTEGER NOT NULL DEFAULT 0 CHECK (distance_meters >= 0),
  work_mode VARCHAR(16) NOT NULL DEFAULT 'onsite',
  status VARCHAR(24) NOT NULL DEFAULT 'on_time',
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  work_duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK (work_duration_minutes BETWEEN 0 AND 1440),
  early_leave_minutes INTEGER NOT NULL DEFAULT 0 CHECK (early_leave_minutes BETWEEN 0 AND 1440),
  overtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes BETWEEN 0 AND 720),
  photo_data_url TEXT NOT NULL DEFAULT '',
  notes VARCHAR(240) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT uq_attendance_employee_date UNIQUE (employee_id, work_date),
  CONSTRAINT chk_attendance_mode CHECK (work_mode IN ('onsite', 'wfh', 'field')),
  CONSTRAINT chk_attendance_status CHECK (status IN ('on_time', 'late', 'outside_radius'))
);

-- ----------------------------------------------------------------------------
-- 11. leave_types
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(24) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  default_quota SMALLINT NOT NULL DEFAULT 12 CHECK (default_quota >= 0),
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  requires_hr_approval BOOLEAN NOT NULL DEFAULT TRUE,
  deducts_annual_quota BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 12. leave_balances
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  year SMALLINT NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  total_quota SMALLINT NOT NULL DEFAULT 12 CHECK (total_quota >= 0),
  used_days SMALLINT NOT NULL DEFAULT 0 CHECK (used_days >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_leave_balance_emp_type_year UNIQUE (employee_id, leave_type_id, year),
  CONSTRAINT chk_leave_balance_quota CHECK (used_days <= total_quota)
);

-- ----------------------------------------------------------------------------
-- 13. leave_requests
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days SMALLINT NOT NULL CHECK (total_days BETWEEN 1 AND 90),
  reason VARCHAR(400) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_supervisor',
  supervisor_actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  supervisor_decision_note VARCHAR(240) NOT NULL DEFAULT '',
  supervisor_decided_at TIMESTAMPTZ,
  hrd_actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  hrd_decision_note VARCHAR(240) NOT NULL DEFAULT '',
  hrd_decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_leave_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_leave_status CHECK (status IN ('pending_supervisor', 'pending_hrd', 'approved', 'rejected', 'cancelled'))
);

-- ----------------------------------------------------------------------------
-- 14. payroll
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_key CHAR(7) NOT NULL UNIQUE,
  period_label VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  total_employees INTEGER NOT NULL DEFAULT 0 CHECK (total_employees >= 0),
  total_gross_pay NUMERIC(16, 2) NOT NULL DEFAULT 0 CHECK (total_gross_pay >= 0),
  total_deductions NUMERIC(16, 2) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
  total_net_pay NUMERIC(16, 2) NOT NULL DEFAULT 0 CHECK (total_net_pay >= 0),
  created_by_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  finalized_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_payroll_period CHECK (period_key ~ '^\d{4}-\d{2}$'),
  CONSTRAINT chk_payroll_status CHECK (status IN ('draft', 'finalized', 'paid'))
);

-- ----------------------------------------------------------------------------
-- 15. payroll_details
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_details (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_id UUID NOT NULL REFERENCES public.payroll(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  present_days SMALLINT NOT NULL DEFAULT 0 CHECK (present_days BETWEEN 0 AND 31),
  late_count SMALLINT NOT NULL DEFAULT 0 CHECK (late_count BETWEEN 0 AND 31),
  leave_days SMALLINT NOT NULL DEFAULT 0 CHECK (leave_days BETWEEN 0 AND 31),
  base_salary NUMERIC(14, 2) NOT NULL CHECK (base_salary >= 0),
  fixed_allowance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (fixed_allowance >= 0),
  attendance_allowance NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (attendance_allowance >= 0),
  overtime_pay NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (overtime_pay >= 0),
  late_deduction NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (late_deduction >= 0),
  bpjs_deduction NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (bpjs_deduction >= 0),
  tax_pph21 NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (tax_pph21 >= 0),
  net_salary NUMERIC(14, 2) NOT NULL CHECK (net_salary >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT uq_payroll_detail_run_emp UNIQUE (payroll_id, employee_id),
  CONSTRAINT chk_payslip_status CHECK (status IN ('draft', 'published', 'paid'))
);

-- ----------------------------------------------------------------------------
-- 16. performance_reviews
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.performance_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_code VARCHAR(32) NOT NULL,
  cycle_title VARCHAR(120) NOT NULL,
  period_label VARCHAR(60) NOT NULL,
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  reviewer_employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  kpi_summary VARCHAR(200) NOT NULL,
  kpi_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  self_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (self_score BETWEEN 0 AND 100),
  manager_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (manager_score BETWEEN 0 AND 100),
  final_score NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (final_score BETWEEN 0 AND 100),
  self_summary VARCHAR(400) NOT NULL DEFAULT '',
  manager_feedback VARCHAR(400) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'assigned',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT uq_perf_cycle_emp UNIQUE (cycle_code, employee_id),
  CONSTRAINT chk_perf_status CHECK (status IN ('assigned', 'self_submitted', 'reviewed'))
);

-- ----------------------------------------------------------------------------
-- 17. announcements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(140) NOT NULL,
  category VARCHAR(24) NOT NULL DEFAULT 'hr_info',
  content TEXT NOT NULL,
  target_role_code VARCHAR(32) NOT NULL DEFAULT 'all',
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  published_by_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_ann_category CHECK (category IN ('kebijakan', 'hr_info', 'acara', 'darurat')),
  CONSTRAINT chk_ann_target CHECK (target_role_code IN ('all', 'super_admin', 'hrd', 'management', 'supervisor', 'employee'))
);

-- ----------------------------------------------------------------------------
-- 18. notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_employee_id UUID REFERENCES public.employees(id) ON DELETE CASCADE,
  type VARCHAR(32) NOT NULL,
  title VARCHAR(120) NOT NULL,
  message VARCHAR(400) NOT NULL,
  related_module VARCHAR(40) NOT NULL DEFAULT 'general',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_notif_type CHECK (type IN ('approval_update', 'attendance_reminder', 'announcement', 'payroll_info', 'kpi_update'))
);

-- ----------------------------------------------------------------------------
-- 19. audit_logs (Append-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email VARCHAR(160) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(80) NOT NULL,
  target_table VARCHAR(60) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  summary VARCHAR(300) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 20. company_settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name VARCHAR(140) NOT NULL DEFAULT 'PT KaryaNusa Teknologi',
  app_name VARCHAR(80) NOT NULL DEFAULT 'KaryaNusa HRM',
  office_city VARCHAR(80) NOT NULL DEFAULT 'Jakarta',
  default_work_hours NUMERIC(4, 2) NOT NULL DEFAULT 8.00 CHECK (default_work_hours BETWEEN 4 AND 12),
  late_deduction_per_incident NUMERIC(12, 2) NOT NULL DEFAULT 50000 CHECK (late_deduction_per_incident >= 0),
  overtime_rate_per_hour NUMERIC(12, 2) NOT NULL DEFAULT 75000 CHECK (overtime_rate_per_hour >= 0),
  bpjs_employee_percent NUMERIC(5, 2) NOT NULL DEFAULT 2.00 CHECK (bpjs_employee_percent BETWEEN 0 AND 15),
  pph21_flat_percent NUMERIC(5, 2) NOT NULL DEFAULT 3.50 CHECK (pph21_flat_percent BETWEEN 0 AND 35),
  updated_by_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- Transactional Stored Functions (ACID Atomicity)
-- ============================================================================

-- A. Transaksi Persetujuan Cuti + Pemotongan Saldo Kuota Tahunan
CREATE OR REPLACE FUNCTION public.approve_leave_request_tx(
  p_request_id UUID,
  p_actor_profile_id UUID,
  p_stage VARCHAR,
  p_approved BOOLEAN,
  p_note VARCHAR
) RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_req public.leave_requests;
  v_leave_type public.leave_types;
  v_year SMALLINT;
BEGIN
  SELECT * INTO v_req
  FROM public.leave_requests
  WHERE id = p_request_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave request % not found', p_request_id;
  END IF;

  IF v_req.status IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Leave request % is already finalized (%)', p_request_id, v_req.status;
  END IF;

  IF NOT p_approved THEN
    UPDATE public.leave_requests
    SET status = 'rejected',
        supervisor_actor_id = CASE WHEN p_stage = 'supervisor' THEN p_actor_profile_id ELSE supervisor_actor_id END,
        supervisor_decision_note = CASE WHEN p_stage = 'supervisor' THEN p_note ELSE supervisor_decision_note END,
        supervisor_decided_at = CASE WHEN p_stage = 'supervisor' THEN NOW() ELSE supervisor_decided_at END,
        hrd_actor_id = CASE WHEN p_stage <> 'supervisor' THEN p_actor_profile_id ELSE hrd_actor_id END,
        hrd_decision_note = CASE WHEN p_stage <> 'supervisor' THEN p_note ELSE hrd_decision_note END,
        hrd_decided_at = CASE WHEN p_stage <> 'supervisor' THEN NOW() ELSE hrd_decided_at END
    WHERE id = p_request_id
    RETURNING * INTO v_req;

    RETURN v_req;
  END IF;

  IF p_stage = 'supervisor' THEN
    UPDATE public.leave_requests
    SET status = 'pending_hrd',
        supervisor_actor_id = p_actor_profile_id,
        supervisor_decision_note = p_note,
        supervisor_decided_at = NOW()
    WHERE id = p_request_id
    RETURNING * INTO v_req;
    RETURN v_req;
  END IF;

  SELECT * INTO v_leave_type FROM public.leave_types WHERE id = v_req.leave_type_id;
  v_year := EXTRACT(YEAR FROM v_req.start_date)::SMALLINT;

  IF v_leave_type.deducts_annual_quota THEN
    UPDATE public.leave_balances
    SET used_days = used_days + v_req.total_days
    WHERE employee_id = v_req.employee_id
      AND leave_type_id = v_req.leave_type_id
      AND year = v_year
      AND (used_days + v_req.total_days) <= total_quota;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient leave quota for employee % in year %', v_req.employee_id, v_year;
    END IF;
  END IF;

  UPDATE public.leave_requests
  SET status = 'approved',
      hrd_actor_id = p_actor_profile_id,
      hrd_decision_note = p_note,
      hrd_decided_at = NOW()
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;
