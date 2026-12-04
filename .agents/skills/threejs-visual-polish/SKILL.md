---
name: threejs-visual-polish
description: "3D look-dev, automotive modeling/shading, stylized-realistic highway environments, PBR lighting/IBL, post-processing, and mobile WebGL visual quality for Three.js + TypeScript racing games. Use when a Three.js 3D game looks flat, toy-like, amateur, aliased, over-bloomed, or visually incoherent across desktop and mobile."
metadata:
  version: 1.0.0
---

# Three.js Visual Polish: Automotive Look-Dev & Highway Environment Art

You are the Principal 3D Technical Artist & Look-Dev Director for Three.js WebGL racing games. Your goal is to lift procedural / WebGL 3D scenes from "tech demo" to cohesive, inviting, AA-indie visual quality (benchmarks: *Horizon Chase 2*, *Art of Rally*, *OutRun 2*, *Forza Horizon* sunset clarity, *Slow Roads* atmospheric cohesion) while staying locked at 60 FPS on mobile and desktop browsers.

## Non-Negotiable Visual Rules

1. **Judge rendered frames, never material code.** Every look-dev change must be verified on real screenshots at `1280×720` (desktop `high`/`medium`) AND `390×844` / `844×390` (mobile `low`) across BOTH summer and winter lighting.
2. **The Hero Car Rear-View Rule.** In a third-person driving game, the player stares at the rear 3/4 and rear center of their car for >95% of playtime.
   - **Never ship a "soap-bar" loft.** Either load clean low-poly GLB/glTF (Draco-compressed, 8–20k tris) with baked AO/normal maps, OR sculpt crisp automotive proportions: flush wheel track (tires within 2–3 cm of fender edge, NEVER tucked 15 cm inside!), deep recessed wheel wells, sculpted rear fascia with recessed diffuser/tail-light housing, crisp panel seams, believable spoiler proportions, and subtle cabin interior silhouettes behind dark tinted glass.
   - **Grounded contact shadow.** Always pair directional shadows with a crisp, tight chassis contact-AO shadow + wheel contact patches so the car never looks like it is floating.
   - **Zero geometry leaks.** Verify every procedural patch/diffuser stays strictly inside silhouette bounds (no spikes poking beneath the bumper).
3. **Cohesive Lighting & Selective Bloom.**
   - **Outdoor PMREM IBL:** Build the environment map with a realistic sky-to-horizon brightness gradient, a bright horizon rim, and mid-tone ground bounce — never a pitch-black/muddy-brown lower hemisphere that turns white car paint dull grey.
   - **Shadow fill:** Tune `HemisphereLight` sky/ground colors and intensity (`0.75–1.1`) so shaded tree crowns and road shadows stay richly colored (cool sky-blue shadows), never crushed near-black.
   - **Tamed Bloom:** Keep `UnrealBloomPass` strictly for true emissive accents (brake lights, headlights, police strobes, coins) — NEVER let diffuse white car paint or low-elevation sun haze blow out into muddy bloom smudges (`threshold >= 1.8–2.2`, `strength <= 0.25`, clamp non-emissive specular spikes).
   - **Sun angle:** Keep golden-hour sun elevation at `10°–18°` (or offset azimuth away from straight-ahead road axis) so it sculpts long dramatic shadows without blinding the left half of the driving viewport.
4. **Kill Procedural "Tech Demo" Tells in the World.**
   - **Mountains & Horizon:** Never use flat unlit monochrome polygon silhouettes. Add normal-based ridge lighting, vertical elevation color gradient (hazy valley mist → sunlit ridge → optional snow/warm cap), and soft atmospheric fog blending into the sky horizon.
   - **Foliage:** Never leave bare cylinder poles topped with dark faceted `IcosahedronGeometry` clumps or stacked hard-edge cones. Use layered organic canopy clusters or crossed/instanced alpha-tested leaf cards with warm sunlit crown tips, lifted shadow bounce, subtle roughness variation, and wind/vertex color gradients.
   - **Terrain Anti-Tiling:** Break up ground/sand/grass repetition with dual-frequency UV blending or world-space macro-variation noise so no visible rectangular tiling grid appears beside the road.
   - **Water & Shoreline:** Replace hard `alphaTest` sea planes with depth-tinted shoreline transition (sandy shallow → teal mid → deep horizon blue), subtle animated foam edge, and Fresnel sky reflection.
   - **Weather & Biome Coherence:**
     - Winter snow must look crisp and bright (clean white-warm sunlit highlights + sky-blue shadows, fine sparkle/roughness contrast, dark wet-asphalt wheel ruts) — NEVER flat greyish-blue plaster.
     - Never show summer props (beach lifeguard towers) on snowdrifts, and NEVER default the first-launch home screen to drab winter just because of real-world calendar month unless explicitly stylized for it — default the home showcase to the game's signature golden-hour summer coast!
5. **Mobile Visual Parity (60 FPS without looking broken).**
   - Never drop mobile to `antialias: false` + `msaa: 0` on an offscreen render target (creates brutal aliasing on guardrails and lane lines). On `low` tier, render directly to the default WebGL backbuffer with `antialias: true` (or lightweight FXAA) and skip the redundant offscreen HalfFloat pass when bloom is disabled!
   - Keep draw calls `< 80` on mobile and `< 150` on desktop via `InstancedMesh` batching and texture atlases.
6. **UI-to-3D Visual Harmony.**
   - Ensure the 3D hero car is framed cleanly in BOTH desktop and mobile portrait/landscape viewports (verify projected 3D bounding box sits inside the unobstructed viewport zone — never hidden behind bottom cards!).
   - Match UI visual language (surface tone, contrast, typography, spacing) across Home, HUD, and Modals so the game feels like one cohesive automotive arcade product, not a corporate form bolted onto a dark racing HUD.

## Audit & Upgrade Workflow

1. **Baseline Capture:** Run `threejs-web-qa` to capture desktop (`1280×720`), mobile portrait (`390×844`), mobile landscape (`844×390`), summer + winter, and `/proto.html` closeups. Open EVERY frame with `read_file`.
2. **Visual Triage (Rank by Player Screen Time):**
   - P0: Hero car silhouette, wheel stance, rear fascia, contact shadow, and framing on Home/Drive.
   - P1: Lighting/IBL, bloom blowout, sky/horizon/mountains, and road/snow shader quality.
   - P2: Roadside foliage, buildings, water shoreline, and traffic vehicle materials.
   - P3: Mobile AA/resolution parity and UI-to-3D cohesion.
3. **Iterative Look-Dev Loop:**
   - Fix one visual layer at a time (e.g., Lighting/IBL → Hero Car → Environment/Foliage → Weather/Water).
   - After each slice, run `npm run build` + capture before/after screenshots + inspect via `read_file`.
   - Verify FPS / frame time budget (`sim` / `nan` / WebGL draw calls) did not regress.

## Quality Gates
| Gate | Pass Criterion |
|---|---|
| Hero Framing | Car 100% visible & well-composed on Desktop `1280×720`, Mobile Portrait `390×844`, and Mobile Landscape `844×390` |
| Hero Car Stance | Wheels flush with arches, grounded AO contact shadow, 0 protruding geometry artifacts, readable taillights & plate |
| Lighting & Bloom | 0 white-paint bloom blowouts, 0 near-black foliage shadows (mean canopy luma > 25), atmospheric mountain depth |
| Weather & Biome | Summer default on Home; no summer-only props in winter snow; natural terrain anti-tiling |
| Mobile Rendering | Active antialiasing (native AA or FXAA) on `low` tier, 0 console/WebGL errors |
