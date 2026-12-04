// readability-sheet.mjs - contact sheet of judged frames for `fx readability --sheet`: up to 12 frames, each
// labelled with its name and the checks it failed, the hero box drawn when a hero blob was found.
import { writeFileSync } from 'node:fs';
import { makeImage, blitScaled, drawText, fillRect } from './raster.mjs';
import { encodePng } from './png.mjs';
import { decodePng } from './pngdec.mjs';
import { workImage } from './readability.mjs';

const CELL_W = 240;

function workRgba(work) {
  const d = new Uint8Array(work.w * work.h * 4);
  for (let i = 0; i < work.w * work.h; i++) {
    d[i * 4] = work.r[i]; d[i * 4 + 1] = work.g[i]; d[i * 4 + 2] = work.b[i]; d[i * 4 + 3] = 255;
  }
  return d;
}

function heroFrame(img, f, x, y, s) {
  const b = f.hero?.bbox;
  if (!b) return;
  const c = [255, 220, 0, 255];
  const bx = x + Math.round(b.x * s), by = y + Math.round(b.y * s), bw = Math.round(b.w * s), bh = Math.round(b.h * s);
  fillRect(img, bx, by, bw, 1, c); fillRect(img, bx, by + bh, bw, 1, c);
  fillRect(img, bx, by, 1, bh, c); fillRect(img, bx + bw, by, 1, bh, c);
}

/** Writes the sheet and returns its path (null when there is nothing to draw). */
export function writeSheet(frames, out) {
  const pick = frames.slice(0, 12).map((f) => ({ ...f, work: f.work ?? workImage(decodePng(f.file)) }));
  if (!pick.length) return null;
  const cellH = Math.max(...pick.map((f) => Math.round(f.work.h * CELL_W / f.work.w))) + 30;
  const cols = Math.min(4, pick.length), rows = Math.ceil(pick.length / cols);
  const img = makeImage(cols * CELL_W, rows * cellH, [24, 24, 32, 255]);
  pick.forEach((f, k) => {
    const x = (k % cols) * CELL_W, y = Math.floor(k / cols) * cellH, s = CELL_W / f.work.w;
    blitScaled(img, workRgba(f.work), f.work.w, f.work.h, x, y + 30, CELL_W - 4, Math.round(f.work.h * s));
    heroFrame(img, f, x, y + 30, s);
    const bad = Object.entries(f.verdict).filter(([, v]) => v[0] === 'FAIL').map(([id]) => id);
    drawText(img, f.name.slice(-22), x + 3, y + 3, [255, 255, 255, 255], 1);
    drawText(img, bad.join(' ').slice(0, 38) || 'ok', x + 3, y + 15, bad.length ? [255, 90, 80, 255] : [120, 230, 120, 255], 1);
  });
  writeFileSync(out, encodePng(img));
  return out;
}
