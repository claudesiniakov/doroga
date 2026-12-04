// sheet.mjs - generate visual inspection PNG contact sheets for mandatory read_file verification:
//   art sheet cutout <file> --out <png>                  (4 backgrounds + 128/64/48px scale strip + palette)
//   art sheet lineup <file1> <file2>... --out <png>      (unified scale lineup + dominant palette swatches)
//   art sheet tile <file> --out <png>                    (2x2 tiled wrap + center seam guides)
//   art sheet context --bg <bg> <cutout1>... --out <png> (in-game figure-ground mockup composite)
//   art sheet ab --before <a.png> --after <b.png> --out <png> [--label-a BEFORE] [--label-b AFTER]
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { EXIT, die, say, posix } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { writePng } from '../lib/png.mjs';
import {
  makeImage, fillRect, strokeRect, fillCheckerboard, blitContain, makeSilhouette, drawText, resizeImage, blit,
} from '../lib/raster.mjs';
import { extractPalette } from '../lib/color.mjs';

const BG_CANVAS = [14, 18, 26, 255];
const BG_PANEL = [24, 30, 42, 255];
const BORDER = [55, 68, 92, 255];
const TXT = [232, 238, 248, 255];
const MUTED = [150, 166, 192, 255];

export function buildCutoutProofSheet(img, title = 'CUTOUT PROOF') {
  const cell = 240;
  const pad = 18;
  const headerH = 44;
  const stripH = 204;
  const palH = 54;
  const w = pad * 5 + cell * 4;
  const h = headerH + cell + 28 + stripH + palH + pad * 2;
  const out = makeImage(w, h, BG_CANVAS);

  drawText(out, `${title.slice(0, 42)}  (${img.width}X${img.height})`, pad, 14, TXT, 2);

  const panels = [
    { label: 'DARK GAME BG', drawBg: (x, y) => fillRect(out, x, y, cell, cell, [20, 26, 38, 255]) },
    { label: 'LIGHT BG', drawBg: (x, y) => fillRect(out, x, y, cell, cell, [238, 240, 244, 255]) },
    { label: 'ALPHA CHECKER', drawBg: (x, y) => fillCheckerboard(out, x, y, cell, cell, 12) },
    { label: 'SILHOUETTE', drawBg: (x, y) => fillRect(out, x, y, cell, cell, [18, 22, 30, 255]), silhouette: true },
  ];

  const sil = makeSilhouette(img, [235, 242, 252, 255]);
  for (let i = 0; i < panels.length; i++) {
    const x = pad + i * (cell + pad);
    const y = headerH;
    panels[i].drawBg(x, y);
    strokeRect(out, x, y, cell, cell, BORDER, 1);
    blitContain(out, panels[i].silhouette ? sil : img, x, y, cell, cell, { pad: 10 });
    drawText(out, panels[i].label, x + 4, y + cell + 6, MUTED, 2);
  }

  // Multi-scale readability strip (true 1:1 128px, 64px, 48px, 32px on dark & 64/48px on light)
  const sy = headerH + cell + 34;
  fillRect(out, pad, sy, w - pad * 2, stripH - 10, BG_PANEL);
  strokeRect(out, pad, sy, w - pad * 2, stripH - 10, BORDER, 1);
  drawText(out, 'SMALL-SIZE READABILITY CHECK (ACTUAL 1:1 PIXEL SCALE)', pad + 12, sy + 10, TXT, 2);

  const boxH = 148;
  const maxImgH = 128;
  const scales = [128, 64, 48, 32];
  let cx = pad + 18;
  for (const s of scales) {
    const by = sy + 34;
    const boxW = Math.max(s + 20, 82);
    fillRect(out, cx, by, boxW, boxH, [18, 24, 35, 255]);
    strokeRect(out, cx, by, boxW, boxH, BORDER, 1);
    const small = resizeImage(img, s, Math.max(1, Math.round(s * (img.height / img.width))), 'area');
    const finalSmall = small.height > maxImgH ? resizeImage(img, Math.max(1, Math.round(maxImgH * (img.width / img.height))), maxImgH, 'area') : small;
    blit(out, finalSmall, cx + Math.round((boxW - finalSmall.width) / 2), by + Math.round((boxH - 16 - finalSmall.height) / 2));
    drawText(out, `${s}PX`, cx + 6, by + boxH - 13, MUTED, 1);
    cx += boxW + 14;
  }

  // Light chip at 64px and 48px
  for (const s of [64, 48]) {
    const by = sy + 34;
    const boxW = 86;
    fillRect(out, cx, by, boxW, boxH, [238, 240, 244, 255]);
    strokeRect(out, cx, by, boxW, boxH, BORDER, 1);
    const small = resizeImage(img, s, Math.max(1, Math.round(s * (img.height / img.width))), 'area');
    const finalSmall = small.height > maxImgH ? resizeImage(img, Math.max(1, Math.round(maxImgH * (img.width / img.height))), maxImgH, 'area') : small;
    blit(out, finalSmall, cx + Math.round((boxW - finalSmall.width) / 2), by + Math.round((boxH - 16 - finalSmall.height) / 2));
    drawText(out, `${s}PX LT`, cx + 6, by + boxH - 13, [40, 48, 64, 255], 1);
    cx += boxW + 14;
  }

  // Palette bar
  const py = sy + stripH;
  const pal = extractPalette(img, 6);
  drawText(out, 'PALETTE:', pad, py + 12, MUTED, 2);
  let px = pad + 110;
  for (const sw of pal) {
    fillRect(out, px, py + 4, 34, 28, [...sw.rgb, 255]);
    strokeRect(out, px, py + 4, 34, 28, BORDER, 1);
    drawText(out, sw.hex, px + 40, py + 12, TXT, 1);
    px += 116;
  }

  return out;
}

export function buildLineupSheet(items, title = 'CONSISTENCY LINEUP') {
  const cols = Math.min(4, Math.max(1, items.length));
  const rows = Math.ceil(items.length / cols);
  const cellW = 280;
  const cellH = 320;
  const pad = 18;
  const headerH = 44;
  const w = pad + cols * (cellW + pad);
  const h = headerH + rows * (cellH + pad) + pad;
  const out = makeImage(w, h, BG_CANVAS);

  drawText(out, title.slice(0, 56), pad, 14, TXT, 2);

  for (let i = 0; i < items.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = headerH + row * (cellH + pad);
    const it = items[i];

    fillRect(out, x, y, cellW, cellH, BG_PANEL);
    strokeRect(out, x, y, cellW, cellH, BORDER, 1);
    // Inner art box on dark neutral game ground
    fillRect(out, x + 8, y + 8, cellW - 16, 236, [20, 26, 38, 255]);
    blitContain(out, it.img, x + 8, y + 8, cellW - 16, 236, { pad: 8 });

    drawText(out, it.label.slice(0, 21), x + 10, y + 252, TXT, 2);
    drawText(out, `${it.img.width}X${it.img.height}`, x + 10, y + 272, MUTED, 1);

    // Extracted dominant palette strip
    const pal = extractPalette(it.img, 5);
    const swW = Math.floor((cellW - 20) / Math.max(1, pal.length));
    for (let j = 0; j < pal.length; j++) {
      fillRect(out, x + 10 + j * swW, y + 288, swW - 4, 22, [...pal[j].rgb, 255]);
      strokeRect(out, x + 10 + j * swW, y + 288, swW - 4, 22, [35, 42, 58, 255], 1);
    }
  }
  return out;
}

export function buildTileSheet(img, title = '2X2 TILE SEAM CHECK') {
  const tileSz = Math.min(384, Math.max(192, img.width));
  const pad = 18;
  const headerH = 44;
  const w = tileSz * 2 + pad * 2;
  const h = tileSz * 2 + headerH + pad;
  const out = makeImage(w, h, BG_CANVAS);
  drawText(out, `${title} (${img.width}X${img.height})`, pad, 14, TXT, 2);

  const scaled = resizeImage(img, tileSz, tileSz, 'area');
  for (let ry = 0; ry < 2; ry++) {
    for (let rx = 0; rx < 2; rx++) {
      blit(out, scaled, pad + rx * tileSz, headerH + ry * tileSz);
    }
  }
  // Subtle red ticks at border margins only (not hiding the seam!)
  const mx = pad + tileSz;
  const my = headerH + tileSz;
  fillRect(out, mx - 1, headerH - 8, 3, 8, [255, 90, 90, 255]);
  fillRect(out, mx - 1, headerH + tileSz * 2, 3, 8, [255, 90, 90, 255]);
  fillRect(out, pad - 8, my - 1, 8, 3, [255, 90, 90, 255]);
  fillRect(out, pad + tileSz * 2, my - 1, 8, 3, [255, 90, 90, 255]);
  return out;
}

export function buildContextSheet(bgImg, cutouts, title = 'IN-GAME CONTEXT CHECK') {
  // Portrait or landscape stage preview with cutouts placed in play zone + icon HUD strip
  const stageH = 720;
  const stageW = Math.max(360, Math.min(1280, Math.round(stageH * (bgImg.width / bgImg.height))));
  const pad = 18;
  const headerH = 44;
  const w = stageW + pad * 2;
  const h = stageH + headerH + pad;
  const out = makeImage(w, h, BG_CANVAS);

  drawText(out, title.slice(0, 42), pad, 14, TXT, 2);
  const bgScaled = resizeImage(bgImg, stageW, stageH, 'area');
  blit(out, bgScaled, pad, headerH);
  strokeRect(out, pad, headerH, stageW, stageH, BORDER, 1);

  // Separate tall character-like sprites from square icon-like sprites
  const icons = [];
  const actors = [];
  for (const c of cutouts) {
    if (c.img.height > c.img.width * 1.15 || /hero|char|enemy|npc/i.test(c.label)) actors.push(c);
    else icons.push(c);
  }

  // Place actors in midground clearing (around 52%-72% height)
  for (let i = 0; i < actors.length; i++) {
    const aw = Math.round(stageW * 0.44);
    const ah = Math.round(stageH * 0.34);
    const ax = pad + Math.round((stageW / (actors.length + 1)) * (i + 1) - aw / 2);
    const ay = headerH + Math.round(stageH * 0.36);
    blitContain(out, actors[i].img, ax, ay, aw, ah, { align: 'bottom' });
  }

  // Place icons in bottom HUD bar mock slots (bottom 14%)
  if (icons.length) {
    const slotSz = 76;
    const gap = 16;
    const totalW = icons.length * slotSz + (icons.length - 1) * gap;
    const startX = pad + Math.round((stageW - totalW) / 2);
    const slotY = headerH + stageH - slotSz - 24;
    fillRect(out, startX - 14, slotY - 12, totalW + 28, slotSz + 24, [14, 18, 28, 210]);
    strokeRect(out, startX - 14, slotY - 12, totalW + 28, slotSz + 24, [180, 145, 90, 220], 2);
    for (let i = 0; i < icons.length; i++) {
      const sx = startX + i * (slotSz + gap);
      fillRect(out, sx, slotY, slotSz, slotSz, [26, 33, 48, 235]);
      strokeRect(out, sx, slotY, slotSz, slotSz, [110, 128, 158, 220], 1);
      blitContain(out, icons[i].img, sx, slotY, slotSz, slotSz, { pad: 6 });
    }
  }
  return out;
}

export function buildABSheet(imgA, imgB, labelA = 'BEFORE', labelB = 'AFTER', title = 'A/B COMPARISON') {
  const cell = 380;
  const pad = 20;
  const headerH = 44;
  const w = pad * 3 + cell * 2;
  const h = headerH + cell + 36 + pad;
  const out = makeImage(w, h, BG_CANVAS);
  drawText(out, title.slice(0, 56), pad, 14, TXT, 2);

  const pairs = [
    { img: imgA, label: `${labelA} (${imgA.width}X${imgA.height})`, x: pad },
    { img: imgB, label: `${labelB} (${imgB.width}X${imgB.height})`, x: pad * 2 + cell },
  ];
  for (const p of pairs) {
    fillCheckerboard(out, p.x, headerH, cell, cell, 14, [42, 49, 64, 255], [30, 36, 48, 255]);
    strokeRect(out, p.x, headerH, cell, cell, BORDER, 1);
    blitContain(out, p.img, p.x, headerH, cell, cell, { pad: 10 });
    drawText(out, p.label.slice(0, 30), p.x + 4, headerH + cell + 10, TXT, 2);
  }
  return out;
}

export async function run(opt) {
  const [mode, ...files] = opt._;
  if (!mode || !opt.out) {
    die(EXIT.ARGS, 'usage: art sheet cutout|lineup|tile|context|ab <files...> --out <sheet.png>');
  }
  const outPath = resolve(String(opt.out));

  if (mode === 'cutout') {
    if (!files[0] || !existsSync(resolve(files[0]))) die(EXIT.ARGS, 'art sheet cutout <file.png> --out <out.png>');
    const p = resolve(files[0]);
    const sheet = buildCutoutProofSheet(loadImage(p), opt.title ?? basename(p));
    writePng(outPath, sheet);
    say(`SHEET ${posix(outPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (mode === 'lineup') {
    if (!files.length) die(EXIT.ARGS, 'art sheet lineup <file1> <file2>... --out <out.png>');
    const items = files.map((f) => {
      const p = resolve(f);
      if (!existsSync(p)) die(EXIT.ARGS, `File not found: ${posix(p)}`);
      return { label: basename(p, '.png').replace(/\.[^.]+$/, ''), img: loadImage(p) };
    });
    const sheet = buildLineupSheet(items, opt.title ?? 'STYLE CONSISTENCY LINEUP');
    writePng(outPath, sheet);
    say(`SHEET ${posix(outPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (mode === 'tile') {
    if (!files[0] || !existsSync(resolve(files[0]))) die(EXIT.ARGS, 'art sheet tile <tile.png> --out <out.png>');
    const p = resolve(files[0]);
    const sheet = buildTileSheet(loadImage(p), opt.title ?? `2X2 TILE: ${basename(p)}`);
    writePng(outPath, sheet);
    say(`SHEET ${posix(outPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (mode === 'context') {
    if (!opt.bg || !existsSync(resolve(String(opt.bg)))) die(EXIT.ARGS, 'art sheet context --bg <bg.png> <cutout1>... --out <out.png>');
    const bg = loadImage(resolve(String(opt.bg)));
    const cutouts = files.map((f) => ({ label: basename(f), img: loadImage(resolve(f)) }));
    const sheet = buildContextSheet(bg, cutouts, opt.title ?? 'IN-GAME CONTEXT MOCKUP');
    writePng(outPath, sheet);
    say(`SHEET ${posix(outPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (mode === 'ab') {
    if (!opt.before || !opt.after) die(EXIT.ARGS, 'art sheet ab --before <a.png> --after <b.png> --out <out.png>');
    const imgA = loadImage(resolve(String(opt.before)));
    const imgB = loadImage(resolve(String(opt.after)));
    const sheet = buildABSheet(imgA, imgB, opt['label-a'] ?? 'BEFORE', opt['label-b'] ?? 'AFTER', opt.title ?? 'BEFORE VS AFTER');
    writePng(outPath, sheet);
    say(`SHEET ${posix(outPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  die(EXIT.ARGS, `Unknown sheet mode '${mode}'. Use: cutout | lineup | tile | context | ab`);
}
