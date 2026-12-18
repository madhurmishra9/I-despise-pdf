// A small, safe maths expression evaluator (no eval, so it works under the app's CSP).
// Supports + - * / % ^ (or **), postfix !, implicit multiplication (2pi, 3(4+1)),
// constants, functions, variables and degree/radian trig.
import { UserError } from '../tools/common';

type Tok = { k: 'num'; v: number } | { k: 'id'; v: string } | { k: 'op'; v: string };

const CONST: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2, inf: Infinity, infinity: Infinity };

export function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1; let a = c[0]; const t = x + g + 0.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * a;
}
export function factorial(n: number): number {
  if (Number.isInteger(n) && n >= 0) { if (n > 170) return Infinity; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
  if (Number.isInteger(n) && n < 0) throw new UserError('Factorial isn’t defined for negative whole numbers');
  return gamma(n + 1);
}
const gcd2 = (a: number, b: number): number => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
const intArgs = (name: string, xs: number[]) => { if (xs.some((x) => !Number.isInteger(x))) throw new UserError(`${name}() needs whole numbers`); };
const choose = (n: number, k: number) => { if (k < 0 || k > n) return 0; k = Math.min(k, n - k); let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };

export interface EvalOptions { deg?: boolean; vars?: Record<string, number> }

function funcs(deg: boolean): Record<string, (...a: number[]) => number> {
  const toR = (x: number) => (deg ? (x * Math.PI) / 180 : x);
  const fromR = (x: number) => (deg ? (x * 180) / Math.PI : x);
  // Snap tiny float noise so sin(180°) is 0 and tan(45°) is 1.
  const snap = (x: number) => (Math.abs(x) < 1e-15 ? 0 : Math.abs(x - Math.round(x)) < 1e-14 ? Math.round(x) : x);
  return {
    sin: (x) => snap(Math.sin(toR(x))), cos: (x) => snap(Math.cos(toR(x))),
    tan: (x) => { if (deg && Math.abs(((x % 180) + 180) % 180 - 90) < 1e-12) throw new UserError(`tan(${x}°) is undefined`); return snap(Math.tan(toR(x))); },
    asin: (x) => fromR(Math.asin(x)), acos: (x) => fromR(Math.acos(x)), atan: (x) => fromR(Math.atan(x)), atan2: (y, x) => fromR(Math.atan2(y, x)),
    sec: (x) => 1 / snap(Math.cos(toR(x))), csc: (x) => 1 / snap(Math.sin(toR(x))), cot: (x) => 1 / snap(Math.tan(toR(x))),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
    sqrt: (x) => { if (x < 0) throw new UserError('The square root of a negative number isn’t a real number'); return Math.sqrt(x); },
    cbrt: Math.cbrt, root: (x, n) => (x < 0 && n % 2 === 1 ? -((-x) ** (1 / n)) : x ** (1 / n)),
    abs: Math.abs, exp: Math.exp, sign: Math.sign,
    ln: (x) => { if (x <= 0) throw new UserError('ln() needs a positive number'); return Math.log(x); },
    log: (x, b) => { if (x <= 0) throw new UserError('log() needs a positive number'); return b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b); },
    log2: Math.log2, log10: Math.log10,
    floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
    round: (x, d = 0) => { const p = 10 ** d; return Math.round(x * p) / p; },
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a), hypot: (...a) => Math.hypot(...a), pow: (a, b) => a ** b,
    mod: (a, n) => ((a % n) + n) % n,
    gcd: (...a) => { intArgs('gcd', a); return a.reduce(gcd2); },
    lcm: (...a) => { intArgs('lcm', a); return a.reduce((x, y) => (x && y ? Math.abs(x * y) / gcd2(x, y) : 0)); },
    fact: factorial, gamma,
    ncr: (n, k) => { intArgs('nCr', [n, k]); return choose(n, k); },
    npr: (n, k) => { intArgs('nPr', [n, k]); if (k < 0 || k > n) return 0; let r = 1; for (let i = 0; i < k; i++) r *= n - i; return r; },
    deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180,
    avg: (...a) => a.reduce((s, x) => s + x, 0) / a.length, sum: (...a) => a.reduce((s, x) => s + x, 0),
  };
}

export function tokenize(src: string): Tok[] {
  const s = src.replace(/[×✕·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/τ/g, 'tau').replace(/φ/g, 'phi').replace(/√/g, 'sqrt').replace(/∛/g, 'cbrt').replace(/²/g, '^2').replace(/³/g, '^3').replace(/\*\*/g, '^');
  const out: Tok[] = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const rest = s.slice(i);
    const m = /^(0x[0-9a-f]+|0b[01]+|0o[0-7]+|(?:\d[\d_]*\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i.exec(rest);
    if (m && /[\d.]/.test(c)) {
      const t = m[0].replace(/_/g, '');
      const v = /^0[xbo]/i.test(t) ? Number(t) : parseFloat(t);
      if (!Number.isFinite(v) && !/e/i.test(t)) throw new UserError(`Couldn’t read the number “${m[0]}”`);
      out.push({ k: 'num', v }); i += m[0].length; continue;
    }
    const id = /^[a-z_][a-z0-9_]*/i.exec(rest);
    if (id) { out.push({ k: 'id', v: id[0].toLowerCase() }); i += id[0].length; continue; }
    if ('+-*/%^!(),='.includes(c)) { out.push({ k: 'op', v: c }); i++; continue; }
    throw new UserError(`Unexpected “${c}”`);
  }
  return out;
}

/** Evaluate an expression. Throws UserError with a friendly message. */
export function evaluate(src: string, o: EvalOptions = {}): number {
  const toks = tokenize(src); let p = 0;
  const F = funcs(!!o.deg); const vars = o.vars ?? {};
  const peek = () => toks[p]; const isOp = (v: string) => toks[p]?.k === 'op' && toks[p].v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new UserError(p < toks.length ? `Expected “${v}”` : `Missing “${v}”`); p++; };
  const add = (): number => { let a = mul(); while (isOp('+') || isOp('-')) { const op = toks[p++].v; const b = mul(); a = op === '+' ? a + b : a - b; } return a; };
  const startsFactor = () => { const t = peek(); return !!t && (t.k === 'num' || t.k === 'id' || (t.k === 'op' && t.v === '(')); };
  const mul = (): number => {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/') || isOp('%')) {
        const op = toks[p++].v; const b = unary();
        if (op === '/' && b === 0) throw new UserError('Division by zero');
        a = op === '*' ? a * b : op === '/' ? a / b : a % b;
      } else if (startsFactor()) a *= unary(); // implicit: 2pi, 3(4)
      else return a;
    }
  };
  const unary = (): number => { if (isOp('-')) { p++; return -unary(); } if (isOp('+')) { p++; return unary(); } return pow(); };
  const pow = (): number => { const a = postfix(); if (isOp('^')) { p++; const b = unary(); return a ** b; } return a; };
  const postfix = (): number => { let a = primary(); while (isOp('!')) { p++; a = factorial(a); } return a; };
  const primary = (): number => {
    const t = toks[p];
    if (!t) throw new UserError('The expression ends too early');
    if (t.k === 'num') { p++; return t.v; }
    if (t.k === 'op' && t.v === '(') { p++; const v = add(); expect(')'); return v; }
    if (t.k === 'id') {
      p++;
      const fn = F[t.v];
      if (fn) {
        if (isOp('(')) {
          p++; const args: number[] = [];
          if (!isOp(')')) { args.push(add()); while (isOp(',')) { p++; args.push(add()); } }
          expect(')');
          if (!args.length) throw new UserError(`${t.v}() needs a value`);
          return fn(...args);
        }
        return fn(postfix()); // sin 30
      }
      if (t.v in vars) return vars[t.v];
      if (t.v in CONST) return CONST[t.v];
      throw new UserError(`Unknown name “${t.v}”`);
    }
    throw new UserError(`Unexpected “${t.v}”`);
  };
  if (!toks.length) throw new UserError('Type an expression');
  const v = add();
  if (p < toks.length) { const t = toks[p]; throw new UserError(t.k === 'op' && t.v === ')' ? 'There’s a “)” without a matching “(”' : `Unexpected “${t.v}”`); }
  return v;
}

/** Tidy float noise for display: 0.1+0.2 → 0.3. */
export function tidy(v: number, sig = 12): string {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? 'Not a number' : v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e21 || a < 1e-9) return v.toExponential(sig - 1).replace(/\.?0+e/, 'e').replace('e+', 'e');
  return String(Number(v.toPrecision(sig)));
}

export const FUNCTION_NAMES = Object.keys(funcs(false));
