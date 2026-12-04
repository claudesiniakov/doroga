# Playtest plan — <build / date>

## Question this test answers
<one question; e.g. "Do new players understand the greed-vs-fear choice by minute 3?">

## Setup
- Players: 5 per round (Nielsen: ~85% of usability problems), 3 rounds beat 1×15. Balance numbers need far larger samples or telemetry.
- Who: <match the target audience; no devs, no friends who know the game>
- Build: <version>, telemetry on (`DesignTelemetry`), screen + face recording if possible
- Script: "We are testing the game, not you." Minimum instructions. ~30 min play, ~30 min talk (Fullerton).

## Observe (don't help, don't explain)
- Hesitation, backtracking, repeated failures, where eyes go, what they say aloud (think-aloud only for puzzle/UI tests: it distorts timing)
- Funnel steps: <ftue_step indices to watch>

## Ask after (neutral, open)
1. What was your favourite moment?
2. What was the most frustrating moment?
3. What did you want to do but couldn't?
4. If you had a magic wand, what one thing would you change?
5. How would you describe this game to a friend?
Knowledge checks: "What does <button/icon> do?" — never "Was it hard?"

## Log
| Player | Observation | Severity | Bug or design? | Next action |
|---|---|---|---|---|

## Decide
- Pass criteria written before the test: <>
- Results → `design telemetry` + decisions.md
