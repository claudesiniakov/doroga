#!/usr/bin/env node
// art.mjs - Game Art Generation, Post-Processing & Visual QA CLI (zero external dependencies).
import { parseArgs, EXIT, die, say } from './lib/util.mjs';

import * as doctor from './cmd/doctor.mjs';
import * as profile from './cmd/profile.mjs';
import * as prompt from './cmd/prompt.mjs';
import * as processCmd from './cmd/process.mjs';
import * as check from './cmd/check.mjs';
import * as sheet from './cmd/sheet.mjs';
import * as slice from './cmd/slice.mjs';
import * as critic from './cmd/critic.mjs';
import * as compare from './cmd/compare.mjs';
import * as manifest from './cmd/manifest.mjs';
import * as auditRefs from './cmd/audit-refs.mjs';
import * as selftest from './cmd/selftest.mjs';

const COMMANDS = {
  doctor,
  profile,
  prompt,
  process: processCmd,
  check,
  sheet,
  slice,
  critic,
  compare,
  register: { run: (o) => manifest.run({ ...o, _: ['register', ...o._] }) },
  audit: { run: (o) => manifest.run({ ...o, _: ['audit', ...o._] }) },
  'audit-refs': auditRefs,
  selftest,
};

function usage() {
  const lines = [
    'Usage: node art.mjs <command> [options]',
    'Commands:',
    '  doctor                                      Check Node, OS image decoder, existing art profiles/tokens',
    '  profile init|show [--family F] [--project]  Init or inspect docs/art/art-profile.json + art-bible.md',
    '  prompt --type T --subject "..." [...]       Compile Nano Banana brief with anchor refs & smart chroma key',
    '  process <in> --out <out> [--type T ...]     Remove bg, despill, trim/pad/pivot, resize / pixel-snap',
    '  check <file...> [--type T] [--profile P]    Run deterministic pixel, alpha, palette, crop & seam gates',
    '  sheet cutout|lineup|tile|context ... --out  Build visual inspection contact sheet PNGs for read_file',
    '  slice <sheet.png> --cols C --rows R --out   Slice sprite/pose sheet into aligned individual frames',
    '  critic init|check --dir <dir> [...]         Independent Blind Art Critic (A/B or standalone kit)',
    '  compare --spec <json> --out <dir>           Build interactive Before vs After HTML Showcase',
    '  register / audit                            Track art provenance in art-manifest.json & audit project',
    '  selftest                                    Run pure-Node unit tests for all gates & image processors',
  ];
  process.stdout.write(lines.join('\n') + '\n');
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  const [cmd, ...rest] = opt._;
  if (!cmd || cmd === 'help' || opt.help) {
    usage();
    process.exit(EXIT.OK);
  }
  const mod = COMMANDS[cmd];
  if (!mod) {
    say(`Unknown command: ${cmd}`);
    usage();
    process.exit(EXIT.ARGS);
  }
  const code = await mod.run({ ...opt, _: rest });
  process.exit(typeof code === 'number' ? code : EXIT.OK);
}

main().catch((err) => {
  die(EXIT.ERR, err?.stack || String(err));
});
