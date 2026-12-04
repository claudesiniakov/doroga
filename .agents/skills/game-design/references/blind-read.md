# Blind read: would a new player understand this screen?

The author of a screen, a tutorial step or a cutscene cannot judge it: they read their intent into it. Every
mechanical check (sizes, pause, overlap, lengths) passed on a build whose owner found the tutorial, texts and
intro meaningless. The missing check was a reader who knows nothing. This is the Valve/Portal rule ("sit down and
watch people play your game" [V]) done with a fresh agent instead of a playtester — plus real playtests when you
can get them (playtesting.md).

## Procedure

1. **Frames from the real flow, at phone size.** Full frames (not contact-sheet cells) in the order a new player sees
   them, at the device aspect (1080×2400 for 20:9): `tutorial shots --full`, `design watch --keep`, ui-probe
   `--flow`, `cutscene film` frames. Neutral file names (`01.png` …): a name like `oil-bubble.png` leaks intent.
   One frame per screen state; for a cutscene, one frame every 0.5 s with subtitles burned in.
2. `design blind init --frames <dir> --lang ru` → `blind/prompt.md`, `frames.json`, `intent.json`.
3. **Write the intent first** (`intent.json`, never shown to the reader): per frame, `screen` and `todo` — a few
   alternative words that a correct answer must contain (`["fork", "choice", "развилк"]`).
4. Give a human playtester or a fresh isolated Antigravity subagent the generated `prompt.md` and the frame images.
   In Antigravity, launch it via `invoke_subagent` (`TypeName: "self"`, `Role: "Blind Playtest Reader"`) with a minimal
   prompt containing ONLY the absolute path to `prompt.md` and explicit rules: read ONLY `prompt.md` and the listed PNGs
   via `read_file`, write `answers.json`, and do NOT open `intent.json`, `key.json`, or any repository files. Keep the
   design intent and author conversation private. If no independent reader is available, save the packet and mark the blind
   read as pending.
5. `design blind check --dir <dir>/blind` → FAIL on: wrong screen, wrong or "unclear" action, any text the reader
   marks unclear, anything the reader sees as broken (unless `broken_ok`).
6. Every FAIL is a ticket (audit.md). After the fix, a NEW fresh reader — never the same agent: it remembers.

## Control frames: is the reader fair? (v0.4)

A reader can be too strict (it calls a top-grossing hit "unclear") or too lenient, and a bare FAIL count cannot tell
which. So mix in frames of reference games doing the same screen jobs and judge our frames against the reader's own
score on them.

1. **Control frames**: full phone frames of 2–3 reference games at the same jobs as our frames (first minute, a coach
   mark, a mentor line, a choice, a result), captured by you (`design device shot`, references/device-study.md) — never
   art shipped inside the skill. Keep them in a folder with their own `intent.json` (same format, keyed by the control
   file names); fill it like ours.
2. `design blind init --frames <ours> --control <refs> [--control-n N] [--seed S] --lang ru` copies every frame to
   `blind/frames/01.png …` (neutral names; our frames keep their order, control frames are inserted at seeded
   positions; default N = half of ours, at least 2), writes `key.json` (which is which — **never give it to the
   reader**), takes the control intents from `<refs>/intent.json` and tells the reader that some images come from other
   games and each is judged on its own.
3. `design blind check --dir blind` scores every frame 0–1 (screen right + action right + share of texts read as
   clear + nothing seen as broken, averaged) and prints `CONTROL reader on N reference frame(s): mean m; ours o`.
   - **The reading is invalid** if the control mean is below 0.75 (`FAIL control`): the reader failed on hits too —
     fix the prompt or the intent words (too narrow stems, wrong language), not the game, and spawn a new reader.
   - **Our frame passes when its score ≥ the control mean** (`vs_control`). A frame that passes keeps its detailed
     findings (`text_unclear`, `broken`, …) as WARN — the reader is as strict with the hits; a frame below the mean
     keeps them as FAIL tickets.
   - Control frames never become findings and never need tickets (`design audit check` ignores them).
4. Why: the hits have flaws of their own (the 8-game study found machine-like calques in Idle Cult, 5.8 pt labels in
   Kingdom Rush, Latin item names in Backpack Brawl). A reader who fails those applies a standard the hits do not meet;
   with a control, the verdict becomes "worse than the references at the same job" — the benchmark the owner asked for.

## What it is good at and what not

- Good: jargon, telegraph texts, a bubble covering what it talks about, a dim that hides the screen, letters stacked
  in a column, a label cut by the edge, an intro that conveys nothing, "I would not know what to tap".
- Not: timing, feel, frame pacing, anything that needs motion (use `design watch`, `juice pacing`, playtests).
- The reader is still a model: treat a PASS as necessary, not sufficient. When reader and intent disagree, look at
  the full frame yourself before arguing with the reader — the reader is usually right.
