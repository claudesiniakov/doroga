// Shared helpers: output, errors with exit codes, argument parsing, paths, JSON io, CHECK collection.
// Copied from godot-3d-assets (model-founder) lib/util.mjs + the Checks class from game-design; prefix AUDIO.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import os from 'node:os';

export const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SCRIPTS_DIR = join(SKILL_DIR, 'scripts');
export const VERSION = (() => {
  try { return readFileSync(join(SKILL_DIR, 'VERSION'), 'utf8').trim(); } catch { return '0.0.0'; }
})();

// Exit codes (same convention as the other skills): 0 ok (PASS or WARN) · 1 engine/script error ·
// 2 checks failed · 3 bad args · 4 timeout · 5 setup/network.
export const EXIT = { OK: 0, ENGINE: 1, CHECKS: 2, ARGS: 3, TIMEOUT: 4, SETUP: 5 };

export const say = (s = '') => console.log(s);
export const line = (kind, s = '') => console.log(`AUDIO ${kind}${s ? ' ' + s : ''}`);
export const warn = (s) => line('WARN', s);
export const note = (s) => line('NOTE', s);

export class AudioError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const die = (code, msg) => { throw new AudioError(code, msg); };

// --key value | --key=value | --flag ; positional args in _. A value may be a negative number (--peak -1).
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

export const posix = (p) => String(p).replace(/\\/g, '/');
export const num = (v, d = undefined) => (v === undefined || v === null || v === '' || v === true ? d : Number(v));
export const list = (v) => (v === undefined || v === true ? [] : String(v).split(',').map((s) => s.trim()).filter(Boolean));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function slugify(s, max = 48) {
  const out = String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max).replace(/_+$/, '');
  return out || 'sound';
}
// candidate id "freesound:123" -> safe folder name
export const fsid = (id) => String(id).replace(/[^A-Za-z0-9._-]+/g, '__');
export const sha1 = (s) => createHash('sha1').update(s).digest('hex');
export const sha256File = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

export function cacheDir(...parts) {
  const base = process.env.AUDIO_CACHE
    || join(process.env.LOCALAPPDATA || join(os.homedir(), '.cache'), 'godot-game-audio');
  const p = join(base, ...parts);
  mkdirSync(p, { recursive: true });
  return p;
}

// Read-only default per-user cache (used as fallback if a shell overrides LOCALAPPDATA to a project folder).
export function defaultUserCacheDir(...parts) {
  const base = process.platform === 'win32'
    ? join(os.homedir(), 'AppData', 'Local', 'godot-game-audio')
    : join(os.homedir(), '.cache', 'godot-game-audio');
  return join(base, ...parts);
}

export function readJson(p, fallback = undefined) {
  if (!existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new AudioError(EXIT.ARGS, `file not found: ${p}`);
  }
  try { return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch (e) {
    if (fallback !== undefined) return fallback;
    throw new AudioError(EXIT.SETUP, `bad JSON in ${p}: ${e.message}`);
  }
}
export function writeJson(p, obj) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

// "$..." keys are documentation inside JSON templates; drop them at every level.
export function stripMeta(p) {
  if (Array.isArray(p)) return p.map(stripMeta);
  if (!p || typeof p !== 'object') return p;
  const out = {};
  for (const [k, v] of Object.entries(p)) if (!k.startsWith('$')) out[k] = stripMeta(v);
  return out;
}

export function deepMerge(base, over) {
  if (Array.isArray(base) || Array.isArray(over) || typeof base !== 'object' || typeof over !== 'object' || !base || !over) {
    return over === undefined ? base : over;
  }
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? deepMerge(base[k], v) : v;
  return out;
}

export const fmtBytes = (n) => (n == null ? '?' : n > 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
export const fmtDb = (v, d = 1) => (v === undefined || v === null || Number.isNaN(v) ? '?' : !Number.isFinite(v) ? (v < 0 ? '-inf' : '+inf') : (v > 0 ? '+' : '') + v.toFixed(d));
export const fmtNum = (v, d = 1) => (v === undefined || v === null || Number.isNaN(v) ? '?' : Number(v).toFixed(d));
export const fmtSec = (s) => (s == null ? '?' : s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(2)} s`);

export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  });
  await Promise.all(workers);
  return out;
}

export const timestamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '_');

// Collects CHECK lines and computes the final RESULT (PASS < WARN < FAIL). NOTE lines are informative.
export class Checks {
  constructor({ echo = true } = {}) { this.items = []; this.echo = echo; }
  add(level, id, msg) {
    this.items.push({ level, id, msg });
    if (this.echo) line('CHECK', `${level.padEnd(4)} ${id}: ${msg}`);
    return level;
  }
  pass(id, msg) { return this.add('PASS', id, msg); }
  warn(id, msg) { return this.add('WARN', id, msg); }
  fail(id, msg) { return this.add('FAIL', id, msg); }
  note(id, msg) { return this.add('NOTE', id, msg); }
  extend(list) { for (const c of list) this.add(c.level, c.id, c.msg); }
  get worst() { return this.items.some((c) => c.level === 'FAIL') ? 'FAIL' : this.items.some((c) => c.level === 'WARN') ? 'WARN' : 'PASS'; }
  count(lv) { return this.items.filter((c) => c.level === lv).length; }
  finish(summary = '') {
    const w = this.worst;
    line('RESULT', `${w}${summary ? ' ' + summary : ''} (${this.count('PASS')} pass, ${this.count('WARN')} warn, ${this.count('FAIL')} fail)`);
    return w === 'FAIL' ? EXIT.CHECKS : EXIT.OK;
  }
}
