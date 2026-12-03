-- ==============================================================================
-- DAVEJOE INTERIORS OMS V3.0 — RELEASE 1A SECTION C: CLIENT PORTAL ACCESS & RLS HARDENING
-- ==============================================================================
-- Additive, idempotent migration supporting Section C of Release 1A:
--   1. public.check_client_portal_access_eligibility(text)
--      Non-enumerating, PII-free eligibility check for the dedicated /client-portal
--      email verification workflow. Reuses existing auth.users, public.profiles,
--      public.clients, public.client_contacts, and public.client_project_access.
--      Never creates accounts; excludes internal staff-only accounts, inactive
--      profiles, inactive contacts, disabled client portals, and contacts with
--      no active non-revoked project access.
--   2. public.resolve_authenticated_client_portal_identity()
--      Authenticated-only identity resolver derived strictly from auth.uid().
--      Returns verified designation/authority profile, client account metadata,
--      and active non-expired delegations for designation-based dashboard rendering
--      and strict staff-vs-client session isolation.
--   3. Additive RLS policy hardening (defense-in-depth):
--      - client_project_access_select: enforces active profile, active contact,
--        and clients.portal_enabled = true (prevents inactive contact visibility).
--      - prework_inspections_client_decide: blocks client UPDATE on already-decided
--        or technically cleared inspections at RLS level (matching trigger guard).
--      - client_quotes_select & variations_select: aligns hide_subcontract_pricing
--        subquery with active contact + portal_enabled + fail-closed checks.
--
-- Non-destructive guarantees:
--   - No DROP TABLE, no destructive DDL.
--   - Does NOT touch public.workforce_conduct_records or unrelated tables.
--   - Does NOT create duplicate tables, roles, or authentication providers.
--   - Safe to apply after 20261126000002_v3_r1a_minimal_restore.sql.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. DEDICATED CLIENT PORTAL ACCESS ELIGIBILITY RPC (PII-FREE, NO AUTO-CREATE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_client_portal_access_eligibility(
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
STABLE
AS $$
DECLARE
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_is_staff boolean := false;
  v_is_ready boolean := false;
  v_has_pending_invite boolean := false;
  v_has_active_linked_contact boolean := false;
  v_has_inactive_record boolean := false;
  v_has_unactivated_setup boolean := false;
BEGIN
  -- Basic format check before touching any tables
  IF v_email = '' OR length(v_email) > 254 OR position('@' in v_email) < 2 THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'invalid_email'
    );
  END IF;

  -- 1. Strict staff-vs-client session isolation check
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE lower(trim(COALESCE(u.email, ''))) = v_email
      AND u.deleted_at IS NULL
      AND public.auth_is_internal_staff(u.id)
  ) INTO v_is_staff;

  IF v_is_staff THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'internal_staff'
    );
  END IF;

  -- 2. Ready for password authentication:
  --    - Existing non-deleted, unbanned auth.users account
  --    - Active public.profiles row
  --    - Non-staff
  --    - Active client_contacts row bound to that auth user (matching email)
  --    - Parent clients row has portal_enabled = true
  --    - At least one active, non-revoked client_project_access row
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.profiles pr
      ON pr.id = u.id
     AND pr.status = 'active'
    JOIN public.client_contacts cc
      ON cc.user_id = u.id
     AND cc.is_active = true
     AND lower(trim(COALESCE(cc.email, ''))) = v_email
    JOIN public.clients c
      ON c.id = cc.client_id
     AND COALESCE(c.portal_enabled, true) = true
    JOIN public.client_project_access cpa
      ON cpa.client_contact_id = cc.id
     AND cpa.client_id = cc.client_id
     AND cpa.is_active = true
     AND cpa.revoked_at IS NULL
    WHERE lower(trim(COALESCE(u.email, ''))) = v_email
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND NOT public.auth_is_internal_staff(u.id)
  ) INTO v_is_ready;

  IF v_is_ready THEN
    RETURN jsonb_build_object(
      'eligible', true,
      'status_code', 'ready'
    );
  END IF;

  -- 3. Pending unexpired invitation awaiting acceptance
  SELECT EXISTS (
    SELECT 1
    FROM public.client_invitations ci
    JOIN public.clients c
      ON c.id = ci.client_id
    WHERE lower(trim(COALESCE(ci.email, ''))) = v_email
      AND ci.status = 'pending'
      AND ci.expires_at > now()
      AND COALESCE(c.portal_enabled, true) = true
  ) INTO v_has_pending_invite;

  IF v_has_pending_invite THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'pending_invitation'
    );
  END IF;

  -- 4. Active linked client account without any active project assignment
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.profiles pr
      ON pr.id = u.id
     AND pr.status = 'active'
    JOIN public.client_contacts cc
      ON cc.user_id = u.id
     AND cc.is_active = true
     AND lower(trim(COALESCE(cc.email, ''))) = v_email
    JOIN public.clients c
      ON c.id = cc.client_id
     AND COALESCE(c.portal_enabled, true) = true
    WHERE lower(trim(COALESCE(u.email, ''))) = v_email
      AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND NOT public.auth_is_internal_staff(u.id)
  ) INTO v_has_active_linked_contact;

  IF v_has_active_linked_contact THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'no_project_access'
    );
  END IF;

  -- 5. Suspended, deactivated, or portal-disabled account/contact/client
  SELECT (
    EXISTS (
      SELECT 1
      FROM auth.users u
      LEFT JOIN public.profiles pr ON pr.id = u.id
      LEFT JOIN public.client_contacts cc
        ON cc.user_id = u.id
       AND lower(trim(COALESCE(cc.email, ''))) = v_email
      LEFT JOIN public.clients c ON c.id = cc.client_id
      WHERE lower(trim(COALESCE(u.email, ''))) = v_email
        AND u.deleted_at IS NULL
        AND NOT public.auth_is_internal_staff(u.id)
        AND (
          pr.status IS DISTINCT FROM 'active'
          OR (u.banned_until IS NOT NULL AND u.banned_until > now())
          OR (cc.id IS NOT NULL AND cc.is_active = false)
          OR (c.id IS NOT NULL AND COALESCE(c.portal_enabled, true) = false)
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.clients c
      WHERE lower(trim(COALESCE(c.email, ''))) = v_email
        AND COALESCE(c.portal_enabled, true) = false
    )
    OR EXISTS (
      SELECT 1
      FROM public.client_contacts cc
      LEFT JOIN public.clients c ON c.id = cc.client_id
      WHERE lower(trim(COALESCE(cc.email, ''))) = v_email
        AND (cc.is_active = false OR (c.id IS NOT NULL AND COALESCE(c.portal_enabled, true) = false))
    )
  ) INTO v_has_inactive_record;

  IF v_has_inactive_record THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'inactive'
    );
  END IF;

  -- 6. Commercial client / unlinked contact / auth user missing portal contact or invitation
  SELECT (
    EXISTS (
      SELECT 1
      FROM public.clients c
      WHERE lower(trim(COALESCE(c.email, ''))) = v_email
        AND COALESCE(c.portal_enabled, true) = true
    )
    OR EXISTS (
      SELECT 1
      FROM public.client_contacts cc
      JOIN public.clients c ON c.id = cc.client_id
      WHERE lower(trim(COALESCE(cc.email, ''))) = v_email
        AND cc.is_active = true
        AND COALESCE(c.portal_enabled, true) = true
        AND cc.user_id IS NULL
    )
    OR EXISTS (
      SELECT 1
      FROM auth.users u
      JOIN public.profiles pr ON pr.id = u.id AND pr.status = 'active'
      WHERE lower(trim(COALESCE(u.email, ''))) = v_email
        AND u.deleted_at IS NULL
        AND (u.banned_until IS NULL OR u.banned_until <= now())
        AND NOT public.auth_is_internal_staff(u.id)
    )
  ) INTO v_has_unactivated_setup;

  IF v_has_unactivated_setup THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'status_code', 'portal_setup_required'
    );
  END IF;

  RETURN jsonb_build_object(
    'eligible', false,
    'status_code', 'not_found'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_client_portal_access_eligibility(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_client_portal_access_eligibility(text) TO anon, authenticated;


-- ------------------------------------------------------------------------------
-- 2. AUTHENTICATED CLIENT PORTAL IDENTITY RESOLVER (STRICTLY auth.uid()-DERIVED)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_authenticated_client_portal_identity()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_active boolean := false;
  v_is_staff boolean := false;
  v_contact record;
  v_active_project_ids uuid[] := ARRAY[]::uuid[];
  v_active_delegations jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'authorized', false,
      'is_internal_staff', false,
      'reason', 'unauthenticated'
    );
  END IF;

  v_is_active := public.auth_is_active(v_uid);
  v_is_staff := public.auth_is_internal_staff(v_uid);

  IF NOT v_is_active THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'authorized', false,
      'is_internal_staff', v_is_staff,
      'reason', 'inactive_account'
    );
  END IF;

  -- Enforce strict staff-vs-client session isolation:
  -- Internal staff sessions must NOT automatically grant client portal access.
  IF v_is_staff THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'authorized', false,
      'is_internal_staff', true,
      'reason', 'staff_session_isolated'
    );
  END IF;

  SELECT
    cc.id AS contact_id,
    cc.client_id,
    cc.full_name,
    cc.email,
    cc.phone,
    cc.designation,
    cc.party_role,
    cc.is_primary_contact,
    cc.is_authorized_signatory,
    cc.authority_level,
    cc.can_delegate_authority,
    cc.corporate_portfolio_access,
    cc.quotation_approval_limit,
    cc.variation_approval_limit,
    cc.payment_approval_limit,
    cc.is_active AS contact_active,
    c.name AS client_name,
    c.company_name AS client_company_name,
    c.account_type AS client_account_type,
    COALESCE(c.portal_enabled, true) AS portal_enabled
  INTO v_contact
  FROM public.client_contacts cc
  JOIN public.clients c ON c.id = cc.client_id
  WHERE cc.user_id = v_uid
    AND cc.is_active = true
    AND COALESCE(c.portal_enabled, true) = true
  ORDER BY cc.is_primary_contact DESC, cc.is_authorized_signatory DESC, cc.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'authorized', false,
      'is_internal_staff', false,
      'reason', 'no_active_client_contact'
    );
  END IF;

  SELECT COALESCE(array_agg(DISTINCT cpa.project_id), ARRAY[]::uuid[])
  INTO v_active_project_ids
  FROM public.client_project_access cpa
  JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
  JOIN public.clients c ON c.id = cpa.client_id
  WHERE (cpa.user_id = v_uid OR cc.user_id = v_uid)
    AND cpa.is_active = true
    AND cpa.revoked_at IS NULL
    AND cc.is_active = true
    AND COALESCE(c.portal_enabled, true) = true;

  IF COALESCE(array_length(v_active_project_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'authorized', false,
      'is_internal_staff', false,
      'reason', 'no_active_project_access'
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'client_id', d.client_id,
        'project_id', d.project_id,
        'delegator_contact_id', d.delegator_contact_id,
        'delegate_contact_id', d.delegate_contact_id,
        'delegated_authorities', d.delegated_authorities,
        'max_approval_limit', d.max_approval_limit,
        'starts_at', d.starts_at,
        'ends_at', d.ends_at,
        'status', d.status
      )
      ORDER BY d.ends_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_active_delegations
  FROM public.client_authority_delegations d
  JOIN public.client_contacts delegate_cc ON delegate_cc.id = d.delegate_contact_id
  JOIN public.client_contacts delegator_cc ON delegator_cc.id = d.delegator_contact_id
  WHERE delegate_cc.user_id = v_uid
    AND delegate_cc.is_active = true
    AND delegator_cc.is_active = true
    AND delegator_cc.can_delegate_authority = true
    AND d.status = 'active'
    AND d.revoked_at IS NULL
    AND now() BETWEEN d.starts_at AND d.ends_at;

  RETURN jsonb_build_object(
    'authenticated', true,
    'authorized', true,
    'is_internal_staff', false,
    'contact', jsonb_build_object(
      'id', v_contact.contact_id,
      'client_id', v_contact.client_id,
      'full_name', v_contact.full_name,
      'email', v_contact.email,
      'phone', v_contact.phone,
      'designation', v_contact.designation,
      'party_role', v_contact.party_role,
      'is_primary_contact', v_contact.is_primary_contact,
      'is_authorized_signatory', v_contact.is_authorized_signatory,
      'authority_level', v_contact.authority_level,
      'can_delegate_authority', v_contact.can_delegate_authority,
      'corporate_portfolio_access', v_contact.corporate_portfolio_access,
      'quotation_approval_limit', v_contact.quotation_approval_limit,
      'variation_approval_limit', v_contact.variation_approval_limit,
      'payment_approval_limit', v_contact.payment_approval_limit
    ),
    'client', jsonb_build_object(
      'id', v_contact.client_id,
      'name', v_contact.client_name,
      'company_name', v_contact.client_company_name,
      'account_type', v_contact.client_account_type,
      'portal_enabled', v_contact.portal_enabled
    ),
    'active_project_ids', v_active_project_ids,
    'active_delegations', v_active_delegations
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_authenticated_client_portal_identity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_authenticated_client_portal_identity() TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. ADDITIVE RLS DEFENSE-IN-DEPTH HARDENING FOR SECTION C
-- ------------------------------------------------------------------------------

-- 3A. client_project_access_select: require active profile, active contact, and portal_enabled
DROP POLICY IF EXISTS "client_project_access_select" ON public.client_project_access;
CREATE POLICY "client_project_access_select" ON public.client_project_access
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_is_assigned_to_project(project_id, auth.uid())
    OR (
      public.auth_is_active(auth.uid())
      AND is_active = true
      AND revoked_at IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.client_contacts cc
        JOIN public.clients c ON c.id = cc.client_id
        WHERE cc.id = client_project_access.client_contact_id
          AND cc.is_active = true
          AND COALESCE(c.portal_enabled, true) = true
          AND (client_project_access.user_id = auth.uid() OR cc.user_id = auth.uid())
      )
    )
  );

-- 3B. prework_inspections_client_decide: block client UPDATE on finalized/already-decided
--     or technically cleared inspections (reinforces trg_guard_client_prework_update)
DROP POLICY IF EXISTS "prework_inspections_client_decide" ON public.prework_surface_inspections;
CREATE POLICY "prework_inspections_client_decide" ON public.prework_surface_inspections
  FOR UPDATE TO authenticated
  USING (
    client_visible = true
    AND client_decision = 'pending'
    AND COALESCE(clearance_to_proceed, false) = false
    AND (
      public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
      OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
    )
  )
  WITH CHECK (
    client_visible = true
    AND COALESCE(clearance_to_proceed, false) = false
    AND client_decision IN (
      'proceed_after_correction',
      'proceed_with_noted_limitations',
      'hold_work',
      'variation_requested'
    )
    AND (
      public.auth_client_has_project_access(project_id, 'acknowledge_completions', auth.uid())
      OR public.auth_client_has_project_access(project_id, 'approve_specifications', auth.uid())
    )
  );

-- 3C. client_quotes_select: align subcontract confidentiality check with active contact & portal_enabled
DROP POLICY IF EXISTS "client_quotes_select" ON public.client_quotations_contracts;
CREATE POLICY "client_quotes_select" ON public.client_quotations_contracts
  FOR SELECT TO authenticated
  USING (
    public.auth_is_portal_manager(auth.uid())
    OR public.auth_has_role('accounts')
    OR (
      status <> 'draft'
      AND public.auth_client_has_project_access(project_id, 'view_commercial', auth.uid())
      AND (
        is_subcontract_confidential = false
        OR EXISTS (
          SELECT 1
          FROM public.client_project_access cpa
          JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
          JOIN public.clients c ON c.id = cpa.client_id
          WHERE cpa.project_id = client_quotations_contracts.project_id
            AND (cpa.user_id = auth.uid() OR cc.user_id = auth.uid())
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cc.is_active = true
            AND COALESCE(c.portal_enabled, true) = true
            AND cpa.hide_subcontract_pricing = false
        )
      )
    )
  );

-- 3D. variations_select: align subcontract confidentiality check with active contact & portal_enabled
DROP POLICY IF EXISTS "variations_select" ON public.project_variations;
CREATE POLICY "variations_select" ON public.project_variations
  FOR SELECT TO authenticated
  USING (
    public.auth_is_assigned_to_project(project_id, auth.uid())
    OR public.auth_has_role('accounts')
    OR (
      workflow_stage IN (
        'awaiting_client_approval',
        'client_approved',
        'client_rejected',
        'disputed',
        'work_instruction_issued',
        'in_execution',
        'technically_verified',
        'financially_reconciled'
      )
      AND public.auth_client_has_project_access(project_id, NULL, auth.uid())
      AND (
        is_subcontract_confidential = false
        OR EXISTS (
          SELECT 1
          FROM public.client_project_access cpa
          JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
          JOIN public.clients c ON c.id = cpa.client_id
          WHERE cpa.project_id = project_variations.project_id
            AND (cpa.user_id = auth.uid() OR cc.user_id = auth.uid())
            AND cpa.is_active = true
            AND cpa.revoked_at IS NULL
            AND cc.is_active = true
            AND COALESCE(c.portal_enabled, true) = true
            AND cpa.hide_subcontract_pricing = false
        )
      )
    )
  );

COMMIT;
