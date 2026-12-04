# UI Microcopy & Screen-Logic Guide

Game UI copy is **functional navigation**, not prose. Every word competes with thumb space, icons, animations, and a 1–2 second scan budget on a phone screen.

## 1. The 4-Question Screen-Logic Check
Before rewriting any label on a screen, look at the **entire screen** and answer:
1. **Where am I?** (1 clear anchor — never two colliding location names like `Ясеневка` AND `Маяк · Пепельная опушка` on a result card.)
2. **What just happened / what is my state?** (Verdict, HP, timer, coins — shown via icons + numbers, zero prose bloat.)
3. **Why is something locked or highlighted?** (Concrete progression condition, never an unexplained lore command.)
4. **What is the one thing I should tap next?** (One unmistakable CTA, clean label, zero parentheses.)

If two labels on the same screen try to answer the same question (e.g. mentor repeating a choice card, or three different badges repeating «маяк»), **delete one of them** instead of rewording both.

---

## 2. Rules & Budgets by UI Slot

| Slot | Target Length | Format Rule | Bad (AI / Dev) | Good (Game-Native) |
|---|---|---|---|---|
| **HUD bar / counter** | Numbers/timer only (`0` words) | Icon carries the meaning; bar carries only `132 / 132`, `2:26`, `15` | `💧 масла на 2:26` | `💧 2:26` |
| **Primary CTA** | 1–2 words (≤ 14 chars) | Action verb or crisp destination, ALL CAPS or Title Case consistently | `ОТКРЫТЬ СУМКУ ДЛЯ ЗАКАЛКИ` | `В ПОХОД`, `ЗАКАЛИТЬ`, `ДОМОЙ` |
| **CTA subtitle** | 1–3 words (≤ 22 chars) | Plain stage/zone name; **no parentheses**, no redundant prepositions | `к маяку (Пепельная опушка)` | `Пепельная опушка` or `Этап 1 · Опушка` |
| **Lock badge** | 2–3 words (≤ 20 chars) | Progression milestone, Title Case or sentence case; **never lowercase imperative lore** | `🔒 зажги маяк` | `🔒 После 1-го похода`, `🔒 Ур. 2` |
| **Upgrade preview** | Visual delta (0 prose words) | Show before→after stats (`❤️ 119 → 131  ⚔️ 11 → 12`) or `Ур. 1 → 2` | `закалка 1: +10% здоровья и урона` | `❤️ 119 → 131  ⚔️ 11 → 12` |
| **Result status pill** | 2–3 words (≤ 22 chars) | State the outcome once; **no redundant tail** | `Добыча уцелела, она твоя` | `Добыча уцелела` |
| **Result gear summary** | 1 pill or icon row | Count pill (`Надето трофеев: 2`) OR icon row — never a vertical text dump (`клинок / шлем`) | Pill + text list of slots | `Надето трофеев: 2` |
| **Objective / chapter pill** | 2–5 words (≤ 30 chars) | Never start with `Твоя цель —`; show chapter/zone or concrete action, or omit if CTA covers it | `Твоя цель — зажечь первый маяк над лесом` | `Глава 1 · Пепельная опушка` |
| **Choice / fork card** | Title: 2–3 words; Body: ≤ 10 words | Scannable trade-off (risk vs reward), zero bureaucratic clauses; icons for stats (`❤️`, `🪙`) | `Там либо засада, либо безопасный ночлег, где ты восстановишь здоровье.` | `Шанс передохнуть (❤️) или нарваться на засаду` |
| **Tag / chip pair** | 1 word each | Matching parts of speech & consistent casing across sibling chips | `спокойно` / `риск` | `Безопасно` / `Опасно` |
| **Toast** | 2–5 words (≤ 32 chars) | Past tense or crisp refusal + path to fix; never repeat an animation | `Монеты успешно добавлены в ваш инвентарь` | (No toast — fly coins to counter) / `Не хватает монет` |
| **Empty / error state** | 3–8 words | Clear state + next step, zero blame | `В данном слоте отсутствуют предметы` | `Пусто` (in slot) / `Найди трофей в походе` (in tooltip) |

---

## 3. Copy vs `Copy+UI` Classification
When auditing a game, **do not pretend text alone can fix a broken UI representation**. Always tag each finding:
- **`Copy`**: changing the string solves the problem completely (`Добыча уцелела, она твоя` → `Добыча уцелела`; `масла на 2:26` → `2:26`).
- **`Copy+UI`**: the UI structure itself creates the slop:
  - Dev-dump formula under an upgrade button (`закалка 1: +10% здоровья и урона`) → replace text label with a stat-delta row (`❤️ 119 → 131  ⚔️ 11 → 12`).
  - Equipped-item text list under `Надето трофеев: 2` → remove the list widget or convert to compact icon thumbnails.
  - Redundant banner (`Твоя цель — ...`) duplicating the CTA or hub purpose → remove the banner pill altogether.
  - Mentor dialogue box duplicating a choice card on a fork screen → hide mentor on routine forks, or reserve mentor slot for 1-line flavor only.

---

## 4. Numbers, Plurals & Variables (Localization-Safe)
- **Russian 3-form plurals:** never write `15 монет(ы)` or `{0} трофеев` when `{0}` can be `1` or `2`. Either use proper pluralization rules (`1 трофей / 2 трофея / 5 трофеев`) or **plural-free game formatting** (`Трофеи: 2`, `×3`, `3 / 6`, `🪙 15`).
- **Stat arrows & inline icons:** prefer `+10% ⚔️` or `⚔️ 11 → 12` over `увеличивает показатель урона на 10 процентов`.
- **Never ship math operators in prose:** replace `≥ редкий` with `Редкий и выше`, `×0.7 сила тварей` with `Твари слабее ↓`.
- **Portrait phone wrapping:** keep button labels to 1 line, card descriptions to ≤ 3 lines, and mentor bubbles to ≤ 2–3 lines (~70–90 chars max).
