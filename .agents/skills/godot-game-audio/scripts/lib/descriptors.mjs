// Numeric descriptors of a sound: what the agent uses instead of ears. Every number is computed here
// from samples; nothing is guessed from names or tags.
import { measureLoudness } from './loudness.mjs';
import { butter4, cascade, stft, toDb } from './dsp.mjs';
import { monoMix } from './wav.mjs';

const SILENCE_DB = -60; // dBFS envelope threshold for head/tail silence

// RMS envelope in dBFS with `win` seconds windows and `hop` seconds hop over the mono mix.
export function envelope(mono, fs, win = 0.005, hop = 0.0025) {
  const w = Math.max(1, Math.round(win * fs)), h = Math.max(1, Math.round(hop * fs));
  const out = [];
  for (let s = 0; s < mono.length; s += h) {
    let acc = 0, n = 0;
    for (let i = s; i < Math.min(mono.length, s + w); i++) { acc += mono[i] * mono[i]; n++; }
    out.push(n ? 10 * Math.log10(acc / n + 1e-20) : -200);
  }
  return { db: out, hop: h / fs };
}

export function describe(audio, { loop = false, phoneHz = 300 } = {}) {
  const { sampleRate: fs, channels } = audio;
  const n = channels[0].length;
  const dur = n / fs;
  const mono = monoMix(audio);
  const meas = measureLoudness(audio);

  // --- envelope features
  const env = envelope(mono, fs);
  const peakIdx = env.db.reduce((bi, v, i, a) => (v > a[bi] ? i : bi), 0);
  const envPeak = env.db[peakIdx];
  const lin = env.db.map((d) => Math.pow(10, d / 20));
  const pk = lin[peakIdx];
  let a10 = 0; while (a10 < peakIdx && lin[a10] < 0.1 * pk) a10++;
  let a90 = a10; while (a90 < peakIdx && lin[a90] < 0.9 * pk) a90++;
  const attack = (a90 - a10) * env.hop;
  let tailEnd = env.db.length - 1; while (tailEnd > peakIdx && env.db[tailEnd] < envPeak - 40) tailEnd--;
  const tail = (tailEnd - peakIdx) * env.hop;
  let head = 0; while (head < env.db.length && env.db[head] < SILENCE_DB) head++;
  let back = env.db.length - 1; while (back > 0 && env.db[back] < SILENCE_DB) back--;
  const headSilence = Math.min(dur, head * env.hop);
  const tailSilence = back < head ? dur : Math.max(0, dur - (back + 1) * env.hop);

  // --- spectrum: centroid, lowShare (<250 Hz), harshShare (2.2-6 kHz), and narrowband screech prominence (1.5-6 kHz)
  const size = n >= 4096 ? 2048 : n >= 1024 ? 1024 : 512;
  const sp = stft(mono, { size, hop: size / 2, maxFrames: 1500 });
  let wsum = 0, csum = 0, low = 0, harsh = 0, tot = 0;
  const binHz = fs / size;
  const frameScreeches = [];
  for (const p of sp.frames) {
    let e = 0, c = 0;
    let maxAll = 0, maxScreech = 0;
    const screechBins = [];
    for (let k = 1; k < p.length; k++) {
      const f = k * binHz;
      e += p[k];
      c += p[k] * f;
      if (p[k] > maxAll) maxAll = p[k];
      if (f < 250) low += p[k];
      if (f >= 2200 && f <= 6000) harsh += p[k];
      if (f >= 1500 && f <= 6000) {
        screechBins.push(p[k]);
        if (p[k] > maxScreech) maxScreech = p[k];
      }
    }
    tot += e;
    if (e > 0) {
      csum += c; wsum += e;
      // Only score screech when the 1.5-6 kHz peak is actually audible (>= -22 dB below the frame's strongest bin)
      if (screechBins.length >= 8 && maxScreech > maxAll * 0.0063) {
        screechBins.sort((a, b) => a - b);
        const med = screechBins[Math.floor(screechBins.length * 0.5)] || 1e-20;
        const floor = Math.max(med, maxAll * 1e-5);
        frameScreeches.push(10 * Math.log10(maxScreech / floor));
      } else {
        frameScreeches.push(0);
      }
    }
  }
  const centroid = wsum > 0 ? csum / wsum : 0;
  const lowShare = tot > 0 ? low / tot : 0;
  const harshShare = tot > 0 ? harsh / tot : 0;
  frameScreeches.sort((a, b) => a - b);
  const screechDb = frameScreeches.length ? frameScreeches[Math.floor(frameScreeches.length * 0.85)] : 0;

  // --- steady-loop amplitude modulation / pumping (100 ms RMS windows, P95 - P10)
  let loopModDb = 0;
  if (dur >= 0.45) {
    const win = Math.max(1, Math.round(0.1 * fs));
    const hop = Math.max(1, Math.round(0.05 * fs));
    const wdb = [];
    for (let s = 0; s + win <= n; s += hop) {
      let acc = 0;
      for (let i = s; i < s + win; i++) acc += mono[i] * mono[i];
      const db = 10 * Math.log10(acc / win + 1e-20);
      if (db > -60) wdb.push(db);
    }
    if (wdb.length >= 4) {
      wdb.sort((a, b) => a - b);
      loopModDb = wdb[Math.floor((wdb.length - 1) * 0.95)] - wdb[Math.floor((wdb.length - 1) * 0.10)];
    }
  }

  // --- phone test: 300 Hz high-pass (4th-order Butterworth) on the mono sum, played on one speaker
  const hp = cascade(Float64Array.from(mono), butter4('hp', fs, phoneHz));
  const phoneMeas = measureLoudness({ sampleRate: fs, channels: [Float32Array.from(hp)] }, { truePeak: false, lra: false });
  const monoMeas = channels.length > 1 ? measureLoudness({ sampleRate: fs, channels: [mono] }, { truePeak: false, lra: false }) : meas;
  const ref = dur < 3 ? 'momentaryMax' : 'integrated';
  const phoneDrop = Number.isFinite(meas[ref]) && Number.isFinite(phoneMeas[ref]) ? meas[ref] - phoneMeas[ref] : (Number.isFinite(meas[ref]) ? 99 : 0);
  const monoDrop = channels.length > 1 && Number.isFinite(meas[ref]) ? meas[ref] - monoMeas[ref] : 0;

  // --- stereo correlation (Pearson) of L and R
  let corr = 1;
  if (channels.length > 1) {
    const [L, R] = channels;
    let sl = 0, sr = 0, slr = 0;
    for (let i = 0; i < n; i++) { sl += L[i] * L[i]; sr += R[i] * R[i]; slr += L[i] * R[i]; }
    corr = sl > 0 && sr > 0 ? slr / Math.sqrt(sl * sr) : 1;
  }

  // --- clipping: runs of >= 2 consecutive samples at full scale (|x| >= 0.9999), or any > 1.0
  let clipped = 0, over = 0;
  for (const ch of channels) {
    let run = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i]);
      if (a > 1.0) over++;
      if (a >= 0.9999) { run++; if (run === 2) clipped += 2; else if (run > 2) clipped++; } else run = 0;
    }
  }
  // --- DC offset
  const dc = Math.max(...channels.map((ch) => Math.abs(ch.reduce((a, b) => a + b, 0) / Math.max(1, n))));

  // --- loop seam (end -> start). A click is a jump the signal itself never makes: the second
  // difference across the seam is compared with the 99.9th percentile of the file's own second
  // differences (works for tones and for noise alike). Plus the level of the last vs first 50 ms.
  let seam = null;
  if ((loop || audio.loops?.length) && n > 16) {
    const lp = audio.loops?.[0];
    const s0 = lp ? lp.start : 0, s1 = lp ? Math.min(n - 1, lp.end) : n - 1;
    let ratio = 0, jump = 0;
    const peakAbs = Math.max(1e-9, ...channels.map((ch) => ch.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
    for (const ch of channels) {
      const step = Math.max(1, Math.floor((s1 - s0) / 400000));
      const d2 = [];
      for (let i = s0 + 1; i < s1; i += step) d2.push(Math.abs(ch[i + 1] - 2 * ch[i] + ch[i - 1]));
      d2.sort((a, b) => a - b);
      const p999 = Math.max(1e-6 * peakAbs, d2[Math.floor(0.999 * (d2.length - 1))] ?? 0);
      const seamD2 = Math.max(Math.abs(ch[s1 - 1] - 2 * ch[s1] + ch[s0]), Math.abs(ch[s1] - 2 * ch[s0] + ch[s0 + 1]));
      ratio = Math.max(ratio, seamD2 / p999);
      jump = Math.max(jump, Math.abs(ch[s1] - ch[s0]) / peakAbs);
    }
    const w = Math.min(Math.round(0.05 * fs), Math.floor((s1 - s0) / 4));
    const rms = (a, b) => { let acc = 0; for (let i = a; i < b; i++) acc += mono[i] * mono[i]; return Math.max(-90, 10 * Math.log10(acc / Math.max(1, b - a) + 1e-20)); };
    seam = {
      clickRatio: ratio, // <= 1: the seam is as smooth as the material; > 2: audible click likely
      jump, // end->start sample step relative to peak (informative only)
      levelDiffDb: Math.abs(rms(s1 - w, s1) - rms(s0, s0 + w)),
      start: s0, end: s1,
    };
  }

  return {
    duration: dur, sampleRate: fs, channels: channels.length, frames: n, bits: audio.bits ?? null,
    samplePeakDb: meas.samplePeakDb, truePeakDb: meas.truePeakDb,
    integrated: meas.integrated, momentaryMax: meas.momentaryMax, shortTermMax: meas.shortTermMax, lra: meas.lra,
    dualMono: meas.dualMono,
    attack, tail, headSilence, tailSilence,
    centroid, lowShare, harshShare, screechDb, loopModDb,
    phoneDrop, phoneLoudness: phoneMeas[ref], monoDrop, correlation: corr,
    clipped, overFullScale: over, dc, seam,
    envPeakDb: envPeak,
  };
}

// One line for CLI output.
export function summary(d) {
  const f = (v, k = 1) => (Number.isFinite(v) ? v.toFixed(k) : '-inf');
  const parts = [
    `${d.duration < 1 ? Math.round(d.duration * 1000) + 'ms' : d.duration.toFixed(2) + 's'} ${d.channels === 1 ? 'mono' : 'stereo'} ${(d.sampleRate / 1000).toFixed(1)}k`,
    `M ${f(d.momentaryMax)} I ${f(d.integrated)} LUFS`,
    `TP ${f(d.truePeakDb)} dBTP`,
    `atk ${Math.round(d.attack * 1000)}ms tail ${Math.round(d.tail * 1000)}ms`,
    `head ${Math.round(d.headSilence * 1000)}ms`,
    `centroid ${Math.round(d.centroid)}Hz`,
    `<250Hz ${Math.round(d.lowShare * 100)}%`,
    `phone -${f(d.phoneDrop)}LU`,
  ];
  if (d.screechDb >= 15 || d.harshShare >= 0.35) parts.push(`harsh ${Math.round((d.harshShare ?? 0) * 100)}% screech +${f(d.screechDb)}dB`);
  if (d.channels > 1) parts.push(`corr ${d.correlation.toFixed(2)}`);
  if (d.clipped) parts.push(`CLIP ${d.clipped}`);
  if (d.seam) parts.push(`seam click x${d.seam.clickRatio.toFixed(1)} lvl ${d.seam.levelDiffDb.toFixed(1)}dB`);
  return parts.join(' · ');
}
export { toDb };

// Click test at a known position of a rendered signal (e.g. where Godot wrapped a loop, or switched
// music clips): the largest second difference within +-2 samples of `index`, relative to the 99.9th
// percentile of the whole render. <= 1.5 smooth; > 3 audible click likely.
export function clickAt(audio, index) {
  let ratio = 0;
  for (const ch of audio.channels) {
    const n = ch.length;
    if (index < 3 || index > n - 4) continue;
    const step = Math.max(1, Math.floor(n / 400000));
    const d2 = [];
    for (let i = 1; i < n - 1; i += step) d2.push(Math.abs(ch[i + 1] - 2 * ch[i] + ch[i - 1]));
    d2.sort((a, b) => a - b);
    const p = Math.max(1e-7, d2[Math.floor(0.999 * (d2.length - 1))] ?? 0);
    let m = 0;
    for (let i = index - 2; i <= index + 2; i++) m = Math.max(m, Math.abs(ch[i + 1] - 2 * ch[i] + ch[i - 1]));
    ratio = Math.max(ratio, m / p);
  }
  return ratio;
}

// Delay (samples) of `b` relative to `a` by cross-correlation of the mono mixes over the first `len`
// samples, searching 0..maxLag.
export function lagOf(a, b, { len = 22050, maxLag = 2000 } = {}) {
  const x = monoMix(a), y = monoMix(b);
  let best = 0, bestV = -Infinity;
  for (let lag = 0; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i < len && i + lag < y.length && i < x.length; i++) s += x[i] * y[i + lag];
    if (s > bestV) { bestV = s; best = lag; }
  }
  return best;
}
