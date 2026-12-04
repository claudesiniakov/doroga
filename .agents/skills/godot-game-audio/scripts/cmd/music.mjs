// music: adaptive music resources from a JSON spec, proven by an offline render.
//   audio music template <explore-combat|layers|menu-playlist> --name <n>   copy a template to docs/audio/music/<n>.json
//   audio music <docs/audio/music/<n>.json | n> [--out res://audio/music/<n>.tres] [--no-render]
// Builds AudioStreamInteractive (horizontal: clips + transition rules), AudioStreamSynchronized
// (vertical layers) or AudioStreamPlaylist; sets loop/bpm/beat_count/bar_beats in the clips' .import
// files (Ogg/MP3); renders the spec's test plan with mix_audio (switch requests at given times) and checks:
// each transition lands on the bar/beat grid it asked for, every looping clip wraps without a click,
// no clip silently stops. Registers the states in docs/audio/sound-bank.json (music map) for AudioKit.music().
import { existsSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, isAbsolute, basename, extname } from 'node:path';
import { EXIT, die, say, posix, readJson, writeJson, stripMeta, slugify, Checks, SKILL_DIR, fmtDb } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, workDir, targetFor } from '../lib/project.mjs';
import { prepareProject, runTool, importProject } from '../lib/godot.mjs';
import { parseImport, patchImport, dropFsCache, invalidateImport } from '../lib/importfile.mjs';
import { decodeInProject } from '../lib/analysis.mjs';
import { readWav } from '../lib/wav.mjs';
import { measureLoudness } from '../lib/loudness.mjs';
import { clickAt } from '../lib/descriptors.mjs';
import { cardImage, writePng } from '../lib/plot.mjs';
import { makeSheet } from '../sheet/sheet.mjs';
import { loadSpec, saveSpec } from '../lib/bankspec.mjs';

const TPL = join(SKILL_DIR, 'templates', 'music');

function streamsOf(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (v?.layers) for (const l of v.layers) streamsOf(l.stream, out);
  return out;
}

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  if (opt._[0] === 'template') {
    const t = opt._[1];
    const all = readdirSync(TPL).map((f) => basename(f, '.json'));
    if (!all.includes(t)) die(EXIT.ARGS, `templates: ${all.join(', ')}`);
    const name = slugify(opt.name ?? t);
    const dst = join(info.root, 'docs', 'audio', 'music', `${name}.json`);
    if (existsSync(dst) && !opt.force) die(EXIT.ARGS, `${dst} exists (--force to overwrite)`);
    mkdirSync(join(dst, '..'), { recursive: true });
    const spec = readJson(join(TPL, `${t}.json`));
    spec.name = name;
    writeJson(dst, spec);
    say(`AUDIO wrote ${dst}: replace the stream paths with your imported tracks, then: audio music ${name}`);
    say('AUDIO RESULT PASS template');
    return EXIT.OK;
  }
  const arg = opt._[0];
  if (!arg) die(EXIT.ARGS, 'usage: audio music <spec.json|name> | audio music template <name> --name <n>');
  const specFile = [arg, join(info.root, arg), join(info.root, 'docs', 'audio', 'music', `${arg}.json`), join(info.root, 'docs', 'audio', 'music', arg)].find((p) => existsSync(p) && p.endsWith('.json'));
  if (!specFile) die(EXIT.ARGS, `music spec not found: ${arg} (audio music template <t> --name ${arg})`);
  const spec = stripMeta(readJson(specFile));
  const name = slugify(spec.name ?? basename(specFile, '.json'));
  const out = opt.out ?? spec.out ?? `${(profile.import?.dir ?? 'res://audio').replace(/\/$/, '')}/music/${name}.tres`;
  const type = spec.type ?? 'interactive';
  const checks = new Checks();
  const { godot } = prepareProject(info, opt);

  // ---- streams: exist, import params (loop + beat grid) for Ogg/MP3
  const clips = spec.clips ?? [];
  const all = type === 'interactive' ? clips.flatMap((c) => streamsOf(c.stream)) : type === 'synchronized' ? (spec.layers ?? []).flatMap((l) => streamsOf(l.stream)) : (spec.streams ?? []);
  let patched = 0;
  const usesGrid = (spec.transitions ?? []).some((t) => ['next_bar', 'next_beat'].includes(t.from_time ?? 'next_bar'));
  for (const res of [...new Set(all)]) {
    const abs = resToAbs(info.root, res);
    if (!existsSync(abs)) { checks.fail('stream', `${res} missing (import it: audio import ... --category music)`); continue; }
    const imp = parseImport(abs + '.import');
    if (!imp) { checks.fail('stream', `${res} has no .import (not imported yet)`); continue; }
    const clip = clips.find((c) => streamsOf(c.stream).includes(res));
    const wantLoop = type === 'playlist' ? false : clip?.loop !== false;
    if (imp.importer === 'wav') {
      if (wantLoop && !imp.isLoop && patchImport(abs + '.import', { 'edit/loop_mode': 2, 'edit/loop_begin': 0, 'edit/loop_end': -1 })) { invalidateImport(info.root, abs); patched++; }
      if (usesGrid && type === 'interactive') checks.warn('beat_grid', `${res} is WAV: AudioStreamWAV has no bpm, so next_bar/next_beat transitions from it cannot find the grid (encode to Ogg: audio encode ... --loop)`);
    } else {
      const bpm = clip?.bpm ?? spec.bpm ?? imp.params.bpm;
      const changes = { loop: wantLoop };
      if (bpm) changes.bpm = bpm;
      // beat_count > 0 moves the loop end to beat_count * 60 / bpm (Godot ignores the file end then):
      // files encoded with the loop pad (loop_offset > 0) must keep beat_count 0
      if (clip?.beats && !(Number(imp.params.loop_offset) > 0)) changes.beat_count = clip.beats;
      if (clip?.bar_beats ?? spec.bar_beats) changes.bar_beats = clip?.bar_beats ?? spec.bar_beats;
      if (patchImport(abs + '.import', changes)) { invalidateImport(info.root, abs); patched++; }
      const now = parseImport(abs + '.import').params;
      if (usesGrid && !(now.bpm > 0)) checks.warn('beat_grid', `${res}: bpm 0 - bar/beat transitions need "bpm" in the spec or audio import --bpm`);
    }
  }
  if (patched) {
    dropFsCache(info.root);
    const r = importProject(godot, info.root);
    say(`AUDIO reimported ${patched} stream(s) with loop/beat settings${r.ok ? '' : ' (import reported errors)'}`);
  }
  if (checks.count('FAIL')) return checks.finish(`music ${name}`);

  // ---- build + render
  const tmp = workDir(info.root, 'music', name);
  mkdirSync(tmp, { recursive: true });
  const test = spec.test ?? (type === 'interactive' && clips.length > 1 ? { switches: [{ at: 2.3, to: clips[1].name }], seconds: 10 } : { seconds: 8 });
  const resolved = join(tmp, 'spec_resolved.json');
  writeJson(resolved, { ...spec, type, test });
  const renderWav = join(tmp, 'render.f32.wav');
  const reportFile = join(tmp, 'report.json');
  const args = ['--spec', posix(resolved), '--out', out, '--report', posix(reportFile)];
  if (!opt['no-render']) args.push('--render', posix(renderWav));
  const r = await runTool(godot, info.root, 'music', args);
  if (r.code !== 0) { checks.fail('build', `music.gd exit ${r.code}${r.engineErrors.length ? ': ' + r.engineErrors.slice(0, 3).join(' | ') : ''}`); return checks.finish(`music ${name}`); }
  const rep = readJson(reportFile);
  checks.pass('build', `${out}: ${rep.info.class}${rep.info.clips ? ` ${rep.info.clips.length} clips, ${rep.info.transitions} transition rule(s)` : ''}${rep.info.streams ? ` ${rep.info.streams.length} streams` : ''}`);

  // ---- clips that stop
  for (const c of rep.info.clips ?? []) {
    const loops = c.loop === true || (c.class === 'AudioStreamSynchronized' && (c.streams ?? []).every((s) => s.loop));
    if (!loops && c.auto_advance === 0) checks.fail('clip_stops', `clip "${c.name}" (${c.class}) does not loop and has no auto-advance: music stops after ${Number(c.length).toFixed(1)} s`);
  }
  if (type === 'synchronized') for (const s of rep.info.streams ?? []) if (!s.loop) checks.fail('layer_stops', `layer ${s.path}: not looping`);
  if (type === 'synchronized') {
    const lens = (rep.info.streams ?? []).map((s) => Number(s.length));
    if (lens.length && Math.max(...lens) - Math.min(...lens) > 0.05) checks.warn('layer_length', `layers differ in length (${lens.map((l) => l.toFixed(2)).join(', ')} s): they drift apart after the first loop`);
  }

  // ---- render: transition timing on the grid
  const markers = [];
  if (rep.render) {
    const audio = readWav(renderWav);
    const m = measureLoudness(audio, { lra: false });
    const t = targetFor(profile, 'music');
    say(`AUDIO render ${(rep.render.frames / rep.render.rate).toFixed(2)} s: I ${fmtDb(m.integrated)} LUFS (music target ${fmtDb(t.lufs)}; set the level per clip in the source/bank, not here), TP ${fmtDb(m.truePeakDb)} dBTP`);
    const clipInfo = Object.fromEntries((rep.info.clips ?? []).map((c) => [c.name, c]));
    const switches = test.switches ?? [];
    let curClip = clips.find((c) => c.name === (spec.initial ?? clips[0]?.name));
    let clipStart = 0;
    for (const sw of switches) {
      const ev = rep.render.events.find((e) => Math.abs(e.requested_at - sw.at) < 0.02 && e.clip === sw.to) ?? rep.render.events.find((e) => e.clip === sw.to && e.at >= sw.at);
      markers.push({ t: sw.at, color: [255, 255, 255] });
      if (!ev) { checks.fail('transition', `switch to "${sw.to}" requested at ${sw.at}s never happened`); continue; }
      markers.push({ t: ev.at, color: [255, 210, 63] });
      const rule = (spec.transitions ?? []).find((x) => (x.from === curClip?.name || x.from === '*') && (x.to === sw.to || x.to === '*')) ?? {};
      const ci = clipInfo[curClip?.name] ?? {};
      const bpm = Number(ci.bpm || (ci.streams?.[0]?.bpm) || 0), barBeats = Number(ci.bar_beats || ci.streams?.[0]?.bar_beats || 4);
      const from = rule.from_time ?? 'next_bar';
      let expected = null;
      if (from === 'immediate') expected = sw.at;
      else if (bpm > 0 && (from === 'next_bar' || from === 'next_beat')) {
        const unit = (60 / bpm) * (from === 'next_bar' ? barBeats : 1);
        expected = clipStart + Math.ceil((sw.at - clipStart - 1e-6) / unit) * unit;
      }
      const tol = rep.render.chunk_s * 1.5 + 0.005;
      const desc = `"${curClip?.name}" -> "${sw.to}" (${from}${bpm ? `, ${bpm} bpm, ${barBeats}/bar` : ''}): requested ${sw.at.toFixed(3)} s, switched ${ev.at.toFixed(3)} s`;
      if (expected === null) checks.warn('transition', `${desc}: no beat grid to verify against`);
      else if (Math.abs(ev.at - expected) <= tol) checks.pass('transition', `${desc} = on the ${from.replace('next_', '')} at ${expected.toFixed(3)} s`);
      else checks.fail('transition', `${desc}, expected ${expected.toFixed(3)} s (off by ${(ev.at - expected).toFixed(3)} s)`);
      const k = Math.round(ev.at * audio.sampleRate);
      const cr = clickAt(audio, k);
      if (rule.fade === 'disabled' && cr > 3) checks.warn('transition_click', `${desc}: hard cut clicks (x${cr.toFixed(1)}): use a fade or cut on silence`);
      curClip = clips.find((c) => c.name === sw.to);
      clipStart = ev.at;
    }
    const card = join(tmp, 'render.png');
    writePng(card, cardImage(audio, { title: `${name} test render (white = request, yellow = switch)`, markers, w: 960 }));
    const sheet = makeSheet([{ n: 1, name: `${name} · ${rep.info.class}`, png: card, lines: rep.render.events.map((e) => `${e.at.toFixed(3)} s -> ${e.clip}${e.requested_at >= 0 ? ` (requested ${e.requested_at.toFixed(3)} s)` : ''}`).concat([`I ${fmtDb(m.integrated)} LUFS · TP ${fmtDb(m.truePeakDb)} dBTP`]) }], join(tmp, 'sheet.png'), { title: `audio music ${name}`, cols: 1, wide: true });
    say(`AUDIO SHEET ${sheet.png}`);
  }

  // ---- loop seams of every looping clip, rendered by Godot through the wrap
  const loopStreams = [...new Set(all)].filter((res) => {
    const s = (rep.info.clips ?? []).flatMap((c) => (c.streams ? c.streams : [c])).concat(rep.info.streams ?? []).find((x) => x.path === res);
    return s?.loop;
  });
  if (loopStreams.length && !opt['no-render']) {
    const lens = Object.fromEntries((rep.info.clips ?? []).flatMap((c) => (c.streams ? c.streams : [c])).concat(rep.info.streams ?? []).map((s) => [s.path, Number(s.length)]));
    const maxLen = Math.max(...loopStreams.map((s) => lens[s] ?? 0));
    const dec = await decodeInProject(info, godot, loopStreams, { renderSeconds: maxLen + 1.5 });
    for (const res of loopStreams) {
      const a = dec.get(res);
      if (!a || a.error) { checks.warn('loop_seam', `${res}: could not render (${a?.error})`); continue; }
      const wrap = Math.round((lens[res] ?? 0) * a.sampleRate);
      const cr = clickAt(a, wrap);
      const msg = `${res}: wrap at ${(lens[res] ?? 0).toFixed(3)} s rendered by Godot, click x${cr.toFixed(1)} (<=1.5 smooth)`;
      if (cr > 3) checks.fail('loop_seam', `${msg}: audible click every loop`);
      else if (cr > 1.5) checks.warn('loop_seam', msg);
      else checks.pass('loop_seam', msg);
    }
  }

  // ---- states -> bank spec music map
  const { spec: bank, raw, path: bankPath } = loadSpec(info.root, profile);
  const states = spec.states ?? (type === 'interactive' ? Object.fromEntries(clips.map((c) => [c.name, c.name])) : { [name]: null });
  for (const [state, clip] of Object.entries(states)) bank.music[state] = clip ? `${out}#${clip}` : out;
  saveSpec(bankPath, bank, raw);
  say(`AUDIO states ${Object.keys(states).join(', ')} -> ${posix(bankPath)} (music map); run audio bank, then AudioKit.music("${Object.keys(states)[0]}")`);
  return checks.finish(`music ${out}`);
}
export { extname, isAbsolute };
