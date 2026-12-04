// bank: build res://audio/sound_bank.tres (SoundBank) from docs/audio/sound-bank.json.
//   audio bank [--check] [--spec docs/audio/sound-bank.json] [--out res://audio/sound_bank.tres]
// Every variation is decoded BY GODOT inside the project (what the game plays: after trim, mono, QOA)
// and measured; gain_db "auto" = category target - mean level of the variations. The level is applied
// at playback (SoundEvent.volume_db): nothing is re-encoded. --check measures and judges, writes no bank.
import { join } from 'node:path';
import { EXIT, die, say, posix, writeJson, Checks, VERSION, fmtDb } from '../lib/util.mjs';
import { requireProject, loadProfile, targetFor, anchorLufs, resToAbs } from '../lib/project.mjs';
import { prepareProject, runTool, importProject } from '../lib/godot.mjs';
import { decodeInProject } from '../lib/analysis.mjs';
import { measureLoudness, levelFor } from '../lib/loudness.mjs';
import { loadSpec } from '../lib/bankspec.mjs';
import { layoutBuses } from '../lib/scan.mjs';
import { existsSync } from 'node:fs';

const r1 = (v) => Math.round(v * 10) / 10;

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const { spec, path, exists } = loadSpec(info.root, profile, opt.spec);
  if (!exists) die(EXIT.ARGS, `no bank spec at ${path}: import sounds first (audio import ... adds events) or copy templates/sound-bank.example.json`);
  const out = opt.out ?? spec.out ?? profile.import?.bank ?? 'res://audio/sound_bank.tres';
  const checks = new Checks();
  const ids = Object.keys(spec.events);
  if (!ids.length) die(EXIT.ARGS, `${path} has no events`);
  // decoding res:// needs every variation imported (and the addon for building): import first
  const { godot, addon } = prepareProject(info, opt);
  if (addon === 'ok') importProject(godot, info.root);

  // ---- decode every variation in the project (one Godot run)
  const allRes = [...new Set(ids.flatMap((id) => spec.events[id].variations ?? []))];
  const missing = allRes.filter((r) => !existsSync(resToAbs(info.root, r)));
  for (const m of missing) checks.fail('missing', `${m} does not exist`);
  const decoded = await decodeInProject(info, godot, allRes.filter((r) => !missing.includes(r)), { verbose: !!opt.verbose });
  const buses = layoutBuses(info.root, info.busLayout);
  if (!buses) checks.warn('buses', `no bus layout (${info.busLayout}): events will fall back to Master until audio bus init`);
  const minVar = profile.variations?.frequent_min ?? 3;

  const events = [];
  for (const id of ids) {
    const e = spec.events[id];
    const cat = e.category ?? 'sfx';
    const t = targetFor(profile, cat);
    const vars = (e.variations ?? []).filter((r) => decoded.get(r) && !decoded.get(r).error);
    for (const r of e.variations ?? []) if (decoded.get(r)?.error) checks.fail('decode', `${id}: ${r}: ${decoded.get(r).error}`);
    if (!vars.length) { checks.fail('event', `${id}: no playable variation`); continue; }
    const meas = vars.map((r) => ({ res: r, a: decoded.get(r), m: measureLoudness(decoded.get(r)) }));
    const levels = meas.map((x) => levelFor(x.m, t.measure)).filter(Number.isFinite);
    if (!levels.length) { checks.fail('silent', `${id}: all variations silent`); continue; }
    const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
    const spread = Math.max(...levels) - Math.min(...levels);
    const tp = Math.max(...meas.map((x) => x.m.truePeakDb));
    const auto = e.gain_db === undefined || e.gain_db === 'auto';
    let gain = auto ? r1(Math.max(-30, Math.min(18, t.lufs - mean))) : Number(e.gain_db);
    const eff = mean + gain;
    const tag = `${id} (${cat}, ${vars.length} var)`;
    const lvl = `${fmtDb(mean)} LUFS ${t.measure.replace('_', ' ')}${vars.length > 1 ? ` (spread ${spread.toFixed(1)} LU)` : ''}, gain ${fmtDb(gain)} dB${auto ? ' auto' : ' FIXED'} -> ${fmtDb(eff)} vs target ${fmtDb(t.lufs)} ±${t.tol}`;
    if (Math.abs(eff - t.lufs) > t.tol) checks.fail('level', `${tag}: ${lvl}: plays ${Math.abs(eff - t.lufs).toFixed(1)} LU ${eff > t.lufs ? 'too loud' : 'too quiet'}${auto ? '' : ' (gain_db fixed in the spec: set "auto")'}`);
    else checks.pass('level', `${tag}: ${lvl}`);
    if (gain > 12) checks.warn('gain', `${tag}: +${gain} dB boost raises the noise floor: find a hotter source`);
    if (tp + gain > t.ceiling + 0.05) checks.warn('true_peak', `${tag}: true peak ${fmtDb(tp)} + ${fmtDb(gain)} dB = ${fmtDb(tp + gain)} dBTP > ${t.ceiling}: the master limiter will catch it (fine for rare hits, not for frequent ones)`);
    if (spread > 4) checks.warn('spread', `${tag}: variations differ by ${spread.toFixed(1)} LU: some will sound weaker (pick closer takes)`);
    if (e.frequent && vars.length < minVar) checks.warn('variations', `${tag}: frequent event with ${vars.length} variation(s) (< ${minVar}): repetition fatigue ("machine-gun" effect)`);
    if (e.frequent && (e.max_polyphony ?? 4) <= 1) checks.warn('polyphony', `${tag}: frequent event with max_polyphony 1: each new hit cuts the previous one`);
    if (e.spatial === '3d' && meas.some((x) => x.a.channels.length > 1 && x.m && x.a.meta?.class === 'AudioStreamWAV' && x.a.meta?.stereo)) checks.warn('spatial', `${tag}: stereo stream on a 3D event`);
    if (buses && !buses.includes(e.bus ?? t.bus)) checks.fail('bus', `${tag}: bus "${e.bus ?? t.bus}" not in the layout [${buses.join(', ')}] (audio bus init)`);
    events.push({
      id, streams: vars, bus: e.bus ?? t.bus, volume_db: gain, max_polyphony: e.max_polyphony ?? 4, cooldown: e.cooldown ?? 0,
      random_pitch_semitones: e.random_pitch_semitones ?? 0, random_volume_db: e.random_volume_db ?? 0,
      spatial: e.spatial ?? 'auto', max_distance: e.max_distance ?? 0, unit_size: e.unit_size ?? 10, category: cat, frequent: !!e.frequent,
      measured_lufs: r1(mean),
    });
    say(`AUDIO EVENT ${id.padEnd(16)} ${cat.padEnd(8)} ${String(vars.length).padStart(2)} var  level ${fmtDb(mean).padStart(6)}  gain ${fmtDb(gain).padStart(6)} dB  -> ${fmtDb(eff)} LUFS  bus ${e.bus ?? t.bus}${e.random_pitch_semitones ? `  pitch ±${e.random_pitch_semitones} st` : ''}`);
  }
  for (const [state, target] of Object.entries(spec.music ?? {})) {
    const p = String(target).split('#')[0];
    if (!existsSync(resToAbs(info.root, p))) checks.fail('music', `state "${state}" -> ${target}: resource missing (audio music <spec>)`);
  }
  if (opt.check) return checks.finish(`bank --check ${events.length} event(s)`);

  const resolved = join(info.root, '.godot', 'audio_kit', 'bank_resolved.json');
  writeJson(resolved, { target_lufs: anchorLufs(profile), generated_by: `godot-game-audio ${VERSION}`, events, music: spec.music ?? {} });
  const r = await runTool(godot, info.root, 'bank', ['--spec', posix(resolved), '--out', out], { echo: false });
  for (const l of r.lines) if (/CHECK|ERROR/.test(l)) say(l);
  if (r.code !== 0) checks.fail('build', `bank.gd exit ${r.code}${r.engineErrors.length ? ': ' + r.engineErrors.slice(0, 3).join(' | ') : ''}`);
  else checks.pass('build', `${out}: ${events.length} event(s), ${Object.keys(spec.music ?? {}).length} music state(s)`);
  if (out !== 'res://audio/sound_bank.tres') say(`AUDIO NOTE custom bank path: set project setting audio_kit/sound_bank = "${out}" so AudioKit finds it`);
  return checks.finish(`bank ${out}`);
}
