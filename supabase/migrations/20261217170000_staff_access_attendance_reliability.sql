-- Davejoe staff access, project assignment and reliable attendance
-- Additive / corrective migration. Existing staff roles, workforce rows and historical
-- attendance are preserved. Apply together with the matching application release.

begin;

-- 1. Store actual clock events explicitly. updated_at is not a clock-out event.
alter table public.attendance_records
  add column if not exists clock_in_at timestamptz,
  add column if not exists clock_out_at timestamptz;

update public.attendance_records
set clock_in_at = coalesce(
      clock_in_at,
      actual_resumption_at,
      case
        when evidence_reference in (
          'clock_in_recorded',
          'non_leadership_self_clock',
          'staff_self_clock_in',
          'supervisor_clock_in'
        ) then created_at
        else null
      end
    ),
    clock_out_at = coalesce(
      clock_out_at,
      case
        when coalesce(actual_hours, 0) > 0
          or evidence_reference = 'clock_out_recorded'
        then updated_at
        else null
      end
    )
where clock_in_at is null or (
  clock_out_at is null and (
    coalesce(actual_hours, 0) > 0
    or evidence_reference = 'clock_out_recorded'
  )
);

-- Do not silently create multiple workforce identities for the same login.
do $$
begin
  if exists (
    select 1 from public.workforce_members
    where profile_id is not null
    group by profile_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate workforce identities exist for at least one profile. Reconcile these records before enabling unique staff identity enforcement.';
  end if;
end;
$$;

create unique index if not exists workforce_members_one_identity_per_profile
  on public.workforce_members(profile_id)
  where profile_id is not null;

-- Enforce a single daily attendance session per workforce identity, regardless of project.
do $$
begin
  if exists (
    select 1
    from public.attendance_records
    group by workforce_member_id, attendance_date
    having count(*) > 1
  ) then
    raise exception 'Duplicate daily attendance sessions exist. Reconcile them before enabling the daily attendance guard.';
  end if;
end;
$$;

create unique index if not exists attendance_records_one_daily_session_per_worker
  on public.attendance_records(workforce_member_id, attendance_date);

-- Ensure expected_daily_hours exists and prevent duplicate active assignments per worker & project.
alter table public.project_workforce_assignments
  add column if not exists expected_daily_hours numeric(5,2) default 8;

do $$
begin
  if exists (
    select 1
    from public.project_workforce_assignments
    where is_active = true
    group by project_id, workforce_member_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate active project workforce assignments exist. Reconcile them before enabling unique active assignment enforcement.';
  end if;
end;
$$;

create unique index if not exists project_workforce_assignments_one_active_per_project
  on public.project_workforce_assignments(project_id, workforce_member_id)
  where is_active = true;

-- Replace legacy phone-matching helper with strict profile_id + company + active assignment boundary.
create or replace function public.auth_is_assigned_to_project(
  p_project_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_company_id uuid;
begin
  if p_project_id is null or p_user_id is null then
    return false;
  end if;

  if not public.auth_is_active(p_user_id) then
    return false;
  end if;

  select pr.company_id into v_company_id
  from public.projects pr
  where pr.id = p_project_id;

  if v_company_id is null or not public.auth_has_company_id_access(v_company_id, p_user_id) then
    return false;
  end if;

  if exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id
      and lower(coalesce(r.slug, '')) in ('management', 'executive_director', 'admin')
  ) then
    return true;
  end if;

  if to_regclass('public.project_members') is not null then
    if exists (
      select 1
      from public.project_members pm
      where pm.project_id = p_project_id
        and pm.user_id = p_user_id
        and pm.removed_at is null
    ) then
      return true;
    end if;
  end if;

  return exists (
    select 1
    from public.project_workforce_assignments pwa
    join public.workforce_members wm on wm.id = pwa.workforce_member_id
    where pwa.project_id = p_project_id
      and pwa.is_active = true
      and (pwa.end_date is null or pwa.end_date >= v_today)
      and wm.profile_id = p_user_id
      and wm.status::text = 'active'
  );
end;
$$;

revoke all on function public.auth_is_assigned_to_project(uuid, uuid) from public, anon;
grant execute on function public.auth_is_assigned_to_project(uuid, uuid) to authenticated, service_role;

-- 2. Authoritative workforce identity: users can only resolve/create their own identity.
-- Phone matching and direct browser inserts are deliberately not used.
create or replace function public.ensure_user_workforce_member(p_user_id uuid default auth.uid())
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_workforce_id uuid;
  v_role_slug text;
  v_trade text;
  v_code text;
begin
  if v_user_id is null or p_user_id is null or p_user_id <> v_user_id then
    raise exception 'You may only resolve your own staff identity.' using errcode = '42501';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_user_id
    and status::text = 'active';

  if v_profile.id is null then
    raise exception 'An active staff profile is required before attendance can be recorded.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.user_company_access uca
    join public.companies c on c.id = uca.company_id
    where uca.user_id = v_user_id
      and uca.is_active = true
      and uca.membership_status = 'active'
      and c.is_active = true
      and replace(lower(c.slug), '_', '-') = 'davejoe-interiors'
  ) then
    raise exception 'Your account does not have active Davejoe employee access. Client and Rehab accounts cannot use Davejoe staff attendance.' using errcode = '42501';
  end if;

  select wm.id, wm.status::text
  into v_workforce_id, v_trade
  from public.workforce_members wm
  where wm.profile_id = v_user_id
  order by wm.created_at asc
  limit 1;

  if v_workforce_id is not null then
    if lower(coalesce(v_trade, '')) <> 'active' then
      raise exception 'Your Staff Directory record is not active. Contact Administration.' using errcode = '42501';
    end if;
    return v_workforce_id;
  end if;

  select r.slug into v_role_slug
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = v_user_id
    and lower(r.slug) in (
      'management','executive_director','admin','supervisor','technical',
      'procurement','accounts','artisan','social_media_manager','crm_sales'
    )
  order by ur.assigned_at asc
  limit 1;

  if v_role_slug is null then
    raise exception 'No eligible Davejoe staff role is assigned to this account. Contact Administration.' using errcode = '42501';
  end if;

  v_trade := coalesce(
    nullif(trim(v_profile.job_title), ''),
    case v_role_slug
      when 'management' then 'Management / CEO'
      when 'executive_director' then 'Executive Director'
      when 'admin' then 'Admin / Client & Workforce Coordinator'
      when 'supervisor' then 'Site Supervisor'
      when 'technical' then 'Technical Inspection & QC Officer'
      when 'procurement' then 'Procurement & Logistics'
      when 'accounts' then 'Accounts / Finance'
      when 'artisan' then 'Artisan / Workforce'
      when 'social_media_manager' then 'Social Media Manager'
      when 'crm_sales' then 'CRM Sales / Business Development'
      else null
    end
  );

  if v_trade is null then
    raise exception 'Your staff role/job function is not assigned. Contact Administration to complete your Staff Directory setup.' using errcode = '42501';
  end if;

  v_code := 'STF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.workforce_members (
    profile_id, workforce_code, workforce_type, trade, status, phone, created_by,
    notes
  ) values (
    v_user_id, v_code, 'permanent', v_trade, 'active',
    nullif(trim(v_profile.phone), ''), v_user_id,
    'Staff identity provisioned securely for project attendance.'
  )
  on conflict (profile_id) where profile_id is not null
  do update set profile_id = excluded.profile_id
  returning id into v_workforce_id;

  return v_workforce_id;
end;
$$;

revoke all on function public.ensure_user_workforce_member(uuid) from public, anon;
grant execute on function public.ensure_user_workforce_member(uuid) to authenticated, service_role;

-- Administrator / supervisor provisioning for an internal employee who must be added
-- to a project before they can use the self-service clock-in path.
create or replace function public.ensure_project_staff_workforce_member(
  p_project_id uuid,
  p_staff_user_id uuid,
  p_workforce_type public.workforce_type default 'temporary'::public.workforce_type
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_project_company uuid;
  v_role_slug text;
  v_trade text;
  v_workforce_id uuid;
  v_workforce_status text;
  v_code text;
begin
  if v_actor is null or not public.auth_is_active(v_actor) then
    raise exception 'An active authenticated session is required.' using errcode = '42501';
  end if;
  if p_project_id is null or p_staff_user_id is null then
    raise exception 'A project and staff account are required.';
  end if;

  select pr.company_id into v_project_company
  from public.projects pr
  where pr.id = p_project_id;
  if v_project_company is null then
    raise exception 'Project not found or company is not configured.';
  end if;

  if not public.auth_has_company_id_access(v_project_company, v_actor) then
    raise exception 'You do not have access to this project company.' using errcode = '42501';
  end if;

  if not (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(p_project_id, v_actor)
      and (
        public.auth_has_permission('workforce.assign')
        or public.auth_has_role('supervisor')
      )
    )
  ) then
    raise exception 'You are not authorized to provision staff for this project.' using errcode = '42501';
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = p_staff_user_id
    and p.status::text = 'active';
  if v_profile.id is null then
    raise exception 'The selected staff profile is not active.';
  end if;

  if not exists (
    select 1
    from public.user_company_access uca
    join public.companies c on c.id = uca.company_id
    where uca.user_id = p_staff_user_id
      and uca.company_id = v_project_company
      and uca.is_active = true
      and uca.membership_status::text = 'active'
      and c.is_active = true
  ) then
    raise exception 'The selected staff profile does not have active access to this project company.' using errcode = '42501';
  end if;

  select r.slug into v_role_slug
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = p_staff_user_id
    and lower(r.slug) in (
      'management','executive_director','admin','supervisor','technical',
      'procurement','accounts','artisan','social_media_manager','crm_sales'
    )
  order by ur.assigned_at asc
  limit 1;
  if v_role_slug is null then
    raise exception 'This profile has no recognized Davejoe staff role. Assign the correct job role before project deployment.' using errcode = '42501';
  end if;

  select wm.id, wm.status::text
  into v_workforce_id, v_workforce_status
  from public.workforce_members wm
  where wm.profile_id = p_staff_user_id
  order by wm.created_at asc
  limit 1
  for update;

  if v_workforce_id is not null then
    if lower(coalesce(v_workforce_status,'')) <> 'active' then
      raise exception 'The selected staff member has an inactive Workforce Directory record. Reactivate it before assigning the project.';
    end if;
    return v_workforce_id;
  end if;

  v_trade := coalesce(
    nullif(trim(v_profile.job_title), ''),
    case v_role_slug
      when 'management' then 'Management / CEO'
      when 'executive_director' then 'Executive Director'
      when 'admin' then 'Admin / Client & Workforce Coordinator'
      when 'supervisor' then 'Site Supervisor'
      when 'technical' then 'Technical Inspection & QC Officer'
      when 'procurement' then 'Procurement & Logistics'
      when 'accounts' then 'Accounts / Finance'
      when 'artisan' then 'Artisan / Workforce'
      when 'social_media_manager' then 'Social Media Manager'
      when 'crm_sales' then 'CRM Sales / Business Development'
      else null
    end
  );
  if v_trade is null then
    raise exception 'The staff profile has no job function. Update the profile job title or role first.';
  end if;

  v_code := 'STF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.workforce_members(
    profile_id, workforce_code, workforce_type, trade, status, phone, created_by, notes
  ) values (
    p_staff_user_id, v_code, p_workforce_type, v_trade, 'active',
    nullif(trim(v_profile.phone), ''), v_actor,
    'Workforce identity provisioned by authorized project assignment.'
  )
  on conflict (profile_id) where profile_id is not null
  do update set profile_id = excluded.profile_id
  returning id into v_workforce_id;

  return v_workforce_id;
end;
$$;

revoke all on function public.ensure_project_staff_workforce_member(uuid,uuid,public.workforce_type) from public, anon;
grant execute on function public.ensure_project_staff_workforce_member(uuid,uuid,public.workforce_type) to authenticated, service_role;

-- Admin / leadership provisioning of a staff workforce identity without unsafe browser inserts.
create or replace function public.admin_provision_workforce_identity(
  p_profile_id uuid,
  p_workforce_type public.workforce_type default 'permanent'::public.workforce_type
)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_role_slug text;
  v_trade text;
  v_workforce_id uuid;
  v_workforce_status text;
  v_code text;
begin
  if v_actor is null or not public.auth_is_active(v_actor) then
    raise exception 'An active authenticated session is required.' using errcode = '42501';
  end if;

  if not public.auth_has_company_access('davejoe_interiors', v_actor) then
    raise exception 'Davejoe Interiors company access is required.' using errcode = '42501';
  end if;

  if not (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.create')
    or public.auth_has_permission('workforce.assign')
  ) then
    raise exception 'You are not authorized to provision staff workforce identities.' using errcode = '42501';
  end if;

  if p_profile_id is null then
    raise exception 'A staff profile ID is required.';
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = p_profile_id
    and p.status::text = 'active';
  if v_profile.id is null then
    raise exception 'The selected staff profile is not active.';
  end if;

  if not exists (
    select 1
    from public.user_company_access uca
    join public.companies c on c.id = uca.company_id
    where uca.user_id = p_profile_id
      and uca.is_active = true
      and uca.membership_status::text = 'active'
      and c.is_active = true
      and replace(lower(c.slug), '_', '-') = 'davejoe-interiors'
  ) then
    raise exception 'This account does not have active Davejoe Interiors membership.' using errcode = '42501';
  end if;

  select r.slug into v_role_slug
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = p_profile_id
    and lower(r.slug) in (
      'management','executive_director','admin','supervisor','technical',
      'procurement','accounts','artisan','social_media_manager','crm_sales'
    )
  order by ur.assigned_at asc
  limit 1;

  if v_role_slug is null then
    raise exception 'This profile has no eligible Davejoe staff role.' using errcode = '42501';
  end if;

  select wm.id, wm.status::text
  into v_workforce_id, v_workforce_status
  from public.workforce_members wm
  where wm.profile_id = p_profile_id
  order by wm.created_at asc
  limit 1
  for update;

  if v_workforce_id is not null then
    if lower(coalesce(v_workforce_status, '')) <> 'active' then
      raise exception 'This staff member has an inactive Workforce Directory record. Reactivate it before assigning a project.';
    end if;
    return v_workforce_id;
  end if;

  v_trade := coalesce(
    nullif(trim(v_profile.job_title), ''),
    case v_role_slug
      when 'management' then 'Management / CEO'
      when 'executive_director' then 'Executive Director'
      when 'admin' then 'Admin / Client & Workforce Coordinator'
      when 'supervisor' then 'Site Supervisor'
      when 'technical' then 'Technical Inspection & QC Officer'
      when 'procurement' then 'Procurement & Logistics'
      when 'accounts' then 'Accounts / Finance'
      when 'artisan' then 'Artisan / Workforce'
      when 'social_media_manager' then 'Social Media Manager'
      when 'crm_sales' then 'CRM Sales / Business Development'
      else null
    end
  );

  v_code := 'STF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into public.workforce_members (
    profile_id, workforce_code, workforce_type, trade, status, phone, created_by, notes
  ) values (
    p_profile_id, v_code, p_workforce_type, v_trade, 'active',
    nullif(trim(v_profile.phone), ''), v_actor,
    'Workforce identity provisioned via Administration.'
  )
  on conflict (profile_id) where profile_id is not null
  do update set profile_id = excluded.profile_id
  returning id into v_workforce_id;

  return v_workforce_id;
end;
$$;

revoke all on function public.admin_provision_workforce_identity(uuid,public.workforce_type) from public, anon;
grant execute on function public.admin_provision_workforce_identity(uuid,public.workforce_type) to authenticated, service_role;

-- Atomic project workforce assignment RPC: optional identity onboarding + assignment + project_members sync.
create or replace function public.assign_staff_to_project(
  p_project_id uuid,
  p_workforce_member_id uuid default null,
  p_staff_user_id uuid default null,
  p_workforce_type public.workforce_type default null,
  p_role_on_project text default null,
  p_expected_daily_hours numeric default 8,
  p_start_date date default null,
  p_end_date date default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_project_company uuid;
  v_project_status text;
  v_workforce_id uuid := p_workforce_member_id;
  v_profile_id uuid;
  v_trade text;
  v_worker_status text;
  v_assignment_id uuid;
  v_hours numeric(5,2) := coalesce(p_expected_daily_hours, 8);
begin
  if v_actor is null or not public.auth_is_active(v_actor) then
    raise exception 'An active authenticated session is required.' using errcode = '42501';
  end if;
  if p_project_id is null then
    raise exception 'A project must be selected.';
  end if;
  if p_end_date is not null and p_start_date is not null and p_end_date < p_start_date then
    raise exception 'Assignment end date cannot be earlier than the start date.';
  end if;
  if v_hours <= 0 or v_hours > 24 then
    raise exception 'Expected daily hours must be between 0.5 and 24.';
  end if;

  select pr.company_id, pr.status::text
  into v_project_company, v_project_status
  from public.projects pr
  where pr.id = p_project_id;

  if v_project_company is null then
    raise exception 'Project not found or missing company configuration.';
  end if;
  if not public.auth_has_company_id_access(v_project_company, v_actor) then
    raise exception 'Access denied to this project company.' using errcode = '42501';
  end if;
  if lower(coalesce(v_project_status, '')) in ('cancelled','closed','completed') then
    raise exception 'Cannot assign staff to a % project.', upper(v_project_status);
  end if;

  if not (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(p_project_id, v_actor)
      and (
        public.auth_has_permission('workforce.assign')
        or public.auth_has_role('supervisor')
      )
    )
  ) then
    raise exception 'You are not authorized to assign staff to this project.' using errcode = '42501';
  end if;

  if v_workforce_id is null then
    if p_staff_user_id is null then
      raise exception 'Select a workforce member or internal staff user to assign.';
    end if;
    if p_workforce_type is null then
      raise exception 'Choose permanent or temporary staff type before assigning this account.';
    end if;
    v_workforce_id := public.ensure_project_staff_workforce_member(p_project_id, p_staff_user_id, p_workforce_type);
  end if;

  select wm.profile_id, wm.trade, wm.status::text
  into v_profile_id, v_trade, v_worker_status
  from public.workforce_members wm
  where wm.id = v_workforce_id
  for update;

  if v_worker_status is null then
    raise exception 'Workforce record not found.';
  end if;
  if lower(v_worker_status) <> 'active' then
    raise exception 'Workforce record is not active and cannot be assigned.';
  end if;

  if v_profile_id is not null and not exists (
    select 1
    from public.user_company_access uca
    where uca.user_id = v_profile_id
      and uca.company_id = v_project_company
      and uca.is_active = true
      and uca.membership_status::text = 'active'
  ) then
    raise exception 'Selected staff member does not have active access to this project company.' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.project_workforce_assignments pwa
    where pwa.project_id = p_project_id
      and pwa.workforce_member_id = v_workforce_id
      and pwa.is_active = true
  ) then
    raise exception 'This staff member is already actively assigned to the selected project.' using errcode = '23505';
  end if;

  insert into public.project_workforce_assignments (
    project_id, workforce_member_id, role_on_project, expected_daily_hours,
    start_date, end_date, notes, is_active, assigned_by
  ) values (
    p_project_id, v_workforce_id, nullif(trim(coalesce(p_role_on_project, '')), ''), v_hours,
    p_start_date, p_end_date, nullif(trim(coalesce(p_notes, '')), ''), true, v_actor
  )
  returning id into v_assignment_id;

  if v_profile_id is not null and to_regclass('public.project_members') is not null then
    if exists (
      select 1 from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = v_profile_id
    ) then
      update public.project_members
      set removed_at = null,
          assignment_role = coalesce(nullif(trim(coalesce(p_role_on_project, '')), ''), assignment_role, v_trade, 'staff')
      where project_id = p_project_id
        and user_id = v_profile_id
        and removed_at is not null;
    else
      insert into public.project_members (project_id, user_id, assignment_role, role)
      values (
        p_project_id,
        v_profile_id,
        coalesce(nullif(trim(coalesce(p_role_on_project, '')), ''), v_trade, 'staff'),
        coalesce(nullif(trim(coalesce(p_role_on_project, '')), ''), v_trade, 'staff')
      );
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'assignment_id', v_assignment_id,
    'workforce_member_id', v_workforce_id,
    'project_id', p_project_id
  );
end;
$$;

revoke all on function public.assign_staff_to_project(uuid,uuid,uuid,public.workforce_type,text,numeric,date,date,text) from public, anon;
grant execute on function public.assign_staff_to_project(uuid,uuid,uuid,public.workforce_type,text,numeric,date,date,text) to authenticated, service_role;

-- 3. Project assignment index for every signed-in employee. No phone-based identity matching,
-- removed direct memberships, expired assignments, or cross-company project leakage.
create or replace function public.get_my_assigned_projects()
returns table (
  project_id uuid,
  project_code text,
  name text,
  description text,
  project_type text,
  status text,
  address text,
  city text,
  state text,
  country text,
  start_date date,
  expected_completion_date date,
  actual_completion_date date,
  client_name text,
  client_contact_person text,
  client_phone text,
  client_email text,
  assignment_id uuid,
  workforce_member_id uuid,
  role_on_project text,
  assignment_start_date date,
  assignment_end_date date,
  assignment_notes text,
  assigned_at timestamptz,
  effective_start_date date,
  can_clock_in_today boolean,
  is_starting_today boolean,
  is_upcoming boolean,
  workforce_count bigint,
  today_attendance_count bigint,
  open_tasks_count bigint,
  materials_count bigint
)
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_workforce_ids uuid[];
begin
  if v_user_id is null or not public.auth_is_active(v_user_id) then
    raise exception 'An active authenticated session is required.' using errcode = '42501';
  end if;

  select coalesce(array_agg(wm.id), array[]::uuid[])
  into v_workforce_ids
  from public.workforce_members wm
  where wm.profile_id = v_user_id
    and wm.status::text = 'active';

  return query
  with candidate_links as (
    select
      pwa.project_id,
      pwa.id as assignment_id,
      pwa.workforce_member_id,
      nullif(trim(coalesce(pwa.role_on_project, '')), '') as role_on_project,
      pwa.start_date as assignment_start_date,
      pwa.end_date as assignment_end_date,
      nullif(trim(coalesce(pwa.notes, '')), '') as assignment_notes,
      pwa.assigned_at as assigned_at,
      1 as source_priority
    from public.project_workforce_assignments pwa
    join public.workforce_members wm on wm.id = pwa.workforce_member_id
    where pwa.is_active = true
      and (pwa.end_date is null or pwa.end_date >= v_today)
      and pwa.workforce_member_id = any(v_workforce_ids)
      and wm.profile_id = v_user_id
      and wm.status::text = 'active'

    union all

    select
      pm.project_id,
      pm.id as assignment_id,
      null::uuid as workforce_member_id,
      nullif(trim(coalesce(pm.assignment_role, '')), '') as role_on_project,
      null::date as assignment_start_date,
      null::date as assignment_end_date,
      null::text as assignment_notes,
      pm.assigned_at as assigned_at,
      2 as source_priority
    from public.project_members pm
    where pm.user_id = v_user_id
      and pm.removed_at is null
  ),
  deduped_links as (
    select distinct on (cl.project_id)
      cl.project_id,
      cl.assignment_id,
      cl.workforce_member_id,
      cl.role_on_project,
      cl.assignment_start_date,
      cl.assignment_end_date,
      cl.assignment_notes,
      cl.assigned_at
    from candidate_links cl
    order by cl.project_id, cl.source_priority asc, cl.assigned_at desc nulls last
  )
  select
    pr.id as project_id,
    coalesce(to_jsonb(pr)->>'project_code', to_jsonb(pr)->>'code', 'PRJ') as project_code,
    pr.name,
    to_jsonb(pr)->>'description' as description,
    to_jsonb(pr)->>'project_type' as project_type,
    coalesce(pr.status::text, 'in_progress') as status,
    to_jsonb(pr)->>'address' as address,
    to_jsonb(pr)->>'city' as city,
    to_jsonb(pr)->>'state' as state,
    to_jsonb(pr)->>'country' as country,
    pr.start_date::date as start_date,
    nullif(to_jsonb(pr)->>'expected_completion_date', '')::date as expected_completion_date,
    nullif(to_jsonb(pr)->>'actual_completion_date', '')::date as actual_completion_date,
    to_jsonb(c)->>'name' as client_name,
    to_jsonb(c)->>'contact_person' as client_contact_person,
    to_jsonb(c)->>'phone' as client_phone,
    to_jsonb(c)->>'email' as client_email,
    dl.assignment_id,
    dl.workforce_member_id,
    dl.role_on_project,
    dl.assignment_start_date,
    dl.assignment_end_date,
    dl.assignment_notes,
    dl.assigned_at,
    case
      when dl.assignment_start_date is null then pr.start_date::date
      when pr.start_date is null then dl.assignment_start_date
      else greatest(dl.assignment_start_date, pr.start_date::date)
    end as effective_start_date,
    (
      (
        case
          when dl.assignment_start_date is null then pr.start_date::date
          when pr.start_date is null then dl.assignment_start_date
          else greatest(dl.assignment_start_date, pr.start_date::date)
        end is null
        or
        case
          when dl.assignment_start_date is null then pr.start_date::date
          when pr.start_date is null then dl.assignment_start_date
          else greatest(dl.assignment_start_date, pr.start_date::date)
        end <= v_today
      )
      and (dl.assignment_end_date is null or dl.assignment_end_date >= v_today)
      and lower(coalesce(pr.status::text, 'in_progress')) not in ('cancelled','closed','completed')
    ) as can_clock_in_today,
    (
      case
        when dl.assignment_start_date is null then pr.start_date::date
        when pr.start_date is null then dl.assignment_start_date
        else greatest(dl.assignment_start_date, pr.start_date::date)
      end = v_today
    ) as is_starting_today,
    (
      case
        when dl.assignment_start_date is null then pr.start_date::date
        when pr.start_date is null then dl.assignment_start_date
        else greatest(dl.assignment_start_date, pr.start_date::date)
      end > v_today
    ) as is_upcoming,
    coalesce((
      select count(*)::bigint
      from public.project_workforce_assignments pwa2
      where pwa2.project_id = pr.id
        and pwa2.is_active = true
        and (pwa2.end_date is null or pwa2.end_date >= v_today)
    ), 0) as workforce_count,
    coalesce((
      select count(*)::bigint
      from public.attendance_records ar
      where ar.project_id = pr.id and ar.attendance_date = v_today
        and ar.status::text in ('present','late')
        and ar.clock_out_at is null
    ), 0) as today_attendance_count,
    coalesce((
      select count(*)::bigint
      from public.project_tasks pt
      where pt.project_id = pr.id
        and lower(coalesce(pt.status::text, 'pending')) not in ('completed','cancelled')
    ), 0) as open_tasks_count,
    coalesce((
      select count(*)::bigint
      from public.project_material_requirements pmr
      where pmr.project_id = pr.id
    ), 0) as materials_count
  from deduped_links dl
  join public.projects pr on pr.id = dl.project_id
  left join public.clients c on c.id = pr.client_id
  where public.auth_has_company_id_access(pr.company_id)
  order by
    ((
      case
        when dl.assignment_start_date is null then pr.start_date::date
        when pr.start_date is null then dl.assignment_start_date
        else greatest(dl.assignment_start_date, pr.start_date::date)
      end
    ) = v_today) desc,
    ((
      case
        when dl.assignment_start_date is null then pr.start_date::date
        when pr.start_date is null then dl.assignment_start_date
        else greatest(dl.assignment_start_date, pr.start_date::date)
      end
    ) <= v_today) desc nulls last,
    pr.name asc;
end;
$$;

revoke all on function public.get_my_assigned_projects() from public, anon;
grant execute on function public.get_my_assigned_projects() to authenticated, service_role;

-- 4. Atomic staff self clock-in. Only assigned projects can be clocked into; no
-- automatic selection of an arbitrary project or creation of a fake HQ project.
create or replace function public.clock_in_to_project(
  p_project_id uuid default null,
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_workforce_id uuid;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_project_id uuid := p_project_id;
  v_project_name text;
  v_project_status text;
  v_company_id uuid;
  v_project_start date;
  v_assignment_start date;
  v_assignment_end date;
  v_effective_start date;
  v_expected_hours numeric(5,2) := 8;
  v_inserted_id uuid;
  v_clock_in_at timestamptz := now();
begin
  if v_user_id is null or not public.auth_is_active(v_user_id) then
    raise exception 'An active authenticated staff session is required.' using errcode = '42501';
  end if;

  if public.auth_has_role('client_partner')
     or public.auth_has_role('rehab_inventory_cs')
     or public.auth_has_role('rehab_machine_operator') then
    raise exception 'This account is not part of Davejoe project workforce attendance.' using errcode = '42501';
  end if;

  if (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
     or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'The supplied GPS coordinates are invalid.';
  end if;

  v_workforce_id := public.ensure_user_workforce_member(v_user_id);

  if v_project_id is null then
    select gap.project_id, gap.name
    into v_project_id, v_project_name
    from public.get_my_assigned_projects() gap
    where gap.can_clock_in_today = true
    order by gap.is_starting_today desc, gap.assigned_at desc nulls last
    limit 1;

    if v_project_id is null then
      select gap.effective_start_date into v_effective_start
      from public.get_my_assigned_projects() gap
      where gap.is_upcoming = true
      order by gap.effective_start_date asc
      limit 1;

      if v_effective_start is not null then
        raise exception 'Your next assigned project starts on %. Clock-in opens on that date.', v_effective_start;
      end if;

      raise exception 'You do not have an active project assignment. Ask your Project Manager or Administration to add you to the project before clocking in.' using errcode = '42501';
    end if;
  end if;

  if not public.auth_has_company_id_access(
    (select p.company_id from public.projects p where p.id = v_project_id), v_user_id
  ) then
    raise exception 'Access denied. Your staff account does not have access to this project company.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.project_workforce_assignments pwa
    join public.workforce_members wm on wm.id = pwa.workforce_member_id
    where pwa.project_id = v_project_id
      and pwa.workforce_member_id = v_workforce_id
      and pwa.is_active = true
      and (pwa.end_date is null or pwa.end_date >= v_today)
      and wm.profile_id = v_user_id
      and wm.status::text = 'active'
  ) and not exists (
    select 1 from public.project_members pm
    where pm.project_id = v_project_id
      and pm.user_id = v_user_id
      and pm.removed_at is null
  ) and not public.auth_is_admin_or_leadership() then
    raise exception 'Access denied. You must be actively assigned to this project before clocking in.' using errcode = '42501';
  end if;

  select
    p.name,
    p.status::text,
    p.company_id,
    p.start_date::date
  into
    v_project_name,
    v_project_status,
    v_company_id,
    v_project_start
  from public.projects p
  where p.id = v_project_id;

  if v_project_name is null then
    raise exception 'The selected project could not be found.';
  end if;

  if lower(coalesce(v_project_status, '')) in ('cancelled','closed','completed') then
    raise exception 'Project "%" is %. Clock-in is not permitted.', v_project_name, upper(v_project_status);
  end if;

  select min(pwa.start_date), max(pwa.end_date), coalesce(max(pwa.expected_daily_hours), 8)
  into v_assignment_start, v_assignment_end, v_expected_hours
  from public.project_workforce_assignments pwa
  where pwa.project_id = v_project_id
    and pwa.workforce_member_id = v_workforce_id
    and pwa.is_active = true;

  v_effective_start := case
    when v_assignment_start is null then v_project_start
    when v_project_start is null then v_assignment_start
    else greatest(v_assignment_start, v_project_start)
  end;

  if v_effective_start is not null and v_effective_start > v_today then
    raise exception 'Project "%" is scheduled to start on %. You can clock in on that date.', v_project_name, v_effective_start;
  end if;

  if v_assignment_end is not null and v_assignment_end < v_today
     and not exists (
       select 1 from public.project_members pm
       where pm.project_id = v_project_id
         and pm.user_id = v_user_id
         and pm.removed_at is null
     ) then
    raise exception 'Your assignment to project "%" ended on %. Contact the Project Manager to renew it.', v_project_name, v_assignment_end;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_workforce_id::text || ':' || v_today::text, 0));

  if exists (
    select 1 from public.attendance_records ar
    where ar.attendance_date = v_today
      and (ar.workforce_member_id = v_workforce_id or ar.recorded_by = v_user_id)
  ) then
    raise exception 'You already have an attendance record for today. Refresh your attendance panel to see whether you are clocked in or clocked out.' using errcode = '23505';
  end if;

  insert into public.attendance_records (
    project_id, workforce_member_id, attendance_date, status,
    expected_hours, recorded_by, evidence_type, evidence_reference,
    latitude, longitude, clock_in_at, actual_resumption_at
  ) values (
    v_project_id, v_workforce_id, v_today, 'present',
    coalesce(v_expected_hours, 8), v_user_id,
    case when p_latitude is not null and p_longitude is not null then 'gps' else 'manual' end,
    'staff_self_clock_in',
    p_latitude, p_longitude, v_clock_in_at, v_clock_in_at
  )
  returning id into v_inserted_id;

  return jsonb_build_object(
    'success', true,
    'id', v_inserted_id,
    'attendance_id', v_inserted_id,
    'project_id', v_project_id,
    'project_name', v_project_name,
    'attendance_date', v_today,
    'status', 'present',
    'clock_in_at', v_clock_in_at
  );
exception
  when unique_violation then
    raise exception 'You already have an attendance record for today. Duplicate shifts are prevented.' using errcode = '23505';
end;
$$;

-- 5. Supervisor/authorized project staff can clock an assigned workforce member in.
create or replace function public.clock_in_workforce_member(
  p_project_id uuid,
  p_workforce_member_id uuid,
  p_status public.attendance_status default 'present'::public.attendance_status,
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_worker public.workforce_members%rowtype;
  v_project_name text;
  v_project_status text;
  v_project_start date;
  v_clock_in_at timestamptz := now();
  v_attendance_id uuid;
  v_is_assigned_worker boolean;
begin
  if v_user_id is null or not public.auth_is_active(v_user_id) then
    raise exception 'An active authenticated staff session is required.' using errcode = '42501';
  end if;

  if (p_latitude is not null and (p_latitude < -90 or p_latitude > 90))
     or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'The supplied GPS coordinates are invalid.';
  end if;

  if not (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(p_project_id, v_user_id)
      and (
        public.auth_has_role('supervisor')
        or public.auth_has_permission('attendance.create')
      )
    )
  ) then
    raise exception 'You are not authorized to record attendance for this project.' using errcode = '42501';
  end if;

  if p_status::text not in ('present','late','half_day') then
    raise exception 'Clock-in status must be Present, Late or Half Day.';
  end if;

  select * into v_worker
  from public.workforce_members wm
  where wm.id = p_workforce_member_id
    and wm.status::text = 'active';

  if v_worker.id is null then
    raise exception 'This workforce member is not active or was not found.';
  end if;

  select p.name, p.status::text, p.start_date::date
  into v_project_name, v_project_status, v_project_start
  from public.projects p
  where p.id = p_project_id
    and public.auth_has_company_id_access(p.company_id);

  if v_project_name is null then
    raise exception 'Project not found or outside your company access.';
  end if;

  if lower(coalesce(v_project_status, '')) in ('cancelled','closed','completed') then
    raise exception 'Project "%" is %. Clock-in is not permitted.', v_project_name, upper(v_project_status);
  end if;

  if v_project_start is not null and v_project_start > v_today then
    raise exception 'Project "%" starts on %. Workers cannot be clocked in early.', v_project_name, v_project_start;
  end if;

  select exists (
    select 1
    from public.project_workforce_assignments pwa
    where pwa.project_id = p_project_id
      and pwa.workforce_member_id = p_workforce_member_id
      and pwa.is_active = true
      and (pwa.start_date is null or pwa.start_date <= v_today)
      and (pwa.end_date is null or pwa.end_date >= v_today)
  ) or (
    v_worker.profile_id is not null and exists (
      select 1 from public.project_members pm
      where pm.project_id = p_project_id
        and pm.user_id = v_worker.profile_id
        and pm.removed_at is null
    )
  )
  into v_is_assigned_worker;

  if not v_is_assigned_worker then
    raise exception 'This worker is not actively assigned to the selected project (or assignment is future/expired).';
  end if;

  if exists (
    select 1 from public.attendance_records ar
    where ar.attendance_date = v_today
      and (
        ar.workforce_member_id = p_workforce_member_id
        or (v_worker.profile_id is not null and ar.recorded_by = v_worker.profile_id)
      )
  ) then
    raise exception 'This worker already has an attendance record for today.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_workforce_member_id::text || ':' || v_today::text, 0));

  insert into public.attendance_records (
    project_id, workforce_member_id, attendance_date, status,
    expected_hours, recorded_by, evidence_type, evidence_reference,
    latitude, longitude, clock_in_at, actual_resumption_at
  ) values (
    p_project_id, p_workforce_member_id, v_today, p_status,
    coalesce((
      select max(pwa.expected_daily_hours)
      from public.project_workforce_assignments pwa
      where pwa.project_id = p_project_id
        and pwa.workforce_member_id = p_workforce_member_id
        and pwa.is_active = true
    ), 8),
    v_user_id,
    case when p_latitude is not null and p_longitude is not null then 'gps' else 'manual' end,
    'supervisor_clock_in',
    p_latitude, p_longitude, v_clock_in_at, v_clock_in_at
  )
  returning id into v_attendance_id;

  return jsonb_build_object(
    'success', true,
    'id', v_attendance_id,
    'attendance_id', v_attendance_id,
    'project_id', p_project_id,
    'project_name', v_project_name,
    'attendance_date', v_today,
    'status', p_status::text,
    'clock_in_at', v_clock_in_at
  );
end;
$$;

-- 6. Clock-out is server-timestamped, race-safe and explicitly linked to the session.
create or replace function public.clock_out_attendance(p_attendance_record_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_record public.attendance_records%rowtype;
  v_worker_profile_id uuid;
  v_clock_in_at timestamptz;
  v_clock_out_at timestamptz := now();
  v_actual_hours numeric(8,2);
  v_is_owner boolean := false;
  v_can_manage boolean := false;
begin
  if v_user_id is null or not public.auth_is_active(v_user_id) then
    raise exception 'An active authenticated staff session is required.' using errcode = '42501';
  end if;

  select ar.* into v_record
  from public.attendance_records ar
  where ar.id = p_attendance_record_id
  for update;

  if v_record.id is null then
    raise exception 'Attendance record not found.';
  end if;

  select wm.profile_id into v_worker_profile_id
  from public.workforce_members wm
  where wm.id = v_record.workforce_member_id;

  v_is_owner := v_worker_profile_id = v_user_id or v_record.recorded_by = v_user_id;

  v_can_manage := public.auth_has_company_id_access(
      (select p.company_id from public.projects p where p.id = v_record.project_id),
      v_user_id
    )
    and (
      public.auth_is_admin_or_leadership()
      or (
        public.auth_is_assigned_to_project(v_record.project_id, v_user_id)
        and (
          public.auth_has_permission('attendance.update')
          or public.auth_has_role('supervisor')
        )
      )
    );

  if not v_is_owner and not v_can_manage then
    raise exception 'You may only clock out yourself or a worker on a project you are authorized to supervise.' using errcode = '42501';
  end if;

  if v_record.clock_out_at is not null then
    raise exception 'This attendance session has already been clocked out.';
  end if;

  v_clock_in_at := coalesce(v_record.clock_in_at, v_record.actual_resumption_at, v_record.created_at);

  if v_clock_in_at is null or v_clock_out_at < v_clock_in_at then
    raise exception 'The clock-in timestamp is missing or invalid. Ask Administration to correct the attendance record.';
  end if;

  v_actual_hours := round((extract(epoch from (v_clock_out_at - v_clock_in_at)) / 3600.0)::numeric, 2);

  update public.attendance_records
  set clock_in_at = coalesce(clock_in_at, v_clock_in_at),
      clock_out_at = v_clock_out_at,
      actual_hours = v_actual_hours,
      evidence_reference = 'clock_out_recorded',
      updated_at = v_clock_out_at
  where id = p_attendance_record_id;

  return jsonb_build_object(
    'success', true,
    'attendance_id', p_attendance_record_id,
    'clock_in_at', v_clock_in_at,
    'clock_out_at', v_clock_out_at,
    'actual_hours', v_actual_hours
  );
end;
$$;

-- Consolidated section 7 (RLS policies) placed below after RPC definitions to avoid duplicate definitions.

-- SECURITY DEFINER detail RPC: keep the app's project detail read inside the caller's company.
CREATE OR REPLACE FUNCTION public.get_my_project_full_details(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id uuid;
  v_today date;
  v_project jsonb;
  v_team jsonb;
  v_tasks jsonb;
  v_materials jsonb;
  v_notes jsonb;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL OR NOT public.auth_is_active(v_user_id) THEN
    RAISE EXCEPTION 'Unauthorized: active authenticated session required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_is_assigned_to_project(p_project_id, v_user_id) THEN
    RAISE EXCEPTION 'Access Denied: You are not assigned to this project.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.auth_has_company_id_access(
    (SELECT pr.company_id FROM public.projects pr WHERE pr.id = p_project_id),
    v_user_id
  ) THEN
    RAISE EXCEPTION 'Access Denied: This project belongs to a company your account cannot access.' USING ERRCODE = '42501';
  END IF;

  v_today := (now() AT TIME ZONE 'Africa/Lagos')::date;

  SELECT jsonb_build_object(
    'id', pr.id,
    'project_code', COALESCE(to_jsonb(pr)->>'project_code', to_jsonb(pr)->>'code', 'PRJ'),
    'name', pr.name,
    'description', to_jsonb(pr)->>'description',
    'project_type', to_jsonb(pr)->>'project_type',
    'status', COALESCE(pr.status::text, 'in_progress'),
    'address', to_jsonb(pr)->>'address',
    'city', to_jsonb(pr)->>'city',
    'state', to_jsonb(pr)->>'state',
    'country', to_jsonb(pr)->>'country',
    'start_date', pr.start_date,
    'expected_completion_date', NULLIF(to_jsonb(pr)->>'expected_completion_date', ''),
    'actual_completion_date', NULLIF(to_jsonb(pr)->>'actual_completion_date', ''),
    'client_name', to_jsonb(c)->>'name',
    'client_contact_person', to_jsonb(c)->>'contact_person',
    'client_phone', to_jsonb(c)->>'phone',
    'client_email', to_jsonb(c)->>'email'
  )
  INTO v_project
  FROM public.projects pr
  LEFT JOIN public.clients c ON c.id = pr.client_id
  WHERE pr.id = p_project_id;

  IF v_project IS NULL THEN
    RAISE EXCEPTION 'Project not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Active team members on project
  SELECT COALESCE(jsonb_agg(team_row ORDER BY team_row->>'name'), '[]'::jsonb)
  INTO v_team
  FROM (
    SELECT jsonb_build_object(
      'assignment_id', pwa.id,
      'workforce_member_id', wm.id,
      'workforce_code', wm.workforce_code,
      'name', COALESCE(
        NULLIF(trim(COALESCE(to_jsonb(p)->>'display_name', '')), ''),
        NULLIF(trim(concat_ws(' ', to_jsonb(p)->>'first_name', to_jsonb(p)->>'last_name')), ''),
        NULLIF(trim(COALESCE(to_jsonb(wm)->>'emergency_contact_name', '')), ''),
        'Staff ' || COALESCE(wm.workforce_code, '')
      ),
      'trade', wm.trade,
      'role_on_project', COALESCE(NULLIF(trim(pwa.role_on_project), ''), wm.trade, 'Team Member'),
      'start_date', pwa.start_date,
      'end_date', pwa.end_date,
      'phone', COALESCE(to_jsonb(wm)->>'phone', to_jsonb(p)->>'phone'),
      'status', wm.status
    ) AS team_row
    FROM public.project_workforce_assignments pwa
    JOIN public.workforce_members wm ON wm.id = pwa.workforce_member_id
    LEFT JOIN public.profiles p ON p.id = wm.profile_id
    WHERE pwa.project_id = p_project_id
      AND COALESCE(pwa.is_active, true) = true
  ) t;

  -- Project tasks
  IF to_regclass('public.project_tasks') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(task_row ORDER BY task_row->>'created_at' DESC), '[]'::jsonb)
    INTO v_tasks
    FROM (
      SELECT jsonb_build_object(
        'id', pt.id,
        'title', pt.title,
        'description', to_jsonb(pt)->>'description',
        'status', COALESCE(pt.status::text, 'pending'),
        'priority', COALESCE(pt.priority::text, 'medium'),
        'due_date', NULLIF(to_jsonb(pt)->>'due_date', ''),
        'deliverable', to_jsonb(pt)->>'deliverable',
        'required_materials', to_jsonb(pt)->>'required_materials',
        'required_tools', to_jsonb(pt)->>'required_tools',
        'required_ppe', to_jsonb(pt)->>'required_ppe',
        'technical_specifications', to_jsonb(pt)->>'technical_specifications',
        'safety_instructions', to_jsonb(pt)->>'safety_instructions',
        'created_at', pt.created_at
      ) AS task_row
      FROM public.project_tasks pt
      WHERE pt.project_id = p_project_id
      LIMIT 50
    ) tk;
  ELSE
    v_tasks := '[]'::jsonb;
  END IF;

  -- Assigned project materials
  IF to_regclass('public.project_material_requirements') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(mat_row), '[]'::jsonb)
    INTO v_materials
    FROM (
      SELECT jsonb_build_object(
        'id', pmr.id,
        'material_id', pmr.material_id,
        'material_name', COALESCE(to_jsonb(m)->>'name', 'Material Item'),
        'unit_of_measure', COALESCE(to_jsonb(m)->>'unit_of_measure', 'units'),
        'required_quantity', pmr.required_quantity,
        'approved_quantity', pmr.approved_quantity,
        'purpose', to_jsonb(pmr)->>'purpose',
        'status', COALESCE(to_jsonb(pmr)->>'status', 'assigned')
      ) AS mat_row
      FROM public.project_material_requirements pmr
      LEFT JOIN public.materials m ON m.id = pmr.material_id
      WHERE pmr.project_id = p_project_id
      LIMIT 50
    ) mt;
  ELSE
    v_materials := '[]'::jsonb;
  END IF;

  -- Project notes / daily reports
  IF to_regclass('public.project_notes') IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(note_row ORDER BY note_row->>'created_at' DESC), '[]'::jsonb)
    INTO v_notes
    FROM (
      SELECT jsonb_build_object(
        'id', pn.id,
        'title', to_jsonb(pn)->>'title',
        'content', to_jsonb(pn)->>'content',
        'note_type', COALESCE(to_jsonb(pn)->>'note_type', 'general'),
        'created_at', pn.created_at
      ) AS note_row
      FROM public.project_notes pn
      WHERE pn.project_id = p_project_id
      ORDER BY pn.created_at DESC
      LIMIT 15
    ) nt;
  ELSE
    v_notes := '[]'::jsonb;
  END IF;

  RETURN jsonb_build_object(
    'project', v_project,
    'team', v_team,
    'tasks', v_tasks,
    'materials', v_materials,
    'notes', v_notes,
    'server_date_lagos', v_today
  );
END;
$function$;

-- 7. Consolidated, non-duplicated company-scoped & project-assigned RLS policies.
-- Drops all legacy permissive OR-combined policies discovered across migrations.

alter table public.attendance_records enable row level security;
drop policy if exists attendance_insert_policy on public.attendance_records;
drop policy if exists attendance_records_insert_policy on public.attendance_records;
drop policy if exists attendance_records_update_policy on public.attendance_records;
drop policy if exists attendance_update_policy on public.attendance_records;
drop policy if exists attendance_select_policy on public.attendance_records;
drop policy if exists attendance_records_select_policy on public.attendance_records;
drop policy if exists attendance_select_scoped on public.attendance_records;
drop policy if exists attendance_insert_scoped on public.attendance_records;
drop policy if exists attendance_update_scoped on public.attendance_records;

create policy attendance_select_scoped
on public.attendance_records for select to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = attendance_records.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('attendance.view')
        or public.auth_has_role('supervisor')
      )
    )
    or exists (
      select 1 from public.workforce_members wm
      where wm.id = attendance_records.workforce_member_id
        and wm.profile_id = auth.uid()
    )
  )
);

create policy attendance_insert_scoped
on public.attendance_records for insert to authenticated
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = attendance_records.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_role('supervisor')
        or public.auth_has_permission('attendance.create')
      )
    )
  )
);

create policy attendance_update_scoped
on public.attendance_records for update to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = attendance_records.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_role('supervisor')
        or public.auth_has_permission('attendance.update')
      )
    )
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = attendance_records.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_role('supervisor')
        or public.auth_has_permission('attendance.update')
      )
    )
  )
);

alter table public.project_tasks enable row level security;
drop policy if exists project_tasks_assigned_staff_select_policy on public.project_tasks;
drop policy if exists project_tasks_select_policy on public.project_tasks;
drop policy if exists project_tasks_insert_policy on public.project_tasks;
drop policy if exists project_tasks_update_policy on public.project_tasks;
drop policy if exists project_tasks_delete_policy on public.project_tasks;
drop policy if exists project_tasks_select_scoped on public.project_tasks;
drop policy if exists project_tasks_insert_scoped on public.project_tasks;
drop policy if exists project_tasks_update_scoped on public.project_tasks;
drop policy if exists project_tasks_delete_scoped on public.project_tasks;

create policy project_tasks_select_scoped
on public.project_tasks for select to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_tasks.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('project_tasks.view')
        or assigned_to = auth.uid()
        or public.auth_has_role('supervisor')
        or public.auth_has_role('technical')
        or public.auth_has_role('artisan')
        or public.auth_has_role('procurement')
        or public.auth_has_role('accounts')
        or public.auth_has_role('social_media_manager')
        or public.auth_has_role('crm_sales')
      )
    )
  )
);

create policy project_tasks_insert_scoped
on public.project_tasks for insert to authenticated
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_tasks.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('project_tasks.create')
        or public.auth_has_role('supervisor')
      )
    )
  )
);

create policy project_tasks_update_scoped
on public.project_tasks for update to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_tasks.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        assigned_to = auth.uid()
        or public.auth_has_permission('project_tasks.update')
        or public.auth_has_role('supervisor')
        or public.auth_has_role('technical')
      )
    )
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_tasks.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        assigned_to = auth.uid()
        or public.auth_has_permission('project_tasks.update')
        or public.auth_has_role('supervisor')
        or public.auth_has_role('technical')
      )
    )
  )
);

create policy project_tasks_delete_scoped
on public.project_tasks for delete to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_tasks.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and public.auth_has_permission('project_tasks.delete')
    )
  )
);

alter table public.project_work_packages enable row level security;
drop policy if exists work_packages_select on public.project_work_packages;
drop policy if exists work_packages_select_policy on public.project_work_packages;
drop policy if exists work_packages_manage_policy on public.project_work_packages;
drop policy if exists work_packages_write on public.project_work_packages;
drop policy if exists work_packages_select_scoped on public.project_work_packages;
drop policy if exists work_packages_manage_scoped on public.project_work_packages;

create policy work_packages_select_scoped
on public.project_work_packages for select to authenticated
using (
  (
    exists (
      select 1 from public.projects pr
      where pr.id = project_work_packages.project_id
        and public.auth_has_company_id_access(pr.company_id, auth.uid())
    )
    and public.auth_is_assigned_to_project(project_id, auth.uid())
  )
  or (
    client_visible = true
    and public.auth_client_has_project_access(project_id, null::text, auth.uid())
  )
);

create policy work_packages_manage_scoped
on public.project_work_packages for all to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_work_packages.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_portal_manager(auth.uid())
    or (
      public.auth_is_active(auth.uid())
      and public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('work_packages.manage')
        or public.auth_has_permission('Manage Work Packages')
        or public.auth_has_permission('work_packages.inspect')
        or public.auth_has_permission('Inspect Work Packages')
        or public.auth_has_permission('work_packages.approve')
        or public.auth_has_permission('Approve Work Packages')
      )
    )
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_work_packages.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_portal_manager(auth.uid())
    or (
      public.auth_is_active(auth.uid())
      and public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('work_packages.manage')
        or public.auth_has_permission('Manage Work Packages')
        or public.auth_has_permission('work_packages.inspect')
        or public.auth_has_permission('Inspect Work Packages')
        or public.auth_has_permission('work_packages.approve')
        or public.auth_has_permission('Approve Work Packages')
      )
    )
  )
);

alter table public.project_progress_updates enable row level security;
drop policy if exists progress_updates_select on public.project_progress_updates;
drop policy if exists progress_updates_internal_write on public.project_progress_updates;
drop policy if exists progress_updates_client_ack on public.project_progress_updates;
drop policy if exists progress_updates_select_scoped on public.project_progress_updates;
drop policy if exists progress_updates_internal_write_scoped on public.project_progress_updates;
drop policy if exists progress_updates_client_ack_scoped on public.project_progress_updates;

create policy progress_updates_select_scoped
on public.project_progress_updates for select to authenticated
using (
  (
    exists (
      select 1 from public.projects pr
      where pr.id = project_progress_updates.project_id
        and public.auth_has_company_id_access(pr.company_id, auth.uid())
    )
    and public.auth_is_assigned_to_project(project_id, auth.uid())
  )
  or (
    client_visible = true
    and public.auth_client_has_project_access(project_id, null::text, auth.uid())
  )
);

create policy progress_updates_internal_write_scoped
on public.project_progress_updates for all to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_progress_updates.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_portal_manager(auth.uid())
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (public.auth_has_role('supervisor') or public.auth_has_role('technical'))
    )
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_progress_updates.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_portal_manager(auth.uid())
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (public.auth_has_role('supervisor') or public.auth_has_role('technical'))
    )
  )
);

create policy progress_updates_client_ack_scoped
on public.project_progress_updates for update to authenticated
using (
  client_visible = true
  and public.auth_client_has_project_access(project_id, null::text, auth.uid())
)
with check (
  client_visible = true
  and public.auth_client_has_project_access(project_id, null::text, auth.uid())
);

alter table public.project_workforce_assignments enable row level security;
drop policy if exists project_workforce_select_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_select_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_select_scoped on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_insert_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_insert_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_insert_scoped on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_update_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_update_policy on public.project_workforce_assignments;
drop policy if exists project_workforce_assignments_update_scoped on public.project_workforce_assignments;

create policy project_workforce_assignments_select_scoped
on public.project_workforce_assignments for select to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_workforce_assignments.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.view')
    or public.auth_has_role('supervisor')
    or public.auth_is_workforce_project_member(project_id)
    or exists (
      select 1 from public.workforce_members wm
      where wm.id = project_workforce_assignments.workforce_member_id
        and wm.profile_id = auth.uid()
    )
  )
);

create policy project_workforce_assignments_insert_scoped
on public.project_workforce_assignments for insert to authenticated
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_workforce_assignments.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('workforce.assign')
        or public.auth_has_role('supervisor')
      )
    )
  )
);

create policy project_workforce_assignments_update_scoped
on public.project_workforce_assignments for update to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_workforce_assignments.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('workforce.assign')
        or public.auth_has_role('supervisor')
      )
    )
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_workforce_assignments.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or (
      public.auth_is_assigned_to_project(project_id, auth.uid())
      and (
        public.auth_has_permission('workforce.assign')
        or public.auth_has_role('supervisor')
      )
    )
  )
);

alter table public.project_members enable row level security;
drop policy if exists project_members_assigned_staff_select_policy on public.project_members;
drop policy if exists project_members_select_policy on public.project_members;
drop policy if exists project_members_insert_policy on public.project_members;
drop policy if exists project_members_update_policy on public.project_members;
drop policy if exists project_members_delete_policy on public.project_members;
drop policy if exists project_members_select_scoped on public.project_members;
drop policy if exists project_members_insert_scoped on public.project_members;
drop policy if exists project_members_update_scoped on public.project_members;
drop policy if exists project_members_delete_scoped on public.project_members;

create policy project_members_select_scoped
on public.project_members for select to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_members.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    user_id = auth.uid()
    or public.auth_is_admin_or_leadership()
    or public.auth_has_permission('projects.manage_members')
    or public.auth_is_assigned_to_project(project_id, auth.uid())
  )
);

create policy project_members_insert_scoped
on public.project_members for insert to authenticated
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_members.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('projects.manage_members')
  )
);

create policy project_members_update_scoped
on public.project_members for update to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_members.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('projects.manage_members')
  )
)
with check (
  exists (
    select 1 from public.projects pr
    where pr.id = project_members.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('projects.manage_members')
  )
);

create policy project_members_delete_scoped
on public.project_members for delete to authenticated
using (
  exists (
    select 1 from public.projects pr
    where pr.id = project_members.project_id
      and public.auth_has_company_id_access(pr.company_id, auth.uid())
  )
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('projects.manage_members')
  )
);

alter table public.workforce_members enable row level security;
drop policy if exists workforce_members_select_policy on public.workforce_members;
drop policy if exists workforce_members_self_insert_policy on public.workforce_members;
drop policy if exists workforce_members_self_update_policy on public.workforce_members;
drop policy if exists workforce_members_insert_policy on public.workforce_members;
drop policy if exists workforce_insert_policy on public.workforce_members;
drop policy if exists workforce_members_update_policy on public.workforce_members;
drop policy if exists workforce_update_policy on public.workforce_members;
drop policy if exists workforce_members_select_scoped on public.workforce_members;
drop policy if exists workforce_members_insert_scoped on public.workforce_members;
drop policy if exists workforce_members_update_scoped on public.workforce_members;

create policy workforce_members_select_scoped
on public.workforce_members for select to authenticated
using (
  public.auth_has_company_access('davejoe_interiors', auth.uid())
  and (
    profile_id = auth.uid()
    or public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.view')
    or public.auth_has_permission('users.view')
    or public.auth_has_role('supervisor')
  )
);

create policy workforce_members_insert_scoped
on public.workforce_members for insert to authenticated
with check (
  public.auth_has_company_access('davejoe_interiors', auth.uid())
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.create')
  )
);

create policy workforce_members_update_scoped
on public.workforce_members for update to authenticated
using (
  public.auth_has_company_access('davejoe_interiors', auth.uid())
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.update')
  )
)
with check (
  public.auth_has_company_access('davejoe_interiors', auth.uid())
  and (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.update')
  )
);

-- Functions are callable only by authenticated users; no anonymous access.
revoke all on function public.clock_in_to_project(uuid,double precision,double precision) from public, anon;
revoke all on function public.clock_in_workforce_member(uuid,uuid,public.attendance_status,double precision,double precision) from public, anon;
revoke all on function public.clock_out_attendance(uuid) from public, anon;
grant execute on function public.clock_in_to_project(uuid,double precision,double precision) to authenticated, service_role;
grant execute on function public.clock_in_workforce_member(uuid,uuid,public.attendance_status,double precision,double precision) to authenticated, service_role;
grant execute on function public.clock_out_attendance(uuid) to authenticated, service_role;



-- 8. Correct company slug normalization and include the registered CRM Sales staff role.
create or replace function public.auth_has_company_access(
  p_company_slug text,
  p_user_id uuid default auth.uid()
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth_uid uuid := auth.uid();
  v_uid uuid;
  v_slug text;
  v_explicit_active boolean;
begin
  if v_auth_uid is not null and p_user_id is not null and p_user_id is distinct from v_auth_uid then
    return false;
  end if;

  v_uid := coalesce(v_auth_uid, p_user_id);
  v_slug := replace(lower(trim(coalesce(p_company_slug,''))),'-','_');

  if v_uid is null or v_slug = '' or not public.auth_is_active(v_uid) then
    return false;
  end if;

  select (uca.is_active and uca.membership_status::text = 'active')
  into v_explicit_active
  from public.user_company_access uca
  join public.companies c on c.id = uca.company_id
  where uca.user_id = v_uid
    and replace(lower(c.slug),'-','_') = v_slug
    and c.is_active = true
  limit 1;

  if v_explicit_active is not null then
    return v_explicit_active;
  end if;

  if v_slug = 'rehab_global' then
    return exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = v_uid
        and lower(coalesce(r.slug,'')) in ('rehab_inventory_cs','rehab_machine_operator')
    );
  end if;

  if v_slug = 'davejoe_interiors' then
    return exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = v_uid
        and lower(coalesce(r.slug,'')) in (
          'management','executive_director','admin','technical','supervisor',
          'procurement','accounts','artisan','social_media_manager','crm_sales'
        )
    );
  end if;

  return false;
end;
$$;

revoke all on function public.auth_has_company_access(text,uuid) from public, anon;
grant execute on function public.auth_has_company_access(text,uuid) to authenticated, service_role;

-- 9. Ensure employee workspaces and self-clock-in exist for every active Davejoe role.
-- No finance approval, project approval, client approval or administrator capabilities are added.
insert into public.role_permissions(role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'dashboard.view', 'profile.view', 'profile.update', 'projects.view', 'attendance.create'
)
where r.slug in ('procurement','social_media_manager','crm_sales')
  and not exists (
    select 1 from public.role_permissions rp
    where rp.role_id = r.id and rp.permission_id = p.id
  );

-- 10. Include crm_sales in get_staff_directory and enforce Davejoe Interiors boundary
--     so Rehab-only or external Client Partner accounts never mix into Davejoe Staff Directory.
create or replace function public.get_staff_directory(
  p_exclude_leadership boolean default false
)
returns table (
  profile_id uuid,
  email text,
  first_name text,
  last_name text,
  display_name text,
  phone text,
  job_title text,
  profile_status text,
  profile_created_at timestamptz,
  assigned_roles jsonb,
  workforce_id uuid,
  workforce_code text,
  workforce_trade text,
  workforce_status text,
  workforce_phone text
)
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_caller_id uuid := auth.uid();
  v_is_authorized boolean := false;
begin
  if v_caller_id is null or not public.auth_is_active(v_caller_id) then
    raise exception 'Unauthorized: active authenticated session required.' using errcode = '42501';
  end if;

  if not public.auth_has_company_access('davejoe_interiors', v_caller_id) then
    raise exception 'Davejoe Interiors staff access is required.' using errcode = '42501';
  end if;

  select (
    public.auth_has_role('management')
    or public.auth_has_role('executive_director')
    or public.auth_has_role('admin')
    or public.auth_has_role('supervisor')
    or public.auth_is_admin_or_leadership()
    or public.auth_has_permission('users.view')
    or public.auth_has_permission('workforce.view')
    or public.auth_has_permission('View Workforce')
  ) into v_is_authorized;

  if not v_is_authorized then
    raise exception 'Insufficient permissions to view staff directory.' using errcode = '42501';
  end if;

  return query
  select
    p.id::uuid as profile_id,
    coalesce(nullif(trim(p.email::text), ''), au.email::text)::text as email,
    p.first_name::text as first_name,
    p.last_name::text as last_name,
    coalesce(
      nullif(trim(p.display_name::text), ''),
      nullif(trim(coalesce(p.first_name::text, '') || ' ' || coalesce(p.last_name::text, '')), ''),
      split_part(coalesce(nullif(trim(p.email::text), ''), au.email::text, ''), '@', 1)
    )::text as display_name,
    p.phone::text as phone,
    p.job_title::text as job_title,
    coalesce(nullif(trim(p.status::text), ''), 'active')::text as profile_status,
    p.created_at::timestamptz as profile_created_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', r.id,
            'name', r.name,
            'slug', r.slug
          )
          order by r.name
        )
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
      ),
      '[]'::jsonb
    ) as assigned_roles,
    wm.id::uuid as workforce_id,
    wm.workforce_code::text as workforce_code,
    wm.trade::text as workforce_trade,
    wm.status::text as workforce_status,
    wm.phone::text as workforce_phone
  from public.profiles p
  left join auth.users au on au.id = p.id
  left join lateral (
    select w.id, w.workforce_code, w.trade, w.status, w.phone
    from public.workforce_members w
    where w.profile_id = p.id
    order by w.created_at desc
    limit 1
  ) wm on true
  where
    (
      exists (
        select 1
        from public.user_company_access uca
        join public.companies c on c.id = uca.company_id
        where uca.user_id = p.id
          and uca.is_active = true
          and uca.membership_status::text = 'active'
          and c.is_active = true
          and replace(lower(c.slug), '_', '-') = 'davejoe-interiors'
      )
      or exists (
        select 1
        from public.user_roles ur_dj
        join public.roles r_dj on r_dj.id = ur_dj.role_id
        where ur_dj.user_id = p.id
          and lower(coalesce(r_dj.slug, '')) in (
            'management','executive_director','admin','technical','supervisor',
            'procurement','accounts','artisan','social_media_manager','crm_sales'
          )
      )
    )
    and not (
      (
        exists (
          select 1
          from public.user_roles ur_cp
          join public.roles r_cp on r_cp.id = ur_cp.role_id
          where ur_cp.user_id = p.id
            and lower(coalesce(r_cp.slug, '')) in ('client_partner','rehab_inventory_cs','rehab_machine_operator')
        )
        or exists (
          select 1
          from public.client_contacts cc_ext
          where cc_ext.user_id = p.id
        )
      )
      and not exists (
        select 1
        from public.user_roles ur_int
        join public.roles r_int on r_int.id = ur_int.role_id
        where ur_int.user_id = p.id
          and lower(coalesce(r_int.slug, '')) in (
            'management','executive_director','admin','technical','supervisor',
            'procurement','accounts','artisan','social_media_manager','crm_sales'
          )
      )
    )
    and (
      not p_exclude_leadership
      or not exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and (
            lower(coalesce(r.slug, '')) in (
              'management','ceo','managing_director','executive_director',
              'executive_director_business_operations_strategy'
            )
            or lower(coalesce(r.name, '')) like '%executive director%'
            or lower(coalesce(r.name, '')) like '%management / ceo%'
            or lower(coalesce(r.name, '')) = 'management'
            or lower(coalesce(r.name, '')) = 'ceo'
          )
      )
    )
  order by p.created_at desc;
end;
$$;

revoke all on function public.get_staff_directory(boolean) from public, anon;
grant execute on function public.get_staff_directory(boolean) to authenticated, service_role;

-- 11. Real Staff Readiness & Data Integrity Report RPC for Admin & Leadership.
create or replace function public.get_staff_readiness_integrity_report()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_missing_identity jsonb := '[]'::jsonb;
  v_unassigned_staff jsonb := '[]'::jsonb;
  v_inactive_workforce jsonb := '[]'::jsonb;
  v_expired_assignments jsonb := '[]'::jsonb;
  v_future_assignments jsonb := '[]'::jsonb;
  v_duplicate_or_unlinked jsonb := '[]'::jsonb;
  v_active_staff_total integer := 0;
  v_ready_staff_count integer := 0;
begin
  if v_caller is null or not public.auth_is_active(v_caller) then
    raise exception 'Unauthorized: active authenticated session required.' using errcode = '42501';
  end if;

  if not public.auth_has_company_access('davejoe_interiors', v_caller) then
    raise exception 'Davejoe Interiors access required.' using errcode = '42501';
  end if;

  if not (
    public.auth_is_admin_or_leadership()
    or public.auth_has_permission('workforce.view')
    or public.auth_has_permission('users.view')
  ) then
    raise exception 'Insufficient permissions to view staff readiness integrity report.' using errcode = '42501';
  end if;

  with davejoe_staff as (
    select
      p.id as profile_id,
      coalesce(
        nullif(trim(p.display_name::text), ''),
        nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
        split_part(coalesce(nullif(trim(p.email::text), ''), au.email::text, ''), '@', 1)
      ) as full_name,
      coalesce(nullif(trim(p.email::text), ''), au.email::text) as email,
      p.phone as phone,
      coalesce(
        (
          select array_agg(lower(r.slug) order by r.slug)
          from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = p.id
            and lower(r.slug) in (
              'management','executive_director','admin','supervisor','technical',
              'procurement','accounts','artisan','social_media_manager','crm_sales'
            )
        ),
        array[]::text[]
      ) as role_slugs,
      wm.id as workforce_id,
      wm.workforce_code,
      wm.status::text as workforce_status
    from public.profiles p
    left join auth.users au on au.id = p.id
    left join public.workforce_members wm on wm.profile_id = p.id
    where p.status::text = 'active'
      and exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and lower(r.slug) in (
            'management','executive_director','admin','supervisor','technical',
            'procurement','accounts','artisan','social_media_manager','crm_sales'
          )
      )
      and (
        exists (
          select 1
          from public.user_company_access uca
          join public.companies c on c.id = uca.company_id
          where uca.user_id = p.id
            and uca.is_active = true
            and uca.membership_status::text = 'active'
            and c.is_active = true
            and replace(lower(c.slug), '_', '-') = 'davejoe-interiors'
        )
        or not exists (
          select 1 from public.user_company_access uca2 where uca2.user_id = p.id
        )
      )
  )
  select
    count(*)::integer,
    count(*) filter (
      where ds.workforce_id is not null
        and ds.workforce_status = 'active'
        and (
          exists (
            select 1
            from public.project_workforce_assignments pwa
            join public.projects pr on pr.id = pwa.project_id
            where pwa.workforce_member_id = ds.workforce_id
              and pwa.is_active = true
              and (pwa.end_date is null or pwa.end_date >= v_today)
              and coalesce(pwa.start_date, pr.start_date::date, v_today) <= v_today
              and lower(coalesce(pr.status::text, 'in_progress')) not in ('cancelled','closed','completed')
          )
          or exists (
            select 1
            from public.project_members pm
            join public.projects pr on pr.id = pm.project_id
            where pm.user_id = ds.profile_id
              and pm.removed_at is null
              and lower(coalesce(pr.status::text, 'in_progress')) not in ('cancelled','closed','completed')
          )
        )
    )::integer
  into v_active_staff_total, v_ready_staff_count
  from davejoe_staff ds;

  select coalesce(jsonb_agg(jsonb_build_object(
    'profile_id', ds.profile_id,
    'full_name', ds.full_name,
    'email', ds.email,
    'roles', ds.role_slugs
  ) order by ds.full_name), '[]'::jsonb)
  into v_missing_identity
  from (
    select
      p.id as profile_id,
      coalesce(nullif(trim(p.display_name::text), ''), nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) as full_name,
      p.email,
      coalesce((select array_agg(lower(r.slug)) from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id), array[]::text[]) as role_slugs
    from public.profiles p
    where p.status::text = 'active'
      and not exists (select 1 from public.workforce_members wm where wm.profile_id = p.id)
      and exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and lower(r.slug) in (
            'management','executive_director','admin','supervisor','technical',
            'procurement','accounts','artisan','social_media_manager','crm_sales'
          )
      )
  ) ds;

  select coalesce(jsonb_agg(jsonb_build_object(
    'profile_id', u.profile_id,
    'workforce_id', u.workforce_id,
    'full_name', u.full_name,
    'email', u.email,
    'roles', u.role_slugs
  ) order by u.full_name), '[]'::jsonb)
  into v_unassigned_staff
  from (
    select
      p.id as profile_id,
      wm.id as workforce_id,
      coalesce(nullif(trim(p.display_name::text), ''), nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) as full_name,
      p.email,
      coalesce((select array_agg(lower(r.slug)) from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p.id), array[]::text[]) as role_slugs
    from public.profiles p
    left join public.workforce_members wm on wm.profile_id = p.id
    where p.status::text = 'active'
      and exists (
        select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and lower(r.slug) in (
            'management','executive_director','admin','supervisor','technical',
            'procurement','accounts','artisan','social_media_manager','crm_sales'
          )
      )
      and not exists (
        select 1 from public.project_workforce_assignments pwa
        join public.projects pr on pr.id = pwa.project_id
        where pwa.workforce_member_id = wm.id
          and pwa.is_active = true
          and (pwa.end_date is null or pwa.end_date >= v_today)
          and lower(coalesce(pr.status::text, 'in_progress')) not in ('cancelled','closed','completed')
      )
      and not exists (
        select 1 from public.project_members pm
        join public.projects pr on pr.id = pm.project_id
        where pm.user_id = p.id
          and pm.removed_at is null
          and lower(coalesce(pr.status::text, 'in_progress')) not in ('cancelled','closed','completed')
      )
  ) u;

  select coalesce(jsonb_agg(jsonb_build_object(
    'workforce_id', wm.id,
    'workforce_code', wm.workforce_code,
    'profile_id', wm.profile_id,
    'full_name', coalesce(nullif(trim(p.display_name), ''), wm.emergency_contact_name, wm.workforce_code),
    'workforce_status', wm.status::text,
    'profile_status', p.status::text
  ) order by wm.created_at desc), '[]'::jsonb)
  into v_inactive_workforce
  from public.workforce_members wm
  left join public.profiles p on p.id = wm.profile_id
  where wm.status::text <> 'active';

  select coalesce(jsonb_agg(jsonb_build_object(
    'assignment_id', pwa.id,
    'project_id', pr.id,
    'project_name', pr.name,
    'workforce_member_id', wm.id,
    'workforce_code', wm.workforce_code,
    'staff_name', coalesce(nullif(trim(p.display_name), ''), wm.emergency_contact_name, wm.workforce_code),
    'end_date', pwa.end_date
  ) order by pwa.end_date asc), '[]'::jsonb)
  into v_expired_assignments
  from public.project_workforce_assignments pwa
  join public.projects pr on pr.id = pwa.project_id
  join public.workforce_members wm on wm.id = pwa.workforce_member_id
  left join public.profiles p on p.id = wm.profile_id
  where pwa.is_active = true
    and pwa.end_date is not null
    and pwa.end_date < v_today;

  select coalesce(jsonb_agg(jsonb_build_object(
    'assignment_id', pwa.id,
    'project_id', pr.id,
    'project_name', pr.name,
    'workforce_member_id', wm.id,
    'workforce_code', wm.workforce_code,
    'staff_name', coalesce(nullif(trim(p.display_name), ''), wm.emergency_contact_name, wm.workforce_code),
    'effective_start_date', coalesce(pwa.start_date, pr.start_date::date)
  ) order by coalesce(pwa.start_date, pr.start_date::date) asc), '[]'::jsonb)
  into v_future_assignments
  from public.project_workforce_assignments pwa
  join public.projects pr on pr.id = pwa.project_id
  join public.workforce_members wm on wm.id = pwa.workforce_member_id
  left join public.profiles p on p.id = wm.profile_id
  where pwa.is_active = true
    and coalesce(pwa.start_date, pr.start_date::date) > v_today;

  select coalesce(jsonb_agg(jsonb_build_object(
    'workforce_id', wm.id,
    'workforce_code', wm.workforce_code,
    'trade', wm.trade,
    'phone', wm.phone,
    'issue', case
      when wm.profile_id is null and exists (
        select 1 from public.profiles p2
        where nullif(trim(coalesce(p2.phone, '')), '') = nullif(trim(coalesce(wm.phone, '')), '')
      ) then 'unlinked_phone_matches_staff_profile'
      when wm.profile_id is null then 'standalone_without_profile'
      else 'duplicate_identity'
    end
  ) order by wm.created_at desc), '[]'::jsonb)
  into v_duplicate_or_unlinked
  from public.workforce_members wm
  where wm.profile_id is null;

  return jsonb_build_object(
    'generated_at', now(),
    'server_date_lagos', v_today,
    'summary', jsonb_build_object(
      'active_staff_total', v_active_staff_total,
      'ready_staff_count', v_ready_staff_count,
      'missing_workforce_identity_count', jsonb_array_length(v_missing_identity),
      'active_staff_unassigned_count', jsonb_array_length(v_unassigned_staff),
      'inactive_workforce_count', jsonb_array_length(v_inactive_workforce),
      'expired_active_assignments_count', jsonb_array_length(v_expired_assignments),
      'future_assignments_count', jsonb_array_length(v_future_assignments),
      'duplicate_or_unlinked_workforce_count', jsonb_array_length(v_duplicate_or_unlinked)
    ),
    'missing_workforce_identity', v_missing_identity,
    'unassigned_active_staff', v_unassigned_staff,
    'inactive_workforce_records', v_inactive_workforce,
    'expired_active_assignments', v_expired_assignments,
    'future_assignments', v_future_assignments,
    'duplicate_or_unlinked_identities', v_duplicate_or_unlinked
  );
end;
$$;

revoke all on function public.get_staff_readiness_integrity_report() from public, anon;
grant execute on function public.get_staff_readiness_integrity_report() to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
