// util.mjs - CLI arg parsing, structured ART output, JSON helpers, and check runner.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const EXIT = {
  OK: 0,
  ERR: 1,
  CHECKS: 2,
  ARGS: 3,
};

export function say(line) {
  process.stdout.write(`ART ${line}\n`);
}

export function die(code, msg) {
  process.stderr.write(`ART ERROR ${msg}\n`);
  process.stdout.write(`ART RESULT FAIL\n`);
  process.exit(code);
}

export function parseArgs(argv) {
  const opt = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      opt._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        const k = a.slice(2, eq);
        const v = a.slice(eq + 1);
        opt[k] = opt[k] === undefined ? v : Array.isArray(opt[k]) ? [...opt[k], v] : [opt[k], v];
      } else {
        const k = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          opt[k] = opt[k] === undefined ? next : Array.isArray(opt[k]) ? [...opt[k], next] : [opt[k], next];
          i++;
        } else {
          opt[k] = true;
        }
      }
    } else {
      opt._.push(a);
    }
  }
  return opt;
}

export function asList(v) {
  if (v === undefined || v === null || v === false) return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr.flatMap((x) => String(x).split(',').map((s) => s.trim()).filter(Boolean));
}

export function num(v, fallback) {
  if (v === undefined || v === null || v === '' || v === true) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function bool(v, fallback = false) {
  if (v === undefined) return fallback;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return fallback;
}

export function slugify(s, maxLen = 48) {
  const out = String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return out || 'asset';
}

export function posix(p) {
  return String(p ?? '').replace(/\\/g, '/');
}

export function readJson(p) {
  return JSON.parse(readFileSync(p, 'utf8'));
}

export function writeJson(p, obj) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

export function parseSize(str) {
  if (!str) return null;
  const s = String(str).trim().toLowerCase();
  const m = s.match(/^(\d+)\s*[x×]\s*(\d+)$/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return { width: n, height: n };
  }
  return null;
}

export function findProjectDir(opt) {
  return resolve(opt.project ? String(opt.project) : process.cwd());
}

export function findProfilePath(projectDir, opt) {
  if (opt.profile) return resolve(String(opt.profile));
  const p = join(projectDir, 'docs', 'art', 'art-profile.json');
  return existsSync(p) ? p : null;
}

export class Checks {
  constructor() {
    this.items = [];
  }
  add(name, status, detail, metrics = null) {
    this.items.push({ name, status, detail, metrics });
    say(`CHECK ${name} ${status} ${detail}`);
  }
  pass(name, detail, metrics) { this.add(name, 'PASS', detail, metrics); }
  warn(name, detail, metrics) { this.add(name, 'WARN', detail, metrics); }
  fail(name, detail, metrics) { this.add(name, 'FAIL', detail, metrics); }
  get fails() { return this.items.filter((x) => x.status === 'FAIL').length; }
  get warns() { return this.items.filter((x) => x.status === 'WARN').length; }
  get verdict() { return this.fails > 0 ? 'FAIL' : this.warns > 0 ? 'WARN' : 'PASS'; }
  finish() {
    say(`RESULT ${this.verdict}`);
    return this.fails > 0 ? EXIT.CHECKS : EXIT.OK;
  }
}
