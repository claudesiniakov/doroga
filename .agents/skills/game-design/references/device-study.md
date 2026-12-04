# Device study: play a build like a player, keep the evidence

Read this when: auditing your own APK's first session; studying a shipped game's first 30 minutes; filling the
`timeline.json` / `metrics.json` / `bugs.md` that `design audit check`, `design copy --script` and the corridor check
read. The method produced `data/reference-games/` (8 top-grossing games, 2026-11-13) and is the same for your own
build — that is the point: our numbers and theirs are measured the same way, so they can stand side by side.

## 1. Three sources, in this order of trust

| Source | Gives | Tag | Limits |
|---|---|---|---|
| **Live run** on an emulator or phone with `design device` | exact times, every line verbatim, the real pointer, dim and pacing, logcat | [L] | agent reaction ≈ 9–10 s per decision → times are upper bounds; human-pace numbers (talk share) need correcting |
| **Gameplay video** (phone recording of a true first launch) | the same, when the build will not run for you | [Vd] in prose, `V` in data | times relative to the recording; launch may be missing (BB); no logcat; another player's choices |
| **Static** (unpacked APK: localization tables, tutorial/step configs, cutscene data, code strings) | every line and step, triggers, counts, intended timings | [S] | says what is planned, not what is seen; dead content looks alive |

Where [L]/[Vd] contradicts [S], the observation wins: the study corrected 17 static claims this way (KS's data said
"no skip", the screen showed a skip from 2 s on all 13 scenes; GS's atlas implied an arrow 1.5–2× the target, the
frames measured 0.9–1.2×; GS's configs listed three dims, one 0.847 was seen everywhere).
Mark every number with its source; write `null`, never a guess, where there is no evidence.

## 2. `design device` — the player's hands and eyes

Coordinates are full-resolution pixels. `shot` writes the full frame and a half-size copy and prints a `READ` path:
read the half copy, double what you see for tap coordinates.

| Command | Does |
|---|---|
| `design device list` | connected devices and emulators |
| `design device shot [--name n] [--dir d]` | `<n>.png` + `<n>.half.png` |
| `design device tap x y` · `hold x y [--ms 1200]` · `swipe x1 y1 x2 y2 [--ms 300]` | touch input |
| `design device key back\|home\|enter\|menu` · `text "<ascii>"` | keys, typed text |
| `design device install <dir\|apk…>` | base + splits in one `install-multiple` |
| `design device launch\|stop\|clear <pkg>` | launcher start / force-stop / wipe data (a true first launch) |
| `design device locale ru-RU` | system language (emulator; needs a rootable image) |
| `design device record start --file f.webm [--limit 1800]` · `record stop` | emulator screen recording; writes `f.webm.start.json` for alignment (a phone: `adb shell screenrecord`, 180 s chunks) |
| `design device frames --video f --out dir [--fps 2] [--from s] [--to s] [--ffmpeg exe]` | frames for reading and measuring; `--fps 30` windows of 3–4 s for hits, reward flies, window opens |
| `design device mark "<what I see>" --timeline t.jsonl [--video f.webm]` | timestamped note aligned to the recording; `--timeline` on shot/tap/launch logs those too |
| `design device logcat [--pkg p] [--out f] [--clear]` | errors and crashes (FAIL on FATAL / signal / ANR) |
| `design device gfx <pkg>` | frame stats from `dumpsys gfxinfo` |

Common options: `--serial <id>` (default: the only device), `--adb <exe>` (default: `$ANDROID_SDK_ROOT/platform-tools`).
`frames` needs an ffmpeg binary you already have (`--ffmpeg`); the skill ships none.

## 3. Live procedure (≈ 30 minutes of game time)

1. Device: 1080×2400 portrait (or the game's orientation), the target language, signed in only if the game needs
   it. Never buy, never link accounts, decline notification prompts like a cautious player, close and record ads.
   Silent: start the emulator with `-no-audio` and run every windowed Godot build with `--audio-driver Dummy`;
   the study is visual, and a game playing aloud on the developer's machine is a nuisance (owner's request).
2. `clear <pkg>` (true first launch) → `logcat --clear` → `record start --file live/run.webm --limit 2400` →
   `mark "launch" --timeline live/timeline.jsonl --video live/run.webm` → `launch <pkg>`.
3. Loop: `shot` → read → **`mark` what you see** (screen, every text verbatim, what is pointed at and how, the dim)
   → decide as a new player → act → `mark` what you did. Follow the pointer; when free, do what a newcomer would.
4. Shots: every new screen, tutorial step, dialogue line, reward and popup; cutscenes every 1–2 s (do not skip; note
   when and where a skip appears); 3–4 quick shots around a hit or a reward.
5. Stop after 30 minutes or when the tutorial has clearly let go and you returned to the hub twice:
   `record stop`, `logcat --pkg <pkg> --out live/logcat.txt`, `frames --fps 1` for the whole run, `--fps 30` windows.
6. Clean `timeline.jsonl` into `timeline.json`, measure `metrics.json`, write `bugs.md` (§5).

Measuring from frames (px at 1080×2400; pt = px / 2.75):
- **dim**: mean luma of the same far region on the frame before and during the step; alpha = 1 − during/before.
- **pointer**: pointer height / target height on the same frame.
- **talk share**: seconds a blocking line is on screen / window length, from line start/end in the frames.
- **text**: cap and x-height of the body font, the smallest text, the main CTA height.
- **feel** (30 fps): shake amplitude and duration, hitstop frames, reward-fly and window-open durations.

## 4. When the emulator breaks: what we hit, and the fallback

| Breakage | Seen in | What to do |
|---|---|---|
| Unity 6 arm64 code dies with SIGILL (an ARMv8 `SEVL` instruction) under the x86 emulator's `ndk_translation` | PoK (`Loading.Preload`) | an arm64 system image or a real phone; else video |
| The host GPU driver resets (NVIDIA TDR) with `-gpu host` on heavy shaders; the emulator freezes or dies | BB, IC (and LA froze) | a real phone; software GPU (`-gpu swiftshader_indirect`) is worth one try but was not tested in the study; else video |
| Anti-tamper refuses x86 / emulators | KS | a real phone, else video |
| Region lock: not sold in the store's country | KS | video (never sideload around a store's region rules for a study) |

**Video fallback.** A phone recording of a true first launch in the target language: play it in a browser, draw frames
from the `<video>` element to a canvas (seek `currentTime` while paused), build contact sheets with the video time
burned in, measure on the decoded pixels; never download or redistribute the video. Log line start/end by sampling a
bubble's pixels per band every ≈ 0.1 s. Times are relative to the recording start; say so in the file. Prefer a
recording that starts before launch; if the launch is missing (BB), leave the launch metrics `null`.

## 5. Privacy

- Games sign in to Play Games by themselves: TS and GS showed a toast greeting the device owner's gamertag, TS named
  the town after it, KR showed a sheet with the profile and email. Shots, frames and recordings of a signed-in
  device carry the owner's identity. Replace it with `<gamertag>` / `<email>` in notes, crop or blur it in any frame
  that leaves the machine, and never put it in a skill, a ticket or a report.
- Use a throwaway profile on the device when you can; play as a guest.
- The same applies to your own build: a debug overlay or a save with a real name is a leak in an evidence pack.

## 6. Auditing your own build the same way

Your first session is evidence like theirs. Same device, same 30 minutes, same files:

1. Run §3 on the release-like build (`clear` first; a debug build hides real loading and shader stalls).
2. `timeline.json`, `metrics.json` and `bugs.md` (§7) in an `audit/` folder next to `report.md` (audit.md).
3. `design audit check --dir audit` reads `metrics.json` and prints `corridor.*`: each of our values against the
   references' range, the rule id and how many references sit inside the limit (audit.md §3.0).
4. `design copy --script audit/timeline.json --teach teach.json --hero "<hero names>"` lints every line the player
   saw, in the order seen.
5. `design blind init --frames audit/frames --control <reference frames you captured>` for the blind read
   (blind-read.md).
6. Each `bugs.md` row becomes a ticket in `report.md`; a row is "done" only with a new run's frame as evidence.

## 7. File schemas

**`timeline.json`** — what the player saw, in order:
`{"pkg", "version", "time_base": "launch|recording", "events": [{"t": <s>, "screen": "<id>", "kind":
"loading|cutscene|dialogue|tutorial_gate|tutorial_soft|free|reward|popup|fight|result|hub|ad|system", "text_ru":
"<every visible line verbatim; pieces joined by ' / '>", "speaker": "<name|narrator|system|none>", "portrait": bool,
"pointer": "hand|arrow|ring|glow|none", "dim": bool, "bubble_tail": bool, "gate": bool, "skip_visible": bool,
"action": "<what you did>", "reward": "<what was given>", "shot": "<frame id>", "on_screen": ["<objects>"],
"note": "<what you see>"}]}`. `design copy --script` reads `text_ru`/`speaker`/`on_screen` (name plates and ≤ 2-word
buttons are dropped).

**`metrics.json`** — numbers only, the same sections and keys as `data/reference-games/*.json` (README there):
`ftue.{first_game_frame_net_s, core_after_first_frame_s, reward_after_core_s, max_words_line_before_action,
hud_elements_first_frame, first_choice_s, intro_s, ads_offers_first_15min, forced_defeats_first_15min, …}`,
`tutorial.{dim_world, dim_modal, pointer_vs_target, …}`, `voice.{share_lines_with_face, portrait_width_pct,
typewriter_cps}`, `texts.{instruction_words_median, instruction_words_max, feeling_share, template_share,
narrator_lines}`, `pacing.blocking_talk_share_first_10min`, `cutscenes.{intro_s, non_intro_median_s, list: [{id,
purpose, length_s}]}`, `feel.{shake_first_session, hitstop_frames, window_open_s}`, `ui.{main_cta_pt, body_cap_pt,
x_height_pt, smallest_pt}`. `texts.feeling_share`/`template_share`/`narrator_lines` come from `design copy`'s
`DESIGN SCRIPT` line. The corridor also accepts the research layout (`ftue.first_core_action_s` minus
`ftue.first_game_frame_s`, `tutorial_layer.dim_alpha_world_steps`, `tutorial_layer.hand_vs_target`,
`cutscenes_dialogues.<id>.{purpose, length_s}`, `ui.body_text.cap_height_pt`, `ui.smallest_text_pt`); an array
counts as its maximum.

**`bugs.md`** — one table per area (first minute, tutorial, texts, cutscenes, UI, feel):
`| # | Frames | Category | What is wrong | Sev | How it should be |` — `#` a stable id (B1, B2 …); `Frames` the frame
ids or `t` range; `Category` text / pointer / dim / pacing / cutscene / ui / feel / world; `Sev` blocker (a new
player stops here) · major (wrong at once, costs understanding or trust) · minor (polish); `How it should be` names
the reference that does it right and its number ("LA: forced-step dim 0.31").

**`script.json`** (for `design copy --script` when there is no timeline) — `[{"id", "text", "speaker",
"speaker_kind": "character|narrator|system", "kind": "instruction|info|line|label|narration", "on_screen":
["<objects>"], "teaches": ["<mechanic id>"]}]`; also `{lines: […]}` or a TSV with a `text` column.
