import { evaluateFormula } from '../src/services/estimationFormulaEngine';
import { getCalculatorStarterTemplate, listCalculatorStarterTemplates } from '../src/components/estimation/calculatorStarterTemplates';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function inputKeys(node: unknown, keys = new Set<string>()): Set<string> {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return keys;
  const record = node as Record<string, unknown>;
  if (record.op === 'input' && typeof record.key === 'string') keys.add(record.key);
  for (const value of Object.values(record)) {
    if (Array.isArray(value)) value.forEach((child) => inputKeys(child, keys));
    else if (value && typeof value === 'object') inputKeys(value, keys);
  }
  return keys;
}

const templates = listCalculatorStarterTemplates();
assert(templates.length >= 16, 'Expected at least 16 painting, preparation and ceiling starter templates.');

const expectedCodes = [
  'CALC-CAT-PAINTING',
  'CALC-CAT-PAINTING-CEILING-EMULSION',
  'CALC-SVC-EXTERIOR-WEATHER-SHIELD-PAINTING',
  'CALC-CAT-PAINTING-WOOD-DOORS',
  'CALC-CAT-PAINTING-METAL',
  'CALC-SVC-PATTERN-PAINTING-MURALS',
  'CALC-SVC-MARBLE-EFFECT',
  'CALC-SVC-TRAVERTINO',
  'CALC-SVC-SAVANNA',
  'CALC-SVC-ROYAL-PALACE',
  'CALC-SVC-VELVET-VELVETO',
  'CALC-SVC-WALL-SCREEDING-PUTTY',
  'CALC-CAT-POP-CEILINGS',
  'CALC-CAT-POP-CEILINGS-FEATURE',
  'CALC-CAT-POP-CEILINGS-CORNICE',
  'CALC-CAT-POP-CEILINGS-GYPSUM-BOARD',
  'CALC-SVC-DRYWALL-GYPSUM-PARTITIONS',
  'CALC-SVC-SUSPENDED-GRID-TILE-CEILING',
];

for (const code of expectedCodes) {
  const template = getCalculatorStarterTemplate(code);
  assert(template, 'Missing starter calculator: ' + code);
}

for (const summary of templates) {
  const template = getCalculatorStarterTemplate(summary.calculatorCode);
  assert(template, 'Template lookup failed: ' + summary.calculatorCode);
  assert(template.outputs.length > 0 && template.outputs.length <= 100, 'Invalid output count: ' + summary.calculatorCode);
  assert(template.inputSchema.length > 0 && template.inputSchema.length <= 100, 'Invalid input count: ' + summary.calculatorCode);
  assert(template.technicalNote.toLowerCase().includes('approved'), 'Technical approval boundary missing: ' + summary.calculatorCode);
  assert(template.sampleName.toLowerCase().includes('illustrative'), 'Sandbox fixture must be labelled illustrative: ' + summary.calculatorCode);

  const schemaKeys = new Set<string>();
  for (const field of template.inputSchema) {
    assert(typeof field.key === 'string' && field.key.length > 0, 'Invalid input key: ' + summary.calculatorCode);
    assert(field.type === 'number' && field.required === true, 'Starter fields must be explicit required numeric inputs: ' + summary.calculatorCode);
    assert(!('default' in field), 'Technical rates must not be silently defaulted: ' + summary.calculatorCode + '/' + field.key);
    assert(!schemaKeys.has(field.key), 'Duplicate input key: ' + summary.calculatorCode + '/' + field.key);
    schemaKeys.add(field.key);
    if (field.source === 'measurement.total_quantity') {
      assert(['m²','m'].includes(String(field.unit)), 'Measured quantity unit must be explicit: ' + summary.calculatorCode);
    }
  }

  const outputKeys = new Set<string>();
  const actual: Record<string, number> = {};
  for (const definition of template.outputs) {
    assert(!outputKeys.has(definition.key), 'Duplicate output key: ' + summary.calculatorCode + '/' + definition.key);
    outputKeys.add(definition.key);
    assert(['material','accessory','labour','equipment','consumable','waste'].includes(definition.output_type), 'Unsupported output type: ' + summary.calculatorCode);
    assert(typeof definition.unit === 'string' && definition.unit.length > 0, 'Missing output unit: ' + summary.calculatorCode);
    for (const key of inputKeys(definition.formula)) {
      assert(schemaKeys.has(key), 'Formula references undeclared input ' + key + ' in ' + summary.calculatorCode);
    }
    const evaluated = evaluateFormula(definition.formula, template.sampleInputs).value;
    assert(typeof evaluated === 'number' && Number.isFinite(evaluated) && evaluated >= 0, 'Invalid sandbox output: ' + summary.calculatorCode + '/' + definition.key);
    actual[definition.key] = evaluated;
  }

  const expectedKeys = Object.keys(template.sampleExpectedOutputs);
  assert(expectedKeys.length === outputKeys.size, 'Expected-output fixture must cover every output: ' + summary.calculatorCode);
  for (const key of outputKeys) {
    assert(Object.prototype.hasOwnProperty.call(template.sampleInputs, key) === false, 'Output key must not collide with an input key: ' + summary.calculatorCode + '/' + key);
    const expected = template.sampleExpectedOutputs[key];
    assert(typeof expected === 'number' && Number.isFinite(expected), 'Expected result must be numeric: ' + summary.calculatorCode + '/' + key);
    assert(Math.abs(actual[key] - expected) <= 1e-8, 'Sandbox mismatch ' + summary.calculatorCode + '/' + key + ': ' + actual[key] + ' != ' + expected);
  }
}

console.log('Verified ' + templates.length + ' parameterised painting, preparation and ceiling calculator starters.');
