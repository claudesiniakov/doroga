// Find the Godot executable, install/refresh the juice_kit addon (marker + fingerprint), import the
// project, and run addon tool scripts with a watchdog and honest exit codes.
// Discovery is the same as the sibling skills: --godot, GODOT_BIN / GODOT_MONO_BIN, a scan of the usual
// folders, then `where godot`. Console builds are preferred on Windows: only they have capturable stdout.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, cpSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, dirname, basename, relative } from 'node:path';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { EXIT, FxError, say, posix, SKILL_DIR } from './util.mjs';

export const ADDON = 'juice_kit';
export const ADDON_SRC = join(SKILL_DIR, 'godot-addon', ADDON);
export const MARKER = '.installed-by-godot-vfx-juice';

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
  // The tools are GDScript: both builds run them; prefer the build that matches the project.
  const all = candidates().sort((a, b) => score(b) - score(a));
  const best = all.find((f) => isCs === basename(f).toLowerCase().includes('mono')) ?? all[0];
  if (best) return best;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['godot'], { encoding: 'utf8' });
  return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : null;
}

export function requireGodot(info, override) {
  const g = findGodot(info, override);
  if (!g || !existsSync(g)) throw new FxError(EXIT.SETUP, `Godot executable not found. Pass --godot <path> or set GODOT_BIN${info?.isCs ? ' / GODOT_MONO_BIN' : ''}`);
  return g;
}

export function godotVersion(godot) {
  const r = spawnSync(godot, ['--version'], { encoding: 'utf8', timeout: 30000 });
  return (r.stdout || '').trim().split(/\r?\n/).pop() || null;
}

export const addonVersion = (dir) => { try { return readFileSync(join(dir, 'VERSION'), 'utf8').trim(); } catch { return null; } };

/** Content fingerprint of the addon source (paths + sizes + mtimes): any edit triggers a refresh. */
function fingerprint(dir) {
  const h = createHash('sha1');
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (!e.name.endsWith('.uid') && !e.name.startsWith('.installed')) {
        const st = statSync(p);
        h.update(`${posix(relative(dir, p))}|${st.size}|${Math.floor(st.mtimeMs)}\n`);
      }
    }
  };
  walk(dir);
  return h.digest('hex').slice(0, 16);
}
const installedFingerprint = (dst) => { try { return (readFileSync(join(dst, MARKER), 'utf8').match(/fingerprint=(\w+)/) ?? [])[1] ?? null; } catch { return null; } };

/**
 * Copy addons/juice_kit into the project if missing or changed. The addon is plain scripts with global
 * class_names (no editor plugin to enable). Godot's .uid files written next to the installed copy are
 * kept across refreshes so scenes that reference the scripts by uid stay valid.
 */
export function ensureAddon(root, { force = false } = {}) {
  const dst = join(root, 'addons', ADDON);
  const want = addonVersion(ADDON_SRC);
  const have = addonVersion(dst);
  const fp = fingerprint(ADDON_SRC);
  if (existsSync(dst) && !force && have === want && installedFingerprint(dst) === fp) return { status: 'ok', changed: false };
  if (existsSync(dst) && !existsSync(join(dst, MARKER)) && !force) {
    throw new FxError(EXIT.SETUP, `${posix(dst)} exists but was not installed by this skill; pass --force-addon to replace it`);
  }
  // keep .uid files (Godot assigns them on first scan; scenes saved since then may reference them)
  const uids = new Map();
  if (existsSync(dst)) {
    const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.uid')) uids.set(relative(dst, p), readFileSync(p)); } };
    walk(dst);
    rmSync(dst, { recursive: true, force: true });
  }
  mkdirSync(dirname(dst), { recursive: true });
  cpSync(ADDON_SRC, dst, { recursive: true });
  for (const [rel, buf] of uids) { const p = join(dst, rel); if (existsSync(p.replace(/\.uid$/, ''))) writeFileSync(p, buf); }
  writeFileSync(join(dst, MARKER), `version=${want}\nfingerprint=${fp}\nsource=${posix(ADDON_SRC)}\n`);
  return { status: have ? (have === want ? `refreshed ${want}` : `updated ${have} -> ${want}`) : `installed ${want}`, changed: true };
}

const ERR_RE = /^(SCRIPT ERROR|ERROR:|USER ERROR|Parse Error)/;

/** Delete .godot/editor/filesystem_cache*: forces a full rescan so new/changed files are seen. */
export function dropFsCache(root) {
  const dir = join(root, '.godot', 'editor');
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (/^filesystem_cache[0-9]*$/.test(f)) { try { unlinkSync(join(dir, f)); } catch { /* in use */ } }
}

// `--headless --import` exits 0 even on failures: callers check the produced files themselves.
export function importProject(godot, root, { timeoutMs = 300000 } = {}) {
  const t0 = Date.now();
  const r = spawnSync(godot, ['--headless', '--path', root, '--import'], { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 << 20 });
  const log = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const errors = log.split(/\r?\n/).filter((l) => ERR_RE.test(l.trim()));
  return { ok: !r.error && r.status === 0, timedOut: r.error?.code === 'ETIMEDOUT', log, errors, seconds: (Date.now() - t0) / 1000 };
}

/** True when the global class cache knows the addon's classes (needed before tools can use them). */
export function classesKnown(root) {
  const f = join(root, '.godot', 'global_script_class_cache.cfg');
  if (!existsSync(f)) return false;
  const t = readFileSync(f, 'utf8');
  return t.includes('&"Juice"') && t.includes('&"JuiceKitTool"');
}

/**
 * Run res://addons/juice_kit/tools/<tool>.gd. Lines starting with "FX " are echoed; engine errors are
 * collected and echoed as "GODOT ..."; a missing "FX RESULT" line means the script crashed.
 * windowed: a small real window (renders go to SubViewports); headless otherwise.
 * godotArgs: extra engine args, e.g. ['--fixed-fps', '60', '--rendering-method', 'gl_compatibility'].
 */
export function runTool(godot, root, tool, args, { windowed = false, godotArgs = [], timeoutMs = 180000, logFile, verbose = false, echo = true, hideResult = false, escalateErrors = true } = {}) {
  const script = `res://addons/${ADDON}/tools/${tool}.gd`;
  // windowed runs stay silent (--audio-driver Dummy): no game sound on the developer's machine
  const gargs = [...(windowed ? ['--audio-driver', 'Dummy', '--resolution', '96x96', '--position', '0,0'] : ['--headless']), ...godotArgs, '--path', root, '--script', script, '--', ...args];
  return new Promise((resolveP) => {
    const t0 = Date.now();
    const child = spawn(godot, gargs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const engineErrors = [];
    const lines = [];
    let pending = '';
    let errKill = null; // a GDScript runtime error can leave Godot running: stop it soon after
    const handle = (raw) => {
      const l = raw.replace(/\r$/, '');
      if (!l.trim()) return;
      if (l.startsWith('FX ')) { lines.push(l); if (echo && !(hideResult && l.startsWith('FX RESULT'))) say(l); }
      else if (ERR_RE.test(l.trim())) {
        // known harmless shutdown noise from SceneTree scripts
        if (/were leaked at exit|ObjectDB instance|resources still in use at exit/.test(l)) { if (verbose) say(`  ${l}`); return; }
        engineErrors.push(l.trim()); if (echo) say(`GODOT ${l.trim()}`);
        if (/SCRIPT ERROR|Parse Error/.test(l) && !errKill) errKill = setTimeout(() => { if (echo) say('FX ERROR script error - stopping Godot'); child.kill('SIGKILL'); }, 5000);
      } else if (/^\s+at: /.test(l) && engineErrors.length && echo) say(`GODOT ${l.trim()}`);
      else if (verbose) say(`  ${l}`);
    };
    const onData = (buf) => {
      const s = pending + buf.toString();
      log += buf.toString();
      const parts = s.split(/\n/);
      pending = parts.pop();
      for (const p of parts) handle(p);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    let killed = false;
    const timer = setTimeout(() => { killed = true; if (echo) say(`FX ERROR timeout after ${timeoutMs / 1000}s`); child.kill('SIGKILL'); }, timeoutMs);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (errKill) clearTimeout(errKill);
      if (pending) handle(pending);
      if (logFile) { mkdirSync(dirname(logFile), { recursive: true }); writeFileSync(logFile, log, 'utf8'); }
      let exit = killed ? EXIT.TIMEOUT : signal ? EXIT.ENGINE : (code ?? EXIT.ENGINE);
      const hasResult = lines.some((l) => l.startsWith('FX RESULT'));
      if (!killed && !hasResult && exit === 0) { if (echo) say('FX ERROR tool ended without a RESULT line (crashed?)'); exit = EXIT.ENGINE; }
      if (escalateErrors && exit === 0 && engineErrors.some((e) => /SCRIPT ERROR|Parse Error/.test(e))) exit = EXIT.ENGINE;
      resolveP({ code: exit, log, lines, engineErrors, killed, seconds: (Date.now() - t0) / 1000 });
    });
  });
}

/** Parse "FX JSON <path>" / "FX DATA k=v" style lines a tool printed. */
export function toolOutput(lines, kind) {
  return lines.filter((l) => l.startsWith(`FX ${kind} `)).map((l) => l.slice(`FX ${kind} `.length));
}
