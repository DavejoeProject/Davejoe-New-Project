-- ==============================================================================
-- DAVEJOE INTERIORS — DIGITAL OPERATING SYSTEM (OMS V3.0)
-- MIGRATION: 20261206000001_v3_r1a_unified_client_portal_workflows.sql
--
-- Purpose:
--   Additive, idempotent database schema extensions supporting the Unified
--   Client & Project Partner Portal workflows while preserving ALL existing
--   Release 1A RLS boundaries, authority limits, COI walls, and financial
--   isolation rules:
--     1. Mobilisation readiness, contractual handover pack & final account
--        columns on public.projects (strictly separate states)
--     2. Client communication preference columns on public.client_contacts +
--        self-service update_my_client_contact_preferences RPC
--     3. Client Invoices, Client Payment Evidence Submissions (always starts as
--        pending_verification; only Accounts/Leadership may verify & issue
--        receipt_no), and QS Progress Claims / Valuations
--     4. Official Project Messages & Virtual Walkthrough / Visit Requests
--     5. Formal RFIs (technical clarification NEVER auto-creates/approves a
--        paid variation) & Site Instructions Register
--     6. Post-Handover Voluntary Feedback (requires contractual handover first
--        and keeps publish_consent explicit & opt-in) & Client Referrals
--     7. Least-privilege RLS policies, column/transition guards, & scoped
--        private storage validation
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS ON public.projects & public.client_contacts
-- ------------------------------------------------------------------------------
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS mobilisation_status text NOT NULL DEFAULT 'awaiting_agreement'
    CHECK (mobilisation_status IN ('awaiting_agreement', 'awaiting_mobilisation', 'approved')),
  ADD COLUMN IF NOT EXISTS mobilisation_deposit_rate numeric(5,4) NOT NULL DEFAULT 0.60,
  ADD COLUMN IF NOT EXISTS mobilisation_required_amount numeric(14,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mobilisation_approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS mobilisation_approved_by_name text,
  ADD COLUMN IF NOT EXISTS mobilisation_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS mobilisation_notes text,
  ADD COLUMN IF NOT EXISTS handover_pack_status text NOT NULL DEFAULT 'preparing'
    CHECK (handover_pack_status IN ('preparing', 'issued', 'signed')),
  ADD COLUMN IF NOT EXISTS handover_pack_issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS handover_pack_issued_by_name text,
  ADD COLUMN IF NOT EXISTS handover_pack_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS handover_pack_issued_notes text,
  ADD COLUMN IF NOT EXISTS handover_pack_signed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS handover_pack_signed_by_name text,
  ADD COLUMN IF NOT EXISTS handover_pack_signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS handover_pack_signed_notes text,
  ADD COLUMN IF NOT EXISTS final_account_status text NOT NULL DEFAULT 'interim_account'
    CHECK (final_account_status IN ('not_opened', 'interim_account', 'final_account_closed')),
  ADD COLUMN IF NOT EXISTS final_account_notes text,
  ADD COLUMN IF NOT EXISTS final_account_updated_at timestamptz;

ALTER TABLE public.client_contacts
  ADD COLUMN IF NOT EXISTS preferred_channel text NOT NULL DEFAULT 'Portal'
    CHECK (preferred_channel IN ('Portal', 'Official WhatsApp', 'Official email', 'Company phone')),
  ADD COLUMN IF NOT EXISTS preferred_notify_time text NOT NULL DEFAULT '18:00',
  ADD COLUMN IF NOT EXISTS weekly_summary_opt_in boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS billing_contact text;

-- ------------------------------------------------------------------------------
-- 2. CLIENT INVOICES, PAYMENT SUBMISSIONS & QS PROGRESS CLAIMS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  variation_id uuid REFERENCES public.project_variations(id) ON DELETE SET NULL,
  stage_label text NOT NULL,
  title text NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  amount numeric(14,2) NOT NULL CHECK (amount >= 0),
  due_date date,
  is_subcontract_confidential boolean NOT NULL DEFAULT false,
  notes text,
  issued_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  issued_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_invoices_project
  ON public.client_invoices (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.client_payment_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_ref text NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES public.client_invoices(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  currency text NOT NULL DEFAULT 'NGN',
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  transfer_reference text NOT NULL,
  payment_method text NOT NULL DEFAULT 'bank_transfer',
  evidence_media jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'verified', 'rejected')),
  submitted_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by_name text,
  reviewed_at timestamptz,
  review_notes text,
  receipt_no text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_payment_submissions_project
  ON public.client_payment_submissions (project_id, invoice_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS public.project_progress_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  area_label text NOT NULL,
  title text NOT NULL,
  currency text NOT NULL DEFAULT 'NGN',
  claimed_amount numeric(14,2) NOT NULL CHECK (claimed_amount > 0),
  certified_amount numeric(14,2),
  retention_amount numeric(14,2) DEFAULT 0,
  deductions_amount numeric(14,2) DEFAULT 0,
  certification_notes text,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'certified', 'queried')),
  is_subcontract_confidential boolean NOT NULL DEFAULT false,
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name text,
  certified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  certified_by_name text,
  certified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_progress_claims_project
  ON public.project_progress_claims (project_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. OFFICIAL PROJECT MESSAGES & VIRTUAL WALKTHROUGH / VISIT REQUESTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_project_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  sender_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sender_name text NOT NULL,
  sender_role_title text,
  channel text NOT NULL DEFAULT 'Portal'
    CHECK (channel IN ('Portal', 'Official WhatsApp', 'Official email', 'Company phone')),
  body text NOT NULL,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_official_staff_message boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_project_messages_project
  ON public.client_project_messages (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.client_walkthrough_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  requested_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  requested_by_name text,
  scheduled_for timestamptz NOT NULL,
  client_timezone text NOT NULL DEFAULT 'Africa/Lagos',
  agenda text NOT NULL,
  recording_consent boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled')),
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_by_name text,
  confirmed_at timestamptz,
  confirmation_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_walkthrough_requests_project
  ON public.client_walkthrough_requests (project_id, scheduled_for DESC);

-- ------------------------------------------------------------------------------
-- 4. FORMAL RFIs & SITE INSTRUCTIONS REGISTER
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_rfis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rfi_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  area_label text NOT NULL,
  title text NOT NULL,
  question text NOT NULL,
  drawing_ref text,
  recipient_role text NOT NULL,
  schedule_impact text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'closed')),
  raised_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  raised_by_name text,
  response_notes text,
  responded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  responded_by_name text,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_rfis_project
  ON public.project_rfis (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.project_site_instructions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instruction_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  area_label text NOT NULL,
  instruction_type text NOT NULL
    CHECK (instruction_type IN ('Approved variation', 'Main-contractor instruction', 'Site clarification', 'Client instruction')),
  title text NOT NULL,
  body text NOT NULL,
  source_variation_id uuid REFERENCES public.project_variations(id) ON DELETE SET NULL,
  issuer_name text NOT NULL,
  logged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  logged_by_name text,
  status text NOT NULL DEFAULT 'logged_for_review'
    CHECK (status IN ('logged_for_review', 'released_for_work', 'superseded')),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_site_instructions_project
  ON public.project_site_instructions (project_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 5. POST-HANDOVER VOLUNTARY FEEDBACK & CLIENT REFERRALS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_post_handover_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments text NOT NULL,
  publish_consent boolean NOT NULL DEFAULT false,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_feedback_project
  ON public.client_post_handover_feedback (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.client_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_ref text NOT NULL UNIQUE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  referred_name text NOT NULL,
  service_interest text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'recorded'
    CHECK (status IN ('recorded', 'contacted', 'converted', 'archived')),
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_referrals_client
  ON public.client_referrals (client_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 6. SECURITY GUARDS & STATE SEPARATION TRIGGERS
-- ------------------------------------------------------------------------------

-- Helper: validate attachment array strictly points into client-portal-evidence/<project_id>/...
CREATE OR REPLACE FUNCTION public.auth_validate_portal_evidence_array(
  p_project_id uuid,
  p_media jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_item jsonb;
  v_path text;
  v_bucket text;
BEGIN
  IF p_media IS NULL THEN
    RETURN true;
  END IF;
  IF jsonb_typeof(p_media) <> 'array' THEN
    RETURN false;
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_media)
  LOOP
    v_path := COALESCE(v_item->>'storage_path', '');
    v_bucket := COALESCE(v_item->>'bucket_id', 'client-portal-evidence');
    IF v_bucket <> 'client-portal-evidence'
       OR trim(v_path) = ''
       OR left(v_path, 1) = '/'
       OR position('..' in v_path) > 0
       OR split_part(v_path, '/', 1) IS DISTINCT FROM p_project_id::text
    THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auth_validate_portal_evidence_array(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- 6A. Payment submission guard: clients ALWAYS enter as pending_verification;
--     ONLY Accounts or Leadership can verify/reject and mint receipt_no.
CREATE OR REPLACE FUNCTION public.trg_guard_client_payment_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_finance boolean;
  v_inv public.client_invoices%ROWTYPE;
  v_verified_sum numeric(14,2);
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Inactive account.' USING ERRCODE = '42501';
  END IF;

  v_is_finance := public.auth_is_leadership(v_uid) OR public.auth_has_role('accounts');

  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_inv FROM public.client_invoices WHERE id = NEW.invoice_id;
    IF NOT FOUND OR v_inv.project_id <> NEW.project_id THEN
      RAISE EXCEPTION 'Invoice does not match the selected project.' USING ERRCODE = '42501';
    END IF;

    IF NOT public.auth_validate_portal_evidence_array(NEW.project_id, NEW.evidence_media) THEN
      RAISE EXCEPTION 'Payment evidence must be stored in this project portal bucket.' USING ERRCODE = '42501';
    END IF;

    IF NOT v_is_finance THEN
      IF NOT public.auth_client_can_approve_amount(NEW.project_id, 'approve_payments', NEW.amount, v_uid) THEN
        RAISE EXCEPTION 'Payment submission denied: payment authority or monetary approval limit is required.' USING ERRCODE = '42501';
      END IF;

      SELECT COALESCE(sum(amount), 0) INTO v_verified_sum
      FROM public.client_payment_submissions
      WHERE invoice_id = NEW.invoice_id AND status = 'verified';

      IF NEW.amount > GREATEST(0, v_inv.amount - v_verified_sum) THEN
        RAISE EXCEPTION 'Submitted amount exceeds remaining invoice balance.' USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
      NEW.client_id := COALESCE(v_actor.client_id, v_inv.client_id);
      NEW.submitted_by_user_id := v_uid;
      NEW.submitted_by_name := v_actor.full_name;
      NEW.status := 'pending_verification';
      NEW.reviewed_by_user_id := NULL;
      NEW.reviewed_by_name := NULL;
      NEW.reviewed_at := NULL;
      NEW.review_notes := NULL;
      NEW.receipt_no := NULL;
    END IF;

    NEW.payment_ref := 'PAY-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    NEW.submitted_at := now();
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE: Strictly restricted to Accounts or Leadership
  IF NOT v_is_finance THEN
    RAISE EXCEPTION 'Only Davejoe Accounts or Leadership may verify or reject payment submissions.' USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'pending_verification' THEN
    RAISE EXCEPTION 'This payment submission has already been reviewed.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Payment review outcome must be verified or rejected.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'verified' THEN
    SELECT * INTO v_inv FROM public.client_invoices WHERE id = OLD.invoice_id;
    SELECT COALESCE(sum(amount), 0) INTO v_verified_sum
    FROM public.client_payment_submissions
    WHERE invoice_id = OLD.invoice_id AND status = 'verified' AND id <> OLD.id;

    IF OLD.amount > GREATEST(0, v_inv.amount - v_verified_sum) THEN
      RAISE EXCEPTION 'Another verified payment already covers this invoice balance.' USING ERRCODE = '42501';
    END IF;

    NEW.receipt_no := COALESCE(NEW.receipt_no, 'RCP-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6)));
  ELSE
    NEW.receipt_no := NULL;
  END IF;

  NEW.reviewed_by_user_id := v_uid;
  NEW.reviewed_by_name := public.auth_resolve_profile_display_name(v_uid);
  NEW.reviewed_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_client_payment_submission() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_client_payment_submission ON public.client_payment_submissions;
CREATE TRIGGER trg_guard_client_payment_submission
  BEFORE INSERT OR UPDATE ON public.client_payment_submissions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_client_payment_submission();

-- 6B. Progress Claim / QS Certification guard (separate from payment receipt verification)
CREATE OR REPLACE FUNCTION public.trg_guard_progress_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT (public.auth_is_leadership(v_uid) OR public.auth_has_role('accounts') OR public.auth_is_assigned_to_project(NEW.project_id, v_uid)) THEN
      RAISE EXCEPTION 'Only authorized Davejoe Accounts, Leadership, or project leads may submit progress claims.' USING ERRCODE = '42501';
    END IF;
    NEW.claim_ref := 'CLM-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    NEW.status := 'submitted';
    NEW.submitted_by := v_uid;
    NEW.submitted_by_name := public.auth_resolve_profile_display_name(v_uid);
    NEW.certified_by := NULL;
    NEW.certified_by_name := NULL;
    NEW.certified_at := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF OLD.status <> 'submitted' THEN
    RAISE EXCEPTION 'This progress claim has already been finalized.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status NOT IN ('certified', 'queried') THEN
    RAISE EXCEPTION 'Invalid progress claim status transition.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'certified' THEN
    IF NEW.certified_amount IS NULL
       OR NEW.certified_amount < 0
       OR NEW.certified_amount > OLD.claimed_amount
       OR (COALESCE(NEW.retention_amount, 0) + COALESCE(NEW.deductions_amount, 0)) > NEW.certified_amount
    THEN
      RAISE EXCEPTION 'Check certified value, retention, and deductions.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF public.auth_is_internal_staff(v_uid) THEN
    NEW.certified_by := v_uid;
    NEW.certified_by_name := public.auth_resolve_profile_display_name(v_uid);
  ELSE
    SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
    NEW.certified_by := v_uid;
    NEW.certified_by_name := v_actor.full_name;
  END IF;

  NEW.certified_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_progress_claim() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_progress_claim ON public.project_progress_claims;
CREATE TRIGGER trg_guard_progress_claim
  BEFORE INSERT OR UPDATE ON public.project_progress_claims
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_progress_claim();

-- 6C. Official Message guard
CREATE OR REPLACE FUNCTION public.trg_guard_client_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_staff boolean;
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.auth_validate_portal_evidence_array(NEW.project_id, NEW.attachments) THEN
    RAISE EXCEPTION 'Message attachments must be stored inside this project bucket.' USING ERRCODE = '42501';
  END IF;

  v_is_staff := public.auth_is_internal_staff(v_uid);
  NEW.message_ref := 'MSG-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
  NEW.sender_user_id := v_uid;

  IF v_is_staff THEN
    NEW.sender_name := public.auth_resolve_profile_display_name(v_uid);
    NEW.is_official_staff_message := true;
  ELSE
    SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
    NEW.sender_name := v_actor.full_name;
    NEW.is_official_staff_message := false;
  END IF;

  NEW.created_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_client_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_client_message ON public.client_project_messages;
CREATE TRIGGER trg_guard_client_message
  BEFORE INSERT ON public.client_project_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_client_message();

-- 6D. Virtual Walkthrough request guard
CREATE OR REPLACE FUNCTION public.trg_guard_walkthrough_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_manager boolean;
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_manager := public.auth_is_portal_manager(v_uid) OR public.auth_is_assigned_to_project(NEW.project_id, v_uid);

  IF TG_OP = 'INSERT' THEN
    IF NEW.scheduled_for <= now() THEN
      RAISE EXCEPTION 'Choose a future walkthrough date and time.' USING ERRCODE = '42501';
    END IF;
    NEW.visit_ref := 'VIS-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    NEW.requested_by_user_id := v_uid;
    IF public.auth_is_internal_staff(v_uid) THEN
      NEW.requested_by_name := public.auth_resolve_profile_display_name(v_uid);
    ELSE
      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
      NEW.requested_by_name := v_actor.full_name;
      NEW.status := 'requested';
      NEW.confirmed_by := NULL;
      NEW.confirmed_by_name := NULL;
      NEW.confirmed_at := NULL;
    END IF;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF NOT v_is_manager THEN
    RAISE EXCEPTION 'Only Davejoe project management or assigned supervisors may confirm walkthroughs.' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IN ('confirmed', 'completed') AND OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.confirmed_by := v_uid;
    NEW.confirmed_by_name := public.auth_resolve_profile_display_name(v_uid);
    NEW.confirmed_at := now();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_walkthrough_request() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_walkthrough_request ON public.client_walkthrough_requests;
CREATE TRIGGER trg_guard_walkthrough_request
  BEFORE INSERT OR UPDATE ON public.client_walkthrough_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_walkthrough_request();

-- 6E. Post-handover feedback guard (must be after formal handover acceptance)
CREATE OR REPLACE FUNCTION public.trg_guard_client_feedback()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_handover_signed boolean := false;
  v_actor RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT (
    p.handover_pack_status = 'signed'
    OR EXISTS (
      SELECT 1 FROM public.project_area_completions pac
      WHERE pac.project_id = p.id AND pac.formal_handover_occurred = true
    )
  ) INTO v_handover_signed
  FROM public.projects p
  WHERE p.id = NEW.project_id;

  IF NOT COALESCE(v_handover_signed, false) THEN
    RAISE EXCEPTION 'Voluntary feedback opens after contractual handover acceptance.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_validate_portal_evidence_array(NEW.project_id, NEW.attachments) THEN
    RAISE EXCEPTION 'Feedback attachments must be stored inside this project bucket.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
  NEW.feedback_ref := 'FB-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
  NEW.client_id := COALESCE(v_actor.client_id, NEW.client_id);
  NEW.submitted_by := v_uid;
  NEW.submitted_by_name := v_actor.full_name;
  -- Explicitly preserve false unless user explicitly opted in
  NEW.publish_consent := COALESCE(NEW.publish_consent, false);
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.trg_guard_client_feedback() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_client_feedback ON public.client_post_handover_feedback;
CREATE TRIGGER trg_guard_client_feedback
  BEFORE INSERT ON public.client_post_handover_feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_client_feedback();

-- ------------------------------------------------------------------------------
-- 7. SAFE RPCs FOR PREFERENCES, HANDOVER PACK ACCEPTANCE & GOVERNANCE STATE
-- ------------------------------------------------------------------------------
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
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  v_is_staff := public.auth_is_internal_staff(v_uid) AND public.auth_is_assigned_to_project(p_project_id, v_uid);

  IF NOT v_is_staff AND NOT public.auth_client_has_project_access(p_project_id, NULL, v_uid) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_proj FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_is_staff THEN
    v_can_view_fin := true;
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

  RETURN jsonb_build_object(
    'project_id', v_proj.id,
    'mobilisation_status', v_proj.mobilisation_status,
    'mobilisation_deposit_rate', v_proj.mobilisation_deposit_rate,
    'mobilisation_required_amount', CASE WHEN v_can_view_fin THEN v_proj.mobilisation_required_amount ELSE NULL END,
    'mobilisation_approved_by_name', v_proj.mobilisation_approved_by_name,
    'mobilisation_approved_at', v_proj.mobilisation_approved_at,
    'mobilisation_notes', v_proj.mobilisation_notes,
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
REVOKE ALL ON FUNCTION public.get_client_project_governance_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_client_project_governance_state(uuid) TO authenticated;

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

  UPDATE public.projects
  SET
    handover_pack_status = 'signed',
    handover_pack_signed_by = v_uid,
    handover_pack_signed_by_name = v_actor.full_name,
    handover_pack_signed_at = now(),
    handover_pack_signed_notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE id = p_project_id;

  -- Mark acknowledged completions as formally handed over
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

CREATE OR REPLACE FUNCTION public.update_my_client_contact_preferences(
  p_timezone text,
  p_preferred_channel text,
  p_preferred_notify_time text,
  p_weekly_summary_opt_in boolean,
  p_marketing_opt_in boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_updated_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_preferred_channel NOT IN ('Portal', 'Official WhatsApp', 'Official email', 'Company phone') THEN
    RAISE EXCEPTION 'Select a valid official communication channel.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.client_contacts
  SET
    timezone = NULLIF(trim(COALESCE(p_timezone, '')), ''),
    preferred_channel = p_preferred_channel,
    preferred_notify_time = COALESCE(NULLIF(trim(COALESCE(p_preferred_notify_time, '')), ''), '18:00'),
    weekly_summary_opt_in = COALESCE(p_weekly_summary_opt_in, true),
    marketing_opt_in = COALESCE(p_marketing_opt_in, false),
    updated_at = now()
  WHERE user_id = v_uid
    AND is_active = true
  RETURNING id INTO v_updated_id;

  RETURN jsonb_build_object('updated', v_updated_id IS NOT NULL, 'contact_id', v_updated_id);
END;
$$;
REVOKE ALL ON FUNCTION public.update_my_client_contact_preferences(text, text, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_client_contact_preferences(text, text, text, boolean, boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. GRANTS & ROW LEVEL SECURITY POLICIES
-- ------------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.client_invoices,
  public.client_payment_submissions,
  public.project_progress_claims,
  public.client_project_messages,
  public.client_walkthrough_requests,
  public.project_rfis,
  public.project_site_instructions,
  public.client_post_handover_feedback,
  public.client_referrals
TO authenticated;

ALTER TABLE public.client_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_payment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_progress_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_project_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_walkthrough_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_rfis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_site_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_post_handover_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_referrals ENABLE ROW LEVEL SECURITY;

-- 8A. client_invoices (Strictly masked by can_view_financials & hide_subcontract_pricing)
DROP POLICY IF EXISTS "client_invoices_select" ON public.client_invoices;
CREATE POLICY "client_invoices_select" ON public.client_invoices
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_has_role('accounts')
    OR (
      public.auth_client_has_project_access(project_id, 'view_financials', auth.uid())
      AND (
        is_subcontract_confidential = false
        OR EXISTS (
          SELECT 1 FROM public.client_project_access cpa
          WHERE cpa.project_id = client_invoices.project_id
            AND cpa.user_id = auth.uid()
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cpa.hide_subcontract_pricing = false
        )
      )
    )
  );

DROP POLICY IF EXISTS "client_invoices_write" ON public.client_invoices;
CREATE POLICY "client_invoices_write" ON public.client_invoices
  FOR ALL TO authenticated
  USING (public.auth_is_portal_manager(auth.uid()) OR public.auth_has_role('accounts'))
  WITH CHECK (public.auth_is_portal_manager(auth.uid()) OR public.auth_has_role('accounts'));

-- 8B. client_payment_submissions
DROP POLICY IF EXISTS "client_payments_select" ON public.client_payment_submissions;
CREATE POLICY "client_payments_select" ON public.client_payment_submissions
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_has_role('accounts')
    OR public.auth_client_has_project_access(project_id, 'view_financials', auth.uid())
  );

DROP POLICY IF EXISTS "client_payments_insert" ON public.client_payment_submissions;
CREATE POLICY "client_payments_insert" ON public.client_payment_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_has_role('accounts')
    OR public.auth_client_has_project_access(project_id, 'approve_payments', auth.uid())
  );

DROP POLICY IF EXISTS "client_payments_review_update" ON public.client_payment_submissions;
CREATE POLICY "client_payments_review_update" ON public.client_payment_submissions
  FOR UPDATE TO authenticated
  USING (public.auth_is_leadership(auth.uid()) OR public.auth_has_role('accounts'))
  WITH CHECK (public.auth_is_leadership(auth.uid()) OR public.auth_has_role('accounts'));

-- 8C. project_progress_claims
DROP POLICY IF EXISTS "progress_claims_select" ON public.project_progress_claims;
CREATE POLICY "progress_claims_select" ON public.project_progress_claims
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_has_role('accounts')
    OR (
      public.auth_client_has_project_access(project_id, 'view_financials', auth.uid())
      AND (
        is_subcontract_confidential = false
        OR EXISTS (
          SELECT 1 FROM public.client_project_access cpa
          WHERE cpa.project_id = project_progress_claims.project_id
            AND cpa.user_id = auth.uid()
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cpa.hide_subcontract_pricing = false
        )
      )
    )
  );

DROP POLICY IF EXISTS "progress_claims_insert" ON public.project_progress_claims;
CREATE POLICY "progress_claims_insert" ON public.project_progress_claims
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_has_role('accounts')
    OR public.auth_is_assigned_to_project(project_id, auth.uid())
  );

DROP POLICY IF EXISTS "progress_claims_certify" ON public.project_progress_claims;
CREATE POLICY "progress_claims_certify" ON public.project_progress_claims
  FOR UPDATE TO authenticated
  USING (
    public.auth_is_leadership(auth.uid())
    OR public.auth_has_role('accounts')
    OR EXISTS (
      SELECT 1 FROM public.client_project_access cpa
      JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
      WHERE cpa.project_id = project_progress_claims.project_id
        AND (cpa.user_id = auth.uid() OR cc.user_id = auth.uid())
        AND cpa.is_active = true
        AND cpa.revoked_at IS NULL
        AND cc.is_active = true
        AND (cpa.party_role = 'quantity_surveyor' OR cpa.can_approve_payments = true)
    )
  )
  WITH CHECK (status IN ('certified', 'queried'));

-- 8D. client_project_messages
DROP POLICY IF EXISTS "client_messages_select" ON public.client_project_messages;
CREATE POLICY "client_messages_select" ON public.client_project_messages
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

DROP POLICY IF EXISTS "client_messages_insert" ON public.client_project_messages;
CREATE POLICY "client_messages_insert" ON public.client_project_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

-- 8E. client_walkthrough_requests
DROP POLICY IF EXISTS "walkthroughs_select" ON public.client_walkthrough_requests;
CREATE POLICY "walkthroughs_select" ON public.client_walkthrough_requests
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

DROP POLICY IF EXISTS "walkthroughs_insert" ON public.client_walkthrough_requests;
CREATE POLICY "walkthroughs_insert" ON public.client_walkthrough_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
  );

DROP POLICY IF EXISTS "walkthroughs_update" ON public.client_walkthrough_requests;
CREATE POLICY "walkthroughs_update" ON public.client_walkthrough_requests
  FOR UPDATE TO authenticated
  USING (public.auth_is_portal_manager(auth.uid()) OR public.auth_is_assigned_to_project(project_id, auth.uid()))
  WITH CHECK (public.auth_is_portal_manager(auth.uid()) OR public.auth_is_assigned_to_project(project_id, auth.uid()));

-- 8F. project_rfis
DROP POLICY IF EXISTS "rfis_select" ON public.project_rfis;
CREATE POLICY "rfis_select" ON public.project_rfis
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

DROP POLICY IF EXISTS "rfis_insert" ON public.project_rfis;
CREATE POLICY "rfis_insert" ON public.project_rfis
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
  );

DROP POLICY IF EXISTS "rfis_update" ON public.project_rfis;
CREATE POLICY "rfis_update" ON public.project_rfis
  FOR UPDATE TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
    OR public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
  )
  WITH CHECK (status IN ('answered', 'closed'));

-- 8G. project_site_instructions
DROP POLICY IF EXISTS "site_instructions_select" ON public.project_site_instructions;
CREATE POLICY "site_instructions_select" ON public.project_site_instructions
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

DROP POLICY IF EXISTS "site_instructions_insert" ON public.project_site_instructions;
CREATE POLICY "site_instructions_insert" ON public.project_site_instructions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
    OR public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
    OR public.auth_client_has_project_access(project_id, 'approve_variations', auth.uid())
  );

DROP POLICY IF EXISTS "site_instructions_update" ON public.project_site_instructions;
CREATE POLICY "site_instructions_update" ON public.project_site_instructions
  FOR UPDATE TO authenticated
  USING (public.auth_is_portal_manager(auth.uid()) OR public.auth_is_assigned_to_project(project_id, auth.uid()))
  WITH CHECK (public.auth_is_portal_manager(auth.uid()) OR public.auth_is_assigned_to_project(project_id, auth.uid()));

-- 8H. client_post_handover_feedback & client_referrals
DROP POLICY IF EXISTS "client_feedback_select" ON public.client_post_handover_feedback;
CREATE POLICY "client_feedback_select" ON public.client_post_handover_feedback
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_client_has_project_access(project_id, NULL, auth.uid())
  );

DROP POLICY IF EXISTS "client_feedback_insert" ON public.client_post_handover_feedback;
CREATE POLICY "client_feedback_insert" ON public.client_post_handover_feedback
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
    OR public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
  );

DROP POLICY IF EXISTS "client_referrals_select" ON public.client_referrals;
CREATE POLICY "client_referrals_select" ON public.client_referrals
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_client_has_account_access(client_id, auth.uid())
  );

DROP POLICY IF EXISTS "client_referrals_insert" ON public.client_referrals;
CREATE POLICY "client_referrals_insert" ON public.client_referrals
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_client_has_account_access(client_id, auth.uid())
  );

COMMIT;
