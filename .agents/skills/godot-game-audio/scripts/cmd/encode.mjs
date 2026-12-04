// encode: WAV -> Ogg Vorbis with Godot itself (no ffmpeg). Godot's Movie Maker writes .ogv (Theora +
// Vorbis); the CLI keeps only the Vorbis pages. Needs a small window for ~1x the sound's duration.
//   audio encode <n|id|file.wav> [--loop] [--quality 0.6] [--out file.ogg]
// --loop: Movie Maker starts the audio ~1-2 ms late, so a plain loop would click. The encoder input is
// the loop followed by its own first `pad` seconds; importing with loop_offset = pad makes the wrap
// (end -> pad) continuous whatever that delay is. Verified here by rendering through the loop point.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { EXIT, die, say, posix, num, cacheDir, timestamp, Checks, slugify } from '../lib/util.mjs';
import { findProject, projectInfo, resToAbs } from '../lib/project.mjs';
import { resolveRef, itemFile, saveItem } from '../lib/items.mjs';
import { requireGodot, runScript, workerProject, setWorkerQuality } from '../lib/godot.mjs';
import { readWav, writeWav } from '../lib/wav.mjs';
import { demuxVorbis } from '../lib/ogg.mjs';
import { decodeWithGodot } from '../lib/analysis.mjs';
import { measureLoudness } from '../lib/loudness.mjs';
import { clickAt, lagOf } from '../lib/descriptors.mjs';

const FPS = 50; // 960 samples per frame at the 48 kHz movie mix rate

export async function run(opt) {
  if (opt._.length !== 1) die(EXIT.ARGS, 'usage: audio encode <n|id|file.wav> [--loop] [--quality 0.6] [--out file.ogg]');
  const root = findProject(opt.project ?? process.cwd());
  const info = root ? projectInfo(root) : null;
  let item = null, src;
  const r = resolveRef(root, opt._[0]);
  if (r.kind === 'file') src = r.file;
  else if (r.kind === 'res') src = resToAbs(root, r.res);
  else if (r.kind === 'item') { item = r.item; src = itemFile(item); }
  else die(EXIT.ARGS, `fetch ${opt._[0]} first (audio fetch ${opt._[0]})`);
  if (extname(src).toLowerCase() !== '.wav') die(EXIT.ARGS, `encode takes a WAV (got ${basename(src)})`);
  const loop = !!opt.loop || !!item?.loop;
  const quality = num(opt.quality, 0.6);
  const godot = requireGodot(info, opt.godot);
  const checks = new Checks();

  const a = readWav(src);
  const L = a.channels[0].length / a.sampleRate;
  const pad = loop ? Math.ceil((L + 0.05) * FPS) / FPS - L : 0;
  const total = loop ? L + pad : Math.ceil((L + 0.1) * FPS) / FPS;
  const frames = Math.round(total * FPS);
  const tmp = cacheDir('encode', `${timestamp()}_${process.pid}`);
  const input = join(tmp, 'input.wav');
  if (loop) {
    const padN = Math.round(pad * a.sampleRate);
    const ext = a.channels.map((ch) => { const o = new Float32Array(ch.length + padN); o.set(ch); for (let i = 0; i < padN; i++) o[ch.length + i] = ch[i % ch.length]; return o; });
    writeWav(input, { sampleRate: a.sampleRate, channels: ext }, { bits: 32 });
  } else writeWav(input, a, { bits: 32 });

  const worker = workerProject();
  setWorkerQuality(quality);
  const ogv = join(tmp, 'out.ogv');
  say(`AUDIO encode ${basename(src)} ${L.toFixed(3)} s${loop ? ` + ${(pad * 1000).toFixed(0)} ms loop pad` : ''} -> Movie Maker ${frames} frames @${FPS} fps (window)`);
  const res = await runScript(godot, worker, null, ['--wav', posix(input)], {
    windowed: true, timeoutMs: (total * 6 + 60) * 1000, logFile: join(tmp, 'encode.log'),
    extra: ['--write-movie', posix(ogv), '--fixed-fps', String(FPS), '--quit-after', String(frames), 'res://encode.tscn'],
  });
  if (!existsSync(ogv)) die(EXIT.ENGINE, `Movie Maker wrote no file (exit ${res.code}); log: ${join(tmp, 'encode.log')}`);
  const { ogg, samples } = demuxVorbis(readFileSync(ogv));
  const outFile = opt.out ? String(opt.out) : item ? join(item.dir, 'src', `${basename(item.main, extname(item.main))}.ogg`) : src.replace(/\.wav$/i, '.ogg');
  mkdirSync(join(outFile, '..'), { recursive: true });
  writeFileSync(outFile, ogg);
  const kbps = (ogg.length * 8) / total / 1000;
  say(`AUDIO OGG ${outFile} ${(ogg.length / 1024).toFixed(0)} KB, ${(samples / 48000).toFixed(3)} s, ~${kbps.toFixed(0)} kbps (quality ${quality})`);

  // ---- verify: decode the Ogg with Godot; loops are rendered through the wrap point with loop_offset = pad
  const dec = (await decodeWithGodot([outFile], { godot, loop: loop ? { offset: pad } : null, renderSeconds: loop ? total + Math.min(2, L) : null })).get(posix(outFile)) ?? null;
  if (!dec || dec.error) { checks.fail('decode', `Godot cannot decode the result: ${dec?.error ?? 'no output'}`); return checks.finish('encode'); }
  const fs = dec.sampleRate;
  const mSrc = measureLoudness(a, { lra: false });
  const decHead = { sampleRate: fs, channels: dec.channels.map((c) => c.subarray(0, Math.round(Math.min(total, dec.channels[0].length / fs) * fs))) };
  const mOgg = measureLoudness(decHead, { lra: false });
  const dL = mOgg.integrated - mSrc.integrated;
  (Math.abs(dL) <= 0.5 ? checks.pass.bind(checks) : checks.warn.bind(checks))('level', `Ogg ${mOgg.integrated.toFixed(2)} vs WAV ${mSrc.integrated.toFixed(2)} LUFS (${dL >= 0 ? '+' : ''}${dL.toFixed(2)} LU), true peak ${mOgg.truePeakDb.toFixed(1)} dBTP`);
  const srcAt = { sampleRate: a.sampleRate, channels: a.channels };
  const lagMs = a.sampleRate === fs ? lagOf(srcAt, dec, { len: Math.min(22050, a.channels[0].length), maxLag: Math.round(0.05 * fs) }) / fs * 1000 : null;
  if (lagMs !== null) say(`AUDIO encoder start delay ${lagMs.toFixed(2)} ms${loop ? ' (absorbed by loop_offset)' : ''}`);
  if (loop) {
    const wrap = Math.round(total * fs);
    const ratio = clickAt(dec, wrap);
    const lvl = (s, e) => { let acc = 0; const m = dec.channels[0]; for (let i = s; i < e; i++) acc += m[i] * m[i]; return 10 * Math.log10(acc / Math.max(1, e - s) + 1e-20); };
    const w = Math.round(0.05 * fs);
    const jump = Math.abs(lvl(wrap - w, wrap) - lvl(wrap, wrap + w));
    const bed = item?.category === 'ambience';
    if (ratio > 3 || (bed && jump > 6)) checks.fail('loop_seam', `wrap at ${total.toFixed(3)} s -> loop_offset ${pad.toFixed(3)} s: click x${ratio.toFixed(1)}, level jump ${jump.toFixed(1)} dB`);
    else checks.pass('loop_seam', `wrap at ${total.toFixed(3)} s -> loop_offset ${pad.toFixed(3)} s rendered by Godot: click x${ratio.toFixed(1)} (<=1.5 smooth), level jump ${jump.toFixed(1)} dB`);
    say(`AUDIO import with: loop=true loop_offset=${pad.toFixed(4)} (audio import sets it from the item)`);
  }
  if (item) {
    item.encoded = { ogg: basename(outFile), loopOffset: loop ? Number(pad.toFixed(6)) : 0, seconds: total, quality, kbps: Math.round(kbps), delayMs: lagMs };
    saveItem(root, item);
  }
  if (!opt.keep) rmSync(tmp, { recursive: true, force: true });
  return checks.finish(`encode ${basename(outFile)} (${(statSync(outFile).size / 1024).toFixed(0)} KB)`);
}
export { slugify };
