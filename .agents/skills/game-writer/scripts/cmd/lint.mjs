// lint.mjs - runs AI-slop, UI-microcopy, voice, slot-budget, and cross-line script detectors.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { collectProjectItems } from './extract.mjs';
import { lintSlop } from '../lib/slop.mjs';
import { lintVoice } from '../lib/voice.mjs';
import { lintScriptSet } from '../lib/script.mjs';
import { inferSlot, lintSlotBudget } from '../lib/slots.mjs';
import { Checks, EXIT, line, list, num, posix, readJson, writeJson } from '../lib/util.mjs';

function loadFileItems(file) {
  const ext = extname(file).toLowerCase();
  const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  if (ext === '.tsv') {
    const rows = raw.split(/\r?\n/).filter((r) => r.trim());
    const head = rows.shift().split('\t').map((h) => h.trim());
    return rows.map((r, i) => {
      const obj = Object.fromEntries(r.split('\t').map((v, k) => [head[k] ?? `c${k}`, v]));
      const text = String(obj.text ?? obj.text_ru ?? obj.ru ?? '').trim();
      return {
        where: obj.where || `${basename(file)}#${obj.id || i + 1}`,
        text,
        slot: obj.slot || inferSlot(text, obj),
        speaker: obj.speaker || 'system',
        screen: obj.screen || '',
        group: obj.group || '',
        src: 'file',
      };
    }).filter((x) => x.text);
  }
  const j = JSON.parse(raw);
  const arr = Array.isArray(j) ? j : (j.items ?? j.lines ?? j.strings ?? []);
  return arr.map((r, i) => {
    const text = String(r.text ?? r.text_ru ?? r.ru ?? '').trim();
    return {
      where: r.where || `${basename(file)}#${r.id || i + 1}`,
      text,
      slot: r.slot || inferSlot(text, r),
      speaker: r.speaker || 'system',
      screen: r.screen || '',
      group: r.group || '',
      src: 'file',
    };
  }).filter((x) => x.text);
}

function loadGlossary(path) {
  if (!path || !existsSync(path)) return null;
  if (path.toLowerCase().endsWith('.json')) return readJson(path);
  // Basic markdown table parser for glossary.md ("Запрещённые синонимы" column)
  const forbidden = [];
  const rows = readFileSync(path, 'utf8').split(/\r?\n/).filter((r) => r.trim().startsWith('|'));
  for (const r of rows.slice(2)) {
    const cols = r.split('|').map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 6) {
      const m = cols[5].match(/«([^»]+)»/g);
      if (m) {
        for (const q of m) forbidden.push({ term: q.slice(1, -1), note: `approved term: ${cols[0]}` });
      }
    }
  }
  return { forbidden };
}

export function lintAll(items, opt = {}) {
  const ctx = {
    heroes: list(opt.hero),
    latinOk: list(opt['latin-ok']),
    glossary: loadGlossary(opt.glossary),
    release: !!opt.release,
  };
  const problems = [];

  for (const it of items) {
    const sk = /^system$|^ui$|^$/i.test(it.speaker ?? 'system') ? 'system' : 'character';
    const hits = [
      ...lintSlop(it.text, { slot: it.slot, release: ctx.release, speakerKind: sk }),
      ...lintVoice(it.text, { slot: it.slot, speakerKind: sk, heroes: ctx.heroes, latinOk: ctx.latinOk }),
      ...lintSlotBudget(it.text, it.slot),
    ];
    for (const h of hits) {
      problems.push({ ...h, where: it.where, slot: it.slot, screen: it.screen, text: it.text });
    }
  }

  const stats = lintScriptSet(items, ctx, (level, id, it, msg, fixType = 'Copy') => {
    problems.push({ level, id, fixType, where: it?.where ?? 'script', slot: it?.slot ?? 'script', screen: it?.screen ?? '', text: it?.text ?? '', msg });
  });

  return { problems, stats };
}

export async function run(opt) {
  let items = [];
  let label = '';

  if (opt.file) {
    const f = String(opt.file);
    if (!existsSync(f)) {
      line('RESULT', `FAIL --file not found: ${f}`);
      return EXIT.ARGS;
    }
    items = loadFileItems(f);
    label = posix(f);
  } else {
    const root = String(opt.project ?? opt.path ?? process.cwd());
    if (!existsSync(root) || !statSync(root).isDirectory()) {
      line('RESULT', `FAIL project directory not found: ${root}`);
      return EXIT.ARGS;
    }
    items = collectProjectItems(root, opt);
    label = posix(root);
  }

  const { problems, stats } = lintAll(items, opt);
  const limit = num(opt.limit, 50);
  const checks = new Checks();

  const fails = problems.filter((p) => p.level === 'FAIL');
  const warns = problems.filter((p) => p.level === 'WARN');

  for (const p of fails.slice(0, limit)) {
    line('LINE', `FAIL ${p.id} [${p.fixType ?? 'Copy'}] ${p.where} (${p.slot}) "${p.text}" - ${p.msg}`);
  }
  if (fails.length > limit) line('LINE', `... ${fails.length - limit} more FAIL line(s) (pass --limit or --json)`);
  for (const p of warns.slice(0, Math.max(0, limit - fails.length))) {
    line('LINE', `WARN ${p.id} [${p.fixType ?? 'Copy'}] ${p.where} (${p.slot}) "${p.text}" - ${p.msg}`);
  }

  const byRule = new Map();
  for (const p of problems) {
    const k = `${p.level} ${p.id}`;
    byRule.set(k, (byRule.get(k) ?? 0) + 1);
  }
  for (const [k, n] of [...byRule].sort()) {
    const [level, id] = k.split(' ');
    checks.add(level, id, `${n} occurrence(s)`);
  }
  if (!problems.length) checks.pass('copy', `${items.length} text(s), 0 slop or voice issues`);

  if (stats.spoken > 0) {
    line('SCRIPT', `spoken=${stats.spoken} template=${stats.template} feeling=${stats.feeling} shout=${stats.shout}`);
  }

  if (opt.json) {
    const outPath = typeof opt.json === 'string' ? opt.json : join(String(opt.out ?? '.writer'), 'lint.json');
    writeJson(outPath, { target: label, items: items.length, stats, problems });
    line('JSON', posix(outPath));
  }

  return checks.finish(`${items.length} text(s) in ${label}`);
}
