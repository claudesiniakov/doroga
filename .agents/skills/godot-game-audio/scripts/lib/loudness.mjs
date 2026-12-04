// Loudness per ITU-R BS.1770-5 / EBU R128 (Tech 3341 meter semantics, Tech 3342 LRA).
//   - K-weighting recomputed for the file's sample rate (dsp.kWeighting)
//   - mean square per channel over 400 ms blocks with 75% overlap (100 ms hop)
//   - L = -0.691 + 10 log10(sum G_i z_i), G = 1 for L/R/C (no surround handling: games here are mono/stereo)
//   - integrated: absolute gate -70 LUFS, relative gate -10 LU
//   - momentary = 400 ms blocks, short-term = 3 s windows, both max over the file
//   - LRA: short-term values, abs gate -70, rel gate -20 LU, 95th - 10th percentile
//   - true peak: 4x oversampling below 96 kHz (dsp.truePeakLinear)
// Mono files are measured as DUAL MONO by default: Godot plays a mono stream on both L and R at full
// level, so in the game it is 3.01 LU louder than a single-channel BS.1770 reading. Pass
// { dualMono: false } for the strict single-channel number.
// Clips shorter than 400 ms are zero-padded to one block (the sound heard in silence).
import { kWeighting, cascade, truePeakLinear, toDb } from './dsp.mjs';

const LUFS = (sumPow) => (sumPow > 0 ? -0.691 + 10 * Math.log10(sumPow) : -Infinity);

export function measureLoudness({ sampleRate: fs, channels }, { dualMono = true, truePeak = true, lra = true } = {}) {
  const stages = kWeighting(fs);
  const nch = channels.length;
  const weight = nch === 1 && dualMono ? 2 : 1;
  const n = channels[0].length;
  const hop = Math.round(0.1 * fs);
  const nSeg = Math.max(4, Math.ceil(n / hop)); // pad to at least one 400 ms block
  // Per 100 ms segment: weighted sum over channels of the sum of squares of K-weighted samples.
  const seg = new Float64Array(nSeg);
  for (const ch of channels) {
    const y = cascade(Float64Array.from(ch), stages);
    for (let i = 0; i < n; i++) seg[Math.floor(i / hop)] += weight * y[i] * y[i];
  }
  // A trailing partial segment only counts when the file ends there (no data afterwards): fine for
  // blocks fully inside the file; blocks are 4 segments = 400 ms.
  const blockLen = 4 * hop;
  const blocks = [];
  for (let s = 0; s + 4 <= nSeg; s++) {
    const p = (seg[s] + seg[s + 1] + seg[s + 2] + seg[s + 3]) / blockLen;
    blocks.push(p);
  }
  const blockL = blocks.map(LUFS);
  // integrated
  const absGated = blocks.filter((p, i) => blockL[i] > -70);
  let integrated = -Infinity;
  if (absGated.length) {
    const rel = LUFS(absGated.reduce((a, b) => a + b, 0) / absGated.length) - 10;
    const relGated = blocks.filter((p, i) => blockL[i] > -70 && blockL[i] > rel);
    if (relGated.length) integrated = LUFS(relGated.reduce((a, b) => a + b, 0) / relGated.length);
  }
  const momentaryMax = blockL.length ? Math.max(...blockL) : -Infinity;
  // short-term (3 s = 30 segments); shorter files: one window over the padded 3 s
  const stWin = 30;
  const shortTerm = [];
  if (nSeg <= stWin) {
    shortTerm.push(LUFS(seg.reduce((a, b) => a + b, 0) / (stWin * hop)));
  } else {
    let acc = 0;
    for (let i = 0; i < stWin; i++) acc += seg[i];
    shortTerm.push(LUFS(acc / (stWin * hop)));
    for (let s = stWin; s < nSeg; s++) { acc += seg[s] - seg[s - stWin]; shortTerm.push(LUFS(acc / (stWin * hop))); }
  }
  const shortTermMax = Math.max(...shortTerm);
  let range = null;
  if (lra && n / fs >= 6) {
    const st = shortTerm.filter((l) => l > -70);
    if (st.length) {
      const meanPow = st.map((l) => Math.pow(10, (l + 0.691) / 10)).reduce((a, b) => a + b, 0) / st.length;
      const gate = LUFS(meanPow) - 20;
      const g = st.filter((l) => l > gate).sort((a, b) => a - b);
      if (g.length) range = g[Math.min(g.length - 1, Math.floor(0.95 * (g.length - 1) + 0.5))] - g[Math.floor(0.10 * (g.length - 1) + 0.5)];
    }
  }
  let samplePeak = 0;
  for (const ch of channels) for (let i = 0; i < n; i++) { const a = Math.abs(ch[i]); if (a > samplePeak) samplePeak = a; }
  const tp = truePeak ? Math.max(...channels.map((c) => truePeakLinear(c, fs))) : samplePeak;
  return {
    integrated, momentaryMax, shortTermMax, lra: range,
    samplePeakDb: toDb(samplePeak), truePeakDb: toDb(tp),
    blocks: blockL, shortTerm, hopSec: hop / fs, dualMono: nch === 1 && dualMono,
  };
}

// The loudness number a category is normalised by: one-shots by their loudest 400 ms
// (momentary max), sustained material (music, ambience, voice lines) by integrated loudness.
export function levelFor(meas, measure = 'integrated') {
  if (measure === 'momentary_max') return meas.momentaryMax;
  if (measure === 'short_term_max') return meas.shortTermMax;
  return Number.isFinite(meas.integrated) ? meas.integrated : meas.momentaryMax;
}
