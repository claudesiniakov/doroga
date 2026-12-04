# The first 30 minutes of 8 top-grossing games, side by side

Read this when: designing or auditing a first session; deciding what must have happened by minute 1, 5, 15 and 30;
filling `ftue.*` of a metrics.json for `design audit check` (corridor.*). Numbers: `data/reference-games/*.json`;
source: the 8-game study (research `apk-study\SYNTHESIS.md` §A, §B, §I and the per-game teardowns, 2026-11-13).
Tags: [L] live emulator run, ru-RU (times include ≈9–10 s of agent reaction per decision, so they are upper bounds) ·
[Vd] gameplay video · [S] static data/code. Where L/Vd contradicts S, L/Vd wins.

| Short | Game | Orientation | Evidence |
|---|---|---|---|
| PoK | Path of Kings | portrait | S + Vd |
| TS | Township | landscape | S + L (29 min) |
| GS | Gardenscapes | landscape | S + L (31 min) |
| KR | Kingdom Rush | landscape | S + L (35 min) |
| KS | Kingshot | portrait | S + Vd (intro + 30 min) |
| BB | Backpack Brawl | portrait | S + Vd (videos start inside round 1: launch not covered) |
| LA | Last Asylum: Plague | portrait | S + Vd (22 min) |
| IC | Idle Cult | portrait | S + Vd (30 min, true first launch) |

## 1. Minute 0–1: entering the game

| | First game frame (net of OS/terms) | Intro | First input | First core action | First reward | Words before the action | Stakes |
|---|---|---|---|---|---|---|---|
| PoK | 11.5 s, already mid-fight | none (logo 9.5 s) | 21 s gear card | 21 s swipe-equip | 19.5 s sword drop | 0 | none: the goal is learned from one cycle |
| TS | ≈9 s | none, one mentor line over the live farm | 77 s (line waits from 44.6) | 93 s plant ×6 | 118 s sprouts, farmers, top HUD | 18 | none, the world is the premise |
| GS | ≈15 s | comic 27.5 s, 23 words | 45.5 s | 98.5 s pull a pin | 149 s win, coins | 23 | mild: a puzzle, a dog in a well |
| KR | 148 s (age pad, title, 3 slots, difficulty, map) | none; a 33-word level card | ≈150 s cards | 222 s first tower | 316 s +3 gold, silent | ≈100 | a role briefing |
| KS | ≤ 2 s | in-engine 67 s, skip from 2 s, a tap and a choice inside | 19 s | 43 s hammer, hall rebuilt in 6 s | 49 s | ≈60 | chase at 2 s, rescuer at 9 s |
| BB | – | welcome text + intro pages (S) | at once: drag the bag | round 1 drag-to-buy | first trophy ≈34 s into the recording | – | none; named opponents |
| LA | 5.6 s night forest, one torch | in-engine 43 s, no skip | 15.4 s tap to read | 59.8 s forced tap on the brazier | 59.8–65 s light floods the yard | ≈70 | fear 7 s, plague 23 s, a named person at risk 25 s |
| IC | 4.5 s net (19.5 s) | video 130.5 s, a gate tap at 35 s, hold to 5× | 35.1 s inside the video | 160 s «+ Gate» | 168 s building ready | ≈75 | betrayal told in the past tense |

Consensus: game frame → first core action **median 54 s** (9.5 / 43 / 48.5 / 54 / 67 / 74 / 141; n = 7); first reward
**median 8 s** after it; the first action hits a **world object** 6/7 (PoK's is a card); **0 name/login/account walls**
before it 7/7; ≤ 7 HUD elements on the first frame 6/7; every intro shorter than 70 s except IC; games with an intro
scene put the first input inside it 3/3.

**Rules for minute 1** (corridor.first_game_frame, core_action, first_reward, words_before_action, hud_first_frame):
1. A game frame within 20 s of launch (net of OS dialogs); no title, menu, name or language screen first (6/7; KR).
2. The first core action ≤ 75 s after the first game frame, on a world object, its result visible ≤ 6 s later.
3. A visible reward ≤ 60 s after the first core action (median 8 s).
4. No line before the first action longer than 15 words; ≤ 7 HUD elements; nothing asked of the player.
5. A threat premise shows the threat and a named person at risk ≤ 30 s after the first game frame, before the first
   action (KS 2 s / 9 s; LA 7 s / 25 s from launch = 19.4 s after its first frame);
   a casual premise gives a warm greeting or a reward instead (PoK, TS, GS).
6. An intro scene ≤ 70 s that holds the first input itself, as a diegetic act (KS hammer, LA brazier, IC gate).

## 2. Minutes 1–5: the first loop, taught

| | What the first 5 minutes are | Pointer / dim | Talk | HUD |
|---|---|---|---|---|
| PoK | 10 swipe decisions + 7 mentor pages in 180 s; a chest every 5 fights (83 s); PvP announced 164 s, nav bar 172 s | glove drag 235 px on cards; dim only under cards (0.63–0.81) | 17.5 % of the first 3 min | nav bar at 172 s |
| TS | plant → feed cows → milk → harvest → bakery (318 s) → first order; 35 steps in total | arrow 1.6× target, hand for drags; no dim on the world, 0.80 on windows | 28 short lines, all by a face | 0 → top bar 117 s → build 318 s |
| GS | comic → first level → win 149 s → tablet tasks → hub 198 s → first match-3 move 370 s | arrow 0.9–1.2× target; board dim 0.847 | 64 words + 2 coach marks before the first move | interface states |
| KR | level 1: 10 cards in 500 s, waves wait for the player | balloon tails, no hand, no hole; card dim 0.395 | ≈6 % at human pace | full level HUD |
| KS | rebuild, first battle 67–80 s, loot 97–110 s, hub 284 s, chapter card 287 s | gauntlet 2.5–3.7× button, ring; dim only on unlocks (0.71) | 17 % of the first 3 min | top bar 284 s, quest bar 286 s |
| BB | rounds 1–6 of a scripted 8-round gauntlet (≈40 s each); one fight hint per fight; scripted loss in round 6 that costs nothing | glove 1.37× the Fight button, fingertip on target; no dim on lines | lines live 2.65 s while their condition holds | 11 UI keys hidden in round 1; Fight! appears only when the build is done |
| LA | brazier → walk → rebuild 115 s → first patient 135 s; 34 hand steps over 22 min | hand 1.14× target; forced-step dim 0.31 (dark game), dialogue 0.20 | 35 % (the outlier) | 6 elements at 107 s |
| IC | first build 160 s → first follower 199 s → HUD 256 s → first free choice 312 s → scripted part ends 356 s | world «+» icons, glow on the CTA; no dim in the city | city line visible 81 %, non-blocking | HUD 256 s, orders 356 s |

**Rules for minute 5** (corridor.first_choice, dim_world, pointer_size, instruction_words_*, face, blocking_talk):
1. Something pointed, decided or new every ≤ 15 s in the first 3 minutes of a loop game, ≤ 40 s up to minute 10
   (PoK 15.9 s, KS 21 s, LA 39 s).
2. Every step finishes on the game event it teaches (8/8); talk-only taps ≤ 15 % of steps.
3. The first two-way choice only after the player has met what it weighs: references 67–618 s (PoK's first card has one
   direction only; its first two-way choice is at 79 s).
4. No dim over a distinct world target (6/8); a dark game at most 0.31 (LA); modal dims 0.39–0.90.
5. Pointer ≥ 0.9× the target, fingertip on it; drags get a hand that performs the whole gesture.
6. Blocking talk ≤ 20 % of the first 3 minutes (median of 5 games 11 %); front-loaded, then falls (PoK 17.5 → 1.8 %).
7. The HUD is earned: each group arrives with its own beat when first needed (7/8).
8. Waits removed while teaching (builds 3–6 s; first timer > 5 min only after 25 min in TS).

## 3. Minutes 5–15: the tutorial lets go

| | Lets go | First free choice | First hub | Story beats | Money |
|---|---|---|---|---|---|
| PoK | no chain; mentor per feature | 172 s menus | 172 s nav bar | 0 cutscenes; opt-in story cards | RV offer + interstitial ≈5 min (the exception) |
| TS | part 1 ends 597 s; part 2 at level 4 (1018–1175 s) | 618 s | 597 s (full HUD) | 2 camera follows (6 s), name asked 519 s | none |
| GS | 522 s first free hub | 522 s (2nd design choice unpointed) | 198 s | comics 14.6–18.4 s, build scenes 3.9–6.5 s | none |
| KR | from level 2 no self-opening cards except new tower levels | 202 s | 118 s map | level cards | none |
| KS | never visibly (hand still at 1588 s) | 336 s | 284 s | 13 scenes in 30 min, median 17 s, skip from 2 s | none |
| BB | after round 8 (≈340 s: 96 s of free shop) | 340 s | 479 s | none | – |
| LA | never (the quest card decides) | – | 107 s | 5 scenes in 22 min: 43 / 5.3 / 22 / 19.5 / 112 s | none |
| IC | 356 s (6 min) | 312 s | 151 s | 3 videos + a 7 s idol shot + 1 dialog | none in 15 min |

**Rules for minute 15** (corridor.ads, forced_defeat, scene_length, reward_cutscene):
1. The scripted tutorial lets go between 6 and 10 minutes (3/5: IC 6, GS 8.7, TS 10) — or keeps a light guide (quest
   card, hand on the quest bar) that never blocks (KS, LA).
2. 0 ads and 0 unsolicited paid offers (6/7; PoK the exception); popups wait for tutorials, dialogue and reward
   flights (6/8).
3. No forced defeat on the main path (7/8); a scripted loss is allowed only if it costs nothing and pays the same (BB's
   round 6).
4. No cutscene for a level-up, unlock, first build, reward or victory (8/8): a ≤ 2.5 s banner or card. Scenes are for
   premise, threat, a new character, a loss, a new mode; non-intro scenes median ≤ 20 s.
5. A second speaker or system arrives with its owner (TS's pilot at 460 s, IC's servant at 685 s).

## 4. Minutes 15–30: the session's peak and the first asks

| | 15–30 min |
|---|---|
| PoK | raids and PvP deaths (2.8–3.0 s RIP card, no setback); chests every 5 fights |
| TS | level 4 part 2 (houses, a field); first long timer (59:57) at 26.5 min; bank only on tap |
| GS | match-3 levels 3–5; first non-story popup (notifications ask) at 26 min |
| KR | levels 2–3; rating prompt + hero bundle stacked at 34 min (its anti-pattern) |
| KS | first defeat 972 s turned into the recruit goal; rating prompt 1072 s right after chapter card 4 |
| LA | the Mayor's death (1172–1284 s, 112 s, the session's emotional peak, set up 20 min earlier); the next goal in 15 s |
| IC | merge mode (832 s), sacrifice video (1016 s), first big reward fly (1121 s), rate-us 1168 s → starter pack 1179 s, push ask with a reason 1497 s |
| BB | hub, hero choice (563 s), the normal run loop |

**Rules for minute 30**:
1. The first unsolicited system or money popup comes late: 18 / 19.5 / 26 / 34 min (KS, IC, GS, KR), median ≈23 min;
   one at a time, never stacked (KR's stack is the anti-pattern); a push ask in context with its reason (IC).
2. The session has one peak that was set up earlier (LA's loss after 20 minutes with the Mayor; KS's first defeat
   turned into a goal) and ends on a goal, never on a dead end.
3. The first long timer (> 5 min) only after ≈25 min (TS).
4. Speakers in the session: median 2; casual = 1 mentor, story = 3–6.

## 5. How to use it

- Building a first session: lay your timeline next to the rows above; every gap (nothing new for 40 s, a choice before
  the player knows what it weighs, a reward scene for a small event) is a design change before it is a ticket.
- Auditing a build: record the first session like a player (references/device-study.md), fill `audit/metrics.json`
  (device-study.md §5), run `design audit check` — `corridor.*` prints each value against the references' range and how
  many of them sit inside the limit.
- `design pacing` on the same timeline gives time-to-fun, gaps and passive share (retention-and-ftue.md).
