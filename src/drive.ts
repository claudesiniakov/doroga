import * as THREE from 'three';
import { disposeObject } from './dispose';
import { RoadWorld, RoadFrame, makeRoadMaterials, EXIT_W, Exit, ExitKind, type RoadTransition } from './road';
import { createSampledRoadLayout, ROAD_LAYOUTS, type SampledRoadLayout } from './road-layout';
import type { StaticRoadMode } from './year-rules';
import { ROAD, makeRoadTextures, makeGroundTextures, makeGravelTextures, makeSandTextures, makeWaterNormal, type DriveTextures } from './textures';
import { CarModel, CarConfig } from './loft';
import { Traffic, PlayerState, CrashEvent, PassByEvent } from './traffic';
import type { GameAudio, OncomingHornEvent, SpatialTrafficSlot } from './audio';
import { TrafficAssets, type PoliceRig } from './traffic-models';
import { PoliceStopZone, POLICE_FRONT_VIS_END } from './police-zone';
import { mountainPanorama, cloudDome, stylizedSkyDome, type MountainUniforms, type CloudUniforms, type SkyDomeUniforms } from './props';
import { updateStylizedSeason } from './stylized-lighting';
import { createSeasonState, sampleSeason, dateToDayOfYear, MONTH_DAYS, YEAR_DAYS, type SeasonState } from './seasons';
import { clamp, damp, lerp, smoothstep } from './noise';
import { RoadCoins, type RoadPickup, type RoadPickupKind } from './road-coins';
import { DriveVfx, type VfxQuality } from './vfx';
import {
  START_COINS, MOTO_HEALTH_COMPENSATION, daysPerSecondForPace, chargePerKmForPace,
  getChargePrice, getRepairPriceBase, getPoliceFine, getChaseFineFirst, getChaseFineSecond, getTowPrice,
} from './drive-rules';

export interface DriveInput {
  throttle: number;
  brake: number;
  /** Экстренное торможение «в пол» (двойное/тройное нажатие тормоза). */
  hardBrake?: boolean;
  /** -1 / +1 — однократная смена полосы влево/вправо в этом кадре. */
  laneShift: number;
}

export interface CaughtOutcome {
  arrested: boolean;
  reason: 'crash' | 'third_catch' | 'first_fine' | 'second_fine';
  catchNo: number;
  chaseCrashes: number;
  chaseFine: number;
  noOsagoFine: number;
  totalFine: number;
  debtAfter: number;
}

const SUN_AZIMUTH = -100;    // боковой золотой свет справа-чуть-сзади: освещает корму, белые виллы слева и тянет тени вперёд-влево!
const SKY_SUN_AZIMUTH = -52; // закатный ореол неба и солнечная дорожка на море — спереди-справа над горизонтом (как на концептах)
const CRUISE = 25;           // м/с = 90 км/ч
const MIN_SPEED = 11;
const HARD_BRAKE_MIN_SPEED = 6; // м/с (~22 км/ч) при экстренном торможении «в пол»
const HARD_BRAKE_DECEL = 34;    // м/с² — резкое торможение в пол (двойное нажатие)
const INSURANCE_YEAR_DAYS = YEAR_DAYS;
const POLICE_APPROACH_RATE = 1.15;
const POLICE_STOP_GAP_M = 12.5;
const POLICE_REAR_HIT_START = -22;
const POLICE_REAR_HIT_END = -7.5;
const POLICE_FRONT_HIT_START = 6.5;
const POLICE_FRONT_HIT_END = POLICE_FRONT_VIS_END;
const POLICE_FRONT_FOLLOW_GAP_M = 8.8;
const POLICE_SHOULDER_TOLERANCE = 1.15;
const LEFT_SHOULDER = -2;
const RIGHT_SHOULDER = 4;
const SHOULDER_SPEED = 15; // м/с = 54 км/ч
/** Стартовая позиция с запасом 210 м дороги позади — без обрыва земли в заставке. */
export const DEFAULT_START_S = 210;

export interface SafeStreakEvent { days: number; bonus: number; }
export type PoliceZoneState =
  | 'none'
  | 'approach'
  | 'near_off_shoulder'
  | 'in_zone_brake'
  | 'stopping_rear'
  | 'waiting_dps'
  | 'protocol';

export class DriveScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 9000);
  readonly world: RoadWorld;
  readonly traffic: Traffic;
  readonly vfx = new DriveVfx();
  crashes = 0;
  /** ДТП по вине НПС (подрезание): не ухудшают КБМ, а с ОСАГО дают направление на ремонт в Автосервис. */
  victimCrashes = 0;
  /** Бесплатный лимит ремонта в % кузова по направлению ОСАГО (ПВУ) после ДТП по вине НПС. */
  osagoRepairCredit = 0;
  /** Число ДТП по вине игрока (для расчёта КБМ). */
  get atFaultCrashes() { return Math.max(0, this.crashes - this.victimCrashes); }
  onCrash?: (e: CrashEvent) => void;
  onPassBy?: (e: PassByEvent) => void;
  onSafeStreak?: (e: SafeStreakEvent) => void;
  onLaneShift?: (dir: number) => void;
  onOncomingWarn?: (ev: OncomingHornEvent) => void;
  private layoutTmp: SampledRoadLayout = createSampledRoadLayout();
  private lastRoadMode: StaticRoadMode = 'oneway3';
  private activeTransitionStart: number | null = null;
  private laneBlendFromX: number | null = null;
  private laneBlendToX: number | null = null;
  private pullOverD: number | null = null;
  private shakeAmp = 0;
  private shakeScale = 1;
  private reducedMotion = false;
  private hitstopT = 0;
  private camKick = 0;
  private shoulderRoughness = 0;
  private blinkerMode: -1 | 0 | 1 | 2 = 0;
  private blinkerTimer = 0;
  private safeStreakDays = 0;
  private safeStreakStep = 0;
  private camLift = 0;
  private mountains = new THREE.Group();
  private mountainUniforms: MountainUniforms[] = [];
  private clouds!: THREE.Mesh;
  private cloudUniforms!: CloudUniforms;
  private seaUniforms = {
    uSeaTime: { value: 0 },
    uSeaSnow: { value: 0 },
    uSeaSpring: { value: 0 },
    uSeaAutumn: { value: 0 },
    uSeaLateAutumn: { value: 0 },
    uSeaSunDir: { value: new THREE.Vector3(0.7, 0.25, 0.65) },
  };
  private readonly bioWeights = { coast: 0, city: 0, suburb: 0, desert: 0, forest: 0 };
  private sea: THREE.Mesh;
  private waterNormal: THREE.Texture;
  private player: PlayerState = { s: 0, v: 0, d: 0, lane: 0, length: 4.5, width: 1.9 };
  private sky!: THREE.Mesh;
  private skyUniforms!: SkyDomeUniforms;
  private sun = new THREE.DirectionalLight(0xffd49e, 4.6);
  private skyFillLight = new THREE.DirectionalLight(0xc2dcff, 0.92);
  private hemiLight = new THREE.HemisphereLight(0xb8dcff, 0x9b8662, 1.52);
  private sunDir = new THREE.Vector3();
  private skyFillDir = new THREE.Vector3();
  private car!: CarModel;
  private cfg!: CarConfig;
  private frame: RoadFrame;
  private auxFrame: RoadFrame;

  // состояние машины
  s = DEFAULT_START_S;
  v = 0;
  lane = 1;            // -1 левая, 0 средняя, 1 правая, 2 съезд
  d = ROAD.half - 0.9; // поперечное смещение (вправо +), старт — с обочины
  private dv = 0;
  private latAcc = 0;
  private wheelSteer = 0;
  private slipYaw = 0;
  private roll = 0; private rollV = 0;
  private pitch = 0; private pitchV = 0;
  lastV = 0;
  private yawOff = 0;
  private spin = 0;

  // камера
  private camOffset = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camLat = 0;
  private camRoll = 0;
  private camFar = false;
  introT = 0;
  readonly introDur = 4.2;
  /**
   * intro — заставка; drive — езда; pitIn — заезд к сервису; refuel — стоим у сервиса;
   * pitOut — выезд со съезда; empty — бак пуст, машина катится; stopped — заезд окончен.
   */
  phase: 'intro' | 'drive' | 'pitIn' | 'refuel' | 'pitOut' | 'policeIn' | 'protocol' | 'policeOut' | 'empty' | 'wrecked' | 'yearBreak' | 'caught' | 'stopped' = 'intro';
  month = 0;
  private insuranceDays = 0;
  private insuranceStartDay = 0;
  calendarDay = 1;
  coinsCollected = 0;
  totalCoinsCollected = 0;
  private runSpeedKmhSum = 0;
  private runSpeedTimeSec = 0;
  private yearSpeedKmhSum = 0;
  private yearSpeedTimeSec = 0;
  get avgSpeedKmh() { return this.runSpeedTimeSec > 0.05 ? Math.round((this.runSpeedKmhSum / this.runSpeedTimeSec) * 10) / 10 : 0; }
  get yearAvgSpeedKmh() { return this.yearSpeedTimeSec > 0.05 ? Math.round((this.yearSpeedKmhSum / this.yearSpeedTimeSec) * 10) / 10 : 0; }
  payouts = { osago: 0, kasko: 0, ownVictims: 0, ownService: 0, hadOsago: false, hadKasko: false };
  private readonly roadCoins: RoadCoins;
  private previewing = false;
  private previewLeft?: number;
  readonly seasonState: SeasonState = createSeasonState();
  seasonSpeed = 1;
  private seasonOffsetDays = 0;
  private forcedDayOfYear: number | null = null;
  private initialDateOverride: { month: number; day: number } | null = null;

  private currentSeasonDay(): number {
    if (this.forcedDayOfYear !== null) return this.forcedDayOfYear;
    return (this.insuranceStartDay + this.insuranceDays + this.seasonOffsetDays) % YEAR_DAYS;
  }

  private syncSeason() {
    const st = sampleSeason(this.currentSeasonDay(), this.seasonState);
    this.month = st.month;
    this.calendarDay = st.dayOfMonth;
    this.applySeason(st);
  }

  /** Сколько проверок за год: с ОСАГО — одна, без полиса — четыре. */
  private schedulePoliceDays() {
    const count = this.insurance.osago ? 1 : 4;
    const marks: number[] = [];
    while (marks.length < count) {
      const day = 20 + Math.random() * 320;
      if (marks.every((m) => Math.abs(m - day) > 25)) marks.push(day);
    }
    this.policeDays = marks.sort((a, b) => a - b);
    this.policeIndex = 0;
  }

  private resetCalendar(date = new Date()) {
    const m = this.initialDateOverride ? this.initialDateOverride.month : date.getMonth();
    const d = this.initialDateOverride ? this.initialDateOverride.day : date.getDate();
    this.month = ((Math.floor(m) % 12) + 12) % 12;
    this.calendarDay = Math.max(1, Math.min(d, MONTH_DAYS[this.month]));
    this.insuranceStartDay = dateToDayOfYear(this.month, this.calendarDay);
    this.insuranceDays = 0;
    this.seasonOffsetDays = 0;
    this.schedulePoliceDays();
    this.syncSeason();
  }

  private advanceCalendar(elapsed: number) {
    const deltaDays = elapsed * this.daysPerSecond;
    this.insuranceDays = Math.min(INSURANCE_YEAR_DAYS, this.insuranceDays + deltaDays);
    if (this.seasonSpeed !== 1) {
      this.seasonOffsetDays += deltaDays * (this.seasonSpeed - 1);
    }
    // Безаварийная серия: каждые 60 дней спокойной езды без ДТП — бонус (обучает логике КБМ прямо в пути!)
    if (this.phase === 'drive') {
      this.safeStreakDays += deltaDays;
      const step = Math.floor(this.safeStreakDays / 60);
      if (step > this.safeStreakStep) {
        this.safeStreakStep = step;
        const days = step * 60;
        const bonus = step >= 5 ? 5 : step >= 3 ? 4 : step >= 2 ? 3 : 2;
        this.coins += bonus;
        this.coinsCollected += bonus;
        this.totalCoinsCollected += bonus;
        this.onSafeStreak?.({ days, bonus });
      }
      this.runSpeedKmhSum += this.speedKmh * elapsed;
      this.runSpeedTimeSec += elapsed;
      this.yearSpeedKmhSum += this.speedKmh * elapsed;
      this.yearSpeedTimeSec += elapsed;
    }
    this.syncSeason();
  }

  renewInsurance(insurance: DriveScene['insurance'], coins: number) {
    this.insuranceDays = 0;
    this.yearNo++;
    this.traffic.yearNo = this.yearNo;
    this.roadCoins.batteryWeight = Math.max(0.08, 0.32 - 0.04 * (this.yearNo - 1));
    // Год 3: переход 3 -> 2+2 (знаки 5.6 + 1.21); Год 4: сужение 2+2 -> 1+1; Год 5+: чередование участков
    if (this.yearNo === 3) {
      this.world.path.scheduleTransition(this.s + 240, 'twoway4');
      this.world.rebuildAhead(this.s + 96);
    } else if (this.yearNo === 4) {
      this.world.path.scheduleTransition(this.s + 240, 'twoway2');
      this.world.rebuildAhead(this.s + 96);
    } else if (this.yearNo >= 5) {
      this.world.path.enableMixedTransitions(this.s + 240);
      this.world.rebuildAhead(this.s + 96);
    }
    this.insurance = insurance;
    this.schedulePoliceDays();
    this.payouts.hadOsago ||= insurance.osago;
    this.payouts.hadKasko ||= insurance.kasko;
    this.coins = coins;
    this.startS = this.s;
    this.periodStartOdometer = this.odometer;
    this.endReason = null;
    this.crashes = 0;
    this.victimCrashes = 0;
    this.osagoRepairCredit = 0;
    this.coinsCollected = 0;
    this.yearSpeedKmhSum = 0;
    this.yearSpeedTimeSec = 0;
    this.kaskoRepairUsed = false;
    this.policeFine = 0;
    this.policePaid = 0;
    this.policeDebt = 0;
    this.headOnWreck = false;
    this.headOnStopT = 0;
    this.headOnImpactYaw = 0;
    this.hasHeadOnSteam = false;
    this.activeTransitionStart = null;
    this.laneBlendFromX = null;
    this.laneBlendToX = null;
    // Пост ДПС прошлого года убираем, но активная погоня переходит в следующий страховой год!
    this.resetPoliceStopState(true);
    const carryChase = this.chase.active;
    if (carryChase) {
      this.chase.active = true;
      this.chase.offered = true;
      this.chase.peak = Math.max(this.v, CRUISE);
      this.chase.slow = 0;
      this.chase.catchT = -1;
      this.chase.done = false;
      this.chase.stage = 'pursuit';
      this.chase.carS = Math.max(0, this.s - 15);
      this.chase.carD = this.d;
      this.chase.carV = Math.max(this.v, CRUISE);
      this.chase.carDv = 0;
      if (!this.chaseCar) {
        this.chaseCar = this.traffic.assets.createPolice(false);
        this.scene.add(this.chaseCar.vis.root);
      }
      this.chaseCar!.vis.root.visible = true;
      this.placeChaseCar(this.chase.carS, this.chase.carD, 0, 0);
    } else {
      this.chase.active = false;
      this.chase.offered = false;
      this.chase.peak = 0;
      this.chase.slow = 0;
      this.chase.catchT = -1;
      this.chase.done = false;
      this.chase.stage = 'idle';
      this.chaseCrashes = 0;
    this.policeHitCooldown = 0;
    this.traffic.setPoliceBlocker(false);
      if (this.chaseCar) this.chaseCar.vis.root.visible = false;
    }
    this.policeHitCooldown = 0;
    this.updatePolice(0);
    this.phase = 'drive';
    if (carryChase) this.onChase?.();
  }
  startCoins = 100;
  startS = DEFAULT_START_S;
  /** Пройдено в этой поездке, м. */
  private periodStartOdometer = 0;
  get tripDone() { return this.odometer - this.periodStartOdometer; }
  get yearProgress() { return clamp(this.insuranceDays / INSURANCE_YEAR_DAYS, 0, 1); }
  get yearDay() { return Math.min(INSURANCE_YEAR_DAYS, Math.floor(this.insuranceDays) + 1); }
  /** Суммарное число игровых дней с начала заезда (для синхронного одометра). */
  get totalDays() { return (Math.max(1, this.yearNo) - 1) * INSURANCE_YEAR_DAYS + this.yearDay; }
  /** Поднимает 3D-машину выше нижней карточки на портретном экране продления (чтобы карточка не закрывала Комету GT). */
  setRenewalFraming(on: boolean) {
    const aspect = this.camera.aspect;
    if (on && aspect < 1) {
      this.camera.setViewOffset(aspect, 1, 0, 0.32, aspect, 1);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }
  get shoulderFactor() { return this.shoulderRoughness; }
  get snowFactor() { return this.seasonState.snow; }
  get seasonAccent() { return this.seasonState.hudAccent; }
  /** Был бесплатный ремонт по КАСКО в этой поездке. */
  kaskoRepairUsed = false;
  // ДПС: без ОСАГО — случайная проверка, не больше одной за заезд
  /** Где стоит патруль (null — в этом заезде проверки нет). */
  /** Номер страхового года в заезде (1, 2, 3…). */
  yearNo = 1;
  policeS: number | null = null;
  policeFine = 0;
  /** Сколько монет списалось сразу из положительного остатка при выписке протокола ДПС. */
  policePaid = 0;
  /** Долг по штрафу ДПС, если на момент выписки протокола не хватило монет. */
  policeDebt = 0;
  private headOnWreck = false;
  private headOnStopT = 0;
  private headOnImpactYaw = 0;
  private headOnContactS = 0;
  private headOnContactD = 0;
  private headOnSteamPos = new THREE.Vector3();
  private hasHeadOnSteam = false;
  get isHeadOnWreck() { return this.headOnWreck; }
  get onRightShoulder() { return this.lane === RIGHT_SHOULDER; }
  /** Сколько раз полиция поймала игрока в погоне за весь заезд (1 -> штраф, 2 -> повторный, 3 -> 15 суток). */
  policeCaughtCount = 0;
  /** Дни года (0…365), в которые патруль выходит на дорогу. */
  private policeDays: number[] = [];
  private policeIndex = 0;
  onPolice?: () => void;
  /** Подобрали монеты или батарейку. */
  onPickup?: (kind: RoadPickupKind, amount: number) => void;
  /** Первая остановка патрулём: игрок выбирает, подчиниться или уехать. */
  onPoliceCheck?: () => void;
  /** С ОСАГО инспектор просто желает счастливого пути — без протокола. */
  onPoliceOk?: () => void;
  onChase?: () => void;
  onPolicePullUp?: () => void;
  onCaught?: (outcome: CaughtOutcome) => void;
  /** Текущее состояние зоны самостоятельной остановки ДПС (для HUD-баннера, zero-alloc). */
  policeZoneState: PoliceZoneState = 'none';
  private policeStopMode: 'none' | 'rear' | 'front' = 'none';
  private policeTargetStopS: number | null = null;
  private policeCamOrbitT = 0;
  private readonly policeZone = new PoliceStopZone();
  private readonly dpsPullUp = {
    active: false,
    arrived: false,
    braking: false,
    moving: false,
    startS: 0,
    s: 0,
    d: 0,
    v: 0,
    maxV: 0,
    pitch: 0,
    settleT: 0,
    officerExitT: 0,
    chirpPlayed: false,
  };
  readonly chase = {
    active: false,
    offered: false,
    peak: 0,
    slow: 0,
    catchT: -1,
    done: false,
    stage: 'idle' as 'idle' | 'pursuit' | 'overtaking' | 'stopping' | 'stopped' | 'departing',
    carS: 0,
    carD: 0,
    carV: 0,
    carDv: 0,
    passD: 0,
    stopD: 0,
  };
  /** Последний результат поимки полицией (для тестов и UI). */
  lastCaughtOutcome: CaughtOutcome | null = null;
  /** Сколько ДТП случилось уже во время погони — влияет на статью при поимке. */
  chaseCrashes = 0;
  private policeHitCooldown = 0;
  /** Скорость в момент проверки: после «Поехать дальше» её не теряем. */
  private checkSpeed = 0;
  private chaseCar?: PoliceRig;
  private police?: PoliceRig;
  // заряд и деньги
  /** Заряд батареи, 0–100 %. */
  fuel = 0;
  coins = START_COINS;
  get tank() { return 100; }
  // здоровье и страховки
  health = 100;
  insurance: {
    kasko: boolean;
    osago: boolean;
    osagoPrice: number;
    kaskoPrice?: number;
    kaskoAggregateLimit?: boolean;
    kaskoLimitTotal?: number;
    kaskoLimitLeft?: number;
  } = { kasko: false, osago: false, osagoPrice: 10 };
  /** Причина конца заезда. */
  endReason: 'charge' | 'wreck' | 'year' | 'arrest' | null = null;
  onStation?: (kind: ExitKind) => void;
  onEmpty?: () => void;
  onYearEnd?: () => void;
  /** Удар: потеря здоровья, виновник (игрок или НПС), вред здоровью и направление ПВУ по ОСАГО. */
  onDamage?: (info: {
    ownDamage: number;
    thirdPartyDamage: number;
    healthDamage: number;
    paidToVictim: number;
    covered: boolean;
    fault: 'player' | 'npc';
    pvuCredit: number;
    knockedMoto: boolean;
    headOn: boolean;
    debtAfter: number;
  }) => void;
  get stationKind(): ExitKind | null { return this.pitExit?.kind ?? null; }
  private pitExit: Exit | null = null;
  odometer = 0;

  constructor(envGen: THREE.PMREMGenerator, textureSize: number, anisotropy: number, seed: number, precomputed?: DriveTextures) {
    this.scene.name = 'drive';
    // живописный быстрый купол неба + солнце (экономия ~1.5 мс/кадр по сравнению с Rayleigh/Mie Sky.js)
    const phi = THREE.MathUtils.degToRad(90 - 16.5);
    const theta = THREE.MathUtils.degToRad(SUN_AZIMUTH);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    const skySunDir = new THREE.Vector3().setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - 11.5),
      THREE.MathUtils.degToRad(SKY_SUN_AZIMUTH),
    );
    this.sky = stylizedSkyDome(skySunDir, 8500);
    this.skyUniforms = this.sky.userData.skyUniforms as SkyDomeUniforms;
    this.scene.add(this.sky);

    // Контрастный HDR-купол отражений (PMREM IBL) для реалистичного автомобильного металлика (0 мс/кадр в рантайме)
    const envScene = new THREE.Scene();
    const envDome = new THREE.Mesh(
      new THREE.SphereGeometry(1000, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: { uSunDir: { value: skySunDir.clone().normalize() } },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uSunDir;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float y = d.y;
            float sunCos = max(dot(d, uSunDir), 0.0);

            // Верхняя полусфера: чистое небо + яркий световой пояс горизонта + мягкое HDR-пятно солнца
            vec3 zenith = vec3(0.46, 0.74, 1.16);
            vec3 midSky = vec3(0.84, 1.02, 1.28);
            vec3 horizon = vec3(1.74, 1.60, 1.40);
            vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.28, max(y, 0.0)));
            sky = mix(sky, zenith, smoothstep(0.22, 0.85, max(y, 0.0)));

            // Умеренный HDR-блик солнца (без пересвета/bloom-артефактов) + небесный контровой отсвет
            sky += vec3(1.50, 1.24, 0.88) * pow(sunCos, 10.0) * smoothstep(0.68, 0.0, max(y, 0.0));
            sky += vec3(1.90, 1.68, 1.32) * pow(sunCos, 84.0) * smoothstep(-0.02, 0.08, y);
            // Мягкая верхняя полоса облачного света — даёт чёткие студийно-дорожные блики на капоте, крыше и корме
            float cloudBand = exp(-pow((y - 0.30) / 0.17, 2.0)) * (0.62 + 0.38 * sin(atan(d.z, d.x) * 2.0 + 0.6));
            sky += vec3(0.40, 0.44, 0.50) * cloudBand;

            // Чёткий автомобильный разрыв на линии горизонта + мягкий небесно-береговой отсвет в нижней полусфере:
            // вертикальные теневые борта (Home и мобильный q=low) отражают y=-0.45..0 и чётко лепят форму крыльев и дверей!
            vec3 groundNear = vec3(0.46, 0.51, 0.60);
            vec3 groundDeep = vec3(0.27, 0.31, 0.38);
            vec3 ground = mix(groundNear, groundDeep, smoothstep(-0.04, -0.68, y));
            // Деликатный отражённый рефлекс от светлого побережья/неба по бокам (избегает мёртвой черноты на теневой двери)
            float sideBounce = exp(-pow((y + 0.24) / 0.22, 2.0)) * (0.65 + 0.35 * cos(atan(d.z, d.x) * 2.0));
            ground += vec3(0.14, 0.18, 0.24) * sideBounce;

            // Резкий, но сглаженный переход прямо на горизонте (-0.05..+0.03) для фирменной линии отражения металлика
            vec3 col = mix(ground, sky, smoothstep(-0.05, 0.03, y));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    envScene.add(envDome);
    this.scene.environment = envGen.fromScene(envScene, 0.016).texture;
    this.scene.environmentIntensity = 1.38;
    disposeObject(envScene);

    const fogColor = new THREE.Color(0xdec7a6);
    this.scene.fog = new THREE.FogExp2(fogColor, 0.00124);

    // стилизованный слой закатных и зимних облаков (1 draw call)
    this.clouds = cloudDome(skySunDir);
    this.cloudUniforms = this.clouds.userData.cloudUniforms as CloudUniforms;
    this.scene.add(this.clouds);

    // дальний пояс: детализированная бесшовная 360° альпийская панорама (1 draw call, 144 треугольника, 4 сезона)
    const mPano = mountainPanorama(3600, 790, -95, fogColor, 3.0, 0.22);
    this.mountains.add(mPano);
    this.mountainUniforms = [mPano.userData.mountainUniforms as MountainUniforms];
    this.scene.add(this.mountains);

    // море: плоскость с анимированной рябью, отражает небо

    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(1536, 1536);
    // Смещённый вперёд фрустум: покрывает 52×88 м впереди по дороге — длинные резкие тени без увеличения shadowMap!
    sh.camera.left = -26; sh.camera.right = 26; sh.camera.top = 44; sh.camera.bottom = -44;
    sh.camera.near = 1; sh.camera.far = 420;
    sh.bias = -0.00028;
    sh.normalBias = 0.028;
    this.scene.add(this.sun, this.sun.target);
    // Лёгкий zero-shadow небесный контровой свет напротив солнца: подсвечивает металлик на теневом борту (Home + mobile q=low)
    this.skyFillLight.castShadow = false;
    this.skyFillDir.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - 26),
      THREE.MathUtils.degToRad(SUN_AZIMUTH + 152),
    );
    this.scene.add(this.skyFillLight, this.skyFillLight.target);
    // чистая небесная подсветка теней — плавно адаптируется под все 4 сезона!
    this.scene.add(this.hemiLight);

    const roadTex = precomputed?.road ?? makeRoadTextures(textureSize);
    const groundTex = precomputed?.ground ?? makeGroundTextures(textureSize >= 1024 ? 512 : 256);
    const gravelTex = precomputed?.gravel ?? makeGravelTextures(256);
    const sandTex = precomputed?.sand ?? makeSandTextures(textureSize >= 1024 ? 512 : 256);
    const mats = makeRoadMaterials(roadTex, groundTex, gravelTex, anisotropy, sandTex);
    this.world = new RoadWorld(seed, mats);
    this.scene.add(this.world.group);
    this.traffic = new Traffic(this.world.path, new TrafficAssets());
    this.traffic.onCrash = (e) => this.crash(e);
    this.traffic.onPassBy = (e) => this.handlePassBy(e);
    this.traffic.onOncomingWarn = (ev) => this.onOncomingWarn?.(ev);
    this.scene.add(this.traffic.group);
    this.roadCoins = new RoadCoins(this.world.path, seed);
    this.scene.add(this.roadCoins.group);
    this.scene.add(this.policeZone.group);
    this.scene.add(this.vfx.group);

    // море: насыщенная средиземноморская вода + солнечная дорожка + полоса прибоя у берега (0 лишних draw calls)
    this.waterNormal = precomputed?.waterNormal ?? makeWaterNormal(512);
    const far = this.world.far;
    this.waterNormal.repeat.set(far.gridSize / 24, far.gridSize / 24);
    this.seaUniforms.uSeaSunDir.value.copy(skySunDir).normalize();
    const seaMat = new THREE.MeshStandardMaterial({
      color: 0x09548c,
      roughness: 0.48,
      metalness: 0.08,
      normalMap: this.waterNormal,
      alphaMap: far.seaMask,
      alphaTest: 0.35,
      normalScale: new THREE.Vector2(0.55, 0.55),
      envMapIntensity: 0.18,
    });
    seaMat.customProgramCacheKey = () => 'living-sea-v4-seasons';
    seaMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSeaTime = this.seaUniforms.uSeaTime;
      shader.uniforms.uSeaSnow = this.seaUniforms.uSeaSnow;
      shader.uniforms.uSeaSpring = this.seaUniforms.uSeaSpring;
      shader.uniforms.uSeaAutumn = this.seaUniforms.uSeaAutumn;
      shader.uniforms.uSeaLateAutumn = this.seaUniforms.uSeaLateAutumn;
      shader.uniforms.uSeaSunDir = this.seaUniforms.uSeaSunDir;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSeaWorldPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeaWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uSeaTime;
          uniform float uSeaSnow;
          uniform float uSeaSpring;
          uniform float uSeaAutumn;
          uniform float uSeaLateAutumn;
          uniform vec3 uSeaSunDir;
          varying vec3 vSeaWorldPos;`,
        )
        .replace(
          '#include <alphamap_fragment>',
          `#include <alphamap_fragment>
          vec3 seaMaskRGB = texture2D(alphaMap, vAlphaMapUv).rgb;
          float seaShallow = seaMaskRGB.b;
          float seaShore = seaMaskRGB.r;
          // Живая волновая модуляция оттенка моря + 4-сезонная вода (весенняя бирюза / лето / стальная осень / зима)
          float waveA = sin(vSeaWorldPos.z * 0.14 + vSeaWorldPos.x * 0.08 - uSeaTime * 2.0);
          float waveB = cos(vSeaWorldPos.z * 0.31 - vSeaWorldPos.x * 0.23 + uSeaTime * 1.45);
          float waveC = sin(vSeaWorldPos.x * 0.52 + vSeaWorldPos.z * 0.44 - uSeaTime * 2.5);
          vec3 baseDeep = vec3(0.008, 0.095, 0.285);
          vec3 baseShallow = vec3(0.022, 0.36, 0.48);
          // Весна: прохладная свежая адриатическая бирюза
          baseDeep = mix(baseDeep, vec3(0.010, 0.145, 0.35), uSeaSpring);
          baseShallow = mix(baseShallow, vec3(0.036, 0.42, 0.50), uSeaSpring);
          // Осень: глубокий прохладный стальной кобальт
          baseDeep = mix(baseDeep, vec3(0.012, 0.068, 0.215), uSeaAutumn * 0.85);
          baseShallow = mix(baseShallow, vec3(0.038, 0.22, 0.34), uSeaAutumn * 0.85);
          // Поздняя осень (ноябрь): сдержанная свинцово-синяя вода
          baseDeep = mix(baseDeep, vec3(0.018, 0.062, 0.165), uSeaLateAutumn * 0.72);
          baseShallow = mix(baseShallow, vec3(0.055, 0.165, 0.255), uSeaLateAutumn * 0.72);
          vec3 deepCol = mix(baseDeep, vec3(0.012, 0.068, 0.215), uSeaSnow);
          vec3 shallowCol = mix(baseShallow, vec3(0.055, 0.21, 0.36), uSeaSnow);
          diffuseColor.rgb = mix(deepCol, shallowCol, smoothstep(0.08, 0.86, seaShallow));
          diffuseColor.rgb *= 0.90 + 0.16 * (waveA * 0.6 + waveB * 0.4);
          // Двойная линия белого прибоя: пена у самой кромки пляжа + накатывающий гребень волны
          float shoreWave = seaShore + waveA * 0.065 + waveB * 0.035;
          float foamEdge = smoothstep(0.64, 0.82, shoreWave);
          float foamRoll = smoothstep(0.065, 0.0, abs(shoreWave - 0.54)) * (0.58 + 0.42 * waveC);
          float foamMask = clamp(foamEdge * 0.92 + foamRoll * 0.68, 0.0, 0.96);
          vec3 foamCol = mix(vec3(0.95, 0.97, 0.99), vec3(0.88, 0.94, 1.0), uSeaSnow);
          diffuseColor.rgb = mix(diffuseColor.rgb, foamCol, foamMask);`,
        )
        .replace(
          '#include <fog_fragment>',
          `{
            vec3 seaV = normalize(cameraPosition - vSeaWorldPos);
            float rA = sin(vSeaWorldPos.x * 0.42 + vSeaWorldPos.z * 0.28 + uSeaTime * 1.9);
            float rB = cos(vSeaWorldPos.x * 0.78 - vSeaWorldPos.z * 0.61 - uSeaTime * 2.4);
            vec3 seaN = normalize(vec3((rA + rB * 0.6) * 0.11, 1.0, (rB - rA * 0.5) * 0.11));
            vec3 seaR = reflect(-seaV, seaN);
            // Направленный солнечный блик + сезонная дорожка на волнах
            float sunAlign = max(dot(seaR, uSeaSunDir), 0.0);
            float horizonGlint = pow(1.0 - clamp(dot(seaV, seaN), 0.0, 1.0), 2.8);
            float crestSpark = smoothstep(0.25, 0.92, rA * 0.55 + rB * 0.45);
            float directGlitter = pow(sunAlign, 38.0) * 1.85 + pow(sunAlign, 9.0) * 0.25;
            float sunsetPath = horizonGlint * (0.18 + 0.58 * crestSpark) * smoothstep(0.88, 0.15, seaShore);
            vec3 baseGlitter = vec3(1.22, 0.80, 0.42);
            baseGlitter = mix(baseGlitter, vec3(1.06, 0.98, 0.88), uSeaSpring);
            baseGlitter = mix(baseGlitter, vec3(1.36, 0.66, 0.26), uSeaAutumn);
            baseGlitter = mix(baseGlitter, vec3(0.88, 0.86, 0.90), uSeaLateAutumn * 0.65);
            vec3 glitterCol = mix(baseGlitter, vec3(1.05, 0.80, 0.78), uSeaSnow);
            outgoingLight += glitterCol * (directGlitter + sunsetPath) * (1.0 - foamMask * 0.75);
            outgoingLight += vec3(0.14, 0.16, 0.18) * foamMask;
          }
          #include <fog_fragment>`,
        );
    };
    this.sea = new THREE.Mesh(new THREE.PlaneGeometry(far.gridSize, far.gridSize).rotateX(-Math.PI / 2), seaMat);
    this.sea.receiveShadow = true;
    this.sea.visible = false;
    this.scene.add(this.sea);
    this.frame = this.world.path.frame(0);
    this.auxFrame = this.world.path.frame(0);
  }

  /** Принудительный режим Зима (15 января) / Лето (15 июля) для обратной совместимости с ?snow=0|1. */
  setSnow(on: boolean) {
    this.forcedDayOfYear = on ? dateToDayOfYear(0, 15) : dateToDayOfYear(6, 15);
    this.syncSeason();
  }

  /** Установка стартовой (или замороженной для снимка) календарной даты: month 0..11, day 1..31. */
  setCalendarOverride(month0to11: number, day1to31 = 15, freeze = false) {
    const m = ((Math.floor(month0to11) % 12) + 12) % 12;
    const d = Math.max(1, Math.min(MONTH_DAYS[m], Math.floor(day1to31)));
    this.initialDateOverride = { month: m, day: d };
    this.forcedDayOfYear = freeze ? dateToDayOfYear(m, d) : null;
    this.insuranceStartDay = dateToDayOfYear(m, d);
    this.insuranceDays = 0;
    this.seasonOffsetDays = 0;
    this.syncSeason();
  }

  private applySeason(st: SeasonState) {
    updateStylizedSeason(st.snow, st.styleShadowTint, st.styleSunTint);
    this.world.setSeasonState(st);

    // Плавная сезонная высота и палитра солнца + небесного заполняющего света
    const phi = THREE.MathUtils.degToRad(90 - st.sunElevationDeg);
    const theta = THREE.MathUtils.degToRad(SUN_AZIMUTH);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.sun.color.copy(st.sunColor);
    this.sun.intensity = st.sunIntensity;
    this.hemiLight.color.copy(st.hemiSky);
    this.hemiLight.groundColor.copy(st.hemiGround);
    this.hemiLight.intensity = st.hemiIntensity;

    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) {
      fog.color.copy(st.fogColor);
      fog.density = st.fogDensity;
    }
    for (const u of this.mountainUniforms) {
      u.uSnow.value = st.mountainSnow;
      u.uSpring.value = st.spring;
      u.uAutumn.value = st.autumn;
      u.uLateAutumn.value = st.lateAutumn;
      if (fog) u.uFogColor.value.copy(fog.color);
    }
    this.skyUniforms.uSnow.value = st.snow;
    this.skyUniforms.uSpring.value = st.spring;
    this.skyUniforms.uAutumn.value = st.autumn;
    this.skyUniforms.uLateAutumn.value = st.lateAutumn;

    this.cloudUniforms.uSnow.value = st.snow;
    this.cloudUniforms.uSpring.value = st.spring;
    this.cloudUniforms.uAutumn.value = st.autumn;
    this.cloudUniforms.uLateAutumn.value = st.lateAutumn;

    this.seaUniforms.uSeaSnow.value = st.snow;
    this.seaUniforms.uSeaSpring.value = st.spring;
    this.seaUniforms.uSeaAutumn.value = st.autumn;
    this.seaUniforms.uSeaLateAutumn.value = st.lateAutumn;

    this.traffic.motoSeason = st.motoSeason;
    this.traffic.summer = st.tillerSeason;
  }

  setShadowMapSize(n: number) {
    const sh = this.sun.shadow;
    if (sh.mapSize.x === n) return;
    sh.mapSize.set(n, n);
    sh.map?.dispose();
    sh.map = null as unknown as THREE.WebGLRenderTarget;
  }

  setVfxQuality(q: VfxQuality) {
    this.vfx.setQuality(q);
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    this.shakeScale = on ? 0.35 : 1;
    this.vfx.setReducedMotion(on);
  }

  attachCar(car: CarModel, cfg: CarConfig) {
    if (this.car && this.car !== car) this.car.root.removeFromParent();
    this.car = car;
    this.player.length = car.length;
    // высокие машины — камера чуть выше, чтобы корма не закрывала дорогу
    const bb = new THREE.Box3().setFromObject(car.body);
    this.camLift = Math.max(0, bb.max.y - bb.min.y - 1.3) * 1.1;
    this.player.width = car.width;
    this.cfg = cfg;
    car.root.position.set(0, 0, 0);
    car.root.rotation.set(0, 0, 0);
    car.root.quaternion.identity();
    this.scene.add(car.root);
  }

  /** Комета припаркована на обочине главного экрана. */
  previewRoad(car: CarModel, config: CarConfig, previewLeft?: number) {
    const f = this.setupRoadPreview(car, config, previewLeft);
    this.world.prime(this.s, f.pos);
    this.finishRoadPreview(f);
  }

  /** Неблокирующая подготовка фона главного экрана + фоновый прогрев шаблонов трафика. */
  async previewRoadAsync(car: CarModel, config: CarConfig, previewLeft?: number, onProgress?: (fraction: number) => void) {
    const f = this.setupRoadPreview(car, config, previewLeft);
    await this.world.primeAsync(this.s, f.pos, onProgress);
    if (!this.previewing) return;
    this.finishRoadPreview(f);
    this.traffic.prewarmTemplates();
  }

  private setupRoadPreview(car: CarModel, config: CarConfig, previewLeft?: number) {
    this.previewing = true;
    this.traffic.drivingActive = false;
    this.previewLeft = previewLeft;
    this.camera.up.set(0, 1, 0);
    // Главный экран и старт заезда используют текущую календарную дату (бесшовный переход в путь)
    this.resetCalendar();
    const s = DEFAULT_START_S;
    const f = this.world.path.frame(s, this.auxFrame);
    this.attachCar(car, config);
    this.s = s;
    this.d = ROAD.half - 0.9;
    this.v = this.dv = this.latAcc = this.wheelSteer = this.slipYaw = 0;
    this.camLat = this.d;
    this.camRoll = 0;
    this.vfx.reset();
    car.root.visible = true;
    car.body.position.set(0, 0, 0);
    car.body.rotation.set(0, 0, 0);
    for (const { spin, steer } of car.wheels) {
      spin.rotation.x = 0;
      steer.rotation.y = 0;
    }
    car.setBrake(0);
    car.setBlinker?.(0, false);
    this.placeCar(0);
    this.stopChase();
    this.resetPoliceStopState(true);
    this.traffic.group.visible = false;
    this.roadCoins.group.visible = false;
    return f;
  }

  private finishRoadPreview(f: RoadFrame) {
    this.frameRoadPreview();
    this.updateSun(f.pos);
    this.updateFar(0, f.pos.y);
  }

  private frameRoadPreview() {
    this.camera.up.set(0, 1, 0);
    if (this.previewLeft !== undefined) {
      this.frameDesktopRoadPreview(this.previewLeft);
      return;
    }
    const camera = this.camera;
    const aspect = camera.aspect;
    const frame = this.world.path.frame(this.s);
    const bounds = new THREE.Box3().setFromObject(this.car.root);
    const target = bounds.getCenter(new THREE.Vector3());
    // Мобильный портрет и компактный экран: ставим машину ровно в открытую верхнюю зону НАД карточкой страховки!
    if (aspect < 1) {
      // Открытая область между верхней шапкой и нижней карточкой — примерно y ∈ [16%, 48%] экрана
      camera.setViewOffset(aspect, 1, 0, 0.21, aspect, 1);
      const direction = frame.right.clone().multiplyScalar(-0.74)
        .addScaledVector(frame.fwd, -0.64)
        .addScaledVector(frame.up, 0.24).normalize();
      camera.position.copy(target).addScaledVector(direction, clamp(5.8 / Math.max(aspect, 0.42), 7.6, 13.0));
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      return;
    }
    camera.clearViewOffset();
    const wide = smoothstep(1.15, 1.45, aspect);
    const view = this.world.path.frame(this.s - lerp(11, 8, wide));
    camera.position.copy(view.pos).addScaledVector(view.up, 2.7 - wide * 0.5)
      .addScaledVector(view.right, 1.8);
    const lookTarget = this.world.path.frame(this.s + 10);
    camera.lookAt(lookTarget.pos.clone()
      .addScaledVector(lookTarget.right, 3.8 + wide * 3.8)
      .addScaledVector(lookTarget.up, 1.35));
  }

  private frameDesktopRoadPreview(left: number) {
    const camera = this.camera;
    const aspect = camera.aspect;
    const frame = this.world.path.frame(this.s);
    const bounds = new THREE.Box3().setFromObject(this.car.root);
    const target = bounds.getCenter(new THREE.Vector3());
    const direction = frame.right.clone().multiplyScalar(-0.70)
      .addScaledVector(frame.fwd, -0.72)
      .addScaledVector(frame.up, 0.31).normalize();
    const right = 0.98;
    const centerX = (left + right) / 2;
    camera.setViewOffset(aspect, 1, (0.5 - centerX) * aspect, -0.08, aspect, 1);
    const corners = [];
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const y of [bounds.min.y, bounds.max.y]) {
        for (const z of [bounds.min.z, bounds.max.z]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
    const projected = new THREE.Vector3();
    for (let distance = 6.5, attempt = 0; attempt < 10; attempt++, distance *= 1.15) {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      if (corners.every(corner => {
        projected.copy(corner).project(camera);
        return projected.x >= 2 * left - 1 && projected.x <= 2 * right - 1 &&
          projected.y >= -0.82 && projected.y <= 0.62;
      })) break;
    }
  }

  /** Новый заезд: машина стоит на обочине, начинается заставка выезда. */
  reset(skipIntro = false, startS = DEFAULT_START_S) {
    this.resetState(skipIntro, startS);
    this.world.prime(this.s, this.car.root.position);
    this.finishReset();
  }

  /** Неблокирующая подготовка нового заезда с плавным прогрессом. */
  async resetAsync(skipIntro = false, startS = DEFAULT_START_S, onProgress?: (fraction: number) => void) {
    this.resetState(skipIntro, startS);
    await this.world.primeAsync(this.s, this.car.root.position, onProgress);
    this.finishReset();
    this.traffic.prewarmTemplates();
  }

  private resetState(skipIntro: boolean, startS: number) {
    this.previewing = false;
    this.traffic.drivingActive = true;
    this.camera.clearViewOffset();
    this.s = startS;
    this.yearNo = 1;
    this.traffic.yearNo = 1;
    this.world.path.resetTransitions();
    this.lastRoadMode = 'oneway3';
    this.activeTransitionStart = null;
    this.laneBlendFromX = null;
    this.laneBlendToX = null;
    this.pullOverD = null;
    this.roadCoins.batteryWeight = 0.32;
    this.v = skipIntro ? CRUISE : 0;
    this.lane = 1;
    this.d = skipIntro ? ROAD.laneWidth : ROAD.half - 0.9;
    this.dv = this.latAcc = this.wheelSteer = this.slipYaw = 0;
    this.camLat = this.d;
    this.camRoll = 0;
    this.roll = this.rollV = this.pitch = this.pitchV = 0;
    this.hitstopT = 0;
    this.camKick = 0;
    this.blinkerMode = skipIntro ? 0 : -1;
    this.blinkerTimer = skipIntro ? 0 : 2.6;
    this.safeStreakDays = 0;
    this.safeStreakStep = 0;
    this.vfx.reset();
    this.car.setBlinker?.(0, false);
    this.introT = skipIntro ? this.introDur : 0;
    this.phase = skipIntro ? 'drive' : 'intro';
    this.odometer = this.periodStartOdometer = 0;
    this.fuel = this.tank;
    this.health = 100;
    this.endReason = null;
    this.coins = this.startCoins;
    this.payouts = { osago: 0, kasko: 0, ownVictims: 0, ownService: 0, hadOsago: this.insurance.osago, hadKasko: this.insurance.kasko };
    this.startS = startS;
    this.kaskoRepairUsed = false;
    this.pitExit = null;
    this.policeFine = 0;
    this.policePaid = 0;
    this.policeDebt = 0;
    this.headOnWreck = false;
    this.headOnStopT = 0;
    this.headOnImpactYaw = 0;
    this.hasHeadOnSteam = false;
    this.policeCaughtCount = 0;
    this.lastCaughtOutcome = null;
    this.activeTransitionStart = null;
    this.laneBlendFromX = null;
    this.laneBlendToX = null;
    this.chase.active = false;
    this.chase.offered = false;
    this.chase.peak = 0;
    this.chase.slow = 0;
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chase.stage = 'idle';
    this.chaseCrashes = 0;
    this.policeHitCooldown = 0;
    this.traffic.setPoliceBlocker(false);
    this.checkSpeed = 0;
    this.resetPoliceStopState(true);
    if (this.chaseCar) this.chaseCar.vis.root.visible = false;
    this.placeCar(0);
    this.car.root.visible = true;
    this.traffic.group.visible = true;
    this.roadCoins.reset(startS);
    this.coinsCollected = 0;
    this.totalCoinsCollected = 0;
    this.runSpeedKmhSum = 0;
    this.runSpeedTimeSec = 0;
    this.yearSpeedKmhSum = 0;
    this.yearSpeedTimeSec = 0;
    this.month = 0;
    this.traffic.summer = false;
    this.traffic.motoSeason = false;
    this.resetCalendar();
    this.traffic.prepareSeasonal();
  }

  private finishReset() {
    this.crashes = 0;
    this.victimCrashes = 0;
    this.osagoRepairCredit = 0;
    this.shakeAmp = this.shoulderRoughness = 0;
    this.traffic.populate(this.playerState(), 0);
    this.placeCar(0);
    this.updatePolice(0);
    this.updateSun();
    this.snapCamera();
    this.updateFar(0);
  }

  toggleCamera() { this.camFar = !this.camFar; }

  private mergeStarted = false;
  private get leavingStop() { return this.phase === 'pitOut' || this.phase === 'policeOut'; }
  /** Счётчики пути — одометр, страховой календарь и таймер заезда — идут только здесь. */
  get countingProgress() {
    return this.phase === 'drive' || this.leavingStop || this.phase === 'pitIn' || (this.phase === 'policeIn' && this.v > 0.1);
  }
  get waitingToMerge() { return this.leavingStop && !this.mergeStarted; }

  get speedKmh() { return this.v * 3.6; }
  /** Условная шкала темпа 0–100 (синхронна со спидометром HUD). */
  get pace() { return clamp((this.speedKmh / Math.max(1, this.cfg?.maxSpeedKmh ?? 220)) * 100, 0, 100); }
  /** Текущая скорость хода игровых дней (дн/с) в зависимости от темпа. */
  get daysPerSecond() { return daysPerSecondForPace(this.pace); }
  get braking() { return this.lastBrake; }
  get hardBraking() { return this.lastHardBrake; }
  get lateralIntensity() { return clamp(Math.abs(this.latAcc) / 10, 0, 1); }
  private lastBrake = 0;
  private lastHardBrake = false;
  /** Текущая позиция патрульной машины в погоне (для QA-проверок отсутствия пересечений). */
  get chaseCarPose(): { visible: boolean; s: number; d: number; v: number; stage: string } {
    return {
      visible: Boolean(this.chaseCar?.vis.root.visible),
      s: this.chase.carS,
      d: this.chase.carD,
      v: this.chase.carV,
      stage: this.chase.stage,
    };
  }
  /** Для визуального QA: выставить 3 монеты номиналом 1, 3, 5 прямо впереди машины. */
  debugShowCoins(aheadM = 11) {
    this.roadCoins.debugPlaceShowcase(this.s + aheadM, this.d);
  }

  update(dt: number, input: DriveInput, time: number) {
    if (this.phase === 'yearBreak') return;
    dt = Math.min(dt, 1 / 20);
    if (this.hitstopT > 0) {
      if (input.laneShift && this.phase === 'drive') this.shiftLane(Math.sign(input.laneShift));
      this.hitstopT = Math.max(0, this.hitstopT - dt);
      this.applyCamera(time);
      const stHit = this.seasonState;
      this.vfx.update(dt * 0.25, time, this.camera, this.car.root.position, this.frame.fwd, this.frame.right,
        this.v, stHit.snow, this.shoulderRoughness, this.health, true, stHit.snowfall, stHit.leafFall, stHit.blossom, stHit.wetness);
      return;
    }
    const rearStopTarget = this.policeTargetStopS ?? (this.policeS === null ? null : this.policeS - POLICE_STOP_GAP_M);
    const policeLeft = rearStopTarget === null ? Infinity : rearStopTarget - this.s;
    const policeApproachRear = this.phase === 'policeIn' && this.policeStopMode === 'rear';
    const policeApproachFront = this.phase === 'policeIn' && this.policeStopMode === 'front';
    const motionDt = policeApproachRear ? dt * POLICE_APPROACH_RATE : dt;
    const fromS = this.s;
    if (!this.waitingToMerge && this.countingProgress) {
      // Календарь идёт тем же шагом, что и физика: длинный кадр не ускоряет дни.
      this.advanceCalendar(dt);
    }
    if (this.phase === 'drive' && this.policeS === null && !this.chase.active && this.policeFine === 0) {
      const mark = this.policeDays[this.policeIndex];
      if (mark !== undefined && this.insuranceDays >= mark) {
        this.policeIndex++;
        // Проверка бывает и с полисом: инспектор просто сверяет документы.
        this.policeS = this.pickSafePoliceS();
        this.policeStopMode = 'none';
        this.traffic.clearHazardsInRange(this.policeS - 100, this.policeS + 180);
        this.chase.offered = false;
      }
    }
    const cfg = this.cfg;
    const vmax = cfg.maxSpeedKmh / 3.6;
    let a = 0;
    let brake = 0;
    let hardBrakeNow = false;
    if (this.phase === 'intro') {
      this.introT += dt;
      // разгон с обочины и перестроение в правую полосу
      const t = this.introT;
      a = t < 0.6 ? 0 : (CRUISE - this.v) * 0.9 + 2.5;
      if (t > 1.2) this.lane = 1;
      if (this.introT >= this.introDur) this.phase = 'drive';
    } else if (this.phase === 'policeIn') {
      const curLayoutPol = this.world.path.layoutAt(this.s, this.layoutTmp);
      const rightSh = curLayoutPol.shoulderOffset;
      if (policeApproachFront) {
        // Передняя остановка: уже на правой обочине — выравниваемся и уверенно тормозим до 0, затем включаем аварийку
        this.pullOverD = rightSh;
        if (Math.abs(this.d - rightSh) < 0.7) this.lane = RIGHT_SHOULDER;
        if (this.v > 0.08) {
          a = this.v > 18 ? -16.0 : -13.0;
          brake = 1;
          this.blinkerMode = 1;
          this.blinkerTimer = 0.4;
        } else {
          this.v = 0;
          a = 0;
          brake = 1;
          this.blinkerMode = 2; // аварийка на обочине, пока подъезжает патруль
          this.blinkerTimer = 0.5;
        }
      } else {
        // Задняя остановка: аккуратный объезд попутного трафика при съезде на правую обочину к посту ДПС
        const plan = this.traffic.safePullOverPlan(this.playerState(), rightSh);
        this.pullOverD = plan.targetD;
        if (Math.abs(this.d - rightSh) < 0.7) this.lane = RIGHT_SHOULDER;
        // Тормозим к точке остановки, дополнительно уступая впереди идущей машине, чтобы не проезжать сквозь неё
        a = policeLeft > 0 ? -(this.v ** 2) / (2 * policeLeft) : -8;
        const safeFrontGap = Math.max(7.5, this.v * 0.72);
        if (plan.frontGap < safeFrontGap) {
          const matchA = clamp((plan.frontSpeed - this.v) * 1.6 - 2.2, -9.5, -1.5);
          if (matchA < a) a = matchA;
        }
        brake = clamp(-a / 6, 0.35, 1);
      }
    } else if (this.phase === 'protocol') {
      this.v = 0; a = 0; brake = 1;
    } else if (this.phase === 'pitIn') {
      // Пока не доехали до бокса, игрок может отменить заезд движением влево (обратно на обочину)
      if (input.laneShift < 0 && this.pitExit && this.s < this.pitExit.sStop - 0.5) {
        this.phase = 'drive';
        this.pitExit = null;
        this.lane = RIGHT_SHOULDER;
        this.blinkerMode = -1;
        this.blinkerTimer = 1.35;
        this.onLaneShift?.(-1);
        if (input.throttle > 0) {
          const vt = CRUISE + (vmax - CRUISE) * input.throttle;
          a = this.v < vt
            ? cfg.accel * Math.pow(Math.max(0, 1 - this.v / vmax), 0.6) * Math.min(1, (vt - this.v) / 3 + 0.15)
            : clamp((vt - this.v) * 0.35, -2.2, 0);
        } else if (input.brake > 0) {
          a = -cfg.brake * input.brake;
          brake = input.brake;
        } else {
          a = clamp((CRUISE - this.v) * 0.35, -2.2, 1.8);
        }
      } else {
        // плавная остановка ровно у бокса автосервиса
        const left = Math.max(0, this.pitExit!.sStop - this.s);
        const vTarget = Math.sqrt(2 * 3.6 * left);
        a = clamp((vTarget - this.v) * 2.6, -9.5, 0.5);
        brake = a < -0.35 ? clamp(-a / 6, 0.25, 1) : 0;
        // не проезжаем бокс: упор точно у него
        if (this.s >= this.pitExit!.sStop - 0.2) { this.s = this.pitExit!.sStop; this.v = 0; }
        if ((left < 0.4 && this.v < 0.6) || this.v === 0) {
          this.v = 0; a = 0;
          this.phase = 'refuel';
          this.onStation?.(this.pitExit!.kind);
        }
      }
    } else if (this.leavingStop) {
      // Левый поворотник и плавный разгон вперёд по полосе разгона / обочине перед перестроением — без «крабового» бокового скольжения на 0 км/ч!
      this.blinkerMode = -1;
      this.blinkerTimer = 0.4;
      const curMode = this.world.path.layoutAt(this.s, this.layoutTmp).mode;
      const mergeLaneId = this.rightmostForwardLane(curMode);
      const mergeX = this.laneOffsetFor(mergeLaneId, this.layoutTmp);
      if (!this.mergeStarted && this.traffic.canMerge(this.playerState(), mergeX, true)) {
        this.mergeStarted = true;
      }
      if (!this.mergeStarted) {
        this.v = 0;
        brake = 1;
      } else {
        a = clamp((CRUISE - this.v) * 0.85 + 3.2, 0, 6.2);
        const mergeV = this.phase === 'policeOut' ? 1.2 : 8.5;
        if (this.lane !== mergeLaneId && this.v >= mergeV) this.lane = mergeLaneId;
        const clearedPolice = this.phase !== 'policeOut' || this.policeS === null || this.s > this.policeS + 3.5;
        if (this.lane === mergeLaneId && Math.abs(this.d - mergeX) < 0.25 && clearedPolice) {
          this.phase = 'drive';
          this.blinkerTimer = 0.5;
        }
      }
    } else if (this.phase === 'caught') {
      // Во время обгона патрулём плавно снижаем скорость, а затем синхронно тормозим вместе с патрулём до 0!
      if (this.chase.stage === 'overtaking') {
        a = this.v > 14 ? -4.5 : -1.5;
        brake = 0.45;
      } else if (this.chase.stage === 'stopping') {
        const gapToPolice = this.chase.carS - this.s - 8.2;
        if (this.chase.carV > 0.25) {
          const matchV = Math.max(0, this.chase.carV + clamp(gapToPolice * 0.45, -3.5, 1.5));
          a = clamp((matchV - this.v) * 2.4 - 9.2, -14.0, -5.0);
        } else {
          a = -12.5;
        }
        brake = 1;
        if (this.v + a * dt <= 0.08) {
          this.v = 0;
          a = 0;
        }
      } else {
        this.v = 0;
        a = 0;
        brake = 1;
      }
    } else if (this.phase === 'refuel' || this.phase === 'stopped') {
      this.v = 0; a = 0; brake = 1;
    } else if (this.phase === 'empty') {
      // Заряд кончился: машина сама аккуратно уходит вправо на обочину, не врезаясь в трафик и стоящие авто
      const curLayoutEmp = this.world.path.layoutAt(this.s, this.layoutTmp);
      const rightSh = curLayoutEmp.shoulderOffset;
      const plan = this.traffic.safePullOverPlan(this.playerState(), rightSh);
      this.pullOverD = plan.targetD;
      const onShoulder = Math.abs(this.d - rightSh) < 0.55;
      if (onShoulder) {
        this.lane = RIGHT_SHOULDER;
        this.blinkerMode = 2; // аварийка на обочине
        this.blinkerTimer = 0.4;
        a = -3.4;
        brake = 0.55;
      } else {
        this.blinkerMode = 1; // правый поворотник при съезде на обочину
        this.blinkerTimer = 0.4;
        a = -1.35 - this.v * 0.015;
        brake = 0.12;
        // Если прямо впереди машина (или встречка) — притормаживаем сильнее, чтобы не проехать сквозь неё!
        const safeFrontGap = Math.max(8.5, this.v * 0.92);
        if (plan.frontGap < safeFrontGap) {
          a = clamp((plan.frontSpeed - this.v) * 1.6 - 2.4, -8.5, -2.0);
          brake = clamp(-a / 6, 0.45, 1);
        }
      }
      // Если ещё на проезжей части и впереди чисто — держим минимальный накат (~3.2 м/с), пока не завершим съезд на обочину
      const needMoreRoll = !onShoulder && plan.frontGap > 10 && !plan.shoulderBlocked && this.v < 3.4;
      if (needMoreRoll) {
        a = Math.max(a, 0);
        brake = 0;
      }
      if (!needMoreRoll && this.v + a * dt <= 0.05) {
        this.v = 0; a = 0;
        this.pullOverD = null;
        this.endReason = 'charge';
        this.phase = 'stopped';
        this.onEmpty?.();
      }
    } else if (this.phase === 'wrecked') {
      if (this.headOnWreck) {
        // Лобовой удар «лоб в лоб»: резкое сминание за ~0.22 с и зрелищная остановка нос к носу на 1.25 с перед эвакуатором
        a = -42;
        brake = 1;
        this.blinkerMode = 2;
        this.blinkerTimer = 0.5;
        if (this.v + a * dt <= 0.05) {
          this.v = 0;
          a = 0;
        }
        this.headOnStopT += dt;
        if (this.v === 0 && this.headOnStopT >= 1.25) {
          this.endReason = 'wreck';
          this.phase = 'stopped';
          this.onEmpty?.();
        }
      } else {
        // машина разбита — резко тормозим
        a = -8;
        brake = 1;
        if (this.v + a * dt <= 0.05) {
          this.v = 0; a = 0;
          this.endReason = 'wreck';
          this.phase = 'stopped';
          this.onEmpty?.();
        }
      }
    } else {
      const path = this.world.path;
      const curLayout = path.layoutAt(this.s, this.layoutTmp);
      // При входе в конус смены схемы полос (3 -> 2+2 -> 1+1) плавно ведём машину по ближайшей безопасной траектории:
      // никогда не перебрасываем игрока поперёк дороги в соседние машины!
      const tr = curLayout.activeTransition;
      if (tr && tr.sStart !== this.activeTransitionStart) {
        this.activeTransitionStart = tr.sStart;
        const fromX = this.d;
        let nextLane = this.lane;
        if (this.lane !== 2 && this.lane !== RIGHT_SHOULDER && this.lane !== LEFT_SHOULDER) {
          if (tr.from === 'oneway3' && tr.to === 'twoway4') {
            // Левая полоса остаётся слева (встречная -1.75) под контролем игрока; центр -> +1.75; правая -> +5.25
            nextLane = this.lane < 0 ? 0 : this.lane === 0 ? 1 : 3;
          } else if (tr.from === 'twoway4' && tr.to === 'twoway2') {
            if (this.lane === 3) {
              // Сужающийся правый ряд: если +1.75 занят машиной рядом — безопасно уходим на правую обочину
              nextLane = this.traffic.isLaneBandClear(1.75, this.s, 14, 11) ? 1 : RIGHT_SHOULDER;
            } else if (this.lane === -1) {
              nextLane = this.traffic.isLaneBandClear(-1.75, this.s, 18, 12) ? 0 : LEFT_SHOULDER;
            } else {
              nextLane = this.d < 0 ? 0 : 1;
            }
          } else if (tr.from === 'twoway2' && tr.to === 'twoway4') {
            nextLane = this.d < 0 ? 0 : 1;
          }
        }
        this.lane = nextLane;
        this.lastRoadMode = tr.to;
        const destX = this.laneOffsetForMode(nextLane, tr.to);
        if (this.lane !== 2 && Math.abs(destX - fromX) > 0.15) {
          this.laneBlendFromX = fromX;
          this.laneBlendToX = destX;
        } else {
          this.laneBlendFromX = null;
          this.laneBlendToX = null;
        }
      } else if (!tr) {
        this.laneBlendFromX = null;
        this.laneBlendToX = null;
        if (curLayout.mode !== this.lastRoadMode) {
          this.lastRoadMode = curLayout.mode;
          if (this.lane !== 2 && this.lane !== RIGHT_SHOULDER && this.lane !== LEFT_SHOULDER) {
            this.lane = this.laneForX(curLayout.mode, this.d);
          }
        }
      }
      this.pullOverD = null;

      if (input.laneShift && this.phase === 'drive') this.shiftLane(Math.sign(input.laneShift));
      // съезд кончается — вливаемся обратно (только если съезд уже позади, а не на заходе)
      if (this.lane === 2 && !this.exitOpen && path.extraAt(this.s + 25) < EXIT_W * 0.45) {
        this.lane = this.rightmostForwardLane(curLayout.mode);
      }
      // в полосе съезда перед боксом — заезд в автосервис (езда по правой обочине НЕ затягивает в сервис)
      const ex = path.exitNear(this.s, 75);
      // в полосе съезда до бокса — заезд (машина плавно тормозит и встаёт у бокса, но можно выйти влево на обочину)
      if (this.phase === 'drive' && this.lane === 2 && ex && this.s > ex.s0 - 65 && this.s < ex.sStop - 2) {
        this.pitExit = ex;
        this.phase = 'pitIn';
      }
      if (input.brake > 0) {
        hardBrakeNow = Boolean(input.hardBrake);
        a = hardBrakeNow ? -HARD_BRAKE_DECEL : -cfg.brake * input.brake;
        brake = hardBrakeNow ? 1 : input.brake;
      } else if (input.throttle > 0) {
        // газ задаёт целевую скорость: 0 % — круиз, 100 % — максимум машины, между — плавно
        const vt = CRUISE + (vmax - CRUISE) * input.throttle;
        if (this.v < vt) a = cfg.accel * Math.pow(Math.max(0, 1 - this.v / vmax), 0.6) * Math.min(1, (vt - this.v) / 3 + 0.15);
        else a = clamp((vt - this.v) * 0.35, -2.2, 0);
      } else a = clamp((CRUISE - this.v) * 0.35, -2.2, 1.8);
    }
    const curLayoutNow = this.world.path.layoutAt(this.s, this.layoutTmp);
    this.shoulderRoughness = this.phase === 'drive' && this.lane !== 2
      ? smoothstep(curLayoutNow.halfWidth - ROAD.shoulder, curLayoutNow.shoulderOffset, Math.abs(this.d)) : 0;
    if (this.shoulderRoughness > 0) {
      const shoulderAccel = Math.min(a, Math.max(-5, (SHOULDER_SPEED - this.v) * 0.85));
      a = lerp(a, shoulderAccel, this.shoulderRoughness);
    }
    // Обычным тормозом ниже MIN_SPEED не сбросить; экстренным «в пол» можно оттормозиться до ~22 км/ч!
    const minDriveSpeed = hardBrakeNow ? HARD_BRAKE_MIN_SPEED : MIN_SPEED;
    const floor = this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' ? Math.min(minDriveSpeed, this.v) : 0;
    const previousSpeed = this.v;
    this.v = clamp(this.v + a * motionDt, floor, vmax);
    if (input.brake > 0 && this.v <= minDriveSpeed + 0.01) brake = input.brake;
    this.lastBrake = brake;
    this.lastHardBrake = hardBrakeNow && this.phase === 'drive' && this.v > HARD_BRAKE_MIN_SPEED + 0.5;
    // Для торможения к точной позиции (задняя остановка) используем среднюю скорость за шаг.
    const stoppingDistance = Math.max(0, policeLeft);
    const ds = policeApproachRear
      ? Math.min(stoppingDistance, this.v === 0 ? stoppingDistance : (previousSpeed + this.v) * motionDt / 2)
      : this.v * motionDt;
    const reachedRearPoliceStop = policeApproachRear && stoppingDistance - ds < 1e-6;
    if (reachedRearPoliceStop) this.v = 0;
    this.s += ds;
    // Одометр считает только реальный путь по дороге: без разгона, торможения
    // после аварии, пустого заряда и задержания.
    if (this.countingProgress) this.odometer += ds;
    // расход: 2 л на км
    if (this.phase !== 'intro') {
      this.fuel = Math.max(0, this.fuel - (ds / 1000) * this.chargePerKm);
      if (this.fuel <= 0 && (this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'policeIn')) {
        this.phase = 'empty';
        this.pullOverD = this.d;
        this.resetPoliceStopState(false);
      }
      if (this.health <= 0 && (this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'empty')) {
        this.phase = 'wrecked';
        this.resetPoliceStopState(false);
      }
      // финиш поездки
    }

    // перестроение: быстрая, собранная, критически демпфированная S-траектория (zeta = 1.12 — ~0.40 с на полосу, 0.00 мм перелёта!)
    // При лобовом столкновении «лоб в лоб» не тянем машину обратно в полосу — остаётся точно в точке удара!
    const target = this.headOnWreck ? this.d : this.laneOffset();
    const agility = 0.42 / Math.max(0.32, cfg.laneChangeTime);
    const grip = this.seasonState.gripScale * lerp(1.0, 0.82, this.shoulderRoughness);
    const speedScale = this.phase === 'intro' || this.leavingStop
      ? 0.58
      : lerp(0.92, 1.06, smoothstep(14, 55, this.v));
    const isPoliceOut = this.phase === 'policeOut';
    const isPullOver = this.phase === 'policeIn' || this.phase === 'empty';
    const maxLatA = isPoliceOut ? 7.5 : isPullOver ? 16.0 : (this.phase === 'intro' || this.leavingStop ? 4.8 : 78.0 * agility * grip * speedScale);
    const baseMaxLatV = isPoliceOut ? 3.6 : isPullOver ? 5.6 : (this.phase === 'intro' || this.leavingStop ? 2.5 : 16.5 * agility * Math.sqrt(grip) * speedScale);
    // При медленном выезде с обочины/сервиса ограничиваем боковую скорость пропорционально продольной;
    // при объезде патруля ДПС угол выезда чуть круче (~23°), чтобы чисто уйти в правую полосу ДО бампера патруля!
    const maxLatV = isPoliceOut
      ? Math.min(baseMaxLatV, Math.max(0.55, this.v * 0.44))
      : isPullOver
        ? Math.min(baseMaxLatV, Math.max(1.3, this.v * 0.36))
        : this.leavingStop || this.phase === 'intro'
          ? Math.min(baseMaxLatV, Math.max(0.25, this.v * 0.23))
          : baseMaxLatV;
    const wLat = (this.phase === 'intro' ? 3.2 : isPoliceOut ? 5.2 : isPullOver ? 6.4 : this.leavingStop ? 3.6 : 15.2) * Math.sqrt(agility * grip);
    const zeta = 1.12;
    const steps = 4;
    const step = motionDt / steps;
    let rawAcc = 0;
    for (let i = 0; i < steps; i++) {
      const err = target - this.d;
      if (Math.abs(err) < 0.004 && Math.abs(this.dv) < 0.02) {
        this.d = target;
        this.dv = 0;
        this.latAcc = damp(this.latAcc, 0, 34, step);
        rawAcc = 0;
      } else {
        rawAcc = clamp(wLat * wLat * err - 2 * zeta * wLat * this.dv, -maxLatA, maxLatA);
        // Мгновенный отклик рулевой рейки и точное критическое гашение на центре полосы (0.00 мм перелёта!)
        const rackRate = Math.abs(err) > 0.35 ? 80 : 115;
        this.latAcc = damp(this.latAcc, rawAcc, rackRate, step);
        this.dv = clamp(this.dv + this.latAcc * step, -maxLatV, maxLatV);
        this.d += this.dv * step;
      }
    }

    // курс: чёткий спортивный доворот вдоль траектории без виляния кормой (при лобовом — фиксированный перекос удара)
    const kinYaw = Math.atan2(this.dv, Math.max(this.v, 14));
    const slipTarget = clamp(this.latAcc * (0.0004 + this.seasonState.snow * 0.0014 + this.seasonState.wetness * 0.0004), -0.02, 0.02);
    this.slipYaw = damp(this.slipYaw, slipTarget, 14, dt);
    const targetYaw = this.headOnWreck ? this.headOnImpactYaw : clamp(kinYaw * 0.62 + this.slipYaw, -0.16, 0.16);
    this.yawOff = damp(this.yawOff, targetYaw, this.headOnWreck ? 10 : 22, dt);

    // динамика кузова: собранная критически демпфированная подвеска + глубокий клевок при торможении «в пол»!
    this.placeCar(dt);
    const curveLatA = this.v * this.v * this.frame.curvature * 0.45;
    const latA = clamp(this.latAcc + curveLatA, -12, 12);
    const longA = clamp((this.v - this.lastV) / Math.max(dt, 1e-3), -34, 9);
    this.lastV = this.v;
    const kSp = 58, kDm = 16.4;
    const soft = this.cfg.roll ?? 1;
    const hardDiveExtra = this.lastHardBrake ? 0.030 : this.headOnWreck ? 0.042 : 0;
    const pitchTarget = clamp(-longA * 0.0040 * soft + hardDiveExtra, -0.055, 0.072);
    this.rollV += (kSp * (-latA * 0.0028 * soft - this.roll) - kDm * this.rollV) * dt;
    this.roll += this.rollV * dt;
    this.pitchV += (kSp * (pitchTarget - this.pitch) - kDm * this.pitchV) * dt;
    this.pitch += this.pitchV * dt;
    this.car.body.rotation.set(this.pitch, 0, this.roll);
    // лёгкая вибрация дороги, обочины и ABS при торможении «в пол»
    const bounce = this.shoulderRoughness * smoothstep(0, SHOULDER_SPEED, this.v) * 0.018;
    const hardDrop = this.lastHardBrake ? -0.032 + Math.sin(time * 54) * 0.006 : 0;
    this.car.body.position.y = Math.sin(time * 37) * (0.0014 * (this.v / 50) + bounce)
      + Math.sin(time * 13.3) * (0.0018 * (this.v / 50) + bounce * 0.35) + hardDrop;

    this.spin += ds / this.car.wheelR;
    // передние колёса ОПЕРЕЖАЮТ манёвр по команде рулевой рейки, но на нулевой скорости и стартовом выезде не выворачиваются в арку
    const steerSpeedGate = smoothstep(0.4, 9.0, this.v);
    const maxSteer = this.phase === 'intro' ? 0.18 : 0.24;
    const steerVisual = clamp(
      ((rawAcc / Math.max(maxLatA, 4)) * 0.22 + kinYaw * 0.34 + this.frame.curvature * 12) * steerSpeedGate,
      -maxSteer,
      maxSteer,
    );
    this.wheelSteer = damp(this.wheelSteer, steerVisual, 15, dt);
    for (const wh of this.car.wheels) {
      wh.spin.rotation.x = this.spin;
      if (wh.front) wh.steer.rotation.y = -this.wheelSteer;
    }
    this.car.setBrake(brake);
    // Экстренное торможение «в пол»: европейский сигнал ESS (пульсация ярких стопов + аварийка!)
    const essPulse = Math.floor(time * 7.6) % 2 === 0;
    if (this.lastHardBrake) {
      this.car.setEmergencyBrake?.(true, essPulse);
    }
    // Поворотники и аварийка
    if (this.phase === 'pitIn' || this.phase === 'policeIn') {
      this.blinkerMode = 1;
      this.blinkerTimer = 0.2;
    } else if (this.blinkerTimer > 0) {
      this.blinkerTimer = Math.max(0, this.blinkerTimer - dt);
      if (this.blinkerTimer === 0) this.blinkerMode = 0;
    }
    const effBlinkerMode: -1 | 0 | 1 | 2 = this.lastHardBrake ? 2 : this.blinkerMode;
    const blinkOn = effBlinkerMode !== 0 && (this.lastHardBrake ? essPulse : Math.floor(time * 4.4) % 2 === 0);
    this.car.setBlinker?.(effBlinkerMode, blinkOn);

    // Импульс камеры при разгоне, обычном торможении и сильный рывок вперёд при «тормозе в пол»
    const targetKick = this.phase === 'drive' && !this.reducedMotion
      ? clamp(-input.throttle * 0.62 + (this.lastHardBrake ? 1.15 : brake * 0.48), -0.65, 1.18) : 0;
    this.camKick = damp(this.camKick, targetKick, this.lastHardBrake ? 9.5 : 5.2, dt);

    this.updateSun();
    this.world.update(this.s, this.car.root.position);
    this.evaluateManualPoliceZone(input, curLayoutNow);

    const canCrash = this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut';

    const pullUpSolid = Boolean(this.dpsPullUp.active && !this.dpsPullUp.arrived && this.police?.vis.root.visible);
    const chaseSolid = Boolean(
      this.chaseCar?.vis.root.visible
      && (this.chase.stage === 'departing' || this.chase.stage === 'stopping' || this.chase.stage === 'stopped' || this.chase.stage === 'pursuit'),
    );
    if (pullUpSolid) {
      this.traffic.setPoliceBlocker(true, this.dpsPullUp.s, this.dpsPullUp.d, this.dpsPullUp.v, 4.95, 2.0);
    } else {
      this.traffic.setPoliceBlocker(chaseSolid, this.chase.carS, this.chase.carD, this.chase.carV, 4.95, 2.0);
    }
    this.traffic.update(dt, this.playerState(), this.odometer, time, canCrash);
    // Расталкивание со всеми задетыми машинами: плавный отброс без резкой телепортации.
    if (this.traffic.overlapping && canCrash) {
      const r = this.traffic.resolve(this.playerState());
      this.s += r.ds;
      if (r.v !== null) this.v = r.v;
      if (r.headOnLock) {
        this.dv = 0;
        this.latAcc = 0;
        this.placeCar(0);
      } else {
        const pushedLane = r.lane !== null ? r.lane : r.pushToX !== undefined
          ? this.laneForX(this.world.path.layoutAt(this.s, this.layoutTmp).mode, r.pushToX) : null;
        if (pushedLane !== null) {
          this.lane = pushedLane;
          const pushDir = Math.sign(this.laneOffset() - this.d) || 1;
          this.dv = pushDir * Math.max(2.6, Math.abs(this.dv) * 0.45);
          this.latAcc *= -0.35;
        }
      }
    }
    this.updatePolice(time, dt);
    this.updateChase(dt, time);
    this.collideWithPolice(dt, canCrash);
    const pickup = this.roadCoins.update(fromS, this.s, this.d, time, this.phase === 'drive');
    if (pickup) this.collectPickup(pickup);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.6);
    this.updateCamera(dt, time);
    this.updateFar(time);
    const activeVfx = this.phase === 'drive' || this.phase === 'intro' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'empty' || this.phase === 'wrecked';
    const st = this.seasonState;
    let steamPos: THREE.Vector3 | null = null;
    if (this.hasHeadOnSteam && (this.phase === 'wrecked' || this.phase === 'stopped')) {
      const cf = this.world.path.frame(this.headOnContactS, this.auxFrame);
      this.headOnSteamPos.copy(cf.pos).addScaledVector(cf.right, this.headOnContactD);
      steamPos = this.headOnSteamPos;
    }
    this.vfx.update(dt, time, this.camera, this.car.root.position, this.frame.fwd, this.frame.right,
      this.v, st.snow, this.shoulderRoughness, this.health, activeVfx, st.snowfall, st.leafFall, st.blossom, st.wetness,
      this.lastHardBrake, steamPos);

    if (reachedRearPoliceStop && this.phase === 'policeIn') {
      this.enterProtocol();
    } else if (this.phase === 'policeIn' && this.policeStopMode === 'front' && this.dpsPullUp.active) {
      if (this.v <= 0.08 && this.dpsPullUp.arrived) {
        this.dpsPullUp.settleT += dt;
        const settleWait = this.dpsPullUp.moving ? 0.85 : 0.75;
        if (this.dpsPullUp.settleT >= settleWait) {
          this.enterProtocol();
        }
      }
    }

    // Переоформление на годовщину после выезда с АЗС или от ДПС.
    if (this.phase === 'drive' && this.insuranceDays >= INSURANCE_YEAR_DAYS &&
      this.health > 0 && this.fuel > 0) {
      this.phase = 'yearBreak';
      this.endReason = 'year';
      // Активная погоня ДПС переносится в следующий страховой год; уезжающий патруль просто скрываем.
      if (!this.chase.active && this.chase.stage !== 'idle') this.stopChase();
      this.onYearEnd?.();
    }
  }

  private collectPickup(pickup: RoadPickup) {
    this.vfx.emitPickup(this.car.root.position, this.frame.fwd, this.frame.right, pickup.kind, this.v, pickup.amount);
    if (pickup.kind === 'coin') {
      this.coins += pickup.amount;
      this.coinsCollected += pickup.amount;
      this.totalCoinsCollected += pickup.amount;
      this.onPickup?.(pickup.kind, pickup.amount);
      return;
    }
    this.fuel = Math.min(this.tank, this.fuel + pickup.amount);
    this.onPickup?.(pickup.kind, pickup.amount);
  }

  private handlePassBy(e: PassByEvent) {
    this.onPassBy?.(e);
  }

  /** Игрок сейчас едет по встречной полосе (для предупреждения HUD). */
  get onOncomingSide(): boolean {
    if (this.phase !== 'drive') return false;
    const layout = this.world.path.layoutAt(this.s, this.layoutTmp);
    const effMode = layout.activeTransition ? layout.activeTransition.to : layout.mode;
    return effMode !== 'oneway3' && this.d < -0.35;
  }

  /** Ближайший переход схемы полос впереди (для баннера со знаками ПДД). */
  get upcomingTransition(): RoadTransition | null {
    for (const tr of this.world.path.transitions) {
      const dist = tr.sStart - this.s;
      if (dist > -20 && dist < 210) return tr;
    }
    return null;
  }

  private rightmostForwardLane(mode: StaticRoadMode): number {
    return mode === 'twoway4' ? 3 : 1;
  }

  private laneOrderFor(mode: StaticRoadMode): readonly number[] {
    if (mode === 'twoway4') return [LEFT_SHOULDER, -1, 0, 1, 3, RIGHT_SHOULDER];
    if (mode === 'twoway2') return [LEFT_SHOULDER, 0, 1, RIGHT_SHOULDER];
    return [LEFT_SHOULDER, -1, 0, 1, RIGHT_SHOULDER];
  }

  private laneForX(mode: StaticRoadMode, x: number): number {
    const order = this.laneOrderFor(mode);
    const lay = this.world.path.layoutAt(this.s, this.layoutTmp);
    let best = order[0];
    let bestD = Infinity;
    for (const id of order) {
      const d = Math.abs(this.laneOffsetFor(id, lay) - x);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  private shiftLane(direction: number) {
    const prev = this.lane;
    const layout = this.world.path.layoutAt(this.s, this.layoutTmp);
    const mode = layout.activeTransition ? layout.activeTransition.to : layout.mode;
    const rightFwd = this.rightmostForwardLane(mode);
    if (this.lane === 2) {
      if (direction < 0) this.lane = RIGHT_SHOULDER;
    } else if (this.lane === RIGHT_SHOULDER) {
      if (direction < 0) this.lane = rightFwd;
      else if (direction > 0 && this.exitOpen) this.lane = 2;
    } else {
      const order = this.laneOrderFor(mode);
      let idx = order.indexOf(this.lane);
      if (idx < 0) idx = order.indexOf(rightFwd);
      const nextIdx = clamp(idx + direction, 0, order.length - 1);
      this.lane = order[nextIdx];
    }
    if (this.lane !== prev) {
      this.laneBlendFromX = null;
      this.laneBlendToX = null;
      this.blinkerMode = direction < 0 ? -1 : 1;
      this.blinkerTimer = 1.35;
      this.onLaneShift?.(direction);
    }
  }

  private laneOffsetForMode(laneId: number, mode: StaticRoadMode): number {
    const spec = ROAD_LAYOUTS[mode];
    if (laneId === LEFT_SHOULDER) return -spec.shoulderOffset;
    if (laneId === RIGHT_SHOULDER) return spec.shoulderOffset;
    if (laneId === 2) return spec.halfWidth + EXIT_W / 2;
    if (mode === 'twoway4') {
      if (laneId === -1) return -5.25;
      if (laneId === 0) return -1.75;
      if (laneId === 1) return 1.75;
      if (laneId === 3) return 5.25;
      return 1.75;
    }
    if (mode === 'twoway2') {
      if (laneId === 0) return -1.75;
      return 1.75;
    }
    return laneId * ROAD.laneWidth;
  }

  private laneOffsetFor(laneId: number, layout: SampledRoadLayout): number {
    if (laneId === LEFT_SHOULDER) return -layout.shoulderOffset;
    if (laneId === RIGHT_SHOULDER) return layout.shoulderOffset;
    if (laneId === 2) return layout.halfWidth + EXIT_W / 2;
    const mode = layout.activeTransition ? layout.activeTransition.to : layout.mode;
    return this.laneOffsetForMode(laneId, mode);
  }

  private laneOffset() {
    if ((this.phase === 'policeIn' || this.phase === 'empty') && this.pullOverD !== null) {
      return this.pullOverD;
    }
    const layout = this.world.path.layoutAt(this.s, this.layoutTmp);
    if (layout.inTransition && this.laneBlendFromX !== null && this.laneBlendToX !== null) {
      return lerp(this.laneBlendFromX, this.laneBlendToX, layout.transitionT);
    }
    return this.laneOffsetFor(this.lane, layout);
  }

  private _q = new THREE.Quaternion();
  private _m = new THREE.Matrix4();
  private _x = new THREE.Vector3();
  private _f = new THREE.Vector3();

  private placeCar(_dt: number) {
    const f = this.world.path.frame(this.s, this.frame);
    const half = this.world.path.halfWidthAt(this.s);
    const crown = 0.07 * (1 - Math.min(1, (this.d / half) ** 2));
    this.car.root.position.copy(f.pos).addScaledVector(f.right, this.d).addScaledVector(f.up, crown);
    // курс машины = направление дороги + сглаженный угол перестроения и увода
    this._f.copy(f.fwd).applyAxisAngle(f.up, -this.yawOff);
    this._x.crossVectors(f.up, this._f).normalize();
    this._m.makeBasis(this._x, f.up, this._f);
    this._q.setFromRotationMatrix(this._m);
    this.car.root.quaternion.copy(this._q);
  }

  private updateSun(p = this.car.root.position) {
    // Смещаем центр теней на +24 м вперёд по трассе, чтобы длинные тени деревьев и машин тянулись по всей видимой дороге!
    const leadX = p.x + this.frame.fwd.x * 24;
    const leadZ = p.z + this.frame.fwd.z * 24;
    // привязка к текселям теневой карты — без «дрожания» теней
    const sh = this.sun.shadow;
    const texel = (sh.camera.right - sh.camera.left) / Math.max(1, sh.mapSize.x);
    this.sun.target.position.set(
      Math.round(leadX / texel) * texel,
      p.y,
      Math.round(leadZ / texel) * texel,
    );
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 210);
    this.skyFillLight.target.position.copy(p);
    this.skyFillLight.position.copy(p).addScaledVector(this.skyFillDir, 80);
  }

  private chaseOffset(out: THREE.Vector3, look: THREE.Vector3) {
    const f = this.frame;
    if (this.phase === 'refuel' || (this.phase === 'pitIn' && this.pitExit && (this.pitExit.sStop - this.s) < 34)) {
      // У бокса автосервиса: плавный кинематографичный ракурс сзади-слева 3/4 (без разворота на 180° на трассе!)
      out.copy(f.fwd).multiplyScalar(-5.8).addScaledVector(f.right, -4.4).addScaledVector(f.up, 2.35);
      look.copy(f.fwd).multiplyScalar(2.6).addScaledVector(f.right, 1.5).addScaledVector(f.up, 1.15);
      return;
    }
    if (this.phase === 'protocol' && this.policeStopMode !== 'front') {
      // Остановка ДПС сзади патруля: сзади-слева 3/4; на десктопе сдвигаем взгляд вправо, чтобы вся машина игрока и патруль были в левой половине (не за белым drawer, L-062)
      const isDesktop = this.camera.aspect >= 1.15;
      out.copy(f.fwd).multiplyScalar(isDesktop ? -8.2 : -5.8).addScaledVector(f.right, isDesktop ? -4.4 : -3.55).addScaledVector(f.up, isDesktop ? 2.55 : 2.30);
      look.copy(f.fwd).multiplyScalar(6.5).addScaledVector(f.right, isDesktop ? 5.6 : 0.72).addScaledVector(f.up, 1.12);
      return;
    }
    if (this.policeCamOrbitT > 0.008) {
      // Остановка ДПС спереди патруля: плавный дуговой облёт слева (никогда не проходит сквозь кузов!)
      // в кинематографичный ракурс 3/4 спереди-слева, чтобы видеть доезд патрульной машины сзади
      const t = smoothstep(0, 1, this.policeCamOrbitT);
      const portraitLift = this.camera.aspect < 1 ? clamp(1 - this.camera.aspect, 0, 0.65) : 0;
      const isDesktop = this.camera.aspect >= 1.15;
      const inProtocol = this.phase === 'protocol';
      const curAng = lerp(Math.PI, isDesktop && inProtocol ? 0.62 : 0.72, t);
      const r = lerp(5.6, (isDesktop && inProtocol ? 10.6 : 8.9) + portraitLift * 1.6, t);
      const h = lerp(2.15, 2.55 + portraitLift * 0.78, t);
      out.copy(f.fwd).multiplyScalar(Math.cos(curAng) * r)
        .addScaledVector(f.right, -Math.sin(curAng) * r)
        .addScaledVector(f.up, h);
      let targetLookFwd = isDesktop && inProtocol ? -4.6 : -3.8;
      const targetLookRight = isDesktop ? (inProtocol ? -3.6 : 0.0) : 0.25;
      if (this.dpsPullUp.active && !this.dpsPullUp.arrived) {
        const dpsDist = Math.max(8, this.s - this.dpsPullUp.s);
        targetLookFwd = clamp(-dpsDist * 0.32, -11.5, targetLookFwd);
      }
      look.copy(f.fwd).multiplyScalar(lerp(7.8, targetLookFwd, t))
        .addScaledVector(f.right, lerp(0, targetLookRight, t))
        .addScaledVector(f.up, lerp(0.82, 1.05, t));
      return;
    }
    if (this.headOnWreck && (this.phase === 'wrecked' || this.phase === 'stopped')) {
      // Драматичный низкий ракурс 3/4 сбоку-спереди: в кадре обе машины, застывшие «лоб в лоб», и пар из-под капотов!
      const sideSign = this.d < 0 ? 1 : -1;
      out.copy(f.fwd).multiplyScalar(-1.2).addScaledVector(f.right, sideSign * 6.4).addScaledVector(f.up, 2.35);
      look.copy(f.fwd).multiplyScalar(2.6).addScaledVector(f.up, 0.92);
      return;
    }
    if (this.phase === 'caught' && (this.chase.stage === 'stopping' || this.chase.stage === 'stopped')) {
      // Остановка с патрулём впереди: чуть выше и сбоку 3/4, чтобы чётко видеть и свою машину, и патруль прямо перед капотом
      out.copy(f.fwd).multiplyScalar(-5.9).addScaledVector(f.right, -2.1).addScaledVector(f.up, 2.35);
      look.copy(f.fwd).multiplyScalar(5.8).addScaledVector(f.up, 0.95);
      return;
    }
    const k = smoothstep(CRUISE * 0.6, 58, this.v);
    const portraitLift = this.camera.aspect < 1 ? clamp(1 - this.camera.aspect, 0, 0.65) : 0;
    const dist = (this.camFar ? 7.3 : 5.35) + k * 0.85 + portraitLift * 2.0;
    const height = (this.camFar ? 2.82 : 2.08) + k * 0.14 + this.camLift + portraitLift * 0.85;
    // Камера спокойно и плавно следует за машиной (без раскачивания горизонта)
    const latLag = clamp(this.camLat - this.d, -0.85, 0.85);
    out.copy(f.fwd).multiplyScalar(-dist)
      .addScaledVector(f.up, height)
      .addScaledVector(f.right, latLag * 0.28 - this.d * 0.04);
    out.y = Math.max(out.y, height * 0.72);
    const lookSide = clamp(this.yawOff * 1.8 + this.frame.curvature * 140, -1.6, 1.6);
    look.copy(f.fwd).multiplyScalar(7.8).addScaledVector(f.up, 0.82).addScaledVector(f.right, lookSide);
  }

  private snapCamera() {
    this.camera.up.set(0, 1, 0);
    if (this.phase === 'intro') this.introOffset(0, this.camOffset, this.camLook);
    else this.chaseOffset(this.camOffset, this.camLook);
    this.applyCamera(0);
  }

  /** Заставка: облёт от переднего крыла к месту за машиной. */
  private introOffset(t: number, out: THREE.Vector3, look: THREE.Vector3) {
    const f = this.frame;
    const e = smoothstep(0.8, this.introDur, t);
    const ang = lerp(0.62, Math.PI, e); // от ~35° (спереди, со стороны дороги) к 180° (сзади)
    const r = lerp(5.6, 5.42, e);
    const h = lerp(0.7, 2.10, e);
    const carRight = this._x.crossVectors(f.fwd, f.up).normalize();
    out.copy(f.fwd).multiplyScalar(Math.cos(ang) * r)
      .addScaledVector(carRight, -Math.sin(ang) * r)
      .addScaledVector(f.up, h);
    look.copy(f.fwd).multiplyScalar(lerp(0.4, 5.5, e)).addScaledVector(f.up, lerp(0.55, 0.95, e));
  }

  private _off = new THREE.Vector3();
  private _look = new THREE.Vector3();

  private updateCamera(dt: number, time: number) {
    if (this.phase === 'intro') {
      this.camLat = this.d;
      this.camRoll = 0;
      this.introOffset(this.introT, this._off, this._look);
      this.camOffset.copy(this._off);
      this.camLook.copy(this._look);
    } else {
      this.camLat = damp(this.camLat, this.d, 12.5, dt);
      const targetCamRoll = !this.reducedMotion && this.phase === 'drive'
        ? clamp(this.latAcc * 0.0006 + this.v * this.v * this.frame.curvature * 0.0008, -0.012, 0.012)
        : 0;
      this.camRoll = damp(this.camRoll, targetCamRoll, 11.0, dt);
      const wantFrontOrbit = (this.phase === 'policeIn' || this.phase === 'protocol') && this.policeStopMode === 'front';
      this.policeCamOrbitT = damp(this.policeCamOrbitT, wantFrontOrbit ? 1 : 0, wantFrontOrbit ? 2.8 : 5.5, dt);
      this.chaseOffset(this._off, this._look);
      const camSmooth = this.phase === 'refuel' || this.phase === 'protocol' || this.phase === 'pitIn' ? (this.policeCamOrbitT > 0.02 ? 7.5 : 3.8) : 10.5;
      this.camOffset.x = damp(this.camOffset.x, this._off.x, camSmooth, dt);
      this.camOffset.y = damp(this.camOffset.y, this._off.y, camSmooth, dt);
      this.camOffset.z = damp(this.camOffset.z, this._off.z, camSmooth, dt);
      this.camLook.x = damp(this.camLook.x, this._look.x, camSmooth + 1.2, dt);
      this.camLook.y = damp(this.camLook.y, this._look.y, camSmooth + 1.2, dt);
      this.camLook.z = damp(this.camLook.z, this._look.z, camSmooth + 1.2, dt);
    }
    this.applyCamera(time);
    const k = smoothstep(CRUISE * 0.75, 60, this.v);
    const portraitFov = this.camera.aspect < 1 ? clamp((1 - this.camera.aspect) * 32, 0, 20) : 0;
    const hardBrakeFov = this.lastHardBrake && !this.reducedMotion ? -3.8 : 0;
    const fov = 50 + portraitFov + k * 18 + hardBrakeFov;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = damp(this.camera.fov, fov, 3.6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  /** Небо, облака, горы и море следуют за камерой. */
  private updateFar(time: number, groundY = this.car.root.position.y) {
    const c = this.camera.position;
    this.sky.position.copy(c);
    const wBio = this.world.path.biomes.weights(this.s, this.bioWeights);
    const forestAmt = clamp(wBio.forest + wBio.city * 0.55, 0, 1);
    this.skyUniforms.uForest.value = forestAmt;
    for (const u of this.mountainUniforms) u.uForest.value = forestAmt;
    this.clouds.position.set(c.x, groundY - 40, c.z);
    this.cloudUniforms.uTime.value = time;
    this.seaUniforms.uSeaTime.value = time;
    this.world.kit.setFoliageTime(time);
    this.mountains.position.set(c.x, groundY - 30, c.z);
    const far = this.world.far;
    this.sea.visible = !Number.isNaN(far.seaLevel);
    if (this.sea.visible) {
      const px = far.seaCenter.x, pz = far.seaCenter.y;
      this.sea.position.set(px, far.seaLevel, pz);
      // рябь неподвижна в мире при перескоках сетки + медленный дрейф
      const k = 1 / 27;
      this.waterNormal.offset.set(((px * k) % 1) + time * 0.004, ((-pz * k) % 1) + time * 0.0025);
    }
  }

  /** Подбирает безопасную дистанцию спавна поста ДПС (вдали от съездов, сужений и аварийных авто). */
  private pickSafePoliceS(): number {
    const base = clamp(280 + Math.max(0, this.v - CRUISE) * 5.2, 280, 480) + Math.random() * 70;
    let cand = this.s + base;
    for (let attempt = 0; attempt < 8; attempt++) {
      const lay0 = this.world.path.layoutAt(cand - 70, this.layoutTmp);
      const inTr0 = lay0.inTransition;
      const lay1 = this.world.path.layoutAt(cand + 90, this.layoutTmp);
      const inTr1 = lay1.inTransition;
      const layMid = this.world.path.layoutAt(cand, this.layoutTmp);
      const nearExit = this.world.path.exitNear(cand, 140) !== null || this.world.path.extraAt(cand) > 0.05;
      const nearHazard = this.traffic.hasHazardNear(cand, 160);
      if (!inTr0 && !inTr1 && !layMid.inTransition && !nearExit && !nearHazard) return cand;
      cand += 60;
    }
    return cand;
  }

  /** Сбрасывает состояние самостоятельной остановки, доезда ДПС и 3D-разметки зон. */
  private resetPoliceStopState(clearPost: boolean) {
    this.policeStopMode = 'none';
    this.policeTargetStopS = null;
    this.policeZoneState = 'none';
    this.policeCamOrbitT = 0;
    const pu = this.dpsPullUp;
    pu.active = false;
    pu.arrived = false;
    pu.braking = false;
    pu.moving = false;
    pu.v = 0;
    pu.maxV = 0;
    pu.pitch = 0;
    pu.settleT = 0;
    pu.officerExitT = 0;
    pu.chirpPlayed = false;
    if (clearPost) {
      this.policeS = null;
      if (this.police) {
        this.police.vis.root.visible = false;
        this.police.body.rotation.x = 0;
        if (this.police.officer) {
          this.police.officer.visible = true;
          this.police.officer.scale.set(1, 1, 1);
          this.police.officer.position.set(-1.24, 0, -4.15);
          this.police.officer.rotation.y = Math.PI + 0.36;
        }
      }
      this.policeZone.reset();
    } else {
      this.policeZone.hide();
    }
  }

  /** Запускает кат-сцену самостоятельной остановки сзади или спереди патруля ДПС. */
  private beginManualPoliceStop(mode: 'rear' | 'front') {
    if (this.policeS === null) return;
    this.chase.offered = true;
    this.checkSpeed = this.v;
    this.policeStopMode = mode;
    this.phase = 'policeIn';
    this.pullOverD = this.d;
    const ps = this.policeS;
    if (mode === 'rear') {
      const estDecel = Math.max(12, this.cfg.brake * 0.78);
      const estBrakeDist = (this.v * this.v) / (2 * estDecel);
      const maxStopS = ps - POLICE_STOP_GAP_M;
      const minStopS = ps - 16;
      const desired = clamp(this.s + estBrakeDist, minStopS, maxStopS);
      this.policeTargetStopS = Math.max(this.s + 0.5, Math.min(desired, ps - 8.8));
      this.dpsPullUp.active = false;
    } else {
      this.policeTargetStopS = null;
      const pu = this.dpsPullUp;
      pu.active = true;
      pu.arrived = false;
      pu.braking = false;
      pu.moving = false;
      pu.startS = ps;
      pu.s = ps;
      pu.d = this.world.path.halfWidthAt(ps) - 0.85;
      pu.v = 0;
      pu.maxV = 0;
      pu.pitch = 0;
      pu.settleT = 0;
      pu.officerExitT = 0;
      pu.chirpPlayed = false;
      this.traffic.clearHazardsInRange(ps - 40, this.s + 140);
      const lay = this.world.path.layoutAt(this.s, this.layoutTmp);
      this.traffic.clearCorridorForPoliceStop(this.s + 12, lay.shoulderOffset);
    }
  }

  /** Проверяет вход игрока в 3D-зону остановки ДПС, нажатие тормоза или проезд мимо (старт погони). */
  private evaluateManualPoliceZone(input: DriveInput, curLayout: SampledRoadLayout) {
    if (this.phase === 'protocol') {
      this.policeZoneState = 'protocol';
      return;
    }
    if (this.phase === 'policeIn') {
      if (this.policeStopMode === 'front' && this.dpsPullUp.arrived) {
        this.policeZoneState = 'protocol';
      } else {
        this.policeZoneState = this.policeStopMode === 'front' ? 'waiting_dps' : 'stopping_rear';
      }
      return;
    }
    if (
      this.phase !== 'drive'
      || this.policeS === null
      || this.chase.offered
      || this.chase.active
      || this.policeFine !== 0
      || this.health <= 0
      || this.fuel <= 0
    ) {
      this.policeZoneState = 'none';
      return;
    }
    const ps = this.policeS;
    const relS = this.s - ps;
    const toPost = ps - this.s;
    const onStopShoulder = this.lane === RIGHT_SHOULDER || this.d >= curLayout.shoulderOffset - POLICE_SHOULDER_TOLERANCE;
    const inRearHit = relS >= POLICE_REAR_HIT_START && relS <= POLICE_REAR_HIT_END;
    const inFrontHit = relS >= POLICE_FRONT_HIT_START && relS <= POLICE_FRONT_HIT_END;

    if (onStopShoulder && input.brake > 0) {
      if (inRearHit) {
        const avail = Math.max(0, -relS - 7.5);
        const canStop = (this.v * this.v) / 44 <= avail + 5;
        if (canStop) {
          this.beginManualPoliceStop('rear');
          this.policeZoneState = 'stopping_rear';
          return;
        }
      } else if (inFrontHit) {
        this.beginManualPoliceStop('front');
        this.policeZoneState = 'waiting_dps';
        return;
      }
    }

    // Проехал дальше конца передней зоны, не остановившись -> автоматическая погоня без попапа
    if (relS > POLICE_FRONT_HIT_END) {
      this.checkSpeed = this.v;
      this.resetPoliceStopState(true);
      this.startChase();
      return;
    }

    if (onStopShoulder && (inRearHit || inFrontHit)) {
      this.policeZoneState = 'in_zone_brake';
    } else if (relS >= -65 && relS <= POLICE_FRONT_HIT_END) {
      this.policeZoneState = 'near_off_shoulder';
    } else if (toPost > 0 && toPost < 620) {
      this.policeZoneState = 'approach';
    } else {
      this.policeZoneState = 'none';
    }
  }

  /** Переход в фазу протокола / проверки документов после полной остановки. */
  private enterProtocol() {
    this.pullOverD = null;
    this.policeTargetStopS = null;
    this.lane = RIGHT_SHOULDER;
    this.v = 0;
    this.dv = 0;
    this.phase = 'protocol';
    this.policeZoneState = 'protocol';
    this.policeZone.hide();
    if (this.insurance.osago) {
      this.policeFine = 0;
      this.policePaid = 0;
      this.policeDebt = 0;
      this.onPoliceOk?.();
    } else {
      const fine = getPoliceFine();
      const before = Math.max(0, this.coins);
      this.policeFine = fine;
      this.policePaid = Math.min(fine, before);
      this.coins -= fine;
      this.policeDebt = this.coins < 0 ? -this.coins : 0;
      this.onPolice?.();
    }
  }

  /** Патрульная машина стоит на обочине (или красиво подъезжает при передней остановке), мигалка мигает, 3D-зоны обновляются. */
  private updatePolice(time: number, dt = 1 / 60) {
    const pu = this.dpsPullUp;
    if (this.policeS !== null && this.phase === 'drive' && this.chase.offered && !pu.active && this.s > this.policeS + 85) {
      this.policeS = null;
      this.policeStopMode = 'none';
    }

    // Обновляем 3D-разметку зон остановки (скрывается при фиксации остановки или старте погони)
    const zoneActive = this.phase === 'drive' && this.policeS !== null && !this.chase.offered && !this.chase.active && this.policeFine === 0;
    let inZone: 'none' | 'rear' | 'front' = 'none';
    if (zoneActive && this.policeZoneState === 'in_zone_brake' && this.policeS !== null) {
      inZone = this.s < this.policeS ? 'rear' : 'front';
    }
    this.policeZone.update(dt, this.world.path, this.policeS, this.s, zoneActive, inZone, this.seasonState.snow, this.reducedMotion);

    // Шаг доезда патруля ДПС при остановке игрока спереди
    if (pu.active && this.phase === 'policeIn' && this.policeStopMode === 'front') {
      const estPlayerStopS = this.v > 0.08 ? this.s + (this.v * this.v) / (2 * 14.5) : this.s;
      const targetDpsS = Math.max(pu.startS, estPlayerStopS - POLICE_FRONT_FOLLOW_GAP_M);
      const totalDist = targetDpsS - pu.startS;
      const rem = targetDpsS - pu.s;
      if (!pu.arrived) {
        if (totalDist <= 3.5 && this.v <= 0.15) {
          // Игрок встал почти вплотную перед патрулём — не дёргаем машину
          pu.v = 0;
          pu.braking = false;
          pu.arrived = true;
          this.policeS = pu.s;
        } else if (totalDist > 3.5) {
          pu.moving = true;
          if (!pu.chirpPlayed) {
            pu.chirpPlayed = true;
            this.onPolicePullUp?.();
          }
          const maxCruise = clamp(11 + totalDist * 0.25, 11, 29);
          const accelRate = 9.5;
          const brakeRate = 7.5;
          const vBrake = Math.sqrt(2 * brakeRate * Math.max(0, rem));
          const targetV = Math.min(maxCruise, vBrake);
          const prevV = pu.v;
          if (targetV > pu.v) {
            pu.v = Math.min(targetV, pu.v + accelRate * dt);
            pu.braking = false;
          } else {
            pu.v = Math.max(targetV, pu.v - brakeRate * dt);
            pu.braking = pu.v > 0.5;
          }
          pu.maxV = Math.max(pu.maxV, pu.v);
          const stepAccel = dt > 1e-4 ? (pu.v - prevV) / dt : 0;
          pu.pitch = damp(pu.pitch, clamp(-stepAccel * 0.0038, -0.032, 0.038), 10, dt);
          pu.s = Math.min(targetDpsS, pu.s + (prevV + pu.v) * 0.5 * dt);
          pu.d = this.world.path.halfWidthAt(pu.s) - 0.85;
          if (targetDpsS - pu.s <= 0.12 && pu.v <= 0.28) {
            pu.s = targetDpsS;
            pu.v = 0;
            pu.braking = false;
            pu.arrived = true;
            this.policeS = pu.s;
          }
        }
      } else {
        pu.pitch = damp(pu.pitch, 0, 8.5, dt);
      }
    } else if (this.police) {
      this.police.body.rotation.x = damp(this.police.body.rotation.x, 0, 8.5, dt);
    }

    const ps = pu.active ? pu.s : this.policeS;
    if (!this.police) {
      if (ps === null) return;
      this.police = this.traffic.assets.createPolice();
      this.scene.add(this.police.vis.root);
    }
    const root = this.police.vis.root;
    const hideForChase = this.chase.active && !pu.active;
    root.visible = !hideForChase && ps !== null && ps - this.s < 1100 && ps - this.s > (pu.active ? -220 : -120);
    if (!root.visible) return;
    const f = this.world.path.frame(ps!, this.auxFrame);
    const pHalf = this.world.path.halfWidthAt(ps!);
    const pShoulder = pHalf - 0.85;
    const crown = 0.07 * (1 - (pShoulder / pHalf) ** 2);
    root.position.copy(f.pos).addScaledVector(f.right, pShoulder).addScaledVector(f.up, crown);
    this._x.crossVectors(f.up, f.fwd).normalize();
    this._m.makeBasis(this._x, f.up, f.fwd);
    root.quaternion.setFromRotationMatrix(this._m);

    const isPullingUp = pu.active && pu.moving && !pu.arrived;
    if (pu.active) {
      this.police.body.rotation.x = pu.pitch;
    }
    const flashHz = isPullingUp ? 8 : 6;
    const flashAmp = isPullingUp ? 9.5 : 8.0;
    const on = Math.floor(time * flashHz) % 2 === 0;
    this.police.red.emissiveIntensity = on ? flashAmp : 0.2;
    this.police.blue.emissiveIntensity = on ? 0.2 : flashAmp;
    const glowScale = isPullingUp ? 1.55 : 1.32;
    this.police.redGlow.material.opacity = on ? 0.88 : 0.08;
    this.police.blueGlow.material.opacity = on ? 0.08 : 0.88;
    this.police.redGlow.scale.set(glowScale, glowScale * 0.68, 1);
    this.police.blueGlow.scale.set(glowScale, glowScale * 0.68, 1);
    this.police.tail.emissiveIntensity = damp(this.police.tail.emissiveIntensity, isPullingUp && pu.braking ? 5.2 : 1.4, 14, dt);
    this.police.head.emissiveIntensity = isPullingUp ? 3.2 : 2.2;

    const officer = this.police.officer;
    if (officer) {
      if (isPullingUp) {
        // Пока патруль едет к игроку, инспектор внутри машины
        officer.visible = false;
      } else {
        const frontMode = this.policeStopMode === 'front' && (pu.arrived || this.phase === 'protocol' || this.phase === 'policeOut' || this.phase === 'drive');
        if (frontMode) {
          const departing = this.phase === 'policeOut' || (this.phase === 'drive' && this.s > ps! + 14);
          const targetX = departing ? -1.42 : -1.28;
          const targetRotY = departing ? -0.88 : -0.35;
          if (pu.moving && pu.officerExitT < 1 && !departing) {
            // Плавный выход инспектора из передней двери патруля в чистый просвет перед капотом ДПС (без перекрытия спойлером, L-062)
            pu.officerExitT = Math.min(1, pu.officerExitT + dt / 0.58);
            const raw = clamp((pu.officerExitT - 0.14) / 0.86, 0, 1);
            if (raw <= 0) {
              officer.visible = false;
            } else {
              const e = smoothstep(0, 1, raw);
              officer.visible = true;
              const sc = lerp(0.84, 1.0, smoothstep(0, 0.35, raw));
              officer.scale.set(sc, sc, sc);
              const bob = Math.abs(Math.sin(e * Math.PI * 3)) * 0.045 * (1 - e);
              officer.position.set(lerp(-0.88, targetX, e), bob, lerp(1.15, 2.65, e));
              officer.rotation.y = lerp(-Math.PI * 0.44, targetRotY, e);
            }
          } else {
            officer.visible = true;
            officer.scale.set(1, 1, 1);
            if (officer.position.z < 0) {
              officer.position.set(targetX, 0, 2.65);
              officer.rotation.y = targetRotY;
            } else {
              officer.position.y = damp(officer.position.y, 0, 12, dt);
              officer.position.x = damp(officer.position.x, targetX, 3.2, dt);
              officer.rotation.y = damp(officer.rotation.y, targetRotY, 3.6, dt);
            }
          }
        } else {
          // Классическая стойка сзади патруля (при остановке сзади или ожидании)
          officer.visible = true;
          officer.scale.set(1, 1, 1);
          const departing = this.phase === 'policeOut' || this.s > ps! - 9.0;
          const targetX = departing ? -1.40 : -1.24;
          const targetRotY = departing ? Math.PI + 0.88 : Math.PI + 0.36;
          if (officer.position.z > 0) {
            officer.position.set(targetX, 0, -4.15);
            officer.rotation.y = targetRotY;
          } else {
            officer.position.y = 0;
            officer.position.x = damp(officer.position.x, targetX, 3.2, dt);
            officer.rotation.y = damp(officer.rotation.y, targetRotY, 3.6, dt);
          }
        }
      }
    }
  }

  /** Подписать протокол и уехать. */
  leavePolice() {
    if (this.phase !== 'protocol') return;
    this.mergeStarted = false;
    this.phase = 'policeOut';
    this.policeZoneState = 'none';
    this.dpsPullUp.active = false;
    this.policeFine = 0;
    this.policePaid = 0;
    this.policeDebt = 0;
    if (!this.insurance.osago) {
      // Протокол за отсутствие полиса уже подписан — до конца года не останавливают.
      this.policeDays = [];
      this.policeIndex = 0;
    }
  }

  /** Полный сброс состояния погони (конец заезда, рестарт, выход в гараж, смена года без активной погони). */
  stopChase() {
    this.chase.active = false;
    this.chase.offered = false;
    this.chase.peak = 0;
    this.chase.slow = 0;
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chase.stage = 'idle';
    this.chaseCrashes = 0;
    this.policeHitCooldown = 0;
    this.traffic.setPoliceBlocker(false);
    if (this.chaseCar) this.chaseCar.vis.root.visible = false;
  }

  /** Продолжить путь после 1-го или 2-го задержания (когда полиция отпустила со штрафами): патруль плавно уезжает вперёд. */
  resumeAfterCaught() {
    if (this.phase !== 'caught') return;
    this.chase.active = false;
    this.chase.offered = false;
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chase.stage = 'departing';
    this.chase.carV = Math.max(this.chase.carV, 8);
    this.chaseCrashes = 0;
    this.policeHitCooldown = 0;
    this.traffic.setPoliceBlocker(false);
    this.policeS = null;
    // Не ставим новый пост в ближайшие 25 игровых дней, чтобы не поймали повторно через пару секунд
    while (this.policeIndex < this.policeDays.length && this.policeDays[this.policeIndex] < this.insuranceDays + 25) {
      this.policeIndex++;
    }
    this.phase = 'drive';
    this.v = Math.max(this.v, 6);
  }

  /** Игрок решил остановиться: плавно съезжаем на обочину за патрулём, затем протокол. */
  stopAtPolice() {
    if (this.phase === 'protocol' || this.phase === 'policeIn') return;
    this.chase.offered = true;
    this.policeStopMode = 'rear';
    this.dpsPullUp.active = false;
    const targetS = this.policeS === null ? null : this.policeS - POLICE_STOP_GAP_M;
    this.policeTargetStopS = targetS;
    const left = targetS === null ? Infinity : targetS - this.s;
    if (left > 2 && this.v > 1) {
      this.phase = 'policeIn';
      this.pullOverD = this.d;
      return;
    }
    // Уже у патруля или стоим — встаём на обочину сразу.
    this.d = this.world.path.layoutAt(this.s, this.layoutTmp).shoulderOffset;
    this.enterProtocol();
  }

  /** Игрок решил уехать: патруль бросается вдогонку. */
  startChase() {
    if (this.chase.active) return;
    this.chase.active = true;
    this.chase.offered = true;
    // Сохраняем скорость, с которой игрок подъехал к патрулю.
    this.v = Math.max(this.v, this.checkSpeed);
    this.chase.peak = this.v;
    this.chase.slow = 0;
    this.chaseCrashes = 0;
    this.policeHitCooldown = 0;
    this.traffic.setPoliceBlocker(false);
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chase.stage = 'pursuit';
    this.chase.carS = Math.max(0, this.s - 15);
    this.chase.carD = this.d;
    this.chase.carV = this.v;
    this.chase.carDv = 0;
    if (!this.chaseCar) {
      this.chaseCar = this.traffic.assets.createPolice(false);
      this.scene.add(this.chaseCar.vis.root);
    }
    this.chaseCar!.vis.root.visible = true;
    this.placeChaseCar(this.chase.carS, this.chase.carD, 0, 0);
    this.onChase?.();
  }

  private buildCaughtOutcome(): CaughtOutcome {
    this.policeCaughtCount++;
    const catchNo = this.policeCaughtCount;
    const hadCrash = this.chaseCrashes > 0;
    const arrested = hadCrash || catchNo >= 3;
    const reason: CaughtOutcome['reason'] = hadCrash
      ? 'crash'
      : catchNo >= 3
        ? 'third_catch'
        : catchNo === 1
          ? 'first_fine'
          : 'second_fine';
    let chaseFine = 0;
    let noOsagoFine = 0;
    if (!arrested) {
      chaseFine = catchNo === 1 ? getChaseFineFirst() : getChaseFineSecond();
      noOsagoFine = this.insurance.osago ? 0 : getPoliceFine();
      const total = chaseFine + noOsagoFine;
      this.coins -= total;
    }
    const outcome: CaughtOutcome = {
      arrested,
      reason,
      catchNo,
      chaseCrashes: this.chaseCrashes,
      chaseFine,
      noOsagoFine,
      totalFine: chaseFine + noOsagoFine,
      debtAfter: this.coins < 0 ? -this.coins : 0,
    };
    // При аресте (конец заезда) немедленно гасим флаг активной погони, чтобы таймеры HUD не возвращали баннер погони.
    if (arrested) {
      this.chase.active = false;
      this.endReason = 'arrest';
    }
    this.lastCaughtOutcome = outcome;
    return outcome;
  }

  private updateChase(dt: number, time: number) {
    const c = this.chase;
    if (this.phase === 'yearBreak') {
      if (!c.active && c.stage !== 'idle') this.stopChase();
      return;
    }
    // Патруль физически объезжает трафик и плавно уезжает вперёд после того, как отпустил игрока со штрафами
    if (c.stage === 'departing') {
      const step = this.traffic.planPoliceCarStep(c.carS, c.carD, c.carV, 40, this.playerState(), true);
      const accel = step.targetV > c.carV ? 9.5 : 16;
      c.carV = clamp(c.carV + clamp(step.targetV - c.carV, -accel * dt, accel * dt), 0, 42);
      c.carS += c.carV * dt;
      const latErr = step.targetD - c.carD;
      c.carDv = damp(c.carDv, clamp(latErr * 4.5, -5.8, 5.8), 10, dt);
      c.carD += c.carDv * dt;
      const yaw = clamp(Math.atan2(c.carDv, Math.max(c.carV, 4)), -0.22, 0.22);
      this.placeChaseCar(c.carS, c.carD, yaw, time);
      if (c.carS > this.s + 135 || c.carS < this.s - 95) {
        c.stage = 'idle';
        if (this.chaseCar) this.chaseCar.vis.root.visible = false;
      }
      return;
    }
    if (c.stage === 'overtaking') {
      // Фаза 1 задержания: патруль физически обгоняет игрока по гарантированно свободной полосе (зазор >= 3.0 м, 0 пересечений!)
      this.traffic.clearCorridorForPoliceStop(this.s + 12, this.d);
      const targetS = this.s + 9.4;
      const desiredV = Math.max(this.v + 16.5, 25);
      c.carV = damp(c.carV, desiredV, 7.2, dt);
      c.carS += c.carV * dt;
      // Держим чистый боковой зазор в соседней полосе, пока не выедем вперёд игрока
      const latTarget = c.passD;
      const latErr = latTarget - c.carD;
      c.carDv = damp(c.carDv, clamp(latErr * 5.2, -6.2, 6.2), 11, dt);
      c.carD += c.carDv * dt;
      const yaw = clamp(Math.atan2(c.carDv, Math.max(c.carV, 4)), -0.22, 0.22);
      this.placeChaseCar(c.carS, c.carD, yaw, time);
      if (c.carS >= targetS) {
        c.stage = 'stopping';
        c.stopD = this.d;
        // Плавно согласуем скорость на входе в совместное торможение, чтобы машины остановились рядом (~8–10 м)
        c.carV = Math.min(c.carV, Math.max(this.v + 3.5, 13));
      }
      return;
    }
    if (c.stage === 'stopping') {
      // Фаза 2 задержания: патруль выезжает в полосу прямо перед игроком, и обе машины синхронно тормозят вместе до 0!
      this.traffic.clearCorridorForPoliceStop(c.carS, c.stopD);
      const latErr = c.stopD - c.carD;
      c.carDv = damp(c.carDv, clamp(latErr * 5.2, -5.0, 5.0), 10, dt);
      c.carD += c.carDv * dt;
      // Патруль тормозит синхронно с игроком, оставаясь минимум в 7.6 м впереди (0 касаний бамперами!)
      const gap = c.carS - this.s;
      const brakeDecel = gap < 8.4 ? 8.5 : 13.5;
      c.carV = Math.max(0, c.carV - brakeDecel * dt);
      c.carS = Math.max(this.s + 7.6, c.carS + c.carV * dt);
      const yaw = clamp(Math.atan2(c.carDv, Math.max(c.carV, 4)), -0.18, 0.18);
      this.placeChaseCar(c.carS, c.carD, yaw, time);
      if (c.carV <= 0.08 && this.v <= 0.08 && Math.abs(c.carD - c.stopD) < 0.25) {
        c.carV = 0;
        c.carDv = 0;
        c.carD = c.stopD;
        this.v = 0;
        c.stage = 'stopped';
        c.catchT = 0;
        this.placeChaseCar(c.carS, c.carD, 0, time);
      }
      return;
    }
    if (c.stage === 'stopped') {
      c.catchT += dt;
      this.placeChaseCar(c.carS, c.carD, 0, time);
      if (c.catchT > 0.35 && !c.done) {
        c.done = true;
        const outcome = this.buildCaughtOutcome();
        this.onCaught?.(outcome);
      }
      return;
    }
    if (!c.active) return;
    // Проехали стоящий патруль — убираем его из кадра.
    if (this.policeS !== null && this.s > this.policeS + 40) this.policeS = null;
    // Догнали, если скорость просела больше чем на 10 % от лучшей в погоне.
    c.peak = Math.max(c.peak, this.v);
    c.slow = this.v < c.peak * 0.9 ? c.slow + dt : 0;
    if (c.slow > 0.55) {
      c.stage = 'overtaking';
      c.catchT = 0;
      c.passD = this.traffic.pickClearOvertakeX(this.playerState());
      c.stopD = this.d;
      c.carS = Math.min(c.carS, this.s - 8.5);
      c.carV = Math.max(this.v + 6, 18);
      this.phase = 'caught';
      this.traffic.clearCorridorForPoliceStop(this.s + 12, this.d);
      return;
    }
    // В фазе преследования держим патруль сзади на безопасной свободной траектории (без прохода сквозь трафик)
    const chaseTargetS = Math.max(0, this.s - 14);
    const chaseStep = this.traffic.planPoliceCarStep(c.carS, c.carD, c.carV, this.v + 6, this.playerState(), false, this.d);
    const desiredCarS = chaseStep.blocked ? c.carS + Math.min(this.v, chaseStep.targetV) * dt : damp(c.carS, chaseTargetS, 8, dt);
    c.carS = Math.min(desiredCarS, this.s - 7.5);
    c.carDv = damp(c.carDv, clamp((chaseStep.targetD - c.carD) * 4.2, -5.5, 5.5), 10, dt);
    c.carD += c.carDv * dt;
    c.carV = Math.max(0, Math.min(this.v, chaseStep.targetV));
    const yaw = clamp(Math.atan2(c.carDv, Math.max(this.v, 6)), -0.18, 0.18);
    this.placeChaseCar(c.carS, c.carD, yaw, time);
  }

  /** Твёрдая физическая коллизия игрока с уезжающим/преследующим патрулём и стоящим постом ДПС (0 проезда насквозь!). */
  private collideWithPolice(dt: number, canCrash: boolean) {
    this.policeHitCooldown = Math.max(0, this.policeHitCooldown - dt);
    if (!canCrash) return;
    const polL = 4.95;
    const polW = 2.0;

    const resolveAgainst = (polS: number, polD: number, polV: number, isChase: boolean) => {
      const ds = polS - this.s;
      const dd = polD - this.d;
      const ox = (polL + this.car.length) * 0.5 - Math.abs(ds);
      const oy = (polW + this.car.width) * 0.5 - 0.12 - Math.abs(dd);
      if (ox <= 0 || oy <= 0) return;

      const side = oy < ox * 0.6;
      const sideSign = dd < 0 ? -1 : 1;
      if (side) {
        const pushDir = dd >= 0 ? -1 : 1;
        this.d += pushDir * (oy + 0.14);
        this.v *= 0.88;
        const layout = this.world.path.layoutAt(this.s, this.layoutTmp);
        const targetX = clamp(this.d + pushDir * 1.4, -layout.halfWidth + 1.0, layout.halfWidth - 1.0);
        this.lane = this.laneForX(layout.mode, targetX);
        this.dv = pushDir * Math.max(2.6, Math.abs(this.dv) * 0.45);
        this.latAcc *= -0.35;
      } else {
        this.s += ds >= 0 ? -(ox + 0.25) : (ox + 0.25);
        this.v = ds >= 0 ? Math.min(this.v, Math.max(0, polV - 3)) : Math.max(this.v, polV + 2);
        if (isChase && ds >= 0) this.chase.carV = Math.min(42, this.chase.carV + 2.5);
      }
      this.placeCar(0);

      if (this.policeHitCooldown <= 0) {
        this.policeHitCooldown = 1.1;
        const severity = side ? 0.35 : clamp(Math.abs(this.v - polV) / 15, 0.28, 1);
        this.crash({ severity, side, sideSign, fault: 'player' });
      }
    };

    if (this.chaseCar?.vis.root.visible && (this.chase.stage === 'departing' || this.chase.stage === 'pursuit')) {
      resolveAgainst(this.chase.carS, this.chase.carD, this.chase.carV, true);
    }
    if (this.policeS !== null && this.police?.vis.root.visible && this.phase === 'drive') {
      const pHalf = this.world.path.halfWidthAt(this.policeS);
      resolveAgainst(this.policeS, pHalf - 0.85, 0, false);
    }
  }

  private placeChaseCar(s: number, lateral: number, yaw: number, time: number) {
    const car = this.chaseCar;
    if (!car) return;
    const f = this.world.path.frame(s, this.auxFrame);
    const half = this.world.path.halfWidthAt(s);
    const crown = 0.07 * (1 - Math.min(1, (lateral / half) ** 2));
    car.vis.root.position.copy(f.pos).addScaledVector(f.right, lateral).addScaledVector(f.up, crown);
    this._f.copy(f.fwd).applyAxisAngle(f.up, -yaw);
    this._x.crossVectors(f.up, this._f).normalize();
    this._m.makeBasis(this._x, f.up, this._f);
    car.vis.root.quaternion.setFromRotationMatrix(this._m);
    const on = Math.floor(time * 8) % 2 === 0;
    car.red.emissiveIntensity = on ? 9.5 : 0.2;
    car.blue.emissiveIntensity = on ? 0.2 : 9.5;
    car.redGlow.material.opacity = on ? 0.92 : 0.08;
    car.blueGlow.material.opacity = on ? 0.08 : 0.92;
    car.redGlow.scale.set(1.55, 1.05, 1);
    car.blueGlow.scale.set(1.55, 1.05, 1);
  }

  private repairValue(pct: number) { return Math.ceil(pct / 10 - 1e-6) * this.repairPrice; }

  /** Сколько % кузова сейчас можно бесплатно восстановить по направлению ОСАГО (ПВУ). */
  get availablePvuRepair() {
    return Math.min(this.osagoRepairCredit, Math.max(0, 100 - this.health));
  }

  /** Остаток агрегатного лимита каско в монетах (Infinity, если каско без агрегатного лимита; 0, если каско нет). */
  get kaskoLimitRemaining(): number {
    if (!this.insurance.kasko) return 0;
    if (!this.insurance.kaskoAggregateLimit) return Infinity;
    return Math.max(0, Math.floor(this.insurance.kaskoLimitLeft ?? 0));
  }

  /** Есть ли ещё доступное покрытие каско (безлимитное или остаток агрегатного лимита > 0). */
  get hasKaskoCoverage(): boolean {
    return this.insurance.kasko && this.kaskoLimitRemaining > 0;
  }

  /** Цена ремонта на pct процентов с учётом направления ОСАГО и (агрегатного) лимита КАСКО. */
  repairCost(pct: number) {
    const paidPct = Math.max(0, pct - this.availablePvuRepair);
    if (paidPct <= 0) return 0;
    const rawValue = this.repairValue(paidPct);
    if (!this.insurance.kasko) return rawValue;
    if (!this.insurance.kaskoAggregateLimit) return 0;
    return Math.max(0, rawValue - this.kaskoLimitRemaining);
  }

  /** Расход заряда на км с учётом скорости (квадратичный рост с темпом). */
  get chargePerKm() {
    return chargePerKmForPace(this.pace);
  }

  /** Цена ремонта за 10 % с учётом года: с каждым годом дороже. */
  get repairPrice() {
    return getRepairPriceBase() + (this.yearNo - 1);
  }

  /** Цена зарядки на pct процентов в автосервисе. */
  chargeCost(pct: number) { return Math.ceil(pct / 10 - 1e-6) * getChargePrice(); }

  /** Зарядить батарею до pct процентов (шагами по 10 %, сколько хватит монет). Возвращает добавленные %. */
  charge(pct: number): number {
    let want = Math.min(pct, 100 - this.fuel);
    if (want <= 0) return 0;
    const spendable = Math.max(0, this.coins);
    const price = getChargePrice();
    want = Math.min(want, Math.floor(spendable / price) * 10);
    if (want <= 0) return 0;
    const value = this.chargeCost(want);
    this.coins -= value;
    this.payouts.ownService += value;
    this.fuel = Math.min(100, this.fuel + want);
    return want;
  }

  /** Отремонтировать до pct процентов (сначала по направлению ОСАГО, затем КАСКО в пределах лимита или монеты). */
  repair(pct: number): number {
    const need = Math.max(0, 100 - this.health);
    let want = Math.min(pct, need);
    if (want <= 0) return 0;
    const pvuMax = this.availablePvuRepair;
    const pvuUse = Math.min(want, pvuMax);
    let rest = want - pvuUse;
    if (rest > 0) {
      const spendable = Math.max(0, this.coins);
      const limitLeft = this.kaskoLimitRemaining;
      if (!this.insurance.kasko) {
        rest = Math.min(rest, Math.floor(spendable / this.repairPrice) * 10);
      } else if (this.insurance.kaskoAggregateLimit) {
        const totalBudget = limitLeft + spendable;
        const maxSteps = Math.floor(totalBudget / this.repairPrice);
        rest = Math.min(rest, maxSteps * 10);
      }
    }
    const total = pvuUse + rest;
    if (total <= 0) return 0;
    if (pvuUse > 0) {
      this.osagoRepairCredit = Math.max(0, this.osagoRepairCredit - pvuUse);
      this.payouts.osago += this.repairValue(pvuUse);
    }
    if (rest > 0) {
      const value = this.repairValue(rest);
      if (this.insurance.kasko) {
        if (this.insurance.kaskoAggregateLimit) {
          const covered = Math.min(value, this.kaskoLimitRemaining);
          const ownPay = value - covered;
          if (covered > 0) {
            this.insurance.kaskoLimitLeft = Math.max(0, (this.insurance.kaskoLimitLeft ?? 0) - covered);
            this.payouts.kasko += covered;
            this.kaskoRepairUsed = true;
          }
          if (ownPay > 0) {
            this.coins -= ownPay;
            this.payouts.ownService += ownPay;
          }
        } else {
          this.payouts.kasko += value;
          this.kaskoRepairUsed = true;
        }
      } else {
        this.coins -= value;
        this.payouts.ownService += value;
      }
    }
    this.health = Math.min(100, this.health + total);
    return total;
  }

  /** Расчёт ремонта кузова до 100 % на экране продления (перед оформлением КАСКО). */
  renewalRepairQuote(ratePer10Pct = this.repairPrice) {
    const need = Math.max(0, Math.round(100 - this.health));
    const pvuPct = Math.min(Math.round(this.osagoRepairCredit), need);
    const paidPct = Math.max(0, need - pvuPct);
    const cost = paidPct > 0 ? Math.ceil(paidPct / 10 - 1e-6) * ratePer10Pct : 0;
    return { need, pvuPct, paidPct, cost };
  }

  /** Выполнить ремонт кузова до 100 % на экране продления (за счёт ПВУ и/или кошелька). */
  applyRenewalRepair(walletCoins: number, ratePer10Pct = this.repairPrice): { ok: boolean; cost: number; pvuUsed: number } {
    const q = this.renewalRepairQuote(ratePer10Pct);
    if (q.need <= 0) return { ok: true, cost: 0, pvuUsed: 0 };
    if (walletCoins < q.cost) return { ok: false, cost: q.cost, pvuUsed: 0 };
    if (q.pvuPct > 0) {
      this.osagoRepairCredit = Math.max(0, this.osagoRepairCredit - q.pvuPct);
      this.payouts.osago += Math.ceil(q.pvuPct / 10 - 1e-6) * ratePer10Pct;
    }
    if (q.cost > 0) {
      this.payouts.ownService += q.cost;
    }
    this.health = 100;
    return { ok: true, cost: q.cost, pvuUsed: q.pvuPct };
  }

  get assistanceCost() {
    const tow = getTowPrice();
    if (!this.insurance.kasko) return tow;
    if (!this.insurance.kaskoAggregateLimit) return 0;
    return Math.max(0, tow - this.kaskoLimitRemaining);
  }

  get assistanceMinimumCost() {
    const tow = getTowPrice();
    const minRepairRaw = this.availablePvuRepair >= 10 ? 0 : this.repairPrice;
    if (!this.insurance.kasko) return tow + minRepairRaw;
    if (!this.insurance.kaskoAggregateLimit) return 0;
    return Math.max(0, tow + minRepairRaw - this.kaskoLimitRemaining);
  }

  get assistanceDestination() { return this.world.path.nearestExit(this.s); }

  /** Эвакуация не добавляет километраж и сохраняет состояние машины. */
  towToService(): boolean {
    if (this.phase !== 'stopped' || this.endReason !== 'wreck') return false;
    if (this.assistanceMinimumCost > 0 && this.coins < this.assistanceMinimumCost) return false;
    const exit = this.assistanceDestination;
    const tow = getTowPrice();
    if (this.insurance.kasko) {
      if (this.insurance.kaskoAggregateLimit) {
        const covered = Math.min(tow, this.kaskoLimitRemaining);
        const ownPay = tow - covered;
        if (covered > 0) {
          this.insurance.kaskoLimitLeft = Math.max(0, (this.insurance.kaskoLimitLeft ?? 0) - covered);
          this.payouts.kasko += covered;
          this.kaskoRepairUsed = true;
        }
        if (ownPay > 0) {
          this.coins -= ownPay;
          this.payouts.ownService += ownPay;
        }
      } else {
        this.payouts.kasko += tow;
        this.kaskoRepairUsed = true;
      }
    } else {
      this.coins -= tow;
      this.payouts.ownService += tow;
    }
    this.pitExit = exit;
    this.s = exit.sStop;
    this.lane = 2;
    this.d = this.laneOffset();
    this.v = this.dv = 0;
    this.headOnWreck = false;
    this.hasHeadOnSteam = false;
    this.headOnImpactYaw = 0;
    this.phase = 'refuel';
    this.placeCar(0);
    this.world.prime(this.s, this.car.root.position);
    this.traffic.populate(this.playerState(), this.odometer);
    this.updateSun();
    this.snapCamera();
    this.updateFar(0);
    this.onStation?.(exit.kind);
    return true;
  }

  /** Уехать от колонки/сервиса. */
  leaveStation() {
    if (this.phase !== 'refuel' || this.fuel <= 0 || this.health <= 0) return false;
    this.endReason = null;
    this.headOnWreck = false;
    this.headOnStopT = 0;
    this.headOnImpactYaw = 0;
    this.hasHeadOnSteam = false;
    this.mergeStarted = false;
    this.phase = 'pitOut';
    return true;
  }

  /** Можно ли сейчас перестроиться на съезд (полоса открыта впереди и бокс ещё не проехали). */
  get exitOpen() {
    const p = this.world.path;
    const ex = p.exitNear(this.s, 75);
    return ex !== null && this.s < ex.sStop - 18
      && p.extraAt(this.s + 40) > EXIT_W * 0.8 && p.extraAt(this.s + 90) > EXIT_W * 0.8;
  }

  /** Расстояние до ближайшей колонки впереди, м. */
  get nextServiceDist() { return this.world.path.nextExit(this.s).sStop - this.s; }
  get nextExitStartDist() { return this.world.path.nextExit(this.s).s0 - this.s; }
  get nextExitKind(): ExitKind { return this.world.path.nextExit(this.s).kind; }

  private playerState(): PlayerState {
    const p = this.player;
    p.s = this.s; p.v = this.v; p.d = this.d; p.lane = this.lane;
    const curLayout = this.world.path.layoutAt(this.s, this.layoutTmp);
    const mergeId = this.rightmostForwardLane(curLayout.mode);
    p.mergeLane = this.leavingStop && this.lane === mergeId ? mergeId : undefined;
    p.mergeX = this.leavingStop && this.lane === mergeId ? this.laneOffsetFor(mergeId, curLayout) : undefined;
    p.holdingLane = Math.abs(this.d - this.laneOffset()) < 0.72 && Math.abs(this.dv) < 1.8;
    p.health = this.health;
    p.policeS = this.policeS;
    p.pullingOver = this.phase === 'policeIn' || this.phase === 'empty';
    p.pullOverTargetX = p.pullingOver ? curLayout.shoulderOffset : undefined;
    return p;
  }

  /** Удар о машину трафика: потеря скорости, отброс, встряска, искры и аварийка. */
  private crash(e: CrashEvent) {
    if (this.phase !== 'drive' && this.phase !== 'pitOut' && this.phase !== 'policeOut') return;
    const fault: 'player' | 'npc' = e.fault === 'npc' ? 'npc' : 'player';
    this.crashes++;
    if (fault === 'npc') {
      this.victimCrashes++;
    } else {
      this.safeStreakDays = 0;
      this.safeStreakStep = 0;
    }
    if (this.chase.active) this.chaseCrashes++;
    this.shakeAmp = 0.35 + e.severity * 0.65;
    this.pitchV += (e.side ? 0 : 0.5) * e.severity;
    this.rollV += (e.side ? 0.9 : 0.25) * (Math.random() - 0.5) * 2;
    this.blinkerMode = 2;
    this.blinkerTimer = 2.6;
    if (!e.side && e.severity > 0.55 && !this.reducedMotion) this.hitstopT = 0.028;
    const sideSign = e.sideSign ?? (Math.random() < 0.5 ? -1 : 1);
    this.vfx.emitCrashSparks(this.car.root.position, this.frame.fwd, this.frame.right, this.v, e.severity, sideSign);
    if (e.headOn) {
      // Лобовое столкновение «лоб в лоб»: 0 отпрыгивания, жёсткая остановка бампер-к-бамперу, осколки, искры и пар из-под капотов!
      this.headOnWreck = true;
      this.headOnStopT = 0;
      this.v = 0;
      this.dv = 0;
      this.latAcc = 0;
      this.phase = 'wrecked';
      this.headOnImpactYaw = -(sideSign) * 0.13;
      this.headOnContactS = e.contactS ?? (this.s + this.car.length * 0.5);
      this.headOnContactD = e.contactD ?? this.d;
      this.hasHeadOnSteam = true;
      this.shakeAmp = 1.45;
      this.pitchV += 1.4;
      this.rollV += sideSign * 0.85;
      if (!this.reducedMotion) this.hitstopT = 0.052;
      const cf = this.world.path.frame(this.headOnContactS, this.auxFrame);
      this.headOnSteamPos.copy(cf.pos).addScaledVector(cf.right, this.headOnContactD);
      this.vfx.emitHeadOnImpact(this.headOnSteamPos, this.frame.fwd, this.frame.right, e.impactSpeed ?? (this.v + 25));
      const ownDamage = this.health;
      this.health = 0;
      const thirdPartyDamage = 40;
      const covered = this.insurance.osago;
      if (covered) {
        this.payouts.osago += thirdPartyDamage;
      } else {
        this.coins -= thirdPartyDamage;
        this.payouts.ownVictims += thirdPartyDamage;
      }
      this.onDamage?.({
        ownDamage,
        thirdPartyDamage,
        healthDamage: 0,
        paidToVictim: thirdPartyDamage,
        covered,
        fault: 'player',
        pvuCredit: 0,
        knockedMoto: false,
        headOn: true,
        debtAfter: this.coins < 0 ? -this.coins : 0,
      });
      this.onCrash?.(e);
      return;
    }
    const ownDamage = Math.min(this.health, Math.round(e.side ? 12 + 10 * e.severity : 12 + 23 * e.severity));
    this.health -= ownDamage;
    if (fault === 'npc') {
      const covered = this.insurance.osago;
      const pvuCredit = covered ? ownDamage : 0;
      if (pvuCredit > 0) {
        this.osagoRepairCredit = Math.min(100, this.osagoRepairCredit + pvuCredit);
      }
      this.onDamage?.({
        ownDamage,
        thirdPartyDamage: 0,
        healthDamage: 0,
        paidToVictim: 0,
        covered,
        fault: 'npc',
        pvuCredit,
        knockedMoto: false,
        headOn: false,
        debtAfter: this.coins < 0 ? -this.coins : 0,
      });
      this.onCrash?.(e);
      return;
    }
    const vehicleDamage = Math.round(e.side ? 4 + 10 * e.severity : 5 + 25 * e.severity);
    const healthDamage = e.knockedMoto ? MOTO_HEALTH_COMPENSATION : 0;
    const thirdPartyDamage = vehicleDamage + healthDamage;
    const covered = this.insurance.osago;
    if (covered) {
      this.payouts.osago += thirdPartyDamage;
    } else {
      this.coins -= thirdPartyDamage;
      this.payouts.ownVictims += thirdPartyDamage;
    }
    this.onDamage?.({
      ownDamage,
      thirdPartyDamage,
      healthDamage,
      paidToVictim: thirdPartyDamage,
      covered,
      fault: 'player',
      pvuCredit: 0,
      knockedMoto: Boolean(e.knockedMoto),
      headOn: false,
      debtAfter: this.coins < 0 ? -this.coins : 0,
    });
    this.onCrash?.(e);
  }

  private _camUp = new THREE.Vector3(0, 1, 0);
  private _audioFwd = new THREE.Vector3();
  private readonly _audioSlots: SpatialTrafficSlot[] = Array.from({ length: 6 }, () => ({
    id: -1, kind: 'car', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, distSq: Infinity,
  }));
  private readonly _hornLookup = (
    id: number,
    outPos: { x: number; y: number; z: number },
    outVel: { x: number; y: number; z: number },
  ) => this.traffic.findVehicleKinematics(id, outPos, outVel);

  /** Синхронизирует 3D-слушатель камеры, 6 ближайших машин трафика, встречные гудки и сирену (zero-alloc). */
  syncSpatialAudio(audio: GameAudio, active: boolean) {
    const camPos = this.camera.position;
    this.camera.getWorldDirection(this._audioFwd);
    const up = this.camera.up;
    const camVx = this.frame.fwd.x * this.v;
    const camVy = this.frame.fwd.y * this.v;
    const camVz = this.frame.fwd.z * this.v;
    const slotCount = active
      ? this.traffic.collectSpatialAudio(camPos.x, camPos.y, camPos.z, this._audioSlots, this._audioSlots.length)
      : 0;
    const chasePos = this.chase.active && this.chaseCar?.vis.root.visible
      ? this.chaseCar.vis.root.position
      : null;
    audio.updateSpatial(
      active,
      camPos.x, camPos.y, camPos.z,
      this._audioFwd.x, this._audioFwd.y, this._audioFwd.z,
      up.x, up.y, up.z,
      camVx, camVy, camVz,
      this._audioSlots,
      slotCount,
      this._hornLookup,
      chasePos,
    );
  }

  private applyCamera(time: number) {
    const p = this.car.root.position;
    // камера немного отстаёт по поперечному смещению машины и слегка реагирует на газ/тормоз
    this.camera.position.copy(p).add(this.camOffset).addScaledVector(this.frame.fwd, this.camKick);
    const shake = (smoothstep(35, 58, this.v) * 0.012 + this.shakeAmp * 0.08
      + (this.lastHardBrake ? 0.022 : 0)
      + this.shoulderRoughness * smoothstep(0, SHOULDER_SPEED, this.v) * 0.014) * this.shakeScale;
    this.camera.position.y += Math.sin(time * 23.1) * shake + Math.sin(time * 31.7) * shake * 0.6;
    this.camera.position.x += Math.sin(time * 19.3) * shake * 0.5;
    // лёгкий крен горизонта камеры в сторону манёвра и виража
    this._camUp.set(0, 1, 0);
    if (Math.abs(this.camRoll) > 1e-4) {
      this._camUp.applyAxisAngle(this.frame.fwd, this.camRoll);
    }
    this.camera.up.copy(this._camUp);
    this.camera.lookAt(this._look.copy(p).add(this.camLook));
  }

  /** Разовая предкомпиляция всех шейдеров сцены (VFX, трафик, монеты, море) на экране загрузки — 0 фризов в заезде! */
  precompileShaders(gl: THREE.WebGLRenderer) {
    const prevTraffic = this.traffic.group.visible;
    const prevCoins = this.roadCoins.group.visible;
    const prevSea = this.sea.visible;
    this.traffic.group.visible = true;
    this.roadCoins.group.visible = true;
    this.sea.visible = true;
    this.vfx.setPrecompileVisible(true);
    gl.compile(this.scene, this.camera);
    this.vfx.setPrecompileVisible(false);
    this.traffic.group.visible = prevTraffic;
    this.roadCoins.group.visible = prevCoins;
    this.sea.visible = prevSea;
  }

  resize(aspect: number, previewLeft?: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.previewing) {
      this.previewLeft = previewLeft;
      this.frameRoadPreview();
    }
  }

  /** Освобождает ресурсы сцены: выгрузка страницы или пересоздание заезда. */
  dispose() {
    this.vfx.dispose();
    this.world.dispose();
    this.traffic.assets.dispose();
    this.scene.environment?.dispose();
    this.scene.environment = null;
    disposeObject(this.scene);
    this.scene.clear();
    this.waterNormal.dispose();
  }
}
