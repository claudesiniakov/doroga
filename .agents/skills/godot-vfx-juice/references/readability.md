# World readability: can the player read the world in a dark or busy scene?

Read this when a game is dark (night, dungeon, horror, ASCII on black), when the owner says "I can't see the hero",
"it's noise on black", "everything is murky", before adding fog or darkness, and in every build audit. Effects live
inside the world: an effect cannot read on a world that does not read. `fx readability` judges gameplay frames
(PNG: a `--shot` series, frames saved by the game, phone screenshots) - no Godot needed.

## 1. Evidence: 8 profitable games (2026-11 study) and our own first run
Only one of the 8 games is truly dark (Last Asylum, LA); its numbers are the only dark-scene evidence, backed by
Gardenscapes' night-mode code (light sources cut out of the night layer). The others are bright and pass trivially.

| Item | What the hits do | k/n |
|---|---|---|
| Black | No true black in gameplay; LA's darkest open areas stay ~24 luma, pale fog lifts the far field (fog 70 vs trees 36) | 3/3 with fog lift it (LA, KS, IC) |
| Light pool | LA: each torch makes one warm pool, centre 146-182 luma, 70-85 at 150-250 px, far field 24-35 at 600-900 px: about 2.5-3x, radius ~23 % of the width; the first action doubles the local light while the frame mean stays | LA (+ GS code) |
| Hero separation | dark outline or hue, not brightness: LA's hero is as bright as the ground (89 vs 99) and reads by a 3-4 px ink outline, a brown shadow and a cooler hue; KR baked black outlines (8.5:1), KS dark outlines, PoK dark outlines; IC by hue (red robe on blue stone) | 6/7; GS's hero has neither (1.6:1) - the exception |
| Targets | marked with light (ring, glow, outline, raise above a dim), never by darkening alone | 8/8 |
| Danger | red / light, never more darkness | 3/3 (PoK, KS, LA) |
| Dims in a dark game | forced tutorial step 0.31, dialogue 0.20 (LA); modal/unlock windows may dim harder (LA unlock ~0.7, GS board 0.847) | LA |

Our first run (ours\bugs.md, a dark ASCII world) breaks every row: near-black prologue frames (B02, mean 2.4), a
beacon over a black gap (B03), 52-69 % of the playfield below 10 luma (B102), a hero that is a red blob with no
outline in no light (B101, B103), hidden for 2 s under a canopy (B11), and tutorial dims of 0.70 that turn the
world black (B28, B80).

## 2. The checks (`fx readability`) and how each threshold was set
Measured on a work copy area-averaged to 540 px wide (a 1080 px phone at arm's length resolves about every second
pixel; frames narrower than 540 are used as they are). Luma = Rec.601, 0-255.

| id | rule | threshold | calibration (2026-11-13) |
|---|---|---|---|
| `near_black` | no black frame outside loading | FAIL: mean < 8 or >= 90 % of pixels < 8 | refs: only loading/cut frames; ours f05-f06 (B02) |
| `mean_floor` | the world is lifted above black | FAIL: mean < 24 | LA gameplay >= 28 (under its 0.31 forced dim); modal/board dims 16-23 (LA unlock, GS board) are UI frames; ours f04, f07-f10 (B01, B03) |
| `black_share` | no true black between things | FAIL > 25 %, WARN > 15 % of pixels < 10 luma | LA gameplay <= 10 %, KR/TS <= 5 %, GS gameplay < 14 %, modal-dim frames 14-20 % (WARN at most); ours run frames 32-97 % (B102) |
| `light_pool` | dark frames (mean < 60): the hero stands in light | disc of 23 % of the width around the hero vs the ring 600-900 px away at 1080: FAIL < 1.5x, WARN < 2.5x | LA calm play 2.6-3.4x, with a dialogue portrait over the frame 2.0-2.2x, ambush 1.8-1.9x; ours 0.5-1.4x (B103) |
| `hero_outline` | an edge between hero and ground on most of his silhouette | per sector (16 around his centre): max(edge band vs just outside, just outside vs ground) >= 30 luma levels (bands of 4 px and 4-24 px at 1080); the MEDIAN sector decides (holes in his mask filled first); dark frames FAIL below; bright frames pass by hue (Oklab distance >= 0.10) else WARN; a hero colour that fills the search box = no separation | ours 6-22 levels in every run-1 frame (B101); synthetic LA-like ink outline 95, the same with a lantern, hand, blade and chest glow 72, gear without outline 14; IC cultist passes by hue (edge 11-26, dE >= 0.18) |
| `hero_visible` | the hero is not hidden | hero blob >= 25 % of its median size over the series | ours f124-f126 (B11); every other run frame passes |
| `dim` | dark frames: tutorial/dialogue dims stay light | frame-to-frame dim (one factor over bright pixels, spread <= 0.35): FAIL > 0.45, WARN > 0.33, unless the dimmed frame is a `--ui` frame | LA forced step measured 0.31 (pass); ours 0.70 at f45, f62, f272 (B80, B28) |

Our first run, 300 frames at 1 fps (99 marked UI: forks, rest, boon, result, hub), hero box 0.3,0.47,0.32,0.21 and
key #a02020: near_black 2 (f05-f06), mean_floor 14, black_share 199 of 201, light_pool 181 FAIL + 14 WARN,
hero_outline 176, hero_visible 23 (prologue shots where the hero is elsewhere, the outpost fly-by, f124-f126), dim 3
(f45, f62, f272). The same command on KR/GS/TS live shots and LA/KS/IC/PoK/BB video tiles: 0 FAIL on gameplay frames.

Exceptions, listed: frames showing a modal, result screen, choice panel or menu are UI frames (`--ui`): they skip the
world checks (not `near_black`). Every reference frame above a threshold was looked at - all were loading, cuts,
modal cards over a dim (PoK gear card, chest, RIP card; LA unlock; BB chest and level-up), letterboxed dialogue
(IC), menus, or GS's match-3 board dimmed 0.847 for a tutorial step. Loading and black cuts are `--skip` frames.

What was NOT calibrated on reference pixels: the outline band width (3-4 px) - the reference stills are video contact
sheets at 0.15-0.31 scale where an outline is under 1 px. `hero_outline` uses the teardown's measured numbers
through synthetic fixtures and fails our frames; treat a bright-scene WARN as a question, not a verdict. A key-colour
mask cannot isolate LA's hero at all: he is the ground's own colour (that is why he needs the ink line), and LA's
clinic figures carry an ink line close to their clothes' colour, so the mask swallows the line. The one reference hero
the mask isolates is IC's red cultist (passes by hue in bright frames).

Why sectors (0.3.2). The key-colour mask holds only the hero's key colour; his own gear is not in it. On our frames
a lantern, the hand holding it, a blade and a glow sprite on his chest sat in the "just outside" ring and lifted its
mean to ~50 next to a real 4 px ink ring (whole-ring edge 21-23, FAIL), and the same gear on a hero WITHOUT an outline
gave the whole ring a false edge (synthetic: 42, PASS). Per sector, the gear decides only its own sectors; the edge
must hold on at least half of the silhouette. What changed on our frames (same commands): first run (no outline,
gameplay frames) 169 of 170 FAIL, median 11 (was 169, 7); after3 audit 22 of 230, median 37 (was 200 + 1 WARN, 24) -
its 1-cell dark halo already rings most of the hero; a 4 px ink line on top: 6 of 20, median 33 (no line: 5 of 20,
35; was 19 of 20 both).
So `hero_outline` PASS says the hero is cut from the ground, not that he reads as a person: a one-tone capsule with
a dark rim passes it. Judge the inside (lit top, dark underside, head apart from shoulders) on close-up frames.

## 3. Running it
```
fx readability --frames <dir|a.png,b.png> [--hero x,y,w,h --hero-color #rrggbb] [--ui 84-96,147] [--skip 0-14]
               [--dark 60] [--hero-tolerance 0.08] [--out <dir>] [--verbose]
```
- Feed gameplay frames at the shipped resolution: 1 frame per second of a real run is enough; numbers in file names
  (`f_084.png`) are what `--ui` / `--skip` ranges match.
- `--hero x,y,w,h`: a generous search box where the camera keeps the hero (fractions of the frame, or source px).
  `--hero-color`: his key colour - the most distinct part of him (cloak, lantern), not a colour the ground shares.
  A two-tone hero takes a list, `#hood,#cloak`: the first colour finds him, the next ones only grow him from it
  through touching pixels (0.3.3), so a dark cloak that shares the night ground's colour still stops at his outline.
  Lightness counts half in the match, so his own shading stays in; check the boxes on the sheet (`--out`).
- Mark choice panels, result screens and modals with `--ui`; loading and black cuts with `--skip`.
- `--out <dir>` writes `readability.json` (per-frame numbers and verdicts) and `readability_sheet.png` (the first 12
  failing frames, hero box drawn) - open the sheet and look before believing the numbers.

## 4. Fixes, in the order the hits use them
1. Lift the floor: ambient light or a pale fog so the darkest open ground sits >= 24 luma; nothing true black.
   ASCII / dithered looks: give the gaps between glyphs a dark ground colour instead of pure black.
2. One warm pool per action area, ~23 % of the width, >= 2.5x the far field; the camera keeps the action inside it.
3. Characters: a 3-4 px dark outline (or rim light) at 1080; a cooler hue than the warm light; a soft tinted shadow
   (alpha 0.2-0.5). Equal brightness with the ground is fine once the outline is there.
4. Keep tall props off the hero (fade/cut out canopies over him), and keep the brightest thing on screen the light
   around him, not the trees.
5. Tutorial and dialogue in a dark game: dim <= 0.31 / 0.20 or none; mark the target with light instead.
6. Danger is red and light, never more darkness.
