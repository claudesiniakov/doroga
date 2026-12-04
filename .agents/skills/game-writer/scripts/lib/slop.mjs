// slop.mjs - deterministic detectors for AI-slop and developer-dump UI copy (RU + EN).
// Directly calibrated on real game-screenshot defects and clean game-native rewrites.
import { words } from './slots.mjs';

const CYR = /[А-Яа-яЁё]/;
const L = 'A-Za-zА-Яа-яЁё';
const WB_L = `(?<![${L}])`;
const WB_R = `(?![${L}])`;
const ure = (src, flags = 'iu') => new RegExp(src.replace(/\\B</g, WB_L).replace(/\\B>/g, WB_R), flags);

const TIMER_OR_FRAC = /\b\d{1,3}\s*[:/]\s*\d{1,3}\b/;
const STAT_ONLY = /^[\s+\-−×x%:\d.,/→←↑↓❤️⚔️🛡️🪙💧🔥⚡⭐🏆🔒✅🧳⛑️]+$/u;
const HIERARCHY_HEAD = ure('^\\B<(глава|этап|акт|уровень|ур\\.?|день|волна|зона|шаг|chapter|stage|act|level|lv\\.?|day|wave)\\B>\\s*\\d*');

// Common Russian imperatives found on lock badges / stiff directives
const RU_LOCK_IMP = ure('^(зажги|открой|построй|убей|победи|найди|собери|выкуй|пробуди|активируй|разблокируй|исследуй|заверши)\\B>', 'u');
const EN_LOCK_IMP = /^(light|open|build|kill|defeat|find|collect|forge|wake|activate|unlock|explore)\b/;

// Over-explaining obvious tails («Добыча уцелела, она твоя»)
const OVER_EXPLAIN_RU = [
  ure(',\\s*(?:она|он|оно|они)\\s+(?:тво[яйёи]|ваш[аеи]?|у\\s+тебя|теперь\\s+тво[яйёи])\\B>'),
  ure('(?:,|\\s[—–]\\s)\\s*теперь\\s+(?:это|он[аои]?)\\s+(?:тво[яйёи]|ваш[аеи]?|в\\s+сумке|в\\s+инвентаре|доступн[оаы]?|можно\\s+использовать)\\B>'),
  ure(',\\s*(?:и\\s+)?(?:ты\\s+можешь|вы\\s+можете)\\s+(?:её|ее|его|их)\\s+(?:использовать|забрать|потратить)\\B>'),
];
const OVER_EXPLAIN_EN = [
  /,\s*(?:it\s+is|it's|they\s+are|they're)\s+yours\b/i,
  /,\s*(?:now\s+)?(?:it\s+is|it's)\s+in\s+your\s+(?:bag|inventory)\b/i,
  /,\s*ready\s+(?:to\s+be\s+used|for\s+you\s+to\s+use)\b/i,
];

// Bureaucratic Russian / GPT-English calques
const BUREAUCRATIC_RU = [
  { re: ure('безопасн(?:ый|ого)\\s+ночлег(?:,?\\s+где\\s+(?:ты|вы)\\s+восстанови(?:шь|те))?'), hint: 'use live wording («привал», «передохнуть и восстановить ❤️»)' },
  { re: ure('где\\s+(?:ты|вы)\\s+восстанови(?:шь|те)\\s+здоровье\\B>'), hint: 'replace verbose clause with «передохнуть (❤️)» or «подлечиться»' },
  { re: ure('позволяет\\s+(?:тебе|вам)\\s+(?:увеличить|повысить|получить|использовать|восстановить|открыть)\\B>'), hint: 'drop «позволяет» — state the effect directly («+10% к урону»)' },
  { re: ure('успешно\\s+(?:получен|выполнен|добавлен|завершён|завершен|приобретён|приобретен|улучшен)'), hint: 'drop bureaucratic «успешно»' },
  { re: ure('получить\\s+доступ\\s+к\\B>'), hint: 'replace «получить доступ к» with «открыть»' },
  { re: ure('\\B<данн(?:ый|ая|ое|ые|ого|ой|ому|ом|ую)\\s+(?:действие|предмет|слот|режим|этап|улучшение|объект|экран|функция)\\B>'), hint: 'drop officialese «данный»' },
  { re: ure('\\B<в\\s+рамках\\s+(?:похода|боя|игры|забега|сессии)\\B>'), hint: 'drop officialese «в рамках»' },
  { re: ure('\\B<(?:осуществить|произвести)\\s+(?:улучшение|закалку|оплату|покупку|переход|выбор)\\B>'), hint: 'use a live verb instead of «осуществить/произвести»' },
  { re: ure('\\B<необходимо\\s+(?:выполнить|завершить|собрать|получить)\\B>'), hint: 'too formal; use natural game phrasing' },
  { re: ure('\\B<отсутствуют\\s+(?:предметы|ресурсы|монеты|средства)\\B>'), hint: 'use «Пусто» or «Не хватает монет»' },
];
const BUREAUCRATIC_EN = [
  { re: /safe\s+lodging\s+where\s+you\s+will\s+restore/i, hint: 'use punchy card copy («rest & heal ❤️»)' },
  { re: /\ballows\s+you\s+to\s+(?:utilize|acquire|increase|restore|access)/i, hint: 'state the effect directly' },
  { re: /\bsuccessfully\s+(?:acquired|obtained|completed|added|upgraded|equipped)/i, hint: 'drop corporate «successfully»' },
  { re: /\bin\s+order\s+to\s+proceed\b/i, hint: 'cut corporate filler' },
  { re: /\bno\s+items\s+(?:are\s+)?present\s+in\s+this\s+slot/i, hint: 'just write «Empty»' },
];

// Stiff inverted directive («Добычу теперь неси сюда.»)
const STIFF_DIRECTIVE_RU = [
  ure('(?:^|[.!?…]\\s+)[А-ЯЁ][а-яё]{3,}(?:у|ю|ы|и|а|я)\\s+(?:теперь|сейчас|тут|сюда|здесь)\\s+(?:неси|тащи|трать|бей|жми|клади|ставь|сдай|отдай|используй)\\B>', 'u'),
  ure('(?:^|[.!?…]\\s+)(?:добычу|монеты|трофеи|ресурсы|вещи|лут)\\s+(?:неси|сдавай|трать|клади)\\s+(?:сюда|тут|здесь)\\B>'),
];

// Meta-objective framing («Твоя цель — ...»)
const META_OBJ_RU = /^(?:твоя|ваша)\s+(?:цель|задача)\s*[—–:\-]|^цель\s+(?:игрока|миссии|похода|игры)\s*[—–:\-]/iu;
const META_OBJ_EN = /^(?:your\s+(?:goal|objective|mission)\s+(?:is\s+to\b|:)|(?:player\s+)?objective\s*:)/i;

// Developer schema dump («закалка 1: +10% здоровья и урона»)
const DEV_DUMP = /^[а-яёa-z][а-яёa-z\s-]{2,18}\s+\d+\s*:\s*[+\-−×]?\d+%?/iu;

// Tutorial milestone ordinals in speech («Монет хватит на первую закалку»)
const TUT_ORDINAL_RU = ure('\\B<(?:хватит|хватает|нужно|пора|время|готов[оаы]?|достаточно)\\B>[^.!?]{0,24}\\B<(?:на\\s+перв(?:ую|ый|ое)|для\\s+перв(?:ой|ого)|к\\s+перв(?:ой|ому))\\s+(?:закалк|улучшен|апгрейд|прокачк|ковк|покупк|сборк)');
const TUT_ORDINAL_EN = /\b(?:enough|ready|time)\b[^.!?]{0,24}\bfor\s+(?:your|the)\s+first\s+(?:upgrade|temper|enhancement|craft|purchase)\b/i;

// Purple AI fantasy prologue clichés
const PURPLE_LORE_RU = /(?:землю|мир)\s+накрыла\s+тьма|древн(?:ее|яя)\s+(?:зло|тьма)\s+пробудил|судьба\s+мира\s+в\s+(?:твоих|ваших)\s+руках|в\s+мире,\s+поглощ(?:ё|е)нном|отправляйся\s+в\s+эпическ/iu;
const PURPLE_LORE_EN = /ancient\s+(?:darkness|evil)\s+(?:fell|awoke|has\s+risen)|fate\s+of\s+the\s+world\s+(?:lies|rests)\s+in\s+your\s+hands|embark\s+on\s+an\s+epic\s+journey/i;

// Mechanical lore + dry tutorial stitching («Это наш новый дом — Очаг. Добычу теперь неси сюда.»)
const LORE_STITCH_RU = /^это\s+(?:наш[ае]?\s+(?:новый\s+)?(?:дом|лагерь|очаг|деревня)|[А-ЯЁ][а-яё-]+)[^.!?]{0,30}[.!]\s+(?:здесь\s+(?:добыча|можно|ты\s+можешь)|добычу\s+теперь|монеты\s+теперь)/iu;

// Prose inside HUD bar next to a timer or fraction («масла на 2:26», «здоровья: 132/132»)
const HUD_PROSE_RU = /^(?:масла\s+на|здоровья\s*:?|хп\s*:?|энергии\s*(?:на|:)?|топлива\s*(?:на|:)?|света\s*(?:на|:)?|огня\s*(?:на|:)?|осталось\s*:?)\s+\d/iu;
const HUD_PROSE_EN = /^(?:oil\s+(?:for|left:?)|hp\s*:?|health\s*:?|energy\s*(?:for|:)?|fuel\s*(?:for|:)?|time\s+left\s*:?)\s+\d/i;

// Flat clumsy resource openers («Монеты есть, загляни к герою»)
const FLAT_RESOURCE_RU = /^(?:монеты|золото|деньги|угли|ресурсы|очки)\s+есть(?:[,!.\s—–-]|$)/iu;
const FLAT_RESOURCE_EN = /^(?:you\s+have\s+coins|coins\s+are\s+there|gold\s+is\s+there)[,!.]/i;

// Cheesy vague atmospheric teasers on choice/tutorial screens («Слишком тихо там... Рискнёшь заглянуть?»)
const VAGUE_TEASER_RU = /(?:слишком\s+тихо|тихо\s+слишком)[^.!?]{0,20}(?:рискн[её]шь|заглянуть|войти)|рискн[её]шь\s+заглянуть/iu;
const VAGUE_TEASER_EN = /too\s+quiet\s+(?:in\s+)?there[^.!?]{0,20}(?:dare|risk|peek)/i;

// Redundant gesture caption under 3D characters («Крути и приближай»)
const GESTURE_CAPTION = /^(?:крути\s+и\s+приближай|вращай\s+и\s+приближай|rotate\s+and\s+zoom|drag\s+to\s+rotate)$/iu;

/**
 * Run AI-slop & UI-microcopy checks on one text item.
 * opts: { slot, release, speakerKind }
 * Returns [{ level, id, fixType, msg }]
 */
export function lintSlop(text, opts = {}) {
  const out = [];
  const add = (level, id, msg, fixType = 'Copy') => out.push({ level, id, fixType, msg });
  const raw = String(text ?? '').trim();
  if (!raw) return out;

  const slot = opts.slot ?? 'info';
  const clean = raw.replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+/gu, '').trim();
  const ws = words(clean);

  // Placeholders
  if (/\[[^\]]+\]|\b(?:TODO|TBD|FIXME|LOREM IPSUM)\b/i.test(raw)) {
    add(opts.release ? 'FAIL' : 'WARN', 'placeholder', 'Unresolved placeholder / TODO left in player-facing text');
  }

  // 1. Over-explanation («Добыча уцелела, она твоя»)
  for (const re of [...OVER_EXPLAIN_RU, ...OVER_EXPLAIN_EN]) {
    if (re.test(clean)) {
      add('FAIL', 'over_explain', 'Redundant tail over-explains the obvious — cut the second clause («Добыча уцелела»)');
      break;
    }
  }

  // 2. Icon-redundant HUD prose («масла на 2:26»)
  if (
    HUD_PROSE_RU.test(clean) || HUD_PROSE_EN.test(clean) ||
    (slot === 'hud' && TIMER_OR_FRAC.test(clean) && /[А-Яа-яЁёA-Za-z]{3,}/.test(clean))
  ) {
    add('FAIL', 'hud_prose', 'Prose inside a HUD bar/counter — let the icon speak and show only the number or timer («2:26»)');
  }

  // 3. Developer schema dump («закалка 1: +10% здоровья и урона»)
  if (DEV_DUMP.test(clean) && (slot === 'upgrade' || slot === 'info' || slot === 'pill' || /[+−\-×%]/.test(clean))) {
    add('FAIL', 'dev_dump_ui', 'Developer formula dump («<mechanic> <N>: +X% ...») — replace with visual stat deltas (e.g. «❤️ 119 → 131  ⚔️ 11 → 12») or «Ур. 1 → 2»', 'Copy+UI');
  }

  // 4. Meta-objective framing («Твоя цель — ...»)
  if (META_OBJ_RU.test(clean) || META_OBJ_EN.test(clean)) {
    add('FAIL', 'meta_objective', 'LLM/textbook objective framing («Твоя цель — ...») — state the chapter/action directly or remove the banner', 'Copy+UI');
  }

  // 5. Parentheses inside CTA / button / subtitle («к маяку (Пепельная опушка)»)
  if ((slot === 'button' || slot === 'cta' || slot === 'cta_sub') && /\([А-Яа-яЁёA-Za-z][^)]{2,}\)/.test(clean)) {
    add('FAIL', 'paren_cta', 'Parentheses inside a CTA button/subtitle read like a dev template — write clean stage name without parens');
  }

  // 6. Cryptic dot-glue («Маяк · Пепельная опушка»)
  if (/\s·\s/.test(clean) && !STAT_ONLY.test(clean)) {
    const parts = clean.split(/\s·\s/).map((p) => p.trim()).filter(Boolean);
    const hasStats = parts.some((p) => STAT_ONLY.test(p) || /^[+\-−×]?\d/.test(p));
    const hasHierarchy = HIERARCHY_HEAD.test(parts[0] ?? '');
    if (parts.length >= 2 && !hasStats && !hasHierarchy) {
      const level = (slot === 'title' || slot === 'banner' || slot === 'pill' || slot === 'hud' || slot === 'result') ? 'FAIL' : 'WARN';
      add(level, 'dot_glue', `Unclear «A · B» glue ("${clean}") without clear hierarchy (like «Глава 1 · ...») — pick one clear label or clarify the relation`, 'Copy+UI');
    }
  }

  // 7. Lock badge with lowercase imperative / unexplained lore («🔒 зажги маяк»)
  if (slot === 'lock' || /^🔒/.test(raw)) {
    const body = raw.replace(/^🔒\s*/, '').trim();
    if (RU_LOCK_IMP.test(body) || EN_LOCK_IMP.test(body)) {
      add('FAIL', 'lock_imperative', `Lowercase imperative on lock badge ("${body}") — use a clear progression milestone («После 1-го похода», «Ур. 2»)`);
    } else if (/^[а-яёa-z]/.test(body) && ws.length >= 2) {
      add('WARN', 'lock_case', `Lowercase lock badge ("${body}") — match UI casing (Title/Sentence case) and ensure the condition is self-explanatory`);
    }
  }

  // 8. Tutorial milestone ordinals («Монет хватит на первую закалку»)
  if (TUT_ORDINAL_RU.test(clean) || TUT_ORDINAL_EN.test(clean)) {
    add('FAIL', 'tutorial_ordinal', 'Designer checklist ordinal («на первую закалку») — name the concrete object the player upgrades («Монет хватает на закалку оружия!») instead');
  }

  // 9. Bureaucratic Russian / GPT-English calques
  for (const { re, hint } of (CYR.test(clean) ? BUREAUCRATIC_RU : BUREAUCRATIC_EN)) {
    if (re.test(clean)) {
      add('FAIL', 'bureaucratic_copy', `Bureaucratic / AI-calque phrasing — ${hint}`);
      break;
    }
  }

  // 10. Stiff inverted directive («Добычу теперь неси сюда.»)
  for (const re of STIFF_DIRECTIVE_RU) {
    if (re.test(clean)) {
      add('FAIL', 'stiff_directive', 'Unnatural inverted directive («кто так говорит?!») — rewrite as living human speech with natural word order');
      break;
    }
  }

  // 11. Mechanical lore + dry tutorial stitching
  if (LORE_STITCH_RU.test(clean)) {
    add('WARN', 'lore_tutorial_stitch', 'Stiff «This is X. Now do Y» stitch — weave warmth/world feel and player action naturally');
  }

  // 12. Generic AI fantasy prologue clichés
  if (PURPLE_LORE_RU.test(clean) || PURPLE_LORE_EN.test(clean)) {
    add('FAIL', 'purple_lore', 'Generic AI fantasy cliché — open with a concrete person, sensory detail, and immediate stake instead');
  }

  // 13. Flat clumsy resource openers («Монеты есть, загляни...»)
  if (FLAT_RESOURCE_RU.test(clean) || FLAT_RESOURCE_EN.test(clean)) {
    add('FAIL', 'flat_resource_opener', 'Clumsy flat opener («Монеты есть...») — use crisp game-native upgrade phrasing («Хватает монет на закалку! Открой «Героя».»)');
  }

  // 14. Cheesy vague atmospheric teasers on choice screens («Слишком тихо там... Рискнёшь заглянуть?»)
  if (VAGUE_TEASER_RU.test(clean) || VAGUE_TEASER_EN.test(clean)) {
    add('FAIL', 'vague_choice_teaser', 'Cheesy vague horror teaser on a choice screen — explain the real risk/reward trade-off or stay silent');
  }

  // 15. Redundant persistent 3D gesture captions («Крути и приближай»)
  if (GESTURE_CAPTION.test(clean)) {
    add('FAIL', 'redundant_gesture_hint', 'Persistent gesture caption («Крути и приближай») clutters the 3D showcase — remove it');
  }

  return out;
}
