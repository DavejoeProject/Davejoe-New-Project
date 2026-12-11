-- ==============================================================================
-- DAVEJOE MANAGEMENT TOOL & REHAB GLOBAL RESOURCES LTD
-- MIGRATION: 20261210000005_fix_live_chat_visibility_and_rbac.sql
--
-- Purpose:
--   1. Explicitly separate Live Chat visibility & direct messaging tiers:
--      - Senior Management (`management`, `executive_director`, `admin`):
--        Organization-wide visibility of ALL active internal staff across
--        both Davejoe Interiors and Rehab Global regardless of project
--        assignment, and ability to start/open/reply to direct chats without
--        requiring shared project assignments.
--      - Other Internal Staff:
--        Strictly project-scoped direct recipient directory & initiation
--        (limited to active colleagues assigned to the same project(s) via
--        project_members / active project_workforce_assignments, or Rehab
--        factory peers for Rehab-exclusive roles), while still able to open
--        and reply to any existing conversation they participate in (e.g.,
--        when messaged by Management / ED / Admin).
--      - External Clients (`client_partner`):
--        Strictly limited to projects granted via active client_project_access.
--   2. Preserve strict participant-only RLS on all chat tables and preserve
--      Communication Centre oversight strictly for `management` &
--      `executive_director` (never `admin`).
--   3. Enrich `chat_messages.metadata` and chat notification `action_route`
--      with reliable conversation references for instant notification deep-link.
-- ==============================================================================

BEGIN;

-- 1. Senior management helper for Live Chat (management, executive_director, admin)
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

-- 2. Shared project membership helper for project-scoped internal staff chat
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

-- 3. Staff directory RPC:
--    - Senior Management (management, executive_director, admin): sees ALL eligible active internal staff across organization
--    - Other Internal Staff: project-scoped to colleagues sharing at least one assigned project (or Rehab factory peers for Rehab-only staff)
--    - Client Partners: empty result (must use chat_get_client_project_contacts)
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

  -- External clients & roleless users must NEVER access internal staff directory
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

-- 4. Direct conversation initiation RPC:
--    - Senior Management (management, executive_director, admin): can initiate direct chat with ANY active internal staff member
--    - Other Internal Staff: requires shared project assignment (or Rehab factory scope for Rehab-only staff)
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
    WHERE ur.user_id = p_recipient_user_id
      AND lower(trim(COALESCE(r.slug, ''))) = 'client_partner'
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
    -- Senior management can reach ANY eligible internal staff across Davejoe & Rehab without project assignment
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
    -- Non-senior internal staff retain strict company + shared-project scoping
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

-- 5. Update chat_send_message to embed sender_name in message metadata and
--    deep-link conversationId in notification action_route.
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

  UPDATE public.chat_participants
  SET last_delivered_at = GREATEST(COALESCE(last_delivered_at, v_msg.created_at), v_msg.created_at),
      last_read_at = GREATEST(COALESCE(last_read_at, v_msg.created_at), v_msg.created_at)
  WHERE conversation_id = p_conversation_id
    AND user_id = v_uid;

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

NOTIFY pgrst, 'reload schema';

COMMIT;
