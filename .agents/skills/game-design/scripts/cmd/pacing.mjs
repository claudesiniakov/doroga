// pacing: checks an FTUE / unlock timeline - time to fun, first meaningful choice, gaps without novelty,
// overload (too many new concepts at once), passive share (cutscenes/tutorial text), early monetization,
// session payoff. Input: timeline JSON or a Markdown doc with a "time | what happens | (teaches)" table.
import { existsSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { tables, readText, plain } from '../lib/md.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, num, fmtTime, parseTime, outDir, Checks } from '../lib/util.mjs';

export const TYPES = ['mechanic', 'choice', 'reward', 'unlock', 'system', 'goal', 'story', 'cutscene', 'tutorial', 'social', 'monetization'];
const ACTIVE = new Set(['mechanic', 'choice']);
const NEW_CONCEPT = new Set(['mechanic', 'system', 'unlock']);
const PAYOFF = new Set(['reward', 'unlock', 'goal']);
const PASSIVE = new Set(['cutscene', 'tutorial', 'story']);

// keyword -> type (ru + en); first match wins, order matters. A heuristic: it cannot read negation
// ("no ad yet" still says "ad"), so the output asks for an explicit Type column.
const KEYWORDS = [
  ['cutscene', /катсцен|cutscene|камера (поднима|отлета)|cinematic|заставк|чёрный экран|черный экран|логотип|title screen|intro movie/i],
  ['choice', /выбор|выбери|развилк|решени|choice|choose|decide|decision|fork|свайп/i],
  ['mechanic', /бой|удар|прыж|атак|волк|враг|тварь|элит|fight|combat|jump|attack|enemy|ability|dodge|shoot|стрел(?!к)/i],
  ['tutorial', /подсказк|обучени|туториал|tutorial|hint|tooltip|стрелк/i],
  ['reward', /наград|сундук|добыч|лут|итог|trophy|reward|loot|chest|сума/i],
  ['monetization', /реклам|ролик[а-я]* ×|×2 за|покупк|магазин за деньги|paywall|ads?|interstitial|purchase|iap|offer|оффер|подписк/i],
  ['unlock', /открыт|разблок|unlock|opens|новый регион|new area|доступ/i],
  ['system', /лагерь|город|система|прокачк|заточк|кузн|talent|upgrade|camp|meta|служб|дозор|гильди|guild|клан|clan/i],
  ['social', /друз|друг|social|friend|pvp|рейтинг|leaderboard|бот/i],
  ['goal', /цель|квест|задани|маяк|boss|босс|страж|вожак|goal|quest|mission/i],
  ['story', /сюжет|история|story|lore|диалог|dialog/i],
];
export function inferType(text) {
  for (const [t, re] of KEYWORDS) if (re.test(text)) return t;
  return 'mechanic';
}

function fromMarkdown(file) {
  const text = readText(file);
  const out = [];
  for (const t of tables(text)) {
    const h = t.header.map((x) => plain(x).toLowerCase());
    const ti = h.findIndex((x) => /^(время|time|t|когда|when|мин|min|минута)$/.test(x) || /время|time/.test(x));
    const wi = h.findIndex((x, i) => i !== ti && /что|what|event|событи|происходит|happens|step|шаг/.test(x));
    if (ti < 0 || wi < 0) continue;
    const yi = h.findIndex((x) => /^(тип|type|kind)$/.test(x));
    const li = h.findIndex((x) => /учит|teach|learn|цель|purpose/.test(x));
    for (const r of t.rows) {
      const tt = parseTime(plain(r.cells[ti] ?? ''));
      if (Number.isNaN(tt)) continue;
      const what = plain(r.cells[wi] ?? '');
      const teaches = li >= 0 ? plain(r.cells[li] ?? '') : '';
      const type = yi >= 0 && TYPES.includes(plain(r.cells[yi]).toLowerCase()) ? plain(r.cells[yi]).toLowerCase() : inferType(`${what} ${teaches}`);
      out.push({ t: tt, what, teaches, type, inferred: yi < 0, line: r.line });
    }
  }
  if (!out.length) die(EXIT.ARGS, `${file}: no table with a time column ("Время"/"Time") and an event column ("Что происходит"/"What")`);
  return { name: file, events: out };
}

export async function run(opt) {
  const file = opt._[0];
  if (!file || !existsSync(file)) die(EXIT.ARGS, 'usage: design pacing <timeline.json|doc.md> [--session 6] [--max-gap 90] [--window 60] [--max-new 3]');
  let tl;
  if (extname(file).toLowerCase() === '.md') tl = fromMarkdown(file);
  else {
    const j = stripDocKeys(readJson(file));
    tl = Array.isArray(j) ? { events: j } : j;
    tl.events = tl.events.map((e) => ({ ...e, t: parseTime(e.t), type: e.type ?? inferType(`${e.what ?? ''} ${e.teaches ?? ''}`), inferred: !e.type }));
  }
  const L = { session_minutes: 6, time_to_fun: 60, first_choice: 120, max_gap_early: 90, max_gap_mid: 180, max_gap_late: 300, window: 60, max_new: 3, passive_share: 0.25, ...(tl.limits ?? {}) };
  if (opt.session !== undefined) L.session_minutes = num(opt.session);
  if (opt['max-gap'] !== undefined) L.max_gap_early = num(opt['max-gap']);
  if (opt.window !== undefined) L.window = num(opt.window);
  if (opt['max-new'] !== undefined) L.max_new = num(opt['max-new']);
  const ev = tl.events.filter((e) => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  const checks = new Checks();
  const inferred = ev.filter((e) => e.inferred).length;
  line('TIMELINE', `${tl.name ?? file}: ${ev.length} events over ${fmtTime(ev[ev.length - 1]?.t ?? 0)}${inferred ? `; ${inferred} types inferred from text (add a "Type"/"Тип" column to be exact)` : ''}`);
  for (const e of ev) line('EVENT', `${fmtTime(e.t)} ${e.type}${e.inferred ? '?' : ''}: ${e.what}${e.teaches ? ` → ${e.teaches}` : ''}`);

  const firstActive = ev.find((e) => ACTIVE.has(e.type));
  if (!firstActive) checks.fail('time-to-fun', 'no active play (mechanic/choice) in the timeline');
  else if (firstActive.t > L.time_to_fun * 3) checks.fail('time-to-fun', `first active play at ${fmtTime(firstActive.t)} (> ${fmtTime(L.time_to_fun * 3)}): players are watching, not playing`);
  else if (firstActive.t > L.time_to_fun) checks.warn('time-to-fun', `first active play at ${fmtTime(firstActive.t)}, target < ${fmtTime(L.time_to_fun)}`);
  else checks.pass('time-to-fun', `first active play at ${fmtTime(firstActive.t)} (${firstActive.what})`);

  const firstChoice = ev.find((e) => e.type === 'choice');
  if (!firstChoice) checks.warn('choice', 'no meaningful choice in the timeline (Meier: a game is a series of interesting decisions)');
  else (firstChoice.t <= L.first_choice ? checks.pass.bind(checks) : checks.warn.bind(checks))('choice', `first choice at ${fmtTime(firstChoice.t)} (${firstChoice.what}); target ≤ ${fmtTime(L.first_choice)}`);

  // gaps without anything new
  const gapLimit = (t) => (t < 600 ? L.max_gap_early : t < 1800 ? L.max_gap_mid : L.max_gap_late);
  const spans = [];
  for (let i = 1; i < ev.length; i++) {
    const g = ev[i].t - ev[i - 1].t;
    if (g > gapLimit(ev[i - 1].t)) {
      spans.push({ x0: ev[i - 1].t / 60, x1: ev[i].t / 60, label: 'gap' });
      checks.warn('gap', `${fmtTime(ev[i - 1].t)}–${fmtTime(ev[i].t)}: ${fmtTime(g)} with nothing new (limit ${fmtTime(gapLimit(ev[i - 1].t))} at this point) — fill with a new enemy, choice, reward or twist`);
    }
  }
  if (!spans.length) checks.pass('gap', 'no long stretch without something new');

  // overload: new concepts inside a sliding window
  let worst = null;
  for (const e of ev) {
    const inWin = ev.filter((x) => x.t >= e.t && x.t < e.t + L.window && NEW_CONCEPT.has(x.type));
    if (inWin.length > L.max_new && (!worst || inWin.length > worst.n)) worst = { t: e.t, n: inWin.length, list: inWin.map((x) => x.what) };
  }
  if (worst) checks.warn('overload', `${worst.n} new mechanics/systems/unlocks within ${L.window}s from ${fmtTime(worst.t)}: ${worst.list.join('; ')} — one concept at a time (Hodent), spread across sessions`);
  else checks.pass('overload', `≤ ${L.max_new} new concepts per ${L.window}s`);

  // passive share in the first 5 minutes
  const first5 = ev.filter((e) => e.t < 300);
  const passive = first5.filter((e) => PASSIVE.has(e.type)).reduce((s, e) => s + (num(e.duration) ?? (e.type === 'cutscene' ? 10 : 5)), 0);
  const share = passive / Math.min(300, Math.max(ev[ev.length - 1]?.t ?? 300, 60));
  (share > L.passive_share ? checks.warn.bind(checks) : checks.pass.bind(checks))('passive', `~${Math.round(share * 100)}% of the first 5 min is watching/reading (cutscenes, tutorial text, story; limit ${Math.round(L.passive_share * 100)}%)`);

  // monetization inside the first session
  const sess = L.session_minutes * 60;
  const earlyMoney = ev.filter((e) => e.type === 'monetization' && e.t < sess);
  if (earlyMoney.length) checks.warn('monetization', `monetization in the first session (${earlyMoney.map((e) => `${fmtTime(e.t)} ${e.what}`).join('; ')}) — interstitials/offers before the first payoff hurt D1`);

  const payoff = ev.find((e) => PAYOFF.has(e.type) && e.t <= sess);
  (payoff ? checks.pass.bind(checks) : checks.warn.bind(checks))('session-payoff', payoff ? `first session (${L.session_minutes} min) closes on a payoff: ${fmtTime(payoff.t)} ${payoff.what}` : `no reward/unlock/goal inside the first ${L.session_minutes}-min session — it must close on a payoff`);

  if (!opt['no-chart']) {
    const types = TYPES.filter((t) => ev.some((e) => e.type === t));
    const series = types.map((t) => ({ name: t, type: 'dots', points: ev.filter((e) => e.type === t).map((e) => [e.t / 60, types.indexOf(t) + 1]) }));
    const maxMin = Math.ceil((ev[ev.length - 1]?.t ?? 60) / 60);
    const perMin = Array.from({ length: maxMin + 1 }, (_, m) => [m + 0.5, ev.filter((e) => e.t >= m * 60 && e.t < (m + 1) * 60).length]);
    const dir = outDir(opt, 'pacing');
    const res = renderCharts([
      { title: 'events by type (rows) over time', xLabel: 'minutes', xMin: 0, xMax: maxMin + 1, yLabel: '', yTicks: types.map((t, i) => ({ v: i + 1, label: t })), yMin: 0, yMax: types.length + 1, series, spans, markers: [{ x: L.session_minutes, label: 'end of session 1' }] },
      { title: 'new things per minute', xLabel: 'minutes', yLabel: 'events', yMin: 0, xMin: 0, xMax: maxMin + 1, series: [{ name: 'events/min', type: 'bar', points: perMin }] },
    ], join(dir, 'pacing.png'), { title: `pacing: ${basename(String(tl.name ?? file))}`, h: 280, w: 900, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(`${ev.length} events`);
}
