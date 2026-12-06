import * as THREE from 'three';

export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
export const YEAR_DAYS = 365;

export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SeasonState {
  dayOfYear: number;
  month: number;
  dayOfMonth: number;
  season: SeasonName;
  /** Снежный покров на земле, дороге и ветвях (0..1). */
  snow: number;
  /** Заснеженность дальних горных вершин (0..1, сходит позже весной и ложится раньше в ноябре). */
  mountainSnow: number;
  /** Интенсивность падающего снега (0..1). */
  snowfall: number;
  /** Влажность асфальта и грунта в оттепель и позднюю осень (0..1). */
  wetness: number;
  /** Весенняя свежесть, молодая листва и цветение (0..1). */
  spring: number;
  /** Золотая осень: лимонные берёзы, медные дубы, янтарные склоны (0..1). */
  autumn: number;
  /** Поздняя прохладная осень / ноябрьское предзимье (0..1). */
  lateAutumn: number;
  /** Осенний листопад в VFX (0..1). */
  leafFall: number;
  /** Весенние лепестки / солнечный пух в VFX (0..1). */
  blossom: number;
  /** Густота лиственных крон: 1 — полная крона, 0.15..0.95 — облетание/почки, 0 — голые ветви. */
  leafCover: number;
  /** Угол высоты солнца, градусы. */
  sunElevationDeg: number;
  sunIntensity: number;
  hemiIntensity: number;
  fogDensity: number;
  /** Коэффициент сцепления шин с дорогой (1.0 летом, 0.95 в оттепель, 0.88 зимой). */
  gripScale: number;

  // Переиспользуемые цвета (zero-alloc)
  readonly sunColor: THREE.Color;
  readonly hemiSky: THREE.Color;
  readonly hemiGround: THREE.Color;
  readonly fogColor: THREE.Color;
  readonly styleShadowTint: THREE.Color;
  readonly styleSunTint: THREE.Color;
  hudAccent: string;

  // Дискретные пороговые флаги для пропов и трафика
  bareDeciduous: boolean;
  winterTrees: boolean;
  festiveLights: boolean;
  warmCoastProps: boolean;
  sailSeason: boolean;
  beachSeason: boolean;
  motoSeason: boolean;
  tillerSeason: boolean;
}

interface ClimateKnot {
  day: number;
  snow: number;
  mSnow: number;
  snowfall: number;
  wet: number;
  spring: number;
  autumn: number;
  lateAutumn: number;
  leafFall: number;
  blossom: number;
  leafCover: number;
  sunElev: number;
  sunInt: number;
  hemiInt: number;
  fogDens: number;
  sunCol: number;
  hemiSky: number;
  hemiGnd: number;
  fogCol: number;
  shTint: readonly [number, number, number];
  sunTint: readonly [number, number, number];
}

// 24 полумесячные контрольные точки (1-е и 15-е число каждого месяца, замкнуты по кругу 365 → 0).
// Январь (день 14) и Июль (день 195) в точности совпадают с утверждёнными эталонами Visual Bench!
const KNOTS: readonly ClimateKnot[] = [
  // Январь 1 (0) и Январь 15 (14) — Пик альпийской зимы (эталон)
  {
    day: 0, snow: 1.00, mSnow: 1.00, snowfall: 0.95, wet: 0.00, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 14.0, sunInt: 3.90, hemiInt: 1.54, fogDens: 0.00128,
    sunCol: 0xe6f1ff, hemiSky: 0xb8dcff, hemiGnd: 0x8ea4be, fogCol: 0xc4d8ee,
    shTint: [0.90, 0.99, 1.18], sunTint: [1.03, 1.02, 1.00],
  },
  {
    day: 14, snow: 1.00, mSnow: 1.00, snowfall: 0.95, wet: 0.00, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 14.0, sunInt: 3.90, hemiInt: 1.54, fogDens: 0.00128,
    sunCol: 0xe6f1ff, hemiSky: 0xb8dcff, hemiGnd: 0x8ea4be, fogCol: 0xc4d8ee,
    shTint: [0.90, 0.99, 1.18], sunTint: [1.03, 1.02, 1.00],
  },
  // Февраль 1 (31) и Февраль 15 (45) — Поздняя зима
  {
    day: 31, snow: 0.97, mSnow: 1.00, snowfall: 0.80, wet: 0.04, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 14.5, sunInt: 3.98, hemiInt: 1.54, fogDens: 0.00126,
    sunCol: 0xe9f2ff, hemiSky: 0xb8dcff, hemiGnd: 0x90a5be, fogCol: 0xc7daee,
    shTint: [0.90, 0.99, 1.18], sunTint: [1.03, 1.02, 0.99],
  },
  {
    day: 45, snow: 0.86, mSnow: 0.98, snowfall: 0.45, wet: 0.16, spring: 0.06, autumn: 0.00, lateAutumn: 0.05, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 15.2, sunInt: 4.10, hemiInt: 1.55, fogDens: 0.00124,
    sunCol: 0xf0f4ff, hemiSky: 0xb4dcff, hemiGnd: 0x8fa0b2, fogCol: 0xcbdcec,
    shTint: [0.90, 0.99, 1.18], sunTint: [1.03, 1.03, 0.99],
  },
  // Март 1 (59), Март 15 (73) и Март 23 (81) — Плавная весенняя оттепель и проталины!
  {
    day: 59, snow: 0.66, mSnow: 0.92, snowfall: 0.14, wet: 0.42, spring: 0.16, autumn: 0.00, lateAutumn: 0.22, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 16.0, sunInt: 4.22, hemiInt: 1.54, fogDens: 0.00122,
    sunCol: 0xf6efe6, hemiSky: 0xaed8ff, hemiGnd: 0x889496, fogCol: 0xcfdde8,
    shTint: [0.89, 0.99, 1.18], sunTint: [1.03, 1.03, 0.98],
  },
  {
    day: 73, snow: 0.34, mSnow: 0.80, snowfall: 0.00, wet: 0.50, spring: 0.42, autumn: 0.00, lateAutumn: 0.14, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 17.0, sunInt: 4.35, hemiInt: 1.56, fogDens: 0.00116,
    sunCol: 0xfcf0de, hemiSky: 0xa4d8ff, hemiGnd: 0x82987e, fogCol: 0xd0e2ee,
    shTint: [0.89, 0.99, 1.18], sunTint: [1.03, 1.04, 0.98],
  },
  {
    day: 81, snow: 0.12, mSnow: 0.72, snowfall: 0.00, wet: 0.36, spring: 0.64, autumn: 0.00, lateAutumn: 0.04, leafFall: 0.00, blossom: 0.08, leafCover: 0.32,
    sunElev: 17.5, sunInt: 4.42, hemiInt: 1.58, fogDens: 0.00112,
    sunCol: 0xfff1da, hemiSky: 0x9ed8ff, hemiGnd: 0x7e9d72, fogCol: 0xd0e4f2,
    shTint: [0.88, 0.99, 1.18], sunTint: [1.03, 1.04, 0.98],
  },
  // Апрель 1 (90) и Апрель 15 (104) — Свежая ранняя весна (эталон Весенней Бухты)
  {
    day: 90, snow: 0.02, mSnow: 0.68, snowfall: 0.00, wet: 0.18, spring: 0.84, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.34, leafCover: 0.72,
    sunElev: 17.9, sunInt: 4.46, hemiInt: 1.58, fogDens: 0.00108,
    sunCol: 0xfff2dc, hemiSky: 0x98d8ff, hemiGnd: 0x7aa268, fogCol: 0xcee5f4,
    shTint: [0.88, 0.99, 1.18], sunTint: [1.03, 1.04, 0.98],
  },
  {
    day: 104, snow: 0.00, mSnow: 0.62, snowfall: 0.00, wet: 0.04, spring: 1.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.78, leafCover: 0.98,
    sunElev: 18.2, sunInt: 4.50, hemiInt: 1.60, fogDens: 0.00106,
    sunCol: 0xfff4de, hemiSky: 0x94d8ff, hemiGnd: 0x7aa468, fogCol: 0xcde6f6,
    shTint: [0.88, 0.99, 1.18], sunTint: [1.03, 1.04, 0.98],
  },
  // Май 1 (120) и Май 15 (134) — Цветущий май
  {
    day: 120, snow: 0.00, mSnow: 0.54, snowfall: 0.00, wet: 0.00, spring: 1.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 1.00, leafCover: 1.00,
    sunElev: 18.0, sunInt: 4.52, hemiInt: 1.58, fogDens: 0.00108,
    sunCol: 0xfff2d6, hemiSky: 0x98d8ff, hemiGnd: 0x80a266, fogCol: 0xd0e6f2,
    shTint: [0.89, 1.00, 1.17], sunTint: [1.04, 1.04, 0.97],
  },
  {
    day: 134, snow: 0.00, mSnow: 0.32, snowfall: 0.00, wet: 0.00, spring: 0.72, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.65, leafCover: 1.00,
    sunElev: 17.5, sunInt: 4.55, hemiInt: 1.55, fogDens: 0.00114,
    sunCol: 0xffe6be, hemiSky: 0xaddaff, hemiGnd: 0x8d9566, fogCol: 0xd9ded4,
    shTint: [0.91, 1.00, 1.16], sunTint: [1.05, 1.03, 0.95],
  },
  // Июнь 1 (151) и Июнь 15 (165) — Начало лета
  {
    day: 151, snow: 0.00, mSnow: 0.02, snowfall: 0.00, wet: 0.00, spring: 0.34, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.12, leafCover: 1.00,
    sunElev: 16.9, sunInt: 4.58, hemiInt: 1.53, fogDens: 0.00120,
    sunCol: 0xffdeb2, hemiSky: 0xb4dbff, hemiGnd: 0x958c64, fogCol: 0xdcd0b7,
    shTint: [0.93, 1.00, 1.15], sunTint: [1.06, 1.02, 0.94],
  },
  {
    day: 165, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.00, spring: 0.08, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 1.00,
    sunElev: 16.6, sunInt: 4.60, hemiInt: 1.52, fogDens: 0.00123,
    sunCol: 0xffd8aa, hemiSky: 0xb7dcff, hemiGnd: 0x9a8762, fogCol: 0xdec9aa,
    shTint: [0.94, 1.00, 1.14], sunTint: [1.07, 1.02, 0.93],
  },
  // Июль 1 (181) и Июль 15 (195) — Пик лета (100% эталон Солнечной Бухты!)
  {
    day: 181, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.00, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 1.00,
    sunElev: 16.5, sunInt: 4.60, hemiInt: 1.52, fogDens: 0.00124,
    sunCol: 0xffd6a8, hemiSky: 0xb8dcff, hemiGnd: 0x9b8662, fogCol: 0xdec7a6,
    shTint: [0.94, 1.00, 1.14], sunTint: [1.07, 1.02, 0.93],
  },
  {
    day: 195, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.00, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 1.00,
    sunElev: 16.5, sunInt: 4.60, hemiInt: 1.52, fogDens: 0.00124,
    sunCol: 0xffd6a8, hemiSky: 0xb8dcff, hemiGnd: 0x9b8662, fogCol: 0xdec7a6,
    shTint: [0.94, 1.00, 1.14], sunTint: [1.07, 1.02, 0.93],
  },
  // Август 1 (212) и Август 15 (226) — Бархатный август
  {
    day: 212, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.00, spring: 0.00, autumn: 0.02, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 1.00,
    sunElev: 16.2, sunInt: 4.60, hemiInt: 1.52, fogDens: 0.00125,
    sunCol: 0xffd3a2, hemiSky: 0xb6d9fc, hemiGnd: 0x9d845e, fogCol: 0xdfc4a0,
    shTint: [0.94, 1.00, 1.14], sunTint: [1.07, 1.02, 0.93],
  },
  {
    day: 226, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.00, spring: 0.00, autumn: 0.14, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 1.00,
    sunElev: 15.8, sunInt: 4.58, hemiInt: 1.51, fogDens: 0.00126,
    sunCol: 0xffce98, hemiSky: 0xb0d3f8, hemiGnd: 0xa08158, fogCol: 0xdfc199,
    shTint: [0.93, 0.99, 1.15], sunTint: [1.08, 1.02, 0.91],
  },
  // Сентябрь 1 (243) и Сентябрь 15 (257) — Ранняя золотая осень
  {
    day: 243, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.04, spring: 0.00, autumn: 0.42, lateAutumn: 0.00, leafFall: 0.25, blossom: 0.00, leafCover: 1.00,
    sunElev: 15.0, sunInt: 4.56, hemiInt: 1.50, fogDens: 0.00129,
    sunCol: 0xffc688, hemiSky: 0xa4c6f2, hemiGnd: 0xa57c4f, fogCol: 0xdfbc90,
    shTint: [0.91, 0.97, 1.16], sunTint: [1.10, 1.01, 0.89],
  },
  {
    day: 257, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.10, spring: 0.00, autumn: 0.72, lateAutumn: 0.00, leafFall: 0.58, blossom: 0.00, leafCover: 1.00,
    sunElev: 14.2, sunInt: 4.55, hemiInt: 1.49, fogDens: 0.00132,
    sunCol: 0xffbf7c, hemiSky: 0x98bceb, hemiGnd: 0xa77848, fogCol: 0xdfb88a,
    shTint: [0.90, 0.95, 1.17], sunTint: [1.11, 1.00, 0.87],
  },
  // Октябрь 1 (273) и Октябрь 15 (287) — Пик золотой / багряной осени (эталон Золотой Бухты!)
  {
    day: 273, snow: 0.00, mSnow: 0.00, snowfall: 0.00, wet: 0.16, spring: 0.00, autumn: 0.94, lateAutumn: 0.00, leafFall: 0.88, blossom: 0.00, leafCover: 1.00,
    sunElev: 13.7, sunInt: 4.55, hemiInt: 1.48, fogDens: 0.00134,
    sunCol: 0xffba74, hemiSky: 0x90b3e7, hemiGnd: 0xa87644, fogCol: 0xdfb688,
    shTint: [0.89, 0.94, 1.18], sunTint: [1.12, 1.00, 0.86],
  },
  {
    day: 287, snow: 0.00, mSnow: 0.08, snowfall: 0.00, wet: 0.24, spring: 0.00, autumn: 1.00, lateAutumn: 0.08, leafFall: 1.00, blossom: 0.00, leafCover: 0.96,
    sunElev: 13.4, sunInt: 4.50, hemiInt: 1.47, fogDens: 0.00136,
    sunCol: 0xffb874, hemiSky: 0x8fb2e5, hemiGnd: 0xa57444, fogCol: 0xddb68b,
    shTint: [0.89, 0.94, 1.18], sunTint: [1.12, 1.00, 0.86],
  },
  // Ноябрь 1 (304), Ноябрь 15 (318) и Ноябрь 24 (327) — Ступенчатое предзимье (облетание → голые деревья → первый снег → зимний покров)
  {
    day: 304, snow: 0.00, mSnow: 0.30, snowfall: 0.00, wet: 0.36, spring: 0.00, autumn: 0.72, lateAutumn: 0.52, leafFall: 0.42, blossom: 0.00, leafCover: 0.56,
    sunElev: 13.0, sunInt: 4.15, hemiInt: 1.44, fogDens: 0.00140,
    sunCol: 0xf4c99e, hemiSky: 0x99b5da, hemiGnd: 0x8c7154, fogCol: 0xd0c4b6,
    shTint: [0.90, 0.95, 1.16], sunTint: [1.08, 0.99, 0.90],
  },
  {
    day: 318, snow: 0.14, mSnow: 0.64, snowfall: 0.16, wet: 0.34, spring: 0.00, autumn: 0.26, lateAutumn: 0.88, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 12.6, sunInt: 3.92, hemiInt: 1.44, fogDens: 0.00142,
    sunCol: 0xebd6c4, hemiSky: 0xa2bddb, hemiGnd: 0x7b756c, fogCol: 0xc5cdd7,
    shTint: [0.90, 0.96, 1.16], sunTint: [1.04, 1.00, 0.94],
  },
  {
    day: 327, snow: 0.44, mSnow: 0.84, snowfall: 0.44, wet: 0.22, spring: 0.00, autumn: 0.10, lateAutumn: 0.52, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 12.9, sunInt: 3.90, hemiInt: 1.48, fogDens: 0.00138,
    sunCol: 0xe8e4ec, hemiSky: 0xaac8e8, hemiGnd: 0x828ea0, fogCol: 0xc4d0e0,
    shTint: [0.90, 0.97, 1.17], sunTint: [1.03, 1.01, 0.96],
  },
  // Декабрь 1 (334) и Декабрь 15 (348) — Настоящая зима + Праздничные гирлянды
  {
    day: 334, snow: 0.65, mSnow: 0.92, snowfall: 0.64, wet: 0.12, spring: 0.00, autumn: 0.05, lateAutumn: 0.28, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 13.2, sunInt: 3.90, hemiInt: 1.50, fogDens: 0.00134,
    sunCol: 0xe7eaf2, hemiSky: 0xb0d2f4, hemiGnd: 0x8698ae, fogCol: 0xc4d4e6,
    shTint: [0.90, 0.98, 1.17], sunTint: [1.03, 1.01, 0.98],
  },
  {
    day: 348, snow: 0.95, mSnow: 1.00, snowfall: 0.90, wet: 0.02, spring: 0.00, autumn: 0.00, lateAutumn: 0.00, leafFall: 0.00, blossom: 0.00, leafCover: 0.00,
    sunElev: 13.8, sunInt: 3.90, hemiInt: 1.54, fogDens: 0.00129,
    sunCol: 0xe6f0fd, hemiSky: 0xb7dbfe, hemiGnd: 0x8da3bc, fogCol: 0xc4d8ed,
    shTint: [0.90, 0.99, 1.18], sunTint: [1.03, 1.02, 1.00],
  },
];

const _colA = new THREE.Color();
const _colB = new THREE.Color();
const _brightLift = new THREE.Color(0xeef4fb);

export function createSeasonState(): SeasonState {
  return {
    dayOfYear: 195,
    month: 6,
    dayOfMonth: 15,
    season: 'summer',
    snow: 0,
    mountainSnow: 0,
    snowfall: 0,
    wetness: 0,
    spring: 0,
    autumn: 0,
    lateAutumn: 0,
    leafFall: 0,
    blossom: 0,
    leafCover: 1,
    sunElevationDeg: 16.5,
    sunIntensity: 4.6,
    hemiIntensity: 1.52,
    fogDensity: 0.00124,
    gripScale: 1.0,
    sunColor: new THREE.Color(0xffd6a8),
    hemiSky: new THREE.Color(0xb8dcff),
    hemiGround: new THREE.Color(0x9b8662),
    fogColor: new THREE.Color(0xdec7a6),
    styleShadowTint: new THREE.Color(0.94, 1.00, 1.14),
    styleSunTint: new THREE.Color(1.07, 1.02, 0.93),
    hudAccent: '#005FB7',
    bareDeciduous: false,
    winterTrees: false,
    festiveLights: false,
    warmCoastProps: true,
    sailSeason: true,
    beachSeason: true,
    motoSeason: true,
    tillerSeason: true,
  };
}

/** Переводит календарную дату (month 0..11, day 1..31) в номер дня года [0..364]. */
export function dateToDayOfYear(month0to11: number, day1to31 = 15): number {
  const m = ((Math.floor(month0to11) % 12) + 12) % 12;
  const maxD = MONTH_DAYS[m];
  const d = Math.max(1, Math.min(maxD, Math.floor(day1to31)));
  let total = d - 1;
  for (let i = 0; i < m; i++) total += MONTH_DAYS[i];
  return total;
}

/** Обратный перевод дробного дня года [0..365) в (month 0..11, dayOfMonth 1..31). */
export function dayOfYearToCalendar(dayOfYear: number): { month: number; dayOfMonth: number } {
  let rem = Math.floor(((dayOfYear % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS);
  let month = 0;
  while (month < 11 && rem >= MONTH_DAYS[month]) {
    rem -= MONTH_DAYS[month];
    month++;
  }
  return { month, dayOfMonth: rem + 1 };
}

function lerpColor(out: THREE.Color, hexA: number, hexB: number, t: number) {
  _colA.setHex(hexA);
  _colB.setHex(hexB);
  out.copy(_colA).lerp(_colB, t);
}

/**
 * Вычисляет полное непрерывное состояние климата для произвольного дробного дня года [0..365).
 * Без аллокаций — записывает результат напрямую в `out`.
 */
export function sampleSeason(dayOfYear: number, out: SeasonState): SeasonState {
  const d = ((dayOfYear % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
  out.dayOfYear = d;

  // Календарный месяц и число
  let rem = Math.floor(d);
  let month = 0;
  while (month < 11 && rem >= MONTH_DAYS[month]) {
    rem -= MONTH_DAYS[month];
    month++;
  }
  out.month = month;
  out.dayOfMonth = rem + 1;

  // Поиск соседних контрольных точек (циклически по 365 дням)
  let i0 = KNOTS.length - 1;
  for (let i = 0; i < KNOTS.length; i++) {
    if (KNOTS[i].day <= d) i0 = i;
    else break;
  }
  const i1 = (i0 + 1) % KNOTS.length;
  const a = KNOTS[i0];
  const b = KNOTS[i1];
  const span = i1 === 0 ? (YEAR_DAYS - a.day + b.day) : (b.day - a.day);
  const offset = i1 === 0 && d < a.day ? (d + YEAR_DAYS - a.day) : (d - a.day);
  const u = span > 0 ? Math.max(0, Math.min(1, offset / span)) : 0;
  // Мягкая косинусная интерполяция — никаких изломов производной на стыках полумесяцев
  const t = 0.5 - 0.5 * Math.cos(u * Math.PI);

  out.snow = a.snow + (b.snow - a.snow) * t;
  out.mountainSnow = a.mSnow + (b.mSnow - a.mSnow) * t;
  out.snowfall = a.snowfall + (b.snowfall - a.snowfall) * t;
  out.wetness = a.wet + (b.wet - a.wet) * t;
  out.spring = a.spring + (b.spring - a.spring) * t;
  out.autumn = a.autumn + (b.autumn - a.autumn) * t;
  out.lateAutumn = a.lateAutumn + (b.lateAutumn - a.lateAutumn) * t;
  out.leafFall = a.leafFall + (b.leafFall - a.leafFall) * t;
  out.blossom = a.blossom + (b.blossom - a.blossom) * t;
  out.leafCover = a.leafCover + (b.leafCover - a.leafCover) * t;
  out.sunElevationDeg = a.sunElev + (b.sunElev - a.sunElev) * t;
  out.sunIntensity = (a.sunInt + (b.sunInt - a.sunInt) * t) * 1.07;
  out.hemiIntensity = (a.hemiInt + (b.hemiInt - a.hemiInt) * t) * 1.18;
  out.fogDensity = (a.fogDens + (b.fogDens - a.fogDens) * t) * 0.94;

  // Сцепление шин: плавно от 1.00 (сухое лето) → 0.95 (мокрая оттепель/осень) → 0.88 (снежная зима)
  const dryWetGrip = 1.0 - 0.05 * out.wetness * (1 - out.snow);
  out.gripScale = (1.0 - 0.12 * out.snow) * dryWetGrip;

  lerpColor(out.sunColor, a.sunCol, b.sunCol, t);
  lerpColor(out.hemiSky, a.hemiSky, b.hemiSky, t);
  lerpColor(out.hemiGround, a.hemiGnd, b.hemiGnd, t);
  out.hemiGround.lerp(_brightLift, 0.16);
  lerpColor(out.fogColor, a.fogCol, b.fogCol, t);

  out.styleShadowTint.setRGB(
    a.shTint[0] + (b.shTint[0] - a.shTint[0]) * t,
    a.shTint[1] + (b.shTint[1] - a.shTint[1]) * t,
    a.shTint[2] + (b.shTint[2] - a.shTint[2]) * t,
  );
  out.styleSunTint.setRGB(
    a.sunTint[0] + (b.sunTint[0] - a.sunTint[0]) * t,
    a.sunTint[1] + (b.sunTint[1] - a.sunTint[1]) * t,
    a.sunTint[2] + (b.sunTint[2] - a.sunTint[2]) * t,
  );

  // Ступенчатые сезонные пороги (разнесены по неделям — никаких синхронных «щелчков» всех пропов в один день!)
  out.bareDeciduous = d >= 317 || d < 81;       // 14 ноя – 22 мар: голые ветви дубов и берёз
  out.winterTrees = d >= 331 || d < 72;         // 28 ноя – 13 мар: альпийские ели и срубы только когда снег уже лежит (~50%+)
  out.festiveLights = d >= 338 || d < 31;       // 5 дек – 31 янв: новогодние гирлянды на ёлках
  out.warmCoastProps = d >= 76 && d < 327;      // 18 мар – 23 ноя: каменные стенки вдоль склона
  out.sailSeason = d >= 120 && d < 263;         // 1 мая – 20 сен: парусники в море
  out.beachSeason = d >= 151 && d < 243;        // 1 июн – 31 авг: пляжные зонтики, вышка спасателей и перголы
  out.motoSeason = d >= 90 && d < 288;          // 1 апр – 15 окт: мотоциклы в трафике
  out.tillerSeason = d >= 151 && d < 243;       // 1 июн – 31 авг: мотоблоки летом

  if (month === 11 || month <= 1) {
    out.season = 'winter';
    out.hudAccent = '#2EA8F6';
  } else if (month >= 2 && month <= 4) {
    out.season = 'spring';
    out.hudAccent = month === 2 ? '#4FA6DC' : '#24A86B';
  } else if (month >= 5 && month <= 7) {
    out.season = 'summer';
    out.hudAccent = '#005FB7';
  } else {
    out.season = 'autumn';
    out.hudAccent = month === 10 ? '#6F86A0' : '#D9771E';
  }

  return out;
}
