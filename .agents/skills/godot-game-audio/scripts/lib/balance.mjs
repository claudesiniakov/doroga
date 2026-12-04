// Category balance of the sound bank "as played" (references/loudness.md §8): what the reward stinger, the UI
// tap, the ambience bed, dialogue ticks, voice and music sound like next to each other. Thresholds come from
// the file loudness of 8 profitable mobile games (5 with LUFS data): reward >= loudest UI tap + 4 LU (5/5),
// ambience the quietest layer and >= 5 LU under the tap (3/3), dialogue/typing ticks >= 3 LU under the tap
// (3/3, WARN), recorded voice >= music + 3 LU (2/2, WARN).
// Level as played = event level in its category measure + event gain + the event bus's default volume:
//   - Godot dump of the built bank (measured_lufs + volume_db) when audit ran the engine;
//   - gain_db "auto": the category target (the bank lands it there);
//   - fixed gain_db: WAV variations measured here in Node (mean) + gain; Ogg/MP3 without the engine = unknown.
import { existsSync, readFileSync } from 'node:fs';
import { targetFor, resToAbs } from './project.mjs';
import { readWav } from './wav.mjs';
import { measureLoudness, levelFor } from './loudness.mjs';
import { fmtDb } from './util.mjs';

const REWARD = new Set(['reward', 'levelup', 'rankup', 'win', 'victory', 'quest', 'unlock', 'chest', 'claim', 'jingle',
  'fanfare', 'prize', 'loot', 'achievement', 'stinger', 'complete', 'success']);
const TICK = new Set(['typing', 'type', 'typewriter', 'tick', 'bubble', 'dialog', 'dialogue', 'letter', 'talk', 'chatter', 'babble', 'text']);
const tokens = (id) => String(id).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const r1 = (v) => Math.round(v * 10) / 10 + 0; // + 0: no "-0.0"
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };

/** reward | tap | tick | voice | music | ambience | sfx: event.role wins, else category + id words. */
export function roleOf(id, e) {
  if (e.role) return e.role;
  const cat = e.category ?? 'sfx';
  const t = tokens(id);
  const has = (w) => t.includes(w);
  if (cat === 'ambience' || cat === 'music') return cat;
  if (cat === 'tick' || (['ui', 'voice', 'sfx'].includes(cat) && t.some((w) => TICK.has(w)))) return 'tick';
  if (cat === 'voice') return 'voice';
  if (cat === 'stinger' || t.some((w) => REWARD.has(w)) || (has('level') && has('up')) || (has('rank') && has('up'))) return 'reward';
  return cat === 'ui' ? 'tap' : 'sfx';
}

/** Default volume_db per bus name from the layout text (bus/N/volume_db = x). */
export function busVolumes(root, layoutRes) {
  const f = resToAbs(root, layoutRes);
  if (!existsSync(f)) return {};
  const text = readFileSync(f, 'utf8');
  const names = { 0: 'Master' };
  for (const m of text.matchAll(/^bus\/(\d+)\/name = &?"([^"]+)"/gm)) names[m[1]] = m[2];
  const out = {};
  for (const m of text.matchAll(/^bus\/(\d+)\/volume_db = (-?[\d.e+-]+)/gm)) if (names[m[1]]) out[names[m[1]]] = Number(m[2]);
  return out;
}

function measuredMean(root, variations, measure) {
  const lv = [];
  for (const v of variations ?? []) {
    const f = resToAbs(root, v);
    if (!/\.wav$/i.test(f) || !existsSync(f)) return null;
    try { lv.push(levelFor(measureLoudness(readWav(f), { truePeak: false, lra: false }), measure)); } catch { return null; }
  }
  const ok = lv.filter(Number.isFinite);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
}

/** { level, how } for one event, or level null when it cannot be known without the engine. */
export function playedLevel(ctx, id, e) {
  const t = targetFor(ctx.profile, e.category ?? 'sfx');
  const bus = ctx.buses[e.bus ?? t.bus] ?? 0;
  const dumped = ctx.dumped?.get(id);
  if (dumped && Number.isFinite(dumped.measured_lufs)) return { level: dumped.measured_lufs + dumped.volume_db + bus, how: 'built bank' };
  if (e.gain_db === undefined || e.gain_db === 'auto') return { level: t.lufs + bus, how: 'auto gain = target' };
  const m = measuredMean(ctx.root, e.variations, t.measure);
  return m === null ? { level: null, how: 'fixed gain, not WAV: run audit without --no-godot' } : { level: m + Number(e.gain_db) + bus, how: 'measured + fixed gain' };
}

/** Levels grouped by role: { role: [{ id, level, how }] } (unknown levels listed under .unknown). */
export function roleLevels(ctx, events) {
  const out = { unknown: [] };
  for (const [id, e] of Object.entries(events)) {
    const p = playedLevel(ctx, id, e);
    if (p.level === null) { out.unknown.push(id); continue; }
    (out[roleOf(id, e)] ??= []).push({ id, level: p.level, how: p.how });
  }
  return out;
}

const top = (list) => list.reduce((a, b) => (b.level > a.level ? b : a));
const lbl = (x) => `"${x.id}" ${fmtDb(x.level)} LUFS (${x.how})`;

function rewardOverUi(r, checks) {
  if (!r.reward?.length || !r.tap?.length) return;
  const rw = top(r.reward), tap = top(r.tap), d = r1(rw.level - tap.level);
  const msg = `loudest reward ${lbl(rw)} vs loudest UI tap ${lbl(tap)}: ${fmtDb(d)} LU (need >= +4; hits +4…+15, median +7, 5/5)`;
  if (d >= 4) checks.pass('reward_over_ui', msg);
  else checks.fail('reward_over_ui', `${msg}: the reward does not stand out from a button click - raise the stinger or lower the taps`);
}

function ambienceQuietest(r, checks) {
  if (!r.ambience?.length) return;
  const amb = top(r.ambience);
  const bad = [];
  if (r.tap?.length) {
    const tap = top(r.tap);
    if (amb.level > tap.level - 5) bad.push(`only ${fmtDb(tap.level - amb.level)} LU under the UI tap ${lbl(tap)} (need >= 5; hits 6.9–7+, 3/3)`);
  }
  for (const role of ['sfx', 'tap', 'reward', 'voice', 'music']) {
    if (!r[role]?.length) continue;
    const m = median(r[role].map((x) => x.level));
    if (amb.level >= m) bad.push(`not under ${role} (median ${fmtDb(m)} LUFS)`);
  }
  const head = `loudest ambience ${lbl(amb)}`;
  if (bad.length) checks.fail('ambience_quietest', `${head}: ${bad.join('; ')} - ambience is the quietest layer in every hit with data`);
  else checks.pass('ambience_quietest', `${head}: the quietest layer${r.tap?.length ? `, ${fmtDb(top(r.tap).level - amb.level)} LU under the UI tap` : ''}`);
}

function dialogueTicks(r, checks) {
  if (!r.tick?.length || !r.tap?.length) return;
  const tk = top(r.tick), tap = top(r.tap), d = r1(tap.level - tk.level);
  const msg = `loudest dialogue/typing tick ${lbl(tk)} is ${fmtDb(d)} LU under the UI tap ${lbl(tap)} (hits 3.0–3.4+ under, files <= -31 LUFS, 3/3)`;
  if (d >= 3) checks.pass('dialogue_ticks', msg);
  else checks.warn('dialogue_ticks', `${msg}: a tick per letter at tap level tires the ear - category "tick" or a lower gain_db`);
}

function voOverMusic(r, checks) {
  if (!r.voice?.length || !r.music?.length) return;
  const vo = median(r.voice.map((x) => x.level)), mu = median(r.music.map((x) => x.level)), d = r1(vo - mu);
  const msg = `voice median ${fmtDb(vo)} vs music median ${fmtDb(mu)} LUFS: ${fmtDb(d)} LU (need >= +3; KS +4, BB +7)`;
  if (d >= 3) checks.pass('vo_over_music', msg);
  else checks.warn('vo_over_music', `${msg}: lines get lost under the music (ducking helps only while the voice plays)`);
}

/** All balance checks on the bank spec. ctx: { root, profile, buses, dumped: Map|null }. */
export function balanceChecks(ctx, events, checks) {
  const r = roleLevels(ctx, events);
  if (r.unknown.length) checks.note('balance', `level unknown without the engine for ${r.unknown.join(', ')} (fixed gain on a non-WAV file)`);
  rewardOverUi(r, checks);
  ambienceQuietest(r, checks);
  dialogueTicks(r, checks);
  voOverMusic(r, checks);
  return r;
}
