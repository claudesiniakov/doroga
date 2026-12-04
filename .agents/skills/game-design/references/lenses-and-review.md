# Design review: lenses, checklists, questions

Read this when: reviewing a design doc, a feature proposal or someone else's GDD (mode `review`), or before
committing to a big feature. Output a ranked report, not a list of opinions. Reviewing a **build** (play it, every
screen, cutscene and transition) is mode `audit`: audit.md has the procedure and the ticket format; feature cards
and walkthroughs are in feature-review.md. The lenses below still apply inside an audit.

Contents: 1 Lens review procedure · 2 Lenses that pay off most · 3 Sirlin balance questions · 4 Rosewater's lessons
· 5 Anti-pattern sweep · 6 Monetization/compliance sweep · 7 Report format

## 1. Lens review procedure (Schell, *The Art of Game Design*)
1. State the problem in one sentence ("Is the mid-game boring?").
2. Pick 5–8 lenses that fit it (below). Don't run all 100+.
3. Answer every question **in writing**, with evidence (playtest note, sim number, precedent).
4. Every "I don't know" becomes the next prototype or playtest — list them.

## 2. Lenses that pay off most (questions to answer)
- **Essential Experience**: what experience must the player have? What is essential to it? How does the game
  capture it?
- **Surprise / Curiosity**: what will surprise players? What questions does the game put in their mind, and when
  are they answered?
- **Problem Solving**: what problems does the player solve? Are there hidden problems to solve?
- **Elemental Tetrad**: are mechanics, story, aesthetics and technology all serving the same experience?
- **Meaningful Choices**: what choices are there? Are they meaningful? Are there dominant strategies?
- **Triangularity**: is there a safe low-reward option and a risky high-reward one?
- **Skill vs Chance**: is the balance of skill and chance right for the audience?
- **Reward / Punishment**: what rewards and punishments are there, how often, and do they escalate?
- **Simplicity/Complexity**: where is emergent complexity, where is innate (rule) complexity?
- **Feedback**: what does the player need to know at each moment? Do they get it?
- **Economy**: how do players earn, how do they spend, is there anything to spend on?
- **Fairness / Challenge / Flow**: is it fair from each player's view? Is challenge tuned to skill over time?
- **Interest Curve**: hook, peaks, rests, finale; does it match playtesters' drawn curves?
- **Playtesting**: who, where, what questions, what will you change based on the answers?
(Lens selection is from experience [M]; questions paraphrase Schell.)

## 3. Sirlin balance questions (Balancing Multiplayer Games 1–4)
- Is there a **dominant** option with no counter? (worst flaw — `design matrix`)
- Are there **worthless** options? ("Eliminate all the worthless options.")
- Are options **viable** at high skill, not just at low skill?
- Is it **fair**: do equal-skill players with different picks win ~equally?
- Yomi: does the counter have a counter (layer 3)?
- Lame-duck endings: is the outcome decided long before the game ends?
- Treat "unbeatable!" reports sceptically — verify with data.

## 4. Rosewater, "Twenty Years, Twenty Lessons" (GDC 2016) — the ones that catch problems
#1 Fighting human nature is a losing battle · #4 Piggyback on what players already know · #5 Don't confuse
"interesting" with "fun" · #11 If everyone likes it but no one loves it, it will fail · #13 Make the fun part the
correct strategy · #16 Be more afraid of boring players than of challenging them · #17 You don't have to change
much to change everything · #18 Restrictions breed creativity · #19 The audience is good at recognising problems
and bad at solving them (take their *problems*, not their fixes).

## 5. Anti-pattern sweep → anti-patterns.md
Run the list against the design; each hit needs a named fix or an explicit "accepted, because…".

## 6. Monetization / compliance sweep → probability.md §5
Paid randomness: odds disclosed and summing to 100%? Pity / bad-luck protection? Age rules by market? Ads in the
first session? "Pay to skip a wall" that the sim shows was designed as a wall?

## 7. Report format
```
Verdict: <one line>
Top issues (ranked by player impact × cost to fix):
1. <issue> — evidence: <playtest/sim/doc line> — precedent: <game + what they did> — fix: <concrete change>
...
Strengths to keep: <...>
Unknowns → tests: <...>
```
For a build audit use the ticket format of templates/docs/<lang>/audit-report.md (Observed / Why + precedent /
Should / Acceptance / Fix owner / Owner decision) and `design audit check` — audit.md §5.
