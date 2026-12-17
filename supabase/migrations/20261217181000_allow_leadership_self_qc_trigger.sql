-- Davejoe Interiors: exempt active leadership from the database QC uploader guard.
-- The review_project_evidence_qc RPC already allows active Admin, Management / CEO,
-- and Executive Director self-approval through auth_is_portal_manager(). This trigger
-- must apply the same exception or it will reject the RPC's INSERT after authorization.
-- Other QC reviewers remain subject to separation of duties.
BEGIN;

CREATE OR REPLACE FUNCTION public.trg_guard_evidence_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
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

  -- Management / CEO, Executive Director and Admin have explicit QC oversight authority.
  -- They may self-verify; all other reviewers remain subject to separation of duties.
  IF v_ev.submitted_by = NEW.reviewer_id
     AND NOT public.auth_is_portal_manager(v_uid)
  THEN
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
$function$;

COMMIT;
