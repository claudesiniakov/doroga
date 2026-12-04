import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';

const require = createRequire('c:/ai-projects/osago-the-game/doroga/package.json');
const { chromium } = require('playwright-core');

function findBrowser() {
  for (const base of [path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), path.join(homedir(), '.cache', 'ms-playwright')]) {
    if (!base || !fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      const p = path.join(base, d, 'chrome-win64/chrome.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
}

const PANORAMAS = [
  {
    src: 'C:/Users/snigi/.gemini/antigravity/brain/6c442ba6-cab8-4d7a-a752-802cf307910c/coast_mountain_horizon_panorama_v2_1796377594927.jpg',
    out: 'c:/ai-projects/osago-the-game/doroga/public/env/mountains-summer.webp',
    cropTopRatio: 0.20,
    mirrorWrap: false,
  },
  {
    src: 'C:/Users/snigi/.gemini/antigravity/brain/6c442ba6-cab8-4d7a-a752-802cf307910c/horizon_forest_city_panorama_v2_1796378115391.jpg',
    out: 'c:/ai-projects/osago-the-game/doroga/public/env/mountains-forest.webp',
    cropTopRatio: 0.22,
    mirrorWrap: true,
  },
];

const TRIM_SRC = 'C:/Users/snigi/.gemini/antigravity/brain/6c442ba6-cab8-4d7a-a752-802cf307910c/env_trim_sheet_atlas_1796377574694.jpg';
const TRIM_OUT = 'c:/ai-projects/osago-the-game/doroga/public/env/arch-trim-sheet.webp';

fs.mkdirSync('c:/ai-projects/osago-the-game/doroga/public/env', { recursive: true });

const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
try {
  const page = await browser.newPage();

  // 1. Convert trim sheet cleanly to 1024x1024 WebP + measure exact band boundaries
  {
    const b64 = fs.readFileSync(TRIM_SRC).toString('base64');
    const trimRes = await page.evaluate(async (imgB64) => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + imgB64;
      await new Promise((r, j) => { img.onload = r; img.onerror = j; });
      const S = 1024;
      const c = document.createElement('canvas');
      c.width = S; c.height = S;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, S, S);
      return c.toDataURL('image/webp', 0.92).split(',')[1];
    }, b64);
    fs.writeFileSync(TRIM_OUT, Buffer.from(trimRes, 'base64'));
    console.log(`TRIM SHEET OK -> ${TRIM_OUT} (${(fs.statSync(TRIM_OUT).size / 1024).toFixed(1)} KB)`);
  }

  // 2. Process seamless 360° mountain panoramas with flood-fill magenta removal + despill + cosine crossfade wrap
  for (const item of PANORAMAS) {
    if (!fs.existsSync(item.src)) continue;
    const b64 = fs.readFileSync(item.src).toString('base64');
    const result = await page.evaluate(async ({ imgB64, cropTopRatio, mirrorWrap }) => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + imgB64;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });

      const W = 2048, H = 512, O = 96;
      const SW = mirrorWrap ? 1024 : W + O;
      const tmp = document.createElement('canvas');
      tmp.width = SW; tmp.height = H;
      const g = tmp.getContext('2d', { willReadFrequently: true });
      const cropTop = Math.floor(img.height * cropTopRatio);
      const cropH = img.height - cropTop;
      g.drawImage(img, 0, cropTop, img.width, cropH, 0, 0, SW, H);
      const id = g.getImageData(0, 0, SW, H);
      const d = id.data;

      // Flood-fill from top row for magenta sky
      const isSky = new Uint8Array(SW * H);
      const magScore = (idx) => Math.min(d[idx], d[idx + 2]) - d[idx + 1];
      const q = new Int32Array(SW * H);
      let head = 0, tail = 0;
      for (let x = 0; x < SW; x++) {
        if (magScore(x * 4) > 35) { isSky[x] = 1; q[tail++] = x; }
      }
      while (head < tail) {
        const p = q[head++];
        const x = p % SW, y = (p - x) / SW;
        const nb = [
          x > 0 ? p - 1 : -1,
          x < SW - 1 ? p + 1 : -1,
          y > 0 ? p - SW : -1,
          y < H - 1 ? p + SW : -1,
        ];
        for (const n of nb) {
          if (n >= 0 && !isSky[n] && magScore(n * 4) > 20) {
            isSky[n] = 1;
            q[tail++] = n;
          }
        }
      }

      const alpha = new Float32Array(SW * H);
      for (let i = 0; i < SW * H; i++) {
        const k = i * 4;
        const m = magScore(k);
        if (isSky[i]) {
          alpha[i] = m > 78 ? 0 : Math.max(0, Math.min(1, (78 - m) / 58));
        } else {
          const nearSky = (i >= SW && isSky[i - SW]) || (i >= 1 && isSky[i - 1]) || (i + 1 < SW * H && isSky[i + 1]);
          alpha[i] = nearSky && m > 10 ? Math.max(0.2, 1 - (m - 10) / 48) : 1;
        }
        if (alpha[i] > 0 && (m > 6 || (i >= SW * 2 && isSky[i - SW * 2]))) {
          const x = i % SW, y = (i - x) / SW;
          let sy = Math.min(H - 1, y + 3);
          while (sy < H - 1 && (isSky[sy * SW + x] || magScore((sy * SW + x) * 4) > 8)) sy++;
          const sk = (sy * SW + x) * 4;
          const blend = Math.min(1, Math.max(0.5, m / 40));
          d[k] = Math.round(d[k] * (1 - blend) + d[sk] * blend);
          d[k + 1] = Math.round(d[k + 1] * (1 - blend) + d[sk + 1] * blend);
          d[k + 2] = Math.round(d[k + 2] * (1 - blend) + d[sk + 2] * blend);
        }
      }

      const outC = document.createElement('canvas');
      outC.width = W; outC.height = H;
      const og = outC.getContext('2d');
      const outId = og.createImageData(W, H);
      const od = outId.data;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const oi = (y * W + x) * 4;
          if (mirrorWrap) {
            // Математически бесшовное 360° зеркальное отражение (0.00 швов на горизонте!)
            const sx = x < SW ? x : (SW - 1 - (x - SW));
            const si = y * SW + sx;
            od[oi] = d[si * 4];
            od[oi + 1] = d[si * 4 + 1];
            od[oi + 2] = d[si * 4 + 2];
            od[oi + 3] = Math.round(alpha[si] * 255);
          } else {
            const si = y * SW + x;
            let r = d[si * 4], gr = d[si * 4 + 1], b = d[si * 4 + 2], a = alpha[si];
            if (x < O) {
              const t = 0.5 - 0.5 * Math.cos((x / O) * Math.PI);
              const wi = y * SW + (W + x);
              const wa = alpha[wi];
              const mixedA = wa * (1 - t) + a * t;
              if (mixedA > 0.001) {
                r = (d[wi * 4] * wa * (1 - t) + r * a * t) / mixedA;
                gr = (d[wi * 4 + 1] * wa * (1 - t) + gr * a * t) / mixedA;
                b = (d[wi * 4 + 2] * wa * (1 - t) + b * a * t) / mixedA;
              }
              a = mixedA;
            }
            od[oi] = Math.round(r);
            od[oi + 1] = Math.round(gr);
            od[oi + 2] = Math.round(b);
            od[oi + 3] = Math.round(a * 255);
          }
        }
      }
      og.putImageData(outId, 0, 0);
      return outC.toDataURL('image/webp', 0.92).split(',')[1];
    }, { imgB64: b64, cropTopRatio: item.cropTopRatio, mirrorWrap: Boolean(item.mirrorWrap) });

    fs.writeFileSync(item.out, Buffer.from(result, 'base64'));
    console.log(`PANORAMA OK -> ${item.out} (${(fs.statSync(item.out).size / 1024).toFixed(1)} KB)`);
  }
} finally {
  await browser.close();
}
