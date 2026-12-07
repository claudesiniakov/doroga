---
name: arcade-vehicle-handling
description: "Arcade and simcade 3D lane-based highway vehicle physics, realistic S-curve lane-change geometry, speed-sensitive grip, leading front-wheel steer, weight transfer, curve feel, chase camera coupling, collision response, and desktop/mobile racing controls for Three.js / web driving games. Use when lane-based car handling feels twitchy, spring-snappy, crab-yawed, weightless, or unrealistic."
metadata:
  version: 2.0.0
---

# Arcade Vehicle Handling: Realistic Lane-Based Highway Feel

You are the Lead Vehicle Handling & Game-Feel Designer for 3D arcade/simcade lane-based highway racing games (benchmarks: *OutRun 2*, *Forza Horizon* highway weaves, *Wangan Midnight*, *Burnout* lane threading).

## Core Constraint
**Lane-based controls stay intact (`←`/`→`, `A`/`D`, swipe/tap shifts target lane).** What changes is **HOW** the car executes a lane change, settles its suspension, reacts to speed/curves/snow, and couples to the chase camera — transforming a robotic 43G rail-hopper into a heavy, planted, believable sports car.

## Diagnosis: Why Naive Spring Lane-Changing Looks & Feels Awful
1. **43G Critically-Damped Spring Snap:** `acc = w² (target - d) - 2 w dv` with `w = 11 rad/s` creates an instantaneous `420 m/s²` (`43 G`) lateral jolt at frame 1, whipping the car's nose up to `52°` sideways ("crab-sliding") at low speeds and snapping it onto rails.
2. **Backwards Wheel Steering:** Computing front wheel angle from `atan2(dv, v)` makes the wheels turn *after* the chassis already slid sideways instead of initiating the turn.
3. **Zero Steering-Rate Inertia (Infinite Jerk):** Real cars cannot jump from `0` to maximum lateral acceleration in 1 frame — steering rack angle builds smoothly (`~0.12 s`), builds lateral force, peaks mid-maneuver, then counter-steers smoothly to straighten into the new lane.
4. **Identical Handling Across Speeds & Surfaces:** Lane changes at 60 km/h, 210 km/h, dry summer asphalt, and winter snow behave identically with zero grip contrast.
5. **Rigid Rail Camera:** A chase camera locked rigidly to road tangent with tiny FOV range (`+13°`) hides the car's dynamic side flank during lane changes and kills the sensation of speed.
6. **Pinball Collision Snaps & Broken High-Speed Exits:** Instant lane-teleport on side contact and narrow `exitOpen` windows cause missed auto-service exits at 130–170 km/h.

## Target Lane-Change Physics Model (Steer-Lead Minimum-Jerk / Kinematic Bicycle)

### 1. Smooth, Jerk-Bounded Lateral Trajectory (No 43G Impulse!)
Replace the 2nd-order critically-damped spring with a **3rd-order / steering-rack-filtered lane controller**:
- Track a continuous virtual steering state `steerCmd ∈ [-1, 1]` driven smoothly toward the desired lane target `err = targetD - d` with **bounded lateral acceleration** (`maxLatA = 9.5–13.5 m/s² ≈ 1.0–1.35 G`, scaled by `grip`) and **bounded jerk / steering rate** (`steerRate ≈ 9–12 /s`).
- **Duration & Speed Scaling:** A full `3.5 m` lane change takes `~0.52–0.65 s` on dry asphalt in a sports coupe (slightly crisper at highway speeds, slightly wider/softer on winter snow with `grip = 0.72`, and distinctly heavier/slower on SUV/van).
- **Double-Tap / Mid-Maneuver Cancel:** Because the controller continuously tracks `targetD` with bounded `maxLatA` and `maxLatV`, reversing direction mid-change or chaining two lanes flows smoothly like a real chicane weave without snapping or overshoot oscillation!
- **Cap Peak Lateral Velocity & Realistic Slip Yaw:**
  - `yawAngle = clamp(atan2(dv, max(v, 10)) * 0.65 + slipYaw, -0.21, 0.21)` (`<= 12°` max realistic highway yaw angle — NEVER 50° crab-slide!).
  - On winter snow, allow a subtle extra rear slip angle (`+2°–3°`) and slightly longer settle so snow genuinely feels slipperier without losing predictability!

### 2. Leading Front-Wheel Steering & Believable Weight Transfer
- **Front Wheels Lead:** `wheelSteer = clamp(steerCmd * 0.34 + roadCurvature * 14, -0.38, 0.38)` — the wheels visibly turn BEFORE the car translates laterally, then counter-steer as the car straightens into the destination lane!
- **Expressive Suspension Roll & Pitch:**
  - Lateral body roll driven by actual bounded `latA + v² * curvature * 0.45`: peaks at `2.8°–4.8°` on coupe (and more on SUV/van), damped with `ζ ≈ 0.62` so the body visibly loads the outside tires and settles with slight rebound.
  - Longitudinal squat under hard acceleration (`-1.5°` to `-2.5°`) and nose dive under braking (`+2.2°` to `+3.5°`).
  - Subtle high-frequency asphalt/gravel suspension heave + gentle chassis rock on shoulder rumble.

### 3. Dynamic Chase Camera Coupling (Huge Impact on Feel!)
- **Lateral Follow Lag:** Camera trails lateral `d` slightly behind the car (`camLatLag` damped smoothly), so during a lane change you naturally see the car's sculpted rear 3/4 flank arc smoothly across the dashed line before the camera catches up!
- **Subtle Camera Roll (Banking):** Tilt camera `±1.2°–2.2°` gently into lane changes and road curves (`0°` when `reducedMotion` is enabled).
- **Sense of Speed:**
  - Wider dynamic FOV sweep (`50°` at cruise → `70°` at 220 km/h).
  - Crisp acceleration pull-back & braking lean-in (`camKick`).
  - Subtle look-ahead into upcoming road curvature (`f.fwd` sampled slightly ahead).

### 4. Reliable Auto-Service Exits, Clean Collisions & Zero-Ghosting Special AI Vehicles
- **Exit Window:** Ensure `exitOpen` + braking trigger handles `90, 130, 170, 200+ km/h` cleanly (`exitsim` 4/4 PASS) by enlarging the safe detection margin and smoothly decelerating into the bay.
- **Collision Response:** Side scrape nudges lateral velocity smoothly (`dv` impulse + friction speed scrub + yaw wobble + sparks) instead of jarring teleportation.
- **Special AI Vehicles (Departing / Pursuing / Parked Police Cruisers):** NEVER drive a scripted vehicle (e.g., departing or pursuing police cruiser) along a fixed `d` without traffic awareness! Every non-NPC road vehicle must:
  1. Plan its lane & speed via a zero-alloc traffic-aware controller (`Traffic.planPoliceCarStep`: detects slower vehicles ahead, steers into a verified clear passing lane without side-cutting, or brakes smoothly behind the leader if all lanes are occupied — `0` overlaps).
  2. Expose itself as an obstacle (`Traffic.setPoliceBlocker`) so rear NPC traffic brakes or changes lanes around it instead of ghosting through it.
  3. Enforce real solid AABB separation + crash response against the player (`collideWithPolice`) so neither departing nor parked patrol cars can ever be driven through.
- **Mobile Touch Steering Layer Integrity:** Keep the full steering zone (`#touch`) unobstructed during all active gameplay overlays (including bottom siren flashes `#policeFlash`, banners, toasts, and combo badges — enforce default-passthrough `#hud.show > * { pointer-events: none; }` and verify via `elementFromPoint` in portrait & landscape). Track an active `steerPointerId` on `#touch` and reset on `pointercancel`, `blur`, and `input.clear()` so simultaneous gas/brake pedal presses or OS interruptions never stick or hijack lane-change gestures.

## Mandatory Video Verification Gate
Never judge handling from static screenshots! Record continuous `.mp4` gameplay clips via `threejs-web-qa --video` showing:
1. Single left/right lane changes at 90 km/h and 180+ km/h (check leading wheels, smooth S-curve, no crab yaw, visible suspension roll, camera lag).
2. Rapid chicane / double lane change + mid-change cancel.
3. Highway curve at high speed + winter snow lane change.
4. Auto-service exit at 130 & 170 km/h (`exitsim` PASS).
Watch every `.mp4` clip natively with `read_file`!
