-- ==============================================================================
-- DAVEJOE INTERIORS — DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261209000003_evidence_register_stage_release_upgrade.sql
--
-- EVIDENCE REGISTER UPGRADE: CONSTRUCTION STAGE CLASSIFICATION, WORK DATE,
-- MULTI-ITEM VERIFIED RELEASE SELECTION, CLIENT-LINK VALIDATION & REALTIME
--
-- Preserves all Release 1A private bucket isolation, separation of duties,
-- append-only QC/release audit history, and strict role_permissions enforcement.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE SCHEMA EXTENSIONS (NON-DESTRUCTIVE)
-- ------------------------------------------------------------------------------
ALTER TABLE public.project_evidence
  ADD COLUMN IF NOT EXISTS construction_stage text;

CREATE INDEX IF NOT EXISTS idx_project_evidence_stage
  ON public.project_evidence (project_id, construction_stage)
  WHERE construction_stage IS NOT NULL;

ALTER TABLE public.evidence_client_releases
  ADD COLUMN IF NOT EXISTS construction_stage text,
  ADD COLUMN IF NOT EXISTS work_date date,
  ADD COLUMN IF NOT EXISTS additional_evidence_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

CREATE INDEX IF NOT EXISTS idx_evidence_releases_stage_work_date
  ON public.evidence_client_releases (project_id, construction_stage, work_date DESC);

-- Safe non-destructive backfill for existing release rows
UPDATE public.evidence_client_releases ecr
SET work_date = COALESCE(ecr.work_date, pe.captured_at::date, ecr.released_at::date),
    construction_stage = COALESCE(
      NULLIF(trim(COALESCE(ecr.construction_stage, '')), ''),
      NULLIF(trim(COALESCE(pe.construction_stage, '')), ''),
      NULLIF(trim(COALESCE(ecr.milestone_label, '')), '')
    )
FROM public.project_evidence pe
WHERE pe.id = ecr.evidence_id
  AND (ecr.work_date IS NULL OR ecr.construction_stage IS NULL);

UPDATE public.evidence_client_releases
SET work_date = COALESCE(work_date, released_at::date)
WHERE work_date IS NULL;

-- ------------------------------------------------------------------------------
-- 2. HARDENED CLIENT RELEASE TRIGGER GUARD (MULTI-EVIDENCE + CLIENT LINK + IMMUTABILITY)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_guard_evidence_client_release()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_asset_ev public.project_evidence%ROWTYPE;
  v_ver public.evidence_verification_records%ROWTYPE;
  v_old_rel public.evidence_client_releases%ROWTYPE;
  v_role text;
  v_item jsonb;
  v_path text;
  v_parts text[];
  v_src_bucket text;
  v_src_path text;
  v_src_type text;
  v_src_ev_text text;
  v_asset_ev_id uuid;
  v_extra_id uuid;
  v_via_rpc text := current_setting('davejoe.evidence_rpc', true);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN
      IF NOT public.auth_can_release_evidence(v_uid) THEN
        RAISE EXCEPTION 'Only authorised client release personnel may manage client evidence releases.'
          USING ERRCODE = '42501';
      END IF;
      NEW.released_by := v_uid;
      NEW.released_by_name := public.auth_resolve_profile_display_name(v_uid);
      SELECT r.slug INTO v_role
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_uid
      LIMIT 1;
      NEW.released_by_role := COALESCE(v_role, 'management');
    END IF;

    SELECT * INTO v_ev FROM public.project_evidence WHERE id = NEW.evidence_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced project evidence record does not exist.'
        USING ERRCODE = '42501';
    END IF;

    IF v_uid IS NOT NULL AND NOT (
      public.auth_is_portal_manager(v_uid)
      OR public.auth_is_assigned_to_project(v_ev.project_id, v_uid)
    ) THEN
      RAISE EXCEPTION 'You are not assigned or globally authorized to manage client releases for this project.'
        USING ERRCODE = '42501';
    END IF;

    -- Block uploader self-release (strict separation of duties)
    IF v_ev.submitted_by = NEW.released_by THEN
      RAISE EXCEPTION 'Separation of duties: You cannot authorise client release for evidence you uploaded yourself.'
        USING ERRCODE = '42501';
    END IF;

    NEW.project_id := v_ev.project_id;
    NEW.work_package_id := COALESCE(NEW.work_package_id, v_ev.work_package_id);
    IF NEW.work_package_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.project_work_packages pwp
      WHERE pwp.id = NEW.work_package_id
        AND pwp.project_id = NEW.project_id
    ) THEN
      RAISE EXCEPTION 'Release work package does not belong to this project.'
        USING ERRCODE = '22023';
    END IF;
    NEW.evidence_version := v_ev.current_version;
    NEW.additional_evidence_ids := COALESCE(NEW.additional_evidence_ids, '{}'::uuid[]);
    NEW.work_date := COALESCE(NEW.work_date, v_ev.captured_at::date, current_date);
    NEW.construction_stage := COALESCE(
      NULLIF(trim(COALESCE(NEW.construction_stage, '')), ''),
      NULLIF(trim(COALESCE(v_ev.construction_stage, '')), ''),
      NULLIF(trim(COALESCE(NEW.milestone_label, '')), '')
    );

    -- Enforce project-to-client linkage for client releases
    IF NEW.release_status IN ('released', 'corrected') THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.projects pr
        WHERE pr.id = NEW.project_id
          AND pr.client_id IS NOT NULL
      ) AND NOT EXISTS (
        SELECT 1
        FROM public.client_project_access cpa
        WHERE cpa.project_id = NEW.project_id
          AND cpa.is_active = true
          AND cpa.revoked_at IS NULL
      ) THEN
        RAISE EXCEPTION 'This project does not have an authorized linked client account for Client Portal release.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    -- Validate any additional bundled project_evidence IDs belong to the same project & pass SoD/QC
    IF COALESCE(array_length(NEW.additional_evidence_ids, 1), 0) > 0 THEN
      FOREACH v_extra_id IN ARRAY NEW.additional_evidence_ids
      LOOP
        SELECT * INTO v_asset_ev FROM public.project_evidence WHERE id = v_extra_id;
        IF NOT FOUND OR v_asset_ev.project_id IS DISTINCT FROM NEW.project_id THEN
          RAISE EXCEPTION 'Bundled evidence items must belong strictly to the target project.'
            USING ERRCODE = '42501';
        END IF;
        IF v_asset_ev.submitted_by = NEW.released_by THEN
          RAISE EXCEPTION 'Separation of duties: You cannot release evidence items that you uploaded yourself.'
            USING ERRCODE = '42501';
        END IF;
        IF NEW.release_status = 'released' AND v_asset_ev.workflow_status NOT IN ('qc_verified', 'released_to_client') THEN
          RAISE EXCEPTION 'All bundled evidence items must pass Technical/QC verification before release.'
            USING ERRCODE = '42501';
        END IF;
      END LOOP;
    END IF;

    -- Audience scope and target_contact_ids validation
    IF COALESCE(NEW.audience_scope, '') NOT IN (
      'all_authorized_clients',
      'client_and_partner',
      'primary_client_only',
      'selected_contacts'
    ) THEN
      RAISE EXCEPTION 'Invalid client release audience scope.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.audience_scope = 'selected_contacts' THEN
      IF COALESCE(array_length(NEW.target_contact_ids, 1), 0) = 0 THEN
        RAISE EXCEPTION 'At least one authorized project contact must be specified for Selected Contacts audience.'
          USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1
        FROM unnest(NEW.target_contact_ids) AS cid
        WHERE NOT EXISTS (
          SELECT 1
          FROM public.client_project_access cpa
          JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
          JOIN public.clients c ON c.id = cpa.client_id
          WHERE cpa.project_id = NEW.project_id
            AND cc.id = cid
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cc.is_active = true
            AND COALESCE(c.portal_enabled, true) = true
        )
      ) THEN
        RAISE EXCEPTION 'Selected release audience includes inactive, revoked, or non-project contacts.'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      NEW.target_contact_ids := '{}'::uuid[];
    END IF;

    IF NEW.release_status = 'released' THEN
      IF v_ev.workflow_status <> 'qc_verified' THEN
        RAISE EXCEPTION 'Only QC-verified evidence may be released to the Client Portal.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.verification_id IS NULL THEN
        NEW.verification_id := v_ev.latest_verification_id;
      END IF;
      SELECT * INTO v_ver
      FROM public.evidence_verification_records
      WHERE id = NEW.verification_id
        AND evidence_id = NEW.evidence_id
        AND decision = 'verified';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'A valid QC verified decision record is required before client release.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.release_status IN ('corrected', 'withdrawn') THEN
      IF NEW.parent_release_id IS NULL THEN
        RAISE EXCEPTION 'Corrections and withdrawals must reference the prior release record.'
          USING ERRCODE = '42501';
      END IF;
      SELECT * INTO v_old_rel
      FROM public.evidence_client_releases
      WHERE id = NEW.parent_release_id
        AND evidence_id = NEW.evidence_id
        AND project_id = NEW.project_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Prior release reference is invalid for this evidence record.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.release_status IN ('released', 'corrected') THEN
      IF jsonb_typeof(COALESCE(NEW.client_media_items, '[]'::jsonb)) <> 'array'
         OR jsonb_array_length(COALESCE(NEW.client_media_items, '[]'::jsonb)) = 0
      THEN
        RAISE EXCEPTION 'At least one curated client-facing media file is required for release.'
          USING ERRCODE = '42501';
      END IF;

      FOR v_item IN SELECT * FROM jsonb_array_elements(NEW.client_media_items)
      LOOP
        v_path := COALESCE(v_item->>'storage_path', '');
        v_parts := string_to_array(v_path, '/');
        v_src_bucket := COALESCE(NULLIF(trim(v_item->>'source_bucket_id'), ''), '');
        v_src_path := COALESCE(NULLIF(trim(v_item->>'source_storage_path'), ''), '');
        v_src_type := COALESCE(NULLIF(trim(v_item->>'source_type'), ''), '');
        v_src_ev_text := COALESCE(NULLIF(trim(v_item->>'source_evidence_id'), ''), '');

        IF COALESCE(v_item->>'bucket_id', '') <> 'released-client-evidence'
           OR trim(v_path) = ''
           OR left(v_path, 1) = '/'
           OR position('..' in v_path) > 0
           OR v_path ~* '^(https?:|data:|blob:)'
           OR COALESCE(array_length(v_parts, 1), 0) < 3
           OR v_parts[1] IS DISTINCT FROM NEW.project_id::text
           OR v_parts[2] IS DISTINCT FROM NEW.id::text
        THEN
          RAISE EXCEPTION 'Released media must reside in the release-scoped released-client-evidence bucket.'
            USING ERRCODE = '42501';
        END IF;

        IF v_src_bucket IN ('confidential-case-evidence', 'client-portal-evidence')
           OR v_src_path ~* '^(https?:|data:|blob:)'
           OR position('..' in v_src_path) > 0
        THEN
          RAISE EXCEPTION 'Confidential, client-submitted, or external assets cannot be promoted into client releases.'
            USING ERRCODE = '42501';
        END IF;

        IF v_src_ev_text <> '' THEN
          IF v_src_ev_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            RAISE EXCEPTION 'Invalid source evidence identifier in release media payload.'
              USING ERRCODE = '42501';
          END IF;
          v_asset_ev_id := v_src_ev_text::uuid;
        ELSE
          v_asset_ev_id := NEW.evidence_id;
        END IF;

        IF NEW.release_status = 'released' THEN
          IF v_src_type = 'promoted_internal_evidence' OR v_src_path <> '' THEN
            SELECT * INTO v_asset_ev
            FROM public.project_evidence
            WHERE id = v_asset_ev_id;

            IF NOT FOUND
               OR v_asset_ev.project_id IS DISTINCT FROM NEW.project_id
               OR v_asset_ev.submitted_by = NEW.released_by
               OR v_asset_ev.workflow_status NOT IN ('qc_verified', 'released_to_client')
               OR NOT EXISTS (
                 SELECT 1
                 FROM public.evidence_verification_records evr
                 WHERE evr.evidence_id = v_asset_ev.id
                   AND evr.decision = 'verified'
               )
               OR v_src_bucket <> 'internal-site-evidence'
               OR NOT EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(v_asset_ev.media_items, '[]'::jsonb)) m
                 WHERE m->>'bucket_id' = 'internal-site-evidence'
                   AND m->>'storage_path' = v_src_path
               )
            THEN
              RAISE EXCEPTION 'Released internal media must originate strictly from QC-verified project_evidence records on the same project.'
                USING ERRCODE = '42501';
            END IF;
          ELSIF v_src_type <> 'curated_release_upload' THEN
            RAISE EXCEPTION 'Released media items must declare valid verified internal or curated upload provenance.'
              USING ERRCODE = '42501';
          END IF;
        ELSIF NEW.release_status = 'corrected' THEN
          IF v_src_type = 'corrected_prior_release' OR (v_src_bucket = 'released-client-evidence' AND v_src_path <> '') THEN
            IF v_src_bucket <> 'released-client-evidence'
               OR NOT EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(v_old_rel.client_media_items, '[]'::jsonb)) m
                 WHERE m->>'bucket_id' = 'released-client-evidence'
                   AND m->>'storage_path' = v_src_path
               )
            THEN
              RAISE EXCEPTION 'Carried-over correction media must belong to the superseded prior release.'
                USING ERRCODE = '42501';
            END IF;
          ELSIF v_src_type = 'promoted_internal_evidence' THEN
            SELECT * INTO v_asset_ev
            FROM public.project_evidence
            WHERE id = v_asset_ev_id;

            IF NOT FOUND
               OR v_asset_ev.project_id IS DISTINCT FROM NEW.project_id
               OR v_asset_ev.submitted_by = NEW.released_by
               OR v_asset_ev.workflow_status NOT IN ('qc_verified', 'released_to_client')
               OR v_src_bucket <> 'internal-site-evidence'
               OR NOT EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(v_asset_ev.media_items, '[]'::jsonb)) m
                 WHERE m->>'bucket_id' = 'internal-site-evidence'
                   AND m->>'storage_path' = v_src_path
               )
            THEN
              RAISE EXCEPTION 'Promoted correction media must belong to a verified project_evidence record on the same project.'
                USING ERRCODE = '42501';
            END IF;
          ELSIF v_src_type <> 'curated_release_upload' THEN
            RAISE EXCEPTION 'Corrected release media items must declare valid prior-release, internal-evidence, or curated upload provenance.'
              USING ERRCODE = '42501';
          END IF;
        END IF;

        IF NOT EXISTS (
          SELECT 1
          FROM storage.objects so
          WHERE so.bucket_id = 'released-client-evidence'
            AND so.name = v_path
            AND (
              v_uid IS NULL
              OR COALESCE(to_jsonb(so)->>'owner_id', to_jsonb(so)->>'owner') IS NULL
              OR COALESCE(to_jsonb(so)->>'owner_id', to_jsonb(so)->>'owner') = v_uid::text
            )
        ) THEN
          RAISE EXCEPTION 'Released media file does not exist in released-client-evidence storage for this release.'
            USING ERRCODE = '42501';
        END IF;
      END LOOP;
    END IF;

    NEW.client_acknowledged := false;
    NEW.client_acknowledged_by := NULL;
    NEW.client_acknowledged_by_name := NULL;
    NEW.client_acknowledged_at := NULL;
    NEW.client_acknowledgement_note := NULL;
    NEW.release_ref := 'REL-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    NEW.released_at := now();
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE guard: historical released content is strictly immutable
  IF v_uid IS NOT NULL THEN
    IF COALESCE(v_via_rpc, '') = 'trusted' THEN
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.release_ref IS DISTINCT FROM OLD.release_ref
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.evidence_id IS DISTINCT FROM OLD.evidence_id
         OR NEW.verification_id IS DISTINCT FROM OLD.verification_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.evidence_version IS DISTINCT FROM OLD.evidence_version
         OR NEW.release_version IS DISTINCT FROM OLD.release_version
         OR NEW.parent_release_id IS DISTINCT FROM OLD.parent_release_id
         OR NEW.release_status IS DISTINCT FROM OLD.release_status
         OR NEW.audience_scope IS DISTINCT FROM OLD.audience_scope
         OR NEW.target_contact_ids IS DISTINCT FROM OLD.target_contact_ids
         OR NEW.area_label IS DISTINCT FROM OLD.area_label
         OR NEW.floor_level IS DISTINCT FROM OLD.floor_level
         OR NEW.milestone_label IS DISTINCT FROM OLD.milestone_label
         OR NEW.work_package_label IS DISTINCT FROM OLD.work_package_label
         OR NEW.construction_stage IS DISTINCT FROM OLD.construction_stage
         OR NEW.work_date IS DISTINCT FROM OLD.work_date
         OR NEW.additional_evidence_ids IS DISTINCT FROM OLD.additional_evidence_ids
         OR NEW.client_facing_title IS DISTINCT FROM OLD.client_facing_title
         OR NEW.client_facing_description IS DISTINCT FROM OLD.client_facing_description
         OR NEW.client_media_items IS DISTINCT FROM OLD.client_media_items
         OR NEW.released_by IS DISTINCT FROM OLD.released_by
         OR NEW.released_by_name IS DISTINCT FROM OLD.released_by_name
         OR NEW.released_by_role IS DISTINCT FROM OLD.released_by_role
         OR NEW.released_at IS DISTINCT FROM OLD.released_at
         OR NEW.release_reason_note IS DISTINCT FROM OLD.release_reason_note
         OR NEW.client_acknowledged IS DISTINCT FROM OLD.client_acknowledged
         OR NEW.client_acknowledged_by IS DISTINCT FROM OLD.client_acknowledged_by
         OR NEW.client_acknowledged_by_name IS DISTINCT FROM OLD.client_acknowledged_by_name
         OR NEW.client_acknowledged_at IS DISTINCT FROM OLD.client_acknowledged_at
         OR NEW.client_acknowledgement_note IS DISTINCT FROM OLD.client_acknowledgement_note
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Historical release records are immutable; create a correction or withdrawal record instead.'
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    END IF;

    -- Client acknowledgement update check
    IF NOT public.auth_is_internal_staff(v_uid) THEN
      IF NOT public.auth_is_active(v_uid)
         OR NOT public.auth_client_can_view_release(OLD.id, v_uid)
         OR NOT (
           public.auth_client_has_project_access(OLD.project_id, 'acknowledge_completions', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'submit_requests_complaints', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'approve_specifications', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'approve_variations', v_uid)
           OR public.auth_client_has_project_access(OLD.project_id, 'approve_quotations', v_uid)
         )
      THEN
        RAISE EXCEPTION 'You are not authorized to acknowledge this release.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.release_ref IS DISTINCT FROM OLD.release_ref
         OR NEW.project_id IS DISTINCT FROM OLD.project_id
         OR NEW.evidence_id IS DISTINCT FROM OLD.evidence_id
         OR NEW.verification_id IS DISTINCT FROM OLD.verification_id
         OR NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.evidence_version IS DISTINCT FROM OLD.evidence_version
         OR NEW.release_version IS DISTINCT FROM OLD.release_version
         OR NEW.parent_release_id IS DISTINCT FROM OLD.parent_release_id
         OR NEW.superseded_by_release_id IS DISTINCT FROM OLD.superseded_by_release_id
         OR NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
         OR NEW.release_status IS DISTINCT FROM OLD.release_status
         OR NEW.is_active_release IS DISTINCT FROM OLD.is_active_release
         OR NEW.audience_scope IS DISTINCT FROM OLD.audience_scope
         OR NEW.target_contact_ids IS DISTINCT FROM OLD.target_contact_ids
         OR NEW.area_label IS DISTINCT FROM OLD.area_label
         OR NEW.floor_level IS DISTINCT FROM OLD.floor_level
         OR NEW.milestone_label IS DISTINCT FROM OLD.milestone_label
         OR NEW.work_package_label IS DISTINCT FROM OLD.work_package_label
         OR NEW.construction_stage IS DISTINCT FROM OLD.construction_stage
         OR NEW.work_date IS DISTINCT FROM OLD.work_date
         OR NEW.additional_evidence_ids IS DISTINCT FROM OLD.additional_evidence_ids
         OR NEW.client_facing_title IS DISTINCT FROM OLD.client_facing_title
         OR NEW.client_facing_description IS DISTINCT FROM OLD.client_facing_description
         OR NEW.client_media_items IS DISTINCT FROM OLD.client_media_items
         OR NEW.released_by IS DISTINCT FROM OLD.released_by
         OR NEW.released_by_name IS DISTINCT FROM OLD.released_by_name
         OR NEW.released_by_role IS DISTINCT FROM OLD.released_by_role
         OR NEW.released_at IS DISTINCT FROM OLD.released_at
         OR NEW.release_reason_note IS DISTINCT FROM OLD.release_reason_note
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Released evidence records are read-only; only acknowledgement fields may be updated.'
          USING ERRCODE = '42501';
      END IF;

      IF OLD.client_acknowledged = true AND COALESCE(NEW.client_acknowledged, false) = false THEN
        RAISE EXCEPTION 'Client release acknowledgements cannot be reversed.'
          USING ERRCODE = '42501';
      END IF;

      NEW.client_acknowledged := true;
      NEW.client_acknowledged_by := v_uid;
      NEW.client_acknowledged_by_name := public.auth_resolve_profile_display_name(v_uid);
      NEW.client_acknowledged_at := now();
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Historical client release records cannot be edited directly; use Correction or Withdrawal.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_evidence_client_release() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. EXTEND WORKFLOW RPCs CLEANLY (NO OVERLOAD AMBIGUITY)
-- ------------------------------------------------------------------------------

-- 3A. submit_internal_evidence (+ optional p_construction_stage)
DROP FUNCTION IF EXISTS public.submit_internal_evidence(uuid, text, text, jsonb, text, uuid, uuid, uuid, text, text, text, text, timestamptz);

CREATE OR REPLACE FUNCTION public.submit_internal_evidence(
  p_project_id uuid,
  p_area_label text,
  p_title text,
  p_media_items jsonb,
  p_evidence_category text DEFAULT 'site_progress',
  p_work_package_id uuid DEFAULT NULL,
  p_area_completion_id uuid DEFAULT NULL,
  p_progress_update_id uuid DEFAULT NULL,
  p_floor_level text DEFAULT NULL,
  p_milestone_label text DEFAULT NULL,
  p_work_activity text DEFAULT NULL,
  p_internal_notes text DEFAULT NULL,
  p_captured_at timestamptz DEFAULT now(),
  p_construction_stage text DEFAULT NULL
)
RETURNS public.project_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.project_evidence%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
    RAISE EXCEPTION 'Active internal staff authentication is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_has_permission_code('evidence.upload', v_uid) THEN
    RAISE EXCEPTION 'You do not hold internal site evidence upload authority.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(p_project_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned to this project.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_area_label, '')) = '' OR trim(COALESCE(p_title, '')) = '' THEN
    RAISE EXCEPTION 'Area label and evidence title are required.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  INSERT INTO public.project_evidence (
    evidence_ref,
    project_id,
    work_package_id,
    area_completion_id,
    progress_update_id,
    area_label,
    floor_level,
    milestone_label,
    work_activity,
    evidence_category,
    construction_stage,
    title,
    internal_notes,
    captured_at,
    media_items,
    submitted_by
  ) VALUES (
    'EVD-TEMP',
    p_project_id,
    p_work_package_id,
    p_area_completion_id,
    p_progress_update_id,
    trim(p_area_label),
    NULLIF(trim(COALESCE(p_floor_level, '')), ''),
    NULLIF(trim(COALESCE(p_milestone_label, '')), ''),
    NULLIF(trim(COALESCE(p_work_activity, '')), ''),
    COALESCE(NULLIF(trim(p_evidence_category), ''), 'site_progress'),
    NULLIF(trim(COALESCE(p_construction_stage, '')), ''),
    trim(p_title),
    NULLIF(trim(COALESCE(p_internal_notes, '')), ''),
    COALESCE(p_captured_at, now()),
    p_media_items,
    v_uid
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_internal_evidence(uuid, text, text, jsonb, text, uuid, uuid, uuid, text, text, text, text, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_internal_evidence(uuid, text, text, jsonb, text, uuid, uuid, uuid, text, text, text, text, timestamptz, text) TO authenticated;

-- 3B. release_verified_evidence_to_client (+ construction_stage, work_date, additional_evidence_ids)
DROP FUNCTION IF EXISTS public.release_verified_evidence_to_client(uuid, uuid, text, text, jsonb, text, uuid[], text, text, text, text);

CREATE OR REPLACE FUNCTION public.release_verified_evidence_to_client(
  p_release_id uuid,
  p_evidence_id uuid,
  p_client_facing_title text,
  p_client_facing_description text,
  p_client_media_items jsonb,
  p_audience_scope text DEFAULT 'all_authorized_clients',
  p_target_contact_ids uuid[] DEFAULT '{}'::uuid[],
  p_area_label text DEFAULT NULL,
  p_floor_level text DEFAULT NULL,
  p_milestone_label text DEFAULT NULL,
  p_work_package_label text DEFAULT NULL,
  p_construction_stage text DEFAULT NULL,
  p_work_date date DEFAULT NULL,
  p_additional_evidence_ids uuid[] DEFAULT '{}'::uuid[]
)
RETURNS public.evidence_client_releases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_rel public.evidence_client_releases%ROWTYPE;
  v_prev_ver integer;
  v_wp_label text;
  v_scope text;
  v_targets uuid[];
  v_extra_ids uuid[];
  v_stage text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_can_release_evidence(v_uid) THEN
    RAISE EXCEPTION 'Only authorised client release personnel may publish evidence to the Client Portal.'
      USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_client_facing_title, '')) = '' OR trim(COALESCE(p_client_facing_description, '')) = '' THEN
    RAISE EXCEPTION 'Client-facing title and description are required.' USING ERRCODE = '22023';
  END IF;

  v_scope := COALESCE(NULLIF(trim(COALESCE(p_audience_scope, '')), ''), 'all_authorized_clients');
  IF v_scope NOT IN ('all_authorized_clients', 'client_and_partner', 'primary_client_only', 'selected_contacts') THEN
    RAISE EXCEPTION 'Invalid client release audience scope.' USING ERRCODE = '22023';
  END IF;

  v_targets := CASE
    WHEN v_scope = 'selected_contacts' THEN COALESCE(p_target_contact_ids, '{}'::uuid[])
    ELSE '{}'::uuid[]
  END;

  SELECT * INTO v_ev FROM public.project_evidence WHERE id = p_evidence_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internal evidence record not found.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_ev.project_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned or globally authorized to release evidence on this project.'
      USING ERRCODE = '42501';
  END IF;

  IF v_ev.submitted_by = v_uid THEN
    RAISE EXCEPTION 'Separation of duties: You cannot release evidence that you uploaded yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF v_ev.workflow_status <> 'qc_verified' THEN
    RAISE EXCEPTION 'Only QC-verified evidence may be released to the Client Portal.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), '{}'::uuid[])
  INTO v_extra_ids
  FROM unnest(COALESCE(p_additional_evidence_ids, '{}'::uuid[])) AS x
  WHERE x IS NOT NULL AND x <> p_evidence_id;

  v_wp_label := NULLIF(trim(COALESCE(p_work_package_label, '')), '');
  IF v_wp_label IS NULL AND v_ev.work_package_id IS NOT NULL THEN
    SELECT NULLIF(
      concat_ws(' — ', NULLIF(trim(COALESCE(pwp.package_code, '')), ''), NULLIF(trim(COALESCE(pwp.title, '')), '')),
      ''
    )
    INTO v_wp_label
    FROM public.project_work_packages pwp
    WHERE pwp.id = v_ev.work_package_id
      AND pwp.project_id = v_ev.project_id
      AND COALESCE(pwp.client_visible, true) = true;
  END IF;

  v_stage := COALESCE(
    NULLIF(trim(COALESCE(p_construction_stage, '')), ''),
    NULLIF(trim(COALESCE(v_ev.construction_stage, '')), ''),
    NULLIF(trim(COALESCE(p_milestone_label, '')), ''),
    NULLIF(trim(COALESCE(v_ev.milestone_label, '')), '')
  );

  SELECT COALESCE(MAX(release_version), 0)
  INTO v_prev_ver
  FROM public.evidence_client_releases
  WHERE evidence_id = p_evidence_id;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  INSERT INTO public.evidence_client_releases (
    id,
    release_ref,
    project_id,
    evidence_id,
    verification_id,
    work_package_id,
    evidence_version,
    release_version,
    release_status,
    is_active_release,
    audience_scope,
    target_contact_ids,
    area_label,
    floor_level,
    milestone_label,
    work_package_label,
    construction_stage,
    work_date,
    additional_evidence_ids,
    client_facing_title,
    client_facing_description,
    client_media_items,
    released_by
  ) VALUES (
    COALESCE(p_release_id, gen_random_uuid()),
    'REL-TEMP',
    v_ev.project_id,
    v_ev.id,
    v_ev.latest_verification_id,
    v_ev.work_package_id,
    v_ev.current_version,
    v_prev_ver + 1,
    'released',
    true,
    v_scope,
    v_targets,
    COALESCE(NULLIF(trim(COALESCE(p_area_label, '')), ''), v_ev.area_label),
    COALESCE(NULLIF(trim(COALESCE(p_floor_level, '')), ''), v_ev.floor_level),
    COALESCE(NULLIF(trim(COALESCE(p_milestone_label, '')), ''), v_ev.milestone_label),
    v_wp_label,
    v_stage,
    COALESCE(p_work_date, v_ev.captured_at::date, current_date),
    v_extra_ids,
    trim(p_client_facing_title),
    trim(p_client_facing_description),
    p_client_media_items,
    v_uid
  )
  RETURNING * INTO v_rel;

  UPDATE public.project_evidence
  SET workflow_status = 'released_to_client',
      latest_release_id = v_rel.id,
      construction_stage = COALESCE(construction_stage, v_stage),
      updated_at = now()
  WHERE id = v_ev.id
     OR (id = ANY(v_extra_ids) AND workflow_status = 'qc_verified');

  RETURN v_rel;
END;
$$;

REVOKE ALL ON FUNCTION public.release_verified_evidence_to_client(uuid, uuid, text, text, jsonb, text, uuid[], text, text, text, text, text, date, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_verified_evidence_to_client(uuid, uuid, text, text, jsonb, text, uuid[], text, text, text, text, text, date, uuid[]) TO authenticated;

-- 3C. correct_or_withdraw_evidence_release (+ construction_stage, work_date, bundled release status sync)
DROP FUNCTION IF EXISTS public.correct_or_withdraw_evidence_release(uuid, text, text, uuid, text, text, jsonb, text, uuid[]);

CREATE OR REPLACE FUNCTION public.correct_or_withdraw_evidence_release(
  p_prior_release_id uuid,
  p_action text, -- 'corrected' | 'withdrawn'
  p_reason_note text,
  p_new_release_id uuid DEFAULT NULL,
  p_client_facing_title text DEFAULT NULL,
  p_client_facing_description text DEFAULT NULL,
  p_client_media_items jsonb DEFAULT NULL,
  p_audience_scope text DEFAULT NULL,
  p_target_contact_ids uuid[] DEFAULT NULL,
  p_construction_stage text DEFAULT NULL,
  p_work_date date DEFAULT NULL
)
RETURNS public.evidence_client_releases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.evidence_client_releases%ROWTYPE;
  v_ev public.project_evidence%ROWTYPE;
  v_new public.evidence_client_releases%ROWTYPE;
  v_prev_ver integer;
  v_scope text;
  v_targets uuid[];
BEGIN
  IF v_uid IS NULL OR NOT public.auth_can_release_evidence(v_uid) THEN
    RAISE EXCEPTION 'Only authorised release personnel may correct or withdraw released client evidence.'
      USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('corrected', 'withdrawn') THEN
    RAISE EXCEPTION 'Action must be corrected or withdrawn.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_reason_note, '')) = '' THEN
    RAISE EXCEPTION 'An audit reason note is mandatory for corrections and withdrawals.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_old
  FROM public.evidence_client_releases
  WHERE id = p_prior_release_id
  FOR UPDATE;

  IF NOT FOUND OR v_old.is_active_release = false OR v_old.release_status NOT IN ('released', 'corrected') THEN
    RAISE EXCEPTION 'Only active released items may be corrected or withdrawn.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_old.project_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned or globally authorized to modify client releases on this project.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ev
  FROM public.project_evidence
  WHERE id = v_old.evidence_id;

  IF FOUND AND v_ev.submitted_by = v_uid THEN
    RAISE EXCEPTION 'Separation of duties: You cannot alter client releases for evidence you uploaded yourself.'
      USING ERRCODE = '42501';
  END IF;

  v_scope := COALESCE(NULLIF(trim(COALESCE(p_audience_scope, '')), ''), v_old.audience_scope);
  IF v_scope NOT IN ('all_authorized_clients', 'client_and_partner', 'primary_client_only', 'selected_contacts') THEN
    RAISE EXCEPTION 'Invalid client release audience scope.' USING ERRCODE = '22023';
  END IF;

  v_targets := CASE
    WHEN v_scope = 'selected_contacts' THEN COALESCE(p_target_contact_ids, v_old.target_contact_ids, '{}'::uuid[])
    ELSE '{}'::uuid[]
  END;

  SELECT COALESCE(MAX(release_version), 0)
  INTO v_prev_ver
  FROM public.evidence_client_releases
  WHERE evidence_id = v_old.evidence_id;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  INSERT INTO public.evidence_client_releases (
    id,
    release_ref,
    project_id,
    evidence_id,
    verification_id,
    work_package_id,
    evidence_version,
    release_version,
    parent_release_id,
    release_status,
    is_active_release,
    audience_scope,
    target_contact_ids,
    area_label,
    floor_level,
    milestone_label,
    work_package_label,
    construction_stage,
    work_date,
    additional_evidence_ids,
    client_facing_title,
    client_facing_description,
    client_media_items,
    released_by,
    release_reason_note
  ) VALUES (
    COALESCE(p_new_release_id, gen_random_uuid()),
    'REL-TEMP',
    v_old.project_id,
    v_old.evidence_id,
    v_old.verification_id,
    v_old.work_package_id,
    v_old.evidence_version,
    v_prev_ver + 1,
    v_old.id,
    p_action,
    CASE WHEN p_action = 'corrected' THEN true ELSE false END,
    v_scope,
    v_targets,
    v_old.area_label,
    v_old.floor_level,
    v_old.milestone_label,
    v_old.work_package_label,
    COALESCE(NULLIF(trim(COALESCE(p_construction_stage, '')), ''), v_old.construction_stage),
    COALESCE(p_work_date, v_old.work_date),
    CASE WHEN p_action = 'withdrawn' THEN '{}'::uuid[] ELSE COALESCE(v_old.additional_evidence_ids, '{}'::uuid[]) END,
    COALESCE(NULLIF(trim(COALESCE(p_client_facing_title, '')), ''), v_old.client_facing_title),
    COALESCE(NULLIF(trim(COALESCE(p_client_facing_description, '')), ''), v_old.client_facing_description),
    CASE
      WHEN p_action = 'withdrawn' THEN '[]'::jsonb
      ELSE COALESCE(p_client_media_items, v_old.client_media_items)
    END,
    v_uid,
    trim(p_reason_note)
  )
  RETURNING * INTO v_new;

  UPDATE public.evidence_client_releases
  SET is_active_release = false,
      superseded_at = now(),
      superseded_by_release_id = v_new.id
  WHERE id = v_old.id;

  UPDATE public.project_evidence
  SET workflow_status = CASE WHEN p_action = 'withdrawn' THEN 'withdrawn_from_client' ELSE 'released_to_client' END,
      latest_release_id = v_new.id,
      updated_at = now()
  WHERE id = v_old.evidence_id
     OR (id = ANY(COALESCE(v_old.additional_evidence_ids, '{}'::uuid[])) AND latest_release_id = v_old.id);

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.correct_or_withdraw_evidence_release(uuid, text, text, uuid, text, text, jsonb, text, uuid[], text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.correct_or_withdraw_evidence_release(uuid, text, text, uuid, text, text, jsonb, text, uuid[], text, date) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. REGISTER EVIDENCE & RELEASE TABLES IN supabase_realtime PUBLICATION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'project_evidence',
      'evidence_verification_records',
      'evidence_client_releases',
      'client_submitted_evidence'
    ] LOOP
      IF to_regclass('public.' || v_table) IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = v_table
         )
      THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

COMMIT;
