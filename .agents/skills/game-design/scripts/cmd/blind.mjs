// blind: the "would a new player understand this?" check, done by a reader who knows nothing about the game.
// The maker of a screen cannot judge it - they read their intent into it. So a FRESH agent (no conversation,
// no repo, no spec) gets only full-size phone frames and four questions, and its answers are compared with the
// designer's intent, written separately and never shown to the reader.
//   design blind init --frames <dir> [--out <dir>] [--pattern regex] [--lang ru]   packet: prompt.md (for the reader),
//        frames.json, intent.json (template for the designer: expected screen/action words per frame)
//      [--control <dir> [--control-n N] [--seed S]]   mix frames of reference games in (copied under neutral names
//        01.png …, positions seeded, our frames keep their order); key.json says which is which - never for the reader
//   design blind check --dir <dir>   answers.json (reader) vs intent.json (designer) -> PASS/FAIL per frame; with a
//        control: our score vs the control mean, and the reading is invalid if the reader fails the control too
// Procedure and how to spawn the reader: references/blind-read.md.
import { readdirSync, existsSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve, basename, extname } from 'node:path';
import { EXIT, line, num, readJson, writeJson, posix, Checks } from '../lib/util.mjs';
import { rng } from '../lib/stats.mjs';

// A reading is valid only if the reader understood the reference games: their frames score >= this on average.
export const CONTROL_MIN = 0.75;

export const QUESTIONS = [
  'screen: What is this screen and what is happening in the game right now?',
  'todo: What does the game want you to do now - which exact thing would you touch?',
  'texts: Every text on screen: quote it, say what it means to you, and whether it is clear and natural (clear: '
    + 'true/false, why).',
  'broken: Anything that looks broken, covered, cut off, overlapping, unreadable or ugly? List it (empty if none).',
];

const LANGS = { ru: 'Russian', en: 'English', de: 'German', es: 'Spanish', fr: 'French', pt: 'Portuguese' };
const MIXED = '\nSome images come from other mobile games. Do not try to guess which: judge every image on its own,'
  + ' as a player who has just opened that game. Never write which game a frame is from, or that its orientation'
  + ' differs: "broken" is only what is wrong on that screen.\n';
const LANG_NOTE = (name) => `The game is in ${name} and you are a native speaker: judge every text as one.`
  + ` Write every answer\nin ${name} too: your words are compared with the designer's.\n`;
const PROMPT = (frames, out, lang, mixed) => `# Blind read

You are a mobile gamer who has never seen this game. You get only screenshots from a phone, in the order a new
player sees them. You know nothing else: do not open any other file, do not search, do not guess from file names.
${mixed ? MIXED : ''}${lang ? LANG_NOTE(LANGS[lang] ?? lang) : ''}
For each image, Read it, then answer as that player:
${QUESTIONS.map((q, i) => `${i + 1}. ${q}`).join('\n')}

Be honest and specific. If a text sounds strange, robotic, clipped or you do not understand a word, say so. If you
would not know what to tap, say "unclear". Do not be polite: the point is to find what confuses a real player.

Write the result as JSON to \`${out}\`:
\`\`\`json
{"frames": [{"frame": "<file name>", "screen": "...", "todo": "...",
  "texts": [{"text": "...", "meaning": "...", "clear": true, "why": "..."}], "broken": ["..."]}]}
\`\`\`

Images (in order):
${frames.map((f, i) => `${i + 1}. ${f}`).join('\n')}
`;

const stem = (w) => w.toLowerCase().replace(/ё/g, 'е').slice(0, Math.max(4, Math.min(6, w.length - 2)));
// Verbs of one gesture are one answer: a reader who writes «коснуться экрана» or «подвинуть яблоко» did what the
// designer wrote as «нажм» / «поменя». Without the classes 3 of 8 reference frames of a valid reader failed on the
// verb alone (Wanderer after5: control 0.615, the reading thrown away).
const VERB_CLASSES = [
  ['tap', 'click', 'press', 'нажм', 'нажа', 'жми', 'косн', 'тапн', 'тапа', 'кликн', 'ткн'],
  ['swap', 'drag', 'swipe', 'поменя', 'подвин', 'передвин', 'сдвин', 'перетащ', 'свайп'],
  ['continue', 'next', 'продолж', 'дальше', 'далее'],
];
// The class is found by the designer's whole word, not its stem: the stem of «продаж» is «прод», which would
// otherwise pull in «продолж».
const verbClass = (w) => (w.length < 3 ? undefined
  : VERB_CLASSES.find((c) => c.some((x) => w.startsWith(x) || x.startsWith(w))));
const hasWord = (a, w) => {
  const low = w.toLowerCase().replace(/ё/g, 'е');
  return a.includes(stem(w)) || (verbClass(low) ?? []).some((x) => a.includes(x));
};
const matches = (answer, words) => {
  const a = String(answer ?? '').toLowerCase().replace(/ё/g, 'е');
  return (words ?? []).some((alt) => String(alt).split(/\s+/).every((w) => hasWord(a, w)));
};
const listFrames = (dir, re) => readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => join(dir, f));
const todoIntent = (frame, extra = {}) => ({ frame, screen: ['TODO'], todo: ['TODO'], broken_ok: false, ...extra });

// Our frames in order, control frames inserted at seeded positions, all copied as 01.png, 02.png …
// --intent <file>: the designer's intent of OUR frames, keyed by their original file names (the reader never sees it)
function ownIntents(opt) {
  if (!opt.intent) return new Map();
  const f = resolve(String(opt.intent));
  if (!existsSync(f)) throw new Error(`--intent not found: ${f}`);
  return new Map((readJson(f, { frames: [] }).frames ?? []).map((x) => [basename(String(x.frame)), x]));
}

function mixControl(ours, opt, out, re) {
  const cdir = resolve(String(opt.control));
  if (!existsSync(cdir)) throw new Error(`--control not found: ${cdir}`);
  const all = listFrames(cdir, re);
  if (!all.length) throw new Error(`no control frames in ${cdir}`);
  const n = Math.min(all.length, num(opt['control-n'], Math.max(2, Math.ceil(ours.length / 2))));
  const picked = Array.from({ length: n }, (_, k) => all[Math.floor((k * all.length) / n)]);
  const order = ours.map((f) => ({ source: 'ours', orig: f }));
  const r = rng(num(opt.seed, 7));
  for (const f of picked) order.splice(Math.floor(r() * (order.length + 1)), 0, { source: 'control', orig: f });
  const fdir = join(out, 'frames');
  mkdirSync(fdir, { recursive: true });
  const cint = readJson(join(cdir, 'intent.json'), { frames: [] });
  const known = new Map((cint.frames ?? []).map((x) => [basename(String(x.frame)), x]));
  const key = [];
  const intents = [];
  const own = ownIntents(opt);
  order.forEach((x, i) => {
    const name = `${String(i + 1).padStart(2, '0')}${extname(x.orig).toLowerCase()}`;
    copyFileSync(x.orig, join(fdir, name));
    key.push({ frame: name, source: x.source, orig: posix(x.orig) });
    const ci = x.source === 'control' ? known.get(basename(x.orig)) : null;
    const oi = x.source === 'ours' ? own.get(basename(x.orig)) : null;
    const extra = x.source === 'control' ? { control: true } : {};
    if (ci) intents.push({ ...ci, frame: name, control: true });
    else if (oi) intents.push({ ...oi, frame: name });
    else intents.push(todoIntent(name, extra));
  });
  writeJson(join(out, 'key.json'), { $doc: 'Which frame is ours and which is a reference game. NEVER give this file to'
    + ' the reader.', control_dir: posix(cdir), frames: key });
  return { frames: key.map((k) => posix(join(fdir, k.frame))), intents, n };
}

function init(opt) {
  const dir = resolve(String(opt.frames ?? ''));
  if (!opt.frames || !existsSync(dir)) { line('RESULT', `FAIL --frames <dir> not found: ${dir}`); return EXIT.ARGS; }
  const re = opt.pattern ? new RegExp(String(opt.pattern)) : /\.(png|jpe?g|webp)$/i;
  let frames = listFrames(dir, re).map(posix);
  if (!frames.length) { line('RESULT', `FAIL no frames in ${dir}`); return EXIT.ARGS; }
  const out = resolve(String(opt.out ?? join(dir, 'blind')));
  mkdirSync(out, { recursive: true });
  let intents;
  try {
    const own = ownIntents(opt);
    intents = frames.map((f) => own.get(basename(f)) ?? todoIntent(basename(f)));
  } catch (e) { line('RESULT', `FAIL ${e.message}`); return EXIT.ARGS; }
  let control = 0;
  if (opt.control) {
    try { ({ frames, intents, n: control } = mixControl(frames, opt, out, re)); } catch (e) {
      line('RESULT', `FAIL ${e.message}`);
      return EXIT.ARGS;
    }
  }
  writeJson(join(out, 'frames.json'), { frames });
  const lang = opt.lang ? String(opt.lang) : '';
  writeFileSync(join(out, 'prompt.md'), PROMPT(frames, posix(join(out, 'answers.json')), lang, control > 0));
  const intentFile = join(out, 'intent.json');
  if (!existsSync(intentFile) || control || opt.intent) {
    writeJson(intentFile, {
      $doc: 'Designer intent per frame - NEVER give this file to the reader. screen/todo: alternatives, each a few '
        + 'words that must all appear (stems) in the reader\'s answer; broken_ok: true only if a flaw is known '
        + 'and accepted. control: a reference-game frame (fill its intent too, or keep <control>/intent.json).',
      frames: intents,
    });
  }
  line('PACKET', posix(join(out, 'prompt.md')));
  line('INTENT', `${posix(intentFile)} - fill screen/todo words before the reader answers`);
  if (control) line('CONTROL', `${control} reference frame(s) mixed in; key.json says which (never show it)`);
  line('RESULT', `PASS blind packet: ${frames.length} frame(s); use invoke_subagent to spawn a fresh reader with prompt.md only`);
  return EXIT.OK;
}

// «Не наша игра», «горизонтальный экран», «другая игра»: a note on where the frame came from is not a defect on it.
// A reader who spotted the reference frames wrote this into `broken` on all 8 of them (Wanderer after6), which
// zeroed that part of the control score and threw the reading away.
const META_BROKEN = new RegExp([
  'не\\s+(наша|эта|та)\\s+игр', 'друг(ая|ой|ую)\\s+игр', 'из\\s+другой', 'чуж(ая|ой|ую)\\s+игр',
  'not\\s+(our|this|the same)\\s+game', '(another|other)\\s+game',
  'горизонтальн', 'ландшафтн', 'альбомн', 'landscape', 'horizontal',
].join('|'), 'i');
const realBroken = (a) => (a.broken ?? []).filter((b) => b && !META_BROKEN.test(String(b)));

// 0..1: screen right, todo right, share of texts read as clear, nothing seen as broken.
function frameScore(a, it) {
  const texts = a.texts ?? [];
  const clear = texts.length ? texts.filter((x) => x.clear !== false).length / texts.length : 1;
  const broken = realBroken(a).length && !it.broken_ok ? 0 : 1;
  return (Number(matches(a.screen, it.screen)) + Number(matches(a.todo, it.todo)) + clear + broken) / 4;
}

function frameItems(a, it, w, add) {
  add(matches(a.screen, it.screen) ? 'PASS' : 'FAIL', 'screen', w, `reader "${a.screen}" vs intent `
    + `${JSON.stringify(it.screen)}`);
  add(matches(a.todo, it.todo) ? 'PASS' : 'FAIL', 'todo', w, `reader "${a.todo}" vs intent ${JSON.stringify(it.todo)}`);
  for (const t of (a.texts ?? []).filter((x) => x.clear === false)) {
    add('FAIL', 'text_unclear', w, `"${t.text}" - ${t.why ?? t.meaning ?? ''}`);
  }
  const broken = realBroken(a);
  if (broken.length && !it.broken_ok) add('FAIL', 'broken', w, broken.join('; '));
}

// Control mode: the reader's mean on reference frames is the bar; below CONTROL_MIN the reading is invalid.
function applyControl(scores, items, add) {
  const ctl = scores.filter((s) => s.control);
  const ours = scores.filter((s) => !s.control);
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x.score, 0) / xs.length : NaN);
  const c = { n: ctl.length, mean: +mean(ctl).toFixed(3), ours_mean: +mean(ours).toFixed(3),
    valid: mean(ctl) >= CONTROL_MIN };
  if (!c.valid) {
    add('FAIL', 'control', '-', `the reader scored ${c.mean} on the ${c.n} reference frame(s) (< ${CONTROL_MIN}): the`
      + ' reading is invalid - fix the prompt or the intent words, not the game, and use a new reader');
    return c;
  }
  for (const s of ours) {
    const ok = s.score >= c.mean;
    const msg = `score ${s.score.toFixed(2)} vs control mean ${c.mean.toFixed(2)}`;
    add(ok ? 'PASS' : 'FAIL', 'vs_control', s.frame, msg);
    // A frame as clear as the reference games keeps its detailed findings as warnings.
    if (ok) for (const x of items.filter((i) => i.frame === s.frame && i.level === 'FAIL')) x.level = 'WARN';
  }
  return c;
}

/** answers.json vs intent.json in `dir` -> {found, frames, items, control} (also used by audit check). Control
 *  frames (key.json) are scored but never become findings: only our frames are judged. */
export function evaluateBlind(dir) {
  const ans = readJson(join(dir, 'answers.json'), null);
  const intent = readJson(join(dir, 'intent.json'), null);
  if (!ans || !intent) return { found: false, items: [] };
  const key = readJson(join(dir, 'key.json'), null);
  const isControl = new Set((key?.frames ?? []).filter((k) => k.source === 'control').map((k) => k.frame));
  const items = [];
  const scores = [];
  const add = (level, id, frame, msg) => items.push({ level, id, frame, msg });
  const byFrame = new Map((ans.frames ?? []).map((f) => [basename(String(f.frame)), f]));
  for (const it of intent.frames ?? []) {
    const w = basename(String(it.frame));
    const a = byFrame.get(w);
    const control = isControl.has(w) || it.control === true;
    if (!a) { if (!control) add('FAIL', 'answered', w, 'the reader gave no answer'); continue; }
    if ((it.screen ?? []).includes('TODO') || (it.todo ?? []).includes('TODO')) {
      add('FAIL', 'intent', w, `intent.json still has TODO${control ? ' (control frame)' : ''}`);
      continue;
    }
    scores.push({ frame: w, control, score: frameScore(a, it) });
    if (!control) frameItems(a, it, w, add);
  }
  const ctl = key && scores.some((s) => s.control) ? applyControl(scores, items, add) : null;
  const ours = (intent.frames ?? []).filter((f) => !isControl.has(basename(String(f.frame))) && f.control !== true);
  return { found: true, frames: ours.length, items, control: ctl, scores };
}

function check(opt) {
  const dir = resolve(String(opt.dir ?? '.'));
  const r = evaluateBlind(dir);
  if (!r.found) { line('RESULT', `FAIL need answers.json and intent.json in ${dir}`); return EXIT.ARGS; }
  const checks = new Checks();
  for (const it of r.items) checks.add(it.level, it.id, `${it.frame}: ${it.msg}`);
  if (r.control) {
    line('CONTROL', `reader on ${r.control.n} reference frame(s): mean ${r.control.mean}; ours ${r.control.ours_mean}`
      + `${r.control.valid ? '' : ' - INVALID reading'}`);
  }
  return checks.finish(`blind read of ${r.frames} frame(s)${r.control ? ` + ${r.control.n} control` : ''}`);
}

export async function run(opt) {
  const sub = String(opt._?.[0] ?? '');
  if (sub === 'init') return init(opt);
  if (sub === 'check') return check(opt);
  line('RESULT', 'FAIL usage: blind init --frames <dir> [--control <dir>] | blind check --dir <dir>');
  return EXIT.ARGS;
}
