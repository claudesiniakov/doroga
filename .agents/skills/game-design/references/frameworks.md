# Frameworks: how to think about a design

Read this when: shaping a concept (mode `concept`), naming what kind of fun a game is, choosing pillars,
mapping loops, or explaining *why* a mechanic works or fails. For review checklists see lenses-and-review.md.

Contents: 1 MDA · 2 Player motivation (Quantic Foundry vs Bartle, SDT) · 3 Fun as learning (Koster, Cook) ·
4 Meaningful play and interesting decisions · 5 Loops and arcs, nested loops · 6 Pillars · 7 Flow and the
sawtooth · 8 Teaching a mechanic (Kishōtenketsu) · 9 Game feel · 10 Which framework when

## 1. MDA (Hunicke, LeBlanc, Zubek, GDC 2001–04)
- Designers build **Mechanics → Dynamics → Aesthetics**; players experience the chain in reverse.
- Aesthetics ("kinds of fun"): Sensation, Fantasy, Narrative, Challenge, Fellowship, Discovery, Expression,
  Submission (the paper also mentions Competition).
- Use: pick **2–3 target aesthetics** for the game; for every mechanic write the dynamic it is meant to produce
  ("timer on oil → players gamble on one more fork → tension = Challenge"). A mechanic with no target dynamic is
  decoration. Critique: the list is somewhat arbitrary — use it as vocabulary, not a taxonomy.
- Source: https://users.cs.northwestern.edu/~hunicke/MDA.pdf

## 2. Player motivation
- **Bartle (1996)**: achievers, explorers, socializers, killers — a classification (one box per player). Good as
  a talking tool only; Bartle himself says his types are for designers.
- **Quantic Foundry** (Yee; factor analysis of 1.25M+ gamers): motivations are *components*, everyone scores on
  all 12: Destruction, Excitement, Competition, Community, Challenge, Strategy, Completion, Power, Fantasy, Story,
  Design, Discovery. Pairs (Action, Social, Mastery, Achievement, Immersion, Creativity) roll up into 3 groups.
  Use for audience targeting and positioning ("our players are Completion + Power, low Community").
  https://quanticfoundry.com/
- **Self-Determination Theory / PENS** (Rigby & Ryan): competence, autonomy, relatedness. Audit every feature for
  which need it serves *and which it frustrates* (forced social play frustrates autonomy; unclear failure
  frustrates competence). BANGS (successor) also measures frustration.

## 3. Fun as learning
- **Koster**: "Fun is the feedback the brain gives us when we are absorbing patterns for learning purposes."
  Boredom = no visible pattern (chaos), patterns too fast or too slow, or the pattern is fully grokked.
  → For each system write: *the pattern the player learns* and *when it runs out*.
- **Cook (Lostgarden) skill atoms**: action → simulation (black box) → feedback → updated mental model.
  **Burnout** = completed learning; players filter out feedback they've mastered. New content must add new
  patterns, not new skins. https://lostgarden.com/2006/10/24/what-are-game-mechanics/

## 4. Meaningful play and interesting decisions
- **Salen & Zimmerman**: an outcome must be *discernable* (the player sees what happened) and *integrated*
  (it affects later play). Test every action against both.
- **Sid Meier**: "a game is a series of interesting decisions". Usual criteria: a real trade-off; depends on the
  situation; personal (reflects the player's style); persistent (consequences last).
- **Burgun**: good decisions are interesting, difficult, and the better answer is ambiguous. If one answer is
  always right, it is not a decision (see dominance in balance-math.md).
- **Rosewater #13**: make the fun part the correct strategy to win — players optimize the fun out otherwise.

## 5. Loops and arcs
- **Cook, "Loops and Arcs"**: loops deliver value by being exercised again and again; an **arc** is "a broken loop
  you exit immediately" — it consumes content (story beats, one-off puzzles). Test: *what repeats and what
  doesn't?* Strip the arcs; the loops must still stand. Arc-heavy design = content treadmill.
  https://lostgarden.com/2012/04/30/loops-and-arcs/
- **Nested loops**: moment (~30 s: the verb + feedback) → session (5–10 min; GameAnalytics 2025 median session is
  5–6 min, so mobile sessions must *close* inside that) → meta (days–weeks).
- **Katkoff (Deconstructor of Fun)**: the metagame is the invisible part of the core loop; Clash of Clans'
  dual loop (collect → build/train → battle) lets a player stop after the first half. Overlong mandatory sessions
  are "the cardinal sin of a mid-core game".

## 6. Pillars
- 3–5 **experience** pillars (what the player feels), not features or tasks. God of War (2018): Combat,
  Father/Son, Exploration — they "influence all design decisions".
- Every feature serves ≥ 1 pillar. "If nothing ever fails the pillar test, you don't have pillars, you have a
  mission statement." If two pillars always agree, you have one pillar.
- Lock them by the end of preproduction (Lemarchand). Write next to each pillar an idea it *rejects*.

## 7. Flow and the sawtooth
- Flow (Csikszentmihalyi): challenge matched to skill. Koster distinguishes fun (learning) from flow
  (exercising mastery) — a game needs both.
- **Sawtooth**: ramp up → spike (boss, test) → relief. Introduce each new mechanic *below* current mastery.
  Never stack novelty on a difficulty peak (the classic mid-game spike). King's practice: a hard level is followed
  by an easier one.
- **Lens of the Interest Curve** (Schell): a hook, rising peaks with rests, a finale above everything, fractal
  (same shape per level and per session). Compare with playtesters' hand-drawn curves.

## 8. Teaching a mechanic — Kishōtenketsu (Nintendo, 3D Land / 3D World)
1. Introduce it safely. 2. Develop it (harder combinations). 3. Twist it (surprising new use). 4. Conclude (a short
victory lap). One mechanic per level, then thrown away. Pair with Hodent's rule: one concept at a time, spread
learning across sessions; teach by doing, not by text.

## 9. Game feel (Swink)
Real-time control of virtual objects in a simulated space, interactions emphasised by polish: input, response,
context, polish, metaphor, rules. Invisible forgiveness (Celeste's coyote time, jump buffering, corner correction;
Dead Cells' 30–40 hidden "cheats") makes failure feel like the player's fault. Juice multiplies feedback but never
fixes a weak loop (VFX/juice work → godot-vfx-juice skill).

## 10. Which framework when
| Question | Framework |
|---|---|
| What kind of fun is this? | MDA aesthetics |
| Who is it for? | Quantic Foundry motivations (+ SDT needs) |
| Why will it stop being fun? | Koster patterns, Cook burnout |
| Is this choice worth having? | Meier / Burgun / meaningful play |
| Will it last? | Loops vs arcs, nested loops |
| Should we build feature X? | Pillars |
| Is the difficulty right? | Sawtooth, interest curve, flow |
| How do we teach X? | Kishōtenketsu + Hodent |
