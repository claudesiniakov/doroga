import * as THREE from 'three';
import { RoadPath, RoadFrame } from './road';
import { ROAD } from './textures';
import { TrafficAssets, TrafficKind, TrafficVisual } from './traffic-models';
import { clamp, mulberry32 } from './noise';

type SeasonalKind = 'moto' | 'tiller';
type RoadTrafficKind = TrafficKind | SeasonalKind;

const LANE = ROAD.laneWidth;
const SPAWN_MIN = 520, SPAWN_MAX = 820;   // впереди, за пределами чёткой видимости
const DESPAWN_BEHIND = 160, DESPAWN_AHEAD = 1100;

export interface PlayerState {
  s: number; v: number; d: number; lane: number; length: number; width: number;
  mergeLane?: number;
}

class Vehicle {
  s = 0; v = 0; v0 = 0;
  lane = 0; d = 0; dv = 0;
  targetLane = 0;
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
  constructor(readonly kind: RoadTrafficKind, readonly vis: TrafficVisual<RoadTrafficKind>) {}
  setShadows(on: boolean) {
    if (this.shadowsOn === on) return;
    this.shadowsOn = on;
    for (const m of this.vis.shadowCasters) m.castShadow = on;
  }
  get length() { return this.vis.template.length; }
  get width() { return this.vis.template.width; }
  /** Полосы, которые машина занимает сейчас (во время перестроения — две). */
  occupies(l: number) {
    return this.lane === l || this.targetLane === l || Math.abs(this.d - l * LANE) < LANE * 0.75;
  }
}

export interface CrashEvent { severity: number; side: boolean; knockedMoto?: true; sideSign?: number; }
export interface PassByEvent { side: -1 | 1; relSpeed: number; nearMiss: boolean; distance: number; }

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
  private spawnTimer = 0;
  /** В этом кадре игрок задевает хотя бы одну машину — нужно расталкивание. */
  overlapping = false;
  onCrash?: (e: CrashEvent) => void;
  onPassBy?: (e: PassByEvent) => void;

  constructor(private path: RoadPath, readonly assets: TrafficAssets) {
    this.group.name = 'traffic';
    this.frame = path.frame(0);
  }

  get count() { return this.list.length; }
  /** Для проверок: машины трафика (только чтение). */
  get vehicles(): readonly { s: number; d: number; v: number; lane: number; length: number; width: number; kind: RoadTrafficKind }[] { return this.list; }

  clear() {
    for (const v of this.list) this.release(v);
    this.list = [];
    for (const moto of this.flying) this.release(moto.v);
    this.flying.length = 0;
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
    v.vis.root.removeFromParent();
    this.pool[v.kind].push(v.vis);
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

  /** Для снимков: поставить машину в конкретное место. */
  debugPlace(kind: TrafficKind, s: number, lane: number, kmh: number) {
    const v = new Vehicle(kind, this.acquire(kind));
    v.s = s; v.lane = v.targetLane = lane; v.d = lane * LANE;
    v.v0 = v.v = kmh / 3.6;
    v.cooldown = 999;
    this.list.push(v);
    this.place(v, 0, 0);
  }

  canMerge(p: PlayerState, lane: number) {
    for (const vehicle of this.list) {
      const indicating = vehicle.blinker !== 0 && vehicle.lane + vehicle.blinker === lane;
      if (!vehicle.occupies(lane) && !indicating) continue;
      const ds = vehicle.s - p.s;
      const gap = Math.abs(ds) - (vehicle.length + p.length) / 2;
      const closingSpeed = ds >= 0 ? p.v - vehicle.v : vehicle.v - p.v;
      if (gap < 12 + Math.max(0, closingSpeed) * 2.5) return false;
    }
    return true;
  }

  private laneFree(lane: number, s: number, gapAhead: number, gapBehind: number, p: PlayerState, except?: Vehicle) {
    for (const o of this.list) {
      if (o === except || !o.occupies(lane)) continue;
      const ds = o.s - s;
      if (ds > -gapBehind && ds < gapAhead) return false;
    }
    if (p.mergeLane === lane || Math.abs(p.d - lane * LANE) < LANE * 0.6) {
      const ds = p.s - s;
      if (ds > -gapBehind && ds < gapAhead) return false;
    }
    return true;
  }

  /** Не допускаем «стены»: в окне ±win по s хотя бы одна полоса должна оставаться свободной. */
  private wouldBlockAll(lane: number, s: number, win: number, except?: Vehicle) {
    let mask = 1 << (lane + 1);
    for (const o of this.list) {
      if (o === except || Math.abs(o.s - s) > win) continue;
      mask |= (1 << (o.lane + 1)) | (1 << (o.targetLane + 1));
      if (mask === 7) return true;
    }
    return mask === 7;
  }

  private trySpawn(p: PlayerState, s: number) {
    const r = this.rnd();
    const ahead = s > p.s;
    const tow = ahead && r < 0.015 && !this.list.some((o) => o.kind === 'tow');
    const kind: RoadTrafficKind = this.seasonal && this.motoSeason && r >= 0.63 && r < 0.70 ? 'moto'
      : this.seasonal && this.summer && r >= 0.70 && r < 0.73 ? 'tiller'
      : tow ? 'tow' : r < 0.22 ? 'truck' : r < 0.36 ? 'van' : r >= 0.39 && r < 0.51 ? 'classic' : r >= 0.51 && r < 0.63 ? 'kedr' : 'sedan';
    // Крупные машины появляются в правой и средней полосах, легковые — по всей трассе.
    const truck = kind === 'truck' || tow;
    const lanes = kind === 'tiller' ? [1] : truck ? [1, 1, 0] : [-1, 0, 0, 1, 1];
    const lane = lanes[Math.floor(this.rnd() * lanes.length)];
    const gap = 45;
    if (!this.laneFree(lane, s, gap, gap, p)) return false;
    if (this.wouldBlockAll(lane, s, 40)) return false;
    const v = new Vehicle(kind, this.acquire(kind));
    v.s = s;
    v.lane = v.targetLane = lane;
    v.d = lane * LANE;
    // желаемая скорость: левее — быстрее; грузовики медленнее
    const base = kind === 'tiller' ? 28 : kind === 'moto' ? 97 + this.rnd() * 18 : truck ? (tow ? 65 : 72) + this.rnd() * 14
      : [102, 88, 76][lane + 1] + (this.rnd() - 0.5) * 18 - (kind === 'classic' ? 9 : kind === 'van' || kind === 'kedr' ? 5 : 0);
    v.v0 = v.v = base / 3.6;
    v.cooldown = 3 + this.rnd() * 5;
    v.passed = v.s <= p.s;
    this.list.push(v);
    this.place(v, 0, 0);
    return true;
  }

  update(dt: number, p: PlayerState, odo: number, time: number, playerCanCrash = true) {
    // выгрузка далёких
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      const seasonalVehicle = v.kind === 'moto' ? !this.motoSeason : v.kind === 'tiller' && !this.summer;
      const outOfSeason = seasonalVehicle && (v.s < p.s - 40 || v.s > p.s + 270);
      if (outOfSeason || v.s < p.s - DESPAWN_BEHIND || v.s > p.s + DESPAWN_AHEAD) { this.release(v); this.list.splice(i, 1); }
    }
    // появление новых впереди (и изредка сзади, если игрок медленный)
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.list.length < this.targetCount(odo)) {
      this.spawnTimer = 0.25;
      if (p.v < 19 && this.rnd() < 0.35) this.trySpawn(p, p.s - 140 - this.rnd() * 30);
      else this.trySpawn(p, p.s + SPAWN_MIN + this.rnd() * (SPAWN_MAX - SPAWN_MIN));
    }

    this.list.sort((a, b) => a.s - b.s);
    for (const v of this.list) { v.hitCooldown = Math.max(0, v.hitCooldown - dt); this.drive(v, dt, p); }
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

  /** Обгоны и опасные сближения (Near Miss) для звука пролёта и комбо-бонуса. */
  private detectPassBy(p: PlayerState) {
    if (!this.onPassBy || p.v < 24) return;
    for (const v of this.list) {
      if (v.passed) continue;
      if (v.s > p.s - 0.5) continue;
      v.passed = true;
      const relSpeed = p.v - v.v;
      if (relSpeed < 4.5 || v.hitCooldown > 0) continue;
      const dd = v.d - p.d;
      const absDd = Math.abs(dd);
      if (absDd > LANE * 1.95) continue;
      const gapLat = absDd - (v.width + p.width) * 0.5;
      const nearMiss = !this.overlapping && p.v >= 30 && relSpeed >= 6.5 && gapLat > 0.05 && gapLat <= 1.85;
      this.onPassBy({
        side: dd < 0 ? -1 : 1,
        relSpeed,
        nearMiss,
        distance: absDd,
      });
    }
  }

  private _leadCur = { gap: Infinity, v: 0 };
  private _leadTmp = { gap: Infinity, v: 0 };

  /** Ближайший впереди в полосе lane: дистанция (между бамперами) и скорость. */
  private leader(v: Vehicle, lane: number, p: PlayerState, out: { gap: number; v: number }) {
    let gap = Infinity, lv = 0;
    for (const o of this.list) {
      if (o === v || o.s <= v.s || !o.occupies(lane)) continue;
      const g = o.s - v.s - (o.length + v.length) / 2;
      if (g < gap) { gap = g; lv = o.v; }
    }
    if (p.s > v.s && (p.mergeLane === lane || Math.abs(p.d - lane * LANE) < LANE * 0.6)) {
      const g = p.s - v.s - (p.length + v.length) / 2;
      if (g < gap) { gap = g; lv = p.v; }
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

  /** Модель следования IDM + решения о перестроении. */
  private drive(v: Vehicle, dt: number, p: PlayerState) {
    const truck = v.kind === 'truck' || v.kind === 'tow';
    const long = truck || v.kind === 'limo';
    const aMax = truck ? 0.9 : 1.6, bComf = truck ? 1.8 : 2.6;
    const invTwoSqrtAB = 1 / (2 * Math.sqrt(aMax * bComf));
    const s0 = long ? 9 : 6, T = long ? 1.8 : 1.3;
    const cur = this.leader(v, v.lane, p, this._leadCur);
    let a = this.idmAccel(v.v, v.v0, aMax, invTwoSqrtAB, s0, T, cur.gap, cur.v);
    if (v.targetLane !== v.lane) {
      const target = this.leader(v, v.targetLane, p, this._leadTmp);
      const aTarget = this.idmAccel(v.v, v.v0, aMax, invTwoSqrtAB, s0, T, target.gap, target.v);
      if (aTarget < a) a = aTarget;
    }
    // не перекрывать последнюю свободную полосу: если обе соседние заняты рядом впереди — пропустить их
    {
      let busy = 0;
      for (let l = -1; l <= 1; l++) {
        if (l === v.lane) continue;
        for (const o of this.list) {
          if (o !== v && o.occupies(l) && o.s > v.s - 3 && o.s < v.s + (o.length + v.length) * 0.5 + 6) {
            busy++;
            break;
          }
        }
      }
      if (busy >= 2 && a > -1.8) a = -1.8;
    }
    a = clamp(a, -8, aMax);
    v.braking = a < -0.9;
    v.v = Math.max(0, v.v + a * dt);
    v.s += v.v * dt;

    // перестроение
    v.cooldown -= dt;
    if (v.blinker !== 0) {
      v.blinkT += dt;
      if (v.targetLane === v.lane && v.blinkT > 1.3) {
        const to = v.lane + v.blinker;
        // повторная проверка перед манёвром
        if (this.laneFree(to, v.s, 25, 22, p, v) && !this.wouldBlockAll(to, v.s, 30, v)) v.targetLane = to;
        else { v.blinker = 0; v.cooldown = 4; }
      }
      if (v.targetLane !== v.lane && Math.abs(v.d - v.targetLane * LANE) < 0.25) {
        v.lane = v.targetLane;
        v.blinker = 0;
        v.cooldown = 6 + this.rnd() * 8;
      }
    } else if (v.cooldown <= 0) {
      v.cooldown = 1.5;
      const slowAhead = cur.gap < 70 && cur.v < v.v0 - 2.5;
      let opt0 = 99, opt1 = 99;
      if (slowAhead) { opt0 = v.lane - 1; opt1 = v.lane + 1; }          // обгон
      else if (this.rnd() < Math.min(0.6, 0.25 + 0.06 * (Math.max(1, this.yearNo) - 1))) opt0 = v.lane + 1; // вернуться правее
      for (let oi = 0; oi < 2; oi++) {
        const to = oi === 0 ? opt0 : opt1;
        if (to < -1 || to > 1) continue;
        if ((truck && to < 0) || v.kind === 'tiller') continue;
        const lead = this.leader(v, to, p, this._leadTmp);
        if (slowAhead && lead.gap < cur.gap + 15) continue;
        if (!this.laneFree(to, v.s, 30, 28, p, v) || this.wouldBlockAll(to, v.s, 30, v)) continue;
        v.blinker = Math.sign(to - v.lane);
        v.blinkT = 0;
        break;
      }
    }
    // плавное смещение к полосе (перестроение ~3 c у легковых, ~4.5 c у грузовиков)
    const w = long ? 1.0 : 1.4;
    const target = v.targetLane * LANE;
    const acc = w * w * (target - v.d) - 2 * w * v.dv;
    v.dv += acc * dt;
    v.d += v.dv * dt;
    v.roll = clamp(-acc * (truck ? 0.012 : 0.008), -0.05, 0.05);
  }

  private _m = new THREE.Matrix4();
  private _x = new THREE.Vector3();
  private _f = new THREE.Vector3();

  private place(v: Vehicle, dt: number, time: number) {
    const f = this.path.frame(v.s, this.frame);
    const crown = 0.07 * (1 - Math.min(1, (v.d / ROAD.half) ** 2));
    const root = v.vis.root;
    root.position.copy(f.pos).addScaledVector(f.right, v.d).addScaledVector(f.up, crown);
    const yaw = Math.atan2(v.dv, Math.max(v.v, 3));
    this._f.copy(f.fwd).applyAxisAngle(f.up, -yaw);
    this._x.crossVectors(f.up, this._f).normalize();
    this._m.makeBasis(this._x, f.up, this._f);
    root.quaternion.setFromRotationMatrix(this._m);
    v.vis.body.rotation.z = v.roll;
    v.vis.body.rotation.x = v.braking ? 0.008 : 0;
    v.spin += (v.v * dt) / v.vis.template.wheelR;
    for (const a of v.vis.axles) a.rotation.x = v.spin;
    const assets = this.assets;
    v.vis.tail.material = v.braking ? assets.tailOn : assets.tailOff;
    const on = v.blinker !== 0 && Math.floor(time * 3) % 2 === 0;
    v.vis.blinkL.material = on && v.blinker < 0 ? assets.blinkOn : assets.blinkOff;
    v.vis.blinkR.material = on && v.blinker > 0 ? assets.blinkOn : assets.blinkOff;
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
        this.onCrash?.({ severity: 0.2, side, knockedMoto: true, sideSign });
        continue;
      }
      const severity = side ? 0.35 : clamp(Math.abs(p.v - v.v) / 15, 0.25, 1);
      v.hitCooldown = 1.1;
      // удар передаёт немного скорости машине трафика
      if (!side && ds > 0) v.v = Math.min(v.v0 + 3, v.v + (p.v - v.v) * 0.35);
      this.onCrash?.({ severity, side, sideSign });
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

  /** Расталкивание после удара: возвращает поправку для игрока. */
  resolve(p: PlayerState): { ds: number; v: number | null; lane: number | null } {
    for (const v of this.list) {
      const ds = v.s - p.s, dd = v.d - p.d;
      const ox = (v.length + p.length) / 2 - Math.abs(ds);
      const oy = (v.width + p.width) / 2 - 0.12 - Math.abs(dd);
      if (ox <= 0 || oy <= 0) continue;
      if (oy < ox * 0.6) {
        // боковой контакт — отбрасывает обратно в свою полосу
        const back = Math.round(p.d / LANE) - Math.sign(dd);
        return { ds: 0, v: p.v * 0.85, lane: clamp(back, -1, 1) };
      }
      if (ds > 0) return { ds: -ox - 0.3, v: Math.max(0, v.v - 3), lane: null };
      return { ds: ox + 0.3, v: v.v + 2, lane: null };
    }
    return { ds: 0, v: null, lane: null };
  }
}
