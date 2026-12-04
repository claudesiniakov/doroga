# Visual QA Rubric & AI Slop Diagnostic Catalog

Never approve a generated image from its filename, raw preview alone, or passing CLI numbers alone. Open every `ART SHEET` PNG via `read_file` and score it rigorously.

## 1. Seven-Axis Visual Rubric (0–2 Each, Max 14)

- **Ship threshold:** `>= 11/14` AND **0 Blockers** AND `0 FAIL` from `art check`.
- **9–10/14:** Targeted edit (`art prompt --edit`) or post-process fix (`--tolerance`, `--despill`, `--fill`) before shipping.
- **`<= 8/14` or any Blocker:** Reject and regenerate/edit.

| # | Axis | 2 (Ship-Ready) | 1 (Needs Polish) | 0 (Reject) |
|---|---|---|---|---|
| 1 | **Style Cohesion** | Indistinguishable from Style Anchor and sibling assets; same brushwork, line weight, palette family | Minor saturation/line-weight drift noticeable in lineup | Looks like a different game / mixed art families |
| 2 | **Silhouette & Small-Size Readability** | Unmistakable at `48px`/`64px` AND as a solid white silhouette; clear 3-value contrast | Readable at `128px` but slightly busy at `48px` | Turns into unreadable mud at HUD size |
| 3 | **Cutout & Alpha Cleanliness** | Crisp edges on Dark BG, Light BG, and Checkerboard; 0 halo, 0 specks, 0 interior holes missed | Tiny 1px faint fringe visible only on one extreme background | Opaque box, fake checkerboard, heavy green/pink halo, or jagged bite marks |
| 4 | **Lighting & Perspective Lock** | Matches game light angle (e.g. top-left warm key) and camera perspective cleanly | Slight ambient softness or minor angle variance | Opposite light direction or clashing camera perspective |
| 5 | **Craft & Anatomy Integrity** | Solid believable construction, clean handles/hands/faces, intentional asymmetry or clean symmetry | Minor nitpick invisible at gameplay scale | Extra fingers, melted weapons, broken perspective, warped face |
| 6 | **Zero AI-Slop / Hallucinations** | Zero unintended text/runes, zero frames/watermarks, tactile craft free of generic plastic gloss | Minor decorative clutter | Gibberish letters, painted UI border, glossy AI plastic, fake bokeh |
| 7 | **Game-Context Fit** | Pops cleanly over game background (`art sheet context`); respects HUD safe zones on BGs | Slight figure-ground contrast tension | Disappears into background or clutters HUD/thumb zone |

## 2. Instant Blockers (Automatic Reject / Fix First)

1. **Baked-in Fake Checkerboard** (`fake_checkerboard FAIL`).
2. **Opaque Square Backdrop on a Cutout Asset** (`transparency FAIL`).
3. **Cropped Silhouette** — head, weapon tip, hat, or handle sliced by canvas edge (`edge_clipping FAIL`) OR razor-flat sliced top/side preserved inside padding from a raw spritesheet cell (`flat_edge_truncation FAIL`).
4. **Visible Chroma Halo / Fringe** on dark or light game backgrounds (`alpha_halo FAIL` or visible ring on `art sheet cutout`).
5. **Gibberish AI Text / Watermark / Fake UI Border** anywhere inside the art.
6. **Severe Style Outlier in Lineup** — e.g. photorealistic render next to hand-painted icons.
7. **Visible Seam on Tileable Texture** (`tile_seam FAIL` or obvious cross line on `art sheet tile` 2×2).
8. **Off-Center Portrait Inside Circular Medallion** (`circular_avatar_fit WARN/FAIL`) — e.g. wide hat brim pushes face off-center or cut shoulders float awkwardly inside a flat circle.
9. **Flat Engine-Primitive Skill/Portrait Sockets** — combat skill buttons and dialogue portrait medallions MUST use crafted illustrated frame/socket art in the game's style rather than bare flat `StyleBoxFlat` circles.

## 3. Defect → Exact Repair Action Map

| Observed Defect | Exact Repair |
|---|---|
| Fake grey/white checkerboard | Regenerate with explicit flat chroma-key (`art prompt --key auto`), never ask for "transparent background" |
| Green/magenta ring around edges | Increase despill/tolerance (`art process --tolerance 34 --feather 58 --despill`), or re-gen using opposite chroma color if subject shares key hue |
| Interior hole still colored (e.g. inside lantern handle) | Re-run `art process --remove-holes true --tolerance 32` |
| Sword tip / hat clipped at border | Targeted edit (`--edit raw.png --fix "zoom out slightly so entire object has wide empty chroma margin on all 4 sides"`) |
| Icon looks tiny or oversized vs siblings | Re-run `art process --trim true --fill 0.78 --pivot center` on all icons in the set |
| Muddy noise at `48px` | Simplify silhouette & boost 3-value contrast via targeted edit or prompt simplification (fewer micro-ornaments, bolder main shape) |
| Gibberish text on potion label / banner | Targeted edit: `"remove all letters/runes/text completely, leave smooth aged parchment/metal texture"` |
| Background steals focus from hero | Darken/soften contrast in prompt (`"lower contrast atmospheric midground, calm darker bottom 28% ground"`) |
