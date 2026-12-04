// gates.mjs - deterministic pixel, alpha, framing, palette, readability, and seamless tiling QA gates.
import { rgbToLab, rgbToLuma, deltaE76, extractPalette, measurePaletteDrift } from './color.mjs';
import { getAlphaBBox, resizeImage } from './raster.mjs';
import { measureAlphaHalo } from './chroma.mjs';
import { ASSET_SPECS } from './profiles.mjs';

function isPowerOfTwo(n) {
  return n > 0 && (n & (n - 1)) === 0;
}

/**
 * Detect baked-in AI fake checkerboard ("transparent background" hallucination),
 * catching BOTH light-mode (#CCC/#FFF) and dark-mode (#444/#666) two-tone neutral grids.
 */
export function detectFakeCheckerboard(img) {
  const { width: w, height: h, data } = img;
  const patch = Math.min(80, Math.floor(Math.min(w, h) / 4));
  if (patch < 16) return { detected: false, score: 0, checkerCorners: 0 };

  const corners = [
    [0, 0],
    [w - patch, 0],
    [0, h - patch],
    [w - patch, h - patch],
  ];

  let checkerCorners = 0;
  let maxScore = 0;

  for (const [cx, cy] of corners) {
    let opaque = 0;
    const neutralLums = [];
    const lumGrid = new Int16Array(patch * patch).fill(-1);

    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const o = ((cy + dy) * w + (cx + dx)) * 4;
        if (data[o + 3] < 200) continue;
        opaque++;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (sat <= 18) {
          const lum = Math.round((r + g + b) / 3);
          neutralLums.push(lum);
          lumGrid[dy * patch + dx] = lum;
        }
      }
    }

    const nPix = patch * patch;
    if (opaque / nPix < 0.8 || neutralLums.length / Math.max(1, opaque) < 0.82) continue;

    neutralLums.sort((a, b) => a - b);
    const p10 = neutralLums[Math.floor(neutralLums.length * 0.1)];
    const p90 = neutralLums[Math.floor(neutralLums.length * 0.9)];
    const spread = p90 - p10;
    if (spread < 20) continue; // flat solid color, not a checkerboard

    const mid = (p10 + p90) / 2;
    const band = Math.max(6, spread * 0.16);
    let lowCount = 0, highCount = 0;
    const bucketGrid = new Int8Array(patch * patch);
    for (let i = 0; i < patch * patch; i++) {
      const l = lumGrid[i];
      if (l < 0) continue;
      if (l <= mid - band) { bucketGrid[i] = 1; lowCount++; }
      else if (l >= mid + band) { bucketGrid[i] = 2; highCount++; }
    }

    const lowShare = lowCount / Math.max(1, opaque);
    const highShare = highCount / Math.max(1, opaque);

    // Count horizontal and vertical alternating transitions (true 2D grid flips on BOTH axes)
    let hJumps = 0, vJumps = 0;
    for (let dy = 0; dy < patch; dy++) {
      let prev = 0;
      for (let dx = 0; dx < patch; dx++) {
        const b = bucketGrid[dy * patch + dx];
        if (b > 0) { if (prev > 0 && b !== prev) hJumps++; prev = b; }
      }
    }
    for (let dx = 0; dx < patch; dx++) {
      let prev = 0;
      for (let dy = 0; dy < patch; dy++) {
        const b = bucketGrid[dy * patch + dx];
        if (b > 0) { if (prev > 0 && b !== prev) vJumps++; prev = b; }
      }
    }

    const hRate = hJumps / patch;
    const vRate = vJumps / patch;
    const isChecker = lowShare > 0.22 && highShare > 0.22 && hRate >= 1.2 && vRate >= 1.2;
    const score = (neutralLums.length / opaque) * Math.min(1, Math.min(lowShare, highShare) * 2.8) * Math.min(1, Math.min(hRate, vRate) / 2.5);
    if (score > maxScore) maxScore = score;
    if (isChecker) checkerCorners++;
  }

  return {
    detected: checkerCorners >= 2,
    checkerCorners,
    score: Number(maxScore.toFixed(3)),
  };
}

/** Check if opaque cutout foreground touches the outer border (cropped sword tip / hat). */
export function detectEdgeClipping(img, borderPx = 2, alphaThresh = 128) {
  const { width: w, height: h, data } = img;
  let top = 0, bottom = 0, left = 0, right = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < alphaThresh) continue;
      if (y < borderPx) top++;
      if (y >= h - borderPx) bottom++;
      if (x < borderPx) left++;
      if (x >= w - borderPx) right++;
    }
  }
  const clippedSides = [];
  if (top > Math.max(2, w * 0.015)) clippedSides.push('top');
  if (bottom > Math.max(2, w * 0.015)) clippedSides.push('bottom');
  if (left > Math.max(2, h * 0.015)) clippedSides.push('left');
  if (right > Math.max(2, h * 0.015)) clippedSides.push('right');
  return { clipped: clippedSides.length > 0, clippedSides, counts: { top, bottom, left, right } };
}

/**
 * Detect "razor-flat" interior truncation on a padded cutout's alphaBBox (e.g. a sprite sliced off
 * at the top/left/right edge of a spritesheet cell, then padded cleanly into 256x256 so outer-edge
 * clipping returns 0!). Catches flat top/side cuts where a wide horizontal/vertical plateau ends
 * abruptly without a natural rounded apex or border outline.
 */
export function detectFlatEdgeTruncation(img, alphaThresh = 128) {
  const { width: w, height: h, data } = img;
  const bbox = getAlphaBBox(img, 24);
  if (bbox.empty || bbox.w < 24 || bbox.h < 24) {
    return { truncated: false, sides: [], details: {} };
  }
  const longestRowRun = (y) => {
    if (y < 0 || y >= h) return 0;
    let best = 0, cur = 0;
    for (let x = bbox.minX; x <= bbox.maxX; x++) {
      if (data[(y * w + x) * 4 + 3] >= alphaThresh) { cur++; if (cur > best) best = cur; }
      else cur = 0;
    }
    return best;
  };
  const longestColRun = (x) => {
    if (x < 0 || x >= w) return 0;
    let best = 0, cur = 0;
    for (let y = bbox.minY; y <= bbox.maxY; y++) {
      if (data[(y * w + x) * 4 + 3] >= alphaThresh) { cur++; if (cur > best) best = cur; }
      else cur = 0;
    }
    return best;
  };
  const rowBrightShare = (y) => {
    // A naturally drawn top edge usually has a dark outline; a razor-sliced top exposes bright interior fill!
    if (y < 0 || y >= h) return 0;
    let bright = 0, cnt = 0;
    for (let x = bbox.minX; x <= bbox.maxX; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] < alphaThresh) continue;
      cnt++;
      if (rgbToLuma([data[o], data[o + 1], data[o + 2]]) > 0.14) bright++;
    }
    return cnt > 0 ? bright / cnt : 0;
  };
  const colBrightShare = (x) => {
    if (x < 0 || x >= w) return 0;
    let bright = 0, cnt = 0;
    for (let y = bbox.minY; y <= bbox.maxY; y++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] < alphaThresh) continue;
      cnt++;
      if (rgbToLuma([data[o], data[o + 1], data[o + 2]]) > 0.14) bright++;
    }
    return cnt > 0 ? bright / cnt : 0;
  };

  const sides = [];
  const topRun0 = longestRowRun(bbox.minY);
  const topRun1 = longestRowRun(bbox.minY + 1);
  const topRun4 = Math.max(1, longestRowRun(bbox.minY + Math.max(4, Math.round(bbox.h * 0.03))));
  const topFrac = Math.max(topRun0, topRun1) / bbox.w;
  const topFlatness = Math.max(topRun0, topRun1) / topRun4;
  const topBright = Math.max(rowBrightShare(bbox.minY), rowBrightShare(bbox.minY + 1));
  // Natural boxes/scrolls have dark outlines on top; a razor-cut hood/hat has BOTH a flat plateau AND exposed bright fill!
  if (topFrac >= 0.20 && topFlatness >= 0.84 && topBright >= 0.35) {
    sides.push('top');
  }

  const leftRun = Math.max(longestColRun(bbox.minX), longestColRun(bbox.minX + 1));
  const leftRun4 = Math.max(1, longestColRun(bbox.minX + Math.max(4, Math.round(bbox.w * 0.03))));
  if (leftRun / bbox.h >= 0.24 && leftRun / leftRun4 >= 0.88 && colBrightShare(bbox.minX) >= 0.35) {
    sides.push('left');
  }
  const rightRun = Math.max(longestColRun(bbox.maxX), longestColRun(bbox.maxX - 1));
  const rightRun4 = Math.max(1, longestColRun(bbox.maxX - Math.max(4, Math.round(bbox.w * 0.03))));
  if (rightRun / bbox.h >= 0.24 && rightRun / rightRun4 >= 0.88 && colBrightShare(bbox.maxX) >= 0.35) {
    sides.push('right');
  }
  return {
    truncated: sides.length > 0,
    sides,
    details: { topFrac: Number(topFrac.toFixed(2)), topFlatness: Number(topFlatness.toFixed(2)), topBright: Number(topBright.toFixed(2)) },
  };
}

/** Measure visual centroid offset and circular-medallion mask overflow for portraits/avatars. */
export function measureCircularAvatarFit(img, alphaThresh = 64) {
  const { width: w, height: h, data } = img;
  const cx0 = w * 0.5, cy0 = h * 0.5;
  const rad = Math.min(w, h) * 0.47;
  let sumX = 0, sumY = 0, cnt = 0, outsideCircle = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < alphaThresh) continue;
      sumX += x;
      sumY += y;
      cnt++;
      if (Math.hypot(x - cx0, y - cy0) > rad) outsideCircle++;
    }
  }
  if (cnt < 32) return { ok: true, dx: 0, dy: 0, outsideShare: 0 };
  const dx = (sumX / cnt - cx0) / w;
  const dy = (sumY / cnt - cy0) / h;
  const outsideShare = outsideCircle / cnt;
  const bbox = getAlphaBBox(img, alphaThresh);
  const gapL = bbox.minX / w, gapR = (w - 1 - bbox.maxX) / w;
  const gapT = bbox.minY / h, gapB = (h - 1 - bbox.maxY) / h;
  const hSkew = Math.abs(gapL - gapR);
  const vSkew = Math.abs(gapT - gapB);
  const balanced = Math.abs(dx) <= 0.04 && Math.abs(dy) <= 0.04 && outsideShare <= 0.035 && hSkew <= 0.07 && vSkew <= 0.07;
  return {
    ok: balanced,
    dx: Number(dx.toFixed(3)),
    dy: Number(dy.toFixed(3)),
    outsideShare: Number(outsideShare.toFixed(3)),
    hSkew: Number(hSkew.toFixed(3)),
    vSkew: Number(vSkew.toFixed(3)),
  };
}

/** Measure foreground transparency presence & visual bbox fill ratio. */
export function measureTransparencyAndFill(img) {
  const { width: w, height: h, data } = img;
  const total = w * h;
  let transparent = 0;
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] < 24) transparent++;
  }
  const bbox = getAlphaBBox(img, 24);
  const maxDimFill = bbox.empty ? 0 : Math.max(bbox.w / w, bbox.h / h);
  const areaFill = bbox.empty ? 0 : bbox.opaqueCount / total;
  return {
    hasTransparency: transparent / total > 0.03,
    transparentShare: transparent / total,
    maxDimFill,
    areaFill,
    bbox,
  };
}

/** Simulate small display size (e.g. 48px HUD icon) and measure luminance contrast & silhouette solidity. */
export function measureSmallReadability(img, targetPx = 48) {
  const scale = targetPx / Math.max(img.width, img.height);
  const dw = Math.max(8, Math.round(img.width * scale));
  const dh = Math.max(8, Math.round(img.height * scale));
  const small = resizeImage(img, dw, dh, 'area');
  const lumas = [];
  let edgeEnergy = 0, edgeSamples = 0;

  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const o = (y * dw + x) * 4;
      if (small.data[o + 3] < 128) continue;
      const l = rgbToLuma([small.data[o], small.data[o + 1], small.data[o + 2]]);
      lumas.push(l);
      if (x + 1 < dw && small.data[(y * dw + x + 1) * 4 + 3] >= 128) {
        const l2 = rgbToLuma([small.data[(y * dw + x + 1) * 4], small.data[(y * dw + x + 1) * 4 + 1], small.data[(y * dw + x + 1) * 4 + 2]]);
        edgeEnergy += Math.abs(l - l2);
        edgeSamples++;
      }
    }
  }
  if (lumas.length < 16) return { readable: false, dynamicRange: 0, meanEdge: 0, opaquePixelsAtTarget: lumas.length };
  lumas.sort((a, b) => a - b);
  const p10 = lumas[Math.floor(lumas.length * 0.1)];
  const p90 = lumas[Math.floor(lumas.length * 0.9)];
  const dynamicRange = p90 - p10;
  const meanEdge = edgeSamples ? edgeEnergy / edgeSamples : 0;
  return {
    readable: dynamicRange >= 0.18 && lumas.length >= 40,
    dynamicRange,
    meanEdge,
    opaquePixelsAtTarget: lumas.length,
  };
}

/** Measure wrap-around edge seam discontinuity for seamless tileable textures. */
export function measureTileSeam(img) {
  const { width: w, height: h, data } = img;
  const pixLab = (x, y) => {
    const o = (y * w + x) * 4;
    return rgbToLab([data[o], data[o + 1], data[o + 2]]);
  };

  let lrSum = 0, tbSum = 0, intSum = 0, intCount = 0;
  for (let y = 0; y < h; y++) lrSum += deltaE76(pixLab(0, y), pixLab(w - 1, y));
  for (let x = 0; x < w; x++) tbSum += deltaE76(pixLab(x, 0), pixLab(x, h - 1));

  // Interior neighbor baseline
  const stepY = Math.max(1, Math.floor(h / 48));
  const stepX = Math.max(1, Math.floor(w / 48));
  for (let y = 1; y < h - 1; y += stepY) {
    for (let x = 1; x < w - 1; x += stepX) {
      intSum += deltaE76(pixLab(x, y), pixLab(x + 1, y));
      intSum += deltaE76(pixLab(x, y), pixLab(x, y + 1));
      intCount += 2;
    }
  }
  const lrMean = lrSum / h;
  const tbMean = tbSum / w;
  const interiorMean = Math.max(1.5, intSum / Math.max(1, intCount));
  const worstSeam = Math.max(lrMean, tbMean);
  const seamRatio = worstSeam / interiorMean;
  return { lrMean, tbMean, interiorMean, worstSeam, seamRatio };
}

/**
 * Measure true low-bit pixel art authenticity: catches fake hi-res AI "pixel art"
 * that explodes to hundreds/thousands of smooth gradient colors or leaves blurry semi-alpha edges.
 */
export function measurePixelAuthenticity(img, { maxColors = 48 } = {}) {
  const { width: w, height: h, data } = img;
  const colorSet = new Set();
  let opaque = 0;
  let softAlpha = 0;
  let totalVisible = 0;

  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const a = data[o + 3];
    if (a < 24) continue;
    totalVisible++;
    if (a < 232) {
      softAlpha++;
      continue;
    }
    opaque++;
    // Exact 24-bit RGB key
    const key = (data[o] << 16) | (data[o + 1] << 8) | data[o + 2];
    colorSet.add(key);
  }

  const uniqueColors = colorSet.size;
  const softAlphaShare = totalVisible > 0 ? softAlpha / totalVisible : 0;
  const hardLimit = Math.max(24, Math.round(maxColors));
  return {
    authentic: uniqueColors <= hardLimit && softAlphaShare <= 0.04,
    uniqueColors,
    softAlphaShare,
    hardLimit,
    opaque,
  };
}

/** Run full deterministic QA gate suite for a single asset image. */
export function evaluateAssetGates(img, opts, checks) {
  const type = opts.type ?? 'icon';
  const spec = ASSET_SPECS[type] ?? ASSET_SPECS.icon;
  const expectCutout = opts.cutout !== undefined ? opts.cutout : spec.cutout;
  const expectedSize = opts.size ?? null;
  const paletteAnchors = opts.paletteAnchors ?? [];

  // 1. Dimensions & Aspect Ratio
  if (expectedSize) {
    if (img.width === expectedSize.width && img.height === expectedSize.height) {
      checks.pass('dimensions', `${img.width}x${img.height} matches target`);
    } else {
      checks.fail('dimensions', `${img.width}x${img.height} != expected ${expectedSize.width}x${expectedSize.height}`);
    }
  } else {
    const ar = img.width / img.height;
    const targetAr = spec.defaultSize[0] / spec.defaultSize[1];
    const arErr = Math.abs(ar - targetAr) / targetAr;
    if (arErr <= 0.12) {
      checks.pass('dimensions', `${img.width}x${img.height} (aspect ${ar.toFixed(2)} fits ${type})`);
    } else {
      checks.warn('dimensions', `${img.width}x${img.height} aspect ${ar.toFixed(2)} differs from typical ${type} (${targetAr.toFixed(2)})`);
    }
  }

  if (type === 'tile') {
    if (isPowerOfTwo(img.width) && isPowerOfTwo(img.height)) {
      checks.pass('power_of_two', `${img.width}x${img.height} is POT`);
    } else {
      checks.warn('power_of_two', `${img.width}x${img.height} is not power-of-two (512/1024 recommended for GPU tiling)`);
    }
  }

  // 2. Fake Checkerboard Detector
  const cb = detectFakeCheckerboard(img);
  if (cb.detected) {
    checks.fail('fake_checkerboard', `Detected baked-in fake checkerboard in ${cb.checkerCorners}/4 corners (score=${cb.score})`);
  } else {
    checks.pass('fake_checkerboard', `No fake transparency grid detected (score=${cb.score})`);
  }

  // 3. Cutout-specific gates (transparency, edge clipping, alpha halo, visual fill)
  const tf = measureTransparencyAndFill(img);
  if (expectCutout) {
    if (!tf.hasTransparency) {
      checks.fail('transparency', `Cutout type '${type}' has no alpha transparency (${(tf.transparentShare * 100).toFixed(1)}% transparent). Run art process --key auto.`);
    } else {
      checks.pass('transparency', `Clean alpha channel (${(tf.transparentShare * 100).toFixed(1)}% transparent backdrop)`);

      const clip = detectEdgeClipping(img, 2);
      // Characters/props with bottom-pivot may legitimately touch very close to bottom if fill~0.95, still check
      const realClip = clip.clippedSides;
      if (realClip.length > 0) {
        checks.fail('edge_clipping', `Foreground touches outer canvas edge on [${realClip.join(', ')}] — likely cropped! Add margin or regenerate.`);
      } else {
        checks.pass('edge_clipping', '0 outer-edge crop collisions');
      }

      const flatCut = detectFlatEdgeTruncation(img);
      if (flatCut.truncated) {
        checks.fail('flat_edge_truncation', `Razor-flat interior crop detected on [${flatCut.sides.join(', ')}] (topFrac=${flatCut.details.topFrac}, flat=${flatCut.details.topFlatness}, bright=${flatCut.details.topBright}) — source cell was sliced before padding! Regenerate or outpaint.`);
      } else {
        checks.pass('flat_edge_truncation', 'No flat sliced edges on cutout silhouette');
      }

      if (type === 'portrait') {
        const av = measureCircularAvatarFit(img);
        if (!av.ok) {
          checks.warn('circular_avatar_fit', `Portrait optical center shifted (dx=${av.dx}, dy=${av.dy}) or ${(av.outsideShare * 100).toFixed(1)}% spills outside circular medallion mask — re-center face/bust for circular avatar frames`);
        } else {
          checks.pass('circular_avatar_fit', `Optically balanced for circular medallions (dx=${av.dx}, dy=${av.dy}, outside=${(av.outsideShare * 100).toFixed(1)}%)`);
        }
      }

      const halo = measureAlphaHalo(img);
      if (halo.maxSpillShare > 0.08) {
        checks.fail('alpha_halo', `Residual chroma spill on ${(halo.maxSpillShare * 100).toFixed(1)}% of boundary pixels (> 8% FAIL). Re-run art process --despill.`);
      } else if (halo.maxSpillShare > 0.03 || halo.whiteHaloShare > 0.12) {
        checks.warn('alpha_halo', `Minor edge fringe (chroma ${(halo.maxSpillShare * 100).toFixed(1)}%, white ${(halo.whiteHaloShare * 100).toFixed(1)}%)`);
      } else {
        checks.pass('alpha_halo', `Clean cutout edges (chroma spill ${(halo.maxSpillShare * 100).toFixed(1)}%, white ${(halo.whiteHaloShare * 100).toFixed(1)}%)`);
      }

      const [minFill, maxFill] = spec.fillRange;
      if (tf.maxDimFill < minFill - 0.12 || tf.maxDimFill > maxFill + 0.06) {
        checks.fail('fill_ratio', `Max-dim visual fill ${(tf.maxDimFill * 100).toFixed(0)}% outside [${Math.round(minFill * 100)}..${Math.round(maxFill * 100)}]% for ${type}`);
      } else if (tf.maxDimFill < minFill || tf.maxDimFill > maxFill) {
        checks.warn('fill_ratio', `Max-dim visual fill ${(tf.maxDimFill * 100).toFixed(0)}% slightly outside ideal [${Math.round(minFill * 100)}..${Math.round(maxFill * 100)}]%`);
      } else {
        checks.pass('fill_ratio', `Visual fill ${(tf.maxDimFill * 100).toFixed(0)}% within [${Math.round(minFill * 100)}..${Math.round(maxFill * 100)}]%`);
      }
    }
  } else {
    if (tf.transparentShare > 0.05) {
      checks.warn('full_bleed', `Full-bleed asset '${type}' has ${(tf.transparentShare * 100).toFixed(1)}% transparent pixels`);
    } else {
      checks.pass('full_bleed', `Opaque full-bleed frame (${img.width}x${img.height})`);
    }
  }

  // 4. Small-size readability
  const readPx = spec.readabilityPx ?? 48;
  const rd = measureSmallReadability(img, readPx);
  if (!rd.readable) {
    checks.warn('readability', `Low value contrast at ${readPx}px (dynamicRange=${rd.dynamicRange.toFixed(2)}, opaque=${rd.opaquePixelsAtTarget})`);
  } else {
    checks.pass('readability', `Readable at ${readPx}px (value range ${rd.dynamicRange.toFixed(2)}, edge contrast ${rd.meanEdge.toFixed(2)})`);
  }

  // 5. Palette drift vs profile anchors
  const palette = extractPalette(img, 6);
  if (paletteAnchors.length > 0 && palette.length > 0) {
    const drift = measurePaletteDrift(palette, paletteAnchors);
    if (drift.weightedDe > 36) {
      checks.fail('palette_drift', `Heavy palette drift vs art-profile (weighted ΔE00=${drift.weightedDe.toFixed(1)} > 36, outlier=${drift.worstHex})`);
    } else if (drift.weightedDe > 25) {
      checks.warn('palette_drift', `Moderate palette drift vs art-profile (weighted ΔE00=${drift.weightedDe.toFixed(1)}, outlier=${drift.worstHex})`);
    } else {
      checks.pass('palette_drift', `Palette coherent with art-profile (weighted ΔE00=${drift.weightedDe.toFixed(1)}, top=${palette.slice(0, 3).map((s) => s.hex).join(',')})`);
    }
  }

  // 6. Seamless tile seam check
  if (type === 'tile' || opts.tile) {
    const seam = measureTileSeam(img);
    if (seam.worstSeam > 18 && seam.seamRatio > 2.4) {
      checks.fail('tile_seam', `Visible tile seam (L/R ΔE=${seam.lrMean.toFixed(1)}, T/B ΔE=${seam.tbMean.toFixed(1)}, ratio=${seam.seamRatio.toFixed(2)}x interior)`);
    } else if (seam.worstSeam > 11 && seam.seamRatio > 1.7) {
      checks.warn('tile_seam', `Mild tile seam (L/R ΔE=${seam.lrMean.toFixed(1)}, T/B ΔE=${seam.tbMean.toFixed(1)}, ratio=${seam.seamRatio.toFixed(2)}x)`);
    } else {
      checks.pass('tile_seam', `Seamless edges (L/R ΔE=${seam.lrMean.toFixed(1)}, T/B ΔE=${seam.tbMean.toFixed(1)}, ratio=${seam.seamRatio.toFixed(2)}x)`);
    }
  }

  // 7. Authentic low-bit pixel art gate (only warn unless strict; crisp hand-pixeled sprites may legitimately have >14 colors after clean area resize without destructive Bayer waffle)
  if (opts.pixelGrid > 0 || opts.maxColors > 0) {
    const limit = opts.maxColors > 0 ? Math.max(opts.maxColors + 4, Math.round(opts.maxColors * 1.4)) : 48;
    const pa = measurePixelAuthenticity(img, { maxColors: limit });
    if (pa.softAlphaShare > 0.08) {
      checks.fail(
        'pixel_authenticity',
        `Blurry semi-alpha edges detected (soft-AA ${(pa.softAlphaShare * 100).toFixed(1)}% > 8%). Clean alpha threshold before shipping.`,
      );
    } else if (pa.uniqueColors > limit) {
      checks.warn(
        'pixel_authenticity',
        `${pa.uniqueColors} unique colors (> ${limit}, soft-AA ${(pa.softAlphaShare * 100).toFixed(1)}%). Fine for crisp anti-aliased pixel art; quantize ONLY if smooth AI gradients look plastic (never crush crisp art with Bayer waffle).`,
      );
    } else {
      checks.pass(
        'pixel_authenticity',
        `Authentic low-bit pixel art (${pa.uniqueColors} unique colors <= ${limit}, crisp hard alpha ${(pa.softAlphaShare * 100).toFixed(1)}% soft)`,
      );
    }
  }

  return { palette, tf, rd };
}
