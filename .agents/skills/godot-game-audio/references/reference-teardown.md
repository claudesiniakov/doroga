# Reference Game Audio Teardown Lab (Quarantined Study & Sonic Bibles)

Use `audio ref` to study how top games in any genre actually sound: what materials/timbres they use,
which micro-events they voice, how loud rewards sit over UI taps, and what separates cohesive sound
design from a random stock collage.

## 1. Strict Legal Firewall (Non-Negotiable)

- Reference audio lives **exclusively** in `%LOCALAPPDATA%\godot-game-audio\refs\<slug>\`, NEVER inside
  a Godot project (`res://` or `.godot/`).
- Every reference clip uses the `ref:<slug>/<key>` prefix.
- `audio fetch`, `audio craft`, `audio import`, and `audio audit` **hard-refuse** (`EXIT.CHECKS`) any
  `ref:` ID or any file inside `refs/`.
- Reference audio is strictly for:
  1. **Listening** to per-role Reference Palette Reels via `read_file`.
  2. **Acoustic profiling** (LUFS hierarchy, duration, attack, spectral centroid, phone readability).
  3. **Writing `docs/audio/sonic-bible.md`** (heard sonic DNA + genre micro-event checklist).
  4. **Side-by-side A/B listening** (`audio listen ab --ref ref:<slug>/<key> #1 #2 #3`) and acoustic
     similarity ranking (`audio find "..." --like ref:<slug>/<key>`).

## 2. How to Acquire & Extract a Reference

1. **From an APK / XAPK / Godot `.pck` / extracted folder:**
   ```powershell
   node "$skillDir/scripts/audio.mjs" ref extract path/to/game.apk --as <slug>
   ```
2. **Directly from an Android emulator / device via ADB:**
   ```powershell
   node "$skillDir/scripts/audio.mjs" ref extract --adb-pkg com.example.game --serial emulator-5554 --as <slug>
   ```
3. **Universal fallback (encrypted Wwise/FMOD games or gameplay audio recordings):**
   ```powershell
   node "$skillDir/scripts/audio.mjs" ref add path/to/gameplay_audio_or_folder --as <slug>
   ```

What the extractor runs automatically:
- Unpacks `.apk`, `.xapk` (including split APKs), `.zip` via `bsdtar`.
- Collects direct `.wav`, `.ogg`, `.mp3` assets (preserving paths for role classification).
- Parses Godot `GDPC` `.pck` packs in pure Node.
- Carves embedded raw `RIFF...WAVE` and `OggS` (BOS→EOS) streams from `.resource`, `.resS`, `.assets`, `.obb`, `.bank` blobs.
- Detects FMOD (`FSB5`), Wwise (`BKHD`/`AKPK`/`.wem`), and compressed Unity (`UnityFS`); automatically invokes `vgmstream-cli` when installed.

## 3. Turning Reels into a Sonic Bible

1. Run `audio ref show <slug>` and `audio ref bible <slug> [--out docs/audio/sonic-bible.md]`.
2. **Call `read_file` on every per-role palette reel** (`reels/ui_tap.wav`, `reels/ui_window.wav`, `reels/coin.wav`, `reels/reward.wav`, `reels/hit.wav`, `reels/music.wav`).
3. Fill Section 2 of `docs/audio/sonic-bible.md` with concrete **heard rules**, not vague labels:
   - Material & timbre (*"dry wooden/ceramic tap ~70 ms, warm 800-2000 Hz body, no metallic hiss"*).
   - Pitch grammar (*"confirm ascends a major 3rd, cancel drops a minor 3rd, coin streaks climb +1 st"*).
   - Room & tail discipline (*"UI bone dry <= 120 ms; gameplay impacts share one subtle short room"*).
   - Genre micro-events (*"modal open/close has soft parchment whoosh; counter ticks sit -10 LU under gameplay"*).
   - Hard avoids (*"no 8-bit square buzz, no realistic gore squelch, no muddy room tone"*).

## 4. A/B Verification Loop

Whenever sourcing or crafting a hero sound for your game:
```powershell
node "$skillDir/scripts/audio.mjs" find "warm wooden ui tap" --category ui --like ref:<slug>/<key>
# 1. Listen to AUDIO REEL via read_file
# 2. Compare finalists directly beside the reference:
node "$skillDir/scripts/audio.mjs" listen ab --ref ref:<slug>/<key> 1 2 3
# 3. Listen to the A/B reel via read_file -> craft/shape if needed -> re-listen!
```
