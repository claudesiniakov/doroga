import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm1, fbm2, clamp, smoothstep, lerp, mulberry32 } from './noise';
import { ROAD, RoadTextures } from './textures';
import { BiomeMap, Weights } from './biomes';
import { PropId, PropKit, type TreeSeason } from './props';
import type { SeasonState } from './seasons';
import { scatterChunk, NO_SHADOW, TREES, type ChunkPropMap } from './scatter';
import { addSnowCover } from './snow';
import { applyStylizedShading } from './stylized-lighting';
import {
  ROAD_LAYOUTS,
  TRANSITION_LEN,
  RAMP_MERGE_TAIL,
  createSampledRoadLayout,
  createLeftRampSample,
  sampleRoadLayout,
  sampleLeftRamp,
  type RoadTransition,
  type SampledRoadLayout,
  type LeftRampSample,
} from './road-layout';
import type { StaticRoadMode } from './year-rules';

export { ROAD_LAYOUTS, TRANSITION_LEN, type RoadTransition, type SampledRoadLayout, type LeftRampSample };

export const STEP = 2;            // шаг выборки центральной линии, м
export const CHUNK_STEPS = 48;    // 96 м на чанк (кратно периоду разметки 12 м)
export const CHUNK_LEN = STEP * CHUNK_STEPS;
const AHEAD = 760;                // сколько дороги держать впереди, м (хватает с запасом под туман, -35 draw calls)
const BEHIND = 96;                // и позади
const GROUND_FAR = 260;           // ширина ленты рельефа от оси, м
/** Колонки ленты рельефа (смещение от оси, м). */
const GROUND_OFFS = [ROAD.half + 1.3, ROAD.half + 2.4, ROAD.half + 3.6, ROAD.half + 5, ROAD.half + 7, ROAD.half + 10,
  ROAD.half + 15, 30, 45, 65, 90, 125, 170, 215, GROUND_FAR];

/** Рельеф местности в мировых координатах. */
export function terrainHeight(x: number, z: number, seed: number): number {
  const big = (fbm2(x / 900, z / 900, 4, seed + 101) - 0.5) * 70;
  const mid = (fbm2(x / 220, z / 220, 4, seed + 202) - 0.5) * 18;
  const small = (fbm2(x / 45, z / 45, 3, seed + 303) - 0.5) * 2.2;
  return big + mid + small;
}

/** Съезд в автосервис: полоса открывается с s0, бокс у sStop, полоса сливается к sEnd. */
export type ExitKind = 'repair';
export interface Exit { index: number; kind: ExitKind; s0: number; sStop: number; sEnd: number; }
export const EXIT_W = 3.5;
const EXIT_TAPER = 80;

export interface RoadFrame {
  pos: THREE.Vector3;
  fwd: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  heading: number;
  curvature: number;
  bank: number;
}

/** Бесконечная центральная линия: точки через STEP метров, генерируются по мере надобности. */
export class RoadPath {
  readonly x: number[] = [0];
  readonly y: number[] = [0];
  readonly z: number[] = [0];
  readonly h: number[] = [0];
  readonly k: number[] = [0];
  readonly bank: number[] = [0];
  /** Уровень моря у точки (NaN — моря рядом нет). */
  readonly sea: number[] = [NaN];
  readonly biomes: BiomeMap;
  private coastBase = new Map<number, number>();
  private slope = 0;
  private y0: number;
  private wTmp: Weights = { coast: 0, city: 0, suburb: 0, desert: 0, forest: 0 };
  readonly exits: Exit[] = [];
  private exitRnd: () => number;
  readonly transitions: RoadTransition[] = [];
  private layoutTmp: SampledRoadLayout = createSampledRoadLayout();
  private rampTmp: LeftRampSample = createLeftRampSample();
  private mixedEnabled = false;
  private mixedRnd: () => number;

  constructor(readonly seed: number) {
    this.biomes = new BiomeMap(seed);
    this.exitRnd = mulberry32(seed * 13 + 1);
    this.mixedRnd = mulberry32(seed * 29 + 7);
    this.y0 = terrainHeight(0, 0, seed);
    this.y[0] = this.y0;
    const c0 = this.biomes.coastNear(0, 1500, 300);
    if (c0) { this.coastBase.set(c0.index, this.y0); this.sea[0] = this.y0 - 3.2; }
  }

  /** Сбросить все переходы (старт нового заезда: 1-й год всегда 3 попутные полосы). */
  resetTransitions() {
    this.transitions.length = 0;
    this.mixedEnabled = false;
  }

  /** Включить автоматическое чередование 2+2 ↔ 1+1 (Год 5+). */
  enableMixedTransitions(fromS: number) {
    this.mixedEnabled = true;
    this.ensureMixedTransitions(fromS);
  }

  /** Подобрать безопасную координату sStart (вне съездов к Автосервису) и запланировать переход схемы полос. */
  scheduleTransition(sStart: number, to: StaticRoadMode): RoadTransition | null {
    const curMode = this.layoutAt(sStart).mode;
    if (curMode === to) return null;
    let s = Math.max(240, Math.round(sStart / STEP) * STEP);
    // Не накладываем сужение/расширение полотна на съезд к Автосервису
    for (let guard = 0; guard < 4; guard++) {
      const ex = this.exitNear(s, 180) ?? this.exitNear(s + TRANSITION_LEN, 40);
      if (!ex) break;
      s = Math.round((ex.sEnd + 160) / STEP) * STEP;
    }
    const last = this.transitions[this.transitions.length - 1];
    if (last && s < last.sEnd + 220) s = Math.round((last.sEnd + 220) / STEP) * STEP;
    const tr: RoadTransition = { sStart: s, sEnd: s + TRANSITION_LEN, from: curMode, to };
    this.transitions.push(tr);
    return tr;
  }

  ensureMixedTransitions(s: number) {
    if (!this.mixedEnabled) return;
    while (true) {
      const last = this.transitions[this.transitions.length - 1];
      const anchor = last ? last.sEnd : s;
      if (anchor > s + 2400) break;
      const curMode = last ? last.to : this.layoutAt(s).mode;
      const nextMode: StaticRoadMode = curMode === 'twoway2' ? 'twoway4' : 'twoway2';
      const nextStart = anchor + 1250 + this.mixedRnd() * 450;
      this.scheduleTransition(nextStart, nextMode);
    }
  }

  layoutAt(s: number, out: SampledRoadLayout = this.layoutTmp): SampledRoadLayout {
    return sampleRoadLayout(s, this.transitions, out);
  }

  halfWidthAt(s: number): number {
    if (!this.transitions.length) return ROAD.half;
    return sampleRoadLayout(s, this.transitions, this.layoutTmp).halfWidth;
  }

  /** Выборка геометрии левого рукава примыкания встречного потока (3 -> 2+2). */
  leftRampAt(s: number, out: LeftRampSample = this.rampTmp): LeftRampSample {
    if (!this.transitions.length) {
      out.active = false;
      out.width = 0;
      return out;
    }
    const half = this.halfWidthAt(s);
    return sampleLeftRamp(s, this.transitions, half, out);
  }

  private ensureExits(s: number) {
    while (!this.exits.length || this.exits[this.exits.length - 1].sEnd < s + 3000) {
      const last = this.exits[this.exits.length - 1];
      // Дни идут вдвое быстрее — съезды вдвое ближе: первый на 0,7 км, дальше каждые 0,75–1,8 км.
      const s0 = last ? last.sEnd + 750 + this.exitRnd() * 1050 : 700;
      const index = this.exits.length;
      // Только автосервисы: заправок больше нет, машина электрическая.
      this.exits.push({ index, kind: 'repair', s0, sStop: s0 + 300, sEnd: s0 + 420 });
    }
  }

  /** Первый индекс съезда с e.sEnd >= s (бинарный поиск). */
  private firstExitNotBefore(s: number): number {
    let lo = 0, hi = this.exits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.exits[mid].sEnd < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Съезд, к которому относится точка s (с запасом до 700 м перед ним), или null. */
  exitNear(s: number, before = 700): Exit | null {
    this.ensureExits(s);
    const idx = this.firstExitNotBefore(s);
    if (idx < this.exits.length) {
      const e = this.exits[idx];
      if (s >= e.s0 - before && s <= e.sEnd) return e;
    }
    return null;
  }

  /** Следующий съезд впереди (начало полосы дальше s). */
  nextExit(s: number, kind?: ExitKind): Exit {
    this.ensureExits(s + 20000);
    let lo = 0, hi = this.exits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.exits[mid].sStop <= s) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < this.exits.length; i++) {
      const e = this.exits[i];
      if (!kind || e.kind === kind) return e;
    }
    return this.exits[this.exits.length - 1];
  }

  /** Ближайшая остановка по трассе, включая уже проеханные. */
  nearestExit(s: number): Exit {
    const next = this.nextExit(s);
    const prev = next.index > 0 ? this.exits[next.index - 1] : null;
    if (prev && s - prev.sStop < Math.abs(next.sStop - s)) return prev;
    return next;
  }

  /** Ширина полосы съезда справа в точке s (0 — съезда нет). */
  extraAt(s: number): number {
    const e = this.exitNear(s, 0);
    if (!e) return 0;
    return EXIT_W * smoothstep(e.s0, e.s0 + EXIT_TAPER, s) * (1 - smoothstep(e.sEnd - EXIT_TAPER, e.sEnd, s));
  }

  /** 1 — площадка автосервиса (рельеф выравнивается до уровня дороги). */
  stationFlat(s: number): number {
    const e = this.exitNear(s, 0) ?? this.exitNear(s + 100, 0);
    if (!e) return 0;
    return 1 - smoothstep(60, 100, Math.abs(s - e.sStop));
  }

  /** Веса районов у индекса (общий временный объект — не хранить). */
  weightsAt(i: number): Weights { return this.biomes.weights(i * STEP, this.wTmp); }

  /** Уровень моря рядом с s (впереди до ahead м) или null. */
  seaLevelNear(s: number, ahead = 1500): number | null {
    const seg = this.biomes.coastNear(s, ahead, 400);
    if (!seg) return null;
    if (!this.coastBase.has(seg.index)) this.ensure(Math.max(s, seg.start - 400) + STEP * 4);
    const b = this.coastBase.get(seg.index);
    return b === undefined ? null : b - 3.2;
  }

  get length() { return (this.x.length - 1) * STEP; }

  ensure(s: number) {
    while (this.length < s + STEP * 2) this.grow();
  }

  private grow() {
    const i = this.x.length - 1;
    const s = i * STEP;
    const h = this.h[i];
    // плавный выход на трассу: первые ~150 м прямые и ровные
    const intro = smoothstep(120, 420, s);
    // кривизна: шум + «пружина» к общему направлению +Z; прямые участки там, где шум мал
    const n = fbm1(s / 640, 3, this.seed);
    const straight = smoothstep(0.08, 0.3, Math.abs(fbm1(s / 1500, 2, this.seed + 9)));
    let k = (0.0062 * n * straight - 0.0011 * h) * intro;
    k = clamp(k, -1 / 260, 1 / 260);
    if (h > 0.95 && k > 0) k *= -0.5;
    if (h < -0.95 && k < 0) k *= -0.5;
    const nh = h + k * STEP;
    const mh = (h + nh) / 2;
    const nx = this.x[i] + Math.sin(mh) * STEP;
    const nz = this.z[i] + Math.cos(mh) * STEP;
    // высота: дорога плавно следует сглаженному рельефу (уклон до 5 %)
    const t = terrainHeight(nx + Math.sin(nh) * 120, nz + Math.cos(nh) * 120, this.seed);
    let target = clamp((t - this.y[i]) / 160, -0.05, 0.05) * intro;
    // у моря дорога выравнивается к уровню, на котором вошла в район побережья
    // заранее (за 1,5 км) запоминаем уровень и выравниваемся к нему — дорога у моря всегда выше воды
    const cs = this.biomes.coastNear(s, 1500, 300);
    let seaY = NaN;
    if (cs) {
      if (!this.coastBase.has(cs.index)) this.coastBase.set(cs.index, this.y[i]);
      const base = this.coastBase.get(cs.index)!;
      // пока побережье есть хоть немного — держим уровень строго; на подъезде — почти строго
      const wc = this.biomes.weights(s, this.wTmp).coast > 0 ? 1 : 0.85;
      target = lerp(target, clamp((base - this.y[i]) / 120, -0.04, 0.04), wc);
      seaY = base - 3.2;
    }
    this.slope += (target - this.slope) * 0.035;
    const ny = this.y[i] + this.slope * STEP;
    this.x.push(nx); this.y.push(ny); this.z.push(nz); this.h.push(nh); this.k.push(k);
    this.sea.push(seaY);
    // вираж: внешний край выше, до ~3,5°
    this.bank.push(clamp(k * 900, -0.06, 0.06));
  }

  /** Плавная (сглаженная) характеристика по индексу с дробной частью. */
  private lerpArr(a: number[], f: number) {
    const i = Math.floor(f);
    const t = f - i;
    return a[i] + (a[i + 1] - a[i]) * t;
  }

  frame(s: number, out?: RoadFrame): RoadFrame {
    this.ensure(s + STEP);
    const f = Math.max(0, s / STEP);
    const fr = out ?? {
      pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(),
      heading: 0, curvature: 0, bank: 0,
    };
    const heading = this.lerpArr(this.h, f);
    const bank = this.lerpArr(this.bank, f);
    const i = Math.floor(f);
    const slope = (this.y[i + 1] - this.y[i]) / STEP;
    fr.pos.set(this.lerpArr(this.x, f), this.lerpArr(this.y, f), this.lerpArr(this.z, f));
    const cp = 1 / Math.sqrt(1 + slope * slope);
    fr.fwd.set(Math.sin(heading) * cp, slope * cp, Math.cos(heading) * cp);
    const rx = -Math.cos(heading), rz = Math.sin(heading);
    const cb = Math.cos(bank), sb = Math.sin(bank);
    fr.right.set(rx * cb, sb, rz * cb).normalize();
    fr.up.crossVectors(fr.right, fr.fwd).normalize();
    fr.heading = heading;
    fr.curvature = this.lerpArr(this.k, f);
    fr.bank = bank;
    return fr;
  }

  /** Точка поперечного сечения: смещение o вправо от оси (с учётом виража), подъём dy. */
  point(i: number, o: number, dy: number, out: THREE.Vector3) {
    this.ensure(i * STEP + STEP);
    const h = this.h[i], b = this.bank[i];
    const rx = -Math.cos(h), rz = Math.sin(h);
    const cb = Math.cos(b), sb = Math.sin(b);
    return out.set(this.x[i] + rx * cb * o, this.y[i] + sb * o + dy, this.z[i] + rz * cb * o);
  }

  /** Ближайший индекс по z (z монотонно растёт, т.к. |курс| < ~70°). */
  indexAtZ(z: number): number {
    let lo = 0, hi = this.z.length - 1;
    if (z <= this.z[0]) return 0;
    if (z >= this.z[hi]) return hi;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.z[m] < z) lo = m; else hi = m;
    }
    return lo;
  }
}

// ——— построение лент (сетки вдоль дороги) с бесшовными нормалями ———

type PosFn = (i: number, j: number, out: THREE.Vector3) => THREE.Vector3;
type UvFn = (i: number, j: number, out: Float32Array, off: number) => void;
type ColWriteFn = (i: number, j: number, p: THREE.Vector3, out: Float32Array, off: number) => void;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _n = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3();

function ribbon(
  i0: number, i1: number, cols: number, origin: THREE.Vector3,
  pos: PosFn, uv: UvFn, col?: ColWriteFn, flip = false, colSize = 3,
) {
  const rows = i1 - i0 + 1;
  const verts = rows * cols;
  const P = new Float32Array(verts * 3);
  const N = new Float32Array(verts * 3);
  const U = new Float32Array(verts * 2);
  const C = col ? new Float32Array(verts * colSize) : null;
  // кеш точек: ряды i0-1 … i1+1 (соседние ряды за пределами чанка → нормали без швов)
  const ext = rows + 2;
  const G = new Float64Array(ext * cols * 3);
  for (let r = 0; r < ext; r++) {
    const i = Math.max(0, i0 - 1 + r);
    for (let j = 0; j < cols; j++) {
      pos(i, j, _a);
      const q = (r * cols + j) * 3;
      G[q] = _a.x; G[q + 1] = _a.y; G[q + 2] = _a.z;
    }
  }
  const gp = (r: number, j: number, out: THREE.Vector3) => {
    const q = ((r + 1) * cols + j) * 3;
    return out.set(G[q], G[q + 1], G[q + 2]);
  };
  for (let r = 0; r < rows; r++) {
    const i = i0 + r;
    for (let j = 0; j < cols; j++) {
      const k = r * cols + j;
      gp(r, j, _a);
      P[k * 3] = _a.x - origin.x; P[k * 3 + 1] = _a.y - origin.y; P[k * 3 + 2] = _a.z - origin.z;
      // центральные разности по кешу
      gp(r + 1, j, _b); gp(r - 1, j, _c);
      _t1.subVectors(_b, _c);
      gp(r, Math.min(cols - 1, j + 1), _b); gp(r, Math.max(0, j - 1), _d);
      _t2.subVectors(_b, _d);
      _n.crossVectors(_t2, _t1);
      // вырожденная (нулевой ширины) полоса — нормаль «вверх», иначе в шейдере normalize(0) = NaN → чёрные вспышки
      if (_n.lengthSq() < 1e-12) _n.set(0, 1, 0); else _n.normalize();
      if (flip) _n.negate();
      N[k * 3] = _n.x; N[k * 3 + 1] = _n.y; N[k * 3 + 2] = _n.z;
      uv(i, j, U, k * 2);
      if (C && col) col(i, j, _a, C, k * colSize);
    }
  }
  const quadCount = (rows - 1) * (cols - 1);
  const idx = verts > 65535 ? new Uint32Array(quadCount * 6) : new Uint16Array(quadCount * 6);
  let pIdx = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = r * cols + j, b = a + 1, c = a + cols, d = c + 1;
      if (flip) {
        idx[pIdx++] = a; idx[pIdx++] = c; idx[pIdx++] = b;
        idx[pIdx++] = b; idx[pIdx++] = c; idx[pIdx++] = d;
      } else {
        idx[pIdx++] = a; idx[pIdx++] = b; idx[pIdx++] = c;
        idx[pIdx++] = b; idx[pIdx++] = d; idx[pIdx++] = c;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  if (C) g.setAttribute('color', new THREE.BufferAttribute(C, colSize));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

export interface RoadMaterials {
  road: THREE.MeshStandardMaterial;
  exitLine: THREE.MeshStandardMaterial;
  dashCover: THREE.MeshStandardMaterial;
  gravel: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  post: THREE.MeshStandardMaterial;
  setSnow(amount: number, wet?: number): void;
  setGroundSeason(spring: number, autumn: number, lateAutumn: number): void;
  setAutumnGrass(enabled: boolean): void;
  dispose(): void;
}

export function makeRoadMaterials(tex: RoadTextures, ground: { map: THREE.Texture; normalMap: THREE.Texture },
  gravel: { map: THREE.Texture; normalMap: THREE.Texture }, anisotropy: number,
  sand: { map: THREE.Texture; normalMap: THREE.Texture }): RoadMaterials {
  for (const t of [tex.map, tex.normalMap, tex.roughnessMap, ground.map, ground.normalMap, gravel.map, gravel.normalMap, sand.map]) {
    t.anisotropy = anisotropy;
  }
  const road = new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap,
    roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 0.55,
  });
  // крупная «грязь» на весь чанк поверх мелкой текстуры + динамическая шейдерная разметка (3 полосы / 2+2 / 1+1 + стрелы 1.19 и островок 1.16)
  road.onBeforeCompile = (sh) => {
    sh.uniforms.grimeMap = { value: tex.grimeMap };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aRoadMeta;
        attribute vec3 aLayoutW;
        attribute vec4 aTransMeta;
        varying vec3 vRoadMeta;
        varying vec3 vLayoutW;
        varying vec4 vTransMeta;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRoadMeta = aRoadMeta;
        vLayoutW = aLayoutW;
        vTransMeta = aTransMeta;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D grimeMap;
        varying vec3 vRoadMeta;
        varying vec3 vLayoutW;
        varying vec4 vTransMeta;
        float roadLineMask(float dist, float halfW) {
          float aa = max(0.018, fwidth(dist) * 1.15);
          return 1.0 - smoothstep(halfW - aa, halfW + aa, dist);
        }
        // Стрела перестроения ГОСТ 1.19 (dirX: +1 направо, -1 налево) в локальной ячейке
        float mergeArrowMask(float lx, float lz, float dirX) {
          float x = lx * dirX;
          // Изогнутый ствол стрелы: от (x=-0.22, z=0) плавно вправо к (x=+0.34, z=3.4)
          float t = clamp(lz / 3.4, 0.0, 1.0);
          float curveX = mix(-0.26, 0.28, t * t);
          float stem = step(0.0, lz) * step(lz, 3.15) * roadLineMask(abs(x - curveX), 0.13);
          // Треугольный наконечник, повёрнутый в сторону перестроения
          float hx = x - 0.34;
          float hz = lz - 3.05;
          float headL = step(-0.2, hz) * step(hz, 1.15) * step(abs(hx - hz * 0.28), (1.15 - hz) * 0.44);
          return clamp(max(stem, headL), 0.0, 1.0);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 grimeSample = texture2D(grimeMap, vMapUv * vec2(1.0, 0.125)).rgb;
        diffuseColor.rgb *= grimeSample * vec3(1.68, 1.62, 1.54);
        {
          float rd = vRoadMeta.x;
          float rs = vRoadMeta.y;
          float edgeHere = vRoadMeta.z;
          if (abs(rd) < 20.0) {
            // Пыльная грубозернистая обочина строго следует за сужающейся/расширяющейся краевой линией edgeHere!
            float shMask = smoothstep(edgeHere + 0.06, edgeHere + 0.24, abs(rd));
            if (shMask > 0.004) {
              float rumble = 0.94 + 0.06 * sin(rs * 7.5);
              vec3 dustyShoulder = mix(diffuseColor.rgb * 1.48, vec3(0.46, 0.44, 0.40), 0.44) * rumble;
              diffuseColor.rgb = mix(diffuseColor.rgb, dustyShoulder, shMask * 0.86);
            }
            float cyc = mod(rs, ${ROAD.period.toFixed(1)});
            float dash = smoothstep(0.0, 0.06, cyc) * (1.0 - smoothstep(2.94, 3.0, cyc));
            // Непрерывная сплошная краевая линия — физически повторяет конус расширения/сужения!
            float paint = roadLineMask(abs(abs(rd) - edgeHere), 0.082);
            // Внутренние линии рисуются только внутри проезжей части (abs(rd) < edgeHere - 0.18)
            float insideCarriageway = 1.0 - smoothstep(edgeHere - 0.35, edgeHere - 0.10, abs(rd));
            // 1) Односторонняя 3-полосная (Год 1-2): пунктир ±1.75
            if (vLayoutW.x > 0.004) {
              float d1 = roadLineMask(abs(abs(rd) - 1.75), 0.068) * dash;
              paint = max(paint, d1 * vLayoutW.x * insideCarriageway);
            }
            // 2) Двусторонняя 2+2 (Год 3): пунктир ±3.50, двойная сплошная (1.3) по центру ±0.14
            if (vLayoutW.y > 0.004) {
              float d2 = roadLineMask(abs(abs(rd) - 3.50), 0.068) * dash;
              float dbl = roadLineMask(abs(abs(rd) - 0.14), 0.072);
              paint = max(paint, max(d2, dbl) * vLayoutW.y * insideCarriageway);
            }
            // 3) Двусторонняя 1+1 (Год 4): прерывистая ось обгона (1.5) по центру 0.0
            if (vLayoutW.z > 0.004) {
              float c3 = roadLineMask(abs(rd), 0.078) * dash;
              paint = max(paint, c3 * vLayoutW.z * insideCarriageway);
            }
            // 4) Явная разметка перехода трассы: стрелы 1.19 (vTransMeta.x) и штриховка островка 1.16 (vTransMeta.y)
            if (abs(vTransMeta.x) > 0.05) {
              float arrowCell = mod(rs, 18.0);
              float arrowDir = sign(vTransMeta.x);
              float arrowCenterX = vTransMeta.z;
              float arr = mergeArrowMask(rd - arrowCenterX, arrowCell - 3.0, arrowDir) * abs(vTransMeta.x) * insideCarriageway;
              paint = max(paint, arr);
            }
            if (vTransMeta.y > 0.05) {
              // Диагональная штриховка ГОСТ 1.16 в зоне сужения/островка безопасности
              float goreMin = min(vTransMeta.z, vTransMeta.w);
              float goreMax = max(vTransMeta.z, vTransMeta.w);
              float inGore = smoothstep(goreMin - 0.06, goreMin + 0.06, rd) * (1.0 - smoothstep(goreMax - 0.06, goreMax + 0.06, rd));
              float goreBorder = max(roadLineMask(abs(rd - goreMin), 0.085), roadLineMask(abs(rd - goreMax), 0.085));
              float hatch = step(0.54, fract((rs + rd * 1.45) * 0.42));
              paint = max(paint, max(inGore * hatch * 0.92, goreBorder) * vTransMeta.y);
            }
            if (paint > 0.004) {
              float wear = clamp(0.78 + (grimeSample.r - 0.5) * 0.40, 0.62, 1.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.87, 0.88), clamp(paint * wear, 0.0, 0.96));
            }
          } else if (rd < -40.0 && rd > -80.0) {
            // Спец-режим для примыкающего левого рукава встречки: rd хранит локальный [-1..+1] поперёк рукава (-60 + local*10)
            float uRamp = (rd + 60.0) * 0.1; // -1 (левый край) .. +1 (правый край)
            float cycR = mod(rs, ${ROAD.period.toFixed(1)});
            float dashR = smoothstep(0.0, 0.06, cycR) * (1.0 - smoothstep(2.94, 3.0, cycR));
            float edgeR = roadLineMask(abs(abs(uRamp) - 0.88), 0.032);
            float centerDash = roadLineMask(abs(uRamp), 0.024) * dashR;
            float paintR = max(edgeR, centerDash);
            if (paintR > 0.004) {
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.87, 0.88), clamp(paintR * 0.92, 0.0, 0.95));
            }
          }
        }`,
      );
  };
  road.customProgramCacheKey = () => 'road-grime-markings-v5';

  const gravelM = new THREE.MeshStandardMaterial({ map: gravel.map, normalMap: gravel.normalMap, roughness: 0.95 });
  const groundM = new THREE.MeshStandardMaterial({
    map: ground.map, normalMap: ground.normalMap, roughness: 0.97, vertexColors: true,
    normalScale: new THREE.Vector2(0.8, 0.8),
  });
  const springGrass = { value: 0 };
  const autumnGrass = { value: 0 };
  const lateAutumnGrass = { value: 0 };
  // Трава ↔ песок по альфе цвета вершин + плавная 4-сезонная палитра (весна / лето / золотая осень / поздняя осень).
  groundM.onBeforeCompile = (sh) => {
    sh.uniforms.sandMap = { value: sand.map };
    sh.uniforms.springGrass = springGrass;
    sh.uniforms.autumnGrass = autumnGrass;
    sh.uniforms.lateAutumnGrass = lateAutumnGrass;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D sandMap;\nuniform float springGrass;\nuniform float autumnGrass;\nuniform float lateAutumnGrass;')
      .replace('#include <map_fragment>',
        /* glsl */ `
          float macro = 0.90 + 0.14 * sin(vMapUv.x * 1.15 + sin(vMapUv.y * 0.72) * 1.4) * cos(vMapUv.y * 0.85 - vMapUv.x * 0.45);
          vec4 grassColor = texture2D(map, vMapUv) * vec4(vec3(macro), 1.0);
          vec4 sandColor = texture2D(sandMap, vMapUv * 0.48) * vec4(vec3(0.94 + 0.10 * macro), 1.0);
          float grassShade = dot(grassColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          if (springGrass > 0.004) {
            vec3 freshGrass = grassShade * vec3(0.68, 1.62, 0.34);
            grassColor.rgb = mix(grassColor.rgb, freshGrass, springGrass * 0.88);
          }
          if (autumnGrass > 0.004) {
            vec3 dryGrass = grassShade * vec3(1.86, 1.24, 0.34);
            grassColor.rgb = mix(grassColor.rgb, dryGrass, autumnGrass * 0.94);
          }
          if (lateAutumnGrass > 0.004) {
            vec3 coolEarth = grassShade * vec3(1.16, 0.92, 0.64);
            grassColor.rgb = mix(grassColor.rgb, coolEarth, lateAutumnGrass * 0.78);
          }
          diffuseColor *= mix(grassColor, sandColor * 1.24, clamp(vColor.a, 0.0, 1.0));
        `)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;');
  };
  groundM.customProgramCacheKey = () => 'ground-seasonal-grass-v3';
  const rail = new THREE.MeshStandardMaterial({ color: 0xb4b9bc, metalness: 0.85, roughness: 0.36, side: THREE.DoubleSide });
  const post = new THREE.MeshStandardMaterial({ color: 0x8d9295, metalness: 0.7, roughness: 0.55 });
  // разрывы краевой линии у съезда: полоса асфальта поверх линии с альфа-маской 6 м / 6 м
  const dashMask = (() => {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, 4, 64);
    g.fillStyle = '#fff'; g.fillRect(0, 0, 4, 32);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.NearestFilter;
    return t;
  })();
  const dashCover = new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap, roughness: 1, alphaMap: dashMask, alphaTest: 0.5,
    normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 0.55, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const exitLine = new THREE.MeshStandardMaterial({ color: 0xc9c8c1, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2 });
  const setSnow = addSnowCover([road, dashCover], gravelM, groundM);
  applyStylizedShading(road, 0.85);
  applyStylizedShading(dashCover, 0.85);
  applyStylizedShading(gravelM, 0.75);
  applyStylizedShading(groundM, 0.90);
  applyStylizedShading(rail, 0.55);
  applyStylizedShading(post, 0.55);
  const setGroundSeason = (spring: number, autumn: number, lateAutumn: number) => {
    springGrass.value = spring;
    autumnGrass.value = autumn;
    lateAutumnGrass.value = lateAutumn;
  };
  const setAutumnGrass = (enabled: boolean) => { autumnGrass.value = Number(enabled); };
  const dispose = () => {
    for (const t of [tex.map, tex.normalMap, tex.roughnessMap, tex.grimeMap,
      ground.map, ground.normalMap, gravel.map, gravel.normalMap, sand.map, sand.normalMap, dashMask]) {
      t.dispose();
    }
    for (const m of [road, gravelM, groundM, rail, post, exitLine, dashCover]) m.dispose();
  };
  return { road, gravel: gravelM, ground: groundM, rail, post, exitLine, dashCover, setSnow, setGroundSeason, setAutumnGrass, dispose };
}

// поперечный профиль W-образного отбойника: (вбок от дороги, вверх), м
const RAIL_PROFILE: [number, number][] = [
  [0.0, 0.50], [0.05, 0.53], [0.075, 0.57], [0.075, 0.59], [0.035, 0.625], [0.035, 0.655],
  [0.075, 0.69], [0.075, 0.71], [0.05, 0.75], [0.0, 0.78],
];

interface ChunkPropRecord {
  originX: number;
  originY: number;
  originZ: number;
  props: ChunkPropMap;
}

interface PropBucket {
  id: PropId;
  castShadow: boolean;
  mesh: THREE.InstancedMesh;
  capacity: number;
  chunks: Map<number, { matrices: Float32Array; colors: Float32Array; count: number; originX: number; originY: number; originZ: number }>;
  dirty: boolean;
}

const BEACH_SUMMER_ONLY = new Set<PropId>(['lifeguard', 'umbrella', 'pergola']);
const SAILBOAT_SEASON = new Set<PropId>(['sailboat']);
const WARM_COAST_PROPS = new Set<PropId>(['stoneWall']);
const DECIDUOUS_PROPS = new Set<PropId>(['oak', 'oakLo', 'birch', 'birchLo']);
const WINTER_SWAP_PROPS = new Set<PropId>(['pine', 'pineLo', 'cypress', 'villa']);

interface PropSeasonFlags {
  season: TreeSeason;
  bareDeciduous: boolean;
  winterTrees: boolean;
  festiveLights: boolean;
  warmCoastProps: boolean;
  sailSeason: boolean;
  beachSeason: boolean;
}

/**
 * Мировой батчер инстансированных пропов: сводит одинаковые деревья/кусты/столбики со всех чанков
 * в 1–2 draw call на тип, сохраняя точность Float32 через локальный origin и отсекая дальние тени.
 */
class PropBatch {
  readonly group = new THREE.Group();
  private origin = new THREE.Vector3();
  private hasOrigin = false;
  private flags: PropSeasonFlags = {
    season: 'summer',
    bareDeciduous: false,
    winterTrees: false,
    festiveLights: false,
    warmCoastProps: true,
    sailSeason: true,
    beachSeason: true,
  };
  private nearCenter = -999999;
  private chunkRecords = new Map<number, ChunkPropRecord>();
  private nearBuckets = new Map<PropId, PropBucket>();
  private farBuckets = new Map<PropId, PropBucket>();

  constructor(private readonly kit: PropKit) {
    this.group.name = 'prop-batch';
  }

  private isNear(chunkIndex: number): boolean {
    return chunkIndex >= this.nearCenter - 1 && chunkIndex <= this.nearCenter + 1;
  }

  private isPropVisible(id: PropId): boolean {
    if (id === 'festiveLights') return this.flags.festiveLights;
    if (BEACH_SUMMER_ONLY.has(id)) return this.flags.beachSeason;
    if (SAILBOAT_SEASON.has(id)) return this.flags.sailSeason;
    if (WARM_COAST_PROPS.has(id)) return this.flags.warmCoastProps;
    return true;
  }

  private geometryFor(id: PropId): THREE.BufferGeometry {
    const seasonalGeo = this.kit.seasonalTrees[id];
    if (!seasonalGeo) return this.kit.geo[id];
    if (DECIDUOUS_PROPS.has(id)) {
      return this.flags.bareDeciduous ? seasonalGeo.winter : seasonalGeo[this.flags.season === 'winter' ? 'autumn' : this.flags.season];
    }
    if (WINTER_SWAP_PROPS.has(id)) {
      return this.flags.winterTrees ? seasonalGeo.winter : seasonalGeo.summer;
    }
    return seasonalGeo[this.flags.season];
  }

  private getBucket(id: PropId, near: boolean): PropBucket {
    const canShadow = !NO_SHADOW.has(id);
    const useNear = canShadow && near;
    const map = useNear ? this.nearBuckets : this.farBuckets;
    let bucket = map.get(id);
    if (!bucket) {
      const cap = TREES.has(id) ? 256 : 64;
      const mesh = this.createMesh(id, cap, useNear);
      bucket = { id, castShadow: useNear, mesh, capacity: cap, chunks: new Map(), dirty: false };
      map.set(id, bucket);
      this.group.add(mesh);
    }
    return bucket;
  }

  private materialFor(id: PropId): THREE.Material {
    if (id === 'festiveLights') return this.kit.festiveMat;
    if (this.kit.isFoliageProp(id, this.flags.bareDeciduous)) return this.kit.foliageMat!;
    if (this.kit.isEnvProp(id)) return this.kit.envTrimMat!;
    const summerGeo = this.kit.geo[id];
    return summerGeo.hasAttribute('snowMask') ? this.kit.coniferMat : this.kit.mat;
  }

  private createMesh(id: PropId, capacity: number, castShadow: boolean): THREE.InstancedMesh {
    const mat = this.materialFor(id);
    const mesh = new THREE.InstancedMesh(this.geometryFor(id), mat, capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.userData.sharedGeo = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = !TREES.has(id);
    mesh.position.copy(this.origin);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  setSeasonFlags(next: PropSeasonFlags) {
    const f = this.flags;
    if (
      f.season === next.season &&
      f.bareDeciduous === next.bareDeciduous &&
      f.winterTrees === next.winterTrees &&
      f.festiveLights === next.festiveLights &&
      f.warmCoastProps === next.warmCoastProps &&
      f.sailSeason === next.sailSeason &&
      f.beachSeason === next.beachSeason
    ) {
      return;
    }
    f.season = next.season;
    f.bareDeciduous = next.bareDeciduous;
    f.winterTrees = next.winterTrees;
    f.festiveLights = next.festiveLights;
    f.warmCoastProps = next.warmCoastProps;
    f.sailSeason = next.sailSeason;
    f.beachSeason = next.beachSeason;
    const updateBucket = (bucket: PropBucket) => {
      if (this.kit.seasonalTrees[bucket.id]) {
        bucket.mesh.geometry = this.geometryFor(bucket.id);
        bucket.mesh.material = this.materialFor(bucket.id);
      }
      bucket.mesh.visible = this.isPropVisible(bucket.id) && bucket.mesh.count > 0;
    };
    for (const b of this.nearBuckets.values()) updateBucket(b);
    for (const b of this.farBuckets.values()) updateBucket(b);
  }

  setSeason(season: TreeSeason) {
    const winter = season === 'winter';
    this.setSeasonFlags({
      season,
      bareDeciduous: winter,
      winterTrees: winter,
      festiveLights: winter,
      warmCoastProps: !winter,
      sailSeason: season === 'summer' || season === 'spring',
      beachSeason: season === 'summer',
    });
  }

  setChunk(chunkIndex: number, origin: THREE.Vector3, props: ChunkPropMap) {
    if (!this.hasOrigin) {
      this.origin.copy(origin);
      this.hasOrigin = true;
    }
    const record: ChunkPropRecord = { originX: origin.x, originY: origin.y, originZ: origin.z, props };
    this.chunkRecords.set(chunkIndex, record);
    const near = this.isNear(chunkIndex);
    for (const [id, data] of props) {
      const bucket = this.getBucket(id, near);
      bucket.chunks.set(chunkIndex, { ...data, originX: origin.x, originY: origin.y, originZ: origin.z });
      bucket.dirty = true;
    }
  }

  removeChunk(chunkIndex: number) {
    const rec = this.chunkRecords.get(chunkIndex);
    if (!rec) return;
    this.chunkRecords.delete(chunkIndex);
    for (const id of rec.props.keys()) {
      const nb = this.nearBuckets.get(id);
      if (nb && nb.chunks.delete(chunkIndex)) nb.dirty = true;
      const fb = this.farBuckets.get(id);
      if (fb && fb.chunks.delete(chunkIndex)) fb.dirty = true;
    }
  }

  updateFocus(carChunk: number, carPos: THREE.Vector3) {
    // Перенос локального origin раз в ~1.2 км — Float32 всегда держит субмиллиметровую точность.
    // Позиция mesh переносится СТРОГО внутри rebuild() вместе с пересчётом instanceMatrix, чтобы модели никогда не «моргали»!
    if (this.hasOrigin && carPos.distanceToSquared(this.origin) > 1200 * 1200) {
      this.origin.set(Math.round(carPos.x), Math.round(carPos.y), Math.round(carPos.z));
      for (const b of this.nearBuckets.values()) b.dirty = true;
      for (const b of this.farBuckets.values()) b.dirty = true;
    }
    if (carChunk !== this.nearCenter) {
      const prevCenter = this.nearCenter;
      this.nearCenter = carChunk;
      for (const [chunkIndex, rec] of this.chunkRecords) {
        const wasNear = chunkIndex >= prevCenter - 1 && chunkIndex <= prevCenter + 1;
        const nowNear = this.isNear(chunkIndex);
        if (wasNear === nowNear) continue;
        for (const [id, data] of rec.props) {
          if (NO_SHADOW.has(id)) continue;
          const fromMap = wasNear ? this.nearBuckets : this.farBuckets;
          const fromB = fromMap.get(id);
          if (fromB && fromB.chunks.delete(chunkIndex)) fromB.dirty = true;
          const toB = this.getBucket(id, nowNear);
          toB.chunks.set(chunkIndex, { ...data, originX: rec.originX, originY: rec.originY, originZ: rec.originZ });
          toB.dirty = true;
        }
      }
    }
  }

  flush(maxRebuilds = Infinity) {
    let done = 0;
    for (const b of this.nearBuckets.values()) {
      if (!b.dirty) continue;
      this.rebuild(b);
      // Парный far-бакет обновляем в тот же кадр атомарно (0 пропаданий и 0 дублирования пропов на границе чанков).
      const pair = this.farBuckets.get(b.id);
      if (pair?.dirty) this.rebuild(pair);
      if (++done >= maxRebuilds) return;
    }
    for (const b of this.farBuckets.values()) {
      if (!b.dirty) continue;
      this.rebuild(b);
      if (++done >= maxRebuilds) return;
    }
  }

  private rebuild(bucket: PropBucket) {
    bucket.dirty = false;
    let total = 0;
    for (const entry of bucket.chunks.values()) total += entry.count;
    if (total === 0) {
      bucket.mesh.count = 0;
      bucket.mesh.visible = false;
      return;
    }
    if (total > bucket.capacity) {
      let nextCap = bucket.capacity;
      while (nextCap < total) nextCap *= 2;
      this.group.remove(bucket.mesh);
      bucket.mesh.dispose();
      bucket.capacity = nextCap;
      bucket.mesh = this.createMesh(bucket.id, nextCap, bucket.castShadow);
      this.group.add(bucket.mesh);
    }
    bucket.mesh.position.copy(this.origin);
    bucket.mesh.updateMatrix();
    bucket.mesh.updateMatrixWorld(true);
    const matArr = bucket.mesh.instanceMatrix.array as Float32Array;
    const colArr = bucket.mesh.instanceColor!.array as Float32Array;
    const ox0 = this.origin.x, oy0 = this.origin.y, oz0 = this.origin.z;
    let offset = 0;
    for (const entry of bucket.chunks.values()) {
      const dx = entry.originX - ox0;
      const dy = entry.originY - oy0;
      const dz = entry.originZ - oz0;
      const mSrc = entry.matrices;
      const cSrc = entry.colors;
      const mOff = offset * 16;
      const cOff = offset * 3;
      matArr.set(mSrc, mOff);
      colArr.set(cSrc, cOff);
      if (dx !== 0 || dy !== 0 || dz !== 0) {
        for (let i = 0; i < entry.count; i++) {
          const base = mOff + i * 16;
          matArr[base + 12] += dx;
          matArr[base + 13] += dy;
          matArr[base + 14] += dz;
        }
      }
      offset += entry.count;
    }
    bucket.mesh.count = total;
    bucket.mesh.visible = this.isPropVisible(bucket.id);
    bucket.mesh.instanceMatrix.needsUpdate = true;
    bucket.mesh.instanceColor!.needsUpdate = true;
  }

  dispose() {
    for (const b of this.nearBuckets.values()) {
      this.group.remove(b.mesh);
      b.mesh.dispose();
    }
    for (const b of this.farBuckets.values()) {
      this.group.remove(b.mesh);
      b.mesh.dispose();
    }
    this.nearBuckets.clear();
    this.farBuckets.clear();
    this.chunkRecords.clear();
  }
}

export class Chunk {
  readonly group = new THREE.Group();
  readonly i0: number;
  build?: Generator<void, void, void>;
  scattered = false;
  /** Временный кеш высот ленты земли для scatterChunk (освобождается сразу после рассеивания). */
  groundY?: Float32Array;
  readonly shadowCasters: THREE.Object3D[] = [];
  private shadowsOn = true;

  constructor(readonly index: number) {
    this.i0 = index * CHUNK_STEPS;
  }

  setShadows(on: boolean) {
    if (this.shadowsOn === on) return;
    this.shadowsOn = on;
    for (const obj of this.shadowCasters) obj.castShadow = on;
  }

  freezeStatic() {
    this.group.updateMatrix();
    this.group.matrixAutoUpdate = false;
    for (const child of this.group.children) {
      child.updateMatrix();
      child.matrixAutoUpdate = false;
    }
    this.group.updateMatrixWorld(true);
  }

  dispose() {
    this.groundY = undefined;
    this.shadowCasters.length = 0;
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
      if (!m.userData.sharedGeo) m.geometry.dispose();
    });
    this.group.removeFromParent();
  }
}

const _gA = new THREE.Vector3(), _gB = new THREE.Vector3();
const _postAxis = new THREE.Vector3(0, 1, 0);
const _postM = new THREE.Matrix4(), _postQ = new THREE.Quaternion(), _postSc = new THREE.Vector3(1, 1, 1);
const _postPt = new THREE.Vector3();

export class RoadWorld {
  readonly path: RoadPath;
  readonly group = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private postGeo: THREE.BufferGeometry;
  readonly far: FarTerrain;
  readonly propBatch: PropBatch;
  private offsTmp: number[] = new Array(GROUND_OFFS.length);
  private lastCarChunk = -999999;
  treeSeason: TreeSeason = 'summer';

  get snow() { return this.treeSeason === 'winter'; }

  setSeason(season: TreeSeason) {
    if (this.treeSeason === season) return;
    this.treeSeason = season;
    this.mats.setGroundSeason(season === 'spring' ? 1 : 0, season === 'autumn' ? 1 : 0, 0);
    this.propBatch.setSeason(season);
  }

  setSeasonState(state: SeasonState) {
    this.treeSeason = state.season;
    this.mats.setSnow(state.snow, state.wetness);
    this.mats.setGroundSeason(state.spring, state.autumn, state.lateAutumn);
    this.kit.setSeasonUniforms(state.snow, state.spring, state.autumn, state.lateAutumn, state.leafCover);
    this.propBatch.setSeasonFlags(state);
  }

  readonly kit: PropKit;

  constructor(seed: number, readonly mats: RoadMaterials) {
    this.path = new RoadPath(seed);
    this.kit = new PropKit();
    this.group.name = 'road-world';
    // стойка отбойника: швеллер + проставка
    const post = new THREE.BoxGeometry(0.1, 0.95, 0.08);
    post.translate(0, 0.33, 0);
    const spacer = new THREE.BoxGeometry(0.16, 0.2, 0.06);
    spacer.translate(-0.08, 0.64, 0);
    this.postGeo = mergeSimple([post, spacer]);
    post.dispose();
    spacer.dispose();
    this.far = new FarTerrain(this.path, mats.ground);
    this.group.add(this.far.mesh);
    this.propBatch = new PropBatch(this.kit);
    this.group.add(this.propBatch.group);
  }

  /** Освобождает все загруженные чанки, батчи, материалы и ресурсы PropKit. */
  dispose() {
    for (const chunk of this.chunks.values()) chunk.dispose();
    this.chunks.clear();
    this.propBatch.dispose();
    this.postGeo.dispose();
    this.far.dispose();
    this.kit.dispose();
    this.mats.dispose();
  }

  /** Перестроить чанки впереди от fromS (вызывается при планировании перехода полос нового года). */
  rebuildAhead(fromS: number) {
    const minChunk = Math.max(0, Math.floor(fromS / CHUNK_LEN));
    for (const [k, c] of this.chunks) {
      if (k >= minChunk) {
        this.propBatch.removeChunk(k);
        c.dispose();
        this.chunks.delete(k);
      }
    }
    this.propBatch.flush();
  }

  /** Подгрузка/выгрузка чанков вокруг позиции s. */
  update(s: number, carPos: THREE.Vector3) {
    this.path.ensureMixedTransitions(s);
    this.path.ensure(s + AHEAD + CHUNK_LEN * 2);
    const first = Math.max(0, Math.floor((s - BEHIND) / CHUNK_LEN));
    const last = Math.floor((s + AHEAD) / CHUNK_LEN);
    const carChunk = Math.floor(s / CHUNK_LEN);
    for (const [k, c] of this.chunks) {
      if (k < first || k > last) {
        this.propBatch.removeChunk(k);
        c.dispose();
        this.chunks.delete(k);
      }
    }
    this.propBatch.updateFocus(carChunk, carPos);
    if (carChunk !== this.lastCarChunk) {
      this.lastCarChunk = carChunk;
      for (const [k, c] of this.chunks) {
        c.setShadows(k >= carChunk - 1 && k <= carChunk + 1);
      }
    }
    // Подгрузка ближнего чанка и пересчёт дальнего рельефа делят время кадра.
    const stats = RoadWorld.stats;
    let preparedChunk = false;
    for (let k = first; k <= last; k++) {
      let c = this.chunks.get(k);
      if (c?.scattered) continue;
      const t0 = stats ? performance.now() : 0;
      if (!c) {
        c = new Chunk(k);
        c.build = this.buildChunk(c);
        this.chunks.set(k, c);
      }
      if (c.build) {
        if (c.build.next().done) {
          c.build = undefined;
          c.setShadows(k >= carChunk - 1 && k <= carChunk + 1);
        }
        stats?.base.push(performance.now() - t0);
      } else {
        this.scatter(c);
        c.setShadows(k >= carChunk - 1 && k <= carChunk + 1);
        stats?.scatter.push(performance.now() - t0);
      }
      preparedChunk = true;
      break;
    }
    // Атомарная синхронизация всех грязных бакетов в тот же кадр (<0.3 мс memcpy):
    // полностью исключает пропадание/моргание деревьев, фонарей и домиков на границах чанков и при переносе origin.
    this.propBatch.flush();
    if (!preparedChunk) {
      const tf = stats ? performance.now() : 0;
      this.far.update(carPos, this.priming);
      stats?.far.push(performance.now() - tf);
    }
    return preparedChunk;
  }
  private priming = false;
  /** Замеры стадий постройки (включаются только в режиме проверки). */
  static stats: { base: number[]; scatter: number[]; far: number[] } | null = null;

  /** Точка земли ленты рельефа (как её строит меш): so — смещение со знаком стороны. */
  groundRaw(i: number, so: number, out: THREE.Vector3) {
    const p = this.path;
    const s = i * STEP;
    const half = p.halfWidthAt(s);
    const o = Math.abs(so);
    // справа обочина сдвигается на ширину полосы съезда; у сервиса рельеф ровный
    const e = so > 0 ? p.extraAt(s) : 0;
    const flat = so > 0 ? p.stationFlat(s) : 0;
    let rampFlat = 0;
    if (so < 0 && p.transitions.length) {
      const rp = p.leftRampAt(s);
      if (rp.active && rp.width > 0.15) {
        const distFromRamp = so < rp.oOuter ? rp.oOuter - so : so > rp.oInner ? so - rp.oInner : 0;
        rampFlat = 1 - smoothstep(1.2, 12.0, distFromRamp);
      }
    }
    const oRel = o - e;
    p.point(i, so, 0, out);
    const roadLevel = out.y - 0.15;
    const ditch = -0.9 * Math.exp(-(((oRel - (half + 3.6)) / 1.6) ** 2)) * (1 - flat) * (1 - rampFlat);
    const blend = smoothstep(half + 6, 80, oRel) * (1 - flat * (1 - smoothstep(half + 46, half + 95, o))) * (1 - rampFlat);
    out.y = blend === 0
      ? roadLevel + ditch
      : roadLevel + (biomeTerrain(p, i, out.x, out.z, so) - roadLevel) * blend + ditch * (1 - blend);
    return out;
  }

  /** Смещения колонок ленты рельефа у индекса i (с учётом переменной ширины дороги и полосы съезда). */
  groundOffs(i: number, side: number): number[] {
    const s = i * STEP;
    const delta = this.path.halfWidthAt(s) - ROAD.half;
    const e = side > 0 ? this.path.extraAt(s) : 0;
    const shift = delta + e;
    if (shift === 0) return GROUND_OFFS;
    const out = this.offsTmp;
    for (let j = 0; j < GROUND_OFFS.length; j++) {
      const o = GROUND_OFFS[j];
      out[j] = o + shift * (1 - smoothstep(30, 90, o));
    }
    return out;
  }

  /** Высота поверхности ленты в произвольном смещении (линейно между колонками, как у меша). */
  groundAt(i: number, so: number, chunk?: Chunk): number {
    const o = Math.abs(so), side = Math.sign(so) || 1;
    const offs = this.groundOffs(i, side);
    if (o <= offs[0]) return this.path.y[i] - 0.2;
    let j = 0;
    while (j < offs.length - 2 && offs[j + 1] < o) j++;
    const t = clamp((o - offs[j]) / (offs[j + 1] - offs[j]), 0, 1);
    if (chunk?.groundY) {
      const localRow = i - chunk.i0;
      if (localRow >= 0 && localRow <= CHUNK_STEPS) {
        const base = ((side < 0 ? 0 : 1) * (CHUNK_STEPS + 1) + localRow) * GROUND_OFFS.length;
        const a = chunk.groundY[base + j];
        const b = chunk.groundY[base + j + 1];
        return a + (b - a) * t;
      }
    }
    const a = this.groundRaw(i, side * offs[j], _gA).y, b = this.groundRaw(i, side * offs[j + 1], _gB).y;
    return a + (b - a) * t;
  }

  /** Второй шаг постройки чанка: обочина (объекты районов, здания, знаки). */
  private scatter(c: Chunk) {
    const i0 = c.index * CHUNK_STEPS;
    const props = scatterChunk(this, c, c.index, i0, i0 + CHUNK_STEPS, c.group.position, c.group);
    if (props.size > 0) this.propBatch.setChunk(c.index, c.group.position, props);
    c.groundY = undefined;
    c.freezeStatic();
    c.scattered = true;
  }

  /** Сразу построить всё (для старта в SHOT / после эвакуации). */
  prime(s: number, carPos: THREE.Vector3) {
    this.priming = true;
    try {
      while (this.update(s, carPos)) { /* Построить все участки перед первым кадром. */ }
    } finally {
      this.priming = false;
    }
  }

  /** Постепенное построение стартовых чанков порциями по ~12 мс без блокировки UI. */
  async primeAsync(s: number, carPos: THREE.Vector3, onProgress?: (fraction: number) => void) {
    this.priming = true;
    const first = Math.max(0, Math.floor((s - BEHIND) / CHUNK_LEN));
    const last = Math.floor((s + AHEAD) / CHUNK_LEN);
    const totalSteps = Math.max(1, (last - first + 1) * 3 + 1);
    let doneSteps = 0;
    try {
      while (true) {
        const sliceStart = performance.now();
        let more = true;
        while (performance.now() - sliceStart < 12) {
          more = this.update(s, carPos);
          doneSteps++;
          if (!more) break;
        }
        onProgress?.(Math.min(1, doneSteps / totalSteps));
        if (!more) break;
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      this.priming = false;
    }
  }

  private *buildChunk(c: Chunk): Generator<void, void, void> {
    const k = c.index;
    const p = this.path;
    const i0 = k * CHUNK_STEPS, i1 = i0 + CHUNK_STEPS;
    p.ensure((i1 + 2) * STEP);
    const origin = new THREE.Vector3(p.x[i0], p.y[i0], p.z[i0]);
    c.group.position.copy(origin);
    const halfAt = (i: number) => p.halfWidthAt(i * STEP);
    const vOf = (i: number, period: number) => ((i - i0) * STEP) / period;

    // 1) асфальт: 12 колонок, поперечный уклон от оси (двускатный профиль) + динамические атрибуты разметки
    const RC = 12;
    const roadOff = (i: number, j: number) => {
      const h = halfAt(i);
      return -h + (2 * h * j) / (RC - 1);
    };
    const crown = (i: number, o: number) => {
      const h = halfAt(i);
      return 0.07 * (1 - (o / h) ** 2);
    };
    const road = ribbon(i0, i1, RC, origin,
      (i, j, out) => {
        const o = roadOff(i, j);
        return p.point(i, o, crown(i, o), out);
      },
      (i, j, out, off) => { out[off] = j / (RC - 1); out[off + 1] = vOf(i, ROAD.period); });
    const rows = CHUNK_STEPS + 1;
    const roadMeta = new Float32Array(rows * RC * 3);
    const layoutW = new Float32Array(rows * RC * 3);
    const transMeta = new Float32Array(rows * RC * 4);
    const samp = createSampledRoadLayout();
    for (let r = 0; r < rows; r++) {
      const i = i0 + r;
      const s = i * STEP;
      p.layoutAt(s, samp);
      let arrowVal = 0;
      let goreVal = 0;
      let metaZ = 0;
      let metaW = 0;
      for (let ti = 0; ti < p.transitions.length; ti++) {
        const tr = p.transitions[ti];
        if (tr.from === 'oneway3' && tr.to === 'twoway4') {
          if (s >= tr.sStart - 78 && s <= tr.sStart - 6) {
            arrowVal = 1.0; // стрелы 1.19 вправо из заканчивающейся левой попутной полосы
            metaZ = -3.5;
          } else if (s > tr.sStart - 6 && s <= tr.sStart + 18) {
            const wFade = 1 - smoothstep(tr.sStart, tr.sStart + 18, s);
            if (wFade > 0.08) {
              goreVal = wFade;
              metaZ = -samp.edgeLine + 0.15;
              metaW = lerp(-samp.edgeLine + 0.15, -3.45, wFade);
            }
          }
        } else if (tr.from === 'twoway4' && tr.to === 'twoway2') {
          if (s >= tr.sStart - 78 && s <= tr.sStart - 4) {
            arrowVal = -1.0; // стрелы 1.19 влево из сужающейся правой полосы (+5.25)
            metaZ = 5.25;
          } else if (s > tr.sStart && s <= tr.sEnd - 6) {
            const wedgeW = samp.edgeLine - 3.60;
            if (wedgeW > 0.35) {
              goreVal = smoothstep(tr.sStart, tr.sStart + 10, s) * (1 - smoothstep(tr.sEnd - 18, tr.sEnd - 6, s));
              metaZ = 3.58;
              metaW = samp.edgeLine - 0.12;
            }
          }
        } else if (tr.from === 'twoway2' && tr.to === 'twoway4') {
          if (s >= tr.sStart + 6 && s <= tr.sEnd) {
            arrowVal = 0.85; // стрелы расширения вправо (+1.75 -> новая правая полоса)
            metaZ = 1.75;
          }
        }
      }
      for (let j = 0; j < RC; j++) {
        const idx = r * RC + j;
        roadMeta[idx * 3] = -samp.halfWidth + (2 * samp.halfWidth * j) / (RC - 1);
        roadMeta[idx * 3 + 1] = s;
        roadMeta[idx * 3 + 2] = samp.edgeLine;
        layoutW[idx * 3] = samp.wOneway3;
        layoutW[idx * 3 + 1] = samp.wTwoway4;
        layoutW[idx * 3 + 2] = samp.wTwoway2;
        transMeta[idx * 4] = arrowVal;
        transMeta[idx * 4 + 1] = goreVal;
        transMeta[idx * 4 + 2] = metaZ;
        transMeta[idx * 4 + 3] = metaW;
      }
    }
    road.setAttribute('aRoadMeta', new THREE.BufferAttribute(roadMeta, 3));
    road.setAttribute('aLayoutW', new THREE.BufferAttribute(layoutW, 3));
    road.setAttribute('aTransMeta', new THREE.BufferAttribute(transMeta, 4));
    const roadMesh = new THREE.Mesh(road, this.mats.road);
    roadMesh.receiveShadow = true;
    c.group.add(roadMesh);

    const NC = GROUND_OFFS.length;
    const groundY = new Float32Array(2 * rows * NC);
    c.groundY = groundY;

    const gravelGeos: THREE.BufferGeometry[] = [];
    const groundGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const postMatrices: number[] = [];

    // 2) щебёночные полосы и кюветы, 3) рельеф, 4) отбойники — собираем обе стороны и сливаем по материалу
    for (const side of [-1, 1]) {
      const sideIdx = side < 0 ? 0 : 1;
      const gRel = [0, 0.5, 1.3];
      const ex = (i: number) => (side > 0 ? p.extraAt(i * STEP) : 0);
      gravelGeos.push(ribbon(i0, i1, 3, origin,
        (i, j, out) => {
          const rel = gRel[side < 0 ? 2 - j : j];
          const drop = rel <= 0 ? 0 : -0.05 - (rel - 0.5) * 0.12;
          return p.point(i, side * (halfAt(i) + rel + ex(i)), drop, out);
        },
        (i, j, out, off) => { out[off] = (halfAt(i) + gRel[side < 0 ? 2 - j : j]) / 1.5; out[off + 1] = vOf(i, 2); }));

      // лента рельефа: кювет у дороги → плавный переход к естественному рельефу
      const oAt = (j: number) => GROUND_OFFS[side < 0 ? NC - 1 - j : j];
      let offsetRow = -1;
      let offsets = GROUND_OFFS;
      const oAtI = (i: number, j: number) => {
        if (offsetRow !== i) {
          offsets = this.groundOffs(i, side);
          offsetRow = i;
        }
        return offsets[side < 0 ? NC - 1 - j : j];
      };
      const groundPos: PosFn = (i, j, out) => {
        const y = this.groundRaw(i, side * oAtI(i, j), out).y;
        if (i >= i0 && i <= i1) {
          const cj = side < 0 ? NC - 1 - j : j;
          groundY[(sideIdx * rows + (i - i0)) * NC + cj] = y;
        }
        return out;
      };
      groundGeos.push(ribbon(i0, i1, NC, origin, groundPos,
        (i, j, out, off) => { out[off] = oAt(j) / 6; out[off + 1] = vOf(i, 6); },
        (i, j, pt, out, off) => writeGroundRGBA(out, off, p, i, pt.x, pt.z, side * oAtI(i, j)), false, 4));

      // 4) отбойник (на обеих сторонах, разрывается в зоне съезда к сервису и в зоне примыкания левого рукава встречки!)
      const NP = RAIL_PROFILE.length;
      const rampGapAt = (s: number) => {
        if (side > 0 || !p.transitions.length) return false;
        for (let ti = 0; ti < p.transitions.length; ti++) {
          const tr = p.transitions[ti];
          if (tr.from === 'oneway3' && tr.to === 'twoway4' && s >= tr.sStart - 40 && s <= tr.sStart + RAMP_MERGE_TAIL + 2) {
            return true;
          }
        }
        return false;
      };
      const railHere = (i: number) => (side < 0 ? !rampGapAt(i * STEP) : p.stationFlat(i * STEP) < 0.02);
      for (let a = i0; a < i1;) {
        while (a < i1 && !railHere(a)) a++;
        let b = a;
        while (b < i1 && railHere(b + 1)) b++;
        if (b > a) {
          railGeos.push(ribbon(a, b, NP, origin,
            (i, j, out) => {
              const [lat, up] = RAIL_PROFILE[j];
              return p.point(i, side * (halfAt(i) + 1.1 + ex(i) - lat), up - 0.05, out);
            },
            (i, j, out, off) => { out[off] = j / (NP - 1); out[off + 1] = vOf(i, 4); }, undefined, side < 0));
        }
        a = b + 1;
      }

      // стойки каждые 4 м (копим только видимые матрицы в общий InstancedMesh)
      const count = CHUNK_STEPS / 2;
      for (let n = 0; n < count; n++) {
        const i = i0 + n * 2;
        if (!railHere(i)) continue;
        p.point(i, side * (halfAt(i) + 1.1 + ex(i) + 0.12), -0.1, _postPt);
        _postQ.setFromAxisAngle(_postAxis, p.h[i] + (side > 0 ? Math.PI : 0));
        _postM.compose(_postPt.sub(origin), _postQ, _postSc);
        const e = _postM.elements;
        for (let t = 0; t < 16; t++) postMatrices.push(e[t]);
      }
      yield;
    }

    // Сливаем парные ленты левой и правой стороны в по одному draw call на материал.
    const mergedGravel = mergeGeometries(gravelGeos, false);
    for (const g of gravelGeos) g.dispose();
    if (mergedGravel) {
      mergedGravel.computeBoundingSphere();
      const gm = new THREE.Mesh(mergedGravel, this.mats.gravel);
      gm.receiveShadow = true;
      c.group.add(gm);
    }

    const mergedGround = mergeGeometries(groundGeos, false);
    for (const g of groundGeos) g.dispose();
    if (mergedGround) {
      mergedGround.computeBoundingSphere();
      const grm = new THREE.Mesh(mergedGround, this.mats.ground);
      grm.receiveShadow = true;
      c.group.add(grm);
    }

    if (railGeos.length) {
      const mergedRail = railGeos.length === 1 ? railGeos[0] : mergeGeometries(railGeos, false);
      if (railGeos.length > 1) for (const g of railGeos) g.dispose();
      if (mergedRail) {
        mergedRail.computeBoundingSphere();
        const rm = new THREE.Mesh(mergedRail, this.mats.rail);
        rm.castShadow = true;
        rm.receiveShadow = true;
        c.shadowCasters.push(rm);
        c.group.add(rm);
      }
    }

    const postCount = postMatrices.length / 16;
    if (postCount > 0) {
      const posts = new THREE.InstancedMesh(this.postGeo, this.mats.post, postCount);
      posts.userData.sharedGeo = true;
      (posts.instanceMatrix.array as Float32Array).set(postMatrices);
      posts.instanceMatrix.needsUpdate = true;
      posts.castShadow = true;
      posts.receiveShadow = true;
      posts.computeBoundingSphere();
      c.shadowCasters.push(posts);
      c.group.add(posts);
    }

    // 5) полоса съезда: асфальт, сплошная линия по её краю, разрывы основной краевой линии
    let hasExit = false;
    for (let i = i0; i <= i1; i += 4) if (p.extraAt(i * STEP) > 0.01) { hasExit = true; break; }
    if (hasExit) {
      const exW = (i: number) => p.extraAt(i * STEP);
      const lane = ribbon(i0, i1, 4, origin,
        (i, j, out) => p.point(i, halfAt(i) + (exW(i) * j) / 3, 0, out),
        (i, j, out, off) => { out[off] = 0.905 + 0.09 * (j / 3); out[off + 1] = vOf(i, ROAD.period); });
      const laneVerts = lane.getAttribute('position').count;
      const laneMeta = new Float32Array(laneVerts * 3);
      const laneLW = new Float32Array(laneVerts * 3);
      const laneTM = new Float32Array(laneVerts * 4);
      for (let v = 0; v < laneVerts; v++) { laneMeta[v * 3] = 99; laneMeta[v * 3 + 2] = 5.25; laneLW[v * 3] = 1; }
      lane.setAttribute('aRoadMeta', new THREE.BufferAttribute(laneMeta, 3));
      lane.setAttribute('aLayoutW', new THREE.BufferAttribute(laneLW, 3));
      lane.setAttribute('aTransMeta', new THREE.BufferAttribute(laneTM, 4));
      const lm = new THREE.Mesh(lane, this.mats.road);
      lm.receiveShadow = true;
      c.group.add(lm);
      const edge = ribbon(i0, i1, 2, origin,
        (i, j, out) => {
          const e = exW(i);
          return p.point(i, halfAt(i) + Math.max(0, e - 0.32 + j * 0.15) * Math.min(1, e / 0.5), 0.006, out);
        },
        (i, j, out, off) => { out[off] = j; out[off + 1] = vOf(i, ROAD.period); });
      c.group.add(new THREE.Mesh(edge, this.mats.exitLine));
      const dash = ribbon(i0, i1, 2, origin,
        (i, j, out) => p.point(i, (halfAt(i) - ROAD.shoulder) - 0.13 + j * 0.26, 0.004 + (exW(i) > 1 ? 0 : -0.05), out),
        (i, _j, out, off) => { out[off] = 0.915; out[off + 1] = vOf(i, ROAD.period); });
      const dm = new THREE.Mesh(dash, this.mats.dashCover);
      dm.receiveShadow = true;
      c.group.add(dm);
    }

    // 6) Изогнутый левый рукав примыкания встречной магистрали (3 -> 2+2, по эскизу) + внешний отбойник
    if (p.transitions.length) {
      const rampSample = createLeftRampSample();
      let rStart = -1;
      let rEnd = -1;
      for (let i = i0; i <= i1; i++) {
        p.leftRampAt(i * STEP, rampSample);
        if (rampSample.active && rampSample.width > 0.12) {
          if (rStart < 0) rStart = i;
          rEnd = i;
        }
      }
      if (rStart >= 0 && rEnd > rStart) {
        const RMC = 6;
        const rampGeo = ribbon(rStart, rEnd, RMC, origin,
          (i, j, out) => {
            p.leftRampAt(i * STEP, rampSample);
            const o = rampSample.active
              ? lerp(rampSample.oOuter, rampSample.oInner, j / (RMC - 1))
              : -halfAt(i);
            const u = j / (RMC - 1);
            const crownR = 0.04 * (1 - (2 * u - 1) ** 2);
            return p.point(i, o, crownR + 0.004, out);
          },
          (i, j, out, off) => { out[off] = j / (RMC - 1); out[off + 1] = vOf(i, ROAD.period); });
        const rRows = rEnd - rStart + 1;
        const rMeta = new Float32Array(rRows * RMC * 3);
        const rLW = new Float32Array(rRows * RMC * 3);
        const rTM = new Float32Array(rRows * RMC * 4);
        for (let r = 0; r < rRows; r++) {
          const sHere = (rStart + r) * STEP;
          for (let j = 0; j < RMC; j++) {
            const idx = r * RMC + j;
            const local = -1 + (2 * j) / (RMC - 1); // -1..+1
            rMeta[idx * 3] = -60 + local * 10; // спец-режим разметки левого рукава
            rMeta[idx * 3 + 1] = sHere;
            rMeta[idx * 3 + 2] = 5.25;
            rLW[idx * 3] = 1;
          }
        }
        rampGeo.setAttribute('aRoadMeta', new THREE.BufferAttribute(rMeta, 3));
        rampGeo.setAttribute('aLayoutW', new THREE.BufferAttribute(rLW, 3));
        rampGeo.setAttribute('aTransMeta', new THREE.BufferAttribute(rTM, 4));
        const rampMesh = new THREE.Mesh(rampGeo, this.mats.road);
        rampMesh.receiveShadow = true;
        c.group.add(rampMesh);

        // Внешний металлический отбойник вдоль левой кромки примыкающего рукава
        const NP = RAIL_PROFILE.length;
        const rampRail = ribbon(rStart, rEnd, NP, origin,
          (i, j, out) => {
            p.leftRampAt(i * STEP, rampSample);
            const [lat, up] = RAIL_PROFILE[j];
            const outer = rampSample.active ? rampSample.oOuter : -halfAt(i);
            return p.point(i, outer - 0.9 + lat, up - 0.05, out);
          },
          (i, j, out, off) => { out[off] = j / (NP - 1); out[off + 1] = vOf(i, 4); }, undefined, true);
        const rrm = new THREE.Mesh(rampRail, this.mats.rail);
        rrm.castShadow = true;
        rrm.receiveShadow = true;
        c.shadowCasters.push(rrm);
        c.group.add(rrm);
      }
    }

    c.freezeStatic();
    this.group.add(c.group);
  }
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  let base = 0;
  for (const g of geos) {
    const gi = g.index ? g.toNonIndexed() : g;
    const p = gi.getAttribute('position'), n = gi.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      idx.push(base + i);
    }
    if (gi !== g) gi.dispose();
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/**
 * Дальний рельеф: сетка вокруг машины. В коридоре дороги опущена вниз (её закрывают ленты чанков),
 * дальше — тот же рельеф, что и у лент, поэтому стык не виден.
 */
export class FarTerrain {
  readonly mesh: THREE.Mesh;
  private geo: THREE.PlaneGeometry;
  private center = new THREE.Vector2(Infinity, Infinity);
  private readonly size = 2400;
  private readonly segs = 96;
  private readonly sampleCount = (this.segs + 1) ** 2;
  private readonly staging = {
    P: new Float32Array(this.sampleCount * 3),
    N: new Float32Array(this.sampleCount * 3),
    C: new Float32Array(this.sampleCount * 4),
    U: new Float32Array(this.sampleCount * 2),
    M: new Uint8Array(this.sampleCount * 4),
  };

  constructor(private path: RoadPath, mat: THREE.MeshStandardMaterial) {
    this.geo = new THREE.PlaneGeometry(this.size, this.size, this.segs, this.segs);
    this.geo.rotateX(-Math.PI / 2);
    const n = this.geo.getAttribute('position').count;
    this.geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    const sn = this.segs + 1;
    this.seaMask = new THREE.DataTexture(new Uint8Array(sn * sn * 4), sn, sn, THREE.RGBAFormat);
    this.seaMask.magFilter = this.seaMask.minFilter = THREE.LinearFilter;
    this.seaMask.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.seaMask.dispose();
  }

  private job: ({ cx: number; cz: number; row: number; level: number } & FarTerrain['staging']) | null = null;
  private readonly edgeA = new THREE.Vector3();
  private readonly edgeB = new THREE.Vector3();
  /**
   * Маска моря на ту же сетку (1 — вода): вода только со стороны моря у участков побережья,
   * иначе плоскость моря затапливала бы низины и дорогу на подъезде к побережью.
   */
  readonly seaMask: THREE.DataTexture;
  /** Уровень моря для текущей маски (NaN — моря нет). */
  seaLevel = NaN;
  readonly seaCenter = new THREE.Vector2();
  readonly gridSize = 2400;

  private accumulateNormals(row: number, positions: Float32Array, normals: Float32Array) {
    // PlaneGeometry хранит по два треугольника на ячейку, строки идут подряд.
    const indices = this.geo.index!.array;
    const start = row * this.segs * 6;
    for (let i = start; i < start + this.segs * 6; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const cb = this.edgeA.set(positions[c] - positions[b], positions[c + 1] - positions[b + 1], positions[c + 2] - positions[b + 2]);
      const ab = this.edgeB.set(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]);
      cb.cross(ab);
      for (let j = i; j < i + 3; j++) {
        const k = indices[j] * 3;
        normals[k] += cb.x;
        normals[k + 1] += cb.y;
        normals[k + 2] += cb.z;
      }
    }
  }

  private normalizeRow(row: number, normals: Float32Array) {
    const start = row * (this.segs + 1) * 3;
    for (let i = start; i < start + (this.segs + 1) * 3; i += 3) {
      const n = this.edgeA.fromArray(normals, i).normalize();
      normals[i] = n.x;
      normals[i + 1] = n.y;
      normals[i + 2] = n.z;
    }
  }

  /** Пересчёт сетки — порциями по рядам, чтобы не было рывка в кадре; full — сразу целиком. */
  update(car: THREE.Vector3, full = false) {
    const snap = 360;
    const cx = Math.round(car.x / snap) * snap, cz = Math.round(car.z / snap) * snap;
    if (full && this.job && (this.job.cx !== cx || this.job.cz !== cz)) this.job = null;
    if (!this.job) {
      if (cx === this.center.x && cz === this.center.y) return;
      const pi = this.path.indexAtZ(car.z);
      const level = this.path.seaLevelNear(pi * 2, 1300);
      this.staging.N.fill(0);
      this.job = { cx, cz, row: 0, ...this.staging, level: level ?? NaN };
    }
    const job = this.job;
    const half = this.size / 2;
    const step = this.size / this.segs;
    const p = this.path;
    const deadline = full ? Infinity : performance.now() + 0.8;
    const rEnd = full ? this.segs + 1 : Math.min(this.segs + 1, job.row + 8);
    do {
      const r = job.row++;
      const lz = -half + r * step, wz = job.cz + lz;
      const i = p.indexAtZ(wz);
      const weights = p.weightsAt(i);
      const coastSide = weights.coast > 0 ? p.biomes.coastNear(i * STEP)?.seaSide ?? 0 : 0;
      const rightX = -Math.cos(p.h[i]), rightZ = Math.sin(p.h[i]);
      const roadHeight = p.y[i], roadX = p.x[i], roadZ = p.z[i];
      const inRoadRange = wz >= p.z[0] - 50 && wz <= p.z[p.z.length - 1];
      const nearWater = !Number.isNaN(job.level) && Math.abs(p.sea[i] - job.level) < 0.6 && weights.coast > 0.02;
      for (let c = 0; c <= this.segs; c++) {
        const k = r * (this.segs + 1) + c;
        const lx = -half + c * step, wx = job.cx + lx;
        const so = (wx - roadX) * rightX + (wz - roadZ) * rightZ;
        let y = biomeTerrain(p, i, wx, wz, so, weights, coastSide);
        const shoreY = y;
        const d = Math.abs(so);
        if (inRoadRange) {
          if (d < GROUND_FAR - 30) y = Math.min(y, roadHeight) - 25;
          else y -= 1.2 * (1 - smoothstep(GROUND_FAR, GROUND_FAR + 120, d));
        }
        job.P[k * 3] = lx; job.P[k * 3 + 1] = y; job.P[k * 3 + 2] = lz;
        job.U[k * 2] = wx / 6; job.U[k * 2 + 1] = wz / 6;
        // Вершины глубоко в коридоре дороги (25 м под непрозрачной лентой чанка) никогда не видны — экономим 6 октав шума.
        if (inRoadRange && d < GROUND_FAR - 45) {
          const ci = k * 4;
          job.C[ci] = job.C[ci + 1] = job.C[ci + 2] = job.C[ci + 3] = 0;
        } else {
          writeGroundRGBA(job.C, k * 4, p, i, wx, wz, so, weights, coastSide);
        }
        // Маска моря (снизу вверх): G = видимость воды (alphaMap), R = плавный градиент уреза для прибоя, B = мелководье.
        const water = nearWater && so * coastSide > 10 ? 255 : 0;
        const signedDepth = job.level - shoreY;
        const foam = water ? Math.round(clamp(1 - (signedDepth + 0.9) / 5.2, 0, 1) * 255) : 0;
        const shallow = water ? Math.round(clamp(1 - Math.max(0, signedDepth) / 10.5, 0, 1) * 255) : 0;
        const mk = ((this.segs - r) * (this.segs + 1) + c) * 4;
        job.M[mk] = foam; job.M[mk + 1] = water; job.M[mk + 2] = shallow; job.M[mk + 3] = 255;
      }
      if (r > 0) {
        this.accumulateNormals(r - 1, job.P, job.N);
        this.normalizeRow(r - 1, job.N);
      }
      if (r === this.segs) this.normalizeRow(r, job.N);
    } while (job.row < rEnd && performance.now() < deadline);
    if (job.row <= this.segs) return;
    // готово — подменяем данные сетки разом
    (this.geo.getAttribute('position') as THREE.BufferAttribute).copyArray(job.P).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).copyArray(job.C).needsUpdate = true;
    (this.geo.getAttribute('uv') as THREE.BufferAttribute).copyArray(job.U).needsUpdate = true;
    (this.geo.getAttribute('normal') as THREE.BufferAttribute).copyArray(job.N).needsUpdate = true;
    this.mesh.position.set(job.cx, 0, job.cz);
    this.center.set(job.cx, job.cz);
    this.seaMask.image.data!.set(job.M);
    this.seaMask.needsUpdate = true;
    this.seaLevel = job.level;
    this.seaCenter.set(job.cx, job.cz);
    this.job = null;
  }
}

/** Рельеф с учётом района: лес холмистее, в пустыне дюны, город и пригород выровнены, у моря — пляж и спуск под воду. */
export function biomeTerrain(p: RoadPath, i: number, x: number, z: number, so: number,
  w = p.weightsAt(i), coastSide?: number): number {
  const seed = p.seed;
  let h = terrainHeight(x, z, seed);
  if (w.forest > 0) h += w.forest * (fbm2(x / 260, z / 260, 3, seed + 404) - 0.35) * 26;
  if (w.desert > 0) {
    const n = fbm2(x / 150, z / 95, 3, seed + 505);
    const d = 1 - Math.abs(2 * n - 1);
    h += w.desert * (d * d * 10 - 3);
  }
  const ao = Math.abs(so);
  const flat = (w.city * 0.92 + w.suburb * 0.55) * (1 - smoothstep(140, 420, ao));
  if (flat > 0) h = lerp(h, p.y[i] - 0.4 + (fbm2(x / 80, z / 80, 2, seed + 6) - 0.5) * 2.4, flat);
  const sea = p.sea[i];
  if (w.coast > 0 && !Number.isNaN(sea)) {
    const side = coastSide ?? p.biomes.coastNear(i * STEP)?.seaSide ?? 0;
    if (side && Math.sign(so) === side) {
      const beach = Math.max(sea - 16, sea + 1.3 - (ao - 20) * 0.075);
      h = lerp(h, beach, w.coast * smoothstep(12, 36, ao));
    } else if (side && Math.sign(so) === -side) {
      // Живописный средиземноморский склон со стороны суши: виллы, каменные стенки и кипарисы поднимаются ярусами!
      const hillNoise = 0.75 + 0.55 * fbm2(x / 180, z / 180, 3, seed + 611);
      const slopeRise = smoothstep(11, 62, ao) * 11.5 * hillNoise + smoothstep(55, 190, ao) * 18.0 * hillNoise;
      const flatService = so > 0 ? p.stationFlat(i * STEP) : 0;
      const targetHill = p.y[i] - 0.15 + slopeRise;
      h = lerp(h, targetHill, w.coast * (1 - flatService) * smoothstep(10, 32, ao));
    }
  }
  return h;
}

/** Запись цвета земли (RGB — оттенок травы, A — доля песка) напрямую в Float32Array без аллокаций. */
export function writeGroundRGBA(out: Float32Array, offset: number, p: RoadPath, i: number, x: number, z: number, so: number,
  w = p.weightsAt(i), coastSide?: number): void {
  const seed = p.seed;
  const ao = Math.abs(so);
  const dry = fbm2(x / 70, z / 70, 3, seed + 7);
  const lush = fbm2(x / 23, z / 23, 3, seed + 8);
  const dust = 1 - smoothstep(ROAD.half + 1, ROAD.half + 9, ao);
  let r = 0.96 + dry * 0.24 + dust * 0.14, g = 0.98 + lush * 0.12 - dry * 0.04, b = 0.88 + dust * 0.08;
  const v = 0.88 + lush * 0.24;
  r *= v; g *= v; b *= v;
  // насыщенные живописные оттенки биомов (тёплые прибрежные склоны, сочная лесная подстилка)
  const tr = w.forest * 0.76 + w.city * 0.95 + w.suburb * 1.0 + w.desert * 1.08 + w.coast * 1.12;
  const tg = w.forest * 1.04 + w.city * 0.96 + w.suburb * 1.02 + w.desert * 0.96 + w.coast * 1.08;
  const tb = w.forest * 0.68 + w.city * 0.90 + w.suburb * 0.88 + w.desert * 0.78 + w.coast * 0.72;
  let sand = w.desert * clamp(0.75 + (dry - 0.5) * 0.8, 0, 1);
  if (w.coast > 0) {
    const side = coastSide ?? p.biomes.coastNear(i * STEP)?.seaSide ?? 0;
    if (side && Math.sign(so) === side) sand = Math.max(sand, w.coast * smoothstep(8.5, 19, ao));
    else sand = Math.max(sand, w.coast * 0.20 * smoothstep(0.58, 0.84, dry));
  }
  // Солнечный средиземноморский золотой песок не затемняется оливковым оттенком травы!
  const gr = r * tr, gg = g * tg, gb = b * tb;
  const sr = 1.24 + dry * 0.10, sg = 1.10 + lush * 0.06, sb = 0.78 + dry * 0.06;
  out[offset] = lerp(gr, sr, sand);
  out[offset + 1] = lerp(gg, sg, sand);
  out[offset + 2] = lerp(gb, sb, sand);
  out[offset + 3] = sand;
}

/** Цвет земли (RGB — оттенок травы, A — доля песка). */
export function groundRGBA(p: RoadPath, i: number, x: number, z: number, so: number,
  w = p.weightsAt(i), coastSide?: number): [number, number, number, number] {
  const buf = new Float32Array(4);
  writeGroundRGBA(buf, 0, p, i, x, z, so, w, coastSide);
  return [buf[0], buf[1], buf[2], buf[3]];
}
