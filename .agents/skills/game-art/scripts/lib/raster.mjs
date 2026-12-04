// raster.mjs - pure-Node RGBA canvas: premultiplied area-filter resize, nearest pixel-art resize,
// alpha compositing, checkerboards, silhouettes, bounding boxes, and 5x7 bitmap labels.

export function makeImage(width, height, rgba = [0, 0, 0, 0]) {
  const data = new Uint8Array(width * height * 4);
  if (rgba[0] || rgba[1] || rgba[2] || rgba[3]) {
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      data[o] = rgba[0]; data[o + 1] = rgba[1]; data[o + 2] = rgba[2]; data[o + 3] = rgba[3];
    }
  }
  return { width, height, data };
}

export function cloneImage(img) {
  return { width: img.width, height: img.height, data: new Uint8Array(img.data) };
}

export function fillRect(img, x0, y0, w, h, rgba) {
  const xs = Math.max(0, Math.floor(x0));
  const ys = Math.max(0, Math.floor(y0));
  const xe = Math.min(img.width, Math.floor(x0 + w));
  const ye = Math.min(img.height, Math.floor(y0 + h));
  const a = rgba[3] / 255;
  for (let y = ys; y < ye; y++) {
    for (let x = xs; x < xe; x++) {
      const o = (y * img.width + x) * 4;
      if (a >= 1) {
        img.data[o] = rgba[0]; img.data[o + 1] = rgba[1]; img.data[o + 2] = rgba[2]; img.data[o + 3] = 255;
      } else if (a > 0) {
        const da = img.data[o + 3] / 255;
        const oa = a + da * (1 - a);
        if (oa > 0) {
          img.data[o] = Math.round((rgba[0] * a + img.data[o] * da * (1 - a)) / oa);
          img.data[o + 1] = Math.round((rgba[1] * a + img.data[o + 1] * da * (1 - a)) / oa);
          img.data[o + 2] = Math.round((rgba[2] * a + img.data[o + 2] * da * (1 - a)) / oa);
          img.data[o + 3] = Math.round(oa * 255);
        }
      }
    }
  }
}

export function strokeRect(img, x0, y0, w, h, rgba, t = 1) {
  fillRect(img, x0, y0, w, t, rgba);
  fillRect(img, x0, y0 + h - t, w, t, rgba);
  fillRect(img, x0, y0, t, h, rgba);
  fillRect(img, x0 + w - t, y0, t, h, rgba);
}

export function fillCheckerboard(img, x0, y0, w, h, cell = 12, c1 = [204, 204, 204, 255], c2 = [152, 152, 152, 255]) {
  const xs = Math.max(0, Math.floor(x0));
  const ys = Math.max(0, Math.floor(y0));
  const xe = Math.min(img.width, Math.floor(x0 + w));
  const ye = Math.min(img.height, Math.floor(y0 + h));
  for (let y = ys; y < ye; y++) {
    const cy = Math.floor((y - ys) / cell);
    for (let x = xs; x < xe; x++) {
      const cx = Math.floor((x - xs) / cell);
      const col = ((cx + cy) & 1) ? c2 : c1;
      const o = (y * img.width + x) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
  }
}

export function cropImage(src, x0, y0, w, h) {
  const out = makeImage(w, h, [0, 0, 0, 0]);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= src.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= src.width) continue;
      const so = (sy * src.width + sx) * 4;
      const doff = (y * w + x) * 4;
      out.data[doff] = src.data[so];
      out.data[doff + 1] = src.data[so + 1];
      out.data[doff + 2] = src.data[so + 2];
      out.data[doff + 3] = src.data[so + 3];
    }
  }
  return out;
}

/**
 * Resize RGBA image with premultiplied alpha so transparent pixels NEVER bleed black/green edges.
 * mode: 'area' (auto area-filter downscale / bilinear upscale), 'nearest' (crisp pixel art), 'bilinear'.
 */
export function resizeImage(src, dstW, dstH, mode = 'area') {
  dstW = Math.max(1, Math.round(dstW));
  dstH = Math.max(1, Math.round(dstH));
  if (src.width === dstW && src.height === dstH) return cloneImage(src);

  const out = makeImage(dstW, dstH, [0, 0, 0, 0]);
  const sw = src.width, sh = src.height;
  const sx = sw / dstW, sy = sh / dstH;

  if (mode === 'nearest') {
    for (let y = 0; y < dstH; y++) {
      const yy = Math.min(sh - 1, Math.floor((y + 0.5) * sy));
      for (let x = 0; x < dstW; x++) {
        const xx = Math.min(sw - 1, Math.floor((x + 0.5) * sx));
        const so = (yy * sw + xx) * 4;
        const doff = (y * dstW + x) * 4;
        out.data[doff] = src.data[so];
        out.data[doff + 1] = src.data[so + 1];
        out.data[doff + 2] = src.data[so + 2];
        out.data[doff + 3] = src.data[so + 3];
      }
    }
    return out;
  }

  if (mode === 'area' && (sx > 1 || sy > 1)) {
    for (let y = 0; y < dstH; y++) {
      const fy0 = y * sy, fy1 = (y + 1) * sy;
      const iy0 = Math.floor(fy0), iy1 = Math.min(sh - 1, Math.ceil(fy1) - 1);
      for (let x = 0; x < dstW; x++) {
        const fx0 = x * sx, fx1 = (x + 1) * sx;
        const ix0 = Math.floor(fx0), ix1 = Math.min(sw - 1, Math.ceil(fx1) - 1);
        let r = 0, g = 0, b = 0, a = 0, wSum = 0;
        for (let yy = iy0; yy <= iy1; yy++) {
          const wy = Math.min(yy + 1, fy1) - Math.max(yy, fy0);
          if (wy <= 0) continue;
          for (let xx = ix0; xx <= ix1; xx++) {
            const wx = Math.min(xx + 1, fx1) - Math.max(xx, fx0);
            if (wx <= 0) continue;
            const w = wx * wy;
            const so = (yy * sw + xx) * 4;
            const al = src.data[so + 3] / 255;
            r += src.data[so] * al * w;
            g += src.data[so + 1] * al * w;
            b += src.data[so + 2] * al * w;
            a += al * w;
            wSum += w;
          }
        }
        const doff = (y * dstW + x) * 4;
        if (wSum > 0 && a > 1e-6) {
          out.data[doff] = Math.min(255, Math.round(r / a));
          out.data[doff + 1] = Math.min(255, Math.round(g / a));
          out.data[doff + 2] = Math.min(255, Math.round(b / a));
          out.data[doff + 3] = Math.min(255, Math.round((a / wSum) * 255));
        }
      }
    }
    return out;
  }

  // Bilinear with premultiplied alpha
  for (let y = 0; y < dstH; y++) {
    const gy = Math.max(0, Math.min(sh - 1, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(gy), y1 = Math.min(sh - 1, y0 + 1);
    const ty = gy - y0;
    for (let x = 0; x < dstW; x++) {
      const gx = Math.max(0, Math.min(sw - 1, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(gx), x1 = Math.min(sw - 1, x0 + 1);
      const tx = gx - x0;
      const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      const o00 = (y0 * sw + x0) * 4, o10 = (y0 * sw + x1) * 4;
      const o01 = (y1 * sw + x0) * 4, o11 = (y1 * sw + x1) * 4;
      const a00 = src.data[o00 + 3] / 255, a10 = src.data[o10 + 3] / 255;
      const a01 = src.data[o01 + 3] / 255, a11 = src.data[o11 + 3] / 255;
      const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      const doff = (y * dstW + x) * 4;
      if (a > 1e-6) {
        const r = src.data[o00] * a00 * w00 + src.data[o10] * a10 * w10 + src.data[o01] * a01 * w01 + src.data[o11] * a11 * w11;
        const g = src.data[o00 + 1] * a00 * w00 + src.data[o10 + 1] * a10 * w10 + src.data[o01 + 1] * a01 * w01 + src.data[o11 + 1] * a11 * w11;
        const b = src.data[o00 + 2] * a00 * w00 + src.data[o10 + 2] * a10 * w10 + src.data[o01 + 2] * a01 * w01 + src.data[o11 + 2] * a11 * w11;
        out.data[doff] = Math.min(255, Math.round(r / a));
        out.data[doff + 1] = Math.min(255, Math.round(g / a));
        out.data[doff + 2] = Math.min(255, Math.round(b / a));
        out.data[doff + 3] = Math.min(255, Math.round(a * 255));
      }
    }
  }
  return out;
}

export function blit(dst, src, dx, dy) {
  dx = Math.round(dx);
  dy = Math.round(dy);
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const so = (y * src.width + x) * 4;
      const sa = src.data[so + 3] / 255;
      if (sa <= 0) continue;
      const doff = (ty * dst.width + tx) * 4;
      if (sa >= 1) {
        dst.data[doff] = src.data[so];
        dst.data[doff + 1] = src.data[so + 1];
        dst.data[doff + 2] = src.data[so + 2];
        dst.data[doff + 3] = 255;
      } else {
        const da = dst.data[doff + 3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa > 0) {
          dst.data[doff] = Math.round((src.data[so] * sa + dst.data[doff] * da * (1 - sa)) / oa);
          dst.data[doff + 1] = Math.round((src.data[so + 1] * sa + dst.data[doff + 1] * da * (1 - sa)) / oa);
          dst.data[doff + 2] = Math.round((src.data[so + 2] * sa + dst.data[doff + 2] * da * (1 - sa)) / oa);
          dst.data[doff + 3] = Math.round(oa * 255);
        }
      }
    }
  }
}

export function blitContain(dst, src, x, y, w, h, { mode = 'area', pad = 0, align = 'center' } = {}) {
  const bw = Math.max(1, w - pad * 2);
  const bh = Math.max(1, h - pad * 2);
  const scale = Math.min(bw / src.width, bh / src.height);
  const tw = Math.max(1, Math.round(src.width * scale));
  const th = Math.max(1, Math.round(src.height * scale));
  const scaled = resizeImage(src, tw, th, mode);
  const ox = x + Math.round((w - tw) / 2);
  const oy = align === 'bottom' ? (y + h - pad - th) : (y + Math.round((h - th) / 2));
  blit(dst, scaled, ox, oy);
  return { x: ox, y: oy, w: tw, h: th };
}

export function makeSilhouette(src, rgba = [235, 240, 248, 255]) {
  const out = makeImage(src.width, src.height, [0, 0, 0, 0]);
  for (let i = 0; i < src.width * src.height; i++) {
    const o = i * 4;
    const a = src.data[o + 3];
    if (a > 0) {
      out.data[o] = rgba[0];
      out.data[o + 1] = rgba[1];
      out.data[o + 2] = rgba[2];
      out.data[o + 3] = a;
    }
  }
  return out;
}

export function getAlphaBBox(img, alphaThresh = 16) {
  let minX = img.width, minY = img.height, maxX = -1, maxY = -1;
  let opaqueCount = 0;
  let sumX = 0, sumY = 0, weightSum = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const a = img.data[(y * img.width + x) * 4 + 3];
      if (a >= alphaThresh) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        opaqueCount++;
        const w = a / 255;
        sumX += x * w;
        sumY += y * w;
        weightSum += w;
      }
    }
  }
  if (maxX < minX) {
    return { empty: true, minX: 0, minY: 0, maxX: 0, maxY: 0, w: 0, h: 0, opaqueCount: 0, cx: img.width / 2, cy: img.height / 2 };
  }
  return {
    empty: false,
    minX, minY, maxX, maxY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    opaqueCount,
    cx: weightSum > 0 ? sumX / weightSum : (minX + maxX) / 2,
    cy: weightSum > 0 ? sumY / weightSum : (minY + maxY) / 2,
  };
}

const FONT = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12],
  '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8], ':': [0, 12, 12, 0, 12, 12, 0],
  '-': [0, 0, 0, 31, 0, 0, 0], '_': [0, 0, 0, 0, 0, 0, 31], '/': [1, 1, 2, 4, 8, 16, 16],
  '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], '#': [10, 10, 31, 10, 31, 10, 10],
  '%': [24, 25, 2, 4, 8, 19, 3], '+': [0, 4, 4, 31, 4, 4, 0], '=': [0, 0, 31, 0, 31, 0, 0],
  "'": [4, 4, 8, 0, 0, 0, 0], '?': [14, 17, 1, 2, 4, 0, 4], '!': [4, 4, 4, 4, 4, 0, 4],
  '|': [4, 4, 4, 4, 4, 4, 4], '[': [14, 8, 8, 8, 8, 8, 14], ']': [14, 2, 2, 2, 2, 2, 14],
};

export function drawText(img, text, x, y, rgba = [255, 255, 255, 255], scale = 2) {
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (const ch of String(text)) {
    const g = FONT[ch.toUpperCase()] ?? FONT[' '];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        if (g[r] & (16 >> c)) fillRect(img, cx + c * scale, cy + r * scale, scale, scale, rgba);
      }
    }
    cx += 6 * scale;
  }
  return cx;
}

export const textWidth = (text, scale = 2) => String(text).length * 6 * scale;
