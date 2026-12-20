import { readFileSync } from 'node:fs';
import { evaluateFormula, parseFormulaDefinition } from '../src/services/estimationFormulaEngine';

const migration = readFileSync(new URL('../supabase/migrations/20261220160000_estimation_technical_packages_custom_builder.sql', import.meta.url), 'utf8');
const moduleSource = readFileSync(new URL('../src/components/estimation/EstimationTechnicalPackages.tsx', import.meta.url), 'utf8');

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function close(actual: number, expected: number, label: string) {
  assert(Number.isFinite(actual) && Math.abs(actual - expected) <= 0.000001, label + ': expected ' + expected + ', received ' + actual);
}
function testFormula(label: string, ast: unknown, inputs: Record<string, number>, expected: number) {
  const result = evaluateFormula(parseFormulaDefinition(JSON.stringify(ast)), inputs).value;
  assert(typeof result === 'number', label + ': expected numeric result');
  close(result, expected, label);
}

const emulsion = { op:'divide', args:[{ op:'multiply', args:[
  {op:'input',key:'area_m2'}, {op:'input',key:'coats'},
  {op:'add',args:[{op:'const',value:1},{op:'input',key:'waste_rate'}]},
]}, {op:'input',key:'coverage_m2_per_litre'}] };
testFormula('250m2 emulsion two coats at 8m2/L with 10% allowance', emulsion,
  {area_m2:250,coats:2,coverage_m2_per_litre:8,waste_rate:0.1},68.75);
testFormula('250m2 satin two coats at 10m2/L with 10% allowance', emulsion,
  {area_m2:250,coats:2,coverage_m2_per_litre:10,waste_rate:0.1},55);

const readyPutty = {op:'divide',args:[{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'const',value:20}]},{op:'input',key:'coverage_m2_per_20l_pack'}]};
testFormula('100m2 ready putty at 20m2 per 20L',readyPutty,{area_m2:100,coverage_m2_per_20l_pack:20},100);
testFormula('One site mix batch for 60m2',{op:'divide',args:[{op:'input',key:'area_m2'},{op:'input',key:'batch_yield_m2'}]},{area_m2:60,batch_yield_m2:60},1);
testFormula('55m2 screeding at 55m2 per worker day',{op:'divide',args:[{op:'input',key:'area_m2'},{op:'input',key:'productivity_m2_per_day'}]},{area_m2:55,productivity_m2_per_day:55},1);

const fxPack = (pack:number)=>({op:'divide',args:[{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'const',value:pack}]},{op:'input',key:'coverage_m2_per_pack'}]});
testFormula('Limewash 40L per 25m2',fxPack(40),{area_m2:25,coverage_m2_per_pack:25},40);
testFormula('Stucco 10kg per 30m2',fxPack(10),{area_m2:30,coverage_m2_per_pack:30},10);
testFormula('Travertino 20L per 10m2',fxPack(20),{area_m2:10,coverage_m2_per_pack:10},20);
testFormula('Velvet mass scenario 3kg per 12m2',{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'input',key:'kg_per_m2'}]},{area_m2:12,kg_per_m2:0.25},3);
testFormula('Velvet volume scenario remains separate at 3L per 12m2',{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'input',key:'litres_per_m2'}]},{area_m2:12,litres_per_m2:0.25},3);
testFormula('Activity-based painting labour is area times passes over productivity',{op:'divide',args:[{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'input',key:'activity_count'}]},{op:'input',key:'productivity_m2_per_worker_day'}]},{area_m2:250,activity_count:2,productivity_m2_per_worker_day:100},5);
testFormula('Balanced 600mm T-grid positions for 6m by 5m',{op:'multiply',args:[{op:'ceil',arg:{op:'divide',args:[{op:'input',key:'room_length_m'},{op:'input',key:'tile_module_m'}]}},{op:'ceil',arg:{op:'divide',args:[{op:'input',key:'room_width_m'},{op:'input',key:'tile_module_m'}]}}]},{room_length_m:6,room_width_m:5,tile_module_m:0.6},90);
testFormula('Gypsum ceiling developed fascia area',{op:'multiply',args:[{op:'add',args:[{op:'input',key:'measured_ceiling_area_m2'},{op:'input',key:'developed_fascia_area_m2'}]},{op:'input',key:'board_layers'}]},{measured_ceiling_area_m2:30,developed_fascia_area_m2:4.2,board_layers:1},34.2);
testFormula('Drywall board area includes both faces',{op:'multiply',args:[{op:'multiply',args:[{op:'input',key:'wall_length_m'},{op:'input',key:'wall_height_m'}]},{op:'add',args:[{op:'input',key:'layers_side_a'},{op:'input',key:'layers_side_b'}]}]},{wall_length_m:10,wall_height_m:3,layers_side_a:1,layers_side_b:1},60);

let divisionByZeroRejected=false;
try { evaluateFormula(parseFormulaDefinition(JSON.stringify({op:'divide',args:[{op:'const',value:10},{op:'const',value:0}]})),{}); }
catch { divisionByZeroRejected=true; }
assert(divisionByZeroRejected,'Formula engine must reject division by zero.');

const contracts:Array<[string,RegExp]>=[
 ['technical package registry',/create table if not exists public\.estimation_technical_packages/i],
 ['immutable package revisions',/Approved technical package versions are immutable/i],
 ['calculator schema registry',/create table if not exists public\.estimation_service_calculator_schemas/i],
 ['project-held one-off schema constraint',/schema_scope='custom_project_only' and package_id is null[\s\S]*estimate_id is not null and service_id is null/i],
 ['reusable schema service binding',/schema_scope='custom_reusable' and package_id is null/i],
 ['formula and knowledge version links',/formula_version_id uuid[\s\S]*knowledge_version_id uuid/i],
 ['company-scoped package RLS',/alter table public\.estimation_technical_packages enable row level security/i],
 ['calculator schema RLS',/alter table public\.estimation_service_calculator_schemas enable row level security/i],
 ['server-side custom calculator test RPC',/create or replace function public\.estimation_run_custom_calculator_test/i],
 ['exact tested formula and config snapshot',/configuration_snapshot jsonb not null[\s\S]*formula_definition_snapshot jsonb not null/i],
 ['one-off estimate calculation history',/create table if not exists public\.estimation_project_custom_calculations/i],
 ['one-off estimate calculation RPC',/create or replace function public\.estimation_add_project_custom_calculation/i],
 ['approved one-off must be appended to exact estimate',/line_items_snapshot=coalesce\(line_items_snapshot[\s\S]*technical_snapshot=coalesce\(technical_snapshot/i],
 ['technical verification gate',/create or replace function public\.estimation_verify_custom_calculator/i],
 ['management approval gate',/create or replace function public\.estimation_approve_custom_calculator/i],
 ['linked Formula Studio approval',/linked Formula Studio version must be approved/i],
 ['linked technical knowledge approval',/linked technical knowledge version must be approved/i],
 ['package drafts are pending validation',/'draft','pending_validation'/i],
 ['calculator templates are pending validation',/'pending_validation'\)[\s\S]*insert into public\.estimation_service_calculator_schemas/i],
 ['no direct insertion of test results',/grant select on public\.estimation_calculator_schema_test_runs to authenticated/i],
 ['Savanna missing yield is held',/'FX-SAVANNA'[\s\S]*null[\s\S]*rates_pending/i],
 ['Royal Palace missing yield is held',/'FX-ROYAL-PALACE'[\s\S]*null[\s\S]*coverage_pending/i],
 ['T-grid tile count is separate from full layout adapter',/'CE-TGRID-600'[\s\S]*tile_positions[\s\S]*layout_adapter_required_for_full_grid/i],
 ['provisional local paint product references retained',/Plascon Double Velvet[\s\S]*reference_only_unapproved/i],
 ['decorative manufacturer sources remain separate from CEO yields',/Stucco Italiano Grassello[\s\S]*San Deco Travertino/i],
 ['traditional cast POP inactive for new works',/traditional cast POP ceilings are inactive for new work/i],
];
for(const [label,pattern] of contracts) assert(pattern.test(migration),'Missing technical package contract: '+label);
assert(moduleSource.includes('estimation_run_custom_calculator_test'),'Custom builder must use server-side schema test RPC.');
assert(moduleSource.includes('estimation_run_formula_test'),'Reusable schemas must test linked Formula Studio version.');
assert(moduleSource.includes('custom_project_only'),'Custom builder must preserve project-only scope.');
assert(moduleSource.includes('estimation_add_project_custom_calculation'),'Approved one-off calculators must be able to append a traceable calculation to their estimate.');
assert(moduleSource.includes('demo_only:schemaDemoOnly'),'Custom schemas must preserve demonstration-only control.');

console.log('Davejoe technical packages, custom calculator and V4 safety contracts passed.');
