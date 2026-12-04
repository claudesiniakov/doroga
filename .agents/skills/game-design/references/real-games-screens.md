# How top-grossing mobile games solve each screen job

Read this when designing or judging a mobile game's first session screen by screen (audit.md §3.0, writing.md,
godot-tutorial, godot-cutscenes, godot-mobile-ui, godot-vfx-juice). The owner of a mobile game asked to "take real
profitable games as the example": for a mobile game the bar is these games, books and PC premium titles explain why.
Evidence with sources and tags: research/06-profitable-mobile-screens-a.md (tutorial, guide, toasts, results, hub,
Russian) and -b.md (intro, boss, defeat, feel, HUD, tone). Structured form: data/reference-board.json. Tags: [V] read,
[GF] observable/video, [M] remembered (confirm on a walkthrough), [I] inference. Copy structures, never content.
**Measured since (2026-11-13):** the first 30 minutes of 8 top-grossing games played live or read from video
(ftue-timelines.md, data/reference-games, `design audit corridor`). Where a line below disagrees with them it is
marked **[web]** and the measured rule follows it; measurements win.

Games by revenue tier: Legend of Mushroom, AFK Journey / AFK Arena, Whiteout Survival, Last War, Capybara Go!,
Archero / Archero 2, Survivor.io, Royal Match, Clash Royale, Brawl Stars, RAID, Genshin / Honkai: Star Rail.

## 1. Coach mark (a gated tutorial step)
- One target, one gesture, one line: the hand and the highlight sit on the same control; the hand performs the real
  gesture (a tap pulse for a tap, a drag path for a drag); the text never covers the target or what it names
  (Clash Royale card drag, Habby joystick, AFK Arena glowing portrait) [GF/M].
- Only the target takes input; the step completes by doing the action, never by OK/Next; each step persists [V/GF].
- Instruction: imperative + object, ≤ 10 words; a reason only when the purpose is invisible, in a character's voice.
- Guidance tapers: early steps pointed at, later ones unguided; idle hints after a few seconds (Royal Match) [GF].
- Text and movies skippable, action gates not (AFK Journey) [V].
- **Check on a build:** hand + highlight on the same control in every gated frame; no line over its target/context;
  no floating line without a target (godot-tutorial `untargeted`, `bubble_context`).

## 2. Guide character
- A bust portrait on one side with a name plate, the box docked to the bottom safe area; ≤ 2 lines per tap, ≤ 3 taps
  before control returns [GF/M]. The guide has a role and reacts to the game state: Royal Match's King (nervous near a
  loss, flexing on a win), Whiteout's grandfather (dies at ~3 min, a snowstorm deadline follows), AFK Journey's Merlin,
  Capybara Go's playful revenge plot [V/GF]. Legend of Mushroom has no story at all and still teaches by doing [V].
- Never auto-advance story text: a line stays until tapped (AFK Journey "dialogue too fast" complaint) [V].
- **Check:** a speaker panel, not a floating bubble; the guide's lines carry information (who, what, why), not mood.

## 3. Toasts and gains
- Gains are motion, not text: rewards fly from the source into the counter that stores them (Royal Match) [GF].
- Text toasts only for refusals and unlocks: one at a time, queued, ~2–3 s, outside the thumb zone [M/I] **[web]**: measured toasts
  live 2–5 s, non-blocking, queued with a ≈0.2 s gap (BB, IC, LA 2.5–3 s; an error pill 4.9 s) [L/V].
- "Not enough X" always opens a way to get X (use / earn / buy), never a dead end [V/GF].
- **Check:** no two messages at once; no message repeated on adjacent screens; the toast is sized from the viewport
  (a toast measured before layout stacked its letters in a column in Wanderer).

## 4. Result screen
- Order: verdict → progress → reward row → one primary CTA that continues the loop (Continue / Play Again / next
  stage); buttons appear after the reward animation lands; the ×2 ad is secondary and never the only exit; the fail
  branch carries the monetized continue (Royal Match "Play On" with a visible X) [V/GF].
- **Check:** the summary is readable (never under a tutorial dim); one primary CTA; the next step is obvious.

## 5. First hub visit
- Exactly one lit CTA; every other feature visible, greyed, labelled with its unlock condition; an unlock plays a
  celebration and leads straight into a guided first use; idle games spread unlocks over days (Legend of Mushroom
  14 days, Habby several days, Whiteout's world map at ~90 min) [V/GF]. A red dot means an action is waiting.

## 6. Intro (first 60 s)
- Two camps: gacha RPGs open with a cinematic (AFK Journey 42 s; Genshin/HSR/RAID 70–180 s), Habby, Legend of
  Mushroom, Last War, Whiteout give control at 0 s [V/GF]. Long or unskippable intros were patched later (Genshin
  dialogue skip 4.5, HSR skip with a summary 3.4, Rise of Kingdoms off-switch) [V].
- An intro before control is ≤ 45 s and states world, threat, goal and the player's role in ≤ 4 short lines over
  readable images; stakes then come through play within 3 minutes (Whiteout's death and deadline) [I from V] **[web]**:
  measured intros run ≤ 70 s with the first input inside them as a diegetic act (KS 67 s, LA 43 s; IC 130 s the
  outlier), and a threat premise shows the threat and a named person at risk ≤ 30 s (KS, LA) [L/V]. Skip, where it
  exists, appears ≤ 2 s in and lands in the watched end state; 2 of 4 measured intros have none (LA, IC) [L/V].
- **Check (blind retell):** a fresh viewer of the frames can say who the hero is, what is wrong with the world and
  where to go. Aphorisms and camera moves over unreadable terrain fail.

## 7. Boss entrance
- Announce it before it arrives (Archero 2 red icons on the progress bar), clear or pause the small enemies, lock the
  arena (Survivor.io), spawn with a wide screen-top HP bar; a named title card on the first meeting only (Genshin
  "Ruler of Death") [V/GF]. Pay off the kill within 1–2 s (chest, heal, wheel) [GF/I].

## 8. Defeat
- Neutral wording, keep what was gathered (Archero 2), ≤ 3 next steps (retry, one concrete upgrade, idle/help), a
  revive at most once per run (Archero: 30 gems, 5-s window) [V/GF].

## 9. Feel and smoothness
- Hitstop ≤ 0.15 s, on the attacker, scaled by hit weight; zero for ranged, AoE and routine auto-attack ticks; the
  world keeps moving (Genshin hitlag) [V].
- Camera shake and screen flash only on heavy events (crit, boss slam, phase change, explosion), never on every
  auto-attack; toggles for shake, flashes and damage numbers (HSR Eye Comfort mode was a retrofit after complaints)
  [V/I]. Target: 0 shakes per minute of routine combat.
- Every hit reads at the fastest battle speed and muted (auto-battlers sell ×2–×4 speed) [V].
- 30 and 60 fps options, default by device; simulation independent of frame rate (Genshin, HSR, Diablo Immortal) [V].

## 10. HUD
- Identity top-left (avatar, level, power), then ≤ 4 currencies as icon + short number, "+" only where buying is
  possible, no text labels [GF from store screenshots]. Squad auto-battlers use portraits as ultimate buttons
  (Hero Wars ~21% of width) [GF].

## 11. Russian
- Store copy of Royal Match, Brawl Stars, Clash Royale, AFK Journey, Survivor.io uses the formal «вы» [V]. In-game
  tutorial lines were not reachable; pick one register for system text and keep it; a guide character may say «ты»
  in character (writing.md §1 rule 9).

## 12. Portrait Auto-RPG / Roguelite Reference Patterns (2026-11-23 Study)
Measured via static XAPK unpacking of **Capybara Go!** (`com.habby.capybara`), **Survivor.io** (`com.dxx.firenow`),
and **Legend of Slime** (`com.loadcomplete.slimeidle`) (`data/reference-games/*.json`, `STATIC_STUDY.md`) plus live
headless Android play of **Capybara Go!** Days 1–30 (`LIVE_STUDY.md`, `t002`–`t085`).

- **3-tier backdrop discipline [L/S]:**
  - Major Hub tabs & sub-screens (Hero, Talents, Hearth/Base, Shop) use a **100% full-viewport opaque/atmospheric
    backdrop** — never a rectangular dark cutout floating behind just the character (`CG t069, t075`).
  - Modals, 1-of-3 skill picks, and unlock announcements use a **full-viewport ~80–85% dark scrim** covering the
    entire viewport seamlessly (never cut off at a hard horizontal seam under top HUD bars) (`CG t014, t025, t065`).
  - Inline road/event binary choices use **0% scrim** and split the bottom action bar (`CG t034, t039`).
- **Tutorial overlays never reflow underlying UI [L/S]:**
  - Coach marks float strictly on a higher overlay layer using a 4-sided raycast cutout (`SIO L/R/U/D RaycastMask`,
    `LoS Left/Right/DownCover`) + pointing hand + ripple (`CG t002, t067, t069`). Underlying controls must never shift
    or squeeze (`no_layout_squeeze` in `godot-tutorial`).
  - Progressive feature tutorials fire just-in-time on first open (`LoS` 70 per-feature `TutorialManager_*`, `CG` 27
    table-driven `tbguide_guide` steps gated by `chapter,day`), with a reduced hub bar during early FTUE (`LoS ExTuto`
    4 tabs → 6 tabs).
- **Locked controls never stack prose over dimmed labels [L/S]:**
  - Locked tabs/tiles show a clean prominent padlock icon + readable feature title (no stacked condition sentence
    fighting the label).
  - Tapping a locked button always gives the **exact numeric unlock condition** via a dedicated lock popup or
    gold-bordered banner (`CG function_*_locktip t071–t073`, `SIO LockNode`, `LoS InterfaceUnlockConditionToastSetter`).
- **Zero-walk Hub + instant building grid/drawer [L/S]:**
  - Portrait auto-RPG hubs keep an ambient animated backdrop + 1 big center CTA + 3–5 bottom tabs, while all town
    buildings/services open instantaneously via a unified grid or drawer (`CG t067, t079`) — never forcing manual
    walking across a town map to click an NPC.
- **Paper-doll Hero screen [L/S]:**
  - Live hero centered between symmetric 3+3 gear slots (dashed silhouettes for empty slots) with a Combat Power / stat
    strip above or below and quick upgrade actions underneath (`CG t085`, `SIO AvatarReplace`, `LoS PanelSlime`).

## Gaps (verify on walkthrough videos before relying on them)
Exact hand shape, text-box positions and seconds-to-buttons are [M]; camera-shake frequency in top-grossing games has
no developer source; Game UI Database and Fandom were blocked during research — see the video list in -a.md.
