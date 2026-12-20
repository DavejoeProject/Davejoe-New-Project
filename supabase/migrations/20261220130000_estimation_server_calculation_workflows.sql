-- Server-authoritative calculation and test workflows.
-- Clients submit inputs; approved formulas and their technical references are evaluated
-- and snapshotted inside Postgres. The browser is never the source of truth for totals.

create or replace function public.estimation_eval_formula_node(
  p_node jsonb,
  p_inputs jsonb,
  p_depth integer
)
returns jsonb
language plpgsql
immutable
security definer
set search_path = public, pg_temp
as $$
declare
  v_op text;
  v_key text;
  v_value jsonb;
  v_left jsonb;
  v_right jsonb;
  v_condition jsonb;
  v_numeric numeric;
  v_acc numeric;
  v_first boolean := true;
  v_count integer := 0;
  v_precision integer;
  v_arg jsonb;
begin
  if p_depth > 32 then
    raise exception 'Formula exceeds the maximum nesting depth';
  end if;
  if p_node is null or jsonb_typeof(p_node) <> 'object' then
    raise exception 'Invalid formula node';
  end if;

  v_op := p_node->>'op';

  if v_op = 'const' then
    if not (p_node ? 'value') then raise exception 'Constant node requires a value'; end if;
    return p_node->'value';
  elsif v_op = 'input' then
    v_key := p_node->>'key';
    if coalesce(v_key,'') = '' then raise exception 'Input node requires a key'; end if;
    if p_inputs is null or jsonb_typeof(p_inputs) <> 'object' or not (p_inputs ? v_key) then
      raise exception 'Missing formula input: %', v_key;
    end if;
    return p_inputs->v_key;
  elsif v_op in ('add','subtract','multiply','divide','min','max') then
    if jsonb_typeof(p_node->'args') <> 'array' then
      raise exception 'Formula operator % requires an args array', v_op;
    end if;
    v_count := jsonb_array_length(p_node->'args');
    if v_count < 1 or v_count > 100 then
      raise exception 'Formula operator % has an invalid argument count', v_op;
    end if;
    if v_op in ('subtract','divide') and v_count < 2 then
      raise exception 'Formula operator % requires at least two arguments', v_op;
    end if;

    if v_op = 'add' then v_acc := 0;
    elsif v_op = 'multiply' then v_acc := 1;
    else v_acc := null;
    end if;

    for v_arg in select value from jsonb_array_elements(p_node->'args') loop
      v_value := public.estimation_eval_formula_node(v_arg,p_inputs,p_depth+1);
      if jsonb_typeof(v_value) <> 'number' then
        raise exception 'Formula operator % requires numeric operands', v_op;
      end if;
      v_numeric := (v_value #>> '{}')::numeric;

      if v_op = 'add' then
        v_acc := v_acc + v_numeric;
      elsif v_op = 'multiply' then
        v_acc := v_acc * v_numeric;
      elsif v_first then
        v_acc := v_numeric;
      elsif v_op = 'subtract' then
        v_acc := v_acc - v_numeric;
      elsif v_op = 'divide' then
        if v_numeric = 0 then raise exception 'Division by zero is not allowed'; end if;
        v_acc := v_acc / v_numeric;
      elsif v_op = 'min' then
        v_acc := least(v_acc,v_numeric);
      elsif v_op = 'max' then
        v_acc := greatest(v_acc,v_numeric);
      end if;
      v_first := false;
    end loop;
    return to_jsonb(v_acc);

  elsif v_op in ('ceil','floor','abs','round') then
    v_value := public.estimation_eval_formula_node(p_node->'arg',p_inputs,p_depth+1);
    if jsonb_typeof(v_value) <> 'number' then
      raise exception 'Formula operator % requires a numeric operand', v_op;
    end if;
    v_numeric := (v_value #>> '{}')::numeric;
    if v_op = 'ceil' then return to_jsonb(ceil(v_numeric)); end if;
    if v_op = 'floor' then return to_jsonb(floor(v_numeric)); end if;
    if v_op = 'abs' then return to_jsonb(abs(v_numeric)); end if;
    v_precision := coalesce((p_node->>'precision')::integer,0);
    if v_precision < 0 or v_precision > 8 then
      raise exception 'Round precision must be between 0 and 8';
    end if;
    return to_jsonb(round(v_numeric,v_precision));

  elsif v_op = 'if' then
    v_condition := public.estimation_eval_formula_node(p_node->'condition',p_inputs,p_depth+1);
    if jsonb_typeof(v_condition) <> 'boolean' then
      raise exception 'If condition must evaluate to boolean';
    end if;
    if v_condition = 'true'::jsonb then
      return public.estimation_eval_formula_node(p_node->'then',p_inputs,p_depth+1);
    end if;
    return public.estimation_eval_formula_node(p_node->'else',p_inputs,p_depth+1);

  elsif v_op in ('gt','gte','lt','lte','eq','neq') then
    v_left := public.estimation_eval_formula_node(p_node->'left',p_inputs,p_depth+1);
    v_right := public.estimation_eval_formula_node(p_node->'right',p_inputs,p_depth+1);
    if v_op = 'eq' then return to_jsonb(v_left = v_right); end if;
    if v_op = 'neq' then return to_jsonb(v_left <> v_right); end if;
    if jsonb_typeof(v_left) <> 'number' or jsonb_typeof(v_right) <> 'number' then
      raise exception 'Comparison operator % requires numeric operands', v_op;
    end if;
    if v_op = 'gt' then return to_jsonb((v_left #>> '{}')::numeric > (v_right #>> '{}')::numeric); end if;
    if v_op = 'gte' then return to_jsonb((v_left #>> '{}')::numeric >= (v_right #>> '{}')::numeric); end if;
    if v_op = 'lt' then return to_jsonb((v_left #>> '{}')::numeric < (v_right #>> '{}')::numeric); end if;
    return to_jsonb((v_left #>> '{}')::numeric <= (v_right #>> '{}')::numeric);
  end if;

  raise exception 'Unsupported formula operator: %', coalesce(v_op,'(missing)');
end;
$$;

revoke all on function public.estimation_eval_formula_node(jsonb,jsonb,integer) from public;
grant execute on function public.estimation_eval_formula_node(jsonb,jsonb,integer) to service_role;

create or replace function public.estimation_validate_formula_inputs(
  p_schema jsonb,
  p_inputs jsonb
)
returns void
language plpgsql
immutable
security definer
set search_path = public, pg_temp
as $$
declare
  v_spec jsonb;
  v_key text;
  v_type text;
  v_value jsonb;
  v_min numeric;
  v_max numeric;
begin
  if jsonb_typeof(p_schema) is distinct from 'array' then
    raise exception 'Formula input schema must be a JSON array';
  end if;
  if jsonb_typeof(p_inputs) is distinct from 'object' then
    raise exception 'Formula inputs must be a JSON object';
  end if;

  for v_spec in select value from jsonb_array_elements(p_schema) loop
    if jsonb_typeof(v_spec) <> 'object' then
      raise exception 'Each formula input schema entry must be an object';
    end if;
    v_key := v_spec->>'key';
    v_type := v_spec->>'type';
    if coalesce(v_key,'') = '' then
      raise exception 'Every formula input schema entry requires a key';
    end if;
    if v_type not in ('number','string','boolean') then
      raise exception 'Unsupported input type for %', v_key;
    end if;

    if not (p_inputs ? v_key) then
      if coalesce((v_spec->>'required')::boolean,false) then
        raise exception 'Required formula input is missing: %', v_key;
      end if;
      continue;
    end if;

    v_value := p_inputs->v_key;
    if jsonb_typeof(v_value) is distinct from v_type then
      raise exception 'Formula input % must have type %',v_key,v_type;
    end if;

    if v_type = 'number' then
      if v_spec ? 'min' then
        v_min := (v_spec->>'min')::numeric;
        if (v_value #>> '{}')::numeric < v_min then
          raise exception 'Formula input % is below its permitted minimum',v_key;
        end if;
      end if;
      if v_spec ? 'max' then
        v_max := (v_spec->>'max')::numeric;
        if (v_value #>> '{}')::numeric > v_max then
          raise exception 'Formula input % exceeds its permitted maximum',v_key;
        end if;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.estimation_validate_formula_inputs(jsonb,jsonb) from public;
grant execute on function public.estimation_validate_formula_inputs(jsonb,jsonb) to service_role;

create or replace function public.estimation_run_formula_test(
  p_formula_version_id uuid,
  p_test_name text,
  p_input_values jsonb,
  p_expected_result numeric default null,
  p_tolerance numeric default 0.0001
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_definition jsonb;
  v_input_schema jsonb;
  v_actual numeric;
  v_passed boolean := false;
  v_error text;
  v_result jsonb;
  v_case_id uuid;
  v_run_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.test') then
    raise exception 'You are not authorised to run estimation tests';
  end if;
  if jsonb_typeof(p_input_values) is distinct from 'object' or octet_length(p_input_values::text) > 65536 then
    raise exception 'Test inputs must be a JSON object no larger than 64 KB';
  end if;
  if p_tolerance is null or p_tolerance < 0 then
    raise exception 'Test tolerance must be zero or greater';
  end if;

  select company_id,formula_definition,input_schema
    into v_company_id,v_definition,v_input_schema
  from public.estimation_formula_versions
  where id=p_formula_version_id
    and status in ('draft','testing','pending_approval','approved');

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Formula version was not found or is outside your company access';
  end if;

  begin
    perform public.estimation_validate_formula_inputs(v_input_schema,p_input_values);
    perform public.estimation_validate_formula_inputs(v_input_schema,p_input_values);
  v_result := public.estimation_eval_formula_node(v_definition,p_input_values,0);
    if jsonb_typeof(v_result) <> 'number' then
      raise exception 'Formula must return a numeric quantity to be used in a test';
    end if;
    v_actual := (v_result #>> '{}')::numeric;
    v_passed := case
      when p_expected_result is null then false
      else abs(v_actual-p_expected_result) <= p_tolerance
    end;
  exception when others then
    v_error := sqlerrm;
    v_actual := null;
    v_passed := false;
  end;

  insert into public.estimation_formula_test_cases(
    company_id,formula_version_id,name,input_values,expected_result,tolerance,created_by
  ) values (
    v_company_id,p_formula_version_id,
    coalesce(nullif(trim(p_test_name),''),'Sandbox test'),
    p_input_values,p_expected_result,p_tolerance,auth.uid()
  ) returning id into v_case_id;

  insert into public.estimation_formula_test_runs(
    company_id,formula_version_id,test_case_id,environment,input_snapshot,
    actual_result,expected_result,passed,error_message,run_by
  ) values (
    v_company_id,p_formula_version_id,v_case_id,'sandbox',p_input_values,
    v_actual,p_expected_result,v_passed,v_error,auth.uid()
  ) returning id into v_run_id;

  if exists (
    select 1 from public.estimation_formula_versions
    where id=p_formula_version_id and status='draft'
  ) then
    update public.estimation_formula_versions
    set status='testing'
    where id=p_formula_version_id;
  end if;

  return jsonb_build_object(
    'test_case_id',v_case_id,
    'test_run_id',v_run_id,
    'actual_result',v_actual,
    'expected_result',p_expected_result,
    'passed',v_passed,
    'error_message',v_error
  );
end;
$$;

revoke all on function public.estimation_run_formula_test(uuid,text,jsonb,numeric,numeric) from public;
grant execute on function public.estimation_run_formula_test(uuid,text,jsonb,numeric,numeric) to authenticated;

create or replace function public.estimation_create_estimate(
  p_formula_version_id uuid,
  p_input_values jsonb,
  p_client_name text default null,
  p_project_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_formula_id uuid;
  v_formula_code text;
  v_formula_name text;
  v_service_id uuid;
  v_service_name text;
  v_service_unit text;
  v_version_number integer;
  v_definition jsonb;
  v_input_schema jsonb;
  v_knowledge_refs jsonb;
  v_output_unit text;
  v_formula_status text;
  v_formula_demo boolean;
  v_technical_snapshot jsonb := '[]'::jsonb;
  v_reference_count integer := 0;
  v_found_count integer := 0;
  v_demo_only boolean := true;
  v_result jsonb;
  v_quantity numeric;
  v_estimate_id uuid;
  v_estimate_ref text;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.create') then
    raise exception 'You are not authorised to create estimates';
  end if;
  if jsonb_typeof(p_input_values) <> 'object' or octet_length(p_input_values::text) > 65536 then
    raise exception 'Estimate inputs must be a JSON object no larger than 64 KB';
  end if;

  select
    fv.company_id,fv.formula_id,f.formula_code,f.name,f.service_id,
    s.name,s.unit_of_measure,fv.version_number,fv.formula_definition,
    fv.input_schema,fv.knowledge_version_refs,fv.output_unit,fv.status,fv.demo_only
  into
    v_company_id,v_formula_id,v_formula_code,v_formula_name,v_service_id,
    v_service_name,v_service_unit,v_version_number,v_definition,
    v_input_schema,v_knowledge_refs,v_output_unit,v_formula_status,v_formula_demo
  from public.estimation_formula_versions fv
  join public.estimation_formulas f on f.id=fv.formula_id and f.company_id=fv.company_id
  join public.estimation_services s on s.id=f.service_id and s.company_id=fv.company_id
  where fv.id=p_formula_version_id
    and fv.status in ('draft','testing','approved')
    and f.is_active=true
    and s.is_active=true;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Formula version or its service was not found or is outside your company access';
  end if;

  v_result := public.estimation_eval_formula_node(v_definition,p_input_values,0);
  if jsonb_typeof(v_result) <> 'number' then
    raise exception 'Estimation formula must return a numeric quantity';
  end if;
  v_quantity := (v_result #>> '{}')::numeric;

  if jsonb_typeof(v_knowledge_refs) <> 'array' then
    raise exception 'Formula technical reference list must be a JSON array';
  end if;
  v_reference_count := jsonb_array_length(v_knowledge_refs);

  select count(*)
    into v_found_count
  from public.estimation_knowledge_versions kv
  join public.estimation_knowledge_items ki
    on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
  where kv.id in (
    select value::uuid from jsonb_array_elements_text(v_knowledge_refs)
  )
    and kv.company_id=v_company_id
    and ki.is_active=true;

  if v_found_count <> v_reference_count then
    raise exception 'One or more linked technical standards are missing, inactive or outside your company';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'knowledge_item_id',ki.id,
    'knowledge_code',ki.knowledge_code,
    'name',ki.name,
    'knowledge_type',ki.knowledge_type,
    'version_id',kv.id,
    'version_number',kv.version_number,
    'definition',kv.definition,
    'evidence_refs',kv.evidence_refs,
    'status',kv.status,
    'demo_only',kv.demo_only
  ) order by ki.knowledge_code),'[]'::jsonb)
  into v_technical_snapshot
  from public.estimation_knowledge_versions kv
  join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id
  where kv.id in (
    select value::uuid from jsonb_array_elements_text(v_knowledge_refs)
  )
    and kv.company_id=v_company_id;

  v_demo_only := (
    v_formula_demo
    or v_formula_status <> 'approved'
    or exists (
      select 1
      from public.estimation_knowledge_versions kv
      where kv.id in (
        select value::uuid from jsonb_array_elements_text(v_knowledge_refs)
      )
        and (kv.status <> 'approved' or kv.demo_only=true)
    )
  );

  v_estimate_ref := 'EST-' || to_char(now(),'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));

  insert into public.estimation_estimates(
    company_id,estimate_ref,revision_number,client_name,project_name,currency,
    status,line_items_snapshot,input_snapshot,formula_snapshot,technical_snapshot,
    demo_only,created_by
  ) values (
    v_company_id,v_estimate_ref,1,nullif(trim(p_client_name),''),nullif(trim(p_project_name),''),
    'NGN','draft',
    jsonb_build_array(jsonb_build_object(
      'service_id',v_service_id,
      'service_name',v_service_name,
      'formula_id',v_formula_id,
      'formula_code',v_formula_code,
      'formula_name',v_formula_name,
      'formula_version_id',p_formula_version_id,
      'formula_version_number',v_version_number,
      'input_values',p_input_values,
      'calculated_quantity',v_quantity,
      'unit_of_measure',coalesce(v_output_unit,v_service_unit)
    )),
    p_input_values,
    jsonb_build_array(jsonb_build_object(
      'formula_id',v_formula_id,
      'formula_code',v_formula_code,
      'formula_name',v_formula_name,
      'formula_version_id',p_formula_version_id,
      'formula_version_number',v_version_number,
      'definition',v_definition,
      'input_schema',v_input_schema,
      'knowledge_version_refs',v_knowledge_refs,
      'output_unit',v_output_unit
    )),
    v_technical_snapshot,
    v_demo_only,
    auth.uid()
  ) returning id into v_estimate_id;

  return jsonb_build_object(
    'id',v_estimate_id,
    'estimate_ref',v_estimate_ref,
    'calculated_quantity',v_quantity,
    'unit_of_measure',coalesce(v_output_unit,v_service_unit),
    'demo_only',v_demo_only
  );
end;
$$;

revoke all on function public.estimation_create_estimate(uuid,jsonb,text,text) from public;
grant execute on function public.estimation_create_estimate(uuid,jsonb,text,text) to authenticated;

-- Only the server-authoritative RPCs may insert test runs/cases or commercial estimates.
revoke insert, update, delete on public.estimation_formula_test_runs from anon, authenticated;
revoke insert, update, delete on public.estimation_formula_test_cases from anon, authenticated;
revoke insert, update, delete on public.estimation_estimates from anon, authenticated;

-- A demo-only estimate cannot enter the approval queue.
create or replace function public.estimation_submit_estimate(p_estimate_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_demo_only boolean;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit estimates';
  end if;
  select company_id,demo_only into v_company_id,v_demo_only
  from public.estimation_estimates
  where id=p_estimate_id and status in ('draft','rejected');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Draft estimate was not found or is outside your company access';
  end if;
  if v_demo_only then
    raise exception 'Demo-only estimates cannot be submitted for operational approval. Replace provisional technical standards first.';
  end if;
  update public.estimation_estimates
  set status='pending_approval',submitted_at=now()
  where id=p_estimate_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'submitted',auth.uid());
end;
$$;

revoke all on function public.estimation_submit_estimate(uuid) from public;
grant execute on function public.estimation_submit_estimate(uuid) to authenticated;
