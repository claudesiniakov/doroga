// listen: render compact, loudness-matched listening reels for the agent's ears (read_file).
//   audio listen <ref1> <ref2>... [--max-sec 3] [--no-normalize]
//   audio listen ab --ref <ref_clip> <cand1> <cand2>... [--sequential]
//   audio listen burst <cand1> [cand2...] [--hits 6] [--rate 2.4] [--pitch-st 1.0] [--vol-db 1.0] [--climb-st 0]
//   audio listen context <cand1> [cand2...] --bed <music> [--amb <ambience>] [--category sfx|ui|stinger]
import { join, basename, extname } from 'node:path';
import { EXIT, die, say, num, cacheDir, timestamp } from '../lib/util.mjs';
import { findProject, loadProfile, resToAbs, workDir } from '../lib/project.mjs';
import { resolveRef, itemFile } from '../lib/items.mjs';
import { loadAudioFiles } from '../lib/analysis.mjs';
import { fetchOne } from './fetch.mjs';
import { buildContactReel, buildABReel, buildBurstPreview, buildContextPreview, buildSweepPreview, formatReelMap } from '../lib/reel.mjs';

async function resolveToFile(root, profile, ref, opt) {
  const r = resolveRef(root, ref);
  if (r.kind === 'file') return { file: r.file, name: r.name ?? basename(r.file, extname(r.file)), category: opt.category ?? 'sfx' };
  if (r.kind === 'res') return { file: resToAbs(root, r.res), name: r.res, category: opt.category ?? 'sfx' };
  if (r.kind === 'ref') return { file: r.file, name: r.name, category: r.role ?? 'sfx', isRef: true };
  let item = r.item;
  if (!item) {
    if (!root) die(EXIT.ARGS, `candidate ${ref} needs a project (--project) or already-fetched item`);
    item = await fetchOne({ root }, profile, ref, opt);
  }
  return { file: itemFile(item), name: item.candidate.name, n: r.candidate?.n ?? item.n, category: opt.category ?? item.category ?? 'sfx' };
}

function outPath(root, prefix) {
  const dir = root ? workDir(root, 'reels') : cacheDir('reels');
  return join(dir, `${prefix}_${timestamp()}_${Math.random().toString(36).slice(2, 6)}.wav`);
}

export async function run(opt) {
  if (!opt._.length) {
    die(EXIT.ARGS, 'usage: audio listen [ab|burst|context] <refs...> [--ref <ref>] [--bed <music>] [--hits 6]');
  }
  const root = findProject(opt.project ?? process.cwd());
  const { profile } = loadProfile(root, opt.profile);
  const first = opt._[0];
  const mode = ['ab', 'burst', 'context', 'sweep'].includes(first) ? first : 'reel';
  const refs = mode === 'reel' ? opt._ : opt._.slice(1);

  if (mode === 'sweep') {
    if (!refs.length) die(EXIT.ARGS, 'usage: audio listen sweep <loop_ref> [--from-pitch 0.78] [--to-pitch 1.72] [--seconds 6] [--gears 3]');
    const m = await resolveToFile(root, profile, refs[0], opt);
    const loaded = await loadAudioFiles([m.file], { godot: opt.godot });
    const a = loaded.get(m.file);
    if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${m.file}: ${a?.error ?? 'unknown'}`);
    const res = buildSweepPreview(a, outPath(root, 'sweep'), {
      fromPitch: num(opt['from-pitch'], 0.78),
      toPitch: num(opt['to-pitch'], 1.72),
      seconds: num(opt.seconds, 6.0),
      gears: num(opt.gears, 3),
    });
    say(`AUDIO REEL ${res.wav}`);
    say(`AUDIO SWEEP "${m.name}" pitch ${res.fromPitch}x -> ${res.toPitch}x across ${res.gears} gear(s), ${res.duration} s`);
    say('AUDIO NOTE Listen via read_file: check for chainsaw buzz, shrill resonance at high RPM, helicopter pumping, or seam clicks.');
    say('AUDIO RESULT PASS listen sweep');
    return EXIT.OK;
  }

  if (mode === 'ab') {
    if (!opt.ref || !refs.length) die(EXIT.ARGS, 'usage: audio listen ab --ref <ref_clip> <cand1> [cand2...] [--sequential]');
    const refMeta = await resolveToFile(root, profile, opt.ref, opt);
    const candMetas = [];
    for (let i = 0; i < refs.length; i++) {
      const m = await resolveToFile(root, profile, refs[i], opt);
      candMetas.push({ ...m, n: m.n ?? i + 1 });
    }
    const files = [refMeta.file, ...candMetas.map((c) => c.file)];
    const loaded = await loadAudioFiles(files, { godot: opt.godot });
    const get = (f) => { const a = loaded.get(f); if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${f}: ${a?.error ?? 'unknown'}`); return a; };
    const res = buildABReel(
      { ...refMeta, audio: get(refMeta.file), isRef: true },
      candMetas.map((c) => ({ ...c, audio: get(c.file) })),
      outPath(root, 'ab'),
      { interleaved: !opt.sequential, maxSec: num(opt['max-sec'], 3.0) },
    );
    say(`AUDIO REEL ${res.wav}`);
    say(`AUDIO REEL MAP ${formatReelMap(res.slots)}`);
    say(`AUDIO NOTE Listen to the A/B reel via read_file: warm 2-tone chime = [REF], single pip = candidate. Compare material, warmth, reverb tail and world fit.`);
    say(`AUDIO RESULT PASS listen ab (${candMetas.length} candidate(s) vs ref, ${res.duration} s)`);
    return EXIT.OK;
  }

  if (mode === 'burst') {
    if (!refs.length) die(EXIT.ARGS, 'usage: audio listen burst <cand1> [cand2...] [--hits 6] [--rate 2.4] [--pitch-st 1.0] [--vol-db 1.0] [--climb-st 0]');
    const metas = [];
    for (const r of refs) metas.push(await resolveToFile(root, profile, r, opt));
    const loaded = await loadAudioFiles(metas.map((m) => m.file), { godot: opt.godot });
    const entries = metas.map((m) => {
      const a = loaded.get(m.file);
      if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${m.file}: ${a?.error ?? 'unknown'}`);
      return { ...m, audio: a };
    });
    const res = buildBurstPreview(entries, outPath(root, 'burst'), {
      hits: num(opt.hits, 6),
      rateHz: num(opt.rate, 2.4),
      pitchSt: num(opt['pitch-st'], profile.variations?.random_pitch_semitones ?? 1.0),
      volDb: num(opt['vol-db'], profile.variations?.random_volume_db ?? 1.0),
      climbSt: num(opt['climb-st'], 0),
      seed: num(opt.seed, 1),
    });
    say(`AUDIO REEL ${res.wav}`);
    say(`AUDIO BURST ${res.hits.length} hits over ${res.duration} s (${entries.length} variation(s), pitch ±${num(opt['pitch-st'], 1.0)} st, climb ${num(opt['climb-st'], 0)} st/hit)`);
    say(`AUDIO NOTE Listen via read_file: check for machine-gun repetition fatigue, annoying resonance, or tail smear.`);
    say(`AUDIO RESULT PASS listen burst`);
    return EXIT.OK;
  }

  if (mode === 'context') {
    if (!refs.length) die(EXIT.ARGS, 'usage: audio listen context <cand1> [cand2...] --bed <music> [--amb <ambience>] [--category sfx|ui|stinger]');
    if (!opt.bed && !opt.amb) die(EXIT.ARGS, 'pass --bed <music_file|res://...> and/or --amb <ambience_file|res://...>');
    const metas = [];
    for (const r of refs) metas.push(await resolveToFile(root, profile, r, opt));
    const bedMeta = opt.bed ? await resolveToFile(root, profile, opt.bed, opt) : null;
    const ambMeta = opt.amb ? await resolveToFile(root, profile, opt.amb, opt) : null;
    const allFiles = [...metas.map((m) => m.file), ...(bedMeta ? [bedMeta.file] : []), ...(ambMeta ? [ambMeta.file] : [])];
    const loaded = await loadAudioFiles(allFiles, { godot: opt.godot });
    const get = (f) => { const a = loaded.get(f); if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${f}: ${a?.error ?? 'unknown'}`); return a; };
    const category = opt.category ?? metas[0].category ?? 'sfx';
    const res = buildContextPreview(
      metas.map((m) => ({ ...m, audio: get(m.file) })),
      bedMeta ? get(bedMeta.file) : null,
      ambMeta ? get(ambMeta.file) : null,
      outPath(root, 'context'),
      { profile, category },
    );
    say(`AUDIO REEL ${res.wav}`);
    say(`AUDIO CONTEXT category=${category} (${res.targets.event} LUFS)${res.targets.music != null ? ` over music (${res.targets.music} LUFS)` : ''}${res.targets.ambience != null ? ` + ambience (${res.targets.ambience} LUFS)` : ''} · triggers @ ${res.events.map((e) => `${e.atSec}s`).join(', ')}`);
    say(`AUDIO NOTE Listen via read_file: check masking, musical key clash, and whether the cue sits in the same sonic world as the bed.`);
    say(`AUDIO RESULT PASS listen context`);
    return EXIT.OK;
  }

  // Default: numbered contact reel
  const metas = [];
  for (let i = 0; i < refs.length; i++) {
    const m = await resolveToFile(root, profile, refs[i], opt);
    metas.push({ ...m, n: m.n ?? i + 1 });
  }
  const loaded = await loadAudioFiles(metas.map((m) => m.file), { godot: opt.godot });
  const entries = metas.map((m) => {
    const a = loaded.get(m.file);
    if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${m.file}: ${a?.error ?? 'unknown'}`);
    return { ...m, audio: a };
  });
  const res = buildContactReel(entries, outPath(root, 'reel'), {
    maxSec: num(opt['max-sec'], null),
    normalize: !opt['no-normalize'],
  });
  say(`AUDIO REEL ${res.wav}`);
  say(`AUDIO REEL MAP ${formatReelMap(res.slots)}`);
  say(`AUDIO RESULT PASS listen (${entries.length} sound(s), ${res.duration} s)`);
  return EXIT.OK;
}
