import * as THREE from 'three';
import { RoadPath, RoadFrame, ROAD_LAYOUTS } from './road';
import { ROAD } from './textures';
import { TrafficAssets, TrafficKind, TrafficVisual } from './traffic-models';
import { clamp, mulberry32 } from './noise';
import type { OncomingHornEvent, SpatialTrafficSlot, TrafficAudioClass } from './audio';

type SeasonalKind = 'moto' | 'tiller';
type RoadTrafficKind = TrafficKind | SeasonalKind;

const LANE = ROAD.laneWidth;
const SPAWN_MIN = 520, SPAWN_MAX = 820;   // впереди, за пределами чёткой видимости
const DESPAWN_BEHIND = 160, DESPAWN_AHEAD = 1100;
/** Опорная скорость шкалы HUD 0–100 (Комета GT = 220 км/ч): 1 ед. условной скорости = 2,2 км/ч. */
const PACE_REF_KMH = 220;
const paceToMs = (pace: number) => (pace * PACE_REF_KMH) / 100 / 3.6;

function nearestOf(lanes: readonly number[], x: number): number {
  let best = lanes[0];
  let bestD = Math.abs(x - best);
  for (let i = 1; i < lanes.length; i++) {
    const d = Math.abs(x - lanes[i]);
    if (d < bestD) { bestD = d; best = lanes[i]; }
  }
  return best;
}

export interface PlayerState {
  s: number; v: number; d: number; lane: number; length: number; width: number;
  mergeLane?: number;
  mergeX?: number;
  /** Игрок ровно держит свою полосу (не перестраивается сам в соседа) — для определения вины НПС. */
  holdingLane?: boolean;
  /** Текущий кузов игрока (чтобы не запускать подрезания при критическом здоровье). */
  health?: number;
  /** Позиция поста ДПС, чтобы не ставить машины на аварийке рядом с патрулём. */
  policeS?: number | null;
  /** Игрок выполняет аккуратный съезд на обочину (ДПС или пустой заряд) — трафик сзади уступает коридор. */
  pullingOver?: boolean;
  /** Целевая координата съезда на обочину (м). */
  pullOverTargetX?: number;
}

class Vehicle {
  id = 0;
  s = 0; v = 0; v0 = 0;
  lane = 0; d = 0; dv = 0;
  targetLane = 0;
  /** Точные центры текущей и целевой полосы в метрах (работают на 3-полосной, 2+2 и 1+1). */
  laneX = 0;
  targetX = 0;
  /** Направление движения: +1 попутно, -1 встречное. */
  dir: 1 | -1 = 1;
  /** Мировой вектор скорости для расчёта 3D Доплера в аудио-движке (м/с). */
  vx = 0; vy = 0; vz = 0;
  headFlashing = false;
  hornTriggered = false;
  blinker = 0;        // -1/0/+1
  blinkT = 0;         // время с включения поворотника
  cooldown = 0;
  /** Не даём одному и тому же кузову наносить урон каждый кадр. */
  hitCooldown = 0;
  /** Машина уже осталась позади игрока (для расчёта обгона / опасного сближения). */
  passed = false;
  braking = false;
  spin = 0;
  roll = 0;
  shadowsOn = true;
  /** Агрессивное перестроение НПС в полосу игрока (вина НПС при контакте). */
  cutInPending = false;
  cutInActive = false;
  cutInHoldT = 0;
  /** Стоящая на обочине сломанная машина на аварийке. */
  hazard = false;
  hazardTriangle: THREE.Group | null = null;
  /** Машина, остановившаяся «лоб в лоб» после встречного столкновения с игроком. */
  wreckedHeadOn = false;
  wreckYaw = 0;
  wreckPitch = 0;
  wreckT = 0;
  constructor(readonly kind: RoadTrafficKind, readonly vis: TrafficVisual<RoadTrafficKind>) {}
  setShadows(on: boolean) {
    if (this.shadowsOn === on) return;
    this.shadowsOn = on;
    for (const m of this.vis.shadowCasters) m.castShadow = on;
  }
  get length() { return this.vis.template.length; }
  get width() { return this.vis.template.width; }
  /** Занимает ли машина полосу с центром x (м). */
  occupiesX(x: number) {
    if (this.hazard) return false;
    return Math.abs(this.laneX - x) < 1.1 || Math.abs(this.targetX - x) < 1.1 || Math.abs(this.d - x) < LANE * 0.72;
  }
  /** Полосы, которые машина занимает сейчас (совместимость с 3-полосной сеткой). */
  occupies(l: number) {
    return this.occupiesX(l * LANE);
  }
}

export interface CrashEvent {
  severity: number;
  side: boolean;
  knockedMoto?: true;
  sideSign?: number;
  /** Кто виновен в ДТП: игрок или подрезавший НПС (для ПВУ по ОСАГО и КБМ). */
  fault?: 'player' | 'npc';
  /** Лобовой удар со встречной машиной. */
  headOn?: boolean;
  /** Точка стыка бамперов при лобовом столкновении (для искр, осколков, пара и камеры). */
  contactS?: number;
  contactD?: number;
  impactSpeed?: number;
}
export interface PassByEvent { side: -1 | 1; relSpeed: number; distance: number; }
export interface PullOverPlan {
  targetD: number;
  frontGap: number;
  frontSpeed: number;
  shoulderBlocked: boolean;
}

interface FallenMoto {
  v: Vehicle;
  s: number; d: number; h: number;
  vs: number; vd: number; vh: number;
  t: number;
  rot: THREE.Euler;
  w: THREE.Vector3;
}

export class Traffic {
  readonly group = new THREE.Group();
  private list: Vehicle[] = [];
  private pool: Record<RoadTrafficKind, TrafficVisual<RoadTrafficKind>[]> = {
    sedan: [], truck: [], van: [], tow: [], limo: [], classic: [], kedr: [], moto: [], tiller: [],
  };
  summer = false;
  motoSeason = false;
  /** Номер страхового года внутри заезда: трафик плотнее и активнее. */
  yearNo = 1;
  private readonly flying: FallenMoto[] = [];
  private seasonal?: typeof import('./seasonal-vehicles');
  private preparingSeasonal = false;
  private prewarming = false;
  /** Приостанавливает фоновый прогрев во время активного заезда (убирает фризы 70 мс от forced requestIdleCallback). */
  drivingActive = false;

  /** Фоновый прогрев шаблонов трафика на главном экране / в паузе, без рывков посреди заезда. */
  prewarmTemplates() {
    if (this.prewarming) return;
    this.prewarming = true;
    const queue: (TrafficKind | 'police')[] = ['sedan', 'truck', 'van', 'classic', 'kedr', 'tow', 'limo', 'police'];
    const waitIdle = () => new Promise<void>((resolve) => {
      const check = () => {
        if (!this.drivingActive) { resolve(); return; }
        setTimeout(check, 600);
      };
      if ('requestIdleCallback' in window) window.requestIdleCallback(check, { timeout: 1200 });
      else setTimeout(check, 32);
    });
    void (async () => {
      for (const kind of queue) {
        await waitIdle();
        if (this.drivingActive) continue;
        this.assets.prewarm(kind);
      }
    })();
  }

  prepareSeasonal() {
    if (this.preparingSeasonal) return;
    this.preparingSeasonal = true;
    const waitIdle = () => new Promise<void>((resolve) => {
      const check = () => {
        if (!this.drivingActive) { resolve(); return; }
        setTimeout(check, 800);
      };
      if ('requestIdleCallback' in window) window.requestIdleCallback(check, { timeout: 1500 });
      else setTimeout(check, 40);
    });
    void import('./seasonal-vehicles').then(async (models) => {
      await waitIdle();
      if (!this.pool.moto.length) this.pool.moto.push(models.createMoto(this.assets));
      await waitIdle();
      if (!this.pool.tiller.length) this.pool.tiller.push(models.createTiller(this.assets));
      this.seasonal = models;
    }).catch(() => { this.preparingSeasonal = false; });
  }
  private rnd = mulberry32(4242);
  private frame: RoadFrame;
  private auxFrame: RoadFrame;
  private spawnTimer = 0;
  private oncomingTimer = 0;
  private cutInCooldown = 16;
  private nextHazardS = 0;
  private trianglePool: THREE.Group[] = [];
  private nextVehicleId = 1;
  /** В этом кадре игрок задевает хотя бы одну машину — нужно расталкивание. */
  overlapping = false;
  onCrash?: (e: CrashEvent) => void;
  onPassBy?: (e: PassByEvent) => void;
  onOncomingWarn?: (ev: OncomingHornEvent) => void;

  constructor(private path: RoadPath, readonly assets: TrafficAssets) {
    this.group.name = 'traffic';
    this.frame = path.frame(0);
    this.auxFrame = path.frame(0);
  }

  get count() { return this.list.length; }
  /** Для проверок: машины трафика (только чтение). */
  get vehicles(): readonly { s: number; d: number; v: number; lane: number; dir: 1 | -1; length: number; width: number; kind: RoadTrafficKind; hazard: boolean; cutInActive: boolean }[] { return this.list; }

  clear() {
    for (const v of this.list) this.release(v);
    this.list = [];
    for (const moto of this.flying) this.release(moto.v);
    this.flying.length = 0;
    this.cutInCooldown = 14;
    this.nextHazardS = 0;
  }

  /** Плотность растёт с пройденным расстоянием, но ограничена 24 машинами для стабильных 60 FPS. */
  private targetCount(odo: number) {
    const year = Math.max(1, this.yearNo);
    const cap = Math.min(24, 18 + 2 * (year - 1));
    return Math.round(clamp(10 + odo / 600 + 2 * (year - 1), 10, cap));
  }

  private acquire(kind: RoadTrafficKind) {
    const vis = this.pool[kind].pop() ?? (kind === 'moto' ? this.seasonal!.createMoto(this.assets)
      : kind === 'tiller' ? this.seasonal!.createTiller(this.assets) : this.assets.create(kind));
    this.group.add(vis.root);
    return vis;
  }

  private release(v: Vehicle) {
    if (v.hazardTriangle) {
      v.hazardTriangle.removeFromParent();
      this.trianglePool.push(v.hazardTriangle);
      v.hazardTriangle = null;
    }
    v.vis.root.removeFromParent();
    this.pool[v.kind].push(v.vis);
  }

  private acquireTriangle(): THREE.Group {
    const tri = this.trianglePool.pop() ?? this.assets.createWarningTriangle();
    this.group.add(tri);
    return tri;
  }

  /** Заполнить дорогу сразу (старт заезда): машины впереди на разных дистанциях. */
  populate(p: PlayerState, odo: number) {
    this.clear();
    const n = this.targetCount(odo);
    for (let i = 0; i < n * 3 && this.list.length < n; i++) {
      // половина — близко, чтобы дорога не выглядела пустой с первых секунд
      const near = this.list.length < n / 2;
      this.trySpawn(p, p.s + (near ? 70 + this.rnd() * 280 : 350 + this.rnd() * (SPAWN_MAX - 350)));
    }
  }

  /** Для снимков и тестов: поставить машину в конкретное место. */
  debugPlace(kind: TrafficKind, s: number, lane: number, kmh: number) {
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.s = s; v.lane = v.targetLane = lane; v.laneX = v.targetX = v.d = lane * LANE;
    v.v0 = v.v = kmh / 3.6;
    v.cooldown = 999;
    this.list.push(v);
    this.place(v, 0, 0);
  }

  /** Для тестов: поставить мотоцикл в конкретную полосу (подгружает модель, если ещё не готова). */
  async debugPlaceMoto(s: number, lane: number, kmh = 95) {
    if (!this.seasonal) {
      this.seasonal = await import('./seasonal-vehicles');
    }
    const v = new Vehicle('moto', this.acquire('moto'));
    v.id = this.nextVehicleId++;
    v.dir = 1;
    v.s = s;
    v.lane = v.targetLane = lane;
    v.laneX = v.targetX = v.d = lane * LANE;
    v.v0 = v.v = kmh / 3.6;
    v.cooldown = 999;
    this.list.push(v);
    this.place(v, 0, 0);
  }

  /** Для тестов встречки: поставить встречную машину в заданной поперечной координате x (м). */
  debugPlaceOncoming(kind: TrafficKind, s: number, x: number, kmh: number) {
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.dir = -1;
    v.s = s;
    v.lane = v.targetLane = Math.round(x / LANE);
    v.laneX = v.targetX = v.d = x;
    v.v0 = v.v = kmh / 3.6;
    v.cooldown = 999;
    this.list.push(v);
    this.place(v, 0, 0);
  }

  /** Для тестов ПВУ: поставить машину-подрезальщика в соседнюю полосу и сразу начать перестроение в полосу игрока. */
  debugPlaceCutIn(kind: TrafficKind, s: number, fromLane: number, toLane: number, kmh: number) {
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.s = s; v.lane = fromLane; v.targetLane = toLane;
    v.laneX = fromLane * LANE; v.targetX = toLane * LANE; v.d = v.laneX;
    v.v0 = v.v = kmh / 3.6;
    v.blinker = Math.sign(toLane - fromLane);
    v.blinkT = 0.7;
    v.cutInActive = true;
    v.cutInHoldT = 0.8;
    v.cooldown = 99;
    this.list.push(v);
    this.place(v, 0, 0);
  }

  /** Удаляет стоящие на аварийке машины в диапазоне [sMin, sMax] (чтобы не блокировать зону остановки ДПС). */
  clearHazardsInRange(sMin: number, sMax: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      if (v.hazard && v.s >= sMin && v.s <= sMax) {
        this.release(v);
        this.list.splice(i, 1);
      }
    }
  }

  /** Проверяет, есть ли машина на аварийке ближе `margin` метров к точке `s`. */
  hasHazardNear(s: number, margin: number): boolean {
    for (let i = 0; i < this.list.length; i++) {
      const v = this.list[i];
      if (v.hazard && Math.abs(v.s - s) < margin) return true;
    }
    return false;
  }

  /** Для тестов и спавна: поставить сломанную машину на аварийке на обочину со знаком аварийной остановки. */
  debugPlaceHazard(kind: TrafficKind, s: number, side: -1 | 1, shoulderOffset?: number, dir?: 1 | -1) {
    const layout = this.path.layoutAt(s);
    const off = shoulderOffset ?? layout.shoulderOffset;
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.dir = dir ?? (side < 0 && layout.mode !== 'oneway3' ? -1 : 1);
    v.s = s;
    v.lane = side > 0 ? 4 : -2;
    v.targetLane = v.lane;
    v.laneX = v.targetX = v.d = side * off;
    v.v0 = v.v = 0;
    v.hazard = true;
    v.cooldown = 999;
    v.hazardTriangle = this.acquireTriangle();
    this.list.push(v);
    this.place(v, 0, 0);
  }

  canMerge(p: PlayerState, laneOrX: number, isMeters = false) {
    const targetX = isMeters ? laneOrX : laneOrX * LANE;
    for (const vehicle of this.list) {
      if (vehicle.hazard || vehicle.dir < 0) continue;
      const indicating = vehicle.blinker !== 0 && Math.abs(vehicle.laneX + vehicle.blinker * LANE - targetX) < 1.2;
      if (!vehicle.occupiesX(targetX) && !indicating) continue;
      const ds = vehicle.s - p.s;
      const gap = Math.abs(ds) - (vehicle.length + p.length) / 2;
      const closingSpeed = ds >= 0 ? p.v - vehicle.v : vehicle.v - p.v;
      if (gap < 12 + Math.max(0, closingSpeed) * 2.5) return false;
    }
    return true;
  }

  /** Свободна ли полоса с центром x около координаты s (для безопасного сужения дороги без удара в соседа). */
  isLaneBandClear(x: number, s: number, gapAhead: number, gapBehind: number): boolean {
    for (const o of this.list) {
      if (o.hazard) continue;
      const occupies = o.occupiesX(x) || Math.abs(o.d - x) < 2.25;
      if (!occupies) continue;
      const ds = o.s - s;
      const halfL = o.length * 0.5 + 2.3;
      if (ds > -(gapBehind + halfL) && ds < (gapAhead + halfL)) return false;
    }
    return true;
  }

  private _policeBlocker = { active: false, s: 0, d: 0, v: 0, length: 4.95, width: 2.0 };
  private _policeStep = { targetD: 0, targetV: 0, blocked: false, minGap: Infinity };

  /** Передаёт видимый патруль ДПС как реальное препятствие для попутного трафика (0 проезда НПС сквозь патруль). */
  setPoliceBlocker(active: boolean, s = 0, d = 0, v = 0, length = 4.95, width = 2.0) {
    const b = this._policeBlocker;
    b.active = active;
    b.s = s;
    b.d = d;
    b.v = v;
    b.length = length;
    b.width = width;
  }

  /** Проверка пересечения патрульной машины с любым НПС-трафиком (для тестов и отладки). */
  countPoliceOverlaps(carS: number, carD: number, length = 4.95, width = 2.0): number {
    let n = 0;
    for (const v of this.list) {
      const ox = (v.length + length) * 0.5 - 0.15 - Math.abs(v.s - carS);
      const oy = (v.width + width) * 0.5 - 0.15 - Math.abs(v.d - carD);
      if (ox > 0 && oy > 0) n++;
    }
    return n;
  }

  /**
   * Планировщик бесколлизионного движения патрульной машины ДПС (уезд после штрафа или погоня):
   * проверяет машины впереди и сбоку, плавно перестраивается в свободную полосу обгона,
   * а при занятости всех полос тормозит за лидером с безопасной дистанцией (0 прохода сквозь авто).
   */
  planPoliceCarStep(
    carS: number,
    carD: number,
    carV: number,
    desiredV: number,
    p: PlayerState,
    avoidPlayer: boolean,
    preferredD?: number,
  ) {
    const out = this._policeStep;
    const polL = 4.95;
    const polW = 2.0;
    const halfL = polL * 0.5;
    const halfW = polW * 0.5;
    const layout = this.path.layoutAt(carS);
    const fwdLanes = ROAD_LAYOUTS[layout.mode].forwardLanes;
    const aheadLayout = this.path.layoutAt(carS + 140);
    const aheadFwd = ROAD_LAYOUTS[aheadLayout.mode].forwardLanes;

    const corridorObstacle = (laneX: number, lookAhead: number, lookBehind: number) => {
      let minGap = Infinity;
      let leadV = desiredV;
      let sideBlocked = false;
      for (const v of this.list) {
        const latLim = v.width * 0.5 + halfW + 0.55;
        if (Math.abs(v.d - laneX) >= latLim) continue;
        const ds = v.s - carS;
        const lonHalf = v.length * 0.5 + halfL;
        if (ds > -lookBehind - lonHalf && ds < lookAhead + lonHalf) {
          if (ds >= -lonHalf * 0.35) {
            const gap = ds - lonHalf;
            if (gap < minGap) {
              minGap = gap;
              leadV = v.dir < 0 ? 0 : v.v;
            }
          } else {
            sideBlocked = true;
          }
        }
      }
      if (avoidPlayer) {
        const latLim = p.width * 0.5 + halfW + 0.65;
        if (Math.abs(p.d - laneX) < latLim) {
          const ds = p.s - carS;
          const lonHalf = p.length * 0.5 + halfL;
          if (ds > -lookBehind - lonHalf && ds < lookAhead + lonHalf) {
            if (ds >= -lonHalf * 0.2) {
              const gap = ds - lonHalf;
              if (gap < minGap) {
                minGap = gap;
                leadV = p.v;
              }
            } else {
              sideBlocked = true;
            }
          }
        }
      }
      return { minGap, leadV, sideBlocked };
    };

    const cur = corridorObstacle(carD, 58, 3);
    const onShoulder = carD < fwdLanes[0] - 0.65 || carD > fwdLanes[fwdLanes.length - 1] + 0.65;
    const needLaneChange = onShoulder || cur.minGap < Math.max(30, carV * 1.35) || (preferredD !== undefined && Math.abs(preferredD - carD) > 0.7);

    let chosenD = onShoulder ? nearestOf(fwdLanes, carD) : nearestOf(fwdLanes, preferredD ?? carD);
    if (!needLaneChange && Math.abs(carD - chosenD) < 0.8) {
      chosenD = nearestOf(fwdLanes, carD);
    } else {
      let bestD = carD;
      let bestScore = -1e9;
      for (let i = 0; i < fwdLanes.length; i++) {
        const lx = fwdLanes[i];
        // Учитываем ближайшее сужение, чтобы патруль не залезал в исчезающую полосу
        const futurePenalty = (lx < aheadFwd[0] - 0.5 || lx > aheadFwd[aheadFwd.length - 1] + 0.5) ? -18 : 0;
        const obs = corridorObstacle(lx, 62, 11);
        const shiftDist = Math.abs(lx - carD);
        // Не перестраиваемся вбок, если рядом на пути к целевой полосе есть машина
        let pathBlocked = obs.sideBlocked;
        if (!pathBlocked && shiftDist > 0.7) {
          const loX = Math.min(carD, lx) - 0.35;
          const hiX = Math.max(carD, lx) + 0.35;
          for (const v of this.list) {
            if (v.d + v.width * 0.5 > loX && v.d - v.width * 0.5 < hiX) {
              if (Math.abs(v.s - carS) < (v.length + polL) * 0.5 + 4.5) {
                pathBlocked = true;
                break;
              }
            }
          }
          if (!pathBlocked && avoidPlayer && p.d + p.width * 0.5 > loX && p.d - p.width * 0.5 < hiX) {
            if (Math.abs(p.s - carS) < (p.length + polL) * 0.5 + 3.8) pathBlocked = true;
          }
        }
        const clearGap = Math.min(obs.minGap, 80);
        const prefBias = preferredD !== undefined ? -Math.abs(lx - preferredD) * 2.2 : -shiftDist * 0.9;
        const score = (pathBlocked ? -200 : 0) + clearGap * 1.4 + prefBias + futurePenalty;
        if (score > bestScore) {
          bestScore = score;
          bestD = lx;
        }
      }
      // Если в лучшей полосе всё равно перекрыто сбоку — держим текущую полосу и тормозим
      chosenD = bestScore > -100 ? bestD : carD;
    }

    // Финальная проверка дистанции в текущем и целевом коридоре для скорости
    const curCheck = corridorObstacle(carD, 55, 2);
    const tgtCheck = Math.abs(chosenD - carD) > 0.5 ? corridorObstacle(chosenD, 55, 2) : curCheck;
    const effGap = Math.min(curCheck.minGap, tgtCheck.minGap);
    const effLeadV = curCheck.minGap <= tgtCheck.minGap ? curCheck.leadV : tgtCheck.leadV;
    const safeGap = Math.max(6.5, carV * 0.78);
    let targetV = desiredV;
    if (effGap < safeGap * 2.4) {
      const t = clamp((effGap - 4.2) / Math.max(1, safeGap * 2.4 - 4.2), 0, 1);
      targetV = Math.min(desiredV, effLeadV + (desiredV - effLeadV) * t * t);
      if (effGap < 5.5) targetV = Math.min(targetV, Math.max(0, effLeadV - 3.5));
    }

    out.targetD = chosenD;
    out.targetV = Math.max(0, targetV);
    out.blocked = effGap < safeGap;
    out.minGap = effGap;
    return out;
  }

  private laneFreeX(x: number, s: number, gapAhead: number, gapBehind: number, p: PlayerState, except?: Vehicle, dir: 1 | -1 = 1) {
    for (const o of this.list) {
      if (o === except || o.hazard || o.dir !== dir || !o.occupiesX(x)) continue;
      const ds = (o.s - s) * dir;
      if (ds > -gapBehind && ds < gapAhead) return false;
    }
    if (dir === 1 && this._policeBlocker.active && Math.abs(this._policeBlocker.d - x) < LANE * 0.65) {
      const ds = this._policeBlocker.s - s;
      if (ds > -gapBehind && ds < gapAhead) return false;
    }
    if (dir === 1 && ((p.mergeX !== undefined && Math.abs(p.mergeX - x) < 1.2) || Math.abs(p.d - x) < LANE * 0.6)) {
      const ds = p.s - s;
      if (ds > -gapBehind && ds < gapAhead) return false;
    }
    return true;
  }

  /** Не допускаем «стены»: в окне ±win по s хотя бы одна попутная полоса должна оставаться свободной. */
  private wouldBlockAllX(x: number, s: number, win: number, forwardLanes: readonly number[], except?: Vehicle) {
    if (forwardLanes.length <= 1) return false; // в 1+1 одна попутная полоса — обгон по встречке!
    let mask = 0;
    const allBits = (1 << forwardLanes.length) - 1;
    const bitOf = (lx: number) => {
      for (let i = 0; i < forwardLanes.length; i++) if (Math.abs(forwardLanes[i] - lx) < 1.2) return 1 << i;
      return 0;
    };
    mask |= bitOf(x);
    for (const o of this.list) {
      if (o === except || o.hazard || o.dir < 0 || Math.abs(o.s - s) > win) continue;
      mask |= bitOf(o.laneX) | bitOf(o.targetX);
      if (mask === allBits) return true;
    }
    return mask === allBits;
  }

  private trySpawn(p: PlayerState, s: number) {
    const curMode = this.path.layoutAt(s).mode;
    const spec = ROAD_LAYOUTS[curMode];
    const aheadMode = this.path.layoutAt(s + 180).mode;
    const aheadFwd = ROAD_LAYOUTS[aheadMode].forwardLanes;
    const fwdLanes = spec.forwardLanes;
    const r = this.rnd();
    const ahead = s > p.s;
    const tow = ahead && r < 0.015 && !this.list.some((o) => o.kind === 'tow');
    const kind: RoadTrafficKind = this.seasonal && this.motoSeason && r >= 0.63 && r < 0.70 ? 'moto'
      : this.seasonal && this.summer && r >= 0.70 && r < 0.73 ? 'tiller'
      : tow ? 'tow' : r < 0.22 ? 'truck' : r < 0.36 ? 'van' : r >= 0.39 && r < 0.51 ? 'classic' : r >= 0.51 && r < 0.63 ? 'kedr' : 'sedan';
    const truck = kind === 'truck' || tow;
    const rightIdx = fwdLanes.length - 1;
    let laneIdx = Math.floor(this.rnd() * fwdLanes.length);
    if (kind === 'tiller') laneIdx = rightIdx;
    else if (truck && fwdLanes.length > 1) laneIdx = this.rnd() < (fwdLanes.length === 2 ? 0.9 : 0.72) ? rightIdx : Math.max(0, rightIdx - 1);
    else if (kind === 'classic' && fwdLanes.length > 1 && this.rnd() < 0.65) laneIdx = rightIdx;
    let laneX = fwdLanes[laneIdx];
    // Не спавним попутную машину в полосе, которая через <180 м станет встречной или исчезнет при сужении
    if (aheadMode !== curMode) {
      if (laneX < aheadFwd[0] - 0.5) {
        laneIdx = rightIdx;
        laneX = fwdLanes[laneIdx];
      } else if (laneX > aheadFwd[aheadFwd.length - 1] + 0.5) {
        laneX = nearestOf(fwdLanes, aheadFwd[aheadFwd.length - 1]);
        laneIdx = Math.max(0, fwdLanes.indexOf(laneX));
      }
    }
    const gap = fwdLanes.length === 1 ? 68 : 45;
    if (!this.laneFreeX(laneX, s, gap, gap, p, undefined, 1)) return false;
    if (this.wouldBlockAllX(laneX, s, 40, fwdLanes)) return false;
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.dir = 1;
    v.s = s;
    v.laneX = v.targetX = v.d = laneX;
    v.lane = v.targetLane = Math.round(laneX / LANE);
    const speedRank = fwdLanes.length === 1 ? 1 : fwdLanes.length === 2 ? (laneIdx === 0 ? 0 : 2) : laneIdx;
    // Разнообразные скорости потока: строго в диапазоне 25–50 условной скорости HUD (55–110 км/ч)
    let pace: number;
    if (kind === 'tiller') {
      pace = 25;
    } else if (kind === 'moto') {
      pace = 45 + this.rnd() * 5;
    } else if (tow) {
      pace = 25 + this.rnd() * 4;
    } else if (truck) {
      pace = 25 + this.rnd() * 8;
    } else if (kind === 'classic') {
      const clsRange: readonly [number, number] = speedRank === 0 ? [38, 45] : speedRank === 1 ? [32, 40] : [26, 34];
      pace = clsRange[0] + this.rnd() * (clsRange[1] - clsRange[0]);
    } else if (kind === 'van' || kind === 'kedr') {
      const suvRange: readonly [number, number] = speedRank === 0 ? [42, 49] : speedRank === 1 ? [34, 44] : [26, 35];
      pace = suvRange[0] + this.rnd() * (suvRange[1] - suvRange[0]);
    } else if (fwdLanes.length === 1) {
      // На 1+1 широкий разброс 25..47: есть тихоходы для обгона и бодрые седаны
      pace = 25 + this.rnd() * 22;
    } else {
      const laneRange: readonly [number, number] = speedRank === 0 ? [44, 50] : speedRank === 1 ? [35, 45] : [26, 36];
      pace = laneRange[0] + this.rnd() * (laneRange[1] - laneRange[0]);
    }
    v.v0 = v.v = paceToMs(clamp(pace, 25, 50));
    v.cooldown = 3 + this.rnd() * 5;
    v.passed = v.s <= p.s;
    this.list.push(v);
    this.place(v, 0, 0);
    return true;
  }

  /** Спавн встречной машины (Год 3: 2+2, Год 4: 1+1, Год 5+: смена полос). */
  private trySpawnOncoming(p: PlayerState) {
    const s = p.s + 680 + this.rnd() * 240;
    const layout = this.path.layoutAt(s);
    if (layout.mode === 'oneway3' || layout.inTransition) return false;
    // Чистый буфер видимости сразу за переходом 3 -> 2+2: встречка не появляется «в упор» к знакам 5.6/1.21
    for (const tr of this.path.transitions) {
      if (tr.from === 'oneway3' && tr.to !== 'oneway3') {
        if (p.s < tr.sStart - 220 || s < tr.sEnd + 180) return false;
      }
    }
    const spec = ROAD_LAYOUTS[layout.mode];
    if (!spec.oncomingLanes.length) return false;
    const maxOncoming = layout.mode === 'twoway4' ? 6 : 4;
    let curOncoming = 0;
    for (const o of this.list) if (o.dir < 0 && !o.hazard) curOncoming++;
    if (curOncoming >= maxOncoming) return false;

    const laneIdx = Math.floor(this.rnd() * spec.oncomingLanes.length);
    const laneX = spec.oncomingLanes[laneIdx];
    // В 1+1 гарантируем честные окна обгона (минимум 255 м между встречными машинами)
    const minGap = layout.mode === 'twoway2' ? 255 : 95;
    for (const o of this.list) {
      if (o.dir >= 0 || o.hazard) continue;
      if (layout.mode === 'twoway2' && Math.abs(o.s - s) < minGap) return false;
      if (o.occupiesX(laneX) && Math.abs(o.s - s) < minGap) return false;
    }

    const r = this.rnd();
    const kind: TrafficKind = r < 0.22 ? 'truck' : r < 0.36 ? 'van' : r < 0.50 ? 'classic' : r < 0.65 ? 'kedr' : 'sedan';
    const v = new Vehicle(kind, this.acquire(kind));
    v.id = this.nextVehicleId++;
    v.dir = -1;
    v.s = s;
    v.laneX = v.targetX = v.d = laneX;
    v.lane = v.targetLane = Math.round(laneX / LANE);
    const oncomingPace = kind === 'truck' ? 28 + this.rnd() * 8 : 32 + this.rnd() * 16;
    v.v0 = v.v = paceToMs(clamp(oncomingPace, 25, 50));
    v.cooldown = 99;
    v.passed = false;
    this.list.push(v);
    this.place(v, 0, 0);
    return true;
  }

  update(dt: number, p: PlayerState, odo: number, time: number, playerCanCrash = true) {
    // выгрузка далёких и встречных машин после ухода по левому рукаву примыкания
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      if (v.wreckedHeadOn) continue;
      const seasonalVehicle = v.kind === 'moto' ? !this.motoSeason : v.kind === 'tiller' && !this.summer;
      const outOfSeason = seasonalVehicle && (v.s < p.s - 40 || v.s > p.s + 270);
      const rampHere = !v.hazard && v.dir < 0 ? this.path.leftRampAt(v.s) : null;
      const onExitRamp = Boolean(rampHere && rampHere.active && rampHere.width > 0.15);
      const oncomingExited = !v.hazard && v.dir < 0 && !onExitRamp && this.path.layoutAt(Math.max(0, v.s - 18)).mode === 'oneway3';
      if (outOfSeason || oncomingExited || v.s < p.s - DESPAWN_BEHIND || v.s > p.s + DESPAWN_AHEAD) {
        this.release(v);
        this.list.splice(i, 1);
      }
    }
    // появление новых попутных впереди (и изредка сзади, если игрок медленный)
    this.spawnTimer -= dt;
    let fwdCount = 0;
    for (const o of this.list) if (o.dir > 0 && !o.hazard) fwdCount++;
    if (this.spawnTimer <= 0 && fwdCount < this.targetCount(odo)) {
      this.spawnTimer = 0.25;
      if (p.v < 19 && this.rnd() < 0.35) this.trySpawn(p, p.s - 140 - this.rnd() * 30);
      else this.trySpawn(p, p.s + SPAWN_MIN + this.rnd() * (SPAWN_MAX - SPAWN_MIN));
    }
    // появление встречных машин на двусторонних участках (Год 3+: 2+2 и 1+1)
    this.oncomingTimer -= dt;
    if (this.oncomingTimer <= 0) {
      this.oncomingTimer = 0.45;
      this.trySpawnOncoming(p);
    }
    // Год 2+: стоящие машины на аварийке на обочине (чтобы нельзя было объезжать трафик по обочине)
    if (this.yearNo >= 2 && playerCanCrash) {
      if (this.nextHazardS < p.s + 120) this.nextHazardS = p.s + 420 + this.rnd() * 260;
      if (this.nextHazardS <= p.s + SPAWN_MAX && this.nextHazardS >= p.s + SPAWN_MIN - 40) {
        const hs = this.nextHazardS;
        this.nextHazardS = hs + 480 + this.rnd() * 280;
        const hLayout = this.path.layoutAt(hs);
        const nearExit = this.path.exitNear(hs, 160) !== null || this.path.extraAt(hs) > 0.05;
        const nearPolice = p.policeS != null && Math.abs(hs - p.policeS) < 200;
        const side: -1 | 1 = hLayout.mode === 'oneway3'
          ? (this.rnd() < 0.72 ? 1 : -1)
          : (this.rnd() < 0.58 ? 1 : -1);
        const leftRamp = side < 0 ? this.path.leftRampAt(hs) : null;
        const nearLeftRamp = Boolean(leftRamp && leftRamp.active && leftRamp.width > 0.15);
        if (!hLayout.inTransition && !nearExit && !nearPolice && !nearLeftRamp && !this.list.some((o) => o.hazard && Math.abs(o.s - hs) < 300)) {
          const kinds: TrafficKind[] = hLayout.mode === 'twoway2'
            ? ['sedan', 'classic', 'van']
            : ['sedan', 'classic', 'van', 'truck'];
          const kind = kinds[Math.floor(this.rnd() * kinds.length)];
          this.debugPlaceHazard(kind, hs, side);
        }
      }
    }
    // Год 2+: редкие подрезания НПС с телеграфом поворотником (вина НПС → ПВУ по ОСАГО)
    const curLayout = this.path.layoutAt(p.s);
    const curFwd = ROAD_LAYOUTS[curLayout.mode].forwardLanes;
    if (this.yearNo >= 2 && playerCanCrash && (p.health ?? 100) > 25 && curFwd.length >= 2 && p.v > 14 && !curLayout.inTransition) {
      this.cutInCooldown -= dt;
      if (this.cutInCooldown <= 0) {
        this.tryTriggerCutIn(p, curFwd);
      }
    }

    this.list.sort((a, b) => a.s - b.s);
    for (const v of this.list) {
      v.hitCooldown = Math.max(0, v.hitCooldown - dt);
      if (v.wreckedHeadOn) {
        v.wreckT += dt;
        // Встречная машина жёстко останавливается в точке лобового удара за ~0.22 с
        v.v = Math.max(0, v.v - 38 * dt);
        v.s -= v.v * dt;
        v.dv *= Math.max(0, 1 - dt * 12);
        v.d += v.dv * dt;
        v.braking = true;
        v.headFlashing = false;
        continue;
      }
      if (v.hazard) continue;
      if (v.dir < 0) this.driveOncoming(v, dt, p);
      else this.drive(v, dt, p);
    }
    for (const v of this.list) {
      // Теневая камера — 56×56 м вокруг игрока: за пределами 58 м тени не попадают в кадр.
      v.setShadows(Math.abs(v.s - p.s) <= 58);
      this.place(v, dt, time);
    }
    this.updateFlying(dt, p);
    if (playerCanCrash) {
      this.collide(p);
      this.detectPassBy(p);
    }
  }

  /** Подрезание со 2-го года: соседний НПС включает поворотник (0.65 с телеграф) и перестраивается в полосу игрока. */
  private tryTriggerCutIn(p: PlayerState, fwdLanes: readonly number[]) {
    if (this.path.exitNear(p.s, 140) !== null) { this.cutInCooldown = 4; return; }
    if (p.policeS != null && Math.abs(p.policeS - p.s) < 200) { this.cutInCooldown = 4; return; }
    const pLaneX = nearestOf(fwdLanes, p.d);
    if (Math.abs(p.d - pLaneX) > 1.2) { this.cutInCooldown = 2; return; }
    for (const v of this.list) {
      if (v.hazard || v.dir < 0 || v.kind === 'moto' || v.kind === 'tiller') continue;
      if (v.blinker !== 0 || Math.abs(v.targetX - v.laneX) > 0.1 || v.cutInPending || v.cutInActive) continue;
      const distLat = Math.abs(v.laneX - pLaneX);
      if (distLat < 2.6 || distLat > 4.2) continue;
      const ds = v.s - p.s;
      if (ds < 6 || ds > 24) continue;
      if (v.v > p.v + 3) continue;
      if (this.wouldBlockAllX(pLaneX, v.s, 26, fwdLanes, v)) continue;
      let blockedByNpc = false;
      for (const o of this.list) {
        if (o === v || o.hazard || o.dir < 0 || !o.occupiesX(pLaneX)) continue;
        if (Math.abs(o.s - v.s) < 22) { blockedByNpc = true; break; }
      }
      if (blockedByNpc) continue;
      v.blinker = Math.sign(pLaneX - v.laneX);
      v.blinkT = 0;
      v.cutInPending = true;
      v.cooldown = 10;
      this.cutInCooldown = 19 + this.rnd() * 9;
      return;
    }
    this.cutInCooldown = 2.5;
  }

  /** Обгоны и сближения с трафиком (без денежного бонуса за встречку). */
  private detectPassBy(p: PlayerState) {
    if (!this.onPassBy || p.v < 20) return;
    for (const v of this.list) {
      if (v.passed) continue;
      if (v.s > p.s - 0.5) continue;
      v.passed = true;
      const relSpeed = v.dir < 0 ? p.v + v.v : p.v - v.v;
      if (relSpeed < 4.5 || v.hitCooldown > 0) continue;
      const dd = v.d - p.d;
      const absDd = Math.abs(dd);
      if (absDd > LANE * 1.95) continue;
      this.onPassBy({
        side: dd < 0 ? -1 : 1,
        relSpeed,
        distance: absDd,
      });
    }
  }

  private _pullPlan: PullOverPlan = { targetD: 0, frontGap: Infinity, frontSpeed: 0, shoulderBlocked: false };

  /**
   * Планировщик безопасного съезда на правую обочину (ДПС / разряд батареи):
   * проверяет машины впереди, справа и стоящие на обочине, чтобы не ехать сквозь трафик.
   */
  safePullOverPlan(p: PlayerState, rightShoulderX: number): PullOverPlan {
    const out = this._pullPlan;
    let maxSafeD = rightShoulderX;
    let frontGap = Infinity;
    let frontSpeed = p.v;
    let shoulderBlocked = false;

    const halfW = p.width * 0.5;
    const halfL = p.length * 0.5;

    for (const v of this.list) {
      const ds = v.s - p.s;
      const minLatSep = v.width * 0.5 + halfW + 0.55;
      const minLonSep = v.length * 0.5 + halfL;

      // 1) Машина впереди в нашем текущем поперечном коридоре
      if (ds > 0 && Math.abs(v.d - p.d) < minLatSep) {
        const gap = ds - minLonSep;
        if (gap < frontGap) {
          frontGap = gap;
          frontSpeed = v.dir < 0 ? -v.v : v.v;
        }
      }

      // 2) Стоящая на правой обочине машина на аварийке
      if (v.hazard && v.d > 0) {
        const lookAhead = Math.max(42, p.v * 2.4);
        if (ds > -(minLonSep + 4.5) && ds < lookAhead) {
          shoulderBlocked = true;
          const leftClear = v.d - (v.width * 0.5 + halfW + 0.75);
          if (leftClear < maxSafeD) maxSafeD = leftClear;
        }
        continue;
      }

      // 3) Попутные машины справа на пути к обочине (текущая и прогнозная позиция через 0.85 с)
      if (v.dir > 0 && v.d > p.d + 0.35 && v.d <= rightShoulderX + 1.2) {
        const predDs = (v.s + v.v * 0.85) - (p.s + p.v * 0.85);
        const lo = Math.min(ds, predDs);
        const hi = Math.max(ds, predDs);
        const blockedLon = hi > -(minLonSep + 3.2) && lo < (minLonSep + 6.5);
        if (blockedLon) {
          const leftClear = v.d - (v.width * 0.5 + halfW + 0.65);
          if (leftClear < maxSafeD) maxSafeD = leftClear;
        }
      }
    }

    out.targetD = clamp(maxSafeD, Math.min(p.d, rightShoulderX), rightShoulderX);
    out.frontGap = frontGap;
    out.frontSpeed = frontSpeed;
    out.shoulderBlocked = shoulderBlocked;
    return out;
  }

  private _leadCur = { gap: Infinity, v: 0 };
  private _leadTmp = { gap: Infinity, v: 0 };

  /** Ближайший впереди в полосе с центром x (м): дистанция (между бамперами) и скорость. */
  private leaderX(v: Vehicle, x: number, p: PlayerState, out: { gap: number; v: number }) {
    let gap = Infinity, lv = 0;
    const dir = v.dir;
    for (const o of this.list) {
      if (o === v || o.hazard || o.dir !== dir) continue;
      const ds = (o.s - v.s) * dir;
      if (ds <= 0 || !o.occupiesX(x)) continue;
      const g = ds - (o.length + v.length) / 2;
      if (g < gap) { gap = g; lv = o.v; }
    }
    if (dir > 0 && this._policeBlocker.active && this._policeBlocker.s > v.s) {
      if (Math.abs(this._policeBlocker.d - x) < LANE * 0.65) {
        const g = this._policeBlocker.s - v.s - (this._policeBlocker.length + v.length) / 2;
        if (g < gap) { gap = g; lv = this._policeBlocker.v; }
      }
    }
    if (dir > 0 && p.s > v.s) {
      const inPlayerLane = (p.mergeX !== undefined && Math.abs(p.mergeX - x) < 1.2) || Math.abs(p.d - x) < LANE * 0.6;
      const inPullOverCorridor = Boolean(p.pullingOver) && p.pullOverTargetX !== undefined
        && x >= Math.min(p.d, p.pullOverTargetX) - 1.35 && x <= Math.max(p.d, p.pullOverTargetX) + 1.35;
      if (inPlayerLane || inPullOverCorridor) {
        const g = p.s - v.s - (p.length + v.length) / 2;
        if (g < gap) { gap = g; lv = p.v; }
      }
    }
    out.gap = gap;
    out.v = lv;
    return out;
  }

  private idmAccel(v: number, v0: number, aMax: number, invTwoSqrtAB: number, s0: number, T: number, gap: number, lv: number) {
    const dvl = v - lv;
    const sStar = s0 + Math.max(0, v * T + v * dvl * invTwoSqrtAB);
    const ratio = v / v0;
    const r2 = ratio * ratio;
    const free = 1 - r2 * r2;
    let inter = 0;
    if (gap !== Infinity) {
      const q = sStar / (gap > 0.5 ? gap : 0.5);
      inter = q * q;
    }
    return aMax * (free - inter);
  }

  /** Движение встречного транспорта (-s), адаптация к сужению/расширению, уход по левому рукаву и мигание дальним светом. */
  private driveOncoming(v: Vehicle, dt: number, p: PlayerState) {
    const ramp = this.path.leftRampAt(v.s);
    if (ramp.active && ramp.width > 0.25 && ramp.joinT < 0.96) {
      // Встречный поток физически уходит влево по изогнутому рукаву примыкания 3 -> 2+2!
      const laneFrac = v.laneX < -3.5 ? 0.28 : 0.72;
      v.targetX = ramp.oOuter + ramp.width * laneFrac;
    } else {
      const curMode = this.path.layoutAt(v.s).mode;
      const aheadMode = this.path.layoutAt(Math.max(0, v.s - 140)).mode;
      const spec = ROAD_LAYOUTS[aheadMode !== 'oneway3' && aheadMode !== curMode ? aheadMode : curMode];
      if (spec.oncomingLanes.length > 0) {
        const near = nearestOf(spec.oncomingLanes, v.targetX);
        if (Math.abs(near - v.targetX) > 0.5) {
          v.targetX = near;
          v.laneX = near;
          v.lane = v.targetLane = Math.round(near / LANE);
        }
      }
    }
    const cur = this.leaderX(v, v.laneX, p, this._leadCur);
    // Если впереди на встречке уже стоит разбитая лоб-в-лоб машина — плавно тормозим до остановки перед ней
    let wreckGap = cur.gap;
    let wreckLv = cur.v;
    for (const o of this.list) {
      if (!o.wreckedHeadOn || o === v || o.s >= v.s) continue;
      if (Math.abs(o.d - v.d) < (o.width + v.width) * 0.5 + 0.9) {
        const g = (v.s - o.s) - (o.length + v.length) * 0.5;
        if (g < wreckGap) { wreckGap = g; wreckLv = 0; }
      }
    }
    const aMax = 1.4, bComf = 2.4;
    const a = clamp(this.idmAccel(v.v, v.v0, aMax, 1 / (2 * Math.sqrt(aMax * bComf)), 7, 1.3, wreckGap, wreckLv), -9, aMax);
    v.braking = a < -0.9;
    v.v = Math.max(wreckGap < 18 ? 0 : 8, v.v + a * dt);
    v.s -= v.v * dt;

    // Плавное удержание центра встречной полосы (и траектории изогнутого левого рукава)
    const w = ramp.active && ramp.width > 0.25 ? 2.8 : 1.6;
    const acc = w * w * (v.targetX - v.d) - 2 * w * v.dv;
    v.dv += acc * dt;
    v.d += v.dv * dt;
    v.roll = clamp(acc * 0.008, -0.05, 0.05);

    // Если игрок идёт навстречу в той же полосе — мигаем дальним светом (с 210 м) и сигналим из 3D-позиции встречки (со 145 м)!
    const dsAhead = v.s - p.s;
    const inSameLane = Math.abs(p.d - v.d) < 2.25;
    const headOnThreat = dsAhead > 22 && dsAhead < 210 && inSameLane;
    v.headFlashing = headOnThreat;
    if (dsAhead > 16 && dsAhead < 145 && inSameLane && !v.hornTriggered) {
      v.hornTriggered = true;
      const pos = v.vis.root.position;
      this.onOncomingWarn?.({
        vehicleId: v.id,
        isTruck: v.kind === 'truck' || v.kind === 'van' || v.kind === 'tow',
        x: pos.x,
        y: pos.y + 1.1,
        z: pos.z,
        vx: v.vx,
        vy: v.vy,
        vz: v.vz,
      });
    }
  }

  /** Модель следования IDM + решения о перестроении попутного трафика. */
  private drive(v: Vehicle, dt: number, p: PlayerState) {
    const curMode = this.path.layoutAt(v.s).mode;
    const fwdLanes = ROAD_LAYOUTS[curMode].forwardLanes;
    const aheadMode = this.path.layoutAt(v.s + 220).mode;
    const aheadFwd = ROAD_LAYOUTS[aheadMode].forwardLanes;
    const approachingShift = aheadMode !== curMode;
    let yieldForTransition = false;
    // За 220 м до перехода (3 -> 2+2 или 2+2 -> 1+1) попутные машины заранее включают поворотник и перестраиваются ТОЛЬКО в свободное окно!
    if (approachingShift) {
      const minAllowed = aheadFwd[0] - 0.5;
      const maxAllowed = aheadFwd[aheadFwd.length - 1] + 0.5;
      if (v.targetX < minAllowed || v.targetX > maxAllowed) {
        const dest = v.targetX < minAllowed
          ? nearestOf(aheadFwd, Math.max(v.targetX, aheadFwd[0]))
          : nearestOf(aheadFwd, aheadFwd[aheadFwd.length - 1]);
        v.blinker = dest > v.d ? 1 : -1;
        v.blinkT = Math.max(v.blinkT, 0.8);
        v.cutInPending = false;
        v.cutInActive = false;
        if (this.laneFreeX(dest, v.s, 18, 14, p, v, 1)) {
          v.targetX = dest;
          v.targetLane = Math.round(dest / LANE);
          v.cooldown = 6;
        } else {
          // Соседняя полоса занята (игроком или другой машиной) — уступаем и притормаживаем вместо впечатывания сбоку
          yieldForTransition = true;
        }
      }
    }
    // После границы перехода корректируем полосу, но никогда не наскакиваем прямо на игрока сбоку
    const validTarget = nearestOf(fwdLanes, v.targetX);
    if (!approachingShift && Math.abs(validTarget - v.targetX) > 0.5) {
      const playerBeside = Math.abs(p.s - v.s) < (v.length + p.length) * 0.5 + 4.5 && Math.abs(p.d - validTarget) < 2.25;
      if (playerBeside) {
        yieldForTransition = true;
        v.blinker = validTarget > v.d ? 1 : -1;
        v.cutInPending = false;
        v.cutInActive = false;
      } else {
        v.targetX = validTarget;
        v.laneX = validTarget;
        v.lane = v.targetLane = Math.round(validTarget / LANE);
        v.blinker = 0;
        v.cutInPending = false;
        v.cutInActive = false;
      }
    }

    const truck = v.kind === 'truck' || v.kind === 'tow';
    const long = truck || v.kind === 'limo';
    const aMax = truck ? 0.9 : 1.6, bComf = truck ? 1.8 : 2.6;
    const invTwoSqrtAB = 1 / (2 * Math.sqrt(aMax * bComf));
    const s0 = long ? 9 : 6, T = long ? 1.8 : 1.3;
    const cur = this.leaderX(v, v.laneX, p, this._leadCur);
    let a = this.idmAccel(v.v, v.v0, aMax, invTwoSqrtAB, s0, T, cur.gap, cur.v);
    if (yieldForTransition && a > -2.8) a = -2.8;
    if (Math.abs(v.targetX - v.laneX) > 0.1) {
      const target = this.leaderX(v, v.targetX, p, this._leadTmp);
      const aTarget = this.idmAccel(v.v, v.v0, aMax, invTwoSqrtAB, s0, T, target.gap, target.v);
      if (aTarget < a) a = aTarget;
    }
    // не перекрывать последнюю свободную попутную полосу «стеной» машин с близкой скоростью (быстрым не мешаем обгонять!)
    if (fwdLanes.length >= 2) {
      let busy = 0;
      for (let li = 0; li < fwdLanes.length; li++) {
        const lx = fwdLanes[li];
        if (Math.abs(lx - v.laneX) < 1.1) continue;
        for (const o of this.list) {
          if (
            o !== v && !o.hazard && o.dir > 0 && o.occupiesX(lx)
            && o.s > v.s - 3 && o.s < v.s + (o.length + v.length) * 0.5 + 6
            && Math.abs(o.v - v.v) < 3.5
          ) {
            busy++;
            break;
          }
        }
      }
      if (busy >= fwdLanes.length - 1 && a > -1.8) a = -1.8;
    }
    a = clamp(a, -8, aMax);
    v.braking = a < -0.9;
    v.v = Math.max(0, v.v + a * dt);
    v.s += v.v * dt;

    // перестроение между попутными полосами
    if (v.cutInHoldT > 0) {
      v.cutInHoldT = Math.max(0, v.cutInHoldT - dt);
      if (v.cutInHoldT === 0 && Math.abs(v.targetX - v.laneX) < 0.1) v.cutInActive = false;
    }
    v.cooldown -= dt;
    const curIdx = fwdLanes.findIndex((lx) => Math.abs(lx - v.laneX) < 1.1);
    if (v.blinker !== 0) {
      v.blinkT += dt;
      const waitBlink = v.cutInPending ? 0.65 : 1.3;
      if (Math.abs(v.targetX - v.laneX) < 0.1 && v.blinkT > waitBlink) {
        const nextIdx = curIdx + v.blinker;
        if (nextIdx >= 0 && nextIdx < fwdLanes.length) {
          const toX = fwdLanes[nextIdx];
          if (v.cutInPending) {
            v.cutInPending = false;
            let npcClear = true;
            for (const o of this.list) {
              if (o === v || o.hazard || o.dir < 0 || !o.occupiesX(toX)) continue;
              if (Math.abs(o.s - v.s) < 20) { npcClear = false; break; }
            }
            if (npcClear && !this.wouldBlockAllX(toX, v.s, 26, fwdLanes, v)) {
              v.targetX = toX;
              v.targetLane = Math.round(toX / LANE);
              v.cutInActive = true;
              v.cutInHoldT = 0.75;
            } else {
              v.blinker = 0;
              v.cooldown = 5;
            }
          } else if (this.laneFreeX(toX, v.s, 25, 22, p, v, 1) && !this.wouldBlockAllX(toX, v.s, 30, fwdLanes, v)) {
            v.targetX = toX;
            v.targetLane = Math.round(toX / LANE);
          } else {
            v.blinker = 0;
            v.cooldown = 4;
          }
        } else {
          v.blinker = 0;
          v.cutInPending = false;
          v.cooldown = 4;
        }
      }
      if (Math.abs(v.targetX - v.laneX) > 0.1 && Math.abs(v.d - v.targetX) < 0.25) {
        v.laneX = v.targetX;
        v.lane = v.targetLane = Math.round(v.laneX / LANE);
        v.blinker = 0;
        if (v.cutInActive) v.cutInHoldT = 0.65;
        v.cooldown = 6 + this.rnd() * 8;
      }
    } else if (v.cooldown <= 0 && fwdLanes.length >= 2 && curIdx >= 0) {
      v.cooldown = 1.5;
      const slowAhead = cur.gap < 78 && cur.v < v.v0 - 1.8;
      let opt0 = -1, opt1 = -1;
      if (slowAhead) { opt0 = curIdx - 1; opt1 = curIdx + 1; }
      else if (this.rnd() < Math.min(0.6, 0.25 + 0.06 * (Math.max(1, this.yearNo) - 1))) opt0 = curIdx + 1;
      for (let oi = 0; oi < 2; oi++) {
        const toIdx = oi === 0 ? opt0 : opt1;
        if (toIdx < 0 || toIdx >= fwdLanes.length) continue;
        if ((truck && toIdx === 0 && fwdLanes.length >= 3) || v.kind === 'tiller') continue;
        const toX = fwdLanes[toIdx];
        // Если игрок съезжает на обочину рядом, не лезем ему вправо в коридор съезда
        if (p.pullingOver && p.pullOverTargetX !== undefined && toIdx > curIdx && Math.abs(v.s - p.s) < 65 && toX >= p.d - 1.0) continue;
        if (approachingShift && (toX < aheadFwd[0] - 0.5 || toX > aheadFwd[aheadFwd.length - 1] + 0.5)) continue;
        const lead = this.leaderX(v, toX, p, this._leadTmp);
        if (slowAhead && lead.gap < cur.gap + 15) continue;
        if (!this.laneFreeX(toX, v.s, 30, 28, p, v, 1) || this.wouldBlockAllX(toX, v.s, 30, fwdLanes, v)) continue;
        v.blinker = Math.sign(toIdx - curIdx);
        v.blinkT = 0;
        break;
      }
    }
    // плавное смещение к полосе (перестроение ~3 c у легковых, ~4.5 c у грузовиков)
    const w = long ? 1.0 : 1.4;
    const acc = w * w * (v.targetX - v.d) - 2 * w * v.dv;
    v.dv += acc * dt;
    v.d += v.dv * dt;
    v.roll = clamp(-acc * (truck ? 0.012 : 0.008), -0.05, 0.05);
  }

  private _m = new THREE.Matrix4();
  private _x = new THREE.Vector3();
  private _f = new THREE.Vector3();

  private place(v: Vehicle, dt: number, time: number) {
    const f = this.path.frame(v.s, this.frame);
    const half = this.path.halfWidthAt(v.s);
    const crown = 0.07 * (1 - Math.min(1, (v.d / half) ** 2));
    const root = v.vis.root;
    root.position.copy(f.pos).addScaledVector(f.right, v.d).addScaledVector(f.up, crown);
    const worldSpeed = v.hazard ? 0 : v.v * v.dir;
    v.vx = f.fwd.x * worldSpeed;
    v.vy = f.fwd.y * worldSpeed;
    v.vz = f.fwd.z * worldSpeed;
    const yaw = v.wreckedHeadOn ? v.wreckYaw : Math.atan2(v.dv, Math.max(v.v, 3));
    if (v.dir < 0) {
      this._f.copy(f.fwd).negate().applyAxisAngle(f.up, yaw);
    } else {
      this._f.copy(f.fwd).applyAxisAngle(f.up, -yaw);
    }
    this._x.crossVectors(f.up, this._f).normalize();
    this._m.makeBasis(this._x, f.up, this._f);
    root.quaternion.setFromRotationMatrix(this._m);
    v.vis.body.rotation.z = v.roll;
    v.vis.body.rotation.x = v.wreckedHeadOn ? v.wreckPitch : (v.braking ? 0.008 : 0);
    v.spin += (v.v * dt) / v.vis.template.wheelR;
    for (const a of v.vis.axles) a.rotation.x = v.spin;
    const assets = this.assets;
    v.vis.tail.material = v.braking ? assets.tailOn : assets.tailOff;
    if (v.vis.head || v.vis.headGlow) {
      if (v.wreckedHeadOn) {
        // Разбитые фары встречной машины слабо мерцают и гаснут после удара
        const flicker = v.wreckT < 0.7 && Math.floor(time * 24) % 3 === 0;
        if (v.vis.head) v.vis.head.material = flicker ? assets.headOncoming : assets.mats.head;
        assets.setHeadGlow(v.vis.headGlow, flicker, false);
      } else if (v.dir < 0 && !v.hazard) {
        const flashOn = v.headFlashing && Math.floor(time * 8) % 2 === 0;
        if (v.vis.head) v.vis.head.material = flashOn ? assets.headFlash : assets.headOncoming;
        assets.setHeadGlow(v.vis.headGlow, true, flashOn);
      } else {
        if (v.vis.head) v.vis.head.material = assets.mats.head;
        assets.setHeadGlow(v.vis.headGlow, false, false);
      }
    }
    if (v.hazard || v.wreckedHeadOn) {
      const hazOn = Math.floor(time * (v.wreckedHeadOn ? 3.8 : 2.4)) % 2 === 0;
      v.vis.blinkL.material = hazOn ? assets.blinkOn : assets.blinkOff;
      v.vis.blinkR.material = hazOn ? assets.blinkOn : assets.blinkOff;
      if (v.hazardTriangle) {
        const tf = this.path.frame(Math.max(0, v.s - 14 * v.dir), this.auxFrame);
        const tCrown = 0.07 * (1 - Math.min(1, (v.d / half) ** 2));
        v.hazardTriangle.position.copy(tf.pos).addScaledVector(tf.right, v.d).addScaledVector(tf.up, tCrown);
        this._f.copy(tf.fwd);
        if (v.dir < 0) this._f.negate();
        this._x.crossVectors(tf.up, this._f).normalize();
        this._m.makeBasis(this._x, tf.up, this._f);
        v.hazardTriangle.quaternion.setFromRotationMatrix(this._m);
      }
    } else {
      const on = v.blinker !== 0 && Math.floor(time * 3) % 2 === 0;
      v.vis.blinkL.material = on && v.blinker < 0 ? assets.blinkOn : assets.blinkOff;
      v.vis.blinkR.material = on && v.blinker > 0 ? assets.blinkOn : assets.blinkOff;
    }
  }

  /** Столкновения игрока с трафиком в координатах дороги (s, d). */
  private collide(p: PlayerState) {
    this.overlapping = false;
    for (const v of this.list) {
      const ds = v.s - p.s, dd = v.d - p.d;
      const ox = (v.length + p.length) / 2 - Math.abs(ds);
      const oy = (v.width + p.width) / 2 - 0.12 - Math.abs(dd);
      if (ox <= 0 || oy <= 0) continue;
      this.overlapping = true;
      // Кузов, с которым уже столкнулись, продолжает расталкивать, но урон повторно не наносит.
      if (v.hitCooldown > 0) continue;
      const side = oy < ox * 0.6;
      const sideSign = dd < 0 ? -1 : 1;
      if (v.kind === 'moto') {
        this.knockOff(v, p);
        this.onCrash?.({ severity: 0.2, side, knockedMoto: true, sideSign, fault: 'player' });
        continue;
      }
      if (v.dir < 0) {
        // Лобовое столкновение со встречной машиной: жёсткая остановка «лоб в лоб» без отпрыгивания!
        v.hitCooldown = 5.0;
        v.wreckedHeadOn = true;
        v.wreckT = 0;
        const impactSpeed = p.v + v.v;
        // Разводим перекрытие ровно до касания бамперов и фиксируем обе машины нос к носу (0 прохода сквозь кузов!)
        const contactGap = (v.length + p.length) * 0.5 + 0.04;
        if (ds >= 0) v.s = p.s + contactGap;
        else v.s = p.s - contactGap;
        v.v = 0;
        v.dv = 0;
        v.wreckYaw = (dd >= 0 ? 1 : -1) * 0.14;
        v.wreckPitch = -0.055;
        const contactS = p.s + (ds >= 0 ? p.length * 0.5 : -p.length * 0.5);
        const contactD = (p.d + v.d) * 0.5;
        this.place(v, 0, 0);
        this.onCrash?.({ severity: 1, side: false, sideSign, fault: 'player', headOn: true, contactS, contactD, impactSpeed });
        continue;
      }
      const npcAtFault = !v.hazard && v.cutInActive && p.holdingLane !== false;
      const severity = side ? 0.35 : clamp(Math.abs(p.v - v.v) / 15, 0.25, 1);
      v.hitCooldown = 1.1;
      if (npcAtFault) {
        // Виновник-НПС после касания уходит обратно в соседнюю попутную полосу
        v.cutInActive = false;
        v.cutInHoldT = 0;
        const fwdLanes = ROAD_LAYOUTS[this.path.layoutAt(v.s).mode].forwardLanes;
        const alt = fwdLanes.find((lx) => Math.abs(lx - p.d) > 2.2);
        if (alt !== undefined) {
          v.targetX = alt;
          v.targetLane = Math.round(alt / LANE);
        }
      }
      // удар передаёт немного скорости движущейся машине трафика
      if (!v.hazard && !side && ds > 0) v.v = Math.min(v.v0 + 3, v.v + (p.v - v.v) * 0.35);
      this.onCrash?.({ severity, side, sideSign, fault: npcAtFault ? 'npc' : 'player' });
    }
  }

  /** Сбить мотоцикл: снять с потока и отправить в полёт с кувырком прочь от трассы. */
  private knockOff(v: Vehicle, p: PlayerState) {
    this.list.splice(this.list.indexOf(v), 1);
    const away = Math.abs(v.d - p.d) > 0.3 ? Math.sign(v.d - p.d) : v.d >= 0 ? 1 : -1;   // в сторону ближайшей обочины
    const push = Math.max(6, Math.abs(p.v - v.v));
    const r = () => this.rnd() - 0.5;
    this.flying.push({
      v, s: v.s, d: v.d, h: 0,
      // вперёд — быстрее машины игрока (летит перед капотом, его видно), вбок — ровно за обочину
      vs: p.v + 3 + push * 0.3, vd: away * (ROAD.half + 3 + this.rnd() * 4 - away * v.d) / 1.7, vh: 6 + this.rnd() * 1.5,
      t: 0, rot: new THREE.Euler(0, 0, v.roll, 'YXZ'),
      w: new THREE.Vector3(r() * 9 - 3, r() * 6, away * (5 + this.rnd() * 5)),
    });
  }

  private _q = new THREE.Quaternion();
  private updateFlying(dt: number, p: PlayerState) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      f.vh -= 9.81 * dt;
      f.s += f.vs * dt; f.d += f.vd * dt; f.h += f.vh * dt;
      if (f.h <= 0) {                                  // удар о землю: отскок и трение, кувырок затухает
        f.h = 0;
        if (f.vh < -2) { f.vh *= -0.32; f.w.multiplyScalar(0.55); } else { f.vh = 0; f.w.multiplyScalar(Math.max(0, 1 - dt * 5)); }
        const k = Math.max(0, 1 - dt * 2.5);
        f.vs *= k; f.vd *= k;
      }
      f.rot.x += f.w.x * dt; f.rot.y += f.w.y * dt; f.rot.z += f.w.z * dt;
      const fr = this.path.frame(f.s, this.frame);
      const root = f.v.vis.root;
      root.position.copy(fr.pos).addScaledVector(fr.right, f.d).addScaledVector(fr.up, f.h);
      this._x.crossVectors(fr.up, fr.fwd).normalize();
      this._m.makeBasis(this._x, fr.up, fr.fwd);
      root.quaternion.setFromRotationMatrix(this._m).multiply(this._q.setFromEuler(f.rot));
      f.v.vis.body.rotation.set(0, 0, 0);
      f.v.vis.blinkL.material = f.v.vis.blinkR.material = this.assets.blinkOff;
      if (f.t > 9 || f.s < p.s - DESPAWN_BEHIND) { this.release(f.v); this.flying.splice(i, 1); }
    }
  }

  /**
   * Заполняет до maxCount ближайших движущихся машин трафика для 3D-аудио (zero-alloc!).
   */
  collectSpatialAudio(camX: number, camY: number, camZ: number, out: SpatialTrafficSlot[], maxCount: number): number {
    let count = 0;
    const maxDistSq = 112 * 112;
    for (let i = 0; i < this.list.length; i++) {
      const v = this.list[i];
      if (v.hazard || v.v < 1.0) continue;
      const p = v.vis.root.position;
      const dx = p.x - camX;
      const dy = p.y - camY;
      const dz = p.z - camZ;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxDistSq) continue;

      let insertIdx = count;
      if (count === maxCount) {
        if (distSq >= out[maxCount - 1].distSq) continue;
        insertIdx = maxCount - 1;
      } else {
        count++;
      }
      while (insertIdx > 0 && distSq < out[insertIdx - 1].distSq) {
        const dst = out[insertIdx];
        const src = out[insertIdx - 1];
        dst.id = src.id; dst.kind = src.kind;
        dst.x = src.x; dst.y = src.y; dst.z = src.z;
        dst.vx = src.vx; dst.vy = src.vy; dst.vz = src.vz;
        dst.speed = src.speed; dst.distSq = src.distSq;
        insertIdx--;
      }
      const slot = out[insertIdx];
      slot.id = v.id;
      slot.kind = (v.kind === 'truck' || v.kind === 'tow' || v.kind === 'van' || v.kind === 'limo')
        ? 'truck'
        : (v.kind === 'moto' || v.kind === 'tiller')
          ? 'moto'
          : 'car' as TrafficAudioClass;
      slot.x = p.x; slot.y = p.y + 1.0; slot.z = p.z;
      slot.vx = v.vx; slot.vy = v.vy; slot.vz = v.vz;
      slot.speed = v.v;
      slot.distSq = distSq;
    }
    return count;
  }

  /** Возвращает текущие мировые координаты и скорость конкретной машины по ID (для трекинга 3D-гудка). */
  findVehicleKinematics(
    vehicleId: number,
    outPos: { x: number; y: number; z: number },
    outVel: { x: number; y: number; z: number },
  ): boolean {
    for (let i = 0; i < this.list.length; i++) {
      const v = this.list[i];
      if (v.id !== vehicleId) continue;
      const p = v.vis.root.position;
      outPos.x = p.x; outPos.y = p.y + 1.1; outPos.z = p.z;
      outVel.x = v.vx; outVel.y = v.vy; outVel.z = v.vz;
      return true;
    }
    return false;
  }

  /** Свободная поперечная координата для обгона патрулём при задержании (0 касаний игрока, трафика и отбойника). */
  pickClearOvertakeX(p: PlayerState): number {
    const layout = this.path.layoutAt(p.s);
    const maxEdge = layout.halfWidth - 1.1;
    const minLatFromPlayer = p.width * 0.5 + 0.95 + 1.05; // >= ~3.0 м между центрами машин
    const candidates = [
      p.d - 3.5,
      p.d + 3.5,
      ...ROAD_LAYOUTS[layout.mode].allLanes,
      layout.shoulderOffset,
      -layout.shoulderOffset,
    ];
    let bestX = p.d >= 0 ? Math.max(-maxEdge, p.d - 3.5) : Math.min(maxEdge, p.d + 3.5);
    let bestScore = -1e9;
    for (const cx of candidates) {
      if (Math.abs(cx) > maxEdge) continue;
      if (Math.abs(cx - p.d) < minLatFromPlayer) continue;
      let score = -Math.abs(cx - p.d) * 0.2;
      // Предпочитаем попутную сторону дороги
      if (layout.mode !== 'oneway3' && cx < 0) score -= 4;
      for (const v of this.list) {
        if (v.s < p.s - 24 || v.s > p.s + 60) continue;
        if (Math.abs(v.d - cx) < v.width * 0.5 + 1.45) score -= 100;
      }
      if (score > bestScore) {
        bestScore = score;
        bestX = cx;
      }
    }
    return bestX;
  }

  /** Свободна ли полоса x около позиции (s, x) от машин трафика (для бесколлизионной траектории патруля). */
  isSpotClear(s: number, x: number, halfL = 4.5, halfW = 1.25): boolean {
    for (const v of this.list) {
      if (Math.abs(v.s - s) < v.length * 0.5 + halfL && Math.abs(v.d - x) < v.width * 0.5 + halfW) {
        return false;
      }
    }
    return true;
  }

  /** Выталкивает мешающий попутный трафик из короткого коридора остановки патруля (плавное торможение/перестроение). */
  clearCorridorForPoliceStop(stopS: number, stopD: number) {
    for (const v of this.list) {
      if (v.hazard || v.wreckedHeadOn || v.dir < 0) continue;
      const ds = v.s - stopS;
      if (ds > -32 && ds < 45 && Math.abs(v.d - stopD) < 3.1) {
        if (ds >= 0) {
          // Машина впереди — уезжает быстрее вперёд из зоны остановки
          v.v = Math.max(v.v, 28);
        } else {
          // Машина сзади — притормаживает и перестраивается в соседний ряд
          v.v = Math.min(v.v, 6);
          const fwd = ROAD_LAYOUTS[this.path.layoutAt(v.s).mode].forwardLanes;
          const alt = fwd.find((lx) => Math.abs(lx - stopD) > 2.5);
          if (alt !== undefined) {
            v.targetX = alt;
            v.laneX = alt;
          }
        }
      }
    }
  }

  /** Расталкивание после удара: возвращает поправку для игрока. */
  resolve(p: PlayerState): { ds: number; v: number | null; lane: number | null; pushToX?: number; headOnLock?: boolean } {
    for (const v of this.list) {
      const ds = v.s - p.s, dd = v.d - p.d;
      const ox = (v.length + p.length) / 2 - Math.abs(ds);
      const oy = (v.width + p.width) / 2 - 0.12 - Math.abs(dd);
      if (ox <= 0 || oy <= 0) continue;
      const layout = this.path.layoutAt(p.s);
      const spec = ROAD_LAYOUTS[layout.mode];
      if (v.dir < 0 || v.wreckedHeadOn) {
        // Лобовое столкновение «лоб в лоб»: НЕ отпрыгиваем вбок, остаёмся бампер-к-бамперу и гасим скорость!
        return { ds: ds >= 0 ? -ox - 0.08 : ox + 0.08, v: Math.min(p.v * 0.18, 4.5), lane: null, headOnLock: true };
      }
      if (v.hazard) {
        // Удар о стоящую на обочине машину — жёстко отбрасывает на ближайшую проезжую полосу
        const nearX = v.d >= 0 ? spec.forwardLanes[spec.forwardLanes.length - 1] : spec.allLanes[0];
        return { ds: ds > 0 ? -ox - 0.3 : ox + 0.3, v: Math.max(8, p.v * 0.45), lane: layout.mode === 'oneway3' ? (v.d >= 0 ? 1 : -1) : null, pushToX: nearX };
      }
      if (oy < ox * 0.6) {
        if (layout.mode === 'oneway3') {
          const back = Math.round(p.d / LANE) - Math.sign(dd);
          return { ds: 0, v: p.v * 0.85, lane: clamp(back, -1, 1) };
        }
        const pushX = nearestOf(spec.allLanes, p.d - Math.sign(dd || 1) * LANE);
        return { ds: 0, v: p.v * 0.85, lane: null, pushToX: pushX };
      }
      if (ds > 0) return { ds: -ox - 0.3, v: Math.max(0, v.v - 3), lane: null };
      return { ds: ox + 0.3, v: v.v + 2, lane: null };
    }
    return { ds: 0, v: null, lane: null };
  }
}
