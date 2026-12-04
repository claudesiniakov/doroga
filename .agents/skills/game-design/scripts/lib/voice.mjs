// voice.mjs - "robotic" and "unclear" detectors for player-facing Russian lines (design copy, writing.md §6-§8).
// copy.mjs catches the telegraph style; this file catches what is left when every line is a correct full sentence
// and still reads like a robot: the same "do X, и Y happens" template, a mentor reciting rules, the hero named in the
// third person inside a "ты" line, a button explained instead of one action asked, no feeling anywhere, a game word
// used before it is taught or while its object is not on screen. Thresholds come from the first-session texts of
// 8 top-grossing mobile games (evals/copy-calibration; numbers in references/writing.md §8).
import { words, isRuImperative } from './copy.mjs';

const L = 'A-Za-zА-Яа-яЁё';
const wre = (list) => new RegExp(`(?<![${L}])(?:${list.join('|')})(?![${L}])`, 'iu');
export const low = (s) => String(s).toLowerCase().replace(/ё/g, 'е');

const P1 = ['я', 'меня', 'мне', 'мной', 'мо[йяеёи]', 'моего', 'моей', 'моему', 'моим', 'моих', 'мою', 'мо[её]м', 'мы',
  'нас', 'нам', 'нами', 'наш', 'наша', 'наше', 'наши', 'нашего', 'нашей', 'нашему', 'нашим', 'наших', 'нашу', 'нашем'];
const P2T = ['ты', 'тебя', 'тебе', 'тобой', 'тво[йяеёи]', 'твоего', 'твоей', 'твоему', 'твоим', 'твоих', 'твою',
  'тво[её]м'];
const P2V = ['вы', 'вас', 'вам', 'вами', 'ваш', 'ваша', 'ваше', 'ваши', 'вашего', 'вашей', 'вашему', 'вашим',
  'ваших', 'вашу', 'вашем'];
const PERSON = wre([...P1, ...P2T, ...P2V, 'давайте', 'давай']);
const TY = wre(P2T);
const VY = wre(P2V);
// Emotion / personality markers: a reference line almost always carries one of these (writing.md §8).
const INTERJ = wre(['ох', 'ах', 'эх', 'ух', 'уф', 'ой', 'эй', 'ну', 'хм', 'ура', 'ого', 'ага', 'брр', 'ха', 'фух',
  'увы', 'боже', 'господи', 'черт', 'вау', 'ай', 'тсс', 'ква', 'привет', 'здравствуйте', 'здравствуй', 'кажется',
  'кстати', 'ладно', 'пожалуй', 'похоже', 'смотрите', 'смотри', 'надо же', 'вот это да', 'добро пожаловать',
  'отлично', 'прекрасно', 'блестяще', 'готово', 'молодец', 'здорово', 'великолепно', 'чудесно', 'замечательно',
  'браво', 'умница', 'неплохо', 'спасибо', 'удачи', 'скорее', 'наконец', 'жаль', 'увы', 'рад', 'рада']);
const EMO = /[!?…]|\.\.\./;
const GREET = wre(['привет', 'здравствуйте', 'здравствуй', 'добро пожаловать', 'приятно познакомиться', 'рад',
  'рада', 'эй', 'прием', 'приём']);
const REASON = wre(['чтобы', 'для', 'ради', 'иначе', 'тогда', 'если', 'пока', 'потому', 'ведь', 'так как', 'а то',
  'поэтому', 'нужн[оаыен]*', 'надо', 'пора', 'давайте', 'давай', 'хватает', 'хочу', 'хочешь', 'хотите', 'помоги',
  'помогите', 'спаси', 'спасите', 'получи', 'получите', 'станет', 'станут', 'станешь', 'станете', 'сможете',
  'сможешь', 'можно', 'готов[оаы]?', 'проголодал[иа]сь', 'ждет', 'ждут', 'теперь']);
const DEICTIC = wre(['здесь', 'сюда', 'тут', 'этот', 'эту', 'это', 'эти', 'этой', 'его', 'ее', 'их', 'него', 'нее',
  'них', 'там', 'туда', 'вот']);
const STOP = new Set(['этот', 'эта', 'это', 'эти', 'этой', 'этого', 'тебя', 'тебе', 'твой', 'твоя', 'твое', 'твои',
  'него', 'нее', 'него', 'всех', 'всем', 'весь', 'вся', 'всё', 'все', 'всего', 'когда', 'тогда', 'теперь', 'сейчас',
  'здесь', 'чтобы', 'потом', 'затем', 'очень', 'можно', 'нужно', 'будет', 'будут', 'есть', 'было', 'была', 'были',
  'только', 'ещё', 'еще', 'уже', 'даже', 'тоже', 'также', 'пока', 'если', 'хотя', 'один', 'одна', 'одно', 'одну',
  'свой', 'своя', 'свои', 'свою', 'своего', 'того', 'тому', 'чего', 'чему', 'кого', 'кому', 'который', 'которая',
  'которые', 'нажми', 'нажмите', 'давайте', 'сюда', 'туда', 'снова', 'больше', 'меньше', 'много', 'мало', 'вашего',
  'нашего', 'наша', 'наши', 'ваши', 'ваша', 'вами', 'нами', 'перед', 'после', 'через', 'между', 'около', 'почти']);
const COHORT_NOT = new Set(['затем', 'потом', 'совсем', 'причем', 'всем', 'чем', 'тем', 'этим', 'ним', 'своим',
  'другим', 'каким', 'таким', 'нашим', 'вашим', 'твоим', 'моим', 'одним', 'всем', 'зачем', 'притом', 'кем', 'ничем']);
const OK_LATIN = /^(HP|XP|DPS|VIP|PVP|PVE|OK|FPS|VS|ID|UI|LV|LVL|AFK|PRO|MAX|MIN|NEW|x\d*|[A-Z])$/i;
const ENDINGS = ['ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ой', 'ей', 'ою', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов',
  'ев',
  'ую', 'юю', 'ая', 'яя', 'ые', 'ие', 'ый', 'ий', 'а', 'я', 'у', 'ю', 'е', 'ы', 'и', 'о', 'ь'];

// isRuImperative (copy.mjs) also takes past plurals in -ли and interjections like «Господи»; voice checks need
// fewer false orders than the telegraph check does.
const NOT_ORDER = new Set(['господи', 'боже', 'спасибо', 'пожалуйста', 'кстати', 'привет', 'теперь', 'зачем',
  'люди', 'дети', 'гости', 'кости', 'здесь', 'весь', 'есть', 'опять', 'путь', 'пусть', 'очень', 'чуть', 'сейчас']);
export const imp = (w) => isRuImperative(w) && !NOT_ORDER.has(low(w)) && !/(шли|гли|кли|[аеиоуыяюё]ли)$/.test(low(w));

export const sentences = (s) => String(s).replace(/\.\.\./g, '…').split(/(?<=[.!?…])\s+/)
  .map((x) => x.trim()).filter(Boolean);
/** Base of a Russian word: lower case, one inflection ending stripped (keeps >= 3 letters). */
export function base(w) {
  const l = low(w);
  for (const e of ENDINGS) if (l.endsWith(e) && l.length - e.length >= 3) return l.slice(0, -e.length);
  return l;
}
const content = (s) => words(s).filter((w) => w.length >= 4 && !STOP.has(low(w)) && !PERSON.test(w));
const firstWord = (s) => (words(String(s).replace(/^[«"„(]+/, ''))[0] ?? '');
const isCohort = (w) => /^[А-ЯЁ]/.test(w) && /(им|ем|ем)$/.test(low(w)) && w.length >= 5 && !COHORT_NOT.has(low(w));
const isFut2 = (w) => /(ешь|ёшь|ишь|ешься|ёшься|ишься)$/.test(low(w));
export const emotional = (t) => EMO.test(t) || INTERJ.test(t);
export const personal = (t) => PERSON.test(t) || words(t).some((w) => imp(w));
// A plural noun before a 3rd-person plural verb («Волки боятся», «Враги идут») is a subject, not an order.
const PLURAL_VERB = /(ют|ут|ят|ат|ются|ятся|утся|атся|или|али|ели|яли|ыли|ули)$/;
/** The order word a sentence starts with (imperative, «давайте», «Поторопим»), or ''. */
export function orderOf(s) {
  const ws = words(s).filter((w) => !/^(теперь|ну|а|сначала|просто|скорее|быстрее|пожалуйста)$/i.test(w));
  if (!ws.length || (ws[1] && PLURAL_VERB.test(low(ws[1])) && !/^давай/i.test(ws[0]))) return '';
  return imp(ws[0]) || /^давай(те)?$/i.test(ws[0]) || isCohort(ws[0]) ? ws[0] : '';
}
/** The line gives an order: some sentence starts with one. */
export const ordering = (t) => sentences(t).some((s) => orderOf(s));
const verbish = (s) => words(s).some((w) => imp(w)
  || /(ет|ют|ут|ит|ят|ат|ал|ял|ил|ел|ла|ли|ло|лся|лась|ется|ится|ются|ятся|утся|ешь|ишь|ет|ть|ться)$/.test(low(w)));

/** «X, и Y»: a clause, a comma and "и" + a clause with a verb. imperative: the head starts with an order or a
 *  2nd-person future ("Нажми «Вспышку», и …", "Вернёшься к огню, и …"). */
export function andResult(text) {
  for (const s of sentences(text)) {
    const m = s.match(/^(.+?),\s+и\s+(.+)$/u);
    if (!m || !verbish(m[2])) continue;
    const head = m[1].replace(/^(теперь|ну|а|просто|только|сначала|тогда)\s+/iu, '');
    const w0 = firstWord(head);
    const imperative = !!orderOf(head) || isFut2(w0);
    const quoted = /«[^»]+»/.test(head) && imperative;
    return { sentence: s, imperative, quoted, statement: !imperative && verbish(m[1]) };
  }
  return null;
}

/** A button named by its «label» and then explained (", и …", ": там …", " — …") instead of one action asked. */
function explainsButton(text) {
  for (const s of sentences(text)) {
    const m = s.match(/^(.*?)«([^»]+)»\s*(,\s+и\s+|:\s+|\s[—–]\s)(.+)$/u);
    if (!m) continue;
    const head = m[1].trim();
    if (!head || !words(head).some((w) => imp(w))) continue;
    if (/^чтобы/iu.test(m[4])) continue;
    return { sentence: s, label: m[2] };
  }
  return null;
}

/** The player's hero named in the third person (not as a vocative) inside a line that says "ты"/"вы" or orders. */
function heroThirdPerson(text, heroes) {
  if (!heroes?.length) return null;
  const second = TY.test(text) || VY.test(text) || ordering(text);
  if (!second) return null;
  for (const h of heroes) {
    const st = base(h).slice(0, Math.max(3, base(h).length));
    const re = new RegExp(`(^|[^${L}])(${st}[${L}]*)([^${L}]|$)`, 'giu');
    for (const m of String(text).matchAll(re)) {
      const at = m.index + m[1].length;
      const before = String(text).slice(0, at).trimEnd();
      const after = String(text).slice(at + m[2].length).trimStart();
      const vocative = ((!before || /[.!?…,:]$/.test(before)) && /^([,!…]|\.\.\.)/.test(after))
        || (/,$/.test(before) && /^[,.!?…]/.test(after));
      // «вы отличный губернатор», «Вы, должно быть, тот самый доктор»: the role as a predicate of "вы/ты".
      const predicate = new RegExp(`(^|[^${L}])(ты|вы)([^${L}]+[${L}-]+){0,4}[^${L}]*$`, 'iu').test(before);
      if (!vocative && !predicate) return m[2];
    }
  }
  return null;
}

/**
 * Robotic / unclear checks of one line. ctx: {kind: instruction|info|line|label|narration, speakerKind:
 * character|system|narrator|'', heroes: [names], latinOk: [words]}. Returns [{level, id, msg}].
 */
export function lintVoice(text, ctx = {}) {
  const out = [];
  const add = (level, id, msg) => out.push({ level, id, msg });
  // [placeholders] keep their Cyrillic words (a bracketed name still reads as a name), lose Latin variables.
  const t = String(text ?? '').replace(/&\w+;/g, ' ').replace(/\[[^\]]*\]/g, (m) => (/[А-Яа-яЁё]/.test(m)
    ? m.slice(1, -1) : '')).replace(/\s+/g, ' ').trim();
  if (!t || !/[А-Яа-яЁё]/.test(t)) return out;
  const kind = ctx.kind ?? 'info';
  const ws = words(t);
  const latin = ws.filter((w) => /^[A-Za-z]/.test(w) && !OK_LATIN.test(w) && !(ctx.latinOk ?? []).includes(w));
  if (latin.length) add('FAIL', 'latin_in_ru', `Latin-script word(s) in a Russian line (${latin.join(', ')}): a name`
    + ' typed into the string instead of its localized name (D9: Backpack Brawl, Path of Kings shipped this defect)');
  if (/[≥≤≠]/.test(t)) add('FAIL', 'math_sign', 'a maths sign (≥ ≤ ≠) where a player expects words: «редкий и лучше»');
  else if (/[×x]\s?\d+([.,]\d+)?\s+[а-яё]{3,}\s+[а-яё]{3,}/iu.test(t)) {
    add('WARN', 'math_sign', 'a multiplier on a noun phrase («×0.7 сила тварей»): say it as ↑/↓ or in words');
  }
  if (kind === 'label' || ws.length < 3) return out;
  const btn = explainsButton(t);
  const ar = andResult(t);
  if (btn) add('FAIL', 'explains_button', `"${btn.sentence}": the «${btn.label}» button is explained, not one action`
    + ' asked with its reason; say why first, then the one action («Твари близко! Ослепи их «Вспышкой».»)');
  else if (ar?.imperative) add('FAIL', 'and_result', `"${ar.sentence}": the «сделай X, и Y» template reads as a`
    + ' robot; give the reason or feeling first, then the action («Пока пшеница зреет, давайте…»)');
  const hero = heroThirdPerson(t, ctx.heroes);
  if (hero) add('FAIL', 'hero_third_person', `"${hero}" in the third person inside a line that talks to the player:`
    + ' one voice per line — «ты пойдёшь», or the hero says it himself');
  if (ctx.speakerKind === 'character' && !emotional(t) && !personal(t)
    && !sentences(t).some((s) => isCohort(firstWord(s)))) {
    add('FAIL', 'mentor_rule', 'a character recites a rule with no person, feeling or reason in it: let them want'
      + ' something («Нам нужна древесина…»), react («Ух!») or address the player');
  }
  if (/^[яЯ]\s+[А-ЯЁ][а-яё-]+\s*,\s*[а-яё]/u.test(sentences(t)[0] ?? '') && !GREET.test(t) && !EMO.test(t)) {
    add('FAIL', 'cold_intro', 'a business-card self-introduction («Я Имя, должность.»): greet first and show a'
      + ' feeling («Привет! Я Эрни, рад вас видеть!»)');
  }
  for (const s of sentences(t)) {
    if (/^(ты|вы|Ты|Вы)\s+(—\s+)?[А-ЯЁ][а-яё-]+\.$/u.test(s)) add('FAIL', 'class_label', `"${s}": the player named as a`
      + ' class label; give the role as a plea or a vocative («Доктор, вы наша последняя надежда!»)');
  }
  if (kind === 'instruction' && (ctx.kindGiven || ctx.speakerKind !== 'character') && /\?/.test(t)) {
    add('FAIL', 'question_instruction', 'an instruction that asks a question: instructions never question (D3)');
  }
  const seen = new Map();
  for (const w of content(t)) seen.set(base(w), (seen.get(base(w)) ?? 0) + 1);
  const twice = [...seen].filter(([b, n]) => n >= 2 && b.length >= 3).map(([b]) => b);
  if (twice.length && sentences(t).length <= 2) add('WARN', 'noun_twice', `the same word twice in one short line`
    + ` (${twice.join(', ')}): use a pronoun or say it once`);
  return out;
}

export const HELPERS = { content, sentences, base, emotional, personal, verbish, ordering, orderOf, REASON, DEICTIC,
  TY, VY };
