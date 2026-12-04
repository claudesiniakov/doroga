// Godot project discovery, res:// <-> absolute paths, the VFX profile, palette discovery, scratch dir.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname, relative, isAbsolute, extname } from 'node:path';
import { EXIT, FxError, readJson, deepMerge, stripDocKeys, posix, SKILL_DIR } from './util.mjs';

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
  if (hits.length > 1) throw new FxError(EXIT.ARGS, `several Godot projects under ${s}: ${hits.map(posix).join(', ')} (pass --project)`);
  let p = s;
  while (dirname(p) !== p) { p = dirname(p); if (existsSync(join(p, 'project.godot'))) return p; }
  return null;
}

// Renderer ids as project.godot spells them: forward_plus | mobile | gl_compatibility.
export function projectInfo(root) {
  const pg = readFileSync(join(root, 'project.godot'), 'utf8');
  const csprojs = readdirSync(root).filter((f) => f.endsWith('.csproj'));
  const get = (re) => (pg.match(re) || [])[1];
  const features = get(/config\/features=PackedStringArray\(([^)]*)\)/) ?? '';
  let renderer = get(/renderer\/rendering_method="([^"]+)"/);
  if (!renderer) renderer = /GL Compatibility/.test(features) ? 'gl_compatibility' : /"Mobile"/.test(features) ? 'mobile' : 'forward_plus';
  return {
    root,
    name: get(/config\/name="([^"]*)"/) ?? 'project',
    version: get(/config\/features=PackedStringArray\("(\d+\.\d+)"/) ?? '4',
    isCs: /\[dotnet\]/.test(pg) || csprojs.length > 0,
    renderer,
    rendererMobile: get(/renderer\/rendering_method\.mobile="([^"]+)"/) ?? null,
    hdr2d: /viewport\/hdr_2d=true/.test(pg),
    mainScene: get(/run\/main_scene="([^"]+)"/) ?? null,
    stretchMode: get(/window\/stretch\/mode="([^"]+)"/) ?? null,
    physicsTicks: Number(get(/physics_ticks_per_second=(\d+)/) ?? 60),
    text: pg,
  };
}

export function requireProject(opt) {
  const root = findProject(opt.project && opt.project !== true ? opt.project : process.cwd());
  if (!root) throw new FxError(EXIT.ARGS, `no project.godot in ${opt.project ?? process.cwd()} (or one level below / above); pass --project <dir>`);
  return projectInfo(root);
}

export const resToAbs = (root, res) => (String(res).startsWith('res://') ? join(root, String(res).slice(6)) : resolve(root, String(res)));
export function absToRes(root, abs) {
  const rel = relative(root, resolve(abs));
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return 'res://' + posix(rel);
}

// Scratch space inside the project: .godot/ is never imported and is gitignored by convention.
export const workDir = (root, ...parts) => join(root, '.godot', 'juice_kit', ...parts);

/** Walk project files (skips .godot, .git, addons unless asked, folders with .gdignore). */
export function* walkProject(root, { exts = null, addons = false } = {}) {
  const stack = [root];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { continue; }
    if (d !== root && entries.some((e) => e.name === '.gdignore')) continue;
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || (!addons && d === root && e.name === 'addons')) continue;
        stack.push(p);
      } else if (!exts || exts.includes(extname(e.name).toLowerCase())) yield p;
    }
  }
}

/** 2D, 3D or both, from what the scenes contain. */
export function guessDimension(root) {
  let d2 = 0, d3 = 0;
  for (const f of walkProject(root, { exts: ['.tscn'] })) {
    let t = '';
    try { if (statSync(f).size > 4 << 20) continue; t = readFileSync(f, 'utf8'); } catch { continue; }
    d3 += (t.match(/type="(Camera3D|MeshInstance3D|Node3D|CharacterBody3D|DirectionalLight3D|GPUParticles3D)"/g) || []).length;
    d2 += (t.match(/type="(Camera2D|Sprite2D|AnimatedSprite2D|Node2D|CharacterBody2D|TileMapLayer|TileMap|GPUParticles2D)"/g) || []).length;
  }
  if (!d2 && !d3) return 'unknown';
  if (d3 > d2 * 3) return '3d';
  if (d2 > d3 * 3) return '2d';
  return 'both';
}

// ------------------------------------------------------------------ profile
export const PROFILE_TEMPLATE = join(SKILL_DIR, 'templates', 'vfx-profile.example.json');
export const DEFAULT_PROFILE = stripDocKeys(readJson(PROFILE_TEMPLATE, {}));
export const PROFILE_CANDIDATES = ['docs/art/vfx-profile.json', 'vfx-profile.json'];

export function loadProfile(root, explicit) {
  const paths = explicit && explicit !== true ? [explicit] : PROFILE_CANDIDATES;
  for (const p of paths) {
    const abs = isAbsolute(p) ? p : join(root, p);
    if (existsSync(abs)) {
      const own = stripDocKeys(readJson(abs));
      return { profile: deepMerge(DEFAULT_PROFILE, own), path: abs, exists: true };
    }
  }
  return { profile: DEFAULT_PROFILE, path: join(root, PROFILE_CANDIDATES[0]), exists: false };
}

/** Budget tier for the project: profile.budgets.tier, else by renderer (compatibility -> mobile). */
export function budgetFor(profile, info) {
  const b = profile.budgets ?? {};
  let tier = b.tier;
  if (!tier || tier === 'auto') tier = info?.renderer === 'gl_compatibility' || info?.renderer === 'mobile' ? 'mobile' : 'desktop';
  return { tier, ...(b[tier] ?? b.desktop ?? {}) };
}

// Colours other skills already decided: docs/art/asset-profile.json (godot-3d-assets) "palette",
// and tokens.json (godot-mobile-ui) color.* entries. Returns [{name, hex, from}].
export function discoverPalette(root) {
  const out = [];
  const ap = readJson(join(root, 'docs', 'art', 'asset-profile.json'), null);
  if (ap && Array.isArray(ap.palette)) {
    ap.palette.forEach((c, i) => {
      const hex = typeof c === 'string' ? c : c?.hex ?? c?.color;
      if (/^#?[0-9a-f]{6}/i.test(hex ?? '')) out.push({ name: c?.name ?? `asset_${i}`, hex: hex.startsWith('#') ? hex : '#' + hex, from: 'asset-profile.json' });
    });
  }
  for (const rel of ['tokens.json', 'ui/tokens.json', 'docs/ui/tokens.json', 'design/tokens.json']) {
    const t = readJson(join(root, rel), null);
    if (!t) continue;
    const walk = (o, path) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        const val = typeof v === 'object' && v && '$value' in v ? v.$value : typeof v === 'object' && v && 'value' in v ? v.value : v;
        if (typeof val === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(val) && /colou?r/i.test(path + k)) out.push({ name: `${path}${k}`, hex: val.slice(0, 7), from: rel });
        else if (typeof v === 'object') walk(v, `${path}${k}.`);
      }
    };
    walk(t, '');
    break;
  }
  return out;
}
