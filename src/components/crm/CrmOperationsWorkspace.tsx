import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Building2, ChartNoAxesCombined, Download, Eye, FileCheck,
  GitMerge, MapPin, MessageSquareWarning, RefreshCw, ShieldCheck, UserRound, Users, X
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { ContextualQuestionHint } from '../help/ContextualHintDock';

type Company = { company_id: string; company_name: string; company_slug: string };
type Lead = {
  id: string; full_name: string; organization_name: string | null; phone: string | null; email: string | null;
  status: string; source_channel: string | null; account_id: string | null; contact_id: string | null; site_id: string | null;
  interest_description: string | null; originator_id: string | null; assigned_to: string | null; created_at: string;
};
type Visit = {
  id: string; visit_at: string; channel: string; outcome: string | null; notes: string | null;
  promised_item: string | null; follow_up_required: boolean; follow_up_due_at: string | null;
  purpose: string | null; products_discussed: string | null; opportunity_identified: boolean;
  evidence_url: string | null; person_met_name: string | null; person_met_role: string | null;
  employee_id: string; account_id: string | null; site_id: string | null; contact_id: string | null;
  lead_id: string | null; opportunity_id: string | null;
};
type Account = {
  id: string; name: string; account_type: string; customer_segment: string; relationship_status: string;
  area: string | null; city: string | null; address: string | null; phone: string | null; email: string | null;
  opt_out: boolean; opt_out_reason: string | null; last_contact_at: string | null;
  originator_id: string | null; owner_id: string | null; linked_client_id: string | null; created_at: string;
};
type Contact = {
  id: string; account_id: string; full_name: string; job_title: string | null;
  phone: string | null; alternate_phone: string | null; email: string | null;
  preferred_contact_method: string | null; marketing_opt_in: boolean; do_not_contact: boolean;
};
type Site = { id: string; account_id: string; name: string; area: string | null; city: string | null; address: string | null; project_id: string | null };
type Duplicate = {
  id: string; lead_id: string; candidate_lead_id: string; match_type: string; match_score: number;
  matched_on: Record<string, any> | null; status: string; detected_at: string; review_reason: string | null;
};
type Contributor = {
  id: string; employee_id: string; contribution_type: string; lead_id: string | null;
  opportunity_id: string | null; notes: string | null; recorded_at: string;
};
type AttributionAudit = {
  id: string; lead_id: string | null; opportunity_id: string | null;
  previous_originator_id: string | null; new_originator_id: string;
  changed_by: string; reason: string; evidence_ref: string; approval_status: string; changed_at: string;
};
type Referral = {
  id: string; source_company_id: string; target_company_id: string; source_lead_id: string | null;
  originator_id: string; customer_name: string; organization_name: string | null; phone: string | null;
  status: string; created_at: string; review_note: string | null;
};
type Stage = { id: string; name: string; stage_order: number; is_won: boolean; is_lost: boolean };
type Opportunity = {
  id: string; title: string; lead_id: string | null; stage_id: string; amount: number | null; currency: string;
  originator_id: string | null; assigned_to: string | null; account_id: string | null; site_id: string | null;
  source_channel: string | null; outcome_status: string; lost_reason: string | null; deferred_reason: string | null; created_at: string;
};
type Link = {
  id: string; opportunity_id: string; handoff_type: string; project_id: string | null;
  quotation_contract_id: string | null; inventory_sale_id: string | null;
  verification_status: string; verified_at: string | null; verification_note: string | null; created_at: string;
};
type Care = {
  id: string; care_type: string; subject: string; description: string | null; status: string;
  owner_id: string | null; due_at: string | null; account_id: string | null; contact_id: string | null;
  project_id: string | null; complaint_id: string | null; resolution_summary: string | null; created_at: string;
};
type Complaint = { id: string; reference_no: string; subject: string; project_id: string; client_id: string; status: string };
type ActivityItem = {
  id: string; lead_id: string | null; opportunity_id: string | null; account_id: string | null; site_id: string | null;
  employee_id: string | null; activity_type: string; subject: string; details: string | null; outcome: string | null; occurred_at: string;
};
type Score = {
  company_id: string; employee_id: string; visits_logged: number; unique_sites_visited: number;
  leads_originated: number; leads_qualified: number; followups_completed: number;
  verified_transactions_sourced: number; additional_contributions: number;
  leads_assigned: number; opportunities_assigned: number; deals_won_sourced: number;
  deals_won_assigned: number; verified_transactions_assigned: number; verified_revenue_ngn: number;
  aftercare_cases_resolved: number; referrals_sent: number; referrals_accepted: number;
};
type VisitSummary = {
  visit_date: string; area: string; visits_completed: number; unique_sites: number;
  people_met: number; followups_requested: number; employee_id: string;
};
type Task = {
  id: string; title: string; due_at: string | null; priority: string; status: string; task_type: string;
  escalation_state: string; assigned_to: string | null; created_by: string | null;
  account_id: string | null; lead_id: string | null; opportunity_id: string | null; outcome: string | null;
};
type Project = { id: string; project_code: string; name: string; client_id?: string | null; status?: string | null };
type Quote = { id: string; reference_no: string; title: string; document_type: string; status: string; project_id: string };
type Sale = { id: string; sale_number: string; customer_name: string; business_unit: string; total_price: number; sale_date: string };
type Member = { user_id: string; display_name: string; email: string | null; role_slug: string };

type Tab =
  | 'overview'
  | 'work-queue'
  | 'visits'
  | 'customers'
  | 'duplicates'
  | 'contributions'
  | 'referrals'
  | 'handoffs'
  | 'aftercare'
  | 'scorecards';

type DatePreset = 'all' | 'today' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
type ReportView = 'scorecards' | 'visits' | 'leads' | 'handoffs' | 'followups' | 'referrals';

const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString('en-NG') : '—');
const money = (amount: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount || 0);
const inputClass =
  'mt-1.5 w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600';

const downloadCsv = (filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>) => {
  const escape = (val: string | number | boolean | null | undefined) => {
    const str = val == null ? '' : String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

export const CrmOperationsWorkspace: React.FC = () => {
  const { user, permissions } = useAuth();
  const navigate = useNavigate();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [leads, setLeads] = useState<Lead[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [duplicateHistory, setDuplicateHistory] = useState<Duplicate[]>([]);
  const [contributors, setContributors] = useState<Contributor[]>([]);
  const [attributionAudits, setAttributionAudits] = useState<AttributionAudit[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [care, setCare] = useState<Care[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [scores, setScores] = useState<Score[]>([]);
  const [daily, setDaily] = useState<VisitSummary[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [members, setMembers] = useState<Member[]>([]);

  const [careDraft, setCareDraft] = useState({
    care_type: 'satisfaction', subject: '', description: '', due_at: '',
    account_id: '', contact_id: '', project_id: '', complaint_id: '', owner_id: '',
  });
  const [careResolutions, setCareResolutions] = useState<Record<string, string>>({});
  const [outcomeDrafts, setOutcomeDrafts] = useState<Record<string, { outcome: string; reason: string }>>({});
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [correction, setCorrection] = useState({ lead_id: '', new_originator_id: '', reason: '', evidence_ref: '' });
  const [contributionDraft, setContributionDraft] = useState({
    record_type: 'lead', record_id: '', employee_id: '', contribution_type: 'inspection_support', notes: '',
  });
  const [handoffDraft, setHandoffDraft] = useState({ opportunity_id: '', handoff_type: 'davejoe_project', record_id: '' });
  const [handoffReasons, setHandoffReasons] = useState<Record<string, string>>({});
  const [referralReasons, setReferralReasons] = useState<Record<string, string>>({});
  const [referralAssignments, setReferralAssignments] = useState<Record<string, string>>({});

  // Customer 360 Profile & Evidence photo preview
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [accountStatusEdit, setAccountStatusEdit] = useState({ relationship_status: 'prospect', opt_out: false, opt_out_reason: '' });
  const [customerSearch, setCustomerSearch] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  // Pagination & Reporting Filters
  const [visitPageSize, setVisitPageSize] = useState(50);
  const [customerPageSize, setCustomerPageSize] = useState(50);
  const [reportView, setReportView] = useState<ReportView>('scorecards');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [siteFilter, setSiteFilter] = useState('');

  const canReview = permissions.includes('crm.duplicates.review');
  const canCorrect = permissions.includes('crm.attribution.correct');
  const canVerify = permissions.includes('crm.transactions.verify');
  const canCross = permissions.includes('crm.cross_company.manage');
  const activeCompany = companies.find((c) => c.company_id === companyId);

  const loadCompanies = useCallback(async () => {
    const { data, error: loadError } = await (supabase as any).rpc('crm_get_marketing_companies');
    if (loadError) throw loadError;
    const rows = (data || []) as Company[];
    setCompanies(rows);
    setCompanyId((current) => (rows.some((c) => c.company_id === current) ? current : rows[0]?.company_id || ''));
    if (!rows.length) setLoading(false);
  }, []);

  const loadData = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const [
        leadR, visitR, accountR, contactR, siteR, duplicateR, dupHistR, contributorR, auditR,
        referralR, stageR, opportunityR, linkR, careR, activityR, scoreR, dailyR, projectR, saleR, memberR, taskR,
      ] = await Promise.all([
        supabase
          .from('crm_leads')
          .select('id,full_name,organization_name,phone,email,status,source_channel,account_id,contact_id,site_id,interest_description,originator_id,assigned_to,created_at')
          .eq('company_id', id)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('crm_visits')
          .select('id,visit_at,channel,outcome,notes,promised_item,follow_up_required,follow_up_due_at,purpose,products_discussed,opportunity_identified,evidence_url,person_met_name,person_met_role,employee_id,account_id,site_id,contact_id,lead_id,opportunity_id')
          .eq('company_id', id)
          .order('visit_at', { ascending: false })
          .limit(500),
        supabase
          .from('crm_accounts')
          .select('id,name,account_type,customer_segment,relationship_status,area,city,address,phone,email,opt_out,opt_out_reason,last_contact_at,originator_id,owner_id,linked_client_id,created_at')
          .eq('company_id', id)
          .is('merged_into_account_id', null)
          .order('name'),
        supabase
          .from('crm_contacts')
          .select('id,account_id,full_name,job_title,phone,alternate_phone,email,preferred_contact_method,marketing_opt_in,do_not_contact')
          .eq('company_id', id)
          .order('full_name'),
        supabase
          .from('crm_sites')
          .select('id,account_id,name,area,city,address,project_id')
          .eq('company_id', id)
          .order('name'),
        supabase
          .from('crm_duplicate_reviews')
          .select('id,lead_id,candidate_lead_id,match_type,match_score,matched_on,status,detected_at,review_reason')
          .eq('company_id', id)
          .eq('status', 'pending')
          .order('detected_at', { ascending: false }),
        supabase
          .from('crm_duplicate_reviews')
          .select('id,lead_id,candidate_lead_id,match_type,match_score,matched_on,status,detected_at,review_reason')
          .eq('company_id', id)
          .neq('status', 'pending')
          .order('reviewed_at', { ascending: false })
          .limit(40),
        supabase
          .from('crm_contributors')
          .select('id,employee_id,contribution_type,lead_id,opportunity_id,notes,recorded_at')
          .eq('company_id', id)
          .order('recorded_at', { ascending: false })
          .limit(500),
        supabase
          .from('crm_attribution_audit')
          .select('id,lead_id,opportunity_id,previous_originator_id,new_originator_id,changed_by,reason,evidence_ref,approval_status,changed_at')
          .eq('company_id', id)
          .order('changed_at', { ascending: false })
          .limit(200),
        supabase
          .from('crm_cross_company_referrals')
          .select('id,source_company_id,target_company_id,source_lead_id,originator_id,customer_name,organization_name,phone,status,created_at,review_note')
          .or('source_company_id.eq.' + id + ',target_company_id.eq.' + id)
          .order('created_at', { ascending: false }),
        supabase
          .from('crm_pipeline_stages')
          .select('id,name,stage_order,is_won,is_lost')
          .eq('company_id', id)
          .order('stage_order'),
        supabase
          .from('crm_opportunities')
          .select('id,title,lead_id,stage_id,amount,currency,originator_id,assigned_to,account_id,site_id,source_channel,outcome_status,lost_reason,deferred_reason,created_at')
          .eq('company_id', id)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('crm_business_links')
          .select('id,opportunity_id,handoff_type,project_id,quotation_contract_id,inventory_sale_id,verification_status,verified_at,verification_note,created_at')
          .eq('company_id', id)
          .order('created_at', { ascending: false }),
        supabase
          .from('crm_customer_care')
          .select('id,care_type,subject,description,status,owner_id,due_at,account_id,contact_id,project_id,complaint_id,resolution_summary,created_at')
          .eq('company_id', id)
          .order('due_at', { ascending: true }),
        supabase
          .from('crm_activities')
          .select('id,lead_id,opportunity_id,account_id,site_id,employee_id,activity_type,subject,details,outcome,occurred_at')
          .eq('company_id', id)
          .order('occurred_at', { ascending: false })
          .limit(300),
        supabase
          .from('crm_employee_scorecards')
          .select('company_id,employee_id,visits_logged,unique_sites_visited,leads_originated,leads_qualified,followups_completed,verified_transactions_sourced,additional_contributions,leads_assigned,opportunities_assigned,deals_won_sourced,deals_won_assigned,verified_transactions_assigned,verified_revenue_ngn,aftercare_cases_resolved,referrals_sent,referrals_accepted')
          .eq('company_id', id),
        supabase
          .from('crm_daily_visit_summary')
          .select('employee_id,visit_date,area,visits_completed,unique_sites,people_met,followups_requested')
          .eq('company_id', id)
          .order('visit_date', { ascending: false })
          .limit(100),
        supabase
          .from('projects')
          .select('id,project_code,name,client_id,status')
          .eq('company_id', id)
          .order('created_at', { ascending: false })
          .limit(500),
        companies.find((co) => co.company_id === id)?.company_slug === 'rehab-global-resources'
          ? supabase
              .from('inventory_sales')
              .select('id,sale_number,customer_name,business_unit,total_price,sale_date')
              .eq('business_unit', 'rehab_global')
              .order('sale_date', { ascending: false })
              .limit(500)
          : Promise.resolve({ data: [], error: null }),
        (supabase as any).rpc('crm_get_marketing_members', { p_company_id: id }),
        supabase
          .from('crm_tasks')
          .select('id,title,due_at,priority,status,task_type,escalation_state,assigned_to,created_by,account_id,lead_id,opportunity_id,outcome')
          .eq('company_id', id)
          .order('due_at', { ascending: true })
          .limit(500),
      ]);

      const fail =
        leadR.error || visitR.error || accountR.error || contactR.error || siteR.error ||
        duplicateR.error || dupHistR.error || contributorR.error || auditR.error || referralR.error ||
        stageR.error || opportunityR.error || linkR.error || careR.error || activityR.error ||
        scoreR.error || dailyR.error || memberR.error || taskR.error;
      if (fail) throw fail;

      const accessibleProjectIds = (projectR.data || []).map((p: any) => p.id);
      const [quoteResult, complaintResult] = await Promise.all([
        accessibleProjectIds.length
          ? supabase
              .from('client_quotations_contracts')
              .select('id,reference_no,title,document_type,status,project_id')
              .in('project_id', accessibleProjectIds)
              .limit(500)
          : Promise.resolve({ data: [], error: null }),
        accessibleProjectIds.length
          ? supabase
              .from('client_requests_complaints')
              .select('id,reference_no,subject,project_id,client_id,status')
              .in('project_id', accessibleProjectIds)
              .order('created_at', { ascending: false })
              .limit(500)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (quoteResult.error) throw quoteResult.error;
      if (complaintResult.error) throw complaintResult.error;

      setLeads((leadR.data || []) as Lead[]);
      setVisits((visitR.data || []) as Visit[]);
      setAccounts((accountR.data || []) as Account[]);
      setContacts((contactR.data || []) as Contact[]);
      setSites((siteR.data || []) as Site[]);
      setDuplicates((duplicateR.data || []) as Duplicate[]);
      setDuplicateHistory((dupHistR.data || []) as Duplicate[]);
      setContributors((contributorR.data || []) as Contributor[]);
      setAttributionAudits((auditR.data || []) as AttributionAudit[]);
      setReferrals((referralR.data || []) as Referral[]);
      setStages((stageR.data || []) as Stage[]);
      setOpportunities((opportunityR.data || []) as Opportunity[]);
      setLinks((linkR.data || []) as Link[]);
      setCare((careR.data || []) as Care[]);
      setComplaints((complaintResult.data || []) as Complaint[]);
      setActivities((activityR.data || []) as ActivityItem[]);
      setScores((scoreR.data || []) as Score[]);
      setDaily((dailyR.data || []) as VisitSummary[]);
      setProjects((projectR.data || []) as Project[]);
      setQuotes((quoteResult.data || []) as Quote[]);
      setSales((saleR.data || []) as Sale[]);
      setMembers((memberR.data || []) as Member[]);
      setTasks((taskR.data || []) as Task[]);
    } catch (e: any) {
      setError(e?.message || 'Unable to load CRM operations data.');
    } finally {
      setLoading(false);
    }
  }, [companies]);

  useEffect(() => {
    loadCompanies().catch((e: any) => {
      setError(e?.message || 'Unable to load companies.');
      setLoading(false);
    });
  }, [loadCompanies]);

  useEffect(() => {
    if (companyId) loadData(companyId);
  }, [companyId, loadData]);

  useEffect(() => {
    if (activeCompany) {
      setHandoffDraft((p) => ({
        ...p,
        handoff_type: activeCompany.company_slug === 'rehab-global-resources' ? 'rehab_inventory_sale' : 'davejoe_project',
        record_id: '',
      }));
    }
  }, [activeCompany?.company_slug]);

  const refresh = () => {
    if (companyId) loadData(companyId);
  };

  const run = async (action: () => Promise<void>, message: string) => {
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await action();
      setSuccess(message);
      await loadData(companyId);
    } catch (e: any) {
      setError(e?.message || 'The requested operation failed.');
    } finally {
      setSaving(false);
    }
  };

  const person = useCallback(
    (id: string | null) => (id ? members.find((p) => p.user_id === id)?.display_name || id.slice(0, 8) : 'Unassigned'),
    [members]
  );
  const memberRole = useCallback(
    (id: string | null) => (id ? members.find((p) => p.user_id === id)?.role_slug || '' : ''),
    [members]
  );
  const leadName = useCallback(
    (id: string | null) => (id ? leads.find((l) => l.id === id)?.full_name || id.slice(0, 8) : '—'),
    [leads]
  );
  const opportunityName = useCallback(
    (id: string | null) => (id ? opportunities.find((o) => o.id === id)?.title || id.slice(0, 8) : '—'),
    [opportunities]
  );

  const openVisitPhoto = async (path: string) => {
    setError('');
    const { data, error: signErr } = await supabase.storage.from('crm-visit-evidence').createSignedUrl(path, 120);
    if (signErr || !data?.signedUrl) {
      setError(signErr?.message || 'Unable to load visit photo preview.');
      return;
    }
    setPhotoPreviewUrl(data.signedUrl);
  };

  const openAccountProfile = (acc: Account) => {
    setSelectedAccountId(acc.id);
    setAccountStatusEdit({
      relationship_status: acc.relationship_status || 'prospect',
      opt_out: Boolean(acc.opt_out),
      opt_out_reason: acc.opt_out_reason || '',
    });
  };

  const saveAccountProfileStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId) return;
    await run(async () => {
      const { error: updErr } = await supabase
        .from('crm_accounts')
        .update({
          relationship_status: accountStatusEdit.relationship_status,
          opt_out: accountStatusEdit.opt_out,
          opt_out_reason: accountStatusEdit.opt_out ? accountStatusEdit.opt_out_reason.trim() : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedAccountId)
        .eq('company_id', companyId);
      if (updErr) throw updErr;
    }, 'Customer relationship status and marketing opt-out settings updated.');
  };

  const resolveDuplicate = (item: Duplicate, decision: string) =>
    run(async () => {
      const reason = reviewReasons[item.id]?.trim();
      if (!reason) throw new Error('Enter a review reason before resolving a duplicate.');
      const { error: rpcError } = await (supabase as any).rpc('crm_resolve_duplicate', {
        p_review_id: item.id,
        p_decision: decision,
        p_reason: reason,
      });
      if (rpcError) throw rpcError;
    }, decision === 'merge' ? 'Records merged; all employee contribution histories and audit logs preserved.' : 'Duplicate review decision saved.');

  const correctAttribution = (event: React.FormEvent) => {
    event.preventDefault();
    return run(async () => {
      if (!correction.lead_id || !correction.new_originator_id || !correction.reason.trim() || !correction.evidence_ref.trim())
        throw new Error('Choose the lead and new originator, and provide reason and evidence.');
      const { error: rpcError } = await (supabase as any).rpc('crm_correct_lead_attribution', {
        p_lead_id: correction.lead_id,
        p_new_originator_id: correction.new_originator_id,
        p_reason: correction.reason.trim(),
        p_evidence_ref: correction.evidence_ref.trim(),
      });
      if (rpcError) throw rpcError;
      setCorrection({ lead_id: '', new_originator_id: '', reason: '', evidence_ref: '' });
    }, 'Attribution correction saved with an immutable audit record.');
  };

  const addContribution = (event: React.FormEvent) => {
    event.preventDefault();
    return run(async () => {
      if (!contributionDraft.record_id || !contributionDraft.employee_id) throw new Error('Choose a CRM record and employee.');
      const row: any = {
        company_id: companyId,
        employee_id: contributionDraft.employee_id,
        contribution_type: contributionDraft.contribution_type,
        notes: contributionDraft.notes.trim() || null,
        recorded_by: user?.id,
      };
      if (contributionDraft.record_type === 'lead') row.lead_id = contributionDraft.record_id;
      else row.opportunity_id = contributionDraft.record_id;
      const { error: insertError } = await supabase.from('crm_contributors').insert(row);
      if (insertError) throw insertError;
      setContributionDraft({ record_type: 'lead', record_id: '', employee_id: '', contribution_type: 'inspection_support', notes: '' });
    }, 'Employee contribution recorded.');
  };

  const createHandoff = (event: React.FormEvent) => {
    event.preventDefault();
    return run(async () => {
      if (!handoffDraft.opportunity_id || !handoffDraft.record_id) throw new Error('Select the opportunity and verified business record.');
      const row: any = {
        company_id: companyId,
        opportunity_id: handoffDraft.opportunity_id,
        handoff_type: handoffDraft.handoff_type,
        created_by: user?.id,
      };
      if (handoffDraft.handoff_type === 'davejoe_project') row.project_id = handoffDraft.record_id;
      else if (handoffDraft.handoff_type === 'davejoe_quotation') row.quotation_contract_id = handoffDraft.record_id;
      else if (handoffDraft.handoff_type === 'rehab_inventory_sale') row.inventory_sale_id = handoffDraft.record_id;
      const { error: insertError } = await supabase.from('crm_business_links').insert(row);
      if (insertError) throw insertError;
      setHandoffDraft({
        opportunity_id: '',
        handoff_type: activeCompany?.company_slug === 'rehab-global-resources' ? 'rehab_inventory_sale' : 'davejoe_project',
        record_id: '',
      });
    }, 'Business handoff linked and awaiting verification.');
  };

  const verifyHandoff = (link: Link, decision: string) =>
    run(async () => {
      const reason = handoffReasons[link.id] || '';
      const { error: rpcError } = await (supabase as any).rpc('crm_verify_business_link', {
        p_business_link_id: link.id,
        p_decision: decision,
        p_reason: reason.trim() || null,
      });
      if (rpcError) throw rpcError;
    }, decision === 'verified' ? 'Business record verified; customer-care follow-up has been created.' : 'Business handoff decision recorded.');

  const updateReferral = (r: Referral, decision: 'accepted' | 'rejected') =>
    run(async () => {
      const reason = referralReasons[r.id]?.trim() || 'Reviewed by destination company management';
      if (decision === 'accepted') {
        const assignedTo = referralAssignments[r.id];
        if (!assignedTo) throw new Error('Select a destination-company follow-up owner before accepting.');
        const { error: rpcError } = await (supabase as any).rpc('crm_accept_cross_company_referral', {
          p_referral_id: r.id,
          p_assigned_to: assignedTo,
        });
        if (rpcError) throw rpcError;
      } else {
        const { error: updateError } = await supabase
          .from('crm_cross_company_referrals')
          .update({
            status: 'rejected',
            review_note: reason,
            reviewed_by: user?.id,
            reviewed_at: new Date().toISOString(),
          })
          .eq('id', r.id);
        if (updateError) throw updateError;
      }
    }, decision === 'accepted' ? 'Referral accepted and converted into a destination-company lead.' : 'Referral declined with a review note.');

  const assignLead = (lead: Lead, assignee: string) =>
    run(async () => {
      if (!assignee) throw new Error('Choose an employee to own the follow-up.');
      const { error: updateError } = await supabase
        .from('crm_leads')
        .update({ assigned_to: assignee })
        .eq('id', lead.id)
        .eq('company_id', companyId);
      if (updateError) throw updateError;
    }, 'Lead follow-up owner assigned. Original source attribution remains unchanged.');

  const assignTask = (task: Task, assignee: string) =>
    run(async () => {
      if (!assignee) throw new Error('Choose an employee to assign this follow-up.');
      const { error: updateError } = await supabase
        .from('crm_tasks')
        .update({ assigned_to: assignee })
        .eq('id', task.id)
        .eq('company_id', companyId);
      if (updateError) throw updateError;
    }, 'Follow-up task reassigned; assignment history and notification are recorded.');

  const createCustomerCare = (event: React.FormEvent) => {
    event.preventDefault();
    return run(async () => {
      if (!careDraft.subject.trim() || !careDraft.due_at) throw new Error('A subject and due date are required.');
      const { error: rpcError } = await (supabase as any).rpc('crm_create_customer_care', {
        p_company_id: companyId,
        p_care_type: careDraft.care_type,
        p_subject: careDraft.subject.trim(),
        p_due_at: new Date(careDraft.due_at).toISOString(),
        p_account_id: careDraft.account_id || null,
        p_contact_id: careDraft.contact_id || null,
        p_project_id: careDraft.project_id || null,
        p_complaint_id: careDraft.complaint_id || null,
        p_owner_id: careDraft.owner_id || null,
        p_description: careDraft.description.trim() || null,
      });
      if (rpcError) throw rpcError;
      setCareDraft({ care_type: 'satisfaction', subject: '', description: '', due_at: '', account_id: '', contact_id: '', project_id: '', complaint_id: '', owner_id: '' });
    }, 'Customer-care case and follow-up task created.');
  };

  const resolveCustomerCare = (item: Care) =>
    run(async () => {
      const resolution = careResolutions[item.id]?.trim();
      if (!resolution) throw new Error('Enter a resolution summary before closing this case.');
      const { error: updateError } = await supabase
        .from('crm_customer_care')
        .update({
          status: 'resolved',
          resolution_summary: resolution,
          resolved_by: user?.id,
          resolved_at: new Date().toISOString(),
        })
        .eq('id', item.id)
        .eq('company_id', companyId);
      if (updateError) throw updateError;
    }, 'Customer-care case resolved with its history retained.');

  const setOpportunityOutcome = (item: Opportunity) =>
    run(async () => {
      const draft = outcomeDrafts[item.id] || { outcome: 'open', reason: '' };
      const { error: rpcError } = await (supabase as any).rpc('crm_set_opportunity_outcome', {
        p_opportunity_id: item.id,
        p_outcome: draft.outcome,
        p_reason: draft.reason.trim() || null,
      });
      if (rpcError) throw rpcError;
    }, 'Opportunity outcome updated. A Won outcome can only come from verified business handoff.');

  const runEscalation = () =>
    run(async () => {
      const { error: rpcError } = await (supabase as any).rpc('crm_escalate_overdue_followups');
      if (rpcError) throw rpcError;
    }, 'Overdue follow-ups checked. Assigned employees and company-authorised managers have been notified where escalation was due.');

  // Filtered reporting engine
  const dateRange = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let from: Date | null = null;
    let to: Date | null = null;
    if (datePreset === 'today') {
      from = startOfToday;
      to = new Date(startOfToday.getTime() + 86400000 - 1);
    } else if (datePreset === 'week') {
      const day = startOfToday.getDay();
      from = new Date(startOfToday.getTime() - day * 86400000);
      to = now;
    } else if (datePreset === 'month') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = now;
    } else if (datePreset === 'quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      from = new Date(now.getFullYear(), qMonth, 1);
      to = now;
    } else if (datePreset === 'year') {
      from = new Date(now.getFullYear(), 0, 1);
      to = now;
    } else if (datePreset === 'custom') {
      from = startDate ? new Date(`${startDate}T00:00:00`) : null;
      to = endDate ? new Date(`${endDate}T23:59:59`) : null;
    }
    return { from, to };
  }, [datePreset, startDate, endDate]);

  const inDateRange = useCallback(
    (iso?: string | null) => {
      if (!iso) return datePreset === 'all';
      const d = new Date(iso);
      if (dateRange.from && d < dateRange.from) return false;
      if (dateRange.to && d > dateRange.to) return false;
      return true;
    },
    [datePreset, dateRange]
  );

  const availableRoles = useMemo(
    () => Array.from(new Set(members.map((m) => m.role_slug).filter(Boolean))).sort(),
    [members]
  );
  const availableSources = useMemo(
    () => Array.from(new Set([...leads.map((l) => l.source_channel), ...visits.map((v) => v.channel)].filter(Boolean) as string[])).sort(),
    [leads, visits]
  );
  const availableAreas = useMemo(
    () => Array.from(new Set([...accounts.map((a) => a.area), ...sites.map((s) => s.area)].filter(Boolean) as string[])).sort(),
    [accounts, sites]
  );

  const matchesEmpAndRole = useCallback(
    (uid: string | null) => {
      if (employeeFilter && uid !== employeeFilter) return false;
      if (roleFilter && memberRole(uid) !== roleFilter) return false;
      return true;
    },
    [employeeFilter, roleFilter, memberRole]
  );

  const matchesLocation = useCallback(
    (accountId: string | null, siteId: string | null) => {
      if (siteFilter && siteId !== siteFilter) return false;
      if (areaFilter) {
        const siteArea = sites.find((s) => s.id === siteId)?.area;
        const accArea = accounts.find((a) => a.id === accountId)?.area;
        if (siteArea !== areaFilter && accArea !== areaFilter) return false;
      }
      return true;
    },
    [siteFilter, areaFilter, sites, accounts]
  );

  const filteredVisits = useMemo(
    () =>
      visits.filter(
        (v) =>
          inDateRange(v.visit_at) &&
          matchesEmpAndRole(v.employee_id) &&
          (!sourceFilter || v.channel === sourceFilter) &&
          matchesLocation(v.account_id, v.site_id)
      ),
    [visits, inDateRange, matchesEmpAndRole, sourceFilter, matchesLocation]
  );

  const filteredLeads = useMemo(
    () =>
      leads.filter(
        (l) =>
          inDateRange(l.created_at) &&
          (!employeeFilter || l.originator_id === employeeFilter || l.assigned_to === employeeFilter) &&
          (!roleFilter || memberRole(l.originator_id) === roleFilter || memberRole(l.assigned_to) === roleFilter) &&
          (!sourceFilter || l.source_channel === sourceFilter) &&
          matchesLocation(l.account_id, l.site_id)
      ),
    [leads, inDateRange, employeeFilter, roleFilter, memberRole, sourceFilter, matchesLocation]
  );

  const filteredOpportunities = useMemo(
    () =>
      opportunities.filter((o) => {
        if (!inDateRange(o.created_at)) return false;
        if (employeeFilter && o.originator_id !== employeeFilter && o.assigned_to !== employeeFilter) return false;
        if (roleFilter && memberRole(o.originator_id) !== roleFilter && memberRole(o.assigned_to) !== roleFilter) return false;
        if (sourceFilter && o.source_channel !== sourceFilter) return false;
        if (stageFilter && o.stage_id !== stageFilter) return false;
        if (!matchesLocation(o.account_id, o.site_id)) return false;
        if (verificationFilter) {
          const oppLinks = links.filter((b) => b.opportunity_id === o.id);
          if (verificationFilter === 'unlinked' && oppLinks.length > 0) return false;
          if (verificationFilter !== 'unlinked' && !oppLinks.some((b) => b.verification_status === verificationFilter)) return false;
        }
        return true;
      }),
    [opportunities, inDateRange, employeeFilter, roleFilter, memberRole, sourceFilter, stageFilter, matchesLocation, verificationFilter, links]
  );

  const filteredLinks = useMemo(
    () =>
      links.filter((b) => {
        if (!inDateRange(b.created_at)) return false;
        if (verificationFilter && b.verification_status !== verificationFilter) return false;
        const opp = opportunities.find((o) => o.id === b.opportunity_id);
        if (!opp) return !employeeFilter && !roleFilter && !stageFilter && !areaFilter && !siteFilter;
        if (employeeFilter && opp.originator_id !== employeeFilter && opp.assigned_to !== employeeFilter) return false;
        if (roleFilter && memberRole(opp.originator_id) !== roleFilter && memberRole(opp.assigned_to) !== roleFilter) return false;
        if (stageFilter && opp.stage_id !== stageFilter) return false;
        if (!matchesLocation(opp.account_id, opp.site_id)) return false;
        return true;
      }),
    [links, inDateRange, verificationFilter, opportunities, employeeFilter, roleFilter, memberRole, stageFilter, matchesLocation, areaFilter, siteFilter]
  );

  const filteredTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          inDateRange(t.due_at) &&
          matchesEmpAndRole(t.assigned_to) &&
          matchesLocation(t.account_id, null)
      ),
    [tasks, inDateRange, matchesEmpAndRole, matchesLocation]
  );

  const filteredReferrals = useMemo(
    () =>
      referrals.filter(
        (r) => inDateRange(r.created_at) && matchesEmpAndRole(r.originator_id)
      ),
    [referrals, inDateRange, matchesEmpAndRole]
  );

  // Non-double-counted filtered scorecards computed per employee
  const filteredScoreRows = useMemo(() => {
    const candidateIds = members
      .filter((m) => (!employeeFilter || m.user_id === employeeFilter) && (!roleFilter || m.role_slug === roleFilter))
      .map((m) => m.user_id);
    const verifiedOppIds = new Set(
      links
        .filter((b) => b.verification_status === 'verified' && b.handoff_type !== 'internal_supply')
        .map((b) => b.opportunity_id)
    );

    return candidateIds.map((empId) => {
      const empVisits = filteredVisits.filter((v) => v.employee_id === empId);
      const uniqueSites = new Set(empVisits.map((v) => v.site_id).filter(Boolean)).size;
      const leadsSourced = filteredLeads.filter((l) => l.originator_id === empId && l.status !== 'duplicate');
      const leadsAssigned = filteredLeads.filter((l) => l.assigned_to === empId && l.status !== 'duplicate');
      const oppsAssigned = filteredOpportunities.filter((o) => o.assigned_to === empId);
      const verifiedSourcedOpps = filteredOpportunities.filter((o) => o.originator_id === empId && verifiedOppIds.has(o.id));
      const verifiedWinsSourced = verifiedSourcedOpps.filter((o) => o.outcome_status === 'won');
      const verifiedRevenueNgn = verifiedSourcedOpps
        .filter((o) => (o.currency || 'NGN') === 'NGN')
        .reduce((sum, o) => sum + Number(o.amount || 0), 0);
      const completedTasks = filteredTasks.filter((t) => t.assigned_to === empId && t.status === 'completed').length;
      const otherContribs = contributors.filter(
        (c) => c.employee_id === empId && c.contribution_type !== 'originator' && inDateRange(c.recorded_at)
      ).length;
      const sentRefs = filteredReferrals.filter((r) => r.originator_id === empId);
      const acceptedRefs = sentRefs.filter((r) => ['accepted', 'converted'].includes(r.status)).length;
      return {
        employee_id: empId,
        visits_logged: empVisits.length,
        unique_sites_visited: uniqueSites,
        leads_originated: leadsSourced.length,
        leads_qualified: leadsSourced.filter((l) => l.status === 'qualified').length,
        leads_assigned: leadsAssigned.length,
        opportunities_assigned: oppsAssigned.length,
        followups_completed: completedTasks,
        additional_contributions: otherContribs,
        verified_transactions_sourced: verifiedSourcedOpps.length,
        deals_won_sourced: verifiedWinsSourced.length,
        verified_revenue_ngn: verifiedRevenueNgn,
        referrals_sent: sentRefs.length,
        referrals_accepted: acceptedRefs,
      };
    });
  }, [members, employeeFilter, roleFilter, links, filteredVisits, filteredLeads, filteredOpportunities, filteredTasks, contributors, inDateRange, filteredReferrals]);

  const filteredAccounts = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) =>
      [a.name, a.area, a.city, a.customer_segment].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [accounts, customerSearch]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || null,
    [accounts, selectedAccountId]
  );

  const account360 = useMemo(() => {
    if (!selectedAccount) return null;
    const accContacts = contacts.filter((c) => c.account_id === selectedAccount.id);
    const accSites = sites.filter((s) => s.account_id === selectedAccount.id);
    const accLeads = leads.filter((l) => l.account_id === selectedAccount.id);
    const accOpps = opportunities.filter((o) => o.account_id === selectedAccount.id);
    const accOppIds = new Set(accOpps.map((o) => o.id));
    const accLinks = links.filter((b) => accOppIds.has(b.opportunity_id));
    const accVisits = visits.filter((v) => v.account_id === selectedAccount.id);
    const accActivities = activities.filter((act) => act.account_id === selectedAccount.id);
    const accTasks = tasks.filter((t) => t.account_id === selectedAccount.id);
    const accCare = care.filter((c) => c.account_id === selectedAccount.id);
    const linkedProjectIds = new Set(accSites.map((s) => s.project_id).filter(Boolean) as string[]);
    const accProjects = projects.filter(
      (p) => (selectedAccount.linked_client_id && p.client_id === selectedAccount.linked_client_id) || linkedProjectIds.has(p.id)
    );
    const accProjIds = new Set(accProjects.map((p) => p.id));
    const accQuotes = quotes.filter((q) => accProjIds.has(q.project_id));
    const accComplaints = complaints.filter(
      (comp) => accProjIds.has(comp.project_id) || (selectedAccount.linked_client_id && comp.client_id === selectedAccount.linked_client_id)
    );
    return {
      accContacts, accSites, accLeads, accOpps, accLinks, accVisits, accActivities,
      accTasks, accCare, accProjects, accQuotes, accComplaints,
    };
  }, [selectedAccount, contacts, sites, leads, opportunities, links, visits, activities, tasks, care, projects, quotes, complaints]);

  const nav: Array<{ id: Tab; label: string; icon: React.ReactNode; visible?: boolean }> = [
    { id: 'overview', label: 'Overview', icon: <ChartNoAxesCombined size={16} /> },
    { id: 'work-queue', label: 'Admin work queue', icon: <FileCheck size={16} /> },
    { id: 'visits', label: 'Field visits', icon: <MapPin size={16} /> },
    { id: 'customers', label: 'Customers & 360°', icon: <Users size={16} /> },
    { id: 'duplicates', label: 'Duplicate review', icon: <GitMerge size={16} />, visible: canReview },
    { id: 'contributions', label: 'Attribution & audit', icon: <UserRound size={16} /> },
    { id: 'referrals', label: 'Cross-company referrals', icon: <Building2 size={16} />, visible: canCross },
    { id: 'handoffs', label: 'Business handoffs', icon: <FileCheck size={16} />, visible: canVerify },
    { id: 'aftercare', label: 'After-sales', icon: <MessageSquareWarning size={16} /> },
    { id: 'scorecards', label: 'Scorecards & reports', icon: <ChartNoAxesCombined size={16} /> },
  ];

  const pendingDuplicates = duplicates.length;
  const pendingReferrals = referrals.filter((r) => r.status === 'pending' && r.target_company_id === companyId).length;
  const openCare = care.filter((c) => !['resolved', 'closed'].includes(c.status)).length;
  const visibleTabs = nav.filter((n) => n.visible !== false);

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Business Development</p>
            <h1 className="text-xl font-bold">Marketing & CRM Operations</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ContextualQuestionHint variant="header" hintId="crm-operations" title="Open CRM Operations guide" />
            <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm">
              <Building2 size={15} />
              <select
                aria-label="Company"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="max-w-[200px] bg-transparent font-semibold outline-none"
              >
                {companies.map((c) => (
                  <option key={c.company_id} value={c.company_id}>
                    {c.company_name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => navigate('/crm')}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold"
            >
              <ArrowLeft size={15} />
              CRM
            </button>
            <button
              type="button"
              onClick={refresh}
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200"
              aria-label="Refresh"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {success}
          </div>
        )}

        <nav className="flex gap-2 overflow-x-auto pb-1">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setError('');
                setSuccess('');
              }}
              className={
                'inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-semibold ' +
                (tab === t.id ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600')
              }
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>

        {loading ? (
          <div className="grid min-h-56 place-items-center text-sm text-slate-500">
            <RefreshCw size={20} className="mb-2 animate-spin" />
            Loading operations data…
          </div>
        ) : (
          activeCompany && (
            <>
              {tab === 'overview' && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Metric label="Leads" value={String(leads.length)} detail="Registered prospects" icon={<Users size={18} />} />
                    <Metric label="Field visits" value={String(visits.length)} detail="Distinct visit entries" icon={<MapPin size={18} />} />
                    <Metric label="Pending duplicate reviews" value={String(pendingDuplicates)} detail="Needs management decision" icon={<GitMerge size={18} />} />
                    <Metric label="Open after-sales cases" value={String(openCare)} detail="Customer retention queue" icon={<MessageSquareWarning size={18} />} />
                  </div>
                  <div className="grid gap-5 lg:grid-cols-2">
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-bold">Daily field activity</h3>
                        <span className="text-xs text-slate-400">Africa/Lagos</span>
                      </div>
                      <div className="mt-4 divide-y divide-slate-100">
                        {daily.slice(0, 10).map((d, i) => (
                          <div key={i} className="flex items-center justify-between gap-3 py-3">
                            <div>
                              <p className="text-sm font-semibold">{person(d.employee_id)}</p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                {new Date(d.visit_date).toLocaleDateString('en-NG')}
                                {d.area ? ` · ${d.area}` : ''}
                              </p>
                            </div>
                            <div className="text-right text-xs text-slate-500 tabular-nums">
                              {d.visits_completed} visits · {d.unique_sites} sites · {d.people_met} contacts
                            </div>
                          </div>
                        ))}
                        {!daily.length && (
                          <p className="py-6 text-sm text-slate-400">
                            Field visit summaries will appear when employees begin recording visits.
                          </p>
                        )}
                      </div>
                    </section>
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Management work queue</h3>
                      <div className="mt-4 space-y-3">
                        <QueueItem label="Duplicate review" value={String(pendingDuplicates)} onClick={() => setTab('duplicates')} />
                        <QueueItem label="Cross-company referrals awaiting acceptance" value={String(pendingReferrals)} onClick={() => setTab('referrals')} />
                        <QueueItem label="Open after-sales and retention cases" value={String(openCare)} onClick={() => setTab('aftercare')} />
                        <button
                          type="button"
                          onClick={runEscalation}
                          disabled={saving}
                          className="mt-2 w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm font-semibold text-amber-900 disabled:opacity-50"
                        >
                          Check overdue follow-ups and notify authorised managers
                        </button>
                      </div>
                    </section>
                  </div>
                </>
              )}

              {tab === 'work-queue' && (
                <div className="space-y-5">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="font-bold">Opportunity outcomes</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      Lost, Deferred and Nurture require reasons. Won is reserved for verified business handoffs.
                    </p>
                    <div className="mt-4 divide-y divide-slate-100">
                      {opportunities
                        .filter((o) => o.outcome_status !== 'won')
                        .map((o) => {
                          const draft = outcomeDrafts[o.id] || { outcome: o.outcome_status || 'open', reason: '' };
                          return (
                            <div key={o.id} className="grid gap-2 py-3 md:grid-cols-[1fr_180px_1fr_auto] md:items-end">
                              <div>
                                <p className="text-sm font-semibold">{o.title}</p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                  {leadName(o.lead_id)} · {o.amount == null ? 'Value not set' : money(o.amount, o.currency || 'NGN')}
                                </p>
                              </div>
                              <Field label="Outcome">
                                <select
                                  value={draft.outcome}
                                  onChange={(e) => setOutcomeDrafts((p) => ({ ...p, [o.id]: { ...draft, outcome: e.target.value } }))}
                                  className={inputClass}
                                >
                                  <option value="open">Open</option>
                                  <option value="lost">Lost</option>
                                  <option value="deferred">Deferred</option>
                                  <option value="nurture">Nurture</option>
                                </select>
                              </Field>
                              <Field label="Reason (required for Lost / Deferred / Nurture)">
                                <input
                                  value={draft.reason}
                                  onChange={(e) => setOutcomeDrafts((p) => ({ ...p, [o.id]: { ...draft, reason: e.target.value } }))}
                                  className={inputClass}
                                />
                              </Field>
                              <button
                                type="button"
                                onClick={() => setOpportunityOutcome(o)}
                                disabled={saving || (['lost', 'deferred', 'nurture'].includes(draft.outcome) && !draft.reason.trim())}
                                className="min-h-[42px] rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
                              >
                                Save outcome
                              </button>
                            </div>
                          );
                        })}
                      {!opportunities.filter((o) => o.outcome_status !== 'won').length && (
                        <p className="py-6 text-sm text-slate-400">No open opportunities needing an outcome decision.</p>
                      )}
                    </div>
                  </section>

                  <div className="grid gap-5 xl:grid-cols-2">
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">New / unassigned leads</h3>
                      <p className="mt-1 text-sm text-slate-500">Assign a follow-up owner without changing the original employee source.</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {leads
                          .filter((l) => !l.assigned_to && l.status !== 'duplicate')
                          .map((l) => (
                            <div key={l.id} className="py-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold">{l.full_name}</p>
                                  <p className="text-xs text-slate-500">
                                    {l.organization_name || l.phone || l.email || 'No contact detail'} · Source: {person(l.originator_id)}
                                  </p>
                                </div>
                                <select
                                  defaultValue=""
                                  aria-label={'Assign lead ' + l.full_name}
                                  onChange={(e) => e.target.value && assignLead(l, e.target.value)}
                                  disabled={saving}
                                  className="max-w-[210px] rounded-lg border border-slate-200 px-2 py-2 text-xs"
                                >
                                  <option value="">Assign follow-up owner</option>
                                  {members.map((m) => (
                                    <option key={m.user_id} value={m.user_id}>
                                      {m.display_name} · {m.role_slug}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          ))}
                        {!leads.some((l) => !l.assigned_to && l.status !== 'duplicate') && (
                          <p className="py-6 text-sm text-slate-400">No unassigned leads at present.</p>
                        )}
                      </div>
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Follow-up task queue</h3>
                      <p className="mt-1 text-sm text-slate-500">Reassign work and review overdue or escalated tasks.</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {tasks
                          .filter((t) => !['completed', 'cancelled'].includes(t.status.toLowerCase()))
                          .map((t) => (
                            <div key={t.id} className="py-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold">{t.title}</p>
                                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    {fmt(t.due_at)} · {person(t.assigned_to)}
                                    {t.escalation_state === 'escalated' ? ' · Escalated' : ''}
                                  </p>
                                </div>
                                <span className="text-xs capitalize text-slate-500">{t.priority}</span>
                              </div>
                              <div className="mt-2">
                                <select
                                  defaultValue={t.assigned_to || ''}
                                  aria-label={'Reassign task ' + t.title}
                                  onChange={(e) => e.target.value && assignTask(t, e.target.value)}
                                  disabled={saving}
                                  className="w-full max-w-[240px] rounded-lg border border-slate-200 px-2 py-2 text-xs"
                                >
                                  <option value="">Assign task</option>
                                  {members.map((m) => (
                                    <option key={m.user_id} value={m.user_id}>
                                      {m.display_name} · {m.role_slug}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          ))}
                        {!tasks.some((t) => !['completed', 'cancelled'].includes(t.status.toLowerCase())) && (
                          <p className="py-6 text-sm text-slate-400">No open CRM follow-up tasks.</p>
                        )}
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {tab === 'visits' && (
                <section className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-bold">Field visits</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        Distinct location visits, people met and outcomes for {activeCompany.company_name}.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadCsv(
                          `crm-visits-${activeCompany.company_slug}.csv`,
                          ['Visit Date', 'Employee', 'Account', 'Site', 'Channel', 'Purpose', 'Products Discussed', 'Outcome', 'Follow-up Required'],
                          visits.map((v) => [
                            v.visit_at,
                            person(v.employee_id),
                            accounts.find((a) => a.id === v.account_id)?.name || '',
                            sites.find((s) => s.id === v.site_id)?.name || '',
                            v.channel,
                            v.purpose || '',
                            v.products_discussed || '',
                            v.outcome || v.notes || '',
                            v.follow_up_required ? 'Yes' : 'No',
                          ])
                        )
                      }
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                    >
                      <Download size={14} />
                      Export CSV
                    </button>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[820px] text-left text-sm">
                      <thead className="border-b border-slate-100 text-xs uppercase text-slate-400">
                        <tr>
                          <th className="py-3">Visit date</th>
                          <th>Employee</th>
                          <th>Account / site</th>
                          <th>Channel</th>
                          <th>Purpose & products</th>
                          <th>Outcome</th>
                          <th>Follow-up / evidence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visits.slice(0, visitPageSize).map((v) => {
                          const acc = accounts.find((a) => a.id === v.account_id);
                          const site = sites.find((s) => s.id === v.site_id);
                          return (
                            <tr key={v.id}>
                              <td className="py-3 tabular-nums">{fmt(v.visit_at)}</td>
                              <td>{person(v.employee_id)}</td>
                              <td>
                                {acc ? (
                                  <button type="button" onClick={() => openAccountProfile(acc)} className="font-semibold text-emerald-700 hover:underline text-left">
                                    {acc.name}
                                  </button>
                                ) : (
                                  '—'
                                )}
                                {site ? <span className="block text-xs text-slate-500">{site.name}</span> : null}
                              </td>
                              <td className="capitalize">{v.channel.replaceAll('_', ' ')}</td>
                              <td>
                                <p className="text-xs font-medium">{v.purpose || '—'}</p>
                                {v.products_discussed && <p className="text-xs text-slate-500">{v.products_discussed}</p>}
                              </td>
                              <td>{v.outcome || v.notes || '—'}</td>
                              <td className="space-y-1">
                                <span className="block text-xs">{v.follow_up_required ? 'Follow-up required' : '—'}</span>
                                {v.evidence_url && (
                                  <button type="button" onClick={() => openVisitPhoto(v.evidence_url!)} className="text-xs font-semibold text-emerald-700 hover:underline">
                                    View photo
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {!visits.length && <p className="py-6 text-sm text-slate-400">No field visits recorded yet.</p>}
                    {visits.length > visitPageSize && (
                      <button
                        type="button"
                        onClick={() => setVisitPageSize((n) => n + 50)}
                        className="mt-4 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
                      >
                        Load more ({visits.length - visitPageSize} remaining)
                      </button>
                    )}
                  </div>
                </section>
              )}

              {tab === 'customers' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                    <div>
                      <h3 className="font-bold">Customer Accounts, Contacts & Sites</h3>
                      <p className="text-xs text-slate-500">Select any customer account to open the full 360° relationship profile.</p>
                    </div>
                    <input
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Filter accounts by name, area, city or segment…"
                      className="h-10 w-72 max-w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="grid gap-5 xl:grid-cols-3">
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Customer accounts ({filteredAccounts.length})</h3>
                      <p className="text-xs text-slate-500">Click any account for Customer 360° view</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {filteredAccounts.slice(0, customerPageSize).map((a) => (
                          <div key={a.id} className="flex items-start justify-between gap-2 py-3">
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => openAccountProfile(a)}
                                className="text-left text-sm font-semibold text-emerald-800 hover:underline"
                              >
                                {a.name}
                              </button>
                              <p className="mt-1 text-xs text-slate-500">
                                {[a.area, a.city].filter(Boolean).join(', ') || 'No location'} · Source: {person(a.originator_id)}
                              </p>
                              <span className="mt-1 inline-block text-[11px] font-medium capitalize text-slate-600">
                                {a.relationship_status.replaceAll('_', ' ')}
                                {a.opt_out ? ' · Opted out' : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openAccountProfile(a)}
                              aria-label={`Open 360 profile for ${a.name}`}
                              className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                            >
                              <Eye size={14} />
                            </button>
                          </div>
                        ))}
                        {!filteredAccounts.length && <p className="py-6 text-sm text-slate-400">No CRM customer accounts match.</p>}
                      </div>
                      {filteredAccounts.length > customerPageSize && (
                        <button
                          type="button"
                          onClick={() => setCustomerPageSize((n) => n + 50)}
                          className="mt-3 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold"
                        >
                          Show more
                        </button>
                      )}
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Contacts ({contacts.length})</h3>
                      <p className="text-xs text-slate-500">Decision-makers, consent preferences and people met</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {contacts.slice(0, customerPageSize).map((c) => {
                          const acc = accounts.find((a) => a.id === c.account_id);
                          return (
                            <div key={c.id} className="py-3">
                              <p className="text-sm font-semibold">{c.full_name}</p>
                              <p className="mt-1 text-xs text-slate-500">
                                {c.job_title || 'Contact'} · {c.phone || c.email || 'No contact details'}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                {acc && (
                                  <button type="button" onClick={() => openAccountProfile(acc)} className="text-emerald-700 hover:underline">
                                    {acc.name}
                                  </button>
                                )}
                                <span>· {c.do_not_contact ? 'Do not contact' : c.marketing_opt_in ? 'Marketing opt-in' : 'No marketing consent'}</span>
                              </div>
                            </div>
                          );
                        })}
                        {!contacts.length && <p className="py-6 text-sm text-slate-400">Contacts will appear as employees capture prospects.</p>}
                      </div>
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Sites / project locations ({sites.length})</h3>
                      <p className="text-xs text-slate-500">Repeated visits link cleanly to the same site</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {sites.slice(0, customerPageSize).map((s) => {
                          const acc = accounts.find((a) => a.id === s.account_id);
                          return (
                            <div key={s.id} className="py-3">
                              <p className="text-sm font-semibold">{s.name}</p>
                              <p className="mt-1 text-xs text-slate-500">{[s.area, s.city].filter(Boolean).join(', ') || 'No location'}</p>
                              {acc && (
                                <button type="button" onClick={() => openAccountProfile(acc)} className="mt-1 text-xs text-emerald-700 hover:underline">
                                  {acc.name}
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {!sites.length && <p className="py-6 text-sm text-slate-400">Sites will appear when recorded by employees.</p>}
                      </div>
                    </section>
                  </div>
                </div>
              )}

              {tab === 'duplicates' && (
                <div className="space-y-5">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="font-bold">Duplicate review queue</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      Potential matches are flagged by normalised phone, email, organisation, account or site. Choose confirm, dismiss, not duplicate, or merge.
                    </p>
                    <div className="mt-4 divide-y divide-slate-100">
                      {duplicates.map((d) => (
                        <div key={d.id} className="grid gap-3 py-4 lg:grid-cols-[1fr_1fr_140px]">
                          <div>
                            <p className="text-sm font-semibold">{leadName(d.lead_id)}</p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              New record · {d.match_type} match · {Number(d.match_score)}%
                            </p>
                          </div>
                          <div>
                            <p className="text-sm font-semibold">{leadName(d.candidate_lead_id)}</p>
                            <p className="text-xs text-slate-500 tabular-nums">Existing candidate · detected {fmt(d.detected_at)}</p>
                          </div>
                          <div className="lg:col-span-3">
                            <input
                              value={reviewReasons[d.id] || ''}
                              onChange={(e) => setReviewReasons((p) => ({ ...p, [d.id]: e.target.value }))}
                              placeholder="Review reason required"
                              className={inputClass}
                            />
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => resolveDuplicate(d, 'not_duplicate')}
                                className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                              >
                                Not a duplicate
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => resolveDuplicate(d, 'dismiss')}
                                className="min-h-[38px] rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                              >
                                Dismiss
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => resolveDuplicate(d, 'confirmed_duplicate')}
                                className="min-h-[38px] rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
                              >
                                Confirm duplicate
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => resolveDuplicate(d, 'merge')}
                                className="min-h-[38px] rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"
                              >
                                Merge into existing record
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                      {!duplicates.length && <p className="py-8 text-sm text-slate-400">No pending duplicate reviews.</p>}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="font-bold">Duplicate decision & merge history</h3>
                    <div className="mt-3 divide-y divide-slate-100">
                      {duplicateHistory.map((d) => (
                        <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                          <div>
                            <p className="font-semibold text-slate-800">
                              {leadName(d.lead_id)} → {leadName(d.candidate_lead_id)}
                            </p>
                            <p className="text-slate-500">
                              {d.match_type} ({Number(d.match_score)}%) · {d.review_reason || 'No reason noted'}
                            </p>
                          </div>
                          <span className="rounded-md border border-slate-200 px-2 py-1 font-medium capitalize text-slate-700">
                            {d.status.replaceAll('_', ' ')}
                          </span>
                        </div>
                      ))}
                      {!duplicateHistory.length && <p className="py-6 text-sm text-slate-400">No resolved duplicate reviews yet.</p>}
                    </div>
                  </section>
                </div>
              )}

              {tab === 'contributions' && (
                <div className="space-y-5">
                  <div className="grid gap-5 xl:grid-cols-2">
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Employee contribution register</h3>
                      <p className="text-xs text-slate-500">Multiple people can contribute to one opportunity without duplicating the lead.</p>
                      <div className="mt-4 divide-y divide-slate-100">
                        {contributors.map((c) => (
                          <div key={c.id} className="py-3">
                            <div className="flex flex-wrap justify-between gap-2">
                              <p className="text-sm font-semibold">{person(c.employee_id)}</p>
                              <span className="text-xs capitalize text-emerald-700">{c.contribution_type.replaceAll('_', ' ')}</span>
                            </div>
                            <p className="mt-1 text-xs text-slate-500 tabular-nums">
                              {c.lead_id ? 'Lead: ' + leadName(c.lead_id) : 'Opportunity: ' + opportunityName(c.opportunity_id)} · {fmt(c.recorded_at)}
                            </p>
                            {c.notes && <p className="mt-1 text-xs text-slate-500">{c.notes}</p>}
                          </div>
                        ))}
                        {!contributors.length && <p className="py-6 text-sm text-slate-400">Contribution records will appear here.</p>}
                      </div>
                    </section>

                    <div className="space-y-5">
                      {canCorrect && (
                        <section className="rounded-2xl border border-slate-200 bg-white p-5">
                          <h3 className="font-bold">Correct original lead attribution</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            Corrections require a reason and evidence reference and create an immutable audit record.
                          </p>
                          <form onSubmit={correctAttribution} className="mt-4 space-y-3">
                            <Field label="Lead">
                              <select
                                required
                                value={correction.lead_id}
                                onChange={(e) => setCorrection((p) => ({ ...p, lead_id: e.target.value }))}
                                className={inputClass}
                              >
                                <option value="">Select lead</option>
                                {leads.map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.full_name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="New originator">
                              <select
                                required
                                value={correction.new_originator_id}
                                onChange={(e) => setCorrection((p) => ({ ...p, new_originator_id: e.target.value }))}
                                className={inputClass}
                              >
                                <option value="">Select active employee</option>
                                {members.map((m) => (
                                  <option key={m.user_id} value={m.user_id}>
                                    {m.display_name} · {m.role_slug}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Reason">
                              <textarea
                                required
                                rows={2}
                                value={correction.reason}
                                onChange={(e) => setCorrection((p) => ({ ...p, reason: e.target.value }))}
                                className={inputClass}
                              />
                            </Field>
                            <Field label="Evidence reference">
                              <input
                                required
                                value={correction.evidence_ref}
                                onChange={(e) => setCorrection((p) => ({ ...p, evidence_ref: e.target.value }))}
                                placeholder="Document, note or case reference"
                                className={inputClass}
                              />
                            </Field>
                            <button disabled={saving} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white">
                              Submit audited correction
                            </button>
                          </form>
                        </section>
                      )}

                      {canCorrect && (
                        <section className="rounded-2xl border border-slate-200 bg-white p-5">
                          <h3 className="font-bold">Record additional contribution</h3>
                          <form onSubmit={addContribution} className="mt-4 space-y-3">
                            <Field label="Record type">
                              <select
                                value={contributionDraft.record_type}
                                onChange={(e) => setContributionDraft((p) => ({ ...p, record_type: e.target.value, record_id: '' }))}
                                className={inputClass}
                              >
                                <option value="lead">Lead</option>
                                <option value="opportunity">Opportunity</option>
                              </select>
                            </Field>
                            <Field label="Lead / opportunity">
                              <select
                                required
                                value={contributionDraft.record_id}
                                onChange={(e) => setContributionDraft((p) => ({ ...p, record_id: e.target.value }))}
                                className={inputClass}
                              >
                                <option value="">Select record</option>
                                {contributionDraft.record_type === 'lead'
                                  ? leads.map((l) => (
                                      <option key={l.id} value={l.id}>
                                        {l.full_name}
                                      </option>
                                    ))
                                  : opportunities.map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.title}
                                      </option>
                                    ))}
                              </select>
                            </Field>
                            <Field label="Employee">
                              <select
                                required
                                value={contributionDraft.employee_id}
                                onChange={(e) => setContributionDraft((p) => ({ ...p, employee_id: e.target.value }))}
                                className={inputClass}
                              >
                                <option value="">Select employee</option>
                                {members.map((m) => (
                                  <option key={m.user_id} value={m.user_id}>
                                    {m.display_name} · {m.role_slug}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Contribution type">
                              <select
                                value={contributionDraft.contribution_type}
                                onChange={(e) => setContributionDraft((p) => ({ ...p, contribution_type: e.target.value }))}
                                className={inputClass}
                              >
                                {[
                                  'first_contact',
                                  'inspection_support',
                                  'technical_support',
                                  'follow_up_owner',
                                  'quotation_negotiation',
                                  'closer',
                                  'relationship_owner',
                                ].map((v) => (
                                  <option key={v} value={v}>
                                    {v.replaceAll('_', ' ')}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label="Notes">
                              <textarea
                                rows={2}
                                value={contributionDraft.notes}
                                onChange={(e) => setContributionDraft((p) => ({ ...p, notes: e.target.value }))}
                                className={inputClass}
                              />
                            </Field>
                            <button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">
                              Record contribution
                            </button>
                          </form>
                        </section>
                      )}
                    </div>
                  </div>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={18} className="text-emerald-700" />
                      <h3 className="font-bold">Immutable attribution audit log</h3>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Every change to lead or opportunity original-source attribution is logged permanently.</p>
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[780px] text-left text-xs">
                        <thead className="border-b border-slate-100 uppercase text-slate-400">
                          <tr>
                            <th className="py-2.5">Timestamp</th>
                            <th>Record</th>
                            <th>Previous originator</th>
                            <th>New originator</th>
                            <th>Changed by</th>
                            <th>Reason & evidence</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {attributionAudits.map((a) => (
                            <tr key={a.id}>
                              <td className="py-2.5 tabular-nums">{fmt(a.changed_at)}</td>
                              <td>{a.lead_id ? `Lead: ${leadName(a.lead_id)}` : `Deal: ${opportunityName(a.opportunity_id)}`}</td>
                              <td>{person(a.previous_originator_id)}</td>
                              <td className="font-semibold text-emerald-800">{person(a.new_originator_id)}</td>
                              <td>{person(a.changed_by)}</td>
                              <td>
                                {a.reason} <span className="text-slate-400">({a.evidence_ref})</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!attributionAudits.length && <p className="py-6 text-sm text-slate-400">No attribution corrections have been recorded.</p>}
                    </div>
                  </section>
                </div>
              )}

              {tab === 'referrals' && (
                <section className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h3 className="font-bold">Cross-company referral handoffs</h3>
                  <p className="mt-1 text-sm text-slate-500">
                    Originating employees retain source credit. Only destination-company managers can accept or reject a pending referral.
                  </p>
                  <div className="mt-4 divide-y divide-slate-100">
                    {referrals.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                        <div>
                          <p className="text-sm font-semibold">
                            {r.customer_name}
                            {r.organization_name ? ' · ' + r.organization_name : ''}
                          </p>
                          <p className="mt-1 text-xs text-slate-500 tabular-nums">
                            From {companies.find((c) => c.company_id === r.source_company_id)?.company_name || r.source_company_id} · {fmt(r.created_at)}
                          </p>
                          <p className="text-xs text-slate-500">Originator: {person(r.originator_id)}</p>
                        </div>
                        <div className="flex flex-col items-end gap-2">
                          <span className="rounded-md border border-slate-200 px-2.5 py-1 text-xs capitalize">{r.status}</span>
                          {r.status === 'pending' && r.target_company_id === companyId && canCross && (
                            <>
                              <input
                                value={referralReasons[r.id] || ''}
                                onChange={(e) => setReferralReasons((p) => ({ ...p, [r.id]: e.target.value }))}
                                placeholder="Optional review / rejection note"
                                className="w-56 rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                              />
                              <select
                                aria-label="Assign destination follow-up owner"
                                value={referralAssignments[r.id] || ''}
                                onChange={(e) => setReferralAssignments((p) => ({ ...p, [r.id]: e.target.value }))}
                                className="w-56 rounded-lg border border-slate-200 px-2 py-2 text-xs"
                              >
                                <option value="">Select follow-up owner</option>
                                {members.map((m) => (
                                  <option key={m.user_id} value={m.user_id}>
                                    {m.display_name} · {m.role_slug}
                                  </option>
                                ))}
                              </select>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => updateReferral(r, 'rejected')}
                                  disabled={saving}
                                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateReferral(r, 'accepted')}
                                  disabled={saving || !referralAssignments[r.id]}
                                  className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                                >
                                  Accept & create lead
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                    {!referrals.length && <p className="py-8 text-sm text-slate-400">No cross-company referrals are recorded.</p>}
                  </div>
                </section>
              )}

              {tab === 'handoffs' && (
                <div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
                  {canVerify && (
                    <form onSubmit={createHandoff} className="rounded-2xl border border-slate-200 bg-white p-5">
                      <h3 className="font-bold">Link verified business record</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Link opportunities to their authoritative project, approved quotation/contract or confirmed Rehab external commercial sale.
                      </p>
                      <div className="mt-4 space-y-3">
                        <Field label="Opportunity">
                          <select
                            required
                            value={handoffDraft.opportunity_id}
                            onChange={(e) => setHandoffDraft((p) => ({ ...p, opportunity_id: e.target.value }))}
                            className={inputClass}
                          >
                            <option value="">Select opportunity</option>
                            {opportunities.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.title}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Handoff type">
                          <select
                            value={handoffDraft.handoff_type}
                            onChange={(e) => setHandoffDraft((p) => ({ ...p, handoff_type: e.target.value, record_id: '' }))}
                            className={inputClass}
                          >
                            {activeCompany.company_slug === 'rehab-global-resources' ? (
                              <option value="rehab_inventory_sale">Rehab confirmed external inventory sale</option>
                            ) : (
                              <>
                                <option value="davejoe_project">Accepted Davejoe project</option>
                                <option value="davejoe_quotation">Accepted Davejoe quotation / contract</option>
                              </>
                            )}
                          </select>
                        </Field>
                        <Field label="Authoritative business record">
                          <select
                            required
                            value={handoffDraft.record_id}
                            onChange={(e) => setHandoffDraft((p) => ({ ...p, record_id: e.target.value }))}
                            className={inputClass}
                          >
                            <option value="">Select record</option>
                            {handoffDraft.handoff_type === 'davejoe_project'
                              ? projects.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.project_code} · {p.name}
                                  </option>
                                ))
                              : handoffDraft.handoff_type === 'davejoe_quotation'
                              ? quotes
                                  .filter((q) => ['accepted', 'signed', 'approved'].includes((q.status || '').toLowerCase()))
                                  .map((q) => (
                                    <option key={q.id} value={q.id}>
                                      {q.reference_no} · {q.title}
                                    </option>
                                  ))
                              : sales.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.sale_number} · {s.customer_name} · {money(s.total_price)}
                                  </option>
                                ))}
                          </select>
                        </Field>
                        <button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">
                          Link for verification
                        </button>
                      </div>
                    </form>
                  )}

                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="font-bold">Business verification register</h3>
                    <div className="mt-4 divide-y divide-slate-100">
                      {links.map((l) => (
                        <div key={l.id} className="py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold">{opportunityName(l.opportunity_id)}</p>
                              <p className="mt-1 text-xs capitalize text-slate-500">
                                {l.handoff_type.replaceAll('_', ' ')} ·{' '}
                                {l.project_id ? 'Project linked' : l.quotation_contract_id ? 'Quotation linked' : 'Sales record linked'}
                              </p>
                            </div>
                            <span className="rounded-md border border-slate-200 px-2.5 py-1 text-xs capitalize">
                              {l.verification_status}
                            </span>
                          </div>
                          {l.verification_status === 'pending' && canVerify && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <input
                                value={handoffReasons[l.id] || ''}
                                onChange={(e) => setHandoffReasons((p) => ({ ...p, [l.id]: e.target.value }))}
                                placeholder="Reason if rejecting"
                                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => verifyHandoff(l, 'rejected')}
                                disabled={saving}
                                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"
                              >
                                Reject
                              </button>
                              <button
                                type="button"
                                onClick={() => verifyHandoff(l, 'verified')}
                                disabled={saving}
                                className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"
                              >
                                Verify
                              </button>
                            </div>
                          )}
                          {l.verified_at && <p className="mt-2 text-xs text-slate-500 tabular-nums">Verified {fmt(l.verified_at)}</p>}
                          {l.verification_note && <p className="mt-1 text-xs text-slate-500">Note: {l.verification_note}</p>}
                        </div>
                      ))}
                      {!links.length && <p className="py-8 text-sm text-slate-400">No business handoffs have been linked yet.</p>}
                    </div>
                  </section>
                </div>
              )}

              {tab === 'aftercare' && (
                <section className="space-y-5">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5">
                    <h3 className="font-bold">Customers & after-sales</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      After verification, a customer-care task is created for satisfaction checks and future needs. Existing project complaints remain in the platform complaint workflow.
                    </p>
                    <form onSubmit={createCustomerCare} className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
                      <Field label="Care type">
                        <select
                          value={careDraft.care_type}
                          onChange={(e) => setCareDraft((p) => ({ ...p, care_type: e.target.value }))}
                          className={inputClass}
                        >
                          {['after_sales', 'satisfaction', 'complaint', 'reorder', 'reactivation', 'referral'].map((v) => (
                            <option key={v} value={v}>
                              {v.replaceAll('_', ' ')}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Subject *">
                        <input
                          required
                          value={careDraft.subject}
                          onChange={(e) => setCareDraft((p) => ({ ...p, subject: e.target.value }))}
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Customer account">
                        <select
                          value={careDraft.account_id}
                          onChange={(e) => setCareDraft((p) => ({ ...p, account_id: e.target.value, contact_id: '' }))}
                          className={inputClass}
                        >
                          <option value="">Not linked</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Contact">
                        <select
                          value={careDraft.contact_id}
                          onChange={(e) => setCareDraft((p) => ({ ...p, contact_id: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">Not linked</option>
                          {contacts
                            .filter((x) => !careDraft.account_id || x.account_id === careDraft.account_id)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.full_name}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label="Related project">
                        <select
                          value={careDraft.project_id}
                          onChange={(e) => setCareDraft((p) => ({ ...p, project_id: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">Not linked</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.project_code} · {p.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Existing complaint (optional)">
                        <select
                          value={careDraft.complaint_id}
                          onChange={(e) => setCareDraft((p) => ({ ...p, complaint_id: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">No complaint linked</option>
                          {complaints.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.reference_no} · {x.subject}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Follow-up owner">
                        <select
                          value={careDraft.owner_id}
                          onChange={(e) => setCareDraft((p) => ({ ...p, owner_id: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">Assign to me</option>
                          {members.map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.display_name} · {m.role_slug}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Due date and time *">
                        <input
                          required
                          type="datetime-local"
                          value={careDraft.due_at}
                          onChange={(e) => setCareDraft((p) => ({ ...p, due_at: e.target.value }))}
                          className={inputClass}
                        />
                      </Field>
                      <div className="md:col-span-2">
                        <Field label="Details">
                          <textarea
                            rows={2}
                            value={careDraft.description}
                            onChange={(e) => setCareDraft((p) => ({ ...p, description: e.target.value }))}
                            className={inputClass}
                          />
                        </Field>
                      </div>
                      <div className="flex justify-end md:col-span-2">
                        <button disabled={saving} className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white">
                          Create customer-care case
                        </button>
                      </div>
                    </form>
                  </div>

                  <section className="rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="divide-y divide-slate-100">
                      {care.map((c) => (
                        <div key={c.id} className="py-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold">{c.subject}</p>
                              <p className="mt-1 text-xs capitalize text-slate-500 tabular-nums">
                                {c.care_type.replaceAll('_', ' ')} · Owner: {person(c.owner_id)} · Due {fmt(c.due_at)}
                              </p>
                              {c.description && <p className="mt-1 text-xs text-slate-500">{c.description}</p>}
                            </div>
                            <span className="rounded-md border border-slate-200 px-2.5 py-1 text-xs capitalize">
                              {c.status.replaceAll('_', ' ')}
                            </span>
                          </div>
                          {!['resolved', 'closed'].includes(c.status) && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <input
                                value={careResolutions[c.id] || ''}
                                onChange={(e) => setCareResolutions((p) => ({ ...p, [c.id]: e.target.value }))}
                                placeholder="Resolution summary before closing"
                                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => resolveCustomerCare(c)}
                                disabled={saving}
                                className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"
                              >
                                Resolve case
                              </button>
                            </div>
                          )}
                          {c.resolution_summary && <p className="mt-2 text-xs text-slate-500">Resolution: {c.resolution_summary}</p>}
                        </div>
                      ))}
                      {!care.length && <p className="py-8 text-sm text-slate-400">No after-sales cases yet.</p>}
                    </div>
                  </section>
                </section>
              )}

              {tab === 'scorecards' && (
                <div className="space-y-5">
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold">Management reports & scorecard filters</h3>
                        <p className="text-xs text-slate-500">
                          Source Credit, Assigned Ownership, Additional Contributions, and Verified Revenue are tracked separately without double-counting.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDatePreset('all');
                          setStartDate('');
                          setEndDate('');
                          setEmployeeFilter('');
                          setRoleFilter('');
                          setSourceFilter('');
                          setStageFilter('');
                          setVerificationFilter('');
                          setAreaFilter('');
                          setSiteFilter('');
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
                      >
                        Reset filters
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Field label="Time period">
                        <select value={datePreset} onChange={(e) => setDatePreset(e.target.value as DatePreset)} className={inputClass}>
                          <option value="all">All time</option>
                          <option value="today">Today</option>
                          <option value="week">This week</option>
                          <option value="month">This month</option>
                          <option value="quarter">This quarter</option>
                          <option value="year">This year</option>
                          <option value="custom">Custom range</option>
                        </select>
                      </Field>
                      <Field label="Employee">
                        <select value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)} className={inputClass}>
                          <option value="">All staff</option>
                          {members.map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.display_name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Role / department">
                        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={inputClass}>
                          <option value="">All roles</option>
                          {availableRoles.map((r) => (
                            <option key={r} value={r}>
                              {r.replaceAll('_', ' ')}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Source / channel">
                        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className={inputClass}>
                          <option value="">All sources</option>
                          {availableSources.map((s) => (
                            <option key={s} value={s}>
                              {s.replaceAll('_', ' ')}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Pipeline stage">
                        <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className={inputClass}>
                          <option value="">All stages</option>
                          {stages.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Transaction verification">
                        <select value={verificationFilter} onChange={(e) => setVerificationFilter(e.target.value)} className={inputClass}>
                          <option value="">All statuses</option>
                          <option value="verified">Verified</option>
                          <option value="pending">Pending verification</option>
                          <option value="rejected">Rejected</option>
                          <option value="unlinked">Unlinked</option>
                        </select>
                      </Field>
                      <Field label="Area">
                        <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} className={inputClass}>
                          <option value="">All areas</option>
                          {availableAreas.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Site / location">
                        <select value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} className={inputClass}>
                          <option value="">All sites</option>
                          {sites.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>

                    {datePreset === 'custom' && (
                      <div className="grid gap-3 sm:grid-cols-2 lg:w-1/2">
                        <Field label="Start date">
                          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
                        </Field>
                        <Field label="End date">
                          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
                        </Field>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2">
                      {(
                        [
                          ['scorecards', 'Employee scorecards'],
                          ['visits', 'Activity & field visits'],
                          ['leads', 'Lead acquisition & conversion'],
                          ['handoffs', 'Pipeline & verified handoffs'],
                          ['followups', 'Follow-up & after-sales'],
                          ['referrals', 'Cross-company referrals'],
                        ] as Array<[ReportView, string]>
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setReportView(id)}
                          className={
                            'rounded-xl px-3 py-2 text-xs font-semibold ' +
                            (reportView === id ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-slate-50 text-slate-700')
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </section>

                  {reportView === 'scorecards' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-bold">Employee performance scorecards</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            {datePreset === 'all' && !employeeFilter && !roleFilter && !sourceFilter && !stageFilter && !verificationFilter && !areaFilter && !siteFilter
                              ? 'Authoritative database view (crm_employee_scorecards).'
                              : 'Filtered dynamically by active criteria.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-scorecards-${activeCompany.company_slug}.csv`,
                              [
                                'Employee', 'Role', 'Visits', 'Unique Sites', 'Leads Originated', 'Qualified',
                                'Assigned Leads', 'Assigned Deals', 'Follow-ups Done', 'Additional Contributions',
                                'Verified Deals Sourced', 'Deals Won Sourced', 'Verified Revenue (NGN)', 'Referrals Sent', 'Referrals Accepted',
                              ],
                              filteredScoreRows.map((s) => [
                                person(s.employee_id), memberRole(s.employee_id), s.visits_logged, s.unique_sites_visited,
                                s.leads_originated, s.leads_qualified, s.leads_assigned, s.opportunities_assigned,
                                s.followups_completed, s.additional_contributions, s.verified_transactions_sourced,
                                s.deals_won_sourced, s.verified_revenue_ngn, s.referrals_sent, s.referrals_accepted,
                              ])
                            )
                          }
                          className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[1050px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-3">Employee</th>
                              <th>Visits</th>
                              <th>Sites</th>
                              <th>Originated</th>
                              <th>Qualified</th>
                              <th>Assigned Leads</th>
                              <th>Assigned Deals</th>
                              <th>Follow-ups</th>
                              <th>Contributions</th>
                              <th>Verified Sourced</th>
                              <th>Won Sourced</th>
                              <th>Verified Revenue</th>
                              <th>Referrals (Acc.)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredScoreRows.map((s) => {
                              const dbRow = scores.find((x) => x.employee_id === s.employee_id);
                              const useDb =
                                datePreset === 'all' &&
                                !employeeFilter &&
                                !roleFilter &&
                                !sourceFilter &&
                                !stageFilter &&
                                !verificationFilter &&
                                !areaFilter &&
                                !siteFilter &&
                                dbRow;
                              const row = useDb ? dbRow : s;
                              return (
                                <tr key={s.employee_id}>
                                  <td className="py-3 font-semibold">{person(row.employee_id)}</td>
                                  <td>{row.visits_logged}</td>
                                  <td>{row.unique_sites_visited}</td>
                                  <td className="font-semibold text-emerald-800">{row.leads_originated}</td>
                                  <td>{row.leads_qualified}</td>
                                  <td>{row.leads_assigned}</td>
                                  <td>{row.opportunities_assigned}</td>
                                  <td>{row.followups_completed}</td>
                                  <td>{row.additional_contributions}</td>
                                  <td>{row.verified_transactions_sourced}</td>
                                  <td>{row.deals_won_sourced}</td>
                                  <td className="font-semibold">{money(Number(row.verified_revenue_ngn || 0))}</td>
                                  <td>
                                    {row.referrals_sent} ({row.referrals_accepted})
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {reportView === 'visits' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold">Filtered field visits report ({filteredVisits.length})</h3>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-visits-report-${activeCompany.company_slug}.csv`,
                              ['Date', 'Employee', 'Account', 'Site', 'Area', 'Channel', 'Purpose', 'Outcome'],
                              filteredVisits.map((v) => [
                                v.visit_at,
                                person(v.employee_id),
                                accounts.find((a) => a.id === v.account_id)?.name || '',
                                sites.find((s) => s.id === v.site_id)?.name || '',
                                sites.find((s) => s.id === v.site_id)?.area || accounts.find((a) => a.id === v.account_id)?.area || '',
                                v.channel,
                                v.purpose || '',
                                v.outcome || v.notes || '',
                              ])
                            )
                          }
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[740px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-2.5">Visit date</th>
                              <th>Employee</th>
                              <th>Account / site</th>
                              <th>Channel</th>
                              <th>Purpose</th>
                              <th>Outcome</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredVisits.slice(0, 100).map((v) => (
                              <tr key={v.id}>
                                <td className="py-2.5">{fmt(v.visit_at)}</td>
                                <td>{person(v.employee_id)}</td>
                                <td>{accounts.find((a) => a.id === v.account_id)?.name || sites.find((s) => s.id === v.site_id)?.name || '—'}</td>
                                <td className="capitalize">{v.channel.replaceAll('_', ' ')}</td>
                                <td>{v.purpose || '—'}</td>
                                <td>{v.outcome || v.notes || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {reportView === 'leads' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold">Lead acquisition & conversion report ({filteredLeads.length})</h3>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-leads-report-${activeCompany.company_slug}.csv`,
                              ['Name', 'Organisation', 'Source Channel', 'Status', 'Originator', 'Assigned Owner', 'Created At'],
                              filteredLeads.map((l) => [
                                l.full_name, l.organization_name || '', l.source_channel || '', l.status,
                                person(l.originator_id), person(l.assigned_to), l.created_at,
                              ])
                            )
                          }
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[740px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-2.5">Lead</th>
                              <th>Source channel</th>
                              <th>Status</th>
                              <th>Original source</th>
                              <th>Assigned owner</th>
                              <th>Created</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredLeads.slice(0, 100).map((l) => (
                              <tr key={l.id}>
                                <td className="py-2.5 font-semibold">{l.full_name}</td>
                                <td className="capitalize">{(l.source_channel || 'other').replaceAll('_', ' ')}</td>
                                <td className="capitalize">{l.status.replaceAll('_', ' ')}</td>
                                <td>{person(l.originator_id)}</td>
                                <td>{person(l.assigned_to)}</td>
                                <td>{fmt(l.created_at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {reportView === 'handoffs' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold">Pipeline & verified handoffs report ({filteredOpportunities.length} deals / {filteredLinks.length} links)</h3>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-pipeline-handoffs-${activeCompany.company_slug}.csv`,
                              ['Deal Title', 'Stage', 'Outcome', 'Amount', 'Originator', 'Assigned Owner', 'Verification Status'],
                              filteredOpportunities.map((o) => {
                                const st = stages.find((s) => s.id === o.stage_id)?.name || '';
                                const lnk = links.find((b) => b.opportunity_id === o.id);
                                return [
                                  o.title, st, o.outcome_status, o.amount || 0, person(o.originator_id),
                                  person(o.assigned_to), lnk?.verification_status || 'unlinked',
                                ];
                              })
                            )
                          }
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[780px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-2.5">Opportunity</th>
                              <th>Stage</th>
                              <th>Outcome (Reason)</th>
                              <th>Value</th>
                              <th>Originator</th>
                              <th>Assigned</th>
                              <th>Verification</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredOpportunities.slice(0, 100).map((o) => {
                              const st = stages.find((s) => s.id === o.stage_id)?.name || '—';
                              const lnk = links.find((b) => b.opportunity_id === o.id);
                              return (
                                <tr key={o.id}>
                                  <td className="py-2.5 font-semibold">{o.title}</td>
                                  <td>{st}</td>
                                  <td className="capitalize">
                                    {o.outcome_status}
                                    {o.lost_reason || o.deferred_reason ? ` (${o.lost_reason || o.deferred_reason})` : ''}
                                  </td>
                                  <td>{o.amount != null ? money(o.amount, o.currency) : '—'}</td>
                                  <td>{person(o.originator_id)}</td>
                                  <td>{person(o.assigned_to)}</td>
                                  <td className="capitalize">{lnk?.verification_status || 'unlinked'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {reportView === 'followups' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold">Follow-up compliance & escalations ({filteredTasks.length})</h3>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-followups-report-${activeCompany.company_slug}.csv`,
                              ['Title', 'Category', 'Assigned To', 'Due At', 'Status', 'Escalation', 'Outcome'],
                              filteredTasks.map((t) => [t.title, t.task_type, person(t.assigned_to), t.due_at || '', t.status, t.escalation_state, t.outcome || ''])
                            )
                          }
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[740px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-2.5">Task</th>
                              <th>Category</th>
                              <th>Assigned to</th>
                              <th>Due date</th>
                              <th>Status</th>
                              <th>Escalation</th>
                              <th>Outcome</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredTasks.slice(0, 100).map((t) => (
                              <tr key={t.id}>
                                <td className="py-2.5 font-semibold">{t.title}</td>
                                <td className="capitalize">{t.task_type.replaceAll('_', ' ')}</td>
                                <td>{person(t.assigned_to)}</td>
                                <td>{fmt(t.due_at)}</td>
                                <td className="capitalize">{t.status}</td>
                                <td className="capitalize">{t.escalation_state}</td>
                                <td>{t.outcome || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {reportView === 'referrals' && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-bold">Cross-company referrals report ({filteredReferrals.length})</h3>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCsv(
                              `crm-referrals-report-${activeCompany.company_slug}.csv`,
                              ['Customer', 'Organisation', 'Originator', 'Status', 'Review Note', 'Created'],
                              filteredReferrals.map((r) => [r.customer_name, r.organization_name || '', person(r.originator_id), r.status, r.review_note || '', r.created_at])
                            )
                          }
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"
                        >
                          <Download size={14} />
                          Export CSV
                        </button>
                      </div>
                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full min-w-[700px] text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-100 uppercase text-slate-400">
                            <tr>
                              <th className="py-2.5">Customer</th>
                              <th>Originator</th>
                              <th>Status</th>
                              <th>Review note</th>
                              <th>Created</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredReferrals.map((r) => (
                              <tr key={r.id}>
                                <td className="py-2.5 font-semibold">{r.customer_name}</td>
                                <td>{person(r.originator_id)}</td>
                                <td className="capitalize">{r.status}</td>
                                <td>{r.review_note || '—'}</td>
                                <td>{fmt(r.created_at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )
        )}
      </main>

      {/* Customer 360° Relationship Profile Drawer */}
      {selectedAccount && account360 && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <div className="h-full w-full max-w-3xl overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Customer 360° Relationship Profile</p>
                <h2 className="mt-1 text-2xl font-bold">{selectedAccount.name}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedAccount.customer_segment.replaceAll('_', ' ')} · {[selectedAccount.area, selectedAccount.city, selectedAccount.address].filter(Boolean).join(', ') || 'No address'} · Source: {person(selectedAccount.originator_id)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAccountId(null)}
                aria-label="Close 360 profile"
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 space-y-6">
              <form onSubmit={saveAccountProfileStatus} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <Field label="Relationship status">
                  <select
                    value={accountStatusEdit.relationship_status}
                    onChange={(e) => setAccountStatusEdit((p) => ({ ...p, relationship_status: e.target.value }))}
                    className={inputClass}
                  >
                    {['prospect', 'active_customer', 'repeat_customer', 'dormant', 'inactive'].map((s) => (
                      <option key={s} value={s}>
                        {s.replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Opt-out reason (required if opted out)">
                  <input
                    value={accountStatusEdit.opt_out_reason}
                    onChange={(e) => setAccountStatusEdit((p) => ({ ...p, opt_out_reason: e.target.value }))}
                    placeholder="Reason for opting out of marketing"
                    className={inputClass}
                  />
                </Field>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={accountStatusEdit.opt_out}
                    onChange={(e) => setAccountStatusEdit((p) => ({ ...p, opt_out: e.target.checked }))}
                  />
                  Opted out of marketing messages
                </label>
                <div className="flex justify-end">
                  <button disabled={saving} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white">
                    Update status
                  </button>
                </div>
              </form>

              <div className="grid gap-4 sm:grid-cols-2">
                <SectionBox title={`Contacts (${account360.accContacts.length})`}>
                  {account360.accContacts.map((c) => (
                    <div key={c.id} className="py-2 text-xs">
                      <p className="font-semibold">{c.full_name}{c.job_title ? ` · ${c.job_title}` : ''}</p>
                      <p className="text-slate-500">{c.phone || c.email || 'No contact detail'} · {c.do_not_contact ? 'Do not contact' : c.marketing_opt_in ? 'Opt-in' : 'No marketing consent'}</p>
                    </div>
                  ))}
                </SectionBox>
                <SectionBox title={`Sites (${account360.accSites.length})`}>
                  {account360.accSites.map((s) => (
                    <div key={s.id} className="py-2 text-xs">
                      <p className="font-semibold">{s.name}</p>
                      <p className="text-slate-500">{[s.area, s.city, s.address].filter(Boolean).join(', ') || 'No address'}</p>
                    </div>
                  ))}
                </SectionBox>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <SectionBox title={`Leads (${account360.accLeads.length})`}>
                  {account360.accLeads.map((l) => (
                    <div key={l.id} className="py-2 text-xs">
                      <p className="font-semibold">{l.full_name}</p>
                      <p className="text-slate-500 capitalize">{l.status.replaceAll('_', ' ')} · Originator: {person(l.originator_id)}</p>
                    </div>
                  ))}
                </SectionBox>
                <SectionBox title={`Opportunities & Handoffs (${account360.accOpps.length})`}>
                  {account360.accOpps.map((o) => {
                    const link = account360.accLinks.find((b) => b.opportunity_id === o.id);
                    return (
                      <div key={o.id} className="py-2 text-xs tabular-nums">
                        <p className="font-semibold">{o.title}</p>
                        <p className="text-slate-500 capitalize">
                          {o.outcome_status} · {o.amount != null ? money(o.amount, o.currency) : 'Unpriced'} · Handoff: {link?.verification_status || 'Unlinked'}
                        </p>
                      </div>
                    );
                  })}
                </SectionBox>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <SectionBox title={`Field Visits (${account360.accVisits.length})`}>
                  {account360.accVisits.map((v) => (
                    <div key={v.id} className="py-2 text-xs tabular-nums">
                      <p className="font-semibold">{fmt(v.visit_at)} · {person(v.employee_id)}</p>
                      <p className="text-slate-500">{v.purpose || v.outcome || v.notes || v.channel}</p>
                    </div>
                  ))}
                </SectionBox>
                <SectionBox title={`Activities & Follow-ups (${account360.accActivities.length + account360.accTasks.length})`}>
                  {account360.accTasks.map((t) => (
                    <div key={t.id} className="py-2 text-xs tabular-nums">
                      <p className="font-semibold">Task: {t.title}</p>
                      <p className="text-slate-500 capitalize">{t.status} · Due {fmt(t.due_at)}</p>
                    </div>
                  ))}
                  {account360.accActivities.slice(0, 6).map((a) => (
                    <div key={a.id} className="py-2 text-xs tabular-nums">
                      <p className="font-semibold">{a.subject}</p>
                      <p className="text-slate-500">{fmt(a.occurred_at)}</p>
                    </div>
                  ))}
                </SectionBox>
              </div>

              <SectionBox title={`Linked Operational Projects, Quotations, Complaints & After-Sales (${account360.accProjects.length + account360.accQuotes.length + account360.accComplaints.length + account360.accCare.length})`}>
                {account360.accProjects.map((p) => (
                  <div key={p.id} className="py-2 text-xs">
                    <p className="font-semibold">Project: {p.project_code} · {p.name}</p>
                    <p className="text-slate-500 capitalize">{p.status || 'Active'}</p>
                  </div>
                ))}
                {account360.accQuotes.map((q) => (
                  <div key={q.id} className="py-2 text-xs">
                    <p className="font-semibold">{q.document_type}: {q.reference_no} · {q.title}</p>
                    <p className="text-slate-500 capitalize">{q.status}</p>
                  </div>
                ))}
                {account360.accComplaints.map((comp) => (
                  <div key={comp.id} className="py-2 text-xs">
                    <p className="font-semibold text-amber-800">Complaint: {comp.reference_no} · {comp.subject}</p>
                    <p className="text-slate-500 capitalize">{comp.status}</p>
                  </div>
                ))}
                {account360.accCare.map((c) => (
                  <div key={c.id} className="py-2 text-xs">
                    <p className="font-semibold">After-Sales: {c.subject}</p>
                    <p className="text-slate-500 capitalize">{c.status} · Owner {person(c.owner_id)}</p>
                  </div>
                ))}
              </SectionBox>
            </div>
          </div>
        </div>
      )}

      {/* Visit Photo Evidence Modal (avoids window.open) */}
      {photoPreviewUrl && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/75 p-4" onClick={() => setPhotoPreviewUrl(null)}>
          <div className="max-w-xl rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold">Field visit evidence photo</h3>
              <button type="button" onClick={() => setPhotoPreviewUrl(null)} className="rounded-lg border p-1.5">
                <X size={16} />
              </button>
            </div>
            <img src={photoPreviewUrl} alt="Field visit evidence" className="max-h-[70vh] w-full rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs font-semibold text-slate-600">
    {label}
    {children}
  </label>
);

const Metric: React.FC<{ label: string; value: string; detail: string; icon: React.ReactNode }> = ({
  label,
  value,
  detail,
  icon,
}) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4">
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">{icon}</span>
    </div>
    <p className="mt-3 text-2xl font-bold tabular-nums">{value}</p>
    <p className="mt-1 text-xs text-slate-400">{detail}</p>
  </div>
);

const QueueItem: React.FC<{ label: string; value: string; onClick: () => void }> = ({ label, value, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center justify-between rounded-xl border border-slate-100 px-3 py-3 text-left text-sm hover:bg-slate-50"
  >
    <span>{label}</span>
    <strong className="tabular-nums">{value}</strong>
  </button>
);

const SectionBox: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const hasContent = React.Children.toArray(children).length > 0;
  return (
    <section className="rounded-xl border border-slate-200 p-4">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      <div className="mt-2 divide-y divide-slate-100">
        {hasContent ? children : <p className="py-2 text-xs text-slate-400">No linked records yet.</p>}
      </div>
    </section>
  );
};
