// process.mjs - transform raw image-generator output into game-ready PNG:
// chroma-key removal + despill, visual-mass auto-trim, consistent fill & pivot padding,
// crisp resize or pixel-art integer-grid snap, and cover crop for full-bleed backgrounds.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { EXIT, die, say, num, bool, parseSize, posix } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { writePng } from '../lib/png.mjs';
import { removeBackground } from '../lib/chroma.mjs';
import { makeImage, cropImage, resizeImage, blit, getAlphaBBox } from '../lib/raster.mjs';
import { quantizePalette } from '../lib/color.mjs';
import { ASSET_SPECS } from '../lib/profiles.mjs';

export function processAssetImage(srcImg, opts = {}) {
  const type = opts.type ?? 'icon';
  const spec = ASSET_SPECS[type] ?? ASSET_SPECS.icon;
  const target = opts.size ?? { width: spec.defaultSize[0], height: spec.defaultSize[1] };
  const isCutout = opts.cutout !== undefined ? opts.cutout : spec.cutout;
  const pivot = opts.pivot ?? spec.pivot ?? 'center';
  const fillTarget = opts.fill ?? spec.fillTarget ?? 0.78;
  const pixelGrid = opts.pixelGrid ?? 0;
  const maxColors = opts.maxColors ?? 0;
  const dither = opts.dither ?? 'bayer';
  const paletteHex = opts.paletteHex ?? null;

  let img = srcImg;
  let keyInfo = { kind: 'none', alreadyTransparent: !isCutout };

  // 1. Chroma-key / solid backdrop removal + despill for cutouts
  if (isCutout && opts.key !== 'none') {
    const res = removeBackground(img, {
      key: opts.key ?? 'auto',
      tolerance: opts.tolerance,
      feather: opts.feather,
      despill: opts.despill !== false,
      removeHoles: opts.removeHoles,
    });
    img = res.image;
    keyInfo = res.keyInfo;
  }

  // 2. Cutout normalization: trim bbox -> scale to fillTarget -> place on target canvas with pivot
  if (isCutout && opts.trim !== false) {
    const bbox = getAlphaBBox(img, 24);
    if (!bbox.empty) {
      const trimmed = cropImage(img, bbox.minX, bbox.minY, bbox.w, bbox.h);
      const maxW = Math.max(1, Math.round(target.width * fillTarget));
      const maxH = Math.max(1, Math.round(target.height * fillTarget));
      const scale = Math.min(maxW / trimmed.width, maxH / trimmed.height);
      const dw = Math.max(1, Math.round(trimmed.width * scale));
      const dh = Math.max(1, Math.round(trimmed.height * scale));

      let scaled;
      if (pixelGrid > 0) {
        // Snap down to authentic native low-res pixel grid first, optionally quantize + Bayer dither, then crisp nearest-neighbor up
        const gridScale = Math.min(Math.round(pixelGrid * fillTarget) / trimmed.width, Math.round(pixelGrid * fillTarget) / trimmed.height);
        const gw = Math.max(4, Math.round(trimmed.width * gridScale));
        const gh = Math.max(4, Math.round(trimmed.height * gridScale));
        let snapped = resizeImage(trimmed, gw, gh, 'area');
        // Threshold alpha to crisp 0 or 255 for authentic pixel art
        for (let i = 0; i < snapped.width * snapped.height; i++) {
          snapped.data[i * 4 + 3] = snapped.data[i * 4 + 3] >= 128 ? 255 : 0;
        }
        if (maxColors > 0 || (paletteHex && paletteHex.length >= 2)) {
          snapped = quantizePalette(snapped, maxColors || 10, { dither, fixedPalette: paletteHex });
        }
        scaled = resizeImage(snapped, dw, dh, 'nearest');
      } else {
        scaled = resizeImage(trimmed, dw, dh, 'area');
        if (maxColors > 0 || (paletteHex && paletteHex.length >= 2)) {
          scaled = quantizePalette(scaled, maxColors || 12, { dither, fixedPalette: paletteHex });
        }
      }

      const canvas = makeImage(target.width, target.height, [0, 0, 0, 0]);
      const ox = Math.round((target.width - dw) / 2);
      const bottomMargin = Math.max(4, Math.round(target.height * ((1 - fillTarget) * 0.45)));
      const oy = pivot === 'bottom'
        ? Math.max(2, target.height - bottomMargin - dh)
        : Math.round((target.height - dh) / 2);
      blit(canvas, scaled, ox, oy);
      return { image: canvas, keyInfo, trimmedBBox: bbox, placed: { x: ox, y: oy, w: dw, h: dh } };
    }
  }

  // 3. Full-bleed asset (backgrounds, portraits, tiles, store icons): cover-crop to exact target aspect & size
  const fit = opts.fit ?? 'cover';
  let out;
  if (fit === 'cover') {
    const scale = Math.max(target.width / img.width, target.height / img.height);
    const sw = Math.round(img.width * scale);
    const sh = Math.round(img.height * scale);
    const resized = resizeImage(img, sw, sh, 'area');
    const cx = Math.floor((sw - target.width) / 2);
    const cy = Math.floor((sh - target.height) / 2);
    out = cropImage(resized, cx, cy, target.width, target.height);
  } else {
    out = resizeImage(img, target.width, target.height, 'area');
  }
  if (pixelGrid > 0) {
    const gw = Math.max(8, Math.round(pixelGrid * (target.width >= target.height ? 1 : target.width / target.height)));
    const gh = Math.max(8, Math.round(pixelGrid * (target.height >= target.width ? 1 : target.height / target.width)));
    let low = resizeImage(out, gw, gh, 'area');
    if (maxColors > 0 || (paletteHex && paletteHex.length >= 2)) {
      low = quantizePalette(low, maxColors || 10, { dither, fixedPalette: paletteHex });
    }
    out = resizeImage(low, target.width, target.height, 'nearest');
  } else if (maxColors > 0 || (paletteHex && paletteHex.length >= 2)) {
    out = quantizePalette(out, maxColors || 12, { dither, fixedPalette: paletteHex });
  }
  return { image: out, keyInfo, trimmedBBox: null, placed: { x: 0, y: 0, w: target.width, h: target.height } };
}

export async function run(opt) {
  const [inArg] = opt._;
  if (!inArg || !opt.out) {
    die(EXIT.ARGS, 'usage: art process <input> --out <out.png> [--type icon|character|prop|bg_portrait|bg_landscape|tile|ui_frame|store_icon] [--size WxH] [--key auto|green|magenta|blue|white|none] [--fill 0.78] [--pivot center|bottom] [--pixel-grid N] [--max-colors K] [--dither bayer|none]');
  }
  const inPath = resolve(inArg);
  if (!existsSync(inPath)) die(EXIT.ARGS, `Input file not found: ${posix(inPath)}`);
  const outPath = resolve(String(opt.out));
  const type = String(opt.type ?? 'icon');
  const spec = ASSET_SPECS[type] ?? ASSET_SPECS.icon;
  const size = opt.size ? parseSize(opt.size) : { width: spec.defaultSize[0], height: spec.defaultSize[1] };
  if (!size) die(EXIT.ARGS, `Invalid --size: ${opt.size}`);

  const src = loadImage(inPath);
  const res = processAssetImage(src, {
    type,
    size,
    key: opt.key ?? (spec.cutout ? 'auto' : 'none'),
    tolerance: opt.tolerance !== undefined ? num(opt.tolerance, undefined) : undefined,
    feather: opt.feather !== undefined ? num(opt.feather, undefined) : undefined,
    despill: opt.despill !== undefined ? bool(opt.despill, true) : true,
    removeHoles: opt['remove-holes'] !== undefined ? bool(opt['remove-holes'], undefined) : undefined,
    trim: opt.trim !== undefined ? bool(opt.trim, true) : true,
    fill: opt.fill !== undefined ? num(opt.fill, spec.fillTarget) : spec.fillTarget,
    pivot: opt.pivot ?? spec.pivot,
    fit: opt.fit ?? 'cover',
    pixelGrid: num(opt['pixel-grid'], 0),
    maxColors: num(opt['max-colors'], 0),
    dither: opt.dither ?? 'bayer',
    paletteHex: opt.palette ? String(opt.palette).split(',').map((s) => s.trim()).filter(Boolean) : null,
  });

  writePng(outPath, res.image);
  say(`INPUT ${posix(inPath)} (${src.width}x${src.height})`);
  say(`PROCESS type=${type} key=${res.keyInfo.kind} out=${res.image.width}x${res.image.height} placed=${res.placed.w}x${res.placed.h}@(${res.placed.x},${res.placed.y})`);
  say(`OUTPUT ${posix(outPath)}`);
  say('RESULT PASS');
  return EXIT.OK;
}
