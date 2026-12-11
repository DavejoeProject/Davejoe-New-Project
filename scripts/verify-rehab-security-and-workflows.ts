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
import {
  RehabQcService,
  deriveQcUiStage,
  validateQcSplitDecision,
} from '../src/services/rehabQcService';
import {
  RehabInventoryCsService,
  computeQuotationTotals,
} from '../src/services/rehabInventoryCsService';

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
  assert.ok(mig2.includes('WITH (security_invoker = true)'), 'rehab_operator_job_bom_view must enforce security_invoker = true');
  assert.ok(mig2.includes('rehab_discrepancies_update'), 'Missing UPDATE RLS policy on rehab_material_handover_discrepancies');
  assert.ok(mig2.includes('rehab_intercompany_update'), 'Missing UPDATE RLS policy on rehab_intercompany_requisitions');
  assert.ok(mig1.includes('employee_code text'), 'Migration 1 must ensure profiles.employee_code column exists');
  assert.ok(mig1.includes('expires_at timestamptz') && mig1.includes('updated_at timestamptz'), 'Migration 1 must align user_permissions columns with auth/admin services');
  assert.ok(
    mig1.includes("DELETE FROM public.user_company_access uca") &&
      mig1.includes("lower(COALESCE(r.slug, '')) = 'client_partner'"),
    'Migration 1 must exclude pure client_partner accounts from general user_company_access'
  );
  assert.ok(
    !mig1.includes("INSERT INTO public.role_permissions") ||
      mig1.includes("NOT IN ('rehab.qc.inspect', 'rehab.qc.release')"),
    'Migration 1 must not auto-grant rehab.qc.inspect or rehab.qc.release via role_permissions'
  );
  assert.ok(
    edgeFnSrc.includes('rehab-global-resources') &&
      edgeFnSrc.includes('davejoe-interiors') &&
      edgeFnSrc.includes('vercelPreviewOriginRegex'),
    'Edge Function must resolve live hyphenated company slugs and support Vercel preview CORS'
  );
  assert.ok(edgeFnSrc.includes('.select("role_id, roles(id, slug)")'), 'Edge Function must select role_id so requesterRoleIds is populated');
  assert.ok(!edgeFnSrc.includes('headers["Access-Control-Allow-Origin"] = "*";'), 'Edge Function must not fall back to wildcard CORS');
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

  // -------------------------------------------------------------------------
  // 8. Phase 4 Migration 3 & Reconciliation Invariants (QC Scoping, Discount Permission, Enquiries & Quotations)
  // -------------------------------------------------------------------------
  const mig3 = read('supabase/migrations/20261210000003_rehab_qc_enquiry_quotation_enhancements.sql');
  const migRec = read('supabase/migrations/20261211000001_reconcile_rehab_companies_qc_and_client_isolation.sql');
  const mig3Executable = mig3
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');

  assert.ok(mig3.includes('BEGIN;') && mig3.includes('COMMIT;'), 'Migration 3 must be wrapped in BEGIN/COMMIT');
  assert.ok(!/CREATE POLICY[\s\S]{0,400}USING\s*\(\s*true\s*\)/i.test(mig3Executable), 'Migration 3 must not create USING (true) policies');
  assert.ok(!/CREATE POLICY[\s\S]{0,400}WITH CHECK\s*\(\s*true\s*\)/i.test(mig3Executable), 'Migration 3 must not create WITH CHECK (true) policies');
  assert.ok(mig3Executable.includes('SET search_path = public, pg_temp'), 'Migration 3 SECURITY DEFINER functions must pin search_path');
  assert.ok(mig3.includes("'rehab.quotations.discount'"), 'Migration 3 must define rehab.quotations.discount permission');
  assert.ok(
    mig3.includes('DELETE FROM public.role_permissions rp') &&
      mig3.includes("lower(r.slug) = 'technical'") &&
      mig3.includes("NOT IN ('rehab.qc.inspect', 'rehab.qc.release')"),
    'Migration 3 must remove blanket Rehab QC/production grants from all roles including technical & management'
  );
  assert.ok(
    migRec.includes('davejoe-interiors') &&
      migRec.includes('rehab-global-resources') &&
      migRec.includes("NOTIFY pgrst, 'reload schema'"),
    'Reconciliation migration must map live hyphenated company slugs and reload schema cache'
  );
  assert.ok(mig3.includes('CREATE OR REPLACE FUNCTION public.rehab_start_qc_inspection'), 'Missing rehab_start_qc_inspection RPC');
  assert.ok(mig3.includes('CREATE OR REPLACE FUNCTION public.rehab_qc_release_batch'), 'Missing updated rehab_qc_release_batch RPC');
  assert.ok(
    mig3.includes('CREATE OR REPLACE FUNCTION public.rehab_accept_finished_batch') && mig3.includes('v_batch.approved_qty'),
    'rehab_accept_finished_batch must credit approved_qty'
  );
  assert.ok(mig3.includes('CREATE OR REPLACE FUNCTION public.rehab_convert_quotation_to_order'), 'Missing rehab_convert_quotation_to_order RPC');
  assert.ok(mig3.includes('trg_guard_rehab_quotation_governance'), 'Missing quotation discount governance trigger');
  assert.ok(mig3.includes('rehab.qc.inspect') && mig3.includes('rehab.qc.release'), 'Migration 3 RLS policies must include QC permissions');
  console.log('[PASS] 8. Phase 4 Migration 3 passes QC permission scoping, split approval, discount trigger & quotation conversion invariants.');

  // -------------------------------------------------------------------------
  // 9. Phase 4 Unit Tests: QC Split/SoD Validation, Quotation Math & Fail-Closed Writes
  // -------------------------------------------------------------------------
  assert.equal(deriveQcUiStage({ stock_status: 'qc_hold' }, { status: 'pending' }), 'awaiting_qc');
  assert.equal(deriveQcUiStage({ stock_status: 'qc_hold' }, { status: 'under_inspection' }), 'under_inspection');
  assert.equal(deriveQcUiStage({ stock_status: 'available' }, { status: 'passed' }), 'qc_approved');
  assert.equal(deriveQcUiStage({ stock_status: 'quarantined' }, { status: 'failed' }), 'qc_rejected');
  assert.equal(deriveQcUiStage({ stock_status: 'quarantined' }, { status: 'rework_required' }), 'rework_required');

  const validPartial = validateQcSplitDecision({
    producedQty: 40,
    decision: 'passed',
    approvedQty: 37,
    rejectedQty: 2,
    reworkQty: 1,
    producedBy: 'operator-1',
    actorId: 'qc-officer-1',
    canRelease: true,
  });
  assert.equal(validPartial.valid, true, 'Valid partial split (37/2/1 of 40) must pass validation');

  const overflowSplit = validateQcSplitDecision({
    producedQty: 40,
    decision: 'passed',
    approvedQty: 38,
    rejectedQty: 2,
    reworkQty: 1,
    producedBy: 'operator-1',
    actorId: 'qc-officer-1',
    canRelease: true,
  });
  assert.equal(overflowSplit.valid, false, 'Split exceeding produced qty must be rejected');

  const invalidFailedApproved = validateQcSplitDecision({
    producedQty: 40,
    decision: 'failed',
    approvedQty: 10,
    rejectedQty: 30,
    reworkQty: 0,
    producedBy: 'operator-1',
    actorId: 'qc-officer-1',
    canRelease: true,
  });
  assert.equal(invalidFailedApproved.valid, false, 'Failed decision with positive approved qty must be rejected');

  const sodViolation = validateQcSplitDecision({
    producedQty: 40,
    decision: 'passed',
    approvedQty: 40,
    rejectedQty: 0,
    reworkQty: 0,
    producedBy: 'user-same',
    actorId: 'user-same',
    canRelease: true,
  });
  assert.equal(sodViolation.valid, false, 'Producer self-releasing batch must fail SoD check');

  const missingPerm = validateQcSplitDecision({
    producedQty: 40,
    decision: 'passed',
    approvedQty: 40,
    rejectedQty: 0,
    reworkQty: 0,
    producedBy: 'operator-1',
    actorId: 'qc-officer-1',
    canRelease: false,
  });
  assert.equal(missingPerm.valid, false, 'Missing rehab.qc.release permission must be rejected');

  const qtNoTax = computeQuotationTotals({
    items: [
      { quantity: 10, unit_price: 45000 },
      { quantity: 5, unit_price: 30000 },
    ],
    discountMode: 'percent',
    discountValue: 10,
    taxRatePct: 0,
    deliveryCharge: 25000,
  });
  assert.equal(qtNoTax.subtotal, 600000);
  assert.equal(qtNoTax.discountAmount, 60000);
  assert.equal(qtNoTax.taxAmount, 0);
  assert.equal(qtNoTax.totalAmount, 565000);

  const qtClampedFixed = computeQuotationTotals({
    items: [{ quantity: 2, unit_price: 10000 }],
    discountMode: 'fixed',
    discountValue: 50000,
    taxRatePct: 7.5,
    deliveryCharge: 5000,
  });
  assert.equal(qtClampedFixed.discountAmount, 20000, 'Fixed discount must clamp to subtotal');
  assert.equal(qtClampedFixed.taxAmount, 0);
  assert.equal(qtClampedFixed.totalAmount, 5000);

  // Fail-closed checks in demo mode
  const demoStartRes = await RehabQcService.startInspection('demo', 'demo-batch-089');
  assert.equal(demoStartRes.success, false);
  assert.equal(demoStartRes.isDemoBlocked, true);

  const demoQcRes = await RehabQcService.submitQcDecision('demo', {
    batchId: 'demo-batch-089',
    producedQty: 40,
    producedBy: 'demo-op-1',
    actorId: 'qc-user',
    canRelease: true,
    decision: 'passed',
    viscosityCheck: 'Pass',
    colorMatchCheck: 'Pass',
    densityCheck: 'Pass',
    approvedQty: 40,
    rejectedQty: 0,
    reworkQty: 0,
  });
  assert.equal(demoQcRes.success, false);
  assert.equal(demoQcRes.isDemoBlocked, true);

  const demoEnqRes = await RehabInventoryCsService.createEnquiry('demo', {
    customerName: 'Demo Prospect',
    channel: 'phone',
    subject: 'Silk White Quote',
  });
  assert.equal(demoEnqRes.success, false);
  assert.equal(demoEnqRes.isDemoBlocked, true);

  const demoQtRes = await RehabInventoryCsService.createQuotation('demo', {
    customerId: 'demo-cust-1',
    items: [{ product_id: 'demo-prod-silk-white', product_name: 'Silk White', quantity: 5, unit_price: 46500, line_total: 232500 }],
    discountMode: 'none',
    discountValue: 0,
    taxRatePct: 0,
    deliveryCharge: 0,
    status: 'draft',
  });
  assert.equal(demoQtRes.success, false);
  assert.equal(demoQtRes.isDemoBlocked, true);

  const demoConvRes = await RehabInventoryCsService.convertQuotationToOrder('demo', { quotationId: 'demo-qt-1' });
  assert.equal(demoConvRes.success, false);
  assert.equal(demoConvRes.isDemoBlocked, true);
  console.log('[PASS] 9. Phase 4 QC split/SoD math, quotation totals, and demo-mode fail-closed writes verified.');

  // -------------------------------------------------------------------------
  // 10. Phase 4 UI Navigation Gating, Route Parity & QC Commercial Isolation
  // -------------------------------------------------------------------------
  const qcServiceSrc = read('src/services/rehabQcService.ts');
  const invCsServiceSrc = read('src/services/rehabInventoryCsService.ts');
  const techDashSrc = read('src/components/technical/TechnicalDashboard.tsx');
  const sidebarSrc = read('src/components/dashboard/Sidebar.tsx');
  const ceoDashSrc = read('src/components/dashboard/CeoDashboard.tsx');
  const commercialViewsSrc = read('src/components/rehab/inventory/InventoryCsCommercialViews.tsx');

  assert.ok(!qcServiceSrc.includes('localStorage'), 'RehabQcService must not use localStorage');
  assert.ok(!invCsServiceSrc.includes('localStorage'), 'RehabInventoryCsService must not use localStorage');
  for (const restrictedToken of ['rehab_customers', 'rehab_quotations', 'rehab_sales_orders', 'unit_selling_price']) {
    assert.ok(!qcServiceSrc.includes(restrictedToken), `RehabQcService must not query commercial token ${restrictedToken}`);
  }
  assert.ok(
    techDashSrc.includes("hasCompanyAccess('rehab_global')") &&
      techDashSrc.includes("hasAnyPermission(['rehab.qc.inspect', 'rehab.qc.release'])") &&
      techDashSrc.includes('RehabFactoryQcModule'),
    'TechnicalDashboard must gate RehabFactoryQcModule on rehab_global + QC permissions'
  );
  assert.ok(
    sidebarSrc.includes("hasCompanyAccess('rehab_global')") &&
      sidebarSrc.includes("hasAnyPermission(['rehab.qc.inspect', 'rehab.qc.release'])") &&
      sidebarSrc.includes("'rehab-qc'"),
    'Sidebar must gate Rehab Factory QC nav link on rehab_global + QC permissions'
  );
  assert.ok(
    ceoDashSrc.includes('RehabFactoryQcModule') && ceoDashSrc.includes('/management/rehab-qc'),
    'CeoDashboard must route and gate RehabFactoryQcModule cleanly'
  );
  assert.ok(
    appSrc.includes('path="/executive/rehab-qc"') && appSrc.includes('path="/management/rehab-qc"'),
    'App.tsx must expose parity /executive/rehab-qc and /management/rehab-qc routes'
  );
  assert.ok(
    commercialViewsSrc.includes("hasPermission('rehab.quotations.discount')"),
    'CommercialCsView must gate quotation discounts on rehab.quotations.discount'
  );
  for (const rel of operatorFiles) {
    assert.ok(!read(rel).includes('rehabQcService'), `Operator file ${rel} must not import rehabQcService`);
  }
  console.log('[PASS] 10. Phase 4 QC navigation gating, route parity, discount governance, and zero commercial leakage verified.');

  console.log('\n=== ALL REHAB GLOBAL SECURITY & WORKFLOW VERIFICATION CHECKS PASSED ===\n');
}

main().catch((err) => {
  console.error('\n[FAIL] Rehab verification suite failed:', err);
  process.exit(1);
});
