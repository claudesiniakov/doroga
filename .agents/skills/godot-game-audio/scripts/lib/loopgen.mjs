// Placeholder music: seamless chiptune loops (drums, bass, lead, pad) at an exact bar length. Used to
// prototype adaptive music before real tracks exist and as test material for interactive/synchronized
// streams. Rendered circularly: a note tail that runs past the loop end is added at the start, so the
// seam is continuous by construction. Output is ours (CC0). It is a sketch, not a soundtrack: tell the
// owner it is a placeholder.
import { rng } from './sfxr.mjs';

export const MOODS = {
  explore: { bpm: 100, scale: [0, 3, 5, 7, 10], prog: [0, 8, 3, 10], kick: [0, 2], snare: [1, 3], hat: 2, bassDiv: 2, leadDiv: 2, leadDensity: 0.55, pad: true, drive: 0 },
  combat: { bpm: 140, scale: [0, 3, 5, 7, 10], prog: [0, 0, 8, 10], kick: [0, 1, 2, 3], snare: [1, 3], hat: 4, bassDiv: 2, leadDiv: 4, leadDensity: 0.7, pad: false, drive: 0.3 },
  boss: { bpm: 150, scale: [0, 1, 3, 6, 7], prog: [0, 1, 0, 6], kick: [0, 0.5, 1, 2, 2.5, 3], snare: [1, 3], hat: 4, bassDiv: 4, leadDiv: 4, leadDensity: 0.8, pad: false, drive: 0.6 },
  menu: { bpm: 90, scale: [0, 2, 4, 7, 9], prog: [0, 5, 9, 7], kick: [0], snare: [2], hat: 2, bassDiv: 1, leadDiv: 2, leadDensity: 0.45, pad: true, drive: 0 },
};
export const LAYERS = ['drums', 'bass', 'lead', 'pad'];

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function musicLoop({ mood = 'explore', bpm, bars = 4, beatsPerBar = 4, root = 57, layers = LAYERS, seed = 1, sampleRate = 44100, normalize = true } = {}) {
  const M = MOODS[mood] ?? MOODS.explore;
  bpm = bpm ?? M.bpm;
  const fs = sampleRate;
  const beatSec = 60 / bpm;
  const beats = bars * beatsPerBar;
  const N = Math.round(beats * beatSec * fs);
  const L = new Float64Array(N), R = new Float64Array(N);
  const R0 = rng(seed);
  const add = (t0, buf, pan = 0, gain = 1) => {
    const s0 = Math.round(t0 * fs);
    const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < buf.length; i++) { const k = (s0 + i) % N; L[k] += buf[i] * gl; R[k] += buf[i] * gr; }
  };
  const env = (n, a, d) => { const e = new Float64Array(n); const na = Math.max(1, Math.round(a * fs)); for (let i = 0; i < n; i++) e[i] = i < na ? i / na : Math.exp(-(i - na) / (d * fs)); return e; };
  const noise = (n, r) => Float64Array.from({ length: n }, () => r.frnd(2) - 1);
  const want = new Set(layers);

  if (want.has('drums')) {
    const rd = rng(seed + 11);
    for (let b = 0; b < bars; b++) {
      for (const k of M.kick) { // kick: sine sweep 120 -> 45 Hz
        const n = Math.round(0.25 * fs), e = env(n, 0.002, 0.09), buf = new Float64Array(n);
        let ph = 0; for (let i = 0; i < n; i++) { const f = 45 + 75 * Math.exp(-i / (0.03 * fs)); ph += 2 * Math.PI * f / fs; buf[i] = Math.sin(ph) * e[i]; }
        add((b * beatsPerBar + k) * beatSec, buf, 0, 0.6);
      }
      for (const s of M.snare) { // snare: noise + 190 Hz body
        const n = Math.round(0.2 * fs), e = env(n, 0.001, 0.05), nz = noise(n, rd), buf = new Float64Array(n);
        for (let i = 0; i < n; i++) buf[i] = (0.6 * (nz[i] - (i ? nz[i - 1] : 0)) * 0.6 + 0.4 * Math.sin(2 * Math.PI * 190 * i / fs)) * e[i];
        add((b * beatsPerBar + s) * beatSec, buf, 0.05, 0.55);
      }
      for (let h = 0; h < beatsPerBar * M.hat; h++) { // hat: differentiated noise, short
        const n = Math.round(0.06 * fs), e = env(n, 0.0005, 0.012), nz = noise(n, rd), buf = new Float64Array(n);
        for (let i = 1; i < n; i++) buf[i] = (nz[i] - nz[i - 1]) * 0.5 * e[i];
        add((b * beatsPerBar + h / M.hat) * beatSec, buf, 0.35, h % M.hat === 0 ? 0.35 : 0.22);
      }
    }
  }
  if (want.has('bass')) {
    for (let b = 0; b < bars; b++) {
      const chord = M.prog[b % M.prog.length];
      const steps = beatsPerBar * M.bassDiv;
      for (let s = 0; s < steps; s++) {
        const note = root - 24 + chord + (s % 4 === 2 && M.bassDiv > 1 ? 7 : 0);
        const dur = beatSec / M.bassDiv * 0.9, n = Math.round(dur * fs), e = env(n, 0.004, dur * 0.6), f = midiHz(note), buf = new Float64Array(n);
        for (let i = 0; i < n; i++) { const ph = (i * f / fs) % 1; let v = 4 * Math.abs(ph - 0.5) - 1; if (M.drive) v = Math.tanh(v * (1 + 4 * M.drive)) / Math.tanh(1 + 4 * M.drive); buf[i] = v * e[i]; }
        add((b * beatsPerBar + s / M.bassDiv) * beatSec, buf, -0.1, 0.36);
      }
    }
  }
  if (want.has('lead')) {
    let deg = 2;
    for (let b = 0; b < bars; b++) {
      const chord = M.prog[b % M.prog.length];
      const steps = beatsPerBar * M.leadDiv;
      for (let s = 0; s < steps; s++) {
        if (R0.next() > M.leadDensity) continue;
        deg = Math.max(0, Math.min(9, deg + R0.rnd(4) - 2));
        const note = root + 12 + chord + M.scale[deg % 5] + 12 * Math.floor(deg / 5) - 12;
        const dur = beatSec / M.leadDiv * (R0.next() < 0.3 ? 1.8 : 0.85), n = Math.round(dur * fs), e = env(n, 0.006, dur * 0.5), f = midiHz(note), buf = new Float64Array(n);
        for (let i = 0; i < n; i++) { const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * i / fs); const ph = (i * f * vib / fs) % 1; buf[i] = ((ph < 0.25 ? 1 : -1) + 0.5) * e[i] * 0.6; } // +0.5: a 25% pulse has a DC of -0.5
        add((b * beatsPerBar + s / M.leadDiv) * beatSec, buf, 0.25, 0.42);
      }
    }
  }
  if (want.has('pad') && M.pad) {
    for (let b = 0; b < bars; b++) {
      const chord = M.prog[b % M.prog.length];
      const dur = beatsPerBar * beatSec, n = Math.round(dur * fs), buf = new Float64Array(n);
      for (const iv of [0, M.scale[1] <= 3 ? 3 : 4, 7]) {
        const f = midiHz(root + chord + iv);
        let lp = 0;
        for (let i = 0; i < n; i++) {
          const a = Math.min(1, i / (0.25 * fs), (n - i) / (0.25 * fs));
          const saw = ((i * f * 1.003 / fs) % 1) * 2 - 1 + ((i * f * 0.997 / fs) % 1) * 2 - 1;
          lp += 0.04 * (saw - lp);
          buf[i] += lp * a * 0.5;
        }
      }
      add(b * beatsPerBar * beatSec, buf, -0.3, 0.18);
    }
  }
  // remove DC over the whole loop (a constant offset keeps the loop continuous)
  for (const ch of [L, R]) { let m = 0; for (let i = 0; i < N; i++) m += ch[i]; m /= N; for (let i = 0; i < N; i++) ch[i] -= m; }
  // full mixes are peak-normalised (loudness normalisation happens in the CLI); stems keep a fixed
  // gain so layers rendered separately keep their relative balance
  let peak = 1e-9;
  for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = normalize ? 0.89 / peak : 0.35;
  return {
    sampleRate: fs,
    channels: [Float32Array.from(L, (v) => v * g), Float32Array.from(R, (v) => v * g)],
    meta: { mood, bpm, bars, beatsPerBar, beatCount: beats, seconds: N / fs, layers: [...want] },
  };
}

// Placeholder voice ("babble", Animal Crossing style): syllables of a buzzy glottal source through two
// vowel formants, with gaps. For timing dialogue and testing ducking before real VO exists. Not speech.
const VOWELS = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870]]; // a e i o u (F1, F2)
export function babble({ seconds = 2.5, pitch = 170, seed = 1, sampleRate = 44100 } = {}) {
  const fs = sampleRate, R = rng(seed);
  const N = Math.round(seconds * fs), out = new Float64Array(N);
  const bp = (f, q) => { const w = 2 * Math.PI * f / fs, al = Math.sin(w) / (2 * q), a0 = 1 + al; return { b: [al / a0, 0, -al / a0], a: [1, -2 * Math.cos(w) / a0, (1 - al) / a0] }; };
  let t = Math.round(0.05 * fs);
  while (t < N - Math.round(0.1 * fs)) {
    const len = Math.round((0.08 + R.frnd(0.12)) * fs), [f1, f2] = VOWELS[R.rnd(4)];
    const f0 = pitch * (0.85 + R.frnd(0.35));
    const c1 = bp(f1, 6), c2 = bp(f2, 8);
    const st = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < len && t + i < N; i++) {
      const env = Math.sin(Math.PI * i / len) ** 0.6;
      const glide = 1 + 0.08 * (i / len - 0.5);
      const src = ((i * f0 * glide / fs) % 1) * 2 - 1;
      let y = 0;
      [c1, c2].forEach((c, k) => {
        const s = st[k];
        const v = c.b[0] * src + c.b[1] * s[0] + c.b[2] * s[1] - c.a[1] * s[2] - c.a[2] * s[3];
        s[1] = s[0]; s[0] = src; s[3] = s[2]; s[2] = v;
        y += v * (k ? 0.6 : 1);
      });
      out[t + i] += y * env;
    }
    t += len + Math.round((0.02 + R.frnd(R.next() < 0.15 ? 0.25 : 0.06)) * fs);
  }
  let peak = 1e-9;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  return { sampleRate: fs, channels: [Float32Array.from(out, (v) => v * 0.89 / peak)] };
}
