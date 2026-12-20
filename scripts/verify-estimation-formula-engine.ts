import { evaluateFormula, parseFormulaDefinition } from '../src/services/estimationFormulaEngine';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function expectThrows(fn: () => unknown, includes: string): void {
  try {
    fn();
  } catch (error) {
    assert(String(error).includes(includes), `Expected error containing "${includes}", got "${String(error)}"`);
    return;
  }
  throw new Error(`Expected an error containing "${includes}".`);
}

const paintCoverageFormula = parseFormulaDefinition(JSON.stringify({
  op: 'divide',
  args: [
    { op: 'multiply', args: [{ op: 'input', key: 'area_m2' }, { op: 'input', key: 'coats' }] },
    { op: 'input', key: 'coverage_m2_per_litre' },
  ],
}));
const paint = evaluateFormula(paintCoverageFormula, {
  area_m2: 120,
  coats: 2,
  coverage_m2_per_litre: 10,
});
assert(paint.value === 24, 'Painting demonstration formula should return 24 litres.');
assert(paint.trace.length >= 4, 'Formula evaluation should return a trace.');

const wastage = evaluateFormula({
  op: 'multiply',
  args: [
    { op: 'input', key: 'base_quantity' },
    { op: 'add', args: [{ op: 'const', value: 1 }, { op: 'input', key: 'wastage_rate' }] },
  ],
}, { base_quantity: 50, wastage_rate: 0.1 });
assert(typeof wastage.value === 'number' && Math.abs(wastage.value - 55) < 1e-9, 'Wastage calculation should return 55 within numeric tolerance.');

const siteRule = evaluateFormula({
  op: 'if',
  condition: { op: 'gt', left: { op: 'input', key: 'dampness_score' }, right: { op: 'const', value: 3 } },
  then: { op: 'const', value: 'inspection_required' },
  else: { op: 'const', value: 'standard_preparation' },
}, { dampness_score: 4 });
assert(siteRule.value === 'inspection_required', 'Site-condition decision rule should return the correct branch.');

expectThrows(() => evaluateFormula({ op: 'divide', args: [{ op: 'const', value: 1 }, { op: 'const', value: 0 }] }, {}), 'Division by zero');
expectThrows(() => evaluateFormula({ op: 'multiply', args: [{ op: 'input', key: 'missing' }, { op: 'const', value: 2 }] }, {}), 'Missing formula input');
expectThrows(() => parseFormulaDefinition('{broken-json'), 'valid JSON');
expectThrows(() => evaluateFormula({ op: 'eval', code: 'dangerous' }, {}), 'Unsupported formula operator');

console.log('Estimation formula engine verification passed.');
