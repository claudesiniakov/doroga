# Sound design for games: what makes feedback read

Read this when writing a sound brief, choosing between candidates, deciding how many variations an event
needs, designing UI sounds, judging a sound for phone speakers, or preparing taste questions for the owner.
Principles come from published game-audio practice (sources at the end); thresholds marked [heuristic] are
starting points, not standards.

Contents: 1. The job of a game sound · 2. Feedback hierarchy · 3. Brief template · 4. Timing and envelope ·
5. Spectrum and masking · 6. Variation · 7. UI sounds · 8. Ambience and beds · 9. Voice placeholders ·
10. Phone speakers · 11. Family consistency · 12. Owner questions

## 1. The job of a game sound

A game sound is information first, emotion second, realism last. It confirms an action (the jump happened),
reports a result (hit vs blocked vs miss), warns (enemy wind-up), and rewards (coin, level-up). Players learn
sounds as signals: a sound that changes meaning, or two events that sound alike, costs readability.

## 2. Feedback hierarchy (what may mask what)

1. Danger and failure cues (incoming attack, low health, alarm) - never masked.
2. Player action confirmation (attack, jump, shot, pickup).
3. Dialogue / voice (music ducks under it).
4. Results and rewards (hit confirm, coin, combo).
5. World and enemies (footsteps of others, machinery).
6. Music.
7. Ambience.
Higher tiers get the loudness, the bright 1-5 kHz band, the voice budget and the right to interrupt; lower
tiers get ducked, low-passed or culled first (AudioKit polyphony steals the oldest voice of the same event).

## 3. Brief template (3 lines before searching)

```
event: <id> - answers <action>, plays <how often: once / per minute / several per second>
character: <material/action words>, <short/long>, <dry/roomy>, <retro/foley/orchestral>, like <reference>
technical: category <sfx|ui|...>, <2d/3d/none>, <= <n> s, variations <n>, phone-critical <yes/no>
```

## 4. Timing and envelope

- Impacts, UI, pickups: attack (10->90%) under ~10-20 ms [heuristic] and **no head silence** (> 20 ms feels
  late; `edit/trim` removes it on import). Animation hits should line up with the transient, not the file
  start.
- Length follows the action: footsteps 0.1-0.3 s, hits 0.2-0.6 s, UI 0.03-0.2 s, explosions 1-3 s. Long tails
  on frequent sounds smear into mud - shorten or lower polyphony.
- Wind-ups and warnings must start before the danger: an enemy attack tell needs its sound on the tell
  frame, not on the hit.

## 5. Spectrum and masking

- Sounds that must cut through need energy in 1-5 kHz (the ear's most sensitive region); the sheet's
  centroid and the spectrogram show it.
- Avoid stacking many sounds in the same band (all low thuds, all mid-range bleeps). Give each tier its
  space: music lower-mid/wide, UI upper-mid/narrow, impacts broadband transient + body.
- Low end is expensive: it eats headroom and vanishes on small speakers. One bass-heavy element at a time.

## 6. Variation (fighting repetition fatigue)

- Frequent sounds need takes, not just pitch shifts: >= 3 variations [heuristic], 5-8 for footsteps/hits,
  up to ~12 for very frequent ones; Randomizer NO_REPEATS.
- Add random pitch ±0.5-2 semitones and volume ±1-1.5 dB on top [heuristic]; more pitch for small, cartoony
  sounds, less for musical/tonal ones (UI, coins in a key).
- Variations should match in level (spread <= ~4 LU - the bank warns) and family; if one take is clearly
  louder/brighter it becomes "the odd one" players notice.
- Cooldown (`cooldown` in the bank, e.g. 0.03 s) stops two identical triggers in the same frame from
  phasing/doubling. `max_polyphony` caps pile-ups (6 for coins, 2-3 for footsteps per character).

## 7. UI sounds

- Quieter than gameplay (category offset -6 LU), short, clean attack, no long reverb.
- One family: same synth or same material for hover/select/confirm/back/error, differing by pitch direction
  (confirm up, back/cancel down) and length (error longer, two-tone).
- Hover sounds are optional and must be very quiet and very short; never on scroll ticks without a
  cooldown.
- Pause-menu UI must play while the tree is paused (AudioKit's node already runs when paused).

## 8. Ambience and beds

- Seamless loops (seam check), long enough not to be recognised (20-60 s for beds, or layer a 10 s bed with
  random one-shots: birds, creaks).
- Level well under gameplay (-8 LU offset); stereo is fine for non-positional beds; positional sources
  (a fire, a machine) are mono 3D players.

## 9. Voice placeholders

`audio synth babble` makes a formant "voice" without words: right for testing subtitle timing, mouth flaps,
ducking and levels before real VO exists. Never ship it as dialogue. Real VO: record dry, consistent mic
distance, -1 dBTP peaks, measured at the voice target; one file per line, named by line id.

## 10. Phone speakers

Phone speakers reproduce little below ~250-550 Hz and roughly flat up to ~10 kHz; they are mono or nearly
so. The CLI's phone test applies a 300 Hz 4th-order high-pass to the mono sum and reports the loudness drop
[heuristic]: > 6 LU = thin, > 12 LU = the cue disappears (FAIL for SFX/UI/voice on mobile). Fixes: add a
click/transient or upper harmonics above 1 kHz to bass impacts, use the "missing fundamental" (harmonics
imply the bass), avoid sub-only rumble for important cues.

## 11. Family consistency ("one world")

- Pick a production style per game: chiptune/synth, stylised foley, realistic foley, orchestral. Mixing a
  realistic gunshot with chiptune coins reads as a store-bought collage.
- Same "room": dry sounds plus a shared reverb bus is more cohesive than sounds with different baked rooms.
- Prefer one pack/author per family (all UI from one Kenney pack; all footsteps from one session).

## 12. Owner questions (2-3, then decide)

- "Name 1-2 games whose sound you like for this project." (sets family and loudness style)
- "Retro/synth, stylised, or realistic?" and "Dry and close, or roomy?"
- "Which sounds are the stars?" (they get the audition rounds; the rest can be placeholders)
- For music: "What should the player feel in <state>?" and "Loops in the background or more present?"
Write the answers into `profile.style` so later sessions do not ask again.

Sources: Karen Collins, *Game Sound* (MIT Press, 2008) · Rob Bridgett, *Leading with Sound*
(Routledge, 2021) · GDC talks on readability and mix hierarchies (e.g. "Overwatch - The Elusive Goal: Play by Sound",
GDC 2016) · Audiokinetic blog (smartphone frequency response) · Game Audio Network Guild resources.
