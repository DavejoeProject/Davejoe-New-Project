-- ==============================================================================
-- Company-wide Marketing, Field Sales & CRM Hardening and Workflow Completeness
-- Additive, idempotent migration; preserves existing operational tables.
-- ==============================================================================

begin;

-- ------------------------------------------------------------------------------
-- 1. Granular Management Permissions (Separate from ordinary CRM/Capture roles)
-- ------------------------------------------------------------------------------
insert into public.permissions (code, name, description, module, action)
select v.code, v.name, v.description, 'crm', v.action
from (values
  ('crm.operations.manage', 'Manage CRM Operations', 'Company-wide management of CRM operations, queues, escalations and staff assignments.', 'manage_operations'),
  ('crm.reports.view', 'View CRM Management Reports', 'View company-wide CRM activity, pipeline, attribution and scorecard reports.', 'view_reports')
) v(code, name, description, action)
where not exists (select 1 from public.permissions p where p.code = v.code);

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in ('crm.operations.manage', 'crm.reports.view')
where r.slug in ('admin', 'management', 'executive_director')
  and not exists (
    select 1 from public.role_permissions rp
    where rp.role_id = r.id and rp.permission_id = p.id
  );

-- Ensure client_partner never receives CRM internal permissions
delete from public.role_permissions rp
using public.roles r, public.permissions p
where rp.role_id = r.id
  and rp.permission_id = p.id
  and r.slug = 'client_partner'
  and p.code like 'crm.%';

-- ------------------------------------------------------------------------------
-- 2. Strict Cross-Company & Manager Helper Functions (Zero crm.view bypass)
-- ------------------------------------------------------------------------------
create or replace function public.crm_user_belongs_to_company(p_company_id uuid, p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_slug text;
  v_canonical text;
  v_explicit_active boolean;
  v_is_internal_staff boolean;
begin
  if p_company_id is null or p_user_id is null or not public.auth_is_active(p_user_id) then
    return false;
  end if;

  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user_id
      and lower(coalesce(r.slug, '')) in (
        'admin', 'management', 'executive_director', 'supervisor', 'technical',
        'artisan', 'procurement', 'accounts', 'social_media_manager',
        'rehab_inventory_cs', 'rehab_machine_operator', 'crm_sales'
      )
  )
  into v_is_internal_staff;

  if not v_is_internal_staff then
    return false;
  end if;

  select lower(trim(coalesce(c.slug, '')))
  into v_slug
  from public.companies c
  where c.id = p_company_id
    and c.is_active = true;

  if v_slug is null then
    return false;
  end if;

  if replace(v_slug, '_', '-') in ('davejoe-interiors', 'davejoe') then
    v_canonical := 'davejoe_interiors';
  elsif replace(v_slug, '_', '-') in ('rehab-global-resources', 'rehab-global') then
    v_canonical := 'rehab_global';
  else
    return false;
  end if;

  -- Explicit user_company_access entry takes authoritative precedence (both allow and revoke)
  if to_regclass('public.user_company_access') is not null then
    select uca.is_active
    into v_explicit_active
    from public.user_company_access uca
    where uca.user_id = p_user_id
      and uca.company_id = p_company_id
    order by uca.is_active desc
    limit 1;

    if v_explicit_active is not null then
      return v_explicit_active;
    end if;
  end if;

  if v_canonical = 'davejoe_interiors' then
    return exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_user_id
        and lower(coalesce(r.slug, '')) in (
          'management', 'executive_director', 'admin', 'technical', 'supervisor',
          'procurement', 'accounts', 'artisan', 'social_media_manager', 'crm_sales'
        )
    );
  end if;

  if v_canonical = 'rehab_global' then
    return exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_user_id
        and lower(coalesce(r.slug, '')) in (
          'management', 'executive_director', 'rehab_inventory_cs', 'rehab_machine_operator'
        )
    );
  end if;

  return false;
end;
$function$;
revoke all on function public.crm_user_belongs_to_company(uuid, uuid) from public, anon, authenticated;

create or replace function public.crm_marketing_company_access(
  p_company_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select auth.uid() is not null
    and p_user_id = auth.uid()
    and public.crm_user_belongs_to_company(p_company_id, p_user_id);
$function$;
revoke all on function public.crm_marketing_company_access(uuid, uuid) from public, anon;
grant execute on function public.crm_marketing_company_access(uuid, uuid) to authenticated;

create or replace function public.crm_is_company_manager(
  p_company_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select auth.uid() is not null
    and p_user_id = auth.uid()
    and public.crm_marketing_company_access(p_company_id, p_user_id)
    and (
      public.auth_has_permission_code('crm.operations.manage', p_user_id)
      or public.auth_has_permission_code('crm.reports.view', p_user_id)
    );
$function$;
revoke all on function public.crm_is_company_manager(uuid, uuid) from public, anon;
grant execute on function public.crm_is_company_manager(uuid, uuid) to authenticated;

create or replace function public.crm_is_contributor(
  p_company_id uuid,
  p_lead_id uuid,
  p_opportunity_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select auth.uid() is not null
    and p_user_id = auth.uid()
    and exists (
      select 1
      from public.crm_contributors c
      where c.company_id = p_company_id
        and c.employee_id = p_user_id
        and (
          (p_lead_id is not null and c.lead_id = p_lead_id)
          or (p_opportunity_id is not null and c.opportunity_id = p_opportunity_id)
        )
    );
$function$;
revoke all on function public.crm_is_contributor(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.crm_is_contributor(uuid, uuid, uuid, uuid) to authenticated;

-- ------------------------------------------------------------------------------
-- 3. Schema Enhancements & Bug Fixes
-- ------------------------------------------------------------------------------
-- Ensure crm_duplicate_reviews allows 'email' and 'contact' match types produced by duplicate detector
do $dup_chk$
declare v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.crm_duplicate_reviews'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%match_type%'
  loop
    execute format('alter table public.crm_duplicate_reviews drop constraint if exists %I', v_con.conname);
  end loop;
end $dup_chk$;

alter table public.crm_duplicate_reviews
  add constraint crm_duplicate_reviews_match_type_check
  check (match_type in ('phone', 'email', 'organization', 'account', 'site', 'contact', 'manual'));

-- Rich optional field visit attributes & storage bucket
alter table public.crm_visits
  add column if not exists purpose text,
  add column if not exists products_discussed text,
  add column if not exists opportunity_identified boolean not null default false,
  add column if not exists latitude numeric(10,7),
  add column if not exists longitude numeric(10,7),
  add column if not exists evidence_url text,
  add column if not exists person_met_name text,
  add column if not exists person_met_role text;

-- Deduplicate any pre-existing exact duplicates in crm_contributors before creating unique indexes
delete from public.crm_contributors a
using public.crm_contributors b
where a.id > b.id
  and a.company_id = b.company_id
  and a.employee_id = b.employee_id
  and a.contribution_type = b.contribution_type
  and (
    (a.lead_id is not null and a.lead_id = b.lead_id)
    or (a.opportunity_id is not null and a.opportunity_id = b.opportunity_id)
  );

create unique index if not exists uq_crm_contributors_lead_emp_type
  on public.crm_contributors (company_id, lead_id, employee_id, contribution_type)
  where lead_id is not null;

create unique index if not exists uq_crm_contributors_opp_emp_type
  on public.crm_contributors (company_id, opportunity_id, employee_id, contribution_type)
  where opportunity_id is not null;

-- Private storage bucket for optional field visit photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'crm-visit-evidence',
  'crm-visit-evidence',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do nothing;

drop policy if exists crm_visit_evidence_select on storage.objects;
create policy crm_visit_evidence_select on storage.objects
for select to authenticated
using (
  bucket_id = 'crm-visit-evidence'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.crm_marketing_company_access(((storage.foldername(name))[1])::uuid, auth.uid())
  and (
    public.crm_is_company_manager(((storage.foldername(name))[1])::uuid, auth.uid())
    or (storage.foldername(name))[2] = auth.uid()::text
  )
);

drop policy if exists crm_visit_evidence_insert on storage.objects;
create policy crm_visit_evidence_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'crm-visit-evidence'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.crm_marketing_company_access(((storage.foldername(name))[1])::uuid, auth.uid())
  and public.auth_has_permission_code('crm.capture', auth.uid())
  and (storage.foldername(name))[2] = auth.uid()::text
);

-- ------------------------------------------------------------------------------
-- 4. Tighten RLS Policies (Replace crm.view company-wide bypass with crm_is_company_manager)
-- ------------------------------------------------------------------------------

-- crm_leads
drop policy if exists crm_leads_company_select on public.crm_leads;
create policy crm_leads_company_select on public.crm_leads
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.capture', auth.uid())
      and (
        originator_id = auth.uid()
        or created_by = auth.uid()
        or assigned_to = auth.uid()
        or public.crm_is_contributor(company_id, id, null, auth.uid())
      )
    )
  )
);

drop policy if exists crm_leads_company_insert on public.crm_leads;
create policy crm_leads_company_insert on public.crm_leads
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.capture', auth.uid())
      and created_by = auth.uid()
      and originator_id = auth.uid()
    )
  )
);

drop policy if exists crm_leads_company_update on public.crm_leads;
create policy crm_leads_company_update on public.crm_leads
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.capture', auth.uid())
      and (originator_id = auth.uid() or assigned_to = auth.uid())
    )
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.capture', auth.uid())
      and (originator_id = auth.uid() or assigned_to = auth.uid())
    )
  )
);

drop policy if exists crm_leads_company_delete on public.crm_leads;
create policy crm_leads_company_delete on public.crm_leads
for delete to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
);

-- crm_opportunities
drop policy if exists crm_opportunities_company_select on public.crm_opportunities;
create policy crm_opportunities_company_select on public.crm_opportunities
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or created_by = auth.uid()
    or assigned_to = auth.uid()
    or public.crm_is_contributor(company_id, null, id, auth.uid())
  )
);

drop policy if exists crm_opportunities_company_insert on public.crm_opportunities;
create policy crm_opportunities_company_insert on public.crm_opportunities
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.opportunities.manage', auth.uid())
      and created_by = auth.uid()
      and (originator_id = auth.uid() or lead_id is not null)
    )
  )
);

drop policy if exists crm_opportunities_company_update on public.crm_opportunities;
create policy crm_opportunities_company_update on public.crm_opportunities
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.opportunities.manage', auth.uid())
      and (originator_id = auth.uid() or assigned_to = auth.uid() or created_by = auth.uid())
    )
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.opportunities.manage', auth.uid())
      and (originator_id = auth.uid() or assigned_to = auth.uid() or created_by = auth.uid())
    )
  )
);

drop policy if exists crm_opportunities_company_delete on public.crm_opportunities;
create policy crm_opportunities_company_delete on public.crm_opportunities
for delete to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
);

-- crm_tasks
drop policy if exists crm_tasks_company_select on public.crm_tasks;
create policy crm_tasks_company_select on public.crm_tasks
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or assigned_to = auth.uid()
  )
);

drop policy if exists crm_tasks_company_insert on public.crm_tasks;
create policy crm_tasks_company_insert on public.crm_tasks
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      (public.auth_has_permission_code('crm.capture', auth.uid()) or public.auth_has_permission_code('crm.tasks.manage', auth.uid()))
      and created_by = auth.uid()
      and assigned_to = auth.uid()
    )
  )
);

drop policy if exists crm_tasks_company_update on public.crm_tasks;
create policy crm_tasks_company_update on public.crm_tasks
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      (public.auth_has_permission_code('crm.capture', auth.uid()) or public.auth_has_permission_code('crm.tasks.manage', auth.uid()))
      and (created_by = auth.uid() or assigned_to = auth.uid())
    )
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      (public.auth_has_permission_code('crm.capture', auth.uid()) or public.auth_has_permission_code('crm.tasks.manage', auth.uid()))
      and (created_by = auth.uid() or assigned_to = auth.uid())
    )
  )
);

drop policy if exists crm_tasks_company_delete on public.crm_tasks;
create policy crm_tasks_company_delete on public.crm_tasks
for delete to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
);

-- crm_activities
drop policy if exists crm_activities_company_select on public.crm_activities;
create policy crm_activities_company_select on public.crm_activities
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or employee_id = auth.uid()
  )
);

drop policy if exists crm_activities_company_insert on public.crm_activities;
create policy crm_activities_company_insert on public.crm_activities
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      (public.auth_has_permission_code('crm.capture', auth.uid()) or public.auth_has_permission_code('crm.activities.manage', auth.uid()))
      and created_by = auth.uid()
      and employee_id = auth.uid()
    )
  )
);

drop policy if exists crm_activities_company_update on public.crm_activities;
create policy crm_activities_company_update on public.crm_activities
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or employee_id = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or employee_id = auth.uid()
  )
);

drop policy if exists crm_activities_company_delete on public.crm_activities;
create policy crm_activities_company_delete on public.crm_activities
for delete to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
);

-- crm_assignment_history & crm_task_assignment_history
drop policy if exists crm_assignment_history_company_select on public.crm_assignment_history;
create policy crm_assignment_history_company_select on public.crm_assignment_history
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or changed_by = auth.uid()
    or previous_assignee = auth.uid()
    or new_assignee = auth.uid()
  )
);

drop policy if exists crm_assignment_history_company_insert on public.crm_assignment_history;
drop policy if exists crm_assignment_history_company_update on public.crm_assignment_history;
drop policy if exists crm_assignment_history_company_delete on public.crm_assignment_history;

drop policy if exists crm_task_assignment_history_select on public.crm_task_assignment_history;
create policy crm_task_assignment_history_select on public.crm_task_assignment_history
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or changed_by = auth.uid()
    or previous_assignee = auth.uid()
    or new_assignee = auth.uid()
  )
);

-- crm_pipeline_stages & crm_lead_sources
drop policy if exists crm_pipeline_stages_company_select on public.crm_pipeline_stages;
create policy crm_pipeline_stages_company_select on public.crm_pipeline_stages
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or public.auth_has_permission_code('crm.view', auth.uid())
    or public.auth_has_permission_code('crm.capture', auth.uid())
  )
);
drop policy if exists crm_pipeline_stages_company_insert on public.crm_pipeline_stages;
drop policy if exists crm_pipeline_stages_company_update on public.crm_pipeline_stages;
drop policy if exists crm_pipeline_stages_company_delete on public.crm_pipeline_stages;
create policy crm_pipeline_stages_company_insert on public.crm_pipeline_stages for insert to authenticated
with check (public.crm_marketing_company_access(company_id, auth.uid()) and public.auth_has_permission_code('crm.pipeline.manage', auth.uid()));
create policy crm_pipeline_stages_company_update on public.crm_pipeline_stages for update to authenticated
using (public.crm_marketing_company_access(company_id, auth.uid()) and public.auth_has_permission_code('crm.pipeline.manage', auth.uid()))
with check (public.crm_marketing_company_access(company_id, auth.uid()) and public.auth_has_permission_code('crm.pipeline.manage', auth.uid()));
create policy crm_pipeline_stages_company_delete on public.crm_pipeline_stages for delete to authenticated
using (public.crm_marketing_company_access(company_id, auth.uid()) and public.auth_has_permission_code('crm.pipeline.manage', auth.uid()));

drop policy if exists crm_lead_sources_company_select on public.crm_lead_sources;
create policy crm_lead_sources_company_select on public.crm_lead_sources
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or public.auth_has_permission_code('crm.view', auth.uid())
    or public.auth_has_permission_code('crm.capture', auth.uid())
  )
);
drop policy if exists crm_lead_sources_company_insert on public.crm_lead_sources;
drop policy if exists crm_lead_sources_company_update on public.crm_lead_sources;
drop policy if exists crm_lead_sources_company_delete on public.crm_lead_sources;
create policy crm_lead_sources_company_insert on public.crm_lead_sources for insert to authenticated
with check (public.crm_marketing_company_access(company_id, auth.uid()) and (public.auth_has_permission_code('crm.pipeline.manage', auth.uid()) or public.auth_has_permission_code('crm.settings.manage', auth.uid())));
create policy crm_lead_sources_company_update on public.crm_lead_sources for update to authenticated
using (public.crm_marketing_company_access(company_id, auth.uid()) and (public.auth_has_permission_code('crm.pipeline.manage', auth.uid()) or public.auth_has_permission_code('crm.settings.manage', auth.uid())))
with check (public.crm_marketing_company_access(company_id, auth.uid()) and (public.auth_has_permission_code('crm.pipeline.manage', auth.uid()) or public.auth_has_permission_code('crm.settings.manage', auth.uid())));
create policy crm_lead_sources_company_delete on public.crm_lead_sources for delete to authenticated
using (public.crm_marketing_company_access(company_id, auth.uid()) and (public.auth_has_permission_code('crm.pipeline.manage', auth.uid()) or public.auth_has_permission_code('crm.settings.manage', auth.uid())));

-- crm_accounts
drop policy if exists crm_accounts_select on public.crm_accounts;
create policy crm_accounts_select on public.crm_accounts
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or owner_id = auth.uid()
    or created_by = auth.uid()
  )
);

drop policy if exists crm_accounts_insert on public.crm_accounts;
create policy crm_accounts_insert on public.crm_accounts
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and created_by = auth.uid()
  and (
    (public.auth_has_permission_code('crm.capture', auth.uid()) and originator_id = auth.uid())
    or public.crm_is_company_manager(company_id, auth.uid())
    or public.auth_has_permission_code('crm.cross_company.manage', auth.uid())
  )
);

drop policy if exists crm_accounts_update on public.crm_accounts;
create policy crm_accounts_update on public.crm_accounts
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or owner_id = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or owner_id = auth.uid()
  )
);

-- crm_contacts
drop policy if exists crm_contacts_select on public.crm_contacts;
create policy crm_contacts_select on public.crm_contacts
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or created_by = auth.uid()
    or exists (
      select 1 from public.crm_accounts a
      where a.id = crm_contacts.account_id
        and a.company_id = crm_contacts.company_id
        and (a.originator_id = auth.uid() or a.owner_id = auth.uid() or a.created_by = auth.uid())
    )
  )
);

drop policy if exists crm_contacts_insert on public.crm_contacts;
create policy crm_contacts_insert on public.crm_contacts
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and created_by = auth.uid()
  and exists (
    select 1 from public.crm_accounts a
    where a.id = crm_contacts.account_id
      and a.company_id = crm_contacts.company_id
      and (
        a.originator_id = auth.uid()
        or a.owner_id = auth.uid()
        or public.crm_is_company_manager(company_id, auth.uid())
        or public.auth_has_permission_code('crm.cross_company.manage', auth.uid())
      )
  )
  and (
    (public.auth_has_permission_code('crm.capture', auth.uid()) and originator_id = auth.uid())
    or public.crm_is_company_manager(company_id, auth.uid())
    or public.auth_has_permission_code('crm.cross_company.manage', auth.uid())
  )
);

drop policy if exists crm_contacts_update on public.crm_contacts;
create policy crm_contacts_update on public.crm_contacts
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or originator_id = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or originator_id = auth.uid()
  )
);

-- crm_sites
drop policy if exists crm_sites_select on public.crm_sites;
create policy crm_sites_select on public.crm_sites
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or originator_id = auth.uid()
    or created_by = auth.uid()
    or exists (
      select 1 from public.crm_accounts a
      where a.id = crm_sites.account_id
        and a.company_id = crm_sites.company_id
        and (a.originator_id = auth.uid() or a.owner_id = auth.uid() or a.created_by = auth.uid())
    )
  )
);

drop policy if exists crm_sites_insert on public.crm_sites;
create policy crm_sites_insert on public.crm_sites
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and created_by = auth.uid()
  and exists (
    select 1 from public.crm_accounts a
    where a.id = crm_sites.account_id
      and a.company_id = crm_sites.company_id
      and (
        a.originator_id = auth.uid()
        or a.owner_id = auth.uid()
        or public.crm_is_company_manager(company_id, auth.uid())
      )
  )
  and (
    (public.auth_has_permission_code('crm.capture', auth.uid()) and originator_id = auth.uid())
    or public.crm_is_company_manager(company_id, auth.uid())
  )
);

drop policy if exists crm_sites_update on public.crm_sites;
create policy crm_sites_update on public.crm_sites
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or originator_id = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
    or originator_id = auth.uid()
  )
);

-- crm_visits
drop policy if exists crm_visits_select on public.crm_visits;
create policy crm_visits_select on public.crm_visits
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or employee_id = auth.uid()
    or created_by = auth.uid()
  )
);

drop policy if exists crm_visits_update on public.crm_visits;
create policy crm_visits_update on public.crm_visits
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or created_by = auth.uid()
  )
);

-- crm_contributors
drop policy if exists crm_contributors_select on public.crm_contributors;
create policy crm_contributors_select on public.crm_contributors
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or employee_id = auth.uid()
    or recorded_by = auth.uid()
  )
);

drop policy if exists crm_contributors_insert on public.crm_contributors;
create policy crm_contributors_insert on public.crm_contributors
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and recorded_by = auth.uid()
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or (
      public.auth_has_permission_code('crm.capture', auth.uid())
      and employee_id = auth.uid()
      and contribution_type <> 'originator'
    )
  )
);

-- crm_attribution_audit
drop policy if exists crm_attribution_audit_select on public.crm_attribution_audit;
create policy crm_attribution_audit_select on public.crm_attribution_audit
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
);

-- crm_business_links
drop policy if exists crm_business_links_select on public.crm_business_links;
create policy crm_business_links_select on public.crm_business_links
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or public.auth_has_permission_code('crm.transactions.verify', auth.uid())
    or exists (
      select 1 from public.crm_opportunities o
      where o.id = crm_business_links.opportunity_id
        and o.company_id = crm_business_links.company_id
        and (o.originator_id = auth.uid() or o.assigned_to = auth.uid() or o.created_by = auth.uid())
    )
  )
);

-- crm_customer_care
drop policy if exists crm_customer_care_select on public.crm_customer_care;
create policy crm_customer_care_select on public.crm_customer_care
for select to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or owner_id = auth.uid()
    or created_by = auth.uid()
  )
);

drop policy if exists crm_customer_care_insert on public.crm_customer_care;
create policy crm_customer_care_insert on public.crm_customer_care
for insert to authenticated
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and public.crm_is_company_manager(company_id, auth.uid())
  and created_by = auth.uid()
);

drop policy if exists crm_customer_care_update on public.crm_customer_care;
create policy crm_customer_care_update on public.crm_customer_care
for update to authenticated
using (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or owner_id = auth.uid()
  )
)
with check (
  public.crm_marketing_company_access(company_id, auth.uid())
  and (
    public.crm_is_company_manager(company_id, auth.uid())
    or owner_id = auth.uid()
  )
);

-- crm_cross_company_referrals
drop policy if exists crm_cross_company_referrals_select on public.crm_cross_company_referrals;
create policy crm_cross_company_referrals_select on public.crm_cross_company_referrals
for select to authenticated
using (
  (public.crm_marketing_company_access(source_company_id, auth.uid()) and originator_id = auth.uid())
  or (public.crm_marketing_company_access(source_company_id, auth.uid()) and public.crm_is_company_manager(source_company_id, auth.uid()))
  or (public.crm_marketing_company_access(target_company_id, auth.uid()) and public.auth_has_permission_code('crm.cross_company.manage', auth.uid()))
);

-- ------------------------------------------------------------------------------
-- 5. Triggers & Workflow RPC Upgrades
-- ------------------------------------------------------------------------------

-- Audit attribution updates on crm_opportunities as well as crm_leads
create or replace function public.crm_audit_opportunity_attribution()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if new.originator_id is distinct from old.originator_id then
    insert into public.crm_attribution_audit (
      company_id, opportunity_id, previous_originator_id, new_originator_id,
      changed_by, reason, evidence_ref, approval_status
    ) values (
      new.company_id, new.id, old.originator_id, new.originator_id, auth.uid(),
      coalesce(nullif(current_setting('app.crm_attribution_reason', true), ''), 'Attribution corrected'),
      coalesce(nullif(current_setting('app.crm_attribution_evidence', true), ''), 'Authorized review'),
      'approved'
    );
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_audit_opportunity_attribution() from public, anon, authenticated;

drop trigger if exists crm_opportunities_audit_attribution on public.crm_opportunities;
create trigger crm_opportunities_audit_attribution
after update of originator_id on public.crm_opportunities
for each row execute function public.crm_audit_opportunity_attribution();

-- Duplicate detection with phone, email, organization, account, site and contact matching
create or replace function public.crm_detect_duplicate_lead()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare v_match record;
begin
  for v_match in
    select l.id,
      case
        when nullif(regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g'), '') is not null
          and regexp_replace(coalesce(l.phone, ''), '[^0-9]', '', 'g') = regexp_replace(new.phone, '[^0-9]', '', 'g') then 'phone'
        when nullif(lower(trim(coalesce(new.email, ''))), '') is not null
          and lower(trim(coalesce(l.email, ''))) = lower(trim(new.email)) then 'email'
        when nullif(trim(coalesce(new.organization_name, '')), '') is not null
          and lower(trim(coalesce(l.organization_name, ''))) = lower(trim(new.organization_name)) then 'organization'
        when new.account_id is not null and l.account_id = new.account_id then 'account'
        when new.site_id is not null and l.site_id = new.site_id then 'site'
        when new.contact_id is not null and l.contact_id = new.contact_id then 'contact'
        when nullif(trim(coalesce(new.full_name, '')), '') is not null
          and lower(trim(l.full_name)) = lower(trim(new.full_name))
          and lower(trim(coalesce(l.organization_name, ''))) = lower(trim(coalesce(new.organization_name, ''))) then 'contact'
      end as match_type
    from public.crm_leads l
    where l.company_id = new.company_id
      and l.id <> new.id
      and l.status <> 'duplicate'
      and (
        (nullif(regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g'), '') is not null
          and regexp_replace(coalesce(l.phone, ''), '[^0-9]', '', 'g') = regexp_replace(new.phone, '[^0-9]', '', 'g'))
        or (nullif(lower(trim(coalesce(new.email, ''))), '') is not null
          and lower(trim(coalesce(l.email, ''))) = lower(trim(new.email)))
        or (nullif(trim(coalesce(new.organization_name, '')), '') is not null
          and lower(trim(coalesce(l.organization_name, ''))) = lower(trim(new.organization_name)))
        or (new.account_id is not null and l.account_id = new.account_id)
        or (new.site_id is not null and l.site_id = new.site_id)
        or (new.contact_id is not null and l.contact_id = new.contact_id)
        or (
          nullif(trim(coalesce(new.full_name, '')), '') is not null
          and lower(trim(l.full_name)) = lower(trim(new.full_name))
          and lower(trim(coalesce(l.organization_name, ''))) = lower(trim(coalesce(new.organization_name, '')))
        )
      )
    order by l.created_at asc
    limit 10
  loop
    insert into public.crm_duplicate_reviews (
      company_id, lead_id, candidate_lead_id, match_type, match_score, matched_on, created_by
    ) values (
      new.company_id,
      new.id,
      v_match.id,
      v_match.match_type,
      case when v_match.match_type in ('phone', 'email') then 100 when v_match.match_type in ('contact', 'organization') then 90 else 85 end,
      jsonb_build_object(
        'match_type', v_match.match_type,
        'phone', new.phone,
        'email', new.email,
        'organization_name', new.organization_name,
        'full_name', new.full_name
      ),
      new.created_by
    )
    on conflict do nothing;
  end loop;
  return new;
end;
$function$;
revoke all on function public.crm_detect_duplicate_lead() from public, anon, authenticated;

-- Quick Add Lead: creates first crm_activities history entry and removes crm.view bypass
create or replace function public.crm_capture_marketing_lead(
  p_company_id uuid,
  p_full_name text,
  p_organization_name text default null,
  p_phone text default null,
  p_email text default null,
  p_alternate_phone text default null,
  p_job_title text default null,
  p_customer_segment text default 'other',
  p_interest_description text default null,
  p_source_channel text default 'other',
  p_account_name text default null,
  p_site_name text default null,
  p_area text default null,
  p_city text default null,
  p_site_address text default null,
  p_preferred_contact_method text default null,
  p_marketing_opt_in boolean default false,
  p_existing_account_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_account uuid;
  v_contact uuid;
  v_site uuid;
  v_lead uuid;
  v_account_name text;
  v_activity_type text;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.crm_marketing_company_access(p_company_id, v_user)
     or not public.auth_has_permission_code('crm.capture', v_user) then
    raise exception 'You are not authorised to capture marketing leads for this company' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_full_name, '')), '') is null then
    raise exception 'Contact name is required';
  end if;

  v_account_name := coalesce(nullif(trim(p_account_name), ''), nullif(trim(p_organization_name), ''), trim(p_full_name));

  if p_existing_account_id is not null then
    select a.id into v_account
    from public.crm_accounts a
    where a.id = p_existing_account_id
      and a.company_id = p_company_id
      and a.merged_into_account_id is null;
    if v_account is null then
      raise exception 'Selected customer account is not available to your user';
    end if;
  else
    select a.id into v_account
    from public.crm_accounts a
    where a.company_id = p_company_id
      and lower(trim(a.name)) = lower(trim(v_account_name))
      and a.merged_into_account_id is null
      and (a.originator_id = v_user or a.owner_id = v_user or public.crm_is_company_manager(p_company_id, v_user))
    order by a.created_at asc
    limit 1;
  end if;

  if v_account is null then
    insert into public.crm_accounts (
      company_id, name, account_type, customer_segment, relationship_status,
      area, city, address, originator_id, owner_id, created_by
    ) values (
      p_company_id,
      v_account_name,
      case when nullif(trim(coalesce(p_organization_name, '')), '') is not null then 'organization' else 'individual' end,
      coalesce(nullif(trim(p_customer_segment), ''), 'other'),
      'prospect',
      nullif(trim(p_area), ''),
      nullif(trim(p_city), ''),
      nullif(trim(p_site_address), ''),
      v_user, v_user, v_user
    )
    returning id into v_account;
  else
    update public.crm_accounts
    set area = coalesce(area, nullif(trim(p_area), '')),
        city = coalesce(city, nullif(trim(p_city), '')),
        address = coalesce(address, nullif(trim(p_site_address), '')),
        last_contact_at = now(),
        updated_at = now()
    where id = v_account and company_id = p_company_id;
  end if;

  select c.id into v_contact
  from public.crm_contacts c
  where c.company_id = p_company_id
    and c.account_id = v_account
    and (
      (nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '') is not null
        and regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = regexp_replace(p_phone, '[^0-9]', '', 'g'))
      or (nullif(lower(trim(coalesce(p_email, ''))), '') is not null
        and lower(trim(coalesce(c.email, ''))) = lower(trim(p_email)))
    )
  order by c.created_at asc
  limit 1;

  if v_contact is null then
    insert into public.crm_contacts (
      company_id, account_id, full_name, job_title, phone, alternate_phone, email,
      preferred_contact_method, marketing_opt_in, consent_recorded_at, originator_id, created_by
    ) values (
      p_company_id, v_account, trim(p_full_name), nullif(trim(p_job_title), ''),
      nullif(trim(p_phone), ''), nullif(trim(p_alternate_phone), ''),
      nullif(lower(trim(p_email)), ''), p_preferred_contact_method,
      coalesce(p_marketing_opt_in, false),
      case when coalesce(p_marketing_opt_in, false) then now() else null end,
      v_user, v_user
    )
    returning id into v_contact;
  else
    update public.crm_contacts
    set full_name = case when nullif(trim(full_name), '') is null then trim(p_full_name) else full_name end,
        job_title = coalesce(job_title, nullif(trim(p_job_title), '')),
        alternate_phone = coalesce(alternate_phone, nullif(trim(p_alternate_phone), '')),
        preferred_contact_method = coalesce(preferred_contact_method, p_preferred_contact_method),
        marketing_opt_in = case when do_not_contact then false else (marketing_opt_in or coalesce(p_marketing_opt_in, false)) end,
        consent_recorded_at = case when not do_not_contact and (marketing_opt_in or coalesce(p_marketing_opt_in, false)) then coalesce(consent_recorded_at, now()) else consent_recorded_at end,
        updated_at = now()
    where id = v_contact and company_id = p_company_id;
  end if;

  if nullif(trim(coalesce(p_site_name, '')), '') is not null then
    select s.id into v_site
    from public.crm_sites s
    where s.company_id = p_company_id
      and s.account_id = v_account
      and lower(trim(s.name)) = lower(trim(p_site_name))
      and lower(coalesce(s.area, '')) = lower(coalesce(p_area, ''))
    order by s.created_at asc
    limit 1;

    if v_site is null then
      insert into public.crm_sites (
        company_id, account_id, name, area, city, address, primary_contact_id, originator_id, created_by
      ) values (
        p_company_id, v_account, trim(p_site_name), nullif(trim(p_area), ''), nullif(trim(p_city), ''),
        nullif(trim(p_site_address), ''), v_contact, v_user, v_user
      )
      returning id into v_site;
    else
      update public.crm_sites
      set primary_contact_id = coalesce(primary_contact_id, v_contact),
          address = coalesce(address, nullif(trim(p_site_address), '')),
          city = coalesce(city, nullif(trim(p_city), '')),
          updated_at = now()
      where id = v_site and company_id = p_company_id;
    end if;
  end if;

  insert into public.crm_leads (
    company_id, full_name, organization_name, email, phone, alternate_phone, job_title, status,
    interest_description, currency, account_id, contact_id, site_id, source_channel, originator_id, created_by
  ) values (
    p_company_id, trim(p_full_name), nullif(trim(p_organization_name), ''), nullif(lower(trim(p_email)), ''),
    nullif(trim(p_phone), ''), nullif(trim(p_alternate_phone), ''), nullif(trim(p_job_title), ''), 'new',
    nullif(trim(p_interest_description), ''), 'NGN', v_account, v_contact, v_site,
    coalesce(nullif(trim(p_source_channel), ''), 'other'), v_user, v_user
  )
  returning id into v_lead;

  v_activity_type := case lower(coalesce(p_source_channel, ''))
    when 'cold_visit' then 'site_visit'
    when 'repeat_visit' then 'site_visit'
    when 'walk_in' then 'meeting'
    when 'phone' then 'call'
    when 'whatsapp' then 'whatsapp'
    when 'online' then 'email'
    else 'note'
  end;

  insert into public.crm_activities (
    company_id, lead_id, account_id, site_id, employee_id,
    activity_type, subject, details, occurred_at, created_by, outcome
  ) values (
    p_company_id, v_lead, v_account, v_site, v_user,
    v_activity_type,
    'Initial lead capture (' || replace(coalesce(nullif(trim(p_source_channel), ''), 'other'), '_', ' ') || ')',
    nullif(trim(p_interest_description), ''),
    now(),
    v_user,
    'Prospect captured'
  );

  return v_lead;
end;
$function$;
revoke all on function public.crm_capture_marketing_lead(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,uuid) from public, anon;
grant execute on function public.crm_capture_marketing_lead(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,uuid) to authenticated;

-- Upgrade field visit RPC with optional purpose, products discussed, opportunity flag, GPS & evidence photo
drop function if exists public.crm_record_field_visit(uuid,timestamptz,text,uuid,text,uuid,text,text,text,text,uuid,text,text,text,text,uuid,uuid,text,text,text,boolean,timestamptz);

create or replace function public.crm_record_field_visit(
  p_company_id uuid,
  p_visit_at timestamptz,
  p_channel text default 'cold_visit',
  p_account_id uuid default null,
  p_account_name text default null,
  p_site_id uuid default null,
  p_site_name text default null,
  p_area text default null,
  p_city text default null,
  p_site_address text default null,
  p_contact_id uuid default null,
  p_contact_name text default null,
  p_contact_title text default null,
  p_phone text default null,
  p_email text default null,
  p_lead_id uuid default null,
  p_opportunity_id uuid default null,
  p_outcome text default null,
  p_notes text default null,
  p_promised_item text default null,
  p_follow_up_required boolean default false,
  p_follow_up_due_at timestamptz default null,
  p_purpose text default null,
  p_products_discussed text default null,
  p_opportunity_identified boolean default false,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_evidence_url text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_account uuid := p_account_id;
  v_site uuid := p_site_id;
  v_contact uuid := p_contact_id;
  v_related_account uuid;
  v_visit uuid;
  v_site_label text;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.crm_marketing_company_access(p_company_id, v_user)
     or not public.auth_has_permission_code('crm.capture', v_user) then
    raise exception 'You are not authorised to record visits for this company' using errcode = '42501';
  end if;
  if p_visit_at is null then
    raise exception 'Visit date and time are required';
  end if;

  if v_contact is not null then
    select c.account_id into v_related_account
    from public.crm_contacts c
    where c.id = v_contact and c.company_id = p_company_id;
    if v_related_account is null then
      raise exception 'Selected contact is not available to your user';
    end if;
    if v_account is not null and v_account <> v_related_account then
      raise exception 'Selected contact belongs to a different account';
    end if;
    v_account := coalesce(v_account, v_related_account);
  end if;

  if v_site is not null then
    select s.account_id, s.name into v_related_account, v_site_label
    from public.crm_sites s
    where s.id = v_site and s.company_id = p_company_id;
    if v_related_account is null then
      raise exception 'Selected site is not available to your user';
    end if;
    if v_account is not null and v_account <> v_related_account then
      raise exception 'Selected site belongs to a different account';
    end if;
    v_account := coalesce(v_account, v_related_account);
  end if;

  if v_account is not null and not exists (
    select 1 from public.crm_accounts a where a.id = v_account and a.company_id = p_company_id
  ) then
    raise exception 'Selected customer account is not available to your user';
  end if;

  if p_lead_id is not null and not exists (
    select 1 from public.crm_leads l where l.id = p_lead_id and l.company_id = p_company_id
  ) then
    raise exception 'Selected lead is not available to your user';
  end if;

  if p_opportunity_id is not null and not exists (
    select 1 from public.crm_opportunities o where o.id = p_opportunity_id and o.company_id = p_company_id
  ) then
    raise exception 'Selected opportunity is not available to your user';
  end if;

  if coalesce(p_follow_up_required, false) and p_follow_up_due_at is null then
    raise exception 'A due date is required when a field visit needs follow-up';
  end if;

  if v_account is null then
    select a.id into v_account
    from public.crm_accounts a
    where a.company_id = p_company_id
      and lower(trim(a.name)) = lower(trim(coalesce(nullif(p_account_name, ''), nullif(p_contact_name, ''), 'Field Visit Prospect')))
      and a.merged_into_account_id is null
      and (a.originator_id = v_user or a.owner_id = v_user or public.crm_is_company_manager(p_company_id, v_user))
    order by a.created_at asc
    limit 1;

    if v_account is null then
      insert into public.crm_accounts (
        company_id, name, account_type, relationship_status,
        area, city, address, originator_id, owner_id, created_by
      ) values (
        p_company_id,
        coalesce(nullif(trim(p_account_name), ''), nullif(trim(p_contact_name), ''), 'Field Visit Prospect'),
        case when nullif(trim(p_account_name), '') is not null then 'organization' else 'individual' end,
        'prospect',
        nullif(trim(p_area), ''),
        nullif(trim(p_city), ''),
        nullif(trim(p_site_address), ''),
        v_user, v_user, v_user
      )
      returning id into v_account;
    end if;
  end if;

  if v_contact is null and nullif(trim(coalesce(p_contact_name, '')), '') is not null then
    select c.id into v_contact
    from public.crm_contacts c
    where c.company_id = p_company_id
      and c.account_id = v_account
      and (
        (nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '') is not null
          and regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = regexp_replace(p_phone, '[^0-9]', '', 'g'))
        or (nullif(lower(trim(coalesce(p_email, ''))), '') is not null
          and lower(trim(coalesce(c.email, ''))) = lower(trim(p_email)))
        or (lower(trim(c.full_name)) = lower(trim(p_contact_name))
          and coalesce(c.job_title, '') = coalesce(p_contact_title, ''))
      )
    order by c.created_at asc
    limit 1;

    if v_contact is null then
      insert into public.crm_contacts (
        company_id, account_id, full_name, job_title, phone, email, originator_id, created_by
      ) values (
        p_company_id, v_account, trim(p_contact_name), nullif(trim(p_contact_title), ''),
        nullif(trim(p_phone), ''), nullif(lower(trim(p_email)), ''), v_user, v_user
      )
      returning id into v_contact;
    end if;
  end if;

  update public.crm_accounts
  set last_contact_at = greatest(coalesce(last_contact_at, p_visit_at), p_visit_at),
      updated_at = now()
  where id = v_account and company_id = p_company_id;

  if v_site is null and nullif(trim(coalesce(p_site_name, '')), '') is not null then
    select s.id, s.name into v_site, v_site_label
    from public.crm_sites s
    where s.company_id = p_company_id
      and s.account_id = v_account
      and lower(trim(s.name)) = lower(trim(p_site_name))
      and lower(coalesce(s.area, '')) = lower(coalesce(p_area, ''))
    order by s.created_at asc
    limit 1;

    if v_site is null then
      insert into public.crm_sites (
        company_id, account_id, name, area, city, address,
        primary_contact_id, latitude, longitude, originator_id, created_by
      ) values (
        p_company_id, v_account, trim(p_site_name), nullif(trim(p_area), ''), nullif(trim(p_city), ''),
        nullif(trim(p_site_address), ''), v_contact, p_latitude, p_longitude, v_user, v_user
      )
      returning id, name into v_site, v_site_label;
    end if;
  end if;

  insert into public.crm_visits (
    company_id, account_id, site_id, contact_id, lead_id, opportunity_id, employee_id,
    visit_at, channel, outcome, notes, promised_item, follow_up_required, follow_up_due_at,
    purpose, products_discussed, opportunity_identified, latitude, longitude, evidence_url,
    person_met_name, person_met_role, created_by
  ) values (
    p_company_id, v_account, v_site, v_contact, p_lead_id, p_opportunity_id, v_user,
    p_visit_at, coalesce(nullif(trim(p_channel), ''), 'cold_visit'),
    nullif(trim(p_outcome), ''), nullif(trim(p_notes), ''), nullif(trim(p_promised_item), ''),
    coalesce(p_follow_up_required, false), p_follow_up_due_at,
    nullif(trim(p_purpose), ''), nullif(trim(p_products_discussed), ''), coalesce(p_opportunity_identified, false),
    p_latitude, p_longitude, nullif(trim(p_evidence_url), ''),
    nullif(trim(p_contact_name), ''), nullif(trim(p_contact_title), ''), v_user
  )
  returning id into v_visit;

  insert into public.crm_activities (
    company_id, lead_id, opportunity_id, account_id, site_id, employee_id,
    activity_type, subject, details, occurred_at, created_by, outcome
  ) values (
    p_company_id, p_lead_id, p_opportunity_id, v_account, v_site, v_user,
    case when coalesce(p_channel, '') in ('phone') then 'call'
         when coalesce(p_channel, '') in ('whatsapp') then 'whatsapp'
         when coalesce(p_channel, '') in ('online') then 'email'
         else 'site_visit' end,
    coalesce(nullif(trim(p_purpose), ''), nullif(trim(v_site_label), ''), nullif(trim(p_site_name), ''), 'Field visit'),
    nullif(trim(concat_ws(E'\n', nullif(trim(p_products_discussed), ''), nullif(trim(p_notes), ''))), ''),
    p_visit_at,
    v_user,
    nullif(trim(p_outcome), '')
  );

  if coalesce(p_follow_up_required, false) and p_follow_up_due_at is not null then
    insert into public.crm_tasks (
      company_id, lead_id, opportunity_id, account_id, contact_id, title, description,
      due_at, priority, status, assigned_to, created_by, task_type
    ) values (
      p_company_id, p_lead_id, p_opportunity_id, v_account, v_contact,
      'Follow up after field visit',
      coalesce(nullif(trim(p_promised_item), ''), nullif(trim(p_outcome), ''), 'Complete the promised next action'),
      p_follow_up_due_at, 'normal', 'open', v_user, v_user, 'repeat_site_visit'
    );
  end if;

  return v_visit;
end;
$function$;
revoke all on function public.crm_record_field_visit(uuid,timestamptz,text,uuid,text,uuid,text,text,text,text,uuid,text,text,text,text,uuid,uuid,text,text,text,boolean,timestamptz,text,text,boolean,numeric,numeric,text) from public, anon;
grant execute on function public.crm_record_field_visit(uuid,timestamptz,text,uuid,text,uuid,text,text,text,text,uuid,text,text,text,text,uuid,uuid,text,text,text,boolean,timestamptz,text,text,boolean,numeric,numeric,text) to authenticated;

-- Upgrade follow-up creation RPC to store standardized follow-up categories
drop function if exists public.crm_create_marketing_followup(uuid,text,timestamptz,text,uuid,uuid,uuid,uuid,text);

create or replace function public.crm_create_marketing_followup(
  p_company_id uuid,
  p_title text,
  p_due_at timestamptz,
  p_priority text default 'normal',
  p_account_id uuid default null,
  p_contact_id uuid default null,
  p_lead_id uuid default null,
  p_opportunity_id uuid default null,
  p_description text default null,
  p_task_type text default 'follow_up'
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_task uuid;
  v_task_type text := coalesce(nullif(trim(p_task_type), ''), 'follow_up');
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.crm_marketing_company_access(p_company_id, v_user)
    or not public.auth_has_permission_code('crm.capture', v_user) then
    raise exception 'You are not authorised to create follow-ups for this company' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_title, '')), '') is null or p_due_at is null then
    raise exception 'A follow-up title and due date are required';
  end if;
  if p_lead_id is not null and p_opportunity_id is not null then
    raise exception 'Link a follow-up to a lead or an opportunity, not both';
  end if;
  if p_account_id is not null and not exists (
    select 1 from public.crm_accounts a where a.id = p_account_id and a.company_id = p_company_id
  ) then
    raise exception 'Selected customer account is not available to your user';
  end if;
  if p_contact_id is not null and not exists (
    select 1 from public.crm_contacts c
    where c.id = p_contact_id and c.company_id = p_company_id
      and (p_account_id is null or c.account_id = p_account_id)
  ) then
    raise exception 'Selected contact is not available to your user';
  end if;
  if p_lead_id is not null and not exists (
    select 1 from public.crm_leads l where l.id = p_lead_id and l.company_id = p_company_id
  ) then
    raise exception 'Selected lead is not available to your user';
  end if;
  if p_opportunity_id is not null and not exists (
    select 1 from public.crm_opportunities o where o.id = p_opportunity_id and o.company_id = p_company_id
  ) then
    raise exception 'Selected opportunity is not available to your user';
  end if;

  insert into public.crm_tasks (
    company_id, title, description, due_at, priority, status, assigned_to, created_by,
    account_id, contact_id, lead_id, opportunity_id, task_type
  ) values (
    p_company_id, trim(p_title), nullif(trim(p_description), ''), p_due_at,
    coalesce(nullif(trim(p_priority), ''), 'normal'), 'open', v_user, v_user,
    p_account_id, p_contact_id, p_lead_id, p_opportunity_id, v_task_type
  )
  returning id into v_task;
  return v_task;
end;
$function$;
revoke all on function public.crm_create_marketing_followup(uuid,text,timestamptz,text,uuid,uuid,uuid,uuid,text,text) from public, anon;
grant execute on function public.crm_create_marketing_followup(uuid,text,timestamptz,text,uuid,uuid,uuid,uuid,text,text) to authenticated;

-- Upgrade duplicate resolution: support confirmed_duplicate, preserve attribution & avoid contributor conflicts
create or replace function public.crm_resolve_duplicate(p_review_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_review public.crm_duplicate_reviews%rowtype;
  v_primary uuid;
  v_duplicate uuid;
  v_primary_account uuid;
  v_duplicate_account uuid;
  v_primary_orig uuid;
  v_duplicate_orig uuid;
begin
  if v_user is null or not public.auth_has_permission_code('crm.duplicates.review', v_user) then
    raise exception 'CRM duplicate-review permission is required' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'A review reason is required';
  end if;

  select * into v_review from public.crm_duplicate_reviews where id = p_review_id for update;
  if not found or not public.crm_marketing_company_access(v_review.company_id, v_user) then
    raise exception 'Duplicate review not found or not authorised';
  end if;

  if p_decision in ('not_duplicate', 'dismiss', 'dismissed', 'confirmed_duplicate') then
    update public.crm_duplicate_reviews
    set status = case
          when p_decision = 'not_duplicate' then 'not_duplicate'
          when p_decision = 'confirmed_duplicate' then 'confirmed_duplicate'
          else 'dismissed'
        end,
        review_reason = trim(p_reason),
        reviewed_by = v_user,
        reviewed_at = now()
    where id = p_review_id;
    return;
  end if;

  if p_decision <> 'merge' then
    raise exception 'Decision must be merge, confirmed_duplicate, not_duplicate or dismiss';
  end if;

  v_primary := v_review.candidate_lead_id;
  v_duplicate := v_review.lead_id;

  select account_id, originator_id into v_primary_account, v_primary_orig
  from public.crm_leads where id = v_primary and company_id = v_review.company_id;
  select account_id, originator_id into v_duplicate_account, v_duplicate_orig
  from public.crm_leads where id = v_duplicate and company_id = v_review.company_id;

  if v_primary is null or v_duplicate is null then
    raise exception 'One of the leads no longer exists';
  end if;

  if exists (
    select 1
    from public.crm_opportunities a
    join public.crm_opportunities b on a.company_id = b.company_id and a.id <> b.id
    where a.company_id = v_review.company_id
      and a.lead_id = v_primary
      and b.lead_id = v_duplicate
  ) then
    raise exception 'Both leads already have opportunities. Resolve their deals separately before merging.';
  end if;

  if v_primary_account is null and v_duplicate_account is not null then
    v_primary_account := v_duplicate_account;
    update public.crm_leads set account_id = v_primary_account where id = v_primary and company_id = v_review.company_id;
    v_duplicate_account := null;
  elsif v_primary_account is not null and v_duplicate_account is not null and v_primary_account <> v_duplicate_account then
    update public.crm_contacts set account_id = v_primary_account, updated_at = now()
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_sites set account_id = v_primary_account, updated_at = now()
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_accounts set merged_into_account_id = v_primary_account, relationship_status = 'inactive', updated_at = now()
      where id = v_duplicate_account and company_id = v_review.company_id;
    update public.crm_leads set account_id = v_primary_account, updated_at = now()
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_opportunities set account_id = v_primary_account
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_tasks set account_id = v_primary_account
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_activities set account_id = v_primary_account
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_visits set account_id = v_primary_account
      where company_id = v_review.company_id and account_id = v_duplicate_account;
    update public.crm_customer_care set account_id = v_primary_account
      where company_id = v_review.company_id and account_id = v_duplicate_account;
  end if;

  update public.crm_leads primary_lead
  set account_id = coalesce(primary_lead.account_id, v_primary_account),
      contact_id = coalesce(primary_lead.contact_id, duplicate_lead.contact_id),
      site_id = coalesce(primary_lead.site_id, duplicate_lead.site_id),
      updated_at = now()
  from public.crm_leads duplicate_lead
  where primary_lead.id = v_primary and primary_lead.company_id = v_review.company_id
    and duplicate_lead.id = v_duplicate and duplicate_lead.company_id = v_review.company_id;

  update public.crm_opportunities
  set lead_id = v_primary, account_id = coalesce(account_id, v_primary_account)
  where company_id = v_review.company_id and lead_id = v_duplicate;

  update public.crm_tasks
  set lead_id = v_primary, account_id = coalesce(account_id, v_primary_account)
  where company_id = v_review.company_id and lead_id = v_duplicate;

  update public.crm_activities
  set lead_id = v_primary, account_id = coalesce(account_id, v_primary_account)
  where company_id = v_review.company_id and lead_id = v_duplicate;

  update public.crm_visits
  set lead_id = v_primary, account_id = coalesce(account_id, v_primary_account)
  where company_id = v_review.company_id and lead_id = v_duplicate;

  -- Preserve non-conflicting contributor credits onto the primary lead
  delete from public.crm_contributors dup_c
  where dup_c.company_id = v_review.company_id
    and dup_c.lead_id = v_duplicate
    and exists (
      select 1 from public.crm_contributors pri_c
      where pri_c.company_id = dup_c.company_id
        and pri_c.lead_id = v_primary
        and pri_c.employee_id = dup_c.employee_id
        and pri_c.contribution_type = dup_c.contribution_type
    );

  update public.crm_contributors
  set lead_id = v_primary,
      notes = coalesce(notes || ' · ', '') || 'Merged from duplicate lead ' || v_duplicate::text
  where company_id = v_review.company_id and lead_id = v_duplicate;

  -- Record merge activity log preserving both employees' history
  insert into public.crm_activities (
    company_id, lead_id, account_id, employee_id, activity_type, subject, details, occurred_at, created_by, outcome
  ) values (
    v_review.company_id, v_primary, v_primary_account, v_user, 'note',
    'Duplicate lead merged',
    'Merged duplicate lead ' || v_duplicate::text || ' into primary lead ' || v_primary::text
      || '. Primary originator: ' || coalesce(v_primary_orig::text, 'none')
      || '; duplicate submitter: ' || coalesce(v_duplicate_orig::text, 'none')
      || '. Reason: ' || trim(p_reason),
    now(), v_user, 'Merged with attribution history preserved'
  );

  update public.crm_leads
  set status = 'duplicate', duplicate_of = v_primary, updated_at = now()
  where id = v_duplicate and company_id = v_review.company_id;

  update public.crm_duplicate_reviews
  set status = 'merged', review_reason = trim(p_reason), reviewed_by = v_user, reviewed_at = now()
  where id = p_review_id;
end;
$function$;
revoke all on function public.crm_resolve_duplicate(uuid,text,text) from public, anon;
grant execute on function public.crm_resolve_duplicate(uuid,text,text) to authenticated;

-- Tighten Rehab business link verification (must be external rehab_global sale with positive amount)
create or replace function public.crm_verify_business_link(
  p_business_link_id uuid,
  p_decision text,
  p_reason text default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_link public.crm_business_links%rowtype;
  v_project_company uuid;
  v_quote record;
  v_sale record;
begin
  if v_user is null or not public.auth_has_permission_code('crm.transactions.verify', v_user) then
    raise exception 'CRM transaction-verification permission is required' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'cancelled') then
    raise exception 'Invalid verification decision';
  end if;
  if p_decision <> 'verified' and nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'A reason is required';
  end if;

  select * into v_link from public.crm_business_links where id = p_business_link_id for update;
  if not found or not public.crm_marketing_company_access(v_link.company_id, v_user) then
    raise exception 'Business handoff not found';
  end if;

  if p_decision = 'verified' then
    if v_link.handoff_type in ('davejoe_project', 'internal_supply') then
      select company_id into v_project_company from public.projects where id = v_link.project_id;
      if v_project_company is distinct from v_link.company_id then
        raise exception 'The linked project does not belong to this company';
      end if;
    elsif v_link.handoff_type = 'davejoe_quotation' then
      select p.company_id, q.status, q.document_type into v_quote
      from public.client_quotations_contracts q
      join public.projects p on p.id = q.project_id
      where q.id = v_link.quotation_contract_id;
      if not found or v_quote.company_id is distinct from v_link.company_id
         or lower(coalesce(v_quote.status, '')) not in ('accepted', 'signed', 'approved') then
        raise exception 'Only an accepted quotation/contract linked to a company project can be verified';
      end if;
    elsif v_link.handoff_type = 'rehab_inventory_sale' then
      select business_unit, payment_status, total_price into v_sale
      from public.inventory_sales
      where id = v_link.inventory_sale_id;
      if not found
         or lower(coalesce(v_sale.business_unit, '')) <> 'rehab_global'
         or coalesce(v_sale.total_price, 0) <= 0 then
        raise exception 'The linked sales record is not an external Rehab Global commercial sale with a valid total';
      end if;
    end if;
  end if;

  update public.crm_business_links
  set verification_status = p_decision,
      verified_by = v_user,
      verified_at = case when p_decision = 'verified' then now() else null end,
      verification_note = nullif(trim(p_reason), '')
  where id = p_business_link_id;
end;
$function$;
revoke all on function public.crm_verify_business_link(uuid,text,text) from public, anon;
grant execute on function public.crm_verify_business_link(uuid,text,text) to authenticated;

-- Atomic lead conversion: require leads+opportunities permissions without crm.view company-wide bypass, block duplicate leads
create or replace function public.crm_convert_lead_to_opportunity(p_company_id uuid, p_lead_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_lead public.crm_leads%rowtype;
  v_opportunity uuid;
  v_stage uuid;
  v_probability numeric(5,2);
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.crm_marketing_company_access(p_company_id, v_user) then
    raise exception 'Company access denied' using errcode = '42501';
  end if;
  if not public.auth_has_permission_code('crm.leads.manage', v_user)
     or not public.auth_has_permission_code('crm.opportunities.manage', v_user) then
    raise exception 'CRM lead and opportunity permissions are required' using errcode = '42501';
  end if;

  select * into v_lead
  from public.crm_leads
  where id = p_lead_id and company_id = p_company_id
  for update;

  if not found then
    raise exception 'Lead not found in the selected company or not accessible' using errcode = 'P0002';
  end if;
  if v_lead.status = 'duplicate' then
    raise exception 'Duplicate leads cannot be converted into separate opportunities';
  end if;

  select id into v_opportunity
  from public.crm_opportunities
  where company_id = p_company_id and lead_id = p_lead_id
  limit 1;

  if v_opportunity is null then
    select id, probability into v_stage, v_probability
    from public.crm_pipeline_stages
    where company_id = p_company_id and is_active = true and not is_won and not is_lost
    order by stage_order
    limit 1;

    if v_stage is null then
      raise exception 'No active open pipeline stage is configured';
    end if;

    insert into public.crm_opportunities (
      company_id, title, lead_id, stage_id, amount, currency, probability,
      expected_close_date, assigned_to, description, created_by, account_id, site_id, originator_id, source_channel
    ) values (
      p_company_id,
      case when nullif(trim(v_lead.organization_name), '') is not null
        then trim(v_lead.organization_name) || ' — ' || v_lead.full_name else v_lead.full_name end,
      v_lead.id, v_stage, v_lead.estimated_value, coalesce(nullif(trim(v_lead.currency), ''), 'NGN'),
      v_probability, v_lead.expected_close_date, v_lead.assigned_to, v_lead.interest_description,
      v_user, v_lead.account_id, v_lead.site_id, coalesce(v_lead.originator_id, v_lead.created_by), v_lead.source_channel
    )
    on conflict (company_id, lead_id) where lead_id is not null do nothing
    returning id into v_opportunity;

    if v_opportunity is null then
      select id into v_opportunity
      from public.crm_opportunities
      where company_id = p_company_id and lead_id = p_lead_id
      limit 1;
    end if;
    if v_opportunity is null then
      raise exception 'Opportunity creation did not return a record';
    end if;
  end if;

  update public.crm_leads
  set status = 'converted', updated_at = now()
  where id = p_lead_id and company_id = p_company_id and status <> 'converted';

  return v_opportunity;
end;
$function$;
revoke all on function public.crm_convert_lead_to_opportunity(uuid, uuid) from public, anon;
grant execute on function public.crm_convert_lead_to_opportunity(uuid, uuid) to authenticated;

-- Escalation: requires company manager permission AND notifies only managers belonging to that company
create or replace function public.crm_escalate_overdue_followups()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
  v_task record;
  v_manager record;
begin
  if v_uid is null or not (
    public.auth_has_permission_code('crm.operations.manage', v_uid)
    or public.auth_has_permission_code('crm.reports.view', v_uid)
  ) then
    raise exception 'CRM management permission is required' using errcode = '42501';
  end if;

  for v_task in
    select t.*
    from public.crm_tasks t
    where t.due_at < now() - interval '24 hours'
      and t.status not in ('completed', 'cancelled')
      and t.escalation_state <> 'escalated'
      and public.crm_is_company_manager(t.company_id, v_uid)
  loop
    if v_task.assigned_to is not null and public.auth_is_active(v_task.assigned_to) then
      insert into public.notifications (
        recipient_user_id, title, message, notification_type, source_module, severity,
        related_table, related_record_id, action_route, event_key, metadata
      )
      select v_task.assigned_to, 'Overdue CRM follow-up',
        coalesce(v_task.title, 'CRM follow-up') || ' is overdue by more than 24 hours.',
        'deadline_alert', 'crm', 'high', 'crm_tasks', v_task.id, '/my-marketing',
        'crm-overdue-assignee:' || v_task.id::text,
        jsonb_build_object('company_id', v_task.company_id, 'task_id', v_task.id)
      where not exists (
        select 1 from public.notifications n
        where n.recipient_user_id = v_task.assigned_to
          and n.event_key = 'crm-overdue-assignee:' || v_task.id::text
      );
    end if;

    for v_manager in
      select distinct ur.user_id
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where r.slug in ('admin', 'management', 'executive_director')
        and public.crm_user_belongs_to_company(v_task.company_id, ur.user_id)
    loop
      insert into public.notifications (
        recipient_user_id, title, message, notification_type, source_module, severity,
        related_table, related_record_id, action_route, event_key, metadata
      )
      select v_manager.user_id, 'CRM follow-up escalation',
        'An assigned CRM follow-up remains overdue: ' || coalesce(v_task.title, 'CRM task') || '.',
        'deadline_alert', 'crm', 'high', 'crm_tasks', v_task.id, '/crm/operations',
        'crm-overdue-manager:' || v_task.id::text || ':' || v_manager.user_id::text,
        jsonb_build_object('company_id', v_task.company_id, 'task_id', v_task.id)
      where not exists (
        select 1 from public.notifications n
        where n.recipient_user_id = v_manager.user_id
          and n.event_key = 'crm-overdue-manager:' || v_task.id::text || ':' || v_manager.user_id::text
      );
    end loop;

    update public.crm_tasks set escalation_state = 'escalated' where id = v_task.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;
revoke all on function public.crm_escalate_overdue_followups() from public, anon;
grant execute on function public.crm_escalate_overdue_followups() to authenticated;

-- Member directory: full active company list for managers; caller-self only for non-managers
create or replace function public.crm_get_marketing_members(p_company_id uuid)
returns table(user_id uuid, display_name text, email text, role_slug text)
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select distinct on (p.id)
    p.id as user_id,
    coalesce(nullif(trim(p.display_name), ''), nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) as display_name,
    p.email,
    r.slug as role_slug
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id
  join public.roles r on r.id = ur.role_id
  where p.status::text = 'active'
    and public.crm_marketing_company_access(p_company_id, auth.uid())
    and public.crm_user_belongs_to_company(p_company_id, p.id)
    and (
      public.crm_is_company_manager(p_company_id, auth.uid())
      or p.id = auth.uid()
    )
  order by p.id, p.email;
$function$;
revoke all on function public.crm_get_marketing_members(uuid) from public, anon;
grant execute on function public.crm_get_marketing_members(uuid) to authenticated;

-- Customer care creation: gated by crm_is_company_manager
create or replace function public.crm_create_customer_care(
  p_company_id uuid,
  p_care_type text,
  p_subject text,
  p_due_at timestamptz,
  p_account_id uuid default null,
  p_contact_id uuid default null,
  p_project_id uuid default null,
  p_complaint_id uuid default null,
  p_owner_id uuid default null,
  p_description text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_case uuid;
  v_owner uuid;
  v_project uuid;
begin
  if v_user is null or not public.crm_is_company_manager(p_company_id, v_user) then
    raise exception 'CRM management permission is required' using errcode = '42501';
  end if;
  if p_care_type not in ('after_sales', 'satisfaction', 'complaint', 'reorder', 'reactivation', 'referral') then
    raise exception 'Choose a valid customer-care type';
  end if;
  if nullif(trim(coalesce(p_subject, '')), '') is null or p_due_at is null then
    raise exception 'A customer-care subject and due date are required';
  end if;

  v_owner := coalesce(p_owner_id, v_user);
  if not exists (select 1 from public.crm_get_marketing_members(p_company_id) m where m.user_id = v_owner) then
    raise exception 'Select an active follow-up owner in the selected company';
  end if;

  if p_complaint_id is not null then
    select project_id into v_project from public.client_requests_complaints where id = p_complaint_id;
    if v_project is null or not exists (select 1 from public.projects p where p.id = v_project and p.company_id = p_company_id) then
      raise exception 'The linked complaint does not belong to a project in this company';
    end if;
  end if;

  insert into public.crm_customer_care (
    company_id, account_id, contact_id, project_id, complaint_id, care_type,
    subject, description, owner_id, due_at, created_by
  ) values (
    p_company_id, p_account_id, p_contact_id, coalesce(p_project_id, v_project), p_complaint_id, p_care_type,
    trim(p_subject), nullif(trim(p_description), ''), v_owner, p_due_at, v_user
  )
  returning id into v_case;

  insert into public.crm_tasks (
    company_id, account_id, contact_id, customer_care_id, title, description, due_at,
    priority, status, assigned_to, created_by, task_type
  ) values (
    p_company_id, p_account_id, p_contact_id, v_case, trim(p_subject), nullif(trim(p_description), ''), p_due_at,
    'normal', 'open', v_owner, v_user, 'after_sales_issue_follow_up'
  );

  return v_case;
end;
$function$;
revoke all on function public.crm_create_customer_care(uuid,text,text,timestamptz,uuid,uuid,uuid,uuid,uuid,text) from public, anon;
grant execute on function public.crm_create_customer_care(uuid,text,text,timestamptz,uuid,uuid,uuid,uuid,uuid,text) to authenticated;

-- ------------------------------------------------------------------------------
-- 6. Extended Non-Double-Counted Scorecards View (security_invoker = true)
-- ------------------------------------------------------------------------------
create or replace view public.crm_employee_scorecards
with (security_invoker = true) as
with staff as (
  select company_id, originator_id as employee_id from public.crm_leads where originator_id is not null
  union select company_id, assigned_to from public.crm_leads where assigned_to is not null
  union select company_id, assigned_to from public.crm_opportunities where assigned_to is not null
  union select company_id, employee_id from public.crm_visits
  union select company_id, employee_id from public.crm_contributors
  union select company_id, assigned_to from public.crm_tasks where assigned_to is not null
  union select company_id, owner_id from public.crm_customer_care where owner_id is not null
  union select source_company_id, originator_id from public.crm_cross_company_referrals
),
verified_opps as (
  select distinct o.company_id, o.id as opportunity_id, o.originator_id, o.created_by, o.assigned_to, o.amount, o.currency, o.outcome_status
  from public.crm_opportunities o
  where exists (
    select 1 from public.crm_business_links b
    where b.company_id = o.company_id
      and b.opportunity_id = o.id
      and b.verification_status = 'verified'
      and b.handoff_type <> 'internal_supply'
  )
)
select
  s.company_id,
  s.employee_id,
  (select count(*) from public.crm_visits v where v.company_id = s.company_id and v.employee_id = s.employee_id) as visits_logged,
  (select count(distinct v.site_id) from public.crm_visits v where v.company_id = s.company_id and v.employee_id = s.employee_id and v.site_id is not null) as unique_sites_visited,
  (select count(*) from public.crm_leads l where l.company_id = s.company_id and l.originator_id = s.employee_id and l.status <> 'duplicate') as leads_originated,
  (select count(*) from public.crm_leads l where l.company_id = s.company_id and l.originator_id = s.employee_id and l.status = 'qualified') as leads_qualified,
  (select count(*) from public.crm_tasks t where t.company_id = s.company_id and t.assigned_to = s.employee_id and t.status = 'completed') as followups_completed,
  (select count(*) from verified_opps vo where vo.company_id = s.company_id and coalesce(vo.originator_id, vo.created_by) = s.employee_id) as verified_transactions_sourced,
  (select count(*) from public.crm_contributors c where c.company_id = s.company_id and c.employee_id = s.employee_id and c.contribution_type <> 'originator') as additional_contributions,
  (select count(*) from public.crm_leads l where l.company_id = s.company_id and l.assigned_to = s.employee_id and l.status <> 'duplicate') as leads_assigned,
  (select count(*) from public.crm_opportunities o where o.company_id = s.company_id and o.assigned_to = s.employee_id) as opportunities_assigned,
  (select count(*) from verified_opps vo where vo.company_id = s.company_id and vo.outcome_status = 'won' and coalesce(vo.originator_id, vo.created_by) = s.employee_id) as deals_won_sourced,
  (select count(*) from verified_opps vo where vo.company_id = s.company_id and vo.outcome_status = 'won' and vo.assigned_to = s.employee_id) as deals_won_assigned,
  (select count(*) from verified_opps vo where vo.company_id = s.company_id and vo.assigned_to = s.employee_id) as verified_transactions_assigned,
  (select coalesce(sum(vo.amount), 0) from verified_opps vo where vo.company_id = s.company_id and vo.currency = 'NGN' and coalesce(vo.originator_id, vo.created_by) = s.employee_id) as verified_revenue_ngn,
  (select count(*) from public.crm_customer_care cc where cc.company_id = s.company_id and cc.owner_id = s.employee_id and cc.status in ('resolved', 'closed')) as aftercare_cases_resolved,
  (select count(*) from public.crm_cross_company_referrals r where r.source_company_id = s.company_id and r.originator_id = s.employee_id) as referrals_sent,
  (select count(*) from public.crm_cross_company_referrals r where r.source_company_id = s.company_id and r.originator_id = s.employee_id and r.status in ('accepted', 'converted')) as referrals_accepted
from staff s;

grant select on public.crm_employee_scorecards to authenticated;

notify pgrst, 'reload schema';

commit;
