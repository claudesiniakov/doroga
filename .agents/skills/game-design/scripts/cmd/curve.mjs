// curve: evaluate progression curves over x (level, owned count, stage...), derive time-to-X, check targets
// and walls, chart them. Inputs: a preset name, an expression in L/x/n, or a spec JSON (see templates/models/curve.example.json).
import { existsSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { compile, varsOf } from '../lib/expr.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, num, fmt, outDir, Checks, writeJson } from '../lib/util.mjs';

// Presets reproduce published formulas so the designer can compare against real games.
export const PRESETS = {
  runescape: {
    about: 'RuneScape XP table: XP(L) = floor(1/4 * sum_{l<L} floor(l + 300*2^(l/7))); L99 = 13,034,431',
    x: { name: 'L', from: 1, to: 99 },
    curves: [
      { name: 'points', expr: 'floor(L + 300*2^(L/7))', show: false },
      { name: 'xp_total', expr: 'floor((cum_points - points)/4)', primary: true },
      { name: 'xp_to_next', expr: 'floor(cum_points/4) - xp_total' },
    ],
  },
  'pokemon-fast': { about: 'Pokémon Fast: 0.8 n^3', x: { name: 'L', from: 1, to: 100 }, curves: [{ name: 'xp_total', expr: 'floor(0.8*L^3)', primary: true }, { name: 'xp_to_next', expr: 'floor(0.8*(L+1)^3) - xp_total' }] },
  'pokemon-medium-fast': { about: 'Pokémon Medium Fast: n^3', x: { name: 'L', from: 1, to: 100 }, curves: [{ name: 'xp_total', expr: 'L^3', primary: true }, { name: 'xp_to_next', expr: '(L+1)^3 - xp_total' }] },
  'pokemon-medium-slow': { about: 'Pokémon Medium Slow: 1.2n^3 - 15n^2 + 100n - 140', x: { name: 'L', from: 2, to: 100 }, curves: [{ name: 'xp_total', expr: 'floor(1.2*L^3 - 15*L^2 + 100*L - 140)', primary: true }, { name: 'xp_to_next', expr: 'floor(1.2*(L+1)^3 - 15*(L+1)^2 + 100*(L+1) - 140) - xp_total' }] },
  'pokemon-slow': { about: 'Pokémon Slow: 1.25 n^3', x: { name: 'L', from: 1, to: 100 }, curves: [{ name: 'xp_total', expr: 'floor(1.25*L^3)', primary: true }, { name: 'xp_to_next', expr: 'floor(1.25*(L+1)^3) - xp_total' }] },
  'idle-adcap': {
    about: 'AdVenture Capitalist lemonade stand: cost 4*1.07^n, production x2 at 25/50/100/200/300/400 owned (Pecorella)',
    x: { name: 'n', from: 1, to: 400 },
    curves: [
      { name: 'cost', expr: '4*1.07^n', primary: true },
      { name: 'production', expr: '1.67*n*2^((n>=25)+(n>=50)+(n>=100)+(n>=200)+(n>=300)+(n>=400))' },
      { name: 'seconds_to_next', expr: 'cost/production' },
    ],
    chart: { logY: true },
  },
  'idle-cookie': {
    about: 'Cookie Clicker-style building: cost 15*1.15^n, flat production per building (Pecorella: cost doubles every 5 buys)',
    x: { name: 'n', from: 1, to: 150 },
    curves: [{ name: 'cost', expr: '15*1.15^n', primary: true }, { name: 'production', expr: '0.1*n' }, { name: 'seconds_to_next', expr: 'cost/production' }],
    chart: { logY: true },
  },
};

function specFromArg(arg, opt) {
  if (PRESETS[arg]) return structuredClone(PRESETS[arg]);
  if (/\.json$/i.test(arg)) {
    if (!existsSync(arg)) die(EXIT.ARGS, `spec not found: ${arg}`);
    return stripDocKeys(readJson(arg));
  }
  // expression: pick the x variable it uses
  let vars;
  try { vars = varsOf(arg); } catch (e) { die(EXIT.ARGS, `not a preset, spec or valid expression: ${arg} (${e.message}). Presets: ${Object.keys(PRESETS).join(', ')}`); }
  const xName = ['L', 'x', 'n', 'level', 'stage', 's'].find((v) => vars.includes(v)) ?? 'x';
  return { x: { name: xName, from: num(opt.from, 1), to: num(opt.to, 50) }, curves: [{ name: 'value', expr: arg, primary: true }] };
}

function evaluate(spec) {
  const xs = [];
  const { name: xn = 'x', from = 1, to = 50, step = 1 } = spec.x ?? {};
  for (let x = from; x <= to + 1e-9; x += step) xs.push(Number(x.toFixed(10)));
  const curves = spec.curves ?? [];
  if (!curves.length) die(EXIT.ARGS, 'spec has no curves');
  const fns = curves.map((c) => ({ ...c, fn: compile(c.expr) }));
  const rows = [];
  const cum = {}, prev = {};
  for (const x of xs) {
    const ctx = { ...(spec.constants ?? {}), [xn]: x };
    // prev_<c>: value at the previous x (0 at the first); cum_<c>: running sum including the current x once computed
    for (const c of fns) { ctx[`prev_${c.name}`] = prev[c.name] ?? 0; ctx[`cum_${c.name}`] = cum[c.name] ?? 0; }
    const row = { [xn]: x };
    for (const c of fns) {
      let v;
      try { v = c.fn(ctx); } catch (e) { die(EXIT.ARGS, `curve ${c.name} at ${xn}=${x}: ${e.message}`); }
      row[c.name] = v;
      ctx[c.name] = v;
      cum[c.name] = (cum[c.name] ?? 0) + v;
      ctx[`cum_${c.name}`] = cum[c.name];
    }
    for (const c of fns) prev[c.name] = row[c.name];
    rows.push(row);
  }
  return { xn, rows, curves: fns };
}

function sampleRows(rows, max = 24) {
  if (rows.length <= max) return rows;
  const k = Math.ceil(rows.length / (max - 2));
  return rows.filter((_, i) => i < 3 || i % k === 0 || i === rows.length - 1);
}

export async function run(opt) {
  const args = opt._;
  if (!args.length) die(EXIT.ARGS, `usage: design curve <preset|"expr"|spec.json> [more...] [--to N] [--from N]\n  presets: ${Object.keys(PRESETS).map((k) => `${k} (${PRESETS[k].about})`).join('\n           ')}`);
  const checks = new Checks();
  const results = [];
  for (const a of args) {
    const spec = specFromArg(a, opt);
    if (opt.to !== undefined && spec.x) spec.x.to = num(opt.to);
    if (opt.from !== undefined && spec.x) spec.x.from = num(opt.from);
    const r = evaluate(spec);
    results.push({ arg: a, spec, ...r });
    if (spec.about) line('ABOUT', `${a}: ${spec.about}`);
  }

  const dir = outDir(opt, 'curves');
  const base = args.length === 1 ? basename(String(args[0])).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/\.json$/i, '').slice(0, 40) : 'compare';
  for (const r of results) {
    const shown = r.curves.filter((c) => c.show !== false);
    line('TABLE', `${r.arg}: ${r.xn} | ${shown.map((c) => c.name).join(' | ')}`);
    for (const row of sampleRows(r.rows)) line('ROW', `${r.xn}=${fmt(row[r.xn])} ${shown.map((c) => `${c.name}=${fmt(row[c.name])}`).join(' ')}`);
    const csv = [[r.xn, ...r.curves.map((c) => c.name)].join(','), ...r.rows.map((row) => [row[r.xn], ...r.curves.map((c) => row[c.name])].join(','))].join('\n');
    const csvFile = join(dir, `${base}${results.length > 1 ? '_' + results.indexOf(r) : ''}.csv`);
    writeFileSync(csvFile, csv + '\n', 'utf8');
    line('CSV', csvFile);

    // targets: { curve, at: x | [x0,x1] | "all", min, max, soft }
    for (const t of r.spec.targets ?? []) {
      const sel = t.at === 'all' || t.at === undefined ? r.rows
        : Array.isArray(t.at) ? r.rows.filter((row) => row[r.xn] >= t.at[0] && row[r.xn] <= t.at[1])
          : r.rows.filter((row) => Math.abs(row[r.xn] - t.at) < 1e-9);
      if (!sel.length) { checks.warn('target', `${t.curve} at ${JSON.stringify(t.at)}: no such ${r.xn}`); continue; }
      const bad = sel.filter((row) => (t.min !== undefined && row[t.curve] < t.min) || (t.max !== undefined && row[t.curve] > t.max));
      const range = `[${t.min ?? '-∞'}, ${t.max ?? '∞'}]`;
      if (!bad.length) checks.pass('target', `${t.curve} at ${r.xn}=${JSON.stringify(t.at ?? 'all')} within ${range}${t.why ? ' — ' + t.why : ''}`);
      else (t.soft ? checks.warn.bind(checks) : checks.fail.bind(checks))('target', `${t.curve} outside ${range} at ${r.xn}=${bad.slice(0, 6).map((b) => `${fmt(b[r.xn])}→${fmt(b[t.curve])}`).join(', ')}${bad.length > 6 ? ` (+${bad.length - 6})` : ''}${t.why ? ' — ' + t.why : ''}`);
    }
    // wall: spans where a time-like curve exceeds max
    r.spans = [];
    if (r.spec.wall) {
      const w = r.spec.wall;
      let start = null;
      r.rows.forEach((row, i) => {
        const over = row[w.curve] > w.max;
        if (over && start === null) start = row[r.xn];
        if ((!over || i === r.rows.length - 1) && start !== null) {
          const end = over ? row[r.xn] : r.rows[i - 1][r.xn];
          r.spans.push({ x0: start, x1: end, label: w.label ?? 'wall' });
          start = null;
        }
      });
      if (r.spans.length) checks.warn('wall', `${w.curve} > ${w.max} at ${r.xn} ${r.spans.map((s) => `${fmt(s.x0)}–${fmt(s.x1)}`).join(', ')}${w.why ? ' — ' + w.why : ''}`);
      else checks.pass('wall', `${w.curve} stays ≤ ${w.max}`);
    }
  }

  if (!opt['no-chart']) {
    let panels;
    if (results.length > 1) {
      // overlay the primary curve of each argument
      const logY = opt.log ?? true;
      panels = [{ title: 'comparison (primary curves)', xLabel: results[0].xn, yLabel: 'value', logY, series: results.map((r) => {
        const c = r.curves.find((k) => k.primary) ?? r.curves.find((k) => k.show !== false);
        return { name: `${r.arg}: ${c.name}`, points: r.rows.map((row) => [row[r.xn], row[c.name]]) };
      }) }];
    } else {
      const r = results[0];
      const shown = r.curves.filter((c) => c.show !== false);
      const groups = r.spec.chart?.panels ?? (shown.length > 2 ? shown.map((c) => [c.name]) : [shown.map((c) => c.name)]);
      panels = groups.map((names) => {
        const vals = r.rows.flatMap((row) => names.map((n) => row[n])).filter((v) => v > 0);
        const autoLog = vals.length && Math.max(...vals) / Math.max(Math.min(...vals), 1e-12) > 1e3;
        return {
          title: names.join(', '), xLabel: r.xn, yLabel: names.length === 1 ? names[0] : 'value',
          logY: opt.log ?? r.spec.chart?.logY ?? autoLog,
          series: names.map((n) => ({ name: n, points: r.rows.map((row) => [row[r.xn], row[n]]) })),
          spans: r.spans.filter(() => names.includes(r.spec.wall?.curve)),
          hlines: (r.spec.targets ?? []).filter((t) => names.includes(t.curve) && t.max !== undefined && t.at === 'all').map((t) => ({ y: t.max, label: `max ${t.max}` })),
        };
      });
    }
    const png = join(dir, `${base}.png`);
    const res = renderCharts(panels, png, { title: `curve: ${args.join(' vs ')}`, cols: panels.length > 1 ? 2 : 1, w: panels.length > 1 ? 560 : 820, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why}); HTML: ${res.html}`);
  }
  if (opt.json) writeJson(join(dir, `${base}.json`), results.map((r) => ({ arg: r.arg, x: r.xn, rows: r.rows })));
  return checks.finish(`${results.length} curve set(s)`);
}
