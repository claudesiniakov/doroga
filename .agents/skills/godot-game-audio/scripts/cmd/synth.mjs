// synth: offline procedural sounds, saved as numbered candidates (like a search) so the usual
// inspect / audition / import commands work on them.
//   audio synth list
//   audio synth <preset> [--mutate N] [--seed S] [--category c]      sfxr preset + N variations of it
//   audio synth babble [--seconds 2.5] [--pitch 170] [--mutate N]     placeholder voice (not speech) for timing/ducking
//   audio synth loop [--mood explore|combat|boss|menu] [--bars 4] [--bpm n] [--seed S] [--stems] [--layers drums,bass]
//        placeholder music loop (seamless, exact bars); --stems = one candidate per layer for AudioStreamSynchronized
// Levels: the base is normalised to the category target from the profile (peak <= -1 dBFS); variations
// get the same gain. Output license: own (generated here; sfxr algorithm is MIT).
import { EXIT, die, say, num, list, timestamp } from '../lib/util.mjs';
import { requireProject, loadProfile } from '../lib/project.mjs';
import { saveLastSearch, itemFile } from '../lib/items.mjs';
import { presets, preset } from '../sources/synth.mjs';
import { MOODS, LAYERS } from '../lib/loopgen.mjs';
import { fetchOne } from './fetch.mjs';
import { review } from '../lib/review.mjs';

export async function run(opt) {
  const what = opt._[0];
  if (!what || what === 'list') {
    for (const p of presets()) say(`AUDIO preset ${p.id.padEnd(14)} ${(p.style ?? 'retro').padEnd(7)} ${p.category.padEnd(8)} ${p.frequent ? 'frequent ' : '         '}- ${p.description ?? (p.keywords ?? []).slice(0, 5).join(', ')}`);
    say(`AUDIO preset loop           music   (moods: ${Object.keys(MOODS).join(', ')}; layers ${LAYERS.join(', ')})`);
    say('AUDIO RESULT PASS');
    return EXIT.OK;
  }
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const candidates = [];
  if (what === 'babble') {
    const n = num(opt.mutate, 0) + 1, seconds = num(opt.seconds, 2.5), pitch = num(opt.pitch, 170), seed = num(opt.seed, 1);
    for (let k = 0; k < n; k++) candidates.push({
      n: k + 1, id: `synth:babble/p${pitch}-t${seconds}-s${seed + k}`, source: 'synth', sourceId: 'babble', name: `babble ${seconds}s ${pitch}Hz #${k + 1}`,
      author: 'godot-game-audio synth (placeholder voice)', url: null, license: 'own', licenseLabel: 'Generated in-house (placeholder voice babble)',
      babble: true, seconds, pitch, seed: seed + k, category: 'voice',
    });
  } else if (what === 'loop') {
    const mood = opt.mood ?? 'explore';
    if (!MOODS[mood]) die(EXIT.ARGS, `--mood ${Object.keys(MOODS).join('|')}`);
    const bars = num(opt.bars, 4), bpm = num(opt.bpm, MOODS[mood].bpm), seed = num(opt.seed, 1);
    const layers = list(opt.layers).length ? list(opt.layers) : LAYERS;
    const sets = opt.stems ? layers.map((l) => [l]) : [layers];
    sets.forEach((ls, i) => candidates.push({
      n: i + 1, id: `synth:loop/${mood}-b${bars}-t${bpm}-s${seed}${opt.stems ? `-${ls[0]}` : ''}`, source: 'synth', sourceId: `loop/${mood}`,
      name: opt.stems ? `${mood} ${ls[0]} stem` : `${mood} loop ${bars} bars ${bpm} bpm`, author: 'godot-game-audio synth (loop sketch)', url: null,
      license: 'own', licenseLabel: 'Generated in-house (placeholder music sketch)', loop: true, stem: !!opt.stems, layers: ls,
      mood, bars, bpm, seed, category: 'music',
    }));
  } else {
    const p = preset(what);
    if (!p) die(EXIT.ARGS, `unknown preset "${what}": ${presets().map((x) => x.id).join(', ')}, loop`);
    const n = num(opt.mutate, 0), seed = num(opt.seed, p.seed ?? 1);
    const climbStep = num(opt.climb, 0);
    for (let k = 0; k <= n; k++) {
      candidates.push({
        n: k + 1, id: `synth:${p.id}/s${seed}-${k}${opt.key ? `-${opt.key}` : ''}`, source: 'synth', sourceId: `${p.id}/s${seed}-${k}`,
        name: `${p.id} ${k ? `v${k}` : 'base'}`,
        author: p.style === 'modern' ? 'godot-game-audio synth (modern procedural)' : 'godot-game-audio synth (sfxr algorithm)',
        url: null,
        license: 'own', licenseLabel: 'Generated in-house (procedural synth); no attribution needed',
        preset: p.id, seed, k, key: opt.key ?? 'C', brightness: num(opt.brightness, 0.55), decay: num(opt.decay, null),
        climb: climbStep * k, mood: opt.mood ?? 'major', loop: !!p.loop,
        category: opt.category ?? p.category ?? 'sfx', frequent: !!p.frequent,
      });
    }
  }
  saveLastSearch(info.root, { query: `synth ${what}`, ts: new Date().toISOString(), candidates });
  const items = [];
  for (const c of candidates) items.push(await fetchOne(info, profile, c.id, { ...opt, force: true }));
  const title = `synth ${what}${opt.mutate ? ` +${opt.mutate} variations` : ''} · ${profile.platform} · ${timestamp()}`;
  const r = await review(info.root, profile, items.map((it, i) => ({ n: candidates[i].n, file: itemFile(it), name: candidates[i].name, category: candidates[i].category, loop: candidates[i].loop, license: 'own', source: 'synth', item: it })),
    { title, verbose: !!opt.verbose, browser: opt.browser });
  const fails = r.results.filter((x) => x.verdict === 'FAIL').length;
  const warns = r.results.filter((x) => x.verdict === 'WARN').length;
  say(`AUDIO next: Read the sheet; audio audition (owner listens); audio import ${candidates.map((c) => c.n).join(' ')} --name <slug> --category ${candidates[0].category}${candidates.length > 1 ? ' (all = variations of one event)' : ''}`);
  say(`AUDIO RESULT ${fails || warns ? 'WARN' : 'PASS'} ${candidates.length} candidate(s)${fails ? `, ${fails} failing a gate` : ''}${warns ? `, ${warns} with warnings` : ''}`);
  return EXIT.OK;
}
