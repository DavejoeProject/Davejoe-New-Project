-- Configuration-driven estimation engine.
-- Company-scoped technical knowledge, immutable approved configuration versions,
-- isolated test runs, and immutable estimate snapshots.

create extension if not exists pgcrypto;

create table if not exists public.estimation_services (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  parent_service_id uuid references public.estimation_services(id) on delete restrict,
  service_code text not null,
  name text not null,
  description text,
  unit_of_measure text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, service_code),
  constraint estimation_service_not_self_parent check (parent_service_id is null or parent_service_id <> id)
);

create table if not exists public.estimation_catalog_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  item_code text not null,
  item_type text not null check (item_type in ('material','product','accessory','tool','equipment','consumable')),
  name text not null,
  brand text,
  product_model text,
  specification jsonb not null default '{}'::jsonb,
  unit_of_measure text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, item_code),
  check (current_unit_cost is null or current_unit_cost >= 0)
);

-- A knowledge item is the stable identity of a technical standard.
-- Each change to its definition is a new version; approved versions are immutable.
-- Financial prices are isolated from technical catalogue data and protected by a separate permission.
create table if not exists public.estimation_catalog_prices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  catalog_item_id uuid not null references public.estimation_catalog_items(id) on delete restrict,
  unit_cost numeric(18,4) not null check (unit_cost >= 0),
  currency text not null default 'NGN',
  source_note text,
  effective_from timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique(company_id,catalog_item_id)
);

create table if not exists public.estimation_knowledge_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  service_id uuid references public.estimation_services(id) on delete restrict,
  catalog_item_id uuid references public.estimation_catalog_items(id) on delete restrict,
  knowledge_code text not null,
  knowledge_type text not null check (knowledge_type in (
    'material_consumption','labour_productivity','labour_rate','wastage_allowance',
    'installation_method','furniture_template','cutting_parameter','tool_requirement',
    'site_decision_rule','technical_specification','quality_control_rule'
  )),
  name text not null,
  description text,
  current_approved_version_id uuid,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, knowledge_code)
);

create table if not exists public.estimation_knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  knowledge_item_id uuid not null references public.estimation_knowledge_items(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  definition jsonb not null default '{}'::jsonb,
  input_schema jsonb not null default '[]'::jsonb,
  evidence_refs jsonb not null default '[]'::jsonb,
  technical_notes text,
  demo_only boolean not null default true,
  status text not null default 'draft' check (status in ('draft','testing','pending_approval','approved','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(knowledge_item_id, version_number)
);

alter table public.estimation_knowledge_items
  drop constraint if exists estimation_knowledge_items_current_version_fk;
alter table public.estimation_knowledge_items
  add constraint estimation_knowledge_items_current_version_fk
  foreign key (current_approved_version_id)
  references public.estimation_knowledge_versions(id) on delete restrict;

create table if not exists public.estimation_formulas (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  service_id uuid not null references public.estimation_services(id) on delete restrict,
  formula_code text not null,
  name text not null,
  purpose text,
  output_unit text,
  active_version_id uuid,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id, formula_code)
);

create table if not exists public.estimation_formula_versions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  formula_id uuid not null references public.estimation_formulas(id) on delete restrict,
  version_number integer not null check (version_number > 0),
  formula_definition jsonb not null,
  input_schema jsonb not null default '[]'::jsonb,
  knowledge_version_refs jsonb not null default '[]'::jsonb,
  output_unit text,
  formula_notes text,
  demo_only boolean not null default true,
  status text not null default 'draft' check (status in ('draft','testing','pending_approval','approved','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(formula_id, version_number)
);

alter table public.estimation_formulas
  drop constraint if exists estimation_formulas_active_version_fk;
alter table public.estimation_formulas
  add constraint estimation_formulas_active_version_fk
  foreign key (active_version_id)
  references public.estimation_formula_versions(id) on delete restrict;

create table if not exists public.estimation_formula_test_cases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  formula_version_id uuid not null references public.estimation_formula_versions(id) on delete cascade,
  name text not null,
  description text,
  input_values jsonb not null default '{}'::jsonb,
  expected_result numeric(24,8),
  tolerance numeric(24,8) not null default 0.0001 check (tolerance >= 0),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.estimation_formula_test_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  formula_version_id uuid not null references public.estimation_formula_versions(id) on delete restrict,
  test_case_id uuid references public.estimation_formula_test_cases(id) on delete set null,
  environment text not null default 'sandbox' check (environment in ('sandbox','pre_release')),
  input_snapshot jsonb not null,
  actual_result numeric(24,8),
  expected_result numeric(24,8),
  passed boolean,
  error_message text,
  run_by uuid references auth.users(id) on delete set null,
  run_at timestamptz not null default now()
);

-- Every estimate stores the exact technical versions and calculation outputs used.
-- An approved estimate is a frozen commercial record; revisions create a new row.
create table if not exists public.estimation_estimates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_ref text not null,
  revision_number integer not null default 1 check (revision_number > 0),
  parent_estimate_id uuid references public.estimation_estimates(id) on delete restrict,
  project_id uuid references public.projects(id) on delete restrict,
  service_request_id uuid references public.service_requests(id) on delete set null,
  client_name text,
  project_name text,
  currency text not null default 'NGN',
  status text not null default 'draft' check (status in ('draft','pending_approval','approved','rejected','void')),
  line_items_snapshot jsonb not null default '[]'::jsonb,
  input_snapshot jsonb not null default '{}'::jsonb,
  formula_snapshot jsonb not null default '[]'::jsonb,
  technical_snapshot jsonb not null default '[]'::jsonb,
  demo_only boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  approval_notes text,
  unique(company_id, estimate_ref, revision_number)
);

-- Cost totals and pricing snapshots are not exposed through the general estimate table.
create table if not exists public.estimation_estimate_costs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null unique references public.estimation_estimates(id) on delete restrict,
  currency text not null default 'NGN',
  cost_snapshot jsonb not null default '{}'::jsonb,
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(18,2) not null default 0 check (total_amount >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.estimation_approval_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  entity_type text not null check (entity_type in ('formula_version','knowledge_version','estimate')),
  entity_id uuid not null,
  action text not null check (action in ('submitted','approved','rejected','published','voided','issued')),
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists estimation_services_company_parent_idx on public.estimation_services(company_id,parent_service_id);
create index if not exists estimation_catalog_company_type_idx on public.estimation_catalog_items(company_id,item_type);
create index if not exists estimation_catalog_prices_company_item_idx on public.estimation_catalog_prices(company_id,catalog_item_id);

create index if not exists estimation_knowledge_company_type_idx on public.estimation_knowledge_items(company_id,knowledge_type);
create index if not exists estimation_knowledge_versions_item_idx on public.estimation_knowledge_versions(knowledge_item_id,version_number desc);
create index if not exists estimation_formula_company_service_idx on public.estimation_formulas(company_id,service_id);
create index if not exists estimation_formula_versions_formula_idx on public.estimation_formula_versions(formula_id,version_number desc);
create index if not exists estimation_test_runs_version_idx on public.estimation_formula_test_runs(formula_version_id,run_at desc);
create index if not exists estimation_estimates_company_created_idx on public.estimation_estimates(company_id,created_at desc);
create index if not exists estimation_estimates_project_idx on public.estimation_estimates(project_id);
create index if not exists estimation_estimate_costs_estimate_idx on public.estimation_estimate_costs(estimate_id);
create index if not exists estimation_approval_events_entity_idx on public.estimation_approval_events(entity_type,entity_id,created_at desc);

create or replace function public.estimation_guard_approved_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and old.status = 'approved' then
    raise exception 'Approved technical configuration versions are immutable';
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'approved' then
      raise exception 'Approved technical configuration versions are immutable; create a new version';
    end if;
    if new.status = 'approved'
       and current_setting('app.estimation_approval', true) is distinct from 'true' then
      raise exception 'Configuration approval must use the authorised approval workflow';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.estimation_guard_approved_estimate()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Estimates cannot be deleted; use a void workflow';
  end if;
  if old.status = 'approved' then
    raise exception 'Approved estimates are immutable; create a new revision';
  end if;
  if new.status = 'approved'
     and current_setting('app.estimation_approval', true) is distinct from 'true' then
    raise exception 'Estimate approval must use the authorised approval workflow';
  end if;
  return new;
end;
$$;

drop trigger if exists estimation_knowledge_version_immutable on public.estimation_knowledge_versions;
create trigger estimation_knowledge_version_immutable
before update or delete on public.estimation_knowledge_versions
for each row execute function public.estimation_guard_approved_version();

drop trigger if exists estimation_formula_version_immutable on public.estimation_formula_versions;
create trigger estimation_formula_version_immutable
before update or delete on public.estimation_formula_versions
for each row execute function public.estimation_guard_approved_version();

drop trigger if exists estimation_approved_estimate_immutable on public.estimation_estimates;
create trigger estimation_approved_estimate_immutable
before update or delete on public.estimation_estimates
for each row execute function public.estimation_guard_approved_estimate();

create or replace function public.estimation_guard_approval_event()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Estimation approval history is append-only';
end;
$$;

drop trigger if exists estimation_approval_event_no_update on public.estimation_approval_events;
create trigger estimation_approval_event_no_update
before update or delete on public.estimation_approval_events
for each row execute function public.estimation_guard_approval_event();

-- Permission records are added without replacing or changing existing permissions.
insert into public.permissions(code,name,description,module,action)
select v.code,v.name,v.description,'estimation',v.action
from (values
 ('estimation.view','View Estimation','View estimation workspace and technical configuration','view'),
 ('estimation.create','Create Estimates','Create and revise draft estimates','create'),
 ('estimation.configure','Configure Technical Standards','Create and edit draft services, formulas and technical knowledge','configure'),
 ('estimation.test','Test Configurations','Run isolated formula and configuration test cases','test'),
 ('estimation.submit','Submit Configurations','Submit draft configurations for approval','submit'),
 ('estimation.approve','Approve Configurations and Estimates','Approve technical versions and estimates','approve'),
 ('estimation.publish','Publish Configurations','Publish approved configuration versions for operational use','publish'),
 ('estimation.pricing.view','View Estimation Pricing','View cost and price fields in the estimation workspace','pricing.view')
) as v(code,name,description,action)
where not exists (select 1 from public.permissions p where p.code = v.code);

-- Baseline access is intentionally conservative. Additional staff can be granted
-- the granular permissions later through the existing Roles & Permissions module.
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id
from public.roles r
join public.permissions p on p.code in (
 'estimation.view','estimation.create','estimation.configure','estimation.test',
 'estimation.submit','estimation.approve','estimation.publish','estimation.pricing.view'
)
where r.slug in ('management','executive_director')
and not exists (
  select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id
);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id
from public.roles r
join public.permissions p on p.code in (
 'estimation.view','estimation.configure','estimation.test','estimation.submit'
)
where r.slug='technical'
and not exists (
  select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id
);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id
from public.roles r
join public.permissions p on p.code in ('estimation.view','estimation.create')
where r.slug in ('admin','crm_sales')
and not exists (
  select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id
);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id
from public.roles r
join public.permissions p on p.code in ('estimation.view','estimation.pricing.view')
where r.slug in ('procurement','accounts')
and not exists (
  select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id
);

-- Tenant-aware RLS. Company access and granular permissions are both required.
alter table public.estimation_services enable row level security;
alter table public.estimation_catalog_items enable row level security;
alter table public.estimation_catalog_prices enable row level security;
alter table public.estimation_knowledge_items enable row level security;
alter table public.estimation_knowledge_versions enable row level security;
alter table public.estimation_formulas enable row level security;
alter table public.estimation_formula_versions enable row level security;
alter table public.estimation_formula_test_cases enable row level security;
alter table public.estimation_formula_test_runs enable row level security;
alter table public.estimation_estimates enable row level security;
alter table public.estimation_estimate_costs enable row level security;
alter table public.estimation_approval_events enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'estimation_services','estimation_catalog_items','estimation_knowledge_items',
    'estimation_knowledge_versions','estimation_formulas','estimation_formula_versions',
    'estimation_formula_test_cases','estimation_formula_test_runs','estimation_estimates',
    'estimation_approval_events'
  ] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.auth_has_company_id_access(company_id) and public.auth_has_permission(''estimation.view''))',
      t || '_select', t
    );
  end loop;
end;
$$;

drop policy if exists estimation_services_manage on public.estimation_services;
create policy estimation_services_manage on public.estimation_services
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_catalog_prices_select on public.estimation_catalog_prices;
create policy estimation_catalog_prices_select on public.estimation_catalog_prices
for select to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.pricing.view')
);

drop policy if exists estimation_catalog_prices_manage on public.estimation_catalog_prices;
create policy estimation_catalog_prices_manage on public.estimation_catalog_prices
for all to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
)
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
);

drop policy if exists estimation_estimate_costs_select on public.estimation_estimate_costs;
create policy estimation_estimate_costs_select on public.estimation_estimate_costs
for select to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.pricing.view')
);

drop policy if exists estimation_estimate_costs_insert on public.estimation_estimate_costs;
create policy estimation_estimate_costs_insert on public.estimation_estimate_costs
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and public.auth_has_permission('estimation.pricing.view')
  and created_by = auth.uid()
);

drop policy if exists estimation_catalog_items_manage on public.estimation_catalog_items;
create policy estimation_catalog_items_manage on public.estimation_catalog_items
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_knowledge_items_manage on public.estimation_knowledge_items;
create policy estimation_knowledge_items_manage on public.estimation_knowledge_items
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_knowledge_versions_manage on public.estimation_knowledge_versions;
create policy estimation_knowledge_versions_manage on public.estimation_knowledge_versions
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_formulas_manage on public.estimation_formulas;
create policy estimation_formulas_manage on public.estimation_formulas
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_formula_versions_manage on public.estimation_formula_versions;
create policy estimation_formula_versions_manage on public.estimation_formula_versions
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

drop policy if exists estimation_formula_test_cases_manage on public.estimation_formula_test_cases;
create policy estimation_formula_test_cases_manage on public.estimation_formula_test_cases
for all to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'));

drop policy if exists estimation_formula_test_runs_insert on public.estimation_formula_test_runs;
create policy estimation_formula_test_runs_insert on public.estimation_formula_test_runs
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.test')
  and run_by = auth.uid()
);
-- Test executions are immutable history after insertion.

drop policy if exists estimation_estimates_insert on public.estimation_estimates;
create policy estimation_estimates_insert on public.estimation_estimates
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and created_by = auth.uid()
  and status in ('draft','pending_approval')
);

drop policy if exists estimation_estimates_update on public.estimation_estimates;
create policy estimation_estimates_update on public.estimation_estimates
for update to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and status in ('draft','pending_approval','rejected')
)
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and status in ('draft','pending_approval','rejected')
);

-- Approval events can be read by authorised estimation users, but only workflow RPCs write them.
revoke insert, update, delete on public.estimation_approval_events from anon, authenticated;
revoke update, delete on public.estimation_formula_test_runs from anon, authenticated;

create or replace function public.estimation_submit_formula_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit formula configurations';
  end if;
  select company_id into v_company_id
  from public.estimation_formula_versions
  where id = p_version_id and status in ('draft','testing');
  if exists (
    select 1 from public.estimation_formula_versions
    where id=p_version_id and demo_only=false
  ) and not exists (
    select 1 from public.estimation_formula_test_runs
    where formula_version_id=p_version_id and passed=true
  ) then
    raise exception 'A production formula version needs at least one passing sandbox test before submission';
  end if;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Formula version was not found or is outside your company access';
  end if;
  update public.estimation_formula_versions
  set status='pending_approval', submitted_by=auth.uid(), submitted_at=now()
  where id=p_version_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'formula_version',p_version_id,'submitted',auth.uid());
end;
$$;

create or replace function public.estimation_approve_formula_version(p_version_id uuid,p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_formula_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve formula configurations';
  end if;
  select company_id,formula_id into v_company_id,v_formula_id
  from public.estimation_formula_versions
  where id=p_version_id and status='pending_approval';
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Pending formula version was not found or is outside your company access';
  end if;
  perform set_config('app.estimation_approval','true',true);
  update public.estimation_formula_versions
  set status='approved',approved_by=auth.uid(),approved_at=now(),approval_notes=p_notes
  where id=p_version_id;
  -- Demo-only versions can be approved for controlled demonstration but never become the active operational version.
  update public.estimation_formulas
  set active_version_id=p_version_id,updated_at=now()
  where id=v_formula_id and company_id=v_company_id
    and exists (
      select 1 from public.estimation_formula_versions
      where id=p_version_id and demo_only=false
    );
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'formula_version',p_version_id,'approved',p_notes,auth.uid());
  if exists (select 1 from public.estimation_formula_versions where id=p_version_id and demo_only=false) then
    insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
    values(v_company_id,'formula_version',p_version_id,'published','Published as the active operational formula version.',auth.uid());
  end if;
end;
$$;

create or replace function public.estimation_submit_knowledge_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit technical knowledge';
  end if;
  select company_id into v_company_id
  from public.estimation_knowledge_versions
  where id=p_version_id and status in ('draft','testing');
  if exists (
    select 1 from public.estimation_knowledge_versions
    where id=p_version_id and demo_only=false
      and jsonb_array_length(coalesce(evidence_refs,'[]'::jsonb))=0
  ) then
    raise exception 'A production technical standard must include at least one source/evidence reference';
  end if;
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Technical knowledge version was not found or is outside your company access';
  end if;
  update public.estimation_knowledge_versions
  set status='pending_approval',submitted_by=auth.uid(),submitted_at=now()
  where id=p_version_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'knowledge_version',p_version_id,'submitted',auth.uid());
end;
$$;

create or replace function public.estimation_approve_knowledge_version(p_version_id uuid,p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_knowledge_item_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve technical knowledge';
  end if;
  select company_id,knowledge_item_id into v_company_id,v_knowledge_item_id
  from public.estimation_knowledge_versions
  where id=p_version_id and status='pending_approval';
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Pending technical knowledge version was not found or is outside your company access';
  end if;
  perform set_config('app.estimation_approval','true',true);
  update public.estimation_knowledge_versions
  set status='approved',approved_by=auth.uid(),approved_at=now(),approval_notes=p_notes
  where id=p_version_id;
  -- Demo-only knowledge may be approved for demonstration but is not the active operational standard.
  update public.estimation_knowledge_items
  set current_approved_version_id=p_version_id,updated_at=now()
  where id=v_knowledge_item_id and company_id=v_company_id
    and exists (
      select 1 from public.estimation_knowledge_versions
      where id=p_version_id and demo_only=false
    );
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'knowledge_version',p_version_id,'approved',p_notes,auth.uid());
  if exists (select 1 from public.estimation_knowledge_versions where id=p_version_id and demo_only=false) then
    insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
    values(v_company_id,'knowledge_version',p_version_id,'published','Published as the active operational technical standard.',auth.uid());
  end if;
end;
$$;

create or replace function public.estimation_submit_estimate(p_estimate_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.submit') then
    raise exception 'You are not authorised to submit estimates';
  end if;
  select company_id into v_company_id
  from public.estimation_estimates
  where id=p_estimate_id and status in ('draft','rejected');
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Draft estimate was not found or is outside your company access';
  end if;
  update public.estimation_estimates
  set status='pending_approval',submitted_at=now()
  where id=p_estimate_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'submitted',auth.uid());
end;
$$;

create or replace function public.estimation_approve_estimate(p_estimate_id uuid,p_notes text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_demo_only boolean;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.approve') then
    raise exception 'You are not authorised to approve estimates';
  end if;
  select company_id,demo_only into v_company_id,v_demo_only
  from public.estimation_estimates
  where id=p_estimate_id and status='pending_approval';
  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Pending estimate was not found or is outside your company access';
  end if;
  if v_demo_only then
    raise exception 'Demo-only estimates cannot be approved for operational use. Replace provisional standards and create a new revision.';
  end if;
  perform set_config('app.estimation_approval','true',true);
  update public.estimation_estimates
  set status='approved',approved_by=auth.uid(),approved_at=now(),approval_notes=p_notes
  where id=p_estimate_id;
  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'approved',p_notes,auth.uid());
end;
$$;

revoke all on function public.estimation_submit_formula_version(uuid) from public;
revoke all on function public.estimation_approve_formula_version(uuid,text) from public;
revoke all on function public.estimation_submit_knowledge_version(uuid) from public;
revoke all on function public.estimation_approve_knowledge_version(uuid,text) from public;
revoke all on function public.estimation_approve_estimate(uuid,text) from public;
revoke all on function public.estimation_submit_estimate(uuid) from public;
grant execute on function public.estimation_submit_formula_version(uuid) to authenticated;
grant execute on function public.estimation_approve_formula_version(uuid,text) to authenticated;
grant execute on function public.estimation_submit_knowledge_version(uuid) to authenticated;
grant execute on function public.estimation_approve_knowledge_version(uuid,text) to authenticated;
grant execute on function public.estimation_approve_estimate(uuid,text) to authenticated;
grant execute on function public.estimation_submit_estimate(uuid) to authenticated;

comment on table public.estimation_knowledge_items is 'Stable technical knowledge identities; all operational definitions are versioned separately.';
comment on table public.estimation_knowledge_versions is 'Version-controlled technical standards. Approved rows are immutable.';
comment on table public.estimation_formula_versions is 'Version-controlled declarative calculation formulas; evaluated by the application DSL, never by SQL eval.';
comment on table public.estimation_formula_test_runs is 'Sandbox-only immutable test execution history.';
comment on table public.estimation_estimates is 'Commercial estimate snapshots. Approved estimates are immutable; revisions create a new record.';
comment on table public.estimation_approval_events is 'Append-only approval and publication history for estimation configurations and estimates.';


-- Prevent cross-company references even when a caller has access to multiple companies.
create or replace function public.estimation_enforce_company_references()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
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

drop trigger if exists estimation_services_company_refs on public.estimation_services;
create trigger estimation_services_company_refs before insert or update on public.estimation_services
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_catalog_prices_company_refs on public.estimation_catalog_prices;
create trigger estimation_catalog_prices_company_refs before insert or update on public.estimation_catalog_prices
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_knowledge_items_company_refs on public.estimation_knowledge_items;
create trigger estimation_knowledge_items_company_refs before insert or update on public.estimation_knowledge_items
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_knowledge_versions_company_refs on public.estimation_knowledge_versions;
create trigger estimation_knowledge_versions_company_refs before insert or update on public.estimation_knowledge_versions
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_formulas_company_refs on public.estimation_formulas;
create trigger estimation_formulas_company_refs before insert or update on public.estimation_formulas
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_formula_versions_company_refs on public.estimation_formula_versions;
create trigger estimation_formula_versions_company_refs before insert or update on public.estimation_formula_versions
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_formula_test_cases_company_refs on public.estimation_formula_test_cases;
create trigger estimation_formula_test_cases_company_refs before insert or update on public.estimation_formula_test_cases
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_formula_test_runs_company_refs on public.estimation_formula_test_runs;
create trigger estimation_formula_test_runs_company_refs before insert on public.estimation_formula_test_runs
for each row execute function public.estimation_enforce_company_references();
drop trigger if exists estimation_estimate_costs_company_refs on public.estimation_estimate_costs;
create trigger estimation_estimate_costs_company_refs before insert on public.estimation_estimate_costs
for each row execute function public.estimation_enforce_company_references();

comment on table public.estimation_catalog_prices is 'Commercial item prices; access requires estimation.pricing.view.';
comment on table public.estimation_estimate_costs is 'Financial estimate totals and price snapshots; access requires estimation.pricing.view.';


-- Draft estimate-cost rows may be corrected while the estimate is still a draft.
-- Once an estimate is approved, no cost update is permitted.
drop policy if exists estimation_estimate_costs_update on public.estimation_estimate_costs;
create policy estimation_estimate_costs_update on public.estimation_estimate_costs
for update to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and public.auth_has_permission('estimation.pricing.view')
  and exists (select 1 from public.estimation_estimates e where e.id=estimate_id and e.status in ('draft','pending_approval','rejected'))
)
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.create')
  and public.auth_has_permission('estimation.pricing.view')
  and exists (select 1 from public.estimation_estimates e where e.id=estimate_id and e.status in ('draft','pending_approval','rejected'))
);

revoke all on function public.estimation_submit_estimate(uuid) from public;
grant execute on function public.estimation_submit_estimate(uuid) to authenticated;
