---
name: threejs-web-qa
description: "Cross-platform (Windows/macOS/Linux) Playwright 100% video + visual screenshot, responsive HUD overlap, console-error, and diagnostic QA runner for Three.js + Vite web games. Records real continuous MP4 gameplay videos (lane changes, speed, curves, winter/summer, studio turntable) for native review via read_file, checks DOM HUD collisions automatically, and runs built-in game tests."
metadata:
  version: 2.0.0
---

# Three.js Web QA v2.0: Live Video Capture, Visual & Diagnostics Gate

You are the WebGL QA Engineer for Three.js + Vite browser games. **Never judge driving feel, animation, lighting transitions, or visual polish from static screenshots alone — ALWAYS record real continuous `.mp4` gameplay videos and watch them directly via `read_file`.**

## Commands

Run from the project root (`c:\ai-projects\osago-the-game\doroga`):

```powershell
# 1. Build first (0 TypeScript / Vite errors)
npm run build

# 2. Run full Video + Screenshots + HUD Overlap + Diagnostics QA
node .agents/skills/threejs-web-qa/scripts/web-qa.mjs --out .qa-shots --video
```

Options:
- `--out <dir>`: Output directory for `.mp4` videos, `.png` frames & `qa-report.json` (default: `.qa-shots`).
- `--video`: Record continuous live gameplay `.mp4` clips (converted via Playwright's bundled `ffmpeg` so `read_file` plays them natively):
  - `video_drive_summer.mp4`: Live desktop gameplay (start drive → lane changes at 90 km/h → accelerate to 190+ km/h → chicane weaves → brake → curve).
  - `video_drive_winter.mp4`: Live winter highway drive (snow grip, snowfall VFX, lane changes).
  - `video_proto_turntable.mp4`: 360° studio showcase of `Комета GT` (with & without Absolut livery) on `/proto.html`.
- `--only-video`: Skip static shots/tests and only record the live `.mp4` clips.
- `--skip-tests`: Skip `sim/nan/exitsim/blink` diagnostics.
- `--port <n>`: Preview server port (default: `4185`).
- `--software`: Force SwiftShader software WebGL (default uses hardware D3D11/ANGLE GPU on Windows).

## Mandatory 100% Video Review Loop
1. Run `web-qa.mjs --video`.
2. **Open and watch EVERY `.mp4` video via `read_file`** (and inspect key static PNGs for mobile portrait/landscape HUD overlaps and Home framing).
3. Check for:
   - Lane-change smoothness, front-wheel lead, realistic yaw (zero crab-sliding), body roll/pitch, camera follow lag & speed sensation.
   - Car silhouette, wheel flushness, taillight/headlight glow, contact shadow, zero geometry glitches/spikes, crisp Absolut livery.
   - Lighting, bloom control (no glare blowouts), trees/mountains/water/snow visual cohesion, zero flickering/z-fighting/pop-in.
   - Zero HUD overlaps (`OVERLAP FAIL` = 0), hero car clearly visible on mobile Home, `exitsim`/`nan`/`blink`/`sim` all PASS.
4. **Mandatory Edge-Case & Existing-Mechanic Regression Gate (Non-Negotiable):**
   - Whenever swapping 3D models, materials, traffic logic, or state transitions, ALWAYS run `shot=fixes` and verify EVERY interactive mechanic still fires live (not just static geometry):
     - Per-vehicle GLB light contracts: `Head`, `Tail`, `BlinkL`, `BlinkR`, `Axle_F/R`, `headGlowPos` all non-empty across every vehicle kind, plus live oncoming high-beam flash (`flash=true`, `glow=true`, `glowSx >= 2.0`).
     - Special vehicle physics edge cases: departing/pursuing/parked police cruisers must avoid traffic (`depOverlaps=0`, `depSteered=true`), block rear NPCs, and enforce solid collision with the player (`polHit=true`) — zero ghosting through cars.
     - State-boundary continuity: verify year-end (`yearBreak` → `renewInsurance`) preserves active police chase (`yearCarry=true/true`) while pausing audio cleanly during modals (`drivingAudio=false`).
     - **Touch Hit-Test Passthrough Gate (`HUD_TOUCH_PASSTHROUGH` & `checkHudTouchPassthrough`):** Never rely only on visual bounding-box overlaps (`checkHudOverlaps`). On mobile portrait (`390×844`) and landscape (`844×390`) with decorative HUD overlays active (`#policeFlash`, `#banner`, `#toast`, `#comboBadge`), run a viewport `document.elementFromPoint` grid scan over the steering zone (especially the bottom 190px siren band) asserting `blocked=0` (all non-control points resolve to `#touch`), real touch taps/swipes steer lanes, and interactive controls (`#pedBrake`, `#pedGas`, `#muteHud`, `#pauseBtn`) remain hit-testable.
   - Record and watch live gameplay video clips of any newly fixed/touched edge case (remember `Math.max(0, ...)` on `rAF` `dt` in live demo hooks so frame 1 never produces negative `dt`!).
5. For final sign-off, pass `<out>/` video clips to an independent Unprimed Blind Video Critic (`invoke_subagent`).
