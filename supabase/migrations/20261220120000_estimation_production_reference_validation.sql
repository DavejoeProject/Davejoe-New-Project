-- Tighten production readiness and version-pointer integrity for estimation.
-- This is additive and does not modify existing project/business tables.

alter table public.estimation_knowledge_versions
  drop constraint if exists estimation_knowledge_evidence_refs_array;
alter table public.estimation_knowledge_versions
  add constraint estimation_knowledge_evidence_refs_array
  check (jsonb_typeof(evidence_refs) = 'array');

alter table public.estimation_formula_versions
  drop constraint if exists estimation_formula_input_schema_array;
alter table public.estimation_formula_versions
  add constraint estimation_formula_input_schema_array
  check (jsonb_typeof(input_schema) = 'array');

alter table public.estimation_formula_versions
  drop constraint if exists estimation_formula_knowledge_refs_array;
alter table public.estimation_formula_versions
  add constraint estimation_formula_knowledge_refs_array
  check (jsonb_typeof(knowledge_version_refs) = 'array');

create or replace function public.estimation_submit_formula_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_demo_only boolean;
  v_refs jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit formula configurations';
  end if;

  select company_id,demo_only,knowledge_version_refs
    into v_company_id,v_demo_only,v_refs
  from public.estimation_formula_versions
  where id=p_version_id and status in ('draft','testing');

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Formula version was not found or is outside your company access';
  end if;

  if not v_demo_only then
    if not exists (
      select 1 from public.estimation_formula_test_runs
      where formula_version_id=p_version_id and passed=true
    ) then
      raise exception 'A production formula version needs at least one passing sandbox test before submission';
    end if;

    if exists (
      select 1
      from jsonb_array_elements_text(coalesce(v_refs,'[]'::jsonb)) as ref(version_id)
      where not exists (
        select 1
        from public.estimation_knowledge_versions kv
        join public.estimation_knowledge_items ki
          on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
        where kv.id=ref.version_id::uuid
          and kv.company_id=v_company_id
          and kv.status='approved'
          and kv.demo_only=false
          and ki.is_active=true
      )
    ) then
      raise exception 'Every linked technical standard must be approved, active and non-demonstration before a production formula can be submitted';
    end if;
  end if;

  update public.estimation_formula_versions
  set status='pending_approval', submitted_by=auth.uid(), submitted_at=now()
  where id=p_version_id;

  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'formula_version',p_version_id,'submitted',auth.uid());
end;
$$;

create or replace function public.estimation_enforce_company_references()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_parent_id uuid;
  v_status text;
  v_demo_only boolean;
begin
  if tg_table_name = 'estimation_services' then
    if new.parent_service_id is not null then
      select company_id into v_company_id from public.estimation_services where id=new.parent_service_id;
      if v_company_id is distinct from new.company_id then
        raise exception 'Parent service must belong to the same company';
      end if;
    end if;

  elsif tg_table_name = 'estimation_catalog_prices' then
    select company_id into v_company_id from public.estimation_catalog_items where id=new.catalog_item_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Catalogue price must reference an item in the same company';
    end if;

  elsif tg_table_name = 'estimation_knowledge_items' then
    if new.service_id is not null then
      select company_id into v_company_id from public.estimation_services where id=new.service_id;
      if v_company_id is distinct from new.company_id then
        raise exception 'Technical knowledge service must belong to the same company';
      end if;
    end if;
    if new.catalog_item_id is not null then
      select company_id into v_company_id from public.estimation_catalog_items where id=new.catalog_item_id;
      if v_company_id is distinct from new.company_id then
        raise exception 'Technical knowledge catalogue item must belong to the same company';
      end if;
    end if;
    if new.current_approved_version_id is not null then
      select company_id,knowledge_item_id,status,demo_only
        into v_company_id,v_parent_id,v_status,v_demo_only
      from public.estimation_knowledge_versions
      where id=new.current_approved_version_id;
      if v_company_id is distinct from new.company_id
         or v_parent_id is distinct from new.id
         or v_status is distinct from 'approved'
         or v_demo_only is distinct from false then
        raise exception 'Current operational technical standard must be an approved non-demonstration version belonging to this knowledge item';
      end if;
    end if;

  elsif tg_table_name = 'estimation_knowledge_versions' then
    select company_id into v_company_id from public.estimation_knowledge_items where id=new.knowledge_item_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Technical knowledge version must belong to the same company';
    end if;

  elsif tg_table_name = 'estimation_formulas' then
    select company_id into v_company_id from public.estimation_services where id=new.service_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Formula service must belong to the same company';
    end if;
    if new.active_version_id is not null then
      select company_id,formula_id,status,demo_only
        into v_company_id,v_parent_id,v_status,v_demo_only
      from public.estimation_formula_versions
      where id=new.active_version_id;
      if v_company_id is distinct from new.company_id
         or v_parent_id is distinct from new.id
         or v_status is distinct from 'approved'
         or v_demo_only is distinct from false then
        raise exception 'Active operational formula must be an approved non-demonstration version belonging to this formula';
      end if;
    end if;

  elsif tg_table_name = 'estimation_formula_versions' then
    select company_id into v_company_id from public.estimation_formulas where id=new.formula_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Formula version must belong to the same company';
    end if;

  elsif tg_table_name = 'estimation_formula_test_cases' then
    select company_id into v_company_id from public.estimation_formula_versions where id=new.formula_version_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Formula test case must belong to the same company';
    end if;

  elsif tg_table_name = 'estimation_formula_test_runs' then
    select company_id into v_company_id from public.estimation_formula_versions where id=new.formula_version_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Formula test run must belong to the same company';
    end if;

  elsif tg_table_name = 'estimation_estimate_costs' then
    select company_id into v_company_id from public.estimation_estimates where id=new.estimate_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Estimate cost snapshot must belong to the same company';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.estimation_submit_formula_version(uuid) from public;
grant execute on function public.estimation_submit_formula_version(uuid) to authenticated;
