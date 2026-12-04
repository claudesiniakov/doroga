# Pitfalls: traps that cost hours (most verified on Godot 4.7.1)

Read this when something behaves strangely (effect never frees, pops, does not restart, game stays frozen,
camera drifts, first hit stutters, colours blow out), and skim it once before writing effect or juice code
by hand. (V) = reproduced in this skill's testbed/fixtures on 4.7.1; others from the docs.

## Contents
A. Particles (1-10) · B. Time scale and hitstop (11-15) · C. Shake and flash (16-20) ·
D. Rendering and measuring (21-27) · E. GDScript gotchas met while building this (28-31)

## A. Particles
1. **`emitting = true` does not restart a finished one-shot** - call `restart()`. (`fx lint emitting-restart`)
2. (V) **Auto-started one-shot instanced at runtime never emits `finished`** - a scene saved with
   `emitting = true` + `finished -> queue_free` leaks every spawn. Save `emitting = false`, call `restart()`
   after `add_child`. (`fx lint finished-autostart`)
3. **One-shot with no script and no `finished` connection** = one leaked node per spawn. (V) fixture
   `never_freed`: `cleanup.leak` FAIL.
4. **Changing `amount` at runtime restarts the system** (live particles vanish) - use `amount_ratio`.
5. **Default `visibility_aabb` is +-4 m** - particles beyond it are culled with the box: pops at screen
   edges. (V) fixture `aabb_small` (0.5 m box, 5 m travel): `bounds.visibility` FAIL.
6. (V) **`GPUParticles2D.capture_rect()` over-reports burst emitters ~3x** - do not grow 2D rects from it
   blindly; check in the film with `--zoom 0.5`.
7. **Flipbook without the material's particle-animation frames** draws the whole sheet on every particle.
8. **Large `preprocess`** is paid on every spawn/restart. Loops only, small values.
9. **Default `fixed_fps` 30** makes 0.2 s sparks step; use 60 for short effects (the builder does).
10. **Trails, `emit_particle()`, 3D SDF collision do nothing on Compatibility** - silently.
    (`fx lint trails-compat`, `emit-particle-compat`, `sdf-collision-compat`)

## B. Time scale and hitstop
11. **A hitstop that waits on a scaled timer never ends**: `Engine.time_scale = 0` then
    `await get_tree().create_timer(0.1).timeout` - the timer is scaled by 0. Use
    `create_timer(t, true, false, true)` (ignore_time_scale) or `Juice.hitstop`. (V) fixture `naive_hitstop`:
    runtime `time_scale_restore` FAIL and lint `time-scale-timer` error.
12. **Tweens are scaled too**: anything that must animate during a freeze needs
    `set_ignore_time_scale(true)`; anything that must freeze with the world must not.
13. **Overlapping hitstops restore the wrong value**: the second call saves the first call's 0.05 and
    "restores" it. Keep one owner of `Engine.time_scale` (Juice) that saves the pre-freeze value once.
14. **Scene change / pause during a hitstop** - the freeze outlives its caller. Juice's helper lives under
    the root with `PROCESS_MODE_ALWAYS` and restores on exit. (V) `juice-test` `hitstop.scene_change`,
    `hitstop.paused`.
15. **`Engine.time_scale` does not slow audio** - the hit sound keeps playing through the freeze (usually
    good); a slow-mo that should also pitch down sound needs the audio bus (`AudioServer.playback_speed_scale`).

## C. Shake and flash
16. **Per-frame random offset (`randf_range`) = white-noise jitter** - use smooth noise + trauma^2.
    (`fx lint shake-white-noise`)
17. **Shake that adds to the camera position and never removes it** drifts the camera. Write an offset
    around a base and restore it; detect when game code moved the camera (Juice does).
18. **Shaking the viewport canvas transform shakes the UI too** in 2D without CanvasLayers - prefer
    `Camera2D.offset`.
19. **Translation shake in 3D clips into walls** - rotate instead (yaw/pitch/roll).
20. **Full-screen flash on every hit** exceeds 3 flashes/s as soon as the player hits fast; red full-screen
    flashes fail the red-flash rule. Flash the target; rate-limit. (V) fixtures `flash_4hz`, `red_flash`.

## D. Rendering and measuring
21. **First use of every effect stutters** (pipelines), even with 4.4 ubershaders and the 4.5 shader baker,
    for script-spawned particles and all 2D drawing. (V) hit_spark: 9 compilations on first spawn, 0 after
    `VfxWarmup`.
22. **Additive layers vanish on bright backgrounds** - check the film's LIGHT row; add a `mix` layer.
23. **LDR clips `intensity` > 1 to white** (Compatibility, 2D without `hdr_2d`); (V) 2D sparks washed out
    to flat white until the builder stopped applying intensity in LDR.
24. **Headless Godot uses a dummy renderer** - no GPU timing, no real frames. Film and measure run windowed.
25. (V) **`capture_aabb()` on Compatibility** prints `particles_get_current_aabb ... buffer.size()` errors
    and returns nothing - measure bounds on Forward+.
26. (V) **Pipeline-compilation monitors read 0 on Compatibility** (they count RenderingDevice pipelines) -
    zero does not mean no stutter there.
27. **Overdraw debug view saturates around 4-5 layers** - the reported mean understates a dense core;
    `fx measure` prints the saturated share.

## E. GDScript gotchas met while building this
28. `get_meta(key, null)` still errors when the key is missing (null default = "no default") - use
    `has_meta(key)` first.
29. Lambdas capture locals **by value**: a counter incremented inside a signal lambda stays 0 outside. Share
    state through a Dictionary/Array.
30. A node added with `add_child.call_deferred` has no `get_tree()` in the same frame - static helpers use
    `Engine.get_main_loop()`.
31. Multi-line lambdas inside call arguments break the parser in some layouts - assign the lambda to a
    variable or use a bound method.
