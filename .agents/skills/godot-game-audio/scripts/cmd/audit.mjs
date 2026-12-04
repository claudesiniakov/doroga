// audit: is the project's audio in order? Text checks (fast, no engine) + what Godot loads (--no-godot
// skips the engine part).
//   provenance: manifest entries vs files, untracked audio files, licenses vs allow-list, attribution in CREDITS
//   routing:    scene AudioStreamPlayers without a bus (= Master) or on a missing bus
//   format:     music not looping, Ogg/MP3 for short frequent SFX (decode cost), long WAV music (size),
//               stereo one-shots, sample rate > 48 kHz
//   bank:       frequent events with < N variations or max_polyphony 1, extreme gains, level outliers
//   music:      clips that stop (no loop, no auto-advance)
//   layout:     buses from the profile, HardLimiter on Master, deprecated Limiter, ducking
//   balance:    categories as played vs 8 profitable games: reward over UI tap, ambience quietest, dialogue
//               ticks, voice over music (lib/balance.mjs, references/loudness.md §8)
//   sizes:      total imported audio vs budget, music tracks vs budget
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { EXIT, say, posix, readJson, Checks, fmtBytes, fmtDb } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, targetFor, workDir } from '../lib/project.mjs';
import { prepareProject, runTool } from '../lib/godot.mjs';
import { loadManifest } from '../lib/manifest.mjs';
import { checkPolicy, LICENSES } from '../lib/license.mjs';
import { parseImport } from '../lib/importfile.mjs';
import { audioFiles, walk, layoutBuses } from '../lib/scan.mjs';
import { loadSpec } from '../lib/bankspec.mjs';
import { playerChecks } from './bus.mjs';
import { balanceChecks, busVolumes } from '../lib/balance.mjs';

const FREQ_NAMES = /(step|footstep|hit|shot|shoot|fire|coin|pickup|click|tap|impact|punch|swing|jump|land)/i;

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const checks = new Checks();
  const allow = profile.license?.allow;
  const minVar = profile.variations?.frequent_min ?? 3;

  // ---- provenance & licenses
  const m = loadManifest(info.root, profile);
  const creditsFile = join(info.root, profile.import?.credits ?? 'CREDITS.md');
  const credits = existsSync(creditsFile) ? readFileSync(creditsFile, 'utf8') : '';
  const tracked = new Map(m.assets.map((a) => [a.res, a]));
  for (const a of m.assets) {
    if (!existsSync(resToAbs(info.root, a.res))) { checks.fail('manifest', `${a.res}: in the manifest but the file is missing`); continue; }
    if (/^ref:/i.test(String(a.source ?? '')) || /^ref:/i.test(String(a.id ?? ''))) {
      checks.fail('ref_firewall', `${a.res}: quarantined reference audio must never be imported into a project`);
      continue;
    }
    const pol = checkPolicy(a.license, allow);
    if (!pol.ok) checks.fail('license', `${a.res}: ${pol.reason}${LICENSES[a.license]?.commercial === false ? ' (non-commercial: cannot ship in a sold game)' : ''}`);
    if (LICENSES[a.license]?.attribution && !credits.includes(a.res)) checks.fail('credits', `${a.res}: ${a.license} needs attribution but is not in ${basename(creditsFile)} (audio credits)`);
  }
  const files = audioFiles(info.root);
  const untracked = files.filter((f) => !tracked.has(f.res));
  for (const u of untracked) checks.warn('untracked', `${u.res}: no provenance (where is it from, which license?) - adopt it: audio fetch <file> --license ... then audio import, or add it to the manifest`);
  if (m.assets.length || files.length) checks.pass('provenance', `${m.assets.length} tracked, ${untracked.length} untracked audio file(s)`);

  // ---- routing (scenes)
  const buses = layoutBuses(info.root, info.busLayout);
  if (!buses) checks.warn('layout', `no bus layout (${info.busLayout}): everything plays on Master (audio bus init)`);
  const players = playerChecks(info.root, buses, checks);
  if (players.length && !checks.items.some((c) => c.id === 'master_player' || c.id === 'missing_bus')) checks.pass('routing', `${players.length} scene player(s), all on named buses`);

  // ---- formats via .import
  const { spec } = loadSpec(info.root, profile);
  const eventOf = new Map();
  for (const [id, e] of Object.entries(spec.events ?? {})) for (const v of e.variations ?? []) eventOf.set(v, { id, ...e });
  const musicFiles = new Set();
  let total = 0;
  for (const f of files) {
    total += f.bytes;
    const imp = parseImport(f.file + '.import');
    const a = tracked.get(f.res);
    const cat = a?.category ?? eventOf.get(f.res)?.category ?? (/\/music\//.test(f.res) ? 'music' : /\/(ambience|amb)\//.test(f.res) ? 'ambience' : 'sfx');
    const ev = eventOf.get(f.res);
    const ext = extname(f.file).toLowerCase();
    if (!imp) { checks.warn('import', `${f.res}: never imported by Godot (open the editor or run audio import)`); continue; }
    if (cat === 'music' || cat === 'ambience') {
      musicFiles.add(f.res);
      if (!imp.isLoop) checks.fail('music_loop', `${f.res}: ${cat} not looping (${ext === '.wav' ? 'edit/loop_mode' : 'loop'} off): it stops after one play (unless only used in a playlist / as a stinger)`);
      if (ext === '.wav' && (a?.loudness ? true : true)) {
        const sec = f.bytes / (44100 * 2 * 2);
        if (sec > 30) checks.warn('music_format', `${f.res}: ${fmtBytes(f.bytes)} WAV ${cat}: use Ogg Vorbis for long music (WAV/QOA is for short repeated SFX)`);
      }
      if (cat === 'music' && f.bytes > (profile.budgets?.music_track_mb ?? 6) * (1 << 20)) checks.warn('size', `${f.res}: ${fmtBytes(f.bytes)} > music track budget ${profile.budgets?.music_track_mb ?? 6} MB`);
    }
    const frequent = ev?.frequent || FREQ_NAMES.test(ev?.id ?? basename(f.res));
    if (['sfx', 'ui', 'tick'].includes(cat) && ext !== '.wav' && frequent) checks.warn('sfx_format', `${f.res}: ${ext.slice(1)} for a frequent short SFX: Ogg/MP3 decoding costs CPU per voice; use WAV (QOA)`);
  }

  // ---- bank spec (no engine)
  for (const [id, e] of Object.entries(spec.events ?? {})) {
    const n = (e.variations ?? []).length;
    const frequent = e.frequent || FREQ_NAMES.test(id);
    if (frequent && n < minVar) checks.warn('variations', `event "${id}"${e.frequent ? '' : ' (name suggests a frequent sound)'}: ${n} variation(s) < ${minVar}: repetition fatigue`);
    if (frequent && (e.max_polyphony ?? 4) <= 1) checks.warn('polyphony', `event "${id}": frequent with max_polyphony 1 (each new one cuts the last)`);
    for (const v of e.variations ?? []) if (!existsSync(resToAbs(info.root, v))) checks.fail('bank_spec', `event "${id}": ${v} missing`);
  }

  // ---- what Godot loads: bank, music resources, layout
  let dumped = null;
  if (!opt['no-godot']) {
    const { godot } = prepareProject(info, opt);
    const bankRes = spec.out ?? profile.import?.bank ?? 'res://audio/sound_bank.tres';
    const musicRes = walk(join(info.root, 'audio', 'music'), ['.tres']).map((f) => 'res://' + posix(f.slice(info.root.length + 1)));
    const out = workDir(info.root, 'dump_audit.json');
    const args = ['--out', posix(out), '--layout', info.busLayout];
    if (existsSync(resToAbs(info.root, bankRes))) args.push('--bank', bankRes);
    if (musicRes.length) args.push('--music', musicRes.join('|'));
    await runTool(godot, info.root, 'dump', args, { echo: !!opt.verbose });
    const d = readJson(out, {});
    if (d.bank?.ok) {
      dumped = new Map(d.bank.events.map((ev) => [ev.id, ev]));
      for (const ev of d.bank.events) {
        const t = targetFor(profile, ev.category);
        const eff = ev.measured_lufs + ev.volume_db;
        if (ev.measured_lufs && Math.abs(eff - t.lufs) > t.tol + 1) checks.warn('level_outlier', `event "${ev.id}": plays at ${fmtDb(eff)} LUFS vs ${ev.category} target ${fmtDb(t.lufs)} (re-run audio bank)`);
        if (ev.volume_db > 12) checks.warn('gain', `event "${ev.id}": +${ev.volume_db} dB gain`);
        const vars = ev.stream?.class === 'AudioStreamRandomizer' ? ev.stream.streams.length : 1;
        if (ev.frequent && vars < minVar) checks.warn('variations', `bank event "${ev.id}": ${vars} variation(s) in the built bank`);
      }
      checks.pass('bank', `${d.bank.path}: ${d.bank.events.length} event(s), ${Object.keys(d.bank.music ?? {}).length} music state(s)`);
    } else if (Object.keys(spec.events ?? {}).length) checks.warn('bank', `bank spec has events but ${bankRes} is missing or not a SoundBank (audio bank)`);
    for (const mu of d.music ?? []) {
      for (const c of mu.clips ?? []) {
        const loops = c.loop === true || (c.streams ?? []).length > 0 && (c.streams ?? []).every((s) => s.loop);
        if (!loops && c.auto_advance === 0) checks.fail('clip_stops', `${mu.path} clip "${c.name}": no loop and no auto-advance: the music stops`);
      }
    }
    const lay = d.layout;
    if (lay?.exists) {
      const names = lay.buses.map((b) => b.name);
      for (const b of profile.buses?.list ?? []) if (!names.includes(b)) checks.warn('bus', `bus ${b} missing from the layout (audio bus init)`);
      const fx = lay.buses[0]?.effects ?? [];
      if (!fx.some((e) => e.class === 'AudioEffectHardLimiter')) checks.warn('limiter', 'no AudioEffectHardLimiter on Master');
      if (fx.some((e) => e.class === 'AudioEffectLimiter')) checks.warn('limiter_deprecated', 'AudioEffectLimiter on Master is deprecated: use AudioEffectHardLimiter');
      const duck = profile.buses?.duck;
      if (duck && !lay.buses.find((b) => b.name === duck.bus)?.effects.some((e) => e.class === 'AudioEffectCompressor' && e.sidechain === duck.under)) checks.warn('ducking', `${duck.bus} has no compressor keyed by ${duck.under}`);
    }
  }

  // ---- category balance as played (needs the spec; the built bank when the engine ran)
  balanceChecks({ root: info.root, profile, buses: busVolumes(info.root, info.busLayout), dumped }, spec.events ?? {}, checks);

  // ---- sizes
  const budget = (profile.budgets?.total_mb ?? 40) * (1 << 20);
  (total > budget ? checks.warn.bind(checks) : checks.pass.bind(checks))('size', `audio source files ${fmtBytes(total)} (budget ${profile.budgets?.total_mb ?? 40} MB)`);
  say(`AUDIO audit ${files.length} audio file(s), ${m.assets.length} tracked, ${Object.keys(spec.events ?? {}).length} event(s), ${musicFiles.size} music/ambience file(s)`);
  return checks.finish('audit');
}
export { statSync };
