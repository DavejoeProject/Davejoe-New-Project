import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261220150000_estimation_work_packages_measurements.sql', import.meta.url),
  'utf8',
);

const scopeAclMigration = readFileSync(
  new URL('../supabase/migrations/20261220180000_estimation_scope_helper_rpc_hardening.sql', import.meta.url),
  'utf8',
);

const serviceCatalogMigration = readFileSync(
  new URL('../supabase/migrations/20261220190000_estimation_v4_service_catalog_seed.sql', import.meta.url),
  'utf8',
);

const calculatorMigration = readFileSync(
  new URL('../supabase/migrations/20261220200000_estimation_service_calculator_studio.sql', import.meta.url),
  'utf8',
);


const estimationPolicyCleanupMigration = readFileSync(
  new URL('../supabase/migrations/20261220210000_estimation_rls_policy_performance_cleanup.sql', import.meta.url),
  'utf8',
);


function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const requiredContracts = [
  ['work package hierarchy', /create table if not exists public\.estimation_work_packages/i],
  ['drawing page records', /create table if not exists public\.estimation_drawing_sheets/i],
  ['measurement records', /create table if not exists public\.estimation_measurements/i],
  ['same-estimate parent constraint', /foreign key \(parent_work_package_id,company_id,estimate_id\)/i],
  ['same-estimate drawing constraint', /foreign key \(drawing_sheet_id,company_id,estimate_id\)/i],
  ['gross and excluded quantities', /gross_quantity numeric[\s\S]*excluded_quantity numeric/i],
  ['generated net quantity', /net_quantity numeric[\s\S]*generated always as \(gross_quantity - excluded_quantity\)/i],
  ['repeat-aware total quantity', /total_quantity numeric[\s\S]*generated always as \(\(gross_quantity - excluded_quantity\) \* repeat_count\)/i],
  ['per-page drawing calibration', /scale_m_per_px numeric[\s\S]*generated always as/i],
  ['drawing trace provenance', /source_kind <> 'drawing_trace'[\s\S]*drawing_sheet_id is not null[\s\S]*measurement_geometry/i],
  ['drawing trace calibration match', /Drawing trace must use the current calibration recorded for its exact drawing page/i],
  ['null-safe workflow guard', /coalesce\(current_setting\('app\.estimation_workflow',true\),'false'\)/i],
  ['company-scoped RLS', /alter table public\.estimation_measurements enable row level security/i],
  ['scope edit lock', /estimation_can_edit_scope[\s\S]*workflow_stage in \('draft','technical_review'\)/i],
  ['preserve rejected estimate state', /when status = 'rejected' then 'rejected'/i],
  ['preserve void estimate state', /when status = 'void' then 'void'/i],
  ['technical verification gate', /estimation_mark_technical_verified/i],
  ['commercial approval requires technical verification', /workflow_stage='technical_verified'/i],
  ['separate quote release', /estimation_release_quotation/i],
  ['released customer stage', /'released_to_client'/i],
];

for (const [label, pattern] of requiredContracts as [string, RegExp][]) {
  assert(pattern.test(migration), 'Missing V4 parity contract: ' + label);
}

const requiredRpcAclStatements = [
  'revoke all on function public.estimation_submit_formula_version(uuid) from public, anon;',
  'revoke all on function public.estimation_approve_formula_version(uuid,text) from public, anon;',
  'revoke all on function public.estimation_submit_knowledge_version(uuid) from public, anon;',
  'revoke all on function public.estimation_approve_knowledge_version(uuid,text) from public, anon;',
  'revoke all on function public.estimation_submit_estimate(uuid) from public, anon;',
  'revoke all on function public.estimation_approve_estimate(uuid,text) from public, anon;',
  'revoke all on function public.estimation_run_formula_test(uuid,text,jsonb,numeric,numeric) from public, anon;',
  'revoke all on function public.estimation_create_estimate(uuid,jsonb,text,text) from public, anon;',
];

for (const statement of requiredRpcAclStatements) {
  assert(migration.toLowerCase().includes(statement.toLowerCase()), 'Missing estimation RPC ACL hardening: ' + statement);
}

assert(
  scopeAclMigration.toLowerCase().includes('revoke all on function public.estimation_can_edit_scope(uuid,uuid) from public, anon;'),
  'Anonymous execution must be revoked from the internal estimation scope-edit helper.',
);


const requiredV4ServiceCodes = [
  "SVC-WALL-SCREEDING-PUTTY",
  "SVC-MARBLE-EFFECT",
  "SVC-TRAVERTINO",
  "SVC-SAVANNA",
  "SVC-ROYAL-PALACE",
  "SVC-VELVET-VELVETO",
  "SVC-PATTERN-PAINTING-MURALS",
  "SVC-DRYWALL-GYPSUM-PARTITIONS",
  "SVC-SUSPENDED-GRID-TILE-CEILING",
  "SVC-WALLPAPER-PATTERNED-ROLLS",
  "SVC-UV-MARBLE-PVC-CLADDING",
  "SVC-WPC-FLUTED-CLADDING",
  "SVC-MDF-HDF-CLADDING",
  "SVC-3D-DECORATIVE-PANELS",
  "SVC-STONE-PORCELAIN-MARBLE-SLABS",
  "SVC-ACP-CLADDING",
  "SVC-EPOXY-FLOORING",
  "SVC-3D-EPOXY-FLOORING",
  "SVC-STAMPED-CONCRETE",
  "SVC-FLOOR-WALL-TILING",
  "SVC-SPC-CLICK-FLOORING",
  "SVC-VINYL-PLANK-TILE",
  "SVC-LAMINATE-FLOORING",
  "SVC-SHEET-VINYL-FLOORING",
  "SVC-UPHOLSTERY-PADDED-PANELS",
  "SVC-DOOR-INSTALLATION",
  "SVC-EXTERIOR-WEATHER-SHIELD-PAINTING"
];
const requiredV4ServiceGroups = [
  "CAT-PAINTING",
  "CAT-FURNITURE-WOODWORK",
  "CAT-POP-CEILINGS",
  "CAT-SURFACE-PREPARATION",
  "CAT-SPECIAL-EFFECTS",
  "CAT-CEILINGS-PARTITIONS",
  "CAT-WALL-COVERINGS",
  "CAT-WALL-CLADDING",
  "CAT-FLOORING",
  "CAT-FURNITURE-UPHOLSTERY",
  "CAT-JOINERY"
];
for (const code of requiredV4ServiceCodes) {
  assert(serviceCatalogMigration.includes(code), 'Missing V4 service template: ' + code);
}
for (const code of requiredV4ServiceGroups) {
  assert(serviceCatalogMigration.includes(code), 'Missing V4 service category: ' + code);
}
assert(serviceCatalogMigration.includes("c.slug = 'davejoe-interiors'"), 'Service seed must target the canonical Davejoe company record.');
assert(
  ![
    'insert into public.estimation_formulas',
    'insert into public.estimation_formula_versions',
    'insert into public.estimation_knowledge_versions',
    'insert into public.estimation_catalog_prices',
  ].some((statement) => serviceCatalogMigration.toLowerCase().includes(statement)),
  'The service catalogue seed must not invent formulas, approved technical knowledge, or prices.',
);

const protectedEstimationTables = [
  "estimation_approval_events",
  "estimation_catalog_items",
  "estimation_catalog_prices",
  "estimation_drawing_sheets",
  "estimation_estimate_costs",
  "estimation_estimates",
  "estimation_formula_test_cases",
  "estimation_formula_test_runs",
  "estimation_formula_versions",
  "estimation_formulas",
  "estimation_knowledge_items",
  "estimation_knowledge_versions",
  "estimation_measurements",
  "estimation_services",
  "estimation_work_packages"
];
for (const tableName of protectedEstimationTables) {
  assert(
    serviceCatalogMigration.toLowerCase().includes('revoke all on table public.' + tableName + ' from public, anon;'),
    'Anonymous table privileges must be revoked for ' + tableName,
  );
}

const requiredCalculatorContracts = [
  ['calculator identity table', 'create table if not exists public.estimation_calculators'],
  ['versioned calculator definitions', 'create table if not exists public.estimation_calculator_versions'],
  ['calculator test run history', 'create table if not exists public.estimation_calculator_test_runs'],
  ['shared input schema', 'input_schema jsonb not null default'],
  ['multiple output definitions', 'outputs jsonb not null default'],
  ['server-side multi-output execution', 'create or replace function public.estimation_run_calculator_test'],
  ['production submission workflow', 'create or replace function public.estimation_submit_calculator_version'],
  ['management approval workflow', 'create or replace function public.estimation_approve_calculator_version'],
  ['recursive AST validator', 'create or replace function public.estimation_validate_formula_tree'],
  ['draft-only calculator version inserts', "new.status <> 'draft'"],
  ['submission-only workflow transition', "current_setting('app.estimation_submission',true) = 'true'"],
  ['approval-only workflow transition', "current_setting('app.estimation_approval',true) = 'true'"],
  ['technical evidence gate', 'Production calculator versions require technical evidence references'],
  ['passing full-output test gate', 'A production calculator needs at least one passing full-output sandbox test'],
  ['non-negative output quantity', 'Calculator output % cannot be negative'],
  ['anonymous calculator test RPC revoked', 'revoke all on function public.estimation_run_calculator_test(uuid,text,jsonb,jsonb,numeric) from public, anon;'],
  ['anonymous calculator submission RPC revoked', 'revoke all on function public.estimation_submit_calculator_version(uuid) from public, anon;'],
  ['anonymous calculator approval RPC revoked', 'revoke all on function public.estimation_approve_calculator_version(uuid,text) from public, anon;'],
  ['calculator profile seed', "'CALC-' || s.service_code"],
  ['canonical Davejoe profile seed', "slug='davejoe-interiors'"],
  ['calculator seed is idempotent', 'on conflict(company_id,calculator_code) do nothing'],
];

for (const [label, statement] of requiredCalculatorContracts) {
  assert(calculatorMigration.toLowerCase().includes(statement.toLowerCase()), 'Missing calculator contract: ' + label);
}

const protectedCalculatorTables = [
  'estimation_calculators',
  'estimation_calculator_versions',
  'estimation_calculator_test_runs',
];
for (const tableName of protectedCalculatorTables) {
  assert(
    calculatorMigration.toLowerCase().includes('revoke all on table public.' + tableName + ' from public, anon;'),
    'Anonymous table privileges must be revoked for ' + tableName,
  );
}

assert(
  calculatorMigration.includes("public.auth_has_permission('estimation.test')")
    && calculatorMigration.includes("public.auth_has_permission('estimation.submit')")
    && calculatorMigration.includes("public.auth_has_permission('estimation.approve')"),
  'Calculator test, submit and approval workflows must enforce their dedicated permissions.',
);
assert(
  !calculatorMigration.toLowerCase().includes('insert into public.estimation_catalog_prices'),
  'Calculator profile seeding must not invent or insert commercial prices.',
);

const policyCleanupTables = [
  'estimation_services',
  'estimation_catalog_items',
  'estimation_catalog_prices',
  'estimation_knowledge_items',
  'estimation_knowledge_versions',
  'estimation_formulas',
  'estimation_formula_versions',
  'estimation_formula_test_cases',
];
for (const tableName of policyCleanupTables) {
  const lower = estimationPolicyCleanupMigration.toLowerCase();
  assert(lower.includes('drop policy if exists ' + tableName + '_manage on public.' + tableName),
    'Overlapping manage policy must be removed for ' + tableName);
  for (const action of ['insert','update','delete']) {
    assert(lower.includes('create policy ' + tableName + '_' + action + ' on public.' + tableName),
      'Dedicated ' + action + ' policy is missing for ' + tableName);
  }
  assert(!lower.includes('for all to authenticated'),
    'Policy cleanup must not reintroduce broad FOR ALL policies.');
}

console.log('Estimation work-package and measurement contract verification passed.');
