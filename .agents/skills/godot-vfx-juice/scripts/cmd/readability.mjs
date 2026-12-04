// readability: can the player read the WORLD in these gameplay frames? Dark or busy scenes, judged on PNG frames
// (a --shot series, a JuiceFrameLog capture, phone screenshots). No Godot needed.
//   fx readability --frames <dir|a.png,b.png> [--hero x,y,w,h --hero-color #rrggbb[,#rrggbb]] [--ui 84-96,147]
//                  [--skip 0-14]
//                  [--dark 60] [--out <dir>: readability.json + readability_sheet.png] [--verbose]
// Why: our dark ASCII build passed every effect check while its world read as "noise on black": 30-97 % of the
// pixels near black, a hero that was a red blob with no edge and no light around him, hidden under a canopy, and
// tutorial dims of 0.70 that turned the world black. Thresholds come from 8 profitable games (references/
// readability.md; LA = Last Asylum, the only dark one). Checks, per gameplay frame:
//   near_black   mean < 8 or >= 90 % of pixels < 8: a black frame outside loading (0 in any reference's play)
//   mean_floor   mean luma >= 24 (darkest reference gameplay: LA under a forced dim, 28)
//   black_share  pixels < 10 luma: FAIL > 25 %, WARN > 15 % (LA play <= 10 %, KR/TS <= 5 %, modal dims 14-20 %)
//   light_pool   dark frames: hero disc (23 % w) vs the field 600-900 px away at 1080: FAIL < 1.5x, WARN < 2.5x
//   hero_outline edge between hero and ground >= 30 luma levels (ink outline / rim) on at least half of 16 sectors
//                around him (median sector; his own gear on a few sectors does not decide); bright frames may pass by hue
//   hero_visible hero blob >= 25 % of its median size in the series (not hidden under props)
//   dim          frame-to-frame dim in a dark scene (next frame not --ui): FAIL alpha > 0.45, WARN > 0.33 (LA 0.31)
// --ui frames (modals, result screens, choice panels) skip the world checks but not near_black; --skip drops frames.
// --hero x,y,w,h: the search box (fractions of the frame, or px) where the hero stands; --hero-color: his key colour,
// or a list of them for a two-tone hero (hood and cloak): one figure, not a hood with "ground" under it.
import { existsSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { EXIT, Checks, die, line, list, num, fmt, writeJson, posix } from '../lib/util.mjs';
import { decodePng } from '../lib/pngdec.mjs';
import * as R from '../lib/readability.mjs';
import { writeSheet } from '../lib/readability-sheet.mjs';

export const T = {
  nearBlackMean: 8, nearBlackShare: 0.9, meanFloor: 24, blackFail: 0.25, blackWarn: 0.15,
  poolFail: 1.5, poolWarn: 2.5, edge: 30, hueDE: 0.1, visible: 0.25, dimFail: 0.45, dimWarn: 0.33, dimSpread: 0.35,
};

/** The last integer in a file name (f_084.png -> 84), or null. */
export const frameNo = (name) => { const m = /(\d+)(?!.*\d)/.exec(basename(name)); return m ? Number(m[1]) : null; };

/** "0-14,86" -> predicate over frame numbers. */
export function rangeSet(spec) {
  const parts = list(spec).map((p) => p.split('-').map(Number));
  return (n) => n !== null && parts.some(([a, b]) => (b === undefined ? n === a : n >= a && n <= b));
}

function frameFiles(spec) {
  if (!spec || spec === true) die(EXIT.ARGS, 'which frames? --frames <dir> or --frames a.png,b.png');
  const s = String(spec);
  if (existsSync(s) && statSync(s).isDirectory()) {
    const files = readdirSync(s).filter((f) => /\.png$/i.test(f)).map((f) => join(s, f));
    return files.sort((a, b) => (frameNo(a) ?? 0) - (frameNo(b) ?? 0) || a.localeCompare(b));
  }
  const files = list(s);
  for (const f of files) if (!existsSync(f)) die(EXIT.ARGS, `no frame ${f}`);
  return files;
}

/** --hero x,y,w,h in fractions (all <= 1) or px of the source frame -> a box in work px. */
function heroBox(spec, work) {
  if (!spec || spec === true) return null;
  const v = String(spec).split(',').map(Number);
  if (v.length !== 4 || v.some((x) => !Number.isFinite(x))) die(EXIT.ARGS, '--hero x,y,w,h (fractions 0..1 or source px)');
  const frac = v.every((x) => x <= 1);
  const sx = frac ? work.w : 1 / work.k, sy = frac ? work.h : 1 / work.k;
  return { x: Math.round(v[0] * sx), y: Math.round(v[1] * sy), w: Math.max(2, Math.round(v[2] * sx)), h: Math.max(2, Math.round(v[3] * sy)) };
}

function measure(file, opt) {
  const work = R.workImage(decodePng(file));
  const m = { file, name: basename(file), n: frameNo(file), work, ...R.lumaStats(work) };
  const box = heroBox(opt.hero, work);
  m.box = box;
  const keys = opt['hero-color'] ? String(opt['hero-color']).split(',').map((h) => R.hexRgb(h.trim())) : null;
  if (keys && keys.some((k) => !k)) die(EXIT.ARGS, `--hero-color ${opt['hero-color']}: use #rrggbb[,#rrggbb]`);
  m.hero = box && keys ? R.heroMask(work, box, keys, num(opt['hero-tolerance'], 0.08)) : null;
  const c = m.hero ? [m.hero.cx, m.hero.cy] : box ? [box.x + box.w / 2, box.y + box.h / 2] : null;
  if (c) m.pool = R.poolRatio(work, c[0], c[1]);
  if (m.hero) m.edge = R.outlineContrast(work, m.hero, T.edge);
  return m;
}

/** Per-frame verdicts: {id: [level, message]} for the frames' own checks. */
function judge(m, ctx) {
  const v = {};
  const dark = m.mean < ctx.dark;
  if (m.mean < T.nearBlackMean || m.dark >= T.nearBlackShare) v.near_black = ['FAIL', `mean ${fmt(m.mean, 1)}, ${fmt(m.dark * 100, 0)} % < 8`];
  if (m.ui || v.near_black) return v;
  if (m.mean < T.meanFloor) v.mean_floor = ['FAIL', `mean ${fmt(m.mean, 1)} < ${T.meanFloor}`];
  if (m.black > T.blackWarn) v.black_share = [m.black > T.blackFail ? 'FAIL' : 'WARN', `${fmt(m.black * 100, 0)} % < 10 luma`];
  if (m.pool && dark && m.pool.ratio < T.poolWarn) v.light_pool = [m.pool.ratio < T.poolFail ? 'FAIL' : 'WARN', `pool ${fmt(m.pool.ratio, 2)}x (${fmt(m.pool.pool, 0)} vs field ${fmt(m.pool.field, 0)})`];
  if (ctx.heroArea && (!m.hero || m.hero.area < ctx.heroArea * T.visible)) v.hero_visible = ['FAIL', `hero blob ${m.hero ? fmt(m.hero.area / ctx.heroArea * 100, 0) : 0} % of its median size`];
  else if (m.hero && leaks(m.hero, m.box)) v.hero_outline = [dark ? 'FAIL' : 'WARN', 'the hero colour fills the search box: he does not separate from the ground (or --hero-color/--hero is off)'];
  else if (m.edge && m.edge.sep < T.edge) v.hero_outline = edgeVerdict(m, dark);
  return v;
}

/** The colour mask spread over the whole search box: the hero's colour is the ground's. */
const leaks = (hero, box) => hero.bbox.w >= box.w * 0.95 && hero.bbox.h >= box.h * 0.95;

function edgeVerdict(m, dark) {
  const e = m.edge;
  const msg = `edge ${fmt(e.sep, 0)} levels, holds on ${e.held} of ${e.sectors} sectors (whole ring: hero edge ${fmt(e.edge, 0)}, just outside ${fmt(e.near, 0)}, ground ${fmt(e.far, 0)}), hue dE ${fmt(e.hueDE, 3)}`;
  if (dark) return ['FAIL', msg + ': dark scene needs an ink outline or rim'];
  return [e.hueDE >= T.hueDE ? 'PASS' : 'WARN', msg];
}

/** Dims between consecutive frames of a dark scene; the dimmed frame must not be a --ui frame (modals may dim). */
function judgeDims(frames, ctx) {
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (b.idx - a.idx !== 1 || b.ui || a.mean >= ctx.dark || b.verdict.near_black) continue;   // neighbours only
    const d = b.dimRaw;
    if (!d || d.spread > T.dimSpread || d.alpha <= T.dimWarn) continue;
    b.verdict.dim = [d.alpha > T.dimFail ? 'FAIL' : 'WARN', `dim ${fmt(d.alpha, 2)} after ${a.name} (spread ${fmt(d.spread, 2)})`];
  }
}

/** Measures frame by frame, keeping only the previous work image (for the dim): memory stays flat on long runs. */
function measureAll(files, all, ui, opt) {
  let prev = null;
  return files.map((f) => {
    const m = { ...measure(f, opt), ui: ui(frameNo(f)), idx: all.indexOf(f) };
    if (prev && m.idx - prev.idx === 1) m.dimRaw = R.dimAlpha(prev.work, m.work);
    if (prev) prev.work = null;
    prev = m;
    return m;
  });
}

function medianHeroArea(frames) {
  const a = frames.filter((f) => !f.ui && f.hero).map((f) => f.hero.area).sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
}

function report(frames, checks, ids) {
  const scope = frames.filter((f) => !f.ui).length;
  for (const id of ids) {
    const hit = frames.filter((f) => f.verdict[id] && f.verdict[id][0] !== 'PASS');
    const fails = hit.filter((f) => f.verdict[id][0] === 'FAIL');
    const level = fails.length ? 'FAIL' : hit.length ? 'WARN' : 'PASS';
    const worst = hit.slice(0, 6).map((f) => `${f.name} ${f.verdict[id][1]}`).join('; ');
    checks.add(level, id, hit.length ? `${fails.length} FAIL + ${hit.length - fails.length} WARN of ${id === 'near_black' ? frames.length : scope} frames: ${worst}${hit.length > 6 ? ' ...' : ''}` : `all ${id === 'near_black' ? frames.length : scope} frames`);
  }
}

export async function run(opt) {
  const ui = rangeSet(opt.ui), skip = rangeSet(opt.skip);
  const all = frameFiles(opt.frames);
  const files = all.filter((f) => !skip(frameNo(f)));
  if (!files.length) die(EXIT.ARGS, 'no frames left after --skip');
  const frames = measureAll(files, all, ui, opt);
  const ctx = { dark: num(opt.dark, 60), heroArea: opt['hero-color'] ? medianHeroArea(frames) : 0 };
  for (const f of frames) f.verdict = judge(f, ctx);
  judgeDims(frames, ctx);
  for (const f of frames) frameLine(f, opt.verbose);
  const checks = new Checks();
  const ids = ['near_black', 'mean_floor', 'black_share', 'dim'];
  if (opt.hero) ids.push('light_pool');
  if (opt.hero && opt['hero-color']) ids.push('hero_visible', 'hero_outline');
  else checks.info('hero', 'no --hero/--hero-color: light pool, outline and visibility of the hero not checked');
  report(frames, checks, ids);
  finishOutputs(frames, opt);
  return checks.finish(`readability: ${frames.length} frames (${frames.filter((f) => f.ui).length} ui)`);
}

function frameLine(f, verbose) {
  const bad = Object.entries(f.verdict).filter(([, v]) => v[0] !== 'PASS');
  if (!bad.length && !verbose) return;
  const extra = [f.pool ? `pool ${fmt(f.pool.ratio, 2)}x` : '', f.edge ? `edge ${fmt(f.edge.sep, 0)} (${f.edge.held}/${f.edge.sectors})` : '', f.hero ? `hero ${f.hero.area}px` : ''].filter(Boolean).join(' ');
  line('FRAME', `${f.name}${f.ui ? ' (ui)' : ''} mean ${fmt(f.mean, 1)} black ${fmt(f.black * 100, 0)}% p5 ${fmt(f.p5, 0)} ${extra}${bad.length ? ' | ' + bad.map(([id, v]) => `${v[0]} ${id}`).join(', ') : ''}`);
}

function finishOutputs(frames, opt) {
  if (!opt.out || opt.out === true) return;
  const dir = String(opt.out);
  mkdirSync(dir, { recursive: true });
  const rows = frames.map((f) => ({ frame: f.name, ui: f.ui, mean: +fmt(f.mean, 1), black: +fmt(f.black, 3), p5: +fmt(f.p5, 1),
    pool: f.pool ? +fmt(f.pool.ratio, 2) : null, edge: f.edge ? +fmt(f.edge.sep, 1) : null, edge_held: f.edge ? `${f.edge.held}/${f.edge.sectors}` : null, hero_area: f.hero?.area ?? null,
    verdict: Object.fromEntries(Object.entries(f.verdict).map(([k, v]) => [k, v[0]])) }));
  writeJson(join(dir, 'readability.json'), { thresholds: T, frames: rows });
  line('JSON', posix(join(dir, 'readability.json')));
  const bad = frames.filter((f) => Object.values(f.verdict).some((v) => v[0] === 'FAIL'));
  const png = writeSheet(bad.length ? bad : frames, join(dir, 'readability_sheet.png'));
  if (png) line('SHEET', `${posix(png)} (${bad.length ? 'first 12 failing frames' : 'first 12 frames'}: look at it)`);
}
