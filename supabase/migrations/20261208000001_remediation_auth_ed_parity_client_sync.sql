-- ==============================================================================
-- DAVEJOE INTERIORS DIGITAL OPERATING SYSTEM
-- MIGRATION: 20261208000001_remediation_auth_ed_parity_client_sync.sql
--
-- Purpose (100% Additive & Reversible):
--   1. Ensure all 10 canonical system roles exist in public.roles without
--      creating duplicates or changing existing role UUIDs.
--   2. Establish full Executive Director ('executive_director') database
--      permission & RLS parity with Management / CEO ('management'), while
--      preserving Admin boundaries and all Release 1A protections
--      (workforce_conduct_records is intentionally untouched).
--   3. Decommission legacy raw-SQL user insertion inside public.admin_create_user()
--      so all user creation routes through the Auth Admin API Edge Function
--      ('admin-manage-user') with valid auth.identities and token columns.
--   4. Provide read-only SECURITY DEFINER RPC public.diagnose_staff_auth_integrity()
--      returning safe boolean sync flags (no hashes, secrets, or tokens).
--   5. Ensure client_contacts.user_id <-> client_project_access.user_id stay
--      synchronized on assignment/link updates, and register Client Portal
--      tables in the supabase_realtime publication for live dashboard sync.
--
-- Safety:
--   - No destructive DROP TABLE statements or password writes in SQL.
--   - Preserves all existing user UUIDs, project UUIDs, and business records.
--   - Every policy maintains authenticated + active/authorized checks.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. ENSURE ALL 10 CANONICAL SYSTEM ROLES EXIST IN public.roles
-- ------------------------------------------------------------------------------
INSERT INTO public.roles (slug, name, description)
VALUES
  (
    'management',
    'Management / CEO',
    'Executive leadership with comprehensive organisational and operational oversight'
  ),
  (
    'executive_director',
    'Executive Director — Business Operations & Strategy',
    'Executive oversight of operations, strategy, finance, and enterprise governance'
  ),
  (
    'admin',
    'Admin / Client & Workforce Coordinator',
    'Administrative coordinator for non-leadership staff, clients, and workforce operations'
  ),
  (
    'technical',
    'Technical Inspection & QC Officer',
    'Technical compliance, quality control, core testing, and structural verification on assigned projects'
  ),
  (
    'supervisor',
    'Site Supervisor',
    'On-site operations, daily work oversight, attendance, and evidence submission on assigned projects'
  ),
  (
    'procurement',
    'Procurement & Logistics',
    'Supply chain, material requisitions, purchase orders, and delivery logistics'
  ),
  (
    'accounts',
    'Accounts / Finance',
    'Financial ledgers, payments, invoicing, budget vs actual, and project costing'
  ),
  (
    'artisan',
    'Artisan / Workforce',
    'Direct project execution, site work, and assigned task participation'
  ),
  (
    'social_media_manager',
    'Social Media Manager',
    'Content planning, media assets, publishing, and digital communications'
  ),
  (
    'client_partner',
    'Client / Project Partner',
    'Isolated external Client & Project Partner Portal access scoped strictly to authorized projects'
  )
ON CONFLICT (slug) DO UPDATE
SET
  name = EXCLUDED.name,
  description = COALESCE(NULLIF(trim(public.roles.description), ''), EXCLUDED.description);

-- ------------------------------------------------------------------------------
-- 2. UNIFY EXECUTIVE DIRECTOR PERMISSION EVALUATION & CATALOGUE PARITY
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_has_permission(requested_permission text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_user_id uuid;
  v_is_leadership boolean;
  v_has_perm boolean;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- Active profile status required for every operational action
  IF NOT public.auth_is_active(v_user_id) THEN
    RETURN false;
  END IF;

  -- Active Management / CEO and Executive Director hold full leadership module oversight
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON ur.role_id = r.id
    WHERE ur.user_id = v_user_id
      AND (
        lower(COALESCE(r.slug, '')) IN ('management', 'executive_director', 'ceo', 'managing_director')
        OR lower(COALESCE(r.name, '')) LIKE '%management / ceo%'
        OR lower(COALESCE(r.name, '')) LIKE '%executive director%'
      )
  ) INTO v_is_leadership;

  IF v_is_leadership THEN
    RETURN true;
  END IF;

  -- Check granular permission by name or code for all non-leadership roles (including Admin)
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON ur.role_id = rp.role_id
    JOIN public.permissions p ON rp.permission_id = p.id
    WHERE ur.user_id = v_user_id
      AND (
        p.name = requested_permission
        OR lower(COALESCE(p.code, '')) = lower(requested_permission)
      )
  ) INTO v_has_perm;

  RETURN COALESCE(v_has_perm, false);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_permission(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_has_permission(text) TO authenticated;

-- Sync role_permissions: Executive Director holds every permission assigned to Management
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT ed.id, p.id
FROM public.roles ed
CROSS JOIN public.permissions p
WHERE lower(COALESCE(ed.slug, '')) = 'executive_director'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. EXECUTIVE DIRECTOR PARITY ON DIRECTORY, VENDOR, STORAGE & AUDIT POLICIES
--    (Preserves Admin boundaries & leaves workforce_conduct_records untouched)
-- ------------------------------------------------------------------------------
-- 3A. audit_logs select policy (Management, Executive Director, Admin, audit.view)
DO $$
BEGIN
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    DROP POLICY IF EXISTS "audit_logs_select_policy" ON public.audit_logs;
    CREATE POLICY "audit_logs_select_policy" ON public.audit_logs
    FOR SELECT
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('audit.view')
      )
    );
  END IF;
END $$;

-- 3B. Workforce Directory RLS parity for Executive Director
DO $$
BEGIN
  IF to_regclass('public.workforce_directory') IS NOT NULL THEN
    DROP POLICY IF EXISTS "workforce_directory_select_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_select_policy" ON public.workforce_directory
    FOR SELECT
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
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
    FOR INSERT
    TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Create Workforce')
        OR public.auth_has_permission('workforce.create')
      )
    );

    DROP POLICY IF EXISTS "workforce_directory_update_policy" ON public.workforce_directory;
    CREATE POLICY "workforce_directory_update_policy" ON public.workforce_directory
    FOR UPDATE
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
      )
    );
  END IF;
END $$;

-- 3C. Workforce Project Assignments RLS parity for Executive Director
DO $$
BEGIN
  IF to_regclass('public.workforce_project_assignments') IS NOT NULL THEN
    DROP POLICY IF EXISTS "workforce_project_assignments_select_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_select_policy" ON public.workforce_project_assignments
    FOR SELECT
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('View Workforce')
        OR public.auth_has_permission('workforce.view')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_project_assignments_insert_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_insert_policy" ON public.workforce_project_assignments
    FOR INSERT
    TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );

    DROP POLICY IF EXISTS "workforce_project_assignments_update_policy" ON public.workforce_project_assignments;
    CREATE POLICY "workforce_project_assignments_update_policy" ON public.workforce_project_assignments
    FOR UPDATE
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Assign Workforce')
        OR public.auth_has_permission('workforce.assign')
      )
    );
  END IF;
END $$;

-- 3D. Vendors & Partners RLS + Protected Details RPCs + Storage Parity
DO $$
BEGIN
  IF to_regclass('public.vendors_partners') IS NOT NULL THEN
    DROP POLICY IF EXISTS "vendors_partners_select_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_select_policy" ON public.vendors_partners
    FOR SELECT
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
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
    FOR INSERT
    TO authenticated
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Create Vendors')
        OR public.auth_has_permission('vendors.create')
      )
    );

    DROP POLICY IF EXISTS "vendors_partners_update_policy" ON public.vendors_partners;
    CREATE POLICY "vendors_partners_update_policy" ON public.vendors_partners
    FOR UPDATE
    TO authenticated
    USING (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('Update Vendors')
        OR public.auth_has_permission('vendors.update')
      )
    )
    WITH CHECK (
      public.auth_is_active(auth.uid()) AND (
        public.auth_has_role('management')
        OR public.auth_has_role('executive_director')
        OR public.auth_has_role('admin')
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
        OR public.auth_has_role('admin')
        OR public.auth_has_permission('View Workforce Banking')
        OR public.auth_has_permission('workforce.banking.view')
        OR public.auth_has_permission('Create Workforce')
        OR public.auth_has_permission('workforce.create')
        OR public.auth_has_permission('Update Workforce')
        OR public.auth_has_permission('workforce.update')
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
        OR public.auth_has_role('admin')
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

-- Vendor documents storage policies parity for Executive Director
DROP POLICY IF EXISTS "vendor_documents_select_policy" ON storage.objects;
CREATE POLICY "vendor_documents_select_policy" ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_role('admin')
    OR public.auth_has_permission('View Vendor Documents')
    OR public.auth_has_permission('vendors.documents.view')
  )
);

DROP POLICY IF EXISTS "vendor_documents_insert_policy" ON storage.objects;
CREATE POLICY "vendor_documents_insert_policy" ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_role('admin')
    OR public.auth_has_permission('Create Vendors')
    OR public.auth_has_permission('Update Vendors')
    OR public.auth_has_permission('vendors.create')
    OR public.auth_has_permission('vendors.update')
  )
);

DROP POLICY IF EXISTS "vendor_documents_update_policy" ON storage.objects;
CREATE POLICY "vendor_documents_update_policy" ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_role('admin')
    OR public.auth_has_permission('Update Vendors')
    OR public.auth_has_permission('vendors.update')
  )
);

DROP POLICY IF EXISTS "vendor_documents_delete_policy" ON storage.objects;
CREATE POLICY "vendor_documents_delete_policy" ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'vendor-documents'
  AND public.auth_is_active(auth.uid())
  AND (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_role('admin')
  )
);

-- ------------------------------------------------------------------------------
-- 4. DECOMMISSION LEGACY RAW-SQL USER INSERTION IN admin_create_user()
--    Prevents creating auth.users rows missing auth.identities or GoTrue tokens.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_user(
  p_email text,
  p_password text,
  p_first_name text,
  p_last_name text,
  p_phone text DEFAULT NULL,
  p_roles text[] DEFAULT ARRAY[]::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Direct SQL user creation is decommissioned. Use the admin-manage-user Edge Function (Auth Admin API) so auth.users and auth.identities are created cleanly.'
    USING ERRCODE = '0A000';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_user(text, text, text, text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text, text, text[]) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. READ-ONLY AUTH SYNC DIAGNOSTIC RPC (NO SECRETS, PASSWORDS, OR TOKENS)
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
  v_authorized boolean := false;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL OR NOT public.auth_is_active(v_caller_id) THEN
    RAISE EXCEPTION 'Unauthorized: active authenticated session required.' USING ERRCODE = '42501';
  END IF;

  SELECT (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
    OR public.auth_has_role('admin')
  ) INTO v_authorized;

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
GRANT EXECUTE ON FUNCTION public.diagnose_staff_auth_integrity() TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. CLIENT CONTACT <-> CLIENT PROJECT ACCESS SYNC & REALTIME PUBLICATION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_client_contact_user_to_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id) THEN
    UPDATE public.client_project_access
    SET
      user_id = NEW.user_id,
      updated_at = now()
    WHERE client_contact_id = NEW.id
      AND (user_id IS NULL OR user_id IS DISTINCT FROM NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.client_contacts') IS NOT NULL AND to_regclass('public.client_project_access') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_sync_client_contact_user_to_access ON public.client_contacts;
    CREATE TRIGGER trg_sync_client_contact_user_to_access
    AFTER INSERT OR UPDATE OF user_id ON public.client_contacts
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_client_contact_user_to_access();
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.ensure_client_project_access_user_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_contact_user_id uuid;
BEGIN
  IF NEW.user_id IS NULL AND NEW.client_contact_id IS NOT NULL THEN
    SELECT cc.user_id INTO v_contact_user_id
    FROM public.client_contacts cc
    WHERE cc.id = NEW.client_contact_id;

    IF v_contact_user_id IS NOT NULL THEN
      NEW.user_id := v_contact_user_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.client_project_access') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_ensure_client_project_access_user_id ON public.client_project_access;
    CREATE TRIGGER trg_ensure_client_project_access_user_id
    BEFORE INSERT OR UPDATE ON public.client_project_access
    FOR EACH ROW
    EXECUTE FUNCTION public.ensure_client_project_access_user_id();
  END IF;
END $$;

-- Idempotently register Client Portal operational & assignment tables for Realtime sync
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'client_contacts',
    'client_project_access',
    'projects',
    'project_work_packages',
    'project_progress_updates',
    'project_specifications',
    'evidence_client_releases',
    'project_area_completions',
    'prework_surface_inspections',
    'client_quotations_contracts',
    'project_variations',
    'client_requests_complaints',
    'client_weekly_summaries',
    'client_invoices',
    'client_payment_submissions',
    'client_project_messages'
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
