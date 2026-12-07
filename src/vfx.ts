import * as THREE from 'three';
import { clamp, lerp } from './noise';

export type VfxQuality = 'low' | 'mid' | 'high';

interface PlumeParticle {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  size0: number;
  size1: number;
  r: number; g: number; b: number;
  alpha0: number;
  drag: number;
  gravity: number;
}

interface SparkParticle {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  groundY: number;
}

interface DebrisParticle {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  wx: number; wy: number; wz: number;
  scale: number;
  groundY: number;
}

interface SkidMark {
  active: boolean;
  age: number;
  life: number;
  px: number; py: number; pz: number;
  yaw: number;
  len: number;
}

const PLUME_CAP = 220;
const SPARK_CAP = 72;
const DEBRIS_CAP = 36;
const SKID_CAP = 96;
const SNOW_CAP = 260;

const SOFT_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(1.0, -mv.z);
    gl_PointSize = aSize * (320.0 / dist);
  }
`;

const SOFT_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float r2 = dot(uv, uv);
    if (r2 > 0.25) discard;
    float falloff = smoothstep(0.25, 0.02, r2);
    gl_FragColor = vec4(vColor, falloff * vAlpha);
  }
`;

const SNOW_VERT = /* glsl */ `
  attribute float aSeed;
  uniform float uSize;
  uniform float uTime;
  varying float vFade;
  varying float vSeed;
  varying float vAngle;
  void main() {
    vSeed = aSeed;
    vAngle = uTime * (1.8 + aSeed * 2.4) + aSeed * 6.2831;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(1.5, -mv.z);
    vFade = smoothstep(46.0, 12.0, dist) * smoothstep(2.4, 5.2, dist);
    gl_PointSize = clamp(uSize * (260.0 / dist), 1.5, 10.5);
  }
`;

const SNOW_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uShape;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vFade;
  varying float vSeed;
  varying float vAngle;
  void main() {
    float a = uOpacity * vFade;
    if (a <= 0.005) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float c = cos(vAngle), s = sin(vAngle);
    vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
    vec2 shaped = mix(uv, vec2(ruv.x * 1.65, ruv.y * 0.95), uShape);
    float r2 = dot(shaped, shaped);
    if (r2 > 0.25) discard;
    float soft = smoothstep(0.25, mix(0.03, 0.14, uShape), r2);
    vec3 col = mix(uColorA, uColorB, vSeed);
    gl_FragColor = vec4(col, soft * a);
  }
`;

/**
 * Лёгкий 3D VFX-слой заезда (zero-alloc update):
 * - зимний снегопад вокруг камеры;
 * - снежный шлейф / пыль обочины из-под задних колёс;
 * - дым повреждённого авто при здоровье < 35 %;
 * - HDR-искры столкновений с отскоком от асфальта;
 * - вспышки частиц при подборе монет (1 / 3 / 5) и батареек.
 */
export class DriveVfx {
  readonly group = new THREE.Group();

  // 1. Универсальный пул мягких частиц (шлейф, пыль, дым, подбор)
  private readonly plumes: PlumeParticle[] = [];
  private readonly plumePos = new Float32Array(PLUME_CAP * 3);
  private readonly plumeSize = new Float32Array(PLUME_CAP);
  private readonly plumeAlpha = new Float32Array(PLUME_CAP);
  private readonly plumeColor = new Float32Array(PLUME_CAP * 3);
  private readonly plumeGeo = new THREE.BufferGeometry();
  private readonly plumeMat: THREE.ShaderMaterial;
  private readonly plumeMesh: THREE.Points;
  private plumeCursor = 0;

  // 2. HDR-искры при ДТП
  private readonly sparks: SparkParticle[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private sparkCursor = 0;
  private sparkActiveCount = 0;

  // 2b. Осколки кузова/фар при лобовом столкновении (1 draw call)
  private readonly debris: DebrisParticle[] = [];
  private readonly debrisMesh: THREE.InstancedMesh;
  private debrisCursor = 0;
  private debrisActiveCount = 0;

  // 2c. Чёрные следы торможения «в пол» на асфальте (1 draw call)
  private readonly skids: SkidMark[] = [];
  private readonly skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;
  private skidActiveCount = 0;
  private skidAccum = 0;
  private brakeSmokeAccum = 0;
  private headOnSteamAccum = 0;

  // 3. Зимний снегопад
  private readonly snowOffsets = new Float32Array(SNOW_CAP * 3);
  private readonly snowPos = new Float32Array(SNOW_CAP * 3);
  private readonly snowGeo = new THREE.BufferGeometry();
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly snowMesh: THREE.Points;
  private snowCount = SNOW_CAP;

  private quality: VfxQuality = 'high';
  private sprayAccum = 0;
  private smokeAccum = 0;
  private reducedMotion = false;

  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler();
  private readonly _s = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _w = new THREE.Vector3();

  constructor() {
    this.group.name = 'vfx';

    // --- Plumes ---
    for (let i = 0; i < PLUME_CAP; i++) {
      this.plumes.push({
        active: false, age: 0, life: 1,
        px: 0, py: -999, pz: 0, vx: 0, vy: 0, vz: 0,
        size0: 0.4, size1: 1.0, r: 1, g: 1, b: 1, alpha0: 0, drag: 2, gravity: 0,
      });
    }
    this.plumeGeo.setAttribute('position', new THREE.BufferAttribute(this.plumePos, 3));
    this.plumeGeo.setAttribute('aSize', new THREE.BufferAttribute(this.plumeSize, 1));
    this.plumeGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.plumeAlpha, 1));
    this.plumeGeo.setAttribute('aColor', new THREE.BufferAttribute(this.plumeColor, 3));
    this.plumeMat = new THREE.ShaderMaterial({
      vertexShader: SOFT_VERT,
      fragmentShader: SOFT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.plumeMesh = new THREE.Points(this.plumeGeo, this.plumeMat);
    this.plumeMesh.frustumCulled = false;
    this.plumeMesh.renderOrder = 4;
    this.group.add(this.plumeMesh);

    // --- HDR Sparks ---
    for (let i = 0; i < SPARK_CAP; i++) {
      this.sparks.push({ active: false, age: 0, life: 0.5, px: 0, py: -999, pz: 0, vx: 0, vy: 0, vz: 0, groundY: 0 });
    }
    const sparkGeo = new THREE.BoxGeometry(0.032, 0.032, 0.34);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARK_CAP);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.count = 0;
    const c = new THREE.Color();
    for (let i = 0; i < SPARK_CAP; i++) {
      c.setRGB(3.6, 1.7 + (i % 5) * 0.28, 0.35);
      this.sparkMesh.setColorAt(i, c);
    }
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    this.group.add(this.sparkMesh);

    // --- Crash Debris Shards ---
    for (let i = 0; i < DEBRIS_CAP; i++) {
      this.debris.push({
        active: false, age: 0, life: 1.4,
        px: 0, py: -999, pz: 0, vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0,
        scale: 1, groundY: 0,
      });
    }
    const debrisGeo = new THREE.BoxGeometry(0.14, 0.026, 0.19);
    const debrisMat = new THREE.MeshStandardMaterial({ roughness: 0.36, metalness: 0.42 });
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_CAP);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.count = 0;
    const debrisPalette = [0x1c2028, 0xe8edf2, 0xb8c4d2, 0x3b4452, 0xf2b84b, 0x11141a];
    for (let i = 0; i < DEBRIS_CAP; i++) {
      c.setHex(debrisPalette[i % debrisPalette.length]);
      this.debrisMesh.setColorAt(i, c);
    }
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    this.group.add(this.debrisMesh);

    // --- Asphalt Skid Marks ---
    for (let i = 0; i < SKID_CAP; i++) {
      this.skids.push({ active: false, age: 0, life: 4.5, px: 0, py: -999, pz: 0, yaw: 0, len: 1.1 });
    }
    const skidGeo = new THREE.PlaneGeometry(0.32, 1.0).rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x07080a,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, SKID_CAP);
    this.skidMesh.frustumCulled = false;
    this.skidMesh.count = 0;
    this.skidMesh.renderOrder = 2;
    this.group.add(this.skidMesh);

    // --- Seasonal Weather Particles (Snowfall / Autumn Leaves / Spring Petals — 1 draw call!) ---
    const snowSeeds = new Float32Array(SNOW_CAP);
    for (let i = 0; i < SNOW_CAP; i++) {
      this.snowOffsets[i * 3] = (Math.random() - 0.5) * 34;
      this.snowOffsets[i * 3 + 1] = Math.random() * 14;
      this.snowOffsets[i * 3 + 2] = (Math.random() - 0.5) * 44;
      snowSeeds[i] = Math.random();
    }
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(snowSeeds, 1));
    this.snowMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uSize: { value: 0.21 },
        uTime: { value: 0 },
        uShape: { value: 0 },
        uColorA: { value: new THREE.Color(0.94, 0.97, 1.0) },
        uColorB: { value: new THREE.Color(0.86, 0.94, 1.0) },
      },
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.snowMesh = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.visible = false;
    this.snowMesh.renderOrder = 5;
    this.group.add(this.snowMesh);
  }

  setQuality(q: VfxQuality) {
    this.quality = q;
    this.snowCount = q === 'high' ? SNOW_CAP : q === 'mid' ? 150 : 80;
    this.snowGeo.setDrawRange(0, this.snowCount);
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
  }

  /** Временно показывает все VFX-слои для разовой предкомпиляции шейдеров на экране загрузки. */
  setPrecompileVisible(on: boolean) {
    this.snowMesh.visible = on;
    this.plumeMesh.visible = on;
    this.sparkMesh.visible = on;
    this.debrisMesh.visible = on;
    this.skidMesh.visible = on;
  }

  reset() {
    for (let i = 0; i < PLUME_CAP; i++) {
      this.plumes[i].active = false;
      this.plumeAlpha[i] = 0;
    }
    this.plumeGeo.attributes.aAlpha.needsUpdate = true;
    for (let i = 0; i < SPARK_CAP; i++) this.sparks[i].active = false;
    this.sparkActiveCount = 0;
    this.sparkMesh.count = 0;
    for (let i = 0; i < DEBRIS_CAP; i++) this.debris[i].active = false;
    this.debrisActiveCount = 0;
    this.debrisMesh.count = 0;
    for (let i = 0; i < SKID_CAP; i++) this.skids[i].active = false;
    this.skidActiveCount = 0;
    this.skidMesh.count = 0;
    this.sprayAccum = 0;
    this.smokeAccum = 0;
    this.skidAccum = 0;
    this.brakeSmokeAccum = 0;
    this.headOnSteamAccum = 0;
  }

  private spawnPlume(
    px: number, py: number, pz: number,
    vx: number, vy: number, vz: number,
    life: number, size0: number, size1: number,
    r: number, g: number, b: number, alpha0: number,
    drag = 2.4, gravity = 0,
  ) {
    const p = this.plumes[this.plumeCursor];
    this.plumeCursor = (this.plumeCursor + 1) % PLUME_CAP;
    p.active = true;
    p.age = 0;
    p.life = life;
    p.px = px; p.py = py; p.pz = pz;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.size0 = size0; p.size1 = size1;
    p.r = r; p.g = g; p.b = b;
    p.alpha0 = alpha0;
    p.drag = drag;
    p.gravity = gravity;
  }

  /** Вспышка искр при столкновении. */
  emitCrashSparks(
    origin: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    carSpeed: number,
    severity: number,
    sideSign: number,
  ) {
    const scale = this.quality === 'high' ? 1 : this.quality === 'mid' ? 0.65 : 0.35;
    const count = Math.max(8, Math.round((14 + severity * 26) * scale));
    const groundY = origin.y + 0.08;
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_CAP;
      s.active = true;
      s.age = 0;
      s.life = 0.35 + Math.random() * 0.45;
      s.groundY = groundY;
      const spreadF = (Math.random() - 0.3) * 1.4;
      const spreadR = sideSign * (0.75 + Math.random() * 0.35) + (Math.random() - 0.5) * 0.45;
      s.px = origin.x + fwd.x * spreadF + right.x * spreadR;
      s.py = origin.y + 0.48 + Math.random() * 0.42;
      s.pz = origin.z + fwd.z * spreadF + right.z * spreadR;

      const vf = carSpeed * (0.35 + Math.random() * 0.5) - (2 + Math.random() * 6);
      const vr = sideSign * (2.5 + Math.random() * 7.5) + (Math.random() - 0.5) * 4;
      const vy = 2.6 + Math.random() * 5.2;
      s.vx = fwd.x * vf + right.x * vr;
      s.vy = vy;
      s.vz = fwd.z * vf + right.z * vr;
    }
    // Несколько плотных облачков дыма/пыли от удара
    const puffs = Math.max(3, Math.round(6 * scale));
    for (let i = 0; i < puffs; i++) {
      this.spawnPlume(
        origin.x + right.x * sideSign * 0.7,
        origin.y + 0.55,
        origin.z + right.z * sideSign * 0.7,
        fwd.x * carSpeed * 0.25 + (Math.random() - 0.5) * 3,
        1.2 + Math.random() * 1.4,
        fwd.z * carSpeed * 0.25 + (Math.random() - 0.5) * 3,
        0.55 + Math.random() * 0.35,
        0.7, 2.2,
        0.78, 0.76, 0.74, 0.42, 2.8, 0.4,
      );
    }
  }

  /** Красочный лобовой удар «лоб в лоб»: веер искр, разлёт осколков и плотное облако пара/дыма из-под капотов. */
  emitHeadOnImpact(
    contactPoint: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    impactSpeed: number,
  ) {
    const scale = this.quality === 'high' ? 1 : this.quality === 'mid' ? 0.72 : 0.45;
    const sparkCount = Math.max(18, Math.round(48 * scale));
    const groundY = contactPoint.y + 0.06;
    for (let i = 0; i < sparkCount; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_CAP;
      s.active = true;
      s.age = 0;
      s.life = 0.5 + Math.random() * 0.65;
      s.groundY = groundY;
      const spreadR = (Math.random() - 0.5) * 1.7;
      const spreadF = (Math.random() - 0.5) * 0.7;
      s.px = contactPoint.x + fwd.x * spreadF + right.x * spreadR;
      s.py = contactPoint.y + 0.42 + Math.random() * 0.55;
      s.pz = contactPoint.z + fwd.z * spreadF + right.z * spreadR;
      const vf = (Math.random() - 0.5) * (5 + impactSpeed * 0.14);
      const vr = (Math.random() - 0.5) * 16;
      s.vx = fwd.x * vf + right.x * vr;
      s.vy = 3.2 + Math.random() * 7.2;
      s.vz = fwd.z * vf + right.z * vr;
    }
    const debrisCount = Math.max(12, Math.round(28 * scale));
    for (let i = 0; i < debrisCount; i++) {
      const d = this.debris[this.debrisCursor];
      this.debrisCursor = (this.debrisCursor + 1) % DEBRIS_CAP;
      d.active = true;
      d.age = 0;
      d.life = 1.6 + Math.random() * 1.4;
      d.groundY = groundY;
      d.px = contactPoint.x + right.x * ((Math.random() - 0.5) * 1.5);
      d.py = contactPoint.y + 0.52 + Math.random() * 0.45;
      d.pz = contactPoint.z + right.z * ((Math.random() - 0.5) * 1.5);
      const vf = (Math.random() - 0.5) * 8.5;
      const vr = (Math.random() - 0.5) * 11.5;
      d.vx = fwd.x * vf + right.x * vr;
      d.vy = 3.6 + Math.random() * 5.8;
      d.vz = fwd.z * vf + right.z * vr;
      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.rz = Math.random() * 6;
      d.wx = (Math.random() - 0.5) * 16; d.wy = (Math.random() - 0.5) * 14; d.wz = (Math.random() - 0.5) * 16;
      d.scale = 0.55 + Math.random() * 1.15;
    }
    // Плотное облако белого пара радиатора и тёмного дыма прямо в точке столкновения
    const puffs = Math.max(10, Math.round(18 * scale));
    for (let i = 0; i < puffs; i++) {
      const steam = i % 3 !== 0;
      const shade = steam ? 0.90 + Math.random() * 0.08 : 0.22 + Math.random() * 0.14;
      this.spawnPlume(
        contactPoint.x + right.x * ((Math.random() - 0.5) * 1.4),
        contactPoint.y + 0.65 + Math.random() * 0.35,
        contactPoint.z + right.z * ((Math.random() - 0.5) * 1.4),
        (Math.random() - 0.5) * 3.2,
        1.8 + Math.random() * 2.4,
        (Math.random() - 0.5) * 3.2,
        0.95 + Math.random() * 0.85,
        0.85, 3.1,
        shade, shade, steam ? Math.min(1, shade + 0.04) : shade,
        steam ? 0.62 : 0.48, 1.8, 0.75,
      );
    }
  }

  /** Вспышка частиц при подборе монеты (1 / 3 / 5) или батарейки. */
  emitPickup(origin: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3, kind: 'coin' | 'battery', carSpeed: number, amount = 1) {
    const isCoin = kind === 'coin';
    const baseCount = this.quality === 'low' ? 7 : 13;
    const count = isCoin && amount >= 5 ? Math.round(baseCount * 1.65) : isCoin && amount >= 3 ? Math.round(baseCount * 1.25) : baseCount;
    let r = 0.35, g = 1.45, b = 1.15;
    if (isCoin) {
      if (amount >= 5) { r = 1.85; g = 1.48; b = 0.28; }
      else if (amount >= 3) { r = 0.38; g = 1.22; b = 1.85; }
      else { r = 1.48; g = 1.02; b = 0.28; }
    }
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = (isCoin && amount >= 5 ? 3.2 : 2.2) + Math.random() * 2.8;
      const rx = Math.cos(a) * spd;
      const rf = Math.sin(a) * spd * 0.5 + carSpeed * 0.55;
      this.spawnPlume(
        origin.x + right.x * Math.cos(a) * 0.35,
        origin.y + 0.95,
        origin.z + right.z * Math.cos(a) * 0.35,
        right.x * rx + fwd.x * rf,
        (isCoin && amount >= 5 ? 2.4 : 1.8) + Math.random() * 2.4,
        right.z * rx + fwd.z * rf,
        0.40 + Math.random() * 0.24,
        isCoin && amount >= 5 ? 0.62 : 0.48, 0.14,
        r, g, b, 0.94, 2.2, -3.5,
      );
    }
  }

  update(
    dt: number,
    time: number,
    camera: THREE.Camera,
    carPos: THREE.Vector3,
    fwd: THREE.Vector3,
    right: THREE.Vector3,
    speedMs: number,
    snowAmount: number,
    shoulderRoughness: number,
    health: number,
    activeDrive: boolean,
    snowfall = snowAmount,
    leafFall = 0,
    _blossom = 0,
    wetness = 0,
    hardBraking = false,
    headOnSteamPos: THREE.Vector3 | null = null,
  ) {
    const rateScale = this.quality === 'high' ? 1 : this.quality === 'mid' ? 0.65 : 0.35;
    const kmh = speedMs * 3.6;

    // 1. Шлейф из-под задних колёс: снежный шлейф строго когда на полосах лежит снег (snowAmount > 0.52), плюс пыль обочины!
    const hasRoadSnow = snowAmount > 0.52;
    const wetSpray = wetness > 0.35 && !hasRoadSnow && kmh > 115;
    if (activeDrive && kmh > 26 && (hasRoadSnow || shoulderRoughness > 0.08 || wetSpray)) {
      const isShoulder = shoulderRoughness > 0.12;
      const isSnowSpray = !isShoulder && hasRoadSnow;
      const roadSnowFactor = clamp((snowAmount - 0.52) / 0.36, 0, 1);
      const intensity = isShoulder
        ? shoulderRoughness * clamp((kmh - 20) / 55, 0.2, 1)
        : isSnowSpray
          ? roadSnowFactor * clamp((kmh - 28) / 85, 0.18, 1)
          : wetness * clamp((kmh - 110) / 80, 0.12, 0.65);
      const emitRate = (isShoulder ? 28 : isSnowSpray ? 48 : 16) * intensity * rateScale;
      this.sprayAccum += dt * emitRate;
      while (this.sprayAccum >= 1) {
        this.sprayAccum -= 1;
        const side = Math.random() < 0.5 ? -0.84 : 0.84;
        const px = carPos.x - fwd.x * 1.75 + right.x * side + (Math.random() - 0.5) * 0.24;
        const py = carPos.y + (isSnowSpray || isShoulder ? 0.24 : 0.12) + Math.random() * 0.12;
        const pz = carPos.z - fwd.z * 1.75 + right.z * side + (Math.random() - 0.5) * 0.24;
        const backV = speedMs * 0.26;
        const vx = fwd.x * backV + right.x * (side * (0.95 + Math.random() * 1.05));
        const vy = 0.78 + Math.random() * 1.15;
        const vz = fwd.z * backV + right.z * (side * (0.95 + Math.random() * 1.05));
        if (isShoulder) {
          this.spawnPlume(px, py, pz, vx, vy, vz, 0.45 + Math.random() * 0.28, 0.45, 1.55, 0.72, 0.64, 0.52, 0.36 * intensity, 2.5, -1.2);
        } else if (isSnowSpray) {
          this.spawnPlume(px, py, pz, vx, vy, vz, 0.54 + Math.random() * 0.34, 0.72, 2.55, 0.93, 0.96, 1.0, 0.56 * intensity, 1.9, -0.32);
        } else {
          // Едва заметная водяная пыль строго на высокой скорости (>115 км/ч)
          this.spawnPlume(px, py, pz, vx, vy * 0.28, vz, 0.22 + Math.random() * 0.12, 0.16, 0.44, 0.86, 0.91, 0.96, 0.09 * intensity, 3.2, -0.9);
        }
      }
    }

    // 2. Дым повреждений при health < 35 %
    if (activeDrive && health > 0 && health < 35) {
      const dmg = clamp((35 - health) / 35, 0.15, 1);
      this.smokeAccum += dt * (8 + dmg * 16) * rateScale;
      while (this.smokeAccum >= 1) {
        this.smokeAccum -= 1;
        const px = carPos.x - fwd.x * 1.2 + right.x * ((Math.random() - 0.5) * 0.55);
        const py = carPos.y + 0.95;
        const pz = carPos.z - fwd.z * 1.2 + right.z * ((Math.random() - 0.5) * 0.55);
        const shade = lerp(0.32, 0.14, dmg);
        this.spawnPlume(
          px, py, pz,
          fwd.x * speedMs * 0.35 + (Math.random() - 0.5) * 0.8,
          1.6 + Math.random() * 1.3,
          fwd.z * speedMs * 0.35 + (Math.random() - 0.5) * 0.8,
          0.65 + Math.random() * 0.45,
          0.42, 1.75,
          shade, shade, shade * 1.05, 0.45 * dmg, 1.8, 0.8,
        );
      }
    }

    // 2b. Экстренное торможение «в пол»: чёрные следы резины на асфальте + дым из-под задних колёс
    if (activeDrive && hardBraking && kmh > 22) {
      const brakeInt = clamp((kmh - 20) / 70, 0.35, 1);
      if (snowAmount < 0.65) {
        const yaw = Math.atan2(fwd.x, fwd.z);
        this.skidAccum += dt * clamp(speedMs * 1.45, 12, 34);
        while (this.skidAccum >= 1) {
          this.skidAccum -= 1;
          const segLen = clamp(speedMs * 0.085, 0.75, 2.2);
          for (const side of [-0.84, 0.84]) {
            const sk = this.skids[this.skidCursor];
            this.skidCursor = (this.skidCursor + 1) % SKID_CAP;
            sk.active = true;
            sk.age = 0;
            sk.life = 4.5;
            sk.px = carPos.x - fwd.x * 1.48 + right.x * side;
            sk.py = carPos.y + 0.025;
            sk.pz = carPos.z - fwd.z * 1.48 + right.z * side;
            sk.yaw = yaw;
            sk.len = segLen;
          }
        }
      }
      this.brakeSmokeAccum += dt * (28 * brakeInt * rateScale);
      while (this.brakeSmokeAccum >= 1) {
        this.brakeSmokeAccum -= 1;
        const side = Math.random() < 0.5 ? -0.84 : 0.84;
        const px = carPos.x - fwd.x * 1.52 + right.x * side + (Math.random() - 0.5) * 0.16;
        const py = carPos.y + 0.18 + Math.random() * 0.1;
        const pz = carPos.z - fwd.z * 1.52 + right.z * side + (Math.random() - 0.5) * 0.16;
        this.spawnPlume(
          px, py, pz,
          fwd.x * speedMs * 0.22 + right.x * side * (0.75 + Math.random() * 0.9),
          0.95 + Math.random() * 0.9,
          fwd.z * speedMs * 0.22 + right.z * side * (0.75 + Math.random() * 0.9),
          0.42 + Math.random() * 0.26,
          0.38, 1.48,
          0.86, 0.89, 0.94, 0.44 * brakeInt, 2.4, 0.35,
        );
      }
    }

    // 2c. Непрерывный пар и дым из-под капотов при остановке «лоб в лоб»
    if (headOnSteamPos) {
      this.headOnSteamAccum += dt * (18 * rateScale);
      while (this.headOnSteamAccum >= 1) {
        this.headOnSteamAccum -= 1;
        const isSteam = Math.random() < 0.68;
        const sh = isSteam ? 0.88 + Math.random() * 0.1 : 0.20 + Math.random() * 0.12;
        this.spawnPlume(
          headOnSteamPos.x + (Math.random() - 0.5) * 1.1,
          headOnSteamPos.y + 0.72 + Math.random() * 0.25,
          headOnSteamPos.z + (Math.random() - 0.5) * 1.1,
          (Math.random() - 0.5) * 1.0,
          1.7 + Math.random() * 1.6,
          (Math.random() - 0.5) * 1.0,
          1.1 + Math.random() * 0.75,
          0.55, 2.45,
          sh, sh, isSteam ? Math.min(1, sh + 0.05) : sh,
          isSteam ? 0.52 : 0.40, 1.35, 0.45,
        );
      }
    }

    // Обновление пула мягких частиц
    let anyPlume = false;
    for (let i = 0; i < PLUME_CAP; i++) {
      const p = this.plumes[i];
      if (!p.active) {
        this.plumeAlpha[i] = 0;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.plumeAlpha[i] = 0;
        continue;
      }
      anyPlume = true;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy += p.gravity * dt;
      p.px += p.vx * dt;
      p.py += p.vy * dt;
      p.pz += p.vz * dt;

      const t = p.age / p.life;
      const fadeIn = Math.min(1, t * 5);
      const fadeOut = 1 - t;
      this.plumePos[i * 3] = p.px;
      this.plumePos[i * 3 + 1] = p.py;
      this.plumePos[i * 3 + 2] = p.pz;
      this.plumeSize[i] = lerp(p.size0, p.size1, t);
      this.plumeAlpha[i] = p.alpha0 * fadeIn * fadeOut * fadeOut;
      this.plumeColor[i * 3] = p.r;
      this.plumeColor[i * 3 + 1] = p.g;
      this.plumeColor[i * 3 + 2] = p.b;
    }
    this.plumeMesh.visible = anyPlume;
    if (anyPlume) {
      this.plumeGeo.attributes.position.needsUpdate = true;
      this.plumeGeo.attributes.aSize.needsUpdate = true;
      this.plumeGeo.attributes.aAlpha.needsUpdate = true;
      this.plumeGeo.attributes.aColor.needsUpdate = true;
    }

    // Обновление HDR-искр
    let written = 0;
    for (let i = 0; i < SPARK_CAP; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) { s.active = false; continue; }
      s.vy -= 14.5 * dt;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;
      if (s.py < s.groundY) {
        s.py = s.groundY;
        s.vy = Math.abs(s.vy) * 0.42;
        s.vx *= 0.72;
        s.vz *= 0.72;
      }
      const fade = 1 - s.age / s.life;
      this._p.set(s.px, s.py, s.pz);
      this._dir.set(s.vx, s.vy, s.vz);
      const len = this._dir.length();
      if (len > 0.01) {
        this._dir.multiplyScalar(1 / len);
        this._q.setFromUnitVectors(this._w.set(0, 0, 1), this._dir);
      } else {
        this._q.identity();
      }
      this._s.set(fade, fade, clamp(len * 0.14, 0.35, 1.8) * fade);
      this._m.compose(this._p, this._q, this._s);
      this.sparkMesh.setMatrixAt(written++, this._m);
    }
    this.sparkActiveCount = written;
    this.sparkMesh.count = written;
    if (written > 0) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // Обновление осколков кузова/фар
    let dWritten = 0;
    for (let i = 0; i < DEBRIS_CAP; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) { d.active = false; continue; }
      d.vy -= 14.2 * dt;
      d.px += d.vx * dt;
      d.py += d.vy * dt;
      d.pz += d.vz * dt;
      if (d.py < d.groundY) {
        d.py = d.groundY;
        if (Math.abs(d.vy) > 0.7) {
          d.vy = Math.abs(d.vy) * 0.36;
          d.vx *= 0.65; d.vz *= 0.65;
          d.wx *= 0.55; d.wy *= 0.55; d.wz *= 0.55;
        } else {
          d.vy = 0;
          d.vx *= Math.max(0, 1 - dt * 5);
          d.vz *= Math.max(0, 1 - dt * 5);
          d.wx *= Math.max(0, 1 - dt * 6);
          d.wy *= Math.max(0, 1 - dt * 6);
          d.wz *= Math.max(0, 1 - dt * 6);
        }
      }
      d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;
      const fade = d.age > d.life * 0.78 ? 1 - (d.age - d.life * 0.78) / (d.life * 0.22) : 1;
      this._p.set(d.px, d.py, d.pz);
      this._e.set(d.rx, d.ry, d.rz);
      this._q.setFromEuler(this._e);
      const sc = d.scale * fade;
      this._s.set(sc, sc, sc);
      this._m.compose(this._p, this._q, this._s);
      this.debrisMesh.setMatrixAt(dWritten++, this._m);
    }
    this.debrisActiveCount = dWritten;
    this.debrisMesh.count = dWritten;
    if (dWritten > 0) this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Обновление следов резины на асфальте
    let skWritten = 0;
    for (let i = 0; i < SKID_CAP; i++) {
      const sk = this.skids[i];
      if (!sk.active) continue;
      sk.age += dt;
      if (sk.age >= sk.life) { sk.active = false; continue; }
      const fade = sk.age > sk.life * 0.7 ? 1 - (sk.age - sk.life * 0.7) / (sk.life * 0.3) : 1;
      this._p.set(sk.px, sk.py, sk.pz);
      this._e.set(0, sk.yaw, 0);
      this._q.setFromEuler(this._e);
      this._s.set(fade, 1, sk.len);
      this._m.compose(this._p, this._q, this._s);
      this.skidMesh.setMatrixAt(skWritten++, this._m);
    }
    this.skidActiveCount = skWritten;
    this.skidMesh.count = skWritten;
    if (skWritten > 0) this.skidMesh.instanceMatrix.needsUpdate = true;

    // 3. Сезонные атмосферные частицы (1 draw call): зимний снег и золотой осенний листопад (весной небо чистое, без «майского снега»!)
    const useSnow = snowfall > 0.03;
    const useLeaves = !useSnow && leafFall > 0.03;
    const showWeather = useSnow || useLeaves;
    this.snowMesh.visible = showWeather;
    if (showWeather) {
      this.snowMat.uniforms.uTime.value = time;
      const colA = this.snowMat.uniforms.uColorA.value as THREE.Color;
      const colB = this.snowMat.uniforms.uColorB.value as THREE.Color;
      let activeCount = this.snowCount;
      let fallSpeed = 2.3;
      let swayAmp = 0.35;
      let boxY = 14;
      let yBaseOff = -2.5;
      if (useSnow) {
        this.snowMat.uniforms.uOpacity.value = snowfall * (this.reducedMotion ? 0.38 : 0.68);
        this.snowMat.uniforms.uSize.value = 0.21;
        this.snowMat.uniforms.uShape.value = 0.0;
        colA.setRGB(0.94, 0.97, 1.0);
        colB.setRGB(0.86, 0.94, 1.0);
      } else {
        // Живописный золотой и медно-рыжий осенний листопад вдоль трассы (как на эталоне Золотой Бухты!)
        activeCount = Math.max(36, Math.round(this.snowCount * 0.72));
        this.snowMat.uniforms.uOpacity.value = leafFall * (this.reducedMotion ? 0.48 : 0.92);
        this.snowMat.uniforms.uSize.value = 0.38;
        this.snowMat.uniforms.uShape.value = 1.0;
        colA.setRGB(1.0, 0.82, 0.12);
        colB.setRGB(0.98, 0.36, 0.07);
        fallSpeed = 1.45;
        swayAmp = 1.35;
        boxY = 9.0;
        yBaseOff = -2.2;
      }
      this.snowGeo.setDrawRange(0, activeCount);
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      const bx = 34, by = boxY, bz = 44;
      const fallY = time * fallSpeed;
      const driftX = Math.sin(time * 0.65) * 1.4;
      for (let i = 0; i < activeCount; i++) {
        const j = i * 3;
        const ox = this.snowOffsets[j] + driftX + Math.sin(time * 1.1 + i * 1.37) * swayAmp;
        const oy = this.snowOffsets[j + 1] - fallY + (useLeaves ? Math.cos(time * 1.6 + i) * 0.28 : 0);
        const oz = this.snowOffsets[j + 2];
        // Модульное обёртывание относительно мировой позиции камеры:
        // частицы движутся мимо машины естественно при любой скорости.
        const wx = cx + ((((ox - cx) % bx) + bx) % bx) - bx * 0.5;
        const wy = cy + yBaseOff + ((((oy - cy) % by) + by) % by);
        const wz = cz + ((((oz - cz) % bz) + bz) % bz) - bz * 0.5;
        this.snowPos[j] = wx;
        this.snowPos[j + 1] = wy;
        this.snowPos[j + 2] = wz;
      }
      this.snowGeo.attributes.position.needsUpdate = true;
    }
  }

  get activeSparks() { return this.sparkActiveCount; }
  get activeDebris() { return this.debrisActiveCount; }
  get activeSkids() { return this.skidActiveCount; }

  dispose() {
    this.plumeGeo.dispose();
    this.plumeMat.dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.snowGeo.dispose();
    this.snowMat.dispose();
  }
}
