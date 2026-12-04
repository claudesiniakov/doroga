// readability.mjs - world readability of gameplay frames (dark or busy scenes), no dependencies.
// Every measure runs on a "work image": the frame area-averaged down to WORK_W px wide (a phone at arm's length:
// 1080 px screens resolve about every second pixel), luma = Rec.601 0..255. Numbers and their sources:
// references/readability.md (LA = Last Asylum, the only dark reference; KR/KS/PoK outlines; GS the no-outline case).
export const WORK_W = 540;

/** Area-averaged copy no wider than maxW: {w, h, k (source px per work px), r, g, b, L}. */
export function workImage(img, maxW = WORK_W) {
  const k = Math.max(1, img.width / maxW);
  const w = Math.max(1, Math.round(img.width / k)), h = Math.max(1, Math.round(img.height / k));
  const out = { w, h, k, r: new Float32Array(w * h), g: new Float32Array(w * h), b: new Float32Array(w * h), L: new Float32Array(w * h) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) averageCell(img, k, x, y, out, y * w + x);
  return out;
}

function averageCell(img, k, x, y, out, o) {
  const x0 = Math.min(img.width - 1, Math.floor(x * k)), x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) * k)));
  const y0 = Math.min(img.height - 1, Math.floor(y * k)), y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) * k)));
  let r = 0, g = 0, b = 0, n = 0;
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const i = (yy * img.width + xx) * 4;
    r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
  }
  out.r[o] = r / n; out.g[o] = g / n; out.b[o] = b / n;
  out.L[o] = 0.299 * out.r[o] + 0.587 * out.g[o] + 0.114 * out.b[o];
}

/** mean, p5, black (share < 10), dark (share < 8) of the luma inside an optional row band [y0, y1). */
export function lumaStats(work, band = [0, 1]) {
  const y0 = Math.round(work.h * band[0]), y1 = Math.max(y0 + 1, Math.round(work.h * band[1]));
  const a = Float32Array.from(work.L.subarray(y0 * work.w, y1 * work.w)).sort();
  let sum = 0, black = 0, dark = 0;
  for (const v of a) { sum += v; if (v < 10) black++; if (v < 8) dark++; }
  return { mean: sum / a.length, p5: a[Math.floor((a.length - 1) * 0.05)], black: black / a.length, dark: dark / a.length };
}

/** Mean luma of the pixels whose distance to (cx, cy) is in [r0, r1). */
export function ringMean(work, cx, cy, r0, r1) {
  let s = 0, n = 0;
  const x0 = Math.max(0, Math.floor(cx - r1)), x1 = Math.min(work.w, Math.ceil(cx + r1));
  const y0 = Math.max(0, Math.floor(cy - r1)), y1 = Math.min(work.h, Math.ceil(cy + r1));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const d = Math.hypot(x - cx, y - cy);
    if (d >= r0 && d < r1) { s += work.L[y * work.w + x]; n++; }
  }
  return n ? s / n : NaN;
}

/** Light pool around the action point: disc of 23 % of the width vs the field 600-900 px away at 1080 (LA). */
export function poolRatio(work, cx, cy) {
  const pool = ringMean(work, cx, cy, 0, work.w * 0.23);
  const field = ringMean(work, cx, cy, work.w * 0.556, work.w * 0.833);
  return { pool, field, ratio: pool / Math.max(field, 1) };
}

// ---------------------------------------------------------------- colour (Oklab, Ottosson 2020)
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export function oklab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const hexRgb = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex)); if (!m) return null; const v = parseInt(m[1], 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Key-colour distance: lightness counts half (the hero's own shading and glyph gaps), hue and chroma count fully. */
const keyDist = (a, b) => Math.hypot((a[0] - b[0]) * 0.5, a[1] - b[1], a[2] - b[2]);

// ---------------------------------------------------------------- hero mask
/** Pixels of the hero's key colours inside a search box, gaps of glyph/texture size closed, largest blob kept.
 * keyRgb: one [r, g, b] or a list of them. The first key finds the hero; the others only GROW him from that blob
 * through touching pixels of their colour - a two-tone hero (KS: gold helmet over a blue cape; Wanderer: crimson hood
 * over a dark blue cloak) is ONE figure. With only the hood as the key, the cloak below it counted as "ground" and
 * failed the outline sectors facing it; as an equal key, the dark cloak colour matched the night ground and the mask
 * filled the search box. The outline (ink, rim) stops the growth. box = {x, y, w, h} in work px. Returns {mask
 * (Uint8Array w*h of the work image), area, bbox, cx, cy} or null. */
export function heroMask(work, box, keyRgb, maxDE = 0.08) {
  const [first, ...rest] = (Array.isArray(keyRgb[0]) ? keyRgb : [keyRgb]).map((k) => oklab(...k));
  const near = (keys) => (i) => keys.some((k) => keyDist(oklab(work.r[i], work.g[i], work.b[i]), k) <= maxDE);
  const raw = new Uint8Array(work.w * work.h);
  forBox(work, box, (i) => { if (near([first])(i)) raw[i] = 1; });
  const rad = Math.max(1, Math.round(work.w / 270));          // ~4 px at 1080: bridges glyph gaps, keeps the shape
  const close = (m) => morph(work, box, morph(work, box, m, rad, 1), rad, 0);
  const seed = largestBlob(work, box, close(raw));
  if (!seed || !rest.length) return seed;
  return largestBlob(work, box, close(growFrom(work, box, seed.mask, near(rest))));
}

/** The mask plus every pixel reachable from it (4-connected, inside the box) through pixels that pass fit(i). */
function growFrom(work, box, src, fit) {
  const mask = src.slice(), stack = [];
  const inBox = (x, y) => x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h;
  forBox(work, box, (i) => { if (mask[i]) stack.push(i); });
  while (stack.length) {
    const i = stack.pop(), x = i % work.w, y = (i - x) / work.w;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const j = ny * work.w + nx;
      if (inBox(nx, ny) && !mask[j] && fit(j)) { mask[j] = 1; stack.push(j); }
    }
  }
  return mask;
}

function forBox(work, box, fn) {
  const x0 = Math.max(0, Math.floor(box.x)), x1 = Math.min(work.w, Math.ceil(box.x + box.w));
  const y0 = Math.max(0, Math.floor(box.y)), y1 = Math.min(work.h, Math.ceil(box.y + box.h));
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) fn(y * work.w + x, x, y);
}

/** Square dilation (grow = 1) or erosion (grow = 0) of radius rad inside the box. */
function morph(work, box, src, rad, grow) {
  const out = new Uint8Array(src.length);
  forBox(work, box, (i, x, y) => {
    let hit = grow ? 0 : 1;
    for (let dy = -rad; dy <= rad && hit === (grow ? 0 : 1); dy++) for (let dx = -rad; dx <= rad; dx++) {
      const xx = x + dx, yy = y + dy;
      const v = xx >= 0 && yy >= 0 && xx < work.w && yy < work.h ? src[yy * work.w + xx] : 0;
      if (grow && v) { hit = 1; break; }
      if (!grow && !v) { hit = 0; break; }
    }
    out[i] = hit;
  });
  return out;
}

function largestBlob(work, box, m) {
  const seen = new Uint8Array(m.length);
  let best = null;
  forBox(work, box, (i) => {
    if (!m[i] || seen[i]) return;
    const blob = flood(work, box, m, seen, i);
    if (!best || blob.length > best.length) best = blob;
  });
  if (!best) return null;
  const mask = new Uint8Array(m.length);
  let sx = 0, sy = 0, minX = work.w, minY = work.h, maxX = 0, maxY = 0;
  for (const i of best) {
    const x = i % work.w, y = (i - x) / work.w;
    mask[i] = 1; sx += x; sy += y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { mask, area: best.length, cx: sx / best.length, cy: sy / best.length, bbox: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } };
}

function flood(work, box, m, seen, start) {
  const out = [];
  const stack = [start];
  seen[start] = 1;
  const inBox = (x, y) => x >= box.x && y >= box.y && x < box.x + box.w && y < box.y + box.h;
  while (stack.length) {
    const i = stack.pop();
    out.push(i);
    const x = i % work.w, y = (i - x) / work.w;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const j = ny * work.w + nx;
      if (inBox(nx, ny) && m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
  }
  return out;
}

// ---------------------------------------------------------------- outline band
/** Sectors around the hero for hero_outline: the edge is judged per sector and the median sector decides. */
export const OUTLINE_SECTORS = 16;

/** Is there an edge between the hero and the ground? Three rings around the hero mask (sizes at 1080 px width):
 * edge = the hero's own outer 4 px (where an ink outline or rim light sits when it shares the hero's colour),
 * near = 4 px just outside the mask (an outline drawn in another colour lands here), far = 4-24 px outside (the
 * ground). Per sector: sep = max(|edge - near|, |near - far|) in luma levels: an ink outline on lit ground gives
 * 40-70 (LA: outline vs ground 99), a blob on ground of its own brightness gives ~10.
 * 0.3.2: the key-colour mask holds only the hero's key colour, so his own gear - a lantern, a hand, a sword, a glow
 * sprite on his chest - sat in the "just outside" ring and raised its mean to the ground's (ours: ~50 next to a
 * real ink ring). Two fixes: holes inside the mask are part of the hero (filled first), and the rings are split
 * into OUTLINE_SECTORS sectors around his centre - sep is the MEDIAN sector, so the edge must hold on at least half
 * the silhouette and gear on a few sectors does not decide. held = sectors with sep >= threshold (reported); all =
 * the old whole-ring sep. hueDE = Oklab distance between the hero's mean colour and the far ring (the bright-scene
 * alternative: IC, KS). */
export function outlineContrast(work, hero, threshold = 30) {
  const s = work.w / 1080;
  const band = Math.max(1, Math.round(4 * s)), far = Math.max(band + 2, Math.round(24 * s));
  const mask = fillHoles(work, hero.mask, hero.bbox);
  const area = grow(hero.bbox, far + 2, work);
  const din = distance(work, hero.bbox, mask, 1, band + 1);
  const dout = distance(work, area, mask, 0, far + 1);
  const rings = () => ({ edge: [0, 0], near: [0, 0], far: [0, 0] });
  const acc = { ...rings(), inner: [0, 0, 0, 0], ring: [0, 0, 0, 0] };
  const sec = Array.from({ length: OUTLINE_SECTORS }, rings);
  forBox(work, area, (i, x, y) => {
    const k = Math.floor((Math.atan2(y - hero.cy, x - hero.cx) / (2 * Math.PI) + 0.5) * OUTLINE_SECTORS) % OUTLINE_SECTORS;
    const put = (key, rgbAcc) => { addPx(work, i, acc[key], rgbAcc); addPx(work, i, sec[k][key], null); };
    if (mask[i]) { if (din[i] <= band) put('edge', acc.inner); else addPx(work, i, null, acc.inner); }
    else if (dout[i] <= band) put('near', null);
    else if (dout[i] <= far) put('far', acc.ring);
  });
  const m = (a) => a[0] / Math.max(1, a[1]);
  const sepOf = (c) => Math.max(Math.abs(m(c.edge) - m(c.near)), Math.abs(m(c.near) - m(c.far)));
  const min = Math.max(2, 2 * band);   // a sector needs a few pixels in each ring (the hero at the frame edge)
  const seps = sec.filter((c) => c.edge[1] >= min && c.near[1] >= min && c.far[1] >= min).map(sepOf).sort((a, b) => a - b);
  const all = sepOf(acc);
  const rgb = (c) => [c[0], c[1], c[2]].map((v) => v / Math.max(1, c[3]));
  return {
    edge: m(acc.edge), near: m(acc.near), far: m(acc.far), sep: seps.length >= 4 ? median(seps) : all, all,
    held: seps.filter((v) => v >= threshold).length, sectors: seps.length,
    hueDE: dist3(oklab(...rgb(acc.inner)), oklab(...rgb(acc.ring))),
  };
}

const median = (a) => (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);

/** The mask with its holes filled: non-mask pixels of the bbox not reachable from outside it (a glow sprite or a dark
 * buckle inside the hero is the hero, not the ground around him). */
function fillHoles(work, src, bbox) {
  const mask = src.slice();
  const g = grow(bbox, 1, work), seen = new Uint8Array(mask.length), stack = [];
  const inG = (x, y) => x >= g.x && y >= g.y && x < g.x + g.w && y < g.y + g.h;
  const seed = (x, y) => { const i = y * work.w + x; if (inG(x, y) && !mask[i] && !seen[i]) { seen[i] = 1; stack.push(i); } };
  for (let x = g.x; x < g.x + g.w; x++) { seed(x, g.y); seed(x, g.y + g.h - 1); }
  for (let y = g.y; y < g.y + g.h; y++) { seed(g.x, y); seed(g.x + g.w - 1, y); }
  while (stack.length) {
    const i = stack.pop(), x = i % work.w, y = (i - x) / work.w;
    seed(x + 1, y); seed(x - 1, y); seed(x, y + 1); seed(x, y - 1);
  }
  forBox(work, bbox, (i) => { if (!mask[i] && !seen[i]) mask[i] = 1; });
  return mask;
}

function addPx(work, i, lumaAcc, rgbAcc) {
  if (lumaAcc) { lumaAcc[0] += work.L[i]; lumaAcc[1]++; }
  if (rgbAcc) { rgbAcc[0] += work.r[i]; rgbAcc[1] += work.g[i]; rgbAcc[2] += work.b[i]; rgbAcc[3]++; }
}

const grow = (b, d, work) => {
  const x = Math.max(0, b.x - d), y = Math.max(0, b.y - d);
  return { x, y, w: Math.min(work.w, b.x + b.w + d) - x, h: Math.min(work.h, b.y + b.h + d) - y };
};

/** City-block distance (capped) from every pixel with mask == want to the nearest pixel with mask != want. */
function distance(work, box, mask, want, cap) {
  const d = new Float32Array(mask.length).fill(cap);
  const g = grow(box, 1, work);
  const inside = (x, y) => x >= g.x && y >= g.y && x < g.x + g.w && y < g.y + g.h;
  let frontier = [];
  forBox(work, g, (i) => { if (mask[i] !== want) { d[i] = 0; frontier.push(i); } });
  for (let step = 1; step < cap && frontier.length; step++) {
    const next = [];
    for (const i of frontier) {
      const x = i % work.w, y = (i - x) / work.w;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = ny * work.w + nx;
        if (inside(nx, ny) && mask[j] === want && d[j] > step) { d[j] = step; next.push(j); }
      }
    }
    frontier = next;
  }
  return d;
}

// ---------------------------------------------------------------- dims
/** Dim between two frames of one shot: per-pixel luma ratio over pixels that were bright (> 40) before. A dim
 * scales everything by one factor, so the ratios cluster (small spread); a cut or a camera move scatters them.
 * alpha = 1 - median ratio. Returns null when too few bright pixels. */
export function dimAlpha(before, after) {
  if (before.w !== after.w || before.h !== after.h) return null;
  const ratios = [];
  for (let i = 0; i < before.L.length; i++) if (before.L[i] > 40) ratios.push(after.L[i] / before.L[i]);
  if (ratios.length < before.L.length * 0.01) return null;
  ratios.sort((a, b) => a - b);
  const q = (p) => ratios[Math.floor((ratios.length - 1) * p)];
  return { alpha: 1 - q(0.5), spread: q(0.75) - q(0.25), n: ratios.length };
}
