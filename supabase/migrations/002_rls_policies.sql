-- ============================================================================
-- KaryaNusa HRM - PostgreSQL / Supabase Migration 002: Row Level Security (RLS)
-- ============================================================================
-- Menerapkan isolasi akses per peran (super_admin, hrd, management, supervisor,
-- employee). Mendukung Supabase auth.uid() maupun klaim sesi aplikasi lokal.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
AS $$
DECLARE
  v_session_profile TEXT;
  v_profile_id UUID;
BEGIN
  v_session_profile := NULLIF(current_setting('app.current_profile_id', TRUE), '');
  IF v_session_profile IS NOT NULL THEN
    RETURN v_session_profile::UUID;
  END IF;

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE auth_user_id = auth.uid()
    AND deleted_at IS NULL
  LIMIT 1;

  RETURN v_profile_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_role_code()
RETURNS VARCHAR
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT r.code
  FROM public.profiles p
  JOIN public.roles r ON r.id = p.role_id
  WHERE p.id = public.current_profile_id()
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_employee_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT e.id
  FROM public.employees e
  WHERE e.profile_id = public.current_profile_id()
    AND e.deleted_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(public.current_role_code() = 'super_admin', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_hr_or_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(public.current_role_code() IN ('super_admin', 'hrd'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_read_company_ops()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(public.current_role_code() IN ('super_admin', 'hrd', 'management'), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_elevated_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT public.can_read_company_ops();
$$;

CREATE OR REPLACE FUNCTION public.is_supervisor_of(p_employee_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employees e
    WHERE e.id = p_employee_id
      AND e.manager_employee_id = public.current_employee_id()
      AND e.deleted_at IS NULL
  );
$$;

-- Aktifkan RLS pada seluruh 21 tabel
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employment_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.performance_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;

-- 1. roles, permissions, role_permissions (Baca oleh karyawan aktif; edit khusus Super Admin)
CREATE POLICY roles_select_active ON public.roles
  FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY roles_write_super_admin ON public.roles
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY permissions_select_active ON public.permissions
  FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY permissions_write_super_admin ON public.permissions
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY role_perms_select_active ON public.role_permissions
  FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY role_perms_write_super_admin ON public.role_permissions
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- 2. profiles (Pemilik membaca/ubah profil sendiri tanpa eskalasi role; Super Admin penuh; HR Admin kelola non-super-admin)
CREATE POLICY profiles_select_self_or_ops ON public.profiles
  FOR SELECT USING (id = public.current_profile_id() OR public.can_read_company_ops());
CREATE POLICY profiles_update_self_or_admin ON public.profiles
  FOR UPDATE USING (
    id = public.current_profile_id()
    OR public.is_super_admin()
    OR (public.is_hr_or_super_admin() AND role_id <> (SELECT id FROM public.roles WHERE code = 'super_admin'))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      id = public.current_profile_id()
      AND role_id = (SELECT role_id FROM public.profiles WHERE id = public.current_profile_id())
    )
    OR (
      public.is_hr_or_super_admin()
      AND role_id <> (SELECT id FROM public.roles WHERE code = 'super_admin')
    )
  );
CREATE POLICY profiles_insert_admin ON public.profiles
  FOR INSERT WITH CHECK (
    public.is_super_admin()
    OR (public.is_hr_or_super_admin() AND role_id <> (SELECT id FROM public.roles WHERE code = 'super_admin'))
  );

-- 3. departments, positions, attendance_locations, shifts, leave_types, company_settings
CREATE POLICY departments_read_staff ON public.departments
  FOR SELECT USING (public.current_profile_id() IS NOT NULL AND deleted_at IS NULL);
CREATE POLICY departments_write_hr ON public.departments
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY positions_read_staff ON public.positions
  FOR SELECT USING (public.current_profile_id() IS NOT NULL AND deleted_at IS NULL);
CREATE POLICY positions_write_hr ON public.positions
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY locations_read_staff ON public.attendance_locations
  FOR SELECT USING (public.current_profile_id() IS NOT NULL AND deleted_at IS NULL);
CREATE POLICY locations_write_hr ON public.attendance_locations
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY shifts_read_staff ON public.shifts
  FOR SELECT USING (public.current_profile_id() IS NOT NULL AND deleted_at IS NULL);
CREATE POLICY shifts_write_hr ON public.shifts
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY leave_types_read_staff ON public.leave_types
  FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY leave_types_write_hr ON public.leave_types
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY company_settings_read_staff ON public.company_settings
  FOR SELECT USING (public.current_profile_id() IS NOT NULL);
CREATE POLICY company_settings_write_super_admin ON public.company_settings
  FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- 4. employees (Karyawan baca profil sendiri/tim; Management baca semua; HR Admin & Super Admin kelola penuh)
CREATE POLICY employees_select_scoped ON public.employees
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR id = public.current_employee_id()
      OR manager_employee_id = public.current_employee_id()
    )
  );
CREATE POLICY employees_write_hr ON public.employees
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

-- 5. employment_contracts (Kontrak & nominal gaji: hanya pemilik, Management baca, HR/Super Admin kelola)
CREATE POLICY contracts_select_owner_or_ops ON public.employment_contracts
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops() OR employee_id = public.current_employee_id()
    )
  );
CREATE POLICY contracts_write_hr ON public.employment_contracts
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

-- 6. attendance / presensi (Clock-in/out milik sendiri; tim oleh supervisor; baca semua oleh Management; kelola oleh HR/Super Admin)
CREATE POLICY attendance_select_scoped ON public.attendance
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR employee_id = public.current_employee_id()
      OR public.is_supervisor_of(employee_id)
    )
  );
CREATE POLICY attendance_insert_self_or_hr ON public.attendance
  FOR INSERT WITH CHECK (
    public.is_hr_or_super_admin() OR employee_id = public.current_employee_id()
  );
CREATE POLICY attendance_update_self_or_hr ON public.attendance
  FOR UPDATE USING (
    public.is_hr_or_super_admin() OR employee_id = public.current_employee_id()
  )
  WITH CHECK (
    public.is_hr_or_super_admin() OR employee_id = public.current_employee_id()
  );

-- 7. leave_balances & leave_requests
CREATE POLICY leave_balances_select_scoped ON public.leave_balances
  FOR SELECT USING (
    public.can_read_company_ops()
    OR employee_id = public.current_employee_id()
    OR public.is_supervisor_of(employee_id)
  );
CREATE POLICY leave_balances_write_hr ON public.leave_balances
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY leave_requests_select_scoped ON public.leave_requests
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR employee_id = public.current_employee_id()
      OR public.is_supervisor_of(employee_id)
    )
  );
CREATE POLICY leave_requests_insert_self ON public.leave_requests
  FOR INSERT WITH CHECK (
    public.is_hr_or_super_admin() OR employee_id = public.current_employee_id()
  );
CREATE POLICY leave_requests_update_workflow ON public.leave_requests
  FOR UPDATE USING (
    public.is_hr_or_super_admin()
    OR employee_id = public.current_employee_id()
    OR public.is_supervisor_of(employee_id)
  )
  WITH CHECK (
    public.is_hr_or_super_admin()
    OR employee_id = public.current_employee_id()
    OR public.is_supervisor_of(employee_id)
  );

-- 8. payroll & payroll_details (Management hanya baca rekap; HR/Super Admin proses payroll; karyawan baca slip published/paid milik sendiri)
CREATE POLICY payroll_read_ops ON public.payroll
  FOR SELECT USING (public.can_read_company_ops());
CREATE POLICY payroll_write_hr ON public.payroll
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY payroll_details_select_scoped ON public.payroll_details
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR (employee_id = public.current_employee_id() AND status IN ('published', 'paid'))
    )
  );
CREATE POLICY payroll_details_write_hr ON public.payroll_details
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

-- 9. performance_reviews
CREATE POLICY perf_select_scoped ON public.performance_reviews
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR employee_id = public.current_employee_id()
      OR reviewer_employee_id = public.current_employee_id()
      OR public.is_supervisor_of(employee_id)
    )
  );
CREATE POLICY perf_update_scoped ON public.performance_reviews
  FOR UPDATE USING (
    public.is_hr_or_super_admin()
    OR employee_id = public.current_employee_id()
    OR reviewer_employee_id = public.current_employee_id()
    OR public.is_supervisor_of(employee_id)
  );
CREATE POLICY perf_insert_hr_or_supv ON public.performance_reviews
  FOR INSERT WITH CHECK (
    public.is_hr_or_super_admin()
    OR (public.current_role_code() = 'supervisor' AND public.is_supervisor_of(employee_id))
  );

-- 10. announcements & notifications
CREATE POLICY announcements_select_role ON public.announcements
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.can_read_company_ops()
      OR target_role_code = 'all'
      OR target_role_code = public.current_role_code()
    )
  );
CREATE POLICY announcements_write_hr ON public.announcements
  FOR ALL USING (public.is_hr_or_super_admin()) WITH CHECK (public.is_hr_or_super_admin());

CREATE POLICY notifications_select_owner_or_hr ON public.notifications
  FOR SELECT USING (
    deleted_at IS NULL AND (
      public.is_hr_or_super_admin() OR recipient_profile_id = public.current_profile_id()
    )
  );
CREATE POLICY notifications_update_read ON public.notifications
  FOR UPDATE USING (
    public.is_hr_or_super_admin() OR recipient_profile_id = public.current_profile_id()
  );
CREATE POLICY notifications_insert_staff_up ON public.notifications
  FOR INSERT WITH CHECK (public.current_profile_id() IS NOT NULL);

-- 11. audit_logs (Append-only: insert terautentikasi, baca oleh Management, HR Admin & Super Admin)
CREATE POLICY audit_logs_select_ops ON public.audit_logs
  FOR SELECT USING (public.can_read_company_ops());
CREATE POLICY audit_logs_insert_authenticated ON public.audit_logs
  FOR INSERT WITH CHECK (public.current_profile_id() IS NOT NULL);
