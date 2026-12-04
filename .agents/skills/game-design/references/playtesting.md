# Playtesting

Read this when: planning or running a playtest, writing questions for testers, deciding sample sizes, or turning
playtest results into decisions (mode `playtest`). Template: templates/docs/*/playtest-plan.md. Logs:
`design telemetry`.

Contents: 1 What a playtest is for · 2 Sample sizes · 3 Facilitation · 4 Questions · 5 Observation and logging ·
6 Telemetry · 7 Deciding

## 1. What a playtest is for
One question per test ("Do players understand the greed-vs-fear choice by minute 3?"). Fullerton's playcentric
process: player-experience goals first, playtests throughout development — not at the end.

## 2. Sample sizes
- Nielsen: found = N(1 − (1 − L)^n), L ≈ 0.31 → 5 users find ~85% of usability problems; **3 rounds of 5 beat 1
  round of 15** (fix between rounds). Faulkner (2003): groups of 5 found anywhere from 55% to ~100% — variance is
  real. https://nngroup.com/articles/why-you-only-need-to-test-with-5-users/
- **Balance and statistics need far larger samples** (Schell Games) — use telemetry or bots, not 5 people.
- Supercell / King: big samples via soft launch and A/B; Slay the Spire: metrics from every player in EA.

## 3. Facilitation (Fullerton; Schell Games; Meta)
- Script: "We are testing the game, not you." Minimum instructions. ~30 min play + ~30 min discussion.
- Don't help, don't explain, don't defend. Wait longer than feels natural for answers.
- Think-aloud distorts timing — use it for puzzle/UI tests, not for action/difficulty tests.
- Testers = target audience, not developers or friends who know the game.

## 4. Questions
- Neutral and open: "What did you think of that puzzle?" — never "Was it hard?" / "Did you like X?"
- Knowledge checks beat opinions: "What does this button do?", "What were you trying to do there?"
- Post-session (Schell Games): favourite moment · most frustrating moment · what you wanted to do but couldn't ·
  the one change you'd make with a magic wand · how you'd describe the game to a friend.
- Rosewater #19: players are good at recognising problems and bad at solving them — log their problems, design
  your own fixes. https://schellgames.com/blog/the-definitive-guide-to-playtest-questions-for-video-game-playtesters

## 5. Observation and logging
Watch hesitation, backtracking, repeated failures, where eyes go, what they say. Log: player · observation ·
severity · bug or design? · next action. **Keep bugs and design feedback in separate logs.**

## 6. Telemetry
Add `DesignTelemetry.ftue_step/milestone/death` (godot-addon/design_kit or templates/csharp) at the beats you care
about; same milestone ids as the sim model. `design telemetry --project <dir> --targets targets.json` →
funnel drop per step, session lengths, milestone times vs model targets, deaths, quit points. The biggest funnel
drop is where to watch recordings first. Android: `adb pull /sdcard/Android/data/<package>/files/design_telemetry`.

## 7. Deciding
Pass criteria and kill criteria written *before* the test; results go into the decision log with evidence. A
change that fixes the observed problem gets re-tested in the next round of 5.
