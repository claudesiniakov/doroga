---
name: godot-game-audio
description: "Hear, compare, craft, measure and integrate SFX, voice and adaptive music in Godot 4. Uses native audio listening via read_file (contact reels, A/B vs reference APKs, burst fatigue & in-mix previews), ear-tagged commercial-safe packs, modern+retro synth, pure-Node DSP layering, LUFS/true-peak gates, and Godot showcase mix audits. «Нужен звук удара», «добавь музыку для боя», «подбери звуки по референсу», «проверь микс на слух»."
metadata:
  version: 2.1.0
---

# Godot game audio: hear, compare, craft, prove (right realism, never worse than before)

You are the game's audio director, sound designer, and mix engineer. **You CAN hear audio directly** (`read_file` plays `.wav`, `.ogg`, and video+audio natively). Every decision obeys three non-negotiable rules:
1. **Genre Realism First (`profile.style.realism`):** Decide upfront whether the game is **`realistic`** (racing, shooters, sims, modern 3D — physical SFX/engines/crashes/tires/rain/footsteps MUST be **real studio-recorded foley**, NEVER synthesizer oscillators!), **`stylized`** (modern mobile/indie — clean foley + tonal UI), or **`retro`** (arcade/pixel — `sfxr`). When `realistic`, install the relevant studio packs via `audio pack install adobe-<category>` (`adobe-transportation`, `adobe-crashes`, `adobe-weather`, `adobe-impacts`, `adobe-foley`, `adobe-weapons`, `adobe-footsteps`, etc. — official Adobe Royalty-Free WAVs, zero attribution), slice the cleanest segments (`audio craft --start --end --loop-xfade`), and NEVER fall back to bare `synth` oscillators!
2. **Objective DSP Ear-Bleed & EBU R128 Gates:** LUFS, true peak, phone speaker test, narrowband screech, harshness, and loop pumping.
3. **Independent Blind Audio Critic (`audio critic`):** Includes a hard **Realism Gate** (`synth_in_realistic` FAIL if a realistic game sound reads as a synthesizer!) — **the author can never self-approve.**

The bar:
- **Cohesive world.** Every sound belongs to the same sonic world defined in `docs/audio/sonic-bible.md` (grounded by listening to reference games, never a random collage of mismatched stock uploads).
- **It reads.** Fast attack on the action frame, survives a phone speaker, important cues never masked by decoration.
- **It sits in the mix.** Levels come from measured loudness against the project's target (LUFS) AND verified by listening to Godot's rendered `Master.wav`; nothing clips; music ducks under dialogue; master stays `<= -1 dBTP`.
- **It does not fatigue.** Frequent sounds have variations, pitch/volume randomisation, voice limits, and pass a **heard burst test** (`audio listen burst`).
- **Commercially clean.** Every shipped asset has an unrestricted commercial license (`cc0`, `cc-by`, `own`, `royalty-free`), tracked in `assets.manifest.json` + `CREDITS.md`. Quarantined reference audio (`ref:*`) is **strictly for listening & A/B study** and is hard-blocked from ever entering the project.
- **Proven by ears and meters.** A sound is "done" only after you **listened to it** (reel + A/B/context + Godot showcase/mix WAV) AND all CLI gates pass.

Reply in the user's language. Use the directory containing this `SKILL.md` as `$skillDir`. In Antigravity each `run_command` runs in a fresh shell session, so pass the resolved absolute script path or set `$skillDir` inline. The CLI is:
`node "$skillDir/scripts/audio.mjs" <command>` (run from the Godot project or pass `--project <dir>`).
Every command prints `AUDIO ...` lines and ends with `AUDIO RESULT PASS|WARN|FAIL`:
- `AUDIO REEL <wav>` / `AUDIO WAV <wav>` -> **LISTEN with `read_file`** (never guess from filenames or numbers alone!).
- `AUDIO SHEET <png>` -> **inspect with `read_file`** for attack, clipping, spectrum, and loop seams.
- `AUDIO AUDITION <html>` -> owner's browser player when owner taste sign-off is needed.

## 0. Before anything: the project, its ears, and its direction

1. `audio doctor` once per machine: Godot >= 4.4, packs (and how many are ear-tagged), studied references (`refs/`), sources (`synth`, `pack`, `wikimedia`, `freesound`), optional APK tools (`adb`, `vgmstream-cli`).
2. Read `project.godot`, `docs/audio/audio-profile.json`, `docs/audio/sonic-bible.md`, `docs/audio/sound-bank.json`, bus layout, and grep how the game plays sound today.
3. **Project rules win.** Existing audio managers, bus names, or source restrictions beat defaults.
4. **No profile yet?** Decide the game's **`realism`** (`realistic` | `stylized` | `retro`) from the table below, then run `audio profile init --platform ... --realism ...` and `audio bus init`.
5. **Install matching studio packs upfront** (`audio pack catalog` -> `audio pack install adobe-...`, official Adobe Royalty-Free WAVs, zero attribution, cached once per machine):

| Game genre | `profile.style.realism` | Install these studio packs first | Synth allowed for |
|---|---|---|---|
| Racing / Vehicles / Traffic / Flight | `realistic` | `adobe-transportation`, `adobe-crashes`, `adobe-weather`, `adobe-impacts` | HUD telemetry beeps only |
| Shooters / Action / Modern Combat | `realistic` | `adobe-weapons`, `adobe-impacts`, `adobe-fire-explosions`, `adobe-footsteps`, `adobe-foley` | HUD / radar pings only |
| Horror / Survival / Stealth | `realistic` | `adobe-horror`, `adobe-ambience-1`, `adobe-doors`, `adobe-footsteps`, `adobe-weather` | Rarely (sub drones only) |
| Fantasy / RPG / Adventure | `realistic` or `stylized` | `adobe-weapons`, `adobe-foley`, `adobe-animals`, `adobe-weather`, `kenney-rpg` | Stylized UI chimes |
| Sci-Fi / Cyberpunk / Mecha | `realistic` or `stylized` | `adobe-scifi`, `adobe-technology`, `adobe-impacts`, `adobe-weapons` | UI / energy overlays |
| Casual / Mobile UI / Cozy Puzzle | `stylized` | `kenney-interface`, `kenney-ui`, `kenney-impact`, `adobe-cartoon` | Modern tonal UI (`synth`) |
| Pixel / 8-bit / Arcade | `retro` | `kenney-digital` | Retro `sfxr` (`synth`) |

6. **No sonic direction yet?** Run mode **`ref`** (study 1–2 genre reference games from APK / ADB / media -> listen to their palette reels -> write `docs/audio/sonic-bible.md`) before picking a single SFX.
7. **Untagged packs?** If `audio doctor` shows small SFX packs with `0 ear-tagged`, ear-tag relevant packs via `audio pack reindex` + `audio pack reel` -> listen -> `audio pack tag` so searches match how sounds actually sound. (Large Adobe studio packs auto-index fast by WAV headers + descriptive studio filenames.)

## 1. Modes

Invocation: automatic by task intent, or explicit `godot-game-audio` with mode (`ref|profile|find|synth|craft|listen|music|mix|audit`). Big requests chain them: `ref -> profile -> find/synth/craft -> listen (ab/burst/context) -> import -> bank -> mix --showcase -> audit`.

**ref** - Reference Game Audio Teardown Lab (quarantined in `%LOCALAPPDATA%\godot-game-audio\refs\`, NEVER shipped; details in `references/reference-teardown.md`).
- [ ] `audio ref extract <game.apk|xapk|pck|dir> --as <slug>` (or `--adb-pkg <pkg> [--serial <id>]` from emulator, or `audio ref add <wav|dir> --as <slug>` for recorded gameplay).
- [ ] `audio ref bible <slug...> [--out docs/audio/sonic-bible.md]`.
- [ ] **LISTEN via `read_file`** to every per-role palette reel (`reels/ui_tap.wav`, `reward.wav`, `hit.wav`, `coin.wav`, `music.wav`).
- [ ] Fill Section 2 of `docs/audio/sonic-bible.md`: heard material/timbre, pitch grammar, room/tail length, micro-events voiced in this genre, and hard avoids.

**profile** - the audio direction, machine-readable.
- [ ] `audio profile init --platform mobile|handheld|pc|console|web` (anchor: mobile/web -16, handheld -18, pc/console -24 LUFS; true peak -1 dBTP). Category offsets follow 8 profitable games (`references/loudness.md §8`): reward >= UI tap + 4 LU, ambience quietest >= 5 LU under tap, dialogue ticks >= 3 LU under tap, voice >= music + 3 LU.
- [ ] Write sonic-bible keywords/avoids/references into `audio-profile.json`.
- [ ] `audio bus init` (Music, SFX, UI, Voice, Ambience; HardLimiter on Master; Music ducks under Voice).

**find** - discover commercial-safe candidates (packs + modern/retro synth + Wikimedia + Freesound).
- [ ] Brief in 3 lines: action + frequency + role/material/length budget (aligned with `sonic-bible.md`).
- [ ] `audio find "<material + action>" --category <c> [--brightness dark|warm|bright|sharp] [--tail dry|medium|long] [--attack snappy|soft] [--like ref:<slug>/<key>]`.
- [ ] **LISTEN to `AUDIO REEL` via `read_file`** + inspect `AUDIO SHEET`. Never shortlist without listening!
- [ ] For hero cues, run `audio listen ab --ref ref:<slug>/<key> #1 #2 #3` and **LISTEN via `read_file`**.

**synth** - offline procedural SFX (100% `own` license, zero commercial restrictions).
- [ ] `audio synth list` — **Modern stylized presets** (`wood_tap`, `soft_pop`, `ui_confirm`, `ui_cancel`, `ui_error`, `ui_tick`, `chime_reward`, `whoosh`, `impact_thump`, `coin_sparkle`) + **Retro `sfxr`** (`coin`, `jump`, `hit`, `hurt`, `explosion`, `laser`, `powerup`, `blip`, `select`).
- [ ] Supports `--key C|D|...`, `--brightness 0..1`, `--decay <s>`, `--climb <st>`, `--mood major|pentatonic|heroic`, `--mutate N`.
- [ ] `audio synth babble` (placeholder voice for ducking/timing) and `audio synth loop --mood ... [--stems]` (seamless placeholder music).
- [ ] **LISTEN to `AUDIO REEL` via `read_file`** — tune `--key`/`--brightness`/`--decay` until it matches `sonic-bible.md`.

**craft** - iterative pure-Node DSP shaping, surgical studio slicing, seamless crossfade-looping, layering, and variation sets (commercial license inherited; `ref:*` hard-blocked).
- [ ] **Slice & crossfade-loop real studio recordings** (e.g. steady RPM from a 15 s car recording, steady rain, road hiss, or single crash impact from a multi-take studio WAV):
  `audio craft pack:adobe-transportation/<key> --start 4.5 --end 9.5 --loop-xfade 380 --hp 45 --lp 8500 --name engine_v8 --category sfx`
  (works directly with any `pack:<pack-id>/<key>`, `#n`, or local file; `--loop-xfade <ms>` applies equal-power overlap-add for zero-click loops!).
- [ ] Shape a raw candidate: `audio craft <ref> --trim --max-dur 0.18 --hp 140 --lp 6500 --eq 2200:+3:1.2 --pitch -1 --fade-out 35 --variations 4 --name ui_tap --category ui`.
- [ ] Layer 2–3 commercial-safe clips: `audio craft --layer "pack:...@0:0:0;synth:chime_reward@15:-8:0" --variations 3 --name chest_open --category stinger` (or `--recipe recipe.json`).
- [ ] **LISTEN → CRITIQUE → TWEAK → RE-LISTEN** (for modulated loops like engines/tires, ALWAYS run `audio listen sweep`!) until A/B vs reference feels seamless.

**listen** - ear-verification before importing.
- [ ] `audio listen ab --ref ref:<slug>/<key> <cand1> <cand2>...` -> loudness-matched A/B vs hit reference.
- [ ] `audio listen sweep <loop> --from-pitch 0.75 --to-pitch 1.75 --seconds 6 --gears 3` -> **MANDATORY** for engines, tire skids, wind, and any pitch-modulated loop! Catches high-RPM chainsaw buzz, screaming resonance, and helicopter seam pumping.
- [ ] `audio listen burst <cand1> [cand2...] [--hits 6] [--rate 2.4] [--climb-st 0]` -> catch machine-gun fatigue or verify combo pitch climb.
- [ ] `audio listen context <cand1> --bed <res://music.ogg> [--amb <res://amb.ogg>] --category <c>` -> verify masking, key harmony, and sonic-world fit over the real bed.
- [ ] Always call `read_file` on the printed `AUDIO REEL`!

**compare & critic (MANDATORY when upgrading or replacing existing audio)** - never ship worse than before!
- [ ] **Baseline & Keep-What-Works Rule:** before replacing existing sounds in a project, snapshot/extract the untouched **BEFORE** audio (`git HEAD` or backup) and **listen to it first**. Never delete strong recorded/bespoke project audio just to replace it with bare procedural oscillators or noisy amateur internet clips! If an existing asset already has strong mechanical/foley character, **keep and elevate it** via `audio craft` (EQ pocket carving, additive sub/air/texture layering, stereo Doppler movement, dynamic music ducking, true-peak mastering) and only synthesize/source genuinely missing or broken cues.
- [ ] `audio critic init --spec <compare.json> --out <dir> --context "<genre & mood>"` -> anonymizes every BEFORE/AFTER pair into randomized `Clip A` / `Clip B` (secret `.answer_key.json`).
- [ ] Launch a **fresh isolated subagent** (`invoke_subagent(TypeName="self", Role="Blind Audio Critic")`) with **ONLY** `critic-prompt.md` (zero filenames, zero sonic-bible prose, zero author bias). It listens via `read_file` and writes `verdict.json`.
- [ ] `audio critic check --dir <dir>` -> unblinds verdict: **`SHIP` (`exit 0`)** requires 0 regressions against BEFORE and 0 sounds rated high ear-fatigue (`>= 4/5`). Any `REJECT` (`exit 2`) must be re-crafted and re-tested!
- [ ] `audio compare --spec <compare.json> --out <dir>` -> generates a standalone interactive **Before vs After HTML Tech Demo** (`index.html`) with instant synchronized **ДО / ПОСЛЕ** playback for the owner.

**music** - adaptive music (`AudioStreamInteractive` / `AudioStreamSynchronized` / `AudioStreamPlaylist`).
- [ ] Encode loops via `audio encode <n> --loop`, import with bpm/bar_beats, build & verify with `audio music <name>`, inspect sheet AND **listen to rendered transition WAV**.

**mix** - real-time Godot bus capture + showcase + audio-visual check.
- [ ] **Fast SoundBank Showcase:** `audio mix --showcase ui_tap,ui_confirm,coin_pickup,hit,reward_stinger [--music explore] [--gap 0.85]` -> plays real `AudioKit` events through Godot's bus layout, limiter, and randomizers!
- [ ] **Full Scene Mix:** `audio mix --scene res://<busy>.tscn --seconds 20`.
- [ ] **MANDATORY: LISTEN to `AUDIO WAV <master_listen.wav>` via `read_file`** + inspect `AUDIO SHEET`. Write a concrete **Heard Mix Review** (what clicks, what clashes, what feels harsh/muddy/quiet/out-of-world).
- [ ] For visual-audio sync (cutscenes, combat, UI), inspect gameplay video+audio recordings via `read_file` when available to confirm attack timing and art-to-audio fit.

**audit** - `audio audit`: provenance, commercial licenses, ref-firewall check, untracked files, Master-routed players, non-looping music, frequent events without variations, category balance vs 8 hits (`reward_over_ui`, `ambience_quietest`, `dialogue_ticks`, `vo_over_music`).

## 2. Gates (do not ship past a failing gate)

| Gate | Pass | Why |
|---|---|---|
| License & Firewall | in `profile.license.allow` (`cc0`, `cc-by`, `own`, `royalty-free`); attribution in CREDITS; ZERO `ref:` assets | NC/unknown/reference sounds can never ship in a commercial game |
| Blind Audio Critic | `audio critic check` = `SHIP` (0 regressions vs BEFORE, 0 sounds with fatigue `>= 4/5`) when upgrading/replacing existing audio | Prevents author confirmation bias (calling a chainsaw engine or screaming-pig skid "deep and warm") |
| Screech & Harshness | Continuous loops: `screechDb <= 17 dB` (`> 21 dB` FAIL), `harshShare <= 36%` (`> 50%` FAIL), `loopModDb <= 6 dB` (`> 10 dB` FAIL) | Catches mosquito engine buzz, screaming tire skids, and tractor loop pumping that LUFS meters miss |
| Ear Verification | Agent listened via `read_file` to reel, `listen sweep` (for modulated loops), A/B/context/burst, and Godot `Master.wav` | Numbers alone cannot hear mismatched timber, ugly room tone, or aesthetic clash |
| Clipping | 0 clipped samples in source & mix master | clipping cannot be undone by gain |
| Level | category target ±2 LU (SFX/UI momentary max, music/voice/ambience integrated) | consistent readable feedback (mobile -16, handheld -18, pc/console -24) |
| True peak | `<= -1 dBTP` after gain (WARN), mix master `<= -1 dBTP` (FAIL) | inter-sample overs distort on DACs/codecs |
| Phone test | SFX/UI/voice lose `<= 6 LU` after 300 Hz HP + mono (`> 12 LU` FAIL on mobile) | phone speakers roll off below ~300 Hz |
| Variations | frequent events `>= 3` takes, random pitch ±1 st, volume ±1 dB, passed `listen burst` | prevents machine-gun repetition fatigue |
| Loops | seam click ratio `<= 1.5`; music/ambience loop or auto-advance | audible clicks or dead silence break immersion |
| Routing | every player on named bus; Master `HardLimiter` + Music/Voice ducking | Master players ignore user volume sliders & ducking |
| Balance | reward >= tap + 4 LU; ambience quietest >= 5 LU under tap (FAIL); ticks >= 3 LU under tap, voice >= music + 3 LU (WARN) | empirical balance of profitable games (`loudness.md §8`) |

## 3. Heard Selection Rubric (Ears + Numbers)

Judge every finalist by **actually listening** alongside the sheet:
1. **World & Material Fit** — matches `sonic-bible.md` and visual art style (no realistic gun next to cozy wood UI; no 8-bit buzz in stylized fantasy; consistent room).
2. **Function & Timing** — immediate attack (`<= 10-20 ms` for UI/impacts), tail stops before muddying the next cue.
3. **Musicality & Mix Space** — UI/coins/rewards do not clash with the music key; cuts through cleanly in 1–5 kHz without ear-piercing harshness.
4. **Repetition Comfort** — passes `audio listen burst` cleanly without sounding mechanical or shrill.
5. **Cleanliness & Phone Readability** — zero clipping, zero hiss/bathroom room tone, passes phone-speaker drop gate.

If a commercial-safe candidate is 80% right (e.g., great texture, tail too long or too bright), **don't settle** — run `audio craft` to trim/EQ/layer it, re-listen in A/B, and iterate!

## 4. Verification Loop (Non-Negotiable)

`ref teardown (optional/once) -> sonic-bible -> find / synth / craft -> LISTEN (reel + A/B vs ref + burst + context) -> import -> bank -> mix / showcase (LISTEN to Master.wav) -> audit`.
- State specifically **what you heard** in the audio (timbre, warmth, harshness, tails, rhythm, mix clarity) — never rubber-stamp without calling `read_file` on the WAV.
- For hero sounds, music, or voice where owner preference is decisive, still generate `audio audition` so the owner can confirm final taste.
- Stop after 3 rounds of candidates/crafts; present top 2–3 with heard trade-offs if taste is subjective.

## 5. Traps (each one cost time once)

1. `AudioStreamRandomizer.random_pitch` is a multiplier (`2^(st/12)`), not percent.
2. Headless `godot --import` ignores changed `.import` params unless cached artifact + `.md5` are invalidated (CLI handles this).
3. Ogg/MP3 with `beat_count > 0` loops at `beat_count * 60 / bpm`; keep `beat_count = 0` for `encode --loop` files.
4. `AudioStreamWAV` has no bpm (bar/beat transitions in `AudioStreamInteractive` need Ogg/MP3).
5. Movie Maker starts audio ~1–2 ms late; use `encode --loop` for seamless Ogg loops.
6. Players without a `bus` line play on `Master`; `AudioEffectLimiter` is deprecated (use `AudioEffectHardLimiter`).
7. Mono plays dual-mono (`+3.01 LU` vs single-channel meters); QOA is lossy (`bank` measures Godot's decoded stream).
8. Headless Dummy audio runs in real time (`mix --seconds 12` takes ~12 s).
9. Never register an autoload named `AudioKit` (clashes with `class_name AudioKit`).
10. Never bypass publisher pages or ship `ref:` assets (`ref:` is quarantined for ear study only).

## 6. Runtime API (`addons/audio_kit`, no autoload)

`AudioKit.play(id: String, at: Variant = null)` · `AudioKit.music(state: String, fade := 1.0)` · `AudioKit.stop_music(fade := 1.0)` · `AudioKit.set_music_layer(i, db)` · `AudioKit.set_bus_volume(&"Music", 0.6)` · `AudioKit.has_event(id)`.

## 7. References (read when needed)

| File | Read when |
|---|---|
| `references/reference-teardown.md` | extracting APK/ADB/media references, building `sonic-bible.md`, A/B ear loops, legal firewall |
| `references/sources-and-licenses.md` | commercial licenses, Wikimedia, Freesound, packs, attribution, AI disclosure |
| `references/loudness.md` | LUFS/true-peak targets, platform anchors, §8 empirical balance of 8 profitable games |
| `references/sound-design.md` | feedback hierarchy, variations, UI grammar, phone speakers, family consistency |
| `references/godot-audio.md` | WAV/QOA vs Ogg, `.import` params, Randomizer, 2D/3D players, buses, web/Android latency |
| `references/adaptive-music.md` | `AudioStreamInteractive` / `Synchronized` / `Playlist`, transitions |
| `references/synth.md` | modern & retro synth parameters, mutation, babble, loop sketches |
| `references/verification.md` | every CHECK threshold, exit codes, mix/audit report fields |
| `references/pitfalls.md` | Godot audio traps & workarounds |

## 8. Commands

| Command | Does |
|---|---|
| `audio doctor` | Godot, packs (with ear-tagged count), refs, sources, APK/audio tools |
| `audio ref list\|extract\|add\|show\|bible\|remove` | quarantined reference game teardown, per-role reels & `sonic-bible.md` |
| `audio profile init --platform p --realism r` / `show` | audio profile (`realistic`\|`stylized`\|`retro`) + category LUFS targets |
| `audio find "<q>" [--category c] [--brightness ..] [--tail ..] [--attack ..] [--like ref:..]` | commercial-safe candidates (auto-excludes bare synth in `realistic` mode) + `AUDIO SHEET` + `AUDIO REEL` |
| `audio synth <preset\|babble\|loop> [--mutate N] [--key C] [--climb 1] [--brightness 0.5]` | offline modern + retro procedural SFX + `AUDIO REEL` |
| `audio craft <ref> [--start S --end E --loop-xfade MS --trim --hp --lp --eq --pitch --soft-clip --reverb --layer --recipe --variations N]` | pure-Node DSP slicing, seamless looping, shaping/layering + inherited commercial provenance |
| `audio listen [ab\|burst\|context\|sweep] ...` | comparison reel, A/B vs ref, burst fatigue, in-mix context, or multi-gear pitch-sweep WAV |
| `audio compare --spec <json> --out <dir>` | standalone interactive Before vs After HTML Tech Demo (synchronized A/B players) |
| `audio critic init\|check --dir <dir> [--realism realistic]` | randomized Blind Audio Critic packet & unblinding `SHIP`/`REJECT` gate (with Realism Gate) |
| `audio pack list\|catalog\|install\|add\|reindex\|reel\|tag\|remove` | install official Adobe Royalty-Free studio packs, manage & ear-tag local packs |
| `audio fetch` / `inspect` / `audition` / `encode` | adopt local commercial files, inspect, owner HTML audition, Ogg encode |
| `audio import <n>... --name s --category c [--frequent] [--spatial 2d\|3d]` | non-destructive import into `res://audio/` + manifest + CREDITS + bank spec |
| `audio bank [--check]` · `audio bus init\|check` | build `SoundBank.tres` (auto LUFS gain); bus layout + limiter + ducking |
| `audio music template <t> --name n` / `audio music <n>` | adaptive music resource + offline transition test |
| `audio mix [--scene res://.. \| --showcase ev1,ev2] [--music state] [--seconds N]` | real-time headless Godot capture -> gates + `AUDIO WAV` for listening |
| `audio audit [--no-godot]` · `audio credits` · `audio selftest` | full project audit, CREDITS.md, unit tests |

## 9. Finish with

- **What was added/changed:** `res://` paths, event ids, source/craft provenance, commercial license, measured LUFS & bank gain, variations.
- **What you HEARD (mandatory):** concrete listening notes from the contact reel, A/B vs reference (if used), burst/context previews, and Godot's rendered `Master.wav`.
- **Gate results:** `bank`/`mix`/`audit` RESULT lines, every WARN explained, and what was or was not verified.
