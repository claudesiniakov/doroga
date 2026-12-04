# <System name>

> Copy this file per system. A spec is ready only when tuning knobs, edge cases and telemetry are filled in.

## Purpose
- Pillar served: **<pillar name>** — how: <one line>
- Player verb: <what the player does>
- Precedent: <shipped game that does this, what we take, source> (`design comps --pattern …`)

## Rules
1. <exact rule with numbers in [brackets] until approved>
2. <>

## States and transitions
| State | Enters when | Leaves when | Player sees/hears |
|---|---|---|---|
| <> | <> | <> | <> |

## Feedback
- Input → response: <what moves, what sounds, within how many ms>
- Success / failure readability: <>

## Edge cases and failure states
- <what if the player has 0 of X / disconnects / spams / skips the tutorial / is overleveled>

## Interactions with other systems
- <system> — <shared resource / order of updates / conflict>

## Tuning knobs
| Knob | Default | Range | Effect | Where it lives (data table) |
|---|---|---|---|---|
| <> | [ ] | [ – ] | <> | <res://data/… / config> |

## Telemetry and success KPI
- Events: `<event>` {props} — when
- KPI: <metric> target [ ] — measured by `design telemetry`
- Kill/rework if: <>

## Open questions
- <>
