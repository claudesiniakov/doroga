import * as THREE from 'three';
import { disposeObject } from './dispose';
import { RoadWorld, RoadFrame, makeRoadMaterials, EXIT_W, Exit, ExitKind } from './road';
import { ROAD, makeRoadTextures, makeGroundTextures, makeGravelTextures, makeSandTextures, makeWaterNormal, type DriveTextures } from './textures';
import { CarModel, CarConfig } from './loft';
import { Traffic, PlayerState, CrashEvent, PassByEvent } from './traffic';
import { TrafficAssets } from './traffic-models';
import { mountainPanorama, cloudDome, stylizedSkyDome, type MountainUniforms, type CloudUniforms, type SkyDomeUniforms } from './props';
import { updateStylizedSeason } from './stylized-lighting';
import { clamp, damp, lerp, smoothstep } from './noise';
import { RoadCoins, type RoadPickup, type RoadPickupKind } from './road-coins';
import { DriveVfx, type VfxQuality } from './vfx';
import { START_COINS, DAYS_PER_SECOND, CHARGE_PER_KM, CHARGE_PRICE, REPAIR_PRICE, POLICE_FINE, ROADSIDE_ASSISTANCE_PRICE } from './drive-rules';

export interface DriveInput {
  throttle: number;
  brake: number;
  /** -1 / +1 — однократная смена полосы влево/вправо в этом кадре. */
  laneShift: number;
}

const SUN_ELEVATION = 16.5;  // градусы — золотой час: длинные выразительные тени поперёк дороги и чистый свет на склонах
const SUN_AZIMUTH = -100;    // боковой золотой свет справа-чуть-сзади: освещает корму, белые виллы слева и тянет тени вперёд-влево!
const SKY_SUN_AZIMUTH = -52; // закатный ореол неба и солнечная дорожка на море — спереди-справа над горизонтом (как на концептах)
const CRUISE = 25;           // м/с = 90 км/ч
const MIN_SPEED = 11;
// Одна секунда заезда соответствует одному дню невисокосного года.
const MONTH_SECONDS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const INSURANCE_YEAR_DAYS = 365;
const POLICE_APPROACH_RATE = 1.7;
const POLICE_STOP_GAP_M = 12.5;
const LEFT_SHOULDER = -2;
const RIGHT_SHOULDER = 4;
const SHOULDER_OFFSET = ROAD.half - 0.85;
const SHOULDER_SPEED = 15; // м/с = 54 км/ч
/** Стартовая позиция с запасом 210 м дороги позади — без обрыва земли в заставке. */
export const DEFAULT_START_S = 210;

export interface SafeStreakEvent { days: number; bonus: number; }

export class DriveScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 9000);
  readonly world: RoadWorld;
  readonly traffic: Traffic;
  readonly vfx = new DriveVfx();
  crashes = 0;
  onCrash?: (e: CrashEvent) => void;
  onPassBy?: (e: PassByEvent) => void;
  onSafeStreak?: (e: SafeStreakEvent) => void;
  onLaneShift?: (dir: number) => void;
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
    uSeaSunDir: { value: new THREE.Vector3(0.7, 0.25, 0.65) },
  };
  private readonly warmFog = new THREE.Color(0xdec7a6);
  private readonly winterFog = new THREE.Color(0xc4d8ee);
  private readonly bioWeights = { coast: 0, city: 0, suburb: 0, desert: 0, forest: 0 };
  private sea: THREE.Mesh;
  private waterNormal: THREE.Texture;
  private player: PlayerState = { s: 0, v: 0, d: 0, lane: 0, length: 4.5, width: 1.9 };
  private sky!: THREE.Mesh;
  private skyUniforms!: SkyDomeUniforms;
  private sun = new THREE.DirectionalLight(0xffd49e, 4.6);
  private sunDir = new THREE.Vector3();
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
  payouts = { osago: 0, kasko: 0, ownVictims: 0, ownService: 0, hadOsago: false, hadKasko: false };
  private readonly roadCoins: RoadCoins;
  private previewing = false;
  private previewLeft?: number;
  private snowAmount = 0;
  private snowTarget = 0;
  private forcedSnow: boolean | null = null;
  private readonly warmSun = new THREE.Color(0xffd6a8);
  private readonly coldSun = new THREE.Color(0xe6f1ff);

  private updateCalendarSeason(immediate = false) {
    // Снег с ноября: месяцы 10 (ноябрь), 11 (декабрь), 0 (январь), 1 (февраль).
    const winter = this.forcedSnow !== null ? this.forcedSnow : (this.month < 2 || this.month >= 10);
    const season = winter ? 'winter' : this.month < 5 ? 'spring' : this.month < 8 ? 'summer' : 'autumn';
    this.world.setSeason(season);
    this.snowTarget = Number(winter);
    if (immediate) this.applySnow(this.snowTarget);
    this.traffic.motoSeason = !winter;
    this.traffic.summer = season === 'summer';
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
    this.month = date.getMonth();
    this.calendarDay = Math.min(date.getDate(), MONTH_SECONDS[this.month]);
    this.insuranceStartDay = this.calendarDay - 1;
    for (let m = 0; m < this.month; m++) this.insuranceStartDay += MONTH_SECONDS[m];
    this.insuranceDays = 0;
    this.schedulePoliceDays();
    this.updateCalendarSeason(true);
  }

  private advanceCalendar(elapsed: number) {
    const oldDay = Math.floor(this.insuranceDays);
    const deltaDays = elapsed * DAYS_PER_SECOND;
    this.insuranceDays = Math.min(INSURANCE_YEAR_DAYS, this.insuranceDays + deltaDays);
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
        this.onSafeStreak?.({ days, bonus });
      }
    }
    const newDay = Math.floor(this.insuranceDays);
    if (oldDay === newDay) return;
    let day = (this.insuranceStartDay + newDay) % INSURANCE_YEAR_DAYS;
    let month = 0;
    while (day >= MONTH_SECONDS[month]) day -= MONTH_SECONDS[month++];
    this.calendarDay = day + 1;
    if (month !== this.month) {
      this.month = month;
      this.updateCalendarSeason();
    }
  }

  renewInsurance(insurance: DriveScene['insurance'], coins: number) {
    this.insuranceDays = 0;
    this.yearNo++;
    this.traffic.yearNo = this.yearNo;
    this.roadCoins.batteryWeight = Math.max(0.08, 0.32 - 0.04 * (this.yearNo - 1));
    this.insurance = insurance;
    this.schedulePoliceDays();
    this.payouts.hadOsago ||= insurance.osago;
    this.payouts.hadKasko ||= insurance.kasko;
    this.coins = coins;
    this.startS = this.s;
    this.periodStartOdometer = this.odometer;
    this.endReason = null;
    this.crashes = 0;
    this.coinsCollected = 0;
    this.kaskoRepairUsed = false;
    this.policeFine = 0;
    // Патруль прошлого года не переносим: у нового года своё расписание.
    this.policeS = null;
    this.chase.active = false;
    this.chase.offered = false;
    this.chase.peak = 0;
    this.chase.slow = 0;
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chaseCrashes = 0;
    if (this.chaseCar) this.chaseCar.vis.root.visible = false;
    if (this.police) this.police.vis.root.visible = false;
    this.updatePolice(0);
    this.phase = 'drive';
  }
  startCoins = 100;
  startS = DEFAULT_START_S;
  /** Пройдено в этой поездке, м. */
  private periodStartOdometer = 0;
  get tripDone() { return this.odometer - this.periodStartOdometer; }
  get yearProgress() { return clamp(this.insuranceDays / INSURANCE_YEAR_DAYS, 0, 1); }
  get yearDay() { return Math.min(INSURANCE_YEAR_DAYS, Math.floor(this.insuranceDays) + 1); }
  get shoulderFactor() { return this.shoulderRoughness; }
  get snowFactor() { return this.snowAmount; }
  /** Был бесплатный ремонт по КАСКО в этой поездке. */
  kaskoRepairUsed = false;
  // ДПС: без ОСАГО — случайная проверка, не больше одной за заезд
  /** Где стоит патруль (null — в этом заезде проверки нет). */
  /** Номер страхового года в заезде (1, 2, 3…). */
  yearNo = 1;
  policeS: number | null = null;
  policeFine = 0;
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
  onCaught?: () => void;
  readonly chase = { active: false, offered: false, peak: 0, slow: 0, catchT: -1, done: false };
  /** Сколько ДТП случилось уже во время погони — влияет на статью при поимке. */
  chaseCrashes = 0;
  /** Скорость в момент проверки: после «Поехать дальше» её не теряем. */
  private checkSpeed = 0;
  private chaseCar?: { vis: { root: THREE.Group }; red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
  private police!: { vis: { root: THREE.Group }; red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial; officer?: THREE.Group };
  // заряд и деньги
  /** Заряд батареи, 0–100 %. */
  fuel = 0;
  coins = START_COINS;
  get tank() { return 100; }
  // здоровье и страховки
  health = 100;
  insurance = { kasko: false, osago: false, osagoPrice: 10 };
  /** Причина конца заезда. */
  endReason: 'charge' | 'wreck' | 'year' | null = null;
  onStation?: (kind: ExitKind) => void;
  onEmpty?: () => void;
  onYearEnd?: () => void;
  /** Удар: потеря здоровья и (без ОСАГО) списанные монеты. */
  onDamage?: (info: { ownDamage: number; thirdPartyDamage: number; paidToVictim: number; covered: boolean }) => void;
  get stationKind(): ExitKind | null { return this.pitExit?.kind ?? null; }
  private pitExit: Exit | null = null;
  odometer = 0;

  constructor(envGen: THREE.PMREMGenerator, textureSize: number, anisotropy: number, seed: number, precomputed?: DriveTextures) {
    this.scene.name = 'drive';
    // живописный быстрый купол неба + солнце (экономия ~1.5 мс/кадр по сравнению с Rayleigh/Mie Sky.js)
    const phi = THREE.MathUtils.degToRad(90 - SUN_ELEVATION);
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

    // окружение для отражений и рассеянного света — яркий купол неба для чистого перламутра кузова
    const envScene = new THREE.Scene();
    const envSky = stylizedSkyDome(skySunDir, 1000);
    envScene.add(envSky);
    const skyFillDome = new THREE.Mesh(
      new THREE.SphereGeometry(920, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshBasicMaterial({ color: 0xdcecff, side: THREE.BackSide, transparent: true, opacity: 0.42 }),
    );
    envScene.add(skyFillDome);
    const horizonRing = new THREE.Mesh(
      new THREE.CylinderGeometry(880, 880, 180, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe8c8, side: THREE.BackSide, transparent: true, opacity: 0.58 }),
    );
    horizonRing.position.y = 32;
    envScene.add(horizonRing);
    this.scene.environment = envGen.fromScene(envScene, 0.025).texture;
    this.scene.environmentIntensity = 1.22;
    disposeObject(envScene);

    const fogColor = this.warmFog.clone();
    this.scene.fog = new THREE.FogExp2(fogColor, 0.00124);

    // стилизованный слой закатных и зимних облаков (1 draw call)
    this.clouds = cloudDome(skySunDir);
    this.cloudUniforms = this.clouds.userData.cloudUniforms as CloudUniforms;
    this.scene.add(this.clouds);

    // дальний пояс: детализированная бесшовная 360° альпийская панорама (1 draw call, 144 треугольника, Лето ↔ Зима)
    // Высота 790 м идеально обрамляет главный экран (пики целиком видны ниже верхней панели) и даёт просторное небо в заезде!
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
    // чистая небесная подсветка теней — яркое голубое небо + тёплый солнечный отскок земли (никаких провалов в чёрный!)
    this.scene.add(new THREE.HemisphereLight(0xb8dcff, 0x9b8662, 1.52));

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
    this.scene.add(this.traffic.group);
    this.roadCoins = new RoadCoins(this.world.path, seed);
    this.scene.add(this.roadCoins.group);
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
    seaMat.customProgramCacheKey = () => 'living-sea-v3';
    seaMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSeaTime = this.seaUniforms.uSeaTime;
      shader.uniforms.uSeaSnow = this.seaUniforms.uSeaSnow;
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
          uniform vec3 uSeaSunDir;
          varying vec3 vSeaWorldPos;`,
        )
        .replace(
          '#include <alphamap_fragment>',
          `#include <alphamap_fragment>
          vec3 seaMaskRGB = texture2D(alphaMap, vAlphaMapUv).rgb;
          float seaShallow = seaMaskRGB.b;
          float seaShore = seaMaskRGB.r;
          // Живая волновая модуляция оттенка моря + бирюзовое мелководье
          float waveA = sin(vSeaWorldPos.z * 0.14 + vSeaWorldPos.x * 0.08 - uSeaTime * 2.0);
          float waveB = cos(vSeaWorldPos.z * 0.31 - vSeaWorldPos.x * 0.23 + uSeaTime * 1.45);
          float waveC = sin(vSeaWorldPos.x * 0.52 + vSeaWorldPos.z * 0.44 - uSeaTime * 2.5);
          vec3 deepCol = mix(vec3(0.008, 0.095, 0.285), vec3(0.012, 0.068, 0.215), uSeaSnow);
          vec3 shallowCol = mix(vec3(0.022, 0.36, 0.48), vec3(0.055, 0.21, 0.36), uSeaSnow);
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
            // Направленный солнечный блик + тёплая золотистая закатная рябь по гребням волн с любого ракурса
            float sunAlign = max(dot(seaR, uSeaSunDir), 0.0);
            float horizonGlint = pow(1.0 - clamp(dot(seaV, seaN), 0.0, 1.0), 2.8);
            float crestSpark = smoothstep(0.25, 0.92, rA * 0.55 + rB * 0.45);
            float directGlitter = pow(sunAlign, 38.0) * 1.85 + pow(sunAlign, 9.0) * 0.25;
            float sunsetPath = horizonGlint * (0.18 + 0.58 * crestSpark) * smoothstep(0.88, 0.15, seaShore);
            vec3 glitterCol = mix(vec3(1.22, 0.80, 0.42), vec3(1.05, 0.80, 0.78), uSeaSnow);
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

  setSnow(on: boolean) {
    this.forcedSnow = on;
    this.world.setSeason(on ? 'winter' : 'summer');
    this.snowTarget = Number(on);
    this.applySnow(this.snowTarget);
  }

  private applySnow(amount: number) {
    this.snowAmount = amount;
    updateStylizedSeason(amount);
    this.world.mats.setSnow(amount);
    this.world.kit.setTreeSnow(amount);
    this.sun.color.copy(this.warmSun).lerp(this.coldSun, amount);
    this.sun.intensity = lerp(4.6, 3.9, amount);
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) fog.color.copy(this.warmFog).lerp(this.winterFog, amount);
    for (const u of this.mountainUniforms) {
      u.uSnow.value = amount;
      if (fog) u.uFogColor.value.copy(fog.color);
    }
    this.skyUniforms.uSnow.value = amount;
    this.cloudUniforms.uSnow.value = amount;
    this.seaUniforms.uSeaSnow.value = amount;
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
    // Главный экран всегда встречает игрока фирменным закатным летним побережьем (зима приходит в ходе страхового года)
    this.resetCalendar(new Date(2026, 6, 15));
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
    if (this.police) this.police.vis.root.visible = false;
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
    this.chase.active = false;
    this.chase.offered = false;
    this.chase.peak = 0;
    this.chase.slow = 0;
    this.chase.catchT = -1;
    this.chase.done = false;
    this.chaseCrashes = 0;
    this.policeS = null;
    if (this.chaseCar) this.chaseCar.vis.root.visible = false;
    if (this.police) this.police.vis.root.visible = false;
    this.placeCar(0);
    this.car.root.visible = true;
    this.traffic.group.visible = true;
    this.roadCoins.reset(startS);
    this.coinsCollected = 0;
    this.month = 0;
    this.traffic.summer = false;
    this.traffic.motoSeason = false;
    this.resetCalendar();
    this.traffic.prepareSeasonal();
  }

  private finishReset() {
    this.crashes = 0;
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
    return this.phase === 'drive' || this.leavingStop || this.phase === 'pitIn' || this.phase === 'policeIn';
  }
  get waitingToMerge() { return this.leavingStop && !this.mergeStarted; }

  get speedKmh() { return this.v * 3.6; }
  get braking() { return this.lastBrake; }
  get lateralIntensity() { return clamp(Math.abs(this.latAcc) / 10, 0, 1); }
  private lastBrake = 0;

  update(dt: number, input: DriveInput, time: number) {
    if (this.phase === 'yearBreak') return;
    dt = Math.min(dt, 1 / 20);
    if (this.hitstopT > 0) {
      if (input.laneShift && this.phase === 'drive') this.shiftLane(Math.sign(input.laneShift));
      this.hitstopT = Math.max(0, this.hitstopT - dt);
      this.applyCamera(time);
      this.vfx.update(dt * 0.25, time, this.camera, this.car.root.position, this.frame.fwd, this.frame.right,
        this.v, this.snowAmount, this.shoulderRoughness, this.health, true);
      return;
    }
    const policeLeft = this.policeS === null ? Infinity : this.policeS - POLICE_STOP_GAP_M - this.s;
    if (this.phase === 'drive' && this.policeS !== null && this.policeFine === 0 &&
      this.health > 0 && this.fuel > 0 && this.v > 0 && policeLeft > 0) {
      // Сжимаем прежний путь от начала манёвра до точки остановки, сохраняя зазор до патруля.
      const oldStoppingDistance = 60 + this.v ** 2 / 8 - POLICE_STOP_GAP_M;
      if (policeLeft <= oldStoppingDistance / 4) {
        if (!this.chase.active && !this.chase.offered) {
          // Спрашиваем игрока; кадр замирает, пока он выбирает.
          this.chase.offered = true;
          this.checkSpeed = this.v;
          this.onPoliceCheck?.();
          return;
        }
        if (!this.chase.active) {
          this.phase = 'policeIn';
          this.lane = RIGHT_SHOULDER;
        }
      }
    }
    const policeApproach = this.phase === 'policeIn';
    const motionDt = policeApproach ? dt * POLICE_APPROACH_RATE : dt;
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
        this.policeS = this.s + 240 + Math.random() * 80;
        this.chase.offered = false;
      }
    }
    if (this.snowAmount !== this.snowTarget) {
      const distance = this.snowTarget - this.snowAmount;
      this.applySnow(this.snowAmount + Math.sign(distance) * Math.min(Math.abs(distance), dt / 2.5));
    }
    const cfg = this.cfg;
    const vmax = cfg.maxSpeedKmh / 3.6;
    let a = 0;
    let brake = 0;
    if (this.phase === 'intro') {
      this.introT += dt;
      // разгон с обочины и перестроение в правую полосу
      const t = this.introT;
      a = t < 0.6 ? 0 : (CRUISE - this.v) * 0.9 + 2.5;
      if (t > 1.2) this.lane = 1;
      if (this.introT >= this.introDur) this.phase = 'drive';
    } else if (this.phase === 'policeIn') {
      // Тормозим с ускорением, рассчитанным для оставшегося пути до точки остановки.
      a = policeLeft > 0 ? -(this.v ** 2) / (2 * policeLeft) : 0;
      brake = 1;
    } else if (this.phase === 'protocol') {
      this.v = 0; a = 0; brake = 1;
    } else if (this.phase === 'pitIn') {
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
    } else if (this.leavingStop) {
      // Левый поворотник и плавный разгон вперёд по полосе разгона / обочине перед перестроением — без «крабового» бокового скольжения на 0 км/ч!
      this.blinkerMode = -1;
      this.blinkerTimer = 0.4;
      if (!this.mergeStarted && this.traffic.canMerge(this.playerState(), 1)) {
        this.mergeStarted = true;
      }
      if (!this.mergeStarted) {
        this.v = 0;
        brake = 1;
      } else {
        a = clamp((CRUISE - this.v) * 0.85 + 3.2, 0, 6.2);
        const mergeV = this.phase === 'policeOut' ? 1.2 : 8.5;
        if (this.lane !== 1 && this.v >= mergeV) this.lane = 1;
        const clearedPolice = this.phase !== 'policeOut' || this.policeS === null || this.s > this.policeS + 3.5;
        if (this.lane === 1 && Math.abs(this.d - ROAD.laneWidth) < 0.25 && clearedPolice) {
          this.phase = 'drive';
          this.blinkerTimer = 0.5;
        }
      }
    } else if (this.phase === 'caught') {
      a = -9;
      brake = 1;
      if (this.v + a * dt <= 0.05) { this.v = 0; a = 0; }
    } else if (this.phase === 'refuel' || this.phase === 'stopped') {
      this.v = 0; a = 0; brake = 1;
    } else if (this.phase === 'empty' || this.phase === 'wrecked') {
      // бак пуст — накат; машина разбита — резко тормозим; финиш — плавно тормозим
      a = this.phase === 'empty' ? -1.6 - this.v * 0.02 : -6;
      brake = this.phase === 'empty' ? 0 : 1;
      if (this.v + a * dt <= 0.05) {
        this.v = 0; a = 0;
        this.endReason = this.phase === 'empty' ? 'charge' : 'wreck';
        this.phase = 'stopped';
        this.onEmpty?.();
      }
    } else {
      const path = this.world.path;
      if (input.laneShift && this.phase === 'drive') this.shiftLane(Math.sign(input.laneShift));
      // съезд кончается — вливаемся обратно (только если съезд уже позади, а не на заходе)
      if (this.lane === 2 && !this.exitOpen && path.extraAt(this.s + 25) < EXIT_W * 0.45) this.lane = 1;
      // в полосе съезда перед боксом — заезд в автосервис
      const ex = path.exitNear(this.s, 75);
      // если игрок уже на правой обочине в зоне открытого съезда — плавно уводим на съезд
      if (this.phase === 'drive' && this.lane === RIGHT_SHOULDER && ex && this.s >= ex.s0 && this.s < ex.sStop - 20 && this.exitOpen) {
        this.lane = 2;
      }
      // в полосе съезда до колонки — сразу заезд (машина сама тормозит и встаёт у колонки)
      if (this.phase === 'drive' && this.lane === 2 && ex && this.s > ex.s0 - 65 && this.s < ex.sStop - 2) {
        this.pitExit = ex;
        this.phase = 'pitIn';
      }
      if (input.throttle > 0) {
        // газ задаёт целевую скорость: 0 % — круиз, 100 % — максимум машины, между — плавно
        const vt = CRUISE + (vmax - CRUISE) * input.throttle;
        if (this.v < vt) a = cfg.accel * Math.pow(Math.max(0, 1 - this.v / vmax), 0.6) * Math.min(1, (vt - this.v) / 3 + 0.15);
        else a = clamp((vt - this.v) * 0.35, -2.2, 0);
      }
      else if (input.brake > 0) { a = -cfg.brake * input.brake; brake = input.brake; }
      else a = clamp((CRUISE - this.v) * 0.35, -2.2, 1.8);
    }
    this.shoulderRoughness = this.phase === 'drive' && this.lane !== 2
      ? smoothstep(ROAD.half - ROAD.shoulder, SHOULDER_OFFSET, Math.abs(this.d)) : 0;
    if (this.shoulderRoughness > 0) {
      const shoulderAccel = Math.min(a, Math.max(-5, (SHOULDER_SPEED - this.v) * 0.85));
      a = lerp(a, shoulderAccel, this.shoulderRoughness);
    }
    // тормозом ниже MIN_SPEED не сбросить, но после удара/сервиса скорость может быть меньше — машина разгонится сама
    const floor = this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' ? Math.min(MIN_SPEED, this.v) : 0;
    const previousSpeed = this.v;
    this.v = clamp(this.v + a * motionDt, floor, vmax);
    if (input.brake > 0 && this.v <= MIN_SPEED + 0.01) brake = input.brake;
    this.lastBrake = brake;
    // Для торможения к точной позиции используем среднюю скорость за шаг.
    const stoppingDistance = Math.max(0, policeLeft);
    const ds = policeApproach
      ? Math.min(stoppingDistance, this.v === 0 ? stoppingDistance : (previousSpeed + this.v) * motionDt / 2)
      : this.v * motionDt;
    const reachedPoliceStop = policeApproach && stoppingDistance - ds < 1e-6;
    if (reachedPoliceStop) this.v = 0;
    this.s += ds;
    // Одометр считает только реальный путь по дороге: без разгона, торможения
    // после аварии, пустого заряда и задержания.
    if (this.countingProgress) this.odometer += ds;
    // расход: 2 л на км
    if (this.phase !== 'intro') {
      this.fuel = Math.max(0, this.fuel - (ds / 1000) * this.chargePerKm);
      if (this.fuel <= 0 && (this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'policeIn')) this.phase = 'empty';
      if (this.health <= 0 && (this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'empty')) this.phase = 'wrecked';
      // финиш поездки
    }

    // перестроение: быстрая, собранная, критически демпфированная S-траектория (zeta = 1.12 — ~0.40 с на полосу, 0.00 мм перелёта!)
    const target = this.laneOffset();
    const agility = 0.42 / Math.max(0.32, cfg.laneChangeTime);
    const grip = lerp(1.0, 0.88, this.snowAmount) * lerp(1.0, 0.82, this.shoulderRoughness);
    const speedScale = this.phase === 'intro' || this.leavingStop
      ? 0.58
      : lerp(0.92, 1.06, smoothstep(14, 55, this.v));
    const isPoliceOut = this.phase === 'policeOut';
    const maxLatA = isPoliceOut ? 7.5 : (this.phase === 'intro' || this.leavingStop ? 4.8 : 78.0 * agility * grip * speedScale);
    const baseMaxLatV = isPoliceOut ? 3.6 : (this.phase === 'intro' || this.leavingStop ? 2.5 : 16.5 * agility * Math.sqrt(grip) * speedScale);
    // При медленном выезде с обочины/сервиса ограничиваем боковую скорость пропорционально продольной;
    // при объезде патруля ДПС угол выезда чуть круче (~23°), чтобы чисто уйти в правую полосу ДО бампера патруля!
    const maxLatV = isPoliceOut
      ? Math.min(baseMaxLatV, Math.max(0.55, this.v * 0.44))
      : this.leavingStop || this.phase === 'intro'
        ? Math.min(baseMaxLatV, Math.max(0.25, this.v * 0.23))
        : baseMaxLatV;
    const wLat = (this.phase === 'intro' ? 3.2 : isPoliceOut ? 5.2 : this.leavingStop ? 3.6 : 15.2) * Math.sqrt(agility * grip);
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

    // курс: чёткий спортивный доворот вдоль траектории без виляния кормой
    const kinYaw = Math.atan2(this.dv, Math.max(this.v, 14));
    const slipTarget = clamp(this.latAcc * (0.0004 + this.snowAmount * 0.0014), -0.02, 0.02);
    this.slipYaw = damp(this.slipYaw, slipTarget, 14, dt);
    const targetYaw = clamp(kinYaw * 0.62 + this.slipYaw, -0.16, 0.16);
    this.yawOff = damp(this.yawOff, targetYaw, 22, dt);

    // динамика кузова: собранная критически демпфированная подвеска (zeta = 1.076 — чёткий крен без раскачки!)
    this.placeCar(dt);
    const curveLatA = this.v * this.v * this.frame.curvature * 0.45;
    const latA = clamp(this.latAcc + curveLatA, -12, 12);
    const longA = clamp((this.v - this.lastV) / Math.max(dt, 1e-3), -12, 9);
    this.lastV = this.v;
    const kSp = 58, kDm = 16.4;
    const soft = this.cfg.roll ?? 1;
    this.rollV += (kSp * (-latA * 0.0028 * soft - this.roll) - kDm * this.rollV) * dt;
    this.roll += this.rollV * dt;
    this.pitchV += (kSp * (-longA * 0.0040 * soft - this.pitch) - kDm * this.pitchV) * dt;
    this.pitch += this.pitchV * dt;
    this.car.body.rotation.set(this.pitch, 0, this.roll);
    // лёгкая вибрация дороги и обочины на скорости
    const bounce = this.shoulderRoughness * smoothstep(0, SHOULDER_SPEED, this.v) * 0.018;
    this.car.body.position.y = Math.sin(time * 37) * (0.0014 * (this.v / 50) + bounce)
      + Math.sin(time * 13.3) * (0.0018 * (this.v / 50) + bounce * 0.35);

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
    // Поворотники и аварийка
    if (this.phase === 'pitIn' || this.phase === 'policeIn') {
      this.blinkerMode = 1;
      this.blinkerTimer = 0.2;
    } else if (this.blinkerTimer > 0) {
      this.blinkerTimer = Math.max(0, this.blinkerTimer - dt);
      if (this.blinkerTimer === 0) this.blinkerMode = 0;
    }
    const blinkOn = this.blinkerMode !== 0 && Math.floor(time * 4.4) % 2 === 0;
    this.car.setBlinker?.(this.blinkerMode, blinkOn);

    // Мягкий импульс камеры при разгоне и торможении
    const targetKick = this.phase === 'drive' && !this.reducedMotion
      ? clamp(-input.throttle * 0.62 + brake * 0.44, -0.65, 0.48) : 0;
    this.camKick = damp(this.camKick, targetKick, 5.2, dt);

    this.updateSun();
    this.world.update(this.s, this.car.root.position);
    const canCrash = this.phase === 'drive' || this.phase === 'pitOut' || this.phase === 'policeOut';
    this.traffic.update(dt, this.playerState(), this.odometer, time, canCrash);
    // Расталкивание со всеми задетыми машинами: плавный отброс без резкой телепортации.
    if (this.traffic.overlapping && canCrash) {
      const r = this.traffic.resolve(this.playerState());
      this.s += r.ds;
      if (r.v !== null) this.v = r.v;
      if (r.lane !== null) {
        this.lane = r.lane;
        const pushDir = Math.sign(this.laneOffset() - this.d) || 1;
        this.dv = pushDir * Math.max(2.6, Math.abs(this.dv) * 0.45);
        this.latAcc *= -0.35;
      }
    }
    this.updatePolice(time, dt);
    this.updateChase(dt, time);
    const pickup = this.roadCoins.update(fromS, this.s, this.d, time, this.phase === 'drive');
    if (pickup) this.collectPickup(pickup);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.6);
    this.updateCamera(dt, time);
    this.updateFar(time);
    const activeVfx = this.phase === 'drive' || this.phase === 'intro' || this.phase === 'pitOut' || this.phase === 'policeOut' || this.phase === 'empty' || this.phase === 'wrecked';
    this.vfx.update(dt, time, this.camera, this.car.root.position, this.frame.fwd, this.frame.right,
      this.v, this.snowAmount, this.shoulderRoughness, this.health, activeVfx);

    if (reachedPoliceStop && this.phase === 'policeIn') {
      this.phase = 'protocol';
      if (this.insurance.osago) {
        // Полис есть — протокол не составляется.
        this.policeFine = 0;
        this.onPoliceOk?.();
      } else {
        this.policeFine = Math.min(POLICE_FINE, this.coins);
        this.coins -= this.policeFine;
        this.onPolice?.();
      }
    }

    // Переоформление на годовщину после выезда с АЗС или от ДПС.
    if (this.phase === 'drive' && this.insuranceDays >= INSURANCE_YEAR_DAYS &&
      this.health > 0 && this.fuel > 0) {
      this.phase = 'yearBreak';
      this.endReason = 'year';
      // Страховой год кончился — погоня прекращается.
      this.stopChase();
      this.onYearEnd?.();
    }
  }

  private collectPickup(pickup: RoadPickup) {
    this.vfx.emitPickup(this.car.root.position, this.frame.fwd, this.frame.right, pickup.kind, this.v, pickup.amount);
    if (pickup.kind === 'coin') {
      this.coins += pickup.amount;
      this.coinsCollected += pickup.amount;
      this.onPickup?.(pickup.kind, pickup.amount);
      return;
    }
    this.fuel = Math.min(this.tank, this.fuel + pickup.amount);
    this.onPickup?.(pickup.kind, pickup.amount);
  }

  private handlePassBy(e: PassByEvent) {
    this.onPassBy?.(e);
  }

  private shiftLane(direction: number) {
    const prev = this.lane;
    if (this.lane === RIGHT_SHOULDER) {
      if (direction < 0) this.lane = 1;
      else if (this.exitOpen) this.lane = 2;
    } else if (this.lane === 2) {
      if (direction < 0) this.lane = 1;
    } else {
      const next = clamp(this.lane + direction, LEFT_SHOULDER, 2);
      this.lane = next === 2 && !this.exitOpen ? RIGHT_SHOULDER : next;
    }
    if (this.lane !== prev) {
      this.blinkerMode = direction < 0 ? -1 : 1;
      this.blinkerTimer = 1.35;
      this.onLaneShift?.(direction);
    }
  }

  private laneOffset() {
    switch (this.lane) {
      case LEFT_SHOULDER: return -SHOULDER_OFFSET;
      case RIGHT_SHOULDER: return SHOULDER_OFFSET;
      case 2: return ROAD.half + EXIT_W / 2;
      default: return this.lane * ROAD.laneWidth;
    }
  }

  private _q = new THREE.Quaternion();
  private _m = new THREE.Matrix4();
  private _x = new THREE.Vector3();
  private _f = new THREE.Vector3();

  private placeCar(_dt: number) {
    const f = this.world.path.frame(this.s, this.frame);
    const half = ROAD.half;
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
  }

  private chaseOffset(out: THREE.Vector3, look: THREE.Vector3) {
    const f = this.frame;
    if (this.phase === 'refuel' || (this.phase === 'pitIn' && this.pitExit && (this.pitExit.sStop - this.s) < 34)) {
      // У бокса автосервиса: плавный кинематографичный ракурс сзади-слева 3/4 (без разворота на 180° на трассе!)
      out.copy(f.fwd).multiplyScalar(-5.8).addScaledVector(f.right, -4.4).addScaledVector(f.up, 2.35);
      look.copy(f.fwd).multiplyScalar(2.6).addScaledVector(f.right, 1.5).addScaledVector(f.up, 1.15);
      return;
    }
    if (this.phase === 'protocol') {
      // Остановка ДПС: сзади-слева 3/4 — красиво видно Комету GT (без наложения антикрыла на отбойник), скульптурного инспектора ДПС и патрульный седан
      out.copy(f.fwd).multiplyScalar(-5.8).addScaledVector(f.right, -3.55).addScaledVector(f.up, 2.30);
      look.copy(f.fwd).multiplyScalar(7.2).addScaledVector(f.right, 0.72).addScaledVector(f.up, 1.12);
      return;
    }
    const k = smoothstep(CRUISE * 0.6, 58, this.v);
    const portraitLift = this.camera.aspect < 1 ? clamp(1 - this.camera.aspect, 0, 0.65) : 0;
    const dist = (this.camFar ? 8.2 : 6.0) + k * 0.95 + portraitLift * 2.2;
    const height = (this.camFar ? 2.45 : 1.72) + k * 0.14 + this.camLift + portraitLift * 0.85;
    // Камера спокойно и плавно следует за машиной (без раскачивания горизонта)
    const latLag = clamp(this.camLat - this.d, -0.85, 0.85);
    out.copy(f.fwd).multiplyScalar(-dist)
      .addScaledVector(f.up, height)
      .addScaledVector(f.right, latLag * 0.28 - this.d * 0.04);
    out.y = Math.max(out.y, height * 0.72);
    const lookSide = clamp(this.yawOff * 1.8 + this.frame.curvature * 140, -1.6, 1.6);
    look.copy(f.fwd).multiplyScalar(7.5).addScaledVector(f.up, 0.92).addScaledVector(f.right, lookSide);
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
    const r = lerp(5.6, 6.1, e);
    const h = lerp(0.7, 1.85, e);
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
      this.chaseOffset(this._off, this._look);
      const camSmooth = this.phase === 'refuel' || this.phase === 'protocol' || this.phase === 'pitIn' ? 3.8 : 10.5;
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
    const fov = 50 + portraitFov + k * 18;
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

  /** Патрульная машина стоит на обочине, мигалка мигает, инспектор безопасно отступает к краю обочины при отъезде. */
  private updatePolice(time: number, dt = 1 / 60) {
    if (this.policeS !== null && this.phase === 'drive' && this.s > this.policeS + 80) {
      this.policeS = null;
    }
    const ps = this.policeS;
    if (!this.police) {
      if (ps === null) return;
      this.police = this.traffic.assets.createPolice() as typeof this.police;
      this.scene.add(this.police.vis.root);
    }
    const root = this.police.vis.root;
    root.visible = ps !== null && ps - this.s < 1100 && ps - this.s > -120;
    if (!root.visible) return;
    const f = this.world.path.frame(ps!, this.auxFrame);
    const crown = 0.07 * (1 - (SHOULDER_OFFSET / ROAD.half) ** 2);
    root.position.copy(f.pos).addScaledVector(f.right, SHOULDER_OFFSET).addScaledVector(f.up, crown);
    this._x.crossVectors(f.up, f.fwd).normalize();
    this._m.makeBasis(this._x, f.up, f.fwd);
    root.quaternion.setFromRotationMatrix(this._m);
    const on = Math.floor(time * 6) % 2 === 0;
    this.police.red.emissiveIntensity = on ? 6 : 0.2;
    this.police.blue.emissiveIntensity = on ? 0.2 : 6;
    const officer = this.police.officer;
    if (officer) {
      // При выезде игрока (policeOut или проезд мимо) инспектор вежливо отступает на 16 см к обочине (без касания отбойника) и провожает машину взглядом
      const departing = this.phase === 'policeOut' || this.s > ps! - 9.0;
      const targetX = departing ? -1.40 : -1.24;
      const targetRotY = departing ? Math.PI + 0.88 : Math.PI + 0.36;
      officer.position.x = damp(officer.position.x, targetX, 3.2, dt);
      officer.rotation.y = damp(officer.rotation.y, targetRotY, 3.6, dt);
    }
  }

  /** Подписать протокол и уехать. */
  leavePolice() {
    if (this.phase !== 'protocol') return;
    this.mergeStarted = false;
    this.phase = 'policeOut';
    this.policeFine = 0;
    if (!this.insurance.osago) {
      // Протокол за отсутствие полиса уже подписан — до конца года не останавливают.
      this.policeDays = [];
      this.policeIndex = 0;
    }
  }

  /** Погоня прекращается, когда заканчивается страховой год. */
  stopChase() {
    if (!this.chase.active && this.chase.catchT < 0) return;
    this.chase.active = false;
    this.chase.catchT = -1;
    if (this.chaseCar) this.chaseCar.vis.root.visible = false;
  }

  /** Игрок решил остановиться: плавно съезжаем на обочину за патрулём, затем протокол. */
  stopAtPolice() {
    if (this.phase === 'protocol' || this.phase === 'policeIn') return;
    this.chase.offered = true;
    const left = this.policeS === null ? Infinity : this.policeS - POLICE_STOP_GAP_M - this.s;
    if (left > 2 && this.v > 1) {
      this.phase = 'policeIn';
      this.lane = RIGHT_SHOULDER;
      return;
    }
    // Уже у патруля или стоим — встаём на обочину сразу.
    this.lane = RIGHT_SHOULDER;
    this.d = SHOULDER_OFFSET;
    this.dv = 0;
    this.v = 0;
    this.phase = 'protocol';
    if (this.insurance.osago) {
      // Полис есть — даже остановившись у патруля, слышим «счастливого пути».
      this.policeFine = 0;
      this.onPoliceOk?.();
    } else {
      this.policeFine = Math.min(POLICE_FINE, this.coins);
      this.coins -= this.policeFine;
      this.onPolice?.();
    }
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
    this.chase.catchT = -1;
    this.chase.done = false;
    if (!this.chaseCar) {
      this.chaseCar = this.traffic.assets.createPolice(false) as typeof this.police;
      this.scene.add(this.chaseCar!.vis.root);
    }
    this.chaseCar!.vis.root.visible = true;
    this.onChase?.();
  }

  private updateChase(dt: number, time: number) {
    const c = this.chase;
    if (this.phase === 'yearBreak' && c.active) {
      this.stopChase();
      return;
    }
    if (c.catchT >= 0) {
      c.catchT += dt;
      this.placeChaseCar(this.s + 7, 0, true, time);
      if (c.catchT > 1.1 && !c.done) {
        c.done = true;
        this.onCaught?.();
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
      c.catchT = 0;
      this.phase = 'caught';
      this.v = 0;
      this.placeChaseCar(this.s + 7, 0, true, time);
      return;
    }
    this.placeChaseCar(Math.max(0, this.s - 14), -ROAD.laneWidth * 0.55, false, time);
  }

  private placeChaseCar(s: number, lateral: number, blocking: boolean, time: number) {
    const car = this.chaseCar;
    if (!car) return;
    const f = this.world.path.frame(s, this.auxFrame);
    const crown = 0.07 * (1 - (lateral / ROAD.half) ** 2);
    car.vis.root.position.copy(f.pos).addScaledVector(f.right, lateral).addScaledVector(f.up, crown);
    const forward = blocking ? f.right : f.fwd;
    this._x.crossVectors(f.up, forward).normalize();
    this._m.makeBasis(this._x, f.up, forward);
    car.vis.root.quaternion.setFromRotationMatrix(this._m);
    const on = Math.floor(time * 8) % 2 === 0;
    car.red.emissiveIntensity = on ? 7 : 0.2;
    car.blue.emissiveIntensity = on ? 0.2 : 7;
  }

  private repairValue(pct: number) { return Math.ceil(pct / 10 - 1e-6) * this.repairPrice; }

  /** Цена ремонта на pct процентов (с КАСКО — бесплатно). */
  repairCost(pct: number) {
    return this.insurance.kasko ? 0 : this.repairValue(pct);
  }

  /** Расход заряда на км с учётом скорости: выше 90 км/ч — дороже. */
  get chargePerKm() {
    return CHARGE_PER_KM + Math.max(0, this.v * 3.6 - 90) * 0.02;
  }

  /** Цена ремонта за 10 % с учётом года: с каждым годом дороже. */
  get repairPrice() {
    return REPAIR_PRICE + (this.yearNo - 1);
  }

  /** Цена зарядки на pct процентов в автосервисе. */
  chargeCost(pct: number) { return Math.ceil(pct / 10 - 1e-6) * CHARGE_PRICE; }

  /** Зарядить батарею до pct процентов (шагами по 10 %, сколько хватит монет). Возвращает добавленные %. */
  charge(pct: number): number {
    let want = Math.min(pct, 100 - this.fuel);
    if (want <= 0) return 0;
    want = Math.min(want, Math.floor(this.coins / CHARGE_PRICE) * 10);
    if (want <= 0) return 0;
    const value = this.chargeCost(want);
    this.coins -= value;
    this.payouts.ownService += value;
    this.fuel = Math.min(100, this.fuel + want);
    return want;
  }

  /** Отремонтировать до pct процентов (шагами по 10 %, сколько хватит монет). Возвращает восстановленные %. */
  repair(pct: number): number {
    let want = Math.min(pct, 100 - this.health);
    if (want <= 0) return 0;
    if (!this.insurance.kasko) want = Math.min(want, Math.floor(this.coins / this.repairPrice) * 10);
    if (want <= 0) return 0;
    const value = this.repairValue(want);
    if (this.insurance.kasko) {
      this.payouts.kasko += value;
      this.kaskoRepairUsed = true;
    } else {
      this.coins -= value;
      this.payouts.ownService += value;
    }
    this.health = Math.min(100, this.health + want);
    return want;
  }

  get assistanceCost() { return this.insurance.kasko ? 0 : ROADSIDE_ASSISTANCE_PRICE; }

  get assistanceMinimumCost() {
    return this.assistanceCost + this.repairCost(10);
  }

  get assistanceDestination() { return this.world.path.nearestExit(this.s); }

  /** Эвакуация не добавляет километраж и сохраняет состояние машины. */
  towToService(): boolean {
    if (this.phase !== 'stopped' || this.endReason !== 'wreck' || this.coins < this.assistanceMinimumCost) return false;
    const exit = this.assistanceDestination;
    if (this.insurance.kasko) {
      this.payouts.kasko += ROADSIDE_ASSISTANCE_PRICE;
      this.kaskoRepairUsed = true;
    } else {
      this.coins -= ROADSIDE_ASSISTANCE_PRICE;
      this.payouts.ownService += ROADSIDE_ASSISTANCE_PRICE;
    }
    this.pitExit = exit;
    this.s = exit.sStop;
    this.lane = 2;
    this.d = this.laneOffset();
    this.v = this.dv = 0;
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
    this.mergeStarted = false;
    this.phase = 'pitOut';
    return true;
  }

  /** Можно ли сейчас перестроиться на съезд (полоса открыта впереди). */
  get exitOpen() {
    const p = this.world.path;
    return p.extraAt(this.s + 40) > EXIT_W * 0.8 && p.extraAt(this.s + 90) > EXIT_W * 0.8;
  }

  /** Расстояние до ближайшей колонки впереди, м. */
  get nextServiceDist() { return this.world.path.nextExit(this.s).sStop - this.s; }
  get nextExitStartDist() { return this.world.path.nextExit(this.s).s0 - this.s; }
  get nextExitKind(): ExitKind { return this.world.path.nextExit(this.s).kind; }

  private playerState(): PlayerState {
    const p = this.player;
    p.s = this.s; p.v = this.v; p.d = this.d; p.lane = this.lane;
    p.mergeLane = this.leavingStop && this.lane === 1 ? 1 : undefined;
    return p;
  }

  /** Удар о машину трафика: потеря скорости, отброс, встряска, искры и аварийка. */
  private crash(e: CrashEvent) {
    if (this.phase !== 'drive' && this.phase !== 'pitOut' && this.phase !== 'policeOut') return;
    this.crashes++;
    this.safeStreakDays = 0;
    this.safeStreakStep = 0;
    if (this.chase.active) this.chaseCrashes++;
    this.shakeAmp = 0.35 + e.severity * 0.65;
    this.pitchV += (e.side ? 0 : 0.5) * e.severity;
    this.rollV += (e.side ? 0.9 : 0.25) * (Math.random() - 0.5) * 2;
    this.blinkerMode = 2;
    this.blinkerTimer = 2.6;
    if (!e.side && e.severity > 0.55 && !this.reducedMotion) this.hitstopT = 0.028;
    const sideSign = e.sideSign ?? (Math.random() < 0.5 ? -1 : 1);
    this.vfx.emitCrashSparks(this.car.root.position, this.frame.fwd, this.frame.right, this.v, e.severity, sideSign);
    const ownDamage = Math.min(this.health, Math.round(e.side ? 12 + 10 * e.severity : 12 + 23 * e.severity));
    this.health -= ownDamage;
    const thirdPartyDamage = Math.round(e.side ? 4 + 10 * e.severity : 5 + 25 * e.severity);
    const covered = this.insurance.osago;
    const paidToVictim = covered ? thirdPartyDamage : Math.min(this.coins, thirdPartyDamage);
    if (covered) this.payouts.osago += paidToVictim;
    else {
      this.coins -= paidToVictim;
      this.payouts.ownVictims += paidToVictim;
    }
    this.onDamage?.({ ownDamage, thirdPartyDamage, paidToVictim, covered });
    this.onCrash?.(e);
  }

  private _camUp = new THREE.Vector3(0, 1, 0);

  private applyCamera(time: number) {
    const p = this.car.root.position;
    // камера немного отстаёт по поперечному смещению машины и слегка реагирует на газ/тормоз
    this.camera.position.copy(p).add(this.camOffset).addScaledVector(this.frame.fwd, this.camKick);
    const shake = (smoothstep(35, 58, this.v) * 0.012 + this.shakeAmp * 0.08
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
