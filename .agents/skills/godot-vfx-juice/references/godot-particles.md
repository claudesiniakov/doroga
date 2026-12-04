# Godot 4 particles: the parts that matter for effects

Read this when you build or fix a particle effect by hand (not via a recipe), choose between particle node
types, hit a renderer limitation, or need to explain why an effect pops, never frees, or does not restart.
Verified against Godot 4.7.1 where marked (V); the rest is from the 4.7 docs.

## Contents
1. Which node
2. One-shots: start, restart, finish, free
3. Visibility AABB / rect (culling pops)
4. Materials: 3D and 2D
5. Flipbooks, trails, sub-emitters, collision, turbulence
6. Renderer differences (Forward+ / Mobile / Compatibility)
7. Version gates
8. Sources

## 1. Which node
- **GPUParticles3D / GPUParticles2D** by default: simulated in a shader, cheap per particle, all new
  features land here. CPUParticles get no new features [1][2]; use them only for devices without GPU
  particle support or when you need to read particle positions on the CPU.
- One emitter = one draw call (more with trails or sub-emitters). Layers are separate emitters: budget them
  (`layers_per_effect`).
- The process material (`ParticleProcessMaterial`) moves particles; the draw pass (mesh + material in 3D,
  texture + CanvasItemMaterial in 2D) draws them.

## 2. One-shots: start, restart, finish, free
- `one_shot = true` + `explosiveness = 1` = burst.
- **`emitting = true` does not restart a one-shot that already ran** - call `restart()` [1].
- `finished` fires only for one-shots, when the last particle dies (4.2+) [1][3].
- (V, 4.7.1) **A one-shot saved with `emitting = true` (autostart) and instanced at runtime never emits
  `finished`** (headless and windowed); `restart()` / `emitting = true` *after* `add_child` emits it on time.
  So the common `finished.connect(queue_free)` pattern leaks when the scene autostarts. `fx make` saves
  `emitting = false` and `VfxEffect.play()` calls `restart()`; `fx lint` rule `finished-autostart`.
- Changing `amount` at runtime restarts the system (live particles vanish); `amount_ratio` (4.2+) scales
  without restart [1].
- `preprocess` simulates N seconds on start - on every spawn and restart; keep it for loops (fire,
  weather) that must start "full", and small.
- Default `fixed_fps` 30 with `interpolate` on: fine for smoke, visibly steppy for 0.2 s sparks (the builder
  uses 60 below 0.6 s lifetime).
- Freeing: a one-shot effect scene needs *something* that frees it - a script (VfxEffect) or a `finished`
  connection. Otherwise every spawn leaks a node (fixture `never_freed`; `fx measure` check `cleanup.leak`).
  Pool frequent effects (`Juice.spawn` pools `pool_size` per effect).

## 3. Visibility AABB / rect
- GPUParticles3D culls by `visibility_aabb`; **default is +-4 m** [1]. Particles that travel outside it
  vanish when the box leaves the view - a pop at the screen edge, or the whole effect disappearing when its
  origin is off-screen. Collisions and attractors also only act inside it.
- 2D: `visibility_rect` (default 200 x 200 px around the node).
- Fix: generate the box from the motion (speed, damping, gravity, lifetime, size) - `fx make` does - or use
  the editor's "Generate AABB" on a playing effect. `fx measure` samples `capture_aabb()` while the effect
  runs and FAILs when real bounds escape the box (fixture `aabb_small`).
- (V, 4.7.1) `GPUParticles2D.capture_rect()` over-reports burst emitters about 3x (exact for simple
  emitters): do not size 2D rects from it; `fx film` frames 2D effects from rendered pixels and `fx measure`
  only warns for 2D bounds.
- (V, 4.7.1) On Compatibility, `capture_aabb()` prints `particles_get_current_aabb ... buffer.size()` errors
  and returns an empty AABB: measure bounds on Forward+.

## 4. Materials
3D draw pass: a QuadMesh with a StandardMaterial3D:
- `billboard_mode = BILLBOARD_PARTICLES` (keeps particle rotation/scale), `vertex_color_use_as_albedo = true`
  (the colour ramp arrives as vertex colour), `shading_mode = UNSHADED` for glow, `transparency = ALPHA`,
  `blend_mode = ADD` for light-like layers.
- Streaks: `ParticleProcessMaterial.particle_flag_align_y` + material billboard off, or GPUParticles3D
  `transform_align = TRANSFORM_ALIGN_Z_BILLBOARD_Y_TO_VELOCITY` (what `align: velocity` uses).
- Ground decals (shockwave rings, dust): quad facing +Y, `particle_flag_rotate_y`, no billboard.
- Soft particles (`proximity_fade`) remove hard intersections with the floor (Forward+/Mobile).
- Lit smoke (`shading_mode` per-pixel) catches scene light but costs more; unshaded is the default for VFX.
2D: CanvasItemMaterial `blend_mode` (ADD for glow) and `particles_animation` for flipbooks [2]. For HDR glow
in 2D the project needs `rendering/viewport/hdr_2d` (Forward+/Mobile); otherwise colours clip at 1.0.

## 5. Flipbooks, trails, sub-emitters, collision, turbulence
- Flipbook: material `particles_anim_h_frames/v_frames` (3D: StandardMaterial3D with billboard particles; 2D:
  CanvasItemMaterial `particles_animation`) + process material `anim_speed/anim_offset`. Without the material
  side the whole sheet is drawn on each particle.
- Trails: `trail_enabled` + `trail_lifetime` + a ribbon/tube draw mesh with `use_particle_trails` on its
  material [1]. Not on Compatibility.
- Sub-emitters: `sub_emitter` NodePath on the parent + `sub_emitter_mode` (constant, at end, at collision,
  at start) and amounts on the parent's process material (explosion debris -> ember trails). (V) Rendered on
  Forward+ and Compatibility in our explosion film.
- Collision: GPUParticlesCollision* nodes (box, sphere, SDF, heightfield) inside the visibility box; 3D SDF
  collision is not on Compatibility [4].
- Turbulence: noise-driven wander (`turbulence_enabled`, strength, scale, influence) - fireflies, embers,
  magic. Costs more than plain velocity.
- `emit_particle()` (manual emission from script) is Forward+/Mobile only [1].

## 6. Renderer differences
| | Forward+ | Mobile | Compatibility |
|---|---|---|---|
| GPU particles | yes | yes | yes (since 4.0 GLES3 particles) [5] |
| trails | yes | yes | **no** [4] |
| 3D SDF collision | yes | yes | **no** [4] |
| `emit_particle()` | yes | yes | **no** [1] |
| HDR / bloom on additive | yes | yes (limited range) | LDR, clips at 1.0 |
| soft particles | yes | yes | no depth texture by default |
| pipeline precompilation (4.4) | yes | yes | no [6] |
`fx make` drops trails/soft on Compatibility with a warning and ignores `intensity` in LDR.

## 7. Version gates
`finished`, `amount_ratio`, `interp_to_end` -> 4.2; `use_fixed_seed` / `seed` -> 4.4 [3]. This skill was
verified on 4.7.1.

## 8. Sources
[1] https://docs.godotengine.org/en/stable/classes/class_gpuparticles3d.html
[2] https://docs.godotengine.org/en/stable/tutorials/2d/particle_systems_2d.html ; https://docs.godotengine.org/en/stable/tutorials/3d/particles/index.html
[3] https://docs.godotengine.org/en/4.2/classes/class_gpuparticles2d.html (compared with 4.1 and 4.4 pages)
[4] https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
[5] GLES3 GPU particles commit (2022-11-14): https://remotebranch.eu/Stowage/godot/src/commit/9ce57050a5d12776deedd44fcb82dd5841a56686
[6] https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html
(V) = observed in this skill's testbed / fixtures on Godot 4.7.1, Windows 11, RTX 4060 laptop.
