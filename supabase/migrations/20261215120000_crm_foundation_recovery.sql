-- CRM foundation recovery snapshot, reconstructed from live project catalog 2026-12-15.
-- Prerequisites: companies, clients(company_id), projects(company_id), auth.users,
-- roles, permissions, role_permissions and the established CRM authorization helpers.
-- This is additive and idempotent for tables/indexes/permissions/default stages.
-- Do not use this as a full bootstrap or against an unrelated Supabase project.

begin;
-- Restore the company ownership extension originally made to existing
-- clients/projects before creating CRM cross-company composite foreign keys.
alter table public.clients add column if not exists company_id uuid;
alter table public.projects add column if not exists company_id uuid;

-- Existing client/project records were confirmed to belong to Davejoe Interiors.
update public.clients c set company_id=co.id
from public.companies co
where co.slug='davejoe-interiors' and c.company_id is null;
update public.projects p set company_id=co.id
from public.companies co
where co.slug='davejoe-interiors' and p.company_id is null;

do $crm$ begin
 if not exists(select 1 from pg_constraint where conname='clients_id_company_id_key' and conrelid='public.clients'::regclass) then
  alter table public.clients add constraint clients_id_company_id_key unique(id,company_id);
 end if;
 if not exists(select 1 from pg_constraint where conname='projects_id_company_id_key' and conrelid='public.projects'::regclass) then
  alter table public.projects add constraint projects_id_company_id_key unique(id,company_id);
 end if;
 if not exists(select 1 from pg_constraint where conname='clients_company_id_fkey' and conrelid='public.clients'::regclass) then
  alter table public.clients add constraint clients_company_id_fkey foreign key(company_id) references public.companies(id) on delete restrict;
 end if;
 if not exists(select 1 from pg_constraint where conname='projects_company_id_fkey' and conrelid='public.projects'::regclass) then
  alter table public.projects add constraint projects_company_id_fkey foreign key(company_id) references public.companies(id) on delete restrict;
 end if;
end $crm$;

create index if not exists idx_clients_company_id on public.clients(company_id);
create index if not exists idx_projects_company_id on public.projects(company_id);

create table if not exists public.crm_pipeline_stages (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 name text not null, stage_order integer not null, probability numeric(5,2) not null default 0 check(probability between 0 and 100),
 is_won boolean not null default false, is_lost boolean not null default false, is_active boolean not null default true,
 created_at timestamptz not null default now(), check(not(is_won and is_lost)),
 unique(company_id,name), unique(company_id,stage_order), unique(id,company_id));
create table if not exists public.crm_lead_sources (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 name text not null, description text, is_active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 unique(company_id,name), unique(id,company_id));
create table if not exists public.crm_leads (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 lead_number text, full_name text not null, organization_name text, email text, phone text, alternate_phone text, job_title text,
 source_id uuid, status text not null default 'new' check(status in ('new','contacted','qualified','unqualified','converted','lost')),
 assigned_to uuid references auth.users(id) on delete set null, interest_description text,
 estimated_value numeric(18,2) check(estimated_value is null or estimated_value>=0),
 currency text not null default 'NGN' check(length(currency)=3), expected_close_date date, converted_client_id uuid,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(id,company_id),
 foreign key(source_id,company_id) references public.crm_lead_sources(id,company_id) on delete set null(source_id),
 foreign key(converted_client_id,company_id) references public.clients(id,company_id) on delete set null(converted_client_id));
create table if not exists public.crm_opportunities (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 opportunity_number text, title text not null, lead_id uuid, client_id uuid, stage_id uuid not null,
 amount numeric(18,2) check(amount is null or amount>=0), currency text not null default 'NGN' check(length(currency)=3),
 probability numeric(5,2) check(probability is null or probability between 0 and 100), expected_close_date date,
 assigned_to uuid references auth.users(id) on delete set null, description text, outcome_notes text, project_id uuid,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(id,company_id),
 foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete set null(lead_id),
 foreign key(stage_id,company_id) references public.crm_pipeline_stages(id,company_id) on delete restrict,
 foreign key(client_id,company_id) references public.clients(id,company_id) on delete set null(client_id),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete set null(project_id));
create table if not exists public.crm_tasks (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 lead_id uuid, opportunity_id uuid, client_id uuid, title text not null, description text, due_at timestamptz,
 priority text not null default 'normal' check(priority in ('low','normal','high','urgent')),
 status text not null default 'open' check(status in ('open','in_progress','completed','cancelled')),
 assigned_to uuid references auth.users(id) on delete set null, completed_at timestamptz,
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
 foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade,
 foreign key(client_id,company_id) references public.clients(id,company_id) on delete set null(client_id));
create table if not exists public.crm_activities (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 lead_id uuid, opportunity_id uuid, client_id uuid,
 activity_type text not null check(activity_type in ('call','meeting','email','whatsapp','note','site_visit','other')),
 subject text not null, details text, occurred_at timestamptz not null default now(),
 created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(),
 foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
 foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade,
 foreign key(client_id,company_id) references public.clients(id,company_id) on delete set null(client_id));
create table if not exists public.crm_assignment_history (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id) on delete restrict,
 lead_id uuid, opportunity_id uuid, previous_assignee uuid references auth.users(id) on delete set null,
 new_assignee uuid references auth.users(id) on delete set null, changed_by uuid references auth.users(id) on delete set null,
 reason text, changed_at timestamptz not null default now(),
 check(((lead_id is not null)::int+(opportunity_id is not null)::int)=1),
 foreign key(lead_id,company_id) references public.crm_leads(id,company_id) on delete cascade,
 foreign key(opportunity_id,company_id) references public.crm_opportunities(id,company_id) on delete cascade);

create index if not exists idx_crm_activities_company_time on public.crm_activities(company_id,occurred_at desc);
create index if not exists idx_crm_assignment_history_company_time on public.crm_assignment_history(company_id,changed_at desc);
create index if not exists idx_crm_leads_assigned_to on public.crm_leads(company_id,assigned_to);
create index if not exists idx_crm_leads_company_status on public.crm_leads(company_id,status);
create index if not exists idx_crm_opportunities_assigned_to on public.crm_opportunities(company_id,assigned_to);
create index if not exists idx_crm_opportunities_company_stage on public.crm_opportunities(company_id,stage_id);
create index if not exists idx_crm_tasks_assigned_to on public.crm_tasks(company_id,assigned_to);
create index if not exists idx_crm_tasks_company_due on public.crm_tasks(company_id,status,due_at);

do $crm$ declare t text; a text; begin
 foreach t in array array['crm_pipeline_stages','crm_lead_sources','crm_leads','crm_opportunities','crm_tasks','crm_activities','crm_assignment_history'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('alter table public.%I force row level security',t);
  foreach a in array array['select','insert','update','delete'] loop
   execute format('drop policy if exists %I on public.%I',t||'_company_'||a,t);
  end loop;
 end loop;
end $crm$;

-- Match the live privilege model explicitly: no PUBLIC/anon table access;
-- authenticated access remains constrained by the RLS policies below.
do $crm$ declare t text; begin
 foreach t in array array['crm_pipeline_stages','crm_lead_sources','crm_leads','crm_opportunities','crm_tasks','crm_activities','crm_assignment_history'] loop
  execute format('revoke all privileges on table public.%I from public, anon',t);
  execute format('grant select, insert, update, delete on table public.%I to authenticated',t);
  execute format('grant all privileges on table public.%I to service_role',t);
 end loop;
end $crm$;

create policy crm_pipeline_stages_company_select on public.crm_pipeline_stages for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_pipeline_stages_company_insert on public.crm_pipeline_stages for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));
create policy crm_pipeline_stages_company_update on public.crm_pipeline_stages for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));
create policy crm_pipeline_stages_company_delete on public.crm_pipeline_stages for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));

create policy crm_lead_sources_company_select on public.crm_lead_sources for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_lead_sources_company_insert on public.crm_lead_sources for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));
create policy crm_lead_sources_company_update on public.crm_lead_sources for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));
create policy crm_lead_sources_company_delete on public.crm_lead_sources for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.pipeline.manage',auth.uid()));

create policy crm_leads_company_select on public.crm_leads for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_leads_company_insert on public.crm_leads for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));
create policy crm_leads_company_update on public.crm_leads for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));
create policy crm_leads_company_delete on public.crm_leads for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));

create policy crm_opportunities_company_select on public.crm_opportunities for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_opportunities_company_insert on public.crm_opportunities for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.opportunities.manage',auth.uid()));
create policy crm_opportunities_company_update on public.crm_opportunities for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.opportunities.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.opportunities.manage',auth.uid()));
create policy crm_opportunities_company_delete on public.crm_opportunities for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.opportunities.manage',auth.uid()));

create policy crm_tasks_company_select on public.crm_tasks for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_tasks_company_insert on public.crm_tasks for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.tasks.manage',auth.uid()));
create policy crm_tasks_company_update on public.crm_tasks for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.tasks.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.tasks.manage',auth.uid()));
create policy crm_tasks_company_delete on public.crm_tasks for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.tasks.manage',auth.uid()));

create policy crm_activities_company_select on public.crm_activities for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_activities_company_insert on public.crm_activities for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.activities.manage',auth.uid()));
create policy crm_activities_company_update on public.crm_activities for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.activities.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.activities.manage',auth.uid()));
create policy crm_activities_company_delete on public.crm_activities for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.activities.manage',auth.uid()));

create policy crm_assignment_history_company_select on public.crm_assignment_history for select to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.view',auth.uid()));
create policy crm_assignment_history_company_insert on public.crm_assignment_history for insert to authenticated with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));
create policy crm_assignment_history_company_update on public.crm_assignment_history for update to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid())) with check(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));
create policy crm_assignment_history_company_delete on public.crm_assignment_history for delete to authenticated using(auth_has_company_id_access(company_id,auth.uid()) and auth_has_permission_code('crm.leads.manage',auth.uid()));

insert into public.permissions(code,name,description,module,action)
select v.code,v.name,v.description,'crm',v.action from (values
 ('crm.view','View CRM','View CRM records within an authorized company.','view'),
 ('crm.leads.manage','Manage CRM Leads','Create and manage CRM leads.','manage_leads'),
 ('crm.opportunities.manage','Manage CRM Opportunities','Create and manage CRM opportunities.','manage_opportunities'),
 ('crm.activities.manage','Manage CRM Activities','Create and manage CRM activities.','manage_activities'),
 ('crm.tasks.manage','Manage CRM Tasks','Create and manage CRM tasks.','manage_tasks'),
 ('crm.pipeline.manage','Manage CRM Pipeline','Configure CRM pipeline stages and lead sources.','manage_pipeline'),
 ('crm.settings.manage','Manage CRM Settings','Administer CRM configuration.','manage_settings')
) v(code,name,description,action)
where not exists(select 1 from public.permissions p where p.code=v.code);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p on p.code in
('crm.view','crm.leads.manage','crm.opportunities.manage','crm.activities.manage','crm.tasks.manage','crm.pipeline.manage','crm.settings.manage')
where r.slug in ('admin','executive_director','management')
and not exists(select 1 from public.role_permissions x where x.role_id=r.id and x.permission_id=p.id);
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join public.permissions p on p.code in
('crm.view','crm.leads.manage','crm.opportunities.manage','crm.activities.manage','crm.tasks.manage')
where r.slug='crm_sales'
and not exists(select 1 from public.role_permissions x where x.role_id=r.id and x.permission_id=p.id);

insert into public.crm_pipeline_stages(company_id,name,stage_order,probability,is_won,is_lost)
select c.id,s.name,s.n,s.prob,s.won,s.lost from public.companies c cross join (values
('New',1,10,false,false),('Contacted',2,20,false,false),('Needs Assessment',3,40,false,false),
('Proposal Sent',4,60,false,false),('Negotiation',5,80,false,false),('Won',6,100,true,false),('Lost',7,0,false,true)
) s(name,n,prob,won,lost)
where c.slug in ('davejoe-interiors','rehab-global-resources')
and not exists(select 1 from public.crm_pipeline_stages x where x.company_id=c.id);
commit;
