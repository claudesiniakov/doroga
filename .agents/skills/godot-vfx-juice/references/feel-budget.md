# Feel budget: juice of real play, and smoothness as shipped

Read this when a game "stutters, shakes, lags", before calling any juice done, and in every build audit
(game-design audit.md §3.0). Why: a mobile ASCII-render game passed every isolated juice-test, yet the owner's verdict
on the phone was "it stutters, shakes and hitches". The causes were all invisible to per-effect tests:
- every hit shook the camera; cleave added trauma once per enemy struck; a swarm out-added the decay → near-constant
  shake in horde fights;
- 16 Hz shake noise at a 30 fps cap (Nyquist 15 Hz): each frame jumped to an unrelated offset;
- a 3° roll re-quantized the whole ASCII image every frame;
- "2 frames at 60" hitstop on nearly every hit = one whole frozen frame at 30 fps — it reads as a dropped frame;
- the bench lifted the 30 fps cap and turned vsync off, so the pacing players get was never measured.

## 1. The budget (top-grossing practice, game-design references/real-games-screens.md §9)
| Item | Budget | Precedent |
|---|---|---|
| Camera shake | heavy events only: crit, elite/boss kill, damage to the hero, boss slam, phase change. Routine hits: 0 | HSR Eye Comfort retrofit after complaints; Genshin hitlag on the attacker only [V] |
| Shake share | visible shake (trauma² > 0.05) ≤ 15% of fight time | [I] from the above |
| Shake adds | ≤ 12 per minute of combat; one add per ACTION (a swing, a slam), never per enemy struck | [I] |
| Hitstop | ≤ 0.15 s, scaled by hit weight, 0 on routine hits; ≥ 2 frames AT THE SHIPPED CAP or none | Genshin 0.03–0.15 s [V] |
| Noise frequency | ≤ cap/4 (7.5 Hz at 30 fps) | sampling theory |
| Roll | 0 for post-process looks (ASCII, pixel, dither) | the image is re-quantized |
| Flicker of lights | ≤ cap/4 | same aliasing as the noise |
| Settings | shake, flashes, damage numbers toggles; shake off ⇒ hitstop off | Vampire Survivors, HSR [V] |
| Routine hit feedback | flash on the target (1 white frame + fade), small knockback, sound, kill confirmation — no camera, no freeze | §1a: 8/8 profitable games |

## 1a. The corridor of 8 profitable mobile games (measured, 2026-11)
Measured on 8 hits (Path of Kings PoK, Township TS, Gardenscapes GS, Kingdom Rush KR, Kingshot KS, Backpack Brawl
BB, Last Asylum LA, Idle Cult IC): static data + code, live play on an emulator, gameplay video. Where video or live
play contradicts the code, what is on screen wins. k/n counts only games with evidence.

| Item | Corridor | Evidence (k/n) |
|---|---|---|
| Camera shake, routine play | **0** | 0 px in 8/8 first sessions (KS: 0 px over 61 frames of its biggest blast; GS bomb = 1-3 px board kick). Shake exists in code in 5/8, only for rare big events (KR boss slam 12/9 px 0.5 s, IC 0.4 s, BB UI 0.4 s) |
| Any shake | <= 0.5 s, decays to 0, >= 3 s apart | the longest seen in code is 0.5 s (KR); GS story shake 2 s is a cutscene, used 3x in 82 scenes |
| Hitstop, routine hits | **0** | 0 in 8/8 (BB video: none; LA slows 0.1-0.3 on 4 skills outside the first session) |
| Hit flash | 1 white frame + fade, 0.10-0.45 s in all | PoK 1 white frame + 0.42 s, LA cyan slash 0.23 s, KS hero white 0.12 s, IC 0.1-0.2 s (4/4 with flashes); KR uses a kill word instead |
| Knockback | small jolt | PoK units 25-45 px on a 1080-wide screen (2-4 % of the width) |
| Kill confirmation | on every kill: puff, word or number | KS puff 0.10 s, KR word 1.0 s (pop 0.91 -> 1.15 -> 1.0), PoK number 0.6 s, LA 0.3 s, BB 0.9 s (video; static said 1.3); pops peak 1.15-1.55 within 0.1 s |
| Damage numbers | optional | 3/6 combat games (PoK, LA, BB); KR and KS show none - not a norm |
| Big reward fly | burst -> home to the counter, **1.5-2.5 s to the last arrival** (median 1.75) | PoK 1.55, TS 1.6, KS 1.9, IC 2.28 s; small flies 0.4-0.7 s (GS, BB) |
| Counter | changes **on arrival** | TS, KS, IC (3/4); PoK changes at the swipe, 1.9 s early - the anti-pattern |
| Next popup / line | waits until the last icon lands | TS waits landing + 0.25 s; popup queues wait for flights in 6/8 (TS, GS, KS, IC, BB, PoK) |
| Upgrade | a visible world change + a number within <= 6 s | 6/6 (PoK gear in hand, TS, GS rebuild, KS, LA room, IC) |
| Result screen (BB video) | banner scale-in 0.40 s, dim 0.55 s, trophy lands at 3x and settles at 0.83 s, input locked 2.9-3.7 s | BB; rewards one by one, buttons last in 4/4 (PoK, TS, KR, KS) |
| UI pop (BB video) | bubble 1.00 -> 1.15 -> 0.96 -> 1.00 in 0.20 s; button press 0.88 at +0.05 s, overshoot 1.06, settled 0.32 s | BB; window/press timings belong to godot-mobile-ui |

Checks (`fx budget`, 0.3.0, lib/budget-rules.mjs): `presets` (routine presets trauma 0 and hitstop 0; any preset's
trauma / shake_decay <= 0.5 s; flash 0.1-0.45 s WARN), `routine_shake` and `routine_hitstop` (no shake add / hitstop
start on a frame whose hits are all routine - `Juice.hit` logs `hp` per preset), `episode` (every shake ends within
0.5 s), `cooldown` (shakes >= 3 s apart), and from marks the game raises with `JuiceFrameLog.mark()`:
`reward_start` (`reward_start:big` for a big one), `reward_arrive` (each icon landing), `counter` (the number
changed), `popup` / `line` (the next window or line opened): `reward_counter` FAIL when the counter changes before
the first landing, `reward_wait` FAIL when the next popup/line opens before the last landing, `reward_fly` WARN when
a big flight is outside 1.5-2.5 s, `counter_silent` WARN when the counter changes with no flight in the 3 s before
(IC: a number never jumps without icons). Our first build (oursugs.md) fails them: B90 (stats jump silently),
B89 (the upgrade shows no number), and the old presets shook and froze on every hit.

## 2. Measure it in real play
1. `JuiceFrameLog.start("user://frames.jsonl")` from a debug flag of the game; `JuiceFrameLog.mark("fight_start")`,
   `"fight_end"`, `"zone_change"`, `"town"`, `"cutscene:<id>"` at the moments that tend to hitch. Juice.shake() counts
   its adds automatically.
2. Play (or let the game's autoplay play) a real horde fight, a boss, a zone change, a town arrival — **with the
   shipped fps cap and vsync on**. A bench that lifts them measures another game.
3. `fx budget <log> --cap 30 [--post]` — share, rate, stacking, one-frame hitstops, noise vs cap, roll.
4. `fx pacing <log> --cap 30 --json audit/frame-pacing.json` — p50/p95/p99/max, hitches (> 1.5× budget) per minute,
   uneven pacing, worst frame around each mark. Targets: p99 ≤ 1.5× budget, ≤ 2 hitches/min, mark windows ≤ 3× budget.
   A cap hides work: at 30 fps a laptop shows 33.3 ms whether the frame took 2 ms or 30. Each row also carries w (CPU
   ms: main thread w + render c) and g (GPU ms); `--slower K` projects the CPU onto a device K times slower (an estimate [E]: a mid phone is
   roughly 5–10× slower than a gaming laptop) and lists the worst spikes with the mark before them — those are what
   to spread over frames. GPU time under a cap is inflated by the desktop GPU's power saving — judge the GPU by an
   uncapped bench. The cap itself is read from the log's {cap} rows (written when Engine.max_fps changes) or
   inferred from the median frame.
5. On a phone when you can: the same log from the device (`adb pull` from the app's files) — the laptop says where
   the frame goes, only the phone says how it feels. Say plainly when the phone was not measured.

## 3. Usual fixes for hitches at marks
- Spawning many skinned models in one frame → cache the PackedScene per type, instance over several frames.
- Building a town/zone in one frame → spread over frames (a queue processed with a time budget per frame).
- Lights created at runtime → reuse a pool, or emissive meshes; each new light can recompile pipelines.
- First-use shaders → warm-up (`VfxWarmup`) for effects AND for models and materials shown later; shader baker on in
  the export.
- Per-frame allocations in HUD code (string formatting, arrays) → update on change only.
