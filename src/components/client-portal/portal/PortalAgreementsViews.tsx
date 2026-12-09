import React, { useMemo, useState } from 'react';
import {
  FileText,
  Download,
  Lock,
  Upload,
  CheckCircle2,
  CreditCard,
  AlertTriangle,
  Plus,
  X,
  Building2,
  GitBranch,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ClientPortalService,
  ClientQuotationContract,
  MediaEvidenceItem,
  REWORK_CLASSIFICATION_LABELS,
  formatCurrency,
  formatDateTime,
  formatShortDate,
} from '../../../services/clientPortalService';
import {
  ClientPaymentSubmission,
  ClientPortalWorkflowService,
  ProjectProgressClaim,
} from '../../../services/clientPortalWorkflowService';
import { sanitizeClientPortalError } from '../../../lib/portalSecurity';
import {
  EvidenceMediaGallery,
  EvidenceUploader,
  StatusText,
  VariationStepper,
} from '../ClientPortalShared';
import {
  PortalCommonContext,
  computeMobilisationView,
  computeProjectFinances,
  downloadPrintableHtmlDocument,
  escapeHtmlText,
  isCommercialDeliveryModel,
} from './portalTypes';

const SITE_POLICIES: [string, string][] = [
  [
    '1. Quotation Review vs Acceptance',
    'Opening, viewing, or downloading a quotation never accepts it. Formal commercial acceptance requires an authorized signatory explicitly confirming scope, exclusions, and payment terms.',
  ],
  [
    '2. Colour & Physical Sample Standard',
    'On-screen colour previews are indicative only. Approved colour specifications bind strictly to recorded physical sample boards or manufacturer shade codes inspected on site.',
  ],
  [
    '3. Pre-Work Surface & Subsequent-Trade Protection',
    'Substrates showing cracks, dampness, or poor screeding are recorded with technical holds prior to finishing. Areas released for other trades carry timestamped condition evidence separate from final project handover.',
  ],
  [
    '4. Official Payment Channels Only',
    'All payments must be paid strictly to verified Davejoe Interiors company accounts shown on official invoices. Site workers or unauthorized individuals are never permitted to collect cash or personal transfers.',
  ],
];

// ==============================================================================
// 1. QUOTATION & CONTRACT VIEW (COMMERCIAL PERMISSION GATED)
// ==============================================================================
export const PortalQuotationContractView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const {
    bundle,
    dashboardProfile,
    effectiveAuthority,
    activeAccess,
    userId,
    actorName,
    onRefresh,
    onSuccess,
    onError,
  } = ctx;
  const cap = dashboardProfile.capabilities;

  const [quoteComments, setQuoteComments] = useState<Record<string, string>>({});
  const [quoteConfirmed, setQuoteConfirmed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [policiesOpen, setPoliciesOpen] = useState(false);

  // B2B Upload state
  const [poNumber, setPoNumber] = useState('');
  const [poTitle, setPoTitle] = useState('');
  const [poAmount, setPoAmount] = useState('');
  const [poFiles, setPoFiles] = useState<MediaEvidenceItem[]>([]);
  const [uploadingB2B, setUploadingB2B] = useState(false);

  const isCorp = isCommercialDeliveryModel(bundle.project.project_delivery_model);

  const handleQuotationDecision = async (
    q: ClientQuotationContract,
    action: 'accepted' | 'declined' | 'clarification_requested' | 'revision_requested'
  ) => {
    setBusyId(q.id);
    try {
      await ClientPortalService.respondToQuotation({
        quotationId: q.id,
        action,
        userId,
        contactId: activeAccess?.client_contact_id,
        decidedByName: actorName,
        comments: quoteComments[q.id],
        confirmedAuthorityStatement: action === 'accepted' ? Boolean(quoteConfirmed[q.id]) : true,
      });
      await onRefresh();
      onSuccess(
        action === 'accepted'
          ? `Quotation ${q.reference_no} v${q.version_number} formally accepted.`
          : `Decision (${action.replace(/_/g, ' ')}) recorded on ${q.reference_no}.`
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record quotation decision.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadB2B = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle.project.client_id) {
      onError('Client account linkage is required before uploading B2B contract documents.');
      return;
    }
    if (!poFiles.length) {
      onError('Attach the signed Purchase Order or Contract PDF first.');
      return;
    }
    setUploadingB2B(true);
    try {
      const f = poFiles[0];
      await ClientPortalService.createQuotationContract({
        project_id: bundle.project.id,
        client_id: bundle.project.client_id,
        document_type: 'client_purchase_order',
        reference_no: poNumber.trim(),
        title: poTitle.trim(),
        scope_summary: `Client-issued B2B Contract / Purchase Order (${poNumber.trim()})`,
        subtotal: Number(poAmount || 0),
        tax_amount: 0,
        total_amount: Number(poAmount || 0),
        is_b2b_client_issued: true,
        document_storage_path: f.storage_path,
        document_file_name: f.file_name,
        status: 'issued',
        prepared_by: userId,
      });
      setPoNumber('');
      setPoTitle('');
      setPoAmount('');
      setPoFiles([]);
      await onRefresh();
      onSuccess('Client Purchase Order / B2B contract uploaded for Davejoe commercial record.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to upload client contract document.'));
    } finally {
      setUploadingB2B(false);
    }
  };

  const handleExportQuotation = (q: ClientQuotationContract) => {
    downloadPrintableHtmlDocument(
      `${q.reference_no}-v${q.version_number}.html`,
      `${q.title} (${q.reference_no} v${q.version_number})`,
      `${bundle.project.project_code} · ${bundle.project.name}`,
      `<div class="box"><strong>Status:</strong> ${escapeHtmlText(q.status.replace(/_/g, ' '))}${q.decided_by_name ? ` · Decided by ${escapeHtmlText(q.decided_by_name)} on ${escapeHtmlText(formatDateTime(q.decided_at))}` : ''}</div>
       <h2>Scope of Works</h2><p>${escapeHtmlText(q.scope_summary)}</p>
       ${q.exclusions ? `<h2>Exclusions</h2><p>${escapeHtmlText(q.exclusions)}</p>` : ''}
       ${q.payment_terms ? `<h2>Payment Terms</h2><p>${escapeHtmlText(q.payment_terms)}</p>` : ''}
       ${bundle.financialSummary.permitted ? `<h2>Commercial Totals</h2><table><tbody><tr><th>Subtotal</th><td>${escapeHtmlText(formatCurrency(q.subtotal, q.currency))}</td></tr><tr><th>Tax / VAT</th><td>${escapeHtmlText(formatCurrency(q.tax_amount, q.currency))}</td></tr><tr><th>Total</th><td><strong>${escapeHtmlText(formatCurrency(q.total_amount, q.currency))}</strong></td></tr></tbody></table>` : ''}`
    );
  };

  if (!cap.canViewCommercial) {
    return (
      <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center space-y-2">
        <Lock className="w-7 h-7 text-[#646b65] mx-auto" />
        <h2 className="text-base font-bold text-[#1d231e]">Commercial Documents Restricted</h2>
        <p className="text-xs text-[#646b65] max-w-md mx-auto">
          Your current project designation does not include permission to view quotations, commercial pricing, or contracts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Quotation, Scope &amp; Contract Governance
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Viewing or downloading a quotation never accepts it. Versioned agreements track every formal decision.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setPoliciesOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
        >
          Site &amp; Commercial Policies
          {policiesOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Collapsible Site Policies */}
      {policiesOpen && (
        <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#22372a]">Standard Terms &amp; Operating Policies</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {SITE_POLICIES.map(([title, body]) => (
              <div key={title} className="p-3.5 rounded-[11px] bg-[#f8f8f4] border border-[#e5e7dd]">
                <p className="font-bold text-[#1d231e]">{title}</p>
                <p className="text-[#4c564f] mt-1 leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
          {isCorp && (
            <p className="text-[11px] text-[#646b65] pt-1">
              <strong>Document Hierarchy (Commercial / Subcontract):</strong> Executed Main Contract / Client Purchase Order governs commercial priority over approved technical schedules, site instructions, and subsequent variation orders.
            </p>
          )}
        </section>
      )}

      {/* B2B Purchase Order / Signed Contract Upload (Authorized Signatory) */}
      {cap.canApproveQuotations && isCorp && (
        <form
          onSubmit={handleUploadB2B}
          className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-[#18b892]" />
            <h2 className="text-sm font-bold text-[#1d231e]">
              Upload Client Purchase Order / Executed Contract (B2B)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              required
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
              placeholder="PO / Contract Reference (e.g. PO-2026-108)"
              className="h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
            />
            <input
              type="text"
              required
              value={poTitle}
              onChange={(e) => setPoTitle(e.target.value)}
              placeholder="Document title"
              className="h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
            />
            <input
              type="number"
              min="0"
              value={poAmount}
              onChange={(e) => setPoAmount(e.target.value)}
              placeholder="Total value (NGN)"
              className="h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
            />
          </div>
          <EvidenceUploader
            projectId={bundle.project.id}
            category="b2b_contracts"
            uploadedByName={actorName}
            items={poFiles}
            onChange={setPoFiles}
            label="Attach Signed Contract / PO PDF"
          />
          <button
            type="submit"
            disabled={uploadingB2B || poFiles.length === 0}
            className="px-4 py-2 rounded-[9px] bg-[#22372a] hover:bg-[#1a2b21] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {uploadingB2B ? 'Recording Document...' : 'Record Client PO / Contract'}
          </button>
        </form>
      )}

      {/* Quotations List */}
      {bundle.quotations.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-sm text-[#646b65]">
          No quotations or contracts are visible under your current project access settings.
        </div>
      ) : (
        <div className="space-y-4">
          {bundle.quotations.map((q) => {
            const isActionable = ['issued', 'clarification_requested', 'revision_requested'].includes(
              q.status
            );
            const quoteCap = effectiveAuthority?.quotationLimit ?? null;
            const exceedsCap =
              bundle.financialSummary.permitted &&
              quoteCap !== null &&
              Number(q.total_amount || 0) > quoteCap;

            return (
              <div
                key={q.id}
                onMouseEnter={() => {
                  if (!q.viewed_at) ClientPortalService.markQuotationViewed(q.id, userId);
                }}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono text-[#646b65]">
                      {q.reference_no} · v{q.version_number} · {q.document_type.replace(/_/g, ' ')}
                      {q.valid_until ? ` · Valid until ${formatShortDate(q.valid_until)}` : ''}
                    </p>
                    <h2 className="text-lg font-bold text-[#1d231e] mt-0.5">{q.title}</h2>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-lg font-bold font-mono tabular-nums text-[#22372a]">
                        {bundle.financialSummary.permitted
                          ? formatCurrency(q.total_amount, q.currency)
                          : 'Restricted by Role'}
                      </p>
                      {bundle.financialSummary.permitted && (
                        <p className="text-[11px] font-mono text-[#646b65]">
                          Subtotal {formatCurrency(q.subtotal, q.currency)} · Tax{' '}
                          {formatCurrency(q.tax_amount, q.currency)}
                        </p>
                      )}
                    </div>
                    <StatusText
                      label={q.status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
                      tone={
                        q.status === 'accepted'
                          ? 'emerald'
                          : q.status === 'declined'
                            ? 'rose'
                            : q.status === 'superseded'
                              ? 'slate'
                              : 'amber'
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2 border-t border-[#f0f1ea]">
                  <div className="rounded-[11px] bg-[#f8f8f4] border border-[#e5e7dd] p-3.5">
                    <p className="font-bold text-[#22372a]">Included Scope</p>
                    <p className="text-[#4c564f] mt-1 whitespace-pre-line">{q.scope_summary}</p>
                  </div>
                  <div className="rounded-[11px] bg-[#f8f8f4] border border-[#e5e7dd] p-3.5 space-y-2">
                    <div>
                      <p className="font-bold text-[#22372a]">Exclusions</p>
                      <p className="text-[#4c564f] mt-0.5">
                        {q.exclusions || 'Standard contract exclusions apply.'}
                      </p>
                    </div>
                    <div>
                      <p className="font-bold text-[#22372a]">Payment Terms</p>
                      <p className="text-[#4c564f] mt-0.5">
                        {q.payment_terms || 'Per agreed project billing schedule.'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#646b65]">
                  <span>
                    {q.decided_by_name
                      ? `Decision by ${q.decided_by_name} on ${formatDateTime(q.decided_at)}${
                          q.decision_comments ? ` — "${q.decision_comments}"` : ''
                        }`
                      : q.viewed_at
                        ? `First reviewed ${formatDateTime(q.viewed_at)} (Viewing does not constitute acceptance)`
                        : 'Awaiting client review'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleExportQuotation(q)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] font-semibold text-[#1d231e] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Printable Record
                  </button>
                </div>

                {isActionable && (
                  <div className="pt-3 border-t border-[#f0f1ea] space-y-3">
                    {cap.canApproveQuotations ? (
                      <>
                        {exceedsCap && (
                          <div className="rounded-[10px] border border-[#e5d5ba] bg-[#f7efe1] px-3.5 py-2 text-xs text-[#805b2a]">
                            <strong>Approval Limit Exceeded:</strong> This value ({formatCurrency(q.total_amount, q.currency)}) exceeds your authorized quotation approval limit ({formatCurrency(quoteCap!, q.currency)}). A higher signatory must accept it.
                          </div>
                        )}
                        <input
                          type="text"
                          value={quoteComments[q.id] || ''}
                          onChange={(e) =>
                            setQuoteComments((p) => ({ ...p, [q.id]: e.target.value }))
                          }
                          placeholder="Commercial notes, clarification questions, or PO note..."
                          className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                        />
                        {!exceedsCap && (
                          <label className="flex items-start gap-2 text-xs text-[#4c564f] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(quoteConfirmed[q.id])}
                              onChange={(e) =>
                                setQuoteConfirmed((p) => ({ ...p, [q.id]: e.target.checked }))
                              }
                              className="mt-0.5 accent-[#18b892]"
                            />
                            <span>
                              I confirm I am formally authorized to accept{' '}
                              <strong>
                                {q.reference_no} v{q.version_number}
                              </strong>{' '}
                              under the stated scope, exclusions, and payment terms. Opening or downloading never constitutes acceptance.
                            </span>
                          </label>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId === q.id || !quoteConfirmed[q.id] || exceedsCap}
                            onClick={() => handleQuotationDecision(q, 'accepted')}
                            className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Formally Accept Quotation
                          </button>
                          <button
                            type="button"
                            disabled={busyId === q.id}
                            onClick={() => handleQuotationDecision(q, 'clarification_requested')}
                            className="px-3 py-2 rounded-[9px] border border-[#d6d9ce] bg-white text-xs font-semibold text-[#1d231e] cursor-pointer"
                          >
                            Request Clarification
                          </button>
                          <button
                            type="button"
                            disabled={busyId === q.id}
                            onClick={() => handleQuotationDecision(q, 'revision_requested')}
                            className="px-3 py-2 rounded-[9px] border border-[#e5d5ba] bg-[#f7efe1] text-[#805b2a] text-xs font-semibold cursor-pointer"
                          >
                            Request Revision
                          </button>
                          <button
                            type="button"
                            disabled={busyId === q.id}
                            onClick={() => handleQuotationDecision(q, 'declined')}
                            className="px-3 py-2 rounded-[9px] border border-[#e3c7c3] bg-[#fdf5f4] text-[#883e35] text-xs font-semibold cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#805b2a]">
                          Formal acceptance is reserved for the designated commercial signatory. You can request clarification below.
                        </span>
                        <button
                          type="button"
                          disabled={busyId === q.id}
                          onClick={() => handleQuotationDecision(q, 'clarification_requested')}
                          className="px-3 py-1.5 rounded-[8px] border border-[#d6d9ce] bg-white font-semibold cursor-pointer"
                        >
                          Request Clarification
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 2. CHANGES & VARIATIONS VIEW (10-STAGE GOVERNANCE + AUTHORITY CAPS)
// ==============================================================================
export const PortalVariationsView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const {
    bundle,
    dashboardProfile,
    effectiveAuthority,
    activeAccess,
    userId,
    actorName,
    onRefresh,
    onSuccess,
    onError,
  } = ctx;
  const cap = dashboardProfile.capabilities;

  const [tab, setTab] = useState<'all' | 'pending' | 'decided'>('all');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [reqArea, setReqArea] = useState(bundle.areaCompletions[0]?.area_location || 'General Scope');
  const [reqTitle, setReqTitle] = useState('');
  const [reqDetails, setReqDetails] = useState('');

  const filtered = useMemo(() => {
    if (tab === 'pending') {
      return bundle.variations.filter((v) =>
        ['awaiting_client_approval', 'disputed'].includes(v.workflow_stage)
      );
    }
    if (tab === 'decided') {
      return bundle.variations.filter((v) =>
        [
          'client_approved',
          'client_rejected',
          'work_instruction_issued',
          'in_execution',
          'technically_verified',
          'financially_reconciled',
        ].includes(v.workflow_stage)
      );
    }
    return bundle.variations;
  }, [bundle.variations, tab]);

  const handleDecision = async (
    variationId: string,
    decision: 'client_approved' | 'client_rejected' | 'disputed'
  ) => {
    setBusyId(variationId);
    try {
      await ClientPortalService.clientDecideVariation({
        variationId,
        decision,
        userId,
        deciderName: actorName,
        notes: notes[variationId],
      });
      await onRefresh();
      onSuccess(`Variation updated (${decision.replace(/_/g, ' ')}).`);
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to record variation decision.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestVariation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bundle.project.client_id) return;
    setBusyId('new-var');
    try {
      await ClientPortalService.createRequestOrComplaint({
        record_kind: 'request',
        project_id: bundle.project.id,
        client_id: bundle.project.client_id,
        category: 'additional_work',
        subject: `Variation Request (${reqArea}): ${reqTitle.trim()}`,
        description: reqDetails.trim(),
        priority: 'normal',
        submitted_by_user_id: userId,
        submitted_by_contact_id: activeAccess?.client_contact_id,
        submitted_by_name: actorName,
      });
      setRequestOpen(false);
      setReqTitle('');
      setReqDetails('');
      await onRefresh();
      onSuccess(
        'Change request logged for Technical & Commercial variation assessment. No additional work starts until priced & formally approved.'
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit change request.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Changes, Variations &amp; Sign-Off Authority
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Original vs revised scope, cost/time impact, leadership verification, and explicit client approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[8px] border border-[#d6d9ce] bg-white p-0.5">
            {(['all', 'pending', 'decided'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1 rounded-[6px] text-xs font-semibold capitalize cursor-pointer ${
                  tab === t ? 'bg-[#22372a] text-white' : 'text-[#4c564f]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {cap.canSubmitRequestsComplaints && (
            <button
              type="button"
              onClick={() => setRequestOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Request Scope Change
            </button>
          )}
        </div>
      </div>

      {/* Authority Summary Card */}
      <div className="rounded-[12px] border border-[#e5e7dd] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-[#4c564f]">
          <strong>Your Variation Authority:</strong>{' '}
          {cap.canApproveVariations
            ? cap.variationLimit !== null
              ? `Up to ${formatCurrency(cap.variationLimit)} per chargeable variation`
              : 'Unlimited authorized variation sign-off'
            : 'View & request only (approval reserved for designated signatory)'}
        </span>
        {cap.hasActiveDelegations && (
          <StatusText label="Includes Active Delegated Authority" tone="emerald" />
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center text-sm text-[#646b65]">
          No project variations in this view.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((v) => {
            const canDecide =
              v.workflow_stage === 'awaiting_client_approval' && cap.canApproveVariations;
            const varCap = effectiveAuthority?.variationLimit ?? null;
            const exceedsCap =
              v.is_chargeable && varCap !== null && Number(v.estimated_cost || 0) > varCap;

            return (
              <div
                key={v.id}
                className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-mono text-[#646b65]">
                      {v.variation_ref} · {REWORK_CLASSIFICATION_LABELS[v.rework_classification]} ·{' '}
                      {v.contract_variation_type.replace(/_/g, ' ')}
                    </p>
                    <h2 className="text-base font-bold text-[#1d231e] mt-0.5">{v.title}</h2>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-bold font-mono tabular-nums text-[#22372a]">
                      {!bundle.financialSummary.permitted
                        ? 'Financial Figure Restricted'
                        : v.is_chargeable
                          ? formatCurrency(v.estimated_cost, v.currency)
                          : 'Non-Chargeable (₦0)'}
                    </p>
                    <p className="text-[11px] font-mono text-[#646b65]">
                      Time impact: {v.time_impact_days > 0 ? `+${v.time_impact_days} days` : 'None'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2 border-t border-[#f0f1ea]">
                  <div className="rounded-[10px] bg-[#f8f8f4] border border-[#e5e7dd] p-3">
                    <p className="font-semibold text-[#4c564f]">Original Scope / Specification</p>
                    <p className="text-[#1d231e] mt-1">{v.original_spec_summary}</p>
                  </div>
                  <div className="rounded-[10px] bg-[#edf2e8]/60 border border-[#cddcc8] p-3">
                    <p className="font-semibold text-[#22372a]">Revised Scope / Specification</p>
                    <p className="text-[#1d231e] mt-1">{v.revised_spec_summary}</p>
                  </div>
                </div>

                <VariationStepper stage={v.workflow_stage} />

                {canDecide && (
                  <div className="pt-3 border-t border-[#f0f1ea] space-y-2">
                    {exceedsCap && (
                      <p className="text-xs text-[#805b2a] bg-[#f7efe1] border border-[#e5d5ba] rounded-[9px] px-3 py-2">
                        Exceeds your variation limit ({formatCurrency(varCap!, v.currency)}). A higher signatory is required.
                      </p>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={notes[v.id] || ''}
                        onChange={(e) => setNotes((p) => ({ ...p, [v.id]: e.target.value }))}
                        placeholder="Approval comments or dispute rationale..."
                        className="flex-1 h-9 px-3 rounded-[9px] border border-[#d6d9ce] text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyId === v.id || exceedsCap}
                        onClick={() => handleDecision(v.id, 'client_approved')}
                        className="px-4 h-9 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Approve Variation
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => handleDecision(v.id, 'disputed')}
                        className="px-3 h-9 rounded-[9px] border border-[#e5d5ba] bg-[#f7efe1] text-[#805b2a] text-xs font-semibold cursor-pointer"
                      >
                        Dispute
                      </button>
                      <button
                        type="button"
                        disabled={busyId === v.id}
                        onClick={() => handleDecision(v.id, 'client_rejected')}
                        className="px-3 h-9 rounded-[9px] border border-[#e3c7c3] bg-[#fdf5f4] text-[#883e35] text-xs font-semibold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {requestOpen && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleRequestVariation}
            className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#18b892]" />
                <h3 className="text-base font-bold text-[#1d231e]">Request Scope / Finish Change</h3>
              </div>
              <button
                type="button"
                onClick={() => setRequestOpen(false)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Area / Work Zone</label>
                <input
                  type="text"
                  required
                  value={reqArea}
                  onChange={(e) => setReqArea(e.target.value)}
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Change Title</label>
                <input
                  type="text"
                  required
                  value={reqTitle}
                  onChange={(e) => setReqTitle(e.target.value)}
                  placeholder="e.g. Extend satin finish to hallway"
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Scope Description</label>
                <textarea
                  rows={3}
                  required
                  value={reqDetails}
                  onChange={(e) => setReqDetails(e.target.value)}
                  placeholder="Describe the requested change clearly..."
                  className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestOpen(false)}
                className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'new-var'}
                className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
              >
                Submit Change Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ==============================================================================
// 3. FINANCE, INVOICES, PAYMENT EVIDENCE & QS VALUATIONS
// ==============================================================================
export const PortalFinanceView: React.FC<{ ctx: PortalCommonContext }> = ({ ctx }) => {
  const { bundle, extended, dashboardProfile, activeAccess, actorName, onRefresh, onSuccess, onError } = ctx;
  const cap = dashboardProfile.capabilities;
  const fin = useMemo(() => computeProjectFinances(bundle, extended), [bundle, extended]);
  const gov = useMemo(() => computeMobilisationView(bundle, extended), [bundle, extended]);
  const isCorp = isCommercialDeliveryModel(bundle.project.project_delivery_model);

  const [payInvoiceId, setPayInvoiceId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payFiles, setPayFiles] = useState<MediaEvidenceItem[]>([]);
  const [bankInfoOpen, setBankInfoOpen] = useState(false);
  const [certModal, setCertModal] = useState<ProjectProgressClaim | null>(null);
  const [certAmount, setCertAmount] = useState('');
  const [certRetention, setCertRetention] = useState('0');
  const [certDeductions, setCertDeductions] = useState('0');
  const [certNotes, setCertNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const visibleInvoices = useMemo(
    () => extended.invoices.filter((i) => !i.status || i.status === 'issued'),
    [extended.invoices]
  );

  const canCertifyClaims =
    cap.canApprovePayments || activeAccess?.party_role === 'quantity_surveyor';

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoiceId || !bundle.project.client_id) return;
    const inv = visibleInvoices.find((i) => i.id === payInvoiceId);
    if (!inv) return;

    setSubmitting(true);
    try {
      await ClientPortalWorkflowService.submitPaymentEvidence({
        invoiceId: inv.id,
        projectId: bundle.project.id,
        clientId: bundle.project.client_id,
        currency: inv.currency,
        amount: Number(payAmount),
        transferReference: payRef,
        paymentDate: payDate || undefined,
        evidenceMedia: payFiles,
      });
      setPayInvoiceId(null);
      setPayAmount('');
      setPayRef('');
      setPayFiles([]);
      await onRefresh();
      onSuccess(
        'Payment transfer evidence submitted with status "Pending verification". Davejoe Accounts verifies funds before issuing an official receipt.'
      );
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to submit payment evidence.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCertifyClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!certModal) return;
    setSubmitting(true);
    try {
      await ClientPortalWorkflowService.certifyProgressClaim({
        claimId: certModal.id,
        certifiedAmount: Number(certAmount),
        retentionAmount: Number(certRetention || 0),
        deductionsAmount: Number(certDeductions || 0),
        notes: certNotes,
      });
      setCertModal(null);
      await onRefresh();
      onSuccess('QS valuation certificate recorded separately from payment reconciliation.');
    } catch (err) {
      onError(sanitizeClientPortalError(err, 'Unable to certify progress claim.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportReceipt = (pay: ClientPaymentSubmission) => {
    downloadPrintableHtmlDocument(
      `${pay.receipt_no || pay.payment_ref}-receipt.html`,
      `Verified Payment Receipt · ${pay.receipt_no || pay.payment_ref}`,
      `${bundle.project.project_code} · ${bundle.project.name}`,
      `<div class="box"><strong>Accounts Reconciliation Verified</strong><br/>Receipt No: ${escapeHtmlText(pay.receipt_no || pay.payment_ref)}<br/>Verified by: ${escapeHtmlText(pay.reviewed_by_name || 'Davejoe Accounts')} on ${escapeHtmlText(formatDateTime(pay.reviewed_at))}</div>
       <table><tbody>
         <tr><th>Payment Reference</th><td>${escapeHtmlText(pay.payment_ref)}</td></tr>
         <tr><th>Transfer Reference</th><td>${escapeHtmlText(pay.transfer_reference)}</td></tr>
         <tr><th>Verified Amount</th><td><strong>${escapeHtmlText(formatCurrency(pay.amount, pay.currency))}</strong></td></tr>
         <tr><th>Submitted By</th><td>${escapeHtmlText(pay.submitted_by_name || actorName)}</td></tr>
       </tbody></table>`
    );
  };

  if (!bundle.financialSummary.permitted) {
    return (
      <div className="rounded-[16px] border border-[#e5e7dd] bg-white p-8 text-center space-y-2">
        <Lock className="w-7 h-7 text-[#646b65] mx-auto" />
        <h2 className="text-base font-bold text-[#1d231e]">Financial Ledger Restricted</h2>
        <p className="text-xs text-[#646b65] max-w-md mx-auto">
          Financial balances, invoices, and subcontract valuations are hidden for your project access profile.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#646b65]">{bundle.project.project_code}</p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-medium text-[#1d231e] mt-0.5">
            Finance, Payments &amp; Verified Receipts
          </h1>
          <p className="text-xs text-[#646b65] mt-1">
            Client transfer uploads always enter as Pending Verification until confirmed by Davejoe Accounts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setBankInfoOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] text-xs font-semibold text-[#1d231e] cursor-pointer"
        >
          <Building2 className="w-3.5 h-3.5 text-[#18b892]" />
          Approved Company Payment Route
        </button>
      </div>

      {/* 4 Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Contract + Approved Variations</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#1d231e] mt-1">
            {formatCurrency(fin.totalCommitted, fin.currency)}
          </p>
        </div>
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Verified Payments</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#22372a] mt-1">
            {formatCurrency(fin.verifiedPaidTotal, fin.currency)}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            Pending check: {formatCurrency(fin.pendingVerificationTotal, fin.currency)}
          </p>
        </div>
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Invoice Balance Due</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#805b2a] mt-1">
            {formatCurrency(fin.outstandingInvoices, fin.currency)}
          </p>
        </div>
        <div className="rounded-[14px] border border-[#e5e7dd] bg-white p-4">
          <p className="text-xs text-[#646b65]">Final Account Closeout</p>
          <p className="text-sm font-bold text-[#1d231e] mt-1 capitalize">
            {(gov.final_account_status || 'interim_account').replace(/_/g, ' ')}
          </p>
          <p className="text-[11px] text-[#646b65] mt-1">
            Separate from physical handover state
          </p>
        </div>
      </div>

      {extended.financialError && (
        <div className="rounded-[12px] border border-[#e3c7c3] bg-[#fdf5f4] p-4 flex items-start gap-2.5 text-xs text-[#883e35]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{extended.financialError}</span>
        </div>
      )}

      {/* Invoices List */}
      <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between border-b border-[#f0f1ea] pb-3">
          <h2 className="text-base font-bold text-[#1d231e]">Official Project Invoices</h2>
          <CreditCard className="w-4 h-4 text-[#18b892]" />
        </div>

        {visibleInvoices.length === 0 ? (
          <p className="text-xs text-[#646b65] py-5 text-center">
            No project invoices have been issued in the ledger yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {visibleInvoices.map((inv) => {
              const rem = fin.invoiceRemaining(inv.id, inv.amount);
              const isOverdue = Boolean(
                rem > 0 && inv.due_date && Date.now() > new Date(`${inv.due_date}T23:59:59`).getTime()
              );
              return (
                <div
                  key={inv.id}
                  className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 max-w-xl">
                    <p className="text-xs font-mono text-[#646b65]">
                      {inv.invoice_ref} · {inv.stage_label}
                      {inv.due_date ? ` · Due ${formatShortDate(inv.due_date)}` : ''}
                      {inv.issued_at ? ` · Issued ${formatShortDate(inv.issued_at)}` : ''}
                    </p>
                    <h3 className="text-sm font-bold text-[#1d231e]">{inv.title}</h3>
                    {inv.description && (
                      <p className="text-xs text-[#4c564f]">{inv.description}</p>
                    )}
                    {Array.isArray(inv.line_items) && inv.line_items.length > 0 && (
                      <p className="text-[11px] font-mono text-[#646b65]">
                        {inv.line_items
                          .map((li) => `${li.description} (${formatCurrency(li.amount, inv.currency)})`)
                          .join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right text-xs">
                      <p className="font-mono font-bold text-[#1d231e]">
                        {formatCurrency(inv.amount, inv.currency)}
                      </p>
                      <p className="text-[#646b65] font-mono">
                        Balance: {formatCurrency(rem, inv.currency)}
                      </p>
                    </div>
                    <StatusText
                      label={rem === 0 ? 'Paid & Verified' : isOverdue ? 'Overdue' : 'Balance Open'}
                      tone={rem === 0 ? 'emerald' : isOverdue ? 'rose' : 'amber'}
                    />
                    {rem > 0 && cap.canApprovePayments && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayInvoiceId(inv.id);
                          setPayAmount(String(rem));
                          setPayDate(new Date().toISOString().slice(0, 10));
                        }}
                        className="px-3 py-1.5 rounded-[8px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
                      >
                        Submit Payment Proof
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Payments & Receipts History */}
      <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
        <h2 className="text-base font-bold text-[#1d231e] border-b border-[#f0f1ea] pb-3">
          Submitted Payment Evidence &amp; Accounts Receipts
        </h2>
        {extended.payments.length === 0 ? (
          <p className="text-xs text-[#646b65] py-4 text-center">
            No payment transfer submissions recorded yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {extended.payments.map((pay) => (
              <div
                key={pay.id}
                className="rounded-[12px] border border-[#e5e7dd] p-4 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-[#646b65]">
                      {pay.payment_ref} · Ref: {pay.transfer_reference}
                      {pay.payment_date ? ` · Paid ${formatShortDate(pay.payment_date)}` : ''} · Submitted{' '}
                      {formatShortDate(pay.submitted_at)}
                    </p>
                    <p className="text-sm font-bold text-[#1d231e] font-mono mt-0.5">
                      {formatCurrency(pay.amount, pay.currency)}
                    </p>
                    {pay.review_notes && (
                      <p
                        className={`mt-1 px-2.5 py-1.5 rounded-[8px] border ${
                          pay.status === 'rejected'
                            ? 'bg-[#fdf5f4] border-[#e3c7c3] text-[#883e35]'
                            : pay.status === 'clarification_requested'
                              ? 'bg-[#f7efe1] border-[#e5d5ba] text-[#805b2a]'
                              : 'bg-[#f8f8f4] border-[#e5e7dd] text-[#4c564f]'
                        }`}
                      >
                        <strong>Accounts Note:</strong> {pay.review_notes}
                      </p>
                    )}
                    {pay.reviewed_by_name && (
                      <p className="text-[11px] text-[#646b65] mt-1">
                        Reviewed by {pay.reviewed_by_name} on {formatDateTime(pay.reviewed_at)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusText
                      label={
                        pay.status === 'verified'
                          ? `Verified · ${pay.receipt_no || 'Receipt Issued'}`
                          : pay.status === 'rejected'
                            ? 'Rejected'
                            : pay.status === 'clarification_requested'
                              ? 'Clarification Requested'
                              : 'Pending Accounts Verification'
                      }
                      tone={
                        pay.status === 'verified'
                          ? 'emerald'
                          : pay.status === 'rejected'
                            ? 'rose'
                            : 'amber'
                      }
                    />
                    {pay.status === 'verified' && (
                      <button
                        type="button"
                        onClick={() => handleExportReceipt(pay)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-[#d6d9ce] bg-white hover:bg-[#f2f3ed] font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Receipt
                      </button>
                    )}
                  </div>
                </div>
                {Array.isArray(pay.evidence_media) && pay.evidence_media.length > 0 && (
                  <EvidenceMediaGallery items={pay.evidence_media} />
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Progress Claims & QS Certifications (Corporate / Subcontract / Multi-Party) */}
      {(isCorp || extended.progressClaims.length > 0) && (
        <section className="rounded-[16px] border border-[#e5e7dd] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f1ea] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#1d231e]">
                Progress Claims &amp; QS Valuations
              </h2>
              <p className="text-xs text-[#646b65]">
                QS valuation certification is separate from Accounts payment verification.
              </p>
            </div>
            <FileText className="w-4 h-4 text-[#18b892]" />
          </div>

          {extended.progressClaims.length === 0 ? (
            <p className="text-xs text-[#646b65] py-4 text-center">
              No interim progress claims submitted on this project yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {extended.progressClaims.map((clm) => (
                <div
                  key={clm.id}
                  className="rounded-[12px] border border-[#e5e7dd] bg-[#fcfcf9] p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-mono text-[#646b65]">
                      {clm.claim_ref} · {clm.area_label}
                    </p>
                    <h3 className="text-sm font-bold text-[#1d231e] mt-0.5">{clm.title}</h3>
                    {clm.status === 'certified' && (
                      <p className="text-[#4c564f] mt-1 font-mono">
                        Certified: {formatCurrency(Number(clm.certified_amount || 0), clm.currency)} · Retention:{' '}
                        {formatCurrency(Number(clm.retention_amount || 0), clm.currency)} · Deductions:{' '}
                        {formatCurrency(Number(clm.deductions_amount || 0), clm.currency)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#1d231e]">
                      Claimed: {formatCurrency(clm.claimed_amount, clm.currency)}
                    </span>
                    <StatusText
                      label={clm.status.toUpperCase()}
                      tone={clm.status === 'certified' ? 'emerald' : clm.status === 'queried' ? 'rose' : 'amber'}
                    />
                    {clm.status === 'submitted' && canCertifyClaims && (
                      <button
                        type="button"
                        onClick={() => {
                          setCertModal(clm);
                          setCertAmount(String(clm.claimed_amount));
                          setCertRetention('0');
                          setCertDeductions('0');
                          setCertNotes('');
                        }}
                        className="px-3 py-1.5 rounded-[8px] bg-[#22372a] text-white font-semibold cursor-pointer"
                      >
                        Certify Valuation
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Submit Payment Evidence Modal */}
      {payInvoiceId && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitPayment}
            className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1d231e]">Submit Payment Evidence</h3>
              <button
                type="button"
                onClick={() => setPayInvoiceId(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-[10px] border border-[#e5d5ba] bg-[#f7efe1] p-3 text-xs text-[#805b2a] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Uploaded transfer receipts enter as <strong>Pending Verification</strong>. Official receipts issue after Accounts confirms bank settlement.
              </span>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Transfer Amount</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">
                    Bank Transfer / Teller Reference
                  </label>
                  <input
                    type="text"
                    required
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Session ID or transfer reference"
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce]"
                  />
                </div>
              </div>
              <EvidenceUploader
                projectId={bundle.project.id}
                category="payment_evidence"
                uploadedByName={actorName}
                items={payFiles}
                onChange={setPayFiles}
                label="Upload Transfer Receipt / PDF"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayInvoiceId(null)}
                className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || payFiles.length === 0}
                className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit for Accounts Review'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Approved Bank Route Modal */}
      {bankInfoOpen && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1d231e]">Approved Payment Protection</h3>
              <button
                type="button"
                onClick={() => setBankInfoOpen(false)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[#4c564f] space-y-2.5 leading-relaxed">
              <p>
                <strong>Corporate Account Name:</strong> Davejoe Interiors Ltd.
              </p>
              <p>
                Verify exact account numbers on the official invoice issued inside this portal or via{' '}
                <span className="font-mono">{bundle.project.official_contact_email || 'accounts@davejoeinteriors.com'}</span>.
              </p>
              <p className="rounded-[9px] bg-[#fdf5f4] border border-[#e3c7c3] p-3 text-[#883e35]">
                Never remit funds to personal staff accounts or unverified WhatsApp numbers. Report any irregular payment request immediately via Confidential Management Escalation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBankInfoOpen(false)}
              className="w-full py-2 rounded-[9px] bg-[#22372a] text-white text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* QS Certification Modal */}
      {certModal && (
        <div className="fixed inset-0 z-50 bg-[#17201a]/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCertifyClaim}
            className="bg-white rounded-[18px] border border-[#e5e7dd] max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1d231e]">
                Certify Valuation · {certModal.claim_ref}
              </h3>
              <button
                type="button"
                onClick={() => setCertModal(null)}
                className="p-1.5 rounded-lg text-[#646b65] hover:bg-[#f2f3ed] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">
                  Certified Gross Amount (Max {formatCurrency(certModal.claimed_amount, certModal.currency)})
                </label>
                <input
                  type="number"
                  min="0"
                  max={certModal.claimed_amount}
                  required
                  value={certAmount}
                  onChange={(e) => setCertAmount(e.target.value)}
                  className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">Retention</label>
                  <input
                    type="number"
                    min="0"
                    value={certRetention}
                    onChange={(e) => setCertRetention(e.target.value)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1d231e] mb-1">Deductions</label>
                  <input
                    type="number"
                    min="0"
                    value={certDeductions}
                    onChange={(e) => setCertDeductions(e.target.value)}
                    className="w-full h-9 px-3 rounded-[9px] border border-[#d6d9ce] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#1d231e] mb-1">Valuation Note</label>
                <textarea
                  rows={2}
                  required
                  value={certNotes}
                  onChange={(e) => setCertNotes(e.target.value)}
                  className="w-full p-2.5 rounded-[9px] border border-[#d6d9ce]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCertModal(null)}
                className="px-3.5 py-2 rounded-[9px] border border-[#d6d9ce] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-[9px] bg-[#18b892] hover:bg-[#149f7e] text-white text-xs font-semibold cursor-pointer"
              >
                Record Certificate
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
