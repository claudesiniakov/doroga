# Juice: shake, hitstop, flash, knockback - the runtime and its numbers

Read this when you wire game feel into events (juice mode), tune shake/hitstop/flash values, debug "the game
stays frozen / the camera drifts", or another skill (cutscenes) calls `Juice`.

## Contents
1. The `Juice` API (no autoload needed)
2. Camera shake: trauma model and numbers
3. Hitstop, freeze frame, slow-mo: time scale done safely
4. Hit flash, screen flash, shockwave, dissolve
5. Knockback, punch, squash, damage numbers
6. Presets and `Juice.hit`
7. Config and player settings
8. Contract for other skills
9. Sources

## 1. The `Juice` API
`class_name Juice` (addon `res://addons/juice_kit/runtime/juice.gd`), all static. The first call adds a helper
node `JuiceKit` under the SceneTree root (`PROCESS_MODE_ALWAYS`, `process_priority` 1000 so it runs after game
code); it survives scene changes and owns every timed effect. No autoload, no plugin to enable.

| call | effect |
|---|---|
| `Juice.shake(trauma)` | adds trauma 0..1 (clamped); camera shake |
| `Juice.hitstop(frames)` | freeze for frames/60 s via `Engine.time_scale` (restored) |
| `Juice.freeze_frame(seconds)`, `Juice.slow_mo(scale, seconds, ease_out)` | same mechanism |
| `Juice.flash(target, color, duration)` | hit flash on a CanvasItem / GeometryInstance3D subtree |
| `Juice.spawn(effect, at) -> Node` | `res://vfx/<effect>.tscn` (or `_2d` for Vector2 / Node2D / Control), pooled |
| `Juice.hit(target, preset, effect, at, from)` | preset flash (+ knockback away from `from`) (+ shake / hitstop if the preset has them) (+ spawn) |
| `Juice.number(value, at, kind)` | damage number (`normal crit heal player xp`) |
| `Juice.screen_flash(color, duration, alpha)` | full-screen overlay, capped and rate limited |
| `Juice.shockwave(at, strength, duration, max_radius)` | screen-space refraction ring |
| `Juice.punch_scale(node)`, `Juice.squash(node)`, `Juice.knockback(node, dir, dist, dur)` | tweens that ignore time scale |
| `Juice.dissolve(target, duration, edge_color, free_after)` | noise dissolve (death) |
| `Juice.is_time_held()`, signal `time_scale_restored` | for game code that must wait for the freeze |

`at` is a `Vector3`, `Vector2` or a `Node` (its global position; effects are parented to the node's viewport
/ current scene, Controls parent to themselves).

## 2. Camera shake: trauma model
Squirrel Eiserloh, "Juicing Your Cameras With Math" (GDC 2016) [1]:
- events **add trauma** (0..1), trauma **decays linearly** (here `decay_per_s` 1.5 -> a 0.4 hit lasts 0.27 s;
  verified by `fx juice-test --preset medium`);
- shake = trauma^2 (`exponent` 2): small hits barely move, big ones dominate - and several small hits
  add up non-linearly;
- offset/rotation = max x shake x **smooth noise** (FastNoiseLite sampled over time, one seed per axis,
  `frequency_hz` 16), never `randf()` per frame (white-noise jitter looks like a bug and is harder on the eyes);
- 3D: **rotational shake** (yaw/pitch `max_angle_deg` 2.5, roll `max_roll_deg` 3) - translation shake in 3D
  clips the camera into walls; optional `max_offset_m` (default 0);
- 2D: `Camera2D.offset` in pixels (`max_offset_px` 18) plus rotation if the camera allows it. Without a
  Camera2D it shakes the viewport canvas transform (UI on CanvasLayers is not shaken).
Bevy's 2D screen-shake example [2] uses the same model (trauma^2, Perlin, max 10 deg / 20 px in the demo -
deliberately exaggerated). Our defaults are lower because they are felt hundreds of times per session.
Camera: `Juice.camera = $Camera3D` if you have several; otherwise the viewport's current camera. Juice
restores the camera's base transform/offset after each shake and detects when game code moved the camera in
between (it never fights the camera rig).

## 3. Hitstop, freeze frame, slow-mo
Hitstop (hit-lag) freezes both fighters for a few frames on impact so the hit registers.
Reference numbers (frames at 60 fps):
| source | value |
|---|---|
| Super Smash Bros. Ultimate [3] | floor((damage x 0.65 + 6) x multipliers), capped at 30; a 15 % hit = 15 frames (Brawl/4: 10, Melee: 8) |
| Street Fighter / fighting games, secondary analysis [4] | light ~9, medium ~11, heavy ~13; SF2 ~14 for everything |
| 8 profitable mobile games, first session (feel-budget.md §1a) | **0 on every routine hit, 8/8** (LA uses a 0.1-0.3 slow-mo on 4 skills outside the first session) |
| **this skill's presets (0.3.0)** | light 0, medium 0, heavy 4 (= 2 frames at a 30 fps cap) (`JuiceConfig.presets`); was 3 / 6 / 11 |
Fighting games freeze every hit; action games outside them use far less (they hit far more often), and mobile hits
use none on routine hits. Keep hitstop for rare heavy events, tune by feel with the user; `fx juice-test --preset
heavy` prints the measured freeze in ms.

How `Juice` does it safely:
- `Engine.time_scale` -> `hitstop_time_scale` (0.05, not 0: animations and tweens keep a pulse, no division
  by zero in game code), ended on **real time** (`Time.get_ticks_usec`), so it ends even though every
  scaled timer is frozen. Capped by `hitstop_max_ms` (250).
- Overlapping calls extend one freeze; the scale saved before the *first* call is restored, never the 0.05
  of an earlier freeze.
- If game code changes `Engine.time_scale` during a freeze (pause menu, its own slow-mo), Juice gives up
  ownership and does not overwrite it.
- Scene change / node freed: `_exit_tree` and `PREDELETE` restore the scale.
- `Engine.time_scale` does not slow audio - the hit sound plays through the freeze (usually wanted).
- Your own timers during a freeze: `get_tree().create_timer(t, true, false, true)` (4th arg
  `ignore_time_scale`) and `Tween.set_ignore_time_scale(true)`; a scaled `create_timer(0.1)` inside a
  `time_scale = 0` freeze never fires - the classic "game stays frozen" bug (`fx lint` rule
  `time-scale-timer`, fixture `naive_hitstop`).

## 4. Hit flash, screen flash, shockwave, dissolve
- `Juice.flash(target)`: for each CanvasItem under `target` with no material (or our flash material) it sets
  `hit_flash_2d.gdshader` `flash_amount`; a CanvasItem with a foreign material is brightened via
  `self_modulate`; a GeometryInstance3D gets a temporary `material_overlay` (`hit_flash_3d`), previous overlay
  restored. Hold `flash_hold` (10 %: one white frame of a 0.35 s flash at 30 fps; was 35 %) of the duration at full, then fade (PoK: 1 white frame + 0.42 s fade). **Rate-limited per target to
  `flash_max_per_s` (3)** and scaled by `flash_scale`.
- `Juice.screen_flash(color, duration, alpha)`: CanvasLayer 100 overlay; alpha capped by
  `screen_flash_max_alpha` (0.6) x `flash_scale`; saturated red capped at 0.25; global rate limit 3/s.
  Prefer a local flash on the target; full-screen flashes are the photosensitivity risk.
- `Juice.shockwave(at)`: screen-reading shader ring (`shockwave.gdshader`) centred on the projected point.
  Uses the screen texture (one extra copy per frame while alive). Skipped under `reduce_motion`.
- `Juice.dissolve(target)`: noise threshold with a hot edge (`dissolve_2d/3d`), frees the node after.

## 5. Knockback, punch, squash, damage numbers
Tweens with `set_ignore_time_scale(true)` (so they are not stuck in hitstop - set false if you want them to
freeze with the world). Knockback moves the node by `direction.normalized() x distance` with ease-out;
punch/squash scale the node and return it exactly to its original scale. Damage numbers: `Label3D` (fixed
size, billboard, no depth test) or `Label`, fanned out so simultaneous numbers do not overlap, crit bigger and
orange, colours from the palette `number_*`.

## 6. Presets and `Juice.hit`
`Juice.hit(enemy, "heavy", "hit_spark", hit_point, attacker)` = flash (if the preset says so) + knockback away
from `attacker` (preset `knockback_px` for 2D at a 720 px view, `knockback_m` for 3D; only when `attacker` is
passed) + shake(preset trauma) and hitstop(preset frames) only when the preset has them + spawn. Every call is
logged per preset in `JuiceFrameLog` (`hp`), so `fx budget` can prove routine hits stay quiet. Presets live in
`JuiceConfig.presets` (from the profile `juice.presets`), 0.3.0 defaults from 8 profitable games (feel-budget.md §1a):

| preset | trauma | hitstop | flash | knockback | use |
|---|---|---|---|---|---|
| light | 0 | 0 | 0.3 s | 12 px / 0.1 m | routine hit |
| medium | 0 | 0 | 0.35 s | 18 px / 0.15 m | strong routine hit, crit number |
| heavy | 0.6 (0.4 s at decay 1.5) | 4 frames | 0.4 s | 28 px / 0.25 m | boss slam, finisher, damage to the hero: rare, >= 3 s apart |

Before 0.3.0: light `{0.2, 3}`, medium `{0.4, 6}`, heavy `{0.7, 11}` - shake and freeze on every hit, which no
profitable game in the study does and which our own build was judged for ("it shakes, it stutters").

## 7. Config and player settings
- `res://vfx/juice_config.tres` (`JuiceConfig`), written by `fx profile apply` from `docs/art/vfx-profile.json`
  `juice` section - designers tune numbers there, not in code.
- `JuiceSettings` (static, `user://juice_settings.cfg`): `set_shake_scale(0..1)`, `set_flash_scale(0..1)`,
  `set_reduce_motion(bool)` (shake scale reads 0; shockwave and slow-mo are skipped, punch/squash shrink to 40 %; flashes keep following `flash_scale`). Wire them to the options
  menu (`accessibility.md`); `fx lint` warns when a project shakes or flashes without them.

## 8. Contract for other skills
`godot-cutscenes` and others call, when `Juice` is in `ProjectSettings.get_global_class_list()`:
`Juice.shake(trauma: float)`, `Juice.hitstop(frames: int)`,
`Juice.flash(target: Node, color := Color.WHITE, duration := 0.1)`, `Juice.spawn(effect: String, at) -> Node`.
Do not rename or change these signatures.

## 9. Sources
[1] S. Eiserloh, "Math for Game Programmers: Juicing Your Cameras With Math", GDC 2016 https://gdcvault.com/play/1023146/Math-for-Game-Programmers-Juicing
[2] Bevy example "2D screen shake" https://bevy.org/examples/camera/2d-screen-shake/
[3] SmashWiki, "Hitlag" https://www.ssbwiki.com/Hitlag
[4] https://sonichurricane.com/?p=1043 ; https://critpoints.net/2017/05/17/hitstophitfreezehitlaghitpausehitshit/ (secondary)
Godot API: `Engine.time_scale`, `SceneTree.create_timer(time_sec, process_always, process_in_physics, ignore_time_scale)`, `Tween.set_ignore_time_scale` - https://docs.godotengine.org/en/stable/classes/class_scenetree.html , https://docs.godotengine.org/en/stable/classes/class_tween.html
