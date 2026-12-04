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

const SRC = 'C:/Users/snigi/.gemini/antigravity/brain/6c442ba6-cab8-4d7a-a752-802cf307910c/foliage_atlas_2x2_1796377417105.jpg';
const OUT = 'c:/ai-projects/osago-the-game/doroga/public/env/foliage-atlas.webp';
const PROOF = 'C:/Users/snigi/.gemini/antigravity/brain/6c442ba6-cab8-4d7a-a752-802cf307910c/scratch/foliage_atlas_proof.png';

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.mkdirSync(path.dirname(PROOF), { recursive: true });

const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
try {
  const page = await browser.newPage();
  const b64 = fs.readFileSync(SRC).toString('base64');
  const res = await page.evaluate(async (imgB64) => {
    const img = new Image();
    img.src = 'data:image/jpeg;base64,' + imgB64;
    await new Promise((r, j) => { img.onload = r; img.onerror = j; });

    const S = 1024;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, S, S);
    const id = g.getImageData(0, 0, S, S);
    const d = id.data;

    // 1. Chroma-key magenta (#FF00FF) with crisp anti-aliased edge + full despill
    // Magenta score: min(R, B) - G. Note pink coral blossoms have R > G > B or R >> B, whereas #FF00FF has BOTH high R and high B with low G!
    const alpha = new Uint8Array(S * S);
    const isBg = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const k = i * 4;
      const r = d[k], gr = d[k + 1], b = d[k + 2];
      // Strong magenta key: both R and B significantly exceed G, and B is high
      const mag = Math.min(r, b) - gr;
      if (mag > 55 && b > 120 && r > 120) {
        isBg[i] = 1;
        alpha[i] = 0;
      } else if (mag > 14 && b > 85) {
        // Soft transition / fringe pixel
        const a = Math.max(0, Math.min(255, Math.round((1 - (mag - 14) / 41) * 255)));
        alpha[i] = a;
        if (a < 28) isBg[i] = 1;
      } else {
        alpha[i] = 255;
      }
      // Despill magenta fringe on partially transparent or edge pixels
      if (alpha[i] > 0 && mag > 4 && b > gr + 12) {
        // Clamp B and excess R toward neutral green/foliage luminance
        const newB = Math.min(b, Math.round(gr * 0.82 + 12));
        const spill = Math.max(0, b - newB);
        d[k] = Math.max(0, Math.round(r - spill * 0.45));
        d[k + 2] = newB;
      }
    }

    // 2. Also remove any isolated 1px fringe speckles & perform 14-pass RGB color bleeding into alpha=0 pixels
    //    so bilinear filtering and mipmaps NEVER bleed magenta or black into foliage edges!
    const rgb = new Uint8Array(S * S * 3);
    const valid = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) {
      rgb[i * 3] = d[i * 4];
      rgb[i * 3 + 1] = d[i * 4 + 1];
      rgb[i * 3 + 2] = d[i * 4 + 2];
      valid[i] = alpha[i] >= 180 ? 1 : 0;
    }
    const nextRgb = new Uint8Array(rgb);
    const nextValid = new Uint8Array(valid);
    for (let pass = 0; pass < 14; pass++) {
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const i = y * S + x;
          if (valid[i]) continue;
          let sr = 0, sg = 0, sb = 0, cnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= S) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= S) continue;
              const ni = ny * S + nx;
              if (valid[ni]) {
                sr += rgb[ni * 3];
                sg += rgb[ni * 3 + 1];
                sb += rgb[ni * 3 + 2];
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            nextRgb[i * 3] = Math.round(sr / cnt);
            nextRgb[i * 3 + 1] = Math.round(sg / cnt);
            nextRgb[i * 3 + 2] = Math.round(sb / cnt);
            nextValid[i] = 1;
          }
        }
      }
      rgb.set(nextRgb);
      valid.set(nextValid);
    }

    for (let i = 0; i < S * S; i++) {
      if (alpha[i] < 180 && valid[i]) {
        d[i * 4] = rgb[i * 3];
        d[i * 4 + 1] = rgb[i * 3 + 1];
        d[i * 4 + 2] = rgb[i * 3 + 2];
      }
      d[i * 4 + 3] = alpha[i];
    }
    // 16×16 чистая белая непрозрачная площадка в верхнем левом углу (0..16, 0..16):
    // позволяет рендерить ствол + крону в ОДИН общий материал и 1 draw call через vertexColors!
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const k = (y * S + x) * 4;
        d[k] = 255; d[k + 1] = 255; d[k + 2] = 255; d[k + 3] = 255;
      }
    }
    g.putImageData(id, 0, 0);

    // Proof sheet: left half dark sky, right half sunlit cream sky
    const pc = document.createElement('canvas');
    pc.width = S; pc.height = S;
    const pg = pc.getContext('2d');
    pg.fillStyle = '#182436';
    pg.fillRect(0, 0, S / 2, S);
    pg.fillStyle = '#f2e0c4';
    pg.fillRect(S / 2, 0, S / 2, S);
    pg.drawImage(c, 0, 0);

    // Compute simple quadrant fill metrics
    let opaque = 0;
    for (let i = 0; i < S * S; i++) if (alpha[i] > 128) opaque++;
    return {
      webp: c.toDataURL('image/webp', 0.94).split(',')[1],
      proof: pc.toDataURL('image/png').split(',')[1],
      fillPct: Math.round((opaque / (S * S)) * 100),
    };
  }, b64);

  fs.writeFileSync(OUT, Buffer.from(res.webp, 'base64'));
  fs.writeFileSync(PROOF, Buffer.from(res.proof, 'base64'));
  console.log(`FOLIAGE ATLAS OK -> ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB, fill=${res.fillPct}%)`);
  console.log(`PROOF -> ${PROOF}`);
} finally {
  await browser.close();
}
