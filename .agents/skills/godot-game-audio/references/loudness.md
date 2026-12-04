# Loudness: targets, meters, how the CLI measures

Read this when setting the platform target, explaining why a sound got a gain, reading LUFS/true-peak
numbers, comparing with another meter, or when a level looks wrong.

Contents: 1. Units in one minute · 2. Platform anchors · 3. Category targets · 4. How the CLI measures ·
5. Validation · 6. Reading the numbers · 7. Sources · 8. Category loudness from 8 profitable games

## 1. Units in one minute

- **LUFS** (= LKFS): loudness through the K-weighting filter (a high shelf around 1.7 kHz + a 38 Hz
  high-pass), mean-square, `-0.691 + 10 log10(sum G_i z_i)`. 1 LU = 1 dB of level change.
- **Integrated (I)**: whole programme, 400 ms blocks (75% overlap), gated at -70 LUFS absolute and -10 LU
  below the ungated mean. Use for music, voice lines, ambience loops, the mix.
- **Momentary max (M)**: loudest 400 ms block. Use for one-shots (SFX, UI): a 120 ms coin has no meaningful
  integrated loudness, but its loudest 400 ms window is how loud it lands.
- **Short-term max (S)**: loudest 3 s window. Use for stingers and short musical cues.
- **True peak (dBTP)**: the peak of the reconstructed (4x oversampled) signal. Inter-sample peaks can sit
  0.5-3 dB above the sample peak and clip DACs and lossy codecs. Ceiling -1 dBTP.
- **LRA**: loudness range of short-term values (10-95 percentile, Tech 3342). Only meaningful for > 1 min.

## 2. Platform anchors (integrated loudness of the whole game mix)

| `profile.platform` | Anchor | Source |
|---|---|---|
| `console`, `pc` | -24 LUFS ±2 | GANG IESD Mix Reference Levels v03.02 (home); Sony ASWG-R001 home -24 ±2 |
| `handheld` | -18 LUFS ±2 | Sony ASWG-R001 portable |
| `mobile`, `web` | -16 LUFS ±2 | GANG IESD (mobile/handheld -16, LRA 10-15 LU) |
| any | true peak <= -1 dBTP | EBU R128, GANG, ASWG |

`profile.loudness.integrated_lufs` overrides the anchor. Phones apply AGC: content above ~-12 LKFS does not
get louder, only more squashed (Audiokinetic phone measurements). Broadcast R128 is -23 LUFS; games are not
broadcast, use the anchors above.

## 3. Category targets (offsets are a starting point, not a standard)

No authority publishes per-category game levels. The offsets below keep the relations measured in shipped hits
(§8) and are editable in `profile.loudness.categories`. Target = anchor + offset, tolerance `tolerance_lu` (2).
`audio audit` checks the relations between categories as played, whatever the offsets (§8, last table).

| Category | Offset | Measure | Bus | Reasoning |
|---|---|---|---|---|
| sfx | 0 | momentary max | SFX | gameplay feedback is the reference |
| ui | -6 | momentary max | UI | UI must be clear but never louder than gameplay |
| tick | -10 | momentary max | UI | dialogue/typing ticks, text bubbles: 4 LU under the tap (§8: >= 3 LU, 3/3) |
| voice | 0 | integrated | Voice | dialogue is the loudest sustained element; music ducks under it |
| music | -3 | integrated | Music | bed under gameplay |
| ambience | -13 | integrated | Ambience | felt more than heard: 7 LU under the tap (§8: >= 5 LU, 3/3). Was -8 until 0.2.0 (only 2 LU under the tap) |
| stinger | 0 | short-term max | Music | short musical events compete with SFX; a reward/level-up lands 6 LU over the tap (§8: >= 4, median 7) |

`audio profile show` prints the resulting numbers. The bank sets `SoundEvent.volume_db = target - measured`
(mean over the variations), clamped to [-30, +18] dB. Boosts > +12 dB warn: they lift the noise floor.

## 4. How the CLI measures (`scripts/lib/loudness.mjs`, `dsp.mjs`)

- **K-weighting at any sample rate.** The BS.1770 coefficients are published for 48 kHz only. The CLI
  designs both stages from their analog prototypes (libebur128 parameters: shelf f0 1681.97 Hz, gain
  3.99984 dB, Q 0.70718; high-pass f0 38.135 Hz, Q 0.50033) by bilinear transform. At 48 kHz this reproduces
  the published table to 1e-15; 44.1 kHz and others are equally exact by design.
- **Gating** per BS.1770-5: 400 ms blocks, 100 ms hop, -70 LUFS absolute gate, relative gate -10 LU.
- **Short clips** (< 400 ms) are zero-padded to one block, so a 100 ms blip gets a momentary value that
  matches what a meter shows when the sound plays once.
- **Mono = dual mono.** Godot plays a mono stream on both channels at full level, so a mono file is measured
  as two identical channels: +3.01 LU compared with a meter that treats it as one channel. Compare with
  other tools in "dual mono" mode (e.g. ffmpeg's `ebur128=dualmono=true`).
- **True peak**: 4x oversampling (2x at 88.2/96 kHz) with a polyphase windowed-sinc FIR (Kaiser beta 8,
  16 taps per phase), evaluated only where the filter has full support (no edge artefacts). Synthetic tests (sines
  at fs/4..fs/8 with phase offsets, known true peak) read within the Tech 3341 allowance of +0.2/-0.4 dB.
- **What gets measured**: `find`/`synth`/`inspect` measure the source file (decoded by Godot's worker project
  for Ogg/MP3). `bank` and `music` measure what Godot decodes **inside the project after import** (trim,
  mono, QOA) - that is what the player hears, so bank gains come from there.
- **Mix**: `audio mix` captures the Master bus (and each listed bus) with AudioEffectCapture while the scene
  runs headless, then measures I/M/S/TP/LRA on the capture.

## 5. Validation (`audio selftest`)

EBU Tech 3341 cases 1-5 (stereo sines at 1 kHz, -23/-33 dBFS, gated segments) are generated at 48 kHz and
44.1 kHz and measured: all within 0.02 LU of the expected value (spec tolerance ±0.1 LU). The K-weighting
table at 48 kHz matches BS.1770 to 9e-16. Synthetic true-peak tests (half-scale sines at fs/4, fs/6, fs/8 with phase
offsets: true peak -6.02 dBTP regardless of where the samples fall) read within +0.2/-0.4 dB. The official
Tech 3341 true-peak WAV files were not used (they are downloads, not generated).

## 6. Reading the numbers

- A one-shot at **-6 LUFS momentary** on a -16 target is 10 LU hot: the bank turns it down, fine - unless it
  is also brick-wall limited (dense, fatiguing even when quieter). Look at the waveform: flat-topped =
  squashed.
- **True peak after gain**: `inspect` computes TP + (target - level). A sound that reaches the target only
  with TP > -1 dBTP is peaky for its loudness (a sharp transient on a quiet body): the master limiter will
  catch it; fine for rare hits, tiring for frequent ones.
- **Integrated of the mix** off by > 2 LU on a short test scene: the scene may not be representative (only
  music, a loud boss) - say so before changing gains.
- Different meters disagree by ~3 LU on mono files (dual mono) and by fractions of a LU on very short
  clips (padding/gating conventions). Trust the CLI for relative decisions; it is consistent with itself.

## 7. Sources

ITU-R BS.1770-5 (2023) · EBU R128 v5, EBU Tech 3341 (meter, test cases), Tech 3342 (LRA) · Game Audio Network
Guild (GANG) IESD Mix Reference Levels v03.02 · Sony ASWG-R001 (via ITU-R BS.2434 and Audiokinetic
"Mastering a game with Wwise") · Audiokinetic blog "Loudness and frequency response on popular smartphones" ·
libebur128 (filter design parameters) · §8: our own measurements of 8 profitable mobile games (2026-11 study:
static data, live play, gameplay video).

## 8. Category loudness from 8 profitable games

Read this before setting or changing category offsets, and when `audio audit` reports `reward_over_ui`,
`ambience_quietest`, `dialogue_ticks` or `vo_over_music`. In 2026-11 we measured the audio files of 8
top-grossing mobile games with an EBU R128 meter. Five gave loudness data: Township (TS), Gardenscapes (GS),
Kingshot (KS), Backpack Brawl (BB), Idle Cult (IC). Kingdom Rush (KR) and Last Asylum (LA) gave only the mix
structure; Path of Kings gave nothing.

**Limits of the evidence.**
- These are **file** levels, before the middleware applies event, bus or snapshot gain. BB is the exception
  ("as played").
- Clips shorter than 0.4 s were looped or padded, so their momentary values read a little low.
- LA's audio could not be decoded. KS's ambience streams decoded as garbage and were left out. KR and PoK have
  no LUFS data.
- So one game's absolute number means little. The checks use the **relations** inside one game. Values are
  LUFS, integrated over the file (momentary for very short clips).

| Game | UI tap | Window / tutorial UI | Reward / level-up | Hit / kill | Music | Voice / dialogue | Ambience | Peaks | Mix structure |
|---|---|---|---|---|---|---|---|---|---|
| TS | -30.0 | -31.5 | collect -26.2, quest -14.7, level-up -23.2 | - | -13.3 (raw) | mentor bubble -33.4 | -37.0 | <= +0.4 dBTP (files peak-normalised) | snapshots mute or halve the music; half of the panels drop ambience to 0, the other half to 0.3 (-10.5 dB) |
| GS | -17 … -24 | dialogue bubbles -31 … -47, typing tick -36.7 | jingle -12.9, level win -15.4 | - | loading music -9.9 | (the bubbles) | -32 … -45 | - | - |
| KS | -29.0 (looped) | -30.4, tutorial -32.0 | -22.1, level-up -21.0, result -19.0 | hit -27.6, kill -30.5 | -25.9 | recorded voice -21.9 (±0.6 across lines) | -35.9 | <= -1.0 dBTP | music snapshot during guides; an open/close cue per window |
| BB | ≈ -30 as played | - | ≈ -29, stingers ≈ -26, level-up ≈ -24 | hits ≈ -33 (the quietest) | battle ≈ -31 | voice ≈ -24 | - | up to +0.7 dBTP | combat sounds: 1.0 s cooldown, 3 instances max, 10 voices; repeats climb in pitch (+0.5) |
| IC | -23.5 | - | ≈ -17, idol -16.9 | -19 … -20 | -18.5 | - | - | up to +1.2 dBTP (no SFX limiter) | - |
| KR | - | - | - | - | - | - | - | - | voice caps per group (GUI 4, bullets 8, deaths 3); re-trigger windows 0.45-1.5 s |
| LA | - | - | - | - | - | 346 voiced lines in 5 languages | - | - | music ducks under UI and cutscenes by side chain; music states switch inside one looping event |

**What they agree on** (k of n = games with evidence):
- **Reward over tap, 5/5.** The biggest reward or level-up stinger is louder than a UI tap: +15 (TS), +4…+11
  (GS), +8 (KS), +6 (BB), +6.6 (IC). The median is about **+7 LU**.
- **Ambience quietest, 3/3** (TS, GS, KS). It sits 6.9-7 LU or more under the UI tap. In GS the typing tick and
  the quietest ambience overlap, so ticks are not counted as a layer here.
- **Quiet ticks, 3/3.** Dialogue bubbles and typing ticks: TS -33.4, GS -36.7, KS -32.0. All are at or under
  -31 LUFS as files, and 3.0-3.4 LU or more under the tap.
- **Voice over music, 2/2** with recorded voice: KS +4 LU, BB +7 LU. KS normalises its lines to ±0.6 LU.
- **Ducking, 4/4** (TS, KS, BB, LA). The music ducks under dialogue, UI-heavy panels and cutscenes, set in data
  (a snapshot or a side chain).
- **Variants, 3/3.** Repeated clicks and hits have random takes: KS 4 clicks, BB 3-4 hits, LA 6 coin takes. KR and
  BB also cap voices per group and set re-trigger windows.
- **Peaks, 1/4.** Only KS keeps its files at or under -1 dBTP; the others ship hotter files. So the rule belongs
  to the output, not the files: a limiter on Master and the mix under -1 dBTP.

**Targets this skill checks** (`audio audit`, `scripts/lib/balance.mjs`). The level "as played" is:
- the event's level in its category measure, plus `gain_db`, plus the default `volume_db` of the event's bus;
- taken from the built bank when the engine runs;
- else the category target, for `gain_db: "auto"`;
- else the mean of the WAV variations measured in Node, for a fixed gain;
- unknown (NOTE `balance`) for Ogg/MP3 with a fixed gain under `--no-godot`.

| Check | Rule | Level | Evidence |
|---|---|---|---|
| `reward_over_ui` | loudest reward / level-up / stinger event >= loudest UI tap + 4 LU | FAIL | 5/5, median +7 |
| `ambience_quietest` | loudest ambience >= 5 LU under the loudest UI tap, and under the median of every other layer (sfx, taps, rewards, voice, music) | FAIL | 3/3 |
| `dialogue_ticks` | loudest dialogue/typing tick >= 3 LU under the loudest UI tap | WARN | 3/3, only 3 games |
| `vo_over_music` | median voice >= median music + 3 LU | WARN | 2/2 (KS, BB) |
| `ducking` (existing) | Music has a compressor keyed by Voice; `audio mix` measures 3-15 dB | WARN | 4/4 |
| `variations`, `polyphony` (existing) | frequent events >= 3 takes, never max_polyphony 1 | WARN | 3/3 variants; caps in KR, BB |
| `true_peak` (existing) | mix master <= -1 dBTP; HardLimiter on Master | FAIL in mix | only 1/4 files comply: rely on the limiter |

**Roles.** An event's role is `"role"` in sound-bank.json when set. Otherwise it comes from the category and the
words of the event id:
- **reward**: category `stinger`, or words like reward, level_up, rank_up, win, victory, quest, unlock, chest,
  claim, jingle, fanfare, prize, loot, achievement, complete;
- **tick**: category `tick`, or words typing, tick, bubble, dialog, letter, talk, babble, text;
- **tap**: any other `ui` event;
- **voice**, **music**, **ambience**: their categories; everything else is **sfx**.

Give an event a role when its name does not say it: `"chest_open": {"role": "reward", ...}`.

**Not checked** (say so in a report):
- the per-window open/close cues, the music snapshot per panel and the pitch climb on repeats are patterns to
  copy by hand;
- `audio mix` does not compare buses by category: a 20 s capture rarely holds a reward, a tap and a voice line.
