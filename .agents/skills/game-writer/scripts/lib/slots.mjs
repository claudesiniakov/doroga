// slots.mjs - UI slot definitions, context-based slot inference, and length budgets.
const WORD_RE = /[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9'’-]*/g;

export const words = (s) => String(s ?? '').match(WORD_RE) ?? [];

export const SLOT_BUDGETS = {
  hud:        { maxChars: 16,  maxWords: 2,  label: 'HUD bar / counter' },
  button:     { maxChars: 18,  maxWords: 2,  label: 'Primary CTA / button' },
  cta:        { maxChars: 18,  maxWords: 2,  label: 'Primary CTA' },
  cta_sub:    { maxChars: 28,  maxWords: 4,  label: 'CTA subtitle' },
  lock:       { maxChars: 26,  maxWords: 4,  label: 'Lock badge' },
  tag:        { maxChars: 16,  maxWords: 2,  label: 'Tag / chip' },
  chip:       { maxChars: 16,  maxWords: 2,  label: 'Tag / chip' },
  title:      { maxChars: 34,  maxWords: 5,  label: 'Screen title / banner' },
  banner:     { maxChars: 34,  maxWords: 5,  label: 'Banner / header' },
  pill:       { maxChars: 36,  maxWords: 5,  label: 'Status pill' },
  objective:  { maxChars: 42,  maxWords: 6,  label: 'Objective banner' },
  upgrade:    { maxChars: 34,  maxWords: 5,  label: 'Upgrade preview' },
  result:     { maxChars: 36,  maxWords: 6,  label: 'Result line' },
  card_title: { maxChars: 26,  maxWords: 4,  label: 'Card title' },
  card:       { maxChars: 75,  maxWords: 12, label: 'Choice / item card body' },
  toast:      { maxChars: 44,  maxWords: 7,  label: 'Toast notification' },
  tutorial:   { maxChars: 95,  maxWords: 16, label: 'Tutorial / coach line' },
  mentor:     { maxChars: 110, maxWords: 19, label: 'Mentor bubble' },
  dialogue:   { maxChars: 150, maxWords: 26, label: 'Dialogue line' },
  bark:       { maxChars: 65,  maxWords: 10, label: 'Overhead bark' },
  tooltip:    { maxChars: 120, maxWords: 20, label: 'Tooltip' },
  info:       { maxChars: 120, maxWords: 20, label: 'UI text' },
};

/** Infer a UI slot from code/scene context and string shape. */
export function inferSlot(text, ctx = {}) {
  if (ctx.slot && SLOT_BUDGETS[ctx.slot]) return ctx.slot;
  const src = String(ctx.codeLine ?? ctx.where ?? '').toLowerCase();
  const t = String(text ?? '').trim();

  if (/lock|unlock|замок|blocked/.test(src) || /^🔒/.test(t)) return 'lock';
  if (/toast|banner_msg|notify|popup_msg/.test(src)) return 'toast';
  if (/hud|oil|timer|fuel|energy|bar_label|hp_label/.test(src)) return 'hud';
  if (/upgrade|temper|закалк|enhance|level_preview|sub_caption/.test(src)) return 'upgrade';
  if (/goal|objective|quest_banner/.test(src) || /^(твоя|ваша)\s+(цель|задача)/i.test(t)) return 'objective';
  if (/cta_sub|btn_sub|button_sub|subtitle/.test(src)) return 'cta_sub';
  if (/button|btn|cta/.test(src)) return 'button';
  if (/chip|tag|badge|risk_label/.test(src)) return 'tag';
  if (/card|fork|choice|option_desc/.test(src)) return 'card';
  if (/result|return_screen|victory|defeat|loot_status/.test(src)) return 'result';
  if (/mentor|keeper|хранитель|guide/.test(src)) return 'mentor';
  if (/bark|float_text/.test(src)) return 'bark';
  if (ctx.src === 'tutorial') return 'tutorial';
  if (ctx.src === 'cutscene') return 'dialogue';
  if (ctx.speaker && !/^(system|ui|none|)$/i.test(ctx.speaker)) return 'dialogue';
  if (words(t).length <= 2 && !/[.!?…]/.test(t)) return 'button';
  return 'info';
}

/** Check slot length budget. Returns warnings only when significantly over budget. */
export function lintSlotBudget(text, slot) {
  const b = SLOT_BUDGETS[slot];
  if (!b) return [];
  const clean = String(text ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out = [];
  const wc = words(clean).length;
  if (slot === 'hud' && wc >= 2 && /[А-Яа-яЁёA-Za-z]{3,}/.test(clean)) {
    // Handled more specifically by hud_prose in slop.mjs; only warn here if purely wordy
    if (clean.length > b.maxChars) {
      out.push({ level: 'WARN', id: 'slot_overflow', msg: `${b.label} too long (${clean.length} chars > ${b.maxChars})` });
    }
    return out;
  }
  if (clean.length > Math.round(b.maxChars * 1.35) || wc > Math.round(b.maxWords * 1.4)) {
    out.push({
      level: 'WARN',
      id: 'slot_overflow',
      msg: `${b.label} overflows mobile budget (${clean.length} chars / ${wc} words; target <= ${b.maxChars} chars / ${b.maxWords} words)`,
    });
  }
  return out;
}
