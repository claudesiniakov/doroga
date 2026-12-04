# Writing for players: who speaks, how a line is built, what makes it alive and clear

Tags: [V] verified source · [E] estimate · [GF] observable game fact · [I] inference. Measured evidence from the
8-game study (2026-11-13) is tagged by how it was seen: [L] live run on an emulator, [Vd] gameplay video, [S] static
data/code; "k/n" counts only the games with evidence. Games: PoK Path of Kings · TS Township · GS Gardenscapes ·
KR Kingdom Rush · KS Kingshot · BB Backpack Brawl · LA Last Asylum: Plague · IC Idle Cult (numbers:
`data/reference-games/*.json`; their first 30 minutes side by side: references/ftue-timelines.md).

Why this file was rewritten. v0.3 fixed the "telegraph" style («Донёс — всё твоё. К огню — тратить»), and its own
"good" column taught the replacement: «Нажми «Вспышку», и твари замрут», «Держи кнопку, и Странник вернётся…». The
next build used that shape in 10 of 26 lines, passed every check, and the owner said the texts are «неживые, как
робот» and «непонятно, о чём». The 8 games show why: their lines come from a person who wants something, they give
the reason or the feeling first, they name one thing you can see, and they sound like speech. The rules below are
measured; the checks in §9 are calibrated so that ≥ 95 % of the reference lines pass and our defects fail.

Contents: 1 Who speaks · 2 Address · 3 Building an instruction · 4 Terms · 5 Length · 6 Punctuation · 7 Feeling and
humour · 8 Failure, tasks, numbers · 9 How it is checked (calibration) · 10 Robotic vs alive · 11 Unclear vs clear ·
12 Voices · 13 Russian specifics

## 1. Who speaks

| Rule | Evidence |
|---|---|
| **A face teaches.** Every teaching line has a named speaker with a portrait or a body in the world; a faceless line is allowed only as a small system bubble sitting on the object it talks about (tail or hand on it). | A character teaches 6/8 (PoK, TS, GS, KS, LA, IC); a system voice 2/8, both pure-tactics games (KR tower defense, BB auto-battler) [S+L/Vd]. TS: 80 % of steps with a portrait; even its arrow hints are spoken by the mentor [L]. |
| **Casual: one mentor. Story: 3–6 people.** Characters in session 1: median 2 (0 / 1 / 1 / 1 / 3 / 3–4 / 6 / 6+). | SYNTHESIS §C. |
| **Each new system is introduced by its owner or by the person who needs it**, ≤ ≈2.5 s after the event that unlocks it and ≤ 1 s before its pointer. | 6/6 character games: TS's pilot and station master introduce their own systems; IC's beast hosts the merge mode; KS and LA: the character who needs it states the need, the camera moves to the target, the hand comes 0.39–0.6 s later [Vd]. |
| **The narrator is a time-skip card, not the storyteller.** ≤ 2 narrator lines in the first session, one sentence each. | 7/8: KS has 2 one-sentence cards at a time skip; LA has no narrator (the hero and his companion carry everything). IC's 7 narrator subtitles live inside a 130 s video intro, the outlier. |
| **The hand carries no text.** A character says the line that motivates the tap; the hand only shows where. | LA: 0 text on 34/34 hand steps [Vd]; TS drops the gesture verb from the ru line because the hand shows it [S]. |
| **The player's own character may plan aloud** in the «мы»-cohortative («Очистим…», «Восстановим…»): the player carries out their avatar's intention, not the UI's. | LA's hero [S]; IC's leader thinks aloud in the city [Vd]. |

## 2. Address

- **«вы» to the player** 6/8 (TS, GS, KR, KS, LA NPCs, BB); a mentor may say «ты» in character (PoK's skull). One form
  per speaker and one for the system UI. **Switching ты↔вы to the same listener is a defect** seen in PoK, BB, LA and
  IC — only 4/8 avoid it — so `design copy` warns (`address_mix`) instead of failing.
- **A role vocative instead of a typed name** 5/8: «генерал» (KR), «губернатор» (KS), «Доктор» (LA), «мэр» (TS),
  «милорд» (IC). The role is said as a vocative or as a plea, never as a label: LA's companion turns the role into a
  plea (≈ "you are our last hope!"), while «Ты Странник.» is a label (`class_label`).
- **Never the player's hero in the third person inside a line that says «ты»/«вы» or gives an order.**
  «Зажми «Вернуться», и Странник пойдёт к огню» splits the voice: who is the Wanderer, if «ты» is me?
  (`hero_third_person`; the role vocative «Капитан, …» and the predicate «вы — тот самый доктор» pass.)
- **«давайте»/«мы» for shared goals and problems** 5/8 (TS, GS, KR briefings, KS, LA). TS's most frequent tutorial
  imperative is «давайте» (195 keys); problems are *ours* («нам не хватает рабочих рук»).
- **The name** is asked inside the story, after the first action (TS at 519 s; BB right after the first build), and
  used at once; lines that can play before it is known have a no-name variant (GS's conditional fragment).

## 3. Building an instruction

The reference formula (SYNTHESIS §D): **a reason or a feeling → one action → one visible object, named as it looks →
(the result)**, said by a face.

1. **The reason comes with the order** 7/8: in the same line («…, чтобы …») or in a need line ≤ 5 s before the
   pointer. Reason first 4/8 (TS, KS, LA, IC); action + «чтобы» 4/8 (GS — 72 % of its board hints, BB, PoK, KR tips).
   TS's shape, paraphrased: "while the wheat grows, let's feed the cows!", "the cows are hungry — feed them!". KR's
   balloons name only the place («Строить здесь!»): the exception, because its waves wait for the player.
2. **One action on one visible object, named as it looks on screen** (TS: the cowshed, "the build menu" — described,
   not branded). The object is on screen when the line teaches it (`term_not_shown`, `no_object`).
3. **Ask for the action; do not explain the button.** No reference line explains a control in UI words («Нажми «X»,
   и Y произойдёт», «Открой «X»: там можно …»): 0 of 4 374 calibration lines (`explains_button`). KS: the story line
   gives the goal and the stake, the tip names the tap, and they never repeat each other.
4. **Announce the result before the next action.** TS and GS open the next step with it (≈ "Done! Now collect the
   milk", "the harvest is ripe! let's gather it"), so every step ends on something visible. Praise opens the next
   step; it is not a line of its own.
5. **Vary repetition.** TS's three identical taps get three different lines (speed it up → the second one too → and
   finally the last one); GS's A/B rewrite shortened 68 % of its hints by ≈1.3 words and kept every reason.
6. **A new element in 2–3 bubbles: try → rule → edge case** (GS), or **joke/image first, then action + reward** (PoK's
   two-beat feature intros). One concept per line.
7. **«Сделай X, и Y» is not a formula.** It is 0.5 % of the references' first-session lines (3/611) and 38 % of ours
   (10/26). One such line is fine; a script built of them is the robot (`and_result`, `template_share`).

## 4. Terms

- **Marked on first use** 8/8 (colour 6, CAPS 3, capital initial 2, inline icon 2) and **explained in the same line**
  8/8. Two channels are best: GS moved its board hints from colour to CAPS in 96 % so the highlight survives any font.
- **Function before name** (TS: what the train brings is said right after the station master's hello, before the
  first arrow); **an image before the term** (PoK: "chests are surprises… with loot inside"); **a capitalised noun +
  its function, then a second character restates it as a rule** (LA: "the more stars, the faster the town grows!");
  **«— это» definition + the HUD icon inline** (BB).
- **A term arrives with the event that needs it**, never in an up-front explanation (TS; KR's armour tip comes with the
  first armoured wave).
- **One name per thing; no two near-identical names.** «сума» (run loot) and «Сумка» (inventory) taught 40 s apart is a
  trap no reference sets (`confusable_terms`); LA's one slip of this kind (one role named two ways) is flagged in its
  own study.
- **A term is never used before it is taught** (`term_before_taught`, `term_untaught`, glossary from teach.json
  `mechanics[].terms`).
- **No Latin-script names inside Russian lines** (D9): BB shipped «рядом с tusk», PoK «Доберитесь до Frostwood Rise»;
  both are flagged as defects in their studies (`latin_in_ru`; brand names pass with `--latin-ok`).
- **No maths where a player expects words** (our fork cards «≥ редкий», «×0.7 сила тварей»): PoK shows ↑/↓ per stat
  row with plain stat names (`math_sign`). Stats stay numbers with units («+20 % урона», «2:14»).

## 5. Length (ru words, tags stripped)

| Kind | Median | p90 | Max | Evidence |
|---|---|---|---|---|
| Instruction / coach line | **7** (2.5–11 per game) | 11–18 | ≤ 15 (6/8; LA 19, IC 24) | PoK 7/12, TS 6/12, GS 7.5/13, KR 2.5/10, KS ≤ 11, BB 5/9 (shipped ru, [Vd]), LA 9/19, IC 7/24 |
| Story / dialogue line | **13** (7–35) | ≤ 20 | ≤ 30; longer only on a skippable card ≤ 52 words | GS 13/20/28, KS 7/11/19, LA 9/14/19 |
| Bark (over a head) | 3–6 | 10 | 14; ≤ 50 chars preferred, ≤ 70 hard | GS: 99 % ≤ 70 chars |
| Toast | 2–5, past tense | | | one at a time, 2–5 s (IC, BB, LA) |
| Button | 1 word (+ «!» in KR) | | 2 | TS, GS, PoK, KR |
| Task name | 2 (verb + object) | 4 | 10 | TS, GS, IC (§8) |
| Push | 5–7 | 9–10 | 15 | TS, GS, IC |

One sentence per bubble is the norm for instructions (TS FTUE median 1); two short sentences when the first is the
reason or the result. Short is not telegraph: a short line still has a verb and a person.

## 6. Punctuation

| | «!» | «?» | «…» | Notes |
|---|---|---|---|---|
| Instruction lines | 10–89 % (BB 10, IC 17, KR 35, LA 33–44, KS 45, TS 49, GS 52–89, PoK 58) | ≤ 5 % in 5/8 | ≤ 5 % in 5/8 | one «!» at most; instructions never ask (`question_instruction`) and never trail off |
| Story lines | 38–72 % | 10–23 % | 13–42 % | «…» is a voice marker (IC's beast 88 %, PoK's wizard 69 %) |
| Everywhere | | | | 0 emoji in tutorial and dialogue 8/8 (push only); «!!», «?!» ≤ 1 %; no-break space before «—» (TS, GS); one style of ellipsis per game |

**Feeling is measurable.** The share of first-session lines with «!», «?», «…», an interjection, praise or a greeting
is 13.5 % (BB, a pure system voice) to 83 % (GS), median ≈ 58 %. Ours: 4 % (1 of 26). Under 10 % the script is flat
(`flat_voice`).

## 7. Feeling and humour (how the references stay alive)

- **A quirk per line, not a joke per line.** GS's butler: pride, invented traditions, a bad memory; 21 % of his barks
  in the first person. PoK's skull jokes first and gives the rule second. KS pairs a cowardly servant with a proud
  prince. IC uses deadpan office words for horror (unions, filing, infrastructure), so a dark theme stays light.
- **Setup → pause → punchline** with «…» in the middle (GS's "a confident win… on the last move" shape; PoK's
  "weapons really help… fists aren't legendary").
- **Interjection openers** («Ох», «Ух», «Уф», «Эх», «Брр»): 5–7 % of GS's story lines and barks, 5 % of LA's lines; KS's
  servant lives on them. **Never in instructions** (GS: 0 interjections in 554 board hints).
- **A straight man.** GS's frog answers «Ква!»; IC's leader asks (34 % of his lines are questions) so that the others
  answer and joke: exposition as an answer, not a lecture.
- **A reaction bank keyed by outcome** (GS: near loss, loss, win, last-move win, streak, paid win; ≥ 10 lines each):
  the mentor reacts to what just happened and does not repeat within a session.
- **Relief inside a dark tone, about once per chapter** (LA: a tired joke after carrying heavy crates). Our setting is
  dark; LA is the model: stakes in the first minute, a person at risk, then one light line.
- **Stakes come with a person.** LA's first line is the hero's fear; KS starts with a chase and a cry to hurry at 2 s.
  Our prologue's «Землю накрыла Тьма» has no person and nothing felt.

## 8. Failure, tasks, numbers

- **Failure lines comfort or redirect, never blame** 4/4 with evidence: GS comforts (≈ "you counted everything right,
  just bad luck"), KS turns the first defeat into the next goal (retreat → recruit), LA lets the hero fail honestly
  (≈ "his wounds are too deep… I'm sorry"), PoK's raid death is a 3 s card with no setback. A scripted loss is fine
  only when it costs nothing and pays the same (BB's tutorial run, [Vd]).
- **Task names: verb + object, 2–4 words, one grammatical form across the list** (TS, GS, IC); LA mixes imperative and
  infinitive — flagged as its flaw.
- **Plural-safe numbers**: a 3-form plural or a plural-free form («×3», «3/6»); PoK's «{0} участников» and KR's
  «жизни(ей)» are the counter-examples.

## 9. How it is checked

`design copy` runs three layers on every player-facing text: style (lib/copy.mjs), voice (lib/voice.mjs) and the
script as a whole (lib/script.mjs). `--script <file>` gives the first session as played — lines in order with
`speaker`, `kind`, `on_screen`, `teaches` (the device-study format, references/device-study.md §5); `--teach` adds the
glossary (`mechanics[].terms`) and the hero's names (`hero`); `--hero` and `--latin-ok` work without a teach map.

**Calibration** (evals/copy-calibration/calibrate.mjs → calibration.json, 2026-11-13): the line detectors run on the
611 first-session lines of the 8 games (`study\texts\ftue_ru.tsv`) and on a sample of 3 763 tutorial/story lines of
the same games' text corpora (tutorial and story key classes); the script detectors run on each game's first session.

| Check | Level | Rule | References pass (FTUE / corpus) | Ours (research `ours\bugs.md`) |
|---|---|---|---|---|
| `explains_button` | FAIL | a «label» explained (", и …", ": там …", " — …") instead of one action asked | 100 % / 100 % | 5 lines: B44, B46, B47, B51, B52 |
| `and_result` | FAIL | an order (or «Вернёшься…») + «, и» + a result | 99.5 % / 99.6 % | B39, B45, B50, B59 |
| `template_share` | FAIL | > 15 % of a script is «X, и Y» (orders or statements) | 8/8 games ≤ 3.4 % | 38 % (10/26), lists B58, B61 too: B65 |
| `flat_voice` | FAIL | < 10 % of lines carry any feeling | 8/8 games ≥ 13.5 % | 4 %: B65 |
| `shout` | WARN > 70 %, FAIL > 85 % | lines with «!» | 8/8 games 15-67 % (BB 15, IC 16, KR 33, KS 38, PoK 41, LA 43, TS 49, GS 67) | Wanderer rewrite 1: 92 % - an exclamation on every line |
| `mentor_rule` | FAIL | a character line with no person, feeling, reason or order | 98.2 % / 97.3 % | B62 |
| `hero_third_person` | FAIL | the hero by name/class in the 3rd person inside a ты/вы line | 99.7 % / 99.9 % | B46, B66 |
| `cold_intro` | FAIL | «Я Имя, должность.» with no greeting or feeling | 100 % / 99.97 % | B41 |
| `class_label` | FAIL | «Ты Имя.» | 100 % / 100 % | B40 |
| `question_instruction` | FAIL | a system or instruction line that asks | 100 % / 100 % | B55 |
| `narrator` | FAIL | > 2 narrator lines, or narrator lines of 2+ sentences | 7/8 games (IC's video intro) | 5 lines: B37, B38, B61, B66 |
| `confusable_terms` | FAIL | two terms whose stems differ by 1–2 trailing letters | 8/8 games none | «Сумка»/«сума»: B51, B66 |
| `term_before_taught` · `term_untaught` | FAIL | a glossary term used before / without its lesson | by construction (D5 8/8) | «Тьма», «Фонарь», «добыча», «застава»: B37, B38, B43, B57 |
| `term_not_shown` | FAIL | the line that teaches a term does not show its object (`on_screen`) | by construction (TS, D4) | «сума» B45, «Очаг» B63, «Фонарь» B42 |
| `no_object` | FAIL | an instruction names nothing on screen | by construction | B55 |
| `latin_in_ru` | FAIL | Latin-script words in a Russian line | 97.9 % / 98.9 % (the rest: PoK and BB defects, brand names) | — |
| `math_sign` | FAIL «≥ ≤ ≠», WARN «×N слово слово» | maths instead of words | 100 % / 100 % | B54 |
| `faceless` | WARN | < 50 % of teaching lines with a face (6/8 is not consensus) | KR, KS, BB warn | 11 %: B78, B66 |
| `echo` | WARN | a line repeats ≥ 2 content words of one of the 2 lines before | 1–6 per reference game | 8 of 26: B40, B42, B49, B53 |
| `address_mix` | WARN | a speaker says ты and вы to the player | references warn too (a defect in 4/8) | — |
| `no_benefit` | WARN | an order with no reason, need or result in it or the 2 lines before | 0–4 per reference game | — |
| `noun_twice` · `noun_loop` | WARN | the same word twice in a short line / in ≥ 30 % of lines | | B42, B45 |
| `telegraph` (v2), `dash_infinitive`, `dot_prose`, `instruction_verb`, `caps`, `placeholder` (FAIL with `--release`), `repeat` | v0.3 | §13 | telegraph 99.4 % / 99.1 % (v1 92.6 %) | B36, B64 |

Our 31 text rows (B36–B66): **26 fail a check, 2 warn (B49, B53), 3 need the blind read** — a line that contradicts its
picture (B39's «едва тлеет» over a bright pillar), a tail on the wrong card (B43), an ambiguous pronoun (B58), zeros of
things never introduced (B48), «по душе» with no criterion (B56), floating world words (B60). On the real project
(`design copy --path <game> --hero "Странник,герой"`) the old result was WARN (1 placeholder); now FAIL on 10 checks.

**The telegraph fix — evidence that v1 was wrong.** v1 failed every line made of ≥ 2 fragments of ≤ 3 words,
including living exclamations: 45 of 611 reference lines (7.4 %), e.g. KS's "Hurry! The rebels are close!" shape. v2
lets short sentences split by «!», «?», «…» (or all with a verb) pass; fragments glued by dashes, colons, middle dots
or verbless full stops still fail. All 55 telegraph lines of build 70da7c6 still fail
(`evals/fixtures/copy-telegraph.json`).

## 10. Robotic vs alive (our lines → how a reference does the same job, paraphrased)

| Our line (B-id) | Why it reads as a robot | How a reference does this job | Direction |
|---|---|---|---|
| «Нажми «Вспышку», и свет Фонаря оглушит тварей рядом.» (B44) | explains a button in UI words; the template; no feeling | KS: a character feels the danger and states the stake, the tip only names the tap. GS: imperative + highlighted object + «чтобы» goal | the mentor, hand on the button: «Они уже рядом! Ослепи их светом Фонаря!» |
| «Я Тихон, хранитель огня этой деревни. Пойдём, покажу тебе дорогу.» (B41) | a business card; no greeting; «Пойдём» from a man who is not on the road | TS's mentor greets and says he is glad, with the world in view; PoK's skull arrives after an event and jokes about it | greet, react to the moment, then one need: «Живой! Я уж думал, Тьма тебя забрала…» |
| «Фонарь горит, пока есть масло. Без масла тебя начнёт жечь Тьма.» (B42) | a faceless rule pointed at a bar; «масло» twice; repeats the prologue | LA ties a stake to the resource through a character at the moment of need (≈ "if the flame dies, the Blight swallows everything here") | a person, when the bar first moves: «Масло тает… Кончится — и Тьма доберётся до нас.» |
| «Зажми «Вернуться», и Странник пойдёт к огню со всей добычей.» (B46) | the template; the hero in the 3rd person inside a «ты» line; taught with no need | PoK's mentor speaks after the event, not before; IC keeps one voice per line set | when the bag is full and HP low: «Сума полная, а ты еле стоишь. Держи «Домой» — донесём всё.» |
| «Солнце не встаёт уже много лет. Землю накрыла Тьма.» (B37) | a stock opener; a faceless narrator; nobody at risk; an abstract capital noun | LA's first line is a person's fear; KS opens on a chase and a cry to hurry | a person and a threat on screen in the first 10 s; the lore waits |
| «Люди увидели свет маяка и пришли к нему.» (B62) | the mentor narrates an arrival that is not shown; no feeling | GS shows the rebuild (4–6 s), then the butler reacts with joy and names the next problem | show the arrival, then react: «Смотри, сколько их! Им нужен дом.» |
| 10 of 26 lines «X, и Y» (B65) | one rhythm for everything | TS gives three identical taps three different lines; the references stay ≤ 3.4 % | at most one template line per screen; mix feeling, a character's question, a result, a joke |
| «Это наша деревня. Здесь добыча превращается в силу.» (B49) | economy jargon instead of a picture | LA's hero states a concrete plan (≈ "let's clear the old chapel and make it an infirmary") | «Вот и наш дом. Принесёшь добычу — выкуем тебе клинок покрепче.» |
| «Оружие стало крепче. Нажми «В поход», маяк ждёт.» (B53) | repeats the last line; the effect is not visible | TS: «Готово!» + the next action on a visible result; PoK shows the bigger number at once | announce the visible change («Урон 12 → 15!»), then the next goal |

## 11. Unclear vs clear

| Our line (B-id) | What is unclear | Reference practice | Direction |
|---|---|---|---|
| «Монеты копятся в суме. Донеси суму до огня, и всё станет твоим.» (B45) | «сума» is never shown; the pointer is on the coin counter; «всё станет твоим» is abstract | TS names one object as it looks, when it is needed; BB: term + «— это» + the HUD icon inline | show the bag first and name it as it looks: «Монеты летят в мешок — вот он, внизу.» |
| «Открой «Сумку»: там можно закалить оружие.» (B51) | «Сумка» vs «сума», 40 s apart | one name per thing (LA flags its own two-names slip) | rename one of them (names are the owner's decision) |
| «Выбери тропу: где опасней, там и добыча богаче.» (B43) | a proverb; no card says "richer loot" in words; «добыча» not taught | GS names the taste the choice is about; PoK's first card has one direction only | the first choice after the player has met a creature; cards say ↑/↓ in words |
| «Ты зажёг заставу. Её огонь долил масла в Фонарь.» (B57) | «застава» never introduced; false agency (the player did nothing) | LA: the player's own tap on the object, answered by light; term + function in one line | let the player light it (one tap), then «Застава горит — масло долито!» |
| «Привал у огня. Выбери одно: что тебе сейчас нужнее?» (B55) | a question in an instruction; no fire on screen | GS and PoK: 0 «?» in instructions; the choice names the taste | «Передохни у костра: выбери одну карту.» with the fire in frame |
| «×1.6 сила тварей», «≥ редкий» (B54) | maths signs where words are expected | PoK: ↑/↓ per row and plain stat names | «Твари сильнее ↑», «Редкий трофей или лучше» |
| «Здесь вырастет Очаг, наш новый дом.» (B63) | «Здесь» over a close-up with no place in frame | LA: the speaker stands in the room he talks about | the place and the speaker in one frame (`term_not_shown` on the teaching line) |

## 12. Voices

| Voice | Who | Shape | In the references |
|---|---|---|---|
| Mentor | a named character with a portrait (bust 40–65 % of the width; box 89–93 % wide at the bottom in portrait games) | 1–2 sentences per tap; wants something; reacts to what just happened; may joke; ≤ 3 lines per block, ≥ 10 s between blocks | TS, GS, PoK (one mentor); KS, LA, IC (3–6 people) |
| System bubble | no face; sits on the object with a tail or a hand | verb + object (+ «чтобы»), ≤ 9 words; «!» only for milestones | KR, BB; KS tips |
| Narrator | the world's voice | ≤ 2 one-sentence cards per session, at a time skip | KS; IC's video intro is the outlier |
| Barks | over heads, non-blocking | 1–6 words, in character, interjections allowed | LA panic beats, KS, GS |
| Toast | system | 2–5 words, past tense, one at a time | IC, BB, LA |

## 13. Russian specifics (kept from v0.3)

- One register for the system text («вы» in 6/8 references); a character may say «ты» in character.
- UI names in «ёлочках» only when they are labels on screen — and then ask for the tap, do not explain it.
- Numbers with units («2 секунды», not «2 с» in prose); CAPS only on buttons or as the highlight of the one object.
- No infinitive orders after a dash («К огню — тратить»): `dash_infinitive`.
- Final-quality text from day one; `[brackets]` only for names awaiting approval, never in a build
  (`design copy --release` FAILs them; a placeholder in a speaker's name plate shows on every panel, B36).
- Never judge your own lines: you read your intent into them. A blind reader does (references/blind-read.md).
