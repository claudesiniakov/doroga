# Godot 4 audio: formats, import, streams, players, buses

Read this when choosing a format, editing `.import` params, building a Randomizer by hand, placing 2D/3D
players, designing buses/effects, chasing latency, or targeting web/Android. Verified on Godot 4.7.1
(Windows) unless marked [docs].

Contents: 1. Formats and sizes · 2. Import params the CLI writes · 3. Streams · 4. Players ·
5. Buses and effects · 6. What `audio import` / `bank` / `bus init` produce · 7. Latency, web, mobile ·
8. Decoding from scripts · 9. Sources

## 1. Formats and sizes

| Format | Size per second (44.1 kHz mono) | CPU per voice | Use for |
|---|---|---|---|
| WAV 16-bit PCM | 88 KB | lowest | very short, very frequent SFX on desktop |
| WAV QOA (default since 4.3) | ~17 KB | low | **default for SFX/UI**: 5:1, lossy but transparent for most SFX |
| WAV IMA-ADPCM | ~22 KB | low | legacy; QOA is better |
| Ogg Vorbis 128 kbps | ~16 KB | high | **music, voice, long ambience** |
| MP3 192 kbps | ~24 KB | medium | many compressed streams at once on mobile/web |

Rules: 16-bit is enough; nothing above 48 kHz (`force/max_rate`); SFX mono (half the memory, proper 3D
panning); voice can be 22 kHz. Stereo only for music, wide ambience and UI that needs width.

## 2. Import params the CLI writes

WAV (`importer="wav"`): `force/mono`, `force/max_rate`, `force/max_rate_hz`, `edit/trim` (removes leading/
trailing near-silence and fades the cut; the exact threshold is not documented and was not measured - check
`audio inspect res://...` after import if a soft attack matters), `edit/normalize` (always false: level is set by
the bank), `edit/loop_mode` (0 detect from file, 1 disabled, 2 forward, 3 ping-pong, 4 backward),
`edit/loop_begin`/`edit/loop_end` (samples), `compress/mode` (0 PCM, 1 IMA-ADPCM, 2 QOA).

Ogg/MP3 (`importer="oggvorbisstr"` / `"mp3"`): `loop`, `loop_offset` (seconds; the loop restarts there),
`bpm`, `beat_count`, `bar_beats`. **`beat_count > 0` makes the stream loop at `beat_count * 60 / bpm`**
(verified in 4.7.1; the import docs still say "currently unused"). `audio encode --loop` files must keep
`beat_count = 0` (pitfalls.md #3).

After changing params of an already-imported file, a headless `godot --import` keeps the old artifact; the
CLI deletes `.godot/imported/<file>-<hash>.*` and its `.md5` first (`invalidateImport`).

## 3. Streams

- **AudioStreamRandomizer**: `add_stream(index, stream, weight)`; modes RANDOM_NO_REPEATS (default),
  RANDOM, SEQUENTIAL. `random_pitch` is a multiplier: pitch in [1/rp, rp] (1.06 ~ ±1 semitone); 4.7's
  inspector shows `random_pitch_semitones`. `random_volume_offset_db` = ±dB. The bank builds one per event
  with >= 2 variations (NO_REPEATS when >= 3) and writes `random_pitch = 2^(semitones/12)`.
- **AudioStreamInteractive** (4.3+): clips + transition table `add_transition(from, to, from_time
  {IMMEDIATE, NEXT_BEAT, NEXT_BAR, END}, to_time {SAME_POSITION, START, PREVIOUS_POSITION}, fade_mode
  {DISABLED, IN, OUT, CROSS, AUTOMATIC}, fade_beats, use_filler_clip, filler_clip, hold_previous)`;
  `CLIP_ANY = -1`; per-clip auto-advance (to a next clip or random). Switch with
  `playback.switch_to_clip_by_name(name)`. Beat/bar timing comes from each clip's `bpm`/`bar_beats`.
- **AudioStreamSynchronized**: up to 32 streams started together; `set_sync_stream_volume(i, db)`.
- **AudioStreamPlaylist**: up to 64 streams, `fade_time` (0.3 s default), loop, shuffle.
- `AudioStreamWAV.load_from_file` (4.4+), `AudioStreamOggVorbis.load_from_file` (4.2+),
  `AudioStreamMP3.load_from_file` (4.7) load files at runtime without import.

## 4. Players

- `AudioStreamPlayer` (non-positional), `AudioStreamPlayer2D` (pan + distance attenuation, `max_distance`
  2000 px default), `AudioStreamPlayer3D` (attenuation inverse by default, inverse-square, logarithmic,
  disabled; `unit_size` 10, `max_db` 3, `max_distance` 0 = unlimited, `max_polyphony` 1, air absorption
  low-pass 5 kHz at -24 dB, `emission_angle_*`, doppler idle/physics).
- `max_polyphony` > 1 lets one player overlap its own plays (needed for rapid-fire SFX on a single node).
- A player saved without a `bus = &"X"` line plays on **Master** (default values are not written to .tscn).
- `finished` is never emitted by a looping stream.
- Area2D/Area3D can override the reverb bus for players inside them (`reverb_bus_*`).
- AudioKit (addon) keeps its own pool of 32 players (2D/3D created on demand) and routes each event to its
  bank bus, so scene players are only needed for scene-owned sounds (ambience beds, machines).

## 5. Buses and effects

- Layout lives in `res://default_bus_layout.tres` (or `audio/buses/default_bus_layout`). Bus 0 is Master;
  others `send` to a parent.
- Ducking: `AudioEffectCompressor` on Music with `sidechain = &"Voice"`. Engine defaults (threshold 0 dB,
  ratio 4, attack 20 us, release 250 ms) do nothing useful; the CLI writes threshold -18 dB, ratio 3,
  attack 10 ms, release 300 ms (~4-8 dB of ducking with voice at target). Measured by `audio mix`.
- Safety: `AudioEffectHardLimiter` last on Master, ceiling = true-peak target - 0.3 dB (= -1.3 dB).
  `AudioEffectLimiter` is deprecated.
- Others worth knowing: `AudioEffectReverb` (send bus, not insert on SFX), `AudioEffectLowPassFilter`
  (underwater/muffled states, tween `cutoff_hz`), `AudioEffectCapture` (what `audio mix` uses),
  `AudioEffectRecord` (saves PCM WAV only).
- `AudioServer`: `get_bus_index`, `set_bus_volume_db`/`set_bus_volume_linear`, `set_bus_mute`,
  `get_bus_peak_volume_left_db`, `get_driver_name()` ("Dummy" when headless), `playback_speed_scale`.
- Volume settings: store linear 0-1 per bus and convert with `linear_to_db`; AudioKit's
  `set_bus_volume(bus, linear, save := true)` writes `user://settings.cfg` [audio].

## 6. What the CLI produces

```
res://audio/<category>/<name>/<name>[_k].wav|ogg     originals, bytes unchanged
res://audio/<category>/<name>/*.import               params from §2 (mono, trim, loop, QOA / loop_offset, bpm)
res://audio/assets.manifest.json                     provenance per file
res://audio/sound_bank.tres                          SoundBank: SoundEvent per id (stream or Randomizer,
                                                     bus, volume_db from measured loudness, polyphony,
                                                     cooldown, spatial, measured_lufs) + music states
res://audio/music/<spec>.tres                        AudioStreamInteractive/Synchronized/Playlist
res://default_bus_layout.tres                        Master(HardLimiter) Music(Compressor sc Voice) SFX UI Voice Ambience
res://addons/audio_kit/                              runtime (AudioKit, SoundBank, SoundEvent) + tools
docs/audio/audio-profile.json, sound-bank.json, music/*.json   the editable specs
CREDITS.md                                           generated block between markers
```
Nothing is registered in project.godot: no autoload, no plugin. AudioKit creates a node
"AudioKitRuntime" under the root on first use. Project settings it reads (optional):
`audio_kit/sound_bank` (default `res://audio/sound_bank.tres`), `audio_kit/mute_on_focus_loss`.

## 7. Latency, web, mobile

- `audio/driver/output_latency` 15 ms default; **ignored on Android** (the OS decides; often 20-80 ms+).
  Web ~50 ms. For rhythm games measure on device and offer a calibration setting.
- Web export "Sample" playback mode (default on web for low latency): **no bus effects such as reverb, no
  doppler**; positional audio is simplified. Check with the owner if the web build relies on effects.
- Pause/focus: Godot does not mute on focus loss. AudioKit mutes Master on
  `NOTIFICATION_APPLICATION_FOCUS_OUT`/`PAUSED` when `audio_kit/mute_on_focus_loss` is true (default on
  Android/iOS) - mobile stores expect silence when the app is backgrounded.
- AudioKit runs with `PROCESS_MODE_ALWAYS`, so sounds and music keep playing while the tree is paused;
  pause music yourself if the design wants silence in the pause menu.

## 8. Decoding from scripts (how the CLI hears)

`stream.instantiate_playback()` -> `playback.start(0.0)` -> `playback.mix_audio(1.0, frames)` (4.4+) returns
stereo float frames at the mix rate. `PackedVector2Array.to_byte_array()` is interleaved float32 already.
The CLI runs this in a private worker project (mix rate 48 kHz) for files outside the project and inside the
user's project for `res://` streams (post-import). Headless runs use the Dummy driver, which mixes in real
time: `audio mix` takes as long as the capture. Movie Maker (`--write-movie`) is deterministic but needs a
window; `audio encode` uses it (OGV writer, Vorbis audio demuxed by Node).

## 9. Sources

docs.godotengine.org (stable, 4.7): importing_audio_samples, audio_streams, audio_buses, classes
AudioStreamWAV, AudioStreamOggVorbis, AudioStreamMP3, AudioStreamRandomizer, AudioStreamInteractive,
AudioStreamSynchronized, AudioStreamPlaylist, AudioStreamPlayer3D, AudioEffectCompressor, AudioEffectLimiter,
AudioEffectCapture, AudioEffectRecord, AudioServer, AudioStreamPlayback, ProjectSettings ·
github.com/godotengine/godot PR #64488 (interactive music) · servers/audio/audio_driver_dummy.cpp.
