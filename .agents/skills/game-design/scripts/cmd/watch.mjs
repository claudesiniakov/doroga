// watch: records the running game with Godot's Movie Maker into a PNG sequence and builds ONE contact sheet
// (sampled frames in a grid, each labelled with its game time) for a designer to Read: transitions, deaths,
// rewards, "does anything move here". The generic fallback - a project's own capture tooling is better.
// The recipe is the one proven in godot-cutscenes `film` (references/movie-maker.md):
//  - a real small window, never --headless (RenderingServer returns no pixels headless);
//  - frame size from a temporary override.cfg (window_width/height_override; --resolution alone only sizes the
//    window), restored byte for byte afterwards;
//  - --fixed-fps N: game time advances exactly 1/N per frame, so sheet time = game time; N must divide the
//    Movie Maker mix rate (48000 Hz default) or audio drifts;
//  - the game quits by itself (--quit-after frames) so the recording is closed properly; only the watchdog kills.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { esc, renderHtml } from '../lib/chart.mjs';
import { readPng, signature, sigDiff } from '../lib/png.mjs';
import { EXIT, die, line, num, posix, outDir, Checks } from '../lib/util.mjs';

const DEFAULT_GODOT = 'C:/ai-projects/Godot_v4.7.1-stable_win64/Godot_v4.7.1-stable_win64_console.exe';
const MAX_TILES = 60;
const STILL_DIFF = 6, BLANK_MEAN = 4; // luminance 0..255: per-cell change that counts as motion; near-black mean
const ERR_RE = /^(SCRIPT ERROR|ERROR:|USER ERROR|Parse Error)/;
const AFTER_DASHES = '--'; // parseArgs keeps everything after a bare -- under this key
const USAGE = 'usage: design watch --path <godot project> [--godot exe] [--args "game args"] [--scene res://x.tscn]'
  + ' [--seconds 20] [--every 0.5] [--fps 30] [--from 0] [--window 540x1200] [--name label] [--keep] [--timeout s]'
  + ' [-- game args] (game args starting with -- go after a bare -- or as --args="--x")';

function projectSettings(dir) {
  const out = {};
  let sec = '';
  for (const raw of readFileSync(join(dir, 'project.godot'), 'utf8').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith(';')) continue;
    const m = l.match(/^\[(.+)\]$/);
    if (m) { sec = m[1]; continue; }
    const eq = l.indexOf('=');
    if (eq > 0) out[`${sec}/${l.slice(0, eq).trim()}`] = l.slice(eq + 1).trim().replace(/^"|"$/g, '');
  }
  return out;
}

// --window WxH, else the project's viewport scaled so its short side is 540 px.
function windowSize(opt, ps) {
  if (opt.window !== undefined) {
    const m = String(opt.window).match(/^(\d+)x(\d+)$/i);
    if (!m) die(EXIT.ARGS, '--window must be WxH, e.g. 540x1200');
    return [Number(m[1]), Number(m[2])];
  }
  const vw = Number(ps['display/window/size/viewport_width'] ?? 1152);
  const vh = Number(ps['display/window/size/viewport_height'] ?? 648);
  const k = 540 / Math.min(vw, vh), even = (x) => Math.round(x / 2) * 2;
  return [even(vw * k), even(vh * k)];
}

// Appends the window override to <project>/override.cfg; returns restore(), which puts back the old bytes.
function withOverride(project, w, h) {
  const p = join(project, 'override.cfg');
  const prev = existsSync(p) ? readFileSync(p) : null;
  const old = prev ? prev.toString('utf8') : '';
  writeFileSync(p, `${old}${old && !old.endsWith('\n') ? '\n' : ''}; design watch (temporary)\n[display]\n`
    + `window/size/window_width_override=${w}\nwindow/size/window_height_override=${h}\n`);
  return () => { if (prev) writeFileSync(p, prev); else rmSync(p, { force: true }); };
}

const splitArgs = (s) => (!s || s === true ? []
  : [...String(s).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]));

function runGodot(godot, args, { timeoutMs, logFile }) {
  return new Promise((done) => {
    // silent: the watched run never plays the game's sound on the developer's machine
    const silent = args.includes('--audio-driver') ? args : ['--audio-driver', 'Dummy', ...args];
    const child = spawn(godot, silent, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '', pending = '', timedOut = false;
    const errors = [];
    const onData = (buf) => {
      log += buf.toString();
      const parts = (pending + buf.toString()).split(/\r?\n/);
      pending = parts.pop();
      for (const l of parts) {
        if (!ERR_RE.test(l.trim())) continue;
        errors.push(l.trim());
        if (errors.length <= 8) line('GODOT', l.trim());
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); done({ code: null, error: e, errors, timedOut }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      writeFileSync(logFile, log);
      done({ code, errors, timedOut });
    });
  });
}

// Length and peak of the WAV Movie Maker writes next to the frames (PCM 16/32 or float 32), or null.
function wavPeak(p) {
  if (!existsSync(p)) return null;
  const b = readFileSync(p);
  if (b.toString('ascii', 0, 4) !== 'RIFF') return null;
  let off = 12, fmt = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4), size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = { tag: b.readUInt16LE(off + 8), ch: b.readUInt16LE(off + 10), rate: b.readUInt32LE(off + 12),
        bits: b.readUInt16LE(off + 22) };
    }
    if (id === 'data' && fmt) {
      const bps = fmt.bits / 8, n = Math.floor(Math.min(size, b.length - off - 8) / bps);
      let peak = 0;
      for (let i = 0; i < n; i += 7) {
        const o = off + 8 + i * bps;
        const v = fmt.bits === 16 ? b.readInt16LE(o) / 32768
          : fmt.tag === 3 ? b.readFloatLE(o) : b.readInt32LE(o) / 2147483648;
        peak = Math.max(peak, Math.abs(v));
      }
      return { seconds: n / fmt.ch / fmt.rate, peak };
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

const tlabel = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

// Sample times from..from+seconds every `step` s, mapped to frame files (index = round(t * fps)); a tile is
// labelled with its frame's own game time i / fps (the game has advanced i fixed steps when it is drawn).
function sample(frames, { from, seconds, every, fps }) {
  const byIndex = new Map(frames.map((f) => [Number(f.match(/\d+/)[0]), f]));
  let step = Math.max(every, 1 / fps);
  const count = Math.floor(seconds / step + 1e-9);
  if (count > MAX_TILES) step *= Math.ceil(count / MAX_TILES);
  const tiles = [];
  for (let t = from; t < from + seconds - 1e-9; t += step) {
    const i = Math.round(t * fps);
    if (byIndex.has(i)) tiles.push({ t: i / fps, i, file: byIndex.get(i) });
  }
  return { tiles, step };
}

function sheetHtml(tiles, [w, h], title) {
  const tw = w >= h ? 288 : 160, th = Math.round((tw * h) / w), G = 6, CAP = 18, HEAD = 34;
  const cols = Math.max(1, Math.min(tiles.length, Math.floor(1560 / (tw + G))));
  const W = cols * (tw + G) + G, H = HEAD + Math.ceil(tiles.length / cols) * (th + CAP + G) + G;
  const cells = tiles.map((x) => `<figure><img src="frames/${x.file}" width="${tw}" height="${th}">`
    + `<figcaption>${tlabel(x.t)} <span>#${x.i}</span></figcaption></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box}
  body{background:#1e1f22;color:#eee;width:${W}px;height:${H}px;overflow:hidden;font:12px "Segoe UI",Arial,sans-serif}
  h1{font-size:14px;font-weight:600;height:${HEAD}px;line-height:${HEAD}px;padding:0 ${G + 2}px}
  .g{display:grid;grid-template-columns:repeat(${cols},${tw}px);gap:${G}px;padding:0 ${G}px ${G}px}
  img{display:block;background:#000} figcaption{height:${CAP}px;line-height:${CAP}px;font-weight:600}
  span{color:#999;font-weight:400}</style><h1>${esc(title)}</h1><div class="g">${cells}</div>`;
  return { html, W, H };
}

// Sampled frames that look the same (32x32 luminance grid, no cell changes by STILL_DIFF; byte hash if the PNG
// is exotic): runs of them longer than 2 s, whether all look the same, and which are blank (near black).
function stillRuns(tiles, dir) {
  const sig = tiles.map((x) => {
    const img = readPng(join(dir, x.file));
    return img ? signature(img) : { hash: createHash('sha1').update(readFileSync(join(dir, x.file))).digest('hex') };
  });
  const same = (a, b) => (a.cells && b.cells ? sigDiff(a, b) < STILL_DIFF : a.hash === b.hash);
  const runs = [];
  for (let i = 0, j; i < tiles.length; i = j) {
    for (j = i + 1; j < tiles.length && same(sig[j], sig[i]);) j++;
    if (j - i >= 3 && tiles[j - 1].t - tiles[i].t >= 2) runs.push([tiles[i].t, tiles[j - 1].t, j - i]);
  }
  const blank = tiles.filter((x, k) => sig[k].cells && sig[k].mean < BLANK_MEAN).map((x) => tlabel(x.t));
  return { runs, blank, allSame: tiles.length > 1 && sig.every((s) => same(s, sig[0])) };
}

function settings(opt) {
  const dir = opt.path && opt.path !== true ? opt.path : opt.project && opt.project !== true ? opt.project : '.';
  const project = resolve(String(dir));
  if (!existsSync(join(project, 'project.godot'))) die(EXIT.ARGS, `no project.godot in ${project}\n${USAGE}`);
  const godot = opt.godot && opt.godot !== true ? String(opt.godot) : process.env.GODOT || DEFAULT_GODOT;
  if (!existsSync(godot)) die(EXIT.SETUP, `Godot not found at ${godot} (pass --godot <exe> or set GODOT)`);
  const ps = projectSettings(project);
  const fps = num(opt.fps, 30), seconds = num(opt.seconds, 20), every = num(opt.every, 0.5), from = num(opt.from, 0);
  const mix = Number(ps['editor/movie_writer/mix_rate'] ?? 48000);
  if (!Number.isInteger(fps) || fps <= 0) die(EXIT.ARGS, '--fps must be a positive integer');
  if (mix % fps) {
    die(EXIT.ARGS, `--fps ${fps} does not divide the Movie Maker mix rate ${mix} Hz: audio would drift`
      + ' (use 10, 12, 15, 16, 20, 24, 25, 30, 48 or 60)');
  }
  if (!(seconds > 0) || !(every > 0) || !(from >= 0)) die(EXIT.ARGS, '--seconds and --every must be > 0, --from ≥ 0');
  const name = opt.name && opt.name !== true ? String(opt.name).replace(/[^\w.-]+/g, '_')
    : `${from}s-${from + seconds}s`;
  return { project, godot, fps, seconds, every, from, name, size: windowSize(opt, ps) };
}

export async function run(opt) {
  const s = settings(opt);
  const dir = outDir({ ...opt, project: s.project }, 'watch', s.name);
  const framesDir = join(dir, 'frames');
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  const total = Math.ceil((s.from + s.seconds) * s.fps) + 1;
  const args = ['--path', s.project, '--resolution', `${s.size[0]}x${s.size[1]}`, '--position', '0,0',
    '--fixed-fps', String(s.fps), '--write-movie', posix(join(framesDir, 'frame.png')), '--quit-after', String(total)];
  if (opt.scene && opt.scene !== true) args.push(String(opt.scene));
  const user = [...splitArgs(opt.args), ...(opt[AFTER_DASHES] ?? [])]; // --args "a b", --args="--x" or after --
  if (user.length) args.push('--', ...user);
  line('WATCH', `${s.project}: ${s.size[0]}x${s.size[1]} @ ${s.fps} fps, ${s.from + s.seconds} s game time`
    + ` (${total} frames)${opt.scene ? `, scene ${opt.scene}` : ''}${user.length ? `, args ${user.join(' ')}` : ''}`);
  const restore = withOverride(s.project, ...s.size);
  const onSig = () => { restore(); process.exit(EXIT.ENGINE); };
  process.once('SIGINT', onSig);
  let r;
  try {
    const timeoutMs = 1000 * num(opt.timeout, Math.max(120, (s.from + s.seconds) * 15 + 60));
    r = await runGodot(s.godot, args, { timeoutMs, logFile: join(dir, 'godot.log') });
  } finally { restore(); process.removeListener('SIGINT', onSig); }
  if (r.error) die(EXIT.SETUP, `cannot start Godot: ${r.error.message}`);
  return report(s, r, { dir, framesDir, total }, opt);
}

function checkRecording(s, r, frames, { dir, framesDir, total }, checks) {
  const log = posix(join(dir, 'godot.log'));
  line('FRAMES', `${frames.length} PNG frames (${(frames.length / s.fps).toFixed(2)} s at ${s.fps} fps)`
    + ` in ${posix(framesDir)}`);
  const wav = wavPeak(join(framesDir, 'frame.wav'));
  const db = wav && wav.peak > 0 ? (20 * Math.log10(wav.peak)).toFixed(1) : '-inf';
  if (wav) line('AUDIO', `${wav.seconds.toFixed(2)} s, peak ${db} dBFS${wav.peak < 1e-4 ? ' (silent)' : ''}`);
  if (r.timedOut) checks.fail('frames', `the watchdog stopped Godot (no quit after ${total} frames) — see ${log}`);
  else if (!frames.length) checks.fail('frames', `no frames written (Godot exit ${r.code}) — see ${log}`);
  else if (frames.length < total - 2) {
    checks.warn('frames', `${frames.length}/${total} frames: the game quit or crashed early`);
  } else checks.pass('frames', `${frames.length} frames, Godot exit ${r.code}`);
  if (r.errors.length) {
    checks.warn('engine', `${r.errors.length} engine error line(s) while recording (first above; ${log})`);
  }
}

function checkMotion(tiles, framesDir, checks) {
  const st = stillRuns(tiles, framesDir);
  for (const [a, b, n] of st.runs.slice(0, 6)) {
    line('STILL', `${tlabel(a)}–${tlabel(b)}: ${n} sampled frames look the same (nothing moved)`);
  }
  if (st.blank.length) {
    line('BLANK', `${st.blank.length} near-black sampled frame(s): ${st.blank.slice(0, 12).join(', ')}`);
  }
  if (st.allSame) {
    checks.warn('motion', 'every sampled frame looks the same — paused, waiting for input, or a blank screen?');
  } else checks.pass('motion', `${tiles.length} sampled frames, ${st.runs.length} still stretch(es) ≥ 2 s`);
}

function report(s, r, paths, opt) {
  const checks = new Checks();
  const frames = readdirSync(paths.framesDir).filter((f) => /^frame\d+\.png$/.test(f)).sort();
  checkRecording(s, r, frames, paths, checks);
  const { tiles, step } = sample(frames, s);
  if (step !== s.every) line('INFO', `--every raised to ${step} s to keep the sheet at ≤ ${MAX_TILES} frames`);
  let keep = !!opt.keep;
  if (tiles.length) {
    checkMotion(tiles, paths.framesDir, checks);
    const title = `watch ${s.name}: ${s.from}–${s.from + s.seconds} s, every ${step} s,`
      + ` ${s.size[0]}x${s.size[1]} @ ${s.fps} fps`;
    const { html, W, H } = sheetHtml(tiles, s.size, title);
    const res = renderHtml(html, join(paths.dir, `${s.name}_sheet.png`), { W, H, browser: opt.browser });
    if (res.ok) { checks.pass('sheet', `${tiles.length} frames in one sheet`); line('SHEET', res.png); }
    else {
      keep = true;
      checks.warn('sheet', `sheet not rendered (${res.why}); frames kept in ${posix(paths.framesDir)}`);
    }
  }
  if (!keep && frames.length) {
    rmSync(paths.framesDir, { recursive: true, force: true });
    line('CLEAN', 'raw frames removed (--keep keeps them)');
  }
  return checks.finish(`watch ${s.name}: ${frames.length} frames, sheet of ${tiles.length}`);
}
