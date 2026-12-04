#!/usr/bin/env node
// design.mjs - game-design skill CLI: models, curves, odds, pacing and doc checks for a lead game designer.
//
//   node design.mjs doctor                          environment: browser for charts, design docs found, data snapshot dates
//   node design.mjs init [--layout one-page|full] [--dir docs/design] [--genre g]   design doc templates (never overwrites)
//   node design.mjs lint [dir]                      design docs: sections, pillars, placeholders, broken links, conflicting numbers
//   node design.mjs curve <preset|"expr"|spec.json> [--to N]   progression curves: table + chart + targets/walls
//   node design.mjs sim <model.json> [--seeds N] [--days D] [--persona a,b]   Machinations-lite economy/progression simulation
//   node design.mjs odds banner|gacha|drop|collect|chance ...   probability: rarity tables, pity, percentiles, drop EV, disclosure
//   node design.mjs pacing <timeline.json|doc.md> [--session min]   FTUE / unlock cadence: time-to-fun, gaps, overload
//   node design.mjs matrix <winrates.csv>           dominance + equilibrium mix of an intransitive roster
//   node design.mjs costfit <items.csv> [--cost col]   fit a cost curve; items above/below the curve
//   node design.mjs telemetry <events.jsonl|dir> [--targets t.json]   playtest logs: funnel, sessions, deaths, quits
//   node design.mjs comps [--genre g] [--pattern p] [--platform steam|mobile] [--id game] [query]   real-game precedents
//   node design.mjs market [--genre g] | market wishlists --wishlists N [--price usd]   Steam genre odds, wishlist maths
//   node design.mjs teach <teach.json> [--genre g]   onboarding: untaught/late/ungated, overload, early win+loss
//   node design.mjs flow <flow.json> [--genre g] [--reach r.json]   screens: orphans, dead ends, taps to core, Back
//   node design.mjs audit init [--dir audit] [--lang ru|en] | audit check [--dir audit] [--report f] [--genre g]
//                                                   whole-build audit: inventory + teach + flow + report tickets
//   node design.mjs watch --path <godot project> [--seconds 20] [--every 0.5] [--fps 30] [--from 0] [--window WxH]
//                   [--scene res://x.tscn] [--name label] [--keep] [--args "a b" | -- game args]   Movie Maker -> SHEET
//   node design.mjs copy [--path <project>] [--release] [--only tutorial,cutscene,code]   player-facing text style:
//                   telegraph fragments, instruction without a verb, dot-lists as prose, placeholders, repeats
//   node design.mjs blind init --frames <dir|glob> [--intent intent.json] [--out dir] | blind check --dir <dir>
//                   blind read: full phone frames + questions for a fresh agent; answers vs intent
//   node design.mjs device list|shot|tap|hold|swipe|key|text|install|launch|stop|clear|locale|record|frames|mark|logcat|gfx
//                   play an APK on a phone/emulator like a player, keep frames, recording and a timeline
//
// Common: --project <dir> (default cwd), --out <dir> (charts; default <project>/.godot/design_kit or ./.design),
//         --json (machine-readable result file), --browser <exe>
// Every line starts with "DESIGN"; the last one is "DESIGN RESULT PASS|WARN|FAIL". Charts: "DESIGN CHART <png>" - inspect with read_file.
// Exit: 0 pass/warn · 2 checks failed · 3 bad args · 5 setup
import { EXIT, DesignError, parseArgs, say } from './lib/util.mjs';

const COMMANDS = {
  doctor: './cmd/doctor.mjs', init: './cmd/init.mjs', lint: './cmd/lint.mjs', curve: './cmd/curve.mjs',
  sim: './cmd/sim.mjs', odds: './cmd/odds.mjs', pacing: './cmd/pacing.mjs', matrix: './cmd/matrix.mjs',
  costfit: './cmd/costfit.mjs', telemetry: './cmd/telemetry.mjs', comps: './cmd/comps.mjs', market: './cmd/market.mjs',
  teach: './cmd/teach.mjs', flow: './cmd/flow.mjs', audit: './cmd/audit.mjs', watch: './cmd/watch.mjs',
  copy: './cmd/copy.mjs', blind: './cmd/blind.mjs', device: './cmd/device.mjs',
};
const FLAGS = ['json', 'force', 'verbose', 'guarantee', 'dupe-protection', 'payoff', 'log', 'cumulative', 'all', 'no-chart', 'paid',
  'keep', 'release', 'clear'];

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'help' || cmd === '--help' || !COMMANDS[cmd]) {
  const src = (await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8');
  const head = src.split('\n').slice(1);
  say(head.slice(0, head.findIndex((l) => !l.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? EXIT.ARGS : EXIT.OK);
}
// Options a command reads, found by scanning its source for opt.x / opt['x-y'] (plus the shared ones), so a
// misspelt option (--step for --soft-step) stops with a hint instead of silently falling back to a default.
const GLOBAL_OPTS = ['out', 'project', 'json', 'verbose', 'no-chart', 'help', 'force'];
async function knownOptions(rel) {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
  const names = new Set(GLOBAL_OPTS);
  names.add('_');
  for (const m of src.matchAll(/\bopt\.([A-Za-z_]\w*)|\bopt\[['"]([\w-]+)['"]\]/g)) names.add(m[1] ?? m[2]);
  return names;
}
function closest(name, names) {
  const d = (a, b) => {
    const r = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prev = r[0]; r[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = r[j]; r[j] = Math.min(r[j] + 1, r[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return r[b.length];
  };
  const best = [...names].map((n) => [n, n.includes(name) || name.includes(n) ? 0 : d(name, n)]).sort((a, b) => a[1] - b[1])[0];
  return best && best[1] <= Math.max(2, name.length / 3) ? best[0] : null;
}

try {
  const opt = parseArgs(rest, FLAGS);
  const known = await knownOptions(COMMANDS[cmd]);
  const unknown = Object.keys(opt).filter((k) => k !== '_' && k !== '--' && !known.has(k));
  if (unknown.length) {
    const hint = unknown.map((k) => { const c = closest(k, known); return `--${k}${c ? ` (did you mean --${c}?)` : ''}`; }).join(', ');
    throw new DesignError(EXIT.ARGS, `unknown option ${hint} for "${cmd}"; it reads: ${[...known].filter((k) => k !== '_' && !GLOBAL_OPTS.includes(k)).sort().map((k) => '--' + k).join(' ')}`);
  }
  const mod = await import(COMMANDS[cmd]);
  const code = await mod.run(opt);
  process.exit(code ?? EXIT.OK);
} catch (e) {
  if (e instanceof DesignError) { say(`DESIGN ERROR ${e.message}`); say('DESIGN RESULT FAIL error'); process.exit(e.code); }
  say(`DESIGN ERROR ${process.argv.includes('--verbose') ? e.stack : e.message}`);
  say('DESIGN RESULT FAIL error');
  process.exit(EXIT.ARGS);
}
