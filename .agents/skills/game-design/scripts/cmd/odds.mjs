// odds: probability maths for gacha (pity, featured 50/50, copies), drop tables, collections and plain chance.
// Gacha distributions are computed exactly (Markov chain over pulls since the last hit), not by sampling.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng, summary, harmonic, distQuantile, distMean, convolve } from '../lib/stats.mjs';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, num, fmt, pct, outDir, Checks } from '../lib/util.mjs';

export const GACHA_PRESETS = {
  'genshin-character': { rate: 0.006, soft: 74, step: 0.06, hard: 90, featured: 0.5, guarantee: true,
    about: 'Genshin character banner: 0.6% base, +6%/pull from pull 74, hard pity 90, 50/50 with guarantee (E ≈ 62.3 pulls per 5★, consolidated 1.6%)' },
  'genshin-weapon': { rate: 0.007, soft: 63, step: 0.07, hard: 80, featured: 0.75, guarantee: false,
    about: 'Genshin weapon banner: 0.7% base, soft 63, hard 80 (featured share simplified to 75%, no Epitomized Path)' },
  'no-pity-1pct': { rate: 0.01, about: 'flat 1% without pity: 50% by 69 pulls, 90% by 230, 99% by 459' },
};

// P(T = k) for the pulls needed for one hit, k = 1..max (array index k-1)
function hitDist({ rate, soft, step, hard }, maxPulls = 5000) {
  const pmf = [];
  let survive = 1;
  const limit = hard ?? maxPulls;
  for (let k = 1; k <= limit; k++) {
    let p = rate + (soft && k >= soft ? (k - soft + 1) * (step ?? rate * 10) : 0);
    if (hard && k >= hard) p = 1;
    p = Math.min(1, p);
    pmf.push(survive * p);
    survive *= 1 - p;
    if (survive < 1e-12) break;
  }
  return pmf;
}

function featuredDist(base, featured = 1, guarantee = false) {
  if (featured >= 1) return base;
  if (guarantee) {
    const two = convolve(base, base);
    const out = new Array(two.length).fill(0);
    base.forEach((p, i) => { out[i] += featured * p; });
    two.forEach((p, i) => { out[i] += (1 - featured) * p; });
    return out;
  }
  // number of hits until featured ~ Geometric(featured)
  let acc = new Array(base.length).fill(0), cur = base, w = featured;
  for (let n = 1; n < 60 && w > 1e-10; n++) {
    if (cur.length > acc.length) acc = acc.concat(new Array(cur.length - acc.length).fill(0));
    cur.forEach((p, i) => { acc[i] += w * p; });
    cur = convolve(cur, base);
    w *= 1 - featured;
  }
  return acc;
}

function nCopies(dist, n) {
  let out = dist;
  for (let i = 1; i < n; i++) out = convolve(out, dist);
  return out;
}

function report(label, pmf, cost, bounded = false) {
  const E = distMean(pmf);
  const q = (x) => distQuantile(pmf, x);
  const max = pmf.length;
  const costs = cost ? `; expected cost ${fmt(E * cost.perPull)} ${cost.currency}${cost.usd ? ` ≈ $${fmt(E * cost.perPull * cost.usd)} (p90 $${fmt(q(0.9) * cost.perPull * cost.usd)})` : ''}` : '';
  line('ODDS', `${label}: E ${fmt(E, 1)} pulls (consolidated ${pct(1 / E, 2)}), p50 ${q(0.5)}, p90 ${q(0.9)}, p99 ${q(0.99)}, worst ${bounded ? lastNonZero(pmf) : '∞'}${costs}`);
  return { E, p50: q(0.5), p90: q(0.9), p99: q(0.99), max };
}

function lastNonZero(pmf) { for (let i = pmf.length - 1; i >= 0; i--) if (pmf[i] > 0) return i + 1; return 0; }

function cdfPoints(pmf, step = 1) {
  const pts = []; let c = 0;
  pmf.forEach((p, i) => { c += p; if (i % step === 0) pts.push([i + 1, c]); });
  return pts;
}

async function gacha(opt, checks) {
  const pre = opt.preset ? GACHA_PRESETS[opt.preset] : {};
  if (opt.preset && !pre) die(EXIT.ARGS, `unknown preset ${opt.preset}: ${Object.keys(GACHA_PRESETS).join(', ')}`);
  const cfg = {
    rate: num(opt.rate, pre.rate), soft: num(opt.soft, pre.soft), step: num(opt['soft-step'], pre.step),
    hard: num(opt.hard, pre.hard), featured: num(opt.featured, pre.featured ?? 1), guarantee: opt.guarantee ?? pre.guarantee ?? false,
  };
  if (!(cfg.rate > 0 && cfg.rate <= 1)) die(EXIT.ARGS, 'usage: design odds gacha --rate 0.006 [--soft 74 --soft-step 0.06] [--hard 90] [--featured 0.5 --guarantee] [--copies 1] [--cost 160 --currency gems --usd 0.0125] | --preset genshin-character');
  if (pre.about) line('ABOUT', pre.about);
  if (cfg.soft && cfg.step === undefined) line('NOTE', `--soft-step not given: soft pity adds rate×10 = ${pct(cfg.rate * 10, 1)} per pull from pull ${cfg.soft}`);
  const cost = opt.cost ? { perPull: num(opt.cost), currency: opt.currency ?? 'currency', usd: num(opt.usd) } : null;
  const base = hitDist(cfg);
  const bounded = !!cfg.hard && (cfg.featured >= 1 || cfg.guarantee);
  const r1 = report('any top-rarity hit', base, cost, !!cfg.hard);
  let feat = base, rf = r1;
  if (cfg.featured < 1) { feat = featuredDist(base, cfg.featured, cfg.guarantee); rf = report(`featured (${pct(cfg.featured, 0)}${cfg.guarantee ? ' + guarantee' : ''})`, feat, cost, bounded); }
  const copies = num(opt.copies, 1);
  let rc = rf, cop = feat;
  if (copies > 1) { cop = nCopies(feat, copies); rc = report(`${copies} copies of featured`, cop, cost, bounded); }
  if (!cfg.hard) {
    if (r1.p99 > 3 * r1.E) checks.warn('tail', `no hard pity: p99 ${r1.p99} pulls is ${fmt(r1.p99 / r1.E, 1)}× the mean — unlucky players pay several times more (add pity like Genshin 90, or bad-luck protection)`);
  } else checks.pass('pity', `hard pity at ${cfg.hard}: worst case bounded`);
  if (opt.paid) {
    checks.warn('disclosure', 'paid random rewards: publish exact odds in-game (Apple 3.1.1, Google Play, China); age-gate/ratings: Belgium bans paid loot boxes, Australia rates them M+, Brazil bans sales to minors from Mar 2026 — see references/probability.md');
  }
  const dir = outDir(opt, 'odds');
  if (!opt['no-chart']) {
    const series = [{ name: 'any hit', points: cdfPoints(base) }];
    if (feat !== base) series.push({ name: 'featured', points: cdfPoints(feat) });
    if (copies > 1) series.push({ name: `${copies} copies`, points: cdfPoints(cop, Math.ceil(cop.length / 400)) });
    const res = renderCharts([{ title: 'cumulative probability by pulls', xLabel: 'pulls', yLabel: 'P(done)', yMin: 0, yMax: 1, series,
      hlines: [{ y: 0.5, label: 'p50' }, { y: 0.9, label: 'p90' }], markers: [{ x: rc.p90, label: `p90 ${rc.p90}` }] }],
    join(dir, 'gacha.png'), { title: `gacha: rate ${pct(cfg.rate, 2)}${cfg.hard ? `, soft ${cfg.soft ?? '-'}, hard ${cfg.hard}` : ', no pity'}`, browser: opt.browser });
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
}

function readTable(file) {
  if (!existsSync(file)) die(EXIT.ARGS, `table not found: ${file}`);
  if (/\.json$/i.test(file)) {
    const j = stripDocKeys(readJson(file));
    return Array.isArray(j) ? j : j.items;
  }
  const rows = readFileSync(file, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const sep = rows[0].includes(';') ? ';' : ',';
  const head = rows[0].split(sep).map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const cells = r.split(sep).map((c) => c.trim());
    const o = {};
    head.forEach((h, i) => { o[h] = cells[i] === '' || cells[i] === undefined ? undefined : (Number.isNaN(Number(cells[i])) ? cells[i] : Number(cells[i])); });
    return o;
  });
}

async function drop(opt, checks) {
  const file = opt._[1];
  if (!file) die(EXIT.ARGS, 'usage: design odds drop <table.csv|json> [--rolls 10,100] [--per-hour R] [--paid]   columns: name, weight|p, value?, rarity?');
  const items = readTable(file);
  const hasP = items.some((i) => i.p !== undefined || i.prob !== undefined || i.chance !== undefined);
  let total = 0;
  for (const it of items) {
    const raw = hasP ? (it.p ?? it.prob ?? it.chance) : (it.weight ?? it.w);
    if (raw == null) continue;
    const text = typeof raw === 'string' ? raw.trim() : '';
    const percent = hasP && text.endsWith('%');
    const digits = percent ? text.slice(0, -1).trim() : text;
    const value = typeof raw === 'number' ? raw : digits ? Number(digits) : NaN;
    if (!Number.isFinite(value) || value < 0 || (hasP && value > 100)) {
      const field = hasP ? 'probability' : 'weight';
      checks.fail(field, `${it.name ?? '?'}: invalid ${field} ${JSON.stringify(raw)}`);
      continue;
    }
    if (hasP) it._p = percent || value > 1 ? value / 100 : value;
    else it._w = value;
  }
  if (checks.worst === 'FAIL') return;
  if (hasP) {
    const missing = items.filter((i) => i._p === undefined);
    if (missing.length) (opt.paid ? checks.fail.bind(checks) : checks.warn.bind(checks))('disclosure', `${missing.length} item(s) without a probability: ${missing.slice(0, 5).map((i) => i.name).join(', ')}${opt.paid ? ' — paid random items must show every probability' : ''}`);
    total = items.reduce((s, i) => s + (i._p ?? 0), 0);
    if (Math.abs(total - 1) > 0.001) checks.fail('sum', `probabilities sum to ${pct(total, 2)}, not 100% — the published odds would be wrong`);
    else checks.pass('sum', 'probabilities sum to 100%');
  } else {
    total = items.reduce((s, i) => s + (i._w ?? 0), 0);
    if (!Number.isFinite(total) || !(total > 0)) die(EXIT.ARGS, 'table needs finite positive total weight');
    for (const i of items) i._p = (i._w ?? 0) / total;
    line('INFO', `weights normalized (total weight ${fmt(total)})`);
    if (opt.paid) checks.warn('disclosure', 'paid table defined by weights: publish the resulting percentages (shown below) in-game');
  }
  const rolls = (opt.rolls ? String(opt.rolls).split(',').map(Number) : [10, 100]);
  const ev = items.reduce((s, i) => s + i._p * (Number(i.value) || 0), 0);
  for (const it of items.filter(i => i._p !== undefined).sort((a, b) => a._p - b._p)) {
    line('ITEM', `${it.name ?? '?'}${it.rarity ? ` [${it.rarity}]` : ''}: ${pct(it._p, 3)}; 1 in ${fmt(1 / it._p, 1)}; ${rolls.map((n) => `≥1 in ${n}: ${pct(1 - Math.pow(1 - it._p, n), 1)}`).join(', ')}${opt['per-hour'] ? `; first in ~${(() => { const h = 1 / it._p / num(opt['per-hour']); return h >= 1 ? fmt(h, 1) + ' h' : fmt(h * 60, 0) + ' min'; })()}` : ''}`);
  }
  if (ev) line('EV', `expected value per roll ${fmt(ev, 3)}${opt['per-hour'] ? `; per hour ${fmt(ev * num(opt['per-hour']))}` : ''}`);
}

async function collect(opt, checks) {
  const n = num(opt.n);
  if (!(n >= 1)) die(EXIT.ARGS, 'usage: design odds collect --n 50 [--copies 1] [--dupe-protection] [--trials 20000]');
  const copies = num(opt.copies, 1);
  if (opt['dupe-protection'] && copies === 1) {
    line('ODDS', `with duplicate protection (Hearthstone-style): exactly ${n} draws to complete ${n} items`);
    checks.pass('collection', 'duplicate protection removes the collector tail');
    return;
  }
  const trials = num(opt.trials, 20000);
  const r = rng(7);
  const draws = [];
  for (let t = 0; t < trials; t++) {
    const have = new Array(n).fill(0); let done = 0, k = 0;
    while (done < n) { const i = Math.floor(r() * n); k++; if (have[i] < copies) { have[i]++; if (have[i] === copies) done++; } }
    draws.push(k);
  }
  const s = summary(draws);
  line('ODDS', `${n} equally likely items × ${copies} cop${copies > 1 ? 'ies' : 'y'}: E ${fmt(s.mean, 1)} draws${copies === 1 ? ` (theory N·H_N = ${fmt(n * harmonic(n), 1)})` : ''}, p50 ${s.p50}, p90 ${s.p90}, p99 ${s.p99}; last item alone takes ~${fmt(n, 0)} draws on average`);
  if (s.p90 > 3 * n) checks.warn('tail', `p90 ${s.p90} draws is ${fmt(s.p90 / n, 1)}× the set size: duplicates dominate the late collection — consider duplicate protection or a dust/crafting sink (Hearthstone)`);
}

async function chance(opt) {
  const p = num(opt.p);
  if (!(p > 0 && p < 1)) die(EXIT.ARGS, 'usage: design odds chance --p 0.01 [--n 100] [--q 0.9]');
  const n = num(opt.n, 100), q = num(opt.q, 0.9);
  line('ODDS', `p=${pct(p, 3)}: P(≥1 in ${n}) = ${pct(1 - Math.pow(1 - p, n), 2)}; tries for ${pct(q, 0)} confidence = ${Math.ceil(Math.log(1 - q) / Math.log(1 - p))}; for 50% = ${Math.ceil(Math.log(0.5) / Math.log(1 - p))}; for 99% = ${Math.ceil(Math.log(0.01) / Math.log(1 - p))}`);
}

// --- banner: several rarities, each with its own pity counter ----------------------------------------------------
// Model: rarities are tested top-down; a rarity with pity uses its boosted rate; a lower rarity's chance is taken
// from what higher ones left, scaled by its base share of that remainder (rate / (1 − Σ higher base rates)); a
// hard pity makes it certain unless a higher rarity hit first (then it carries to the next pull); the last rarity
// takes the rest. Counter kinds: "or_higher" (default; "an epic or better every 10" — any higher hit resets it)
// or "own" (only this rarity resets it; Genshin's 4★: a 5★ on pull 10 pushes the 4★ to pull 11).
export const BANNER_PRESETS = {
  genshin: { about: 'Genshin wish: 5★ 0.6% (soft 74 +6%, hard 90), 4★ 5.1% (soft 9 +51%, hard 10, own counter) — published consolidated 1.6% / 13%',
    rarities: [{ name: '5star', rate: 0.006, soft: 74, soft_step: 0.06, hard: 90 }, { name: '4star', rate: 0.051, soft: 9, soft_step: 0.51, hard: 10, counter: 'own' }, { name: '3star', rate: 0.943 }] },
};

function parseRates(s) {
  const parts = String(s).split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [name, v] = x.split(':'); return { name: name.trim(), rate: Number(v) }; });
  if (!parts.length || parts.some((p) => !p.name || !(p.rate >= 0))) die(EXIT.ARGS, `bad --rates "${s}": use name:value pairs top rarity first, e.g. legendary:1,epic:9,rare:30,common:60`);
  const sum = parts.reduce((a, p) => a + p.rate, 0);
  if (sum > 1.5) parts.forEach((p) => { p.rate /= 100; }); // given in percent
  return parts;
}

function bannerSpec(opt) {
  let spec;
  const file = opt._[1];
  if (opt.preset) {
    spec = BANNER_PRESETS[opt.preset];
    if (!spec) die(EXIT.ARGS, `unknown banner preset ${opt.preset}: ${Object.keys(BANNER_PRESETS).join(', ')}`);
    spec = JSON.parse(JSON.stringify(spec));
  } else if (file) spec = stripDocKeys(readJson(file));
  else if (opt.rates) {
    const rarities = parseRates(opt.rates);
    if (opt.hard || opt.soft) Object.assign(rarities[0], { soft: num(opt.soft), soft_step: num(opt['soft-step']), hard: num(opt.hard) });
    if (opt.floor) {
      const [name, every] = String(opt.floor).split(':');
      const r = rarities.find((x) => x.name === name);
      if (!r || !(Number(every) >= 1)) die(EXIT.ARGS, `bad --floor "${opt.floor}": use <rarity>:<every N pulls>, e.g. epic:10 (rarity must be in --rates)`);
      r.hard = Number(every);
    }
    spec = { rarities };
  } else die(EXIT.ARGS, 'usage: design odds banner <banner.json> | --preset genshin | --rates legendary:1,epic:9,rare:30,common:60 [--soft 61 --soft-step 0.05 --hard 80] [--floor epic:10] [--cost 100 --currency crystals --usd 0.01] [--paid]');
  if (!Array.isArray(spec.rarities) || spec.rarities.length < 2) die(EXIT.ARGS, 'banner needs "rarities": [{name, rate, soft?, soft_step?, hard?}, ...] top rarity first, at least 2');
  for (const r of spec.rarities) {
    r.rate = Number(r.rate);
    if (!r.name || !(r.rate >= 0 && r.rate <= 1)) die(EXIT.ARGS, `bad rarity ${JSON.stringify(r)}: rate is a fraction 0..1`);
    if (r.counter !== undefined && !['own', 'or_higher'].includes(r.counter)) die(EXIT.ARGS, `bad counter "${r.counter}" on ${r.name}: "or_higher" (default) or "own"`);
    if (r.soft && r.soft_step === undefined) { r.soft_step = r.rate * 10; line('NOTE', `${r.name}: soft_step not given, using rate×10 = ${pct(r.soft_step, 1)} per pull from pull ${r.soft}`); }
  }
  return spec;
}

function bannerRates(rarities) {
  const n = rarities.length;
  const pity = rarities.map((r) => !!(r.soft || r.hard));
  const boosted = (r, k) => {
    if (r.hard && k >= r.hard) return 1;
    return Math.min(1, r.rate + (r.soft && k >= r.soft ? (k - r.soft + 1) * r.soft_step : 0));
  };
  // state: counters (pulls already made since this rarity-or-higher) for rarities with pity
  let dist = new Map([[rarities.map(() => 0).join(','), 1]]);
  const maxHard = Math.max(10, ...rarities.map((r) => r.hard || r.soft || 0));
  const warm = Math.max(2000, maxHard * 40), keep = warm;
  const acc = new Array(n).fill(0);
  for (let it = 0; it < warm + keep; it++) {
    const next = new Map();
    const add = (key, p) => next.set(key, (next.get(key) ?? 0) + p);
    for (const [key, p] of dist) {
      const c = key.split(',').map(Number);
      let left = 1, higherBase = 0;
      for (let i = 0; i < n; i++) {
        const r = rarities[i];
        let q;
        if (i === n - 1) q = 1;
        else {
          const k = c[i] + 1;
          const pr = pity[i] ? boosted(r, k) : r.rate;
          q = (r.hard && k >= r.hard) ? 1 : Math.min(1, pr / Math.max(1e-12, 1 - higherBase));
        }
        const pHit = left * q;
        if (pHit > 0) {
          if (it >= warm) acc[i] += p * pHit;
          // counters: higher rarities advance, this one resets, lower ones reset ("or_higher") or advance ("own")
          add(c.map((v, j) => (!pity[j] || j === i ? 0 : j < i || rarities[j].counter === 'own' ? v + 1 : 0)).join(','), p * pHit);
        }
        left -= pHit;
        higherBase += r.rate;
        if (left <= 1e-15) break;
      }
    }
    dist = next;
  }
  return acc.map((a) => a / keep);
}

async function banner(opt, checks) {
  const spec = bannerSpec(opt);
  if (spec.about) line('ABOUT', spec.about);
  const rs = spec.rarities;
  const sum = rs.reduce((a, r) => a + r.rate, 0);
  line('BANNER', `base: ${rs.map((r) => `${r.name} ${pct(r.rate, 2)}`).join(', ')} (sum ${pct(sum, 2)})`);
  if (Math.abs(sum - 1) > 1e-6) checks.fail('sum', `base rates sum to ${pct(sum, 2)}, not 100% — the disclosed table must add up (the last rarity takes the rest in this model)`);
  const cons = bannerRates(rs);
  line('BANNER', `consolidated (with pity, long run): ${rs.map((r, i) => `${r.name} ${pct(cons[i], 2)}`).join(', ')} (sum ${pct(cons.reduce((a, b) => a + b, 0), 2)})`);
  let cum = 0;
  rs.forEach((r, i) => {
    cum += cons[i];
    if (i < rs.length - 1) line('BANNER', `${r.name} or better: every ${fmt(1 / cum, 2)} pulls on average${r.hard ? `, at most ${r.hard}` : ''}`);
  });
  const cost = opt.cost ?? spec.cost ? { perPull: num(opt.cost ?? spec.cost), currency: opt.currency ?? spec.currency ?? 'currency', usd: num(opt.usd ?? spec.usd) } : null;
  const top = rs[0];
  const topPmf = hitDist({ rate: top.rate, soft: top.soft, step: top.soft_step, hard: top.hard });
  const r1 = report(`${top.name} (top rarity)`, topPmf, cost, !!top.hard);
  if (!top.hard) {
    if (r1.p99 > 3 * r1.E) checks.warn('tail', `no hard pity on ${top.name}: p99 ${r1.p99} pulls is ${fmt(r1.p99 / r1.E, 1)}× the mean — add a hard pity or bad-luck protection`);
  } else checks.pass('pity', `hard pity on ${top.name} at ${top.hard}: worst case bounded`);
  checks.pass('disclose', `publish BOTH tables in-game: base rates and consolidated rates (${rs.map((r, i) => `${r.name} ${pct(cons[i], 2)}`).join(', ')}) plus the pity rules and the player's counter`);
  if (opt.paid || spec.paid) {
    checks.warn('disclosure', 'paid random rewards: exact odds in-game (Apple 3.1.1, Google Play, China, South Korea law from 2024-03-22); Belgium bans paid loot boxes, Australia rates them M+, Brazil bans sales to minors from Mar 2026 — see references/probability.md');
  }
}

export async function run(opt) {
  const sub = opt._[0];
  const checks = new Checks();
  if (sub === 'banner') await banner(opt, checks);
  else if (sub === 'gacha') await gacha(opt, checks);
  else if (sub === 'drop') await drop(opt, checks);
  else if (sub === 'collect') await collect(opt, checks);
  else if (sub === 'chance') await chance(opt, checks);
  else die(EXIT.ARGS, `usage: design odds banner|gacha|drop|collect|chance ...
  banner presets: ${Object.entries(BANNER_PRESETS).map(([k, v]) => `${k} — ${v.about}`).join('; ')}\n  gacha presets: ${Object.entries(GACHA_PRESETS).map(([k, v]) => `${k} — ${v.about}`).join('\n                 ')}`);
  return checks.finish(sub);
}
