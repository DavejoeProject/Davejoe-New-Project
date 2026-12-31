-- Production project take-off: immutable, auditable calculation runs from measured scope.
-- The RPC is the only write path. It runs approved service calculators in Postgres,
-- snapshots the exact inputs/formulas/catalogue identities, and builds a project BOQ.
-- It deliberately does not price, reserve stock, or issue materials; those are later stages.

create unique index if not exists estimation_catalog_items_id_company_uidx
  on public.estimation_catalog_items(id, company_id);

-- A service can have multiple distinct work-method calculators (for example,
-- interior, metal, mural and stencil painting). Each measurement selects one.
create unique index if not exists estimation_calculators_id_company_service_uidx
  on public.estimation_calculators(id, company_id, service_id);

alter table public.estimation_measurements
  add column if not exists calculator_id uuid;

alter table public.estimation_measurements
  drop constraint if exists estimation_measurements_calculator_service_check;
alter table public.estimation_measurements
  add constraint estimation_measurements_calculator_service_check
  check (calculator_id is null or service_id is not null);

alter table public.estimation_measurements
  drop constraint if exists estimation_measurements_calculator_service_fk;
alter table public.estimation_measurements
  add constraint estimation_measurements_calculator_service_fk
  foreign key (calculator_id, company_id, service_id)
  references public.estimation_calculators(id, company_id, service_id)
  on delete restrict;

create index if not exists estimation_measurements_calculator_profile_idx
  on public.estimation_measurements(company_id, calculator_id);

-- Backfill legacy measurements only when the service has one unambiguous active profile.
-- Ambiguous rows remain unassigned and must be resolved by an estimator before take-off.
update public.estimation_measurements m
set calculator_id = (
  select c.id
  from public.estimation_calculators c
  where c.company_id=m.company_id
    and c.service_id=m.service_id
    and c.is_active=true
)
where m.calculator_id is null
  and m.service_id is not null
  and exists (
    select 1
    from public.estimation_estimates e
    where e.id=m.estimate_id
      and e.company_id=m.company_id
      and e.status in ('draft','pending_approval','rejected')
      and e.workflow_stage in ('draft','technical_review')
  )
  and (
    select count(*)
    from public.estimation_calculators c
    where c.company_id=m.company_id
      and c.service_id=m.service_id
      and c.is_active=true
  )=1;

create table if not exists public.estimation_takeoff_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  run_number integer not null check (run_number > 0),
  request_key uuid not null,
  status text not null default 'building' check (status in ('building','completed')),
  measurement_count integer not null default 0 check (measurement_count >= 0),
  output_count integer not null default 0 check (output_count >= 0),
  boq_line_count integer not null default 0 check (boq_line_count >= 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint estimation_takeoff_runs_estimate_fk
    foreign key (estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  constraint estimation_takeoff_runs_run_unique
    unique (company_id,estimate_id,run_number),
  constraint estimation_takeoff_runs_request_unique
    unique (company_id,estimate_id,request_key),
  constraint estimation_takeoff_runs_id_company_unique
    unique (id,company_id),
  constraint estimation_takeoff_runs_id_company_estimate_unique
    unique (id,company_id,estimate_id),
  constraint estimation_takeoff_runs_completion_check
    check ((status = 'building' and completed_at is null)
        or (status = 'completed' and completed_at is not null))
);

create table if not exists public.estimation_takeoff_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  run_id uuid not null,
  measurement_id uuid not null,
  service_id uuid not null,
  calculator_id uuid not null,
  calculator_version_id uuid not null,
  calculator_version_number integer not null check (calculator_version_number > 0),
  output_key text not null,
  output_label text not null,
  output_type text not null check (output_type in ('material','accessory','labour','equipment','consumable','waste')),
  output_unit text not null,
  catalog_item_id uuid,
  catalog_item_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(catalog_item_snapshot) = 'object'),
  output_quantity numeric(24,8) not null check (output_quantity >= 0),
  input_snapshot jsonb not null check (jsonb_typeof(input_snapshot) = 'object'),
  formula_snapshot jsonb not null check (jsonb_typeof(formula_snapshot) = 'object'),
  evidence_refs jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_refs) = 'array'),
  created_at timestamptz not null default now(),
  constraint estimation_takeoff_items_run_fk
    foreign key (run_id,company_id,estimate_id)
    references public.estimation_takeoff_runs(id,company_id,estimate_id) on delete restrict,
  constraint estimation_takeoff_items_measurement_fk
    foreign key (measurement_id,company_id,estimate_id)
    references public.estimation_measurements(id,company_id,estimate_id) on delete restrict,
  constraint estimation_takeoff_items_service_fk
    foreign key (service_id,company_id)
    references public.estimation_services(id,company_id) on delete restrict,
  constraint estimation_takeoff_items_calculator_fk
    foreign key (calculator_id,company_id,service_id)
    references public.estimation_calculators(id,company_id,service_id) on delete restrict,
  constraint estimation_takeoff_items_version_fk
    foreign key (calculator_version_id,company_id)
    references public.estimation_calculator_versions(id,company_id) on delete restrict,
  constraint estimation_takeoff_items_catalog_fk
    foreign key (catalog_item_id,company_id)
    references public.estimation_catalog_items(id,company_id) on delete restrict,
  constraint estimation_takeoff_items_run_measurement_output_unique
    unique (run_id,measurement_id,output_key)
);

create table if not exists public.estimation_takeoff_boq_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  run_id uuid not null,
  grouping_key text not null,
  service_id uuid,
  output_type text not null check (output_type in ('material','accessory','labour','equipment','consumable','waste')),
  catalog_item_id uuid,
  description text not null,
  unit text not null,
  total_quantity numeric(24,8) not null check (total_quantity >= 0),
  contributing_measurements integer not null check (contributing_measurements > 0),
  catalog_item_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(catalog_item_snapshot) = 'object'),
  created_at timestamptz not null default now(),
  constraint estimation_takeoff_boq_lines_run_fk
    foreign key (run_id,company_id,estimate_id)
    references public.estimation_takeoff_runs(id,company_id,estimate_id) on delete restrict,
  constraint estimation_takeoff_boq_lines_service_fk
    foreign key (service_id,company_id)
    references public.estimation_services(id,company_id) on delete restrict,
  constraint estimation_takeoff_boq_lines_catalog_fk
    foreign key (catalog_item_id,company_id)
    references public.estimation_catalog_items(id,company_id) on delete restrict,
  constraint estimation_takeoff_boq_lines_group_unique
    unique (run_id,grouping_key)
);

create index if not exists estimation_takeoff_runs_estimate_idx
  on public.estimation_takeoff_runs(company_id,estimate_id,run_number desc);
create index if not exists estimation_takeoff_items_run_idx
  on public.estimation_takeoff_items(company_id,run_id,output_type);
create index if not exists estimation_takeoff_items_measurement_idx
  on public.estimation_takeoff_items(company_id,measurement_id);
create index if not exists estimation_takeoff_boq_lines_run_idx
  on public.estimation_takeoff_boq_lines(company_id,run_id,output_type);

-- Calculator inputs are declarative. Validate measurement bindings when a version is
-- first written so an invalid source cannot proceed to the approval queue.
create or replace function public.estimation_guard_calculator_input_schema()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $guard$
declare
  v_field jsonb;
  v_ref jsonb;
  v_key text;
  v_type text;
  v_source text;
  v_default_type text;
  v_min numeric;
  v_max numeric;
  v_seen jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(new.input_schema) is distinct from 'array' then
    raise exception 'Calculator input schema must be a JSON array';
  end if;
  if jsonb_array_length(new.input_schema)>100 then
    raise exception 'Calculator input schema cannot contain more than 100 fields';
  end if;
  if octet_length(new.input_schema::text)>65536 then
    raise exception 'Calculator input schema cannot exceed 64 KB';
  end if;
  if jsonb_typeof(new.outputs) is distinct from 'array' then
    raise exception 'Calculator outputs must be a JSON array';
  end if;
  if jsonb_array_length(new.outputs) not between 1 and 100 then
    raise exception 'Calculator versions must define between 1 and 100 outputs';
  end if;
  if octet_length(new.outputs::text)>262144 then
    raise exception 'Calculator output definitions cannot exceed 256 KB';
  end if;
  if jsonb_typeof(new.evidence_refs) is distinct from 'array' then
    raise exception 'Calculator evidence references must be a JSON array';
  end if;
  if jsonb_array_length(new.evidence_refs)>100 then
    raise exception 'Calculator evidence references cannot contain more than 100 entries';
  end if;
  if octet_length(new.evidence_refs::text)>16384 then
    raise exception 'Calculator evidence references cannot exceed 16 KB';
  end if;
  for v_ref in select value from jsonb_array_elements(new.evidence_refs)
  loop
    if jsonb_typeof(v_ref) is distinct from 'string' or trim(coalesce(v_ref #>> '{}',''))='' then
      raise exception 'Calculator evidence references must be non-empty strings';
    end if;
  end loop;

  for v_field in select value from jsonb_array_elements(new.input_schema)
  loop
    if jsonb_typeof(v_field) is distinct from 'object' then
      raise exception 'Every calculator input schema entry must be an object';
    end if;

    v_key := trim(coalesce(v_field->>'key',''));
    v_type := v_field->>'type';
    if v_key='' or v_type is null or v_type not in ('number','string','boolean') then
      raise exception 'Every calculator input needs a key and supported type (number, string or boolean)';
    end if;
    if v_key is distinct from v_field->>'key' then
      raise exception 'Calculator input keys cannot contain leading or trailing whitespace';
    end if;
    if v_seen ? v_key then
      raise exception 'Duplicate calculator input key: %',v_key;
    end if;
    v_seen := v_seen || jsonb_build_object(v_key,true);

    if v_field ? 'required' and jsonb_typeof(v_field->'required') is distinct from 'boolean' then
      raise exception 'The required flag for input % must be boolean',v_key;
    end if;
    if v_field ? 'unit' and (jsonb_typeof(v_field->'unit') is distinct from 'string' or trim(coalesce(v_field->>'unit',''))='') then
      raise exception 'The unit for input % must be a non-empty string',v_key;
    end if;

    if v_field ? 'source' and (jsonb_typeof(v_field->'source') is distinct from 'string' or trim(coalesce(v_field->>'source',''))='') then
      raise exception 'Calculator input source for % must be a non-empty string',v_key;
    end if;
    v_source := nullif(trim(v_field->>'source'),'');
    if v_source is not null then
      if v_source not in (
        'measurement.gross_quantity',
        'measurement.excluded_quantity',
        'measurement.net_quantity',
        'measurement.total_quantity',
        'measurement.repeat_count',
        'measurement.unit_of_measure',
        'measurement.measurement_type',
        'work_package.name',
        'work_package.type'
      ) and left(v_source,length('measurement.calculation_inputs.')) <> 'measurement.calculation_inputs.' then
        raise exception 'Unsupported calculator measurement source: %',v_source;
      end if;
      if v_source='measurement.calculation_inputs.' then
        raise exception 'Calculator input source must identify a calculation_inputs key';
      end if;

      if v_source in ('measurement.gross_quantity','measurement.excluded_quantity',
                      'measurement.net_quantity','measurement.total_quantity','measurement.repeat_count')
         and v_type <> 'number' then
        raise exception 'Measurement quantity source % must bind to a numeric calculator input',v_source;
      end if;
      if v_source in ('measurement.unit_of_measure','measurement.measurement_type',
                      'work_package.name','work_package.type')
         and v_type <> 'string' then
        raise exception 'Measurement source % must bind to a string calculator input',v_source;
      end if;
    end if;

    if v_field ? 'default' then
      v_default_type := jsonb_typeof(v_field->'default');
      if v_default_type is distinct from v_type then
        raise exception 'Default value for calculator input % must match its declared type',v_key;
      end if;
    end if;

    if v_field ? 'min' or v_field ? 'max' then
      if v_type <> 'number' then
        raise exception 'Minimum and maximum constraints are only valid for numeric input %',v_key;
      end if;
      if v_field ? 'min' and jsonb_typeof(v_field->'min') is distinct from 'number' then
        raise exception 'Minimum for calculator input % must be numeric',v_key;
      end if;
      if v_field ? 'max' and jsonb_typeof(v_field->'max') is distinct from 'number' then
        raise exception 'Maximum for calculator input % must be numeric',v_key;
      end if;
      if v_field ? 'min' then v_min := (v_field->>'min')::numeric; else v_min := null; end if;
      if v_field ? 'max' then v_max := (v_field->>'max')::numeric; else v_max := null; end if;
      if v_min is not null and v_max is not null and v_min>v_max then
        raise exception 'Minimum cannot exceed maximum for calculator input %',v_key;
      end if;
    end if;
  end loop;

  return new;
end;
$guard$;

drop trigger if exists estimation_calculator_input_schema_guard on public.estimation_calculator_versions;
create trigger estimation_calculator_input_schema_guard
before insert or update of input_schema, outputs, evidence_refs on public.estimation_calculator_versions
for each row execute function public.estimation_guard_calculator_input_schema();

-- Multiple active calculator profiles per service are supported; a measurement
-- references its selected calculator through a company/service-scoped foreign key.

alter table public.estimation_takeoff_runs enable row level security;
alter table public.estimation_takeoff_items enable row level security;
alter table public.estimation_takeoff_boq_lines enable row level security;

drop policy if exists estimation_takeoff_runs_select on public.estimation_takeoff_runs;
create policy estimation_takeoff_runs_select
on public.estimation_takeoff_runs
for select to authenticated
using (public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view'));

drop policy if exists estimation_takeoff_items_select on public.estimation_takeoff_items;
create policy estimation_takeoff_items_select
on public.estimation_takeoff_items
for select to authenticated
using (public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view'));

drop policy if exists estimation_takeoff_boq_lines_select on public.estimation_takeoff_boq_lines;
create policy estimation_takeoff_boq_lines_select
on public.estimation_takeoff_boq_lines
for select to authenticated
using (public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view'));

-- No authenticated client may write snapshots directly. All writes pass through the RPC.
revoke all on table public.estimation_takeoff_runs from public, anon, authenticated;
revoke all on table public.estimation_takeoff_items from public, anon, authenticated;
revoke all on table public.estimation_takeoff_boq_lines from public, anon, authenticated;
grant select on public.estimation_takeoff_runs to authenticated;
grant select on public.estimation_takeoff_items to authenticated;
grant select on public.estimation_takeoff_boq_lines to authenticated;

create or replace function public.estimation_guard_takeoff_run()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $guard$
begin
  if tg_op = 'DELETE' then
    raise exception 'Take-off runs are immutable and cannot be deleted';
  end if;

  if old.status <> 'building'
     or new.status <> 'completed'
     or current_setting('app.estimation_takeoff_build',true) is distinct from 'true'
     or (to_jsonb(new) - array['status','measurement_count','output_count','boq_line_count','completed_at'])
        is distinct from
        (to_jsonb(old) - array['status','measurement_count','output_count','boq_line_count','completed_at']) then
    raise exception 'Take-off runs are immutable after creation; only the authorised build completion transition is allowed';
  end if;
  return new;
end;
$guard$;

create or replace function public.estimation_guard_takeoff_snapshot()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $guard$
begin
  raise exception 'Generated take-off snapshots are immutable; create a new run';
end;
$guard$;

drop trigger if exists estimation_takeoff_run_immutable on public.estimation_takeoff_runs;
create trigger estimation_takeoff_run_immutable
before update or delete on public.estimation_takeoff_runs
for each row execute function public.estimation_guard_takeoff_run();

drop trigger if exists estimation_takeoff_items_immutable on public.estimation_takeoff_items;
create trigger estimation_takeoff_items_immutable
before update or delete on public.estimation_takeoff_items
for each row execute function public.estimation_guard_takeoff_snapshot();

drop trigger if exists estimation_takeoff_boq_lines_immutable on public.estimation_takeoff_boq_lines;
create trigger estimation_takeoff_boq_lines_immutable
before update or delete on public.estimation_takeoff_boq_lines
for each row execute function public.estimation_guard_takeoff_snapshot();

-- The selected work-method calculator is validated at the database boundary,
-- not only by the measurement form. Existing unassigned legacy rows may remain
-- untouched, but new measurement rows must select an active same-company/service profile.
create or replace function public.estimation_guard_measurement_calculator()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $guard$
begin
  if new.calculator_id is null then
    raise exception 'A calculator/work method must be selected for every new or reassigned measurement';
  end if;

  if not exists (
    select 1
    from public.estimation_calculators c
    where c.id=new.calculator_id
      and c.company_id=new.company_id
      and c.service_id=new.service_id
      and c.is_active=true
  ) then
    raise exception 'Selected calculator must be active and belong to the same company and service as the measurement';
  end if;

  return new;
end;
$guard$;

drop trigger if exists estimation_measurements_calculator_guard on public.estimation_measurements;
create trigger estimation_measurements_calculator_guard
before insert or update of calculator_id, service_id, company_id
on public.estimation_measurements
for each row execute function public.estimation_guard_measurement_calculator();

-- Trigger functions are not exposed as callable client RPCs.
revoke all on function public.estimation_guard_calculator_input_schema() from public, anon, authenticated;
revoke all on function public.estimation_guard_measurement_calculator() from public, anon, authenticated;
revoke all on function public.estimation_guard_takeoff_run() from public, anon, authenticated;
revoke all on function public.estimation_guard_takeoff_snapshot() from public, anon, authenticated;

create or replace function public.estimation_generate_project_takeoff(
  p_estimate_id uuid,
  p_request_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_estimate_status text;
  v_workflow_stage text;
  v_estimate_demo_only boolean;
  v_request_key uuid := coalesce(p_request_key,gen_random_uuid());
  v_run_id uuid;
  v_run_number integer;
  v_existing_run record;
  v_measurement record;
  v_expected_measurements integer;
  v_processed_measurements integer := 0;
  v_output_count integer := 0;
  v_boq_line_count integer := 0;
  v_input_schema jsonb;
  v_outputs jsonb;
  v_inputs jsonb;
  v_spec jsonb;
  v_output jsonb;
  v_ref jsonb;
  v_key text;
  v_source text;
  v_source_key text;
  v_value jsonb;
  v_seen jsonb;
  v_output_key text;
  v_output_label text;
  v_output_type text;
  v_output_unit text;
  v_catalog_item_id uuid;
  v_catalog_snapshot jsonb;
  v_formula_result jsonb;
  v_quantity numeric;
  v_formula_snapshot jsonb;
  v_summary jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required to generate a project take-off';
  end if;
  if not public.auth_has_permission('estimation.create') then
    raise exception 'You are not authorised to generate project take-offs';
  end if;

  select e.company_id,e.status,e.workflow_stage,e.demo_only
    into v_company_id,v_estimate_status,v_workflow_stage,v_estimate_demo_only
  from public.estimation_estimates e
  where e.id=p_estimate_id
  for update;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Estimate was not found or is outside your company access';
  end if;

  -- A retry with the same key returns the original completed snapshot, never a duplicate.
  select r.id,r.run_number,r.measurement_count,r.output_count,r.boq_line_count,r.status
    into v_existing_run
  from public.estimation_takeoff_runs r
  where r.company_id=v_company_id
    and r.estimate_id=p_estimate_id
    and r.request_key=v_request_key;

  if found then
    if v_existing_run.status <> 'completed' then
      raise exception 'A matching take-off request is still incomplete; inspect the run before retrying';
    end if;
    return jsonb_build_object(
      'run_id',v_existing_run.id,
      'run_number',v_existing_run.run_number,
      'measurement_count',v_existing_run.measurement_count,
      'output_count',v_existing_run.output_count,
      'boq_line_count',v_existing_run.boq_line_count,
      'status',v_existing_run.status,
      'idempotent_replay',true
    );
  end if;

  if v_estimate_status not in ('draft','rejected')
     or v_workflow_stage not in ('draft','rejected') then
    raise exception 'Project take-off can only be generated for a draft or returned estimate revision';
  end if;
  if v_estimate_demo_only then
    raise exception 'Demonstration-only estimates cannot generate an operational project take-off';
  end if;

  select count(*) into v_expected_measurements
  from public.estimation_measurements m
  where m.company_id=v_company_id and m.estimate_id=p_estimate_id;

  if v_expected_measurements = 0 then
    raise exception 'Add at least one measured work item before generating the project take-off';
  end if;

  if exists (
    select 1
    from public.estimation_measurements m
    where m.company_id=v_company_id and m.estimate_id=p_estimate_id
      and (m.service_id is null or m.calculator_id is null or m.total_quantity <= 0)
  ) then
    raise exception 'Every measured work item must select a calculator for its service and have a positive total quantity';
  end if;

  select coalesce(max(r.run_number),0)+1 into v_run_number
  from public.estimation_takeoff_runs r
  where r.company_id=v_company_id and r.estimate_id=p_estimate_id;

  insert into public.estimation_takeoff_runs(
    company_id,estimate_id,run_number,request_key,status,created_by
  ) values (
    v_company_id,p_estimate_id,v_run_number,v_request_key,'building',v_user_id
  ) returning id into v_run_id;

  for v_measurement in
    select
      m.id as measurement_id,
      m.service_id,
      m.measurement_type,
      m.unit_of_measure,
      m.gross_quantity,
      m.excluded_quantity,
      m.net_quantity,
      m.repeat_count,
      m.total_quantity,
      m.calculation_inputs,
      s.name as service_name,
      s.is_active as service_is_active,
      m.calculator_id,
      c.id as resolved_calculator_id,
      c.is_active as calculator_is_active,
      c.active_version_id,
      cv.id as calculator_version_id,
      cv.version_number as calculator_version_number,
      cv.status as calculator_version_status,
      cv.demo_only as calculator_demo_only,
      cv.input_schema,
      cv.outputs,
      cv.evidence_refs,
      cv.technical_notes,
      wp.name as work_package_name,
      wp.package_type as work_package_type
    from public.estimation_measurements m
    join public.estimation_services s
      on s.id=m.service_id and s.company_id=m.company_id
    left join public.estimation_calculators c
      on c.id=m.calculator_id
     and c.company_id=m.company_id
     and c.service_id=m.service_id
    left join public.estimation_calculator_versions cv
      on cv.id=c.active_version_id and cv.company_id=c.company_id and cv.calculator_id=c.id
    left join public.estimation_work_packages wp
      on wp.id=m.work_package_id and wp.company_id=m.company_id and wp.estimate_id=m.estimate_id
    where m.company_id=v_company_id and m.estimate_id=p_estimate_id
    order by m.created_at,m.id
  loop
    v_processed_measurements := v_processed_measurements + 1;

    if not v_measurement.service_is_active then
      raise exception 'Service "%" is archived and cannot be used for a new production take-off',v_measurement.service_name;
    end if;
    if v_measurement.resolved_calculator_id is null then
      raise exception 'Measurement "%" selected a calculator that does not belong to its service and company',v_measurement.measurement_id;
    end if;
    if v_measurement.calculator_is_active is distinct from true then
      raise exception 'The selected calculator for measurement "%" is archived; choose an active work-method calculator',v_measurement.measurement_id;
    end if;
    if v_measurement.active_version_id is null or v_measurement.calculator_version_id is null then
      raise exception 'The selected calculator for measurement "%" has no approved active version',v_measurement.measurement_id;
    end if;
    if v_measurement.calculator_version_status <> 'approved'
       or v_measurement.calculator_demo_only is distinct from false then
      raise exception 'Service "%" must have an approved, non-demonstration calculator version',v_measurement.service_name;
    end if;
    if jsonb_typeof(v_measurement.evidence_refs) is distinct from 'array' then
      raise exception 'Service "%" calculator has invalid technical evidence references',v_measurement.service_name;
    end if;
    if jsonb_array_length(v_measurement.evidence_refs)=0 then
      raise exception 'Service "%" calculator is missing technical evidence references',v_measurement.service_name;
    end if;
    if jsonb_typeof(v_measurement.input_schema) is distinct from 'array' then
      raise exception 'Service "%" calculator has an invalid input schema',v_measurement.service_name;
    end if;
    if jsonb_array_length(v_measurement.input_schema)>100 then
      raise exception 'Service "%" calculator input schema exceeds 100 fields',v_measurement.service_name;
    end if;
    if jsonb_typeof(v_measurement.outputs) is distinct from 'array' then
      raise exception 'Service "%" calculator output definitions must be an array',v_measurement.service_name;
    end if;
    if jsonb_array_length(v_measurement.outputs) not between 1 and 100 then
      raise exception 'Service "%" calculator must define between 1 and 100 outputs',v_measurement.service_name;
    end if;

    v_inputs := coalesce(v_measurement.calculation_inputs,'{}'::jsonb);
    if jsonb_typeof(v_inputs) is distinct from 'object' or octet_length(v_inputs::text)>65536 then
      raise exception 'Measurement "%" has invalid calculator inputs; provide a JSON object up to 64 KB',v_measurement.measurement_id;
    end if;

    -- Explicit schema bindings make measurement-to-calculator mapping reviewable.
    -- Unbound fields are read from measurement.calculation_inputs by matching key.
    for v_spec in select value from jsonb_array_elements(v_measurement.input_schema)
    loop
      if jsonb_typeof(v_spec) is distinct from 'object' then
        raise exception 'Calculator input schema contains a non-object field for service "%"',v_measurement.service_name;
      end if;
      v_key := trim(coalesce(v_spec->>'key',''));
      if v_key = '' then
        raise exception 'Calculator input schema contains a field without a key for service "%"',v_measurement.service_name;
      end if;

      v_source := nullif(trim(v_spec->>'source'),'');
      v_value := null;
      if v_source is null then
        v_value := v_inputs->v_key;
      else
        case v_source
          when 'measurement.gross_quantity' then v_value := to_jsonb(v_measurement.gross_quantity);
          when 'measurement.excluded_quantity' then v_value := to_jsonb(v_measurement.excluded_quantity);
          when 'measurement.net_quantity' then v_value := to_jsonb(v_measurement.net_quantity);
          when 'measurement.total_quantity' then v_value := to_jsonb(v_measurement.total_quantity);
          when 'measurement.repeat_count' then v_value := to_jsonb(v_measurement.repeat_count);
          when 'measurement.unit_of_measure' then v_value := to_jsonb(v_measurement.unit_of_measure);
          when 'measurement.measurement_type' then v_value := to_jsonb(v_measurement.measurement_type);
          when 'work_package.name' then v_value := to_jsonb(v_measurement.work_package_name);
          when 'work_package.type' then v_value := to_jsonb(v_measurement.work_package_type);
          else
            if left(v_source,length('measurement.calculation_inputs.'))='measurement.calculation_inputs.' then
              v_source_key := substr(v_source,length('measurement.calculation_inputs.')+1);
              if v_source_key='' then
                raise exception 'Calculator input source "%" is invalid',v_source;
              end if;
              v_value := v_inputs->v_source_key;
            else
              raise exception 'Unsupported calculator measurement source "%"',v_source;
            end if;
        end case;
      end if;

      if v_source in ('measurement.gross_quantity','measurement.excluded_quantity',
                      'measurement.net_quantity','measurement.total_quantity')
         and nullif(trim(v_spec->>'unit'),'') is not null
         and trim(v_spec->>'unit') <> v_measurement.unit_of_measure then
        raise exception 'Unit mismatch for service "%": input "%" expects "%", but the measurement is "%"',
          v_measurement.service_name,v_key,v_spec->>'unit',v_measurement.unit_of_measure;
      end if;

      if v_value is null and (v_spec ? 'default') then
        v_value := v_spec->'default';
      end if;
      if v_value is not null then
        v_inputs := jsonb_set(v_inputs,array[v_key],v_value,true);
      end if;
    end loop;

    perform public.estimation_validate_formula_inputs(v_measurement.input_schema,v_inputs);

    v_seen := '{}'::jsonb;
    for v_output in select value from jsonb_array_elements(v_measurement.outputs)
    loop
      if jsonb_typeof(v_output) is distinct from 'object' then
        raise exception 'Calculator output definition is invalid for service "%"',v_measurement.service_name;
      end if;

      v_output_key := trim(coalesce(v_output->>'key',''));
      v_output_label := trim(coalesce(v_output->>'label',''));
      v_output_type := v_output->>'output_type';
      v_output_unit := trim(coalesce(v_output->>'unit',''));
      if v_output_key='' or v_output_label='' or v_output_unit='' then
        raise exception 'Every calculator output needs a key, label and unit (service "%")',v_measurement.service_name;
      end if;
      if v_output_type is null or v_output_type not in ('material','accessory','labour','equipment','consumable','waste') then
        raise exception 'Calculator output "%" has an unsupported resource type',v_output_key;
      end if;
      if v_seen ? v_output_key then
        raise exception 'Duplicate calculator output key "%" in service "%"',v_output_key,v_measurement.service_name;
      end if;
      v_seen := v_seen || jsonb_build_object(v_output_key,true);

      v_catalog_item_id := null;
      v_catalog_snapshot := '{}'::jsonb;
      if nullif(v_output->>'catalog_item_id','') is not null
         and v_output->>'catalog_item_id' <> 'null' then
        v_catalog_item_id := (v_output->>'catalog_item_id')::uuid;
        select jsonb_build_object(
          'id',ci.id,'item_code',ci.item_code,'name',ci.name,'brand',ci.brand,
          'product_model',ci.product_model,'item_type',ci.item_type,
          'unit_of_measure',ci.unit_of_measure,'specification',ci.specification
        ) into v_catalog_snapshot
        from public.estimation_catalog_items ci
        where ci.id=v_catalog_item_id and ci.company_id=v_company_id and ci.is_active=true;
        if v_catalog_snapshot is null then
          raise exception 'Calculator output "%" references an inactive or unavailable company catalogue item',v_output_key;
        end if;
        if nullif(trim(v_catalog_snapshot->>'unit_of_measure'),'') is not null
           and trim(v_catalog_snapshot->>'unit_of_measure') <> v_output_unit then
          raise exception 'Calculator output "%" unit does not match its catalogue item unit',v_output_key;
        end if;
      end if;

      if v_output ? 'knowledge_version_refs' then
        if jsonb_typeof(v_output->'knowledge_version_refs') is distinct from 'array' then
          raise exception 'Calculator output "%" has invalid technical knowledge references',v_output_key;
        end if;
        for v_ref in select value from jsonb_array_elements(v_output->'knowledge_version_refs')
        loop
          if jsonb_typeof(v_ref) is distinct from 'string' then
            raise exception 'Calculator output "%" has a non-string technical knowledge reference',v_output_key;
          end if;
          if not exists (
            select 1
            from public.estimation_knowledge_versions kv
            join public.estimation_knowledge_items ki
              on ki.id=kv.knowledge_item_id and ki.company_id=kv.company_id
            where kv.id=(v_ref #>> '{}')::uuid
              and kv.company_id=v_company_id
              and kv.status='approved'
              and kv.demo_only=false
              and ki.is_active=true
              and (ki.service_id is null or ki.service_id=v_measurement.service_id)
          ) then
            raise exception 'Calculator output "%" references unapproved or out-of-scope technical knowledge',v_output_key;
          end if;
        end loop;
      end if;

      if not (v_output ? 'formula') then
        raise exception 'Calculator output "%" has no formula',v_output_key;
      end if;
      perform public.estimation_validate_formula_tree(v_output->'formula',0);
      v_formula_result := public.estimation_eval_formula_node(v_output->'formula',v_inputs,0);
      if jsonb_typeof(v_formula_result) is distinct from 'number' then
        raise exception 'Calculator output "%" did not return a numeric quantity',v_output_key;
      end if;
      v_quantity := (v_formula_result #>> '{}')::numeric;
      if v_quantity::text in ('NaN','Infinity','-Infinity')
         or v_quantity < 0
         or v_quantity > 9999999999999999.99999999 then
        raise exception 'Calculator output "%" returned an invalid or out-of-range quantity',v_output_key;
      end if;

      v_formula_snapshot := jsonb_build_object(
        'calculator_id',v_measurement.calculator_id,
        'calculator_version_id',v_measurement.calculator_version_id,
        'calculator_version_number',v_measurement.calculator_version_number,
        'service_id',v_measurement.service_id,
        'service_name',v_measurement.service_name,
        'output_definition',v_output,
        'technical_notes',v_measurement.technical_notes
      );

      insert into public.estimation_takeoff_items(
        company_id,estimate_id,run_id,measurement_id,service_id,
        calculator_id,calculator_version_id,calculator_version_number,
        output_key,output_label,output_type,output_unit,catalog_item_id,
        catalog_item_snapshot,output_quantity,input_snapshot,formula_snapshot,evidence_refs
      ) values (
        v_company_id,p_estimate_id,v_run_id,v_measurement.measurement_id,v_measurement.service_id,
        v_measurement.calculator_id,v_measurement.calculator_version_id,v_measurement.calculator_version_number,
        v_output_key,v_output_label,v_output_type,v_output_unit,v_catalog_item_id,
        v_catalog_snapshot,v_quantity,v_inputs,
        v_formula_snapshot,v_measurement.evidence_refs
      );
      v_output_count := v_output_count + 1;
    end loop;
  end loop;

  if v_processed_measurements <> v_expected_measurements then
    raise exception 'Not every measurement was processed; one or more service references are invalid';
  end if;

  -- Consolidate only identical catalogue identity + resource type + unit.
  -- Uncatalogued outputs remain separate by service and output key.
  insert into public.estimation_takeoff_boq_lines(
    company_id,estimate_id,run_id,grouping_key,service_id,output_type,
    catalog_item_id,description,unit,total_quantity,contributing_measurements,catalog_item_snapshot
  )
  select
    v_company_id,p_estimate_id,v_run_id,
    case
      when ti.catalog_item_id is not null then
        ti.output_type || '|catalog:' || ti.catalog_item_id::text || '|unit:' || ti.output_unit
      else
        ti.output_type || '|service:' || ti.service_id::text || '|output:' || ti.output_key || '|unit:' || ti.output_unit
    end as grouping_key,
    case when ti.catalog_item_id is null then ti.service_id else null end,
    ti.output_type,
    ti.catalog_item_id,
    coalesce(min(nullif(ti.catalog_item_snapshot->>'name','')),min(ti.output_label)),
    ti.output_unit,
    sum(ti.output_quantity),
    count(distinct ti.measurement_id)::integer,
    min(ti.catalog_item_snapshot::text)::jsonb
  from public.estimation_takeoff_items ti
  where ti.run_id=v_run_id and ti.company_id=v_company_id
  group by
    ti.output_type,ti.catalog_item_id,ti.output_unit,
    case when ti.catalog_item_id is null then ti.service_id else null end,
    case
      when ti.catalog_item_id is not null then
        ti.output_type || '|catalog:' || ti.catalog_item_id::text || '|unit:' || ti.output_unit
      else
        ti.output_type || '|service:' || ti.service_id::text || '|output:' || ti.output_key || '|unit:' || ti.output_unit
    end;

  get diagnostics v_boq_line_count = row_count;

  perform set_config('app.estimation_takeoff_build','true',true);
  update public.estimation_takeoff_runs
  set status='completed',
      measurement_count=v_processed_measurements,
      output_count=v_output_count,
      boq_line_count=v_boq_line_count,
      completed_at=now()
  where id=v_run_id and company_id=v_company_id and status='building';

  return jsonb_build_object(
    'run_id',v_run_id,
    'run_number',v_run_number,
    'measurement_count',v_processed_measurements,
    'output_count',v_output_count,
    'boq_line_count',v_boq_line_count,
    'status','completed',
    'idempotent_replay',false
  );
end;
$function$;

revoke all on function public.estimation_generate_project_takeoff(uuid,uuid) from public, anon;
grant execute on function public.estimation_generate_project_takeoff(uuid,uuid) to authenticated;

comment on table public.estimation_takeoff_runs is
  'Append-only server-generated project take-off runs. A new run snapshots a new calculation attempt.';
comment on table public.estimation_takeoff_items is
  'Per-measurement, per-output calculation records with calculator and technical evidence snapshots.';
comment on table public.estimation_takeoff_boq_lines is
  'Project-level consolidated BOQ for one immutable take-off run; prices are intentionally stored elsewhere.';
