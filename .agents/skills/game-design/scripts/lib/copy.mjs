// copy.mjs - checks for player-facing text (UI, tutorial, cutscene lines), Russian first, English basic.
// What it catches is the "telegraph" style that ships when "short" is read as "drop the verb": dash/dot
// fragments ("Донёс — всё твоё. К огню — тратить"), an instruction without a verb, a dot-list used as a
// sentence, CAPS words in prose, [placeholders] left in a build. It cannot judge meaning: that is the blind read
// (design blind). Rules and examples: references/writing.md. The godot-tutorial skill vendors this file
// (scripts/lib/copy.mjs) - keep the two identical.
export const COPY_VERSION = '2';

const DASH = /\s[—–]\s|\s-\s/;
const SPLIT = /\s[—–]\s|\s-\s|\s·\s|[.!?;:…]+\s+|[.!?…]+$/;
const WORD = /[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё'’-]*/g;
const STAT = /^[\s+\-−×x%:\d.,/]*$|^[+\-−×]?\d/;
const CYR = /[А-Яа-яЁё]/;
// Imperatives (informal and formal) a game says to the player; the heuristic below covers the rest.
const RU_IMPERATIVE = new Set(['нажми', 'нажмите', 'держи', 'держите', 'выбери', 'выберите', 'открой', 'откройте',
  'надень', 'наденьте', 'иди', 'идите', 'вернись', 'вернитесь', 'зажги', 'зажгите', 'возьми', 'возьмите', 'собери',
  'соберите', 'сдай', 'сдайте', 'неси', 'несите', 'смотри', 'смотрите', 'коснись', 'коснитесь', 'тапни', 'жми',
  'крути', 'покрути', 'потяни', 'проведи', 'используй', 'используйте', 'улучши', 'улучшите', 'закали', 'построй',
  'попробуй', 'попробуйте', 'отправляйся', 'ступай', 'подожди', 'беги', 'бей', 'ударь', 'забери', 'заберите',
  'купи', 'продай', 'поставь', 'перетащи', 'выбирай', 'следи', 'береги', 'поверни', 'дойди', 'загляни', 'прими']);
// Words that end like an imperative but are nouns/adjectives games use a lot (false positives of the heuristic).
const RU_NOT_VERB = new Set(['угли', 'огни', 'твари', 'дни', 'деньги', 'ключи', 'сумки', 'вещи', 'пути', 'сети',
  'земли', 'двери', 'ночи', 'тени', 'души', 'дары', 'свечи', 'путь', 'огонь', 'тень', 'ночь', 'жизнь', 'смерть',
  'связь', 'цель', 'соль', 'боль', 'край', 'бой', 'рой', 'мой', 'твой', 'свой', 'новый', 'старый', 'злой', 'рай',
  'дух', 'страж', 'маяки', 'шаги', 'враги', 'монеты', 'другой', 'такой', 'какой', 'большой', 'синий', 'зимний',
  'и', 'или', 'ли', 'зачем', 'при', 'от', 'до', 'по', 'за', 'на', 'же', 'уже', 'ещё', 'еще', 'почти', 'свои', 'мои',
  'твои', 'эти', 'те', 'все', 'всё', 'они']);
const EN_IMPERATIVE = /\b(tap|press|hold|drag|swipe|choose|pick|select|open|equip|go|return|light|collect|use|upgrade|try|wait|move|keep|spend|claim|watch|aim|dodge|attack|build|buy|sell|place|follow|find|reach|turn)\b/i;
const OK_CAPS = new Set(['HP', 'XP', 'DPS', 'VIP', 'PVP', 'PVE', 'OK', 'FPS']);

export const words = (s) => String(s).match(WORD) ?? [];
const lower = (w) => w.toLowerCase().replace(/ё/g, 'е');

/** Fragments of a line split by dashes, middle dots and sentence ends; pure numbers/stats are dropped. */
export function fragments(text) {
  return String(text).split(SPLIT).map((f) => f.trim()).filter((f) => f && !STAT.test(f) && words(f).length);
}

/** True when a word looks like a Russian imperative (list, else ending -и/-ите/-й/-йте/-ь/-ьте/-сь/-тесь). */
export function isRuImperative(w) {
  const l = lower(w);
  if (RU_IMPERATIVE.has(l)) return true;
  if (RU_NOT_VERB.has(l) || l.length < 4) return false;
  return /(ите|йте|ьте|тесь|йся|йтесь|ись|ись|[^аеиоуыэюяь]и|[аеоуюя]й|[^аеиоуыэюя]ь)$/.test(l)
    && !/(ость|ость|ель|арь|ырь|ний|ный|ший|кий|гий|хий|ой|ей|ий|ти)$/.test(l);
}

const hasRuVerb = (text) => words(text).some((w) => isRuImperative(w)
  || /(ть|ться|ешь|ет|ут|ют|ит|ат|ят|ем|им|ете|ите|ёт|ёшь|ишь|ал|ял|ил|ел|ла|ли|ло|лся|лась|йся|ется|ится|ются|ятся|утся)$/i
    .test(w) && !RU_NOT_VERB.has(lower(w)));

/**
 * Checks one text. kind: "instruction" (tells the player to do something: gated tutorial steps, hints),
 * "info" (explains: soft steps, toasts, descriptions), "label" (buttons, chips, titles), "line" (spoken).
 * opts: {release (placeholders FAIL), max (chars)}. Returns [{level, id, msg}].
 */
export function lintLine(text, kind = 'info', opts = {}) {
  const out = [];
  const add = (level, id, msg) => out.push({ level, id, msg });
  const t = String(text ?? '').trim();
  if (!t) return out;
  if (/\[[^\]]*\]/.test(t)) add(opts.release ? 'FAIL' : 'WARN', 'placeholder', 'text still in [brackets] (owner placeholder)');
  const plain = t.replace(/[[\]]/g, '');
  const ru = CYR.test(plain);
  const frs = fragments(plain);
  const short = frs.filter((f) => words(f).length <= 3);
  const dashes = (plain.match(/\s[—–]\s/g) ?? []).length;
  if (kind !== 'label') {
    // Short exclamations split by ! ? … («Готово! Теперь соберите молоко.», «Скорее! Мятежники уже близко!») are
    // living speech, not telegraph: v1 failed 7.4 % of the first-session lines of 8 top-grossing games on them.
    // Telegraph = verbless fragments glued by dashes, colons, middle dots or full stops.
    const glued = /\s[—–]\s|\s-\s|\s·\s|:\s/.test(plain);
    const spoken = ru && !glued && (/[!?…]|\.\.\./.test(plain) || frs.every((f) => hasRuVerb(f)));
    if (dashes >= 2) add('FAIL', 'telegraph', `${dashes} dashes in one line: say it as a sentence, not as fragments`);
    else if (frs.length >= 2 && short.length === frs.length && !spoken) {
      add('FAIL', 'telegraph', `${frs.length} fragments of <= 3 words ("${frs.join('" / "')}"): write one sentence with`
        + ' a verb that says what to do and why');
    }
    const m = plain.match(/\s[—–]\s+([A-Za-zА-Яа-яЁё]+)(\s+[A-Za-zА-Яа-яЁё]+)?\s*[.!]?$/);
    if (m && ru && /(ть|ти|чь|ться)$/i.test(m[1]) && !RU_NOT_VERB.has(lower(m[1]))) add('FAIL', 'dash_infinitive', `"— ${m[1]}": an infinitive after a`
      + ' dash reads as an order from a robot; use the imperative in a full sentence');
  }
  if (kind === 'instruction') {
    const verb = ru ? words(plain).some(isRuImperative) : EN_IMPERATIVE.test(plain);
    if (!verb) add('FAIL', 'instruction_verb', 'an instruction without an imperative verb: name the action ("Нажми …",'
      + ' "Держи …") and the thing on screen');
  } else if (kind === 'info' && ru && words(plain).length >= 3 && !hasRuVerb(plain)) {
    add('WARN', 'no_verb', 'no verb at all: a line that explains needs one ("Масло горит, пока ты идёшь")');
  }
  if (kind !== 'label' && /\s·\s/.test(plain)) {
    const prose = plain.split(/\s·\s/).some((p) => !STAT.test(p.trim()) && (words(p).length >= 3 || hasRuVerb(p)));
    if (prose) add('FAIL', 'dot_prose', 'a "·" list used as a sentence: dots separate stats and names, not phrases');
  }
  const caps = words(plain).filter((w) => w.length >= 3 && w === w.toUpperCase() && !OK_CAPS.has(w));
  if (caps.length && kind !== 'label') add('WARN', 'caps', `CAPS in prose (${caps.join(', ')}): reads as shouting`);
  const max = Number(opts.max ?? 0);
  if (max && plain.length > max) add('FAIL', 'length', `${plain.length} chars > ${max}`);
  if (words(plain).length > 22) add('WARN', 'long', `${words(plain).length} words: split it or show instead`);
  return out;
}

/** Normalized form for "same message twice" checks. */
export const norm = (s) => lower(String(s).replace(/[[\]«»"'.,!?…:;—–·\s-]+/g, ' ').trim());
