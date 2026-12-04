# Performance: budgets, overdraw, first-use stutter, how `fx measure` gets its numbers

Read this when an effect is slow or stutters, when you set or argue budgets for a platform, when `fx measure`
or `fx audit` reports a budget, overdraw or `stutter.first_emission` problem, or before shipping to mobile/web.

## Contents
1. Where effect cost comes from
2. Budget tiers (heuristics, tune per device)
3. Overdraw: what it is, how it is measured
4. First-use stutter: pipeline compilation and warm-up
5. Monitors used by `fx measure`
6. Mobile / web / Compatibility specifics
7. Cheap wins
8. Sources

## 1. Where effect cost comes from
1. **Fill rate / overdraw** - big transparent quads stacked on each other; the usual killer on mobile and
   for smoke. Cost scales with *screen area x layers*, not particle count.
2. **Draw calls** - one per emitter (+ trails, + sub-emitters, + lights). Many small emitters cost more than
   one emitter with more particles.
3. **Pipeline / shader compilation on first use** - a one-off hitch of tens to hundreds of ms when an effect
   first appears; it is the stutter players notice most.
4. Simulation - GPU particle counts in the hundreds per effect are cheap on desktop; `preprocess`,
   turbulence, collision and sub-emitters cost more per particle.
5. Lights - a dynamic OmniLight per explosion is fine; ten at once with shadows is not (the builder never
   enables shadows on effect lights).

## 2. Budget tiers
Starting points written into `docs/art/vfx-profile.json` (`budgets`). They are **heuristics**, not engine
limits: confirm with `fx measure` on the target device class and adjust the profile.
| per effect | desktop | mobile | web |
|---|---|---|---|
| particles | 400 | 120 | 80 |
| particles on screen (all effects) | 6000 | 1500 | 1000 |
| emitters (layers) | 8 | 5 | 4 |
| draw calls | 12 | 6 | 5 |
| overdraw p95 / mean (layers over the footprint) | 10 / 4 | 6 / 2.5 | 5 / 2 |
| texture max (px) | 512 | 256 | 256 |
| duration small / big (s) | 0.6 / 2.5 | 0.5 / 2 | 0.5 / 1.8 |
| peak screen coverage small / big | 12 % / 60 % | 10 % / 45 % | 10 % / 40 % |
`tier: auto` picks mobile for the Mobile and Compatibility renderers, desktop otherwise.

## 3. Overdraw
`Viewport.debug_draw = DEBUG_DRAW_OVERDRAW` renders every surface additively with a fixed low-alpha colour, so
brightness ~ number of layers covering the pixel; it ignores custom shaders' vertex changes [1].
`fx measure` (3D) renders the effect's peak frame in that mode, calibrates the brightness of exactly 1 and 2
overlapping quads in the same view (the `calibration check: 2 quads = 1.9 layers` line), converts the effect
pixels to layers and reports p95 and mean **over the effect's footprint** (pixels it touches).
- Saturation: the debug view clips around 4-5 layers; the report says what fraction of pixels saturated
  ("real peak is higher"). If it is large, the true peak is above the reported one: reduce layers anyway.
- 2D: no overdraw debug view; `fx measure` reports coverage and particle counts only.
- Not measured: the cost of the shader per pixel (a heavy shader at 2 layers can cost more than a cheap one at 6).

## 4. First-use stutter: pipeline compilation and warm-up
Godot 4.4 added ubershaders and pipeline precompilation at load (Forward+/Mobile), 4.5 a shader baker for
exports [2][3]. They do **not** cover everything [2]:
- particles and materials **created or first drawn from script** at runtime (that is every `Juice.spawn`);
- **all 2D drawing** (no precompilation for canvas);
- material overrides / overlays (hit flash);
- Compatibility (no precompilation at all) - its drivers still compile on first use.
`fx measure <effect>` spawns the effect once in a fresh scene and counts the growth of
`PIPELINE_COMPILATIONS_*` monitors in the first 0.5 s: hit_spark compiled **9 pipelines** on first spawn in the
testbed (WARN `stutter.first_emission`). The fix is `VfxWarmup`: during loading it instantiates every effect in
`res://vfx/` (or a given list) in front of the camera for a few frames, nearly invisible, plus the flash
materials. Measured: `fx measure hit_spark --warm` -> warm-up compiled 16, first real spawn **0**; the
testbed arena (27 effect scenes in res://vfx/) compiles 34 pipelines up front. Put it in the loading screen or the level's
first frames, before the player can act.
On Compatibility the monitors read 0 (they count RenderingDevice pipelines): `fx measure` says so and still
recommends warm-up.

## 5. Monitors used by `fx measure`
| monitor | id (4.7.1) | used for |
|---|---|---|
| `RENDER_TOTAL_DRAW_CALLS_IN_FRAME` | 13 | draw calls added by the effect vs the empty scene |
| `RENDER_TOTAL_PRIMITIVES_IN_FRAME` | 12 | info |
| `RENDER_TOTAL_OBJECTS_IN_FRAME` | 11 | info |
| `PIPELINE_COMPILATIONS_CANVAS / MESH / SURFACE / DRAW / SPECIALIZATION` | 34-38 | first-use stutter |
| `RenderingServer.viewport_get_measured_render_time_gpu` | - | GPU ms, reported as INFO only (laptop GPUs and vsync-off windows make it noisy) |
Measurement runs **windowed with vsync off**: headless uses a dummy renderer where GPU numbers are
meaningless [4][5]. The window is tiny and placed at 0,0; it closes itself.

## 6. Mobile / web / Compatibility
- Fill rate is the constraint: fewer, smaller, more opaque quads; avoid full-screen additive layers; prefer
  `mix` with alpha-scissor-like hard textures for pixel/toon styles.
- Textures: 256 px is plenty for particles; flipbooks 4x4 at 256-512.
- Compatibility: no trails, no 3D SDF collision, no `emit_particle()`, LDR (no bloom on intensity) -
  `fx make` adapts and warns. Measure bounds on Forward+ (`capture_aabb` fails on GLES3 in 4.7.1).
- Web: Compatibility renderer; first-use compiles are especially visible; warm up everything.

## 7. Cheap wins
- Fewer layers, bigger shapes; one glow sprite instead of ten small additive particles.
- Shorter lifetimes for frequent effects (overdraw x time on screen).
- `align: ground` decals instead of volumetric smoke for dust.
- Use `amount_ratio` to scale effects down on low settings (no restart).
- Pool frequent effects (`Juice.spawn` does) - instancing is cheap, but freeing/allocating hundreds per
  second churns.
- Kill the light first on mobile.

## 8. Sources
[1] https://docs.godotengine.org/en/stable/classes/class_viewport.html
[2] https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html
[3] https://godotengine.org/releases/4.5/
[4] https://docs.godotengine.org/en/stable/classes/class_renderingserver.html
[5] https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html
Monitors: https://docs.godotengine.org/en/stable/classes/class_performance.html (ids checked against 4.7.1).
