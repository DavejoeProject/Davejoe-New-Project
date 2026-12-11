-- ==============================================================================
-- DAVEJOE MANAGEMENT TOOL & REHAB GLOBAL RESOURCES LTD
-- MIGRATION: 20261210000001_rehab_security_remediation_and_roles.sql
--
-- Purpose (Idempotent, Transactional, Non-Destructive to Davejoe Operations):
--   1. Multi-company isolation model: companies ('davejoe_interiors', 'rehab_global'),
--      user_company_access, and auth_has_company_access().
--   2. Per-user granular permission grants (public.user_permissions) so scoped
--      Accounts officers can receive 'rehab.staff.manage' individually without
--      granting all Accounts roles user-management privileges.
--   3. Register the 2 new Rehab operational roles ('rehab_inventory_cs' and
--      'rehab_machine_operator') bringing canonical system roles to 12, seed
--      all granular Rehab permissions, and revoke overbroad Rehab permissions
--      from Davejoe Procurement/Accounts.
--   4. Remediate all 7 overly permissive USING (true) / WITH CHECK (true) RLS
--      policies from 20261103000001 and Rehab policies from 20261017000001.
--   5. Harden atomic inventory & intercompany transfer RPCs with active-user
--      checks, RBAC enforcement, positive-quantity validation, idempotency,
--      CHECK (current_stock >= 0), dual-ledger accounting, and ledger
--      immutability triggers.
-- ==============================================================================

BEGIN;

-- Ensure profiles includes employee_code used by admin-manage-user user provisioning
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_code text;

-- ------------------------------------------------------------------------------
-- 1. COMPANY ISOLATION SCHEMA (DAVEJOE INTERIORS VS REHAB GLOBAL)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Drop any restrictive legacy slug CHECK constraint so live hyphenated slugs
-- ('davejoe-interiors', 'rehab-global-resources') remain valid alongside canonical keys.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.companies'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%slug%'
  LOOP
    EXECUTE format('ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'companies'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ~* '\(\s*slug\s*\)'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_slug ON public.companies(slug);
  END IF;
END $$;

-- Non-destructive seed: preserve existing live companies ('davejoe-interiors', 'rehab-global-resources')
INSERT INTO public.companies (slug, name, is_active)
SELECT 'davejoe_interiors', 'Davejoe Interiors', true
WHERE NOT EXISTS (
  SELECT 1 FROM public.companies
  WHERE lower(trim(COALESCE(slug, ''))) IN ('davejoe_interiors', 'davejoe-interiors', 'davejoe')
);

INSERT INTO public.companies (slug, name, is_active)
SELECT 'rehab_global', 'Rehab Global Resources Ltd', true
WHERE NOT EXISTS (
  SELECT 1 FROM public.companies
  WHERE lower(trim(COALESCE(slug, ''))) IN ('rehab_global', 'rehab-global-resources', 'rehab-global')
);

UPDATE public.companies
SET is_active = true
WHERE lower(trim(COALESCE(slug, ''))) IN (
  'davejoe_interiors', 'davejoe-interiors', 'davejoe',
  'rehab_global', 'rehab-global-resources', 'rehab-global'
)
  AND is_active IS DISTINCT FROM true;

CREATE TABLE IF NOT EXISTS public.user_company_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  access_level text NOT NULL DEFAULT 'operational' CHECK (access_level IN ('operational', 'oversight', 'admin')),
  is_active boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  UNIQUE (user_id, company_id)
);

ALTER TABLE public.user_company_access
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS access_level text NOT NULL DEFAULT 'operational',
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS granted_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

DO $$
BEGIN
  -- Backfill company_id from legacy company_slug column if an older draft table exists
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'user_company_access'
      AND column_name = 'company_slug'
  ) THEN
    EXECUTE $sql$
      ALTER TABLE public.user_company_access ALTER COLUMN company_slug DROP NOT NULL
    $sql$;
    EXECUTE $sql$
      UPDATE public.user_company_access uca
      SET company_id = c.id
      FROM public.companies c
      WHERE uca.company_id IS NULL
        AND (
          lower(trim(COALESCE(uca.company_slug, ''))) = lower(trim(COALESCE(c.slug, '')))
          OR (
            lower(trim(COALESCE(uca.company_slug, ''))) IN ('davejoe_interiors', 'davejoe-interiors', 'davejoe')
            AND lower(trim(COALESCE(c.slug, ''))) IN ('davejoe_interiors', 'davejoe-interiors', 'davejoe')
          )
          OR (
            lower(trim(COALESCE(uca.company_slug, ''))) IN ('rehab_global', 'rehab-global-resources', 'rehab-global')
            AND lower(trim(COALESCE(c.slug, ''))) IN ('rehab_global', 'rehab-global-resources', 'rehab-global')
          )
        )
    $sql$;
  END IF;

  -- Ensure access_level constraint exists on pre-existing tables
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.user_company_access'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%access_level%'
  ) THEN
    UPDATE public.user_company_access
    SET access_level = 'operational'
    WHERE access_level IS NULL
       OR access_level NOT IN ('operational', 'oversight', 'admin');

    ALTER TABLE public.user_company_access
      ADD CONSTRAINT chk_user_company_access_level
      CHECK (access_level IN ('operational', 'oversight', 'admin'));
  END IF;

  -- Deduplicate and ensure unique index on (user_id, company_id) for ON CONFLICT
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'user_company_access'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ~* '\(\s*user_id\s*,\s*company_id\s*\)'
  ) THEN
    DELETE FROM public.user_company_access a
    USING public.user_company_access b
    WHERE a.ctid < b.ctid
      AND a.user_id = b.user_id
      AND a.company_id IS NOT NULL
      AND a.company_id = b.company_id;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_company_access_user_company
      ON public.user_company_access(user_id, company_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_company_access_user_id ON public.user_company_access(user_id);
CREATE INDEX IF NOT EXISTS idx_user_company_access_company_id ON public.user_company_access(company_id);

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_company_access ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "companies_select_active_auth" ON public.companies;
CREATE POLICY "companies_select_active_auth" ON public.companies
  FOR SELECT TO authenticated
  USING (public.auth_is_active(auth.uid()));

DROP POLICY IF EXISTS "user_company_access_select_own_or_leadership" ON public.user_company_access;
CREATE POLICY "user_company_access_select_own_or_leadership" ON public.user_company_access
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      user_id = auth.uid()
      OR public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_permission_code('rehab.staff.manage', auth.uid())
    )
  );

DROP POLICY IF EXISTS "user_company_access_mutate_leadership_only" ON public.user_company_access;
CREATE POLICY "user_company_access_mutate_leadership_only" ON public.user_company_access
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  );

-- Remove any accidental general company membership for pure external client_partner accounts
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

-- Seed company access for internal Davejoe staff & leadership (excludes client_partner)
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

-- Grant Rehab Global access to Leadership ('oversight') & Rehab operational roles ('operational')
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

-- Helper: Strict Company Access Evaluation (resolves both canonical and live hyphenated slugs)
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

  -- Fallback strictly by internal operational roles if no explicit membership/revocation row exists
  -- (client_partner is never granted general company access)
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

-- ------------------------------------------------------------------------------
-- 2. PER-USER GRANULAR PERMISSIONS (FOR SCOPED DELEGATION LIKE rehab.staff.manage)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  reason text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, permission_id)
);

ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS granted_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE public.user_permissions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'user_permissions'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ~* '\(\s*user_id\s*,\s*permission_id\s*\)'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS uq_user_permissions_user_perm
      ON public.user_permissions(user_id, permission_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_permissions_user_id ON public.user_permissions(user_id);

ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_permissions_select_own_or_leadership" ON public.user_permissions;
CREATE POLICY "user_permissions_select_own_or_leadership" ON public.user_permissions
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      user_id = auth.uid()
      OR public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  );

DROP POLICY IF EXISTS "user_permissions_mutate_leadership_only" ON public.user_permissions;
CREATE POLICY "user_permissions_mutate_leadership_only" ON public.user_permissions
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  );

-- Update strict permission evaluators to include role_permissions + active user_permissions
-- (Zero leadership wildcard bypass preserved!)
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
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions perm ON perm.id = up.permission_id
    WHERE up.user_id = v_uid
      AND up.is_active = true
      AND (up.expires_at IS NULL OR up.expires_at > now())
      AND (
        lower(COALESCE(trim(perm.code), '')) = lower(trim(p_permission_code))
        OR lower(COALESCE(trim(perm.name), '')) = lower(trim(p_permission_code))
      )
  );
END;
$$;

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
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_permissions up
    JOIN public.permissions p ON p.id = up.permission_id
    WHERE up.user_id = v_user_id
      AND up.is_active = true
      AND (up.expires_at IS NULL OR up.expires_at > now())
      AND (
        lower(COALESCE(trim(p.name), '')) = lower(trim(requested_permission))
        OR lower(COALESCE(trim(p.code), '')) = lower(trim(requested_permission))
      )
  );
END;
$$;

-- Helper: Scope check for Rehab-only vs Davejoe internal staff
CREATE OR REPLACE FUNCTION public.auth_is_rehab_staff(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT COALESCE(
    p_user_id IS NOT NULL
    AND public.auth_is_active(p_user_id)
    AND public.auth_has_company_access('rehab_global', p_user_id)
    AND (
      EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = p_user_id
          AND lower(COALESCE(r.slug, '')) IN ('rehab_inventory_cs', 'rehab_machine_operator', 'management', 'executive_director')
      )
      OR public.auth_has_permission_code('rehab.qc.release', p_user_id)
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.auth_is_rehab_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_is_rehab_staff(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. ADD THE 2 REHAB ROLES (12 CANONICAL ROLES TOTAL) & GRANULAR REHAB PERMISSIONS
-- ------------------------------------------------------------------------------
INSERT INTO public.roles (slug, name, description)
VALUES
  (
    'rehab_inventory_cs',
    'Factory Inventory & Customer Service Officer',
    'Rehab Global raw materials, finished goods, handover tracking, sales orders, dispatch, and customer service operations'
  ),
  (
    'rehab_machine_operator',
    'Machine Operator',
    'Rehab Global factory production execution, material request & receipt acknowledgement, batch output QC handover, and machine safety logs'
  )
ON CONFLICT (slug) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description;

-- Ensure permissions table has code & action columns (handles NOT NULL action & existing unique keys safely)
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS action text;

DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN
    SELECT *
    FROM (
      VALUES
        ('rehab.staff.manage', 'rehab.staff.manage', 'rehab_global', 'staff.manage', 'Scoped authority to create, suspend, and assign Rehab operational roles'),
        ('rehab.dashboard.inventory_cs', 'rehab.dashboard.inventory_cs', 'rehab_global', 'dashboard.inventory_cs', 'Access Rehab Factory Inventory & Customer Service Dashboard'),
        ('rehab.dashboard.operator', 'rehab.dashboard.operator', 'rehab_global', 'dashboard.operator', 'Access Rehab Machine Operator Dashboard'),
        ('rehab.raw_materials.view', 'rehab.raw_materials.view', 'rehab_global', 'raw_materials.view', 'View Rehab raw materials, lots, and quarantine stock'),
        ('rehab.raw_materials.receive', 'rehab.raw_materials.receive', 'rehab_global', 'raw_materials.receive', 'Receive supplier raw material deliveries and record lots'),
        ('rehab.raw_materials.issue', 'rehab.raw_materials.issue', 'rehab_global', 'raw_materials.issue', 'Approve and issue raw materials to factory production jobs'),
        ('rehab.finished_goods.view', 'rehab.finished_goods.view', 'rehab_global', 'finished_goods.view', 'View Rehab finished paint stock and QC status'),
        ('rehab.finished_goods.accept', 'rehab.finished_goods.accept', 'rehab_global', 'finished_goods.accept', 'Accept QC-released paint batches into available finished inventory'),
        ('rehab.finished_goods.dispatch', 'rehab.finished_goods.dispatch', 'rehab_global', 'finished_goods.dispatch', 'Reserve and dispatch available finished paint stock'),
        ('rehab.handovers.view', 'rehab.handovers.view', 'rehab_global', 'handovers.view', 'View material handover requests and discrepancy logs'),
        ('rehab.handovers.issue', 'rehab.handovers.issue', 'rehab_global', 'handovers.issue', 'Issue requested raw materials against production jobs'),
        ('rehab.handovers.acknowledge', 'rehab.handovers.acknowledge', 'rehab_global', 'handovers.acknowledge', 'Acknowledge physical receipt of issued raw materials or report discrepancies'),
        ('rehab.customers.view', 'rehab.customers.view', 'rehab_global', 'customers.view', 'View Rehab third-party customer directory and enquiries'),
        ('rehab.customers.manage', 'rehab.customers.manage', 'rehab_global', 'customers.manage', 'Create and update Rehab customer profiles and enquiries'),
        ('rehab.orders.view', 'rehab.orders.view', 'rehab_global', 'orders.view', 'View Rehab quotations and customer sales orders'),
        ('rehab.orders.manage', 'rehab.orders.manage', 'rehab_global', 'orders.manage', 'Create and process Rehab quotations and customer sales orders'),
        ('rehab.dispatch.view', 'rehab.dispatch.view', 'rehab_global', 'dispatch.view', 'View Rehab dispatch notes, waybills, and PODs'),
        ('rehab.dispatch.manage', 'rehab.dispatch.manage', 'rehab_global', 'dispatch.manage', 'Issue dispatch waybills and confirm deliveries or returns'),
        ('rehab.tickets.view', 'rehab.tickets.view', 'rehab_global', 'tickets.view', 'View Rehab customer service complaints and tickets'),
        ('rehab.tickets.manage', 'rehab.tickets.manage', 'rehab_global', 'tickets.manage', 'Log and resolve Rehab customer service tickets'),
        ('rehab.purchase_reqs.view', 'rehab.purchase_reqs.view', 'rehab_global', 'purchase_reqs.view', 'View Rehab purchase requisitions and suppliers'),
        ('rehab.purchase_reqs.create', 'rehab.purchase_reqs.create', 'rehab_global', 'purchase_reqs.create', 'Submit replenishment purchase requisitions (cannot self-approve)'),
        ('rehab.purchase_reqs.approve', 'rehab.purchase_reqs.approve', 'rehab_global', 'purchase_reqs.approve', 'Approve Rehab replenishment purchase requisitions'),
        ('rehab.intercompany.view', 'rehab.intercompany.view', 'rehab_global', 'intercompany.view', 'View Davejoe internal paint requisitions and intercompany transfers'),
        ('rehab.intercompany.request', 'rehab.intercompany.request', 'rehab_global', 'intercompany.request', 'Submit Davejoe internal paint requisition to Rehab'),
        ('rehab.intercompany.fulfill', 'rehab.intercompany.fulfill', 'rehab_global', 'intercompany.fulfill', 'Reserve and dispatch Rehab paint to Davejoe via atomic transfer'),
        ('rehab.reports.view', 'rehab.reports.view', 'rehab_global', 'reports.view', 'View and export Rehab inventory, handover, order, and customer reports'),
        ('rehab.production.view', 'rehab.production.view', 'rehab_global', 'production.view', 'View assigned Rehab production jobs and status'),
        ('rehab.production.request_materials', 'rehab.production.request_materials', 'rehab_global', 'production.request_materials', 'Submit raw material requests for assigned jobs'),
        ('rehab.production.execute', 'rehab.production.execute', 'rehab_global', 'production.execute', 'Start, pause, complete production stages, and log batch consumption/output'),
        ('rehab.production.submit_qc', 'rehab.production.submit_qc', 'rehab_global', 'production.submit_qc', 'Submit finished batch outputs into QC HOLD'),
        ('rehab.bom.view', 'rehab.bom.view', 'rehab_global', 'bom.view', 'Read-only access to approved formula and BOM instructions for assigned jobs'),
        ('rehab.formulas.manage', 'rehab.formulas.manage', 'rehab_global', 'formulas.manage', 'Create and modify master paint product formulations'),
        ('rehab.machines.view', 'rehab.machines.view', 'rehab_global', 'machines.view', 'View factory machines and operational status'),
        ('rehab.machines.inspect', 'rehab.machines.inspect', 'rehab_global', 'machines.inspect', 'Log pre-operation machine inspections and cleaning checklists'),
        ('rehab.machines.downtime', 'rehab.machines.downtime', 'rehab_global', 'machines.downtime', 'Log machine downtime events and operational faults'),
        ('rehab.machines.maintenance_request', 'rehab.machines.maintenance_request', 'rehab_global', 'machines.maintenance_request', 'Submit machine maintenance requests'),
        ('rehab.safety.log', 'rehab.safety.log', 'rehab_global', 'safety.log', 'Log PPE, factory safety checklists, and HSE incidents'),
        ('rehab.qc.inspect', 'rehab.qc.inspect', 'rehab_global', 'qc.inspect', 'Inspect batches held in QC HOLD and record QC findings'),
        ('rehab.qc.release', 'rehab.qc.release', 'rehab_global', 'qc.release', 'Authorize QC release or rework rejection of finished batches'),
        ('rehab.adjustments.approve', 'rehab.adjustments.approve', 'rehab_global', 'adjustments.approve', 'Approve stock adjustments and inventory discrepancy write-offs')
    ) AS v(p_name, p_code, p_module, p_action, p_desc)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.permissions
      WHERE lower(COALESCE(code, '')) = lower(v_rec.p_code)
         OR lower(name) = lower(v_rec.p_name)
         OR (lower(COALESCE(module, '')) = lower(v_rec.p_module) AND lower(COALESCE(action, '')) = lower(v_rec.p_action))
    ) THEN
      INSERT INTO public.permissions (name, code, module, action, description)
      VALUES (v_rec.p_name, v_rec.p_code, v_rec.p_module, v_rec.p_action, v_rec.p_desc);
    ELSE
      UPDATE public.permissions
      SET code = COALESCE(NULLIF(trim(code), ''), v_rec.p_code),
          action = COALESCE(NULLIF(trim(action), ''), v_rec.p_action),
          module = COALESCE(NULLIF(trim(module), ''), v_rec.p_module),
          description = COALESCE(description, v_rec.p_desc)
      WHERE lower(COALESCE(code, '')) = lower(v_rec.p_code)
         OR lower(name) = lower(v_rec.p_name)
         OR (lower(COALESCE(module, '')) = lower(v_rec.p_module) AND lower(COALESCE(action, '')) = lower(v_rec.p_action));
    END IF;
  END LOOP;
END $$;

-- Backfill code for any existing permission rows
UPDATE public.permissions SET code = name WHERE code IS NULL OR trim(code) = '';

-- Management / CEO & Executive Director receive Rehab oversight permissions EXCEPT QC inspect/release
-- (QC release & inspection must NEVER be auto-assigned to any role; only explicit per-user authorization applies)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) LIKE 'rehab.%'
WHERE lower(r.slug) IN ('management', 'executive_director')
  AND lower(COALESCE(p.code, p.name)) NOT IN ('rehab.qc.inspect', 'rehab.qc.release')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Strict Role Permission Mapping for Dashboard A: rehab_inventory_cs
-- Explicitly EXCLUDES: production.execute, qc.release, formulas.manage, purchase_reqs.approve, adjustments.approve, staff.manage
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN (
  'rehab.view',
  'rehab.dashboard.inventory_cs',
  'rehab.raw_materials.view',
  'rehab.raw_materials.receive',
  'rehab.raw_materials.issue',
  'rehab.finished_goods.view',
  'rehab.finished_goods.accept',
  'rehab.finished_goods.dispatch',
  'rehab.handovers.view',
  'rehab.handovers.issue',
  'rehab.customers.view',
  'rehab.customers.manage',
  'rehab.orders.view',
  'rehab.orders.manage',
  'rehab.dispatch.view',
  'rehab.dispatch.manage',
  'rehab.tickets.view',
  'rehab.tickets.manage',
  'rehab.purchase_reqs.view',
  'rehab.purchase_reqs.create',
  'rehab.intercompany.view',
  'rehab.intercompany.fulfill',
  'rehab.reports.view',
  'rehab.production.view'
)
WHERE lower(r.slug) = 'rehab_inventory_cs'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Strict Role Permission Mapping for Dashboard B: rehab_machine_operator
-- Explicitly EXCLUDES: customers, orders, dispatch, tickets, finished_goods.accept, raw_materials.receive, handovers.issue, qc.release, formulas.manage
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN (
  'rehab.dashboard.operator',
  'rehab.production.view',
  'rehab.production.request_materials',
  'rehab.production.execute',
  'rehab.production.submit_qc',
  'rehab.handovers.view',
  'rehab.handovers.acknowledge',
  'rehab.bom.view',
  'rehab.machines.view',
  'rehab.machines.inspect',
  'rehab.machines.downtime',
  'rehab.machines.maintenance_request',
  'rehab.safety.log'
)
WHERE lower(r.slug) = 'rehab_machine_operator'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Ensure QC Inspection & Release are NEVER automatically granted via role_permissions
-- to Management, Executive Director, Admin, Technical, or Rehab operational roles.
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

-- REVOKE overbroad Rehab permissions previously granted to Davejoe Procurement, Accounts, and Admin
-- (Procurement keeps ONLY intercompany requisition request/view; Accounts keeps NO blanket Rehab permissions unless individually granted rehab.staff.manage)
DELETE FROM public.role_permissions rp
USING public.roles r, public.permissions p
WHERE rp.role_id = r.id
  AND rp.permission_id = p.id
  AND lower(r.slug) IN ('procurement', 'accounts', 'admin')
  AND lower(COALESCE(p.code, p.name)) IN ('rehab.manage', 'rehab.production', 'rehab.sales');

-- Grant Davejoe Procurement intercompany paint requisition request ability ONLY
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON lower(COALESCE(p.code, p.name)) IN (
  'rehab.intercompany.view',
  'rehab.intercompany.request'
)
WHERE lower(r.slug) = 'procurement'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 4. REMEDIATE ALL PERMISSIVE USING(true)/WITH CHECK(true) POLICIES & LEDGER SAFETY
-- ------------------------------------------------------------------------------

-- 4.0 Bootstrap prerequisite inventory, service_requests & legacy Rehab tables idempotently
-- in case 20261017000001 or 20261103000001 has not been applied yet on this database.
CREATE TABLE IF NOT EXISTS public.rehab_paint_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Emulsion',
  color text,
  pack_size text NOT NULL DEFAULT '20 Litres',
  current_stock numeric NOT NULL DEFAULT 0,
  reorder_level numeric NOT NULL DEFAULT 20,
  unit_cost_price numeric NOT NULL DEFAULT 0,
  unit_selling_price numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_production_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number text UNIQUE NOT NULL,
  product_id uuid REFERENCES public.rehab_paint_products(id) ON DELETE SET NULL,
  quantity_produced numeric NOT NULL,
  raw_materials_consumed jsonb DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
  supervisor_id uuid REFERENCES public.profiles(id),
  start_date date DEFAULT current_date,
  completed_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rehab_stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.rehab_paint_products(id) ON DELETE CASCADE,
  movement_type text NOT NULL CHECK (movement_type IN ('production_in', 'internal_transfer_davejoe', 'third_party_sale', 'stock_adjustment', 'damaged_loss')),
  quantity numeric NOT NULL,
  previous_stock numeric NOT NULL DEFAULT 0,
  new_stock numeric NOT NULL DEFAULT 0,
  reference_id text,
  destination_project_id uuid REFERENCES public.projects(id),
  customer_name text,
  unit_price numeric DEFAULT 0,
  total_price numeric DEFAULT 0,
  notes text,
  recorded_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number text UNIQUE NOT NULL,
  customer_name text NOT NULL,
  phone text NOT NULL,
  email text,
  project_address text NOT NULL,
  service_type text NOT NULL,
  requirements_description text NOT NULL,
  enquiry_date date NOT NULL DEFAULT CURRENT_DATE,
  estimated_budget numeric(14,2),
  attachments jsonb DEFAULT '[]'::jsonb,
  internal_notes text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN (
    'new',
    'under_review',
    'awaiting_customer_info',
    'inspection_required',
    'quotation_in_progress',
    'quotation_sent',
    'approved',
    'rejected',
    'converted_to_project',
    'closed'
  )),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  assigned_role text,
  inspection_notes text,
  management_comments text,
  converted_project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_request_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  action text NOT NULL,
  from_status text,
  to_status text,
  notes text,
  performed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  description text,
  unit_of_measure text NOT NULL DEFAULT 'pcs',
  cost_price numeric(14,2) NOT NULL DEFAULT 0,
  selling_price numeric(14,2) NOT NULL DEFAULT 0,
  current_stock numeric(12,2) NOT NULL DEFAULT 0,
  reorder_level numeric(12,2) NOT NULL DEFAULT 5,
  business_unit text NOT NULL DEFAULT 'davejoe' CHECK (business_unit IN ('davejoe', 'rehab_global', 'partner')),
  ownership text NOT NULL DEFAULT 'davejoe_owned' CHECK (ownership IN ('davejoe_owned', 'rehab_owned', 'partner_owned', 'consignment')),
  partner_name text,
  partner_commission_pct numeric(5,2) DEFAULT 0,
  supplier text,
  storage_location text,
  image_url text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'discontinued')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  transaction_type text NOT NULL CHECK (transaction_type IN (
    'stock_in',
    'sale',
    'issue_project',
    'issue_workforce',
    'return',
    'internal_transfer',
    'adjustment',
    'damaged'
  )),
  quantity numeric(12,2) NOT NULL,
  previous_stock numeric(12,2) NOT NULL,
  new_stock numeric(12,2) NOT NULL,
  unit_price numeric(14,2) DEFAULT 0,
  total_price numeric(14,2) DEFAULT 0,
  business_unit text NOT NULL DEFAULT 'davejoe',
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  recipient_workforce_id uuid REFERENCES public.workforce_members(id) ON DELETE SET NULL,
  recipient_name text,
  authorized_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name text,
  customer_phone text,
  payment_status text DEFAULT 'paid',
  payment_method text DEFAULT 'transfer',
  reference_code text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_issuances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuance_code text UNIQUE NOT NULL,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  quantity_issued numeric(12,2) NOT NULL,
  quantity_returned numeric(12,2) NOT NULL DEFAULT 0,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  workforce_member_id uuid REFERENCES public.workforce_members(id) ON DELETE SET NULL,
  recipient_name text NOT NULL,
  authorized_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  returned_at timestamptz,
  status text NOT NULL DEFAULT 'outstanding' CHECK (status IN ('outstanding', 'partially_returned', 'fully_returned', 'consumed')),
  notes text
);

CREATE TABLE IF NOT EXISTS public.inventory_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_number text UNIQUE NOT NULL,
  item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  quantity numeric(12,2) NOT NULL,
  unit_price numeric(14,2) NOT NULL,
  total_price numeric(14,2) NOT NULL,
  customer_name text NOT NULL,
  customer_phone text,
  customer_email text,
  payment_status text NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending', 'partially_paid')),
  payment_method text NOT NULL DEFAULT 'transfer' CHECK (payment_method IN ('transfer', 'cash', 'pos', 'cheque')),
  business_unit text NOT NULL DEFAULT 'davejoe' CHECK (business_unit IN ('davejoe', 'rehab_global', 'partner')),
  salesperson_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  sale_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_number text UNIQUE NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_email text,
  item_id uuid REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  quantity_required numeric(12,2) NOT NULL DEFAULT 1,
  quoted_price numeric(14,2),
  enquiry_date date NOT NULL DEFAULT CURRENT_DATE,
  availability_status text NOT NULL DEFAULT 'in_stock' CHECK (availability_status IN ('in_stock', 'low_stock', 'out_of_stock', 'requires_order')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN (
    'new',
    'awaiting_stock_confirmation',
    'quotation_sent',
    'awaiting_payment',
    'converted_to_sale',
    'not_converted',
    'closed'
  )),
  follow_up_notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.rehab_paint_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rehab_production_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rehab_stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_request_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_issuances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_enquiries ENABLE ROW LEVEL SECURITY;

-- 4A. Positive / Non-Negative Stock Constraints
UPDATE public.inventory_items SET current_stock = 0 WHERE current_stock < 0;
UPDATE public.rehab_paint_products SET current_stock = 0 WHERE current_stock < 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_inventory_items_non_negative_stock') THEN
    ALTER TABLE public.inventory_items
      ADD CONSTRAINT chk_inventory_items_non_negative_stock CHECK (current_stock >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rehab_paint_products_non_negative_stock') THEN
    ALTER TABLE public.rehab_paint_products
      ADD CONSTRAINT chk_rehab_paint_products_non_negative_stock CHECK (current_stock >= 0);
  END IF;
END $$;

-- 4B. Ledger Immutability Trigger (Prevents tampering with movement history)
CREATE OR REPLACE FUNCTION public.trg_prevent_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Ledger records in % are append-only and immutable. Use compensating transactions or approved adjustment RPCs.', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_inventory_transactions_immutable ON public.inventory_transactions;
CREATE TRIGGER trg_inventory_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_ledger_mutation();

DROP TRIGGER IF EXISTS trg_rehab_stock_movements_immutable ON public.rehab_stock_movements;
CREATE TRIGGER trg_rehab_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.rehab_stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_ledger_mutation();

-- 4C. Replace all 7 permissive policies in 20261103000001 + 3 Rehab policies in 20261017000001
DROP POLICY IF EXISTS "service_requests_select" ON public.service_requests;
DROP POLICY IF EXISTS "service_requests_all" ON public.service_requests;
CREATE POLICY "service_requests_select" ON public.service_requests
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('supervisor')
      OR public.auth_has_role('technical')
    )
  );

CREATE POLICY "service_requests_mutate" ON public.service_requests
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('supervisor')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('supervisor')
    )
  );

DROP POLICY IF EXISTS "service_request_history_select" ON public.service_request_history;
DROP POLICY IF EXISTS "service_request_history_insert" ON public.service_request_history;
CREATE POLICY "service_request_history_select" ON public.service_request_history
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('supervisor')
      OR public.auth_has_role('technical')
    )
  );

CREATE POLICY "service_request_history_insert" ON public.service_request_history
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('supervisor')
    )
  );

DROP POLICY IF EXISTS "inventory_items_select" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_items_mutate" ON public.inventory_items;
CREATE POLICY "inventory_items_select" ON public.inventory_items
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
      OR public.auth_has_role('accounts')
      OR public.auth_has_role('supervisor')
      OR public.auth_has_permission_code('materials.view', auth.uid())
    )
  );

CREATE POLICY "inventory_items_mutate" ON public.inventory_items
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

DROP POLICY IF EXISTS "inventory_transactions_select" ON public.inventory_transactions;
DROP POLICY IF EXISTS "inventory_transactions_insert" ON public.inventory_transactions;
CREATE POLICY "inventory_transactions_select" ON public.inventory_transactions
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
      OR public.auth_has_role('accounts')
    )
  );

CREATE POLICY "inventory_transactions_insert" ON public.inventory_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

DROP POLICY IF EXISTS "inventory_issuances_select" ON public.inventory_issuances;
DROP POLICY IF EXISTS "inventory_issuances_mutate" ON public.inventory_issuances;
CREATE POLICY "inventory_issuances_select" ON public.inventory_issuances
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
      OR public.auth_has_role('supervisor')
    )
  );

CREATE POLICY "inventory_issuances_mutate" ON public.inventory_issuances
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

DROP POLICY IF EXISTS "inventory_sales_select" ON public.inventory_sales;
DROP POLICY IF EXISTS "inventory_sales_mutate" ON public.inventory_sales;
CREATE POLICY "inventory_sales_select" ON public.inventory_sales
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
      OR public.auth_has_role('accounts')
    )
  );

CREATE POLICY "inventory_sales_mutate" ON public.inventory_sales
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

DROP POLICY IF EXISTS "inventory_enquiries_select" ON public.inventory_enquiries;
DROP POLICY IF EXISTS "inventory_enquiries_mutate" ON public.inventory_enquiries;
CREATE POLICY "inventory_enquiries_select" ON public.inventory_enquiries
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

CREATE POLICY "inventory_enquiries_mutate" ON public.inventory_enquiries
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('davejoe_interiors', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  );

-- Remediate legacy Rehab policies from 20261017000001
DROP POLICY IF EXISTS "rehab_products_select_policy" ON public.rehab_paint_products;
DROP POLICY IF EXISTS "rehab_products_mutate_policy" ON public.rehab_paint_products;
CREATE POLICY "rehab_products_select_policy" ON public.rehab_paint_products
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND (
      (
        public.auth_has_company_access('rehab_global', auth.uid())
        AND (
          public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
          OR public.auth_has_permission_code('rehab.production.view', auth.uid())
          OR public.auth_has_permission_code('rehab.view', auth.uid())
        )
      )
      OR public.auth_has_permission_code('rehab.intercompany.request', auth.uid())
    )
  );

CREATE POLICY "rehab_products_mutate_policy" ON public.rehab_paint_products
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_permission_code('rehab.finished_goods.accept', auth.uid())
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_permission_code('rehab.finished_goods.accept', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_runs_select_policy" ON public.rehab_production_runs;
DROP POLICY IF EXISTS "rehab_runs_mutate_policy" ON public.rehab_production_runs;
CREATE POLICY "rehab_runs_select_policy" ON public.rehab_production_runs
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.production.view', auth.uid())
      OR public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
    )
  );

CREATE POLICY "rehab_runs_mutate_policy" ON public.rehab_production_runs
  FOR ALL TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.production.execute', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  )
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.production.execute', auth.uid())
      OR public.auth_has_permission_code('rehab.qc.release', auth.uid())
    )
  );

DROP POLICY IF EXISTS "rehab_movements_select_policy" ON public.rehab_stock_movements;
DROP POLICY IF EXISTS "rehab_movements_mutate_policy" ON public.rehab_stock_movements;
CREATE POLICY "rehab_movements_select_policy" ON public.rehab_stock_movements
  FOR SELECT TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.finished_goods.view', auth.uid())
      OR public.auth_has_permission_code('rehab.reports.view', auth.uid())
    )
  );

CREATE POLICY "rehab_movements_insert_policy" ON public.rehab_stock_movements
  FOR INSERT TO authenticated
  WITH CHECK (
    public.auth_is_active(auth.uid())
    AND public.auth_has_company_access('rehab_global', auth.uid())
    AND (
      public.auth_has_permission_code('rehab.finished_goods.accept', auth.uid())
      OR public.auth_has_permission_code('rehab.finished_goods.dispatch', auth.uid())
      OR public.auth_has_permission_code('rehab.intercompany.fulfill', auth.uid())
      OR public.auth_has_permission_code('rehab.adjustments.approve', auth.uid())
    )
  );

-- ------------------------------------------------------------------------------
-- 5. IDEMPOTENCY & HARDENED ATOMIC INVENTORY / INTERCOMPANY TRANSFER RPCs
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_idempotency_keys (
  idempotency_key text PRIMARY KEY,
  operation text NOT NULL,
  actor_id uuid NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.inventory_idempotency_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventory_idempotency_select_own" ON public.inventory_idempotency_keys;
CREATE POLICY "inventory_idempotency_select_own" ON public.inventory_idempotency_keys
  FOR SELECT TO authenticated
  USING (public.auth_is_active(auth.uid()) AND actor_id = auth.uid());

-- Drop prior overloads safely before recreating hardened signatures
DROP FUNCTION IF EXISTS public.record_inventory_sale(uuid, numeric, numeric, text, text, text, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.record_inventory_issuance(uuid, numeric, text, uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public.transfer_rehab_paint_to_davejoe(uuid, numeric, uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.record_inventory_sale(
  p_item_id uuid,
  p_quantity numeric,
  p_unit_price numeric,
  p_customer_name text,
  p_customer_phone text DEFAULT NULL,
  p_customer_email text DEFAULT NULL,
  p_payment_method text DEFAULT 'transfer',
  p_payment_status text DEFAULT 'paid',
  p_notes text DEFAULT NULL,
  p_salesperson_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_item record;
  v_new_stock numeric;
  v_sale_number text;
  v_sale_id uuid;
  v_total_price numeric;
  v_existing jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.auth_is_active(v_actor_id) THEN
    RAISE EXCEPTION 'Unauthorized: active authenticated staff account required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_has_company_access('davejoe_interiors', v_actor_id)
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  ) THEN
    RAISE EXCEPTION 'Access Denied: user lacks Davejoe commercial sales authority.' USING ERRCODE = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be strictly positive (> 0).';
  END IF;

  IF p_unit_price IS NULL OR p_unit_price < 0 THEN
    RAISE EXCEPTION 'Unit price cannot be negative.';
  END IF;

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT response INTO v_existing
    FROM public.inventory_idempotency_keys
    WHERE idempotency_key = trim(p_idempotency_key)
      AND operation = 'record_inventory_sale';
    IF v_existing IS NOT NULL THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_item
  FROM public.inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item % not found', p_item_id;
  END IF;

  IF v_item.current_stock < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock for "%". Required: %, Available: %',
      v_item.name, p_quantity, v_item.current_stock;
  END IF;

  v_new_stock := v_item.current_stock - p_quantity;
  v_total_price := p_quantity * p_unit_price;
  v_sale_number := 'SL-' || to_char(now(), 'YYYYMMDD') || '-' || LPAD(FLOOR(random() * 9000 + 1000)::text, 4, '0');

  UPDATE public.inventory_items
  SET current_stock = v_new_stock,
      updated_at = now()
  WHERE id = p_item_id;

  INSERT INTO public.inventory_sales (
    sale_number, item_id, quantity, unit_price, total_price,
    customer_name, customer_phone, customer_email,
    payment_status, payment_method, business_unit, salesperson_id, notes
  ) VALUES (
    v_sale_number, p_item_id, p_quantity, p_unit_price, v_total_price,
    trim(p_customer_name), p_customer_phone, p_customer_email,
    COALESCE(p_payment_status, 'paid'), COALESCE(p_payment_method, 'transfer'),
    v_item.business_unit, v_actor_id, p_notes
  ) RETURNING id INTO v_sale_id;

  INSERT INTO public.inventory_transactions (
    item_id, transaction_type, quantity, previous_stock, new_stock,
    unit_price, total_price, business_unit, customer_name, customer_phone,
    payment_status, payment_method, reference_code, notes, created_by
  ) VALUES (
    p_item_id, 'sale', p_quantity, v_item.current_stock, v_new_stock,
    p_unit_price, v_total_price, v_item.business_unit, trim(p_customer_name), p_customer_phone,
    COALESCE(p_payment_status, 'paid'), COALESCE(p_payment_method, 'transfer'),
    v_sale_number, p_notes, v_actor_id
  );

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
    VALUES (
      v_actor_id, 'inventory.sale_recorded', 'inventory', 'inventory_sales', v_sale_id::text,
      jsonb_build_object('sale_number', v_sale_number, 'item_id', p_item_id, 'quantity', p_quantity, 'new_stock', v_new_stock)
    );
  END IF;

  v_existing := jsonb_build_object(
    'success', true,
    'sale_id', v_sale_id,
    'sale_number', v_sale_number,
    'new_stock', v_new_stock
  );

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id, response)
    VALUES (trim(p_idempotency_key), 'record_inventory_sale', v_actor_id, v_existing)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_existing;
END;
$$;

REVOKE ALL ON FUNCTION public.record_inventory_sale(uuid, numeric, numeric, text, text, text, text, text, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_inventory_sale(uuid, numeric, numeric, text, text, text, text, text, text, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_inventory_issuance(
  p_item_id uuid,
  p_quantity numeric,
  p_recipient_name text,
  p_project_id uuid DEFAULT NULL,
  p_workforce_member_id uuid DEFAULT NULL,
  p_authorized_by uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_item record;
  v_new_stock numeric;
  v_issuance_code text;
  v_issuance_id uuid;
  v_existing jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.auth_is_active(v_actor_id) THEN
    RAISE EXCEPTION 'Unauthorized: active authenticated staff account required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_has_company_access('davejoe_interiors', v_actor_id)
    AND (
      public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
      OR public.auth_has_role('admin')
      OR public.auth_has_role('procurement')
    )
  ) THEN
    RAISE EXCEPTION 'Access Denied: user lacks Davejoe material issuance authority.' USING ERRCODE = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Issuance quantity must be strictly positive (> 0).';
  END IF;

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT response INTO v_existing
    FROM public.inventory_idempotency_keys
    WHERE idempotency_key = trim(p_idempotency_key)
      AND operation = 'record_inventory_issuance';
    IF v_existing IS NOT NULL THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_item
  FROM public.inventory_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item % not found', p_item_id;
  END IF;

  IF v_item.current_stock < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock to issue "%". Required: %, Available: %',
      v_item.name, p_quantity, v_item.current_stock;
  END IF;

  v_new_stock := v_item.current_stock - p_quantity;
  v_issuance_code := 'ISS-' || to_char(now(), 'YYYYMMDD') || '-' || LPAD(FLOOR(random() * 9000 + 1000)::text, 4, '0');

  UPDATE public.inventory_items
  SET current_stock = v_new_stock, updated_at = now()
  WHERE id = p_item_id;

  INSERT INTO public.inventory_issuances (
    issuance_code, item_id, quantity_issued, project_id, workforce_member_id,
    recipient_name, authorized_by, notes
  ) VALUES (
    v_issuance_code, p_item_id, p_quantity, p_project_id, p_workforce_member_id,
    trim(p_recipient_name), v_actor_id, p_notes
  ) RETURNING id INTO v_issuance_id;

  INSERT INTO public.inventory_transactions (
    item_id, transaction_type, quantity, previous_stock, new_stock, business_unit,
    project_id, recipient_workforce_id, recipient_name, authorized_by, reference_code, notes, created_by
  ) VALUES (
    p_item_id, CASE WHEN p_project_id IS NOT NULL THEN 'issue_project' ELSE 'issue_workforce' END,
    p_quantity, v_item.current_stock, v_new_stock, v_item.business_unit,
    p_project_id, p_workforce_member_id, trim(p_recipient_name), v_actor_id, v_issuance_code, p_notes, v_actor_id
  );

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
    VALUES (
      v_actor_id, 'inventory.issuance_recorded', 'inventory', 'inventory_issuances', v_issuance_id::text,
      jsonb_build_object('issuance_code', v_issuance_code, 'item_id', p_item_id, 'quantity', p_quantity, 'new_stock', v_new_stock)
    );
  END IF;

  v_existing := jsonb_build_object(
    'success', true,
    'issuance_id', v_issuance_id,
    'issuance_code', v_issuance_code,
    'new_stock', v_new_stock
  );

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id, response)
    VALUES (trim(p_idempotency_key), 'record_inventory_issuance', v_actor_id, v_existing)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_existing;
END;
$$;

REVOKE ALL ON FUNCTION public.record_inventory_issuance(uuid, numeric, text, uuid, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_inventory_issuance(uuid, numeric, text, uuid, uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.transfer_rehab_paint_to_davejoe(
  p_rehab_product_id uuid,
  p_quantity numeric,
  p_destination_project_id uuid DEFAULT NULL,
  p_authorized_by uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_rehab_item record;
  v_davejoe_item record;
  v_new_rehab_stock numeric;
  v_prev_davejoe_stock numeric;
  v_new_davejoe_stock numeric;
  v_davejoe_item_id uuid;
  v_ref_code text;
  v_existing jsonb;
BEGIN
  IF v_actor_id IS NULL OR NOT public.auth_is_active(v_actor_id) THEN
    RAISE EXCEPTION 'Unauthorized: active authenticated staff account required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.auth_has_company_access('rehab_global', v_actor_id)
    AND (
      public.auth_has_permission_code('rehab.intercompany.fulfill', v_actor_id)
      OR public.auth_has_role('management')
      OR public.auth_has_role('executive_director')
    )
  ) THEN
    RAISE EXCEPTION 'Access Denied: user lacks Rehab intercompany fulfillment authority.' USING ERRCODE = '42501';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be strictly positive (> 0).';
  END IF;

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    SELECT response INTO v_existing
    FROM public.inventory_idempotency_keys
    WHERE idempotency_key = trim(p_idempotency_key)
      AND operation = 'transfer_rehab_paint_to_davejoe';
    IF v_existing IS NOT NULL THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_rehab_item
  FROM public.rehab_paint_products
  WHERE id = p_rehab_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rehab Paint Product % not found', p_rehab_product_id;
  END IF;

  IF v_rehab_item.current_stock < p_quantity THEN
    RAISE EXCEPTION 'Insufficient Rehab Global paint stock for "%". Required: %, Available: %',
      v_rehab_item.name, p_quantity, v_rehab_item.current_stock;
  END IF;

  v_new_rehab_stock := v_rehab_item.current_stock - p_quantity;
  v_ref_code := 'TRF-RHB-' || to_char(now(), 'YYYYMMDD') || '-' || LPAD(FLOOR(random() * 9000 + 1000)::text, 4, '0');

  -- 1. Deduct from Rehab Global finished product ledger
  UPDATE public.rehab_paint_products
  SET current_stock = v_new_rehab_stock,
      updated_at = now()
  WHERE id = p_rehab_product_id;

  INSERT INTO public.rehab_stock_movements (
    product_id, movement_type, quantity, previous_stock, new_stock,
    reference_id, destination_project_id, unit_price, total_price, notes, recorded_by
  ) VALUES (
    p_rehab_product_id, 'internal_transfer_davejoe', -ABS(p_quantity),
    v_rehab_item.current_stock, v_new_rehab_stock,
    v_ref_code, p_destination_project_id,
    v_rehab_item.unit_selling_price, v_rehab_item.unit_selling_price * p_quantity,
    COALESCE(p_notes, 'Intercompany transfer from Rehab Global to Davejoe Interiors'),
    v_actor_id
  );

  -- 2. Atomic dual-ledger credit into Davejoe inventory_items & inventory_transactions
  SELECT * INTO v_davejoe_item
  FROM public.inventory_items
  WHERE sku = v_rehab_item.sku
  FOR UPDATE;

  IF FOUND THEN
    v_davejoe_item_id := v_davejoe_item.id;
    v_prev_davejoe_stock := COALESCE(v_davejoe_item.current_stock, 0);
    v_new_davejoe_stock := v_prev_davejoe_stock + p_quantity;

    UPDATE public.inventory_items
    SET current_stock = v_new_davejoe_stock,
        updated_at = now()
    WHERE id = v_davejoe_item_id;
  ELSE
    v_prev_davejoe_stock := 0;
    v_new_davejoe_stock := p_quantity;

    INSERT INTO public.inventory_items (
      sku, name, category, description, unit_of_measure,
      cost_price, selling_price, current_stock, reorder_level,
      business_unit, ownership, partner_name, supplier, storage_location, status
    ) VALUES (
      v_rehab_item.sku, v_rehab_item.name, 'paints',
      COALESCE(v_rehab_item.color, '') || ' (' || v_rehab_item.category || ')',
      COALESCE(v_rehab_item.pack_size, 'Bucket (20L)'),
      COALESCE(v_rehab_item.unit_cost_price, 0),
      COALESCE(v_rehab_item.unit_selling_price, 0),
      v_new_davejoe_stock,
      COALESCE(v_rehab_item.reorder_level, 5),
      'rehab_global', 'rehab_owned', 'Rehab Global Resources Ltd',
      'Rehab Global Paint Factory', 'Davejoe Central Store', 'active'
    )
    RETURNING id INTO v_davejoe_item_id;
  END IF;

  INSERT INTO public.inventory_transactions (
    item_id, transaction_type, quantity, previous_stock, new_stock,
    unit_price, total_price, business_unit, project_id, authorized_by,
    reference_code, notes, created_by
  ) VALUES (
    v_davejoe_item_id, 'internal_transfer', p_quantity, v_prev_davejoe_stock, v_new_davejoe_stock,
    COALESCE(v_rehab_item.unit_selling_price, 0), COALESCE(v_rehab_item.unit_selling_price, 0) * p_quantity,
    'davejoe', p_destination_project_id, v_actor_id, v_ref_code,
    COALESCE(p_notes, 'Received via intercompany transfer from Rehab Global'), v_actor_id
  );

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (actor_id, action, module, table_name, record_id, new_values)
    VALUES (
      v_actor_id, 'rehab.intercompany_transfer_completed', 'rehab_global',
      'rehab_stock_movements', v_ref_code,
      jsonb_build_object(
        'rehab_product_id', p_rehab_product_id,
        'davejoe_item_id', v_davejoe_item_id,
        'quantity', p_quantity,
        'destination_project_id', p_destination_project_id,
        'new_rehab_stock', v_new_rehab_stock,
        'new_davejoe_stock', v_new_davejoe_stock
      )
    );
  END IF;

  v_existing := jsonb_build_object(
    'success', true,
    'transfer_code', v_ref_code,
    'new_rehab_stock', v_new_rehab_stock,
    'davejoe_item_id', v_davejoe_item_id,
    'new_davejoe_stock', v_new_davejoe_stock
  );

  IF NULLIF(trim(COALESCE(p_idempotency_key, '')), '') IS NOT NULL THEN
    INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id, response)
    VALUES (trim(p_idempotency_key), 'transfer_rehab_paint_to_davejoe', v_actor_id, v_existing)
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_existing;
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_rehab_paint_to_davejoe(uuid, numeric, uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_rehab_paint_to_davejoe(uuid, numeric, uuid, uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. REALTIME PUBLICATION SYNC FOR NEW RBAC & ACCESS TABLES
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['user_permissions', 'user_company_access'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
