// import: put accepted sounds into res:// non-destructively and prove Godot imported them as intended.
//   audio import <n|id>... --name <slug> --category sfx|ui|voice|music|ambience|stinger
//                [--event <id>] [--frequent] [--spatial none|auto|2d|3d] [--loop] [--mono|--stereo] [--no-trim]
//                [--bpm n --beats n --bar-beats 4 --loop-offset s] [--format wav|ogg] [--force]
// Several refs = variations of one event: res://audio/<category>/<name>/<name>_1.wav, _2.wav ...
// The original bytes are copied unchanged; trim/mono/compression/loop live in the .import file
// (Godot applies them at import time). Level is NOT baked: `audio bank` sets the event gain.
// Records provenance (assets.manifest.json + CREDITS.md) and adds the event to docs/audio/sound-bank.json.
import { existsSync, mkdirSync, copyFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { EXIT, die, say, warn, slugify, posix, num, readJson, Checks } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, isLoopCategory, isOneShotCategory, CATEGORIES } from '../lib/project.mjs';
import { resolveRef, itemFile, saveItem } from '../lib/items.mjs';
import { prepareProject, importProject, runTool } from '../lib/godot.mjs';
import { checkPolicy, LICENSES } from '../lib/license.mjs';
import { loadManifest, upsertAssets, writeCredits, removeAssetsUnder } from '../lib/manifest.mjs';
import { importText, importParams, parseImport, dropFsCache } from '../lib/importfile.mjs';
import { loadSpec, saveSpec, upsertEvent } from '../lib/bankspec.mjs';
import { analyze } from '../lib/analysis.mjs';
import { fetchOne } from './fetch.mjs';
import { assertNotRef } from '../lib/ref_extract.mjs';

export async function run(opt) {
  if (!opt._.length || !opt.name || !opt.category) die(EXIT.ARGS, 'usage: audio import <n|id>... --name <slug> --category sfx|ui|voice|music|ambience|stinger [--event id] [--frequent] [--loop] [--force]');
  const category = String(opt.category);
  if (!CATEGORIES().includes(category)) die(EXIT.ARGS, `--category one of ${CATEGORIES().join(', ')}`);
  const info = requireProject(opt);
  const { profile, exists: hasProfile, path: profilePath } = loadProfile(info.root, opt.profile);
  if (!hasProfile) warn(`no audio profile yet (${profilePath}): defaults used (audio profile init)`);
  const name = slugify(opt.name);
  const loop = opt.loop === true || (opt.loop !== 'false' && isLoopCategory(category) && opt.loop !== false);
  const checks = new Checks();

  // ---- resolve items (fetch if needed)
  const items = [];
  for (const ref of opt._) {
    assertNotRef(ref, 'audio import');
    const r = resolveRef(info.root, ref);
    if (r.kind === 'ref') assertNotRef(r.file ?? ref, 'audio import');
    if (r.kind === 'res') die(EXIT.ARGS, `${ref} is already in the project`);
    items.push(r.kind === 'item' ? r.item : await fetchOne(info, profile, ref, opt));
  }
  // ---- license gate (all or nothing)
  for (const it of items) {
    const pol = checkPolicy(it.candidate.license, profile.license?.allow);
    if (!pol.ok && !opt['allow-license']) die(EXIT.CHECKS, `${it.id}: ${pol.reason}`);
  }
  // ---- measure sources (descriptors decide mono/trim)
  const srcFiles = items.map((it) => pickFile(it, opt, category));
  const an = await analyze(srcFiles.map((f) => ({ file: f, loop })));

  // ---- destination
  const importDir = (profile.import?.dir ?? 'res://audio').replace(/\/$/, '');
  const destRes = `${importDir}/${category}/${name}`;
  const dest = resToAbs(info.root, destRes);
  const manifest = loadManifest(info.root, profile);
  if (existsSync(dest) && readdirSync(dest).length) {
    const ours = manifest.assets.some((a) => a.res.startsWith(destRes + '/'));
    if (!opt.force) die(EXIT.ARGS, `${destRes} already exists (pass --force to replace it, or another --name)`);
    if (!ours) die(EXIT.ARGS, `${destRes} exists and was not created by audio import: refusing to touch it`);
    for (const f of readdirSync(dest)) rmSync(join(dest, f), { force: true, recursive: true });
    removeAssetsUnder(info.root, profile, destRes);
    dropFsCache(info.root);
  }
  mkdirSync(dest, { recursive: true });

  const entries = [];
  items.forEach((it, i) => {
    const src = srcFiles[i];
    const ext = extname(src).toLowerCase();
    const fname = items.length > 1 ? `${name}_${i + 1}${ext}` : `${name}${ext}`;
    const abs = join(dest, fname);
    const res = `${destRes}/${fname}`;
    copyFileSync(src, abs);
    const d = an[i].desc ?? {};
    const oneShot = isOneShotCategory(category) && !loop;
    const stereoSrc = (d.channels ?? 1) > 1;
    const mono = !!opt.mono || (!opt.stereo && profile.import?.mono_sfx !== false && ['sfx', 'ui', 'tick', 'voice'].includes(category) && (!stereoSrc || d.correlation > 0.9 || opt.spatial === '3d'));
    const trim = oneShot && !opt['no-trim'] && profile.import?.trim_sfx !== false && ((d.headSilence ?? 0) > 0.01 || (d.tailSilence ?? 0) > 0.05);
    const music = it.music ?? {};
    const loopOffset = num(opt['loop-offset'], it.encoded?.loopOffset ?? 0);
    // Godot loops an Ogg/MP3 at beat_count * 60 / bpm when beat_count > 0, ignoring the file end
    // (verified 4.7.1). Files encoded with the loop pad must wrap at the file end: beat_count stays 0.
    let beats = num(opt.beats, music.beatCount ?? 0);
    if (ext !== '.wav' && loopOffset > 0 && beats > 0 && opt.beats === undefined) { beats = 0; say(`AUDIO NOTE ${fname}: beat_count left at 0 (loop wraps at the file end, loop_offset ${loopOffset} s); bpm/bar_beats still give the bar grid`); }
    const p = importParams(ext, {
      mono, trim, loop, compress: profile.import?.sfx_compress ?? 'qoa', maxRate: (d.sampleRate ?? 0) > 48000 ? 48000 : null,
      loopOffset,
      bpm: num(opt.bpm, music.bpm ?? 0), beats, barBeats: num(opt['bar-beats'], music.barBeats ?? 4),
    });
    writeFileSync(abs + '.import', importText(res, p), 'utf8');
    const mods = [];
    if (mono && stereoSrc) mods.push('converted to mono');
    if (trim) mods.push('leading/trailing silence trimmed');
    if (it.encoded && ext === '.ogg') mods.push('encoded to Ogg Vorbis');
    if (it.candidate.source !== 'synth') mods.push('level set at playback (sound bank), file unchanged');
    entries.push({ it, res, abs, ext, params: p, mods, desc: d });
    say(`AUDIO copy ${posix(src)} -> ${res}  [${Object.entries(p).filter(([k]) => /mono|trim|loop|compress|bpm|beat/.test(k)).map(([k, v]) => `${k}=${v}`).join(' ')}]`);
  });

  // ---- import + verify through Godot
  const { godot } = prepareProject(info, opt);
  dropFsCache(info.root);
  const imp = importProject(godot, info.root);
  if (!imp.ok) checks.fail('import', `godot --import failed (${imp.errors.slice(0, 3).join(' | ')})`);
  for (const e of entries) {
    const pi = parseImport(e.abs + '.import');
    const artifact = pi?.path ? resToAbs(info.root, pi.path) : null;
    if (!pi || pi.valid === false || !artifact || !existsSync(artifact)) checks.fail('import', `${e.res}: not imported (valid=${pi?.valid}, artifact ${artifact ?? 'none'})`);
  }
  const dumpOut = join(info.root, '.godot', 'audio_kit', 'dump_import.json');
  await runTool(godot, info.root, 'dump', ['--streams', entries.map((e) => e.res).join('|'), '--out', posix(dumpOut)], { echo: !!opt.verbose });
  const dump = readJson(dumpOut, { streams: [] });
  for (const e of entries) {
    const s = dump.streams.find((x) => x.path === e.res);
    if (!s?.ok) { checks.fail('load', `${e.res}: Godot cannot load the imported stream`); continue; }
    const got = [];
    if (e.ext === '.wav') {
      if (e.params['edit/loop_mode'] === 2 && s.loop_mode !== 1) checks.fail('loop', `${e.res}: expected forward loop, got loop_mode ${s.loop_mode}`);
      if (e.params['edit/loop_mode'] === 1 && s.loop_mode !== 0) checks.fail('loop', `${e.res}: expected no loop, got loop_mode ${s.loop_mode}`);
      if (e.params['force/mono'] && s.stereo) checks.fail('mono', `${e.res}: expected mono`);
      const fmt = ['8-bit', '16-bit', 'IMA-ADPCM', 'QOA'][s.format] ?? s.format;
      got.push(`${s.stereo ? 'stereo' : 'mono'} ${fmt} ${s.mix_rate} Hz loop_mode ${s.loop_mode}`);
    } else {
      if (!!e.params.loop !== !!s.loop) checks.fail('loop', `${e.res}: expected loop=${e.params.loop}, got ${s.loop}`);
      got.push(`loop=${s.loop} offset=${s.loop_offset} bpm=${s.bpm} beats=${s.beat_count}/${s.bar_beats}`);
    }
    checks.pass('imported', `${e.res}: ${s.class} ${Number(s.length).toFixed(3)} s, ${got.join(', ')}`);
  }

  // ---- provenance
  const assets = entries.map((e) => {
    const c = e.it.candidate;
    const L = LICENSES[c.license] ?? LICENSES.unknown;
    return {
      res: e.res, id: c.id, name: c.name, author: c.author ?? null, url: c.url ?? null, source: c.source,
      sourceName: c.source === 'pack' ? `pack ${c.pack}` : c.source === 'freesound' ? `Freesound${e.it.original === false ? ' (HQ preview)' : ''}` : c.source,
      license: c.license, licenseLabel: c.licenseLabel ?? L.label, attributionRequired: L.attribution,
      sha256: e.it.sha256, category, event: category === 'music' ? null : (opt.event ?? name), modifications: e.mods,
      loudness: { momentaryMax: e.desc.momentaryMax ?? null, integrated: e.desc.integrated ?? null, truePeak: e.desc.truePeakDb ?? null },
    };
  });
  const m = upsertAssets(info.root, profile, assets);
  const credits = writeCredits(info.root, profile, m);
  for (const e of entries) { e.it.imported = { res: e.res, at: new Date().toISOString() }; saveItem(info.root, e.it); }

  // ---- bank spec
  let eventLine = '';
  if (category !== 'music') {
    const { spec, raw, path } = loadSpec(info.root, profile);
    const evId = opt.event ?? name;
    const frequent = !!opt.frequent || items.some((it) => it.candidate.frequent);
    upsertEvent(spec, evId, profile, { category, variations: entries.map((e) => e.res), frequent, spatial: opt.spatial ?? 'auto' });
    saveSpec(path, spec, raw);
    eventLine = `event "${evId}" (${entries.length} variation(s)) in ${posix(path)}: run audio bank`;
    if (frequent && entries.length < (profile.variations?.frequent_min ?? 3)) checks.warn('variations', `"${evId}" is frequent but has ${entries.length} variation(s) (< ${profile.variations?.frequent_min ?? 3}): repetition fatigue`);
  } else eventLine = 'music: reference these files from a music spec (audio music <spec>)';

  say(`AUDIO files ${destRes}/ (${entries.length})`);
  say(`AUDIO credits ${credits}${assets.some((a) => a.attributionRequired) ? ' (attribution REQUIRED: ship CREDITS.md / a credits screen)' : ''}`);
  say(`AUDIO ${eventLine}`);
  return checks.finish(`import ${destRes}`);
}

// The file to import: the Ogg made by `audio encode` for music/ambience/voice (or --format ogg), else the source.
function pickFile(it, opt, category) {
  const wantOgg = opt.format === 'ogg' || (opt.format !== 'wav' && ['music', 'ambience', 'voice'].includes(category));
  if (wantOgg && it.encoded?.ogg && existsSync(join(it.dir, 'src', it.encoded.ogg))) return join(it.dir, 'src', it.encoded.ogg);
  return itemFile(it);
}
export { dirname };
