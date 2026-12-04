// recipes.mjs - effect recipes: list, load (by name, file or the project's own copy), validate, resolve
// palette references ("$accent" / "$accent:#ffd36b") against the VFX profile.
import { existsSync, readdirSync } from 'node:fs';
import { join, basename, isAbsolute } from 'node:path';
import { EXIT, FxError, readJson, stripDocKeys, SKILL_DIR } from './util.mjs';
import { resToAbs } from './project.mjs';
import { TEXTURE_NAMES } from './textures.mjs';

export const RECIPE_DIR = join(SKILL_DIR, 'templates', 'recipes');

export function listRecipes() {
  if (!existsSync(RECIPE_DIR)) return [];
  return readdirSync(RECIPE_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const r = readJson(join(RECIPE_DIR, f));
    return { name: basename(f, '.json'), title: r.title ?? '', kind: r.kind ?? 'one_shot', dims: r.dims ?? ['3d', '2d'], category: r.category ?? '', status: r.status ?? 'verified', notes: r.notes ?? '' };
  });
}

/**
 * Find a recipe: a path to a .json, a project spec res://vfx/<name>.vfx.json, or a skill template name.
 * Returns {recipe (raw, with $doc keys), source}.
 */
export function findRecipe(root, ref, outDirRes = 'res://vfx', { fromTemplate = false } = {}) {
  const s = String(ref);
  if (s.endsWith('.json')) {
    const abs = s.startsWith('res://') ? resToAbs(root, s) : isAbsolute(s) ? s : join(process.cwd(), s);
    if (!existsSync(abs)) throw new FxError(EXIT.ARGS, `recipe file not found: ${s}`);
    return { recipe: readJson(abs), source: abs, own: abs.startsWith(root) };
  }
  // the project's own spec wins (edit the spec, rebuild), unless --from-template
  const own = resToAbs(root, `${outDirRes.replace(/\/$/, '')}/${s}.vfx.json`);
  if (existsSync(own) && !fromTemplate) return { recipe: readJson(own), source: own, own: true };
  const tpl = join(RECIPE_DIR, `${s}.json`);
  if (existsSync(tpl)) return { recipe: readJson(tpl), source: tpl, own: false };
  if (existsSync(own)) return { recipe: readJson(own), source: own, own: true };
  throw new FxError(EXIT.ARGS, `unknown recipe "${s}". Known: ${listRecipes().map((r) => r.name).join(', ')}`);
}

/** Replace "$key" / "$key:#hex" colours with profile.palette values (fallback: the hex after ':'). */
export function resolvePalette(recipe, palette = {}) {
  const missing = new Set();
  const res = (v) => {
    if (typeof v !== 'string' || !v.startsWith('$')) return v;
    const [key, fb] = v.slice(1).split(':');
    if (palette[key]) return palette[key];
    if (fb) return fb;
    missing.add(key);
    return '#ffffff';
  };
  const walk = (o) => {
    if (Array.isArray(o)) return o.map(walk);
    if (!o || typeof o !== 'object') return res(o);
    const out = {};
    for (const [k, v] of Object.entries(o)) out[k] = walk(v);
    return out;
  };
  return { recipe: walk(recipe), missing: [...missing] };
}

/** Structural checks; returns a list of problems (strings). */
export function validateRecipe(r) {
  const p = [];
  if (!r.name) p.push('missing "name"');
  const kind = r.kind ?? 'one_shot';
  if (!['one_shot', 'loop', 'number', 'demo'].includes(kind)) p.push(`kind "${kind}" not in one_shot|loop|number|demo`);
  const layers = r.layers ?? [];
  if (kind !== 'number' && kind !== 'demo' && !layers.length) p.push('no layers');
  const names = new Set();
  for (const l of layers) {
    const n = l.name ?? '?';
    if (names.has(n)) p.push(`duplicate layer name ${n}`);
    names.add(n);
    if (!(Number(l.amount) >= 1)) p.push(`${n}: amount must be >= 1`);
    const life = [].concat(l.lifetime ?? 1);
    if (!(Number(life[life.length - 1]) > 0)) p.push(`${n}: lifetime must be > 0`);
    if (l.texture && !l.texture.startsWith('res://') && !TEXTURE_NAMES.includes(l.texture)) p.push(`${n}: unknown texture "${l.texture}" (generated: ${TEXTURE_NAMES.join(', ')}; or a res:// path)`);
    if (l.blend && !['add', 'mix', 'premul', 'opaque'].includes(l.blend)) p.push(`${n}: blend "${l.blend}" not in add|mix|premul|opaque`);
    if (l.align && !['billboard', 'velocity', 'fixed', 'ground'].includes(l.align)) p.push(`${n}: align "${l.align}" not in billboard|velocity|fixed|ground`);
    if (l.sub_emitter && !layers.some((x) => x.name === l.sub_emitter.layer)) p.push(`${n}: sub_emitter layer "${l.sub_emitter?.layer}" not found`);
  }
  return p;
}

export const cleanRecipe = (r) => stripDocKeys(r);
