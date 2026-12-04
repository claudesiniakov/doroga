# Anti-patterns (with named sources)

Read this when: reviewing a design (mode `review`) or a build (mode `audit`, items 23–37), or something "feels
off" and you need a name for it. Each item: symptom → why it fails → fix → source.

1. **Dominant strategy / no counter** → the field collapses to one option → add counters or nerf; check with
   `design matrix` (Sirlin, *Balancing Multiplayer Games*).
2. **Worthless options / chaff** → choices that nobody should take are false choices → cut or give a role (Sirlin).
3. **Optimal play isn't fun** → players optimize the fun away → make the fun part the correct strategy
   (Rosewater #13).
4. **Liked by all, loved by none** → nobody evangelizes → sharpen for a core audience (Rosewater #11).
5. **Fighting human nature** → players won't do what's "good for them" → design with the grain (Rosewater #1).
6. **Chaos / too fast / too slow / grokked** → boredom (Koster) → reveal patterns at the right pace; add new
   patterns, not new skins.
7. **Burnout of a mastered loop** → feedback is filtered out (Cook) → new skill atoms, not more of the same.
8. **Content treadmill** → arc-heavy design consumes content faster than you make it (Cook, Loops and Arcs) →
   strengthen loops; arcs as seasoning.
9. **Overlong mandatory sessions** → mid-core's cardinal sin (Katkoff) → natural stop points (CoC dual loop).
10. **Mudflation** → faucets scale with player-hours, fixed drains don't (Koster) → drains tied to income/price;
    `design sim` FAILs currencies without sinks.
11. **Novelty on a difficulty peak** → mid-game spike (sawtooth sources) → introduce mechanics below mastery.
12. **Twinkie Denial Conditions** (Ernest Adams, *No Twinkie* database): save points before unskippable cutscenes;
    bosses that change the rules unfairly; time limits in pure puzzles; unclear reward thresholds; randomly
    generated impossible challenges.
13. **Lame-duck endings** → the result is decided long before the end (Sirlin) → comeback mechanics, shorter end
    game, concede option.
14. **Cursed problems** → two core promises conflict (kingmaking in free-for-all) → give one up; techniques often
    cited: barriers, gating, distraction, bargaining (Jaffe, GDC 2019).
15. **Too many currencies** → confusion and false choices → merge; every currency needs a clear source, sink and
    meaning — currency map and merge stories in economy.md §7.
16. **Crazy-hard walls for monetization** → top revenue *and* top churn (Candy Crush level 65) → retention wins.
17. **Opaque paid randomness** → churn, regulation (probability.md) → disclosed odds, pity, dupe protection.
18. **Ad-to-game gap** → players installed for a game that doesn't exist (Last War / Playrix pin-pull ads) →
    the hook must be in the game in the first minutes.
19. **No catch-up** → latecomers can't compete, revenue decays like a sharkfin (Legend of Mushroom).
20. **Metrics as truth** → pick rate ≠ fun (Slay the Spire) → pair numbers with observation.
21. **Hiding critical information in a one-time cutscene** → players miss it; make it repeatable or teach in play
    (cutscene skill shares this rule).
22. **Scope creep under deadline** → Balatro's 120 → 150 Jokers, Silksong's 7 years → cut list ordered by pillar
    contribution / cost; MoSCoW.

Build-audit failure modes (found by looking at the build, not the docs — audit.md):

23. **Untaught mechanic** → an input or rule meets the player for the first time when it is required, or never; they
    fail and don't know why → a teach map; a lesson before the first required use, in a safe copy; gate + pause if
    critical → onboarding.md (Mario's Goomba, Portal's inserted chambers, Celeste's dash) [V]/[GF]; "no tutorial at
    all" is Adams' 8th bad tutorial [V].
24. **Tutorial only as text or narration** → a three-sentence popup or an inner-voice line explains a rule; players
    skip or forget it → do, don't read: one short full sentence with a verb (≤ ~12 words), the action itself is the
    lesson; never a telegraph of dash fragments (writing.md) → PvZ's 8-word cap is a sentence, Into the
    Breach's animated tooltips [V]; Andersen CHI 2012 [V].
25. **Tutorial promised in the docs but not built** → the design doc describes hints and a guided first run; the code
    has no trigger; reviewers who read docs believe it exists → diff every doc promise against the build; promised-
    but-missing is a finding, onboarding ones blockers → audit.md §4.
26. **Backwards progress / walk-back** → after a fight the actor walks or snaps back to where the fight began, a
    position or stage counter drops; reads as a bug and wastes time → contact in place, resume from contact →
    feature-review.md §3 (Darkest Dungeon, Loop Hero) [V]/[GF]; HEP "changes persist when the player back-tracks" [V].
27. **Time or resources drained while control is taken** → a timer, fuel or HP ticks during a cutscene, a reward
    reveal, a modal pick or a scripted walk → pause on choice, drain per step, or slow it and show it → Hades' Tight
    Deadline pause patches, Darkest Dungeon's light per tile, Loop Hero's ×1/8 day bar [V].
28. **Orphan screen** → a built screen no path reaches; wasted work or a feature the player never sees → `design flow`
    reach FAIL → wire an entry with its unlock condition, or cut it → screen-flow.md §1.11.
29. **Dead-end result** → the result screen offers only Home, or 3+ taps back to play; sessions stop chaining → one
    dominant Next into the loop, upsell on the fail branch → Royal Match, Archero 2 [V].
30. **Gate bypassed by a shortcut** → a second button, a deep link, a debug path or a "continue" walks around an
    unlock or the tutorial; the gate means nothing → one honest entry per gated screen; grep every path into it →
    screen-flow.md §5 [I]; hits keep locked features visible with the condition (Balatro, Habby) [GF]/[V].
31. **Systems gated beyond what the player reaches** → an unlock condition later than the modelled horizon (`--reach`
    null), or the sink of an already-earned currency locked → `design flow --reach` against `design sim` milestones;
    open the sink with the currency → Habby (passive upgrade after run 1), Royal Match [V].
32. **A currency per meta layer** → every system brings its own currency (and pass); ~10 icons, some with no source
    or no sink → one soft currency feeds most layers; merge at a published rate → economy.md §7 (Brawl Stars, Clash
    Royale, Marvel Snap merges; Squad Busters' Hammers) [V].
33. **Peak moment without a celebration** → the biggest beat of session 1 (first boss down, first area cleared) passes
    with a toast; the player has nothing to retell → the first is the biggest: world change + what is newly open →
    moments.md §2 (Breath of the Wild's first tower, colossus #1) [V].
34. **Cutscene dead air / a back shot without a job** → shots where nothing changes for > 3 s; seconds on the hero's
    back with nothing ahead; inner-voice lines describing the image → every shot turns something; a back shot only
    with the goal in frame or the hero moving into depth → moments.md §3, §6 (McKee; EmSense: 64% of Halo 2 cutscenes
    lost players; Bastion's narrator rules) [V]/[V, snippet].
35. **Boss entrance without the boss in frame** → the threat is announced by one line, never fully visible, unnamed;
    the last shot is the hero → anticipation → reveal at scale → title → go-signal → moments.md §4 (Dark Souls' Asylum
    Demon, Hollow Knight's name + music, Cuphead's Ready? → WALLOP!) [V].
36. **Technical PASS mistaken for a design PASS** → a cutscene or tutorial tool reports specs and timings all-PASS
    while the frames show nothing meaningful; tools check form, not meaning → open the frames and judge them (moments.md
    §7, godot-cutscenes `review`); watching is where problems show (Portal: "Sit down and watch people play your
    game"; RITE on Age of Empires II) [V].
37. **No early win, no early loss** → the first defeat arrives late and costs a lot; the result and defeat screens,
    retry and their buttons stay unknown → a scripted early win and a safe early loss inside the first ~10 min →
    onboarding.md §4 (Hearthstone, Clash Royale; Elden Ring's Grafted Scion, Pokémon's first rival) [GF]/[V].
