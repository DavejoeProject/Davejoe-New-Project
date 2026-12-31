import fs from 'node:fs';
import path from 'node:path';
import {
  resolveClientDashboardProfile,
  canContactViewProjectFinancials,
} from '../src/lib/clientDesignation';
import {
  ALLOWED_CLIENT_PREWORK_DECISIONS,
  isAllowedClientPreworkDecision,
  sanitizeClientPortalError,
} from '../src/lib/portalSecurity';
import {
  CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE,
  normalizeClientEmail,
} from '../src/services/clientPortalAccessService';
import type { ClientProjectAccess } from '../src/services/clientPortalService';
import type { EffectiveAuthorityEvaluation } from '../src/services/corporateAuthorityService';

interface TestResult {
  suite: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function assert(suite: string, name: string, condition: boolean, detail: string) {
  results.push({ suite, name, passed: Boolean(condition), detail });
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeAccess(overrides: Partial<ClientProjectAccess> = {}): ClientProjectAccess {
  return {
    id: 'cpa-1',
    client_id: 'client-1',
    client_contact_id: 'contact-1',
    project_id: 'proj-1',
    user_id: 'user-1',
    party_role: 'local_representative',
    authority_level: 2,
    is_authorized_signatory: false,
    can_view_commercial: false,
    can_approve_quotations: false,
    can_approve_specifications: false,
    can_approve_variations: false,
    can_acknowledge_completions: false,
    can_approve_payments: false,
    can_view_financials: false,
    hide_subcontract_pricing: true,
    can_submit_requests_complaints: true,
    is_active: true,
    granted_at: '2026-11-26T00:00:00Z',
    revoked_at: null,
    contact: {
      id: 'contact-1',
      client_id: 'client-1',
      user_id: 'user-1',
      full_name: 'Adaeze Okonkwo',
      email: 'adaeze@clientcorp.ng',
      designation: 'Project Representative',
      party_role: 'local_representative',
      is_primary_contact: false,
      is_authorized_signatory: false,
      authority_level: 2,
      can_delegate_authority: false,
      corporate_portfolio_access: false,
      is_active: true,
      created_at: '2026-11-25T00:00:00Z',
    },
    client: {
      id: 'client-1',
      name: 'Client Corp Ltd',
      company_name: 'Client Corp Ltd',
      account_type: 'corporate',
      portal_enabled: true,
    },
    ...overrides,
  };
}

// ============================================================================
// SUITE 1: Dedicated /client-portal Entry & Login Page Button (Part 1)
// ============================================================================
const loginPageSrc = readRepoFile('src/components/LoginPage.tsx');
const accessPanelSrc = readRepoFile('src/components/client-portal/ClientPortalAccessPanel.tsx');
const entryPageSrc = readRepoFile('src/components/client-portal/ClientPortalEntryPage.tsx');
const accessServiceSrc = readRepoFile('src/services/clientPortalAccessService.ts');
const projectServiceSrc = readRepoFile('src/services/projectService.ts');
const accountsPanelSrc = readRepoFile('src/components/client-portal/ClientPortalAccountsPanel.tsx');
const partnersModuleSrc = readRepoFile('src/components/client-portal/ClientPartnersManagementModule.tsx');
const appSrc = readRepoFile('src/App.tsx');

assert(
  '1. Dedicated Client Portal Access',
  'Top-right CLIENT PORTAL button on /login keeping staff LoginForm intact',
  loginPageSrc.includes('CLIENT PORTAL') &&
    loginPageSrc.includes('<LoginForm />') &&
    loginPageSrc.includes('#18b892'),
  'LoginPage includes bold #18b892 CLIENT PORTAL button and preserves existing staff LoginForm'
);

assert(
  '1. Dedicated Client Portal Access',
  'Access interface has exact required heading, subtitle, Registered Email Address, and Access Project button',
  accessPanelSrc.includes('Access Your Project') &&
    accessPanelSrc.includes(
      'Enter the email address registered with Davejoe Interiors to access your project portal.'
    ) &&
    accessPanelSrc.includes('Registered Email Address') &&
    accessPanelSrc.includes('Access Project'),
  'ClientPortalAccessPanel renders exact required heading, subtitle, email field, and Access Project button'
);

const emailOnlyEdgeFnPath = path.resolve(
  process.cwd(),
  'supabase/functions/client-portal-email-login/index.ts'
);

assert(
  '1. Dedicated Client Portal Access',
  'Email-only impersonation removed; two-step password-backed Supabase Auth + inline /client-portal recovery active (no OTP)',
  !fs.existsSync(emailOnlyEdgeFnPath) &&
    normalizeClientEmail('  Client.Name@Example.COM  ') === 'client.name@example.com' &&
    !accessPanelSrc.toLowerCase().includes('otp') &&
    !accessServiceSrc.includes('signInWithOtp') &&
    !accessServiceSrc.includes('client-portal-email-login') &&
    accessServiceSrc.includes('checkClientEmailEligibility') &&
    accessServiceSrc.includes('supabase.auth.signInWithPassword') &&
    accessServiceSrc.includes('resetPasswordForEmail') &&
    accessServiceSrc.includes('/client-portal?mode=recovery') &&
    entryPageSrc.includes('PASSWORD_RECOVERY'),
  'Email-only impersonation Edge Function deleted; clients authenticate via two-step email check + password or inline recovery on /client-portal'
);

// ============================================================================
// SUITE 2: Eligibility Classification, Service Error Separation & Admin Flows
// ============================================================================
const sectionCSql = readRepoFile(
  'supabase/migrations/20261203000001_v3_r1a_section_c_client_portal_access.sql'
);

assert(
  '2. Unknown & Inactive Client Rejection',
  'Generic unavailable & service unavailable messages stay clean and distinguish DB unavailability from invalid email',
  CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE.toLowerCase().includes('not available') &&
    !CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE.toLowerCase().includes('sql') &&
    !CLIENT_PORTAL_GENERIC_ACCESS_UNAVAILABLE_MESSAGE.toLowerCase().includes('pgrst') &&
    accessServiceSrc.includes("status: 'rpc_unavailable'") &&
    accessServiceSrc.includes("reason: 'service_unavailable'") &&
    entryPageSrc.includes("resolvedSession.reason === 'service_unavailable'"),
  'Service/RPC unavailability is distinguished from bad client credentials without exposing technical internals'
);

assert(
  '2. Unknown & Inactive Client Rejection',
  'SQL eligibility RPC returns PII-free status codes, enforces active/non-staff rules, and grants anon/authenticated execute',
  sectionCSql.includes("pr.status = 'active'") &&
    sectionCSql.includes('cc.is_active = true') &&
    sectionCSql.includes('COALESCE(c.portal_enabled, true) = true') &&
    sectionCSql.includes('cpa.is_active = true') &&
    sectionCSql.includes('cpa.revoked_at IS NULL') &&
    sectionCSql.includes('NOT public.auth_is_internal_staff(u.id)') &&
    sectionCSql.includes("'pending_invitation'") &&
    sectionCSql.includes("'portal_setup_required'") &&
    sectionCSql.includes("'no_project_access'") &&
    sectionCSql.includes("'internal_staff'") &&
    sectionCSql.includes('GRANT EXECUTE ON FUNCTION public.check_client_portal_access_eligibility(text) TO anon, authenticated;'),
  'SQL eligibility function enforces active profile/contact/portal/project rules, strict staff exclusion, and PII-free status classification'
);

assert(
  '2. Unknown & Inactive Client Rejection',
  'Admin registration normalizes client email, guides portal activation, and copies /client-portal instead of /login',
  projectServiceSrc.includes('payload.email?.trim().toLowerCase() || null') &&
    accountsPanelSrc.includes('Issue Portal Invite for') &&
    partnersModuleSrc.includes('/client-portal') &&
    !partnersModuleSrc.includes('`${window.location.origin}/login`'),
  'Client email normalization, portal-invite prompt after account creation, and /client-portal credential sharing verified'
);

// ============================================================================
// SUITE 3: Designation-to-Dashboard Mapping & Read-Only Enforcement (Part 2)
// ============================================================================
const principalProfile = resolveClientDashboardProfile(
  makeAccess({
    party_role: 'owner',
    authority_level: 5,
    is_authorized_signatory: true,
    can_view_commercial: true,
    can_approve_quotations: true,
    can_approve_specifications: true,
    can_approve_variations: true,
    can_acknowledge_completions: true,
    can_approve_payments: true,
    can_view_financials: true,
    contact: {
      ...makeAccess().contact!,
      designation: 'Managing Director',
      party_role: 'owner',
      authority_level: 5,
      is_authorized_signatory: true,
      corporate_portfolio_access: true,
    },
  }),
  null,
  2
);

const financeProfile = resolveClientDashboardProfile(
  makeAccess({
    party_role: 'quantity_surveyor',
    authority_level: 3,
    can_view_commercial: true,
    can_approve_quotations: true,
    can_view_financials: true,
    can_approve_specifications: false,
    can_acknowledge_completions: false,
    contact: {
      ...makeAccess().contact!,
      designation: 'Senior Quantity Surveyor',
      party_role: 'quantity_surveyor',
      authority_level: 3,
    },
  }),
  null,
  1
);

const siteRepProfile = resolveClientDashboardProfile(
  makeAccess({
    party_role: 'project_manager',
    authority_level: 2,
    can_view_commercial: false,
    can_view_financials: false,
    can_approve_specifications: true,
    can_acknowledge_completions: true,
    can_approve_quotations: false,
    can_approve_variations: false,
    contact: {
      ...makeAccess().contact!,
      designation: 'Site Project Representative',
      party_role: 'project_manager',
      authority_level: 2,
    },
  }),
  null,
  1
);

const observerProfile = resolveClientDashboardProfile(
  makeAccess({
    party_role: 'local_representative',
    authority_level: 1,
    can_view_commercial: false,
    can_view_financials: false,
    can_approve_quotations: false,
    can_approve_specifications: false,
    can_approve_variations: false,
    can_acknowledge_completions: false,
    can_approve_payments: false,
    can_submit_requests_complaints: false,
    contact: {
      ...makeAccess().contact!,
      designation: 'Observer',
      party_role: 'local_representative',
      authority_level: 1,
    },
  }),
  null,
  1
);

assert(
  '3. Designation-to-Dashboard Mapping',
  'Distinct dashboard profiles resolved from existing client_contacts + client_project_access flags',
  principalProfile.key === 'principal_signatory' &&
    financeProfile.key === 'commercial_finance' &&
    siteRepProfile.key === 'project_representative' &&
    observerProfile.key === 'project_observer',
  `Resolved profiles: ${principalProfile.key}, ${financeProfile.key}, ${siteRepProfile.key}, ${observerProfile.key}`
);

assert(
  '3. Designation-to-Dashboard Mapping',
  'Commercial tab hidden for contacts without can_view_commercial; portfolio shown only for multi-project/portfolio contacts',
  principalProfile.visibleSections.includes('quotations') &&
    principalProfile.visibleSections.includes('portfolio') &&
    !siteRepProfile.visibleSections.includes('quotations') &&
    !siteRepProfile.visibleSections.includes('portfolio'),
  'Quotations and Portfolio navigation tabs adapt strictly to existing authority flags'
);

assert(
  '3. Designation-to-Dashboard Mapping',
  'Read-only observer has zero write/approval/submission capabilities',
  observerProfile.capabilities.isReadOnly === true &&
    observerProfile.capabilities.canApproveQuotations === false &&
    observerProfile.capabilities.canApproveSpecifications === false &&
    observerProfile.capabilities.canDecidePrework === false &&
    observerProfile.capabilities.canAcknowledgeCompletions === false &&
    observerProfile.capabilities.canApproveVariations === false &&
    observerProfile.capabilities.canSubmitRequestsComplaints === false &&
    observerProfile.capabilities.canRespondDamage === false,
  'Read-only observer is locked out of all approval, pre-work, damage response, and ticket submission controls'
);

// ============================================================================
// SUITE 4: Active Delegation vs Expired/Revoked Delegation (Parts 2 & 3)
// ============================================================================
const delegatedAuthEval: EffectiveAuthorityEvaluation = {
  authorityLevel: 2,
  isAuthorizedSignatory: false,
  corporatePortfolioAccess: false,
  canDelegateAuthority: false,
  currency: 'NGN',
  canApproveQuotations: false,
  quotationLimit: null,
  canApproveSpecifications: true,
  canApproveVariations: true,
  variationLimit: 500_000,
  canAcknowledgeCompletions: true,
  canApprovePayments: false,
  paymentLimit: null,
  activeDelegationsReceived: [
    {
      id: 'del-1',
      client_id: 'client-1',
      project_id: 'proj-1',
      delegator_contact_id: 'contact-boss',
      delegate_contact_id: 'contact-1',
      delegated_authorities: {
        can_approve_specifications: true,
        can_approve_variations: true,
        can_acknowledge_completions: true,
      },
      max_approval_limit: 500_000,
      currency: 'NGN',
      reason: 'Scheduled executive coverage',
      starts_at: '2026-12-01T00:00:00Z',
      ends_at: '2026-12-31T23:59:59Z',
      status: 'active',
      created_at: '2026-12-01T00:00:00Z',
    },
  ],
};

const delegatedProfile = resolveClientDashboardProfile(
  makeAccess({
    can_approve_specifications: false,
    can_approve_variations: false,
    can_acknowledge_completions: false,
    can_submit_requests_complaints: true,
  }),
  delegatedAuthEval,
  1
);

const phase2AuthSql = readRepoFile(
  'supabase/migrations/20261125000003_phase2_m1_corporate_authority_portfolios.sql'
);

assert(
  '4. Delegations & Revoked Access',
  'Active time-bounded delegation elevates effective spec, prework, completion, and variation authority within cap',
  delegatedProfile.capabilities.hasActiveDelegations === true &&
    delegatedProfile.capabilities.canApproveSpecifications === true &&
    delegatedProfile.capabilities.canDecidePrework === true &&
    delegatedProfile.capabilities.canAcknowledgeCompletions === true &&
    delegatedProfile.capabilities.canApproveVariations === true &&
    delegatedProfile.capabilities.variationLimit === 500_000,
  'Delegated authorities and ₦500,000 variation cap are honored accurately'
);

assert(
  '4. Delegations & Revoked Access',
  'Database RLS helper enforces active, non-revoked, time-bounded delegations (rejecting expired/revoked)',
  phase2AuthSql.includes("d.status = 'active'") &&
    phase2AuthSql.includes('d.revoked_at IS NULL') &&
    phase2AuthSql.includes('now() BETWEEN d.starts_at AND d.ends_at') &&
    phase2AuthSql.includes('delegate_cc.is_active = true') &&
    phase2AuthSql.includes('delegator_cc.is_active = true'),
  'auth_client_has_project_access & auth_client_can_approve_amount reject expired, revoked, or inactive delegations'
);

// ============================================================================
// SUITE 5: Pre-Work Decision Workflow Integrity (Part 4)
// ============================================================================
const portalServiceSrc = readRepoFile('src/services/clientPortalService.ts');
const dashboardSrc = readRepoFile('src/components/client-portal/ClientPortalDashboard.tsx');
const restoreSql = readRepoFile(
  'supabase/migrations/20261126000002_v3_r1a_minimal_restore.sql'
);

const preworkFnMatch = portalServiceSrc.match(
  /static async recordClientPreworkDecision[\s\S]*?static async togglePreworkClearance/
);
const preworkFnBody = preworkFnMatch ? preworkFnMatch[0] : '';

assert(
  '5. Client Pre-Work Decision Workflow',
  'recordClientPreworkDecision never mutates clearance_to_proceed or sends spoofed decider identity',
  preworkFnBody.length > 0 &&
    !preworkFnBody.includes('payload.clearance_to_proceed') &&
    !preworkFnBody.includes('client_decided_by:') &&
    !preworkFnBody.includes('client_decided_by_name:') &&
    preworkFnBody.includes(".eq('client_decision', 'pending')") &&
    preworkFnBody.includes(".eq('clearance_to_proceed', false)"),
  'Client pre-work update payload contains only client_decision & notes; actor derived from auth.uid() by DB trigger'
);

assert(
  '5. Client Pre-Work Decision Workflow',
  'Allowed decision validator rejects pending or invalid values',
  ALLOWED_CLIENT_PREWORK_DECISIONS.length === 4 &&
    isAllowedClientPreworkDecision('proceed_after_correction') &&
    isAllowedClientPreworkDecision('hold_work') &&
    !isAllowedClientPreworkDecision('pending') &&
    !isAllowedClientPreworkDecision('qc_approved'),
  'Only the 4 valid client pre-work decisions are permitted'
);

assert(
  '5. Client Pre-Work Decision Workflow',
  'RLS policy and BEFORE UPDATE trigger both prevent clients from altering finalized/cleared inspections or clearance_to_proceed',
  restoreSql.includes('NEW.clearance_to_proceed IS DISTINCT FROM OLD.clearance_to_proceed') &&
    restoreSql.includes("IF OLD.client_decision <> 'pending'") &&
    sectionCSql.includes("AND client_decision = 'pending'") &&
    sectionCSql.includes('AND COALESCE(clearance_to_proceed, false) = false'),
  'Both RLS and trigger guard protect clearance_to_proceed and finalized records'
);

const projectInfoViewsSrc = readRepoFile(
  'src/components/client-portal/portal/PortalProjectInfoViews.tsx'
);

assert(
  '5. Client Pre-Work Decision Workflow',
  'UI clearly distinguishes Technical QC Clearance from Client Instruction',
  projectInfoViewsSrc.includes('Technical QC: Cleared') &&
    projectInfoViewsSrc.includes('Technical QC: Hold / Pending') &&
    projectInfoViewsSrc.includes('Client instructions remain strictly separate from Davejoe Technical QC clearance.'),
  'UI separates Technical QC clearance status from Client Instruction status'
);

// ============================================================================
// SUITE 6: Progress, Weekly Summaries, Subcontract Pricing & Service Hardening (Parts 5 & 7)
// ============================================================================
const corpServiceSrc = readRepoFile('src/services/corporateAuthorityService.ts');

assert(
  '6. Financial & Subcontract Protection',
  'canContactViewProjectFinancials fails closed for non-financial contacts and subcontract models with hide_subcontract_pricing=true',
  canContactViewProjectFinancials({ can_view_financials: false, hide_subcontract_pricing: false }, 'direct_residential') === false &&
    canContactViewProjectFinancials({ can_view_financials: true, hide_subcontract_pricing: true }, 'main_contractor_subcontract') === false &&
    canContactViewProjectFinancials({ can_view_financials: true, hide_subcontract_pricing: true }, 'multi_party_commercial') === false &&
    canContactViewProjectFinancials({ can_view_financials: true, hide_subcontract_pricing: false }, 'main_contractor_subcontract') === true &&
    canContactViewProjectFinancials({ can_view_financials: true, hide_subcontract_pricing: true }, 'direct_corporate') === true,
  'Subcontract pricing and financial totals are properly masked across delivery models'
);

assert(
  '6. Financial & Subcontract Protection',
  'ClientPortalService & CorporateAuthorityService contain ZERO unsafe projects(*) or weekly_summaries(*) client fallbacks',
  !portalServiceSrc.includes('project:projects(*)') &&
    !portalServiceSrc.includes('fallbackProj') &&
    !portalServiceSrc.includes('fallbackSummaries') &&
    !corpServiceSrc.includes('can_view_financials: true'),
  'Unsafe SELECT * fallbacks removed; services fail closed to DB-boundary RPCs'
);

const getClientAuthProjectsBody = restoreSql.slice(
  restoreSql.indexOf('CREATE FUNCTION public.get_client_authorized_projects')
);

assert(
  '6. Financial & Subcontract Protection',
  'get_client_authorized_projects uses explicit allowlist (zero p.* or to_jsonb) and get_client_weekly_summaries restricts drafts & strips financials',
  restoreSql.includes('CREATE FUNCTION public.get_client_authorized_projects') &&
    !getClientAuthProjectsBody.slice(0, getClientAuthProjectsBody.indexOf('$$;')).includes('to_jsonb(') &&
    restoreSql.includes("ws.status = 'released'") &&
    restoreSql.includes("- 'subcontract_value'") &&
    restoreSql.includes("- 'contract_value'"),
  'Database RPCs enforce explicit project column allowlist and weekly summary release/financial stripping'
);

assert(
  '6. Financial & Subcontract Protection',
  'ClientPortalService excludes internal_notes from client_requests_complaints projection',
  portalServiceSrc.includes('clientRequestsColumns') &&
    !portalServiceSrc
      .slice(portalServiceSrc.indexOf('clientRequestsColumns'), portalServiceSrc.indexOf('clientVariationsColumns'))
      .includes('internal_notes'),
  'Client ticket query omits internal_notes at projection boundary'
);

// ============================================================================
// SUITE 7: Error Sanitization & Confidential Protection (Parts 6 & 7)
// ============================================================================
const leakedPgErr = sanitizeClientPortalError(
  new Error('PGRST204: column "internal_cost" of relation "projects" violates row-level security policy')
);
const safeDomainErr = sanitizeClientPortalError(
  new Error('Approval denied: this variation amount exceeds your authorized variation approval limit.')
);

assert(
  '7. Error Sanitization & Confidentiality',
  'Raw Postgres/PostgREST errors are sanitized while safe domain limit guidance is preserved',
  !leakedPgErr.includes('PGRST204') &&
    !leakedPgErr.includes('relation') &&
    safeDomainErr.includes('exceeds your authorized variation approval limit'),
  'Raw DB internals stripped; safe authority-limit messages preserved'
);

assert(
  '7. Error Sanitization & Confidentiality',
  'Confidential worker disclosures & complaints enforce universal subject_user_id exclusion',
  restoreSql.includes('AND (subject_user_id IS NULL OR subject_user_id <> auth.uid())'),
  'Universal subject_user_id exclusion verified in SQL policies'
);

// ============================================================================
// SUITE 8: Routing, Cross-Client URL Guard & Session Isolation (Parts 3 & 8)
// ============================================================================
const routeGuardSrc = readRepoFile('src/components/client-portal/ClientPortalRouteGuard.tsx');
const authCtxSrc = readRepoFile('src/context/AuthContext.tsx');
const invitePageSrc = readRepoFile('src/components/client-portal/ClientInvitationAcceptPage.tsx');

assert(
  '8. Routing & Session Isolation',
  'Permanent /client-portal, /client-portal/dashboard, and /client-portal/projects/:projectId routes registered with ClientPortalRouteGuard',
  appSrc.includes('path="/client-portal"') &&
    appSrc.includes('path="/client-portal/dashboard"') &&
    appSrc.includes('path="/client-portal/projects/:projectId"') &&
    appSrc.includes('<ClientPortalRouteGuard>') &&
    invitePageSrc.includes("navigate('/client-portal/dashboard'"),
  'Dedicated client portal routes and guarded dashboard routes configured'
);

assert(
  '8. Routing & Session Isolation',
  'Staff sessions NEVER auto-grant client portal access (no isLeadershipPreview bypass)',
  !dashboardSrc.includes('isLeadershipPreview') &&
    !appSrc.includes("allowedRoles={['client_partner', 'management', 'executive_director']}") &&
    routeGuardSrc.includes('resolved.isInternalStaff') &&
    entryPageSrc.includes('Staff Session Active') &&
    authCtxSrc.includes("if (pathname.startsWith('/client-portal') || pathname.startsWith('/client'))"),
  'Staff sessions strictly isolated from client portal dashboard across App, AuthContext, RouteGuard, EntryPage, and Dashboard'
);

assert(
  '8. Routing & Session Isolation',
  'Direct URL project spoofing blocked cleanly without querying unauthorized project',
  dashboardSrc.includes('setUnauthorizedProjectBlocked(true)') &&
    dashboardSrc.includes("match(/^\\/client(?:-portal)?\\/projects\\/([^/?#]+)/)"),
  'Spoofed project UUIDs in /client-portal/projects/:projectId are blocked before bundle loading'
);

assert(
  '8. Routing & Session Isolation',
  'Logout clears client portal state cleanly and returns to /client-portal',
  dashboardSrc.includes('handleClientSignOut') &&
    dashboardSrc.includes('setAccessRecords([])') &&
    dashboardSrc.includes('setBundle(null)') &&
    dashboardSrc.includes("navigate('/client-portal', { replace: true })"),
  'Client sign-out clears in-memory project state before redirecting to /client-portal'
);

// ============================================================================
// SUITE 9: Unified Portal Shell, Anti-Mockup Guards & Workflow Boundaries
// ============================================================================
const portalShellSrc = readRepoFile('src/components/client-portal/portal/PortalShell.tsx');
const overviewViewsSrc = readRepoFile('src/components/client-portal/portal/PortalOverviewViews.tsx');
const agreementsViewsSrc = readRepoFile('src/components/client-portal/portal/PortalAgreementsViews.tsx');
const commViewsSrc = readRepoFile(
  'src/components/client-portal/portal/PortalCommunicationCompletionViews.tsx'
);
const workflowServiceSrc = readRepoFile('src/services/clientPortalWorkflowService.ts');
const unifiedSql = readRepoFile(
  'supabase/migrations/20261206000001_v3_r1a_unified_client_portal_workflows.sql'
);

const allUnifiedPortalSources = [
  dashboardSrc,
  portalShellSrc,
  overviewViewsSrc,
  projectInfoViewsSrc,
  agreementsViewsSrc,
  commViewsSrc,
  workflowServiceSrc,
].join('\n');

assert(
  '9. Unified Client Portal Architecture',
  'Zero mockup artifacts (.demo-bar, persona switcher, localStorage files, window.open/alert, or service_role)',
  !allUnifiedPortalSources.includes('demo-bar') &&
    !allUnifiedPortalSources.includes('Local HTML prototype') &&
    !allUnifiedPortalSources.includes('Viewing as:') &&
    !allUnifiedPortalSources.includes('window.open(') &&
    !allUnifiedPortalSources.includes('window.alert(') &&
    !allUnifiedPortalSources.includes('localStorage.') &&
    !allUnifiedPortalSources.includes('service_role'),
  'All unified portal views and services are free of demo bars, role switchers, localStorage attachments, window.open/alert, and service_role references'
);

assert(
  '9. Unified Client Portal Architecture',
  'Unified portal strictly preserves Quotation view vs accept, RFI vs Variation, QS Claim vs Payment Receipt, and Area Release vs Contractual Handover',
  agreementsViewsSrc.includes('confirmedAuthorityStatement') &&
    agreementsViewsSrc.includes('Viewing does not constitute acceptance') &&
    workflowServiceSrc.includes("status: 'pending_verification'") &&
    commViewsSrc.includes('never automatically creates or approves a paid variation') &&
    commViewsSrc.includes('4. Trade Release vs Handover') &&
    commViewsSrc.includes('Completion Pack &amp; Final Account Status') &&
    commViewsSrc.includes('const [publishConsent, setPublishConsent] = useState(false)') &&
    unifiedSql.includes('client_payment_submissions') &&
    unifiedSql.includes('accept_project_handover_pack'),
  'All domain-boundary invariants and additive Phase 3 SQL workflows verified'
);

// ============================================================================
// SUITE 10: Project-to-Client Binding, Invitation Ownership & Image Vetting
// ============================================================================
const designApprovalSrc = readRepoFile('src/components/client-portal/ClientProjectDesignApprovalPanel.tsx');
const portalOperationsSrc = readRepoFile('src/components/client-portal/ClientPortalOperationsModule.tsx');
const portalHardeningSql = readRepoFile('supabase/migrations/20261231130000_harden_client_project_portal_scope.sql');
const invitationOwnershipSql = readRepoFile('supabase/migrations/20261231140000_validate_client_invitation_project_ownership.sql');

assert(
  '10. Project ↔ Client Binding',
  'Client project access must match the project client and the active contact',
  portalHardeningSql.includes('ap.client_id = cpa.client_id') &&
    portalHardeningSql.includes('cc.client_id = cpa.client_id') &&
    portalHardeningSql.includes('create trigger client_project_access_scope_guard') &&
    portalHardeningSql.includes('Client project access client_id must match the selected project client'),
  'RPC and BEFORE INSERT/UPDATE trigger enforce matching project, account, contact and company scope'
);

assert(
  '10. Project ↔ Client Binding',
  'Invitation RPC rejects projects not owned by the selected client account',
  invitationOwnershipSql.includes('p.client_id is distinct from p_client_id') &&
    invitationOwnershipSql.includes('Every invited project must belong to the selected client account and company'),
  'Server-side invitation validation checks each submitted project ID against client_id and company scope'
);

assert(
  '10. Project ↔ Client Binding',
  'Client dashboard fails closed without the exact project access grant',
  dashboardSrc.includes('accessRecords.find((r) => r.project_id === selectedProjectId) || null') &&
    dashboardSrc.includes('activeAccess.client_id !== selectedProject.client_id') &&
    dashboardSrc.includes('access: activeAccess'),
  'Project switching never falls back to another client contact access record'
);

assert(
  '10. Project ↔ Client Binding',
  'Portal service filters mismatched project/client/contact relationships',
  portalServiceSrc.includes('projectClientId === r.client_id') &&
    portalServiceSrc.includes('r.contact.client_id === r.client_id') &&
    portalServiceSrc.includes("String(rawProjectData.client_id || '') !== access.client_id") &&
    portalServiceSrc.includes('access?: Partial<ClientProjectAccess>'),
  'Both portal context and project bundle require matching project, client and access data'
);

assert(
  '10. Project ↔ Client Binding',
  'Invitation UI offers only projects linked to the selected client account',
  accountsPanelSrc.includes('projects.filter((project) => project.client_id === invClientId)') &&
    accountsPanelSrc.includes('selectedProjectsMatchClient') &&
    accountsPanelSrc.includes('Project ↔ Client Portal Connection'),
  'The invitation project list and quick-invite matrix are driven by real project.client_id'
);

assert(
  '10. Project ↔ Client Binding',
  'New design/image submissions require project images and create an awaiting-approval project specification',
  designApprovalSrc.includes('EvidenceUploader') &&
    designApprovalSrc.includes("mime_type?.startsWith('image/')") &&
    designApprovalSrc.includes('images.length === 0') &&
    designApprovalSrc.includes('ClientPortalService.createSpecification') &&
    designApprovalSrc.includes("status: 'awaiting_approval'") &&
    designApprovalSrc.includes('project_id: bundle.project.id'),
  'Staff submit image-backed specifications against the selected project only'
);

assert(
  '10. Project ↔ Client Binding',
  'Internal operations exposes project-scoped Design & Image Review and client portal renders attached specification media',
  portalOperationsSrc.includes("id: 'design-review'") &&
    portalOperationsSrc.includes('<ClientProjectDesignApprovalPanel') &&
    projectInfoViewsSrc.includes('EvidenceMediaGallery items={spec.attachments || []}') &&
    projectInfoViewsSrc.includes('cap.canApproveSpecifications'),
  'Submitted project images render in the client specification review and use existing client approval controls'
);

assert(
  '10. Project ↔ Client Binding',
  'Client account country and timezone are not silently populated with assumed defaults',
  !accountsPanelSrc.includes("setAccCountry('Nigeria')") &&
    !accountsPanelSrc.includes("setAccTimezone('Africa/Lagos')") &&
    !accountsPanelSrc.includes("acc.country || 'Nigeria'") &&
    !accountsPanelSrc.includes("acc.timezone || 'Africa/Lagos'"),
  'Unknown location and timezone remain unknown instead of being written or displayed as assumed project/client facts'
);

// ============================================================================
// SUITE 11: No fabricated project facts in client-facing operations
// ============================================================================
const noDefaultsProtectionSrc = readRepoFile('src/components/client-portal/ClientPortalProtectionPanel.tsx');
const noDefaultsCommercialSrc = readRepoFile('src/components/client-portal/ClientPortalCommercialPanel.tsx');
const noDefaultsMobilisationSrc = readRepoFile('src/components/client-portal/MobilisationGovernancePanel.tsx');
const noDefaultsOverviewSrc = readRepoFile('src/components/client-portal/portal/PortalOverviewViews.tsx');

assert(
  '11. Project Data Defaults',
  'Progress, substrate, release and impact fields do not start with fabricated example values',
  !noDefaultsProtectionSrc.includes("useState('Sand-cement plaster')") &&
    !noDefaultsProtectionSrc.includes("useState('25')") &&
    !noDefaultsProtectionSrc.includes("useState('All surfaces inspected, uniform finish verified, clean and free of defects.')") &&
    !noDefaultsProtectionSrc.includes("useState('Floor masking & corner edge guards installed')") &&
    !noDefaultsProtectionSrc.includes("useState('0')"),
  'Operational values start blank and unknown optional cost/time impact remains null'
);

assert(
  '11. Project Data Defaults',
  'Product finish, preparation, coat, payment and tax fields are not prefilled with assumed commercial values',
  !noDefaultsCommercialSrc.includes("useState('#e8e5dc')") &&
    !noDefaultsCommercialSrc.includes("useState('Silk Matt')") &&
    !noDefaultsCommercialSrc.includes("Sanding, primer & 2-coat skim screeding") &&
    !noDefaultsCommercialSrc.includes("50% mobilisation · 30% mid-progress · 20% verified handover") &&
    !noDefaultsCommercialSrc.includes("const [qTax, setQTax] = useState('0')"),
  'Specification and quotation values must be entered for the selected project'
);

assert(
  '11. Project Data Defaults',
  'Mobilisation deposit percentage is taken from project terms rather than a 60% fallback',
  !noDefaultsMobilisationSrc.includes("useState('60')") &&
    !noDefaultsMobilisationSrc.includes('mobilisation_deposit_rate || 0.6'),
  'Unknown deposit terms remain blank until saved project terms exist'
);

assert(
  '11. Project Data Defaults',
  'New client project enquiries require the client to choose the project type',
  !noDefaultsOverviewSrc.includes("useState('Residential')") &&
    noDefaultsOverviewSrc.includes('Select project category…'),
  'No residential classification is assumed for a new enquiry'
);

// ============================================================================
// SUMMARY OUTPUT
// ============================================================================
let failed = 0;
console.log('\n=====================================================================');
console.log('DAVEJOE INTERIORS OMS V3.0 — SECTION C CLIENT PORTAL VERIFICATION');
console.log('=====================================================================\n');

for (const r of results) {
  const icon = r.passed ? 'PASS' : 'FAIL';
  if (!r.passed) failed += 1;
  console.log(`[${icon}] [${r.suite}] ${r.name}`);
  if (!r.passed) {
    console.log(`       Detail: ${r.detail}`);
  }
}

console.log('\n---------------------------------------------------------------------');
console.log(`Total checks: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
console.log('---------------------------------------------------------------------\n');

if (failed > 0) {
  process.exit(1);
}
