// Modern stylized procedural SFX synthesis (pure Node, offline, license: "own", zero attribution).
// Complements retro sfxr with clean mobile/casual/RPG/indie sounds: warm wood taps, bubble pops,
// musical UI confirm/cancel/error/ticks, reward chimes, parchment whooshes, phone-readable impacts,
// and combo-climbing coin sparkles.
import { biquad, rbj, butter4, cascade } from './dsp.mjs';
import { clamp } from './util.mjs';

export const MODERN_RATE = 44100;

const NOTE_SEMITONES = {
  C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5,
  'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11,
};

export function noteFreq(note = 'C', octave = 5, offsetSt = 0) {
  const key = String(note ?? 'C').toUpperCase().trim();
  const base = NOTE_SEMITONES[key] ?? 0;
  const midi = (octave + 1) * 12 + base + offsetSt;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function makeRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bpCoef(fs, f0, Q = 1.5) {
  const f = clamp(f0, 40, fs * 0.45);
  const w = (2 * Math.PI * f) / fs;
  const al = Math.sin(w) / (2 * Q);
  const a0 = 1 + al;
  return { b: [al / a0, 0, -al / a0], a: [1, (-2 * Math.cos(w)) / a0, (1 - al) / a0] };
}

function softSat(x, drive = 1.4) {
  return Math.tanh(x * drive) / Math.tanh(drive);
}

function fadeEdges(buf, fs, inMs = 2, outMs = 12) {
  const n = buf.length;
  const fi = Math.min(Math.round((inMs / 1000) * fs), Math.floor(n * 0.2));
  const fo = Math.min(Math.round((outMs / 1000) * fs), Math.floor(n * 0.35));
  for (let i = 0; i < fi; i++) buf[i] *= i / fi;
  for (let i = 0; i < fo; i++) buf[n - fo + i] *= 0.5 * (1 + Math.cos((Math.PI * (i + 1)) / fo));
  return buf;
}

function normalizePeak(buf, peak = 0.85) {
  let mx = 0;
  for (let i = 0; i < buf.length; i++) mx = Math.max(mx, Math.abs(buf[i]));
  if (mx > 1e-9) {
    const g = peak / mx;
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }
  return buf;
}

function addModalNote(buf, fs, startSec, freq, durSec, { amp = 0.6, brightness = 0.5, partials = [1, 2.76, 5.4], decayBase = 24 } = {}) {
  const s0 = Math.round(startSec * fs);
  const len = Math.min(buf.length - s0, Math.round(durSec * fs));
  if (len <= 0) return;
  const br = clamp(brightness, 0.05, 1.0);
  for (let i = 0; i < len; i++) {
    const t = i / fs;
    const attack = Math.min(1, t / 0.0025);
    let v = 0;
    for (let p = 0; p < partials.length; p++) {
      const f = freq * partials[p];
      if (f >= fs * 0.45) continue;
      const pAmp = p === 0 ? 1.0 : Math.pow(0.42 * br, p);
      const dec = decayBase * (1 + p * 0.85);
      v += pAmp * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * dec);
    }
    buf[s0 + i] += amp * attack * v;
  }
}

export const MODERN_PRESETS = [
  {
    id: 'wood_tap', category: 'ui', style: 'modern', frequent: true,
    aliases: ['tap', 'wood_click', 'marimba_tap'],
    keywords: ['wood', 'wooden', 'tap', 'click', 'button', 'ui', 'marimba', 'casual', 'mobile', 'dry', 'soft', 'warm'],
    description: 'Warm dry wooden/marimba mobile UI tap',
  },
  {
    id: 'soft_pop', category: 'ui', style: 'modern', frequent: true,
    aliases: ['pop', 'bubble', 'bubble_pop'],
    keywords: ['pop', 'bubble', 'bloop', 'tap', 'ui', 'casual', 'cute', 'pickup', 'drop', 'mobile'],
    description: 'Juicy upward bubble pop for taps, toggles, or item pickups',
  },
  {
    id: 'ui_confirm', category: 'ui', style: 'modern', frequent: false,
    aliases: ['confirm', 'accept', 'ok'],
    keywords: ['confirm', 'accept', 'ok', 'positive', 'ui', 'button', 'chime', 'marimba', 'upgrade', 'buy'],
    description: 'Clean 2-note ascending musical confirm cue (supports --key)',
  },
  {
    id: 'ui_cancel', category: 'ui', style: 'modern', frequent: false,
    aliases: ['cancel', 'back', 'close'],
    keywords: ['cancel', 'back', 'close', 'ui', 'return', 'dismiss', 'soft'],
    description: 'Gentle 2-note descending back/cancel cue (supports --key)',
  },
  {
    id: 'ui_error', category: 'ui', style: 'modern', frequent: false,
    aliases: ['error', 'deny', 'locked'],
    keywords: ['error', 'deny', 'denied', 'locked', 'invalid', 'wrong', 'fail', 'ui', 'buzz', 'thud'],
    description: 'Muted woody double-thud error/locked cue (clear, non-harsh)',
  },
  {
    id: 'ui_tick', category: 'tick', style: 'modern', frequent: true,
    aliases: ['tick', 'typing', 'scroll_tick'],
    keywords: ['tick', 'typing', 'text', 'dialogue', 'bubble', 'counter', 'scroll', 'quiet', 'subtle'],
    description: 'Ultra-short quiet dialogue/typing/counter tick',
  },
  {
    id: 'chime_reward', category: 'stinger', style: 'modern', frequent: false,
    aliases: ['reward', 'fanfare', 'level_up', 'chest'],
    keywords: ['reward', 'levelup', 'win', 'victory', 'chest', 'unlock', 'chime', 'harp', 'bell', 'stinger', 'jingle', 'prize'],
    description: 'Warm bell/harp arpeggio reward stinger (supports --key, --mood major|pentatonic|heroic)',
  },
  {
    id: 'whoosh', category: 'ui', style: 'modern', frequent: true,
    aliases: ['swoosh', 'swipe', 'window_open', 'panel'],
    keywords: ['whoosh', 'swoosh', 'swipe', 'window', 'modal', 'panel', 'open', 'close', 'card', 'dash', 'air', 'parchment'],
    description: 'Smooth bandpass-swept air/parchment whoosh for windows, cards, or dashes',
  },
  {
    id: 'impact_thump', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['thump', 'punch', 'modern_hit'],
    keywords: ['hit', 'impact', 'punch', 'thump', 'thud', 'slap', 'strike', 'combat', 'attack', 'meaty'],
    description: 'Punchy modern impact with low-mid body + phone-readable crack',
  },
  {
    id: 'coin_sparkle', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['sparkle', 'gold', 'gem', 'collect'],
    keywords: ['coin', 'gold', 'gem', 'crystal', 'sparkle', 'pickup', 'collect', 'loot', 'combo', 'climb'],
    description: 'Crystalline dual-harmonic pickup with optional --climb streak pitch ladder',
  },
  // ---- Studio-clean realistic vehicle, collision & motorsport primitives (zero chainsaw buzz / zero screaming pig)
  {
    id: 'engine_coupe', category: 'sfx', style: 'modern', frequent: false, loop: true,
    aliases: ['engine_sport', 'engine_4cyl'],
    keywords: ['engine', 'motor', 'car', 'coupe', 'sport', 'racing', 'loop', 'exhaust', 'rpm', 'drive'],
    description: 'Seamless 4s warm sport coupe combustion loop (zero high-RPM buzz)',
  },
  {
    id: 'engine_gtr', category: 'sfx', style: 'modern', frequent: false, loop: true,
    aliases: ['engine_v6', 'engine_turbo', 'engine_deep'],
    keywords: ['engine', 'motor', 'gtr', 'v6', 'turbo', 'deep', 'bass', 'car', 'racing', 'loop'],
    description: 'Seamless 4s deep twin-turbo GT-R inline-6/V6 growl loop',
  },
  {
    id: 'engine_rally', category: 'sfx', style: 'modern', frequent: false, loop: true,
    aliases: ['engine_boxer', 'engine_burble'],
    keywords: ['engine', 'motor', 'rally', 'boxer', 'burble', 'car', 'racing', 'loop'],
    description: 'Seamless 4s throaty rally boxer combustion loop with organic exhaust burble',
  },
  {
    id: 'engine_start', category: 'sfx', style: 'modern', frequent: false,
    aliases: ['ignition', 'car_start', 'starter'],
    keywords: ['ignition', 'start', 'starter', 'crank', 'engine', 'car', 'exhaust', 'bark'],
    description: 'Clean sport car starter crank -> deep throaty exhaust bark -> idle settle',
  },
  {
    id: 'gear_shift', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['upshift', 'blowoff', 'exhaust_pop'],
    keywords: ['gear', 'shift', 'upshift', 'turbo', 'blowoff', 'exhaust', 'pop', 'car', 'racing'],
    description: 'Sporty upshift wastegate air release + tight exhaust overrun burble',
  },
  {
    id: 'tire_wet_slip', category: 'sfx', style: 'modern', frequent: false, loop: true,
    aliases: ['tire_skid', 'skid', 'drift'],
    keywords: ['tire', 'tyre', 'skid', 'slip', 'drift', 'rubber', 'brake', 'wet', 'car', 'loop'],
    description: 'Seamless controlled wet-asphalt rubber tire slip loop (zero shrill screech)',
  },
  {
    id: 'road_wet_loop', category: 'ambience', style: 'modern', frequent: false, loop: true,
    aliases: ['asphalt_roll', 'wet_road', 'highway_ambience'],
    keywords: ['asphalt', 'road', 'highway', 'wet', 'rain', 'spray', 'tires', 'ambience', 'car', 'loop'],
    description: 'Seamless 3.5s wet highway asphalt roll + silky spray bed',
  },
  {
    id: 'crash_car', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['car_crash', 'collision', 'wreck'],
    keywords: ['crash', 'collision', 'wreck', 'car', 'metal', 'glass', 'shatter', 'impact', 'heavy'],
    description: 'Heavy automotive chassis thump + damped sheet-metal crunch + safety-glass scatter',
  },
  {
    id: 'scrape_guardrail', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['scrape', 'guardrail', 'metal_scrape'],
    keywords: ['scrape', 'guardrail', 'barrier', 'metal', 'grind', 'car', 'friction', 'racing'],
    description: 'Gritty damped steel guardrail scrape (zero hollow tin-pot clang)',
  },
  {
    id: 'pass_doppler', category: 'sfx', style: 'modern', frequent: true,
    aliases: ['doppler', 'traffic_pass', 'flyby'],
    keywords: ['pass', 'doppler', 'flyby', 'traffic', 'whoosh', 'car', 'highway', 'speed'],
    description: 'Highway traffic pass-by Doppler air whoosh with pitch & filter drop',
  },
  {
    id: 'nitro_boost', category: 'sfx', style: 'modern', frequent: false,
    aliases: ['nitro', 'boost', 'turbo_boost'],
    keywords: ['nitro', 'nos', 'boost', 'turbo', 'spool', 'ignite', 'racing', 'speed'],
    description: 'Pressurized nitro intake kick + controlled rising turbo spool + air rush',
  },
  {
    id: 'race_light', category: 'ui', style: 'modern', frequent: false,
    aliases: ['grid_count', 'countdown'],
    keywords: ['countdown', 'grid', 'light', 'start', 'race', 'f1', 'telemetry', 'beep'],
    description: 'Sleek modern F1/GT starting light countdown tone',
  },
  {
    id: 'race_go', category: 'stinger', style: 'modern', frequent: false,
    aliases: ['grid_go', 'start_horn'],
    keywords: ['go', 'start', 'grid', 'launch', 'race', 'f1', 'green', 'signal'],
    description: 'Decisive modern motorsport GO launch signal',
  },
  {
    id: 'weave_clean', category: 'ui', style: 'modern', frequent: true,
    aliases: ['nearmiss', 'weave', 'shashki'],
    keywords: ['weave', 'nearmiss', 'near', 'miss', 'combo', 'overtake', 'telemetry', 'subtle', 'racing'],
    description: 'Subtle nocturnal air flick + restrained dark-synth fifth for near-miss overtakes',
  },
];

export const isModernPreset = (id) => MODERN_PRESETS.some((p) => p.id === id || (p.aliases ?? []).includes(id));
export const findModernPreset = (id) => MODERN_PRESETS.find((p) => p.id === id || (p.aliases ?? []).includes(id)) ?? null;

export function synthesizeModern(id, { seed = 1, k = 0, key = 'C', brightness = 0.55, decay = null, climb = 0, mood = 'major' } = {}) {
  const preset = findModernPreset(id);
  if (!preset) throw new Error(`unknown modern synth preset: ${id}`);
  const fs = MODERN_RATE;
  const rand = makeRng(seed * 9973 + k * 131 + 17);
  // Subtle natural variation across k > 0 (pitch ±0.7 st, brightness ±0.08, decay ±10%)
  const varSt = k > 0 ? (rand() * 2 - 1) * 0.75 : 0;
  const varBr = clamp(brightness + (k > 0 ? (rand() * 2 - 1) * 0.08 : 0), 0.1, 1.0);
  const varDec = k > 0 ? 1 + (rand() * 2 - 1) * 0.1 : 1.0;
  const pitchMul = Math.pow(2, (varSt + climb) / 12);

  let buf;

  if (preset.id === 'wood_tap') {
    const dur = clamp((decay ?? 0.085) * varDec, 0.04, 0.28);
    buf = new Float32Array(Math.round(dur * fs));
    const baseF = noteFreq(key, 5, 4) * pitchMul; // ~659 Hz
    addModalNote(buf, fs, 0, baseF, dur, { amp: 0.75, brightness: varBr, partials: [1, 2.756, 5.404], decayBase: 3.4 / dur });
    // Tiny dry mallet click (first 6 ms filtered noise)
    const nLen = Math.min(buf.length, Math.round(0.012 * fs));
    const noise = new Float64Array(nLen);
    for (let i = 0; i < nLen; i++) noise[i] = (rand() * 2 - 1) * Math.exp(-(i / fs) * 320);
    const click = biquad(noise, bpCoef(fs, 2200 + varBr * 1600, 1.4));
    for (let i = 0; i < nLen; i++) buf[i] += click[i] * 0.45;
    fadeEdges(buf, fs, 1, 10);
  } else if (preset.id === 'soft_pop') {
    const dur = clamp((decay ?? 0.075) * varDec, 0.04, 0.22);
    buf = new Float32Array(Math.round(dur * fs));
    const f0 = 260 * pitchMul;
    const f1 = (780 + varBr * 420) * pitchMul;
    let phase = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / fs;
      const u = Math.min(1, t / (dur * 0.55));
      const f = f0 * Math.pow(f1 / f0, 1 - Math.pow(1 - u, 2.2));
      phase += (2 * Math.PI * f) / fs;
      const env = Math.sin(Math.PI * Math.min(1, t / dur)) * Math.exp(-t * (2.6 / dur));
      buf[i] = env * (0.85 * Math.sin(phase) + 0.18 * varBr * Math.sin(2 * phase));
    }
    fadeEdges(buf, fs, 1.5, 8);
  } else if (preset.id === 'ui_confirm') {
    const dur = clamp((decay ?? 0.24) * varDec, 0.14, 0.5);
    buf = new Float32Array(Math.round(dur * fs));
    const f1 = noteFreq(key, 5, 0) * pitchMul;
    const f2 = noteFreq(key, 5, 4) * pitchMul; // major 3rd up
    addModalNote(buf, fs, 0.0, f1, dur * 0.7, { amp: 0.55, brightness: varBr * 0.8, partials: [1, 2, 3], decayBase: 18 });
    addModalNote(buf, fs, 0.052, f2, dur - 0.052, { amp: 0.72, brightness: varBr, partials: [1, 2, 3.01, 4.2], decayBase: 14 });
    fadeEdges(buf, fs, 1.5, 18);
  } else if (preset.id === 'ui_cancel') {
    const dur = clamp((decay ?? 0.20) * varDec, 0.12, 0.4);
    buf = new Float32Array(Math.round(dur * fs));
    const f1 = noteFreq(key, 5, 2) * pitchMul;
    const f2 = noteFreq(key, 4, 9) * pitchMul; // gentle downward drop
    addModalNote(buf, fs, 0.0, f1, dur * 0.55, { amp: 0.55, brightness: varBr * 0.5, partials: [1, 2], decayBase: 22 });
    addModalNote(buf, fs, 0.048, f2, dur - 0.048, { amp: 0.65, brightness: varBr * 0.45, partials: [1, 2.02], decayBase: 19 });
    fadeEdges(buf, fs, 1.5, 16);
  } else if (preset.id === 'ui_error') {
    const dur = clamp((decay ?? 0.24) * varDec, 0.16, 0.42);
    buf = new Float32Array(Math.round(dur * fs));
    const hits = [
      { t: 0.0, f: 310 * pitchMul },
      { t: 0.082, f: 245 * pitchMul },
    ];
    for (const h of hits) {
      // Strong 2nd/3rd/4th wood-knock harmonics ensure crisp readability on phone speakers (> 300 Hz)
      addModalNote(buf, fs, h.t, h.f, 0.11, { amp: 0.55, brightness: 0.9, partials: [1, 2.0, 2.85, 4.2, 5.8], decayBase: 25 });
      addModalNote(buf, fs, h.t, h.f * 2.0, 0.08, { amp: 0.45, brightness: 0.85, partials: [1, 1.5, 2.5], decayBase: 32 });
    }
    fadeEdges(buf, fs, 1.5, 16);
  } else if (preset.id === 'ui_tick') {
    const dur = clamp((decay ?? 0.032) * varDec, 0.018, 0.07);
    buf = new Float32Array(Math.round(dur * fs));
    const f = (1250 + varBr * 900) * pitchMul;
    addModalNote(buf, fs, 0, f, dur, { amp: 0.65, brightness: varBr * 0.6, partials: [1, 2.3], decayBase: 4.5 / dur });
    const nLen = Math.min(buf.length, Math.round(0.008 * fs));
    const noise = new Float64Array(nLen);
    for (let i = 0; i < nLen; i++) noise[i] = (rand() * 2 - 1) * Math.exp(-(i / fs) * 450);
    const click = biquad(noise, bpCoef(fs, 2800, 1.8));
    for (let i = 0; i < nLen; i++) buf[i] += click[i] * 0.35;
    fadeEdges(buf, fs, 0.8, 5);
  } else if (preset.id === 'chime_reward') {
    const dur = clamp((decay ?? 1.15) * varDec, 0.55, 2.4);
    buf = new Float32Array(Math.round(dur * fs));
    const chords = {
      major: [0, 4, 7, 12],
      pentatonic: [0, 2, 7, 9, 12],
      heroic: [0, 5, 7, 12, 16],
    };
    const steps = chords[mood] ?? chords.major;
    const stepSec = 0.062;
    steps.forEach((st, idx) => {
      const f = noteFreq(key, 5, st) * pitchMul;
      const start = idx * stepSec;
      const amp = idx === steps.length - 1 ? 0.62 : 0.42;
      addModalNote(buf, fs, start, f, dur - start, {
        amp,
        brightness: varBr,
        partials: [1, 2, 3, 4.02, 5.98],
        decayBase: idx === steps.length - 1 ? 3.2 : 5.2,
      });
    });
    // Soft airy shimmer bed under the attack
    const airLen = Math.min(buf.length, Math.round(0.28 * fs));
    const air = new Float64Array(airLen);
    for (let i = 0; i < airLen; i++) {
      const t = i / fs;
      air[i] = (rand() * 2 - 1) * Math.sin(Math.PI * (t / 0.28)) * 0.14;
    }
    const filt = biquad(air, bpCoef(fs, 3200, 1.2));
    for (let i = 0; i < airLen; i++) buf[i] += filt[i];
    fadeEdges(buf, fs, 3, 60);
  } else if (preset.id === 'whoosh') {
    const dur = clamp((decay ?? 0.26) * varDec, 0.12, 0.75);
    buf = new Float32Array(Math.round(dur * fs));
    // Time-varying state-variable bandpass noise sweep (smooth air/parchment swipe)
    let lp = 0, bp = 0;
    const q = 1 / 1.4;
    for (let i = 0; i < buf.length; i++) {
      const u = i / buf.length;
      const env = Math.pow(Math.sin(Math.PI * u), 1.35);
      const fc = (360 + Math.sin(Math.PI * u) * (1700 + varBr * 1600)) * pitchMul;
      const f = Math.min(0.65, 2 * Math.sin((Math.PI * clamp(fc, 120, 9000)) / fs));
      const x = rand() * 2 - 1;
      lp += f * bp;
      const hp = x - lp - q * bp;
      bp += f * hp;
      buf[i] = bp * env * 0.85;
    }
    fadeEdges(buf, fs, 6, 25);
  } else if (preset.id === 'impact_thump') {
    const dur = clamp((decay ?? 0.26) * varDec, 0.12, 0.65);
    buf = new Float32Array(Math.round(dur * fs));
    // Layer 1: pitch-dropping punchy body + missing-fundamental upper harmonics (reads on phone speakers)
    let phase = 0;
    for (let i = 0; i < buf.length; i++) {
      const t = i / fs;
      const f = (72 + 240 * Math.exp(-t * 36)) * pitchMul;
      phase += (2 * Math.PI * f) / fs;
      const bodyEnv = Math.exp(-t * (4.8 / dur));
      buf[i] += 0.55 * bodyEnv * (0.75 * Math.sin(phase) + 0.55 * Math.sin(2 * phase) + 0.35 * Math.sin(3 * phase));
    }
    // Layer 2: phone-readable upper-mid snap/crack (800-4000 Hz burst in first 55 ms)
    const cLen = Math.min(buf.length, Math.round(0.075 * fs));
    const noise = new Float64Array(cLen);
    for (let i = 0; i < cLen; i++) noise[i] = (rand() * 2 - 1) * Math.exp(-(i / fs) * 65);
    const crack = biquad(noise, bpCoef(fs, 1600 + varBr * 1400, 0.75));
    for (let i = 0; i < cLen; i++) buf[i] += crack[i] * 1.35;
    // Gentle warm soft-clip for glue & punch
    for (let i = 0; i < buf.length; i++) buf[i] = softSat(buf[i], 1.8);
    // Clean sub-rumble below 60 Hz
    const hp = biquad(Float64Array.from(buf), rbj('hp', fs, 60, 0.707));
    for (let i = 0; i < buf.length; i++) buf[i] = hp[i];
    fadeEdges(buf, fs, 1, 18);
  } else if (preset.id === 'coin_sparkle') {
    const dur = clamp((decay ?? 0.34) * varDec, 0.18, 0.7);
    buf = new Float32Array(Math.round(dur * fs));
    const f1 = noteFreq(key, 5, 11) * pitchMul; // B5-style bright grace note
    const f2 = noteFreq(key, 6, 4) * pitchMul;  // E6 resolving sparkle
    addModalNote(buf, fs, 0.0, f1, 0.08, { amp: 0.5, brightness: varBr, partials: [1, 2, 3.01], decayBase: 32 });
    addModalNote(buf, fs, 0.042, f2, dur - 0.042, { amp: 0.72, brightness: varBr, partials: [1, 2, 3.0, 4.5], decayBase: 10.5 });
    fadeEdges(buf, fs, 1, 24);
  } else if (['engine_coupe', 'engine_gtr', 'engine_rally'].includes(preset.id)) {
    // Seamless 4.0 s phase-locked combustion engine loop with warm exhaust formants & organic cylinder air texture.
    const dur = 4.0;
    const n = Math.round(dur * fs);
    const cfg = preset.id === 'engine_gtr'
      ? { hz: 60, sub: 0.24, rumble: 0.16, formants: [[2.5, 0.85, 2.5], [6.0, 1.35, 4.8], [10.0, 0.95, 5.2]], lpHz: 2200, grit: 0.28 }
      : preset.id === 'engine_rally'
        ? { hz: 66, sub: 0.26, rumble: 0.26, formants: [[2.0, 0.85, 2.2], [5.0, 1.10, 4.0], [9.0, 0.75, 4.8]], lpHz: 2200, grit: 0.28 }
        : { hz: 74, sub: 0.22, rumble: 0.12, formants: [[2.5, 0.85, 2.5], [5.5, 1.15, 4.5], [10.0, 0.68, 5.2]], lpHz: 2250, grit: 0.22 };
    // Exact integer cycle count over dur so phase wraps with ZERO seam discontinuity
    const baseHz = Math.round(cfg.hz * pitchMul * dur) / dur;
    // Generate seamless circular filtered noise for organic exhaust/intake air texture
    const xfade = 4096;
    const rawNoise = new Float64Array(n + xfade);
    for (let i = 0; i < rawNoise.length; i++) rawNoise[i] = rand() * 2 - 1;
    const texF = cascade(rawNoise, [bpCoef(fs, baseHz * 4.5, 0.85), rbj('lp', fs, 1600, 0.707)]);
    const tex = new Float32Array(n);
    for (let i = 0; i < n; i++) tex[i] = texF[i];
    for (let i = 0; i < xfade; i++) {
      const w = i / xfade;
      tex[i] = tex[i] * w + texF[n + i] * (1 - w);
    }
    const raw = new Float64Array(n);
    const twoPi = 2 * Math.PI;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      // Micro phase breath (integer cycles over 4s so loop stays seamless)
      const wobble = 0.032 * Math.sin(twoPi * 1.5 * t) + 0.018 * Math.sin(twoPi * 3.0 * t);
      const ph = twoPi * baseHz * t + wobble;
      let sum = 0;
      for (let h = 1; h <= 14; h++) {
        const f = baseHz * h;
        if (f > cfg.lpHz * 1.35) break;
        const roll = 1 / Math.pow(h, 1.08);
        let body = 0.18;
        for (const [band, height, spread] of cfg.formants) {
          body += height * Math.exp(-((h - band) ** 2) / spread);
        }
        sum += Math.sin(ph * h + 0.15 * Math.sin(h * 1.7)) * body * roll;
      }
      const subPulse = cfg.sub * Math.sin(ph * 0.5) + 0.12 * Math.sin(ph * 1.5);
      const fireMod = 0.86 + cfg.rumble * Math.sin(ph * 0.5) + 0.08 * Math.sin(ph);
      const comb = sum * fireMod + subPulse;
      // Modulate exhaust air grit by firing cycle so it breathes like real cylinders
      const air = tex[i] * cfg.grit * (0.75 + 0.45 * (0.5 + 0.5 * Math.sin(ph)));
      raw[i] = Math.tanh((comb + air) * 1.45);
    }
    // Warm Butterworth low-pass (circularly padded so filter tail wraps seamlessly)
    const pad = 2048;
    const padded = new Float64Array(n + pad * 2);
    for (let i = 0; i < pad; i++) padded[i] = raw[n - pad + i];
    padded.set(raw, pad);
    for (let i = 0; i < pad; i++) padded[pad + n + i] = raw[i];
    const lp = cascade(padded, [rbj('hp', fs, 36, 0.707), ...butter4('lp', fs, cfg.lpHz)]);
    buf = new Float32Array(n);
    for (let i = 0; i < n; i++) buf[i] = lp[pad + i];
  } else if (preset.id === 'engine_start') {
    const dur = 1.55;
    const n = Math.round(dur * fs);
    const raw = new Float64Array(n);
    const twoPi = 2 * Math.PI;
    // 3 rhythmic starter compression cranks (0.04, 0.19, 0.34s)
    let crankPh = 0;
    for (let i = 0; i < Math.round(0.49 * fs); i++) {
      const t = i / fs;
      const pulse = 0.35 + 0.65 * Math.pow(0.5 - 0.5 * Math.cos(twoPi * 6.4 * t), 1.4);
      const f = (165 + 45 * pulse) * pitchMul;
      crankPh += (twoPi * f) / fs;
      const env = Math.min(1, t / 0.025) * (t > 0.44 ? Math.max(0, 1 - (t - 0.44) / 0.05) : 1);
      const gearWhir = 0.28 * Math.sin(crankPh) + 0.16 * Math.sin(2 * crankPh) + 0.10 * Math.sin(3 * crankPh);
      const mech = (rand() * 2 - 1) * 0.14 * pulse;
      raw[i] += (gearWhir + mech) * pulse * env;
    }
    // Deep exhaust ignition bark at 0.46s -> rev flare -> warm idle settle
    let engPh = 0;
    for (let i = Math.round(0.45 * fs); i < n; i++) {
      const t = (i / fs) - 0.45;
      const env = Math.min(1, t / 0.028) * Math.exp(-t * 1.45);
      const f = (54 + 98 * Math.exp(-t * 4.8) + 18 * Math.exp(-t * 1.5)) * pitchMul;
      engPh += (twoPi * f) / fs;
      let s = 0;
      for (let h = 1; h <= 10; h++) s += Math.sin(engPh * h) * (1 / Math.pow(h, 1.15));
      const bark = 0.45 * Math.sin(engPh * 0.5) + 0.25 * (rand() * 2 - 1) * Math.exp(-t * 7.5);
      raw[i] += Math.tanh((s * 0.55 + bark) * 1.65) * env * 0.95;
    }
    const filt = cascade(raw, [rbj('hp', fs, 38, 0.707), ...butter4('lp', fs, 2300)]);
    buf = Float32Array.from(filt);
    fadeEdges(buf, fs, 4, 90);
  } else if (preset.id === 'gear_shift') {
    const dur = clamp((decay ?? 0.24) * varDec, 0.15, 0.38);
    const n = Math.round(dur * fs);
    const raw = new Float64Array(n);
    const airSrc = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      // Crisp wastegate/clutch air pssh (0..95 ms)
      const airEnv = Math.min(1, t / 0.006) * Math.exp(-t * 28);
      airSrc[i] = (rand() * 2 - 1) * airEnv;
    }
    const pssh = cascade(airSrc, [bpCoef(fs, 1900 + varBr * 700, 1.15), rbj('lp', fs, 4200, 0.707)]);
    // Warm exhaust overrun burble/pop (30..210 ms)
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      let burble = 0;
      if (t >= 0.025) {
        const u = t - 0.025;
        const f = (62 + 88 * Math.exp(-u * 24)) * pitchMul;
        ph += (2 * Math.PI * f) / fs;
        const bEnv = Math.min(1, u / 0.008) * Math.exp(-u * 15);
        burble = Math.tanh((Math.sin(ph) + 0.55 * Math.sin(2 * ph) + 0.28 * Math.sin(3 * ph)) * 1.4) * bEnv * 0.52;
      }
      raw[i] = pssh[i] * 0.72 + burble;
    }
    buf = Float32Array.from(biquad(raw, rbj('hp', fs, 55, 0.707)));
    fadeEdges(buf, fs, 2, 24);
  } else if (preset.id === 'tire_wet_slip') {
    // Seamless 3.0 s controlled wet-asphalt rubber tire slip loop (warm scrub, zero screaming-pig spike).
    const dur = 3.0;
    const n = Math.round(dur * fs);
    const xfade = 4096;
    const src = new Float64Array(n + xfade);
    for (let i = 0; i < src.length; i++) src[i] = rand() * 2 - 1;
    // Layer 1: warm rubber road scrub (360-3200 Hz smooth broadband)
    const scrub = cascade(src, [rbj('hp', fs, 360, 0.707), rbj('lp', fs, 2800, 0.707)]);
    // Layer 2: heavily damped rubber bite resonance (920 Hz, low Q so screechDb stays low)
    const bite = biquad(src, bpCoef(fs, 960 * pitchMul, 0.9));
    // Layer 3: wet pavement mist (1400-5200 Hz, gentle smooth broadband)
    const mist = cascade(src, [rbj('hp', fs, 1400, 0.707), rbj('lp', fs, 5200, 0.707)]);
    buf = new Float32Array(n);
    for (let i = 0; i < n + xfade; i++) {
      const t = (i % n) / fs;
      const sway = 0.88 + 0.12 * Math.sin(2 * Math.PI * (2 / dur) * t);
      const v = (scrub[i] * 0.62 + bite[i] * 0.28 + mist[i] * 0.22) * sway;
      if (i < n) buf[i] = v;
      else {
        const j = i - n;
        const w = j / xfade;
        buf[j] = buf[j] * w + v * (1 - w);
      }
    }
  } else if (preset.id === 'road_wet_loop') {
    // Seamless 3.5 s wet highway tire-on-asphalt roll + fine misty spray bed.
    const dur = 3.5;
    const n = Math.round(dur * fs);
    const xfade = 4096;
    const src = new Float64Array(n + xfade);
    for (let i = 0; i < src.length; i++) src[i] = rand() * 2 - 1;
    const rumble = cascade(src, [rbj('hp', fs, 55, 0.707), ...butter4('lp', fs, 360)]);
    const body = cascade(src, [rbj('hp', fs, 320, 0.707), ...butter4('lp', fs, 1600)]);
    const spray = cascade(src, [rbj('hp', fs, 1600, 0.707), ...butter4('lp', fs, 4800)]);
    buf = new Float32Array(n);
    for (let i = 0; i < n + xfade; i++) {
      const v = rumble[i] * 0.72 + body[i] * 0.34 + spray[i] * 0.22;
      if (i < n) buf[i] = v;
      else {
        const j = i - n;
        const w = j / xfade;
        buf[j] = buf[j] * w + v * (1 - w);
      }
    }
  } else if (preset.id === 'crash_car') {
    // Realistic heavy automotive crash: chassis sub-thump + crumpled sheet metal + cascading safety glass.
    const dur = clamp((decay ?? 0.88) * varDec, 0.55, 1.4);
    const n = Math.round(dur * fs);
    const out = new Float64Array(n);
    // 1. Heavy chassis sub-impact (0..320 ms)
    let ph = 0;
    for (let i = 0; i < Math.min(n, Math.round(0.35 * fs)); i++) {
      const t = i / fs;
      const f = (42 + 125 * Math.exp(-t * 28)) * pitchMul;
      ph += (2 * Math.PI * f) / fs;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 9.5);
      out[i] += Math.tanh((Math.sin(ph) + 0.5 * Math.sin(2 * ph)) * 1.8) * env * 0.82;
    }
    // 2. Crumpling sheet-metal crunch (non-tonal damped noise bursts + heavily damped bodywork modes)
    const crunchSrc = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      // Secondary crunch peaks at 0ms, 45ms, 105ms like crumpling bumper + fender + hood
      const e = Math.exp(-t * 11) + 0.65 * Math.exp(-Math.pow((t - 0.048) / 0.028, 2)) + 0.42 * Math.exp(-Math.pow((t - 0.115) / 0.04, 2));
      crunchSrc[i] = (rand() * 2 - 1) * e;
    }
    const crunchLow = cascade(crunchSrc, [rbj('hp', fs, 160, 0.707), ...butter4('lp', fs, 1600)]);
    const crunchMid = cascade(crunchSrc, [rbj('hp', fs, 900, 0.707), ...butter4('lp', fs, 3800)]);
    for (let i = 0; i < n; i++) out[i] += crunchLow[i] * 0.78 + crunchMid[i] * 0.52;
    // Fast-damped bodywork panels (high decayBase so zero dungeon-pot ringing!)
    const modes = [215, 318, 465, 680, 995, 1430];
    for (const mf of modes) {
      const st = 0.004 + rand() * 0.045;
      addModalNote(out, fs, st, mf * pitchMul, 0.22, { amp: 0.11, brightness: 0.4, partials: [1, 1.58], decayBase: 26 + rand() * 14 });
    }
    // 3. Cascading safety-glass scatter (18 micro-shards over 35..650 ms)
    const glass = new Float64Array(n);
    for (let g = 0; g < 18; g++) {
      const t0 = 0.035 + Math.pow(rand(), 1.4) * (dur * 0.68);
      const s0 = Math.round(t0 * fs);
      const gDur = Math.round((0.014 + rand() * 0.025) * fs);
      const gf = (3400 + rand() * 5200) * pitchMul;
      const gAmp = (0.14 + rand() * 0.18) * (1 - t0 / dur);
      for (let i = 0; i < gDur && s0 + i < n; i++) {
        const ti = i / fs;
        glass[s0 + i] += gAmp * Math.exp(-ti * 130) * (0.65 * Math.sin(2 * Math.PI * gf * ti) + 0.35 * (rand() * 2 - 1));
      }
    }
    const glassFilt = biquad(glass, rbj('hp', fs, 2600, 0.707));
    for (let i = 0; i < n; i++) out[i] = Math.tanh((out[i] + glassFilt[i] * 0.75) * 1.25);
    buf = Float32Array.from(biquad(out, rbj('hp', fs, 42, 0.707)));
    fadeEdges(buf, fs, 1, 45);
  } else if (preset.id === 'scrape_guardrail') {
    const dur = clamp((decay ?? 0.62) * varDec, 0.35, 1.0);
    const n = Math.round(dur * fs);
    const src = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const u = t / dur;
      const env = Math.min(1, t / 0.02) * Math.pow(1 - u, 1.15);
      // Irregular steel-post friction grit (18 Hz + 43 Hz modulation)
      const grit = 0.55 + 0.25 * Math.sin(2 * Math.PI * 19 * t) + 0.2 * Math.sin(2 * Math.PI * 47 * t + 1.1);
      src[i] = (rand() * 2 - 1) * env * grit;
    }
    const railLow = cascade(src, [rbj('hp', fs, 220, 0.707), ...butter4('lp', fs, 1200)]);
    const railGrit = cascade(src, [bpCoef(fs, 1650 * pitchMul, 0.9), ...butter4('lp', fs, 3800)]);
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) raw[i] = Math.tanh((railLow[i] * 0.65 + railGrit[i] * 0.85) * 1.35);
    buf = Float32Array.from(raw);
    fadeEdges(buf, fs, 4, 45);
  } else if (preset.id === 'pass_doppler') {
    const dur = clamp((decay ?? 0.68) * varDec, 0.42, 1.1);
    const n = Math.round(dur * fs);
    buf = new Float32Array(n);
    let lp = 0, bp = 0, engPh = 0;
    const q = 1 / 1.1;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const u = i / n;
      // Asymmetric Gaussian bell peaking slightly before midpoint (approach faster than recede)
      const peak = 0.44;
      const env = Math.exp(-Math.pow((u - peak) / 0.22, 2));
      const fc = (260 + env * (2100 + varBr * 900)) * pitchMul;
      const f = Math.min(0.62, 2 * Math.sin((Math.PI * clamp(fc, 120, 6500)) / fs));
      const x = rand() * 2 - 1;
      lp += f * bp;
      const hp = x - lp - q * bp;
      bp += f * hp;
      // Subtle Doppler pitch-dropping vehicle body hum under the air rush
      const dopF = (165 - 78 * (1 / (1 + Math.exp(-(u - peak) * 10)))) * pitchMul;
      engPh += (2 * Math.PI * dopF) / fs;
      const body = (0.28 * Math.sin(engPh) + 0.14 * Math.sin(2 * engPh)) * env * env;
      buf[i] = (bp * 0.78 + lp * 0.22) * env + body;
    }
    fadeEdges(buf, fs, 12, 40);
  } else if (preset.id === 'nitro_boost') {
    const dur = clamp((decay ?? 0.85) * varDec, 0.5, 1.4);
    const n = Math.round(dur * fs);
    const air = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      air[i] = (rand() * 2 - 1) * Math.min(1, t / 0.015) * Math.exp(-t * 2.6);
    }
    const rush = cascade(air, [rbj('hp', fs, 420, 0.707), ...butter4('lp', fs, 3800)]);
    const raw = new Float64Array(n);
    let kickPh = 0, spoolPh = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      // Punchy intake pressure kick
      const kf = (48 + 95 * Math.exp(-t * 28)) * pitchMul;
      kickPh += (2 * Math.PI * kf) / fs;
      const kick = Math.sin(kickPh) * Math.min(1, t / 0.004) * Math.exp(-t * 11) * 0.68;
      // Smooth rising turbocharger spool (warm, strictly below shrill zone)
      const sf = (320 + 1050 * (1 - Math.exp(-t * 3.2))) * pitchMul;
      spoolPh += (2 * Math.PI * sf) / fs;
      const spoolEnv = Math.min(1, t / 0.06) * Math.exp(-t * 2.9);
      const spool = (0.24 * Math.sin(spoolPh) + 0.08 * Math.sin(2 * spoolPh)) * spoolEnv;
      raw[i] = Math.tanh((kick + rush[i] * 0.75 + spool) * 1.3);
    }
    buf = Float32Array.from(biquad(raw, rbj('hp', fs, 45, 0.707)));
    fadeEdges(buf, fs, 2, 55);
  } else if (preset.id === 'race_light') {
    const dur = clamp((decay ?? 0.16) * varDec, 0.1, 0.25);
    buf = new Float32Array(Math.round(dur * fs));
    const f = noteFreq(key, 4, 9) * pitchMul; // sleek A4-class telemetry pulse
    addModalNote(buf, fs, 0, f, dur, { amp: 0.72, brightness: 0.42, partials: [1, 2, 3], decayBase: 14 });
    fadeEdges(buf, fs, 2, 18);
  } else if (preset.id === 'race_go') {
    const dur = clamp((decay ?? 0.42) * varDec, 0.28, 0.65);
    buf = new Float32Array(Math.round(dur * fs));
    const f1 = noteFreq(key, 5, 9) * pitchMul;
    const f2 = noteFreq(key, 6, 4) * pitchMul; // crisp fifth release
    addModalNote(buf, fs, 0, f1, dur, { amp: 0.62, brightness: 0.52, partials: [1, 2, 3], decayBase: 6.5 });
    addModalNote(buf, fs, 0.01, f2, dur - 0.01, { amp: 0.44, brightness: 0.48, partials: [1, 2], decayBase: 7.5 });
    fadeEdges(buf, fs, 2, 35);
  } else if (preset.id === 'weave_clean') {
    // Sleek nocturnal telemetry overtake cue: subtle air flick + velvety minor/fifth synth glint
    const dur = clamp((decay ?? 0.28) * varDec, 0.18, 0.42);
    const n = Math.round(dur * fs);
    const air = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      air[i] = (rand() * 2 - 1) * Math.exp(-Math.pow((t - 0.045) / 0.025, 2));
    }
    const flick = cascade(air, [bpCoef(fs, 2200, 1.3), rbj('lp', fs, 4500, 0.707)]);
    buf = new Float32Array(n);
    for (let i = 0; i < n; i++) buf[i] = flick[i] * 0.42;
    const f1 = noteFreq(key, 5, 0) * pitchMul;
    const f2 = noteFreq(key, 5, 7) * pitchMul; // clean sleek fifth
    addModalNote(buf, fs, 0.02, f1, dur - 0.02, { amp: 0.46, brightness: 0.35, partials: [1, 2], decayBase: 14 });
    addModalNote(buf, fs, 0.06, f2, dur - 0.06, { amp: 0.52, brightness: 0.38, partials: [1, 2], decayBase: 12 });
    fadeEdges(buf, fs, 3, 28);
  } else {
    throw new Error(`unhandled modern preset ${preset.id}`);
  }

  normalizePeak(buf, 0.86);
  return {
    samples: buf,
    sampleRate: fs,
    params: { id: preset.id, seed, k, key, brightness: Number(varBr.toFixed(2)), decay: Number((buf.length / fs).toFixed(3)), climb, mood },
  };
}
