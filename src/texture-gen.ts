import { mulberry32, tfbm2, tnoise2, clamp, smoothstep } from './noise';

/** Геометрия полотна (метры). Используется и текстурой, и мешем дороги. */
export const ROAD = {
  laneWidth: 3.5,
  lanes: 3,
  shoulder: 1.5,
  /** Полуширина асфальта: 3 полосы + обочина. */
  get half() { return (this.laneWidth * this.lanes) / 2 + this.shoulder; },
  /** Период текстуры вдоль дороги (длина цикла разметки). */
  period: 12,
};

export interface DriveTextureBuffers {
  road: {
    size: number;
    albedo: Uint8Array;
    normal: Uint8Array;
    rough: Uint8Array;
    grime: Uint8Array;
    grimeW: number;
    grimeH: number;
  };
  ground: { size: number; albedo: Uint8Array; normal: Uint8Array };
  gravel: { size: number; albedo: Uint8Array; normal: Uint8Array };
  sand: { size: number; albedo: Uint8Array; normal: Uint8Array };
  water: { size: number; normal: Uint8Array };
}

/** Нормали из карты высот (бесшовно по обеим осям, без аллокаций замыканий). */
function heightToNormal(hgt: Float32Array, w: number, h: number, strength: number, wrapX = true): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const w1 = w - 1;
  const h1 = h - 1;
  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? h1 : y - 1) * w;
    const y0 = y * w;
    const yp = (y === h1 ? 0 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? (wrapX ? w1 : 0) : x - 1;
      const xp = x === w1 ? (wrapX ? 0 : w1) : x + 1;
      const dx = (hgt[y0 + xp] - hgt[y0 + xm]) * strength;
      const dy = (hgt[yp + x] - hgt[ym + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y0 + x) * 4;
      out[i] = (-dx * invLen * 0.5 + 0.5) * 255;
      out[i + 1] = (-dy * invLen * 0.5 + 0.5) * 255;
      out[i + 2] = (invLen * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Трещины, залитые битумом: ломаные с переносом по V (бесшовно). */
function drawCracks(mask: Float32Array, w: number, h: number, rnd: () => number, count: number, xMin: number, xMax: number) {
  for (let c = 0; c < count; c++) {
    let x = xMin + rnd() * (xMax - xMin);
    let y = rnd() * h;
    let ang = rnd() * Math.PI * 2;
    const len = 80 + rnd() * 420;
    const width = 1.4 + rnd() * 2.2;
    for (let s = 0; s < len; s++) {
      ang += (rnd() - 0.5) * 0.35;
      x += Math.cos(ang);
      y += Math.sin(ang);
      if (x < xMin || x > xMax) break;
      const r = Math.ceil(width);
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          const d = Math.hypot(ox, oy);
          if (d > width) continue;
          const px = Math.round(x + ox), py = (((Math.round(y + oy)) % h) + h) % h;
          if (px < 0 || px >= w) continue;
          const k = py * w + px;
          const v = 1 - d / width;
          if (v > mask[k]) mask[k] = v;
        }
      }
    }
  }
}

/** Чистый расчёт буферов полотна (используется и в Web Worker, и на главном потоке). */
export function buildRoadBuffers(size = 1024, seed = 7) {
  const W = size, H = size;
  const half = ROAD.half;
  const widthM = half * 2;
  const mPerPxX = widthM / W;
  const mPerPxY = ROAD.period / H;
  const rnd = mulberry32(seed);

  const albedo = new Uint8Array(W * H * 4);
  const rough = new Uint8Array(W * H * 4);
  const height = new Float32Array(W * H);
  const cracks = new Float32Array(W * H);

  drawCracks(cracks, W, H, rnd, 3, 0, W);

  const lw = ROAD.laneWidth;
  const edgeL = half - ROAD.shoulder;
  const lineW = 0.15, dashW = 0.13, dashLen = 3;
  const dashCenters = [-lw / 2, lw / 2];

  // 1D-профили поперёк дороги не зависят от y — считаем один раз вместо W×H.
  const trackX = new Float32Array(W);
  const shoulderX = new Float32Array(W);
  const edgePaintX = new Float32Array(W);
  const dashPaintX = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const uM = x * mPerPxX - half;
    let track = 0;
    for (const lc of [-lw, 0, lw]) {
      for (const t of [-0.82, 0.82]) {
        const d = Math.abs(uM - (lc + t));
        const tv = 1 - smoothstep(0.18, 0.55, d);
        if (tv > track) track = tv;
      }
    }
    trackX[x] = track;
    shoulderX[x] = smoothstep(edgeL + 0.1, edgeL + 0.5, Math.abs(uM));
    let ep = 0;
    for (const s of [-edgeL, edgeL]) {
      const d = Math.abs(uM - s);
      const pv = 1 - smoothstep(lineW / 2 - mPerPxX, lineW / 2 + mPerPxX, d);
      if (pv > ep) ep = pv;
    }
    edgePaintX[x] = ep;
    let dp = 0;
    for (const s of dashCenters) {
      const d = Math.abs(uM - s);
      const pv = 1 - smoothstep(dashW / 2 - mPerPxX, dashW / 2 + mPerPxX, d);
      if (pv > dp) dp = pv;
    }
    dashPaintX[x] = dp;
  }

  const w2 = W / 2, h2 = H / 2;
  const w4 = W / 4, h4 = H / 4;
  const w8 = W / 8, h8 = H / 8;
  const w16 = W / 16, h128 = H / 128;
  const w64 = W / 64, h64 = H / 64;

  for (let y = 0; y < H; y++) {
    const vM = y * mPerPxY;
    const ends = vM < dashLen ? smoothstep(0, 0.03, vM) * (1 - smoothstep(dashLen - 0.03, dashLen, vM)) : 0;
    const y2 = y * 0.5, y4 = y * 0.25, y8 = y * 0.125, y64 = y / 64, y128 = y / 128;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const i = rowOff + x;

      const fine = tfbm2(x * 0.25, y4, w4, h4, 3, 11);
      const grain = tnoise2(x * 0.5, y2, w2, h2, 5);
      const medium = tfbm2(x / 64, y64, w64, h64, 4, 3);
      const stone = grain > 0.86 ? (grain - 0.86) / 0.14 : 0;
      const pit = grain < 0.1 ? (0.1 - grain) / 0.1 : 0;

      let base = 0.165 + (medium - 0.5) * 0.06 + (fine - 0.5) * 0.05 + stone * 0.16 - pit * 0.06;
      let r = 0.86 + (fine - 0.5) * 0.1 - stone * 0.15;
      let hgt = fine * 0.6 + stone * 0.9 - pit * 0.9;

      // колея: укатанные полосы от колёс — темнее и глаже
      let track = trackX[x];
      if (track > 0) {
        const trackN = tfbm2(x / 16, y128, w16, h128, 3, 21);
        track *= 0.6 + trackN * 0.5;
        base -= track * 0.035;
        r -= track * 0.2;
        hgt -= track * 0.25;
      }

      // обочина: пыльнее и светлее, больше крошки
      const onShoulder = shoulderX[x];
      if (onShoulder > 0) base += onShoulder * (0.03 + (medium - 0.5) * 0.04);

      // трещины (битумная заливка — чёрная и глянцевая)
      const cr = cracks[i];
      if (cr > 0) {
        base = base * (1 - cr * 0.8) + 0.06 * cr * 0.8;
        r = r * (1 - cr) + 0.7 * cr;
        hgt -= cr * 0.15;
      }

      // разметка
      let paint = edgePaintX[x];
      if (ends > 0) {
        const dp = ends * dashPaintX[x];
        if (dp > paint) paint = dp;
      }
      if (paint > 0) {
        const wear = tfbm2(x * 0.125, y8, w8, h8, 4, 41);
        const keep = smoothstep(0.28 + track * 0.25, 0.42 + track * 0.25, wear + stone * 0.1);
        const p = paint * keep;
        base = base * (1 - p) + (0.74 + (fine - 0.5) * 0.08) * p;
        r = r * (1 - p) + 0.62 * p;
        hgt += p * 0.35;
      }

      const c = clamp(base, 0, 1) * 255;
      const k = i * 4;
      albedo[k] = c;
      albedo[k + 1] = c * 0.995;
      albedo[k + 2] = c * 0.985;
      albedo[k + 3] = 255;
      const rr = clamp(r, 0.05, 1) * 255;
      rough[k] = 255; rough[k + 1] = rr; rough[k + 2] = 0; rough[k + 3] = 255;
      height[i] = hgt;
    }
  }

  const normal = heightToNormal(height, W, H, 0.45, false);

  // Крупномасштабная «грязь» на весь чанк (96 м)
  const GW = 128, GH = 1024;
  const grime = new Uint8Array(GW * GH * 4);
  const patches: { u0: number; u1: number; v0: number; v1: number; tone: number }[] = [];
  for (let p = 0; p < 5; p++) {
    const lane = Math.floor(rnd() * 3) - 1;
    const u0 = lane * lw - 1.2 - rnd() * 0.8;
    const u1 = u0 + 1.6 + rnd() * 2.2;
    const v0 = rnd() * 0.85;
    patches.push({ u0, u1, v0, v1: v0 + 0.02 + rnd() * 0.08, tone: rnd() < 0.5 ? 0.82 : 1.1 });
  }
  const uMX = new Float32Array(GW);
  const oilWeightX = new Float32Array(GW);
  const dustX = new Float32Array(GW);
  for (let x = 0; x < GW; x++) {
    const uM = (x / GW) * widthM - half;
    uMX[x] = uM;
    let ow = 0;
    for (const lc of [-lw, 0, lw]) ow += 1 - smoothstep(0.1, 0.7, Math.abs(uM - lc));
    oilWeightX[x] = ow;
    dustX[x] = smoothstep(half - 1.0, half, Math.abs(uM)) * 0.12;
  }
  const gw4 = GW / 4, gh16 = GH / 16, gw16 = GW / 16, gh64 = GH / 64;
  for (let y = 0; y < GH; y++) {
    const v = y / GH;
    const y16 = y / 16, y64 = y / 64;
    const rowOff = y * GW;
    for (let x = 0; x < GW; x++) {
      const uM = uMX[x];
      let g = 1;
      const ow = oilWeightX[x];
      if (ow > 0) g -= ow * tfbm2(x * 0.25, y16, gw4, gh16, 3, 77) * 0.18;
      g *= 0.94 + tfbm2(x / 16, y64, gw16, gh64, 4, 91) * 0.12;
      for (let pi = 0; pi < patches.length; pi++) {
        const p = patches[pi];
        if (uM > p.u0 && uM < p.u1 && v > p.v0 && v < p.v1) g *= p.tone;
      }
      g += dustX[x];
      const c = clamp(g * 200, 0, 255);
      const k = (rowOff + x) * 4;
      grime[k] = c; grime[k + 1] = c; grime[k + 2] = c * 0.98; grime[k + 3] = 255;
    }
  }

  return { size, albedo, normal, rough, grime, grimeW: GW, grimeH: GH };
}

export function buildGroundBuffers(size = 512) {
  const W = size, H = size;
  const albedo = new Uint8Array(W * H * 4);
  const height = new Float32Array(W * H);
  const w2 = W / 2, h4 = H / 4, w32 = W / 32, h32 = H / 32, w64 = W / 64, h64 = H / 64;
  for (let y = 0; y < H; y++) {
    const y4 = y * 0.25, y32 = y / 32, y64 = y / 64;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const blades = tnoise2(x * 0.5, y4, w2, h4, 2);
      const clump = tfbm2(x / 32, y32, w32, h32, 4, 5);
      const dirt = smoothstep(0.55, 0.75, tfbm2(x / 64, y64, w64, h64, 4, 9));
      const dry = tfbm2(x / 32, y32, w32, h32, 3, 13);
      let r = 0.20 + dry * 0.14, g = 0.26 + clump * 0.12, b = 0.09;
      const bl = blades * 0.35 + 0.8;
      r *= bl; g *= bl; b *= bl;
      r = r * (1 - dirt) + 0.30 * dirt;
      g = g * (1 - dirt) + 0.24 * dirt;
      b = b * (1 - dirt) + 0.16 * dirt;
      const k = (rowOff + x) * 4;
      albedo[k] = clamp(r, 0, 1) * 255;
      albedo[k + 1] = clamp(g, 0, 1) * 255;
      albedo[k + 2] = clamp(b, 0, 1) * 255;
      albedo[k + 3] = 255;
      height[rowOff + x] = blades * 0.6 + clump * 0.6 - dirt * 0.4;
    }
  }
  return { size, albedo, normal: heightToNormal(height, W, H, 2.0) };
}

export function buildGravelBuffers(size = 256, seed = 5) {
  const W = size, H = size;
  const albedo = new Uint8Array(W * H * 4);
  const height = new Float32Array(W * H);
  const w2 = W / 2, h2 = H / 2, w16 = W / 16, h16 = H / 16;
  for (let y = 0; y < H; y++) {
    const y2 = y * 0.5, y16 = y / 16;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const s = tnoise2(x * 0.5, y2, w2, h2, seed);
      const m = tfbm2(x / 16, y16, w16, h16, 3, seed + 1);
      const v = 0.28 + s * 0.22 + (m - 0.5) * 0.1;
      const k = (rowOff + x) * 4;
      albedo[k] = clamp(v * 1.02, 0, 1) * 255;
      albedo[k + 1] = clamp(v * 0.97, 0, 1) * 255;
      albedo[k + 2] = clamp(v * 0.9, 0, 1) * 255;
      albedo[k + 3] = 255;
      height[rowOff + x] = s;
    }
  }
  return { size, albedo, normal: heightToNormal(height, W, H, 3.0) };
}

export function buildSandBuffers(size = 512) {
  const W = size, H = size;
  const albedo = new Uint8Array(W * H * 4);
  const height = new Float32Array(W * H);
  const w2 = W / 2, h2 = H / 2, w32 = W / 32, h32 = H / 32, w64 = W / 64, h64 = H / 64;
  const twoPi = Math.PI * 2;
  for (let y = 0; y < H; y++) {
    const y2 = y * 0.5, y32 = y / 32, y64 = y / 64;
    const yWave = (y / H) * 24;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      const warp = tfbm2(x / 64, y64, w64, h64, 3, 71) * 6;
      const ripple = Math.sin((yWave + warp) * twoPi) * 0.5 + 0.5;
      const grain = tnoise2(x * 0.5, y2, w2, h2, 72);
      const tone = tfbm2(x / 32, y32, w32, h32, 3, 73);
      const v = 0.62 + ripple * 0.06 + (grain - 0.5) * 0.12 + (tone - 0.5) * 0.1;
      const k = (rowOff + x) * 4;
      albedo[k] = clamp(v * 1.0, 0, 1) * 255;
      albedo[k + 1] = clamp(v * 0.86, 0, 1) * 255;
      albedo[k + 2] = clamp(v * 0.66, 0, 1) * 255;
      albedo[k + 3] = 255;
      height[rowOff + x] = ripple * 0.8 + grain * 0.5;
    }
  }
  return { size, albedo, normal: heightToNormal(height, W, H, 1.2) };
}

export function buildWaterNormalBuffer(size = 512) {
  const W = size, H = size;
  const height = new Float32Array(W * H);
  const w32 = W / 32, h16 = H / 16, w8 = W / 8, h4 = H / 4;
  for (let y = 0; y < H; y++) {
    const y16 = y / 16, y4 = y * 0.25;
    const rowOff = y * W;
    for (let x = 0; x < W; x++) {
      height[rowOff + x] = tfbm2(x / 32, y16, w32, h16, 5, 81) + tnoise2(x * 0.125, y4, w8, h4, 82) * 0.25;
    }
  }
  return { size, normal: heightToNormal(height, W, H, 6) };
}

/** Сборка всех 5 наборов сырых текстурных буферов (синхронно, без THREE/DOM). */
export function buildAllDriveTextureBuffers(textureSize: number): DriveTextureBuffers {
  const terrainSize = textureSize >= 1024 ? 512 : 256;
  return {
    road: buildRoadBuffers(textureSize),
    ground: buildGroundBuffers(terrainSize),
    gravel: buildGravelBuffers(256),
    sand: buildSandBuffers(terrainSize),
    water: buildWaterNormalBuffer(512),
  };
}
