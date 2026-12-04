// script.mjs - a "script" is the player-facing lines of a first session IN PLAY ORDER, with who says each line and
// what is on screen. Line-level style lives in copy.mjs (telegraph) and voice.mjs (robotic); this file loads
// scripts (JSON / timeline.json / TSV), builds the glossary from teach.json and runs the set-level checks: one
// template for everything, no feeling anywhere, a narrator carrying the story, near-identical names for two
// things, a word used before it is taught or while its object is not on screen. Thresholds: SCRIPT_LIMITS, from
// the 8-game calibration (references/writing.md §8, evals/copy-calibration).
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { words } from './copy.mjs';
import { andResult, emotional, base, low, HELPERS } from './voice.mjs';

const { content, sentences, ordering, orderOf, REASON, DEICTIC, TY, VY } = HELPERS;

// Calibrated on the first-session scripts of 8 games (evals/copy-calibration/calibration.json):
// template share max in references 3.4 % (ours 38 %), feeling share min 13.5 % (ours 4 %).
// «!» share of FTUE lines: 15-67 % (BB 15, IC 16, KR 33, KS 38, PoK 41, LA 43, TS 49, GS 67; ours after rewrite 1: 92 %).
export const SCRIPT_LIMITS = { template_share: 0.15, feeling_min: 0.10, narrator_max: 2, face_min: 0.5,
  shout_warn: 0.70, shout_fail: 0.85,
  loop_share: 0.3, min_lines: 8, echo_shared: 2 };

/** Speaker string -> character | system | narrator | label. */
export function speakerKind(s) {
  const l = low(s ?? '').trim();
  if (!l || /^(ui|system|систем|tip|hint|подсказ|none|-|silent|toast|label)/.test(l)) return 'system';
  if (/narrat|рассказ|диктор|закадр/.test(l)) return 'narrator';
  if (/choice|выбор игрока|button|кнопк/.test(l)) return 'label';
  return 'character';
}

/** Kind of a line when the script does not say: label | narration | instruction | line | info. */
export function inferKind(text, sk) {
  const ws = words(text);
  if (sk === 'label' || ws.length <= 2) return 'label';
  if (sk === 'narrator') return 'narration';
  if (ordering(text)) return 'instruction';
  return sk === 'character' ? 'line' : 'info';
}

const clean = (s) => String(s ?? '').replace(/\\n|\n/g, ' ').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '')
  .replace(/\[(Pause\w*|!|\/?\?[^\]]*)\]/g, '').replace(/\s+/g, ' ').trim();
const asList = (v) => (Array.isArray(v) ? v.map(String)
  : v ? String(v).split(/[;|]/).map((x) => x.trim()).filter(Boolean) : []);

/** One normalized line. */
export function makeLine(raw, i, where = '') {
  const text = clean(raw.text ?? raw.text_ru ?? raw.ru ?? '');
  const speaker = String(raw.speaker ?? '');
  const sk = raw.speaker_kind ?? speakerKind(speaker);
  const given = /^(instruction|info|line|label|narration)$/.test(raw.kind ?? '');
  return {
    i, text, speaker, sk, kindGiven: given, kind: given ? raw.kind : inferKind(text, sk),
    t: raw.t !== undefined ? Number(raw.t) : undefined, onScreen: raw.on_screen ? asList(raw.on_screen) : null,
    teaches: asList(raw.teaches), id: raw.id ?? raw.key ?? '', game: raw.game ?? '',
    where: raw.where ?? `${where}#${raw.id ?? raw.key ?? i + 1}`,
  };
}

function parseTsv(src) {
  const rows = src.split(/\r?\n/).filter((r) => r.trim());
  const head = rows.shift().split('\t').map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(r.split('\t').map((v, k) => [head[k] ?? `c${k}`, v])));
}

// timeline.json events: "Name / line / Button" pieces; the name plate and short buttons are dropped.
function fromTimeline(events) {
  const out = [];
  for (const e of events) {
    const parts = String(e.text_ru ?? e.text ?? '').split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
    for (const p of parts) {
      if (p === e.speaker || words(p).length <= 2) continue;
      const sp = e.speaker === 'system' || !e.speaker ? 'system' : e.speaker;
      out.push({ text: p, speaker: sp, t: e.t, id: e.screen, on_screen: e.on_screen });
    }
  }
  return out;
}

/** Lines of a script file: JSON array, {lines:[…]}, timeline.json {events:[…]} or TSV with a text column. */
export function loadScript(file) {
  const src = readFileSync(file, 'utf8').replace(/^﻿/, '');
  let raw;
  if (extname(file).toLowerCase() === '.tsv') raw = parseTsv(src);
  else {
    const j = JSON.parse(src);
    raw = Array.isArray(j) ? j : j.lines ?? (j.events ? fromTimeline(j.events) : []);
  }
  return raw.map((r, i) => makeLine(r, i, file)).filter((l) => l.text && /[А-Яа-яЁёA-Za-z]/.test(l.text)
    && !/^\[[^\]]*\]$/.test(l.text));
}

/** Glossary from teach.json: mechanics[].terms (game words the player must learn) -> {term, mechanic, lesson}. */
export function glossary(teach) {
  if (!teach) return [];
  const lessons = Array.isArray(teach.lessons) ? teach.lessons : [];
  const out = [];
  for (const m of teach.mechanics ?? []) {
    for (const term of asList(m.terms)) {
      const lesson = lessons.find((l) => asList(l.teaches).includes(m.id));
      out.push({ term, mechanic: m.id, lesson: lesson?.id ?? null, at: lesson?.at ?? null });
    }
  }
  return out;
}

const hasTerm = (text, term) => {
  const tb = term.split(/\s+/).map(base);
  const bs = words(text).map(base);
  return tb.every((b) => bs.includes(b));
};
const onScreen = (l, term) => (l.onScreen ?? []).some((o) => hasTerm(o, term) || hasTerm(term, o));

function checkGlossary(lines, gl, add) {
  for (const g of gl) {
    const intro = lines.findIndex((l) => l.teaches.includes(g.mechanic) || (g.lesson && l.id === g.lesson));
    const first = lines.findIndex((l) => hasTerm(l.text, g.term));
    if (first < 0) continue;
    const l = lines[first];
    if (intro < 0 && !g.lesson) add('FAIL', 'term_untaught', l, `"${g.term}" is used but no lesson teaches it`
      + ' (teach.json): say what it is the first time, in the same line');
    else if (intro > first) add('FAIL', 'term_before_taught', l, `"${g.term}" is used before the line that teaches`
      + ` it (${lines[intro].where}): the player does not know the word yet`);
    // The line that introduces a word must show its object (Township names objects as they look on screen).
    for (const x of lines.filter((y) => y.onScreen && hasTerm(y.text, g.term)
      && (y.teaches.includes(g.mechanic) || (g.lesson && y.id === g.lesson)))) {
      if (!onScreen(x, g.term)) add('FAIL', 'term_not_shown', x, `"${g.term}" is named but not on screen`
        + ` (on screen: ${x.onScreen.join(', ') || 'nothing listed'}): name what the player can see`);
    }
  }
}

function checkObjects(lines, add) {
  lines.forEach((l, k) => {
    if (l.kind !== 'instruction') return;
    if (l.onScreen) {
      const mine = words(l.text).filter((w) => w.length >= 3).map(base);
      const hit = mine.some((b) => l.onScreen.some((o) => words(o).some((x) => base(x) === b)));
      if (!hit && !DEICTIC.test(l.text)) add('FAIL', 'no_object', l, `no word of the line names anything on screen`
        + ` (${l.onScreen.join(', ') || 'nothing listed'}): one action on one visible object, named as it looks`);
    }
    const prev = lines.slice(Math.max(0, k - 2), k).map((x) => x.text).join(' ');
    if (!REASON.test(l.text) && !/!/.test(l.text) && !REASON.test(prev) && !andResult(l.text)) {
      add('WARN', 'no_benefit', l, 'no reason, need or result in this line or the two before it: «чтобы…», a need'
        + ' line («Коровы проголодались»), or the result');
    }
  });
}

function checkEcho(lines, add, need) {
  lines.forEach((l, k) => {
    if (k === 0 || l.kind === 'label') return;
    const mine = new Set(content(l.text).map(base).filter((b) => b.length >= 3));
    for (const p of lines.slice(0, k).filter((x) => x.kind !== 'label').slice(-2)) {
      const shared = [...new Set(content(p.text).map(base))].filter((b) => mine.has(b));
      if (shared.length >= need) {
        add('WARN', 'echo', l, `repeats ${shared.join(', ')} from "${p.text}": say the next thing, not the same`);
        return;
      }
    }
  });
}

// Terms the player must tell apart: «quoted» labels, Capitalised words mid-sentence, glossary terms. A pair whose
// bases differ by 1-2 trailing letters (сума / Сумка) is two names nobody can keep apart.
function checkConfusable(lines, gl, add) {
  const terms = new Map();
  const freq = new Map();
  for (const l of lines) {
    for (const m of l.text.matchAll(/«([^»]+)»/g)) for (const w of words(m[1])) terms.set(base(w), w);
    for (const s of sentences(l.text)) {
      words(s).slice(1).filter((w) => /^[А-ЯЁ][а-яё]{2,}$/.test(w)).forEach((w) => terms.set(base(w), w));
    }
    for (const w of content(l.text)) freq.set(base(w), { w, n: (freq.get(base(w))?.n ?? 0) + 1 });
  }
  for (const g of gl) for (const w of words(g.term)) terms.set(base(w), w);
  const seen = new Set();
  for (const [tb, tw] of terms) {
    for (const [wb, { w, n }] of freq) {
      if (wb === tb || (n < 2 && !terms.has(wb)) || Math.min(tb.length, wb.length) < 3) continue;
      const [a, b] = tb.length < wb.length ? [tb, wb] : [wb, tb];
      if (!b.startsWith(a) || b.length - a.length > 2 || !/[бвгджзйклмнпрстфхцчшщ]/.test(b.slice(a.length))) continue;
      const key = [a, b].join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      add('FAIL', 'confusable_terms', lines.find((l) => words(l.text).some((x) => base(x) === wb)) ?? lines[0],
        `"${tw}" and "${w}" name two different things with almost the same word: rename one`);
    }
  }
}

function checkAddress(lines, add) {
  const by = new Map();
  const orders = (t) => sentences(t).map(orderOf).filter((w) => w && !/^давай/i.test(w)).map(low);
  for (const l of lines.filter((x) => x.sk !== 'narrator' && x.kind !== 'label')) {
    const ty = TY.test(l.text) || orders(l.text).some((w) => !/(те|тесь)$/.test(w));
    const vy = VY.test(l.text) || orders(l.text).some((w) => /(те|тесь)$/.test(w));
    const s = by.get(l.speaker || l.sk) ?? { ty: null, vy: null };
    if (ty && !s.ty) s.ty = l;
    if (vy && !s.vy) s.vy = l;
    by.set(l.speaker || l.sk, s);
  }
  for (const [sp, s] of by) {
    if (s.ty && s.vy) add('WARN', 'address_mix', s.vy, `${sp || 'system'} says «ты» ("${s.ty.text}") and «вы`
      + ` ("${s.vy.text}") to the player: one address form per speaker (C2)`);
  }
}

/** Set-level numbers of a script (also used by the calibration eval). */
export function scriptStats(lines) {
  const said = lines.filter((l) => l.kind !== 'label' && words(l.text).length >= 3);
  const teaching = lines.filter((l) => (l.kind === 'instruction' || l.kind === 'info') && l.sk !== 'narrator');
  const loops = new Map();
  for (const l of said) for (const b of new Set(content(l.text).map(base))) loops.set(b, (loops.get(b) ?? 0) + 1);
  const top = [...loops].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return {
    lines: said.length,
    template: said.filter((l) => andResult(l.text)).length,
    template_ids: said.filter((l) => andResult(l.text)).map((l) => l.id || l.i + 1),
    feeling: said.filter((l) => emotional(l.text)).length,
    shout: said.filter((l) => l.text.includes('!')).length,
    narrator: lines.filter((l) => l.sk === 'narrator').length,
    narrator_multi: lines.filter((l) => l.sk === 'narrator' && sentences(l.text).length > 1).length,
    teaching: teaching.length,
    faced: teaching.filter((l) => l.sk === 'character').length,
    loop_word: top[0], loop_lines: top[1],
  };
}

/**
 * Set-level checks of one script. ctx: {glossary, limits}. add(level, id, line, msg).
 */
export function lintScript(lines, ctx, add) {
  const Lm = { ...SCRIPT_LIMITS, ...(ctx.limits ?? {}) };
  const s = scriptStats(lines);
  const pct = (a, b) => `${Math.round((100 * a) / Math.max(1, b))} %`;
  if (s.lines >= Lm.min_lines) {
    if (s.template / s.lines > Lm.template_share) add('FAIL', 'template_share', lines[0], `${s.template} of ${s.lines}`
      + ` lines (${pct(s.template, s.lines)}) are the same «X, и Y» sentence`
      + ` (${s.template_ids.slice(0, 12).join(', ')});`
      + ' references 0-3.4 % (8/8 under 15 %): vary the shape: feeling first, a question from a character, a result'
      + ' announced, a joke');
    if (s.feeling / s.lines < Lm.feeling_min) add('FAIL', 'flat_voice', lines[0], `${s.feeling} of ${s.lines} lines`
      + ` (${pct(s.feeling, s.lines)}) carry any feeling («!», «?», «…», an interjection, praise, a greeting);`
      + ' references 13.5-83 % (8/8 over 10 %): somebody must be glad, scared, tired or joking');
    const sh = s.shout / s.lines;
    if (sh > Lm.shout_warn) add(sh > Lm.shout_fail ? 'FAIL' : 'WARN', 'shout', lines[0], `${s.shout} of ${s.lines}`
      + ` lines (${pct(s.shout, s.lines)}) exclaim («!»); references 15-67 % (8/8 under 70 %): an exclamation in every`
      + ' line is a template too, only louder - let some lines be calm («Давайте сократим ожидание.»)');
    if (s.loop_lines / s.lines >= Lm.loop_share) add('WARN', 'noun_loop', lines[0], `"${s.loop_word}…" is in`
      + ` ${s.loop_lines} of ${s.lines} lines: the text circles one word; name concrete things`);
  }
  if (s.narrator > Lm.narrator_max || s.narrator_multi > 0 && s.narrator > 1) {
    add('FAIL', 'narrator', lines.find((l) => l.sk === 'narrator'), `${s.narrator} narrator line(s)`
      + ` (${s.narrator_multi} with 2+ sentences): the story is told by people on screen; references use 0-2 one-`
      + 'sentence narrator cards (7/8, Idle Cult\'s video intro is the exception)');
  }
  if (s.teaching >= 4 && s.faced / s.teaching < Lm.face_min) add('WARN', 'faceless', lines[0], `${s.faced} of`
    + ` ${s.teaching} teaching lines have a character with a face (${pct(s.faced, s.teaching)}); a character teaches`
    + ' in 6/8 references (Township 80 %): give the mentor the lines');
  checkConfusable(lines, ctx.glossary ?? [], add);
  checkEcho(lines, add, Lm.echo_shared);
  checkAddress(lines, add);
  if (ctx.glossary?.length) checkGlossary(lines, ctx.glossary, add);
  checkObjects(lines, add);
  return s;
}
