// comps: real-game precedents from data/cases.json and data/patterns.json.
//   design comps [--genre g] [--platform steam|mobile] [--pattern p] [query words]   list matching games
//   design comps --id balatro                                                         one game in full
//   design comps patterns [query]                                                     the pattern table
import { join } from 'node:path';
import { SKILL_DIR, EXIT, die, line, readJson, Checks } from '../lib/util.mjs';

const norm = (s) => String(s ?? '').toLowerCase();

export function loadData() {
  const cases = readJson(join(SKILL_DIR, 'data', 'cases.json'));
  const patterns = readJson(join(SKILL_DIR, 'data', 'patterns.json'));
  return { cases: cases.cases, patterns: patterns.patterns, snapshot: cases.snapshot };
}

function full(c, patterns) {
  line('CASE', `${c.name} (${c.year ?? "?"}) — ${c.dev}; ${c.platforms.join('/')}; ${c.genres.join(', ')}`);
  if (c.money) line('MONEY', c.money);
  if (c.dev_time) line('DEV', c.dev_time);
  if (c.loop) line('LOOP', c.loop);
  for (const d of c.decisions) line('DECISION', d);
  for (const n of c.numbers ?? []) line('NUMBER', n);
  for (const d of c.dont_copy ?? []) line('DONT-COPY', d);
  // Optional review fields (audit mode): how the game teaches, flows, handles currencies, feels, stages moments.
  for (const k of ['onboarding', 'flow', 'currencies', 'feel', 'moments']) if (c[k]) line(k.toUpperCase(), c[k]);
  // Measured first-session facts ([L] live, [V] video, [S] static; numbers in data/reference-games).
  for (const m of c.measured ?? []) line('MEASURED', m);
  for (const p of c.patterns) { const q = patterns.find((x) => x.id === p); if (q) line('PATTERN', `${q.id}: ${q.why} | fails when: ${q.fails}`); }
  for (const s of c.sources) line('SOURCE', s);
}

export async function run(opt) {
  const { cases, patterns, snapshot } = loadData();
  const checks = new Checks();
  if (opt._[0] === 'patterns') {
    const q = norm(opt._.slice(1).join(' '));
    const hits = patterns.filter((p) => !q || norm(JSON.stringify(p)).includes(q));
    for (const p of hits) line('PATTERN', `${p.id} — ${p.name} | proven by: ${p.games.map((g) => cases.find((c) => c.id === g)?.name ?? g).join(', ')} | why: ${p.why} | fails when: ${p.fails}`);
    if (!hits.length) checks.warn('patterns', `no pattern matches "${q}"`);
    return checks.finish(`${hits.length} pattern(s), snapshot ${snapshot}`);
  }
  if (opt.id) {
    const c = cases.find((x) => x.id === opt.id || norm(x.name).includes(norm(opt.id)));
    if (!c) die(EXIT.ARGS, `no case "${opt.id}". ids: ${cases.map((x) => x.id).join(', ')}`);
    full(c, patterns);
    return checks.finish(`${c.id}, snapshot ${snapshot}`);
  }
  let hits = cases;
  if (opt.genre) hits = hits.filter((c) => c.genres.some((g) => norm(g).includes(norm(opt.genre))));
  if (opt.platform) hits = hits.filter((c) => c.platforms.some((p) => norm(p).includes(norm(opt.platform))));
  if (opt.pattern) {
    const pq = norm(opt.pattern);
    const pids = patterns.filter((p) => norm(p.id).includes(pq) || norm(p.name).includes(pq) || norm(p.why).includes(pq)).map((p) => p.id);
    hits = hits.filter((c) => c.patterns.some((p) => pids.includes(p)));
  }
  const words = opt._.map(norm).filter(Boolean);
  if (words.length) hits = hits.filter((c) => { const t = norm(JSON.stringify(c)); return words.every((w) => t.includes(w)); });
  for (const c of hits) line('CASE', `${c.id} | ${c.name} (${c.year ?? "?"}) | ${c.genres.join(', ')} | ${c.platforms.join('/')} | ${c.money || '—'} | loop: ${c.loop || '—'}`);
  if (!hits.length) checks.warn('comps', 'no matching precedent in the local base — search the web (GDC Vault, Game Developer, Naavik, Deconstructor of Fun, howtomarketagame) and cite sources');
  else line('INFO', `${hits.length} case(s). Details + sources: design comps --id <id>. Tags: [V] official via press, [E] third-party estimate. Snapshot ${snapshot}.`);
  return checks.finish(`${hits.length} case(s)`);
}
