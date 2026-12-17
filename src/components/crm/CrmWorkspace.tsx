import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { getRouteForRole } from '../../services/authService';
import { DailyAttendanceWidget } from '../attendance/DailyAttendanceWidget';
import { CRM_OPERATIONS_PERMISSIONS } from './CrmRouteGuard';
import { ContextualQuestionHint } from '../help/ContextualHintDock';
import {
  Activity, ArrowUpRight, BriefcaseBusiness, Building2, CheckCircle2,
  ChevronDown, CircleDollarSign, ClipboardList, LayoutDashboard, Loader2,
  LogOut, Megaphone, Plus, Search, Settings2, Users
} from 'lucide-react';

type Company = { id: string; name: string; slug: string };
type Lead = {
  id: string; lead_number: string | null; full_name: string; organization_name: string | null;
  email: string | null; phone: string | null; status: string; assigned_to?: string | null; estimated_value: number | null;
  currency: string; created_at: string; job_title?:string|null; interest_description?:string|null; expected_close_date?:string|null; source_id?:string|null;
};
type Stage = { id: string; name: string; stage_order: number; probability: number; is_won: boolean; is_lost: boolean };
type LeadSource = {id:string;name:string;description:string|null;is_active:boolean};
type Opportunity = {
  id: string; title: string; amount: number | null; currency: string;
  expected_close_date: string | null; stage_id: string; assigned_to?:string|null; description?:string|null; probability?:number|null;
  crm_pipeline_stages?: { name: string; probability: number } | null;
};
type CrmActivity = { id:string; activity_type:string; subject:string; details:string|null; occurred_at:string; lead_id:string|null };
type CrmMember = { id:string; display_name:string; email:string|null };
type Task = { id: string; title: string; description?:string|null; due_at: string | null; priority: string; status: string; assigned_to?:string|null; lead_id?:string|null; opportunity_id?:string|null };

type Tab = 'overview' | 'leads' | 'pipeline' | 'opportunities' | 'tasks' | 'activities' | 'reports' | 'my-marketing' | 'settings';

const nav: { id: Tab; label: string; icon: React.ComponentType<{size?: number}> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'pipeline', label: 'Sales pipeline', icon: Activity },
  { id: 'opportunities', label: 'Opportunities', icon: BriefcaseBusiness },
  { id: 'tasks', label: 'Tasks', icon: ClipboardList },
  { id: 'activities', label: 'Activities', icon: CheckCircle2 },
  { id: 'reports', label: 'Reports', icon: CircleDollarSign },
  { id: 'my-marketing', label: 'My Marketing', icon: Megaphone },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

const money = (amount: number, currency = 'NGN') => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency, maximumFractionDigits: 0
}).format(amount || 0);

export const CrmWorkspace: React.FC = () => {
  const { user, profile, permissions, currentRoleKey, logout, hasRole } = useAuth();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [members, setMembers] = useState<CrmMember[]>([]);
  const [activities, setActivities] = useState<CrmActivity[]>([]);
  const [activityDraft, setActivityDraft] = useState({activity_type:'call',subject:'',details:'',lead_id:''});
  const [savingActivity,setSavingActivity] = useState(false);
  const [savingLead, setSavingLead] = useState(false);
  const [formError, setFormError] = useState('');
  const [draft, setDraft] = useState({ full_name:'', organization_name:'', email:'', phone:'', job_title:'', interest_description:'', estimated_value:'', currency:'NGN', expected_close_date:'', assigned_to:'', source_id:'' });
  const [stages, setStages] = useState<Stage[]>([]);
  const [leadSources,setLeadSources]=useState<LeadSource[]>([]);
  const [sourceName,setSourceName]=useState('');
  const [sourceDescription,setSourceDescription]=useState('');
  const [stageDraft,setStageDraft]=useState({name:'',probability:'50'});
  const [savingSettings,setSavingSettings]=useState(false);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [showOpportunityForm,setShowOpportunityForm]=useState(false);
  const [editingOpportunity,setEditingOpportunity]=useState<Opportunity|null>(null);
  const [savingOpportunity,setSavingOpportunity]=useState(false);
  const [convertingLeadIds,setConvertingLeadIds]=useState<Set<string>>(()=>new Set());
  const [opportunityDraft,setOpportunityDraft]=useState({title:'',amount:'',currency:'NGN',stage_id:'',expected_close_date:'',assigned_to:'',description:''});
  const [tasks, setTasks] = useState<Task[]>([]);
  const [showTaskForm,setShowTaskForm]=useState(false);
  const [editingTask,setEditingTask]=useState<Task|null>(null);
  const [savingTask,setSavingTask]=useState(false);
  const [taskDraft,setTaskDraft]=useState({title:'',description:'',due_at:'',priority:'normal',assigned_to:'',lead_id:'',opportunity_id:''});
  const [leadCount, setLeadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const canManageLeads = permissions.includes('crm.leads.manage');
  const canManageOpportunities = permissions.includes('crm.opportunities.manage');
  const canManagePipeline = permissions.includes('crm.pipeline.manage');
  const canManageTasks = permissions.includes('crm.tasks.manage');
  const canConvertLeads = canManageLeads && canManageOpportunities;
  const canAccessOperations = CRM_OPERATIONS_PERMISSIONS.some((perm) => permissions.includes(perm));
  const mainDashboardRoute =
    currentRoleKey && currentRoleKey !== 'crm_sales'
      ? getRouteForRole(currentRoleKey)
      : null;
  const activeCompany = companies.find(c => c.id === companyId);

  const loadCompanies = useCallback(async () => {
    if (!user?.id) {
      setCompanies([]);
      setCompanyId('');
      setLoading(false);
      return;
    }

    // Use exact company IDs from this user's active memberships. Slug normalization
    // can conflate legacy underscore/hyphen duplicate company records.
    const { data: membershipRows, error: membershipError } = await supabase
      .from('user_company_access')
      .select('company_id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .eq('membership_status', 'active');
    if (membershipError) throw membershipError;

    const accessibleCompanyIds = Array.from(new Set(
      (membershipRows || []).reduce<string[]>((ids, row) => {
        if (row.company_id) ids.push(row.company_id);
        return ids;
      }, [])
    ));

    if (!accessibleCompanyIds.length) {
      setCompanies([]);
      setCompanyId('');
      setLoading(false);
      return;
    }

    const { data, error: companyError } = await supabase
      .from('companies')
      .select('id,name,slug')
      .eq('is_active', true)
      .in('id', accessibleCompanyIds)
      .order('name');
    if (companyError) throw companyError;

    const allowed = data || [];
    setCompanies(allowed);
    setCompanyId(current =>
      allowed.some(c => c.id === current) ? current : (allowed[0]?.id || '')
    );
  }, [user?.id]);

  const loadWorkspace = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const [leadResult, stageResult, opportunityResult, taskResult, countResult, activityResult, memberResult, sourceResult] = await Promise.all([
        supabase.from('crm_leads').select('id,lead_number,full_name,organization_name,email,phone,status,estimated_value,currency,created_at,assigned_to,job_title,interest_description,expected_close_date').eq('company_id', id).order('created_at', { ascending: false }).limit(100),
        supabase.from('crm_pipeline_stages').select('id,name,stage_order,probability,is_won,is_lost').eq('company_id', id).eq('is_active', true).order('stage_order'),
        supabase.from('crm_opportunities').select('id,title,amount,currency,expected_close_date,stage_id,assigned_to,description,probability,crm_pipeline_stages(name,probability)').eq('company_id', id).order('created_at', { ascending: false }).limit(100),
        supabase.from('crm_tasks').select('id,title,description,due_at,priority,status,assigned_to,lead_id,opportunity_id').eq('company_id', id).order('due_at', { ascending: true }).limit(100),
        supabase.from('crm_leads').select('id', { count: 'exact', head: true }).eq('company_id', id),
        supabase.from('crm_activities').select('id,activity_type,subject,details,occurred_at,lead_id').eq('company_id',id).order('occurred_at',{ascending:false}).limit(100),
        supabase.from('user_company_access').select('user_id,profiles!user_company_access_user_id_fkey(display_name,email,first_name,last_name)').eq('company_id',id).eq('is_active',true).eq('membership_status','active'),
        supabase.from('crm_lead_sources').select('id,name,description,is_active').eq('company_id',id).order('name'),
      ]);
      const failure = leadResult.error || stageResult.error || opportunityResult.error || taskResult.error || countResult.error || activityResult.error || memberResult.error || sourceResult.error;
      if (failure) throw failure;
      setLeads(leadResult.data || []);
      setStages(stageResult.data || []);
      setLeadSources(sourceResult.data || []);
      setOpportunities((opportunityResult.data || []).map((row: any) => ({
        ...row,
        crm_pipeline_stages: Array.isArray(row.crm_pipeline_stages)
          ? (row.crm_pipeline_stages[0] ?? null)
          : row.crm_pipeline_stages
      })) as Opportunity[]);
      setTasks(taskResult.data || []);
      setLeadCount(countResult.count || 0);
      setActivities(activityResult.data || []);
      setMembers((memberResult.data || []).map((row:any)=>({id:row.user_id,display_name:row.profiles?.display_name || [row.profiles?.first_name,row.profiles?.last_name].filter(Boolean).join(' ') || row.profiles?.email || 'Team member',email:row.profiles?.email || null})));
    } catch (e: any) {
      setError(e?.message || 'Unable to load CRM data. Check your company access and database policies.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadCompanies().catch(e => setError(e.message || 'Unable to load companies.')); }, [loadCompanies]);
  useEffect(() => { if (companyId) loadWorkspace(companyId); }, [companyId, loadWorkspace]);

  const filteredLeads = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return leads;
    return leads.filter(l => [l.full_name, l.organization_name, l.email, l.phone, l.lead_number]
      .some(v => String(v || '').toLowerCase().includes(term)));
  }, [leads, search]);


  const saveLead = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!companyId || !canManageLeads || !draft.full_name.trim()) return;
    setSavingLead(true); setFormError('');
    try {
      const leadPayload = {
        company_id: companyId, full_name: draft.full_name.trim(),
        organization_name: draft.organization_name.trim() || null,
        email: draft.email.trim() || null, phone: draft.phone.trim() || null,
        job_title: draft.job_title.trim() || null,
        interest_description: draft.interest_description.trim() || null,
        estimated_value: draft.estimated_value ? Number(draft.estimated_value) : null,
        currency: draft.currency, expected_close_date: draft.expected_close_date || null,
        source_id:draft.source_id||null, assigned_to: draft.assigned_to || null, status: editingLead ? editingLead.status : 'new', created_by: user?.id || null
      };
      const {created_by: _creator, ...updatePayload} = leadPayload;
      const {error:saveError}=editingLead
        ? await supabase.from('crm_leads').update(updatePayload).eq('id',editingLead.id).eq('company_id',companyId)
        : await supabase.from('crm_leads').insert(leadPayload);
      if (saveError) throw saveError;
      setEditingLead(null);
      setShowLeadForm(false);
      setDraft({full_name:'',organization_name:'',email:'',phone:'',job_title:'',interest_description:'',estimated_value:'',currency:'NGN',expected_close_date:'',assigned_to:'',source_id:''});
      await loadWorkspace(companyId);
    } catch (e: any) { setFormError(e?.message || 'Unable to save lead.'); }
    finally { setSavingLead(false); }
  };

  const beginEditLead = (lead: Lead) => {
    setEditingLead(lead);
    setDraft({full_name:lead.full_name,organization_name:lead.organization_name||'',email:lead.email||'',phone:lead.phone||'',job_title:lead.job_title||'',interest_description:lead.interest_description||'',estimated_value:lead.estimated_value==null?'':String(lead.estimated_value),currency:lead.currency||'NGN',expected_close_date:lead.expected_close_date||'',assigned_to:lead.assigned_to||'',source_id:lead.source_id||''});
    setFormError('');
    setShowLeadForm(true);
  };

  const openTaskForm = (task?:Task) => {
    setEditingTask(task||null);
    setTaskDraft(task?{
      title:task.title,description:task.description||'',due_at:task.due_at?new Date(task.due_at).toISOString().slice(0,16):'',
      priority:task.priority||'normal',assigned_to:task.assigned_to||'',lead_id:task.lead_id||'',opportunity_id:task.opportunity_id||''
    }:{title:'',description:'',due_at:'',priority:'normal',assigned_to:'',lead_id:'',opportunity_id:''});
    setError('');
    setShowTaskForm(true);
  };

  const saveTask = async (event:React.FormEvent) => {
    event.preventDefault();
    if(!companyId||!canManageTasks||!taskDraft.title.trim()) return;
    setSavingTask(true);
    try{
      const payload={
        company_id:companyId,title:taskDraft.title.trim(),description:taskDraft.description.trim()||null,
        due_at:taskDraft.due_at?new Date(taskDraft.due_at).toISOString():null,
        priority:taskDraft.priority,assigned_to:taskDraft.assigned_to||null,
        lead_id:taskDraft.lead_id||null,opportunity_id:taskDraft.opportunity_id||null
      };
      const result=editingTask
        ? await supabase.from('crm_tasks').update(payload).eq('id',editingTask.id).eq('company_id',companyId)
        : await supabase.from('crm_tasks').insert({...payload,created_by:user?.id||null});
      if(result.error) throw result.error;
      setShowTaskForm(false);setEditingTask(null);
      await loadWorkspace(companyId);
    }catch(e:any){setError(e?.message||'Unable to save task.');}
    finally{setSavingTask(false);}
  };

  const toggleTaskCompletion = async(task:Task) => {
    if(!canManageTasks) return;
    const completing=task.status.toLowerCase()!=='completed';
    const {error:taskError}=await supabase.from('crm_tasks').update({
      status:completing?'completed':'open',
      completed_at:completing?new Date().toISOString():null
    }).eq('id',task.id).eq('company_id',companyId);
    if(taskError){setError(taskError.message);return;}
    await loadWorkspace(companyId);
  };

  const saveActivity = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!companyId || !permissions.includes('crm.activities.manage') || !activityDraft.subject.trim()) return;
    setSavingActivity(true);
    try {
      const {error:activityError}=await supabase.from('crm_activities').insert({
        company_id:companyId,lead_id:activityDraft.lead_id||null,
        activity_type:activityDraft.activity_type,subject:activityDraft.subject.trim(),
        details:activityDraft.details.trim()||null,occurred_at:new Date().toISOString(),created_by:user?.id||null
      });
      if(activityError) throw activityError;
      setActivityDraft({activity_type:'call',subject:'',details:'',lead_id:''});
      await loadWorkspace(companyId);
    } catch(e:any){setError(e?.message||'Unable to save activity.');}
    finally{setSavingActivity(false);}
  };

  const openOpportunityForm = (item?: Opportunity) => {
    setEditingOpportunity(item || null);
    setOpportunityDraft(item ? {
      title:item.title,amount:item.amount==null?'':String(item.amount),currency:item.currency||'NGN',
      stage_id:item.stage_id,expected_close_date:item.expected_close_date||'',
      assigned_to:item.assigned_to||'',description:item.description||''
    } : {
      title:'',amount:'',currency:'NGN',stage_id:stages.find(s=>!s.is_won&&!s.is_lost)?.id||stages[0]?.id||'',
      expected_close_date:'',assigned_to:'',description:''
    });
    setError('');
    setShowOpportunityForm(true);
  };

  const saveOpportunity = async (event: React.FormEvent) => {
    event.preventDefault();
    if(!companyId||!canManageOpportunities||!opportunityDraft.title.trim()||!opportunityDraft.stage_id) return;
    setSavingOpportunity(true);
    try {
      const stage=stages.find(s=>s.id===opportunityDraft.stage_id);
      if(!stage) throw new Error('Select a valid pipeline stage.');
      const payload={
        company_id:companyId,title:opportunityDraft.title.trim(),
        amount:opportunityDraft.amount===''?null:Number(opportunityDraft.amount),
        currency:opportunityDraft.currency,stage_id:stage.id,probability:stage.probability,
        expected_close_date:opportunityDraft.expected_close_date||null,
        assigned_to:opportunityDraft.assigned_to||null,
        description:opportunityDraft.description.trim()||null
      };
      const result=editingOpportunity
        ? await supabase.from('crm_opportunities').update(payload).eq('id',editingOpportunity.id).eq('company_id',companyId)
        : await supabase.from('crm_opportunities').insert({...payload,created_by:user?.id||null});
      if(result.error) throw result.error;
      setShowOpportunityForm(false);setEditingOpportunity(null);
      await loadWorkspace(companyId);
    } catch(e:any){setError(e?.message||'Unable to save opportunity.');}
    finally{setSavingOpportunity(false);}
  };

  const moveOpportunity = async (item:Opportunity,stageId:string) => {
    if(!canManageOpportunities||stageId===item.stage_id) return;
    const stage=stages.find(s=>s.id===stageId);
    if(!stage) return;
    const {error:moveError}=await supabase.from('crm_opportunities').update({
      stage_id:stage.id,probability:stage.probability
    }).eq('id',item.id).eq('company_id',companyId);
    if(moveError){setError(moveError.message);return;}
    await loadWorkspace(companyId);
  };

  const convertLead = async (lead: Lead) => {
    if (!canConvertLeads || !companyId || !stages.length || lead.status === 'converted' || convertingLeadIds.has(lead.id)) return;
    setConvertingLeadIds(current => new Set(current).add(lead.id));
    setError('');
    try {
      // The database function performs the conversion atomically and is idempotent.
      const { error: conversionError } = await (supabase as any).rpc('crm_convert_lead_to_opportunity', {
        p_company_id: companyId,
        p_lead_id: lead.id
      });
      if (conversionError) throw conversionError;
      await loadWorkspace(companyId);
    } catch (e: any) {
      setError(e?.message || 'Unable to convert this lead.');
    } finally {
      setConvertingLeadIds(current => {
        const next = new Set(current);
        next.delete(lead.id);
        return next;
      });
    }
  };

  const addLeadSource = async (event:React.FormEvent) => {
    event.preventDefault();
    if(!companyId||!permissions.includes('crm.settings.manage')||!sourceName.trim()) return;
    setSavingSettings(true);
    try{
      const {error:sourceError}=await supabase.from('crm_lead_sources').insert({
        company_id:companyId,name:sourceName.trim(),description:sourceDescription.trim()||null,created_by:user?.id||null
      });
      if(sourceError) throw sourceError;
      setSourceName('');setSourceDescription('');
      await loadWorkspace(companyId);
    }catch(e:any){setError(e?.message||'Unable to add lead source.');}
    finally{setSavingSettings(false);}
  };

  const addPipelineStage = async (event:React.FormEvent) => {
    event.preventDefault();
    if(!companyId||!permissions.includes('crm.pipeline.manage')||!stageDraft.name.trim()) return;
    setSavingSettings(true);
    try{
      const nextOrder=Math.max(0,...stages.map(s=>s.stage_order))+10;
      const probability=Math.min(100,Math.max(0,Number(stageDraft.probability)));
      const {error:stageError}=await supabase.from('crm_pipeline_stages').insert({
        company_id:companyId,name:stageDraft.name.trim(),stage_order:nextOrder,probability
      });
      if(stageError) throw stageError;
      setStageDraft({name:'',probability:'50'});
      await loadWorkspace(companyId);
    }catch(e:any){setError(e?.message||'Unable to add pipeline stage.');}
    finally{setSavingSettings(false);}
  };

  const reportStats = {
    won:opportunities.filter(o=>stages.find(s=>s.id===o.stage_id)?.is_won).length,
    lost:opportunities.filter(o=>stages.find(s=>s.id===o.stage_id)?.is_lost).length,
    open:opportunities.filter(o=>{const s=stages.find(x=>x.id===o.stage_id);return !s?.is_won&&!s?.is_lost;}).length,
    overdue:tasks.filter(t=>t.due_at&&new Date(t.due_at)<new Date()&&!['completed','cancelled'].includes(t.status.toLowerCase())).length,
    completedTasks:tasks.filter(t=>t.status.toLowerCase()==='completed').length
  };

  const currencyTotals = (items: Opportunity[]) => Array.from(new Set(items.map(item => item.currency || 'NGN')))
    .sort().map(currency => money(items.filter(item => (item.currency || 'NGN') === currency)
      .reduce((sum, item) => sum + Number(item.amount || 0), 0), currency));
  const pipelineValueLabel = currencyTotals(opportunities).join(' · ') || money(0, 'NGN');
  const openTasks = tasks.filter(t => !['completed', 'cancelled'].includes(t.status.toLowerCase())).length;
  const overdueTasks = tasks.filter(t => t.due_at && new Date(t.due_at) < new Date() && !['completed', 'cancelled'].includes(t.status.toLowerCase())).length;

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-slate-900 selection:bg-emerald-100">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-slate-800 bg-[#10251f] text-white lg:flex lg:flex-col">
        <div className="flex h-20 items-center gap-3 border-b border-white/10 px-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500 text-white shadow-lg shadow-emerald-950/30"><BriefcaseBusiness size={20}/></div>
          <div><p className="font-bold tracking-tight text-white">Business CRM</p><p className="text-xs text-emerald-200/60">Sales workspace</p></div>
        </div>
        <div className="px-4 py-5">
          <p className="mb-3 px-3 text-[10px] font-bold tracking-[.16em] text-emerald-200/50">WORKSPACE</p>
          <nav className="space-y-1">
            {nav.map(item => {
              const Icon = item.icon;
              const disabled =
                (item.id === 'settings' && !permissions.includes('crm.settings.manage') && !canManagePipeline) ||
                (item.id === 'my-marketing' && !permissions.includes('crm.capture'));
              return <button key={item.id} onClick={() => {
                if (disabled) return;
                if (item.id === 'my-marketing') {
                  navigate('/my-marketing');
                  return;
                }
                setTab(item.id);
              }} disabled={disabled}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${tab === item.id ? 'bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-300/20' : 'text-slate-300 hover:bg-white/5 hover:text-white'} ${disabled ? 'hidden' : ''}`}>
                <Icon size={17}/>{item.label}
              </button>;
            })}
          </nav>
        </div>
        <div className="mt-auto border-t border-white/10 p-4">
          <div className="mb-3 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
            <p className="text-xs font-semibold text-white">{profile?.display_name || user?.email || 'Signed in'}</p>
            <p className="mt-1 text-[11px] text-emerald-200/50">Authorized CRM user</p>
          </div>
          <button onClick={() => logout()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white"><LogOut size={16}/> Sign out</button>
        </div>
      </aside>

      <main className="lg:pl-64">
        <header className="sticky top-0 z-10 flex min-h-20 flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-5 py-4 shadow-sm shadow-slate-200/30 backdrop-blur-xl sm:px-8">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Customer relationship management</p><h1 className="mt-1 text-xl font-bold tracking-tight">{nav.find(n => n.id === tab)?.label}</h1></div>
          <div className="flex flex-wrap items-center gap-3">
            <ContextualQuestionHint variant="header" hintId="crm-sales" title="Open CRM Sales guide" />
            {canAccessOperations && (
              <button
                type="button"
                onClick={() => navigate('/crm/operations')}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
              >
                <Settings2 size={16} /> CRM Operations
              </button>
            )}
            {mainDashboardRoute && mainDashboardRoute !== '/crm' && mainDashboardRoute !== '/login' && (
              <button type="button" onClick={() => navigate(mainDashboardRoute)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800">
                <LayoutDashboard size={16}/> Main dashboard
              </button>
            )}
            <label className="relative">
              <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              <select aria-label="Select company" value={companyId} onChange={e => setCompanyId(e.target.value)} className="h-10 max-w-[220px] appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm font-semibold outline-none focus:border-emerald-600">
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"/>
            </label>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] p-5 sm:p-8">
          {hasRole('crm_sales') && (
            <div className="mb-6">
              <DailyAttendanceWidget />
            </div>
          )}
          {error && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          {!companies.length && !loading && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Your account does not currently have an active company membership for CRM.</div>}
          {loading ? <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-slate-500"><Loader2 className="animate-spin" size={18}/> Loading company CRM…</div> : activeCompany && <>
            {tab === 'overview' && <>
              <div className="mb-7 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Good to see you.</h2><p className="mt-1 text-sm text-slate-500">Here is the current sales picture for {activeCompany.name}.</p></div><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">Company workspace</span></div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Metric label="Total leads" value={String(leadCount)} icon={<Users size={18}/>} hint="Registered prospects"/>
                <Metric label="Open opportunities" value={String(opportunities.length)} icon={<BriefcaseBusiness size={18}/>} hint="Active deal records"/>
                <Metric label="Pipeline value" value={pipelineValueLabel} icon={<CircleDollarSign size={18}/>} hint="Separated by currency; no FX conversion"/>
                <Metric label="Open tasks" value={String(openTasks)} icon={<ClipboardList size={18}/>} hint={overdueTasks ? `${overdueTasks} overdue` : 'No overdue tasks detected'}/>
              </div>
              <div className="mt-7 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/30"><div className="mb-4 flex items-center justify-between"><div><h3 className="font-bold">Recent leads</h3><p className="mt-1 text-xs text-slate-500">Latest prospects added to this company</p></div><button onClick={() => setTab('leads')} className="text-xs font-semibold text-emerald-700">View all <ArrowUpRight className="inline" size={13}/></button></div><LeadRows leads={leads.slice(0,5)} onConvert={canConvertLeads ? convertLead : undefined} onEdit={canManageLeads ? beginEditLead : undefined} members={members}/></section>
                <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Pipeline stages</h3><p className="mt-1 text-xs text-slate-500">Opportunity distribution by stage</p><div className="mt-5 space-y-4">{stages.map(stage => {const count=opportunities.filter(o=>o.stage_id===stage.id).length;return <div key={stage.id}><div className="mb-1.5 flex justify-between text-xs"><span className="font-medium text-slate-700">{stage.name}</span><span className="text-slate-500">{count}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{width:`${Math.min(100,count/Math.max(1,opportunities.length)*100)}%`}}/></div></div>})}</div></section>
              </div>
            </>}
            {tab === 'leads' && <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/30"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5"><div><h2 className="font-bold">Leads register</h2><p className="mt-1 text-xs text-slate-500">{leadCount} leads in {activeCompany.name}</p></div><div className="flex flex-wrap gap-2"><div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search leads…" className="h-10 w-64 max-w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"/></div>{canManageLeads && <button onClick={()=>{setEditingLead(null);setDraft({full_name:'',organization_name:'',email:'',phone:'',job_title:'',interest_description:'',estimated_value:'',currency:'NGN',expected_close_date:'',assigned_to:'',source_id:''});setFormError('');setShowLeadForm(true);}} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white"><Plus size={15} className="mr-1 inline"/>Add lead</button>}</div></div><LeadRows leads={filteredLeads} onConvert={canConvertLeads ? convertLead : undefined} onEdit={canManageLeads ? beginEditLead : undefined} members={members}/></section>}
            {tab === 'pipeline' && <section><div className="mb-4 flex items-center justify-between gap-3"><p className="text-sm text-slate-500">Move deals between stages using each card's stage selector.</p>{canManageOpportunities&&<button onClick={()=>openOpportunityForm()} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white"><Plus size={15} className="mr-1 inline"/>Add opportunity</button>}</div><div className="grid gap-4 xl:grid-cols-4">{stages.map(stage => {const items=opportunities.filter(o=>o.stage_id===stage.id);return <div key={stage.id} className="min-h-64 rounded-2xl border border-slate-200 bg-slate-100/70 p-3"><div className="mb-3 flex items-center justify-between px-1"><div><h3 className="text-sm font-bold">{stage.name}</h3><p className="text-[11px] text-slate-500">{stage.probability}% probability</p></div><span className="rounded-full bg-white px-2 py-1 text-xs font-semibold">{items.length}</span></div><div className="space-y-2">{items.map(item=><div key={item.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-sm font-semibold">{item.title}</p><p className="mt-2 text-sm font-bold text-emerald-700">{money(Number(item.amount||0),item.currency)}</p>{item.expected_close_date&&<p className="mt-1 text-[11px] text-slate-500">Close {new Date(item.expected_close_date).toLocaleDateString()}</p>}{canManageOpportunities&&<><label className="mt-3 block text-[11px] font-semibold text-slate-500">Move to stage<select value={item.stage_id} onChange={e=>moveOpportunity(item,e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs">{stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><button onClick={()=>openOpportunityForm(item)} className="mt-2 text-xs font-semibold text-emerald-700">Edit deal</button></>}</div>)}</div></div>})}</div></section>}
            {tab === 'opportunities' && <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Opportunities</h2><p className="mt-1 text-xs text-slate-500">Manage deal value, ownership and expected close dates.</p></div>{canManageOpportunities&&<button onClick={()=>openOpportunityForm()} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white"><Plus size={15} className="mr-1 inline"/>Add opportunity</button>}</div>{opportunities.length ? <div className="space-y-3">{opportunities.map(o=><div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3"><div className="min-w-0"><p className="text-sm font-semibold">{o.title}</p><p className="mt-1 text-xs text-slate-500">{o.crm_pipeline_stages?.name || 'Unstaged'} · {o.expected_close_date || 'No close date'}</p></div><div className="flex items-center gap-3"><strong className="text-sm text-emerald-700">{money(Number(o.amount||0),o.currency)}</strong>{canManageOpportunities&&<button onClick={()=>openOpportunityForm(o)} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Edit</button>}</div></div>)}</div> : <Empty title="No opportunities yet" detail="Create an opportunity or convert a lead into a deal."/>}</section>}
            {tab === 'tasks' && <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">Tasks & follow-ups</h2><p className="mt-1 text-xs text-slate-500">{openTasks} open · {overdueTasks} overdue</p></div>{canManageTasks&&<button onClick={()=>openTaskForm()} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white"><Plus size={15} className="mr-1 inline"/>Add task</button>}</div>{tasks.length ? <div className="space-y-3">{tasks.map(t=><div key={t.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3"><div className="min-w-0"><p className="text-sm font-semibold">{t.title}</p><p className="mt-1 text-xs text-slate-500">{t.due_at ? new Date(t.due_at).toLocaleString() : 'No due date'} · {members.find(m=>m.id===t.assigned_to)?.display_name||'Unassigned'}</p>{t.description&&<p className="mt-1 text-xs text-slate-500">{t.description}</p>}</div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{t.status} · {t.priority}</span>{canManageTasks&&<><button onClick={()=>toggleTaskCompletion(t)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold">{t.status.toLowerCase()==='completed'?'Reopen':'Complete'}</button><button onClick={()=>openTaskForm(t)} className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold">Edit</button></>}</div></div>)}</div> : <Empty title="No tasks yet" detail="Create follow-up tasks and assign them to your team."/>}</section>}
            {tab === 'activities' && <section className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]"><form onSubmit={saveActivity} className="h-fit rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold">Log an activity</h2><p className="mt-1 text-xs text-slate-500">Record a call, meeting, email or note.</p><label className="mt-4 block text-xs font-semibold">Type<select value={activityDraft.activity_type} onChange={e=>setActivityDraft(p=>({...p,activity_type:e.target.value}))} className="mt-1 w-full rounded-lg border p-2.5"><option value="call">Call</option><option value="meeting">Meeting</option><option value="email">Email</option><option value="note">Note</option><option value="whatsapp">WhatsApp</option></select></label><label className="mt-3 block text-xs font-semibold">Related lead<select value={activityDraft.lead_id} onChange={e=>setActivityDraft(p=>({...p,lead_id:e.target.value}))} className="mt-1 w-full rounded-lg border p-2.5"><option value="">No linked lead</option>{leads.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>)}</select></label><label className="mt-3 block text-xs font-semibold">Subject<input required value={activityDraft.subject} onChange={e=>setActivityDraft(p=>({...p,subject:e.target.value}))} className="mt-1 w-full rounded-lg border p-2.5"/></label><label className="mt-3 block text-xs font-semibold">Notes<textarea rows={4} value={activityDraft.details} onChange={e=>setActivityDraft(p=>({...p,details:e.target.value}))} className="mt-1 w-full rounded-lg border p-2.5"/></label><button disabled={savingActivity||!permissions.includes('crm.activities.manage')} className="mt-4 rounded-xl bg-[#087f5b] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{savingActivity?'Saving…':'Save activity'}</button></form><div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold">Activity timeline</h2><div className="mt-4 divide-y divide-slate-100">{activities.map(a=><div key={a.id} className="py-3"><div className="flex justify-between gap-2"><p className="text-sm font-semibold">{a.subject}</p><span className="text-xs capitalize text-slate-500">{a.activity_type}</span></div><p className="mt-1 text-xs text-slate-500">{new Date(a.occurred_at).toLocaleString()}</p>{a.details&&<p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{a.details}</p>}</div>)}{!activities.length&&<Empty title="No activities recorded" detail="Calls, meetings and notes will appear here."/>}</div></div></section>}
            {tab === 'reports' && <section className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold tracking-tight">Sales performance</h2><p className="mt-1 text-sm text-slate-500">A live snapshot of the selected company's CRM records.</p></div><span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500">Based on loaded CRM records</span></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Total leads" value={String(leadCount)} icon={<Users size={18}/>} hint="All registered prospects"/><Metric label="Open deals" value={String(reportStats.open)} icon={<BriefcaseBusiness size={18}/>} hint="Not won or lost"/><Metric label="Won deals" value={String(reportStats.won)} icon={<CheckCircle2 size={18}/>} hint="Deals in won stages"/><Metric label="Completed tasks" value={String(reportStats.completedTasks)} icon={<ClipboardList size={18}/>} hint="Marked as completed"/></div><div className="grid gap-5 xl:grid-cols-2"><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Pipeline by stage</h3><p className="mt-1 text-xs text-slate-500">Opportunity count and value per stage</p><div className="mt-5 space-y-4">{stages.map(s=>{const items=opportunities.filter(o=>o.stage_id===s.id);const totals=Array.from(new Set(items.map(o=>o.currency))).map(currency=>money(items.filter(o=>o.currency===currency).reduce((n,o)=>n+Number(o.amount||0),0),currency));return <div key={s.id}><div className="mb-1.5 flex justify-between gap-3 text-xs"><span className="font-semibold">{s.name}</span><span className="text-right text-slate-500">{items.length} deals{totals.length>0?' · '+totals.join(' / '):''}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-600" style={{width:Math.min(100,items.length/Math.max(1,opportunities.length)*100)+'%'}}/></div></div>})}</div></div><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Team follow-up</h3><p className="mt-1 text-xs text-slate-500">Task completion and workload snapshot</p><div className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Completed tasks</p><p className="mt-2 text-2xl font-bold">{reportStats.completedTasks}</p></div><div className="rounded-xl bg-amber-50 p-4"><p className="text-xs text-amber-700">Overdue tasks</p><p className="mt-2 text-2xl font-bold text-amber-900">{reportStats.overdue}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Activities logged</p><p className="mt-2 text-2xl font-bold">{activities.length}</p></div><div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Won deals</p><p className="mt-2 text-2xl font-bold">{reportStats.won}</p></div></div><p className="mt-3 text-[11px] text-slate-400">Amounts remain separated by currency; no exchange-rate conversion is applied.</p></div></div></section>}
            {tab === 'settings' && <section className="space-y-5"><div><h2 className="text-2xl font-bold tracking-tight">CRM settings</h2><p className="mt-1 text-sm text-slate-500">Configure sources and sales stages for {activeCompany.name}.</p></div><div className="grid gap-5 xl:grid-cols-2"><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Lead sources</h3><p className="mt-1 text-xs text-slate-500">Track where new enquiries originate.</p><form onSubmit={addLeadSource} className="mt-4 space-y-3"><input required value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="e.g. Website, Referral, Instagram" className="w-full rounded-xl border border-slate-200 p-3 text-sm"/><input value={sourceDescription} onChange={e=>setSourceDescription(e.target.value)} placeholder="Optional description" className="w-full rounded-xl border border-slate-200 p-3 text-sm"/><button disabled={savingSettings||!permissions.includes('crm.settings.manage')} className="rounded-xl bg-[#087f5b] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Plus size={14} className="mr-1 inline"/>Add source</button></form><div className="mt-5 divide-y divide-slate-100">{leadSources.map(s=><div key={s.id} className="flex items-center justify-between py-3"><div><p className="text-sm font-semibold">{s.name}</p>{s.description&&<p className="text-xs text-slate-500">{s.description}</p>}</div><span className="text-xs text-slate-400">{s.is_active?'Active':'Inactive'}</span></div>)}{!leadSources.length&&<p className="py-4 text-sm text-slate-400">No lead sources configured yet.</p>}</div></div><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Pipeline stages</h3><p className="mt-1 text-xs text-slate-500">Add stages to the current company's sales pipeline.</p><form onSubmit={addPipelineStage} className="mt-4 grid gap-3 sm:grid-cols-[1fr_120px_auto]"><input required value={stageDraft.name} onChange={e=>setStageDraft(p=>({...p,name:e.target.value}))} placeholder="New stage name" className="min-w-0 rounded-xl border border-slate-200 p-3 text-sm"/><input type="number" min="0" max="100" value={stageDraft.probability} onChange={e=>setStageDraft(p=>({...p,probability:e.target.value}))} aria-label="Probability percent" className="rounded-xl border border-slate-200 p-3 text-sm"/><button disabled={savingSettings||!canManagePipeline} className="rounded-xl bg-[#087f5b] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Plus size={14} className="mr-1 inline"/>Add</button></form><div className="mt-5 divide-y divide-slate-100">{stages.map(s=><div key={s.id} className="flex items-center justify-between py-3"><div><p className="text-sm font-semibold">{s.stage_order}. {s.name}</p><p className="text-xs text-slate-500">{s.probability}% probability</p></div><span className="text-xs text-slate-400">{s.is_won?'Won':s.is_lost?'Lost':'Active'}</span></div>)}</div></div></div></section>}

          </>}

          {showTaskForm && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4 backdrop-blur-sm"><form onSubmit={saveTask} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><div><h2 className="text-xl font-bold">{editingTask?'Edit task':'Create follow-up task'}</h2><p className="text-sm text-slate-500">Assign work within {activeCompany?.name}.</p></div><label className="block text-xs font-semibold">Task title<input required value={taskDraft.title} onChange={e=>setTaskDraft(p=>({...p,title:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><label className="block text-xs font-semibold">Description<textarea rows={3} value={taskDraft.description} onChange={e=>setTaskDraft(p=>({...p,description:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold">Due date and time<input type="datetime-local" value={taskDraft.due_at} onChange={e=>setTaskDraft(p=>({...p,due_at:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><label className="block text-xs font-semibold">Priority<select value={taskDraft.priority} onChange={e=>setTaskDraft(p=>({...p,priority:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div><label className="block text-xs font-semibold">Assign to<select value={taskDraft.assigned_to} onChange={e=>setTaskDraft(p=>({...p,assigned_to:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option value="">Unassigned</option>{members.map(m=><option key={m.id} value={m.id}>{m.display_name}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold">Related lead<select value={taskDraft.lead_id} onChange={e=>setTaskDraft(p=>({...p,lead_id:e.target.value,opportunity_id:''}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option value="">None</option>{leads.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>)}</select></label><label className="block text-xs font-semibold">Related opportunity<select value={taskDraft.opportunity_id} onChange={e=>setTaskDraft(p=>({...p,opportunity_id:e.target.value,lead_id:''}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option value="">None</option>{opportunities.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}</select></label></div><div className="flex justify-end gap-2"><button type="button" onClick={()=>setShowTaskForm(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button><button disabled={savingTask} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingTask?'Saving…':editingTask?'Update task':'Create task'}</button></div></form></div>}
          {showOpportunityForm && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={saveOpportunity} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><div><h2 className="text-xl font-bold">{editingOpportunity?'Edit opportunity':'Add opportunity'}</h2><p className="text-sm text-slate-500">This deal belongs to {activeCompany?.name}.</p></div><label className="block text-xs font-semibold">Deal title<input required value={opportunityDraft.title} onChange={e=>setOpportunityDraft(p=>({...p,title:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-semibold">Deal value<input type="number" min="0" step="0.01" value={opportunityDraft.amount} onChange={e=>setOpportunityDraft(p=>({...p,amount:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><label className="block text-xs font-semibold">Currency<select value={opportunityDraft.currency} onChange={e=>setOpportunityDraft(p=>({...p,currency:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option>NGN</option><option>USD</option><option>GBP</option><option>EUR</option></select></label><label className="block text-xs font-semibold">Pipeline stage<select required value={opportunityDraft.stage_id} onChange={e=>setOpportunityDraft(p=>({...p,stage_id:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm">{stages.map(s=><option key={s.id} value={s.id}>{s.name} ({s.probability}%)</option>)}</select></label><label className="block text-xs font-semibold">Expected close date<input type="date" value={opportunityDraft.expected_close_date} onChange={e=>setOpportunityDraft(p=>({...p,expected_close_date:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label></div><label className="block text-xs font-semibold">Deal owner<select value={opportunityDraft.assigned_to} onChange={e=>setOpportunityDraft(p=>({...p,assigned_to:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"><option value="">Unassigned</option>{members.map(m=><option key={m.id} value={m.id}>{m.display_name}</option>)}</select></label><label className="block text-xs font-semibold">Description<textarea rows={3} value={opportunityDraft.description} onChange={e=>setOpportunityDraft(p=>({...p,description:e.target.value}))} className="mt-1.5 w-full rounded-xl border p-2.5 text-sm"/></label><div className="flex justify-end gap-2"><button type="button" onClick={()=>setShowOpportunityForm(false)} className="rounded-xl border px-4 py-2 text-sm">Cancel</button><button disabled={savingOpportunity} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingOpportunity?'Saving…':editingOpportunity?'Update deal':'Save deal'}</button></div></form></div>}
          {showLeadForm && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4"><form onSubmit={saveLead} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><div><h2 className="text-xl font-bold">{editingLead ? 'Edit lead' : 'Add a new lead'}</h2><p className="text-sm text-slate-500">Create a prospect for {activeCompany?.name}.</p></div>{formError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}<div className="grid gap-3 sm:grid-cols-2">{[['full_name','Contact name *'],['organization_name','Organisation'],['email','Email'],['phone','Phone'],['job_title','Job title'],['estimated_value','Estimated value'],['expected_close_date','Expected close date']].map(([key,label])=><label key={key} className="text-xs font-semibold text-slate-600">{label}<input required={key==='full_name'} type={key==='email'?'email':key==='estimated_value'?'number':key==='expected_close_date'?'date':'text'} min={key==='estimated_value'?'0':undefined} step={key==='estimated_value'?'0.01':undefined} value={(draft as any)[key]} onChange={e=>setDraft(prev=>({...prev,[key]:e.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-600"/></label>)}<label className="text-xs font-semibold text-slate-600">Currency<select value={draft.currency} onChange={e=>setDraft(p=>({...p,currency:e.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"><option>NGN</option><option>USD</option><option>GBP</option><option>EUR</option></select></label></div><label className="block text-xs font-semibold text-slate-600">Lead source<select value={draft.source_id} onChange={e=>setDraft(p=>({...p,source_id:e.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 p-2.5 text-sm"><option value="">Not specified</option>{leadSources.filter(s=>s.is_active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label className="block text-xs font-semibold text-slate-600">Assign to<select value={draft.assigned_to} onChange={e=>setDraft(p=>({...p,assigned_to:e.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 p-2.5 text-sm"><option value="">Unassigned</option>{members.map(m=><option key={m.id} value={m.id}>{m.display_name}</option>)}</select></label><label className="block text-xs font-semibold text-slate-600">Interest / requirement<textarea rows={3} value={draft.interest_description} onChange={e=>setDraft(p=>({...p,interest_description:e.target.value}))} className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm"/></label><div className="flex justify-end gap-2"><button type="button" onClick={()=>setShowLeadForm(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={savingLead} className="rounded-xl bg-[#087f5b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingLead?'Saving…':editingLead?'Update lead':'Save lead'}</button></div></form></div>}
        </div>
      </main>
    </div>
  );
};

const Metric: React.FC<{label:string;value:string;icon:React.ReactNode;hint:string}> = ({label,value,icon,hint}) => <div className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">{label}</span><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">{icon}</span></div><p className="mt-4 text-2xl font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-slate-400">{hint}</p></div>;
const Empty: React.FC<{title:string;detail:string}> = ({title,detail}) => <div className="grid min-h-52 place-items-center text-center"><div><div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl bg-slate-100 text-slate-500"><ClipboardList size={20}/></div><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-slate-500">{detail}</p></div></div>;
const LeadRows: React.FC<{leads:Lead[];onConvert?:(lead:Lead)=>void;onEdit?:(lead:Lead)=>void;members?:CrmMember[]}> = ({leads,onConvert,onEdit,members=[]}) => leads.length ? <div className="divide-y divide-slate-100">{leads.map(l=><div key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{l.full_name}</p><p className="mt-0.5 truncate text-xs text-slate-500">{l.organization_name || l.email || l.phone || 'No company/contact details'}</p></div><div className="flex items-center gap-3"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium capitalize text-slate-600">{l.status.replaceAll('_',' ')}</span>{l.estimated_value ? <span className="text-xs font-semibold text-slate-700">{money(Number(l.estimated_value),l.currency)}</span> : null}{onEdit && <button onClick={()=>onEdit(l)} className="rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold">Edit</button>}{l.assigned_to && <span className="text-[11px] text-slate-500">{members.find(m=>m.id===l.assigned_to)?.display_name || 'Assigned'}</span>}{onConvert && l.status !== 'converted' && <button onClick={()=>onConvert(l)} className="rounded-lg border border-emerald-200 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50">Create deal</button>}</div></div>)}</div> : <Empty title="No leads yet" detail="New prospects added to this company will appear here."/>;
