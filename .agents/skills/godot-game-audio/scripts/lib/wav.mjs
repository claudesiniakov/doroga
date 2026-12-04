// WAV read/write without dependencies. Reads PCM 8/16/24/32-bit, IEEE float 32/64 and
// WAVE_FORMAT_EXTENSIBLE; parses the 'smpl' chunk (loop points). Audio is returned as one
// Float32Array per channel in [-1, 1] (int formats) or as stored (float formats may exceed 1.0).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const FMT_PCM = 1, FMT_FLOAT = 3, FMT_EXT = 0xfffe;

export function parseWav(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') {
    throw new Error('not a RIFF/WAVE file');
  }
  let o = 12;
  let fmt = null, data = null, loops = [];
  while (o + 8 <= buf.length) {
    const id = buf.toString('latin1', o, o + 4);
    let size = buf.readUInt32LE(o + 4);
    const start = o + 8;
    if (start + size > buf.length) size = buf.length - start; // truncated file: take what is there
    if (id === 'fmt ') {
      let format = buf.readUInt16LE(start);
      const channels = buf.readUInt16LE(start + 2);
      const sampleRate = buf.readUInt32LE(start + 4);
      const bits = buf.readUInt16LE(start + 14);
      if (format === FMT_EXT && size >= 26) format = buf.readUInt16LE(start + 24); // SubFormat GUID first 2 bytes
      fmt = { format, channels, sampleRate, bits };
    } else if (id === 'data') {
      data = { start, size };
    } else if (id === 'smpl' && size >= 36) {
      const n = buf.readUInt32LE(start + 28);
      for (let i = 0; i < n && start + 36 + i * 24 + 24 <= start + size; i++) {
        const b = start + 36 + i * 24;
        loops.push({ type: buf.readUInt32LE(b + 4), start: buf.readUInt32LE(b + 8), end: buf.readUInt32LE(b + 12) });
      }
    }
    o = start + size + (size & 1);
  }
  if (!fmt) throw new Error('WAV without fmt chunk');
  if (!data) throw new Error('WAV without data chunk');
  const { format, channels, sampleRate, bits } = fmt;
  if (![FMT_PCM, FMT_FLOAT].includes(format)) throw new Error(`unsupported WAV encoding ${format} (PCM and IEEE float only; ADPCM/QOA must be decoded by Godot)`);
  const bps = bits / 8;
  const frames = Math.floor(data.size / (bps * channels));
  const ch = Array.from({ length: channels }, () => new Float32Array(frames));
  let p = data.start;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      let v;
      if (format === FMT_FLOAT) v = bits === 64 ? buf.readDoubleLE(p) : buf.readFloatLE(p);
      else if (bits === 8) v = (buf[p] - 128) / 128;
      else if (bits === 16) v = buf.readInt16LE(p) / 32768;
      else if (bits === 24) v = buf.readIntLE(p, 3) / 8388608;
      else if (bits === 32) v = buf.readInt32LE(p) / 2147483648;
      else throw new Error(`unsupported bit depth ${bits}`);
      ch[c][i] = v;
      p += bps;
    }
  }
  return { sampleRate, channels: ch, frames, bits, float: format === FMT_FLOAT, loops };
}

export const readWav = (file) => parseWav(readFileSync(file));

// Write a WAV: bits 16 | 24 (int PCM) or 32 (IEEE float). Optional loop -> 'smpl' chunk (forward loop).
export function encodeWav({ sampleRate, channels }, { bits = 16, loop = null } = {}) {
  const nch = channels.length;
  const frames = channels[0].length;
  const float = bits === 32;
  const bps = bits / 8;
  const dataSize = frames * nch * bps;
  const smplSize = loop ? 36 + 24 : 0;
  const total = 12 + 8 + 16 + 8 + dataSize + (dataSize & 1) + (loop ? 8 + smplSize : 0);
  const b = Buffer.alloc(total);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(total - 8, 4); b.write('WAVE', 8, 'latin1');
  b.write('fmt ', 12, 'latin1'); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(float ? FMT_FLOAT : FMT_PCM, 20); b.writeUInt16LE(nch, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * nch * bps, 28);
  b.writeUInt16LE(nch * bps, 32); b.writeUInt16LE(bits, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(dataSize, 40);
  let p = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      const v = channels[c][i];
      if (float) b.writeFloatLE(v, p);
      else if (bits === 16) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), p);
      else if (bits === 24) b.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(v * 8388608))), p, 3);
      else throw new Error(`unsupported bits ${bits}`);
      p += bps;
    }
  }
  p += dataSize & 1;
  if (loop) {
    b.write('smpl', p, 'latin1'); b.writeUInt32LE(smplSize, p + 4);
    const s = p + 8;
    b.writeUInt32LE(Math.round(1e9 / sampleRate), s + 8); // sample period ns
    b.writeUInt32LE(60, s + 12); // MIDI unity note
    b.writeUInt32LE(1, s + 28); // one loop
    b.writeUInt32LE(0, s + 36); b.writeUInt32LE(0, s + 40); // cue id, type forward
    b.writeUInt32LE(loop.start ?? 0, s + 44); b.writeUInt32LE(loop.end ?? frames - 1, s + 48);
  }
  return b;
}

export function writeWav(file, audio, opts = {}) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, encodeWav(audio, opts));
  return file;
}

// Helpers on {sampleRate, channels}
export const durationOf = (a) => a.channels[0].length / a.sampleRate;
export function monoMix(a) {
  if (a.channels.length === 1) return a.channels[0];
  const n = a.channels[0].length;
  const out = new Float32Array(n);
  for (const ch of a.channels) for (let i = 0; i < n; i++) out[i] += ch[i] / a.channels.length;
  return out;
}
export function gain(a, db) {
  const g = Math.pow(10, db / 20);
  return { ...a, channels: a.channels.map((c) => c.map((v) => v * g)) };
}
