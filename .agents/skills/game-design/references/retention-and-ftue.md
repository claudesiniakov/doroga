# Retention, FTUE and session design

Read this when: designing the first minutes/hours (mode `progression`), unlock cadence, session length,
choosing retention targets, or reading playtest funnels (`design pacing`, `design telemetry`). Teaching itself —
the tutorial, gate vs hint, early win and loss, the teach map and `design teach` — is in onboarding.md; checking a
real build's first session is audit.md.

Contents: 1 Benchmarks (real quartiles) · 2 FTUE principles · 3 Unlock cadence · 4 Sessions · 5 Funnels and what
to log · 6 Case lessons

## 1. Benchmarks — GameAnalytics 2025 report (2024 data)
| Metric | Bottom 25% | Median | Top 25% |
|---|---|---|---|
| D1 | 10–11.5% | — | 26.5–27.7% (iOS 31–33%, Android 25–27%) |
| D7 | ~1.5% | 3.4–3.9% | 7–8% |
| Session length | — | 5–6 min | 8–9 min |
- D28: 75% of games are below 3%. Q1 2024 medians: D1 22.9%, D7 4.2%, D28 0.85%.
- ~4 sessions/day (midcore 6–7); median playtime 22 min/day. Arcade leads D1; board/card/puzzle/casino lead D7/D28.
- "40/20/10" (D1/D7/D30) is aspirational for hits, far above medians. Benchmark against quartiles of your genre.
- Friendslop/co-op premium: ~3% D30 is normal (Content Warning D1 19.8%, D7 4.4% [E]).
- https://gamedevreports.substack.com/p/gameanalytics-mobile-gaming-benchmarks

## 2. FTUE principles
- **Time-to-fun < 60 s**: the player acts within the first minute (Survivor.io-style hybrid-casual: seconds).
- **Teach by doing**, one concept at a time, spread learning across sessions to limit cognitive load (Hodent).
  Signs & feedback for every input. Tutorial text is passive time — keep watching/reading < 25% of the first 5 min.
- **First meaningful choice early** (≤ 2 min) — a game is a series of interesting decisions.
- **The first session closes on a payoff** (reward, unlock, goal) inside the genre's session length.
- **Defer meta systems** until the core loop has landed; open them by events (first boss, first beacon), not timers.
- No interstitials/offers before the first payoff; Royal Match markets itself as ad-free.
- `design pacing` checks all of the above on a timeline JSON or a "time | what happens" table.
- **A tutorial is mandatory**: every mechanic and input taught before its first required use, critical steps gated
  (the game waits for the target action), an early scripted win and an early safe loss → onboarding.md, `design teach`.
- Which screens the first session shows and how many taps to play → screen-flow.md; the session-1 peak moment and its
  treatment → moments.md.

## 3. Unlock cadence
- Something new (enemy, choice, reward, twist) every ~60–90 s in the first 10 minutes, every few minutes later;
  gaps beyond that read as "nothing happens" — `design pacing` flags them.
- Overload: > 3 new mechanics/systems within a minute = nothing is learned. Legend of Mushroom spreads 11 systems
  over 14 days; each new layer arrives when the previous is understood.
- Sawtooth: never introduce a new mechanic on a difficulty peak.

## 4. Sessions
- Design the session loop to close inside the median session (5–6 min mobile; 15–30 min survivors-like runs;
  30–90 min deckbuilder runs). Overlong mandatory sessions are mid-core's cardinal sin (Katkoff).
- Give a natural stop point (CoC's dual loop) and a reason to return (offline rewards, timers, daily goals) —
  without punishing absence harshly.

## 5. Funnels and what to log (DesignTelemetry)
`ftue_step {index, step}` at each FTUE beat · `milestone {id}` at design goals (same ids as the sim model) ·
`death {where, cause}` · `session_start/end` · purchases. `design telemetry --project <dir> --targets t.json`
reports the funnel drop per step, session lengths, milestone times vs the model, deaths and quit points.
The biggest drop step is where to watch recordings first.

## 6. Case lessons
- King: "crazy hard levels never pay off… retention always wins" — Candy Crush level 65 was the top earner *and*
  the top churn point; easing it kept players longer. Prune the 100 least-fun levels repeatedly.
- Squad Busters: beta D1 61% / D7 38% and still failed after global launch — test D30+ and spending depth.
- AFK Journey: D60 7% vs 4% market average by simplifying UI and adding exploration to the idle core [E].
