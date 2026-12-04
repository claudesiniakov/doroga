# Anti-AI-Slop Art Direction & Authentic Low-Bit Pixel Craft

Why do players immediately spot "AI art" in 0.5 seconds and feel revulsion — even when the image has no extra fingers and clean alpha?

Because of **two fatal tells**:
1. **Pretentious Banal Tropes ("Ask AI for 4 fantasy characters"):**
   - Generic wise bearded old wizard in a brown hood
   - Generic symmetric horned/antlered dark-knight helmet with glowing cyan eyes
   - Generic hooded masked rogue/assassin with a sword strapped to his back
   - Generic symmetric hooded shadow with two round yellow glowing dots ("Jawa mage")
   - Generic glossy MMO potions, symmetric plastic shields, rainbow-colored clutter
2. **Fake Hi-Res AI Pixel Art ("Way too many pixels — no human draws like this"):**
   - AI loves drawing pseudo-pixel art at ~96–160 virtual pixels with 8-tone smooth gradients, soft anti-aliased edges, symmetrical studio rim highlights, and 2000+ unique colors.
   - Real iconic indie pixel games (**Loop Hero**, **Inscryption**, **World of Horror**, **Caves of Qud**, **Into the Breach**, **Blasphemous**, **Fear & Hunger**) NEVER draw like that. They use **strict pixel economy**:
     - **Icons:** `16×16` to `24×24` or `32×32` virtual pixels max (upscaled crisp `nearest` to 256px).
     - **Portraits:** `32×32` to `48×48` virtual pixels max (upscaled crisp `nearest` to 512px) — where EVERY pixel cluster is bold, readable, slightly raw, and deeply expressive!
     - **Palette restraint:** `4–10` deliberate colors per sprite (`--max-colors 8..10`), heavy crushed ink-black negative space (`#080608`), and crisp 1-bit / 4×4 **Bayer stipple dithering** (`--dither bayer`) instead of smooth airbrushed shading.

## Mandatory Bespoke Design Worksheet (Fill BEFORE Writing Any Character/Portrait Prompt!)

Before prompting ANY character, portrait, boss, NPC, or hero icon, NEVER write an archetype name ("wizard", "knight", "rogue", "mage"). Instead define **4 concrete, weird, game-rooted visual hooks**:

| Field | Bad (AI Slop) | Good (Authored Indie Taste) |
|---|---|---|
| **1. Unforgettable Physical Hook / Relic** | "wise old keeper with gray beard and brown hood" | "tall melted brass birdcage-lantern strapped over the face instead of a helmet, tallow wax dripping down one crooked shoulder, one tiny flame tongue peeking through bent iron bars" |
| **2. Intentional Asymmetry & Broken Posture** | "front-facing symmetrical horned knight helmet" | "tilted, cracked masonry watchtower-crown split on the left side, heavy rusted iron jaw-plate bolted crookedly, hollow dark mortar slit leaking cold cyan ash-sparks" |
| **3. Echo the Game's Core Visual Hook** | "smooth fantasy painting pasted over a bold 3D ASCII game" | "stark void-black chiaroscuro shadows carved with 1-bit stipple & ASCII-reminiscent dither hatching, 4–6 restrained tones (void black, bone ash, burnt rust, single lantern-amber glow)" |
| **4. Pixel Economy & Dither** | "detailed pixel art 1024px" (100+ tiny smooth pixels) | "`--pixel-grid 32 --max-colors 8 --dither bayer` — chunky expressive low-res pixels where negative black space does 50% of the drawing" |

## Mechanical Anti-Slop Enforcement in `/game-art` v2.0

1. **`art profile init --family lowbit-indie-pixel`** — locks `pixelGrid: 32`, `maxColors: 10`, stark chiaroscuro lighting, and bans fake hi-res AI pixel art.
2. **`art prompt`** — runs `detectClicheTropes()` automatically and emits `ART WARN cliche_prompt` whenever lazy stock archetypes are detected.
3. **`art process` / `art slice`** — runs `--pixel-grid 24..40 --max-colors 8..10 --dither bayer` to mathematically snap down to a true low-res human pixel grid, quantize to a strict limited palette with crisp 4×4 Bayer stipple, and `nearest`-upscale to exact engine dimensions (`256×256` / `512×512`).
4. **`art check`** — runs `pixel_authenticity` gate: **FAILS** any pixel-art asset with >48–64 unique colors or soft AA edge mush.
5. **`art critic` v2.0** — Blind Art Critic scores `originality_taste` (mandatory **2/2**) and `zero_ai_slop` (mandatory **2/2**) against live gameplay (`--game-context`) — automatically **REJECTS** generic AI fantasy clichés or over-pixeled smooth AI art!
