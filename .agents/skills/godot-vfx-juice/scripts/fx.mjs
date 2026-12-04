#!/usr/bin/env node
// fx.mjs - godot-vfx-juice skill CLI: effects from recipes, films, measurements, juice tests, lint, audit.
//
//   node fx.mjs doctor                          Godot, renderer, 2D/3D, addon, profile, browser, effects
//   node fx.mjs setup                           install addons/juice_kit, textures, juice_config.tres, import
//   node fx.mjs profile init|show|apply         docs/art/vfx-profile.json (+ res://vfx/juice_config.tres)
//   node fx.mjs make <recipe> [--name n] [--2d|--3d] [--film] [--force] | make --list
//   node fx.mjs film <effect> [--fps 30] [--rows dark,light] [--context res://lvl.tscn --at x,y,z|--at-node N]
//   node fx.mjs measure <effect> [--fps 60] [--context ...] [--repeat n --interval s] [--renderer r]
//   node fx.mjs juice-test [--preset light|medium|heavy] [--2d] [--hitstop-fn res://x.gd:method]
//   node fx.mjs lint [paths...]                 rule table over .gd/.cs/.tscn (VFX + juice traps)
//   node fx.mjs audit                           every effect scene: budgets, traps, table
//   node fx.mjs textures [--sheet] [--force]    (re)generate the procedural particle textures
//   node fx.mjs pack add <zip> [--as id] | pack list   Kenney Particle Pack (CC0) and other local packs
//   node fx.mjs pacing <frames.jsonl> [--cap 30] [--json f]   frame pacing of real play as shipped (JuiceFrameLog)
//   node fx.mjs budget <frames.jsonl> [--cap 30] [--post]     juice of real play: shake share/rate/stacking, hitstop
//   node fx.mjs readability --frames <dir> [--hero x,y,w,h --hero-color #hex] [--ui 84-96]   world readability
//
// Common: --project <dir> (default: cwd), --profile <file>, --godot <exe>, --verbose, --force-addon
// Output: "FX <KIND> ..." lines, last line "FX RESULT PASS|WARN|FAIL ...". PNG paths: inspect them with read_file.
// Exit: 0 ok/warn · 1 engine/script error · 2 checks failed · 3 bad args · 4 timeout · 5 setup
import { EXIT, FxError, parseArgs, say } from './lib/util.mjs';

const COMMANDS = {
  doctor: './cmd/doctor.mjs',
  setup: './cmd/setup.mjs',
  profile: './cmd/profile.mjs',
  make: './cmd/make.mjs',
  film: './cmd/film.mjs',
  measure: './cmd/measure.mjs',
  'juice-test': './cmd/juice-test.mjs',
  lint: './cmd/lint.mjs',
  audit: './cmd/audit.mjs',
  textures: './cmd/textures.mjs',
  pack: './cmd/pack.mjs',
  pacing: './cmd/pacing.mjs',
  budget: './cmd/budget.mjs',
  readability: './cmd/readability.mjs',
};
const FLAGS = ['2d', '3d', 'film', 'force', 'list', 'verbose', 'force-addon', 'json', 'sheet', 'no-overdraw', 'measure', 'pixel', 'keep', 'warm', 'from-template', 'post'];

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'help' || cmd === '--help' || !COMMANDS[cmd]) {
  const src = (await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8');
  say(src.split('\n').slice(1, 21).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? EXIT.ARGS : EXIT.OK);
}

try {
  const opt = parseArgs(rest, FLAGS);
  const mod = await import(COMMANDS[cmd]);
  const code = await mod.run(opt);
  process.exit(code ?? EXIT.OK);
} catch (e) {
  if (e instanceof FxError) {
    say(`FX ERROR ${e.message}`);
    say(`FX RESULT FAIL ${cmd}`);
    process.exit(e.code);
  }
  say(`FX ERROR ${process.argv.includes('--verbose') ? e.stack : e.message}`);
  say(`FX RESULT FAIL ${cmd}`);
  process.exit(EXIT.SETUP);
}
