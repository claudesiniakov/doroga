// Minimal PNG reader for 8-bit RGB/RGBA non-interlaced images (what Godot's Movie Maker writes), no npm deps:
// enough to compare frames by a coarse luminance signature (renderer jitter changes bytes, not the picture)
// and to spot blank frames. Other PNG flavours return null and callers fall back to byte hashes.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';

function unfilter(raw, w, h, bpp) {
  const stride = w * bpp, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0, up = y ? px[dst - stride + x] : 0;
      const c = x >= bpp && y ? px[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[dst + x] = v & 255;
    }
  }
  return px;
}

export function readPng(file) {
  const b = readFileSync(file);
  if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) return null;
  let off = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off + 8 <= b.length) {
    const len = b.readUInt32BE(off), t = b.toString('ascii', off + 4, off + 8);
    if (t === 'IHDR') {
      [w, h] = [b.readUInt32BE(off + 8), b.readUInt32BE(off + 12)];
      [depth, type, interlace] = [b[off + 16], b[off + 17], b[off + 20]];
    }
    else if (t === 'IDAT') idat.push(b.subarray(off + 8, off + 8 + len));
    else if (t === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || interlace || (type !== 2 && type !== 6)) return null;
  const bpp = type === 6 ? 4 : 3;
  return { w, h, bpp, px: unfilter(inflateSync(Buffer.concat(idat)), w, h, bpp) };
}

// n x n grid of mean luminance (0..255) and the overall mean.
export function signature(img, n = 32) {
  const sum = new Float64Array(n * n), cnt = new Float64Array(n * n);
  for (let y = 0; y < img.h; y += 2) {
    const gy = Math.min(n - 1, Math.floor((y * n) / img.h));
    for (let x = 0; x < img.w; x += 2) {
      const o = (y * img.w + x) * img.bpp, k = gy * n + Math.min(n - 1, Math.floor((x * n) / img.w));
      sum[k] += 0.299 * img.px[o] + 0.587 * img.px[o + 1] + 0.114 * img.px[o + 2];
      cnt[k]++;
    }
  }
  const cells = Array.from(sum, (s, k) => s / Math.max(1, cnt[k]));
  return { cells, mean: cells.reduce((a, v) => a + v, 0) / cells.length };
}

// Largest per-cell change: renderer jitter (TAA, shadow filtering) stays ~1.5, a moving object changes a cell by tens.
export const sigDiff = (a, b) => a.cells.reduce((m, v, k) => Math.max(m, Math.abs(v - b.cells[k])), 0);

// Box downscale by an integer factor (a phone frame read by an agent: 1080x2400 -> 540x1200 keeps text legible
// at a quarter of the pixels).
export function downscale(img, k) {
  const w = Math.floor(img.w / k), h = Math.floor(img.h / k), px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = [0, 0, 0];
      for (let dy = 0; dy < k; dy++) {
        for (let dx = 0; dx < k; dx++) {
          const o = ((y * k + dy) * img.w + x * k + dx) * img.bpp;
          s[0] += img.px[o]; s[1] += img.px[o + 1]; s[2] += img.px[o + 2];
        }
      }
      const d = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) px[d + c] = Math.round(s[c] / (k * k));
    }
  }
  return { w, h, bpp: 3, px };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function chunk(type, data) {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
  let c = 0xffffffff;
  for (const b of Buffer.concat([head.subarray(4), data])) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  const tail = Buffer.alloc(4); tail.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}

// 8-bit RGB PNG, filter 0 on every row.
export function writePng(file, img) {
  const stride = img.w * img.bpp, raw = Buffer.alloc(img.h * (stride + 1));
  for (let y = 0; y < img.h; y++) img.px.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0); ihdr.writeUInt32BE(img.h, 4); ihdr[8] = 8; ihdr[9] = img.bpp === 4 ? 6 : 2;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  writeFileSync(file, png);
}
