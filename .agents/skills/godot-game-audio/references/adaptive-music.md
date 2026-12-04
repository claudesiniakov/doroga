# Adaptive music: structures, the spec, transitions, proof

Read this when the game needs music that follows gameplay (explore/combat/boss, intensity, menus), when
writing or debugging `docs/audio/music/<name>.json`, or when a transition or loop sounds wrong to the owner.

Contents: 1. Pick a structure · 2. Preparing clips · 3. The spec · 4. What `audio music` checks ·
5. Runtime · 6. Composition notes for loops · 7. Sources

## 1. Pick a structure

| Need | Technique | Godot resource | Template |
|---|---|---|---|
| Distinct states (explore -> combat -> boss -> victory) | **horizontal re-sequencing**: switch clips at musical boundaries | `AudioStreamInteractive` | `explore-combat` |
| Intensity rising/falling within one piece | **vertical layering**: stems of one loop, fade layers in/out | `AudioStreamSynchronized` (up to 32 layers) | `layers` |
| Menu / hub rotation | playlist with crossfade | `AudioStreamPlaylist` (up to 64) | `menu-playlist` |
| Both | hybrid: Synchronized clips inside an Interactive stream | Interactive with Synchronized clips | combine by hand |

Horizontal is clearer for big state changes; vertical reacts faster and keeps continuity (good for combat
intensity). Most shipped games use a hybrid (Media Molecule's Sackboy/Spyder GDC 2021 talk).

## 2. Preparing clips

- **Format**: Ogg Vorbis (or MP3). Bar/beat transitions need `bpm` and `bar_beats` on the clip;
  `AudioStreamWAV` has no bpm, so a WAV clip can only switch `immediate` or at `end`.
- **Loops without ffmpeg**: `audio encode <n> --loop` renders the WAV through Godot Movie Maker (a window opens
  for ~the clip length), demuxes the Vorbis audio, appends the loop's first ~60 ms and sets `loop_offset` to
  that pad on import. The wrap is verified by decoding through Godot (seam ratio, level vs WAV within 0.5 LU).
- Keep **`beat_count = 0`** on such loops: in 4.7 a non-zero `beat_count` moves the loop end to
  `beat_count * 60 / bpm`, skipping the pad. `bpm` + `bar_beats` alone give the beat grid. Files that loop
  exactly at the file end (`loop_offset` 0, e.g. from a DAW) may use `beat_count` safely.
- Lengths: whole bars. Layers of one Synchronized stream must have identical length (the CLI warns > 50 ms).
- Tails: a clip that is the source of a crossfade needs musical material during `fade_beats`; a playlist
  track needs tail audio for `fade_time`.

## 3. The spec (`docs/audio/music/<name>.json`)

```json
{ "name": "game_music", "type": "interactive", "initial": "explore",
  "clips": [ { "name": "explore", "stream": "res://audio/music/explore/explore.ogg", "bpm": 100, "beats": 16, "bar_beats": 4 },
             { "name": "combat",  "stream": "res://audio/music/combat/combat.ogg",  "bpm": 140, "beats": 16, "bar_beats": 4,
               "auto_advance": "disabled" } ],
  "transitions": [ { "from": "explore", "to": "combat", "from_time": "next_bar", "to_time": "start", "fade": "cross", "fade_beats": 1 },
                   { "from": "*", "to": "explore", "from_time": "next_bar", "to_time": "start", "fade": "cross", "fade_beats": 2 } ],
  "states": { "explore": "explore", "combat": "combat" },
  "test": { "switches": [ { "at": 2.3, "to": "combat" }, { "at": 6.1, "to": "explore" } ], "seconds": 12 } }
```
- `from_time`: `immediate | next_beat | next_bar | end`; `to_time`: `start | same_position |
  previous_position`; `fade`: `disabled | in | out | cross | automatic`; `"*"` = any clip.
- Clip `auto_advance`: `disabled` (default) | `enabled` (+ `"next": "<clip>"`, e.g. a victory sting that
  returns to explore) | `return_to_hold`. Transition extras: `"filler": "<clip>"`, `"hold_previous": true`.
- `same_position` only makes sense between clips of equal tempo and length (alternate arrangements).
- `states` maps the names the game uses (`AudioKit.music("combat")`) to clips (interactive) or `null`
  (the whole stream: synchronized, playlist). `audio music` writes them into the bank spec's `music` map;
  `audio bank` puts them into `SoundBank.music` as `res://...tres#clip`.
- `synchronized`: `"layers": [{ "stream": ..., "volume_db": 0 }, ...]`. `playlist`: `"streams"`,
  `"loop"`, `"shuffle"`, `"fade_time"`.

## 4. What `audio music <name>` checks

1. Patches each clip's `.import` (loop on, bpm, bar_beats; beat_count only when `loop_offset` is 0), drops
   the stale import artifact and reimports headless.
2. Builds the resource with `music.gd` and renders the test plan offline (`mix_audio`, switch requests at
   the `test.switches` times), recording when each switch actually happened.
3. Gates: `transition` - each switch lands on the grid it asked for (next bar/beat after the request, within
   one mix chunk + 5 ms), FAIL if it never happened or landed elsewhere; `transition_click` - hard cuts that
   click; `clip_stops` / `layer_stops` - a clip that is silent before the render ends (not looping, no
   auto-advance); `loop_seam` - every looping clip, decoded inside the project, wraps without a click;
   `beat_grid` - WAV clips or bpm 0 used with bar/beat rules; `layer_length`.
4. Writes a wide sheet: the render's waveform/spectrogram with white markers at requests and yellow markers
   at actual switches. Look at it: the yellow line should sit on a downbeat, the waveform should not have a
   gap or a step there.

Example (testbed, 100 bpm explore / 140 bpm combat, next_bar): request 2.300 s -> switch 2.400 s (bar line of
explore); request 6.1 s -> switch 7.550 s, expected 7.543 s (next combat bar); both loops wrap with seam
ratio ~0.0.

## 5. Runtime

- `AudioKit.music("combat")` - same interactive resource already playing: `switch_to_clip_by_name`, the
  resource's own transition rule decides when and how. Different resource: crossfade on two players over
  `fade` seconds (`fade = 0` cuts).
- `AudioKit.stop_music(1.0)`; `AudioKit.current_music_state()`.
- Layers: `AudioKit.set_music_layer(i, db)` on a Synchronized stream (-60 dB = off). Tween the value for
  smooth intensity changes; change it on gameplay thresholds with hysteresis so it does not flap.
- Music plays on the `Music` bus, which ducks under `Voice`. Stingers (short musical events) are SoundBank
  events with category `stinger` on the Music bus.

## 6. Composition notes for loops

- End the loop so that bar 1 follows naturally (no reverb tail cut at the seam: render the tail over the
  start, which `synth loop` does by circular rendering).
- Combat music should be recognisably different within one bar (tempo, drums, register); explore should
  leave space for SFX (sparser, softer attacks, less 1-5 kHz).
- Avoid a strong melody in loops shorter than ~30 s: it becomes the thing players hate first.
- `audio synth loop` sketches are placeholders for timing and structure tests only - say so to the owner.

## 7. Sources

Godot docs: AudioStreamInteractive, AudioStreamSynchronized, AudioStreamPlaylist, AudioStreamOggVorbis
(bpm, beat_count, bar_beats); PR #64488 (interactive music) · gamedeveloper.com: "Hybrid horizontal-vertical
structure for game music composers: from Spyder to Sackboy" (GDC 2021) · Winifred Phillips, *A Composer's
Guide to Game Music* (MIT Press, 2014).
