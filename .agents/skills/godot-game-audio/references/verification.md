# Verification: every check, its threshold, its source

Read this when a CHECK line needs explaining, when deciding whether a WARN can be accepted, when reading
mix/audit reports, or when scripting around the CLI (output format, exit codes).

Contents: 1. Output contract · 2. Per-sound checks (find/synth/inspect/fetch) · 3. Import · 4. Bank ·
5. Buses and routing · 6. Music · 7. Mix · 8. Audit · 9. What the sheet shows · 10. What is NOT verified

## 1. Output contract

Every line starts with `AUDIO <KIND>`: `CHECK PASS|WARN|FAIL|NOTE <id>: msg`, `SHEET <png>`,
`AUDITION <html>`, `#n` (a numbered sound), `EVENT`, `NOTE`, `ERROR`, `next:` hints. The last line is always
`AUDIO RESULT PASS|WARN|FAIL <summary>`. Exit codes: 0 PASS/WARN · 1 engine/script error · 2 a check failed ·
3 bad arguments · 4 timeout · 5 setup/network (no Godot, no key, HTTP failure). `--json` prints JSON instead
(inspect, profile show); `--verbose` prints PASS checks and engine logs. Godot logs go to
`.godot/audio_kit/logs/`.

## 2. Per-sound checks (`assetChecks`, `scripts/lib/gates.mjs`)

| id | PASS | WARN | FAIL | Basis |
|---|---|---|---|---|
| clipping | 0 samples in runs >= 2 at >= 0.9999 | - | any clipped run or sample > 1.0 | clipping is unrecoverable |
| silent | - | - | nothing above -70 LUFS | BS.1770 absolute gate |
| loudness | within ±tol of target | > 6 LU off ("too loud/quiet") | - | category target (loudness.md); 2-6 LU off = NOTE with the bank gain |
| true_peak | - | TP + gain-to-target > ceiling | - | EBU R128 -1 dBTP |
| phone | drop <= 6 LU | 6-12 LU; > 12 LU off-mobile | > 12 LU for sfx/ui/voice on mobile/handheld/web | [heuristic] 300 Hz 4th-order HPF on mono sum |
| dc | - | mean > 1% FS | - | clicks at start/stop |
| head_silence | - | > 20 ms before a one-shot | - | [heuristic] perceived latency |
| tail_silence | - | NOTE > 0.5 s | - | trimmed on import |
| sample_rate | - | > 48 kHz | - | memory for no audible gain |
| phase | - | stereo correlation < 0 | - | cancels in mono |
| mono | - | NOTE correlation > 0.98 | - | import as mono |
| spatial_stereo | - | stereo on a 3D event | - | 3D panning needs mono |
| long_sfx | - | NOTE one-shot > `budgets.sfx_max_seconds` | - | |
| loop_seam | ratio <= 1.5 | 1.5-3 (ambience: level jump > 3 dB) | > 3 (ambience: > 6 dB) | ratio = 2nd difference at the seam / the file's own 99.9th percentile |
| license | in allow-list | - | outside it ("non-commercial" when NC) | sources-and-licenses.md |

Descriptors printed with each sound: duration, sample/true peak, I/M/S LUFS, attack (10->90%), tail (to
-40 dB), head/tail silence (-60 dBFS), spectral centroid, share of energy below 250 Hz, phone drop, stereo
correlation, seam, clipped count, DC.

## 3. Import (`audio import`)

`imported` (Godot produced the artifact and loads the stream), `load`, `mono` (force/mono took effect),
`loop` (loop mode / loop flag / loop_offset as written), `variations` (frequent event with < frequent_min
takes). Verified through Godot's own import + `dump.gd`, not by reading the .import text back.

## 4. Bank (`audio bank [--check]`)

Each variation is decoded by Godot inside the project and measured. Per event: `level` (mean + gain within
±tol of target; FAIL when `gain_db` is fixed and wrong), `gain` (WARN boost > +12 dB), `true_peak` (TP + gain >
ceiling: WARN, the limiter catches it), `spread` (variations differ > 4 LU), `variations`, `polyphony`
(frequent with max_polyphony 1), `spatial`, `bus` (not in the layout: FAIL), `missing`/`decode`/`silent`,
`music` (state points to a missing resource), `build`. Example: testbed coin, 5 variations at -16.4 LUFS
momentary -> gain +0.4 dB.

## 5. Buses and routing (`audio bus init|check`, also in audit)

`missing_bus` (profile bus absent: FAIL in check), `master_player` (a scene player without `bus` or with
`bus = &"Master"`: FAIL, names the node), `code_player` (NOTE: `AudioStreamPlayer.new()` in scripts - set
`.bus`), `limiter`/`limiter_deprecated`, `ducking` (Music compressor keyed by Voice).

## 6. Music (`audio music`)

`build`, `stream` (clip file missing/not loadable), `transition` (switch on the requested grid; tolerance =
1.5 mix chunks + 5 ms; FAIL when it never happened or landed off-grid), `transition_click` (hard cut ratio >
3), `clip_stops` / `layer_stops` (silence before the render ends), `loop_seam` (per looping clip, decoded in
the project), `beat_grid` (WAV or bpm 0 with bar/beat rules), `layer_length` (> 50 ms difference).

## 7. Mix (`audio mix`)

Runs the scene headless for `--seconds` (real time), captures Master and every bus, reports:

| id | PASS | WARN | FAIL |
|---|---|---|---|
| loudness | Master integrated within ±tol of the anchor | outside ("hot"/"quiet") | - |
| spikes | - | momentary max > anchor + 10 LU | - |
| true_peak | <= ceiling | - | > ceiling (limiter missing) |
| clipping | none at full scale | - | any |
| voices | max simultaneous players <= `budgets.voices` | over budget | - |
| ducking | Music drops 3-15 dB while Voice is active | < 3 dB or > 15 dB | - (NOTE when voice/music overlap was too short) |
| silent / capture / engine | | short capture, engine errors | nothing audible, no capture |
Per-bus lines (`AUDIO BUS Music I -20.5 LUFS ...`) show which group dominates. Benign shutdown messages
("resources still in use at exit", "ObjectDB instances leaked") are filtered out of `engine`. Ducking = Music bus
level in 100 ms windows without Voice minus with Voice; the music itself changes too, so read it as ±1-2 dB.

## 8. Audit (`audio audit [--no-godot]`)

Provenance: `manifest` (entry without file), `license`, `credits` (attribution missing), `untracked` (audio
files without provenance), `provenance` PASS. Routing: `master_player`, `layout`, `bus`, `limiter`,
`ducking`, `routing` PASS. Import: `import` (never imported), `music_loop` (FAIL: music/ambience not looping
and no playlist/auto-advance), `sfx_format` (Ogg/MP3 for a frequent short SFX), `music_format` (WAV music >
30 s), `size` (music track > `budgets.music_track_mb`, project audio > `budgets.total_mb`). Bank:
`bank_spec`, `variations`, `polyphony`, `bank` (spec has events, no .tres), and through Godot (`--no-godot`
skips): `level_outlier` (event > tol+1 LU from target), `gain`, `clip_stops`. Balance of the categories as
played (lib/balance.mjs, loudness.md §8; from the built bank with the engine, from targets and Node-measured WAVs
without it): `reward_over_ui` (FAIL: loudest reward/level-up/stinger < loudest UI tap + 4 LU; 5/5 hits),
`ambience_quietest` (FAIL: ambience < 5 LU under the tap or not under another layer's median; 3/3),
`dialogue_ticks` (WARN: typing/dialogue tick < 3 LU under the tap; 3/3), `vo_over_music` (WARN: voice median <
music + 3 LU; 2/2), `balance` NOTE (an event whose level is unknown without the engine).

## 9. What the sheet shows

Each card: a waveform (peak envelope, dB grid) and a log-frequency spectrogram (30 Hz-Nyquist, inferno
colormap, 90 dB range) with a dashed line at 300 Hz (the phone high-pass), the number, name, license badge
and key numbers. What to look for: a flat-topped waveform (clipping/limiting), a gap before the attack
(head silence), energy only below the 300 Hz line (phone test), a bright band 1-5 kHz (cuts through), a
step or vertical line at the loop end (seam), harmonics stacking (tonal) vs a cloud (noise), markers on
music/mix renders (white request, yellow switch; ducked regions on the Music lane). Say what you see.

## 10. What is NOT verified by any check

Taste (does it fit the game?), emotional read, how it sounds on a real phone/TV/headphones, perceived
loudness of very short sounds vs meters, cultural meaning of sounds, whether a 20 s mix capture represents
the whole game. These go to the owner's ears (`audio audition`) and to playtests.
