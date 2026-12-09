-- ==============================================================================
-- DAVEJOE INTERIORS DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261209000002_release1_mobilisation_and_financial_control.sql
--
-- RELEASE 1: MOBILISATION & FINANCIAL CONTROL IMPLEMENTATION
--
-- Purpose (100% Additive & Transactional):
--   1. Extend `public.client_invoices` with lifecycle status ('draft' | 'issued' | 'voided'),
--      commercial description, structured line_items jsonb, issuance timestamps,
--      and voiding attribution (preserving existing live rows as 'issued').
--   2. Extend `public.client_payment_submissions` with `payment_date` and
--      `'clarification_requested'` review outcome while enforcing strict Separation
--      of Duties (no self-verification), mandatory rejection/clarification reasons,
--      and issued-invoice-only submission validation.
--   3. Replace role-bypassing RLS on `client_invoices`, `client_payment_submissions`,
--      and `client-portal-evidence` storage inserts with strict permission +
--      project-isolation semantics aligned with `20261209000001`.
--   4. Add server-enforced `BEFORE UPDATE` governance guard on `public.projects`
--      so `mobilisation_status` and approval signatures cannot be bypassed via
--      direct client table updates.
--   5. Provide hardened `SECURITY DEFINER` RPCs (`search_path = public, pg_temp`):
--        - `get_project_mobilisation_readiness(uuid)`
--        - `update_project_mobilisation_terms(uuid, numeric, text)`
--        - `approve_project_mobilisation(uuid, text)`
--        - `save_client_invoice(...)`
--        - `issue_client_invoice(uuid)`
--        - `void_client_invoice(uuid, text)`
--        - `review_client_payment_submission(uuid, text, text, text)`
--      with full `log_audit_event(...)` trails and real-time notifications.
--   6. Upgrade `get_client_project_governance_state(uuid)` with live contract/payment
--      readiness metrics and register financial/governance tables in `supabase_realtime`.
--
-- Rollback Reference (Manual Emergency Only):
--   -- DROP FUNCTION IF EXISTS public.review_client_payment_submission(uuid, text, text, text);
--   -- DROP FUNCTION IF EXISTS public.void_client_invoice(uuid, text);
--   -- DROP FUNCTION IF EXISTS public.issue_client_invoice(uuid);
--   -- DROP FUNCTION IF EXISTS public.save_client_invoice(uuid, text, text, numeric, date, text, text, jsonb, uuid, boolean, text, boolean, uuid);
--   -- DROP FUNCTION IF EXISTS public.approve_project_mobilisation(uuid, text);
--   -- DROP FUNCTION IF EXISTS public.update_project_mobilisation_terms(uuid, numeric, text);
--   -- DROP FUNCTION IF EXISTS public.get_project_mobilisation_readiness(uuid);
--   -- DROP TRIGGER IF EXISTS trg_guard_project_mobilisation_governance ON public.projects;
--   -- DROP TRIGGER IF EXISTS trg_guard_client_invoice_lifecycle ON public.client_invoices;
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. GRANULAR FINANCIAL & MOBILISATION PERMISSION EVALUATION HELPERS
--    (Evaluated strictly against `role_permissions` via auth_has_permission_code)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.auth_can_view_client_financials(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR NOT public.auth_is_active(v_uid)
     OR NOT public.auth_is_internal_staff(v_uid)
  THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_has_permission_code('finance.view', v_uid)
    OR public.auth_has_permission_code('accounts.view', v_uid)
    OR public.auth_has_permission_code('finance.create', v_uid)
    OR public.auth_has_permission_code('accounts.transact', v_uid)
    OR public.auth_has_permission_code('finance.approve', v_uid)
    OR public.auth_has_permission_code('accounts.approve', v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_manage_client_invoices(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR NOT public.auth_is_active(v_uid)
     OR NOT public.auth_is_internal_staff(v_uid)
  THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_has_permission_code('finance.create', v_uid)
    OR public.auth_has_permission_code('accounts.transact', v_uid)
    OR public.auth_has_permission_code('finance.approve', v_uid)
    OR public.auth_has_permission_code('accounts.approve', v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_verify_client_payments(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR NOT public.auth_is_active(v_uid)
     OR NOT public.auth_is_internal_staff(v_uid)
  THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_has_permission_code('accounts.approve', v_uid)
    OR public.auth_has_permission_code('finance.approve', v_uid)
    OR public.auth_has_permission_code('accounts.transact', v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_approve_mobilisation(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_uid uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR NOT public.auth_is_active(v_uid)
     OR NOT public.auth_is_internal_staff(v_uid)
  THEN
    RETURN false;
  END IF;

  RETURN public.auth_has_permission_code('projects.approve', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_view_client_financials(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auth_can_manage_client_invoices(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auth_can_verify_client_payments(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auth_can_approve_mobilisation(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.auth_can_view_client_financials(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_manage_client_invoices(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_verify_client_payments(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_approve_mobilisation(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. EXTEND client_invoices & client_payment_submissions (ADDITIVE, SAFE)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.client_invoices') IS NOT NULL THEN
    ALTER TABLE public.client_invoices
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'issued',
      ADD COLUMN IF NOT EXISTS description text,
      ADD COLUMN IF NOT EXISTS line_items jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS issued_at timestamptz,
      ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS voided_by_name text,
      ADD COLUMN IF NOT EXISTS voided_at timestamptz,
      ADD COLUMN IF NOT EXISTS void_reason text,
      ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS updated_by_name text;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.client_invoices'::regclass
        AND conname = 'client_invoices_status_check'
    ) THEN
      ALTER TABLE public.client_invoices
        ADD CONSTRAINT client_invoices_status_check
        CHECK (status IN ('draft', 'issued', 'voided'));
    END IF;

    -- Backfill issued_at on already-issued invoices without touching draft/voided
    UPDATE public.client_invoices
    SET issued_at = COALESCE(issued_at, created_at)
    WHERE status = 'issued' AND issued_at IS NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_client_invoices_project_status
  ON public.client_invoices (project_id, status, due_date);

DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.client_payment_submissions') IS NOT NULL THEN
    ALTER TABLE public.client_payment_submissions
      ADD COLUMN IF NOT EXISTS payment_date date DEFAULT CURRENT_DATE;

    -- Replace status CHECK constraint idempotently to add 'clarification_requested'
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.client_payment_submissions'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
      EXECUTE format('ALTER TABLE public.client_payment_submissions DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.client_payment_submissions
      ADD CONSTRAINT client_payment_submissions_status_check
      CHECK (status IN ('pending_verification', 'verified', 'rejected', 'clarification_requested'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_client_payment_submissions_status_submitted
  ON public.client_payment_submissions (status, submitted_at DESC);

-- ------------------------------------------------------------------------------
-- 3. LIFECYCLE & INTEGRITY TRIGGERS (INVOICES, PAYMENTS, MOBILISATION)
-- ------------------------------------------------------------------------------

-- 3A. Guard client_invoices edits/transitions
CREATE OR REPLACE FUNCTION public.trg_guard_client_invoice_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_verified_count integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
      RAISE EXCEPTION 'Invoice amount must be greater than zero.' USING ERRCODE = '22023';
    END IF;
    NEW.status := COALESCE(NULLIF(trim(NEW.status), ''), 'draft');
    IF NEW.status NOT IN ('draft', 'issued', 'voided') THEN
      RAISE EXCEPTION 'Invalid invoice status: %', NEW.status USING ERRCODE = '22023';
    END IF;

    IF v_uid IS NOT NULL AND current_user IN ('authenticated', 'anon') THEN
      IF NOT (
        public.auth_can_manage_client_invoices(v_uid)
        AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(NEW.project_id, v_uid))
      ) THEN
        RAISE EXCEPTION 'Insufficient permissions or project access to create invoices.' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.status = 'issued' THEN
      NEW.issued_by := COALESCE(NEW.issued_by, v_uid);
      IF NEW.issued_by_name IS NULL AND v_uid IS NOT NULL THEN
        NEW.issued_by_name := public.auth_resolve_profile_display_name(v_uid);
      END IF;
      NEW.issued_at := COALESCE(NEW.issued_at, now());
    ELSE
      NEW.issued_at := NULL;
    END IF;

    NEW.created_at := COALESCE(NEW.created_at, now());
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE guards
  IF v_uid IS NOT NULL AND current_user IN ('authenticated', 'anon') THEN
    IF NOT (
      public.auth_can_manage_client_invoices(v_uid)
      AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(OLD.project_id, v_uid))
    ) THEN
      RAISE EXCEPTION 'Insufficient permissions or project access to update invoices.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.client_id IS DISTINCT FROM OLD.client_id
     OR NEW.invoice_ref IS DISTINCT FROM OLD.invoice_ref
  THEN
    RAISE EXCEPTION 'Invoice project, client, and reference number cannot be altered after creation.' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'voided' THEN
    RAISE EXCEPTION 'Voided invoices are immutable and cannot be modified.' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'issued' AND NEW.status = 'draft' THEN
    RAISE EXCEPTION 'An issued invoice cannot revert to draft; void it if cancellation is required.' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'issued' AND NEW.status = 'issued' THEN
    IF NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.line_items IS DISTINCT FROM OLD.line_items
    THEN
      RAISE EXCEPTION 'Issued invoice amounts and line items are locked; void and re-issue to adjust.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'issued' THEN
    NEW.issued_by := COALESCE(NEW.issued_by, v_uid);
    IF NEW.issued_by_name IS NULL AND v_uid IS NOT NULL THEN
      NEW.issued_by_name := public.auth_resolve_profile_display_name(v_uid);
    END IF;
    NEW.issued_at := COALESCE(NEW.issued_at, now());
  END IF;

  IF NEW.status = 'voided' AND OLD.status <> 'voided' THEN
    SELECT COUNT(*) INTO v_verified_count
    FROM public.client_payment_submissions cps
    WHERE cps.invoice_id = OLD.id
      AND cps.status = 'verified';

    IF v_verified_count > 0 THEN
      RAISE EXCEPTION 'Cannot void an invoice that already has verified client payments.' USING ERRCODE = '42501';
    END IF;

    IF NULLIF(trim(COALESCE(NEW.void_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'A void reason is mandatory when cancelling an invoice.' USING ERRCODE = '22023';
    END IF;

    NEW.voided_by := COALESCE(NEW.voided_by, v_uid);
    IF NEW.voided_by_name IS NULL AND v_uid IS NOT NULL THEN
      NEW.voided_by_name := public.auth_resolve_profile_display_name(v_uid);
    END IF;
    NEW.voided_at := COALESCE(NEW.voided_at, now());
  END IF;

  IF v_uid IS NOT NULL THEN
    NEW.updated_by := v_uid;
    NEW.updated_by_name := public.auth_resolve_profile_display_name(v_uid);
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_client_invoice_lifecycle() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_client_invoice_lifecycle ON public.client_invoices;
CREATE TRIGGER trg_guard_client_invoice_lifecycle
  BEFORE INSERT OR UPDATE ON public.client_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_client_invoice_lifecycle();

-- 3B. Upgrade trg_guard_client_payment_submission (Permission-aware, Separation of Duties, Issued-Invoice Only)
CREATE OR REPLACE FUNCTION public.trg_guard_client_payment_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_can_verify boolean := false;
  v_actor RECORD;
  v_inv public.client_invoices%ROWTYPE;
  v_verified_sum numeric := 0;
  v_submitted_name text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_can_verify := public.auth_can_verify_client_payments(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(COALESCE(NEW.project_id, OLD.project_id), v_uid));

  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_inv FROM public.client_invoices WHERE id = NEW.invoice_id;
    IF NOT FOUND OR v_inv.project_id <> NEW.project_id THEN
      RAISE EXCEPTION 'Payment submission must reference a valid invoice for this project.' USING ERRCODE = '42501';
    END IF;

    IF v_inv.status <> 'issued' THEN
      RAISE EXCEPTION 'Payments can only be submitted against formally issued invoices.' USING ERRCODE = '42501';
    END IF;

    IF NOT public.auth_validate_portal_evidence_array(NEW.project_id, NEW.evidence_media) THEN
      RAISE EXCEPTION 'Payment receipt attachment must be uploaded to private project evidence storage.' USING ERRCODE = '42501';
    END IF;

    IF jsonb_typeof(COALESCE(NEW.evidence_media, '[]'::jsonb)) <> 'array'
       OR jsonb_array_length(COALESCE(NEW.evidence_media, '[]'::jsonb)) = 0
    THEN
      RAISE EXCEPTION 'Transfer receipt upload is required before submitting payment evidence.' USING ERRCODE = '42501';
    END IF;

    IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
      RAISE EXCEPTION 'Payment amount must be greater than zero.' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(SUM(amount), 0) INTO v_verified_sum
    FROM public.client_payment_submissions
    WHERE invoice_id = NEW.invoice_id AND status = 'verified';

    IF v_verified_sum >= v_inv.amount THEN
      RAISE EXCEPTION 'This invoice has already been fully verified and settled.' USING ERRCODE = '42501';
    END IF;

    IF (v_verified_sum + NEW.amount) > v_inv.amount THEN
      RAISE EXCEPTION 'Payment amount exceeds remaining invoice balance (%).', (v_inv.amount - v_verified_sum)
        USING ERRCODE = '22023';
    END IF;

    -- Client-submitted or staff-recorded evidence ALWAYS enters as pending_verification
    NEW.status := 'pending_verification';
    NEW.submitted_by_user_id := v_uid;
    NEW.submitted_at := COALESCE(NEW.submitted_at, now());
    NEW.payment_date := COALESCE(NEW.payment_date, CURRENT_DATE);
    NEW.reviewed_by_user_id := NULL;
    NEW.reviewed_by_name := NULL;
    NEW.reviewed_at := NULL;
    NEW.receipt_no := NULL;
    NEW.client_id := v_inv.client_id;
    NEW.currency := v_inv.currency;

    IF public.auth_is_internal_staff(v_uid) THEN
      NEW.submitted_by_name := public.auth_resolve_profile_display_name(v_uid);
    ELSE
      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
      v_submitted_name := COALESCE(v_actor.full_name, public.auth_resolve_profile_display_name(v_uid));
      NEW.submitted_by_name := v_submitted_name;
    END IF;

    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE rules: strictly authorized finance/accounts verifiers, never self-approval
  IF NOT v_can_verify THEN
    RAISE EXCEPTION 'Only authorized Accounts or permitted leadership reviewers may verify or reject payments.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.submitted_by_user_id IS NOT NULL AND OLD.submitted_by_user_id = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: a user cannot verify, clarify, or reject their own payment submission.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status IN ('verified', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Finalized payment verification decisions (%) cannot be changed.', OLD.status
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status IN ('rejected', 'clarification_requested')
     AND NULLIF(trim(COALESCE(NEW.review_notes, '')), '') IS NULL
  THEN
    RAISE EXCEPTION 'A clear review note / reason is mandatory when rejecting or requesting clarification.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.status IN ('verified', 'rejected', 'clarification_requested')
     AND OLD.status IS DISTINCT FROM NEW.status
  THEN
    IF NEW.status = 'verified' THEN
      SELECT * INTO v_inv FROM public.client_invoices WHERE id = OLD.invoice_id;
      IF NOT FOUND OR v_inv.status <> 'issued' THEN
        RAISE EXCEPTION 'Cannot verify payment against a non-issued or missing invoice.' USING ERRCODE = '42501';
      END IF;

      SELECT COALESCE(SUM(amount), 0) INTO v_verified_sum
      FROM public.client_payment_submissions
      WHERE invoice_id = OLD.invoice_id
        AND status = 'verified'
        AND id <> OLD.id;

      IF (v_verified_sum + OLD.amount) > v_inv.amount THEN
        RAISE EXCEPTION 'Verified payment total exceeds invoice amount (%).', v_inv.amount
          USING ERRCODE = '42501';
      END IF;

      NEW.receipt_no := COALESCE(
        NULLIF(trim(COALESCE(NEW.receipt_no, '')), ''),
        'RCT-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6))
      );
    END IF;

    NEW.reviewed_by_user_id := v_uid;
    NEW.reviewed_by_name := public.auth_resolve_profile_display_name(v_uid);
    NEW.reviewed_at := now();
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_client_payment_submission() FROM PUBLIC, anon, authenticated;

-- 3C. Protect projects.mobilisation_status & approval metadata from direct client updates
CREATE OR REPLACE FUNCTION public.trg_guard_project_mobilisation_governance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND current_user IN ('authenticated', 'anon')
     AND COALESCE(current_setting('davejoe.governance_rpc', true), '') <> 'trusted'
  THEN
    IF NEW.mobilisation_status IS DISTINCT FROM OLD.mobilisation_status
       OR NEW.mobilisation_approved_by IS DISTINCT FROM OLD.mobilisation_approved_by
       OR NEW.mobilisation_approved_by_name IS DISTINCT FROM OLD.mobilisation_approved_by_name
       OR NEW.mobilisation_approved_at IS DISTINCT FROM OLD.mobilisation_approved_at
       OR NEW.mobilisation_required_amount IS DISTINCT FROM OLD.mobilisation_required_amount
       OR NEW.mobilisation_deposit_rate IS DISTINCT FROM OLD.mobilisation_deposit_rate
       OR NEW.handover_pack_status IS DISTINCT FROM OLD.handover_pack_status
       OR NEW.handover_pack_signed_by IS DISTINCT FROM OLD.handover_pack_signed_by
       OR NEW.handover_pack_signed_at IS DISTINCT FROM OLD.handover_pack_signed_at
    THEN
      RAISE EXCEPTION 'Direct modification of mobilisation or handover governance columns is prohibited. Use verified server workflows.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_project_mobilisation_governance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_project_mobilisation_governance ON public.projects;
CREATE TRIGGER trg_guard_project_mobilisation_governance
  BEFORE UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_project_mobilisation_governance();

-- Ensure accept_project_handover_pack sets the trusted governance flag before updating projects
CREATE OR REPLACE FUNCTION public.accept_project_handover_pack(
  p_project_id uuid,
  p_notes text DEFAULT NULL,
  p_confirmed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_proj public.projects%ROWTYPE;
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(p_confirmed, false) THEN
    RAISE EXCEPTION 'Explicit confirmation of the completion pack is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_client_has_project_access(p_project_id, 'acknowledge_completions', v_uid)
    OR public.auth_client_has_project_access(p_project_id, 'approve_quotations', v_uid)
  ) THEN
    RAISE EXCEPTION 'Authorized completion/signatory authority is required to accept formal handover.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = '42501';
  END IF;

  IF v_proj.handover_pack_status <> 'issued' THEN
    RAISE EXCEPTION 'An issued completion pack is required before contractual handover acceptance.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(p_project_id, v_uid);

  PERFORM set_config('davejoe.governance_rpc', 'trusted', true);

  UPDATE public.projects
  SET
    handover_pack_status = 'signed',
    handover_pack_signed_by = v_uid,
    handover_pack_signed_by_name = v_actor.full_name,
    handover_pack_signed_at = now(),
    handover_pack_signed_notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE id = p_project_id;

  UPDATE public.project_area_completions
  SET
    formal_handover_occurred = true,
    formal_handover_at = now(),
    workflow_status = 'formally_handed_over',
    updated_at = now()
  WHERE project_id = p_project_id
    AND client_acknowledgement_status = 'acknowledged'
    AND qc_outcome = 'pass'
    AND formal_handover_occurred = false;

  PERFORM public.log_audit_event(
    'client_portal.handover_pack_signed',
    'client_portal',
    'projects',
    p_project_id::text,
    NULL,
    jsonb_build_object('signed_by', v_actor.full_name)
  );

  RETURN jsonb_build_object(
    'signed', true,
    'signed_by', v_actor.full_name,
    'signed_at', now()
  );
END;
$$;
REVOKE ALL ON FUNCTION public.accept_project_handover_pack(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_project_handover_pack(uuid, text, boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. RLS HARDENING ON client_invoices, client_payment_submissions, STORAGE
-- ------------------------------------------------------------------------------

-- 4A. client_invoices: drafts & voided strictly hidden from clients; staff permission & project scoped
DROP POLICY IF EXISTS "client_invoices_select" ON public.client_invoices;
CREATE POLICY "client_invoices_select" ON public.client_invoices
  FOR SELECT TO authenticated
  USING (
    (
      public.auth_can_view_client_financials(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR (
      status = 'issued'
      AND public.auth_client_has_project_access(project_id, 'view_financials', auth.uid())
      AND (
        is_subcontract_confidential = false
        OR EXISTS (
          SELECT 1
          FROM public.client_project_access cpa
          JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
          WHERE cpa.project_id = client_invoices.project_id
            AND (cpa.user_id = auth.uid() OR cc.user_id = auth.uid())
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cc.is_active = true
            AND cpa.hide_subcontract_pricing = false
        )
      )
    )
  );

DROP POLICY IF EXISTS "client_invoices_write" ON public.client_invoices;
CREATE POLICY "client_invoices_write" ON public.client_invoices
  FOR ALL TO authenticated
  USING (
    public.auth_can_manage_client_invoices(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  )
  WITH CHECK (
    public.auth_can_manage_client_invoices(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  );

-- 4B. client_payment_submissions: staff permission + project scoped; clients masked by subcontract flag
DROP POLICY IF EXISTS "client_payments_select" ON public.client_payment_submissions;
CREATE POLICY "client_payments_select" ON public.client_payment_submissions
  FOR SELECT TO authenticated
  USING (
    (
      public.auth_can_view_client_financials(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR (
      public.auth_client_has_project_access(project_id, 'view_financials', auth.uid())
      AND EXISTS (
        SELECT 1
        FROM public.client_invoices ci
        WHERE ci.id = client_payment_submissions.invoice_id
          AND ci.status = 'issued'
          AND (
            ci.is_subcontract_confidential = false
            OR EXISTS (
              SELECT 1
              FROM public.client_project_access cpa
              JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
              WHERE cpa.project_id = client_payment_submissions.project_id
                AND (cpa.user_id = auth.uid() OR cc.user_id = auth.uid())
                AND cpa.is_active = true
                AND cpa.revoked_at IS NULL
                AND cc.is_active = true
                AND cpa.hide_subcontract_pricing = false
            )
          )
      )
    )
  );

DROP POLICY IF EXISTS "client_payments_insert" ON public.client_payment_submissions;
CREATE POLICY "client_payments_insert" ON public.client_payment_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.auth_can_manage_client_invoices(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR public.auth_client_has_project_access(project_id, 'approve_payments', auth.uid())
  );

DROP POLICY IF EXISTS "client_payments_review_update" ON public.client_payment_submissions;
CREATE POLICY "client_payments_review_update" ON public.client_payment_submissions
  FOR UPDATE TO authenticated
  USING (
    public.auth_can_verify_client_payments(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  )
  WITH CHECK (
    public.auth_can_verify_client_payments(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  );

-- 4C. Allow clients with approve_payments authority to upload payment slips into private bucket
DROP POLICY IF EXISTS "client_portal_storage_insert" ON storage.objects;
CREATE POLICY "client_portal_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'client-portal-evidence'
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR (
        (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
        AND (
          public.auth_is_assigned_to_project(((storage.foldername(name))[1])::uuid, auth.uid())
          OR public.auth_client_has_project_access(((storage.foldername(name))[1])::uuid, 'submit_requests_complaints', auth.uid())
          OR public.auth_client_has_project_access(((storage.foldername(name))[1])::uuid, 'approve_quotations', auth.uid())
          OR public.auth_client_has_project_access(((storage.foldername(name))[1])::uuid, 'approve_payments', auth.uid())
        )
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 5. MOBILISATION & FINANCIAL CONTROL SECURITY DEFINER RPCs
-- ------------------------------------------------------------------------------

-- 5A. Compute full server-verified mobilisation readiness & financial state
CREATE OR REPLACE FUNCTION public.get_project_mobilisation_readiness(
  p_project_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_staff boolean := false;
  v_is_client boolean := false;
  v_can_view_fin boolean := false;
  v_proj public.projects%ROWTYPE;
  v_client_name text;
  v_quote public.client_quotations_contracts%ROWTYPE;
  v_has_accepted_quote boolean := false;
  v_contract_value numeric := 0;
  v_deposit_rate numeric := 0.60;
  v_required_amount numeric := 0;
  v_issued_invoices_total numeric := 0;
  v_issued_invoices_count integer := 0;
  v_draft_invoices_count integer := 0;
  v_verified_paid_total numeric := 0;
  v_pending_verification_total numeric := 0;
  v_pending_verification_count integer := 0;
  v_rejected_payments_count integer := 0;
  v_outstanding_balance numeric := 0;
  v_has_work_packages boolean := false;
  v_conditions text[] := ARRAY[]::text[];
  v_eligible boolean := false;
  v_currency text := 'NGN';
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_is_staff := public.auth_is_internal_staff(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(p_project_id, v_uid));
  v_is_client := public.auth_client_has_project_access(p_project_id, NULL, v_uid);

  IF NOT v_is_staff AND NOT v_is_client THEN
    RAISE EXCEPTION 'Access denied: you are not authorized for this project.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_is_staff THEN
    -- Internal staff view financial numbers if portal manager/assigned with financial or approval or portal permission,
    -- or keep visible to leadership/admin/accounts while protecting technical/supervisor isolation
    v_can_view_fin := (
      public.auth_can_view_client_financials(v_uid)
      OR public.auth_can_approve_mobilisation(v_uid)
      OR public.auth_is_portal_manager(v_uid)
    );
  ELSE
    SELECT (
      COALESCE(bool_or(COALESCE(cpa.can_view_financials, false)), false)
      AND NOT (
        v_proj.project_delivery_model IN ('main_contractor_subcontract', 'multi_party_commercial')
        AND COALESCE(bool_or(COALESCE(cpa.hide_subcontract_pricing, true)), true)
      )
    )
    INTO v_can_view_fin
    FROM public.client_project_access cpa
    JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
    WHERE cpa.project_id = p_project_id
      AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
      AND cpa.is_active = true
      AND cpa.revoked_at IS NULL
      AND cc.is_active = true;
  END IF;

  IF v_proj.client_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(trim(c.company_name), ''), c.name)
    INTO v_client_name
    FROM public.clients c
    WHERE c.id = v_proj.client_id;
  END IF;

  SELECT *
  INTO v_quote
  FROM public.client_quotations_contracts q
  WHERE q.project_id = p_project_id
    AND q.status = 'accepted'
  ORDER BY q.decided_at DESC NULLS LAST, q.version_number DESC
  LIMIT 1;

  v_has_accepted_quote := FOUND;

  v_currency := COALESCE(v_quote.currency, v_proj.currency, 'NGN');
  v_contract_value := COALESCE(
    CASE WHEN v_has_accepted_quote THEN v_quote.total_amount ELSE NULL END,
    v_proj.contract_value,
    0
  );

  v_deposit_rate := COALESCE(
    v_proj.mobilisation_deposit_rate,
    CASE
      WHEN v_proj.project_delivery_model IN ('direct_corporate', 'main_contractor_subcontract', 'multi_party_commercial')
        THEN 0.50
      ELSE 0.60
    END
  );

  v_required_amount := COALESCE(
    v_proj.mobilisation_required_amount,
    ROUND(v_contract_value * v_deposit_rate, 2)
  );

  SELECT
    COALESCE(SUM(amount) FILTER (WHERE status = 'issued'), 0),
    COUNT(*) FILTER (WHERE status = 'issued')::integer,
    COUNT(*) FILTER (WHERE status = 'draft')::integer
  INTO v_issued_invoices_total, v_issued_invoices_count, v_draft_invoices_count
  FROM public.client_invoices
  WHERE project_id = p_project_id;

  SELECT
    COALESCE(SUM(cps.amount) FILTER (WHERE cps.status = 'verified'), 0),
    COALESCE(SUM(cps.amount) FILTER (WHERE cps.status IN ('pending_verification', 'clarification_requested')), 0),
    COUNT(*) FILTER (WHERE cps.status IN ('pending_verification', 'clarification_requested'))::integer,
    COUNT(*) FILTER (WHERE cps.status = 'rejected')::integer
  INTO v_verified_paid_total, v_pending_verification_total, v_pending_verification_count, v_rejected_payments_count
  FROM public.client_payment_submissions cps
  JOIN public.client_invoices ci ON ci.id = cps.invoice_id
  WHERE cps.project_id = p_project_id
    AND ci.status = 'issued';

  v_outstanding_balance := GREATEST(0, v_issued_invoices_total - v_verified_paid_total);

  SELECT EXISTS (
    SELECT 1 FROM public.project_work_packages wp WHERE wp.project_id = p_project_id
  ) INTO v_has_work_packages;

  -- Evaluate strict mobilisation preconditions
  IF v_proj.client_id IS NULL THEN
    v_conditions := array_append(v_conditions, 'Project must be linked to an active client account');
  END IF;
  IF NOT v_has_accepted_quote THEN
    v_conditions := array_append(v_conditions, 'Formal quotation or contract agreement has not been accepted by client');
  END IF;
  IF v_contract_value <= 0 OR v_required_amount <= 0 THEN
    v_conditions := array_append(v_conditions, 'Agreed contract value and required mobilisation deposit target are not established');
  END IF;
  IF v_issued_invoices_count = 0 THEN
    v_conditions := array_append(v_conditions, 'No official client invoice has been issued yet');
  END IF;
  IF v_required_amount > 0 AND v_verified_paid_total < v_required_amount THEN
    IF v_can_view_fin THEN
      v_conditions := array_append(
        v_conditions,
        format(
          'Verified client payments (%s %s) are below required mobilisation deposit (%s %s)',
          v_currency,
          to_char(v_verified_paid_total, 'FM999,999,999,990.00'),
          v_currency,
          to_char(v_required_amount, 'FM999,999,999,990.00')
        )
      );
    ELSE
      v_conditions := array_append(v_conditions, 'Agreed mobilisation deposit payment verification is still pending');
    END IF;
  END IF;
  IF v_pending_verification_count > 0 AND v_verified_paid_total < v_required_amount THEN
    v_conditions := array_append(
      v_conditions,
      format('%s payment submission(s) await Accounts verification', v_pending_verification_count)
    );
  END IF;

  v_eligible := (
    v_proj.client_id IS NOT NULL
    AND v_has_accepted_quote
    AND v_contract_value > 0
    AND v_required_amount > 0
    AND v_issued_invoices_count > 0
    AND v_verified_paid_total >= v_required_amount
  );

  RETURN jsonb_build_object(
    'project_id', v_proj.id,
    'project_code', v_proj.project_code,
    'project_name', v_proj.name,
    'client_id', v_proj.client_id,
    'client_name', v_client_name,
    'project_delivery_model', v_proj.project_delivery_model,
    'currency', v_currency,
    'mobilisation_status', v_proj.mobilisation_status,
    'mobilisation_deposit_rate', v_deposit_rate,
    'mobilisation_required_amount', CASE WHEN v_can_view_fin THEN v_required_amount ELSE NULL END,
    'contract_value', CASE WHEN v_can_view_fin THEN v_contract_value ELSE NULL END,
    'has_accepted_agreement', v_has_accepted_quote,
    'accepted_quotation_ref', CASE WHEN v_has_accepted_quote THEN v_quote.reference_no ELSE NULL END,
    'accepted_quotation_version', CASE WHEN v_has_accepted_quote THEN v_quote.version_number ELSE NULL END,
    'accepted_quotation_title', CASE WHEN v_has_accepted_quote THEN v_quote.title ELSE NULL END,
    'accepted_quotation_at', CASE WHEN v_has_accepted_quote THEN v_quote.decided_at ELSE NULL END,
    'accepted_quotation_by_name', CASE WHEN v_has_accepted_quote THEN v_quote.decided_by_name ELSE NULL END,
    'issued_invoices_count', v_issued_invoices_count,
    'draft_invoices_count', CASE WHEN v_is_staff THEN v_draft_invoices_count ELSE 0 END,
    'issued_invoices_total', CASE WHEN v_can_view_fin THEN v_issued_invoices_total ELSE NULL END,
    'verified_paid_total', CASE WHEN v_can_view_fin THEN v_verified_paid_total ELSE NULL END,
    'pending_verification_total', CASE WHEN v_can_view_fin THEN v_pending_verification_total ELSE NULL END,
    'pending_verification_count', v_pending_verification_count,
    'rejected_payments_count', v_rejected_payments_count,
    'outstanding_balance', CASE WHEN v_can_view_fin THEN v_outstanding_balance ELSE NULL END,
    'has_work_packages', v_has_work_packages,
    'deposit_satisfied', (v_required_amount > 0 AND v_verified_paid_total >= v_required_amount),
    'eligible_for_approval', v_eligible,
    'outstanding_conditions', to_jsonb(v_conditions),
    'mobilisation_approved_by_name', v_proj.mobilisation_approved_by_name,
    'mobilisation_approved_at', v_proj.mobilisation_approved_at,
    'mobilisation_notes', v_proj.mobilisation_notes
  );
END;
$$;

-- Upgrade get_client_project_governance_state to include live conditions & server metrics
CREATE OR REPLACE FUNCTION public.get_client_project_governance_state(p_project_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_staff boolean;
  v_proj public.projects%ROWTYPE;
  v_can_view_fin boolean := false;
  v_readiness jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_is_staff := public.auth_is_internal_staff(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(p_project_id, v_uid));

  IF NOT v_is_staff AND NOT public.auth_client_has_project_access(p_project_id, NULL, v_uid) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_is_staff THEN
    v_can_view_fin := (
      public.auth_can_view_client_financials(v_uid)
      OR public.auth_can_approve_mobilisation(v_uid)
      OR public.auth_is_portal_manager(v_uid)
    );
  ELSE
    SELECT (
      COALESCE(bool_or(COALESCE(cpa.can_view_financials, false)), false)
      AND NOT (
        v_proj.project_delivery_model IN ('main_contractor_subcontract', 'multi_party_commercial')
        AND COALESCE(bool_or(COALESCE(cpa.hide_subcontract_pricing, true)), true)
      )
    )
    INTO v_can_view_fin
    FROM public.client_project_access cpa
    JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
    WHERE cpa.project_id = p_project_id
      AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
      AND cpa.is_active = true
      AND cpa.revoked_at IS NULL
      AND cc.is_active = true;
  END IF;

  v_readiness := public.get_project_mobilisation_readiness(p_project_id);

  RETURN jsonb_build_object(
    'project_id', v_proj.id,
    'mobilisation_status', v_proj.mobilisation_status,
    'mobilisation_deposit_rate', COALESCE(v_proj.mobilisation_deposit_rate, (v_readiness->>'mobilisation_deposit_rate')::numeric),
    'mobilisation_required_amount', CASE WHEN v_can_view_fin THEN (v_readiness->>'mobilisation_required_amount')::numeric ELSE NULL END,
    'mobilisation_approved_by_name', v_proj.mobilisation_approved_by_name,
    'mobilisation_approved_at', v_proj.mobilisation_approved_at,
    'mobilisation_notes', v_proj.mobilisation_notes,
    'eligible_for_approval', COALESCE((v_readiness->>'eligible_for_approval')::boolean, false),
    'outstanding_conditions', COALESCE(v_readiness->'outstanding_conditions', '[]'::jsonb),
    'has_accepted_agreement', COALESCE((v_readiness->>'has_accepted_agreement')::boolean, false),
    'verified_paid_total', CASE WHEN v_can_view_fin THEN (v_readiness->>'verified_paid_total')::numeric ELSE NULL END,
    'handover_pack_status', v_proj.handover_pack_status,
    'handover_pack_issued_by_name', v_proj.handover_pack_issued_by_name,
    'handover_pack_issued_at', v_proj.handover_pack_issued_at,
    'handover_pack_issued_notes', v_proj.handover_pack_issued_notes,
    'handover_pack_signed_by_name', v_proj.handover_pack_signed_by_name,
    'handover_pack_signed_at', v_proj.handover_pack_signed_at,
    'handover_pack_signed_notes', v_proj.handover_pack_signed_notes,
    'final_account_status', CASE WHEN v_can_view_fin THEN v_proj.final_account_status ELSE NULL END,
    'final_account_notes', CASE WHEN v_can_view_fin THEN v_proj.final_account_notes ELSE NULL END,
    'final_account_updated_at', v_proj.final_account_updated_at
  );
END;
$$;

-- 5B. Update mobilisation deposit rate / required target (authorized staff, before approval)
CREATE OR REPLACE FUNCTION public.update_project_mobilisation_terms(
  p_project_id uuid,
  p_deposit_rate numeric,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_proj public.projects%ROWTYPE;
  v_contract_value numeric := 0;
  v_required numeric := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (public.auth_can_approve_mobilisation(v_uid) OR public.auth_can_manage_client_invoices(v_uid))
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(p_project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions to update mobilisation deposit terms.' USING ERRCODE = '42501';
  END IF;

  IF p_deposit_rate IS NULL OR p_deposit_rate <= 0 OR p_deposit_rate > 1 THEN
    RAISE EXCEPTION 'Deposit rate must be between 0.01 (1%%) and 1.00 (100%%).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_proj.mobilisation_status = 'approved' THEN
    RAISE EXCEPTION 'Mobilisation is already approved; deposit terms are locked.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    (
      SELECT q.total_amount
      FROM public.client_quotations_contracts q
      WHERE q.project_id = p_project_id AND q.status = 'accepted'
      ORDER BY q.decided_at DESC NULLS LAST, q.version_number DESC
      LIMIT 1
    ),
    v_proj.contract_value,
    0
  ) INTO v_contract_value;

  v_required := ROUND(v_contract_value * p_deposit_rate, 2);

  PERFORM set_config('davejoe.governance_rpc', 'trusted', true);

  UPDATE public.projects
  SET
    mobilisation_deposit_rate = p_deposit_rate,
    mobilisation_required_amount = CASE WHEN v_contract_value > 0 THEN v_required ELSE NULL END,
    mobilisation_notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), mobilisation_notes),
    updated_at = now()
  WHERE id = p_project_id;

  PERFORM public.log_audit_event(
    'client_portal.mobilisation_terms_updated',
    'client_portal',
    'projects',
    p_project_id::text,
    jsonb_build_object(
      'mobilisation_deposit_rate', v_proj.mobilisation_deposit_rate,
      'mobilisation_required_amount', v_proj.mobilisation_required_amount
    ),
    jsonb_build_object(
      'mobilisation_deposit_rate', p_deposit_rate,
      'mobilisation_required_amount', v_required
    )
  );

  RETURN public.get_project_mobilisation_readiness(p_project_id);
END;
$$;

-- 5C. Server-enforced Mobilisation Approval RPC (blocks incomplete conditions)
CREATE OR REPLACE FUNCTION public.approve_project_mobilisation(
  p_project_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_proj public.projects%ROWTYPE;
  v_readiness jsonb;
  v_conditions text[];
  v_required numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_can_approve_mobilisation(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(p_project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Access denied: projects.approve permission is required to authorize project mobilisation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_proj.mobilisation_status = 'approved' THEN
    RAISE EXCEPTION 'Project mobilisation has already been approved.' USING ERRCODE = '22023';
  END IF;

  v_readiness := public.get_project_mobilisation_readiness(p_project_id);

  IF NOT COALESCE((v_readiness->>'eligible_for_approval')::boolean, false) THEN
    SELECT COALESCE(array_agg(val), ARRAY['Mobilisation preconditions incomplete'])
    INTO v_conditions
    FROM jsonb_array_elements_text(COALESCE(v_readiness->'outstanding_conditions', '[]'::jsonb)) AS val;

    RAISE EXCEPTION 'Cannot approve mobilisation. Outstanding conditions: %',
      array_to_string(v_conditions, '; ')
      USING ERRCODE = '42501';
  END IF;

  v_actor_name := public.auth_resolve_profile_display_name(v_uid);
  v_required := COALESCE((v_readiness->>'mobilisation_required_amount')::numeric, v_proj.mobilisation_required_amount);

  PERFORM set_config('davejoe.governance_rpc', 'trusted', true);

  UPDATE public.projects
  SET
    mobilisation_status = 'approved',
    mobilisation_deposit_rate = COALESCE(v_proj.mobilisation_deposit_rate, (v_readiness->>'mobilisation_deposit_rate')::numeric),
    mobilisation_required_amount = v_required,
    mobilisation_approved_by = v_uid,
    mobilisation_approved_by_name = v_actor_name,
    mobilisation_approved_at = now(),
    mobilisation_notes = COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), mobilisation_notes),
    updated_at = now()
  WHERE id = p_project_id;

  PERFORM public.log_audit_event(
    'client_portal.mobilisation_approved',
    'client_portal',
    'projects',
    p_project_id::text,
    jsonb_build_object('mobilisation_status', v_proj.mobilisation_status),
    jsonb_build_object(
      'mobilisation_status', 'approved',
      'approved_by', v_uid,
      'approved_by_name', v_actor_name,
      'required_amount', v_required,
      'verified_paid_total', v_readiness->'verified_paid_total',
      'notes', NULLIF(trim(COALESCE(p_notes, '')), '')
    )
  );

  IF to_regprocedure('public.internal_notify_project_clients(uuid,text,uuid,text,text,text,text,text,text,uuid,text,text,jsonb,boolean)') IS NOT NULL THEN
    PERFORM public.internal_notify_project_clients(
      p_project_id,
      NULL,
      v_uid,
      'Project Mobilisation Approved',
      format('%s has been formally cleared for site mobilisation by %s.', v_proj.name, v_actor_name),
      'approval_decision',
      'client_portal',
      'high',
      'projects',
      p_project_id,
      '/client-portal/dashboard',
      'mob-approved-' || p_project_id::text || '-' || to_char(now(), 'YYYYMMDDHH24MISS'),
      jsonb_build_object('mobilisation_status', 'approved'),
      false
    );
  END IF;

  IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
    PERFORM public.internal_notify_roles(
      ARRAY['management', 'executive_director', 'admin', 'accounts', 'supervisor', 'technical'],
      v_uid,
      'Mobilisation Approved: ' || v_proj.project_code,
      format('%s cleared for site mobilisation by %s.', v_proj.name, v_actor_name),
      'approval_decision',
      'projects',
      'normal',
      'projects',
      p_project_id,
      p_project_id,
      NULL,
      'staff-mob-approved-' || p_project_id::text || '-' || to_char(now(), 'YYYYMMDDHH24MISS'),
      jsonb_build_object('mobilisation_status', 'approved'),
      v_uid
    );
  END IF;

  RETURN public.get_project_mobilisation_readiness(p_project_id);
END;
$$;

-- 5D. Invoice Draft / Issue / Void RPCs
CREATE OR REPLACE FUNCTION public.save_client_invoice(
  p_project_id uuid,
  p_title text,
  p_stage_label text,
  p_amount numeric,
  p_due_date date DEFAULT NULL,
  p_currency text DEFAULT 'NGN',
  p_description text DEFAULT NULL,
  p_line_items jsonb DEFAULT '[]'::jsonb,
  p_variation_id uuid DEFAULT NULL,
  p_is_subcontract_confidential boolean DEFAULT false,
  p_notes text DEFAULT NULL,
  p_issue_immediately boolean DEFAULT false,
  p_invoice_id uuid DEFAULT NULL
)
RETURNS public.client_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_proj public.projects%ROWTYPE;
  v_existing public.client_invoices%ROWTYPE;
  v_saved public.client_invoices%ROWTYPE;
  v_target_status text;
  v_ref text;
  v_items jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_can_manage_client_invoices(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(p_project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions or project access to create or edit client invoices.'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(p_title, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Invoice title is required.' USING ERRCODE = '22023';
  END IF;

  IF NULLIF(trim(COALESCE(p_stage_label, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Commercial stage label is required.' USING ERRCODE = '22023';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invoice amount must be greater than zero.' USING ERRCODE = '22023';
  END IF;

  v_items := COALESCE(p_line_items, '[]'::jsonb);
  IF jsonb_typeof(v_items) <> 'array' THEN
    RAISE EXCEPTION 'Line items must be a JSON array.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_proj.client_id IS NULL THEN
    RAISE EXCEPTION 'Link a client account to this project before creating client invoices.' USING ERRCODE = '42501';
  END IF;

  v_actor_name := public.auth_resolve_profile_display_name(v_uid);
  v_target_status := CASE WHEN COALESCE(p_issue_immediately, false) THEN 'issued' ELSE 'draft' END;

  IF p_invoice_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.client_invoices WHERE id = p_invoice_id FOR UPDATE;
    IF NOT FOUND OR v_existing.project_id <> p_project_id THEN
      RAISE EXCEPTION 'Draft invoice not found for this project.' USING ERRCODE = 'P0002';
    END IF;
    IF v_existing.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft invoices can be edited. Issued invoices must be voided and re-issued.'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.client_invoices
    SET
      variation_id = p_variation_id,
      stage_label = trim(p_stage_label),
      title = trim(p_title),
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      line_items = v_items,
      currency = COALESCE(NULLIF(trim(COALESCE(p_currency, '')), ''), v_proj.currency, 'NGN'),
      amount = ROUND(p_amount, 2),
      due_date = p_due_date,
      is_subcontract_confidential = COALESCE(p_is_subcontract_confidential, false),
      notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      status = v_target_status,
      issued_by = CASE WHEN v_target_status = 'issued' THEN v_uid ELSE issued_by END,
      issued_by_name = CASE WHEN v_target_status = 'issued' THEN v_actor_name ELSE issued_by_name END,
      issued_at = CASE WHEN v_target_status = 'issued' THEN now() ELSE NULL END,
      updated_by = v_uid,
      updated_by_name = v_actor_name,
      updated_at = now()
    WHERE id = p_invoice_id
    RETURNING * INTO v_saved;
  ELSE
    v_ref := 'INV-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));

    INSERT INTO public.client_invoices (
      invoice_ref,
      project_id,
      client_id,
      variation_id,
      stage_label,
      title,
      description,
      line_items,
      currency,
      amount,
      due_date,
      is_subcontract_confidential,
      notes,
      status,
      issued_by,
      issued_by_name,
      issued_at,
      updated_by,
      updated_by_name
    ) VALUES (
      v_ref,
      p_project_id,
      v_proj.client_id,
      p_variation_id,
      trim(p_stage_label),
      trim(p_title),
      NULLIF(trim(COALESCE(p_description, '')), ''),
      v_items,
      COALESCE(NULLIF(trim(COALESCE(p_currency, '')), ''), v_proj.currency, 'NGN'),
      ROUND(p_amount, 2),
      p_due_date,
      COALESCE(p_is_subcontract_confidential, false),
      NULLIF(trim(COALESCE(p_notes, '')), ''),
      v_target_status,
      CASE WHEN v_target_status = 'issued' THEN v_uid ELSE NULL END,
      CASE WHEN v_target_status = 'issued' THEN v_actor_name ELSE NULL END,
      CASE WHEN v_target_status = 'issued' THEN now() ELSE NULL END,
      v_uid,
      v_actor_name
    )
    RETURNING * INTO v_saved;
  END IF;

  PERFORM public.log_audit_event(
    CASE WHEN v_saved.status = 'issued' THEN 'client_portal.invoice_issued' ELSE 'client_portal.invoice_draft_saved' END,
    'finance',
    'client_invoices',
    v_saved.id::text,
    NULL,
    jsonb_build_object(
      'invoice_ref', v_saved.invoice_ref,
      'project_id', v_saved.project_id,
      'status', v_saved.status,
      'amount', v_saved.amount,
      'currency', v_saved.currency
    )
  );

  IF v_saved.status = 'issued'
     AND to_regprocedure('public.internal_notify_project_clients(uuid,text,uuid,text,text,text,text,text,text,uuid,text,text,jsonb,boolean)') IS NOT NULL
  THEN
    PERFORM public.internal_notify_project_clients(
      v_saved.project_id,
      'view_financials',
      v_uid,
      'New Official Invoice Issued: ' || v_saved.invoice_ref,
      format('%s (%s %s) has been issued to your Finance & Payments ledger.', v_saved.title, v_saved.currency, to_char(v_saved.amount, 'FM999,999,999,990.00')),
      'status_update',
      'client_portal',
      'high',
      'client_invoices',
      v_saved.id,
      '/client-portal/dashboard',
      'inv-issued-' || v_saved.id::text,
      jsonb_build_object('invoice_ref', v_saved.invoice_ref, 'amount', v_saved.amount),
      v_saved.is_subcontract_confidential
    );
  END IF;

  RETURN v_saved;
END;
$$;

CREATE OR REPLACE FUNCTION public.issue_client_invoice(
  p_invoice_id uuid
)
RETURNS public.client_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_inv public.client_invoices%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv FROM public.client_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.auth_can_manage_client_invoices(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(v_inv.project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions or project access to issue invoices.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft invoices can be issued (current status: %).', v_inv.status USING ERRCODE = '42501';
  END IF;

  v_actor_name := public.auth_resolve_profile_display_name(v_uid);

  UPDATE public.client_invoices
  SET
    status = 'issued',
    issued_by = v_uid,
    issued_by_name = v_actor_name,
    issued_at = now(),
    updated_by = v_uid,
    updated_by_name = v_actor_name,
    updated_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_inv;

  PERFORM public.log_audit_event(
    'client_portal.invoice_issued',
    'finance',
    'client_invoices',
    v_inv.id::text,
    jsonb_build_object('status', 'draft'),
    jsonb_build_object('status', 'issued', 'invoice_ref', v_inv.invoice_ref, 'issued_by_name', v_actor_name)
  );

  IF to_regprocedure('public.internal_notify_project_clients(uuid,text,uuid,text,text,text,text,text,text,uuid,text,text,jsonb,boolean)') IS NOT NULL THEN
    PERFORM public.internal_notify_project_clients(
      v_inv.project_id,
      'view_financials',
      v_uid,
      'Official Invoice Issued: ' || v_inv.invoice_ref,
      format('%s (%s %s) is ready for review and payment submission.', v_inv.title, v_inv.currency, to_char(v_inv.amount, 'FM999,999,999,990.00')),
      'status_update',
      'client_portal',
      'high',
      'client_invoices',
      v_inv.id,
      '/client-portal/dashboard',
      'inv-issued-' || v_inv.id::text,
      jsonb_build_object('invoice_ref', v_inv.invoice_ref, 'amount', v_inv.amount),
      v_inv.is_subcontract_confidential
    );
  END IF;

  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.void_client_invoice(
  p_invoice_id uuid,
  p_reason text
)
RETURNS public.client_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_inv public.client_invoices%ROWTYPE;
  v_prev_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A void reason is mandatory.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inv FROM public.client_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.auth_can_manage_client_invoices(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(v_inv.project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Insufficient permissions or project access to void invoices.' USING ERRCODE = '42501';
  END IF;

  v_prev_status := v_inv.status;
  v_actor_name := public.auth_resolve_profile_display_name(v_uid);

  UPDATE public.client_invoices
  SET
    status = 'voided',
    voided_by = v_uid,
    voided_by_name = v_actor_name,
    voided_at = now(),
    void_reason = trim(p_reason),
    updated_by = v_uid,
    updated_by_name = v_actor_name,
    updated_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_inv;

  PERFORM public.log_audit_event(
    'client_portal.invoice_voided',
    'finance',
    'client_invoices',
    v_inv.id::text,
    jsonb_build_object('status', v_prev_status),
    jsonb_build_object('status', 'voided', 'invoice_ref', v_inv.invoice_ref, 'void_reason', trim(p_reason))
  );

  IF v_prev_status = 'issued'
     AND to_regprocedure('public.internal_notify_project_clients(uuid,text,uuid,text,text,text,text,text,text,uuid,text,text,jsonb,boolean)') IS NOT NULL
  THEN
    PERFORM public.internal_notify_project_clients(
      v_inv.project_id,
      'view_financials',
      v_uid,
      'Invoice Cancelled / Voided: ' || v_inv.invoice_ref,
      format('Invoice %s has been voided by Davejoe Accounts. Reason: %s', v_inv.invoice_ref, trim(p_reason)),
      'status_update',
      'client_portal',
      'normal',
      'client_invoices',
      v_inv.id,
      '/client-portal/dashboard',
      'inv-voided-' || v_inv.id::text,
      jsonb_build_object('invoice_ref', v_inv.invoice_ref),
      v_inv.is_subcontract_confidential
    );
  END IF;

  RETURN v_inv;
END;
$$;

-- 5E. Client Payment Verification / Rejection / Clarification RPC
CREATE OR REPLACE FUNCTION public.review_client_payment_submission(
  p_submission_id uuid,
  p_decision text,
  p_notes text DEFAULT NULL,
  p_receipt_no text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_sub public.client_payment_submissions%ROWTYPE;
  v_inv public.client_invoices%ROWTYPE;
  v_proj public.projects%ROWTYPE;
  v_readiness jsonb;
  v_prev_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('verified', 'rejected', 'clarification_requested') THEN
    RAISE EXCEPTION 'Invalid payment verification decision: %', p_decision USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sub FROM public.client_payment_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment submission not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.auth_can_verify_client_payments(v_uid)
    AND (public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(v_sub.project_id, v_uid))
  ) THEN
    RAISE EXCEPTION 'Access denied: authorized finance/accounts permission and project access are required.'
      USING ERRCODE = '42501';
  END IF;

  IF v_sub.submitted_by_user_id IS NOT NULL AND v_sub.submitted_by_user_id = v_uid THEN
    RAISE EXCEPTION 'Separation of Duties violation: you cannot verify or reject your own payment submission.'
      USING ERRCODE = '42501';
  END IF;

  v_prev_status := v_sub.status;
  v_actor_name := public.auth_resolve_profile_display_name(v_uid);

  SELECT * INTO v_inv FROM public.client_invoices WHERE id = v_sub.invoice_id;
  SELECT * INTO v_proj FROM public.projects WHERE id = v_sub.project_id FOR UPDATE;

  UPDATE public.client_payment_submissions
  SET
    status = p_decision,
    review_notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
    receipt_no = CASE WHEN p_decision = 'verified' THEN NULLIF(trim(COALESCE(p_receipt_no, '')), '') ELSE NULL END,
    reviewed_by_user_id = v_uid,
    reviewed_by_name = v_actor_name,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_sub;

  -- Advance project from awaiting_agreement -> awaiting_mobilisation (NEVER auto-approved!)
  IF p_decision = 'verified'
     AND v_proj.mobilisation_status = 'awaiting_agreement'
     AND EXISTS (
       SELECT 1 FROM public.client_quotations_contracts q
       WHERE q.project_id = v_proj.id AND q.status = 'accepted'
     )
  THEN
    PERFORM set_config('davejoe.governance_rpc', 'trusted', true);
    UPDATE public.projects
    SET
      mobilisation_status = 'awaiting_mobilisation',
      updated_at = now()
    WHERE id = v_proj.id;
  END IF;

  PERFORM public.log_audit_event(
    'client_portal.payment_' || p_decision,
    'finance',
    'client_payment_submissions',
    v_sub.id::text,
    jsonb_build_object('status', v_prev_status),
    jsonb_build_object(
      'status', v_sub.status,
      'payment_ref', v_sub.payment_ref,
      'invoice_id', v_sub.invoice_id,
      'amount', v_sub.amount,
      'receipt_no', v_sub.receipt_no,
      'review_notes', v_sub.review_notes
    )
  );

  IF to_regprocedure('public.internal_notify_project_clients(uuid,text,uuid,text,text,text,text,text,text,uuid,text,text,jsonb,boolean)') IS NOT NULL THEN
    PERFORM public.internal_notify_project_clients(
      v_sub.project_id,
      'view_financials',
      v_uid,
      CASE
        WHEN v_sub.status = 'verified' THEN 'Payment Verified & Receipt Issued: ' || COALESCE(v_sub.receipt_no, v_sub.payment_ref)
        WHEN v_sub.status = 'clarification_requested' THEN 'Payment Clarification Requested: ' || v_sub.payment_ref
        ELSE 'Payment Evidence Rejected: ' || v_sub.payment_ref
      END,
      CASE
        WHEN v_sub.status = 'verified' THEN format('Transfer %s (%s %s) verified by Davejoe Accounts. Receipt %s is now available.', v_sub.payment_ref, v_sub.currency, to_char(v_sub.amount, 'FM999,999,999,990.00'), COALESCE(v_sub.receipt_no, ''))
        ELSE format('Update on payment %s: %s', v_sub.payment_ref, COALESCE(v_sub.review_notes, 'Review required'))
      END,
      'approval_decision',
      'client_portal',
      CASE WHEN v_sub.status = 'verified' THEN 'normal' ELSE 'high' END,
      'client_payment_submissions',
      v_sub.id,
      '/client-portal/dashboard',
      'pay-' || v_sub.status || '-' || v_sub.id::text || '-' || to_char(now(), 'YYYYMMDDHH24MISS'),
      jsonb_build_object('payment_ref', v_sub.payment_ref, 'status', v_sub.status, 'receipt_no', v_sub.receipt_no),
      COALESCE(v_inv.is_subcontract_confidential, false)
    );
  END IF;

  IF v_sub.status = 'verified'
     AND to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL
  THEN
    PERFORM public.internal_notify_roles(
      ARRAY['management', 'executive_director'],
      v_uid,
      'Client Payment Verified: ' || v_proj.project_code,
      format('%s verified %s %s (%s). Review Mobilisation Readiness Gate.', v_actor_name, v_sub.currency, to_char(v_sub.amount, 'FM999,999,999,990.00'), v_sub.payment_ref),
      'status_update',
      'finance',
      'normal',
      'client_payment_submissions',
      v_sub.id,
      v_sub.project_id,
      NULL,
      'staff-pay-verified-' || v_sub.id::text,
      jsonb_build_object('payment_ref', v_sub.payment_ref, 'receipt_no', v_sub.receipt_no),
      v_uid
    );
  END IF;

  v_readiness := public.get_project_mobilisation_readiness(v_sub.project_id);

  RETURN jsonb_build_object(
    'submission', to_jsonb(v_sub),
    'readiness', v_readiness
  );
END;
$$;

-- Notify Accounts when a client submits payment evidence (trigger on INSERT)
CREATE OR REPLACE FUNCTION public.trg_notify_accounts_on_payment_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_proj_code text;
BEGIN
  IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT project_code INTO v_proj_code FROM public.projects WHERE id = NEW.project_id;

  PERFORM public.internal_notify_roles(
    ARRAY['accounts', 'management', 'executive_director'],
    NEW.submitted_by_user_id,
    'Client Payment Evidence Submitted: ' || COALESCE(v_proj_code, 'Project'),
    format('%s submitted %s %s (Ref: %s) awaiting Accounts verification.', COALESCE(NEW.submitted_by_name, 'Client'), NEW.currency, to_char(NEW.amount, 'FM999,999,999,990.00'), NEW.transfer_reference),
    'approval_request',
    'finance',
    'high',
    'client_payment_submissions',
    NEW.id,
    NEW.project_id,
    NULL,
    'pay-submitted-' || NEW.id::text,
    jsonb_build_object('payment_ref', NEW.payment_ref, 'amount', NEW.amount),
    NEW.submitted_by_user_id
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_notify_accounts_on_payment_submission() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_accounts_on_payment_submission ON public.client_payment_submissions;
CREATE TRIGGER trg_notify_accounts_on_payment_submission
  AFTER INSERT ON public.client_payment_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_notify_accounts_on_payment_submission();

-- Advance project from awaiting_agreement -> awaiting_mobilisation on accepted quote/contract
CREATE OR REPLACE FUNCTION public.trg_sync_mobilisation_on_quote_accept()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'accepted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'accepted') THEN
    PERFORM set_config('davejoe.governance_rpc', 'trusted', true);
    UPDATE public.projects
    SET
      mobilisation_status = CASE
        WHEN mobilisation_status = 'awaiting_agreement' THEN 'awaiting_mobilisation'
        ELSE mobilisation_status
      END,
      mobilisation_required_amount = COALESCE(
        mobilisation_required_amount,
        ROUND(
          COALESCE(NEW.total_amount, contract_value, 0) * COALESCE(
            mobilisation_deposit_rate,
            CASE
              WHEN project_delivery_model IN ('direct_corporate', 'main_contractor_subcontract', 'multi_party_commercial') THEN 0.50
              ELSE 0.60
            END
          ),
          2
        )
      ),
      updated_at = now()
    WHERE id = NEW.project_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_sync_mobilisation_on_quote_accept() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.client_quotations_contracts') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sync_mobilisation_on_quote_accept ON public.client_quotations_contracts;
    CREATE TRIGGER trg_sync_mobilisation_on_quote_accept
      AFTER INSERT OR UPDATE OF status ON public.client_quotations_contracts
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_sync_mobilisation_on_quote_accept();
  END IF;
END $$;

-- Restrict and grant execution permissions cleanly
REVOKE ALL ON FUNCTION public.get_project_mobilisation_readiness(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_client_project_governance_state(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_project_mobilisation_terms(uuid, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_project_mobilisation(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_client_invoice(uuid, text, text, numeric, date, text, text, jsonb, uuid, boolean, text, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_client_invoice(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_client_invoice(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_client_payment_submission(uuid, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_project_mobilisation_readiness(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_project_governance_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_project_mobilisation_terms(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_project_mobilisation(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_client_invoice(uuid, text, text, numeric, date, text, text, jsonb, uuid, boolean, text, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_client_invoice(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_client_invoice(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_client_payment_submission(uuid, text, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. ENSURE REALTIME PUBLICATION FOR ALL MOBILISATION & FINANCIAL TABLES
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'projects',
    'client_invoices',
    'client_payment_submissions',
    'client_quotations_contracts',
    'notifications'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF to_regclass('public.' || v_table) IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = v_table
         ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

COMMIT;
