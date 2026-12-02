-- ============================================================================
-- KaryaNusa HRM - PostgreSQL / Supabase Migration 003: Indexing & Triggers
-- ============================================================================

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'roles', 'permissions', 'role_permissions', 'profiles', 'departments',
    'positions', 'attendance_locations', 'shifts', 'employees',
    'employment_contracts', 'attendance', 'leave_types', 'leave_balances',
    'leave_requests', 'payroll', 'payroll_details', 'performance_reviews',
    'announcements', 'notifications', 'company_settings'
  ]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;
       CREATE TRIGGER trg_%I_updated_at
       BEFORE UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t, t, t
    );
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- Strategic Indexes (B-Tree, Composite, Partial Soft-Delete, GIN)
-- ----------------------------------------------------------------------------

-- Profiles & RBAC
CREATE INDEX IF NOT EXISTS idx_profiles_role_active
  ON public.profiles(role_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_role_permissions_role
  ON public.role_permissions(role_id);

-- Organization & Employees
CREATE INDEX IF NOT EXISTS idx_employees_department_status
  ON public.employees(department_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_employees_manager
  ON public.employees(manager_employee_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_employees_fullname_trgm
  ON public.employees USING GIN (full_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_positions_department
  ON public.positions(department_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_contracts_employee_current
  ON public.employment_contracts(employee_id, is_current) WHERE deleted_at IS NULL;

-- Attendance & Shifts
CREATE INDEX IF NOT EXISTS idx_attendance_work_date_status
  ON public.attendance(work_date DESC, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_emp_date_desc
  ON public.attendance(employee_id, work_date DESC) WHERE deleted_at IS NULL;

-- Leave Requests & Balances
CREATE INDEX IF NOT EXISTS idx_leave_requests_status_dates
  ON public.leave_requests(status, start_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leave_requests_emp_status
  ON public.leave_requests(employee_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leave_balances_emp_year
  ON public.leave_balances(employee_id, year);

-- Payroll & Payslips
CREATE INDEX IF NOT EXISTS idx_payroll_period_desc
  ON public.payroll(period_key DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payroll_details_emp_status
  ON public.payroll_details(employee_id, status) WHERE deleted_at IS NULL;

-- Performance Reviews & Comms
CREATE INDEX IF NOT EXISTS idx_perf_reviews_emp_status
  ON public.performance_reviews(employee_id, status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_perf_reviews_kpi_gin
  ON public.performance_reviews USING GIN (kpi_items);
CREATE INDEX IF NOT EXISTS idx_announcements_pinned_created
  ON public.announcements(is_pinned DESC, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications(recipient_profile_id, is_read, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_desc
  ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target
  ON public.audit_logs(target_table, target_id);
