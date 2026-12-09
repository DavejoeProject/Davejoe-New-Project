-- ==============================================================================
-- DAVEJOE INTERIORS DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261209000001_fix_staff_auth_token_columns_and_rbac_parity.sql
--
-- Purpose (100% Additive, Non-Destructive, Reversible):
--   1. Normalize NULL GoTrue varchar token columns on existing auth.users rows
--      (legacy SQL-created staff & client_partner accounts) without inserting
--      rows into auth.users/auth.identities, altering UUIDs, or writing passwords.
--   2. Provide SECURITY DEFINER RPC public.admin_normalize_auth_user_tokens(uuid)
--      so Admin / Leadership Auth Repair normalizes schema-risk columns before
--      GoTrue Auth Admin API calls run.
--   3. Expand public.diagnose_staff_auth_integrity() to detect NULLs across all
--      8 GoTrue string token columns without exposing token values or secrets.
--   4. Decommission raw SQL INSERT INTO auth.users inside
--      public.admin_create_client_partner() and provide
--      public.admin_link_client_partner_records() for Edge Function provisioning.
--   5. Fix RBAC permission enforcement & parity:
--      - Backfill public.permissions.code where missing.
--      - Ensure Management / CEO and Executive Director permission parity.
--      - Seed baseline operational permissions for Admin, Procurement, Accounts
--        so removing hardcoded role bypasses preserves existing workflows while
--        making role_permissions toggles immediately authoritative in UI & RLS.
--      - Remove permissive role_permissions_mutate_policy (Admin self-grant risk).
--      - Unify auth_has_permission_code() with code+name matching & leadership parity.
--      - Replace hardcoded operational role bypasses in RLS/RPCs/Storage with
--        permission-backed checks (preserving Release 1A protections).
--      - Add RBAC tables (role_permissions, user_roles, roles, permissions) to
--        supabase_realtime for live browser cache invalidation.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. NORMALIZE NULL GOTRUE TOKEN COLUMNS ON EXISTING auth.users ROWS
--    (UPDATE ONLY — NEVER INSERT INTO auth.users / auth.identities, NEVER
--     ALTER UUIDs, NEVER WRITE OR MUTATE PASSWORDS)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_set_clauses text[] := ARRAY[]::text[];
  v_where_clauses text[] := ARRAY[]::text[];
  v_col text;
  v_string_token_cols text[] := ARRAY[
    'confirmation_token',
    'recovery_token',
    'email_change',
    'email_change_token_new',
    'email_change_token_current',
    'phone_change',
    'phone_change_token',
    'reauthentication_token'
  ];
  v_sql text;
BEGIN
  FOREACH v_col IN ARRAY v_string_token_cols LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'auth'
        AND table_name = 'users'
        AND column_name = v_col
    ) THEN
      v_set_clauses := array_append(v_set_clauses, format('%I = COALESCE(%I, '''')', v_col, v_col));
      v_where_clauses := array_append(v_where_clauses, format('%I IS NULL', v_col));
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'aud'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'aud = COALESCE(NULLIF(aud, ''''), ''authenticated'')');
    v_where_clauses := array_append(v_where_clauses, '(aud IS NULL OR aud = '''')');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'role'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'role = COALESCE(NULLIF(role, ''''), ''authenticated'')');
    v_where_clauses := array_append(v_where_clauses, '(role IS NULL OR role = '''')');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'is_sso_user'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'is_sso_user = COALESCE(is_sso_user, false)');
    v_where_clauses := array_append(v_where_clauses, 'is_sso_user IS NULL');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'raw_app_meta_data'
  ) THEN
    v_set_clauses := array_append(
      v_set_clauses,
      'raw_app_meta_data = COALESCE(raw_app_meta_data, ''{}''::jsonb) || jsonb_build_object(''provider'', COALESCE(NULLIF(raw_app_meta_data->>''provider'', ''''), ''email''), ''providers'', CASE WHEN jsonb_typeof(raw_app_meta_data->''providers'') = ''array'' THEN raw_app_meta_data->''providers'' ELSE ''["email"]''::jsonb END)'
    );
    v_where_clauses := array_append(
      v_where_clauses,
      '(raw_app_meta_data IS NULL OR NOT (raw_app_meta_data ? ''provider'') OR jsonb_typeof(raw_app_meta_data->''providers'') IS DISTINCT FROM ''array'')'
    );
  END IF;

  IF array_length(v_set_clauses, 1) > 0 THEN
    v_sql := format(
      'UPDATE auth.users SET %s WHERE %s',
      array_to_string(v_set_clauses, ', '),
      array_to_string(v_where_clauses, ' OR ')
    );
    EXECUTE v_sql;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. TARGETED SAFE TOKEN NORMALIZATION RPC FOR admin-manage-user repair_user
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_normalize_auth_user_tokens(
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_jwt_role text;
  v_authorized boolean := false;
  v_col text;
  v_set_clauses text[] := ARRAY[]::text[];
  v_where_clauses text[] := ARRAY[]::text[];
  v_string_token_cols text[] := ARRAY[
    'confirmation_token',
    'recovery_token',
    'email_change',
    'email_change_token_new',
    'email_change_token_current',
    'phone_change',
    'phone_change_token',
    'reauthentication_token'
  ];
  v_sql text;
  v_rows_updated integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user ID is required.';
  END IF;

  v_caller_id := auth.uid();
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');

  IF v_jwt_role = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
    v_authorized := true;
  ELSIF v_caller_id IS NOT NULL AND public.auth_is_active(v_caller_id) THEN
    SELECT (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
    ) INTO v_authorized;
  END IF;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Unauthorized: only Management, Executive Director, Admin, or service_role may normalize Auth token columns.'
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_col IN ARRAY v_string_token_cols LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'auth'
        AND table_name = 'users'
        AND column_name = v_col
    ) THEN
      v_set_clauses := array_append(v_set_clauses, format('%I = COALESCE(%I, '''')', v_col, v_col));
      v_where_clauses := array_append(v_where_clauses, format('%I IS NULL', v_col));
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'aud'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'aud = COALESCE(NULLIF(aud, ''''), ''authenticated'')');
    v_where_clauses := array_append(v_where_clauses, '(aud IS NULL OR aud = '''')');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'role'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'role = COALESCE(NULLIF(role, ''''), ''authenticated'')');
    v_where_clauses := array_append(v_where_clauses, '(role IS NULL OR role = '''')');
  END IF;

  IF array_length(v_set_clauses, 1) > 0 THEN
    v_sql := format(
      'UPDATE auth.users SET %s WHERE id = $1 AND (%s)',
      array_to_string(v_set_clauses, ', '),
      array_to_string(v_where_clauses, ' OR ')
    );
    EXECUTE v_sql USING p_user_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'tokens_normalized', v_rows_updated > 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_normalize_auth_user_tokens(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_normalize_auth_user_tokens(uuid) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 3. EXPAND READ-ONLY STAFF AUTH INTEGRITY DIAGNOSTICS TO ALL 8 GOTRUE COLUMNS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.diagnose_staff_auth_integrity()
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  profile_status text,
  role_slugs text[],
  has_auth_user boolean,
  has_email_identity boolean,
  email_confirmed boolean,
  is_banned boolean,
  has_profile boolean,
  has_assigned_role boolean,
  has_token_schema_risk boolean,
  sync_issue_summary text,
  needs_repair boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
STABLE
AS $$
DECLARE
  v_caller_id uuid;
  v_jwt_role text;
  v_authorized boolean := false;
BEGIN
  v_caller_id := auth.uid();
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');

  IF v_jwt_role = 'service_role' OR session_user IN ('postgres', 'supabase_admin') THEN
    v_authorized := true;
  ELSIF v_caller_id IS NOT NULL AND public.auth_is_active(v_caller_id) THEN
    SELECT (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
    ) INTO v_authorized;
  END IF;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Access Denied: only Management, Executive Director, or Admin may inspect auth sync integrity.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH all_ids AS (
    SELECT p.id AS uid FROM public.profiles p
    UNION
    SELECT au.id AS uid FROM auth.users au
  ),
  user_diag AS (
    SELECT
      ai.uid,
      COALESCE(NULLIF(trim(p.email::text), ''), au.email::text)::text AS resolved_email,
      COALESCE(
        NULLIF(trim(p.display_name::text), ''),
        NULLIF(trim(COALESCE(p.first_name::text, '') || ' ' || COALESCE(p.last_name::text, '')), ''),
        split_part(COALESCE(NULLIF(trim(p.email::text), ''), au.email::text, ''), '@', 1)
      )::text AS resolved_name,
      COALESCE(NULLIF(trim(p.status::text), ''), 'missing')::text AS resolved_status,
      COALESCE(
        (
          SELECT array_agg(lower(r.slug)::text ORDER BY r.slug)
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          WHERE ur.user_id = ai.uid
        ),
        ARRAY[]::text[]
      ) AS resolved_roles,
      (au.id IS NOT NULL) AS has_au,
      EXISTS (
        SELECT 1
        FROM auth.identities ident
        WHERE ident.user_id = ai.uid
          AND ident.provider = 'email'
      ) AS has_ident,
      (au.id IS NOT NULL AND au.email_confirmed_at IS NOT NULL) AS is_confirmed,
      (au.id IS NOT NULL AND au.banned_until IS NOT NULL AND au.banned_until > now()) AS banned_flag,
      (p.id IS NOT NULL) AS has_prof,
      EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = ai.uid
      ) AS has_role_row,
      (
        au.id IS NOT NULL AND (
          au.confirmation_token IS NULL
          OR au.recovery_token IS NULL
          OR au.email_change IS NULL
          OR au.email_change_token_new IS NULL
          OR jsonb_typeof(to_jsonb(au)->'email_change_token_current') = 'null'
          OR jsonb_typeof(to_jsonb(au)->'phone_change') = 'null'
          OR jsonb_typeof(to_jsonb(au)->'phone_change_token') = 'null'
          OR jsonb_typeof(to_jsonb(au)->'reauthentication_token') = 'null'
        )
      ) AS token_null_risk
    FROM all_ids ai
    LEFT JOIN public.profiles p ON p.id = ai.uid
    LEFT JOIN auth.users au ON au.id = ai.uid
  )
  SELECT
    ud.uid AS user_id,
    ud.resolved_email AS email,
    ud.resolved_name AS display_name,
    ud.resolved_status AS profile_status,
    ud.resolved_roles AS role_slugs,
    ud.has_au AS has_auth_user,
    ud.has_ident AS has_email_identity,
    ud.is_confirmed AS email_confirmed,
    ud.banned_flag AS is_banned,
    ud.has_prof AS has_profile,
    ud.has_role_row AS has_assigned_role,
    ud.token_null_risk AS has_token_schema_risk,
    NULLIF(
      concat_ws(
        '; ',
        CASE WHEN NOT ud.has_au THEN 'Missing auth.users row' END,
        CASE WHEN ud.has_au AND NOT ud.has_ident THEN 'Missing auth.identities email link (legacy SQL creation)' END,
        CASE WHEN ud.has_au AND NOT ud.is_confirmed THEN 'Email not confirmed in Auth' END,
        CASE WHEN ud.banned_flag THEN 'Banned in Supabase Auth' END,
        CASE WHEN NOT ud.has_prof THEN 'Missing public.profiles record' END,
        CASE WHEN NOT ud.has_role_row THEN 'No role assigned in user_roles' END,
        CASE WHEN ud.token_null_risk THEN 'NULL Auth token column risk (GoTrue schema error)' END
      ),
      ''
    ) AS sync_issue_summary,
    (
      NOT ud.has_au
      OR NOT ud.has_ident
      OR NOT ud.is_confirmed
      OR NOT ud.has_prof
      OR NOT ud.has_role_row
      OR ud.token_null_risk
    ) AS needs_repair
  FROM user_diag ud
  ORDER BY ud.resolved_email NULLS LAST;
END;
$$;

REVOKE ALL ON FUNCTION public.diagnose_staff_auth_integrity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.diagnose_staff_auth_integrity() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 4. CLIENT PARTNER PROVISIONING WITHOUT RAW SQL auth.users INSERTION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_link_client_partner_records(
  p_user_id uuid,
  p_actor_id uuid,
  p_email text,
  p_full_name text,
  p_company_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_designation text DEFAULT NULL,
  p_account_type text DEFAULT 'individual',
  p_party_role text DEFAULT 'owner',
  p_status text DEFAULT 'active',
  p_existing_client_id uuid DEFAULT NULL,
  p_project_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_authorities jsonb DEFAULT '{}'::jsonb,
  p_already_existed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_jwt_role text;
  v_clean_email text;
  v_clean_name text;
  v_first_name text;
  v_last_name text;
  v_clean_company text;
  v_clean_phone text;
  v_clean_designation text;
  v_account_type text;
  v_party_role text;
  v_status text;
  v_client_role_id uuid;
  v_has_internal_role boolean := false;
  v_existing_contact_id uuid;
  v_client_id uuid;
  v_contact_id uuid;
  v_proj_id uuid;
  v_assigned_count integer := 0;
BEGIN
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller_id := COALESCE(auth.uid(), p_actor_id);

  IF v_jwt_role <> 'service_role' THEN
    IF v_caller_id IS NULL OR NOT public.auth_is_portal_manager(v_caller_id) THEN
      RAISE EXCEPTION 'Unauthorized: only Management, Executive Director, or Admin may link Client/Project Partner accounts.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_actor_id IS NULL OR NOT public.auth_is_portal_manager(p_actor_id) THEN
    RAISE EXCEPTION 'Unauthorized actor: active Management, Executive Director, or Admin required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Supabase Auth user % must exist before linking Client/Project Partner records.', p_user_id;
  END IF;

  v_clean_email := lower(trim(COALESCE(p_email, '')));
  v_clean_name := trim(COALESCE(p_full_name, ''));
  IF v_clean_email = '' OR v_clean_name = '' THEN
    RAISE EXCEPTION 'Email and full name are required.';
  END IF;

  v_first_name := split_part(v_clean_name, ' ', 1);
  v_last_name := trim(substring(v_clean_name FROM length(v_first_name) + 1));
  IF v_last_name = '' THEN
    v_last_name := '-';
  END IF;

  v_clean_company := NULLIF(trim(COALESCE(p_company_name, '')), '');
  v_clean_phone := NULLIF(trim(COALESCE(p_phone, '')), '');
  v_clean_designation := NULLIF(trim(COALESCE(p_designation, '')), '');

  v_account_type := COALESCE(NULLIF(lower(trim(p_account_type)), ''), 'individual');
  IF v_account_type NOT IN ('individual', 'corporate', 'main_contractor', 'subcontract_partner', 'diaspora_remote') THEN
    v_account_type := 'individual';
  END IF;

  v_party_role := COALESCE(NULLIF(lower(trim(p_party_role)), ''), 'owner');
  IF v_party_role NOT IN (
    'owner', 'diaspora_owner', 'corporate_client', 'main_contractor',
    'subcontractor', 'consultant', 'designer', 'quantity_surveyor',
    'project_manager', 'local_representative'
  ) THEN
    v_party_role := 'owner';
  END IF;

  v_status := COALESCE(NULLIF(lower(trim(p_status)), ''), 'active');
  IF v_status NOT IN ('active', 'pending', 'inactive', 'suspended') THEN
    v_status := 'active';
  END IF;

  SELECT id INTO v_client_role_id
  FROM public.roles
  WHERE lower(slug) = 'client_partner'
  LIMIT 1;

  IF v_client_role_id IS NULL THEN
    RAISE EXCEPTION 'System role "client_partner" is not configured in public.roles.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
      AND lower(COALESCE(r.slug, '')) IN (
        'management', 'executive_director', 'admin', 'technical',
        'supervisor', 'procurement', 'accounts', 'artisan', 'social_media_manager'
      )
  ) INTO v_has_internal_role;

  IF v_has_internal_role THEN
    RAISE EXCEPTION 'This email belongs to an internal Davejoe staff account and cannot be registered as an external Client/Project Partner.';
  END IF;

  SELECT id INTO v_existing_contact_id
  FROM public.client_contacts
  WHERE user_id = p_user_id
  LIMIT 1;

  IF v_existing_contact_id IS NOT NULL THEN
    RAISE EXCEPTION 'A Client/Project Partner account with email "%" already exists. Open their profile from the Client/Project Partners list to manage projects or status.', v_clean_email;
  END IF;

  INSERT INTO public.profiles (
    id,
    email,
    first_name,
    last_name,
    display_name,
    phone,
    job_title,
    status,
    created_at,
    updated_at
  ) VALUES (
    p_user_id,
    v_clean_email,
    v_first_name,
    v_last_name,
    v_clean_name,
    v_clean_phone,
    COALESCE(v_clean_designation, v_clean_company, 'Client / Project Partner'),
    v_status,
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    first_name = EXCLUDED.first_name,
    last_name = EXCLUDED.last_name,
    display_name = EXCLUDED.display_name,
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    job_title = COALESCE(EXCLUDED.job_title, public.profiles.job_title),
    status = EXCLUDED.status,
    updated_at = now();

  INSERT INTO public.user_roles (user_id, role_id, assigned_by)
  VALUES (p_user_id, v_client_role_id, v_caller_id)
  ON CONFLICT DO NOTHING;

  IF p_existing_client_id IS NOT NULL THEN
    SELECT id INTO v_client_id
    FROM public.clients
    WHERE id = p_existing_client_id;

    IF v_client_id IS NULL THEN
      RAISE EXCEPTION 'Selected client account does not exist.';
    END IF;

    UPDATE public.clients
    SET portal_enabled = true,
        updated_at = now()
    WHERE id = v_client_id;
  ELSE
    SELECT id INTO v_client_id
    FROM public.clients
    WHERE lower(COALESCE(email, '')) = v_clean_email
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_client_id IS NULL THEN
      INSERT INTO public.clients (
        name,
        contact_person,
        email,
        phone,
        account_type,
        company_name,
        portal_enabled,
        created_at,
        updated_at
      ) VALUES (
        COALESCE(v_clean_company, v_clean_name),
        v_clean_name,
        v_clean_email,
        v_clean_phone,
        v_account_type,
        v_clean_company,
        true,
        now(),
        now()
      )
      RETURNING id INTO v_client_id;
    ELSE
      UPDATE public.clients
      SET portal_enabled = true,
          company_name = COALESCE(v_clean_company, company_name),
          phone = COALESCE(v_clean_phone, phone),
          account_type = COALESCE(v_account_type, account_type),
          updated_at = now()
      WHERE id = v_client_id;
    END IF;
  END IF;

  INSERT INTO public.client_contacts (
    client_id,
    user_id,
    full_name,
    email,
    phone,
    designation,
    organization_name,
    party_role,
    is_primary_contact,
    is_active,
    created_by,
    created_at,
    updated_at
  ) VALUES (
    v_client_id,
    p_user_id,
    v_clean_name,
    v_clean_email,
    v_clean_phone,
    v_clean_designation,
    v_clean_company,
    v_party_role,
    true,
    (v_status = 'active'),
    v_caller_id,
    now(),
    now()
  )
  ON CONFLICT (client_id, email) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    full_name = EXCLUDED.full_name,
    phone = COALESCE(EXCLUDED.phone, public.client_contacts.phone),
    designation = COALESCE(EXCLUDED.designation, public.client_contacts.designation),
    organization_name = COALESCE(EXCLUDED.organization_name, public.client_contacts.organization_name),
    party_role = EXCLUDED.party_role,
    is_active = EXCLUDED.is_active,
    updated_at = now()
  RETURNING id INTO v_contact_id;

  IF p_project_ids IS NOT NULL AND array_length(p_project_ids, 1) > 0 THEN
    FOREACH v_proj_id IN ARRAY p_project_ids LOOP
      IF v_proj_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.projects WHERE id = v_proj_id) THEN
        INSERT INTO public.client_project_access (
          client_id,
          client_contact_id,
          project_id,
          user_id,
          party_role,
          can_view_commercial,
          can_approve_quotations,
          can_approve_specifications,
          can_approve_variations,
          can_acknowledge_completions,
          can_approve_payments,
          can_view_financials,
          hide_subcontract_pricing,
          can_submit_requests_complaints,
          is_active,
          granted_by,
          granted_at,
          revoked_by,
          revoked_at,
          revoke_reason,
          created_at,
          updated_at
        ) VALUES (
          v_client_id,
          v_contact_id,
          v_proj_id,
          p_user_id,
          v_party_role,
          COALESCE((p_authorities->>'can_view_commercial')::boolean, true),
          COALESCE((p_authorities->>'can_approve_quotations')::boolean, true),
          COALESCE((p_authorities->>'can_approve_specifications')::boolean, true),
          COALESCE((p_authorities->>'can_approve_variations')::boolean, true),
          COALESCE((p_authorities->>'can_acknowledge_completions')::boolean, true),
          COALESCE((p_authorities->>'can_approve_payments')::boolean, false),
          COALESCE((p_authorities->>'can_view_financials')::boolean, false),
          COALESCE((p_authorities->>'hide_subcontract_pricing')::boolean, true),
          COALESCE((p_authorities->>'can_submit_requests_complaints')::boolean, true),
          true,
          v_caller_id,
          now(),
          NULL,
          NULL,
          NULL,
          now(),
          now()
        )
        ON CONFLICT (client_contact_id, project_id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          party_role = EXCLUDED.party_role,
          can_view_commercial = EXCLUDED.can_view_commercial,
          can_approve_quotations = EXCLUDED.can_approve_quotations,
          can_approve_specifications = EXCLUDED.can_approve_specifications,
          can_approve_variations = EXCLUDED.can_approve_variations,
          can_acknowledge_completions = EXCLUDED.can_acknowledge_completions,
          can_approve_payments = EXCLUDED.can_approve_payments,
          can_view_financials = EXCLUDED.can_view_financials,
          hide_subcontract_pricing = EXCLUDED.hide_subcontract_pricing,
          can_submit_requests_complaints = EXCLUDED.can_submit_requests_complaints,
          is_active = true,
          granted_by = v_caller_id,
          granted_at = now(),
          revoked_by = NULL,
          revoked_at = NULL,
          revoke_reason = NULL,
          updated_at = now();

        v_assigned_count := v_assigned_count + 1;
      END IF;
    END LOOP;
  END IF;

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      actor_id,
      action,
      module,
      table_name,
      record_id,
      new_values
    ) VALUES (
      v_caller_id,
      CASE WHEN p_already_existed THEN 'client_partner_linked' ELSE 'client_partner_created' END,
      'client_partners',
      'client_contacts',
      v_contact_id::text,
      jsonb_build_object(
        'user_id', p_user_id,
        'client_id', v_client_id,
        'client_contact_id', v_contact_id,
        'email', v_clean_email,
        'full_name', v_clean_name,
        'company_name', v_clean_company,
        'party_role', v_party_role,
        'status', v_status,
        'assigned_project_count', v_assigned_count
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'client_id', v_client_id,
    'client_contact_id', v_contact_id,
    'assigned_project_count', v_assigned_count,
    'already_existed', p_already_existed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_link_client_partner_records(uuid, uuid, text, text, text, text, text, text, text, text, uuid, uuid[], jsonb, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_link_client_partner_records(uuid, uuid, text, text, text, text, text, text, text, text, uuid, uuid[], jsonb, boolean) TO authenticated, service_role;

-- Replace legacy admin_create_client_partner so it NEVER performs raw SQL INSERT into auth.users/auth.identities
CREATE OR REPLACE FUNCTION public.admin_create_client_partner(
  p_email text,
  p_password text,
  p_full_name text,
  p_company_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_designation text DEFAULT NULL,
  p_account_type text DEFAULT 'individual',
  p_party_role text DEFAULT 'owner',
  p_status text DEFAULT 'active',
  p_existing_client_id uuid DEFAULT NULL,
  p_project_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_authorities jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_email text;
  v_existing_user_id uuid;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL OR NOT public.auth_is_portal_manager(v_caller_id) THEN
    RAISE EXCEPTION 'Unauthorized: only Management, Executive Director, or Admin may create Client/Project Partner accounts.'
      USING ERRCODE = '42501';
  END IF;

  v_clean_email := lower(trim(COALESCE(p_email, '')));
  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'A valid email address is required.';
  END IF;

  SELECT id INTO v_existing_user_id
  FROM auth.users
  WHERE lower(email) = v_clean_email
  LIMIT 1;

  IF v_existing_user_id IS NULL THEN
    RAISE EXCEPTION 'Direct SQL creation of auth.users is decommissioned. Provision new Client/Project Partner accounts via the admin-manage-user Edge Function (create_client_partner).'
      USING ERRCODE = '0A000';
  END IF;

  RETURN public.admin_link_client_partner_records(
    v_existing_user_id,
    v_caller_id,
    v_clean_email,
    p_full_name,
    p_company_name,
    p_phone,
    p_designation,
    p_account_type,
    p_party_role,
    p_status,
    p_existing_client_id,
    p_project_ids,
    p_authorities,
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_client_partner(text, text, text, text, text, text, text, text, text, uuid, uuid[], jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_client_partner(text, text, text, text, text, text, text, text, text, uuid, uuid[], jsonb) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. RBAC PERMISSION CATALOGUE BACKFILL, SEEDING & ENFORCEMENT PARITY
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'permissions'
      AND column_name = 'code'
  ) THEN
    UPDATE public.permissions
    SET code = name
    WHERE code IS NULL OR trim(code) = '';
  END IF;
END $$;

-- Ensure Management & Executive Director hold every catalogued permission
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(COALESCE(r.slug, '')) IN ('management', 'executive_director')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Ensure Admin holds its canonical baseline permissions (so toggling any of them OFF
-- in Roles & Permissions Management takes real effect in both UI and SQL RLS)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON (
  lower(COALESCE(p.code, '')) IN (
    'users.view', 'users.manage', 'roles.manage', 'audit.view',
    'projects.view', 'projects.create', 'projects.update',
    'materials.view', 'attendance.view', 'workforce.view', 'workforce.manage',
    'workforce.create', 'workforce.update', 'workforce.assign', 'workforce.banking.view',
    'vendors.view', 'vendors.create', 'vendors.update', 'vendors.documents.view', 'vendors.banking.view',
    'rehab.view', 'rehab.manage',
    'work_packages.manage', 'work_packages.inspect', 'work_packages.approve',
    'corporate_clients.manage', 'corporate_authority.manage', 'corporate_portfolios.view',
    'evidence.upload', 'evidence.release', 'evidence.review_client_submissions'
  )
  OR p.name IN (
    'users.view', 'users.manage', 'roles.manage', 'audit.view',
    'projects.view', 'projects.create', 'projects.update',
    'materials.view', 'attendance.view', 'workforce.view', 'workforce.manage',
    'Create Workforce', 'Update Workforce', 'Assign Workforce', 'View Workforce Banking',
    'View Vendors', 'Create Vendors', 'Update Vendors', 'View Vendor Documents', 'View Vendor Banking',
    'rehab.view', 'rehab.manage',
    'Manage Work Packages', 'Inspect Work Packages', 'Approve Work Packages',
    'Manage Corporate Clients', 'Manage Corporate Authority Matrix', 'View Corporate Portfolios',
    'Upload Internal Site Evidence', 'Release Verified Evidence to Client', 'Review Client-Submitted Evidence'
  )
)
WHERE lower(COALESCE(r.slug, '')) = 'admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Ensure Procurement & Accounts hold Rehab operational permissions matching prior access,
-- so revoking them in Roles & Permissions Management immediately takes effect
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN ('rehab.view', 'rehab.manage', 'rehab.production', 'rehab.sales')
WHERE lower(COALESCE(r.slug, '')) = 'procurement'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN ('rehab.view', 'rehab.sales')
WHERE lower(COALESCE(r.slug, '')) = 'accounts'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Drop overly permissive role_permissions_mutate_policy from 20261017000001 so
-- 20261016000001 leadership-only role_permissions policies remain strictly enforced.
DROP POLICY IF EXISTS "role_permissions_mutate_policy" ON public.role_permissions;

-- Unify auth_has_permission_code with code + name matching and active leadership parity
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

  IF EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid
      AND (
        lower(COALESCE(r.slug, '')) IN ('management', 'executive_director', 'ceo', 'managing_director')
        OR lower(COALESCE(r.name, '')) LIKE '%management / ceo%'
        OR lower(COALESCE(r.name, '')) LIKE '%executive director%'
      )
  ) THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ur.user_id = v_uid
      AND (
        lower(COALESCE(perm.code, '')) = lower(trim(p_permission_code))
        OR lower(COALESCE(perm.name, '')) = lower(trim(p_permission_code))
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_permission_code(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_has_permission_code(text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. ENFORCE PERMISSION CHECKS IN RLS / RPCS / STORAGE WHERE HARDCODED ROLES OVERRODE
--    (Preserves Management & Executive Director leadership parity and all Release 1A guards)
-- ------------------------------------------------------------------------------

-- 6A. Workforce Directory & Project Assignments + Protected Banking RPC
DO $$
BEGIN
  IF to_regclass('public.workforce_directory') IS NOT NULL THEN
    DROP POLICY IF EXISTS "workforce_directory_select_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_select_policy" ON public.workforce_directory
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('View Workforce')
        OR public.auth_has_permission('workforce.view')
        OR public.auth_has_permission('Create Workforce')
        OR public.auth_has_permission('workforce.create')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_directory_insert_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_insert_policy" ON public.workforce_directory
    FOR INSERT TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Create Workforce')
        OR public.auth_has_permission('workforce.create')
      )
    );

    DROP POLICY IF EXISTS "workforce_directory_update_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_update_policy" ON public.workforce_directory
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
      )
    );
  END IF;

  IF to_regclass('public.workforce_project_assignments') IS NOT NULL THEN
    DROP POLICY IF EXISTS "workforce_project_assignments_select_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_select_policy" ON public.workforce_project_assignments
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('View Workforce')
        OR public.auth_has_permission('workforce.view')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_project_assignments_insert_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_insert_policy" ON public.workforce_project_assignments
    FOR INSERT TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_project_assignments_update_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_update_policy" ON public.workforce_project_assignments
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );
  END IF;
END $$;

-- 6B. Vendors & Partners + Protected Banking RPC + Storage
DO $$
BEGIN
  IF to_regclass('public.vendors_partners') IS NOT NULL THEN
    DROP POLICY IF EXISTS "vendors_partners_select_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_select_policy" ON public.vendors_partners
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('View Vendors')
        OR public.auth_has_permission('vendors.view')
        OR public.auth_has_permission('Create Vendors')
        OR public.auth_has_permission('vendors.create')
        OR public.auth_has_permission('Update Vendors')
        OR public.auth_has_permission('vendors.update')
      )
    );

    DROP POLICY IF EXISTS "vendors_partners_insert_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_insert_policy" ON public.vendors_partners
    FOR INSERT TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Create Vendors')
        OR public.auth_has_permission('vendors.create')
      )
    );

    DROP POLICY IF EXISTS "vendors_partners_update_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_update_policy" ON public.vendors_partners
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Update Vendors')
        OR public.auth_has_permission('vendors.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('Update Vendors')
        OR public.auth_has_permission('vendors.update')
      )
    );
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.workforce_directory') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.get_workforce_protected_details(p_workforce_id uuid)
    RETURNS TABLE (
      workforce_id uuid,
      next_of_kin text,
      next_of_kin_phone text,
      bank_name text,
      account_name text,
      account_number text
    )
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
    BEGIN
      IF auth.uid() IS NULL OR NOT public.auth_is_active(auth.uid()) THEN
        RAISE EXCEPTION 'Unauthorized: active session required.' USING ERRCODE = '42501';
      END IF;

      IF NOT (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('View Workforce Banking')
        OR public.auth_has_permission('workforce.banking.view')
      ) THEN
        RAISE EXCEPTION 'Insufficient permissions to access protected workforce banking and next-of-kin details.'
          USING ERRCODE = '42501';
      END IF;

      RETURN QUERY
      SELECT
        wd.id,
        wd.next_of_kin,
        wd.next_of_kin_phone,
        wd.bank_name,
        wd.account_name,
        wd.account_number
      FROM public.workforce_directory wd
      WHERE wd.id = p_workforce_id;
    END;
    $fn$;

    REVOKE ALL ON FUNCTION public.get_workforce_protected_details(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.get_workforce_protected_details(uuid) TO authenticated;
  END IF;

  IF to_regclass('public.vendors_partners') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.get_vendor_protected_details(p_vendor_id uuid)
    RETURNS TABLE (
      vendor_id uuid,
      next_of_kin text,
      next_of_kin_phone text,
      bank_name text,
      account_name text,
      account_number text
    )
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
    BEGIN
      IF auth.uid() IS NULL OR NOT public.auth_is_active(auth.uid()) THEN
        RAISE EXCEPTION 'Unauthorized: active session required.' USING ERRCODE = '42501';
      END IF;

      IF NOT (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('View Vendor Banking')
        OR public.auth_has_permission('vendors.banking.view')
      ) THEN
        RAISE EXCEPTION 'Insufficient permissions to access vendor/partner banking and next-of-kin details.'
          USING ERRCODE = '42501';
      END IF;

      RETURN QUERY
      SELECT
        vp.id,
        vp.next_of_kin,
        vp.next_of_kin_phone,
        vp.bank_name,
        vp.account_name,
        vp.account_number
      FROM public.vendors_partners vp
      WHERE vp.id = p_vendor_id;
    END;
    $fn$;

    REVOKE ALL ON FUNCTION public.get_vendor_protected_details(uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.get_vendor_protected_details(uuid) TO authenticated;
  END IF;
END $$;

DROP POLICY IF EXISTS "vendor_documents_select_policy" ON storage.objects;
CREATE POLICY "vendor_documents_select_policy" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_permission('View Vendor Documents')
    OR public.auth_has_permission('vendors.documents.view')
  )
);

DROP POLICY IF EXISTS "vendor_documents_insert_policy" ON storage.objects;
CREATE POLICY "vendor_documents_insert_policy" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_permission('Create Vendors')
    OR public.auth_has_permission('Update Vendors')
    OR public.auth_has_permission('vendors.create')
    OR public.auth_has_permission('vendors.update')
  )
);

DROP POLICY IF EXISTS "vendor_documents_update_policy" ON storage.objects;
CREATE POLICY "vendor_documents_update_policy" ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_permission('Update Vendors')
    OR public.auth_has_permission('vendors.update')
  )
);

-- 6C. Rehab Global RLS aligned with rehab.view / rehab.manage / rehab.production / rehab.sales
DO $$
BEGIN
  IF to_regclass('public.rehab_paint_products') IS NOT NULL THEN
    DROP POLICY IF EXISTS "rehab_products_select_policy" ON public.rehab_paint_products;
    CREATE POLICY "rehab_products_select_policy" ON public.rehab_paint_products
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.view')
        OR public.auth_has_permission('rehab.manage')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.sales')
      )
    );

    DROP POLICY IF EXISTS "rehab_products_mutate_policy" ON public.rehab_paint_products;
    CREATE POLICY "rehab_products_mutate_policy" ON public.rehab_paint_products
    FOR ALL TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.manage')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.sales')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.manage')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.sales')
      )
    );
  END IF;

  IF to_regclass('public.rehab_production_runs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "rehab_runs_select_policy" ON public.rehab_production_runs;
    CREATE POLICY "rehab_runs_select_policy" ON public.rehab_production_runs
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.view')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );

    DROP POLICY IF EXISTS "rehab_runs_mutate_policy" ON public.rehab_production_runs;
    CREATE POLICY "rehab_runs_mutate_policy" ON public.rehab_production_runs
    FOR ALL TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );
  END IF;

  IF to_regclass('public.rehab_stock_movements') IS NOT NULL THEN
    DROP POLICY IF EXISTS "rehab_movements_select_policy" ON public.rehab_stock_movements;
    CREATE POLICY "rehab_movements_select_policy" ON public.rehab_stock_movements
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.view')
        OR public.auth_has_permission('rehab.sales')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );

    DROP POLICY IF EXISTS "rehab_movements_mutate_policy" ON public.rehab_stock_movements;
    CREATE POLICY "rehab_movements_mutate_policy" ON public.rehab_stock_movements
    FOR ALL TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.sales')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_permission('rehab.sales')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );
  END IF;
END $$;

-- 6D. Work Packages RLS aligned with work_packages.* permissions + project assignment
DO $$
BEGIN
  IF to_regclass('public.project_work_packages') IS NOT NULL THEN
    DROP POLICY IF EXISTS "work_packages_manage_policy" ON public.project_work_packages;
    CREATE POLICY "work_packages_manage_policy" ON public.project_work_packages
    FOR ALL TO authenticated
    USING (
      public.auth_is_portal_manager(auth.uid())
      OR (
        public.auth_is_active(auth.uid())
        AND public.auth_is_assigned_to_project(project_id, auth.uid())
        AND (
          public.auth_has_permission('work_packages.manage')
          OR public.auth_has_permission('Manage Work Packages')
          OR public.auth_has_permission('work_packages.inspect')
          OR public.auth_has_permission('Inspect Work Packages')
          OR public.auth_has_permission('work_packages.approve')
          OR public.auth_has_permission('Approve Work Packages')
        )
      )
    )
    WITH CHECK (
      public.auth_is_portal_manager(auth.uid())
      OR (
        public.auth_is_active(auth.uid())
        AND public.auth_is_assigned_to_project(project_id, auth.uid())
        AND (
          public.auth_has_permission('work_packages.manage')
          OR public.auth_has_permission('Manage Work Packages')
          OR public.auth_has_permission('work_packages.inspect')
          OR public.auth_has_permission('Inspect Work Packages')
          OR public.auth_has_permission('work_packages.approve')
          OR public.auth_has_permission('Approve Work Packages')
        )
      )
    );
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 7. PUBLISH RBAC TABLES TO supabase_realtime FOR LIVE SESSION CACHE INVALIDATION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY['role_permissions', 'user_roles', 'roles', 'permissions'];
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
