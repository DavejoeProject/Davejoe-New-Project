import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, CalendarDays, Clock3, MapPin, Megaphone, Plus, RefreshCw, Send, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';

type Company = { company_id: string; company_name: string; company_slug: string };
type Lead = { id: string; full_name: string; organization_name: string | null; phone: string | null; email: string | null; status: string; interest_description: string | null; created_at: string };
type Account = {id:string;name:string;relationship_status:string;area:string|null;city:string|null};
type Opportunity = {id:string;title:string;created_at:string;amount:number|null;currency:string};
type Visit = { id: string; visit_at: string; channel: string; outcome: string | null; notes: string | null; promised_item: string | null; follow_up_required: boolean; site_id: string | null };
type FollowUp = { id: string; title: string; description: string | null; due_at: string | null; priority: string; status: string; outcome: string | null; task_type: string };
type Contribution = { id: string; contribution_type: string; notes: string | null; recorded_at: string; lead_id: string | null; opportunity_id: string | null };
type Referral = { id: string; customer_name: string; organization_name: string | null; target_company_id: string; status: string; created_at: string };
type Tab = 'overview' | 'quick-add' | 'visits' | 'leads' | 'followups' | 'contributions' | 'referrals';

const localDateTime = () => {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
const prettyDate = (v?: string | null) => v ? new Date(v).toLocaleString('en-NG') : 'No due date';
const inputClass = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-50';

export const MyMarketingWorkspace: React.FC = () => {
  const { user, profile, permissions } = useAuth();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [followups, setFollowups] = useState<FollowUp[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [completionNotes, setCompletionNotes] = useState<Record<string,string>>({});
  const [leadDraft, setLeadDraft] = useState({
    full_name:'', organization_name:'', phone:'', alternate_phone:'', email:'', job_title:'',
    customer_segment:'developer', existing_account_id:'', account_name:'', site_name:'', area:'', city:'', site_address:'',
    interest_description:'', source_channel:'cold_visit', preferred_contact_method:'call', marketing_opt_in:false
  });
  const [visitDraft, setVisitDraft] = useState({
    visit_at:localDateTime(), channel:'cold_visit', account_name:'', site_name:'', area:'', city:'',
    site_address:'', contact_name:'', contact_title:'', phone:'', email:'', outcome:'', notes:'',
    promised_item:'', follow_up_required:false, follow_up_due_at:''
  });
  const [taskDraft, setTaskDraft] = useState({ title:'', description:'', due_at:localDateTime(), priority:'normal', account_id:'', contact_id:'' });
  const [contributionDraft, setContributionDraft] = useState({ record_type:'lead', record_id:'', contribution_type:'inspection_support', notes:'' });
  const [referralDraft, setReferralDraft] = useState({
    target_company_slug:'rehab-global-resources', lead_id:'', customer_name:'',
    organization_name:'', phone:'', email:'', interest_description:''
  });

  const canCapture = permissions.includes('crm.capture');
  const activeCompany = companies.find(c => c.company_id === companyId);
  const employeeName = profile?.display_name || user?.email?.split('@')[0] || 'Team member';

  const loadCompanies = useCallback(async () => {
    const { data, error: queryError } = await (supabase as any).rpc('crm_get_marketing_companies');
    if (queryError) throw queryError;
    const rows = (data || []) as Company[];
    setCompanies(rows);
    setCompanyId(current => rows.some(row => row.company_id === current) ? current : (rows[0]?.company_id || ''));
    if (!rows.length) setLoading(false);
  }, []);

  const loadPersonalWorkspace = useCallback(async (id: string) => {
    if (!id || !user?.id) return;
    setLoading(true);
    setError('');
    try {
      const [leadResult, visitResult, taskResult, contributionResult, referralResult, accountResult, opportunityResult] = await Promise.all([
        supabase.from('crm_leads').select('id,full_name,organization_name,phone,email,status,interest_description,created_at')
          .eq('company_id',id).eq('originator_id',user.id).order('created_at',{ascending:false}).limit(100),
        supabase.from('crm_visits').select('id,visit_at,channel,outcome,notes,promised_item,follow_up_required,site_id')
          .eq('company_id',id).eq('employee_id',user.id).order('visit_at',{ascending:false}).limit(100),
        supabase.from('crm_tasks').select('id,title,description,due_at,priority,status,outcome,task_type')
          .eq('company_id',id).or('assigned_to.eq.'+user.id+',created_by.eq.'+user.id).order('due_at',{ascending:true}).limit(200),
        supabase.from('crm_contributors').select('id,contribution_type,notes,recorded_at,lead_id,opportunity_id')
          .eq('company_id',id).eq('employee_id',user.id).order('recorded_at',{ascending:false}).limit(200),
        supabase.from('crm_cross_company_referrals').select('id,customer_name,organization_name,target_company_id,status,created_at')
          .eq('source_company_id',id).eq('originator_id',user.id).order('created_at',{ascending:false}).limit(100),
        supabase.from('crm_accounts').select('id,name,relationship_status,area,city').eq('company_id',id).is('merged_into_account_id',null).order('name').limit(200),
        supabase.from('crm_opportunities').select('id,title,created_at,amount,currency').eq('company_id',id)
          .or('originator_id.eq.'+user.id+',assigned_to.eq.'+user.id+',created_by.eq.'+user.id).order('created_at',{ascending:false}).limit(100)
      ]);
      const failure = leadResult.error || visitResult.error || taskResult.error || contributionResult.error || referralResult.error || accountResult.error || opportunityResult.error;
      if (failure) throw failure;
      setLeads((leadResult.data||[]) as Lead[]);
      setVisits((visitResult.data||[]) as Visit[]);
      setFollowups((taskResult.data||[]) as FollowUp[]);
      setContributions((contributionResult.data||[]) as Contribution[]);
      setReferrals((referralResult.data||[]) as Referral[]);
      setAccounts((accountResult.data||[]) as Account[]);
      setOpportunities((opportunityResult.data||[]) as Opportunity[]);
    } catch (e: any) {
      setError(e?.message || 'Unable to load your marketing workspace.');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadCompanies().catch((e: any) => { setError(e?.message || 'Unable to load company access.'); setLoading(false); });
  }, [loadCompanies]);
  useEffect(() => { if (companyId) loadPersonalWorkspace(companyId); }, [companyId,loadPersonalWorkspace]);
  useEffect(() => {
    if (activeCompany) {
      setReferralDraft(p => ({...p,target_company_slug:activeCompany.company_slug==='davejoe-interiors'?'rehab-global-resources':'davejoe-interiors'}));
    }
  }, [activeCompany?.company_slug]);

  const groups = useMemo(() => {
    const now = new Date();
    const start = new Date(now); start.setHours(0,0,0,0);
    const tomorrow = new Date(start); tomorrow.setDate(tomorrow.getDate()+1);
    const active = followups.filter(t=>!['completed','cancelled'].includes((t.status||'').toLowerCase()));
    return {
      today:active.filter(t=>t.due_at && new Date(t.due_at)>=start && new Date(t.due_at)<tomorrow),
      upcoming:active.filter(t=>t.due_at && new Date(t.due_at)>=tomorrow),
      overdue:active.filter(t=>t.due_at && new Date(t.due_at)<start),
      completed:followups.filter(t=>(t.status||'').toLowerCase()==='completed')
    };
  },[followups]);

  const clearMessages = () => { setError(''); setSuccess(''); };
  const runSave = async (action:()=>Promise<void>,message:string) => {
    setSaving(true); clearMessages();
    try { await action(); setSuccess(message); await loadPersonalWorkspace(companyId); }
    catch(e:any) { setError(e?.message || 'The action could not be completed.'); }
    finally { setSaving(false); }
  };

  const saveLead = async (event:React.FormEvent) => {
    event.preventDefault();
    await runSave(async()=>{
      const {error:rpcError}=await (supabase as any).rpc('crm_capture_marketing_lead',{
        p_company_id:companyId,p_full_name:leadDraft.full_name.trim(),
        p_organization_name:leadDraft.organization_name.trim()||null,p_phone:leadDraft.phone.trim()||null,
        p_email:leadDraft.email.trim()||null,p_alternate_phone:leadDraft.alternate_phone.trim()||null,
        p_job_title:leadDraft.job_title.trim()||null,p_customer_segment:leadDraft.customer_segment,
        p_interest_description:leadDraft.interest_description.trim()||null,p_source_channel:leadDraft.source_channel,
        p_account_name:leadDraft.account_name.trim()||null,p_site_name:leadDraft.site_name.trim()||null,
        p_area:leadDraft.area.trim()||null,p_city:leadDraft.city.trim()||null,
        p_site_address:leadDraft.site_address.trim()||null,
        p_preferred_contact_method:leadDraft.preferred_contact_method||null,p_marketing_opt_in:leadDraft.marketing_opt_in,
        p_existing_account_id:leadDraft.existing_account_id||null
      });
      if(rpcError) throw rpcError;
      setLeadDraft({full_name:'',organization_name:'',phone:'',alternate_phone:'',email:'',job_title:'',
        customer_segment:'developer',existing_account_id:'',account_name:'',site_name:'',area:'',city:'',site_address:'',
        interest_description:'',source_channel:'cold_visit',preferred_contact_method:'call',marketing_opt_in:false});
      setTab('leads');
    },'Lead saved. Your original source attribution has been recorded.');
  };

  const saveVisit = async (event:React.FormEvent) => {
    event.preventDefault();
    if(visitDraft.follow_up_required && !visitDraft.follow_up_due_at) { setError('Set a follow-up due date or switch off follow-up required.'); return; }
    await runSave(async()=>{
      const {error:rpcError}=await (supabase as any).rpc('crm_record_field_visit',{
        p_company_id:companyId,p_visit_at:new Date(visitDraft.visit_at).toISOString(),p_channel:visitDraft.channel,
        p_account_name:visitDraft.account_name.trim()||null,p_site_name:visitDraft.site_name.trim()||null,
        p_area:visitDraft.area.trim()||null,p_city:visitDraft.city.trim()||null,p_site_address:visitDraft.site_address.trim()||null,
        p_contact_name:visitDraft.contact_name.trim()||null,p_contact_title:visitDraft.contact_title.trim()||null,
        p_phone:visitDraft.phone.trim()||null,p_email:visitDraft.email.trim()||null,
        p_outcome:visitDraft.outcome.trim()||null,p_notes:visitDraft.notes.trim()||null,
        p_promised_item:visitDraft.promised_item.trim()||null,p_follow_up_required:visitDraft.follow_up_required,
        p_follow_up_due_at:visitDraft.follow_up_required?new Date(visitDraft.follow_up_due_at).toISOString():null
      });
      if(rpcError) throw rpcError;
      setVisitDraft({visit_at:localDateTime(),channel:'cold_visit',account_name:'',site_name:'',area:'',city:'',
        site_address:'',contact_name:'',contact_title:'',phone:'',email:'',outcome:'',notes:'',
        promised_item:'',follow_up_required:false,follow_up_due_at:''});
      setTab('visits');
    },'Visit recorded as a distinct field activity.');
  };

  const saveFollowup = async (event:React.FormEvent) => {
    event.preventDefault();
    await runSave(async()=>{
      const {error:rpcError}=await (supabase as any).rpc('crm_create_marketing_followup',{
        p_company_id:companyId,p_title:taskDraft.title.trim(),p_due_at:new Date(taskDraft.due_at).toISOString(),
        p_priority:taskDraft.priority,p_description:taskDraft.description.trim()||null,
        p_account_id:taskDraft.account_id||null,p_contact_id:taskDraft.contact_id||null
      });
      if(rpcError) throw rpcError;
      setTaskDraft({title:'',description:'',due_at:localDateTime(),priority:'normal',account_id:'',contact_id:''});
      setTab('followups');
    },'Follow-up saved and assigned to you.');
  };

  const saveContribution = async (event:React.FormEvent) => {
    event.preventDefault();
    await runSave(async()=>{
      if(!contributionDraft.record_id) throw new Error('Select a lead or opportunity.');
      const row:any={company_id:companyId,employee_id:user?.id,recorded_by:user?.id,
        contribution_type:contributionDraft.contribution_type,notes:contributionDraft.notes.trim()||null};
      if(contributionDraft.record_type==='lead') row.lead_id=contributionDraft.record_id;
      else row.opportunity_id=contributionDraft.record_id;
      const {error:insertError}=await supabase.from('crm_contributors').insert(row);
      if(insertError) throw insertError;
      setContributionDraft({record_type:'lead',record_id:'',contribution_type:'inspection_support',notes:''});
    },'Your contribution has been recorded separately from the original lead source.');
  };

  const submitReferral = async (event:React.FormEvent) => {
    event.preventDefault();
    await runSave(async()=>{
      if(!referralDraft.lead_id) throw new Error('Select the lead you are referring.');
      const {error:rpcError}=await (supabase as any).rpc('crm_submit_cross_company_referral',{
        p_source_company_id:companyId,p_target_company_slug:referralDraft.target_company_slug,
        p_customer_name:referralDraft.customer_name.trim(),p_organization_name:referralDraft.organization_name.trim()||null,
        p_phone:referralDraft.phone.trim()||null,p_email:referralDraft.email.trim()||null,
        p_interest_description:referralDraft.interest_description.trim()||null,
        p_source_lead_id:referralDraft.lead_id,p_source_opportunity_id:null
      });
      if(rpcError) throw rpcError;
      setReferralDraft(p=>({...p,lead_id:'',customer_name:'',organization_name:'',phone:'',email:'',interest_description:''}));
      setTab('referrals');
    },'Cross-company referral submitted for destination-company review.');
  };

  const setTaskCompleted = async (task:FollowUp,completed:boolean) => {
    clearMessages();
    if(completed && !completionNotes[task.id]?.trim()) { setError('Add the follow-up outcome before completing it.'); return; }
    setSaving(true);
    try {
      const {error:updateError}=await supabase.from('crm_tasks').update({
        status:completed?'completed':'open',
        completed_at:completed?new Date().toISOString():null,
        outcome:completed?completionNotes[task.id].trim():null
      }).eq('id',task.id).eq('company_id',companyId);
      if(updateError) throw updateError;
      setSuccess(completed?'Follow-up completed and outcome saved.':'Follow-up reopened.');
      await loadPersonalWorkspace(companyId);
    } catch(e:any) { setError(e?.message||'Unable to update follow-up.'); }
    finally { setSaving(false); }
  };

  const todayLabel = new Date().toLocaleDateString('en-NG',{weekday:'long',day:'numeric',month:'long'});
  const nav: Array<{id:Tab;label:string}> = [
    {id:'overview',label:'My Day'},{id:'quick-add',label:'Quick Add'},{id:'visits',label:'My Visits'},
    {id:'leads',label:'My Leads'},{id:'followups',label:'My Follow-ups'},
    {id:'contributions',label:'My Contributions'},{id:'referrals',label:'Referrals'}
  ];
  if(!canCapture) return null;

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><Megaphone size={19}/></div>
            <div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Employee workspace</p><h1 className="text-lg font-bold">My Marketing & Referrals</h1></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm">
              <Building2 size={15} className="text-slate-500"/>
              <select aria-label="Company" value={companyId} onChange={e=>setCompanyId(e.target.value)} className="max-w-[190px] bg-transparent font-semibold outline-none">
                {companies.map(c=><option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}
              </select>
            </label>
            <button onClick={()=>navigate(-1)} type="button" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700"><ArrowLeft size={15}/>Back</button>
            <button onClick={()=>loadPersonalWorkspace(companyId)} type="button" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600" aria-label="Refresh"><RefreshCw size={15}/></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-sm text-slate-500">{todayLabel}</p><h2 className="mt-1 text-2xl font-bold tracking-tight">Hello, {employeeName}</h2><p className="mt-1 text-sm text-slate-500">Record visits, introduce customers and keep promised follow-ups visible.</p></div>
          <button onClick={()=>setTab('quick-add')} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#087f5b] px-4 text-sm font-bold text-white"><Plus size={17}/>Add New Lead</button>
        </div>
        {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {success&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{success}</div>}
        {!companies.length&&!loading&&<div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">No authorised company is available for employee marketing. Ask your administrator to confirm your active employee role.</div>}

        <nav className="flex gap-2 overflow-x-auto pb-1">
          {nav.map(item=><button key={item.id} type="button" onClick={()=>{clearMessages();setTab(item.id);}}
            className={'shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold '+(tab===item.id?'bg-slate-900 text-white':'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}>{item.label}</button>)}
        </nav>

        {loading?<div className="grid min-h-56 place-items-center text-sm text-slate-500"><RefreshCw className="mb-2 animate-spin" size={20}/>Loading your activity…</div>:activeCompany&&<>
          {tab==='overview'&&<>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label="My visits" value={String(visits.length)} detail="Distinct visit records" icon={<MapPin size={18}/>}/>
              <Metric label="My originated leads" value={String(leads.length)} detail="Original source remains credited" icon={<Users size={18}/>}/>
              <Metric label="Due today" value={String(groups.today.length)} detail="Assigned to you" icon={<CalendarDays size={18}/>}/>
              <Metric label="Overdue" value={String(groups.overdue.length)} detail="Needs your attention" icon={<Clock3 size={18}/>}/>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex items-center justify-between"><div><h3 className="font-bold">My next follow-ups</h3><p className="text-xs text-slate-500">Today and overdue work appears first.</p></div><button onClick={()=>setTab('followups')} className="text-xs font-bold text-emerald-700">View all</button></div>
                <div className="divide-y divide-slate-100">{[...groups.overdue,...groups.today,...groups.upcoming].slice(0,6).map(t=><div key={t.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{t.title}</p><p className="mt-1 text-xs text-slate-500">{prettyDate(t.due_at)}</p></div><span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] capitalize">{t.priority}</span></div>)}{!followups.length&&<p className="py-4 text-sm text-slate-400">No follow-ups recorded yet.</p>}</div>
              </section>
              <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex items-center justify-between"><div><h3 className="font-bold">Recent field visits</h3><p className="text-xs text-slate-500">Each site visit is counted separately.</p></div><button onClick={()=>setTab('visits')} className="text-xs font-bold text-emerald-700">View visits</button></div>
                <div className="divide-y divide-slate-100">{visits.slice(0,6).map(v=><div key={v.id} className="py-3"><div className="flex justify-between gap-2"><p className="text-sm font-semibold">{v.outcome||'Visit recorded'}</p><span className="text-xs capitalize text-slate-500">{v.channel.replaceAll('_',' ')}</span></div><p className="mt-1 text-xs text-slate-500">{prettyDate(v.visit_at)}</p>{v.promised_item&&<p className="mt-1 text-xs text-emerald-700">Promised: {v.promised_item}</p>}</div>)}{!visits.length&&<p className="py-4 text-sm text-slate-400">No visits recorded yet.</p>}</div>
              </section>
            </div>
          </>}

          {tab==='quick-add'&&<section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="mb-5"><p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Quick Add</p><h3 className="mt-1 text-xl font-bold">Capture a new prospect</h3><p className="mt-1 text-sm text-slate-500">Only the contact name is required. Other details can be completed later.</p></div>
            <form onSubmit={saveLead} className="grid gap-4 md:grid-cols-2">
              <Field label="Contact name *"><input required value={leadDraft.full_name} onChange={e=>setLeadDraft(p=>({...p,full_name:e.target.value}))} className={inputClass}/></Field>
              <Field label="Organisation"><input value={leadDraft.organization_name} onChange={e=>setLeadDraft(p=>({...p,organization_name:e.target.value}))} className={inputClass}/></Field>
              <Field label="Phone / WhatsApp"><input value={leadDraft.phone} onChange={e=>setLeadDraft(p=>({...p,phone:e.target.value}))} className={inputClass}/></Field>
              <Field label="Alternative phone"><input value={leadDraft.alternate_phone} onChange={e=>setLeadDraft(p=>({...p,alternate_phone:e.target.value}))} className={inputClass}/></Field>
              <Field label="Email"><input type="email" value={leadDraft.email} onChange={e=>setLeadDraft(p=>({...p,email:e.target.value}))} className={inputClass}/></Field>
              <Field label="Person's role / title"><input value={leadDraft.job_title} onChange={e=>setLeadDraft(p=>({...p,job_title:e.target.value}))} className={inputClass}/></Field>
              <Field label="Customer segment"><select value={leadDraft.customer_segment} onChange={e=>setLeadDraft(p=>({...p,customer_segment:e.target.value}))} className={inputClass}>{['developer','homeowner','contractor','architect','engineer','facility_manager','distributor','corporate','other'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field>
              <Field label="Source channel"><select value={leadDraft.source_channel} onChange={e=>setLeadDraft(p=>({...p,source_channel:e.target.value}))} className={inputClass}><ChannelOptions/></select></Field>
              <Field label="Existing customer / account (optional)"><select value={leadDraft.existing_account_id} onChange={e=>setLeadDraft(p=>({...p,existing_account_id:e.target.value}))} className={inputClass}><option value="">Create or match by account name</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.relationship_status.replaceAll('_',' ')}</option>)}</select></Field>
              {!leadDraft.existing_account_id&&<Field label="New customer / account name"><input value={leadDraft.account_name} onChange={e=>setLeadDraft(p=>({...p,account_name:e.target.value}))} placeholder="Company or individual name" className={inputClass}/></Field>}
              <Field label="Site / project name"><input value={leadDraft.site_name} onChange={e=>setLeadDraft(p=>({...p,site_name:e.target.value}))} className={inputClass}/></Field>
              <Field label="Area"><input value={leadDraft.area} onChange={e=>setLeadDraft(p=>({...p,area:e.target.value}))} placeholder="e.g. Ikorodu" className={inputClass}/></Field>
              <Field label="City"><input value={leadDraft.city} onChange={e=>setLeadDraft(p=>({...p,city:e.target.value}))} className={inputClass}/></Field>
              <Field label="Site address (optional)"><input value={leadDraft.site_address} onChange={e=>setLeadDraft(p=>({...p,site_address:e.target.value}))} className={inputClass}/></Field>
              <Field label="Preferred contact method"><select value={leadDraft.preferred_contact_method} onChange={e=>setLeadDraft(p=>({...p,preferred_contact_method:e.target.value}))} className={inputClass}><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="sms">SMS</option><option value="other">Other</option></select></Field>
              <div className="md:col-span-2"><Field label="Product / service interest"><textarea rows={3} value={leadDraft.interest_description} onChange={e=>setLeadDraft(p=>({...p,interest_description:e.target.value}))} className={inputClass}/></Field></div>
              <label className="flex items-start gap-3 text-sm text-slate-600 md:col-span-2"><input type="checkbox" checked={leadDraft.marketing_opt_in} onChange={e=>setLeadDraft(p=>({...p,marketing_opt_in:e.target.checked}))} className="mt-0.5"/> The contact has agreed to receive relevant marketing messages through the selected channel.</label>
              <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-2"><button type="button" onClick={()=>setTab('overview')} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold">Cancel</button><button disabled={saving} className="rounded-xl bg-[#087f5b] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving?'Saving…':'Save lead'}</button></div>
            </form>
          </section>}

          {tab==='visits'&&<div className="grid gap-5 xl:grid-cols-[.95fr_1.05fr]">
            <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="text-lg font-bold">Record Visit</h3><p className="mb-4 mt-1 text-sm text-slate-500">Each location visit is stored separately. Photos and exact GPS are optional.</p>
              <form onSubmit={saveVisit} className="space-y-3">
                <Field label="Actual visit date and time *"><input required type="datetime-local" value={visitDraft.visit_at} onChange={e=>setVisitDraft(p=>({...p,visit_at:e.target.value}))} className={inputClass}/></Field>
                <Field label="Interaction channel"><select value={visitDraft.channel} onChange={e=>setVisitDraft(p=>({...p,channel:e.target.value}))} className={inputClass}><ChannelOptions/></select></Field>
                <Field label="Customer / account"><input value={visitDraft.account_name} onChange={e=>setVisitDraft(p=>({...p,account_name:e.target.value}))} className={inputClass}/></Field>
                <Field label="Site / project visited"><input value={visitDraft.site_name} onChange={e=>setVisitDraft(p=>({...p,site_name:e.target.value}))} className={inputClass}/></Field>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Area"><input value={visitDraft.area} onChange={e=>setVisitDraft(p=>({...p,area:e.target.value}))} className={inputClass}/></Field><Field label="City"><input value={visitDraft.city} onChange={e=>setVisitDraft(p=>({...p,city:e.target.value}))} className={inputClass}/></Field></div>
                <Field label="Address / directions (optional)"><input value={visitDraft.site_address} onChange={e=>setVisitDraft(p=>({...p,site_address:e.target.value}))} className={inputClass}/></Field>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Person met"><input value={visitDraft.contact_name} onChange={e=>setVisitDraft(p=>({...p,contact_name:e.target.value}))} className={inputClass}/></Field><Field label="Position / role"><input value={visitDraft.contact_title} onChange={e=>setVisitDraft(p=>({...p,contact_title:e.target.value}))} className={inputClass}/></Field></div>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Phone"><input value={visitDraft.phone} onChange={e=>setVisitDraft(p=>({...p,phone:e.target.value}))} className={inputClass}/></Field><Field label="Email"><input type="email" value={visitDraft.email} onChange={e=>setVisitDraft(p=>({...p,email:e.target.value}))} className={inputClass}/></Field></div>
                <Field label="What was achieved?"><input value={visitDraft.outcome} onChange={e=>setVisitDraft(p=>({...p,outcome:e.target.value}))} className={inputClass}/></Field>
                <Field label="Conversation notes"><textarea rows={3} value={visitDraft.notes} onChange={e=>setVisitDraft(p=>({...p,notes:e.target.value}))} className={inputClass}/></Field>
                <Field label="Promised sample, catalogue, quotation or callback"><input value={visitDraft.promised_item} onChange={e=>setVisitDraft(p=>({...p,promised_item:e.target.value}))} className={inputClass}/></Field>
                <label className="flex items-center gap-3 text-sm text-slate-700"><input type="checkbox" checked={visitDraft.follow_up_required} onChange={e=>setVisitDraft(p=>({...p,follow_up_required:e.target.checked}))}/> Follow-up required</label>
                {visitDraft.follow_up_required&&<Field label="Follow-up due date *"><input required type="datetime-local" value={visitDraft.follow_up_due_at} onChange={e=>setVisitDraft(p=>({...p,follow_up_due_at:e.target.value}))} className={inputClass}/></Field>}
                <button disabled={saving} className="w-full rounded-xl bg-[#087f5b] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{saving?'Saving…':'Save visit'}</button>
              </form>
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">My Visits</h3><p className="mt-1 text-xs text-slate-500">{visits.length} distinct visit records</p>
              <div className="mt-4 divide-y divide-slate-100">{visits.map(v=><div key={v.id} className="py-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{v.outcome||'Field visit'}</p><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] capitalize">{v.channel.replaceAll('_',' ')}</span></div><p className="mt-1 text-xs text-slate-500">{prettyDate(v.visit_at)}</p>{v.notes&&<p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{v.notes}</p>}{v.promised_item&&<p className="mt-2 text-xs font-medium text-emerald-700">Promised: {v.promised_item}</p>}</div>)}{!visits.length&&<p className="py-8 text-sm text-slate-400">Visits will appear here after you record them.</p>}</div>
            </section>
          </div>}

          {tab==='leads'&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h3 className="text-lg font-bold">My Leads</h3><p className="text-sm text-slate-500">You remain the original source of every lead you submit.</p></div><button onClick={()=>setTab('quick-add')} className="inline-flex items-center gap-2 rounded-xl bg-[#087f5b] px-3 py-2 text-sm font-bold text-white"><Plus size={15}/>Quick Add</button></div>
            <div className="divide-y divide-slate-100">{leads.map(l=><div key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{l.full_name}</p><p className="mt-1 truncate text-xs text-slate-500">{l.organization_name||l.phone||l.email||'No additional details'}</p>{l.interest_description&&<p className="mt-1 text-xs text-slate-500">{l.interest_description}</p>}</div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{l.status.replaceAll('_',' ')}</span><span className="text-xs text-slate-400">{new Date(l.created_at).toLocaleDateString('en-NG')}</span></div></div>)}{!leads.length&&<p className="py-8 text-sm text-slate-400">No personal leads yet. Capture a new lead using Quick Add.</p>}</div>
          </section>}

          {tab==='followups'&&<section className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><FollowupGroup title="Today" items={groups.today}/><FollowupGroup title="Upcoming" items={groups.upcoming}/><FollowupGroup title="Overdue" items={groups.overdue}/><FollowupGroup title="Completed" items={groups.completed}/></div>
            <div className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
              <form onSubmit={saveFollowup} className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Create follow-up</h3><p className="mt-1 text-xs text-slate-500">The task will be assigned to you.</p><div className="mt-4 space-y-3"><Field label="Next action *"><input required value={taskDraft.title} onChange={e=>setTaskDraft(p=>({...p,title:e.target.value}))} placeholder="Call about paint sample" className={inputClass}/></Field><Field label="Due date and time *"><input required type="datetime-local" value={taskDraft.due_at} onChange={e=>setTaskDraft(p=>({...p,due_at:e.target.value}))} className={inputClass}/></Field><Field label="Priority"><select value={taskDraft.priority} onChange={e=>setTaskDraft(p=>({...p,priority:e.target.value}))} className={inputClass}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field><Field label="Related customer / account"><select value={taskDraft.account_id} onChange={e=>setTaskDraft(p=>({...p,account_id:e.target.value,contact_id:''}))} className={inputClass}><option value="">No linked account</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
                <Field label="Details"><textarea rows={3} value={taskDraft.description} onChange={e=>setTaskDraft(p=>({...p,description:e.target.value}))} className={inputClass}/></Field><button disabled={saving} className="w-full rounded-xl bg-[#087f5b] px-4 py-2.5 text-sm font-bold text-white">Save follow-up</button></div></form>
              <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">My follow-up queue</h3><div className="mt-4 divide-y divide-slate-100">{followups.map(t=><div key={t.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm font-semibold">{t.title}</p><p className="mt-1 text-xs text-slate-500">{prettyDate(t.due_at)} · {t.description||'No additional notes'}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{t.status.replaceAll('_',' ')} · {t.priority}</span></div>{!['completed','cancelled'].includes(t.status.toLowerCase())&&<div className="mt-2 flex flex-wrap gap-2"><input value={completionNotes[t.id]||''} onChange={e=>setCompletionNotes(p=>({...p,[t.id]:e.target.value}))} placeholder="Record outcome before completing" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"/><button disabled={saving} onClick={()=>setTaskCompleted(t,true)} type="button" className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Complete</button></div>}{t.status.toLowerCase()==='completed'&&<div className="mt-2 flex items-center justify-between gap-2"><p className="text-xs text-slate-500">Outcome: {t.outcome||'Not recorded'}</p><button disabled={saving} onClick={()=>setTaskCompleted(t,false)} type="button" className="text-xs font-semibold text-emerald-700">Reopen</button></div>}</div>)}{!followups.length&&<p className="py-8 text-sm text-slate-400">Your follow-ups will appear here.</p>}</div></section>
            </div>
          </section>}

          {tab==='contributions'&&<div className="grid gap-5 lg:grid-cols-[.8fr_1.2fr]">
            <form onSubmit={saveContribution} className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Record my contribution</h3><p className="mt-1 text-xs text-slate-500">Your original-source credit is automatic and cannot be replaced here.</p><div className="mt-4 space-y-3">
              <Field label="Related record"><select value={contributionDraft.record_type} onChange={e=>setContributionDraft(p=>({...p,record_type:e.target.value,record_id:''}))} className={inputClass}><option value="lead">My lead</option><option value="opportunity">My opportunity / deal</option></select></Field>
              <Field label="Lead / opportunity"><select required value={contributionDraft.record_id} onChange={e=>setContributionDraft(p=>({...p,record_id:e.target.value}))} className={inputClass}><option value="">Select record</option>{contributionDraft.record_type==='lead'?leads.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>):opportunities.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}</select></Field>
              <Field label="Contribution type"><select value={contributionDraft.contribution_type} onChange={e=>setContributionDraft(p=>({...p,contribution_type:e.target.value}))} className={inputClass}>{['first_contact','inspection_support','technical_support','follow_up_owner','quotation_negotiation','closer','relationship_owner'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field>
              <Field label="Notes / evidence"><textarea rows={3} value={contributionDraft.notes} onChange={e=>setContributionDraft(p=>({...p,notes:e.target.value}))} className={inputClass}/></Field>
              <button disabled={saving||!contributionDraft.record_id} className="w-full rounded-xl bg-[#087f5b] px-4 py-2.5 text-sm font-bold text-white">Record contribution</button>
            </div></form>
            <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="text-lg font-bold">My Contributions</h3><p className="mt-1 text-sm text-slate-500">Lead origin, inspection support, technical input, follow-up, quotation and closing contributions are credited separately.</p>
              <div className="mt-4 divide-y divide-slate-100">{contributions.map(c=><div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-semibold capitalize">{c.contribution_type.replaceAll('_',' ')}</p><p className="mt-1 text-xs text-slate-500">{c.notes||'Contribution recorded'}</p></div><span className="text-xs text-slate-400">{prettyDate(c.recorded_at)}</span></div>)}{!contributions.length&&<p className="py-8 text-sm text-slate-400">Your credited contributions will appear here.</p>}</div>
            </section></div>}

          {tab==='referrals'&&<section className="grid gap-5 lg:grid-cols-[.9fr_1.1fr]">
            <form onSubmit={submitReferral} className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Refer to Other Company</h3><p className="mt-1 text-xs text-slate-500">The destination company will review the referral. Your original source credit is preserved.</p>
              <div className="mt-4 space-y-3"><Field label="Send opportunity to"><select value={referralDraft.target_company_slug} onChange={e=>setReferralDraft(p=>({...p,target_company_slug:e.target.value}))} className={inputClass}><option value="davejoe-interiors">Davejoe Interiors</option><option value="rehab-global-resources">Rehab Global Resources Ltd</option></select></Field>
                <Field label="Source lead *"><select required value={referralDraft.lead_id} onChange={e=>setReferralDraft(p=>({...p,lead_id:e.target.value}))} className={inputClass}><option value="">Select one of your leads</option>{leads.map(l=><option key={l.id} value={l.id}>{l.full_name}{l.organization_name?' — '+l.organization_name:''}</option>)}</select></Field>
                <Field label="Customer / contact name *"><input required value={referralDraft.customer_name} onChange={e=>setReferralDraft(p=>({...p,customer_name:e.target.value}))} className={inputClass}/></Field>
                <Field label="Organisation"><input value={referralDraft.organization_name} onChange={e=>setReferralDraft(p=>({...p,organization_name:e.target.value}))} className={inputClass}/></Field>
                <div className="grid gap-3 sm:grid-cols-2"><Field label="Phone"><input value={referralDraft.phone} onChange={e=>setReferralDraft(p=>({...p,phone:e.target.value}))} className={inputClass}/></Field><Field label="Email"><input type="email" value={referralDraft.email} onChange={e=>setReferralDraft(p=>({...p,email:e.target.value}))} className={inputClass}/></Field></div>
                <Field label="Product / service interest"><textarea rows={3} value={referralDraft.interest_description} onChange={e=>setReferralDraft(p=>({...p,interest_description:e.target.value}))} className={inputClass}/></Field>
                <button disabled={saving||referralDraft.target_company_slug===activeCompany.company_slug} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f5b] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"><Send size={15}/>Submit referral</button>
              </div>
            </form>
            <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">My cross-company referrals</h3><div className="mt-4 divide-y divide-slate-100">{referrals.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-semibold">{r.customer_name}</p><p className="mt-1 text-xs text-slate-500">{r.organization_name||'Individual'} · {new Date(r.created_at).toLocaleDateString('en-NG')}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{r.status.replaceAll('_',' ')}</span></div>)}{!referrals.length&&<p className="py-8 text-sm text-slate-400">No referrals sent yet.</p>}</div></section>
          </section>}
        </>}
      </main>
    </div>
  );
};

const Field: React.FC<{label:string;children:React.ReactNode}> = ({label,children}) => <label className="block text-xs font-semibold text-slate-600">{label}{children}</label>;
const Metric: React.FC<{label:string;value:string;detail:string;icon:React.ReactNode}> = ({label,value,detail,icon}) => <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">{label}</span><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">{icon}</span></div><p className="mt-3 text-2xl font-bold">{value}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>;
const FollowupGroup: React.FC<{title:string;items:FollowUp[]}> = ({title,items}) => <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">{title}</p><p className="mt-2 text-2xl font-bold">{items.length}</p><div className="mt-3 space-y-2">{items.slice(0,2).map(t=><p key={t.id} className="truncate text-xs text-slate-500">{t.title}</p>)}</div></div>;
const ChannelOptions: React.FC = () => <>{[['cold_visit','Cold visit'],['repeat_visit','Repeat visit'],['referral','Referral'],['phone','Phone'],['walk_in','Walk-in'],['whatsapp','WhatsApp'],['online','Online'],['other','Other']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</>;
