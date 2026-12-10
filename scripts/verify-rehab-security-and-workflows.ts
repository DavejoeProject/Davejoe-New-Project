import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  ROLE_CONFIGS,
  StandardRoleKey,
  getRouteForRole,
  normalizeRoleKey,
} from '../src/services/authService';
import {
  DEMO_FINISHED_BATCHES,
  DEMO_HANDOVER_DISCREPANCIES,
  DEMO_HANDOVER_REQUESTS,
} from '../src/data/rehabDemoFixtures';
import { UnifiedInventoryService } from '../src/services/unifiedInventoryService';
import { RehabGlobalService } from '../src/services/rehabGlobalService';

const ROOT = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function main() {
  console.log('=== REHAB GLOBAL RESOURCES SECURITY, ISOLATION & WORKFLOW VERIFICATION ===\n');

  // -------------------------------------------------------------------------
  // 1. Canonical 12-role Auth & Routing Contract
  // -------------------------------------------------------------------------
  const expected12: Array<{ role: StandardRoleKey; route: string }> = [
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

  assert.equal(Object.keys(ROLE_CONFIGS).length, 12, 'ROLE_CONFIGS must contain exactly 12 canonical roles');
  for (const item of expected12) {
    assert.equal(normalizeRoleKey(item.role), item.role);
    assert.equal(getRouteForRole(item.role), item.route);
  }
  assert.equal(normalizeRoleKey('Rehab Factory Inventory & CS Officer'), 'rehab_inventory_cs');
  assert.equal(normalizeRoleKey('Rehab Machine Operator'), 'rehab_machine_operator');
  console.log('[PASS] 1. Canonical 12 roles and Rehab workspace routes verified.');

  // -------------------------------------------------------------------------
  // 2. Multi-Company & Route Isolation Contracts
  // -------------------------------------------------------------------------
  const authContextSrc = read('src/context/AuthContext.tsx');
  const protectedRouteSrc = read('src/components/ProtectedRoute.tsx');
  const appSrc = read('src/App.tsx');

  assert.ok(authContextSrc.includes('hasCompanyAccess'), 'AuthContext must expose hasCompanyAccess');
  assert.ok(authContextSrc.includes("table: 'user_permissions'"), 'AuthContext must live-sync user_permissions');
  assert.ok(authContextSrc.includes("table: 'user_company_access'"), 'AuthContext must live-sync user_company_access');
  assert.ok(authContextSrc.includes("pathname.startsWith('/rehab/inventory-service')"));
  assert.ok(authContextSrc.includes("pathname.startsWith('/rehab/operator')"));
  assert.ok(authContextSrc.includes("if (!hasCompanyAccess('davejoe_interiors')) {\n        return false;\n      }"));

  assert.ok(protectedRouteSrc.includes("requiredCompany?: 'davejoe_interiors' | 'rehab_global'"), 'ProtectedRoute must support requiredCompany');
  assert.ok(protectedRouteSrc.includes('hasCompanyAccess(requiredCompany)'), 'ProtectedRoute must enforce requiredCompany');
  assert.ok(appSrc.includes('requiredCompany="rehab_global"'), 'App.tsx Rehab routes must enforce requiredCompany="rehab_global"');
  assert.ok(appSrc.includes('requiredPermission="rehab.dashboard.inventory_cs"'));
  assert.ok(appSrc.includes('requiredPermission="rehab.dashboard.operator"'));
  assert.ok(appSrc.includes("currentRoleKey === 'rehab_inventory_cs'"));
  assert.ok(appSrc.includes("currentRoleKey === 'rehab_machine_operator'"));
  console.log('[PASS] 2. Multi-company isolation & ProtectedRoute guards verified across AuthContext and App.tsx.');

  // -------------------------------------------------------------------------
  // 3. Scoped Rehab Staff Governance Contracts
  // -------------------------------------------------------------------------
  const edgeFnSrc = read('supabase/functions/admin-manage-user/index.ts');
  const adminServiceSrc = read('src/services/adminService.ts');
  const userControlSrc = read('src/components/admin/UserControlCentre.tsx');
  const accountsDashSrc = read('src/components/accounts/AccountsDashboard.tsx');

  assert.ok(edgeFnSrc.includes('rehab.staff.manage'), 'Edge Function must check rehab.staff.manage');
  assert.ok(edgeFnSrc.includes('rehab_global'), 'Edge Function must enforce rehab_global scoping');
  assert.ok(
    edgeFnSrc.includes('REHAB_SCOPED_ROLE_SLUGS') &&
      edgeFnSrc.includes('isRehabStaffManager') &&
      edgeFnSrc.includes('grant_company_access'),
    'Edge Function must support scoped Rehab staff governance & company access grants'
  );
  assert.ok(adminServiceSrc.includes('rehab_global'), 'AdminService must support companyAccess filtering/assignment');
  assert.ok(userControlSrc.includes('rehab.staff.manage') || userControlSrc.includes('rehab.permissions.manage'));
  assert.ok(accountsDashSrc.includes('rehab.staff.manage'), 'AccountsDashboard must gate Rehab staff tab strictly on rehab.staff.manage');
  console.log('[PASS] 3. Scoped Rehab staff governance verified (Leadership + delegated Accounts only).');

  // -------------------------------------------------------------------------
  // 4. Operator SoD & Commercial Isolation Scan
  // -------------------------------------------------------------------------
  const operatorDir = path.join(ROOT, 'src/components/rehab/operator');
  const operatorFiles = [
    'src/services/rehabOperatorService.ts',
    ...fs.readdirSync(operatorDir).map((f) => path.join('src/components/rehab/operator', f)),
  ].filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));

  const forbiddenOperatorTokens = [
    'rehab_customers',
    'rehab_sales_orders',
    'rehab_quotations',
    'rehab_customer_enquiries',
    'rehab_customer_tickets',
    'rehab_dispatch_waybills',
    'rehab_purchase_requisitions',
    'rehab_intercompany_requisitions',
    'rehab_qc_release_batch',
    'rehab_accept_finished_batch',
    'unit_cost',
    'unit_selling_price',
    'selling_price',
  ];

  for (const rel of operatorFiles) {
    const src = read(rel)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const token of forbiddenOperatorTokens) {
      assert.ok(
        !src.includes(token),
        `SoD VIOLATION: Operator module file ${rel} references restricted commercial/pricing/QC-release token "${token}"`
      );
    }
  }
  console.log(`[PASS] 4. Operator commercial, pricing, supplier-cost & QC-release SoD isolation verified across ${operatorFiles.length} floor files.`);

  // -------------------------------------------------------------------------
  // 5. Handover Discrepancy (250 / 250 / 245 / 5kg) & QC Hold Fixture Checks
  // -------------------------------------------------------------------------
  const hnd1042 = DEMO_HANDOVER_REQUESTS.find((r) => r.requested_qty === 250 && r.issued_qty === 250);
  assert.ok(hnd1042, 'Missing 250kg requested / 250kg issued handover fixture');
  assert.equal(hnd1042.acknowledged_qty, 245, 'Expected operator acknowledged_qty = 245kg');
  assert.equal(hnd1042.status, 'discrepancy_flagged');

  const disc001 = DEMO_HANDOVER_DISCREPANCIES.find((d) => d.handover_request_id === hnd1042.id);
  assert.ok(disc001, 'Missing handover discrepancy record linked to HND-1042');
  assert.equal(disc001.discrepancy_qty, 5, 'Expected 5kg discrepancy (250 issued - 245 acknowledged)');
  assert.equal(disc001.status, 'open');

  const batchStatuses = new Set(DEMO_FINISHED_BATCHES.map((b) => b.stock_status));
  for (const requiredStatus of ['qc_hold', 'available', 'accepted', 'quarantined'] as const) {
    assert.ok(batchStatuses.has(requiredStatus), `Missing batch fixture with stock_status="${requiredStatus}"`);
  }
  console.log('[PASS] 5. Handover 250/250/245/5kg discrepancy workflow & QC HOLD batch lifecycle fixtures verified.');

  // -------------------------------------------------------------------------
  // 6. Inventory Services Fail-Closed & Zero LocalStorage Persistence Checks
  // -------------------------------------------------------------------------
  const unifiedSrc = read('src/services/unifiedInventoryService.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const rehabGlobalSrc = read('src/services/rehabGlobalService.ts')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

  assert.ok(!unifiedSrc.includes('localStorage'), 'UnifiedInventoryService must have zero localStorage persistence');
  assert.ok(!rehabGlobalSrc.includes('Math.max(0,'), 'RehabGlobalService must never clamp stock via Math.max(0, ...)');
  assert.ok(unifiedSrc.includes("rpc('transfer_rehab_paint_to_davejoe'"));
  assert.ok(rehabGlobalSrc.includes("rpc('transfer_rehab_paint_to_davejoe'"));

  const transferResult = await UnifiedInventoryService.transferRehabPaintToDavejoe({
    rehabProductId: 'demo-item',
    quantity: 5,
  });
  assert.equal(transferResult.success, false, 'transferRehabPaintToDavejoe must fail closed when unconfigured');
  assert.ok(Boolean(transferResult.error), 'transferRehabPaintToDavejoe must surface descriptive error');

  const saleResult = await UnifiedInventoryService.recordSale({
    itemId: 'demo-item',
    quantity: 2,
    unitPrice: 1000,
    customerName: 'Test Customer',
    paymentMethod: 'transfer',
  });
  assert.equal(saleResult.success, false, 'recordSale must fail closed when unconfigured');

  let rejectedDirectMutation = false;
  try {
    await RehabGlobalService.recordStockMovement({
      productId: 'demo-prod',
      movementType: 'third_party_sale',
      quantity: 3,
    });
  } catch {
    rejectedDirectMutation = true;
  }
  assert.ok(rejectedDirectMutation, 'RehabGlobalService.recordStockMovement must fail closed / reject direct stock bypasses');
  console.log('[PASS] 6. Inventory RPC fail-closed error handling & zero localStorage/clamp remediation verified.');

  // -------------------------------------------------------------------------
  // 7. SQL Migration Static Security Invariants
  // -------------------------------------------------------------------------
  const mig1 = read('supabase/migrations/20261210000001_rehab_security_remediation_and_roles.sql');
  const mig2 = read('supabase/migrations/20261210000002_rehab_factory_domain_schema_and_rpcs.sql');

  for (const [label, sql] of [
    ['Migration 1 (Security & Roles)', mig1],
    ['Migration 2 (Domain & RPCs)', mig2],
  ] as const) {
    const executable = sql
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n');

    assert.ok(sql.includes('BEGIN;') && sql.includes('COMMIT;'), `${label} must be wrapped in BEGIN/COMMIT`);
    assert.ok(!/CREATE POLICY[\s\S]{0,400}USING\s*\(\s*true\s*\)/i.test(executable), `${label} must not create USING (true) policies`);
    assert.ok(!/CREATE POLICY[\s\S]{0,400}WITH CHECK\s*\(\s*true\s*\)/i.test(executable), `${label} must not create WITH CHECK (true) policies`);
    assert.ok(executable.includes('SET search_path = public, pg_temp'), `${label} SECURITY DEFINER functions must pin search_path`);
  }

  // Ledger immutability & stock constraints in Mig 1
  assert.ok(mig1.includes('trg_rehab_stock_movements_immutable'));
  assert.ok(mig1.includes('trg_inventory_transactions_immutable'));
  assert.ok(mig1.includes('CHECK (current_stock >= 0)'));
  assert.ok(mig1.includes('inventory_idempotency_keys'));
  assert.ok(mig1.includes('rehab.qc.inspect') && mig1.includes('rehab.qc.release'));

  // Domain tables, operator view, private buckets & 9 RPCs in Mig 2
  assert.ok(mig2.includes('rehab_operator_job_bom_view'));
  for (const bucket of ['rehab-qc-evidence', 'rehab-waybills', 'rehab-cs-attachments', 'rehab-machine-logs']) {
    assert.ok(mig2.includes(`'${bucket}'`), `Missing private storage bucket ${bucket}`);
  }
  for (const rpc of [
    'rehab_receive_raw_material',
    'rehab_request_material_handover',
    'rehab_issue_material_handover',
    'rehab_acknowledge_material_handover',
    'rehab_update_job_stage',
    'rehab_submit_batch_output_qc_hold',
    'rehab_qc_release_batch',
    'rehab_accept_finished_batch',
    'rehab_approve_purchase_requisition',
  ]) {
    assert.ok(mig2.includes(`CREATE OR REPLACE FUNCTION public.${rpc}`), `Missing RPC ${rpc} in Migration 2`);
  }
  console.log('[PASS] 7. Rehab SQL migrations pass transactional, RLS, ledger immutability, SoD, bucket & RPC checks.');

  console.log('\n=== ALL REHAB GLOBAL SECURITY & WORKFLOW VERIFICATION CHECKS PASSED ===\n');
}

main().catch((err) => {
  console.error('\n[FAIL] Rehab verification suite failed:', err);
  process.exit(1);
});
