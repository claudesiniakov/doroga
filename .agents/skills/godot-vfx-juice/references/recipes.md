# Recipes: the spec format `fx make` builds from

Read this when you write or edit a recipe spec (`templates/recipes/*.json`, or the project copy
`res://vfx/<name>.vfx.json`), when `fx make` warns about a field, or when you need an effect that no
recipe covers yet.

## Contents
1. Where specs live and which one wins
2. Top-level fields
3. Layer fields
4. Per-dimension overrides (2D vs 3D)
5. Colours and the palette
6. What the builder decides for you
7. The shipped recipes
8. Writing a new one

## 1. Where specs live and which one wins
`fx make <name>` looks, in order, for: an explicit path (`fx make path/to/spec.json`), the project spec
`res://vfx/<name>.vfx.json`, then the template `templates/recipes/<name>.json`. The first `make` copies the
template into the project as `<name>.vfx.json` - **edit that copy**, it is the project's source of truth and
survives skill updates. `--from-template --force` throws the project copy away and starts again from the
template. Output: `res://vfx/<name>.tscn` (3D) or `res://vfx/<name>_2d.tscn` (2D), a `VfxEffect3D/2D` root
with one GPUParticles child per layer. Never hand-edit the `.tscn`: change the spec and re-make.

## 2. Top-level fields
| field | meaning |
|---|---|
| `name`, `title` | id (file name) and one line for `fx make --list` |
| `category` | `hit` `muzzle` `pickup` `ui` `number` are **small** (duration target `hit_duration_s`, coverage `coverage_hit_max`, film at 60 fps); anything else (`explosion` `heal` `level` `death` `reward` `ambient`) is **big** |
| `kind` | `one_shot` (frees itself after `finished`), `loop` (lives until `stop(true)`), `number` (damage numbers only), `demo` (drives a Juice call so film/measure can show a shader effect) |
| `dims` | `["3d","2d"]`, `["2d"]`... - which outputs make sense |
| `duration` | nominal length; film records `duration + 0.4 s`; loops are filmed for `duration` |
| `stage.height` | height (m) of the spawn point above the floor in the film studio (a hit at chest height = 0.9) |
| `light` | `{color, energy, range, duration, height, delay}` - 3D: an OmniLight3D "Flash" that pops and decays (no shadows); 2D: an additive glow sprite. The cheapest way to make an explosion feel big |
| `numbers` | `[[t, "text", kind], ...]` for `kind: number` (kinds `normal` `crit` `heal` `player` `xp`) |
| `demo`, `demo_params` | `flash` `dissolve` `shockwave` with their parameters |
| `suggest` | `juice` (a call to paste into the game) and `sound` (a brief for the audio skill) - documentation only |
| `$design`, `$...` | notes for humans; keys starting with `$` are stripped before building |

## 3. Layer fields
Ranges are `[min, max]`; a single number means fixed. Units: metres, seconds, degrees.

| field | default | meaning |
|---|---|---|
| `name` | - | node name; also how `sub_emitter.layer` refers to it |
| `texture` | `soft_circle` | generated name (`soft_circle glow hard_circle spark ring star4 smoke_4x4 flame_4x4 slash_arc noise debris pixel`) or a `res://` path (packs: `res://vfx/textures/<pack>/<file>.png`) |
| `amount` | 8 | particles per cycle - counted against `particles_per_effect` |
| `lifetime` | 1 | per particle; range randomises (`lifetime_randomness`) |
| `explosiveness` | 1 for one-shots | 1 = all at once (bursts), 0 = spread over the lifetime (streams) |
| `delay` | 0 | seconds after `play()` this layer starts (timers follow `Engine.time_scale`, so hitstop delays it too) |
| `preprocess` | 0 | seconds simulated on start (loops that must start full). Costs on every spawn |
| `emission` | point | `{shape: point|sphere|sphere_surface|box|ring, radius, inner_radius, extents, axis, offset}` |
| `direction`, `spread` | `[0,1,0]`, 45 | initial direction and cone half-angle |
| `speed` | 1 | initial velocity (m/s) |
| `gravity` | `[0,0,0]` | m/s^2 (real gravity is `[0,-9.8,0]`) |
| `damping` | 0 | linear damping (m/s^2): sparks that "stop dead" need 6-15 |
| `linear_accel`, `radial_accel`, `tangential_accel` | 0 | as in ParticleProcessMaterial |
| `turbulence` | off | `{strength, scale, influence:[a,b], speed_random}` (noise wander) |
| `size` | 0.3 | quad size in metres (2D: x `px_per_m`) |
| `scale` | 1 | per-particle scale range |
| `scale_curve` | none | `[[t, s], ...]` over the lifetime (pop-in `[[0,0],[0.2,1],[1,0]]`) |
| `aspect` | 1 | quad width / height (`spark`: 0.12-0.25 for streaks) |
| `angle`, `spin` | 0 | initial rotation, angular velocity (deg/s) |
| `color` | white | gradient `[[t, colour, alpha], ...]`; colour = hex or `$palette` |
| `hue_variation` | 0 | +-range |
| `intensity` | 1 | HDR multiplier (bloom). **Ignored in LDR** (Compatibility, 2D without `hdr_2d`) - it would clip to white |
| `blend` | `add` | `add` (glow, fire, sparks - disappears on bright backgrounds), `mix` (smoke, dust, solid bits), `premul`, `opaque` |
| `align` | `billboard` | `velocity` (streaks: Z-billboard, Y to velocity), `ground` (decal-like quad on the floor, FACE_Y), `billboard` |
| `flipbook` | none | `[h, v]` frames; `flipbook_speed`, `flipbook_offset` (random start frame), `flipbook_loop` |
| `soft`, `soft_distance` | false | soft particles (fade near geometry); not on Compatibility |
| `lit` | false | lit material (realistic smoke catching the scene light) - unshaded otherwise |
| `trail`, `trail_lifetime` | off | particle trails (Forward+/Mobile only; dropped with a warning on Compatibility) |
| `sub_emitter` | none | `{layer, mode: constant|at_end|at_start|at_collision, frequency, amount, keep_velocity}` - the named layer becomes this layer's sub-emitter (embers from debris) |
| `local_coords` | false | true: particles move with the emitter (auras on a moving unit); false: they stay in the world (trails, weather following a camera) |
| `fixed_fps` | 60 if lifetime < 0.6, else 30 | simulation rate; 30 makes fast sparks step visibly |
| `draw_order`, `randomness`, `flatness`, `speed_scale` | engine defaults | passthrough |
| `one_shot` | from `kind` | override per layer |

## 4. Per-dimension overrides
Any recipe or layer may contain `"2d": {...}` and/or `"3d": {...}`; their keys replace the base keys for that
output. Layer field `dims: ["3d"]` drops the layer from the other output. Typical: ground rings become
billboards in 2D (`"2d": {"align": "billboard"}`), 3D ring emitters become flat boxes in 2D. 2D conversion:
metres x `px_per_m` (profile, default 64), y is flipped (up is -y), `view_2d: "top"` turns vertical motion
into a radial burst and drops gravity.

## 5. Colours and the palette
`"$fire"` reads `palette.fire` from `docs/art/vfx-profile.json`; `"$fire:#ff7a29"` adds a fallback. Keep
meaning stable: `friendly` / `enemy` / `heal` / `magic` / `gold` should mean the same thing in every effect.
`fx profile init` fills accents from `docs/art/asset-profile.json` / `tokens.json` when they exist.

## 6. What the builder decides for you
- **visibility_aabb / visibility_rect** from emission box + travel (speed with damping, gravity, turbulence) +
  size, unioned over layers, grown 5 %. `fx measure` then checks real bounds against it (3D).
- Materials: QuadMesh + StandardMaterial3D (unshaded, vertex colour, billboard particles, blend) in 3D;
  CanvasItemMaterial with particle animation in 2D.
- Sub-emitter wiring, light node, `tail` (time after the last particle), `max_life` safety timer.
- Saved with `emitting = false`; `VfxEffect.play()` calls `restart()` after the node is in the tree (see
  pitfalls: auto-started one-shots never emit `finished` when instanced at runtime).

## 7. The shipped recipes (`fx make --list`)
hit_spark, impact_dust, explosion (flash + fireball flipbook + smoke + debris with ember sub-emitter + sparks
+ ground ring + light), muzzle_flash, heal, pickup_glint, coin_burst, level_up_burst (0.35 s anticipation
gather), death_poof, buff_aura (loop), fire (loop), smoke (loop), fireflies (loop), ambient_dust (loop), rain
(loop), snow (loop), damage_number (kind number), ui_sparkle (2D only), hit_flash / dissolve / shockwave (kind
demo: the shader effects driven by `Juice`).
Not shipped yet (write a spec): slash_trail, projectile_trail, portal, outline (the shader exists:
`shaders/outline_*.gdshader`).

## 8. Writing a new one
Start from the closest recipe; keep 2-5 layers; decide the three phases first (anticipation -> impact ->
dissipation, `principles.md`) and give each phase a layer with its own `delay`. `fx make <name> --film`, look
at the sheet, change one thing, repeat. Budget checks (layers, particles, duration) run on every make.
