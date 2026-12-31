import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261231090000_estimation_production_takeoff_engine.sql', import.meta.url),
  'utf8',
);
const moduleSource = readFileSync(
  new URL('../src/components/estimation/EstimationModule.tsx', import.meta.url),
  'utf8',
);
const calculatorStudio = readFileSync(
  new URL('../src/components/estimation/EstimationCalculatorStudio.tsx', import.meta.url),
  'utf8',
);
const handover = readFileSync(
  new URL('../docs/ESTIMATION_PRODUCTION_TAKEOFF.md', import.meta.url),
  'utf8',
);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const requiredDatabaseContracts: Array<[string, RegExp]> = [
  ['immutable take-off run table', /create table if not exists public\.estimation_takeoff_runs/i],
  ['per-measurement output snapshots', /create table if not exists public\.estimation_takeoff_items/i],
  ['consolidated BOQ table', /create table if not exists public\.estimation_takeoff_boq_lines/i],
  ['estimate ownership foreign key', /foreign key \(estimate_id,company_id\)[\s\S]*references public\.estimation_estimates\(id,company_id\)/i],
  ['measurement ownership foreign key', /foreign key \(measurement_id,company_id,estimate_id\)[\s\S]*references public\.estimation_measurements\(id,company_id,estimate_id\)/i],
  ['calculator version ownership foreign key', /foreign key \(calculator_version_id,company_id\)[\s\S]*references public\.estimation_calculator_versions\(id,company_id\)/i],
  ['take-off item calculator is service and company scoped', /foreign key \(calculator_id,company_id,service_id\)[\s\S]*references public\.estimation_calculators\(id,company_id,service_id\)/i],
  ['measurement selects its calculator with company and service scope', /foreign key \(calculator_id, company_id, service_id\)[\s\S]*references public\.estimation_calculators\(id, company_id, service_id\)/i],
  ['legacy measurement backfill requires one unambiguous active calculator', /select count\(\*[\s\S]*\)=1/i],
  ['legacy measurement backfill follows existing editable scope policy', /e\.status in \('draft','pending_approval','rejected'\)[\s\S]*e\.workflow_stage in \('draft','technical_review'\)/i],
  ['take-off uses the selected measurement calculator', /m\.calculator_id[\s\S]*c\.id=m\.calculator_id[\s\S]*c\.service_id=m\.service_id/i],
  ['take-off refuses measurements without a selected calculator', /m\.calculator_id is null[\s\S]*Every measured work item must select a calculator/i],
  ['company-scoped SELECT RLS', /create policy estimation_takeoff_runs_select[\s\S]*auth_has_company_id_access\(company_id\)[\s\S]*auth_has_permission\('estimation\.view'\)/i],
  ['direct table writes revoked', /revoke all on table public\.estimation_takeoff_runs from public, anon, authenticated/i],
  ['read-only client table grants', /grant select on public\.estimation_takeoff_runs to authenticated/i],
  ['security definer RPC', /create or replace function public\.estimation_generate_project_takeoff[\s\S]*security definer/i],
  ['fixed security search path', /create or replace function public\.estimation_generate_project_takeoff[\s\S]*set search_path = public, pg_temp/i],
  ['authentication and create permission', /auth\.uid\(\)[\s\S]*auth_has_permission\('estimation\.create'\)/i],
  ['company access check', /auth_has_company_id_access\(v_company_id\)/i],
  ['estimate row lock', /from public\.estimation_estimates e[\s\S]*where e\.id=p_estimate_id[\s\S]*for update/i],
  ['demo estimate blocked', /if v_estimate_demo_only then[\s\S]*Demonstration-only estimates cannot generate/i],
  ['approved non-demo calculator required', /calculator_version_status <> 'approved'[\s\S]*calculator_demo_only is distinct from false/i],
  ['calculator evidence required', /jsonb_array_length\(v_measurement\.evidence_refs\)=0/i],
  ['measurement quantity binding', /when 'measurement\.total_quantity' then v_value := to_jsonb\(v_measurement\.total_quantity\)/i],
  ['custom measurement input binding', /measurement\.calculation_inputs\./i],
  ['unit mismatch blocked', /Unit mismatch for service/i],
  ['formula AST validation', /estimation_validate_formula_tree\(v_output->'formula',0\)/i],
  ['server-side formula evaluation', /estimation_eval_formula_node\(v_output->'formula',v_inputs,0\)/i],
  ['negative and non-finite results blocked', /v_quantity::text in \('NaN','Infinity','-Infinity'\)[\s\S]*v_quantity < 0/i],
  ['catalogue company and activity check', /ci\.id=v_catalog_item_id and ci\.company_id=v_company_id and ci\.is_active=true/i],
  ['catalogue unit compatibility', /Calculator output "%" unit does not match its catalogue item unit/i],
  ['active approved technical knowledge required', /kv\.status='approved'[\s\S]*kv\.demo_only=false[\s\S]*ki\.is_active=true/i],
  ['whole-run failure on invalid measurement', /if v_processed_measurements <> v_expected_measurements then[\s\S]*raise exception/i],
  ['idempotency key unique', /unique \(company_id,estimate_id,request_key\)/i],
  ['transactional building-to-completed transition', /set_config\('app\.estimation_takeoff_build','true',true\)[\s\S]*status='completed'/i],
  ['append-only snapshot guard', /Generated take-off snapshots are immutable/i],
  ['RPC execution restricted to authenticated', /revoke all on function public\.estimation_generate_project_takeoff\(uuid,uuid\) from public, anon/i],
  ['RPC explicitly granted to authenticated', /grant execute on function public\.estimation_generate_project_takeoff\(uuid,uuid\) to authenticated/i],
  ['calculator configuration size guards', /octet_length\(new\.input_schema::text\)>65536[\s\S]*octet_length\(new\.outputs::text\)>262144[\s\S]*octet_length\(new\.evidence_refs::text\)>16384/i],
  ['calculator evidence references must be typed strings', /Calculator evidence references must be non-empty strings/i],
  ['calculator minimum must be numeric', /Minimum for calculator input % must be numeric/i],
  ['calculator maximum must be numeric', /Maximum for calculator input % must be numeric/i],
  ['input-schema and output size trigger', /create trigger estimation_calculator_input_schema_guard[\s\S]*before insert or update of input_schema, outputs, evidence_refs/i],
  ['source allowlist enforced', /Unsupported calculator measurement source/i],
  ['measurement calculator assignment is validated at write time', /create trigger estimation_measurements_calculator_guard[\s\S]*before insert or update of calculator_id, service_id, company_id/i],
  ['measurement calculator must be active and same-service', /Selected calculator must be active and belong to the same company and service/i],
  ['measurement trigger is not directly exposed', /revoke all on function public\.estimation_guard_measurement_calculator\(\) from public, anon, authenticated/i],
];

for (const [label, pattern] of requiredDatabaseContracts) {
  assert(pattern.test(migration), 'Missing production take-off database contract: ' + label);
}

const requiredUiContracts = [
  ['measurement calculator input state', "const [measurementCalculationInputs, setMeasurementCalculationInputs]"],
  ['measurement input persistence', 'calculation_inputs: calculationInputs'],
  ['calculator profile loaded into measurement form', "supabase.from('estimation_calculators').select('id,company_id,service_id,calculator_code,name,calculator_type,is_active,active_version_id')"],
  ['measurement saves selected calculator profile', 'calculator_id: measurementCalculatorId'],
  ['measurement shows work method selector', 'Calculator / work method'],
  ['editable measurement can reassign work method', 'assignMeasurementCalculator'],
  ['work-method assignment updates calculator id', '.update({ calculator_id: calculatorId })'],
  ['project take-off RPC call', "supabase.rpc('estimation_generate_project_takeoff'"],
  ['take-off request key persists across retries', 'const [takeoffRequestKey, setTakeoffRequestKey]'],
  ['take-off RPC reuses the stored request key', 'p_request_key: requestKey'],
  ['successful take-off clears the request key', "setTakeoffRequestKey('')"],
  ['generated BOQ query', "supabase.from('estimation_takeoff_boq_lines')"],
  ['generated BOQ presentation', 'Generated project BOQ'],
  ['take-off action permission gate', 'canGenerateTakeoff'],
];
for (const [label, fragment] of requiredUiContracts) {
  assert(moduleSource.includes(fragment), 'Missing production take-off UI contract: ' + label);
}

assert(
  calculatorStudio.includes('measurement.total_quantity')
    && calculatorStudio.includes('measurement.calculation_inputs.<key>'),
  'Calculator Studio must document supported measurement input bindings.',
);

assert(
  calculatorStudio.includes('Archive profile')
    && calculatorStudio.includes('Activate profile')
    && calculatorStudio.includes(".eq('company_id', companyId)"),
  'Calculator profile archive/reactivation must be company-scoped in Calculator Studio.',
);

assert(
  handover.includes('The full run executes in one database transaction')
    && handover.includes('No automatic unit conversion')
    && handover.includes('Not included in this slice'),
  'Production take-off handover must document transaction, unit and scope boundaries.',
);

console.log('Production Estimation take-off contract verification passed.');
