// Small, safe expression language for curves and economy models (no eval).
//   numbers 1, 2.5, 1e6 · variables a, gold, sword_n, L, x · operators + - * / % ^ (right-assoc)
//   comparisons < <= > >= == != · logic && || ! · ternary c ? a : b
//   functions: floor ceil round abs sqrt cbrt exp ln log(x[,base]) log10 log2 min max pow clamp(x,a,b)
//              lerp(a,b,t) step(x,edge) random(a,b) chance(p) [random/chance need ctx.rng]
// compile("100*1.15^n") -> f(ctx) where ctx is an object of variables (+ optional rng function).

const FUNCS = {
  floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs, sqrt: Math.sqrt, cbrt: Math.cbrt,
  exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2, pow: Math.pow, sign: Math.sign,
  log: (x, b) => (b === undefined ? Math.log(x) : Math.log(x) / Math.log(b)),
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
  clamp: (x, a, b) => Math.min(Math.max(x, a), b),
  lerp: (a, b, t) => a + (b - a) * t,
  step: (x, edge) => (x >= edge ? 1 : 0),
};
const RNG_FUNCS = new Set(['random', 'chance']);

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const numM = src.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i);
    if (numM) { toks.push({ t: 'num', v: Number(numM[0]) }); i += numM[0].length; continue; }
    const idM = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_.]*/);
    if (idM) { toks.push({ t: 'id', v: idM[0] }); i += idM[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||', '**'].includes(two)) { toks.push({ t: 'op', v: two === '**' ? '^' : two }); i += 2; continue; }
    if ('+-*/%^()<>!,?:'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`unexpected "${c}" at ${i} in: ${src}`);
  }
  toks.push({ t: 'end' });
  return toks;
}

const BP = { '?': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '^': 9 };

function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (v) => { const t = next(); if (t.v !== v) throw new Error(`expected "${v}" in: ${src}`); };

  function nud(t) {
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'id') {
      if (peek().v === '(') {
        next();
        const args = [];
        if (peek().v !== ')') { do { args.push(expr(0)); } while (peek().v === ',' && next()); }
        expect(')');
        if (!FUNCS[t.v] && !RNG_FUNCS.has(t.v)) throw new Error(`unknown function ${t.v}() in: ${src}`);
        return { k: 'call', f: t.v, args };
      }
      return { k: 'var', v: t.v };
    }
    if (t.v === '(') { const e = expr(0); expect(')'); return e; }
    if (t.v === '-') return { k: 'neg', a: expr(8) };
    if (t.v === '+') return expr(8);
    if (t.v === '!') return { k: 'not', a: expr(8) };
    throw new Error(`unexpected "${t.v ?? 'end'}" in: ${src}`);
  }
  function expr(rbp) {
    let left = nud(next());
    for (;;) {
      const t = peek();
      if (t.t !== 'op' || !(t.v in BP)) break;
      const bp = BP[t.v];
      if (bp <= rbp) break;
      next();
      if (t.v === '?') {
        const a = expr(0); expect(':'); const b = expr(0);
        left = { k: 'tern', c: left, a, b };
      } else {
        const right = expr(t.v === '^' ? bp - 1 : bp); // ^ is right-associative
        left = { k: 'bin', op: t.v, a: left, b: right };
      }
    }
    return left;
  }
  const ast = expr(0);
  if (peek().t !== 'end') throw new Error(`unexpected "${peek().v}" in: ${src}`);
  return ast;
}

function build(n) {
  switch (n.k) {
    case 'num': return () => n.v;
    case 'var': {
      const name = n.v;
      return (ctx) => {
        const v = ctx[name];
        if (v === undefined) throw new Error(`unknown variable "${name}"`);
        return typeof v === 'boolean' ? (v ? 1 : 0) : v;
      };
    }
    case 'neg': { const a = build(n.a); return (c) => -a(c); }
    case 'not': { const a = build(n.a); return (c) => (a(c) ? 0 : 1); }
    case 'tern': { const c0 = build(n.c), a = build(n.a), b = build(n.b); return (c) => (c0(c) ? a(c) : b(c)); }
    case 'call': {
      const args = n.args.map(build);
      if (n.f === 'random') return (c) => { const r = (c.rng ?? Math.random)(); const lo = args[0] ? args[0](c) : 0, hi = args[1] ? args[1](c) : 1; return lo + (hi - lo) * r; };
      if (n.f === 'chance') return (c) => ((c.rng ?? Math.random)() < args[0](c) ? 1 : 0);
      const f = FUNCS[n.f];
      return (c) => f(...args.map((a) => a(c)));
    }
    case 'bin': {
      const a = build(n.a), b = build(n.b);
      switch (n.op) {
        case '+': return (c) => a(c) + b(c);
        case '-': return (c) => a(c) - b(c);
        case '*': return (c) => a(c) * b(c);
        case '/': return (c) => a(c) / b(c);
        case '%': return (c) => a(c) % b(c);
        case '^': return (c) => Math.pow(a(c), b(c));
        case '<': return (c) => (a(c) < b(c) ? 1 : 0);
        case '<=': return (c) => (a(c) <= b(c) ? 1 : 0);
        case '>': return (c) => (a(c) > b(c) ? 1 : 0);
        case '>=': return (c) => (a(c) >= b(c) ? 1 : 0);
        case '==': return (c) => (a(c) === b(c) ? 1 : 0);
        case '!=': return (c) => (a(c) !== b(c) ? 1 : 0);
        case '&&': return (c) => (a(c) && b(c) ? 1 : 0);
        case '||': return (c) => (a(c) || b(c) ? 1 : 0);
      }
    }
  }
  throw new Error('bad expression node');
}

// Variables referenced by an expression (for dependency ordering and error messages).
export function varsOf(src) {
  const out = new Set();
  const walk = (n) => {
    if (!n) return;
    if (n.k === 'var') out.add(n.v);
    for (const k of ['a', 'b', 'c']) walk(n[k]);
    (n.args || []).forEach(walk);
  };
  walk(parse(String(src)));
  return [...out];
}

const cache = new Map();
export function compile(src) {
  const key = String(src);
  if (cache.has(key)) return cache.get(key);
  const fn = typeof src === 'number' ? () => src : build(parse(key));
  const wrapped = (ctx = {}) => {
    try { return fn(ctx); } catch (e) { throw new Error(`${e.message} in "${key}"`); }
  };
  cache.set(key, wrapped);
  return wrapped;
}
export const evalExpr = (src, ctx) => compile(src)(ctx);
