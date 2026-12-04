// Local packs: commercial-safe sound libraries indexed once into %LOCALAPPDATA%/godot-game-audio/packs/<id>/.
// Supports ear-tagged semantic metadata (heard_tags, role, material, mood, notes) and acoustic descriptors
// (centroid, attack, tail, phoneDrop) so queries match how sounds actually feel, not just filenames.
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { cacheDir, defaultUserCacheDir, readJson } from '../lib/util.mjs';
import { scoreText, tokens, acousticMatchScore } from './common.mjs';

export const meta = {
  id: 'pack', name: 'Local packs', key: null, offline: true,
  note: 'Your downloaded zips (Kenney CC0, Sonniss GDC royalty-free, OpenGameArt CC0, bought libraries) indexed once: audio pack add <zip> --as <id> --license <l>.',
};

export const packsRoot = () => cacheDir('packs');
function allPacksRoots() {
  const roots = [packsRoot()];
  try {
    const def = defaultUserCacheDir('packs');
    if (resolvePath(def) !== resolvePath(roots[0]) && existsSync(def)) roots.push(def);
  } catch { /* sandboxed home */ }
  return roots;
}
export function listPacks() {
  const seen = new Set();
  const out = [];
  for (const root of allPacksRoots()) {
    let dirs = [];
    try { dirs = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const d of dirs) {
      if (!d.isDirectory() || d.name.startsWith('_')) continue;
      const c = readJson(join(root, d.name, 'catalog.json'), null);
      if (!c?.pack?.id || seen.has(c.pack.id)) continue;
      seen.add(c.pack.id);
      const tagged = c.sounds.filter((s) => (s.heard_tags?.length || s.role || s.material || s.notes)).length;
      out.push({ ...c.pack, count: c.sounds.length, tagged, dir: join(root, c.pack.id) });
    }
  }
  return out;
}

export const available = () => (listPacks().length ? { ok: true } : { ok: false, why: 'no packs indexed yet (audio pack add <zip> --as <id> --license <l>)' });
export async function check() { return { search: true, packs: listPacks().length }; }

function matchesAcousticFilters(s, o) {
  if (o.duration && s.duration != null && (s.duration < o.duration[0] || s.duration > o.duration[1])) return false;
  if (o.brightness && s.centroid != null) {
    if (o.brightness === 'dark' && s.centroid > 1200) return false;
    if (o.brightness === 'warm' && (s.centroid < 500 || s.centroid > 2800)) return false;
    if (o.brightness === 'bright' && s.centroid < 2000) return false;
    if (o.brightness === 'sharp' && s.centroid < 3500) return false;
  }
  if (o.tail && s.tail != null) {
    if (o.tail === 'dry' && s.tail > 0.25) return false;
    if (o.tail === 'medium' && (s.tail < 0.15 || s.tail > 1.2)) return false;
    if (o.tail === 'long' && s.tail < 0.7) return false;
  }
  if (o.attack && s.attack != null) {
    if (o.attack === 'snappy' && s.attack > 0.025) return false;
    if (o.attack === 'soft' && s.attack < 0.015) return false;
  }
  return true;
}

export async function search(q, o = {}) {
  const qt = tokens(q);
  const out = [];
  for (const p of listPacks()) {
    if (o.packs?.length && !o.packs.includes(p.id)) continue;
    const cat = readJson(join(p.dir, 'catalog.json'));
    for (const s of cat.sounds) {
      if (!matchesAcousticFilters(s, o)) continue;
      let sc = scoreText(qt, {
        name: s.name, slug: s.key, tags: s.tags ?? [],
        heard_tags: s.heard_tags ?? [], role: s.role ?? '',
        material: s.material ?? '', mood: s.mood ?? '', notes: s.notes ?? '',
        folders: [p.name, p.id],
      });
      if (o.likeDesc) sc += acousticMatchScore(s, o.likeDesc);
      if (sc <= 0) continue;
      out.push({
        id: `pack:${p.id}/${s.key}`, source: 'pack', sourceId: `${p.id}/${s.key}`,
        name: s.notes ? `${s.name} (${s.notes.slice(0, 38)})` : s.name,
        author: p.author ?? null, url: p.url ?? null,
        license: p.license ?? 'unknown', licenseLabel: p.licenseLabel ?? null,
        duration: s.duration ?? null, tags: [...(s.tags ?? []), ...(s.heard_tags ?? [])], pack: p.id,
        localFile: join(p.dir, 'files', s.file), relevance: Math.min(1.2, sc),
      });
    }
  }
  out.sort((a, b) => b.relevance - a.relevance);
  return out.slice(0, Math.max(60, (o.limit ?? 12) * 4));
}

export async function resolve(c) {
  if (!c.localFile || !existsSync(c.localFile)) throw new Error(`pack file missing: ${c.localFile} (re-run audio pack add)`);
  return { main: { file: c.localFile } };
}

// Direct lookup by "pack:<pack-id>/<key>" so craft/fetch/listen/inspect work without a prior find.
export function lookupPackSound(packRef) {
  const m = String(packRef).match(/^pack:([^/]+)\/(.+)$/);
  if (!m) return null;
  const [, packId, key] = m;
  let pdir = null, cat = null;
  for (const root of allPacksRoots()) {
    const d = join(root, packId);
    const c = readJson(join(d, 'catalog.json'), null);
    if (c?.sounds) { pdir = d; cat = c; break; }
  }
  if (!cat?.sounds) return null;
  const keyLo = key.toLowerCase();
  const s = cat.sounds.find((x) => x.key === key) ?? cat.sounds.find((x) => String(x.key).toLowerCase() === keyLo);
  if (!s) return null;
  const p = cat.pack ?? { id: packId };
  return {
    id: `pack:${p.id}/${s.key}`,
    source: 'pack',
    sourceId: `${p.id}/${s.key}`,
    name: s.notes ? `${s.name} (${s.notes.slice(0, 38)})` : s.name,
    author: p.author ?? null,
    url: p.url ?? null,
    license: p.license ?? 'unknown',
    licenseLabel: p.licenseLabel ?? null,
    duration: s.duration ?? null,
    tags: [...(s.tags ?? []), ...(s.heard_tags ?? [])],
    pack: p.id,
    localFile: join(pdir, 'files', s.file),
  };
}
