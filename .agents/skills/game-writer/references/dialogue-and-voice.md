# Dialogue, Character Voice & Natural Speech

Good game dialogue is **spoken aloud in a moment**, not read off a spec sheet. Even a 6-word mentor bubble makes the difference between a living game and an AI prototype.

## 1. The Read-Aloud Test («Кто так говорит?!»)
Before approving ANY character line, read it aloud at natural speed and check:
1. **Word order:** Does it follow natural spoken Russian/English rhythm (given → new), or awkward inverted directive order?
   - Fail: `Добычу теперь неси сюда.` (awkward inversion + robotic command)
   - Pass: `Возвращайся сюда с добычей — у костра безопасно.` / `Всё, что найдёшь в лесу, тащи к огню.`
2. **Who wants what right now?** Real people speak from **need, relief, worry, pride, or curiosity** — never from a tutorial checklist.
   - Fail: `Монет хватит на первую закалку` (checklist counter + passive future + missing object)
   - Pass: `Монет хватает на закалку оружия!`
3. **Is the line doing the UI's job?** If the card or button already states the rule, the character must NOT repeat it.
   - Fail: Mentor repeats `Если дом пуст, там можно передохнуть. Но внутри могут быть твари` right above a card saying the exact same thing.
   - Pass: Mentor adds a 4-word human beat (`Старый дом… Рискнёшь заглянуть?`) or stays silent.
4. **Does the speaker's pronoun match reality?** Don't make a mentor who stayed by the campfire say `мы принесли домой` unless they truly came along or share the village's fate naturally.

---

## 2. Building a Character Voice (So Everyone Doesn't Sound Like ChatGPT)
Every speaking character needs a compact **Voice Card** (4 traits max):
- **Stance toward the player:** older comrade / nervous scout / grumpy smith / wry merchant (never "neutral helpful assistant").
- **Sentence rhythm:** short clipped bursts, warm steady clauses, or hesitant pauses (`…`).
- **Lexicon:** 3–5 concrete everyday words they actually use (smith talks about *сталь, кромка, жар*; camp keeper talks about *огонь, дрова, передышка, темнота*).
- **Register:** strict `ты` OR strict `вы` — never flip mid-game.

### Example: Rewriting the Same Beat for 3 Different Voices
Beat: *Player has enough coins to upgrade their blade.*
- **AI default (slop):** `Монет хватит на первую закалку`
- **Warm camp keeper:** `Монет хватает на закалку оружия!` / `Хватает монет — давай закалим клинок.`
- **Grumpy blacksmith:** `Монеты есть? Тащи клинок, подправлю лезвие.`
- **Wry companion:** `Наскрёб монет? Самое время закалить клинок, пока цел.`

Notice none of them say `первую`, none say `Нажми «Закалить», и урон вырастет`, and every one names the **real physical thing** (оружие / клинок / лезвие).

---

## 3. Mentor & Tutorial Lines Without Feeling Robotic
- **Formula (flexible, not rigid!):** `[human reaction or reason]` → `[one concrete action on a visible object]`.
- **Vary sentence shapes across consecutive steps:**
  - Step 1 (excitement + action): `Монет хватает на закалку оружия!`
  - Step 2 (worry / stake): `Темнеет… Без крепкого клинка далеко не уйдёшь.`
  - Step 3 (reaction to result): `Другое дело! Теперь лезвие держит удар.`
- **Never repeat the `«Сделай X, и Y»` structure** more than once in a whole session.
- **Never explain a button in «ёлочках»** (`Открой «Сумку»: там можно…`). Just motivate opening it (`Загляни в сумку — пора закалить клинок.`).
- **Never teach a mechanic before the player needs it.** Explain oil when oil ticks low; explain retreat when loot is at risk.

---

## 4. Cutscenes, Intros & Barks
- **Intros (first 30 seconds):**
  - Open on **a person and a concrete stake**, never a disembodied narrator lecturing about `Тьма накрыла землю`.
  - Max 1–2 short sentences per tap (≤ 14 words). One breath per bubble.
  - Never glue two unrelated jobs into a stiff couplet (`Это наш новый дом — Очаг. Добычу теперь неси сюда.`). Either give the arrival its own breath (`Вот и наш Очаг. Наконец-то свой огонь…`) and introduce the loop naturally (`Тащи сюда добычу из походов — здесь всё уцелеет.`), or combine them with natural human flow.
- **Barks (overhead floating text):** 2–6 words, zero tutorial rules, pure character pulse (`Холодает…`, `Еле унёс ноги.`, `Хороший удар!`).
- **Reaction banks (win / return / defeat / near-death):**
  - Write **5–10 variants per outcome** so the player doesn't read `Смотри, сколько добра мы принесли домой!` twenty times in a row.
  - **Defeat lines comfort or redirect — never scold.** (`Твари прижали… Отдохни у огня, в следующий раз прорвёмся.`)

---

## 5. Anti-Overcorrection Guardrail (Avoiding "Loud Slop")
When models try to fix robotic text, they frequently swing into **Stage-2 AI Slop**:
1. **Exclamation spam (`!` on every line):** Keep `!` to ~20–55% of spoken lines. Calm statements, dry observations, and pauses (`…`) make the few `!` moments actually land.
2. **Pseudo-folklore / theatrical cheese:** Avoid `Ой, путник!`, `Внемли!`, `Грядёт великая битва!`, `Храбрый герой!` unless the game is explicitly parody.
3. **Forced quips on every line:** One subtle character beat every 3–4 lines feels authentic; a Marvel quip on every button feels exhausting.

---

## 6. Russian & English Specifics
- **Russian:**
  - Prefer live verbs (`передохнуть`, `подлататься`, `прорваться`, `тащи`, `держит удар`) over verbal nouns and calques (`восстановить здоровье`, `безопасный ночлег`, `осуществить закалку`, `получить доступ`).
  - Use `ё` consistently (`ещё`, `вернёшься`, `уцелеёт` → `уцелеет`, `моё`).
  - Use typographic `«ёлочки»`, em-dash `—` with spaces, and single ellipsis `…`.
  - No untranslated English words inside Russian lines (except universal abbreviations `HP`, `XP`, `DPS`, `FPS` if the project uses them).
- **English:**
  - Prefer concrete Anglo-Saxon verbs (`temper`, `haul`, `catch your breath`, `push through`) over Latinate corporate filler (`utilize`, `acquire`, `restore vitality`, `successfully completed`).
  - Contractions (`you've`, `don't`, `it's`) make characters sound human; avoid contractions only for deliberately formal/ancient speakers.
