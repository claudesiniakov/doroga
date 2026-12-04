// pack: commercial-safe sound libraries indexed once and searched offline.
//   audio pack list
//   audio pack add <zip|folder> --as <id> --license cc0|royalty-free|own|cc-by [--author ..] [--url ..] [--name ..]
//   audio pack reindex <id|--all>           backfill acoustic descriptors (centroid, attack, tail, phoneDrop)
//   audio pack reel <id> [--batch 16] [--page 1] [--untagged]   build WAV reel for ear-tagging the pack
//   audio pack tag <id> <tags.json>         merge agent-heard semantic tags (role, material, mood, heard_tags, notes)
//   audio pack catalog                      list verified 100% commercial-safe free pack sources
//   audio pack remove <id>
import { existsSync, rmSync, mkdirSync, cpSync, statSync, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join, extname, basename, dirname, resolve } from 'node:path';
import { EXIT, die, say, slugify, posix, writeJson, readJson, fmtBytes, num, cacheDir } from '../lib/util.mjs';
import { extractArchive, sanitizeTree, isAudio } from '../lib/archive.mjs';
import { analyze, loadAudioFiles } from '../lib/analysis.mjs';
import { readWav, durationOf } from '../lib/wav.mjs';
import { normalizeLicense } from '../lib/license.mjs';
import { buildContactReel, formatReelMap } from '../lib/reel.mjs';
import { packsRoot, listPacks } from '../sources/packs.mjs';

const GENERIC = new Set(['audio', 'sounds', 'sound', 'sfx', 'wav', 'ogg', 'mp3', 'files', 'kenney', 'sonniss', 'pack', 'assets', 'adobe']);

const ADOBE_BASE = 'https://download.adobe.com/pub/adobe/audition/offers/adobeauditiondlcsfx';
const ADOBE_PACKS = [
  ['adobe-crashes', 'crashes.zip', 'Real studio car/glass/metal crashes (~78 MB WAV)'],
  ['adobe-transportation', 'transportation.zip', 'Real studio cars, sports engines, tires, pass-bys, sirens (~1.38 GB WAV)'],
  ['adobe-impacts', 'impacts.zip', 'Real studio heavy impacts, hits, slams (~91 MB WAV)'],
  ['adobe-weather', 'weather.zip', 'Real studio rain, highway wind, storms, thunder (~387 MB WAV)'],
  ['adobe-foley', 'foley.zip', 'Real studio everyday foley, cloth, doors, glass, metal'],
  ['adobe-footsteps', 'foley_footsteps.zip', 'Real studio footsteps across gravel, asphalt, wood, snow'],
  ['adobe-fire-explosions', 'fire_explosions.zip', 'Real studio fire, blasts, jets, explosions (~479 MB WAV)'],
  ['adobe-weapons', 'weapons.zip', 'Real studio guns, swords, melee, reloads'],
  ['adobe-ambience-1', 'ambience_1.zip', 'Real studio city, traffic, nature, interior beds'],
  ['adobe-ambience-2', 'ambience_2.zip', 'Real studio crowds, industrial, room tones'],
  ['adobe-liquid-water', 'liquid_water.zip', 'Real studio splashes, water, puddles, drips'],
  ['adobe-technology', 'technology.zip', 'Real studio switches, clicks, alarms, telemetry, UI'],
  ['adobe-science-fiction', 'science_fiction.zip', 'Studio sci-fi whooshes, lasers, engines, powerups'],
  ['adobe-animals', 'animals.zip', 'Real studio animal & creature recordings'],
  ['adobe-emergency', 'emergency_effects.zip', 'Real studio sirens, horns, alerts'],
  ['adobe-industry', 'industry.zip', 'Real studio machinery, heavy metal, gears, hydraulics'],
  ['adobe-sports', 'sports.zip', 'Real studio sports impacts, crowds, whistles'],
  ['adobe-multimedia', 'multimedia.zip', 'Studio UI clicks, chimes, transitions'],
].map(([id, zip, note]) => ({
  id, license: 'royalty-free', author: 'Adobe Audition Sound Effects Library',
  url: `${ADOBE_BASE}/${zip}`, directZip: true, note,
}));

const COMMERCIAL_CATALOG = [
  ...ADOBE_PACKS,
  { id: 'kenney-interface', license: 'cc0', url: 'https://kenney.nl/assets/interface-sounds', note: '100 clean UI clicks, taps, switches, errors' },
  { id: 'kenney-impact', license: 'cc0', url: 'https://kenney.nl/assets/impact-sounds', note: 'Wood, metal, glass, cloth, footstep impacts' },
  { id: 'kenney-rpg', license: 'cc0', url: 'https://kenney.nl/assets/rpg-audio', note: 'Doors, coins, cloth, leather, dice, inventory' },
  { id: 'sonniss-gdc', license: 'royalty-free', url: 'https://gdc.sonniss.com', note: 'Multi-GB AAA foley/impacts/ambience; commercial OK, no attribution, no ML training' },
];

// Fast header-level WAV indexer for large studio packs (>150 WAVs): indexes duration & folder/name tokens in ~2s
// without generating hundreds of PNG spectrograms upfront (full descriptors still run on-demand in find/inspect).
function fastIndexWav(absPath) {
  try {
    const a = readWav(absPath);
    return { duration: Number(durationOf(a).toFixed(3)) };
  } catch {
    return null;
  }
}

function extractDescFields(d) {
  if (!d) return {};
  return {
    duration: d.duration ?? null,
    momentaryMax: d.momentaryMax ?? null,
    integrated: d.integrated ?? null,
    attack: d.attack ?? null,
    tail: d.tail ?? null,
    centroid: d.centroid ?? null,
    lowShare: d.lowShare ?? null,
    phoneDrop: d.phoneDrop ?? null,
  };
}

export async function run(opt) {
  const [sub = 'list', arg, arg2] = opt._;

  if (sub === 'list') {
    const p = listPacks();
    for (const x of p) {
      say(`AUDIO pack ${x.id.padEnd(26)} ${String(x.count).padStart(4)} sounds (${String(x.tagged).padStart(4)} ear-tagged)  ${x.license.padEnd(12)} ${x.name}`);
    }
    if (!p.length) say('AUDIO pack (none) - audio pack add <zip> --as kenney-impact --license cc0 --author Kenney --url https://kenney.nl/assets/impact-sounds');
    say('AUDIO RESULT PASS pack list');
    return EXIT.OK;
  }

  if (sub === 'catalog') {
    say('AUDIO Commercial-safe free audio packs (download zip, then audio pack add <zip> --as <id> --license <l>):');
    for (const c of COMMERCIAL_CATALOG) {
      say(`AUDIO CATALOG ${c.id.padEnd(18)} ${c.license.padEnd(13)} ${c.url} — ${c.note}`);
    }
    say('AUDIO RESULT PASS pack catalog');
    return EXIT.OK;
  }

  if (sub === 'remove') {
    const d = join(packsRoot(), slugify(arg ?? '', 64).replace(/_/g, '-'));
    if (!arg || !existsSync(d)) die(EXIT.ARGS, `no pack ${arg}`);
    rmSync(d, { recursive: true, force: true });
    say(`AUDIO removed ${d}`);
    say('AUDIO RESULT PASS pack remove');
    return EXIT.OK;
  }

  if (sub === 'reindex') {
    const targets = opt.all || arg === '--all' ? listPacks() : listPacks().filter((p) => p.id === arg);
    if (!targets.length) die(EXIT.ARGS, 'usage: audio pack reindex <pack-id> | --all');
    for (const p of targets) {
      const catPath = join(p.dir, 'catalog.json');
      const cat = readJson(catPath);
      const files = cat.sounds.map((s) => join(p.dir, 'files', s.file));
      say(`AUDIO reindexing ${p.id} (${files.length} sound(s))...`);
      const an = await analyze(files.map((file) => ({ file })), { godot: opt.godot });
      cat.sounds = cat.sounds.map((s, i) => ({ ...s, ...extractDescFields(an[i]?.desc) }));
      cat.reindexed = new Date().toISOString();
      writeJson(catPath, cat);
      say(`AUDIO reindexed ${p.id}: acoustic descriptors updated`);
    }
    say(`AUDIO RESULT PASS pack reindex (${targets.length} pack(s))`);
    return EXIT.OK;
  }

  if (sub === 'reel') {
    if (!arg) die(EXIT.ARGS, 'usage: audio pack reel <pack-id> [--batch 16] [--page 1] [--untagged]');
    const p = listPacks().find((x) => x.id === arg);
    if (!p) die(EXIT.ARGS, `pack "${arg}" not found (audio pack list)`);
    const cat = readJson(join(p.dir, 'catalog.json'));
    let pool = cat.sounds;
    if (opt.untagged) pool = pool.filter((s) => !(s.heard_tags?.length || s.role || s.material || s.notes));
    if (!pool.length) { say(`AUDIO pack ${p.id}: all ${cat.sounds.length} sound(s) are already ear-tagged`); say('AUDIO RESULT PASS pack reel'); return EXIT.OK; }
    const batch = Math.max(1, Math.min(32, num(opt.batch, 16)));
    const page = Math.max(1, num(opt.page, 1));
    const totalPages = Math.ceil(pool.length / batch);
    const slice = pool.slice((page - 1) * batch, page * batch);
    if (!slice.length) die(EXIT.ARGS, `page ${page} out of range (1..${totalPages})`);
    const files = slice.map((s) => join(p.dir, 'files', s.file));
    const audioMap = await loadAudioFiles(files, { godot: opt.godot });
    const entries = slice
      .map((s, i) => ({ n: i + 1, name: s.key, audio: audioMap.get(join(p.dir, 'files', s.file)) }))
      .filter((e) => e.audio && !e.audio.error);
    const out = join(cacheDir('reels'), `pack_${p.id}_p${page}.wav`);
    const res = buildContactReel(entries, out, { maxSec: num(opt['max-sec'], 1.8) });
    say(`AUDIO PACK ${p.id} page ${page}/${totalPages} (${slice.length} of ${pool.length} sounds)`);
    for (let i = 0; i < slice.length; i++) {
      const s = slice[i];
      say(`AUDIO #${String(i + 1).padEnd(2)} ${s.key.padEnd(32)} ${s.duration != null ? s.duration.toFixed(2) + 's' : '?'}  ${s.centroid != null ? Math.round(s.centroid) + 'Hz' : ''}  "${s.name}"`);
    }
    say(`AUDIO REEL ${res.wav}`);
    say(`AUDIO REEL MAP ${formatReelMap(res.slots)}`);
    say(`AUDIO NEXT Listen via read_file, then write a JSON map { "<key>": { "role": "...", "material": "...", "mood": "...", "heard_tags": [...], "notes": "..." } } and run: audio pack tag ${p.id} <tags.json>`);
    say(`AUDIO RESULT PASS pack reel ${p.id}`);
    return EXIT.OK;
  }

  if (sub === 'tag') {
    if (!arg || !arg2) die(EXIT.ARGS, 'usage: audio pack tag <pack-id> <tags.json>');
    const p = listPacks().find((x) => x.id === arg);
    if (!p) die(EXIT.ARGS, `pack "${arg}" not found (audio pack list)`);
    const catPath = join(p.dir, 'catalog.json');
    const cat = readJson(catPath);
    const patch = readJson(resolve(arg2));
    let updated = 0;
    for (const s of cat.sounds) {
      const t = patch[s.key];
      if (!t || typeof t !== 'object') continue;
      if (t.role) s.role = String(t.role);
      if (t.material) s.material = String(t.material);
      if (t.mood) s.mood = String(t.mood);
      if (t.notes) s.notes = String(t.notes);
      if (Array.isArray(t.heard_tags)) {
        s.heard_tags = [...new Set([...(s.heard_tags ?? []), ...t.heard_tags.map((x) => String(x).toLowerCase())])];
      }
      updated++;
    }
    cat.taggedAt = new Date().toISOString();
    writeJson(catPath, cat);
    say(`AUDIO pack ${p.id}: ear-tagged ${updated} sound(s) (${cat.sounds.filter((s) => s.heard_tags?.length || s.role || s.notes).length}/${cat.sounds.length} total tagged)`);
    say(`AUDIO RESULT PASS pack tag ${p.id}`);
    return EXIT.OK;
  }

  if (sub === 'install') {
    const entry = COMMERCIAL_CATALOG.find((c) => c.id === arg && c.directZip);
    if (!entry) {
      die(EXIT.ARGS, `unknown installable studio pack "${arg ?? ''}". Available: ${COMMERCIAL_CATALOG.filter((c) => c.directZip).map((c) => c.id).join(', ')}`);
    }
    const dir = join(packsRoot(), entry.id);
    if (existsSync(dir) && !opt.force) {
      say(`AUDIO pack ${entry.id} already installed (${dir}); pass --force to reinstall`);
      say(`AUDIO RESULT PASS pack install ${entry.id}`);
      return EXIT.OK;
    }
    const dlDir = cacheDir('downloads');
    const zipPath = join(dlDir, `${entry.id}.zip`);
    say(`AUDIO downloading ${entry.id} from ${entry.url} (license: ${entry.license})...`);
    const res = await fetch(entry.url, { headers: { 'User-Agent': 'godot-game-audio/2.1' } });
    if (!res.ok) die(EXIT.SETUP, `download failed HTTP ${res.status} for ${entry.url}`);
    const totalBytes = Number(res.headers.get('content-length') || 0);
    if (totalBytes) say(`AUDIO size ${fmtBytes(totalBytes)} -> ${zipPath}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(zipPath));
    say(`AUDIO downloaded ${fmtBytes(statSync(zipPath).size)}; extracting & indexing...`);
    const code = await run({
      ...opt,
      _: ['add', zipPath],
      as: entry.id,
      license: entry.license,
      author: entry.author,
      url: entry.url,
      name: entry.id,
      fast: true,
    });
    rmSync(zipPath, { force: true });
    return code;
  }

  if (sub !== 'add') die(EXIT.ARGS, 'usage: audio pack list | install <adobe-*> | add <zip|folder> --as <id> --license <l> | reindex <id|--all> | reel <id> | tag <id> <tags.json> | catalog | remove <id>');
  if (!arg || !existsSync(resolve(arg))) die(EXIT.ARGS, `audio pack add <zip|folder>: ${arg} not found`);
  const license = normalizeLicense(opt.license);
  if (license === 'unknown') die(EXIT.ARGS, 'pass --license (cc0 for Kenney, royalty-free for Sonniss GDC, own for bought libraries, cc-by + --author for others)');
  const id = String(opt.as ?? slugify(basename(arg, extname(arg)), 64)).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const dir = join(packsRoot(), id);
  if (existsSync(dir)) { if (!opt.force) die(EXIT.ARGS, `pack ${id} exists (--force to replace)`); rmSync(dir, { recursive: true, force: true }); }
  const files = join(dir, 'files');
  mkdirSync(dir, { recursive: true });
  let x;
  if (statSync(resolve(arg)).isDirectory()) { cpSync(resolve(arg), files, { recursive: true }); x = sanitizeTree(files); }
  else x = extractArchive(resolve(arg), files);
  if (x.removed.length) say(`AUDIO removed from the pack (not audio/docs): ${x.removed.slice(0, 6).join(', ')}${x.removed.length > 6 ? ' ...' : ''}`);
  const audio = x.files.filter(isAudio).sort();
  if (!audio.length) { rmSync(dir, { recursive: true, force: true }); die(EXIT.CHECKS, `no WAV/Ogg/MP3 in ${arg}`); }
  const useFast = !!opt.fast || audio.length > 150;
  let sounds;
  const keys = new Set();
  if (useFast) {
    say(`AUDIO fast-indexing ${audio.length} studio sound(s) (${fmtBytes(x.bytes)})...`);
    sounds = audio.map((f) => {
      let key = slugify(f.replace(/\.[^.]+$/, ''), 80);
      while (keys.has(key)) key += '_';
      keys.add(key);
      const tags = [...new Set(posix(dirname(f)).split('/').flatMap((s) => s.toLowerCase().split(/[^a-z0-9]+/)).filter((s) => s && !GENERIC.has(s) && !/^\d+$/.test(s)))];
      const fast = extname(f).toLowerCase() === '.wav' ? fastIndexWav(join(files, f)) : null;
      return { key, name: basename(f, extname(f)).replace(/[_-]+/g, ' '), file: posix(f), tags, duration: fast?.duration ?? null, error: null };
    });
  } else {
    say(`AUDIO indexing ${audio.length} sound(s) (${fmtBytes(x.bytes)}): descriptors via Node (WAV) and Godot (Ogg/MP3)...`);
    const an = await analyze(audio.map((f) => ({ file: join(files, f) })), { godot: opt.godot });
    sounds = audio.map((f, i) => {
      let key = slugify(f.replace(/\.[^.]+$/, ''), 80);
      while (keys.has(key)) key += '_';
      keys.add(key);
      const tags = [...new Set(posix(dirname(f)).split('/').flatMap((s) => s.toLowerCase().split(/[^a-z0-9]+/)).filter((s) => s && !GENERIC.has(s) && !/^\d+$/.test(s)))];
      return { key, name: basename(f, extname(f)).replace(/[_-]+/g, ' '), file: posix(f), tags, ...extractDescFields(an[i].desc), error: an[i].error ?? null };
    });
  }
  const meta = { id, name: opt.name ?? id, author: opt.author ?? null, url: opt.url ?? null, license, licenseLabel: opt['license-label'] ?? null, origin: posix(resolve(arg)), added: new Date().toISOString() };
  writeJson(join(dir, 'catalog.json'), { pack: meta, indexed: new Date().toISOString(), sounds: sounds.filter((s) => !s.error) });
  const bad = sounds.filter((s) => s.error);
  if (bad.length) say(`AUDIO WARN ${bad.length} file(s) could not be decoded: ${bad.slice(0, 4).map((s) => s.file).join(', ')}`);
  say(`AUDIO pack ${id}: ${sounds.length - bad.length} sound(s), license ${license}; ear-tag it with audio pack reel ${id}`);
  say(`AUDIO RESULT ${sounds.length - bad.length ? 'PASS' : 'FAIL'} pack add ${id}`);
  return sounds.length - bad.length ? EXIT.OK : EXIT.CHECKS;
}
export { readJson };
