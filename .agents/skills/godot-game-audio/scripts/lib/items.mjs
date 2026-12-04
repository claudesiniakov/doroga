// Candidates and fetched items. A search (find/synth/pack search) saves numbered candidates
// (last.json); later commands accept a number from the last search (#3 or 3), a full id
// ("freesound:123", "synth:coin/s7-2", "pack:kenney-impact/footstep_concrete_000"), or a path to an
// audio file. Items live in <project>/.godot/audio_kit/items/<id>/ (src/ = untouched originals).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, extname, basename } from 'node:path';
import { EXIT, AudioError, readJson, writeJson, fsid, cacheDir } from './util.mjs';
import { workDir } from './project.mjs';
import { isAudio } from './archive.mjs';
import { resolveRefAudio, isInsideRefs } from './ref_extract.mjs';
import { lookupPackSound } from '../sources/packs.mjs';

export const searchDir = (root) => (root ? workDir(root, 'search') : cacheDir('search'));
export const itemsDir = (root) => (root ? workDir(root, 'items') : cacheDir('items'));
export const itemDir = (root, id) => join(itemsDir(root), fsid(id));

export function saveLastSearch(root, data) { writeJson(join(searchDir(root), 'last.json'), data); }
export function loadLastSearch(root) { return readJson(join(searchDir(root), 'last.json'), null); }

export const loadItem = (root, id) => readJson(join(itemDir(root, id), 'item.json'), null);
export const saveItem = (root, item) => writeJson(join(itemDir(root, item.id), 'item.json'), item);
export const itemFile = (item) => join(item.dir, 'src', item.main);

export function listItems(root) {
  const d = itemsDir(root);
  if (!existsSync(d)) return [];
  return readdirSync(d).map((n) => readJson(join(d, n, 'item.json'), null)).filter(Boolean);
}

// Returns { kind: 'candidate'|'item'|'file'|'res', candidate?, item?, file?, res? }.
export function resolveRef(root, ref) {
  const s = String(ref).replace(/^#/, '');
  if (/^\d+$/.test(s)) {
    const last = loadLastSearch(root);
    if (!last) throw new AudioError(EXIT.ARGS, `no previous search to take #${s} from (audio find / audio synth first)`);
    const c = last.candidates.find((x) => x.n === Number(s));
    if (!c) throw new AudioError(EXIT.ARGS, `#${s} is not in the last search ("${last.query}", ${last.candidates.length} results)`);
    const item = loadItem(root, c.id);
    return item ? { kind: 'item', item, candidate: c } : { kind: 'candidate', candidate: c };
  }
  if (s.startsWith('res://')) return { kind: 'res', res: s };
  if (/^ref:/i.test(s)) return resolveRefAudio(s);
  if (/^[a-z]+:/.test(s) && !/^[a-zA-Z]:[\\/]/.test(s)) {
    const item = loadItem(root, s);
    if (item) return { kind: 'item', item };
    const last = loadLastSearch(root);
    const c = last?.candidates.find((x) => x.id === s);
    if (c) return { kind: 'candidate', candidate: c };
    if (s.startsWith('pack:')) {
      const pc = lookupPackSound(s);
      if (pc) return { kind: 'candidate', candidate: pc };
    }
    throw new AudioError(EXIT.ARGS, `unknown id ${s}: search for it first (ids come from search results)`);
  }
  const f = resolve(s);
  if (existsSync(f) && statSync(f).isFile() && isAudio(f)) {
    return { kind: isInsideRefs(f) ? 'ref' : 'file', file: f, name: basename(f, extname(f)) };
  }
  throw new AudioError(EXIT.ARGS, `not a search number, id, res:// path or audio file (.wav/.ogg/.mp3): ${ref}`);
}
