// extract.mjs - extracts player-facing strings from code, scenes, specs, and localization tables.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { inferSlot, words } from '../lib/slots.mjs';
import { Checks, ensureDir, EXIT, line, posix, writeJson } from '../lib/util.mjs';

const SKIP_DIRS = new Set(['.git', '.godot', 'addons', 'node_modules', 'bin', 'obj', 'dist', 'build', '.agents', '.gemini', 'tests', 'Tests']);
const DEV_FILE = /(Demo|Preview|Specimen|Probe|Debug|Bench|Dev|Mock|Test)[A-Za-z0-9._-]*\.(cs|gd)$/i;
const NOISE_LINE = /\b(GD\.(Print|PushWarning|PushError|PrintErr)|print\(|push_warning|push_error|printerr|Log\(|Debug\.|Console\.|throw\s+|Exception|Assert\.)/;
const STR_LIT = /\$?@?"((?:[^"\\]|\\.)*)"/g;
const TSCN_TEXT = /^\s*(text|tooltip_text|placeholder_text|title)\s*=\s*"((?:[^"\\]|\\.)*)"/;

function walk(dir, exts, out = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !/\.Tests$/i.test(e.name)) walk(p, exts, out);
    } else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) {
      out.push(p);
    }
  }
  return out;
}

const textOf = (t) => (t && typeof t === 'object' ? String(t.default ?? t.ru ?? t.en ?? '') : String(t ?? ''));

function wantText(s, lang) {
  const t = String(s ?? '').trim();
  if (!t || t.length < 2) return false;
  if (/^(res:\/\/|user:\/\/|https?:\/\/|#[0-9a-f]{3,8}$|[a-z0-9_./:-]+$)/i.test(t)) return false;
  if (lang === 'en') return /[A-Za-z]/.test(t) && (words(t).length >= 2 || /^[A-Z][a-z]{3,}$/.test(t));
  if (lang === 'all') return /[А-Яа-яЁёA-Za-z]/.test(t);
  return /[А-Яа-яЁё]/.test(t);
}

function fromTutorials(root, items) {
  for (const f of walk(root, ['.tutorial.json'])) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    const rel = posix(relative(root, f));
    for (const st of j.steps ?? []) {
      const sp = st.speaker ? String(j.meta?.speakers?.[st.speaker]?.name ?? st.speaker) : 'system';
      const txt = textOf(st.text);
      if (txt) {
        items.push({
          where: `${rel}#${st.id ?? ''}`,
          text: txt,
          slot: sp === 'system' ? 'tutorial' : 'mentor',
          speaker: sp,
          screen: st.screen ?? rel,
          src: 'tutorial',
        });
      }
      if (st.on_fail?.hint) {
        items.push({ where: `${rel}#${st.id}.hint`, text: textOf(st.on_fail.hint), slot: 'tutorial', speaker: sp, screen: st.screen ?? rel, src: 'tutorial' });
      }
    }
  }
}

function fromCutscenes(root, items) {
  for (const f of walk(root, ['.cutscene.json'])) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    const rel = posix(relative(root, f));
    for (const l of j.lines ?? []) {
      const txt = String(l.text ?? '').trim();
      if (!txt) continue;
      items.push({
        where: `${rel}#${l.id ?? l.key ?? ''}`,
        text: txt,
        slot: 'dialogue',
        speaker: String(l.speaker ?? 'narrator'),
        screen: rel,
        src: 'cutscene',
      });
    }
  }
}

function fromTscn(root, items, lang) {
  for (const f of walk(root, ['.tscn'])) {
    const rel = posix(relative(root, f));
    const rows = readFileSync(f, 'utf8').split(/\r?\n/);
    let nodeName = '';
    rows.forEach((row, i) => {
      const nm = row.match(/^\[node\s+name="([^"]+)"/);
      if (nm) nodeName = nm[1];
      const m = row.match(TSCN_TEXT);
      if (!m) return;
      const val = m[2].replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
      if (!wantText(val, lang)) return;
      items.push({
        where: `${rel}:${i + 1}`,
        text: val,
        slot: inferSlot(val, { codeLine: `${nodeName} ${m[1]}`, where: rel }),
        speaker: 'system',
        screen: basename(rel, '.tscn'),
        src: 'tscn',
      });
    });
  }
}

function fromCode(root, items, lang, skipRe) {
  for (const f of walk(root, ['.cs', '.gd'])) {
    const rel = posix(relative(root, f));
    if (skipRe.test(rel)) continue;
    const rows = readFileSync(f, 'utf8').split(/\r?\n/);
    rows.forEach((row, i) => {
      if (/^\s*(\/\/|#|\*|\/\*)/.test(row) || NOISE_LINE.test(row)) return;
      for (const m of row.matchAll(STR_LIT)) {
        const s = m[1].replace(/\{[^}]*\}/g, '0').replace(/\\n/g, ' ').replace(/\\"/g, '"').trim();
        if (!wantText(s, lang)) continue;
        items.push({
          where: `${rel}:${i + 1}`,
          text: s,
          slot: inferSlot(s, { codeLine: row, where: rel }),
          speaker: 'system',
          screen: basename(rel, extname(rel)),
          src: 'code',
        });
      }
    });
  }
}

function parseCsvLine(row) {
  const cols = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (inQ && row[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (c === ',' && !inQ) {
      cols.push(cur); cur = '';
    } else {
      cur += c;
    }
  }
  cols.push(cur);
  return cols;
}

function fromCsv(root, items, lang) {
  for (const f of walk(root, ['.csv'])) {
    const rel = posix(relative(root, f));
    const rows = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((r) => r.trim());
    if (rows.length < 2) continue;
    const head = parseCsvLine(rows[0]).map((h) => h.trim().toLowerCase());
    const keyIdx = head.findIndex((h) => /^(key|keys|id)$/.test(h));
    const textCols = head.map((h, i) => ({ h, i })).filter(({ h }) =>
      lang === 'en' ? /^(en|en_us|text_en|text)$/.test(h) : /^(ru|ru_ru|text_ru|text)$/.test(h)
    );
    if (!textCols.length) continue;
    for (let r = 1; r < rows.length; r++) {
      const cols = parseCsvLine(rows[r]);
      const key = keyIdx >= 0 ? cols[keyIdx] : `row_${r + 1}`;
      for (const tc of textCols) {
        const s = String(cols[tc.i] ?? '').replace(/\\n/g, ' ').trim();
        if (!wantText(s, lang)) continue;
        items.push({
          where: `${rel}#${key}`,
          text: s,
          slot: inferSlot(s, { codeLine: key, where: rel }),
          speaker: 'system',
          screen: key.split('.')[0] ?? rel,
          src: 'csv',
        });
      }
    }
  }
}

export function collectProjectItems(root, opt = {}) {
  const lang = String(opt.lang ?? 'ru').toLowerCase();
  const skipRe = opt.skip ? new RegExp(String(opt.skip)) : DEV_FILE;
  const items = [];
  fromCutscenes(root, items);
  fromTutorials(root, items);
  fromCsv(root, items, lang);
  fromTscn(root, items, lang);
  fromCode(root, items, lang, skipRe);
  return items;
}

export async function run(opt) {
  const root = String(opt.project ?? opt.path ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    line('RESULT', `FAIL project directory not found: ${root}`);
    return EXIT.ARGS;
  }
  const items = collectProjectItems(root, opt);
  const outPath = opt.out ? String(opt.out) : join(root, '.writer', 'strings.json');
  const checks = new Checks();

  if (outPath.toLowerCase().endsWith('.tsv')) {
    ensureDir(dirname(outPath));
    const header = 'where\tslot\tspeaker\tscreen\tchars\ttext';
    const body = items.map((it) => `${it.where}\t${it.slot}\t${it.speaker}\t${it.screen}\t${it.text.length}\t${it.text.replace(/\t/g, ' ')}`);
    writeFileSync(outPath, [header, ...body].join('\n') + '\n', 'utf8');
  } else {
    writeJson(outPath, { project: posix(root), count: items.length, items });
  }

  checks.pass('extract', `${items.length} player-facing string(s) -> ${posix(outPath)}`);
  return checks.finish(`${items.length} strings`);
}
