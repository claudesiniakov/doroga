// flash.mjs - photosensitivity analysis of a captured frame sequence (WCAG 2.3.1 / XAG 118).
//
// WCAG 2.2 definitions (https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html):
// - general flash: a pair of opposing changes in relative luminance of >= 0.10 where the darker state is < 0.80;
// - red flash: a pair of opposing transitions involving a saturated red: to or from a state with
//   R/(R+G+B) >= 0.8 AND a chromaticity difference > 0.2 in CIE 1976 UCS (u'v');
// - pass if <= 3 flashes in any 1 s, OR the flashing area is below .006 sr = 25% of any 10-degree field
//   (WCAG: a 341x256 rectangle at 1024x768, i.e. a third of the screen in each axis).
// Method: frames are averaged into a grid of cells; each cell's luminance and chromaticity series is
// scanned with hysteresis for changes; a cell's flash count in the trailing 1 s = floor(changes / 2);
// a rate k is "area-qualified" at time t if some (W/3 x H/3) window has >= 25% of its cells at >= k.
import { decodePng } from './pngdec.mjs';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255));
const D65 = [0.1978, 0.4683];

function uvOf(rl, gl, bl) {
  const X = 0.4124 * rl + 0.3576 * gl + 0.1805 * bl;
  const Y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  const Z = 0.0193 * rl + 0.1192 * gl + 0.9505 * bl;
  const d = X + 15 * Y + 3 * Z;
  if (Y < 0.002 || d <= 1e-6) return D65; // black is achromatic
  return [(4 * X) / d, (9 * Y) / d];
}

/** Average a decoded frame into a gw x gh grid: per cell relative luminance, sRGB means, u'v'. */
export function gridOf(img, gw, gh) {
  const n = gw * gh;
  const L = new Float32Array(n), R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  const RL = new Float32Array(n), GL = new Float32Array(n), BL = new Float32Array(n), cnt = new Uint32Array(n);
  const { width: W, height: H, data } = img;
  for (let y = 0; y < H; y++) {
    const cy = Math.min(gh - 1, Math.floor((y * gh) / H));
    for (let x = 0; x < W; x++) {
      const cx = Math.min(gw - 1, Math.floor((x * gw) / W));
      const c = cy * gw + cx, o = (y * W + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      R[c] += r; G[c] += g; B[c] += b;
      RL[c] += LIN[r]; GL[c] += LIN[g]; BL[c] += LIN[b]; cnt[c]++;
    }
  }
  const U = new Float32Array(n), V = new Float32Array(n), red = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const k = cnt[c] || 1;
    RL[c] /= k; GL[c] /= k; BL[c] /= k;
    R[c] /= k * 255; G[c] /= k * 255; B[c] /= k * 255;
    L[c] = 0.2126 * RL[c] + 0.7152 * GL[c] + 0.0722 * BL[c];
    const [u, v] = uvOf(RL[c], GL[c], BL[c]);
    U[c] = u; V[c] = v;
    const sum = R[c] + G[c] + B[c];
    red[c] = sum > 0.1 && R[c] / sum >= 0.8 ? 1 : 0;
  }
  return { L, U, V, red };
}

/**
 * frames: array of PNG paths or decoded images, in capture order at `fps`.
 * Returns { general, red, singleFlashArea, grid, frames } where general/red = { maxRate, atFrame, atTime,
 * areaFrac, changesTotal } and maxRate is the highest flash count in a 1 s window that is area-qualified.
 */
export function analyzeFlashes(frames, fps, { gridW = 96, lumThreshold = 0.10, darkMax = 0.80, uvThreshold = 0.2, areaFrac = 0.25 } = {}) {
  if (!frames.length) return null;
  const first = typeof frames[0] === 'string' ? decodePng(frames[0]) : frames[0];
  const gw = gridW, gh = Math.max(3, Math.round((gridW * first.height) / first.width));
  const n = gw * gh, T = frames.length;
  const grids = frames.map((f, i) => gridOf(i === 0 ? first : typeof f === 'string' ? decodePng(f) : f, gw, gh));

  // ---- per-cell change events (frame index of the extreme / the flip)
  const genEvents = Array.from({ length: n }, () => []);
  const redEvents = Array.from({ length: n }, () => []);
  for (let c = 0; c < n; c++) {
    // luminance hysteresis
    let dir = 0, lo = grids[0].L[c], hi = lo, loT = 0, hiT = 0, start = lo, cur = lo, curT = 0;
    const reg = (a, b, t) => { if (Math.abs(b - a) >= lumThreshold && Math.min(a, b) < darkMax) genEvents[c].push(t); };
    for (let t = 1; t < T; t++) {
      const v = grids[t].L[c];
      if (dir === 0) {
        if (v < lo) { lo = v; loT = t; }
        if (v > hi) { hi = v; hiT = t; }
        if (v - lo >= lumThreshold) { dir = 1; start = lo; cur = v; curT = t; }
        else if (hi - v >= lumThreshold) { dir = -1; start = hi; cur = v; curT = t; }
      } else if (dir === 1) {
        if (v > cur) { cur = v; curT = t; }
        else if (cur - v >= lumThreshold) { reg(start, cur, curT); dir = -1; start = cur; cur = v; curT = t; }
      } else {
        if (v < cur) { cur = v; curT = t; }
        else if (v - cur >= lumThreshold) { reg(start, cur, curT); dir = 1; start = cur; cur = v; curT = t; }
      }
    }
    if (dir !== 0) reg(start, cur, curT);
    // saturated-red flips with a chromaticity jump
    let refRed = grids[0].red[c], refU = grids[0].U[c], refV = grids[0].V[c];
    for (let t = 1; t < T; t++) {
      const g = grids[t];
      if (g.red[c] !== refRed) {
        const d = Math.hypot(g.U[c] - refU, g.V[c] - refV);
        if (d > uvThreshold) redEvents[c].push(t);
        refRed = g.red[c]; refU = g.U[c]; refV = g.V[c];
      } else if (!refRed) { refU = g.U[c]; refV = g.V[c]; }
    }
  }

  // ---- trailing-1s flash counts per cell, area qualification per frame
  const win = Math.max(1, Math.round(fps));
  const ww = Math.max(1, Math.round(gw / 3)), wh = Math.max(1, Math.round(gh / 3));
  const need = Math.ceil(areaFrac * ww * wh);
  const qualify = (events) => {
    let best = { maxRate: 0, atFrame: -1, atTime: null, areaFrac: 0 };
    const counts = new Uint16Array(n);
    const ptrLo = new Uint32Array(n), ptrHi = new Uint32Array(n);
    let changesTotal = 0;
    for (const e of events) changesTotal += e.length;
    if (!changesTotal) return { ...best, changesTotal };
    const integ = new Uint32Array((gw + 1) * (gh + 1));
    for (let t = 0; t < T; t++) {
      let maxC = 0;
      for (let c = 0; c < n; c++) {
        const ev = events[c];
        while (ptrHi[c] < ev.length && ev[ptrHi[c]] <= t) ptrHi[c]++;
        while (ptrLo[c] < ptrHi[c] && ev[ptrLo[c]] <= t - win) ptrLo[c]++;
        counts[c] = (ptrHi[c] - ptrLo[c]) >> 1; // flashes = pairs of opposing changes
        if (counts[c] > maxC) maxC = counts[c];
      }
      for (let k = Math.max(1, best.maxRate); k <= maxC; k++) {
        // integral image of (counts >= k), max window sum
        for (let y = 0; y < gh; y++) {
          let row = 0;
          for (let x = 0; x < gw; x++) {
            row += counts[y * gw + x] >= k ? 1 : 0;
            integ[(y + 1) * (gw + 1) + x + 1] = integ[y * (gw + 1) + x + 1] + row;
          }
        }
        let mx = 0;
        for (let y = 0; y + wh <= gh; y++) for (let x = 0; x + ww <= gw; x++) {
          const s = integ[(y + wh) * (gw + 1) + x + ww] - integ[y * (gw + 1) + x + ww] - integ[(y + wh) * (gw + 1) + x] + integ[y * (gw + 1) + x];
          if (s > mx) mx = s;
        }
        if (mx >= need && (k > best.maxRate || mx / (ww * wh) > best.areaFrac)) best = { maxRate: k, atFrame: t, atTime: t / fps, areaFrac: mx / (ww * wh) };
        if (mx < need) break;
      }
    }
    return { ...best, changesTotal };
  };

  // largest screen fraction that changed (>= 1 general change) within any 1 s: context for the report
  let singleFlashArea = 0;
  for (let t = 0; t < T; t++) {
    let k = 0;
    for (let c = 0; c < n; c++) if (genEvents[c].some((e) => e <= t && e > t - win)) k++;
    singleFlashArea = Math.max(singleFlashArea, k / n);
  }
  return { general: qualify(genEvents), red: qualify(redEvents), singleFlashArea, grid: [gw, gh], window: [ww, wh], frames: T, fps };
}

/** Turn an analysis into verdicts. policy.red: 'strict' (any area-qualified red flash fails) | 'wcag' (> max_per_s fails). */
export function flashVerdicts(a, { maxPerSec = 3, red = 'strict' } = {}) {
  const out = [];
  if (!a) return out;
  const g = a.general;
  const where = (x) => (x.atTime == null ? '' : ` at ${x.atTime.toFixed(2)} s over ${(x.areaFrac * 100).toFixed(0)}% of a screen-third window`);
  if (g.maxRate > maxPerSec) out.push(['FAIL', 'photosensitivity.general', `${g.maxRate} general flashes in 1 s${where(g)} (WCAG 2.3.1 / XAG 118: <= ${maxPerSec}/s on >= 25% of a 10-degree field)`]);
  else if (g.maxRate === maxPerSec) out.push(['WARN', 'photosensitivity.general', `${g.maxRate} flashes in 1 s${where(g)} - at the WCAG limit; repeated triggers will exceed it`]);
  else out.push(['PASS', 'photosensitivity.general', `max ${g.maxRate} area-qualified flash(es)/s (limit ${maxPerSec}); largest changing area ${(a.singleFlashArea * 100).toFixed(0)}% of screen`]);
  const r = a.red;
  if (red === 'strict' ? r.maxRate >= 1 : r.maxRate > maxPerSec) out.push(['FAIL', 'photosensitivity.red', `${r.maxRate} saturated-red flash(es) in 1 s${where(r)} (R/(R+G+B) >= 0.8, delta u'v' > 0.2; skill policy '${red}': ${red === 'strict' ? 'no area-qualified red flash at all' : `<= ${maxPerSec}/s`})`]);
  else out.push(['PASS', 'photosensitivity.red', r.changesTotal ? `red transitions only below the area threshold` : 'no saturated-red transitions']);
  return out;
}
