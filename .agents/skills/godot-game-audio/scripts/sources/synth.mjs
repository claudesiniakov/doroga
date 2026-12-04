// Synth source: procedural retro SFX (sfxr port) from presets/synth/*.json, and placeholder music loops
// (lib/loopgen.mjs). Works offline; output is ours (license "own", CC0-equivalent). "Searching" the
// synth source maps the query to presets ("coin" -> coin, "punch" -> hit) and offers generated
// candidates; resolve() renders the WAV.
import { readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { SKILL_DIR, readJson, stripMeta } from '../lib/util.mjs';
import { GENERATORS, rng, mutate, synthesize, clampParams, SAFE_MUTATE, SAMPLE_RATE } from '../lib/sfxr.mjs';
import { MODERN_PRESETS, isModernPreset, synthesizeModern } from '../lib/synth_modern.mjs';
import { tokens, scoreText } from './common.mjs';

export const meta = {
  id: 'synth', name: 'Synth (modern stylized + retro sfxr)', key: null, offline: true,
  note: 'Offline procedural SFX: modern stylized (wood_tap, soft_pop, ui_confirm, ui_cancel, ui_error, ui_tick, chime_reward, whoosh, impact_thump, coin_sparkle) + retro sfxr + music loop sketches. Ours, no attribution.',
};
export const available = () => ({ ok: true });
export async function check() { return { search: true, presets: presets().length }; }

const PRESET_DIR = join(SKILL_DIR, 'presets', 'synth');
export function presets() {
  const retro = existsSync(PRESET_DIR)
    ? readdirSync(PRESET_DIR).filter((f) => f.endsWith('.json')).map((f) => ({ id: basename(f, '.json'), style: 'retro', ...stripMeta(readJson(join(PRESET_DIR, f))) }))
    : [];
  const modern = MODERN_PRESETS.map((p) => ({ ...p, generator: 'modern' }));
  return [...modern, ...retro];
}
export const preset = (id) => presets().find((p) => p.id === id || (p.aliases ?? []).includes(id)) ?? null;

// Variants of a preset: k = 0 is the base (generator + overrides), k >= 1 are mutations of the base.
export function variantParams(p, { seed = p.seed ?? 1, k = 0 } = {}) {
  if (p.style === 'modern' || isModernPreset(p.id)) return { id: p.id, seed, k };
  if (p.params) return k ? mutate(clampParams(p.params), rng(seed * 1000 + k), { ...(p.mutate ?? {}), k }) : clampParams(p.params);
  const gen = GENERATORS[p.generator];
  if (!gen) throw new Error(`preset ${p.id}: unknown generator ${p.generator} (${Object.keys(GENERATORS).join(', ')})`);
  const base = clampParams({ ...gen(rng(seed)), ...(p.overrides ?? {}) });
  if (!k) return base;
  return mutate(base, rng(seed * 1000 + k), { amount: p.mutate?.amount ?? 0.08, keys: p.mutate?.keys ?? SAFE_MUTATE, k });
}

export function renderVariant(p, opts = {}) {
  if (p.style === 'modern' || isModernPreset(p.id)) {
    return synthesizeModern(p.id, {
      seed: opts.seed ?? p.seed ?? 1,
      k: opts.k ?? 0,
      key: opts.key ?? 'C',
      brightness: opts.brightness ?? 0.55,
      decay: opts.decay ?? null,
      climb: opts.climb ?? 0,
      mood: opts.mood ?? 'major',
    });
  }
  const params = variantParams(p, opts);
  return { params, samples: synthesize(params, { seed: (opts.seed ?? p.seed ?? 1) * 31 + (opts.k ?? 0) }), sampleRate: SAMPLE_RATE };
}

export async function search(q, o = {}) {
  const qt = tokens(q);
  const out = [];
  for (const p of presets()) {
    const sc = scoreText(qt, { name: p.id, slug: p.id, tags: [...(p.keywords ?? []), ...(p.aliases ?? []), p.style ?? ''], notes: p.description ?? '' });
    if (sc <= 0) continue;
    const count = o.variants ?? 2;
    for (let k = 0; k < count; k++) {
      const seed = p.seed ?? 1;
      const isMod = p.style === 'modern';
      out.push({
        id: `synth:${p.id}/s${seed}-${k}`, source: 'synth', sourceId: `${p.id}/s${seed}-${k}`,
        name: `${p.id} ${k ? `v${k}` : 'base'} (${isMod ? 'modern' : 'retro'})`,
        author: isMod ? 'godot-game-audio synth (modern procedural)' : 'godot-game-audio synth (sfxr algorithm)',
        url: null,
        license: 'own', licenseLabel: 'Generated in-house (procedural synth); no attribution needed',
        preset: p.id, seed, k, category: p.category ?? 'sfx', relevance: Math.min(1, sc + (isMod ? 0.05 : 0)) - k * 0.01,
      });
    }
  }
  return out;
}
