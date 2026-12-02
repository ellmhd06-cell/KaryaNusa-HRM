-- ============================================================================
-- KaryaNusa HRM - PostgreSQL / Supabase Migration 005
-- Optimistic Concurrency Control, Employee Offboarding Audit, & Idempotency
-- ============================================================================

-- 1. Optimistic Concurrency Version Columns Across Mutable Entities
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles',
    'departments',
    'positions',
    'attendance_locations',
    'shifts',
    'employees',
    'attendance',
    'leave_requests',
    'payroll',
    'performance_reviews',
    'announcements',
    'company_settings'
  ]
  LOOP
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1);',
      tbl
    );
  END LOOP;
END;
$$;

-- Automatic monotonic version increment trigger on UPDATE
CREATE OR REPLACE FUNCTION public.bump_row_version()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.version = COALESCE(OLD.version, 1) + 1;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles',
    'departments',
    'positions',
    'attendance_locations',
    'shifts',
    'employees',
    'attendance',
    'leave_requests',
    'payroll',
    'performance_reviews',
    'announcements',
    'company_settings'
  ]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%I_bump_version ON public.%I;
       CREATE TRIGGER trg_%I_bump_version
       BEFORE UPDATE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.bump_row_version();',
      tbl, tbl, tbl, tbl
    );
  END LOOP;
END;
$$;

-- 2. Employee Offboarding / Termination Audit Columns (Soft-Delete Preserving History)
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS termination_reason VARCHAR(280) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS terminated_by_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS termination_reason VARCHAR(280) NOT NULL DEFAULT '';

-- Index for active demo-worker / payroll filtering
CREATE INDEX IF NOT EXISTS idx_employees_active_status
  ON public.employees(status)
  WHERE deleted_at IS NULL AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_profiles_active_status
  ON public.profiles(status, role_id)
  WHERE deleted_at IS NULL AND status = 'active';

-- 3. Persistent Request Idempotency Store (24h Replay & Conflict Protection)
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  idempotency_key VARCHAR(128) PRIMARY KEY,
  actor_profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  method VARCHAR(10) NOT NULL,
  path VARCHAR(180) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  status_code SMALLINT NOT NULL CHECK (status_code BETWEEN 100 AND 599),
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_expires
  ON public.idempotency_keys(expires_at);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_actor_path
  ON public.idempotency_keys(actor_profile_id, method, path);

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS idempotency_keys_actor_or_admin_select ON public.idempotency_keys;
CREATE POLICY idempotency_keys_actor_or_admin_select
  ON public.idempotency_keys
  FOR SELECT
  USING (
    actor_profile_id = public.current_profile_id()
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS idempotency_keys_actor_insert ON public.idempotency_keys;
CREATE POLICY idempotency_keys_actor_insert
  ON public.idempotency_keys
  FOR INSERT
  WITH CHECK (actor_profile_id = public.current_profile_id());

-- 4. Upgrade Leave Approval Transaction Function with Optimistic Version Check
CREATE OR REPLACE FUNCTION public.approve_leave_request_tx(
  p_request_id UUID,
  p_actor_profile_id UUID,
  p_stage VARCHAR,
  p_approved BOOLEAN,
  p_note VARCHAR,
  p_expected_version INTEGER DEFAULT NULL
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

  IF p_expected_version IS NOT NULL AND v_req.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected version %, current version %', p_expected_version, v_req.version
      USING ERRCODE = '40001';
  END IF;

  IF v_req.status IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: Leave request % is already finalized (%)', p_request_id, v_req.status
      USING ERRCODE = '40001';
  END IF;

  IF p_stage = 'cancel' THEN
    UPDATE public.leave_requests
    SET status = 'cancelled',
        hrd_decision_note = COALESCE(NULLIF(p_note, ''), hrd_decision_note)
    WHERE id = p_request_id
    RETURNING * INTO v_req;
    RETURN v_req;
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
    IF v_req.status <> 'pending_supervisor' THEN
      RAISE EXCEPTION 'VERSION_CONFLICT: Supervisor stage already processed'
        USING ERRCODE = '40001';
    END IF;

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

-- 5. Transactional Employee Offboarding Stored Function (Soft Delete + Contract Close + Account Deactivation)
CREATE OR REPLACE FUNCTION public.terminate_employee_tx(
  p_employee_id UUID,
  p_actor_profile_id UUID,
  p_reason VARCHAR,
  p_expected_version INTEGER DEFAULT NULL
) RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_emp public.employees;
  v_actor_email VARCHAR(160);
  v_actor_role VARCHAR(32);
BEGIN
  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee % not found', p_employee_id;
  END IF;

  IF p_expected_version IS NOT NULL AND v_emp.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: expected version %, current version %', p_expected_version, v_emp.version
      USING ERRCODE = '40001';
  END IF;

  IF v_emp.status = 'inactive' AND v_emp.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'VERSION_CONFLICT: Employee % is already terminated', p_employee_id
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.employees
  SET status = 'inactive',
      deleted_at = NOW(),
      termination_reason = LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'Pemberhentian oleh manajemen'), 280),
      terminated_by_profile_id = p_actor_profile_id
  WHERE id = p_employee_id
  RETURNING * INTO v_emp;

  UPDATE public.employment_contracts
  SET is_current = FALSE,
      end_date = CURRENT_DATE,
      notes = CONCAT_WS(' | ', NULLIF(notes, ''), CONCAT('Diakhiri: ', v_emp.termination_reason))
  WHERE employee_id = p_employee_id AND is_current = TRUE;

  UPDATE public.profiles
  SET status = 'inactive',
      deleted_at = NOW(),
      termination_reason = v_emp.termination_reason
  WHERE id = v_emp.profile_id;

  SELECT p.email, r.code INTO v_actor_email, v_actor_role
  FROM public.profiles p
  JOIN public.roles r ON r.id = p.role_id
  WHERE p.id = p_actor_profile_id;

  INSERT INTO public.audit_logs (
    actor_profile_id, actor_email, actor_role, action, target_table, target_id, summary
  ) VALUES (
    p_actor_profile_id,
    COALESCE(v_actor_email, 'system@karyanusa.co.id'),
    COALESCE(v_actor_role, 'hrd'),
    'TERMINATE_EMPLOYEE',
    'employees',
    p_employee_id::TEXT,
    LEFT(CONCAT('Memberhentikan karyawan ', v_emp.full_name, ' (', v_emp.nip, '): ', v_emp.termination_reason), 300)
  );

  RETURN v_emp;
END;
$$;
