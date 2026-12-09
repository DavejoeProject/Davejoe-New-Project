import {
  ProjectPortalBundle,
  ClientProjectAccess,
  PortalProjectSummary,
  ClientAccount,
  formatCurrency,
  formatShortDate,
} from '../../../services/clientPortalService';
import {
  ExtendedPortalWorkflowBundle,
  ProjectGovernanceState,
} from '../../../services/clientPortalWorkflowService';
import {
  ClientDashboardProfile,
  ClientPortalSectionId,
} from '../../../lib/clientDesignation';
import {
  EffectiveAuthorityEvaluation,
  CorporatePortfolioSummary,
} from '../../../services/corporateAuthorityService';

export type PortalNavSection = ClientPortalSectionId;

export interface PortalAttentionItem {
  id: string;
  section: PortalNavSection;
  title: string;
  detail: string;
  tone: 'amber' | 'rose' | 'emerald' | 'slate';
}

export interface PortalCommonContext {
  bundle: ProjectPortalBundle;
  extended: ExtendedPortalWorkflowBundle;
  projects: PortalProjectSummary[];
  accessList: ClientProjectAccess[];
  activeAccess: ClientProjectAccess | null;
  dashboardProfile: ClientDashboardProfile;
  effectiveAuthority: EffectiveAuthorityEvaluation | null;
  corporateSummary: CorporatePortfolioSummary | null;
  clientAccount: ClientAccount | null;
  actorName: string;
  actorEmail: string;
  userId: string;
  submittingAction: boolean;
  onNavigate: (section: PortalNavSection) => void;
  onSelectProject: (projectId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

export const DELIVERY_MODEL_LABELS: Record<string, string> = {
  direct_residential: 'Residential · Direct Homeowner',
  diaspora_remote: 'Diaspora / Remote · Homeowner',
  direct_corporate: 'Corporate · Direct Organisation',
  main_contractor_subcontract: 'Subcontract · Main Contractor',
  multi_party_commercial: 'Multi-Party Commercial Project',
};

export function isCommercialDeliveryModel(model?: string | null): boolean {
  return (
    model === 'direct_corporate' ||
    model === 'main_contractor_subcontract' ||
    model === 'multi_party_commercial'
  );
}

export function formatTimeInZone(isoString: string | null | undefined, timeZone: string): string {
  if (!isoString) return 'Pending';
  try {
    return (
      new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: timeZone || 'Africa/Lagos',
      }).format(new Date(isoString)) +
      (timeZone === 'Africa/Lagos' ? ' WAT' : ` (${timeZone})`)
    );
  } catch {
    return new Date(isoString).toLocaleString();
  }
}

export function getHeroAssetForProject(projectId: string, assets: Record<string, string>): string {
  const keys = ['riversideThumb', 'oakridgeThumb', 'sunsetThumb', 'lakesideThumb', 'metroThumb'];
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return assets[keys[hash % keys.length]] || assets.riversideThumb;
}

export function computeAreaStageLabel(area: {
  qc_outcome?: string;
  client_acknowledgement_status?: string;
  area_released?: boolean;
  formal_handover_occurred?: boolean;
  workflow_status?: string;
}): { label: string; tone: 'emerald' | 'amber' | 'rose' | 'slate' } {
  if (area.formal_handover_occurred || area.workflow_status === 'formally_handed_over') {
    return { label: 'Formally handed over', tone: 'emerald' };
  }
  if (area.area_released || area.workflow_status === 'released_for_subsequent_trades') {
    return { label: 'Released for trades', tone: 'emerald' };
  }
  if (area.client_acknowledgement_status === 'acknowledged') {
    return { label: 'Client acknowledged', tone: 'emerald' };
  }
  if (area.client_acknowledgement_status === 'rejected') {
    return { label: 'Condition flagged', tone: 'rose' };
  }
  if (area.qc_outcome === 'pass') {
    return { label: 'QC verified', tone: 'emerald' };
  }
  if (area.qc_outcome === 'fail') {
    return { label: 'QC snag open', tone: 'rose' };
  }
  if (area.qc_outcome === 'conditional_pass') {
    return { label: 'Conditional pass', tone: 'amber' };
  }
  return { label: 'Submitted for inspection', tone: 'amber' };
}

export function computeProjectFinances(
  bundle: ProjectPortalBundle,
  extended: ExtendedPortalWorkflowBundle
) {
  const contractTotal =
    bundle.financialSummary.acceptedContractsTotal > 0
      ? bundle.financialSummary.acceptedContractsTotal
      : Number(bundle.financialSummary.contractValueReference || 0);
  const approvedVariations = Number(bundle.financialSummary.approvedVariationsTotal || 0);
  const totalCommitted = contractTotal + approvedVariations;
  const currency = bundle.financialSummary.currency || 'NGN';

  const issuedInvoices = extended.invoices.filter((i) => !i.status || i.status === 'issued');
  const invoicedTotal = issuedInvoices.reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const verifiedPaidTotal = extended.payments
    .filter((p) => p.status === 'verified')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const pendingVerificationTotal = extended.payments
    .filter((p) => p.status === 'pending_verification' || p.status === 'clarification_requested')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const outstandingInvoices = Math.max(0, invoicedTotal - verifiedPaidTotal);
  const remainingBalance = Math.max(0, totalCommitted - verifiedPaidTotal);

  const invoiceRemaining = (invoiceId: string, invoiceAmount: number) => {
    const paid = extended.payments
      .filter((p) => p.invoice_id === invoiceId && p.status === 'verified')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    return Math.max(0, Number(invoiceAmount || 0) - paid);
  };

  return {
    currency,
    contractTotal,
    approvedVariations,
    totalCommitted,
    invoicedTotal,
    verifiedPaidTotal,
    pendingVerificationTotal,
    outstandingInvoices,
    remainingBalance,
    invoiceRemaining,
  };
}

export function computeMobilisationView(
  bundle: ProjectPortalBundle,
  extended: ExtendedPortalWorkflowBundle
): ProjectGovernanceState {
  if (extended.governance) {
    return extended.governance;
  }

  const hasAcceptedQuote = bundle.quotations.some((q) => q.status === 'accepted');
  const corp = isCommercialDeliveryModel(bundle.project.project_delivery_model);
  const rate = corp ? 0.5 : 0.6;
  const requiredAmount = bundle.financialSummary.permitted
    ? Math.round(
        (bundle.financialSummary.acceptedContractsTotal ||
          bundle.financialSummary.contractValueReference ||
          0) * rate
      )
    : null;

  const status: ProjectGovernanceState['mobilisation_status'] = extended.governanceError
    ? 'unknown'
    : hasAcceptedQuote
      ? 'awaiting_mobilisation'
      : 'awaiting_agreement';

  const outstandingConditions: string[] = [];
  if (extended.governanceError) {
    outstandingConditions.push(
      'Unable to verify server mobilisation governance record — status requires verification.'
    );
  } else {
    if (!hasAcceptedQuote) {
      outstandingConditions.push('Quotation or contract agreement awaits formal acceptance.');
    }
    outstandingConditions.push(
      'Mobilisation requires verified Accounts payment clearance and Management approval.'
    );
  }

  return {
    project_id: bundle.project.id,
    mobilisation_status: status,
    mobilisation_deposit_rate: rate,
    mobilisation_required_amount: requiredAmount,
    eligible_for_approval: false,
    outstanding_conditions: outstandingConditions,
    has_accepted_agreement: hasAcceptedQuote,
    governance_unverified: true,
    handover_pack_status: bundle.areaCompletions.some((a) => a.formal_handover_occurred)
      ? 'signed'
      : 'preparing',
    final_account_status: bundle.financialSummary.permitted ? 'interim_account' : null,
  };
}

export function escapeHtmlText(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

/**
 * Generates and downloads a formatted, printable HTML document cleanly via Blob
 * without using window.open/window.alert (compliant with strict iframe rules).
 */
export function downloadPrintableHtmlDocument(
  filename: string,
  title: string,
  subtitle: string,
  bodyHtml: string
): void {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtmlText(title)} · Davejoe Interiors</title>
<style>
  body { font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #1d231e; background: #fff; max-width: 820px; margin: 32px auto; padding: 0 24px; line-height: 1.6; font-size: 14px; }
  header { border-bottom: 2px solid #22372a; padding-bottom: 14px; margin-bottom: 22px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  .brand { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #18b892; font-weight: 700; margin: 0 0 4px; }
  h1 { font-family: Georgia, serif; font-size: 26px; font-weight: 500; margin: 0; color: #1f2421; }
  .sub { color: #646b65; font-size: 13px; margin: 4px 0 0; }
  h2 { font-size: 15px; margin: 22px 0 8px; color: #22372a; border-bottom: 1px solid #e5e7dd; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #e5e7dd; padding: 8px 10px; text-align: left; }
  th { background: #f8f8f4; color: #4c564f; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  .box { background: #f8f8f4; border: 1px solid #e5e7dd; border-radius: 10px; padding: 14px; margin: 12px 0; }
  footer { margin-top: 28px; border-top: 1px solid #e5e7dd; padding-top: 12px; font-size: 12px; color: #646b65; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
<header>
  <div>
    <p class="brand">Davejoe Interiors · Client Portal Record</p>
    <h1>${escapeHtmlText(title)}</h1>
    <p class="sub">${escapeHtmlText(subtitle)}</p>
  </div>
  <button class="no-print" onclick="window.print()" style="padding:8px 14px;border:1px solid #22372a;background:#22372a;color:#fff;border-radius:8px;cursor:pointer;font-weight:600;">Print / Save PDF</button>
</header>
${bodyHtml}
<footer>Generated ${escapeHtmlText(formatShortDate(new Date().toISOString()))} · Official Davejoe Interiors Portal Export</footer>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.html') ? filename : `${filename}.html`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildAttentionQueue(
  bundle: ProjectPortalBundle,
  extended: ExtendedPortalWorkflowBundle,
  profile: ClientDashboardProfile
): PortalAttentionItem[] {
  const items: PortalAttentionItem[] = [];
  const cap = profile.capabilities;
  const mobilisation = computeMobilisationView(bundle, extended);

  bundle.quotations
    .filter((q) => ['issued', 'clarification_requested', 'revision_requested'].includes(q.status))
    .forEach((q) => {
      if (!cap.canViewCommercial) return;
      items.push({
        id: `q-${q.id}`,
        section: 'quotations',
        title: `Quotation awaiting decision: ${q.reference_no} (v${q.version_number})`,
        detail: bundle.financialSummary.permitted
          ? `${q.title} · ${formatCurrency(q.total_amount, q.currency)}`
          : q.title,
        tone: 'amber',
      });
    });

  if (mobilisation.handover_pack_status === 'issued' && (cap.canAcknowledgeCompletions || cap.canApproveQuotations)) {
    items.push({
      id: 'handover-issued',
      section: 'completions',
      title: 'Completion Pack issued for contractual handover acceptance',
      detail: 'All verified area records are packaged and ready for your formal review.',
      tone: 'amber',
    });
  }

  bundle.specifications
    .filter((s) => s.status === 'submitted' || s.status === 'awaiting_approval')
    .forEach((s) => {
      items.push({
        id: `spec-${s.id}`,
        section: 'brief',
        title: `Finish selection awaiting approval: ${s.area_label}`,
        detail: `${s.material_product}${s.colour_name ? ` — ${s.colour_name}` : ''}`,
        tone: 'amber',
      });
    });

  bundle.preworkInspections
    .filter((i) => !i.clearance_to_proceed && i.client_decision === 'pending')
    .forEach((i) => {
      items.push({
        id: `pw-${i.id}`,
        section: 'brief',
        title: `Pre-work substrate notice: ${i.area_label}`,
        detail: i.substrate_condition,
        tone: 'rose',
      });
    });

  bundle.variations
    .filter((v) => v.workflow_stage === 'awaiting_client_approval')
    .forEach((v) => {
      items.push({
        id: `var-${v.id}`,
        section: 'variations',
        title: `Variation awaiting client sign-off: ${v.variation_ref}`,
        detail: bundle.financialSummary.permitted
          ? `${v.title} · ${formatCurrency(v.estimated_cost, v.currency)}`
          : v.title,
        tone: 'amber',
      });
    });

  bundle.areaCompletions
    .filter((a) => a.client_acknowledgement_status === 'pending')
    .forEach((a) => {
      items.push({
        id: `area-${a.id}`,
        section: 'completions',
        title: `Area condition ready for acknowledgement: ${a.area_location}`,
        detail: `${a.completion_ref} · QC ${a.qc_outcome.toUpperCase()}`,
        tone: 'emerald',
      });
    });

  if (cap.canViewFinancials) {
    const fin = computeProjectFinances(bundle, extended);
    extended.invoices
      .filter((inv) => !inv.status || inv.status === 'issued')
      .forEach((inv) => {
        const rem = fin.invoiceRemaining(inv.id, inv.amount);
        if (rem > 0) {
          items.push({
            id: `inv-${inv.id}`,
            section: 'finance',
            title: `Invoice balance: ${inv.invoice_ref} (${inv.title})`,
            detail: `Outstanding ${formatCurrency(rem, inv.currency)}`,
            tone: 'amber',
          });
        }
      });
    extended.payments
      .filter((p) => p.status === 'clarification_requested' || p.status === 'rejected')
      .forEach((p) => {
        items.push({
          id: `pay-${p.id}`,
          section: 'finance',
          title:
            p.status === 'clarification_requested'
              ? `Payment clarification requested: ${p.payment_ref}`
              : `Payment submission rejected: ${p.payment_ref}`,
          detail: p.review_notes || 'Review Accounts feedback in Finance & Payments.',
          tone: p.status === 'rejected' ? 'rose' : 'amber',
        });
      });
    extended.progressClaims
      .filter((c) => c.status === 'submitted')
      .forEach((c) => {
        items.push({
          id: `clm-${c.id}`,
          section: 'finance',
          title: `Progress claim awaiting certification: ${c.claim_ref}`,
          detail: `${c.title} · Claimed ${formatCurrency(c.claimed_amount, c.currency)}`,
          tone: 'amber',
        });
      });
  }

  extended.rfis
    .filter((r) => r.status === 'open')
    .forEach((r) => {
      items.push({
        id: `rfi-${r.id}`,
        section: 'coordination',
        title: `Open RFI awaiting clarification: ${r.rfi_ref}`,
        detail: `${r.area_label} · ${r.title}`,
        tone: 'amber',
      });
    });

  return items;
}
