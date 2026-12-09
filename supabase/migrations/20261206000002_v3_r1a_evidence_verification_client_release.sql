-- ==============================================================================
-- DAVEJOE INTERIORS — DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261206000002_v3_r1a_evidence_verification_client_release.sql
--
-- INTERNAL EVIDENCE, TECHNICAL/QC VERIFICATION & AUTHORISED CLIENT RELEASE
--
-- Governing Business Rule:
--   "Uploaded does not mean verified.
--    Verified does not mean released.
--    Released does not mean client-approved."
--
-- Guarantees:
--   1. Dedicated private internal storage bucket ('internal-site-evidence')
--      that categorically denies client sessions at Storage RLS level.
--   2. Dedicated private client-released bucket ('released-client-evidence')
--      whose Storage SELECT is bound to active, non-withdrawn release records
--      and audience-scoped client project authorization.
--   3. Separation of duties: uploaders CANNOT verify or release their own
--      submissions even when holding multiple roles.
--   4. Append-only QC verification records and append-only client release
--      history (corrections and withdrawals create new auditable records).
--   5. Client-submitted evidence & concerns integrate cleanly with
--      client_requests_complaints and subsequent_damage_incidents, with strict
--      confidential vault routing and universal subject conflict-of-interest
--      exclusion.
--   6. Centralized real-time notifications via public.notifications helpers.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE GRANULAR PERMISSIONS
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_perm RECORD;
BEGIN
  FOR v_perm IN
    SELECT * FROM (VALUES
      ('Upload Internal Site Evidence', 'evidence.upload', 'evidence', 'upload', 'Upload unverified internal site photos, videos, and documents'),
      ('Perform QC Verification on Evidence', 'evidence.qc_verify', 'evidence', 'qc_verify', 'Inspect, verify, reject, or request corrective evidence for internal site uploads'),
      ('Release Verified Evidence to Client', 'evidence.release', 'evidence', 'release', 'Publish, correct, or withdraw QC-verified evidence to the Client Portal'),
      ('Review Client-Submitted Evidence', 'evidence.review_client_submissions', 'evidence', 'review_client_submissions', 'Triage, review, and resolve client-submitted concerns and supporting evidence')
    ) AS t(name, code, module, action, description)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.permissions
      WHERE code = v_perm.code
         OR lower(name) = lower(v_perm.name)
         OR (module = v_perm.module AND action = v_perm.action)
    ) THEN
      INSERT INTO public.permissions (name, code, module, action, description)
      VALUES (v_perm.name, v_perm.code, v_perm.module, v_perm.action, v_perm.description);
    END IF;
  END LOOP;
END $$;

-- Management & Executive Director receive all 4 evidence governance permissions
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(r.slug) IN ('management', 'executive_director')
  AND p.code IN (
    'evidence.upload',
    'evidence.qc_verify',
    'evidence.release',
    'evidence.review_client_submissions'
  )
ON CONFLICT DO NOTHING;

-- Admin receives upload, release, and client-submission review (not Technical QC unless assigned technical)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(r.slug) = 'admin'
  AND p.code IN (
    'evidence.upload',
    'evidence.release',
    'evidence.review_client_submissions'
  )
ON CONFLICT DO NOTHING;

-- Technical / QC receives upload, QC verification, and client-submission technical review (NO client release)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(r.slug) = 'technical'
  AND p.code IN (
    'evidence.upload',
    'evidence.qc_verify',
    'evidence.review_client_submissions'
  )
ON CONFLICT DO NOTHING;

-- Site Supervisor receives internal upload ONLY (NEVER QC verify, NEVER client release)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(r.slug) = 'supervisor'
  AND p.code IN ('evidence.upload')
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. AUTHORITY & PERMISSION HELPER FUNCTIONS (HARDENED AGAINST CROSS-USER PROBING)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_has_permission_code(
  p_permission_code text,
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
  IF v_uid IS NULL OR NULLIF(trim(COALESCE(p_permission_code, '')), '') IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ur.user_id = v_uid
      AND perm.code = p_permission_code
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_user_has_role(
  p_role_slug text,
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
  IF v_uid IS NULL OR NULLIF(trim(COALESCE(p_role_slug, '')), '') IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid
      AND (
        lower(r.slug) = lower(p_role_slug)
        OR lower(r.name) = lower(p_role_slug)
      )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_verify_evidence(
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
    public.auth_is_leadership(v_uid)
    OR public.auth_user_has_role('technical', v_uid)
    OR public.auth_has_permission_code('evidence.qc_verify', v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_release_evidence(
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
    public.auth_is_portal_manager(v_uid)
    OR public.auth_has_permission_code('evidence.release', v_uid)
  );
END;
$$;

-- Internal-only target-user authority helpers (NEVER callable directly via RPC by anon/authenticated)
CREATE OR REPLACE FUNCTION public.internal_user_is_portal_manager(
  p_target_user_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT COALESCE(
    p_target_user_id IS NOT NULL
    AND public.auth_is_active(p_target_user_id)
    AND public.auth_is_internal_staff(p_target_user_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_target_user_id
        AND lower(r.slug) IN ('management', 'executive_director', 'admin')
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.internal_user_can_review_client_submissions(
  p_target_user_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT COALESCE(
    p_target_user_id IS NOT NULL
    AND public.auth_is_active(p_target_user_id)
    AND public.auth_is_internal_staff(p_target_user_id)
    AND (
      EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = p_target_user_id
          AND lower(r.slug) IN ('management', 'executive_director', 'admin', 'technical')
      )
      OR EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.role_permissions rp ON rp.role_id = ur.role_id
        JOIN public.permissions perm ON perm.id = rp.permission_id
        WHERE ur.user_id = p_target_user_id
          AND perm.code IN ('evidence.review_client_submissions', 'evidence.qc_verify')
      )
    ),
    false
  );
$$;

-- Project-scoped QC verification & storage path helpers (Technical/QC restricted to assigned projects;
-- Management, Executive Director & Admin retain global oversight via auth_is_portal_manager).
CREATE OR REPLACE FUNCTION public.auth_can_verify_project_evidence(
  p_project_id uuid,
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
  IF v_uid IS NULL OR p_project_id IS NULL THEN
    RETURN false;
  END IF;

  IF NOT public.auth_can_verify_evidence(v_uid) THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_is_leadership(v_uid)
    OR public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(p_project_id, v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_read_internal_evidence_object(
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
  v_parts text[];
  v_project_id uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR p_object_name IS NULL
     OR trim(p_object_name) = ''
     OR left(p_object_name, 1) = '/'
     OR position('..' in p_object_name) > 0
     OR p_object_name ~* '^(https?:|data:|blob:|file:|javascript:)'
  THEN
    RETURN false;
  END IF;

  IF NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');
  IF COALESCE(array_length(v_parts, 1), 0) < 3
     OR v_parts[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR v_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN
    RETURN false;
  END IF;

  v_project_id := v_parts[1]::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.projects pr WHERE pr.id = v_project_id) THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_project_id, v_uid)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auth_can_insert_internal_evidence_object(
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
  v_parts text[];
  v_project_id uuid;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL
     OR p_object_name IS NULL
     OR trim(p_object_name) = ''
     OR left(p_object_name, 1) = '/'
     OR position('..' in p_object_name) > 0
     OR p_object_name ~* '^(https?:|data:|blob:|file:|javascript:)'
  THEN
    RETURN false;
  END IF;

  IF NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');
  IF COALESCE(array_length(v_parts, 1), 0) < 3
     OR v_parts[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR v_parts[2] IS DISTINCT FROM v_uid::text
  THEN
    RETURN false;
  END IF;

  v_project_id := v_parts[1]::uuid;
  IF NOT EXISTS (SELECT 1 FROM public.projects pr WHERE pr.id = v_project_id) THEN
    RETURN false;
  END IF;

  RETURN (
    public.auth_is_portal_manager(v_uid)
    OR (
      public.auth_is_assigned_to_project(v_project_id, v_uid)
      AND (
        public.auth_has_permission_code('evidence.upload', v_uid)
        OR public.auth_user_has_role('supervisor', v_uid)
        OR public.auth_user_has_role('technical', v_uid)
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_permission_code(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_user_has_role(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_can_verify_evidence(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_can_verify_project_evidence(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auth_can_release_evidence(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_can_read_internal_evidence_object(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.auth_can_insert_internal_evidence_object(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.internal_user_is_portal_manager(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.internal_user_can_review_client_submissions(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.auth_has_permission_code(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_user_has_role(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_verify_evidence(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_verify_project_evidence(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_release_evidence(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_read_internal_evidence_object(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_insert_internal_evidence_object(text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. TABLE 1: INTERNAL SITE EVIDENCE REGISTER (PRIVATE TO STAFF ONLY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  area_completion_id uuid REFERENCES public.project_area_completions(id) ON DELETE SET NULL,
  progress_update_id uuid REFERENCES public.project_progress_updates(id) ON DELETE SET NULL,
  area_label text NOT NULL,
  floor_level text,
  milestone_label text,
  work_activity text,
  evidence_category text NOT NULL DEFAULT 'site_progress'
    CHECK (evidence_category IN (
      'site_progress',
      'prework_substrate',
      'surface_preparation',
      'installation_finish',
      'quality_checkpoint',
      'snag_rectification',
      'completion_handover',
      'material_delivery',
      'site_condition'
    )),
  title text NOT NULL,
  internal_notes text,
  captured_at timestamptz NOT NULL DEFAULT now(),
  media_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  submitted_by_name text,
  submitted_by_role text,
  workflow_status text NOT NULL DEFAULT 'internal_pending_verification'
    CHECK (workflow_status IN (
      'internal_pending_verification',
      'qc_verified',
      'qc_rejected',
      'additional_evidence_requested',
      'corrective_work_requested',
      'released_to_client',
      'withdrawn_from_client',
      'archived'
    )),
  current_version integer NOT NULL DEFAULT 1,
  latest_verification_id uuid,
  latest_release_id uuid,
  resubmission_notes text,
  resubmitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_evidence_project_status
  ON public.project_evidence (project_id, workflow_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_evidence_submitter
  ON public.project_evidence (submitted_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_evidence_work_package
  ON public.project_evidence (work_package_id)
  WHERE work_package_id IS NOT NULL;

REVOKE ALL ON TABLE public.project_evidence FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_evidence TO authenticated;
ALTER TABLE public.project_evidence ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 4. TABLE 2: QC / TECHNICAL VERIFICATION RECORDS (APPEND-ONLY INTERNAL AUDIT)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evidence_verification_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_ref text NOT NULL UNIQUE,
  evidence_id uuid NOT NULL REFERENCES public.project_evidence(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  evidence_version integer NOT NULL DEFAULT 1,
  decision text NOT NULL
    CHECK (decision IN (
      'verified',
      'rejected',
      'additional_evidence_requested',
      'corrective_work_requested'
    )),
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewer_name text,
  reviewer_role text,
  qc_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  findings_summary text NOT NULL,
  corrective_instructions text,
  linked_inspection_id uuid REFERENCES public.technical_inspections(id) ON DELETE SET NULL,
  inspection_reference text,
  supporting_attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evidence_verif_evidence
  ON public.evidence_verification_records (evidence_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_evidence_verif_project
  ON public.evidence_verification_records (project_id, decision, created_at DESC);

REVOKE ALL ON TABLE public.evidence_verification_records FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.evidence_verification_records TO authenticated;
ALTER TABLE public.evidence_verification_records ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 5. TABLE 3: AUTHORISED CLIENT RELEASES (AUDITABLE, VERSIONED, NON-OVERWRITING)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.evidence_client_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  evidence_id uuid NOT NULL REFERENCES public.project_evidence(id) ON DELETE RESTRICT,
  verification_id uuid REFERENCES public.evidence_verification_records(id) ON DELETE RESTRICT,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  evidence_version integer NOT NULL DEFAULT 1,
  release_version integer NOT NULL DEFAULT 1,
  parent_release_id uuid REFERENCES public.evidence_client_releases(id) ON DELETE RESTRICT,
  superseded_by_release_id uuid REFERENCES public.evidence_client_releases(id) ON DELETE SET NULL,
  superseded_at timestamptz,
  release_status text NOT NULL
    CHECK (release_status IN (
      'released',
      'corrected',
      'withdrawn',
      'returned_for_clarification',
      'rejected_for_release'
    )),
  is_active_release boolean NOT NULL DEFAULT true,
  audience_scope text NOT NULL DEFAULT 'all_authorized_clients'
    CHECK (audience_scope IN (
      'all_authorized_clients',
      'client_and_partner',
      'primary_client_only',
      'selected_contacts'
    )),
  target_contact_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  area_label text NOT NULL,
  floor_level text,
  milestone_label text,
  work_package_label text,
  client_facing_title text NOT NULL,
  client_facing_description text NOT NULL,
  client_media_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  released_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  released_by_name text,
  released_by_role text,
  released_at timestamptz NOT NULL DEFAULT now(),
  release_reason_note text,
  client_acknowledged boolean NOT NULL DEFAULT false,
  client_acknowledged_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  client_acknowledged_by_name text,
  client_acknowledged_at timestamptz,
  client_acknowledgement_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evidence_releases_project_active
  ON public.evidence_client_releases (project_id, is_active_release, release_status, released_at DESC);
CREATE INDEX IF NOT EXISTS idx_evidence_releases_evidence
  ON public.evidence_client_releases (evidence_id, release_version DESC);
CREATE INDEX IF NOT EXISTS idx_evidence_releases_work_package
  ON public.evidence_client_releases (work_package_id)
  WHERE work_package_id IS NOT NULL;

REVOKE ALL ON TABLE public.evidence_client_releases FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.evidence_client_releases TO authenticated;
GRANT UPDATE (client_acknowledged, client_acknowledgement_note) ON TABLE public.evidence_client_releases TO authenticated;
ALTER TABLE public.evidence_client_releases ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 6. TABLE 4: CLIENT-SUBMITTED EVIDENCE & CONCERNS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_submitted_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_ref text NOT NULL UNIQUE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  work_package_id uuid REFERENCES public.project_work_packages(id) ON DELETE SET NULL,
  area_label text NOT NULL,
  floor_level text,
  category text NOT NULL DEFAULT 'site_concern'
    CHECK (category IN (
      'site_concern',
      'workmanship_issue',
      'material_issue',
      'defect_snag',
      'damage_report',
      'clarification_request',
      'confidential_complaint',
      'supporting_evidence'
    )),
  title text NOT NULL,
  description text NOT NULL,
  urgency text NOT NULL DEFAULT 'normal'
    CHECK (urgency IN ('low', 'normal', 'high', 'urgent')),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_confidential boolean NOT NULL DEFAULT false,
  subject_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  subject_description text,
  submitted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  submitted_by_contact_id uuid REFERENCES public.client_contacts(id) ON DELETE SET NULL,
  submitted_by_name text,
  workflow_status text NOT NULL DEFAULT 'client_submitted'
    CHECK (workflow_status IN (
      'client_submitted',
      'received',
      'under_internal_review',
      'technical_review',
      'clarification_requested',
      'action_required',
      'resolved',
      'closed'
    )),
  assigned_reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_reviewer_name text,
  internal_review_notes text,
  client_response_note text,
  resolution_summary text,
  related_request_id uuid REFERENCES public.client_requests_complaints(id) ON DELETE SET NULL,
  related_incident_id uuid REFERENCES public.subsequent_damage_incidents(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_sub_evidence_project_status
  ON public.client_submitted_evidence (project_id, workflow_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_sub_evidence_submitter
  ON public.client_submitted_evidence (submitted_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_sub_evidence_subject
  ON public.client_submitted_evidence (subject_user_id)
  WHERE subject_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_client_sub_evidence_work_package
  ON public.client_submitted_evidence (work_package_id)
  WHERE work_package_id IS NOT NULL;

REVOKE ALL ON TABLE public.client_submitted_evidence FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.client_submitted_evidence TO authenticated;
ALTER TABLE public.client_submitted_evidence ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 7. CLIENT RELEASE AUDIENCE HELPER + CONFIDENTIAL STORAGE READER UPDATE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_client_can_view_release(
  p_release_id uuid,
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
  v_rel public.evidence_client_releases%ROWTYPE;
  v_contact record;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  IF v_uid IS NULL OR p_release_id IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN false;
  END IF;

  SELECT *
  INTO v_rel
  FROM public.evidence_client_releases
  WHERE id = p_release_id
  LIMIT 1;

  IF NOT FOUND
     OR v_rel.is_active_release = false
     OR v_rel.release_status NOT IN ('released', 'corrected')
  THEN
    RETURN false;
  END IF;

  IF NOT public.auth_client_has_project_access(v_rel.project_id, NULL, v_uid) THEN
    RETURN false;
  END IF;

  SELECT
    cc.id AS contact_id,
    cc.is_primary_contact,
    COALESCE(cpa.authority_level, cc.authority_level, 1) AS authority_level,
    lower(COALESCE(cpa.party_role, cc.party_role, 'owner')) AS party_role
  INTO v_contact
  FROM public.client_project_access cpa
  JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
  JOIN public.clients c ON c.id = cpa.client_id
  WHERE cpa.project_id = v_rel.project_id
    AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
    AND cpa.is_active = true
    AND cpa.revoked_at IS NULL
    AND cc.is_active = true
    AND COALESCE(c.portal_enabled, true) = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- 'client_and_partner' includes all authorized client contacts AND contractor/partner contacts
  IF v_rel.audience_scope = 'client_and_partner' THEN
    RETURN true;
  END IF;

  -- 'all_authorized_clients' includes client-side contacts only (excludes contractor/subcontractor partner roles)
  IF v_rel.audience_scope = 'all_authorized_clients' THEN
    RETURN (v_contact.party_role NOT IN ('main_contractor', 'subcontractor'));
  END IF;

  IF v_rel.audience_scope = 'primary_client_only' THEN
    RETURN (
      COALESCE(v_contact.is_primary_contact, false) = true
      OR COALESCE(v_contact.authority_level, 1) >= 3
      OR v_contact.party_role IN ('owner', 'diaspora_owner', 'corporate_client')
    );
  END IF;

  IF v_rel.audience_scope = 'selected_contacts' THEN
    RETURN (v_contact.contact_id = ANY(COALESCE(v_rel.target_contact_ids, '{}'::uuid[])));
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.auth_client_can_view_release(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_client_can_view_release(uuid, uuid) TO authenticated;

-- Helper verifying whether an object in 'released-client-evidence' is linked to
-- an active non-withdrawn release record readable by the caller.
-- Expected path format: <project_id>/<release_id>/<filename>
CREATE OR REPLACE FUNCTION public.auth_can_read_released_evidence_object(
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
  v_parts text[];
  v_project_id uuid;
  v_release_id uuid;
BEGIN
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

  v_parts := string_to_array(p_object_name, '/');
  IF COALESCE(array_length(v_parts, 1), 0) < 3
     OR v_parts[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR v_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN
    RETURN false;
  END IF;

  v_project_id := v_parts[1]::uuid;
  v_release_id := v_parts[2]::uuid;

  -- Management, Executive Director & Admin retain global oversight; all other internal staff (including Technical/QC & Supervisors) require active assignment to v_project_id
  IF public.auth_is_internal_staff(v_uid) THEN
    IF NOT EXISTS (SELECT 1 FROM public.projects pr WHERE pr.id = v_project_id) THEN
      RETURN false;
    END IF;
    RETURN (
      public.auth_is_portal_manager(v_uid)
      OR public.auth_is_assigned_to_project(v_project_id, v_uid)
    );
  END IF;

  -- Clients may ONLY read when an active, non-withdrawn release explicitly references this object
  RETURN EXISTS (
    SELECT 1
    FROM public.evidence_client_releases ecr
    WHERE ecr.id = v_release_id
      AND ecr.project_id = v_project_id
      AND ecr.is_active_release = true
      AND ecr.release_status IN ('released', 'corrected')
      AND jsonb_typeof(COALESCE(ecr.client_media_items, '[]'::jsonb)) = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(ecr.client_media_items) elem
        WHERE elem->>'bucket_id' = 'released-client-evidence'
          AND elem->>'storage_path' = p_object_name
      )
      AND public.auth_client_can_view_release(ecr.id, v_uid)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_read_released_evidence_object(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_can_read_released_evidence_object(text, uuid) TO authenticated;

-- Extend auth_can_read_confidential_evidence to also cover confidential client_submitted_evidence
-- while keeping absolute subject-exclusion FIRST across ALL three confidential sources.
CREATE OR REPLACE FUNCTION public.auth_can_read_confidential_evidence(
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

  -- 1. ABSOLUTE CONFLICT-OF-INTEREST WALL (FIRST, BEFORE EVERY BRANCH)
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
  ) OR EXISTS (
    SELECT 1
    FROM public.client_submitted_evidence cse
    WHERE cse.subject_user_id = v_uid
      AND jsonb_typeof(COALESCE(cse.attachments, '[]'::jsonb)) = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(cse.attachments) elem
        WHERE elem->>'storage_path' = p_object_name
      )
  )
  INTO v_is_subject;

  IF v_is_subject THEN
    RETURN false;
  END IF;

  -- 2. CONFIDENTIAL CLIENT REQUESTS / COMPLAINTS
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

  -- 3. CONFIDENTIAL CLIENT-SUBMITTED EVIDENCE
  IF EXISTS (
    SELECT 1
    FROM public.client_submitted_evidence cse
    WHERE cse.is_confidential = true
      AND (cse.subject_user_id IS NULL OR cse.subject_user_id <> v_uid)
      AND jsonb_typeof(COALESCE(cse.attachments, '[]'::jsonb)) = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(cse.attachments) elem
        WHERE elem->>'bucket_id' = 'confidential-case-evidence'
          AND elem->>'storage_path' = p_object_name
      )
      AND (
        public.auth_is_leadership(v_uid)
        OR (
          public.auth_is_internal_staff(v_uid)
          AND cse.assigned_reviewer_id = v_uid
        )
        OR (
          cse.submitted_by = v_uid
          AND public.auth_client_has_project_access(cse.project_id, NULL, v_uid)
        )
      )
  ) THEN
    RETURN true;
  END IF;

  -- 4. WORKER CONDUCT DISCLOSURES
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

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_read_confidential_evidence(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auth_can_read_confidential_evidence(text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. ROW-LEVEL SECURITY POLICIES (FAIL-CLOSED, STRICT SEPARATION)
-- ------------------------------------------------------------------------------

-- 8A. project_evidence: INTERNAL STAFF ONLY (Clients have ZERO SELECT/WRITE access)
-- Technical/QC & Site Supervisors are strictly project-scoped; Management/Executive/Admin retain global oversight.
DROP POLICY IF EXISTS "project_evidence_staff_select" ON public.project_evidence;
CREATE POLICY "project_evidence_staff_select" ON public.project_evidence
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "project_evidence_staff_insert" ON public.project_evidence;
CREATE POLICY "project_evidence_staff_insert" ON public.project_evidence
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND submitted_by = auth.uid()
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR (
        public.auth_is_assigned_to_project(project_id, auth.uid())
        AND (
          public.auth_user_has_role('supervisor', auth.uid())
          OR public.auth_user_has_role('technical', auth.uid())
          OR public.auth_has_permission_code('evidence.upload', auth.uid())
        )
      )
    )
  );

DROP POLICY IF EXISTS "project_evidence_staff_update" ON public.project_evidence;
CREATE POLICY "project_evidence_staff_update" ON public.project_evidence
  FOR UPDATE TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_can_verify_project_evidence(project_id, auth.uid())
      OR (
        submitted_by = auth.uid()
        AND public.auth_is_assigned_to_project(project_id, auth.uid())
        AND (
          public.auth_user_has_role('supervisor', auth.uid())
          OR public.auth_user_has_role('technical', auth.uid())
          OR public.auth_has_permission_code('evidence.upload', auth.uid())
        )
      )
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_can_verify_project_evidence(project_id, auth.uid())
      OR (
        submitted_by = auth.uid()
        AND public.auth_is_assigned_to_project(project_id, auth.uid())
        AND (
          public.auth_user_has_role('supervisor', auth.uid())
          OR public.auth_user_has_role('technical', auth.uid())
          OR public.auth_has_permission_code('evidence.upload', auth.uid())
        )
      )
    )
  );

-- 8B. evidence_verification_records: INTERNAL STAFF ONLY, APPEND-ONLY, PROJECT-SCOPED FOR TECHNICAL/QC
DROP POLICY IF EXISTS "evidence_verification_staff_select" ON public.evidence_verification_records;
CREATE POLICY "evidence_verification_staff_select" ON public.evidence_verification_records
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "evidence_verification_qc_insert" ON public.evidence_verification_records;
CREATE POLICY "evidence_verification_qc_insert" ON public.evidence_verification_records
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_can_verify_project_evidence(project_id, auth.uid())
    AND reviewer_id = auth.uid()
  );

-- 8C. evidence_client_releases: CLIENTS SEE ACTIVE NON-WITHDRAWN AUDIENCE-MATCHED RELEASES ONLY
-- Technical/QC staff see releases ONLY on currently assigned projects; Management/Executive/Admin retain global oversight.
DROP POLICY IF EXISTS "evidence_client_releases_select" ON public.evidence_client_releases;
CREATE POLICY "evidence_client_releases_select" ON public.evidence_client_releases
  FOR SELECT TO authenticated
  USING (
    (
      public.auth_is_active(auth.uid())
      AND public.auth_is_internal_staff(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR (
      is_active_release = true
      AND release_status IN ('released', 'corrected')
      AND public.auth_client_can_view_release(id, auth.uid())
    )
  );

DROP POLICY IF EXISTS "evidence_client_releases_officer_insert" ON public.evidence_client_releases;
CREATE POLICY "evidence_client_releases_officer_insert" ON public.evidence_client_releases
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_can_release_evidence(auth.uid())
    AND released_by = auth.uid()
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR public.auth_is_assigned_to_project(project_id, auth.uid())
    )
  );

-- Client UPDATEs are restricted strictly to acknowledgement on active audience-matched releases
-- (paired with column-level UPDATE grant on client_acknowledged & client_acknowledgement_note
-- and full-column immutability checks inside trg_guard_evidence_client_release).
DROP POLICY IF EXISTS "evidence_client_releases_update" ON public.evidence_client_releases;
CREATE POLICY "evidence_client_releases_update" ON public.evidence_client_releases
  FOR UPDATE TO authenticated
  USING (
    (
      public.auth_can_release_evidence(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR (
      public.auth_is_active(auth.uid())
      AND NOT public.auth_is_internal_staff(auth.uid())
      AND is_active_release = true
      AND release_status IN ('released', 'corrected')
      AND public.auth_client_can_view_release(id, auth.uid())
      AND (
        public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_variations', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_quotations', auth.uid())
      )
    )
  )
  WITH CHECK (
    (
      public.auth_can_release_evidence(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
    )
    OR (
      public.auth_is_active(auth.uid())
      AND NOT public.auth_is_internal_staff(auth.uid())
      AND is_active_release = true
      AND release_status IN ('released', 'corrected')
      AND client_acknowledged = true
      AND public.auth_client_can_view_release(id, auth.uid())
      AND (
        public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_variations', auth.uid())
        OR public.auth_client_has_project_access(project_id, 'approve_quotations', auth.uid())
      )
    )
  );

-- 8D. client_submitted_evidence: UNIVERSAL SUBJECT EXCLUSION + CONFIDENTIAL LEADERSHIP ISOLATION + PROJECT-SCOPED TECHNICAL REVIEW
DROP POLICY IF EXISTS "client_submitted_evidence_select" ON public.client_submitted_evidence;
CREATE POLICY "client_submitted_evidence_select" ON public.client_submitted_evidence
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
    AND (
      CASE
        WHEN is_confidential = true THEN
          public.auth_is_leadership(auth.uid())
          OR (public.auth_is_internal_staff(auth.uid()) AND assigned_reviewer_id = auth.uid())
          OR (submitted_by = auth.uid() AND public.auth_client_has_project_access(project_id, NULL, auth.uid()))
        ELSE
          public.auth_client_has_project_access(project_id, NULL, auth.uid())
          OR (
            public.auth_is_internal_staff(auth.uid())
            AND (
              public.auth_is_portal_manager(auth.uid())
              OR public.auth_is_assigned_to_project(project_id, auth.uid())
            )
          )
      END
    )
  );

DROP POLICY IF EXISTS "client_submitted_evidence_insert" ON public.client_submitted_evidence;
CREATE POLICY "client_submitted_evidence_insert" ON public.client_submitted_evidence
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND submitted_by = auth.uid()
    AND public.auth_client_has_project_access(project_id, 'submit_requests_complaints', auth.uid())
  );

-- Direct UPDATEs on client_submitted_evidence are restricted exclusively to authorized internal staff.
-- Clients MUST submit clarification responses via public.reply_client_evidence_submission() RPC.
DROP POLICY IF EXISTS "client_submitted_evidence_update" ON public.client_submitted_evidence;
CREATE POLICY "client_submitted_evidence_update" ON public.client_submitted_evidence
  FOR UPDATE TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
    AND (
      CASE
        WHEN is_confidential = true THEN
          public.auth_is_leadership(auth.uid())
          OR assigned_reviewer_id = auth.uid()
        ELSE
          public.auth_is_portal_manager(auth.uid())
          OR (
            public.auth_is_assigned_to_project(project_id, auth.uid())
            AND (
              public.auth_can_verify_evidence(auth.uid())
              OR public.auth_has_permission_code('evidence.review_client_submissions', auth.uid())
              OR assigned_reviewer_id = auth.uid()
            )
          )
      END
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_is_internal_staff(auth.uid())
    AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())
    AND (
      CASE
        WHEN is_confidential = true THEN
          public.auth_is_leadership(auth.uid())
          OR assigned_reviewer_id = auth.uid()
        ELSE
          public.auth_is_portal_manager(auth.uid())
          OR (
            public.auth_is_assigned_to_project(project_id, auth.uid())
            AND (
              public.auth_can_verify_evidence(auth.uid())
              OR public.auth_has_permission_code('evidence.review_client_submissions', auth.uid())
              OR assigned_reviewer_id = auth.uid()
            )
          )
      END
    )
  );

-- ------------------------------------------------------------------------------
-- 9. SERVER-SIDE STATE, SEPARATION OF DUTIES & IMMUTABILITY TRIGGERS
-- ------------------------------------------------------------------------------

-- 9A. project_evidence BEFORE INSERT/UPDATE guard
CREATE OR REPLACE FUNCTION public.trg_guard_project_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_path text;
  v_parts text[];
  v_role text;
  v_via_rpc text := current_setting('davejoe.evidence_rpc', true);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN
      IF NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
        RAISE EXCEPTION 'Only active internal staff may submit internal project evidence.'
          USING ERRCODE = '42501';
      END IF;
      IF NOT (
        public.auth_is_portal_manager(v_uid)
        OR public.auth_has_permission_code('evidence.upload', v_uid)
        OR public.auth_user_has_role('supervisor', v_uid)
        OR public.auth_user_has_role('technical', v_uid)
      ) THEN
        RAISE EXCEPTION 'You do not hold internal site evidence upload authority.'
          USING ERRCODE = '42501';
      END IF;
      IF NOT (
        public.auth_is_portal_manager(v_uid)
        OR public.auth_is_assigned_to_project(NEW.project_id, v_uid)
      ) THEN
        RAISE EXCEPTION 'You are not assigned to this project.'
          USING ERRCODE = '42501';
      END IF;
      NEW.submitted_by := v_uid;
      NEW.submitted_by_name := public.auth_resolve_profile_display_name(v_uid);
      SELECT r.slug INTO v_role
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_uid
      LIMIT 1;
      NEW.submitted_by_role := COALESCE(v_role, 'staff');
    END IF;

    -- Validate media_items strictly belong to internal-site-evidence private bucket
    IF jsonb_typeof(COALESCE(NEW.media_items, '[]'::jsonb)) <> 'array'
       OR jsonb_array_length(COALESCE(NEW.media_items, '[]'::jsonb)) = 0
    THEN
      RAISE EXCEPTION 'At least one internal evidence media item is required.'
        USING ERRCODE = '42501';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(NEW.media_items)
    LOOP
      v_path := COALESCE(v_item->>'storage_path', '');
      v_parts := string_to_array(v_path, '/');
      IF COALESCE(v_item->>'bucket_id', '') <> 'internal-site-evidence'
         OR trim(v_path) = ''
         OR left(v_path, 1) = '/'
         OR position('..' in v_path) > 0
         OR COALESCE(array_length(v_parts, 1), 0) < 3
         OR v_parts[1] IS DISTINCT FROM NEW.project_id::text
         OR v_parts[2] IS DISTINCT FROM NEW.submitted_by::text
      THEN
        RAISE EXCEPTION 'Internal evidence media must be stored in your project-scoped, uploader-scoped internal-site-evidence bucket.'
          USING ERRCODE = '42501';
      END IF;
    END LOOP;

    IF NEW.work_package_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.project_work_packages pwp
      WHERE pwp.id = NEW.work_package_id
        AND pwp.project_id = NEW.project_id
    ) THEN
      RAISE EXCEPTION 'Selected work package does not belong to this project.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.area_completion_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.project_area_completions pac
      WHERE pac.id = NEW.area_completion_id
        AND pac.project_id = NEW.project_id
    ) THEN
      RAISE EXCEPTION 'Selected area completion does not belong to this project.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.progress_update_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.project_progress_updates ppu
      WHERE ppu.id = NEW.progress_update_id
        AND ppu.project_id = NEW.project_id
    ) THEN
      RAISE EXCEPTION 'Selected progress update does not belong to this project.'
        USING ERRCODE = '22023';
    END IF;

    NEW.evidence_ref := 'EVD-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    -- Uploaded does NOT mean verified or released
    NEW.workflow_status := 'internal_pending_verification';
    NEW.current_version := 1;
    NEW.latest_verification_id := NULL;
    NEW.latest_release_id := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE guard
  IF v_uid IS NOT NULL AND COALESCE(v_via_rpc, '') <> 'trusted' THEN
    IF NOT (
      public.auth_is_portal_manager(v_uid)
      OR public.auth_is_assigned_to_project(OLD.project_id, v_uid)
    ) THEN
      RAISE EXCEPTION 'You are not assigned to this project to modify internal evidence.'
        USING ERRCODE = '42501';
    END IF;

    -- Direct table updates cannot transition workflow_status into verified/released
    IF NEW.workflow_status IS DISTINCT FROM OLD.workflow_status THEN
      IF NOT (
        OLD.workflow_status IN ('qc_rejected', 'additional_evidence_requested', 'corrective_work_requested')
        AND NEW.workflow_status = 'internal_pending_verification'
        AND (
          public.auth_is_portal_manager(v_uid)
          OR (
            v_uid = OLD.submitted_by
            AND public.auth_is_assigned_to_project(OLD.project_id, v_uid)
            AND (
              public.auth_has_permission_code('evidence.upload', v_uid)
              OR public.auth_user_has_role('supervisor', v_uid)
              OR public.auth_user_has_role('technical', v_uid)
            )
          )
        )
      ) THEN
        RAISE EXCEPTION 'Evidence workflow status changes must go through authorized QC Verification or Client Release workflows.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.evidence_ref IS DISTINCT FROM OLD.evidence_ref
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
       OR NEW.submitted_by_name IS DISTINCT FROM OLD.submitted_by_name
       OR NEW.submitted_by_role IS DISTINCT FROM OLD.submitted_by_role
       OR NEW.latest_verification_id IS DISTINCT FROM OLD.latest_verification_id
       OR NEW.latest_release_id IS DISTINCT FROM OLD.latest_release_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Core evidence provenance and governance link fields are immutable.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
     AND NEW.work_package_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.project_work_packages pwp
       WHERE pwp.id = NEW.work_package_id
         AND pwp.project_id = NEW.project_id
     ) THEN
    RAISE EXCEPTION 'Selected work package does not belong to this project.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.area_completion_id IS DISTINCT FROM OLD.area_completion_id
     AND NEW.area_completion_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.project_area_completions pac
       WHERE pac.id = NEW.area_completion_id
         AND pac.project_id = NEW.project_id
     ) THEN
    RAISE EXCEPTION 'Selected area completion does not belong to this project.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.progress_update_id IS DISTINCT FROM OLD.progress_update_id
     AND NEW.progress_update_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.project_progress_updates ppu
       WHERE ppu.id = NEW.progress_update_id
         AND ppu.project_id = NEW.project_id
     ) THEN
    RAISE EXCEPTION 'Selected progress update does not belong to this project.'
      USING ERRCODE = '22023';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_project_evidence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_01_guard_project_evidence ON public.project_evidence;
CREATE TRIGGER trg_01_guard_project_evidence
  BEFORE INSERT OR UPDATE ON public.project_evidence
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_project_evidence();

-- 9B. evidence_verification_records BEFORE INSERT separation-of-duties guard
CREATE OR REPLACE FUNCTION public.trg_guard_evidence_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_role text;
  v_item jsonb;
  v_path text;
  v_parts text[];
BEGIN
  IF v_uid IS NOT NULL THEN
    IF NOT public.auth_can_verify_evidence(v_uid) THEN
      RAISE EXCEPTION 'Only authorized Technical/QC personnel may record evidence verification decisions.'
        USING ERRCODE = '42501';
    END IF;
    NEW.reviewer_id := v_uid;
    NEW.reviewer_name := public.auth_resolve_profile_display_name(v_uid);
    SELECT r.slug INTO v_role
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid
    LIMIT 1;
    NEW.reviewer_role := COALESCE(v_role, 'technical');
  END IF;

  SELECT * INTO v_ev
  FROM public.project_evidence
  WHERE id = NEW.evidence_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target internal evidence record not found.'
      USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NOT NULL AND NOT public.auth_can_verify_project_evidence(v_ev.project_id, v_uid) THEN
    RAISE EXCEPTION 'You are not assigned or authorized to record QC verification decisions for this project.'
      USING ERRCODE = '42501';
  END IF;

  -- STRICT SEPARATION OF DUTIES: Uploader cannot verify their own submission
  IF v_ev.submitted_by = NEW.reviewer_id THEN
    RAISE EXCEPTION 'Separation of duties: You cannot verify, approve, or review evidence you uploaded yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF v_ev.workflow_status = 'archived' THEN
    RAISE EXCEPTION 'Archived evidence cannot undergo QC verification.'
      USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(COALESCE(NEW.supporting_attachments, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Supporting QC attachments must be a JSON array.'
      USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.supporting_attachments, '[]'::jsonb))
  LOOP
    v_path := COALESCE(v_item->>'storage_path', '');
    v_parts := string_to_array(v_path, '/');
    IF COALESCE(v_item->>'bucket_id', '') <> 'internal-site-evidence'
       OR trim(v_path) = ''
       OR left(v_path, 1) = '/'
       OR position('..' in v_path) > 0
       OR COALESCE(array_length(v_parts, 1), 0) < 3
       OR v_parts[1] IS DISTINCT FROM v_ev.project_id::text
    THEN
      RAISE EXCEPTION 'QC inspection attachments must remain in the project-scoped internal-site-evidence bucket.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  IF NEW.linked_inspection_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.technical_inspections ti
    WHERE ti.id = NEW.linked_inspection_id
      AND ti.project_id = v_ev.project_id
  ) THEN
    RAISE EXCEPTION 'Linked technical inspection does not belong to the evidence project.'
      USING ERRCODE = '22023';
  END IF;

  NEW.project_id := v_ev.project_id;
  NEW.evidence_version := v_ev.current_version;
  NEW.verification_ref := 'QVC-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
  NEW.reviewed_at := now();
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_evidence_verification() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_01_guard_evidence_verification ON public.evidence_verification_records;
CREATE TRIGGER trg_01_guard_evidence_verification
  BEFORE INSERT ON public.evidence_verification_records
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_evidence_verification();

-- 9C. evidence_client_releases BEFORE INSERT/UPDATE immutability & QC-gate guard
CREATE OR REPLACE FUNCTION public.trg_guard_evidence_client_release()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_ver public.evidence_verification_records%ROWTYPE;
  v_old_rel public.evidence_client_releases%ROWTYPE;
  v_role text;
  v_item jsonb;
  v_path text;
  v_parts text[];
  v_src_bucket text;
  v_src_path text;
  v_src_type text;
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

        -- Reject any confidential, client-portal, or external source references
        IF v_src_bucket IN ('confidential-case-evidence', 'client-portal-evidence')
           OR v_src_path ~* '^(https?:|data:|blob:)'
           OR position('..' in v_src_path) > 0
        THEN
          RAISE EXCEPTION 'Confidential, client-submitted, or external assets cannot be promoted into client releases.'
            USING ERRCODE = '42501';
        END IF;

        IF NEW.release_status = 'released' THEN
          IF v_src_type = 'promoted_internal_evidence' OR v_src_path <> '' THEN
            IF v_src_bucket <> 'internal-site-evidence'
               OR NOT EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(v_ev.media_items, '[]'::jsonb)) m
                 WHERE m->>'bucket_id' = 'internal-site-evidence'
                   AND m->>'storage_path' = v_src_path
               )
            THEN
              RAISE EXCEPTION 'Released internal media must originate strictly from the selected verified project_evidence record.'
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
            IF v_src_bucket <> 'internal-site-evidence'
               OR NOT EXISTS (
                 SELECT 1
                 FROM jsonb_array_elements(COALESCE(v_ev.media_items, '[]'::jsonb)) m
                 WHERE m->>'bucket_id' = 'internal-site-evidence'
                   AND m->>'storage_path' = v_src_path
               )
            THEN
              RAISE EXCEPTION 'Promoted correction media must belong to the source project_evidence record.'
                USING ERRCODE = '42501';
            END IF;
          ELSIF v_src_type <> 'curated_release_upload' THEN
            RAISE EXCEPTION 'Corrected release media items must declare valid prior-release, internal-evidence, or curated upload provenance.'
              USING ERRCODE = '42501';
          END IF;
        END IF;

        -- Verify actual object presence in released-client-evidence bucket (and uploader ownership when authenticated)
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

    -- Client acknowledgement metadata starts unset on creation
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

  -- UPDATE guard: historical released content is strictly immutable!
  -- Only controlled supersession (via trusted RPC) OR client acknowledgement is permitted.
  IF v_uid IS NOT NULL THEN
    IF COALESCE(v_via_rpc, '') = 'trusted' THEN
      -- Even under trusted RPC, ONLY supersession linkage fields may transition on existing rows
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

    -- Client acknowledgement update check (ONLY client_acknowledged & client_acknowledgement_note may change)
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

DROP TRIGGER IF EXISTS trg_01_guard_evidence_client_release ON public.evidence_client_releases;
CREATE TRIGGER trg_01_guard_evidence_client_release
  BEFORE INSERT OR UPDATE ON public.evidence_client_releases
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_evidence_client_release();

-- 9D. client_submitted_evidence BEFORE INSERT/UPDATE guard (vault + COI + RPC-only client replies)
CREATE OR REPLACE FUNCTION public.trg_guard_client_submitted_evidence()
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
  v_expected_bucket text;
  v_via_rpc text := current_setting('davejoe.evidence_rpc', true);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN
      IF NOT public.auth_is_active(v_uid) THEN
        RAISE EXCEPTION 'Inactive accounts cannot submit client evidence.'
          USING ERRCODE = '42501';
      END IF;
      IF NOT public.auth_client_has_project_access(NEW.project_id, 'submit_requests_complaints', v_uid) THEN
        RAISE EXCEPTION 'Active client concern/submission authority is required.'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.work_package_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.project_work_packages pwp
        WHERE pwp.id = NEW.work_package_id
          AND pwp.project_id = NEW.project_id
          AND COALESCE(pwp.client_visible, true) = true
      ) THEN
        RAISE EXCEPTION 'Selected work package is invalid or not visible for this project.'
          USING ERRCODE = '22023';
      END IF;
      SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(NEW.project_id, v_uid);
      IF v_actor.client_id IS NULL THEN
        RAISE EXCEPTION 'Active client contact binding is required.'
          USING ERRCODE = '42501';
      END IF;
      NEW.submitted_by := v_uid;
      NEW.submitted_by_contact_id := v_actor.contact_id;
      NEW.submitted_by_name := v_actor.full_name;
      NEW.client_id := v_actor.client_id;
    END IF;

    IF NEW.category = 'confidential_complaint' THEN
      NEW.is_confidential := true;
    END IF;

    v_expected_bucket := CASE
      WHEN COALESCE(NEW.is_confidential, false) = true THEN 'confidential-case-evidence'
      ELSE 'client-portal-evidence'
    END;

    IF jsonb_typeof(COALESCE(NEW.attachments, '[]'::jsonb)) <> 'array' THEN
      RAISE EXCEPTION 'Submission attachments must be a JSON array.'
        USING ERRCODE = '42501';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.attachments, '[]'::jsonb))
    LOOP
      v_path := COALESCE(v_item->>'storage_path', '');
      v_parts := string_to_array(v_path, '/');
      IF COALESCE(v_item->>'bucket_id', '') <> v_expected_bucket
         OR trim(v_path) = ''
         OR left(v_path, 1) = '/'
         OR position('..' in v_path) > 0
         OR COALESCE(array_length(v_parts, 1), 0) < 3
         OR v_parts[1] IS DISTINCT FROM NEW.project_id::text
         OR (
           COALESCE(NEW.is_confidential, false) = true
           AND (COALESCE(array_length(v_parts, 1), 0) < 4 OR v_parts[2] IS DISTINCT FROM NEW.submitted_by::text)
         )
      THEN
        RAISE EXCEPTION 'Client evidence files must reside in the appropriate project-scoped private storage bucket.'
          USING ERRCODE = '42501';
      END IF;
    END LOOP;

    NEW.submission_ref := 'CSE-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6));
    NEW.workflow_status := 'client_submitted';
    NEW.assigned_reviewer_id := NULL;
    NEW.assigned_reviewer_name := NULL;
    NEW.internal_review_notes := NULL;
    NEW.client_response_note := NULL;
    NEW.resolution_summary := NULL;
    NEW.related_incident_id := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.resolved_by := NULL;
    NEW.resolved_at := NULL;
    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE guard
  IF v_uid IS NOT NULL THEN
    -- Universal COI wall across BOTH old and new subject assignments
    IF (OLD.subject_user_id IS NOT NULL AND v_uid = OLD.subject_user_id)
       OR (NEW.subject_user_id IS NOT NULL AND v_uid = NEW.subject_user_id)
    THEN
      RAISE EXCEPTION 'Conflict of interest: You cannot access or update a concern or complaint naming yourself.'
        USING ERRCODE = '42501';
    END IF;

    -- Immutable core provenance & confidentiality flags
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.submission_ref IS DISTINCT FROM OLD.submission_ref
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
       OR NEW.submitted_by_contact_id IS DISTINCT FROM OLD.submitted_by_contact_id
       OR NEW.submitted_by_name IS DISTINCT FROM OLD.submitted_by_name
       OR NEW.is_confidential IS DISTINCT FROM OLD.is_confidential
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Submission provenance and confidentiality flags are immutable.'
        USING ERRCODE = '42501';
    END IF;

    -- Non-staff updates: MUST pass through reply_client_evidence_submission() RPC
    -- and ONLY touch description, attachments, workflow_status ('clarification_requested' -> 'under_internal_review'), updated_at
    IF NOT public.auth_is_internal_staff(v_uid) THEN
      IF COALESCE(v_via_rpc, '') <> 'trusted' THEN
        RAISE EXCEPTION 'Direct client updates to submissions are blocked; use the clarification reply workflow.'
          USING ERRCODE = '42501';
      END IF;

      IF v_uid IS DISTINCT FROM OLD.submitted_by
         OR OLD.workflow_status <> 'clarification_requested'
         OR NEW.workflow_status <> 'under_internal_review'
      THEN
        RAISE EXCEPTION 'Clients may only reply when clarification has been requested.'
          USING ERRCODE = '42501';
      END IF;

      IF NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
         OR NEW.area_label IS DISTINCT FROM OLD.area_label
         OR NEW.floor_level IS DISTINCT FROM OLD.floor_level
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.title IS DISTINCT FROM OLD.title
         OR NEW.urgency IS DISTINCT FROM OLD.urgency
         OR NEW.subject_user_id IS DISTINCT FROM OLD.subject_user_id
         OR NEW.subject_description IS DISTINCT FROM OLD.subject_description
         OR NEW.assigned_reviewer_id IS DISTINCT FROM OLD.assigned_reviewer_id
         OR NEW.assigned_reviewer_name IS DISTINCT FROM OLD.assigned_reviewer_name
         OR NEW.internal_review_notes IS DISTINCT FROM OLD.internal_review_notes
         OR NEW.client_response_note IS DISTINCT FROM OLD.client_response_note
         OR NEW.resolution_summary IS DISTINCT FROM OLD.resolution_summary
         OR NEW.related_request_id IS DISTINCT FROM OLD.related_request_id
         OR NEW.related_incident_id IS DISTINCT FROM OLD.related_incident_id
         OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
         OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
         OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
      THEN
        RAISE EXCEPTION 'Client clarification replies may only update reply text, attachments, and review status.'
          USING ERRCODE = '42501';
      END IF;

      NEW.updated_at := now();
      RETURN NEW;
    END IF;

    -- Internal staff updates: enforce confidential isolation, project scope for Technical/QC, subject controls, and cross-project integrity
    IF OLD.is_confidential = true THEN
      IF NOT public.auth_is_leadership(v_uid) AND v_uid IS DISTINCT FROM OLD.assigned_reviewer_id THEN
        RAISE EXCEPTION 'Confidential client submissions are restricted to Management Leadership or the assigned independent reviewer.'
          USING ERRCODE = '42501';
      END IF;
      IF NOT public.auth_is_leadership(v_uid) AND (
        NEW.assigned_reviewer_id IS DISTINCT FROM OLD.assigned_reviewer_id
        OR NEW.subject_user_id IS DISTINCT FROM OLD.subject_user_id
      ) THEN
        RAISE EXCEPTION 'Only Management Leadership may change subject or independent reviewer assignments on confidential submissions.'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      IF NOT (
        public.auth_is_portal_manager(v_uid)
        OR (
          public.auth_is_assigned_to_project(OLD.project_id, v_uid)
          AND (
            public.auth_can_verify_evidence(v_uid)
            OR public.auth_has_permission_code('evidence.review_client_submissions', v_uid)
            OR v_uid = OLD.assigned_reviewer_id
          )
        )
      ) THEN
        RAISE EXCEPTION 'You are not assigned or authorized to review client submissions for this project.'
          USING ERRCODE = '42501';
      END IF;
    END IF;

    -- Staff cannot alter original client submission content
    IF NEW.work_package_id IS DISTINCT FROM OLD.work_package_id
       OR NEW.area_label IS DISTINCT FROM OLD.area_label
       OR NEW.floor_level IS DISTINCT FROM OLD.floor_level
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.attachments IS DISTINCT FROM OLD.attachments
       OR NEW.related_request_id IS DISTINCT FROM OLD.related_request_id
    THEN
      RAISE EXCEPTION 'Original client submission content and links cannot be altered during internal triage.'
        USING ERRCODE = '42501';
    END IF;

    -- Cross-project incident link validation
    IF NEW.related_incident_id IS DISTINCT FROM OLD.related_incident_id AND NEW.related_incident_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.subsequent_damage_incidents sdi
        WHERE sdi.id = NEW.related_incident_id
          AND sdi.project_id = OLD.project_id
      ) THEN
        RAISE EXCEPTION 'Linked damage incident does not belong to this project.'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    -- Assigned reviewer authority & project assignment validation
    IF NEW.assigned_reviewer_id IS DISTINCT FROM OLD.assigned_reviewer_id AND NEW.assigned_reviewer_id IS NOT NULL THEN
      IF NEW.subject_user_id IS NOT NULL AND NEW.assigned_reviewer_id = NEW.subject_user_id THEN
        RAISE EXCEPTION 'Conflict of interest: The named subject cannot be assigned as reviewer.'
          USING ERRCODE = '42501';
      END IF;
      IF NOT public.internal_user_can_review_client_submissions(NEW.assigned_reviewer_id) THEN
        RAISE EXCEPTION 'Assigned reviewer must be an active internal staff user with client-submission review authority.'
          USING ERRCODE = '42501';
      END IF;
      IF OLD.is_confidential = false AND NOT (
        public.internal_user_is_portal_manager(NEW.assigned_reviewer_id)
        OR public.auth_is_assigned_to_project(OLD.project_id, NEW.assigned_reviewer_id)
      ) THEN
        RAISE EXCEPTION 'Non-confidential submission reviewers must be assigned to the project or hold portal manager authority.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_guard_client_submitted_evidence() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_01_guard_client_submitted_evidence ON public.client_submitted_evidence;
CREATE TRIGGER trg_01_guard_client_submitted_evidence
  BEFORE INSERT OR UPDATE ON public.client_submitted_evidence
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_guard_client_submitted_evidence();

-- ------------------------------------------------------------------------------
-- 10. WORKFLOW RPCs (HARDENED SECURITY DEFINER, AUTHENTICATED ONLY)
-- ------------------------------------------------------------------------------

-- 10A. Submit internal site evidence (always starts as internal_pending_verification)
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
  p_captured_at timestamptz DEFAULT now()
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

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_has_permission_code('evidence.upload', v_uid)
    OR public.auth_user_has_role('supervisor', v_uid)
    OR public.auth_user_has_role('technical', v_uid)
  ) THEN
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

-- 10B. Resubmit / add corrective evidence after QC rejection or clarification request
CREATE OR REPLACE FUNCTION public.resubmit_internal_evidence(
  p_evidence_id uuid,
  p_new_media_items jsonb,
  p_resubmission_notes text
)
RETURNS public.project_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_updated public.project_evidence%ROWTYPE;
  v_merged jsonb;
  v_item jsonb;
  v_path text;
  v_parts text[];
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
    RAISE EXCEPTION 'Active internal staff authentication is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_has_permission_code('evidence.upload', v_uid)
    OR public.auth_user_has_role('supervisor', v_uid)
    OR public.auth_user_has_role('technical', v_uid)
  ) THEN
    RAISE EXCEPTION 'You do not hold internal site evidence upload authority.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ev FROM public.project_evidence WHERE id = p_evidence_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internal evidence record not found.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_ev.project_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned to this project to resubmit evidence.' USING ERRCODE = '42501';
  END IF;

  IF v_ev.workflow_status NOT IN ('qc_rejected', 'additional_evidence_requested', 'corrective_work_requested') THEN
    RAISE EXCEPTION 'Only rejected or clarification/corrective-work items may be resubmitted for QC.' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(COALESCE(p_new_media_items, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(COALESCE(p_new_media_items, '[]'::jsonb)) = 0
  THEN
    RAISE EXCEPTION 'Please attach updated internal evidence media before resubmitting.' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_new_media_items)
  LOOP
    v_path := COALESCE(v_item->>'storage_path', '');
    v_parts := string_to_array(v_path, '/');
    IF COALESCE(v_item->>'bucket_id', '') <> 'internal-site-evidence'
       OR trim(v_path) = ''
       OR left(v_path, 1) = '/'
       OR position('..' in v_path) > 0
       OR COALESCE(array_length(v_parts, 1), 0) < 3
       OR v_parts[1] IS DISTINCT FROM v_ev.project_id::text
       OR v_parts[2] IS DISTINCT FROM v_uid::text
    THEN
      RAISE EXCEPTION 'Resubmitted evidence must be uploaded to your project-scoped internal-site-evidence bucket.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  v_merged := COALESCE(v_ev.media_items, '[]'::jsonb) || p_new_media_items;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  UPDATE public.project_evidence
  SET media_items = v_merged,
      current_version = v_ev.current_version + 1,
      workflow_status = 'internal_pending_verification',
      resubmission_notes = NULLIF(trim(COALESCE(p_resubmission_notes, '')), ''),
      resubmitted_at = now(),
      updated_at = now()
  WHERE id = p_evidence_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

-- 10C. Technical / QC verification decision (blocks self-approval; keeps verified items hidden from clients)
CREATE OR REPLACE FUNCTION public.review_project_evidence_qc(
  p_evidence_id uuid,
  p_decision text,
  p_findings_summary text,
  p_corrective_instructions text DEFAULT NULL,
  p_qc_checklist jsonb DEFAULT '{}'::jsonb,
  p_linked_inspection_id uuid DEFAULT NULL,
  p_inspection_reference text DEFAULT NULL,
  p_supporting_attachments jsonb DEFAULT '[]'::jsonb
)
RETURNS public.evidence_verification_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_ver public.evidence_verification_records%ROWTYPE;
  v_next_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_can_verify_evidence(v_uid) THEN
    RAISE EXCEPTION 'Only authorized Technical/QC personnel may perform evidence verification.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ev FROM public.project_evidence WHERE id = p_evidence_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evidence record not found.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_can_verify_project_evidence(v_ev.project_id, v_uid) THEN
    RAISE EXCEPTION 'You are not assigned to this project to verify evidence.'
      USING ERRCODE = '42501';
  END IF;

  IF v_ev.submitted_by = v_uid THEN
    RAISE EXCEPTION 'Separation of duties: You cannot verify evidence that you submitted yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('verified', 'rejected', 'additional_evidence_requested', 'corrective_work_requested') THEN
    RAISE EXCEPTION 'Unsupported QC decision.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_findings_summary, '')) = '' THEN
    RAISE EXCEPTION 'QC findings summary is required.' USING ERRCODE = '42501';
  END IF;

  v_next_status := CASE p_decision
    WHEN 'verified' THEN 'qc_verified'
    WHEN 'rejected' THEN 'qc_rejected'
    WHEN 'additional_evidence_requested' THEN 'additional_evidence_requested'
    WHEN 'corrective_work_requested' THEN 'corrective_work_requested'
  END;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  INSERT INTO public.evidence_verification_records (
    verification_ref,
    evidence_id,
    project_id,
    evidence_version,
    decision,
    reviewer_id,
    qc_checklist,
    findings_summary,
    corrective_instructions,
    linked_inspection_id,
    inspection_reference,
    supporting_attachments
  ) VALUES (
    'QVC-TEMP',
    p_evidence_id,
    v_ev.project_id,
    v_ev.current_version,
    p_decision,
    v_uid,
    COALESCE(p_qc_checklist, '{}'::jsonb),
    trim(p_findings_summary),
    NULLIF(trim(COALESCE(p_corrective_instructions, '')), ''),
    p_linked_inspection_id,
    NULLIF(trim(COALESCE(p_inspection_reference, '')), ''),
    COALESCE(p_supporting_attachments, '[]'::jsonb)
  )
  RETURNING * INTO v_ver;

  UPDATE public.project_evidence
  SET workflow_status = v_next_status,
      latest_verification_id = v_ver.id,
      updated_at = now()
  WHERE id = p_evidence_id;

  RETURN v_ver;
END;
$$;

-- 10D. Authorised Client Release (ONLY qc_verified, ONLY release-authorised staff, NEVER uploader)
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
  p_work_package_label text DEFAULT NULL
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
    trim(p_client_facing_title),
    trim(p_client_facing_description),
    p_client_media_items,
    v_uid
  )
  RETURNING * INTO v_rel;

  UPDATE public.project_evidence
  SET workflow_status = 'released_to_client',
      latest_release_id = v_rel.id,
      updated_at = now()
  WHERE id = v_ev.id;

  RETURN v_rel;
END;
$$;

-- 10E. Return or Reject QC-verified evidence prior to release (without overwriting QC record)
CREATE OR REPLACE FUNCTION public.reject_or_return_verified_evidence(
  p_evidence_id uuid,
  p_action text, -- 'returned_for_clarification' | 'rejected_for_release'
  p_reason_note text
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
  v_next_ev_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_can_release_evidence(v_uid) THEN
    RAISE EXCEPTION 'Only authorised release personnel may return or reject verified items.'
      USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('returned_for_clarification', 'rejected_for_release') THEN
    RAISE EXCEPTION 'Invalid release return action.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_reason_note, '')) = '' THEN
    RAISE EXCEPTION 'A reason note is required when returning or rejecting an evidence release.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ev FROM public.project_evidence WHERE id = p_evidence_id FOR UPDATE;
  IF NOT FOUND OR v_ev.workflow_status <> 'qc_verified' THEN
    RAISE EXCEPTION 'Only QC-verified items awaiting release may be returned or rejected.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_ev.project_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned or globally authorized to return or reject releases on this project.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(release_version), 0)
  INTO v_prev_ver
  FROM public.evidence_client_releases
  WHERE evidence_id = p_evidence_id;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  INSERT INTO public.evidence_client_releases (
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
    area_label,
    floor_level,
    milestone_label,
    client_facing_title,
    client_facing_description,
    client_media_items,
    released_by,
    release_reason_note
  ) VALUES (
    'REL-TEMP',
    v_ev.project_id,
    v_ev.id,
    v_ev.latest_verification_id,
    v_ev.work_package_id,
    v_ev.current_version,
    v_prev_ver + 1,
    p_action,
    false,
    'all_authorized_clients',
    v_ev.area_label,
    v_ev.floor_level,
    v_ev.milestone_label,
    v_ev.title,
    'Returned prior to client publication.',
    '[]'::jsonb,
    v_uid,
    trim(p_reason_note)
  )
  RETURNING * INTO v_rel;

  v_next_ev_status := CASE
    WHEN p_action = 'returned_for_clarification' THEN 'additional_evidence_requested'
    ELSE 'qc_rejected'
  END;

  UPDATE public.project_evidence
  SET workflow_status = v_next_ev_status,
      updated_at = now()
  WHERE id = v_ev.id;

  RETURN v_rel;
END;
$$;

-- 10F. Correct or Withdraw an existing client release (append-only; NEVER overwrites history)
CREATE OR REPLACE FUNCTION public.correct_or_withdraw_evidence_release(
  p_prior_release_id uuid,
  p_action text, -- 'corrected' | 'withdrawn'
  p_reason_note text,
  p_new_release_id uuid DEFAULT NULL,
  p_client_facing_title text DEFAULT NULL,
  p_client_facing_description text DEFAULT NULL,
  p_client_media_items jsonb DEFAULT NULL,
  p_audience_scope text DEFAULT NULL,
  p_target_contact_ids uuid[] DEFAULT NULL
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

  -- Mark prior row superseded without modifying its published text/media payload
  UPDATE public.evidence_client_releases
  SET is_active_release = false,
      superseded_at = now(),
      superseded_by_release_id = v_new.id
  WHERE id = v_old.id;

  UPDATE public.project_evidence
  SET workflow_status = CASE WHEN p_action = 'withdrawn' THEN 'withdrawn_from_client' ELSE 'released_to_client' END,
      latest_release_id = v_new.id,
      updated_at = now()
  WHERE id = v_old.evidence_id;

  RETURN v_new;
END;
$$;

-- 10G. Client Submission RPC (creates client_submitted_evidence + synchronized client_requests_complaints row)
CREATE OR REPLACE FUNCTION public.submit_client_concern_evidence(
  p_project_id uuid,
  p_area_label text,
  p_category text,
  p_title text,
  p_description text,
  p_urgency text DEFAULT 'normal',
  p_attachments jsonb DEFAULT '[]'::jsonb,
  p_work_package_id uuid DEFAULT NULL,
  p_floor_level text DEFAULT NULL,
  p_is_confidential boolean DEFAULT false,
  p_subject_user_id uuid DEFAULT NULL,
  p_subject_description text DEFAULT NULL
)
RETURNS public.client_submitted_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor record;
  v_is_conf boolean := COALESCE(p_is_confidential, false) OR (p_category = 'confidential_complaint');
  v_req_id uuid;
  v_sub public.client_submitted_evidence%ROWTYPE;
  v_req_category text;
  v_req_kind text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Active authentication is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_client_has_project_access(p_project_id, 'submit_requests_complaints', v_uid) THEN
    RAISE EXCEPTION 'Active client concern/submission authority is required.' USING ERRCODE = '42501';
  END IF;

  IF p_work_package_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.project_work_packages pwp
    WHERE pwp.id = p_work_package_id
      AND pwp.project_id = p_project_id
      AND COALESCE(pwp.client_visible, true) = true
  ) THEN
    RAISE EXCEPTION 'Selected work package does not belong to this project or is not visible.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_actor FROM public.auth_resolve_client_actor_identity(p_project_id, v_uid);
  IF v_actor.client_id IS NULL THEN
    RAISE EXCEPTION 'Client account binding could not be resolved.' USING ERRCODE = '42501';
  END IF;

  -- Map cleanly into existing client_requests_complaints categories & kind
  v_req_kind := CASE
    WHEN p_category IN ('workmanship_issue', 'defect_snag', 'damage_report', 'confidential_complaint') THEN 'complaint'
    ELSE 'request'
  END;

  v_req_category := CASE p_category
    WHEN 'workmanship_issue' THEN 'poor_workmanship'
    WHEN 'material_issue' THEN 'missing_materials'
    WHEN 'defect_snag' THEN 'poor_workmanship'
    WHEN 'damage_report' THEN 'damage'
    WHEN 'clarification_request' THEN 'general_question'
    WHEN 'confidential_complaint' THEN 'unprofessional_behaviour'
    WHEN 'supporting_evidence' THEN 'report_concern'
    ELSE 'report_concern'
  END;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  -- Insert synchronized ticket in existing client_requests_complaints (respecting confidential & subject COI rules)
  INSERT INTO public.client_requests_complaints (
    reference_no,
    project_id,
    client_id,
    record_kind,
    category,
    subject,
    description,
    priority,
    attachments,
    submitted_by_user_id,
    submitted_by_contact_id,
    submitted_by_name,
    is_confidential_management,
    subject_user_id,
    status
  ) VALUES (
    'CRC-' || to_char(now(), 'YYYY') || '-' || upper(substring(encode(gen_random_bytes(3), 'hex') FROM 1 FOR 6)),
    p_project_id,
    v_actor.client_id,
    v_req_kind,
    v_req_category,
    trim(p_title),
    trim(p_description),
    CASE WHEN p_urgency IN ('low', 'normal', 'high', 'urgent') THEN p_urgency ELSE 'normal' END,
    COALESCE(p_attachments, '[]'::jsonb),
    v_uid,
    v_actor.contact_id,
    v_actor.full_name,
    v_is_conf,
    p_subject_user_id,
    'open'
  )
  RETURNING id INTO v_req_id;

  INSERT INTO public.client_submitted_evidence (
    submission_ref,
    project_id,
    client_id,
    work_package_id,
    area_label,
    floor_level,
    category,
    title,
    description,
    urgency,
    attachments,
    is_confidential,
    subject_user_id,
    subject_description,
    submitted_by,
    submitted_by_contact_id,
    submitted_by_name,
    workflow_status,
    related_request_id
  ) VALUES (
    'CSE-TEMP',
    p_project_id,
    v_actor.client_id,
    p_work_package_id,
    trim(p_area_label),
    NULLIF(trim(COALESCE(p_floor_level, '')), ''),
    p_category,
    trim(p_title),
    trim(p_description),
    CASE WHEN p_urgency IN ('low', 'normal', 'high', 'urgent') THEN p_urgency ELSE 'normal' END,
    COALESCE(p_attachments, '[]'::jsonb),
    v_is_conf,
    p_subject_user_id,
    NULLIF(trim(COALESCE(p_subject_description, '')), ''),
    v_uid,
    v_actor.contact_id,
    v_actor.full_name,
    'client_submitted',
    v_req_id
  )
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

-- 10H. Internal Staff Triage & Review RPC for client_submitted_evidence
CREATE OR REPLACE FUNCTION public.update_client_submission_status(
  p_submission_id uuid,
  p_workflow_status text,
  p_internal_review_notes text DEFAULT NULL,
  p_client_response_note text DEFAULT NULL,
  p_resolution_summary text DEFAULT NULL,
  p_assigned_reviewer_id uuid DEFAULT NULL,
  p_related_incident_id uuid DEFAULT NULL
)
RETURNS public.client_submitted_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sub public.client_submitted_evidence%ROWTYPE;
  v_updated public.client_submitted_evidence%ROWTYPE;
  v_reviewer_name text;
  v_req_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
    RAISE EXCEPTION 'Only active internal staff may triage client submissions.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sub FROM public.client_submitted_evidence WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client evidence submission not found.' USING ERRCODE = '42501';
  END IF;

  -- Absolute COI exclusion
  IF v_sub.subject_user_id IS NOT NULL AND v_sub.subject_user_id = v_uid THEN
    RAISE EXCEPTION 'Conflict of interest: You cannot review a concern or complaint naming yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF v_sub.is_confidential = true THEN
    IF NOT public.auth_is_leadership(v_uid) AND v_uid IS DISTINCT FROM v_sub.assigned_reviewer_id THEN
      RAISE EXCEPTION 'Confidential submissions may only be managed by Management Leadership or the assigned independent reviewer.'
        USING ERRCODE = '42501';
    END IF;
    IF p_assigned_reviewer_id IS NOT NULL
       AND p_assigned_reviewer_id IS DISTINCT FROM v_sub.assigned_reviewer_id
       AND NOT public.auth_is_leadership(v_uid)
    THEN
      RAISE EXCEPTION 'Only Management Leadership may assign or reassign an independent reviewer on confidential submissions.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT (
      public.auth_is_portal_manager(v_uid)
      OR (
        public.auth_is_assigned_to_project(v_sub.project_id, v_uid)
        AND (
          public.auth_can_verify_evidence(v_uid)
          OR public.auth_has_permission_code('evidence.review_client_submissions', v_uid)
          OR v_uid = v_sub.assigned_reviewer_id
        )
      )
    ) THEN
      RAISE EXCEPTION 'You are not assigned or authorized to review client evidence submissions on this project.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_workflow_status NOT IN (
    'received',
    'under_internal_review',
    'technical_review',
    'clarification_requested',
    'action_required',
    'resolved',
    'closed'
  ) THEN
    RAISE EXCEPTION 'Unsupported submission workflow status.' USING ERRCODE = '42501';
  END IF;

  -- Cross-project subsequent_damage_incidents integrity check
  IF p_related_incident_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.subsequent_damage_incidents sdi
    WHERE sdi.id = p_related_incident_id
      AND sdi.project_id = v_sub.project_id
  ) THEN
    RAISE EXCEPTION 'Linked damage incident does not belong to this project.' USING ERRCODE = '22023';
  END IF;

  IF p_assigned_reviewer_id IS NOT NULL THEN
    IF v_sub.subject_user_id IS NOT NULL AND p_assigned_reviewer_id = v_sub.subject_user_id THEN
      RAISE EXCEPTION 'Conflict of interest: The named subject cannot be assigned as reviewer.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT public.internal_user_can_review_client_submissions(p_assigned_reviewer_id) THEN
      RAISE EXCEPTION 'Assigned reviewer must be an active internal staff user with client-submission review authority.'
        USING ERRCODE = '42501';
    END IF;
    IF v_sub.is_confidential = false AND NOT (
      public.internal_user_is_portal_manager(p_assigned_reviewer_id)
      OR public.auth_is_assigned_to_project(v_sub.project_id, p_assigned_reviewer_id)
    ) THEN
      RAISE EXCEPTION 'Non-confidential submission reviewers must be assigned to this project or hold portal manager authority.'
        USING ERRCODE = '42501';
    END IF;

    -- Safe direct profile display name lookup (avoids self-only auth_resolve_profile_display_name)
    SELECT COALESCE(
      NULLIF(trim(p.display_name), ''),
      NULLIF(trim(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''),
      'Assigned Reviewer'
    )
    INTO v_reviewer_name
    FROM public.profiles p
    WHERE p.id = p_assigned_reviewer_id
    LIMIT 1;
  ELSE
    v_reviewer_name := v_sub.assigned_reviewer_name;
  END IF;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  UPDATE public.client_submitted_evidence
  SET workflow_status = p_workflow_status,
      internal_review_notes = COALESCE(NULLIF(trim(COALESCE(p_internal_review_notes, '')), ''), internal_review_notes),
      client_response_note = COALESCE(NULLIF(trim(COALESCE(p_client_response_note, '')), ''), client_response_note),
      resolution_summary = COALESCE(NULLIF(trim(COALESCE(p_resolution_summary, '')), ''), resolution_summary),
      assigned_reviewer_id = COALESCE(p_assigned_reviewer_id, assigned_reviewer_id, v_uid),
      assigned_reviewer_name = COALESCE(v_reviewer_name, public.auth_resolve_profile_display_name(v_uid)),
      related_incident_id = COALESCE(p_related_incident_id, related_incident_id),
      reviewed_by = COALESCE(reviewed_by, v_uid),
      reviewed_at = COALESCE(reviewed_at, now()),
      resolved_by = CASE WHEN p_workflow_status IN ('resolved', 'closed') THEN v_uid ELSE resolved_by END,
      resolved_at = CASE WHEN p_workflow_status IN ('resolved', 'closed') THEN COALESCE(resolved_at, now()) ELSE resolved_at END,
      updated_at = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_updated;

  -- Synchronize linked client_requests_complaints row if present
  IF v_updated.related_request_id IS NOT NULL THEN
    v_req_status := CASE p_workflow_status
      WHEN 'received' THEN 'in_review'
      WHEN 'under_internal_review' THEN 'in_review'
      WHEN 'technical_review' THEN 'in_review'
      WHEN 'clarification_requested' THEN 'awaiting_client'
      WHEN 'action_required' THEN 'action_in_progress'
      WHEN 'resolved' THEN 'resolved'
      WHEN 'closed' THEN 'closed'
      ELSE 'in_review'
    END;

    UPDATE public.client_requests_complaints
    SET status = v_req_status,
        resolution_summary = COALESCE(v_updated.resolution_summary, resolution_summary),
        independent_reviewer_id = CASE WHEN v_sub.is_confidential THEN v_updated.assigned_reviewer_id ELSE independent_reviewer_id END,
        resolved_by = v_updated.resolved_by,
        resolved_at = v_updated.resolved_at,
        updated_at = now()
    WHERE id = v_updated.related_request_id;
  END IF;

  RETURN v_updated;
END;
$$;

-- 10I. Client reply when clarification is requested (strictly RPC-enforced)
CREATE OR REPLACE FUNCTION public.reply_client_evidence_submission(
  p_submission_id uuid,
  p_client_reply text,
  p_additional_attachments jsonb DEFAULT '[]'::jsonb
)
RETURNS public.client_submitted_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sub public.client_submitted_evidence%ROWTYPE;
  v_updated public.client_submitted_evidence%ROWTYPE;
  v_item jsonb;
  v_path text;
  v_parts text[];
  v_expected_bucket text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Active authentication is required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sub FROM public.client_submitted_evidence WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND OR v_sub.submitted_by <> v_uid THEN
    RAISE EXCEPTION 'Only the submitting client contact may reply to this submission.' USING ERRCODE = '42501';
  END IF;

  IF v_sub.subject_user_id IS NOT NULL AND v_sub.subject_user_id = v_uid THEN
    RAISE EXCEPTION 'Conflict of interest: You cannot respond to a submission naming yourself.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_client_has_project_access(v_sub.project_id, 'submit_requests_complaints', v_uid) THEN
    RAISE EXCEPTION 'Active client concern/submission authority on this project is required to reply.' USING ERRCODE = '42501';
  END IF;

  IF v_sub.workflow_status <> 'clarification_requested' THEN
    RAISE EXCEPTION 'Clarification replies are only allowed when Davejoe requests clarification.' USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_client_reply, '')) = '' THEN
    RAISE EXCEPTION 'Clarification reply text is required.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(COALESCE(p_additional_attachments, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Additional reply attachments must be a JSON array.' USING ERRCODE = '42501';
  END IF;

  v_expected_bucket := CASE WHEN v_sub.is_confidential THEN 'confidential-case-evidence' ELSE 'client-portal-evidence' END;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_additional_attachments, '[]'::jsonb))
  LOOP
    v_path := COALESCE(v_item->>'storage_path', '');
    v_parts := string_to_array(v_path, '/');
    IF COALESCE(v_item->>'bucket_id', '') <> v_expected_bucket
       OR trim(v_path) = ''
       OR left(v_path, 1) = '/'
       OR position('..' in v_path) > 0
       OR COALESCE(array_length(v_parts, 1), 0) < 3
       OR v_parts[1] IS DISTINCT FROM v_sub.project_id::text
       OR (
         v_sub.is_confidential = true
         AND (COALESCE(array_length(v_parts, 1), 0) < 4 OR v_parts[2] IS DISTINCT FROM v_uid::text)
       )
    THEN
      RAISE EXCEPTION 'Attached files must reside in the matching project-scoped private storage bucket.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  PERFORM set_config('davejoe.evidence_rpc', 'trusted', true);

  UPDATE public.client_submitted_evidence
  SET description = description || E'\n\n[Client Clarification ' || to_char(now(), 'YYYY-MM-DD HH24:MI') || ']: ' || trim(p_client_reply),
      attachments = COALESCE(attachments, '[]'::jsonb) || COALESCE(p_additional_attachments, '[]'::jsonb),
      workflow_status = 'under_internal_review',
      updated_at = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_internal_evidence(uuid, text, text, jsonb, text, uuid, uuid, uuid, text, text, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resubmit_internal_evidence(uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.review_project_evidence_qc(uuid, text, text, text, jsonb, uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_verified_evidence_to_client(uuid, uuid, text, text, jsonb, text, uuid[], text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_or_return_verified_evidence(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.correct_or_withdraw_evidence_release(uuid, text, text, uuid, text, text, jsonb, text, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_client_concern_evidence(uuid, text, text, text, text, text, jsonb, uuid, text, boolean, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_client_submission_status(uuid, text, text, text, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reply_client_evidence_submission(uuid, text, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.submit_internal_evidence(uuid, text, text, jsonb, text, uuid, uuid, uuid, text, text, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resubmit_internal_evidence(uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_project_evidence_qc(uuid, text, text, text, jsonb, uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_verified_evidence_to_client(uuid, uuid, text, text, jsonb, text, uuid[], text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_or_return_verified_evidence(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.correct_or_withdraw_evidence_release(uuid, text, text, uuid, text, text, jsonb, text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_client_concern_evidence(uuid, text, text, text, text, text, jsonb, uuid, text, boolean, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_client_submission_status(uuid, text, text, text, text, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reply_client_evidence_submission(uuid, text, jsonb) TO authenticated;

-- ------------------------------------------------------------------------------
-- 11. PRIVATE STORAGE BUCKETS & ISOLATED STORAGE RLS POLICIES
-- ------------------------------------------------------------------------------

-- 11A. Dedicated internal-only bucket ('internal-site-evidence') — CLIENTS CATEGORICALLY DENIED
-- Explicit verification & lockdown: never silently preserve a public=true or misconfigured bucket.
DO $$
DECLARE
  v_expected_mimes text[] := ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'application/pdf'
  ];
  v_bucket record;
  v_obj_count bigint := 0;
BEGIN
  SELECT id, public, file_size_limit, allowed_mime_types
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'internal-site-evidence';

  IF NOT FOUND THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('internal-site-evidence', 'internal-site-evidence', false, 52428800, v_expected_mimes);
  ELSE
    IF v_bucket.public IS DISTINCT FROM false THEN
      SELECT count(*) INTO v_obj_count FROM storage.objects WHERE bucket_id = 'internal-site-evidence';
      IF v_obj_count > 0 THEN
        RAISE EXCEPTION 'Security abort: existing storage bucket internal-site-evidence is public=true and contains % object(s). Quarantine or clean objects before continuing.', v_obj_count;
      END IF;
    END IF;

    UPDATE storage.buckets
    SET public = false,
        file_size_limit = 52428800,
        allowed_mime_types = v_expected_mimes
    WHERE id = 'internal-site-evidence';
  END IF;

  SELECT id, public, file_size_limit, allowed_mime_types
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'internal-site-evidence';

  IF NOT FOUND
     OR v_bucket.public IS DISTINCT FROM false
     OR v_bucket.file_size_limit IS DISTINCT FROM 52428800
     OR v_bucket.allowed_mime_types IS DISTINCT FROM v_expected_mimes
  THEN
    RAISE EXCEPTION 'Security verification failed for storage bucket internal-site-evidence.';
  END IF;
END $$;

DROP POLICY IF EXISTS "internal_site_evidence_storage_select" ON storage.objects;
CREATE POLICY "internal_site_evidence_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'internal-site-evidence'
    AND public.auth_can_read_internal_evidence_object(name, auth.uid())
  );

DROP POLICY IF EXISTS "internal_site_evidence_storage_insert" ON storage.objects;
CREATE POLICY "internal_site_evidence_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'internal-site-evidence'
    AND public.auth_can_insert_internal_evidence_object(name, auth.uid())
  );

DROP POLICY IF EXISTS "internal_site_evidence_storage_delete" ON storage.objects;
CREATE POLICY "internal_site_evidence_storage_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'internal-site-evidence'
    AND public.auth_is_leadership(auth.uid())
  );

-- 11B. Dedicated client-released bucket ('released-client-evidence')
-- Clients ONLY read objects linked to an active non-withdrawn release matching their audience scope.
DO $$
DECLARE
  v_expected_mimes text[] := ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'application/pdf'
  ];
  v_bucket record;
  v_obj_count bigint := 0;
BEGIN
  SELECT id, public, file_size_limit, allowed_mime_types
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'released-client-evidence';

  IF NOT FOUND THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('released-client-evidence', 'released-client-evidence', false, 52428800, v_expected_mimes);
  ELSE
    IF v_bucket.public IS DISTINCT FROM false THEN
      SELECT count(*) INTO v_obj_count FROM storage.objects WHERE bucket_id = 'released-client-evidence';
      IF v_obj_count > 0 THEN
        RAISE EXCEPTION 'Security abort: existing storage bucket released-client-evidence is public=true and contains % object(s). Quarantine or clean objects before continuing.', v_obj_count;
      END IF;
    END IF;

    UPDATE storage.buckets
    SET public = false,
        file_size_limit = 52428800,
        allowed_mime_types = v_expected_mimes
    WHERE id = 'released-client-evidence';
  END IF;

  SELECT id, public, file_size_limit, allowed_mime_types
  INTO v_bucket
  FROM storage.buckets
  WHERE id = 'released-client-evidence';

  IF NOT FOUND
     OR v_bucket.public IS DISTINCT FROM false
     OR v_bucket.file_size_limit IS DISTINCT FROM 52428800
     OR v_bucket.allowed_mime_types IS DISTINCT FROM v_expected_mimes
  THEN
    RAISE EXCEPTION 'Security verification failed for storage bucket released-client-evidence.';
  END IF;
END $$;

DROP POLICY IF EXISTS "released_client_evidence_storage_select" ON storage.objects;
CREATE POLICY "released_client_evidence_storage_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'released-client-evidence'
    AND public.auth_can_read_released_evidence_object(name, auth.uid())
  );

DROP POLICY IF EXISTS "released_client_evidence_storage_insert" ON storage.objects;
CREATE POLICY "released_client_evidence_storage_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'released-client-evidence'
    AND public.auth_can_release_evidence(auth.uid())
    AND left(name, 1) <> '/'
    AND position('..' in name) = 0
    AND COALESCE(array_length(storage.foldername(name), 1), 0) >= 2
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (
      public.auth_is_portal_manager(auth.uid())
      OR (
        CASE
          WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            THEN public.auth_is_assigned_to_project(((storage.foldername(name))[1])::uuid, auth.uid())
          ELSE false
        END
      )
    )
  );

DROP POLICY IF EXISTS "released_client_evidence_storage_delete" ON storage.objects;
CREATE POLICY "released_client_evidence_storage_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'released-client-evidence'
    AND public.auth_is_leadership(auth.uid())
  );

-- ------------------------------------------------------------------------------
-- 12. REAL-TIME NOTIFICATION TRIGGERS (IDEMPOTENT, REDACTED, ROLE-TARGETED)
-- ------------------------------------------------------------------------------

-- 12A. Internal evidence uploaded/resubmitted -> notify Management globally & assigned Technical/QC officers (exclude uploader)
CREATE OR REPLACE FUNCTION public.trg_notify_project_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tech_uid uuid;
BEGIN
  IF (TG_OP = 'INSERT')
     OR (TG_OP = 'UPDATE' AND OLD.workflow_status IS DISTINCT FROM NEW.workflow_status AND NEW.workflow_status = 'internal_pending_verification')
  THEN
    IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
      PERFORM public.internal_notify_roles(
        ARRAY['management', 'executive_director'],
        NEW.submitted_by,
        CASE WHEN TG_OP = 'INSERT'
          THEN 'New Site Evidence Pending QC: ' || NEW.evidence_ref
          ELSE 'Resubmitted Site Evidence Pending QC: ' || NEW.evidence_ref
        END,
        'Internal evidence "' || NEW.title || '" (' || NEW.area_label || ') requires Technical/QC verification.',
        'approval_request',
        'technical_qc',
        'normal',
        'project_evidence',
        NEW.id,
        NEW.project_id,
        '/technical',
        'project_evidence_pending:' || NEW.id::text || ':v' || NEW.current_version::text,
        jsonb_build_object('evidence_ref', NEW.evidence_ref, 'version', NEW.current_version),
        NEW.submitted_by
      );
    END IF;

    IF to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
      FOR v_tech_uid IN
        SELECT DISTINCT ur.user_id
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.profiles p ON p.id = ur.user_id
        WHERE lower(r.slug) = 'technical'
          AND p.status::text = 'active'
          AND ur.user_id IS DISTINCT FROM NEW.submitted_by
          AND public.auth_is_assigned_to_project(NEW.project_id, ur.user_id)
      LOOP
        PERFORM public.internal_create_notification(
          v_tech_uid,
          NEW.submitted_by,
          CASE WHEN TG_OP = 'INSERT'
            THEN 'New Site Evidence Pending QC: ' || NEW.evidence_ref
            ELSE 'Resubmitted Site Evidence Pending QC: ' || NEW.evidence_ref
          END,
          'Internal evidence "' || NEW.title || '" (' || NEW.area_label || ') requires Technical/QC verification.',
          'approval_request',
          'technical_qc',
          'normal',
          'project_evidence',
          NEW.id,
          NEW.project_id,
          '/technical',
          'project_evidence_pending:' || NEW.id::text || ':v' || NEW.current_version::text,
          jsonb_build_object('evidence_ref', NEW.evidence_ref, 'version', NEW.current_version)
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_notify_project_evidence() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_notify_project_evidence ON public.project_evidence;
CREATE TRIGGER trg_notify_project_evidence
  AFTER INSERT OR UPDATE OF workflow_status, current_version ON public.project_evidence
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_notify_project_evidence();

-- 12B. QC verification decision -> notify Release Queue (if verified) OR submitter (if rejected/clarification)
-- NEVER notifies clients!
CREATE OR REPLACE FUNCTION public.trg_notify_evidence_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ev public.project_evidence%ROWTYPE;
BEGIN
  SELECT * INTO v_ev FROM public.project_evidence WHERE id = NEW.evidence_id;

  IF NEW.decision = 'verified' THEN
    IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
      PERFORM public.internal_notify_roles(
        ARRAY['management', 'executive_director', 'admin'],
        NEW.reviewer_id,
        'Evidence QC Verified — Ready for Release: ' || COALESCE(v_ev.evidence_ref, NEW.verification_ref),
        'QC approved "' || COALESCE(v_ev.title, 'Site Evidence') || '" (' || COALESCE(v_ev.area_label, '') || '). Pending authorised Client Release.',
        'approval_request',
        'client_portal',
        'normal',
        'evidence_verification_records',
        NEW.id,
        NEW.project_id,
        '/management/client-portal',
        'evidence_qc_verified:' || NEW.id::text,
        jsonb_build_object('verification_ref', NEW.verification_ref, 'evidence_id', NEW.evidence_id),
        v_ev.submitted_by
      );
    END IF;
  END IF;

  IF v_ev.submitted_by IS NOT NULL
     AND to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL
  THEN
    PERFORM public.internal_create_notification(
      v_ev.submitted_by,
      NEW.reviewer_id,
      CASE NEW.decision
        WHEN 'verified' THEN 'Site Evidence QC Verified: ' || v_ev.evidence_ref
        WHEN 'rejected' THEN 'Site Evidence QC Rejected: ' || v_ev.evidence_ref
        WHEN 'additional_evidence_requested' THEN 'Additional Evidence Requested: ' || v_ev.evidence_ref
        ELSE 'Corrective Work Requested: ' || v_ev.evidence_ref
      END,
      CASE NEW.decision
        WHEN 'verified' THEN 'Your upload "' || v_ev.title || '" passed QC inspection (still internal until Client Release).'
        ELSE 'QC decision on "' || v_ev.title || '": ' || LEFT(NEW.findings_summary, 180)
      END,
      'approval_decision',
      'technical_qc',
      CASE WHEN NEW.decision = 'verified' THEN 'normal' ELSE 'high' END,
      'evidence_verification_records',
      NEW.id,
      NEW.project_id,
      '/supervisor',
      'evidence_qc_submitter:' || NEW.id::text,
      jsonb_build_object('decision', NEW.decision, 'verification_ref', NEW.verification_ref)
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_notify_evidence_verification() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_notify_evidence_verification ON public.evidence_verification_records;
CREATE TRIGGER trg_notify_evidence_verification
  AFTER INSERT ON public.evidence_verification_records
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_notify_evidence_verification();

-- 12C. Authorised Client Release -> notify eligible project client users ONLY on 'released' / 'corrected'
CREATE OR REPLACE FUNCTION public.trg_notify_evidence_client_release()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client_uid uuid;
BEGIN
  IF NEW.release_status IN ('released', 'corrected') AND NEW.is_active_release = true THEN
    IF to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
      FOR v_client_uid IN
        SELECT DISTINCT COALESCE(cpa.user_id, cc.user_id) AS uid
        FROM public.client_project_access cpa
        JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
        JOIN public.clients c ON c.id = cpa.client_id
        JOIN public.profiles p ON p.id = COALESCE(cpa.user_id, cc.user_id)
        WHERE cpa.project_id = NEW.project_id
          AND cpa.is_active = true
          AND cpa.revoked_at IS NULL
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true
          AND p.status::text = 'active'
          AND (
            NEW.audience_scope = 'client_and_partner'
            OR (
              NEW.audience_scope = 'all_authorized_clients'
              AND lower(COALESCE(cpa.party_role, cc.party_role, 'owner')) NOT IN ('main_contractor', 'subcontractor')
            )
            OR (
              NEW.audience_scope = 'primary_client_only'
              AND (
                COALESCE(cc.is_primary_contact, false) = true
                OR COALESCE(cpa.authority_level, cc.authority_level, 1) >= 3
                OR lower(COALESCE(cpa.party_role, cc.party_role, 'owner')) IN ('owner', 'diaspora_owner', 'corporate_client')
              )
            )
            OR (
              NEW.audience_scope = 'selected_contacts'
              AND cc.id = ANY(COALESCE(NEW.target_contact_ids, '{}'::uuid[]))
            )
          )
      LOOP
        PERFORM public.internal_create_notification(
          v_client_uid,
          NEW.released_by,
          CASE WHEN NEW.release_status = 'corrected'
            THEN 'Updated Project Evidence Released: ' || NEW.client_facing_title
            ELSE 'New Verified Project Update: ' || NEW.client_facing_title
          END,
          'Verified progress evidence for ' || NEW.area_label || ' is now available in your Client Portal.',
          'communication',
          'client_portal',
          'normal',
          'evidence_client_releases',
          NEW.id,
          NEW.project_id,
          '/client-portal',
          'evidence_client_release:' || NEW.id::text || ':' || v_client_uid::text,
          jsonb_build_object('release_ref', NEW.release_ref, 'release_status', NEW.release_status)
        );
      END LOOP;
    END IF;
  ELSIF NEW.release_status IN ('returned_for_clarification', 'rejected_for_release', 'withdrawn') THEN
    IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
      PERFORM public.internal_notify_roles(
        ARRAY['management', 'executive_director'],
        NEW.released_by,
        'Client Release ' || upper(replace(NEW.release_status, '_', ' ')) || ': ' || NEW.release_ref,
        COALESCE(NEW.release_reason_note, 'A client release status action was recorded internally.'),
        'status_update',
        'client_portal',
        'high',
        'evidence_client_releases',
        NEW.id,
        NEW.project_id,
        '/management/client-portal',
        'evidence_release_internal:' || NEW.id::text,
        jsonb_build_object('release_ref', NEW.release_ref, 'release_status', NEW.release_status),
        NULL
      );
    END IF;

    IF to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
      FOR v_client_uid IN
        SELECT DISTINCT ur.user_id
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.profiles p ON p.id = ur.user_id
        WHERE lower(r.slug) = 'technical'
          AND p.status::text = 'active'
          AND public.auth_is_assigned_to_project(NEW.project_id, ur.user_id)
      LOOP
        PERFORM public.internal_create_notification(
          v_client_uid,
          NEW.released_by,
          'Client Release ' || upper(replace(NEW.release_status, '_', ' ')) || ': ' || NEW.release_ref,
          COALESCE(NEW.release_reason_note, 'A client release status action was recorded internally.'),
          'status_update',
          'client_portal',
          'high',
          'evidence_client_releases',
          NEW.id,
          NEW.project_id,
          '/technical',
          'evidence_release_internal:' || NEW.id::text,
          jsonb_build_object('release_ref', NEW.release_ref, 'release_status', NEW.release_status)
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_notify_evidence_client_release() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_notify_evidence_client_release ON public.evidence_client_releases;
CREATE TRIGGER trg_notify_evidence_client_release
  AFTER INSERT ON public.evidence_client_releases
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_notify_evidence_client_release();

-- 12D. Client-submitted concern/evidence -> redacted notification with subject exclusion & project-scoped Technical delivery
CREATE OR REPLACE FUNCTION public.trg_notify_client_submitted_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tech_uid uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_confidential = true THEN
      IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
        PERFORM public.internal_notify_roles(
          ARRAY['management', 'executive_director'],
          NEW.submitted_by,
          'Confidential Client Escalation: ' || NEW.submission_ref,
          'A confidential client concern has been submitted for Leadership-only review.',
          'confidential_escalation',
          'requests_complaints',
          'urgent',
          'client_submitted_evidence',
          NEW.id,
          NEW.project_id,
          '/management/client-portal',
          'client_sub_conf:' || NEW.id::text,
          jsonb_build_object('submission_ref', NEW.submission_ref, 'confidential', true),
          NEW.subject_user_id
        );
      END IF;
    ELSE
      IF to_regprocedure('public.internal_notify_roles(text[],uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb,uuid)') IS NOT NULL THEN
        PERFORM public.internal_notify_roles(
          ARRAY['management', 'executive_director', 'admin'],
          NEW.submitted_by,
          'Client Concern / Evidence Submitted: ' || NEW.submission_ref,
          'Client submitted "' || NEW.title || '" (' || NEW.area_label || ') for internal review.',
          'communication',
          'requests_complaints',
          CASE WHEN NEW.urgency IN ('high', 'urgent') THEN 'high' ELSE 'normal' END,
          'client_submitted_evidence',
          NEW.id,
          NEW.project_id,
          '/management/client-portal',
          'client_sub_open:' || NEW.id::text,
          jsonb_build_object('submission_ref', NEW.submission_ref, 'category', NEW.category),
          NEW.subject_user_id
        );
      END IF;

      IF to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
        FOR v_tech_uid IN
          SELECT DISTINCT ur.user_id
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          JOIN public.profiles p ON p.id = ur.user_id
          WHERE lower(r.slug) = 'technical'
            AND p.status::text = 'active'
            AND (NEW.subject_user_id IS NULL OR ur.user_id <> NEW.subject_user_id)
            AND public.auth_is_assigned_to_project(NEW.project_id, ur.user_id)
        LOOP
          PERFORM public.internal_create_notification(
            v_tech_uid,
            NEW.submitted_by,
            'Client Concern / Evidence Submitted: ' || NEW.submission_ref,
            'Client submitted "' || NEW.title || '" (' || NEW.area_label || ') for internal review.',
            'communication',
            'requests_complaints',
            CASE WHEN NEW.urgency IN ('high', 'urgent') THEN 'high' ELSE 'normal' END,
            'client_submitted_evidence',
            NEW.id,
            NEW.project_id,
            '/technical',
            'client_sub_open:' || NEW.id::text,
            jsonb_build_object('submission_ref', NEW.submission_ref, 'category', NEW.category)
          );
        END LOOP;
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.workflow_status IS DISTINCT FROM NEW.workflow_status THEN
    IF NEW.submitted_by IS NOT NULL
       AND to_regprocedure('public.internal_create_notification(uuid,uuid,text,text,text,text,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL
    THEN
      PERFORM public.internal_create_notification(
        NEW.submitted_by,
        COALESCE(NEW.resolved_by, NEW.reviewed_by, NEW.assigned_reviewer_id),
        'Submission Update (' || NEW.submission_ref || ')',
        'Status updated to: ' || initcap(replace(NEW.workflow_status, '_', ' ')) || '.',
        'status_update',
        'requests_complaints',
        CASE WHEN NEW.workflow_status = 'clarification_requested' THEN 'high' ELSE 'normal' END,
        'client_submitted_evidence',
        NEW.id,
        NEW.project_id,
        '/client-portal',
        'client_sub_status:' || NEW.id::text || ':' || NEW.workflow_status,
        jsonb_build_object('submission_ref', NEW.submission_ref, 'status', NEW.workflow_status)
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_notify_client_submitted_evidence() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_notify_client_submitted_evidence ON public.client_submitted_evidence;
CREATE TRIGGER trg_notify_client_submitted_evidence
  AFTER INSERT OR UPDATE OF workflow_status ON public.client_submitted_evidence
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_notify_client_submitted_evidence();

-- ------------------------------------------------------------------------------
-- 13. SAFE COMPATIBILITY UPGRADE FOR public.client_requests_complaints TRIGGER
--     Hardens trg_guard_complaint_conflict_of_interest() to preserve subject COI
--     exclusion, confidentiality/Leadership controls, and independent reviewer
--     synchronization from update_client_submission_status().
-- ------------------------------------------------------------------------------
DO $compat$
BEGIN
  IF to_regclass('public.client_requests_complaints') IS NOT NULL THEN
    ALTER TABLE public.client_requests_complaints
      ADD COLUMN IF NOT EXISTS independent_reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

    CREATE INDEX IF NOT EXISTS idx_client_req_cmp_reviewer
      ON public.client_requests_complaints (independent_reviewer_id)
      WHERE independent_reviewer_id IS NOT NULL;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.trg_guard_complaint_conflict_of_interest()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $inner$
      DECLARE
        v_uid uuid := auth.uid();
      BEGIN
        IF v_uid IS NOT NULL THEN
          -- 1. Universal Conflict-of-Interest exclusion FIRST across both old & new subject
          IF (OLD.subject_user_id IS NOT NULL AND v_uid = OLD.subject_user_id)
             OR (NEW.subject_user_id IS NOT NULL AND v_uid = NEW.subject_user_id)
          THEN
            RAISE EXCEPTION 'Conflict of interest: You cannot modify or close a complaint concerning yourself.'
              USING ERRCODE = '42501';
          END IF;

          -- 2. Non-staff cannot mutate internal complaint handling records
          IF NOT public.auth_is_active(v_uid) OR NOT public.auth_is_internal_staff(v_uid) THEN
            RAISE EXCEPTION 'Clients cannot directly modify ticket triage or resolution records.'
              USING ERRCODE = '42501';
          END IF;

          -- 3. Confidential Management complaints restricted to Leadership or assigned independent reviewer
          IF OLD.is_confidential_management = true
             AND NOT public.auth_is_leadership(v_uid)
             AND v_uid IS DISTINCT FROM OLD.independent_reviewer_id
          THEN
            RAISE EXCEPTION 'Confidential Management complaints can only be controlled by Management, Executive Director, or the assigned independent reviewer.'
              USING ERRCODE = '42501';
          END IF;

          -- 4. Only Leadership may alter confidentiality, subject_user_id, or independent_reviewer_id
          IF (
            NEW.is_confidential_management IS DISTINCT FROM OLD.is_confidential_management
            OR NEW.subject_user_id IS DISTINCT FROM OLD.subject_user_id
            OR NEW.independent_reviewer_id IS DISTINCT FROM OLD.independent_reviewer_id
          ) AND NOT public.auth_is_leadership(v_uid) THEN
            RAISE EXCEPTION 'Only Management or Executive Director may change confidentiality or independent reviewer assignments.'
              USING ERRCODE = '42501';
          END IF;

          -- 5. Validate new independent_reviewer_id is active authorized staff and not the subject
          IF NEW.independent_reviewer_id IS DISTINCT FROM OLD.independent_reviewer_id
             AND NEW.independent_reviewer_id IS NOT NULL
          THEN
            IF NEW.subject_user_id IS NOT NULL AND NEW.independent_reviewer_id = NEW.subject_user_id THEN
              RAISE EXCEPTION 'Conflict of interest: The named subject cannot be assigned as independent reviewer.'
                USING ERRCODE = '42501';
            END IF;
            IF NOT public.internal_user_can_review_client_submissions(NEW.independent_reviewer_id) THEN
              RAISE EXCEPTION 'Assigned independent reviewer must be active internal staff with review authority.'
                USING ERRCODE = '42501';
            END IF;
          END IF;

          -- 6. Preserve reporter, reference, project, client, and record kind immutability
          IF NEW.submitted_by_user_id IS DISTINCT FROM OLD.submitted_by_user_id
             OR NEW.submitted_by_contact_id IS DISTINCT FROM OLD.submitted_by_contact_id
             OR NEW.reference_no IS DISTINCT FROM OLD.reference_no
             OR NEW.project_id IS DISTINCT FROM OLD.project_id
             OR NEW.client_id IS DISTINCT FROM OLD.client_id
             OR NEW.record_kind IS DISTINCT FROM OLD.record_kind
             OR NEW.created_at IS DISTINCT FROM OLD.created_at
          THEN
            RAISE EXCEPTION 'Original complaint reference, project, and submitter identity are immutable.'
              USING ERRCODE = '42501';
          END IF;

          -- 7. Server-derive resolution actor metadata when resolving/closing
          IF NEW.status IN ('resolved', 'closed') AND OLD.status IS DISTINCT FROM NEW.status THEN
            NEW.resolved_by := v_uid;
            NEW.resolved_by_name := public.auth_resolve_profile_display_name(v_uid);
            NEW.resolved_at := COALESCE(NEW.resolved_at, now());
          END IF;
        END IF;

        NEW.updated_at := now();
        RETURN NEW;
      END;
      $inner$;
    $fn$;

    REVOKE ALL ON FUNCTION public.trg_guard_complaint_conflict_of_interest() FROM PUBLIC, anon, authenticated;

    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgname = 'trg_complaint_conflict_guard'
        AND tgrelid = 'public.client_requests_complaints'::regclass
        AND NOT tgisinternal
    ) THEN
      CREATE TRIGGER trg_complaint_conflict_guard
        BEFORE UPDATE ON public.client_requests_complaints
        FOR EACH ROW
        EXECUTE FUNCTION public.trg_guard_complaint_conflict_of_interest();
    END IF;
  END IF;
END $compat$;

COMMIT;
