-- Client Portal hardening: bind every access grant to the exact project/client/contact.
-- Also align the allowlisted client-project RPC with the existing row-level helper.

begin;

create or replace function public.get_client_authorized_projects(p_project_id uuid DEFAULT NULL::uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_is_staff boolean;
  v_result jsonb;
begin
  if v_uid is null or not public.auth_is_active(v_uid) then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  v_is_staff := public.auth_is_internal_staff(v_uid);

  with active_access as (
    select
      cpa.project_id,
      cpa.client_id,
      coalesce(bool_or(coalesce(cpa.can_view_financials, false)), false) as can_view_financials,
      coalesce(bool_or(coalesce(cpa.hide_subcontract_pricing, true)), true) as hide_subcontract_pricing
    from public.client_project_access cpa
    join public.client_contacts cc
      on cc.id = cpa.client_contact_id
     and cc.client_id = cpa.client_id
    join public.clients c
      on c.id = cpa.client_id
    join public.projects ap
      on ap.id = cpa.project_id
     and ap.client_id = cpa.client_id
     and (c.company_id is null or ap.company_id is null or ap.company_id = c.company_id)
    where cpa.is_active = true
      and cpa.revoked_at is null
      and cc.is_active = true
      and coalesce(c.portal_enabled, true) = true
      and (cpa.user_id = v_uid or cc.user_id = v_uid)
    group by cpa.project_id, cpa.client_id
  ),
  scoped as (
    select
      p.id,
      p.project_code,
      p.name,
      p.client_id,
      p.status::text as status,
      p.description,
      p.address,
      p.city,
      p.state,
      p.country,
      p.currency,
      p.start_date,
      p.expected_completion_date,
      p.actual_completion_date,
      p.contract_value,
      p.project_delivery_model,
      p.client_visible_stage,
      coalesce(p.verified_progress_pct, 0) as verified_progress_pct,
      p.official_contact_name,
      p.official_contact_phone,
      p.official_contact_email,
      p.contract_reference,
      case
        when v_is_staff then true
        else (
          aa.can_view_financials = true
          and not (
            p.project_delivery_model in ('main_contractor_subcontract', 'multi_party_commercial')
            and aa.hide_subcontract_pricing = true
          )
        )
      end as allow_contract_value
    from public.projects p
    left join active_access aa
      on aa.project_id = p.id
     and aa.client_id = p.client_id
    where (p_project_id is null or p.id = p_project_id)
      and (
        (v_is_staff and public.auth_is_assigned_to_project(p.id, v_uid))
        or (not v_is_staff and aa.project_id is not null)
      )
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'project_code', s.project_code,
        'name', s.name,
        'client_id', s.client_id,
        'status', s.status,
        'description', s.description,
        'location', nullif(
          concat_ws(
            ', ',
            nullif(trim(coalesce(s.address, '')), ''),
            nullif(trim(coalesce(s.city, '')), ''),
            nullif(trim(coalesce(s.state, '')), ''),
            nullif(trim(coalesce(s.country, '')), '')
          ),
          ''
        ),
        'address', s.address,
        'city', s.city,
        'state', s.state,
        'country', s.country,
        'currency', s.currency,
        'start_date', s.start_date,
        'expected_completion_date', s.expected_completion_date,
        'actual_completion_date', s.actual_completion_date,
        'end_date', coalesce(s.expected_completion_date, s.actual_completion_date),
        'contract_value', case when s.allow_contract_value then s.contract_value else null end,
        'budget_amount', case when s.allow_contract_value then s.contract_value else null end,
        'project_delivery_model', s.project_delivery_model,
        'client_visible_stage', s.client_visible_stage,
        'verified_progress_pct', s.verified_progress_pct,
        'official_contact_name', s.official_contact_name,
        'official_contact_phone', s.official_contact_phone,
        'official_contact_email', s.official_contact_email,
        'contract_reference', s.contract_reference
      )
      order by s.project_code asc
    ),
    '[]'::jsonb
  )
  into v_result
  from scoped s;

  return v_result;
end;
$$;

create or replace function public.guard_client_project_access_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_project_client_id uuid;
  v_project_company_id uuid;
  v_client_company_id uuid;
  v_contact_client_id uuid;
  v_contact_user_id uuid;
begin
  select p.client_id, p.company_id
    into v_project_client_id, v_project_company_id
  from public.projects p
  where p.id = new.project_id;

  if v_project_client_id is null then
    raise exception 'Client project access must reference an existing project with a linked client account.';
  end if;

  if new.client_id is distinct from v_project_client_id then
    raise exception 'Client project access client_id must match the selected project client.';
  end if;

  select c.company_id into v_client_company_id
  from public.clients c
  where c.id = new.client_id;

  if v_project_company_id is not null
     and v_client_company_id is not null
     and v_project_company_id is distinct from v_client_company_id then
    raise exception 'Client project access cannot cross company boundaries.';
  end if;

  select cc.client_id, cc.user_id
    into v_contact_client_id, v_contact_user_id
  from public.client_contacts cc
  where cc.id = new.client_contact_id;

  if v_contact_client_id is null or v_contact_client_id is distinct from new.client_id then
    raise exception 'Client project access contact must belong to the selected client account.';
  end if;

  if new.user_id is not null
     and v_contact_user_id is not null
     and new.user_id is distinct from v_contact_user_id then
    raise exception 'Client project access user must match the linked client contact user.';
  end if;

  if new.delegated_from_contact_id is not null and not exists (
    select 1 from public.client_contacts dc
    where dc.id = new.delegated_from_contact_id
      and dc.client_id = new.client_id
  ) then
    raise exception 'Delegating contact must belong to the same client account.';
  end if;

  return new;
end;
$$;

drop trigger if exists client_project_access_scope_guard on public.client_project_access;
create trigger client_project_access_scope_guard
before insert or update of client_id, client_contact_id, project_id, user_id, delegated_from_contact_id
on public.client_project_access
for each row execute function public.guard_client_project_access_scope();

-- Fail-closed before and after write: no cross-client project grant can be created.
revoke all on function public.guard_client_project_access_scope() from public, anon;
grant execute on function public.guard_client_project_access_scope() to authenticated, service_role;

commit;
