-- V4 parity slice: scoped work packages, auditable measurements and a guarded estimate workflow.
-- This migration is additive. Drawing objects are referenced by private Storage object keys;
-- it does not create a public bucket or expose signed URLs.

drop trigger if exists estimation_approved_estimate_immutable on public.estimation_estimates;

alter table public.estimation_estimates
  add column if not exists workflow_stage text not null default 'draft',
  add column if not exists workflow_stage_updated_at timestamptz not null default now();

update public.estimation_estimates
set workflow_stage = case
  when status = 'pending_approval' then 'technical_review'
  when status = 'approved' then 'quotation_approved'
  when status = 'rejected' then 'rejected'
  when status = 'void' then 'void'
  else 'draft'
end,
workflow_stage_updated_at = now();

alter table public.estimation_estimates
  drop constraint if exists estimation_estimates_workflow_stage_check;
alter table public.estimation_estimates
  add constraint estimation_estimates_workflow_stage_check
  check (workflow_stage in (
    'draft','technical_review','technical_verified','quotation_approved',
    'released_to_client','client_accepted','mobilisation_ready','rejected','void'
  ));

create unique index if not exists estimation_estimates_id_company_uidx
  on public.estimation_estimates(id,company_id);
create unique index if not exists estimation_services_id_company_uidx
  on public.estimation_services(id,company_id);
create unique index if not exists estimation_formula_versions_id_company_uidx
  on public.estimation_formula_versions(id,company_id);

create table if not exists public.estimation_work_packages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  parent_work_package_id uuid,
  package_type text not null check (package_type in (
    'building','floor','room','phase','section','zone','other'
  )),
  package_code text,
  name text not null check (length(trim(name)) between 1 and 160),
  description text,
  sort_order integer not null default 0,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint estimation_work_packages_estimate_fk
    foreign key (estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  constraint estimation_work_packages_parent_fk
    foreign key (parent_work_package_id,company_id,estimate_id)
    references public.estimation_work_packages(id,company_id,estimate_id) on delete restrict,
  constraint estimation_work_packages_id_company_estimate_unique
    unique (id,company_id,estimate_id)
);

create unique index if not exists estimation_work_packages_code_unique
  on public.estimation_work_packages(company_id,estimate_id,package_code)
  where package_code is not null;
create index if not exists estimation_work_packages_estimate_order_idx
  on public.estimation_work_packages(company_id,estimate_id,sort_order,name);

create table if not exists public.estimation_drawing_sheets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  storage_path text not null check (
    length(trim(storage_path)) between 3 and 700
    and storage_path !~* '(^/|(^|/)\.\.(/|$)|^https?://)'
  ),
  original_filename text not null check (length(trim(original_filename)) between 1 and 240),
  content_type text not null check (content_type in ('application/pdf','image/png','image/jpeg','image/webp')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 104857600),
  page_number integer not null default 1 check (page_number > 0),
  page_width_px numeric(14,4) check (page_width_px is null or page_width_px > 0),
  page_height_px numeric(14,4) check (page_height_px is null or page_height_px > 0),
  calibration_version integer not null default 0 check (calibration_version >= 0),
  known_distance_m numeric(14,6),
  calibration_pixel_distance numeric(14,4),
  calibration_points jsonb not null default '[]'::jsonb check (jsonb_typeof(calibration_points) = 'array'),
  scale_m_per_px numeric(18,10) generated always as (
    case
      when known_distance_m is not null and calibration_pixel_distance is not null
        and calibration_pixel_distance > 0
      then known_distance_m / calibration_pixel_distance
      else null
    end
  ) stored,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint estimation_drawing_sheets_estimate_fk
    foreign key (estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  constraint estimation_drawing_sheets_calibration_check check (
    (known_distance_m is null and calibration_pixel_distance is null)
    or (known_distance_m is not null and calibration_pixel_distance is not null
      and known_distance_m > 0 and calibration_pixel_distance > 0)
  ),
  constraint estimation_drawing_sheets_id_company_estimate_unique
    unique (id,company_id,estimate_id),
  constraint estimation_drawing_sheets_path_page_unique
    unique (company_id,estimate_id,storage_path,page_number)
);

create index if not exists estimation_drawing_sheets_estimate_idx
  on public.estimation_drawing_sheets(company_id,estimate_id,page_number);

create table if not exists public.estimation_measurements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  estimate_id uuid not null,
  work_package_id uuid,
  service_id uuid,
  formula_version_id uuid,
  drawing_sheet_id uuid,
  measurement_code text,
  name text not null check (length(trim(name)) between 1 and 180),
  measurement_type text not null check (measurement_type in (
    'wall_area','floor_area','ceiling_area','length','volume','count','direct_quantity','custom'
  )),
  unit_of_measure text not null check (length(trim(unit_of_measure)) between 1 and 24),
  gross_quantity numeric(18,4) not null check (gross_quantity >= 0),
  excluded_quantity numeric(18,4) not null default 0 check (excluded_quantity >= 0),
  net_quantity numeric(18,4) generated always as (gross_quantity - excluded_quantity) stored,
  repeat_count integer not null default 1 check (repeat_count between 1 and 10000),
  total_quantity numeric(22,4) generated always as ((gross_quantity - excluded_quantity) * repeat_count) stored,
  source_kind text not null default 'manual' check (source_kind in (
    'manual','drawing_trace','imported','field_measurement'
  )),
  drawing_page_number integer check (drawing_page_number is null or drawing_page_number > 0),
  scale_m_per_px numeric(18,10) check (scale_m_per_px is null or scale_m_per_px > 0),
  calculation_inputs jsonb not null default '{}'::jsonb check (jsonb_typeof(calculation_inputs) = 'object'),
  measurement_geometry jsonb not null default '{}'::jsonb check (jsonb_typeof(measurement_geometry) = 'object'),
  source_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(source_metadata) = 'object'),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint estimation_measurements_exclusion_check
    check (excluded_quantity <= gross_quantity),
  constraint estimation_measurements_estimate_fk
    foreign key (estimate_id,company_id)
    references public.estimation_estimates(id,company_id) on delete restrict,
  constraint estimation_measurements_package_fk
    foreign key (work_package_id,company_id,estimate_id)
    references public.estimation_work_packages(id,company_id,estimate_id) on delete restrict,
  constraint estimation_measurements_service_fk
    foreign key (service_id,company_id)
    references public.estimation_services(id,company_id) on delete restrict,
  constraint estimation_measurements_formula_version_fk
    foreign key (formula_version_id,company_id)
    references public.estimation_formula_versions(id,company_id) on delete restrict,
  constraint estimation_measurements_drawing_fk
    foreign key (drawing_sheet_id,company_id,estimate_id)
    references public.estimation_drawing_sheets(id,company_id,estimate_id) on delete restrict,
  constraint estimation_measurements_drawing_trace_check check (
    source_kind <> 'drawing_trace'
    or (
      drawing_sheet_id is not null
      and drawing_page_number is not null
      and scale_m_per_px is not null
      and measurement_geometry <> '{}'::jsonb
    )
  ),
  constraint estimation_measurements_id_company_estimate_unique
    unique (id,company_id,estimate_id)
);

create index if not exists estimation_measurements_estimate_idx
  on public.estimation_measurements(company_id,estimate_id,created_at desc);
create index if not exists estimation_measurements_package_idx
  on public.estimation_measurements(work_package_id,created_at desc);
create index if not exists estimation_measurements_service_idx
  on public.estimation_measurements(company_id,service_id);

comment on table public.estimation_work_packages is
  'Estimate-specific scope hierarchy. Supports building, floor, room, phase, section and zone locations.';
comment on table public.estimation_drawing_sheets is
  'Private drawing-page metadata and per-page calibration. storage_path is a private object key, never a public URL.';
comment on table public.estimation_measurements is
  'Traceable measured quantities. Gross, excluded, net, repeats and total remain separately auditable; drawing scale and geometry are snapshotted.';

create or replace function public.estimation_can_edit_scope(
  p_estimate_id uuid,
  p_company_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and public.auth_has_company_id_access(p_company_id)
    and (
      public.auth_has_permission('estimation.create')
      or public.auth_has_permission('estimation.configure')
    )
    and exists (
      select 1
      from public.estimation_estimates e
      where e.id = p_estimate_id
        and e.company_id = p_company_id
        and e.status in ('draft','pending_approval','rejected')
        and e.workflow_stage in ('draft','technical_review')
    );
$$;

revoke all on function public.estimation_can_edit_scope(uuid,uuid) from public;
grant execute on function public.estimation_can_edit_scope(uuid,uuid) to authenticated;

create or replace function public.estimation_guard_scope_record()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estimate_id uuid;
  v_company_id uuid;
  v_drawing_scale numeric;
  v_drawing_page integer;
begin
  if tg_op = 'DELETE' then
    v_estimate_id := old.estimate_id;
    v_company_id := old.company_id;
  else
    v_estimate_id := new.estimate_id;
    v_company_id := new.company_id;
  end if;

  if not public.estimation_can_edit_scope(v_estimate_id,v_company_id) then
    raise exception 'Estimate scope is locked or you are not authorised to edit it';
  end if;

  if tg_op <> 'DELETE' and tg_table_name = 'estimation_measurements'
     and new.source_kind = 'drawing_trace' then
    select scale_m_per_px,page_number
      into v_drawing_scale,v_drawing_page
    from public.estimation_drawing_sheets
    where id=new.drawing_sheet_id
      and company_id=new.company_id
      and estimate_id=new.estimate_id;
    if v_drawing_scale is null
       or v_drawing_scale is distinct from new.scale_m_per_px
       or v_drawing_page is distinct from new.drawing_page_number then
      raise exception 'Drawing trace must use the current calibration recorded for its exact drawing page';
    end if;
  end if;

  if tg_op = 'UPDATE' and (
    new.estimate_id is distinct from old.estimate_id
    or new.company_id is distinct from old.company_id
    or new.created_by is distinct from old.created_by
  ) then
    raise exception 'Scope records cannot be moved between estimates or reassigned';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.estimation_guard_scope_record() from public,anon,authenticated;

create trigger estimation_work_packages_scope_guard
before insert or update or delete on public.estimation_work_packages
for each row execute function public.estimation_guard_scope_record();
create trigger estimation_drawing_sheets_scope_guard
before insert or update or delete on public.estimation_drawing_sheets
for each row execute function public.estimation_guard_scope_record();
create trigger estimation_measurements_scope_guard
before insert or update or delete on public.estimation_measurements
for each row execute function public.estimation_guard_scope_record();

alter table public.estimation_work_packages enable row level security;
alter table public.estimation_drawing_sheets enable row level security;
alter table public.estimation_measurements enable row level security;

create policy estimation_work_packages_select on public.estimation_work_packages
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_work_packages_insert on public.estimation_work_packages
for insert to authenticated with check (
  public.estimation_can_edit_scope(estimate_id,company_id)
  and created_by = auth.uid()
);
create policy estimation_work_packages_update on public.estimation_work_packages
for update to authenticated
using (public.estimation_can_edit_scope(estimate_id,company_id))
with check (public.estimation_can_edit_scope(estimate_id,company_id));
create policy estimation_work_packages_delete on public.estimation_work_packages
for delete to authenticated using (public.estimation_can_edit_scope(estimate_id,company_id));

create policy estimation_drawing_sheets_select on public.estimation_drawing_sheets
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_drawing_sheets_insert on public.estimation_drawing_sheets
for insert to authenticated with check (
  public.estimation_can_edit_scope(estimate_id,company_id)
  and created_by = auth.uid()
);
create policy estimation_drawing_sheets_update on public.estimation_drawing_sheets
for update to authenticated
using (public.estimation_can_edit_scope(estimate_id,company_id))
with check (public.estimation_can_edit_scope(estimate_id,company_id));
create policy estimation_drawing_sheets_delete on public.estimation_drawing_sheets
for delete to authenticated using (public.estimation_can_edit_scope(estimate_id,company_id));

create policy estimation_measurements_select on public.estimation_measurements
for select to authenticated using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.view')
);
create policy estimation_measurements_insert on public.estimation_measurements
for insert to authenticated with check (
  public.estimation_can_edit_scope(estimate_id,company_id)
  and created_by = auth.uid()
);
create policy estimation_measurements_update on public.estimation_measurements
for update to authenticated
using (public.estimation_can_edit_scope(estimate_id,company_id))
with check (public.estimation_can_edit_scope(estimate_id,company_id));
create policy estimation_measurements_delete on public.estimation_measurements
for delete to authenticated using (public.estimation_can_edit_scope(estimate_id,company_id));

grant select,insert,update,delete on public.estimation_work_packages to authenticated;
grant select,insert,update,delete on public.estimation_drawing_sheets to authenticated;
grant select,insert,update,delete on public.estimation_measurements to authenticated;

create or replace function public.estimation_guard_approved_estimate()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_workflow_action boolean := coalesce(current_setting('app.estimation_workflow',true),'false') = 'true';
  v_workflow_only boolean;
begin
  if tg_op = 'DELETE' then
    raise exception 'Estimates cannot be deleted; use a void workflow';
  end if;

  v_workflow_only :=
    (to_jsonb(new) - 'workflow_stage' - 'workflow_stage_updated_at')
    = (to_jsonb(old) - 'workflow_stage' - 'workflow_stage_updated_at');

  if (old.status = 'approved'
      or old.workflow_stage in ('quotation_approved','released_to_client','client_accepted','mobilisation_ready'))
     and not (v_workflow_action and v_workflow_only) then
    raise exception 'Approved estimate snapshots are immutable; only authorised workflow stage transitions are permitted';
  end if;

  if new.workflow_stage is distinct from old.workflow_stage and not v_workflow_action then
    raise exception 'Estimate workflow stages can only be changed through the authorised workflow';
  end if;

  if new.status = 'approved'
     and old.status is distinct from 'approved'
     and current_setting('app.estimation_approval',true) is distinct from 'true' then
    raise exception 'Estimate approval must use the authorised approval workflow';
  end if;

  return new;
end;
$$;

create trigger estimation_approved_estimate_immutable
before update or delete on public.estimation_estimates
for each row execute function public.estimation_guard_approved_estimate();

insert into public.permissions(code,name,description,module,action)
select 'estimation.verify','Verify Technical Estimate Scope',
  'Verify dimensions, service scope, measurements and technical completeness',
  'estimation','verify'
where not exists (select 1 from public.permissions where code='estimation.verify');

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id
from public.roles r
join public.permissions p on p.code='estimation.verify'
where r.slug in ('technical','management','executive_director')
and not exists (
  select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id
);

alter table public.estimation_approval_events
  drop constraint if exists estimation_approval_events_action_check;
alter table public.estimation_approval_events
  add constraint estimation_approval_events_action_check
  check (action in ('submitted','verified','approved','rejected','published','voided','issued'));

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
  where id=p_estimate_id
    and status in ('draft','rejected')
    and workflow_stage in ('draft','rejected');

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Draft estimate was not found or is outside your company access';
  end if;

  if exists (
    select 1 from public.estimation_estimates
    where id=p_estimate_id and demo_only=true
  ) then
    raise exception 'Demo-only estimates cannot be submitted for operational approval';
  end if;

  perform set_config('app.estimation_workflow','true',true);
  update public.estimation_estimates
  set status='pending_approval',
      workflow_stage='technical_review',
      workflow_stage_updated_at=now(),
      submitted_at=now()
  where id=p_estimate_id;

  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'submitted',auth.uid());
end;
$$;

create or replace function public.estimation_mark_technical_verified(
  p_estimate_id uuid,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
  v_demo_only boolean;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.verify') then
    raise exception 'You are not authorised to verify technical estimate scope';
  end if;

  select company_id,demo_only into v_company_id,v_demo_only
  from public.estimation_estimates
  where id=p_estimate_id
    and status='pending_approval'
    and workflow_stage='technical_review'
  for update;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Estimate is not awaiting technical verification or is outside your company access';
  end if;
  if v_demo_only then
    raise exception 'Demo-only estimates cannot pass technical verification';
  end if;
  if not exists (
    select 1 from public.estimation_work_packages
    where estimate_id=p_estimate_id and company_id=v_company_id
  ) or not exists (
    select 1 from public.estimation_measurements
    where estimate_id=p_estimate_id and company_id=v_company_id
  ) then
    raise exception 'Add at least one work location and one traceable measurement before technical verification';
  end if;

  perform set_config('app.estimation_workflow','true',true);
  update public.estimation_estimates
  set workflow_stage='technical_verified',
      workflow_stage_updated_at=now()
  where id=p_estimate_id;

  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'verified',p_notes,auth.uid());
end;
$$;

create or replace function public.estimation_approve_estimate(
  p_estimate_id uuid,
  p_notes text default null
)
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
  where id=p_estimate_id
    and status='pending_approval'
    and workflow_stage='technical_verified'
  for update;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Technically verified estimate was not found or is outside your company access';
  end if;
  if v_demo_only then
    raise exception 'Demo-only estimates cannot be approved for operational use';
  end if;

  perform set_config('app.estimation_approval','true',true);
  perform set_config('app.estimation_workflow','true',true);
  update public.estimation_estimates
  set status='approved',
      workflow_stage='quotation_approved',
      workflow_stage_updated_at=now(),
      approved_by=auth.uid(),
      approved_at=now(),
      approval_notes=p_notes
  where id=p_estimate_id;

  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,notes,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'approved',p_notes,auth.uid());
end;
$$;

create or replace function public.estimation_release_quotation(p_estimate_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or not public.auth_has_permission('estimation.publish') then
    raise exception 'You are not authorised to release customer quotations';
  end if;

  select company_id into v_company_id
  from public.estimation_estimates
  where id=p_estimate_id
    and status='approved'
    and workflow_stage='quotation_approved'
  for update;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id) then
    raise exception 'Approved quotation was not found or is outside your company access';
  end if;

  perform set_config('app.estimation_workflow','true',true);
  update public.estimation_estimates
  set workflow_stage='released_to_client',
      workflow_stage_updated_at=now()
  where id=p_estimate_id;

  insert into public.estimation_approval_events(company_id,entity_type,entity_id,action,actor_id)
  values(v_company_id,'estimate',p_estimate_id,'issued',auth.uid());
end;
$$;

revoke all on function public.estimation_submit_estimate(uuid) from public,anon;
revoke all on function public.estimation_mark_technical_verified(uuid,text) from public,anon;
revoke all on function public.estimation_approve_estimate(uuid,text) from public,anon;
revoke all on function public.estimation_release_quotation(uuid) from public,anon;
grant execute on function public.estimation_submit_estimate(uuid) to authenticated;
grant execute on function public.estimation_mark_technical_verified(uuid,text) to authenticated;
grant execute on function public.estimation_approve_estimate(uuid,text) to authenticated;
grant execute on function public.estimation_release_quotation(uuid) to authenticated;

-- RPC ACL hardening: SECURITY DEFINER estimation workflows are authenticated-only.
-- Earlier migration revokes removed PUBLIC grants but left explicit anon grants in place.
revoke all on function public.estimation_submit_formula_version(uuid) from public, anon;
revoke all on function public.estimation_approve_formula_version(uuid,text) from public, anon;
revoke all on function public.estimation_submit_knowledge_version(uuid) from public, anon;
revoke all on function public.estimation_approve_knowledge_version(uuid,text) from public, anon;
revoke all on function public.estimation_submit_estimate(uuid) from public, anon;
revoke all on function public.estimation_approve_estimate(uuid,text) from public, anon;
revoke all on function public.estimation_run_formula_test(uuid,text,jsonb,numeric,numeric) from public, anon;
revoke all on function public.estimation_create_estimate(uuid,jsonb,text,text) from public, anon;

grant execute on function public.estimation_submit_formula_version(uuid) to authenticated;
grant execute on function public.estimation_approve_formula_version(uuid,text) to authenticated;
grant execute on function public.estimation_submit_knowledge_version(uuid) to authenticated;
grant execute on function public.estimation_approve_knowledge_version(uuid,text) to authenticated;
grant execute on function public.estimation_submit_estimate(uuid) to authenticated;
grant execute on function public.estimation_approve_estimate(uuid,text) to authenticated;
grant execute on function public.estimation_run_formula_test(uuid,text,jsonb,numeric,numeric) to authenticated;
grant execute on function public.estimation_create_estimate(uuid,jsonb,text,text) to authenticated;
