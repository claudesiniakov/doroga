// Waveform + spectrogram "cards" as PNG, pure Node (png.mjs / raster.mjs copied from
// godot-character-animation). One card per sound: what the agent inspects via read_file instead of listening.
//   top:    waveform (min/max per column; L teal, R orange), -6 dBFS guides, red where samples clip,
//           grey where the signal is below -60 dBFS (head/tail silence)
//   bottom: spectrogram, log frequency 30 Hz .. Nyquist, 90 dB range (inferno), dashed line at the
//           phone high-pass (300 Hz), labels 100 / 1K / 10K
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { encodePng } from './png.mjs';
import { makeImage, fillRect, drawText, blitScaled, textWidth } from './raster.mjs';
import { monoMix } from './wav.mjs';
import { fft, hann } from './dsp.mjs';

const INFERNO = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
function cmap(t) {
  t = Math.max(0, Math.min(1, t)) * (INFERNO.length - 1);
  const i = Math.min(INFERNO.length - 2, Math.floor(t)), f = t - i;
  const a = INFERNO[i], b = INFERNO[i + 1];
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f), 255];
}
const blend = (img, x, y, rgba, alpha) => {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const o = (y * img.width + x) * 4;
  for (let k = 0; k < 3; k++) img.data[o + k] = Math.round(img.data[o + k] * (1 - alpha) + rgba[k] * alpha);
};

export function drawWave(img, audio, x0, y0, w, h, { markers = [] } = {}) {
  fillRect(img, x0, y0, w, h, [21, 22, 27, 255]);
  const n = audio.channels[0].length;
  const mid = y0 + h / 2;
  // guides at 0 and -6 dBFS
  for (const v of [1, 0.5012]) for (const s of [-1, 1]) { const y = Math.round(mid - s * v * (h / 2 - 1)); for (let x = x0; x < x0 + w; x += 3) blend(img, x, y, [90, 95, 110], 0.6); }
  for (let x = x0; x < x0 + w; x++) blend(img, x, Math.round(mid), [70, 72, 80], 0.8);
  const colors = [[64, 200, 190], [245, 150, 60]];
  audio.channels.slice(0, 2).forEach((ch, c) => {
    for (let px = 0; px < w; px++) {
      const a = Math.floor(px * n / w), b = Math.max(a + 1, Math.floor((px + 1) * n / w));
      let mn = 1, mx = -1, clip = false, quiet = true;
      for (let i = a; i < Math.min(n, b); i++) { const v = ch[i]; if (v < mn) mn = v; if (v > mx) mx = v; if (Math.abs(v) >= 0.9999) clip = true; if (Math.abs(v) > 0.001) quiet = false; }
      if (quiet && c === 0) for (let y = y0; y < y0 + h; y++) blend(img, x0 + px, y, [40, 40, 46], 0.5);
      const ya = Math.round(mid - Math.min(1, mx) * (h / 2 - 1)), yb = Math.round(mid - Math.max(-1, mn) * (h / 2 - 1));
      for (let y = ya; y <= yb; y++) blend(img, x0 + px, y, clip ? [235, 60, 60] : colors[c], c === 0 ? 0.9 : 0.55);
    }
  });
  for (const m of markers) { const x = x0 + Math.round(m.t * audio.sampleRate / n * w); for (let y = y0; y < y0 + h; y += 2) blend(img, x, y, m.color ?? [255, 255, 255], 0.9); }
}

export function drawSpectrogram(img, audio, x0, y0, w, h, { fmin = 30, phoneHz = 300 } = {}) {
  const fs = audio.sampleRate;
  const fmax = fs / 2;
  const x = monoMix(audio);
  const n = x.length;
  const size = 1024;
  const win = hann(size);
  const re = new Float64Array(size), im = new Float64Array(size);
  const binHz = fs / size;
  const cols = [];
  let top = -Infinity;
  for (let px = 0; px < w; px++) {
    const start = n <= size ? 0 : Math.round(px * (n - size) / Math.max(1, w - 1));
    re.fill(0); im.fill(0);
    for (let i = 0; i < size && start + i < n; i++) re[i] = x[start + i] * win[i];
    fft(re, im);
    const col = new Float64Array(h);
    for (let py = 0; py < h; py++) {
      const f1 = fmin * Math.pow(fmax / fmin, (h - 1 - py) / h), f2 = fmin * Math.pow(fmax / fmin, (h - py) / h);
      const k1 = Math.max(1, Math.floor(f1 / binHz)), k2 = Math.max(k1, Math.min(size / 2, Math.ceil(f2 / binHz)));
      let p = 0;
      for (let k = k1; k <= k2; k++) p = Math.max(p, re[k] * re[k] + im[k] * im[k]);
      col[py] = 10 * Math.log10(p + 1e-20);
      if (col[py] > top) top = col[py];
    }
    cols.push(col);
  }
  for (let px = 0; px < w; px++) for (let py = 0; py < h; py++) {
    const c = cmap((cols[px][py] - (top - 90)) / 90);
    const o = ((y0 + py) * img.width + x0 + px) * 4;
    img.data.set(c, o);
  }
  const yOf = (f) => y0 + Math.round((h - 1) - Math.log(f / fmin) / Math.log(fmax / fmin) * h);
  for (const [f, lab] of [[100, '100'], [1000, '1K'], [10000, '10K']]) {
    if (f >= fmax) continue;
    const y = yOf(f);
    for (let xx = x0; xx < x0 + 6; xx++) blend(img, xx, y, [255, 255, 255], 0.8);
    drawText(img, lab, x0 + 8, y - 3, [230, 230, 235, 255], 1);
  }
  const yp = yOf(phoneHz);
  for (let xx = x0; xx < x0 + w; xx += 4) { blend(img, xx, yp, [255, 255, 255], 0.75); blend(img, xx + 1, yp, [255, 255, 255], 0.75); }
  drawText(img, 'PHONE HPF', x0 + w - textWidth('PHONE HPF', 1) - 4, yp - 9, [255, 255, 255, 255], 1);
}

// A card: waveform over spectrogram, time ticks, optional title (5x7 font, uppercase).
export function cardImage(audio, { w = 480, waveH = 96, specH = 136, title = '', markers = [] } = {}) {
  const pad = 4, head = title ? 14 : 0, axis = 12;
  const img = makeImage(w, head + waveH + specH + axis + pad * 2, [14, 15, 18, 255]);
  if (title) drawText(img, title.slice(0, Math.floor((w - 48) / 6)), 40, 3, [220, 222, 228, 255], 1);
  drawWave(img, audio, 0, head + pad, w, waveH, { markers });
  drawSpectrogram(img, audio, 0, head + pad + waveH + 2, w, specH);
  const dur = audio.channels[0].length / audio.sampleRate;
  const step = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => dur / s <= 6) ?? 300;
  const yAxis = head + pad + waveH + 2 + specH + 2;
  for (let t = 0; t <= dur + 1e-9; t += step) {
    const x = Math.min(w - 1, Math.round(t / dur * (w - 1)));
    fillRect(img, x, yAxis, 1, 3, [180, 180, 190, 255]);
    const lab = step < 1 ? `${Math.round(t * 1000)}MS` : `${Number(t.toFixed(1))}S`;
    if (x + textWidth(lab, 1) < w) drawText(img, lab, x + 2, yAxis + 2, [160, 162, 170, 255], 1);
  }
  return img;
}

export function writePng(file, img) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, encodePng(img));
  return file;
}

// Raster-only contact sheet (fallback when no Edge/Chrome): cards in a grid with a number and a few
// caption lines in the 5x7 font.
export function rasterSheet(cards, { cols = 3, title = '' } = {}) {
  const cw = cards[0]?.img.width ?? 480, ch = cards[0]?.img.height ?? 260;
  const capLines = Math.max(1, ...cards.map((c) => (c.lines ?? []).length));
  const cellH = ch + 12 + capLines * 10, gap = 8, head = title ? 18 : 0;
  const rows = Math.ceil(cards.length / cols);
  const img = makeImage(cols * (cw + gap) + gap, head + rows * (cellH + gap) + gap, [27, 28, 31, 255]);
  if (title) drawText(img, title.slice(0, Math.floor(img.width / 6) - 2), gap, 5, [210, 212, 220, 255], 1);
  cards.forEach((c, i) => {
    const x = gap + (i % cols) * (cw + gap), y = head + gap + Math.floor(i / cols) * (cellH + gap);
    blitScaled(img, c.img.data, c.img.width, c.img.height, x, y, cw, ch);
    fillRect(img, x, y, 26, 18, [255, 210, 63, 255]);
    drawText(img, String(c.n), x + 3, y + 2, [17, 17, 17, 255], 2);
    (c.lines ?? []).forEach((l, k) => drawText(img, l, x, y + ch + 4 + k * 10, c.warn && k === 0 ? [255, 138, 122, 255] : [200, 202, 210, 255], 1));
  });
  return img;
}
