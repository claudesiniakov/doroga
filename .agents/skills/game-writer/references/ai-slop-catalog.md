# AI-Slop & Dev-Speak Catalog for Games

This catalog lists the recurring patterns that make game text feel AI-generated, translated by a robot, or dumped straight out of a developer spreadsheet. Every pattern has an ID (matching `writer lint` where automatable), the telltale signal, why players recoil from it, and concrete **Before → After** fixes in Russian and English.

---

## Group A: UI Microcopy & Screen-Logic Slop

### 1. `over_explain` — Дожёвывание очевидного (Redundant tail)
- **Signal:** A short status or reward message followed by `, она твоя`, `, теперь это твоё`, `— ты можешь её использовать`, `, it is yours`, `, ready to use`.
- **Why it feels like AI:** LLMs hate leaving a fact alone and tack on a reassuring explanation of an already self-evident consequence.
- **Before → After:**
  - `Добыча уцелела, она твоя` → `Добыча уцелела`
  - `Награда получена, теперь она в сумке` → `Награда получена`
  - `Loot survived, it is yours` → `Loot kept`
- **Exception:** Only add a second clause when the consequence is genuinely **surprising or opposite to expectations** (e.g. on defeat: `Поход сорвался, но монеты уцелели`).

### 2. `hud_prose` — Слова внутри иконочной шкалы (Icon-redundant HUD prose)
- **Signal:** Words like `масла на 2:26`, `здоровья: 132/132`, `энергии 5/10`, `oil left: 2:26` sitting inside a bar or counter that already has a dedicated icon.
- **Why it feels like AI:** A real HUD trusts icons + numbers (`❤️ 132 / 132`, `💧 2:26`). Adding prose next to an icon creates visual noise and inconsistent density across bars.
- **Before → After:**
  - `💧 масла на 2:26` → `💧 2:26`
  - `⚡ энергии на 3 боя` → `⚡ 3`
  - `💧 oil for 2:26` → `💧 2:26`

### 3. `dev_dump_ui` — Дебаг-строка вместо игрового UI (Developer schema dump)
- **Signal:** Lowercase `<mechanic> <tier>: <formula>` captions like `закалка 1: +10% здоровья и урона`, `уровень 2: +15% атака, +5% крит`, `temper 1: +10% hp and damage`.
- **Why it feels like AI/dev prototype:** Players don't think in internal upgrade tier tables — they want to see **what gets bigger right now**.
- **Fix type:** **`Copy+UI`** (do not just reword — change the format!).
- **Before → After:**
  - `закалка 1: +10% здоровья и урона` → Show visual stat deltas near the gear/button: `❤️ 119 → 131  ⚔️ 11 → 12` (or a clean badge `Ур. 1 → 2` if stats animate on the hero card above).
  - `upgrade 3: +12% armor` → `🛡️ 25 → 28`

### 4. `meta_objective` — Промпт-формулировка цели («Твоя цель — …»)
- **Signal:** Banners starting with `Твоя цель — ...`, `Ваша задача — ...`, `Цель игрока: ...`, `Your goal is to...`, `Objective: ...`.
- **Why it feels like AI:** Real games don't speak to the player like a quest-prompt rubric. Worse, these banners are often abstract lore filler (`зажечь первый маяк над лесом`) that players don't emotionally understand yet.
- **Before → After:**
  - `Твоя цель — зажечь первый маяк над лесом` → Delete the banner if the main CTA already tells you where to go, OR use a clean chapter/task line without meta-framing: `Глава 1 · Пепельная опушка` / `Пробейся через Пепельную опушку`.
  - `Your goal is to defeat the goblin king` → `Act I · Goblin Keep` or `Slay the Goblin King`

### 5. `paren_cta` — Скобки в кнопках и подзаголовках CTA
- **Signal:** Action buttons or button subtitles containing `(Location Name)` or `(details)`, e.g. `В ПОХОД / к маяку (Пепельная опушка)`, `УЛУЧШИТЬ (ур. 2)`.
- **Why it feels like AI/dev:** Parentheses inside buttons read like auto-interpolated template strings `"{action} ({zone})"`.
- **Before → After:**
  - `В ПОХОД` / `к маяку (Пепельная опушка)` → `В ПОХОД` / `Пепельная опушка`
  - `PLAY (Stage 1)` → `PLAY` / `Stage 1`

### 6. `dot_glue` — Непонятная склейка через точку (`A · B`)
- **Signal:** Two nouns glued by `·` where the relationship between them is unclear (`Маяк · Пепельная опушка`, `Лагерь · Деревня`).
- **Why it feels like AI:** Middle dots work for clean **parallel stats or clear hierarchy** (`Глава 1 · Этап 2`, `❤️ 120 · ⚔️ 15`). Gluing an unexplained objective noun to a biome name makes players ask: *"Is Маяк a mode, a boss, or the place?"*
- **Before → After:**
  - `Маяк · Пепельная опушка` (above a progress track that already ends with a beacon icon) → `Пепельная опушка`
  - Or, if hierarchy matters: `Глава 1 · Пепельная опушка`

### 7. `screen_logic_break` — Оторванная логика экрана (Detached context)
- **Signal:** Multiple unrelated or colliding place/state labels on one screen — e.g. a `Возвращение` result card showing a village pill `Ясеневка` right above `Маяк · Пепельная опушка` above a progress track.
- **Why it breaks player trust:** The player asks *"Why is Ясеневка here? Did I return FROM it or TO it? Where does Очаг fit in?"* Every text element on a screen must belong to one coherent mental model.
- **Fix:** Strip decorative/ambiguous pills; give each slot a strict job (Verdict → Where you reached → What you earned → Next action).

### 8. `lock_imperative` & `unanchored_jargon` — Замок с приказом и необъяснённым лором
- **Signal:** Lock badges using lowercase imperative verbs or unexplained lore words: `🔒 зажги маяк`, `🔒 пробуди очаг`, `🔒 light the beacon`.
- **Why it feels broken:** A lock badge states a **condition**, not a bossy imperative — and if the player hasn't seen or understood what a beacon is, `зажги маяк` reads as gibberish.
- **Before → After:**
  - `🔒 зажги маяк` → `🔒 После 1-го похода` / `🔒 Пройди Пепельную опушку` / `🔒 Ур. 2`
  - `🔒 wake the spire` → `🔒 Clear Stage 1`

### 9. `result_bloat` — Простыня текста на экране итогов
- **Signal:** Result screens enumerating equipped item names as bullet/icon lines beneath a summary pill (`Надето трофеев: 2` followed by `⚔️ клинок`, `⛑️ шлем`).
- **Why it feels amateur:** Result screens have a 1–2 second scan budget. Listing generic item types in prose adds height without delight.
- **Fix type:** **`Copy+UI`** — keep only `Надето трофеев: 2` (or display item icons horizontally with rarity frames and zero text labels).

### 10. `screen_duplication` & `vague_choice_teaser` — Попугайство и дешёвые «страшилки» на экране выбора
- **Signal:** Mentor either repeats the card text word-for-word OR drops cheesy B-movie filler (`Слишком тихо там… Рискнёшь заглянуть?`) instead of teaching the real choice trade-off.
- **Fix:** Split the jobs cleanly:
  - **Card** carries the specific encounter effect (`Шанс подлечиться или нарваться на засаду`).
  - **First-time Fork Mentor** states the real trade-off cleanly (`Выбери путь: тихая тропа безопаснее, опасная даёт больше добычи.`), and on later forks stays silent!

### 10a. `flat_resource_opener` — Корявый заход «Монеты есть, …»
- **Signal:** Mentor starts an upgrade prompt with flat conversational filler (`Монеты есть, загляни к герою`, `Золото есть, купи улучшение`).
- **Why it feels amateur:** Real mobile games frame affordability cleanly and energetically (`Хватает монет на закалку!`, `Пора усилить клинок!`).
- **Before → After:**
  - `Монеты есть, загляни к герою. Пора закалить клинок!` → `Хватает монет на закалку! Открой «Героя» и усиль клинок.`

### 10b. `redundant_gesture_hint` — Лишняя подпись «Крути и приближай»
- **Signal:** Persistent text caption like `Крути и приближай` / `Rotate and zoom` stamped under a 3D character showcase.
- **Fix:** Remove the caption — clean 3D staging speaks for itself without cluttering the showcase.

### 11. `tag_mismatch` — Разнобой частей речи и регистра в чипах
- **Signal:** Peer tags mixing adverb + noun, or lowercase + Title Case: `спокойно` / `риск`; `быстро` / `защита`.
- **Before → After:**
  - `спокойно` / `риск` → `Безопасно` / `Опасно` (or `Тихо` / `Риск` in Title Case, ideally matched parts of speech: `Тихая` / `Опасная` or `Покой` / `Риск`).

---

## Group B: Dialogue, Voice & Narrative AI-Slop

### 12. `stiff_directive` — «Кто так говорит?!» (Stiff inverted directive)
- **Signal:** Unnatural word order + blunt conveyor-belt command: `Добычу теперь неси сюда.`, `Монеты трать здесь.`, `Оружие улучшай тут.`, `Loot now bring here.`
- **Why it feels like AI:** Compressed from a GDD bullet (`"explain that player brings loot to hub"`) without any human cadence, warmth, or breath.
- **Before → After:**
  - `Это наш новый дом — Очаг. Добычу теперь неси сюда.` → `Вот и наш Очаг — здесь темнота не достанет. Тащи сюда всё, что найдёшь в походах.`
  - Alternative (shorter): `Теперь у нас есть Очаг. Возвращайся сюда с добычей — у костра безопасно.`

### 13. `tutorial_ordinal` — Дизайнерский счётчик («на первую закалку»)
- **Signal:** A character counting tutorial milestones (`на первую закалку`, `для первого улучшения`, `твой первый поход`, `your first upgrade`) while omitting the concrete object the player actually cares about.
- **Why it feels like AI:** Characters live in the world, not in a Jira onboarding checklist.
- **Before → After:**
  - `Монет хватит на первую закалку` → `Монет хватает на закалку оружия!`
  - `You have enough coins for your first upgrade` → `Enough coin to temper your blade!`

### 14. `bureaucratic_ru` — Канцелярит и кальки с GPT-английского
- **Signal:** Phrases like `безопасный ночлег, где ты восстановишь здоровье`, `позволяет тебе увеличить`, `данное действие`, `в рамках похода`, `успешно получено`, `получить доступ к`, `осуществить улучшение`, `необходимо выполнить`. In English: `allows you to utilize`, `successfully acquired`, `safe lodging where you will restore health`, `in order to proceed`.
- **Why it feels like AI:** Direct translation of stiff English LLM prose or Russian officialese.
- **Before → After:**
  - `Там либо засада, либо безопасный ночлег, где ты восстановишь здоровье.` → `Засада или привал — можно передохнуть и восстановить ❤️.` (even tighter: `Шанс подлечиться или нарваться на засаду`)
  - `Успешно получено` → `Получено!` (or just fly the icon to the counter with no toast!)
  - `Позволяет увеличить урон на 10%` → `+10% к урону`

### 15. `lore_tutorial_stitch` — Механическая склейка «ярлык лора + приказ»
- **Signal:** Sentence 1 = flat encyclopedia definition (`Это наш новый дом — Очаг.` / `Это кузница.`), Sentence 2 = dry instruction (`Добычу теперь неси сюда.` / `Здесь можно ковать мечи.`).
- **Before → After:**
  - `Это наша деревня. Здесь добыча превращается в силу.` → `Вот мы и дома. Тащи добычу к костру — выкуем клинок покрепче.`

### 16. `false_cheer_we` — Дежурный восторг и фальшивое «мы»
- **Signal:** Over-eager cheerleading for routine/tiny outcomes, or a stay-at-home mentor saying `мы принесли` when the player risked their neck alone (`Смотри, сколько добра мы принесли домой!`).
- **Before → After:**
  - `Смотри, сколько добра мы принесли домой!` (on 15 coins) → `С возвращением! Всё донёс в целости.` (or keep mentor silent on routine runs after run 1).

### 17. `and_result` & `explains_button` — Шаблон робота («Нажми X, и Y»)
- **Signal:** `Нажми «Вспышку», и свет оглушит тварей.` / `Открой «Сумку»: там можно закалить оружие.`
- **Why it feels like AI:** Explains the UI widget instead of giving a human reason + action.
- **Before → After:**
  - `Нажми «Вспышку», и свет оглушит тварей.` → `Они уже рядом! Ослепи их «Вспышкой»!`
  - `Открой «Сумку»: там можно закалить оружие.` → `Монет хватает — загляни в «Сумку» закалить клинок.`

### 18. `cold_intro` & `class_label` — Визитка и ярлык класса
- **Signal:** `Я Тихон, хранитель огня.` / `Ты Странник.` / `I am Tihon, keeper of the flame.`
- **Before → After:**
  - `Я Тихон, хранитель огня.` → `Живой! Я Тихон, держу тут огонь… Думал, Тьма тебя уже забрала.`
  - `Ты Странник.` → Use a vocative or plea: `Странник, без тебя нам не дотянуть до рассвета!`

### 19. `hero_third_person` — Разрыв голоса (герой в 3-м лице в «ты»-реплике)
- **Signal:** `Зажми «Домой», и Странник вернётся к огню.` (Who is Странник if «ты» is the player?)
- **Before → After:** `Зажми «Домой», чтобы вернуться к огню.`

### 20. `purple_lore` — Штампованный нейро-пролог
- **Signal:** `Солнце не встаёт уже много лет. Землю накрыла Тьма.`, `Древнее зло пробудилось…`, `Судьба мира в твоих руках`, `В мире, поглощённом хаосом…`, `Ancient darkness fell upon the realm...`.
- **Why it feels like AI:** Zero concrete person, zero sensory detail, pure fantasy-generator mad-libs.
- **Fix:** Start with **one person, one immediate problem, one sensory image** (`Масла на два шага. До костра не дойти — если только не бросишь груз.`).

### 21. `telegraph_dash` — Рубленый телеграф без глагола
- **Signal:** `Донёс — всё твоё. К огню — тратить.` (verbless dash fragments or infinitive commands after a dash).
- **Fix:** Short ≠ verbless. Write one natural clause with a real verb.

### 22. `shout_spam` & `flat_voice` — Анти-перегиб (все строки с `!` или все плоские)
- **Signal:** > 70% of lines end with `!` (exhausting fake hype) OR < 10% carry any emotion/cadence (deadpan robot).
- **Target band** (calibrated on shipped hits): **15–65%** exclamations, **≥ 15%** lines with genuine feeling/personality (relief, worry, wry humor, warmth).
