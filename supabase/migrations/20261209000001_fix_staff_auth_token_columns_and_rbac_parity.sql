-- ==============================================================================
-- DAVEJOE INTERIORS DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261209000001_fix_staff_auth_token_columns_and_rbac_parity.sql
--
-- Purpose (100% Additive, Non-Destructive, Reversible):
--   1. Normalize NULL GoTrue varchar token columns (and empty/NULL aud & role)
--      ONLY on existing mapped non-SSO, email-based auth.users rows that exhibit
--      unsafe NULL/empty schema values — WITHOUT altering raw_app_meta_data,
--      provider metadata, is_sso_user, auth.identities, UUIDs, or passwords.
--   2. Provide SECURITY DEFINER RPC public.admin_normalize_auth_user_tokens(uuid)
--      scoped identically so SSO and non-email identity users are never altered.
--   3. Expand public.diagnose_staff_auth_integrity() to detect NULLs across all
--      8 GoTrue string token columns on non-SSO email accounts without exposing
--      token values, hashes, or secrets.
--   4. Decommission raw SQL INSERT INTO auth.users inside
--      public.admin_create_client_partner() and provide
--      public.admin_link_client_partner_records() for Edge Function provisioning.
--   5. Fix RBAC permission enforcement & authority separation:
--      - Backfill public.permissions.code where missing.
--      - Seed all catalogued permissions for Management / CEO and Executive
--        Director in public.role_permissions (parity via data, not bypasses).
--      - Seed baseline operational & evidence permissions for Admin, Technical,
--        Supervisor, Procurement, and Accounts so removing role bypasses preserves
--        existing workflows while making role_permissions toggles authoritative.
--      - Drop overly permissive role_permissions_mutate_policy (Admin self-grant
--        risk) so 20261016000001 leadership governance rules remain enforced.
--      - Remove blanket leadership bypasses from BOTH auth_has_permission_code()
--        and auth_has_permission(): both now evaluate strictly against
--        user_roles -> role_permissions -> permissions (code + name matching).
--   6. Distinguish system-level leadership authority (RBAC administration,
--      confidential disclosures isolation, cross-project oversight scope via
--      auth_is_leadership / auth_is_portal_manager) from individually revocable
--      granular permissions across Evidence, Workforce, Vendors, Rehab Global,
--      and Work Packages policies, triggers, and RPCs (preserving all Release 1A
--      project-scoping and separation-of-duties protections).
--   7. Publish RBAC tables (role_permissions, user_roles, roles, permissions) to
--      supabase_realtime for live browser cache invalidation.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. NORMALIZE NULL GOTRUE TOKEN COLUMNS ON EXISTING MAPPED EMAIL ACCOUNTS
--    (UPDATE ONLY — NEVER INSERT INTO auth.users / auth.identities, NEVER
--     TOUCH raw_app_meta_data OR is_sso_user, NEVER ALTER SSO/NON-EMAIL USERS,
--     NEVER ALTER UUIDs OR WRITE PASSWORDS)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_set_clauses text[] := ARRAY[]::text[];
  v_null_predicates text[] := ARRAY[]::text[];
  v_sso_guard text := '';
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
      v_set_clauses := array_append(v_set_clauses, format('%I = COALESCE(au.%I, '''')', v_col, v_col));
      v_null_predicates := array_append(v_null_predicates, format('au.%I IS NULL', v_col));
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'aud'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'aud = COALESCE(NULLIF(au.aud, ''''), ''authenticated'')');
    v_null_predicates := array_append(v_null_predicates, '(au.aud IS NULL OR au.aud = '''')');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'role'
  ) THEN
    v_set_clauses := array_append(v_set_clauses, 'role = COALESCE(NULLIF(au.role, ''''), ''authenticated'')');
    v_null_predicates := array_append(v_null_predicates, '(au.role IS NULL OR au.role = '''')');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'is_sso_user'
  ) THEN
    v_sso_guard := ' AND COALESCE(au.is_sso_user, false) = false';
  END IF;

  IF array_length(v_set_clauses, 1) > 0 THEN
    v_sql := format(
      'UPDATE auth.users AS au SET %s
       WHERE (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = au.id)
              OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = au.id))%s
         AND NOT EXISTS (
           SELECT 1
           FROM auth.identities i
           WHERE i.user_id = au.id
             AND lower(COALESCE(i.provider, '''')) <> ''email''
         )
         AND (%s)',
      array_to_string(v_set_clauses, ', '),
      v_sso_guard,
      array_to_string(v_null_predicates, ' OR ')
    );
    EXECUTE v_sql;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. TARGETED SAFE TOKEN NORMALIZATION RPC FOR admin-manage-user repair_user
--    (Preserves SSO/non-email identities and valid provider metadata)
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
  v_is_sso boolean := false;
  v_has_non_email_identity boolean := false;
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

  -- Refuse to mutate SSO accounts or users backed by non-email OAuth/phone identities
  SELECT COALESCE(to_jsonb(au)->>'is_sso_user', 'false') = 'true'
  INTO v_is_sso
  FROM auth.users au
  WHERE au.id = p_user_id;

  SELECT EXISTS (
    SELECT 1
    FROM auth.identities i
    WHERE i.user_id = p_user_id
      AND lower(COALESCE(i.provider, '')) <> 'email'
  ) INTO v_has_non_email_identity;

  IF COALESCE(v_is_sso, false) OR COALESCE(v_has_non_email_identity, false) THEN
    RETURN jsonb_build_object(
      'success', true,
      'user_id', p_user_id,
      'tokens_normalized', false,
      'skipped_non_email_or_sso', true
    );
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
    'tokens_normalized', v_rows_updated > 0,
    'skipped_non_email_or_sso', false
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
      (
        EXISTS (
          SELECT 1
          FROM auth.identities ident
          WHERE ident.user_id = ai.uid
            AND ident.provider = 'email'
        )
        OR COALESCE(to_jsonb(au)->>'is_sso_user', 'false') = 'true'
        OR EXISTS (
          SELECT 1
          FROM auth.identities ident_other
          WHERE ident_other.user_id = ai.uid
            AND lower(COALESCE(ident_other.provider, '')) <> 'email'
        )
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
        au.id IS NOT NULL
        AND COALESCE(to_jsonb(au)->>'is_sso_user', 'false') <> 'true'
        AND NOT EXISTS (
          SELECT 1
          FROM auth.identities ident_non_email
          WHERE ident_non_email.user_id = ai.uid
            AND lower(COALESCE(ident_non_email.provider, '')) <> 'email'
        )
        AND (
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
        CASE WHEN ud.has_au AND NOT ud.has_ident THEN 'Missing auth.identities link (legacy SQL creation)' END,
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
-- 5. RBAC PERMISSION CATALOGUE BACKFILL, SEEDING & STRICT PERMISSION EVALUATORS
--    (No blanket leadership bypass in permission evaluators; Management &
--     Executive Director achieve parity via explicit role_permissions rows)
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

-- Seed all catalogued permissions for both Management/CEO and Executive Director
-- so equal authority holds out-of-the-box without bypassing role_permissions.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE lower(COALESCE(r.slug, '')) IN ('management', 'executive_director')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Baseline operational permissions for Admin (excludes Technical QC verify unless assigned)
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
    'client_portal.view', 'client_portal.manage', 'client_portal.invite',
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

-- Baseline evidence permissions for Technical / QC & Site Supervisor
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN (
  'evidence.upload', 'evidence.qc_verify', 'evidence.review_client_submissions',
  'upload internal site evidence', 'perform qc verification on evidence', 'review client-submitted evidence'
)
WHERE lower(COALESCE(r.slug, '')) = 'technical'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN (
  'evidence.upload', 'upload internal site evidence'
)
WHERE lower(COALESCE(r.slug, '')) = 'supervisor'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Baseline Rehab Global operational permissions for Procurement & Accounts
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

-- Drop overly permissive role_permissions_mutate_policy so 20261016000001
-- leadership-only governance policies remain strictly enforced.
DROP POLICY IF EXISTS "role_permissions_mutate_policy" ON public.role_permissions;

-- Strictly evaluate granular permission codes against role_permissions (NO leadership bypass)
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
      AND (
        lower(COALESCE(trim(perm.code), '')) = lower(trim(p_permission_code))
        OR lower(COALESCE(trim(perm.name), '')) = lower(trim(p_permission_code))
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_permission_code(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_has_permission_code(text, uuid) TO authenticated;

-- Strictly evaluate granular permissions by name or code (NO leadership bypass)
CREATE OR REPLACE FUNCTION public.auth_has_permission(requested_permission text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL
     OR NULLIF(trim(COALESCE(requested_permission, '')), '') IS NULL
     OR NOT public.auth_is_active(v_user_id)
  THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = v_user_id
      AND (
        lower(COALESCE(trim(p.name), '')) = lower(trim(requested_permission))
        OR lower(COALESCE(trim(p.code), '')) = lower(trim(requested_permission))
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_permission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_has_permission(text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. ENFORCE CONSISTENT GRANULAR PERMISSIONS IN EVIDENCE, WORKFORCE, VENDORS,
--    REHAB GLOBAL & WORK PACKAGES WHILE PRESERVING SYSTEM LEADERSHIP AUTHORITY
--    AND RELEASE 1A PROJECT-SCOPING / CONFIDENTIALITY ISOLATION
-- ------------------------------------------------------------------------------

-- 6A. Evidence Workflow Helpers, Policies, Triggers & RPCs
--     Authority separation:
--       * Capability action gates -> strict role_permissions (evidence.upload,
--         evidence.qc_verify, evidence.release, evidence.review_client_submissions)
--       * Project scope -> Management/ED/Admin global (auth_is_portal_manager),
--         Technical/QC & Site Supervisor strictly assigned projects only
--       * Confidential client complaints -> System-level Leadership only
--         (auth_is_leadership) or explicitly assigned independent reviewer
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

  RETURN public.auth_has_permission_code('evidence.qc_verify', v_uid);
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

  RETURN public.auth_has_permission_code('evidence.release', v_uid);
END;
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
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.role_permissions rp ON rp.role_id = ur.role_id
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE ur.user_id = p_target_user_id
        AND (
          lower(COALESCE(trim(perm.code), '')) IN ('evidence.review_client_submissions', 'evidence.qc_verify')
          OR lower(COALESCE(trim(perm.name), '')) IN ('review client-submitted evidence', 'perform qc verification on evidence')
        )
    ),
    false
  );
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
    public.auth_has_permission_code('evidence.upload', v_uid)
    AND (
      public.auth_is_portal_manager(v_uid)
      OR public.auth_is_assigned_to_project(v_project_id, v_uid)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_verify_evidence(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_can_release_evidence(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_can_insert_internal_evidence_object(text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.internal_user_can_review_client_submissions(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.auth_can_verify_evidence(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_release_evidence(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auth_can_insert_internal_evidence_object(text, uuid) TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.project_evidence') IS NOT NULL THEN
    DROP POLICY IF EXISTS "project_evidence_staff_insert" ON public.project_evidence;
    CREATE POLICY "project_evidence_staff_insert" ON public.project_evidence
      FOR INSERT TO authenticated
      WITH CHECK (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND submitted_by = auth.uid()
        AND public.auth_has_permission_code('evidence.upload', auth.uid())
        AND (
          public.auth_is_portal_manager(auth.uid())
          OR public.auth_is_assigned_to_project(project_id, auth.uid())
        )
      );

    DROP POLICY IF EXISTS "project_evidence_staff_update" ON public.project_evidence;
    CREATE POLICY "project_evidence_staff_update" ON public.project_evidence
      FOR UPDATE TO authenticated
      USING (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND (
          public.auth_can_verify_project_evidence(project_id, auth.uid())
          OR (
            submitted_by = auth.uid()
            AND public.auth_has_permission_code('evidence.upload', auth.uid())
            AND (
              public.auth_is_portal_manager(auth.uid())
              OR public.auth_is_assigned_to_project(project_id, auth.uid())
            )
          )
        )
      )
      WITH CHECK (
        public.auth_is_active(auth.uid())
        AND public.auth_is_internal_staff(auth.uid())
        AND (
          public.auth_can_verify_project_evidence(project_id, auth.uid())
          OR (
            submitted_by = auth.uid()
            AND public.auth_has_permission_code('evidence.upload', auth.uid())
            AND (
              public.auth_is_portal_manager(auth.uid())
              OR public.auth_is_assigned_to_project(project_id, auth.uid())
            )
          )
        )
      );
  END IF;

  IF to_regclass('public.client_submitted_evidence') IS NOT NULL THEN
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
              (
                public.auth_is_portal_manager(auth.uid())
                OR public.auth_is_assigned_to_project(project_id, auth.uid())
              )
              AND (
                public.auth_can_verify_evidence(auth.uid())
                OR public.auth_has_permission_code('evidence.review_client_submissions', auth.uid())
                OR assigned_reviewer_id = auth.uid()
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
              (
                public.auth_is_portal_manager(auth.uid())
                OR public.auth_is_assigned_to_project(project_id, auth.uid())
              )
              AND (
                public.auth_can_verify_evidence(auth.uid())
                OR public.auth_has_permission_code('evidence.review_client_submissions', auth.uid())
                OR assigned_reviewer_id = auth.uid()
              )
          END
        )
      );
  END IF;
END $$;

-- Align evidence upload/resubmit triggers and RPCs with granular role_permissions
DO $$
BEGIN
  IF to_regclass('public.project_evidence') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.trg_guard_project_evidence()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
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
          IF NOT public.auth_has_permission_code('evidence.upload', v_uid) THEN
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

        IF NEW.workflow_status IS DISTINCT FROM OLD.workflow_status THEN
          IF NOT (
            OLD.workflow_status IN ('qc_rejected', 'additional_evidence_requested', 'corrective_work_requested')
            AND NEW.workflow_status = 'internal_pending_verification'
            AND v_uid = OLD.submitted_by
            AND public.auth_has_permission_code('evidence.upload', v_uid)
            AND (
              public.auth_is_portal_manager(v_uid)
              OR public.auth_is_assigned_to_project(OLD.project_id, v_uid)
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
    $fn$;

    REVOKE ALL ON FUNCTION public.trg_guard_project_evidence() FROM PUBLIC, anon, authenticated;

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
    AS $fn$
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
    $fn$;

    CREATE OR REPLACE FUNCTION public.resubmit_internal_evidence(
      p_evidence_id uuid,
      p_new_media_items jsonb,
      p_resubmission_notes text
    )
    RETURNS public.project_evidence
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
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

      IF NOT public.auth_has_permission_code('evidence.upload', v_uid) THEN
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
    $fn$;
  END IF;

  IF to_regclass('public.client_submitted_evidence') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.trg_guard_client_submitted_evidence()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $fn$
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
        IF (OLD.subject_user_id IS NOT NULL AND v_uid = OLD.subject_user_id)
           OR (NEW.subject_user_id IS NOT NULL AND v_uid = NEW.subject_user_id)
        THEN
          RAISE EXCEPTION 'Conflict of interest: You cannot access or update a concern or complaint naming yourself.'
            USING ERRCODE = '42501';
        END IF;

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

        -- Internal staff updates: confidential vault requires Leadership or assigned reviewer;
        -- non-confidential triage pairs project scope with review permission.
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
            (
              public.auth_is_portal_manager(v_uid)
              OR public.auth_is_assigned_to_project(OLD.project_id, v_uid)
            )
            AND (
              public.auth_can_verify_evidence(v_uid)
              OR public.auth_has_permission_code('evidence.review_client_submissions', v_uid)
              OR v_uid = OLD.assigned_reviewer_id
            )
          ) THEN
            RAISE EXCEPTION 'You are not assigned or authorized to review client submissions for this project.'
              USING ERRCODE = '42501';
          END IF;
        END IF;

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
    $fn$;

    REVOKE ALL ON FUNCTION public.trg_guard_client_submitted_evidence() FROM PUBLIC, anon, authenticated;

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
    AS $fn$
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
          (
            public.auth_is_portal_manager(v_uid)
            OR public.auth_is_assigned_to_project(v_sub.project_id, v_uid)
          )
          AND (
            public.auth_can_verify_evidence(v_uid)
            OR public.auth_has_permission_code('evidence.review_client_submissions', v_uid)
            OR v_uid = v_sub.assigned_reviewer_id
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
    $fn$;
  END IF;
END $$;

-- 6B. Workforce Directory & Project Assignments RLS (strictly permission-backed)
DO $$
BEGIN
  IF to_regclass('public.workforce_directory') IS NOT NULL THEN
    DROP POLICY IF EXISTS "workforce_directory_select_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_select_policy" ON public.workforce_directory
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('View Workforce')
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
        public.auth_has_permission('Create Workforce')
        OR public.auth_has_permission('workforce.create')
      )
    );

    DROP POLICY IF EXISTS "workforce_directory_update_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_update_policy" ON public.workforce_directory
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Update Workforce')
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
        public.auth_has_permission('View Workforce')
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
        public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_project_assignments_update_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_update_policy" ON public.workforce_project_assignments
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );
  END IF;
END $$;

-- 6C. Vendors & Partners + Protected Banking RPCs + Vendor Document Storage
DO $$
BEGIN
  IF to_regclass('public.vendors_partners') IS NOT NULL THEN
    DROP POLICY IF EXISTS "vendors_partners_select_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_select_policy" ON public.vendors_partners
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('View Vendors')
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
        public.auth_has_permission('Create Vendors')
        OR public.auth_has_permission('vendors.create')
      )
    );

    DROP POLICY IF EXISTS "vendors_partners_update_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_update_policy" ON public.vendors_partners
    FOR UPDATE TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Update Vendors')
        OR public.auth_has_permission('vendors.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('Update Vendors')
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
        public.auth_has_permission('View Workforce Banking')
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
        public.auth_has_permission('View Vendor Banking')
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
    public.auth_has_permission('View Vendor Documents')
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
    public.auth_has_permission('Create Vendors')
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
    public.auth_has_permission('Update Vendors')
    OR public.auth_has_permission('vendors.update')
  )
);

-- 6D. Rehab Global RLS aligned strictly with rehab.* permissions
DO $$
BEGIN
  IF to_regclass('public.rehab_paint_products') IS NOT NULL THEN
    DROP POLICY IF EXISTS "rehab_products_select_policy" ON public.rehab_paint_products;
    CREATE POLICY "rehab_products_select_policy" ON public.rehab_paint_products
    FOR SELECT TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('rehab.view')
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
        public.auth_has_permission('rehab.manage')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.sales')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('rehab.manage')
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
        public.auth_has_permission('rehab.view')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );

    DROP POLICY IF EXISTS "rehab_runs_mutate_policy" ON public.rehab_production_runs;
    CREATE POLICY "rehab_runs_mutate_policy" ON public.rehab_production_runs
    FOR ALL TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('rehab.production')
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
        public.auth_has_permission('rehab.view')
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
        public.auth_has_permission('rehab.sales')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_permission('rehab.sales')
        OR public.auth_has_permission('rehab.production')
        OR public.auth_has_permission('rehab.manage')
      )
    );
  END IF;
END $$;

-- 6E. Work Packages RLS pairing cross-project oversight scope vs project assignment
--     with strict granular work_packages.* permissions
DO $$
BEGIN
  IF to_regclass('public.project_work_packages') IS NOT NULL THEN
    DROP POLICY IF EXISTS "work_packages_manage_policy" ON public.project_work_packages;
    CREATE POLICY "work_packages_manage_policy" ON public.project_work_packages
    FOR ALL TO authenticated
    USING (
      public.auth_is_active(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
      AND (
        public.auth_has_permission('work_packages.manage')
        OR public.auth_has_permission('Manage Work Packages')
        OR public.auth_has_permission('work_packages.inspect')
        OR public.auth_has_permission('Inspect Work Packages')
        OR public.auth_has_permission('work_packages.approve')
        OR public.auth_has_permission('Approve Work Packages')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid())
      AND (
        public.auth_is_portal_manager(auth.uid())
        OR public.auth_is_assigned_to_project(project_id, auth.uid())
      )
      AND (
        public.auth_has_permission('work_packages.manage')
        OR public.auth_has_permission('Manage Work Packages')
        OR public.auth_has_permission('work_packages.inspect')
        OR public.auth_has_permission('Inspect Work Packages')
        OR public.auth_has_permission('work_packages.approve')
        OR public.auth_has_permission('Approve Work Packages')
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
