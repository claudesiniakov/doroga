// budget-rules.mjs - the feel corridor of 8 profitable games (references/feel-budget.md §1a) as checks over a
// JuiceFrameLog and juice_config.tres. Each function takes the parsed log / config and a `check(level, id, msg)`.
// Evidence: 0 camera shake and 0 hitstop on routine hits in 8/8 first sessions; any shake <= 0.5 s, decaying, rare
// (cooldown >= 3 s); hit flash = 1 white frame + fade <= 0.45 s; big reward: 1.5-2.5 s to the last arrival, counter
// changes on arrival (3/4), the next popup/line waits for the landing (6/8).
import { fmt } from './util.mjs';

export const FEEL = { shakeMaxS: 0.5, cooldownS: 3, flashMinS: 0.1, flashMaxS: 0.45, flyMinS: 1.5, flyMaxS: 2.5, silentS: 3 };

/** presets = {name: {trauma, hitstop_frames, flash_duration}} from the juice_config.tres text. */
export function parsePresets(txt) {
  const m = /^presets\s*=\s*\{(.*)\}\s*$/m.exec(txt);
  if (!m) return null;
  const out = {};
  for (const p of m[1].matchAll(/"(\w+)":\s*\{([^}]*)\}/g)) {
    const num = (k) => { const v = new RegExp(`"${k}":\\s*([-\\d.]+)`).exec(p[2]); return v ? Number(v[1]) : 0; };
    out[p[1]] = { trauma: num('trauma'), hitstop_frames: num('hitstop_frames'), flash_duration: num('flash_duration') };
  }
  return out;
}

/** Static: routine presets carry no shake and no hitstop; a heavy shake ends within 0.5 s; flashes 0.1-0.45 s. */
export function checkPresets(presets, decay, routine, check) {
  if (!presets) return check('WARN', 'presets', 'no presets in juice_config.tres');
  const loud = routine.filter((n) => presets[n] && (presets[n].trauma > 0 || presets[n].hitstop_frames > 0));
  check(loud.length ? 'FAIL' : 'PASS', 'presets', loud.length
    ? `routine preset(s) ${loud.map((n) => `${n} (trauma ${presets[n].trauma}, hitstop ${presets[n].hitstop_frames})`).join(', ')}: 0 shake and 0 hitstop on routine hits in 8/8 hits`
    : `routine presets (${routine.join(', ')}) shake 0, hitstop 0`);
  const long = Object.entries(presets).filter(([, p]) => p.trauma / Math.max(decay, 0.01) > FEEL.shakeMaxS + 1e-6);
  if (long.length) check('FAIL', 'presets.length', `${long.map(([n, p]) => `${n} ${fmt(p.trauma / decay, 2)} s`).join(', ')}: a shake ends within ${FEEL.shakeMaxS} s (trauma / shake_decay)`);
  const odd = Object.entries(presets).filter(([, p]) => p.flash_duration > 0 && (p.flash_duration < FEEL.flashMinS || p.flash_duration > FEEL.flashMaxS));
  if (odd.length) check('WARN', 'presets.flash', `${odd.map(([n, p]) => `${n} ${p.flash_duration} s`).join(', ')}: hit flash 1 white frame + fade, ${FEEL.flashMinS}-${FEEL.flashMaxS} s (PoK 0.42, LA 0.23, KS 0.10-0.12)`);
}

const routineIn = (f, routine) => Object.entries(f.hp ?? {}).some(([k, n]) => n > 0 && routine.includes(k));
const heavyIn = (f, routine) => Object.entries(f.hp ?? {}).some(([k, n]) => n > 0 && !routine.includes(k));

/** Log: no shake add and no hitstop start on a frame whose only hits are routine ones (needs hp rows, 0.3.0). */
export function checkRoutineHits(frames, routine, check) {
  const hitFrames = frames.filter((f) => f.hp);
  if (!hitFrames.length) return check('WARN', 'routine_shake', 'no hit rows (hp) in the log: Juice.hit logs them since 0.3.0; routine shake/hitstop not checked');
  const routineOnly = frames.map((f, i) => [f, i]).filter(([f]) => routineIn(f, routine) && !heavyIn(f, routine));
  const shook = routineOnly.filter(([f]) => (f.sa ?? 0) > 0);
  const froze = routineOnly.filter(([f, i]) => f.hs && !(frames[i - 1]?.hs));
  const n = routineOnly.length;
  check(shook.length ? 'FAIL' : 'PASS', 'routine_shake', `${shook.length} of ${n} routine-hit frames add shake (8/8 hits: 0)`);
  check(froze.length ? 'FAIL' : 'PASS', 'routine_hitstop', `${froze.length} of ${n} routine-hit frames start a hitstop (8/8 hits: 0)`);
}

/** Log: shake episodes (trauma > 0) each <= 0.5 s and starting >= 3 s apart. */
export function checkEpisodes(frames, check) {
  const eps = [];
  let cur = null;
  for (const f of frames) {
    if ((f.tr ?? 0) > 0.001) { if (!cur) cur = { t0: f.t, t1: f.t }; else cur.t1 = f.t; } else if (cur) { eps.push(cur); cur = null; }
  }
  if (cur) eps.push(cur);
  const frame = frames.length > 1 ? (frames.at(-1).t - frames[0].t) / (frames.length - 1) : 0.033;
  const long = eps.filter((e) => e.t1 - e.t0 > FEEL.shakeMaxS + frame * 1.5);
  check(long.length ? 'FAIL' : 'PASS', 'episode', eps.length ? `${eps.length} shake(s), longest ${fmt(Math.max(...eps.map((e) => e.t1 - e.t0)), 2)} s (<= ${FEEL.shakeMaxS} s, decaying to 0)` : 'no shake');
  const close = eps.slice(1).filter((e, i) => e.t0 - eps[i].t0 < FEEL.cooldownS);
  check(close.length ? 'FAIL' : 'PASS', 'cooldown', close.length ? `${close.length} shake(s) start < ${FEEL.cooldownS} s after the previous one (rare big events only)` : `shakes >= ${FEEL.cooldownS} s apart`);
}

/** Marks: reward_start[:big], reward_arrive, counter, popup / line. */
export function checkRewards(marks, check) {
  const flows = [];
  for (const m of marks) {
    const k = String(m.mark);
    if (k.startsWith('reward_start')) flows.push({ t: m.t, big: k.endsWith(':big'), arrive: [], counter: [], next: [] });
    else if (flows.length && k === 'reward_arrive') flows.at(-1).arrive.push(m.t);
    else if (flows.length && k === 'counter') flows.at(-1).counter.push(m.t);
    else if (flows.length && (k === 'popup' || k.startsWith('line'))) flows.at(-1).next.push(m.t);
  }
  checkSilentCounters(marks, check);
  if (!flows.length) return;
  const early = flows.filter((f) => f.arrive.length && f.counter.some((t) => t < f.arrive[0] - 0.02));
  check(early.length ? 'FAIL' : 'PASS', 'reward_counter', `${early.length} of ${flows.length} reward(s) change the counter before the first icon lands (TS, KS, IC: on arrival)`);
  const rushed = flows.filter((f) => f.arrive.length && f.next.some((t) => t > f.t && t < f.arrive.at(-1)));
  check(rushed.length ? 'FAIL' : 'PASS', 'reward_wait', `${rushed.length} of ${flows.length} reward(s) open the next popup/line before the last icon lands`);
  const off = flows.filter((f) => f.big && f.arrive.length && (f.arrive.at(-1) - f.t < FEEL.flyMinS || f.arrive.at(-1) - f.t > FEEL.flyMaxS));
  if (flows.some((f) => f.big)) check(off.length ? 'WARN' : 'PASS', 'reward_fly', `big reward to last arrival ${flows.filter((f) => f.big && f.arrive.length).map((f) => fmt(f.arrive.at(-1) - f.t, 2) + ' s').join(', ')} (corridor ${FEEL.flyMinS}-${FEEL.flyMaxS} s, median 1.75)`);
}

function checkSilentCounters(marks, check) {
  const starts = marks.filter((m) => String(m.mark).startsWith('reward_start')).map((m) => m.t);
  const counters = marks.filter((m) => m.mark === 'counter');
  if (!counters.length) return;
  const silent = counters.filter((c) => !starts.some((t) => t <= c.t && c.t - t <= FEEL.silentS));
  check(silent.length ? 'WARN' : 'PASS', 'counter_silent', `${silent.length} of ${counters.length} counter change(s) with no reward flight in the ${FEEL.silentS} s before (a number never jumps without icons, IC)`);
}
