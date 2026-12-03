-- ==============================================================================
-- DAVEJOE INTERIORS — DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261126000002_v3_r1a_minimal_restore.sql
--
-- STEP 1 (REVISION 2) — HARDENED RELEASE 1A MINIMAL LIVE DATABASE RECONCILIATION
--
-- Purpose:
--   Restores ONLY genuinely missing Release 1A objects from
--   20261126000001_v3_r1a_security_guards_and_confidential_storage.sql
--   using strict non-destructive existence guards AND applying all security
--   corrections from review:
--     1. Explicit client-approved column allowlist in get_client_authorized_projects(uuid)
--        (zero p.*, zero to_jsonb(d), fail-closed subcontract masking).
--     2. Universal subject_user_id exclusion across ALL branches (reporter,
--        Leadership, and investigator) in worker_disclosures_select and
--        worker_disclosures_update.
--     3. Case-record-verified confidential evidence authorization in
--        auth_can_read_confidential_evidence(text, uuid) with absolute subject
--        denial first, zero path-embedded uploader trust, and zero blind
--        Leadership access to unlinked storage objects.
--     4. Complete OLD-to-NEW state transition enforcement, full column guards,
--        and active client contact + project authority verification across all
--        client mutation triggers.
--     5. Least-privilege grants (trigger-only & internal helpers revoked from
--        PUBLIC, anon, authenticated; RPCs revoked from PUBLIC, anon).
--
-- Explicitly Excluded / Preserved Untouched:
--   - storage.buckets ('confidential-case-evidence' already exists & is private)
--   - public.client_requests_complaints.independent_reviewer_id (already exists)
--   - public.client_weekly_summaries.contains_subcontract_financials (already exists)
--   - public.get_corporate_portfolio_summary(uuid) (already exists; audit separately)
--   - public.trg_guard_complaint_conflict_of_interest() (already exists; audit separately)
--   - Policies requests_complaints_select, requests_complaints_update,
--     weekly_summaries_select (already exist; audit separately)
--   - public.workforce_conduct_records (pre-existing HR table; completely untouched)
--
-- Safety Guarantees:
--   - ZERO DROP statements (no DROP TABLE, DROP FUNCTION, DROP TRIGGER, DROP POLICY).
--   - ZERO CREATE OR REPLACE statements (existing live functions are never overwritten).
--   - NOT executed against Supabase; pending human review and approval.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. CONFIRMED MISSING: SERVER-DERIVED IDENTITY HELPERS (HARDENED)
--    Source: 20261126000001 lines 37–137
--    Security hardening:
--      - Reject caller-supplied p_user_id override when auth.uid() is present.
--      - Enforce auth_is_active(), client_contacts.is_active = true, and
--        clients.portal_enabled = true.
--      - REVOKE EXECUTE from PUBLIC, anon, authenticated (trigger-only helpers).
-- ------------------------------------------------------------------------------
DO $restore$
BEGIN
  IF to_regprocedure('public.auth_resolve_client_actor_identity(uuid,uuid)') IS NULL THEN
    CREATE FUNCTION public.auth_resolve_client_actor_identity(
      p_project_id uuid,
      p_user_id uuid DEFAULT auth.uid()
    )
    RETURNS TABLE (
      contact_id uuid,
      full_name text,
      client_id uuid
    )
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    STABLE
    AS $$
    DECLARE
      v_auth_uid uuid := auth.uid();
      v_uid uuid;
      v_contact_id uuid;
      v_full_name text;
      v_client_id uuid;
    BEGIN
      IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
        RAISE EXCEPTION 'Unauthorized actor identity override.' USING ERRCODE = '42501';
      END IF;

      v_uid := COALESCE(v_auth_uid, p_user_id);

      IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
        RETURN;
      END IF;

      -- Prefer active project-scoped client contact binding with portal enabled
      IF p_project_id IS NOT NULL THEN
        SELECT
          cc.id,
          NULLIF(trim(cc.full_name), ''),
          cpa.client_id
        INTO v_contact_id, v_full_name, v_client_id
        FROM public.client_project_access cpa
        JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
        JOIN public.clients c ON c.id = cpa.client_id
        WHERE cpa.project_id = p_project_id
          AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
          AND cpa.is_active = true
          AND cpa.revoked_at IS NULL
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true
        ORDER BY cpa.granted_at DESC
        LIMIT 1;
      END IF;

      -- Fallback to active client_contacts row (e.g. delegated signatory)
      IF v_contact_id IS NULL THEN
        SELECT
          cc.id,
          NULLIF(trim(cc.full_name), ''),
          cc.client_id
        INTO v_contact_id, v_full_name, v_client_id
        FROM public.client_contacts cc
        JOIN public.clients c ON c.id = cc.client_id
        WHERE cc.user_id = v_uid
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true
        ORDER BY cc.is_primary_contact DESC, cc.created_at ASC
        LIMIT 1;
      END IF;

      -- Fallback display name from public.profiles
      IF v_full_name IS NULL THEN
        SELECT COALESCE(
          NULLIF(trim(p.display_name), ''),
          NULLIF(trim(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''),
          'Authorized Client Contact'
        )
        INTO v_full_name
        FROM public.profiles p
        WHERE p.id = v_uid;
      END IF;

      RETURN QUERY SELECT v_contact_id, COALESCE(v_full_name, 'Authorized Client Contact'), v_client_id;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.auth_resolve_client_actor_identity(uuid, uuid) FROM PUBLIC, anon, authenticated;
  END IF;
END $restore$;

DO $restore$
BEGIN
  IF to_regprocedure('public.auth_resolve_profile_display_name(uuid)') IS NULL THEN
    CREATE FUNCTION public.auth_resolve_profile_display_name(
      p_user_id uuid DEFAULT auth.uid()
    )
    RETURNS text
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    STABLE
    AS $$
    DECLARE
      v_auth_uid uuid := auth.uid();
      v_uid uuid;
      v_name text;
    BEGIN
      IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
        RAISE EXCEPTION 'Unauthorized actor identity override.' USING ERRCODE = '42501';
      END IF;

      v_uid := COALESCE(v_auth_uid, p_user_id);

      IF v_uid IS NULL THEN
        RETURN 'Authenticated User';
      END IF;

      SELECT COALESCE(
        NULLIF(trim(p.display_name), ''),
        NULLIF(trim(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''),
        'Authenticated User'
      )
      INTO v_name
      FROM public.profiles p
      WHERE p.id = v_uid
      LIMIT 1;

      RETURN COALESCE(v_name, 'Authenticated User');
    END;
    $$;

    REVOKE ALL ON FUNCTION public.auth_resolve_profile_display_name(uuid) FROM PUBLIC, anon, authenticated;
  END IF;
END $restore$;

-- ------------------------------------------------------------------------------
-- 2. UNVERIFIED (RESTORE ONLY IF MISSING): REVIEWER INDEX & CLIENT COLUMN GUARDS
--    Source: 20261126000001 lines 145–147, 228–287, 395–948
--    Security hardening:
--      - Enforce auth_is_active(v_uid) AND explicit project authority checks
--        (active contact + portal_enabled + project_access) in every guard.
--      - Enforce explicit OLD-to-NEW state transitions on all guarded tables.
--      - Validate project-scoped & uploader-scoped confidential vault paths and
--        reject non-array JSONB / leading slashes / path traversal.
--      - Reject non-staff inserts lacking verified active client_id binding.
--      - REVOKE ALL on all trigger functions from PUBLIC, anon, authenticated.
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_client_req_cmp_reviewer
  ON public.client_requests_complaints (independent_reviewer_id)
  WHERE independent_reviewer_id IS NOT NULL;

-- 2A. client_requests_complaints BEFORE INSERT identity & vault guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_complaint_insert_identity()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_complaint_insert_identity()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
      v_item jsonb;
      v_path text;
      v_parts text[];
    BEGIN
      IF v_uid IS NULL THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid) THEN
        RAISE EXCEPTION 'Inactive accounts cannot submit requests or complaints.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce JSON array structure and confidential vault path ownership on confidential complaints
      IF NEW.record_kind = 'complaint' AND COALESCE(NEW.is_confidential_management, false) = true THEN
        IF jsonb_typeof(COALESCE(NEW.attachments, '[]'::jsonb)) <> 'array' THEN
          RAISE EXCEPTION 'Confidential complaint attachments must be a JSON array.'
            USING ERRCODE = '42501';
        END IF;

        FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.attachments, '[]'::jsonb))
        LOOP
          v_path := COALESCE(v_item->>'storage_path', '');
          v_parts := string_to_array(v_path, '/');
          IF COALESCE(v_item->>'bucket_id', '') <> 'confidential-case-evidence'
             OR trim(v_path) = ''
             OR left(v_path, 1) = '/'
             OR position('..' in v_path) > 0
             OR COALESCE(array_length(v_parts, 1), 0) < 4
             OR v_parts[1] IS DISTINCT FROM NEW.project_id::text
             OR v_parts[2] IS DISTINCT FROM v_uid::text
          THEN
            RAISE EXCEPTION 'Confidential complaint attachments must be stored in your project-scoped, uploader-scoped confidential-case-evidence vault path.'
              USING ERRCODE = '42501';
          END IF;
        END LOOP;
      END IF;

      -- Non-staff (client/partner) inserts: verify project authority, derive identity from auth.uid(), lock triage fields
      IF NOT public.auth_is_internal_staff(v_uid) THEN
        IF NOT public.auth_client_has_project_access(NEW.project_id, 'submit_requests_complaints', v_uid) THEN
          RAISE EXCEPTION 'Active authorized client project access is required to submit requests or complaints.'
            USING ERRCODE = '42501';
        END IF;

        SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
        IF v_actor.client_id IS NULL THEN
          RAISE EXCEPTION 'Active client account binding is required to submit requests or complaints.'
            USING ERRCODE = '42501';
        END IF;

        NEW.submitted_by_user_id := v_uid;
        NEW.submitted_by_contact_id := v_actor.contact_id;
        NEW.submitted_by_name := v_actor.full_name;
        NEW.client_id := v_actor.client_id;

        NEW.is_confidential_management := (NEW.record_kind = 'complaint' AND COALESCE(NEW.is_confidential_management, false));
        NEW.status := 'open';
        NEW.assigned_to_user_id := NULL;
        NEW.assigned_to_name := NULL;
        NEW.independent_reviewer_id := NULL;
        NEW.internal_notes := NULL;
        NEW.resolution_summary := NULL;
        NEW.resolved_by := NULL;
        NEW.resolved_by_name := NULL;
        NEW.resolved_at := NULL;
        NEW.created_at := now();
        NEW.updated_at := now();
      END IF;

      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_complaint_insert_identity() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_complaint_insert_identity'
      AND tgrelid = 'public.client_requests_complaints'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_complaint_insert_identity
      BEFORE INSERT ON public.client_requests_complaints
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_complaint_insert_identity();
  END IF;
END $restore$;

-- 2B. project_specifications BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_spec_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_spec_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(OLD.project_id, 'approve_specifications', v_uid)
      THEN
        RAISE EXCEPTION 'Active specification-approval authority is required to decide specifications.'
          USING ERRCODE = '42501';
      END IF;

      -- Reject any attempt by a client/partner to modify non-decision columns
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.spec_code IS DISTINCT FROM OLD.spec_code
         OR NEW.version_number IS DISTINCT FROM OLD.version_number
         OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
         OR NEW.area_label IS DISTINCT FROM OLD.area_label
         OR NEW.floor_zone IS DISTINCT FROM OLD.floor_zone
         OR NEW.work_category IS DISTINCT FROM OLD.work_category
         OR NEW.material_product IS DISTINCT FROM OLD.material_product
         OR NEW.manufacturer IS DISTINCT FROM OLD.manufacturer
         OR NEW.colour_name IS DISTINCT FROM OLD.colour_name
         OR NEW.colour_code IS DISTINCT FROM OLD.colour_code
         OR NEW.preview_hex IS DISTINCT FROM OLD.preview_hex
         OR NEW.finish_type IS DISTINCT FROM OLD.finish_type
         OR NEW.surface_preparation IS DISTINCT FROM OLD.surface_preparation
         OR NEW.number_of_coats IS DISTINCT FROM OLD.number_of_coats
         OR NEW.quantity IS DISTINCT FROM OLD.quantity
         OR NEW.unit_of_measure IS DISTINCT FROM OLD.unit_of_measure
         OR NEW.approved_sample_ref IS DISTINCT FROM OLD.approved_sample_ref
         OR NEW.exclusions IS DISTINCT FROM OLD.exclusions
         OR NEW.technical_notes IS DISTINCT FROM OLD.technical_notes
         OR NEW.attachments IS DISTINCT FROM OLD.attachments
         OR NEW.prepared_by IS DISTINCT FROM OLD.prepared_by
         OR NEW.prepared_by_name IS DISTINCT FROM OLD.prepared_by_name
         OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients may only record specification approval status and comments.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce explicit OLD -> NEW state transition
      IF OLD.status NOT IN ('submitted', 'awaiting_approval')
         OR NEW.status NOT IN ('approved', 'rejected', 'awaiting_approval')
      THEN
        RAISE EXCEPTION 'Invalid specification status transition for client actor.'
          USING ERRCODE = '42501';
      END IF;

      -- Server-derive approval actor identity from auth.uid() only on terminal decision
      IF NEW.status IN ('approved', 'rejected') THEN
        SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
        NEW.approved_by_user_id := v_uid;
        NEW.approved_by_contact_id := v_actor.contact_id;
        NEW.approved_by_name := v_actor.full_name;
        NEW.approved_at := now();
      ELSE
        NEW.approved_by_user_id := OLD.approved_by_user_id;
        NEW.approved_by_contact_id := OLD.approved_by_contact_id;
        NEW.approved_by_name := OLD.approved_by_name;
        NEW.approved_at := OLD.approved_at;
      END IF;

      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_spec_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_spec_update'
      AND tgrelid = 'public.project_specifications'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_spec_update
      BEFORE UPDATE ON public.project_specifications
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_spec_update();
  END IF;
END $restore$;

-- 2C. client_quotations_contracts BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_quotation_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_quotation_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
      v_is_decision_change boolean;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT (
           public.auth_client_has_project_access(OLD.project_id, 'approve_quotations', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'view_commercial', v_uid)
         )
      THEN
        RAISE EXCEPTION 'Active commercial portal authority is required to act on quotations or contracts.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce subcontract confidentiality boundary inside trigger as well
      IF OLD.is_subcontract_confidential = true
         AND NOT EXISTS (
           SELECT 1
           FROM public.client_project_access cpa
           JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
           JOIN public.clients c ON c.id = cpa.client_id
           WHERE cpa.project_id = OLD.project_id
             AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
             AND cpa.is_active = true
             AND cpa.revoked_at IS NULL
             AND cc.is_active = true
             AND COALESCE(c.portal_enabled, true) = true
             AND cpa.hide_subcontract_pricing = false
         )
      THEN
        RAISE EXCEPTION 'Unauthorized access to confidential subcontract commercial document.'
          USING ERRCODE = '42501';
      END IF;

      -- Block any tampering with commercial values, scope, currency, or document metadata
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.client_id IS DISTINCT FROM OLD.client_id
         OR NEW.document_type IS DISTINCT FROM OLD.document_type
         OR NEW.reference_no IS DISTINCT FROM OLD.reference_no
         OR NEW.version_number IS DISTINCT FROM OLD.version_number
         OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.scope_summary IS DISTINCT FROM OLD.scope_summary
         OR NEW.specifications_summary IS DISTINCT FROM OLD.specifications_summary
         OR NEW.exclusions IS DISTINCT FROM OLD.exclusions
         OR NEW.terms_and_conditions IS DISTINCT FROM OLD.terms_and_conditions
         OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms
         OR NEW.currency IS DISTINCT FROM OLD.currency
         OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
         OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
         OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
         OR NEW.is_subcontract_confidential IS DISTINCT FROM OLD.is_subcontract_confidential
         OR NEW.is_b2b_client_issued IS DISTINCT FROM OLD.is_b2b_client_issued
         OR NEW.document_storage_path IS DISTINCT FROM OLD.document_storage_path
         OR NEW.document_file_name IS DISTINCT FROM OLD.document_file_name
         OR NEW.prepared_by IS DISTINCT FROM OLD.prepared_by
         OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
         OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients cannot modify quotation amounts, scope, or commercial metadata.'
          USING ERRCODE = '42501';
      END IF;

      -- Clients may only act on open commercial documents (never draft, accepted, declined, or superseded)
      IF OLD.status NOT IN ('issued', 'clarification_requested', 'revision_requested') THEN
        RAISE EXCEPTION 'Invalid quotation state: Only issued or open-review documents may be acted upon by clients.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);

      -- Server-derive view tracking without allowing acceptance bypass or clearing prior view timestamp
      IF NEW.viewed_at IS DISTINCT FROM OLD.viewed_at OR NEW.viewed_by IS DISTINCT FROM OLD.viewed_by THEN
        NEW.viewed_by := COALESCE(OLD.viewed_by, v_uid);
        NEW.viewed_at := COALESCE(OLD.viewed_at, now());
      END IF;

      v_is_decision_change := (
        NEW.status IS DISTINCT FROM OLD.status
        OR NEW.decision_comments IS DISTINCT FROM OLD.decision_comments
        OR NEW.acceptance_evidence IS DISTINCT FROM OLD.acceptance_evidence
      );

      IF v_is_decision_change THEN
        -- Enforce explicit OLD -> NEW transitions (never revert back to 'issued' or set 'draft'/'superseded')
        IF NEW.status NOT IN ('clarification_requested', 'revision_requested', 'accepted', 'declined') THEN
          RAISE EXCEPTION 'Invalid quotation status transition for client actor.'
            USING ERRCODE = '42501';
        END IF;

        IF NEW.status IN ('accepted', 'declined')
           AND NOT public.auth_client_has_project_access(OLD.project_id, 'approve_quotations', v_uid)
        THEN
          RAISE EXCEPTION 'Quotation approval authority is required to accept or decline commercial documents.'
            USING ERRCODE = '42501';
        END IF;

        NEW.decided_by_user_id := v_uid;
        NEW.decided_by_contact_id := v_actor.contact_id;
        NEW.decided_by_name := v_actor.full_name;
        NEW.decided_at := now();
        NEW.acceptance_evidence := COALESCE(NEW.acceptance_evidence, '{}'::jsonb) || jsonb_build_object(
          'server_verified_user_id', v_uid,
          'server_verified_contact_id', v_actor.contact_id,
          'server_verified_name', v_actor.full_name,
          'server_verified_at', now()
        );
      ELSE
        -- Pure view-only update: keep prior decision metadata, comments, and acceptance evidence untouched
        NEW.decided_by_user_id := OLD.decided_by_user_id;
        NEW.decided_by_contact_id := OLD.decided_by_contact_id;
        NEW.decided_by_name := OLD.decided_by_name;
        NEW.decided_at := OLD.decided_at;
        NEW.decision_comments := OLD.decision_comments;
        NEW.acceptance_evidence := OLD.acceptance_evidence;
      END IF;

      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_quotation_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_quotation_update'
      AND tgrelid = 'public.client_quotations_contracts'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_quotation_update
      BEFORE UPDATE ON public.client_quotations_contracts
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_quotation_update();
  END IF;
END $restore$;

-- 2D. client_quotations_contracts BEFORE INSERT B2B PO/Contract guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_b2b_quote_insert()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_b2b_quote_insert()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(NEW.project_id, 'approve_quotations', v_uid)
      THEN
        RAISE EXCEPTION 'Active quotation-approval authority is required to issue client purchase orders or contracts.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.document_type NOT IN ('contract', 'client_purchase_order') THEN
        RAISE EXCEPTION 'Clients may only issue contract or client_purchase_order documents.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
      IF v_actor.client_id IS NULL THEN
        RAISE EXCEPTION 'Active client account binding is required to issue purchase orders or contracts.'
          USING ERRCODE = '42501';
      END IF;

      NEW.client_id := v_actor.client_id;
      NEW.parent_id := NULL;
      NEW.version_number := 1;
      NEW.is_subcontract_confidential := false;
      NEW.is_b2b_client_issued := true;
      NEW.prepared_by := v_uid;
      NEW.status := 'issued';
      NEW.issued_at := now();
      NEW.viewed_at := NULL;
      NEW.viewed_by := NULL;
      NEW.decided_by_user_id := NULL;
      NEW.decided_by_contact_id := NULL;
      NEW.decided_by_name := NULL;
      NEW.decided_at := NULL;
      NEW.decision_comments := NULL;
      NEW.acceptance_evidence := '{}'::jsonb;
      NEW.created_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_b2b_quote_insert() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_b2b_quote_insert'
      AND tgrelid = 'public.client_quotations_contracts'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_b2b_quote_insert
      BEFORE INSERT ON public.client_quotations_contracts
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_b2b_quote_insert();
  END IF;
END $restore$;

-- 2E. prework_surface_inspections BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_prework_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_prework_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT (
           public.auth_client_has_project_access(OLD.project_id, 'acknowledge_completions', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'approve_specifications', v_uid)
         )
      THEN
        RAISE EXCEPTION 'Active project decision authority is required to record pre-work surface decisions.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.technical_inspection_id IS DISTINCT FROM OLD.technical_inspection_id
         OR NEW.inspection_ref IS DISTINCT FROM OLD.inspection_ref
         OR NEW.area_label IS DISTINCT FROM OLD.area_label
         OR NEW.inspection_date IS DISTINCT FROM OLD.inspection_date
         OR NEW.inspector_id IS DISTINCT FROM OLD.inspector_id
         OR NEW.inspector_name IS DISTINCT FROM OLD.inspector_name
         OR NEW.substrate_type IS DISTINCT FROM OLD.substrate_type
         OR NEW.substrate_condition IS DISTINCT FROM OLD.substrate_condition
         OR NEW.screeding_plastering_quality IS DISTINCT FROM OLD.screeding_plastering_quality
         OR NEW.has_cracks IS DISTINCT FROM OLD.has_cracks
         OR NEW.has_dampness IS DISTINCT FROM OLD.has_dampness
         OR NEW.has_unevenness IS DISTINCT FROM OLD.has_unevenness
         OR NEW.has_damage IS DISTINCT FROM OLD.has_damage
         OR NEW.defect_details IS DISTINCT FROM OLD.defect_details
         OR NEW.other_contractor_observation IS DISTINCT FROM OLD.other_contractor_observation
         OR NEW.recommended_correction IS DISTINCT FROM OLD.recommended_correction
         OR NEW.scope_responsibility IS DISTINCT FROM OLD.scope_responsibility
         OR NEW.estimated_cost_impact IS DISTINCT FROM OLD.estimated_cost_impact
         OR NEW.estimated_time_impact_days IS DISTINCT FROM OLD.estimated_time_impact_days
         OR NEW.evidence_media IS DISTINCT FROM OLD.evidence_media
         OR NEW.clearance_to_proceed IS DISTINCT FROM OLD.clearance_to_proceed
         OR NEW.clearance_notes IS DISTINCT FROM OLD.clearance_notes
         OR NEW.client_visible IS DISTINCT FROM OLD.client_visible
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients may only record their pre-work surface decision and notes.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce explicit OLD -> NEW visibility and decision transition
      IF OLD.client_visible IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Pre-work inspection is not released for client decision.'
          USING ERRCODE = '42501';
      END IF;

      IF OLD.client_decision <> 'pending'
         OR NEW.client_decision NOT IN (
           'proceed_after_correction',
           'proceed_with_noted_limitations',
           'hold_work',
           'variation_requested'
         )
      THEN
        RAISE EXCEPTION 'Invalid pre-work decision transition: Only pending inspections may transition to a recorded client decision.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
      NEW.client_decided_by := v_uid;
      NEW.client_decided_by_name := v_actor.full_name;
      NEW.client_decided_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_prework_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_prework_update'
      AND tgrelid = 'public.prework_surface_inspections'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_prework_update
      BEFORE UPDATE ON public.prework_surface_inspections
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_prework_update();
  END IF;
END $restore$;

-- 2F. project_progress_updates BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_progress_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_progress_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(OLD.project_id, 'acknowledge_completions', v_uid)
      THEN
        RAISE EXCEPTION 'Active completion-acknowledgement authority is required to acknowledge progress milestones.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.stage_name IS DISTINCT FROM OLD.stage_name
         OR NEW.activity_type IS DISTINCT FROM OLD.activity_type
         OR NEW.planned_date IS DISTINCT FROM OLD.planned_date
         OR NEW.actual_date IS DISTINCT FROM OLD.actual_date
         OR NEW.progress_percent IS DISTINCT FROM OLD.progress_percent
         OR NEW.summary IS DISTINCT FROM OLD.summary
         OR NEW.delay_reason IS DISTINCT FROM OLD.delay_reason
         OR NEW.technical_concern IS DISTINCT FROM OLD.technical_concern
         OR NEW.media_items IS DISTINCT FROM OLD.media_items
         OR NEW.reported_by IS DISTINCT FROM OLD.reported_by
         OR NEW.reported_by_name IS DISTINCT FROM OLD.reported_by_name
         OR NEW.reported_at IS DISTINCT FROM OLD.reported_at
         OR NEW.inspected_by IS DISTINCT FROM OLD.inspected_by
         OR NEW.inspected_by_name IS DISTINCT FROM OLD.inspected_by_name
         OR NEW.inspected_at IS DISTINCT FROM OLD.inspected_at
         OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
         OR NEW.verified_by_name IS DISTINCT FROM OLD.verified_by_name
         OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.handed_over_at IS DISTINCT FROM OLD.handed_over_at
         OR NEW.client_visible IS DISTINCT FROM OLD.client_visible
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients may only acknowledge verified progress milestones.'
          USING ERRCODE = '42501';
      END IF;

      IF OLD.client_visible IS DISTINCT FROM true
         OR OLD.verification_stage <> 'verified_completed'
         OR NEW.verification_stage <> 'acknowledged_by_client'
      THEN
        RAISE EXCEPTION 'Progress updates can only transition from client-visible verified_completed to acknowledged_by_client by clients.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
      NEW.acknowledged_by := v_uid;
      NEW.acknowledged_by_name := v_actor.full_name;
      NEW.acknowledged_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_progress_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_progress_update'
      AND tgrelid = 'public.project_progress_updates'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_progress_update
      BEFORE UPDATE ON public.project_progress_updates
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_progress_update();
  END IF;
END $restore$;

-- 2G. project_area_completions BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_area_completion_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_area_completion_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(OLD.project_id, 'acknowledge_completions', v_uid)
      THEN
        RAISE EXCEPTION 'Active completion-acknowledgement authority is required to acknowledge area completions.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.specification_id IS DISTINCT FROM OLD.specification_id
         OR NEW.specification_version IS DISTINCT FROM OLD.specification_version
         OR NEW.technical_inspection_id IS DISTINCT FROM OLD.technical_inspection_id
         OR NEW.completion_ref IS DISTINCT FROM OLD.completion_ref
         OR NEW.area_location IS DISTINCT FROM OLD.area_location
         OR NEW.work_performed IS DISTINCT FROM OLD.work_performed
         OR NEW.quantity_completed IS DISTINCT FROM OLD.quantity_completed
         OR NEW.unit_of_measure IS DISTINCT FROM OLD.unit_of_measure
         OR NEW.completion_date IS DISTINCT FROM OLD.completion_date
         OR NEW.site_supervisor_id IS DISTINCT FROM OLD.site_supervisor_id
         OR NEW.site_supervisor_name IS DISTINCT FROM OLD.site_supervisor_name
         OR NEW.assigned_team_summary IS DISTINCT FROM OLD.assigned_team_summary
         OR NEW.completion_photos IS DISTINCT FROM OLD.completion_photos
         OR NEW.completion_videos IS DISTINCT FROM OLD.completion_videos
         OR NEW.qc_inspector_id IS DISTINCT FROM OLD.qc_inspector_id
         OR NEW.qc_inspector_name IS DISTINCT FROM OLD.qc_inspector_name
         OR NEW.qc_outcome IS DISTINCT FROM OLD.qc_outcome
         OR NEW.qc_snag_status IS DISTINCT FROM OLD.qc_snag_status
         OR NEW.qc_notes IS DISTINCT FROM OLD.qc_notes
         OR NEW.qc_verified_at IS DISTINCT FROM OLD.qc_verified_at
         OR NEW.linked_snag_task_id IS DISTINCT FROM OLD.linked_snag_task_id
         OR NEW.area_released IS DISTINCT FROM OLD.area_released
         OR NEW.release_label IS DISTINCT FROM OLD.release_label
         OR NEW.condition_at_release IS DISTINCT FROM OLD.condition_at_release
         OR NEW.outstanding_snags_at_release IS DISTINCT FROM OLD.outstanding_snags_at_release
         OR NEW.released_at IS DISTINCT FROM OLD.released_at
         OR NEW.released_by IS DISTINCT FROM OLD.released_by
         OR NEW.released_by_name IS DISTINCT FROM OLD.released_by_name
         OR NEW.receiving_representative IS DISTINCT FROM OLD.receiving_representative
         OR NEW.protection_measures IS DISTINCT FROM OLD.protection_measures
         OR NEW.coordination_notes IS DISTINCT FROM OLD.coordination_notes
         OR NEW.formal_handover_occurred IS DISTINCT FROM OLD.formal_handover_occurred
         OR NEW.formal_handover_at IS DISTINCT FROM OLD.formal_handover_at
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients may only acknowledge or reject verified area completions.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce explicit OLD -> NEW state transition
      IF OLD.workflow_status NOT IN ('submitted_for_acknowledgement', 'qc_verified')
         OR NEW.workflow_status NOT IN ('client_acknowledged', 'client_rejected')
      THEN
        RAISE EXCEPTION 'Invalid area completion workflow transition for client actor.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
      NEW.client_acknowledgement_status := CASE
        WHEN NEW.workflow_status = 'client_acknowledged' THEN 'acknowledged'
        ELSE 'rejected'
      END;
      NEW.client_acknowledged_by := v_uid;
      NEW.client_acknowledged_by_name := v_actor.full_name;
      NEW.client_acknowledged_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_area_completion_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_area_completion_update'
      AND tgrelid = 'public.project_area_completions'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_area_completion_update
      BEFORE UPDATE ON public.project_area_completions
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_area_completion_update();
  END IF;
END $restore$;

-- 2H. subsequent_damage_incidents BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_damage_response_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_damage_response_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(OLD.project_id, NULL, v_uid)
      THEN
        RAISE EXCEPTION 'Active authorized client project access is required to respond to damage incidents.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.incident_ref IS DISTINCT FROM OLD.incident_ref
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.area_completion_id IS DISTINCT FROM OLD.area_completion_id
         OR NEW.discovered_date IS DISTINCT FROM OLD.discovered_date
         OR NEW.area_location IS DISTINCT FROM OLD.area_location
         OR NEW.description IS DISTINCT FROM OLD.description
         OR NEW.known_or_suspected_cause IS DISTINCT FROM OLD.known_or_suspected_cause
         OR NEW.relevant_contractors_activities IS DISTINCT FROM OLD.relevant_contractors_activities
         OR NEW.damage_media IS DISTINCT FROM OLD.damage_media
         OR NEW.reported_by IS DISTINCT FROM OLD.reported_by
         OR NEW.reported_by_name IS DISTINCT FROM OLD.reported_by_name
         OR NEW.technical_assessment IS DISTINCT FROM OLD.technical_assessment
         OR NEW.assessed_by IS DISTINCT FROM OLD.assessed_by
         OR NEW.assessed_by_name IS DISTINCT FROM OLD.assessed_by_name
         OR NEW.assessed_at IS DISTINCT FROM OLD.assessed_at
         OR NEW.proposed_correction IS DISTINCT FROM OLD.proposed_correction
         OR NEW.rework_classification IS DISTINCT FROM OLD.rework_classification
         OR NEW.liability_status IS DISTINCT FROM OLD.liability_status
         OR NEW.is_chargeable IS DISTINCT FROM OLD.is_chargeable
         OR NEW.estimated_cost_impact IS DISTINCT FROM OLD.estimated_cost_impact
         OR NEW.estimated_time_impact_days IS DISTINCT FROM OLD.estimated_time_impact_days
         OR NEW.notified_party IS DISTINCT FROM OLD.notified_party
         OR NEW.notified_at IS DISTINCT FROM OLD.notified_at
         OR NEW.linked_variation_id IS DISTINCT FROM OLD.linked_variation_id
         OR NEW.resolution_status IS DISTINCT FROM OLD.resolution_status
         OR NEW.resolution_notes IS DISTINCT FROM OLD.resolution_notes
         OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
         OR NEW.client_visible IS DISTINCT FROM OLD.client_visible
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients may only record their external response on damage incidents.'
          USING ERRCODE = '42501';
      END IF;

      IF OLD.client_visible IS DISTINCT FROM true
         OR OLD.resolution_status IN ('resolved', 'closed')
      THEN
        RAISE EXCEPTION 'External responses may only be recorded on open, client-visible damage incidents.'
          USING ERRCODE = '42501';
      END IF;

      IF NULLIF(trim(COALESCE(NEW.external_response, '')), '') IS NULL THEN
        RAISE EXCEPTION 'External response text cannot be empty.'
          USING ERRCODE = '22023';
      END IF;

      NEW.external_responded_by := v_uid;
      NEW.external_responded_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_damage_response_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_damage_response_update'
      AND tgrelid = 'public.subsequent_damage_incidents'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_damage_response_update
      BEFORE UPDATE ON public.subsequent_damage_incidents
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_damage_response_update();
  END IF;
END $restore$;

-- 2I. project_variations BEFORE UPDATE column & transition guard
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_guard_client_variation_update()') IS NULL THEN
    CREATE FUNCTION public.trg_guard_client_variation_update()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_actor record;
    BEGIN
      IF v_uid IS NULL OR public.auth_is_internal_staff(v_uid) THEN
        RETURN NEW;
      END IF;

      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_has_project_access(OLD.project_id, 'approve_variations', v_uid)
      THEN
        RAISE EXCEPTION 'Active variation-approval authority is required to decide project variations.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce subcontract confidentiality boundary on variation decisions
      IF OLD.is_subcontract_confidential = true
         AND NOT EXISTS (
           SELECT 1
           FROM public.client_project_access cpa
           JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
           JOIN public.clients c ON c.id = cpa.client_id
           WHERE cpa.project_id = OLD.project_id
             AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
             AND cpa.is_active = true
             AND cpa.revoked_at IS NULL
             AND cc.is_active = true
             AND COALESCE(c.portal_enabled, true) = true
             AND cpa.hide_subcontract_pricing = false
         )
      THEN
        RAISE EXCEPTION 'Unauthorized access to confidential subcontract variation.'
          USING ERRCODE = '42501';
      END IF;

      -- Block any client attempt to alter estimated_cost, is_chargeable, scope, or internal approvals
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.variation_ref IS DISTINCT FROM OLD.variation_ref
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.source_damage_incident_id IS DISTINCT FROM OLD.source_damage_incident_id
         OR NEW.source_request_id IS DISTINCT FROM OLD.source_request_id
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.rework_classification IS DISTINCT FROM OLD.rework_classification
         OR NEW.original_spec_summary IS DISTINCT FROM OLD.original_spec_summary
         OR NEW.revised_spec_summary IS DISTINCT FROM OLD.revised_spec_summary
         OR NEW.scope_and_quantity_notes IS DISTINCT FROM OLD.scope_and_quantity_notes
         OR NEW.is_chargeable IS DISTINCT FROM OLD.is_chargeable
         OR NEW.estimated_cost IS DISTINCT FROM OLD.estimated_cost
         OR NEW.currency IS DISTINCT FROM OLD.currency
         OR NEW.time_impact_days IS DISTINCT FROM OLD.time_impact_days
         OR NEW.contract_variation_type IS DISTINCT FROM OLD.contract_variation_type
         OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
         OR NEW.requested_by_name IS DISTINCT FROM OLD.requested_by_name
         OR NEW.technical_assessor_id IS DISTINCT FROM OLD.technical_assessor_id
         OR NEW.technical_assessment_notes IS DISTINCT FROM OLD.technical_assessment_notes
         OR NEW.internal_approved_by IS DISTINCT FROM OLD.internal_approved_by
         OR NEW.internal_approved_by_name IS DISTINCT FROM OLD.internal_approved_by_name
         OR NEW.internal_approved_at IS DISTINCT FROM OLD.internal_approved_at
         OR NEW.revised_instruction_notes IS DISTINCT FROM OLD.revised_instruction_notes
         OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
         OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
         OR NEW.reconciled_amount IS DISTINCT FROM OLD.reconciled_amount
         OR NEW.reconciled_at IS DISTINCT FROM OLD.reconciled_at
         OR NEW.is_subcontract_confidential IS DISTINCT FROM OLD.is_subcontract_confidential
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized column modification: Clients cannot modify variation cost, chargeability, or scope fields.'
          USING ERRCODE = '42501';
      END IF;

      -- Enforce explicit OLD -> NEW state transition
      IF OLD.workflow_stage <> 'awaiting_client_approval'
         OR NEW.workflow_stage NOT IN ('client_approved', 'client_rejected', 'disputed')
      THEN
        RAISE EXCEPTION 'Invalid variation workflow transition: Only variations awaiting_client_approval may be decided by clients.'
          USING ERRCODE = '42501';
      END IF;

      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(OLD.project_id, v_uid);
      NEW.client_decided_by := v_uid;
      NEW.client_decided_by_name := v_actor.full_name;
      NEW.client_decided_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_variation_update() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_guard_client_variation_update'
      AND tgrelid = 'public.project_variations'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_guard_client_variation_update
      BEFORE UPDATE ON public.project_variations
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_guard_client_variation_update();
  END IF;
END $restore$;

-- ------------------------------------------------------------------------------
-- 3. CONFIRMED MISSING: SUBCONTRACT PRICING PROTECTION RPCS (HARDENED)
--    Source: 20261126000001 lines 985–1175
--    Security hardening:
--      - Enforce client_contacts.is_active = true AND clients.portal_enabled = true.
--      - Fail-closed subcontract masking via bool_or(COALESCE(hide_subcontract_pricing, true)).
--      - Explicit client-approved column allowlist in get_client_authorized_projects(uuid)
--        (ZERO p.*, ZERO to_jsonb(d); future internal columns are never exposed).
--      - Explicit REVOKE ALL FROM PUBLIC, anon.
-- ------------------------------------------------------------------------------
DO $restore$
BEGIN
  IF to_regprocedure('public.get_client_weekly_summaries(uuid)') IS NULL THEN
    CREATE FUNCTION public.get_client_weekly_summaries(p_project_id uuid)
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    STABLE
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_is_staff boolean;
      v_can_view_financials boolean := false;
      v_hide_subcontract boolean := true;
      v_delivery_model text;
      v_strip_financials boolean := true;
      v_rows jsonb;
    BEGIN
      IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
      END IF;

      v_is_staff := public.auth_is_internal_staff(v_uid)
        AND public.auth_is_assigned_to_project(p_project_id, v_uid);

      IF NOT v_is_staff AND NOT public.auth_client_has_project_access(p_project_id, NULL, v_uid) THEN
        RETURN '[]'::jsonb;
      END IF;

      SELECT p.project_delivery_model INTO v_delivery_model
      FROM public.projects p
      WHERE p.id = p_project_id;

      IF v_is_staff THEN
        v_strip_financials := false;
        v_hide_subcontract := false;
      ELSE
        SELECT
          COALESCE(bool_or(COALESCE(cpa.can_view_financials, false)), false),
          COALESCE(bool_or(COALESCE(cpa.hide_subcontract_pricing, true)), true)
        INTO v_can_view_financials, v_hide_subcontract
        FROM public.client_project_access cpa
        JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
        JOIN public.clients c ON c.id = cpa.client_id
        WHERE cpa.project_id = p_project_id
          AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
          AND cpa.is_active = true
          AND cpa.revoked_at IS NULL
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true;

        v_strip_financials := (
          NOT v_can_view_financials
          OR (
            v_delivery_model IN ('main_contractor_subcontract', 'multi_party_commercial')
            AND v_hide_subcontract = true
          )
        );
      END IF;

      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', ws.id,
            'project_id', ws.project_id,
            'week_start_date', ws.week_start_date,
            'week_end_date', ws.week_end_date,
            'summary_title', ws.summary_title,
            'snapshot_data', CASE
              WHEN v_strip_financials THEN
                COALESCE(ws.snapshot_data, '{}'::jsonb)
                  - 'approved_variations_total'
                  - 'accepted_contracts_total'
                  - 'contract_value'
                  - 'subcontract_value'
              ELSE COALESCE(ws.snapshot_data, '{}'::jsonb)
            END,
            'executive_notes', ws.executive_notes,
            'upcoming_activities', ws.upcoming_activities,
            'pending_client_decisions', ws.pending_client_decisions,
            'status', ws.status,
            'contains_subcontract_financials', ws.contains_subcontract_financials,
            'prepared_by', ws.prepared_by,
            'prepared_by_name', ws.prepared_by_name,
            'reviewed_by', ws.reviewed_by,
            'reviewed_by_name', ws.reviewed_by_name,
            'reviewed_at', ws.reviewed_at,
            'released_by', ws.released_by,
            'released_by_name', ws.released_by_name,
            'released_at', ws.released_at,
            'created_at', ws.created_at
          )
          ORDER BY ws.week_end_date DESC
        ),
        '[]'::jsonb
      )
      INTO v_rows
      FROM public.client_weekly_summaries ws
      WHERE ws.project_id = p_project_id
        AND (v_is_staff OR ws.status = 'released')
        AND (
          v_is_staff
          OR ws.contains_subcontract_financials = false
          OR (v_can_view_financials = true AND v_hide_subcontract = false)
        );

      RETURN v_rows;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.get_client_weekly_summaries(uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.get_client_weekly_summaries(uuid) TO authenticated;
  END IF;
END $restore$;

DO $restore$
BEGIN
  IF to_regprocedure('public.get_client_authorized_projects(uuid)') IS NULL THEN
    CREATE FUNCTION public.get_client_authorized_projects(
      p_project_id uuid DEFAULT NULL
    )
    RETURNS jsonb
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    STABLE
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_is_staff boolean;
      v_result jsonb;
    BEGIN
      IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
      END IF;

      v_is_staff := public.auth_is_internal_staff(v_uid);

      WITH active_access AS (
        SELECT
          cpa.project_id,
          COALESCE(bool_or(COALESCE(cpa.can_view_financials, false)), false) AS can_view_financials,
          COALESCE(bool_or(COALESCE(cpa.hide_subcontract_pricing, true)), true) AS hide_subcontract_pricing
        FROM public.client_project_access cpa
        JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
        JOIN public.clients c ON c.id = cpa.client_id
        WHERE cpa.is_active = true
          AND cpa.revoked_at IS NULL
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true
          AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
        GROUP BY cpa.project_id
      ),
      scoped AS (
        SELECT
          p.id,
          p.project_code,
          p.name,
          p.client_id,
          p.status::text AS status,
          p.description,
          p.address,
          p.city,
          p.state,
          p.country,
          p.currency,
          p.start_date,
          p.expected_completion_date,
          p.actual_completion_date,
          p.contract_value,
          p.project_delivery_model,
          p.client_visible_stage,
          COALESCE(p.verified_progress_pct, 0) AS verified_progress_pct,
          p.official_contact_name,
          p.official_contact_phone,
          p.official_contact_email,
          p.contract_reference,
          CASE
            WHEN v_is_staff THEN true
            ELSE (
              aa.can_view_financials = true
              AND NOT (
                p.project_delivery_model IN ('main_contractor_subcontract', 'multi_party_commercial')
                AND aa.hide_subcontract_pricing = true
              )
            )
          END AS allow_contract_value
        FROM public.projects p
        LEFT JOIN active_access aa ON aa.project_id = p.id
        WHERE (p_project_id IS NULL OR p.id = p_project_id)
          AND (
            (v_is_staff AND public.auth_is_assigned_to_project(p.id, v_uid))
            OR (NOT v_is_staff AND aa.project_id IS NOT NULL)
          )
      )
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', s.id,
            'project_code', s.project_code,
            'name', s.name,
            'client_id', s.client_id,
            'status', s.status,
            'description', s.description,
            'location', NULLIF(
              concat_ws(
                ', ',
                NULLIF(trim(COALESCE(s.address, '')), ''),
                NULLIF(trim(COALESCE(s.city, '')), ''),
                NULLIF(trim(COALESCE(s.state, '')), ''),
                NULLIF(trim(COALESCE(s.country, '')), '')
              ),
              ''
            ),
            'address', s.address,
            'city', s.city,
            'state', s.state,
            'country', s.country,
            'currency', s.currency,
            'start_date', s.start_date,
            'expected_completion_date', s.expected_completion_date,
            'actual_completion_date', s.actual_completion_date,
            'end_date', COALESCE(s.expected_completion_date, s.actual_completion_date),
            'contract_value', CASE WHEN s.allow_contract_value THEN s.contract_value ELSE NULL END,
            'budget_amount', CASE WHEN s.allow_contract_value THEN s.contract_value ELSE NULL END,
            'project_delivery_model', s.project_delivery_model,
            'client_visible_stage', s.client_visible_stage,
            'verified_progress_pct', s.verified_progress_pct,
            'official_contact_name', s.official_contact_name,
            'official_contact_phone', s.official_contact_phone,
            'official_contact_email', s.official_contact_email,
            'contract_reference', s.contract_reference
          )
          ORDER BY s.project_code ASC
        ),
        '[]'::jsonb
      )
      INTO v_result
      FROM scoped s;

      RETURN v_result;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.get_client_authorized_projects(uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.get_client_authorized_projects(uuid) TO authenticated;
  END IF;
END $restore$;

-- ------------------------------------------------------------------------------
-- 4. CONFIRMED MISSING: CONFIDENTIAL WORKER CONDUCT DISCLOSURES (HARDENED)
--    (Completely separate from pre-existing public.workforce_conduct_records)
--    Source: 20261126000001 lines 1344–1595
--    Security hardening:
--      - Explicit REVOKE ALL FROM PUBLIC, anon on table & all trigger functions.
--      - Universal subject_user_id exclusion across ALL branches (reporter,
--        Leadership, and investigator) in worker_disclosures_select & update.
--      - Enforce uploader-scoped and project/general-scoped vault paths on insert.
--      - Server-generate disclosure_ref unconditionally on insert.
--      - Enforce OLD-to-NEW status transition rules, lock is_anonymous_to_site_team,
--        require active internal staff for assigned_investigator_id, restrict
--        investigator assignment to Leadership only, block assigning subject as
--        investigator, and preserve resolved_* metadata unless newly resolving.
--      - Correct notification action_url to '/management/workforce/conduct'.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.worker_conduct_disclosures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  disclosure_ref text NOT NULL UNIQUE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  reported_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reported_by_name text,
  reporter_role text,
  disclosure_category text NOT NULL
    CHECK (disclosure_category IN (
      'unauthorised_payment_request',
      'side_job_solicitation',
      'material_diversion',
      'spec_bypass_pressure',
      'complaint_concealment',
      'workmanship_coverup',
      'unsafe_instruction',
      'other_conduct'
    )),
  subject_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  subject_description text,
  incident_date date NOT NULL DEFAULT CURRENT_DATE,
  description text NOT NULL,
  evidence_media jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_anonymous_to_site_team boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'under_investigation', 'action_taken', 'closed', 'unsubstantiated')),
  assigned_investigator_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  investigation_notes text,
  resolution_summary text,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_by_name text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_worker_disclosures_status
  ON public.worker_conduct_disclosures (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_worker_disclosures_reporter
  ON public.worker_conduct_disclosures (reported_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_worker_disclosures_project
  ON public.worker_conduct_disclosures (project_id)
  WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_worker_disclosures_investigator
  ON public.worker_conduct_disclosures (assigned_investigator_id)
  WHERE assigned_investigator_id IS NOT NULL;

REVOKE ALL ON TABLE public.worker_conduct_disclosures FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.worker_conduct_disclosures TO authenticated;
ALTER TABLE public.worker_conduct_disclosures ENABLE ROW LEVEL SECURITY;

-- Worker disclosure RLS policies (created only if missing)
DO $restore$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'worker_conduct_disclosures'
      AND policyname = 'worker_disclosures_select'
  ) THEN
    CREATE POLICY "worker_disclosures_select" ON public.worker_conduct_disclosures
      FOR SELECT TO authenticated
      USING (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
        AND (
          reported_by = auth.uid()
          OR public.auth_is_leadership(auth.uid())
          OR assigned_investigator_id = auth.uid()
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'worker_conduct_disclosures'
      AND policyname = 'worker_disclosures_insert'
  ) THEN
    CREATE POLICY "worker_disclosures_insert" ON public.worker_conduct_disclosures
      FOR INSERT TO authenticated
      WITH CHECK (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND reported_by = auth.uid()
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'worker_conduct_disclosures'
      AND policyname = 'worker_disclosures_update'
  ) THEN
    CREATE POLICY "worker_disclosures_update" ON public.worker_conduct_disclosures
      FOR UPDATE TO authenticated
      USING (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
        AND (
          public.auth_is_leadership(auth.uid())
          OR assigned_investigator_id = auth.uid()
        )
      )
      WITH CHECK (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
        AND (
          public.auth_is_leadership(auth.uid())
          OR assigned_investigator_id = auth.uid()
        )
      );
  END IF;
END $restore$;

-- Worker disclosure BEFORE INSERT trigger function & trigger
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_worker_disclosure_insert_guard()') IS NULL THEN
    CREATE FUNCTION public.trg_worker_disclosure_insert_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_role text;
      v_item jsonb;
      v_path text;
      v_parts text[];
    BEGIN
      IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
        RAISE EXCEPTION 'Only active authenticated internal Davejoe staff may submit confidential conduct disclosures.'
          USING ERRCODE = '42501';
      END IF;

      IF jsonb_typeof(COALESCE(NEW.evidence_media, '[]'::jsonb)) <> 'array' THEN
        RAISE EXCEPTION 'Worker disclosure evidence_media must be a JSON array.'
          USING ERRCODE = '42501';
      END IF;

      FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.evidence_media, '[]'::jsonb))
      LOOP
        v_path := COALESCE(v_item->>'storage_path', '');
        v_parts := string_to_array(v_path, '/');
        IF COALESCE(v_item->>'bucket_id', '') <> 'confidential-case-evidence'
           OR trim(v_path) = ''
           OR left(v_path, 1) = '/'
           OR position('..' in v_path) > 0
           OR COALESCE(array_length(v_parts, 1), 0) < 4
           OR (
             v_parts[1] <> 'general'
             AND (NEW.project_id IS NULL OR v_parts[1] IS DISTINCT FROM NEW.project_id::text)
           )
           OR v_parts[2] IS DISTINCT FROM v_uid::text
        THEN
          RAISE EXCEPTION 'Worker disclosure evidence must be uploaded to your scope-matched, uploader-scoped confidential-case-evidence vault path.'
            USING ERRCODE = '42501';
        END IF;
      END LOOP;

      SELECT r.slug INTO v_role
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_uid
      LIMIT 1;

      NEW.reported_by := v_uid;
      NEW.reported_by_name := public.auth_resolve_profile_display_name(v_uid);
      NEW.reporter_role := COALESCE(v_role, 'staff');

      -- Always generate disclosure reference server-side
      NEW.disclosure_ref := 'WCD-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));

      -- Lock initial triage state server-side
      NEW.status := 'submitted';
      NEW.assigned_investigator_id := NULL;
      NEW.investigation_notes := NULL;
      NEW.resolution_summary := NULL;
      NEW.resolved_by := NULL;
      NEW.resolved_by_name := NULL;
      NEW.resolved_at := NULL;
      NEW.created_at := now();
      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_worker_disclosure_insert_guard() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_worker_disclosure_insert_guard'
      AND tgrelid = 'public.worker_conduct_disclosures'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_worker_disclosure_insert_guard
      BEFORE INSERT ON public.worker_conduct_disclosures
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_worker_disclosure_insert_guard();
  END IF;
END $restore$;

-- Worker disclosure BEFORE UPDATE trigger function & trigger
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_worker_disclosure_update_guard()') IS NULL THEN
    CREATE FUNCTION public.trg_worker_disclosure_update_guard()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    DECLARE
      v_uid uuid := auth.uid();
      v_is_leadership boolean := false;
    BEGIN
      IF v_uid IS NOT NULL THEN
        IF NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
          RAISE EXCEPTION 'Only active internal staff may update conduct disclosures.'
            USING ERRCODE = '42501';
        END IF;

        IF OLD.subject_user_id IS NOT NULL AND v_uid = OLD.subject_user_id THEN
          RAISE EXCEPTION 'Conflict of interest: You cannot review or update a disclosure concerning yourself.'
            USING ERRCODE = '42501';
        END IF;

        v_is_leadership := public.auth_is_leadership(v_uid);

        IF NOT v_is_leadership AND v_uid IS DISTINCT FROM OLD.assigned_investigator_id THEN
          RAISE EXCEPTION 'Only Management, Executive Director, or the assigned investigator may update conduct disclosures.'
            USING ERRCODE = '42501';
        END IF;

        -- Only Leadership may assign or reassign an investigator, must be active internal staff, and never the named subject
        IF NEW.assigned_investigator_id IS DISTINCT FROM OLD.assigned_investigator_id THEN
          IF NOT v_is_leadership THEN
            RAISE EXCEPTION 'Only Management or Executive Director may assign or change the investigator.'
              USING ERRCODE = '42501';
          END IF;
          IF NEW.assigned_investigator_id IS NOT NULL THEN
            IF OLD.subject_user_id IS NOT NULL AND NEW.assigned_investigator_id = OLD.subject_user_id THEN
              RAISE EXCEPTION 'Conflict of interest: The named subject cannot be assigned as investigator.'
                USING ERRCODE = '42501';
            END IF;
            IF NOT public.auth_is_active(NEW.assigned_investigator_id)
               OR NOT public.auth_is_internal_staff(NEW.assigned_investigator_id)
            THEN
              RAISE EXCEPTION 'Assigned investigator must be an active internal Davejoe staff member.'
                USING ERRCODE = '42501';
            END IF;
          END IF;
        END IF;

        -- Original allegation, reporter identity, anonymity setting, and uploaded evidence are immutable
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.disclosure_ref IS DISTINCT FROM OLD.disclosure_ref
           OR NEW.project_id IS DISTINCT FROM OLD.project_id
           OR NEW.reported_by IS DISTINCT FROM OLD.reported_by
           OR NEW.reported_by_name IS DISTINCT FROM OLD.reported_by_name
           OR NEW.reporter_role IS DISTINCT FROM OLD.reporter_role
           OR NEW.disclosure_category IS DISTINCT FROM OLD.disclosure_category
           OR NEW.subject_user_id IS DISTINCT FROM OLD.subject_user_id
           OR NEW.subject_description IS DISTINCT FROM OLD.subject_description
           OR NEW.incident_date IS DISTINCT FROM OLD.incident_date
           OR NEW.description IS DISTINCT FROM OLD.description
           OR NEW.evidence_media IS DISTINCT FROM OLD.evidence_media
           OR NEW.is_anonymous_to_site_team IS DISTINCT FROM OLD.is_anonymous_to_site_team
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
        THEN
          RAISE EXCEPTION 'Original worker conduct disclosure details and evidence are immutable.'
            USING ERRCODE = '42501';
        END IF;

        -- Enforce explicit OLD -> NEW investigation workflow transitions
        IF NEW.status IS DISTINCT FROM OLD.status THEN
          IF OLD.status = 'submitted' THEN
            IF NEW.status NOT IN ('under_investigation', 'action_taken', 'closed', 'unsubstantiated') THEN
              RAISE EXCEPTION 'Invalid disclosure status transition from submitted.' USING ERRCODE = '42501';
            END IF;
          ELSIF OLD.status = 'under_investigation' THEN
            IF NEW.status NOT IN ('action_taken', 'closed', 'unsubstantiated') THEN
              RAISE EXCEPTION 'Disclosures under investigation cannot revert to submitted.' USING ERRCODE = '42501';
            END IF;
          ELSIF OLD.status = 'action_taken' THEN
            IF NOT (NEW.status = 'closed' OR (v_is_leadership AND NEW.status = 'under_investigation')) THEN
              RAISE EXCEPTION 'Disclosures with action_taken may only move to closed (or be reopened by Leadership).' USING ERRCODE = '42501';
            END IF;
          ELSIF OLD.status IN ('closed', 'unsubstantiated') THEN
            IF NOT (v_is_leadership AND NEW.status = 'under_investigation') THEN
              RAISE EXCEPTION 'Finalized disclosures may only be reopened to under_investigation by Leadership.' USING ERRCODE = '42501';
            END IF;
          END IF;
        ELSIF OLD.status IN ('closed', 'unsubstantiated') AND NOT v_is_leadership THEN
          RAISE EXCEPTION 'Finalized disclosures cannot be modified by non-Leadership actors.' USING ERRCODE = '42501';
        END IF;

        IF NEW.status IN ('action_taken', 'closed', 'unsubstantiated') AND OLD.status IS DISTINCT FROM NEW.status THEN
          NEW.resolved_by := v_uid;
          NEW.resolved_by_name := public.auth_resolve_profile_display_name(v_uid);
          NEW.resolved_at := now();
        ELSE
          NEW.resolved_by := OLD.resolved_by;
          NEW.resolved_by_name := OLD.resolved_by_name;
          NEW.resolved_at := OLD.resolved_at;
        END IF;
      END IF;

      NEW.updated_at := now();
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_worker_disclosure_update_guard() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_01_worker_disclosure_update_guard'
      AND tgrelid = 'public.worker_conduct_disclosures'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_01_worker_disclosure_update_guard
      BEFORE UPDATE ON public.worker_conduct_disclosures
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_worker_disclosure_update_guard();
  END IF;
END $restore$;

-- Worker disclosure AFTER INSERT Leadership-only notification function & trigger
DO $restore$
BEGIN
  IF to_regprocedure('public.trg_notify_worker_conduct_disclosures()') IS NULL THEN
    CREATE FUNCTION public.trg_notify_worker_conduct_disclosures()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    BEGIN
      IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
        PERFORM public.internal_notify_roles(
          ARRAY['management', 'executive_director'],
          NEW.reported_by,
          'Confidential Worker Conduct Disclosure: ' || NEW.disclosure_ref,
          'A confidential ' || replace(NEW.disclosure_category, '_', ' ') || ' disclosure has been submitted for Leadership review.',
          'escalation',
          'workforce',
          'critical',
          'worker_conduct_disclosures',
          NEW.id,
          NEW.project_id,
          '/management/workforce/conduct',
          'worker_disclosure_created:' || NEW.id::text,
          jsonb_build_object(
            'disclosure_ref', NEW.disclosure_ref,
            'category', NEW.disclosure_category,
            'confidential', true
          ),
          NEW.subject_user_id
        );
      END IF;
      RETURN NEW;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.trg_notify_worker_conduct_disclosures() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_notify_worker_conduct_disclosures'
      AND tgrelid = 'public.worker_conduct_disclosures'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_notify_worker_conduct_disclosures
      AFTER INSERT ON public.worker_conduct_disclosures
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_notify_worker_conduct_disclosures();
  END IF;
END $restore$;

-- ------------------------------------------------------------------------------
-- 5. CONFIRMED MISSING HELPER + UNVERIFIED STORAGE POLICIES (HARDENED)
--    (Existing private bucket 'confidential-case-evidence' is preserved untouched)
--    Source: 20261126000001 lines 1602–1738
--    Security hardening:
--      - Reject caller-supplied p_user_id override (eliminates probing oracle).
--      - Absolute subject-access denial evaluated FIRST before every access branch.
--      - Case-record-verified authorization ONLY: object must be explicitly
--        referenced in attachments/evidence_media (bucket_id = 'confidential-case-evidence'
--        AND storage_path = p_object_name) of a valid confidential complaint or
--        worker conduct disclosure AND caller must be authorized for that specific
--        case. Zero trust in path-embedded uploader ID; zero blind Leadership access.
--      - Strict RFC-4122 UUID regex, no '..', and depth >= 3 on Storage INSERT.
-- ------------------------------------------------------------------------------
DO $restore$
BEGIN
  IF to_regprocedure('public.auth_can_read_confidential_evidence(text,uuid)') IS NULL THEN
    CREATE FUNCTION public.auth_can_read_confidential_evidence(
      p_object_name text,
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
      v_is_subject boolean := false;
    BEGIN
      -- Prevent any authenticated user from probing access for another user ID
      IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
        RETURN false;
      END IF;

      v_uid := COALESCE(v_auth_uid, p_user_id);

      IF v_uid IS NULL
         OR p_object_name IS NULL
         OR trim(p_object_name) = ''
         OR left(p_object_name, 1) = '/'
         OR position('..' in p_object_name) > 0
      THEN
        RETURN false;
      END IF;

      IF NOT public.auth_is_active(v_uid) THEN
        RETURN false;
      END IF;

      -- 1. ABSOLUTE CONFLICT-OF-INTEREST WALL (FIRST, BEFORE EVERY OTHER BRANCH):
      --    If the user is named as subject_user_id on ANY complaint or worker disclosure
      --    referencing this object path, access is unconditionally denied (even for
      --    Leadership, submitter, reporter, or investigator).
      SELECT EXISTS (
        SELECT 1
        FROM public.client_requests_complaints crc
        WHERE crc.subject_user_id = v_uid
          AND jsonb_typeof(COALESCE(crc.attachments, '[]'::jsonb)) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(crc.attachments) elem
            WHERE elem->>'storage_path' = p_object_name
          )
      ) OR EXISTS (
        SELECT 1
        FROM public.worker_conduct_disclosures wcd
        WHERE wcd.subject_user_id = v_uid
          AND jsonb_typeof(COALESCE(wcd.evidence_media, '[]'::jsonb)) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(wcd.evidence_media) elem
            WHERE elem->>'storage_path' = p_object_name
          )
      )
      INTO v_is_subject;

      IF v_is_subject THEN
        RETURN false;
      END IF;

      -- 2. CASE-VERIFIED ACCESS VIA CONFIDENTIAL CLIENT COMPLAINT:
      --    Object must be linked in attachments of an actual confidential complaint,
      --    and caller must be authorized for that specific complaint case.
      IF EXISTS (
        SELECT 1
        FROM public.client_requests_complaints crc
        WHERE crc.record_kind = 'complaint'
          AND crc.is_confidential_management = true
          AND (crc.subject_user_id IS NULL OR crc.subject_user_id <> v_uid)
          AND jsonb_typeof(COALESCE(crc.attachments, '[]'::jsonb)) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(crc.attachments) elem
            WHERE elem->>'bucket_id' = 'confidential-case-evidence'
              AND elem->>'storage_path' = p_object_name
          )
          AND (
            public.auth_is_leadership(v_uid)
            OR (
              public.auth_is_internal_staff(v_uid)
              AND crc.independent_reviewer_id = v_uid
            )
            OR (
              crc.submitted_by_user_id = v_uid
              AND (
                public.auth_is_internal_staff(v_uid)
                OR public.auth_client_has_project_access(crc.project_id, NULL, v_uid)
              )
            )
          )
      ) THEN
        RETURN true;
      END IF;

      -- 3. CASE-VERIFIED ACCESS VIA WORKER CONDUCT DISCLOSURE:
      --    Restricted strictly to active internal staff; object must be linked in
      --    evidence_media of an actual disclosure, and caller must be authorized for
      --    that specific disclosure case.
      IF public.auth_is_internal_staff(v_uid)
         AND EXISTS (
           SELECT 1
           FROM public.worker_conduct_disclosures wcd
           WHERE (wcd.subject_user_id IS NULL OR wcd.subject_user_id <> v_uid)
             AND jsonb_typeof(COALESCE(wcd.evidence_media, '[]'::jsonb)) = 'array'
             AND EXISTS (
               SELECT 1
               FROM jsonb_array_elements(wcd.evidence_media) elem
               WHERE elem->>'bucket_id' = 'confidential-case-evidence'
                 AND elem->>'storage_path' = p_object_name
             )
             AND (
               wcd.reported_by = v_uid
               OR public.auth_is_leadership(v_uid)
               OR wcd.assigned_investigator_id = v_uid
             )
         )
      THEN
        RETURN true;
      END IF;

      -- 4. DEFAULT DENY: Unlinked/orphaned objects or unauthorized callers are denied.
      RETURN false;
    END;
    $$;

    REVOKE ALL ON FUNCTION public.auth_can_read_confidential_evidence(text, uuid) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.auth_can_read_confidential_evidence(text, uuid) TO authenticated;
  END IF;
END $restore$;

-- Storage RLS policies for existing private bucket 'confidential-case-evidence' (created only if missing)
DO $restore$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'confidential_case_storage_select'
  ) THEN
    CREATE POLICY "confidential_case_storage_select" ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'confidential-case-evidence'
        AND public.auth_can_read_confidential_evidence(name, auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'confidential_case_storage_insert'
  ) THEN
    CREATE POLICY "confidential_case_storage_insert" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'confidential-case-evidence'
        AND public.auth_is_active(auth.uid())
        AND left(name, 1) <> '/'
        AND position('..' in name) = 0
        AND COALESCE(array_length(storage.foldername(name), 1), 0) >= 3
        AND (storage.foldername(name))[2] = auth.uid()::text
        AND (
          (
            (storage.foldername(name))[1] = 'general'
            AND public.auth_is_internal_staff(auth.uid())
          )
          OR (
            (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            AND (
              public.auth_is_internal_staff(auth.uid())
              OR public.auth_client_has_project_access(((storage.foldername(name))[1])::uuid, 'submit_requests_complaints', auth.uid())
            )
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'confidential_case_storage_delete'
  ) THEN
    CREATE POLICY "confidential_case_storage_delete" ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'confidential-case-evidence'
        AND public.auth_is_leadership(auth.uid())
        AND public.auth_can_read_confidential_evidence(name, auth.uid())
      );
  END IF;
END $restore$;

COMMIT;
