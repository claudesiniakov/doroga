# Verification: film, measure, juice-test, lint, audit - what each proves and how to read it

Read this when you are about to say an effect or a juice change is done, when a command's output is unclear,
or when you need to prove a fix (before/after numbers).

## Contents
1. The loop (non-negotiable)
2. `fx film`: the contact sheet and how to read it
3. `fx measure`: the numbers and their gates
4. `fx juice-test`: shake / hitstop / flash on a stand
5. `fx lint` and `fx audit`: static traps
6. Fixtures: proof that the checks catch what they claim
7. What none of this proves

## 1. The loop
```
fx make <recipe> --film            # or edit res://vfx/<name>.vfx.json, then fx make <name>
  -> Read the sheet PNG (look at it - every time)
  -> change one thing, re-make, re-film
fx film <name> --context res://levels/x.tscn --at-node HitPoint   # in the real level, real camera
fx measure <name> [--warm] [--repeat 5 --interval 0.2]            # numbers + gates (windowed)
fx juice-test --preset medium      # after touching shake/hitstop/flash or JuiceConfig
fx lint && fx audit                # before calling the project done
```
Never report an effect as done from the spec alone, and never from numbers alone: the sheet shows
readability, the numbers show safety and cost. Both, every time.

## 2. `fx film`
Records the effect at a fixed fps (`--fixed-fps`, so timing is deterministic: 60 for hit/muzzle/pickup/ui,
30 otherwise) in a windowed Godot, picks 8 frames (one before spawn, spawn, the ramp, **the peak in yellow**,
decay, tail) and composes `sheet.png`. Prints `FX PHASES first visible · peak (coverage) · 50 % decay · gone ·
finished signal · freed` and `FX SHEET <path>`.
Rows:
- **DARK** - dark neutral stage: the default read.
- **LIGHT** - bright stage: additive layers vanish here; if the effect must read on bright levels it needs a
  `mix` component.
- **VALUE** - the dark row in greyscale: the shape must read without hue.
- **CONTEXT** (with `--context`) - the real level and camera; the effect at `--at x,y,z` or `--at-node Name`.
  If the level contains a `VfxWarmup`, filming waits until it is done.
Framing: the neutral stage frames the effect's *real* bounds (a probe pass captures them; 2D from rendered
pixels), with a 1.8 m capsule / 1 x 1.5 m figure for scale; `--zoom 2` closer, `--zoom 0.5` wider.
What to look for: phases (peak within 1-3 frames of spawn for impacts), shape and direction, value
hierarchy (one hot core), the light row, coverage of the target in context, and that the last frame is
empty (one-shots). Write down what you saw in one line per sheet - "flash -> star -> ring + sparks, gone at
220 ms" - before deciding the next change.

## 3. `fx measure`
Windowed, vsync off, gameplay framing (7 m from the target in 3D). Spawns after a 0.25 s baseline.
| check | meaning | gate |
|---|---|---|
| `photosensitivity.general` | area-qualified flashes per second (`accessibility.md`) | FAIL > 3, WARN = 3 |
| `photosensitivity.red` | saturated-red transitions over the area threshold | FAIL (strict policy) |
| `cleanup.freed` / `cleanup.leak` | the effect node and everything it spawned is gone after `finished` + `--leak-wait` | FAIL on leak |
| `timing.duration` | until `finished` vs category target | WARN above 1.5x |
| `readability.coverage` | peak share of the view that changed | WARN above 1.5x the category limit |
| `bounds.visibility` | real particle bounds (capture_aabb every 3rd frame) vs visibility box | FAIL 3D > 2 % overflow; 2D WARN only; skipped on Compatibility |
| `stutter.first_emission` | pipeline compilations on first spawn | WARN > 0 (fix: VfxWarmup; prove with `--warm`) |
| `budget.draw_calls`, `budget.particles`, `budget.overdraw` | vs the profile tier | WARN / FAIL above |
Also INFO: GPU ms (noisy), primitives, preprocess. `--repeat n --interval s` spawns several times (how the
game will trigger it) - use it for anything that can fire more than once a second. Output: `measure.png`
(peak frame, overdraw view, coverage) and `summary.json` in `.godot/juice_kit/measure/<effect>_<time>/`.

## 4. `fx juice-test`
A stand scene (camera, target, a few props) runs `Juice.hit(target, preset)` and records per frame: camera
offset/rotation, trauma, `Engine.time_scale`, flash amount. Checks (18 lines with `--preset medium`): `shake.peak` (within max x trauma^2), `shake.visible`, `shake.decay` (ends after trauma / decay_per_s), `shake.restore` (camera back to its own transform), `hitstop.scale`, `hitstop.duration` (ms for the preset frames), `time_scale.restore`, `hitstop.overlap` (6 then 12 frames 40 ms later), `hitstop.paused` (tree paused mid-freeze), `hitstop.scene_change`, `hitstop.external` (game sets 0.5 mid-freeze: Juice must not overwrite it), `flash.restore`, `flash.rate_limit` (6 calls in 0.36 s -> <= 3 started), `time_scale.final` = 1.0. Not covered by the stand: that `shake_scale` / `flash_scale` / `reduce_motion` = 0 really silence everything (they are read in one place each in `juice.gd`; check by hand in the game). Writes a chart PNG (Edge/Chrome headless) of the curves.
`--hitstop-fn res://path.gd:method --fn-arg 6` tests *the project's own* hitstop function the same way
(fixture `naive_hitstop` FAILs `time_scale_restore`).

## 5. `fx lint` and `fx audit`
`fx lint [paths]` - regex rules over .gd/.cs/.tscn/.tres: `emitting-restart`, `amount-runtime`,
`shake-white-noise`, `raw-screen-flash`, `time-scale-timer` (error), `time-scale-no-restore`,
`preprocess-huge`, `trails-compat` / `emit-particle-compat` / `sdf-collision-compat` (errors on
Compatibility), `amount-budget`, `one-shot-no-free`, `finished-autostart`, `default-visibility-aabb` (info), and
project-level `no-shake-setting`, `no-flash-setting`, `no-warmup`. Exit 2 on errors.
`fx audit` - loads every scene with particles headless (emitters, amounts, lifetimes, free strategy, default
boxes, texture sizes, one-shots saved emitting) into a table, adds the lint findings, ranks problems, and
says what to measure next. Static: it cannot see flashes or overdraw - measure the effects players see most.

## 6. Fixtures
`node evals/fixtures/run.mjs` (repo, not shipped in the skill) copies the testbed to a temp folder and runs 11
cases through the real CLI: 4 Hz white flash (FAIL general), one red pulse (FAIL red), one-shot never freed
(FAIL leak, lint WARN), 0.5 m box for 5 m travel (FAIL bounds), naive hitstop (FAIL runtime restore and lint
error), and good cases (hit_spark warmed, Juice hitstop, heavy preset, lint) that must PASS.

## 7. What none of this proves
Fun, style fit, and how it feels at 60 fps with sound in the player's hands - the user has to play it.
Numbers are from the machine you ran them on (GPU ms especially); mobile budgets are heuristics until
measured on a device. Photosensitivity screening is not a certification (Harding FPA or equivalent is).
