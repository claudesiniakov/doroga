# Balance math: curves, cost curves, TTK, dominance

Read this when: building or diagnosing progression curves (`design curve`), pricing units/items/cards
(`design costfit`), checking a roster for dominant options (`design matrix`), sizing HP/DPS, or deciding between
spreadsheet and simulation. Economy flows → economy.md; randomness → probability.md.

Contents: 1 Time first, numbers second · 2 XP / level curves (real formulas) · 3 Curve families · 4 Cost curves
(Schreiber) · 5 TTK / TTD budgets · 6 Lanchester · 7 Intransitive balance · 8 Dominance detection ·
9 Spreadsheet vs Monte Carlo · 10 The curve spec format

## 1. Time first, numbers second
Design **time-to-X** (minutes per level, sessions per region, hours to max) from the audience's session habits,
then derive the XP/cost tables from income. Players feel time, not numbers. `templates/models/curve.example.json`
does exactly this: `minutes_to_next` → `xp_to_next = minutes × xp_per_min`.

## 2. XP / level curves from shipped games
| Game | Formula | Notes |
|---|---|---|
| RuneScape | `XP(L) = ⌊¼·Σ_{l=1}^{L-1} ⌊l + 300·2^(l/7)⌋⌋` | L99 = 13,034,431; doubles every 7 levels; L92 ≈ halfway. `design curve runescape` reproduces it exactly |
| Pokémon | Fast 0.8n³ · Medium Fast n³ · Medium Slow 1.2n³−15n²+100n−140 · Slow 1.25n³ | L100: 800k / 1M / 1,059,860 / 1.25M; Erratic & Fluctuating are piecewise |
| WoW pre-2.3 | `XP = ((8·CL)+Diff(CL))·MXP(CL)·RF(CL)`, `MXP = 45+5·CL` | ~80 kills at L10, ~200 at L30; L60 ≈ 16,971 kills ≈ 76 h |
Sources: https://oldschool.runescape.wiki/w/Experience · https://bulbapedia.bulbagarden.net · https://warcraft.wiki.gg/wiki/Experience_to_level

## 3. Curve families
- **Polynomial** `a·L^k`, k 2–3: steady, predictable (Pokémon cubic).
- **Exponential** `a·b^L`, b 1.05–1.2: grind and prestige games; always outruns polynomial income → a wall by design.
- **Piecewise**: fast early levels (FTUE), plateaus at content gates.
- Wall diagnosis: plot `cost growth / income growth`; where it exceeds ~1 for long stretches the player stalls
  (`design curve` with a `wall` block; `design sim` measures walls in active minutes).

## 4. Cost curves (Schreiber, *Game Balance Concepts* Level 3; *Game Balance* 2021)
1. Put every effect into one currency (cost units).
2. Choose the curve shape: linear; increasing (discourages stacking one stat); decreasing; thresholds.
3. Cost the vanilla one-effect objects first.
4. Solve each other effect by comparing objects that differ by one thing.
5. Decide whether combined effects are additive.
6. Price conditional effects and shadow costs: a coin-flip benefit ≠ half; a choice between options costs at least
   the best option.
7. Classify: on / above / below the curve; overpowered / underpowered.
8. When unsure, err on the side of too weak (buffing is welcome, nerfing angers players).
- Magic 2011 creature fit: cost = 1 + 1 per colourless + 2 first coloured + 3 second coloured (+1 bonus at 4–5+
  mana); benefit = 1 per power/toughness + 1 per keyword + 2 deathtouch. A 4/3 blue for U4: 8 = 8 → on curve.
- `design costfit items.csv [--weights flying=1.5]` fits the weights by least squares (or uses fixed ones) and
  lists every item's power ratio (predicted/actual cost). Negative weights mean a correlated or drawback stat — fix
  one weight and refit.
- https://gamebalanceconcepts.wordpress.com/2010/07/21/level-3-transitive-mechanics-and-cost-curves/

## 5. TTK / TTD budgets
- `TTK = (⌈HP/dmg⌉ − 1)·(60/RPM)` + reload ≈ HP/DPS. Low TTK compresses the skill gap (misses matter less).
- Budget method: choose a TTK band per enemy role (swarm 1–2 s, regular 2–4 s, elite, boss 30–45 s…), derive
  enemy HP = player DPS × TTK; then size enemy DPS to the time-to-death you want for the player.
- Keep TTK roughly constant across a region while both sides scale (same growth factor on HP and player DPS), and
  move it deliberately at gates.

## 6. Lanchester's laws (army / squad / RTS)
- Linear law (one-on-one or area fire): strength ∝ N·q. Square law (aimed fire, anyone can target anyone):
  strength ∝ q·N² — 3× the units beat 2× the quality. Use for point costs of units; stealth / slow targeting push
  combat back toward linear. Assumptions rarely hold exactly → validate by simulation.

## 7. Intransitive balance (rock-paper-scissors)
- Build a payoff matrix (row vs column). Solve for the mix that makes every viable option's expected value equal
  (0 in symmetric zero-sum). Example: if rock wins pay double, the equilibrium mix is 3:5:4 / 4:5:3 — changing a
  payoff changes how often each option *should* appear, which is the designer's real lever.
- `design matrix winrates.csv` computes the equilibrium share of each option (multiplicative weights).

## 8. Dominance detection
- An option with no counter (Sirlin's worst flaw) — a win-rate row ≥ 50% against every column → FAIL.
- A dominated option (never better than another in any matchup) — "worthless" → cut or give it a role.
- Pick rate ≫ 1/N with a high win rate in live data → likely dominant; low pick + high win → under-discovered.
- Expert playtests find ignored moves but can sit in local maxima; data across skill brackets.

## 9. Spreadsheet vs Monte Carlo
- Spreadsheets / closed forms for curves and single-variable relationships.
- Monte Carlo when interactions are combinatorial (builds, decks, drop chains, gacha with pity, battles):
  an autobalancing paper used 50 simulations per matchup; a card-game sim exposed dead draws and dominant combos; a
  70% matchup edge lets a 10%-of-field faction win 69% of events. Control for player skill before reading raw win
  rates. `design sim` / `design odds` are the tools; for real combat, use the project's own simulation if it has one.

## 10. The curve spec format (`design curve spec.json`)
```json
{ "x": { "name": "L", "from": 1, "to": 50 },
  "constants": { "k": 10 },
  "curves": [ { "name": "minutes_to_next", "expr": "1 + 0.35*L^1.25" },
              { "name": "xp_to_next", "expr": "round(minutes_to_next*k*1.08^L)", "primary": true },
              { "name": "xp_total", "expr": "cum_xp_to_next - xp_to_next" } ],
  "targets": [ { "curve": "minutes_to_next", "at": [1,5], "max": 4, "why": "fast FTUE levels" } ],
  "wall": { "curve": "minutes_to_next", "max": 25 } }
```
Each curve sees x, constants, earlier curves at the same x, `prev_<name>` (previous x) and `cum_<name>`
(running sum). Expression language: + − × / % ^, comparisons, `?:`, floor ceil round abs sqrt cbrt exp ln
log(x,b) log10 log2 min max pow clamp lerp step. Presets: runescape, pokemon-*, idle-adcap, idle-cookie.
