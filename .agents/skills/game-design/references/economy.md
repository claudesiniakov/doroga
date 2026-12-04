# Economy design and the `design sim` model

Read this when: designing currencies, faucets/sinks, upgrade costs, idle/incremental growth, prestige, run
economies; writing/reading a `design sim` model; or auditing a build's currencies (§7 currency map). Probabilities → probability.md; curves → balance-math.md.

Contents: 1 Machinations vocabulary · 2 Faucets, sinks, mudflation · 3 Idle / incremental math · 4 Run economies
· 5 Dynamic difficulty · 6 Model format for `design sim` · 7 Currency map (counts, introduction, merges, traps) ·
8 Reading sim output · 9 Common economy bugs the sim finds

## 1. Machinations vocabulary (Adams & Dormans, *Game Mechanics: Advanced Game Design*)
- Nodes: **Pool** (stores), **Source** (creates), **Drain** (destroys), **Converter** (A → B), **Trader**
  (moves ownership; total conserved), **Gate** (routes, deterministic or random).
- Feedback: positive feedback amplifies leads (destabilises); negative feedback helps the trailing player
  (stabilises). Combine fast positive with slow negative feedback.
- 16 patterns: Static Engine, Dynamic Engine, Converter Engine, Engine Building, Static Friction (a drain eats
  what you produce — favours short-term play), Dynamic Friction (drain depends on state — feedback), Stopping
  Mechanism, Attrition, Escalating Challenge, Escalating Complexity, Arms Race, Playing Style Reinforcement,
  Multiple Feedback, Trade, Worker Placement, Slow Cycle. Dormans' thesis *Engineering Emergence* (free, CC-BY-NC)
  has the catalogue. https://machinations.gitbook.io/docs/getting-started/framework-basics

## 2. Faucets, sinks, mudflation (Koster)
- Write a ledger per currency: inflow per player-hour (faucets) and outflow (sinks, spending).
- Faucets scale with player-hours; fixed drains don't → hyperinflation is "only a matter of time" (mudflation).
  Tie drains to price levels / income (percentage fees, rising costs, consumables, upkeep).
- Every currency needs ≥ 1 aspirational sink (cosmetics, rising-cost upgrades). Too many currencies = confusion
  and false choices.
- "The goal is fun, not Berkshire Hathaway." https://www.raphkoster.com/games/essays/astromech-stats-economy-stats/

## 3. Idle / incremental math (Anthony Pecorella, Kongregate)
- Next cost `b·r^k`; production `prod_base·owned·multipliers`; bulk n `b·r^k·(r^n−1)/(r−1)`;
  max affordable `⌊log_r(c(r−1)/(b·r^k) + 1)⌋`.
- AdVenture Capitalist lemonade stand: r = 1.07, b ≈ 4, ×2 at 25 and 50 owned. Cookie Clicker: r = 1.15. Cost
  doubles every 10.2 buys at 1.07, every 5 at 1.15. (`design curve idle-adcap|idle-cookie`)
- Exponential cost always beats polynomial production → the wall is what **prestige** is for:
  | Game | Prestige | Growth to double prestige |
  |---|---|---|
  | AdVenture Capitalist | 150·√(lifetime/1e15) | ~3–4× |
  | Cookie Clicker | ∛(lifetime/1e12) | ~8× |
  | Realm Grinder | (√(1+8·max/1e12) − 1)/2 | ~4× |
  | Egg Inc. | (run/1e6)^0.14 | 128× |
- Vary milestone multipliers so different generators lead at different times.
- https://www.gamedeveloper.com/design/the-math-of-idle-games-part-i · …-part-iii

## 4. Run economies (roguelikes)
Currency per floor ≈ 1–2 meaningful purchases; shops force a choice (never afford everything); meta-progression
small relative to skill — or deliberately large as automatic difficulty correction (Hades God Mode, Ball x Pit's
base layer: "Easy-Hard-Easy").

## 5. Dynamic difficulty
L4D's AI Director cycles Build Up → Sustain Peak → Peak Fade → Relax and changes *content* (spawns), not numbers.
Silent numeric DDA can undermine the difficulty the player chose — prefer visible assists (Celeste Assist Mode).

## 6. Model format for `design sim` (templates/models/economy.example.json)
```json
{ "name": "...", "time": { "days": 7, "tick_seconds": 5, "day_start_hour": 8, "day_end_hour": 23 },
  "currencies": ["gold","gems"], "prices": { "gold": 1, "gems": 40 },
  "vars": { "gold": 0, "stage": 1, "atk": 10 },
  "derived": { "enemy_hp": "30*1.12^stage", "ttk": "enemy_hp/atk" },
  "flows": [ { "id": "kills", "when": "active", "every": "ttk + 0.8", "add": { "gold": "1.2*1.1^stage" } },
             { "id": "patrol", "when": "offline", "rate": "0.005*1.1^stage", "cap_hours": 8, "add": { "gold": 1 } },
             { "id": "drop", "when": "active", "every": 60, "chance": 0.35, "add": { "gems": 5 } } ],
  "actions": [ { "id": "sword", "cost": { "gold": "15*1.15^n" }, "effect": { "atk": "atk*0.08" }, "value": "atk*0.08" },
               { "id": "next_stage", "auto": true, "requires": "ttk <= 3", "effect": { "stage": 1 } } ],
  "milestones": [ { "id": "stage_10", "when": "stage >= 10" } ],
  "personas": { "casual": { "sessions_per_day": 3, "session_minutes": 4, "policy": "cheapest" },
                "payer": { "sessions_per_day": 5, "session_minutes": 8, "policy": "value", "grants": [ { "day": 1, "add": { "gems": 600 }, "usd": 4.99 } ] } },
  "targets": [ { "milestone": "stage_10", "persona": "core", "active_minutes": [10, 30] }, { "wall_minutes": 15 },
               { "currency": "gold", "sink_ratio": [0.6, 1.0] } ] }
```
- **flows**: `when` active | offline | always; `rate` (per second, continuous) or `every` (seconds per firing,
  expression) with optional `chance`; `add` = per-firing deltas (negative = consumes; a flow that can't pay is
  blocked and reported as STARVED). Offline flows run between sessions, capped by `cap_hours`.
- **actions**: `cost` (n = times bought), `effect` (added), `set` (assigned), `requires`, `max`, `auto` (fires
  whenever possible — stage progression), `value` (for the value policy), `progress` (default true).
- **personas**: sessions/day spread between day_start and day_end; policy `cheapest` | `value` | `priority`
  (+ `priority: [ids]`) | `none`; `grants` = purchases (adds + usd).
- Variables: vars, derived, `<action>_n`; functions incl. `random(a,b)`, `chance(p)` (seeded per run).

## 7. Currency map (audit and design; research/04-flow-meta-currencies.md)
One row per currency the player can see — inventory.json `currencies[]`, read by `design audit check`:
| Field | Question | Bad sign (check) |
|---|---|---|
| `meaning` | what does it buy, in the phrase a player would use? | two currencies with the same sinks → merge candidates (WARN) |
| `faucets` | where does it come from, how much per player-hour (`design sim` LEDGER)? | no source → FAIL: it can never be earned, the buttons that need it are dead |
| `sinks` | what does the player *want* to spend it on? ≥ 1 aspirational sink | no sink → FAIL: it piles up and stops meaning anything |
| `shown` | where is it displayed — only where it is earned or spent? | on every screen (clutter) or nowhere until it runs short |
| `first_seen` | mm:ss or the event when the player first meets it | more than `onboarding.max_currencies_first_session` (preset; default 3) in session 1 → WARN |
Add per row: the feature that introduces it (it should be the one that spends it) and the sim's sink/faucet ratio.
Also `status`: built | planned (docs only) | unused (an enum member or save key nothing earns or spends → FAIL, a
dead currency: cut it or ship it). A passive bonus that grows by itself ("each star +1% damage") is **not a sink** —
the player never chooses to spend (WARN). Count built + planned against the preset's `onboarding.max_currencies_total`
(the hits' range by D7–D14 below) → WARN when over: a plan of "one currency per meta layer" fails here before it is
built.

**Counts in hits.** F2P hits open with ~3 spendables — soft + hard + one gate (energy, lives, elixir): Clash of Clans
Gold/Elixir/Gems, Dark Elixir only at Town Hall 7 [V]; Royal Match Coins/Stars/Lives [V]/[GF]; Archero Coins/Gems/
Energy [V]; Clash Royale Gold/Gems/cards [V]; Marvel Snap Credits/Boosters [V]. Premium roguelites: 1 in-run currency,
≤ 1 meta currency at run 1, later ones from bosses and NPCs, each with its own vendor (Hades: Darkness, Keys,
Gemstones, Nectar early; Diamonds, Titan Blood, Ambrosia later [V]) — or none (Slay the Spire, Balatro unlock by score
and conditions [GF]). Later: hybrid-casual ~6 by D7 [I]; idle RPG ~10 over 14 days (Legend of Mushroom [V]); gacha RPG
9–10 (Genshin 9 [V]). Per-genre table: screen-flow.md §2.

Rules:
1. **Introduce a currency with the feature that spends it.** Dark Elixir arrives with Town Hall 7 [V]; Clash Royale's
   Hero Fragments at Arena 5 [V]; Dave the Diver's Bei with the Sea People village [GF]; Two Dots shows the Market only
   after the first free power-up [V]. "Many players don't even notice a currency or consumable exists before they
   don't have enough of it" (Cousins); churn can spike when a new currency is introduced (Celinder) [V]
   https://www.pocketgamer.biz/mobile-mavens/59105/is-the-rise-of-engagement-focused-in-game-currencies-confusing-player/
2. **One meaning, ≥ 1 source, a sink the player wants, one on-screen home** shown only where it is spendable (Clash of
   Clans 2026 shows each tab's currencies only: "No wasted space") [V]; "a poorly designed use of multiple currencies
   can increase player confusion, and by extension, churn" (Levy) [V].
3. **Never gate the sink the economy assumes**: a currency earned in session 1 has something to buy in session 1 —
   Habby opens the passive upgrade right after run 1, Royal Match opens the castle screen when stars are affordable
   [V]; when sinks lag faucets, currencies inflate (Brawl Stars Power Points "overinflated for veteran Players") [V].
4. **Merge currencies that lost their purpose** — convert balances at a published rate in a farewell window, and don't
   add a new currency in the same patch:
   - Brawl Stars: Chroma Credits → Credits at 1.85 (Dec 2023, "lost their purpose"); Masteries removed Jun 2025
     ("Only 11.8% of the players have a Brawler Title") [V].
   - Clash Royale (Nov 2025): Elite Wild Cards → Gems 20:1, Books → Wild Cards, Magic Coins → Gold — "simply cards and
     Gold!"; May 2026: XP and King's Journey → one Collection Level [V].
5. **Strict 1-to-1 currency shortage & source text mapping.** Every spendable currency in the currency map MUST have an
   explicit, dedicated "where to earn" source line and name in every shortage modal, tooltip, and shop popup. NEVER let
   an unmapped secondary currency (e.g. Shards, Embers, Seals, Sparks) fall back to a generic "Gold is earned from…"
   string while displaying another currency's icon — that is a release-blocking economy UX bug.
   - Marvel Snap (Apr 2025): Spotlight Keys → 3,000 Tokens each [V]; earlier analysis: Credits, not Boosters, are the
     real bottleneck — the second currency mostly adds complexity (Friedman) [V].
   - Counter-cases: Brawl Stars (Dec 2022) removed Brawl Boxes but *added* Credits, Chroma Credits and Fame → revenue
     −14% over 5 months, no DAU gain [V, DoF]; Clash Royale added Crystals inside its 2025 merge → "felt punishing",
     reworked in Feb 2026 [V].
5. **Separate-economy trap.** A second mode with its own currencies and no shared progress splits the game: the Clash
   of Clans Builder Base did not share resources and everyone restarted as a newbie — "two distinct games with no clear
   direction" [V, DoF 2017]. Share the economy, or present the mode openly as a separate game.
6. **Anti-pattern: a currency per meta layer.** Each new system brings its own currency (and often its own pass); the
   player can't tell what anything is worth. It works only for idle/gacha RPGs in high-spending markets, introduced over
   ~2 weeks (Legend of Mushroom: ~10 currencies, a pass for nearly every system, JP+KR > 2/3 of revenue [V]; Zenless
   Zone Zero's 9 currencies + 20 materials called "weaponized confusion" [V, opinion]). For casual, hybrid and
   premium games one soft currency feeds most layers — layers differ by *what* you buy, not by *what you pay with*.
   Squad Busters' Hammers funded a decorative home "absolutely uninteresting" to the player [V]; the game was sunset.

## 8. Reading sim output
- `MILESTONE` p50/p90 in active minutes and calendar day per persona; `WALL` = longest active stretch without a
  purchase or milestone; `LEDGER` per currency: in/out per active hour, sink/faucet ratio, what it was spent on;
  the chart marks milestones and walls (red spans).
- Milestones landing exactly on session boundaries (4:00, 8:00…) mean progress happens on the offline payout at
  session start — offline income dominates active play. Intentional for pure idle, a bug for active games.

## 9. Economy bugs the sim catches
Currency with faucets and no sink (FAIL — mudflation) · sink/faucet < 0.3 (hoarding: nothing worth buying) ·
walls longer than the genre's patience (presets/genres/*.json `sim.wall_minutes`) · payer persona skipping the
whole first act (pay-to-skip a wall you designed) · casual persona never reaching the first big goal in the first
days · a flow starved because its input currency is spent elsewhere.
