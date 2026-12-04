# Style Families & Art Direction DNA

Use this reference when initializing `docs/art/art-profile.json` and `docs/art/art-bible.md`. Picking **one** style family and locking its rendering, lighting, linework, and value budget is what separates a real studio game from an AI asset collage.

## 1. Style Family Matrix

| Family ID | Best Genres | Linework | Lighting & Value Key | Surface Craft | AI Slop Traps to Ban |
|---|---|---|---|---|---|
| `hand-painted-rpg` | Roguelite, Action RPG, Deckbuilder, Strategy | Subtle painterly dark-brown contour accents (varied weight) | Top-left warm key + cool slate-teal rim; rich mid-dark key | Visible gouache brushwork, chunky sculpted edges, hammered metal, worn leather | Glossy 3D mobile plastic, photoreal skin/noise, neon purple/cyan sheen |
| `cozy-illustrated` | Cozy sim, Farming, Puzzle, Narrative | Soft warm sepia ink / colored pencil | Soft golden daylight top-left, warm cream shadows (no pitch black) | Matte gouache + subtle watercolor paper grain, rounded friendly shapes | Grimdark shadows, metallic chrome glare, sterile vector app look |
| `dark-gothic-ink` | Dark roguelike, Lovecraftian, Tactics | Heavy confident black brush ink + crisp cross-hatching | Stark high-contrast chiaroscuro, dramatic rim cuts | Woodcut/graphic-novel feel, desaturated slate + 1–2 blood/gold accents | Cute chibi proportions, pastel candy glow, soft muddy airbrush |
| `casual-mobile-25d` | Match-3, Merge, Idle, Mid-core Mobile | Clean dark-saturated colored outlines (never grey) | Bright top-left daylight, crisp white top specular, cheerful pop | Chunky exaggerated proportions, clean readable gradients, high saturation | Muddy browns/greys, tiny fragile details lost on 48px mobile screens |
| `pixel-art` | Indie platformer, Retro RPG, Bullet heaven | 1px dark tinted sel-out outline | Top-left pixel clusters, hue-shifted 3–4 tone ramps | True integer pixel grid (`32px`/`48px`/`64px`), zero anti-aliasing blur | Mixels (inconsistent pixel sizes), blurry painted gradients, soft alpha edges |
| `flat-vector` | Strategy, Minimalist, Card, Stylized Sim | Clean uniform vector edge or crisp lineless cut | Hard-edged 2-tone graphic shadow from upper-left | Bold geometric silhouettes, subtle matte paper grain | Painterly smudge, heavy 3D bevel clutter, photoreal textures |
| `cel-anime` | JRPG, Visual Novel, Gacha Action | Crisp fine dark-tinted ink lineart | Bright upper-left key + sharp cel shadow blocks + crisp rim | Expressive dynamic shapes, clean hue harmony | Muddy oil brush noise, glossy generic AI anime face blur |
| `scifi-hard-surface` | Sci-Fi tactics, Mech, Space sim | Crisp technical panel seams & bevel edge highlights | Cool overhead top-left key + deliberate amber/cyan telemetry rim | Matte composite armor, brushed titanium, purposeful recessed light strips | Random messy greeble noise, unreadable pitch-black hulls, gibberish decals |
| `pbr-texture` | 3D Terrain, Ground tiles, Walls, Props | None (material seams only) | Strictly flat diffuse even overhead light (ZERO directional shadow!) | Uniform tactile grain, seamless wrap-around | Baked cast shadows, corner vignette, obvious repeating landmarks |

## 2. The 4 Cohesion Locks (Never Drift Across Assets)

1. **Light Angle Lock:** Pick ONE light direction for the entire game (default: **top-left 45° key + subtle cool bottom-right rim**). If the hero is lit from the left and the potion icon is lit from the right, players subconsciously feel the game is cobbled together.
2. **Value Compression Rule (Figure vs Ground):**
   - **Backgrounds:** stay in compressed mid-low contrast (roughly 20–65% luminance) with atmospheric haze.
   - **Foreground Characters & Icons:** own the full value range (deep 10% darks + bright 92% specular highlights) and the highest saturation.
3. **Detail Density Budget:** Match micro-detail to the **smallest on-screen size**, not the 1024px preview. An icon shown at `64px` should have **1 primary silhouette + 1–2 secondary forms + 1 focal accent** (the 70/20/10 rule).
4. **Material Consistency:** If brass is warm matte hand-painted gold `#C88D48` with soft highlights on the Style Anchor, every brass buckle, lantern, and frame in the game must use that exact material response.

## 3. Master Style Anchor Design

Before generating any production asset, generate **one 1024×1024 Master Style Anchor** (`--type anchor`) that visually encodes:
- 1 signature prop or micro-vignette from the world,
- 3 tactile material spheres/swatches (e.g. metal, fabric/wood, glowing focal accent) showing the exact brushwork and light direction,
- ZERO text labels or letters.

Once visually approved via `read_file`, lock it with `art profile set-anchor <anchor.png>` and pass it as a reference into every subsequent `image-generator` brief.
