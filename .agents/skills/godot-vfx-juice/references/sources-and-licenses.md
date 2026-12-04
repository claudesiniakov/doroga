# Sources and licences: textures, packs, shaders

Read this when the user wants better-looking textures than the generated ones, mentions a pack/asset store/
godotshaders.com, asks "can I use this in my commercial game", or before shipping (credits).

## Contents
1. Default: generated textures (no licence questions)
2. Packs that are safe for commercial games
3. Things to refuse or check
4. How to add a pack (`fx pack`)
5. Credits

## 1. Generated textures
`fx setup` / `fx textures` write procedural PNGs into `res://vfx/textures/` (Node, no downloads): soft_circle,
glow, hard_circle, spark (32x128 streak), ring, star4, smoke_4x4 and flame_4x4 (256 px flipbooks, noise
based), slash_arc (256x128), noise (tiling, for dissolve/scrolling), debris (chunky shard), pixel (8 px for
pixel-art projects). They are part of the project and carry no third-party licence. `fx textures --sheet`
prints a contact sheet. They cover stylized and toon work; realistic smoke/fire wants hand-painted or
simulated flipbooks.

## 2. Safe packs (verify the page at download time; licences can change)
| source | licence | notes |
|---|---|---|
| Kenney Particle Pack https://kenney.nl/assets/particle-pack | **CC0** [1] | 80 files at 512 px; the default recommendation. `fx pack add particle-pack.zip --as kenney-particles` knows its licence |
| Binbun VFX on itch.io (e.g. https://binbun3d.itch.io/magic-projectiles-vfx) | free tiers usually CC0 [2] | **check each page**; paid tiers differ |
| godotshaders.com | per shader: CC0, MIT or GPL v3 [3] | no site-wide default; MIT needs the notice; GPL infects the game |

## 3. Refuse or check
- **GDQuest godot-4-vfx-assets** [4]: code MIT, **art CC-BY-NC-SA 4.0 = non-commercial**. Learn from the code,
  do not ship the textures in a game that may be sold. `fx pack add` refuses paths/ids containing "gdquest".
- Anything with an NC clause: refused by `fx pack add`.
- "Free" without a licence text = not licensed. Ask the author or skip.
- Assets ripped from commercial games: never.
- The agent never downloads packs itself unless the user asks; the user downloads, the skill installs from the
  local zip/folder.

## 4. `fx pack`
```
fx pack add <zip|folder> [--as id] [--license CC0-1.0 --author "Name" --url https://...]
fx pack list
```
Safe extraction (no absolute paths, no `..`, images only, < 8 MB each) into `res://vfx/textures/<id>/`, then
`fx setup` imports them. Recipes reference them as `"texture": "res://vfx/textures/<id>/<file>.png"`.

## 5. Credits
`fx pack add` keeps one line per pack between `<!-- vfx-juice:start -->` and `<!-- vfx-juice:end -->` in the
project's `CREDITS.md` (author, licence, URL). CC0 needs no credit but crediting is good practice; CC-BY
requires it.

[1] https://kenney.nl/assets/particle-pack
[2] https://binbun3d.itch.io/magic-projectiles-vfx
[3] https://godotshaders.com/license/
[4] https://github.com/gdquest-demos/godot-4-vfx-assets
