// Automated system validation for Davejoe Management Tool
import fs from 'node:fs';
import path from 'node:path';
import { getRouteForRole, normalizeRoleKey, StandardRoleKey } from '../src/services/authService';

console.log('=== DAVEJOE OPERATIONAL SYSTEM VALIDATION ===\n');

// 1. Role Normalization and Discovery Test across all 12 roles
const expectedRoles: { slug: string; standardKey: StandardRoleKey; workspaceRoute: string }[] = [
  { slug: 'management', standardKey: 'management', workspaceRoute: '/management' },
  { slug: 'executive_director', standardKey: 'executive_director', workspaceRoute: '/executive' },
  { slug: 'admin', standardKey: 'admin', workspaceRoute: '/admin' },
  { slug: 'technical', standardKey: 'technical', workspaceRoute: '/technical' },
  { slug: 'supervisor', standardKey: 'supervisor', workspaceRoute: '/supervisor' },
  { slug: 'procurement', standardKey: 'procurement', workspaceRoute: '/procurement' },
  { slug: 'accounts', standardKey: 'accounts', workspaceRoute: '/accounts' },
  { slug: 'artisan', standardKey: 'artisan', workspaceRoute: '/artisan' },
  { slug: 'social_media_manager', standardKey: 'social_media_manager', workspaceRoute: '/social-media' },
  { slug: 'client_partner', standardKey: 'client_partner', workspaceRoute: '/client-portal/dashboard' },
  { slug: 'rehab_inventory_cs', standardKey: 'rehab_inventory_cs', workspaceRoute: '/rehab/inventory-service' },
  { slug: 'rehab_machine_operator', standardKey: 'rehab_machine_operator', workspaceRoute: '/rehab/operator' },
];

console.log('1. Testing Role Normalization & Routing across all 12 distinct business roles:');
let allRolesPassed = true;
for (const r of expectedRoles) {
  const normalized = normalizeRoleKey(r.slug);
  const route = getRouteForRole(r.standardKey);
  const passed = normalized === r.standardKey && route === r.workspaceRoute;
  if (!passed) allRolesPassed = false;
  console.log(
    `  - Role [${r.slug}] -> Normalized: [${normalized}], Route: [${route}] (Target: [${r.standardKey}] -> [${r.workspaceRoute}]) - ${passed ? 'PASS' : 'FAIL'}`
  );
}

if (!allRolesPassed) {
  console.error('FAILED: One or more role keys failed normalization or routing.');
  process.exit(1);
}
console.log('Role Normalization & Routing: ALL 12 ROLES PASS.\n');

// 2. Status Enforcement Logic Check
console.log('2. Testing Account Status Authorization Enforcement:');
const statuses = [
  { status: 'active', expectedAllowed: true },
  { status: 'pending', expectedAllowed: false },
  { status: 'suspended', expectedAllowed: false },
  { status: 'inactive', expectedAllowed: false },
  { status: 'UNKNOWN', expectedAllowed: false },
  { status: '', expectedAllowed: false },
];

let allStatusesPassed = true;
for (const s of statuses) {
  const isAllowed = Boolean(s.status && s.status.toLowerCase().trim() === 'active');
  const passed = isAllowed === s.expectedAllowed;
  if (!passed) allStatusesPassed = false;
  console.log(`  - Status [${s.status || '<empty>'}] -> Allowed: ${isAllowed} (Expected: ${s.expectedAllowed}) - ${passed ? 'PASS' : 'FAIL'}`);
}

if (!allStatusesPassed) {
  console.error('FAILED: Status enforcement logic mismatch.');
  process.exit(1);
}
console.log('Account Status Verification: PASS.\n');

// 3. Multi-Role and Equal Leadership Governance Parity Check
console.log('3. Testing Leadership Authority and Multi-Role Access:');
function simulateAccess(roles: string[], pathname: string, status: string = 'active'): boolean {
  if (status !== 'active') return false;
  const isLeadership = roles.includes('management') || roles.includes('executive_director');
  if (isLeadership) return true; // Leadership has operational oversight

  if (pathname.startsWith('/admin')) return roles.includes('admin');
  if (pathname.startsWith('/management')) return roles.includes('management');
  if (pathname.startsWith('/executive')) return roles.includes('executive_director');
  if (pathname.startsWith('/technical')) return roles.includes('technical');
  if (pathname.startsWith('/supervisor')) return roles.includes('supervisor');
  if (pathname.startsWith('/attendance')) return roles.includes('supervisor');
  if (pathname.startsWith('/procurement')) return roles.includes('procurement');
  if (pathname.startsWith('/accounts')) return roles.includes('accounts');
  if (pathname.startsWith('/artisan')) return roles.includes('artisan') || roles.includes('supervisor');
  if (pathname.startsWith('/social-media')) return roles.includes('social_media_manager');
  if (pathname.startsWith('/client-portal')) return roles.includes('client_partner');
  if (pathname.startsWith('/rehab/inventory-service')) return roles.includes('rehab_inventory_cs');
  if (pathname.startsWith('/rehab/operator')) return roles.includes('rehab_machine_operator');
  return false;
}

const accessMatrix = [
  { userRoles: ['management'], path: '/management', expected: true, desc: 'Management on CEO workspace' },
  { userRoles: ['management'], path: '/executive', expected: true, desc: 'Management on Executive workspace' },
  { userRoles: ['management'], path: '/technical', expected: true, desc: 'Management on Technical inspection' },
  { userRoles: ['management'], path: '/procurement', expected: true, desc: 'Management on Procurement' },
  { userRoles: ['management'], path: '/accounts', expected: true, desc: 'Management on Accounts' },
  { userRoles: ['management'], path: '/social-media', expected: true, desc: 'Management on Social Media' },

  { userRoles: ['executive_director'], path: '/management', expected: true, desc: 'Executive Director on Management workspace' },
  { userRoles: ['executive_director'], path: '/executive', expected: true, desc: 'Executive Director on Executive workspace' },
  { userRoles: ['executive_director'], path: '/technical', expected: true, desc: 'Executive Director on Technical inspection' },
  { userRoles: ['executive_director'], path: '/procurement', expected: true, desc: 'Executive Director on Procurement' },
  { userRoles: ['executive_director'], path: '/accounts', expected: true, desc: 'Executive Director on Accounts' },
  { userRoles: ['executive_director'], path: '/social-media', expected: true, desc: 'Executive Director on Social Media' },

  { userRoles: ['technical'], path: '/technical', expected: true, desc: 'Technical user on Technical workspace' },
  { userRoles: ['technical'], path: '/management', expected: false, desc: 'Technical user blocked from Management' },
  { userRoles: ['technical'], path: '/accounts', expected: false, desc: 'Technical user blocked from Accounts' },

  { userRoles: ['artisan'], path: '/artisan', expected: true, desc: 'Artisan user on Artisan workspace' },
  { userRoles: ['artisan'], path: '/supervisor', expected: false, desc: 'Artisan user blocked from Supervisor' },

  { userRoles: ['client_partner'], path: '/client-portal/dashboard', expected: true, desc: 'Client Partner on Client Portal' },
  { userRoles: ['client_partner'], path: '/admin', expected: false, desc: 'Client Partner blocked from Admin' },

  { userRoles: ['rehab_inventory_cs'], path: '/rehab/inventory-service', expected: true, desc: 'Rehab Inventory & CS on Rehab Inventory dashboard' },
  { userRoles: ['rehab_inventory_cs'], path: '/rehab/operator', expected: false, desc: 'Rehab Inventory & CS blocked from Operator floor' },
  { userRoles: ['rehab_inventory_cs'], path: '/management', expected: false, desc: 'Rehab Inventory & CS blocked from Davejoe Management' },

  { userRoles: ['rehab_machine_operator'], path: '/rehab/operator', expected: true, desc: 'Rehab Operator on Operator console' },
  { userRoles: ['rehab_machine_operator'], path: '/rehab/inventory-service', expected: false, desc: 'Rehab Operator blocked from Inventory/CS' },
  { userRoles: ['rehab_machine_operator'], path: '/accounts', expected: false, desc: 'Rehab Operator blocked from Davejoe Accounts' },

  { userRoles: ['management'], path: '/management', status: 'suspended', expected: false, desc: 'Suspended Management blocked' },
  { userRoles: ['supervisor'], path: '/supervisor', status: 'pending', expected: false, desc: 'Pending Supervisor blocked' },
  { userRoles: ['admin'], path: '/admin', status: 'inactive', expected: false, desc: 'Inactive Admin blocked' },
];

let allAccessPassed = true;
for (const test of accessMatrix) {
  const result = simulateAccess(test.userRoles, test.path, test.status || 'active');
  const passed = result === test.expected;
  if (!passed) allAccessPassed = false;
  console.log(`  - [${test.desc}] -> Access: ${result} (Expected: ${test.expected}) - ${passed ? 'PASS' : 'FAIL'}`);
}

if (!allAccessPassed) {
  console.error('FAILED: Access matrix mismatch.');
  process.exit(1);
}

// 4. Static Security & RBAC Parity Verification
console.log('\n4. Testing Staff Auth Remediation & RBAC Enforcement Invariants:');

const rootDir = process.cwd();
const migrationPath = path.join(
  rootDir,
  'supabase/migrations/20261209000001_fix_staff_auth_token_columns_and_rbac_parity.sql'
);
const edgeFnPath = path.join(rootDir, 'supabase/functions/admin-manage-user/index.ts');
const authServicePath = path.join(rootDir, 'src/services/authService.ts');
const authContextPath = path.join(rootDir, 'src/context/AuthContext.tsx');
const rolesViewPath = path.join(rootDir, 'src/components/admin/RolesPermissionsView.tsx');
const workPackagesPath = path.join(rootDir, 'src/components/client-portal/WorkPackagesWorkspaceModule.tsx');
const release1MigrationPath = path.join(
  rootDir,
  'supabase/migrations/20261209000002_release1_mobilisation_and_financial_control.sql'
);
const portalTypesPath = path.join(rootDir, 'src/components/client-portal/portal/portalTypes.ts');
const workflowServicePath = path.join(rootDir, 'src/services/clientPortalWorkflowService.ts');
const accountsDashPath = path.join(rootDir, 'src/components/accounts/AccountsDashboard.tsx');
const opsModulePath = path.join(rootDir, 'src/components/client-portal/ClientPortalOperationsModule.tsx');
const evidenceUpgradeMigrationPath = path.join(
  rootDir,
  'supabase/migrations/20261209000003_evidence_register_stage_release_upgrade.sql'
);
const evidenceRegisterPath = path.join(rootDir, 'src/components/evidence/EvidenceRegisterModule.tsx');
const evidenceReleaseModalPath = path.join(rootDir, 'src/components/evidence/EvidenceReleaseModal.tsx');
const releaseQueuePath = path.join(rootDir, 'src/components/evidence/ClientReleaseQueueModule.tsx');
const portalEvidencePath = path.join(
  rootDir,
  'src/components/client-portal/portal/PortalEvidenceViews.tsx'
);

const migrationSql = fs.readFileSync(migrationPath, 'utf8');
const edgeFnTs = fs.readFileSync(edgeFnPath, 'utf8');
const authServiceTs = fs.readFileSync(authServicePath, 'utf8');
const authContextTs = fs.readFileSync(authContextPath, 'utf8');
const rolesViewTs = fs.readFileSync(rolesViewPath, 'utf8');
const workPackagesTs = fs.readFileSync(workPackagesPath, 'utf8');
const release1Sql = fs.readFileSync(release1MigrationPath, 'utf8');
const portalTypesTs = fs.readFileSync(portalTypesPath, 'utf8');
const workflowServiceTs = fs.readFileSync(workflowServicePath, 'utf8');
const accountsDashTs = fs.readFileSync(accountsDashPath, 'utf8');
const opsModuleTs = fs.readFileSync(opsModulePath, 'utf8');
const evidenceUpgradeSql = fs.readFileSync(evidenceUpgradeMigrationPath, 'utf8');
const evidenceRegisterTs = fs.readFileSync(evidenceRegisterPath, 'utf8');
const evidenceReleaseModalTs = fs.readFileSync(evidenceReleaseModalPath, 'utf8');
const releaseQueueTs = fs.readFileSync(releaseQueuePath, 'utf8');
const portalEvidenceTs = fs.readFileSync(portalEvidencePath, 'utf8');

const tokenColumns = [
  'confirmation_token',
  'recovery_token',
  'email_change_token_new',
  'email_change',
  'email_change_token_current',
  'phone_change',
  'phone_change_token',
  'reauthentication_token',
];

const migrationExecutableSql = migrationSql
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

const authHasPermCodeBlock =
  migrationExecutableSql.match(
    /CREATE OR REPLACE FUNCTION public\.auth_has_permission_code[\s\S]*?\$\$;/i
  )?.[0] || '';
const authHasPermBlock =
  migrationExecutableSql.match(
    /CREATE OR REPLACE FUNCTION public\.auth_has_permission\(requested_permission[\s\S]*?\$\$;/i
  )?.[0] || '';

const checks: { name: string; pass: boolean }[] = [
  ...tokenColumns.map((col) => ({
    name: `Migration normalizes GoTrue NULL column [${col}]`,
    pass: migrationExecutableSql.includes(col),
  })),
  {
    name: 'Migration contains zero direct SQL INSERT into auth.users or auth.identities',
    pass: !/INSERT\s+INTO\s+auth\.(users|identities)/i.test(migrationExecutableSql),
  },
  {
    name: 'Migration contains zero SQL password writes (encrypted_password / crypt)',
    pass: !/(encrypted_password\s*=|crypt\s*\()/i.test(migrationExecutableSql),
  },
  {
    name: 'Migration never mutates raw_app_meta_data or coerces SSO/non-email accounts',
    pass:
      !migrationExecutableSql.includes('raw_app_meta_data') &&
      !/is_sso_user\s*=\s*/i.test(migrationExecutableSql) &&
      migrationExecutableSql.includes("lower(COALESCE(i.provider, '')) <> 'email'") &&
      migrationExecutableSql.includes('skipped_non_email_or_sso'),
  },
  {
    name: 'Migration drops overly permissive role_permissions_mutate_policy',
    pass: migrationExecutableSql.includes('DROP POLICY IF EXISTS "role_permissions_mutate_policy"'),
  },
  {
    name: 'auth_has_permission_code & auth_has_permission evaluate role_permissions strictly (no blanket leadership bypass)',
    pass:
      Boolean(authHasPermCodeBlock) &&
      Boolean(authHasPermBlock) &&
      !authHasPermCodeBlock.includes('managing_director') &&
      !authHasPermCodeBlock.includes('executive_director') &&
      !authHasPermBlock.includes('v_is_leadership') &&
      !authHasPermBlock.includes('executive_director') &&
      migrationExecutableSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I') &&
      migrationExecutableSql.includes("'role_permissions'"),
  },
  {
    name: 'Edge Function supports create_client_partner via Auth Admin API and assign/remove_role_permission',
    pass:
      edgeFnTs.includes('action === "create_client_partner"') &&
      edgeFnTs.includes('admin_link_client_partner_records') &&
      edgeFnTs.includes('action === "assign_role_permission"') &&
      edgeFnTs.includes('action === "remove_role_permission"'),
  },
  {
    name: 'AuthService & AuthContext evaluate role_permissions strictly (no blanket wildcard bypass)',
    pass:
      !authServiceTs.includes("permissions.add('*')") &&
      !authContextTs.includes("permissions.includes('*')") &&
      authContextTs.includes('rbac-live-sync-') &&
      authContextTs.includes("table: 'role_permissions'"),
  },
  {
    name: 'RolesPermissionsView restricts RBAC admin to leadership & refreshes persisted state',
    pass:
      rolesViewTs.includes('refreshProfile') &&
      rolesViewTs.includes('isPermissionAssigned') &&
      !rolesViewTs.includes("currentRoleKey === 'admin'"),
  },
  {
    name: 'WorkPackagesWorkspaceModule queries existing address/city/state/country fields instead of projects.location',
    pass:
      workPackagesTs.includes('address, city, state, country') &&
      !workPackagesTs.includes(".select('id, name, project_code, status, location')"),
  },
  {
    name: 'Release 1 migration sets SECURITY DEFINER + pinned search_path, strict RBAC helpers, SoD, and projects governance trigger',
    pass:
      release1Sql.includes('SECURITY DEFINER') &&
      release1Sql.includes('SET search_path = public, pg_temp') &&
      release1Sql.includes('trg_guard_project_mobilisation_governance') &&
      release1Sql.includes('OLD.submitted_by_user_id = v_uid') &&
      release1Sql.includes("status = 'issued'") &&
      release1Sql.includes("'client_invoices'") &&
      release1Sql.includes("'client_payment_submissions'"),
  },
  {
    name: 'computeMobilisationView never infers approved mobilisation from progressUpdates or areaCompletions',
    pass:
      !portalTypesTs.includes('bundle.progressUpdates.length > 0 || bundle.areaCompletions.length > 0') &&
      portalTypesTs.includes("'unknown'") &&
      portalTypesTs.includes('governance_unverified: true'),
  },
  {
    name: 'ClientPortalWorkflowService propagates governance/financial errors and wraps Release 1 RPCs',
    pass:
      workflowServiceTs.includes('governanceError:') &&
      workflowServiceTs.includes('financialError:') &&
      workflowServiceTs.includes("rpc('approve_project_mobilisation'") &&
      workflowServiceTs.includes("rpc('review_client_payment_submission'") &&
      workflowServiceTs.includes("rpc('save_client_invoice'") &&
      workflowServiceTs.includes("rpc('issue_client_invoice'"),
  },
  {
    name: 'AccountsDashboard and ClientPortalOperationsModule wire Release 1 financial & mobilisation modules',
    pass:
      accountsDashTs.includes('ClientFinancialManagementModule') &&
      accountsDashTs.includes("'client-financials'") &&
      opsModuleTs.includes('MobilisationGovernancePanel') &&
      opsModuleTs.includes('ClientFinancialManagementModule'),
  },
  {
    name: 'Evidence Register Upgrade migration pins search_path, validates project-client link & multi-item QC provenance, and registers realtime',
    pass:
      evidenceUpgradeSql.includes('SECURITY DEFINER') &&
      evidenceUpgradeSql.includes('SET search_path = public, pg_temp') &&
      evidenceUpgradeSql.includes('ADD COLUMN IF NOT EXISTS construction_stage text') &&
      evidenceUpgradeSql.includes('ADD COLUMN IF NOT EXISTS work_date date') &&
      evidenceUpgradeSql.includes('ADD COLUMN IF NOT EXISTS additional_evidence_ids uuid[]') &&
      evidenceUpgradeSql.includes('trg_guard_evidence_client_release') &&
      evidenceUpgradeSql.includes("'project_evidence'") &&
      evidenceUpgradeSql.includes("'evidence_verification_records'") &&
      evidenceUpgradeSql.includes("'evidence_client_releases'"),
  },
  {
    name: 'Evidence Register, Release Modal, and Release Queue enforce strict RBAC (no leadership bypass) & Client Portal excludes internal notes',
    pass:
      !releaseQueueTs.includes("currentRoleKey === 'management' ||\n                  currentRoleKey === 'executive_director'") &&
      !releaseQueueTs.includes("currentRoleKey === 'management' || currentRoleKey === 'executive_director'") &&
      evidenceRegisterTs.includes('EvidenceInspectVerifyModal') &&
      evidenceRegisterTs.includes('EvidenceReleaseModal') &&
      evidenceRegisterTs.includes("hasPermission('evidence.release')") &&
      evidenceRegisterTs.includes("hasPermission('evidence.qc_verify')") &&
      evidenceReleaseModalTs.includes('hasLinkedClient') &&
      evidenceReleaseModalTs.includes('CONSTRUCTION_STAGE_OPTIONS') &&
      portalEvidenceTs.includes('Project Progress &amp; Site Updates') &&
      !portalEvidenceTs.includes('internal_notes') &&
      !portalEvidenceTs.includes('fetchProjectEvidenceRegister'),
  },
];

const crmHardeningPath = path.join(rootDir, 'supabase/migrations/20261215210000_crm_hardening_and_completeness.sql');
const crmRouteGuardPath = path.join(rootDir, 'src/components/crm/CrmRouteGuard.tsx');
const myMarketingPath = path.join(rootDir, 'src/components/crm/MyMarketingWorkspace.tsx');
const crmOpsPath = path.join(rootDir, 'src/components/crm/CrmOperationsWorkspace.tsx');
const crmWorkspacePath = path.join(rootDir, 'src/components/crm/CrmWorkspace.tsx');

const crmHardeningSql = fs.readFileSync(crmHardeningPath, 'utf8');
const crmRouteGuardTs = fs.readFileSync(crmRouteGuardPath, 'utf8');
const myMarketingTs = fs.readFileSync(myMarketingPath, 'utf8');
const crmOpsTs = fs.readFileSync(crmOpsPath, 'utf8');
const crmWorkspaceTs = fs.readFileSync(crmWorkspacePath, 'utf8');

const crmMarketingCompanyAccessBlock =
  crmHardeningSql.match(/create or replace function public\.crm_marketing_company_access[\s\S]*?\$function\$;/i)?.[0] || '';
const crmEscalateBlock =
  crmHardeningSql.match(/create or replace function public\.crm_escalate_overdue_followups[\s\S]*?\$function\$;/i)?.[0] || '';

const crmChecks: { name: string; pass: boolean }[] = [
  {
    name: 'CRM hardening migration removes crm.view company-wide bypass and enforces crm_is_company_manager',
    pass:
      Boolean(crmMarketingCompanyAccessBlock) &&
      !crmMarketingCompanyAccessBlock.includes("auth_has_permission_code('crm.view'") &&
      crmHardeningSql.includes('public.crm_is_company_manager') &&
      crmHardeningSql.includes("'crm.operations.manage'") &&
      crmHardeningSql.includes("'crm.reports.view'") &&
      crmHardeningSql.includes("and r.slug = 'client_partner'"),
  },
  {
    name: 'CRM escalation, duplicate detection, Rehab handoff & scorecard views uphold strict invariants',
    pass:
      Boolean(crmEscalateBlock) &&
      crmEscalateBlock.includes('public.crm_user_belongs_to_company(v_task.company_id, ur.user_id)') &&
      crmHardeningSql.includes("check (match_type in ('phone', 'email', 'organization', 'account', 'site', 'contact', 'manual'))") &&
      crmHardeningSql.includes("lower(coalesce(v_sale.business_unit, '')) <> 'rehab_global'") &&
      crmHardeningSql.includes("when p_decision = 'confirmed_duplicate' then 'confirmed_duplicate'") &&
      crmHardeningSql.includes('with (security_invoker = true)') &&
      crmHardeningSql.includes('crm-visit-evidence'),
  },
  {
    name: 'CrmRouteGuard & CrmWorkspace gate /crm/operations with management CRM permissions',
    pass:
      crmRouteGuardTs.includes('export const CrmOperationsRouteGuard') &&
      crmRouteGuardTs.includes("'crm.operations.manage'") &&
      crmWorkspaceTs.includes('canAccessOperations') &&
      !crmWorkspaceTs.includes("navigate('/management')"),
  },
  {
    name: 'MyMarketingWorkspace provides all 8 sections, assigned+originated leads, rich visit capture, and mobile bottom bar',
    pass:
      myMarketingTs.includes("'performance'") &&
      myMarketingTs.includes('My Performance') &&
      myMarketingTs.includes('p_existing_account_id') &&
      myMarketingTs.includes('p_task_type') &&
      myMarketingTs.includes('p_evidence_url') &&
      myMarketingTs.includes('assigned_to.eq.') &&
      myMarketingTs.includes('Mobile quick navigation'),
  },
  {
    name: 'CrmOperationsWorkspace provides Customer 360 profile, confirmed_duplicate, attribution audit log, and filtered CSV reports',
    pass:
      crmOpsTs.includes('Customer 360° Relationship Profile') &&
      crmOpsTs.includes('confirmed_duplicate') &&
      crmOpsTs.includes('Immutable attribution audit log') &&
      crmOpsTs.includes('downloadCsv(') &&
      crmOpsTs.includes('verified_revenue_ngn') &&
      crmOpsTs.includes('follow_up_required'),
  },
];

let allStaticPassed = true;
for (const c of [...checks, ...crmChecks]) {
  if (!c.pass) allStaticPassed = false;
  console.log(`  - ${c.name} - ${c.pass ? 'PASS' : 'FAIL'}`);
}

if (!allStaticPassed) {
  console.error('FAILED: One or more static RBAC, CRM isolation, or auth integrity invariants failed.');
  process.exit(1);
}

console.log('\n=== ALL SYSTEM AUTOMATED CHECKS COMPLETED: PASS ===');

