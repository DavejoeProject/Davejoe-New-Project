import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  FilePlus2,
  FileText,
  Filter,
  Loader2,
  MessageSquareWarning,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { formatCurrency, formatDateTime, formatShortDate } from '../../services/clientPortalService';
import {
  ClientInvoiceRecord,
  ClientPaymentSubmission,
  ClientPortalWorkflowService,
  InvoiceLineItem,
  StaffProjectFinancialSummary,
} from '../../services/clientPortalWorkflowService';
import { EvidenceMediaGallery, StatusText } from '../client-portal/ClientPortalShared';

export type FinancialControlSubView = 'overview' | 'invoices' | 'payments';

interface ClientFinancialManagementModuleProps {
  fixedProjectId?: string;
  initialView?: FinancialControlSubView;
  onDataChanged?: () => void;
}

const STAGE_LABEL_PRESETS = [
  'Mobilisation Deposit',
  'Progress Milestone',
  'Variation Settlement',
  'Final Account Closeout',
];

export const ClientFinancialManagementModule: React.FC<ClientFinancialManagementModuleProps> = ({
  fixedProjectId,
  initialView = 'overview',
  onDataChanged,
}) => {
  const { user, hasAnyPermission } = useAuth();

  const canManageInvoices = hasAnyPermission([
    'finance.create',
    'accounts.transact',
    'finance.approve',
    'accounts.approve',
  ]);
  const canVerifyPayments = hasAnyPermission([
    'accounts.approve',
    'finance.approve',
    'accounts.transact',
  ]);

  const [subView, setSubView] = useState<FinancialControlSubView>(initialView);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(fixedProjectId || 'all');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<
    'all' | 'draft' | 'issued' | 'overdue' | 'voided'
  >('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    'all' | 'pending_verification' | 'clarification_requested' | 'verified' | 'rejected'
  >('pending_verification');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [projects, setProjects] = useState<StaffProjectFinancialSummary[]>([]);
  const [invoices, setInvoices] = useState<ClientInvoiceRecord[]>([]);
  const [payments, setPayments] = useState<ClientPaymentSubmission[]>([]);
  const [clientsById, setClientsById] = useState<
    Record<string, { id: string; name: string; company_name?: string | null }>
  >({});

  // Invoice Create / Edit Modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [invProjectId, setInvProjectId] = useState<string>(fixedProjectId || '');
  const [invStageLabel, setInvStageLabel] = useState('Mobilisation Deposit');
  const [invTitle, setInvTitle] = useState('');
  const [invDescription, setInvDescription] = useState('');
  const [invCurrency, setInvCurrency] = useState('NGN');
  const [invAmount, setInvAmount] = useState('');
  const [invDueDate, setInvDueDate] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invSubcontractConf, setInvSubcontractConf] = useState(false);
  const [invLineItems, setInvLineItems] = useState<InvoiceLineItem[]>([]);
  const [savingInvoice, setSavingInvoice] = useState(false);

  // Void Invoice Modal
  const [voidTarget, setVoidTarget] = useState<ClientInvoiceRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voiding, setVoiding] = useState(false);

  // Payment Verification Modal
  const [reviewTarget, setReviewTarget] = useState<ClientPaymentSubmission | null>(null);
  const [reviewDecision, setReviewDecision] = useState<
    'verified' | 'rejected' | 'clarification_requested'
  >('verified');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewReceiptNo, setReviewReceiptNo] = useState('');
  const [reviewingPayment, setReviewingPayment] = useState(false);

  useEffect(() => {
    if (fixedProjectId) {
      setSelectedProjectId(fixedProjectId);
      setInvProjectId(fixedProjectId);
    }
  }, [fixedProjectId]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 5500);
  }, []);

  const loadWorkspace = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError(null);

      try {
        const ws = await ClientPortalWorkflowService.loadStaffClientFinancialWorkspace(
          fixedProjectId || undefined
        );
        setProjects(ws.projects);
        setInvoices(ws.invoices);
        setPayments(ws.payments);
        setClientsById(ws.clientsById);

        if (!fixedProjectId && ws.projects.length > 0 && !invProjectId) {
          setInvProjectId(ws.projects[0].id);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to load client financial records.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [fixedProjectId, invProjectId]
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Real-time synchronization for client invoices, payment submissions, and project mobilisation changes
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void loadWorkspace({ silent: true });
      }, 300);
    };

    const channelSuffix = fixedProjectId || 'all';
    const filterOpt = fixedProjectId ? { filter: `project_id=eq.${fixedProjectId}` } : {};

    const channel = supabase
      .channel(`accounts-client-financials-${channelSuffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'client_invoices', ...filterOpt },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'client_payment_submissions', ...filterOpt },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'projects',
          ...(fixedProjectId ? { filter: `id=eq.${fixedProjectId}` } : {}),
        },
        scheduleRefresh
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
    };
  }, [fixedProjectId, loadWorkspace]);

  const projectById = useMemo(() => {
    const map: Record<string, StaffProjectFinancialSummary> = {};
    for (const p of projects) map[p.id] = p;
    return map;
  }, [projects]);

  const invoiceById = useMemo(() => {
    const map: Record<string, ClientInvoiceRecord> = {};
    for (const inv of invoices) map[inv.id] = inv;
    return map;
  }, [invoices]);

  const activeProjectFilter = fixedProjectId || (selectedProjectId === 'all' ? null : selectedProjectId);

  const scopedInvoices = useMemo(
    () =>
      activeProjectFilter
        ? invoices.filter((i) => i.project_id === activeProjectFilter)
        : invoices,
    [invoices, activeProjectFilter]
  );

  const scopedPayments = useMemo(
    () =>
      activeProjectFilter
        ? payments.filter((p) => p.project_id === activeProjectFilter)
        : payments,
    [payments, activeProjectFilter]
  );

  const scopedProjects = useMemo(
    () =>
      activeProjectFilter
        ? projects.filter((p) => p.id === activeProjectFilter)
        : projects,
    [projects, activeProjectFilter]
  );

  const getInvoicePaymentStats = useCallback(
    (invoiceId: string, invoiceAmount: number) => {
      const linked = payments.filter((p) => p.invoice_id === invoiceId);
      const verified = linked
        .filter((p) => p.status === 'verified')
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const pending = linked
        .filter((p) => p.status === 'pending_verification' || p.status === 'clarification_requested')
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const remaining = Math.max(0, Number(invoiceAmount || 0) - verified);
      return { verified, pending, remaining, count: linked.length };
    },
    [payments]
  );

  const isInvoiceOverdue = useCallback(
    (inv: ClientInvoiceRecord) => {
      if ((inv.status || 'issued') !== 'issued' || !inv.due_date) return false;
      const stats = getInvoicePaymentStats(inv.id, inv.amount);
      if (stats.remaining <= 0) return false;
      const due = new Date(`${inv.due_date}T23:59:59`);
      return Date.now() > due.getTime();
    },
    [getInvoicePaymentStats]
  );

  const filteredInvoices = useMemo(() => {
    return scopedInvoices.filter((inv) => {
      const st = inv.status || 'issued';
      if (invoiceStatusFilter === 'all') return true;
      if (invoiceStatusFilter === 'overdue') return isInvoiceOverdue(inv);
      return st === invoiceStatusFilter;
    });
  }, [scopedInvoices, invoiceStatusFilter, isInvoiceOverdue]);

  const filteredPayments = useMemo(() => {
    return scopedPayments.filter((pay) =>
      paymentStatusFilter === 'all' ? true : pay.status === paymentStatusFilter
    );
  }, [scopedPayments, paymentStatusFilter]);

  // A.3 Commercial Overview Metrics (100% real DB records)
  const overviewMetrics = useMemo(() => {
    const issued = scopedInvoices.filter((i) => (i.status || 'issued') === 'issued');
    const drafts = scopedInvoices.filter((i) => i.status === 'draft');
    const voided = scopedInvoices.filter((i) => i.status === 'voided');

    const totalIssuedValue = issued.reduce((s, i) => s + Number(i.amount || 0), 0);
    const totalOutstandingInvoices = issued.reduce((s, i) => {
      const st = getInvoicePaymentStats(i.id, i.amount);
      return s + st.remaining;
    }, 0);
    const overdueCount = issued.filter(isInvoiceOverdue).length;

    const pendingSubs = scopedPayments.filter(
      (p) => p.status === 'pending_verification' || p.status === 'clarification_requested'
    );
    const verifiedSubs = scopedPayments.filter((p) => p.status === 'verified');
    const rejectedSubs = scopedPayments.filter((p) => p.status === 'rejected');

    const pendingTotal = pendingSubs.reduce((s, p) => s + Number(p.amount || 0), 0);
    const verifiedTotal = verifiedSubs.reduce((s, p) => s + Number(p.amount || 0), 0);

    const awaitingMobilisation = scopedProjects.filter(
      (p) => p.mobilisation_status !== 'approved'
    );

    return {
      currency:
        scopedProjects[0]?.currency || issued[0]?.currency || 'NGN',
      issuedCount: issued.length,
      draftCount: drafts.length,
      voidedCount: voided.length,
      overdueCount,
      totalIssuedValue,
      totalOutstandingInvoices,
      pendingCount: pendingSubs.length,
      pendingTotal,
      verifiedCount: verifiedSubs.length,
      verifiedTotal,
      rejectedCount: rejectedSubs.length,
      awaitingMobilisation,
    };
  }, [scopedInvoices, scopedPayments, scopedProjects, getInvoicePaymentStats, isInvoiceOverdue]);

  const openNewInvoiceModal = () => {
    const defaultProj =
      (activeProjectFilter ? projectById[activeProjectFilter] : projects[0]) || null;
    setEditingInvoiceId(null);
    setInvProjectId(defaultProj?.id || '');
    setInvStageLabel('Mobilisation Deposit');
    setInvTitle(
      defaultProj ? `${defaultProj.project_code} — Mobilisation Deposit Invoice` : ''
    );
    setInvDescription('');
    setInvCurrency(defaultProj?.currency || 'NGN');
    setInvAmount(
      defaultProj?.mobilisation_required_amount != null && defaultProj.mobilisation_required_amount > 0
        ? String(defaultProj.mobilisation_required_amount)
        : ''
    );
    setInvDueDate(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setInvNotes('');
    setInvSubcontractConf(false);
    setInvLineItems([]);
    setInvoiceModalOpen(true);
  };

  const openEditDraftModal = (inv: ClientInvoiceRecord) => {
    setEditingInvoiceId(inv.id);
    setInvProjectId(inv.project_id);
    setInvStageLabel(inv.stage_label || 'Mobilisation Deposit');
    setInvTitle(inv.title || '');
    setInvDescription(inv.description || '');
    setInvCurrency(inv.currency || 'NGN');
    setInvAmount(String(inv.amount || ''));
    setInvDueDate(inv.due_date || '');
    setInvNotes(inv.notes || '');
    setInvSubcontractConf(Boolean(inv.is_subcontract_confidential));
    setInvLineItems(Array.isArray(inv.line_items) ? inv.line_items : []);
    setInvoiceModalOpen(true);
  };

  const handleAddLineItem = () => {
    setInvLineItems((prev) => [
      ...prev,
      { description: '', quantity: 1, unit_price: 0, amount: 0 },
    ]);
  };

  const handleUpdateLineItem = (
    idx: number,
    patch: Partial<InvoiceLineItem>
  ) => {
    setInvLineItems((prev) => {
      const next = prev.map((row, i) => {
        if (i !== idx) return row;
        const merged = { ...row, ...patch };
        merged.amount =
          Math.round(Number(merged.quantity || 0) * Number(merged.unit_price || 0) * 100) / 100;
        return merged;
      });
      const sum = next.reduce((acc, r) => acc + Number(r.amount || 0), 0);
      if (sum > 0) setInvAmount(String(sum));
      return next;
    });
  };

  const handleRemoveLineItem = (idx: number) => {
    setInvLineItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      const sum = next.reduce((acc, r) => acc + Number(r.amount || 0), 0);
      if (next.length > 0 && sum > 0) setInvAmount(String(sum));
      return next;
    });
  };

  const handleSaveInvoice = async (issueImmediately: boolean) => {
    if (!invProjectId) {
      setError('Select a project first.');
      return;
    }
    const cleanItems = invLineItems.filter((li) => li.description.trim() && li.amount > 0);
    setSavingInvoice(true);
    setError(null);
    try {
      const saved = await ClientPortalWorkflowService.saveClientInvoice({
        invoiceId: editingInvoiceId,
        projectId: invProjectId,
        title: invTitle,
        stageLabel: invStageLabel,
        amount: Number(invAmount),
        dueDate: invDueDate || null,
        currency: invCurrency,
        description: invDescription || null,
        lineItems: cleanItems,
        isSubcontractConfidential: invSubcontractConf,
        notes: invNotes || null,
        issueImmediately,
      });
      setInvoiceModalOpen(false);
      await loadWorkspace({ silent: true });
      onDataChanged?.();
      showNotice(
        saved.status === 'issued'
          ? `Official invoice ${saved.invoice_ref} issued to Client Portal.`
          : `Draft invoice ${saved.invoice_ref} saved (not visible to client until issued).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save invoice.');
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleIssueDraft = async (inv: ClientInvoiceRecord) => {
    setError(null);
    setRefreshing(true);
    try {
      const issued = await ClientPortalWorkflowService.issueClientInvoice(inv.id);
      await loadWorkspace({ silent: true });
      onDataChanged?.();
      showNotice(`Invoice ${issued.invoice_ref} formally issued and synced to Client Portal.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue draft invoice.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleVoidInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    setVoiding(true);
    setError(null);
    try {
      const voided = await ClientPortalWorkflowService.voidClientInvoice(voidTarget.id, voidReason);
      setVoidTarget(null);
      setVoidReason('');
      await loadWorkspace({ silent: true });
      onDataChanged?.();
      showNotice(`Invoice ${voided.invoice_ref} voided.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to void invoice.');
    } finally {
      setVoiding(false);
    }
  };

  const handleReviewPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewingPayment(true);
    setError(null);
    try {
      const res = await ClientPortalWorkflowService.reviewClientPaymentSubmission({
        submissionId: reviewTarget.id,
        decision: reviewDecision,
        notes: reviewNotes,
        receiptNo: reviewDecision === 'verified' ? reviewReceiptNo : undefined,
      });
      setReviewTarget(null);
      setReviewNotes('');
      setReviewReceiptNo('');
      await loadWorkspace({ silent: true });
      onDataChanged?.();
      showNotice(
        reviewDecision === 'verified'
          ? `Payment ${res.submission.payment_ref} verified. Receipt ${res.submission.receipt_no || ''} issued.`
          : reviewDecision === 'clarification_requested'
            ? `Clarification requested on ${res.submission.payment_ref}.`
            : `Payment submission ${res.submission.payment_ref} rejected with audit reason.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit payment decision.');
    } finally {
      setReviewingPayment(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Project Filter */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#18b892] block">
            CLIENT COMMERCIAL &amp; RECONCILIATION CONTROL
          </span>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5 flex items-center gap-2">
            <CircleDollarSign className="w-5 h-5 text-[#18b892]" />
            <span>Client Invoicing, Payment Verification &amp; Mobilisation Ledger</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Project-scoped client billing: drafts stay internal until explicitly issued, and client transfer slips require Accounts verification before official receipts issue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!fixedProjectId && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label="Filter by project"
                className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 max-w-xs"
              >
                <option value="all">All Authorized Projects ({projects.length})</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {canManageInvoices && projects.length > 0 && (
            <button
              type="button"
              onClick={openNewInvoiceModal}
              className="h-9 px-3.5 rounded-xl bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>New Client Invoice</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => loadWorkspace({ silent: true })}
            disabled={refreshing}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#18b892]' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-view navigation */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-1.5 flex items-center gap-1 overflow-x-auto">
        {[
          { key: 'overview' as const, label: 'Commercial Overview', badge: overviewMetrics.awaitingMobilisation.length },
          { key: 'invoices' as const, label: 'Client Invoices', badge: scopedInvoices.length },
          {
            key: 'payments' as const,
            label: 'Payment Verification Queue',
            badge: overviewMetrics.pendingCount,
            highlight: overviewMetrics.pendingCount > 0,
          },
        ].map((tab) => {
          const active = subView === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSubView(tab.key)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active ? 'bg-[#18b892] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  active
                    ? 'bg-white/20 text-white'
                    : tab.highlight
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tab.badge}
              </span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-12 flex flex-col items-center justify-center gap-2.5">
          <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
          <p className="text-xs text-slate-500">Loading authorized client financial records...</p>
        </div>
      ) : projects.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-2">
          <Building2 className="w-8 h-8 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900">No Authorized Projects Found</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            You will see client invoices, payment submissions, and mobilisation readiness here for projects assigned to your account.
          </p>
        </div>
      ) : (
        <>
          {/* A.3 COMMERCIAL OVERVIEW */}
          {subView === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    ISSUED INVOICES
                  </span>
                  <p className="text-lg font-bold font-mono text-slate-900 mt-1">
                    {formatCurrency(overviewMetrics.totalIssuedValue, overviewMetrics.currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {overviewMetrics.issuedCount} issued · {overviewMetrics.draftCount} draft
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    OUTSTANDING INVOICES
                  </span>
                  <p className="text-lg font-bold font-mono text-amber-700 mt-1">
                    {formatCurrency(overviewMetrics.totalOutstandingInvoices, overviewMetrics.currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {overviewMetrics.overdueCount} overdue
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    AWAITING VERIFICATION
                  </span>
                  <p className="text-lg font-bold font-mono text-amber-600 mt-1">
                    {formatCurrency(overviewMetrics.pendingTotal, overviewMetrics.currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {overviewMetrics.pendingCount} payment submission(s)
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    VERIFIED PAYMENTS
                  </span>
                  <p className="text-lg font-bold font-mono text-[#18b892] mt-1">
                    {formatCurrency(overviewMetrics.verifiedTotal, overviewMetrics.currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {overviewMetrics.verifiedCount} verified receipt(s)
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    REJECTED / VOIDED
                  </span>
                  <p className="text-lg font-bold font-mono text-rose-700 mt-1">
                    {overviewMetrics.rejectedCount} rejected
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {overviewMetrics.voidedCount} voided invoice(s)
                  </p>
                </div>
              </div>

              {/* Projects Mobilisation Financial Clearance Table */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Projects Mobilisation Financial Clearance
                    </h3>
                    <p className="text-xs text-slate-500">
                      Contract status, agreed deposit target, issued invoices, and verified settlement per project.
                    </p>
                  </div>
                  <StatusText
                    label={`${overviewMetrics.awaitingMobilisation.length} Awaiting Mobilisation`}
                    tone={overviewMetrics.awaitingMobilisation.length > 0 ? 'amber' : 'emerald'}
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
                        <th className="py-3 px-4">Project &amp; Client</th>
                        <th className="py-3 px-3">Contract Accepted</th>
                        <th className="py-3 px-3 text-right">Deposit Req.</th>
                        <th className="py-3 px-3 text-right">Issued</th>
                        <th className="py-3 px-3 text-right">Verified Paid</th>
                        <th className="py-3 px-3 text-right">Pending Check</th>
                        <th className="py-3 px-4">Mobilisation Gate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scopedProjects.map((proj) => {
                        const pIssued = invoices
                          .filter((i) => i.project_id === proj.id && (i.status || 'issued') === 'issued')
                          .reduce((s, i) => s + Number(i.amount || 0), 0);
                        const pVerified = payments
                          .filter((p) => p.project_id === proj.id && p.status === 'verified')
                          .reduce((s, p) => s + Number(p.amount || 0), 0);
                        const pPending = payments
                          .filter(
                            (p) =>
                              p.project_id === proj.id &&
                              (p.status === 'pending_verification' || p.status === 'clarification_requested')
                          )
                          .reduce((s, p) => s + Number(p.amount || 0), 0);

                        return (
                          <tr key={proj.id} className="hover:bg-slate-50/60">
                            <td className="py-3 px-4">
                              <p className="font-bold text-slate-900">
                                <span className="font-mono text-slate-500 mr-1.5">{proj.project_code}</span>
                                {proj.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {proj.client_name || 'No client linked'} · {Math.round(proj.mobilisation_deposit_rate * 100)}% deposit rule
                              </p>
                            </td>
                            <td className="py-3 px-3">
                              <StatusText
                                label={proj.has_accepted_agreement ? 'Accepted' : 'Pending Quote'}
                                tone={proj.has_accepted_agreement ? 'emerald' : 'amber'}
                              />
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold text-slate-800">
                              {proj.mobilisation_required_amount != null
                                ? formatCurrency(proj.mobilisation_required_amount, proj.currency)
                                : 'Unset'}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-slate-700">
                              {formatCurrency(pIssued, proj.currency)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-[#18b892]">
                              {formatCurrency(pVerified, proj.currency)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-amber-700">
                              {formatCurrency(pPending, proj.currency)}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText
                                label={
                                  proj.mobilisation_status === 'approved'
                                    ? 'Approved'
                                    : proj.mobilisation_status === 'awaiting_mobilisation'
                                      ? 'Awaiting Mobilisation'
                                      : 'Awaiting Agreement'
                                }
                                tone={proj.mobilisation_status === 'approved' ? 'emerald' : 'amber'}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* A.1 CLIENT INVOICES */}
          {subView === 'invoices' && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Client Invoice Register</h3>
                  <p className="text-xs text-slate-500">
                    Draft invoices remain hidden from clients until explicitly issued. Voided invoices require a mandatory reason and cannot hold verified payments.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'draft', 'issued', 'overdue', 'voided'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setInvoiceStatusFilter(st)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize cursor-pointer border ${
                        invoiceStatusFilter === st
                          ? 'bg-[#18b892] text-white border-[#18b892]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {filteredInvoices.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">No invoices match this view</p>
                  <p className="text-xs text-slate-500">
                    Create a draft or issue an official invoice to initiate client billing on this project.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => {
                    const proj = projectById[inv.project_id];
                    const client = clientsById[inv.client_id];
                    const clientLabel = client?.company_name?.trim() || client?.name || proj?.client_name || 'Client';
                    const st = inv.status || 'issued';
                    const stats = getInvoicePaymentStats(inv.id, inv.amount);
                    const overdue = isInvoiceOverdue(inv);

                    return (
                      <div key={inv.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                        <div className="space-y-1 max-w-2xl">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-slate-700">{inv.invoice_ref}</span>
                            <StatusText
                              label={
                                st === 'voided'
                                  ? 'VOIDED'
                                  : st === 'draft'
                                    ? 'DRAFT (INTERNAL ONLY)'
                                    : overdue
                                      ? 'ISSUED · OVERDUE'
                                      : stats.remaining === 0
                                        ? 'ISSUED · SETTLED'
                                        : 'ISSUED'
                              }
                              tone={
                                st === 'voided' || overdue
                                  ? 'rose'
                                  : st === 'draft'
                                    ? 'slate'
                                    : stats.remaining === 0
                                      ? 'emerald'
                                      : 'amber'
                              }
                            />
                            {inv.is_subcontract_confidential && (
                              <StatusText label="Subcontract Confidential" tone="sky" />
                            )}
                          </div>

                          <p className="text-sm font-bold text-slate-900">{inv.title}</p>
                          <p className="text-slate-500">
                            {proj ? `${proj.project_code} — ${proj.name}` : 'Project'} · Client: {clientLabel} · Stage: {inv.stage_label}
                            {inv.due_date ? ` · Due ${formatShortDate(inv.due_date)}` : ''}
                          </p>
                          {inv.description && <p className="text-slate-600">{inv.description}</p>}
                          {Array.isArray(inv.line_items) && inv.line_items.length > 0 && (
                            <p className="text-[11px] text-slate-500 font-mono">
                              {inv.line_items.length} line item(s):{' '}
                              {inv.line_items.map((li) => `${li.description} (${formatCurrency(li.amount, inv.currency)})`).join(' · ')}
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            Created {formatDateTime(inv.created_at)}
                            {inv.issued_at ? ` · Issued by ${inv.issued_by_name || 'Accounts'} on ${formatDateTime(inv.issued_at)}` : ''}
                            {inv.voided_at ? ` · Voided by ${inv.voided_by_name || 'Accounts'}: "${inv.void_reason}"` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <div className="text-right">
                            <p className="text-base font-bold font-mono text-slate-900">
                              {formatCurrency(inv.amount, inv.currency)}
                            </p>
                            {st === 'issued' && (
                              <p className="text-[11px] font-mono text-slate-500">
                                Verified: {formatCurrency(stats.verified, inv.currency)} · Due: {formatCurrency(stats.remaining, inv.currency)}
                              </p>
                            )}
                          </div>

                          {canManageInvoices && st === 'draft' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditDraftModal(inv)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                              >
                                Edit Draft
                              </button>
                              <button
                                type="button"
                                onClick={() => handleIssueDraft(inv)}
                                className="px-3 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Send className="w-3 h-3" /> Issue to Client
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidTarget(inv);
                                  setVoidReason('');
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                              >
                                Void
                              </button>
                            </div>
                          )}

                          {canManageInvoices && st === 'issued' && (
                            <button
                              type="button"
                              disabled={stats.verified > 0}
                              title={
                                stats.verified > 0
                                  ? 'Invoices with verified client payments cannot be voided.'
                                  : 'Void / cancel this invoice'
                              }
                              onClick={() => {
                                setVoidTarget(inv);
                                setVoidReason('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Void Invoice
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* A.2 CLIENT PAYMENT VERIFICATION QUEUE */}
          {subView === 'payments' && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Client Payment Evidence Verification Queue
                  </h3>
                  <p className="text-xs text-slate-500">
                    Inspect uploaded bank slips via private signed URLs before verifying settlement, requesting clarification, or rejecting with a mandatory reason.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'pending_verification', label: 'Pending' },
                      { key: 'clarification_requested', label: 'Clarification' },
                      { key: 'verified', label: 'Verified' },
                      { key: 'rejected', label: 'Rejected' },
                      { key: 'all', label: 'All' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setPaymentStatusFilter(st.key)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border ${
                        paymentStatusFilter === st.key
                          ? 'bg-[#18b892] text-white border-[#18b892]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredPayments.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-slate-700">
                    No payment submissions in this filter
                  </p>
                  <p className="text-xs text-slate-500">
                    Client transfer slips submitted from the Client Portal appear here immediately as Pending Verification.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredPayments.map((pay) => {
                    const proj = projectById[pay.project_id];
                    const inv = invoiceById[pay.invoice_id];
                    const client = clientsById[pay.client_id];
                    const clientName =
                      client?.company_name?.trim() || client?.name || proj?.client_name || 'Client';
                    const isSelfSubmitted = Boolean(
                      user?.id && pay.submitted_by_user_id && pay.submitted_by_user_id === user.id
                    );
                    const canReviewThis =
                      canVerifyPayments &&
                      !isSelfSubmitted &&
                      (pay.status === 'pending_verification' ||
                        pay.status === 'clarification_requested');

                    return (
                      <div key={pay.id} className="p-5 space-y-3 text-xs">
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-800">{pay.payment_ref}</span>
                              <StatusText
                                label={
                                  pay.status === 'verified'
                                    ? `VERIFIED · ${pay.receipt_no || 'RECEIPT'}`
                                    : pay.status === 'rejected'
                                      ? 'REJECTED'
                                      : pay.status === 'clarification_requested'
                                        ? 'CLARIFICATION REQUESTED'
                                        : 'PENDING VERIFICATION'
                                }
                                tone={
                                  pay.status === 'verified'
                                    ? 'emerald'
                                    : pay.status === 'rejected'
                                      ? 'rose'
                                      : 'amber'
                                }
                              />
                            </div>

                            <p className="text-sm font-bold text-slate-900 font-mono">
                              {formatCurrency(pay.amount, pay.currency)}
                            </p>
                            <p className="text-slate-600">
                              <strong>{clientName}</strong> · {proj ? `${proj.project_code} (${proj.name})` : 'Project'} · Invoice:{' '}
                              <span className="font-mono">{inv?.invoice_ref || pay.invoice_id.slice(0, 8)}</span>{' '}
                              {inv ? `— ${inv.title}` : ''}
                            </p>
                            <p className="text-slate-500 font-mono">
                              Method: {pay.payment_method.replace(/_/g, ' ')} · Transfer Ref: {pay.transfer_reference}
                              {pay.payment_date ? ` · Payment Date: ${formatShortDate(pay.payment_date)}` : ''} · Submitted{' '}
                              {formatDateTime(pay.submitted_at)} by {pay.submitted_by_name || clientName}
                            </p>

                            {pay.review_notes && (
                              <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 mt-1">
                                <strong>Accounts Review Note:</strong> {pay.review_notes}
                              </p>
                            )}
                            {pay.reviewed_by_name && (
                              <p className="text-[11px] text-slate-400">
                                Reviewed by {pay.reviewed_by_name} on {formatDateTime(pay.reviewed_at)}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canReviewThis && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewTarget(pay);
                                    setReviewDecision('verified');
                                    setReviewNotes('');
                                    setReviewReceiptNo('');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" /> Verify Payment
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewTarget(pay);
                                    setReviewDecision('clarification_requested');
                                    setReviewNotes('');
                                    setReviewReceiptNo('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Clock className="w-3.5 h-3.5" /> Clarify
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewTarget(pay);
                                    setReviewDecision('rejected');
                                    setReviewNotes('');
                                    setReviewReceiptNo('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> Reject
                                </button>
                              </>
                            )}
                            {isSelfSubmitted && pay.status === 'pending_verification' && (
                              <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                                Separation of Duties: another verifier must review your submission
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Private Signed URL Evidence Gallery */}
                        <div className="pt-1 border-t border-slate-100">
                          <p className="text-[11px] font-semibold text-slate-500">
                            Uploaded Payment Receipt / Transfer Evidence
                          </p>
                          <EvidenceMediaGallery
                            items={pay.evidence_media || []}
                            emptyText="No receipt file attached."
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* CREATE / EDIT INVOICE MODAL */}
      {invoiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-6 space-y-4 shadow-2xl my-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingInvoiceId ? 'Edit Draft Client Invoice' : 'Create Client Invoice'}
              </h3>
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project *</label>
                <select
                  value={invProjectId}
                  disabled={Boolean(editingInvoiceId) || Boolean(fixedProjectId)}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setInvProjectId(pid);
                    const p = projectById[pid];
                    if (p) {
                      setInvCurrency(p.currency || 'NGN');
                      if (!editingInvoiceId && p.mobilisation_required_amount) {
                        setInvAmount(String(p.mobilisation_required_amount));
                      }
                    }
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-50"
                >
                  <option value="">Select project...</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.project_code} — {p.name} {p.client_name ? `(${p.client_name})` : '(No Client)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Billing Stage *</label>
                <select
                  value={STAGE_LABEL_PRESETS.includes(invStageLabel) ? invStageLabel : 'Custom'}
                  onChange={(e) =>
                    setInvStageLabel(e.target.value === 'Custom' ? '' : e.target.value)
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  {STAGE_LABEL_PRESETS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value="Custom">Custom Stage</option>
                </select>
                {!STAGE_LABEL_PRESETS.includes(invStageLabel) && (
                  <input
                    type="text"
                    value={invStageLabel}
                    onChange={(e) => setInvStageLabel(e.target.value)}
                    placeholder="Enter billing stage label..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 mt-1.5"
                  />
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Invoice Title *</label>
                <input
                  type="text"
                  required
                  value={invTitle}
                  onChange={(e) => setInvTitle(e.target.value)}
                  placeholder="e.g. Initial 60% Mobilisation Deposit — AA19"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Currency *</label>
                <select
                  value={invCurrency}
                  onChange={(e) => setInvCurrency(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="NGN">NGN</option>
                  <option value="USD">USD</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  value={invDueDate}
                  onChange={(e) => setInvDueDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={invDescription}
                  onChange={(e) => setInvDescription(e.target.value)}
                  placeholder="Commercial scope & payment instruction summary..."
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            {/* Structured Line Items */}
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Invoice Line Items (Optional — auto-calculates total)
                </span>
                <button
                  type="button"
                  onClick={handleAddLineItem}
                  className="text-[#18b892] font-semibold hover:underline cursor-pointer"
                >
                  + Add Line Item
                </button>
              </div>

              {invLineItems.map((li, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={li.description}
                    onChange={(e) => handleUpdateLineItem(idx, { description: e.target.value })}
                    placeholder="Line item description"
                    className="col-span-5 h-8 px-2.5 rounded-lg border border-slate-200"
                  />
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={li.quantity}
                    onChange={(e) =>
                      handleUpdateLineItem(idx, { quantity: Number(e.target.value) })
                    }
                    placeholder="Qty"
                    className="col-span-2 h-8 px-2 rounded-lg border border-slate-200 font-mono"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={li.unit_price}
                    onChange={(e) =>
                      handleUpdateLineItem(idx, { unit_price: Number(e.target.value) })
                    }
                    placeholder="Unit price"
                    className="col-span-3 h-8 px-2 rounded-lg border border-slate-200 font-mono"
                  />
                  <span className="col-span-1 text-right font-mono font-semibold text-slate-700 truncate">
                    {li.amount}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveLineItem(idx)}
                    className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Total Invoice Amount ({invCurrency}) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={invAmount}
                  onChange={(e) => setInvAmount(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono font-bold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Internal / Remittance Notes</label>
                <input
                  type="text"
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  placeholder="Optional bank account or tranche reference..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={invSubcontractConf}
                onChange={(e) => setInvSubcontractConf(e.target.checked)}
                className="accent-[#18b892]"
              />
              Subcontract Confidential (hidden from contacts with hide_subcontract_pricing enabled)
            </label>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setInvoiceModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingInvoice}
                onClick={() => handleSaveInvoice(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingInvoice ? 'Saving...' : 'Save as Draft'}
              </button>
              <button
                type="button"
                disabled={savingInvoice}
                onClick={() => handleSaveInvoice(true)}
                className="px-4 py-2 rounded-xl bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{savingInvoice ? 'Issuing...' : 'Issue to Client Portal'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VOID INVOICE MODAL */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleVoidInvoice}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Void Invoice · {voidTarget.invoice_ref}
              </h3>
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Voiding cancels this invoice and removes it from active client balances. Provide an audit-logged cancellation reason.
            </p>
            <textarea
              rows={3}
              required
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Mandatory cancellation reason..."
              className="w-full p-2.5 rounded-lg border border-slate-200 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={voiding}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {voiding ? 'Voiding...' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PAYMENT VERIFICATION / REJECTION / CLARIFICATION MODAL */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReviewPayment}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {reviewDecision === 'verified'
                  ? `Verify Payment · ${reviewTarget.payment_ref}`
                  : reviewDecision === 'clarification_requested'
                    ? `Request Clarification · ${reviewTarget.payment_ref}`
                    : `Reject Payment · ${reviewTarget.payment_ref}`}
              </h3>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <p className="font-bold text-slate-900 font-mono">
                {formatCurrency(reviewTarget.amount, reviewTarget.currency)}
              </p>
              <p className="text-slate-600 font-mono">
                Transfer Ref: {reviewTarget.transfer_reference}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              {reviewDecision === 'verified' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Official Receipt Number (optional — auto-generated if blank)
                  </label>
                  <input
                    type="text"
                    value={reviewReceiptNo}
                    onChange={(e) => setReviewReceiptNo(e.target.value)}
                    placeholder="e.g. RCT-2026-0014"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {reviewDecision === 'verified'
                    ? 'Accounts Reconciliation Note (optional)'
                    : 'Mandatory Explanation / Reason *'}
                </label>
                <textarea
                  rows={3}
                  required={reviewDecision !== 'verified'}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={
                    reviewDecision === 'verified'
                      ? 'Confirmed cleared settlement in corporate bank statement...'
                      : 'Specify discrepancy, unverified transfer ref, or missing receipt details...'
                  }
                  className="w-full p-2.5 rounded-lg border border-slate-200"
                />
              </div>

              {reviewDecision !== 'verified' && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 flex items-start gap-2 text-amber-800">
                  <MessageSquareWarning className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This message is immediately visible to the client in the Client Portal and logged to the audit trail.
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reviewingPayment}
                className={`px-4 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  reviewDecision === 'rejected'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : reviewDecision === 'clarification_requested'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#18b892] hover:bg-[#149f7e]'
                }`}
              >
                {reviewingPayment
                  ? 'Recording...'
                  : reviewDecision === 'verified'
                    ? 'Confirm Payment Verified'
                    : reviewDecision === 'clarification_requested'
                      ? 'Send Clarification Request'
                      : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
