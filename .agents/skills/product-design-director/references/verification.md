# UI Visual QA, Automated Gates & Blind Critic Verification

Open this reference before claiming completion on ANY built, redesigned, or Figma-replaced interface.

---

## 1. Mandatory `doroga` Verification Pipeline

Never claim completion from code inspection or 1–2 casual screenshots. Execute the full verification chain from the project root (`c:\ai-projects\osago-the-game\doroga`):

```powershell
# 1. Build gate (0 TypeScript & Vite errors)
npm run build

# 2. Zero-Legacy gate (0 retired CSS files/tokens/colors, 0 mobile blur violations, 0 stray emojis)
node .agents/skills/product-design-director/scripts/ui-qa.mjs legacy-check --spec docs/ui/figma-spec.json

# 3. Full 24-state UI Capture across Desktop (1280x720), Portrait (390x844), Landscape (844x390) + Live UI Video
node .agents/skills/product-design-director/scripts/ui-qa.mjs capture --out .qa-ui --video

# 4. Generate Side-by-Side Figma-vs-Build & Extrapolation Cohesion Contact Sheets
node .agents/skills/product-design-director/scripts/ui-qa.mjs sheets --figma docs/ui/figma-bench --shots .qa-ui --matrix docs/ui/screen-matrix.json --out .qa-ui/sheets

# 5. Inspect EVERY generated sheet PNG and video_ui_flows.mp4 via read_file

# 6. Prepare & run Unprimed Blind Figma-Fidelity & UI Critic
node .agents/skills/product-design-director/scripts/ui-qa.mjs critic-init --dir .qa-ui --figma docs/ui/figma-bench
# -> invoke_subagent(TypeName="self", Role="Blind Figma UI Critic", Prompt=<read .qa-ui/critic-prompt.md>)
node .agents/skills/product-design-director/scripts/ui-qa.mjs critic-check --dir .qa-ui

# 7. Gameplay & 3D Regression Gate (ensure UI changes did not break driving, FPS, or built-in tests)
node .agents/skills/threejs-web-qa/scripts/web-qa.mjs --out .qa-shots --video
```

And run `shot=fixes` to confirm all interactive edge-case invariants (`HUD_TOUCH_PASSTHROUGH`, `DPS_DEBT`, `SHOULDER_PIT`, `POLICE_KOAP`, etc.) remain `PASS`.

---

## 2. Deterministic Gates Checked Automatically by `ui-qa.mjs`

| Gate | Requirement | Catches |
|---|---|---|
| `console_errors` | `0` page errors or console errors | Broken DOM IDs, null dereferences after HTML refactor |
| `legacy_purge` | `0` retired files/tokens/colors/selectors | Old CSS or old blue/orange theme leaking onto rare modals |
| `mobile_blur_ban` | `0` active `backdrop-filter: blur()` on `@media (pointer: coarse)` | Mobile Safari/Android FPS drops (`AGENTS.md`) |
| `fonts_loaded` | All `figma-spec.json` font families present in `document.fonts` (`status === 'loaded'`) | Silent fallback to Arial/Segoe UI |
| `no_overflow` | `scrollWidth <= innerWidth + 1` on every screen × viewport | Horizontal scrollbars or pushed layouts on `390×844` / `844×390` |
| `cta_in_viewport` | Visible primary button (`button.go` / primary CTA) is inside viewport bounds (`top >= 0`, `bottom <= innerHeight`) | Clipped buttons on mobile landscape (`844×390`) |
| `touch_targets` | Interactive mobile buttons meet `>= 40px` min hit dimension (ideal `44px+`) | Unclickable tiny close/icon buttons on phones |
| `hud_overlaps` | `0` bounding-box collisions among visible HUD elements | Speedometer colliding with pedals/hints/banners |
| `hud_touch_passthrough` | `blocked = 0` via `document.elementFromPoint` grid with `#policeFlash` active; all allow-list controls hit-testable | L-037 regression: decorative HUD overlays stealing touch swipes |
| `blind_critic` | `UI CRITIC VERDICT=SHIP`, `blockers=0`, `majors=0`, `score_10 >= 8.5` | Author blind spots, Figma drift, "two-designers" extrapolated screens |

---

## 3. Closed-Loop `skill-learner` Escalation

- If the Blind Critic returns `FIX_FIRST` or `REJECT` (or the user rejects a visual detail):
  1. Ingest the failure immediately:
     `node .agents/skills/skill-learner/scripts/learn.mjs ingest --domain ui --tag <slug> --source "Blind UI Critic" --symptom "..." --cause "..." --rule "..." --bad <path/to/bad.png>`
  2. Recompile rules: `node .agents/skills/skill-learner/scripts/learn.mjs compile`
  3. Fix every Blocker and Major, rebuild, recapture, regenerate sheets, and run a **fresh** Blind Critic subagent.
- Once the Blind Critic outputs `SHIP`:
  - Prove and close the lesson: `node .agents/skills/skill-learner/scripts/learn.mjs prove --id <L-XXX> --good <path/to/good.png> --gate "ui-qa.mjs critic-check SHIP"`
  - Clean up temporary `.qa-ui/` and `.qa-shots/` directories before committing (`git status --short`).

---

## 4. Handoff Evidence Table

Always report verified evidence concretely:

| Dimension | Evidence Required |
|---|---|
| Build & Tests | `npm run build` result + `web-qa.mjs` / `shot=fixes` status |
| Legacy Purge | `ui-qa.mjs legacy-check` output (`0` leaks) + retired files list |
| Full Matrix | Count of screens × viewports captured (`24 × 3`), fonts/overflow/touch/HUD gates |
| Visual Review | Specific observations from `read_file` on `sheet_figma_vs_build_*`, `sheet_extrapolation_cohesion_*`, `sheet_responsive_matrix`, and `video_ui_flows.mp4` |
| Blind Critic | Exact `UI CRITIC VERDICT`, score `/10`, blockers/majors count |
| Gaps | Anything not verified (and exact reason) — never fabricate a visual check |
