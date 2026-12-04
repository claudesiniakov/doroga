# Art Bible — <Game Name>

> Single source of truth for 2D game art generation (`game-art` skill). Every `image-generator` brief must inherit this document and chain the locked Master Style Anchor image(s).

## 1. World & Mood
- **Game:** <Game Name>
- **Setting:** <1-2 sentences describing world, era, and tactile signature materials>
- **Style Family:** `<hand-painted-rpg | cozy-illustrated | dark-gothic-ink | casual-mobile-25d | pixel-art | flat-vector | cel-anime | scifi-hard-surface | pbr-texture>`
- **Target Platform:** `<mobile | pc | console | web>`
- **Mood Words:** `<word 1> · <word 2> · <word 3> · <word 4>`

## 2. Visual DNA (Non-Negotiable)
- **Rendering & Craft:** <brushwork / surface finish / edge treatment>
- **Linework:** <outline weight, tint, or lineless rule>
- **Lighting Lock:** <single directional key + rim light angle across ALL assets>
- **Perspective Lock:** <e.g., 3/4 heroic view / top-down 45° / flat orthographic UI>
- **Pixel Grid:** <N/A or 32/64px integer grid>

## 3. Palette Anchors
- `#182030` — Deep world shadow / ground
- `#2B3A4E` — Midtone slate / shadow surface
- `#6E5A4F` — Warm weathered leather / wood
- `#C88D48` — Aged brass / primary metal
- `#F5A623` — Focal lantern gold / primary highlight
- `#52B7A8` — Cool alchemical teal accent / rim bounce
- `#E9DEC9` — Warm parchment / brightest highlight

## 4. Hard Avoids (Instant Reject)
- Generic AI glossy plastic sheen or orange/teal photoreal noise
- Any baked-in text, letters, numbers, runes, or watermarks
- Fake grey/white transparency checkerboards
- Cropped edges or baked cast floor shadows on cutouts
- Mismatched light direction across assets

## 5. Locked Style Anchor References
- `docs/art/anchors/master_style_anchor.png`
