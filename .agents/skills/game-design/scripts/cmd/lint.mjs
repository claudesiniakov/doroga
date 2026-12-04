// lint: checks design docs (Markdown) for what a lead designer would flag in review:
// the main doc has a pitch, 3-5 pillars, core loop, audience, platform/session; system docs serve a pillar and
// have tuning knobs, edge cases and telemetry; placeholders/TBD inventory; broken links; the same parameter
// with different numbers in different docs; a dated decision log.
import { existsSync } from 'node:fs';
import { join, dirname, relative, basename, resolve } from 'node:path';
import { listMarkdown, readText, headings, section, tables, links, placeholders, plain, firstNumber } from '../lib/md.mjs';
import { EXIT, die, line, Checks } from '../lib/util.mjs';

const MAIN_SECTIONS = [
  ['pitch', /питч|pitch|одной строкой|one[- ]liner|elevator|хук|hook|фантази|fantasy|суть|summary|overview|обзор/i],
  ['pillars', /столп|pillar/i],
  ['core loop', /цикл|loop|ядро|core|геймплей|gameplay/i],
  ['audience', /аудитор|audience|target player|игрок|players?$/i],
  ['platform & session', /платформ|platform|сесси|session|рамки|scope/i],
];
const SPEC_PARTS = [
  ['tuning knobs', /ручк|тюнинг|tuning|knob|параметр|parameter|числа|numbers|balance|баланс/i],
  ['edge cases', /кра[её]в|edge case|исключени|failure|провал|corner/i],
  ['telemetry/KPI', /телеметр|telemetry|метрик|metric|kpi|аналитик|analytics|замер|measure/i],
];

function findDocsDir(opt) {
  if (opt._[0]) return resolve(opt._[0]);
  const root = opt.project && opt.project !== true ? opt.project : process.cwd();
  for (const d of ['docs/design', 'design', 'docs', 'Docs', '.']) {
    const p = resolve(root, d);
    if (existsSync(p) && listMarkdown(p, { maxDepth: 3 }).length) return p;
  }
  die(EXIT.ARGS, 'no Markdown design docs found (pass a folder: design lint docs/)');
}

function pillarsOf(text) {
  const s = section(text, /столп|pillar/i);
  if (!s) return [];
  const items = s.body.split(/\r?\n/).filter((l) => /^\s{0,1}(\d+[.)]|[-*])\s+/.test(l));
  return items.map((l) => {
    const t = l.replace(/^\s*(\d+[.)]|[-*])\s+/, '');
    const bold = t.match(/\*\*([^*]+)\*\*/);
    return plain(bold ? bold[1] : t.split(/[.:—–-]\s/)[0]).replace(/[.:]$/, '').trim();
  }).filter(Boolean);
}

export async function run(opt) {
  const dir = findDocsDir(opt);
  const files = listMarkdown(dir, { maxDepth: 4 }).filter((f) => !/[\\/](history|archive|архив|research)[\\/]/i.test(f) && !/changelog|readme/i.test(basename(f)));
  if (!files.length) die(EXIT.ARGS, `no Markdown files under ${dir}`);
  const checks = new Checks();
  const docs = files.map((f) => ({ f, rel: relative(dir, f).replace(/\\/g, '/'), text: readText(f) }));
  line('DOCS', `${dir}: ${docs.length} Markdown file(s)`);

  // main doc: gdd/one-pager/pitch by name, else the doc that has a pillars heading
  const main = docs.find((d) => /^(gdd|one[-_]?pager|pitch|game[-_]?design|design|гдд)\.md$/i.test(basename(d.f)))
    ?? docs.find((d) => headings(d.text).some((h) => /столп|pillar/i.test(h.text)));
  let pillars = [];
  if (!main) checks.warn('main-doc', 'no main design doc (gdd.md / one-pager.md / a doc with a Pillars section) — run `design init`');
  else {
    line('MAIN', main.rel);
    const hs = headings(main.text).map((h) => h.text).join(' | ');
    for (const [name, re] of MAIN_SECTIONS) {
      const ok = re.test(hs) || (name === 'pitch' && /^#\s.+\n+[^#\n]{20,}/m.test(main.text));
      (ok ? checks.pass.bind(checks) : checks.warn.bind(checks))('section', `${main.rel}: ${name} ${ok ? 'present' : 'missing'}`);
    }
    pillars = pillarsOf(main.text);
    if (!pillars.length) checks.warn('pillars', 'pillars section has no list items');
    else if (pillars.length < 3 || pillars.length > 5) checks.warn('pillars', `${pillars.length} pillars (${pillars.join('; ')}) — 3-5 experience pillars work as tiebreakers; more means none decides anything`);
    else checks.pass('pillars', `${pillars.length} pillars: ${pillars.join('; ')}`);
  }

  // system docs serve a pillar and are complete specs
  const sysDocs = docs.filter((d) => d !== main && /(^|\/)(systems?|game|mechanics?|механик|системы)\//i.test(d.rel));
  const pillarWords = pillars.map((p) => p.toLowerCase().split(/\s+/).filter((w) => w.length > 3).slice(0, 2).join(' ')).filter(Boolean);
  const noPillar = [], incomplete = [];
  for (const d of sysDocs) {
    if (/_template|шаблон/i.test(d.rel)) continue;
    const low = d.text.toLowerCase();
    if (!/столп|pillar/i.test(d.text) && !pillarWords.some((w) => low.includes(w))) noPillar.push(d.rel);
    const hs = headings(d.text).map((h) => h.text).join(' | ') + ' ' + d.text.slice(0, 4000);
    const miss = SPEC_PARTS.filter(([, re]) => !re.test(hs)).map(([n]) => n);
    if (miss.length) incomplete.push(`${d.rel} (no ${miss.join(', ')})`);
  }
  if (sysDocs.length) {
    if (noPillar.length) checks.warn('pillar-link', `${noPillar.length}/${sysDocs.length} system doc(s) never name the pillar they serve: ${noPillar.slice(0, 8).join(', ')}${noPillar.length > 8 ? ' …' : ''}`);
    else checks.pass('pillar-link', `all ${sysDocs.length} system docs reference a pillar`);
    if (incomplete.length) checks.warn('spec', `${incomplete.length} system doc(s) are not full specs: ${incomplete.slice(0, 6).join('; ')}${incomplete.length > 6 ? ' …' : ''}`);
    else checks.pass('spec', 'system docs have tuning knobs, edge cases and telemetry');
  }

  // placeholders & TBD inventory
  let nph = 0, ntodo = 0;
  const per = [];
  for (const d of docs) {
    const ph = placeholders(d.text);
    const n = ph.filter((p) => p.kind === 'number').length, t = ph.filter((p) => p.kind === 'todo').length;
    nph += n; ntodo += t;
    if (n || t) per.push({ d, n, t, ex: ph.filter((p) => p.kind === 'number').slice(0, 4).map((p) => `${p.text}@${p.line}`).join(', ') });
  }
  per.sort((a, b) => b.n + b.t - a.n - a.t);
  for (const p of opt.verbose ? per : per.slice(0, 8)) line('PLACEHOLDERS', `${p.d.rel}: ${p.n} number(s) awaiting approval${p.t ? `, ${p.t} TBD/TODO` : ''}${p.n ? ` (e.g. ${p.ex})` : ''}`);
  if (!opt.verbose && per.length > 8) line('PLACEHOLDERS', `… ${per.length - 8} more file(s) (--verbose lists all)`);
  line('INFO', `${nph} bracketed numbers awaiting approval, ${ntodo} TBD/TODO in total`);

  // broken relative links
  const broken = [];
  for (const d of docs) for (const l of links(d.text)) {
    if (/^(https?:|mailto:|#|res:\/\/|user:\/\/)/i.test(l.href)) continue;
    const target = decodeURIComponent(l.href.split('#')[0].split('?')[0]);
    if (!target) continue;
    if (!existsSync(join(dirname(d.f), target))) broken.push(`${d.rel}:${l.line} → ${l.href}`);
  }
  if (broken.length) checks.warn('links', `${broken.length} broken link(s): ${broken.slice(0, 8).join('; ')}${broken.length > 8 ? ' …' : ''}`);
  else checks.pass('links', 'all relative links resolve');

  // same parameter, different numbers in different docs (2-3 column "name | value" tables)
  const seen = new Map();
  for (const d of docs) for (const t of tables(d.text)) {
    if (t.header.length < 2 || t.header.length > 4 || /время|time|^t$|день|day|дата|date/i.test(plain(t.header[0]))) continue;
    for (const r of t.rows) {
      const key = plain(r.cells[0] ?? '').toLowerCase().replace(/\s+/g, ' ');
      const v = firstNumber(r.cells[1] ?? '');
      if (key.length < 4 || v === null) continue;
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push({ v, where: `${d.rel}:${r.line}`, raw: plain(r.cells[1]) });
    }
  }
  const conflicts = [...seen.entries()].filter(([, a]) => new Set(a.map((x) => x.where.split(':')[0])).size > 1 && new Set(a.map((x) => x.v)).size > 1);
  for (const [k, a] of conflicts.slice(0, 10)) checks.warn('conflict', `"${k}" has different numbers: ${a.map((x) => `${x.raw} (${x.where})`).join(' vs ')}`);
  if (!conflicts.length) checks.pass('conflict', 'no parameter appears with different numbers in different docs');

  // decision log
  const dec = docs.find((d) => /decision|решени/i.test(basename(d.f)) || headings(d.text).some((h) => /decision log|журнал решений/i.test(h.text)));
  if (!dec) checks.warn('decisions', 'no decision log (decisions.md): record date, decision, why, owner, cost of reversal');
  else {
    const dated = (dec.text.match(/\b20\d\d-\d\d-\d\d\b/g) ?? []).length;
    (dated ? checks.pass.bind(checks) : checks.warn.bind(checks))('decisions', `${dec.rel}: ${dated} dated entr${dated === 1 ? 'y' : 'ies'}`);
  }
  return checks.finish(`${docs.length} docs`);
}
