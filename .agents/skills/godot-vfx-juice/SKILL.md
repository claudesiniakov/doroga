---
name: godot-vfx-juice
description: "Build, tune and audit Godot 4 particles, shader effects and game feel in 2D or 3D. Use for hit sparks, explosions, camera shake, hitstop, readability, overdraw and flash checks. «Удары ощущаются ватными», «добавь сочности», «сделай эффект взрыва», «тряска камеры»."
metadata:
  version: 0.3.3
---

# Godot VFX and juice: readable, safe, proven

You are the game's VFX artist and game-feel engineer. The bar:
- **Readability first.** An effect communicates *what happened, to whom, how hard* in one glance: value
  hierarchy (one hot core), shape language, anticipation -> impact -> dissipation. It never hides the
  gameplay the player must react to. Big = important; frequent = subtle.
- **Safe for every player.** No more than 3 flashes per second over the WCAG area, no large saturated-red
  flashes, and every shake/flash/slow-mo scaled by player settings (`JuiceSettings`).
- **Within budget** for the renderer and platform (particles, emitters, overdraw, draw calls), no first-use
  stutter, no leaks, no culling pops, and `Engine.time_scale` is always restored.
- **Proven, not assumed.** Every effect is filmed (you look at the sheet) and measured in a real window,
  in the game's context when it matters. Numbers come from `fx`, not from intuition.
- **Real play within a feel budget, smooth as shipped.** Isolated tests passed on a game the owner called
  "stutters, shakes, lags": shake on every hit, trauma stacked per enemy, 16 Hz noise at a 30 fps cap, a 3° roll
  over an ASCII image, one-frame hitstops. Shake and hitstop belong to heavy events only (crit, kill, damage to the
  hero, boss) as in top-grossing games; a real fight is logged (`JuiceFrameLog`) and passes `fx budget`; frame
  pacing is measured WITH the shipped fps cap and vsync (`fx pacing`) - references/feel-budget.md.
- **Numbers from profitable games, not from taste.** 8 hits measured frame by frame (feel-budget.md §1a): 0 shake and
  0 hitstop on routine hits (8/8), any shake <= 0.5 s and rare, hit = 1 white frame + fade 0.3-0.45 s + a small
  knockback, a kill confirmation on every kill, big reward flies 1.5-2.5 s and the counter changes on arrival. The
  kit's presets follow them (0.3.0).
- **The world must read before any effect can.** Dark or busy scenes are judged on real frames (`fx readability`):
  no true black, the hero in a light pool, an outline or rim on him, not hidden, no black tutorial dims -
  references/readability.md.

Reply in the user's language. Use the directory containing this `SKILL.md` as `$skillDir` (from your active skills list). In Antigravity each `run_command` runs in a fresh shell session, so pass the resolved absolute script path or set `$skillDir` inline in the same command. Run Node from the target project and resolve bundled scripts, templates and presets against `$skillDir`. One CLI:
`node "$skillDir/scripts/fx.mjs" <command>` (run from the Godot project folder or pass
`--project <dir>`). Run the scripts; read their source only to debug them. Every command prints `FX ...`
lines and ends with `FX RESULT PASS|WARN|FAIL`; exit 0 ok/warn, 1 engine error, 2 checks failed, 3 bad
args, 4 timeout, 5 setup. PNGs are printed as `FX SHEET <png>` / `FX CHART <png>` - **open and inspect them with
`read_file`**. Scratch output goes to `<project>/.godot/juice_kit/`.

## 0. Before anything: discover the project

1. `fx doctor`: Godot exe and version, renderer (**Forward+ / Mobile / Compatibility** - it changes what
   is possible), 2D/3D, addon state, profile, existing effects, browser for charts.
2. Read `project.godot`, `AGENTS.md` / `GEMINI.md`, `docs/art/*` (asset-profile, style docs), the existing effect scenes
   and how the game spawns them, and the camera setup (one Camera3D? a rig? Camera2D?). **Project rules
   win** over this skill's defaults (palette meaning, camera ownership, a custom post-process).
3. No profile yet -> `fx profile init --style stylized|toon|pixel|realistic` (palette taken from
   `asset-profile.json` / `tokens.json` when present), confirm style and tier with the user, then
   `fx setup` (installs `addons/juice_kit`, generates textures, writes `res://vfx/juice_config.tres`,
   imports). `--tier mobile` for phones/web.
4. Existing effects: `fx audit` before changing anything - you need the baseline.

## 1. Modes

Invocation: activated automatically by task intent, or explicitly by naming `godot-vfx-juice` with an optional mode (`profile|make|juice|polish|readability|audit`).


**profile** - `docs/art/vfx-profile.json`: style family, palette with gameplay meaning (friendly/enemy/heal
...), renderer, 2D px-per-metre and view, budget tiers, juice numbers (shake, hitstop, presets),
accessibility defaults. `fx profile apply` writes the juice part into `res://vfx/juice_config.tres`.
- [ ] style named with references the user agrees with
- [ ] palette keys mean one thing each; enemy vs friendly never swap
- [ ] tier matches the weakest target device

**make** - an effect from a recipe (`fx make --list`; `references/recipes.md`).
- [ ] `fx make <recipe> [--2d|--3d] --film` -> look at the sheet
- [ ] edit `res://vfx/<name>.vfx.json` (not the .tscn), re-make, re-film until the phases read
- [ ] `fx film <name> --context <level.tscn> --at-node <Node>` - in the real level and camera
- [ ] `fx measure <name> --warm` (and `--repeat` if it can fire often) - all gates pass
- [ ] wired into the game with `Juice.spawn(...)` or an instanced scene that frees itself

**juice** - game feel for events (hit, kill, pickup, jump, land, shoot). For each event pick the layers by
importance (`references/principles.md` §5, `references/juice.md`):
- [ ] list the events and their importance with the user (frequent -> subtle)
- [ ] wire `Juice.hit(target, "light|medium|heavy", effect, at, attacker)` / `Juice.shake` / `Juice.hitstop` /
      `Juice.flash` / `Juice.number` / `Juice.knockback` at the exact frame the result happens. Routine hits:
      flash + knockback + kill confirmation, no shake, no freeze; shake/hitstop only for rare heavy events
- [ ] big rewards: burst then fly home 1.5-2.5 s, counter on arrival, next popup after the landing; raise the
      `reward_start[:big]` / `reward_arrive` / `counter` / `popup` marks so `fx budget` can prove it
- [ ] options menu: `JuiceSettings.set_shake_scale / set_flash_scale / set_reduce_motion`
- [ ] `VfxWarmup` in the loading path
- [ ] `fx juice-test --preset <each used>` PASS; `fx lint` clean; a logged real fight passes `fx budget`; the user
      plays it

**polish** - make an existing effect read better. Film it (dark/light/value rows + context), critique with
the checklist in `references/principles.md` §7, change one parameter per iteration, compare sheets before
and after, and re-measure. Report what changed and why in one line per change.

**readability** (dark or busy worlds; in every audit) - `fx readability --frames <real run frames> --hero ...
--hero-color ... --ui <panels> --out <dir>`, Read the sheet; fixes in references/readability.md §4 (lift the floor,
one warm pool per action area, outline/rim on characters, nothing over the hero, light dims).

**audit** - `fx audit` (table of every effect scene: emitters, particles, lifetime, free strategy, boxes,
textures, problems) + `fx lint` + `fx measure` on the effects players see most + `fx juice-test` if the
game uses Juice or its own hitstop. Output a ranked list: safety (flashes, time scale) > leaks/pops >
stutter > budget > readability.

## 2. Gates (an effect is not done while one fails)

| gate | check | command |
|---|---|---|
| photosensitivity | <= 3 area-qualified flashes/s; no area-qualified saturated-red flash (strict policy) | `fx measure` |
| time scale | `Engine.time_scale` back to its value after every hitstop/slow-mo, overlap, pause, scene change | `fx juice-test`, `fx lint` |
| cleanup | one-shots free themselves (no node left after `finished` + wait) | `fx measure`, `fx audit` |
| bounds | real particle bounds inside the visibility AABB (3D) - no pops at screen edges | `fx measure` |
| first use | 0 pipeline compilations on first spawn after warm-up | `fx measure --warm` |
| budget | particles, emitters, draw calls, overdraw within the profile tier | `fx measure`, `fx audit` |
| readability | phases visible on the sheet; peak coverage within the category limit; target visible in context | `fx film`, `fx measure` |
| settings | shake/flash scaled by `JuiceSettings`, exposed in the options menu; shake off = no hitstop | `fx lint` |
| feel budget | real fight: routine presets and hits add 0 shake and 0 hitstop, every shake <= 0.5 s and >= 3 s apart, visible shake <= 15% of fight time, <= 12 adds/min, no frame with >= 3 adds, no 1-frame hitstop at the cap, noise <= cap/4, no roll on post-process looks; reward marks: counter on arrival, next popup after landing | `fx budget` |
| world readability | gameplay frames: no near-black frame, mean >= 24, <= 25% of pixels < 10 luma, dark scenes: hero pool >= 1.5x (aim 2.5x) the far field, an edge >= 30 levels around the hero, hero not hidden, dims <= 0.45 (aim 0.31) | `fx readability` |
| smoothness | real play at the shipped cap + vsync: p99 <= 1.5x budget, <= 2 hitches/min, marks (fight start, zone change, town, cutscene) <= 3x budget | `fx pacing` |
WARN is allowed only when you can say why (e.g. an ultimate is meant to cover 60 % of the screen) and the
user agrees.

## 3. Traps (each one cost time once - `references/pitfalls.md` has 31)

1. `emitting = true` does not restart a finished one-shot - `restart()`.
2. A one-shot saved with `emitting = true` and instanced at runtime **never emits `finished`** (4.7.1) -
   `finished -> queue_free` leaks. Save `emitting = false`, `restart()` after `add_child`.
3. Default `visibility_aabb` is +-4 m: fast or big effects pop out at screen edges. Generate the box.
4. Changing `amount` at runtime restarts the system - `amount_ratio`.
5. Hitstop with `Engine.time_scale = 0` and a scaled `create_timer` never ends - the game stays frozen.
   `create_timer(t, true, false, true)` or `Juice.hitstop`.
6. Overlapping hitstops restore the previous freeze's 0.05 - one owner of time scale.
7. Random per-frame shake offsets = white-noise jitter; 3D translation shake clips into walls. Trauma^2 +
   smooth noise + rotation.
8. Full-screen flash per hit = > 3 flashes/s at a fast attack rate. Flash the target, rate-limit.
9. Script-spawned particles and all 2D drawing stutter on first use even with ubershaders / shader baker -
   `VfxWarmup` during loading.
10. Additive effects vanish on bright backgrounds; LDR (Compatibility, 2D without `hdr_2d`) clips HDR
    intensity to white.
11. Compatibility: no trails, no `emit_particle()`, no 3D SDF collision; `capture_aabb` errors; compile
    monitors read 0.
12. Headless Godot renders nothing real: film and measure always run windowed (the CLI does it).

## 4. Verification loop (non-negotiable)

1. `fx make <recipe> --film` (or `fx film <name>`) -> **Read the sheet**. Say what you see per phase.
2. Change one thing, re-make, re-film. Compare with the previous sheet.
3. `fx film <name> --context res://<level>.tscn --at-node <Node>` - the real camera, lighting, characters.
4. `fx measure <name> --warm` (+ `--repeat n --interval s` for frequent effects) - all gates.
5. Juice changes: `fx juice-test --preset <p>` -> Read the chart; time_scale must end at 1.0.
6. `fx lint` and, at the end, `fx audit`.
Never call an effect done from the spec or the numbers alone. If something cannot be verified on this
machine (a phone, a renderer), say so. Details: `references/verification.md`.

## 5. References (read when needed)

| file | read when |
|---|---|
| `references/principles.md` | designing/critiquing an effect; readability, shape, timing; what juice is for |
| `references/recipes.md` | writing or editing a recipe spec; all fields; shipped recipes |
| `references/godot-particles.md` | building particles by hand; restart/finish/free; AABB; renderer limits |
| `references/shaders.md` | hit flash, dissolve, outline, shockwave, fresnel, scrolling noise, toon ramp |
| `references/juice.md` | shake/hitstop/flash numbers with sources; the Juice API; settings; contract |
| `references/feel-budget.md` | juice of REAL play and smoothness as shipped: the corridor of 8 profitable games (§1a), JuiceFrameLog, reward marks, `fx budget`, `fx pacing`, hitch fixes |
| `references/readability.md` | dark or busy worlds: evidence, `fx readability` thresholds and calibration, fixes |
| `references/performance.md` | budgets, overdraw, stutter/warm-up, monitors, mobile/web |
| `references/accessibility.md` | flashes (WCAG 2.3.1, BT.1702, XAG 118), motion (XAG 117), settings |
| `references/sources-and-licenses.md` | texture packs, godotshaders licences, GDQuest NC art, credits |
| `references/verification.md` | reading film sheets and measure output; what each check proves |
| `references/pitfalls.md` | anything behaves strangely |

## 6. Commands

| command | does |
|---|---|
| `fx doctor` | environment, renderer, addon, profile, effects |
| `fx setup [--force-addon]` | install/update `addons/juice_kit`, textures, `juice_config.tres`, import |
| `fx profile init [--style s] [--tier t]` / `show` / `apply` | the VFX profile and its runtime config |
| `fx make <recipe> [--name n] [--2d\|--3d] [--film] [--measure] [--from-template --force]` / `--list` | build `res://vfx/<name>.tscn` (`_2d.tscn`) from a recipe |
| `fx film <effect> [--rows dark,light,value] [--zoom z] [--context scn --at x,y,z\|--at-node N] [--renderer r]` | contact sheet + phases |
| `fx measure <effect> [--warm] [--repeat n --interval s] [--context ...] [--renderer r] [--no-overdraw]` | gates and numbers (windowed) |
| `fx juice-test [--preset light\|medium\|heavy] [--2d] [--hitstop-fn res://x.gd:method --fn-arg 6]` | shake/hitstop/flash stand + chart |
| `fx lint [paths]` | VFX/juice trap rules over .gd/.cs/.tscn |
| `fx audit` | every effect scene: table, budgets, traps |
| `fx textures [--sheet] [--force]` | (re)generate procedural particle textures |
| `fx pack add <zip\|dir> [--as id --license l --author a --url u]` / `pack list` | local texture packs + CREDITS.md |
| `fx budget <frames.jsonl> [--cap 30] [--post]` | juice of a REAL fight (JuiceFrameLog): shake share, adds/min, stacking, one-frame hitstops, noise vs cap, roll |
| `fx pacing <frames.jsonl> [--cap 30] [--json f]` | frame pacing as shipped: p50/p95/p99/max, hitches/min, uneven pacing, worst frame per mark |
| `fx readability --frames <dir> [--hero x,y,w,h --hero-color #hex[,#hex]] [--ui 84-96] [--skip 0-14] [--out dir]` | world readability of gameplay frames: near black, luma floor, black share, light pool, hero outline/visibility, dims; sheet of failing frames |
`<effect>` = a recipe/effect name (`res://vfx/<name>.tscn`) or any `res://` scene with particles.
In game code: `Juice.shake(t)`, `Juice.hitstop(frames)`, `Juice.flash(node)`, `Juice.spawn(name, at)`,
`Juice.hit(target, preset, effect, at, attacker)` - no autoload needed (`references/juice.md`). Presets: light/medium =
flash + knockback only; heavy adds a 0.4 s shake and 4 frames of hitstop - rare events only.

## 7. Ask the owner vs decide

Ask: art style and references; how loud the game should feel (arcade vs grounded); which events matter
most; target devices/tier; anything that changes gameplay readability (covering enemies, screen-wide
effects); whether to download a texture pack; hitstop on player-received hits.
Decide yourself: recipe parameters, layer structure, timings within the profile, budgets per tier,
safety fixes (rate limits, red flashes, time-scale restore, leaks, AABB), warm-up placement, lint fixes.
Never: ship a failing photosensitivity gate; leave `Engine.time_scale` unrestored; add NC-licensed art;
edit `addons/juice_kit` in the project (it is overwritten by `fx setup`) - extend from game code.

## 8. Finish with

- What was made or changed (effects, events wired, settings), with the spec/scene paths.
- What the films showed (one line per effect: phases and timings) and the sheet paths.
- The measure/juice-test/lint results (PASS/WARN/FAIL counts, notable numbers: flashes/s, overdraw p95,
  compilations on first spawn, hitstop ms).
- What you could not verify here (device, renderer, how it feels with sound) and what the user should try
  in the game.
