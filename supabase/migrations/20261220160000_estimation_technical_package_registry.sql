-- Additive extension of V4 estimation configuration: R1 package provenance,
-- independent technical validation, sandbox service-schema calculation and release gates.
alter table public.estimation_knowledge_versions
  add column if not exists package_code text,
  add column if not exists package_revision text,
  add column if not exists source_class text not null default 'prototype',
  add column if not exists source_metadata jsonb not null default '{}'::jsonb,
  add column if not exists validation_status text not null default 'pending_validation',
  add column if not exists validated_by uuid references auth.users(id) on delete set null,
  add column if not exists validated_at timestamptz,
  add column if not exists validation_notes text;
alter table public.estimation_knowledge_versions drop constraint if exists estimation_knowledge_versions_source_class_check;
alter table public.estimation_knowledge_versions add constraint estimation_knowledge_versions_source_class_check check(source_class in ('ceo','manufacturer','site_trial','assumption','prototype','mixed'));
alter table public.estimation_knowledge_versions drop constraint if exists estimation_knowledge_versions_validation_status_check;
alter table public.estimation_knowledge_versions add constraint estimation_knowledge_versions_validation_status_check check(validation_status in ('pending_validation','validated','rejected','superseded'));
alter table public.estimation_knowledge_versions drop constraint if exists estimation_knowledge_versions_source_metadata_object_check;
alter table public.estimation_knowledge_versions add constraint estimation_knowledge_versions_source_metadata_object_check check(jsonb_typeof(source_metadata)='object');

alter table public.estimation_formula_versions
  add column if not exists package_code text,
  add column if not exists package_revision text,
  add column if not exists source_class text not null default 'prototype',
  add column if not exists source_metadata jsonb not null default '{}'::jsonb,
  add column if not exists validation_status text not null default 'pending_validation',
  add column if not exists validated_by uuid references auth.users(id) on delete set null,
  add column if not exists validated_at timestamptz,
  add column if not exists validation_notes text;
alter table public.estimation_formula_versions drop constraint if exists estimation_formula_versions_source_class_check;
alter table public.estimation_formula_versions add constraint estimation_formula_versions_source_class_check check(source_class in ('ceo','manufacturer','site_trial','assumption','prototype','mixed'));
alter table public.estimation_formula_versions drop constraint if exists estimation_formula_versions_validation_status_check;
alter table public.estimation_formula_versions add constraint estimation_formula_versions_validation_status_check check(validation_status in ('pending_validation','validated','rejected','superseded'));
alter table public.estimation_formula_versions drop constraint if exists estimation_formula_versions_source_metadata_object_check;
alter table public.estimation_formula_versions add constraint estimation_formula_versions_source_metadata_object_check check(jsonb_typeof(source_metadata)='object');

create index if not exists estimation_knowledge_versions_package_idx on public.estimation_knowledge_versions(company_id,package_code,package_revision,created_at desc);
create index if not exists estimation_formula_versions_package_idx on public.estimation_formula_versions(company_id,package_code,package_revision,created_at desc);
create index if not exists estimation_knowledge_versions_validation_idx on public.estimation_knowledge_versions(company_id,validation_status,status);
create index if not exists estimation_formula_versions_validation_idx on public.estimation_formula_versions(company_id,validation_status,status);

create or replace function public.estimation_guard_technical_validation()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if tg_op='INSERT' and new.validation_status='validated'
     and current_user <> pg_get_userbyid((select proowner from pg_proc where oid='public.estimation_validate_knowledge_version(uuid,text)'::regprocedure)) then
    raise exception 'Technical validation must use the authorised workflow';
  end if;
  if tg_op='UPDATE' then
    if new.validation_status='validated' and old.validation_status is distinct from 'validated'
       and current_user <> pg_get_userbyid((select proowner from pg_proc where oid='public.estimation_validate_knowledge_version(uuid,text)'::regprocedure)) then
      raise exception 'Technical validation must use the authorised workflow';
    end if;
    if old.validation_status='validated' and (
      new.definition is distinct from old.definition or new.input_schema is distinct from old.input_schema or
      new.evidence_refs is distinct from old.evidence_refs or new.technical_notes is distinct from old.technical_notes or
      new.package_code is distinct from old.package_code or new.package_revision is distinct from old.package_revision or
      new.source_class is distinct from old.source_class or new.source_metadata is distinct from old.source_metadata or
      new.demo_only is distinct from old.demo_only
    ) then
      new.validation_status:='pending_validation';new.validated_by:=null;new.validated_at:=null;new.validation_notes:=null;
    end if;
  end if;
  return new;
end; $$;
create or replace function public.estimation_guard_formula_validation()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if tg_op='INSERT' and new.validation_status='validated'
     and current_user <> pg_get_userbyid((select proowner from pg_proc where oid='public.estimation_validate_formula_version(uuid,text)'::regprocedure)) then
    raise exception 'Technical validation must use the authorised workflow';
  end if;
  if tg_op='UPDATE' then
    if new.validation_status='validated' and old.validation_status is distinct from 'validated'
       and current_user <> pg_get_userbyid((select proowner from pg_proc where oid='public.estimation_validate_formula_version(uuid,text)'::regprocedure)) then
      raise exception 'Technical validation must use the authorised workflow';
    end if;
    if old.validation_status='validated' and (
      new.formula_definition is distinct from old.formula_definition or new.input_schema is distinct from old.input_schema or
      new.knowledge_version_refs is distinct from old.knowledge_version_refs or new.output_unit is distinct from old.output_unit or
      new.formula_notes is distinct from old.formula_notes or new.package_code is distinct from old.package_code or
      new.package_revision is distinct from old.package_revision or new.source_class is distinct from old.source_class or
      new.source_metadata is distinct from old.source_metadata or new.demo_only is distinct from old.demo_only
    ) then
      new.validation_status:='pending_validation';new.validated_by:=null;new.validated_at:=null;new.validation_notes:=null;
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists estimation_knowledge_version_validation_guard on public.estimation_knowledge_versions;
create trigger estimation_knowledge_version_validation_guard before insert or update on public.estimation_knowledge_versions for each row execute function public.estimation_guard_technical_validation();
drop trigger if exists estimation_formula_version_validation_guard on public.estimation_formula_versions;
create trigger estimation_formula_version_validation_guard before insert or update on public.estimation_formula_versions for each row execute function public.estimation_guard_formula_validation();

insert into public.permissions(code,name,description,module,action)
select 'estimation.technical_validate','Validate Technical Standards','Validate technical source, applicability and calculation assumptions before Management approval','estimation','technical_validate'
where not exists(select 1 from public.permissions where code='estimation.technical_validate');
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p on p.code='estimation.technical_validate'
where r.slug='technical' and not exists(select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id);

create or replace function public.estimation_validate_knowledge_version(p_version_id uuid,p_notes text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_status text;v_demo boolean;v_evidence jsonb;v_meta jsonb;v_definition jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.technical_validate') then raise exception 'Not authorised to technically validate knowledge'; end if;
  select company_id,status,demo_only,evidence_refs,source_metadata,definition into v_company_id,v_status,v_demo,v_evidence,v_meta,v_definition
  from public.estimation_knowledge_versions where id=p_version_id for update;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Knowledge version not found or outside company access'; end if;
  if v_status not in ('draft','testing') then raise exception 'Only draft/testing knowledge may be validated'; end if;
  if v_demo then raise exception 'Demonstration-only knowledge cannot be commercially validated'; end if;
  if v_definition->>'record_type'='service_schema' and v_definition->>'technicalStatus'='future_package_pending' then
    raise exception 'This service schema is awaiting its future technical knowledge package';
  end if;
  if v_definition->>'record_type'='service_schema' and v_definition->>'technicalStatus' is distinct from 'validated' then
    raise exception 'Update the service technical status to validated only after evidence-based service-level review';
  end if;
  if v_definition->>'record_type'='service_schema' and not exists(
    select 1 from public.estimation_technical_test_runs where knowledge_version_id=p_version_id and passed=true
  ) then raise exception 'At least one passing server-side service schema sandbox run is required'; end if;
  if jsonb_typeof(coalesce(v_evidence,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(v_evidence,'[]'::jsonb))=0 then raise exception 'Source or field evidence is required'; end if;
  if jsonb_typeof(coalesce(v_meta,'{}'::jsonb))<>'object' or v_meta='{}'::jsonb then raise exception 'Source provenance metadata is required'; end if;
  if coalesce(length(trim(p_notes)),0)<12 then raise exception 'Detailed technical validation notes are required'; end if;
  update public.estimation_knowledge_versions set validation_status='validated',validated_by=auth.uid(),validated_at=now(),validation_notes=trim(p_notes) where id=p_version_id;
end; $$;

create or replace function public.estimation_validate_formula_version(p_version_id uuid,p_notes text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_status text;v_demo boolean;v_refs jsonb;v_meta jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.technical_validate') then raise exception 'Not authorised to technically validate formulas'; end if;
  select company_id,status,demo_only,knowledge_version_refs,source_metadata into v_company_id,v_status,v_demo,v_refs,v_meta
  from public.estimation_formula_versions where id=p_version_id for update;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Formula version not found or outside company access'; end if;
  if v_status not in ('draft','testing') then raise exception 'Only draft/testing formulas may be validated'; end if;
  if v_demo then raise exception 'Demonstration-only formulas cannot be commercially validated'; end if;
  if jsonb_typeof(coalesce(v_refs,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(v_refs,'[]'::jsonb))=0 then raise exception 'A production formula must reference approved technical standards'; end if;
  if exists(select 1 from jsonb_array_elements_text(v_refs) ref(version_id)
    left join public.estimation_knowledge_versions kv on kv.id=ref.version_id::uuid
    where kv.id is null or kv.company_id<>v_company_id or kv.status<>'approved' or kv.demo_only or kv.validation_status<>'validated') then
    raise exception 'All referenced knowledge must be approved, validated and company scoped';
  end if;
  if not exists(select 1 from public.estimation_formula_test_runs where formula_version_id=p_version_id and passed=true) then raise exception 'A passing sandbox test is required'; end if;
  if jsonb_typeof(coalesce(v_meta,'{}'::jsonb))<>'object' or v_meta='{}'::jsonb then raise exception 'Formula source provenance metadata is required'; end if;
  if coalesce(length(trim(p_notes)),0)<12 then raise exception 'Detailed technical validation notes are required'; end if;
  perform set_config('app.estimation_validation','true',true);
  update public.estimation_formula_versions set validation_status='validated',validated_by=auth.uid(),validated_at=now(),validation_notes=trim(p_notes) where id=p_version_id;
end; $$;

create or replace function public.estimation_submit_knowledge_version(p_version_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_demo boolean;v_validation text;v_evidence jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then raise exception 'Not authorised to submit knowledge'; end if;
  select company_id,demo_only,validation_status,evidence_refs into v_company_id,v_demo,v_validation,v_evidence
  from public.estimation_knowledge_versions where id=p_version_id and status in ('draft','testing');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Knowledge version not found or outside company access'; end if;
  if v_demo or v_validation<>'validated' or jsonb_array_length(coalesce(v_evidence,'[]'::jsonb))=0 then raise exception 'Only non-demo, source-backed, technically validated knowledge can be submitted'; end if;
  update public.estimation_knowledge_versions set status='pending_approval',submitted_by=auth.uid(),submitted_at=now() where id=p_version_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id) values(v_company_id,'knowledge_version',p_version_id,'submitted',auth.uid());
end; $$;

create or replace function public.estimation_submit_formula_version(p_version_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_demo boolean;v_validation text;v_refs jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then raise exception 'Not authorised to submit formula'; end if;
  select company_id,demo_only,validation_status,knowledge_version_refs into v_company_id,v_demo,v_validation,v_refs
  from public.estimation_formula_versions where id=p_version_id and status in ('draft','testing');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Formula version not found or outside company access'; end if;
  if v_demo or v_validation<>'validated' then raise exception 'Only non-demo, technically validated formulas can be submitted'; end if;
  if not exists(select 1 from public.estimation_formula_test_runs where formula_version_id=p_version_id and passed=true) then raise exception 'At least one passing sandbox test is required'; end if;
  if jsonb_typeof(coalesce(v_refs,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(v_refs,'[]'::jsonb))=0 then raise exception 'Formula knowledge references are required'; end if;
  if exists(select 1 from jsonb_array_elements_text(v_refs) ref(version_id) left join public.estimation_knowledge_versions kv on kv.id=ref.version_id::uuid
    where kv.id is null or kv.company_id<>v_company_id or kv.status<>'approved' or kv.demo_only or kv.validation_status<>'validated') then
    raise exception 'All formula knowledge references must be approved and validated';
  end if;
  update public.estimation_formula_versions set status='pending_approval',submitted_by=auth.uid(),submitted_at=now() where id=p_version_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id) values(v_company_id,'formula_version',p_version_id,'submitted',auth.uid());
end; $$;

create or replace function public.estimation_approve_knowledge_version(p_version_id uuid,p_notes text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_item_id uuid;v_validator uuid;v_demo boolean;v_validation text;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then raise exception 'Not authorised to approve knowledge'; end if;
  select company_id,knowledge_item_id,validated_by,demo_only,validation_status into v_company_id,v_item_id,v_validator,v_demo,v_validation
  from public.estimation_knowledge_versions where id=p_version_id and status='pending_approval' for update;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Pending knowledge version not found or outside company access'; end if;
  if v_demo or v_validation<>'validated' or v_validator is null then raise exception 'Only non-demo technically validated knowledge may be approved'; end if;
  if v_validator=auth.uid() then raise exception 'Technical validator and Management approver must be different users'; end if;
  perform set_config('app.estimation_approval','true',true);
  update public.estimation_knowledge_versions set status='approved',approved_by=auth.uid(),approved_at=now(),approval_notes=p_notes where id=p_version_id;
  update public.estimation_knowledge_items set current_approved_version_id=p_version_id,updated_at=now() where id=v_item_id and company_id=v_company_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id) values(v_company_id,'knowledge_version',p_version_id,'approved',p_notes,auth.uid());
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id) values(v_company_id,'knowledge_version',p_version_id,'published','Published as the active operational technical standard.',auth.uid());
end; $$;

create or replace function public.estimation_approve_formula_version(p_version_id uuid,p_notes text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_company_id uuid;v_formula_id uuid;v_validator uuid;v_demo boolean;v_validation text;v_refs jsonb;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then raise exception 'Not authorised to approve formula'; end if;
  select company_id,formula_id,validated_by,demo_only,validation_status,knowledge_version_refs into v_company_id,v_formula_id,v_validator,v_demo,v_validation,v_refs
  from public.estimation_formula_versions where id=p_version_id and status='pending_approval' for update;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Pending formula version not found or outside company access'; end if;
  if v_demo or v_validation<>'validated' or v_validator is null then raise exception 'Only non-demo technically validated formula may be approved'; end if;
  if v_validator=auth.uid() then raise exception 'Technical validator and Management approver must be different users'; end if;
  if jsonb_typeof(coalesce(v_refs,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(v_refs,'[]'::jsonb))=0 then raise exception 'Formula knowledge references are required'; end if;
  if exists(select 1 from jsonb_array_elements_text(v_refs) ref(version_id) left join public.estimation_knowledge_versions kv on kv.id=ref.version_id::uuid
    where kv.id is null or kv.company_id<>v_company_id or kv.status<>'approved' or kv.demo_only or kv.validation_status<>'validated') then raise exception 'Formula knowledge references are not approved and validated'; end if;
  perform set_config('app.estimation_approval','true',true);
  update public.estimation_formula_versions set status='approved',approved_by=auth.uid(),approved_at=now(),approval_notes=p_notes where id=p_version_id;
  update public.estimation_formulas set active_version_id=p_version_id,updated_at=now() where id=v_formula_id and company_id=v_company_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id) values(v_company_id,'formula_version',p_version_id,'approved',p_notes,auth.uid());
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id) values(v_company_id,'formula_version',p_version_id,'published','Published as the active operational formula version.',auth.uid());
end; $$;

create table if not exists public.estimation_technical_test_runs(
  id uuid primary key default gen_random_uuid(),company_id uuid not null references public.companies(id) on delete restrict,
  knowledge_version_id uuid not null references public.estimation_knowledge_versions(id) on delete restrict,
  input_snapshot jsonb not null check(jsonb_typeof(input_snapshot)='object'),
  output_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(output_snapshot)='object'),
  passed boolean not null,error_message text,run_by uuid references auth.users(id) on delete set null,run_at timestamptz not null default now()
);
alter table public.estimation_technical_test_runs enable row level security;
drop policy if exists estimation_technical_test_runs_select on public.estimation_technical_test_runs;
create policy estimation_technical_test_runs_select on public.estimation_technical_test_runs for select to authenticated
using(public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.view'));
revoke insert,update,delete on public.estimation_technical_test_runs from anon,authenticated;
create index if not exists estimation_technical_test_runs_version_idx on public.estimation_technical_test_runs(company_id,knowledge_version_id,run_at desc);

create or replace function public.estimation_calculate_service_schema(p_knowledge_version_id uuid,p_input_values jsonb,p_test_mode boolean default true)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_company_id uuid;v_definition jsonb;v_schema jsonb;v_status text;v_demo boolean;v_validation text;
  v_area jsonb;v_row jsonb;v_rows jsonb:='[]'::jsonb;v_check jsonb;v_result jsonb;v_base jsonb;v_pack jsonb;v_waste jsonb;
  v_planned numeric;v_holds jsonb:='[]'::jsonb;v_passed boolean:=true;v_output jsonb;v_run uuid;
begin
  if auth.uid() is null then raise exception 'Authentication is required'; end if;
  if jsonb_typeof(coalesce(p_input_values,'null'::jsonb)) is distinct from 'object' or octet_length(p_input_values::text)>65536 then raise exception 'Calculator inputs must be a JSON object up to 64KB'; end if;
  select company_id,definition,input_schema,status,demo_only,validation_status into v_company_id,v_definition,v_schema,v_status,v_demo,v_validation
  from public.estimation_knowledge_versions where id=p_knowledge_version_id for share;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Technical version not found or outside company access'; end if;
  if p_test_mode and not public.auth_has_permission('estimation.test') then raise exception 'Not authorised to test'; end if;
  if not p_test_mode and not public.auth_has_permission('estimation.create') then raise exception 'Not authorised to calculate estimates'; end if;
  if p_test_mode then
    if v_status not in ('draft','testing','pending_approval','approved') then raise exception 'Version unavailable for sandbox testing'; end if;
  elsif v_status<>'approved' or v_demo or v_validation<>'validated' then raise exception 'Commercial calculation requires an approved, non-demo, technically validated version'; end if;
  if not p_test_mode and v_definition->>'record_type'='service_schema' and (
      v_definition->>'technicalStatus' is distinct from 'validated' or v_definition->>'technicalStatus'='future_package_pending'
    ) then raise exception 'This service schema has not passed service-level technical validation'; end if;
  perform public.estimation_validate_formula_inputs(v_schema,p_input_values);
  v_area:=public.estimation_eval_formula_node(v_definition->'area_ast',p_input_values,0);
  if jsonb_typeof(v_area)<>'number' or (v_area #>> '{}')::numeric<0 then raise exception 'Area formula must return a non-negative number'; end if;
  for v_check in select value from jsonb_array_elements(coalesce(v_definition->'checks','[]'::jsonb)) loop
    v_result:=public.estimation_eval_formula_node(v_check->'ast',p_input_values,0);
    if jsonb_typeof(v_result)<>'boolean' then raise exception 'Technical check must return boolean'; end if;
    if not (v_result #>> '{}')::boolean then v_passed:=false;v_holds:=v_holds||jsonb_build_array(coalesce(v_check->>'message','Technical hold'));end if;
  end loop;
  for v_row in select value from jsonb_array_elements(coalesce(v_definition->'rows','[]'::jsonb)) loop
    v_base:=public.estimation_eval_formula_node(v_row->'expressionAst',p_input_values,0);
    v_pack:=public.estimation_eval_formula_node(v_row->'packAst',p_input_values,0);
    v_waste:=public.estimation_eval_formula_node(v_row->'wasteAst',p_input_values,0);
    if jsonb_typeof(v_base)<>'number' or jsonb_typeof(v_pack)<>'number' or jsonb_typeof(v_waste)<>'number' then raise exception 'Material formula rows must return numeric values'; end if;
    if (v_base #>> '{}')::numeric<0 or (v_pack #>> '{}')::numeric<=0 or (v_waste #>> '{}')::numeric<0 or (v_waste #>> '{}')::numeric>100 then raise exception 'Material row contains invalid quantity, pack or waste'; end if;
    v_planned:=(v_base #>> '{}')::numeric*(1+(v_waste #>> '{}')::numeric/100);
    v_rows:=v_rows||jsonb_build_array(jsonb_build_object('material_id',v_row->>'id','material_name',v_row->>'name','unit',v_row->>'unit',
      'base_quantity',(v_base #>> '{}')::numeric,'waste_percent',(v_waste #>> '{}')::numeric,'planned_quantity',v_planned,'pack_size',(v_pack #>> '{}')::numeric,'expression',v_row->>'expr'));
  end loop;
  if p_test_mode then v_holds:=v_holds||jsonb_build_array('Sandbox only — not eligible for a commercial quotation.'); end if;
  v_output:=jsonb_build_object('knowledge_version_id',p_knowledge_version_id,'package_code',v_definition->>'packageCode',
    'service_id',v_definition->>'id','service_name',v_definition->>'name','input_snapshot',p_input_values,
    'area',(v_area #>> '{}')::numeric,'area_unit',v_definition->>'unit','rows',v_rows,'technical_holds',v_holds,
    'commercial_eligible',(not p_test_mode and v_status='approved' and not v_demo and v_validation='validated' and v_passed),
    'validation_status',v_validation);
  if p_test_mode then
    insert into public.estimation_technical_test_runs(company_id,knowledge_version_id,input_snapshot,output_snapshot,passed,run_by)
    values(v_company_id,p_knowledge_version_id,p_input_values,v_output,v_passed,auth.uid()) returning id into v_run;
    v_output:=v_output||jsonb_build_object('test_run_id',v_run,'passed',v_passed);
  end if;
  return v_output;
end; $$;
 
-- Existing formula-based estimate creation is tightened as well. Unvalidated legacy
-- versions or technical references may still be explored in draft, but the resulting
-- estimate is demo-only and cannot pass the commercial approval workflow.
create or replace function public.estimation_create_estimate(
  p_formula_version_id uuid,p_input_values jsonb,p_client_name text default null,p_project_name text default null
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $
declare
  v_company_id uuid;v_formula_id uuid;v_formula_code text;v_formula_name text;v_service_id uuid;
  v_service_name text;v_service_unit text;v_version_number integer;v_definition jsonb;v_input_schema jsonb;
  v_knowledge_refs jsonb;v_output_unit text;v_formula_status text;v_formula_demo boolean;
  v_formula_validation text;v_technical_snapshot jsonb:='[]'::jsonb;v_reference_count integer:=0;
  v_found_count integer:=0;v_demo_only boolean:=true;v_result jsonb;v_quantity numeric;
  v_estimate_id uuid;v_estimate_ref text;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.create') then raise exception 'You are not authorised to create estimates'; end if;
  if jsonb_typeof(p_input_values)<>'object' or octet_length(p_input_values::text)>65536 then raise exception 'Estimate inputs must be a JSON object no larger than 64 KB'; end if;
  select fv.company_id,fv.formula_id,f.formula_code,f.name,f.service_id,s.name,s.unit_of_measure,fv.version_number,
    fv.formula_definition,fv.input_schema,fv.knowledge_version_refs,fv.output_unit,fv.status,fv.demo_only,fv.validation_status
  into v_company_id,v_formula_id,v_formula_code,v_formula_name,v_service_id,v_service_name,v_service_unit,
    v_version_number,v_definition,v_input_schema,v_knowledge_refs,v_output_unit,v_formula_status,v_formula_demo,v_formula_validation
  from public.estimation_formula_versions fv
  join public.estimation_formulas f on f.id=fv.formula_id and f.company_id=fv.company_id
  join public.estimation_services s on s.id=f.service_id and s.company_id=fv.company_id
  where fv.id=p_formula_version_id and fv.status in ('draft','testing','approved') and f.is_active=true and s.is_active=true;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then raise exception 'Formula version or its service was not found or is outside your company access'; end if;
  perform public.estimation_validate_formula_inputs(v_input_schema,p_input_values);
  v_result:=public.estimation_eval_formula_node(v_definition,p_input_values,0);
  if jsonb_typeof(v_result)<>'number' then raise exception 'Estimation formula must return a numeric quantity'; end if;
  v_quantity:=(v_result #>> '{}')::numeric;
  if jsonb_typeof(v_knowledge_refs)<>'array' then raise exception 'Formula technical reference list must be a JSON array'; end if;
  v_reference_count:=jsonb_array_length(v_knowledge_refs);
  select count(*) into v_found_count
  from public.estimation_knowledge_versions kv
  join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
  where kv.id in(select value::uuid from jsonb_array_elements_text(v_knowledge_refs))
    and kv.company_id=v_company_id and ki.is_active=true;
  if v_found_count<>v_reference_count then raise exception 'One or more linked technical standards are missing, inactive or outside your company'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'knowledge_item_id',ki.id,'knowledge_code',ki.knowledge_code,'name',ki.name,'knowledge_type',ki.knowledge_type,
    'version_id',kv.id,'version_number',kv.version_number,'definition',kv.definition,'evidence_refs',kv.evidence_refs,
    'status',kv.status,'demo_only',kv.demo_only,'validation_status',kv.validation_status,
    'package_code',kv.package_code,'package_revision',kv.package_revision,'source_class',kv.source_class,'source_metadata',kv.source_metadata
  ) order by ki.knowledge_code),'[]'::jsonb) into v_technical_snapshot
  from public.estimation_knowledge_versions kv join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id
  where kv.id in(select value::uuid from jsonb_array_elements_text(v_knowledge_refs)) and kv.company_id=v_company_id;
  v_demo_only:=(
    v_formula_demo or v_formula_status<>'approved' or v_formula_validation<>'validated'
    or exists(select 1 from public.estimation_knowledge_versions kv
      where kv.id in(select value::uuid from jsonb_array_elements_text(v_knowledge_refs))
        and (kv.status<>'approved' or kv.demo_only=true or kv.validation_status<>'validated'))
  );
  v_estimate_ref:='EST-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.estimation_estimates(
    company_id,estimate_ref,revision_number,client_name,project_name,currency,status,line_items_snapshot,
    input_snapshot,formula_snapshot,technical_snapshot,demo_only,created_by
  ) values(
    v_company_id,v_estimate_ref,1,nullif(trim(p_client_name),''),nullif(trim(p_project_name),''),'NGN','draft',
    jsonb_build_array(jsonb_build_object('service_id',v_service_id,'service_name',v_service_name,'formula_id',v_formula_id,
      'formula_code',v_formula_code,'formula_name',v_formula_name,'formula_version_id',p_formula_version_id,
      'formula_version_number',v_version_number,'input_values',p_input_values,'calculated_quantity',v_quantity,
      'unit_of_measure',coalesce(v_output_unit,v_service_unit))),
    p_input_values,
    jsonb_build_array(jsonb_build_object('formula_id',v_formula_id,'formula_code',v_formula_code,'formula_name',v_formula_name,
      'formula_version_id',p_formula_version_id,'formula_version_number',v_version_number,'definition',v_definition,
      'input_schema',v_input_schema,'knowledge_version_refs',v_knowledge_refs,'output_unit',v_output_unit,
      'package_code',(select package_code from public.estimation_formula_versions where id=p_formula_version_id),
      'package_revision',(select package_revision from public.estimation_formula_versions where id=p_formula_version_id),
      'source_class',(select source_class from public.estimation_formula_versions where id=p_formula_version_id),
      'validation_status',v_formula_validation)),
    v_technical_snapshot,v_demo_only,auth.uid()
  ) returning id into v_estimate_id;
  return jsonb_build_object('id',v_estimate_id,'estimate_ref',v_estimate_ref,'calculated_quantity',v_quantity,
    'unit_of_measure',coalesce(v_output_unit,v_service_unit),'demo_only',v_demo_only,'technical_validation_status',v_formula_validation);
end; $;
revoke all on function public.estimation_create_estimate(uuid,jsonb,text,text) from public;
grant execute on function public.estimation_create_estimate(uuid,jsonb,text,text) to authenticated;

revoke all on function public.estimation_validate_knowledge_version(uuid,text) from public;
revoke all on function public.estimation_validate_formula_version(uuid,text) from public;
revoke all on function public.estimation_calculate_service_schema(uuid,jsonb,boolean) from public;
grant execute on function public.estimation_validate_knowledge_version(uuid,text) to authenticated;
grant execute on function public.estimation_validate_formula_version(uuid,text) to authenticated;
grant execute on function public.estimation_calculate_service_schema(uuid,jsonb,boolean) to authenticated;
comment on column public.estimation_knowledge_versions.validation_status is 'Technical sign-off state; approval and publication are separate.';
comment on column public.estimation_formula_versions.validation_status is 'Technical sign-off state; approval and publication are separate.';
