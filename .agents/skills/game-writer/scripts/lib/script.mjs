// script.mjs - cross-line and screen-level checks:
//   - mentor vs card duplication on the same screen (screen_duplication)
//   - sibling tag/chip grammar & case mismatch (tag_mismatch)
//   - template overuse (template_share), flat voice (flat_voice), exclamation spam (shout_spam)
//   - register mix ты/вы per speaker (address_mix), echo across consecutive lines (echo)
//   - confusable near-duplicate terms (confusable_terms) & forbidden glossary synonyms
import { words } from './slots.mjs';
import { andResult, base, contentWords, emotional, low, orderOf, sentences, TY, VY } from './voice.mjs';

export const LIMITS = {
  template_share: 0.15,
  feeling_min: 0.10,
  shout_warn: 0.70,
  shout_fail: 0.85,
  min_spoken: 6,
};

// Semantic equivalence clusters for catching mentor-repeats-card duplication even when paraphrased
const SEMANTIC_CLUSTERS = [
  ['передохн', 'ночлег', 'отдохн', 'восстанов', 'здоров', 'подлеч', 'привал', 'лечен', 'rest', 'heal', 'sleep', 'lodging'],
  ['твар', 'засад', 'враг', 'монстр', 'опасн', 'бой', 'драк', 'ambush', 'monster', 'enemy', 'fight'],
  ['монет', 'золот', 'наград', 'добыч', 'лут', 'сокровищ', 'coin', 'gold', 'loot', 'reward'],
  ['дом', 'хижин', 'изб', 'руин', 'постройк', 'house', 'cabin', 'ruin'],
];

function semanticTags(text) {
  const l = low(text);
  const tags = new Set();
  SEMANTIC_CLUSTERS.forEach((stems, idx) => {
    if (stems.some((st) => l.includes(st))) tags.add(`c${idx}`);
  });
  return tags;
}

function checkScreenDuplication(items, add) {
  const byScreen = new Map();
  for (const it of items) {
    if (!it.screen) continue;
    const arr = byScreen.get(it.screen) ?? [];
    arr.push(it);
    byScreen.set(it.screen, arr);
  }
  for (const [screen, list] of byScreen) {
    const mentors = list.filter((x) => x.slot === 'mentor' || x.slot === 'dialogue');
    const cards = list.filter((x) => x.slot === 'card' || x.slot === 'tooltip');
    for (const m of mentors) {
      const mBases = new Set(contentWords(m.text).map(base));
      const mSem = semanticTags(m.text);
      for (const c of cards) {
        const cBases = new Set(contentWords(c.text).map(base));
        const cSem = semanticTags(c.text);
        const sharedWords = [...mBases].filter((b) => cBases.has(b));
        const sharedSem = [...mSem].filter((s) => cSem.has(s));
        if (sharedWords.length >= 2 || sharedSem.length >= 2) {
          add(
            'FAIL',
            'screen_duplication',
            m,
            `Mentor line on screen "${screen}" duplicates card "${c.text}" — let the card explain mechanics and give the mentor atmosphere (or silence)`,
            'Copy+UI',
          );
          break;
        }
      }
    }
  }
}

const RU_ADV = /^[а-яё]{4,}о$/iu;
const RU_NOUN_RISK = /^(риск|опасность|бой|защита|награда|добыча|мир|покой|угроза|тайна|удача)$/iu;

function checkTagMismatch(items, add) {
  const byGroup = new Map();
  for (const it of items) {
    if (it.slot !== 'tag' && it.slot !== 'chip') continue;
    const k = it.group ?? it.screen;
    if (!k) continue;
    const arr = byGroup.get(k) ?? [];
    arr.push(it);
    byGroup.set(k, arr);
  }
  for (const [grp, tags] of byGroup) {
    if (tags.length < 2) continue;
    const texts = tags.map((t) => t.text.trim());
    const hasLower = texts.some((t) => /^[а-яёa-z]/.test(t));
    const hasUpper = texts.some((t) => /^[А-ЯЁA-Z]/.test(t));
    if (hasLower && hasUpper) {
      add('WARN', 'tag_mismatch', tags[0], `Mixed casing across sibling chips in "${grp}" (${texts.join(' / ')})`);
    }
    const hasAdv = texts.some((t) => RU_ADV.test(t));
    const hasNoun = texts.some((t) => RU_NOUN_RISK.test(t));
    if (hasAdv && hasNoun) {
      add('WARN', 'tag_mismatch', tags[0], `Mixed parts of speech in sibling chips (${texts.join(' / ')}) — match grammar (e.g. «Безопасно» / «Опасно»)`);
    }
  }
}

function checkAddressMix(items, add) {
  const bySpeaker = new Map();
  const orders = (t) => sentences(t).map(orderOf).filter((w) => w && !/^давай/i.test(w)).map(low);
  for (const it of items) {
    if (['button', 'cta', 'hud', 'tag', 'chip', 'title', 'banner'].includes(it.slot)) continue;
    const sp = it.speaker || 'system';
    const ty = TY.test(it.text) || orders(it.text).some((w) => !/(те|тесь)$/.test(w));
    const vy = VY.test(it.text) || orders(it.text).some((w) => /(те|тесь)$/.test(w));
    const rec = bySpeaker.get(sp) ?? { ty: null, vy: null };
    if (ty && !rec.ty) rec.ty = it;
    if (vy && !rec.vy) rec.vy = it;
    bySpeaker.set(sp, rec);
  }
  for (const [sp, rec] of bySpeaker) {
    if (rec.ty && rec.vy) {
      add('WARN', 'address_mix', rec.vy, `Speaker "${sp}" mixes «ты» ("${rec.ty.text}") and «вы» ("${rec.vy.text}") — keep one register`);
    }
  }
}

function checkEcho(items, add) {
  const spoken = items.filter((x) => ['mentor', 'dialogue', 'tutorial'].includes(x.slot) && words(x.text).length >= 3);
  spoken.forEach((it, idx) => {
    if (idx === 0) return;
    const mine = new Set(contentWords(it.text).map(base).filter((b) => b.length >= 3));
    for (const prev of spoken.slice(Math.max(0, idx - 2), idx)) {
      const shared = [...new Set(contentWords(prev.text).map(base))].filter((b) => mine.has(b));
      if (shared.length >= 2) {
        add('WARN', 'echo', it, `Repeats [${shared.join(', ')}] from previous line "${prev.text}" — move the beat forward`);
        return;
      }
    }
  });
}

function checkConfusableTerms(items, add) {
  const terms = new Map();
  const freq = new Map();
  for (const it of items) {
    for (const m of it.text.matchAll(/«([^»]+)»/g)) for (const w of words(m[1])) terms.set(base(w), w);
    for (const w of contentWords(it.text)) freq.set(base(w), { w, n: (freq.get(base(w))?.n ?? 0) + 1 });
  }
  const seen = new Set();
  for (const [tb, tw] of terms) {
    for (const [wb, { w, n }] of freq) {
      if (wb === tb || (n < 2 && !terms.has(wb)) || Math.min(tb.length, wb.length) < 3) continue;
      const [a, b] = tb.length < wb.length ? [tb, wb] : [wb, tb];
      if (!b.startsWith(a) || b.length - a.length > 2 || !/[бвгджзйклмнпрстфхцчшщ]/.test(b.slice(a.length))) continue;
      const key = `${a}/${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hit = items.find((x) => words(x.text).some((z) => base(z) === wb)) ?? items[0];
      add('FAIL', 'confusable_terms', hit, `"${tw}" and "${w}" are nearly identical terms — rename one so players don't confuse them`);
    }
  }
}

function checkGlossary(items, glossary, add) {
  if (!glossary?.forbidden?.length) return;
  for (const it of items) {
    const l = low(it.text);
    for (const f of glossary.forbidden) {
      if (f.term && l.includes(low(f.term))) {
        add('WARN', 'glossary_forbidden', it, `Uses discouraged term "${f.term}" (${f.note})`);
      }
    }
  }
}

/**
 * Run cross-line & screen-level checks across an array of normalized items.
 * Returns summary stats.
 */
export function lintScriptSet(items, ctx, add) {
  checkScreenDuplication(items, add);
  checkTagMismatch(items, add);
  checkAddressMix(items, add);
  checkEcho(items, add);
  checkConfusableTerms(items, add);
  if (ctx.glossary) checkGlossary(items, ctx.glossary, add);

  const spoken = items.filter((x) => ['mentor', 'dialogue', 'tutorial', 'bark'].includes(x.slot) && words(x.text).length >= 3);
  const stats = {
    total: items.length,
    spoken: spoken.length,
    template: spoken.filter((x) => andResult(x.text)).length,
    feeling: spoken.filter((x) => emotional(x.text)).length,
    shout: spoken.filter((x) => x.text.includes('!')).length,
  };

  if (stats.spoken >= LIMITS.min_spoken) {
    if (stats.template / stats.spoken > LIMITS.template_share) {
      add('FAIL', 'template_share', spoken[0], `${stats.template}/${stats.spoken} spoken lines use «X, и Y» template (>15%) — vary sentence shapes`);
    }
    if (stats.feeling / stats.spoken < LIMITS.feeling_min) {
      add('FAIL', 'flat_voice', spoken[0], `${stats.feeling}/${stats.spoken} spoken lines carry emotion (<10%) — add human warmth, worry, or wryness`);
    }
    const shoutShare = stats.shout / stats.spoken;
    if (shoutShare > LIMITS.shout_warn) {
      add(
        shoutShare > LIMITS.shout_fail ? 'FAIL' : 'WARN',
        'shout_spam',
        spoken[0],
        `${stats.shout}/${stats.spoken} spoken lines end with «!» (${Math.round(shoutShare * 100)}%) — calm some lines down so exclamations land`,
      );
    }
  }
  return stats;
}
