-- ==============================================================================
-- DAVEJOE MANAGEMENT TOOL & REHAB GLOBAL RESOURCES LTD
-- MIGRATION: 20261210000004_global_live_chat_and_communication_centre.sql
--
-- Purpose:
--   1. Real-time internal staff-to-staff & client-to-project-team messaging schema:
--      - public.chat_conversations
--      - public.chat_participants
--      - public.chat_messages
--      - public.chat_message_receipts
--   2. Strict Row-Level Security (authenticated active users only; zero USING(true);
--      zero direct client inserts/deletes that allow participant injection or
--      message spoofing; immutable message history).
--   3. Granular archive permission `chat.archive.view` granted ONLY to
--      `management` and `executive_director` (never automatically to `admin`).
--   4. Hardened SECURITY DEFINER RPCs for:
--      - Authorized staff directory (role-first selection, company-isolated, active only)
--      - Authorized client project contacts (assigned team + 3 compulsory leadership roles)
--      - Duplicate-safe direct & project conversation creation
--      - Rate-limited message sending + notification emission + receipts
--      - Paginated message fetching & delivery/read receipt updates
--      - Audited read-only Communication Centre archive for Management & Executive Director
--   5. Supabase Realtime publication registration for live chat synchronization.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. PERMISSION FOR MANAGEMENT / EXECUTIVE DIRECTOR COMMUNICATION ARCHIVE
-- ------------------------------------------------------------------------------
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS action text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.permissions
    WHERE lower(COALESCE(code, '')) = 'chat.archive.view'
       OR lower(name) = 'chat.archive.view'
       OR (lower(COALESCE(module, '')) = 'communication' AND lower(COALESCE(action, '')) = 'view')
  ) THEN
    INSERT INTO public.permissions (name, code, module, action, description)
    VALUES (
      'chat.archive.view',
      'chat.archive.view',
      'communication',
      'view',
      'Read-only organization-wide oversight of the Communication Centre chat archive'
    );
  ELSE
    UPDATE public.permissions
    SET code = COALESCE(NULLIF(trim(code), ''), 'chat.archive.view'),
        action = COALESCE(NULLIF(trim(action), ''), 'view'),
        module = COALESCE(NULLIF(trim(module), ''), 'communication'),
        description = COALESCE(description, 'Read-only organization-wide oversight of the Communication Centre chat archive')
    WHERE lower(COALESCE(code, '')) = 'chat.archive.view'
       OR lower(name) = 'chat.archive.view'
       OR (lower(COALESCE(module, '')) = 'communication' AND lower(COALESCE(action, '')) = 'view');
  END IF;
END $$;

UPDATE public.permissions SET code = name WHERE code IS NULL OR trim(code) = '';

-- Grant archive oversight strictly to Management / CEO & Executive Director (never Admin by default)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p
  ON lower(COALESCE(p.code, p.name)) = 'chat.archive.view'
  OR (lower(COALESCE(p.module, '')) = 'communication' AND lower(COALESCE(p.action, '')) = 'view')
WHERE lower(r.slug) IN ('management', 'executive_director')
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  )
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. CORE CHAT TABLES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_type text NOT NULL CHECK (conversation_type IN ('direct', 'project')),
  company_id uuid,
  company_slug text NOT NULL DEFAULT 'davejoe_interiors'
    CHECK (company_slug IN ('davejoe_interiors', 'rehab_global', 'cross_company')),
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  direct_pair_key text,
  project_pair_key text,
  subject text,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz,
  last_message_preview text,
  last_message_sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  CONSTRAINT chk_chat_project_required CHECK (
    (conversation_type = 'project' AND project_id IS NOT NULL AND client_id IS NOT NULL)
    OR (conversation_type = 'direct' AND project_id IS NULL)
  )
);

DO $$
BEGIN
  IF to_regclass('public.companies') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'fk_chat_conversations_company'
         AND conrelid = 'public.chat_conversations'::regclass
     )
  THEN
    ALTER TABLE public.chat_conversations
      ADD CONSTRAINT fk_chat_conversations_company
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.chat_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  participant_type text NOT NULL CHECK (participant_type IN ('staff', 'leadership', 'client')),
  role_slug text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_delivered_at timestamptz,
  last_read_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'system')),
  message_text text NOT NULL CHECK (char_length(trim(message_text)) >= 1 AND char_length(message_text) <= 4000),
  reply_to_message_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.chat_message_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delivered_at timestamptz,
  read_at timestamptz,
  UNIQUE (message_id, user_id)
);

-- Indexes & Duplicate Conversation Prevention
CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_direct_pair
  ON public.chat_conversations (direct_pair_key)
  WHERE conversation_type = 'direct' AND direct_pair_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_chat_project_pair
  ON public.chat_conversations (project_pair_key)
  WHERE conversation_type = 'project' AND project_pair_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_conversations_last_msg
  ON public.chat_conversations (last_message_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_conversations_project
  ON public.chat_conversations (project_id)
  WHERE project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_conversations_client
  ON public.chat_conversations (client_id)
  WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_participants_user_active
  ON public.chat_participants (user_id, is_active, conversation_id);

CREATE INDEX IF NOT EXISTS idx_chat_participants_conv
  ON public.chat_participants (conversation_id);

CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_created
  ON public.chat_messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_sender
  ON public.chat_messages (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_receipts_msg_user
  ON public.chat_message_receipts (message_id, user_id);

CREATE INDEX IF NOT EXISTS idx_chat_receipts_conv_user
  ON public.chat_message_receipts (conversation_id, user_id);

-- ------------------------------------------------------------------------------
-- 3. SECURITY HELPERS (SELF-CONTAINED, NON-RECURSIVE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.auth_is_chat_participant(
  p_conversation_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_participants cp
    JOIN public.profiles p ON p.id = cp.user_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = COALESCE(p_user_id, auth.uid())
      AND cp.is_active = true
      AND lower(p.status::text) = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.auth_is_chat_participant(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_is_chat_participant(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auth_can_view_chat_archive(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := COALESCE(auth.uid(), p_user_id);
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RETURN false;
  END IF;

  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN false;
  END IF;

  -- Strictly requires BOTH Leadership role (Management/CEO or Executive Director)
  -- AND explicit chat.archive.view permission. Admin does not qualify by default.
  RETURN (
    public.auth_has_role('management')
    OR public.auth_has_role('executive_director')
  )
  AND public.auth_has_permission_code('chat.archive.view', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.auth_can_view_chat_archive(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_can_view_chat_archive(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_resolve_display_name(
  p_first text,
  p_last text,
  p_display text,
  p_email text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT COALESCE(
    NULLIF(trim(p_display), ''),
    NULLIF(trim(concat_ws(' ', NULLIF(trim(p_first), ''), NULLIF(trim(p_last), ''))), ''),
    NULLIF(split_part(COALESCE(p_email, ''), '@', 1), ''),
    'Team Member'
  );
$$;

DO $$
BEGIN
  IF to_regclass('public.user_company_access') IS NOT NULL THEN
    ALTER TABLE public.user_company_access ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
  END IF;
  IF to_regclass('public.companies') IS NOT NULL THEN
    ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.chat_get_user_company_slugs(
  p_user_id uuid
)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slugs text[];
BEGIN
  IF p_user_id IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;

  IF to_regclass('public.user_company_access') IS NOT NULL THEN
    IF to_regclass('public.companies') IS NOT NULL THEN
      EXECUTE $q$
        SELECT COALESCE(array_agg(DISTINCT resolved_slug ORDER BY resolved_slug), ARRAY[]::text[])
        FROM (
          SELECT CASE
            WHEN replace(lower(COALESCE(
              NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_slug', '')), ''),
              NULLIF(trim(COALESCE(to_jsonb(c)->>'slug', '')), ''),
              ''
            )), '_', '-') IN ('rehab-global', 'rehab-global-resources') THEN 'rehab_global'
            WHEN replace(lower(COALESCE(
              NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_slug', '')), ''),
              NULLIF(trim(COALESCE(to_jsonb(c)->>'slug', '')), ''),
              ''
            )), '_', '-') IN ('davejoe-interiors', 'davejoe') THEN 'davejoe_interiors'
            ELSE lower(COALESCE(
              NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_slug', '')), ''),
              NULLIF(trim(COALESCE(to_jsonb(c)->>'slug', '')), ''),
              ''
            ))
          END AS resolved_slug
          FROM public.user_company_access uca
          LEFT JOIN public.companies c
            ON c.id::text = NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_id', '')), '')
          WHERE uca.user_id = $1
            AND COALESCE(
              (to_jsonb(uca)->>'is_active')::boolean,
              lower(COALESCE(to_jsonb(uca)->>'status', 'active')) = 'active'
            ) = true
            AND NULLIF(trim(COALESCE(to_jsonb(uca)->>'revoked_at', '')), '') IS NULL
            AND COALESCE((to_jsonb(c)->>'is_active')::boolean, true) = true
        ) t
        WHERE resolved_slug <> ''
      $q$
      INTO v_slugs
      USING p_user_id;
    ELSE
      EXECUTE $q$
        SELECT COALESCE(array_agg(DISTINCT resolved_slug ORDER BY resolved_slug), ARRAY[]::text[])
        FROM (
          SELECT CASE
            WHEN replace(lower(trim(COALESCE(to_jsonb(uca)->>'company_slug', ''))), '_', '-') IN ('rehab-global', 'rehab-global-resources') THEN 'rehab_global'
            WHEN replace(lower(trim(COALESCE(to_jsonb(uca)->>'company_slug', ''))), '_', '-') IN ('davejoe-interiors', 'davejoe') THEN 'davejoe_interiors'
            ELSE lower(trim(COALESCE(to_jsonb(uca)->>'company_slug', '')))
          END AS resolved_slug
          FROM public.user_company_access uca
          WHERE uca.user_id = $1
            AND COALESCE(
              (to_jsonb(uca)->>'is_active')::boolean,
              lower(COALESCE(to_jsonb(uca)->>'status', 'active')) = 'active'
            ) = true
            AND NULLIF(trim(COALESCE(to_jsonb(uca)->>'revoked_at', '')), '') IS NULL
        ) t
        WHERE resolved_slug <> ''
      $q$
      INTO v_slugs
      USING p_user_id;
    END IF;

    IF v_slugs IS NOT NULL AND array_length(v_slugs, 1) IS NOT NULL THEN
      RETURN v_slugs;
    END IF;
  END IF;

  -- Fallback strictly derived from canonical user_roles when user_company_access has no rows yet
  -- (client_partner is isolated to project portal access, never general company membership)
  SELECT COALESCE(
    array_agg(DISTINCT slug_item ORDER BY slug_item),
    ARRAY[]::text[]
  )
  INTO v_slugs
  FROM (
    SELECT
      CASE
        WHEN lower(COALESCE(r.slug, '')) IN ('rehab_inventory_cs', 'rehab_machine_operator') THEN 'rehab_global'
        WHEN lower(COALESCE(r.slug, '')) IN ('management', 'executive_director') THEN unnest(ARRAY['davejoe_interiors', 'rehab_global'])
        ELSE 'davejoe_interiors'
      END AS slug_item
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
      AND lower(COALESCE(r.slug, '')) <> 'client_partner'
  ) sub;

  RETURN COALESCE(v_slugs, ARRAY[]::text[]);
END;
$$;

REVOKE ALL ON FUNCTION public.chat_get_user_company_slugs(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_get_user_company_slugs(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_user_has_company_access(
  p_company_slug text,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw_slug text := lower(trim(COALESCE(p_company_slug, '')));
  v_slug text;
  v_aliases text[];
  v_explicit_active boolean;
BEGIN
  IF p_user_id IS NULL OR v_raw_slug = '' OR NOT public.auth_is_active(p_user_id) THEN
    RETURN false;
  END IF;

  IF replace(v_raw_slug, '_', '-') IN ('rehab-global', 'rehab-global-resources') THEN
    v_slug := 'rehab_global';
    v_aliases := ARRAY['rehab_global', 'rehab-global-resources', 'rehab-global'];
  ELSIF replace(v_raw_slug, '_', '-') IN ('davejoe-interiors', 'davejoe') THEN
    v_slug := 'davejoe_interiors';
    v_aliases := ARRAY['davejoe_interiors', 'davejoe-interiors', 'davejoe'];
  ELSE
    v_slug := v_raw_slug;
    v_aliases := ARRAY[v_raw_slug];
  END IF;

  IF p_user_id = auth.uid() AND to_regprocedure('public.auth_has_company_access(text, uuid)') IS NOT NULL THEN
    BEGIN
      IF v_slug = 'rehab_global' THEN
        RETURN public.auth_has_company_access('rehab_global', p_user_id);
      ELSIF v_slug = 'davejoe_interiors' THEN
        RETURN public.auth_has_company_access('davejoe_interiors', p_user_id);
      END IF;
    EXCEPTION WHEN undefined_column OR undefined_table THEN
      NULL;
    END;
  END IF;

  IF to_regclass('public.user_company_access') IS NOT NULL THEN
    IF to_regclass('public.companies') IS NOT NULL THEN
      EXECUTE $q$
        SELECT (
          COALESCE(
            (to_jsonb(uca)->>'is_active')::boolean,
            lower(COALESCE(to_jsonb(uca)->>'status', 'active')) = 'active'
          )
          AND NULLIF(trim(COALESCE(to_jsonb(uca)->>'revoked_at', '')), '') IS NULL
          AND COALESCE((to_jsonb(c)->>'is_active')::boolean, true)
        )
        FROM public.user_company_access uca
        LEFT JOIN public.companies c
          ON c.id::text = NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_id', '')), '')
        WHERE uca.user_id = $1
          AND lower(COALESCE(
            NULLIF(trim(COALESCE(to_jsonb(uca)->>'company_slug', '')), ''),
            NULLIF(trim(COALESCE(to_jsonb(c)->>'slug', '')), ''),
            ''
          )) = ANY($2)
        LIMIT 1
      $q$
      INTO v_explicit_active
      USING p_user_id, v_aliases;
    ELSE
      EXECUTE $q$
        SELECT (
          COALESCE(
            (to_jsonb(uca)->>'is_active')::boolean,
            lower(COALESCE(to_jsonb(uca)->>'status', 'active')) = 'active'
          )
          AND NULLIF(trim(COALESCE(to_jsonb(uca)->>'revoked_at', '')), '') IS NULL
        )
        FROM public.user_company_access uca
        WHERE uca.user_id = $1
          AND lower(trim(COALESCE(to_jsonb(uca)->>'company_slug', ''))) = ANY($2)
        LIMIT 1
      $q$
      INTO v_explicit_active
      USING p_user_id, v_aliases;
    END IF;

    IF v_explicit_active IS NOT NULL THEN
      RETURN v_explicit_active;
    END IF;
  END IF;

  RETURN v_slug = ANY(public.chat_get_user_company_slugs(p_user_id));
END;
$$;

REVOKE ALL ON FUNCTION public.chat_user_has_company_access(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_user_has_company_access(text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. STRICT ROW-LEVEL SECURITY POLICIES
-- ------------------------------------------------------------------------------
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_message_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.chat_conversations FROM anon, authenticated;
REVOKE ALL ON public.chat_participants FROM anon, authenticated;
REVOKE ALL ON public.chat_messages FROM anon, authenticated;
REVOKE ALL ON public.chat_message_receipts FROM anon, authenticated;

GRANT SELECT ON public.chat_conversations TO authenticated;
GRANT SELECT ON public.chat_participants TO authenticated;
GRANT SELECT ON public.chat_messages TO authenticated;
GRANT SELECT ON public.chat_message_receipts TO authenticated;

-- Participant-only SELECT policies for real-time widget & Realtime subscriptions.
-- Org-wide Communication Centre archive uses dedicated audited SECURITY DEFINER RPCs
-- so ordinary Realtime subscriptions never receive org-wide messages.
DROP POLICY IF EXISTS "chat_conversations_select_participants" ON public.chat_conversations;
CREATE POLICY "chat_conversations_select_participants"
  ON public.chat_conversations
  FOR SELECT
  TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_chat_participant(id, auth.uid())
  );

DROP POLICY IF EXISTS "chat_participants_select_participants" ON public.chat_participants;
CREATE POLICY "chat_participants_select_participants"
  ON public.chat_participants
  FOR SELECT
  TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_chat_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "chat_messages_select_participants" ON public.chat_messages;
CREATE POLICY "chat_messages_select_participants"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_chat_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "chat_message_receipts_select_participants" ON public.chat_message_receipts;
CREATE POLICY "chat_message_receipts_select_participants"
  ON public.chat_message_receipts
  FOR SELECT
  TO authenticated
  USING (
    public.auth_is_active(auth.uid())
    AND public.auth_is_chat_participant(conversation_id, auth.uid())
  );

-- Immutability safeguard on chat_messages: no silent updates or deletions via SQL
CREATE OR REPLACE FUNCTION public.trg_protect_chat_message_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Chat message history is immutable and cannot be edited or deleted.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_chat_messages_immutable ON public.chat_messages;
CREATE TRIGGER trg_chat_messages_immutable
  BEFORE UPDATE OR DELETE ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_protect_chat_message_history();

-- ------------------------------------------------------------------------------
-- 5. DIRECTORY RPCs (SAFE NON-SENSITIVE PROFILES, ROLE & COMPANY BOUNDED)
-- ------------------------------------------------------------------------------

-- 5A-0. Senior management & shared-project helpers for live chat visibility
CREATE OR REPLACE FUNCTION public.chat_user_is_senior_management(
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    p_user_id IS NOT NULL
    AND public.auth_is_active(p_user_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_user_id
        AND lower(trim(COALESCE(r.slug, ''))) IN ('management', 'executive_director', 'admin')
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.chat_user_is_senior_management(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_user_is_senior_management(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_users_share_project(
  p_user_a uuid,
  p_user_b uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_pm boolean := to_regclass('public.project_members') IS NOT NULL;
  v_has_pwa boolean := (
    to_regclass('public.project_workforce_assignments') IS NOT NULL
    AND to_regclass('public.workforce_members') IS NOT NULL
  );
  v_shared boolean := false;
BEGIN
  IF p_user_a IS NULL OR p_user_b IS NULL OR p_user_a = p_user_b THEN
    RETURN false;
  END IF;

  IF v_has_pm AND v_has_pwa THEN
    EXECUTE $q$
      WITH user_projects_a AS (
        SELECT pm.project_id
        FROM public.project_members pm
        WHERE pm.user_id = $1
        UNION
        SELECT pwa.project_id
        FROM public.project_workforce_assignments pwa
        JOIN public.workforce_members wm ON wm.id = pwa.workforce_member_id
        WHERE wm.profile_id = $1
          AND COALESCE((to_jsonb(pwa)->>'is_active')::boolean, true) = true
      ),
      user_projects_b AS (
        SELECT pm.project_id
        FROM public.project_members pm
        WHERE pm.user_id = $2
        UNION
        SELECT pwa.project_id
        FROM public.project_workforce_assignments pwa
        JOIN public.workforce_members wm ON wm.id = pwa.workforce_member_id
        WHERE wm.profile_id = $2
          AND COALESCE((to_jsonb(pwa)->>'is_active')::boolean, true) = true
      )
      SELECT EXISTS (
        SELECT 1
        FROM user_projects_a a
        JOIN user_projects_b b ON b.project_id = a.project_id
      )
    $q$
    INTO v_shared
    USING p_user_a, p_user_b;
  ELSIF v_has_pm THEN
    EXECUTE $q$
      SELECT EXISTS (
        SELECT 1
        FROM public.project_members a
        JOIN public.project_members b ON b.project_id = a.project_id
        WHERE a.user_id = $1 AND b.user_id = $2
      )
    $q$
    INTO v_shared
    USING p_user_a, p_user_b;
  ELSIF v_has_pwa THEN
    EXECUTE $q$
      SELECT EXISTS (
        SELECT 1
        FROM public.project_workforce_assignments pwa_a
        JOIN public.workforce_members wm_a ON wm_a.id = pwa_a.workforce_member_id
        JOIN public.project_workforce_assignments pwa_b ON pwa_b.project_id = pwa_a.project_id
        JOIN public.workforce_members wm_b ON wm_b.id = pwa_b.workforce_member_id
        WHERE wm_a.profile_id = $1
          AND wm_b.profile_id = $2
          AND COALESCE((to_jsonb(pwa_a)->>'is_active')::boolean, true) = true
          AND COALESCE((to_jsonb(pwa_b)->>'is_active')::boolean, true) = true
      )
    $q$
    INTO v_shared
    USING p_user_a, p_user_b;
  END IF;

  RETURN COALESCE(v_shared, false);
END;
$$;

REVOKE ALL ON FUNCTION public.chat_users_share_project(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_users_share_project(uuid, uuid) TO authenticated;

-- 5A. Staff-to-staff authorized employee directory (excludes client_partner & inactive accounts)
--     Senior Management (management, executive_director, admin) sees ALL eligible internal staff org-wide.
--     Other internal staff only see active colleagues sharing at least one assigned project.
CREATE OR REPLACE FUNCTION public.chat_get_authorized_staff_directory()
RETURNS TABLE (
  user_id uuid,
  full_name text,
  avatar_url text,
  job_title text,
  role_slug text,
  role_name text,
  company_slugs text[],
  primary_company text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_is_senior_management boolean := false;
  v_has_internal_role boolean := false;
  v_has_davejoe boolean := false;
  v_has_rehab boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN;
  END IF;

  v_is_senior_management := public.chat_user_is_senior_management(v_uid);

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid
      AND lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
      AND trim(COALESCE(r.slug, '')) <> ''
  ) INTO v_has_internal_role;

  -- Clients must NEVER access the internal staff directory
  IF NOT v_has_internal_role THEN
    RETURN;
  END IF;

  IF NOT v_is_senior_management THEN
    v_has_davejoe := public.chat_user_has_company_access('davejoe_interiors', v_uid);
    v_has_rehab := public.chat_user_has_company_access('rehab_global', v_uid);

    IF NOT v_has_davejoe AND NOT v_has_rehab THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  WITH ranked_roles AS (
    SELECT DISTINCT ON (ur.user_id)
      ur.user_id,
      lower(trim(COALESCE(r.slug, ''))) AS role_slug,
      r.name AS role_name
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
      AND trim(COALESCE(r.slug, '')) <> ''
    ORDER BY
      ur.user_id,
      CASE lower(trim(COALESCE(r.slug, '')))
        WHEN 'management' THEN 1
        WHEN 'executive_director' THEN 2
        WHEN 'admin' THEN 3
        WHEN 'rehab_inventory_cs' THEN 4
        WHEN 'rehab_machine_operator' THEN 5
        ELSE 10
      END
  ),
  staff_with_companies AS (
    SELECT
      p.id AS user_id,
      public.chat_resolve_display_name(p.first_name, p.last_name, p.display_name, p.email) AS full_name,
      p.avatar_url,
      p.job_title,
      rr.role_slug,
      rr.role_name,
      public.chat_get_user_company_slugs(p.id) AS resolved_slugs
    FROM public.profiles p
    JOIN ranked_roles rr ON rr.user_id = p.id
    WHERE p.id <> v_uid
      AND lower(trim(p.status::text)) = 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur_c
        JOIN public.roles r_c ON r_c.id = ur_c.role_id
        WHERE ur_c.user_id = p.id
          AND lower(trim(COALESCE(r_c.slug, ''))) = 'client_partner'
      )
  ),
  filtered_staff AS (
    SELECT
      sc.user_id,
      sc.full_name,
      sc.avatar_url,
      sc.job_title,
      sc.role_slug,
      sc.role_name,
      sc.resolved_slugs AS company_slugs,
      CASE
        WHEN 'rehab_global' = ANY(sc.resolved_slugs)
         AND 'davejoe_interiors' = ANY(sc.resolved_slugs) THEN 'Davejoe & Rehab'
        WHEN 'rehab_global' = ANY(sc.resolved_slugs)
          OR sc.role_slug IN ('rehab_inventory_cs', 'rehab_machine_operator') THEN 'Rehab Global'
        ELSE 'Davejoe Interiors'
      END AS primary_company
    FROM staff_with_companies sc
    WHERE
      v_is_senior_management
      OR (
        (
          (v_has_davejoe AND 'davejoe_interiors' = ANY(sc.resolved_slugs))
          OR (v_has_rehab AND 'rehab_global' = ANY(sc.resolved_slugs))
        )
        AND (
          public.chat_users_share_project(v_uid, sc.user_id)
          OR (
            v_has_rehab
            AND NOT v_has_davejoe
            AND sc.role_slug IN ('rehab_inventory_cs', 'rehab_machine_operator')
          )
        )
      )
  )
  SELECT
    fs.user_id,
    fs.full_name,
    fs.avatar_url,
    fs.job_title,
    fs.role_slug,
    fs.role_name,
    fs.company_slugs,
    fs.primary_company
  FROM filtered_staff fs
  ORDER BY fs.full_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_get_authorized_staff_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_get_authorized_staff_directory() TO authenticated;

-- 5B. Client-to-Project-Team & Three Compulsory Leadership Contacts Directory
CREATE OR REPLACE FUNCTION public.chat_get_client_project_contacts(
  p_project_id uuid DEFAULT NULL
)
RETURNS TABLE (
  project_id uuid,
  project_code text,
  project_name text,
  client_id uuid,
  user_id uuid,
  full_name text,
  avatar_url text,
  role_slug text,
  role_name text,
  project_role text,
  is_compulsory_leadership boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN;
  END IF;

  IF to_regclass('public.client_project_access') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH my_projects AS (
    SELECT DISTINCT
      cpa.project_id,
      pr.project_code,
      pr.name AS project_name,
      cpa.client_id
    FROM public.client_project_access cpa
    LEFT JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
    JOIN public.projects pr ON pr.id = cpa.project_id
    WHERE cpa.is_active = true
      AND COALESCE(cc.is_active, true) = true
      AND (cpa.user_id = v_uid OR cc.user_id = v_uid)
      AND (p_project_id IS NULL OR cpa.project_id = p_project_id)
  ),
  assigned_staff AS (
    -- Direct project_members links
    SELECT
      mp.project_id,
      pm.user_id,
      COALESCE(NULLIF(trim(to_jsonb(pm)->>'role'), ''), 'Project Team') AS project_role
    FROM my_projects mp
    JOIN public.project_members pm ON pm.project_id = mp.project_id
    WHERE pm.user_id IS NOT NULL

    UNION

    -- Workforce assignments linked to registered staff profiles
    SELECT
      mp.project_id,
      wm.profile_id AS user_id,
      COALESCE(
        NULLIF(trim(COALESCE(to_jsonb(pwa)->>'role_on_project', '')), ''),
        NULLIF(trim(COALESCE(to_jsonb(wm)->>'trade', '')), ''),
        'Project Team'
      ) AS project_role
    FROM my_projects mp
    JOIN public.project_workforce_assignments pwa ON pwa.project_id = mp.project_id
    JOIN public.workforce_members wm ON wm.id = pwa.workforce_member_id
    WHERE COALESCE((to_jsonb(pwa)->>'is_active')::boolean, true) = true
      AND wm.profile_id IS NOT NULL
  ),
  compulsory_leadership AS (
    SELECT DISTINCT
      mp.project_id,
      ur.user_id,
      lower(r.slug) AS role_slug,
      r.name AS role_name
    FROM my_projects mp
    CROSS JOIN public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.profiles prof ON prof.id = ur.user_id
    WHERE lower(r.slug) IN ('management', 'executive_director', 'admin')
      AND lower(prof.status::text) = 'active'
  ),
  combined AS (
    SELECT
      mp.project_id,
      mp.project_code,
      mp.project_name,
      mp.client_id,
      ast.user_id,
      MAX(ast.project_role) AS project_role,
      false AS is_compulsory
    FROM my_projects mp
    JOIN assigned_staff ast ON ast.project_id = mp.project_id
    GROUP BY mp.project_id, mp.project_code, mp.project_name, mp.client_id, ast.user_id

    UNION ALL

    SELECT
      mp.project_id,
      mp.project_code,
      mp.project_name,
      mp.client_id,
      cl.user_id,
      cl.role_name AS project_role,
      true AS is_compulsory
    FROM my_projects mp
    JOIN compulsory_leadership cl ON cl.project_id = mp.project_id
  ),
  deduped AS (
    SELECT
      c.project_id,
      c.project_code,
      c.project_name,
      c.client_id,
      c.user_id,
      MAX(c.project_role) AS project_role,
      bool_or(c.is_compulsory) AS is_compulsory_leadership
    FROM combined c
    WHERE c.user_id <> v_uid
    GROUP BY c.project_id, c.project_code, c.project_name, c.client_id, c.user_id
  ),
  staff_roles AS (
    SELECT DISTINCT ON (ur.user_id)
      ur.user_id,
      lower(COALESCE(r.slug, '')) AS role_slug,
      r.name AS role_name
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE lower(COALESCE(r.slug, '')) <> 'client_partner'
    ORDER BY
      ur.user_id,
      CASE lower(COALESCE(r.slug, ''))
        WHEN 'management' THEN 1
        WHEN 'executive_director' THEN 2
        WHEN 'admin' THEN 3
        WHEN 'supervisor' THEN 4
        WHEN 'technical' THEN 5
        WHEN 'procurement' THEN 6
        ELSE 10
      END
  ),
  final_contacts AS (
    SELECT
      d.project_id,
      d.project_code,
      d.project_name,
      d.client_id,
      d.user_id,
      public.chat_resolve_display_name(p.first_name, p.last_name, p.display_name, p.email) AS full_name,
      p.avatar_url,
      sr.role_slug,
      sr.role_name,
      d.project_role,
      (d.is_compulsory_leadership OR sr.role_slug IN ('management', 'executive_director', 'admin')) AS is_compulsory_leadership,
      CASE sr.role_slug
        WHEN 'management' THEN 1
        WHEN 'executive_director' THEN 2
        WHEN 'admin' THEN 3
        WHEN 'supervisor' THEN 4
        WHEN 'technical' THEN 5
        WHEN 'procurement' THEN 6
        ELSE 10
      END AS role_sort_order
    FROM deduped d
    JOIN public.profiles p ON p.id = d.user_id
    JOIN staff_roles sr ON sr.user_id = d.user_id
    WHERE lower(p.status::text) = 'active'
  )
  SELECT
    fc.project_id,
    fc.project_code,
    fc.project_name,
    fc.client_id,
    fc.user_id,
    fc.full_name,
    fc.avatar_url,
    fc.role_slug,
    fc.role_name,
    fc.project_role,
    fc.is_compulsory_leadership
  FROM final_contacts fc
  ORDER BY
    fc.project_name ASC,
    fc.is_compulsory_leadership DESC,
    fc.role_sort_order ASC,
    fc.full_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_get_client_project_contacts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_get_client_project_contacts(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. CONVERSATION INITIATION RPCs (DUPLICATE-SAFE, PARTICIPANT-VERIFIED)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chat_start_direct_conversation(
  p_recipient_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pair_key text;
  v_conv_id uuid;
  v_is_senior_management boolean := false;
  v_has_internal_role boolean := false;
  v_target_is_client boolean := false;
  v_target_active boolean := false;
  v_target_has_internal_role boolean := false;
  v_shared_company text;
  v_company_id uuid;
  v_sender_role text;
  v_target_role text;
  v_caller_davejoe boolean := false;
  v_caller_rehab boolean := false;
  v_target_davejoe boolean := false;
  v_target_rehab boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required with an active account.' USING ERRCODE = '42501';
  END IF;

  IF p_recipient_user_id IS NULL OR p_recipient_user_id = v_uid THEN
    RAISE EXCEPTION 'Select another active colleague to start a direct conversation.' USING ERRCODE = '22023';
  END IF;

  -- Check client_partner isolation (clients must use project-scoped chat)
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid
      AND lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
      AND trim(COALESCE(r.slug, '')) <> ''
  ) INTO v_has_internal_role;

  IF NOT v_has_internal_role THEN
    RAISE EXCEPTION 'Client portal accounts must start conversations from their project team directory.' USING ERRCODE = '42501';
  END IF;

  v_is_senior_management := public.chat_user_is_senior_management(v_uid);

  SELECT lower(trim(p.status::text)) = 'active'
  INTO v_target_active
  FROM public.profiles p
  WHERE p.id = p_recipient_user_id;

  IF COALESCE(v_target_active, false) = false THEN
    RAISE EXCEPTION 'Selected employee account is suspended, inactive, or does not exist.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_recipient_user_id AND lower(r.slug) = 'client_partner'
  ) INTO v_target_is_client;

  IF v_target_is_client THEN
    RAISE EXCEPTION 'Use a project-linked conversation to communicate with client partners.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_recipient_user_id
      AND lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
      AND trim(COALESCE(r.slug, '')) <> ''
  ) INTO v_target_has_internal_role;

  IF NOT v_target_has_internal_role THEN
    RAISE EXCEPTION 'Selected user does not have an eligible internal staff role.' USING ERRCODE = '42501';
  END IF;

  SELECT lower(trim(r.slug)) INTO v_sender_role
  FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = v_uid
    AND lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
  ORDER BY
    CASE lower(trim(COALESCE(r.slug, '')))
      WHEN 'management' THEN 1
      WHEN 'executive_director' THEN 2
      WHEN 'admin' THEN 3
      WHEN 'rehab_inventory_cs' THEN 4
      WHEN 'rehab_machine_operator' THEN 5
      ELSE 10
    END
  LIMIT 1;

  SELECT lower(trim(r.slug)) INTO v_target_role
  FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = p_recipient_user_id
    AND lower(trim(COALESCE(r.slug, ''))) <> 'client_partner'
  ORDER BY
    CASE lower(trim(COALESCE(r.slug, '')))
      WHEN 'management' THEN 1
      WHEN 'executive_director' THEN 2
      WHEN 'admin' THEN 3
      WHEN 'rehab_inventory_cs' THEN 4
      WHEN 'rehab_machine_operator' THEN 5
      ELSE 10
    END
  LIMIT 1;

  v_caller_davejoe := public.chat_user_has_company_access('davejoe_interiors', v_uid);
  v_caller_rehab   := public.chat_user_has_company_access('rehab_global', v_uid);
  v_target_davejoe := public.chat_user_has_company_access('davejoe_interiors', p_recipient_user_id);
  v_target_rehab   := public.chat_user_has_company_access('rehab_global', p_recipient_user_id);

  IF v_is_senior_management THEN
    IF v_caller_davejoe AND v_target_davejoe AND NOT v_target_rehab THEN
      v_shared_company := 'davejoe_interiors';
    ELSIF v_caller_rehab AND v_target_rehab AND NOT v_target_davejoe THEN
      v_shared_company := 'rehab_global';
    ELSIF v_target_rehab AND NOT v_target_davejoe THEN
      v_shared_company := CASE WHEN v_caller_rehab THEN 'rehab_global' ELSE 'cross_company' END;
    ELSIF v_target_davejoe THEN
      v_shared_company := 'davejoe_interiors';
    ELSE
      v_shared_company := 'cross_company';
    END IF;
  ELSE
    -- Verify shared authorized company scope + shared project assignment
    IF v_caller_davejoe AND v_target_davejoe THEN
      v_shared_company := 'davejoe_interiors';
    ELSIF v_caller_rehab AND v_target_rehab THEN
      v_shared_company := 'rehab_global';
    ELSE
      RAISE EXCEPTION 'Cross-company direct messaging is not authorized for this recipient.' USING ERRCODE = '42501';
    END IF;

    IF NOT (
      public.chat_users_share_project(v_uid, p_recipient_user_id)
      OR (
        v_caller_rehab
        AND NOT v_caller_davejoe
        AND v_target_role IN ('rehab_inventory_cs', 'rehab_machine_operator')
      )
    ) THEN
      RAISE EXCEPTION 'Direct messaging requires a shared project assignment with this colleague.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF to_regclass('public.companies') IS NOT NULL AND v_shared_company <> 'cross_company' THEN
    EXECUTE $q$
      SELECT id FROM public.companies
      WHERE lower(slug) = ANY($1)
      ORDER BY CASE
        WHEN lower(slug) IN ('davejoe-interiors', 'rehab-global-resources') THEN 1
        ELSE 2
      END
      LIMIT 1
    $q$
    INTO v_company_id
    USING CASE
      WHEN v_shared_company = 'rehab_global' THEN ARRAY['rehab-global-resources', 'rehab_global', 'rehab-global']
      WHEN v_shared_company = 'davejoe_interiors' THEN ARRAY['davejoe-interiors', 'davejoe_interiors', 'davejoe']
      ELSE ARRAY[v_shared_company]
    END;
  END IF;

  v_pair_key := least(v_uid::text, p_recipient_user_id::text) || ':' || greatest(v_uid::text, p_recipient_user_id::text);

  SELECT id INTO v_conv_id
  FROM public.chat_conversations
  WHERE conversation_type = 'direct' AND direct_pair_key = v_pair_key
  LIMIT 1;

  IF v_conv_id IS NOT NULL THEN
    -- Ensure both participant entries remain active
    UPDATE public.chat_participants
    SET is_active = true
    WHERE conversation_id = v_conv_id AND user_id IN (v_uid, p_recipient_user_id);
    RETURN v_conv_id;
  END IF;

  INSERT INTO public.chat_conversations (
    conversation_type,
    company_id,
    company_slug,
    direct_pair_key,
    created_by
  )
  VALUES (
    'direct',
    v_company_id,
    v_shared_company,
    v_pair_key,
    v_uid
  )
  ON CONFLICT (direct_pair_key) WHERE conversation_type = 'direct' AND direct_pair_key IS NOT NULL
  DO UPDATE SET updated_at = now()
  RETURNING id INTO v_conv_id;

  INSERT INTO public.chat_participants (conversation_id, user_id, participant_type, role_slug)
  VALUES
    (
      v_conv_id,
      v_uid,
      CASE WHEN v_sender_role IN ('management', 'executive_director') THEN 'leadership' ELSE 'staff' END,
      v_sender_role
    ),
    (
      v_conv_id,
      p_recipient_user_id,
      CASE WHEN v_target_role IN ('management', 'executive_director') THEN 'leadership' ELSE 'staff' END,
      v_target_role
    )
  ON CONFLICT (conversation_id, user_id) DO UPDATE SET is_active = true;

  RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_start_direct_conversation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_start_direct_conversation(uuid) TO authenticated;

-- 6B. Start or reuse a Project-scoped Client <-> Project Team / Compulsory Leadership conversation
CREATE OR REPLACE FUNCTION public.chat_start_project_conversation(
  p_project_id uuid,
  p_target_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller_is_client boolean := false;
  v_target_is_client boolean := false;
  v_client_user_id uuid;
  v_staff_user_id uuid;
  v_client_id uuid;
  v_company_id uuid;
  v_pair_key text;
  v_conv_id uuid;
  v_staff_role text;
  v_target_active boolean;
  v_staff_authorized boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required with an active account.' USING ERRCODE = '42501';
  END IF;

  IF p_project_id IS NULL OR p_target_user_id IS NULL OR p_target_user_id = v_uid THEN
    RAISE EXCEPTION 'Select a valid project and contact.' USING ERRCODE = '22023';
  END IF;

  SELECT lower(p.status::text) = 'active'
  INTO v_target_active
  FROM public.profiles p
  WHERE p.id = p_target_user_id;

  IF COALESCE(v_target_active, false) = false THEN
    RAISE EXCEPTION 'Selected contact account is not active.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_uid AND lower(r.slug) = 'client_partner'
  ) INTO v_caller_is_client;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_target_user_id AND lower(r.slug) = 'client_partner'
  ) INTO v_target_is_client;

  IF v_caller_is_client AND v_target_is_client THEN
    RAISE EXCEPTION 'Client-to-client messaging is not permitted.' USING ERRCODE = '42501';
  END IF;
  IF NOT v_caller_is_client AND NOT v_target_is_client THEN
    RAISE EXCEPTION 'Use direct messaging for staff-to-staff conversations.' USING ERRCODE = '42501';
  END IF;

  v_client_user_id := CASE WHEN v_caller_is_client THEN v_uid ELSE p_target_user_id END;
  v_staff_user_id  := CASE WHEN v_caller_is_client THEN p_target_user_id ELSE v_uid END;

  -- Validate client ownership of p_project_id
  SELECT cpa.client_id
  INTO v_client_id
  FROM public.client_project_access cpa
  LEFT JOIN public.client_contacts cc ON cc.id = cpa.client_contact_id
  WHERE cpa.project_id = p_project_id
    AND cpa.is_active = true
    AND COALESCE(cc.is_active, true) = true
    AND (cpa.user_id = v_client_user_id OR cc.user_id = v_client_user_id)
  LIMIT 1;

  IF v_client_id IS NULL THEN
    RAISE EXCEPTION 'Project ownership verification failed for this client contact.' USING ERRCODE = '42501';
  END IF;

  -- Validate staff is EITHER assigned to this project OR holds one of the 3 compulsory leadership roles
  SELECT lower(r.slug) INTO v_staff_role
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = v_staff_user_id
    AND lower(r.slug) <> 'client_partner'
  ORDER BY
    CASE lower(r.slug)
      WHEN 'management' THEN 1
      WHEN 'executive_director' THEN 2
      WHEN 'admin' THEN 3
      ELSE 10
    END
  LIMIT 1;

  IF v_staff_role IN ('management', 'executive_director', 'admin') THEN
    v_staff_authorized := true;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = p_project_id AND pm.user_id = v_staff_user_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.project_workforce_assignments pwa
      JOIN public.workforce_members wm ON wm.id = pwa.workforce_member_id
      WHERE pwa.project_id = p_project_id
        AND COALESCE((to_jsonb(pwa)->>'is_active')::boolean, true) = true
        AND wm.profile_id = v_staff_user_id
    ) INTO v_staff_authorized;
  END IF;

  IF NOT v_staff_authorized THEN
    RAISE EXCEPTION 'Only assigned project personnel or Management, Executive Director, and Admin contacts can participate in this project chat.' USING ERRCODE = '42501';
  END IF;

  IF to_regclass('public.companies') IS NOT NULL THEN
    EXECUTE $q$
      SELECT id FROM public.companies
      WHERE lower(slug) IN ('davejoe-interiors', 'davejoe_interiors', 'davejoe')
      ORDER BY CASE WHEN lower(slug) = 'davejoe-interiors' THEN 1 ELSE 2 END
      LIMIT 1
    $q$
    INTO v_company_id;
  END IF;

  v_pair_key := p_project_id::text || ':' || least(v_client_user_id::text, v_staff_user_id::text) || ':' || greatest(v_client_user_id::text, v_staff_user_id::text);

  SELECT id INTO v_conv_id
  FROM public.chat_conversations
  WHERE conversation_type = 'project' AND project_pair_key = v_pair_key
  LIMIT 1;

  IF v_conv_id IS NOT NULL THEN
    UPDATE public.chat_participants
    SET is_active = true
    WHERE conversation_id = v_conv_id AND user_id IN (v_client_user_id, v_staff_user_id);
    RETURN v_conv_id;
  END IF;

  INSERT INTO public.chat_conversations (
    conversation_type,
    company_id,
    company_slug,
    project_id,
    client_id,
    project_pair_key,
    created_by
  )
  VALUES (
    'project',
    v_company_id,
    'davejoe_interiors',
    p_project_id,
    v_client_id,
    v_pair_key,
    v_uid
  )
  ON CONFLICT (project_pair_key) WHERE conversation_type = 'project' AND project_pair_key IS NOT NULL
  DO UPDATE SET updated_at = now()
  RETURNING id INTO v_conv_id;

  INSERT INTO public.chat_participants (conversation_id, user_id, participant_type, role_slug)
  VALUES
    (v_conv_id, v_client_user_id, 'client', 'client_partner'),
    (
      v_conv_id,
      v_staff_user_id,
      CASE WHEN v_staff_role IN ('management', 'executive_director') THEN 'leadership' ELSE 'staff' END,
      v_staff_role
    )
  ON CONFLICT (conversation_id, user_id) DO UPDATE SET is_active = true;

  RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_start_project_conversation(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_start_project_conversation(uuid, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. MESSAGING, RECEIPTS & CONVERSATION LIST RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.chat_get_my_conversations()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(row_obj ORDER BY sort_ts DESC),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT
      COALESCE(c.last_message_at, c.created_at) AS sort_ts,
      jsonb_build_object(
        'id', c.id,
        'conversation_type', c.conversation_type,
        'company_slug', c.company_slug,
        'project_id', c.project_id,
        'project_name', pr.name,
        'project_code', pr.project_code,
        'client_id', c.client_id,
        'client_name', COALESCE(cl.company_name, cl.name),
        'subject', c.subject,
        'status', c.status,
        'created_at', c.created_at,
        'last_message_at', c.last_message_at,
        'last_message_preview', c.last_message_preview,
        'last_message_sender_id', c.last_message_sender_id,
        'unread_count', (
          SELECT COUNT(*)::int
          FROM public.chat_messages m
          WHERE m.conversation_id = c.id
            AND m.sender_id <> v_uid
            AND (my_cp.last_read_at IS NULL OR m.created_at > my_cp.last_read_at)
        ),
        'my_last_read_at', my_cp.last_read_at,
        'participants', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'user_id', cp.user_id,
                'participant_type', cp.participant_type,
                'role_slug', COALESCE(cp.role_slug, r.slug),
                'role_name', r.name,
                'full_name', public.chat_resolve_display_name(prof.first_name, prof.last_name, prof.display_name, prof.email),
                'avatar_url', prof.avatar_url,
                'last_read_at', cp.last_read_at,
                'last_delivered_at', cp.last_delivered_at,
                'is_active', (lower(prof.status::text) = 'active' AND cp.is_active)
              )
            ),
            '[]'::jsonb
          )
          FROM public.chat_participants cp
          JOIN public.profiles prof ON prof.id = cp.user_id
          LEFT JOIN LATERAL (
            SELECT rl.slug, rl.name
            FROM public.user_roles ur
            JOIN public.roles rl ON rl.id = ur.role_id
            WHERE ur.user_id = cp.user_id
            LIMIT 1
          ) r ON true
          WHERE cp.conversation_id = c.id
        )
      ) AS row_obj
    FROM public.chat_conversations c
    JOIN public.chat_participants my_cp
      ON my_cp.conversation_id = c.id
      AND my_cp.user_id = v_uid
      AND my_cp.is_active = true
    LEFT JOIN public.projects pr ON pr.id = c.project_id
    LEFT JOIN public.clients cl ON cl.id = c.client_id
    WHERE c.status = 'active'
  ) sub;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_get_my_conversations() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_get_my_conversations() TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_send_message(
  p_conversation_id uuid,
  p_message_text text,
  p_reply_to_message_id uuid DEFAULT NULL
)
RETURNS public.chat_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text;
  v_recent_count integer;
  v_conv public.chat_conversations%ROWTYPE;
  v_msg public.chat_messages%ROWTYPE;
  v_sender_name text;
  v_sender_role text;
  v_recipient record;
  v_preview text;
  v_action_route text;
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_active(v_uid) THEN
    RAISE EXCEPTION 'Authentication required with an active account.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_is_chat_participant(p_conversation_id, v_uid) THEN
    RAISE EXCEPTION 'You are not an authorized participant of this conversation.' USING ERRCODE = '42501';
  END IF;

  v_clean := regexp_replace(COALESCE(p_message_text, ''), '\r\n', E'\n', 'g');
  IF char_length(trim(v_clean)) = 0 THEN
    RAISE EXCEPTION 'Message text cannot be empty.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_clean) > 4000 THEN
    RAISE EXCEPTION 'Message exceeds maximum length of 4,000 characters.' USING ERRCODE = '22023';
  END IF;

  -- Simple abuse / burst protection: max 30 messages in 30 seconds
  SELECT COUNT(*) INTO v_recent_count
  FROM public.chat_messages
  WHERE sender_id = v_uid
    AND created_at >= (now() - interval '30 seconds');

  IF v_recent_count >= 30 THEN
    RAISE EXCEPTION 'Sending too quickly. Please pause briefly before sending another message.' USING ERRCODE = '42901';
  END IF;

  SELECT * INTO v_conv
  FROM public.chat_conversations
  WHERE id = p_conversation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT public.chat_resolve_display_name(p.first_name, p.last_name, p.display_name, p.email)
  INTO v_sender_name
  FROM public.profiles p WHERE p.id = v_uid;

  SELECT r.name INTO v_sender_role
  FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = v_uid
  ORDER BY
    CASE lower(trim(COALESCE(r.slug, '')))
      WHEN 'management' THEN 1
      WHEN 'executive_director' THEN 2
      WHEN 'admin' THEN 3
      ELSE 10
    END
  LIMIT 1;

  INSERT INTO public.chat_messages (
    conversation_id,
    sender_id,
    message_type,
    message_text,
    reply_to_message_id,
    metadata
  )
  VALUES (
    p_conversation_id,
    v_uid,
    'text',
    v_clean,
    p_reply_to_message_id,
    jsonb_build_object(
      'sender_name', COALESCE(v_sender_name, 'Team Member'),
      'sender_role', COALESCE(v_sender_role, '')
    )
  )
  RETURNING * INTO v_msg;

  v_preview := left(regexp_replace(trim(v_clean), '\s+', ' ', 'g'), 140);

  UPDATE public.chat_conversations
  SET last_message_at = v_msg.created_at,
      last_message_preview = v_preview,
      last_message_sender_id = v_uid,
      updated_at = now()
  WHERE id = p_conversation_id;

  -- Sender implicitly delivered & read their own message
  UPDATE public.chat_participants
  SET last_delivered_at = GREATEST(COALESCE(last_delivered_at, v_msg.created_at), v_msg.created_at),
      last_read_at = GREATEST(COALESCE(last_read_at, v_msg.created_at), v_msg.created_at)
  WHERE conversation_id = p_conversation_id
    AND user_id = v_uid;

  -- Create per-recipient delivery receipt placeholders and notify authorized recipients
  FOR v_recipient IN
    SELECT cp.user_id, cp.participant_type, cp.role_slug
    FROM public.chat_participants cp
    JOIN public.profiles prof ON prof.id = cp.user_id
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id <> v_uid
      AND cp.is_active = true
      AND lower(trim(prof.status::text)) = 'active'
  LOOP
    INSERT INTO public.chat_message_receipts (message_id, conversation_id, user_id)
    VALUES (v_msg.id, p_conversation_id, v_recipient.user_id)
    ON CONFLICT (message_id, user_id) DO NOTHING;

    v_action_route := CASE
      WHEN v_recipient.role_slug = 'client_partner'
        THEN '/client-portal/dashboard?chatConversationId=' || p_conversation_id::text
      ELSE '/chat?conversationId=' || p_conversation_id::text
    END;

    IF to_regclass('public.notifications') IS NOT NULL THEN
      PERFORM public.internal_create_notification(
        v_recipient.user_id,
        v_uid,
        format('New message from %s', COALESCE(v_sender_name, 'Colleague')),
        v_preview,
        'communication',
        'chat',
        'normal',
        'chat_conversations',
        p_conversation_id,
        v_conv.project_id,
        v_action_route,
        format('chat_msg:%s:%s', v_msg.id, v_recipient.user_id),
        jsonb_build_object(
          'conversation_id', p_conversation_id,
          'message_id', v_msg.id,
          'sender_name', COALESCE(v_sender_name, 'Team Member'),
          'sender_role', COALESCE(v_sender_role, ''),
          'conversation_type', v_conv.conversation_type
        )
      );
    END IF;
  END LOOP;

  RETURN v_msg;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_send_message(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_send_message(uuid, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_mark_conversation_delivered(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_chat_participant(p_conversation_id, v_uid) THEN
    RETURN;
  END IF;

  UPDATE public.chat_participants
  SET last_delivered_at = GREATEST(COALESCE(last_delivered_at, v_now), v_now)
  WHERE conversation_id = p_conversation_id AND user_id = v_uid;

  UPDATE public.chat_message_receipts
  SET delivered_at = COALESCE(delivered_at, v_now)
  WHERE conversation_id = p_conversation_id
    AND user_id = v_uid
    AND delivered_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_mark_conversation_delivered(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_mark_conversation_delivered(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.chat_mark_conversation_read(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL OR NOT public.auth_is_chat_participant(p_conversation_id, v_uid) THEN
    RETURN;
  END IF;

  UPDATE public.chat_participants
  SET last_delivered_at = GREATEST(COALESCE(last_delivered_at, v_now), v_now),
      last_read_at = GREATEST(COALESCE(last_read_at, v_now), v_now)
  WHERE conversation_id = p_conversation_id AND user_id = v_uid;

  UPDATE public.chat_message_receipts
  SET delivered_at = COALESCE(delivered_at, v_now),
      read_at = COALESCE(read_at, v_now)
  WHERE conversation_id = p_conversation_id
    AND user_id = v_uid
    AND read_at IS NULL;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    UPDATE public.notifications
    SET is_read = true,
        read_at = COALESCE(read_at, v_now)
    WHERE recipient_user_id = v_uid
      AND source_module = 'chat'
      AND related_record_id = p_conversation_id
      AND is_read = false;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.chat_mark_conversation_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_mark_conversation_read(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. MANAGEMENT & EXECUTIVE DIRECTOR READ-ONLY COMMUNICATION CENTRE RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_communication_centre_conversations(
  p_search text DEFAULT NULL,
  p_company_slug text DEFAULT NULL,
  p_comm_type text DEFAULT NULL,
  p_read_status text DEFAULT NULL,
  p_role_slug text DEFAULT NULL,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_limit integer DEFAULT 60,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_search text := lower(NULLIF(trim(COALESCE(p_search, '')), ''));
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 60), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_rows jsonb;
BEGIN
  IF NOT public.auth_can_view_chat_archive(v_uid) THEN
    RAISE EXCEPTION 'Access denied: only Management / CEO and Executive Director may inspect the organization-wide Communication Centre.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY sort_ts DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      COALESCE(c.last_message_at, c.created_at) AS sort_ts,
      jsonb_build_object(
        'id', c.id,
        'conversation_type', c.conversation_type,
        'company_slug', c.company_slug,
        'project_id', c.project_id,
        'project_name', pr.name,
        'project_code', pr.project_code,
        'client_id', c.client_id,
        'client_name', COALESCE(cl.company_name, cl.name),
        'created_at', c.created_at,
        'last_message_at', c.last_message_at,
        'last_message_preview', c.last_message_preview,
        'total_messages', (SELECT COUNT(*)::int FROM public.chat_messages m WHERE m.conversation_id = c.id),
        'unread_participants_count', (
          SELECT COUNT(*)::int
          FROM public.chat_participants cp
          WHERE cp.conversation_id = c.id
            AND EXISTS (
              SELECT 1 FROM public.chat_messages m
              WHERE m.conversation_id = c.id
                AND m.sender_id <> cp.user_id
                AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)
            )
        ),
        'has_client_participant', EXISTS (
          SELECT 1 FROM public.chat_participants cp WHERE cp.conversation_id = c.id AND cp.participant_type = 'client'
        ),
        'has_leadership_participant', EXISTS (
          SELECT 1 FROM public.chat_participants cp WHERE cp.conversation_id = c.id AND cp.role_slug IN ('management', 'executive_director', 'admin')
        ),
        'participants', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'user_id', cp.user_id,
                'participant_type', cp.participant_type,
                'role_slug', COALESCE(cp.role_slug, r.slug),
                'role_name', r.name,
                'full_name', public.chat_resolve_display_name(prof.first_name, prof.last_name, prof.display_name, prof.email),
                'last_read_at', cp.last_read_at,
                'last_delivered_at', cp.last_delivered_at
              )
            ),
            '[]'::jsonb
          )
          FROM public.chat_participants cp
          JOIN public.profiles prof ON prof.id = cp.user_id
          LEFT JOIN LATERAL (
            SELECT rl.slug, rl.name FROM public.user_roles ur
            JOIN public.roles rl ON rl.id = ur.role_id
            WHERE ur.user_id = cp.user_id LIMIT 1
          ) r ON true
          WHERE cp.conversation_id = c.id
        )
      ) AS item
    FROM public.chat_conversations c
    LEFT JOIN public.projects pr ON pr.id = c.project_id
    LEFT JOIN public.clients cl ON cl.id = c.client_id
    WHERE (p_company_slug IS NULL OR p_company_slug = 'all' OR c.company_slug = p_company_slug)
      AND (p_date_from IS NULL OR COALESCE(c.last_message_at, c.created_at)::date >= p_date_from)
      AND (p_date_to IS NULL OR COALESCE(c.last_message_at, c.created_at)::date <= p_date_to)
      AND (
        p_comm_type IS NULL
        OR p_comm_type = 'all'
        OR (p_comm_type = 'staff_direct' AND c.conversation_type = 'direct' AND c.company_slug <> 'rehab_global')
        OR (p_comm_type = 'rehab' AND c.company_slug = 'rehab_global')
        OR (p_comm_type = 'client_project' AND c.conversation_type = 'project')
        OR (
          p_comm_type = 'client_leadership'
          AND c.conversation_type = 'project'
          AND EXISTS (
            SELECT 1 FROM public.chat_participants cp
            WHERE cp.conversation_id = c.id AND cp.role_slug IN ('management', 'executive_director', 'admin')
          )
        )
      )
      AND (
        p_role_slug IS NULL
        OR p_role_slug = 'all'
        OR EXISTS (
          SELECT 1 FROM public.chat_participants cp
          WHERE cp.conversation_id = c.id AND lower(COALESCE(cp.role_slug, '')) = lower(p_role_slug)
        )
      )
      AND (
        p_read_status IS NULL
        OR p_read_status = 'all'
        OR (
          p_read_status = 'unread'
          AND EXISTS (
            SELECT 1
            FROM public.chat_participants cp
            JOIN public.chat_messages m ON m.conversation_id = c.id
            WHERE cp.conversation_id = c.id
              AND m.sender_id <> cp.user_id
              AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)
          )
        )
        OR (
          p_read_status = 'read'
          AND NOT EXISTS (
            SELECT 1
            FROM public.chat_participants cp
            JOIN public.chat_messages m ON m.conversation_id = c.id
            WHERE cp.conversation_id = c.id
              AND m.sender_id <> cp.user_id
              AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)
          )
        )
      )
      AND (
        v_search IS NULL
        OR lower(COALESCE(pr.name, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(pr.project_code, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(cl.name, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(cl.company_name, '')) LIKE '%' || v_search || '%'
        OR lower(COALESCE(c.last_message_preview, '')) LIKE '%' || v_search || '%'
        OR EXISTS (
          SELECT 1
          FROM public.chat_participants cp
          JOIN public.profiles prof ON prof.id = cp.user_id
          LEFT JOIN public.user_roles ur ON ur.user_id = cp.user_id
          LEFT JOIN public.roles r ON r.id = ur.role_id
          WHERE cp.conversation_id = c.id
            AND (
              lower(public.chat_resolve_display_name(prof.first_name, prof.last_name, prof.display_name, prof.email)) LIKE '%' || v_search || '%'
              OR lower(COALESCE(r.name, '')) LIKE '%' || v_search || '%'
              OR lower(COALESCE(cp.role_slug, '')) LIKE '%' || v_search || '%'
            )
        )
        OR EXISTS (
          SELECT 1 FROM public.chat_messages m
          WHERE m.conversation_id = c.id
            AND lower(m.message_text) LIKE '%' || v_search || '%'
        )
      )
    ORDER BY sort_ts DESC
    LIMIT v_limit OFFSET v_offset
  ) sub;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_communication_centre_conversations(text, text, text, text, text, date, date, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_communication_centre_conversations(text, text, text, text, text, date, date, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_communication_centre_messages(
  p_conversation_id uuid,
  p_limit integer DEFAULT 80,
  p_before_created_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 80), 1), 200);
  v_messages jsonb;
BEGIN
  IF NOT public.auth_can_view_chat_archive(v_uid) THEN
    RAISE EXCEPTION 'Access denied: only Management / CEO and Executive Director may inspect archived conversation transcripts.'
      USING ERRCODE = '42501';
  END IF;

  -- Record read-only oversight inspection in audit log
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    PERFORM public.log_audit_event(
      'chat.archive_conversation_viewed',
      'communication_centre',
      'chat_conversations',
      p_conversation_id::text,
      NULL,
      jsonb_build_object('inspected_by', v_uid, 'before_cursor', p_before_created_at)
    );
  END IF;

  SELECT COALESCE(jsonb_agg(msg_obj ORDER BY created_at ASC), '[]'::jsonb)
  INTO v_messages
  FROM (
    SELECT
      m.created_at,
      jsonb_build_object(
        'id', m.id,
        'conversation_id', m.conversation_id,
        'sender_id', m.sender_id,
        'sender_name', public.chat_resolve_display_name(prof.first_name, prof.last_name, prof.display_name, prof.email),
        'message_type', m.message_type,
        'message_text', m.message_text,
        'created_at', m.created_at,
        'receipts', (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'user_id', rcp.user_id,
                'recipient_name', public.chat_resolve_display_name(rp.first_name, rp.last_name, rp.display_name, rp.email),
                'delivered_at', rcp.delivered_at,
                'read_at', rcp.read_at
              )
            ),
            '[]'::jsonb
          )
          FROM public.chat_message_receipts rcp
          JOIN public.profiles rp ON rp.id = rcp.user_id
          WHERE rcp.message_id = m.id
        )
      ) AS msg_obj
    FROM public.chat_messages m
    JOIN public.profiles prof ON prof.id = m.sender_id
    WHERE m.conversation_id = p_conversation_id
      AND (p_before_created_at IS NULL OR m.created_at < p_before_created_at)
    ORDER BY m.created_at DESC
    LIMIT v_limit
  ) sub;

  RETURN v_messages;
END;
$$;

REVOKE ALL ON FUNCTION public.get_communication_centre_messages(uuid, integer, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_communication_centre_messages(uuid, integer, timestamptz) TO authenticated;

-- ------------------------------------------------------------------------------
-- 9. SUPABASE REALTIME PUBLICATION REGISTRATION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'chat_conversations',
    'chat_participants',
    'chat_messages',
    'chat_message_receipts'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF to_regclass(format('public.%s', v_table)) IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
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

NOTIFY pgrst, 'reload schema';

COMMIT;
