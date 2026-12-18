import * as THREE from 'three';
import type { RoadFrame, RoadPath } from './road';
import { createSampledRoadLayout, type SampledRoadLayout } from './road-layout';
import { clamp, damp } from './noise';

/** Визуальные границы зон остановки относительно `policeS` (м). */
export const POLICE_REAR_VIS_START = -18;
export const POLICE_REAR_VIS_END = -8;
export const POLICE_FRONT_VIS_START = 6.5;
export const POLICE_FRONT_VIS_END = 78;

const ZONE_WIDTH_M = 2.25;
const ZONE_LIFT_M = 0.052;
const REAR_SEGS = 12;
const FRONT_SEGS = 44;

interface ZoneRibbon {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  pos: Float32Array;
  uv: Float32Array;
  segs: number;
  lengthUniform: { value: number };
  stateUniform: { value: number };
}

function makeZoneMaterial(
  lengthM: number,
  sharedTime: { value: number },
  sharedOpacity: { value: number },
  sharedSnow: { value: number },
  isFront: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime: sharedTime,
      uOpacity: sharedOpacity,
      uSnow: sharedSnow,
      uLengthM: { value: lengthM },
      uWidthM: { value: ZONE_WIDTH_M },
      uState: { value: 0 }, // 0 = sky-blue (approach), 1 = emerald (in-zone, press brake)
      uIsFront: { value: isFront ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSnow;
      uniform float uLengthM;
      uniform float uWidthM;
      uniform float uState;
      uniform float uIsFront;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.005) discard;

        // Реальные координаты в метрах от краёв прямоугольника зоны
        float xm = vUv.x * uWidthM;
        float ym = vUv.y * uLengthM;
        float dx = min(xm, uWidthM - xm);
        float dy = min(ym, uLengthM - ym);
        float edge = min(dx, dy);

        // Внешний тёмный контур для высокой читаемости на белом зимнем снегу (L-061)
        float outerHalo = (1.0 - smoothstep(0.0, mix(0.24, 0.42, uSnow), edge)) * smoothstep(0.0, 0.04, edge);

        // Чёткие угловые скобы (1.45 м по длине — без искажений)
        float cornerL = 1.45;
        float cornerW = 0.72;
        float inCorner = step(dy, cornerL) * step(dx, cornerW);
        float cornerLine = inCorner * (1.0 - smoothstep(0.12, 0.20, edge));

        // Пунктирная рамка вдоль периметра (шаг 2.2 м)
        float dashLong = step(0.38, fract(ym / 2.2));
        float dashShort = step(0.28, fract(xm / 1.1));
        float sideMask = (1.0 - smoothstep(0.12, 0.21, dx)) * dashLong;
        float capMask = (1.0 - smoothstep(0.13, 0.22, dy)) * dashShort;
        // Чёткая стоп-линия на дальнем конце зоны (чтобы видно, где остановиться / начинается погоня)
        float endLine = (1.0 - smoothstep(0.22, 0.34, uLengthM - ym));
        float border = max(max(cornerLine, max(sideMask, capMask)), endLine);

        // Спокойные шевроны-маркеры зоны остановки (замедленный шаг, не «ускоритель»)
        float cx = abs(vUv.x - 0.5) * 2.0; // 0 в центре, 1 у края
        float chevCoord = fract((ym - uTime * 1.15) / 4.6 - cx * 0.24);
        float chev = smoothstep(0.0, 0.06, chevCoord) * (1.0 - smoothstep(0.14, 0.21, chevCoord));
        chev *= (1.0 - smoothstep(0.62, 0.86, cx)) * smoothstep(0.35, 1.0, dy);

        // Мягкая внутренняя заливка с деликатным дыханием; на снегу — плотнее и глубже (L-061)
        float pulse = 0.88 + 0.12 * sin(uTime * 3.2);
        float inner = smoothstep(0.06, 0.26, edge);
        float fillSummer = mix(0.16, 0.26, uState);
        float fillWinter = mix(0.42, 0.54, uState);
        float fillAlpha = inner * mix(fillSummer, fillWinter, uSnow) * pulse;

        // Фирменные цвета Figma: небесно-голубой -> изумрудный; на снегу — насыщенный кобальт / глубокий изумруд
        vec3 colBlueSummer = vec3(0.18, 0.66, 0.96);
        vec3 colGreenSummer = vec3(0.10, 0.88, 0.54);
        vec3 colBlueWinter = vec3(0.01, 0.22, 0.72);
        vec3 colGreenWinter = vec3(0.0, 0.44, 0.22);
        vec3 colBase = mix(
          mix(colBlueSummer, colGreenSummer, uState),
          mix(colBlueWinter, colGreenWinter, uState),
          uSnow
        );

        vec3 colRimSummer = mix(vec3(0.76, 0.94, 1.0), vec3(0.72, 1.0, 0.88), uState);
        vec3 colRimWinter = mix(vec3(0.05, 0.48, 1.0), vec3(0.02, 0.82, 0.42), uState);
        vec3 colRim = mix(colRimSummer, colRimWinter, uSnow);
        // Дальняя стоп-линия передней зоны — яркая янтарная; задней — контрастная белая/бирюзовая
        vec3 colEnd = uIsFront > 0.5
          ? mix(vec3(0.98, 0.58, 0.08), colRim, uState * 0.45)
          : colRim;

        vec3 col = colBase;
        col = mix(col, colRim, clamp(chev * 0.62 + border * 0.90, 0.0, 1.0));
        col = mix(col, colEnd, endLine * 0.90);

        float alpha = fillAlpha + chev * mix(0.36, 0.56, max(uState, uSnow)) + border * mix(0.88, 0.96, uSnow);
        // Плотный тёмно-синий ореол вокруг рамки на снегу (L-061)
        float darkAmt = outerHalo * mix(0.22, 0.88, uSnow) * (1.0 - border * 0.72);
        col = mix(col, vec3(0.01, 0.06, 0.16), darkAmt);
        alpha = max(alpha, darkAmt);

        float softOuter = smoothstep(0.0, 0.035, edge);
        gl_FragColor = vec4(col, clamp(alpha * softOuter * uOpacity, 0.0, 0.96));
      }
    `,
  });
}

function createRibbon(
  segs: number,
  lengthM: number,
  sharedTime: { value: number },
  sharedOpacity: { value: number },
  sharedSnow: { value: number },
  isFront: boolean,
  name: string,
): ZoneRibbon {
  const vCount = (segs + 1) * 2;
  const pos = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const idx = new Uint16Array(segs * 6);
  for (let i = 0; i <= segs; i++) {
    const v = i / segs;
    uv[i * 4] = 0;
    uv[i * 4 + 1] = v;
    uv[i * 4 + 2] = 1;
    uv[i * 4 + 3] = v;
    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx[i * 6] = a;
      idx[i * 6 + 1] = c;
      idx[i * 6 + 2] = b;
      idx[i * 6 + 3] = b;
      idx[i * 6 + 4] = c;
      idx[i * 6 + 5] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = makeZoneMaterial(lengthM, sharedTime, sharedOpacity, sharedSnow, isFront);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return {
    mesh,
    pos,
    uv,
    segs,
    lengthUniform: mat.uniforms.uLengthM as { value: number },
    stateUniform: mat.uniforms.uState as { value: number },
  };
}

/**
 * 3D-разметка двух зон самостоятельной остановки (сзади и спереди патруля ДПС).
 * Повторяет кривизну и профиль дороги; перестраивается только при смене `policeS` (zero-alloc в кадре).
 */
export class PoliceStopZone {
  readonly group = new THREE.Group();
  private readonly rear: ZoneRibbon;
  private readonly front: ZoneRibbon;
  private readonly uTime = { value: 0 };
  private readonly uOpacity = { value: 0 };
  private readonly uSnow = { value: 0 };
  private readonly frameTmp: RoadFrame = {
    pos: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    heading: 0,
    curvature: 0,
    bank: 0,
  };
  private readonly layoutTmp: SampledRoadLayout = createSampledRoadLayout();
  private builtForS: number | null = null;
  private animTime = 0;

  constructor() {
    this.group.name = 'police_stop_zones';
    this.group.visible = false;
    this.rear = createRibbon(
      REAR_SEGS,
      POLICE_REAR_VIS_END - POLICE_REAR_VIS_START,
      this.uTime,
      this.uOpacity,
      this.uSnow,
      false,
      'police_zone_rear',
    );
    this.front = createRibbon(
      FRONT_SEGS,
      POLICE_FRONT_VIS_END - POLICE_FRONT_VIS_START,
      this.uTime,
      this.uOpacity,
      this.uSnow,
      true,
      'police_zone_front',
    );
    this.group.add(this.rear.mesh, this.front.mesh);
  }

  private fillRibbon(ribbon: ZoneRibbon, path: RoadPath, s0: number, s1: number) {
    const { pos, segs, mesh, lengthUniform } = ribbon;
    const halfW = ZONE_WIDTH_M * 0.5;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const s = s0 + (s1 - s0) * t;
      const f = path.frame(s, this.frameTmp);
      const lay = path.layoutAt(s, this.layoutTmp);
      const centerD = lay.shoulderOffset;
      const half = Math.max(1, lay.halfWidth);
      const dL = centerD - halfW;
      const dR = centerD + halfW;
      const yL = 0.07 * (1 - Math.min(1, (dL / half) ** 2)) + ZONE_LIFT_M;
      const yR = 0.07 * (1 - Math.min(1, (dR / half) ** 2)) + ZONE_LIFT_M;

      const oL = i * 6;
      pos[oL] = f.pos.x + f.right.x * dL + f.up.x * yL;
      pos[oL + 1] = f.pos.y + f.right.y * dL + f.up.y * yL;
      pos[oL + 2] = f.pos.z + f.right.z * dL + f.up.z * yL;

      const oR = oL + 3;
      pos[oR] = f.pos.x + f.right.x * dR + f.up.x * yR;
      pos[oR + 1] = f.pos.y + f.right.y * dR + f.up.y * yR;
      pos[oR + 2] = f.pos.z + f.right.z * dR + f.up.z * yR;
    }
    lengthUniform.value = Math.max(1, s1 - s0);
    (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  hide() {
    this.uOpacity.value = 0;
    this.rear.stateUniform.value = 0;
    this.front.stateUniform.value = 0;
    this.group.visible = false;
  }

  reset() {
    this.builtForS = null;
    this.hide();
  }

  /** Обновляет геометрию (при новом `policeS`), прозрачность, цвет подсветки и анимацию. */
  update(
    dt: number,
    path: RoadPath,
    policeS: number | null,
    playerS: number,
    active: boolean,
    inZone: 'none' | 'rear' | 'front',
    snow: number,
    reducedMotion: boolean,
  ) {
    if (policeS === null) {
      if (this.group.visible) {
        this.uOpacity.value = damp(this.uOpacity.value, 0, 10, dt);
        if (this.uOpacity.value <= 0.01) this.hide();
      }
      this.builtForS = null;
      return;
    }
    if (this.builtForS !== policeS) {
      this.builtForS = policeS;
      this.fillRibbon(this.rear, path, policeS + POLICE_REAR_VIS_START, policeS + POLICE_REAR_VIS_END);
      this.fillRibbon(this.front, path, policeS + POLICE_FRONT_VIS_START, policeS + POLICE_FRONT_VIS_END);
    }
    const distAhead = policeS - playerS;
    const inRange = distAhead < 560 && distAhead > -110;
    const distFade = inRange ? clamp(1 - (distAhead - 420) / 140, 0, 1) : 0;
    const targetOpacity = active ? distFade : 0;
    this.uOpacity.value = damp(this.uOpacity.value, targetOpacity, active ? 7.5 : 11, dt);
    this.group.visible = this.uOpacity.value > 0.01;
    if (!this.group.visible) return;

    this.rear.stateUniform.value = damp(this.rear.stateUniform.value, inZone === 'rear' ? 1 : 0, 14, dt);
    this.front.stateUniform.value = damp(this.front.stateUniform.value, inZone === 'front' ? 1 : 0, 14, dt);
    this.uSnow.value = snow;
    this.animTime += dt * (reducedMotion ? 0.15 : 1);
    this.uTime.value = this.animTime;
  }
}
