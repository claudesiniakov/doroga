// chroma.mjs - studio-grade chroma-key & solid-backdrop removal, spill suppression (despill),
// enclosed-hole keying (for lantern handles / legs), speck cleanup, and alpha-halo measurement.
import { hexToRgb, rgbToLab, rgbToHsv, deltaE76 } from './color.mjs';
import { cloneImage } from './raster.mjs';

const NAMED_KEYS = {
  green: [0, 255, 0],
  lime: [0, 255, 0],
  magenta: [255, 0, 255],
  pink: [255, 0, 255],
  blue: [0, 0, 255],
  white: [255, 255, 255],
  black: [0, 0, 0],
};

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Detect background color from perimeter pixels + uniformity confidence. */
export function detectBackdropColor(img) {
  const { width: w, height: h, data } = img;
  const rs = [], gs = [], bs = [];
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 64));
  let transparentBorder = 0, totalBorder = 0;

  const sample = (x, y) => {
    const o = (y * w + x) * 4;
    totalBorder++;
    if (data[o + 3] < 32) { transparentBorder++; return; }
    rs.push(data[o]); gs.push(data[o + 1]); bs.push(data[o + 2]);
  };
  for (let x = 0; x < w; x += stepX) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += stepY) { sample(0, y); sample(w - 1, y); }

  if (transparentBorder / Math.max(1, totalBorder) > 0.6) {
    return { alreadyTransparent: true, rgb: [0, 0, 0], kind: 'transparent', spread: 0 };
  }

  const rgb = [median(rs), median(gs), median(bs)];
  const lab = rgbToLab(rgb);
  let nearCount = 0;
  for (let i = 0; i < rs.length; i++) {
    const d = deltaE76(rgbToLab([rs[i], gs[i], bs[i]]), lab);
    if (d < 16) nearCount++;
  }
  const uniformity = rs.length ? nearCount / rs.length : 0;
  const kind = classifyKeyKind(rgb);
  return { alreadyTransparent: false, rgb, kind, uniformity };
}

export function classifyKeyKind(rgb) {
  const [r, g, b] = rgb;
  const [h, s, v] = rgbToHsv(rgb);
  if (s > 0.45 && v > 0.45) {
    if (h >= 75 && h <= 165 && g > r + 40 && g > b + 40) return 'green';
    if ((h >= 275 && h <= 335) && r > g + 40 && b > g + 40) return 'magenta';
    if (h >= 205 && h <= 265 && b > r + 40 && b > g + 40) return 'blue';
  }
  if (v > 0.88 && s < 0.12) return 'white';
  if (v < 0.12 && s < 0.25) return 'black';
  return 'custom';
}

export function resolveKeyRgb(img, keyOpt = 'auto') {
  if (!keyOpt || keyOpt === 'auto') return detectBackdropColor(img);
  const k = String(keyOpt).trim().toLowerCase();
  if (k === 'none') return { alreadyTransparent: true, rgb: [0, 0, 0], kind: 'none', uniformity: 0 };
  const rgb = NAMED_KEYS[k] ?? hexToRgb(k);
  if (!rgb) throw new Error(`Unknown chroma key: ${keyOpt}`);
  return { alreadyTransparent: false, rgb, kind: classifyKeyKind(rgb), uniformity: 1 };
}

/**
 * Chroma distance combining Lab delta and chroma purity for green/magenta/blue keys
 * so slight AI studio vignette/shading on a "flat" chroma backdrop still keys cleanly.
 */
function bgScore(r, g, b, keyLab, kind) {
  const labDist = deltaE76(rgbToLab([r, g, b]), keyLab);
  if (kind === 'green') {
    const spill = g - Math.max(r, b);
    if (spill > 45 && g > 110) return Math.min(labDist, Math.max(0, 48 - spill * 0.45));
  } else if (kind === 'magenta') {
    const spill = Math.min(r, b) - g;
    const rbDiff = Math.abs(r - b);
    if (spill > 40 && rbDiff < 85 && r > 110 && b > 110) {
      return Math.min(labDist, Math.max(0, 48 - spill * 0.45 + rbDiff * 0.15));
    }
  } else if (kind === 'blue') {
    const spill = b - Math.max(r, g);
    if (spill > 45 && b > 110) return Math.min(labDist, Math.max(0, 48 - spill * 0.45));
  }
  return labDist;
}

/**
 * Remove solid/chroma background with border-seeded flood fill, enclosed pure-chroma hole keying,
 * soft edge alpha feathering, Hollywood-style spill suppression (despill), and tiny speck cleanup.
 */
export function removeBackground(src, opts = {}) {
  const info = resolveKeyRgb(src, opts.key ?? 'auto');
  if (info.alreadyTransparent || info.kind === 'none') {
    return { image: cloneImage(src), keyInfo: info, removedPixels: 0 };
  }

  const out = cloneImage(src);
  const { width: w, height: h, data } = out;
  const total = w * h;
  const keyRgb = info.rgb;
  const keyLab = rgbToLab(keyRgb);
  const kind = info.kind;
  const isPureChroma = (kind === 'green' || kind === 'magenta' || kind === 'blue');

  const tLow = opts.tolerance ?? (isPureChroma ? 28 : 16);
  const tHigh = opts.feather ?? (isPureChroma ? 52 : 34);
  const doDespill = opts.despill !== false;
  const doHoles = opts.removeHoles ?? isPureChroma;

  // 1. Precompute background distance per pixel
  const dist = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] < 16) { dist[i] = 0; continue; }
    dist[i] = bgScore(data[o], data[o + 1], data[o + 2], keyLab, kind);
  }

  // 2. Border-seeded flood fill for connected exterior background
  const isBg = new Uint8Array(total); // 1 = exterior bg, 2 = soft transition
  const queue = new Int32Array(total);
  let qh = 0, qt = 0;

  const trySeed = (idx) => {
    if (isBg[idx]) return;
    if (dist[idx] <= tHigh) {
      isBg[idx] = dist[idx] <= tLow ? 1 : 2;
      queue[qt++] = idx;
    }
  };

  for (let x = 0; x < w; x++) { trySeed(x); trySeed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { trySeed(y * w); trySeed(y * w + (w - 1)); }

  while (qh < qt) {
    const cur = queue[qh++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const curStrict = dist[cur] <= tLow + (tHigh - tLow) * 0.45;
    if (!curStrict) continue; // soft edge pixels don't propagate deep into subject
    if (cx > 0) trySeed(cur - 1);
    if (cx + 1 < w) trySeed(cur + 1);
    if (cy > 0) trySeed(cur - w);
    if (cy + 1 < h) trySeed(cur + w);
  }

  // 3. Enclosed pure-chroma holes (e.g. inside lantern handle, between arms/legs)
  if (doHoles) {
    const holeThresh = Math.max(14, tLow * 0.82);
    for (let i = 0; i < total; i++) {
      if (isBg[i]) continue;
      if (dist[i] <= holeThresh) {
        isBg[i] = 1;
      }
    }
    // Expand 1px soft transition around interior holes
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (isBg[i]) continue;
        if (dist[i] <= tHigh && (isBg[i - 1] === 1 || isBg[i + 1] === 1 || isBg[i - w] === 1 || isBg[i + w] === 1)) {
          isBg[i] = 2;
        }
      }
    }
  }

  // 4. Apply alpha matte
  let removedPixels = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (isBg[i] === 1) {
      data[o + 3] = 0;
      removedPixels++;
    } else if (isBg[i] === 2) {
      const t = Math.max(0, Math.min(1, (dist[i] - tLow) / Math.max(1, tHigh - tLow)));
      // Smoothstep alpha ramp
      const sm = t * t * (3 - 2 * t);
      data[o + 3] = Math.round(data[o + 3] * sm);
      if (data[o + 3] < 8) { data[o + 3] = 0; removedPixels++; }
    }
  }

  // 5. Spill suppression (despill) + color decontamination on boundary pixels (2px band)
  if (doDespill) {
    const nearEdge = new Uint8Array(total);
    for (let pass = 0; pass < 2; pass++) {
      const prev = pass === 0 ? null : new Uint8Array(nearEdge);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const a = data[i * 4 + 3];
          if (a === 0) continue;
          if (a < 250) { nearEdge[i] = 1; continue; }
          const hasBgNbr =
            (x > 0 && (data[(i - 1) * 4 + 3] < 200 || (prev && prev[i - 1])))
            || (x + 1 < w && (data[(i + 1) * 4 + 3] < 200 || (prev && prev[i + 1])))
            || (y > 0 && (data[(i - w) * 4 + 3] < 200 || (prev && prev[i - w])))
            || (y + 1 < h && (data[(i + w) * 4 + 3] < 200 || (prev && prev[i + w])));
          if (hasBgNbr) nearEdge[i] = 1;
        }
      }
    }

    for (let i = 0; i < total; i++) {
      if (!nearEdge[i]) continue;
      const o = i * 4;
      let r = data[o], g = data[o + 1], b = data[o + 2];
      const a = data[o + 3];

      if (kind === 'green') {
        const limit = Math.max(r, b);
        if (g > limit) {
          const excess = g - limit;
          g = limit;
          // Preserve perceived luminance gently
          r = Math.min(255, Math.round(r + excess * 0.15));
          b = Math.min(255, Math.round(b + excess * 0.15));
        }
      } else if (kind === 'magenta') {
        // Despill pink/magenta fringe: pull excess R and B down toward G when both exceed G
        const rbMin = Math.min(r, b);
        if (rbMin > g + 8) {
          const excess = rbMin - g;
          const pull = a < 245 ? 0.92 : 0.65;
          r = Math.max(0, Math.round(r - excess * pull));
          b = Math.max(0, Math.round(b - excess * pull));
          g = Math.min(255, Math.round(g + excess * 0.18));
        }
      } else if (kind === 'blue') {
        const limit = Math.max(r, g);
        if (b > limit) {
          const excess = b - limit;
          b = limit;
          r = Math.min(255, Math.round(r + excess * 0.12));
          g = Math.min(255, Math.round(g + excess * 0.12));
        }
      } else if (kind === 'white' && a > 0 && a < 250) {
        // Un-premultiply white halo from anti-aliased edge
        const af = Math.max(0.2, a / 255);
        r = Math.max(0, Math.min(255, Math.round((r - 255 * (1 - af)) / af)));
        g = Math.max(0, Math.min(255, Math.round((g - 255 * (1 - af)) / af)));
        b = Math.max(0, Math.min(255, Math.round((b - 255 * (1 - af)) / af)));
      }
      data[o] = r; data[o + 1] = g; data[o + 2] = b;
    }
  }

  // 6. Remove tiny isolated alpha specks (<= 10 px) left in corners
  const visited = new Uint8Array(total);
  const comp = [];
  const minIsland = Math.max(6, Math.round((w * h) / 40000));
  for (let i = 0; i < total; i++) {
    if (visited[i] || data[i * 4 + 3] < 24) continue;
    comp.length = 0;
    let ch = 0;
    comp.push(i);
    visited[i] = 1;
    while (ch < comp.length) {
      const cur = comp[ch++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const nbrs = [];
      if (cx > 0) nbrs.push(cur - 1);
      if (cx + 1 < w) nbrs.push(cur + 1);
      if (cy > 0) nbrs.push(cur - w);
      if (cy + 1 < h) nbrs.push(cur + w);
      for (const n of nbrs) {
        if (!visited[n] && data[n * 4 + 3] >= 24) {
          visited[n] = 1;
          comp.push(n);
        }
      }
    }
    if (comp.length <= minIsland) {
      for (const idx of comp) {
        data[idx * 4 + 3] = 0;
        removedPixels++;
      }
    }
  }

  // Zero RGB of fully transparent pixels for clean PNG compression & zero bilinear bleed
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (data[o + 3] === 0) { data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; }
  }

  return { image: out, keyInfo: info, removedPixels };
}

/**
 * Measure residual chroma-key halo contamination on boundary pixels of a transparent cutout.
 * Returns { boundaryPixels, greenSpillShare, magentaSpillShare, whiteHaloShare, maxSpillShare }.
 */
export function measureAlphaHalo(img) {
  const { width: w, height: h, data } = img;
  let boundary = 0;
  let greenSpill = 0, magentaSpill = 0, whiteFringe = 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const o = i * 4;
      const a = data[o + 3];
      if (a < 20) continue;
      const isEdge = a < 245
        || data[(i - 1) * 4 + 3] < 20
        || data[(i + 1) * 4 + 3] < 20
        || data[(i - w) * 4 + 3] < 20
        || data[(i + w) * 4 + 3] < 20;
      if (!isEdge) continue;
      boundary++;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      // Neon chroma spill detection
      if (g > 150 && g - Math.max(r, b) > 55) greenSpill++;
      if (r > 150 && b > 150 && Math.min(r, b) - g > 55 && Math.abs(r - b) < 70) magentaSpill++;
      if (a < 220 && r > 235 && g > 235 && b > 235) whiteFringe++;
    }
  }

  const denom = Math.max(1, boundary);
  const gShare = greenSpill / denom;
  const mShare = magentaSpill / denom;
  const wShare = whiteFringe / denom;
  return {
    boundaryPixels: boundary,
    greenSpillShare: gShare,
    magentaSpillShare: mShare,
    whiteHaloShare: wShare,
    maxSpillShare: Math.max(gShare, mShare),
  };
}
