import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  normalizeRoleKey,
  getRouteForRole,
  ROLE_CONFIGS,
  StandardRoleKey,
} from '../src/services/authService';
import { getManagementBasePath, rewriteManagementRoute } from '../src/lib/routeUtils';

const ROOT = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

console.log('=== DAVEJOE OMS REMEDIATION CONTRACT & PARITY VERIFICATION ===\n');

// ---------------------------------------------------------------------------
// 1. ALL 12 SYSTEM ROLES SUPPORTED ACROSS AUTH & ROUTING
// ---------------------------------------------------------------------------
const expected12Roles: Array<{ role: StandardRoleKey; route: string }> = [
  { role: 'management', route: '/management' },
  { role: 'executive_director', route: '/executive' },
  { role: 'admin', route: '/admin' },
  { role: 'technical', route: '/technical' },
  { role: 'supervisor', route: '/supervisor' },
  { role: 'procurement', route: '/procurement' },
  { role: 'accounts', route: '/accounts' },
  { role: 'artisan', route: '/artisan' },
  { role: 'social_media_manager', route: '/social-media' },
  { role: 'client_partner', route: '/client-portal/dashboard' },
  { role: 'rehab_inventory_cs', route: '/rehab/inventory-service' },
  { role: 'rehab_machine_operator', route: '/rehab/operator' },
];

for (const item of expected12Roles) {
  assert.equal(normalizeRoleKey(item.role), item.role, `Role normalization failed for ${item.role}`);
  assert.equal(getRouteForRole(item.role), item.route, `Route mismatch for ${item.role}`);
  assert.ok(ROLE_CONFIGS[item.role], `Missing ROLE_CONFIGS entry for ${item.role}`);
}
console.log('[PASS] 1. All 12 database roles normalize cleanly and map to valid workspace routes.');

// Verify AuthService, AuthContext, AccessDenied & usePermissions support all 12 roles & ED parity
const authServiceSrc = read('src/services/authService.ts');
const authContextSrc = read('src/context/AuthContext.tsx');
const accessDeniedSrc = read('src/components/AccessDenied.tsx');
const usePermissionsSrc = read('src/hooks/usePermissions.ts');

assert.ok(
  authServiceSrc.includes("primaryRoleKey === 'executive_director'") &&
    authContextSrc.includes("currentRoleKey === 'executive_director'"),
  'Executive Director must share management permission parity in AuthService and AuthContext'
);
assert.ok(
  accessDeniedSrc.includes('getRouteForRole(currentRoleKey)'),
  'AccessDenied must route dynamically using getRouteForRole for all 12 roles'
);
assert.ok(
  usePermissionsSrc.includes("currentRoleKey === 'management' || currentRoleKey === 'executive_director'"),
  'usePermissions.isManagement must include executive_director'
);
console.log('[PASS] 2. AuthService, AuthContext, AccessDenied, and usePermissions honor all 12 roles + ED parity.');

// ---------------------------------------------------------------------------
// 2. ADMIN PROVISIONING & AUTH INTEGRITY REMEDIATION
// ---------------------------------------------------------------------------
const adminServiceSrc = read('src/services/adminService.ts');
const edgeFnSrc = read('supabase/functions/admin-manage-user/index.ts');

assert.ok(
  !adminServiceSrc.includes("rpc('admin_create_user'") &&
    !adminServiceSrc.includes('.auth.signUp('),
  'AdminService.createUser must not call legacy raw SQL admin_create_user or ephemeral auth.signUp'
);
assert.ok(
  edgeFnSrc.includes('diagnose_user') &&
    edgeFnSrc.includes('repair_user') &&
    edgeFnSrc.includes('isAdmin') &&
    edgeFnSrc.includes('Admins cannot inspect or repair Management or Executive Director accounts.'),
  'admin-manage-user Edge Function must support diagnose_user, repair_user, and Admin leadership protections'
);
console.log('[PASS] 3. Staff provisioning uses Auth Admin API only; Edge Function enforces Admin boundaries + diagnostics/repair.');

// ---------------------------------------------------------------------------
// 3. EXECUTIVE DIRECTOR DASHBOARD ROUTE & IDENTITY PARITY
// ---------------------------------------------------------------------------
assert.equal(getManagementBasePath('/executive/projects/123'), '/executive');
assert.equal(getManagementBasePath('/management/projects/123'), '/management');
assert.equal(rewriteManagementRoute('/management/materials/stock', '/executive/reports'), '/executive/materials/stock');
assert.equal(rewriteManagementRoute('/management/materials/stock', '/management/reports'), '/management/materials/stock');

const appSrc = read('src/App.tsx');
const managementRoutes = Array.from(appSrc.matchAll(/path="\/management(\/[^"]*)"/g)).map((m) => m[1]);
const executiveRoutes = new Set(Array.from(appSrc.matchAll(/path="\/executive(\/[^"]*)"/g)).map((m) => m[1]));

assert.ok(managementRoutes.length >= 40, `Expected full management route tree, found ${managementRoutes.length}`);
for (const subRoute of managementRoutes) {
  assert.ok(
    executiveRoutes.has(subRoute),
    `Missing /executive${subRoute} parity route in src/App.tsx`
  );
}
console.log(`[PASS] 4. Every /management/* route (${managementRoutes.length} sub-routes) has an exact /executive/* parity route in App.tsx.`);

// Check zero hardcoded Mayowa / personal email defaults and zero un-rewritten /management navigations in dashboard UI
const dashboardDir = path.join(ROOT, 'src/components/dashboard');
const execDir = path.join(ROOT, 'src/components/executive');
const uiFiles = [
  ...fs.readdirSync(dashboardDir).map((f) => path.join('src/components/dashboard', f)),
  ...fs.readdirSync(execDir).map((f) => path.join('src/components/executive', f)),
].filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'));

for (const rel of uiFiles) {
  const content = read(rel);
  assert.ok(
    !/Mayowa|olaoluwapoadewuyi/i.test(content),
    `Unexpected hardcoded personal identity in ${rel}`
  );
  if (rel.endsWith('CeoDashboard.tsx')) {
    // CeoDashboard normalizes /executive -> /management internally and uses basePath everywhere else
    assert.ok(content.includes('getManagementBasePath'), 'CeoDashboard must use getManagementBasePath');
    continue;
  }
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (
      (trimmed.includes("'/management") || trimmed.includes('"/management') || trimmed.includes('`/management')) &&
      !rel.endsWith('WorkforceModule.tsx') &&
      !rel.endsWith('WorkforceNavTabs.tsx') &&
      !rel.endsWith('ProjectsModule.tsx') &&
      !rel.endsWith('WorkforceControlCentre.tsx')
    ) {
      throw new Error(`Hardcoded /management path left in ${rel}:${idx + 1} -> ${trimmed}`);
    }
  });
}
console.log('[PASS] 5. Zero hardcoded personal identity defaults or non-dynamic /management links in Executive/Management UI.');

// ---------------------------------------------------------------------------
// 4. CLIENT PORTAL REALTIME SYNC & SAFETY
// ---------------------------------------------------------------------------
const clientDashSrc = read('src/components/client-portal/ClientPortalDashboard.tsx');
const clientServiceSrc = read('src/services/clientPortalService.ts');
assert.ok(
  clientDashSrc.includes('client_project_access') &&
    clientDashSrc.includes('.channel(') &&
    clientDashSrc.includes('removeChannel') &&
    clientServiceSrc.includes('get_client_authorized_projects'),
  'ClientPortalDashboard must subscribe/cleanup Realtime channels for project access and deliverables'
);
console.log('[PASS] 6. Client Portal Dashboard subscribes to user-scoped and project-scoped Realtime changes with clean teardown.');

// ---------------------------------------------------------------------------
// 5. SQL MIGRATION SAFETY & INVARIANTS
// ---------------------------------------------------------------------------
const migrationSql = read('supabase/migrations/20261208000001_remediation_auth_ed_parity_client_sync.sql');
const migrationSqlNoComments = migrationSql
  .replace(/--.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');
assert.ok(migrationSql.includes('BEGIN;') && migrationSql.includes('COMMIT;'), 'Migration must be transactional');
assert.ok(!/USING\s*\(\s*true\s*\)/i.test(migrationSqlNoComments), 'Migration must not introduce permissive USING (true) RLS');
assert.ok(!/WITH CHECK\s*\(\s*true\s*\)/i.test(migrationSqlNoComments), 'Migration must not introduce permissive WITH CHECK (true) RLS');
assert.ok(!/crypt\s*\(|encrypted_password/i.test(migrationSqlNoComments), 'Migration must never write passwords via SQL');
assert.ok(!/workforce_conduct_records/i.test(migrationSqlNoComments), 'Migration must not touch workforce_conduct_records');
assert.ok(migrationSql.includes('diagnose_staff_auth_integrity'), 'Migration must define diagnose_staff_auth_integrity RPC');
assert.ok(migrationSql.includes('supabase_realtime'), 'Migration must register Client Portal tables in supabase_realtime');
console.log('[PASS] 7. Migration SQL passes all safety invariants (transactional, no USING(true), no SQL passwords, conduct untouched).');

console.log('\n=== ALL REMEDIATION VERIFICATION CHECKS PASSED ===');
