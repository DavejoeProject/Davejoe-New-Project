-- Versioned multi-output calculator profiles for the Davejoe Estimation Studio.
-- Calculator definitions are executable only by the trusted server-side workflow RPC.
-- Product rates, coverage, wastage, productivity and technical rules are not pre-populated.

create table if not exists public.estimation_calculators (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  service_id uuid not null references public.estimation_services(id) on delete restrict,
  calculator_code text not null,
  name text not null,
  calculator_type text not null default 'generic'
    check (calculator_type in ('generic','painting','ceiling_pop','furniture','specialist')),
  description text,
  active_version_id uuid,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, calculator_code),
  unique(id, company_id)
);

create table if not exists public.estimation_calculator_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  calculator_id uuid not null,
  version_number integer not null check (version_number > 0),
  input_schema jsonb not null default '[]'::jsonb
    check (jsonb_typeof(input_schema) = 'array' and jsonb_array_length(input_schema) <= 100),
  outputs jsonb not null default '[]'::jsonb
    check (jsonb_typeof(outputs) = 'array' and jsonb_array_length(outputs) <= 100),
  validation_rules jsonb not null default '{}'::jsonb
    check (jsonb_typeof(validation_rules) = 'object'),
  evidence_refs jsonb not null default '[]'::jsonb
    check (jsonb_typeof(evidence_refs) = 'array'),
  technical_notes text,
  demo_only boolean not null default true,
  status text not null default 'draft'
    check (status in ('draft','testing','pending_approval','approved','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(calculator_id, version_number),
  unique(id, company_id),
  constraint estimation_calculator_versions_parent_fk
    foreign key (calculator_id, company_id)
    references public.estimation_calculators(id, company_id) on delete restrict
);

alter table public.estimation_calculators
  drop constraint if exists estimation_calculators_active_version_fk;
alter table public.estimation_calculators
  add constraint estimation_calculators_active_version_fk
  foreign key (active_version_id, company_id)
  references public.estimation_calculator_versions(id, company_id) on delete restrict;

create table if not exists public.estimation_calculator_test_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  calculator_version_id uuid not null,
  test_name text not null check (length(trim(test_name)) between 1 and 160),
  environment text not null default 'sandbox' check (environment in ('sandbox','pre_release')),
  input_snapshot jsonb not null check (jsonb_typeof(input_snapshot) = 'object'),
  expected_outputs jsonb check (expected_outputs is null or jsonb_typeof(expected_outputs) = 'object'),
  actual_outputs jsonb not null default '[]'::jsonb check (jsonb_typeof(actual_outputs) = 'array'),
  passed boolean,
  error_message text,
  run_by uuid references auth.users(id) on delete set null,
  run_at timestamptz not null default now(),
  constraint estimation_calculator_test_runs_version_fk
    foreign key (calculator_version_id, company_id)
    references public.estimation_calculator_versions(id, company_id) on delete restrict
);

create index if not exists estimation_calculators_company_service_idx
  on public.estimation_calculators(company_id, service_id, calculator_type);
create index if not exists estimation_calculator_versions_parent_idx
  on public.estimation_calculator_versions(calculator_id, version_number desc);
create index if not exists estimation_calculator_test_runs_version_idx
  on public.estimation_calculator_test_runs(calculator_version_id, run_at desc);

-- Ensure linked service and active version stay within the same company/calculator.
create or replace function public.estimation_enforce_calculator_references()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_calculator_id uuid;
  v_status text;
  v_demo_only boolean;
begin
  if tg_table_name = 'estimation_calculators' then
    select company_id into v_company_id
    from public.estimation_services where id = new.service_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Calculator service must belong to the same company';
    end if;

    if new.active_version_id is not null then
      select company_id, calculator_id, status, demo_only
        into v_company_id, v_calculator_id, v_status, v_demo_only
      from public.estimation_calculator_versions
      where id = new.active_version_id;
      if v_company_id is distinct from new.company_id
         or v_calculator_id is distinct from new.id
         or v_status is distinct from 'approved'
         or v_demo_only is distinct from false then
        raise exception 'Active calculator must reference an approved non-demonstration version belonging to this calculator';
      end if;
    end if;

  elsif tg_table_name = 'estimation_calculator_versions' then
    select company_id into v_company_id
    from public.estimation_calculators where id = new.calculator_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Calculator version must belong to the same company as its calculator';
    end if;

  elsif tg_table_name = 'estimation_calculator_test_runs' then
    select company_id into v_company_id
    from public.estimation_calculator_versions where id = new.calculator_version_id;
    if v_company_id is distinct from new.company_id then
      raise exception 'Calculator test run must belong to the same company as its version';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists estimation_calculator_references_guard on public.estimation_calculators;
create trigger estimation_calculator_references_guard
before insert or update on public.estimation_calculators
for each row execute function public.estimation_enforce_calculator_references();

drop trigger if exists estimation_calculator_version_references_guard on public.estimation_calculator_versions;
create trigger estimation_calculator_version_references_guard
before insert or update on public.estimation_calculator_versions
for each row execute function public.estimation_enforce_calculator_references();

drop trigger if exists estimation_calculator_test_run_references_guard on public.estimation_calculator_test_runs;
create trigger estimation_calculator_test_run_references_guard
before insert on public.estimation_calculator_test_runs
for each row execute function public.estimation_enforce_calculator_references();

-- Approved calculator versions are immutable; changes require a new version.
create or replace function public.estimation_guard_calculator_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $guard$
begin
  if tg_op = 'DELETE' then
    if old.status = 'approved' then
      raise exception 'Approved calculator versions are immutable; create a new version';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.submitted_at is not null or new.approved_at is not null then
      raise exception 'Calculator versions must be created as clean drafts and use the authorised workflow for state changes';
    end if;
    return new;
  end if;

  if old.status = 'approved' then
    raise exception 'Approved calculator versions are immutable; create a new version';
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending_approval'
       and current_setting('app.estimation_submission',true) = 'true' then
      return new;
    elsif new.status = 'approved'
       and current_setting('app.estimation_approval',true) = 'true' then
      return new;
    end if;
    raise exception 'Calculator workflow status must be changed through the authorised workflow';
  end if;
  return new;
end;
$guard$;

revoke all on function public.estimation_guard_calculator_version() from public, anon, authenticated;

drop trigger if exists estimation_calculator_version_immutable on public.estimation_calculator_versions;
create trigger estimation_calculator_version_immutable
before insert or update or delete on public.estimation_calculator_versions
for each row execute function public.estimation_guard_calculator_version();

-- Public-schema tables must not be anonymously discoverable or readable.
alter table public.estimation_calculators enable row level security;
alter table public.estimation_calculator_versions enable row level security;
alter table public.estimation_calculator_test_runs enable row level security;

revoke all on table public.estimation_calculators from public, anon;
revoke all on table public.estimation_calculator_versions from public, anon;
revoke all on table public.estimation_calculator_test_runs from public, anon;
grant select, insert, update on public.estimation_calculators to authenticated;
grant select, insert on public.estimation_calculator_versions to authenticated;
grant select on public.estimation_calculator_test_runs to authenticated;
revoke insert, delete on public.estimation_calculators from authenticated;
revoke update, delete on public.estimation_calculator_versions from authenticated;
grant all on public.estimation_calculators to service_role;
grant all on public.estimation_calculator_versions to service_role;
grant all on public.estimation_calculator_test_runs to service_role;

drop policy if exists estimation_calculators_select on public.estimation_calculators;
create policy estimation_calculators_select on public.estimation_calculators
for select to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.view'));

drop policy if exists estimation_calculators_insert on public.estimation_calculators;
create policy estimation_calculators_insert on public.estimation_calculators
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and created_by = auth.uid()
);

drop policy if exists estimation_calculators_manage on public.estimation_calculators;
create policy estimation_calculators_manage on public.estimation_calculators
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_calculator_versions_select on public.estimation_calculator_versions;
create policy estimation_calculator_versions_select on public.estimation_calculator_versions
for select to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.view'));

drop policy if exists estimation_calculator_versions_insert on public.estimation_calculator_versions;
create policy estimation_calculator_versions_insert on public.estimation_calculator_versions
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and created_by = auth.uid()
);

drop policy if exists estimation_calculator_test_runs_select on public.estimation_calculator_test_runs;
create policy estimation_calculator_test_runs_select on public.estimation_calculator_test_runs
for select to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.view'));

revoke insert, update, delete on public.estimation_calculator_test_runs from anon, authenticated;

-- Extend the append-only approval audit to include calculator versions.
alter table public.estimation_approval_events
  drop constraint if exists estimation_approval_events_entity_type_check;
alter table public.estimation_approval_events
  add constraint estimation_approval_events_entity_type_check
  check (entity_type in ('formula_version','knowledge_version','calculator_version','estimate'));

-- Static AST validation checks every branch, including unselected IF branches.
create or replace function public.estimation_validate_formula_tree(
  p_node jsonb,
  p_depth integer default 0
)
returns void
language plpgsql
immutable
security definer
set search_path = public, pg_temp
as $$
declare
  v_op text;
  v_arg jsonb;
  v_count integer;
  v_precision integer;
begin
  if p_depth > 32 then raise exception 'Formula exceeds the maximum nesting depth'; end if;
  if p_node is null or jsonb_typeof(p_node) is distinct from 'object' then
    raise exception 'Invalid calculator formula node';
  end if;
  v_op := p_node->>'op';

  if v_op = 'const' then
    if not (p_node ? 'value') or jsonb_typeof(p_node->'value') not in ('number','string','boolean','null') then
      raise exception 'Invalid constant formula node';
    end if;
    return;
  elsif v_op = 'input' then
    if coalesce(trim(p_node->>'key'),'') = '' then raise exception 'Formula input key is required'; end if;
    return;
  elsif v_op in ('add','subtract','multiply','divide','min','max') then
    if jsonb_typeof(p_node->'args') is distinct from 'array' then raise exception 'Formula operator % requires an args array',v_op; end if;
    v_count := jsonb_array_length(p_node->'args');
    if v_count < 1 or v_count > 100 or (v_op in ('subtract','divide') and v_count < 2) then
      raise exception 'Formula operator % has an invalid argument count',v_op;
    end if;
    for v_arg in select value from jsonb_array_elements(p_node->'args') loop
      perform public.estimation_validate_formula_tree(v_arg,p_depth+1);
    end loop;
    return;
  elsif v_op in ('ceil','floor','abs','round') then
    if not (p_node ? 'arg') then raise exception 'Formula operator % requires arg',v_op; end if;
    if v_op = 'round' then
      v_precision := coalesce((p_node->>'precision')::integer,0);
      if v_precision < 0 or v_precision > 8 then raise exception 'Round precision must be between 0 and 8'; end if;
    end if;
    perform public.estimation_validate_formula_tree(p_node->'arg',p_depth+1);
    return;
  elsif v_op = 'if' then
    if not (p_node ? 'condition') or not (p_node ? 'then') or not (p_node ? 'else') then
      raise exception 'If formula requires condition, then and else nodes';
    end if;
    perform public.estimation_validate_formula_tree(p_node->'condition',p_depth+1);
    perform public.estimation_validate_formula_tree(p_node->'then',p_depth+1);
    perform public.estimation_validate_formula_tree(p_node->'else',p_depth+1);
    return;
  elsif v_op in ('gt','gte','lt','lte','eq','neq') then
    if not (p_node ? 'left') or not (p_node ? 'right') then raise exception 'Comparison formula requires left and right nodes'; end if;
    perform public.estimation_validate_formula_tree(p_node->'left',p_depth+1);
    perform public.estimation_validate_formula_tree(p_node->'right',p_depth+1);
    return;
  end if;
  raise exception 'Unsupported calculator formula operator: %',coalesce(v_op,'(missing)');
end;
$$;

revoke all on function public.estimation_validate_formula_tree(jsonb,integer) from public, anon, authenticated;

-- Server-authoritative multi-output sandbox execution.
create or replace function public.estimation_run_calculator_test(
  p_calculator_version_id uuid,
  p_test_name text,
  p_input_values jsonb,
  p_expected_outputs jsonb default null,
  p_tolerance numeric default 0.0001
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_schema jsonb;
  v_outputs jsonb;
  v_calculator_id uuid;
  v_service_id uuid;
  v_output jsonb;
  v_key text;
  v_label text;
  v_type text;
  v_unit text;
  v_result jsonb;
  v_quantity numeric;
  v_actual jsonb := '[]'::jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_passed boolean := null;
  v_error text;
  v_run_id uuid;
  v_expected_key text;
  v_catalog_id uuid;
  v_knowledge_ref jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.test') then
    raise exception 'You are not authorised to run calculator tests';
  end if;
  if length(trim(coalesce(p_test_name,''))) not between 1 and 160 then
    raise exception 'Calculator test name is required (max 160 characters)';
  end if;
  if p_tolerance is null or p_tolerance < 0 or p_tolerance > 1000000 then
    raise exception 'Calculator test tolerance is invalid';
  end if;

  select v.company_id,v.calculator_id,v.input_schema,v.outputs,c.service_id
    into v_company_id,v_calculator_id,v_schema,v_outputs,v_service_id
  from public.estimation_calculator_versions v
  join public.estimation_calculators c
    on c.id=v.calculator_id and c.company_id=v.company_id
  where v.id=p_calculator_version_id;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Calculator version was not found or is outside your company access';
  end if;

  begin
    if jsonb_typeof(p_input_values) is distinct from 'object' or octet_length(p_input_values::text) > 65536 then
      raise exception 'Calculator inputs must be a JSON object no larger than 64 KB';
    end if;
    if jsonb_typeof(v_outputs) is distinct from 'array' or jsonb_array_length(v_outputs) < 1 then
      raise exception 'Calculator version needs at least one output definition';
    end if;

    perform public.estimation_validate_formula_inputs(v_schema,p_input_values);

    for v_output in select value from jsonb_array_elements(v_outputs) loop
      if jsonb_typeof(v_output) is distinct from 'object' then raise exception 'Each calculator output must be an object'; end if;
      v_key := trim(coalesce(v_output->>'key',''));
      v_label := trim(coalesce(v_output->>'label',''));
      v_type := v_output->>'output_type';
      v_unit := trim(coalesce(v_output->>'unit',''));
      if v_key = '' or v_label = '' or v_unit = '' then
        raise exception 'Every calculator output requires key, label and unit';
      end if;
      if v_type not in ('material','accessory','labour','equipment','consumable','waste') then
        raise exception 'Unsupported calculator output type for %',v_key;
      end if;
      if v_seen ? v_key then raise exception 'Duplicate calculator output key: %',v_key; end if;
      v_seen := v_seen || jsonb_build_object(v_key,true);

      if coalesce(v_output->>'catalog_item_id','') <> '' and v_output->>'catalog_item_id' <> 'null' then
        v_catalog_id := (v_output->>'catalog_item_id')::uuid;
        if not exists (select 1 from public.estimation_catalog_items ci
          where ci.id=v_catalog_id and ci.company_id=v_company_id and ci.is_active=true) then
          raise exception 'Calculator output % references an unavailable catalogue item',v_key;
        end if;
      end if;

      if v_output ? 'knowledge_version_refs' then
        if jsonb_typeof(v_output->'knowledge_version_refs') is distinct from 'array' then
          raise exception 'Knowledge version references for % must be an array',v_key;
        end if;
        for v_knowledge_ref in select value from jsonb_array_elements(v_output->'knowledge_version_refs') loop
          if jsonb_typeof(v_knowledge_ref) is distinct from 'string' then raise exception 'Knowledge version references must be UUID strings'; end if;
          if not exists (select 1 from public.estimation_knowledge_versions kv
             join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
             where kv.id=(v_knowledge_ref #>> '{}')::uuid and kv.company_id=v_company_id
               and (ki.service_id is null or ki.service_id=v_service_id)) then
            raise exception 'Calculator output % references technical knowledge outside this service/company',v_key;
          end if;
        end loop;
      end if;

      if not (v_output ? 'formula') then raise exception 'Calculator output % has no formula',v_key; end if;
      perform public.estimation_validate_formula_tree(v_output->'formula',0);
      v_result := public.estimation_eval_formula_node(v_output->'formula',p_input_values,0);
      if jsonb_typeof(v_result) is distinct from 'number' then
        raise exception 'Calculator output % must evaluate to a numeric quantity',v_key;
      end if;
      v_quantity := (v_result #>> '{}')::numeric;
      if v_quantity < 0 then raise exception 'Calculator output % cannot be negative',v_key; end if;
      v_actual := v_actual || jsonb_build_array(jsonb_build_object(
        'key',v_key,'label',v_label,'output_type',v_type,'unit',v_unit,
        'quantity',v_quantity,'catalog_item_id',nullif(v_output->>'catalog_item_id','')
      ));
    end loop;

    if p_expected_outputs is not null then
      if jsonb_typeof(p_expected_outputs) is distinct from 'object'
         or (select count(*) from jsonb_object_keys(p_expected_outputs)) <> jsonb_array_length(v_outputs) then
        raise exception 'Expected outputs must be an object with one numeric value for every output key';
      end if;
      v_passed := true;
      for v_output in select value from jsonb_array_elements(v_actual) loop
        v_expected_key := v_output->>'key';
        if not (p_expected_outputs ? v_expected_key)
           or jsonb_typeof(p_expected_outputs->v_expected_key) is distinct from 'number' then
          raise exception 'Expected output % is missing or is not numeric',v_expected_key;
        end if;
        if abs((v_output->>'quantity')::numeric - (p_expected_outputs->>v_expected_key)::numeric) > p_tolerance then
          v_passed := false;
        end if;
      end loop;
    end if;
  exception when others then
    v_error := sqlerrm;
    v_passed := false;
  end;

  insert into public.estimation_calculator_test_runs(
    company_id,calculator_version_id,test_name,environment,input_snapshot,
    expected_outputs,actual_outputs,passed,error_message,run_by
  ) values (
    v_company_id,p_calculator_version_id,trim(p_test_name),'sandbox',
    coalesce(p_input_values,'{}'::jsonb),p_expected_outputs,v_actual,
    v_passed,v_error,auth.uid()
  ) returning id into v_run_id;

  return jsonb_build_object(
    'test_run_id',v_run_id,'passed',v_passed,
    'outputs',v_actual,'error_message',v_error
  );
end;
$$;

revoke all on function public.estimation_run_calculator_test(uuid,text,jsonb,jsonb,numeric) from public, anon;
grant execute on function public.estimation_run_calculator_test(uuid,text,jsonb,jsonb,numeric) to authenticated;

-- Production submission is blocked until every output has valid technical evidence,
-- linked standards are approved/non-demo, and a full passing output test exists.
create or replace function public.estimation_submit_calculator_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_calculator_id uuid;
  v_service_id uuid;
  v_demo_only boolean;
  v_evidence jsonb;
  v_outputs jsonb;
  v_output jsonb;
  v_ref jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit calculator configurations';
  end if;

  select v.company_id,v.calculator_id,c.service_id,v.demo_only,v.evidence_refs,v.outputs
    into v_company_id,v_calculator_id,v_service_id,v_demo_only,v_evidence,v_outputs
  from public.estimation_calculator_versions v
  join public.estimation_calculators c on c.id=v.calculator_id and c.company_id=v.company_id
  where v.id=p_version_id and v.status in ('draft','testing','rejected');

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Calculator version was not found or is outside your company access';
  end if;
  if v_demo_only then raise exception 'Demonstration-only calculator versions cannot be submitted for production approval'; end if;
  if jsonb_array_length(coalesce(v_evidence,'[]'::jsonb)) = 0 then
    raise exception 'Production calculator versions require technical evidence references';
  end if;
  if jsonb_typeof(v_outputs) is distinct from 'array' or jsonb_array_length(v_outputs) = 0 then
    raise exception 'A calculator must define at least one output before submission';
  end if;
  if not exists (
    select 1 from public.estimation_calculator_test_runs
    where calculator_version_id=p_version_id and passed=true
  ) then raise exception 'A production calculator needs at least one passing full-output sandbox test'; end if;

  for v_output in select value from jsonb_array_elements(v_outputs) loop
    perform public.estimation_validate_formula_tree(v_output->'formula',0);
    if coalesce(v_output->>'catalog_item_id','') not in ('','null')
       and not exists (select 1 from public.estimation_catalog_items ci
          where ci.id=(v_output->>'catalog_item_id')::uuid and ci.company_id=v_company_id and ci.is_active=true) then
      raise exception 'Calculator output references a catalogue item that is not active in this company';
    end if;
    for v_ref in select value from jsonb_array_elements(coalesce(v_output->'knowledge_version_refs','[]'::jsonb)) loop
      if not exists (
        select 1 from public.estimation_knowledge_versions kv
        join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
        where kv.id=(v_ref #>> '{}')::uuid and kv.company_id=v_company_id
          and kv.status='approved' and kv.demo_only=false and ki.is_active=true
          and (ki.service_id is null or ki.service_id=v_service_id)
      ) then raise exception 'Every linked technical standard must be approved, active and non-demonstration'; end if;
    end loop;
  end loop;

  perform set_config('app.estimation_submission','true',true);
  update public.estimation_calculator_versions
  set status='pending_approval',submitted_by=auth.uid(),submitted_at=now()
  where id=p_version_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'calculator_version',p_version_id,'submitted',auth.uid());
end;
$$;

revoke all on function public.estimation_submit_calculator_version(uuid) from public, anon;
grant execute on function public.estimation_submit_calculator_version(uuid) to authenticated;

create or replace function public.estimation_approve_calculator_version(p_version_id uuid,p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_calculator_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve calculator configurations';
  end if;
  select v.company_id,v.calculator_id into v_company_id,v_calculator_id
  from public.estimation_calculator_versions v
  where v.id=p_version_id and v.status='pending_approval' and v.demo_only=false;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Submitted calculator version was not found or is outside your company access';
  end if;

  perform set_config('app.estimation_approval','true',true);
  update public.estimation_calculator_versions
  set status='approved',approved_by=auth.uid(),approved_at=now(),
      approval_notes=nullif(trim(coalesce(p_notes,'')),'')
  where id=p_version_id;
  update public.estimation_calculators
  set active_version_id=p_version_id,updated_at=now()
  where id=v_calculator_id and company_id=v_company_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'calculator_version',p_version_id,'approved',p_notes,auth.uid());
end;
$$;

revoke all on function public.estimation_approve_calculator_version(uuid,text) from public, anon;
grant execute on function public.estimation_approve_calculator_version(uuid,text) to authenticated;

-- Seed one calculator profile shell for every service group and leaf service.
-- Profiles have no versions or invented operational rules; technical teams configure those.
insert into public.estimation_calculators(
  company_id,service_id,calculator_code,name,calculator_type,description
)
select
  s.company_id,
  s.id,
  'CALC-' || s.service_code,
  s.name || ' calculator',
  case
    when s.service_code='CAT-PAINTING' or p.service_code='CAT-PAINTING' then 'painting'
    when s.service_code='CAT-POP-CEILINGS' or p.service_code='CAT-POP-CEILINGS'
      or s.service_code in ('SVC-DRYWALL-GYPSUM-PARTITIONS','SVC-SUSPENDED-GRID-TILE-CEILING') then 'ceiling_pop'
    when s.service_code='CAT-FURNITURE-WOODWORK' or p.service_code='CAT-FURNITURE-WOODWORK'
      or s.service_code in ('SVC-UPHOLSTERY-PADDED-PANELS','SVC-DOOR-INSTALLATION') then 'furniture'
    else 'generic'
  end,
  'V4 calculator profile shell. Add service-specific inputs, output formulas, technical evidence and approved knowledge before operational use.'
from public.estimation_services s
left join public.estimation_services p on p.id=s.parent_service_id and p.company_id=s.company_id
where s.company_id=(select id from public.companies where slug='davejoe-interiors')
on conflict(company_id,calculator_code) do nothing;

comment on table public.estimation_calculators is 'Stable V4 calculator identities for each estimation service. Service-specific rules are versioned.';
comment on table public.estimation_calculator_versions is 'Versioned multi-output safe calculator definitions. Approved versions are immutable.';
comment on table public.estimation_calculator_test_runs is 'Append-only server-side sandbox run history for multi-output service calculators.';
