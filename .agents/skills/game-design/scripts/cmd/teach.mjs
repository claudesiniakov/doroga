// teach: checks a teach map (what the player must know + how each thing is taught) the way a lead designer
// reviews onboarding: every critical mechanic taught before it is first needed, one new thing per lesson,
// gated lessons for critical inputs (the game waits until the player does it), feedback and retry, short text,
// an early scripted win, an early SAFE loss and a first real choice.
// Schema (shared with godot-tutorial `tutorial init`, keep it stable): templates/models/teach.example.json.
// Limits: the file's "limits", else the genre preset's "onboarding" block, else TEACH_DEFAULTS.
import { existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { renderCharts } from '../lib/chart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, parseTime, fmtTime, outDir, genrePreset, Checks }
  from '../lib/util.mjs';

export const TEACH_DEFAULTS = {
  text_chars: 70, max_new_per_lesson: 1, require_early_win: true, require_early_loss: false, early_beats_by: '10:00',
};
const GATES = ['tap', 'action', 'signal', 'condition', 'level', 'timer', 'none'];
const HARD_GATES = new Set(['tap', 'action', 'signal', 'condition']);
const NEAR = 10; // s: two lessons closer than this that both introduce something new = overload
const FIRST_CHOICE_BY = 120; // s

// A time is "mm:ss" (or anything parseTime reads); anything else is an event id -> NaN, order not checkable.
const time = (v) => (v === undefined || v === null || v === '' ? NaN : parseTime(v));
const when = (v) => (Number.isFinite(time(v)) ? fmtTime(time(v)) : v ? `event "${v}"` : 'unset');
const ids = (v) => (Array.isArray(v) ? v : v ? [v] : []);
// Gated = the game waits for the player: a level layout that forces the action, or a tap/action/signal/condition
// gate with the game paused until it passes.
export const isGated = (l) => l.gate === 'level' || (HARD_GATES.has(l.gate) && l.pause === true);
const hasGate = (l) => !!l.gate && l.gate !== 'none' && l.gate !== 'timer';

// Limits + where they came from. An explicit --genre must exist; a genre named in the file may have no preset.
export function teachLimits(model, genre) {
  const g = genre ?? model.genre;
  const pre = genrePreset(g, { strict: genre !== undefined && genre !== true });
  const src = [model.limits ? 'file' : null, pre?.onboarding ? `genre ${g}` : null, 'defaults'].filter(Boolean);
  return { L: { ...TEACH_DEFAULTS, ...(pre?.onboarding ?? {}), ...(model.limits ?? {}) }, src: src.join(' > ') };
}

function context(model, L) {
  const mechanics = Array.isArray(model.mechanics) ? model.mechanics : [];
  const lessons = Array.isArray(model.lessons) ? model.lessons : [];
  const mech = new Map(mechanics.map((x) => [x.id, x]));
  const lesson = new Map(lessons.map((l) => [l.id, l]));
  const teachers = (id) => lessons.filter((l) => ids(l.teaches).includes(id));
  // The lesson that introduces a mechanic: the earliest timed one, else the first listed.
  const intro = new Map();
  for (const x of mechanics) {
    const ts = teachers(x.id);
    const timed = ts.filter((l) => Number.isFinite(time(l.at))).sort((a, b) => time(a.at) - time(b.at));
    if (ts.length) intro.set(x.id, timed[0] ?? ts[0]);
  }
  return { model, L, mechanics, lessons, mech, lesson, teachers, intro, beats: model.beats ?? {} };
}

function checkIds(c, checks) {
  let bad = 0;
  for (const [what, arr] of [['mechanic', c.mechanics], ['lesson', c.lessons]]) {
    const seen = new Set();
    for (const x of arr) {
      if (!x.id) { checks.fail('unknown', `a ${what} without an id`); bad++; continue; }
      if (seen.has(x.id)) { checks.fail('unknown', `duplicate ${what} id "${x.id}"`); bad++; }
      seen.add(x.id);
    }
  }
  for (const l of c.lessons) for (const id of ids(l.teaches)) {
    if (!c.mech.has(id)) { checks.fail('unknown', `lesson ${l.id} teaches unknown mechanic "${id}"`); bad++; }
  }
  if (!bad) checks.pass('unknown', 'ids are unique and every lesson teaches a known mechanic');
}

function checkUntaught(c, checks) {
  let bad = 0;
  for (const x of c.mechanics) {
    if (c.teachers(x.id).length) continue;
    bad++;
    const msg = `${x.id} (${x.kind ?? '?'}${x.critical ? ', critical' : ''}: ${x.name ?? ''}) is never taught`
      + ` — first needed at ${when(x.first_required)}`;
    (x.critical ? checks.fail : checks.warn).call(checks, 'untaught', msg);
  }
  if (!bad) checks.pass('untaught', `all ${c.mechanics.length} mechanics have a lesson`);
}

function checkLate(c, checks) {
  let bad = 0, ok = 0;
  for (const x of c.mechanics) {
    const ts = c.teachers(x.id);
    if (!ts.length) continue;
    const fr = time(x.first_required);
    const timed = ts.filter((l) => Number.isFinite(time(l.at)));
    if (Number.isFinite(fr) && timed.some((l) => time(l.at) <= fr)) { ok++; continue; }
    if (!Number.isFinite(fr) || timed.length < ts.length) {
      const l = ts.find((y) => !Number.isFinite(time(y.at))) ?? ts[0];
      checks.pass('late', `${x.id}: order not checked (first needed ${when(x.first_required)},`
        + ` lesson ${l.id} at ${when(l.at)})`);
      continue;
    }
    bad++;
    const first = timed.sort((a, b) => time(a.at) - time(b.at))[0];
    const msg = `${x.id}: first lesson ${first.id} at ${fmtTime(time(first.at))} but the player needs it at`
      + ` ${fmtTime(fr)} — teach before first use`;
    (x.critical ? checks.fail : checks.warn).call(checks, 'late', msg);
  }
  if (!bad && ok) checks.pass('late', `${ok} mechanic(s) taught before first use`);
}

function checkOverload(c, checks) {
  let bad = 0;
  for (const l of c.lessons) {
    const t = ids(l.teaches);
    if (t.length <= c.L.max_new_per_lesson) continue;
    bad++;
    checks.fail('overload', `${l.id} teaches ${t.length} things at once (${t.join(', ')});`
      + ` limit ${c.L.max_new_per_lesson} per lesson — one concept at a time`);
  }
  const introduces = (l) => ids(l.teaches).some((id) => c.intro.get(id) === l);
  const timed = c.lessons.filter((l) => Number.isFinite(time(l.at))).sort((a, b) => time(a.at) - time(b.at));
  for (let i = 1; i < timed.length; i++) {
    const [a, b] = [timed[i - 1], timed[i]];
    if (time(b.at) - time(a.at) >= NEAR || !introduces(a) || !introduces(b)) continue;
    bad++;
    checks.warn('overload', `${a.id} (${when(a.at)}) and ${b.id} (${when(b.at)}) both introduce something new`
      + ` < ${NEAR} s apart — let the first one land`);
  }
  if (!bad) checks.pass('overload', `≤ ${c.L.max_new_per_lesson} new thing(s) per lesson, none crowded together`);
}

function checkGates(c, checks) {
  let bad = 0;
  for (const l of c.lessons) {
    if (l.gate && !GATES.includes(l.gate)) {
      bad++;
      checks.warn('gate', `${l.id}: unknown gate "${l.gate}" (${GATES.join('|')})`);
    }
    if ((l.gate === 'tap' || l.gate === 'action') && !l.target) {
      bad++;
      checks.warn('gate', `${l.id}: gate ${l.gate} without a target (which Control / input action passes it?)`);
    }
  }
  for (const x of c.mechanics) {
    const ts = c.teachers(x.id);
    if (!x.critical || !['input', 'mechanic'].includes(x.kind) || !ts.length || ts.some(isGated)) continue;
    bad++;
    const how = ts.map((l) => `${l.id} gate ${l.gate ?? 'missing'}${HARD_GATES.has(l.gate) ? ' without pause' : ''}`);
    checks.fail('gate', `${x.id} (critical ${x.kind}) is taught only by ${how.join(', ')} — the player can miss it;`
      + ' gate it (tap/action/signal/condition + pause, or a level that forces it)');
  }
  if (!bad) checks.pass('gate', 'every critical input/mechanic has a gated lesson');
}

function checkLessons(c, checks) {
  const beats = new Set(Object.values(c.beats).flatMap(ids));
  const noSuccess = c.lessons.filter((l) => !l.success);
  for (const l of noSuccess) {
    checks.warn('feedback', `${l.id}: no "success" — what does the player see/hear when it worked?`);
  }
  if (!noSuccess.length) checks.pass('feedback', 'every lesson names its success feedback');
  const noRetry = c.lessons.filter((l) => hasGate(l) && (!l.on_fail || l.on_fail === 'none') && !beats.has(l.id));
  for (const l of noRetry) {
    checks.warn('retry', `${l.id}: gated (${l.gate}) but on_fail is ${l.on_fail ?? 'missing'} — what happens`
      + ' when the player does it wrong or waits (repeat / hint)?');
  }
  if (!noRetry.length) checks.pass('retry', 'gated lessons say what happens on a miss');
  let bad = 0;
  for (const l of c.lessons) {
    const text = String(l.text ?? '');
    const len = text.replace(/[[\]]/g, '').length;
    const rows = text.split(/\r?\n/).length;
    if (len > c.L.text_chars) {
      bad++;
      checks.warn('text', `${l.id}: ${len} chars (limit ${c.L.text_chars}) — show, don't tell`);
    }
    if (rows > 2) { bad++; checks.warn('text', `${l.id}: ${rows} lines of text (limit 2)`); }
  }
  if (!bad) checks.pass('text', `lesson texts ≤ ${c.L.text_chars} chars, ≤ 2 lines`);
}

// One beat (early_win / early_loss): exists, references a lesson, happens by early_beats_by.
function checkBeat(c, checks, key, required, why) {
  const id = c.beats[key];
  const bad = required ? checks.fail : checks.warn;
  if (!id) { bad.call(checks, key, `no beats.${key}: ${why}`); return null; }
  const l = c.lesson.get(id);
  if (!l) { checks.fail(key, `beats.${key} references unknown lesson "${id}"`); return null; }
  const t = time(l.at), by = time(c.L.early_beats_by);
  if (!Number.isFinite(t)) checks.pass(key, `${id} at ${when(l.at)} (time not checked)`);
  else if (Number.isFinite(by) && t > by) bad.call(checks, key, `${id} at ${fmtTime(t)}, after ${fmtTime(by)}: ${why}`);
  else checks.pass(key, `${id} at ${fmtTime(t)} (by ${when(c.L.early_beats_by)})`);
  return l;
}

function checkBeats(c, checks) {
  const win = checkBeat(c, checks, 'early_win', true,
    'the first session needs an early scripted win (success is guaranteed)');
  const loss = checkBeat(c, checks, 'early_loss', !!c.L.require_early_loss,
    'a safe early loss teaches the cost of failure before it is real');
  if (loss && !ids(loss.teaches).some((id) => ['rule', 'mechanic'].includes(c.mech.get(id)?.kind))) {
    checks.warn('early_loss', `${loss.id} teaches no rule/mechanic — the early loss should show the cost of failure`
      + ' (what is lost, what is kept)');
  }
  const fc = c.beats.first_choice;
  const l = fc ? c.lesson.get(fc) : null;
  if (!fc) {
    checks.warn('first_choice', 'no beats.first_choice — a game is a series of interesting decisions;'
      + ' when is the first?');
  }
  else if (!l) checks.warn('first_choice', `beats.first_choice references unknown lesson "${fc}"`);
  else if (Number.isFinite(time(l.at)) && time(l.at) > FIRST_CHOICE_BY) {
    checks.warn('first_choice', `${fc} at ${fmtTime(time(l.at))}, later than ${fmtTime(FIRST_CHOICE_BY)}`);
  } else checks.pass('first_choice', `${fc} at ${when(l.at)}`);
  return { win, loss };
}

// Runs every teach check into `checks` (a Checks or a scope of one). Returns { summary, c } for the chart.
export function checkTeach(raw, checks, { genre, file = '' } = {}) {
  const model = stripDocKeys(raw);
  const { L, src } = teachLimits(model, genre);
  const c = context(model, L);
  line('TEACH', `${model.name ?? file}: ${c.mechanics.length} mechanics, ${c.lessons.length} lessons;`
    + ` limits from ${src} (text ${L.text_chars} chars, ${L.max_new_per_lesson} new/lesson,`
    + ` early beats by ${L.early_beats_by}, early loss ${L.require_early_loss ? 'required' : 'optional'})`);
  if (!c.mechanics.length) {
    checks.fail('unknown', 'no "mechanics" array: nothing to teach');
    return { summary: 'empty', c };
  }
  checkIds(c, checks);
  checkUntaught(c, checks);
  checkLate(c, checks);
  checkOverload(c, checks);
  checkGates(c, checks);
  checkLessons(c, checks);
  const { win, loss } = checkBeats(c, checks);
  const taught = c.mechanics.filter((x) => c.teachers(x.id).length).length;
  const gated = c.mechanics.filter((x) => c.teachers(x.id).some(isGated)).length;
  checks.pass('coverage', `${taught}/${c.mechanics.length} mechanics taught, ${gated} gated, early win at`
    + ` ${win ? when(win.at) : 'none'}, early loss at ${loss ? when(loss.at) : 'none'}`);
  return { summary: `${taught}/${c.mechanics.length} mechanics taught, ${c.lessons.length} lessons`, c };
}

// Timeline: one row per mechanic; black dot = first needed, green = gated lesson, orange = soft lesson,
// a grey (red when late) line joins each lesson to the first use.
export function teachChart(c, opt, dir, name) {
  const rows = c.mechanics.filter((x) => Number.isFinite(time(x.first_required))
    || c.teachers(x.id).some((l) => Number.isFinite(time(l.at))));
  if (!rows.length) return { ok: false, why: 'no timed mechanics or lessons' };
  const y = new Map(rows.map((x, i) => [x.id, rows.length - i]));
  const links = [], gated = [], soft = [], need = [];
  for (const x of rows) {
    const fr = time(x.first_required);
    if (Number.isFinite(fr)) need.push([fr / 60, y.get(x.id)]);
    for (const l of c.teachers(x.id)) {
      const t = time(l.at);
      if (!Number.isFinite(t)) continue;
      (isGated(l) ? gated : soft).push([t / 60, y.get(x.id)]);
      const row = y.get(x.id);
      const color = t > fr ? '#e15759' : '#c8c8c8';
      if (Number.isFinite(fr)) links.push({ type: 'line', color, points: [[t / 60, row], [fr / 60, row]] });
    }
  }
  const markers = [];
  const by = time(c.L.early_beats_by);
  if (Number.isFinite(by)) markers.push({ x: by / 60, label: 'early beats by', color: '#888' });
  for (const k of ['early_win', 'early_loss', 'first_choice']) {
    const t = time(c.lesson.get(c.beats[k])?.at);
    const color = k === 'early_loss' ? '#e15759' : '#4e79a7';
    if (Number.isFinite(t)) markers.push({ x: t / 60, label: k.replace('_', ' '), color });
  }
  const panel = {
    title: 'lessons vs first use (rows = mechanics)', xLabel: 'minutes from first launch', xMin: 0,
    yTicks: rows.map((x) => ({ v: y.get(x.id), label: `${x.id}${x.critical ? ' *' : ''}` })),
    yMin: 0, yMax: rows.length + 1,
    series: [...links, { name: 'first needed', type: 'dots', color: '#222', points: need },
      { name: 'gated lesson', type: 'dots', color: '#59a14f', points: gated },
      { name: 'soft lesson (none/timer/no pause)', type: 'dots', color: '#f28e2b', points: soft }],
    markers,
  };
  return renderCharts([panel], join(dir, 'teach.png'), {
    title: `teach: ${name}`, w: 900, h: Math.max(240, 90 + rows.length * 24), browser: opt.browser,
    notes: ['* critical · red line = lesson after first use'],
  });
}

export async function run(opt) {
  const file = opt._[0];
  if (!file || !existsSync(file)) {
    die(EXIT.ARGS, 'usage: design teach <teach.json> [--genre g] (template: templates/models/teach.example.json)');
  }
  const checks = new Checks();
  const raw = readJson(file);
  const r = checkTeach(raw, checks, { genre: opt.genre, file });
  if (!opt['no-chart']) {
    const res = teachChart(r.c, opt, outDir(opt, 'teach'), basename(String(raw.name ?? file)));
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(r.summary);
}
