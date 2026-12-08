# Figma-First Complete UI Replacement Protocol (`figma-replace`)

Use this reference whenever the user provides a Figma design link or exported Figma kit to replace the entire interface of `doroga` (or any web/Three.js game) 1-to-1 with zero legacy UI leftovers.

---

## 1. Three-Tier Figma Ingestion

### Tier 1 (Primary): Installed Figma Plugin / MCP (`figma_figma`)
1. **Mandatory prerequisite:** Read `figma-design-to-code` (`SKILL.md`) before calling `figma_figma:get_design_context`, and pass `skillNames: "figma-design-to-code"`.
2. Parse the Figma URL:
   - `https://www.figma.com/design/<fileKey>/<name>?node-id=<A>-<B>` → `fileKey`, `nodeId = "A:B"` (convert `-` to `:`).
   - If no `node-id` is in the URL, query the root document/page via `figma_figma:get_metadata` to enumerate every top-level frame/section/page.
3. **Collect the full visual & token truth BEFORE coding:**
   - `figma_figma:get_metadata` → complete tree of frames, responsive breakpoints (Desktop / Mobile Portrait / Mobile Landscape), modals, HUD variants, and component sheets.
   - `figma_figma:get_variable_defs` → exact Figma Variables (color primitives, semantic tokens, spacing, radii, typography tokens).
   - `figma_figma:get_design_context` + `figma_figma:get_screenshot` for **every** top-level screen and component frame.
   - **Sparse-response rule:** If `get_design_context` flags a frame as sparse, correlate its child node IDs against the screenshot and batch-fetch visible child nodes in parallel until you have high-fidelity specs for every visible element.
   - `figma_figma:get_motion_context` (after reading `figma-implement-motion`) whenever the file defines transitions/animations.
4. **Save the Figma Master Visual Bench locally:**
   - Save/copy every Figma reference render to `docs/ui/figma-bench/<screen_id>.png` (and `<screen_id>_mobile.png` when mobile frames exist).
   - Download EVERY static image/SVG asset referenced by Figma into `public/ui/` (or `src/assets/ui/`) following `get_design_context` / `download_assets`.
   - **Zero temporary Figma URLs:** Confirm no `figma-alpha-api` / `s3.amazonaws.com` / `figma.com` asset URLs exist anywhere in code.
   - **Zero SVG distortion:** Preserve original SVG `width`/`height`/`viewBox` attributes and exact asset placement; never redraw or replace Figma icons with hand-coded placeholders.

### Tier 2 (Fallback): Figma REST API (`FIGMA_TOKEN`)
When Figma MCP is unavailable or signed out, use the built-in CLI fallback:
```powershell
$env:FIGMA_TOKEN = "<personal-access-token>"
node .agents/skills/product-design-director/scripts/ui-qa.mjs figma-fetch --url "<figma_url>" --out docs/ui/figma-bench
```
This downloads rendered PNG frames (`2x`) and raw node/style metadata (`figma-raw.json`) into `docs/ui/figma-bench/`.

### Tier 3 (Fallback): Exported Pack / Browser
If neither MCP nor API token is available, inspect user-exported PNGs/SVGs/JSON tokens placed in `docs/ui/figma-bench/` via `read_file` (or capture public view links with `/browser`). Never fabricate unseen values.

---

## 2. Extract Design DNA (`docs/ui/figma-spec.json`)

After inspecting ALL Figma frames and variables, write `docs/ui/figma-spec.json`. Every CSS token, extrapolated screen, and `legacy-check` gate reads from this single source of truth:

```json
{
  "version": "1.0",
  "figmaUrl": "https://www.figma.com/design/...",
  "capturedAt": "2026-12-08",
  "fonts": {
    "display": { "family": "Example Display", "weights": [600, 700, 800], "source": "public/fonts/..." },
    "body": { "family": "Example Sans", "weights": [400, 500, 600, 700], "source": "public/fonts/..." },
    "mono": { "family": "Example Mono", "weights": [600, 700], "tabular": true }
  },
  "tokens": {
    "color": {
      "surfacePrimary": "#...",
      "surfaceSecondary": "#...",
      "surfaceScrim": "rgba(...)",
      "hudBg": "rgba(...)",
      "inkPrimary": "#...",
      "inkSecondary": "#...",
      "inkMuted": "#...",
      "accentPrimary": "#...",
      "accentHover": "#...",
      "borderSubtle": "...",
      "borderStrong": "...",
      "statusSuccess": "#...",
      "statusWarning": "#...",
      "statusDanger": "#..."
    },
    "radius": { "xs": "6px", "sm": "10px", "md": "16px", "lg": "24px", "pill": "999px" },
    "shadow": { "card": "...", "modal": "...", "cta": "...", "hud": "..." },
    "spacing": { "unit": 4, "panelPad": "24px", "gapSm": "8px", "gapMd": "14px", "gapLg": "20px" },
    "motion": { "fast": "140ms cubic-bezier(...)", "modal": "220ms cubic-bezier(...)" }
  },
  "componentGrammar": {
    "modal": "Exact surface, border, radius, padding, header/eyebrow/title/body spacing, close button placement, primary+secondary button footer.",
    "primaryButton": "Exact height, radius, fill/gradient, border, shadow, typography, hover/active/disabled states.",
    "secondaryButton": "Exact height, radius, fill, border, ink, hover/active states.",
    "dangerButton": "Exact danger treatment derived from Figma statusDanger.",
    "dataRow": "Exact key-value metric row height, divider, left label style, right tabular-nums value style.",
    "badge": "Exact pill/chip height, padding, font size, weight, border/fill semantics.",
    "progressBar": "Exact track height, radius, background, fill gradient/color, danger threshold styling.",
    "tabs": "Exact segmented/tab container fill, active tab elevation/fill, inactive ink.",
    "icons": "Exact asset directory (public/ui/icons/) + stroke/fill/size rules from Figma."
  },
  "copyVoice": {
    "register": "вы",
    "casing": "Sentence case / UPPERCASE badges as in Figma",
    "rules": "Verbatim copy on all IN_FIGMA screens; matching brevity and tone on EXTRAPOLATED screens."
  },
  "retiredLegacy": {
    "files": ["src/style.css", "src/interface.css", "src/home.css"],
    "tokens": ["--ui-paper", "--ui-glass", "--ui-soft", "--ui-pale", "--ui-blue", "--ui-sky", "--home-accent"],
    "colors": ["#ff8a3d", "#ffc06a", "#ff7a2f", "#ffb35c", "#005fb7", "#2ea8f6", "#0c2647", "#f4efe8"],
    "selectors": [".car-card", ".slot", ".paper"]
  }
}
```

> **Note on `retiredLegacy.colors`:** Remove any color from `retiredLegacy.colors` ONLY if the new Figma design explicitly uses that exact hex value! Any old color NOT present in the new Figma palette stays banned so `ui-qa.mjs legacy-check` catches every leak.

---

## 3. Complete `doroga` Screen & State Coverage Matrix (`docs/ui/screen-matrix.json`)

Run `ui-qa.mjs inventory --out docs/ui/screen-matrix.json` first. Every one of the **24 UI states** below MUST be mapped to either `IN_FIGMA` or `EXTRAPOLATED_FROM_FIGMA` before writing code:

| # | State ID (`?shot=ui&screen=...`) | DOM Root | What Must Be Styled & Verified |
|---|---|---|---|
| 1 | `loading` | `#loading` | Brand lockup, loader progress bar, loading status text |
| 2 | `garage_insurance` | `#garage` | Top nav, tabs, wallet, audio/fs buttons, hero car framing, color swatches, year goal card, KASKO & OSAGO option cards, KBM meta row, bottom wallet summary, primary launch CTA (`#go`) |
| 3 | `garage_renewal_damaged` | `#garage` | Year 2+ renewal mode: `#yearEscalation` card, `#kaskoRepairBar` damaged-body gate, locked/affordable badges, `#homeMode` |
| 4 | `garage_records_empty` | `#garage` | «Рекорды» tab empty state |
| 5 | `garage_records_full` | `#garage` | «Рекорды» tab populated Top-100 table with sticky header & scroll |
| 6 | `hud_summer` | `#hud` | Desktop/Portrait/Landscape live HUD on sunny highway: fuel/battery bar, body HP bar, calendar + year progress, coins pill, insurance chips, mute/fs/pause buttons, speedometer + odometer drums, desktop/touch control hints, mobile pedals |
| 7 | `hud_winter` | `#hud` | Same HUD readability over bright snow/overcast 3D background |
| 8 | `hud_police_siren` | `#hud` | Active `#policeFlash`, `#banner` (exit/warning), `#comboBadge` (near miss), `#toast` notification, `#hudNote` — plus `HUD_TOUCH_PASSTHROUGH` check |
| 9 | `pause` | `#pause` | Pause modal: Resume, End Run, Volume slider + mute, Graphics Quality segmented control, Camera Shake segmented control, `#buildTag` |
| 10 | `police_check` | `#policeCheck` | DPS inspection choice modal (Stop vs Flee) |
| 11 | `police_ok` | `#policeOk` | DPS documents verified positive modal |
| 12 | `protocol_normal` | `#protocol` | DPS fine protocol modal (re-styled strictly in the new Figma modal/document grammar — NEVER leave the old mismatched legacy `.paper` style if Figma changed the visual language!) |
| 13 | `protocol_debt` | `#protocol` | DPS protocol with negative balance / debt warning highlight |
| 14 | `caught_fine` | `#caught.is-fine` | Chase stopped (1st/2nd offense): fine breakdown list (`#caughtFines`), KoAP article, debt note, Continue CTA |
| 15 | `caught_arrest` | `#caught` | Chase arrested (3rd offense / crash): danger heading, 15-day arrest KoAP article, Restart CTA |
| 16 | `station_repair_pvu` | `#station` | Service station «Ремонт» tab with big gauge, PVU free OSAGO voucher row (`#stPvuRow`), coins/price rows, Full / +10% / Leave buttons |
| 17 | `station_charge` | `#station` | Service station «Заряд» tab (battery gauge, low-charge / End Run button visibility) |
| 18 | `breakdown_paid` | `#breakdown` | Breakdown / tow truck modal (paid tow + minimum repair + insufficient-coins state) |
| 19 | `breakdown_kasko` | `#breakdown` | Breakdown / tow truck covered by KASKO (0 coins / free tow badge) |
| 20 | `over_total` | `#over` | Run over summary: total loss / out of charge, payouts breakdown (OSAGO / KASKO / own victims / own service), reward, KBM next year, Play Again + Home buttons |
| 21 | `over_record` | `#over` | Run over with `#recordForm` nickname input + validation status message |
| 22 | `year_report_debt` | `#yearReport` | 365-day year-end report: km, crashes, coins, bonus, CBR debt interest danger row (`#yearDebtInterestRow`), new KBM, next-year preview, auto-progress bar |
| 23 | `kbm_lesson` | `#kbm` | Interactive OSAGO pricing wizard: close X, step counter, formula pills (`#osagoFactors`), explanation, game value highlight, collapsible factor/KBM table (`#kbmTable`), Back/Next/Skip |
| 24 | `kbm_why` | `#kbm` | «Почему изменился КБМ» modal pane with close X and confirm button |

### Extrapolation Recipe Rules (For Every `EXTRAPOLATED_FROM_FIGMA` State)
When Figma does not draw one of the states above:
1. Pick the closest **Anchor Frame** from `IN_FIGMA` (e.g., an existing modal frame in Figma anchors `#pause`, `#policeCheck`, `#policeOk`, `#protocol`, `#caught`, `#station`, `#breakdown`, `#over`, `#yearReport`, `#kbm`).
2. Compose the screen ONLY from documented tokens & primitives in `docs/ui/figma-spec.json`:
   - **Never invent new border-radii, new font sizes, new grays, new accent colors, new shadows, or new button shapes.**
   - **Document-style modals (`#protocol`):** Adapt using Figma's card/surface/border/badge/monospaced-number tokens so it reads as an official protocol *inside the Figma world* rather than a jarring leftover from a different UI.
   - **Data-dense modals (`#over`, `#yearReport`, `#station`, `#kbm`):** Use Figma's exact key-value row rhythm, pill/badge hierarchy, table header/row border tokens, and scrollable container max-height (`max-height: calc(100dvh - 32px - var(--safe-t) - var(--safe-b))`) so mobile portrait & landscape never clip CTAs.
   - **Mobile Landscape (`844×390`):** If Figma only includes Desktop (`1280×720`) and Mobile Portrait (`390×844`), extrapolate Landscape using the exact Figma compact HUD/modal tokens with two-column modal grids or compact vertical padding so primary CTAs always fit inside 390px height without clipping.

---

## 4. Clean-Slate Replacement Checklist (Zero Legacy Guarantee)

1. **Audit all DOM IDs & dynamic classes before touching HTML/CSS:**
   - Keep every element ID queried by `src/main.ts`, `src/input.ts`, `src/shot.ts`, and `web-qa.mjs` (`#gl`, `#touch`, `#loading`, `#garage`, `#hud`, `#pause`, `#policeCheck`, `#policeOk`, `#caught`, `#station`, `#breakdown`, `#over`, `#yearReport`, `#protocol`, `#kbm`, `#go`, `#insOsago`, `#insKasko`, `#pedBrake`, `#pedGas`, `#muteHud`, `#fsHud`, `#pauseBtn`, `#policeFlash`, etc.), OR update every consumer atomically and verify with `npm run build` + `shot=fixes`.
2. **Delete old CSS layers completely:**
   - Remove `src/style.css`, `src/interface.css`, `src/home.css` (and their imports in `src/main.ts`).
   - Replace with a clean modular Figma-token layer:
     - `src/ui/tokens.css` — 1-to-1 CSS custom properties from `docs/ui/figma-spec.json` + `@font-face` declarations + safe-area insets.
     - `src/ui/base.css` — resets, `#gl`, `#touch`, `.screen` visibility transitions, shared Figma primitives (buttons, panels/modals, tabs, rows, badges, inputs, sliders, progress bars, tables).
     - `src/ui/home.css` — `#loading`, `#garage` (Insurance & Records slides, launch bar, responsive Desktop/Portrait/Landscape).
     - `src/ui/hud.css` — `#hud` with strict default-deny pointer passthrough (`#hud.show > * { pointer-events: none; }`), top telemetry, speedo/odometer, banners/toasts/combo, touch pedals, `@media (pointer: coarse)` blur ban.
     - `src/ui/modals.css` — all modal screens (`#pause`, `#policeCheck`, `#policeOk`, `#protocol`, `#caught`, `#station`, `#breakdown`, `#over`, `#yearReport`, `#kbm`) built from shared Figma modal primitives.
3. **Replace icons & brand chrome:**
   - Replace `src/icons.ts` and inline `<svg>` controls in `index.html` with exported Figma SVGs.
   - Update `index.html` `<meta name="theme-color">`, inline favicon, and `public/manifest.webmanifest` theme colors to match Figma.
4. **Update `AGENTS.md` after `SHIP`:**
   - Replace the old UI palette description in `AGENTS.md` with the shipped Figma design tokens & reference to `docs/ui/figma-spec.json` so future agent turns never drift back to the retired theme.
