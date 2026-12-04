# Writing Game Text From Scratch

Use this workflow whenever creating text for a new game, feature, dialogue scene, quest line, item set, or onboarding flow — so AI slop never enters the project in the first place.

## Step 1: Lock the Voice & World Before Writing Lines
Check whether `docs/writing/voice-bible.md` and `docs/writing/glossary.md` exist.
- If they exist: read them and follow their register, voice cards, and approved entity names strictly.
- If they don't exist:
  - For a **multi-screen feature or new game**: run `node "$skillDir/scripts/writer.mjs" init --project <dir> --lang <ru|en>` and fill them out first (5 minutes of naming clarity prevents 50 confusing strings later).
  - For a **small standalone request** (e.g. "write 5 weapon descriptions"): confirm 3 things in 1 short paragraph — **tone**, **register (`ты`/`вы`)**, and **slot length limit** — then draft immediately.

## Step 2: Naming & Glossary Check (Preventing "Ясеневка / Очаг / Маяк" Collisions)
Before naming places, currencies, upgrades, or tabs, verify every entity against 4 tests:
1. **Unique role:** Does the player clearly know the difference between every named place? (Don't name the village `Ясеневка` on one banner, `Очаг` in a cutscene, and `Домой` on the button without explaining how they relate.)
2. **Everyday word first:** If a plain word (`Клинок`, `Сумка`, `Карта`, `Костёр`) works, use it. Reserve invented lore terms for the **2–4 pillar concepts** of the game.
3. **No near-homonyms:** Never have `сума` and `Сумка`, or `Закалка` and `Ковка` for unrelated systems.
4. **No premature jargon:** Never put a lore term on a lock badge, HUD pill, or button before the player has met it in gameplay.

## Step 3: Write by Category

### A. UI Screens & Feature Microcopy
1. List every element on the screen with its **slot** (`banner`, `hud_bar`, `cta`, `cta_sub`, `lock`, `upgrade_preview`, `card`, `toast`, `empty`).
2. Decide first **what should have NO text** (icons, progress bars, coin fly-ins, stat deltas).
3. Draft every remaining string within the slot budget (`references/ui-microcopy.md`).
4. Run the 4-Question Screen-Logic Check across the whole screen.

### B. Dialogue, Mentors & Cutscenes
1. Write a **beat list** first (3–5 beats: what changes emotionally or mechanically for the player).
2. Assign each line a speaker from the Voice Bible — zero faceless narrator lectures.
3. Draft spoken lines aloud; strip every `Твоя цель —`, `Нажми X, и Y`, and bureaucratic calque.
4. Add **reaction variants** (at least 3–5 for recurring moments like returning to camp, winning, losing, or upgrading).

### C. Items, Relics, Skills & Cards
Use the **2-layer structure** used by Slay the Spire, Hades, and Balatro:
1. **Mechanics line (crystal clear, scannable in 1 second):** concrete effect with highlighted numbers/icons (`+15% к урону клинка`, `Оглушает врагов на 2 сек.`). Zero fluff words (`позволяет вашему герою наносить...`).
2. **Flavor line (optional, ≤ 10 words, separate visual style):** only if the UI has room for flavor! One sharp sensory detail or dry joke (`Ещё тёплый от чужого костра.`, `Тяжёлый — зато не промахнёшься.`). Never generic lore (`Выкован древними мастерами во времена Тьмы`).

### D. Quests & Progression Goals
- **Title:** 2–4 words, verb + concrete object (`Расчистить опушку`, `Закалить клинок`), unified grammatical form across the entire quest list (all infinitives OR all imperatives — never mixed!).
- **Progress readout:** numbers only (`3 / 5`, `1 / 1`), never prose sentences.
- **No «Твоя цель — …» headers.**

## Step 4: Deliver Code- & Localization-Ready Output
When handing off to code or localization:
- Use stable semantic keys (`ui.return.loot_kept`, `hub.cta.embark`, `bag.mentor.can_temper`, `fork.house.desc`) — never keys named after English text.
- Include `slot`, `speaker` (if spoken), `max_chars`, and `context` (what's visible on screen / adjacent icons) so translators and future editors don't re-introduce slop.
- Keep placeholders explicit and plural-safe (`{count}`, `×{n}`, or proper 3-form Russian templates).

## Step 5: Verify Before Delivery
1. Save draft strings to a JSON/TSV manifest (or straight into the project files) and run `node "$skillDir/scripts/writer.mjs" lint --file <draft.json>`.
2. Fix every `FAIL`; inspect every `WARN`.
3. For key onboarding screens or dialogues, run a fresh-eye check via `invoke_subagent` (`TypeName: "self"`, `Role: "Blind Game Copy Tester"`).
