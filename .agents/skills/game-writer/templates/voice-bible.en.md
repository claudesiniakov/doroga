# Voice Bible — [Game Title]

> Single source of truth for world tone, character voices, and UI microcopy rules so every string reads like a real game rather than generated filler.

## 1. Tone Snapshot
- **Genre & platform:** [e.g. mobile portrait roguelite / dark-cozy survival]
- **Tone benchmarks (2–3 shipped games):** [e.g. Hades (natural cadence), Slay the Spire (crisp card copy), Archero (clean mobile HUD)]
- **3 words we ARE:** [e.g. grounded · tactile · punchy]
- **3 words we are NOT:** [e.g. melodramatic · corporate · over-explained]
- **Address / POV:**
  - System UI (buttons, errors, toasts): [second person imperative, concise]
  - Characters: specified per voice card below.

## 2. Character Voice Cards

### [Character Name / Role]
- **Relationship to player:** [fellow survivor, not an omniscient manual]
- **Cadence & quirks:** [short spoken clauses, dry warmth, concrete nouns]
- **Signature words:** [...]
- **Never says:** [UI tutorials, "Your goal is to...", repeating adjacent card text, robotic "Tap X, and Y happens"]
- **Gold-standard sample lines (3–5):**
  - *Return:* "Still standing — and you kept the haul. Come warm up."
  - *Upgrade ready:* "Enough coin to temper your blade!"
  - *Risky fork:* "Quiet house… could be shelter, could be teeth."

## 3. UI Microcopy Rules (by Slot)
- **HUD bars with icons:** numbers/timers only (`132 / 132`, `2:26`). Never prose labels like `oil for 2:26`.
- **CTA buttons:** 1–2 punchy words (`EMBARK`, `TEMPER`, `HOME`). No parenthetical location dumps.
- **Lock badges:** concrete progression condition (`Clear Stage 1`, `Lv. 2`). Never unexplained lore imperatives.
- **Upgrade previews:** visual stat deltas (`❤️ 119 → 131  ⚔️ 11 → 12`), never raw schema dumps (`temper 1: +10% hp and dmg`).
- **Result screens:** verdict → stage progress → rewards → one CTA. No over-explaining obvious consequences or verbose text lists of gear.
- **Tags/chips:** matching parts of speech and casing (`Safe` / `Risky`, not `calmly` / `risk`).

## 4. Forbidden AI-Slop Patterns
- "Your goal is to..." / "Your objective:"
- Over-explaining the obvious ("Loot survived, it is yours")
- Corporate/translated filler ("a safe lodging where you will restore health")
- Tutorial-checklist ordinals ("enough coins for the first temper")
- Generic fantasy prologues ("Ancient Darkness fell upon the realm...")
