# Screen flow: hub, taps to play, results, Back, modals, locks, reach

Read this when: auditing or designing which screens exist and how the player moves between them (modes `audit`,
`review`, `progression`), writing a flow.json for `design flow`, or checking that every built screen is reachable and
every unlock is reached. How a screen *looks* (layout, safe areas, thumb zones, widgets, a Back router, probes on
emulated phones) is godot-mobile-ui's job; this file is *which* screens, *how* they connect and *when* they open.
Evidence and links: research/04-flow-meta-currencies.md. Tags: [V] read/official · [V, snippet] excerpt only ·
[E] estimate · [GF] observable game fact · [I] inference. Studios almost never publish tap counts or modal limits,
so most thresholds are [GF]/[I].

Contents: 1 Rules · 2 Thresholds per genre · 3 flow.json and reach.json · 4 `design flow` checks · 5 Building the
graph from code · 6 Recurring audit findings

## 1. Rules (precedent per rule)
1. **One dominant primary CTA on the hub**, thumb-reachable, labelled with the next concrete step (Battle, Level 37,
   Start). Royal Match: the single Play button, "generally only two actions" (play, castle task) [V]
   https://funovus.com/blogs/royal-match-dominates-match-3-what-can-all-designers-learn ; Clash Royale's Battle tab
   centred in the bottom bar [GF]; Brawl Stars' large Play bottom-right [GF]; Clash of Clans 2026 gives Battle and
   Build equal weight as "the two halves of the core loop" [V]
   https://supercell.com/en/games/clashofclans/blog/news/weve-revamped-the-clash-of-clans-user-interface/
2. **Gameplay before menus.** Cold start = play: no splash, menu, account, agreement, rating or push prompt first;
   play "as soon as possible" (Apple) [V] https://developer.apple.com/app-store/onboarding-for-games/ ; Habby drops
   players "straight into gameplay" [V]; Clash of Clans opens on a goblin raid [V]; Clash Royale runs 5 tutorial
   battles before deck building [V/GF]. Ratings, push, daily challenges, tournaments come after onboarding [V].
3. **Few taps to play.** Returning player, popups dismissed: 1 tap for arena and hybrid-casual (Battle / Start), ≤ 2
   for match-3 (level → booster popup → Play), 0 when the hub is the game (Legend of Mushroom's live auto-combat,
   Monopoly GO's board) [GF]/[I]. Launch popups queued one at a time, ≤ 2–3 dismiss taps [I].
4. **Result → reward reveal → one dominant Next back into the loop.** Royal Match: rewards revealed in sequence and fly
   to their counters [V]; the result leads into the next level or onto the hub with the next CTA lit [I]; the upsell
   sits on the *fail* branch (extra moves, revive, retry), not on the win [V] https://naavik.co/deep-dives/royal-match/ ;
   Archero 2 places ad retries after engagement, never on the first level [V]. A result whose only button is Home, or
   that needs 3+ taps to play again, is a dead end.
5. **Show what is at stake** on results and quit prompts: Royal Match's Butler's Gift bar and the quit warning of lost
   event items [V]; Brawl Stars win streaks on home, victory screen and profile [V].
6. **Android Back defined on every screen**: top modal → previous screen → hub → "Quit?" confirm; in a real-time match
   Back opens pause (or nothing in PvP); game progress is never lost. Google Play core quality: Back_Button_Nav,
   T-Back_Nav, State_Preservation [V] https://developer.android.com/docs/quality-guidelines/core-app-quality . Godot:
   `application/config/quit_on_go_back` is true by default — Back quits the app from any screen until the project
   turns it off and handles `NOTIFICATION_WM_GO_BACK_REQUEST` (godot-mobile-ui's ScreenRouter does) [V, Godot docs].
7. **≤ 2 stacked modals** (shop → purchase confirm); features introduced one popup at a time between levels (Royal
   Match) [GF, snippet]/[I].
8. **≤ 5 top-level destinations**; secondary actions grouped by *when* they are used, inside the core button (Clash of
   Clans 2026 moved Battle Log and Edit Army into Battle) [V]; Clash Royale and Habby ~5 bottom tabs [GF].
9. **Locked features stay visible with their condition and progress; an unlock is a celebration plus a guided first
   use.** Balatro's Collection shows each unlock condition [GF, snippet]; Habby greys out features until unlocked [V];
   Clash Royale arenas gate card pools [V]; Clash of Clans teased the Builder Base with a capsized boat [V]. A
   "coming soon" without a condition is a goal the player can't pursue.
10. **Badges only for a real action**; a child badge lights its parent tab; it clears on visit. CoC 2026: the Shop pip
    shows "when there's a real reason to visit" [V]; always-on dots cause red-dot blindness [GF, snippet].
11. **Every built screen is reachable; every gate is honest; every unlock is reached.** A built screen with no entry is
    an orphan (wasted work or forgotten wiring). A gate the player can walk around (a second button, a deep link, a
    debug path left in, a "continue" that skips the tutorial) is no gate. An unlock the economy never reaches inside
    the modelled horizon hides a whole system — check `design flow --reach` against `design sim` milestones. Never
    gate the sink of a currency the player already earns: Habby opens the passive upgrade (the gold sink) right after
    run 1 [V]; Royal Match opens the castle screen as soon as stars are affordable [V] (economy.md §7).
12. **Put the game in the hub when the genre allows**: Legend of Mushroom home = combat [V]; Hades' walkable House [GF];
    Monopoly GO "press one button to roll… the game does everything else by itself" [V].

## 2. Thresholds per genre
| Metric | Hybrid-casual / arena PvP | Idle / auto-RPG | Roguelite premium | Gacha RPG | Match-3 | 4X / builder |
|---|---|---|---|---|---|---|
| Taps launch → core, returning | ≤ 1 | 0–1 | new run ≤ 4, continue ≤ 2 | ≤ 1 | ≤ 2 | 0–1 |
| Cold start → first gameplay | 0 menus | 0 menus | ≤ 1 menu (title → play) | prologue ≤ 1 tap | level 1 at once | tutorial raid at once |
| Launch popups before the CTA works | ≤ 2 [I] | ≤ 3 [I] | 0 [I] | ≤ 3 [I] | ≤ 2 [I] | ≤ 3 [I] |
| Spendable currencies in session 1 | 3 | 4 | in-run 1, meta ≤ 1 | 4 | 3 | 4 |
| Currencies by ~D7 | 6 [I] | ~10 by D14 | 4–7 over the game | 9–10 | 3 + 1 token per event | 6–8 [I] |
| Top-level destinations | 5 | 6 [I] | hub = a space | 6 [I] | 5 | 2 core + ≤ 5 |
| Meta systems open in session 1 | 1 (passive upgrade) | 2–3 | 0–1 | 2–3 | 1 (castle/area) | 2 (build, battle) |
| Stacked modals max | 2 [I] | 2 [I] | 2 [I] | 2 [I] | 2 [I] | 2 [I] |
| Taps result → next core action | 1–2 [I] | 0 (auto) | 1–2 [I] | 1–2 [I] | 1–2 (Next → Play) | n/a |
Basis: Clash Royale / Brawl Stars / Snap / Habby / Royal Match / Legend of Mushroom / Genshin / CoC observations and
analyst teardowns ([V]/[GF], research/04 §2); cells marked [I] are inferred. Presets carry the CLI limits in their
`flow` block (`taps_to_core`, `result_to_core`, `max_hub_destinations`; `max_modal_depth` defaults to 2) and the
currency cap in `onboarding.max_currencies_first_session`. The project's own rules win.

## 3. flow.json and reach.json
templates/models/flow.example.json:
- `screens[]`: `id`, `kind` (boot | hub | core | screen | modal | overlay | result | cutscene), `back` (none | close |
  exit | a screen id — what Android Back / Esc does), optional `unlock` `{ "by": "chapter 2", "reached": true|false }`.
- `edges[]`: `from`, `to`, `via` (the button), `taps` (default 1) or `auto: true` with `when` (signals, timers,
  first launch). `start`, `core[]` (screens that count as playing), `limits`, `platform`.
- Mark first-launch-only edges with `when: "first launch"`: `design flow` prints the first-launch path as
  `DESIGN FIRST-LAUNCH <path>` and measures `taps_to_core` for a returning player separately. Back to a named screen
  counts as one tap.
- `--reach reach.json`: `{ "<unlock by>": <minutes when the model reaches it> | null }`, e.g.
  `{ "chapter 2": 14, "arena 5": null }` — take the minutes from `design sim` MILESTONE p50 of the casual persona (or
  `design pacing`); `null` = never reached in the horizon → the gated screen is unseen.
- In an audit the graph is **the build as it is** (every scene found in code, every Back as coded); a target graph
  goes into the ticket's Should.

## 4. `design flow` checks
| Check | Fails / warns when | Fix |
|---|---|---|
| schema | no start, unknown screen ids, no core screen; unknown kind (WARN) | fix the graph |
| reach | a screen has no path from start (orphan) — FAIL | wire an entry with a condition, or cut it |
| dead_end | nothing leaves a screen and Back is none/missing (FAIL); a result without a direct edge to core (WARN) | add the way out; Next → core |
| taps_to_core | taps from start to core for a returning player > limit (FAIL) | remove menus/popups; one CTA |
| result_to_core | taps from each result back to core > limit (WARN); no way back (FAIL) | Next / Retry on the result |
| back | Back missing on hub/screen/modal/result; `none` on a non-blocking screen; hub Back not exit | define Back everywhere |
| modal_depth | modals stacked deeper than the limit (FAIL) | flatten; replace a modal by a screen |
| hub | a hub with more tap destinations than the limit (WARN) | group by when used; unlock over time |
| unlock | an unlock with `reached: false` or `null` in --reach (WARN) | move the gate inside the horizon or accept it as late-game |
| loop | no cycle core → result → (hub →)* core (FAIL) | close the loop |
Open the graph chart: orphans and dead ends are drawn apart from the main path.

## 5. Building the graph from code (Godot first; same idea elsewhere)
- **Screens**: `.tscn` files under ui/, menus/, screens/ with a Control root (`grep -l 'type="Control"' -r --include=*.tscn`);
  scene switches `change_scene_to_file|change_scene_to_packed`; a screen manager (`show_screen|push_screen|open_popup|
  popup_centered|\.instantiate\(\)` + `add_child`); Unity `SceneManager.LoadScene`, panels toggled with `SetActive(true)`;
  web routes. Every scene found is a node, seen in the build or not.
- **Edges**: each Button's `pressed` handler (`pressed.connect|_on_.*_pressed|onClick.AddListener`) → its target;
  automatic switches from signals (`battle_finished|died|run_ended|level_complete`) → `auto: true` with `when`.
- **Back**: `_notification` with `NOTIFICATION_WM_GO_BACK_REQUEST`, `ui_cancel` handlers, `quit_on_go_back` in
  project.godot. No handler + default setting = Back quits.
- **Unlocks and bypasses**: `unlock|is_unlocked|required_level|min_stage|feature_open|tutorial_done` → the condition;
  then grep every *other* path into the same screen (a second button, a shortcut, a deep link, a debug key, a save
  flag that skips) — each one is a bypass to report.
- Screens you saw in the true first run vs screens in code: found but never seen → check reach; seen but not in code
  search → your grep missed a pattern, widen it.

## 6. Recurring audit findings (generic) → tickets
- **Orphan screen** (built, no entry) → major: wire it with its unlock condition or cut it.
- **Dead-end result** (only Home, or 3+ taps back to play) → major: one Next into the next run/level.
- **Gate bypassed by a shortcut** → major; blocker when it skips the tutorial.
- **Systems gated beyond what the player reaches** in the modelled horizon (`--reach` null) → major: move the gate or
  state it as deliberate late-game content in the docs.
- **Back quits the app** from a sub-screen or a fight (Godot default) → blocker on Android.
- **Hub without a primary CTA** (6+ equal buttons, the Play button not the biggest) → major.
- **Menus or popups before the first gameplay** on a cold start → major (rule 2).
