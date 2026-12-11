/**
 * Restricted driver expression parser.
 * Supports arithmetic and a small math function allow-list; never executes JavaScript.
 */
const FUNCTIONS = Object.freeze({
  abs: Math.abs, ceil: Math.ceil, floor: Math.floor, round: Math.round,
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  min: Math.min, max: Math.max, pow: Math.pow,
  exp: Math.exp, log: Math.log,
  clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
});
const CONSTANTS = Object.freeze({ pi: Math.PI, e: Math.E });

function tokenize(source) {
  if (typeof source !== 'string' || !source.trim()) throw new TypeError('Driver expression is empty');
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    const rest = source.slice(i);
    const number = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (number) { tokens.push({ type: 'number', value: Number(number[0]) }); i += number[0].length; continue; }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (name) { tokens.push({ type: 'name', value: name[0] }); i += name[0].length; continue; }
    const op = ['**', '+', '-', '*', '/', '%', '(', ')', ','].find(x => rest.startsWith(x));
    if (op) { tokens.push({ type: op, value: op }); i += op.length; continue; }
    throw new SyntaxError('Unsupported character in driver expression at position ' + i);
  }
  tokens.push({ type: 'eof' });
  return tokens;
}

export function compileDriverExpression(source) {
  const tokens = tokenize(source);
  let cursor = 0;
  const peek = () => tokens[cursor];
  const take = type => {
    if (peek().type !== type) throw new SyntaxError('Expected ' + type + ', got ' + peek().type);
    return tokens[cursor++];
  };
  function primary() {
    if (peek().type === 'number') return { type: 'literal', value: take('number').value };
    if (peek().type === '+' || peek().type === '-') return { type: 'unary', op: take(peek().type).type, value: primary() };
    if (peek().type === '(') { take('('); const n = expression(0); take(')'); return n; }
    if (peek().type === 'name') {
      const name = take('name').value;
      if (peek().type !== '(') return { type: 'variable', name };
      take('(');
      const args = [];
      if (peek().type !== ')') {
        do { args.push(expression(0)); if (peek().type !== ',') break; take(','); } while (true);
      }
      take(')');
      if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) throw new SyntaxError('Unsupported driver function: ' + name);
      return { type: 'call', name, args };
    }
    throw new SyntaxError('Expected a number, variable or parenthesized expression');
  }
  const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '**': 3 };
  function expression(minPrecedence) {
    let left = primary();
    while (precedence[peek().type] >= minPrecedence) {
      const op = take(peek().type).type;
      const p = precedence[op];
      const right = expression(p + (op === '**' ? 0 : 1));
      left = { type: 'binary', op, left, right };
    }
    return left;
  }
  const ast = expression(0);
  if (peek().type !== 'eof') throw new SyntaxError('Unexpected token: ' + peek().type);
  return Object.freeze({ source, ast });
}

function run(node, variables) {
  if (node.type === 'literal') return node.value;
  if (node.type === 'variable') {
    if (Object.prototype.hasOwnProperty.call(variables, node.name)) return Number(variables[node.name]);
    if (Object.prototype.hasOwnProperty.call(CONSTANTS, node.name)) return CONSTANTS[node.name];
    throw new ReferenceError('Unknown driver variable: ' + node.name);
  }
  if (node.type === 'unary') {
    const v = run(node.value, variables);
    return node.op === '-' ? -v : v;
  }
  if (node.type === 'call') {
    const args = node.args.map(x => run(x, variables));
    const fn = FUNCTIONS[node.name];
    if ((node.name === 'sqrt' || node.name === 'log') && args[0] < 0) throw new RangeError(node.name + ' input out of range');
    return fn(...args);
  }
  const a = run(node.left, variables), b = run(node.right, variables);
  if ((node.op === '/' || node.op === '%') && b === 0) throw new RangeError('Division by zero in driver expression');
  switch (node.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    case '%': return a % b;
    case '**': return a ** b;
    default: throw new Error('Unknown driver operator: ' + node.op);
  }
}

export function evaluateDriverExpression(compiledOrSource, variables = {}) {
  const compiled = typeof compiledOrSource === 'string' ? compileDriverExpression(compiledOrSource) : compiledOrSource;
  if (!compiled || !compiled.ast) throw new TypeError('Expected a compiled driver expression');
  const value = run(compiled.ast, variables);
  if (!Number.isFinite(value)) throw new RangeError('Driver produced a non-finite value');
  return value;
}

export function evaluateDriver(driver, variables = {}, frame = 0) {
  if (!driver || driver.muted) return null;
  const enabled = sampleKeys(driver.enabledKeys, frame, driver.enabled !== false, true);
  if (!enabled) return null;
  const influence = Math.max(0, Math.min(1, sampleKeys(driver.influenceKeys, frame, driver.influence ?? 1, false)));
  let value = evaluateDriverExpression(driver.compiled || driver.expression, variables);
  if (driver.clamp) value = Math.max(driver.clamp.min ?? -Infinity, Math.min(driver.clamp.max ?? Infinity, value));
  return value * influence;
}

function sampleKeys(keys, frame, fallback, stepped) {
  if (!Array.isArray(keys) || !keys.length) return fallback;
  const sorted = keys.slice().sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      if (stepped || a.interpolation === 'step' || b.frame === a.frame) return a.value;
      const t = (frame - a.frame) / (b.frame - a.frame);
      return a.value + (b.value - a.value) * t;
    }
  }
  return fallback;
}
