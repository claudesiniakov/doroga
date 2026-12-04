// Shared helpers: output, errors with exit codes, argument parsing, paths, JSON io.
// Same conventions as the other skills in this repo (godot-3d-assets lib/util.mjs, ui-probe exit codes).
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

export const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPTS_DIR = join(SKILL_DIR, 'scripts');
export const VERSION = (() => {
  try { return readFileSync(join(SKILL_DIR, 'VERSION'), 'utf8').trim(); } catch { return '0.0.0'; }
})();

// Exit codes: 0 ok (PASS or WARN) · 1 engine/script error · 2 checks failed · 3 bad args · 4 timeout · 5 setup
export const EXIT = { OK: 0, ENGINE: 1, CHECKS: 2, ARGS: 3, TIMEOUT: 4, SETUP: 5 };

export const say = (s = '') => console.log(s);
export const line = (kind, s = '') => console.log(`DESIGN ${kind}${s ? ' ' + s : ''}`);

export class DesignError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const die = (code, msg) => { throw new DesignError(code, msg); };

// --key value | --key=value | --flag ; positional args collected in _.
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
      const nextIsValue = next !== undefined && (!next.startsWith('--') || /^--?\d/.test(next));
      if (flagSet.has(key) || !nextIsValue) out[key] = true;
      else out[key] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

export const posix = (p) => p.replace(/\\/g, '/');
export const num = (v, d = undefined) => (v === undefined || v === null || v === '' || v === true ? d : Number(v));
export const list = (v) => (v === undefined || v === true ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));

export function readJson(p, fallback = undefined) {
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new DesignError(EXIT.ARGS, `file not found: ${p}`);
  }
  try { return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch (e) {
    if (fallback !== undefined) return fallback;
    throw new DesignError(EXIT.ARGS, `bad JSON in ${p}: ${e.message}`);
  }
}
export function writeJson(p, obj) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}
// Strip "$..." documentation keys (same convention as asset-profile.json in godot-3d-assets).
export function stripDocKeys(v) {
  if (Array.isArray(v)) return v.map(stripDocKeys);
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!k.startsWith('$')) out[k] = stripDocKeys(x);
  return out;
}

// Output folder for charts/reports: <project>/.godot/design_kit for Godot projects (never imported),
// else <cwd>/.design (add it to .gitignore), or --out.
export function outDir(opt, ...parts) {
  let base = opt.out && opt.out !== true ? opt.out : null;
  if (!base) {
    const root = opt.project && opt.project !== true ? opt.project : process.cwd();
    base = existsSync(join(root, 'project.godot')) ? join(root, '.godot', 'design_kit') : join(root, '.design');
  }
  const p = join(base, ...parts);
  mkdirSync(p, { recursive: true });
  return p;
}

export function userCache(...parts) {
  const base = join(process.env.LOCALAPPDATA || join(os.homedir(), '.cache'), 'game-design');
  const p = join(base, ...parts);
  mkdirSync(p, { recursive: true });
  return p;
}

export const fmt = (n, d = 2) => {
  if (n === undefined || n === null || Number.isNaN(n)) return '?';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const a = Math.abs(n);
  if (a >= 1e9) return n.toExponential(2);
  if (a >= 1000) return Math.round(n).toLocaleString('en-US');
  if (a >= 100) return n.toFixed(Math.min(d, 1)).replace(/\.0$/, '');
  return Number(n.toFixed(d)).toString();
};
export const pct = (x, d = 1) => (x === undefined || Number.isNaN(x) ? '?' : `${(x * 100).toFixed(d)}%`);

// mm:ss / h:mm:ss / "90s" / "2.5m" / number(seconds) -> seconds
export function parseTime(v) {
  if (typeof v === 'number') return v;
  const s = String(v).trim().replace(/\+$/, '');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(s|sec|с|m|min|мин|h|ч)$/i);
  if (m) {
    const k = m[2].toLowerCase();
    return Number(m[1]) * (k.startsWith('h') || k === 'ч' ? 3600 : k.startsWith('m') || k === 'мин' ? 60 : 1);
  }
  m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (m) return m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  return NaN;
}
export const fmtTime = (sec) => {
  if (sec === undefined || sec === null || Number.isNaN(sec)) return '?';
  if (!Number.isFinite(sec)) return 'never';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

// Genre preset (presets/genres/<id>.json) without its $doc keys. strict: an unknown genre stops with the list
// (an explicit --genre); otherwise null (a genre named inside a model file that has no preset).
export function genrePreset(genre, { strict = true } = {}) {
  if (!genre || genre === true) return null;
  const dir = join(SKILL_DIR, 'presets', 'genres');
  const p = join(dir, `${genre}.json`);
  if (existsSync(p)) return stripDocKeys(readJson(p));
  if (!strict) return null;
  const known = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
  throw new DesignError(EXIT.ARGS, `unknown genre "${genre}"; presets: ${known.join(', ')}`);
}

// Collects CHECK lines and computes the final RESULT. scope(prefix) gives a child group whose checks print
// (and count) in the parent with prefixed ids, while the child keeps its own worst level (audit runs teach
// and flow in-process as "teach." / "flow." groups).
export class Checks {
  constructor(prefix = '', parent = null) { this.items = []; this.prefix = prefix; this.parent = parent; }
  add(level, id, msg) {
    this.items.push({ level, id, msg });
    if (this.parent) this.parent.add(level, this.prefix + id, msg);
    else line('CHECK', `${level} ${id}: ${msg}`);
    return level;
  }
  scope(prefix) { return new Checks(prefix, this); }
  pass(id, msg) { return this.add('PASS', id, msg); }
  warn(id, msg) { return this.add('WARN', id, msg); }
  fail(id, msg) { return this.add('FAIL', id, msg); }
  get worst() { return this.items.some((c) => c.level === 'FAIL') ? 'FAIL' : this.items.some((c) => c.level === 'WARN') ? 'WARN' : 'PASS'; }
  finish(summary = '') {
    const w = this.worst;
    const n = (lv) => this.items.filter((c) => c.level === lv).length;
    line('RESULT', `${w}${summary ? ' ' + summary : ''} (${n('PASS')} pass, ${n('WARN')} warn, ${n('FAIL')} fail)`);
    return w === 'FAIL' ? EXIT.CHECKS : EXIT.OK;
  }
}
