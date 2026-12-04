// Provenance of every imported sound: <import dir>/assets.manifest.json, and CREDITS.md generated from
// it (only the block between the markers is rewritten; the rest of the file belongs to the user and to
// other skills, e.g. godot-3d-assets writes its own marked block for models).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './util.mjs';
import { resToAbs } from './project.mjs';
import { LICENSES, attributionLine } from './license.mjs';

export const MANIFEST_NAME = 'assets.manifest.json';
const BEGIN = '<!-- godot-game-audio:begin (generated from audio/assets.manifest.json; edit the manifest, not this block) -->';
const END = '<!-- godot-game-audio:end -->';

export const manifestPath = (root, profile) => join(resToAbs(root, profile.import?.dir ?? 'res://audio'), MANIFEST_NAME);
export const loadManifest = (root, profile) => readJson(manifestPath(root, profile), { version: 1, assets: [] });

export function upsertAssets(root, profile, entries) {
  const m = loadManifest(root, profile);
  for (const entry of entries) {
    const i = m.assets.findIndex((a) => a.res === entry.res);
    if (i >= 0) m.assets[i] = { ...m.assets[i], ...entry, updated: new Date().toISOString() };
    else m.assets.push({ ...entry, added: new Date().toISOString() });
  }
  m.assets.sort((a, b) => a.res.localeCompare(b.res));
  writeJson(manifestPath(root, profile), m);
  return m;
}

export function writeCredits(root, profile, manifest) {
  const file = join(root, profile.import?.credits ?? 'CREDITS.md');
  // one line per original work: variations of one sound share a line
  const byWork = new Map();
  for (const a of manifest.assets) {
    const key = `${a.id ?? a.res}`;
    if (!byWork.has(key)) byWork.set(key, { ...a, files: [] });
    byWork.get(key).files.push(a.res);
  }
  const groups = {};
  for (const a of byWork.values()) (groups[a.license] ??= []).push(a);
  const order = Object.keys(groups).sort((a, b) => (LICENSES[a]?.attribution === LICENSES[b]?.attribution ? a.localeCompare(b) : LICENSES[a]?.attribution ? -1 : 1));
  const lines = [BEGIN, '', '## Audio', ''];
  if (!manifest.assets.length) lines.push('_No third-party sounds yet._', '');
  for (const lic of order) {
    const L = LICENSES[lic] ?? LICENSES.unknown;
    lines.push(`### ${L.label}${L.attribution ? '' : ' (attribution not required, given anyway)'}`, '');
    for (const a of groups[lic].sort((x, y) => x.files[0].localeCompare(y.files[0]))) {
      const files = a.files.length > 1 ? `\`${a.files[0]}\` (+${a.files.length - 1} more)` : `\`${a.files[0]}\``;
      lines.push(`- ${files} — ${attributionLine(a)}${a.sourceName ? ` Source: ${a.sourceName}.` : ''}`);
    }
    lines.push('');
  }
  lines.push(END);
  const block = lines.join('\n');
  let text = existsSync(file) ? readFileSync(file, 'utf8') : '# Credits\n\n';
  if (text.includes(BEGIN) && text.includes(END)) text = text.slice(0, text.indexOf(BEGIN)) + block + text.slice(text.indexOf(END) + END.length);
  else text = text.replace(/\s*$/, '\n\n') + block + '\n';
  writeFileSync(file, text, 'utf8');
  return file;
}

// Drop entries under a res:// folder (a forced re-import replaces the folder's files).
export function removeAssetsUnder(root, profile, prefix) {
  const m = loadManifest(root, profile);
  const before = m.assets.length;
  m.assets = m.assets.filter((a) => !a.res.startsWith(prefix.replace(/\/?$/, '/')));
  if (m.assets.length !== before) writeJson(manifestPath(root, profile), m);
  return before - m.assets.length;
}
