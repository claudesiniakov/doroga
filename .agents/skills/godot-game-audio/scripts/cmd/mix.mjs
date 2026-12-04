// mix: listen to the game headlessly and judge the mix with numbers.
//   audio mix [--scene res://...] [--seconds 20] [--buses Master,Music,SFX,UI,Voice,Ambience]
// Runs the scene (default: profile.mix.scene, else the main scene) with AudioEffectCapture at the end of
// each bus; the Dummy audio driver mixes in REAL time, so a 20 s check takes ~20 s. Then measures the
// Master capture: integrated loudness vs the profile anchor, true peak vs the ceiling, clipped samples,
// momentary spikes; per-bus levels; max simultaneous voices; ducking of Music while Voice is active.
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { EXIT, die, say, posix, num, list, readJson, Checks, timestamp, fmtDb } from '../lib/util.mjs';
import { requireProject, loadProfile, anchorLufs, workDir } from '../lib/project.mjs';
import { prepareProject, runTool } from '../lib/godot.mjs';
import { readWav, writeWav } from '../lib/wav.mjs';
import { measureLoudness } from '../lib/loudness.mjs';
import { cardImage, writePng } from '../lib/plot.mjs';
import { makeSheet } from '../sheet/sheet.mjs';

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// RMS dB per 100 ms window of a capture
function windowsDb(a, win = 0.1) {
  const n = Math.round(win * a.sampleRate), out = [];
  for (let s = 0; s + n <= a.channels[0].length; s += n) {
    let acc = 0;
    for (const ch of a.channels) for (let i = s; i < s + n; i++) acc += ch[i] * ch[i];
    out.push(10 * Math.log10(acc / (n * a.channels.length) + 1e-20));
  }
  return out;
}

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const showcase = opt.showcase ? list(opt.showcase) : [];
  const scene = opt.scene ?? profile.mix?.scene ?? info.mainScene;
  if (!showcase.length && !scene) die(EXIT.ARGS, 'no scene or showcase: pass --scene res://... or --showcase ev1,ev2,...');
  const gap = num(opt.gap, 0.85);
  const defaultSec = showcase.length ? Math.max(4, Math.ceil((opt.music ? 0.8 : 0.25) + showcase.length * gap + 1.5)) : (profile.mix?.seconds ?? 20);
  const seconds = num(opt.seconds, defaultSec);
  const buses = list(opt.buses).length ? list(opt.buses) : ['Master', ...(profile.buses?.list ?? ['Music', 'SFX', 'UI', 'Voice', 'Ambience'])];
  const { godot } = prepareProject(info, opt);
  const out = workDir(info.root, 'mix', timestamp());
  const label = showcase.length ? `showcase(${showcase.join(',')})` : scene;
  say(`AUDIO mix ${label} for ${seconds} s (real time, headless)...`);
  const gargs = ['--seconds', String(seconds), '--out', posix(out), '--buses', buses.join(','), '--layout', info.busLayout];
  if (showcase.length) {
    gargs.push('--showcase', showcase.join(','), '--gap', String(gap));
    if (opt.music) gargs.push('--music', String(opt.music));
  } else {
    gargs.push('--scene', scene);
  }
  const r = await runTool(godot, info.root, 'mix', gargs, { timeoutMs: (seconds + 90) * 1000, killOnScriptError: false });
  const rep = readJson(join(out, 'mix_report.json'), null);
  if (!rep) die(r.code === EXIT.TIMEOUT ? EXIT.TIMEOUT : EXIT.ENGINE, `mix capture produced no report (exit ${r.code}); log: ${join(info.root, '.godot', 'audio_kit', 'logs', 'mix.log')}`);
  const checks = new Checks();
  // quitting a running scene reports leaked resources: engine noise, not a problem of the scene
  const errs = r.engineErrors.filter((e) => !/resources still in use at exit|ObjectDB instances leaked|^\s*at: /.test(e));
  if (errs.length) checks.warn('engine', `${errs.length} engine/script error(s) while running the scene: ${errs.slice(0, 3).join(' | ')}`);

  const anchor = anchorLufs(profile);
  const tol = profile.loudness?.tolerance_lu ?? 2;
  const ceiling = profile.loudness?.true_peak_dbtp ?? -1;
  const caps = {};
  for (const [b, f] of Object.entries(rep.files)) if (existsSync(f)) caps[b] = readWav(f);
  const master = caps.Master;
  if (!master || !master.channels[0].length) { checks.fail('capture', 'no Master capture'); return checks.finish('mix'); }
  const dur = master.channels[0].length / master.sampleRate;
  if (dur < seconds * 0.8) checks.warn('capture', `captured ${dur.toFixed(1)} s of ${seconds} s (machine too busy? discarded frames ${JSON.stringify(rep.discarded)})`);
  const m = measureLoudness(master);
  let over = 0;
  for (const ch of master.channels) for (const v of ch) if (Math.abs(v) >= 1.0) over++;
  say(`AUDIO MASTER ${dur.toFixed(1)} s @${master.sampleRate} Hz: I ${fmtDb(m.integrated)} LUFS · M max ${fmtDb(m.momentaryMax)} · S max ${fmtDb(m.shortTermMax)} · TP ${fmtDb(m.truePeakDb)} dBTP · sample peak ${fmtDb(m.samplePeakDb)} dBFS${m.lra != null ? ` · LRA ${m.lra.toFixed(1)} LU` : ''}`);
  if (!Number.isFinite(m.integrated)) checks.fail('silent', 'nothing audible on Master (scene plays nothing? bank missing? everything muted?)');
  else {
    const d = m.integrated - anchor;
    const msg = `integrated ${fmtDb(m.integrated)} LUFS vs ${profile.platform} target ${fmtDb(anchor)} ±${tol} over ${dur.toFixed(0)} s of this scene`;
    if (Math.abs(d) <= tol) checks.pass('loudness', msg);
    else checks.warn('loudness', `${msg}: ${Math.abs(d).toFixed(1)} LU ${d > 0 ? 'hot' : 'quiet'} (a short test scene is not the whole game: confirm on a longer, typical session)`);
    if (m.momentaryMax > anchor + 10) checks.warn('spikes', `momentary max ${fmtDb(m.momentaryMax)} LUFS is ${(m.momentaryMax - anchor).toFixed(1)} LU over the anchor: a jump scare or a stacking problem`);
  }
  if (m.truePeakDb > ceiling + 0.05) checks.fail('true_peak', `true peak ${fmtDb(m.truePeakDb)} dBTP > ${ceiling} dBTP (limiter missing or after-limiter gain)`);
  else checks.pass('true_peak', `true peak ${fmtDb(m.truePeakDb)} dBTP <= ${ceiling}`);
  if (over) checks.fail('clipping', `${over} sample(s) at or over full scale on Master`);
  else checks.pass('clipping', 'no samples at full scale');

  for (const [b, a] of Object.entries(caps)) {
    if (b === 'Master') continue;
    const bm = measureLoudness(a, { truePeak: false, lra: false });
    say(`AUDIO BUS ${b.padEnd(8)} I ${fmtDb(bm.integrated).padStart(6)} LUFS · M max ${fmtDb(bm.momentaryMax).padStart(6)} · peak ${fmtDb(bm.samplePeakDb)} dBFS`);
  }
  const maxV = rep.max_voices ?? 0;
  const budget = profile.budgets?.voices ?? 32;
  (maxV > budget ? checks.warn.bind(checks) : checks.pass.bind(checks))('voices', `max ${maxV} player(s) playing at once (budget ${budget})`);

  // ducking: Music level while Voice is active vs while it is not (100 ms windows)
  if (caps.Voice && caps.Music) {
    const v = windowsDb(caps.Voice), mu = windowsDb(caps.Music);
    const n = Math.min(v.length, mu.length);
    const on = [], off = [];
    for (let i = 0; i < n; i++) { if (mu[i] < -70) continue; (v[i] > -45 ? on : off).push(mu[i]); }
    if (on.length < 3) checks.note('ducking', 'Voice was not active long enough during the capture: ducking not exercised (play a line in the test scene)');
    else if (off.length < 3) checks.note('ducking', 'Music only played while Voice was active: no reference level');
    else {
      const duck = median(off) - median(on);
      const msg = `Music ${duck.toFixed(1)} dB lower while Voice is active (median of ${on.length} vs ${off.length} windows of 100 ms)`;
      if (duck > 15) checks.warn('ducking', `${msg}: the music vanishes under dialogue (raise the compressor threshold or lower its ratio; ~6-10 dB is typical)`);
      else if (duck >= 3) checks.pass('ducking', msg);
      else checks.warn('ducking', `${msg}: dialogue competes with the music (audio bus init adds a sidechain compressor)`);
    }
  }
  const card = join(out, 'master.png');
  writePng(card, cardImage(master, { title: `${label} master ${dur.toFixed(1)} s`, w: 960 }));
  const cards = [{ n: 1, name: `Master · ${label}`, png: card, lines: [`I ${fmtDb(m.integrated)} LUFS · M max ${fmtDb(m.momentaryMax)} · TP ${fmtDb(m.truePeakDb)} dBTP`, `voices max ${maxV} · driver ${rep.driver} · ${rep.rate} Hz`] }];
  const sheet = makeSheet(cards, join(out, 'sheet.png'), { title: `audio mix ${label}`, cols: 1, wide: true });
  const listenWav = join(out, 'master_listen.wav');
  writeWav(listenWav, master, { bits: 16 });
  say(`AUDIO SHEET ${sheet.png}`);
  say(`AUDIO WAV ${listenWav}`);
  say('AUDIO NOTE LISTEN to AUDIO WAV via read_file to audit cohesion, balance, timbre, and tails as rendered by Godot.');
  return checks.finish(`mix ${label}`);
}
