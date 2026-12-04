// measure: numbers for one effect, windowed with vsync off and a fixed frame step (headless = dummy renderer).
//   fx measure <res://effect.tscn|name> [--fps 60] [--size 640x360] [--height m] [--context res://lvl.tscn
//              --at x,y,z | --at-node N] [--repeat n --interval s] [--renderer r] [--no-overdraw] [--keep]
// Gates: photosensitivity (WCAG 2.3.1 general + red flash, area-qualified), lifetime + leak (one-shot
// freed), visibility box vs real particle bounds (culling pops), first-emission pipeline compilations
// (warm-up), overdraw (3D, calibrated debug draw), screen coverage, draw calls/primitives, GPU time.
import { readdirSync, rmSync, existsSync } from 'node:fs';
import { EXIT, line, readJson, num, posix, Checks, fmt, pct, writeJson } from '../lib/util.mjs';
import { budgetFor } from '../lib/project.mjs';
import { prepare, tool, outDir, resolveEffect } from '../lib/ctx.mjs';
import { decodePng } from '../lib/pngdec.mjs';
import { diffStats, overdrawLayers, composeSheet } from '../lib/frames.mjs';
import { analyzeFlashes, flashVerdicts } from '../lib/flash.mjs';
import { findRecipe } from '../lib/recipes.mjs';

const median = (a) => { const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export async function run(opt) {
  const ctx = await prepare(opt);
  const effect = resolveEffect(ctx, opt._[0], { prefer2d: !!opt['2d'] });
  const name = effect.split('/').pop().replace(/\.tscn$/, '');
  const fps = num(opt.fps, 60);
  const dir = outDir(ctx, 'measure', name);
  const args = ['--effect', effect, '--out', dir, '--fps', String(fps)];
  for (const k of ['size', 'duration', 'context', 'at', 'at-node', 'repeat', 'interval', 'leak-wait']) if (opt[k] !== undefined && opt[k] !== true) args.push(`--${k}`, String(opt[k]));
  if (opt['no-overdraw']) args.push('--no-overdraw');
  if (opt.warm) args.push('--warm');
  let recipe = null;
  try { recipe = findRecipe(ctx.info.root, name.replace(/_2d$/, ''), ctx.profile.output?.dir).recipe; } catch { /* not a recipe effect */ }
  const height = opt.height ?? recipe?.stage?.height;
  if (height !== undefined && height !== true) args.push('--height', String(height));
  const renderer = opt.renderer && opt.renderer !== true ? String(opt.renderer) : null;
  const r = await tool(ctx, 'measure', args, { windowed: true, fps, renderer, opt, timeoutMs: 300000 });
  if (r.code !== 0) return r.code;
  const m = readJson(`${dir}/measure.json`);
  const budget = budgetFor(ctx.profile, ctx.info);
  const acc = ctx.profile.accessibility ?? {};
  const c = new Checks();
  const category = recipe?.category ?? 'effect';
  const small = ['hit', 'muzzle', 'pickup', 'ui', 'number'].includes(category);

  // ---- frames: coverage vs the pre-spawn frame
  const frames = m.frames;
  const base = decodePng(frames[0].file);
  let peakCov = 0, peakI = 0, peakE = -1, sumCov = 0, active = 0;
  frames.forEach((f, i) => {
    if (i < m.pre_frames) return;
    const s = diffStats(base, decodePng(f.file));
    f.cov = s.coverage;
    if (s.coverage > peakCov) peakCov = s.coverage;
    if (s.energy > peakE) { peakE = s.energy; peakI = i; }
    if (s.coverage > 0.001) { sumCov += s.coverage; active++; }
  });
  const meanCov = active ? sumCov / active : 0;
  const covLim = small ? budget.coverage_hit_max ?? 0.12 : budget.coverage_big_max ?? 0.6;
  c[peakCov > covLim * 1.5 ? 'warn' : 'pass']('readability.coverage', `peak ${pct(peakCov)} of the view changed, mean ${pct(meanCov)} while visible (${category} target <= ${pct(covLim, 0)} at this framing; bigger hides gameplay)`);

  // ---- photosensitivity on every frame (pre-roll included, so a flash at t=0 has its "before")
  const fa = analyzeFlashes(frames.map((f) => f.file), fps);
  for (const [lv, id, msg] of flashVerdicts(fa, { maxPerSec: acc.flash_max_per_s ?? 3, red: acc.red_flash ?? 'strict' })) c.add(lv, id, msg);

  // ---- lifetime and leaks
  const oneShot = !m.looping;
  if (oneShot) {
    if (m.alive_at_end) c.fail('cleanup.leak', `one-shot effect still in the tree ${fmt(m.end_t, 2)} s after spawn (particles finished at ${m.finished_at >= 0 ? fmt(m.finished_at, 2) + ' s' : 'never'}): nothing frees it. Use a VfxEffect root (auto_free) or connect 'finished' to queue_free`);
    else c.pass('cleanup.freed', `freed at ${fmt(m.freed_at, 2)} s (finished signal ${m.finished_at >= 0 ? fmt(m.finished_at, 2) + ' s' : '-'})`);
    if (m.leaked_nodes > 0 && !m.alive_at_end) c.warn('cleanup.nodes', `${m.leaked_nodes} node(s) more than before the spawn after it was freed`);
    const durLim = small ? budget.hit_duration_s ?? 0.6 : budget.big_duration_s ?? 2.5;
    const dur = m.finished_at >= 0 ? m.finished_at : m.freed_at;
    if (dur >= 0) c[dur > durLim * 1.5 ? 'warn' : 'pass']('timing.duration', `${fmt(dur, 2)} s until finished (${category} target <= ${durLim} s)`);
  } else c.pass('cleanup.looping', 'looping effect: stop() it (fades out, then frees) - not leak-checked');

  // ---- visibility box vs the real particle bounds
  if (m.bounds.captured) {
    const o = m.bounds.overflow;
    if (o > 0.02 && m.dim === '2d') c.warn('bounds.visibility', `GPUParticles2D.capture_rect reports ${pct(o)} beyond the visibility rect (layer ${m.bounds.layer}). In 4.7.1 capture_rect over-reported burst emitters ~3x vs the rendered spread in our tests: confirm with fx film --zoom 0.5 before growing it. visible ${JSON.stringify(m.bounds.visibility)} vs reported ${JSON.stringify(m.bounds.captured)}`);
    else if (o > 0.02) c.fail('bounds.visibility', `particles leave the visibility ${m.dim === '3d' ? 'AABB' : 'rect'} by ${pct(o)} of its size (layer ${m.bounds.layer}): the effect pops out when the box leaves the screen. Rebuild with fx make (generated box) or grow it. visible ${JSON.stringify(m.bounds.visibility)} vs real ${JSON.stringify(m.bounds.captured)}`);
    else c.pass('bounds.visibility', `real particle bounds stay inside the visibility box (overflow ${pct(o)})`);
  } else c.info('bounds', m.renderer === 'gl_compatibility' ? 'not checked on Compatibility: capture_aabb()/capture_rect() fail on GLES3 in 4.7.1 - check on Forward+ (fx measure --renderer forward_plus) or trust the generated box' : 'no particle bounds captured (no GPU particles alive at the sampled frames)');

  // ---- first-emission compilations
  const cf = m.compilations.first, cs = m.compilations.second, cw = m.compilations.warmup;
  const warmNote = cw >= 0 ? ` after VfxWarmup (which compiled ${cw})` : '';
  if (m.renderer === 'gl_compatibility') c.info('stutter.first_emission', `Compatibility does not count pipeline compilations (monitors read ${cf}); GLES3 still compiles shaders on first use - warm up anyway (VfxWarmup)`);
  else if (cf > 0) c.warn('stutter.first_emission', `${cf} pipeline compilation(s) on the first spawn${warmNote}, ${cs} on the second: ${cw >= 0 ? 'the warm-up did not cover everything (other material/viewport?)' : 'warm it up during loading (VfxWarmup; prove it with fx measure --warm) or the first hit hitches'}`);
  else c.pass('stutter.first_emission', `no pipeline compilations on first spawn${warmNote} (${cs} on the second)`);

  // ---- render monitors
  const [bd, bp] = m.monitors.baseline, [pd, pp] = m.monitors.peak;
  const dc = pd - bd;
  const dcLim = budget.draw_calls_per_effect ?? 12;
  c[dc > dcLim * 1.5 ? 'fail' : dc > dcLim ? 'warn' : 'pass']('budget.draw_calls', `+${dc} draw calls at peak (${bd} -> ${pd}), +${pp - bp} primitives (budget ${dcLim}, tier ${budget.tier})`);
  const parts = m.layers.reduce((s, l) => s + l.amount, 0);
  const pLim = budget.particles_per_effect ?? 400;
  c[parts > pLim * 1.5 ? 'fail' : parts > pLim ? 'warn' : 'pass']('budget.particles', `${parts} particles max (sum of amounts; budget ${pLim})`);
  for (const l of m.layers) if (l.preprocess > 3) c.warn('perf.preprocess', `${l.name}: preprocess ${l.preprocess} s simulates that much on every spawn`);
  const g0 = median(m.gpu_ms.baseline), g1 = median(m.gpu_ms.run.filter((x, i) => (frames[i + m.pre_frames]?.cov ?? 0) > 0.001));
  c.info('gpu', `median GPU frame ${fmt(g0, 3)} ms -> ${fmt(g1, 3)} ms with the effect (${fmt(g1 - g0, 3)} ms; this desktop GPU at ${m.size.join('x')} - indicative only, measure on the target device)`);

  // ---- overdraw
  let odPeakImg = null;
  if (m.overdraw?.ok) {
    const [cal0, cal1, cal2] = m.overdraw.cal.map((f) => decodePng(f));
    const lin2 = overdrawLayers(cal2, cal0, cal1);
    const lin = lin2.ok ? lin2.meanLayers : 0;
    let worstP95 = 0, worstMean = 0, worstFrame = null, sat = 0;
    for (const f of m.overdraw.frames) {
      const img = decodePng(f.file);
      const o = overdrawLayers(img, cal0, cal1);
      if (!o.ok) { c.info('overdraw', o.why); break; }
      if (o.p95Layers > worstP95 || (o.p95Layers === worstP95 && o.meanLayers > worstMean)) { worstP95 = o.p95Layers; worstMean = o.meanLayers; worstFrame = f.file; sat = o.saturatedFrac; odPeakImg = img; }
    }
    if (worstFrame) {
      const lim = budget.overdraw_peak ?? 8, limMean = budget.overdraw_mean ?? 4;
      const satNote = sat > 0.02 ? ` (${pct(sat)} of covered pixels saturate the debug view: real peak is higher)` : '';
      const lvl = worstP95 > lim * 1.5 ? 'fail' : worstP95 > lim || worstMean > limMean ? 'warn' : 'pass';
      c[lvl]('budget.overdraw', `p95 ${worstP95} layers, mean ${fmt(worstMean, 1)} over the effect's footprint at its worst frame${satNote} (budget p95 ${lim}, mean ${limMean}; calibration check: 2 quads = ${fmt(lin, 2)} layers)`);
    }
  } else if (m.dim === '2d') c.info('overdraw', '2D: no overdraw view - judge by particle count, sizes and coverage; big soft sprites cost the most');
  else c.info('overdraw', `not measured (${m.renderer === 'gl_compatibility' ? 'Compatibility has no overdraw debug draw' : 'skipped'})`);

  // ---- sheet: peak frame + overdraw frame
  const rows = [{ label: 'PEAK', sub: `t ${Math.round(frames[peakI].t * 1000)} ms\ncoverage ${pct(peakCov)}`, frames: [{ path: frames[peakI].file, caption: 'PEAK FRAME', highlight: true }] }];
  if (odPeakImg) rows[0].frames.push({ img: odPeakImg, caption: 'OVERDRAW (BRIGHTER = MORE LAYERS)' });
  const png = `${dir}/measure.png`;
  const [w, h] = m.size;
  composeSheet(rows, png, { title: `MEASURE ${name} ${m.dim} ${m.renderer}`, cell: [320, Math.round((320 * h) / w)] });
  writeJson(`${dir}/summary.json`, { effect, checks: c.items, flash: fa, coverage: { peak: peakCov, mean: meanCov }, compilations: m.compilations, monitors: m.monitors, finished_at: m.finished_at, freed_at: m.freed_at });
  if (!opt.keep) for (const f of readdirSync(dir)) if (/^(f|od)_\d+\.png$/.test(f) && `${dir}/${f}` !== frames[peakI].file) rmSync(`${dir}/${f}`);
  line('SHEET', posix(png));
  return c.finish(`measure ${name}`);
}
