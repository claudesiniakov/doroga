// fetch: bring candidates into <project>/.godot/audio_kit/items/<id>/src (never into res://): render
// synth candidates, copy pack files, download Freesound previews/originals; or adopt a local file:
//   audio fetch <n|id>... [--force]
//   audio fetch C:/dl/door.ogg --license cc-by --author "Name" --url https://... [--name door_open] [--category sfx]
// Then reviews them (descriptors + gates + sheet).
import { existsSync, rmSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { EXIT, die, say, slugify, posix, sha256File, clamp } from '../lib/util.mjs';
import { requireProject, loadProfile, targetFor } from '../lib/project.mjs';
import { resolveRef, itemDir, saveItem, loadItem, itemFile, saveLastSearch } from '../lib/items.mjs';
import { download } from '../lib/http.mjs';
import { normalizeLicense, checkPolicy } from '../lib/license.mjs';
import { writeWav } from '../lib/wav.mjs';
import { measureLoudness, levelFor } from '../lib/loudness.mjs';
import { sourceOf } from '../sources/index.mjs';
import * as synth from '../sources/synth.mjs';
import { musicLoop, babble } from '../lib/loopgen.mjs';
import { review } from '../lib/review.mjs';
import { assertNotRef } from '../lib/ref_extract.mjs';

export async function run(opt) {
  if (!opt._.length) die(EXIT.ARGS, 'usage: audio fetch <n|id|file>... [--license l --author a --url u for local files] [--force]');
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const items = [];
  let failed = 0;
  for (const ref of opt._) {
    try { items.push(await fetchOne(info, profile, ref, opt)); } catch (e) { failed++; say(`AUDIO FAIL ${ref}: ${e.message}`); }
  }
  if (items.length) {
    await review(info.root, profile, items.map((it, i) => ({ n: it.n ?? i + 1, file: itemFile(it), name: it.candidate.name, category: it.category, loop: it.loop, license: it.candidate.license, source: it.candidate.source, item: it })),
      { title: `fetched ${items.length}`, verbose: !!opt.verbose, browser: opt.browser });
    // Local files were never in a search, so the #n printed above would not resolve later: record them as the
    // last search (only when no ref came from one) and print the ids, which always work.
    if (!opt._.some((r) => /^#?\d+$/.test(String(r)))) {
      saveLastSearch(info.root, { query: `fetch ${opt._.join(' ')}`, candidates: items.map((it, i) => ({ ...it.candidate, n: it.n ?? i + 1 })) });
    }
    say(`AUDIO NEXT audio import ${items.map((it) => `"${it.id}"`).join(' ')} --name <slug> --category <sfx|ui|music|voice|ambience> [--event <id>]`);
  }
  say(`AUDIO RESULT ${failed ? 'FAIL' : 'PASS'} fetched ${items.length}, failed ${failed}`);
  return failed ? EXIT.SETUP : EXIT.OK;
}

// Synth candidates are normalised as a family: the base (k = 0) is brought to the category target
// (peak kept <= -1 dBFS) and every variation gets the SAME gain, so variations keep their natural
// level differences (the bank measures them).
export function renderSynth(c, profile) {
  if (c.babble) {
    const a = babble({ seconds: c.seconds, pitch: c.pitch, seed: c.seed });
    const t = targetFor(profile, 'voice');
    const m = measureLoudness(a, { truePeak: false, lra: false });
    const g = Math.min(Math.pow(10, (t.lufs - m.integrated) / 20), Math.pow(10, -1.5 / 20) / 0.89);
    return { audio: { sampleRate: a.sampleRate, channels: a.channels.map((ch) => ch.map((v) => v * g)) } };
  }
  if (c.loop && !c.preset) {
    const a = musicLoop({ mood: c.mood, bars: c.bars, bpm: c.bpm, seed: c.seed, layers: c.layers, normalize: !c.stem });
    const t = targetFor(profile, 'music');
    const ref = c.stem ? musicLoop({ mood: c.mood, bars: c.bars, bpm: c.bpm, seed: c.seed, normalize: false }) : a;
    const m = measureLoudness(ref, { truePeak: false, lra: false });
    let g = Math.pow(10, (t.lufs - m.integrated) / 20);
    const peak = Math.max(...ref.channels.map((ch) => ch.reduce((x, v) => Math.max(x, Math.abs(v)), 0)));
    g = Math.min(g, Math.pow(10, -1.5 / 20) / peak);
    return { audio: { sampleRate: a.sampleRate, channels: a.channels.map((ch) => ch.map((v) => v * g)) }, meta: a.meta };
  }
  const p = synth.preset(c.preset);
  if (!p) throw new Error(`unknown synth preset ${c.preset}`);
  const vOpts = { seed: c.seed, key: c.key, brightness: c.brightness, decay: c.decay, climb: c.climb, mood: c.mood };
  const base = synth.renderVariant(p, { ...vOpts, k: 0, climb: 0 });
  const v = c.k || c.climb ? synth.renderVariant(p, { ...vOpts, k: c.k }) : base;
  const t = targetFor(profile, c.category ?? p.category ?? 'sfx');
  const m = measureLoudness({ sampleRate: base.sampleRate, channels: [base.samples] }, { truePeak: false, lra: false });
  const lvl = levelFor(m, t.measure);
  let gdb = Number.isFinite(lvl) ? t.lufs - lvl : 0;
  const peak = Math.max(1e-9, ...[base.samples, v.samples].map((s) => s.reduce((x, y) => Math.max(x, Math.abs(y)), 0)));
  gdb = Math.min(gdb, -1 - 20 * Math.log10(peak));
  const g = Math.pow(10, clamp(gdb, -40, 40) / 20);
  return { audio: { sampleRate: v.sampleRate, channels: [v.samples.map((x) => x * g)] }, params: v.params };
}

export async function fetchOne(info, profile, ref, opt = {}) {
  assertNotRef(ref, 'audio fetch');
  const r = resolveRef(info.root, ref);
  if (r.kind === 'ref') assertNotRef(r.file ?? ref, 'audio fetch');
  if (r.kind === 'file') return adoptFile(info, profile, r.file, opt);
  if (r.kind === 'res') die(EXIT.ARGS, `${ref} is already in the project (inspect it instead)`);
  const c = r.candidate ?? r.item.candidate;
  const existing = loadItem(info.root, c.id);
  if (existing && !opt.force && existsSync(itemFile(existing))) return { ...existing, n: c.n ?? existing.n };
  const pol = checkPolicy(c.license, profile.license?.allow);
  if (!pol.ok && !opt['allow-license']) throw new Error(`${pol.reason}; --allow-license only for a throwaway prototype`);
  const dir = itemDir(info.root, c.id);
  const srcDir = join(dir, 'src');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(srcDir, { recursive: true });
  let main, note = null, extra = {};
  if (c.source === 'synth') {
    const out = renderSynth(c, profile);
    main = `${slugify(c.name)}.wav`;
    writeWav(join(srcDir, main), out.audio, { bits: 16 });
    extra = { params: out.params ?? null, music: out.meta ? { bpm: out.meta.bpm, beatCount: out.meta.beatCount, barBeats: out.meta.beatsPerBar } : null };
  } else {
    const src = sourceOf(c.id);
    if (!src) throw new Error(`no source for ${c.id}`);
    const res = await src.resolve(c);
    if (res.main.file) {
      main = basename(res.main.file);
      copyFileSync(res.main.file, join(srcDir, main));
    } else {
      main = basename(res.main.path);
      await download(res.main.url, join(srcDir, main), { headers: res.headers ?? {} });
      const head = readFileSync(join(srcDir, main)).subarray(0, 4).toString('latin1');
      if (!['OggS', 'RIFF', 'ID3\u0003', 'ID3\u0004'].includes(head) && !head.startsWith('ID3') && !(head.charCodeAt(0) === 0xff)) throw new Error(`downloaded file is not audio (starts with ${JSON.stringify(head)})`);
      note = res.note ?? null;
      extra = { original: !!res.original };
    }
  }
  const item = {
    id: c.id, n: c.n, candidate: c, dir, main, sha256: sha256File(join(srcDir, main)), fetched: new Date().toISOString(),
    category: opt.category ?? c.category ?? 'sfx', loop: !!c.loop, note, ...extra,
  };
  if (note) say(`AUDIO NOTE ${c.id}: ${note}`);
  saveItem(info.root, item);
  return item;
}

function adoptFile(info, profile, file, opt) {
  const name = opt.name ?? basename(file, extname(file));
  const lic = normalizeLicense(opt.license);
  if (lic === 'unknown') throw new Error('a local file needs --license (cc0, cc-by, own, royalty-free, ...) plus --author and --url for attribution');
  const c = { id: `file:${slugify(name)}`, source: 'file', sourceId: posix(file), name, author: opt.author ?? null, url: opt.url ?? null, license: lic, licenseLabel: opt['license-label'] ?? opt.license, category: opt.category ?? 'sfx', loop: !!opt.loop };
  const pol = checkPolicy(lic, profile.license?.allow);
  if (!pol.ok && !opt['allow-license']) throw new Error(pol.reason);
  const dir = itemDir(info.root, c.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  const main = basename(file);
  copyFileSync(file, join(dir, 'src', main));
  const item = { id: c.id, n: 1, candidate: c, dir, main, sha256: sha256File(join(dir, 'src', main)), fetched: new Date().toISOString(), category: c.category, loop: c.loop };
  saveItem(info.root, item);
  return item;
}
