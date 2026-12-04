// textures: (re)generate the procedural particle textures into the project and/or show them.
//   fx textures [--force] [--sheet] [--only soft_circle,spark]
import { join } from 'node:path';
import { EXIT, line, posix, list } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, workDir } from '../lib/project.mjs';
import { ensureTextures, textureSheet, TEXTURE_NAMES, GENERATORS } from '../lib/textures.mjs';

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const dir = resToAbs(info.root, profile.textures?.dir ?? 'res://vfx/textures');
  const names = list(opt.only).length ? list(opt.only) : TEXTURE_NAMES;
  const r = ensureTextures(dir, names, { force: !!opt.force });
  for (const n of names) line('TEXTURE', `${n.padEnd(12)} ${GENERATORS[n]?.size.join('x').padEnd(8)} ${GENERATORS[n]?.note ?? '?'}`);
  line('WROTE', `${r.written.length} written, ${r.kept.length} kept in ${posix(dir)}${r.written.length ? ' (run fx setup to import them)' : ''}`);
  if (opt.sheet) line('SHEET', posix(textureSheet(join(workDir(info.root), 'textures_sheet.png'))));
  line('RESULT', 'PASS textures');
  return EXIT.OK;
}
