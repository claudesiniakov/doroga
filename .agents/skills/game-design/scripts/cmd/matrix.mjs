// matrix: win-rate (or payoff) matrix of an intransitive roster (units, classes, decks, weapons):
// dominant options (Sirlin: a dominant move with no counter is the worst flaw), dominated "worthless" options,
// each option's hardest counter, and the equilibrium mix (multiplicative weights on the zero-sum payoff).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, fmt, pct, outDir, Checks } from '../lib/util.mjs';

export function readMatrix(file, payoff = false) {
  if (!existsSync(file)) die(EXIT.ARGS, `matrix not found: ${file}`);
  const rows = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const sep = rows[0].includes(';') ? ';' : rows[0].includes('\t') ? '\t' : ',';
  const head = rows[0].split(sep).map((s) => s.trim()).slice(1);
  const names = [], M = [];
  for (const r of rows.slice(1)) {
    const c = r.split(sep).map((s) => s.trim());
    names.push(c[0]);
    M.push(c.slice(1, head.length + 1).map((v) => {
      if (v === '' || v === '-' || v === undefined) return NaN;
      let x = Number(v.replace('%', '').replace(',', '.'));
      if (!payoff && (v.includes('%') || x > 1)) x /= 100;
      return x;
    }));
  }
  if (names.length !== head.length || names.some((n, i) => n !== head[i])) die(EXIT.ARGS, `${file}: row names must match column names in the same order (square matrix). rows: ${names.join(',')} cols: ${head.join(',')}`);
  return { names, M };
}

export function equilibrium(A, iters = 20000) {
  // Hedge / multiplicative weights for the row player of a zero-sum game; average strategy converges to equilibrium.
  const n = A.length, eta = Math.sqrt(8 * Math.log(Math.max(n, 2)) / iters);
  let w = new Array(n).fill(1);
  const avg = new Array(n).fill(0);
  for (let t = 0; t < iters; t++) {
    const s = w.reduce((a, b) => a + b, 0);
    const p = w.map((x) => x / s);
    for (let i = 0; i < n; i++) avg[i] += p[i];
    // opponent best-responds to p (symmetric game: column player picks the column minimizing row payoff)
    let best = 0, bestV = Infinity;
    for (let j = 0; j < n; j++) { let v = 0; for (let i = 0; i < n; i++) v += p[i] * A[i][j]; if (v < bestV) { bestV = v; best = j; } }
    w = w.map((x, i) => x * Math.exp(eta * A[i][best]));
    const mx = Math.max(...w); w = w.map((x) => x / mx);
  }
  return avg.map((x) => x / iters);
}

export async function run(opt) {
  const file = opt._[0];
  if (!file) die(EXIT.ARGS, 'usage: design matrix <winrates.csv> [--payoff]   first row = column names, first column = row names; cell = win rate of ROW vs COLUMN (0.55 / 55 / 55%)');
  const { names, M } = readMatrix(file, !!opt.payoff);
  const n = names.length;
  const A = M.map((r, i) => r.map((v, j) => (i === j ? 0 : opt.payoff ? (Number.isNaN(v) ? 0 : v) : (Number.isNaN(v) ? 0 : 2 * v - 1))));
  const checks = new Checks();
  if (!opt.payoff) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = M[i][j], b = M[j][i];
      if (!Number.isNaN(a) && !Number.isNaN(b) && Math.abs(a + b - 1) > 0.02) checks.warn('symmetry', `${names[i]} vs ${names[j]} = ${pct(a)} but ${names[j]} vs ${names[i]} = ${pct(b)} (should sum to 100% unless draws)`);
    }
  }
  const eq = equilibrium(A);
  for (let i = 0; i < n; i++) {
    const others = M[i].filter((_, j) => j !== i && !Number.isNaN(M[i][j]));
    const avg = others.reduce((a, b) => a + b, 0) / Math.max(others.length, 1);
    let ci = -1, cv = Infinity;
    M[i].forEach((v, j) => { if (j !== i && v < cv) { cv = v; ci = j; } });
    line('OPTION', `${names[i]}: avg ${opt.payoff ? fmt(avg) : pct(avg)} vs the field; hardest counter ${ci >= 0 ? `${names[ci]} (${opt.payoff ? fmt(cv) : pct(cv)})` : '-'}; equilibrium share ${pct(eq[i])}`);
  }
  const even = opt.payoff ? 0 : 0.5;
  for (let i = 0; i < n; i++) {
    const vs = M[i].filter((_, j) => j !== i);
    if (vs.every((v) => v >= even)) checks.fail('dominant', `${names[i]} wins or ties against every option — no counter exists (Sirlin's worst flaw); the field collapses to it`);
    for (let k = 0; k < n; k++) if (k !== i) {
      const ge = M[k].every((v, j) => j === i || j === k || v >= M[i][j]);
      const gt = M[k].some((v, j) => j !== i && j !== k && v > M[i][j]);
      if (ge && gt && M[k][i] >= even) { checks.warn('dominated', `${names[i]} is dominated by ${names[k]} (never better in any matchup) — a worthless option (Sirlin) unless it has a non-combat role`); break; }
    }
    if (eq[i] < 0.02) checks.warn('viability', `${names[i]} gets ${pct(eq[i])} of the equilibrium mix: at optimal play nobody should pick it`);
  }
  if (!checks.items.some((c) => c.level !== 'PASS')) checks.pass('roster', `every option has a counter and a place in the equilibrium mix (min share ${pct(Math.min(...eq))})`);
  if (!opt['no-chart']) {
    const res = renderCharts([{ title: 'equilibrium share by option', xLabel: 'option #', yLabel: 'share', yMin: 0,
      yTicks: undefined, series: [{ name: names.map((x, i) => `${i + 1}=${x}`).join(' '), type: 'bar', points: eq.map((v, i) => [i + 1, v]) }], hlines: [{ y: 1 / n, label: 'uniform' }] }],
    join(outDir(opt, 'matrix'), 'matrix.png'), { title: `matrix: ${names.length} options`, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(`${n} options`);
}
