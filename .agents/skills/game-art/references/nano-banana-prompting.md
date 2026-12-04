# Nano Banana (`image-generator`) Game Art Prompting Playbook

Antigravity's built-in `image-generator` subagent (Nano Banana) responds far better to **concrete art-direction briefs and reference images** than to keyword tag-soup.

## 1. Golden Brief Structure (Compiled by `art prompt`)

Every production brief follows 6 crisp blocks:
1. **Reference Anchor Lock:** Explicit file path(s) to the locked Master Style Anchor (and character turnaround if generating poses/portraits) + explicit instruction to match its brushwork, line weight, lighting direction, and material craft.
2. **Concrete Subject & Silhouette:** Name the exact physical object, proportions, materials, wear/patina, and focal accent (e.g., *"A chunky dark-iron lantern relic with riveted brass frame, arched top carry ring, slightly cracked glass panes glowing with warm golden oil flame inside, tiny wisp of pale ember smoke"* — NOT *"cool epic fantasy lantern"*).
3. **Style DNA (from `art-profile.json`):** Medium, brushwork, linework weight, lighting direction (45° top-left key + cool bottom-right rim), perspective lock, and 5–7 target hex palette anchors.
4. **Asset-Class Framing & Aspect Ratio:** Exact framing rules (margins, full-body head-to-boots, mobile 9:16 safe zones, or 90° flat top-down seamless tile).
5. **Chroma-Key Backdrop Contract (Cutouts Only):** Explicit flat, unlit, solid chroma color (`#FF00FF`, `#00FF00`, or `#0000FF`) with zero gradient, zero vignette, zero floor shadow, and zero fake checkerboard.
6. **Hard Exclusions:** Zero text/letters/runes/numbers, zero decorative borders/frames, zero cropped edges, plus style-specific avoids.

## 2. Banned "Slop" Buzzwords (NEVER Use)

Never paste generic prompt junk:
- `masterpiece, best quality, 8k, 4k, ultra detailed, hyperrealistic, trending on artstation, unreal engine 5, octane render, volumetric god rays, cinematic bokeh, award winning`

Why: These tokens override your game's art direction and drag Nano Banana toward generic glossy orange-and-teal plastic illustration with noisy micro-detail that disintegrates at `48–64px`.

## 3. Smart Chroma-Key Matrix

Never ask for a `"transparent background"` or `"PNG with alpha"`. Instead, pick the flat solid chroma backdrop **maximally distant** from the subject's colors:

| Subject Contains | Use Chroma-Key Backdrop | Why |
|---|---|---|
| Green, emerald, teal, cyan, moss, poison, leaves, forest cloak | **Solid Magenta `#FF00FF`** | Zero overlap with subject greens/teals; despill won't touch the subject |
| Pink, purple, violet, magenta, amethyst, crimson/berry | **Solid Lime Green `#00FF00`** | Clean separation from warm/purple hues |
| Warm amber, gold, brass, iron, dark slate, leather, parchment | **Solid Magenta `#FF00FF`** or **Lime Green `#00FF00`** | Both sit far from warm/slate palettes (`art prompt --key auto` picks automatically via CIE Lab ΔE!) |
| Both green AND purple/pink | **Solid Pure Blue `#0000FF`** | Leaves green and magenta untouched |

**Critical Chroma Clause to always keep:**
> *"completely flat, uniform, unlit solid `<color> (<#HEX>)` chroma-key background with ZERO gradient, ZERO vignette, ZERO drop shadow, ZERO cast floor shadow, and ZERO colored bounce tint on the object's edges."*

## 4. Reference-Chaining Recipes

| Workflow | Pass as References | Instruction |
|---|---|---|
| **Style Consistency (Icon / Prop / BG)** | `master_style_anchor.png` | *"Match the exact brushwork, line weight, lighting angle, and material craft of the attached Master Style Anchor."* |
| **Icon Set Unification** | `master_style_anchor.png` + `first_approved_icon.png` | *"Match the exact rendering style, line thickness, angle, and visual scale of both attached reference images."* |
| **Character Expressions / Poses** | `hero_character.png` + `master_style_anchor.png` | *"Keep the exact same character identity, face, cloak, brass lantern, and color palette from `hero_character.png`, changing ONLY the pose/expression to..."* |
| **Targeted Edit (80%+ Good Asset)** | `<raw_asset_to_fix.png>` (+ `master_style_anchor.png`) | *"Preserve the exact composition, brushwork, silhouette, and colors of `<raw_asset_to_fix.png>`. ONLY fix: [specific single defect]."* |

## 5. Runtime Mechanics & Iteration Discipline

### Antigravity `image-generator` Mechanics
- **Output Path:** `image-generator` writes generated files directly into the active conversation's artifact directory and replies with the exact saved file path. Do **NOT** ask it to save into a custom project subdirectory (it has no file-copy/move tools). Instead, feed its returned file path straight into `art process <returned_path> --out <project_path>`.
- **Concurrency & Capacity (`503 MODEL_CAPACITY_EXHAUSTED`):** Invoke **1–2 `image-generator` subagents at a time** sequentially rather than firing 5+ in parallel. If the server reports `503 MODEL_CAPACITY_EXHAUSTED` with a `retryDelay`, wait for the requested delay (via `schedule`, never shell sleep) before retrying once; if capacity remains exhausted, report the server outage honestly to the user instead of fabricating placeholder outputs.

### Iteration Discipline (Max 3 Rounds)

- **Round 1:** Generate with compiled `art prompt` brief + Style Anchor → `art process` → `art check` + `art sheet cutout` → inspect via `read_file`.
- **If 80%+ right with 1–2 localized defects** (stray text, clipped corner, slightly muddy flame, uneven handle): **Edit** the raw image (`--edit`), don't reroll from scratch.
- **If style/perspective/silhouette is fundamentally wrong**: Refine the subject wording or chroma-key color and regenerate (max 3 attempts total; escalate taste trade-offs to owner if still ambiguous).
