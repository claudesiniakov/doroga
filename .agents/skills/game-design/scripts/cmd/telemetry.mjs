// telemetry: playtest logs (JSONL from design_kit's DesignTelemetry or any game writing the same schema):
// sessions, FTUE funnel, milestone times, deaths, quit points; compared with optional targets.
// Event: {"t": ms|ISO, "session": "...", "player": "...", "event": "name", ...props | "props": {...}}
// Known events: session_start, session_end, ftue_step {index, step}, milestone {id}, death {where, cause}, purchase.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { summary } from '../lib/stats.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, fmt, pct, fmtTime, outDir, Checks } from '../lib/util.mjs';

// Godot's user:// on desktop for a project (respects custom user dir settings).
export function godotUserDir(projectRoot) {
  const pg = readFileSync(join(projectRoot, 'project.godot'), 'utf8');
  const name = (pg.match(/config\/name="([^"]*)"/) || [])[1] ?? 'project';
  const custom = /config\/use_custom_user_dir=true/.test(pg) ? (pg.match(/config\/custom_user_dir_name="([^"]*)"/) || [])[1] || name : null;
  const base = process.platform === 'win32' ? (process.env.APPDATA ?? join(os.homedir(), 'AppData', 'Roaming'))
    : process.platform === 'darwin' ? join(os.homedir(), 'Library', 'Application Support') : (process.env.XDG_DATA_HOME ?? join(os.homedir(), '.local', 'share'));
  return custom ? join(base, custom) : join(base, 'Godot', 'app_userdata', name);
}

function collectFiles(arg, opt) {
  let p = arg;
  if (!p && opt.project && existsSync(join(opt.project, 'project.godot'))) p = join(godotUserDir(opt.project), 'design_telemetry');
  if (!p && existsSync('project.godot')) p = join(godotUserDir('.'), 'design_telemetry');
  if (!p || !existsSync(p)) die(EXIT.ARGS, `no telemetry found${p ? ` at ${p}` : ''}. usage: design telemetry <events.jsonl|dir> [--targets t.json] — or --project <godot project> to read user://design_telemetry (Android: adb pull /sdcard/Android/data/<package>/files/design_telemetry)`);
  if (statSync(p).isDirectory()) return readdirSync(p).filter((f) => /\.jsonl?$/i.test(f)).map((f) => join(p, f));
  return [p];
}

export async function run(opt) {
  const files = collectFiles(opt._[0], opt);
  const events = [];
  let bad = 0;
  for (const f of files) for (const l of readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const e = JSON.parse(l);
      const props = e.props ?? {};
      const t = typeof e.t === 'number' ? e.t : Date.parse(e.t);
      events.push({ ...props, ...e, t, player: e.player ?? e.session ?? 'p', session: e.session ?? 's' });
    } catch { bad++; }
  }
  if (!events.length) die(EXIT.ARGS, `no events in ${files.join(', ')}`);
  events.sort((a, b) => a.t - b.t);
  const targets = opt.targets ? stripDocKeys(readJson(opt.targets)) : {};
  const checks = new Checks();
  const players = [...new Set(events.map((e) => e.player))];
  line('DATA', `${events.length} events from ${files.length} file(s), ${players.length} player(s)${bad ? `, ${bad} unreadable line(s)` : ''}`);

  // sessions
  const sess = new Map();
  for (const e of events) {
    const k = `${e.player}|${e.session}`;
    const s = sess.get(k) ?? { player: e.player, start: e.t, end: e.t, n: 0 };
    s.start = Math.min(s.start, e.t); s.end = Math.max(s.end, e.t); s.n++;
    sess.set(k, s);
  }
  const lens = [...sess.values()].map((s) => (s.end - s.start) / 1000);
  const sl = summary(lens);
  line('SESSIONS', `${sess.size} sessions; length p50 ${fmtTime(sl.p50)} p90 ${fmtTime(sl.p90)}; ${fmt(sess.size / players.length, 1)} per player`);
  if (targets.session_minutes) {
    const [lo, hi] = targets.session_minutes;
    (sl.p50 / 60 >= lo && sl.p50 / 60 <= hi ? checks.pass.bind(checks) : checks.warn.bind(checks))('session', `median session ${fmt(sl.p50 / 60, 1)} min vs target [${lo}, ${hi}]`);
  }

  // active time per player (sum of session lengths up to an event)
  const activeAt = (player, t) => [...sess.values()].filter((s) => s.player === player && s.start <= t).reduce((a, s) => a + (Math.min(s.end, t) - s.start) / 1000, 0);

  // FTUE funnel
  const steps = events.filter((e) => e.event === 'ftue_step');
  if (steps.length) {
    const byIdx = new Map();
    for (const e of steps) { const i = Number(e.index ?? 0); if (!byIdx.has(i)) byIdx.set(i, { name: e.step ?? `step ${i}`, players: new Set() }); byIdx.get(i).players.add(e.player); }
    const idx = [...byIdx.keys()].sort((a, b) => a - b);
    let prev = players.length, worst = null;
    for (const i of idx) {
      const n = byIdx.get(i).players.size, drop = prev ? 1 - n / prev : 0;
      line('FUNNEL', `${i} ${byIdx.get(i).name}: ${n}/${players.length} (${pct(n / players.length)}), drop from previous ${pct(drop)}`);
      if (!worst || drop > worst.drop) worst = { i, name: byIdx.get(i).name, drop };
      prev = n;
    }
    const done = byIdx.get(idx[idx.length - 1]).players.size / players.length;
    if (targets.ftue_completion !== undefined) (done >= targets.ftue_completion ? checks.pass.bind(checks) : checks.fail.bind(checks))('ftue', `FTUE completion ${pct(done)} vs target ${pct(targets.ftue_completion)}`);
    if (worst && worst.drop > 0.2) checks.warn('funnel', `biggest drop at step ${worst.i} "${worst.name}": ${pct(worst.drop)} of players who reached the previous step stop here — watch recordings of this step first`);
  }

  // milestones
  const ms = events.filter((e) => e.event === 'milestone');
  const ids = [...new Set(ms.map((e) => e.id))];
  for (const id of ids) {
    const per = players.map((p) => { const e = ms.find((x) => x.player === p && x.id === id); return e ? activeAt(p, e.t) / 60 : Infinity; });
    const s = summary(per);
    line('MILESTONE', `${id}: ${s.reached}/${s.n} players; active p50 ${fmt(s.p50, 1)} min, p90 ${fmt(s.p90, 1)} min`);
    const tgt = targets.milestones?.[id];
    if (tgt) (s.p50 >= tgt[0] && s.p50 <= tgt[1] ? checks.pass.bind(checks) : checks.warn.bind(checks))('milestone', `${id}: p50 ${fmt(s.p50, 1)} min vs model target [${tgt[0]}, ${tgt[1]}]`);
  }

  // deaths & quits
  const deaths = events.filter((e) => e.event === 'death');
  if (deaths.length) {
    const by = {};
    for (const d of deaths) { const k = `${d.where ?? '?'}${d.cause ? ` (${d.cause})` : ''}`; by[k] = (by[k] ?? 0) + 1; }
    line('DEATHS', Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ×${n}`).join('; '));
  }
  const quits = {};
  for (const p of players) {
    const last = events.filter((e) => e.player === p && e.event !== 'session_end').pop();
    if (last) { const k = `${last.event}${last.where ? ` @${last.where}` : last.id ? ` ${last.id}` : last.step ? ` ${last.step}` : ''}`; quits[k] = (quits[k] ?? 0) + 1; }
  }
  line('QUIT', `last thing each player did: ${Object.entries(quits).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ×${n}`).join('; ')}`);
  if (players.length < 5) checks.warn('sample', `${players.length} player(s): fine for spotting problems (Nielsen: 5 users find ~85%), not for balance numbers`);

  if (!opt['no-chart']) {
    const hist = {};
    for (const x of lens) { const b = Math.floor(x / 60); hist[b] = (hist[b] ?? 0) + 1; }
    const panels = [{ title: 'session length', xLabel: 'minutes', yLabel: 'sessions', yMin: 0, series: [{ name: 'sessions', type: 'bar', points: Object.entries(hist).map(([b, n]) => [Number(b) + 0.5, n]) }] }];
    if (steps.length) {
      const idx = [...new Set(steps.map((e) => Number(e.index ?? 0)))].sort((a, b) => a - b);
      panels.push({ title: 'FTUE funnel (share of players reaching each step)', xLabel: 'step index', yLabel: 'players', yMin: 0, yMax: 1,
        series: [{ name: 'reached', type: 'bar', points: idx.map((i) => [i, new Set(steps.filter((e) => Number(e.index ?? 0) === i).map((e) => e.player)).size / players.length]) }] });
    }
    const res = renderCharts(panels, join(outDir(opt, 'telemetry'), 'telemetry.png'), { title: `telemetry: ${players.length} players`, cols: panels.length, w: 560, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(`${players.length} players`);
}
