import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  Lock,
  Percent,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../hooks/useAuth';
import { formatCurrency, formatDateTime, formatShortDate } from '../../services/clientPortalService';
import {
  ClientPortalWorkflowService,
  ProjectMobilisationReadiness,
} from '../../services/clientPortalWorkflowService';
import { StatusText } from './ClientPortalShared';

interface MobilisationGovernancePanelProps {
  projectId: string;
  onRefreshProject?: () => Promise<void>;
  onNavigateToFinancials?: () => void;
}

export const MobilisationGovernancePanel: React.FC<MobilisationGovernancePanelProps> = ({
  projectId,
  onRefreshProject,
  onNavigateToFinancials,
}) => {
  const { hasPermission, hasAnyPermission } = useAuth();

  const canApproveMobilisation = hasPermission('projects.approve');
  const canAdjustDepositTerms = hasAnyPermission([
    'projects.approve',
    'finance.create',
    'accounts.transact',
    'finance.approve',
    'accounts.approve',
  ]);
  const canInspectFinancials = hasAnyPermission([
    'projects.approve',
    'finance.view',
    'accounts.view',
    'finance.create',
    'accounts.transact',
    'finance.approve',
    'accounts.approve',
  ]);

  const [readiness, setReadiness] = useState<ProjectMobilisationReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Deposit Rate editor state
  const [editingTerms, setEditingTerms] = useState(false);
  const [depositPctInput, setDepositPctInput] = useState('');
  const [termsNote, setTermsNote] = useState('');
  const [savingTerms, setSavingTerms] = useState(false);

  // Mobilisation Approval form state
  const [approvalNotes, setApprovalNotes] = useState('');
  const [approving, setApproving] = useState(false);
  const [confirmApproveModal, setConfirmApproveModal] = useState(false);

  const loadReadiness = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!projectId) return;
      if (!options?.silent) setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        const res = await ClientPortalWorkflowService.getProjectMobilisationReadiness(projectId);
        setReadiness(res);
        setDepositPctInput(res.mobilisation_deposit_rate == null ? '' : String(Math.round(Number(res.mobilisation_deposit_rate) * 100)));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to verify project mobilisation readiness from server.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  // Live project-scoped realtime subscription across mobilisation governance tables
  useEffect(() => {
    if (!projectId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void loadReadiness({ silent: true });
      }, 300);
    };

    const channel = supabase
      .channel(`mobilisation-governance-${projectId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects', filter: `id=eq.${projectId}` },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'client_quotations_contracts',
          filter: `project_id=eq.${projectId}`,
        },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'client_invoices',
          filter: `project_id=eq.${projectId}`,
        },
        schedule
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'client_payment_submissions',
          filter: `project_id=eq.${projectId}`,
        },
        schedule
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
    };
  }, [projectId, loadReadiness]);

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(depositPctInput);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      setError('Enter an agreed deposit percentage between 1% and 100%.');
      return;
    }
    setSavingTerms(true);
    setError(null);
    try {
      const updated = await ClientPortalWorkflowService.updateProjectMobilisationTerms({
        projectId,
        depositRate: Math.round((pct / 100) * 10000) / 10000,
        notes: termsNote || undefined,
      });
      setReadiness(updated);
      setEditingTerms(false);
      setTermsNote('');
      if (onRefreshProject) await onRefreshProject();
      setNotice(`Mobilisation deposit requirement updated to ${pct}% and synced.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update mobilisation deposit terms.'
      );
    } finally {
      setSavingTerms(false);
    }
  };

  const handleApproveMobilisation = async (e: React.FormEvent) => {
    e.preventDefault();
    setApproving(true);
    setError(null);
    try {
      const updated = await ClientPortalWorkflowService.approveProjectMobilisation({
        projectId,
        notes: approvalNotes || undefined,
      });
      setReadiness(updated);
      setConfirmApproveModal(false);
      setApprovalNotes('');
      if (onRefreshProject) await onRefreshProject();
      setNotice(
        `Mobilisation approved for ${updated.project_code}. Client Portal status synced immediately.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mobilisation approval was rejected.');
    } finally {
      setApproving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/90 p-12 flex flex-col items-center justify-center gap-2.5">
        <Loader2 className="w-6 h-6 animate-spin text-[#18b892]" />
        <p className="text-xs text-slate-500">Verifying server mobilisation conditions...</p>
      </div>
    );
  }

  if (!readiness) {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-8 text-center space-y-3">
        <AlertTriangle className="w-7 h-7 text-rose-500 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900">
          Mobilisation Governance Record Unavailable
        </h3>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          {error || 'Unable to verify project mobilisation readiness from the server.'}
        </p>
        <button
          type="button"
          onClick={() => loadReadiness()}
          className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Retry Server Check
        </button>
      </div>
    );
  }

  const isApproved = readiness.mobilisation_status === 'approved';
  const checklist: { label: string; ok: boolean; detail: string }[] = [
    {
      label: 'Client Account Linked',
      ok: Boolean(readiness.client_id),
      detail: readiness.client_name
        ? `Linked to ${readiness.client_name}`
        : 'Link a Client Account in Brief & Specs first',
    },
    {
      label: 'Commercial Quotation / Contract Accepted',
      ok: readiness.has_accepted_agreement,
      detail: readiness.has_accepted_agreement
        ? `${readiness.accepted_quotation_ref || 'Agreement'} v${readiness.accepted_quotation_version || 1} accepted by ${readiness.accepted_quotation_by_name || 'Client'}`
        : 'Client must formally accept an issued quotation or contract',
    },
    {
      label: 'Agreed Deposit Target Defined',
      ok:
        readiness.mobilisation_required_amount != null &&
        readiness.mobilisation_required_amount > 0,
      detail:
        readiness.mobilisation_required_amount != null
          ? `${Math.round(readiness.mobilisation_deposit_rate * 100)}% deposit target = ${formatCurrency(readiness.mobilisation_required_amount, readiness.currency)}`
          : 'Requires accepted contract or contract value + deposit percentage',
    },
    {
      label: 'Official Client Invoice Issued',
      ok: readiness.issued_invoices_count > 0,
      detail:
        readiness.issued_invoices_count > 0
          ? `${readiness.issued_invoices_count} issued (${formatCurrency(readiness.issued_invoices_total || 0, readiness.currency)})`
          : `${readiness.draft_invoices_count} draft(s) only — Accounts must issue an official invoice`,
    },
    {
      label: 'Mobilisation Deposit Verified by Accounts',
      ok: readiness.deposit_satisfied,
      detail: readiness.deposit_satisfied
        ? `Verified receipts: ${formatCurrency(readiness.verified_paid_total || 0, readiness.currency)}`
        : `Verified ${formatCurrency(readiness.verified_paid_total || 0, readiness.currency)} of ${formatCurrency(readiness.mobilisation_required_amount || 0, readiness.currency)} required`,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#18b892] block">
            SERVER-ENFORCED MOBILISATION GOVERNANCE GATE
          </span>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#18b892]" />
            <span>
              {readiness.project_code} — {readiness.project_name}
            </span>
          </h3>
          <p className="text-xs text-slate-500">
            Client: <strong>{readiness.client_name || 'Unlinked'}</strong> · Delivery Model:{' '}
            {(readiness.project_delivery_model || 'direct_residential').replace(/_/g, ' ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <StatusText
            label={
              isApproved
                ? 'MOBILISATION APPROVED'
                : readiness.mobilisation_status === 'awaiting_mobilisation'
                  ? 'AWAITING MOBILISATION APPROVAL'
                  : 'AWAITING COMMERCIAL AGREEMENT'
            }
            tone={isApproved ? 'emerald' : 'amber'}
          />

          <button
            type="button"
            onClick={() => loadReadiness({ silent: true })}
            disabled={refreshing}
            className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#18b892]' : ''}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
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

      {/* Commercial & Financial Readiness KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/80 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            CONTRACT VALUE
          </span>
          <p className="text-base font-bold font-mono text-slate-900 mt-1">
            {canInspectFinancials
              ? formatCurrency(readiness.contract_value || 0, readiness.currency)
              : 'Restricted'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {readiness.has_accepted_agreement ? 'Agreement accepted' : 'Agreement pending'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            REQUIRED DEPOSIT ({Math.round(readiness.mobilisation_deposit_rate * 100)}%)
          </span>
          <p className="text-base font-bold font-mono text-slate-900 mt-1">
            {canInspectFinancials && readiness.mobilisation_required_amount != null
              ? formatCurrency(readiness.mobilisation_required_amount, readiness.currency)
              : canInspectFinancials
                ? 'Unset'
                : 'Restricted'}
          </p>
          {!isApproved && canAdjustDepositTerms && (
            <button
              type="button"
              onClick={() => setEditingTerms((v) => !v)}
              className="text-[11px] font-semibold text-[#18b892] hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
            >
              <Percent className="w-3 h-3" /> Edit Deposit %
            </button>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            ISSUED INVOICES
          </span>
          <p className="text-base font-bold font-mono text-slate-900 mt-1">
            {canInspectFinancials
              ? formatCurrency(readiness.issued_invoices_total || 0, readiness.currency)
              : 'Restricted'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {readiness.issued_invoices_count} issued · {readiness.draft_invoices_count} draft
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            VERIFIED PAID
          </span>
          <p className="text-base font-bold font-mono text-[#18b892] mt-1">
            {canInspectFinancials
              ? formatCurrency(readiness.verified_paid_total || 0, readiness.currency)
              : 'Restricted'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Pending check:{' '}
            {canInspectFinancials
              ? formatCurrency(readiness.pending_verification_total || 0, readiness.currency)
              : 'Restricted'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/80 p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            OUTSTANDING BALANCE
          </span>
          <p className="text-base font-bold font-mono text-amber-700 mt-1">
            {canInspectFinancials
              ? formatCurrency(readiness.outstanding_balance || 0, readiness.currency)
              : 'Restricted'}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {readiness.pending_verification_count} pending · {readiness.rejected_payments_count} rejected
          </p>
        </div>
      </div>

      {/* Deposit Percentage Editor */}
      {editingTerms && !isApproved && canAdjustDepositTerms && (
        <form
          onSubmit={handleSaveTerms}
          className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900">Update Mobilisation Deposit Rule</h4>
            <button
              type="button"
              onClick={() => setEditingTerms(false)}
              className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Deposit Percentage (%)
              </label>
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                required
                value={depositPctInput}
                onChange={(e) => setDepositPctInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Governance Note (optional)
              </label>
              <input
                type="text"
                value={termsNote}
                onChange={(e) => setTermsNote(e.target.value)}
                placeholder="e.g. Agreed 60% mobilisation deposit per signed quotation terms"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingTerms}
              className="px-4 py-2 rounded-lg bg-[#18b892] hover:bg-[#149f7e] text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingTerms ? 'Updating...' : 'Save Deposit Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Mobilisation Checklist & Approval Action */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/90 p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                Pre-Mobilisation Verification Checklist
              </h4>
              <p className="text-xs text-slate-500">
                All conditions are validated by the database prior to Mobilisation Approval.
              </p>
            </div>
            <FileCheck2 className="w-4 h-4 text-[#18b892]" />
          </div>

          <div className="space-y-2.5 text-xs">
            {checklist.map((item) => (
              <div
                key={item.label}
                className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                  item.ok
                    ? 'bg-emerald-50/50 border-emerald-200/80'
                    : 'bg-amber-50/50 border-amber-200/80'
                }`}
              >
                {item.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-[#18b892] shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-bold text-slate-900">{item.label}</p>
                  <p className="text-slate-600 mt-0.5">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>

          {onNavigateToFinancials && (
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={onNavigateToFinancials}
                className="text-xs font-semibold text-[#18b892] hover:underline cursor-pointer"
              >
                Open Client Invoices &amp; Payment Verification &rarr;
              </button>
            </div>
          )}
        </div>

        {/* Governance Decision Card */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/90 p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h4 className="text-sm font-bold text-slate-900">Mobilisation Sign-Off Authority</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Requires explicit <span className="font-mono">projects.approve</span> permission and
              all financial preconditions satisfied.
            </p>
          </div>

          {isApproved ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-900 font-bold">
                <CheckCircle2 className="w-4 h-4 text-[#18b892]" />
                <span>Site Execution Approved</span>
              </div>
              <p className="text-emerald-800">
                Approved by <strong>{readiness.mobilisation_approved_by_name || 'Leadership'}</strong>{' '}
                on {formatDateTime(readiness.mobilisation_approved_at)}.
              </p>
              {readiness.mobilisation_notes && (
                <p className="text-emerald-900 bg-white/70 border border-emerald-200/80 rounded-lg p-2.5">
                  Notes: {readiness.mobilisation_notes}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              {readiness.outstanding_conditions.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1.5">
                  <p className="font-bold text-amber-900 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Outstanding Conditions ({readiness.outstanding_conditions.length})</span>
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-amber-800">
                    {readiness.outstanding_conditions.map((cond, idx) => (
                      <li key={idx}>{cond}</li>
                    ))}
                  </ul>
                </div>
              )}

              {!canApproveMobilisation ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-start gap-2 text-slate-700">
                  <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-slate-900">Approval Authority Restricted</p>
                    <p className="mt-0.5 text-slate-600">
                      Your active role does not hold <span className="font-mono">projects.approve</span>{' '}
                      in Role &amp; Permission Management. Only authorized Management / Executive
                      Director (or delegated approvers) may approve mobilisation.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={!readiness.eligible_for_approval}
                    onClick={() => setConfirmApproveModal(true)}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#18b892] hover:bg-[#149f7e] text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {readiness.eligible_for_approval
                        ? 'Approve Project Mobilisation'
                        : 'Clear Outstanding Conditions to Approve'}
                    </span>
                  </button>
                  {!readiness.eligible_for_approval && (
                    <p className="text-[11px] text-slate-500 flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>
                        Server rules prevent approving mobilisation until commercial acceptance and deposit verification clear.
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {readiness.accepted_quotation_at && (
            <p className="text-[11px] text-slate-400 border-t border-slate-100 pt-3">
              Accepted Agreement: {readiness.accepted_quotation_ref} ·{' '}
              {formatShortDate(readiness.accepted_quotation_at)}
            </p>
          )}
        </div>
      </div>

      {/* Confirm Mobilisation Approval Modal */}
      {confirmApproveModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleApproveMobilisation}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#18b892]" />
              <h3 className="text-base font-bold text-slate-900">
                Confirm Project Mobilisation Approval
              </h3>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {readiness.project_code} — {readiness.project_name}
              </p>
              <p className="text-slate-600">
                Verified Paid:{' '}
                <strong className="font-mono text-[#18b892]">
                  {formatCurrency(readiness.verified_paid_total || 0, readiness.currency)}
                </strong>{' '}
                / Required{' '}
                <strong className="font-mono">
                  {formatCurrency(readiness.mobilisation_required_amount || 0, readiness.currency)}
                </strong>
              </p>
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-slate-700 mb-1">
                Mobilisation Clearance Notes (optional)
              </label>
              <textarea
                rows={3}
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="Record site mobilisation clearance confirmation, start schedule, or commercial notes..."
                className="w-full p-2.5 rounded-lg border border-slate-200"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmApproveModal(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={approving}
                className="px-4 py-2 rounded-xl bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {approving ? 'Approving...' : 'Approve Mobilisation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
