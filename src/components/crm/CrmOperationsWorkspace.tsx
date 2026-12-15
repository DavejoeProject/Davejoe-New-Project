import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Building2, RefreshCw, Users, MapPin, GitMerge, FileCheck,
  MessageSquareWarning, ChartNoAxesCombined, UserRound
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';

type Company={company_id:string;company_name:string;company_slug:string};
type Lead={id:string;full_name:string;organization_name:string|null;phone:string|null;email:string|null;status:string;originator_id:string|null;assigned_to:string|null;created_at:string};
type Visit={id:string;visit_at:string;channel:string;outcome:string|null;notes:string|null;employee_id:string;account_id:string|null;site_id:string|null;contact_id:string|null};
type Account={id:string;name:string;relationship_status:string;area:string|null;city:string|null;originator_id:string|null;owner_id:string|null;linked_client_id:string|null};
type Contact={id:string;account_id:string;full_name:string;job_title:string|null;phone:string|null;email:string|null};
type Site={id:string;account_id:string;name:string;area:string|null;city:string|null;project_id:string|null};
type Duplicate={id:string;lead_id:string;candidate_lead_id:string;match_type:string;match_score:number;status:string;detected_at:string;review_reason:string|null};
type Contributor={id:string;employee_id:string;contribution_type:string;lead_id:string|null;opportunity_id:string|null;notes:string|null;recorded_at:string};
type Referral={id:string;source_company_id:string;target_company_id:string;source_lead_id:string|null;originator_id:string;customer_name:string;organization_name:string|null;phone:string|null;status:string;created_at:string;review_note:string|null};
type Opportunity={id:string;title:string;lead_id:string|null;stage_id:string;amount:number|null;currency:string;originator_id:string|null;assigned_to:string|null;account_id:string|null;outcome_status:string;lost_reason:string|null;deferred_reason:string|null;created_at:string};
type Link={id:string;opportunity_id:string;handoff_type:string;project_id:string|null;quotation_contract_id:string|null;inventory_sale_id:string|null;verification_status:string;verified_at:string|null;verification_note:string|null};
type Care={id:string;care_type:string;subject:string;description:string|null;status:string;owner_id:string|null;due_at:string|null;project_id:string|null;complaint_id:string|null;resolution_summary:string|null;created_at:string};
type Complaint={id:string;reference_no:string;subject:string;project_id:string;client_id:string;status:string};
type Score={company_id:string;employee_id:string;visits_logged:number;unique_sites_visited:number;leads_originated:number;leads_qualified:number;followups_completed:number;verified_transactions_sourced:number;additional_contributions:number};
type VisitSummary={visit_date:string;area:string;visits_completed:number;unique_sites:number;people_met:number;followups_requested:number;employee_id:string};
type Task={id:string;title:string;due_at:string|null;priority:string;status:string;assigned_to:string|null;created_by:string|null;lead_id:string|null;opportunity_id:string|null};
type Project={id:string;project_code:string;name:string};
type Quote={id:string;reference_no:string;title:string;document_type:string;status:string;project_id:string};
type Sale={id:string;sale_number:string;customer_name:string;business_unit:string;sale_date:string};
type Member={user_id:string;display_name:string;email:string|null;role_slug:string};
type Tab='overview'|'work-queue'|'visits'|'customers'|'duplicates'|'contributions'|'referrals'|'handoffs'|'aftercare'|'scorecards';

const fmt=(v?:string|null)=>v?new Date(v).toLocaleString('en-NG'):'—';
const inputClass='mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-600';

export const CrmOperationsWorkspace:React.FC=()=>{
 const {user,permissions}=useAuth();
 const navigate=useNavigate();
 const [companies,setCompanies]=useState<Company[]>([]);
 const [companyId,setCompanyId]=useState('');
 const [tab,setTab]=useState<Tab>('overview');
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [success,setSuccess]=useState('');
 const [leads,setLeads]=useState<Lead[]>([]);
 const [visits,setVisits]=useState<Visit[]>([]);
 const [tasks,setTasks]=useState<Task[]>([]);
 const [accounts,setAccounts]=useState<Account[]>([]);
 const [contacts,setContacts]=useState<Contact[]>([]);
 const [sites,setSites]=useState<Site[]>([]);
 const [duplicates,setDuplicates]=useState<Duplicate[]>([]);
 const [contributors,setContributors]=useState<Contributor[]>([]);
 const [referrals,setReferrals]=useState<Referral[]>([]);
 const [opportunities,setOpportunities]=useState<Opportunity[]>([]);
 const [links,setLinks]=useState<Link[]>([]);
 const [care,setCare]=useState<Care[]>([]);
 const [complaints,setComplaints]=useState<Complaint[]>([]);
 const [careDraft,setCareDraft]=useState({care_type:'satisfaction',subject:'',description:'',due_at:'',account_id:'',contact_id:'',project_id:'',complaint_id:'',owner_id:''});
 const [careResolutions,setCareResolutions]=useState<Record<string,string>>({});
 const [outcomeDrafts,setOutcomeDrafts]=useState<Record<string,{outcome:string;reason:string}>>({});
 const [scores,setScores]=useState<Score[]>([]);
 const [daily,setDaily]=useState<VisitSummary[]>([]);
 const [projects,setProjects]=useState<Project[]>([]);
 const [quotes,setQuotes]=useState<Quote[]>([]);
 const [sales,setSales]=useState<Sale[]>([]);
 const [members,setMembers]=useState<Member[]>([]);
 const [reviewReasons,setReviewReasons]=useState<Record<string,string>>({});
 const [correction,setCorrection]=useState({lead_id:'',new_originator_id:'',reason:'',evidence_ref:''});
 const [contributionDraft,setContributionDraft]=useState({record_type:'lead',record_id:'',employee_id:'',contribution_type:'inspection_support',notes:''});
 const [handoffDraft,setHandoffDraft]=useState({opportunity_id:'',handoff_type:'davejoe_project',record_id:''});
 const [handoffReasons,setHandoffReasons]=useState<Record<string,string>>({});
 const [referralReasons,setReferralReasons]=useState<Record<string,string>>({});
 const [referralAssignments,setReferralAssignments]=useState<Record<string,string>>({});

 const canReview=permissions.includes('crm.duplicates.review');
 const canCorrect=permissions.includes('crm.attribution.correct');
 const canVerify=permissions.includes('crm.transactions.verify');
 const canCross=permissions.includes('crm.cross_company.manage');
 const activeCompany=companies.find(c=>c.company_id===companyId);

 const loadCompanies=useCallback(async()=>{
   const {data,error:loadError}=await (supabase as any).rpc('crm_get_marketing_companies');
   if(loadError) throw loadError;
   const rows=(data||[]) as Company[];
   setCompanies(rows);
   setCompanyId(current=>rows.some(c=>c.company_id===current)?current:(rows[0]?.company_id||''));
   if(!rows.length) setLoading(false);
 },[]);

 const loadData=useCallback(async(id:string)=>{
   if(!id) return;
   setLoading(true); setError('');
   try{
     const [
       leadR,visitR,accountR,contactR,siteR,duplicateR,contributorR,referralR,opportunityR,
       linkR,careR,scoreR,dailyR,projectR,saleR,memberR,taskR
     ]=await Promise.all([
       supabase.from('crm_leads').select('id,full_name,organization_name,phone,email,status,originator_id,assigned_to,created_at').eq('company_id',id).order('created_at',{ascending:false}).limit(500),
       supabase.from('crm_visits').select('id,visit_at,channel,outcome,notes,employee_id,account_id,site_id,contact_id').eq('company_id',id).order('visit_at',{ascending:false}).limit(500),
       supabase.from('crm_accounts').select('id,name,relationship_status,area,city,originator_id,owner_id,linked_client_id').eq('company_id',id).order('name'),
       supabase.from('crm_contacts').select('id,account_id,full_name,job_title,phone,email').eq('company_id',id).order('full_name'),
       supabase.from('crm_sites').select('id,account_id,name,area,city,project_id').eq('company_id',id).order('name'),
       supabase.from('crm_duplicate_reviews').select('id,lead_id,candidate_lead_id,match_type,match_score,status,detected_at,review_reason').eq('company_id',id).eq('status','pending').order('detected_at',{ascending:false}),
       supabase.from('crm_contributors').select('id,employee_id,contribution_type,lead_id,opportunity_id,notes,recorded_at').eq('company_id',id).order('recorded_at',{ascending:false}).limit(500),
       supabase.from('crm_cross_company_referrals').select('id,source_company_id,target_company_id,source_lead_id,originator_id,customer_name,organization_name,phone,status,created_at,review_note').or('source_company_id.eq.'+id+',target_company_id.eq.'+id).order('created_at',{ascending:false}),
       supabase.from('crm_opportunities').select('id,title,lead_id,stage_id,amount,currency,originator_id,assigned_to,account_id,outcome_status,lost_reason,deferred_reason,created_at').eq('company_id',id).order('created_at',{ascending:false}).limit(500),
       supabase.from('crm_business_links').select('id,opportunity_id,handoff_type,project_id,quotation_contract_id,inventory_sale_id,verification_status,verified_at,verification_note').eq('company_id',id).order('created_at',{ascending:false}),
       supabase.from('crm_customer_care').select('id,care_type,subject,status,owner_id,due_at,project_id,complaint_id,created_at').eq('company_id',id).order('due_at',{ascending:true}),
       supabase.from('crm_employee_scorecards').select('company_id,employee_id,visits_logged,unique_sites_visited,leads_originated,leads_qualified,followups_completed,verified_transactions_sourced,additional_contributions').eq('company_id',id),
       supabase.from('crm_daily_visit_summary').select('employee_id,visit_date,area,visits_completed,unique_sites,people_met,followups_requested').eq('company_id',id).order('visit_date',{ascending:false}).limit(100),
       supabase.from('projects').select('id,project_code,name').eq('company_id',id).order('created_at',{ascending:false}).limit(500),
       (companies.find(co=>co.company_id===id)?.company_slug==='rehab-global-resources' ? supabase.from('inventory_sales').select('id,sale_number,customer_name,business_unit,sale_date').ilike('business_unit','%rehab%').order('sale_date',{ascending:false}).limit(500) : Promise.resolve({data:[],error:null})),
       (supabase as any).rpc('crm_get_marketing_members',{p_company_id:id}),
       supabase.from('crm_tasks').select('id,title,due_at,priority,status,assigned_to,created_by,lead_id,opportunity_id').eq('company_id',id).order('due_at',{ascending:true}).limit(500)
     ]);
     const fail=leadR.error||visitR.error||accountR.error||contactR.error||siteR.error||duplicateR.error||contributorR.error||referralR.error||opportunityR.error||linkR.error||careR.error||scoreR.error||dailyR.error||memberR.error||taskR.error;
     if(fail) throw fail;
     const accessibleProjectIds=(projectR.data||[]).map((p:any)=>p.id);
     const [quoteResult,complaintResult]=await Promise.all([
       accessibleProjectIds.length
         ? supabase.from('client_quotations_contracts').select('id,reference_no,title,document_type,status,project_id').in('project_id',accessibleProjectIds).limit(500)
         : Promise.resolve({data:[],error:null}),
       accessibleProjectIds.length
         ? supabase.from('client_requests_complaints').select('id,reference_no,subject,project_id,client_id,status').in('project_id',accessibleProjectIds).order('created_at',{ascending:false}).limit(500)
         : Promise.resolve({data:[],error:null})
     ]);
     if(quoteResult.error) throw quoteResult.error;
     if(complaintResult.error) throw complaintResult.error;
     setLeads((leadR.data||[]) as Lead[]); setVisits((visitR.data||[]) as Visit[]);
     setAccounts((accountR.data||[]) as Account[]); setContacts((contactR.data||[]) as Contact[]); setSites((siteR.data||[]) as Site[]);
     setDuplicates((duplicateR.data||[]) as Duplicate[]); setContributors((contributorR.data||[]) as Contributor[]);
     setReferrals((referralR.data||[]) as Referral[]); setOpportunities((opportunityR.data||[]) as Opportunity[]);
     setLinks((linkR.data||[]) as Link[]); setCare((careR.data||[]) as Care[]); setComplaints((complaintResult.data||[]) as Complaint[]);
     setScores((scoreR.data||[]) as Score[]); setDaily((dailyR.data||[]) as VisitSummary[]);
     setProjects((projectR.data||[]) as Project[]); setQuotes((quoteResult.data||[]) as Quote[]); setSales((saleR.data||[]) as Sale[]);

     setMembers((memberR.data||[]) as Member[]); setTasks((taskR.data||[]) as Task[]);
   }catch(e:any){setError(e?.message||'Unable to load CRM operations data.');}
   finally{setLoading(false);}
 },[companies]);

 useEffect(()=>{loadCompanies().catch((e:any)=>{setError(e?.message||'Unable to load companies.');setLoading(false);});},[loadCompanies]);
 useEffect(()=>{if(companyId) loadData(companyId);},[companyId,loadData]);

 const refresh=()=>{if(companyId) loadData(companyId);};
 const run=async(action:()=>Promise<void>,message:string)=>{
   setSaving(true);setError('');setSuccess('');
   try{await action();setSuccess(message);await loadData(companyId);}
   catch(e:any){setError(e?.message||'The requested operation failed.');}
   finally{setSaving(false);}
 };
 const person=(id:string|null)=>id?members.find(p=>p.user_id===id)?.display_name||id.slice(0,8): 'Unassigned';
 const leadName=(id:string|null)=>id?leads.find(l=>l.id===id)?.full_name||id.slice(0,8):'—';
 const opportunityName=(id:string|null)=>id?opportunities.find(o=>o.id===id)?.title||id.slice(0,8):'—';

 const resolveDuplicate=(item:Duplicate,decision:string)=>run(async()=>{
   const reason=reviewReasons[item.id]?.trim();
   if(!reason) throw new Error('Enter a review reason before resolving a duplicate.');
   const {error:rpcError}=await (supabase as any).rpc('crm_resolve_duplicate',{p_review_id:item.id,p_decision:decision,p_reason:reason});
   if(rpcError) throw rpcError;
 },'Duplicate review updated; both employee contribution histories remain recorded.');

 const correctAttribution=(event:React.FormEvent)=>{event.preventDefault();return run(async()=>{
   if(!correction.lead_id||!correction.new_originator_id||!correction.reason.trim()||!correction.evidence_ref.trim())
     throw new Error('Choose the lead and new originator, and provide reason and evidence.');
   const {error:rpcError}=await (supabase as any).rpc('crm_correct_lead_attribution',{
     p_lead_id:correction.lead_id,p_new_originator_id:correction.new_originator_id,
     p_reason:correction.reason.trim(),p_evidence_ref:correction.evidence_ref.trim()
   });
   if(rpcError) throw rpcError;
   setCorrection({lead_id:'',new_originator_id:'',reason:'',evidence_ref:''});
 },'Attribution correction saved with an audit record.');};

 const addContribution=(event:React.FormEvent)=>{event.preventDefault();return run(async()=>{
   if(!contributionDraft.record_id||!contributionDraft.employee_id) throw new Error('Choose a CRM record and employee.');
   const row:any={company_id:companyId,employee_id:contributionDraft.employee_id,
     contribution_type:contributionDraft.contribution_type,notes:contributionDraft.notes.trim()||null,recorded_by:user?.id};
   if(contributionDraft.record_type==='lead') row.lead_id=contributionDraft.record_id;
   else row.opportunity_id=contributionDraft.record_id;
   const {error:insertError}=await supabase.from('crm_contributors').insert(row);
   if(insertError) throw insertError;
   setContributionDraft({record_type:'lead',record_id:'',employee_id:'',contribution_type:'inspection_support',notes:''});
 },'Employee contribution recorded.');};

 const createHandoff=(event:React.FormEvent)=>{event.preventDefault();return run(async()=>{
   if(!handoffDraft.opportunity_id||!handoffDraft.record_id) throw new Error('Select the opportunity and verified business record.');
   const row:any={company_id:companyId,opportunity_id:handoffDraft.opportunity_id,handoff_type:handoffDraft.handoff_type,created_by:user?.id};
   if(handoffDraft.handoff_type==='davejoe_project') row.project_id=handoffDraft.record_id;
   else if(handoffDraft.handoff_type==='davejoe_quotation') row.quotation_contract_id=handoffDraft.record_id;
   else if(handoffDraft.handoff_type==='rehab_inventory_sale') row.inventory_sale_id=handoffDraft.record_id;
   const {error:insertError}=await supabase.from('crm_business_links').insert(row);
   if(insertError) throw insertError;
   setHandoffDraft({opportunity_id:'',handoff_type:activeCompany?.company_slug==='rehab-global-resources'?'rehab_inventory_sale':'davejoe_project',record_id:''});
 },'Business handoff linked and awaiting verification.');};

 const verifyHandoff=(link:Link,decision:string)=>run(async()=>{
   const reason=handoffReasons[link.id]||'';
   const {error:rpcError}=await (supabase as any).rpc('crm_verify_business_link',{
     p_business_link_id:link.id,p_decision:decision,p_reason:reason.trim()||null
   });
   if(rpcError) throw rpcError;
 },decision==='verified'?'Business record verified; customer-care follow-up has been created.':'Business handoff decision recorded.');

 const updateReferral=(r:Referral,decision:'accepted'|'rejected')=>run(async()=>{
   const reason=referralReasons[r.id]?.trim()||'Reviewed by destination company management';
   if(decision==='accepted'){
     const assignedTo=referralAssignments[r.id];
     if(!assignedTo) throw new Error('Select a destination-company follow-up owner before accepting.');
     const {error:rpcError}=await (supabase as any).rpc('crm_accept_cross_company_referral',{p_referral_id:r.id,p_assigned_to:assignedTo});
     if(rpcError) throw rpcError;
   }else{
     const {error:updateError}=await supabase.from('crm_cross_company_referrals').update({
       status:'rejected',review_note:reason,reviewed_by:user?.id,reviewed_at:new Date().toISOString()
     }).eq('id',r.id);
     if(updateError) throw updateError;
   }
 },decision==='accepted'?'Referral accepted and converted into a destination-company lead.':'Referral declined with a review note.');

 const assignLead=(lead:Lead,assignee:string)=>run(async()=>{
   if(!assignee) throw new Error('Choose an employee to own the follow-up.');
   const {error:updateError}=await supabase.from('crm_leads').update({assigned_to:assignee}).eq('id',lead.id).eq('company_id',companyId);
   if(updateError) throw updateError;
 },'Lead follow-up owner assigned. Original source attribution remains unchanged.');

 const assignTask=(task:Task,assignee:string)=>run(async()=>{
   if(!assignee) throw new Error('Choose an employee to assign this follow-up.');
   const {error:updateError}=await supabase.from('crm_tasks').update({assigned_to:assignee}).eq('id',task.id).eq('company_id',companyId);
   if(updateError) throw updateError;
 },'Follow-up task reassigned; assignment history and notification are recorded.');

 const createCustomerCare=(event:React.FormEvent)=>{event.preventDefault();return run(async()=>{
   if(!careDraft.subject.trim()||!careDraft.due_at) throw new Error('A subject and due date are required.');
   const {error:rpcError}=await (supabase as any).rpc('crm_create_customer_care',{
     p_company_id:companyId,
     p_care_type:careDraft.care_type,
     p_subject:careDraft.subject.trim(),
     p_due_at:new Date(careDraft.due_at).toISOString(),
     p_account_id:careDraft.account_id||null,
     p_contact_id:careDraft.contact_id||null,
     p_project_id:careDraft.project_id||null,
     p_complaint_id:careDraft.complaint_id||null,
     p_owner_id:careDraft.owner_id||null,
     p_description:careDraft.description.trim()||null
   });
   if(rpcError) throw rpcError;
   setCareDraft({care_type:'satisfaction',subject:'',description:'',due_at:'',account_id:'',contact_id:'',project_id:'',complaint_id:'',owner_id:''});
 },'Customer-care case and follow-up task created.');};

 const resolveCustomerCare=(item:Care)=>run(async()=>{
   const resolution=careResolutions[item.id]?.trim();
   if(!resolution) throw new Error('Enter a resolution summary before closing this case.');
   const {error:updateError}=await supabase.from('crm_customer_care').update({
     status:'resolved',resolution_summary:resolution,resolved_by:user?.id,resolved_at:new Date().toISOString()
   }).eq('id',item.id).eq('company_id',companyId);
   if(updateError) throw updateError;
 },'Customer-care case resolved with its history retained.');

 const setOpportunityOutcome=(item:Opportunity)=>run(async()=>{
   const draft=outcomeDrafts[item.id]||{outcome:'open',reason:''};
   const {error:rpcError}=await (supabase as any).rpc('crm_set_opportunity_outcome',{
     p_opportunity_id:item.id,p_outcome:draft.outcome,p_reason:draft.reason.trim()||null
   });
   if(rpcError) throw rpcError;
 },'Opportunity outcome updated. A Won outcome can only come from verified business handoff.');

 const runEscalation=()=>run(async()=>{
   const {error:rpcError}=await (supabase as any).rpc('crm_escalate_overdue_followups');
   if(rpcError) throw rpcError;
 },'Overdue follow-ups checked. Assigned employees and managers have been notified where escalation was due.');

 const nav:Array<{id:Tab;label:string;icon:React.ReactNode;visible?:boolean}>= [
   {id:'overview',label:'Overview',icon:<ChartNoAxesCombined size={16}/>},
   {id:'work-queue',label:'Admin work queue',icon:<FileCheck size={16}/>},
   {id:'visits',label:'Field visits',icon:<MapPin size={16}/>},
   {id:'customers',label:'Customers & sites',icon:<Users size={16}/>},
   {id:'duplicates',label:'Duplicate review',icon:<GitMerge size={16}/>,visible:canReview},
   {id:'contributions',label:'Contributions & attribution',icon:<UserRound size={16}/>},
   {id:'referrals',label:'Cross-company referrals',icon:<Building2 size={16}/>,visible:canCross},
   {id:'handoffs',label:'Business handoffs',icon:<FileCheck size={16}/>,visible:canVerify},
   {id:'aftercare',label:'After-sales',icon:<MessageSquareWarning size={16}/>},
   {id:'scorecards',label:'Staff scorecards',icon:<ChartNoAxesCombined size={16}/>}
 ];
 const pendingDuplicates=duplicates.length;
 const pendingReferrals=referrals.filter(r=>r.status==='pending'&&r.target_company_id===companyId).length;
 const openCare=care.filter(c=>!['resolved','closed'].includes(c.status)).length;
 const visibleTabs=nav.filter(n=>n.visible!==false);

 return <div className="min-h-screen bg-[#f4f7f6] text-slate-900">
   <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
     <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
       <div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Business Development</p><h1 className="text-xl font-bold">Marketing & CRM Operations</h1></div>
       <div className="flex flex-wrap items-center gap-2">
         <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm"><Building2 size={15}/><select aria-label="Company" value={companyId} onChange={e=>setCompanyId(e.target.value)} className="max-w-[200px] bg-transparent font-semibold outline-none">{companies.map(c=><option key={c.company_id} value={c.company_id}>{c.company_name}</option>)}</select></label>
         <button onClick={()=>navigate('/crm')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold"><ArrowLeft size={15}/>CRM</button>
         <button onClick={refresh} className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200" aria-label="Refresh"><RefreshCw size={15}/></button>
       </div>
     </div>
   </header>
   <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
     {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
     {success&&<div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{success}</div>}
     <nav className="flex gap-2 overflow-x-auto pb-1">{visibleTabs.map(t=><button key={t.id} onClick={()=>{setTab(t.id);setError('');setSuccess('');}} className={'inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold '+(tab===t.id?'bg-slate-900 text-white':'border border-slate-200 bg-white text-slate-600')}>{t.icon}{t.label}</button>)}</nav>
     {loading?<div className="grid min-h-56 place-items-center text-sm text-slate-500"><RefreshCw size={20} className="mb-2 animate-spin"/>Loading operations data…</div>:activeCompany&&<>
       {tab==='overview'&&<>
         <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
           <Metric label="Leads" value={String(leads.length)} detail="Registered opportunities" icon={<Users size={18}/>}/>
           <Metric label="Field visits" value={String(visits.length)} detail="Separate visit entries" icon={<MapPin size={18}/>}/>
           <Metric label="Pending duplicate reviews" value={String(pendingDuplicates)} detail="Needs management decision" icon={<GitMerge size={18}/>}/>
           <Metric label="Open after-sales cases" value={String(openCare)} detail="Customer retention queue" icon={<MessageSquareWarning size={18}/>}/>
         </div>
         <div className="grid gap-5 lg:grid-cols-2">
           <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between"><h3 className="font-bold">Daily field activity</h3><span className="text-xs text-slate-400">Africa/Lagos</span></div><div className="mt-4 divide-y divide-slate-100">{daily.slice(0,10).map((d,i)=><div key={i} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-semibold">{person(d.employee_id)}</p><p className="text-xs text-slate-500">{new Date(d.visit_date).toLocaleDateString('en-NG')}</p></div><div className="text-right text-xs text-slate-500">{d.visits_completed} visits · {d.unique_sites} sites · {d.people_met} contacts</div></div>)}{!daily.length&&<p className="py-6 text-sm text-slate-400">Field visit summaries will appear when employees begin recording visits.</p>}</div></section>
           <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Management work queue</h3><div className="mt-4 space-y-3">
             <QueueItem label="Duplicate review" value={String(pendingDuplicates)} onClick={()=>setTab('duplicates')} />
             <QueueItem label="Cross-company referrals awaiting acceptance" value={String(pendingReferrals)} onClick={()=>setTab('referrals')} />
             <QueueItem label="Open after-sales and retention cases" value={String(openCare)} onClick={()=>setTab('aftercare')} />
             <button onClick={runEscalation} disabled={saving} className="mt-2 w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm font-semibold text-amber-900 disabled:opacity-50">Check overdue follow-ups and notify authorised managers</button>
           </div></section>
         </div>
       </>}

       {tab==='work-queue'&&<div className="space-y-5">
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Opportunity outcomes</h3><p className="mt-1 text-sm text-slate-500">Lost, Deferred and Nurture require reasons. Won is reserved for verified business handoffs.</p><div className="mt-4 divide-y divide-slate-100">{opportunities.filter(o=>o.outcome_status!=='won').map(o=>{const draft=outcomeDrafts[o.id]||{outcome:o.outcome_status||'open',reason:''};return <div key={o.id} className="grid gap-2 py-3 md:grid-cols-[1fr_180px_1fr_auto] md:items-end"><div><p className="text-sm font-semibold">{o.title}</p><p className="mt-1 text-xs text-slate-500">{leadName(o.lead_id)} · {o.amount==null?'Value not set':new Intl.NumberFormat('en-NG',{style:'currency',currency:o.currency||'NGN',maximumFractionDigits:0}).format(o.amount)}</p></div><Field label="Outcome"><select value={draft.outcome} onChange={e=>setOutcomeDrafts(p=>({...p,[o.id]:{...draft,outcome:e.target.value}}))} className={inputClass}><option value="open">Open</option><option value="lost">Lost</option><option value="deferred">Deferred</option><option value="nurture">Nurture</option></select></Field><Field label="Reason (required for Lost / Deferred / Nurture)"><input value={draft.reason} onChange={e=>setOutcomeDrafts(p=>({...p,[o.id]:{...draft,reason:e.target.value}}))} className={inputClass}/></Field><button onClick={()=>setOpportunityOutcome(o)} disabled={saving||(['lost','deferred','nurture'].includes(draft.outcome)&&!draft.reason.trim())} className="rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-40">Save outcome</button></div>;})}{!opportunities.filter(o=>o.outcome_status!=='won').length&&<p className="py-6 text-sm text-slate-400">No open opportunities needing an outcome decision.</p>}</div></section>
         <div className="grid gap-5 xl:grid-cols-2">
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">New / unassigned leads</h3><p className="mt-1 text-sm text-slate-500">Assign a follow-up owner without changing the original employee source.</p><div className="mt-4 divide-y divide-slate-100">{leads.filter(l=>!l.assigned_to&&l.status!=='duplicate').map(l=><div key={l.id} className="py-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{l.full_name}</p><p className="text-xs text-slate-500">{l.organization_name||l.phone||l.email||'No contact detail'} · Source: {person(l.originator_id)}</p></div><select defaultValue="" aria-label={'Assign lead '+l.full_name} onChange={e=>e.target.value&&assignLead(l,e.target.value)} disabled={saving} className="max-w-[210px] rounded-lg border border-slate-200 px-2 py-2 text-xs"><option value="">Assign follow-up owner</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select></div></div>)}{!leads.some(l=>!l.assigned_to&&l.status!=='duplicate')&&<p className="py-6 text-sm text-slate-400">No unassigned leads at present.</p>}</div></section>
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Follow-up task queue</h3><p className="mt-1 text-sm text-slate-500">Reassign work and review overdue tasks.</p><div className="mt-4 divide-y divide-slate-100">{tasks.filter(t=>!['completed','cancelled'].includes(t.status.toLowerCase())).map(t=><div key={t.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold">{t.title}</p><p className="mt-1 text-xs text-slate-500">{fmt(t.due_at)} · {person(t.assigned_to)}</p></div><span className="text-xs text-slate-500">{t.priority}</span></div><div className="mt-2"><select defaultValue={t.assigned_to||''} aria-label={'Reassign task '+t.title} onChange={e=>e.target.value&&assignTask(t,e.target.value)} disabled={saving} className="w-full max-w-[240px] rounded-lg border border-slate-200 px-2 py-2 text-xs"><option value="">Assign task</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select></div></div>)}{!tasks.some(t=>!['completed','cancelled'].includes(t.status.toLowerCase()))&&<p className="py-6 text-sm text-slate-400">No open CRM follow-up tasks.</p>}</div></section>
         </div>
       </div>}

       {tab==='visits'&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Field visits</h3><p className="mt-1 text-sm text-slate-500">Distinct location visits, people met and visit outcomes for {activeCompany.company_name}.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="border-b border-slate-100 text-xs uppercase text-slate-400"><tr><th className="py-3">Visit date</th><th>Employee</th><th>Account / site</th><th>Channel</th><th>Outcome</th><th>Follow-up</th></tr></thead><tbody className="divide-y divide-slate-100">{visits.map(v=><tr key={v.id}><td className="py-3">{fmt(v.visit_at)}</td><td>{person(v.employee_id)}</td><td>{accounts.find(a=>a.id===v.account_id)?.name||sites.find(s=>s.id===v.site_id)?.name||'—'}</td><td className="capitalize">{v.channel.replaceAll('_',' ')}</td><td>{v.outcome||v.notes||'—'}</td><td>{v.follow_up_required?'Required':'—'}</td></tr>)}</tbody></table>{!visits.length&&<p className="py-6 text-sm text-slate-400">No field visits recorded yet.</p>}</div></section>}

       {tab==='customers'&&<div className="grid gap-5 xl:grid-cols-3">
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Customer accounts</h3><p className="text-xs text-slate-500">Relationship status and account ownership</p><div className="mt-4 divide-y divide-slate-100">{accounts.map(a=><div key={a.id} className="py-3"><p className="text-sm font-semibold">{a.name}</p><p className="mt-1 text-xs text-slate-500">{[a.area,a.city].filter(Boolean).join(', ')||'No location'} · {person(a.originator_id)}</p><span className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-1 text-[11px] capitalize">{a.relationship_status.replaceAll('_',' ')}</span></div>)}{!accounts.length&&<p className="py-6 text-sm text-slate-400">No CRM customer accounts yet.</p>}</div></section>
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Contacts</h3><p className="text-xs text-slate-500">Decision-makers and people met</p><div className="mt-4 divide-y divide-slate-100">{contacts.map(c=><div key={c.id} className="py-3"><p className="text-sm font-semibold">{c.full_name}</p><p className="mt-1 text-xs text-slate-500">{c.job_title||'Contact'} · {c.phone||c.email||'No contact details'}</p><p className="text-xs text-slate-400">{accounts.find(a=>a.id===c.account_id)?.name||'Account'}</p></div>)}{!contacts.length&&<p className="py-6 text-sm text-slate-400">Contacts will appear as employees capture prospects.</p>}</div></section>
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Sites / project locations</h3><p className="text-xs text-slate-500">Repeated visits can link to the same site</p><div className="mt-4 divide-y divide-slate-100">{sites.map(s=><div key={s.id} className="py-3"><p className="text-sm font-semibold">{s.name}</p><p className="mt-1 text-xs text-slate-500">{[s.area,s.city].filter(Boolean).join(', ')||'No location'}</p><p className="text-xs text-slate-400">{accounts.find(a=>a.id===s.account_id)?.name||'Account'}</p></div>)}{!sites.length&&<p className="py-6 text-sm text-slate-400">Sites will appear when recorded by employees.</p>}</div></section>
       </div>}

       {tab==='duplicates'&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Duplicate review queue</h3><p className="mt-1 text-sm text-slate-500">Potential matches are flagged by normalised phone, email, organisation, account or site. Review before merging.</p><div className="mt-4 divide-y divide-slate-100">{duplicates.map(d=><div key={d.id} className="grid gap-3 py-4 lg:grid-cols-[1fr_1fr_140px]"><div><p className="text-sm font-semibold">{leadName(d.lead_id)}</p><p className="text-xs text-slate-500">New record · {d.match_type} match · {Number(d.match_score)}%</p></div><div><p className="text-sm font-semibold">{leadName(d.candidate_lead_id)}</p><p className="text-xs text-slate-500">Existing candidate · detected {fmt(d.detected_at)}</p></div><div className="lg:col-span-3"><input value={reviewReasons[d.id]||''} onChange={e=>setReviewReasons(p=>({...p,[d.id]:e.target.value}))} placeholder="Review reason required" className={inputClass}/><div className="mt-2 flex flex-wrap gap-2"><button disabled={saving} onClick={()=>resolveDuplicate(d,'not_duplicate')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Not a duplicate</button><button disabled={saving} onClick={()=>resolveDuplicate(d,'dismiss')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Dismiss</button><button disabled={saving} onClick={()=>resolveDuplicate(d,'merge')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Merge into existing record</button></div></div></div>)}{!duplicates.length&&<p className="py-8 text-sm text-slate-400">No pending duplicate reviews.</p>}</div></section>}

       {tab==='contributions'&&<div className="grid gap-5 xl:grid-cols-2">
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Employee contribution register</h3><p className="text-xs text-slate-500">Multiple people can contribute to one opportunity without duplicating the lead.</p><div className="mt-4 divide-y divide-slate-100">{contributors.map(c=><div key={c.id} className="py-3"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold">{person(c.employee_id)}</p><span className="text-xs capitalize text-emerald-700">{c.contribution_type.replaceAll('_',' ')}</span></div><p className="mt-1 text-xs text-slate-500">{c.lead_id? 'Lead: '+leadName(c.lead_id):'Opportunity: '+opportunityName(c.opportunity_id)} · {fmt(c.recorded_at)}</p>{c.notes&&<p className="mt-1 text-xs text-slate-500">{c.notes}</p>}</div>)}{!contributors.length&&<p className="py-6 text-sm text-slate-400">Contribution records will appear here.</p>}</div></section>
         {canCorrect&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Correct original lead attribution</h3><p className="mt-1 text-xs text-slate-500">Corrections require a reason and evidence reference and create an immutable audit record.</p><form onSubmit={correctAttribution} className="mt-4 space-y-3"><Field label="Lead"><select required value={correction.lead_id} onChange={e=>setCorrection(p=>({...p,lead_id:e.target.value}))} className={inputClass}><option value="">Select lead</option>{leads.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>)}</select></Field><Field label="New originator"><select required value={correction.new_originator_id} onChange={e=>setCorrection(p=>({...p,new_originator_id:e.target.value}))} className={inputClass}><option value="">Select active employee</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select></Field><Field label="Reason"><textarea required rows={2} value={correction.reason} onChange={e=>setCorrection(p=>({...p,reason:e.target.value}))} className={inputClass}/></Field><Field label="Evidence reference"><input required value={correction.evidence_ref} onChange={e=>setCorrection(p=>({...p,evidence_ref:e.target.value}))} placeholder="Document, note or case reference" className={inputClass}/></Field><button disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white">Submit audited correction</button></form></section>}
         {canCorrect&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Record additional contribution</h3><form onSubmit={addContribution} className="mt-4 space-y-3"><Field label="Record type"><select value={contributionDraft.record_type} onChange={e=>setContributionDraft(p=>({...p,record_type:e.target.value,record_id:''}))} className={inputClass}><option value="lead">Lead</option><option value="opportunity">Opportunity</option></select></Field><Field label="Lead / opportunity"><select required value={contributionDraft.record_id} onChange={e=>setContributionDraft(p=>({...p,record_id:e.target.value}))} className={inputClass}><option value="">Select record</option>{contributionDraft.record_type==='lead'?leads.map(l=><option key={l.id} value={l.id}>{l.full_name}</option>):opportunities.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}</select></Field><Field label="Employee"><select required value={contributionDraft.employee_id} onChange={e=>setContributionDraft(p=>({...p,employee_id:e.target.value}))} className={inputClass}><option value="">Select employee</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select></Field><Field label="Contribution type"><select value={contributionDraft.contribution_type} onChange={e=>setContributionDraft(p=>({...p,contribution_type:e.target.value}))} className={inputClass}>{['first_contact','inspection_support','technical_support','follow_up_owner','quotation_negotiation','closer','relationship_owner'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field><Field label="Notes"><textarea rows={2} value={contributionDraft.notes} onChange={e=>setContributionDraft(p=>({...p,notes:e.target.value}))} className={inputClass}/></Field><button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">Record contribution</button></form></section>}
       </div>}

       {tab==='referrals'&&<section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Cross-company referral handoffs</h3><p className="mt-1 text-sm text-slate-500">Originating employees retain source credit. Only destination-company managers can accept or reject a pending referral.</p><div className="mt-4 divide-y divide-slate-100">{referrals.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="text-sm font-semibold">{r.customer_name}{r.organization_name?' · '+r.organization_name:''}</p><p className="mt-1 text-xs text-slate-500">From {companies.find(c=>c.company_id===r.source_company_id)?.company_name||r.source_company_id} · {fmt(r.created_at)}</p><p className="text-xs text-slate-500">Originator: {person(r.originator_id)}</p></div><div className="flex flex-col items-end gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{r.status}</span>{r.status==='pending'&&r.target_company_id===companyId&&canCross&&<><select aria-label="Assign destination follow-up owner" value={referralAssignments[r.id]||''} onChange={e=>setReferralAssignments(p=>({...p,[r.id]:e.target.value}))} className="max-w-[220px] rounded-lg border border-slate-200 px-2 py-2 text-xs"><option value="">Select follow-up owner</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select><div className="flex gap-2"><button onClick={()=>updateReferral(r,'rejected')} disabled={saving} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Reject</button><button onClick={()=>updateReferral(r,'accepted')} disabled={saving||!referralAssignments[r.id]} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Accept & create lead</button></div></>}</div></div>)}{!referrals.length&&<p className="py-8 text-sm text-slate-400">No cross-company referrals are recorded.</p>}</div></section>}

       {tab==='handoffs'&&<div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
         {canVerify&&<form onSubmit={createHandoff} className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Link verified business record</h3><p className="mt-1 text-xs text-slate-500">Link opportunities to their authoritative project, approved quotation/contract or Rehab sales record.</p><div className="mt-4 space-y-3"><Field label="Opportunity"><select required value={handoffDraft.opportunity_id} onChange={e=>setHandoffDraft(p=>({...p,opportunity_id:e.target.value}))} className={inputClass}><option value="">Select opportunity</option>{opportunities.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}</select></Field><Field label="Handoff type"><select value={handoffDraft.handoff_type} onChange={e=>setHandoffDraft(p=>({...p,handoff_type:e.target.value,record_id:''}))} className={inputClass}>{activeCompany.company_slug==='rehab-global-resources'?<option value="rehab_inventory_sale">Rehab confirmed inventory sale</option>:<><option value="davejoe_project">Accepted Davejoe project</option><option value="davejoe_quotation">Accepted Davejoe quotation / contract</option></>}</select></Field><Field label="Authoritative business record"><select required value={handoffDraft.record_id} onChange={e=>setHandoffDraft(p=>({...p,record_id:e.target.value}))} className={inputClass}><option value="">Select record</option>{handoffDraft.handoff_type==='davejoe_project'?projects.map(p=><option key={p.id} value={p.id}>{p.project_code} · {p.name}</option>):handoffDraft.handoff_type==='davejoe_quotation'?quotes.filter(q=>['accepted','signed','approved'].includes((q.status||'').toLowerCase())).map(q=><option key={q.id} value={q.id}>{q.reference_no} · {q.title}</option>):sales.map(s=><option key={s.id} value={s.id}>{s.sale_number} · {s.customer_name} · {s.business_unit}</option>)}</select></Field><button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">Link for verification</button></div></form>}
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Business verification register</h3><div className="mt-4 divide-y divide-slate-100">{links.map(l=><div key={l.id} className="py-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">{opportunityName(l.opportunity_id)}</p><p className="mt-1 text-xs text-slate-500 capitalize">{l.handoff_type.replaceAll('_',' ')} · {l.project_id?'Project linked':l.quotation_contract_id?'Quotation linked':'Sales record linked'}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{l.verification_status}</span></div>{l.verification_status==='pending'&&canVerify&&<div className="mt-2 flex flex-wrap gap-2"><input value={handoffReasons[l.id]||''} onChange={e=>setHandoffReasons(p=>({...p,[l.id]:e.target.value}))} placeholder="Reason if rejecting" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"/><button onClick={()=>verifyHandoff(l,'rejected')} disabled={saving} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Reject</button><button onClick={()=>verifyHandoff(l,'verified')} disabled={saving} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Verify</button></div>}{l.verified_at&&<p className="mt-2 text-xs text-slate-500">Verified {fmt(l.verified_at)}</p>}</div>)}{!links.length&&<p className="py-8 text-sm text-slate-400">No business handoffs have been linked yet.</p>}</div></section>
       </div>}

       {tab==='aftercare'&&<section className="space-y-5"><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Customers & after-sales</h3><p className="mt-1 text-sm text-slate-500">After verification, a customer-care task is created for satisfaction checks and future needs. Existing project complaints remain in the platform complaint workflow.</p>
          <form onSubmit={createCustomerCare} className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
            <Field label="Care type"><select value={careDraft.care_type} onChange={e=>setCareDraft(p=>({...p,care_type:e.target.value}))} className={inputClass}>{['after_sales','satisfaction','complaint','reorder','reactivation','referral'].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field>
            <Field label="Subject *"><input required value={careDraft.subject} onChange={e=>setCareDraft(p=>({...p,subject:e.target.value}))} className={inputClass}/></Field>
            <Field label="Customer account"><select value={careDraft.account_id} onChange={e=>setCareDraft(p=>({...p,account_id:e.target.value,contact_id:''}))} className={inputClass}><option value="">Not linked</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            <Field label="Contact"><select value={careDraft.contact_id} onChange={e=>setCareDraft(p=>({...p,contact_id:e.target.value}))} className={inputClass}><option value="">Not linked</option>{contacts.filter(x=>!careDraft.account_id||x.account_id===careDraft.account_id).map(x=><option key={x.id} value={x.id}>{x.full_name}</option>)}</select></Field>
            <Field label="Related project"><select value={careDraft.project_id} onChange={e=>setCareDraft(p=>({...p,project_id:e.target.value}))} className={inputClass}><option value="">Not linked</option>{projects.map(p=><option key={p.id} value={p.id}>{p.project_code} · {p.name}</option>)}</select></Field>
            <Field label="Existing complaint (optional)"><select value={careDraft.complaint_id} onChange={e=>setCareDraft(p=>({...p,complaint_id:e.target.value}))} className={inputClass}><option value="">No complaint linked</option>{complaints.map(x=><option key={x.id} value={x.id}>{x.reference_no} · {x.subject}</option>)}</select></Field>
            <Field label="Follow-up owner"><select value={careDraft.owner_id} onChange={e=>setCareDraft(p=>({...p,owner_id:e.target.value}))} className={inputClass}><option value="">Assign to me</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{m.display_name} · {m.role_slug}</option>)}</select></Field>
            <Field label="Due date and time *"><input required type="datetime-local" value={careDraft.due_at} onChange={e=>setCareDraft(p=>({...p,due_at:e.target.value}))} className={inputClass}/></Field>
            <div className="md:col-span-2"><Field label="Details"><textarea rows={2} value={careDraft.description} onChange={e=>setCareDraft(p=>({...p,description:e.target.value}))} className={inputClass}/></Field></div>
            <div className="md:col-span-2 flex justify-end"><button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">Create customer-care case</button></div>
          </form>
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="divide-y divide-slate-100">{care.map(c=><div key={c.id} className="py-3"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">{c.subject}</p><p className="mt-1 text-xs text-slate-500 capitalize">{c.care_type.replaceAll('_',' ')} · Owner: {person(c.owner_id)} · Due {fmt(c.due_at)}</p>{c.description&&<p className="mt-1 text-xs text-slate-500">{c.description}</p>}</div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize">{c.status.replaceAll('_',' ')}</span></div>{!['resolved','closed'].includes(c.status)&&<div className="mt-2 flex flex-wrap gap-2"><input value={careResolutions[c.id]||''} onChange={e=>setCareResolutions(p=>({...p,[c.id]:e.target.value}))} placeholder="Resolution summary before closing" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"/><button onClick={()=>resolveCustomerCare(c)} disabled={saving} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Resolve case</button></div>}{c.resolution_summary&&<p className="mt-2 text-xs text-slate-500">Resolution: {c.resolution_summary}</p>}</div>)}{!care.length&&<p className="py-8 text-sm text-slate-400">No after-sales cases yet.</p>}</div></section></section>}

       {tab==='scorecards'&&<div className="space-y-5">
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Employee contribution scorecards</h3><p className="mt-1 text-sm text-slate-500">Verified work and documented activity; verbal promises are not counted as sales.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="border-b border-slate-100 text-xs uppercase text-slate-400"><tr><th className="py-3">Employee</th><th>Visits</th><th>Unique sites</th><th>Leads sourced</th><th>Qualified</th><th>Follow-ups done</th><th>Verified transactions</th><th>Other contributions</th></tr></thead><tbody className="divide-y divide-slate-100">{scores.map(s=><tr key={s.employee_id}><td className="py-3 font-semibold">{person(s.employee_id)}</td><td>{s.visits_logged}</td><td>{s.unique_sites_visited}</td><td>{s.leads_originated}</td><td>{s.leads_qualified}</td><td>{s.followups_completed}</td><td>{s.verified_transactions_sourced}</td><td>{s.additional_contributions}</td></tr>)}</tbody></table>{!scores.length&&<p className="py-8 text-sm text-slate-400">Employee scorecards will populate as activity is recorded.</p>}</div></section>
         <section className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Daily / weekly activity summary</h3><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="border-b border-slate-100 text-xs uppercase text-slate-400"><tr><th className="py-3">Date</th><th>Employee</th><th>Area</th><th>Visits</th><th>Unique sites</th><th>People met</th><th>Follow-ups requested</th></tr></thead><tbody className="divide-y divide-slate-100">{daily.map((d,i)=><tr key={i}><td className="py-3">{new Date(d.visit_date).toLocaleDateString('en-NG')}</td><td>{person(d.employee_id)}</td><td>{d.area||'—'}</td><td>{d.visits_completed}</td><td>{d.unique_sites}</td><td>{d.people_met}</td><td>{d.followups_requested}</td></tr>)}</tbody></table></div></section>
       </div>}
     </>}
   </main>
 </div>;
};

const Field:React.FC<{label:string;children:React.ReactNode}> = ({label,children})=><label className="block text-xs font-semibold text-slate-600">{label}{children}</label>;
const Metric:React.FC<{label:string;value:string;detail:string;icon:React.ReactNode}> = ({label,value,detail,icon})=><div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">{label}</span><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">{icon}</span></div><p className="mt-3 text-2xl font-bold">{value}</p><p className="mt-1 text-xs text-slate-400">{detail}</p></div>;
const QueueItem:React.FC<{label:string;value:string;onClick:()=>void}> = ({label,value,onClick})=><button onClick={onClick} className="flex w-full items-center justify-between rounded-xl border border-slate-100 px-3 py-3 text-left text-sm hover:bg-slate-50"><span>{label}</span><strong>{value}</strong></button>;
const fmt=(v?:string|null)=>v?new Date(v).toLocaleString('en-NG'):'—';
