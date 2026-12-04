# Feature review: feature cards, build walkthroughs, motion & time honesty, feedback, telegraphs

Read this when: reviewing a feature or a whole build (modes `audit`, `review`, `system`), writing a feature card,
watching core-loop transitions frame by frame, or something "feels off" in motion or timing. Evidence and links:
research/05-feature-review-and-feel.md. Tags: [V] read/official · [V, snippet] excerpt only · [E] estimate ·
[GF] observable game fact · [I] inference. Implementing juice → godot-vfx-juice; motion of characters →
godot-character-animation; this file decides *what must be true*.

Contents: 1 Feature card · 2 Heuristic walkthrough of a build · 3 Core-loop transitions: motion & time honesty ·
4 Feedback for every input · 5 Telegraphs and readable state · 6 Kill and cut criteria

## 1. Feature card (one page per feature; inventory.json `features[]` holds the short form)
| Field | Why | Source |
|---|---|---|
| Name + essential experience (1 line) | forces "what is essential" before mechanics | Schell lens [V, snippet] |
| Player verb(s) + input | feel starts at input; one clear verb per state (Archero: move vs stand) | Swink [V]; Archero [V, snippet] |
| Pillar served | lets reviewers reject features that serve no pillar | Riot design values [V]; Lemarchand [V, snippet] |
| Player goal + emotional beat | what the player wants and feels at that point | Lemarchand's macro chart [V, snippet] |
| How it is taught (lesson id in teach.json) | before use, by doing, ≤ ~3 new items | HEP [V]; Hodent [V]; onboarding.md |
| Feedback: input / state change / outcome | ≤ 100 ms acknowledgement; status and goal always readable | Nielsen [V]; HEP [V] |
| Telegraph & readability | every threat readable before it lands | Stout [V]; Kubodera [V] |
| Failure + recovery + lesson | failure shows how and why; no repeated penalty for the same failure | Into the Breach [V]; HEP [V] |
| Reward + anticipation | rewards expand capability; the reveal builds anticipation | HEP [V]; Archero slot reels [V] |
| Frequency + place in the loop | pacing; does it interrupt combat or wait for downtime | Brotato [V] |
| Time/resource behaviour while active | which timers freeze, slow or run — explicit | Hades patches [V]; Darkest Dungeon [V]; Loop Hero [V] |
| Motion & camera on entry/exit | where actors and camera are before and after; no snap-back | Nesky [V]; God of War 2018 [V] |
| Interactions / degenerate combos | meaningful trade-offs; spot infinites early | Riot "Meaningful Choices" [V]; Slay the Spire |
| Telemetry / KPI + target | decide on data: pick rate, cohort retention | Slay the Spire; Supercell [V] |
| Kill / cut criterion + date | agreed before the test | Supercell [V]; Cerny [V, snippet] |
| Cost / scope; playtest questions | one page forces a choice; collect experiences, not suggestions | Librande [V]; Sylvester [V, snippet] |
Short form for `design audit check`: `pillar`, `verb`, `taught`, `feedback`, `failure`, `reward`, `frequency`,
`telemetry` (+ `interacts`). A feature with no `taught` FAILs ("a feature nobody teaches is a feature nobody uses");
blank fields WARN. A blank time or motion field in the long card is a question to answer by watching, not a detail.

## 2. Heuristic walkthrough of a build
1. Write the zero-tolerance task list: what every new player must do and understand (move, the first verb, the first
   fight, the first reward, the first upgrade, resume after a fight, lose and retry) — RITE agrees on it before testing
   [V] https://jpattonassociates.com/wp-content/uploads/2015/04/rite_method.pdf
2. A feature card per feature in the loop; flag every blank time/resource and motion/camera field [I].
3. Record a fresh-profile session from boot to the end of the second core loop, no developer shortcuts (audit.md §2).
4. Cognitive walkthrough per step (Wharton et al. 1994): will the player try the right thing? notice the action is
   available? link the action to its effect? see progress after acting? [V, snippet]/[I]
5. Transition audit frame by frame (§3).
6. Input audit: every input → acknowledgement ≤ 100 ms, rejected inputs too (§4).
7. Threat audit: every damage source → telegraph, consistent colour/sound, fair punish window (§5).
8. Heuristic pass against HEP (Desurvire et al., CHI 2004: game play, story, mechanics, usability; HEP found more
   issues than user tests, user tests found more game-specific ones; best early on a prototype) [V] and Hodent's
   usability pillars (signs & feedback, clarity, form follows function, consistency, minimum workload, error
   prevention, flexibility) [V, snippet]. NN/g: 3–5 evaluators independently, two passes (learn the flow, then log
   violations), then aggregate [V]. As a single agent: run two separate passes, and use the frames as the second evaluator.
9. Juice/readability pass: does any effect hide a telegraph, a status or the next action? (Kelly; Doucet) [V]
10. RITE playtests with novices: fix obvious problems before the next participant; expect error "spikes" after fixes —
    players now reach further (Age of Empires II: no trees on screen → stuck → fixed → never recurred) [V].
11. Re-run 5–7 on the fixed build; compare live metrics with each card's KPI and kill criterion.

## 3. Core-loop transitions: motion & time honesty
### Rules
1. **Contact in place.** The fight happens where walker and enemy meet. Darkest Dungeon: corridor battles sit on the
   tile, the party keeps its marching order and walks on from the same tile [V]/[GF]; Loop Hero: the fight overlays
   the tile, the hero continues from it [V]/[GF]. Exception: when an arena is the genre's convention (Slay the Spire
   map nodes, AFK Journey's grid) [GF].
2. **Resume from contact.** After the fight the actor continues from that spot: no rewind, no walk-back to where the
   fight began, no camera re-centre the player did not ask for. God of War (2018) is one continuous shot with no
   cuts, loading screens or fades between play and cutscenes [V]; Nesky: "When avoidance and intent conflict, intent
   wins" [V].
3. **Progress is monotonic and visible.** Position and stage counters never drop as a side effect; voluntary
   backtracking carries a visible cost (Darkest Dungeon: walking backwards raises stress) [V]; HEP: changes persist
   when the player back-tracks [V].
4. **Enemies come to you, or the walk has a price.** Vampire Survivors and Brotato remove travel dead time (enemies
   close in) [V, snippet]/[V]; Tap Titans 2 keeps the hero still while titans arrive [GF]. A walker that goes to the
   enemies needs a resource tied to steps (Darkest Dungeon light −6 per new segment, −1 per explored) [V] or a clock the
   player can stop (Loop Hero planning mode: "the world stand[s] still") [V].
5. **Bind drains to agency** — per step, turn or action, not per second. Darkest Dungeon's light ignores fights,
   menus and tooltips [V]→[I]; Slay the Spire and Into the Breach have no clock [V].
6. **Pause on choice.** Every modal pick, reward reveal, cutscene and tooltip overlay freezes timers and threats.
   Hades' Tight Deadline pauses with Show Timer, on boon picks, special rooms and after bosses — Supergiant patched the
   pause rules twice in 3 days (Dec 2019) and made pause work over the boon overlay [V]
   https://www.supergiantgames.com/blog/hades-welcome-to-hell-update-patch-notes/ ; Vampire Survivors' level-up modal
   [V]; Loop Hero planning [V].
7. **Defer choices to downtime** instead of interrupting combat: Brotato bags materials at wave end, then level-up
   picks, then the shop [V].
8. **If time must run without agency, slow it and show it**: Loop Hero's day bar ticks every 6 frames walking, every
   48 in auto-combat (~8× slower) [V]; write it into the feature card.
9. **No lost reaction time on entry**: a fight that starts before its screen finishes animating eats the player's
   reaction time — acceptable only when the fight is automatic (Loop Hero) [V].
10. **Camera continuous**: no snaps between consecutive frames, no unrequested re-frame; a fixed angle is fine (Nesky,
    "Cameras are most noticeable when they fail") [V, snippet].
HEP cross-check: "Player should not experience being penalized repetitively for the same failure"; "Even if the game
cannot be modeless, it should be perceived as modeless" [V].

### Transition checklist (inventory.json `transitions[]`: `watched` sheet, `code` file:line, `ok`)
Cover every transition of the loop: start (hub → play), first contact, fight start, fight end, resume, level-up/pick,
reward, death, retreat/return, result, back to hub, next run.
| Question | In the frames (sheet at 0.1–0.25 s) | In the code |
|---|---|---|
| Who has control in each frame? | prompts, enabled buttons | input enabled flags, `set_process_input`, the state machine |
| Where does each actor go? Does anything move backwards? | actor x/y against the ground across frames | `position =`, `global_position`, tween targets, `move_toward`, a stored start/anchor position restored after the fight |
| Does any timer, fuel, HP or score tick while control is taken? | the counter's value across the fight, cutscene, reveal, pick | `_process`/`_physics_process` decrementing with no state guard; `Timer` nodes not paused; nodes with `PROCESS_MODE_ALWAYS` under `get_tree().paused` |
| Is the camera continuous? | horizon/framing jumps between consecutive frames | `make_current`, camera reparenting, `position_smoothing` toggled, `reset_smoothing()` |
| Does the player see why? | a cue before, a result after | the signal → feedback wiring |
| How long is the player without control? | count frames; `STILL a–b` spans in `design watch` | `await` timers, tween durations, cutscene length |
Code smells worth a grep [I]: `start_pos|home_pos|origin_pos|return_to|walk_back|go_back` near fight-end handlers
(walk-back); `-= .*delta` on a time/fuel/energy variable in `_process` (drain per second); `process_mode = .*ALWAYS`
on gameplay nodes; camera `global_position =` in state changes (snap).
A transition is `ok: true` only when the frames AND the code agree. Watching shows *what*; code shows *why* and
catches what one recording missed (a drain that only shows after 30 s).

## 4. Feedback for every input (~100 ms)
- Nielsen: 0.1 s feels instantaneous, 1 s keeps the flow of thought, 10 s is the attention limit [V]
  https://www.nngroup.com/articles/response-times-3-important-limits/ ; Swink: "Without immediate feedback, there can
  be no virtual sensation" [V]; perceive ~100 ms, act ~240 ms loop — feedback at least every ~100 ms [V, secondary].
- HEP: "Provide immediate feedback for user actions"; "The first player action is painfully obvious and should result
  in immediate positive feedback" [V] https://hci.rwth-aachen.de/materials/conferences/CHI2004/2p1509.pdf
- Every input, **including rejected input** (locked button, not enough currency, cooldown), gets a visible + audible
  answer ≤ 100 ms. Every state change (level-up, low HP, buff ends, cap reached) gets a distinct cue.
- Swink's six components: input, response, context, polish, metaphor, rules [V]. Juice canon: Jonasson & Purho "Juice
  It or Lose It" (GDC Europe 2012), Nijman "The Art of Screenshake" (30 tweaks), Sakurai's hit-stop [V]/[V, snippet].
  Counterweights: Kelly "Don't Juice It or Lose It"; Doucet: "Juice adds pleasure, Oil removes pain" — remove pain
  first; if only one unambiguous action exists, the button should just do it [V].
- Invisible forgiveness: Celeste (coyote time, jump buffer, half gravity at the peak, corner correction, 2 px
  wall-jump) [V]; Dead Cells 30–40 hidden assists [V].

## 5. Telegraphs and readable state
- Telegraph → strike → recover: a short delay before every attack; damage avoidable by reading the cue (Stout) [V];
  big gestures, colour-coded attacks, voice/sound cues, a visual always means the same outcome, damage matches how
  dangerous it looks; Sekiro's 危 kanji + sound (Kubodera) [V].
- Into the Breach shows every enemy attack a turn ahead so "every death felt like your own fault" [V]; Slay the Spire's
  Intents — exact numbers tested more engaging than symbols [V]; Left 4 Dead: a sound cue per Special Infected, the
  Witch cries louder as you approach [V, snippet].
- The player can always identify their status and goal (HEP) [V]. No motion the player did not cause unless it is a
  telegraphed event [I].

## 6. Kill and cut criteria
- Supercell: 30+ games killed, 5 hits; reasons on record (boredom after 1–2 months, too few players, repetitive, "too
  distant from our initial vision"); teams own the kill; D1/D7/D30 are the key metrics [V].
- Squad Busters: beta D7 29% → 38% after 3 months on player agency, still sunset — a one-month soft launch could not
  test the meta [V]. Set the criterion and its date on the card before the test, on retention cohorts, with a window
  long enough for the meta.
