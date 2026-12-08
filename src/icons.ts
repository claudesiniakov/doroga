/** Единый набор векторных иконок, экспортированных напрямую из Figma (public/ui/icons/). */
const img = (file: string, w: number, h: number, cls = 'ico') =>
  `<img class="${cls}" src="./ui/icons/${file}.svg" width="${w}" height="${h}" alt="" aria-hidden="true" draggable="false" />`;

export const ICON = {
  battery: img('battery', 20, 20),
  wrench: img('wrench', 20, 20),
  police: img('siren', 24, 24),
  siren: img('siren', 24, 24),
  shield: img('checkbox-checked', 20, 20),
  soundOn: img('volume-on', 20, 20),
  soundOff: img('volume-off', 20, 20),
  pause: img('pause', 20, 20),
  wheel: img('steering-wheel', 36, 36, 'ico ico-wheel'),
  wheelLg: img('steering-wheel', 64, 64, 'ico ico-wheel-lg'),
  calendar: img('calendar', 20, 20),
  close: img('close', 24, 24),
  chevronsUp: img('chevrons-up', 24, 24),
  zap: img('zap', 24, 24),
  zapWarn: img('zap-warn', 24, 24),
  thumbsUp: img('thumbs-up', 24, 24),
  spark: img('zap', 24, 24),
  exit: img('zap', 24, 24),
  alert: img('siren', 24, 24),
  traffic: img('zap', 20, 20),
  hazard: img('siren', 20, 20),
  oncoming: img('siren', 24, 24),
  roadNarrow: img('zap', 20, 20),
  swatchWhite: img('swatch-white', 16, 16, 'ico-swatch'),
  swatchBlack: img('swatch-black', 16, 16, 'ico-swatch'),
  check: img('checkbox-checked', 28, 28, 'ico-chk'),
} as const;
