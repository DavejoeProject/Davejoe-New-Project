-- Validate project ownership when creating client portal invitations.
-- A UI filter alone is not an authorization boundary; this RPC is the authoritative write path.

create or replace function public.create_client_invitation(
  p_client_id uuid,
  p_email text,
  p_full_name text,
  p_phone text default null,
  p_designation text default null,
  p_party_role text default 'owner',
  p_project_ids uuid[] default '{}'::uuid[],
  p_authorities jsonb default '{}'::jsonb,
  p_expires_in_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_name text := trim(coalesce(p_full_name, ''));
  v_contact_id uuid;
  v_raw_token text;
  v_token_hash text;
  v_invite_id uuid;
  v_expires_at timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_expires_in_days, 7), 30)));
  v_client_company_id uuid;
  v_portal_enabled boolean;
  v_project_count integer;
  v_distinct_project_count integer;
begin
  if v_caller is null or not public.auth_is_portal_manager(v_caller) then
    raise exception 'Unauthorized: Only Management, Executive Director, or Admin can issue client portal invitations.';
  end if;

  if p_client_id is null or v_clean_email = '' or v_clean_name = '' then
    raise exception 'Client account, contact full name, and email address are required.';
  end if;

  if coalesce(cardinality(p_project_ids), 0) = 0 then
    raise exception 'Select at least one project to grant project-scoped access.';
  end if;

  select c.company_id, coalesce(c.portal_enabled, true)
    into v_client_company_id, v_portal_enabled
  from public.clients c
  where c.id = p_client_id;

  if not found then
    raise exception 'The selected client account does not exist.';
  end if;

  if not v_portal_enabled then
    raise exception 'Client portal access is disabled for this account.';
  end if;

  select count(*), count(distinct selected.project_id)
    into v_project_count, v_distinct_project_count
  from unnest(p_project_ids) as selected(project_id);

  if v_project_count <> v_distinct_project_count then
    raise exception 'The project selection contains duplicates. Select each project once.';
  end if;

  if exists (
    select 1
    from unnest(p_project_ids) as selected(project_id)
    left join public.projects p on p.id = selected.project_id
    where p.id is null
       or p.client_id is distinct from p_client_id
       or (
         v_client_company_id is not null
         and p.company_id is not null
         and p.company_id is distinct from v_client_company_id
       )
  ) then
    raise exception 'Every invited project must belong to the selected client account and company.';
  end if;

  -- Upsert client_contacts record only after every project passes ownership validation.
  insert into public.client_contacts (
    client_id, full_name, email, phone, designation, party_role, is_active, created_by
  )
  values (
    p_client_id,
    v_clean_name,
    v_clean_email,
    nullif(trim(coalesce(p_phone, '')), ''),
    nullif(trim(coalesce(p_designation, '')), ''),
    coalesce(nullif(trim(p_party_role), ''), 'owner'),
    true,
    v_caller
  )
  on conflict (client_id, email) do update set
    full_name = excluded.full_name,
    phone = coalesce(excluded.phone, public.client_contacts.phone),
    designation = coalesce(excluded.designation, public.client_contacts.designation),
    party_role = excluded.party_role,
    is_active = true,
    updated_at = now()
  returning id into v_contact_id;

  update public.client_invitations
  set status = 'revoked',
      revoked_by = v_caller,
      revoked_at = now(),
      revoke_reason = 'Superseded by new invitation'
  where client_contact_id = v_contact_id and status = 'pending';

  v_raw_token := encode(gen_random_bytes(32), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');

  insert into public.client_invitations (
    client_id, client_contact_id, project_ids, email, full_name, party_role,
    authorities, token_hash, status, expires_at, invited_by
  )
  values (
    p_client_id, v_contact_id, p_project_ids, v_clean_email, v_clean_name,
    coalesce(nullif(trim(p_party_role), ''), 'owner'),
    coalesce(p_authorities, '{}'::jsonb), v_token_hash, 'pending', v_expires_at, v_caller
  )
  returning id into v_invite_id;

  perform public.log_audit_event(
    'client_portal.invitation_created',
    'client_portal',
    'client_invitations',
    v_invite_id::text,
    null,
    jsonb_build_object(
      'client_id', p_client_id,
      'email', v_clean_email,
      'party_role', p_party_role,
      'project_count', array_length(p_project_ids, 1),
      'expires_at', v_expires_at
    )
  );

  return jsonb_build_object(
    'invitation_id', v_invite_id,
    'client_contact_id', v_contact_id,
    'token', v_raw_token,
    'expires_at', v_expires_at
  );
end;
$$;
