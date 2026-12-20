/**
 * Safe, declarative estimation formula evaluator.
 *
 * Formula configurations are JSON AST documents; they are never executed as
 * JavaScript, SQL, or dynamically compiled code. Keep this module deterministic
 * and side-effect free so the same snapshot can be re-evaluated in tests.
 */

export type FormulaScalar = number | boolean | string | null;

export type FormulaNode =
  | { op: 'const'; value: FormulaScalar }
  | { op: 'input'; key: string }
  | { op: 'add' | 'subtract' | 'multiply' | 'divide' | 'min' | 'max'; args: FormulaNode[] }
  | { op: 'ceil' | 'floor' | 'abs'; arg: FormulaNode }
  | { op: 'round'; arg: FormulaNode; precision?: number }
  | { op: 'if'; condition: FormulaNode; then: FormulaNode; else: FormulaNode }
  | { op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq'; left: FormulaNode; right: FormulaNode };

export type FormulaInputs = Record<string, FormulaScalar | undefined>;

export interface FormulaEvaluation {
  value: FormulaScalar;
  trace: Array<{ path: string; op: string; value: FormulaScalar }>;
}

const MAX_DEPTH = 32;
const MAX_NODES = 1000;

function isFiniteNumber(value: FormulaScalar): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function requireNumber(value: FormulaScalar, op: string): number {
  if (!isFiniteNumber(value)) {
    throw new Error(`Formula operator "${op}" requires numeric operands.`);
  }
  return value;
}

function roundTo(value: number, precision: number): number {
  if (!Number.isInteger(precision) || precision < 0 || precision > 8) {
    throw new Error('Round precision must be an integer between 0 and 8.');
  }
  const factor = 10 ** precision;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function evaluateFormula(
  definition: unknown,
  inputs: FormulaInputs,
): FormulaEvaluation {
  const trace: FormulaEvaluation['trace'] = [];
  let visitedNodes = 0;

  const visit = (candidate: unknown, path: string, depth: number): FormulaScalar => {
    visitedNodes += 1;
    if (visitedNodes > MAX_NODES) throw new Error('Formula exceeds the maximum node count.');
    if (depth > MAX_DEPTH) throw new Error('Formula exceeds the maximum nesting depth.');
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error(`Invalid formula node at ${path}.`);
    }

    const node = candidate as Record<string, unknown>;
    const op = node.op;
    let value: FormulaScalar;

    switch (op) {
      case 'const': {
        const constant = node.value;
        if (
          constant !== null &&
          typeof constant !== 'string' &&
          typeof constant !== 'boolean' &&
          (typeof constant !== 'number' || !Number.isFinite(constant))
        ) {
          throw new Error(`Invalid constant at ${path}.`);
        }
        value = constant as FormulaScalar;
        break;
      }
      case 'input': {
        if (typeof node.key !== 'string' || !node.key.trim()) {
          throw new Error(`Input node at ${path} requires a key.`);
        }
        const input = inputs[node.key];
        if (input === undefined) throw new Error(`Missing formula input: ${node.key}`);
        if (
          input !== null &&
          typeof input !== 'string' &&
          typeof input !== 'boolean' &&
          (typeof input !== 'number' || !Number.isFinite(input))
        ) {
          throw new Error(`Invalid value for formula input: ${node.key}`);
        }
        value = input;
        break;
      }
      case 'add':
      case 'subtract':
      case 'multiply':
      case 'divide':
      case 'min':
      case 'max': {
        if (!Array.isArray(node.args) || node.args.length < (op === 'subtract' || op === 'divide' ? 2 : 1)) {
          throw new Error(`Formula operator "${op}" has an invalid argument list at ${path}.`);
        }
        const numbers = node.args.map((arg, i) =>
          requireNumber(visit(arg, `${path}.args[${i}]`, depth + 1), op),
        );
        if (op === 'add') value = numbers.reduce((sum, n) => sum + n, 0);
        else if (op === 'subtract') value = numbers.slice(1).reduce((result, n) => result - n, numbers[0]);
        else if (op === 'multiply') value = numbers.reduce((product, n) => product * n, 1);
        else if (op === 'divide') {
          if (numbers.slice(1).some((n) => n === 0)) throw new Error('Division by zero is not allowed.');
          value = numbers.slice(1).reduce((result, n) => result / n, numbers[0]);
        } else if (op === 'min') value = Math.min(...numbers);
        else value = Math.max(...numbers);
        break;
      }
      case 'ceil':
      case 'floor':
      case 'abs': {
        const number = requireNumber(visit(node.arg, `${path}.arg`, depth + 1), op);
        value = op === 'ceil' ? Math.ceil(number) : op === 'floor' ? Math.floor(number) : Math.abs(number);
        break;
      }
      case 'round': {
        const number = requireNumber(visit(node.arg, `${path}.arg`, depth + 1), op);
        const precision = node.precision === undefined ? 0 : Number(node.precision);
        value = roundTo(number, precision);
        break;
      }
      case 'if': {
        const condition = visit(node.condition, `${path}.condition`, depth + 1);
        if (typeof condition !== 'boolean') throw new Error(`If condition at ${path} must be boolean.`);
        value = visit(condition ? node.then : node.else, `${path}.${condition ? 'then' : 'else'}`, depth + 1);
        break;
      }
      case 'gt':
      case 'gte':
      case 'lt':
      case 'lte':
      case 'eq':
      case 'neq': {
        const left = visit(node.left, `${path}.left`, depth + 1);
        const right = visit(node.right, `${path}.right`, depth + 1);
        if (op === 'eq') value = left === right;
        else if (op === 'neq') value = left !== right;
        else {
          const a = requireNumber(left, op);
          const b = requireNumber(right, op);
          value = op === 'gt' ? a > b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a <= b;
        }
        break;
      }
      default:
        throw new Error(`Unsupported formula operator: ${String(op)}`);
    }

    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error(`Formula produced a non-finite result at ${path}.`);
    }
    trace.push({ path, op: String(op), value });
    return value;
  };

  const value = visit(definition, '$', 0);
  return { value, trace };
}

export function parseFormulaDefinition(source: string): FormulaNode {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error('Formula must be valid JSON.');
  }
  // Validate the complete tree by evaluating with harmless inputs only when
  // possible is not safe. Structural validation is done without execution.
  validateFormulaNode(parsed, '$', 0);
  return parsed as FormulaNode;
}

function validateFormulaNode(candidate: unknown, path: string, depth: number): void {
  if (depth > MAX_DEPTH) throw new Error('Formula exceeds the maximum nesting depth.');
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    throw new Error(`Invalid formula node at ${path}.`);
  }
  const node = candidate as Record<string, unknown>;
  const op = node.op;
  const unary = ['ceil', 'floor', 'abs', 'round'];
  const variadic = ['add', 'subtract', 'multiply', 'divide', 'min', 'max'];
  const compare = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'];
  if (op === 'const') {
    if (!('value' in node)) throw new Error(`Constant node at ${path} requires a value.`);
    if (typeof node.value === 'number' && !Number.isFinite(node.value)) throw new Error(`Invalid constant at ${path}.`);
    if (node.value !== null && !['number', 'string', 'boolean'].includes(typeof node.value)) throw new Error(`Invalid constant at ${path}.`);
    return;
  }
  if (op === 'input') {
    if (typeof node.key !== 'string' || !node.key.trim()) throw new Error(`Input node at ${path} requires a key.`);
    return;
  }
  if (variadic.includes(String(op))) {
    if (!Array.isArray(node.args) || node.args.length < (op === 'subtract' || op === 'divide' ? 2 : 1)) {
      throw new Error(`Operator "${String(op)}" requires a valid args array at ${path}.`);
    }
    node.args.forEach((arg, i) => validateFormulaNode(arg, `${path}.args[${i}]`, depth + 1));
    return;
  }
  if (unary.includes(String(op))) {
    if (!('arg' in node)) throw new Error(`Operator "${String(op)}" requires arg at ${path}.`);
    validateFormulaNode(node.arg, `${path}.arg`, depth + 1);
    if (op === 'round' && node.precision !== undefined && (!Number.isInteger(node.precision) || Number(node.precision) < 0 || Number(node.precision) > 8)) {
      throw new Error('Round precision must be an integer between 0 and 8.');
    }
    return;
  }
  if (op === 'if') {
    for (const key of ['condition', 'then', 'else']) {
      if (!(key in node)) throw new Error(`If node requires ${key} at ${path}.`);
      validateFormulaNode(node[key], `${path}.${key}`, depth + 1);
    }
    return;
  }
  if (compare.includes(String(op))) {
    for (const key of ['left', 'right']) {
      if (!(key in node)) throw new Error(`Comparison node requires ${key} at ${path}.`);
      validateFormulaNode(node[key], `${path}.${key}`, depth + 1);
    }
    return;
  }
  throw new Error(`Unsupported formula operator: ${String(op)}`);
}
