// util.mjs - shared helpers, CLI arg parser, WRITER logging, and Checks collector.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

export const EXIT = { OK: 0, FAIL: 2, ARGS: 3 };

export const posix = (p) => String(p ?? '').replace(/\\/g, '/');

export function line(tag, msg) {
  console.log(`WRITER ${tag} ${msg}`);
}

export function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        opt[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const k = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          opt[k] = next;
          i++;
        } else {
          opt[k] = true;
        }
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, opt };
}

export function list(v) {
  if (!v || v === true) return [];
  if (Array.isArray(v)) return v.flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
  return String(v).split(',').map((s) => s.trim()).filter(Boolean);
}

export function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== true ? n : fallback;
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

export function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export class Checks {
  constructor() {
    this.rows = [];
  }
  add(level, id, msg) {
    this.rows.push({ level, id, msg });
    line('CHECK', `${level} ${id} - ${msg}`);
  }
  pass(id, msg) { this.add('PASS', id, msg); }
  warn(id, msg) { this.add('WARN', id, msg); }
  fail(id, msg) { this.add('FAIL', id, msg); }
  counts() {
    return {
      pass: this.rows.filter((r) => r.level === 'PASS').length,
      warn: this.rows.filter((r) => r.level === 'WARN').length,
      fail: this.rows.filter((r) => r.level === 'FAIL').length,
    };
  }
  finish(summary = '') {
    const c = this.counts();
    const status = c.fail ? 'FAIL' : c.warn ? 'WARN' : 'PASS';
    const tail = summary ? ` (${summary})` : '';
    line('RESULT', `${status} ${c.pass} pass, ${c.warn} warn, ${c.fail} fail${tail}`);
    return c.fail ? EXIT.FAIL : EXIT.OK;
  }
}
