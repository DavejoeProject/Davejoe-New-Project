-- Company-wide Marketing, Field Sales & CRM foundation.
-- Additive migration; existing clients, projects, quotations, inventory and complaints remain authoritative.

begin;

create table if not exists public.crm_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  name text not null,
  account_type text not null default 'organization' check (account_type in ('organization','individual')),
  customer_segment text not null default 'other',
  relationship_status text not null default 'prospect'
    check (relationship_status in ('prospect','first_time_customer','active_repeat','dormant','do_not_contact','inactive')),
  address text, area text, city text, state text, country text not null default 'Nigeria',
  linked_client_id uuid,
  merged_into_account_id uuid,
  owner_id uuid references auth.users(id) on delete set null,
  originator_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  opt_out boolean not null default false,
  opt_out_reason text,
  last_contact_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, company_id),
  foreign key(linked_client_id, company_id)
    references public.clients(id, company_id) on delete set null (linked_client_id),
  foreign key(merged_into_account_id, company_id)
    references public.crm_accounts(id, company_id) on delete set null (merged_into_account_id)
);

create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  account_id uuid not null,
  full_name text not null,
  job_title text,
  department text,
  phone text,
  alternate_phone text,
  email text,
  preferred_contact_method text
    check (preferred_contact_method is null or preferred_contact_method in ('call','whatsapp','email','sms','other')),
  marketing_opt_in boolean not null default false,
  do_not_contact boolean not null default false,
  consent_recorded_at timestamptz,
  notes text,
  originator_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, company_id),
  foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete cascade
);

create table if not exists public.crm_sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  account_id uuid not null,
  name text not null,
  site_type text not null default 'project_site',
  area text, city text, state text, address text,
  country text not null default 'Nigeria',
  project_id uuid,
  primary_contact_id uuid,
  latitude numeric(10,7), longitude numeric(10,7),
  notes text,
  originator_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(id, company_id),
  foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete cascade,
  foreign key(project_id, company_id) references public.projects(id, company_id) on delete set null (project_id),
  foreign key(primary_contact_id, company_id) references public.crm_contacts(id, company_id) on delete set null (primary_contact_id)
);

alter table public.crm_leads
  add column if not exists account_id uuid,
  add column if not exists contact_id uuid,
  add column if not exists site_id uuid,
  add column if not exists originator_id uuid references auth.users(id) on delete set null,
  add column if not exists source_channel text not null default 'other',
  add column if not exists lost_reason text,
  add column if not exists deferred_reason text,
  add column if not exists qualification_notes text,
  add column if not exists duplicate_of uuid;

alter table public.crm_opportunities
  add column if not exists account_id uuid,
  add column if not exists site_id uuid,
  add column if not exists originator_id uuid references auth.users(id) on delete set null,
  add column if not exists source_channel text not null default 'other',
  add column if not exists lost_reason text,
  add column if not exists deferred_reason text,
  add column if not exists outcome_status text not null default 'open'
    check (outcome_status in ('open','won','lost','deferred','nurture'));

alter table public.crm_tasks
  add column if not exists account_id uuid,
  add column if not exists contact_id uuid,
  add column if not exists task_type text not null default 'follow_up',
  add column if not exists outcome text,
  add column if not exists escalation_state text not null default 'none'
    check (escalation_state in ('none','reminded','escalated')),
  add column if not exists next_task_id uuid,
  add column if not exists customer_care_id uuid;

alter table public.crm_activities
  add column if not exists account_id uuid,
  add column if not exists site_id uuid,
  add column if not exists employee_id uuid references auth.users(id) on delete set null,
  add column if not exists outcome text;

do $crm_constraints$
begin
  if not exists (select 1 from pg_constraint where conname='crm_leads_account_company_fkey') then
    alter table public.crm_leads add constraint crm_leads_account_company_fkey
      foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete set null (account_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_leads_contact_company_fkey') then
    alter table public.crm_leads add constraint crm_leads_contact_company_fkey
      foreign key(contact_id, company_id) references public.crm_contacts(id, company_id) on delete set null (contact_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_leads_site_company_fkey') then
    alter table public.crm_leads add constraint crm_leads_site_company_fkey
      foreign key(site_id, company_id) references public.crm_sites(id, company_id) on delete set null (site_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_leads_duplicate_of_fkey') then
    alter table public.crm_leads add constraint crm_leads_duplicate_of_fkey
      foreign key(duplicate_of, company_id) references public.crm_leads(id, company_id) on delete set null (duplicate_of);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_opportunities_account_company_fkey') then
    alter table public.crm_opportunities add constraint crm_opportunities_account_company_fkey
      foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete set null (account_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_opportunities_site_company_fkey') then
    alter table public.crm_opportunities add constraint crm_opportunities_site_company_fkey
      foreign key(site_id, company_id) references public.crm_sites(id, company_id) on delete set null (site_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_tasks_account_company_fkey') then
    alter table public.crm_tasks add constraint crm_tasks_account_company_fkey
      foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete set null (account_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_tasks_contact_company_fkey') then
    alter table public.crm_tasks add constraint crm_tasks_contact_company_fkey
      foreign key(contact_id, company_id) references public.crm_contacts(id, company_id) on delete set null (contact_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_tasks_next_task_fkey') then
    alter table public.crm_tasks add constraint crm_tasks_next_task_fkey
      foreign key(next_task_id) references public.crm_tasks(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_activities_account_company_fkey') then
    alter table public.crm_activities add constraint crm_activities_account_company_fkey
      foreign key(account_id, company_id) references public.crm_accounts(id, company_id) on delete set null (account_id);
  end if;
  if not exists (select 1 from pg_constraint where conname='crm_activities_site_company_fkey') then
    alter table public.crm_activities add constraint crm_activities_site_company_fkey
      foreign key(site_id, company_id) references public.crm_sites(id, company_id) on delete set null (site_id);
  end if;
end
$crm_constraints$;

alter table public.crm_leads drop constraint if exists crm_leads_status_check;
alter table public.crm_leads add constraint crm_leads_status_check
  check (status = any (array['new','contacted','qualified','unqualified','converted','lost','deferred','nurture','duplicate']::text[]));

update public.crm_leads
set originator_id=created_by
where originator_id is null and created_by is not null;

update public.crm_opportunities o
set originator_id=coalesce(l.originator_id,l.created_by)
from public.crm_leads l
where o.lead_id=l.id and o.company_id=l.company_id and o.originator_id is null;

update public.crm_opportunities
set originator_id=created_by
where originator_id is null and created_by is not null;

create index if not exists idx_crm_leads_originator on public.crm_leads(company_id,originator_id);
create index if not exists idx_crm_leads_account on public.crm_leads(company_id,account_id);
create index if not exists idx_crm_opportunities_originator on public.crm_opportunities(company_id,originator_id);
create index if not exists idx_crm_tasks_account_due on public.crm_tasks(company_id,account_id,due_at);
create index if not exists idx_crm_activities_employee_time on public.crm_activities(company_id,employee_id,occurred_at desc);

create table if not exists public.crm_visits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  account_id uuid,
  site_id uuid,
  contact_id uuid,
  lead_id uuid,
  opportunity_id uuid,
  employee_id uuid not null references auth.users(id) on delete restrict,
  visit_at timestamptz not null,
  entry_at timestamptz not null default now(),
  channel text not null default 'cold_visit'
    check (channel in ('cold_visit','repeat_visit','referral','phone','walk_in','whatsapp','online','other')),
  outcome text, notes text, promised_item text,
  follow_up_required boolean not null default false,
  follow_up_due_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(id,company_id),
  foreign key(account_id,company_id) references public.crm_accounts(id,company_id) on delete set null (account_id),
  foreign key(site_id,company_id) references public.crm_sites(id,company_id) on delete set null (site_id),
  foreign key(contact_id,company_id) references public.crm_contacts(id,company_id) on delete set null (contact_id),
  foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete set null (lead_id),
  foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete set null (opportunity_id)
);

create table if not exists public.crm_contributors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  lead_id uuid,
  opportunity_id uuid,
  employee_id uuid not null references auth.users(id) on delete restrict,
  contribution_type text not null check (contribution_type in (
    'originator','first_contact','inspection_support','technical_support',
    'follow_up_owner','quotation_negotiation','closer','relationship_owner'
  )),
  activity_id uuid,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  recorded_at timestamptz not null default now(),
  check (((lead_id is not null)::int + (opportunity_id is not null)::int)=1),
  foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
  foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade
);

create table if not exists public.crm_duplicate_reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  lead_id uuid not null,
  candidate_lead_id uuid not null,
  match_type text not null check (match_type in ('phone','organization','account','site','manual')),
  match_score numeric(5,2) not null default 80 check (match_score between 0 and 100),
  matched_on jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','not_duplicate','confirmed_duplicate','merged','dismissed')),
  review_reason text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  detected_at timestamptz not null default now(),
  check(lead_id<>candidate_lead_id),
  foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
  foreign key(candidate_lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade
);
create unique index if not exists idx_crm_duplicate_pair_unique
  on public.crm_duplicate_reviews(company_id,least(lead_id,candidate_lead_id),greatest(lead_id,candidate_lead_id));
create index if not exists idx_crm_duplicate_queue on public.crm_duplicate_reviews(company_id,status,detected_at desc);

create table if not exists public.crm_attribution_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  lead_id uuid,
  opportunity_id uuid,
  previous_originator_id uuid references auth.users(id) on delete set null,
  new_originator_id uuid references auth.users(id) on delete set null,
  changed_by uuid not null references auth.users(id) on delete restrict,
  changed_at timestamptz not null default now(),
  reason text not null,
  evidence_ref text not null,
  approval_status text not null default 'approved' check(approval_status in ('pending','approved','rejected')),
  check (((lead_id is not null)::int+(opportunity_id is not null)::int)=1),
  foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
  foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade
);

create table if not exists public.crm_business_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  opportunity_id uuid not null,
  handoff_type text not null check(handoff_type in ('davejoe_project','davejoe_quotation','rehab_inventory_sale','internal_supply')),
  project_id uuid,
  quotation_contract_id uuid references public.client_quotations_contracts(id) on delete restrict,
  inventory_sale_id uuid references public.inventory_sales(id) on delete restrict,
  verification_status text not null default 'pending' check(verification_status in ('pending','verified','rejected','cancelled')),
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verification_note text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(id,company_id),
  foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade,
  foreign key(project_id,company_id) references public.projects(id,company_id) on delete restrict,
  check (((project_id is not null)::int+(quotation_contract_id is not null)::int+(inventory_sale_id is not null)::int)=1)
);
create index if not exists idx_crm_business_links_opp on public.crm_business_links(company_id,opportunity_id);
create index if not exists idx_crm_business_links_verify on public.crm_business_links(company_id,verification_status,verified_at desc);

create table if not exists public.crm_customer_care (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  business_link_id uuid unique references public.crm_business_links(id) on delete set null,
  account_id uuid,
  contact_id uuid,
  project_id uuid,
  inventory_sale_id uuid references public.inventory_sales(id) on delete set null,
  complaint_id uuid references public.client_requests_complaints(id) on delete set null,
  care_type text not null check(care_type in ('after_sales','satisfaction','complaint','reorder','reactivation','referral')),
  subject text not null,
  description text,
  owner_id uuid references auth.users(id) on delete set null,
  due_at timestamptz,
  status text not null default 'open' check(status in ('open','in_progress','resolved','closed')),
  resolution_summary text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(account_id,company_id) references public.crm_accounts(id,company_id) on delete set null (account_id),
  foreign key(contact_id,company_id) references public.crm_contacts(id,company_id) on delete set null (contact_id),
  foreign key(project_id,company_id) references public.projects(id,company_id) on delete set null (project_id)
);
create index if not exists idx_crm_customer_care_queue on public.crm_customer_care(company_id,status,due_at);
alter table public.crm_tasks add constraint crm_tasks_customer_care_fkey
  foreign key(customer_care_id) references public.crm_customer_care(id) on delete set null;

create table if not exists public.crm_cross_company_referrals (
  id uuid primary key default gen_random_uuid(),
  source_company_id uuid not null references public.companies(id) on delete restrict,
  target_company_id uuid not null references public.companies(id) on delete restrict,
  source_lead_id uuid,
  source_opportunity_id uuid,
  target_lead_id uuid,
  originator_id uuid not null references auth.users(id) on delete restrict,
  customer_name text not null,
  organization_name text,
  phone text,
  email text,
  interest_description text,
  status text not null default 'pending' check(status in ('pending','accepted','rejected','converted')),
  review_note text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check(source_company_id<>target_company_id),
  check (((source_lead_id is not null)::int+(source_opportunity_id is not null)::int)=1),
  foreign key(source_lead_id,source_company_id) references public.crm_leads(id,company_id) on delete set null (source_lead_id),
  foreign key(source_opportunity_id,source_company_id) references public.crm_opportunities(id,company_id) on delete set null (source_opportunity_id),
  foreign key(target_lead_id,target_company_id) references public.crm_leads(id,company_id) on delete set null (target_lead_id)
);
create index if not exists idx_crm_cross_referral_target on public.crm_cross_company_referrals(target_company_id,status,created_at desc);
create index if not exists idx_crm_cross_referral_originator on public.crm_cross_company_referrals(originator_id,created_at desc);

create or replace function public.crm_marketing_company_access(p_company_id uuid,p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path=public,pg_temp
as $function$
 select auth.uid() is not null and p_user_id=auth.uid() and public.auth_is_active(p_user_id)
 and exists (
   select 1 from public.companies c
   where c.id=p_company_id and c.is_active=true and c.slug in ('davejoe-interiors','rehab-global-resources')
   and (
     public.auth_has_permission_code('crm.view',p_user_id)
     or public.auth_has_company_id_access(c.id,p_user_id)
     or (c.slug='davejoe-interiors' and public.auth_has_company_access('davejoe_interiors',p_user_id))
     or (c.slug='rehab-global-resources' and public.auth_has_company_access('rehab_global',p_user_id))
   )
 );
$function$;
revoke all on function public.crm_marketing_company_access(uuid,uuid) from public,anon;
grant execute on function public.crm_marketing_company_access(uuid,uuid) to authenticated;

create or replace function public.crm_get_marketing_companies()
returns table(company_id uuid,company_name text,company_slug text)
language sql stable security definer set search_path=public,pg_temp
as $function$
 select c.id,c.name,c.slug from public.companies c
 where c.is_active=true and c.slug in ('davejoe-interiors','rehab-global-resources')
 and public.crm_marketing_company_access(c.id,auth.uid())
 order by c.name;
$function$;
revoke all on function public.crm_get_marketing_companies() from public,anon;
grant execute on function public.crm_get_marketing_companies() to authenticated;

insert into public.permissions(code,name,description,module,action)
select v.code,v.name,v.description,'crm',v.action
from (values
 ('crm.capture','My Marketing & Referrals','Capture personal marketing leads, visits and follow-ups within an authorised company.','capture'),
 ('crm.duplicates.review','Review CRM Duplicates','Review and merge suspected duplicate CRM leads.','review_duplicates'),
 ('crm.attribution.correct','Correct CRM Attribution','Correct original lead attribution with reason and supporting evidence.','correct_attribution'),
 ('crm.transactions.verify','Verify CRM Business Handoffs','Verify linked Davejoe projects/quotations and Rehab sales transactions.','verify_transactions'),
 ('crm.cross_company.manage','Manage Cross-company Referrals','Review cross-company referral handoffs.','manage_referrals')
) v(code,name,description,action)
where not exists(select 1 from public.permissions p where p.code=v.code);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p on p.code='crm.capture'
where r.slug in ('admin','management','executive_director','supervisor','technical','artisan',
'procurement','accounts','rehab_inventory_cs','rehab_machine_operator','social_media_manager','crm_sales')
and not exists(select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p
on p.code in ('crm.duplicates.review','crm.attribution.correct','crm.transactions.verify','crm.cross_company.manage')
where r.slug in ('admin','management','executive_director')
and not exists(select 1 from public.role_permissions rp where rp.role_id=r.id and rp.permission_id=p.id);

do $crm_rls$
declare t text;
begin
 foreach t in array array['crm_accounts','crm_contacts','crm_sites','crm_visits','crm_contributors','crm_duplicate_reviews',
 'crm_attribution_audit','crm_business_links','crm_customer_care','crm_cross_company_referrals'] loop
   execute format('alter table public.%I enable row level security',t);
   execute format('alter table public.%I force row level security',t);
   execute format('revoke all privileges on table public.%I from public,anon',t);
   execute format('grant select,insert,update,delete on table public.%I to authenticated',t);
   execute format('grant all privileges on table public.%I to service_role',t);
 end loop;
end
$crm_rls$;

-- Leads: management sees company-wide records; employees see originated or assigned work.
drop policy if exists crm_leads_company_select on public.crm_leads;
create policy crm_leads_company_select on public.crm_leads for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid())
    and (originator_id=auth.uid() or created_by=auth.uid() or assigned_to=auth.uid()))
));
drop policy if exists crm_leads_company_insert on public.crm_leads;
create policy crm_leads_company_insert on public.crm_leads for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.leads.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and created_by=auth.uid() and originator_id=auth.uid())
));
drop policy if exists crm_leads_company_update on public.crm_leads;
create policy crm_leads_company_update on public.crm_leads for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.leads.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (originator_id=auth.uid() or assigned_to=auth.uid()))
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.leads.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (originator_id=auth.uid() or assigned_to=auth.uid()))
));

drop policy if exists crm_opportunities_company_select on public.crm_opportunities;
create policy crm_opportunities_company_select on public.crm_opportunities for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (originator_id=auth.uid() or created_by=auth.uid() or assigned_to=auth.uid()))
));

drop policy if exists crm_tasks_company_select on public.crm_tasks;
create policy crm_tasks_company_select on public.crm_tasks for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (created_by=auth.uid() or assigned_to=auth.uid()))
));
drop policy if exists crm_tasks_company_insert on public.crm_tasks;
create policy crm_tasks_company_insert on public.crm_tasks for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.tasks.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and created_by=auth.uid() and assigned_to=auth.uid())
));
drop policy if exists crm_tasks_company_update on public.crm_tasks;
create policy crm_tasks_company_update on public.crm_tasks for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.tasks.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (created_by=auth.uid() or assigned_to=auth.uid()))
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.tasks.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (created_by=auth.uid() or assigned_to=auth.uid()))
));

drop policy if exists crm_activities_company_select on public.crm_activities;
create policy crm_activities_company_select on public.crm_activities for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and (created_by=auth.uid() or employee_id=auth.uid()))
));
drop policy if exists crm_activities_company_insert on public.crm_activities;
create policy crm_activities_company_insert on public.crm_activities for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.activities.manage',auth.uid())
  or (public.auth_has_permission_code('crm.capture',auth.uid()) and created_by=auth.uid() and employee_id=auth.uid())
));

drop policy if exists crm_assignment_history_company_select on public.crm_assignment_history;
create policy crm_assignment_history_company_select on public.crm_assignment_history for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid())
  or changed_by=auth.uid() or previous_assignee=auth.uid() or new_assignee=auth.uid()
));

drop policy if exists crm_pipeline_stages_company_select on public.crm_pipeline_stages;
create policy crm_pipeline_stages_company_select on public.crm_pipeline_stages for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid()) or public.auth_has_permission_code('crm.capture',auth.uid())
));
drop policy if exists crm_lead_sources_company_select on public.crm_lead_sources;
create policy crm_lead_sources_company_select on public.crm_lead_sources for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
  public.auth_has_permission_code('crm.view',auth.uid()) or public.auth_has_permission_code('crm.capture',auth.uid())
));

-- Customer accounts, contacts and sites are scoped to the employee's own accounts unless manager.
drop policy if exists crm_accounts_select on public.crm_accounts;
create policy crm_accounts_select on public.crm_accounts for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or originator_id=auth.uid() or owner_id=auth.uid() or created_by=auth.uid()
));
drop policy if exists crm_accounts_insert on public.crm_accounts;
create policy crm_accounts_insert on public.crm_accounts for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.capture',auth.uid())
 and created_by=auth.uid() and originator_id=auth.uid());
drop policy if exists crm_accounts_update on public.crm_accounts;
create policy crm_accounts_update on public.crm_accounts for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or originator_id=auth.uid() or owner_id=auth.uid()
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or originator_id=auth.uid() or owner_id=auth.uid()
));

drop policy if exists crm_contacts_select on public.crm_contacts;
create policy crm_contacts_select on public.crm_contacts for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and exists (
 select 1 from public.crm_accounts a where a.id=crm_contacts.account_id and a.company_id=crm_contacts.company_id
 and (public.auth_has_permission_code('crm.view',auth.uid()) or a.originator_id=auth.uid() or a.owner_id=auth.uid() or a.created_by=auth.uid())
));
drop policy if exists crm_contacts_insert on public.crm_contacts;
create policy crm_contacts_insert on public.crm_contacts for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.capture',auth.uid())
 and created_by=auth.uid() and originator_id=auth.uid()
 and exists(select 1 from public.crm_accounts a where a.id=crm_contacts.account_id and a.company_id=crm_contacts.company_id
  and (a.originator_id=auth.uid() or a.owner_id=auth.uid() or public.auth_has_permission_code('crm.view',auth.uid()))
 ));
drop policy if exists crm_contacts_update on public.crm_contacts;
create policy crm_contacts_update on public.crm_contacts for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid() or originator_id=auth.uid()
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid() or originator_id=auth.uid()
));

drop policy if exists crm_sites_select on public.crm_sites;
create policy crm_sites_select on public.crm_sites for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and exists (
 select 1 from public.crm_accounts a where a.id=crm_sites.account_id and a.company_id=crm_sites.company_id
 and (public.auth_has_permission_code('crm.view',auth.uid()) or a.originator_id=auth.uid() or a.owner_id=auth.uid() or a.created_by=auth.uid())
));
drop policy if exists crm_sites_insert on public.crm_sites;
create policy crm_sites_insert on public.crm_sites for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.capture',auth.uid())
 and created_by=auth.uid() and originator_id=auth.uid()
 and exists(select 1 from public.crm_accounts a where a.id=crm_sites.account_id and a.company_id=crm_sites.company_id
  and (a.originator_id=auth.uid() or a.owner_id=auth.uid() or public.auth_has_permission_code('crm.view',auth.uid()))
 ));
drop policy if exists crm_sites_update on public.crm_sites;
create policy crm_sites_update on public.crm_sites for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid() or originator_id=auth.uid()
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid() or originator_id=auth.uid()
));

drop policy if exists crm_visits_select on public.crm_visits;
create policy crm_visits_select on public.crm_visits for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or employee_id=auth.uid() or created_by=auth.uid()
));
drop policy if exists crm_visits_insert on public.crm_visits;
create policy crm_visits_insert on public.crm_visits for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.capture',auth.uid())
 and employee_id=auth.uid() and created_by=auth.uid());
drop policy if exists crm_visits_update on public.crm_visits;
create policy crm_visits_update on public.crm_visits for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid()
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or created_by=auth.uid()
));

drop policy if exists crm_contributors_select on public.crm_contributors;
create policy crm_contributors_select on public.crm_contributors for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or employee_id=auth.uid() or recorded_by=auth.uid()
));
drop policy if exists crm_contributors_insert on public.crm_contributors;
create policy crm_contributors_insert on public.crm_contributors for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or (public.auth_has_permission_code('crm.capture',auth.uid()) and employee_id=auth.uid() and recorded_by=auth.uid())
));

drop policy if exists crm_duplicate_reviews_select on public.crm_duplicate_reviews;
create policy crm_duplicate_reviews_select on public.crm_duplicate_reviews for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.duplicates.review',auth.uid()));
drop policy if exists crm_duplicate_reviews_update on public.crm_duplicate_reviews;
create policy crm_duplicate_reviews_update on public.crm_duplicate_reviews for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.duplicates.review',auth.uid()))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.duplicates.review',auth.uid()));

drop policy if exists crm_attribution_audit_select on public.crm_attribution_audit;
create policy crm_attribution_audit_select on public.crm_attribution_audit for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.view',auth.uid()));

drop policy if exists crm_business_links_select on public.crm_business_links;
create policy crm_business_links_select on public.crm_business_links for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or public.auth_has_permission_code('crm.transactions.verify',auth.uid())
));
drop policy if exists crm_business_links_insert on public.crm_business_links;
create policy crm_business_links_insert on public.crm_business_links for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.transactions.verify',auth.uid()) and created_by=auth.uid());
drop policy if exists crm_business_links_update on public.crm_business_links;
create policy crm_business_links_update on public.crm_business_links for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.transactions.verify',auth.uid()))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and public.auth_has_permission_code('crm.transactions.verify',auth.uid()));

drop policy if exists crm_customer_care_select on public.crm_customer_care;
create policy crm_customer_care_select on public.crm_customer_care for select to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or owner_id=auth.uid() or created_by=auth.uid()
));
drop policy if exists crm_customer_care_insert on public.crm_customer_care;
create policy crm_customer_care_insert on public.crm_customer_care for insert to authenticated
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or (public.auth_has_permission_code('crm.capture',auth.uid()) and created_by=auth.uid())
));
drop policy if exists crm_customer_care_update on public.crm_customer_care;
create policy crm_customer_care_update on public.crm_customer_care for update to authenticated
using (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or owner_id=auth.uid()
))
with check (public.crm_marketing_company_access(company_id,auth.uid()) and (
 public.auth_has_permission_code('crm.view',auth.uid()) or owner_id=auth.uid()
));

drop policy if exists crm_cross_company_referrals_select on public.crm_cross_company_referrals;
create policy crm_cross_company_referrals_select on public.crm_cross_company_referrals for select to authenticated
using (
 (public.crm_marketing_company_access(source_company_id,auth.uid()) and originator_id=auth.uid())
 or (public.crm_marketing_company_access(source_company_id,auth.uid()) and public.auth_has_permission_code('crm.view',auth.uid()))
 or (public.crm_marketing_company_access(target_company_id,auth.uid()) and public.auth_has_permission_code('crm.cross_company.manage',auth.uid()))
);
drop policy if exists crm_cross_company_referrals_insert on public.crm_cross_company_referrals;
create policy crm_cross_company_referrals_insert on public.crm_cross_company_referrals for insert to authenticated
with check (public.crm_marketing_company_access(source_company_id,auth.uid()) and public.auth_has_permission_code('crm.capture',auth.uid()) and originator_id=auth.uid());
drop policy if exists crm_cross_company_referrals_update on public.crm_cross_company_referrals;
create policy crm_cross_company_referrals_update on public.crm_cross_company_referrals for update to authenticated
using (public.crm_marketing_company_access(target_company_id,auth.uid()) and public.auth_has_permission_code('crm.cross_company.manage',auth.uid()))
with check (public.crm_marketing_company_access(target_company_id,auth.uid()) and public.auth_has_permission_code('crm.cross_company.manage',auth.uid()));

do $crm_grants$
declare t text;
begin
 foreach t in array array['crm_accounts','crm_contacts','crm_sites','crm_visits','crm_contributors','crm_duplicate_reviews',
 'crm_attribution_audit','crm_business_links','crm_customer_care','crm_cross_company_referrals'] loop
  execute format('revoke all privileges on table public.%I from public,anon',t);
  execute format('grant select,insert,update,delete on table public.%I to authenticated',t);
  execute format('grant all privileges on table public.%I to service_role',t);
 end loop;
end
$crm_grants$;

comment on table public.crm_visits is 'Each real-world or remote visit is stored separately; repeat visits may link to the same site.';
comment on table public.crm_contributors is 'Separate, auditable employee contribution types for CRM leads and opportunities.';
comment on table public.crm_business_links is 'Evidence-backed opportunity links to authoritative Davejoe projects/quotes and Rehab sales records.';

commit;
