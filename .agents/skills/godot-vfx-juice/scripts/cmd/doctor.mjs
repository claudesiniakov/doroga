// doctor: what works on this machine and in this project. Run it first in a new environment.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, line, VERSION, posix } from '../lib/util.mjs';
import { findProject, projectInfo, loadProfile, guessDimension, budgetFor, discoverPalette, resToAbs } from '../lib/project.mjs';
import { findGodot, godotVersion, addonVersion, ADDON_SRC, MARKER, classesKnown } from '../lib/godot.mjs';
import { findBrowser } from '../lib/chart.mjs';

const RENDERER_NOTES = {
  forward_plus: 'all particle features (trails, emit_particle, SDF collision, HDR 2D)',
  mobile: 'trails, emit_particle, SDF collision ok; fewer post effects; budget like mobile',
  gl_compatibility: 'NO particle trails, NO emit_particle(), NO 3D SDF collision, NO HDR 2D (LDR colours), no overdraw debug view',
};

export async function run(opt) {
  let code = EXIT.OK;
  line('doctor', `godot-vfx-juice ${VERSION}, node ${process.version}`);
  const root = findProject(opt.project && opt.project !== true ? opt.project : process.cwd());
  const info = root ? projectInfo(root) : null;
  if (info) {
    const { exists, path, profile } = loadProfile(root, opt.profile);
    const dim = guessDimension(root);
    line('PROJECT', `${posix(info.root)} "${info.name}" Godot ${info.version} ${info.isCs ? 'C#' : 'GDScript'}`);
    line('RENDERER', `${info.renderer}${info.rendererMobile ? ` (mobile override: ${info.rendererMobile})` : ''} - ${RENDERER_NOTES[info.renderer] ?? '?'}`);
    if (Number(info.version) < 4.4) line('WARN', `Godot ${info.version}: particles 'finished' + amount_ratio need 4.2, fixed seed 4.4; this skill targets 4.4+`);
    line('DIMENSION', `${dim} (from scene node types)${info.hdr2d ? ', HDR 2D on' : ''}`);
    const b = budgetFor(profile, info);
    line('PROFILE', exists ? `${posix(path)} (style ${profile.style?.family}, tier ${b.tier})` : `none - defaults (create: fx profile init)`);
    const pal = discoverPalette(root);
    if (pal.length) line('PALETTE', `${pal.length} colour(s) from ${[...new Set(pal.map((p) => p.from))].join(', ')}`);
    const dst = join(root, 'addons', 'juice_kit');
    if (existsSync(dst)) line('ADDON', `juice_kit ${addonVersion(dst)} ${existsSync(join(dst, MARKER)) ? '(installed by this skill)' : '(NOT installed by this skill)'}${addonVersion(dst) !== addonVersion(ADDON_SRC) ? ` - skill has ${addonVersion(ADDON_SRC)}: run fx setup` : ''}${classesKnown(root) ? '' : ' - classes not registered yet (fx setup)'}`);
    else line('ADDON', 'not installed (fx setup, or any make/film/measure installs it)');
    const vfxDir = resToAbs(root, profile.output?.dir ?? 'res://vfx');
    if (existsSync(vfxDir)) {
      const scenes = readdirSync(vfxDir).filter((f) => f.endsWith('.tscn'));
      line('EFFECTS', `${scenes.length} in ${profile.output?.dir ?? 'res://vfx'}${scenes.length ? ': ' + scenes.slice(0, 12).join(', ') + (scenes.length > 12 ? ' ...' : '') : ''}`);
    }
  } else line('PROJECT', 'none here (pass --project <dir>)');
  const godot = findGodot(info, opt.godot);
  if (godot && existsSync(godot)) line('GODOT', `${posix(godot)} (${godotVersion(godot) ?? 'version ?'})`);
  else { line('GODOT', 'NOT FOUND: set GODOT_BIN or pass --godot <exe> (make/film/measure/juice-test/audit need it)'); code = EXIT.SETUP; }
  const browser = findBrowser(opt.browser);
  line('BROWSER', browser ? `${posix(browser)} (juice-test charts)` : 'not found - juice-test writes the chart as HTML only');
  line('NOTE', 'film/measure open a small window off to the side for a few seconds (GPU numbers need a real renderer; headless is a dummy)');
  line('RESULT', code === EXIT.OK ? 'PASS doctor' : 'FAIL doctor');
  return code;
}
