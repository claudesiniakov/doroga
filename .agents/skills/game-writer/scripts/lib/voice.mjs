// voice.mjs - natural speech, character voice, and robotic-template detectors (RU + EN).
import { words } from './slots.mjs';

const L = 'A-Za-zА-Яа-яЁё';
const wre = (arr) => new RegExp(`(?<![${L}])(?:${arr.join('|')})(?![${L}])`, 'iu');
export const low = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е');

const CYR = /[А-Яа-яЁё]/;
const STAT = /^[\s+\-−×x%:\d.,/→←↑↓]*$|^[+\-−×]?\d/;
const SPLIT = /\s[—–]\s|\s-\s|\s·\s|[.!?;:…]+\s+|[.!?…]+$/;

const P1 = ['я', 'меня', 'мне', 'мной', 'мо[йяеёи]', 'мы', 'нас', 'нам', 'нами', 'наш', 'наша', 'наше', 'наши'];
const P2T = ['ты', 'тебя', 'тебе', 'тобой', 'тво[йяеёи]', 'твоего', 'твоей', 'твоему', 'твоим', 'твоих', 'твою'];
const P2V = ['вы', 'вас', 'вам', 'вами', 'ваш', 'ваша', 'ваше', 'ваши', 'вашего', 'вашей', 'вашему', 'вашим', 'вашу'];
export const TY = wre(P2T);
export const VY = wre(P2V);
const PERSON = wre([...P1, ...P2T, ...P2V, 'давайте', 'давай']);

const EMO = /[!?…]|\.\.\./;
const INTERJ = wre([
  'ох', 'ах', 'эх', 'ух', 'уф', 'ой', 'эй', 'ну', 'хм', 'ура', 'ого', 'ага', 'брр', 'фух', 'увы',
  'привет', 'здравствуй', 'здравствуйте', 'кажется', 'похоже', 'ладно', 'смотри', 'смотрите',
  'отлично', 'готово', 'молодец', 'здорово', 'спасибо', 'удачи', 'скорее', 'наконец', 'жаль', 'рад', 'рада',
  'живой', 'живая', 'с возвращением', 'другое дело', 'рискнёшь', 'рискнешь',
]);
const GREET = wre(['привет', 'здравствуй', 'здравствуйте', 'добро пожаловать', 'рад', 'рада', 'живой', 'с возвращением']);

const RU_IMPERATIVE = new Set([
  'нажми', 'нажмите', 'держи', 'держите', 'выбери', 'выберите', 'открой', 'откройте', 'надень', 'наденьте',
  'иди', 'идите', 'вернись', 'вернитесь', 'зажги', 'зажгите', 'возьми', 'возьмите', 'собери', 'соберите',
  'сдай', 'сдайте', 'неси', 'несите', 'тащи', 'тащите', 'смотри', 'смотрите', 'коснись', 'тапни', 'жми',
  'улучши', 'улучшите', 'закали', 'построй', 'попробуй', 'отправляйся', 'беги', 'бей', 'ударь', 'забери',
  'загляни', 'передохни', 'ослепи', 'пробейся', 'возвращайся', 'зажми',
]);
const RU_NOT_VERB = new Set([
  'угли', 'огни', 'твари', 'дни', 'деньги', 'ключи', 'сумки', 'вещи', 'пути', 'двери', 'ночи', 'тени',
  'путь', 'огонь', 'тень', 'ночь', 'жизнь', 'смерть', 'цель', 'боль', 'край', 'бой', 'мой', 'твой', 'свой',
  'новый', 'старый', 'дух', 'страж', 'маяки', 'шаги', 'враги', 'монеты', 'люди', 'дети', 'кости', 'здесь',
  'весь', 'есть', 'опять', 'пусть', 'очень', 'сейчас', 'теперь', 'зачем', 'привет', 'спасибо', 'кстати',
]);

const STOP = new Set([
  'этот', 'эта', 'это', 'эти', 'этой', 'этого', 'тебя', 'тебе', 'твой', 'твоя', 'твое', 'твои',
  'весь', 'вся', 'всё', 'все', 'когда', 'тогда', 'теперь', 'сейчас', 'здесь', 'чтобы', 'потом',
  'очень', 'можно', 'нужно', 'будет', 'будут', 'есть', 'было', 'была', 'были', 'только', 'ещё',
  'еще', 'уже', 'даже', 'тоже', 'пока', 'если', 'хотя', 'один', 'одна', 'одно', 'одну', 'свой',
  'своя', 'свои', 'свою', 'сюда', 'туда', 'снова', 'больше', 'меньше', 'много', 'мало', 'либо',
  'там', 'тут', 'где', 'внутри', 'рядом', 'перед', 'после', 'через', 'почти', 'впереди',
]);

const ENDINGS = [
  'ями', 'ами', 'ого', 'его', 'ому', 'ему', 'ой', 'ей', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев',
  'ую', 'юю', 'ая', 'яя', 'ые', 'ие', 'ый', 'ий', 'ешь', 'ишь', 'ет', 'ит', 'ут', 'ют', 'ат', 'ят',
  'а', 'я', 'у', 'ю', 'е', 'ы', 'и', 'о', 'ь',
];

const OK_LATIN = /^(HP|XP|DPS|VIP|PVP|PVE|OK|FPS|VS|ID|UI|LV|LVL|AFK|PRO|MAX|MIN|NEW|CTA|x\d*|[A-Z])$/i;
const OK_CAPS = new Set(['HP', 'XP', 'DPS', 'VIP', 'PVP', 'PVE', 'OK', 'FPS', 'CTA']);

export const sentences = (s) => String(s ?? '').replace(/\.\.\./g, '…').split(/(?<=[.!?…])\s+/).map((x) => x.trim()).filter(Boolean);

export function base(w) {
  const l = low(w);
  for (const e of ENDINGS) {
    if (l.endsWith(e) && l.length - e.length >= 3) return l.slice(0, -e.length);
  }
  return l;
}

export const contentWords = (s) => words(s).filter((w) => w.length >= 4 && !STOP.has(low(w)) && !PERSON.test(w));

export function isRuImperative(w) {
  const l = low(w);
  if (RU_IMPERATIVE.has(l)) return true;
  if (RU_NOT_VERB.has(l) || l.length < 4) return false;
  if (/(шли|гли|кли|[аеиоуыяюё]ли)$/.test(l)) return false;
  return /(ите|йте|ьте|тесь|йся|йтесь|ись|[^аеиоуыэюяь]и|[аеоуюя]й|[^аеиоуыэюя]ь)$/.test(l)
    && !/(ость|ель|арь|ырь|ний|ный|ший|кий|гий|хий|ой|ей|ий|ти)$/.test(l);
}

const hasRuVerb = (text) => words(text).some((w) =>
  isRuImperative(w) ||
  (/(ть|ться|ешь|ет|ут|ют|ит|ат|ят|ем|им|ете|ите|ёт|ёшь|ишь|ал|ял|ил|ел|ла|ли|ло|лся|лась|йся|ется|ится|ются|ятся|утся)$/i.test(w)
    && !RU_NOT_VERB.has(low(w)))
);

export const emotional = (t) => EMO.test(t) || INTERJ.test(t);
export const personal = (t) => PERSON.test(t) || words(t).some(isRuImperative);

export function orderOf(s) {
  const ws = words(s).filter((w) => !/^(теперь|ну|а|сначала|просто|скорее|быстрее|пожалуйста)$/i.test(w));
  if (!ws.length) return '';
  if (ws[1] && /(ют|ут|ят|ат|ются|ятся|утся|атся|или|али|ели|яли|ыли|ули)$/.test(low(ws[1])) && !/^давай/i.test(ws[0])) return '';
  return isRuImperative(ws[0]) || /^давай(те)?$/i.test(ws[0]) ? ws[0] : '';
}

export const ordering = (t) => sentences(t).some((s) => orderOf(s));

const firstWord = (s) => words(String(s).replace(/^[«"„(]+/, ''))[0] ?? '';

export function andResult(text) {
  for (const s of sentences(text)) {
    const m = s.match(/^(.+?),\s+и\s+(.+)$/u);
    if (!m || !hasRuVerb(m[2])) continue;
    const head = m[1].replace(/^(теперь|ну|а|просто|только|сначала|тогда)\s+/iu, '');
    const w0 = firstWord(head);
    const imperative = !!orderOf(head) || /(ешь|ёшь|ишь|ешься|ёшься|ишься)$/i.test(low(w0));
    if (imperative) return { sentence: s, imperative: true };
  }
  return null;
}

function explainsButton(text) {
  for (const s of sentences(text)) {
    const m = s.match(/^(.*?)«([^»]+)»\s*(,\s+и\s+|:\s+|\s[—–]\s)(.+)$/u);
    if (!m) continue;
    if (!m[1].trim() || !words(m[1]).some(isRuImperative)) continue;
    if (/^чтобы/iu.test(m[4])) continue;
    return { sentence: s, label: m[2] };
  }
  return null;
}

function heroThirdPerson(text, heroes) {
  if (!heroes?.length) return null;
  if (!(TY.test(text) || VY.test(text) || ordering(text))) return null;
  for (const h of heroes) {
    const st = base(h).slice(0, Math.max(3, base(h).length));
    const re = new RegExp(`(^|[^${L}])(${st}[${L}]*)([^${L}]|$)`, 'giu');
    for (const m of String(text).matchAll(re)) {
      const at = m.index + m[1].length;
      const before = String(text).slice(0, at).trimEnd();
      const after = String(text).slice(at + m[2].length).trimStart();
      const vocative = ((!before || /[.!?…,:]$/.test(before)) && /^([,!…]|\.\.\.)/.test(after)) || (/,$/.test(before) && /^[,.!?…]/.test(after));
      const predicate = new RegExp(`(^|[^${L}])(ты|вы)([^${L}]+[${L}-]+){0,4}[^${L}]*$`, 'iu').test(before);
      if (!vocative && !predicate) return m[2];
    }
  }
  return null;
}

/**
 * Voice & robotic-template checks on one line.
 * ctx: { slot, speakerKind, heroes, latinOk }
 */
export function lintVoice(text, ctx = {}) {
  const out = [];
  const add = (level, id, msg) => out.push({ level, id, fixType: 'Copy', msg });
  const t = String(text ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return out;

  const slot = ctx.slot ?? 'info';
  const isLabel = ['button', 'cta', 'cta_sub', 'hud', 'tag', 'chip', 'title', 'banner', 'lock', 'card_title'].includes(slot);
  const ws = words(t);
  const ru = CYR.test(t);

  // Math signs in prose
  if (/[≥≤≠]/.test(t)) {
    add('FAIL', 'math_sign', 'Math symbol (≥ ≤ ≠) in player text — write plain words («Редкий и выше»)');
  } else if (/[×x]\s?\d+([.,]\d+)?\s+[а-яё]{3,}\s+[а-яё]{3,}/iu.test(t)) {
    add('WARN', 'math_sign', 'Multiplier on a noun phrase («×0.7 сила тварей») — write in words or ↑/↓');
  }

  // Latin words leaked into Russian strings
  if (ru) {
    const latin = ws.filter((w) => /^[A-Za-z]/.test(w) && !OK_LATIN.test(w) && !(ctx.latinOk ?? []).includes(w));
    if (latin.length) {
      add('FAIL', 'latin_in_ru', `Untranslated Latin word(s) inside Russian text (${latin.join(', ')})`);
    }
  }

  if (isLabel || ws.length < 3) return out;

  // Telegraph fragments & dash-infinitive
  if (ru) {
    const frs = t.split(SPLIT).map((f) => f.trim()).filter((f) => f && !STAT.test(f) && words(f).length);
    const short = frs.filter((f) => words(f).length <= 3);
    const dashes = (t.match(/\s[—–]\s/g) ?? []).length;
    const glued = /\s[—–]\s|\s-\s|\s·\s|:\s/.test(t);
    const spoken = !glued && (/[!?…]|\.\.\./.test(t) || frs.every((f) => hasRuVerb(f)));
    if (dashes >= 2) {
      add('FAIL', 'telegraph_dash', `${dashes} dashes in one line — write a natural sentence instead of fragments`);
    } else if (frs.length >= 2 && short.length === frs.length && !spoken) {
      add('FAIL', 'telegraph_dash', `Telegraph fragments ("${frs.join('" / "')}") — write a natural sentence with a verb`);
    }
    const inf = t.match(/\s[—–]\s+([А-Яа-яЁё]+)(\s+[А-Яа-яЁё]+)?\s*[.!]?$/u);
    if (inf && /(ть|ти|чь|ться)$/i.test(inf[1]) && !RU_NOT_VERB.has(low(inf[1]))) {
      add('FAIL', 'dash_infinitive', `"— ${inf[1]}": infinitive after a dash reads robotic — use a natural imperative`);
    }
  }

  // Robotic templates («Нажми «X», и Y» / explaining buttons)
  if (ru) {
    const btn = explainsButton(t);
    const ar = andResult(t);
    if (btn) {
      add('FAIL', 'explains_button', `Explains button «${btn.label}» instead of giving a human reason + action`);
    } else if (ar) {
      add('FAIL', 'and_result', `Robotic «сделай X, и Y» template ("${ar.sentence}") — lead with feeling/reason or vary structure`);
    }

    // Hero in 3rd person inside a «ты»/«вы» line
    const hero = heroThirdPerson(t, ctx.heroes);
    if (hero) {
      add('FAIL', 'hero_third_person', `"${hero}" in 3rd person inside a «ты»/«вы» line — keep one consistent voice`);
    }

    // Business-card intro & class label
    if (/^[яЯ]\s+[А-ЯЁ][а-яё-]+\s*,\s*[а-яё]/u.test(sentences(t)[0] ?? '') && !GREET.test(t) && !EMO.test(t)) {
      add('FAIL', 'cold_intro', 'Cold business-card intro («Я Имя, должность.») — greet or react to the moment first');
    }
    for (const s of sentences(t)) {
      if (/^(ты|вы|Ты|Вы)\s+(—\s+)?[А-ЯЁ][а-яё-]+\.$/u.test(s)) {
        add('FAIL', 'class_label', `"${s}" labels the player as a class — use a vocative or plea instead`);
      }
    }

    // Instruction asking a question
    if (slot === 'tutorial' && /\?/.test(t)) {
      add('FAIL', 'question_instruction', 'Tutorial instruction asks a question — give a clear direction');
    }

    // CAPS shouting inside prose
    const caps = ws.filter((w) => w.length >= 3 && w === w.toUpperCase() && !OK_CAPS.has(w) && /[А-ЯA-Z]/.test(w));
    if (caps.length && slot !== 'button' && slot !== 'cta') {
      add('WARN', 'caps_in_prose', `ALL CAPS in prose (${caps.join(', ')})`);
    }
  }

  return out;
}
