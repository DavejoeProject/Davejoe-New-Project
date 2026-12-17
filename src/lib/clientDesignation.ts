import type {
  PartyRole,
  ClientProjectAccess,
} from '../services/clientPortalService';
import { PARTY_ROLE_LABELS } from '../services/clientPortalService';
import type { EffectiveAuthorityEvaluation } from '../services/corporateAuthorityService';
export { canContactViewProjectFinancials } from './portalSecurity';

export type ClientDashboardProfileKey =
  | 'principal_signatory'
  | 'commercial_finance'
  | 'project_representative'
  | 'project_observer';

export type ClientPortalSectionId =
  | 'commercial'
  | 'overview'
  | 'journey'
  | 'shared_items'
  | 'portfolio'
  | 'work_packages'
  | 'brief'
  | 'schedule'
  | 'verified_evidence'
  | 'media'
  | 'quotations'
  | 'specifications'
  | 'prework'
  | 'progress'
  | 'completions'
  | 'variations'
  | 'finance'
  | 'requests'
  | 'report_concern'
  | 'my_submissions'
  | 'messages'
  | 'coordination'
  | 'care'
  | 'files'
  | 'team';

export interface ClientEffectiveCapabilities {
  canViewCommercial: boolean;
  canViewFinancials: boolean;
  hideSubcontractPricing: boolean;
  canApproveQuotations: boolean;
  canApproveSpecifications: boolean;
  canApproveVariations: boolean;
  canAcknowledgeCompletions: boolean;
  canApprovePayments: boolean;
  canDecidePrework: boolean;
  canSubmitRequestsComplaints: boolean;
  canRespondDamage: boolean;
  isAuthorizedSignatory: boolean;
  canDelegateAuthority: boolean;
  hasCorporatePortfolioAccess: boolean;
  isReadOnly: boolean;
  hasActiveDelegations: boolean;
  quotationLimit: number | null;
  variationLimit: number | null;
  paymentLimit: number | null;
}

export interface ClientDashboardProfile {
  key: ClientDashboardProfileKey;
  title: string;
  subtitle: string;
  designationLabel: string;
  partyRoleLabel: string;
  authorityLevel: number;
  capabilities: ClientEffectiveCapabilities;
  visibleSections: ClientPortalSectionId[];
  primaryFocusLabel: string;
}

/**
 * Resolves a client contact's designation-based dashboard profile strictly
 * from existing database records (`client_contacts`, `client_project_access`,
 * and active non-expired `client_authority_delegations`).
 *
 * Does NOT invent synthetic roles or bypass database authority flags.
 */
export function resolveClientDashboardProfile(
  access: ClientProjectAccess | null | undefined,
  effectiveAuthority?: EffectiveAuthorityEvaluation | null,
  portfolioProjectCount: number = 0
): ClientDashboardProfile {
  const contact = access?.contact;
  const partyRole: PartyRole =
    (access?.party_role || contact?.party_role || 'local_representative') as PartyRole;
  const partyRoleLabel = PARTY_ROLE_LABELS[partyRole] || 'Project Representative';
  const rawDesignation = contact?.designation?.trim();
  const designationLabel = rawDesignation
    ? `${rawDesignation} · ${partyRoleLabel}`
    : partyRoleLabel;

  const authorityLevel = Number(
    access?.authority_level ?? contact?.authority_level ?? 1
  );

  const canViewCommercial = Boolean(access?.can_view_commercial);
  const canViewFinancials = Boolean(access?.can_view_financials);
  const hideSubcontractPricing = access?.hide_subcontract_pricing !== false;

  // Honor active, non-expired delegations when effectiveAuthority is present
  const canApproveQuotations = Boolean(
    effectiveAuthority
      ? effectiveAuthority.canApproveQuotations
      : access?.can_approve_quotations
  );
  const canApproveSpecifications = Boolean(
    effectiveAuthority
      ? effectiveAuthority.canApproveSpecifications
      : access?.can_approve_specifications
  );
  const canApproveVariations = Boolean(
    effectiveAuthority
      ? effectiveAuthority.canApproveVariations
      : access?.can_approve_variations
  );
  const canAcknowledgeCompletions = Boolean(
    effectiveAuthority
      ? effectiveAuthority.canAcknowledgeCompletions
      : access?.can_acknowledge_completions
  );
  const canApprovePayments = Boolean(
    effectiveAuthority
      ? effectiveAuthority.canApprovePayments
      : access?.can_approve_payments
  );

  // Matches prework_inspections_client_decide RLS & trg_guard_client_prework_update
  const canDecidePrework = canAcknowledgeCompletions || canApproveSpecifications;
  const canSubmitRequestsComplaints = Boolean(
    access?.can_submit_requests_complaints
  );
  const hasAnyApproval =
    canApproveQuotations ||
    canApproveSpecifications ||
    canApproveVariations ||
    canAcknowledgeCompletions ||
    canApprovePayments;

  const isReadOnly = !hasAnyApproval && !canSubmitRequestsComplaints;
  const canRespondDamage = !isReadOnly && (canDecidePrework || canSubmitRequestsComplaints);

  const isAuthorizedSignatory = Boolean(
    access?.is_authorized_signatory || contact?.is_authorized_signatory
  );
  const canDelegateAuthority = Boolean(contact?.can_delegate_authority);
  const hasCorporatePortfolioAccess = Boolean(contact?.corporate_portfolio_access);
  const hasActiveDelegations = Boolean(
    effectiveAuthority && effectiveAuthority.activeDelegationsReceived.length > 0
  );

  const capabilities: ClientEffectiveCapabilities = {
    canViewCommercial,
    canViewFinancials,
    hideSubcontractPricing,
    canApproveQuotations,
    canApproveSpecifications,
    canApproveVariations,
    canAcknowledgeCompletions,
    canApprovePayments,
    canDecidePrework,
    canSubmitRequestsComplaints,
    canRespondDamage,
    isAuthorizedSignatory,
    canDelegateAuthority,
    hasCorporatePortfolioAccess,
    isReadOnly,
    hasActiveDelegations,
    quotationLimit: effectiveAuthority
      ? effectiveAuthority.quotationLimit
      : access?.quotation_approval_limit ?? contact?.quotation_approval_limit ?? null,
    variationLimit: effectiveAuthority
      ? effectiveAuthority.variationLimit
      : access?.variation_approval_limit ?? contact?.variation_approval_limit ?? null,
    paymentLimit: effectiveAuthority
      ? effectiveAuthority.paymentLimit
      : access?.payment_approval_limit ?? contact?.payment_approval_limit ?? null,
  };

  let key: ClientDashboardProfileKey;
  let title: string;
  let subtitle: string;
  let primaryFocusLabel: string;

  if (isReadOnly) {
    key = 'project_observer';
    title = 'Project Observer Workspace';
    subtitle =
      'Read-only project visibility covering verified milestones, work packages, and released weekly summaries.';
    primaryFocusLabel = 'Read-Only Monitoring';
  } else if (
    isAuthorizedSignatory ||
    authorityLevel >= 4 ||
    ((partyRole === 'owner' || partyRole === 'diaspora_owner') &&
      (canApproveQuotations || canApproveVariations || canApprovePayments))
  ) {
    key = 'principal_signatory';
    title = 'Principal & Authorized Signatory Workspace';
    subtitle =
      'Executive oversight for contract approvals, variation sign-offs, verified progress, and project governance.';
    primaryFocusLabel = 'Executive Decisions & Sign-Off';
  } else if (
    partyRole === 'quantity_surveyor' ||
    ((canViewFinancials || canApprovePayments || canApproveQuotations) &&
      !canApproveSpecifications &&
      !canAcknowledgeCompletions)
  ) {
    key = 'commercial_finance';
    title = 'Commercial & Finance Workspace';
    subtitle =
      'Focused on commercial schedules, quotations, chargeable variations, and financial exposure within your authority.';
    primaryFocusLabel = 'Commercial & Cost Governance';
  } else {
    key = 'project_representative';
    title = 'Project & Technical Representative Workspace';
    subtitle =
      'Operational tracking for specifications, pre-work surface inspections, verified site progress, and area completions.';
    primaryFocusLabel = 'Technical & Site Coordination';
  }

  const visibleSections: ClientPortalSectionId[] = ['overview', 'journey', 'shared_items'];
  if (portfolioProjectCount > 1 || hasCorporatePortfolioAccess) {
    visibleSections.push('portfolio');
  }
  if (canViewCommercial || canViewFinancials) {
    visibleSections.push('commercial');
  }
  visibleSections.push('work_packages', 'brief', 'specifications', 'prework', 'schedule', 'verified_evidence', 'progress', 'media');
  if (canViewCommercial) {
    visibleSections.push('quotations');
  }
  if (canViewCommercial || canApproveVariations || canViewFinancials || !isReadOnly) {
    visibleSections.push('variations');
  }
  if (canViewFinancials && (!hideSubcontractPricing || canApprovePayments || partyRole === 'quantity_surveyor')) {
    visibleSections.push('finance');
  }
  visibleSections.push('requests', 'report_concern', 'my_submissions', 'messages', 'coordination', 'completions', 'care', 'files', 'team');

  return {
    key,
    title,
    subtitle,
    designationLabel,
    partyRoleLabel,
    authorityLevel,
    capabilities,
    visibleSections,
    primaryFocusLabel,
  };
}
