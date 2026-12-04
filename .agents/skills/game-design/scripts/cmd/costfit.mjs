// costfit: Schreiber's cost-curve method on a table of items/units/cards. Fits cost ≈ b0 + Σ w_k·stat_k
// (least squares, optionally with some weights fixed), then lists every item above/below the curve.
// power ratio = predicted/actual cost: > 1 means the item is cheap for what it does (overpowered).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leastSquares } from '../lib/stats.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, list, fmt, pct, outDir, Checks } from '../lib/util.mjs';

export async function run(opt) {
  const file = opt._[0];
  if (!file || !existsSync(file)) die(EXIT.ARGS, 'usage: design costfit <items.csv> [--cost cost] [--stats hp,dmg,range] [--weights hp=0.1] [--intercept false] [--tolerance 0.1]');
  const rows = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const sep = rows[0].includes(';') ? ';' : rows[0].includes('\t') ? '\t' : ',';
  const head = rows[0].split(sep).map((s) => s.trim());
  const data = rows.slice(1).map((r) => r.split(sep).map((s) => s.trim()));
  const costCol = opt.cost ?? head.find((h) => /^(cost|price|mana|cost_total|стоимость|цена)$/i.test(h));
  if (!costCol || !head.includes(costCol)) die(EXIT.ARGS, `no cost column (pass --cost <name>); columns: ${head.join(', ')}`);
  const nameCol = head.find((h) => /^(name|id|item|unit|card|имя|название)$/i.test(h)) ?? head[0];
  const numericCols = head.filter((h, k) => h !== costCol && h !== nameCol && data.every((r) => r[k] === '' || !Number.isNaN(Number(r[k]))));
  const stats = list(opt.stats).length ? list(opt.stats) : numericCols;
  for (const s of stats) if (!head.includes(s)) die(EXIT.ARGS, `unknown stat column ${s}`);
  const fixed = Object.fromEntries(list(opt.weights).map((kv) => kv.split('=')).map(([k, v]) => [k.trim(), Number(v)]));
  const free = stats.filter((s) => !(s in fixed));
  const intercept = String(opt.intercept ?? 'true') !== 'false';
  const items = data.map((r) => ({ name: r[head.indexOf(nameCol)], cost: Number(r[head.indexOf(costCol)]), s: Object.fromEntries(stats.map((k) => [k, Number(r[head.indexOf(k)] || 0)])) }));
  const checks = new Checks();
  const m = free.length + (intercept ? 1 : 0);
  if (items.length < m + 2) checks.warn('data', `${items.length} items for ${m} unknowns: the fit is underdetermined — fix more weights with --weights or add items`);
  const X = items.map((it) => [...(intercept ? [1] : []), ...free.map((k) => it.s[k])]);
  const y = items.map((it) => it.cost - Object.entries(fixed).reduce((a, [k, w]) => a + w * it.s[k], 0));
  const w = m ? leastSquares(X, y) : [];
  const weights = { ...fixed };
  free.forEach((k, i) => { weights[k] = w[i + (intercept ? 1 : 0)]; });
  const b0 = intercept ? w[0] : 0;
  line('CURVE', `cost ≈ ${intercept ? fmt(b0, 3) + ' + ' : ''}${stats.map((k) => `${fmt(weights[k], 4)}·${k}${k in fixed ? '(fixed)' : ''}`).join(' + ')}`);
  for (const k of stats) if (weights[k] < 0) checks.warn('weight', `${k} has a negative value (${fmt(weights[k], 4)}): either it is a drawback, or it correlates with another stat — fix one weight and refit`);
  const pred = items.map((it) => b0 + stats.reduce((a, k) => a + weights[k] * it.s[k], 0));
  const meanY = items.reduce((a, it) => a + it.cost, 0) / items.length;
  const ssr = items.reduce((a, it, i) => a + (it.cost - pred[i]) ** 2, 0), sst = items.reduce((a, it) => a + (it.cost - meanY) ** 2, 0);
  line('FIT', `R² ${fmt(1 - ssr / (sst || 1), 3)} over ${items.length} items`);
  const tol = Number(opt.tolerance ?? 0.1);
  let off = 0;
  items.forEach((it, i) => {
    const ratio = pred[i] / it.cost;
    const tag = ratio > 1 + 2.5 * tol ? 'OVERPOWERED' : ratio > 1 + tol ? 'above curve' : ratio < 1 - 2.5 * tol ? 'UNDERPOWERED' : ratio < 1 - tol ? 'below curve' : 'on curve';
    line('ITEM', `${it.name}: cost ${fmt(it.cost)}, curve says ${fmt(pred[i])} → power ${pct(ratio, 0)} ${tag}`);
    if (/POWERED/.test(tag)) { off++; checks.warn('outlier', `${it.name} is ${tag.toLowerCase()} (${pct(ratio, 0)} of its cost's worth) — reprice it or give it a hidden cost (Schreiber: if unsure, err weak)`); }
  });
  if (!off) checks.pass('curve', `all items within ±${pct(2.5 * tol, 0)} of the curve`);
  if (!opt['no-chart']) {
    const lo = Math.min(...items.map((i) => i.cost), ...pred), hi = Math.max(...items.map((i) => i.cost), ...pred);
    const res = renderCharts([{ title: 'actual cost vs curve-predicted cost (above the line = cheap for its power)', xLabel: 'actual cost', yLabel: 'predicted cost',
      series: [{ name: 'items', type: 'dots', points: items.map((it, i) => [it.cost, pred[i]]) }, { name: 'on curve', points: [[lo, lo], [hi, hi]], dash: true }] }],
    join(outDir(opt, 'costfit'), 'costfit.png'), { title: `cost curve: ${items.length} items`, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(`${items.length} items`);
}
