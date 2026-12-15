-- Enforce a single opportunity per lead and make conversion transactional.
-- SECURITY INVOKER is deliberate: table RLS remains in force for the caller.
begin;

create unique index if not exists crm_opportunities_company_lead_unique
  on public.crm_opportunities(company_id, lead_id)
  where lead_id is not null;

create or replace function public.crm_convert_lead_to_opportunity(
  p_company_id uuid,
  p_lead_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $crm_fn$
declare
  v_user_id uuid := auth.uid();
  v_lead public.crm_leads%rowtype;
  v_opportunity_id uuid;
  v_stage_id uuid;
  v_probability numeric(5,2);
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not public.auth_has_company_id_access(p_company_id, v_user_id) then
    raise exception 'You do not have active access to this company' using errcode = '42501';
  end if;

  if not public.auth_has_permission_code('crm.view', v_user_id)
     or not public.auth_has_permission_code('crm.leads.manage', v_user_id)
     or not public.auth_has_permission_code('crm.opportunities.manage', v_user_id) then
    raise exception 'CRM lead and opportunity permissions are required' using errcode = '42501';
  end if;

  -- Serialize concurrent conversion attempts for this lead.
  select *
    into v_lead
    from public.crm_leads
   where id = p_lead_id
     and company_id = p_company_id
   for update;

  if not found then
    raise exception 'Lead not found in the selected company' using errcode = 'P0002';
  end if;

  -- Idempotency: reuse an existing opportunity rather than creating another.
  select o.id
    into v_opportunity_id
    from public.crm_opportunities o
   where o.company_id = p_company_id
     and o.lead_id = p_lead_id
   limit 1;

  if v_opportunity_id is null then
    select s.id, s.probability
      into v_stage_id, v_probability
      from public.crm_pipeline_stages s
     where s.company_id = p_company_id
       and s.is_active = true
       and s.is_won = false
       and s.is_lost = false
     order by s.stage_order
     limit 1;

    if v_stage_id is null then
      raise exception 'No active open pipeline stage is configured for this company';
    end if;

    insert into public.crm_opportunities (
      company_id, title, lead_id, stage_id, amount, currency,
      probability, expected_close_date, assigned_to, description, created_by
    )
    values (
      p_company_id,
      case
        when nullif(trim(v_lead.organization_name), '') is not null
          then trim(v_lead.organization_name) || ' — ' || v_lead.full_name
        else v_lead.full_name
      end,
      v_lead.id,
      v_stage_id,
      v_lead.estimated_value,
      coalesce(nullif(trim(v_lead.currency), ''), 'NGN'),
      v_probability,
      v_lead.expected_close_date,
      v_lead.assigned_to,
      v_lead.interest_description,
      v_user_id
    )
    on conflict (company_id, lead_id) where lead_id is not null
    do nothing
    returning id into v_opportunity_id;

    -- Handles a competing insert from any other authorized write path.
    if v_opportunity_id is null then
      select o.id
        into v_opportunity_id
        from public.crm_opportunities o
       where o.company_id = p_company_id
         and o.lead_id = p_lead_id
       limit 1;
    end if;

    if v_opportunity_id is null then
      raise exception 'Opportunity creation did not return a record';
    end if;
  end if;

  update public.crm_leads
     set status = 'converted',
         updated_at = now()
   where id = p_lead_id
     and company_id = p_company_id
     and status <> 'converted';

  return v_opportunity_id;
end;
$crm_fn$;

revoke all on function public.crm_convert_lead_to_opportunity(uuid, uuid) from public, anon;
grant execute on function public.crm_convert_lead_to_opportunity(uuid, uuid) to authenticated;

comment on function public.crm_convert_lead_to_opportunity(uuid, uuid)
  is 'Atomically converts a company-scoped CRM lead into at most one opportunity. SECURITY INVOKER; company access, CRM permissions and RLS are enforced.';

commit;
