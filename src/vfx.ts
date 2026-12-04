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

const PLUME_CAP = 180;
const SPARK_CAP = 56;
const SNOW_CAP = 260;
const SPEED_LINE_COUNT = 24;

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
  uniform float uSize;
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(1.5, -mv.z);
    vFade = smoothstep(46.0, 12.0, dist) * smoothstep(1.2, 3.8, dist);
    gl_PointSize = clamp(uSize * (260.0 / dist), 1.5, 9.0);
  }
`;

const SNOW_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying float vFade;
  void main() {
    float a = uOpacity * vFade;
    if (a <= 0.005) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float r2 = dot(uv, uv);
    if (r2 > 0.25) discard;
    float soft = smoothstep(0.25, 0.03, r2);
    gl_FragColor = vec4(0.94, 0.97, 1.0, soft * a);
  }
`;

/**
 * Лёгкий 3D VFX-слой заезда (zero-alloc update):
 * - зимний снегопад вокруг камеры;
 * - снежный шлейф / пыль обочины из-под задних колёс;
 * - дым повреждённого авто при здоровье < 35 %;
 * - HDR-искры столкновений с отскоком от асфальта;
 * - вспышки частиц при подборе монет и батареек;
 * - деликатные скоростные линии по краям кадра выше 145 км/ч.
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

  // 3. Зимний снегопад
  private readonly snowOffsets = new Float32Array(SNOW_CAP * 3);
  private readonly snowPos = new Float32Array(SNOW_CAP * 3);
  private readonly snowGeo = new THREE.BufferGeometry();
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly snowMesh: THREE.Points;
  private snowCount = SNOW_CAP;

  // 4. Периферийные скоростные линии (привязаны к камере)
  private readonly speedLines: THREE.LineSegments;
  private readonly speedLinesMat: THREE.LineBasicMaterial;
  private readonly speedBase: { r: number; a: number; z: number; len: number; speed: number }[] = [];
  private readonly speedPos = new Float32Array(SPEED_LINE_COUNT * 6);

  private quality: VfxQuality = 'high';
  private sprayAccum = 0;
  private smokeAccum = 0;
  private reducedMotion = false;

  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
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

    // --- Snowfall ---
    for (let i = 0; i < SNOW_CAP; i++) {
      this.snowOffsets[i * 3] = (Math.random() - 0.5) * 34;
      this.snowOffsets[i * 3 + 1] = Math.random() * 14;
      this.snowOffsets[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3));
    this.snowMat = new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 },
        uSize: { value: 0.21 },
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

    // --- Peripheral Speed Lines ---
    const slGeo = new THREE.BufferGeometry();
    for (let i = 0; i < SPEED_LINE_COUNT; i++) {
      // Располагаем линии по периферии эллипса кадра, не закрывая центр дороги
      const a = (i / SPEED_LINE_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const r = 1.65 + Math.random() * 0.85;
      this.speedBase.push({
        r,
        a,
        z: -2 - Math.random() * 11,
        len: 1.4 + Math.random() * 1.4,
        speed: 14 + Math.random() * 10,
      });
    }
    slGeo.setAttribute('position', new THREE.BufferAttribute(this.speedPos, 3));
    this.speedLinesMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
    });
    this.speedLines = new THREE.LineSegments(slGeo, this.speedLinesMat);
    this.speedLines.frustumCulled = false;
    this.speedLines.visible = false;
    this.speedLines.renderOrder = 6;
    this.group.add(this.speedLines);
  }

  setQuality(q: VfxQuality) {
    this.quality = q;
    this.snowCount = q === 'high' ? SNOW_CAP : q === 'mid' ? 150 : 80;
    this.snowGeo.setDrawRange(0, this.snowCount);
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    if (on) this.speedLines.visible = false;
  }

  /** Временно показывает все VFX-слои для разовой предкомпиляции шейдеров на экране загрузки. */
  setPrecompileVisible(on: boolean) {
    this.snowMesh.visible = on;
    this.plumeMesh.visible = on;
    this.sparkMesh.visible = on;
    this.speedLines.visible = on;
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
    this.sprayAccum = 0;
    this.smokeAccum = 0;
    this.speedLines.visible = false;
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

  /** Вспышка частиц при подборе монеты или батарейки. */
  emitPickup(origin: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3, kind: 'coin' | 'battery', carSpeed: number) {
    const count = this.quality === 'low' ? 7 : 13;
    const isCoin = kind === 'coin';
    const r = isCoin ? 1.55 : 0.35;
    const g = isCoin ? 1.18 : 1.45;
    const b = isCoin ? 0.22 : 1.15;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 2.2 + Math.random() * 2.8;
      const rx = Math.cos(a) * spd;
      const rf = Math.sin(a) * spd * 0.5 + carSpeed * 0.55;
      this.spawnPlume(
        origin.x + right.x * Math.cos(a) * 0.35,
        origin.y + 0.95,
        origin.z + right.z * Math.cos(a) * 0.35,
        right.x * rx + fwd.x * rf,
        1.8 + Math.random() * 2.4,
        right.z * rx + fwd.z * rf,
        0.38 + Math.random() * 0.24,
        0.48, 0.14,
        r, g, b, 0.92, 2.2, -3.5,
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
  ) {
    const rateScale = this.quality === 'high' ? 1 : this.quality === 'mid' ? 0.65 : 0.35;
    const kmh = speedMs * 3.6;

    // 1. Шлейф из-под задних колёс (снег или обочина)
    if (activeDrive && kmh > 28 && (snowAmount > 0.22 || shoulderRoughness > 0.08)) {
      const isShoulder = shoulderRoughness > 0.12;
      const intensity = isShoulder
        ? shoulderRoughness * clamp((kmh - 20) / 55, 0.2, 1)
        : snowAmount * clamp((kmh - 42) / 110, 0, 1);
      const emitRate = (isShoulder ? 28 : 22) * intensity * rateScale;
      this.sprayAccum += dt * emitRate;
      while (this.sprayAccum >= 1) {
        this.sprayAccum -= 1;
        const side = Math.random() < 0.5 ? -0.78 : 0.78;
        const px = carPos.x - fwd.x * 1.65 + right.x * side + (Math.random() - 0.5) * 0.18;
        const py = carPos.y + 0.22 + Math.random() * 0.12;
        const pz = carPos.z - fwd.z * 1.65 + right.z * side + (Math.random() - 0.5) * 0.18;
        const backV = speedMs * 0.22;
        const vx = fwd.x * backV + right.x * (side * (0.9 + Math.random() * 0.9));
        const vy = 0.65 + Math.random() * 0.95;
        const vz = fwd.z * backV + right.z * (side * (0.9 + Math.random() * 0.9));
        if (isShoulder) {
          this.spawnPlume(px, py, pz, vx, vy, vz, 0.45 + Math.random() * 0.28, 0.45, 1.55, 0.72, 0.64, 0.52, 0.36 * intensity, 2.5, -1.2);
        } else {
          this.spawnPlume(px, py, pz, vx, vy, vz, 0.42 + Math.random() * 0.28, 0.42, 1.65, 0.90, 0.94, 1.0, 0.34 * intensity, 2.2, -0.4);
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

    // 3. Зимний снегопад (бесконечно обёрнутый вокруг камеры)
    const showSnow = snowAmount > 0.03;
    this.snowMesh.visible = showSnow;
    if (showSnow) {
      this.snowMat.uniforms.uOpacity.value = snowAmount * 0.68;
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      const bx = 34, by = 14, bz = 44;
      const fallY = time * 2.3;
      const driftX = Math.sin(time * 0.65) * 1.4;
      const n = this.snowCount;
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        const ox = this.snowOffsets[j] + driftX + Math.sin(time * 1.1 + i) * 0.35;
        const oy = this.snowOffsets[j + 1] - fallY;
        const oz = this.snowOffsets[j + 2];
        // Модульное обёртывание относительно мировой позиции камеры:
        // снежинки движутся мимо стекла естественно при любой скорости машины.
        const wx = cx + ((((ox - cx) % bx) + bx) % bx) - bx * 0.5;
        const wy = cy - 2.5 + ((((oy - cy) % by) + by) % by);
        const wz = cz + ((((oz - cz) % bz) + bz) % bz) - bz * 0.5;
        this.snowPos[j] = wx;
        this.snowPos[j + 1] = wy;
        this.snowPos[j + 2] = wz;
      }
      this.snowGeo.attributes.position.needsUpdate = true;
    }

    // 4. Периферийные скоростные линии > 145 км/ч
    const lineK = activeDrive && !this.reducedMotion && kmh > 145
      ? clamp((kmh - 145) / 70, 0, 1) : 0;
    this.speedLines.visible = lineK > 0.01;
    if (this.speedLines.visible) {
      this.speedLinesMat.opacity = lineK * 0.24;
      this.speedLines.position.copy(camera.position);
      this.speedLines.quaternion.copy(camera.quaternion);
      for (let i = 0; i < SPEED_LINE_COUNT; i++) {
        const b = this.speedBase[i];
        b.z += dt * b.speed * (0.7 + lineK * 1.1);
        if (b.z > -1.2) b.z = -12 - Math.random() * 4;
        const x = Math.cos(b.a) * b.r * 1.38;
        const y = Math.sin(b.a) * b.r * 0.78;
        const o = i * 6;
        this.speedPos[o] = x;
        this.speedPos[o + 1] = y;
        this.speedPos[o + 2] = b.z;
        this.speedPos[o + 3] = x * 1.04;
        this.speedPos[o + 4] = y * 1.04;
        this.speedPos[o + 5] = b.z - b.len * (0.65 + lineK * 0.7);
      }
      this.speedLines.geometry.attributes.position.needsUpdate = true;
    }
  }

  get activeSparks() { return this.sparkActiveCount; }

  dispose() {
    this.plumeGeo.dispose();
    this.plumeMat.dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.speedLines.geometry.dispose();
    this.speedLinesMat.dispose();
  }
}
