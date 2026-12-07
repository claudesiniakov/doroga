import { lerp, smoothstep } from './noise';
import type { StaticRoadMode } from './year-rules';

export const TRANSITION_LEN = 76; // чёткий, визуально читаемый конус расширения/сужения полотна, м
export const RAMP_LEAD_LEN = 112; // длина изогнутого левого рукава примыкания встречного потока, м
export const RAMP_MERGE_TAIL = 52; // плавное слияние внешней кромки рукава с полотном 2+2, м
export const RAMP_WIDTH = 7.4;     // ширина двухполосной примыкающей встречки, м

export interface LeftRampSample {
  active: boolean;
  /** Внутренняя (правая) кромка рукава (отрицательный offset, влево от оси). */
  oInner: number;
  /** Внешняя (левая) кромка рукава (отрицательный offset, влево от оси). */
  oOuter: number;
  /** Центр рукава для траектории встречных машин. */
  centerX: number;
  /** Ширина проезжей части рукава в точке s (0 — рукав уже полностью слился с основным полотном). */
  width: number;
  /** Прогресс примыкания 0 (далеко слева) .. 1 (точка слияния sStart). */
  joinT: number;
}

export function createLeftRampSample(): LeftRampSample {
  return { active: false, oInner: 0, oOuter: 0, centerX: 0, width: 0, joinT: 0 };
}

/**
 * Геометрия изогнутого левого примыкания встречной магистрали при переходе oneway3 -> twoway4:
 * на участке [sStart - RAMP_LEAD_LEN, sStart - 16] рукав плавно выходит слева с выносом до -44 м,
 * на [sStart - 16, sStart + RAMP_MERGE_TAIL] вплотную стыкуется с левой кромкой основной трассы (0 перекрытий и z-fighting!).
 */
export function sampleLeftRamp(
  s: number,
  transitions: readonly RoadTransition[],
  mainHalfWidth: number,
  out: LeftRampSample = createLeftRampSample(),
): LeftRampSample {
  out.active = false;
  out.width = 0;
  out.joinT = 0;
  for (let i = 0; i < transitions.length; i++) {
    const tr = transitions[i];
    if (tr.from !== 'oneway3' || tr.to !== 'twoway4') continue;
    const sBegin = tr.sStart - RAMP_LEAD_LEN;
    const sFlush = tr.sStart - 14;
    const sFinish = tr.sStart + RAMP_MERGE_TAIL;
    if (s < sBegin || s > sFinish) continue;
    const u = smoothstep(sBegin, sFlush, s);
    const swing = 34 * (1 - u) * (1 - u);
    const oInner = -mainHalfWidth - swing;
    // После sStart основная трасса расширяется влево до -8.50, поэтому дополнительный рукав плавно сходит на 0 к sFinish
    const tailFade = 1 - smoothstep(tr.sStart, sFinish, s);
    const width = RAMP_WIDTH * tailFade;
    const oOuter = oInner - width;
    out.active = true;
    out.oInner = oInner;
    out.oOuter = oOuter;
    out.centerX = (oInner + oOuter) * 0.5;
    out.width = width;
    out.joinT = smoothstep(sBegin, tr.sStart, s);
    return out;
  }
  return out;
}

export interface RoadLayoutSpec {
  mode: StaticRoadMode;
  halfWidth: number;
  edgeLine: number;
  shoulderOffset: number;
  /** Попутные полосы (в метрах от оси дороги, слева направо). */
  forwardLanes: readonly number[];
  /** Встречные полосы (в метрах от оси дороги, слева направо). */
  oncomingLanes: readonly number[];
  /** Все проезжие полосы (слева направо). */
  allLanes: readonly number[];
}

export const ROAD_LAYOUTS: Record<StaticRoadMode, RoadLayoutSpec> = {
  oneway3: {
    mode: 'oneway3',
    halfWidth: 6.75,
    edgeLine: 5.25,
    shoulderOffset: 5.90,
    forwardLanes: [-3.5, 0, 3.5],
    oncomingLanes: [],
    allLanes: [-3.5, 0, 3.5],
  },
  twoway4: {
    mode: 'twoway4',
    halfWidth: 8.50,
    edgeLine: 7.00,
    shoulderOffset: 7.65,
    forwardLanes: [1.75, 5.25],
    oncomingLanes: [-5.25, -1.75],
    allLanes: [-5.25, -1.75, 1.75, 5.25],
  },
  twoway2: {
    mode: 'twoway2',
    halfWidth: 4.65,
    edgeLine: 3.50,
    shoulderOffset: 4.02,
    forwardLanes: [1.75],
    oncomingLanes: [-1.75],
    allLanes: [-1.75, 1.75],
  },
};

export interface RoadTransition {
  sStart: number;
  sEnd: number;
  from: StaticRoadMode;
  to: StaticRoadMode;
}

export interface SampledRoadLayout {
  mode: StaticRoadMode;
  halfWidth: number;
  /** Текущая позиция сплошной краевой линии (плавно сужается/расширяется вдоль конуса). */
  edgeLine: number;
  shoulderOffset: number;
  wOneway3: number;
  wTwoway4: number;
  wTwoway2: number;
  inTransition: boolean;
  /** Прогресс геометрического конуса перехода 0..1 (вне перехода — 0). */
  transitionT: number;
  /** За этой границей (если не null) уже действует двусторонний участок. */
  activeTransition: RoadTransition | null;
}

export function createSampledRoadLayout(): SampledRoadLayout {
  return {
    mode: 'oneway3',
    halfWidth: ROAD_LAYOUTS.oneway3.halfWidth,
    edgeLine: ROAD_LAYOUTS.oneway3.edgeLine,
    shoulderOffset: ROAD_LAYOUTS.oneway3.shoulderOffset,
    wOneway3: 1,
    wTwoway4: 0,
    wTwoway2: 0,
    inTransition: false,
    transitionT: 0,
    activeTransition: null,
  };
}

function addWeight(out: SampledRoadLayout, mode: StaticRoadMode, w: number) {
  if (mode === 'oneway3') out.wOneway3 += w;
  else if (mode === 'twoway4') out.wTwoway4 += w;
  else out.wTwoway2 += w;
}

/** Плавная выборка конфигурации дороги в точке s без покадровых аллокаций. */
export function sampleRoadLayout(
  s: number,
  transitions: readonly RoadTransition[],
  out: SampledRoadLayout = createSampledRoadLayout(),
): SampledRoadLayout {
  out.wOneway3 = 0;
  out.wTwoway4 = 0;
  out.wTwoway2 = 0;
  out.inTransition = false;
  out.transitionT = 0;
  out.activeTransition = null;

  if (!transitions.length) {
    out.mode = 'oneway3';
    out.halfWidth = ROAD_LAYOUTS.oneway3.halfWidth;
    out.edgeLine = ROAD_LAYOUTS.oneway3.edgeLine;
    out.shoulderOffset = ROAD_LAYOUTS.oneway3.shoulderOffset;
    out.wOneway3 = 1;
    return out;
  }

  let cur: StaticRoadMode = transitions[0].from;
  for (let i = 0; i < transitions.length; i++) {
    const tr = transitions[i];
    if (s < tr.sStart) {
      out.mode = cur;
      out.halfWidth = ROAD_LAYOUTS[cur].halfWidth;
      out.edgeLine = ROAD_LAYOUTS[cur].edgeLine;
      out.shoulderOffset = ROAD_LAYOUTS[cur].shoulderOffset;
      addWeight(out, cur, 1);
      return out;
    }
    if (s <= tr.sEnd) {
      const tGeom = smoothstep(tr.sStart, tr.sEnd, s);
      // Внутренняя разметка (двойная сплошная 1.3 / ось обгона 1.5) переключается чётко сразу за знаком (за первые 16 м конуса)!
      const tMark = smoothstep(tr.sStart, tr.sStart + 16, s);
      const fromSpec = ROAD_LAYOUTS[tr.from];
      const toSpec = ROAD_LAYOUTS[tr.to];
      out.mode = tMark < 0.5 ? tr.from : tr.to;
      out.halfWidth = lerp(fromSpec.halfWidth, toSpec.halfWidth, tGeom);
      out.edgeLine = lerp(fromSpec.edgeLine, toSpec.edgeLine, tGeom);
      out.shoulderOffset = lerp(fromSpec.shoulderOffset, toSpec.shoulderOffset, tGeom);
      addWeight(out, tr.from, 1 - tMark);
      addWeight(out, tr.to, tMark);
      out.inTransition = true;
      out.transitionT = tGeom;
      out.activeTransition = tr;
      return out;
    }
    cur = tr.to;
  }

  out.mode = cur;
  out.halfWidth = ROAD_LAYOUTS[cur].halfWidth;
  out.edgeLine = ROAD_LAYOUTS[cur].edgeLine;
  out.shoulderOffset = ROAD_LAYOUTS[cur].shoulderOffset;
  addWeight(out, cur, 1);
  return out;
}
