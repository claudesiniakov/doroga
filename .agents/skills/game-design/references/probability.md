# Probability: gacha, loot, collections, and the law

Read this when: designing random rewards, loot tables, gacha/banners, card packs, crit/proc chances, or anything
players can pay for that is random. Run the numbers with `design odds`.

Contents: 1 Core formulas · 2 Why pity exists · 3 Real pity systems · 4 Collections and duplicates · 5 Paid
randomness: disclosure and law · 6 Design rules

## 1. Core formulas
- P(≥1 success in n tries) = 1 − (1−p)^n. Tries for confidence q: n_q = ln(1−q) / ln(1−p).
- Drop table EV per roll = Σ pᵢ·vᵢ; per hour = rolls/hour × EV. Expected rolls to a specific item = 1/p.
- `design odds chance --p 0.01 --n 100` · `design odds drop table.csv --per-hour 120`.

## 2. Why pity exists
Without pity, p = 0.6%: 50% of players get it by 116 pulls, 90% by 383, 95% by 498, 99% by 766 (p = 1%: 69 / 230
/ 459). The unlucky tail pays several times the mean — that is what players remember and what regulators target.
**Pity / bad-luck protection** (raise p after each miss) caps the tail. `design odds gacha` WARNs when p99 > 3×
the mean.

## 3. Real pity systems
- **Genshin character banner**: base 0.6%, soft pity from pull 74 (+6% per pull = base × 10), hard pity at 90;
  50/50 featured with a guarantee carried to the next 5★ (and across banners). Exact model
  (`design odds gacha --preset genshin-character`): E = 62.3 pulls per 5★ (consolidated 1.6%), p50/p90/p99 =
  76/80/83; featured C0 median 80, worst 180. Weapon banner: base 0.7%, soft 63, hard 80.
  https://library.keqingmains.com/evidence/general-mechanics/gacha
- **Whole banner, several rarities** (`design odds banner`): 4★ base 5.1%, +51% from pull 9, hard 10, and its counter
  is "own" — a 5★ does not reset it, a 5★ on pull 10 pushes the 4★ to pull 11. `--preset genshin` reproduces both
  published consolidated rates: 5★ 1.61% (1.6%), 4★ 13.02% (13%). The usual mobile floor "epic or better every 10"
  is the default "or_higher" counter (`--floor epic:10`). Disclose base AND consolidated rates per rarity; the
  consolidated table is what players and regulators compare.
  Spec file: `{"rarities": [{"name", "rate", "soft"?, "soft_step"?, "hard"?, "counter"?: "own"|"or_higher"}, ...],
  "cost"?, "currency"?, "usd"?}`, top rarity first, rates as fractions summing to 1 (the last rarity takes the rest).
- Transparent pity turns gacha into a predictable savings goal — planners spend more and trust more. Opaque pity
  (Legend of Mushroom's shard gacha) drives churn and regulatory risk.

## 4. Collections and duplicates
- Coupon collector: expected draws to complete N equally likely items = N·H_N: 29.3 (N=10), 225 (N=50), 519
  (N=100). The last item alone takes ~N draws. (`design odds collect --n 50`)
- **Hearthstone duplicate protection**: no duplicate of a rarity until you own the pool (Legendary first, all
  rarities from 2020) — removes the collector tail. Alternatives: dust/crafting sink for duplicates, wildcards.

## 5. Paid randomness: disclosure and law (as of late 2025 — re-check)
- **Disclosure**: China requires name, quantity and probability since May 2017; Apple App Store guideline 3.1.1
  (Dec 2017) and Google Play (May 2019) require odds disclosed before purchase. Probabilities must sum to 100%
  (`design odds drop --paid` FAILs otherwise).
- **Belgium (2018)**: paid loot boxes = gambling, banned unless licensed. **Netherlands**: the €10M EA fine was
  overturned by the Council of State on 9 Mar 2022. **Australia (Sep 2024)**: paid loot boxes → minimum M rating;
  simulated gambling → R18+. **UK**: Ukie's 11 principles (Jul 2023, self-regulation): no under-18 purchases
  without parental approval, probability clarity. **Brazil**: Lei 15.211/2025 bans loot box sales to minors from
  March 2026. PEGI 16 for paid loot boxes was reported but unverified.
- Steam requires disclosing player-facing AI-generated content (Jan 2026) — relevant if odds tables or art are AI-made.
- Sources: https://www.verdict.co.uk/belgium-loot-box-ban/ · https://www.pcgamer.com/apple-now-requires-app-store-games-to-disclose-loot-box-odds/ · https://fenwick.com/insights/publications/google-play-now-requires-disclosure-of-loot-box-odds · https://www.dlapiper.com/en/insights/topics/loot-boxes

## 6. Design rules
1. Publish odds; make them sum to 100%; show pity counters in the UI.
2. Every paid random reward has pity or bad-luck protection; compute p90/p99, not just the mean.
3. Duplicates convert into something (dust, shards toward a choice) — never pure waste.
4. Free entries (Legend of Mushroom's lamps) can make gacha a core loop; then the *paid* layer must not be the only
   way through walls you designed.
5. Ask the owner before adding any paid randomness, and check the target markets' rules.
