// Source registry. Each source module exports: meta, available(), search(q, opts) -> candidates,
// resolve(candidate) -> { main: { url | file, path? }, headers?, note? } (synth renders itself in
// cmd/fetch.mjs), check(). Candidate ids are "<source>:<id>". Local files are adopted with
// `audio fetch <file> --license ... --author ... --url ...` (source "file": OpenGameArt, Incompetech,
// Pixabay downloads, your own recordings).
import * as synth from './synth.mjs';
import * as packs from './packs.mjs';
import * as freesound from './freesound.mjs';
import * as wikimedia from './wikimedia.mjs';

export const SOURCES = { synth, pack: packs, wikimedia, freesound };
export const sourceOf = (id) => SOURCES[String(id).split(':')[0]] ?? null;
