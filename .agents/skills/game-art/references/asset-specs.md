# Game Asset Production Specs & Dimensions

Use these production dimensions, aspect ratios, fill targets, pivots, and safe zones whenever compiling prompts (`art prompt`) or normalizing outputs (`art process`). Project rules override defaults.

## 1. Asset Spec Table

| Type (`--type`) | Default Output Size | Generation Aspect | Cutout Alpha? | Target Fill (`--fill`) | Pivot (`--pivot`) | Smallest Test Size | Perspective & Framing Rule |
|---|---|---|---|---|---|---|---|
| `icon` | `256×256` (or `128`/`512`) | `1:1` | **Yes** | `0.78` (`64–88%`) | `center` | `48px` | Iconic 3/4 tilted hero angle, generous margin on all 4 sides, zero cast shadow |
| `character` | `512×768` (or `512×512`) | `2:3` (or `1:1`) | **Yes** | `0.84` (`70–92%`) | `bottom` | `64px` | Full body head-to-boots, 3/4 facing right, zero pedestal/floor/shadow |
| `portrait` | `512×512` (or `512×640`) | `1:1` / `4:5` | No | `0.85` | `center` | `64px` | Head & shoulders bust, eyes on upper third, calm world backdrop, zero UI frame |
| `prop` | `512×512` (or `256×256`) | `1:1` | **Yes** | `0.80` (`62–90%`) | `bottom` | `64px` | Match world camera angle (3/4 or side-view), grounded base, zero floor patch |
| `bg_portrait` | `1080×1920` | `9:16` | No | `1.00` | `center` | `96px` | Full-bleed mobile vertical stage; **HUD safe zones**: top 18% calm, bottom 28% dark/calm |
| `bg_landscape` | `1920×1080` | `16:9` | No | `1.00` | `center` | `96px` | Full-bleed desktop/console; atmospheric depth, lower contrast than gameplay sprites |
| `tile` | `512×512` or `1024×1024` | `1:1` (POT) | No | `1.00` | `center` | `64px` | Strictly 90° top-down orthographic, flat diffuse light, seamless wrap on all 4 edges |
| `ui_frame` | `512×512` | `1:1` | **Yes** | `0.88` (`76–94%`) | `center` | `64px` | Symmetric flat front orthographic 9-slice panel, clean straight stretch bands, zero text |
| `store_icon` | `1024×1024` | `1:1` | No | `1.00` | `center` | `48px` | Full-bleed square; single bold focal subject inside inner 78% rounded-corner safe circle |
| `anchor` | `1024×1024` | `1:1` | No | `1.00` | `center` | `96px` | Style Bible reference board (signature prop + world vignette + 3 material spheres), zero text |

## 2. Mobile Portrait Background Safe Zones (`bg_portrait` 9:16)

Mobile portrait games overlay critical UI on top of battle/hub backgrounds:
- **Top `0–18%`:** Status bar / notch safe area, HP/resource HUD, stage header → keep softly lit, atmospheric, low detail.
- **Middle `18–72%`:** Playable stage / hero & enemy focal zone → place readable midground clearing and depth cues here, keeping background contrast lower than character silhouettes so sprites pop.
- **Bottom `72–100%`:** Action cards, skill buttons, bottom navigation / thumb zone → keep darker, uncluttered ground plane or soft vignette so HUD icons and buttons stay crisp.

## 3. Cutout Visual-Weight Normalization

A common amateur defect is icons with wild size jumps (a tiny ring next to a giant shield touching the canvas edges).
- Always run `art process --trim --fill 0.78 --pivot center` for every icon in a set so all items share identical padding and visual mass.
- For standing characters/enemies, use `--pivot bottom --fill 0.84` so feet align cleanly on the same ground baseline (`y = height - margin`) across the entire roster!

## 4. Pixel Art Integer Grid Rule

AI generators paint high-res "faux pixel art" with uneven pixel sizes (mixels) and anti-aliased edges.
- Always pass `--pixel-grid 32` or `--pixel-grid 64` to `art process`: it snaps the trimmed cutout onto a clean integer pixel grid with hard binary alpha (`0` or `255`), then upscales via crisp `nearest-neighbor` (or exports at native 1× size if `--size 64x64`).

## 5. Godot / Unity Import Hints
- **Godot 4 (Painted/HD 2D):** keep `compress/mode = VRAM Compressed` for large backgrounds/tiles; use `Lossless` for crisp UI icons and small sprites; enable `mipmaps` for icons scaled below 50%.
- **Godot 4 (Pixel Art):** `TextureFilter = Nearest`, disable mipmaps, `Lossless` compression.
- **Godot 4 (Tiles):** enable `Repeat = Enabled` on CanvasItem/Material and verify `art check --tile` + `art sheet tile` (2×2 wrap) before importing.
