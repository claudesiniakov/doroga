# Onboarding: teach every mechanic, gate what matters, an early win and an early loss

Read this when: auditing or designing the first session (modes `audit`, `progression`), writing a teach map for
`design teach`, or handing tutorial work to godot-tutorial. Evidence and links: research/03-onboarding.md. Tags:
[V] developer/official source read · [V, snippet] search excerpt only · [E] third-party estimate · [GF] observable
game fact (wiki/guide) · [I] inference.

Contents: 1 The bar · 2 Rules with precedents · 3 Gate-and-pause or soft hint · 4 Early win, early loss ·
5 Length budgets per genre · 6 Teach map and `design teach` · 7 Handing it to godot-tutorial · 8 Recurring findings

## 1. The bar (non-negotiable in this skill)
- **A tutorial exists.** Every input, rule, system, currency and screen the player must use is learned **before its
  first required use**, by doing. "No tutorial at all" is Ernest Adams' 8th way to make a bad tutorial [V]
  https://www.gamedeveloper.com/design/the-designer-s-notebook-eight-ways-to-make-a-bad-tutorial
- **Critical steps stop the game and wait for the target action** (gate + pause), then confirm it with feedback.
- **Session 1 has an early scripted win and an early safe loss**, so within minutes the player has seen start,
  fight, win, reward, lose, retry, upgrade and back-to-hub — every button of the loop.
- Why it pays: the first minutes decide F2P retention (Hodent, GDC 2016) [V]; tutorial completion ~75% for a
  simple game vs ~40% for a F2P game, 70–80% is healthy, trimming a 120-step tutorial raised D1 by 10% [E, devtodev];
  letting players roam unguided for ~1 min at the start of *Trash Tycoon* caused confusion and churn [V, Supersonic].
- **Caveat** (Andersen et al., CHI 2012, 45,000+ players, 3 games): tutorials raised play time (up to +29%) **only in
  the most complex game**; in simpler games players discovered the mechanics by experimenting; context-sensitive
  teaching can help; forced vs free tutorials did not change behaviour; on-demand help both helped and hurt [V]
  https://grail.cs.washington.edu/projects/game-abtesting/chi2012/ → the bar is "everything is *learned* before it
  is needed", not "everything gets a popup". Discoverable things are taught by the level; non-discoverable,
  one-off and prerequisite things are gated.

## 2. Rules with precedents
1. **Teach before the first required use, in a safe copy first.** Mario 1-1: the Goomba was created late so a beginner
   isn't killed seconds in; a safe obstacle sits right before the dangerous jump [V]. Portal inserted two chambers
   before the first energy-ball puzzle when testers failed [V]. Celeste teaches the dash in the prologue, Chapter 1
   requires it [GF]. Dark Souls hints the plunge attack before the Asylum Demon rematch [GF].
2. **One concept per lesson; peripheral systems later.** PvZ: about one new plant per level, money irrelevant for the
   first 10 levels [V]; Hearthstone missions: 0-mana cards → mana + hero power → board clears [GF]; Royal Match: one
   new blocker/booster every few levels from L4 to L21 [E]; Kishōtenketsu: introduce → develop → twist → conclude [V].
3. **Do, don't read: one short full sentence on screen; show and animate.** PvZ's cap is 8 words — and they form a
   sentence with a verb and an object ("Click on a seed packet to pick it up") [V]. Short is not telegraph: «Масло —
   твой свет», «К огню — тратить» pass a length check and fail every player (writing.md); Into the Breach testers were lost after three sentences — animated tooltips were "the most important
   decision" [V]; Marvel Snap ≤ ~8 words per screen. Adams #2: players remember much more by doing [V].
4. **Playground before pressure.** Valve (Stelly, GDC 2006): stress pushes players back to basic strategies; forcing
   decisions during a lesson hurt learning; Valve told players training failure costs nothing [V]. Never introduce a
   new input in the hardest fight of the session (sawtooth: novelty below mastery).
5. **Make the lesson unavoidable by design.** The first mushroom moves toward you; players who jump over it get pushed
   into it [V]; Portal places the first portal so you see yourself through it [V]; PvZ's opening sun affords one
   Sunflower only [V]; Hollow Knight's spike pit requires the pogo [GF].
6. **Never teach only in a cutscene or only in text: demo → immediate required use → varied practice.** Celeste stops
   time, the Bird shows the dash, you must dash now [GF]; Hodent's Fortnite fix: a passive weak-point indicator was
   ignored, made into a chosen skill-tree unlock 80–90% used it [V]; story told in cutscenes is quickly forgotten once
   play resumes [V] (moments.md §6).
7. **Help after failure, only for strugglers.** PvZ shows "Try planting them further to the left!" only when stuck,
   skilled players see none [V]; Slay the Spire's Neow offers 1-HP enemies for 3 fights after a run that missed
   boss 1 [GF]; Hades God Mode +2% per death [GF]; Hearthstone "Not yet! You can still attack." [GF].
8. **Skip for veterans, replay for everyone.** Hearthstone "Leave Tutorial" (2022) and replay via (?) (2023) [GF]; Into
   the Breach optional combat sim [GF]; Elden Ring's revisitable Cave of Knowledge [GF]; Apple: offer skip, replay and
   a reference section [V] https://developer.apple.com/app-store/onboarding-for-games/
9. **Always show the goal; reward each finished step.** Royal Match: "decorate a scene", first scene done at L10 [E];
   Darkest Dungeon's Old Road objectives pay gold [GF]; Hearthstone pays new cards per mission [GF].
10. **Unlock systems by event over days, each with its own micro-lesson.** Hearthstone Apprentice Track (classes at
    levels 1/3/6/9/12/14, Tavern Brawl 18, Arena 22) [GF]; Legend of Mushroom 11 systems over 14 real days [V, analyst];
    Habby: after run 1 only the passive upgrade opens [V]; Apple: defer ratings, push, daily challenges, tournaments
    until after onboarding [V]. Cadence and counts per genre: screen-flow.md §2.
11. **In roguelites, death can advance the teaching.** Hades run 1 is the tutorial and the House opens after death 1
    [GF]; Elden Ring's expected loss drops you by the tutorial cave [GF].
12. **Monetization and live-ops after the core is learned; teach an economy lever once, gently.** Clash Royale's
    tutorial chest shows a 15-s timer with a gem skip [V]; Two Dots shows the Market only after the first free power-up
    [V]; Royal Match's first live-op at L23 [E].
13. **Instrument every step and watch naive players.** Heaviest churn at step 1→2 and on invisible loading steps [E,
    devtodev]; log an event per step, same tutorial for everyone for clean data [V, Supersonic]; Portal: "Sit down and
    watch people play your game" [V]; RITE on Age of Empires II: the first novice was stuck because no trees were on
    screen, fixed before the next tester, never recurred [V]. Log `ftue_step` per lesson (retention-and-ftue.md §5).
14. **Never let a tutorial spotlight block the screen's primary CTA or trap dismissal.** On multi-control screens (e.g., aspect cards + `В БОЙ` button), a spotlight hole around ONLY the cards silently swallows taps on `В БОЙ` and freezes the player. Informational explanations on multi-control screens MUST dismiss on `tap_anywhere` (zero hole trap) or keep the primary CTA inside the open hit zone.
15. **Functional choice tutorials teach the real trade-off; cut filler interruptions.** On a first fork/choice screen, state the actual risk-vs-reward trade-off once — never cheesy atmospheric teasers (`Слишком тихо там… Рискнёшь заглянуть?`), and never interrupt walking with passive boss-lore popups (`Слышишь вой?`) that teach no player action.
16. **3D world readability & style cohesion.** Every 3D trail indicator, prop, and camera angle must match the game's core art style: keep the hero centered horizontally on portrait forward-walk cameras (no unrequested side-yaw shift), never drop dark flat prop silhouettes directly onto the road, and style trail/fork VFX to match the world's visual language (e.g., crisp glyph/ember dashes in an ASCII world, never blurry translucent ribbons).
17. **Zero obvious HUD-pointing filler during active runs.** Never interrupt early combat or exploration with "Captain Obvious" callouts that merely point at a self-evident counter (e.g. `"Неплохо! Справа вверху монеты, донеси их к огню"`). Every FTUE mentor line must either trigger a **meaningful player action** or explain a **non-obvious rule at the exact moment it governs a decision**.
18. **Opening cutscene & world horizon craft.** First-minute cutscenes and hub vistas are the player's store-page proof: (a) eliminate empty pitch-black void gaps between the foreground treeline and distant landmarks (stitch the horizon with hills, layered trees, or atmospheric haze); (b) never leave a dead empty black sky over dramatic establishing shots — anchor the upper sky with a moon, subtle clouds, or depth cues; (c) ground every foreground building/prop cleanly onto terrain with believable architectural silhouettes (never floating posts or flat primitive boxes).

## 3. Gate-and-pause or soft hint
| Gate: pause until the target action, when… | Soft hint (non-pausing) or level geometry, when… |
|---|---|
| the action is **not discoverable** (hold, swipe, a hidden button, an interrupt timing, a retreat) | it is the obvious verb (move, tap the only thing on screen) |
| it is a **one-off UI/meta step** (equip, open the chest, upgrade, pick a card, spend the new currency) | it repeats every few seconds and will be learned anyway |
| **later steps depend on it** (a prerequisite of the whole loop) | failing it costs nothing and is visible |
| real-time danger would punish not knowing it | the player is mid-fight and the input is not new — don't freeze known inputs |
- Gated in hits: Hearthstone can't end the turn with unused mana or attacks [GF]; Clash Royale forces open-chest +
  upgrade before battle 2 [V/GF]; Legend of Mushroom forces manual equip/sell of early gear [V, analyst]; Celeste
  stops time for the dash [GF]; Portal's mandatory-pause "gate" room [V]. Soft: PvZ passive messages [V], Dark Souls
  floor messages [GF], Hollow Knight's glowing tablet [GF], the HL2 playground [V].
- CHI 2012: forced vs free tutorials didn't change behaviour — **gating buys certainty that the step happened** (so step
  2 can rely on it), not faster learning [V]. Gate what you need certainty about; gating the obvious is patronizing
  (Adams #6) [V].
- Every gate needs a fallback: a target hidden by a modal, moved by a layout change or off-screen locks the game (a
  Celeste player reported being stuck at the dash prompt [GF]). After N seconds without the action → repeat the
  demo / show the hand again; never a dead wait.
- Mobile shape: dim everything except the target, a hand pointer, one short sentence (or a guide character's line
  in a panel at the screen edge), the game paused [GF] (Clash Royale first card,
  AFK Journey highlighted UI); Supersonic recommends tap-finger/arrow cues and one mechanic per unlock [V, vendor].

## 4. Early scripted win and early safe loss
- **Scripted win** (shows the result screen, the reward reveal and Next): Hearthstone's tutorial cannot be lost;
  matchmaking work raised new-player win rates ~15% [V, snippet]; Clash Royale trainer battles: fixed deck, faster
  elixir, no clock [GF]; AFK Arena's first battle is won by tapping ultimates [GF]; Royal Match is easy until ~L39 [E];
  CoD Mobile bot lobbies [E].
- **Safe loss** (shows the defeat screen, what is lost and kept, retry, and where it leads): Elden Ring's Grafted Scion —
  expected loss, beatable, leads to the tutorial cave [GF]; Dark Souls' Asylum Demon is fled [GF]; Pokémon's first
  rival loss costs only prize money and the story continues [GF]; Hades' first death opens the House [GF]; Valve told
  players training failure costs nothing [V].
- In a game where losing costs something, script the loss and *show* the cost without taking it ("in a real run you
  would lose half the bag" — templates/models/teach.example.json `l_loss`). Frame it (Hearthstone's Illidan admits the
  fight "is totally not fair" [GF]) so it reads as a lesson, not unfairness.
- Both inside `early_beats_by` (default 10:00). `design teach` always requires the early win; the early loss per the
  preset's `onboarding.require_early_loss` (on for genres where death costs something).
- Premium core games may skip the scripted win; roguelites get the loss for free in run 1 but must still show the
  cost and the way back [I].

## 5. Tutorial length budgets per genre [I from the cases]
| Genre | Budget | Precedent |
|---|---|---|
| hyper/hybrid-casual | first core input ≤ 5–10 s, no unguided minute; meta screens after chapter 1 with a hand pointer | Habby, Supersonic [V] |
| match-3 | level 1 is the lesson; FTUE ≈ first ~20 levels / first session | Royal Match [E] |
| real-time card / CCG / arena | 3–5 short scripted matches | Hearthstone 3, Clash Royale 5, Snap < 4 min [E] |
| platformer | one short level or prologue | Mario 1-1, Celeste 4 screens [V/GF] |
| puzzle-FPS | the first ~10 rooms are the course | Portal 00–10 [V] |
| souls-like | one short zone + an optional cave | Dark Souls Asylum, Elden Ring [GF] |
| roguelite | run 1 is the tutorial; meta opens after death 1–N | Hades, Dead Cells [GF] |
| tactics | optional 1-mission sim + the first island | Into the Breach [GF] |
| idle / auto-RPG | forced steps in session 1; systems over 7–14 real days | Legend of Mushroom [V, analyst] |

## 6. Teach map and `design teach`
Format (templates/models/teach.example.json; the same file feeds godot-tutorial):
- `mechanics[]`: `id`, `name`, `kind` (input | rule | mechanic | system | currency | screen), `first_required`
  (mm:ss from first launch or an event id), `critical`.
- `lessons[]`: `id`, `teaches[]`, `at`, `trigger`, `gate` (tap | action | signal | condition | level | timer | none),
  `target` (Control path, input action or signal), `pause`, `text` ([brackets] for the owner), `success` (what the
  player sees/hears when it worked), `on_fail` (repeat | hint | none).
- `beats`: `early_win`, `early_loss`, `first_choice` → lesson ids. `limits` override the genre preset's `onboarding`
  block (`text_chars`, `max_new_per_lesson`, `require_early_win`, `require_early_loss`, `early_beats_by`).
- Gated = `gate: level`, or tap/action/signal/condition **with** `pause: true`.

Building it in an audit: every input, mechanic, currency and screen of the inventory becomes a mechanic;
`first_required` = the first moment of the true first run where the game demands it; `lessons` = **what the build
actually does** (cite file:line for each trigger) — a teach map of the plan passes while the build teaches nothing.
After the fix, the same file updated to the target must PASS.

| Check | FAIL / WARN when | Fix |
|---|---|---|
| untaught | a mechanic has no lesson (FAIL if critical) | a lesson before `first_required` |
| late | the lesson comes after the first required use (FAIL if critical) | move the lesson earlier or the requirement later |
| overload | > `max_new_per_lesson` in one lesson; two new things within 10 s | split, space them |
| gate | a critical input taught only softly; gate without a target; unknown gate | gate + pause; name the Control |
| feedback | a lesson without `success` | name the visible/audible confirmation |
| retry | a gated lesson without `on_fail` | repeat or hint after N s |
| text | > `text_chars` or > 2 lines | one short sentence with a verb (writing.md); show instead |
| early_win / early_loss | beat missing or after `early_beats_by`; the loss teaches no rule | script it (§4) |
| first_choice | none, or after 2:00 | the first interesting decision ≤ 2 min |
| unknown | duplicate ids, a lesson teaching an unknown mechanic | fix ids |
| coverage | summary: taught / gated counts | — |
Open the timeline chart: lessons crowded into the first 30 s and nothing after = overload, then silence.

## 7. Handing it to godot-tutorial
- With godot-tutorial installed: `tutorial init --from audit/teach.json` scaffolds the lessons (gates, pause, highlight,
  hand, text keys) from the same schema; the teach map is the contract. Tickets: Fix owner `godot-tutorial`.
- Without it: Fix owner `project code`, teach.json as the spec. The implementation needs: per-lesson state in the save
  (no repeat after restart); a pause that freezes gameplay but not the overlay; highlight/hand on the target Control;
  a fallback when the target is hidden; skip + replay in settings; `ftue_step` telemetry per lesson.

## 8. Recurring audit findings (generic failure modes)
- **No tutorial at all**; the game never stops to wait for a target action → blocker.
- **Tutorial promised in the design docs but not built** (hints, prompts, a tutorial level) → blocker; evidence = doc
  line + a grep showing no trigger in code (audit.md §4).
- **Teaching only as text or inner-voice narration** in a cutscene → major (rule 6).
- **A critical input first required in a dangerous moment** → blocker (rules 1, 4).
- **No early win or loss**: the first defeat arrives late and costs a lot; the defeat screen and retry are unknown →
  major.
- **Everything on screen in minute one** (all tabs, 4+ currencies) → major (rule 10; screen-flow.md, economy.md §7).
- **Skip only by finishing; no replay** → minor/major.
