# Moments: which events deserve a cutscene or a celebration, and how to judge them

Read this when: auditing intros, boss/guardian entrances, payoffs and celebrations (mode `audit`), deciding which
moments of the first sessions need a treatment, or judging a cutscene when godot-cutscenes is not installed.
Building, filming and reviewing cutscenes in depth is godot-cutscenes' job (its `review` mode: transcript per shot,
a 14-question rubric, tickets with a rewritten beat sheet); this file is the designer's side — which moments, what
each must achieve, and a short rubric. Evidence and links: cutscenes/research/02-story-moments.md in the skills repo.
Tags: [V] read/official · [V, snippet] excerpt only · [E] estimate (lengths were not stopwatch-timed) · [GF]
observable fact · [I] inference.

Contents: 1 The moment map · 2 The first is the biggest · 3 Intro · 4 Boss / guardian entrance · 5 Payoff: the
world changes · 6 Dead air · 7 Rubric (when the cutscene skill is absent) · 8 Hand-off and the technical-PASS trap

## 1. The moment map (inventory.json `moments[]`)
List every event of sessions 1–3 that changes what the player knows or feels: `id`, `name`, `at`, `importance`
(peak | major | minor), `treatment` (`cutscene:<id>` | `celebration:<id>` | `reveal:<id>` | none), `purpose` (what the
player must know or feel after it). `design audit check` FAILs a peak with no treatment and WARNs a moment without a
purpose.
| Event | Usual importance | Treatment that hits use |
|---|---|---|
| First launch | peak | an intro that ends in motion (§3) — or start in play (Bastion, Inside, Dead Cells) |
| First boss / guardian | major → peak if it is the session's climax | an entrance: anticipation → reveal at scale → title → go (§4) |
| First area / chapter cleared, first big goal | **peak** | a payoff that shows the world changing and what is now open (§5) |
| First death / defeat | major | show what is kept and lost and where you go now (Hades' House after death 1) |
| A system unlocks | major | celebration + guided first use (screen-flow.md §1.9) |
| First currency, level-up, reward | minor | ≤ 1–2 s celebration: fly to the counter, a sound, the name once |
| Final boss / ending | peak | payoff + reaction + a final image (Journey, Ori) |
The peak of session 1 — the moment a player would retell — must carry the session's biggest treatment. A peak that
passes with a toast or nothing is a finding, however polished the rest is.

## 2. The first is the biggest
- Breath of the Wild: the first tower rises carrying Link and its activation raises every tower across Hyrule and makes
  the 120 shrines enterable; later towers only download their region's map [V]/[GF].
- Shadow of the Colossus: Ueda — colossus #1 "acts as the game's hook" [V]; each kill is marked by a music change
  (sad, not a fanfare) [V].
- Repeats decay: Ubisoft's viewpoint towers became "a ready-made template" and a "rhythm" players climbed by rote;
  Far Cry 5 dropped them [V].
- Rule [I]: the first instance teaches what the act *means* — make it ≥ 2× the length of its repeats; repeats ≤ 5 s or
  skippable.

## 3. Intro: hook → world → stakes → goal → handoff in motion
- **Hook (0–10 s)**: a question — who wakes here (Bastion), why the ruin (Darkest Dungeon's Ancestor), what is that
  light (Journey), who is chasing (Inside) [V].
- **World**: one wide that shows the world is bigger than the hero (SotC's bridge and valley, Journey's dunes) [V].
- **Stakes / rule**: the world's law in one line or one image (Dormin's deal: sixteen colossi for her life) [V].
- **Goal**: a visible place or a named want (Journey's mountain with the title above it; the Bastion; the Estate) [V].
- **Handoff in motion**: control returns while the hero is moving or about to act — Bastion's first line "He gets up"
  (control was never taken), God of War's rowing, cresting the dune, Inside's slide into a run [V].
- Lengths: start-in-play 0–10 s; narrated intros ~60–150 s [E]; GTA III hands over control after just under 3 min,
  Metal Gear Solid 2 runs ~13 min — "very frustrating, so don't do it" (Skolnick) [V]. Intros replayed every run
  (roguelites) ≈ 0–5 s [I].
- What weak intros do: informational narration (EmSense biometrics: Halo 2 players disengaged in 64% of cutscenes;
  action and character conversation kept attention) [V]; inner-voice lines that describe what the image already
  shows (Bastion's narrator rule: say only what the player could *not* know) [V]; the hero standing still (no change =
  a McKee "nonevent") [V, snippet]; seconds on the hero's back with nothing ahead in frame — Journey's back shot works
  only because the mountain is in it [I]; a held still as the last frame, so play starts from zero momentum.

## 4. Boss / guardian entrance: anticipation → reveal at scale → title → go
- **Anticipation (≥ 1 beat)**: Dark Souls shows the Asylum Demon waiting above before it leaps down [V]; SotC's climb to
  the ledge before the first look [V, snippet]; God of War's knock at the door [V, snippet]; fog gates [V, snippet].
- **Reveal at scale**: the whole subject readable, the hero in frame for comparison; for a human-sized threat replace
  scale by impact and closeness ("zoom the camera in closer!", God of War's Stranger) [V].
- **Title**: Hollow Knight puts the name on screen, starts the battle theme and closes the arena [V]; Cuphead's
  announcer pair "Ready?" → WALLOP! and a show title per boss [V]; Monster Hunter's first-encounter cinematics carry the
  name — Arkveld's withheld name is a deliberate one-off [V]; Margit names himself in-voice [V, snippet].
- **Reaction**: one beat that tells us how to feel (a step back, a line).
- **Go-signal**: music hit, "WALLOP!", gates closing — control returns on a signal, not on a held frame [V].
- Lengths: in-engine 2–10 s (Cuphead's Ready → WALLOP ≈ 2–3 s) [E]; cinematic 15–60 s, first time only [E]; replayed
  on retry → skippable or short (players skip scenes replayed before a hard boss) [V].
- What kills an entrance: the boss never fully visible in a readable frame; no reference for scale; no name; the
  reveal delivered as one line of dialogue; the last shot the hero's back held still; a long intro replayed after
  every death.

## 5. Payoff: the world changes
Structure [I from the cases]: the player's act (ideally the last interactive beat) → rise (light, sound swells) →
pull-out (the change travels outward from the act across the frame) → newly open shown (the path, the region, the
other towers) → title / sting → control, facing the newly open direction.
- Ōkami: reviving a Guardian Sapling — "all the evil in the immediate area will be eliminated", wildlife returns [V].
- Ori and the Blind Forest: the Spirit Tree's light ends the fire and restores the forest [V].
- Breath of the Wild: the towers rise across the map and the shrines light [V].
- Journey: "interactivity the climax" — the peak is something the player does [V].
- The payoff shows the world, not the hero; a change shown only on a UI map is weak [I]. Mark it with a sound change,
  even when bittersweet (SotC) [V].

## 6. Dead air
- Every shot must turn something — new information, space or emotion; a scene whose value is unchanged is a
  "nonevent" (McKee) [V, snippet]. Murch ranks what a cut serves: emotion 51%, story 23%, rhythm 10% [V, snippet].
- Why players skip: repeats, wordy dialogue, slow voice vs subtitles, "I just want to get back to the action"; rarely
  more than three lines between choices (Bethesda anecdote) [V]. Story told in cutscenes is forgotten once play
  resumes [V] → never teach only in a cutscene (onboarding.md rule 6).
- Thresholds [I]: a shot with no change > 3 s WARN, > 5 s FAIL; passive time before first control WARN > 60 s, FAIL
  > 180 s; a back shot needs a job (goal/threat in frame, or the hero moving into depth and control resuming there),
  else WARN > 2 s, FAIL > 4 s or when it is the static last shot before control. `design watch` prints `STILL a–b`
  spans where nothing moves — read them as dead-air candidates.

## 7. Rubric (when godot-cutscenes is not installed)
Answer each with a frame path as evidence; for peaks every answer must be yes, for majors ≥ 8 of 10. Each "no" is a
ticket (layer moment/cutscene).
1. **Purpose**: afterwards does the player know or feel the moment map's `purpose`?
2. **Hook**: do the first 10 s pose a question (a strange image, danger, a voice with stakes)?
3. **Change per shot**: does every shot longer than 3 s change something (subject, action, reveal, a line with new
   information, sound)?
4. **Subject visible**: is the subject (boss, goal, changed world) fully visible in a readable frame for ≥ 1 s at the
   shipped aspect?
5. **Scale**: is the hero in frame with the threat or vista (or is scale replaced by impact and closeness)?
6. **Name / goal**: is the threat named (card, announcer, bar) or the goal shown as a place?
7. **Words**: does narration add what the image can't show, ≤ ~3 lines between actions, and never tutorialize?
8. **Back shots**: does every shot of the hero's back have a job?
9. **Handoff**: does control return in motion, on a go-signal, with the camera continuous into play — and is input
   accepted at once?
10. **Size**: is the first of its kind bigger than its repeats, repeats ≤ 5 s or skippable, passive time before
    control within limits?

## 8. Hand-off and the technical-PASS trap
- godot-cutscenes (v0.2+) `review` judges any cutscene by meaning (see what the player sees → transcript → roles from
  the screen → 14-question rubric → tickets with a rewritten beat sheet; inside a game-design audit it uses the D-
  numbering). Run it on at least the first intro and the first boss entrance.
- **A technical PASS is not a design PASS.** Spec lint, timings, render checks and a "verify" can all pass while the
  frames show a hero standing still, a boss never in frame and two seconds of the hero's back. Lint proves a beat
  exists; only the frames prove it delivers. Open the sheets and answer §7 yourself.
- Fix owners: staging, camera, title, beat sheet → godot-cutscenes; go-signal, music change at the payoff →
  godot-game-audio; celebrations and reveal effects → godot-vfx-juice; character motion and reactions →
  godot-character-animation; triggers and the handoff state (input on, timers resumed) → project code.
