---
name: product-design-director
description: "Research, design, Figma-to-code complete UI replacement, implement, and visually verify product-grade UI/UX for web, mobile, desktop, and Three.js games. Primary workflow supports 1-to-1 Figma-driven total UI replacement (Figma MCP / REST API / export), nuclear legacy CSS/icon purge, strict Figma-primitive extrapolation of uncovered screens ('One Designer Test'), multi-viewport Playwright capture + side-by-side contact sheets, HUD touch passthrough verification, Unprimed Blind Figma-Fidelity & UI Critic sign-off, and closed-loop skill-learner integration. Russian triggers: «переделай интерфейс», «сделай по Figma», «перенеси дизайн из фигмы», «убери старый UI», «убери нейрослоп», «сделай продуктовый дизайн», «проверь UI»."
metadata:
  version: 8.0.0
---

# Product Design Director v8.0 — Optical Ink-Parity + 54-Frame Recursive Tree-Diff + Transitions + Pure-Numerical Figma Engine

Work as the Lead Product Designer, Design Systems Architect, Frontend Engineer, and Visual QA Director. **NEVER implement from screenshots alone, NEVER stop at DOM box checks while real glyph pixels sit shifted by OS/2 vs hhea font metrics, NEVER stop at hand-picked rules while unmapped nested children drift, NEVER distort visual Figma boxes to satisfy touch targets (use zero-layout-shift `::after` hit-box extenders), NEVER skip transition/animation frames, NEVER leave any desktop property in unscaled fixed `px` instead of `var(--u)`, and NEVER rely on `1280×714`-only checks.** Treat **100% canonical frame coverage (`frame-coverage` v8.0: 54/54 frames, 3/3 `COMPONENT_SET`, ZERO placeholder-only frames), 100% automatic recursive `tree-diff` across ALL 54/54 frames of both canonical pages (real `node.padding`/`node.gap`, `TEXT` `fontSize`/`lineHeight`, icons/bars, and all 6 loading transition frames), `OPTICAL_INK_PARITY` (`FONT_HHEA_OVERRIDE` verifying `ascent-override`/`descent-override`/`line-gap-override` match font `hhea` tables + pixel-ink `INK_CENTER_Y` vs Figma PNG `≤ 1.5px`), `TRANSITIONS_CHECK` (loading circular wipe origin/radius on Desktop+Mobile, 0px tab height jump, KBM 7-step progression, Pause mute height toggle, Mobile gas expand/collapse), exhaustive `docs/ui/figma-node-map.json` across Desktop `1280×714` + FULL Wide `1920×1080 @1.5x` + Mobile `390×844` (`0` FAIL!), `HUD_NO_OVERLAP` at 1280/1920/390, `NO_TNUM_ON_DISPLAY`, live Playwright `hover`/`pressed`/`active`/`disabled` checks, desktop+mobile `pixel-diff` heatmaps, and Unprimed Blind Critic v8.0 verdicts** — never confident prose — as proof of completion.

## 0. Modes

Choose the mode immediately from the user's request:

| Request looks like | Mode | Behavior |
|---|---|---|
| Figma link provided (`figma.com/design/...`, `figma.com/file/...`), «сделай по Figma», «полностью замени интерфейс на новый дизайн» | **`figma-replace`** *(Primary)* | Full 1-to-1 Figma ingestion, nuclear purge of all legacy UI styles/icons, verbatim Figma copy transfer, strict Figma-primitive extrapolation of uncovered screens, full-matrix Playwright capture, side-by-side sheets, Unprimed Blind Figma-Fidelity Critic, `skill-learner` loop. |
| «проверь UI», «аудит интерфейса», screenshots/URL critique | **`audit`** | Capture/inspect real screens, run `ui-qa.mjs`, report ranked visual/UX/a11y/touch defects. Do not edit code until asked. |
| «предложи дизайн-концепцию», greenfield without Figma | **`concept`** | Research 3–6 real comparable products (`references/design-playbook.md`), produce direction brief & token proposal. |
| «переделай интерфейс» (no Figma supplied) | **`redesign`** | Research → design thesis → clean tokenized implementation → `ui-qa.mjs` capture + Blind UI Critic. |
| «прогони UI QA», «проверь вёрстку и мобилку» | **`verify`** | Run `ui-qa.mjs legacy-check`, `ui-qa.mjs capture --video`, `ui-qa.mjs sheets`, `web-qa.mjs`, `shot=fixes` + inspect all artifacts via `read_file`. |

Use `$skillDir` as the directory containing this `SKILL.md` (`c:\ai-projects\osago-the-game\doroga\.agents\skills\product-design-director`). The CLI is:
`node "$skillDir/scripts/ui-qa.mjs" <command>`

---

## 1. Nine Non-Negotiable Rules

1. **Figma Master Visual Bench First (Zero Coding Before Ingest):**
   In `figma-replace` mode, NEVER write CSS/HTML before extracting the complete Figma visual bench (`docs/ui/figma-bench/*.png`) and Design DNA (`docs/ui/figma-spec.json`).
   - **Tier 1 (Preferred — Installed Figma Plugin / MCP `figma_figma`):**
     1. **MANDATORY:** Read the `figma-design-to-code` skill BEFORE calling `figma_figma:get_design_context`, and pass `skillNames: "figma-design-to-code"`.
     2. Call `figma_figma:get_metadata` on the root page/frames to list EVERY frame & variant in the Figma file.
     3. Call `figma_figma:get_variable_defs` to extract exact Figma Variables / Design Tokens.
     4. Call `figma_figma:get_design_context` (with screenshot!) and `figma_figma:get_screenshot` for every target frame. If a response is flagged sparse, correlate child node IDs with the screenshot and batch-fetch visible child nodes in parallel — NEVER guess from a sparse response.
     5. If motion is present in Figma, call `figma_figma:get_motion_context` (after reading `figma-implement-motion`).
     6. Download EVERY static Figma SVG/PNG asset locally into the project (`public/ui/` or `src/assets/ui/`) via `get_design_context` instructions / `download_assets`. Leave **ZERO** temporary Figma URLs in code; preserve original SVG root `width`/`height` attributes; NEVER redraw, approximate, or substitute Figma assets with generic icons.
   - **Tier 2 (Full-Depth 1-Shot REST API + 100% Mandatory Full-Style Node-Map — Non-Negotiable in v5.0 / L-052 + L-053):**
     1. Run `node "$skillDir/scripts/ui-qa.mjs" figma-dump --url "<url>" --pages "<canonical_page_ids>"` (auto-loads `.env.local`, caches `.qa-ui/figma-raw-full.json` in ONE API call, walks FULL tree without `depth=6` truncation, preserves full `fills/strokes/effects/opacity/padding/gap`, excludes `Drafts` screens while indexing EVERY `COMPONENT_SET` referenced by live instances on canonical pages into `docs/ui/figma-components.json`).
     2. Build `docs/ui/figma-node-map.json` covering **100% of canonical frames** (`frameCoverage`), **every key node on Desktop `1280×714` AND Mobile `390×844`** (`rules` — exact geometry `x/y/w/h/relX/relY`, typography `fontFamily/fontWeight/fontSize/lineHeight/letterSpacing`, AND real visual properties `fill/stroke/backdropBlur/shadow/textColor/opacity/figmaPad/figmaGap/radius/visible/maxLines`), and **every variant of every referenced `COMPONENT_SET`** (`interactiveStates` — live Playwright `hover`/`mousedown`/`disabled`).
     3. Run `node "$skillDir/scripts/ui-qa.mjs" frame-coverage` — MUST return `PASS` (`100%` frames + `100%` `COMPONENT_SET`s covered, `0` unmapped frames).
     4. Work wave-by-wave: for EVERY wave, run `ui-qa.mjs node-diff --wave <w>` (`0 failures`!) → `ui-qa.mjs pixel-diff --wave <w>` (desktop `1280×714` + mobile `390×844` 3-panel `FIGMA 1:1 | LIVE 1:1 | HEATMAP`) → inspect via `read_file` → fix every node/style/pixel mismatch before moving on. **NEVER invent CSS borders, backdrop-blur, darkened fills, shadows, or spacing that do not exist in the Figma node JSON!**
   - **Zero Translucent Double-Compositing & Wide Column Grid Rule (L-046 + L-047):** NEVER overlap two semi-transparent / `backdrop-filter` glass layers (causes muddy dark seams on folder tabs and car tabs). Bind desktop menu/dock/drawer widths to Figma's column grid with proportional `--ui-scale` scaling from `1280×714` up to `1920×1080+` so elements never shrink into tiny boxes on wide monitors. Lock multi-tab containers (`Страховка на год` ↔ `Рейтинг`, `#kbm` steps 1–6) so height NEVER jumps (`|Δh| <= 1px`).
   - **Transparent Raster Chrome Rule (L-041):** Whenever Figma uses a standalone transparent PNG/WebP for glowing chrome (e.g. neon banners, glass dials), measure its alpha bleed bounds and render it at its **exact native aspect ratio** via `::before` negative inset with **`background-color: transparent; border: 0; box-shadow: none;`** on the container — NEVER layer a CSS box/border behind a transparent raster chrome asset or stretch it with non-uniform `background-size`. Always export per-theme SVG icon variants when Figma tints the same icon differently across themes (e.g. icy blue `zap.svg` vs warm red `zap-warn.svg`).
   - **Tier 3 (Fallback — Exported Pack / Browser):** Inspect exported Figma PNGs/SVGs/tokens via `read_file` (or `/browser`). Never fabricate unobserved measurements.

2. **100% Screen Inventory Before Coding (`docs/ui/screen-matrix.json`):**
   Run `ui-qa.mjs inventory` to enumerate **every single `<section class="screen">`, modal, tab, HUD widget, overlay, banner, toast, error/debt/empty state, and viewport (`1280×720`, `390×844`, `844×390`)** in the app. Classify every item explicitly as:
   - `IN_FIGMA` (with exact Figma node ID & reference PNG path in `docs/ui/figma-bench/`), OR
   - `EXTRAPOLATED_FROM_FIGMA` (with exact anchor Figma frame(s) and primitive component recipe).
   Zero screens may be left unclassified or "untouched".

3. **Nuclear Legacy Purge (Zero Stacking, Zero Patching):**
   When replacing an existing UI with Figma, **NEVER layer a 4th stylesheet on top of old CSS** (e.g. never patch on top of `src/style.css` + `src/interface.css` + `src/home.css`).
   - Delete/retire ALL old stylesheets, old CSS custom properties, old hardcoded hex colors, old dark/blue fallbacks, old inline SVGs, and old icon sets.
   - Build ONE clean tokenized CSS architecture directly from `figma-spec.json` (e.g., `src/ui/tokens.css`, `src/ui/base.css`, `src/ui/hud.css`, `src/ui/screens.css`).
   - **Preserve 100% of DOM ID contracts, ARIA semantics, and JS gameplay/test hooks** (`src/main.ts`, `src/shot.ts`, `src/input.ts`, `web-qa.mjs`) — or migrate DOM + TS references atomically so zero mechanics or `shot=` tests break.
   - Record all retired files, tokens, and legacy hexes in `docs/ui/figma-spec.json` (`retiredLegacy`) and prove `0` leaks via `ui-qa.mjs legacy-check`.

4. **Strict Extrapolation Grammar ("One Designer Test"):**
   Every `EXTRAPOLATED_FROM_FIGMA` screen (e.g., `#breakdown`, `#caught` fine/arrest, `#protocol` normal/debt, `#yearReport` with CBR interest, `#kbm` lesson/whyPane, `#station` PVU/charge, `#pause`, `#over`, `#policeCheck`, `#policeOk`, `#loading`, `#iosHint`, mobile landscape `844×390`) MUST be built **exclusively** from the extracted Figma Design DNA:
   - Same color/surface/border/shadow/radius/spacing tokens.
   - Same typography hierarchy (font family, weights, sizes, line-heights, letter-spacing, tabular numbers).
   - Same modal container anatomy (scrim, card padding, close button, eyebrow/title/body rhythm, action footer).
   - Same button variants (Primary / Secondary / Ghost / Danger / Disabled / Focus), data-row style, badge/pill grammar, progress bars, icon pack, and motion curves.
   - **Pass criterion:** An Unprimed Blind Critic looking at `sheet_extrapolation_cohesion_*.png` MUST NOT be able to tell which screens came directly from Figma and which were extrapolated.

5. **Verbatim Figma Copy + Game/Legal Fact Integrity:**
   - On every `IN_FIGMA` screen, transfer **100% of the Figma text copy verbatim** (titles, labels, CTA text, subtitles, hints, formatting, casing), wiring dynamic numbers/counters cleanly into Figma's slots.
   - On `EXTRAPOLATED_FROM_FIGMA` screens, match the exact voice, tone, register («вы»/«ты» as used in Figma), and conciseness of the Figma copy while preserving mandatory domain facts (OSAGO limits `400 000 / 500 000 ₽`, KBM table, KoAP articles `12.37 / 12.25 / 19.3`, CBR rate) and running `game-writer` (`writer lint`) to ensure zero neuroslop on extrapolated text.

6. **Font, Icon & Asset Purity:**
   - Load the exact font family/weights from Figma with full Cyrillic glyph coverage (`@font-face` / bundled WOFF2 or reliable preloaded font) and verify `document.fonts` actually loaded them (never silently fall back to Arial/Segoe UI when Figma uses a specific typeface).
   - Replace `src/icons.ts` and all inline `<svg>` controls with the unified Figma icon family. Zero mixing of old stroke icons with new Figma icons; zero system emojis in HUD/banners.

7. **3D Hero, Mobile Perf, Vertical Mobile Assets & HUD Touch Passthrough (`AGENTS.md` + L-037 + L-042):**
   - Keep the live 3D car and highway visually unobstructed and legible across summer, autumn, and winter scenes.
   - **Never** leave `backdrop-filter: blur(...)` enabled on live 3D touch screens (`#hud`, `#garage.is-renewal`) under `@media (pointer: coarse)`! (Static 2D menus where WebGL is idle with `dc=0` MAY use Figma frosted glass so mobile matches Figma 1-to-1.)
   - **Dedicated Vertical Mobile Backgrounds (`L-042`):** When Figma mobile portrait (`390×844`) uses a tall vertical background node, ALWAYS export that exact vertical background asset (never crop a 2:1 desktop image and mask the bottom half with a solid dark gradient wall!).
   - **Zero `!SHOT` UI Divergence (`L-042` + `L-043`):** NEVER show extra non-Figma header/HUD controls (e.g., `#fsBtn`, `#fsHud`) only when `!SHOT` — Playwright QA and real users MUST see the exact same Figma UI chrome.
   - **Multi-Format Continuous Responsive Ladders & Strikethrough Balance (`L-043`):** ALWAYS strikethrough old wallet balance (`.wallet-top-orig { text-decoration: line-through }`) when a policy is selected; keep menu/color tabs single-line (`white-space: nowrap`) and narrow headers (`<= 380px`) overflow-free down to `320px`; use continuous portrait (`@media (orientation: portrait)`) and landscape (`<= 640px` & `<= 460px`) ladders so tablets (`834×1194`, `1024×768`) and rotated tall/small phones (`667×375`, `854×480`, `1024×471`) NEVER clip CTAs or render portrait full-width pedals over the car.
   - **Default-deny HUD touch passthrough:** `#hud.show > * { pointer-events: none; }` (including decorative overlays like `#policeFlash`, `#banner`, `#toast`, `#comboBadge`), opting ONLY explicit interactive controls (`#pedBrake`, `#pedGas`, `#muteHud`, `#fsHud`, `#pauseBtn` or their Figma equivalents) into `pointer-events: auto`. Always prove `blocked = 0` via `elementFromPoint` grid scan on mobile portrait & landscape.
   - Maintain 60 FPS target and passing `shot=sim`, `shot=nan`, `shot=nanall`, `shot=blink`, `shot=exitsim`, `shot=repair`, `shot=pit`, `shot=fixes`.

8. **Full-Matrix Automated Capture + 1:1 Component Crops + Tall-Phone Real Smoke + Live Video:**
   Never judge a UI redesign from 1–2 screenshots, shrunken thumbnails, or code. Run:
   - `npm run build` (`0` errors)
   - `ui-qa.mjs legacy-check` (`0` legacy leaks)
   - `ui-qa.mjs capture --out .qa-ui --video` (all 30 UI states including `garage_black` × Desktop `1280×720`, Mobile Portrait `390×844`, Mobile Landscape `844×390` + real non-SHOT tall-phone `402×874` DPR 3 smoke + `video_ui_flows.mp4`, enforcing `DOUBLE_BORDER_ASSET = 0`, `STRETCHED_BG_ASSET = 0`, `FIGMA_HERO_CROP_DRIFT PASS`, `FIGMA_HERO_LOWER_ROAD_DRIFT_MOBILE PASS`, `NON_FIGMA_MENU_HEADER_CONTROL = 0`, and `HUD_TOUCH_PASSTHROUGH PASS`)
   - `ui-qa.mjs sheets --figma docs/ui/figma-bench --shots .qa-ui --matrix docs/ui/screen-matrix.json --out .qa-ui/sheets` (builds `sheet_component_crops.png` at native 1:1 scale including full mobile white & black start screens + `sheet_figma_vs_build_*.png` + `sheet_extrapolation_cohesion_*.png` + `sheet_responsive_matrix_*.png`)
   - Open and inspect **`sheet_component_crops.png`** FIRST, plus `tall_phone/*.png`, EVERY generated PNG contact sheet, and `.mp4` video via `read_file`.

9. **Unprimed Blind Figma-Fidelity & UI Critic + Closed-Loop `skill-learner` + `AGENTS.md` Lock:**
   - **No self-approval:** Run `ui-qa.mjs critic-init --dir .qa-ui --figma docs/ui/figma-bench`, then launch a fresh isolated subagent (`invoke_subagent(TypeName="self", Role="Blind Figma UI Critic")`) passing ONLY `.qa-ui/critic-prompt.md` (zero code, zero author commentary).
   - Verify with `ui-qa.mjs critic-check --dir .qa-ui`: **`SHIP` ONLY when `0 blockers` and `0 majors`**.
   - On `FIX_FIRST` / `REJECT` (or owner rejection): record via `skill-learner` (`learn.mjs ingest --domain ui ... --bad <png>` + `learn.mjs compile`), fix every blocker/major, recapture, and re-run the Blind Critic until `SHIP`.
   - On `SHIP`: close lessons via `learn.mjs prove --id <L-XXX> --good <png>`, AND update `AGENTS.md` (UI theme section), `index.html` (`theme-color`, favicon), and `manifest.webmanifest` so the new Figma design is permanently locked as project truth.

---

## 2. End-to-End `figma-replace` Workflow

Follow this exact sequence (read [references/figma-replacement-protocol.md](references/figma-replacement-protocol.md) for templates and schemas):

```
Phase 1: Figma Ingest      → Read figma-design-to-code → MCP get_metadata / get_variable_defs /
                             get_design_context / get_screenshot / get_motion_context → save
                             docs/ui/figma-bench/*.png + download all SVG/PNG assets locally
Phase 2: DNA & Inventory   → Write docs/ui/figma-spec.json (tokens, typography, component grammar,
                             retiredLegacy) + run ui-qa.mjs inventory → classify ALL screens as
                             IN_FIGMA vs EXTRAPOLATED_FROM_FIGMA in docs/ui/screen-matrix.json
Phase 3: Extrapolation     → Write exact component recipes for every EXTRAPOLATED_FROM_FIGMA screen
                             in docs/ui/screen-matrix.json (strictly from figma-spec.json)
Phase 4: Clean Replacement → Delete old CSS/icons → write tokenized CSS + updated index.html /
                             icons.ts / main.ts hooks (verbatim Figma copy on IN_FIGMA screens)
Phase 5: Deterministic QA  → npm run build → ui-qa.mjs legacy-check → ui-qa.mjs capture --video →
                             ui-qa.mjs sheets → web-qa.mjs --video + shot=fixes → inspect via read_file
Phase 6: Blind Critic Loop → ui-qa.mjs critic-init → isolated invoke_subagent → ui-qa.mjs critic-check
                             (loop with skill-learner until SHIP: 0 blockers, 0 majors)
Phase 7: Project Lock      → skill-learner prove → update AGENTS.md theme + meta theme-color/favicon
                             → delete temp .qa-ui/ before git commit
```

---

## 3. CLI Commands (`node "$skillDir/scripts/ui-qa.mjs" ...`)

| Command | Purpose |
|---|---|
| `ui-qa.mjs inventory [--out docs/ui/screen-matrix.json]` | Scans `index.html`, `src/*.css`, `src/icons.ts`, `src/main.ts`; generates/validates the full 24-state screen matrix & legacy inventory. |
| `ui-qa.mjs figma-fetch --url "<figma_url>" --out docs/ui/figma-bench` | Tier-2 REST API fallback (`FIGMA_TOKEN`): fetches frame PNGs & node/style metadata when Figma MCP is unavailable. |
| `ui-qa.mjs figma-dump --url "<figma_url>" --pages "0:1,18:803" [--refresh]` | 1-shot cached full-depth Figma REST dump (auto-loads `.env.local`, handles `429`): outputs `figma-nodes-full.json`, `figma-grid.json`, and `figma-components.json` without `depth=6` truncation. |
| `ui-qa.mjs figma-assets --url "<figma_url>" --nodes "id=file,..." --out public/ui` | Exports exact Figma layers/assets (SVG/PNG 2x/3x) directly from API without approximation. |
| `ui-qa.mjs node-diff [--wave <name>] [--all]` | Deterministic DOM-vs-Figma gate across `1280×714`, `1920×1080`, and `390×844`: checks geometry, transparent price pill, zero double-glass overlap, tab height stability, all 7 KBM steps, no close-button hover, speedometer-calendar mask, and wide-screen column scaling. |
| `ui-qa.mjs pixel-diff [--wave <name>] [--all] [--out .qa-ui/diff]` | Renders exact `1280×714` live shots and builds 3-panel 1:1 `FIGMA | LIVE | AMPLIFIED MAGENTA HEATMAP` strips + MAE/%diff JSON. |
| `ui-qa.mjs figma-specs --url "<figma_url>" [--out docs/ui/figma-nodes.json]` | Legacy shallow extractor (prefer `figma-dump`). |
| `ui-qa.mjs legacy-check [--spec docs/ui/figma-spec.json]` | Deterministic Zero-Legacy Gate: flags retired CSS files, retired hexes/tokens, mobile `backdrop-filter: blur`, raw emojis, and mixed icon systems. |
| `ui-qa.mjs capture --out .qa-ui [--port 4189] [--video] [--viewports desktop,portrait,landscape]` | Captures all 24 UI states across viewports via `?shot=ui&screen=<id>`, checks fonts, overflow, clipped CTAs, touch targets, HUD overlaps, and `HUD_TOUCH_PASSTHROUGH`, and records `video_ui_flows.mp4`. |
| `ui-qa.mjs sheets --shots .qa-ui [--figma docs/ui/figma-bench] [--matrix docs/ui/screen-matrix.json] --out .qa-ui/sheets` | Builds labeled PNG contact sheets (`sheet_figma_vs_build_*.png`, `sheet_extrapolation_cohesion_*.png`, `sheet_responsive_matrix.png`) for `read_file` & Blind Critic. |
| `ui-qa.mjs critic-init --dir .qa-ui [--figma docs/ui/figma-bench]` | Generates neutral `.qa-ui/critic-prompt.md` referencing the rubric, Figma PNGs, contact sheets, mobile shots, video, and anti-refs. |
| `ui-qa.mjs critic-check --dir .qa-ui` | Validates `.qa-ui/critic-verdict.json`; exits `0` (`UI CRITIC RESULT PASS`) ONLY when `verdict === "SHIP"`, `blockers === 0`, `majors === 0`. |

---

## 4. References

| File | Read when |
|---|---|
| [references/figma-replacement-protocol.md](references/figma-replacement-protocol.md) | Executing `figma-replace`: Figma MCP/API ingestion, `figma-spec.json` & `screen-matrix.json` schemas, extrapolation recipes for all 24 `doroga` states, clean-slate legacy purge checklist. |
| [references/figma-fidelity-critic.md](references/figma-fidelity-critic.md) | Used by the Unprimed Blind Figma-Fidelity & UI Critic subagent (6-axis scoring rubric, Blocker/Major definitions, `critic-verdict.json` schema). |
| [references/design-playbook.md](references/design-playbook.md) | Greenfield `concept` / `redesign` without Figma: competitor research matrix, UX heuristics, direction brief. |
| [references/verification.md](references/verification.md) | Running visual, functional, touch passthrough, performance, and regression verification in `doroga` and web apps. |

---

## 5. Output Contract

For every UI implementation or Figma replacement, report:
1. **Figma Coverage:** count of `IN_FIGMA` vs `EXTRAPOLATED_FROM_FIGMA` screens (linked to `docs/ui/screen-matrix.json`) and list of retired legacy files/tokens purged.
2. **Design & Copy Fidelity:** fonts loaded, assets exported from Figma locally, verbatim Figma copy applied, and how each extrapolated screen obeyed the Figma component grammar.
3. **Deterministic Gate Evidence:** exact pass/fail lines from `npm run build`, `ui-qa.mjs legacy-check`, `ui-qa.mjs capture` (fonts, overflow, touch targets, HUD overlaps, `HUD_TOUCH_PASSTHROUGH`), `web-qa.mjs`, and `shot=fixes`.
4. **What You SAW (`read_file`):** concrete visual observations from `sheet_figma_vs_build_*.png`, `sheet_extrapolation_cohesion_*.png`, `sheet_responsive_matrix.png`, and `video_ui_flows.mp4`.
5. **Unprimed Blind Critic Verdict:** `UI CRITIC VERDICT=SHIP`, score `/10`, `blockers=0`, `majors=0`, plus any `skill-learner` lessons ingested/proven and `AGENTS.md` updates applied.
