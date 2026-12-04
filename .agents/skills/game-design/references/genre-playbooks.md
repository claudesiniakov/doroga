# Genre playbooks

Read this when: a project is in (or moving into) one of these genres — to get loop lengths, must-haves, metrics,
pitfalls and reference games. Machine-readable starting targets for `design pacing` / `design sim` are in
`presets/genres/<id>.json`; precedents via `design comps --genre <id>`; Steam odds via `design market`.

Contents: roguelike-deckbuilder · survivors-like · idle-auto-rpg · match3-meta · cozy-farming · metroidvania ·
tower-defense · extraction-coop · 4x-mobile · gacha-rpg · hybrid-casual

## Roguelike / roguelite deckbuilder (preset roguelike-deckbuilder)
- Loop: fight → draft 1 of 3 → path choice → boss; runs 30–90 min.
- Metrics: pick rate when offered (vs what), win-deck presence, win rate per character/Ascension, damage per enemy.
- Must-have: a clear core formula; archetypes that combine; Ascension ladder; unlocks add options, not raw power.
- Pitfalls: crowded (5.1% of 2025 Steam releases hit 1,000 reviews); clones without a new core verb; spreadsheet-only
  balance. Refs: Slay the Spire, Balatro, Peglin.

## Survivors-like / bullet heaven (survivors-like)
- Loop: move only → XP magnet → level-up choices → evolutions; runs 15–30 min, boss every few minutes.
- Must-have: satisfying screen-clear feedback; fast early power spikes; hundreds of builds; a slot-machine reward
  moment; **a structural twist** — the genre is fading (Brotato: waves + shop; Megabonk: 3D movement; Ball x Pit:
  brick-breaker + base). Refs: Vampire Survivors, Brotato, Megabonk, Ball x Pit, Survivor.io.

## Idle / incremental & auto-RPG (idle-auto-rpg)
- Loop: auto-battle → loot/gacha drip → many upgrade systems → daily gates.
- Metrics: D1 conversion, ARPPU, spend depth per system.
- Must-have: offline rewards with a cap; layered unlocks over ~14 days; r = 1.07–1.15; milestone multipliers;
  prestige before the wall; catch-up mechanics.
- Pitfalls: sharkfin decay without catch-up; mid-game grind churn (AFK Arena −83% from peak); JP/KR revenue
  concentration; offline income ≥ active income (sim: milestones on session boundaries). Refs: Legend of Mushroom,
  AFK Arena/Journey, AdVenture Capitalist, Capybara Go.

## Match-3 / puzzle with meta (match3-meta)
- Loop: level → stars/coins → light meta → events.
- Metrics: fun (time-to-abandon & time-to-pass), level churn, extra-move conversion, streaks.
- Must-have: sawtooth; blocker complexity staircase; near-miss monetization; constant A/B; prune least-fun levels.
- Pitfalls: crazy-hard walls; heavy meta slowing the core; competing with Dream Games/King. Refs: Candy Crush,
  Royal Match, Gardenscapes, Block Blast.

## Cozy / farming / life-sim (cozy-farming)
- Loop: day clock → tend systems → relationships → seasonal unlocks.
- Must-have: many interlocking low-pressure systems; characters with depth; co-op.
- Pitfalls: shallow characters (Stardew's regret); farming hit rate fell 20.8% → 8.3% (2024 → 2025). Refs: Stardew.

## Metroidvania (metroidvania)
- Must-have: hand-built interconnected map; ability-gated backtracking; invisible forgiveness; map UX for getting
  lost and found. Pitfalls: 2D platformer odds 0.25% (2024); scope. Refs: Hollow Knight, Celeste, Dead Cells.

## Tower defense (tower-defense)
- Loop: place → wave → upgrade → meta. Pitfall: solved placement = boredom; working route = roguelite layer [I];
  run `design matrix` on tower-vs-enemy win rates.

## Extraction / co-op friendslop (extraction-coop)
- Loop: drop in → loot under threat → extract to a quota; 20–40 min sessions.
- Must-have: proximity voice; physics comedy; $5–10; drop-in friend lobbies. ~3% D30 is normal.
- Pitfalls: clones without a comedic core; expecting a long tail. Refs: Lethal Company, Content Warning, PEAK, R.E.P.O.

## 4X / strategy mobile (4x-mobile)
- Loop: build → research → alliance → seasonal server war. Metrics: ARPDAU ($1–2.5), D30, alliance participation.
- Must-have: hypercasual front-end mini-game for UA; seasons; alliance events. Pitfalls: ad-to-game gap; UA
  dependence. Refs: Last War, Whiteout Survival, Clash of Clans.

## Gacha RPG (gacha-rpg)
- Must-have: transparent pity carried across banners; predictable schedule; high art bar; disclosed odds.
- Pitfalls: power creep; opaque pity. `design odds gacha --preset genshin-character`. Refs: Genshin, AFK Journey.

## Hybrid-casual (hybrid-casual)
- Definition: hypercasual core + casual/mid-core meta, IAP + ads. Must-have: one-finger core; gear meta;
  early-conversion packs. Pitfalls: short life cycles; drifting into mid-core. Refs: Survivor.io, Archero 2,
  Capybara Go.
