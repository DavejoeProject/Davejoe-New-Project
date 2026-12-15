-- Company-wide CRM workflows: originator protection, field capture, visits, referrals, deduplication and verified after-care.
begin;

create or replace function public.crm_stamp_originator()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if tg_op='INSERT' then
    new.created_by := coalesce(new.created_by,auth.uid());
    new.originator_id := coalesce(new.originator_id,auth.uid());
  elsif new.originator_id is distinct from old.originator_id then
    if not public.auth_has_permission_code('crm.attribution.correct',auth.uid())
       or current_setting('app.crm_attribution_correction',true) is distinct from 'approved'
       or nullif(current_setting('app.crm_attribution_reason',true),'') is null
       or nullif(current_setting('app.crm_attribution_evidence',true),'') is null then
      raise exception 'Original source attribution is permanent. An authorised correction requires reason and evidence.'
        using errcode='42501';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists crm_leads_stamp_originator on public.crm_leads;
create trigger crm_leads_stamp_originator before insert or update of originator_id on public.crm_leads
for each row execute function public.crm_stamp_originator();

drop trigger if exists crm_opportunities_stamp_originator on public.crm_opportunities;
create trigger crm_opportunities_stamp_originator before insert or update of originator_id on public.crm_opportunities
for each row execute function public.crm_stamp_originator();

create or replace function public.crm_audit_lead_attribution()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.originator_id is distinct from old.originator_id then
    insert into public.crm_attribution_audit(
      company_id,lead_id,previous_originator_id,new_originator_id,changed_by,reason,evidence_ref,approval_status
    ) values (
      new.company_id,new.id,old.originator_id,new.originator_id,auth.uid(),
      current_setting('app.crm_attribution_reason',true),
      current_setting('app.crm_attribution_evidence',true),'approved'
    );
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_audit_lead_attribution() from public,anon,authenticated;
drop trigger if exists crm_leads_audit_attribution on public.crm_leads;
create trigger crm_leads_audit_attribution after update of originator_id on public.crm_leads
for each row execute function public.crm_audit_lead_attribution();

create or replace function public.crm_register_originator_contribution()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.originator_id is not null then
    if tg_table_name='crm_leads' then
      insert into public.crm_contributors(company_id,lead_id,employee_id,contribution_type,recorded_by,notes)
      values(new.company_id,new.id,new.originator_id,'originator',coalesce(auth.uid(),new.created_by),'Original source stamped at first submission')
      on conflict do nothing;
    elsif tg_table_name='crm_opportunities' then
      insert into public.crm_contributors(company_id,opportunity_id,employee_id,contribution_type,recorded_by,notes)
      values(new.company_id,new.id,new.originator_id,'originator',coalesce(auth.uid(),new.created_by),'Original source carried to opportunity')
      on conflict do nothing;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_register_originator_contribution() from public,anon,authenticated;
drop trigger if exists crm_leads_register_originator on public.crm_leads;
create trigger crm_leads_register_originator after insert on public.crm_leads
for each row execute function public.crm_register_originator_contribution();
drop trigger if exists crm_opportunities_register_originator on public.crm_opportunities;
create trigger crm_opportunities_register_originator after insert on public.crm_opportunities
for each row execute function public.crm_register_originator_contribution();

create or replace function public.crm_detect_duplicate_lead()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
declare v_match record;
begin
  for v_match in
    select l.id,
      case
        when nullif(regexp_replace(coalesce(new.phone,''),'[^0-9]','','g'),'') is not null
          and regexp_replace(coalesce(l.phone,''),'[^0-9]','','g')=regexp_replace(new.phone,'[^0-9]','','g') then 'phone'
        when nullif(lower(trim(coalesce(new.email,''))),'') is not null
          and lower(trim(coalesce(l.email,'')))=lower(trim(new.email)) then 'email'
        when nullif(trim(coalesce(new.organization_name,'')),'') is not null
          and lower(trim(coalesce(l.organization_name,'')))=lower(trim(new.organization_name)) then 'organization'
        when new.account_id is not null and l.account_id=new.account_id then 'account'
        when new.site_id is not null and l.site_id=new.site_id then 'site'
      end as match_type
    from public.crm_leads l
    where l.company_id=new.company_id and l.id<>new.id and l.status<>'duplicate'
      and (
        (nullif(regexp_replace(coalesce(new.phone,''),'[^0-9]','','g'),'') is not null
          and regexp_replace(coalesce(l.phone,''),'[^0-9]','','g')=regexp_replace(new.phone,'[^0-9]','','g'))
        or (nullif(lower(trim(coalesce(new.email,''))),'') is not null and lower(trim(coalesce(l.email,'')))=lower(trim(new.email)))
        or (nullif(trim(coalesce(new.organization_name,'')),'') is not null and lower(trim(coalesce(l.organization_name,'')))=lower(trim(new.organization_name)))
        or (new.account_id is not null and l.account_id=new.account_id)
        or (new.site_id is not null and l.site_id=new.site_id)
      )
    order by l.created_at asc limit 10
  loop
    insert into public.crm_duplicate_reviews(company_id,lead_id,candidate_lead_id,match_type,match_score,matched_on,created_by)
    values(new.company_id,new.id,v_match.id,v_match.match_type,
      case when v_match.match_type in ('phone','email') then 100 else 85 end,
      jsonb_build_object('match_type',v_match.match_type),new.created_by)
    on conflict do nothing;
  end loop;
  return new;
end;
$function$;
revoke all on function public.crm_detect_duplicate_lead() from public,anon,authenticated;
drop trigger if exists crm_leads_detect_duplicates on public.crm_leads;
create trigger crm_leads_detect_duplicates after insert on public.crm_leads
for each row execute function public.crm_detect_duplicate_lead();

create or replace function public.crm_log_assignment_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.assigned_to is distinct from old.assigned_to then
    if tg_table_name='crm_leads' then
      insert into public.crm_assignment_history(company_id,lead_id,previous_assignee,new_assignee,changed_by,reason)
      values(new.company_id,new.id,old.assigned_to,new.assigned_to,auth.uid(),'Lead follow-up owner changed');
    elsif tg_table_name='crm_opportunities' then
      insert into public.crm_assignment_history(company_id,opportunity_id,previous_assignee,new_assignee,changed_by,reason)
      values(new.company_id,new.id,old.assigned_to,new.assigned_to,auth.uid(),'Opportunity owner changed');
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_log_assignment_change() from public,anon,authenticated;
drop trigger if exists crm_leads_assignment_history on public.crm_leads;
create trigger crm_leads_assignment_history after update of assigned_to on public.crm_leads
for each row execute function public.crm_log_assignment_change();
drop trigger if exists crm_opportunities_assignment_history on public.crm_opportunities;
create trigger crm_opportunities_assignment_history after update of assigned_to on public.crm_opportunities
for each row execute function public.crm_log_assignment_change();

create or replace function public.crm_notify_lead_assignment()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.assigned_to is not null and (tg_op='INSERT' or new.assigned_to is distinct from old.assigned_to) then
    insert into public.notifications(
      recipient_user_id,actor_user_id,title,message,notification_type,source_module,severity,
      related_table,related_record_id,action_route,event_key,metadata
    )
    select new.assigned_to,auth.uid(),'CRM lead assigned to you',
      'You are now the follow-up owner for '||coalesce(new.full_name,'a CRM lead')||'.',
      'assignment','crm','normal','crm_leads',new.id,'/my-marketing',
      'crm-lead-assigned:'||new.id::text||':'||new.assigned_to::text,
      jsonb_build_object('company_id',new.company_id,'lead_id',new.id)
    where not exists (
      select 1 from public.notifications n
      where n.recipient_user_id=new.assigned_to
        and n.event_key='crm-lead-assigned:'||new.id::text||':'||new.assigned_to::text
    );
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_notify_lead_assignment() from public,anon,authenticated;
drop trigger if exists crm_leads_notify_assignment on public.crm_leads;
create trigger crm_leads_notify_assignment after insert or update of assigned_to on public.crm_leads
for each row execute function public.crm_notify_lead_assignment();

create or replace function public.crm_notify_task_assignment()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.assigned_to is not null and (
    tg_op='INSERT' or new.assigned_to is distinct from old.assigned_to or new.due_at is distinct from old.due_at
  ) then
    insert into public.notifications(
      recipient_user_id,actor_user_id,title,message,notification_type,source_module,severity,
      related_table,related_record_id,action_route,event_key,metadata
    )
    select new.assigned_to,auth.uid(),'CRM follow-up assigned',
      coalesce(new.title,'A CRM follow-up has been assigned') ||
        case when new.due_at is not null then ' · Due '||to_char(new.due_at at time zone 'Africa/Lagos','DD Mon YYYY HH24:MI') else '' end,
      'assignment','crm','normal','crm_tasks',new.id,'/my-marketing',
      'crm-task-assigned:'||new.id::text||':'||coalesce(new.due_at::text,'none'),
      jsonb_build_object('company_id',new.company_id,'task_id',new.id,'due_at',new.due_at)
    where not exists (
      select 1 from public.notifications n
      where n.recipient_user_id=new.assigned_to
        and n.event_key='crm-task-assigned:'||new.id::text||':'||coalesce(new.due_at::text,'none')
    );
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_notify_task_assignment() from public,anon,authenticated;
drop trigger if exists crm_tasks_notify_assignment on public.crm_tasks;
create trigger crm_tasks_notify_assignment after insert or update of assigned_to,due_at on public.crm_tasks
for each row execute function public.crm_notify_task_assignment();

-- Fast 30–60 second employee capture. A lead, account, contact and optional site share one transaction.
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
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
  v_user uuid:=auth.uid();
  v_account uuid;
  v_contact uuid;
  v_site uuid;
  v_lead uuid;
  v_account_name text;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.crm_marketing_company_access(p_company_id,v_user)
     or not public.auth_has_permission_code('crm.capture',v_user) then
    raise exception 'You are not authorised to capture marketing leads for this company' using errcode='42501';
  end if;
  if nullif(trim(coalesce(p_full_name,'')),'') is null then raise exception 'Contact name is required'; end if;

  v_account_name:=coalesce(nullif(trim(p_account_name),''),nullif(trim(p_organization_name),''),trim(p_full_name));

  if p_existing_account_id is not null then
    select a.id into v_account
    from public.crm_accounts a
    where a.id=p_existing_account_id and a.company_id=p_company_id
      and a.merged_into_account_id is null;
    if v_account is null then raise exception 'Selected customer account is not available to your user'; end if;
  else
    select a.id into v_account
    from public.crm_accounts a
    where a.company_id=p_company_id
      and lower(trim(a.name))=lower(trim(v_account_name))
      and a.merged_into_account_id is null
      and (a.originator_id=v_user or a.owner_id=v_user or public.auth_has_permission_code('crm.view',v_user))
    order by a.created_at asc limit 1;
  end if;

  if v_account is null then
    insert into public.crm_accounts(company_id,name,account_type,customer_segment,relationship_status,area,city,address,originator_id,owner_id,created_by)
    values(p_company_id,v_account_name,
      case when nullif(trim(coalesce(p_organization_name,'')),'') is not null then 'organization' else 'individual' end,
      coalesce(nullif(trim(p_customer_segment),''),'other'),'prospect',
      nullif(trim(p_area),''),nullif(trim(p_city),''),nullif(trim(p_site_address),''),v_user,v_user,v_user)
    returning id into v_account;
  else
    update public.crm_accounts
    set area=coalesce(area,nullif(trim(p_area),'')),
        city=coalesce(city,nullif(trim(p_city),'')),
        address=coalesce(address,nullif(trim(p_site_address),'')),
        last_contact_at=now(),updated_at=now()
    where id=v_account and company_id=p_company_id;
  end if;

  select c.id into v_contact
  from public.crm_contacts c
  where c.company_id=p_company_id and c.account_id=v_account
    and (
      (nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'') is not null
        and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=regexp_replace(p_phone,'[^0-9]','','g'))
      or (nullif(lower(trim(coalesce(p_email,''))),'') is not null and lower(trim(coalesce(c.email,'')))=lower(trim(p_email)))
    )
  order by c.created_at asc limit 1;

  if v_contact is null then
    insert into public.crm_contacts(company_id,account_id,full_name,job_title,phone,alternate_phone,email,
      preferred_contact_method,marketing_opt_in,consent_recorded_at,originator_id,created_by)
    values(p_company_id,v_account,trim(p_full_name),nullif(trim(p_job_title),''),nullif(trim(p_phone),''),
      nullif(trim(p_alternate_phone),''),nullif(lower(trim(p_email)),''),p_preferred_contact_method,
      coalesce(p_marketing_opt_in,false),case when p_marketing_opt_in then now() else null end,v_user,v_user)
    returning id into v_contact;
  else
    update public.crm_contacts
    set full_name=case when nullif(trim(full_name),'') is null then trim(p_full_name) else full_name end,
        job_title=coalesce(job_title,nullif(trim(p_job_title),'')),
        alternate_phone=coalesce(alternate_phone,nullif(trim(p_alternate_phone),'')),
        preferred_contact_method=coalesce(preferred_contact_method,p_preferred_contact_method),
        marketing_opt_in=marketing_opt_in or coalesce(p_marketing_opt_in,false),
        consent_recorded_at=case when marketing_opt_in or p_marketing_opt_in then coalesce(consent_recorded_at,now()) else consent_recorded_at end,
        updated_at=now()
    where id=v_contact and company_id=p_company_id;
  end if;

  if nullif(trim(coalesce(p_site_name,'')),'') is not null then
    select s.id into v_site from public.crm_sites s
    where s.company_id=p_company_id and s.account_id=v_account
      and lower(trim(s.name))=lower(trim(p_site_name))
      and lower(coalesce(s.area,''))=lower(coalesce(p_area,''))
    order by s.created_at asc limit 1;
    if v_site is null then
      insert into public.crm_sites(company_id,account_id,name,area,city,address,primary_contact_id,originator_id,created_by)
      values(p_company_id,v_account,trim(p_site_name),nullif(trim(p_area),''),nullif(trim(p_city),''),
        nullif(trim(p_site_address),''),v_contact,v_user,v_user)
      returning id into v_site;
    else
      update public.crm_sites set primary_contact_id=coalesce(primary_contact_id,v_contact),
        address=coalesce(address,nullif(trim(p_site_address),'')),city=coalesce(city,nullif(trim(p_city),'')),updated_at=now()
      where id=v_site and company_id=p_company_id;
    end if;
  end if;

  insert into public.crm_leads(company_id,full_name,organization_name,email,phone,alternate_phone,job_title,status,
    interest_description,currency,account_id,contact_id,site_id,source_channel,originator_id,created_by)
  values(p_company_id,trim(p_full_name),nullif(trim(p_organization_name),''),nullif(lower(trim(p_email)),''),
    nullif(trim(p_phone),''),nullif(trim(p_alternate_phone),''),nullif(trim(p_job_title),''),'new',
    nullif(trim(p_interest_description),''),'NGN',v_account,v_contact,v_site,
    coalesce(nullif(trim(p_source_channel),''),'other'),v_user,v_user)
  returning id into v_lead;

  return v_lead;
end;
$function$;
revoke all on function public.crm_capture_marketing_lead(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,uuid) from public,anon;
grant execute on function public.crm_capture_marketing_lead(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,uuid) to authenticated;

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
  p_follow_up_due_at timestamptz default null
)
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
  v_user uuid:=auth.uid();
  v_account uuid:=p_account_id;
  v_site uuid:=p_site_id;
  v_contact uuid:=p_contact_id;
  v_related_account uuid;
  v_visit uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.crm_marketing_company_access(p_company_id,v_user)
     or not public.auth_has_permission_code('crm.capture',v_user) then
    raise exception 'You are not authorised to record visits for this company' using errcode='42501';
  end if;
  if p_visit_at is null then raise exception 'Visit date and time are required'; end if;

  if v_contact is not null then
    select c.account_id into v_related_account from public.crm_contacts c
    where c.id=v_contact and c.company_id=p_company_id;
    if v_related_account is null then raise exception 'Selected contact is not available to your user'; end if;
    if v_account is not null and v_account<>v_related_account then raise exception 'Selected contact belongs to a different account'; end if;
    v_account:=coalesce(v_account,v_related_account);
  end if;
  if v_site is not null then
    select s.account_id into v_related_account from public.crm_sites s
    where s.id=v_site and s.company_id=p_company_id;
    if v_related_account is null then raise exception 'Selected site is not available to your user'; end if;
    if v_account is not null and v_account<>v_related_account then raise exception 'Selected site belongs to a different account'; end if;
    v_account:=coalesce(v_account,v_related_account);
  end if;
  if v_account is not null and not exists(
    select 1 from public.crm_accounts a where a.id=v_account and a.company_id=p_company_id
  ) then raise exception 'Selected customer account is not available to your user'; end if;
  if p_lead_id is not null and not exists(
    select 1 from public.crm_leads l where l.id=p_lead_id and l.company_id=p_company_id
  ) then raise exception 'Selected lead is not available to your user'; end if;
  if p_opportunity_id is not null and not exists(
    select 1 from public.crm_opportunities o where o.id=p_opportunity_id and o.company_id=p_company_id
  ) then raise exception 'Selected opportunity is not available to your user'; end if;

  if coalesce(p_follow_up_required,false) and p_follow_up_due_at is null then
    raise exception 'A due date is required when a field visit needs follow-up';
  end if;

  if v_account is null then
    select a.id into v_account
    from public.crm_accounts a
    where a.company_id=p_company_id
      and lower(trim(a.name))=lower(trim(coalesce(nullif(p_account_name,''),nullif(p_contact_name,''),'Field Visit Prospect')))
      and a.merged_into_account_id is null
      and (a.originator_id=v_user or a.owner_id=v_user or public.auth_has_permission_code('crm.view',v_user))
    order by a.created_at asc limit 1;
    if v_account is null then
      insert into public.crm_accounts(company_id,name,account_type,relationship_status,area,city,address,originator_id,owner_id,created_by)
      values(p_company_id,coalesce(nullif(trim(p_account_name),''),nullif(trim(p_contact_name),''),'Field Visit Prospect'),
        case when nullif(trim(p_account_name),'') is not null then 'organization' else 'individual' end,
        'prospect',nullif(trim(p_area),''),nullif(trim(p_city),''),nullif(trim(p_site_address),''),v_user,v_user,v_user)
      returning id into v_account;
    end if;
  end if;

  if v_contact is null and nullif(trim(coalesce(p_contact_name,'')),'') is not null then
    select c.id into v_contact
    from public.crm_contacts c
    where c.company_id=p_company_id and c.account_id=v_account
      and (
       (nullif(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),'') is not null
         and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=regexp_replace(p_phone,'[^0-9]','','g'))
       or (nullif(lower(trim(coalesce(p_email,''))),'') is not null and lower(trim(coalesce(c.email,'')))=lower(trim(p_email)))
       or (lower(trim(c.full_name))=lower(trim(p_contact_name)) and coalesce(c.job_title,'')=coalesce(p_contact_title,''))
      )
    order by c.created_at asc limit 1;
    if v_contact is null then
      insert into public.crm_contacts(company_id,account_id,full_name,job_title,phone,email,originator_id,created_by)
      values(p_company_id,v_account,trim(p_contact_name),nullif(trim(p_contact_title),''),nullif(trim(p_phone),''),
        nullif(lower(trim(p_email)),''),v_user,v_user)
      returning id into v_contact;
    end if;
  end if;
  update public.crm_accounts set last_contact_at=p_visit_at,updated_at=now()
  where id=v_account and company_id=p_company_id;

  if v_site is null and nullif(trim(coalesce(p_site_name,'')),'') is not null then
    select s.id into v_site from public.crm_sites s
    where s.company_id=p_company_id and s.account_id=v_account
      and lower(trim(s.name))=lower(trim(p_site_name))
      and lower(coalesce(s.area,''))=lower(coalesce(p_area,''))
    order by s.created_at asc limit 1;
    if v_site is null then
      insert into public.crm_sites(company_id,account_id,name,area,city,address,primary_contact_id,originator_id,created_by)
      values(p_company_id,v_account,trim(p_site_name),nullif(trim(p_area),''),nullif(trim(p_city),''),
        nullif(trim(p_site_address),''),v_contact,v_user,v_user)
      returning id into v_site;
    end if;
  end if;

  insert into public.crm_visits(company_id,account_id,site_id,contact_id,lead_id,opportunity_id,employee_id,
    visit_at,channel,outcome,notes,promised_item,follow_up_required,follow_up_due_at,created_by)
  values(p_company_id,v_account,v_site,v_contact,p_lead_id,p_opportunity_id,v_user,p_visit_at,
    coalesce(nullif(trim(p_channel),''),'cold_visit'),nullif(trim(p_outcome),''),nullif(trim(p_notes),''),
    nullif(trim(p_promised_item),''),coalesce(p_follow_up_required,false),p_follow_up_due_at,v_user)
  returning id into v_visit;

  insert into public.crm_activities(company_id,lead_id,opportunity_id,account_id,site_id,employee_id,
    activity_type,subject,details,occurred_at,created_by,outcome)
  values(p_company_id,p_lead_id,p_opportunity_id,v_account,v_site,v_user,'site_visit',
    coalesce(nullif(trim(p_site_name),''),'Field visit'),nullif(trim(p_notes),''),p_visit_at,v_user,nullif(trim(p_outcome),''));

  if p_follow_up_required and p_follow_up_due_at is not null then
    insert into public.crm_tasks(company_id,lead_id,opportunity_id,account_id,contact_id,title,description,
      due_at,priority,status,assigned_to,created_by,task_type)
    values(p_company_id,p_lead_id,p_opportunity_id,v_account,v_contact,'Follow up after field visit',
      coalesce(nullif(trim(p_promised_item),''),nullif(trim(p_outcome),''),'Complete the promised next action'),
      p_follow_up_due_at,'normal','open',v_user,v_user,'follow_up');
  end if;

  return v_visit;
end;
$function$;
revoke all on function public.crm_record_field_visit(uuid,timestamptz,text,uuid,text,uuid,text,text,text,text,uuid,text,text,text,text,uuid,uuid,text,text,text,boolean,timestamptz) from public,anon;
grant execute on function public.crm_record_field_visit(uuid,timestamptz,text,uuid,text,uuid,text,text,text,text,uuid,text,text,text,text,uuid,uuid,text,text,text,boolean,timestamptz) to authenticated;

create or replace function public.crm_create_marketing_followup(
  p_company_id uuid,p_title text,p_due_at timestamptz,p_priority text default 'normal',
  p_account_id uuid default null,p_contact_id uuid default null,p_lead_id uuid default null,
  p_opportunity_id uuid default null,p_description text default null
)
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_task uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.crm_marketing_company_access(p_company_id,v_user)
    or not public.auth_has_permission_code('crm.capture',v_user) then
    raise exception 'You are not authorised to create follow-ups for this company' using errcode='42501';
  end if;
  if nullif(trim(coalesce(p_title,'')),'') is null or p_due_at is null then
    raise exception 'A follow-up title and due date are required';
  end if;
  if (p_lead_id is not null and p_opportunity_id is not null) then
    raise exception 'Link a follow-up to a lead or an opportunity, not both';
  end if;
  if p_account_id is not null and not exists(select 1 from public.crm_accounts a where a.id=p_account_id and a.company_id=p_company_id) then
    raise exception 'Selected customer account is not available to your user';
  end if;
  if p_contact_id is not null and not exists(select 1 from public.crm_contacts c where c.id=p_contact_id and c.company_id=p_company_id and (p_account_id is null or c.account_id=p_account_id)) then
    raise exception 'Selected contact is not available to your user';
  end if;
  if p_lead_id is not null and not exists(select 1 from public.crm_leads l where l.id=p_lead_id and l.company_id=p_company_id) then
    raise exception 'Selected lead is not available to your user';
  end if;
  if p_opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.id=p_opportunity_id and o.company_id=p_company_id) then
    raise exception 'Selected opportunity is not available to your user';
  end if;
  insert into public.crm_tasks(company_id,title,description,due_at,priority,status,assigned_to,created_by,
    account_id,contact_id,lead_id,opportunity_id,task_type)
  values(p_company_id,trim(p_title),nullif(trim(p_description),''),p_due_at,coalesce(p_priority,'normal'),
    'open',v_user,v_user,p_account_id,p_contact_id,p_lead_id,p_opportunity_id,'follow_up')
  returning id into v_task;
  return v_task;
end;
$function$;
revoke all on function public.crm_create_marketing_followup(uuid,text,timestamptz,text,uuid,uuid,uuid,uuid,text) from public,anon;
grant execute on function public.crm_create_marketing_followup(uuid,text,timestamptz,text,uuid,uuid,uuid,uuid,text) to authenticated;

create or replace function public.crm_submit_cross_company_referral(
  p_source_company_id uuid,p_target_company_slug text,p_customer_name text,
  p_organization_name text default null,p_phone text default null,p_email text default null,
  p_interest_description text default null,p_source_lead_id uuid default null,p_source_opportunity_id uuid default null
)
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_target uuid; v_referral uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.crm_marketing_company_access(p_source_company_id,v_user)
    or not public.auth_has_permission_code('crm.capture',v_user) then
    raise exception 'You are not authorised to submit referrals from this company' using errcode='42501';
  end if;
  if (p_source_lead_id is null)=(p_source_opportunity_id is null) then
    raise exception 'Select exactly one source lead or source opportunity';
  end if;
  if p_source_lead_id is not null and not exists(
    select 1 from public.crm_leads l where l.id=p_source_lead_id and l.company_id=p_source_company_id
  ) then raise exception 'The source lead is not available to your user'; end if;
  if p_source_opportunity_id is not null and not exists(
    select 1 from public.crm_opportunities o where o.id=p_source_opportunity_id and o.company_id=p_source_company_id
  ) then raise exception 'The source opportunity is not available to your user'; end if;
  if nullif(trim(coalesce(p_customer_name,'')),'') is null then raise exception 'Customer name is required'; end if;
  select c.id into v_target from public.companies c
  where c.is_active=true and c.slug=lower(trim(p_target_company_slug))
    and c.slug in ('davejoe-interiors','rehab-global-resources') limit 1;
  if v_target is null or v_target=p_source_company_id then raise exception 'Select the other active company'; end if;
  insert into public.crm_cross_company_referrals(source_company_id,target_company_id,source_lead_id,
    source_opportunity_id,originator_id,customer_name,organization_name,phone,email,interest_description)
  values(p_source_company_id,v_target,p_source_lead_id,p_source_opportunity_id,v_user,trim(p_customer_name),
    nullif(trim(p_organization_name),''),nullif(trim(p_phone),''),nullif(lower(trim(p_email)),''),nullif(trim(p_interest_description),''))
  returning id into v_referral;
  return v_referral;
end;
$function$;
revoke all on function public.crm_submit_cross_company_referral(uuid,text,text,text,text,text,text,uuid,uuid) from public,anon;
grant execute on function public.crm_submit_cross_company_referral(uuid,text,text,text,text,text,text,uuid,uuid) to authenticated;

-- Managers may accept a referral on behalf of another employee while preserving the original originator.
drop policy if exists crm_accounts_insert on public.crm_accounts;
create policy crm_accounts_insert on public.crm_accounts for insert to authenticated
with check (
 public.crm_marketing_company_access(company_id,auth.uid())
 and created_by=auth.uid()
 and (
   (public.auth_has_permission_code('crm.capture',auth.uid()) and originator_id=auth.uid())
   or public.auth_has_permission_code('crm.cross_company.manage',auth.uid())
 )
);
drop policy if exists crm_contacts_insert on public.crm_contacts;
create policy crm_contacts_insert on public.crm_contacts for insert to authenticated
with check (
 public.crm_marketing_company_access(company_id,auth.uid())
 and created_by=auth.uid()
 and exists(select 1 from public.crm_accounts a
   where a.id=crm_contacts.account_id and a.company_id=crm_contacts.company_id
     and (a.originator_id=auth.uid() or a.owner_id=auth.uid()
       or public.auth_has_permission_code('crm.view',auth.uid())
       or public.auth_has_permission_code('crm.cross_company.manage',auth.uid())))
 and (
   (public.auth_has_permission_code('crm.capture',auth.uid()) and originator_id=auth.uid())
   or public.auth_has_permission_code('crm.cross_company.manage',auth.uid())
 );

create or replace function public.crm_accept_cross_company_referral(p_referral_id uuid,p_assigned_to uuid default null)
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
  v_user uuid:=auth.uid();
  v_ref public.crm_cross_company_referrals%rowtype;
  v_lead uuid;
  v_account uuid;
  v_contact uuid;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_ref from public.crm_cross_company_referrals where id=p_referral_id for update;
  if not found or not public.crm_marketing_company_access(v_ref.target_company_id,v_user)
    or not public.auth_has_permission_code('crm.cross_company.manage',v_user) then
    raise exception 'Referral not found or destination-company permission denied' using errcode='42501';
  end if;
  if v_ref.status<>'pending' then raise exception 'Referral has already been reviewed'; end if;
  if p_assigned_to is null or not exists (
    select 1 from public.crm_get_marketing_members(v_ref.target_company_id) m where m.user_id=p_assigned_to
  ) then
    raise exception 'Select an active employee in the destination company as the follow-up owner';
  end if;

  insert into public.crm_accounts(company_id,name,account_type,relationship_status,originator_id,owner_id,created_by)
  values(v_ref.target_company_id,coalesce(nullif(v_ref.organization_name,''),v_ref.customer_name),
    case when v_ref.organization_name is not null then 'organization' else 'individual' end,
    'prospect',v_ref.originator_id,p_assigned_to,v_user)
  returning id into v_account;

  insert into public.crm_contacts(company_id,account_id,full_name,phone,email,originator_id,created_by)
  values(v_ref.target_company_id,v_account,v_ref.customer_name,v_ref.phone,v_ref.email,v_ref.originator_id,v_user)
  returning id into v_contact;

  insert into public.crm_leads(company_id,full_name,organization_name,phone,email,account_id,contact_id,
    source_channel,status,assigned_to,interest_description,originator_id,created_by)
  values(v_ref.target_company_id,v_ref.customer_name,v_ref.organization_name,v_ref.phone,v_ref.email,
    v_account,v_contact,'referral','new',p_assigned_to,v_ref.interest_description,v_ref.originator_id,v_user)
  returning id into v_lead;

  update public.crm_cross_company_referrals set status='accepted',target_lead_id=v_lead,reviewed_by=v_user,reviewed_at=now()
  where id=p_referral_id;
  return v_lead;
end;
$function$;
revoke all on function public.crm_accept_cross_company_referral(uuid,uuid) from public,anon;
grant execute on function public.crm_accept_cross_company_referral(uuid,uuid) to authenticated;

create or replace function public.crm_resolve_duplicate(p_review_id uuid,p_decision text,p_reason text)
returns void language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_review public.crm_duplicate_reviews%rowtype; v_primary uuid; v_duplicate uuid; v_primary_account uuid; v_duplicate_account uuid;
begin
  if v_user is null or not public.auth_has_permission_code('crm.duplicates.review',v_user) then
    raise exception 'CRM duplicate-review permission is required' using errcode='42501';
  end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'A review reason is required'; end if;
  select * into v_review from public.crm_duplicate_reviews where id=p_review_id for update;
  if not found or not public.crm_marketing_company_access(v_review.company_id,v_user) then
    raise exception 'Duplicate review not found or not authorised';
  end if;
  if p_decision in ('not_duplicate','dismiss','dismissed') then
    update public.crm_duplicate_reviews
    set status=case when p_decision='not_duplicate' then 'not_duplicate' else 'dismissed' end,
        review_reason=trim(p_reason),reviewed_by=v_user,reviewed_at=now()
    where id=p_review_id;
    return;
  end if;
  if p_decision<>'merge' then raise exception 'Decision must be merge, not_duplicate or dismiss'; end if;

  v_primary:=v_review.candidate_lead_id;
  v_duplicate:=v_review.lead_id;
  select account_id into v_primary_account from public.crm_leads where id=v_primary and company_id=v_review.company_id;
  select account_id into v_duplicate_account from public.crm_leads where id=v_duplicate and company_id=v_review.company_id;

  if v_primary_account is null and v_duplicate_account is not null then
    v_primary_account:=v_duplicate_account;
    update public.crm_leads set account_id=v_primary_account where id=v_primary and company_id=v_review.company_id;
    v_duplicate_account:=null;
  elsif v_primary_account is not null and v_duplicate_account is not null and v_primary_account<>v_duplicate_account then
    update public.crm_contacts set account_id=v_primary_account,updated_at=now()
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_sites set account_id=v_primary_account,updated_at=now()
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_leads set account_id=v_primary_account where id=v_duplicate and company_id=v_review.company_id;
    update public.crm_accounts set merged_into_account_id=v_primary_account,relationship_status='inactive',updated_at=now()
      where id=v_duplicate_account and company_id=v_review.company_id;
    update public.crm_leads set account_id=v_primary_account,updated_at=now()
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_opportunities set account_id=v_primary_account
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_tasks set account_id=v_primary_account
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_activities set account_id=v_primary_account
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_visits set account_id=v_primary_account
      where company_id=v_review.company_id and account_id=v_duplicate_account;
    update public.crm_customer_care set account_id=v_primary_account
      where company_id=v_review.company_id and account_id=v_duplicate_account;
  end if;

  update public.crm_leads primary_lead
    set account_id=coalesce(primary_lead.account_id,v_primary_account),
        contact_id=coalesce(primary_lead.contact_id,duplicate_lead.contact_id),
        site_id=coalesce(primary_lead.site_id,duplicate_lead.site_id),
        updated_at=now()
  from public.crm_leads duplicate_lead
  where primary_lead.id=v_primary and primary_lead.company_id=v_review.company_id
    and duplicate_lead.id=v_duplicate and duplicate_lead.company_id=v_review.company_id;

  if exists(select 1 from public.crm_opportunities a join public.crm_opportunities b
    on a.company_id=b.company_id and a.id<>b.id
    where a.company_id=v_review.company_id and a.lead_id=v_primary and b.lead_id=v_duplicate) then
    raise exception 'Both leads already have opportunities. Resolve their deals separately before merging.';
  end if;
  update public.crm_opportunities set lead_id=v_primary,
    account_id=coalesce(account_id,v_primary_account) where company_id=v_review.company_id and lead_id=v_duplicate;
  update public.crm_tasks set lead_id=v_primary,
    account_id=coalesce(account_id,v_primary_account) where company_id=v_review.company_id and lead_id=v_duplicate;
  update public.crm_activities set lead_id=v_primary,
    account_id=coalesce(account_id,v_primary_account) where company_id=v_review.company_id and lead_id=v_duplicate;
  update public.crm_visits set lead_id=v_primary,
    account_id=coalesce(account_id,v_primary_account) where company_id=v_review.company_id and lead_id=v_duplicate;
  update public.crm_customer_care set account_id=coalesce(account_id,v_primary_account)
    where company_id=v_review.company_id and account_id=v_duplicate_account;
  update public.crm_contributors set lead_id=v_primary where company_id=v_review.company_id and lead_id=v_duplicate;
  update public.crm_leads set status='duplicate',duplicate_of=v_primary,updated_at=now()
    where id=v_duplicate and company_id=v_review.company_id;
  update public.crm_duplicate_reviews set status='merged',review_reason=trim(p_reason),reviewed_by=v_user,reviewed_at=now()
    where id=p_review_id;
end;
$function$;
revoke all on function public.crm_resolve_duplicate(uuid,text,text) from public,anon;
grant execute on function public.crm_resolve_duplicate(uuid,text,text) to authenticated;

create or replace function public.crm_correct_lead_attribution(
 p_lead_id uuid,p_new_originator_id uuid,p_reason text,p_evidence_ref text
)
returns void language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_company uuid;
begin
 if v_user is null or not public.auth_has_permission_code('crm.attribution.correct',v_user) then
   raise exception 'CRM attribution-correction permission is required' using errcode='42501';
 end if;
 if nullif(trim(coalesce(p_reason,'')),'') is null or nullif(trim(coalesce(p_evidence_ref,'')),'') is null then
   raise exception 'A reason and evidence reference are required';
 end if;
 if not public.auth_is_active(p_new_originator_id) then raise exception 'New originator must be an active user'; end if;
 select company_id into v_company from public.crm_leads where id=p_lead_id;
 if v_company is null or not exists(select 1 from public.crm_get_marketing_members(v_company) m where m.user_id=p_new_originator_id) then
   raise exception 'The corrected originator must be an active employee of the same company';
 end if;
 if v_company is null or not public.crm_marketing_company_access(v_company,v_user) then raise exception 'Lead not found'; end if;
 perform set_config('app.crm_attribution_correction','approved',true);
 perform set_config('app.crm_attribution_reason',trim(p_reason),true);
 perform set_config('app.crm_attribution_evidence',trim(p_evidence_ref),true);
 update public.crm_leads set originator_id=p_new_originator_id,updated_at=now() where id=p_lead_id and company_id=v_company;
 perform set_config('app.crm_attribution_correction','',true);
 perform set_config('app.crm_attribution_reason','',true);
 perform set_config('app.crm_attribution_evidence','',true);
end;
$function$;
revoke all on function public.crm_correct_lead_attribution(uuid,uuid,text,text) from public,anon;
grant execute on function public.crm_correct_lead_attribution(uuid,uuid,text,text) to authenticated;

create or replace function public.crm_verify_business_link(p_business_link_id uuid,p_decision text,p_reason text default null)
returns void language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_link public.crm_business_links%rowtype; v_project_company uuid; v_quote record; v_business_unit text;
begin
 if v_user is null or not public.auth_has_permission_code('crm.transactions.verify',v_user) then
   raise exception 'CRM transaction-verification permission is required' using errcode='42501';
 end if;
 if p_decision not in ('verified','rejected','cancelled') then raise exception 'Invalid verification decision'; end if;
 if p_decision<>'verified' and nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'A reason is required'; end if;
 select * into v_link from public.crm_business_links where id=p_business_link_id for update;
 if not found or not public.crm_marketing_company_access(v_link.company_id,v_user) then raise exception 'Business handoff not found'; end if;
 if p_decision='verified' then
   if v_link.handoff_type in ('davejoe_project','internal_supply') then
     select company_id into v_project_company from public.projects where id=v_link.project_id;
     if v_project_company is distinct from v_link.company_id then raise exception 'The linked project does not belong to this company'; end if;
   elsif v_link.handoff_type='davejoe_quotation' then
     select p.company_id,q.status,q.document_type into v_quote
     from public.client_quotations_contracts q join public.projects p on p.id=q.project_id
     where q.id=v_link.quotation_contract_id;
     if not found or v_quote.company_id is distinct from v_link.company_id
       or lower(coalesce(v_quote.status,'')) not in ('accepted','signed','approved') then
       raise exception 'Only an accepted quotation/contract linked to a company project can be verified';
     end if;
   elsif v_link.handoff_type='rehab_inventory_sale' then
     select business_unit into v_business_unit from public.inventory_sales where id=v_link.inventory_sale_id;
     if not found or lower(coalesce(v_business_unit,'')) not like '%rehab%' then
       raise exception 'The linked sales record is not identified as a Rehab sale';
     end if;
   end if;
 end if;
 update public.crm_business_links set verification_status=p_decision,verified_by=v_user,
   verified_at=case when p_decision='verified' then now() else null end,verification_note=nullif(trim(p_reason),'')
 where id=p_business_link_id;
end;
$function$;
revoke all on function public.crm_verify_business_link(uuid,text,text) from public,anon;
grant execute on function public.crm_verify_business_link(uuid,text,text) to authenticated;

create or replace function public.crm_create_aftercare_on_verified_handoff()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
declare v_op public.crm_opportunities%rowtype; v_owner uuid; v_care uuid; v_linked_client uuid; v_customer_name text; v_customer_phone text;
begin
 if new.verification_status='verified' and old.verification_status is distinct from 'verified'
    and new.handoff_type<>'internal_supply' then
   select * into v_op from public.crm_opportunities where id=new.opportunity_id and company_id=new.company_id;
   if not found then return new; end if;
   v_owner:=coalesce(v_op.assigned_to,v_op.originator_id,v_op.created_by);
   if new.project_id is not null then
     select p.client_id into v_linked_client
     from public.projects p where p.id=new.project_id and p.company_id=new.company_id;
   elsif new.quotation_contract_id is not null then
     select p.client_id into v_linked_client
     from public.client_quotations_contracts q
     join public.projects p on p.id=q.project_id
     where q.id=new.quotation_contract_id and p.company_id=new.company_id;
   elsif new.inventory_sale_id is not null then
     select s.customer_name,s.customer_phone into v_customer_name,v_customer_phone
     from public.inventory_sales s where s.id=new.inventory_sale_id;
     select c.id into v_linked_client
     from public.clients c
     where c.company_id=new.company_id
       and lower(trim(coalesce(c.name,'')))=lower(trim(coalesce(v_customer_name,'')))
       and (v_customer_phone is null or regexp_replace(coalesce(c.phone,''),'[^0-9]','','g')=regexp_replace(v_customer_phone,'[^0-9]','','g'))
     order by c.created_at asc limit 1;
   end if;
   insert into public.crm_customer_care(company_id,business_link_id,account_id,project_id,inventory_sale_id,
     care_type,subject,description,owner_id,due_at,created_by)
   values(new.company_id,new.id,v_op.account_id,new.project_id,new.inventory_sale_id,'after_sales',
     'Post-transaction customer care',
     'Confirm satisfaction, check service/product issues and record repeat needs or referrals.',
     v_owner,now()+interval '3 days',new.verified_by)
   on conflict (business_link_id) do nothing returning id into v_care;
   if v_care is not null then
     insert into public.crm_tasks(company_id,opportunity_id,account_id,title,description,due_at,priority,status,
       assigned_to,created_by,task_type,customer_care_id)
     values(new.company_id,new.opportunity_id,v_op.account_id,'Customer-care call after verified transaction',
       'Check satisfaction and capture after-sales issues, repeat needs or referrals.',
       now()+interval '3 days','normal','open',v_owner,new.verified_by,'after_sales',v_care);
     if v_op.account_id is not null then
       update public.crm_accounts set relationship_status=case
         when relationship_status='prospect' then 'first_time_customer' else 'active_repeat' end,
         linked_client_id=coalesce(linked_client_id,v_linked_client),
         last_contact_at=now(),updated_at=now()
       where id=v_op.account_id and company_id=new.company_id;
     end if;
   end if;
 end if;
 return new;
end;
$function$;
revoke all on function public.crm_create_aftercare_on_verified_handoff() from public,anon,authenticated;
drop trigger if exists crm_business_links_create_aftercare on public.crm_business_links;
create trigger crm_business_links_create_aftercare after update of verification_status on public.crm_business_links
for each row execute function public.crm_create_aftercare_on_verified_handoff();

-- Atomic lead conversion carries the original account/site and original employee into the opportunity.
create or replace function public.crm_convert_lead_to_opportunity(p_company_id uuid,p_lead_id uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
 v_user uuid:=auth.uid(); v_lead public.crm_leads%rowtype; v_opportunity uuid; v_stage uuid; v_probability numeric(5,2);
begin
 if v_user is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if not public.crm_marketing_company_access(p_company_id,v_user) then raise exception 'Company access denied' using errcode='42501'; end if;
 if not public.auth_has_permission_code('crm.view',v_user)
   or not public.auth_has_permission_code('crm.leads.manage',v_user)
   or not public.auth_has_permission_code('crm.opportunities.manage',v_user) then
   raise exception 'CRM lead and opportunity permissions are required' using errcode='42501';
 end if;
 select * into v_lead from public.crm_leads where id=p_lead_id and company_id=p_company_id for update;
 if not found then raise exception 'Lead not found in the selected company' using errcode='P0002'; end if;
 select id into v_opportunity from public.crm_opportunities where company_id=p_company_id and lead_id=p_lead_id limit 1;
 if v_opportunity is null then
   select id,probability into v_stage,v_probability from public.crm_pipeline_stages
   where company_id=p_company_id and is_active=true and not is_won and not is_lost order by stage_order limit 1;
   if v_stage is null then raise exception 'No active open pipeline stage is configured'; end if;
   insert into public.crm_opportunities(company_id,title,lead_id,stage_id,amount,currency,probability,
     expected_close_date,assigned_to,description,created_by,account_id,site_id,originator_id,source_channel)
   values(p_company_id,
     case when nullif(trim(v_lead.organization_name),'') is not null then trim(v_lead.organization_name)||' — '||v_lead.full_name else v_lead.full_name end,
     v_lead.id,v_stage,v_lead.estimated_value,coalesce(nullif(trim(v_lead.currency),''),'NGN'),v_probability,
     v_lead.expected_close_date,v_lead.assigned_to,v_lead.interest_description,v_user,
     v_lead.account_id,v_lead.site_id,coalesce(v_lead.originator_id,v_lead.created_by),v_lead.source_channel)
   on conflict (company_id,lead_id) where lead_id is not null do nothing returning id into v_opportunity;
   if v_opportunity is null then
     select id into v_opportunity from public.crm_opportunities where company_id=p_company_id and lead_id=p_lead_id limit 1;
   end if;
   if v_opportunity is null then raise exception 'Opportunity creation did not return a record'; end if;
 end if;
 update public.crm_leads set status='converted',updated_at=now() where id=p_lead_id and company_id=p_company_id and status<>'converted';
 return v_opportunity;
end;
$function$;
revoke all on function public.crm_convert_lead_to_opportunity(uuid,uuid) from public,anon;
grant execute on function public.crm_convert_lead_to_opportunity(uuid,uuid) to authenticated;

-- Management reporting uses the caller's RLS permissions on the underlying CRM tables.
create or replace view public.crm_employee_scorecards
with (security_invoker=true) as
with staff as (
 select company_id,originator_id as employee_id from public.crm_leads where originator_id is not null
 union select company_id,employee_id from public.crm_visits
 union select company_id,employee_id from public.crm_contributors
 union select company_id,assigned_to from public.crm_tasks where assigned_to is not null
)
select s.company_id,s.employee_id,
 (select count(*) from public.crm_visits v where v.company_id=s.company_id and v.employee_id=s.employee_id) as visits_logged,
 (select count(distinct v.site_id) from public.crm_visits v where v.company_id=s.company_id and v.employee_id=s.employee_id and v.site_id is not null) as unique_sites_visited,
 (select count(*) from public.crm_leads l where l.company_id=s.company_id and l.originator_id=s.employee_id) as leads_originated,
 (select count(*) from public.crm_leads l where l.company_id=s.company_id and l.originator_id=s.employee_id and l.status='qualified') as leads_qualified,
 (select count(*) from public.crm_tasks t where t.company_id=s.company_id and t.assigned_to=s.employee_id and t.status='completed') as followups_completed,
 (select count(*) from public.crm_business_links b join public.crm_opportunities o on o.id=b.opportunity_id and o.company_id=b.company_id
  where b.company_id=s.company_id and b.verification_status='verified' and b.handoff_type<>'internal_supply'
    and coalesce(o.originator_id,o.created_by)=s.employee_id) as verified_transactions_sourced,
 (select count(*) from public.crm_contributors c where c.company_id=s.company_id and c.employee_id=s.employee_id
   and c.contribution_type<>'originator') as additional_contributions
from staff s;
grant select on public.crm_employee_scorecards to authenticated;

create or replace view public.crm_daily_visit_summary
with (security_invoker=true) as
select v.company_id,v.employee_id,(v.visit_at at time zone 'Africa/Lagos')::date as visit_date,
 coalesce(s.area,'') as area,
 count(*) as visits_completed,count(distinct v.site_id) as unique_sites,
 count(distinct v.contact_id) as people_met,
 count(*) filter(where v.follow_up_required) as followups_requested
from public.crm_visits v
left join public.crm_sites s on s.id=v.site_id and s.company_id=v.company_id
group by v.company_id,v.employee_id,(v.visit_at at time zone 'Africa/Lagos')::date,coalesce(s.area,'');
grant select on public.crm_daily_visit_summary to authenticated;

-- Called when management opens the CRM operations queue. Idempotent per task/assignee.
create or replace function public.crm_escalate_overdue_followups()
returns integer language plpgsql security definer set search_path=public,pg_temp
as $function$
declare v_count integer:=0; v_task record; v_manager record;
begin
 if auth.uid() is null or not public.auth_has_permission_code('crm.view',auth.uid()) then
   raise exception 'CRM management permission is required' using errcode='42501';
 end if;
 for v_task in
   select t.* from public.crm_tasks t
   where t.due_at<now()-interval '24 hours' and t.status not in ('completed','cancelled')
     and t.escalation_state<>'escalated'
     and public.crm_marketing_company_access(t.company_id,auth.uid())
 loop
   if v_task.assigned_to is not null then
     insert into public.notifications(recipient_user_id,title,message,notification_type,source_module,severity,
       related_table,related_record_id,action_route,event_key,metadata)
     select v_task.assigned_to,'Overdue CRM follow-up',
       coalesce(v_task.title,'CRM follow-up')||' is overdue by more than 24 hours.',
       'deadline_alert','crm','high','crm_tasks',v_task.id,'/my-marketing',
       'crm-overdue-assignee:'||v_task.id::text,
       jsonb_build_object('company_id',v_task.company_id,'task_id',v_task.id)
     where not exists(select 1 from public.notifications n where n.recipient_user_id=v_task.assigned_to and n.event_key='crm-overdue-assignee:'||v_task.id::text);
   end if;
   for v_manager in
     select distinct ur.user_id from public.user_roles ur join public.roles r on r.id=ur.role_id
     where r.slug in ('admin','management','executive_director')
       and public.auth_is_active(ur.user_id)
   loop
     insert into public.notifications(recipient_user_id,title,message,notification_type,source_module,severity,
       related_table,related_record_id,action_route,event_key,metadata)
     select v_manager.user_id,'CRM follow-up escalation',
       'An assigned CRM follow-up remains overdue: '||coalesce(v_task.title,'CRM task')||'.',
       'deadline_alert','crm','high','crm_tasks',v_task.id,'/crm/operations',
       'crm-overdue-manager:'||v_task.id::text||':'||v_manager.user_id::text,
       jsonb_build_object('company_id',v_task.company_id,'task_id',v_task.id)
     where not exists(select 1 from public.notifications n where n.recipient_user_id=v_manager.user_id
       and n.event_key='crm-overdue-manager:'||v_task.id::text||':'||v_manager.user_id::text);
   end loop;
   update public.crm_tasks set escalation_state='escalated' where id=v_task.id;
   v_count:=v_count+1;
 end loop;
 return v_count;
end;
$function$;
revoke all on function public.crm_escalate_overdue_followups() from public,anon;
grant execute on function public.crm_escalate_overdue_followups() to authenticated;

-- Manager-only directory for assigning CRM work without depending on UCA rows.
create or replace function public.crm_get_marketing_members(p_company_id uuid)
returns table(user_id uuid,display_name text,email text,role_slug text)
language sql stable security definer set search_path=public,pg_temp
as $function$
 select p.id,
   coalesce(nullif(trim(p.display_name),''),nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),p.email),
   p.email,
   r.slug
 from public.profiles p
 join public.user_roles ur on ur.user_id=p.id
 join public.roles r on r.id=ur.role_id
 join public.companies c on c.id=p_company_id
 where p.status::text='active'
   and c.is_active=true
   and public.crm_marketing_company_access(p_company_id,auth.uid())
   and public.auth_has_permission_code('crm.view',auth.uid())
   and (
     r.slug in ('admin','management','executive_director')
     or (c.slug='davejoe-interiors' and r.slug in ('supervisor','technical','artisan','procurement','accounts','social_media_manager','crm_sales'))
     or (c.slug='rehab-global-resources' and r.slug in ('rehab_inventory_cs','rehab_machine_operator','crm_sales'))
   )
 order by p.email;
$function$;
revoke all on function public.crm_get_marketing_members(uuid) from public,anon;
grant execute on function public.crm_get_marketing_members(uuid) to authenticated;

comment on function public.crm_escalate_overdue_followups() is
 'Management-triggered idempotent escalation of follow-ups more than 24 hours overdue; pg_cron is not required.';


-- ---------------------------------------------------------------------------
-- 10. Assignment audit, required outcome reasons and verified-win protection
-- ---------------------------------------------------------------------------
create table if not exists public.crm_task_assignment_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  task_id uuid not null references public.crm_tasks(id) on delete cascade,
  previous_assignee uuid references auth.users(id) on delete set null,
  new_assignee uuid references auth.users(id) on delete set null,
  changed_by uuid references auth.users(id) on delete set null,
  reason text,
  changed_at timestamptz not null default now()
);
create index if not exists idx_crm_task_assignment_history_task on public.crm_task_assignment_history(company_id,task_id,changed_at desc);
alter table public.crm_task_assignment_history enable row level security;
alter table public.crm_task_assignment_history force row level security;
revoke all privileges on table public.crm_task_assignment_history from public,anon;
grant select on public.crm_task_assignment_history to authenticated;
grant all privileges on public.crm_task_assignment_history to service_role;
create policy crm_task_assignment_history_select on public.crm_task_assignment_history
for select to authenticated
using (
  public.crm_marketing_company_access(company_id,auth.uid())
  and (
    public.auth_has_permission_code('crm.view',auth.uid())
    or changed_by=auth.uid() or previous_assignee=auth.uid() or new_assignee=auth.uid()
  )
);

create or replace function public.crm_protect_followup_owner()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if new.assigned_to is distinct from old.assigned_to then
    if tg_table_name='crm_leads' and not public.auth_has_permission_code('crm.leads.manage',auth.uid()) then
      raise exception 'Only an authorised CRM manager can reassign a lead follow-up owner' using errcode='42501';
    elsif tg_table_name='crm_tasks' and not public.auth_has_permission_code('crm.tasks.manage',auth.uid()) then
      raise exception 'Only an authorised CRM manager can reassign a follow-up task' using errcode='42501';
    end if;
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_leads_protect_followup_owner on public.crm_leads;
create trigger crm_leads_protect_followup_owner before update of assigned_to on public.crm_leads
for each row execute function public.crm_protect_followup_owner();
drop trigger if exists crm_tasks_protect_followup_owner on public.crm_tasks;
create trigger crm_tasks_protect_followup_owner before update of assigned_to on public.crm_tasks
for each row execute function public.crm_protect_followup_owner();

create or replace function public.crm_log_task_assignment_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $function$
begin
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.crm_task_assignment_history(company_id,task_id,previous_assignee,new_assignee,changed_by,reason)
    values(new.company_id,new.id,old.assigned_to,new.assigned_to,auth.uid(),'Follow-up owner changed');
  end if;
  return new;
end;
$function$;
revoke all on function public.crm_log_task_assignment_change() from public,anon,authenticated;
drop trigger if exists crm_tasks_assignment_history on public.crm_tasks;
create trigger crm_tasks_assignment_history after update of assigned_to on public.crm_tasks
for each row execute function public.crm_log_task_assignment_change();

create or replace function public.crm_validate_lead_outcome()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if new.status='lost' and nullif(trim(coalesce(new.lost_reason,'')),'') is null then
    raise exception 'A reason is required when a lead is marked Lost';
  end if;
  if new.status='deferred' and nullif(trim(coalesce(new.deferred_reason,'')),'') is null then
    raise exception 'A reason is required when a lead is Deferred';
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_leads_validate_outcome on public.crm_leads;
create trigger crm_leads_validate_outcome before insert or update of status,lost_reason,deferred_reason on public.crm_leads
for each row execute function public.crm_validate_lead_outcome();

create or replace function public.crm_validate_account_contact_preferences()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if new.relationship_status='do_not_contact' then
    new.opt_out:=true;
  end if;
  if new.opt_out and nullif(trim(coalesce(new.opt_out_reason,'')),'') is null then
    raise exception 'A reason is required when a customer account opts out of contact';
  end if;
  return new;
end;
$function$;
create or replace function public.crm_validate_contact_preferences()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if new.do_not_contact and new.marketing_opt_in then
    raise exception 'A contact marked Do Not Contact cannot be opted in for marketing messages';
  end if;
  if new.marketing_opt_in and new.consent_recorded_at is null then
    raise exception 'Record when marketing consent was given';
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_accounts_validate_contact_preferences on public.crm_accounts;
create trigger crm_accounts_validate_contact_preferences before insert or update of relationship_status,opt_out,opt_out_reason on public.crm_accounts
for each row execute function public.crm_validate_account_contact_preferences();
drop trigger if exists crm_contacts_validate_contact_preferences on public.crm_contacts;
create trigger crm_contacts_validate_contact_preferences before insert or update of do_not_contact,marketing_opt_in,consent_recorded_at on public.crm_contacts
for each row execute function public.crm_validate_contact_preferences();

create or replace function public.crm_validate_task_completion_outcome()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
begin
  if new.status='completed' and old.status is distinct from 'completed'
     and nullif(trim(coalesce(new.outcome,'')),'') is null then
    raise exception 'Record the follow-up outcome before completing this task';
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_tasks_require_completion_outcome on public.crm_tasks;
create trigger crm_tasks_require_completion_outcome before update of status on public.crm_tasks
for each row execute function public.crm_validate_task_completion_outcome();

create or replace function public.crm_enforce_verified_opportunity_wins()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_is_won_stage boolean;
begin
  select s.is_won into v_is_won_stage
  from public.crm_pipeline_stages s
  where s.id=new.stage_id and s.company_id=new.company_id;

  if new.outcome_status='won' or coalesce(v_is_won_stage,false) then
    if not exists (
      select 1 from public.crm_business_links b
      where b.company_id=new.company_id and b.opportunity_id=new.id
        and b.verification_status='verified'
        and b.handoff_type<>'internal_supply'
    ) then
      raise exception 'An opportunity can only be marked Won after an authorised project, quotation or Rehab sale handoff is verified';
    end if;
    new.outcome_status:='won';
  end if;
  if new.outcome_status='lost' and nullif(trim(coalesce(new.lost_reason,'')),'') is null then
    raise exception 'A reason is required when an opportunity is marked Lost';
  end if;
  if new.outcome_status in ('deferred','nurture') and nullif(trim(coalesce(new.deferred_reason,'')),'') is null then
    raise exception 'A reason is required when an opportunity is Deferred or moved to Nurture';
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_opportunities_enforce_verified_wins on public.crm_opportunities;
create trigger crm_opportunities_enforce_verified_wins before insert or update of stage_id,outcome_status,lost_reason,deferred_reason on public.crm_opportunities
for each row execute function public.crm_enforce_verified_opportunity_wins();

create or replace function public.crm_set_opportunity_outcome(
  p_opportunity_id uuid,
  p_outcome text,
  p_reason text default null
)
returns void language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare
  v_user uuid:=auth.uid();
  v_company uuid;
  v_lost_stage uuid;
begin
  if v_user is null or not public.auth_has_permission_code('crm.opportunities.manage',v_user) then
    raise exception 'CRM opportunity management permission is required' using errcode='42501';
  end if;
  if p_outcome not in ('open','lost','deferred','nurture') then
    raise exception 'Choose Open, Lost, Deferred or Nurture. Won is set only by verified business handoff.';
  end if;
  if p_outcome in ('lost','deferred','nurture') and nullif(trim(coalesce(p_reason,'')),'') is null then
    raise exception 'A reason is required for Lost, Deferred or Nurture';
  end if;
  select company_id into v_company from public.crm_opportunities where id=p_opportunity_id;
  if v_company is null or not public.crm_marketing_company_access(v_company,v_user) then
    raise exception 'Opportunity not found or not authorised';
  end if;
  if p_outcome='lost' then
    select id into v_lost_stage from public.crm_pipeline_stages
    where company_id=v_company and is_active=true and is_lost=true
    order by stage_order limit 1;
  end if;
  update public.crm_opportunities
  set outcome_status=p_outcome,
      lost_reason=case when p_outcome='lost' then trim(p_reason) else null end,
      deferred_reason=case when p_outcome in ('deferred','nurture') then trim(p_reason) else null end,
      outcome_notes=case when p_outcome='open' then null else trim(p_reason) end,
      stage_id=case when p_outcome='lost' and v_lost_stage is not null then v_lost_stage else stage_id end,
      updated_at=now()
  where id=p_opportunity_id and company_id=v_company;
end;
$function$;
revoke all on function public.crm_set_opportunity_outcome(uuid,text,text) from public,anon;
grant execute on function public.crm_set_opportunity_outcome(uuid,text,text) to authenticated;

create or replace function public.crm_mark_opportunity_won_after_verification()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_won_stage uuid; v_probability numeric(5,2);
begin
  if new.verification_status='verified' and old.verification_status is distinct from 'verified'
     and new.handoff_type<>'internal_supply' then
    select id,probability into v_won_stage,v_probability
    from public.crm_pipeline_stages
    where company_id=new.company_id and is_active=true and is_won=true
    order by stage_order limit 1;
    update public.crm_opportunities
    set outcome_status='won',
        stage_id=coalesce(v_won_stage,stage_id),
        probability=coalesce(v_probability,100),
        outcome_notes=coalesce(outcome_notes,'Verified business handoff: '||new.id::text),
        updated_at=now()
    where id=new.opportunity_id and company_id=new.company_id;
  end if;
  return new;
end;
$function$;
drop trigger if exists crm_business_links_mark_opportunity_won on public.crm_business_links;
create trigger crm_business_links_mark_opportunity_won after update of verification_status on public.crm_business_links
for each row execute function public.crm_mark_opportunity_won_after_verification();

-- Management-created customer-care cases use the same task and notification pipeline.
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
returns uuid language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_user uuid:=auth.uid(); v_case uuid; v_owner uuid; v_project uuid;
begin
  if v_user is null or not public.crm_marketing_company_access(p_company_id,v_user)
     or not public.auth_has_permission_code('crm.view',v_user) then
    raise exception 'CRM management permission is required' using errcode='42501';
  end if;
  if p_care_type not in ('after_sales','satisfaction','complaint','reorder','reactivation','referral') then
    raise exception 'Choose a valid customer-care type';
  end if;
  if nullif(trim(coalesce(p_subject,'')),'') is null or p_due_at is null then
    raise exception 'A customer-care subject and due date are required';
  end if;
  v_owner:=coalesce(p_owner_id,v_user);
  if not exists(select 1 from public.crm_get_marketing_members(p_company_id) m where m.user_id=v_owner) then
    raise exception 'Select an active follow-up owner in the selected company';
  end if;
  if p_complaint_id is not null then
    select project_id into v_project from public.client_requests_complaints where id=p_complaint_id;
    if v_project is null or not exists(select 1 from public.projects p where p.id=v_project and p.company_id=p_company_id) then
      raise exception 'The linked complaint does not belong to a project in this company';
    end if;
  end if;
  insert into public.crm_customer_care(company_id,account_id,contact_id,project_id,complaint_id,care_type,
    subject,description,owner_id,due_at,created_by)
  values(p_company_id,p_account_id,p_contact_id,coalesce(p_project_id,v_project),p_complaint_id,p_care_type,
    trim(p_subject),nullif(trim(p_description),''),v_owner,p_due_at,v_user)
  returning id into v_case;
  insert into public.crm_tasks(company_id,account_id,contact_id,customer_care_id,title,description,due_at,
    priority,status,assigned_to,created_by,task_type)
  values(p_company_id,p_account_id,p_contact_id,v_case,trim(p_subject),nullif(trim(p_description),''),p_due_at,
    'normal','open',v_owner,v_user,'customer_care');
  return v_case;
end;
$function$;
revoke all on function public.crm_create_customer_care(uuid,text,text,timestamptz,uuid,uuid,uuid,uuid,uuid,text) from public,anon;
grant execute on function public.crm_create_customer_care(uuid,text,text,timestamptz,uuid,uuid,uuid,uuid,uuid,text) to authenticated;

comment on table public.crm_task_assignment_history is 'Immutable assignment history for follow-up tasks.';
comment on function public.crm_set_opportunity_outcome(uuid,text,text) is 'Lost, Deferred and Nurture outcomes require a reason. Won is reserved for verified business handoffs.';
comment on function public.crm_create_customer_care(uuid,text,text,timestamptz,uuid,uuid,uuid,uuid,uuid,text) is 'Creates a customer-care case and its assigned follow-up task atomically.';


-- Enforce company and employee-visible relationship links on direct table writes as well as RPC paths.
create or replace function public.crm_validate_relationship_links()
returns trigger language plpgsql security invoker set search_path=public,pg_temp
as $function$
declare v_account uuid;
begin
  if tg_table_name='crm_leads' then
    if new.account_id is not null then
      select a.id into v_account from public.crm_accounts a
      where a.id=new.account_id and a.company_id=new.company_id;
      if v_account is null then raise exception 'Selected customer account is not available to your user'; end if;
    end if;
    if new.contact_id is not null and not exists(
      select 1 from public.crm_contacts c
      where c.id=new.contact_id and c.company_id=new.company_id
        and (new.account_id is null or c.account_id=new.account_id)
    ) then raise exception 'Selected contact is not available under this customer account'; end if;
    if new.site_id is not null and not exists(
      select 1 from public.crm_sites s
      where s.id=new.site_id and s.company_id=new.company_id
        and (new.account_id is null or s.account_id=new.account_id)
    ) then raise exception 'Selected site is not available under this customer account'; end if;
  elsif tg_table_name='crm_opportunities' then
    if new.account_id is not null and not exists(select 1 from public.crm_accounts a where a.id=new.account_id and a.company_id=new.company_id) then
      raise exception 'Selected customer account is not available to your user';
    end if;
    if new.site_id is not null and not exists(select 1 from public.crm_sites s where s.id=new.site_id and s.company_id=new.company_id and (new.account_id is null or s.account_id=new.account_id)) then
      raise exception 'Selected site is not available under this customer account';
    end if;
  elsif tg_table_name='crm_tasks' then
    if new.account_id is not null and not exists(select 1 from public.crm_accounts a where a.id=new.account_id and a.company_id=new.company_id) then
      raise exception 'Selected customer account is not available to your user';
    end if;
    if new.contact_id is not null and not exists(select 1 from public.crm_contacts c where c.id=new.contact_id and c.company_id=new.company_id and (new.account_id is null or c.account_id=new.account_id)) then
      raise exception 'Selected contact is not available under this customer account';
    end if;
    if new.lead_id is not null and not exists(select 1 from public.crm_leads l where l.id=new.lead_id and l.company_id=new.company_id) then
      raise exception 'Selected lead is not available to your user';
    end if;
    if new.opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.id=new.opportunity_id and o.company_id=new.company_id) then
      raise exception 'Selected opportunity is not available to your user';
    end if;
  elsif tg_table_name='crm_activities' then
    if new.lead_id is not null and not exists(select 1 from public.crm_leads l where l.id=new.lead_id and l.company_id=new.company_id) then
      raise exception 'Selected lead is not available to your user';
    end if;
    if new.opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.id=new.opportunity_id and o.company_id=new.company_id) then
      raise exception 'Selected opportunity is not available to your user';
    end if;
    if new.account_id is not null and not exists(select 1 from public.crm_accounts a where a.id=new.account_id and a.company_id=new.company_id) then
      raise exception 'Selected customer account is not available to your user';
    end if;
    if new.site_id is not null and not exists(select 1 from public.crm_sites s where s.id=new.site_id and s.company_id=new.company_id and (new.account_id is null or s.account_id=new.account_id)) then
      raise exception 'Selected site is not available under this customer account';
    end if;
  elsif tg_table_name='crm_visits' then
    if new.account_id is not null and not exists(select 1 from public.crm_accounts a where a.id=new.account_id and a.company_id=new.company_id) then
      raise exception 'Selected customer account is not available to your user';
    end if;
    if new.contact_id is not null and not exists(select 1 from public.crm_contacts c where c.id=new.contact_id and c.company_id=new.company_id and (new.account_id is null or c.account_id=new.account_id)) then
      raise exception 'Selected contact is not available under this customer account';
    end if;
    if new.site_id is not null and not exists(select 1 from public.crm_sites s where s.id=new.site_id and s.company_id=new.company_id and (new.account_id is null or s.account_id=new.account_id)) then
      raise exception 'Selected site is not available under this customer account';
    end if;
    if new.lead_id is not null and not exists(select 1 from public.crm_leads l where l.id=new.lead_id and l.company_id=new.company_id) then
      raise exception 'Selected lead is not available to your user';
    end if;
    if new.opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.id=new.opportunity_id and o.company_id=new.company_id) then
      raise exception 'Selected opportunity is not available to your user';
    end if;
  elsif tg_table_name='crm_contributors' then
    if new.lead_id is not null and not exists(select 1 from public.crm_leads l where l.id=new.lead_id and l.company_id=new.company_id) then
      raise exception 'Selected lead is not available to your user';
    end if;
    if new.opportunity_id is not null and not exists(select 1 from public.crm_opportunities o where o.id=new.opportunity_id and o.company_id=new.company_id) then
      raise exception 'Selected opportunity is not available to your user';
    end if;
  elsif tg_table_name='crm_accounts' then
    if new.linked_client_id is not null and not exists(select 1 from public.clients c where c.id=new.linked_client_id and c.company_id=new.company_id) then
      raise exception 'Selected client record is not available to your user';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists crm_leads_validate_relationship_links on public.crm_leads;
create trigger crm_leads_validate_relationship_links before insert or update of account_id,contact_id,site_id on public.crm_leads
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_opportunities_validate_relationship_links on public.crm_opportunities;
create trigger crm_opportunities_validate_relationship_links before insert or update of account_id,site_id on public.crm_opportunities
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_tasks_validate_relationship_links on public.crm_tasks;
create trigger crm_tasks_validate_relationship_links before insert or update of account_id,contact_id,lead_id,opportunity_id on public.crm_tasks
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_activities_validate_relationship_links on public.crm_activities;
create trigger crm_activities_validate_relationship_links before insert or update of account_id,site_id,lead_id,opportunity_id on public.crm_activities
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_visits_validate_relationship_links on public.crm_visits;
create trigger crm_visits_validate_relationship_links before insert or update of account_id,site_id,contact_id,lead_id,opportunity_id on public.crm_visits
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_contributors_validate_relationship_links on public.crm_contributors;
create trigger crm_contributors_validate_relationship_links before insert or update of lead_id,opportunity_id on public.crm_contributors
for each row execute function public.crm_validate_relationship_links();
drop trigger if exists crm_accounts_validate_linked_client on public.crm_accounts;
create trigger crm_accounts_validate_linked_client before insert or update of linked_client_id on public.crm_accounts
for each row execute function public.crm_validate_relationship_links();

commit;
