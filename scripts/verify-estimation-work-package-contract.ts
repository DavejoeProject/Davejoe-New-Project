import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261220150000_estimation_work_packages_measurements.sql', import.meta.url),
  'utf8',
);

const scopeAclMigration = readFileSync(
  new URL('../supabase/migrations/20261220180000_estimation_scope_helper_rpc_hardening.sql', import.meta.url),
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

console.log('Estimation work-package and measurement contract verification passed.');
