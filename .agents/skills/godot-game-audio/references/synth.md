# Synth: sfxr sounds, babble voice, loop sketches

Read this when making retro/arcade SFX or UI sounds, tuning a preset, adding variations by mutation,
needing a placeholder voice or music loop, or deciding whether synthesis is the right source at all.

Contents: 1. When synth is right · 2. Presets · 3. Parameters · 4. Mutation = variations · 5. Babble ·
6. Loop sketches · 7. Licensing · 8. Sources

## 1. When synth is right

- The game is retro/pixel/arcade/minimal and wants chiptune feedback: synth is the **final** source.
- Any game, early: placeholders with the right timing/length/level so the mix and code can be built before
  real sounds exist. Tell the owner they are placeholders.
- Not right for: realistic foley (footsteps on gravel, cloth, doors), natural ambience, real voices,
  orchestral music. Use packs/Freesound.

## 2. Presets (`presets/synth/*.json`)

| Preset | sfxr generator | Category | Frequent |
|---|---|---|---|
| coin | pickupCoin | sfx | yes |
| jump | jump | sfx | yes |
| laser | laserShoot | sfx | yes |
| hit | hitHurt (retuned: noise burst, punch, short) | sfx | yes |
| hurt | hitHurt | sfx | no |
| explosion | explosion | sfx | no |
| powerup | powerUp | sfx | no |
| blip | blipSelect | ui | no |
| select | blipSelect | ui | no |

A preset = `generator` + `seed` (picks the base sound from the generator's random space) + `overrides`
(sfxr parameters forced after generation) + `mutate.amount` + `keywords` (EN/RU, used by `audio find` to map
"coin pickup" / "монета" to the preset). Copy a preset file to make a project-specific one; change `seed` to
browse the generator's family (`audio synth coin --seed 12`).

## 3. Parameters (jsfxr names, normalised 0..1 unless noted)

| Group | Params | Effect |
|---|---|---|
| Wave | `wave_type` 0 square, 1 saw, 2 sine, 3 noise; `p_duty`, `p_duty_ramp` | square duty = hollow -> thin |
| Pitch | `p_base_freq`, `p_freq_limit`, `p_freq_ramp` (-1..1), `p_freq_dramp` | start pitch, slide down/up |
| Vibrato | `p_vib_strength`, `p_vib_speed`, `p_vib_delay` | wobble |
| Envelope | `p_env_attack`, `p_env_sustain`, `p_env_punch`, `p_env_decay` | length and shape (keep attack 0 for hits) |
| Filters | `p_lpf_freq`, `p_lpf_ramp`, `p_lpf_resonance`, `p_hpf_freq`, `p_hpf_ramp` | darker / thinner |
| Phaser | `p_pha_offset`, `p_pha_ramp` | flange |
| Repeat/arp | `p_repeat_speed`, `p_arp_speed`, `p_arp_mod` (-1..1) | retrigger, the coin's upward step |
| Level | `sound_vol` | irrelevant: the CLI normalises to the category target |

Practical moves: too low/boomy for phones -> raise `p_base_freq` or `p_hpf_freq`; too long -> lower
`p_env_decay`/`p_env_sustain`; too harsh -> lower `p_lpf_freq` or use `wave_type` 2; "softer" UI -> sine with
short decay; heavier hit -> noise + `p_env_punch` 0.4-0.6 + `p_freq_ramp` negative.

## 4. Mutation = variations

`audio synth coin --mutate 4` renders the base and 4 variations. Each variation moves a few
`SAFE_MUTATE` parameters (pitch, ramp, duty, envelope, filters, vibrato speed) by up to `mutate.amount`, and
**always** moves pitch (alternating up/down with the index: roughly ±0.7..1.8 semitones) and decay, so no
variation can come out identical to the base. All variations get the base's normalisation gain (the base
hits the category target; peaks stay <= -1 dBFS), so their level differences are real and the bank's spread
check stays honest. Deterministic: preset + seed + index always give the same file.

Read the sheet: the variations should look like the same gesture (same envelope family) with small pitch and
length differences. If one stands out (much longer, different arpeggio), drop it from the import.

## 5. Babble (placeholder voice)

`audio synth babble --seconds 2.5 [--pitch 170] [--seed n]`: a sawtooth source (pitch varied per
syllable, slight glide) through two vowel-formant band-passes; syllables of 80-200 ms with short gaps and
occasional longer pauses. It has the level, rhythm and
spectrum of speech without words. Use it to test subtitle timing, voice ducking (`audio mix` measures how
much the Music bus drops under Voice) and the voice category level. Not dialogue; never ship it.

## 6. Loop sketches

`audio synth loop --mood explore|combat|boss|menu [--bars 4] [--bpm n] [--layers drums,bass,lead,pad]
[--stems] [--seed n]`.

| Mood | bpm | Character |
|---|---|---|
| explore | 100 | minor pentatonic, pad, sparse lead |
| combat | 140 | four-on-the-floor, driven bass, busier lead |
| boss | 150 | dissonant scale (b2, tritone), heavy drive |
| menu | 90 | major pentatonic, pad, gentle |

Rendered circularly (tails wrap to the start), DC removed per loop, so the loop is seamless by construction
(seam ratio ~0 when decoded by Godot after `audio encode --loop`). `--stems` writes one file per layer with the
**same gain** as the full mix (so stems sum back to the mix) for `AudioStreamSynchronized` tests. These are
structural placeholders (correct tempo, bars, loudness, seams) - not music to ship.

## 7. Licensing

sfxr is MIT (DrPetter); this port follows jsfxr's parameter names. Generated sounds are the project's own:
license `own`, author "godot-game-audio synth", source id `synth:<preset>/s<seed>-<k>`. No attribution needed.

## 8. Sources

drpetter.se/project_sfxr.html (sfxr, MIT) · github.com/chr15m/jsfxr (parameter names) ·
github.com/increpare/bfxr2 · sfbgames.itch.io/chiptone (alternative tools the owner may prefer by hand) ·
formant frequencies: Peterson & Barney (1952) vowel data.
