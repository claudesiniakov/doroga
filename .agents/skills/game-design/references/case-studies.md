# Case studies: what real hits did, and what not to copy

Read this when: you need a precedent for a design decision ("which shipped game proves this works?"), a comparable
game for a pitch, or a cautionary example. The searchable data (81 games, 90 patterns, sources) is in
`data/cases.json` and `data/patterns.json` — query with `design comps`; the 8 games of the first-session study
(2026-11-13) also carry `measured` facts ([L]/[V]/[S], numbers in data/reference-games); cases carry optional
`onboarding`, `flow`, `currencies`, `feel` and `moments` notes (search them: `design comps <word>`). This file is the narrative:
the lessons that recur across cases. How hits teach → onboarding.md; screens and currencies → screen-flow.md,
economy.md §7; contact, time honesty, feedback → feature-review.md; intros, entrances, payoffs → moments.md.
[V] = official figure via press, [E] = third-party estimate (often 2–5× apart), [GF] = observable game fact.

Contents: 1 Find the fun first · 2 Telemetry, but with judgement · 3 Forgiveness and fairness · 4 Death that pays
· 5 Social and spectator design · 6 Price and platform · 7 F2P structure · 8 Process and studio culture ·
9 What not to copy · 10 Best talks

## 1. Find the fun first — prototype the core in days
- **Balatro**: Chips × Mult was in the first prototype (Dec 2021); Jokers and boss blinds came 2 months later. Took
  the enemy-less score-attack structure from Luck be a Landlord, the Ascension ladder from Slay the Spire, and cut a
  Super-Auto-Pets-style upgrade shop and a reroll currency. 5M+ by early 2025 [V].
- **Marvel Snap**: the core was prototyped on paper in 2 days; the next 4 years went to meta and progression. The
  Snap mechanic came from backgammon's doubling cube (9 variants prototyped).
- **Vampire Survivors**: started from Magic Survival's auto-attack premise minus its ads and frustrating rounds;
  the chest's slot-machine presentation came from the author's years on mobile gambling games.
- Lesson: steal structures from adjacent genres (Big Two, backgammon, pachinko, Arkanoid), prove the core verb,
  *then* build content.

## 2. Telemetry, but with judgement
- **Slay the Spire** (GDC 2019): a metrics server from the prototype days logged every decision; 3 → 90+ graphs.
  Pick rate *against what it was offered with*, presence in winning decks, damage per enemy per card. Dual Wield:
  rarely picked → buffed → infinite combos → limited to Skills. Weekly patches; cards added in archetype batches.
  But: metrics say *what*, not *why*; pick rate ≠ fun.
- **Candy Crush**: fun and difficulty measured separately (time-to-abandon vs time-to-pass); prune the 100
  least-fun levels; human-like AI bots instead of optimal ones.
- **Royal Match**: ~60 A/B tests a year, failures documented (a ×10 multiplier, a "super duke" that cannibalised
  extra-move sales).

## 3. Forgiveness and fairness
- **Celeste**: coyote time, jump buffering, halved gravity at the apex while jump is held, corner correction,
  wall-jumps from 2 px, stored lift momentum; Assist Mode (renamed from "Cheat Mode", no marker on saves).
- **Dead Cells**: 30–40 hidden "cheats" reading intent; two-second combat rule.
- Lesson: hard games sell when failure feels like *your* fault; the forgiveness must be invisible.

## 4. Death that pays
- **Hades**: every death advances the story (21,020 lines, priority system avoids repeats); God Mode's damage
  resistance grows with each death. **Cult of the Lamb**: dungeon runs feed a cult base. **Ball x Pit**:
  Easy-Hard-Easy — seconds-long easy combat, hard 10–28 min runs, a ~10 h base layer that makes runs easier.

## 5. Social and spectator design
- **Among Us**: near-zero sales for two years; a Steam Daily Deal sold a month's worth per day; Twitch in 2020 sold
  50× more than any earlier event [V]. **Lethal Company**: proximity voice, walkie-talkies, voices cut on death;
  "a game about laughing at death"; weekly peak CCU 611 → 43,268 by word of mouth [E].
- **Friendslop** (Content Warning, PEAK, R.E.P.O.): $5–10 impulse price × 2–4 friends per sale; ~3% D30 is normal.
- Lesson: design moments people want to clip; spectator readability is a feature.

## 6. Price and platform
- **Content Warning**: free for 24 h → 6.6M claims. **Factorio**: never discounted, ~500k/yr at full price.
- **Ball x Pit**: mobile-cute inspiration re-skinned gritty-dark for Steam — Kenny Sun's earlier bright games had
  ≤ 477 reviews.
- **Balatro**: replaced a 50-round demo (10–20 CCU) with a content-limited Next Fest demo; wishlists 77k → 208k at
  launch; launch day ≈ 0.57× wishlists.

## 7. F2P structure
- **Royal Match**: rich core, light meta; all revenue through coins → extra moves; ~30–40% of levels "challenging";
  win-streak boosters. **Gardenscapes**: heavy renovation meta + story (watch the "pin-pull" ad backlash).
- **Legend of Mushroom**: free gear gacha as the core loop; 11 progression systems over 14 days, each with a pass;
  sharkfin decay without catch-up. **AFK Journey**: kept idle rewards, added exploration and simpler UI; D60 7%.
- **Last War**: a math-gate shooter mini-game as the first 4–5 minutes and > 50% of ad impressions; higher ARPDAU
  but lower retention than Whiteout — both ~$16/user/year [E].
- **Genshin**: transparent pity carried across banners. **Monopoly GO**: overlapping events; −58% revenue in 7
  months from event fatigue [E]. **Marvel Snap**: < 5 min matches, ≤ 8 words per screen, "Escaped!" instead of
  "You Lose!".

## 8. Process and studio culture
- **Supercell**: 5 hits launched, 30+ killed; champagne for kills. Brawl Stars spent 18 months in soft launch,
  "very much on the edge". **Squad Busters**: strong beta retention (D7 38%) yet killed after global launch —
  a one-month soft launch couldn't test the meta.
- **Early access as design**: Hades (content + story beats), Slay the Spire (weekly patches), Dead Cells, Valheim
  (plan for success: one programmer fixed bugs for 5 months), Factorio (weekly Friday Facts since 2013).
- **Habby**: launch-centric portfolio; Survivor.io earned 50% of lifetime revenue in 10 months; off-formula titles
  stayed < $1.5M/month.

## 9. What not to copy
Vampire Survivors' cheap look (it worked because it was first) · Balatro's scope creep and crunch · Hades' 300k
voiced words · Stardew's solo 70-hour weeks · Silksong's 7-year scope · Palworld's IP closeness · Last War's
ad-to-game gap · Legend of Mushroom's no-catch-up leaderboards · Squad Busters' rushed global launch.

## 10. Best talks / postmortems
StS metrics (GDC 2019) https://gdcvault.com/play/1025731 · Balatro timeline https://localthunk.com/blog/balatro-timeline-3aarh ·
Hades dialogue (GDC 2021) https://www.gdcvault.com/play/1026975/ · Into the Breach (GDC 2019) https://www.gdcvault.com/play/1025772/ ·
Celeste & Forgiveness https://maddymakesgames.com/articles/celeste_and_forgiveness/ · Marvel Snap (GDC 2023) https://www.gdcvault.com/play/1029024/Designing-MARVEL-SNAP ·
Candy Crush blockers https://gdcvault.com/play/1026879/ · Royal Match https://naavik.co/digest/royal-match-finding-success-through-iteration/ ·
Legend of Mushroom https://deconstructoroffun.com/blog/2024/4/15/the-magic-of-legend-of-mushroom · Last War https://naavik.co/digest/how-last-war-is-winning-the-4x-game/ ·
Ball x Pit https://howtomarketagame.com/2025/12/01/ball-x-pit-my-game-of-the-year-2025/ · Lethal Company https://www.pushtotalk.gg/p/how-lethal-company-sold-10-million-copies
