#!/usr/bin/env node
// audio.mjs - godot-game-audio skill CLI: hear, compare, craft, measure, import and mix game audio in Godot 4.
//
//   node audio.mjs doctor                          environment, Godot >= 4.4, packs, refs, keys, sources
//   node audio.mjs profile init|show [--realism realistic|stylized|retro]   docs/audio/audio-profile.json
//   node audio.mjs ref list|extract|add|show|bible Reference Game Audio Teardown Lab (quarantined refs/)
//   node audio.mjs find "<what>" [--like ref:..]   studio packs + synth + Wikimedia + Freesound -> sheet + AUDIO REEL
//   node audio.mjs synth <preset|loop> [--mutate N] [--key C] [--climb 1]   offline modern + retro SFX / loop sketches
//   node audio.mjs craft <ref> [--start S --end E --loop-xfade MS --hp --lp --eq --pitch --layer --variations N]   pure-Node DSP
//   node audio.mjs listen [ab|burst|context|sweep] ...  render comparison, A/B, burst, context, or pitch-sweep WAV
//   node audio.mjs compare --spec <json> --out <dir>    interactive Before vs After HTML Tech Demo (synced A/B)
//   node audio.mjs critic init|check ...                Independent Blind Audio Critic subagent gate (SHIP / REJECT)
//   node audio.mjs fetch <n|id|file>...            into .godot/audio_kit/items (local files: --license --author --url)
//   node audio.mjs inspect <n|id|file|ref:|res://> descriptors (LUFS, true peak, attack, phone test, seam) + sheet + reel
//   node audio.mjs audition [<n>...]               HTML page with numbered players for the OWNER to listen
//   node audio.mjs encode <n|id|wav> [--loop]      WAV -> Ogg Vorbis through Godot Movie Maker (no ffmpeg)
//   node audio.mjs import <n>... --name s --category c [--event id]   non-destructive copy + .import + manifest
//   node audio.mjs bank [--check]                  SoundBank .tres from docs/audio/sound-bank.json (gain from LUFS)
//   node audio.mjs bus init|check                  Master HardLimiter, Music/SFX/UI/Voice/Ambience, ducking
//   node audio.mjs music <spec|template> [--name]  AudioStreamInteractive/Synchronized/Playlist + transition test
//   node audio.mjs mix [--scene res://.. | --showcase ev1,ev2] [--seconds 20]   headless capture -> LUFS + AUDIO WAV
//   node audio.mjs audit | credits                 project-wide check; regenerate CREDITS.md
//   node audio.mjs pack list|catalog|install|add|reindex|reel|tag|remove · keys show|set · freesound login|code · selftest
//
// Common: --project <dir> (default: cwd), --profile <file>, --godot <exe>, --json, --verbose
// Exit: 0 ok/warn · 1 engine/script error · 2 checks failed · 3 bad args · 4 timeout · 5 setup/network
import { EXIT, AudioError, parseArgs, say } from './lib/util.mjs';

const COMMANDS = {
  doctor: './cmd/doctor.mjs', profile: './cmd/profile.mjs',
  ref: './cmd/ref.mjs', listen: './cmd/listen.mjs', craft: './cmd/craft.mjs',
  compare: './cmd/compare.mjs', critic: './cmd/critic.mjs',
  find: './cmd/find.mjs', search: './cmd/find.mjs',
  synth: './cmd/synth.mjs', fetch: './cmd/fetch.mjs', inspect: './cmd/inspect.mjs', audition: './cmd/audition.mjs',
  encode: './cmd/encode.mjs', import: './cmd/import.mjs', bank: './cmd/bank.mjs', bus: './cmd/bus.mjs',
  music: './cmd/music.mjs', mix: './cmd/mix.mjs', audit: './cmd/audit.mjs', credits: './cmd/credits.mjs',
  pack: './cmd/pack.mjs', keys: './cmd/keys.mjs', freesound: './cmd/freesound.mjs', selftest: './cmd/selftest.mjs',
};
const FLAGS = [
  'json', 'force', 'verbose', 'loop', 'stems', 'open', 'check', 'no-sheet', 'no-reel', 'no-normalize',
  'offline', 'all', 'keep', 'stereo', 'mono', 'no-trim', 'trim', 'soft-clip', 'sequential', 'untagged',
  'replace-limiter', 'force-addon', 'dry-run', 'last', 'no-godot', 'no-fetch', 'frequent', 'fast',
];

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'help' || cmd === '--help' || !COMMANDS[cmd]) {
  const src = (await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8');
  say(src.split('\n').slice(1, 25).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? EXIT.ARGS : EXIT.OK);
}

try {
  const opt = parseArgs(rest, FLAGS);
  const mod = await import(COMMANDS[cmd]);
  const code = await mod.run(opt);
  process.exit(code ?? EXIT.OK);
} catch (e) {
  if (e instanceof AudioError) {
    say(`AUDIO ERROR ${e.message}`);
    say(`AUDIO RESULT FAIL ${cmd}`);
    process.exit(e.code);
  }
  say(`AUDIO ERROR ${process.argv.includes('--verbose') ? e.stack : e.message}`);
  say(`AUDIO RESULT FAIL ${cmd}`);
  process.exit(EXIT.SETUP);
}
