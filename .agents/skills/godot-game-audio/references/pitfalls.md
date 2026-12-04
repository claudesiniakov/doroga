# Pitfalls: what broke, how it showed, the workaround

Read this when something behaves differently from the docs, when a loop/transition/level is off after an
import, or before touching the encode/decode pipeline. Each entry: symptom -> cause -> evidence -> what the
CLI does / what you do. Verified on Godot 4.7.1, Windows 11, unless marked [docs].

1. **Ogg loop skips its start / loops early.** `beat_count > 0` on an Ogg/MP3 makes Godot loop at
   `beat_count * 60 / bpm` instead of the file end (the import page still calls it "unused"). Evidence: a
   padded loop with beat_count 16 skipped ~60 ms per wrap in the music render. CLI: `import`/`music` keep
   `beat_count = 0` when `loop_offset > 0`; bpm/bar_beats still drive bar transitions.
2. **Changed `.import` params have no effect after headless reimport.** `godot --headless --import` sees an
   up-to-date `.md5` and keeps the old artifact. Evidence: loop/bpm edits stayed ineffective in
   the decoded stream after a plain headless reimport.
   CLI: `invalidateImport` deletes `.godot/imported/<file>-<hash>.*` and the `.md5`, then imports.
3. **Naive Ogg loop clicks.** the encoded audio starts a millisecond or two late relative to the input
   (the CLI measures it: `delayMs`), so "WAV loop -> Ogg" is not sample-exact. CLI: `encode --loop` feeds Godot the loop plus its own
   first `pad` seconds (total = whole 50 fps frames), demuxes, imports with `loop_offset = pad`; verified by
   decoding the wrap through Godot (seam ratio 0.1-0.2, level within 0.12 LU of the WAV).
4. **No ffmpeg, no Ogg encoder in Godot.** The only built-in path to Vorbis is the Movie Maker OGV writer,
   which **needs a window** (no `--headless`): a Godot window opens for about the clip's length. MP3 cannot
   be encoded at all. CI/servers without a display cannot run `audio encode`; supply Ogg files instead.
5. **`random_pitch` is not ±%.** It is a multiplier: pitch in [1/rp, rp]. 4.7's inspector shows
   `random_pitch_semitones`; the stored property is still the multiplier. Bank: `2^(st/12)`.
6. **Bar/beat transitions never fire from a WAV clip.** AudioStreamWAV has no bpm/beat grid. CLI: `music`
   warns `beat_grid`; encode such clips to Ogg.
7. **Player silently on Master.** A player whose bus was never changed has no `bus =` line in the .tscn and
   plays on Master: volume sliders and ducking never reach it. CLI: `bus check`/`audit` FAIL
   `master_player`.
8. **Mono measures 3 LU quieter elsewhere.** Godot plays mono on both channels; the CLI measures dual mono.
   An external single-channel meter reads 3.01 LU lower. Not a bug: compare in dual-mono mode.
9. **QOA shifts level a little.** QOA is lossy; for noisy, near-full-scale material the decoded level can
   differ by about 1 dB (fixture: -6.0 LUFS source -> -7.1 LUFS as played). The bank measures post-import
   audio, so gains are right; `inspect` on the source can disagree slightly.
10. **`AudioEffectLimiter` deprecated** [docs]. Use `AudioEffectHardLimiter`, last on Master. `bus init
    --replace-limiter` swaps an old one.
11. **Headless mixing is real time.** The Dummy driver mixes at wall-clock pace; `audio mix --seconds 20`
    takes ~20 s plus startup. Offline paths (`mix_audio` decode, music render) are fast because they pull
    frames directly from streams, not from the AudioServer.
12. **Movie Maker WAV needs a window too**, so it is not used for mix capture; capture uses
    AudioEffectCapture appended to each listed bus for the run (the project files are not
    changed).
13. **`finished` never fires for looping streams** [docs]. Don't chain logic on it for music.
14. **Web "Sample" playback** (default on web) disables bus effects like reverb and doppler [docs]; ducking
    through a compressor on a bus may not apply. Ask about the web build before relying on effects.
15. **Android ignores `audio/driver/output_latency`** [docs]. Latency is device-dependent; rhythm games
    need an in-game offset calibration.
16. **Autoload name clash.** An autoload called `AudioKit` hides the `AudioKit` class. The addon needs no
    autoload: it adds a node named "AudioKitRuntime" under the root on first use (calls before the tree is
    ready are queued).
17. **Class cache.** A freshly copied addon's `class_name`s are unknown to scripts until Godot rescans
    (`--import` or the editor). CLI: `prepareProject` imports when the addon changed or the global class
    cache lacks AudioKit. Other skills detect AudioKit via `ProjectSettings.get_global_class_list()`.
18. **Exit-time noise.** `--script` runs print "resources still in use at exit" / "ObjectDB instances
    leaked" on quit; these are filtered and not counted as engine errors. Real `SCRIPT ERROR` lines are.
19. **`mix_audio` is 4.4+**, `AudioStreamWAV.load_from_file` 4.4+, `AudioStreamMP3.load_from_file` 4.7
    [docs]. `doctor` requires 4.4; MP3 decoding of loose files needs 4.7.
20. **`AudioEffectRecord.save_to_wav()` can't write QOA/ADPCM** [docs]: irrelevant to the CLI (it writes
    float WAV itself), relevant if game code records.
21. **`#n` is per search.** A new `find`/`synth` renumbers; importing `#3` after another search imports
    the wrong sound. Use full ids (`synth:coin/s7-2`, `freesound:123456`) when in doubt. Evidence: a broken
    synth run once left an older last-search and `import #1` took the wrong item (caught by the sheet).
22. **Re-running `synth` replaces the item**, including its encoded Ogg. Encode after the final synth run.
23. **`import --force` with a different extension** used to leave stale manifest rows; it now removes
    entries under the event folder first. If you move files by hand, run `audio audit` (`manifest`,
    `untracked`).
24. **Publisher download pages.** Kenney/Sonniss/ZapSplat are downloaded by the owner; never automate
    their pages. BBC RemArc is non-commercial.
