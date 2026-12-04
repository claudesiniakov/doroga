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

const INPUTS = [
  {
    src: 'C:/Users/snigi/.gemini/antigravity/brain/ba361ba5-2178-4748-aef0-bc743acd2fd7/winter_alpine_mountains_panorama_1796326078225.jpg',
    out: 'c:/ai-projects/osago-the-game/doroga/public/env/mountains-winter.webp',
    preview: 'C:/Users/snigi/.gemini/antigravity/brain/ba361ba5-2178-4748-aef0-bc743acd2fd7/scratch/mountains_winter_cutout.png',
  },
  {
    src: 'C:/Users/snigi/.gemini/antigravity/brain/ba361ba5-2178-4748-aef0-bc743acd2fd7/mediterranean_alpine_mountains_summer_chroma_1796326092162.jpg',
    out: 'c:/ai-projects/osago-the-game/doroga/public/env/mountains-summer.webp',
    preview: 'C:/Users/snigi/.gemini/antigravity/brain/ba361ba5-2178-4748-aef0-bc743acd2fd7/scratch/mountains_summer_cutout.png',
  },
];

fs.mkdirSync('c:/ai-projects/osago-the-game/doroga/public/env', { recursive: true });

const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
try {
  const page = await browser.newPage();
  for (const item of INPUTS) {
    const b64 = fs.readFileSync(item.src).toString('base64');
    const result = await page.evaluate(async (imgB64) => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + imgB64;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });

      const W = 2048, H = 512, O = 90;
      const SW = W + O;
      // Crop vertical band starting slightly above highest peak to full bottom edge
      const tmp = document.createElement('canvas');
      tmp.width = SW; tmp.height = H;
      const g = tmp.getContext('2d', { willReadFrequently: true });
      const cropTop = Math.floor(img.height * 0.14);
      const cropH = img.height - cropTop;
      g.drawImage(img, 0, cropTop, img.width, cropH, 0, 0, SW, H);
      const id = g.getImageData(0, 0, SW, H);
      const d = id.data;

      // 1. Flood-fill from top row to identify true sky (never punches holes inside rose-gold snow!)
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
          if (n >= 0 && !isSky[n] && magScore(n * 4) > 22) {
            isSky[n] = 1;
            q[tail++] = n;
          }
        }
      }

      // 2. Smooth alpha + aggressive magenta despill along the ridge silhouette
      const alpha = new Float32Array(SW * H);
      for (let i = 0; i < SW * H; i++) {
        const k = i * 4;
        const m = magScore(k);
        if (isSky[i]) {
          // Soft anti-aliased edge right on sky boundary
          const a = m > 85 ? 0 : Math.max(0, Math.min(1, (85 - m) / 63));
          alpha[i] = a;
        } else {
          // Check if adjacent to sky for anti-aliasing + despill
          const nearSky = (i >= SW && isSky[i - SW]) || (i >= 1 && isSky[i - 1]) || (i + 1 < SW * H && isSky[i + 1]);
          alpha[i] = nearSky && m > 12 ? Math.max(0.25, 1 - (m - 12) / 50) : 1;
        }
        // Despill any magenta tint near edge by clamping R and B toward G and sampling solid rock/snow below
        if (alpha[i] > 0 && (m > 8 || (i >= SW * 2 && isSky[i - SW * 2]))) {
          const r = d[k], gr = d[k + 1], b = d[k + 2];
          if (m > 6) {
            // Pull clean uncontaminated color from 3px directly below inside the mountain!
            const x = i % SW, y = (i - x) / SW;
            let sy = Math.min(H - 1, y + 3);
            while (sy < H - 1 && (isSky[sy * SW + x] || magScore((sy * SW + x) * 4) > 10)) sy++;
            const sk = (sy * SW + x) * 4;
            const blend = Math.min(1, Math.max(0.45, m / 45));
            d[k] = Math.round(r * (1 - blend) + d[sk] * blend);
            d[k + 1] = Math.round(gr * (1 - blend) + d[sk + 1] * blend);
            d[k + 2] = Math.round(b * (1 - blend) + d[sk + 2] * blend);
          }
        }
      }

      // 3. Seamless 360-degree wrap via cosine crossfade over O pixels (zero seam, zero mirroring!)
      const outC = document.createElement('canvas');
      outC.width = W; outC.height = H;
      const og = outC.getContext('2d');
      const outId = og.createImageData(W, H);
      const od = outId.data;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const ok = (y * W + x) * 4;
          if (x < O) {
            const t = 0.5 - 0.5 * Math.cos((Math.PI * x) / O);
            const iA = y * SW + x;
            const iB = y * SW + (W + x);
            const aA = alpha[iA], aB = alpha[iB];
            const aOut = aA * t + aB * (1 - t);
            if (aOut > 0.005) {
              const wA = (aA * t) / aOut;
              const wB = (aB * (1 - t)) / aOut;
              od[ok] = Math.round(d[iA * 4] * wA + d[iB * 4] * wB);
              od[ok + 1] = Math.round(d[iA * 4 + 1] * wA + d[iB * 4 + 1] * wB);
              od[ok + 2] = Math.round(d[iA * 4 + 2] * wA + d[iB * 4 + 2] * wB);
            }
            od[ok + 3] = Math.round(aOut * 255);
          } else {
            const iA = y * SW + x;
            od[ok] = d[iA * 4];
            od[ok + 1] = d[iA * 4 + 1];
            od[ok + 2] = d[iA * 4 + 2];
            od[ok + 3] = Math.round(alpha[iA] * 255);
          }
        }
      }
      og.putImageData(outId, 0, 0);

      // Preview on sky-blue checkerboard/gradient to verify ZERO magenta halo
      const prevC = document.createElement('canvas');
      prevC.width = 1024; prevC.height = 320;
      const pg = prevC.getContext('2d');
      const grd = pg.createLinearGradient(0, 0, 0, 320);
      grd.addColorStop(0, '#6aa6dc'); grd.addColorStop(1, '#f4dcc4');
      pg.fillStyle = grd; pg.fillRect(0, 0, 1024, 320);
      pg.drawImage(outC, 0, 0, 1024, 256);

      return {
        webp: outC.toDataURL('image/webp', 0.90).split(',')[1],
        preview: prevC.toDataURL('image/png').split(',')[1],
      };
    }, b64);

    fs.writeFileSync(item.out, Buffer.from(result.webp, 'base64'));
    fs.writeFileSync(item.preview, Buffer.from(result.preview, 'base64'));
    console.log('SAVED', item.out, (fs.statSync(item.out).size / 1024).toFixed(1) + ' KB');
  }
} finally {
  await browser.close();
}
