# Design audit: <game>

> Build: <commit / APK / date>. How it was checked: <fresh save, cutscenes on, device/window, launch flags>.
> Every ticket must stand on its own: the next agent fixes from it without asking. `design audit check` validates
> the fields. Balance numbers go in [brackets] for the owner to approve.

## Verdict
<one or two lines: how the game holds up for a new player and what to fix first>

## Summary
| ID | Severity | Layer | One line | Fix owner |
|---|---|---|---|---|
| D-01 | blocker | onboarding | <> | godot-tutorial |

Layers: onboarding · flow · feature · motion & time · moment/cutscene · currencies & meta · pacing.
Severity: **blocker** (a new player gets lost, quits, or sees an obvious breakage) · **major** (hurts the
experience or the economy) · **minor**.

## Tickets

### D-01 [blocker] <one line: what is wrong>
Observed: <what the player sees; frame or series `path.png`; `file:line`; a CLI number>
Why: <principle> — precedent: <game: what it does> [V|E|GF] <link>
Should: <target behaviour, concretely: steps, order, timings, who moves where, text [for approval]>
Acceptance: <what must be true and how to check it: `design teach` PASS / frame series of the transition / test / verify>
Fix owner: <game-design | godot-cutscenes | godot-tutorial | godot-mobile-ui | godot-vfx-juice | godot-game-audio | project code>
Owner decision: <no | yes — a question with 2-3 options and a recommendation>

## Keep
- <strengths the fixes must not break>

## Not verified
- <what could not be checked and why; what needs a playtest or a phone>

## Appendix
- Inventory: `audit/inventory.json` · teach map: `audit/teach.json` · screen graph: `audit/flow.json`
- CLI runs (RESULT lines) and the frame sheets looked at: <paths>
