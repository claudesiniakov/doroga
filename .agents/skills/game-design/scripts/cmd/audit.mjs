// audit: a lead designer's review of a whole build, kept as files in one folder (default <project>/audit):
//   inventory.json - everything the player sees, does, earns or watches (templates/models/inventory.example.json)
//   teach.json / flow.json - the onboarding map and the screen graph (same files `design teach` / `flow` read)
//   report.md - the tickets (templates/docs/{ru,en}/audit-report.md)
// audit init   copies the templates (never overwrites; language from the project's docs, like `design init`)
// audit check  runs teach + flow in-process (ids teach.* / flow.*), cross-checks the inventory (inv.*), the player's
//              eye (eye.*), the first session against the references' corridors (corridor.*, audit/metrics.json)
//              and lints the report's tickets (report.*).
// audit corridor [--metrics f]   only the corridor: our first-session numbers vs data/reference-games.
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { readText } from '../lib/md.mjs';
import { parseReport, lintReport, mentions } from '../lib/report.mjs';
import { SKILL_DIR, EXIT, die, line, readJson, stripDocKeys, parseTime, outDir, genrePreset, Checks }
  from '../lib/util.mjs';
import { detectLang } from './init.mjs';
import { checkTeach, teachChart } from './teach.mjs';
import { checkFlow, flowChart } from './flow.mjs';
import { evaluateBlind } from './blind.mjs';
import { checkCorridor } from '../lib/corridor.mjs';
import { readFileSync } from 'node:fs';

const USAGE = 'usage: design audit init [--dir audit] [--lang ru|en]\n'
  + '       design audit check [--dir audit] [--report file] [--genre g]'
  + ' [--inventory f] [--teach f] [--flow f] [--reach f] [--metrics f]\n'
  + '       design audit corridor [--dir audit] [--metrics f]';
const FEATURE_FIELDS = ['pillar', 'verb', 'taught', 'feedback', 'failure', 'reward', 'frequency', 'telemetry'];
const arr = (v) => (Array.isArray(v) ? v : []);
const empty = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim())
  || (Array.isArray(v) && !v.length);
const isNone = (v) => empty(v) || /^(none|нет|-)$/i.test(String(v).trim());
const pathOpt = (v, def) => (v && v !== true ? resolve(String(v)) : def);

function roots(opt) {
  const root = resolve(opt.project && opt.project !== true ? opt.project : process.cwd());
  return { root, dir: resolve(root, opt.dir && opt.dir !== true ? opt.dir : 'audit') };
}

function init(opt) {
  const { root, dir } = roots(opt);
  if (opt.lang !== undefined && opt.lang !== 'ru' && opt.lang !== 'en') die(EXIT.ARGS, '--lang must be ru or en');
  const lang = opt.lang ?? detectLang(root);
  const tpl = join(SKILL_DIR, 'templates');
  const plan = [['inventory', 'inventory.json'], ['teach', 'teach.json'], ['flow', 'flow.json']]
    .map(([m, f]) => [join(tpl, 'models', `${m}.example.json`), join(dir, f)]);
  plan.push([join(tpl, 'docs', lang, 'audit-report.md'), join(dir, 'report.md')]);
  mkdirSync(dir, { recursive: true });
  const checks = new Checks();
  for (const [src, dst] of plan) {
    const rel = relative(root, dst) || dst;
    if (existsSync(dst)) { line('SKIP', `${rel} (exists; audit init never overwrites)`); continue; }
    copyFileSync(src, dst);
    line('WROTE', rel);
  }
  line('NEXT', 'inventory.json from code + docs + playing the build; teach.json and flow.json; record the core-loop'
    + ' transitions (design watch) and look at the sheets; tickets in report.md; then `design audit check`');
  checks.pass('init', `${lang} audit kit in ${relative(root, dir) || '.'}`);
  return checks.finish(lang);
}

function checkIds(kind, items, known, where, checks) {
  if (!items.length) return;
  if (!known) { checks.warn(kind, `no ${where}: ${items.length} inventory ${kind} not cross-checked`); return; }
  const lost = items.filter((x) => !known.has(x.id));
  for (const x of lost) {
    const at = `${x.name ? ` (${x.name})` : ''}${x.where ? ` at ${x.where}` : ''}`;
    checks.fail(kind, `${x.id}${at} is in the build but not in ${where}`);
  }
  if (!lost.length) checks.pass(kind, `all ${items.length} inventory ${kind} are in ${where}`);
}

function checkFeatures(inv, checks) {
  let bad = 0;
  for (const f of arr(inv.features)) {
    if (isNone(f.taught)) {
      bad++;
      checks.fail('features', `${f.id}: taught "${f.taught ?? ''}" — a feature nobody teaches is a feature`
        + ' nobody uses');
    }
    const miss = FEATURE_FIELDS.filter((k) => k !== 'taught' && empty(f[k]));
    if (miss.length) { bad++; checks.warn('features', `${f.id}: feature card misses ${miss.join(', ')}`); }
  }
  if (!bad && arr(inv.features).length) checks.pass('features', `${arr(inv.features).length} feature card(s) complete`);
}

// A "sink" that only grants a passive bonus (stars that raise stats by themselves) is not a spending choice.
const PASSIVE = /passive|пассивн|automatic|автоматическ|bonus only|только бонус/i;

function checkCurrencies(inv, checks, L) {
  const cur = arr(inv.currencies);
  let bad = 0;
  const f = (msg) => { bad++; checks.fail('currencies', msg); };
  const w = (msg) => { bad++; checks.warn('currencies', msg); };
  for (const c of cur) {
    // status: built (default) | planned (only in design docs) | unused (in code/save, never earned or spent)
    if (c.status === 'unused') f(`${c.id}: dead currency — in code/save but never earned or spent; cut it or ship it`);
    if (empty(c.faucets)) f(`${c.id}: no faucet — where does it come from?`);
    if (empty(c.sinks)) f(`${c.id}: no sink — it piles up and stops meaning anything`);
    else if (arr(c.sinks).every((s) => PASSIVE.test(String(s)))) {
      w(`${c.id}: its only "sink" is a passive bonus — nothing the player chooses to spend it on`);
    }
    const miss = ['meaning', 'shown', 'first_seen'].filter((k) => empty(c[k]));
    if (miss.length && c.status !== 'planned') w(`${c.id}: no ${miss.join(', ')}`);
  }
  const total = cur.filter((c) => c.status !== 'unused').length;
  if (total > L.max_total) {
    const planned = cur.filter((c) => c.status === 'planned').length;
    w(`${total} currencies built + planned (${planned} planned) — over ${L.max_total}, the genre's range by D7–D14`
      + ' in hits (economy.md §7): merge, or make layers share one');
  }
  const early = cur.filter((c) => parseTime(c.first_seen ?? '') <= L.first_session_minutes * 60);
  if (early.length > L.max_currencies) {
    w(`${early.length} currencies in the first ${L.first_session_minutes} min (${early.map((c) => c.id).join(', ')});`
      + ` limit ${L.max_currencies} — introduce them over sessions`);
  }
  const bySinks = new Map();
  for (const c of cur.filter((x) => !empty(x.sinks))) {
    const k = [...c.sinks].map(String).sort().join(' | ');
    bySinks.set(k, [...(bySinks.get(k) ?? []), c.id]);
  }
  for (const [k, ids] of bySinks) {
    if (ids.length > 1) w(`${ids.join(' and ')} have the same sinks (${k}) — merge candidates`);
  }
  if (bad || !cur.length) return;
  checks.pass('currencies', `${cur.length} currencies with faucets, sinks, meaning; ${early.length} in session 1`);
}

function checkMoments(inv, checks) {
  let bad = 0;
  for (const m of arr(inv.moments)) {
    if (m.importance === 'peak' && isNone(m.treatment)) {
      bad++;
      checks.fail('moments', `${m.id}${m.name ? ` (${m.name})` : ''} at ${m.at ?? '?'}: a peak moment with no treatment`
        + ' — the biggest beats need a cutscene / celebration / reveal');
    }
    if (empty(m.purpose)) {
      bad++;
      checks.warn('moments', `${m.id}: no purpose — what must the player feel or know after it?`);
    }
  }
  if (!bad && arr(inv.moments).length) checks.pass('moments', `${arr(inv.moments).length} moments, peaks treated`);
}

function checkTransitions(inv, checks, report) {
  let bad = 0;
  const w = (msg) => { bad++; checks.warn('transitions', msg); };
  for (const t of arr(inv.transitions)) {
    const name = `${t.id} (${t.from ?? '?'} → ${t.to ?? '?'})`;
    if (empty(t.watched)) w(`${name}: not watched — record it (design watch) and look at the frames`);
    if (empty(t.code)) w(`${name}: not traced in code (file:line)`);
    if (t.ok === undefined) w(`${name}: no verdict (ok: true|false)`);
    if (t.ok === false && !mentions(report, t)) {
      bad++;
      checks.fail('transitions', `${name} is marked broken (ok:false) but no report ticket mentions it`);
    }
  }
  const n = arr(inv.transitions).length;
  if (!bad && n) checks.pass('transitions', `${n} transitions watched and traced`);
}

function invLimits(inv, opt, teach) {
  const g = opt.genre ?? inv.genre ?? teach?.genre;
  const pre = genrePreset(g, { strict: opt.genre !== undefined && opt.genre !== true });
  return {
    first_session_minutes: Number(inv.first_session_minutes ?? pre?.loops?.session_min?.[0] ?? 10),
    max_currencies: Number(inv.limits?.max_currencies_first_session ?? teach?.limits?.max_currencies_first_session
      ?? pre?.onboarding?.max_currencies_first_session ?? 3),
    max_total: Number(inv.limits?.max_currencies_total ?? pre?.onboarding?.max_currencies_total ?? 8),
  };
}

function loadPart(file, what) {
  if (!existsSync(file)) { line('SKIP', `no ${file}: ${what} not checked`); return null; }
  return stripDocKeys(readJson(file));
}

function chartLine(r) { line(r.ok ? 'CHART' : 'WARN', r.ok ? r.png : `chart not rendered (${r.why})`); }

// teach + flow in-process as scopes "teach." / "flow."; returns their worst levels.
function runParts(opt, checks, teach, flow) {
  const charts = opt['no-chart'] ? null : outDir(opt, 'audit');
  const res = { teach: 'skipped', flow: 'skipped' };
  if (teach) {
    const tc = checks.scope('teach.');
    const r = checkTeach(teach, tc, { genre: opt.genre, file: 'teach.json' });
    if (charts) chartLine(teachChart(r.c, opt, charts, teach.name ?? 'teach'));
    res.teach = tc.worst;
  }
  if (flow) {
    const fc = checks.scope('flow.');
    const reach = opt.reach ? stripDocKeys(readJson(opt.reach)) : null;
    const r = checkFlow(flow, fc, { genre: opt.genre, reach, file: 'flow.json' });
    if (charts) chartLine(flowChart(r, opt, charts));
    res.flow = fc.worst;
  }
  return res;
}

// PNG height from the IHDR chunk (bytes 20..23), 0 when not a PNG.
function pngHeight(file) {
  try {
    const b = readFileSync(file);
    return b.readUInt32BE(0) === 0x89504e47 ? b.readUInt32BE(20) : 0;
  } catch { return 0; }
}

// The player's eye (eye.*): every check above is mechanical and passed on a build whose owner found the tutorial,
// texts, layout and smoothness awful (evals/wanderer-apk-2). A report is not accepted without: a blind read of
// full phone-size frames of the first run (blind/), the copy check (copy.json), frame pacing measured as shipped
// (frame-pacing.json from godot-vfx-juice `juice pacing --json`) and a comparison with top-grossing mobile games
// (references/real-games-screens.md). Each finding of those must be a ticket.
const TOP_GAMES = ['Legend of Mushroom', 'AFK Journey', 'AFK Arena', 'Whiteout', 'Capybara', 'Archero', 'Survivor.io',
  'Royal Match', 'Clash Royale', 'Last War', 'RAID', 'Watcher of Realms', 'Hero Wars', 'Brawl Stars', 'Genshin',
  // measured first sessions (data/reference-games, references/ftue-timelines.md)
  'Township', 'Gardenscapes', 'Kingdom Rush', 'Kingshot', 'Last Asylum', 'Path of Kings', 'Idle Cult', 'Backpack Brawl'];

function checkEye(dir, report, ec) {
  const text = report?.text ?? '';
  const bdir = join(dir, 'blind');
  const b = evaluateBlind(bdir);
  if (!b.found) ec.fail('blind', `no blind read in ${bdir} (references/blind-read.md): a fresh reader on full phone frames`);
  else {
    const frames = arr(readJson(join(bdir, 'frames.json'), {}).frames);
    const small = frames.filter((f) => pngHeight(f) && pngHeight(f) < 1000);
    if (small.length) ec.fail('frames', `${small.length} blind frame(s) under 1000 px tall: read full phone frames, not sheet cells`);
    const fails = b.items.filter((i) => i.level === 'FAIL');
    const missed = [...new Set(fails.map((f) => f.frame))].filter((f) => !text.includes(f));
    if (missed.length) {
      ec.fail('blind_ticket', `${fails.length} blind-read FAIL(s); frames not cited by any ticket: ${missed.slice(0, 6).join(', ')}`);
    } else ec.pass('blind', `${b.frames} frame(s) read blind, ${fails.length} FAIL(s), every frame ticketed`);
  }
  const copy = readJson(join(dir, 'copy.json'), null);
  if (!copy) ec.fail('copy', `no ${join(dir, 'copy.json')}: design copy --path <project> --json --out ${dir}`);
  else {
    const n = arr(copy.problems).filter((p) => p.level === 'FAIL').length;
    if (n && !/design copy|copy\.json/.test(text)) ec.fail('copy_ticket', `${n} copy FAIL(s), no ticket cites design copy`);
    else ec.pass('copy', `${copy.items} texts checked, ${n} FAIL(s)`);
  }
  const pacing = readJson(join(dir, 'frame-pacing.json'), null);
  if (!pacing) ec.fail('pacing', 'no frame-pacing.json: frame pacing not measured as shipped (godot-vfx-juice: juice pacing --json, fps cap and vsync on)');
  else ec.pass('pacing', `p99 ${pacing.p99_ms ?? '?'} ms, ${pacing.hitches_per_min ?? '?'} hitches/min (${pacing.where ?? '?'})`);
  const named = TOP_GAMES.filter((g) => text.includes(g));
  if (named.length < 3) ec.fail('reference', `the report names ${named.length} top-grossing mobile game(s) (< 3): compare each screen with references/real-games-screens.md`);
  else ec.pass('reference', `compared with ${named.join(', ')}`);
}

// The first session played like a player and measured (references/device-study.md) against the references'
// corridors. Missing metrics FAIL for mobile games: the corridor is the side-by-side the owner asked for.
function corridorPart(dir, inv, opt, cc) {
  const file = pathOpt(opt.metrics, join(dir, 'metrics.json'));
  if (!existsSync(file)) {
    if (/pc|steam|console|desktop|web/i.test(String(inv?.platform ?? ''))) {
      line('SKIP', `corridor: platform ${inv.platform} (the references are mobile first sessions)`);
      return;
    }
    cc.fail('metrics', `no ${file}: play the first session like a player and measure it (references/device-study.md,`
      + ' design device): the reference corridors need our numbers');
    return;
  }
  const r = checkCorridor(stripDocKeys(readJson(file)), (level, id, msg) => cc.add(level, id, msg));
  if (!r.checked) cc.warn('metrics', `${file} has none of the corridor metrics (device-study.md §5 schema)`);
}

function corridor(opt) {
  const { dir } = roots(opt);
  const checks = new Checks();
  const cc = checks.scope('corridor.');
  corridorPart(dir, readJson(join(dir, 'inventory.json'), {}), opt, cc);
  return checks.finish(`first session vs the reference corridors: ${cc.worst}`);
}

async function check(opt) {
  const { root, dir } = roots(opt);
  const invFile = pathOpt(opt.inventory, join(dir, 'inventory.json'));
  if (!existsSync(invFile)) die(EXIT.ARGS, `no ${invFile} — run \`design audit init\` first\n${USAGE}`);
  const inv = stripDocKeys(readJson(invFile));
  const teach = loadPart(pathOpt(opt.teach, join(dir, 'teach.json')), 'onboarding (teach)');
  const flow = loadPart(pathOpt(opt.flow, join(dir, 'flow.json')), 'screen flow');
  const reportFile = pathOpt(opt.report, join(dir, 'report.md'));
  const report = existsSync(reportFile) ? parseReport(readText(reportFile)) : null;
  line('AUDIT', `${inv.game ?? '?'} · build ${inv.build ?? '?'} · ${relative(root, dir) || dir}`);
  const checks = new Checks();
  const res = runParts(opt, checks, teach, flow);
  const ic = checks.scope('inv.');
  checkIds('screens', arr(inv.screens), flow && new Set(arr(flow.screens).map((s) => s.id)), 'flow.json', ic);
  checkIds('mechanics', arr(inv.mechanics), teach && new Set(arr(teach.mechanics).map((m) => m.id)), 'teach.json', ic);
  checkFeatures(inv, ic);
  checkCurrencies(inv, ic, invLimits(inv, opt, teach));
  checkMoments(inv, ic);
  checkTransitions(inv, ic, report);
  const ec = checks.scope('eye.');
  checkEye(dir, report, ec);
  const cc = checks.scope('corridor.');
  corridorPart(dir, inv, opt, cc);
  const failsElsewhere = checks.items.filter((c) => c.level === 'FAIL').length;
  const rc = checks.scope('report.');
  let t = { tickets: 0, blockers: 0 };
  if (report) {
    line('REPORT', `${relative(root, reportFile) || reportFile}: ${report.tickets.length} ticket(s), ${report.lang}`);
    t = lintReport(report, rc, { failsElsewhere });
  } else rc.warn('missing', `no report at ${reportFile} — write the tickets (audit init copies the template)`);
  return checks.finish(`${t.tickets} tickets (${t.blockers} blockers), teach ${res.teach}, flow ${res.flow},`
    + ` inventory ${ic.worst}, player's eye ${ec.worst}, corridor ${cc.worst}, report ${report ? rc.worst : 'missing'}`);
}

export async function run(opt) {
  const sub = opt._[0];
  if (sub === 'init') return init(opt);
  if (sub === 'check') return check(opt);
  if (sub === 'corridor') return corridor(opt);
  die(EXIT.ARGS, USAGE);
}
