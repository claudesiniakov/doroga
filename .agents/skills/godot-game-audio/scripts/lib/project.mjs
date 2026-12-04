// Godot project discovery, res:// <-> absolute paths, the audio profile, loudness targets per
// category and the skill's scratch dir (<project>/.godot/audio_kit/, never imported by Godot).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, relative, isAbsolute } from 'node:path';
import { EXIT, AudioError, readJson, deepMerge, stripMeta, posix, SKILL_DIR } from './util.mjs';

export function findProject(start) {
  const s = resolve(start);
  if (existsSync(join(s, 'project.godot'))) return s;
  let hits = [];
  try {
    hits = readdirSync(s, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && existsSync(join(s, d.name, 'project.godot')))
      .map((d) => join(s, d.name));
  } catch { /* not a dir */ }
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new AudioError(EXIT.ARGS, `several Godot projects under ${s}: ${hits.join(', ')} (pass --project)`);
  let p = s;
  while (dirname(p) !== p) { p = dirname(p); if (existsSync(join(p, 'project.godot'))) return p; }
  return null;
}

export function projectInfo(root) {
  const pg = readFileSync(join(root, 'project.godot'), 'utf8');
  const csprojs = readdirSync(root).filter((f) => f.endsWith('.csproj'));
  const get = (re) => (pg.match(re) || [])[1];
  return {
    root,
    name: get(/config\/name="([^"]*)"/) ?? 'project',
    version: get(/config\/features=PackedStringArray\("(\d+\.\d+)"/) ?? '4',
    isCs: /\[dotnet\]/.test(pg) || csprojs.length > 0,
    mainScene: get(/run\/main_scene="([^"]+)"/) ?? null,
    busLayout: get(/buses\/default_bus_layout="([^"]+)"/) ?? 'res://default_bus_layout.tres',
    text: pg,
  };
}

export function requireProject(opt) {
  const root = findProject(opt.project ?? process.cwd());
  if (!root) throw new AudioError(EXIT.ARGS, `no project.godot in ${opt.project ?? process.cwd()} (or one level below / above); pass --project <dir>`);
  return projectInfo(root);
}

export const resToAbs = (root, res) => (String(res).startsWith('res://') ? join(root, String(res).slice(6)) : resolve(root, res));
export function absToRes(root, abs) {
  const rel = relative(root, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return 'res://' + posix(rel);
}

export const workDir = (root, ...parts) => join(root, '.godot', 'audio_kit', ...parts);

// ------------------------------------------------------------------ profile
export const DEFAULT_PROFILE = stripMeta(readJson(join(SKILL_DIR, 'templates', 'audio-profile.example.json'), {}));
export const PROFILE_CANDIDATES = ['docs/audio/audio-profile.json', 'audio-profile.json'];
export const PLATFORM_LUFS = { mobile: -16, web: -16, handheld: -18, pc: -24, console: -24 };

export function loadProfile(root, explicit) {
  const paths = explicit ? [explicit] : PROFILE_CANDIDATES;
  if (root) {
    for (const p of paths) {
      const abs = isAbsolute(p) ? p : join(root, p);
      if (existsSync(abs)) return { profile: deepMerge(DEFAULT_PROFILE, stripMeta(readJson(abs))), path: abs, exists: true };
    }
  }
  return { profile: DEFAULT_PROFILE, path: root ? join(root, PROFILE_CANDIDATES[0]) : null, exists: false };
}

export const anchorLufs = (profile) => profile.loudness?.integrated_lufs ?? PLATFORM_LUFS[profile.platform] ?? -16;

// { lufs, measure, tol, bus, ceiling } for a category (unknown categories behave like sfx).
export function targetFor(profile, category = 'sfx') {
  const L = profile.loudness ?? {};
  const cats = L.categories ?? {};
  const c = cats[category] ?? cats.sfx ?? { offset_lu: 0, measure: 'momentary_max', bus: 'SFX' };
  return {
    category,
    lufs: anchorLufs(profile) + (c.offset_lu ?? 0),
    measure: c.measure ?? 'momentary_max',
    tol: L.tolerance_lu ?? 2,
    bus: c.bus ?? 'SFX',
    ceiling: L.true_peak_dbtp ?? -1,
  };
}

export const CATEGORIES = () => Object.keys(DEFAULT_PROFILE.loudness?.categories ?? { sfx: 1 });
export const isLoopCategory = (c) => ['music', 'ambience'].includes(c);
// one-shot feedback sounds (short, measured by momentary max): gameplay, UI taps, dialogue/typing ticks
export const isOneShotCategory = (c) => ['sfx', 'ui', 'tick'].includes(c);
