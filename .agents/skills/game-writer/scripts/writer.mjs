#!/usr/bin/env node
// writer.mjs - CLI for the game-writer Antigravity skill.
// Commands: doctor | init | extract | lint | blind
import { EXIT, line, parseArgs } from './lib/util.mjs';
import { run as runDoctor } from './cmd/doctor.mjs';
import { run as runInit } from './cmd/init.mjs';
import { run as runExtract } from './cmd/extract.mjs';
import { run as runLint } from './cmd/lint.mjs';
import { run as runBlind } from './cmd/blind.mjs';

const COMMANDS = {
  doctor: runDoctor,
  init: runInit,
  extract: runExtract,
  lint: runLint,
  blind: runBlind,
};

function usage() {
  console.log(`Usage: node writer.mjs <command> [options]

Commands:
  doctor  [--project <dir>]                             Survey project text sources and writing docs
  init    [--project <dir>] [--lang ru|en] [--force]    Scaffold docs/writing/voice-bible.md & glossary.md
  extract [--project <dir>] [--out <file>] [--lang ru|en|all]
                                                        Extract player-facing strings with inferred UI slots
  lint    [--project <dir> | --file <json|tsv>] [--glossary <path>] [--hero "Name"] [--latin-ok "Brand"] [--release] [--json]
                                                        Run AI-slop, UI-microcopy, voice, slot, and script checks
  blind   init --frames <dir> [--lang ru|en] [--out <dir>]
          check --dir <dir>                             Prepare & score fresh-player blind copy test
`);
}

const { pos, opt } = parseArgs(process.argv.slice(2));
const cmd = pos[0];

if (!cmd || cmd === 'help' || opt.help || opt.h) {
  usage();
  process.exit(EXIT.OK);
}

const fn = COMMANDS[cmd];
if (!fn) {
  line('RESULT', `FAIL unknown command: ${cmd}`);
  usage();
  process.exit(EXIT.ARGS);
}

try {
  const code = await fn(opt, pos.slice(1));
  process.exit(code);
} catch (err) {
  line('RESULT', `FAIL ${err?.message ?? err}`);
  process.exit(EXIT.ARGS);
}
