// frames.mjs - image analysis of captured frames (coverage, energy, overdraw layers) and the film-strip
// sheet composer (pure Node: pngdec + raster + png).
import { writeFileSync } from 'node:fs';
import { decodePng } from './pngdec.mjs';
import { encodePng } from './png.mjs';
import { makeImage, blitScaled, drawText, fillRect, textWidth } from './raster.mjs';

const load = (f) => (typeof f === 'string' ? decodePng(f) : f);

/** Fraction of pixels that differ from the baseline by more than thr (max channel, 0..1), plus energy and bbox. */
export function diffStats(base, img, thr = 0.08) {
  base = load(base); img = load(img);
  const n = img.width * img.height, t = thr * 255;
  let hit = 0, energy = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, lum = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const d = Math.max(Math.abs(img.data[o] - base.data[o]), Math.abs(img.data[o + 1] - base.data[o + 1]), Math.abs(img.data[o + 2] - base.data[o + 2]));
    lum += 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
    if (d > t) {
      hit++; energy += d;
      const x = i % img.width, y = (i / img.width) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return { coverage: hit / n, energy: energy / (n * 255), meanLum: lum / (n * 255), bbox: x1 >= 0 ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null };
}

/**
 * Overdraw layers from a DEBUG_DRAW_OVERDRAW capture, calibrated with an empty frame (cal0) and a frame
 * with exactly one full-screen transparent layer (cal1). Per pixel: (v - v0) / (v1 - v0) on the channel
 * with the largest calibration step. Saturated pixels (any channel >= 254) mean "at least this many".
 */
export function overdrawLayers(img, cal0, cal1, roi = null) {
  img = load(img); cal0 = load(cal0); cal1 = load(cal1);
  // pick the channel with the biggest 1-layer step (sampled at the centre)
  const ci = ((cal1.height >> 1) * cal1.width + (cal1.width >> 1)) * 4;
  let ch = 0, step = 0;
  for (let k = 0; k < 3; k++) { const s = cal1.data[ci + k] - cal0.data[ci + k]; if (s > step) { step = s; ch = k; } }
  if (step < 2) return { ok: false, why: 'calibration step too small (overdraw debug draw not supported by this renderer?)' };
  const n = img.width * img.height;
  let sum = 0, cnt = 0, peak = 0, saturated = 0, over2 = 0, over4 = 0;
  const hist = new Uint32Array(64);
  for (let i = 0; i < n; i++) {
    if (roi) { const x = i % img.width, y = (i / img.width) | 0; if (x < roi[0] || y < roi[1] || x >= roi[0] + roi[2] || y >= roi[1] + roi[3]) continue; }
    const o = i * 4;
    const v = img.data[o + ch] - cal0.data[o + ch];
    if (v <= step * 0.5) continue; // not covered by the effect
    const layers = v / step;
    if (img.data[o + ch] >= 254) saturated++;
    sum += layers; cnt++;
    if (layers > peak) peak = layers;
    if (layers >= 2) over2++;
    if (layers >= 4) over4++;
    hist[Math.min(63, Math.round(layers))]++;
  }
  // p95 of covered pixels
  let acc = 0, p95 = 0;
  for (let k = 0; k < 64; k++) { acc += hist[k]; if (acc >= cnt * 0.95) { p95 = k; break; } }
  return { ok: true, step, channel: 'RGB'[ch], covered: cnt / n, meanLayers: cnt ? sum / cnt : 0, peakLayers: peak, p95Layers: p95, saturatedFrac: cnt ? saturated / cnt : 0,
    maxCountable: Math.floor((255 - cal0.data[ci + ch]) / step), screenLayers: sum / n, over2: over2 / n, over4: over4 / n };
}

/** Rec.709 luma grey copy (value check: does the effect still read without hue?). */
export function toGray(img) {
  img = load(img);
  const out = { width: img.width, height: img.height, data: new Uint8Array(img.data.length) };
  for (let i = 0; i < img.data.length; i += 4) {
    const y = Math.round(0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2]);
    out.data[i] = out.data[i + 1] = out.data[i + 2] = y; out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Compose a film sheet. rows: [{label, sub, frames: [{img|path, caption, highlight}]}].
 * cell: [w,h] of each thumbnail. Returns the PNG path.
 */
export function composeSheet(rows, outPng, { title = '', notes = [], cell = [200, 150], labelW = 150 } = {}) {
  const pad = 6, capH = 18, titleH = title ? 28 : 0, noteH = notes.length ? notes.length * 18 + 8 : 0;
  const cols = Math.max(...rows.map((r) => r.frames.length));
  const W = labelW + cols * (cell[0] + pad) + pad;
  const H = titleH + rows.length * (cell[1] + capH + pad) + pad + noteH;
  const img = makeImage(W, H, [22, 23, 27, 255]);
  if (title) drawText(img, fit(title, W - 16, 2), 8, 7, [235, 235, 235, 255], 2);
  rows.forEach((r, ri) => {
    const y = titleH + pad + ri * (cell[1] + capH + pad);
    drawText(img, fit(r.label ?? '', labelW - 12, 2), 6, y + 4, [255, 255, 255, 255], 2);
    String(r.sub ?? '').split('\n').forEach((s, k) => drawText(img, fit(s, labelW - 12, 1), 6, y + 26 + k * 11, [170, 176, 186, 255], 1));
    r.frames.forEach((f, fi) => {
      const x = labelW + fi * (cell[0] + pad);
      const src = f.img ?? load(f.path);
      if (f.highlight) fillRect(img, x - 3, y - 3, cell[0] + 6, cell[1] + 6, f.highlightColor ?? [255, 210, 63, 255]);
      fillRect(img, x, y, cell[0], cell[1], [0, 0, 0, 255]);
      const s = Math.min(cell[0] / src.width, cell[1] / src.height);
      const dw = Math.round(src.width * s), dh = Math.round(src.height * s);
      blitScaled(img, src.data, src.width, src.height, x + ((cell[0] - dw) >> 1), y + ((cell[1] - dh) >> 1), dw, dh);
      if (f.caption) drawText(img, fit(f.caption, cell[0], 1), x + 2, y + cell[1] + 4, f.highlight ? [255, 210, 63, 255] : [200, 204, 212, 255], 1);
    });
  });
  notes.forEach((n, k) => drawText(img, fit(n, W - 16, 1), 8, H - noteH + 4 + k * 18, [190, 196, 206, 255], 1));
  writeFileSync(outPng, encodePng(img));
  return outPng;
}

const fit = (s, w, scale) => { s = String(s); while (s.length > 1 && textWidth(s, scale) > w) s = s.slice(0, -1); return s; };

/** Pick n frame indices over [0, last], denser early (impact lives in the first frames). */
export function pickFrames(count, n, { gamma = 1.6, must = [] } = {}) {
  if (count <= n) return Array.from({ length: count }, (_, i) => i);
  const set = new Set(must.filter((i) => i >= 0 && i < count));
  for (let k = 0; k < n && set.size < n; k++) set.add(Math.round(Math.pow(k / (n - 1), gamma) * (count - 1)));
  let k = 1;
  while (set.size < n && k < count) { set.add(k); k++; }
  return [...set].sort((a, b) => a - b).slice(0, n);
}
