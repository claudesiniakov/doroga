// Shared helpers: output, errors with exit codes, argument parsing, JSON io, deep merge, checks.
// Same conventions as the sibling skills (godot-3d-assets lib/util.mjs, game-design lib/util.mjs).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPTS_DIR = join(SKILL_DIR, 'scripts');
export const VERSION = (() => {
  try { return readFileSync(join(SKILL_DIR, 'VERSION'), 'utf8').trim(); } catch { return '0.0.0'; }
})();

// Exit codes: 0 ok (PASS or WARN) · 1 engine/script error · 2 checks failed · 3 bad args · 4 timeout · 5 setup
export const EXIT = { OK: 0, ENGINE: 1, CHECKS: 2, ARGS: 3, TIMEOUT: 4, SETUP: 5 };

export const say = (s = '') => console.log(s);
export const line = (kind, s = '') => console.log(`FX ${kind}${s !== '' ? ' ' + s : ''}`);

export class FxError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const die = (code, msg) => { throw new FxError(code, msg); };

// --key value | --key=value | --flag ; positional args collected in _. Negative numbers are values.
export function parseArgs(argv, flags = []) {
  const flagSet = new Set(flags);
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out['--'] = argv.slice(i + 1); break; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const key = a.slice(2);
      const next = argv[i + 1];
      const nextIsValue = next !== undefined && (!next.startsWith('--') || /^-\d/.test(next));
      if (flagSet.has(key) || !nextIsValue) out[key] = true;
      else out[key] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

export const posix = (p) => String(p).replace(/\\/g, '/');
export const num = (v, d = undefined) => (v === undefined || v === null || v === '' || v === true ? d : Number(v));
export const list = (v) => (v === undefined || v === true ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));
export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'fx';
export const timestamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '_');

export function readJson(p, fallback = undefined) {
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new FxError(EXIT.ARGS, `file not found: ${p}`);
  }
  try { return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch (e) {
    if (fallback !== undefined) return fallback;
    throw new FxError(EXIT.ARGS, `bad JSON in ${p}: ${e.message}`);
  }
}
// JSON with short arrays/objects on one line (recipes and profiles stay readable and diffable).
export function stringifyCompact(v, indent = '') {
  const flat = JSON.stringify(v);
  if (flat === undefined) return 'null';
  const prim = (x) => x === null || typeof x !== 'object';
  if (prim(v)) return flat;
  const simple = (x) => prim(x) || (Array.isArray(x) && x.every((y) => prim(y) || (Array.isArray(y) && y.every(prim))));
  const pretty = (s) => { // ", " and ": " outside of strings only
    let out = '', str = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"' && s[i - 1] !== '\\') str = !str;
      out += ch;
      if (!str && (ch === ',' || ch === ':')) out += ' ';
    }
    return out;
  };
  if (flat.length <= 100 && (simple(v) || (!Array.isArray(v) && Object.values(v).every(simple) && flat.length <= 84))) return pretty(flat);
  const ni = indent + '  ';
  if (Array.isArray(v)) return '[\n' + v.map((x) => ni + stringifyCompact(x, ni)).join(',\n') + '\n' + indent + ']';
  return '{\n' + Object.entries(v).map(([k, x]) => `${ni}${JSON.stringify(k)}: ${stringifyCompact(x, ni)}`).join(',\n') + '\n' + indent + '}';
}
export function writeJson(p, obj) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, stringifyCompact(obj) + '\n', 'utf8');
}

export function deepMerge(base, over) {
  if (Array.isArray(base) || Array.isArray(over) || typeof base !== 'object' || typeof over !== 'object' || !base || !over) {
    return over === undefined ? base : over;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

// "$..." keys are documentation inside JSON templates; drop them at every level.
export function stripDocKeys(v) {
  if (Array.isArray(v)) return v.map(stripDocKeys);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!k.startsWith('$')) out[k] = stripDocKeys(x);
  return out;
}

export const fmt = (n, d = 2) => {
  if (n === undefined || n === null || Number.isNaN(n)) return '?';
  if (!Number.isFinite(n)) return n > 0 ? 'inf' : '-inf';
  return Number(Number(n).toFixed(d)).toString();
};
export const pct = (x, d = 1) => (x === undefined || x === null || Number.isNaN(x) ? '?' : `${(x * 100).toFixed(d)}%`);

// Collects CHECK lines and computes the final RESULT line.
export class Checks {
  constructor() { this.items = []; }
  add(level, id, msg) { this.items.push({ level, id, msg }); line('CHECK', `${level} ${id}: ${msg}`); return level; }
  pass(id, msg) { return this.add('PASS', id, msg); }
  warn(id, msg) { return this.add('WARN', id, msg); }
  fail(id, msg) { return this.add('FAIL', id, msg); }
  info(id, msg) { line('INFO', `${id}: ${msg}`); }
  get worst() { return this.items.some((c) => c.level === 'FAIL') ? 'FAIL' : this.items.some((c) => c.level === 'WARN') ? 'WARN' : 'PASS'; }
  failed(id) { return this.items.some((c) => c.level === 'FAIL' && c.id === id); }
  finish(summary = '') {
    const w = this.worst;
    const n = (lv) => this.items.filter((c) => c.level === lv).length;
    const fails = this.items.filter((c) => c.level === 'FAIL').map((c) => c.id);
    line('RESULT', `${w}${summary ? ' ' + summary : ''} (${n('PASS')} pass, ${n('WARN')} warn, ${n('FAIL')} fail${fails.length ? ': ' + [...new Set(fails)].join(',') : ''})`);
    return w === 'FAIL' ? EXIT.CHECKS : EXIT.OK;
  }
}
