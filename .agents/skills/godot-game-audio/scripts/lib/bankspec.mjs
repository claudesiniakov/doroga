// docs/audio/sound-bank.json: the source of truth for the SoundBank (edit the spec, not the .tres).
//   { "version": 1, "out": "res://audio/sound_bank.tres",
//     "events": { "<id>": { category, bus, variations: [res://...], gain_db: "auto" | number,
//                 random_pitch_semitones, random_volume_db, max_polyphony, cooldown, spatial, frequent } },
//     "music": { "<state>": "res://audio/music/<name>.tres#<clip>" } }
import { join, isAbsolute } from 'node:path';
import { readJson, writeJson, stripMeta } from './util.mjs';
import { targetFor, isOneShotCategory } from './project.mjs';

export function specPath(root, profile, explicit) {
  const p = explicit ?? profile.import?.bank_spec ?? 'docs/audio/sound-bank.json';
  return isAbsolute(p) ? p : join(root, p);
}

export function loadSpec(root, profile, explicit) {
  const path = specPath(root, profile, explicit);
  const raw = readJson(path, null);
  const spec = raw ? stripMeta(raw) : { version: 1, events: {}, music: {} };
  spec.events ??= {};
  spec.music ??= {};
  return { spec, raw, path, exists: !!raw };
}

export function saveSpec(path, spec, raw) {
  const out = raw ? { ...raw, ...spec } : {
    $comment: 'Sound bank spec for the godot-game-audio skill. `audio bank` builds res://audio/sound_bank.tres from it (gain_db "auto" = category target - measured loudness). Edit this file, not the .tres.',
    ...spec,
  };
  writeJson(path, out);
}

// Defaults for a new event of a category, from the profile.
export function eventDefaults(profile, category, { frequent = false, spatial = 'auto' } = {}) {
  const t = targetFor(profile, category);
  const v = profile.variations ?? {};
  const oneShot = isOneShotCategory(category);
  return {
    category, bus: t.bus, variations: [], gain_db: 'auto',
    random_pitch_semitones: oneShot ? (category !== 'sfx' ? Math.min(0.5, v.random_pitch_semitones ?? 1) : v.random_pitch_semitones ?? 1) : 0,
    random_volume_db: oneShot ? v.random_volume_db ?? 1 : 0,
    max_polyphony: category === 'voice' ? 1 : category === 'ui' || category === 'tick' ? 2 : frequent ? 6 : 4,
    cooldown: frequent ? 0.03 : 0,
    spatial: oneShot ? spatial : 'none',
    frequent,
  };
}

export function upsertEvent(spec, id, profile, { category, variations, frequent, spatial, replace = true }) {
  const cur = spec.events[id];
  const base = eventDefaults(profile, category, { frequent, spatial });
  spec.events[id] = cur
    ? { ...base, ...cur, category, variations: replace ? variations : [...new Set([...(cur.variations ?? []), ...variations])], ...(frequent ? { frequent: true } : {}) }
    : { ...base, variations };
  return spec.events[id];
}
