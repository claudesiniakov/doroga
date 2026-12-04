// Text matching & synonym expansion shared by local sources (pack catalogs, synth presets).
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'with', 'for', 'sound', 'sounds', 'sfx', 'effect', 'effects', 'audio', 'fx', 'game', 'free', 'short', 'long', 'good']);

const SYNONYM_GROUPS = [
  ['click', 'tap', 'button', 'btn', 'select', 'press', 'ui', 'switch', 'toggle', 'tick'],
  ['confirm', 'accept', 'ok', 'positive', 'yes', 'chime', 'ding'],
  ['cancel', 'back', 'close', 'no', 'negative', 'deny', 'error', 'wrong', 'fail'],
  ['open', 'popup', 'window', 'modal', 'panel', 'drawer', 'whoosh', 'swoosh', 'swipe', 'slide'],
  ['wood', 'wooden', 'marimba', 'bong', 'knock', 'plank', 'hollow', 'warm', 'organic'],
  ['pop', 'bubble', 'bloop', 'pluck', 'drop', 'bouncy', 'casual', 'cute'],
  ['hit', 'impact', 'punch', 'slap', 'thud', 'thump', 'strike', 'bash', 'blow', 'damage', 'hurt'],
  ['sword', 'blade', 'slash', 'slice', 'swing', 'clash', 'metal', 'steel', 'parry', 'clang'],
  ['coin', 'gold', 'gem', 'crystal', 'pickup', 'collect', 'loot', 'treasure', 'sparkle', 'bling'],
  ['reward', 'win', 'victory', 'levelup', 'jingle', 'fanfare', 'chest', 'unlock', 'prize', 'stinger', 'powerup'],
  ['footstep', 'step', 'walk', 'run', 'boot', 'gravel', 'grass', 'stone'],
  ['magic', 'spell', 'heal', 'cure', 'cast', 'enchant', 'shimmer', 'arcane', 'energy'],
  ['explosion', 'boom', 'blast', 'explode', 'kaboom', 'shatter', 'crash'],
  ['retro', 'chiptune', '8bit', 'arcade', 'pixel', 'blip', 'beep', 'laser'],
  ['ambience', 'ambient', 'atmosphere', 'bed', 'wind', 'rain', 'forest', 'dark', 'drone', 'loop'],
  ['soft', 'gentle', 'subtle', 'muted', 'mellow', 'clean', 'dry', 'mobile'],
];

const SYNONYMS = new Map();
for (const g of SYNONYM_GROUPS) {
  for (const w of g) {
    const s = SYNONYMS.get(w) ?? new Set();
    for (const o of g) if (o !== w) s.add(o);
    SYNONYMS.set(w, s);
  }
}

export function tokens(q) {
  return String(q).toLowerCase().split(/[^a-z0-9\u0400-\u04ff]+/).filter((t) => t && !STOP.has(t));
}

const stem = (w) => w.replace(/(ies)$/, 'y').replace(/(es|s)$/, '');

// Weighted match of query tokens against name, slug, tags, heard_tags, role, material, mood, notes, folders.
// Supports partial token coverage (instead of rigid all-token AND) plus game-audio synonym expansion so
// queries like "warm wooden mobile ui tap" find relevant sounds even in sparsely-named packs.
export function scoreText(qt, { name = '', slug = '', tags = [], heard_tags = [], role = '', material = '', mood = '', notes = '', folders = [] }) {
  if (!qt.length) return 0.01;
  const fields = [
    [String(name).toLowerCase(), 3.0],
    [String(slug).toLowerCase().replace(/[_-]/g, ' '), 2.4],
    [[role, material, mood].filter(Boolean).join(' ').toLowerCase(), 3.2],
    [heard_tags.join(' ').toLowerCase(), 2.8],
    [String(notes).toLowerCase(), 2.0],
    [tags.join(' ').toLowerCase(), 2.0],
    [folders.join(' ').toLowerCase(), 1.4],
  ];
  const fieldWords = fields.map(([text, w]) => [text.split(/[^a-z0-9\u0400-\u04ff]+/).filter(Boolean), w]);

  let total = 0;
  let matched = 0;
  let exactHits = 0;

  for (const t of qt) {
    const st = stem(t);
    const syns = SYNONYMS.get(t) ?? SYNONYMS.get(st);
    let best = 0;
    let isExact = false;
    for (const [words, w] of fieldWords) {
      if (!words.length) continue;
      if (words.includes(t)) { best = Math.max(best, w); isExact = true; }
      else if (words.some((x) => stem(x) === st)) { best = Math.max(best, w * 0.9); isExact = true; }
      else if (st.length >= 4 && words.some((x) => x.startsWith(st))) { best = Math.max(best, w * 0.65); }
      else if (syns && words.some((x) => syns.has(x) || syns.has(stem(x)))) { best = Math.max(best, w * 0.55); }
    }
    if (best > 0) {
      matched++;
      if (isExact) exactHits++;
      total += best;
    }
  }
  if (matched === 0) return 0;
  // Require at least half the tokens (or >= 1 exact hit) when query has >= 3 words, to prevent pure noise.
  const coverage = matched / qt.length;
  if (qt.length >= 3 && coverage < 0.34 && exactHits === 0) return 0;
  // Reward higher query coverage and exact matches, normalized to a clean [0..1] relevance score.
  const avg = total / (qt.length * 3.2);
  return Math.min(1, avg * (0.55 + 0.45 * coverage));
}

// Acoustic similarity bonus in [0, 0.35] against a target reference descriptor (e.g. from --like ref:...).
export function acousticMatchScore(desc, refDesc) {
  if (!desc || !refDesc) return 0;
  let score = 0;
  let parts = 0;
  if (desc.duration > 0 && refDesc.duration > 0) {
    const ratio = Math.max(desc.duration, refDesc.duration) / Math.min(desc.duration, refDesc.duration);
    score += Math.max(0, 1 - Math.log2(ratio) / 2.5);
    parts++;
  }
  const c1 = desc.centroid ?? desc.centroidHz;
  const c2 = refDesc.centroid ?? refDesc.centroidHz;
  if (c1 > 0 && c2 > 0) {
    const oct = Math.abs(Math.log2(c1 / c2));
    score += Math.max(0, 1 - oct / 2.0);
    parts++;
  }
  const a1 = desc.attack != null ? desc.attack * 1000 : desc.attackMs;
  const a2 = refDesc.attack != null ? refDesc.attack * 1000 : refDesc.attackMs;
  if (a1 != null && a2 != null) {
    const diff = Math.abs(a1 - a2);
    score += Math.max(0, 1 - diff / 80);
    parts++;
  }
  return parts ? (score / parts) * 0.35 : 0;
}
