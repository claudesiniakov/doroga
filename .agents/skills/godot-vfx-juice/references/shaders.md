# Shaders shipped in juice_kit

Read this when you need a shader effect (hit flash, dissolve, outline, shockwave, rim light, scrolling energy,
toon shading), want to apply one by hand, or adapt one to a material that already has a shader.

## Contents
1. Inventory and status
2. Hit flash
3. Dissolve
4. Outline
5. Shockwave (screen space)
6. Fresnel rim, scrolling noise, toon ramp
7. Rules for effect shaders
8. Licences

## 1. Inventory and status
All in `res://addons/juice_kit/shaders/`. "Filmed" = rendered and looked at in the testbed on 4.7.1.
| shader | type | used by | status |
|---|---|---|---|
| `hit_flash_2d` | canvas_item | `Juice.flash` on CanvasItems | filmed (hit_flash demo) |
| `hit_flash_3d` | spatial overlay | `Juice.flash` on meshes (material_overlay) | filmed |
| `dissolve_2d` / `dissolve_3d` | canvas_item / spatial | `Juice.dissolve` | 3D filmed (capsule burns away with a hot edge in ~0.75 s); 2D compiled only |
| `shockwave` | canvas_item, screen texture | `Juice.shockwave` | filmed (refraction ring visible) |
| `outline_2d` | canvas_item | manual | compiled, not filmed |
| `outline_3d` | spatial (inverted hull, next_pass) | manual | compiled, not filmed |
| `fresnel` | spatial, additive | manual (shields, pickups) | compiled, not filmed |
| `scrolling_noise` | spatial, additive | manual (energy, portals) | compiled, not filmed |
| `toon_ramp` | spatial | manual | compiled, not filmed |

## 2. Hit flash
Uniforms `flash_color`, `flash_amount` (0..1). 2D: `COLOR.rgb = mix(tex.rgb, flash_color.rgb, amount)`,
alpha kept, so the sprite silhouette turns white. 3D: an overlay material drawn on top of the mesh's own
materials (`GeometryInstance3D.material_overlay`), so it works with any surface material; it blends
toward `flash_color` with alpha = `flash_amount` (unshaded, blend mix). `Juice.flash` handles both, plus the case of a CanvasItem that already has a
custom material (falls back to `self_modulate`, which can only brighten up to the texture's colour - add the
`flash_amount` uniform to your own shader if you need pure white).
White is the readable default; enemy-specific colours (e.g. red tint on the player when hurt) are fine at
small areas - keep large red flashes out (accessibility).

## 3. Dissolve
Noise threshold with a glowing edge: `progress` 0 -> 1, `edge_width`, `edge_color`, `edge_intensity`,
`noise_scale`, `noise_tex` (the generated `noise.png`). 3D version takes `albedo` / `albedo_tex`; it replaces
the mesh material for the duration (`Juice.dissolve` sets it as `material_override`, copying `albedo_color` / `albedo_texture` from a BaseMaterial3D). Death, teleport,
spawn-in (run progress 1 -> 0).

## 4. Outline
2D: max alpha of the 4 neighbours at `width` px - the sprite needs transparent padding of at least
`width` px or the outline is cut at the texture edge. 3D: inverted hull (vertices pushed along normals by
`width`, front faces culled) as a `next_pass` - needs smooth normals; hard-edged meshes split at corners.
Selection / interactable highlight; keep it out of the hit-flash path (two overlays fight).

## 5. Shockwave
Screen-space distortion: samples `hint_screen_texture` with a radial offset in a ring (`center` in UV,
`radius`, `thickness`, `strength`, `aspect`, optional `crest_tint`). Drawn on a full-screen ColorRect in a
CanvasLayer of the viewport that holds the camera; the centre is the projected world position.
- Reads the screen texture (one copy per frame while active) - fine for occasional big impacts, not for
  every hit.
- On Compatibility the screen texture works but is LDR.
- `reduce_motion` disables it.

## 6. Fresnel rim, scrolling noise, toon ramp
- `fresnel`: additive rim `pow(1 - dot(N, V), power)` x `rim_color` x `intensity`, optional `pulse_speed`.
  Shields, pickups, "selected" glow on a duplicate mesh or as `material_overlay`.
- `scrolling_noise`: UV-scrolled noise (`speed`, `sharpness`, `edge_fade`) on a mesh (cylinder, quad) for
  energy beams, portals, auras. Pair with particles for depth.
- `toon_ramp`: stepped diffuse (`steps`, `shadow_floor`) + rim; for toon projects so effects and characters
  share the same lighting language.

## 7. Rules for effect shaders
- Unshaded + additive for light; mix for matter. `render_mode unshaded, blend_add, depth_draw_never, cull_disabled`
  is the usual particle combination.
- Every distinct shader/material variant is a pipeline to compile: reuse materials, warm them up
  (`VfxWarmup` also warms the flash materials). See `performance.md`.
- Screen-reading shaders (`hint_screen_texture`) and depth-reading ones (soft particles) cost a copy; count
  them.
- 2D projects without `hdr_2d` clip at 1.0: `intensity` > 1 only saturates to white.
- Custom shaders are invisible to the overdraw debug view's vertex displacement (it draws the mesh
  as-is) [1].

## 8. Licences
All shaders here are written for this skill (same licence as the skill). Shaders from godotshaders.com carry
the licence chosen by each author (CC0, MIT or GPL v3 - no site-wide default) [2]: check each page before
copying, and never paste GPL code into a game you do not intend to release under GPL. See
`sources-and-licenses.md`.

[1] https://docs.godotengine.org/en/stable/classes/class_viewport.html (DEBUG_DRAW_OVERDRAW)
[2] https://godotshaders.com/license/
