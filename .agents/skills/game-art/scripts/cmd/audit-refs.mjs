// audit-refs.mjs - Scans project code, JSON, scenes & configs for leftover legacy placeholder references
// (e.g. .svg icons/portraits) when a generated PNG replacement already exists under assets/art.
import fs from 'node:fs';
import path from 'node:path';
import { EXIT, say } from '../lib/util.mjs';

const DEFAULT_EXTS = new Set(['.cs', '.gd', '.json', '.tscn', '.tres', '.cfg', '.godot']);
const DEFAULT_EXCLUDES = new Set(['addons', '.godot', 'android', 'node_modules', '.git', 'bin', 'obj', '.shots']);

function walk(dir, excludes, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (excludes.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, excludes, out);
    else out.push(full);
  }
  return out;
}

export async function run(opt) {
  const projectDir = path.resolve(opt.project || '.');
  const artDir = path.resolve(opt['art-dir'] || path.join(projectDir, 'assets', 'art'));
  const legacyExt = (opt['legacy-ext'] || '.svg').toLowerCase();
  const excludes = new Set(DEFAULT_EXCLUDES);
  if (opt.exclude) {
    for (const e of String(opt.exclude).split(',')) {
      if (e.trim()) excludes.add(e.trim());
    }
  }

  // Build set of generated PNG asset basenames (both full stem and without icon_ prefix).
  const pngStems = new Set();
  for (const f of walk(artDir, new Set())) {
    if (f.toLowerCase().endsWith('.png')) {
      const stem = path.basename(f, '.png').toLowerCase();
      pngStems.add(stem);
      if (stem.startsWith('icon_')) pngStems.add(stem.slice(5));
    }
  }
  if (pngStems.size === 0) {
    say(`ART AUDIT_REFS WARN no PNG assets found in ${artDir}`);
    return EXIT.OK;
  }

  const rx = new RegExp(`[A-Za-z0-9_./:-]+\\${legacyExt}`, 'gi');
  const hits = [];

  for (const file of walk(projectDir, excludes)) {
    const ext = path.extname(file).toLowerCase();
    if (!DEFAULT_EXTS.has(ext) && path.basename(file) !== 'project.godot') continue;
    // Skip ThemeBuilder fallback line itself if explicitly marked as fallback
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.includes('art-audit:ignore')) continue;
      let m;
      rx.lastIndex = 0;
      while ((m = rx.exec(line)) !== null) {
        const ref = m[0];
        const stem = path.basename(ref, legacyExt).toLowerCase();
        const bare = stem.startsWith('icon_') ? stem.slice(5) : stem;
        if (pngStems.has(stem) || pngStems.has(bare)) {
          hits.push({
            file: path.relative(projectDir, file).replace(/\\/g, '/'),
            line: i + 1,
            ref,
          });
        }
      }
    }
  }

  say(`AUDIT_REFS scanned_art=${pngStems.size} legacy_ext=${legacyExt} hits=${hits.length}`);
  for (const h of hits) {
    say(`CHECK legacy_ref FAIL ${h.file}:${h.line} still references ${h.ref} (PNG replacement exists)`);
  }
  if (hits.length > 0) {
    say('RESULT FAIL');
    return EXIT.GATE ?? 2;
  }
  say('CHECK legacy_ref PASS 0 leftover legacy placeholder references');
  say('RESULT PASS');
  return EXIT.OK;
}
