-- Allow the three Davejoe leadership roles to approve their own evidence QC.
-- All other reviewer roles remain subject to the separation-of-duties restriction.
-- auth_is_portal_manager checks an active account with one of:
-- admin, management, executive_director.
CREATE OR REPLACE FUNCTION public.review_project_evidence_qc(
  p_evidence_id uuid,
  p_decision text,
  p_findings_summary text,
  p_corrective_instructions text DEFAULT NULL::text,
  p_qc_checklist jsonb DEFAULT '{}'::jsonb,
  p_linked_inspection_id uuid DEFAULT NULL::uuid,
  p_inspection_reference text DEFAULT NULL::text,
  p_supporting_attachments jsonb DEFAULT '[]'::jsonb
)
RETURNS public.evidence_verification_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_ev public.project_evidence%ROWTYPE;
  v_ver public.evidence_verification_records%ROWTYPE;
  v_next_status text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_can_verify_evidence(v_uid) THEN
    RAISE EXCEPTION 'Only authorized internal personnel may perform evidence verification.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_ev
  FROM public.project_evidence
  WHERE id = p_evidence_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Evidence record not found.'
      USING ERRCODE = '42501';
  END IF;

  -- Leadership has explicit QC oversight across project boundaries.
  -- Other reviewers must be assigned to the project or hold the Technical role.
  IF NOT (
    public.auth_is_portal_manager(v_uid)
    OR public.auth_is_assigned_to_project(v_ev.project_id, v_uid)
    OR public.auth_user_has_role('technical', v_uid)
  ) THEN
    RAISE EXCEPTION 'You are not assigned or authorized to verify evidence on this project.'
      USING ERRCODE = '42501';
  END IF;

  -- Self-approval is permitted only for active Admin, Management and Executive Director.
  -- All other QC reviewers must remain independent from the evidence uploader.
  IF v_ev.submitted_by = v_uid
     AND NOT public.auth_is_portal_manager(v_uid)
  THEN
    RAISE EXCEPTION 'Separation of duties: You cannot verify evidence that you submitted yourself.'
      USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN (
    'verified',
    'rejected',
    'additional_evidence_requested',
    'corrective_work_requested'
  ) THEN
    RAISE EXCEPTION 'Unsupported QC decision.'
      USING ERRCODE = '42501';
  END IF;

  IF trim(COALESCE(p_findings_summary, '')) = '' THEN
    RAISE EXCEPTION 'QC findings summary is required.'
      USING ERRCODE = '42501';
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
$function$;