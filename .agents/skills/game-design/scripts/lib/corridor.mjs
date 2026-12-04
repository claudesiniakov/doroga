// corridor.mjs - "first session like a player, side by side with the references' corridors": a metrics.json of OUR
// first run (references/device-study.md §5 schema) against the measured first 30 minutes of 8 top-grossing games
// (data/reference-games/*.json). Each metric has a limit from SYNTHESIS (the rule id), the references' range and how
// many of them sit inside the limit (k/n, computed here from the data), and a level: FAIL where the references agree,
// WARN where they do not (references/audit.md §3.0, ftue-timelines.md).
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_DIR, readJson } from './util.mjs';

const REF_DIR = join(SKILL_DIR, 'data', 'reference-games');
const pick = (o, path) => path.split('.').reduce((v, k) => (v === undefined || v === null ? undefined : v[k]), o);
const numOf = (v) => (Array.isArray(v) ? (v.length ? Math.max(...v.map(Number)) : undefined)
  : typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The first path that holds a number (an array counts as its max). `a-b` paths subtract two lookups. */
function first(o, paths) {
  for (const p of paths) {
    const [a, b] = p.split(' - ');
    const x = numOf(pick(o, a));
    if (x === undefined) continue;
    if (!b) return { v: x, from: p };
    const y = first(o, b.split('|'));
    if (y) return { v: x - y.v, from: `${a} - ${y.from}` };
  }
  return null;
}

const CORE = 'ftue.first_core_action_s|ftue.first_gated_action_s|ftue.first_fight_s';
const FRAME = 'ftue.first_game_frame_net_s|ftue.first_game_frame_s';
// ours: canonical path first, then the paths of the research metrics.json layout (ours/metrics.json).
export const CORRIDOR = [
  { id: 'first_game_frame', ref: 'ftue.first_game_frame_net_s',
    ours: ['ftue.first_game_frame_net_s', 'ftue.first_game_frame_s'],
    max: 20, level: 'FAIL', rule: 'A1 game frame <= 20 s, no title/menu/name screens first' },
  { id: 'core_action', ref: 'ftue.core_after_first_frame_s', ours: ['ftue.core_after_first_frame_s',
    `ftue.first_core_action_s - ${FRAME}`, `ftue.first_gated_action_s - ${FRAME}`, `ftue.first_fight_s - ${FRAME}`],
    max: 75, level: 'FAIL', rule: 'A2 first core action <= 75 s after the first game frame (median 54 s)' },
  { id: 'first_reward', ref: 'ftue.reward_after_core_s',
    ours: ['ftue.reward_after_core_s', `ftue.first_reward_s - ${CORE}`],
    max: 60, level: 'FAIL', rule: 'A3 first reward <= 60 s after the first core action (median 8 s)' },
  { id: 'words_before_action', ref: 'ftue.max_words_line_before_action', ours: ['ftue.max_words_line_before_action',
    'cutscenes_dialogues.prologue.words_per_line'], max: 15, level: 'FAIL',
    rule: 'A5 no line > 15 words before the first action' },
  { id: 'hud_first_frame', ref: 'ftue.hud_elements_first_frame', ours: ['ftue.hud_elements_first_frame',
    'ui.hud_elements_first_frame'], max: 7, level: 'WARN', rule: 'A7/B8 <= 7 HUD elements on the first game frame' },
  { id: 'first_choice', ref: 'ftue.first_choice_s', ours: ['ftue.first_choice_s'], min: 60, level: 'FAIL',
    rule: 'H2 the first two-way choice comes after the player met what it weighs' },
  { id: 'instruction_words_median', ref: 'texts.instruction_words_median', ours: ['texts.instruction_words_median',
    'ftue.words_per_line_median'], max: 9, level: 'FAIL', rule: 'D1 instruction lines median <= 9 words' },
  { id: 'instruction_words_max', ref: 'texts.instruction_words_max', ours: ['texts.instruction_words_max',
    'ftue.words_per_line_max'], max: 15, level: 'WARN', rule: 'D1 instruction lines max <= 15 words (6/8)' },
  { id: 'feeling', ref: 'texts.feeling_share', ours: ['texts.feeling_share'], min: 0.10, level: 'FAIL',
    rule: 'writing.md §8 share of lines with any feeling (design copy flat_voice)' },
  { id: 'template', ref: 'texts.template_share', ours: ['texts.template_share'], max: 0.15, level: 'FAIL',
    rule: 'writing.md §8 share of «X, и Y» lines (design copy template_share)' },
  { id: 'narrator', ref: 'texts.narrator_lines', ours: ['texts.narrator_lines'], max: 2, level: 'FAIL',
    rule: 'C/E narrator lines in the first session <= 2' },
  { id: 'face', ref: 'voice.share_lines_with_face', ours: ['voice.share_lines_with_face',
    'ftue.share_speaking_character_with_portrait'], minFromRefs: 'voice.teacher_is_character', level: 'WARN',
    rule: 'C1 teaching lines with a face, at least the lowest reference that teaches with a character' },
  { id: 'portrait', ref: 'voice.portrait_width_pct', ours: ['voice.portrait_width_pct'], min: 40, level: 'WARN',
    rule: 'C6 speaker bust 40-65 % of the width in portrait games with a dialogue box' },
  { id: 'typewriter', ref: 'voice.typewriter_cps', ours: ['voice.typewriter_cps'], min: 19, level: 'FAIL',
    rule: 'C3 typewriter >= 19 chars/s measured' },
  { id: 'dim_world', ref: 'tutorial.dim_world', ours: ['tutorial.dim_world', 'tutorial_layer.dim_alpha_world_steps',
    'tutorial_layer.dim_alpha_gated_run_steps'], max: 0.31, level: 'FAIL',
    rule: 'B4/L8 no dim over world targets (6/8); a dark game at most 0.31;'
      + ' a board of look-alike cells is the exception' },
  { id: 'dim_modal', ref: 'tutorial.dim_modal', ours: ['tutorial.dim_modal', 'tutorial_layer.dim_alpha_modal'],
    min: 0.39, max: 0.90, level: 'WARN', rule: 'B5 modal dim alpha 0.39-0.90 (median 0.76)' },
  { id: 'pointer_size', ref: 'tutorial.pointer_vs_target', ours: ['tutorial.pointer_vs_target',
    'tutorial_layer.hand_vs_target'], min: 0.9, level: 'FAIL', rule: 'B3 pointer >= 0.9x the target height' },
  { id: 'blocking_talk', ref: 'pacing.blocking_talk_share_first_10min',
    ours: ['pacing.blocking_talk_share_first_10min'],
    max: 0.15, level: 'WARN', rule: 'I2 blocking talk <= 15 % of the first 10 min' },
  { id: 'ads', ref: 'ftue.ads_offers_first_15min', ours: ['ftue.ads_offers_first_15min', 'session.ads_seen'], max: 0,
    level: 'FAIL', rule: 'I5 0 ads and unsolicited paid offers in the first 15 min' },
  { id: 'forced_defeat', ref: 'ftue.forced_defeats_first_15min', ours: ['ftue.forced_defeats_first_15min'], max: 0,
    level: 'WARN',
    rule: 'H4 no forced defeat in 15 min (7/8; a scripted loss that costs nothing and pays the same is OK)' },
  { id: 'intro', ref: 'cutscenes.intro_s', ours: ['cutscenes.intro_s', 'cutscenes_dialogues.prologue.length_s'],
    max: 70,
    level: 'FAIL', rule: 'E2 intro <= 70 s' },
  { id: 'scene_length', ref: 'cutscenes.non_intro_median_s', ours: ['cutscenes.non_intro_median_s'], max: 20,
    level: 'WARN', rule: 'E2 non-intro scenes median <= 20 s' },
  { id: 'shake', ref: 'feel.shake_first_session', ours: ['feel.shake_first_session'], max: 0, level: 'FAIL',
    rule: 'F1 0 camera shake in routine first-session play' },
  { id: 'hitstop', ref: 'feel.hitstop_frames', ours: ['feel.hitstop_frames'], max: 0, level: 'FAIL',
    rule: 'F2 0 hitstop on routine hits' },
  { id: 'window_open', ref: 'feel.window_open_s', ours: ['feel.window_open_s'], min: 0.15, max: 0.5, level: 'WARN',
    rule: 'F6 window open 0.15-0.45 s (median 0.25)' },
  { id: 'main_cta', ref: 'ui.main_cta_pt', ours: ['ui.main_cta_pt'], min: 36, level: 'FAIL',
    rule: 'G1 main CTA >= 36 pt' },
  { id: 'body_cap', ref: 'ui.body_cap_pt', ours: ['ui.body_cap_pt', 'ui.body_text.cap_height_pt'], min: 9,
    level: 'FAIL', rule: 'G2 body cap height >= 9 pt' },
  { id: 'x_height', ref: 'ui.x_height_pt', ours: ['ui.x_height_pt', 'ui.body_text.x_height_pt'], min: 7.5,
    level: 'FAIL', rule: 'G2 body x-height >= 7.5 pt' },
  { id: 'smallest_text', ref: 'ui.smallest_pt', ours: ['ui.smallest_pt', 'ui.smallest_text_pt'], min: 6.9,
    level: 'WARN', rule: 'G2 nothing below 6.9 pt (4/6)' },
];

/** All reference games: [{pkg, short, ...numbers}]. */
export function loadReferences(dir = REF_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(join(dir, f)));
}

const inside = (v, lim) => (lim.min === undefined || v >= lim.min) && (lim.max === undefined || v <= lim.max);

function limits(m, refs) {
  if (!m.minFromRefs) return { min: m.min, max: m.max };
  const vals = refs.filter((r) => pick(r, m.minFromRefs) === 1).map((r) => numOf(pick(r, m.ref)))
    .filter((x) => x !== undefined);
  return { min: vals.length ? Math.min(...vals) : undefined, max: m.max };
}

function refSummary(m, refs, lim) {
  const vals = refs.map((r) => ({ g: r.short, v: numOf(pick(r, m.ref)) })).filter((x) => x.v !== undefined);
  if (!vals.length) return { text: 'no reference evidence', n: 0 };
  const sorted = vals.map((x) => x.v).sort((a, b) => a - b);
  const k = vals.filter((x) => inside(x.v, lim)).length;
  const out = vals.filter((x) => !inside(x.v, lim)).map((x) => `${x.g} ${x.v}`);
  const med = sorted[Math.floor(sorted.length / 2)];
  return { n: vals.length, text: `refs ${sorted[0]}-${sorted[sorted.length - 1]} (median ${med};`
    + ` ${k}/${vals.length} inside${out.length ? `; outside: ${out.join(', ')}` : ''})` };
}

// E1 (8/8): no cutscene for a reward, level-up, unlock, first build or victory; a <= 2.5 s banner instead.
const REWARDISH = /reward|level.?up|unlock|victory|first build|награда|победа/i;
const STORY = /reveal|premise|threat|loss|death|new character|intro/i;
function rewardCutscenes(ours) {
  const list = Array.isArray(ours.cutscenes?.list) ? ours.cutscenes.list
    : Object.entries(ours.cutscenes_dialogues ?? {}).filter(([, v]) => v && typeof v === 'object')
      .map(([id, v]) => ({ id, purpose: v.purpose, length_s: v.length_s ?? v.length_s_spec ?? v.length_s_series }));
  return list.filter((c) => REWARDISH.test(String(c.purpose ?? '')) && !STORY.test(String(c.purpose ?? ''))
    && Number(c.length_s) > 2.5);
}

/**
 * Our metrics vs the reference corridors. add(level, id, msg). Returns {checked, outside}.
 */
export function checkCorridor(ours, add, refs = loadReferences()) {
  let checked = 0, outside = 0;
  for (const m of CORRIDOR) {
    const got = first(ours, m.ours);
    const lim = limits(m, refs);
    const rs = refSummary(m, refs, lim);
    if (!got) continue;
    checked++;
    const bound = [lim.min !== undefined ? `>= ${lim.min}` : '', lim.max !== undefined ? `<= ${lim.max}` : '']
      .filter(Boolean).join(' and ');
    const ok = inside(got.v, lim);
    if (!ok) outside++;
    const msg = `ours ${+got.v.toFixed(3)} (${got.from}) vs limit ${bound}; ${rs.text}; ${m.rule}`;
    add(ok ? 'PASS' : m.level, m.id, msg);
  }
  for (const c of rewardCutscenes(ours)) {
    checked++;
    outside++;
    add('FAIL', 'reward_cutscene', `${c.id ?? 'a cutscene'} (${c.purpose}, ${c.length_s} s): no cutscene for a reward,`
      + ' level-up, unlock, first build or victory in 8/8 references; a <= 2.5 s banner or card instead (E1)');
  }
  return { checked, outside };
}
