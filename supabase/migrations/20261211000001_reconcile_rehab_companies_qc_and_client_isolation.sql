-- ==============================================================================
-- DAVEJOE MANAGEMENT TOOL & REHAB GLOBAL RESOURCES LTD
-- MIGRATION: 20261211000001_reconcile_rehab_companies_qc_and_client_isolation.sql
--
-- Purpose (Idempotent, Non-Destructive Reconciliation):
--   1. Reconciles live public.companies slugs ('davejoe-interiors',
--      'rehab-global-resources') with canonical keys ('davejoe_interiors',
--      'rehab_global') without modifying existing UUIDs or dropping rows.
--   2. Enforces strict client_partner isolation: removes any general
--      user_company_access rows for external-only client_partner users while
--      preserving client_project_access portal records.
--   3. Syncs user_company_access for Leadership and internal operational staff
--      against live company rows.
--   4. Enforces strict QC Release segregation: removes automatic role_permissions
--      grants of rehab.qc.inspect and rehab.qc.release across all roles
--      (authorizable exclusively per individual user via user_permissions).
--   5. Reloads PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`).
-- ==============================================================================

BEGIN;

-- 1. Drop restrictive CHECK constraint on public.companies.slug if present
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.companies') IS NOT NULL THEN
    FOR v_con IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.companies'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%slug%'
    LOOP
      EXECUTE format('ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    -- Ensure canonical companies exist ONLY if neither live hyphenated nor canonical underscored row exists
    INSERT INTO public.companies (slug, name, is_active)
    SELECT 'davejoe_interiors', 'Davejoe Interiors', true
    WHERE NOT EXISTS (
      SELECT 1 FROM public.companies
      WHERE lower(trim(COALESCE(slug, ''))) IN ('davejoe-interiors', 'davejoe_interiors', 'davejoe')
    );

    INSERT INTO public.companies (slug, name, is_active)
    SELECT 'rehab_global', 'Rehab Global Resources Ltd', true
    WHERE NOT EXISTS (
      SELECT 1 FROM public.companies
      WHERE lower(trim(COALESCE(slug, ''))) IN ('rehab-global-resources', 'rehab_global', 'rehab-global')
    );

    UPDATE public.companies
    SET is_active = true
    WHERE lower(trim(COALESCE(slug, ''))) IN (
      'davejoe-interiors', 'davejoe_interiors', 'davejoe',
      'rehab-global-resources', 'rehab_global', 'rehab-global'
    )
      AND is_active IS DISTINCT FROM true;
  END IF;
END $$;

-- 2. Remove any general user_company_access rows for pure external client_partner accounts
DO $$
BEGIN
  IF to_regclass('public.user_company_access') IS NOT NULL THEN
    DELETE FROM public.user_company_access uca
    WHERE EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = uca.user_id
        AND lower(COALESCE(r.slug, '')) = 'client_partner'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = uca.user_id
        AND lower(COALESCE(r.slug, '')) IN (
          'management', 'executive_director', 'admin', 'technical',
          'supervisor', 'procurement', 'accounts', 'artisan',
          'social_media_manager', 'rehab_inventory_cs', 'rehab_machine_operator'
        )
    );

    -- 3. Sync Davejoe general membership for internal Davejoe staff & Leadership
    INSERT INTO public.user_company_access (user_id, company_id, access_level, is_active)
    SELECT DISTINCT ur.user_id, dj.id,
      CASE WHEN lower(r.slug) IN ('management', 'executive_director') THEN 'oversight' ELSE 'operational' END,
      true
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.profiles p ON p.id = ur.user_id
    CROSS JOIN LATERAL (
      SELECT id
      FROM public.companies
      WHERE lower(trim(COALESCE(slug, ''))) IN ('davejoe-interiors', 'davejoe_interiors', 'davejoe')
        AND is_active = true
      ORDER BY CASE lower(trim(COALESCE(slug, '')))
        WHEN 'davejoe-interiors' THEN 1
        WHEN 'davejoe_interiors' THEN 2
        ELSE 3
      END
      LIMIT 1
    ) dj
    WHERE lower(COALESCE(r.slug, '')) IN (
      'management', 'executive_director', 'admin', 'technical',
      'supervisor', 'procurement', 'accounts', 'artisan', 'social_media_manager'
    )
    ON CONFLICT (user_id, company_id) DO NOTHING;

    -- Sync Rehab Global membership for Leadership & Rehab operational roles
    INSERT INTO public.user_company_access (user_id, company_id, access_level, is_active)
    SELECT DISTINCT ur.user_id, rh.id,
      CASE WHEN lower(r.slug) IN ('management', 'executive_director') THEN 'oversight' ELSE 'operational' END,
      true
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.profiles p ON p.id = ur.user_id
    CROSS JOIN LATERAL (
      SELECT id
      FROM public.companies
      WHERE lower(trim(COALESCE(slug, ''))) IN ('rehab-global-resources', 'rehab_global', 'rehab-global')
        AND is_active = true
      ORDER BY CASE lower(trim(COALESCE(slug, '')))
        WHEN 'rehab-global-resources' THEN 1
        WHEN 'rehab_global' THEN 2
        ELSE 3
      END
      LIMIT 1
    ) rh
    WHERE lower(COALESCE(r.slug, '')) IN (
      'management', 'executive_director', 'rehab_inventory_cs', 'rehab_machine_operator'
    )
    ON CONFLICT (user_id, company_id) DO NOTHING;
  END IF;
END $$;

-- 4. Enforce QC Release & Inspection SoD: remove auto-grants across all roles
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND lower(COALESCE(r.slug, '')) IN (
    'management',
    'executive_director',
    'admin',
    'technical',
    'rehab_inventory_cs',
    'rehab_machine_operator'
  )
  AND lower(COALESCE(p.code, p.name)) IN ('rehab.qc.inspect', 'rehab.qc.release');

-- 5. Reconcile auth_has_company_access to recognize both canonical & live hyphenated slugs
CREATE OR REPLACE FUNCTION public.auth_has_company_access(
  p_company_slug text,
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
  v_raw_slug text;
  v_canonical text;
  v_aliases text[];
  v_explicit_active boolean;
BEGIN
  IF v_auth_uid IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM v_auth_uid THEN
    RETURN false;
  END IF;

  v_uid := COALESCE(v_auth_uid, p_user_id);
  v_raw_slug := lower(trim(COALESCE(p_company_slug, '')));

  IF v_uid IS NULL OR v_raw_slug = '' OR NOT public.auth_is_active(v_uid) THEN
    RETURN false;
  END IF;

  IF replace(v_raw_slug, '_', '-') IN ('rehab-global', 'rehab-global-resources') THEN
    v_canonical := 'rehab_global';
    v_aliases := ARRAY['rehab_global', 'rehab-global-resources', 'rehab-global'];
  ELSIF replace(v_raw_slug, '_', '-') IN ('davejoe-interiors', 'davejoe') THEN
    v_canonical := 'davejoe_interiors';
    v_aliases := ARRAY['davejoe_interiors', 'davejoe-interiors', 'davejoe'];
  ELSE
    v_canonical := v_raw_slug;
    v_aliases := ARRAY[v_raw_slug];
  END IF;

  IF to_regclass('public.user_company_access') IS NOT NULL
     AND to_regclass('public.companies') IS NOT NULL THEN
    SELECT uca.is_active
    INTO v_explicit_active
    FROM public.user_company_access uca
    JOIN public.companies c ON c.id = uca.company_id
    WHERE uca.user_id = v_uid
      AND lower(trim(COALESCE(c.slug, ''))) = ANY(v_aliases)
      AND c.is_active = true
    ORDER BY uca.is_active DESC
    LIMIT 1;

    IF v_explicit_active IS NOT NULL THEN
      RETURN v_explicit_active;
    END IF;
  END IF;

  IF v_canonical = 'rehab_global' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_uid
        AND lower(COALESCE(r.slug, '')) IN ('rehab_inventory_cs', 'rehab_machine_operator')
    );
  END IF;

  IF v_canonical = 'davejoe_interiors' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_uid
        AND lower(COALESCE(r.slug, '')) IN (
          'management', 'executive_director', 'admin', 'technical',
          'supervisor', 'procurement', 'accounts', 'artisan', 'social_media_manager'
        )
    );
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.auth_has_company_access(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_has_company_access(text, uuid) TO authenticated;

-- 6. Ensure PostgREST refreshes schema cache immediately
NOTIFY pgrst, 'reload schema';

COMMIT;
