// pack: local texture packs the owner downloaded (never scraped). Kenney Particle Pack is CC0.
//   fx pack add <zip|folder> [--as kenney-particles] [--license cc0] [--author Kenney] [--url https://kenney.nl/assets/particle-pack]
//   fx pack list
// PNGs go to res://vfx/textures/<id>/ (safe extraction: no absolute paths or "..", only image files kept);
// a line per pack is kept between markers in CREDITS.md. Recipes use them as "texture": "res://vfx/textures/<id>/<file>.png".
import { existsSync, readdirSync, statSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import os from 'node:os';
import { EXIT, die, line, posix, slug } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs } from '../lib/project.mjs';
import { listArchive, checkEntries, extractArchive } from '../lib/archive.mjs';

const KNOWN = {
  'kenney-particles': { license: 'CC0-1.0', author: 'Kenney (www.kenney.nl)', url: 'https://kenney.nl/assets/particle-pack' },
};
const FORBIDDEN = [/gdquest/i];

export async function run(opt) {
  const sub = opt._[0] ?? 'list';
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const texRoot = resToAbs(info.root, profile.textures?.dir ?? 'res://vfx/textures');
  if (sub === 'list') {
    const packs = existsSync(texRoot) ? readdirSync(texRoot).filter((d) => statSync(join(texRoot, d)).isDirectory()) : [];
    for (const p of packs) line('PACK', `${p}: ${readdirSync(join(texRoot, p)).filter((f) => f.endsWith('.png')).length} png`);
    line('RESULT', `PASS ${packs.length} pack(s)`);
    return EXIT.OK;
  }
  if (sub !== 'add') die(EXIT.ARGS, 'usage: fx pack add <zip|folder> [--as id] [--license l --author a --url u] | fx pack list');
  const src = opt._[1];
  if (!src || !existsSync(src)) die(EXIT.ARGS, `pack not found: ${src}`);
  const id = slug(opt.as && opt.as !== true ? opt.as : basename(src, extname(src)));
  if (FORBIDDEN.some((re) => re.test(src) || re.test(id))) die(EXIT.ARGS, 'GDQuest VFX art is CC-BY-NC-SA 4.0 (non-commercial): not allowed in a game you may sell. Use the code ideas, not the art.');
  const meta = { ...(KNOWN[id] ?? KNOWN[id.replace(/_/g, "-")] ?? {}), ...(opt.license ? { license: opt.license } : {}), ...(opt.author ? { author: opt.author } : {}), ...(opt.url ? { url: opt.url } : {}) };
  if (!meta.license) die(EXIT.ARGS, `unknown pack licence: pass --license (cc0 / cc-by ...) --author --url (godotshaders.com and itch packs differ per item - check each)`);
  if (/nc/i.test(meta.license)) die(EXIT.ARGS, `licence ${meta.license} is non-commercial: refused`);
  let dir = src;
  let tmp = null;
  if (statSync(src).isFile()) {
    checkEntries(listArchive(src));
    tmp = join(os.tmpdir(), `fx-pack-${Date.now()}`);
    mkdirSync(tmp, { recursive: true });
    extractArchive(src, tmp);
    dir = tmp;
  }
  const dst = join(texRoot, id);
  mkdirSync(dst, { recursive: true });
  let n = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(png|webp)$/i.test(e.name) && statSync(p).size < 8 << 20) { copyFileSync(p, join(dst, e.name.replace(/[^\w.-]+/g, '_'))); n++; }
    }
  };
  walk(dir);
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  // CREDITS.md block
  const credits = join(info.root, 'CREDITS.md');
  const start = '<!-- vfx-juice:start -->', end = '<!-- vfx-juice:end -->';
  let txt = existsSync(credits) ? readFileSync(credits, 'utf8') : '# Credits\n';
  const entry = `- VFX textures "${id}": ${meta.author ?? '?'} - ${meta.license}${meta.url ? ` - ${meta.url}` : ''}`;
  let block = txt.includes(start) ? txt.slice(txt.indexOf(start) + start.length, txt.indexOf(end)).trim().split('\n').filter((l) => l && !l.includes(`"${id}"`)) : [];
  block.push(entry);
  const blockTxt = `${start}\n${block.join('\n')}\n${end}`;
  txt = txt.includes(start) ? txt.slice(0, txt.indexOf(start)) + blockTxt + txt.slice(txt.indexOf(end) + end.length) : `${txt.trimEnd()}\n\n${blockTxt}\n`;
  writeFileSync(credits, txt);
  line('PACK', `${n} image(s) -> ${posix(dst)} (${meta.license}); CREDITS.md updated`);
  line('NEXT', `fx setup (import), then use "texture": "${profile.textures?.dir ?? 'res://vfx/textures'}/${id}/<file>.png" in a recipe spec`);
  line('RESULT', `PASS pack add ${id}`);
  return EXIT.OK;
}
