-- Davejoe Client Project Publishing Center
-- Additive migration. Does not rewrite existing project/client relationships or approval records.
-- Apply only after the matching UI integration is merged.

begin;

create table if not exists public.client_project_publications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  work_package_id uuid null,
  source_was_client_visible boolean not null default false,
  source_type text not null check (source_type in (
    'project_overview', 'project_task', 'work_package', 'progress_update', 'specification', 'prework_inspection',
    'area_completion', 'quotation', 'variation', 'rfi', 'site_instruction', 'weekly_summary'
  )),
  source_record_id uuid not null,
  portal_section text not null check (portal_section in (
    'overview', 'work_packages', 'brief', 'schedule', 'verified_evidence',
    'quotations', 'prework', 'progress', 'completions', 'variations',
    'coordination', 'files', 'messages'
  )),
  source_reference text null,
  client_facing_title text not null check (length(btrim(client_facing_title)) between 3 and 180),
  summary text not null default '' check (length(summary) <= 2000),
  details text not null default '' check (length(details) <= 20000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  audience_scope text not null default 'all_authorized_clients'
    check (audience_scope in ('all_authorized_clients', 'selected_contacts')),
  target_contact_ids uuid[] not null default '{}',
  requires_action boolean not null default false,
  action_label text null,
  action_due_at timestamptz null,
  publication_status text not null default 'published'
    check (publication_status in ('published', 'withdrawn')),
  published_by uuid null,
  published_by_name text not null,
  published_at timestamptz not null default now(),
  withdrawn_by uuid null,
  withdrawn_at timestamptz null,
  withdrawn_reason text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_project_publications_audience_check check (
    (audience_scope = 'all_authorized_clients' and cardinality(target_contact_ids) = 0)
    or (audience_scope = 'selected_contacts' and cardinality(target_contact_ids) > 0)
  ),
  constraint client_project_publications_action_check check (
    requires_action = false or nullif(btrim(action_label), '') is not null
  )
);

alter table public.client_project_publications
  add column if not exists source_was_client_visible boolean not null default false;

create unique index if not exists client_project_publications_one_active_source
  on public.client_project_publications(project_id, source_type, source_record_id)
  where publication_status = 'published';
create index if not exists client_project_publications_project_feed
  on public.client_project_publications(project_id, publication_status, published_at desc);
create index if not exists client_project_publications_target_contacts
  on public.client_project_publications using gin(target_contact_ids);

create table if not exists public.client_project_publication_responses (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.client_project_publications(id) on delete restrict,
  project_id uuid not null references public.projects(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  response_type text not null check (response_type in (
    'minute', 'comment', 'acknowledge_receipt', 'request_clarification', 'submit_requested_action', 'staff_reply'
  )),
  actor_side text not null check (actor_side in ('client', 'staff')),
  actor_user_id uuid null,
  actor_contact_id uuid null references public.client_contacts(id) on delete restrict,
  actor_name text not null,
  body text not null default '' check (length(body) <= 12000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  constraint client_project_publication_response_body_check check (
    response_type = 'acknowledge_receipt' or length(btrim(body)) > 0
  )
);

create index if not exists client_project_publication_responses_publication_time
  on public.client_project_publication_responses(publication_id, created_at asc);
create index if not exists client_project_publication_responses_project_time
  on public.client_project_publication_responses(project_id, created_at desc);

-- Existing rows keep their current visibility; new rows require an explicit client release.
alter table public.project_work_packages alter column client_visible set default false;
alter table public.project_progress_updates alter column client_visible set default false;
alter table public.prework_surface_inspections alter column client_visible set default false;

-- Remove the broader permissive work-package SELECT policy. PostgreSQL ORs permissive
-- policies together, so this policy previously bypassed client_visible=false.
drop policy if exists work_packages_select on public.project_work_packages;

-- Responses are an append-only minutes/audit trail. Corrections are recorded as a new response.
create or replace function public.prevent_client_publication_response_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Publication responses are immutable. Add a new response to correct or clarify the record.';
end;
$$;

drop trigger if exists trg_publication_responses_immutable on public.client_project_publication_responses;
create trigger trg_publication_responses_immutable
before update or delete on public.client_project_publication_responses
for each row execute function public.prevent_client_publication_response_mutation();

alter table public.client_project_publications enable row level security;
alter table public.client_project_publication_responses enable row level security;

-- Staff may view publications for projects they manage/are assigned to. Clients may only
-- view published records for projects they are authorized to access and within the audience.
drop policy if exists client_project_publications_select on public.client_project_publications;
create policy client_project_publications_select
on public.client_project_publications
for select to authenticated
using (
  (
    auth_is_portal_manager(auth.uid())
    or auth_is_assigned_to_project(project_id, auth.uid())
  )
  or (
    publication_status = 'published'
    and auth_client_has_project_access(project_id, null::text, auth.uid())
    and (
      audience_scope = 'all_authorized_clients'
      or exists (
        select 1
        from public.client_project_access cpa
        join public.client_contacts cc on cc.id = cpa.client_contact_id
        where cpa.project_id = client_project_publications.project_id
          and cpa.client_id = client_project_publications.client_id
          and cpa.is_active = true
          and cpa.revoked_at is null
          and cc.is_active = true
          and cc.client_id = client_project_publications.client_id
          and cc.id = any(client_project_publications.target_contact_ids)
          and (cpa.user_id = auth.uid() or cc.user_id = auth.uid())
      )
    )
  )
);

-- Clients and assigned staff may read the conversation/minutes of a publication they can see.
drop policy if exists client_project_publication_responses_select on public.client_project_publication_responses;
create policy client_project_publication_responses_select
on public.client_project_publication_responses
for select to authenticated
using (
  auth_is_portal_manager(auth.uid())
  or auth_is_assigned_to_project(project_id, auth.uid())
  or exists (
    select 1
    from public.client_project_publications p
    where p.id = client_project_publication_responses.publication_id
      and p.project_id = client_project_publication_responses.project_id
      and p.client_id = client_project_publication_responses.client_id
      and p.publication_status = 'published'
      and auth_client_has_project_access(p.project_id, null::text, auth.uid())
      and (
        p.audience_scope = 'all_authorized_clients'
        or exists (
          select 1
          from public.client_project_access cpa
          join public.client_contacts cc on cc.id = cpa.client_contact_id
          where cpa.project_id = p.project_id
            and cpa.client_id = p.client_id
            and cpa.is_active = true
            and cpa.revoked_at is null
            and cc.is_active = true
            and cc.client_id = p.client_id
            and cc.id = any(p.target_contact_ids)
            and (cpa.user_id = auth.uid() or cc.user_id = auth.uid())
        )
      )
  )
);

revoke all on public.client_project_publications from anon, authenticated;
revoke all on public.client_project_publication_responses from anon, authenticated;
grant select on public.client_project_publications to authenticated;
grant select on public.client_project_publication_responses to authenticated;

-- Return a staff-only normalized list of eligible source records for the publishing picker.
create or replace function public.get_client_publishable_project_items(p_project_id uuid)
returns table (
  source_type text,
  source_record_id uuid,
  source_reference text,
  title text,
  summary text,
  portal_section text,
  source_status text,
  client_visible boolean,
  already_published boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client_id uuid;
  v_source record;
  v_payload record;
  v_json jsonb;
  v_status text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if not (
    auth_is_portal_manager(auth.uid())
    or (
      auth_is_assigned_to_project(p_project_id, auth.uid())
      and (
        auth_has_permission('client_portal.manage')
        or auth_has_permission('client_portal.invite')
        or auth_has_permission('corporate_clients.manage')
        or auth_has_permission('client_portal.publish')
      )
    )
  ) then
    raise exception 'You are not authorized to publish items for this project.';
  end if;

  select p.client_id into v_client_id
  from public.projects p
  where p.id = p_project_id;
  if v_client_id is null then
    raise exception 'Project not found.';
  end if;

  for v_source in
    select * from (values
      ('project_overview', 'projects', 'overview'),
      ('project_task', 'project_tasks', 'schedule'),
      ('work_package', 'project_work_packages', 'work_packages'),
      ('progress_update', 'project_progress_updates', 'progress'),
      ('specification', 'project_specifications', 'brief'),
      ('prework_inspection', 'prework_surface_inspections', 'prework'),
      ('area_completion', 'project_area_completions', 'completions'),
      ('quotation', 'client_quotations_contracts', 'quotations'),
      ('variation', 'project_variations', 'variations'),
      ('rfi', 'project_rfis', 'coordination'),
      ('site_instruction', 'project_site_instructions', 'coordination'),
      ('weekly_summary', 'client_weekly_summaries', 'schedule')
    ) as s(source_type, table_name, portal_section)
  loop
    if v_source.table_name = 'projects' then
      for v_payload in execute 'select to_jsonb(s) as item from public.projects s where s.id = $1' using p_project_id
      loop
        v_json := v_payload.item;
        v_id := nullif(v_json->>'id', '')::uuid;
        v_status := coalesce(v_json->>'status', 'active');
        if v_id is null then continue; end if;
        source_type := v_source.source_type;
        source_record_id := v_id;
        source_reference := coalesce(nullif(v_json->>'project_code',''), v_id::text);
        title := left(coalesce(nullif(v_json->>'name',''), 'Project overview'), 180);
        summary := left(coalesce(nullif(v_json->>'client_visible_stage',''), nullif(v_json->>'description',''), ''), 1200);
        portal_section := v_source.portal_section;
        source_status := v_status;
        client_visible := true;
        already_published := exists (select 1 from public.client_project_publications p where p.project_id=p_project_id and p.source_type=v_source.source_type and p.source_record_id=v_id and p.publication_status='published');
        return next;
      end loop;
    else
      for v_payload in execute format(
        'select to_jsonb(s) as item from public.%I s where s.project_id = $1 order by (to_jsonb(s)->>''updated_at'') desc nulls last, (to_jsonb(s)->>''created_at'') desc nulls last limit 250',
        v_source.table_name
      ) using p_project_id
      loop
      v_json := v_payload.item;
      v_id := nullif(v_json->>'id', '')::uuid;
      v_status := coalesce(v_json->>'workflow_stage', v_json->>'workflow_status', v_json->>'verification_stage', v_json->>'status', v_json->>'client_decision', 'active');
      if v_id is null or lower(v_status) in ('draft', 'internal_draft', 'deleted', 'voided', 'cancelled') then
        continue;
      end if;
      if v_source.source_type = 'weekly_summary' and coalesce(v_json->>'status', '') <> 'released' then
        continue;
      end if;

      source_type := v_source.source_type;
      source_record_id := v_id;
      source_reference := coalesce(
        nullif(v_json->>'reference_no', ''),
        nullif(v_json->>'package_code', ''),
        nullif(v_json->>'reference', ''),
        v_id::text
      );
      title := left(coalesce(
        nullif(v_json->>'title', ''),
        nullif(v_json->>'name', ''),
        nullif(v_json->>'area_label', ''),
        nullif(v_json->>'subject', ''),
        nullif(v_json->>'reference_no', ''),
        nullif(v_json->>'package_code', ''),
        initcap(replace(v_source.source_type, '_', ' '))
      ), 180);
      summary := left(coalesce(
        nullif(v_json->>'client_facing_summary', ''),
        nullif(v_json->>'summary', ''),
        nullif(v_json->>'scope_summary', ''),
        nullif(v_json->>'description', ''),
        nullif(v_json->>'details', ''),
        nullif(v_json->>'findings_summary', ''),
        ''
      ), 1200);
      portal_section := v_source.portal_section;
      source_status := v_status;
      client_visible := coalesce((v_json->>'client_visible')::boolean, false);
      already_published := exists (
        select 1 from public.client_project_publications p
        where p.project_id = p_project_id
          and p.source_type = v_source.source_type
          and p.source_record_id = v_id
          and p.publication_status = 'published'
      );
      return next;
      end loop;
    end if;
  end loop;
end;
$$;

-- Publish a curated client-facing snapshot. Source records remain the system of record.
create or replace function public.publish_client_project_item(
  p_project_id uuid,
  p_source_type text,
  p_source_record_id uuid,
  p_work_package_id uuid,
  p_portal_section text,
  p_client_facing_title text,
  p_summary text,
  p_details text,
  p_attachments jsonb,
  p_audience_scope text,
  p_target_contact_ids uuid[],
  p_requires_action boolean,
  p_action_label text,
  p_action_due_at timestamptz,
  p_published_by_name text
)
returns public.client_project_publications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client_id uuid;
  v_table text;
  v_source jsonb;
  v_status text;
  v_contact_count integer;
  v_row public.client_project_publications%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if not (
    auth_is_portal_manager(auth.uid())
    or (
      auth_is_assigned_to_project(p_project_id, auth.uid())
      and (
        auth_has_permission('client_portal.manage')
        or auth_has_permission('client_portal.invite')
        or auth_has_permission('corporate_clients.manage')
        or auth_has_permission('client_portal.publish')
      )
    )
  ) then raise exception 'You are not authorized to publish items for this project.'; end if;

  select p.client_id into v_client_id from public.projects p where p.id = p_project_id;
  if v_client_id is null then raise exception 'Project not found.'; end if;
  if p_source_record_id is null then raise exception 'Select a project record to publish.'; end if;
  if nullif(btrim(p_client_facing_title), '') is null then raise exception 'A client-facing title is required.'; end if;
  if p_requires_action and nullif(btrim(p_action_label), '') is null then raise exception 'An action label is required when client action is requested.'; end if;
  if p_portal_section not in ('overview','work_packages','brief','schedule','verified_evidence','quotations','prework','progress','completions','variations','coordination','files','messages') then
    raise exception 'Invalid client portal destination.';
  end if;

  v_table := case p_source_type
    when 'project_overview' then 'projects'
    when 'project_task' then 'project_tasks'
    when 'work_package' then 'project_work_packages'
    when 'progress_update' then 'project_progress_updates'
    when 'specification' then 'project_specifications'
    when 'prework_inspection' then 'prework_surface_inspections'
    when 'area_completion' then 'project_area_completions'
    when 'quotation' then 'client_quotations_contracts'
    when 'variation' then 'project_variations'
    when 'rfi' then 'project_rfis'
    when 'site_instruction' then 'project_site_instructions'
    when 'weekly_summary' then 'client_weekly_summaries'
    else null
  end;
  if v_table is null then raise exception 'Unsupported project record type.'; end if;

  if p_source_type = 'project_overview' then
    select to_jsonb(p) into v_source from public.projects p where p.id = p_source_record_id and p.id = p_project_id;
  else
    execute format('select to_jsonb(s) from public.%I s where s.id = $1 and s.project_id = $2', v_table)
      into v_source using p_source_record_id, p_project_id;
  end if;
  if v_source is null then raise exception 'The selected record does not belong to this project.'; end if;
  v_status := lower(coalesce(v_source->>'workflow_stage', v_source->>'workflow_status', v_source->>'verification_stage', v_source->>'status', v_source->>'client_decision', 'active'));
  if v_status in ('draft','internal_draft','deleted','voided','cancelled') then
    raise exception 'Draft, voided, or deleted records cannot be published.';
  end if;
  if p_source_type = 'weekly_summary' and coalesce(v_source->>'status','') <> 'released' then
    raise exception 'Only released weekly summaries may be shared.';
  end if;

  if p_source_type = 'work_package' then
    if p_work_package_id is not null and p_work_package_id <> p_source_record_id then
      raise exception 'A work package publication must link to its own work package record.';
    end if;
    p_work_package_id := p_source_record_id;
  elsif nullif(v_source->>'work_package_id', '') is not null then
    if p_work_package_id is null then
      p_work_package_id := (v_source->>'work_package_id')::uuid;
    elsif p_work_package_id <> (v_source->>'work_package_id')::uuid then
      raise exception 'The linked work package does not match the selected project record.';
    end if;
  end if;

  if p_work_package_id is not null and not exists (
    select 1 from public.project_work_packages w
    where w.id = p_work_package_id and w.project_id = p_project_id
  ) then raise exception 'The selected work package does not belong to this project.'; end if;

  if p_audience_scope not in ('all_authorized_clients','selected_contacts') then raise exception 'Invalid publication audience.'; end if;

  -- client_visible is a project-wide native-tab flag. Never widen it for a selected-contact release.
  if p_audience_scope = 'selected_contacts'
     and p_source_type in ('work_package','progress_update','prework_inspection')
     and coalesce((v_source->>'client_visible')::boolean, false) then
    raise exception 'This record is already visible in a project-wide client tab. Withdraw its native release first or publish it to all authorized project contacts.';
  end if;

  if p_audience_scope = 'all_authorized_clients' then
    p_target_contact_ids := '{}';
  else
    p_target_contact_ids := coalesce(p_target_contact_ids, '{}');
    if cardinality(p_target_contact_ids) = 0 then raise exception 'Choose at least one authorized client contact.'; end if;
    select count(distinct cc.id) into v_contact_count
    from public.client_contacts cc
    join public.client_project_access cpa on cpa.client_contact_id = cc.id
    where cc.id = any(p_target_contact_ids)
      and cc.client_id = v_client_id
      and cc.is_active = true
      and cpa.client_id = v_client_id
      and cpa.project_id = p_project_id
      and cpa.is_active = true
      and cpa.revoked_at is null;
    if v_contact_count <> cardinality(p_target_contact_ids) then
      raise exception 'One or more selected contacts are not actively authorized for this project.';
    end if;
  end if;

  insert into public.client_project_publications (
    project_id, client_id, work_package_id, source_was_client_visible, source_type, source_record_id,
    portal_section, source_reference, client_facing_title, summary, details,
    attachments, audience_scope, target_contact_ids, requires_action, action_label,
    action_due_at, published_by, published_by_name
  ) values (
    p_project_id, v_client_id, p_work_package_id,
    case when p_source_type in ('work_package','progress_update','prework_inspection') then coalesce((v_source->>'client_visible')::boolean, false) else false end,
    p_source_type, p_source_record_id,
    p_portal_section, coalesce(nullif(v_source->>'reference_no',''), nullif(v_source->>'package_code',''), p_source_record_id::text),
    btrim(p_client_facing_title), coalesce(p_summary,''), coalesce(p_details,''),
    coalesce(p_attachments,'[]'::jsonb), p_audience_scope, p_target_contact_ids,
    coalesce(p_requires_action,false), nullif(btrim(p_action_label),''), p_action_due_at,
    auth.uid(), coalesce(nullif(btrim(p_published_by_name),''),'Davejoe Project Team')
  ) returning * into v_row;

  -- Keep the three existing native tabs aligned with explicit publication.
  if p_audience_scope = 'all_authorized_clients'
     and p_source_type in ('work_package','progress_update','prework_inspection') then
    execute format('update public.%I set client_visible = true where id = $1 and project_id = $2', v_table)
      using p_source_record_id, p_project_id;
  end if;
  return v_row;
end;
$$;

create or replace function public.withdraw_client_project_publication(
  p_publication_id uuid,
  p_reason text
)
returns public.client_project_publications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_project_id uuid;
  v_row public.client_project_publications%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  select project_id into v_project_id
  from public.client_project_publications where id = p_publication_id;
  if v_project_id is null then raise exception 'Publication not found.'; end if;
  if not (
    auth_is_portal_manager(auth.uid())
    or (
      auth_is_assigned_to_project(v_project_id, auth.uid())
      and (
        auth_has_permission('client_portal.manage')
        or auth_has_permission('client_portal.invite')
        or auth_has_permission('corporate_clients.manage')
        or auth_has_permission('client_portal.publish')
      )
    )
  ) then raise exception 'You are not authorized to withdraw this publication.'; end if;

  update public.client_project_publications
  set publication_status = 'withdrawn', withdrawn_by = auth.uid(), withdrawn_at = now(),
      withdrawn_reason = nullif(btrim(p_reason), ''), updated_at = now()
  where id = p_publication_id and publication_status = 'published'
  returning * into v_row;
  if v_row.id is null then raise exception 'Publication is already withdrawn or unavailable.'; end if;
  if v_row.source_type in ('work_package','progress_update','prework_inspection') then
    update public.project_work_packages set client_visible = v_row.source_was_client_visible
      where v_row.source_type = 'work_package' and id = v_row.source_record_id and project_id = v_row.project_id;
    update public.project_progress_updates set client_visible = v_row.source_was_client_visible
      where v_row.source_type = 'progress_update' and id = v_row.source_record_id and project_id = v_row.project_id;
    update public.prework_surface_inspections set client_visible = v_row.source_was_client_visible
      where v_row.source_type = 'prework_inspection' and id = v_row.source_record_id and project_id = v_row.project_id;
  end if;
  return v_row;
end;
$$;

-- Client actions and staff minutes/comments use this RPC. Formal approval is deliberately excluded.
create or replace function public.respond_to_client_project_publication(
  p_publication_id uuid,
  p_response_type text,
  p_body text,
  p_attachments jsonb default '[]'::jsonb,
  p_actor_name text default null
)
returns public.client_project_publication_responses
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pub public.client_project_publications%rowtype;
  v_contact_id uuid;
  v_contact_name text;
  v_actor_side text;
  v_row public.client_project_publication_responses%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;
  if p_response_type not in ('minute','comment','acknowledge_receipt','request_clarification','submit_requested_action','staff_reply') then
    raise exception 'Unsupported response type.';
  end if;
  if p_response_type <> 'acknowledge_receipt' and nullif(btrim(p_body), '') is null then
    raise exception 'Please enter a note before submitting.';
  end if;

  select * into v_pub from public.client_project_publications where id = p_publication_id;
  if v_pub.id is null or v_pub.publication_status <> 'published' then
    raise exception 'This project update is no longer available.';
  end if;
  if p_response_type = 'submit_requested_action' and not v_pub.requires_action then
    raise exception 'This publication does not have a requested client action.';
  end if;

  select cc.id, cc.full_name into v_contact_id, v_contact_name
  from public.client_project_access cpa
  join public.client_contacts cc on cc.id = cpa.client_contact_id
  where cpa.project_id = v_pub.project_id
    and cpa.client_id = v_pub.client_id
    and cpa.is_active = true and cpa.revoked_at is null
    and cc.is_active = true
    and (cpa.user_id = auth.uid() or cc.user_id = auth.uid())
    and (v_pub.audience_scope = 'all_authorized_clients' or cc.id = any(v_pub.target_contact_ids))
  order by cpa.granted_at desc
  limit 1;

  if v_contact_id is not null and auth_client_has_project_access(v_pub.project_id, null::text, auth.uid()) then
    if v_pub.audience_scope = 'selected_contacts' and not (v_contact_id = any(v_pub.target_contact_ids)) then
      raise exception 'This update was shared with a different project contact.';
    end if;
    if p_response_type = 'staff_reply' then raise exception 'Client contacts cannot post staff replies.'; end if;
    v_actor_side := 'client';
  elsif (
    auth_is_portal_manager(auth.uid())
    or (
      auth_is_assigned_to_project(v_pub.project_id, auth.uid())
      and (
        auth_has_permission('client_portal.manage')
        or auth_has_permission('client_portal.invite')
        or auth_has_permission('corporate_clients.manage')
        or auth_has_permission('client_portal.publish')
      )
    )
  ) then
    if p_response_type in ('acknowledge_receipt','request_clarification','submit_requested_action') then
      raise exception 'This response type is reserved for client contacts.';
    end if;
    v_actor_side := 'staff';
  else
    raise exception 'You are not authorized to respond to this project update.';
  end if;

  insert into public.client_project_publication_responses (
    publication_id, project_id, client_id, response_type, actor_side,
    actor_user_id, actor_contact_id, actor_name, body, attachments
  ) values (
    v_pub.id, v_pub.project_id, v_pub.client_id, p_response_type, v_actor_side,
    auth.uid(), case when v_actor_side = 'client' then v_contact_id else null end,
    coalesce(nullif(btrim(v_contact_name),''), nullif(btrim(p_actor_name),''), case when v_actor_side='staff' then 'Davejoe Project Team' else 'Client Representative' end),
    coalesce(p_body,''), coalesce(p_attachments,'[]'::jsonb)
  ) returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.get_client_publishable_project_items(uuid) from public, anon;
revoke all on function public.publish_client_project_item(uuid,text,uuid,uuid,text,text,text,text,jsonb,text,uuid[],boolean,text,timestamptz,text) from public, anon;
revoke all on function public.withdraw_client_project_publication(uuid,text) from public, anon;
revoke all on function public.respond_to_client_project_publication(uuid,text,text,jsonb,text) from public, anon;
grant execute on function public.get_client_publishable_project_items(uuid) to authenticated, service_role;
grant execute on function public.publish_client_project_item(uuid,text,uuid,uuid,text,text,text,text,jsonb,text,uuid[],boolean,text,timestamptz,text) to authenticated, service_role;
grant execute on function public.withdraw_client_project_publication(uuid,text) to authenticated, service_role;
grant execute on function public.respond_to_client_project_publication(uuid,text,text,jsonb,text) to authenticated, service_role;

-- Enable client-visible realtime updates for the new portal feed and minutes thread.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='client_project_publications') then
      alter publication supabase_realtime add table public.client_project_publications;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='client_project_publication_responses') then
      alter publication supabase_realtime add table public.client_project_publication_responses;
    end if;
  end if;
end;
$$;

commit;