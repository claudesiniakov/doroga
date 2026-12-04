// Analysis pipeline: file -> samples -> descriptors + card PNG, cached by content hash.
// WAV (PCM/float) is parsed in Node. Ogg Vorbis, MP3 and compressed WAV are decoded by Godot (4.4+)
// in the private worker project, one batch per call: no ffmpeg needed. If ffmpeg happens to be on
// PATH it is NOT used for measurements (Godot's decoder is what the game plays).
import { existsSync, readFileSync, statSync, rmSync, mkdirSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { EXIT, AudioError, cacheDir, readJson, writeJson, sha256File, posix, timestamp } from './util.mjs';
import { readWav } from './wav.mjs';
import { describe } from './descriptors.mjs';
import { cardImage, writePng } from './plot.mjs';
import { requireGodot, runScript, workerProject } from './godot.mjs';
import { SCRIPTS_DIR } from './util.mjs';
import { workDir } from './project.mjs';

const ANALYSIS_VERSION = 6; // bump when descriptors change: invalidates the cache

function tryWav(file) {
  try { return readWav(file); } catch { return null; }
}

// Decode non-WAV files with Godot. Returns Map(file -> audio).
export async function decodeWithGodot(files, { godot, loop = null, renderSeconds = null, verbose = false } = {}) {
  const out = new Map();
  if (!files.length) return out;
  const g = godot ?? requireGodot(null);
  const dir = workerProject();
  const tmp = cacheDir('decode', `${timestamp()}_${process.pid}_${Math.random().toString(36).slice(2, 6)}`);
  const args = ['--files', files.map(posix).join('|'), '--out', posix(tmp)];
  if (loop) args.push('--loop', '--loop-offset', String(loop.offset ?? 0));
  if (renderSeconds) args.push('--render-seconds', String(renderSeconds));
  const r = await runScript(g, dir, 'res://decode.gd', args, { timeoutMs: 60000 + files.length * 20000, echo: verbose, logFile: join(tmp, 'decode.log') });
  const rep = readJson(join(tmp, 'decode_report.json'), null);
  if (!rep) throw new AudioError(r.code === EXIT.TIMEOUT ? EXIT.TIMEOUT : EXIT.ENGINE, `Godot decode produced no report (exit ${r.code}); log: ${join(tmp, 'decode.log')}`);
  for (const e of rep.files) {
    if (!e.ok) { out.set(e.path, { error: e.error ?? 'decode failed' }); continue; }
    const a = readWav(e.out);
    out.set(e.path, { ...a, decodedBy: 'godot', meta: e });
  }
  rmSync(tmp, { recursive: true, force: true });
  return out;
}

export async function loadAudioFiles(files, opt = {}) {
  const res = new Map();
  const toGodot = [];
  for (const f of files) {
    const a = extname(f).toLowerCase() === '.wav' ? tryWav(f) : null;
    if (a) res.set(f, a); else toGodot.push(f);
  }
  if (toGodot.length) {
    const dec = await decodeWithGodot(toGodot, opt);
    for (const [k, v] of dec) res.set(posix(k), v);
    for (const f of toGodot) if (!res.has(f) && res.has(posix(f))) res.set(f, res.get(posix(f)));
  }
  return res;
}

// files: [{ file, loop?, title? }] -> [{ file, desc, card, audio?, error?, sha256, bytes, format }]
export async function analyze(entries, opt = {}) {
  const cache = cacheDir('analysis');
  const results = entries.map((e) => {
    const sha = sha256File(e.file);
    const key = `${sha}_${e.loop ? 'L' : 'S'}_v${ANALYSIS_VERSION}`;
    return { ...e, sha256: sha, bytes: statSync(e.file).size, format: extname(e.file).slice(1).toLowerCase(), key, json: join(cache, `${key}.json`), card: join(cache, `${key}.png`) };
  });
  const need = results.filter((r) => opt.force || !existsSync(r.json) || !existsSync(r.card) || opt.keepAudio);
  const audio = await loadAudioFiles([...new Set(need.map((r) => r.file))], opt);
  for (const r of results) {
    if (need.includes(r)) {
      const a = audio.get(r.file) ?? audio.get(posix(r.file));
      if (!a || a.error) { r.error = a?.error ?? 'could not load'; continue; }
      const d = describe(a, { loop: !!r.loop });
      d.decodedBy = a.decodedBy ?? 'node';
      if (a.meta) d.godot = a.meta;
      writeJson(r.json, d);
      writePng(r.card, cardImage(a, {})); // no baked-in name: the cache is shared by identical files under different names
      r.desc = d;
      if (opt.keepAudio) r.audio = a;
    } else {
      r.desc = readJson(r.json);
    }
  }
  return results;
}

// Decode IMPORTED streams (res://) inside the user project: measures exactly what the game plays
// (after trim, mono, QOA/ADPCM, loop settings). renderSeconds > length renders through the loop point.
export async function decodeInProject(info, godot, resPaths, { renderSeconds = null, verbose = false } = {}) {
  const out = new Map();
  if (!resPaths.length) return out;
  const tmp = workDir(info.root, 'decode', `${timestamp()}_${Math.random().toString(36).slice(2, 6)}`);
  mkdirSync(tmp, { recursive: true });
  const args = ['--files', resPaths.join('|'), '--out', posix(tmp)];
  if (renderSeconds) args.push('--render-seconds', String(renderSeconds));
  const r = await runScript(godot, info.root, join(SCRIPTS_DIR, 'godot', 'decode.gd'), args, { timeoutMs: 60000 + resPaths.length * 20000, echo: verbose, logFile: join(tmp, 'decode.log') });
  const rep = readJson(join(tmp, 'decode_report.json'), null);
  if (!rep) throw new AudioError(r.code === EXIT.TIMEOUT ? EXIT.TIMEOUT : EXIT.ENGINE, `Godot decode (in project) produced no report (exit ${r.code}); log: ${join(tmp, 'decode.log')}`);
  for (const e of rep.files) out.set(e.path, e.ok ? { ...readWav(e.out), meta: e } : { error: e.error ?? 'decode failed' });
  rmSync(tmp, { recursive: true, force: true });
  return out;
}

export const AUDIO_EXTS = ['.wav', '.ogg', '.mp3'];
export { mkdirSync };
