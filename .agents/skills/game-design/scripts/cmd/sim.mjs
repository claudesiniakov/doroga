// sim: Machinations-lite simulation of an economy/progression model over calendar days and play sessions,
// per player persona and random seed. Reports time to milestones (p50/p90), walls (active time without
// progress), a faucet/sink ledger per currency, and checks targets. Model format: references/economy.md and
// templates/models/economy.example.json.
import { join } from 'node:path';
import { compile } from '../lib/expr.mjs';
import { rng, summary } from '../lib/stats.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, num, list, fmt, fmtTime, outDir, Checks, writeJson } from '../lib/util.mjs';

const DEFAULT_PERSONAS = {
  casual: { sessions_per_day: 3, session_minutes: 5, policy: 'cheapest' },
  core: { sessions_per_day: 5, session_minutes: 10, policy: 'value' },
};

function usesRandom(model) {
  return /random\(|chance\(/.test(JSON.stringify(model)) || (model.flows ?? []).some((f) => f.chance !== undefined);
}

function prepare(model) {
  const flows = (model.flows ?? []).map((f) => ({
    ...f, when: f.when ?? 'active',
    rateFn: f.rate !== undefined ? compile(f.rate) : null,
    everyFn: f.every !== undefined ? compile(f.every) : null,
    chanceFn: f.chance !== undefined ? compile(f.chance) : null,
    adds: Object.entries(f.add ?? {}).map(([k, e]) => [k, compile(e)]),
  }));
  for (const f of flows) if (!f.rateFn && !f.everyFn) die(EXIT.ARGS, `flow ${f.id}: needs "rate" (per second) or "every" (seconds)`);
  const actions = (model.actions ?? []).map((a) => ({
    ...a,
    costs: Object.entries(a.cost ?? {}).map(([k, e]) => [k, compile(e)]),
    effects: Object.entries(a.effect ?? {}).map(([k, e]) => [k, compile(e)]),
    sets: Object.entries(a.set ?? {}).map(([k, e]) => [k, compile(e)]),
    reqFn: a.requires ? compile(a.requires) : null,
    valueFn: a.value !== undefined ? compile(a.value) : null,
    progress: a.progress ?? true,
  }));
  const milestones = (model.milestones ?? []).map((m) => ({ ...m, fn: compile(m.when) }));
  const derived = Object.entries(model.derived ?? {}).map(([k, e]) => [k, compile(e)]);
  return { flows, actions, milestones, derived };
}

function simulate(model, P, persona, seed) {
  const r = rng(seed);
  const t = model.time ?? {};
  const days = t.days ?? 7, tick = t.tick_seconds ?? 5;
  const dayStart = t.day_start_hour ?? 8, dayEnd = t.day_end_hour ?? 23;
  const spd = persona.sessions_per_day ?? 4, smin = persona.session_minutes ?? 6;
  const prices = model.prices ?? {};
  const currencies = model.currencies ?? Object.keys(model.vars ?? {}).filter((k) => /gold|coin|gem|cash|money|soft|hard|currency|crystal|diamond|token|золот|монет|кристал/i.test(k));
  const v = { ...(model.vars ?? {}) };
  const counts = Object.fromEntries(P.actions.map((a) => [a.id, 0]));
  const ctx = { rng: r };
  const refresh = () => {
    Object.assign(ctx, v);
    for (const a of P.actions) ctx[`${a.id}_n`] = counts[a.id];
    for (const [k, fn] of P.derived) ctx[k] = fn(ctx);
  };
  const ledger = Object.fromEntries(currencies.map((c) => [c, { in: 0, out: 0, spentOn: {} }]));
  const book = (k, delta, source) => {
    if (!ledger[k]) return;
    if (delta > 0) ledger[k].in += delta;
    else { ledger[k].out += -delta; ledger[k].spentOn[source] = (ledger[k].spentOn[source] ?? 0) - delta; }
  };
  const hit = {};
  const progressTimes = [0];
  const series = Object.fromEntries([...currencies, ...(model.chart_vars ?? [])].map((k) => [k, []]));
  let active = 0, lastProgress = 0, usd = 0, starved = {};
  const fireFlow = (f, times, source) => {
    // times: number of firings (may be fractional for continuous rate); negative adds need the balance
    if (times <= 0) return;
    const deltas = f.adds.map(([k, fn]) => [k, fn(ctx) * times]);
    for (const [k, d] of deltas) if (d < 0 && (v[k] ?? 0) + d < -1e-9) { starved[f.id] = (starved[f.id] ?? 0) + 1; return; }
    for (const [k, d] of deltas) { v[k] = (v[k] ?? 0) + d; book(k, d, source); }
    refresh();
  };
  const markProgress = () => { if (active - lastProgress > 0) progressTimes.push(active); lastProgress = active; };
  const costOf = (a) => a.costs.map(([k, fn]) => [k, fn({ ...ctx, n: counts[a.id] })]);
  const affordable = (a) => {
    if (a.max !== undefined && counts[a.id] >= a.max) return false;
    if (a.reqFn && !a.reqFn({ ...ctx, n: counts[a.id] })) return false;
    return costOf(a).every(([k, c]) => (v[k] ?? 0) >= c - 1e-9);
  };
  const buy = (a) => {
    const cost = costOf(a);
    for (const [k, c] of cost) { v[k] -= c; book(k, -c, a.id); }
    const c2 = { ...ctx, n: counts[a.id] };
    const eff = a.effects.map(([k, fn]) => [k, fn(c2)]);
    const sets = a.sets.map(([k, fn]) => [k, fn(c2)]);
    for (const [k, d] of eff) { v[k] = (v[k] ?? 0) + d; book(k, d, a.id); }
    for (const [k, x] of sets) v[k] = x;
    counts[a.id]++;
    refresh();
    if (a.progress) markProgress();
  };
  const norm = (cost) => cost.reduce((s, [k, c]) => s + c * (prices[k] ?? 1), 0);
  const policy = persona.policy ?? 'cheapest';
  const priority = persona.priority ?? P.actions.map((a) => a.id);
  const spend = () => {
    for (let guard = 0; guard < 200; guard++) {
      const auto = P.actions.find((a) => a.auto && affordable(a));
      if (auto) { buy(auto); continue; }
      if (policy === 'none') return;
      const cand = P.actions.filter((a) => !a.auto && !(persona.skip ?? []).includes(a.id) && affordable(a));
      if (!cand.length) return;
      let pick;
      if (policy === 'priority') pick = priority.map((id) => cand.find((a) => a.id === id)).find(Boolean);
      else if (policy === 'value') pick = cand.map((a) => ({ a, s: (a.valueFn ? a.valueFn({ ...ctx, n: counts[a.id] }) : 1) / Math.max(norm(costOf(a)), 1e-9) })).sort((x, y) => y.s - x.s)[0]?.a;
      else pick = cand.map((a) => ({ a, c: norm(costOf(a)) })).sort((x, y) => x.c - y.c)[0]?.a;
      if (!pick) return;
      buy(pick);
    }
  };
  const checkMilestones = (day, session) => {
    for (const m of P.milestones) if (!(m.id in hit) && m.fn(ctx)) {
      hit[m.id] = { active, day, session };
      markProgress();
    }
  };
  const sample = () => { for (const k of Object.keys(series)) series[k].push([active / 60, v[k] ?? ctx[k] ?? 0]); };

  refresh();
  const gap = (dayEnd - dayStart) * 3600 / spd;
  let lastEnd = null; // absolute seconds
  for (let day = 1; day <= days; day++) {
    for (let s = 0; s < spd; s++) {
      const startAbs = ((day - 1) * 24 + dayStart) * 3600 + s * gap;
      if (lastEnd !== null) {
        const away = startAbs - lastEnd;
        for (const f of P.flows) if (f.when === 'offline' || f.when === 'always') {
          const span = Math.min(away, (f.cap_hours ?? Infinity) * 3600);
          const times = f.rateFn ? f.rateFn(ctx) * span : span / Math.max(f.everyFn(ctx), 1e-9);
          fireFlow(f, f.chanceFn ? times * f.chanceFn(ctx) : times, f.id);
        }
      }
      for (const g of persona.grants ?? []) if (g.day === day && s === 0) {
        for (const [k, x] of Object.entries(g.add ?? {})) { v[k] = (v[k] ?? 0) + x; book(k, x, 'purchase'); }
        usd += g.usd ?? 0;
        refresh();
      }
      spend();
      checkMilestones(day, s + 1);
      const acc = {};
      const sampleEvery = Math.max(1, Math.round(30 / tick));
      let ticks = 0;
      for (let el = 0; el < smin * 60; el += tick) {
        for (const f of P.flows) if (f.when === 'active' || f.when === 'always') {
          if (f.rateFn) { fireFlow(f, f.rateFn(ctx) * tick, f.id); continue; }
          acc[f.id] = (acc[f.id] ?? 0) + tick / Math.max(f.everyFn(ctx), 1e-9);
          let k = Math.floor(acc[f.id]);
          acc[f.id] -= k;
          if (f.chanceFn) { const p = f.chanceFn(ctx); let hits = 0; for (let i = 0; i < k; i++) if (r() < p) hits++; k = hits; }
          fireFlow(f, k, f.id);
        }
        active += tick;
        spend();
        checkMilestones(day, s + 1);
        if (++ticks % sampleEvery === 0) sample();
      }
      lastEnd = startAbs + smin * 60;
    }
  }
  progressTimes.push(active);
  const gaps = [];
  for (let i = 1; i < progressTimes.length; i++) gaps.push({ from: progressTimes[i - 1], to: progressTimes[i], len: progressTimes[i] - progressTimes[i - 1] });
  return { hit, gaps, ledger, end: { ...v }, counts, active, series, usd, starved };
}

export async function run(opt) {
  const file = opt._[0];
  if (!file) die(EXIT.ARGS, 'usage: design sim <model.json> [--seeds N] [--days D] [--persona casual,core] [--out dir]');
  const model = stripDocKeys(readJson(file));
  if (opt.days !== undefined) model.time = { ...(model.time ?? {}), days: num(opt.days) };
  const P = prepare(model);
  const personas = model.personas ?? DEFAULT_PERSONAS;
  const names = list(opt.persona).length ? list(opt.persona) : Object.keys(personas);
  for (const n of names) if (!personas[n]) die(EXIT.ARGS, `unknown persona ${n} (model has: ${Object.keys(personas).join(', ')})`);
  const random = usesRandom(model);
  const seeds = num(opt.seeds, random ? 20 : 1);
  const checks = new Checks();
  line('MODEL', `${model.name ?? file}: ${Object.keys(model.vars ?? {}).length} vars, ${P.flows.length} flows, ${P.actions.length} actions, ${P.milestones.length} milestones; ${model.time?.days ?? 7} days; ${random ? `random → ${seeds} seeds` : 'deterministic'}`);

  const wallLimit = (model.targets ?? []).find((t) => t.wall_minutes !== undefined && !t.persona)?.wall_minutes;
  const out = {};
  for (const name of names) {
    const persona = personas[name];
    const runs = [];
    for (let s = 1; s <= seeds; s++) {
      try { runs.push(simulate(model, P, persona, s)); } catch (e) { die(EXIT.ARGS, `persona ${name}: ${e.message}`); }
    }
    out[name] = runs;
    line('PERSONA', `${name}: ${persona.sessions_per_day ?? 4} sessions/day × ${persona.session_minutes ?? 6} min, policy ${persona.policy ?? 'cheapest'}; active ${fmt(runs[0].active / 3600, 1)} h total${runs[0].usd ? `, spent $${fmt(runs[0].usd)}` : ''}`);
    for (const m of P.milestones) {
      const act = summary(runs.map((r) => (r.hit[m.id] ? r.hit[m.id].active : Infinity)));
      const day = summary(runs.map((r) => (r.hit[m.id] ? r.hit[m.id].day : Infinity)));
      line('MILESTONE', `${name} ${m.id}: ${act.reached}/${act.n} reached; active p50 ${fmtTime(act.p50)} p90 ${fmtTime(act.p90)}; day p50 ${fmt(day.p50, 0)} p90 ${fmt(day.p90, 0)}`);
    }
    const longest = summary(runs.map((r) => Math.max(...r.gaps.map((g) => g.len))));
    const g0 = runs[0].gaps.sort((a, b) => b.len - a.len)[0];
    line('WALL', `${name}: longest active time without progress p50 ${fmtTime(longest.p50)} p90 ${fmtTime(longest.p90)} (seed 1: ${fmtTime(g0?.from)}–${fmtTime(g0?.to)})`);
    const hours = runs[0].active / 3600;
    for (const [c, l] of Object.entries(runs[0].ledger)) {
      const inn = summary(runs.map((r) => r.ledger[c].in)).p50, outv = summary(runs.map((r) => r.ledger[c].out)).p50;
      const top = Object.entries(l.spentOn).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, x]) => `${k} ${fmt(x)}`).join(', ');
      line('LEDGER', `${name} ${c}: in ${fmt(inn / hours)}/h, out ${fmt(outv / hours)}/h, sink/faucet ${fmt(inn ? outv / inn : 0)}; end balance ${fmt(summary(runs.map((r) => r.end[c] ?? 0)).p50)}${top ? `; spent on ${top}` : ''}`);
    }
    const st = Object.entries(runs[0].starved);
    if (st.length) line('STARVED', `${name}: flows blocked for lack of input: ${st.map(([k, n]) => `${k}×${n}`).join(', ')}`);
    if (wallLimit !== undefined) {
      const p90 = longest.p90 / 60;
      (p90 > wallLimit ? checks.warn.bind(checks) : checks.pass.bind(checks))('wall', `${name}: longest no-progress stretch p90 ${fmt(p90, 1)} min vs limit ${wallLimit} min`);
    }
  }

  // currencies without any sink across all personas -> FAIL (mudflation: Koster); sink/faucet ratio bands
  const currencies = Object.keys(out[names[0]][0].ledger);
  for (const c of currencies) {
    const totalOut = names.reduce((s, n) => s + out[n].reduce((a, r) => a + r.ledger[c].out, 0), 0);
    const totalIn = names.reduce((s, n) => s + out[n].reduce((a, r) => a + r.ledger[c].in, 0), 0);
    if ((model.no_sink_ok ?? []).includes(c)) continue;
    if (totalIn > 0 && totalOut === 0) checks.fail('sink', `${c} has faucets but no sink in any persona — it will only accumulate (mudflation)`);
    else if (totalIn > 0 && totalOut / totalIn < 0.3) checks.warn('sink', `${c}: only ${fmt(100 * totalOut / totalIn, 0)}% of income is ever spent — hoarding; add aspirational sinks or cut faucets`);
  }
  for (const t of model.targets ?? []) {
    if (t.milestone) {
      for (const n of t.persona ? [t.persona] : names) {
        const runs = out[n];
        if (!runs) continue;
        const key = t.active_minutes ? 'active' : 'day';
        const vals = summary(runs.map((r) => (r.hit[t.milestone] ? (key === 'active' ? r.hit[t.milestone].active / 60 : r.hit[t.milestone].day) : Infinity)));
        const [lo, hi] = t.active_minutes ?? t.day;
        const okv = vals.p50 >= lo && vals.p50 <= hi;
        const msg = `${n} ${t.milestone}: p50 ${fmt(vals.p50, 1)} ${key === 'active' ? 'active min' : 'day'} (p90 ${fmt(vals.p90, 1)}) vs [${lo}, ${hi}]${t.why ? ' — ' + t.why : ''}`;
        if (okv) checks.pass('milestone', msg); else (t.soft ? checks.warn.bind(checks) : checks.fail.bind(checks))('milestone', msg);
      }
    } else if (t.wall_minutes !== undefined && t.persona) {
      const runs = out[t.persona];
      const p90 = summary(runs.map((r) => Math.max(...r.gaps.map((g) => g.len)))).p90 / 60;
      (p90 > t.wall_minutes ? checks.warn.bind(checks) : checks.pass.bind(checks))('wall', `${t.persona}: longest no-progress p90 ${fmt(p90, 1)} min vs ${t.wall_minutes}`);
    } else if (t.currency && t.sink_ratio) {
      for (const n of names) {
        const r0 = out[n];
        const inn = r0.reduce((a, r) => a + r.ledger[t.currency].in, 0), o = r0.reduce((a, r) => a + r.ledger[t.currency].out, 0);
        const ratio = inn ? o / inn : 0;
        const [lo, hi] = t.sink_ratio;
        (ratio >= lo && ratio <= hi ? checks.pass.bind(checks) : checks.warn.bind(checks))('sink-ratio', `${n} ${t.currency}: sink/faucet ${fmt(ratio)} vs [${lo}, ${hi}]`);
      }
    }
  }
  if (!checks.items.length) checks.pass('model', 'ran; add "targets" to the model to check milestones, walls and sink ratios');

  const dir = outDir(opt, 'sim');
  const base = String(model.name ?? 'model').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40);
  if (!opt['no-chart']) {
    const panels = [];
    for (const n of names) {
      const r = out[n][0];
      const keys = Object.keys(r.series);
      const vals = keys.flatMap((k) => r.series[k].map((p) => p[1])).filter((x) => x > 0);
      panels.push({
        title: `${n}: balances over active play (seed 1)`, xLabel: 'active minutes', yLabel: 'amount',
        logY: vals.length && Math.max(...vals) / Math.max(Math.min(...vals), 1e-9) > 1e3,
        series: keys.map((k) => ({ name: k, points: r.series[k] })),
        markers: Object.entries(r.hit).map(([id, h]) => ({ x: h.active / 60, label: id })),
        spans: r.gaps.filter((g) => wallLimit !== undefined && g.len / 60 > wallLimit).map((g) => ({ x0: g.from / 60, x1: g.to / 60, label: 'wall' })),
      });
    }
    const png = join(dir, `${base}.png`);
    const res = renderCharts(panels, png, { title: `sim: ${model.name ?? file}`, cols: 1, w: 900, h: 300, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why}); HTML: ${res.html}`);
  }
  if (opt.json) writeJson(join(dir, `${base}.json`), Object.fromEntries(names.map((n) => [n, out[n].map((r) => ({ hit: r.hit, end: r.end, counts: r.counts, ledger: r.ledger, gaps: r.gaps.slice(0, 20) }))])));
  return checks.finish(`${names.length} persona(s) × ${seeds} seed(s)`);
}
