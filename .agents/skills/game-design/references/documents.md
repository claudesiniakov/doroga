# Design documents that people actually read

Read this when: starting a project's design docs (`design init`), writing a pitch or a system spec, or the
existing docs are a 70-page wall nobody reads.

Contents: 1 The ladder · 2 One-page designs · 3 System spec · 4 Decision log · 5 Living GDD rules · 6 Placeholders

## 1. The ladder (Rogers, *Level Up!*; modern practice)
pitch (1 paragraph) → one-sheet / one-pager → ten-pager → living GDD (a wiki of one-pagers + tuning sheets +
decision log). Grow a level only when the current one can no longer answer the questions the team is asking.

## 2. One-page designs (Stone Librande, GDC 2010)
- One page per system, diagram-heavy, printed and posted on the wall (examples: Spore, Diablo III, The Simpsons),
  vs a 72-page Grim Fandango document. "The goal of design is to efficiently communicate ideas."
- The game one-pager (templates/docs/*/one-pager.md): one line · hook + anchor · core fantasy · 3–5 pillars with an
  idea each rejects · MDA aesthetics + audience motivations · loops table · comparable games *with numbers and
  sources* · platform/session/business model · risks + kill criteria · out of scope.
- https://www.gamedeveloper.com/design/-the-goal-of-design-is-to-efficiently-communicate-ideas-

## 3. System spec (templates/docs/*/system-spec.md)
Purpose & pillar · player verb · precedent · rules with exact numbers · states & transitions · feedback ·
edge cases & failure states · interactions · **tuning knobs** (default, range, where the number lives) ·
**telemetry events + KPI** · open questions. A spec without knobs, edge cases and telemetry is not ready
(`design lint` flags it).

## 4. Decision log
Date · decision · why (evidence) · owner · alternatives rejected · cost of reversal. The owner's words verbatim.
Newest on top. It stops the team re-arguing settled questions and shows *why* when someone wants to change it.

## 5. Living GDD rules
- The doc describes the game as it is *and* the intended next state; mark which is which.
- Numbers live in data tables / tuning sheets (the source of truth); the doc shows shapes and targets and links to
  the table. Docs that copy numbers drift — `design lint` reports the same parameter with different numbers.
- Each system doc names the pillar it serves (linted).
- Short docs, many links; diagrams beat paragraphs; one term per concept.

## 6. Placeholders
When the project rule is "the owner approves balance numbers", every unapproved number is written in
`[brackets]` — `design lint` inventories them so the owner sees what is waiting. The skill proposes the *shape*
(curve family, ratios, targets) and a diagnosis; it never silently fills a final number.
