# Principles: what makes an effect read, and what "juice" is for

Read this when you design or critique an effect (polish mode, a new recipe, "it looks wrong / weak / noisy"),
or when you need to explain a choice to the user. Numbers live in `juice.md`, safety in `accessibility.md`.

## Contents
1. Readability first (Riot VFX style guide)
2. Value, colour, saturation hierarchy
3. Shape language
4. Timing: anticipation -> impact -> dissipation
5. Juice: feedback that confirms the player's action
6. Restraint: when juice hurts
7. Critique checklist (polish mode)
8. Sources

## 1. Readability first
League of Legends' VFX style guide [1] puts **gameplay clarity** above beauty: a player must tell in a
glance *what happened, who did it, and where the danger is*. Rules that transfer to any action game:
- The effect may never hide the thing the player must react to (enemy tell, projectile, their own character).
  `fx measure` reports peak screen coverage at gameplay framing: a hit spark above ~12 % of the view or a big
  effect above ~60 % is a warning (profile `coverage_*_max`, heuristics).
- **Big = important.** Size, brightness and duration are a budget spent on importance. A basic attack that
  is as loud as an ultimate leaves nothing for the ultimate.
- Effects that persist (auras, buffs, weather) must be quieter than the events on top of them.
- Team / threat colour coding is gameplay information, not decoration: friendly vs enemy colours never swap
  between effects (palette keys `friendly`, `enemy`).

## 2. Value, colour, saturation hierarchy
Value (brightness) reads first, then saturation, then hue [1]. The film's **VALUE** row is the dark row in
grey: if the shape does not read there, colour will not save it.
- One hot core (white / near white) per effect, surrounded by saturated mid tones, fading to darker or
  desaturated edges. Explosion: white flash -> orange fireball -> dark smoke.
- Additive blending only gets brighter: it vanishes on bright backgrounds (film **LIGHT** row). Effects that
  must read everywhere need a `mix` component (smoke, dark debris, a darker outline ring).
- Saturated red covering a large area is also a photosensitivity risk (`accessibility.md`).

## 3. Shape language
Riot ties shapes to meaning [1]: knock-ups are vertical, roots/slows sit on the ground, sharp angular shapes
mean damage, round soft shapes mean benign (heal, pickup).
- Direction carries cause: hit sparks fly *away* from the attacker (`align: velocity` streaks), dust kicks
  sideways along the ground, heals rise.
- Ground-aligned rings (`align: ground`) say "this happened here / to this unit"; billboards say "in the air".
- Silhouette over detail: a few big readable shapes beat many small ones (and cost less overdraw).

## 4. Timing: anticipation -> impact -> dissipation
The classic animation principles (anticipation, squash and stretch, timing - Thomas & Johnston, *The
Illusion of Life*, 1981 [2]) apply to effects:
- **Anticipation** (optional, for big or charged moves): gather inward, darken, glow builds
  (`level_up_burst` gathers for 0.35 s before the burst). Telegraphs danger; gives the player time to react.
- **Impact**: the peak lands in **1-3 frames**. The frame the hit connects must already show the flash.
  A slow fade-in on an impact reads as lag.
- **Dissipation**: longer and softer than the impact (smoke, embers, falling debris); it carries weight and
  tells where it happened after the player looked away. Short for frequent effects (hit spark ~0.2-0.3 s
  total), long for rare ones (explosion 1.5-2.5 s).
`fx film` prints the measured phases (`first visible`, `peak`, `50 % decay`, `gone`) - check them against
this shape: peak early, decay slower than attack.

## 5. Juice: feedback that confirms the player's action
"Juice" (Jonasson & Purho, *Juice it or lose it*, 2012 talk [3]; Nijman, *The Art of Screenshake*, 2013
[4]) = many small, layered responses to one input so that the action *feels* like it had force:
hit flash on the target, hitstop (a few frames of freeze), camera shake, knockback, particles, sound, a
number, a lingering mark ("permanence" - Nijman keeps shells and corpses). Each is cheap; together they turn
"a number went down" into "I hit that".
- Layer by importance: a routine hit gets a white flash on the target + a small knockback + spark (+ a number);
  a rare big event (boss slam, crit finisher, damage to the hero) adds a short shake (<= 0.5 s) and a few frames
  of hitstop; a kill gets a confirmation (puff, word or number pop). `Juice.hit(target, "light"|"medium"|"heavy",
  effect, at, attacker)` encodes this. In 8 profitable mobile games routine hits had 0 shake and 0 hitstop (8/8):
  feel-budget.md §1a.
- Feedback must be **immediate** (same frame as the input's result) and **proportional** (bigger cause,
  bigger response). Disproportion lies to the player.
- Sound is half of impact; this skill writes a `suggest.sound` brief per recipe for the audio skill.

## 6. Restraint: when juice hurts
- Repetition: what feels great once grates the 500th time. Frequent events get the subtlest version.
- Shake and flashes are accessibility problems (XAG 117/118): always scaled by player settings.
- Hitstop on every tiny hit makes combat feel sticky; reserve it for hits the player initiated.
- Screen-space effects (shockwave, full-screen flash) on enemy actions steal the player's attention.
- Readability beats spectacle in competitive and mobile games; spectacle can win in single-player power
  fantasies - ask which game this is.

## 7. Critique checklist (polish mode)
1. Watch the film's dark row: can you name the three phases and their frames?
2. Value row: does the shape read in grey?
3. Light row: does anything vanish (additive-only effect on a bright level)?
4. Coverage at gameplay framing: is the target / enemy still visible at the peak frame?
5. Proportion: compare with the next smaller and bigger event in the game.
6. Repetition: trigger it 10 times in 3 s (`fx measure` counts flashes per second for one spawn; spam it in
   the game too).
7. Colour meaning: does the palette key match the gameplay meaning?

## 8. Sources
[1] Riot Games, "/dev: League's VFX Style Guide" (2017) https://nexus.leagueoflegends.com/en-us/2017/10/dev-leagues-vfx-style-guide/ ; "/dev: Clarity in League" https://www.riotgames.com/en/news/dev-clarity-in-league
[2] F. Thomas, O. Johnston, *The Illusion of Life: Disney Animation* (1981) - the 12 principles (secondary
summaries widely available).
[3] M. Jonasson, P. Purho, "Juice it or lose it" (talk, 2012; video widely mirrored) - venue/year not
re-verified for this skill.
[4] J. W. Nijman (Vlambeer), "The Art of Screenshake" (INDIGO 2013), summary: https://www.gamedeveloper.com/design/vlambeer-co-founder-shares-advice-on-building-better-action-games
