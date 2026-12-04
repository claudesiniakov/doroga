// color.mjs - sRGB <-> CIE Lab, perceptual Delta-E (CIEDE2000), k-means palette extraction,
// palette drift scoring, and automatic chroma-key color selection.

export function hexToRgb(hex) {
  const s = String(hex ?? '').trim().replace(/^#/, '');
  if (s.length === 3) {
    return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  }
  if (s.length !== 6) return null;
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  return [r, g, b].every(Number.isFinite) ? [r, g, b] : null;
}

export function rgbToHex([r, g, b]) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

export function rgbToLuma([r, g, b]) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function rgbToHsv([r, g, b]) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max > 1e-6 ? d / max : 0;
  return [h, s, max];
}

export function rgbToLab([r, g, b]) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rl = lin(r), gl = lin(g), bl = lin(b);
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116));
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE76(lab1, lab2) {
  const dL = lab1[0] - lab2[0];
  const da = lab1[1] - lab2[1];
  const db = lab1[2] - lab2[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** Perceptual CIEDE2000 color difference. */
export function deltaE00(lab1, lab2) {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h1p = (C1p === 0) ? 0 : ((Math.atan2(b1, a1p) * deg + 360) % 360);
  const h2p = (C2p === 0) ? 0 : ((Math.atan2(b2, a2p) * deg + 360) % 360);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
  }
  const T = 1
    - 0.17 * Math.cos((hbarp - 30) * rad)
    + 0.24 * Math.cos((2 * hbarp) * rad)
    + 0.32 * Math.cos((3 * hbarp + 6) * rad)
    - 0.20 * Math.cos((4 * hbarp - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Cbarp7 = Math.pow(Cbarp, 7);
  const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
  const L50 = Math.pow(Lbarp - 50, 2);
  const SL = 1 + (0.015 * L50) / Math.sqrt(20 + L50);
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt(
    Math.pow(dLp / SL, 2)
    + Math.pow(dCp / SC, 2)
    + Math.pow(dHp / SH, 2)
    + RT * (dCp / SC) * (dHp / SH),
  );
}

/** Extract dominant foreground palette swatches via deterministic seeded k-means. */
export function extractPalette(img, k = 6, { alphaThresh = 160, maxSamples = 6000 } = {}) {
  const total = img.width * img.height;
  const step = Math.max(1, Math.floor(total / maxSamples));
  const samples = [];
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    if (img.data[o + 3] >= alphaThresh) {
      samples.push([img.data[o], img.data[o + 1], img.data[o + 2]]);
    }
  }
  if (!samples.length) return [];
  const kk = Math.min(k, samples.length);

  // Deterministic farthest-point initialization
  const centers = [samples[Math.floor(samples.length / 2)].slice()];
  while (centers.length < kk) {
    let bestIdx = 0, bestDist = -1;
    for (let i = 0; i < samples.length; i++) {
      let minD = Infinity;
      const p = samples[i];
      for (const c of centers) {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < minD) minD = d;
      }
      if (minD > bestDist) { bestDist = minD; bestIdx = i; }
    }
    centers.push(samples[bestIdx].slice());
  }

  const counts = new Int32Array(kk);
  for (let iter = 0; iter < 12; iter++) {
    const sums = Array.from({ length: kk }, () => [0, 0, 0]);
    counts.fill(0);
    for (const p of samples) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < kk; j++) {
        const c = centers[j];
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bd) { bd = d; bi = j; }
      }
      sums[bi][0] += p[0]; sums[bi][1] += p[1]; sums[bi][2] += p[2];
      counts[bi]++;
    }
    for (let j = 0; j < kk; j++) {
      if (counts[j] > 0) {
        centers[j][0] = sums[j][0] / counts[j];
        centers[j][1] = sums[j][1] / counts[j];
        centers[j][2] = sums[j][2] / counts[j];
      }
    }
  }

  const swatches = [];
  for (let j = 0; j < kk; j++) {
    if (counts[j] === 0) continue;
    const rgb = centers[j].map((v) => Math.round(v));
    swatches.push({
      rgb,
      hex: rgbToHex(rgb),
      lab: rgbToLab(rgb),
      share: counts[j] / samples.length,
    });
  }
  swatches.sort((a, b) => b.share - a.share);
  return swatches;
}

/** Weighted perceptual Delta-E between an asset's extracted palette and profile anchor hexes. */
export function measurePaletteDrift(assetPalette, anchorHexes) {
  const anchors = anchorHexes.map(hexToRgb).filter(Boolean).map(rgbToLab);
  if (!anchors.length || !assetPalette.length) return { weightedDe: 0, maxDe: 0, worstHex: null };
  let sum = 0, wSum = 0, maxDe = 0, worstHex = null;
  for (const sw of assetPalette) {
    let minD = Infinity;
    for (const a of anchors) {
      const d = deltaE00(sw.lab, a);
      if (d < minD) minD = d;
    }
    sum += minD * sw.share;
    wSum += sw.share;
    if (minD > maxDe) { maxDe = minD; worstHex = sw.hex; }
  }
  return {
    weightedDe: wSum > 0 ? sum / wSum : 0,
    maxDe,
    worstHex,
  };
}

const CHROMA_CANDIDATES = [
  { name: 'magenta', hex: '#FF00FF', rgb: [255, 0, 255], avoidWords: /\b(magenta|pink|purple|violet|fuchsia|amethyst|lavender|neon|arcane|void|berry|rose|sakura|розов|фиолет|пурпур|маджент)\b/i },
  { name: 'green', hex: '#00FF00', rgb: [0, 255, 0], avoidWords: /\b(green|emerald|jade|forest|leaf|leaves|moss|grass|poison|acid|slime|teal|mint|olive|venom|herb|plant|tree|зелен|изумруд|лес|листв|мох|яд|трав)\b/i },
  { name: 'blue', hex: '#0000FF', rgb: [0, 0, 255], avoidWords: /\b(blue|cyan|azure|indigo|navy|ice|frost|water|ocean|sea|sapphire|sky|teal|cobalt|син|голуб|лед|вод|лазур|индиго)\b/i },
];

/** Pick the safest high-contrast chroma-key color furthest from the game palette and subject keywords. */
export function pickBestChromaKey(subjectText = '', paletteHexes = []) {
  const paletteLabs = paletteHexes.map(hexToRgb).filter(Boolean).map(rgbToLab);
  let best = CHROMA_CANDIDATES[0];
  let bestScore = -Infinity;
  for (const c of CHROMA_CANDIDATES) {
    const cLab = rgbToLab(c.rgb);
    const wordPenalty = c.avoidWords.test(subjectText) ? -60 : 0;
    let minLabDist = 80;
    if (paletteLabs.length) {
      minLabDist = Math.min(...paletteLabs.map((p) => deltaE00(cLab, p)));
    }
    const score = minLabDist + wordPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/**
 * Quantize an RGBA image to a strict limited palette (authentic indie low-bit pixel art)
 * with optional 4x4 ordered Bayer stipple dithering. Preserves hard 0/255 alpha.
 */
export function quantizePalette(img, maxColors = 10, { dither = 'bayer', fixedPalette = null, ditherStrength = 26 } = {}) {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data);
  let paletteRgb = [];

  if (Array.isArray(fixedPalette) && fixedPalette.length >= 2) {
    paletteRgb = fixedPalette.map(hexToRgb).filter(Boolean);
  } else {
    const k = Math.max(2, Math.min(32, Math.round(maxColors)));
    const extracted = extractPalette(img, k, { alphaThresh: 128, maxSamples: 8000 });
    paletteRgb = extracted.map((s) => s.rgb);
  }
  if (!paletteRgb.length) return { width: w, height: h, data: out };

  const useBayer = dither === 'bayer';
  for (let y = 0; y < h; y++) {
    const brow = BAYER_4X4[y & 3];
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (out[o + 3] < 128) {
        out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
        continue;
      }
      const bBias = useBayer ? ((brow[x & 3] / 16) - 0.46875) * ditherStrength : 0;
      const r = Math.max(0, Math.min(255, out[o] + bBias));
      const g = Math.max(0, Math.min(255, out[o + 1] + bBias));
      const b = Math.max(0, Math.min(255, out[o + 2] + bBias));

      let best = paletteRgb[0];
      let bestD = Infinity;
      for (let j = 0; j < paletteRgb.length; j++) {
        const c = paletteRgb[j];
        // Perceptually weighted RGB distance (faster than Lab per-pixel while faithful to luminance)
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        const d = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db;
        if (d < bestD) { bestD = d; best = c; }
      }
      out[o] = best[0];
      out[o + 1] = best[1];
      out[o + 2] = best[2];
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}
