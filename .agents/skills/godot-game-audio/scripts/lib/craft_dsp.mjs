// Pure-Node DSP Sound Crafter: EQ, trim, fade, pitch shift, warm soft-clip, subtle room reverb,
// multi-layer compositing, and automatic organic variation generation.
import { biquad, rbj, truePeakLinear } from './dsp.mjs';
import { toStereoRate, pitchShift, REEL_RATE } from './reel.mjs';
import { clamp } from './util.mjs';

// Full RBJ Audio EQ Cookbook biquads (peaking, lowshelf, highshelf, bandpass, hp, lp).
export function eqBiquad(type, fs, f0, gainDb = 0, Q = 1.0) {
  const f = clamp(f0, 20, fs * 0.45);
  if (type === 'hp' || type === 'lp') return rbj(type, fs, f, Q);
  const w0 = (2 * Math.PI * f) / fs;
  const c = Math.cos(w0);
  const s = Math.sin(w0);
  const A = Math.pow(10, gainDb / 40);
  const al = s / (2 * Math.max(0.1, Q));

  if (type === 'bp') {
    const a0 = 1 + al;
    return { b: [al / a0, 0, -al / a0], a: [1, (-2 * c) / a0, (1 - al) / a0] };
  }
  if (type === 'peaking') {
    const a0 = 1 + al / A;
    return {
      b: [(1 + al * A) / a0, (-2 * c) / a0, (1 - al * A) / a0],
      a: [1, (-2 * c) / a0, (1 - al / A) / a0],
    };
  }
  if (type === 'lowshelf') {
    const sq = 2 * Math.sqrt(A) * al;
    const a0 = (A + 1) + (A - 1) * c + sq;
    return {
      b: [
        (A * ((A + 1) - (A - 1) * c + sq)) / a0,
        (2 * A * ((A - 1) - (A + 1) * c)) / a0,
        (A * ((A + 1) - (A - 1) * c - sq)) / a0,
      ],
      a: [1, (-2 * ((A - 1) + (A + 1) * c)) / a0, ((A + 1) + (A - 1) * c - sq) / a0],
    };
  }
  if (type === 'highshelf') {
    const sq = 2 * Math.sqrt(A) * al;
    const a0 = (A + 1) - (A - 1) * c + sq;
    return {
      b: [
        (A * ((A + 1) + (A - 1) * c + sq)) / a0,
        (-2 * A * ((A - 1) + (A + 1) * c)) / a0,
        (A * ((A + 1) + (A - 1) * c - sq)) / a0,
      ],
      a: [1, (2 * ((A - 1) - (A + 1) * c)) / a0, ((A + 1) - (A - 1) * c - sq) / a0],
    };
  }
  throw new Error(`unknown EQ type: ${type}`);
}

function applyFilter(audio, coef) {
  return {
    sampleRate: audio.sampleRate,
    channels: audio.channels.map((ch) => Float32Array.from(biquad(Float64Array.from(ch), coef))),
  };
}

// Trim leading silence below threshDb (keeping 2 ms pre-roll fade-in to avoid clicks).
export function trimHead(audio, threshDb = -52) {
  const thresh = Math.pow(10, threshDb / 20);
  const n = audio.channels[0].length;
  let first = 0;
  for (; first < n; first++) {
    let mx = 0;
    for (const ch of audio.channels) mx = Math.max(mx, Math.abs(ch[first]));
    if (mx >= thresh) break;
  }
  const pre = Math.round(0.002 * audio.sampleRate);
  const start = Math.max(0, first - pre);
  if (start === 0) return audio;
  const channels = audio.channels.map((ch) => {
    const out = Float32Array.from(ch.subarray(start));
    const fade = Math.min(pre, out.length);
    for (let i = 0; i < fade; i++) out[i] *= i / fade;
    return out;
  });
  return { sampleRate: audio.sampleRate, channels };
}

export function trimMaxDuration(audio, maxSec, fadeOutMs = 35) {
  const maxFrames = Math.round(maxSec * audio.sampleRate);
  if (!maxFrames || audio.channels[0].length <= maxFrames) return audio;
  const fade = Math.min(Math.round((fadeOutMs / 1000) * audio.sampleRate), Math.floor(maxFrames * 0.4));
  const channels = audio.channels.map((ch) => {
    const out = Float32Array.from(ch.subarray(0, maxFrames));
    for (let i = 0; i < fade; i++) {
      const idx = maxFrames - fade + i;
      out[idx] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / fade));
    }
    return out;
  });
  return { sampleRate: audio.sampleRate, channels };
}

export function applyFades(audio, fadeInMs = 0, fadeOutMs = 0) {
  const fi = Math.round((fadeInMs / 1000) * audio.sampleRate);
  const fo = Math.round((fadeOutMs / 1000) * audio.sampleRate);
  const n = audio.channels[0].length;
  const channels = audio.channels.map((ch) => {
    const out = Float32Array.from(ch);
    const a = Math.min(fi, Math.floor(n * 0.45));
    const b = Math.min(fo, Math.floor(n * 0.45));
    for (let i = 0; i < a; i++) out[i] *= i / a;
    for (let i = 0; i < b; i++) out[n - b + i] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / b));
    return out;
  });
  return { sampleRate: audio.sampleRate, channels };
}

export function applyGain(audio, gainDb) {
  if (!gainDb) return audio;
  const g = Math.pow(10, gainDb / 20);
  return { sampleRate: audio.sampleRate, channels: audio.channels.map((ch) => ch.map((v) => v * g)) };
}

export function applySoftClip(audio, driveDb = 4) {
  const drive = Math.pow(10, clamp(driveDb, 0.5, 18) / 20);
  const norm = Math.tanh(drive);
  return {
    sampleRate: audio.sampleRate,
    channels: audio.channels.map((ch) => ch.map((v) => Math.tanh(v * drive) / norm)),
  };
}

// Lightweight stereo Schroeder reverb (4 parallel damped combs + 2 series allpasses) for cohesive room glue.
export function applyReverb(audio, { room = 0.35, mix = 0.16 } = {}) {
  const st = toStereoRate(audio, audio.sampleRate);
  const fs = st.sampleRate;
  const scale = fs / 44100;
  const tailFrames = Math.round(clamp(room, 0.1, 0.9) * 1.1 * fs);
  const total = st.channels[0].length + tailFrames;
  const fb = clamp(0.45 + room * 0.4, 0.4, 0.86);
  const damp = 0.35;

  const processCh = (src, offset) => {
    const combDelays = [1116, 1188, 1277, 1356].map((d) => Math.round((d + offset) * scale));
    const apDelays = [225, 556].map((d) => Math.round((d + offset) * scale));
    const wet = new Float32Array(total);
    for (const d of combDelays) {
      const buf = new Float32Array(d);
      let idx = 0, lp = 0;
      for (let i = 0; i < total; i++) {
        const x = i < src.length ? src[i] : 0;
        const y = buf[idx];
        lp = y * (1 - damp) + lp * damp;
        buf[idx] = x + lp * fb;
        idx = (idx + 1) % d;
        wet[i] += y * 0.25;
      }
    }
    let sig = wet;
    for (const d of apDelays) {
      const buf = new Float32Array(d);
      const next = new Float32Array(total);
      let idx = 0;
      for (let i = 0; i < total; i++) {
        const b = buf[idx];
        const v = sig[i] + b * 0.5;
        buf[idx] = v;
        next[i] = b - v * 0.5;
        idx = (idx + 1) % d;
      }
      sig = next;
    }
    const out = new Float32Array(total);
    const dryG = 1 - clamp(mix, 0, 0.8);
    const wetG = clamp(mix, 0, 0.8);
    for (let i = 0; i < total; i++) out[i] = (i < src.length ? src[i] : 0) * dryG + sig[i] * wetG;
    return out;
  };

  return { sampleRate: fs, channels: [processCh(st.channels[0], 0), processCh(st.channels[1], 23)] };
}

// Parse "--eq 2000:+3:1.2" or array of { type, freq, gainDb, Q }.
export function parseEqSpec(spec) {
  if (!spec) return [];
  const list = Array.isArray(spec) ? spec : String(spec).split(',').map((s) => s.trim()).filter(Boolean);
  return list.map((item) => {
    if (typeof item === 'object') return item;
    const parts = String(item).split(':');
    if (parts.length === 2) return { type: 'peaking', freq: Number(parts[0]), gainDb: Number(parts[1]), Q: 1.0 };
    if (parts.length === 3) return { type: 'peaking', freq: Number(parts[0]), gainDb: Number(parts[1]), Q: Number(parts[2]) };
    if (parts.length >= 4) return { type: parts[0], freq: Number(parts[1]), gainDb: Number(parts[2]), Q: Number(parts[3]) };
    throw new Error(`invalid --eq format "${item}" (use freq:gainDb[:Q], e.g. 2400:+3:1.2)`);
  });
}

// Slice audio cleanly between startSec and endSec (seconds).
export function sliceAudio(audio, startSec = 0, endSec = null) {
  const fs = audio.sampleRate;
  const n = audio.channels[0].length;
  const s0 = Math.max(0, Math.min(n - 1, Math.round((startSec ?? 0) * fs)));
  const s1 = endSec != null && endSec > 0 ? Math.max(s0 + 1, Math.min(n, Math.round(endSec * fs))) : n;
  const channels = audio.channels.map((ch) => Float32Array.from(ch.subarray(s0, s1)));
  return { sampleRate: fs, channels };
}

// Equal-power overlap-add seamless loop crossfade: folds the last xfadeMs onto the first xfadeMs
// using cos/sin equal-power curves so energy stays constant and the loop wraps with zero click.
export function crossfadeLoop(audio, xfadeMs = 220) {
  const fs = audio.sampleRate;
  const n = audio.channels[0].length;
  const xf = Math.min(Math.round((xfadeMs / 1000) * fs), Math.floor(n * 0.35));
  if (xf < 32 || n - xf < 64) return audio;
  const outLen = n - xf;
  const channels = audio.channels.map((ch) => {
    const out = Float32Array.from(ch.subarray(0, outLen));
    for (let i = 0; i < xf; i++) {
      const theta = ((i + 0.5) / xf) * (Math.PI * 0.5);
      const fadeIn = Math.sin(theta);
      const fadeOut = Math.cos(theta);
      out[i] = ch[i] * fadeIn + ch[outLen + i] * fadeOut;
    }
    return out;
  });
  return { sampleRate: fs, channels };
}

// Process a single audio clip through a declarative DSP ops chain.
export function processClip(audio, ops = {}) {
  let a = { sampleRate: audio.sampleRate, channels: audio.channels.map((c) => Float32Array.from(c)) };
  if (ops.startSec != null || ops.endSec != null) a = sliceAudio(a, ops.startSec ?? 0, ops.endSec ?? null);
  if (ops.trim) a = trimHead(a, ops.trimThreshDb ?? -52);
  if (ops.pitchSt) a = pitchShift(a, ops.pitchSt);
  if (ops.hp) a = applyFilter(a, eqBiquad('hp', a.sampleRate, ops.hp, 0, 0.707));
  if (ops.lp) a = applyFilter(a, eqBiquad('lp', a.sampleRate, ops.lp, 0, 0.707));
  for (const band of parseEqSpec(ops.eq)) {
    if (!Number.isFinite(band.freq) || !Number.isFinite(band.gainDb)) continue;
    a = applyFilter(a, eqBiquad(band.type ?? 'peaking', a.sampleRate, band.freq, band.gainDb, band.Q ?? 1.0));
  }
  if (ops.maxDur) a = trimMaxDuration(a, ops.maxDur, ops.fadeOutMs ?? 35);
  if (ops.loopXfadeMs > 0) a = crossfadeLoop(a, ops.loopXfadeMs);
  if (ops.fadeInMs || ops.fadeOutMs) a = applyFades(a, ops.fadeInMs ?? 0, ops.fadeOutMs ?? 0);
  if (ops.softClip) a = applySoftClip(a, typeof ops.softClip === 'number' ? ops.softClip : 4);
  if (ops.reverbMix > 0) a = applyReverb(a, { room: ops.reverbRoom ?? 0.35, mix: ops.reverbMix });
  if (ops.gainDb) a = applyGain(a, ops.gainDb);
  return a;
}

// Mix multiple processed layers with millisecond offsets onto a common 44.1 kHz stereo bus.
export function compositeLayers(layers, masterOps = {}) {
  const fs = REEL_RATE;
  const rendered = [];
  let maxFrames = 0;

  for (const L of layers) {
    let st = toStereoRate(L.audio, fs);
    st = processClip(st, L.ops ?? {});
    const offsetFrames = Math.max(0, Math.round(((L.offsetMs ?? 0) / 1000) * fs));
    maxFrames = Math.max(maxFrames, offsetFrames + st.channels[0].length);
    rendered.push({ audio: st, offsetFrames });
  }
  if (!maxFrames) throw new Error('compositeLayers: empty result');
  const outL = new Float32Array(maxFrames);
  const outR = new Float32Array(maxFrames);
  for (const r of rendered) {
    const sL = r.audio.channels[0], sR = r.audio.channels[1] ?? r.audio.channels[0];
    for (let i = 0; i < sL.length; i++) {
      outL[r.offsetFrames + i] += sL[i];
      outR[r.offsetFrames + i] += sR[i];
    }
  }
  let mixed = { sampleRate: fs, channels: [outL, outR] };
  mixed = processClip(mixed, masterOps);

  // Safety ceiling at -1.2 dBTP so crafted sounds never clip.
  let tp = 0;
  for (const ch of mixed.channels) tp = Math.max(tp, truePeakLinear(ch, mixed.sampleRate));
  const ceil = Math.pow(10, -1.2 / 20);
  if (tp > ceil) {
    const g = ceil / tp;
    mixed = { sampleRate: mixed.sampleRate, channels: mixed.channels.map((ch) => ch.map((v) => v * g)) };
  }
  return mixed;
}

// Generate N organic variations of a crafted sound (micro pitch + subtle high-shelf tilt).
export function craftVariations(baseAudio, count = 3, { pitchSt = 0.85, toneDb = 1.8, seed = 1 } = {}) {
  const out = [baseAudio];
  let a = (seed >>> 0) || 1;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let k = 1; k < count; k++) {
    const st = (rand() * 2 - 1) * pitchSt;
    const tilt = (rand() * 2 - 1) * toneDb;
    let v = pitchShift(baseAudio, st);
    v = applyFilter(v, eqBiquad('highshelf', v.sampleRate, 2600, tilt, 0.707));
    out.push(v);
  }
  return out;
}
