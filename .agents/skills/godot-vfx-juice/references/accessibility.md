# Accessibility: photosensitivity, motion, and the player settings every juicy game needs

Read this when an effect flashes, pulses, strobes or uses saturated red; when you add camera shake, screen
shake, slow-mo or screen distortion; when `fx measure` reports `photosensitivity.*`; or when wiring the
options menu.

## Contents
1. Why it is a gate, not a preference
2. The flash rules (WCAG 2.3.1, ITU-R BT.1702, XAG 118)
3. How `fx measure` checks them
4. Motion: shake, bob, slow-mo, distortion (XAG 117)
5. Player settings (`JuiceSettings`) and where they apply
6. Design rules that keep you far from the limits
7. Sources

## 1. Why it is a gate
Flashing content can trigger seizures in people with photosensitive epilepsy; camera motion causes nausea
for many more players. Both are cheap to avoid at design time and expensive to fix after a complaint (or a
platform certification failure). In this skill a photosensitivity FAIL blocks "done" the same way a crash does.

## 2. The flash rules
**WCAG 2.2, SC 2.3.1 Three Flashes or Below Threshold** [1]: content does not flash more than **3 times in any
1-second period**, unless the flash is below the general flash *and* red flash thresholds.
- **General flash**: a pair of opposing changes in relative luminance of **10 % or more** of the maximum,
  where the relative luminance of the darker image is **below 0.80**. (A pair = up and back down.)
- **Red flash**: any pair of opposing transitions involving a **saturated red** - WCAG 2.2: R/(R+G+B) >= 0.8
  and a change in chromaticity of **delta u'v' > 0.2** in CIE 1976 UCS.
- **Area**: flashes count only if together they cover at least **0.006 sr = 25 % of any 10-degree visual
  field** - for a 1024 x 768 screen at typical distance, a **341 x 256 px** rectangle is a 10-degree field.
  So the threshold is ~25 % of a *screen-third window* (about 1/36 of the screen when concentrated), **not**
  25 % of the whole screen.
**ITU-R BT.1702** (broadcast) [2]: flash = luminance change of >= 20 cd/m^2 where the darker image is below
160 cd/m^2; also warns about sequences longer than 5 s even under the limit.
**Xbox Accessibility Guideline 118** [3]: no more than 3 flashes per second, flashing area ~20 % of the
screen, red flash formula (R - G - B) x 320 > 20 on sRGB, avoid spatial patterns with > 10 % contrast;
recommends Harding FPA testing for shipped titles.

## 3. How `fx measure` checks them
- Captures the effect at gameplay framing (60 fps, windowed), converts each frame to a grid of cells
  (linear-light relative luminance, CIE u'v'), and finds **per-cell flashes** with hysteresis (a change must
  exceed 0.10 and the darker state be < 0.80).
- Counts flashes in a trailing 1 s window per cell (`floor(transitions / 2)`), then asks whether **25 % of
  any W/3 x H/3 window** flashes at that rate (integral image) - the WCAG area rule.
- `photosensitivity.general`: FAIL above `flash_max_per_s` (3), WARN at exactly 3 ("repeated triggers will
  exceed it"), PASS otherwise with the largest changing area.
- `photosensitivity.red`: cells with R/(R+G+B) >= 0.8 whose chromaticity moves by delta u'v' > 0.2. Profile
  `accessibility.red_flash`: **`strict`** (default skill policy - *any* area-qualified saturated-red flash
  fails, because games repeat effects) or `wcag` (fails only above 3/s).
- Unit checks of the analyser (synthetic frames): 4 Hz full screen -> FAIL, 3 Hz -> WARN, a single flash ->
  PASS, a 1 % tiny flash -> PASS, a 5 % flash at 6 Hz -> FAIL (area-qualified in its window), a red pulse ->
  red FAIL, dark red -> PASS. Fixtures `flash_4hz` and `red_flash` FAIL in the real pipeline.
- Limits: one spawn is measured. **Repetition is the real risk** - three hits per second each with a flash
  is 3 flashes/s. Multiply by how often the game triggers it; `Juice.flash` and `Juice.screen_flash` rate-limit
  to 3/s for exactly this reason. This is a screening tool, not a certification (that is Harding FPA or
  equivalent).

## 4. Motion (XAG 117)
XAG 117 [4]: avoid or let players reduce camera shake, head bob, motion blur, screen distortion; provide a
toggle and ideally a 0-100 % slider. Applies to: `Juice.shake` (scaled by `shake_scale`), slow-mo and
shockwave (off with `reduce_motion`), punch/squash (40 % with `reduce_motion`). Knockback is gameplay (moves
the enemy) and stays.

## 5. Player settings (`JuiceSettings`)
Static API, persisted in `user://juice_settings.cfg`, defaults from the profile `accessibility` section:
```gdscript
JuiceSettings.set_shake_scale(0.5)     # 0..1 slider "Camera shake"
JuiceSettings.set_flash_scale(0.0)     # 0..1 slider "Flashing effects"
JuiceSettings.set_reduce_motion(true)  # toggle "Reduce motion": shake 0, no slow-mo/shockwave
```
Every `Juice` call reads them; your own effects should too (`JuiceSettings.get_flash_scale()` x your alpha).
`fx lint` warns (`no-shake-setting`, `no-flash-setting`) when the project shakes or flashes and nothing
outside the addon calls these setters - i.e. the options menu does not expose them. Offer them on first
launch for games with heavy effects.

## 6. Design rules that keep you far from the limits
- Flash the **target**, not the screen. A white sprite flash covers a few % of the screen.
- Full-screen flashes: <= 0.6 alpha (config cap), never saturated red, never in loops; prefer a vignette or a
  short darkening.
- Strobing lights (alarms, lightning, muzzle flashes of automatic weapons) are flashes: limit rate and area.
- Hurt feedback: a red *vignette* at the edges with soft alpha, not a full-screen red pulse.
- Shake: small default (trauma^2 makes most hits tiny), rotational in 3D, never on UI.

## 7. Sources
[1] W3C, Understanding SC 2.3.1 (WCAG 2.2) and definitions of general/red flash thresholds: https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html
[2] ITU-R BT.1702: https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1702-0-200502-I!!PDF-E.pdf
[3] Xbox Accessibility Guideline 118 (photosensitivity): https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/118
[4] Xbox Accessibility Guideline 117 (visual distractions and motion settings): https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117
