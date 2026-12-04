// Find the Godot executable, install/refresh the audio_kit addon, import, and run GDScript tools with
// a watchdog. Discovery is the same as godot-3d-assets / godot-character-animation (console builds
// preferred on Windows: only they have capturable stdout).
//
// Two kinds of Godot runs:
//   - addon tools in the USER's project: res://addons/audio_kit/tools/<name>.gd (bank, bus, music, mix, dump)
//   - worker scripts in a PRIVATE project (%LOCALAPPDATA%/godot-game-audio/worker): decode and encode,
//     so analysing a file never writes anything into the user's project.
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync, mkdirSync, readFileSync, cpSync, rmSync, copyFileSync } from 'node:fs';
import { join, basename, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { EXIT, AudioError, say, posix, SKILL_DIR, SCRIPTS_DIR, VERSION, cacheDir } from './util.mjs';

function candidates() {
  const roots = [process.env.GODOT_HOME, 'C:/ai-projects', join(os.homedir(), 'Godot'), join(os.homedir(), 'Downloads'),
    'C:/Godot', 'C:/Program Files/Godot', 'C:/Program Files', join(os.homedir(), 'scoop/apps/godot/current'),
    '/Applications', '/usr/local/bin', '/opt'].filter(Boolean);
  const out = [];
  for (const r of roots) {
    if (!existsSync(r)) continue;
    let entries = [];
    try { entries = readdirSync(r); } catch { continue; }
    for (const e of entries) {
      if (!/^godot/i.test(e)) continue;
      const p = join(r, e);
      try {
        if (statSync(p).isDirectory()) for (const f of readdirSync(p)) out.push(join(p, f));
        else out.push(p);
      } catch { /* ignore */ }
    }
  }
  return out.filter((f) => /godot[^/\\]*(\.exe)?$/i.test(basename(f)) && !/\.(zip|7z|tpz|txt)$/i.test(f));
}

export function findGodot(info, override) {
  if (override && override !== true) return override;
  const env = info?.isCs ? (process.env.GODOT_MONO_BIN ?? process.env.GODOT_BIN) : process.env.GODOT_BIN;
  if (env && existsSync(env)) return env;
  const wantVer = info?.version ?? '4';
  const isCs = !!info?.isCs;
  const score = (f) => {
    const n = basename(f).toLowerCase();
    let s = 0;
    if (n.includes(`v${wantVer}`)) s += 10;
    if (n.includes('console')) s += 5;
    const v = n.match(/v(\d+)\.(\d+)(?:\.(\d+))?/);
    if (v) s += Number(v[1]) * 0.1 + Number(v[2]) * 0.01 + Number(v[3] ?? 0) * 0.001;
    return s;
  };
  const all = candidates().sort((a, b) => score(b) - score(a));
  const best = all.find((f) => isCs === basename(f).toLowerCase().includes('mono')) ?? all[0];
  if (best) return best;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['godot'], { encoding: 'utf8' });
  return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : null;
}

export function requireGodot(info, override) {
  const g = findGodot(info, override);
  if (!g || !existsSync(g)) throw new AudioError(EXIT.SETUP, `Godot executable not found. Pass --godot <path> or set GODOT_BIN${info?.isCs ? ' / GODOT_MONO_BIN' : ''}`);
  return g;
}

export function godotVersion(godot) {
  const r = spawnSync(godot, ['--version'], { encoding: 'utf8', timeout: 20000 });
  return (r.stdout || '').trim().split(/\r?\n/).pop() || null;
}
export function versionAtLeast(v, major, minor) {
  const m = String(v ?? '').match(/(\d+)\.(\d+)/);
  return !!m && (Number(m[1]) > major || (Number(m[1]) === major && Number(m[2]) >= minor));
}

const ERR_RE = /^(SCRIPT ERROR|ERROR:|USER ERROR|Parse Error)/;

// `--headless --import` exits 0 even on failures: callers check the .import files and artifacts.
export function importProject(godot, root, { timeoutMs = 300000 } = {}) {
  const t0 = Date.now();
  const r = spawnSync(godot, ['--headless', '--path', root, '--import'], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 << 20 });
  const log = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const errors = log.split(/\r?\n/).filter((l) => ERR_RE.test(l.trim()));
  return { ok: !r.error && r.status === 0, timedOut: r.error?.code === 'ETIMEDOUT', log, errors, seconds: (Date.now() - t0) / 1000 };
}

// Runs a SceneTree script. Lines starting with "AUDIO " are echoed; engine errors collected; a missing
// "AUDIO RESULT" line means the script crashed. A SCRIPT ERROR leaves Godot running: stop it soon after.
export function runScript(godot, root, script, args, { windowed = false, resolution = '64x64', timeoutMs = 120000, logFile, verbose = false, echo = true, echoResult = false, killOnScriptError = true, extra = [] } = {}) {
  // windowed runs stay silent (--audio-driver Dummy): the bus still mixes, captures and meters work
  const gargs = [...(windowed ? ['--audio-driver', 'Dummy', '--resolution', resolution, '--position', '0,0'] : ['--headless']), '--path', root, ...extra, ...(script ? ['--script', posix(script)] : []), '--', ...args];
  return new Promise((resolvePromise) => {
    const t0 = Date.now();
    const child = spawn(godot, gargs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const engineErrors = [];
    const lines = [];
    let pending = '';
    let errKill = null;
    const handle = (raw) => {
      const line = raw.replace(/\r$/, '');
      if (!line.trim()) return;
      if (line.startsWith('AUDIO ')) { lines.push(line); if (echo && (echoResult || !line.startsWith('AUDIO RESULT'))) say(line); }
      else if (ERR_RE.test(line.trim())) {
        engineErrors.push(line.trim());
        if (echo) say(`GODOT ${line.trim()}`);
        if (killOnScriptError && /SCRIPT ERROR|Parse Error/.test(line) && !errKill) errKill = setTimeout(() => { say('AUDIO ERROR script error - stopping Godot'); child.kill('SIGKILL'); }, 4000);
      } else if (/^\s+at: /.test(line) && engineErrors.length) { if (echo) say(`GODOT ${line.trim()}`); }
      else if (verbose) say(`  ${line}`);
    };
    const onData = (buf) => {
      const s = pending + buf.toString();
      const parts = s.split(/\n/);
      pending = parts.pop();
      log += buf.toString();
      for (const l of parts) handle(l);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    let killed = false;
    const timer = setTimeout(() => { killed = true; say(`AUDIO ERROR timeout after ${Math.round(timeoutMs / 1000)}s`); child.kill('SIGKILL'); }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (errKill) clearTimeout(errKill);
      if (pending) handle(pending);
      if (logFile) { mkdirSync(dirname(logFile), { recursive: true }); writeFileSync(logFile, log, 'utf8'); }
      let exit = killed ? EXIT.TIMEOUT : (code ?? EXIT.ENGINE);
      const hasResult = lines.some((l) => l.startsWith('AUDIO RESULT'));
      if (!killed && !hasResult && exit === 0 && script) exit = EXIT.ENGINE;
      if (errKill && exit === 0) exit = EXIT.ENGINE;
      resolvePromise({ code: exit, log, lines, engineErrors, killed, seconds: (Date.now() - t0) / 1000 });
    });
  });
}

// ------------------------------------------------------------------ the audio_kit addon in a project
export const ADDON_SRC = join(SKILL_DIR, 'godot-addon', 'audio_kit');
const MARKER = '.installed-by-godot-game-audio';

function fingerprint(dir) {
  const h = createHash('sha1');
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (!e.name.endsWith('.uid') && !e.name.startsWith('.installed')) h.update(`${posix(relative(dir, p))}|`).update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex').slice(0, 16);
}

// Copies addons/audio_kit into the project when missing or different (content fingerprint). The addon
// is plain scripts + class_names: no editor plugin to enable, project.godot is not touched.
// Returns 'ok' (unchanged) or a status string; callers re-import when it changed so the global class
// cache knows AudioKit / SoundBank / SoundEvent.
export function ensureAddon(root, { force = false } = {}) {
  const dst = join(root, 'addons', 'audio_kit');
  const fp = fingerprint(ADDON_SRC);
  let have = null;
  try { have = (readFileSync(join(dst, MARKER), 'utf8').match(/fingerprint=(\w+)/) ?? [])[1] ?? null; } catch { /* none */ }
  if (existsSync(dst) && have === fp && !force) return 'ok';
  if (existsSync(dst) && !existsSync(join(dst, MARKER)) && !force) {
    throw new AudioError(EXIT.SETUP, `${dst} exists but was not installed by this skill; pass --force-addon to replace it`);
  }
  // keep Godot's .uid files of scripts that still exist (stable uids), replace everything else
  if (existsSync(dst)) {
    for (const f of walkFiles(dst)) if (!f.endsWith('.uid')) rmSync(f, { force: true });
  }
  mkdirSync(dst, { recursive: true });
  cpSync(ADDON_SRC, dst, { recursive: true });
  writeFileSync(join(dst, MARKER), `version=${VERSION}\nfingerprint=${fp}\nsource=${posix(ADDON_SRC)}\n`);
  return have ? `updated (${have} -> ${fp})` : `installed res://addons/audio_kit (${VERSION} ${fp})`;
}
function walkFiles(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walkFiles(p, out); else out.push(p); }
  return out;
}

// Install/refresh the addon and make sure the class cache knows it; returns { godot, addon }.
export function prepareProject(info, opt = {}) {
  const godot = requireGodot(info, opt.godot);
  const addon = ensureAddon(info.root, { force: !!opt['force-addon'] });
  const cache = join(info.root, '.godot', 'global_script_class_cache.cfg');
  const known = existsSync(cache) && readFileSync(cache, 'utf8').includes('res://addons/audio_kit/runtime/audio_kit.gd');
  if (addon !== 'ok' || !known) {
    const r = importProject(godot, info.root);
    if (!r.ok) throw new AudioError(EXIT.ENGINE, `godot --import failed after installing the addon (${r.errors.slice(0, 3).join(' | ')})`);
  }
  if (addon !== 'ok') say(`AUDIO addon ${addon}`);
  return { godot, addon };
}

export const runTool = (godot, root, name, args, opts = {}) =>
  runScript(godot, root, `res://addons/audio_kit/tools/${name}.gd`, args, { logFile: join(root, '.godot', 'audio_kit', 'logs', `${name}.log`), ...opts });

// ------------------------------------------------------------------ private worker project
const WORKER_FILES = ['decode.gd', 'encode_player.gd'];
export function workerProject() {
  const dir = cacheDir('worker');
  const pg = join(dir, 'project.godot');
  const want = [
    '; godot-game-audio worker project: decodes/encodes audio for the CLI. Safe to delete (recreated).',
    'config_version=5', '', '[application]', '', 'config/name="godot-game-audio worker"', 'config/features=PackedStringArray("4.4")',
    'run/main_scene="res://encode.tscn"', '', '[audio]', '', 'driver/mix_rate=48000', '',
    '[editor]', '', 'movie_writer/mix_rate=48000', 'movie_writer/ogv/audio_quality=0.6', 'movie_writer/disable_vsync=true', '',
  ].join('\n');
  if (!existsSync(pg) || readFileSync(pg, 'utf8') !== want) writeFileSync(pg, want);
  for (const f of WORKER_FILES) {
    const src = join(SCRIPTS_DIR, 'godot', f);
    const dst = join(dir, f);
    if (!existsSync(dst) || readFileSync(dst, 'utf8') !== readFileSync(src, 'utf8')) copyFileSync(src, dst);
  }
  const scn = join(dir, 'encode.tscn');
  const scnText = '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://encode_player.gd" id="1"]\n\n[node name="Encode" type="Node"]\nscript = ExtResource("1")\n';
  if (!existsSync(scn) || readFileSync(scn, 'utf8') !== scnText) writeFileSync(scn, scnText);
  return dir;
}

// Movie Maker quality for the OGV writer is a project setting: rewrite it per encode.
export function setWorkerQuality(q) {
  const dir = workerProject();
  const pg = join(dir, 'project.godot');
  writeFileSync(pg, readFileSync(pg, 'utf8').replace(/movie_writer\/ogv\/audio_quality=[\d.]+/, `movie_writer/ogv/audio_quality=${q}`));
}
