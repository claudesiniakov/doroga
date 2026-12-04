// slice.mjs - slice an NxM spritesheet or expression grid into trimmed, pivot-aligned frames + frames.json.
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT, die, say, num, parseSize, posix, writeJson, slugify } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { writePng } from '../lib/png.mjs';
import { cropImage } from '../lib/raster.mjs';
import { processAssetImage } from './process.mjs';

export async function run(opt) {
  const [inArg] = opt._;
  if (!inArg || !opt.out) {
    die(EXIT.ARGS, 'usage: art slice <sheet.png> --cols C --rows R --out <dir> [--prefix frame] [--size WxH] [--key auto|none] [--pivot bottom|center] [--fill 0.84] [--pixel-grid N] [--max-colors K] [--dither bayer|none]');
  }
  const inPath = resolve(inArg);
  if (!existsSync(inPath)) die(EXIT.ARGS, `Sheet not found: ${posix(inPath)}`);

  const cols = num(opt.cols, 0);
  const rows = num(opt.rows, 0);
  if (cols < 1 || rows < 1) die(EXIT.ARGS, '--cols and --rows must be >= 1');

  const outDir = resolve(String(opt.out));
  mkdirSync(outDir, { recursive: true });
  const prefix = slugify(opt.prefix ?? 'frame', 24);
  const img = loadImage(inPath);
  const cellW = Math.floor(img.width / cols);
  const cellH = Math.floor(img.height / rows);
  const targetSize = opt.size ? parseSize(opt.size) : { width: cellW, height: cellH };
  const pad = num(opt.padding, 0);
  const fill = opt.fill !== undefined ? num(opt.fill, 0.84) : (pad > 0 ? Math.max(0.5, 1 - pad * 2) : 0.84);
  const frames = [];

  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cropImage(img, c * cellW, r * cellH, cellW, cellH);
      const res = processAssetImage(cell, {
        type: opt.type ?? 'character',
        size: targetSize,
        key: opt.key ?? opt.bg ?? 'auto',
        despill: true,
        trim: opt.trim !== 'false',
        fill,
        pivot: opt.pivot ?? 'center',
        pixelGrid: num(opt['pixel-grid'], 0),
        maxColors: num(opt['max-colors'], 0),
        dither: opt.dither ?? 'bayer',
        paletteHex: opt.palette ? String(opt.palette).split(',').map((s) => s.trim()).filter(Boolean) : null,
      });
      const file = `${prefix}_${String(idx).padStart(2, '0')}.png`;
      const full = join(outDir, file);
      writePng(full, res.image);
      frames.push({ index: idx, row: r, col: c, file, width: res.image.width, height: res.image.height, placed: res.placed });
      idx++;
    }
  }

  const metaPath = join(outDir, 'frames.json');
  writeJson(metaPath, { source: posix(inPath), cols, rows, frameSize: targetSize, frames });
  say(`SLICED ${frames.length} frames (${cols}x${rows}) -> ${posix(outDir)}`);
  say(`META ${posix(metaPath)}`);
  say('RESULT PASS');
  return EXIT.OK;
}
