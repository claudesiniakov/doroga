// film: frame-by-frame film strip of an effect (windowed, fixed fps) -> one PNG sheet to Read.
//   fx film <res://effect.tscn|name> [--fps 30] [--frames 10] [--rows dark,light] [--size 400x300]
//           [--height m] [--context res://level.tscn --at x,y,z | --at-node Name] [--repeat n --interval s]
//           [--zoom 2] [--renderer gl_compatibility|mobile|forward_plus] [--keep]
// Rows: the effect on a dark and a light stage (additive effects vanish on bright backgrounds), and its
// VALUE row (grey: does it read without hue?). The yellow frame is the peak (most screen energy).
import { readdirSync, rmSync } from 'node:fs';
import { EXIT, line, readJson, num, posix, fmt } from '../lib/util.mjs';
import { prepare, tool, outDir, resolveEffect } from '../lib/ctx.mjs';
import { decodePng } from '../lib/pngdec.mjs';
import { diffStats, toGray, composeSheet, pickFrames } from '../lib/frames.mjs';
import { findRecipe } from '../lib/recipes.mjs';

export async function run(opt) {
  const ctx = await prepare(opt);
  const effect = resolveEffect(ctx, opt._[0], { prefer2d: !!opt['2d'] });
  const name = effect.split('/').pop().replace(/\.tscn$/, '');
  let recipe = null;
  try { recipe = findRecipe(ctx.info.root, name.replace(/_2d$/, ''), ctx.profile.output?.dir).recipe; } catch { /* not a recipe effect */ }
  const small = ['hit', 'muzzle', 'pickup', 'ui'].includes(recipe?.category);
  const fps = num(opt.fps, small ? 60 : 30);
  const dir = outDir(ctx, 'film', name);
  const args = ['--effect', effect, '--out', dir, '--fps', String(fps)];
  for (const k of ['rows', 'size', 'duration', 'context', 'at', 'at-node', 'repeat', 'interval', 'max-frames', 'zoom']) if (opt[k] !== undefined && opt[k] !== true) args.push(`--${k}`, String(opt[k]));
  // stage height: recipe hint (hits at chest height, explosions on the ground)
  const height = opt.height ?? recipe?.stage?.height;
  if (height !== undefined && height !== true) args.push('--height', String(height));
  const renderer = opt.renderer && opt.renderer !== true ? String(opt.renderer) : null;
  const r = await tool(ctx, 'film', args, { windowed: true, fps, renderer, opt });
  if (r.code !== 0) return r.code;
  const meta = readJson(`${dir}/film.json`);
  const nPick = num(opt.frames, 8);
  const rowsOut = [];
  let notes = [];
  const rowNames = Object.keys(meta.rows);
  // analysis on the first row (dark or context): energy per frame vs the pre-spawn frame
  const main = meta.rows[rowNames[0]];
  const base = decodePng(main[0].file);
  const stats = main.map((f) => ({ ...f, ...diffStats(base, decodePng(f.file)) }));
  let peak = 0;
  stats.forEach((s, i) => { if (s.energy > stats[peak].energy) peak = i; });
  const pe = stats[peak].energy;
  const firstVis = stats.findIndex((s) => s.coverage > 0.0005 && s.t >= 0);
  const after = stats.slice(peak);
  const half = after.find((s) => s.energy < pe * 0.5);
  const end = after.find((s) => s.energy < pe * 0.05 || s.coverage < 0.0005);
  const ev = meta.events[rowNames[0]] ?? {};
  const ms = (t) => (t == null || t < 0 ? '-' : `${Math.round(t * 1000)} ms`);
  line('PHASES', `first visible ${ms(stats[firstVis]?.t)} · peak ${ms(stats[peak].t)} (coverage ${(stats[peak].coverage * 100).toFixed(1)}% of view) · 50% decay ${ms(half?.t)} · gone ${ms(end?.t)} · finished signal ${ms(ev.finished)} · freed ${ms(ev.freed)}${meta.looping ? ' (looping)' : ''}`);
  const tPeak = stats[peak].t, tHalf = half?.t;
  if (!meta.looping && tPeak != null && tHalf != null) {
    const rise = Math.max(tPeak - (stats[firstVis]?.t ?? 0), 0);
    const fall = tHalf - tPeak;
    line('TIMING', `rise ${Math.round(rise * 1000)} ms -> fall-to-half ${Math.round(fall * 1000)} ms (${fall > rise ? 'fast attack, slower release: reads as an impact' : 'slow attack: reads as a build-up - fine for anticipation, mushy for hits'})`);
  }
  // pick frames: dense early, always include the peak
  const start = Math.max(0, main.findIndex((f) => f.t >= 0) - 1); // one frame before the spawn
  const idx = pickFrames(main.length - start, nPick, { must: [peak - start, Math.max(firstVis, 0) - start], gamma: meta.looping ? 1 : 1.7 }).map((i) => i + start);
  for (const rn of rowNames) {
    const fr = meta.rows[rn];
    rowsOut.push({ label: rn.toUpperCase(), sub: rn === 'dark' ? 'dark stage' : rn === 'light' ? 'light stage\nadditive fades here' : 'in game', frames: idx.filter((i) => i < fr.length).map((i) => ({ path: fr[i].file, caption: `${Math.round(fr[i].t * 1000)}MS`, highlight: i === peak })) });
  }
  if (rowNames[0] !== 'context') {
    rowsOut.push({ label: 'VALUE', sub: 'grey of the dark row\nshape must still read', frames: idx.map((i) => ({ img: toGray(decodePng(main[i].file)), caption: `${Math.round(main[i].t * 1000)}MS`, highlight: i === peak })) });
  }
  const [w, h] = meta.size;
  const cw = 260, ch = Math.round((cw * h) / w);
  notes = [`${effect} ${meta.dim} ${fps} FPS fixed. Grid 1 M, capsule 1.8 M (3D) / figure 1 X 1.5 M (2D). Yellow = peak frame.`];
  const png = `${dir}/sheet.png`;
  composeSheet(rowsOut, png, { title: `FILM ${name}  ${meta.dim}  ${renderer ?? ctx.info.renderer}`, notes, cell: [cw, ch] });
  if (!opt.keep) for (const f of readdirSync(dir)) if (/^(dark|light|context)_\d+\.png$/.test(f)) rmSync(`${dir}/${f}`);
  line('SHEET', posix(png));
  line('LOOK', 'Read the sheet: silhouette/shape at the peak, value contrast (VALUE row), dark vs light, anticipation -> impact -> dissipation, nothing hides the character');
  line('RESULT', `PASS film ${name} (${main.length} frames, peak at ${fmt(stats[peak].t * 1000, 0)} ms)`);
  return EXIT.OK;
}
