// Audit report (templates/docs/{ru,en}/audit-report.md): tickets are "### D-NN [severity] title" headings with
// six labelled lines; a summary table lists the same ids. A ticket must stand on its own: the next agent fixes
// from it without asking, so the checks look for evidence, a precedent, an acceptance test and a fix owner.
import { section, tables, plain } from './md.mjs';

export const SEVERITY = { ru: ['блокер', 'важно', 'мелочь'], en: ['blocker', 'major', 'minor'] };
export const FIELDS = [
  { key: 'observed', ru: 'Что видно', en: 'Observed' },
  { key: 'why', ru: 'Почему плохо', en: 'Why' },
  { key: 'should', ru: 'Как надо', en: 'Should' },
  { key: 'accept', ru: 'Приёмка', en: 'Acceptance' },
  { key: 'owner', ru: 'Чинит', en: 'Fix owner' },
  { key: 'decision', ru: 'Решение владельца', en: 'Owner decision' },
];
export const OWNERS = ['game-design', 'godot-cutscenes', 'godot-tutorial', 'godot-mobile-ui', 'godot-vfx-juice',
  'godot-game-audio', 'godot-character-animation', 'godot-3d-assets', 'код проекта', 'project code'];
const TICKET = /^###\s+(D-\d+)\s*\[([^\]]*)\]\s*(.*)$/;
const PRECEDENT = /\[(?:V|E|GF)\]/;
// A source for the "why": a link, a skill reference file / section, or a name from the design canon.
const SOURCE = new RegExp('https?://\\S+|references/[\\w-]+\\.md|§\\s*\\d|\\b(?:Schell|Koster|Hodent|Swink|Sylvester|'
  + 'Fullerton|Salen|Zimmerman|Rogers|Adams|Dormans|Rouse|Sellers|Hunicke|LeBlanc|Csikszentmihalyi|Miyamoto|Sakurai|'
  + 'Nielsen|Norman|GDC|Lens|canon)\\b|линз|канон', 'i');
// Evidence for "observed": file:line, a frame / sheet .png, a CLI run, or a measured number with a unit.
const EVIDENCE = new RegExp('[\\w./\\\\-]+\\.\\w{1,5}:\\d+|\\.png\\b|`?design \\w+|DESIGN \\w+|RESULT|'
  + '\\d+(?:[.,]\\d+)?\\s*(?:s|с|сек|ms|мс|taps?|тап\\w*|мин|min|%|fps|px|кадр\\w*|frames?)'
  + '(?![\\wа-яё])', 'i');
const PLACEHOLDER = /<[^<>\n]{1,120}>/; // a template <placeholder> left unfilled

const norm = (s) => s.toLowerCase().replace(/ё/g, 'е');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LABELS = FIELDS.flatMap((f) => [f.ru, f.en].map((l) => ({ key: f.key,
  re: new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*)?${reEsc(norm(l))}(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.*)$`) })));

// Labelled fields of one ticket body; a field runs until the next label line.
function fieldsOf(body) {
  const out = {};
  let cur = null;
  for (const raw of body) {
    const hit = LABELS.map((l) => ({ l, m: norm(raw).match(l.re) })).find((x) => x.m);
    if (hit) {
      cur = hit.l.key;
      out[cur] = raw.slice(raw.length - hit.m[1].length); // same offset in the original (norm keeps the length)
    } else if (cur && raw.trim()) out[cur] += `\n${raw}`;
  }
  return out;
}

function summaryIds(text) {
  const sum = section(text, /^(сводка|summary)(?![\wа-яё])/i);
  if (!sum) return null;
  const first = tables(sum.body).flatMap((t) => t.rows.map((r) => plain(r.cells[0] ?? '')));
  return first.filter((c) => /^D-\d+$/.test(c));
}

export function parseReport(text) {
  const tickets = [];
  let cur = null;
  text.split(/\r?\n/).forEach((l, i) => {
    if (/^#{1,6}\s/.test(l)) {
      if (cur) tickets.push(cur);
      const m = l.match(TICKET);
      cur = m ? { id: m[1], severity: m[2].trim().toLowerCase(), title: m[3].trim(), line: i + 1, body: [] } : null;
    } else if (cur) cur.body.push(l);
  });
  if (cur) tickets.push(cur);
  for (const t of tickets) { t.fields = fieldsOf(t.body); t.text = `${t.title}\n${t.body.join('\n')}`; }
  const cyr = (text.match(/[а-яё]/gi) ?? []).length, lat = (text.match(/[a-z]/gi) ?? []).length;
  return { text, tickets, lang: cyr > lat * 0.4 ? 'ru' : 'en', summaryIds: summaryIds(text) };
}

// Does any ticket mention this id (as a whole word) or "from → to"?
export function mentions(report, { id, from, to }) {
  if (!report) return false;
  const res = [];
  if (id) res.push(new RegExp(`(^|[^\\wа-яё])${reEsc(id)}($|[^\\wа-яё])`, 'i'));
  if (from && to) res.push(new RegExp(`${reEsc(from)}\\s*(?:→|->|=>|—>|–>)\\s*${reEsc(to)}`, 'i'));
  return report.tickets.some((t) => res.some((re) => re.test(t.text)));
}

const label = (key, lang) => FIELDS.find((f) => f.key === key)[lang];
const blank = (v) => !v || !v.replace(new RegExp(PLACEHOLDER.source, 'g'), '').replace(/[\s`*_|—–:-]/g, '');

function lintTicket(t, lang, checks, bad) {
  for (const f of FIELDS.filter((x) => blank(t.fields[x.key]))) {
    bad.fields++;
    checks.fail('fields', `${t.id}: no "${f[lang]}:" line (or only the template placeholder)`);
  }
  if (Object.values(t.fields).some((v) => PLACEHOLDER.test(v))) {
    bad.placeholder++;
    checks.warn('placeholder', `${t.id}: template <placeholders> left in the ticket`);
  }
  const why = t.fields.why ?? '';
  if (!blank(why) && (!PRECEDENT.test(why) || !SOURCE.test(why))) {
    bad.precedent++;
    checks.warn('precedent', `${t.id}: "${label('why', lang)}" needs a precedent tag [V]|[E]|[GF] and a link or a canon`
      + ` reference${PRECEDENT.test(why) ? ' (tag found, no source)' : ''}`);
  }
  if (!blank(t.fields.observed) && !EVIDENCE.test(t.fields.observed)) {
    bad.evidence++;
    checks.warn('evidence', `${t.id}: "${label('observed', lang)}" has no file:line, frame .png or CLI number`);
  }
  const owner = norm(String(t.fields.owner ?? '').replace(/`/g, ''));
  if (!blank(owner) && !OWNERS.some((o) => owner.includes(norm(o)))) {
    bad.owner++;
    checks.warn('owner', `${t.id}: "${label('owner', lang)}" is "${owner.trim()}" — use one of ${OWNERS.join(', ')}`);
  }
}

function lintTickets(tickets, lang, checks) {
  const sev = [...SEVERITY.ru, ...SEVERITY.en];
  const seen = new Set();
  let bad = 0;
  for (const t of tickets) {
    if (seen.has(t.id)) { bad++; checks.fail('tickets', `duplicate ticket id ${t.id} (line ${t.line})`); }
    seen.add(t.id);
    if (sev.includes(t.severity)) continue;
    bad++;
    checks.warn('tickets', `${t.id}: severity "${t.severity}" — use ${SEVERITY[lang].join(' | ')}`);
  }
  return bad;
}

// Report checks into `checks` (a scope). failsElsewhere: FAIL checks from teach/flow/inventory.
export function lintReport(report, checks, { failsElsewhere = 0 } = {}) {
  const { tickets, lang } = report;
  const blockers = tickets.filter((t) => t.severity === 'блокер' || t.severity === 'blocker');
  const badT = lintTickets(tickets, lang, checks);
  if (!tickets.length) checks.warn('tickets', 'no tickets (### D-01 [severity] title)');
  else if (!badT) checks.pass('tickets', `${tickets.length} tickets (${blockers.length} blockers)`);
  const bad = { fields: 0, placeholder: 0, precedent: 0, evidence: 0, owner: 0 };
  for (const t of tickets) lintTicket(t, lang, checks, bad);
  if (tickets.length && !bad.fields) {
    checks.pass('fields', `every ticket has the six fields (${FIELDS.map((f) => f[lang]).join(' / ')})`);
  }
  if (tickets.length && !bad.precedent && !bad.evidence && !bad.owner) {
    checks.pass('evidence', 'every ticket has evidence, a sourced precedent and a known fix owner');
  }
  if (failsElsewhere && !blockers.length) {
    checks.warn('blocker', `no blocker ticket, but the audit has ${failsElsewhere} FAIL check(s)`
      + ' — triage them into tickets');
  }
  checkSummary(report, checks);
  return { tickets: tickets.length, blockers: blockers.length };
}

function checkSummary(report, checks) {
  if (!report.tickets.length) return;
  if (!report.summaryIds) {
    checks.warn('summary', 'no summary table (## Сводка / ## Summary with ticket ids)');
    return;
  }
  const ids = new Set(report.tickets.map((t) => t.id)), rows = new Set(report.summaryIds);
  const extra = [...rows].filter((x) => !ids.has(x)), absent = [...ids].filter((x) => !rows.has(x));
  if (!extra.length && !absent.length) {
    checks.pass('summary', `summary table lists all ${ids.size} tickets`);
    return;
  }
  const notIn = absent.length ? ` not in the table ${absent.join(', ')};` : '';
  const noTicket = extra.length ? ` no ticket for ${extra.join(', ')}` : '';
  checks.warn('summary', `summary table and tickets differ:${notIn}${noTicket}`);
}
