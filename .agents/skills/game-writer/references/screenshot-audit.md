# Screenshot Copy Audit Protocol

Screenshots reveal AI slop that code-only linters **always miss**: words sitting next to self-explanatory icons, mentors repeating cards directly below them, cryptic title hierarchies, and database-dump captions under buttons.

## Step 1: Full-Resolution Visual Inspection
1. Open **every** screenshot with `read_file` in gameplay order.
2. Do NOT judge line-by-line yet. First write a 1-line summary of what each screen is supposed to be (e.g., `Screen 1: Return / Run Result`, `Screen 2: Hub`, `Screen 3: Bag / Upgrade`, `Screen 4: Fork Choice + Run HUD`, `Screen 5: Campfire Intro Cutscene`).

## Step 2: Per-Screen Element Inventory
For each screenshot, list every visible text element together with its **slot** and **adjacent visuals**:
- `banner` (main screen title)
- `pill` (sub-badges, location tags, status pills)
- `hud_bar` (bars/counters with icons)
- `mentor_box` (character portrait + speech)
- `card` (choice/item cards: chip + title + body + button)
- `lock_badge` (locked feature condition)
- `cta` & `cta_sub` (primary button + subtitle)
- `sub_caption` (helper text under a button)
- `list` (item/stat sub-lists)

## Step 3: Run the 5 Visual-Copy Checks
1. **Icon-Redundancy Check:** Does any text repeat what its icon already says? (`💧 масла на 2:26` → `2:26`).
2. **Scissor Check:** Can 30–60% of words be cut without losing meaning? (`Добыча уцелела, она твоя` → `Добыча уцелела`; drop `клинок / шлем` text list under `Надето трофеев: 2`).
3. **UI-Format Check:** Is raw internal math/schema printed as prose? (`закалка 1: +10% здоровья и урона` → `Copy+UI`: replace with stat delta `❤️ 119 → 131  ⚔️ 11 → 12`; remove parentheses in `к маяку (Пепельная опушка)`).
4. **Same-Screen Duplication & Grammar Check:** Does the mentor repeat a card or button right beneath them? Do sibling chips mismatch parts of speech or casing (`спокойно` vs `риск`)?
5. **Cross-Screen Logic & Terminology Check:** Track every proper noun across ALL screenshots (`Ясеневка`, `Маяк`, `Пепельная опушка`, `Очаг`, `Странник`). Flag any term that:
   - appears on a lock or header before being explained (`🔒 зажги маяк`),
   - collides with another name for the same place (`Ясеневка` vs `Очаг`),
   - sits on a screen where it doesn't logically belong (`Ясеневка` on `Возвращение`).

## Step 4: Blind Fresh-Player Test (Recommended for Multi-Screen Flows)
Because you already know what the user complained about (or what you intended when rewriting), verify with a fresh isolated subagent:
1. Run:
   ```powershell
   node "$skillDir/scripts/writer.mjs" blind init --frames <dir_with_screenshots> --lang ru --out <out_dir>
   ```
   This copies the images under neutral names (`01.png`, `02.png`…) and writes `prompt.md`.
2. Launch `invoke_subagent` (`TypeName: "self"`, `Role: "Blind Game Copy Tester"`) with ONLY the absolute path to `prompt.md`, instructing it to inspect the numbered PNGs via `read_file`, write `answers.json`, and NOT read any project docs or chat context.
3. Run:
   ```powershell
   node "$skillDir/scripts/writer.mjs" blind check --dir <out_dir>
   ```
4. Every line the blind tester marks **confusing**, **AI-sounding**, or **redundant** becomes a top-priority finding.

## Step 5: Report Format
Always present findings using `templates/audit-report.md`:
- Group by screen (or rank by player impact: **Blockers / Confusing Logic → AI-Slop & UI-Format → Polish**).
- Mark every item **`Copy`** or **`Copy+UI`** explicitly so the user knows what is a 1-line string swap vs a layout tweak.
- Give **1 concrete recommended replacement** (plus 1 alternate only when taste/naming is an owner call).
