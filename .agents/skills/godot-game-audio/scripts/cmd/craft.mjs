// craft: sculpt, EQ, trim, pitch-shift, layer and generate variations from commercial-safe sounds.
//   audio craft <ref> [--trim] [--max-dur 0.25] [--hp 120] [--lp 6500] [--eq 2400:+3:1.2]
//               [--pitch -2] [--fade-in 2] [--fade-out 40] [--soft-clip] [--reverb 0.3:0.15]
//               [--variations 4] [--name my_click] [--category ui]
//   audio craft --layer <ref1>@0:0:0 --layer <ref2>@15:-6:+2 [--variations 3] [--name chest_open]
//   audio craft --recipe path/to/recipe.json [--variations 3]
// Outputs are saved as numbered candidates (craft:...) so listen / audition / import work directly.
// Ref firewall: any ref:* or refs/ file is strictly refused. Combined license & attribution are inherited.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, basename, extname, resolve } from 'node:path';
import { EXIT, die, say, num, slugify, readJson, sha256File, timestamp } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, targetFor } from '../lib/project.mjs';
import { resolveRef, itemDir, itemFile, saveItem, saveLastSearch } from '../lib/items.mjs';
import { loadAudioFiles } from '../lib/analysis.mjs';
import { writeWav } from '../lib/wav.mjs';
import { measureLoudness, levelFor } from '../lib/loudness.mjs';
import { checkPolicy } from '../lib/license.mjs';
import { assertNotRef } from '../lib/ref_extract.mjs';
import { fetchOne } from './fetch.mjs';
import { compositeLayers, craftVariations } from '../lib/craft_dsp.mjs';
import { review } from '../lib/review.mjs';

// Combine commercial licenses conservatively across layers: any cc-by requires attribution.
export function combineProvenance(sources) {
  const licenses = sources.map((s) => s.license ?? 'unknown');
  if (licenses.some((l) => !['own', 'cc0', 'cc-by', 'oga-by', 'royalty-free'].includes(l))) {
    return { license: licenses.find((l) => !['own', 'cc0'].includes(l)) ?? 'unknown', author: null, url: null };
  }
  const hasCcBy = licenses.includes('cc-by');
  const hasOgaBy = licenses.includes('oga-by');
  const hasRf = licenses.includes('royalty-free');
  const hasCc0 = licenses.includes('cc0');
  const license = hasCcBy ? 'cc-by' : hasOgaBy ? 'oga-by' : hasRf ? 'royalty-free' : hasCc0 ? 'cc0' : 'own';
  const authors = [...new Set(sources.map((s) => s.author).filter(Boolean))];
  const urls = [...new Set(sources.map((s) => s.url).filter(Boolean))];
  return {
    license,
    author: authors.length ? authors.join(' + ') : 'godot-game-audio craft',
    url: urls.length ? urls.join(' ; ') : null,
    licenseLabel: `Crafted (${sources.map((s) => `${s.name} [${s.license}]`).join(' + ')})`,
  };
}

// Parse "--layer <ref>@<offsetMs>:<gainDb>:<pitchSt>"
function parseLayerFlag(raw) {
  const s = String(raw);
  const at = s.lastIndexOf('@');
  if (at <= 0 || s.slice(at + 1).includes('/') || s.slice(at + 1).includes('\\')) {
    return { ref: s, offsetMs: 0, gainDb: 0, pitchSt: 0 };
  }
  const ref = s.slice(0, at);
  const [off = '0', g = '0', p = '0'] = s.slice(at + 1).split(':');
  return { ref, offsetMs: Number(off) || 0, gainDb: Number(g) || 0, pitchSt: Number(p) || 0 };
}

function parseReverb(val) {
  if (!val || val === true) return val ? { reverbRoom: 0.35, reverbMix: 0.16 } : {};
  const [room, mix] = String(val).split(':').map(Number);
  return { reverbRoom: Number.isFinite(room) ? room : 0.35, reverbMix: Number.isFinite(mix) ? mix : 0.16 };
}

async function resolveLayerSource(info, profile, ref, opt) {
  assertNotRef(ref, 'audio craft');
  const r = resolveRef(info.root, ref);
  if (r.kind === 'ref') assertNotRef(r.file ?? ref, 'audio craft');
  if (r.kind === 'res') {
    const file = resToAbs(info.root, r.res);
    return { file, name: basename(r.res), license: 'own', author: 'project asset', url: null };
  }
  let item = r.item;
  if (!item) item = await fetchOne(info, profile, ref, opt);
  const pol = checkPolicy(item.candidate.license, profile.license?.allow);
  if (!pol.ok && !opt['allow-license']) die(EXIT.CHECKS, `${item.id}: ${pol.reason}`);
  return {
    file: itemFile(item),
    name: item.candidate.name,
    license: item.candidate.license,
    author: item.candidate.author,
    url: item.candidate.url,
  };
}

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const category = opt.category ?? 'sfx';

  let layerSpecs = [];
  let masterOps = {
    startSec: num(opt.start, null),
    endSec: num(opt.end, null),
    loopXfadeMs: num(opt['loop-xfade'], 0),
    trim: !!opt.trim,
    maxDur: num(opt['max-dur'], null),
    hp: num(opt.hp, null),
    lp: num(opt.lp, null),
    eq: opt.eq ?? null,
    pitchSt: num(opt.pitch, 0),
    fadeInMs: num(opt['fade-in'], 0),
    fadeOutMs: num(opt['fade-out'], 0),
    gainDb: num(opt.gain, 0),
    softClip: opt['soft-clip'] ? (opt['soft-clip'] === true ? 4 : num(opt['soft-clip'], 4)) : 0,
    ...parseReverb(opt.reverb),
  };
  let baseName = opt.name;

  if (opt.recipe) {
    const rec = readJson(resolve(opt.recipe));
    baseName = baseName ?? rec.name ?? basename(opt.recipe, extname(opt.recipe));
    layerSpecs = (rec.layers ?? []).map((L) => ({
      ref: L.ref,
      offsetMs: L.offsetMs ?? L.offset_ms ?? 0,
      ops: {
        trim: !!L.trim,
        maxDur: L.maxDur ?? L.max_dur ?? null,
        hp: L.hp ?? null,
        lp: L.lp ?? null,
        eq: L.eq ?? null,
        pitchSt: L.pitchSt ?? L.pitch_st ?? 0,
        fadeInMs: L.fadeInMs ?? L.fade_in_ms ?? 0,
        fadeOutMs: L.fadeOutMs ?? L.fade_out_ms ?? 0,
        gainDb: L.gainDb ?? L.gain_db ?? 0,
      },
    }));
    if (rec.master) masterOps = { ...masterOps, ...rec.master };
  } else if (opt.layer) {
    const rawLayers = Array.isArray(opt.layer) ? opt.layer : String(opt.layer).split(';').map((s) => s.trim()).filter(Boolean);
    layerSpecs = rawLayers.map((raw) => {
      const p = parseLayerFlag(raw);
      return { ref: p.ref, offsetMs: p.offsetMs, ops: { gainDb: p.gainDb, pitchSt: p.pitchSt } };
    });
  } else if (opt._.length) {
    layerSpecs = opt._.map((ref) => ({ ref, offsetMs: 0, ops: {} }));
  } else {
    die(EXIT.ARGS, 'usage: audio craft <ref> [--trim --max-dur 0.25 --hp 120 --lp 6000 --eq 2400:+3:1.2 --pitch -2 --variations 4] | --layer "ref1@0:0:0;ref2@15:-6:+2" | --recipe <json>');
  }

  const resolvedSources = [];
  for (const L of layerSpecs) {
    const src = await resolveLayerSource(info, profile, L.ref, opt);
    resolvedSources.push({ ...L, src });
  }
  const prov = combineProvenance(resolvedSources.map((x) => x.src));
  const pol = checkPolicy(prov.license, profile.license?.allow);
  if (!pol.ok && !opt['allow-license']) die(EXIT.CHECKS, `crafted license ${prov.license} blocked: ${pol.reason}`);

  const audioMap = await loadAudioFiles(resolvedSources.map((x) => x.src.file), { godot: opt.godot });
  const layersWithAudio = resolvedSources.map((x) => {
    const a = audioMap.get(x.src.file);
    if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${x.src.file}: ${a?.error ?? 'unknown'}`);
    return { audio: a, offsetMs: x.offsetMs, ops: x.ops };
  });

  const baseAudio = compositeLayers(layersWithAudio, masterOps);
  // Normalize base to category target (keeping <= -1.2 dBTP) so crafted outputs land cleanly in the mix.
  const t = targetFor(profile, category);
  const m = measureLoudness(baseAudio, { truePeak: true, lra: false });
  const cur = levelFor(m, t.measure);
  let gdb = Number.isFinite(cur) ? t.lufs - cur : 0;
  if (Number.isFinite(m.truePeakDb) && m.truePeakDb + gdb > -1.2) gdb = -1.2 - m.truePeakDb;
  const g = Math.pow(10, Math.max(-24, Math.min(24, gdb)) / 20);
  const normBase = { sampleRate: baseAudio.sampleRate, channels: baseAudio.channels.map((ch) => ch.map((v) => v * g)) };

  const count = Math.max(1, num(opt.variations, 1));
  const takes = count > 1
    ? craftVariations(normBase, count, {
      pitchSt: num(opt['var-pitch'], 0.85),
      toneDb: num(opt['var-tone'], 1.8),
      seed: num(opt.seed, 1),
    })
    : [normBase];

  const slug = slugify(baseName ?? `craft_${resolvedSources[0].src.name}`, 40);
  const tag = timestamp().slice(-6);
  const candidates = [];
  const items = [];

  const isLoop = !!opt.loop || masterOps.loopXfadeMs > 0;
  for (let i = 0; i < takes.length; i++) {
    const id = `craft:${slug}/${tag}-${i + 1}`;
    const name = takes.length > 1 ? `${slug} v${i + 1}` : slug;
    const candidate = {
      n: i + 1, id, source: 'craft', sourceId: `${slug}/${tag}-${i + 1}`,
      name, author: prov.author, url: prov.url, license: prov.license, licenseLabel: prov.licenseLabel,
      category, loop: isLoop,
    };
    const dir = itemDir(info.root, id);
    const srcDir = join(dir, 'src');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(srcDir, { recursive: true });
    const main = `${slugify(name)}.wav`;
    writeWav(join(srcDir, main), takes[i], { bits: 16 });
    const item = {
      id, n: i + 1, candidate, dir, main, sha256: sha256File(join(srcDir, main)),
      fetched: new Date().toISOString(), category, loop: isLoop,
      craft: { sources: resolvedSources.map((x) => ({ ref: x.ref, offsetMs: x.offsetMs, license: x.src.license })), masterOps },
    };
    saveItem(info.root, item);
    candidates.push(candidate);
    items.push(item);
  }

  saveLastSearch(info.root, { query: `craft ${slug}`, ts: new Date().toISOString(), category, candidates });
  const r = await review(
    info.root,
    profile,
    items.map((it) => ({ n: it.n, file: itemFile(it), name: it.candidate.name, category, loop: isLoop, license: prov.license, source: 'craft', item: it })),
    { title: `craft ${slug} (${takes.length} take(s)) · ${prov.license}`, verbose: !!opt.verbose, browser: opt.browser, reel: !opt['no-reel'] },
  );
  say(`AUDIO next: LISTEN to AUDIO REEL via read_file; compare vs ref with audio listen ab --ref ref:... 1; or import: audio import ${candidates.map((c) => c.n).join(' ')} --name ${slug} --category ${category}${takes.length > 1 ? ' --frequent' : ''}`);
  const fails = r.results.filter((x) => x.verdict === 'FAIL').length;
  say(`AUDIO RESULT ${fails ? 'FAIL' : 'PASS'} craft ${slug} (${takes.length} take(s), license ${prov.license})`);
  return fails ? EXIT.CHECKS : EXIT.OK;
}
