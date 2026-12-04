// check.mjs - run deterministic pixel, alpha, framing, palette, readability, and tile seam QA gates.
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { EXIT, die, say, Checks, findProjectDir, findProfilePath, readJson, parseSize, posix, bool, num } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { evaluateAssetGates } from '../lib/gates.mjs';

export async function run(opt) {
  const files = opt._;
  if (!files.length) {
    die(EXIT.ARGS, 'usage: art check <file...> [--type icon|character|portrait|prop|bg_portrait|bg_landscape|tile|ui_frame|store_icon] [--size WxH] [--profile path] [--tile] [--pixel-grid N] [--max-colors K]');
  }

  const projectDir = findProjectDir(opt);
  const profilePath = findProfilePath(projectDir, opt);
  const profile = (profilePath && existsSync(profilePath)) ? readJson(profilePath) : null;
  const paletteAnchors = profile?.palette?.anchors ?? [];
  const expectedSize = opt.size ? parseSize(opt.size) : null;
  const type = String(opt.type ?? 'icon');
  const pixelGrid = opt['pixel-grid'] !== undefined ? num(opt['pixel-grid'], 0) : num(profile?.style?.pixelGrid, 0);
  const maxColors = opt['max-colors'] !== undefined ? num(opt['max-colors'], 0) : num(profile?.style?.maxColors, 0);

  const checks = new Checks();
  const reports = [];

  for (const f of files) {
    const p = resolve(f);
    if (!existsSync(p)) {
      checks.fail(`file:${basename(f)}`, `File not found: ${posix(p)}`);
      continue;
    }
    say(`FILE ${posix(p)}`);
    const img = loadImage(p);
    const sub = new Checks();
    const res = evaluateAssetGates(img, {
      type,
      size: expectedSize,
      cutout: opt.cutout !== undefined ? bool(opt.cutout) : undefined,
      tile: Boolean(opt.tile),
      paletteAnchors,
      pixelGrid,
      maxColors,
    }, sub);

    for (const it of sub.items) checks.items.push({ ...it, file: posix(p) });
    reports.push({
      file: posix(p),
      width: img.width,
      height: img.height,
      palette: res.palette.map((s) => ({ hex: s.hex, share: Number(s.share.toFixed(3)) })),
      verdict: sub.verdict,
      checks: sub.items,
    });
  }

  if (opt.json) {
    process.stdout.write(JSON.stringify({ verdict: checks.verdict, reports }, null, 2) + '\n');
  }
  return checks.finish();
}
