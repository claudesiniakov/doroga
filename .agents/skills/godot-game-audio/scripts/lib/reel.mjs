// Audio contact reels, A/B reference reels, burst/repetition tests and in-mix context previews.
// Pure Node (uses wav.mjs, loudness.mjs, dsp.mjs, analysis.mjs): produces compact, loudness-matched
// WAV files designed for direct multimodal listening via read_file.
import { writeWav } from './wav.mjs';
import { measureLoudness, levelFor } from './loudness.mjs';
import { truePeakLinear } from './dsp.mjs';
import { targetFor } from './project.mjs';
import { clamp } from './util.mjs';

export const REEL_RATE = 44100;

// Deterministic PRNG (Mulberry32) for reproducible burst previews.
function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cubic Hermite (Catmull-Rom) resampling of one channel by arbitrary ratio (outRate / inRate).
function resampleChannel(ch, ratio) {
  const n = ch.length;
  if (!n || Math.abs(ratio - 1) < 1e-6) return Float32Array.from(ch);
  const outLen = Math.max(1, Math.round(n * ratio));
  const out = new Float32Array(outLen);
  const inv = 1 / ratio;
  for (let i = 0; i < outLen; i++) {
    const pos = i * inv;
    const i1 = Math.floor(pos);
    const t = pos - i1;
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(n - 1, i1 + 1);
    const i3 = Math.min(n - 1, i1 + 2);
    const y0 = ch[i0], y1 = ch[Math.min(n - 1, i1)], y2 = ch[i2], y3 = ch[i3];
    const c0 = y1;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    out[i] = ((c3 * t + c2) * t + c1) * t + c0;
  }
  return out;
}

// Convert any audio object to stereo at targetRate.
export function toStereoRate(audio, targetRate = REEL_RATE) {
  const ratio = targetRate / audio.sampleRate;
  const chs = audio.channels.map((ch) => resampleChannel(ch, ratio));
  if (chs.length === 1) return { sampleRate: targetRate, channels: [chs[0], Float32Array.from(chs[0])] };
  return { sampleRate: targetRate, channels: [chs[0], chs[1]] };
}

// Resampling pitch shift (+semitones = higher pitch & slightly shorter, matching Godot's AudioStreamPlayer pitch_scale).
export function pitchShift(audio, semitones) {
  if (!semitones || Math.abs(semitones) < 1e-4) {
    return { sampleRate: audio.sampleRate, channels: audio.channels.map((c) => Float32Array.from(c)) };
  }
  const speed = Math.pow(2, semitones / 12);
  const ratio = 1 / speed;
  return { sampleRate: audio.sampleRate, channels: audio.channels.map((ch) => resampleChannel(ch, ratio)) };
}

// Trim or fade-out clip cleanly to maxSec.
export function clipMaxDuration(audio, maxSec, fadeOutSec = 0.12) {
  if (!maxSec || maxSec <= 0) return audio;
  const maxFrames = Math.round(maxSec * audio.sampleRate);
  if (audio.channels[0].length <= maxFrames) return audio;
  const fadeFrames = Math.min(Math.round(fadeOutSec * audio.sampleRate), Math.floor(maxFrames * 0.25));
  const channels = audio.channels.map((ch) => {
    const out = Float32Array.from(ch.subarray(0, maxFrames));
    for (let i = 0; i < fadeFrames; i++) {
      const idx = maxFrames - fadeFrames + i;
      const w = 0.5 * (1 + Math.cos(Math.PI * (i + 1) / fadeFrames));
      out[idx] *= w;
    }
    return out;
  });
  return { sampleRate: audio.sampleRate, channels };
}

// Loudness-normalize an audio buffer for fair side-by-side listening, respecting a true-peak ceiling.
export function normalizeForListening(audio, { targetLufs = -18, ceilingDb = -1.5, measure = 'auto' } = {}) {
  const dur = audio.channels[0].length / audio.sampleRate;
  const m = measureLoudness(audio, { truePeak: true, lra: false });
  const key = measure === 'auto' ? (dur < 2.8 ? 'momentary_max' : 'integrated') : measure;
  const cur = levelFor(m, key);
  let gdb = Number.isFinite(cur) ? targetLufs - cur : 0;
  gdb = clamp(gdb, -30, 24);
  const peakDb = Number.isFinite(m.truePeakDb) ? m.truePeakDb : m.samplePeakDb;
  if (Number.isFinite(peakDb) && peakDb + gdb > ceilingDb) gdb = ceilingDb - peakDb;
  const g = Math.pow(10, gdb / 20);
  return {
    audio: { sampleRate: audio.sampleRate, channels: audio.channels.map((ch) => ch.map((v) => v * g)) },
    gainDb: gdb,
    measuredLufs: cur,
  };
}

// Soft cue pip so the listener hears crisp boundaries between slots without ear fatigue.
function makeCueTone(fs, notes, { gainDb = -20, noteMs = 26, gapMs = 22 } = {}) {
  const amp = Math.pow(10, gainDb / 20);
  const nLen = Math.round((noteMs / 1000) * fs);
  const gLen = Math.round((gapMs / 1000) * fs);
  const total = notes.length * nLen + Math.max(0, notes.length - 1) * gLen;
  const out = new Float32Array(total);
  let p = 0;
  for (let k = 0; k < notes.length; k++) {
    const f = notes[k];
    for (let i = 0; i < nLen; i++) {
      const env = Math.sin(Math.PI * i / nLen); // half-sine click-free window
      out[p + i] = amp * env * Math.sin(2 * Math.PI * f * i / fs);
    }
    p += nLen + gLen;
  }
  return { sampleRate: fs, channels: [out, Float32Array.from(out)] };
}

function mixInto(dst, src, offsetFrames, gainLin = 1.0) {
  const L = dst.channels[0], R = dst.channels[1];
  const sL = src.channels[0], sR = src.channels[1] ?? src.channels[0];
  const n = Math.min(sL.length, L.length - offsetFrames);
  for (let i = 0; i < n; i++) {
    if (offsetFrames + i < 0) continue;
    L[offsetFrames + i] += sL[i] * gainLin;
    R[offsetFrames + i] += sR[i] * gainLin;
  }
}

// Soft brickwall safety ceiling at -1.0 dBTP so stitched previews never clip.
function safetyLimit(audio, ceilingDb = -1.0) {
  const ceil = Math.pow(10, ceilingDb / 20);
  let tp = 0;
  for (const ch of audio.channels) tp = Math.max(tp, truePeakLinear(ch, audio.sampleRate));
  if (tp <= ceil || tp <= 1e-9) return audio;
  const g = ceil / tp;
  return { sampleRate: audio.sampleRate, channels: audio.channels.map((ch) => ch.map((v) => v * g)) };
}

// Assemble numbered segments into a single WAV with marker cues and exact timestamps.
// entries: [{ n, name, audio, isRef?, category? }]
export function buildContactReel(entries, outWav, { maxSec = null, gapSec = 0.45, preGapSec = 0.16, targetLufs = -18, normalize = true } = {}) {
  const fs = REEL_RATE;
  const prepared = [];
  let totalFrames = Math.round(0.1 * fs); // short lead-in silence
  const preGap = Math.round(preGapSec * fs);
  const postGap = Math.round(gapSec * fs);

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const cap = maxSec ?? (['music', 'ambience'].includes(e.category) ? 5.0 : 2.6);
    let st = toStereoRate(e.audio, fs);
    st = clipMaxDuration(st, cap);
    const norm = normalize ? normalizeForListening(st, { targetLufs }) : { audio: st, gainDb: 0 };
    // Distinct warm 2-tone marker for REF, crisp single subtle pip for candidates.
    const cue = e.isRef
      ? makeCueTone(fs, [523.25, 783.99], { gainDb: -19, noteMs: 36, gapMs: 20 })
      : makeCueTone(fs, [1046.5], { gainDb: -22, noteMs: 20 });
    const startFrame = totalFrames + cue.channels[0].length + preGap;
    const endFrame = startFrame + norm.audio.channels[0].length;
    prepared.push({ ...e, cue, audio: norm.audio, gainDb: norm.gainDb, cueFrame: totalFrames, startFrame, endFrame });
    totalFrames = endFrame + postGap;
  }

  const out = { sampleRate: fs, channels: [new Float32Array(totalFrames), new Float32Array(totalFrames)] };
  for (const p of prepared) {
    mixInto(out, p.cue, p.cueFrame, 1.0);
    mixInto(out, p.audio, p.startFrame, 1.0);
  }
  const safe = safetyLimit(out, -1.0);
  writeWav(outWav, safe, { bits: 16 });
  const slots = prepared.map((p) => ({
    n: p.n,
    name: p.name,
    isRef: !!p.isRef,
    startSec: Number((p.startFrame / fs).toFixed(2)),
    endSec: Number((p.endFrame / fs).toFixed(2)),
    gainDb: Number(p.gainDb.toFixed(1)),
  }));
  return { wav: outWav, duration: Number((totalFrames / fs).toFixed(2)), slots };
}

// Direct A/B reel comparing a reference sound against candidates at matched loudness.
export function buildABReel(refEntry, candidateEntries, outWav, { interleaved = true, maxSec = 3.0, targetLufs = -18 } = {}) {
  const list = [];
  if (interleaved) {
    for (const c of candidateEntries) {
      list.push({ ...refEntry, n: 'REF', isRef: true });
      list.push({ ...c, isRef: false });
    }
  } else {
    list.push({ ...refEntry, n: 'REF', isRef: true });
    for (const c of candidateEntries) list.push({ ...c, isRef: false });
  }
  return buildContactReel(list, outWav, { maxSec, gapSec: 0.45, preGapSec: 0.16, targetLufs, normalize: true });
}

// Repetition / fatigue / combo-climb test: fires candidate(s) repeatedly with pitch & volume jitter.
export function buildBurstPreview(entries, outWav, { hits = 6, rateHz = 2.4, pitchSt = 1.0, volDb = 1.0, climbSt = 0, seed = 1, targetLufs = -18 } = {}) {
  const fs = REEL_RATE;
  const rand = mulberry32(seed);
  const takes = entries.map((e) => normalizeForListening(clipMaxDuration(toStereoRate(e.audio, fs), 2.5), { targetLufs }).audio);
  const stepFrames = Math.max(Math.round(0.08 * fs), Math.round(fs / Math.max(0.2, rateHz)));
  const rendered = [];
  let lastIdx = -1;
  let endMax = 0;

  for (let i = 0; i < hits; i++) {
    // NO_REPEATS when >= 2 takes
    let idx = 0;
    if (takes.length > 1) {
      do { idx = Math.floor(rand() * takes.length); } while (idx === lastIdx);
      lastIdx = idx;
    }
    const jitterPitch = pitchSt > 0 ? (rand() * 2 - 1) * pitchSt : 0;
    const totalPitch = jitterPitch + climbSt * i;
    const jitterVol = volDb > 0 ? (rand() * 2 - 1) * volDb : 0;
    const shifted = pitchShift(takes[idx], totalPitch);
    const start = Math.round(0.12 * fs) + i * stepFrames;
    endMax = Math.max(endMax, start + shifted.channels[0].length);
    rendered.push({ audio: shifted, start, gainLin: Math.pow(10, jitterVol / 20), take: idx + 1, pitchSt: totalPitch, volDb: jitterVol });
  }

  const totalFrames = endMax + Math.round(0.25 * fs);
  const out = { sampleRate: fs, channels: [new Float32Array(totalFrames), new Float32Array(totalFrames)] };
  for (const r of rendered) mixInto(out, r.audio, r.start, r.gainLin);
  writeWav(outWav, safetyLimit(out, -1.0), { bits: 16 });
  return {
    wav: outWav,
    duration: Number((totalFrames / fs).toFixed(2)),
    hits: rendered.map((r, i) => ({ hit: i + 1, take: r.take, atSec: Number((r.start / fs).toFixed(2)), pitchSt: Number(r.pitchSt.toFixed(2)), volDb: Number(r.volDb.toFixed(1)) })),
  };
}

// Tile a looping bed cleanly to length `totalFrames` with short crossfade at loop boundaries.
function tileBed(audio, totalFrames, fs) {
  const st = toStereoRate(audio, fs);
  const len = st.channels[0].length;
  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);
  if (!len) return { sampleRate: fs, channels: [outL, outR] };
  for (let i = 0; i < totalFrames; i++) {
    outL[i] = st.channels[0][i % len];
    outR[i] = st.channels[1][i % len];
  }
  // Gentle 80 ms fade-in & 250 ms fade-out of the overall preview.
  const fin = Math.min(Math.round(0.08 * fs), Math.floor(totalFrames * 0.1));
  const fout = Math.min(Math.round(0.25 * fs), Math.floor(totalFrames * 0.2));
  for (let i = 0; i < fin; i++) { const w = i / fin; outL[i] *= w; outR[i] *= w; }
  for (let i = 0; i < fout; i++) { const idx = totalFrames - fout + i; const w = 1 - i / fout; outL[idx] *= w; outR[idx] *= w; }
  return { sampleRate: fs, channels: [outL, outR] };
}

// Layer candidate(s) over the project's actual music + ambience beds at profile LUFS targets.
export function buildContextPreview(entries, bedAudio, ambAudio, outWav, { profile, category = 'sfx', leadSec = 1.6, gapSec = 1.0, tailSec = 1.3 } = {}) {
  const fs = REEL_RATE;
  const tEv = targetFor(profile, category);
  const tMus = targetFor(profile, 'music');
  const tAmb = targetFor(profile, 'ambience');

  // Fire at least 3 triggers (cycling through variations if multiple provided).
  const count = Math.max(3, entries.length);
  const triggers = [];
  let cursor = Math.round(leadSec * fs);
  for (let i = 0; i < count; i++) {
    const e = entries[i % entries.length];
    const st = clipMaxDuration(toStereoRate(e.audio, fs), 3.0);
    const norm = normalizeForListening(st, { targetLufs: tEv.lufs, ceilingDb: -1.5, measure: tEv.measure });
    triggers.push({ name: e.name, start: cursor, audio: norm.audio });
    cursor += Math.max(Math.round(0.55 * fs), norm.audio.channels[0].length) + Math.round(gapSec * fs);
  }
  const totalFrames = cursor + Math.round(tailSec * fs);
  const out = { sampleRate: fs, channels: [new Float32Array(totalFrames), new Float32Array(totalFrames)] };

  if (bedAudio) {
    const normBed = normalizeForListening(toStereoRate(bedAudio, fs), { targetLufs: tMus.lufs, ceilingDb: -2.0, measure: 'integrated' });
    mixInto(out, tileBed(normBed.audio, totalFrames, fs), 0, 1.0);
  }
  if (ambAudio) {
    const normAmb = normalizeForListening(toStereoRate(ambAudio, fs), { targetLufs: tAmb.lufs, ceilingDb: -3.0, measure: 'integrated' });
    mixInto(out, tileBed(normAmb.audio, totalFrames, fs), 0, 1.0);
  }
  for (const tr of triggers) mixInto(out, tr.audio, tr.start, 1.0);
  writeWav(outWav, safetyLimit(out, -1.0), { bits: 16 });
  return {
    wav: outWav,
    duration: Number((totalFrames / fs).toFixed(2)),
    targets: { event: tEv.lufs, music: bedAudio ? tMus.lufs : null, ambience: ambAudio ? tAmb.lufs : null },
    events: triggers.map((tr, i) => ({ idx: i + 1, name: tr.name, atSec: Number((tr.start / fs).toFixed(2)) })),
  };
}

export function formatReelMap(slots) {
  return slots.map((s) => `${s.isRef ? '[REF]' : `#${s.n}`} ${s.startSec.toFixed(2)}-${s.endSec.toFixed(2)}s "${s.name}"`).join(' | ');
}

// Continuous pitch-sweep audition for engines, skids, wind, and modulated loops.
// Sweeps playback pitch from fromPitch -> toPitch across `gears` acceleration steps + brief lift-off.
export function buildSweepPreview(audio, outWav, { fromPitch = 0.78, toPitch = 1.72, seconds = 6.0, gears = 3, targetLufs = -16 } = {}) {
  const fs = REEL_RATE;
  const st = toStereoRate(audio, fs);
  const srcL = st.channels[0], srcR = st.channels[1];
  const srcN = srcL.length;
  if (srcN < 64) throw new Error('buildSweepPreview: source audio too short');

  const total = Math.max(fs, Math.round(seconds * fs));
  const outL = new Float32Array(total);
  const outR = new Float32Array(total);
  const gCount = Math.max(1, Math.min(6, Math.round(gears)));
  const accelFrac = 0.84;

  let phase = 0;
  for (let i = 0; i < total; i++) {
    const u = i / total;
    let pitch;
    if (u < accelFrac) {
      const a = u / accelFrac; // 0..1 across gears
      const gPos = a * gCount;
      const gIdx = Math.min(gCount - 1, Math.floor(gPos));
      const gFrac = gPos - gIdx;
      const gFloor = fromPitch + (toPitch - fromPitch) * (gIdx / gCount) * 0.45;
      const gCeil = fromPitch + (toPitch - fromPitch) * (0.55 + 0.45 * ((gIdx + 1) / gCount));
      // Smooth slight clutch-drop ramp at the very start of gear 2+
      const ramp = gIdx > 0 && gFrac < 0.06 ? gFrac / 0.06 : 1.0;
      const smooth = Math.pow(gFrac, 0.82);
      pitch = gFloor + (gCeil - gFloor) * smooth * (0.94 + 0.06 * ramp);
    } else {
      // Smooth decel / lift-off
      const d = (u - accelFrac) / (1 - accelFrac);
      pitch = toPitch * (1 - d * 0.42);
    }

    const pMod = ((phase % srcN) + srcN) % srcN;
    const i1 = Math.floor(pMod);
    const t = pMod - i1;
    const i0 = (i1 - 1 + srcN) % srcN;
    const i2 = (i1 + 1) % srcN;
    const i3 = (i1 + 2) % srcN;
    const interp = (ch) => {
      const y0 = ch[i0], y1 = ch[i1], y2 = ch[i2], y3 = ch[i3];
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      return ((c3 * t + c2) * t + c1) * t + c0;
    };
    outL[i] = interp(srcL);
    outR[i] = interp(srcR);
    phase += pitch;
  }

  // Click-free fade-in / fade-out
  const fi = Math.round(0.06 * fs), fo = Math.round(0.18 * fs);
  for (let i = 0; i < fi; i++) { const w = i / fi; outL[i] *= w; outR[i] *= w; }
  for (let i = 0; i < fo; i++) { const idx = total - fo + i; const w = 1 - i / fo; outL[idx] *= w; outR[idx] *= w; }

  const norm = normalizeForListening({ sampleRate: fs, channels: [outL, outR] }, { targetLufs, ceilingDb: -1.2, measure: 'integrated' });
  writeWav(outWav, safetyLimit(norm.audio, -1.0), { bits: 16 });
  return { wav: outWav, duration: Number((total / fs).toFixed(2)), fromPitch, toPitch, gears: gCount };
}
