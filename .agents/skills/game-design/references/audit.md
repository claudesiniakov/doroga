# Audit: review a whole build like a lead designer and write fix tickets

Read this when: the user asks to review, play through or find what's wrong with the game (mode `audit`), or any time
a build — not a document — is being judged. The output is `audit/report.md`: tickets that say what is wrong, why
(with a precedent) and exactly how it should be, so another agent can fix each one without asking. Kit:
`design audit init` copies templates/models/{inventory,teach,flow}.example.json and templates/docs/<lang>/
audit-report.md into `audit/` (never overwrites); `design audit check` validates everything.

Contents: 0 Project rules · 1 Inventory · 2 A true first run, every transition watched · 3 Layer reviews ·
4 Docs vs build · 5 Tickets · 6 `design audit check` until PASS · 7 What to tell the owner · 8 Worked example

Why this procedure exists: reviewing a game by its docs and numbers misses what a player sees at a glance — an
intro where nothing happens, a boss entrance without the boss, no tutorial, an actor walking backwards while a timer
drains, a screen nobody can reach, a currency nothing spends. Every step below forces looking at the build itself.

## 0. Project rules
- [ ] AGENTS.md / GEMINI.md and docs: language, who approves numbers and texts, "discuss only" rules, where data lives.
- [ ] Read every design doc and write down each **promise**: screens, mechanics, tutorial steps and hints, rewards,
      cutscenes, currencies and what they buy, unlock conditions — with `doc:line`. §4 checks each one in the build.
- [ ] The build to test: commit, export or the editor project; the engine executable; the project's own capture,
      autoplay or test tools (AGENTS.md, scripts/, tools/) — they beat the generic ones.
- [ ] Dev flags that change the first run: `grep -rnE "get_cmdline(_user)?_args|is_debug_build|has_feature\(\"editor\"\)|skip_?(intro|cutscene|tutorial)|debug_start|fast_start|cheat|DEV_|SKIP_" --include=*.gd --include=*.cs`;
      `override.cfg`; `run/main_scene` pointing at a test scene; debug autoloads. Note each — they must be OFF.

## 1. Inventory (audit/inventory.json)
Everything the player can see, do, earn or watch, each with `where` (file:line or doc:line). Three sources, merged:
**code** (complete but silent about experience), **docs** (intent), **the build** (truth). An item in code but never
seen in the build is a finding candidate (orphan, unreachable); an item in docs but not in code is a promise to
check (§4).
| Kind | Godot greps (adapt names; Unity/web equivalents in parentheses) |
|---|---|
| screens | `.tscn` with a Control root under ui/, menus/, screens/; `change_scene_to_file\|change_scene_to_packed\|show_screen\|push_screen\|open_popup\|popup_centered` (SceneManager.LoadScene, SetActive(true); routes) |
| inputs | `[input]` in project.godot; `is_action_(just_)?pressed\|_unhandled_input\|_gui_input\|InputEventScreen(Touch\|Drag)\|pressed.connect\|_on_.*_pressed` (Input.GetKey, onClick.AddListener, pointer handlers); holds and swipes are inputs too |
| mechanics / rules | autoloads; state machines `enum State\|match state\|change_state`; death and loss `die\(\|on_death\|game_over\|lose`; balance tables (.tres, .json, .csv) |
| features | `unlock\|is_unlocked\|feature\|enabled_\|required_level\|min_stage`; every menu entry |
| currencies | `enum (Currency\|Resource)\|wallet\|add_(gold\|coins\|gems)\|spend\(\|can_afford\|balance`; save-file keys; HUD labels bound to amounts. List **every** enum member and saved balance — also the ones nothing uses (`status: unused` → dead currency) — plus every currency the design docs plan (`status: planned`, e.g. "each meta layer has its own currency"): the map is judged on the whole plan, not only on what is built. Per-entity counters (signs per hero, glory) count too |
| moments | cutscene specs and players `cutscene\|play_cutscene\|Dialogic\|DialogueManager\|AnimationPlayer.*play\("(intro\|boss)` + their trigger conditions (`first_time\|seen_\|flags`); celebrations `level_up\|reward\|victory\|chest\|unlock_popup` |
| transitions | the core-loop state machine and its signals `fight_start\|combat_end\|battle_won\|died\|retreat\|resume\|run_end\|result` |
| tutorial | `tutorial\|onboarding\|ftue\|hint\|tip\|coach\|first_time\|highlight\|hand_pointer` — compare with what the docs promise |
Inventory fields: `screens` and `mechanics` (must reappear in flow.json / teach.json), `features` (feature-card short
form, feature-review.md §1), `currencies` (currency map, economy.md §7), `moments` (moment map, moments.md §1),
`transitions` (`watched` sheet, `code` file:line, `ok`), `build`, `first_session_minutes`.

## 2. A true first run, every transition watched
**Fresh save.** Find the save (`grep -rn "user://"`; Godot on Windows: `%APPDATA%\Godot\app_userdata\<config/name>\`,
or `%APPDATA%\<custom_user_dir_name>\` with `use_custom_user_dir`; Android: app data). **Copy it aside, empty it, run,
restore it after** — never delete the owner's progress without asking. Cutscenes and tutorials ON, every dev flag of
§0 OFF, the shipped aspect (portrait phone ≈ `--window 540x1200` for overview sheets). **Every screen state of the
first run is also captured as a FULL frame at phone resolution (1080×2400 for 20:9)** into `audit/frames/` with
neutral names (`01.png` …): sheet cells at 270 px hide stacked letters, clipped labels and unreadable dims — the
owner sees the full frame on the phone. Capture again after every late change: a toast added after the audit
shipped broken because nobody looked at it in the real flow.
**Capture.** The project's own capture/autoplay tools first. Otherwise `design watch` (Godot only, Movie Maker →
one contact sheet):
```
design watch --godot <exe> --path <project> --window 540x1200 --fps 5 --seconds 600 --every 10 --name first_run
design watch --godot <exe> --path <project> --window 540x1200 --fps 30 --from 95 --seconds 10 --every 0.25 --name fight_end
```
- Game args that start with `--` go after a bare `--` or as `--args="--x --y"`; also `--scene res://…` (start a test
  scene), `--timeout s`, `--keep` (keep raw frames). ≤ 60 frames per sheet (`--every` is raised automatically); low
  `--fps` only for the overview [I].
- Read every line: `DESIGN SHEET <png>` (inspect it with `read_file` and look at every tile), `STILL a–b` (nothing moved in
  that span — dead air, a frozen game, or the player watching nothing for N seconds), `BLANK a–b` (black frames),
  the AUDIO peak (silent?), and the `motion` check (WARN if every sampled frame is identical — stuck game or failed
  capture).
- Movie Maker records; it does not play. When the run needs input, use the project's autoplay/bot flag or a test
  scene that drives the inputs, or record a device (`adb shell screenrecord`) and extract frames; record the parts
  that play by themselves directly.
**What to record.** The first ~10 minutes as an overview, then a dense sheet (0.1–0.25 s) of **every core-loop
transition**: start (hub → play), first contact, fight start, fight end, resume, level-up/pick, reward, death,
retreat/return, result, back to hub, next run — and every cutscene and celebration of the moment map.
**For each transition read its code path** (the handler of the signal/state change, to the end) and answer, with the
frames AND the code (feature-review.md §3 checklist):
1. Where does each actor go? Does anything move backwards (a return to a stored start position, a walk-back)?
2. Does any timer, fuel, HP or score tick while control is taken (fight, cutscene, reveal, pick, scripted walk)?
3. Is the camera continuous (no snap between consecutive frames, no unrequested re-frame)?
4. Who has control in each frame, and is input accepted the moment control returns?
5. Does the player see why (cue before, result after)?
Write each into inventory `transitions[]`; `ok: true` only when frames and code agree.

## 3. Layer reviews (in this order; each produces tickets)
0. **The player's eye — first, before any model** (why: evals/wanderer-apk-2 — every mechanical check passed,
   the owner found the tutorial, texts, layout and smoothness awful):
   - **First session like a player, side by side with the references' corridors** (why: the 8-game study of
     2026-11-13 — on its own our first session looked acceptable; next to the hits it was outside their range on the
     first choice, the world dim, the pointer and reward cutscenes; ftue-timelines.md):
     1. Play the build's first 30 minutes the way the references were measured: `design device` on an Android build
        (device-study.md §3); `design watch` + the project's autoplay only when no device runs it (say so). Keep
        `audit/timeline.json`, `audit/frames/` and fill `audit/metrics.json` (device-study.md §7).
     2. `design audit corridor [--dir audit] [--metrics f]` (also run by `design audit check`): each value against the
        references' range. `corridor.<metric>` FAILs where the references agree — game frame ≤ 20 s, core action
        ≤ 75 s after it, reward ≤ 60 s after that, no line > 15 words before the first action, first two-way choice
        ≥ 60 s, world dim ≤ 0.31, pointer ≥ 0.9× the target, instruction median ≤ 9 words, feeling share ≥ 10 %,
        template share ≤ 15 %, ≤ 2 narrator lines, intro ≤ 70 s, 0 ads in 15 min, 0 routine shake and hitstop, CTA
        ≥ 36 pt, body cap ≥ 9 pt and x-height ≥ 7.5 pt, no cutscene > 2.5 s for a reward or level-up — and WARNs
        where they split. Each line names the rule id, the references' range and k/n inside.
     3. Lay our timeline next to ftue-timelines.md minute by minute: what has happened by minute 1, 5, 15 and 30 in
        theirs and not in ours is a ticket even when no number leaves a corridor.
     4. Every corridor FAIL is a ticket whose Why names the references and their numbers. No `audit/metrics.json` is
        a FAIL (`corridor.metrics`) for a mobile game; SKIP when `inventory.platform` is pc/steam/console/desktop/web.
   - **Blind read** of `audit/frames/` by a fresh agent (blind-read.md): `design blind init --frames audit/frames
     --out audit/blind --lang <game language> --control <reference frames>`, intent first, then the reader, then
     `design blind check` (our frames are judged against the reader's score on the reference frames). Every
     FAIL (wrong screen, unclear action, unclear text, broken look) is a ticket that cites the frame name.
   - **Visible defects** on each full frame, looked at by you as well: letters stacked one per line, text or glow cut
     by the screen edge, an icon over a bar's text, a bubble over the content it talks about, a dim that hides what
     the step explains, two messages at once, the same message on adjacent screens. Any of these on the first-run
     path is a **blocker** (obvious breakage).
   - **Copy**: `design copy --path <project> --json --out audit` (writing.md). Telegraph lines on the first-run path
     are majors; in the tutorial, blockers.
   - **Smoothness as shipped**: frame pacing with the shipped fps cap and vsync (godot-vfx-juice `juice pacing
     --json` → `audit/frame-pacing.json`), shake/hitstop budget in a real fight (`juice budget`). Not measured on a
     phone → say so in the owner summary.
   - **Real games**: for each screen job (intro, coach mark, choice, result, hub, toast, boss entrance, death) name
     how 2–3 top-grossing mobile games do it (real-games-screens.md, `data/reference-board.json`) and the concrete
     difference. Books and PC premium titles are support, not the benchmark.
1. **Onboarding** → audit/teach.json mapping what the build *actually* teaches (cite triggers file:line) →
   `design teach audit/teach.json [--genre g]`, open the timeline chart (onboarding.md). Every input and mechanic from
   the inventory is a `mechanics[]` entry; `first_required` from the first run.
2. **Flow** → audit/flow.json with every screen found in code and Back as coded → `design flow audit/flow.json
   [--genre g] [--reach reach.json]`; read `DESIGN FIRST-LAUNCH` (first-launch path) and `taps_to_core` (returning
   player), open the graph (screen-flow.md).
3. **Features** → a card per feature (feature-review.md §1); cognitive walkthrough per step of the first loop (§2).
4. **Motion & time honesty** → the transition answers of §2 (feature-review.md §3).
5. **Moments & cutscenes** → the moment map (moments.md §1); every cutscene judged on its frames by godot-cutscenes
   `review` (or the rubric in moments.md §7). **Never accept a technical PASS** (spec lint, timings, verify) as a design
   verdict — look at the frames.
6. **Currencies & meta** → the currency map (economy.md §7) → `design sim` for sources, sinks and walls; unlock gates
   vs sim milestones (`--reach`).
7. **Pacing** → `design pacing` on the first-session timeline built from the first-run sheets (retention-and-ftue.md).

## 4. Docs vs build
One table in the report appendix: promise | `doc:line` | in the build? (`file:line`, frame `.png` at mm:ss) | verdict.
- **Promised but missing** (a tutorial, hints, a screen, a reward) → a finding; onboarding promises are blockers.
  Evidence: the doc line + the grep that finds no trigger + the frame where it should have appeared.
- **Built but unreachable** (code exists, no path) → a finding (flow `reach`).
- **Different numbers** in docs and data → `design lint` conflicts; the data table wins until the owner decides.
- A plan is not a feature: "will be added", "TODO" and a design doc describing hints are not hints.

## 5. Tickets (audit/report.md, template templates/docs/<lang>/audit-report.md)
`### D-NN [blocker|major|minor] <one line>` with six labelled lines (Russian labels in a Russian report):
- **Observed**: what the player sees + evidence — a frame/sheet `.png` path with the time, `file:line`, a CLI result
  (`design teach` FAIL untaught …) or a measured number with its unit (8 s lost, 3 taps, 64% of frames still).
- **Why**: the principle + a precedent with a tag and a source — a shipped game ([V]/[E]/[GF] + link) or a canon
  reference (references/<file>.md §N, Schell, Swink, Hodent…).
- **Should**: the target behaviour as an implementation spec: numbered steps in order, durations in seconds, who
  moves where (screen or world positions), what pauses and resumes, what is shown and heard, final-quality texts (writing.md; [brackets] only on names awaiting approval)
  for the owner, ids from teach.json / flow.json. Decide it yourself from precedent — don't hand the owner a
  question you can answer. Banned: "improve", "consider", "make it more epic", "polish", "feel better" without a
  measurable correlate.
- **Acceptance**: a verifiable check — a CLI check id that must PASS, a re-recorded sheet and what must be true in it
  (frame range, value unchanged, subject visible ≥ 1 s), a unit test, a telemetry event.
- **Fix owner**: one of the sibling skills or project code (table below).
- **Owner decision**: `no`, or `yes —` a question with 2–3 options and your recommendation (identity, taste, story
  text, paid things, final numbers when the project says the owner approves them).
Severity: **blocker** — a new player can't learn or finish the first loop, gets lost or stuck, quits, or sees obvious
breakage (no tutorial, an untaught critical input, a promised tutorial missing, walk-back, Back quits the app, a
dead end, the session-1 peak broken or invisible); **major** — hurts the experience or the economy (drain while
control is taken, orphan screen, dead-end result, gate bypass, unreached system, currency without source or sink,
dead air, no early loss); **minor** — polish. Inside a severity rank by how early and how many players hit it, then
cost to fix. One problem per ticket; one ticket may list every place it occurs.
| Fix owner | Takes |
|---|---|
| godot-tutorial | lessons, gates, pause, highlight/hand, hints, skip/replay (from teach.json) |
| godot-cutscenes | intros, entrances, payoffs: beat sheet, staging, camera, titles, handoff |
| godot-mobile-ui | screen layout, the primary CTA, badges, Back router, modals, locked-state visuals |
| godot-vfx-juice | input feedback, celebrations, reward reveals, telegraph visuals |
| godot-game-audio | go-signals, stings, music changes, feedback sounds |
| godot-character-animation | how characters move and react (walk forward, idle, reactions) |
| godot-3d-assets | missing or wrong models |
| game-design | rules, numbers, currency merges, unlock gates, the teach map, the flow graph (docs + models) |
| project code | state logic: resume from contact, timer pauses, unlock checks, save flags, wiring |

## 6. `design audit check` until PASS
`design audit check [--dir audit] [--report file] [--genre g]` runs teach (`teach.*`) and flow (`flow.*`) in-process,
cross-checks the inventory (`inv.screens` in flow.json, `inv.mechanics` in teach.json, `inv.features` taught and
complete, `inv.currencies` with faucets, sinks, meaning, where shown, first seen, the session-1 cap and same-sink merge
candidates, `inv.moments` peaks treated, `inv.transitions` watched + traced + verdict, and every `ok: false`
transition mentioned by a ticket) and lints the report: `report.tickets` (ids, severity), `report.fields` (six
fields), `report.placeholder` (leftover `<…>`), `report.precedent` (Why has [V]/[E]/[GF] and a URL, a
references/*.md path, §N or a canon name), `report.evidence` (Observed has file:line, a .png, a design/DESIGN/RESULT
mention or a number with a unit), `report.owner`, `report.blocker` (FAILs elsewhere but no blocker ticket),
`report.summary` (table = tickets), `report.missing`, and the player's eye: `eye.blind` (audit/blind answered and
checked), `eye.frames` (blind frames ≥ 1000 px tall), `eye.blind_ticket` (every frame with a blind FAIL cited by a
ticket), `eye.copy` (audit/copy.json, FAILs ticketed), `eye.pacing` (audit/frame-pacing.json), `eye.reference`
(≥ 3 top-grossing mobile games compared), and `corridor.*` (audit/metrics.json against data/reference-games, §3.0;
`--metrics f` reads another file). A FAIL in teach/flow/inventory is not a reason to edit the JSON
until it passes — it is a ticket. Re-run until `DESIGN RESULT PASS` (or WARNs you can justify in the report).

## 7. What to tell the owner
- The verdict in 1–2 lines, for a new player ("teaches nothing; the first boss is invisible; the loop works").
- Blockers first, in plain words, one frame each; then the count of majors and minors.
- Decisions only they can make (identity, taste, texts, paid things), each with options and your recommendation.
- What was not verified (a real phone, audio, long-term economy) and why.
- Where everything is (`audit/report.md`, inventory, teach, flow, sheets) and the fix order with the skill for each.

## 8. Worked example (a fictional game, "Noodle Rush": a mobile cooking time-management game)
```
### D-01 [blocker] Simmering (hold) is required on level 3 but never taught
Observed: true first run, level 3 at 4:12 — three bowls burn within 20 s (audit/watch/l3_start_sheet.png,
0:00–0:20); no hold prompt anywhere earlier; kitchen/pot.gd:88 simmers only on a press held ≥ 0.8 s;
`design teach`: FAIL untaught hold_simmer (critical).
Why: a non-discoverable input must be taught before its first required use, with the game waiting for it —
Celeste stops time and waits for the dash before Chapter 1 requires it [GF] https://celeste.ink/wiki/Prologue ;
references/onboarding.md §3.
Should: 1) Level 3 opens with lesson l_simmer (teach.json: gate action simmer_hold, pause true): shift timer and
customer patience frozen. 2) Everything dimmed except pot 1; a hand presses and holds on it (1.2 s loop); text over
the pot "[Hold to simmer]". 3) Passes on a hold ≥ 0.8 s: steam puff + "Perfect!" + bell within 100 ms, then the
timer resumes. 4) No hold in 4 s → replay the hand; a tap < 0.8 s → the pot wobbles + "[Hold longer]".
5) Save tutorial.l_simmer = done; replay from Settings → Tutorials.
Acceptance: `design teach audit/teach.json` PASS for untaught/late/gate on hold_simmer; a new watch sheet of level 3
0–15 s shows the timer frozen while the hand is visible and the first bowl simmering after the hold; restart → no
lesson.
Fix owner: godot-tutorial
Owner decision: no

### D-02 [major] The shift timer keeps running while the upgrade pick is open
Observed: audit/watch/pick_sheet.png (every 0.25 s, 2:40–2:52): the timer goes 0:41 → 0:33 while "pick 1 of 3" is
on screen — 8 s lost per pick; kitchen/shift.gd:52 does `time_left -= delta` in _process with no state check;
ui/pick_overlay.gd:20 opens the overlay without pausing the shift.
Why: never drain time while control is taken — Hades pauses its Tight Deadline timer during boon choices and
Supergiant patched the pause rules twice in three days [V]
https://www.supergiantgames.com/blog/hades-welcome-to-hell-update-patch-notes/ ; references/feature-review.md §3.
Should: 1) Opening the pick overlay sets one gameplay_paused flag read by shift.gd, customer.gd and spawner.gd:
time_left, patience and spawns freeze; the overlay keeps animating. 2) Picking a card resumes everything on the
same frame, no catch-up tick. 3) The same flag covers the wave-end reward reveal and the critic's entrance (D-03).
Acceptance: re-record `design watch --from 160 --seconds 15 --every 0.25`: the timer label is identical in every
frame where the overlay is visible; a unit test opens the overlay for 5 s and asserts time_left is unchanged.
Fix owner: project code
Owner decision: no

### D-03 [blocker] The critic's entrance never shows the critic
Observed: level 5 at 7:30, audit/watch/critic_sheet.png: 0.0–1.0 s the cook's back; 1.0–3.5 s one text line
"The critic is here." over the same shot; 3.5–5.5 s the cook's back again (DESIGN STILL 3.5–5.5); control returns
on a held frame; the critic is never fully in frame and has no name; cutscenes/critic_intro.json passes its lint.
Why: an entrance needs anticipation → reveal at scale → title → go-signal; Hollow Knight shows the boss name as the
battle music starts and the arena closes [V] https://hollowknight.wiki.fextralife.com/False+Knight ; Cuphead opens
every fight with "Ready?" → WALLOP! [V] https://cuphead.wiki.gg/wiki/Announcer ; references/moments.md §4.
Should: 5.5 s, then control. 1) 0.0–1.0 anticipation: door bell, kitchen sounds duck, the customer queue turns to
the door (wide, cook in the foreground). 2) 1.0–2.5 reveal: the critic in the doorway at full height, low angle,
counter and cook in frame for scale; she sets down a golden plate. 3) 2.5–4.0 title: lower-third card
"[Madame Ferro — The Critic]" + sting. 4) 4.0–4.6 reaction: close-up, the cook swallows and grips the ladle.
5) 4.6–5.5 go: "[Service!]" + music hit; the camera dollies back into the gameplay framing; the first order is
already on the counter; input and the shift timer start at 5.5 s. 6) On retry: skippable after 1 s; from the
second time ≤ 2 s (title + go only).
Acceptance: godot-cutscenes `review` PASS on the film of the new beat sheet (subject visible ≥ 1 s, title before
control, handoff in motion); a watch sheet of the entrance has no STILL span > 1 s; the critic is fully visible in
≥ 4 consecutive frames at 0.25 s.
Fix owner: godot-cutscenes
Owner decision: yes — the critic's name and go-line: [Madame Ferro / "Service!"] (recommended, short and readable
on a phone), [The Inspector / "Let's see what you've got"], or the owner's own.
```
