// Text scans of a Godot project (no engine needed): audio players in scenes and their bus, players made
// in code, audio files and their .import, the bus layout's bus names. Fast enough for every audit.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { posix } from './util.mjs';
import { absToRes, resToAbs } from './project.mjs';

const SKIP = new Set(['.godot', '.git', 'node_modules', '.import', 'bin', 'obj', '.agents', '.gemini', '.codex']);

export function walk(root, exts, { skipAddons = false } = {}) {
  const out = [];
  const rec = (dir, depth) => {
    if (depth > 12) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (existsSync(join(p, '.gdignore'))) continue;
        if (skipAddons && e.name === 'addons' && dir === root) continue;
        rec(p, depth + 1);
      } else if (exts.includes(extname(e.name).toLowerCase())) out.push(p);
    }
  };
  rec(root, 0);
  return out;
}

const PLAYER_TYPES = new Set(['AudioStreamPlayer', 'AudioStreamPlayer2D', 'AudioStreamPlayer3D']);

// [{ file, res, node, type, bus|null (null = default Master), autoplay, stream }]
export function scenePlayers(root) {
  const out = [];
  for (const f of walk(root, ['.tscn'])) {
    if (posix(f).includes('/addons/audio_kit/')) continue;
    const text = readFileSync(f, 'utf8');
    const blocks = text.split(/^(?=\[)/m);
    for (const b of blocks) {
      const h = b.match(/^\[node name="([^"]+)" type="(\w+)"(?: parent="([^"]*)")?/);
      if (!h || !PLAYER_TYPES.has(h[2])) continue;
      const bus = (b.match(/^bus = &?"([^"]*)"/m) || [])[1] ?? null;
      out.push({ file: f, res: absToRes(root, f), node: h[3] && h[3] !== '.' ? `${h[3]}/${h[1]}` : h[1], type: h[2], bus, autoplay: /^autoplay = true/m.test(b), stream: /^stream = /m.test(b) });
    }
  }
  return out;
}

// Players created in scripts without a bus assignment nearby (heuristic, NOTE level).
export function codePlayers(root) {
  const out = [];
  for (const f of walk(root, ['.gd', '.cs'])) {
    if (posix(f).includes('/addons/audio_kit/')) continue;
    const text = readFileSync(f, 'utf8');
    const made = (text.match(/AudioStreamPlayer(2D|3D)?\s*(\.new\(\)|\(\))/g) || []).length;
    if (!made) continue;
    const buses = (text.match(/\.bus\s*=|\.Bus\s*=|bus\s*=\s*&?"/g) || []).length;
    if (buses < made) out.push({ file: f, res: absToRes(root, f), created: made, busAssignments: buses });
  }
  return out;
}

// Bus names in a layout .tres (text): bus/0/name = &"Master" ...
export function layoutBuses(root, layoutRes) {
  const f = resToAbs(root, layoutRes);
  if (!existsSync(f)) return null;
  const text = readFileSync(f, 'utf8');
  const names = ['Master'];
  for (const m of text.matchAll(/^bus\/(\d+)\/name = &?"([^"]+)"/gm)) names[Number(m[1])] = m[2];
  return names.filter(Boolean);
}

export function audioFiles(root) {
  return walk(root, ['.wav', '.ogg', '.mp3'], { skipAddons: true }).map((f) => ({ file: f, res: absToRes(root, f), bytes: statSync(f).size }));
}
