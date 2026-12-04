// selftest.mjs - deterministic zero-dependency unit tests for PNG, chroma-key/despill,
// fake checkerboard detection, edge clipping, palette drift, tile seams, contact sheets, and critic blinding.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Checks, EXIT, readJson, writeJson } from '../lib/util.mjs';
import { encodePng, writePng } from '../lib/png.mjs';
import { decodePngBuffer } from '../lib/pngdec.mjs';
import { makeImage, fillRect, fillCheckerboard } from '../lib/raster.mjs';
import { removeBackground, measureAlphaHalo } from '../lib/chroma.mjs';
import { detectFakeCheckerboard, detectEdgeClipping, measureTileSeam, measureSmallReadability, measurePixelAuthenticity } from '../lib/gates.mjs';
import { extractPalette, measurePaletteDrift, pickBestChromaKey, quantizePalette } from '../lib/color.mjs';
import { processAssetImage } from './process.mjs';
import { detectClicheTropes } from './prompt.mjs';
import { buildCutoutProofSheet, buildLineupSheet } from './sheet.mjs';
import * as criticCmd from './critic.mjs';

function makeCircleOnBg(size, bgRgb, fgRgb, radius, haloRgb = null) {
  const img = makeImage(size, size, [...bgRgb, 255]);
  const cx = size / 2, cy = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const o = (y * size + x) * 4;
      if (d <= radius - 2) {
        // Add 3-value shading ramp (shadow -> midtone -> highlight) for readability test
        const shade = 0.42 + 0.78 * (1 - ((x - (cx - radius)) / (2 * radius)));
        img.data[o] = Math.min(255, Math.round(fgRgb[0] * shade));
        img.data[o + 1] = Math.min(255, Math.round(fgRgb[1] * shade));
        img.data[o + 2] = Math.min(255, Math.round(fgRgb[2] * shade));
        img.data[o + 3] = 255;
      } else if (d <= radius + 1 && haloRgb) {
        img.data[o] = haloRgb[0]; img.data[o + 1] = haloRgb[1]; img.data[o + 2] = haloRgb[2]; img.data[o + 3] = 255;
      }
    }
  }
  return img;
}

export async function run() {
  const checks = new Checks();

  // 1. PNG round-trip
  const orig = makeCircleOnBg(64, [24, 32, 48], [240, 165, 35], 20);
  const decoded = decodePngBuffer(encodePng(orig));
  let diff = 0;
  for (let i = 0; i < orig.data.length; i++) diff += Math.abs(orig.data[i] - decoded.data[i]);
  if (diff === 0 && decoded.width === 64 && decoded.height === 64) checks.pass('png_roundtrip', 'lossless RGBA8 encode/decode');
  else checks.fail('png_roundtrip', `mismatch diff=${diff}`);

  // 2. Chroma-key + Despill on green background with green edge spill
  const spilled = makeCircleOnBg(160, [0, 255, 0], [210, 140, 60], 54, [60, 230, 50]);
  const keyed = removeBackground(spilled, { key: 'auto', despill: true });
  const halo = measureAlphaHalo(keyed.image);
  if (keyed.keyInfo.kind === 'green' && halo.greenSpillShare < 0.03) {
    checks.pass('chroma_despill', `key=green removed=${keyed.removedPixels} residualSpill=${(halo.greenSpillShare * 100).toFixed(1)}%`);
  } else {
    checks.fail('chroma_despill', `key=${keyed.keyInfo.kind} spill=${(halo.greenSpillShare * 100).toFixed(1)}%`);
  }

  // 3. Smart chroma-key picker avoids subject color
  const kGreenItem = pickBestChromaKey('glowing emerald poison herb flask', ['#182030', '#4EA89B', '#F5A623']);
  const kPinkItem = pickBestChromaKey('purple amethyst arcane crystal', ['#182030', '#C88D48']);
  if (kGreenItem.name === 'magenta' && kPinkItem.name === 'green') {
    checks.pass('smart_chroma_pick', `emerald->${kGreenItem.name}, amethyst->${kPinkItem.name}`);
  } else {
    checks.fail('smart_chroma_pick', `unexpected: emerald->${kGreenItem.name}, amethyst->${kPinkItem.name}`);
  }

  // 4. Fake checkerboard detector (light-mode, dark-mode, and clean negative)
  const fakeCb = makeImage(160, 160, [255, 255, 255, 255]);
  fillCheckerboard(fakeCb, 0, 0, 160, 160, 8, [242, 242, 242, 255], [192, 192, 192, 255]);
  fillRect(fakeCb, 50, 50, 60, 60, [180, 90, 40, 255]);
  const darkCb = makeImage(160, 160, [60, 60, 60, 255]);
  fillCheckerboard(darkCb, 0, 0, 160, 160, 8, [105, 105, 105, 255], [62, 62, 62, 255]);
  fillRect(darkCb, 50, 50, 60, 60, [180, 90, 40, 255]);
  const cbHit = detectFakeCheckerboard(fakeCb);
  const darkHit = detectFakeCheckerboard(darkCb);
  const cbClean = detectFakeCheckerboard(orig);
  if (cbHit.detected && darkHit.detected && !cbClean.detected) {
    checks.pass('fake_checkerboard', `detected light (${cbHit.checkerCorners}/4) + dark (${darkHit.checkerCorners}/4) grids & 0 false positive`);
  } else {
    checks.fail('fake_checkerboard', `light=${cbHit.detected} dark=${darkHit.detected} clean=${cbClean.detected}`);
  }

  // 5. Edge clipping detector + process normalization
  const clipped = makeImage(128, 128, [0, 0, 0, 0]);
  fillRect(clipped, 0, 20, 90, 80, [220, 160, 60, 255]);
  const clipRes = detectEdgeClipping(clipped, 2);
  const proc = processAssetImage(spilled, { type: 'icon', size: { width: 256, height: 256 }, key: 'auto', fill: 0.78 });
  const procClip = detectEdgeClipping(proc.image, 2);
  if (clipRes.clipped && clipRes.clippedSides.includes('left') && !procClip.clipped && proc.image.width === 256) {
    checks.pass('edge_clip_and_norm', `caught left crop; normalized icon 256x256 clean (placed ${proc.placed.w}x${proc.placed.h})`);
  } else {
    checks.fail('edge_clip_and_norm', `clip=${JSON.stringify(clipRes.clippedSides)} procClip=${procClip.clipped}`);
  }

  // 6. Small readability & palette drift
  const rd = measureSmallReadability(proc.image, 48);
  const pal = extractPalette(proc.image, 4);
  const driftGood = measurePaletteDrift(pal, ['#D28C3C', '#9E6628', '#F2B857']);
  const driftBad = measurePaletteDrift(pal, ['#00FFFF', '#FF00FF']);
  if (rd.readable && driftGood.weightedDe < 18 && driftBad.weightedDe > 35) {
    checks.pass('readability_palette', `48px range=${rd.dynamicRange.toFixed(2)}, ΔE good=${driftGood.weightedDe.toFixed(1)} vs bad=${driftBad.weightedDe.toFixed(1)}`);
  } else {
    checks.fail('readability_palette', `rd=${rd.readable} good=${driftGood.weightedDe.toFixed(1)} bad=${driftBad.weightedDe.toFixed(1)}`);
  }

  // 7. Seamless vs non-seamless tile seam check
  const seamless = makeImage(64, 64, [90, 95, 85, 255]);
  const brokenTile = makeImage(64, 64, [90, 95, 85, 255]);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const o = (y * 64 + x) * 4;
      const v = Math.round(90 + 18 * Math.sin((x / 64) * Math.PI * 2) * Math.cos((y / 64) * Math.PI * 2));
      seamless.data[o] = v; seamless.data[o + 1] = v + 5; seamless.data[o + 2] = v - 5;
      const g = Math.round(30 + (x / 63) * 190);
      brokenTile.data[o] = g; brokenTile.data[o + 1] = g; brokenTile.data[o + 2] = g;
    }
  }
  const sGood = measureTileSeam(seamless);
  const sBad = measureTileSeam(brokenTile);
  if (sGood.worstSeam < 5 && sBad.worstSeam > 40) {
    checks.pass('tile_seam', `seamless ΔE=${sGood.worstSeam.toFixed(1)} vs broken ΔE=${sBad.worstSeam.toFixed(1)}`);
  } else {
    checks.fail('tile_seam', `good=${sGood.worstSeam.toFixed(1)} bad=${sBad.worstSeam.toFixed(1)}`);
  }

  // 8. Contact sheets + Critic A/B blinding & unblinding
  const tmp = mkdtempSync(join(tmpdir(), 'game-art-selftest-'));
  try {
    const proof = buildCutoutProofSheet(proc.image, 'TEST');
    const lineup = buildLineupSheet([{ label: 'A', img: proc.image }, { label: 'B', img: orig }], 'TEST');
    if (proof.width > 800 && lineup.width > 500) checks.pass('contact_sheets', `cutout=${proof.width}x${proof.height} lineup=${lineup.width}x${lineup.height}`);
    else checks.fail('contact_sheets', 'unexpected sheet size');

    const bFile = join(tmp, 'before.png');
    const aFile = join(tmp, 'after.png');
    writePng(bFile, fakeCb);
    writePng(aFile, proc.image);
    const specFile = join(tmp, 'spec.json');
    writeJson(specFile, { pairs: [{ id: 'p1', title: 'Test Icon', before: bFile, after: aFile, cutout: true }] });
    const cDir = join(tmp, 'critic');

    const origOut = process.stdout.write;
    process.stdout.write = () => true;
    try {
      await criticCmd.run({ _: ['init'], spec: specFile, out: cDir, seed: 11 });
      const key = readJson(join(cDir, '.answer_key.json'));
      const afterLetter = key.pairs[0].aRole === 'after' ? 'A' : 'B';
      writeJson(join(cDir, 'verdict.json'), {
        summary: 'After is crisp and transparent.',
        pairs: [{
          id: 'p1',
          desc_a: 'a', desc_b: 'b',
          score_a: afterLetter === 'A' ? 5 : 1,
          score_b: afterLetter === 'B' ? 5 : 1,
          slop_a: afterLetter !== 'A',
          slop_b: afterLetter !== 'B',
          winner: afterLetter,
          reason: 'Clean cutout vs fake checkerboard',
        }],
      });
      const exitCode = await criticCmd.run({ _: ['check'], dir: cDir });
      const rep = readJson(join(cDir, 'unblinded_report.json'));
      if (exitCode === EXIT.OK && rep.verdict === 'SHIP' && rep.winsAfter === 1) {
        process.stdout.write = origOut;
        checks.pass('critic_blinding', `randomized A/B unblinded cleanly -> ${rep.verdict}`);
      } else {
        process.stdout.write = origOut;
        checks.fail('critic_blinding', `code=${exitCode} verdict=${rep.verdict}`);
      }
    } finally {
      process.stdout.write = origOut;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // 9. Low-bit pixel authenticity + Bayer palette quantization + anti-cliché prompt guard
  const lowbit = processAssetImage(spilled, {
    type: 'icon',
    size: { width: 256, height: 256 },
    key: 'auto',
    fill: 0.78,
    pixelGrid: 28,
    maxColors: 8,
    dither: 'bayer',
  });
  const paGood = measurePixelAuthenticity(lowbit.image, { maxColors: 16 });
  const paBad = measurePixelAuthenticity(proc.image, { maxColors: 16 });
  const qDirect = quantizePalette(orig, 6, { dither: 'bayer' });
  const paQ = measurePixelAuthenticity(qDirect, { maxColors: 8 });
  const clicheHit = detectClicheTropes('old bearded wizard in brown hood and antlered dark knight helmet');
  const clicheClean = detectClicheTropes('melted brass birdcage lantern bolted over face, tallow wax dripping down one shoulder');
  if (paGood.authentic && !paBad.authentic && paQ.uniqueColors <= 6 && clicheHit.length >= 2 && clicheClean.length === 0) {
    checks.pass('lowbit_anti_slop', `quantized=${paGood.uniqueColors} colors vs raw=${paBad.uniqueColors}, cliches caught=${clicheHit.length}`);
  } else {
    checks.fail('lowbit_anti_slop', `paGood=${paGood.authentic}(${paGood.uniqueColors}) paBad=${paBad.authentic}(${paBad.uniqueColors}) q=${paQ.uniqueColors} hits=${clicheHit.length}/${clicheClean.length}`);
  }

  return checks.finish();
}
