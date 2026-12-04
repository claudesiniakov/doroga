// budget: is the juice of REAL play within a feel budget? From a JuiceFrameLog of a real fight (not juice-test's
// single isolated shake) and the project's juice_config.tres.
//   fx budget <frames.jsonl> [--cap 30] [--exponent 2] [--max-share 0.15] [--max-shakes 12] [--post] [--json f]
//             [--routine light,medium]
// Why: every hit shook the camera, swarm enemies stacked trauma faster than it decayed, 16 Hz noise at 30 fps
// jumped randomly, a 3° roll re-quantized an ASCII image, and "2 frames at 60" hitstop froze one whole frame at the
// 30 fps cap - the owner: "it stutters, shakes, lags". Top-grossing games shake on heavy events only, hitstop 0 on
// routine hits (references/feel-budget.md). Checks:
//   share    time with visible shake (trauma^exp > 0.05) <= --max-share of the log (fights only if marks
//            fight_start/fight_end exist)
//   rate     shake adds per minute <= --max-shakes (heavy events only)
//   stacking no frame with >= 3 trauma adds (one add per action, not per enemy struck)
//   hitstop  every hitstop run >= 2 frames at the cap (1 frame reads as a dropped frame)
//   noise    shake_frequency <= cap / 4 (above it, samples are unrelated: random jumps)
//   roll     shake_max_roll_deg = 0 for post-process looks (--post: ASCII, pixel, dither)
// 0.3.0, the corridor of 8 profitable games (lib/budget-rules.mjs, references/feel-budget.md §1a):
//   presets         routine presets (--routine, default light,medium): trauma 0 and hitstop 0; any preset's shake
//                   (trauma / shake_decay) <= 0.5 s; flash_duration 0.1-0.45 s (WARN)
//   routine_shake / routine_hitstop   no shake add / hitstop start on frames whose hits are all routine (hp rows)
//   episode         every shake (trauma > 0) ends within 0.5 s;  cooldown  shakes start >= 3 s apart
//   reward_counter / reward_wait / reward_fly / counter_silent   marks reward_start[:big], reward_arrive, counter,
//                   popup, line: counter on arrival, next popup after the last landing, big fly 1.5-2.5 s (WARN)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { line, EXIT, writeJson, num, fmt, posix } from '../lib/util.mjs';
import { readFrameLog, capOf } from '../lib/framelog.mjs';
import { parsePresets, checkPresets, checkRoutineHits, checkEpisodes, checkRewards } from '../lib/budget-rules.mjs';

function juiceConfig(project) {
  const cands = [join(project, 'vfx', 'juice_config.tres'), join(project, 'juice_config.tres')];
  const f = cands.find(existsSync);
  if (!f) return null;
  const txt = readFileSync(f, 'utf8');
  const val = (k, d) => { const m = txt.match(new RegExp(`^${k}\\s*=\\s*([-\\d.]+)`, 'm')); return m ? Number(m[1]) : d; };
  return { file: f, freq: val('shake_frequency', 16), roll: val('shake_max_roll_deg', 3), exp: val('shake_exponent', 2), decay: val('shake_decay', 1.5), presets: parsePresets(txt) };
}

function fightFrames(frames, marks) {
  const spans = [];
  let start = null;
  for (const m of marks) {
    if (m.mark === 'fight_start') start = m.t;
    else if (m.mark === 'fight_end' && start !== null) { spans.push([start, m.t]); start = null; }
  }
  if (!spans.length) return { frames, scope: 'whole log' };
  return { frames: frames.filter((f) => spans.some(([a, b]) => f.t >= a && f.t <= b)), scope: `${spans.length} fight(s)` };
}

/** The 0.2.0 checks: share, rate, stacking, one-frame hitstops. */
function checkShake(fr, frames, seconds, cap, exp, scope, opt, check) {
  const share = fr.filter((f) => (f.tr ?? 0) ** exp > 0.05).length / Math.max(1, fr.length);
  const maxShare = num(opt['max-share'], 0.15);
  check(share <= maxShare ? 'PASS' : 'FAIL', 'share', `visible shake ${fmt(share * 100, 1)}% of ${scope} (<= ${fmt(maxShare * 100, 0)}%)`);
  const rate = frames.reduce((a, f) => a + (f.sa ?? 0), 0) / (seconds / 60);
  check(rate <= num(opt['max-shakes'], 12) ? 'PASS' : 'FAIL', 'rate', `${fmt(rate, 1)} shake adds/min (<= ${num(opt['max-shakes'], 12)}: heavy events only)`);
  const stacked = frames.filter((f) => (f.sa ?? 0) >= 3);
  check(stacked.length ? 'FAIL' : 'PASS', 'stacking', stacked.length ? `${stacked.length} frame(s) with >= 3 adds (max ${Math.max(...stacked.map((f) => f.sa))}): one add per action, not per enemy` : 'one add per frame at most');
  const runs = [];
  let n = 0;
  for (const f of frames) { if (f.hs) n++; else if (n) { runs.push(n); n = 0; } }
  const short = runs.filter((r) => r < 2).length;
  check(short ? 'FAIL' : 'PASS', 'hitstop', runs.length ? `${runs.length} hitstop(s), ${short} of 1 frame at ${cap} fps (reads as a dropped frame); ${fmt(runs.length / (seconds / 60), 1)}/min` : 'no hitstop');
  return { shake_share: share, shake_adds_per_min: rate, stacked_frames: stacked.length, hitstops: runs.length, one_frame_hitstops: short };
}

function checkConfig(cfg, cap, routine, opt, check) {
  if (!cfg) return check('WARN', 'config', 'no vfx/juice_config.tres: noise, roll and presets not checked');
  check(cfg.freq <= cap / 4 ? 'PASS' : 'FAIL', 'noise', `shake_frequency ${cfg.freq} Hz vs ${cap} fps cap (<= ${cap / 4}): above it every frame jumps to an unrelated offset`);
  check(!opt.post || cfg.roll === 0 ? 'PASS' : 'FAIL', 'roll', `shake_max_roll_deg ${cfg.roll}${opt.post ? ' with a post-process look (re-quantizes the whole image)' : ''}`);
  checkPresets(cfg.presets, cfg.decay, routine, check);
}

export async function run(opt) {
  const { meta, frames, marks, seconds } = readFrameLog(String(opt._?.[0] ?? opt.log ?? ''), { skip: num(opt.skip, 0) });
  const cap = capOf(opt, meta, frames);
  const cfg = juiceConfig(String(opt.project ?? process.cwd()));
  const { frames: fr, scope } = fightFrames(frames, marks);
  const routine = String(opt.routine ?? 'light,medium').split(',').map((x) => x.trim()).filter(Boolean);
  let fail = 0;
  let warn = 0;
  const check = (lv, id, msg) => { line('CHECK', `${lv} ${id}: ${msg}`); if (lv === 'FAIL') fail++; if (lv === 'WARN') warn++; };
  const res = { cap, scope, routine, ...checkShake(fr, frames, seconds, cap, num(opt.exponent, cfg?.exp ?? 2), scope, opt, check), config: cfg };
  checkConfig(cfg, cap, routine, opt, check);
  checkRoutineHits(fr, routine, check);
  checkEpisodes(fr, check);
  checkRewards(marks, check);
  const out = opt.json === true ? opt._?.[1] : opt.json; // json is a boolean flag: the path is the 2nd positional
  if (out) { writeJson(String(out), res); line('JSON', posix(String(out))); }
  line('RESULT', `${fail ? 'FAIL' : warn ? 'WARN' : 'PASS'} budget: shake ${fmt(res.shake_share * 100, 1)}% of ${scope}, ${fmt(res.shake_adds_per_min, 1)} adds/min, ${res.hitstops} hitstops (${res.one_frame_hitstops} one-frame)`);
  return fail ? EXIT.CHECKS : EXIT.OK;
}
