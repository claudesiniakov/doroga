// setup: install/refresh addons/juice_kit, generate textures, write juice_config.tres, import the project.
import { EXIT, line, posix } from '../lib/util.mjs';
import { prepare, reimport, writeJuiceConfig } from '../lib/ctx.mjs';

export async function run(opt) {
  const ctx = await prepare(opt, { importIfChanged: false });
  const cfg = writeJuiceConfig(ctx.info.root, ctx.profile, { onlyIfMissing: !opt.force });
  if (cfg) line('SETUP', `wrote ${cfg}`);
  await reimport(ctx.info.root, ctx.godot);
  line('SETUP', `addon res://addons/juice_kit, textures ${posix(ctx.texDir)}, config res://vfx/juice_config.tres`);
  line('NEXT', 'fx profile init (if no profile) -> fx make <recipe> -> fx film <name> -> fx measure <name>');
  line('RESULT', 'PASS setup');
  return EXIT.OK;
}
