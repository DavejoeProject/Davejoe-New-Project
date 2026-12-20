-- Additive, configuration-driven technical package and custom calculator layer.
-- All source values are imported as drafts. This migration does not approve standards
-- and does not make any imported calculator commercially eligible.

create table if not exists public.estimation_technical_packages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  package_code text not null check (length(trim(package_code)) between 2 and 80),
  package_name text not null check (length(trim(package_name)) between 2 and 180),
  description text,
  source_document text,
  owner_source text not null default 'user_supplied_package',
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id,package_code),
  unique(id,company_id)
);

create table if not exists public.estimation_technical_package_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  package_id uuid not null,
  version_number integer not null check (version_number > 0),
  revision_code text not null,
  status text not null default 'draft'
    check (status in ('draft','testing','pending_approval','approved','rejected')),
  validation_status text not null default 'pending_validation'
    check (validation_status in ('pending_validation','in_field_trial','validated','rejected')),
  definition jsonb not null default '{}'::jsonb check (jsonb_typeof(definition)='object'),
  evidence_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_refs)='array'),
  source_summary text,
  validation_notes text,
  demo_only boolean not null default true,
  commercial_eligible boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(package_id,version_number),
  unique(id,company_id,package_id),
  foreign key(package_id,company_id)
    references public.estimation_technical_packages(id,company_id) on delete restrict,
  check (commercial_eligible = false or (status='approved' and validation_status='validated' and demo_only=false))
);

create table if not exists public.estimation_service_calculator_schemas (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  schema_code text not null check (length(trim(schema_code)) between 2 and 100),
  schema_name text not null check (length(trim(schema_name)) between 2 and 180),
  service_family text,
  schema_scope text not null check (schema_scope in ('package_template','custom_reusable','custom_project_only')),
  package_id uuid,
  package_version_id uuid,
  service_id uuid,
  estimate_id uuid,
  formula_version_id uuid,
  knowledge_version_id uuid,
  version_number integer not null default 1 check (version_number > 0),
  output_unit text not null check (length(trim(output_unit)) between 1 and 32),
  input_schema jsonb not null default '[]'::jsonb check (jsonb_typeof(input_schema)='array'),
  formula_definition jsonb,
  configuration_definition jsonb not null default '{}'::jsonb check (jsonb_typeof(configuration_definition)='object'),
  method_sequence jsonb not null default '[]'::jsonb check (jsonb_typeof(method_sequence)='array'),
  decision_rules jsonb not null default '[]'::jsonb check (jsonb_typeof(decision_rules)='array'),
  qc_rules jsonb not null default '[]'::jsonb check (jsonb_typeof(qc_rules)='array'),
  safety_holds jsonb not null default '[]'::jsonb check (jsonb_typeof(safety_holds)='array'),
  evidence_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_refs)='array'),
  validation_status text not null default 'pending_validation'
    check (validation_status in ('pending_validation','in_field_trial','validated','rejected')),
  status text not null default 'draft'
    check (status in ('draft','testing','pending_approval','approved','rejected')),
  technical_notes text,
  demo_only boolean not null default true,
  commercial_eligible boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  validated_by uuid references auth.users(id) on delete set null,
  validated_at timestamptz,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(company_id,schema_code,version_number),
  unique(id,company_id),
  foreign key(package_id,company_id)
    references public.estimation_technical_packages(id,company_id) on delete restrict,
  foreign key(package_version_id,company_id,package_id)
    references public.estimation_technical_package_versions(id,company_id,package_id) on delete restrict,
  foreign key(service_id,company_id)
    references public.estimation_services(id,company_id) on delete restrict,
  foreign key(estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  foreign key(formula_version_id,company_id)
    references public.estimation_formula_versions(id,company_id) on delete restrict,
  foreign key(knowledge_version_id,company_id)
    references public.estimation_knowledge_versions(id,company_id) on delete restrict,
  check (
    (schema_scope='package_template' and package_id is not null and package_version_id is not null and estimate_id is null)
    or (schema_scope='custom_reusable' and package_id is null and package_version_id is null and estimate_id is null)
    or (schema_scope='custom_project_only' and package_id is null and package_version_id is null and estimate_id is not null and service_id is null)
  ),
  check (commercial_eligible = false or (status='approved' and validation_status='validated' and demo_only=false))
);

create table if not exists public.estimation_calculator_schema_test_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  schema_id uuid not null,
  schema_version_number integer not null check (schema_version_number > 0),
  formula_definition_snapshot jsonb not null check (jsonb_typeof(formula_definition_snapshot)='object'),
  input_schema_snapshot jsonb not null check (jsonb_typeof(input_schema_snapshot)='array'),
  configuration_snapshot jsonb not null check (jsonb_typeof(configuration_snapshot)='object'),
  test_name text not null,
  input_snapshot jsonb not null check (jsonb_typeof(input_snapshot)='object'),
  expected_result numeric(24,8),
  actual_result numeric(24,8),
  tolerance numeric(24,8) not null default 0.0001 check (tolerance >= 0),
  passed boolean not null default false,
  error_message text,
  run_by uuid references auth.users(id) on delete set null,
  run_at timestamptz not null default now(),
  foreign key(schema_id,company_id)
    references public.estimation_service_calculator_schemas(id,company_id) on delete restrict
);

create unique index if not exists estimation_knowledge_versions_id_company_uidx
  on public.estimation_knowledge_versions(id,company_id);

create index if not exists estimation_technical_packages_company_idx
  on public.estimation_technical_packages(company_id,package_code);
create index if not exists estimation_technical_package_versions_package_idx
  on public.estimation_technical_package_versions(company_id,package_id,version_number desc);
create index if not exists estimation_calculator_schemas_scope_idx
  on public.estimation_service_calculator_schemas(company_id,schema_scope,status);
create index if not exists estimation_calculator_schemas_package_idx
  on public.estimation_service_calculator_schemas(package_version_id,schema_code);
create index if not exists estimation_calculator_schema_tests_idx
  on public.estimation_calculator_schema_test_runs(company_id,schema_id,run_at desc);

create table if not exists public.estimation_project_custom_calculations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  work_package_id uuid,
  schema_id uuid not null,
  schema_version_number integer not null check (schema_version_number > 0),
  calculator_snapshot jsonb not null check (jsonb_typeof(calculator_snapshot)='object'),
  input_snapshot jsonb not null check (jsonb_typeof(input_snapshot)='object'),
  output_quantity numeric(24,8) not null check (output_quantity >= 0),
  output_unit text not null check (length(trim(output_unit)) between 1 and 32),
  line_snapshot jsonb not null check (jsonb_typeof(line_snapshot)='object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key(estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  foreign key(work_package_id,company_id,estimate_id)
    references public.estimation_work_packages(id,company_id,estimate_id) on delete restrict,
  foreign key(schema_id,company_id)
    references public.estimation_service_calculator_schemas(id,company_id) on delete restrict
);
create index if not exists estimation_project_custom_calculations_estimate_idx
  on public.estimation_project_custom_calculations(company_id,estimate_id,created_at);
create index if not exists estimation_project_custom_calculations_schema_idx
  on public.estimation_project_custom_calculations(company_id,schema_id,created_at);

comment on table public.estimation_project_custom_calculations is
  'Immutable, estimate-held results from approved one-off custom calculators. Full calculation and technical snapshots are appended to the estimate revision.';

comment on table public.estimation_technical_packages is
  'Stable identities for technical packages. New information is added as package versions, not core code changes.';
comment on table public.estimation_technical_package_versions is
  'Source-preserving, versioned technical package content. Imports begin as drafts and are not commercially eligible.';
comment on table public.estimation_service_calculator_schemas is
  'Data-driven service schemas for package templates, reusable custom calculators, and estimate-held one-off services.';
comment on column public.estimation_service_calculator_schemas.formula_definition is
  'Safe JSON formula AST consumed by the estimation formula evaluator; never executable JavaScript or SQL.';
comment on column public.estimation_service_calculator_schemas.commercial_eligible is
  'Only an approved, validated, non-demo reusable schema may be made commercially eligible. One-off project-held schemas remain non-catalogue items.';

create or replace function public.estimation_guard_technical_package_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op='INSERT' and (new.status<>'draft' or new.validation_status<>'pending_validation'
     or new.commercial_eligible or new.approved_by is not null or new.approved_at is not null) then
    raise exception 'New technical package revisions must start as unvalidated drafts';
  end if;
  if tg_op='DELETE' and old.status='approved' then
    raise exception 'Approved technical package versions are immutable; create a new revision';
  end if;
  if tg_op='UPDATE' and old.status='approved' then
    raise exception 'Approved technical package versions are immutable; create a new revision';
  end if;
  if tg_op='UPDATE' and (
    new.company_id is distinct from old.company_id
    or new.package_id is distinct from old.package_id
    or new.version_number is distinct from old.version_number
    or new.revision_code is distinct from old.revision_code
  ) then
    raise exception 'Package revision identity is immutable; create a new revision';
  end if;
  if tg_op='UPDATE' and new.validation_status is distinct from old.validation_status
     and coalesce(current_setting('app.estimation_package_validation',true),'false') <> 'true' then
    raise exception 'Package validation status can only change through the technical verification workflow';
  end if;
  if tg_op='UPDATE' and new.status is distinct from old.status
     and coalesce(current_setting('app.estimation_package_workflow',true),'false') <> 'true'
     and coalesce(current_setting('app.estimation_package_approval',true),'false') <> 'true' then
    raise exception 'Package workflow status can only change through its authorised workflow';
  end if;
  if tg_op='DELETE' then return old; end if;
  if new.commercial_eligible and (
    new.status <> 'approved' or new.validation_status <> 'validated' or new.demo_only
  ) then
    raise exception 'A provisional or demonstration package cannot be commercially eligible';
  end if;
  return new;
end;
$$;

create or replace function public.estimation_guard_calculator_schema()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estimate_stage text;
begin
  if tg_op='INSERT' and (new.status<>'draft' or new.validation_status<>'pending_validation'
     or new.commercial_eligible or new.approved_by is not null or new.approved_at is not null) then
    raise exception 'New calculator schemas must start as unvalidated drafts';
  end if;
  if tg_op='DELETE' and old.status='approved' then
    raise exception 'Approved calculator schemas are immutable; create a new version';
  end if;
  if tg_op='UPDATE' and old.status='approved' then
    raise exception 'Approved calculator schemas are immutable; create a new version';
  end if;
  if tg_op='UPDATE' and new.validation_status is distinct from old.validation_status
     and coalesce(current_setting('app.estimation_schema_validation',true),'false') <> 'true' then
    raise exception 'Calculator validation status can only change through the technical verification workflow';
  end if;
  if tg_op='UPDATE' and new.status is distinct from old.status
     and coalesce(current_setting('app.estimation_schema_workflow',true),'false') <> 'true'
     and coalesce(current_setting('app.estimation_schema_approval',true),'false') <> 'true' then
    raise exception 'Calculator schema status can only change through its authorised workflow';
  end if;
  if tg_op='DELETE' then return old; end if;

  if new.commercial_eligible and (
    new.status <> 'approved' or new.validation_status <> 'validated' or new.demo_only
  ) then
    raise exception 'Calculator schema must be approved, validated and non-demo before commercial use';
  end if;

  if new.schema_scope='custom_project_only' then
    select workflow_stage into v_estimate_stage
    from public.estimation_estimates
    where id=new.estimate_id and company_id=new.company_id;
    if v_estimate_stage is null or v_estimate_stage not in ('draft','technical_review') then
      raise exception 'A one-off custom service can only be attached to an editable estimate';
    end if;
    if new.commercial_eligible then
      raise exception 'Project-held custom services cannot be published as reusable catalogue services';
    end if;
  end if;

  if new.schema_scope='package_template' then
    if not exists (
      select 1 from public.estimation_technical_package_versions pv
      where pv.id=new.package_version_id and pv.package_id=new.package_id
        and pv.company_id=new.company_id
    ) then
      raise exception 'Package calculator must reference its exact package revision';
    end if;
  end if;

  if new.schema_scope='custom_reusable' and new.commercial_eligible and new.service_id is null then
    raise exception 'A reusable calculator must be linked to a catalogue service before release';
  end if;

  if tg_op='UPDATE' and (
    new.company_id is distinct from old.company_id
    or new.schema_code is distinct from old.schema_code
    or new.version_number is distinct from old.version_number
    or new.schema_scope is distinct from old.schema_scope
    or new.package_id is distinct from old.package_id
    or (old.package_version_id is not null and new.package_version_id is distinct from old.package_version_id)
    or new.estimate_id is distinct from old.estimate_id
    or (old.service_id is not null and new.service_id is distinct from old.service_id)
    or (old.formula_version_id is not null and new.formula_version_id is distinct from old.formula_version_id)
    or (old.knowledge_version_id is not null and new.knowledge_version_id is distinct from old.knowledge_version_id)
  ) then
    raise exception 'Calculator schema identity and scope are immutable; create a new version';
  end if;

  return new;
end;
$$;

drop trigger if exists estimation_technical_package_version_guard on public.estimation_technical_package_versions;
create trigger estimation_technical_package_version_guard
before insert or update or delete on public.estimation_technical_package_versions
for each row execute function public.estimation_guard_technical_package_version();

drop trigger if exists estimation_calculator_schema_guard on public.estimation_service_calculator_schemas;
create trigger estimation_calculator_schema_guard
before insert or update or delete on public.estimation_service_calculator_schemas
for each row execute function public.estimation_guard_calculator_schema();


create or replace function public.estimation_guard_project_custom_calculation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Project custom calculation history is append-only; add a new calculation to the draft estimate';
end;
$$;
create or replace function public.estimation_guard_calculator_test_run()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Calculator test history is append-only';
end;
$$;

drop trigger if exists estimation_calculator_test_run_immutable on public.estimation_calculator_schema_test_runs;
create trigger estimation_calculator_test_run_immutable
before update or delete on public.estimation_calculator_schema_test_runs
for each row execute function public.estimation_guard_calculator_test_run();

drop trigger if exists estimation_project_custom_calculation_immutable on public.estimation_project_custom_calculations;
create trigger estimation_project_custom_calculation_immutable
before update or delete on public.estimation_project_custom_calculations
for each row execute function public.estimation_guard_project_custom_calculation();

alter table public.estimation_technical_packages enable row level security;
alter table public.estimation_technical_package_versions enable row level security;
alter table public.estimation_service_calculator_schemas enable row level security;
alter table public.estimation_calculator_schema_test_runs enable row level security;
alter table public.estimation_project_custom_calculations enable row level security;

create policy estimation_technical_packages_select on public.estimation_technical_packages
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_technical_packages_insert on public.estimation_technical_packages
for insert to authenticated with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and created_by=auth.uid()
);
create policy estimation_technical_packages_update on public.estimation_technical_packages
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
create policy estimation_technical_package_versions_select on public.estimation_technical_package_versions
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_technical_package_versions_insert on public.estimation_technical_package_versions
for insert to authenticated with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and created_by=auth.uid()
);
create policy estimation_technical_package_versions_update on public.estimation_technical_package_versions
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

create policy estimation_calculator_schemas_select on public.estimation_service_calculator_schemas
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_calculator_schemas_insert on public.estimation_service_calculator_schemas
for insert to authenticated with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and created_by=auth.uid()
);
create policy estimation_calculator_schemas_update on public.estimation_service_calculator_schemas
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

create policy estimation_project_custom_calculations_select on public.estimation_project_custom_calculations
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_calculator_schema_tests_select on public.estimation_calculator_schema_test_runs
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
-- Test rows are inserted only by the SECURITY DEFINER test RPC; clients cannot forge a passing run.

grant select,insert,update on public.estimation_technical_packages to authenticated;
grant select,insert,update on public.estimation_technical_package_versions to authenticated;
grant select,insert,update on public.estimation_service_calculator_schemas to authenticated;
grant select on public.estimation_calculator_schema_test_runs to authenticated;
grant select on public.estimation_project_custom_calculations to authenticated;

create or replace function public.estimation_run_custom_calculator_test(
  p_schema_id uuid,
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
  v_configuration jsonb;
  v_version_number integer;
  v_actual numeric;
  v_passed boolean := false;
  v_error text;
  v_result jsonb;
  v_run_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.test') then
    raise exception 'You are not authorised to run calculator schema tests';
  end if;
  if jsonb_typeof(p_input_values) is distinct from 'object'
     or octet_length(p_input_values::text)>65536 then
    raise exception 'Test inputs must be a JSON object no larger than 64 KB';
  end if;
  if p_tolerance is null or p_tolerance<0 then
    raise exception 'Test tolerance must be zero or greater';
  end if;

  select company_id,formula_definition,input_schema,configuration_definition,version_number
    into v_company_id,v_definition,v_input_schema,v_configuration,v_version_number
  from public.estimation_service_calculator_schemas
  where id=p_schema_id
    and status in ('draft','testing','pending_approval','approved')
    and schema_scope in ('package_template','custom_reusable','custom_project_only');

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Calculator schema was not found or is outside your company access';
  end if;
  if v_definition is null then
    raise exception 'This service has no numeric calculator yet; retain its validation hold';
  end if;

  begin
    perform public.estimation_validate_formula_inputs(v_input_schema,p_input_values);
    v_result := public.estimation_eval_formula_node(v_definition,p_input_values,0);
    if jsonb_typeof(v_result)<>'number' then
      raise exception 'Calculator must return a numeric quantity';
    end if;
    v_actual := (v_result #>> '{}')::numeric;
    v_passed := case when p_expected_result is null then false
      else abs(v_actual-p_expected_result)<=p_tolerance end;
  exception when others then
    v_error := sqlerrm;
    v_actual := null;
    v_passed := false;
  end;

  insert into public.estimation_calculator_schema_test_runs(
    company_id,schema_id,schema_version_number,formula_definition_snapshot,input_schema_snapshot,
    configuration_snapshot,test_name,input_snapshot,expected_result,actual_result,
    tolerance,passed,error_message,run_by
  ) values (
    v_company_id,p_schema_id,v_version_number,v_definition,v_input_schema,
    v_configuration,coalesce(nullif(trim(p_test_name),''),'Calculator schema sandbox test'),
    p_input_values,p_expected_result,v_actual,p_tolerance,v_passed,v_error,auth.uid()
  ) returning id into v_run_id;

  if exists (select 1 from public.estimation_service_calculator_schemas where id=p_schema_id and status='draft') then
    perform set_config('app.estimation_schema_workflow','true',true);
    update public.estimation_service_calculator_schemas set status='testing' where id=p_schema_id;
  end if;

  return jsonb_build_object(
    'test_run_id',v_run_id,'actual_result',v_actual,'expected_result',p_expected_result,
    'passed',v_passed,'error_message',v_error
  );
end;
$$;

create or replace function public.estimation_verify_custom_calculator(
  p_schema_id uuid,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.verify') then
    raise exception 'You are not authorised to technically verify calculator schemas';
  end if;
  select company_id into v_company_id
  from public.estimation_service_calculator_schemas
  where id=p_schema_id and status in ('draft','testing') and validation_status in ('pending_validation','in_field_trial');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Calculator schema is not available for technical verification';
  end if;
  if not exists (
    select 1
    from public.estimation_service_calculator_schemas s
    join public.estimation_calculator_schema_test_runs tr
      on tr.schema_id=s.id and tr.company_id=s.company_id
     and tr.schema_version_number=s.version_number
     and tr.formula_definition_snapshot=s.formula_definition
     and tr.input_schema_snapshot=s.input_schema
     and tr.configuration_snapshot=s.configuration_definition
     and tr.passed=true
      and not exists (
        select 1 from public.estimation_calculator_schema_test_runs newer
        where newer.schema_id=tr.schema_id
          and newer.company_id=tr.company_id
          and newer.schema_version_number=tr.schema_version_number
          and newer.test_name=tr.test_name
          and newer.formula_definition_snapshot=tr.formula_definition_snapshot
          and newer.input_schema_snapshot=tr.input_schema_snapshot
          and newer.configuration_snapshot=tr.configuration_snapshot
          and newer.run_at>tr.run_at
      )
    where s.id=p_schema_id and s.company_id=v_company_id
  ) then
    raise exception 'A passing server-side test of the exact current calculator version is required before technical verification';
  end if;
  if not exists (
    select 1 from public.estimation_service_calculator_schemas
    where id=p_schema_id and company_id=v_company_id and jsonb_array_length(evidence_refs)>0
  ) then
    raise exception 'At least one source or validation evidence reference is required';
  end if;
  perform set_config('app.estimation_schema_validation','true',true);
  update public.estimation_service_calculator_schemas
  set validation_status='validated',validated_by=auth.uid(),validated_at=now(),
      technical_notes=coalesce(p_notes,technical_notes)
  where id=p_schema_id;
end;
$$;

create or replace function public.estimation_submit_custom_calculator(p_schema_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit calculator schemas';
  end if;
  select company_id into v_company_id
  from public.estimation_service_calculator_schemas
  where id=p_schema_id and status in ('draft','testing') and validation_status='validated';
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Only a technically validated calculator schema can be submitted';
  end if;
  perform set_config('app.estimation_schema_workflow','true',true);
  update public.estimation_service_calculator_schemas
  set status='pending_approval',submitted_by=auth.uid(),submitted_at=now()
  where id=p_schema_id;
end;
$$;

create or replace function public.estimation_approve_custom_calculator(
  p_schema_id uuid,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_scope text;
  v_demo_only boolean;
  v_service_id uuid;
  v_formula_version_id uuid;
  v_knowledge_version_id uuid;
  v_formula_status text;
  v_formula_demo boolean;
  v_knowledge_status text;
  v_knowledge_demo boolean;
  v_package_status text;
  v_eligible boolean := false;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve calculator schemas';
  end if;
  select s.company_id,s.schema_scope,s.demo_only,s.service_id,s.formula_version_id,s.knowledge_version_id,
         pv.status,fv.status,fv.demo_only,kv.status,kv.demo_only
    into v_company_id,v_scope,v_demo_only,v_service_id,v_formula_version_id,v_knowledge_version_id,
         v_package_status,v_formula_status,v_formula_demo,v_knowledge_status,v_knowledge_demo
  from public.estimation_service_calculator_schemas s
  left join public.estimation_technical_package_versions pv
    on pv.id=s.package_version_id and pv.company_id=s.company_id
  left join public.estimation_formula_versions fv
    on fv.id=s.formula_version_id and fv.company_id=s.company_id
  left join public.estimation_knowledge_versions kv
    on kv.id=s.knowledge_version_id and kv.company_id=s.company_id
  where s.id=p_schema_id and s.status='pending_approval' and s.validation_status='validated'
  for update of s;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Validated calculator schema was not found or is outside your company access';
  end if;
  if not exists (
    select 1
    from public.estimation_service_calculator_schemas s
    join public.estimation_calculator_schema_test_runs tr
      on tr.schema_id=s.id and tr.company_id=s.company_id
     and tr.schema_version_number=s.version_number
     and tr.formula_definition_snapshot=s.formula_definition
     and tr.input_schema_snapshot=s.input_schema
     and tr.configuration_snapshot=s.configuration_definition
     and tr.passed=true
     and not exists (
       select 1 from public.estimation_calculator_schema_test_runs newer
       where newer.schema_id=tr.schema_id
         and newer.company_id=tr.company_id
         and newer.schema_version_number=tr.schema_version_number
         and newer.test_name=tr.test_name
         and newer.formula_definition_snapshot=tr.formula_definition_snapshot
         and newer.input_schema_snapshot=tr.input_schema_snapshot
         and newer.configuration_snapshot=tr.configuration_snapshot
         and newer.run_at>tr.run_at
     )
    where s.id=p_schema_id and s.company_id=v_company_id
  ) then
    raise exception 'A latest passing server-side test of the exact current calculator version is required before approval';
  end if;
  if v_scope='package_template' and v_package_status<>'approved' then
    raise exception 'The parent technical package revision must be approved first';
  end if;
  if v_scope='custom_reusable' then
    if v_service_id is null then
      raise exception 'Link the reusable calculator to a catalogue service before approval';
    end if;
    if v_formula_version_id is null or v_formula_status <> 'approved' then
      raise exception 'The linked Formula Studio version must be approved before releasing this reusable calculator';
    end if;
    if v_knowledge_version_id is null or v_knowledge_status <> 'approved' then
      raise exception 'The linked technical knowledge version must be approved before releasing this reusable calculator';
    end if;
  end if;
  if v_scope in ('package_template','custom_reusable') and v_formula_version_id is not null then
    if v_formula_status <> 'approved' or not exists (
      select 1 from public.estimation_formula_versions fv
      join public.estimation_formulas f on f.id=fv.formula_id and f.company_id=fv.company_id
      where fv.id=v_formula_version_id and fv.company_id=v_company_id
        and f.service_id=v_service_id
    ) then
      raise exception 'Linked Formula Studio version must be approved and belong to the selected service';
    end if;
  end if;
  if v_scope in ('package_template','custom_reusable') and v_knowledge_version_id is not null then
    if v_knowledge_status <> 'approved' or not exists (
      select 1 from public.estimation_knowledge_versions kv
      join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
      where kv.id=v_knowledge_version_id and kv.company_id=v_company_id
        and ki.service_id=v_service_id
    ) then
      raise exception 'Linked Technical Library version must be approved and belong to the selected service';
    end if;
  end if;
  if v_scope in ('package_template','custom_reusable') and (
    v_formula_version_id is null or v_knowledge_version_id is null
  ) then
    raise exception 'A reusable or package-template calculator requires linked formula and technical-knowledge versions';
  end if;

  v_eligible := (
    v_scope in ('package_template','custom_reusable')
    and not v_demo_only
    and v_formula_version_id is not null
    and v_formula_status='approved'
    and v_formula_demo=false
    and v_knowledge_version_id is not null
    and v_knowledge_status='approved'
    and v_knowledge_demo=false
  );
  perform set_config('app.estimation_schema_approval','true',true);
  update public.estimation_service_calculator_schemas
  set status='approved',approved_by=auth.uid(),approved_at=now(),
      approval_notes=p_notes,commercial_eligible=v_eligible
  where id=p_schema_id;

  if v_scope in ('package_template','custom_reusable') and v_eligible and v_service_id is not null then
    update public.estimation_services
    set is_active=true,updated_at=now()
    where id=v_service_id and company_id=v_company_id;
  end if;
end;
$$;

create or replace function public.estimation_verify_technical_package_version(
  p_version_id uuid,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.verify') then
    raise exception 'You are not authorised to verify technical package content';
  end if;
  select company_id into v_company_id
  from public.estimation_technical_package_versions
  where id=p_version_id and status in ('draft','testing')
    and validation_status in ('pending_validation','in_field_trial');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Technical package revision is not available for verification';
  end if;
  perform set_config('app.estimation_package_validation','true',true);
  update public.estimation_technical_package_versions
  set validation_status='validated',validated_by=auth.uid(),validated_at=now(),
      validation_notes=coalesce(p_notes,validation_notes)
  where id=p_version_id;
end;
$$;

create or replace function public.estimation_submit_technical_package_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit technical package revisions';
  end if;
  select company_id into v_company_id
  from public.estimation_technical_package_versions
  where id=p_version_id and status in ('draft','testing') and validation_status='validated';
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Only a technically validated package revision can be submitted';
  end if;
  perform set_config('app.estimation_package_workflow','true',true);
  update public.estimation_technical_package_versions
  set status='pending_approval',submitted_by=auth.uid(),submitted_at=now()
  where id=p_version_id;
end;
$$;

create or replace function public.estimation_approve_technical_package_version(
  p_version_id uuid,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_company_id uuid; v_demo_only boolean;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve technical package revisions';
  end if;
  select company_id,demo_only into v_company_id,v_demo_only
  from public.estimation_technical_package_versions
  where id=p_version_id and status='pending_approval' and validation_status='validated'
  for update;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Validated technical package revision was not found or is outside your company access';
  end if;
  perform set_config('app.estimation_package_approval','true',true);
  update public.estimation_technical_package_versions
  set status='approved',approved_by=auth.uid(),approved_at=now(),
      approval_notes=p_notes,commercial_eligible=false
  where id=p_version_id;
end;
$$;


create or replace function public.estimation_add_project_custom_calculation(
  p_schema_id uuid,
  p_input_values jsonb,
  p_work_package_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_estimate_id uuid;
  v_schema_code text;
  v_schema_name text;
  v_schema_version integer;
  v_output_unit text;
  v_definition jsonb;
  v_input_schema jsonb;
  v_configuration jsonb;
  v_evidence jsonb;
  v_validation_status text;
  v_schema_status text;
  v_demo_only boolean;
  v_estimate_stage text;
  v_estimate_status text;
  v_result jsonb;
  v_quantity numeric;
  v_line_snapshot jsonb;
  v_technical_snapshot jsonb;
  v_calculation_id uuid;
begin
  if auth.uid() is null or not (
    public.auth_has_permission('estimation.create')
    or public.auth_has_permission('estimation.configure')
  ) then
    raise exception 'You are not authorised to add project custom calculations';
  end if;
  if jsonb_typeof(p_input_values) is distinct from 'object'
     or octet_length(p_input_values::text)>65536 then
    raise exception 'Calculation inputs must be a JSON object no larger than 64 KB';
  end if;

  select company_id,estimate_id,schema_code,schema_name,version_number,output_unit,
         formula_definition,input_schema,configuration_definition,evidence_refs,
         validation_status,status,demo_only
    into v_company_id,v_estimate_id,v_schema_code,v_schema_name,v_schema_version,v_output_unit,
         v_definition,v_input_schema,v_configuration,v_evidence,
         v_validation_status,v_schema_status,v_demo_only
  from public.estimation_service_calculator_schemas
  where id=p_schema_id and schema_scope='custom_project_only'
  for update;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Project-held custom calculator was not found or is outside your company access';
  end if;
  if v_schema_status<>'approved' or v_validation_status<>'validated' or v_demo_only then
    raise exception 'A one-off custom calculator must be tested, technically validated and management-approved before it can be added to the estimate';
  end if;
  if v_definition is null then
    raise exception 'The project custom calculator does not contain a numeric formula';
  end if;
  if jsonb_typeof(v_evidence)<>'array' or jsonb_array_length(v_evidence)=0 then
    raise exception 'The approved custom calculator must retain source or validation evidence';
  end if;

  select status,workflow_stage into v_estimate_status,v_estimate_stage
  from public.estimation_estimates
  where id=v_estimate_id and company_id=v_company_id
  for update;

  if v_estimate_status is null or v_estimate_stage is null
     or v_estimate_status not in ('draft','pending_approval','rejected')
     or v_estimate_stage not in ('draft','technical_review') then
    raise exception 'The target estimate is no longer editable';
  end if;

  if p_work_package_id is not null and not exists (
    select 1 from public.estimation_work_packages
    where id=p_work_package_id and company_id=v_company_id and estimate_id=v_estimate_id
  ) then
    raise exception 'Selected work package does not belong to the target estimate';
  end if;

  if not exists (
    select 1 from public.estimation_calculator_schema_test_runs
    where schema_id=p_schema_id and company_id=v_company_id
      and schema_version_number=v_schema_version
      and formula_definition_snapshot=v_definition
      and input_schema_snapshot=v_input_schema
      and configuration_snapshot=v_configuration
      and passed=true
      and not exists (
        select 1 from public.estimation_calculator_schema_test_runs newer
        where newer.schema_id=p_schema_id
          and newer.company_id=v_company_id
          and newer.schema_version_number=v_schema_version
          and newer.test_name=estimation_calculator_schema_test_runs.test_name
          and newer.formula_definition_snapshot=v_definition
          and newer.input_schema_snapshot=v_input_schema
          and newer.configuration_snapshot=v_configuration
          and newer.run_at>estimation_calculator_schema_test_runs.run_at
      )
  ) then
    raise exception 'The current calculator version has no latest passing server-side test against its exact formula and configuration snapshot';
  end if;

  perform public.estimation_validate_formula_inputs(v_input_schema,p_input_values);
  v_result:=public.estimation_eval_formula_node(v_definition,p_input_values,0);
  if jsonb_typeof(v_result)<>'number' then
    raise exception 'Custom service formula must return a numeric result';
  end if;
  v_quantity:=(v_result #>> '{}')::numeric;
  if v_quantity<0 then
    raise exception 'Custom service quantity cannot be negative';
  end if;

  v_line_snapshot:=jsonb_build_object(
    'line_type','project_custom_service',
    'schema_id',p_schema_id,
    'schema_code',v_schema_code,
    'schema_name',v_schema_name,
    'schema_version',v_schema_version,
    'quantity',v_quantity,
    'unit',v_output_unit,
    'work_package_id',p_work_package_id,
    'inputs',p_input_values,
    'formula_definition',v_definition,
    'input_schema',v_input_schema,
    'configuration',v_configuration,
    'evidence_refs',v_evidence,
    'validation_status',v_validation_status,
    'schema_status',v_schema_status
  );
  v_technical_snapshot:=jsonb_build_object(
    'source','project_custom_calculator',
    'schema_id',p_schema_id,
    'schema_version',v_schema_version,
    'definition',v_definition,
    'configuration',v_configuration,
    'evidence_refs',v_evidence
  );

  insert into public.estimation_project_custom_calculations(
    company_id,estimate_id,work_package_id,schema_id,schema_version_number,
    calculator_snapshot,input_snapshot,output_quantity,output_unit,line_snapshot,created_by
  ) values (
    v_company_id,v_estimate_id,p_work_package_id,p_schema_id,v_schema_version,
    jsonb_build_object('formula_definition',v_definition,'input_schema',v_input_schema,'configuration',v_configuration,'evidence_refs',v_evidence),
    p_input_values,v_quantity,v_output_unit,v_line_snapshot,auth.uid()
  ) returning id into v_calculation_id;

  update public.estimation_estimates
  set line_items_snapshot=coalesce(line_items_snapshot,'[]'::jsonb)||jsonb_build_array(v_line_snapshot),
      technical_snapshot=coalesce(technical_snapshot,'[]'::jsonb)||jsonb_build_array(v_technical_snapshot),
      input_snapshot=coalesce(input_snapshot,'{}'::jsonb)||jsonb_build_object(
        'project_custom_calculations',
        coalesce(input_snapshot->'project_custom_calculations','[]'::jsonb)||jsonb_build_array(
          jsonb_build_object('calculation_id',v_calculation_id,'schema_id',p_schema_id,'inputs',p_input_values,'quantity',v_quantity,'unit',v_output_unit)
        )
      )
  where id=v_estimate_id and company_id=v_company_id;

  return jsonb_build_object(
    'calculation_id',v_calculation_id,
    'estimate_id',v_estimate_id,
    'schema_id',p_schema_id,
    'quantity',v_quantity,
    'unit',v_output_unit,
    'line_snapshot',v_line_snapshot
  );
end;
$$;

revoke all on function public.estimation_add_project_custom_calculation(uuid,jsonb,uuid) from public,anon;
grant execute on function public.estimation_add_project_custom_calculation(uuid,jsonb,uuid) to authenticated;

revoke all on function public.estimation_run_custom_calculator_test(uuid,text,jsonb,numeric,numeric) from public,anon;
revoke all on function public.estimation_verify_custom_calculator(uuid,text) from public,anon;
revoke all on function public.estimation_submit_custom_calculator(uuid) from public,anon;
revoke all on function public.estimation_approve_custom_calculator(uuid,text) from public,anon;
revoke all on function public.estimation_verify_technical_package_version(uuid,text) from public,anon;
revoke all on function public.estimation_submit_technical_package_version(uuid) from public,anon;
revoke all on function public.estimation_approve_technical_package_version(uuid,text) from public,anon;
grant execute on function public.estimation_run_custom_calculator_test(uuid,text,jsonb,numeric,numeric) to authenticated;
grant execute on function public.estimation_verify_custom_calculator(uuid,text) to authenticated;
grant execute on function public.estimation_submit_custom_calculator(uuid) to authenticated;
grant execute on function public.estimation_approve_custom_calculator(uuid,text) to authenticated;
grant execute on function public.estimation_verify_technical_package_version(uuid,text) to authenticated;
grant execute on function public.estimation_submit_technical_package_version(uuid) to authenticated;
grant execute on function public.estimation_approve_technical_package_version(uuid,text) to authenticated;

-- Package source is stored as structured evidence-bearing data, not executable code.
with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
seed_packages as (
  select * from (values
    ('PAINT-01','Painting, Surface Preparation & Screeding','PAINT-01-r3-draft','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html','CEO benchmarks + cited supplementary research; provisional values remain draft.'),
    ('FX-02','Decorative Effects & Specialist Finishes','FX-02-r2-draft','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html','CEO methods and partial benchmarks; exact product identity, unit, yield and productivity need validation.'),
    ('CE-03','Ceilings & Drywall Systems','CE-03-r1-draft','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html','Research-based draft assemblies; local product, substrate, anchorage and productivity validation pending.')
  ) as p(package_code,package_name,revision_code,source_document,source_summary)
),
inserted_packages as (
  insert into public.estimation_technical_packages(company_id,package_code,package_name,description,source_document,owner_source)
  select d.company_id,p.package_code,p.package_name,p.source_summary,p.source_document,'user_supplied_consolidated_technical_prototype'
  from davejoe d cross join seed_packages p
  on conflict(company_id,package_code) do update
    set package_name=excluded.package_name,description=excluded.description,
        source_document=excluded.source_document,updated_at=now()
  returning id,company_id,package_code
),
seed_defs as (
 select 'PAINT-01'::text package_code, jsonb_build_object(
  'package_revision','PAINT-01-r3-draft','source_document','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html',
  'source_date','2026-12-13','scope',jsonb_build_array('masonry painting','surface preparation','wall defect treatment','wall screeding','painting labour','screeding labour','field validation'),
  'out_of_scope',jsonb_build_array('wood painting','metal painting','artistic patterns','stencils','specialist exterior surface work'),
  'ceo_benchmarks',jsonb_build_object(
    'emulsion_m2_per_litre_per_coat',8,
    'satin_m2_per_litre_per_coat',jsonb_build_object('min',10,'max',12,'planning_value',10),
    'screed_site_mix_per_approx_60m2',jsonb_build_object('paint_litres',40,'pop_plaster_bags',1,'adhesive_kg',jsonb_build_object('min',2,'max',3,'planning_value',3)),
    'ready_made_putty_20l_m2',jsonb_build_object('min',20,'max',25,'planning_value',20),
    'screeding_productivity_m2_per_worker_day',jsonb_build_object('normal_min',50,'normal_max',60,'planning_value',55,'favourable_min',80,'favourable_max',100,'favourable_requires_evidence',true)
  ),
  'assumptions_and_holds',jsonb_build_array(
    'POP plaster bag mass is not assumed; keep bag as the unit until exact net mass is verified.',
    'Never convert litres to kilograms without exact product density.',
    'Three-coat screed yield has no default; require field measurement.',
    'Adhesive 3kg planning value is within a 2–3kg CEO range and remains provisional.',
    'Sanding is a separate activity and must not be silently included in screeding productivity.',
    'Primer before screed is only allowed where a compatible system requires it.'
  ),
  'method_routes',jsonb_build_array(
    jsonb_build_object('code','new_plaster_direct_paint','stages',jsonb_build_array('inspect and confirm sound/dry substrate','clean and prepare','select compatible primer','apply specified finish coats','inspect')),
    jsonb_build_object('code','new_plaster_screed_then_paint','stages',jsonb_build_array('inspect and confirm substrate readiness','pre-prime only if compatible','apply screed','cure/dry','sand and remove dust','prime','inspect and spot fill','sand, dust and spot-prime repairs','apply topcoats')),
    jsonb_build_object('code','previously_painted_sound','stages',jsonb_build_array('clean','degloss if required','adhesion test','local repairs','prime only where specified','recoat')),
    jsonb_build_object('code','previously_painted_poor','stages',jsonb_build_array('remove failed coating and unsound screed','repair or rescreed affected areas','dry and prepare','prime','recoat'))
  ),
  'decision_rules',jsonb_build_array(
    jsonb_build_object('condition','active_damp_or_leak','action','block_painting_until_cause_treated_and_technically_cleared'),
    jsonb_build_object('condition','active_mould_or_algae','action','block_painting_until_cause_treated_and_verified'),
    jsonb_build_object('condition','structural_movement_or_widening_crack','action','refer_for_technical_investigation_and_block'),
    jsonb_build_object('condition','hollow_or_debonded_plaster_or_screed','action','remove_or_repair_and_reinspect_before_release'),
    jsonb_build_object('condition','sound_previous_paint','action','do_not_blanket_rescreed; clean_degloss_and_test')
  ),
  'inspection_evidence',jsonb_build_array('moisture meter readings with mode, unit and dry-area reference','pH where relevant','adhesion test','ambient relative humidity and temperature','root-cause investigation and readiness sign-off'),
  'formula_rules',jsonb_build_array('topcoat litres = net area × coats ÷ verified m²/L/coat','pre-screed primer, final primer and measured spot-primer are separate stages','screed/filler quantity = measured area × verified full-build yield, or thickness × verified density/rate','activity hours = sum(quantity ÷ approved daily productivity × 8h)','drying/recoat time is scheduling time, not productive labour hours'),
  'product_coverage_reference_m2_per_litre_per_coat',jsonb_build_array(
    jsonb_build_object('product_type','emulsion','value',8,'origin','CEO','validation','pending_product_sku_tds_and_trials'),
    jsonb_build_object('product_type','satin','min',10,'max',12,'planning_value',10,'origin','CEO','validation','pending_product_sku_tds_and_trials'),
    jsonb_build_object('product_type','matt','value',10,'origin','supplementary_research','validation','illustrative_not_davejoe_approved'),
    jsonb_build_object('product_type','silk','value',10,'origin','supplementary_research','validation','illustrative_not_davejoe_approved'),
    jsonb_build_object('product_type','weather_shield_smooth','value',10,'origin','supplementary_research','validation','illustrative_not_davejoe_approved'),
    jsonb_build_object('product_type','textured_exterior','value',6,'origin','supplementary_research','validation','illustrative_not_davejoe_approved'),
    jsonb_build_object('product_type','masonry_primer_or_sealer','value',8,'origin','supplementary_research','validation','exact_sku_required')
  ),
  'productivity_reference_m2_per_worker_day',jsonb_build_array(
    jsonb_build_object('activity','general_preparation','value',80,'status','provisional'),
    jsonb_build_object('activity','manual_hard_screed_sanding','value',80,'status','unverified_trial_assumption'),
    jsonb_build_object('activity','primer_per_coat','value',80,'status','provisional'),
    jsonb_build_object('activity','first_internal_topcoat','value',100,'status','provisional'),
    jsonb_build_object('activity','later_internal_topcoat','value',120,'status','provisional'),
    jsonb_build_object('activity','ceiling_paint_per_coat','value',80,'status','provisional'),
    jsonb_build_object('activity','exterior_paint_per_coat','value',80,'status','provisional'),
    jsonb_build_object('activity','screeding','min',50,'max',60,'planning_value',55,'status','ceo_benchmark_to_field_validate')
  ),
  'field_validation_protocol','Minimum three comparable accepted trials per method, exact SKU, substrate and coat count. Record dimensions, condition/moisture, product/batch, thickness, issue/return/used/residue/waste, task hours by activity/trade and quality result.',
  'labour_activity_rate_references',jsonb_build_array(
    jsonb_build_object('activity','general_preparation','value',80,'unit','m²/worker-day','status','provisional','source','PAINT-01 technical package'),
    jsonb_build_object('activity','manual_sanding','value',80,'unit','m²/worker-day','status','unverified_trial_assumption','source','PAINT-01 technical package'),
    jsonb_build_object('activity','primer_application','value',80,'unit','m²/worker-day','status','provisional'),
    jsonb_build_object('activity','first_internal_topcoat','value',100,'unit','m²/worker-day','status','provisional'),
    jsonb_build_object('activity','subsequent_internal_topcoat','value',120,'unit','m²/worker-day','status','provisional'),
    jsonb_build_object('activity','ceiling_paint_per_coat','value',80,'unit','m²/worker-day','status','provisional'),
    jsonb_build_object('activity','exterior_paint_per_coat','value',80,'unit','m²/worker-day','status','provisional'),
    jsonb_build_object('activity','screeding','min',50,'max',60,'planning_value',55,'unit','m²/worker-day','status','CEO_benchmark_to_field_validate')
  ),
  'product_coverage_references',jsonb_build_array(
    jsonb_build_object('product','Shield Easyliving Emulsion','brand','Finecoat / Shield','category','Emulsion','coverage_m2_per_litre',8,'published_range','8–10','source_url','https://chemstargroup.com/services/shield-easyliving-emulsion/','status','reference_only_unapproved'),
    jsonb_build_object('product','Shield Excel Emulsion','brand','Finecoat / Shield','category','Matt','coverage_m2_per_litre',12,'published_range','12–14','source_url','https://chemstargroup.com/services/shield-excel-emulsion/','status','reference_only_unapproved'),
    jsonb_build_object('product','Shield Silk Emulsion','brand','Finecoat / Shield','category','Silk / soft sheen','coverage_m2_per_litre',13,'published_range','13–15','source_url','https://chemstargroup.com/services/shield-silk-emulsion/','status','reference_only_unapproved'),
    jsonb_build_object('product','Shield Premium Alkyd Gloss','brand','Finecoat / Shield','category','Gloss','coverage_m2_per_litre',10,'published_range','10–12','source_url','https://chemstargroup.com/services/shield-premium-alkyd-gloss/','status','reference_only_unapproved'),
    jsonb_build_object('product','Finecoat Acrylic Textured','brand','Finecoat / Shield','category','High-build texture','coverage_m2_per_litre',1.25,'published_range','1.25–1.5','source_url','https://chemstargroup.com/services/finecoat-acrylic-textured-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Cashmere','brand','Plascon','category','Matt','coverage_m2_per_litre',10,'published_range','10','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Double Velvet','brand','Plascon','category','Satin','coverage_m2_per_litre',12.7,'published_range','12.7','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Wall & All','brand','Plascon','category','Weather shield','coverage_m2_per_litre',13,'published_range','13','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Micatex','brand','Plascon','category','Textured exterior','coverage_m2_per_litre',6,'published_range','6','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Plaster Primer','brand','Plascon','category','Primer','coverage_m2_per_litre',5,'published_range','5','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Alkali Resistant Plaster Primer','brand','Plascon','category','Primer','coverage_m2_per_litre',12.5,'published_range','12.5','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Plascon Universal Undercoat','brand','Plascon','category','Primer','coverage_m2_per_litre',14,'published_range','14','source_url','https://pcmnigeria.site/plascon-paint/','status','reference_only_unapproved'),
    jsonb_build_object('product','Dulux UK Paint Mixing Eggshell','brand','Dulux','category','Eggshell','coverage_m2_per_litre',16,'published_range','up to 16','source_url','https://www.dulux.co.uk/en/products/dulux-paint-mixing-eggshell/cccId_1187422','status','UK_reference_only_unapproved'),
    jsonb_build_object('product','Zinsser Cover Stain','brand','Zinsser','category','Primer','coverage_m2_per_litre',9.8,'published_range','9.8','source_url','https://zinsseruk.com/products/cover-stain','status','UK_reference_only_unapproved')
  ),
  'product_selection_rules',jsonb_build_array(
    'CEO emulsion 8m²/L/coat and satin 10–12m²/L/coat remain separate CEO benchmarks.',
    'Published reference products do not become Davejoe-approved products until exact local SKU, pack, current TDS, substrate and field trial are recorded.',
    'Primer is normally one coat; a second coat is only specified for the compatible undercoat or stain-blocking system.',
    'Filler, sandpaper and masking tape have no fixed consumption rate; record measured defects, sanding area and masking length.',
    'Ready-tinted paint has no separate colour-paste quantity. For neutral base pigment, store the approved colour formula and dosage; never apply a generic tint ratio.'
  ),
  'acceptance_tests',jsonb_build_array(
    jsonb_build_object('case','250m2 emulsion, 2 coats, 8m2/L/coat','expected_base_litres',62.5,'waste_rate',0.10,'expected_planned_litres',68.75,'pack_size_litres',20,'expected_packs',4),
    jsonb_build_object('case','60m2 site-mix screed','paint_litres',40,'POP_plaster_bags',1,'adhesive_kg',3,'waste_rate',0),
    jsonb_build_object('case','100m2 ready-made putty at 20m2 per 20L','expected_litres',100),
    jsonb_build_object('case','3-coat screed with unknown full-build yield','expected','block final quantity')
  )
 ) definition
 union all
 select 'FX-02',jsonb_build_object(
  'package_revision','FX-02-r2-draft','source_document','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html',
  'source_date','2026-12-14','scope',jsonb_build_array('limewash','polished stucco or Venetian plaster','Travertino','Velvet or Velveto','Savanna','Royal Palace','Marmorino','Cashmere or suede','metallic silk','pearl finishes','glaze or colour wash','decorative concrete','antique or crackle','raised stencil','hand-painted marble effects','custom decorative finish'),
  'ceo_benchmarks',jsonb_build_array(
    jsonb_build_object('service','limewash','pack_quantity',40,'pack_unit','L','coverage_m2_min',25,'coverage_m2_max',30,'planning_coverage_m2',25,'passes',2,'basis','assumed_complete_build','validation','product_pack_and_dilution_pending'),
    jsonb_build_object('service','stucco','pack_quantity',10,'pack_unit','kg','coverage_m2_min',30,'coverage_m2_max',50,'planning_coverage_m2',30,'passes',3,'basis','assumed_full_three_pass_build','validation','exact_sku_yield_burnishing_scope_pending'),
    jsonb_build_object('service','travertino','pack_quantity',20,'pack_unit','L','coverage_m2_min',10,'coverage_m2_max',15,'planning_coverage_m2',10,'passes',2,'basis','assumed_full_two_layer_build','validation','exact_pack_label_thickness_sealer_and_productivity_pending'),
    jsonb_build_object('service','velvet','pack_quantity',3,'reported_units',jsonb_build_array('kg','L'),'coverage_m2_min',12,'coverage_m2_max',15,'planning_coverage_m2',12,'passes',2,'basis','reference_assumption','validation','mass_and_volume_scenarios_must_remain_separate')
  ),
  'staged_methods',jsonb_build_array(
    jsonb_build_object('service','limewash','stages',jsonb_build_array('substrate and sample approval','prepare substrate','apply specified limewash passes','inspect finish and curing')),
    jsonb_build_object('service','stucco','stages',jsonb_build_array('prepare substrate','apply tinted base coats','build specified plaster passes','burnish/polish only if included in approved method','seal if system specifies','inspect')),
    jsonb_build_object('service','travertino','stages',jsonb_build_array('prepare and prime as required','apply light first layer','apply heavier patterned second layer','tool relief to approved sample','seal if specified')),
    jsonb_build_object('service','savanna','stages',jsonb_build_array('light texture coat','heavy texture coat with Travertino brush pattern','dry fully','light abrasion','separate Velvet or Chess finish')),
    jsonb_build_object('service','royal_palace','stages',jsonb_build_array('matched matt base paint','selected Royal Palace decorative product','inspect sample under project lighting'))
  ),
  'calculator_model','Represent each finish as independent configurable layers. Each layer has name, unit (L/kg/pack), basis (coverage/per/full), rate, coats or passes, optional main flag, product identity and evidence. Do not combine units. A full-build rate already includes the stated full layer build and must not be multiplied by coat count again.',
  'formula_basis',jsonb_build_object('coverage','area × passes ÷ m² per unit','per','area × passes × consumption per m²','full','area × full-build consumption per m²'),
  'holds',jsonb_build_array(
    'Unknown Savannah and Chess product identities and yields block final quantity.',
    'Royal Palace exact SKU and coverage are pending; no default yield.',
    'Velvet mass and volume reports are separate scenarios; never convert kg to L without exact density.',
    'Travertino pack label unit, thickness, sealer and productivity require confirmation.',
    'A full-build basis requires field trial before changing thickness or number of passes.'
  ),
  'waste_policy',jsonb_build_object('planning_rate',0.10,'ceo_reference_max',0.15,'above_10_percent_requires_documented_technical_and_management_approval',true,'avoid_double_counting_embedded_yield_loss',true),
  'field_validation_protocol','At least three accepted trials for each exact decorative SKU and build on the same substrate. Capture actual unit, pack, thickness, layers, batch, usage, residue, waste, finish acceptance and labour activities.',
  'ceo_productivity_references',jsonb_build_array(
    jsonb_build_object('service','limewash','value',60,'unit','m²/worker-day','status','CEO_reported_on_prepared_wall','scope','application only; preparation/base separately'),
    jsonb_build_object('service','stucco','value',30,'unit','m²/worker-day','status','CEO_reported','scope','application only; preparation/base/burnishing scope to confirm')
  ),
  'manufacturer_reference_yields',jsonb_build_array(
    jsonb_build_object('product','Bauwerk Limewash','yield','10–15m²/L/coat on prep coat; 7–10m²/L on raw absorbent walls; two coats','source_url','https://www.bauwerkcolour.com/en-us/lime-paint-surface-guides-mixed-or-repaired-surface','accessed','2026-12-13','status','separate product reference; not substituted for CEO pack yield'),
    jsonb_build_object('product','Stucco Italiano Grassello','yield','0.75kg/m² after three coats; 7kg and 20kg packs','source_url','https://stuccoitaliano.com/wp-content/uploads/2023/04/Grassello_TDS_Stucco_Italiano_190124.pdf','pages','1–3','accessed','2026-12-13','status','separate SKU reference; 10kg would cover about 13.3m²'),
    jsonb_build_object('product','San Deco Travertino','yield','1.8–2.5kg/m²; steel trowel; two coats','source_url','https://sandeco.com.tr/en/product/travertino/','accessed','2026-12-13','status','separate kg-based SKU reference'),
    jsonb_build_object('product','Colorificio Veneto Travertino','yield','0.7–0.8kg/m² per coat','source_url','https://colorificioveneto.com/en/products/lime-based-line/travertino/','accessed','2026-12-13','status','per-coat mass reference; not comparable to litre pack without density'),
    jsonb_build_object('product','Silkcoat Velvetto','yield','250–350g/m²; 3kg and 10kg packs; same-colour base and two applications','source_url','https://silkcoat.com/en/products/effect-paints/velvetto/','accessed','2026-12-13','status','mass-based reference; confirm consumption basis'),
    jsonb_build_object('product','Tikkurila Taika Glaze','yield','8–12m²/L depending on method','source_url','https://tikkurila.com/products/taika-glaze','accessed','2026-12-13','status','glaze reference only'),
    jsonb_build_object('product','Silkcoat / Novacolor decorative catalogue','yield','Cashmere, pearl, metallic, Magico, Arteco, Cracos, Dune Opaco candidate families; exact rate pending','source_urls',jsonb_build_array('https://silkcoat.com/en/products/effect-paints/','https://www.novacolor.it/en/products/metallics/dune-opaco/'),'accessed','2026-12-13','status','candidate catalogue only')
  ),
  'application_examples_60m2',jsonb_build_array(
    jsonb_build_object('service','limewash','base_quantity',96,'unit','L','with_10_percent_illustrative_allowance',105.6,'purchase_packs_40L',3),
    jsonb_build_object('service','stucco','base_quantity',20,'unit','kg','with_10_percent_illustrative_allowance',22,'purchase_packs_10kg',3),
    jsonb_build_object('service','stucco_tinted_base','assumed_coverage_m2_per_litre_per_coat',8,'coats',2,'base_quantity',15,'unit','L','with_10_percent_illustrative_allowance',16.5,'status','assumption_requires_product_confirmation'),
    jsonb_build_object('service','limewash_labour','person_hours',8,'basis','60m² at 60m² per 8-hour worker-day; prep/base separate'),
    jsonb_build_object('service','stucco_labour','person_hours',16,'basis','60m² at 30m² per 8-hour worker-day; prep/base/protection separate')
  ),
  'pigment_and_batch_controls',jsonb_build_array(
    'Many decorative products are imported neutral bases requiring approved pigment dosage. Store supplier, exact SKU, lot, original net mass/volume, approved colour formula, dosage, dilution and expiry.',
    'Colour and batch must match for compatible stock allocation. Do not apply generic tint ratios.',
    'A separate protective sealer is included only where the exact decorative system specifies it.'
  ),
  'product_references',jsonb_build_array('Silkcoat','San Deco','Dr Smart Luster/Royal','Ignite Savannah','Double Design','San Marco','Stucco Italiano West Africa','Dr Smart Savannah social reference'),
  'acceptance_tests',jsonb_build_array(
    jsonb_build_object('case','Limewash 40L pack, planning 25m2 coverage','expected_litres_per_m2',1.6,'passes',2),
    jsonb_build_object('case','Stucco 10kg pack at 30m2 full three-pass build','expected_kg_per_m2',0.3333333333),
    jsonb_build_object('case','Travertino 20L pack at 10m2 full two-layer build','expected_litres_per_m2',2),
    jsonb_build_object('case','Velvet 3kg/12m2 and 3L/12m2 scenarios','expected','keep as independent unit scenarios'),
    jsonb_build_object('case','Savanna then separate Velvet or Chess layer','expected','separate material rows and no invented yield')
  )
 )
 union all
 select 'CE-03',jsonb_build_object(
  'package_revision','CE-03-r1-draft','source_document','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html',
  'source_date','2026-12-16','scope',jsonb_build_array('gypsum board ceilings','non-loadbearing drywall partitions','exposed 600x600 suspended T-grid ceilings'),
  'inactive_services',jsonb_build_array('traditional cast POP ceilings are inactive for new work; preserve historical records','POP-based wall screeding remains active under PAINT-01'),
  'draft_assemblies',jsonb_build_object(
    'gypsum_ceiling',jsonb_build_object('reference_system','British Gypsum MF example','primary_secondary_centres_mm',jsonb_build_array(1200,450),'hanger_edge_centres_mm',jsonb_build_array(1200,600),'screw_spacing_mm',jsonb_build_object('max',230,'ends_perimeter',150),'status','manufacturer_example_not_approved_local_system'),
    'drywall_partition',jsonb_build_object('reference_system','British Gypsum GypWall example','stud_spacing_mm',600,'screw_spacing_mm',300,'status','manufacturer_example_not_approved_local_system'),
    'suspended_grid',jsonb_build_object('reference_system','Armstrong Prelude-like example','face_mm',24,'main_runner_length_m',3.6,'status','verify exact T15/T24 and manufacturer data')
  ),
  'system_selection_inputs',jsonb_build_array('system ID and revision','field drawings','manufacturer TDS','ceiling void/drop','substrate and anchor assessment','loads and point loads','board/tile edge and weight','fire/acoustic/moisture requirements','services and access','responsible technical owner'),
  'method_routes',jsonb_build_array(
    jsonb_build_object('service','gypsum_ceiling','stages',jsonb_build_array('survey soffit/services/levels','coordinate services','select approved assembly','verify anchors/supports','set primary and secondary framing','inspect before concealment','install board with supported and staggered joints','fasten','tape/joint/finish','paint only if included')),
    jsonb_build_object('service','drywall_partition','stages',jsonb_build_array('confirm non-loadbearing scope and height','define movement head and fire/acoustic needs','set out tracks and studs','frame jambs/headers/backing','coordinate services','inspect insulation/services before closure','board both sides','seal/tape/joint/finish')),
    jsonb_build_object('service','suspended_t_grid','stages',jsonb_build_array('balance tile border layout','install wall angle and hangers','align runners and tees','support fixtures independently','install compatible undamaged tiles','inspect level and squareness'))
  ),
  'geometry_and_quantity_rules',jsonb_build_array(
    'Gypsum board face area includes measured gross ceiling and developed fascia/curved faces multiplied by layer count; area-only result is a lower bound and gives no cutting/opening credit.',
    'Drywall board area = wall length × height × (layers on side A + layers on side B); add measured jambs, headers, backing, tracks, seals and insulation as separate components.',
    'Stud quantity = ceil(length / approved stud spacing) + 1 + measured jamb extras; spacing is from selected tested assembly.',
    'T-grid tile count uses balanced rectangular cell layout; a 6m × 5m example has 90 positions, not 84 area-rounded positions.',
    'Main runners, short/long tees and hanger positions must be derived from the approved grid drawing; area benchmarks are cross-check only.',
    'No generic splice or automatic offcut reuse; cutting and slot geometry need an explicit layout.'
  ),
  'safety_holds',jsonb_build_array('structural and fixing review for actual substrate','approved load and point-load assessment','fixture and service support independent where required','fire/acoustic classification applies to the complete tested assembly','work at height, isolation, dust control and PPE','competent technical/engineering review before commercial release'),
  'productivity','No labour productivity rates were supplied or validated. Keep framing, board installation, jointing/taping, sanding/finishing, setup, handling and inspections as separate unpriced activities pending field validation.',
  'manufacturer_reference_quantities',jsonb_build_object(
    'gypsum_ceiling',jsonb_build_object('system','British Gypsum GypCeiling MF C100016','primary_secondary_centres_mm',jsonb_build_array(1200,450),'hangers_and_perimeter_fixings_mm',jsonb_build_array(1200,600),'board_screw_spacing_mm',jsonb_build_object('maximum',230,'ends_perimeter',150),'sources',jsonb_build_array('https://www.british-gypsum.com/Specification/White-Book-Specification-Selector/ceilings/gypceiling-mf/c100016-en','https://www.british-gypsum.com/products/metal-products/gypframe-mf7-primary-support-channel','https://www.british-gypsum.com/products/metal-products/gypframe-mf5-ceiling-section'),'status','manufacturer_example_not_approved_local_system'),
    'drywall_partition',jsonb_build_object('system','British Gypsum GypWall A206138 MR2','stud_centres_mm',600,'screw_spacing_mm',300,'source_url','https://www.british-gypsum.com/Specification/White-Book-Specification-Selector/internal-partitions-walls/gypwall-single-frame/a206138-mr2-en','status','manufacturer_example_not_approved_local_system'),
    't_grid',jsonb_build_object('system','Knauf Ceiling Solutions Armstrong PRELUDE 24 NT+','face_mm',24,'main_runner_length_mm',3600,'main_runner_spacing_mm',1200,'cross_tee_1200_mm',1200,'cross_tee_600_mm',600,'tile_positions_per_m2',2.78,'main_runner_linear_m_per_m2',0.84,'cross_tee_1200_linear_m_per_m2',1.67,'cross_tee_600_linear_m_per_m2',0.84,'hanger_positions_per_m2',0.70,'wall_angle','Actual perimeter','source_url','https://knauf.com/api/download-center/v1/assets/c83c2403-17f7-46fe-877f-1064986881ea?country=dk&download=true','valid_from','2025-09','status','manufacturer_area_benchmark_not_final_room_layout')
  ),
  'layout_and_optimisation_rules',jsonb_build_array(
    'For a balanced 6m × 5m T-grid example, use 10 module bays along 6m and nine across 5m (two 400mm borders plus seven 600mm bays) giving 90 tile positions before allowance; area-only rounding gives 84 and is not accepted.',
    'The area benchmarks for runners, tees and hangers are cross-checks only. The final layout must retain slot/connector positions, room border geometry, actual T15/T24 and approved fixing schedule.',
    'Board nesting must retain support alignment, staggered seams, kerf, trim, edge/face and offcut identity. Do not automatically credit an offcut without dimensional and condition match.',
    'No generic splice for ceiling members or drywall studs when stock is shorter than required; hold for approved system detail.'
  ),
  'technical_sources',jsonb_build_array(
    jsonb_build_object('name','British Gypsum GypCeiling MF C100016','url','https://www.british-gypsum.com/Specification/White-Book-Specification-Selector/ceilings/gypceiling-mf/c100016-en','accessed','2026-12-16'),
    jsonb_build_object('name','British Gypsum GypWall A206138 MR2','url','https://www.british-gypsum.com/Specification/White-Book-Specification-Selector/internal-partitions-walls/gypwall-single-frame/a206138-mr2-en','accessed','2026-12-16'),
    jsonb_build_object('name','Knauf Ceiling Solutions Armstrong PRELUDE 24 NT+','url','https://knauf.com/api/download-center/v1/assets/c83c2403-17f7-46fe-877f-1064986881ea?country=dk&download=true','accessed','2026-12-16'),
    jsonb_build_object('name','OWA suspended ceiling installation','url','https://owa-ceilings.co.uk/solutions/suspended-ceiling-installation/','accessed','2026-12-16')
  ),
  'acceptance_tests',jsonb_build_array(
    jsonb_build_object('case','30m2 ceiling plus 4.2m2 fascia','expected_developed_area_m2',34.2),
    jsonb_build_object('case','10m × 3m drywall, one layer each side','expected_board_area_m2',60),
    jsonb_build_object('case','balanced 6m × 5m grid','expected_tile_positions',90),
    jsonb_build_object('case','600mm secondary spacing against 450mm reference example','expected','technical flag, do not assume universal rule'),
    jsonb_build_object('case','stock length shorter than wall height','expected','flag; do not create generic splice'),
    jsonb_build_object('case','draft assembly transferred to estimate','expected','technical hold persists')
  )
 ) definition
)
insert into public.estimation_technical_package_versions(
 company_id,package_id,version_number,revision_code,status,validation_status,definition,evidence_refs,
 source_summary,demo_only,commercial_eligible
)
select p.company_id,p.id,1,s.revision_code,'draft','pending_validation',d.definition,
 jsonb_build_array(jsonb_build_object('type','user_supplied_source','file','Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html','section',s.package_code)),
 s.source_summary,true,false
from davejoe dj
cross join seed_packages s
join inserted_packages p on p.company_id=dj.company_id and p.package_code=s.package_code
join seed_defs d on d.package_code=s.package_code
where not exists (
 select 1 from public.estimation_technical_package_versions v
 where v.package_id=p.id and v.revision_code=s.revision_code
);

-- Reusable service templates are stored as data. Missing yields and provisional standards
-- are intentionally represented as holds, not as zero-consumption defaults.
with davejoe as (
 select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
 select * from (values
 ('PAINT-01','PAINT-EMULSION','Masonry emulsion topcoat','painting','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coats","type":"number","required":true},{"key":"coverage_m2_per_litre","type":"number","unit":"m²/L","required":true},{"key":"waste_rate","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"coats"},{"op":"add","args":[{"op":"const","value":1},{"op":"input","key":"waste_rate"}]}]},{"op":"input","key":"coverage_m2_per_litre"}]}'::jsonb,
  '{"product_stage":"topcoat","default_inputs":{"coverage_m2_per_litre":8,"waste_rate":0.1},"input_defaults_are_provisional":true,"pack_rounding":"aggregate identical exact SKU and pack first; then ceil(total/pack_size)","example":{"area_m2":250,"coats":2,"coverage_m2_per_litre":8,"waste_rate":0.1,"expected_litres":68.75,"pack_size_litres":20,"packs":4}}'::jsonb,
  '["Prepare and verify substrate","Apply compatible primer as a separate stage","Apply topcoat coats","Inspect coverage and finish"]'::jsonb,
  '["Use exact product SKU and current TDS coverage","Use net measured area after openings","Primer and finish paint remain separate SKU rows"]'::jsonb,
  '["Verify colour, batch, adhesion and finish","Record actual used and residual paint"]'::jsonb,
  '["Do not paint over active damp, mould or unresolved substrate failure"]'::jsonb,
  '["CEO benchmark: 8 m²/L/coat","Exact product coverage and 3 comparable site trials pending"]'::jsonb,
  'pending_validation'),
 ('PAINT-01','PAINT-SATIN','Masonry satin topcoat','painting','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coats","type":"number","required":true},{"key":"coverage_m2_per_litre","type":"number","unit":"m²/L","required":true},{"key":"waste_rate","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"coats"},{"op":"add","args":[{"op":"const","value":1},{"op":"input","key":"waste_rate"}]}]},{"op":"input","key":"coverage_m2_per_litre"}]}'::jsonb,
  '{"product_stage":"topcoat","default_inputs":{"coverage_m2_per_litre":10,"coverage_range_m2_per_litre":[10,12],"waste_rate":0.1},"default_is_provisional":true}'::jsonb,
  '["Verify substrate and finish sample","Apply system-compatible primer as separate row","Apply satin coats","Inspect"]'::jsonb,
  '["CEO range 10–12 m²/L/coat; planning value 10 only","Use exact SKU TDS before commercial use"]'::jsonb,
  '["Inspect sheen, colour, adhesion and coverage"]'::jsonb,
  '["Block until active damp/mould/substrate defects are cleared"]'::jsonb,
  '["CEO benchmark in supplied package","Product-specific TDS and trials pending"]'::jsonb,
  'pending_validation'),
 ('PAINT-01','SCREED-READY-PUTTY','Ready-made wall putty screeding','surface_preparation_screeding','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coverage_m2_per_20l_pack","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"const","value":20}]},{"op":"input","key":"coverage_m2_per_20l_pack"}]}'::jsonb,
  '{"default_inputs":{"coverage_m2_per_20l_pack":20},"coverage_range_m2_per_20l_pack":[20,25],"pack_unit":"L","default_is_provisional":true,"example":{"area_m2":100,"coverage_m2_per_20l_pack":20,"expected_litres":100}}'::jsonb,
  '["Confirm substrate readiness","Apply the specified full-build coats","Allow curing/drying","Sand as a separate measured activity","Remove dust and inspect"]'::jsonb,
  '["Two coats normal; third coat requires an approved measured basis","No default three-coat yield"]'::jsonb,
  '["Record thickness, smoothness and defects after sanding"]'::jsonb,
  '["Block active damp, mould, movement or debonded substrate"]'::jsonb,
  '["CEO benchmark: 20L covers approximately 20–25m²","Exact product SKU, thickness and trial pending"]'::jsonb,
  'pending_validation'),
 ('PAINT-01','SCREED-SITE-MIX','POP-based wall screed site mix','surface_preparation_screeding','batch',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"batch_yield_m2","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"batch_yield_m2"}]}'::jsonb,
  '{"default_inputs":{"batch_yield_m2":60},"ingredients_per_batch":[{"name":"POP paint","quantity":40,"unit":"L","note":"two 20L units"},{"name":"POP plaster","quantity":1,"unit":"bag","note":"Do not assume net bag mass"},{"name":"Adhesive","quantity":3,"unit":"kg","range_kg":[2,3],"provisional":true}],"application_coats":2,"third_coat_yield":null,"sanding_is_separate":true}'::jsonb,
  '["Inspect and confirm substrate","Apply measured mix by approved full build","Cure and dry","Sand as separate activity","Remove dust and inspect"]'::jsonb,
  '["Batch yield approximately 60m²; verify with field trials","Adhesive planning basis 3kg within CEO 2–3kg range","Third-coat yield unknown; block if third coat selected"]'::jsonb,
  '["Record actual batch usage, thickness, residue and quality"]'::jsonb,
  '["No assumed plaster bag mass","No L-to-kg conversion without exact density"]'::jsonb,
  '["CEO batch basis in supplied package","3 comparable accepted site trials required"]'::jsonb,
  'pending_validation'),
 ('PAINT-01','SCREED-PRODUCTIVITY','Screeding labour productivity','labour_productivity','m²/worker-day',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"productivity_m2_per_day","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"productivity_m2_per_day"}]}'::jsonb,
  '{"default_inputs":{"productivity_m2_per_day":55},"normal_range_m2_per_worker_day":[50,60],"favourable_range_m2_per_worker_day":[80,100],"favourable_requires_trial_evidence":true,"excludes_sanding":true}'::jsonb,
  '["Measure actual area","Record screeding hours separately","Record sanding hours separately"]'::jsonb,
  '["Planning midpoint 55m²/worker-day; validate by substrate, access, thickness and crew"]'::jsonb,
  '["Separate application and sanding time"]'::jsonb,
  '["Apply PPE and dust controls"]'::jsonb,
  '["CEO benchmark, field validation still required"]'::jsonb,
  'pending_validation'),
 ('PAINT-01','PAINT-ACTIVITY-PRODUCTIVITY','Painting activity labour productivity','labour_productivity','worker-days',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"activity_count","type":"number","required":true},{"key":"productivity_m2_per_worker_day","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"activity_count"}]},{"op":"input","key":"productivity_m2_per_worker_day"}]}'::jsonb,
  '{"provisional_activity_rates_m2_per_worker_day":{"general_preparation":80,"manual_sanding":80,"primer_application":80,"first_internal_topcoat":100,"subsequent_internal_topcoat":120,"ceiling_paint_per_coat":80,"exterior_paint_per_coat":80},"manual_sanding_status":"unverified_trial_assumption","no_labour_cost_rate_supplied":true,"all_rates_require_field_validation":true,"activity_count":"Use 1 for one operation or actual number of repeated coats/passes; do not merge different activities."}'::jsonb,
  '["Record each activity as a separate task","Record task quantity and actual person-hours","Separate drying/recoat time from productive hours"]'::jsonb,
  '["Planning formula only; choose the activity-specific provisional rate explicitly","No labour cost rate is implied by a productivity rate"]'::jsonb,
  '["Compare output and hours separately for preparation, sanding, primer and each topcoat"]'::jsonb,
  '["Use dust control, appropriate PPE and safe access for sanding/ceiling/exterior work"]'::jsonb,
  '["PAINT-01 source activity rates; three comparable accepted trials per method pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-LIMEWASH','Limewash decorative finish','decorative_effects','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coverage_m2_per_40l_pack","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"const","value":40}]},{"op":"input","key":"coverage_m2_per_40l_pack"}]}'::jsonb,
  '{"default_inputs":{"coverage_m2_per_40l_pack":25},"coverage_range_m2_per_40l_pack":[25,30],"passes":2,"basis":"assumed_complete_build","default_is_provisional":true,"pack_label_and_dilution_pending":true}'::jsonb,
  '["Approve live substrate sample","Prepare surface","Apply the specified limewash passes","Inspect finish"]'::jsonb,
  '["40L covers 25–30m² as CEO benchmark","Draft planning coverage 25m² per 40L pack","Confirm both passes are included"]'::jsonb,
  '["Approve colour and appearance under project lighting"]'::jsonb,
  '["Follow exact product TDS/SDS"]'::jsonb,
  '["CEO range supplied; product identity and field yield pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-STUCCO','Polished stucco / Venetian plaster','decorative_effects','kg',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coverage_m2_per_10kg_pack","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"const","value":10}]},{"op":"input","key":"coverage_m2_per_10kg_pack"}]}'::jsonb,
  '{"default_inputs":{"coverage_m2_per_10kg_pack":30},"coverage_range_m2_per_10kg_pack":[30,50],"passes":3,"basis":"assumed_full_three_pass_build","default_is_provisional":true,"tint_and_burnishing_in_scope":null}'::jsonb,
  '["Prepare substrate","Apply two tinted base coats","Build up to specified plaster passes","Burnish/polish only where included","Seal if specified","Inspect"]'::jsonb,
  '["CEO 10kg/30–50m² up to three passes; planning value 30m²","Confirm exact SKU, yield, burnout/burnishing scope"]'::jsonb,
  '["Check polished appearance, adhesion and sample match"]'::jsonb,
  '["Follow product TDS/SDS and ventilation controls"]'::jsonb,
  '["CEO benchmark; exact product and three trials pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-TRAVERTINO','Travertino two-layer decorative finish','decorative_effects','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coverage_m2_per_20l_pack","type":"number","required":true}]'::jsonb,
  '{"op":"divide","args":[{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"const","value":20}]},{"op":"input","key":"coverage_m2_per_20l_pack"}]}'::jsonb,
  '{"default_inputs":{"coverage_m2_per_20l_pack":10},"coverage_range_m2_per_20l_pack":[10,15],"layers":2,"basis":"assumed_full_two_layer_build","exact_pack_label_unit_pending":true,"thickness_and_sealer_pending":true}'::jsonb,
  '["Prepare and prime if system specifies","Apply light first layer","Apply heavier patterned second layer","Tool relief to sample","Seal only if system requires","Inspect"]'::jsonb,
  '["CEO benchmark 20L/10–15m²; draft planning basis 10m²","Confirm unit, thickness, pack size, sealer and labour"]'::jsonb,
  '["Check relief, pattern, colour and sample"]'::jsonb,
  '["Use exact product TDS/SDS"]'::jsonb,
  '["CEO range; exact SKU and trials pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-VELVET','Velvet / Velveto decorative finish','decorative_effects','kg',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"kg_per_m2","type":"number","required":true}]'::jsonb,
  '{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"kg_per_m2"}]}'::jsonb,
  '{"default_inputs":{"kg_per_m2":0.25},"mass_scenario":{"pack_quantity":3,"unit":"kg","coverage_m2":12},"separate_volume_scenario":{"pack_quantity":3,"unit":"L","coverage_m2":12},"passes":2,"passes_are_reference_assumption":true,"mass_volume_conversion_prohibited":true}'::jsonb,
  '["Prepare substrate","Apply selected base coats","Apply specified velvet finish passes","Inspect"]'::jsonb,
  '["CEO reports 3 packs covering 12–15m² in both L and kg; keep the unit scenarios separate","Confirm exact unit, SKU and pass basis"]'::jsonb,
  '["Confirm appearance, sheen, touch and sample match"]'::jsonb,
  '["No kg-to-L conversion without product density"]'::jsonb,
  '["CEO reported range; unit and product validation pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-VELVET-VOLUME','Velvet / Velveto decorative finish — litre scenario','decorative_effects','L',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"litres_per_m2","type":"number","required":true}]'::jsonb,
  '{"op":"multiply","args":[{"op":"input","key":"area_m2"},{"op":"input","key":"litres_per_m2"}]}'::jsonb,
  '{"volume_scenario":{"pack_quantity":3,"unit":"L","coverage_m2":12},"default_litres_per_m2":0.25,"provisional":true,"separate_from_mass_schema":"FX-VELVET","mass_volume_conversion_prohibited":true,"sku_and_pass_basis_pending":true}'::jsonb,
  '["Prepare substrate","Apply selected base coats","Apply specified velvet finish passes","Inspect"]'::jsonb,
  '["Keep the reported 3L/12–15m² case separate from the reported 3kg/12–15m² case","No conversion between litre and kilogram without exact density"]'::jsonb,
  '["Confirm appearance, sheen, touch and sample match"]'::jsonb,
  '["No kg-to-L conversion without product density"]'::jsonb,
  '["CEO unit scenario; exact product, rate and field validation pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-SAVANNA','Savanna texture plus decorative top finish','decorative_effects','pending',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true}]'::jsonb,
  null,
  '{"rates_pending":true,"separate_layers":[{"name":"Savanna texture","stages":["light coat","heavy coat","Travertino brush pattern","dry fully","light abrasion"],"coverage":null},{"name":"Velvet or Chess finish","stages":["separate decorative finish"],"coverage":null}],"product_identity_for_chess_pending":true}'::jsonb,
  '["Apply light texture coat","Apply heavy coat and pattern","Allow full drying","Lightly abrade","Apply separate Velvet or verified Chess finish"]'::jsonb,
  '["Do not calculate final material quantities until exact products and yields are supplied"]'::jsonb,
  '["Approve physical sample under project lighting"]'::jsonb,
  '["Follow each exact product TDS/SDS"]'::jsonb,
  '["CEO method supplied; yield and exact Chess identity pending"]'::jsonb,
  'pending_validation'),
 ('FX-02','FX-ROYAL-PALACE','Royal Palace decorative finish','decorative_effects','pending',
  '[{"key":"area_m2","type":"number","unit":"m²","required":true}]'::jsonb,
  null,
  '{"base_stage":"matched matt base paint","decorative_stage":"selected Royal Palace product","default_passes":null,"manufacturer_reference":{"pack_kg":[3,10],"consumption_kg_per_m2":0.35,"status":"unverified_reference_only"},"coverage_pending":true}'::jsonb,
  '["Apply matched matt base paint","Apply selected Royal Palace finish","Inspect approved sample"]'::jsonb,
  '["Do not use manufacturer reference rate as approved default","Exact SKU, base compatibility, coverage and application scope pending"]'::jsonb,
  '["Approve sample and colour match"]'::jsonb,
  '["Follow exact product TDS/SDS"]'::jsonb,
  '["CEO method and unverified external reference; no approved yield"]'::jsonb,
  'pending_validation'),
 ('CE-03','CE-GYPSUM-CEILING','Gypsum board ceiling system','ceilings_partitions','m²',
  '[{"key":"measured_ceiling_area_m2","type":"number","required":true},{"key":"developed_fascia_area_m2","type":"number","required":true},{"key":"board_layers","type":"number","required":true}]'::jsonb,
  '{"op":"multiply","args":[{"op":"add","args":[{"op":"input","key":"measured_ceiling_area_m2"},{"op":"input","key":"developed_fascia_area_m2"}]},{"op":"input","key":"board_layers"}]}'::jsonb,
  '{"board_face_area_is_lower_bound":true,"framing_and_hangers_from_approved_assembly_only":true,"example_reference_centres_mm":{"primary":1200,"secondary":450,"hangers":1200,"edge":600},"fastener_spacing_mm":{"max":230,"ends_perimeter":150},"not_a_local_approved_system":true}'::jsonb,
  '["Survey soffit, levels and services","Select approved assembly","Verify substrate and anchors","Set framing to manufacturer schedule","Inspect before concealment","Install supported/staggered board joints","Tape, joint and finish"]'::jsonb,
  '["Do not use sample centres as universal rules","Require system ID/revision, manufacturer TDS, substrate/fixing assessment and load review"]'::jsonb,
  '["Inspect framing, fixings, board joints, access and finish before close-out"]'::jsonb,
  '["Working at height, load/fixture support, dust, fire/acoustic and services review"]'::jsonb,
  '["Research example only; local assembly and products pending"]'::jsonb,
  'pending_validation'),
 ('CE-03','CE-DRYWALL-PARTITION','Non-loadbearing drywall partition','ceilings_partitions','m²',
  '[{"key":"wall_length_m","type":"number","required":true},{"key":"wall_height_m","type":"number","required":true},{"key":"layers_side_a","type":"number","required":true},{"key":"layers_side_b","type":"number","required":true}]'::jsonb,
  '{"op":"multiply","args":[{"op":"multiply","args":[{"op":"input","key":"wall_length_m"},{"op":"input","key":"wall_height_m"}]},{"op":"add","args":[{"op":"input","key":"layers_side_a"},{"op":"input","key":"layers_side_b"}]}]}'::jsonb,
  '{"opening_reduction":"Do not automatically deduct openings from board cutting area; verify layout and jamb returns.","stud_spacing_mm":null,"tracks_headers_backing_jambs_seals_insulation":"separate measured components","reference_example":{"stud_spacing_mm":600,"screw_spacing_mm":300,"status":"not locally approved"}}'::jsonb,
  '["Confirm non-loadbearing scope and height","Set out tracks and studs to approved system","Frame jambs, headers and backing","Coordinate services","Inspect insulation/services before close","Board both sides","Seal, tape, joint and finish"]'::jsonb,
  '["Stud count formula uses approved spacing: ceil(length/spacing)+1 plus measured jamb extras","No generic splice if stock shorter than wall height"]'::jsonb,
  '["Inspect framing, openings, service penetration, acoustic/fire seals and finish"]'::jsonb,
  '["Load-bearing work excluded; competent technical review, fire/acoustic, services and safe handling"]'::jsonb,
  '["Research example only; local assembly and product validation pending"]'::jsonb,
  'pending_validation'),
 ('CE-03','CE-TGRID-600','600 × 600 exposed suspended T-grid ceiling — tile position count','ceilings_partitions','tile_positions',
  '[{"key":"room_length_m","type":"number","unit":"m","required":true},{"key":"room_width_m","type":"number","unit":"m","required":true},{"key":"tile_module_m","type":"number","unit":"m","required":true}]'::jsonb,
  '{"op":"multiply","args":[{"op":"ceil","arg":{"op":"divide","args":[{"op":"input","key":"room_length_m"},{"op":"input","key":"tile_module_m"}]}},{"op":"ceil","arg":{"op":"divide","args":[{"op":"input","key":"room_width_m"},{"op":"input","key":"tile_module_m"}]}}]}'::jsonb,
  '{"layout_adapter_required_for_full_grid":true,"tile_position_formula":"ceil(room length / tile module) × ceil(room width / tile module)","example":{"length_m":6,"width_m":5,"tile_module_m":0.6,"balanced_tile_positions":90,"area_rounded_positions":84,"border_logic":"two 400mm borders and seven 600mm bays across 5m"},"default_tile_waste_rate":0.1,"waste_rate_is_provisional":true,"main_runner_teees_hangers":"calculate from balanced grid layout and approved manufacturer schedule; no generic quantity is emitted by this tile-count schema"}'::jsonb,
  '["Balance tile borders","Install wall angle and hangers","Align runners and tees","Support fixtures independently","Install compatible tiles","Inspect level and square"]'::jsonb,
  '["The 6×5m example has 90 positions, not area-rounded 84","This calculator returns tile positions only; runner, tee, hanger, anchor, perimeter and cutting layout quantities remain held pending approved geometry and exact system"]'::jsonb,
  '["Check grid geometry, level, tile compatibility and independent fixture support"]'::jsonb,
  '["Substrate/anchor, loads, services and work-at-height safety checks"]'::jsonb,
  '["Manufacturer examples only; exact T15/T24 and local system validation pending"]'::jsonb,
  'pending_validation')
 ) as t(package_code,schema_code,schema_name,service_family,output_unit,input_schema,formula_definition,configuration_definition,method_sequence,decision_rules,qc_rules,safety_holds,evidence_refs,validation_status)
)
insert into public.estimation_service_calculator_schemas(
 company_id,package_id,package_version_id,schema_code,schema_name,service_family,schema_scope,
 version_number,output_unit,input_schema,formula_definition,configuration_definition,
 method_sequence,decision_rules,qc_rules,safety_holds,evidence_refs,validation_status,status,demo_only,commercial_eligible
)
select d.company_id,p.id,pv.id,t.schema_code,t.schema_name,t.service_family,'package_template',
 1,t.output_unit,t.input_schema,t.formula_definition,t.configuration_definition,
 t.method_sequence,t.decision_rules,t.qc_rules,t.safety_holds,t.evidence_refs,
 t.validation_status,'draft',true,false
from davejoe d
join public.estimation_technical_packages p on p.company_id=d.company_id
join public.estimation_technical_package_versions pv on pv.package_id=p.id and pv.company_id=p.company_id and pv.version_number=1
join templates t on t.package_code=p.package_code
where not exists (
 select 1 from public.estimation_service_calculator_schemas s
 where s.company_id=d.company_id and s.schema_code=t.schema_code and s.version_number=1
);


-- Seed inactive service identities and draft formula/knowledge versions for calculator templates.
-- Each service becomes selectable only after its linked technical and formula versions are approved.
with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
  select s.*,p.package_code,pv.id package_version_id
  from public.estimation_service_calculator_schemas s
  join public.estimation_technical_package_versions pv on pv.id=s.package_version_id and pv.company_id=s.company_id
  join public.estimation_technical_packages p on p.id=pv.package_id and p.company_id=pv.company_id
  where s.schema_scope='package_template'
)
insert into public.estimation_services(company_id,service_code,name,description,unit_of_measure,is_active)
select t.company_id,t.schema_code,t.schema_name,
  'Technical package template · '||t.package_code||' · draft / pending validation',
  t.output_unit,false
from templates t
on conflict(company_id,service_code) do nothing;

with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
  select s.*,p.package_code,pv.id package_version_id,sv.id service_id
  from public.estimation_service_calculator_schemas s
  join public.estimation_technical_package_versions pv on pv.id=s.package_version_id and pv.company_id=s.company_id
  join public.estimation_technical_packages p on p.id=pv.package_id and p.company_id=pv.company_id
  left join public.estimation_services sv on sv.company_id=s.company_id and sv.service_code=s.schema_code
  where s.schema_scope='package_template'
)
insert into public.estimation_knowledge_items(company_id,service_id,knowledge_code,knowledge_type,name,description)
select t.company_id,t.service_id,'PKG-'||t.schema_code,
  case
    when t.schema_code like '%PRODUCTIVITY%' then 'labour_productivity'
    when t.service_family='surface_preparation_screeding' then 'material_consumption'
    when t.service_family='painting' then 'material_consumption'
    when t.service_family='decorative_effects' then 'material_consumption'
    when t.service_family='ceilings_partitions' then 'technical_specification'
    else 'installation_method'
  end,
  t.schema_name||' technical standard',
  'Source-linked draft standard from technical package '||t.package_code||'. Not approved for commercial use.'
from templates t
on conflict(company_id,knowledge_code) do nothing;

with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
  select s.*,p.package_code,pv.id package_version_id,ki.id knowledge_item_id
  from public.estimation_service_calculator_schemas s
  join public.estimation_technical_package_versions pv on pv.id=s.package_version_id and pv.company_id=s.company_id
  join public.estimation_technical_packages p on p.id=pv.package_id and p.company_id=pv.company_id
  join public.estimation_knowledge_items ki on ki.company_id=s.company_id and ki.knowledge_code='PKG-'||s.schema_code
  where s.schema_scope='package_template'
)
insert into public.estimation_knowledge_versions(
  company_id,knowledge_item_id,version_number,definition,input_schema,evidence_refs,
  technical_notes,demo_only,status
)
select t.company_id,t.knowledge_item_id,1,
  jsonb_build_object(
    'package_code',t.package_code,'package_version_id',t.package_version_id,
    'service_code',t.schema_code,'service_name',t.schema_name,
    'configuration',t.configuration_definition,'method_sequence',t.method_sequence,
    'decision_rules',t.decision_rules,'qc_rules',t.qc_rules,'safety_holds',t.safety_holds,
    'validation_status',t.validation_status
  ),
  t.input_schema,t.evidence_refs,
  'Imported from consolidated Davejoe technical prototype. Validate exact SKU, substrate, method, yield and relevant site conditions before approval.',
  true,'draft'
from templates t
where not exists(
  select 1 from public.estimation_knowledge_versions kv
  where kv.knowledge_item_id=t.knowledge_item_id and kv.version_number=1
);

with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
  select s.*,p.package_code,pv.id package_version_id,sv.id service_id,
         ki.id knowledge_item_id,kv.id knowledge_version_id
  from public.estimation_service_calculator_schemas s
  join public.estimation_technical_package_versions pv on pv.id=s.package_version_id and pv.company_id=s.company_id
  join public.estimation_technical_packages p on p.id=pv.package_id and p.company_id=pv.company_id
  join public.estimation_services sv on sv.company_id=s.company_id and sv.service_code=s.schema_code
  join public.estimation_knowledge_items ki on ki.company_id=s.company_id and ki.knowledge_code='PKG-'||s.schema_code
  join public.estimation_knowledge_versions kv on kv.knowledge_item_id=ki.id and kv.version_number=1
  where s.schema_scope='package_template' and s.formula_definition is not null
)
insert into public.estimation_formulas(company_id,service_id,formula_code,name,purpose,output_unit)
select t.company_id,t.service_id,t.schema_code,t.schema_name,
  'Draft calculator formula seeded from source package; validate through sandbox and approval.',
  t.output_unit
from templates t
on conflict(company_id,formula_code) do nothing;

with davejoe as (
  select id company_id from public.companies where slug='davejoe-interiors' and is_active=true limit 1
),
templates as (
  select s.*,p.package_code,pv.id package_version_id,f.id formula_id,ki.id knowledge_item_id,kv.id knowledge_version_id
  from public.estimation_service_calculator_schemas s
  join public.estimation_technical_package_versions pv on pv.id=s.package_version_id and pv.company_id=s.company_id
  join public.estimation_technical_packages p on p.id=pv.package_id and p.company_id=pv.company_id
  join public.estimation_formulas f on f.company_id=s.company_id and f.formula_code=s.schema_code
  join public.estimation_knowledge_items ki on ki.company_id=s.company_id and ki.knowledge_code='PKG-'||s.schema_code
  join public.estimation_knowledge_versions kv on kv.knowledge_item_id=ki.id and kv.version_number=1
  where s.schema_scope='package_template' and s.formula_definition is not null
)
insert into public.estimation_formula_versions(
  company_id,formula_id,version_number,formula_definition,input_schema,
  knowledge_version_refs,output_unit,formula_notes,demo_only,status
)
select t.company_id,t.formula_id,1,t.formula_definition,t.input_schema,
  jsonb_build_array(t.knowledge_version_id),t.output_unit,
  'Imported source-package calculator. Draft only; use server-side tests and approval gates.',
  true,'draft'
from templates t
where not exists(
  select 1 from public.estimation_formula_versions fv
  where fv.formula_id=t.formula_id and fv.version_number=1
);

update public.estimation_service_calculator_schemas s
set service_id=sv.id,
    knowledge_version_id=kv.id,
    formula_version_id=fv.id
from public.estimation_services sv
left join public.estimation_knowledge_items ki
  on ki.company_id=sv.company_id and ki.knowledge_code='PKG-'||sv.service_code
left join public.estimation_knowledge_versions kv
  on kv.knowledge_item_id=ki.id and kv.version_number=1
left join public.estimation_formulas f
  on f.company_id=sv.company_id and f.formula_code=sv.service_code
left join public.estimation_formula_versions fv
  on fv.formula_id=f.id and fv.version_number=1
where s.schema_scope='package_template'
  and s.company_id=sv.company_id
  and s.schema_code=sv.service_code
  and (s.service_id is distinct from sv.id
       or s.knowledge_version_id is distinct from kv.id
       or s.formula_version_id is distinct from fv.id);

-- Seeded calculator tests use explicit input snapshots, not hidden hard-coded defaults.
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',250,'coats',2,'coverage_m2_per_litre',8,'waste_rate',0.1),'expected_result',68.75) where schema_code='PAINT-EMULSION';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',250,'coats',2,'coverage_m2_per_litre',10,'waste_rate',0.1),'expected_result',55) where schema_code='PAINT-SATIN';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',100,'coverage_m2_per_20l_pack',20),'expected_result',100) where schema_code='SCREED-READY-PUTTY';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',60,'batch_yield_m2',60),'expected_result',1) where schema_code='SCREED-SITE-MIX';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',55,'productivity_m2_per_day',55),'expected_result',1) where schema_code='SCREED-PRODUCTIVITY';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',25,'coverage_m2_per_40l_pack',25),'expected_result',40) where schema_code='FX-LIMEWASH';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',30,'coverage_m2_per_10kg_pack',30),'expected_result',10) where schema_code='FX-STUCCO';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',10,'coverage_m2_per_20l_pack',10),'expected_result',20) where schema_code='FX-TRAVERTINO';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',12,'kg_per_m2',0.25),'expected_result',3) where schema_code='FX-VELVET';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',12,'litres_per_m2',0.25),'expected_result',3) where schema_code='FX-VELVET-VOLUME';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('area_m2',250,'activity_count',2,'productivity_m2_per_worker_day',100),'expected_result',5) where schema_code='PAINT-ACTIVITY-PRODUCTIVITY';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('room_length_m',6,'room_width_m',5,'tile_module_m',0.6),'expected_result',90) where schema_code='CE-TGRID-600';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('measured_ceiling_area_m2',30,'developed_fascia_area_m2',4.2,'board_layers',1),'expected_result',34.2) where schema_code='CE-GYPSUM-CEILING';
update public.estimation_service_calculator_schemas set configuration_definition=configuration_definition||jsonb_build_object('test_inputs',jsonb_build_object('wall_length_m',10,'wall_height_m',3,'layers_side_a',1,'layers_side_b',1),'expected_result',60) where schema_code='CE-DRYWALL-PARTITION';

-- This first migration intentionally seeds only the two Davejoe company-scoped packages;
-- there is no Rehab Global Resources Ltd seed or factory inventory linkage.
