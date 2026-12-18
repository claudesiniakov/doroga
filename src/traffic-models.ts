import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { projectX, projectZ } from './surface-ray';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { spline, loft, type CarConfig, type CarModel } from './loft';
import { createAutomotivePaint, type AutomotivePaintFinish } from './car-paint';
import { Shape, type ShapeDef } from './car-shape';
export { Shape, type ShapeDef };
import { clamp, mulberry32, smoothstep } from './noise';
import { makePlateTexture } from './textures';
import { buildKedr } from './car-kedr';
import cars from './cars.json';
import trafficPackMeta from './traffic-pack-meta.json';
import { VAN, vanShape, vanGreenhouse, vanBodyClassify } from './van-shape';
import { applyInsuranceStripes, brandTextures } from './brand/insurance-livery';

export interface PoliceRig {
  vis: TrafficVisual<'sedan'>;
  body: THREE.Group;
  red: THREE.MeshStandardMaterial;
  blue: THREE.MeshStandardMaterial;
  redGlow: THREE.Sprite;
  blueGlow: THREE.Sprite;
  head: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  officer?: THREE.Group;
}

let cachedBeaconGlowTex: THREE.CanvasTexture | undefined;
function getBeaconGlowTexture(): THREE.CanvasTexture {
  if (cachedBeaconGlowTex) return cachedBeaconGlowTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const rad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  rad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  rad.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  rad.addColorStop(0.52, 'rgba(255,255,255,0.28)');
  rad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 128, 128);
  cachedBeaconGlowTex = new THREE.CanvasTexture(c);
  return cachedBeaconGlowTex;
}

let cachedDpsGltfPromise: Promise<GLTF> | undefined;
let resolvedDpsGltf: GLTF | undefined;
let cachedDpsOfficerPromise: Promise<GLTF> | undefined;
let resolvedDpsOfficerGltf: GLTF | undefined;
let cachedTrafficPackPromise: Promise<GLTF> | undefined;
let resolvedTrafficPackGltf: GLTF | undefined;

export function preloadTrafficPack(): Promise<GLTF> {
  if (!cachedTrafficPackPromise) {
    const loader = new GLTFLoader();
    cachedTrafficPackPromise = loader.loadAsync('./models/traffic-pack.glb').then((gltf) => {
      resolvedTrafficPackGltf = gltf;
      return gltf;
    });
  }
  return cachedTrafficPackPromise;
}

/** Гарантирует отсутствие вырожденных нулевых/NaN-нормалей в импортированной геометрии GLB. */
function sanitizeGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  const n = g.getAttribute('normal');
  if (!n) {
    g.computeVertexNormals();
  } else {
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i), y = n.getY(i), z = n.getZ(i);
      const q = x * x + y * y + z * z;
      if (!Number.isFinite(q) || q < 1e-8) {
        n.setXYZ(i, 0, 1, 0);
      }
    }
    n.needsUpdate = true;
  }
  g.computeBoundingSphere();
  return g;
}

const GLB_PART_MAP: Record<string, MatKey> = {
  Body_paint: 'paint',
  Body_paint2: 'paint2',
  Body_glass: 'glass',
  Body_black: 'black',
  Body_chrome: 'chrome',
  Body_grey: 'grey',
  Body_beacon: 'beacon',
  Head: 'head',
  Plate: 'plate',
  Logo: 'logo',
  Chevron: 'chevron',
};

/** Извлекает готовый TrafficTemplate из единого GLB-пакета public/models/traffic-pack.glb. */
export function extractTrafficGlbTemplate<K extends string>(kind: K): TrafficTemplate<K> | null {
  if (!resolvedTrafficPackGltf) return null;
  const veh = resolvedTrafficPackGltf.scene.getObjectByName(`Vehicle_${kind}`);
  if (!veh) return null;
  veh.updateMatrixWorld(true);
  const invVeh = veh.matrixWorld.clone().invert();
  const prefix = `${kind}__`;
  const parts = new Map<MatKey, THREE.BufferGeometry>();
  const emptyGeo = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([], 3));
    return g;
  };
  let tail: THREE.BufferGeometry | undefined;
  let blinkL: THREE.BufferGeometry | undefined;
  let blinkR: THREE.BufferGeometry | undefined;
  const axles: TrafficTemplate<K>['axles'] = [];

  for (const child of veh.children) {
    const raw = child.name.startsWith(prefix) ? child.name.slice(prefix.length) : child.name;
    if (raw === 'Axle_F' || raw === 'Axle_R') {
      let rubber: THREE.BufferGeometry | undefined;
      let rim: THREE.BufferGeometry | undefined;
      child.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        const mn = m.name.endsWith('__Rubber') ? 'Rubber' : m.name.endsWith('__Rim') ? 'Rim' : m.name;
        if (mn === 'Rubber') rubber = sanitizeGeometry(m.geometry);
        else if (mn === 'Rim') rim = sanitizeGeometry(m.geometry);
      });
      axles.push({
        z: child.position.z,
        y: child.position.y,
        rubber: rubber ?? emptyGeo(),
        rim: rim ?? emptyGeo(),
      });
      continue;
    }
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) continue;
    const g = sanitizeGeometry(mesh.geometry);
    const rel = invVeh.clone().multiply(mesh.matrixWorld);
    g.applyMatrix4(rel);
    g.computeBoundingSphere();
    if (raw === 'Tail') { tail = g; continue; }
    if (raw === 'BlinkL') { blinkL = g; continue; }
    if (raw === 'BlinkR') { blinkR = g; continue; }
    const matKey = GLB_PART_MAP[raw];
    if (matKey) parts.set(matKey, g);
  }

  const meta = (trafficPackMeta as Record<string, {
    length: number; width: number; wheelR: number; headGlow?: number[];
  }>)[kind];
  const hg = meta?.headGlow;
  return {
    kind,
    length: meta?.length ?? 4.5,
    width: meta?.width ?? 1.9,
    wheelR: meta?.wheelR ?? 0.33,
    headGlowPos: hg && hg.length >= 3 ? [hg[0], hg[1], hg[2]] : undefined,
    parts,
    axles,
    tail: tail ?? emptyGeo(),
    blinkL: blinkL ?? emptyGeo(),
    blinkR: blinkR ?? emptyGeo(),
  };
}

export function preloadDpsModel(): Promise<GLTF> {
  if (!cachedDpsGltfPromise) {
    const loader = new GLTFLoader();
    cachedDpsGltfPromise = loader.loadAsync('./models/dps-patrol.glb').then((gltf) => {
      resolvedDpsGltf = gltf;
      return gltf;
    });
  }
  return cachedDpsGltfPromise;
}

export function preloadDpsOfficerModel(): Promise<GLTF> {
  if (!cachedDpsOfficerPromise) {
    const loader = new GLTFLoader();
    cachedDpsOfficerPromise = loader.loadAsync('./models/dps-officer.glb').then((gltf) => {
      resolvedDpsOfficerGltf = gltf;
      return gltf;
    });
  }
  return cachedDpsOfficerPromise;
}

// Оси моделей трафика: +Z — вперёд, +Y — вверх, +X — ЛЕВЫЙ борт (базис «вверх × вперёд»).
/** Ключи материалов: детали модели склеиваются по ним — несколько draw call на машину. */
export type MatKey = 'paint' | 'paint2' | 'glass' | 'black' | 'chrome' | 'grey' | 'head' | 'beacon' | 'plate' | 'logo' | 'chevron' | 'rubber' | 'rim' | 'wood';
const TEXTURED: MatKey[] = ['plate', 'logo', 'chevron'];

export class Builder {
  private parts = new Map<MatKey, THREE.BufferGeometry[]>();
  add(geo: THREE.BufferGeometry, key: MatKey, pos?: THREE.Vector3Like, rot?: THREE.Euler, scale?: THREE.Vector3Like) {
    const g = geo.clone();
    if (!TEXTURED.includes(key)) g.deleteAttribute('uv');
    else if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    if (!g.index) {
      const count = g.getAttribute('position').count;
      const idx = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
      for (let i = 0; i < count; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pos?.x ?? 0, pos?.y ?? 0, pos?.z ?? 0),
      new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler()),
      new THREE.Vector3(scale?.x ?? 1, scale?.y ?? 1, scale?.z ?? 1));
    g.applyMatrix4(m);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key)!.push(g);
    return this;
  }
  box(w: number, h: number, d: number, key: MatKey, pos: THREE.Vector3Like, r = 0, rot?: THREE.Euler) {
    const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    this.add(g, key, pos, rot);
    g.dispose();
    return this;
  }
  /** Разбить сетку с группами (результат loft) по материалам с сохранением индексации. */
  addGroups(geo: THREE.BufferGeometry, keys: MatKey[]) {
    const idx = geo.index!.array;
    const posAttr = geo.getAttribute('position');
    const norAttr = geo.getAttribute('normal');
    const totalVerts = posAttr.count;
    const remap = new Int32Array(totalVerts);
    for (const gr of geo.groups) {
      remap.fill(-1);
      let used = 0;
      const end = gr.start + gr.count;
      for (let i = gr.start; i < end; i++) {
        const v = idx[i];
        if (remap[v] === -1) remap[v] = used++;
      }
      const outPos = new Float32Array(used * 3);
      const outNor = new Float32Array(used * 3);
      const outIdx = used > 65535 ? new Uint32Array(gr.count) : new Uint16Array(gr.count);
      for (let v = 0; v < totalVerts; v++) {
        const nv = remap[v];
        if (nv === -1) continue;
        outPos[nv * 3] = posAttr.getX(v);
        outPos[nv * 3 + 1] = posAttr.getY(v);
        outPos[nv * 3 + 2] = posAttr.getZ(v);
        outNor[nv * 3] = norAttr.getX(v);
        outNor[nv * 3 + 1] = norAttr.getY(v);
        outNor[nv * 3 + 2] = norAttr.getZ(v);
      }
      for (let i = 0; i < gr.count; i++) outIdx[i] = remap[idx[gr.start + i]];
      const sub = new THREE.BufferGeometry();
      sub.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
      sub.setAttribute('normal', new THREE.BufferAttribute(outNor, 3));
      sub.setIndex(new THREE.BufferAttribute(outIdx, 1));
      this.add(sub, keys[gr.materialIndex ?? 0]);
      sub.dispose();
    }
    return this;
  }
  build(): Map<MatKey, THREE.BufferGeometry> {
    const out = new Map<MatKey, THREE.BufferGeometry>();
    for (const [k, list] of this.parts) {
      const g = mergeGeometries(list, false);
      for (const item of list) item.dispose();
      if (g) { g.computeBoundingSphere(); out.set(k, g); }
    }
    return out;
  }
}

// ——— колёса: ось целиком (оба колеса одним мешем) вращается вокруг X ———
export function axleGeometry(R: number, rimR: number, W: number, halfTrack: number, dual: boolean, sides = [-1, 1]) {
  const prof: THREE.Vector2[] = [];
  const sh = Math.min(0.05, R * 0.12);
  prof.push(new THREE.Vector2(rimR, -W / 2 + 0.01), new THREE.Vector2(R - sh * 1.6, -W / 2));
  for (let i = 0; i <= 4; i++) { const a = -Math.PI / 2 + (i / 4) * (Math.PI / 2); prof.push(new THREE.Vector2(R - sh + Math.cos(a) * sh, -W / 2 + sh + Math.sin(a) * sh)); }
  for (let i = 0; i <= 4; i++) { const a = (i / 4) * (Math.PI / 2); prof.push(new THREE.Vector2(R - sh + Math.cos(a) * sh, W / 2 - sh + Math.sin(a) * sh)); }
  prof.push(new THREE.Vector2(R - sh * 1.6, W / 2), new THREE.Vector2(rimR, W / 2 - 0.01));
  const tire = new THREE.LatheGeometry(prof, 18);
  tire.rotateZ(Math.PI / 2);
  const rubber = new Builder(), rim = new Builder();
  const xs = dual ? [halfTrack - W * 0.52, halfTrack + W * 0.52] : [halfTrack];
  for (const side of sides) {
    for (const x of xs) {
      rubber.add(tire, 'rubber', { x: side * x, y: 0, z: 0 });
      const face = new THREE.CylinderGeometry(rimR, rimR, 0.02, 16);
      face.rotateZ(Math.PI / 2);
      rim.add(face, 'rim', { x: side * (x + W * 0.35 * (x === xs[xs.length - 1] ? 1 : -1)), y: 0, z: 0 });
      // спицы/вырезы: тёмные пластины на диске
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const hole = new THREE.BoxGeometry(0.03, rimR * 0.38, rimR * 0.22);
        rubber.add(hole, 'rubber', { x: side * (x + W * 0.36), y: Math.cos(a) * rimR * 0.58, z: Math.sin(a) * rimR * 0.58 }, new THREE.Euler(a, 0, 0));
      }
      const hub = new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.3, 0.06, 10);
      hub.rotateZ(Math.PI / 2);
      rim.add(hub, 'rim', { x: side * (x + W * 0.38), y: 0, z: 0 });
    }
  }
  return { rubber: rubber.build().get('rubber')!, rim: rim.build().get('rim')! };
}

export type TrafficKind = 'sedan' | 'truck' | 'van' | 'tow' | 'limo' | 'classic' | 'kedr';

export interface TrafficTemplate<K extends string = TrafficKind> {
  kind: K;
  length: number;
  width: number;
  parts: Map<MatKey, THREE.BufferGeometry>;
  details?: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  tail: THREE.BufferGeometry;         // задние фонари (меняют материал при торможении)
  blinkL: THREE.BufferGeometry;
  blinkR: THREE.BufferGeometry;
  axles: { z: number; y: number; rubber: THREE.BufferGeometry; rim: THREE.BufferGeometry }[];
  wheelR: number;
  headGlowPos?: [number, number, number];
}

function buildSedan(variant: 'sedan' | 'police' | 'limo' | 'classic' = 'sedan'): TrafficTemplate {
  const police = variant === 'police';
  const limo = variant === 'limo';
  const classic = variant === 'classic';
  const sedan = variant === 'sedan';
  const cabinShift = classic ? 0.17 : 0;
  const rearDoor = -0.98, middleDoor = -0.20, frontDoor = 0.63;
  const sh = new Shape(classic ? {
    halfLen: 2.075,
    top: [[-2.075, 0.925], [-2.02, 0.98], [-1.24, 0.99], [-0.45, 1.01], [0.75, 1.01], [1.13, 0.955], [1.78, 0.94], [2.02, 0.927], [2.075, 0.87]],
    bottom: [[-2.075, 0.43], [-1.88, 0.35], [-1.5, 0.26], [1.44, 0.26], [1.89, 0.32], [2.075, 0.42]],
    width: [[-2.075, 0.77], [-1.75, 0.80], [-0.5, 0.81], [0.85, 0.81], [1.75, 0.79], [2.075, 0.75]],
    planFront: 44, planRear: 40, axles: [1.410, -1.014], wheelR: 0.30, archR: 0.345, archBlend: 0.043,
    seLow: 10, seHigh: 14, tumble: 0.028,
  } : {
    halfLen: 2.3,
    top: [[-2.3, 0.72], [-2.26, 0.9], [-2.05, 0.985], [-1.5, 1.0], [-1.0, 0.985], [0, 0.94], [0.9, 0.905], [1.4, 0.865], [1.95, 0.79], [2.2, 0.69], [2.3, 0.5]],
    bottom: [[-2.3, 0.44], [-2.15, 0.31], [-1.8, 0.22], [1.8, 0.21], [2.15, 0.25], [2.3, 0.34]],
    width: [[-2.3, 0.82], [-1.9, 0.885], [-1.3, 0.9], [0, 0.9], [1.4, 0.9], [1.9, 0.87], [2.3, 0.78]],
    planFront: 5, planRear: 10, axles: [1.4, -1.38], wheelR: 0.31, archR: 0.355, archBlend: police ? 0.04 : undefined,
  });
  const b = new Builder();
  const bodyRows = sh.body(48, 14);
  if (classic) {
    for (const row of bodyRows) for (const point of row) {
      const alongHood = smoothstep(1.01, 1.48, point.z) * (1 - smoothstep(2.00, 2.075, point.z));
      const crest = 1 - smoothstep(0.22, 0.37, Math.abs(point.x));
      point.y += 0.041 * alongHood * crest * smoothstep(sh.top(point.z) - 0.09, sh.top(point.z), point.y);
    }
  }
  const body = loft(bodyRows, () => 0, true, true);
  b.add(body, 'paint');

  // «аквариум» седана: лобовое, крыша, задняя стойка, багажник отдельно
  const zA = classic ? 0.89 + cabinShift : 1.0, zC = classic ? -1.33 + cabinShift : -1.42;
  const roof = classic
    ? spline([[zC, sh.top(zC)], [-0.87 + cabinShift, 1.42], [-0.76 + cabinShift, 1.45], [0.28 + cabinShift, 1.45], [0.38 + cabinShift, 1.42], [zA, sh.top(zA)]])
    : spline([[zC, sh.top(zC)], [-1.05, 1.24], [-0.6, 1.42], [0.25, 1.44], [0.65, 1.26], [zA, sh.top(zA)]]);
  const GR = 22, GK = 14;
  const angles = Array.from({ length: GK + 1 }, (_, k) => Math.PI * k / GK);
  if (classic || sedan) {
    angles.splice(angles.length - 1, 0, Math.PI - 0.001);
    angles.splice(1, 0, 0.001);
  }
  const sOf = angles.map((angle) => Math.sin(angle));
  const gRows: THREE.Vector3[][] = [];
  const cabinStations = Array.from({ length: GR }, (_, r) => zC + ((zA - zC) * r) / (GR - 1));
  if (classic) cabinStations.push(...[rearDoor, middleDoor - 0.026, middleDoor + 0.026, frontDoor].map((z) => z + cabinShift));
  cabinStations.sort((a, b) => a - b);
  for (const z of cabinStations) {
    // Ниже линия стыка с кузовом шире, а профиль крыши остаётся прежним.
    const yb = sh.top(z) - (sedan ? 0.105 : police || classic ? 0.06 : 0.03);
    const H = Math.max(0, roof(z) - yb);
    const wb = sh.xAt(z, yb) - (sedan ? 0.012 : 0.03);
    const wr = sedan || classic ? wb * 0.92 : Math.min(wb, 0.7);
    const ring: THREE.Vector3[] = [];
    for (const angle of angles) {
      const phi = Math.PI - angle;
      const s = Math.sin(phi), c = Math.cos(phi);
      const height = Math.pow(s, classic ? 0.28 : 2 / 3.4);
      const a = wb + (wr - wb) * Math.min(1, (classic ? height : s) * 1.1);
      ring.push(new THREE.Vector3(Math.sign(c) * a * Math.pow(Math.abs(c), classic ? 0.28 : sedan ? 0.42 : 2 / 2.4), yb + H * height, z));
    }
    gRows.push(ring);
  }
  const gh = loft(gRows, (p, _r, c) => {
    const s = (sOf[c] + sOf[c + 1]) / 2, z = p.z - cabinShift;
    if (classic) {
      if (s < 0.001) return 0;
      if ((z > 0.38 && s > 0.58) || (z < -0.90 && s > 0.67)) return 1;
      const height = clamp((p.y - 1.02) / 0.40, 0, 1);
      if (s > 0.79 || z < rearDoor + 0.12 * height || z > frontDoor - 0.24 * height) return 0;
      return Math.abs(z - middleDoor) < 0.026 ? 2 : 1;
    }
    if (s < 0.07) return 2;
    if (z > 0.45) return s > 0.6 && s < 0.74 ? 0 : 1;
    if (z > -0.8) {
      if (s > 0.78) return 0;
      if (Math.abs(z + 0.15) < 0.04 || (limo && Math.abs(z + 0.53) < 0.035)) return 2;
      return 1;
    }
    if (s > 0.4 && s < 0.86) return 0;
    return 1;
  }, false, false);
  b.addGroups(gh, ['paint', 'glass', 'black']);
  b.box(1.16, 0.44, 3.5, 'black', { x: 0, y: 0.47, z: 0 });

  // Накладки повторяют поверхность кузова, включая закругления к крыльям.
  const projectionMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const shell = new THREE.Mesh(body, projectionMaterial);
  const panel = (w: number, h: number, x: number, y: number, end: 1 | -1, offset: number) => {
    const geometry = new THREE.PlaneGeometry(w, h, Math.ceil(w / 0.02), Math.ceil(h / 0.02));
    if (end < 0) geometry.rotateY(Math.PI);
    const points = geometry.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      const px = x + points.getX(i), py = y + points.getY(i);
      const z = projectZ(shell, px, py, end > 0) ?? sh.surfaceZ(px, py, end);
      points.setXYZ(i, px, py, z + end * offset);
    }
    geometry.computeVertexNormals();
    return geometry;
  };

  const tail = new Builder(), bl = new Builder(), br = new Builder();
  if (classic) {
    b.add(panel(0.68, 0.298, 0, 0.771, 1, 0.025), 'chrome');
    b.add(panel(0.625, 0.247, 0, 0.771, 1, 0.035), 'black');
    for (const y of [0.669, 0.706, 0.743, 0.780, 0.817, 0.854]) {
      b.add(panel(0.59, 0.010, 0, y, 1, 0.042), 'chrome');
    }
    b.add(panel(0.49, 0.15, 0, 0.673, -1, 0.012), 'black');

    for (const end of [-1, 1] as const) {
      b.add(panel(1.50, 0.11, 0, 0.475, end, 0.021), 'black');
      b.add(panel(1.38, 0.023, 0, 0.515, end, 0.031), 'chrome');
    }
    for (const side of [-1, 1]) {
      b.add(panel(0.34, 0.21, side * 0.51, 0.738, 1, 0.018), 'black');
      b.add(panel(0.227, 0.161, side * 0.478, 0.744, 1, 0.028), 'head');
      for (const x of [0.425, 0.478, 0.531]) {
        b.add(panel(0.004, 0.151, side * x, 0.744, 1, 0.033), 'chrome');
      }
      b.add(panel(0.048, 0.166, side * 0.637, 0.744, 1, 0.028), 'beacon');
      b.add(panel(0.37, 0.16, side * 0.51, 0.72, -1, 0.018), 'black');
      tail.add(panel(0.30, 0.055, side * 0.51, 0.757, -1, 0.026), 'head');
      (side > 0 ? bl : br).add(panel(0.13, 0.043, side * 0.59, 0.69, -1, 0.026), 'head');
      b.add(panel(0.12, 0.043, side * 0.445, 0.69, -1, 0.026), 'chrome');
      const sidePoint = (y: number, z: number, lift: number) => {
        const x = projectX(shell, y, z, side > 0) ?? side * sh.xAt(z, y);
        return new THREE.Vector3(x + side * lift, y, z);
      };
      const trim = Array.from({ length: 19 }, (_, i) => sidePoint(0.735, -1.74 + i * 3.48 / 18, 0.008));
      b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(trim), 36, 0.008, 6, false), 'black');
      const rearDoorBottom = -0.80;
      const sill = sh.base(0) + 0.028;
      const addDoorSeam = (points: THREE.Vector3[]) => {
        b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.0035, 5, false), 'black');
      };
      for (const [topZ, bottomZ] of [[rearDoor, rearDoorBottom], [middleDoor, middleDoor], [frontDoor, frontDoor]]) {
        const belt = sh.top(topZ + cabinShift) - 0.049;
        const points = Array.from({ length: 17 }, (_, i) => {
          const y = sill + (belt - sill) * i / 16;
          const z = topZ + (bottomZ - topZ) * (1 - smoothstep(0.48, 0.73, y));
          return sidePoint(y, z + cabinShift, 0.004);
        });
        addDoorSeam(points);
      }
      addDoorSeam(Array.from({ length: 17 }, (_, i) => sidePoint(sill, cabinShift + rearDoorBottom + (frontDoor - rearDoorBottom) * i / 16, 0.004)));
      b.add(new DecalGeometry(shell, new THREE.Vector3(side * 0.81, 0.565, 0.215 + cabinShift),
        new THREE.Euler(0, side * Math.PI / 2, 0), new THREE.Vector3(0.31, 0.31, 0.18)), 'logo');
      b.box(0.025, 0.032, 0.067, 'beacon', sidePoint(0.825, 1.01 + cabinShift, 0.006), 0.006);
      for (const z of [-0.72 + cabinShift, 0.05 + cabinShift]) {
        const y = sh.top(z) - 0.15, x = side * (sh.xAt(z, y) + 0.005);
        b.box(0.028, 0.023, 0.095, 'chrome', { x, y, z }, 0.008);
      }
      const y = 1.04, z = 0.6 + cabinShift;
      b.box(0.16, 0.09, 0.075, 'black', { x: side * 0.82, y, z }, 0.018);
      b.box(0.13, 0.068, 0.009, 'chrome', { x: side * 0.82, y, z: z - 0.04 });
    }
    b.add(panel(0.39, 0.10, 0, 0.675, -1, 0.022), 'plate');
  } else {
    b.add(panel(0.98, 0.10, 0, 0.43, 1, 0.014), 'black');
    b.add(panel(0.82, 0.018, 0, 0.448, 1, 0.024), 'chrome');
    for (const side of [-1, 1]) {
      b.add(panel(0.32, 0.10, side * 0.56, 0.64, 1, 0.014), 'black');
      b.add(panel(0.28, 0.062, side * 0.56, 0.646, 1, 0.026), 'head');

      b.add(panel(0.30, 0.09, side * 0.55, 0.81, -1, 0.014), 'black');
      tail.add(panel(0.18, 0.038, side * 0.515, 0.812, -1, 0.024), 'head');
      (side > 0 ? bl : br).add(panel(0.05, 0.038, side * 0.66, 0.812, -1, 0.024), 'head');

      if (limo) {
        for (const z of [-0.73, -0.34, 0.13]) {
          const y = sh.top(z) - 0.16;
          const x = side * (sh.xAt(z, y) + 0.009);
          b.box(0.027, 0.026, 0.083, 'chrome', { x, y, z }, 0.008);
        }
      }

      const mz = 0.82, my = sh.top(mz) + 0.08, mx = sh.xAt(mz, sh.top(mz) - 0.05) + 0.05;
      b.box(0.12, 0.09, 0.06, 'paint', { x: side * mx, y: my, z: mz }, 0.02);
      b.box(0.09, 0.07, 0.01, 'chrome', { x: side * mx, y: my, z: mz - 0.035 });
    }
    b.add(panel(0.52, 0.112, 0, 0.55, -1, 0.016), 'plate');
  }
  if (police) {
    // Полоса повторяет изгиб бортов и остаётся на кузове у колёсных арок.
    for (const side of [-1, 1]) {
      const stripe = new DecalGeometry(
        shell,
        new THREE.Vector3(side * 0.55, 0.75, 0.05),
        new THREE.Euler(0, side * Math.PI / 2, 0),
        new THREE.Vector3(3.24, 0.14, 0.95),
      );
      b.add(stripe, 'logo');
    }
  }
  projectionMaterial.dispose();
  const wheelR = sh.d.wheelR;
  const axles = sh.d.axles.map((z) => ({ z, y: wheelR, ...axleGeometry(wheelR, classic ? 0.19 : 0.2, classic ? 0.18 : 0.22, classic ? 0.68 : 0.76, false) }));
  const parts = b.build(), tailGeo = tail.build().get('head')!;
  const blinkL = bl.build().get('head')!, blinkR = br.build().get('head')!;
  if (limo) {
    // Удлиняем салон на два метра, сохраняя пропорции торцов и колёс.
    const stretch = (z: number) => clamp((z + 1.08) / 1.73, 0, 1);
    const stretchedZ = (z: number, t: number) => z + 2 * t * t * (3 - 2 * t) - 1;
    const normal = new THREE.Vector3();
    for (const geometry of [...parts.values(), tailGeo, blinkL, blinkR]) {
      const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
      for (let i = 0; i < positions.count; i++) {
        const z = positions.getZ(i), t = stretch(z);
        positions.setZ(i, stretchedZ(z, t));
        normal.fromBufferAttribute(normals, i);
        normal.z /= 1 + 12 * t * (1 - t) / 1.73;
        normal.normalize();
        normals.setXYZ(i, normal.x, normal.y, normal.z);
      }
      geometry.computeBoundingSphere();
    }
    for (const axle of axles) axle.z = stretchedZ(axle.z, stretch(axle.z));
  }
  return {
    kind: police ? 'sedan' : variant, length: limo ? 6.6 : sh.d.halfLen * 2, width: classic ? 1.65 : 1.8,
    parts, wheelR, axles, tail: tailGeo, blinkL, blinkR,
  };
}

function buildKedrTraffic(): TrafficTemplate {
  const config = (cars as CarConfig[]).find((car) => car.id === 'kedr')!;
  const car = buildKedr(config);
  const body = new Map<THREE.Material, Builder>();
  car.root.updateMatrixWorld(true);
  car.body.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry.clone() as THREE.BufferGeometry;
    geometry.applyMatrix4(object.matrixWorld);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const add = (part: THREE.BufferGeometry, material: THREE.Material) => {
      let builder = body.get(material);
      if (!builder) { builder = new Builder(); body.set(material, builder); }
      builder.add(part, 'plate');
    };
    if (!Array.isArray(object.material)) add(geometry, materials[0]);
    else {
      for (const group of geometry.groups) {
        const part = geometry.clone();
        part.setIndex(Array.from(geometry.index!.array.slice(group.start, group.start + group.count)));
        add(part, materials[group.materialIndex ?? 0]);
      }
    }
  });
  const details = [...body].filter(([material]) => material !== car.tailMat).map(([material, builder]) => ({
    material, geometry: builder.build().get('plate')!,
  }));
  const tail = body.get(car.tailMat)!.build().get('plate')!;
  const noBlink = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  const axles = car.wheels.filter((wheel) => wheel.steer.position.x > 0).map(({ steer }) => ({
    z: steer.position.z, y: steer.position.y,
    ...axleGeometry(car.wheelR, 0.21, 0.19, steer.position.x, false),
  }));
  return {
    kind: 'kedr', length: car.length, width: car.width, wheelR: car.wheelR, axles,
    parts: new Map(), details, tail, blinkL: noBlink, blinkR: noBlink,
  };
}

/** Минивэн в трафике: та же форма, что у «Простора 7», но проще — без рейлингов и спойлера, фонари горизонтальные. */
function buildVanTraffic(): TrafficTemplate {
  const sh = vanShape();
  const b = new Builder();
  const classifyBody = vanBodyClassify(sh);
  // Передний и задний свесы оставляем чистой окраской (без зубчатой классификации квадов на скруглённом бампере)
  b.addGroups(loft(sh.body(48, 14), (p) => (Math.abs(p.z) < 2.05 ? classifyBody(p) : 0), true, true), ['paint', 'black']);
  const gh = vanGreenhouse(sh, 60, 22);
  b.addGroups(loft(gh.rows, gh.classify, false, false), ['paint', 'glass', 'black']);
  b.box(1.38, 0.48, 3.9, 'black', { x: 0, y: 0.5, z: -0.05 });
  // Аккуратная нижняя решётка радиатора и задний диффузор на переднем/заднем бамперах без z-fighting
  b.box(1.06, 0.115, 0.06, 'black', { x: 0, y: 0.44, z: sh.surfaceZ(0.32, 0.44, 1) - 0.004 }, 0.025);
  b.box(1.04, 0.09, 0.05, 'black', { x: 0, y: 0.41, z: sh.surfaceZ(0.32, 0.41, -1) + 0.006 }, 0.02);
  for (const side of [-1, 1]) {
    // Фары встроены заподлицо в верхний скос бампера (ниже кромки капота) со светлой LED-линзой
    const y = 0.68, x = 0.59, z = sh.surfaceZ(x, y, 1);
    b.box(0.34, 0.088, 0.075, 'glass', { x: side * x, y, z: z - 0.028 }, 0.024, new THREE.Euler(0, side * 0.32, 0));
    b.box(0.28, 0.052, 0.045, 'head', { x: side * (x - 0.01), y, z: z - 0.002 }, 0.014, new THREE.Euler(0, side * 0.32, 0));
    // зеркала
    const mz = 1.18, my = sh.top(mz) + 0.07, mx = sh.xAt(mz, sh.top(mz) - 0.04) + 0.05;
    b.box(0.14, 0.1, 0.08, 'paint', { x: side * mx, y: my, z: mz }, 0.025);
    b.box(0.11, 0.08, 0.01, 'chrome', { x: side * mx, y: my, z: mz - 0.045 });
  }
  b.box(0.84, 0.028, 0.04, 'chrome', { x: 0, y: 0.65, z: sh.surfaceZ(0.38, 0.65, 1) + 0.008 });
  const tail = new Builder(), bl = new Builder(), br = new Builder();
  for (const side of [-1, 1]) {
    const y = 0.92, x = 0.62, z = sh.surfaceZ(x, y, -1);
    b.box(0.5, 0.13, 0.06, 'glass', { x: side * x, y, z: z + 0.015 }, 0.025);
    tail.box(0.34, 0.06, 0.04, 'head', { x: side * (x - 0.04), y: y + 0.015, z: z - 0.01 }, 0.012);
    (side > 0 ? bl : br).box(0.1, 0.05, 0.04, 'head', { x: side * (x + 0.17), y: y - 0.02, z: z - 0.008 }, 0.01);
  }
  const pz = sh.surfaceZ(0.27, 0.8, -1);
  b.box(0.52, 0.112, 0.012, 'plate', { x: 0, y: 0.8, z: pz - 0.008 }, 0, new THREE.Euler(0, Math.PI, 0));
  const axles = [VAN.axF, VAN.axR].map((z) => ({ z, y: VAN.R, ...axleGeometry(VAN.R, 0.22, 0.22, VAN.track, false) }));
  return {
    kind: 'van', length: 4.8, width: 1.9, parts: b.build(), wheelR: VAN.R, axles,
    tail: tail.build().get('head')!, blinkL: bl.build().get('head')!, blinkR: br.build().get('head')!,
  };
}

function buildTruck(): TrafficTemplate {
  const b = new Builder();
  const cabZ0 = 2.05, cabZ1 = 4.1, cabW = 2.36;
  const cz = (cabZ0 + cabZ1) / 2, cd = cabZ1 - cabZ0;
  // кабина
  b.box(cabW, 2.2, cd, 'paint', { x: 0, y: 2.12, z: cz }, 0.14);
  b.box(cabW - 0.04, 0.5, cd - 0.1, 'paint', { x: 0, y: 1.05, z: cz + 0.02 }, 0.06);
  // обтекатель над кабиной
  b.box(2.3, 0.55, 1.5, 'paint', { x: 0, y: 3.42, z: 2.95 }, 0.12, new THREE.Euler(0.32, 0, 0));
  // лобовое стекло и боковые окна
  b.box(2.08, 0.92, 0.04, 'glass', { x: 0, y: 2.62, z: cabZ1 + 0.005 }, 0.02);
  for (const side of [-1, 1]) {
    b.box(0.04, 0.78, 1.0, 'glass', { x: side * (cabW / 2 + 0.003), y: 2.58, z: 3.5 }, 0.01);
    b.box(0.03, 1.2, 0.02, 'black', { x: side * (cabW / 2 + 0.006), y: 1.75, z: 2.95 });  // зазор двери
    b.box(0.05, 0.04, 0.22, 'chrome', { x: side * (cabW / 2 + 0.02), y: 1.95, z: 2.75 });  // ручка
    // зеркала на кронштейнах
    b.box(0.32, 0.04, 0.04, 'black', { x: side * (cabW / 2 + 0.15), y: 2.75, z: 3.95 });
    b.box(0.08, 0.5, 0.18, 'black', { x: side * (cabW / 2 + 0.3), y: 2.6, z: 3.95 }, 0.03);
    b.box(0.06, 0.44, 0.01, 'chrome', { x: side * (cabW / 2 + 0.3), y: 2.6, z: 3.855 });
    // подножки и крылья передних колёс
    b.box(0.3, 0.05, 0.6, 'grey', { x: side * 1.05, y: 0.62, z: 2.6 });
    b.box(0.32, 0.06, 1.25, 'black', { x: side * 1.06, y: 1.07, z: 3.05 }, 0.03);
    // фары
    b.box(0.42, 0.24, 0.06, 'glass', { x: side * 0.86, y: 1.2, z: cabZ1 + 0.02 }, 0.04);
    b.box(0.3, 0.06, 0.04, 'head', { x: side * 0.86, y: 1.25, z: cabZ1 + 0.05 }, 0.02);
  }
  // решётка с хромовыми полосами и бампер
  b.box(1.5, 0.62, 0.04, 'black', { x: 0, y: 1.62, z: cabZ1 + 0.01 }, 0.02);
  for (let i = 0; i < 5; i++) b.box(1.42, 0.025, 0.03, 'chrome', { x: 0, y: 1.38 + i * 0.12, z: cabZ1 + 0.035 });
  b.box(2.42, 0.36, 0.28, 'grey', { x: 0, y: 0.82, z: cabZ1 - 0.02 }, 0.06);
  // рама, бак, ящики
  b.box(1.0, 0.28, 8.0, 'black', { x: 0, y: 0.72, z: 0 });
  const tank = new THREE.CylinderGeometry(0.3, 0.3, 1.1, 20);
  tank.rotateX(Math.PI / 2);
  b.add(tank, 'chrome', { x: 0.92, y: 0.8, z: 1.15 });
  b.box(0.5, 0.45, 0.8, 'black', { x: -0.95, y: 0.82, z: 1.2 }, 0.03);
  // фургон
  const boxZ0 = -4.1, boxZ1 = 1.88, boxW = 2.5, boxY0 = 1.08, boxH = 2.72;
  b.box(boxW, boxH, boxZ1 - boxZ0, 'paint2', { x: 0, y: boxY0 + boxH / 2, z: (boxZ0 + boxZ1) / 2 }, 0.05);
  b.box(boxW + 0.02, 0.12, boxZ1 - boxZ0 + 0.02, 'grey', { x: 0, y: boxY0 + 0.04, z: (boxZ0 + boxZ1) / 2 });
  b.box(boxW + 0.02, 0.06, boxZ1 - boxZ0 + 0.02, 'grey', { x: 0, y: boxY0 + boxH - 0.03, z: (boxZ0 + boxZ1) / 2 });
  // логотип перевозчика по бортам
  const logo = new THREE.PlaneGeometry(4.6, 1.15);
  b.add(logo, 'logo', { x: boxW / 2 + 0.004, y: 2.5, z: -1.2 }, new THREE.Euler(0, Math.PI / 2, 0));
  b.add(logo, 'logo', { x: -boxW / 2 - 0.004, y: 2.5, z: -1.2 }, new THREE.Euler(0, -Math.PI / 2, 0));
  // задние двери: две створки, запорные штанги, петли
  const rz = boxZ0 - 0.012;
  for (const side of [-1, 1]) {
    b.box(1.21, 2.56, 0.03, 'paint2', { x: side * 0.615, y: boxY0 + boxH / 2, z: rz });
    for (const x of [0.28, 0.98]) {
      const bar = new THREE.CylinderGeometry(0.018, 0.018, 2.5, 8);
      b.add(bar, 'chrome', { x: side * x, y: boxY0 + boxH / 2, z: rz - 0.04 });
      b.box(0.08, 0.05, 0.05, 'chrome', { x: side * x, y: boxY0 + 0.25, z: rz - 0.04 });
      b.box(0.08, 0.05, 0.05, 'chrome', { x: side * x, y: boxY0 + boxH - 0.25, z: rz - 0.04 });
    }
    for (const y of [0.5, 1.35, 2.2]) b.box(0.12, 0.08, 0.05, 'grey', { x: side * 1.2, y: boxY0 + y, z: rz - 0.02 });
    b.box(0.2, 0.05, 0.05, 'grey', { x: side * 0.4, y: boxY0 + 1.3, z: rz - 0.045 }); // ручки
  }
  b.box(0.015, 2.56, 0.035, 'black', { x: 0, y: boxY0 + boxH / 2, z: rz - 0.005 });
  // светоотражающая полоса и противоподкатный брус
  b.add(new THREE.PlaneGeometry(2.42, 0.1), 'chevron', { x: 0, y: boxY0 + 0.16, z: rz - 0.03 }, new THREE.Euler(0, Math.PI, 0));
  b.box(2.3, 0.14, 0.12, 'grey', { x: 0, y: 0.52, z: boxZ0 + 0.05 });
  b.add(new THREE.PlaneGeometry(2.28, 0.1), 'chevron', { x: 0, y: 0.52, z: boxZ0 - 0.012 }, new THREE.Euler(0, Math.PI, 0));
  for (const side of [-1, 1]) {
    b.box(0.6, 0.55, 0.02, 'black', { x: side * 0.98, y: 0.48, z: -3.1 });  // брызговики
    b.box(0.06, 0.6, 0.06, 'black', { x: side * 0.95, y: 0.8, z: boxZ0 + 0.1 }); // кронштейны фонарей
    b.box(0.5, 0.16, 0.08, 'black', { x: side * 0.95, y: 0.86, z: boxZ0 - 0.0 }, 0.02);
    b.box(0.32, 0.18, 0.4, 'black', { x: side * 1.05, y: 1.0, z: -2.3 }); // крылья задних колёс
  }
  b.box(0.52, 0.112, 0.012, 'plate', { x: 0, y: 0.82, z: boxZ0 - 0.03 }, 0, new THREE.Euler(0, Math.PI, 0));
  const tail = new Builder(), bl = new Builder(), br = new Builder();
  for (const side of [-1, 1]) {
    tail.box(0.18, 0.1, 0.03, 'head', { x: side * 0.86, y: 0.86, z: boxZ0 - 0.05 }, 0.01);
    (side > 0 ? bl : br).box(0.12, 0.1, 0.03, 'head', { x: side * 1.1, y: 0.86, z: boxZ0 - 0.05 }, 0.01);
    // габаритные огни по верхним углам фургона
    tail.box(0.1, 0.06, 0.03, 'head', { x: side * 1.12, y: boxY0 + boxH - 0.12, z: rz - 0.03 }, 0.01);
  }
  const axles = [
    { z: 3.05, y: 0.5, ...axleGeometry(0.5, 0.3, 0.3, 0.95, false) },
    { z: -2.3, y: 0.5, ...axleGeometry(0.5, 0.3, 0.27, 0.8, true) },
  ];
  return {
    kind: 'truck', length: 8.25, width: 2.5, parts: b.build(), wheelR: 0.5, axles,
    tail: tail.build().get('head')!, blinkL: bl.build().get('head')!, blinkR: br.build().get('head')!,
  };
}

/** Эвакуатор со сдвижной платформой, лебёдкой и жёлтым маячком. */
function buildTow(): TrafficTemplate {
  const b = new Builder();
  const cabZ = 2.03, cabFront = 2.95, rear = -3.2;
  b.box(1.0, 0.26, 5.9, 'black', { x: 0, y: 0.64, z: -0.1 });
  b.box(2.08, 1.56, 1.82, 'paint', { x: 0, y: 1.62, z: cabZ }, 0.13);
  b.box(1.83, 0.65, 0.04, 'glass', { x: 0, y: 1.91, z: cabFront }, 0.02);
  b.box(2.14, 0.24, 0.23, 'black', { x: 0, y: 0.86, z: cabFront - 0.01 }, 0.06);
  b.box(1.25, 0.23, 0.04, 'black', { x: 0, y: 1.17, z: cabFront + 0.012 }, 0.02);
  for (const y of [1.11, 1.18, 1.25]) {
    b.box(1.12, 0.018, 0.024, 'chrome', { x: 0, y, z: cabFront + 0.036 });
  }

  const deckY = 1.03, deckZ = -0.76;
  b.box(2.22, 0.16, 3.38, 'grey', { x: 0, y: deckY, z: deckZ }, 0.04);
  b.box(2.20, 0.14, 0.81, 'grey', { x: 0, y: 0.93, z: -2.84 }, 0.035, new THREE.Euler(-0.25, 0, 0));
  for (const side of [-1, 1]) {
    b.box(0.042, 0.52, 0.93, 'glass', { x: side * 1.035, y: 1.91, z: 2.38 }, 0.015);
    b.box(0.05, 0.04, 0.18, 'grey', { x: side * 1.043, y: 1.50, z: 1.98 }, 0.012);
    b.box(0.24, 0.04, 0.04, 'black', { x: side * 1.10, y: 1.95, z: 2.76 });
    b.box(0.09, 0.27, 0.16, 'black', { x: side * 1.24, y: 1.88, z: 2.76 }, 0.03);
    b.box(0.27, 0.12, 0.035, 'head', { x: side * 0.83, y: 1.17, z: cabFront + 0.02 }, 0.015);
    b.box(0.56, 0.033, 3.2, 'black', { x: side * 0.68, y: deckY + 0.09, z: deckZ });
    for (let i = 0; i < 10; i++) {
      b.box(0.53, 0.016, 0.035, 'grey', { x: side * 0.68, y: deckY + 0.106, z: 0.64 - i * 0.31 });
    }
    b.box(0.045, 0.08, 3.32, 'paint', { x: side * 1.105, y: deckY, z: deckZ });
    b.box(0.55, 0.33, 0.025, 'black', { x: side * 0.85, y: 0.54, z: -2.24 });
  }

  b.box(2.10, 0.47, 0.10, 'black', { x: 0, y: 1.29, z: 0.93 }, 0.045);
  b.add(new THREE.CylinderGeometry(0.09, 0.09, 0.33, 12).rotateZ(Math.PI / 2),
    'chrome', { x: 0, y: deckY + 0.19, z: 0.78 });
  b.box(0.87, 0.055, 0.22, 'black', { x: 0, y: 2.42, z: 1.93 }, 0.02);
  b.box(0.81, 0.11, 0.19, 'beacon', { x: 0, y: 2.49, z: 1.93 }, 0.045);

  b.box(2.12, 0.18, 0.13, 'black', { x: 0, y: 0.67, z: rear });
  b.add(new THREE.PlaneGeometry(2.04, 0.08), 'chevron', { x: 0, y: 0.84, z: rear - 0.056 }, new THREE.Euler(0, Math.PI, 0));
  b.box(0.52, 0.112, 0.012, 'plate', { x: 0, y: 0.66, z: rear - 0.071 }, 0, new THREE.Euler(0, Math.PI, 0));

  const tail = new Builder(), bl = new Builder(), br = new Builder();
  for (const side of [-1, 1]) {
    tail.box(0.22, 0.075, 0.025, 'head', { x: side * 0.79, y: 0.68, z: rear - 0.07 }, 0.01);
    (side > 0 ? bl : br).box(0.092, 0.075, 0.025, 'head', { x: side * 0.96, y: 0.68, z: rear - 0.07 }, 0.01);
  }
  const wheelR = 0.39;
  const axles = [
    { z: 1.82, y: wheelR, ...axleGeometry(wheelR, 0.23, 0.21, 0.87, false) },
    { z: -1.62, y: wheelR, ...axleGeometry(wheelR, 0.23, 0.19, 0.82, true) },
  ];
  return {
    kind: 'tow', length: 6.55, width: 2.3, parts: b.build(), wheelR, axles,
    tail: tail.build().get('head')!, blinkL: bl.build().get('head')!, blinkR: br.build().get('head')!,
  };
}

// ——— материалы (общие для всех машин) ———
function logoTexture(name: string, accent: string, textColor = accent) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 1024, 256);
  g.fillStyle = accent;
  g.fillRect(0, 200, 1024, 22);
  g.fillRect(0, 232, 1024, 8);
  g.font = 'italic 800 124px "Arial Black", Arial, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillStyle = textColor;
  g.fillText(name, 512, 100, 960);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function chevronTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, 512, 32);
  g.fillStyle = '#c4101a';
  for (let x = -32; x < 544; x += 48) {
    g.beginPath();
    g.moveTo(x, 32); g.lineTo(x + 24, 32); g.lineTo(x + 56, 0); g.lineTo(x + 32, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SEDAN_COLORS: [string, number][] = [
  ['#eef0f2', 4], ['#c6cbd2', 4], ['#4a515c', 3], ['#6c737d', 3], ['#294678', 2], ['#9a1b26', 1.5], ['#d0be9a', 1], ['#2f6147', 1], ['#d4d9df', 2],
];
const CLASSIC_COLORS = SEDAN_COLORS.filter(([color]) => color !== '#eef0f2');
const CAB_COLORS: [string, number][] = [['#f0f2f4', 3], ['#b81c24', 2], ['#275db0', 2], ['#e6841c', 1], ['#4a515c', 1]];
const BRANDS: [string, string][] = [['ТРАНЗИТ-7', '#1f4f9c'], ['ВЕКТОР', '#c4101a'], ['СЕВЕРНЫЙ ПУТЬ', '#16723a'], ['', '#888']];

let classicTemplate: TrafficTemplate | undefined;

export class TrafficAssets {
  private sedanTemplate?: TrafficTemplate;
  private policeSedan?: TrafficTemplate;
  private limoTemplate?: TrafficTemplate;
  private truckTemplate?: TrafficTemplate;
  private vanTemplate?: TrafficTemplate;
  private towTemplate?: TrafficTemplate;
  private kedrTemplate?: TrafficTemplate;
  get kedr() { return this.kedrTemplate ??= extractTrafficGlbTemplate('kedr') ?? buildKedrTraffic(); }
  get sedan() { return this.sedanTemplate ??= extractTrafficGlbTemplate('sedan') ?? buildSedan(); }
  get classic() { return this.classicTemplate ??= extractTrafficGlbTemplate('classic') ?? (classicTemplate ??= buildSedan('classic')); }
  get limo() { return this.limoTemplate ??= extractTrafficGlbTemplate('limo') ?? buildSedan('limo'); }
  get truck() { return this.truckTemplate ??= extractTrafficGlbTemplate('truck') ?? buildTruck(); }
  get van() { return this.vanTemplate ??= extractTrafficGlbTemplate('van') ?? buildVanTraffic(); }
  get tow() { return this.towTemplate ??= extractTrafficGlbTemplate('tow') ?? buildTow(); }
  private classicTemplate?: TrafficTemplate;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private paints = new Map<string, THREE.MeshPhysicalMaterial>();
  readonly mats: Record<Exclude<MatKey, 'paint' | 'paint2' | 'logo' | 'plate' | 'wood'>, THREE.Material>;
  readonly tailOff = new THREE.MeshStandardMaterial({ color: 0x3a0000, emissive: 0xff1a12, emissiveIntensity: 1.6, roughness: 0.3 });
  readonly tailOn = new THREE.MeshStandardMaterial({ color: 0x5a0000, emissive: 0xff1a12, emissiveIntensity: 7, roughness: 0.3 });
  readonly blinkOff = new THREE.MeshStandardMaterial({ color: 0x4a2a00, emissive: 0xff8a00, emissiveIntensity: 0.05, roughness: 0.3 });
  readonly blinkOn = new THREE.MeshStandardMaterial({ color: 0x6a3a00, emissive: 0xff9a10, emissiveIntensity: 6, roughness: 0.3 });
  readonly headOncoming = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8e6, emissiveIntensity: 9.0, roughness: 0.12, toneMapped: false });
  readonly headFlash = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 18.0, roughness: 0.08, toneMapped: false });
  private readonly headGlowMat: THREE.SpriteMaterial;
  private readonly headGlowFlashMat: THREE.SpriteMaterial;
  private readonly triangleOuterMat = new THREE.MeshStandardMaterial({ color: 0xd92424, emissive: 0xff2218, emissiveIntensity: 2.2, roughness: 0.25, side: THREE.DoubleSide });
  private readonly triangleStandMat = new THREE.MeshStandardMaterial({ color: 0x1e2229, roughness: 0.65, metalness: 0.5 });
  private triangleGeo?: THREE.BufferGeometry;
  private triangleStandGeo?: THREE.BufferGeometry;
  readonly logos: THREE.Material[];
  private readonly lightLogos: THREE.Material[];
  private readonly riderLeatherMat = new THREE.MeshStandardMaterial({ color: 0x303744, roughness: 0.54, metalness: 0.08, envMapIntensity: 1.0 });
  readonly plates: THREE.Material[];
  private rnd = mulberry32(99);

  constructor() {
    this.mats = {
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1218, roughness: 0.04, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.4 }),
      black: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.6 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe2e6ec, metalness: 1, roughness: 0.14, envMapIntensity: 1.4 }),
      grey: new THREE.MeshStandardMaterial({ color: 0x5c626b, metalness: 0.65, roughness: 0.42, envMapIntensity: 1.2 }),
      beacon: new THREE.MeshStandardMaterial({ color: 0xff9c20, emissive: 0xff9a10, emissiveIntensity: 1.5, roughness: 0.28 }),
      head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2f5ff, emissiveIntensity: 2.2, roughness: 0.2 }),
      chevron: new THREE.MeshStandardMaterial({ map: chevronTexture(), roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.08 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.88 }),
      rim: new THREE.MeshStandardMaterial({ color: 0xc4cad2, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.35 }),
    };
    (this.mats.chevron as THREE.MeshStandardMaterial).emissiveMap = (this.mats.chevron as THREE.MeshStandardMaterial).map;
    this.logos = BRANDS.map(([n, a]) => n
      ? new THREE.MeshStandardMaterial({ map: logoTexture(n, a), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 })
      : new THREE.MeshStandardMaterial({ visible: false }));
    this.lightLogos = BRANDS.map(([n, a]) => n
      ? new THREE.MeshStandardMaterial({ map: logoTexture(n, a === '#16723a' ? '#5ae28a' : a === '#1f4f9c' ? '#62b6ff' : '#ff5a5f', '#f4f7fb'), transparent: true, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2 })
      : new THREE.MeshStandardMaterial({ visible: false }));
    this.plates = ['ВРТ 214', 'КМН 508', 'СЕВ 731', 'ТРН 066', 'ОКА 390'].map((t) =>
      new THREE.MeshStandardMaterial({ map: makePlateTexture(t), roughness: 0.4 }));
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128; glowCanvas.height = 128;
    const gg = glowCanvas.getContext('2d')!;
    const grad = gg.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.24, 'rgba(255,248,224,0.92)');
    grad.addColorStop(0.55, 'rgba(255,236,184,0.34)');
    grad.addColorStop(1, 'rgba(255,224,160,0)');
    gg.fillStyle = grad;
    gg.fillRect(0, 0, 128, 128);
    // Тонкий горизонтальный блик ДХО для мгновенной читаемости встречного потока днём
    const streak = gg.createLinearGradient(6, 64, 122, 64);
    streak.addColorStop(0, 'rgba(255,255,255,0)');
    streak.addColorStop(0.5, 'rgba(255,252,240,0.85)');
    streak.addColorStop(1, 'rgba(255,255,255,0)');
    gg.fillStyle = streak;
    gg.fillRect(6, 59, 116, 10);
    const glowTex = new THREE.CanvasTexture(glowCanvas);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    this.headGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xfff8e6,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.headGlowFlashMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    // Мягкая общая контактная тень под машинами трафика (1 текстура на весь автопарк)
    const shCv = document.createElement('canvas');
    shCv.width = 128; shCv.height = 256;
    const sg = shCv.getContext('2d')!;
    sg.save();
    sg.scale(1, 2);
    const sGrd = sg.createRadialGradient(64, 64, 14, 64, 64, 62);
    sGrd.addColorStop(0, 'rgba(5, 8, 15, 0.80)');
    sGrd.addColorStop(0.58, 'rgba(5, 8, 15, 0.44)');
    sGrd.addColorStop(1, 'rgba(5, 8, 15, 0)');
    sg.fillStyle = sGrd;
    sg.fillRect(0, 0, 128, 128);
    sg.restore();
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shCv),
      transparent: true,
      depthWrite: false,
    });
  }

  private pick(list: [string, number][]) {
    const total = list.reduce((a, [, w]) => a + w, 0);
    let r = this.rnd() * total;
    for (const [c, w] of list) { r -= w; if (r <= 0) return c; }
    return list[0][0];
  }

  paint(color: string, finish: AutomotivePaintFinish = 'auto') {
    const key = `${finish}:${color}`;
    let m = this.paints.get(key);
    if (!m) {
      m = createAutomotivePaint(color, finish);
      this.paints.set(key, m);
    }
    return m;
  }

  private policeStripeMat?: THREE.MeshStandardMaterial;
  private dpsPlateTex?: THREE.CanvasTexture;
  private dpsLabelTex?: THREE.CanvasTexture;

  prewarm(kind: TrafficKind | 'police') {
    if (kind === 'police') {
      void preloadDpsModel().catch(() => undefined);
      return;
    }
    void this[kind];
  }

  private getDpsPlateTex() {
    if (this.dpsPlateTex) return this.dpsPlateTex;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d')!;
    // Синий служебный номер полиции РФ (ГОСТ Р 50577 тип 20)
    g.fillStyle = '#0b47a1'; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 56);
    g.beginPath(); g.moveTo(192, 4); g.lineTo(192, 60); g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '800 36px "Arial Black", Arial'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText('А 0012', 98, 34);
    g.font = '800 24px Arial'; g.fillText('77', 222, 26);
    g.font = '700 11px Arial'; g.fillText('RUS', 222, 47);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return this.dpsPlateTex = t;
  }

  private getDpsLabelTex() {
    if (this.dpsLabelTex) return this.dpsLabelTex;
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#004ea8'; g.fillRect(0, 14, 512, 100);
    g.fillStyle = '#ffffff';
    g.font = '900 72px "Arial Black", Arial'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText('ДПС', 256, 66);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return this.dpsLabelTex = t;
  }

  private getPoliceStripe() {
    if (this.policeStripeMat) return this.policeStripeMat;
    const t = this.getDpsLabelTex();
    return this.policeStripeMat = new THREE.MeshStandardMaterial({
      map: t, roughness: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
  }

  /** Патрульная машина ДПС на базе скульпченной 3D-модели (public/models/dps-patrol.glb) с российской ливреей, LED-мигалкой и инспектором. */
  createPolice(withInspector = true): PoliceRig {
    const root = new THREE.Group();
    root.name = 'dps_patrol';
    const body = new THREE.Group();
    root.add(body);

    // Жемчужно-белый металлик с кобальтово-синей полосой ДПС по бортам, капоту и багажнику
    const paintMat = createAutomotivePaint(0xf2f6fa, 'auto');
    paintMat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vDpsP;\nvarying vec3 vDpsN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDpsP = position;\nvDpsN = normal;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vDpsP;
varying vec3 vDpsN;
vec3 dpsLivery(vec3 p, vec3 n, vec3 base) {
  const vec3 blue = vec3(0.006, 0.085, 0.42);
  // Боковая синяя полоса ДПС по всей длине борта (y = 0.62..0.80)
  float sideBelt = smoothstep(0.45, 0.72, abs(n.x))
    * smoothstep(0.61, 0.63, p.y) * (1.0 - smoothstep(0.79, 0.81, p.y))
    * smoothstep(-2.35, -2.20, p.z) * (1.0 - smoothstep(2.25, 2.40, p.z));
  // Синий кант капота и крышки багажника
  float hoodBand = smoothstep(0.55, 0.80, n.y)
    * (smoothstep(1.30, 1.36, p.z) * (1.0 - smoothstep(1.62, 1.68, p.z))
       + smoothstep(-2.12, -2.06, p.z) * (1.0 - smoothstep(-1.82, -1.76, p.z)))
    * (1.0 - smoothstep(0.66, 0.72, abs(p.x)));
  return mix(base, blue, clamp(sideBelt + hoodBand, 0.0, 1.0));
}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = dpsLivery(vDpsP, normalize(vDpsN), diffuseColor.rgb);');
    };
    paintMat.customProgramCacheKey = () => 'dps-patrol-livery';

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x060b12, roughness: 0.03, metalness: 0.12, clearcoat: 1.0, transparent: true, opacity: 0.88,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x13161b, roughness: 0.62, metalness: 0.15 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc2ccd6, roughness: 0.18, metalness: 0.90 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4df, emissiveIntensity: 2.2 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x700202, emissive: 0xd80404, emissiveIntensity: 1.4 });
    const red = new THREE.MeshStandardMaterial({ color: 0x450000, emissive: 0xff160c, emissiveIntensity: 0.25, roughness: 0.15 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x001048, emissive: 0x1a5cff, emissiveIntensity: 0.25, roughness: 0.15 });
    // Аддитивные дневные ореолы LED-мигалки (L-062): читаются на ярком солнце и снегу без лишних теней
    const glowTex = getBeaconGlowTexture();
    const makeBeaconSprite = (hex: number, x: number) => {
      const mat = new THREE.SpriteMaterial({
        map: glowTex,
        color: hex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(x, 1.44, -0.30);
      sp.scale.set(1.25, 0.85, 1);
      body.add(sp);
      return sp;
    };
    const redGlow = makeBeaconSprite(0xff2a1a, 0.36);
    const blueGlow = makeBeaconSprite(0x2878ff, -0.36);
    const matMap: Record<string, THREE.Material> = {
      PolicePaint: paintMat,
      PoliceGlass: glassMat,
      PoliceTrim: trimMat,
      PoliceChrome: chromeMat,
      PoliceHead: headMat,
      PoliceTail: tailMat,
      PoliceRed: red,
      PoliceBlue: blue,
    };

    const shadowCasters: THREE.Mesh[] = [];
    const mountDps = (gltf: GLTF) => {
      const clone = gltf.scene.clone(true);
      clone.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const remap = (m: THREE.Material) => matMap[m.name.replace(/\.\d+$/, '')] ?? m;
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(remap) : remap(mesh.material);
        const isGlassOrLight = /Glass|Head|Tail|Lightbar/i.test(mesh.name);
        mesh.castShadow = !isGlassOrLight;
        mesh.receiveShadow = !isGlassOrLight;
        if (mesh.castShadow) shadowCasters.push(mesh);
      });
      body.add(clone);
    };
    if (resolvedDpsGltf) mountDps(resolvedDpsGltf);
    else void preloadDpsModel().then(mountDps).catch((err) => console.error('dps-patrol.glb load error:', err));

    // Надписи «ДПС» на дверях и синие служебные номера РФ спереди и сзади
    const labelMat = this.getPoliceStripe();
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.22), labelMat);
      door.position.set(side * 0.965, 0.71, 0.08);
      door.rotation.y = side * Math.PI / 2;
      body.add(door);
    }
    const plateMat = new THREE.MeshStandardMaterial({ map: this.getDpsPlateTex(), roughness: 0.35, metalness: 0.15 });
    const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.11), plateMat);
    rearPlate.position.set(0, 0.62, -2.42);
    rearPlate.rotation.y = Math.PI;
    body.add(rearPlate);
    const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.11), plateMat);
    frontPlate.position.set(0, 0.43, 2.48);
    body.add(frontPlate);

    // Мягкая радиальная контактная тень под патрульной машиной (без жёсткого прямоугольного контура)
    const carShCv = document.createElement('canvas');
    carShCv.width = 128; carShCv.height = 256;
    const csg = carShCv.getContext('2d')!;
    csg.save();
    csg.scale(1, 2);
    const carGrad = csg.createRadialGradient(64, 64, 14, 64, 64, 62);
    carGrad.addColorStop(0, 'rgba(5, 8, 15, 0.80)');
    carGrad.addColorStop(0.58, 'rgba(5, 8, 15, 0.45)');
    carGrad.addColorStop(1, 'rgba(5, 8, 15, 0)');
    csg.fillStyle = carGrad;
    csg.fillRect(0, 0, 128, 128);
    csg.restore();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 5.55),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(carShCv), transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.018;
    root.add(shadowPlane);

    // Инспектор ДПС (скульптурный 3D GLB): стоит на БЕЗОПАСНОЙ внешней обочине (-X = вправо к отбойнику,
    // никогда не на полосе выезда!), в светоотражающем жилете ДПС с полосатым жезлом
    let officer: THREE.Group | undefined;
    if (withInspector) {
      const man = new THREE.Group();
      man.name = 'dpsOfficer';
      const mountOfficer = (gltf: GLTF) => {
        const clone = gltf.scene.clone(true);
        clone.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          shadowCasters.push(mesh);
        });
        man.add(clone);
      };
      if (resolvedDpsOfficerGltf) mountOfficer(resolvedDpsOfficerGltf);
      else void preloadDpsOfficerModel().then(mountOfficer).catch((err) => console.error('dps-officer.glb load error:', err));

      // Мягкая радиальная контактная тень под ботинками инспектора (без жёсткого края круга)
      const shCanvas = document.createElement('canvas');
      shCanvas.width = 64;
      shCanvas.height = 64;
      const sctx = shCanvas.getContext('2d')!;
      const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 31);
      grad.addColorStop(0, 'rgba(5, 8, 15, 0.72)');
      grad.addColorStop(0.55, 'rgba(5, 8, 15, 0.36)');
      grad.addColorStop(1, 'rgba(5, 8, 15, 0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 64, 64);
      const shTex = new THREE.CanvasTexture(shCanvas);
      const manShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, 0.92),
        new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false }),
      );
      manShadow.rotation.x = -Math.PI / 2;
      manShadow.position.y = 0.015;
      man.add(manShadow);

      // Безопасная позиция на правой кромке обочины (d = 5.90 + 1.24 = 7.14 м, с чистым зазором до отбойника 7.85 м)
      man.position.set(-1.24, 0, -4.15);
      man.rotation.y = Math.PI + 0.36;
      root.add(man);
      officer = man;
    }

    const dummyTail = new THREE.Mesh();
    const emptyGeo = new THREE.BufferGeometry();
    const template: TrafficTemplate<'sedan'> = {
      kind: 'sedan', length: 4.95, width: 2.00, wheelR: 0.34,
      axles: [{ z: 1.5, y: 0.34, rubber: emptyGeo, rim: emptyGeo }, { z: -1.4, y: 0.34, rubber: emptyGeo, rim: emptyGeo }],
      parts: new Map(), tail: emptyGeo,
      blinkL: emptyGeo, blinkR: emptyGeo,
    };
    const vis: TrafficVisual<'sedan'> = {
      root, body, axles: [], tail: dummyTail, blinkL: dummyTail, blinkR: dummyTail,
      shadowCasters, template,
    };
    return { vis, body, red, blue, redGlow, blueGlow, head: headMat, tail: tailMat, officer };
  }

  /** Новый экземпляр машины трафика. */
  create(kind: TrafficKind): TrafficVisual {
    return this.createVisual(this[kind]);
  }

  createClassicPlayer(config: CarConfig): CarModel {
    const paint = this.paint(config.color).clone();
    const setStripes = applyInsuranceStripes(paint);
    const plate = new THREE.MeshStandardMaterial({ map: makePlateTexture(config.plate), roughness: 0.4 });
    const livery = new THREE.MeshStandardMaterial({
      map: brandTextures().mark, transparent: true, depthWrite: false, roughness: 0.3,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, visible: false,
    });
    const { root, body, tail, template } = this.createVisual(this.classic, undefined, { paint, player: { plate, livery } });
    root.name = 'car';
    const { length, width, wheelR } = template;
    const wheels = [-1, 1].flatMap((side) => {
      const { rubber, rim } = axleGeometry(wheelR, 0.19, 0.18, 0, false, [side]);
      return template.axles.map(({ z, y }) => {
        const steer = new THREE.Group(), spin = new THREE.Group();
        steer.position.set(side * 0.68, y, z);
        const tire = new THREE.Mesh(rubber, this.mats.rubber);
        tire.castShadow = true;
        spin.add(tire, new THREE.Mesh(rim, this.mats.rim));
        steer.add(spin);
        root.add(steer);
        return { steer, spin, front: z > 0 };
      });
    });
    const tailMat = this.tailOff.clone();
    tail.material = tailMat;
    const headMat = (this.mats.head as THREE.MeshStandardMaterial).clone();
    for (const part of body.children) {
      if (part instanceof THREE.Mesh && part.material === this.mats.head) part.material = headMat;
    }
    return {
      root, body, wheels, paint, tailMat, headMat, length, width, wheelR,
      setBrake(on) { tailMat.emissiveIntensity = 1.6 + on * 5.4; },
      setHeadlights(on) { headMat.emissiveIntensity = 2.2 + on * 3; },
      setLivery(on) { setStripes(on); livery.visible = on; },
    };
  }

  createPrototype<K extends string>(template: TrafficTemplate<K>, colors: [string, number][], options: {
    secondary?: THREE.Material; wood?: THREE.Material; wheelsOnBody?: boolean;
  }) {
    return this.createVisual(template, undefined, { ...options, colors });
  }

  private createVisual<K extends string>(t: TrafficTemplate<K>, policeStripe?: THREE.Material, options?: {
    paint?: THREE.MeshPhysicalMaterial; colors?: [string, number][];
    secondary?: THREE.Material; wood?: THREE.Material; wheelsOnBody?: boolean;
    player?: { plate: THREE.Material; livery: THREE.Material };
  }): TrafficVisual<K> {
    const player = options?.player;
    const kind = t.kind;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const palette = kind === 'classic' ? CLASSIC_COLORS : kind === 'sedan' || kind === 'van' ? SEDAN_COLORS : CAB_COLORS;
    const color = this.pick(options?.colors ?? palette);
    const paint = options?.paint ?? this.paint(policeStripe ? '#f2f5f8' : kind === 'tow' ? '#e89e20' : kind === 'limo' ? '#444b57' : color, 'auto');
    const paint2Finish: AutomotivePaintFinish = kind === 'truck' ? 'commercial' : 'auto';
    const boxColor = this.rnd() < 0.75 ? '#eef0f2' : this.pick([['#c4c9d0', 1], ['#2b5492', 1], ['#d0be9a', 1]]);
    const paint2 = options?.secondary ?? this.paint(boxColor, paint2Finish);
    const logoIdx = Math.floor(this.rnd() * this.logos.length);
    const logo = player?.livery ?? (kind === 'truck' && boxColor === '#2b5492' ? this.lightLogos[logoIdx] : this.logos[logoIdx]);
    const plate = player?.plate ?? this.plates[Math.floor(this.rnd() * this.plates.length)];
    const shadowCasters: THREE.Mesh[] = [];
    let headMesh: THREE.Mesh | undefined;
    for (const [k, g] of t.parts) {
      if (k === 'logo' && kind === 'classic' && !player) continue;
      const mat = k === 'paint' ? paint : k === 'paint2' ? paint2 : k === 'logo' ? (policeStripe ?? logo) : k === 'plate' ? plate : k === 'wood' ? options?.wood : (k === 'black' && kind === 'moto') ? this.riderLeatherMat : this.mats[k];
      if (!mat) continue;
      const m = new THREE.Mesh(g, mat);
      m.userData.sharedGeo = true;
      m.castShadow = k === 'paint' || k === 'paint2';
      m.receiveShadow = k === 'paint' || k === 'paint2';
      if (m.castShadow) shadowCasters.push(m);
      if (k === 'head') headMesh = m;
      body.add(m);
    }
    for (const detail of t.details ?? []) {
      const mesh = new THREE.Mesh(detail.geometry, detail.material);
      mesh.userData.sharedGeo = true;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      body.add(mesh);
    }
    const tail = new THREE.Mesh(t.tail, this.tailOff);
    const bl = new THREE.Mesh(t.blinkL, this.blinkOff);
    const br = new THREE.Mesh(t.blinkR, this.blinkOff);
    tail.userData.sharedGeo = bl.userData.sharedGeo = br.userData.sharedGeo = true;
    body.add(tail, bl, br);
    const axles = player ? [] : t.axles.map((a) => {
      const g = new THREE.Group();
      g.position.set(0, a.y, a.z);
      const r = new THREE.Mesh(a.rubber, this.mats.rubber);
      r.userData.sharedGeo = true;
      r.castShadow = false;
      const rimMesh = new THREE.Mesh(a.rim, this.mats.rim);
      rimMesh.userData.sharedGeo = true;
      g.add(r, rimMesh);
      (options?.wheelsOnBody ? body : root).add(g);
      return g;
    });
    let headGlow: THREE.Group | undefined;
    if (!player && (kind === 'sedan' || kind === 'classic' || kind === 'van' || kind === 'truck' || kind === 'kedr' || kind === 'limo' || kind === 'tow' || kind === 'moto')) {
      headGlow = new THREE.Group();
      headGlow.visible = false;
      const hx = t.headGlowPos ? t.headGlowPos[0] : kind === 'truck' ? 0.84 : kind === 'van' || kind === 'kedr' ? 0.68 : kind === 'classic' ? 0.50 : 0.56;
      const hy = t.headGlowPos ? t.headGlowPos[1] : kind === 'truck' ? 1.18 : kind === 'van' ? 0.92 : kind === 'kedr' ? 0.84 : kind === 'classic' ? 0.74 : 0.65;
      const hz = t.headGlowPos ? t.headGlowPos[2] : t.length * 0.5 + 0.06;
      const sides = hx < 0.05 ? [0] : [-1, 1];
      for (const side of sides) {
        const sp = new THREE.Sprite(this.headGlowMat);
        sp.position.set(side * hx, hy, hz);
        sp.scale.set(0.95, 0.62, 1);
        headGlow.add(sp);
      }
      body.add(headGlow);
    }
    if (!player) {
      const blob = new THREE.Mesh(new THREE.PlaneGeometry(t.width * 1.14, t.length * 1.12), this.shadowMat);
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = 0.016;
      blob.renderOrder = 1;
      root.add(blob);
    }
    return { root, body, tail, blinkL: bl, blinkR: br, head: headMesh, headGlow, axles, template: t, shadowCasters };
  }

  /** Светоотражающий знак аварийной остановки (устанавливается на обочине за сломанной машиной). */
  createWarningTriangle(): THREE.Group {
    if (!this.triangleGeo) {
      const outer = new THREE.Shape();
      outer.moveTo(0, 0.78);
      outer.lineTo(-0.46, 0.05);
      outer.lineTo(0.46, 0.05);
      outer.closePath();
      const hole = new THREE.Path();
      hole.moveTo(0, 0.56);
      hole.lineTo(-0.27, 0.17);
      hole.lineTo(0.27, 0.17);
      hole.closePath();
      outer.holes.push(hole);
      this.triangleGeo = new THREE.ExtrudeGeometry(outer, { depth: 0.04, bevelEnabled: false });
      this.triangleGeo.translate(0, 0, -0.02);
      this.triangleStandGeo = new THREE.BoxGeometry(0.56, 0.05, 0.30);
      this.triangleStandGeo.translate(0, 0.025, 0);
    }
    const g = new THREE.Group();
    const tri = new THREE.Mesh(this.triangleGeo, this.triangleOuterMat);
    const stand = new THREE.Mesh(this.triangleStandGeo!, this.triangleStandMat);
    tri.userData.sharedGeo = stand.userData.sharedGeo = true;
    g.add(tri, stand);
    return g;
  }

  setHeadGlow(glow: THREE.Group | undefined, active: boolean, flashing: boolean) {
    if (!glow) return;
    glow.visible = active;
    if (!active) return;
    const sx = flashing ? 2.25 : 0.98;
    const sy = flashing ? 1.45 : 0.62;
    const mat = flashing ? this.headGlowFlashMat : this.headGlowMat;
    for (const child of glow.children) {
      const sp = child as THREE.Sprite;
      sp.material = mat;
      sp.scale.set(sx, sy, 1);
    }
  }

  dispose() {
    const disposeTemplate = (t?: TrafficTemplate) => {
      if (!t) return;
      for (const g of t.parts.values()) g.dispose();
      t.tail.dispose(); t.blinkL.dispose(); t.blinkR.dispose();
      for (const a of t.axles) { a.rubber.dispose(); a.rim.dispose(); }
      for (const d of t.details ?? []) d.geometry.dispose();
    };
    disposeTemplate(this.sedanTemplate);
    disposeTemplate(this.classicTemplate);
    disposeTemplate(this.policeSedan);
    disposeTemplate(this.limoTemplate);
    disposeTemplate(this.truckTemplate);
    disposeTemplate(this.vanTemplate);
    disposeTemplate(this.towTemplate);
    disposeTemplate(this.kedrTemplate);
    const disposeMat = (m?: THREE.Material) => {
      if (!m) return;
      const std = m as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.emissiveMap?.dispose();
      m.dispose();
    };
    for (const m of this.paints.values()) m.dispose();
    for (const m of Object.values(this.mats)) disposeMat(m);
    for (const m of this.logos) disposeMat(m);
    for (const m of this.lightLogos) disposeMat(m);
    for (const m of this.plates) disposeMat(m);
    this.riderLeatherMat.dispose();
    disposeMat(this.policeStripeMat);
    this.tailOff.dispose(); this.tailOn.dispose();
    this.blinkOff.dispose(); this.blinkOn.dispose();
    this.headOncoming.dispose(); this.headFlash.dispose();
    this.headGlowMat.map?.dispose(); this.headGlowMat.dispose(); this.headGlowFlashMat.dispose();
    this.shadowMat.map?.dispose(); this.shadowMat.dispose();
    this.triangleOuterMat.dispose(); this.triangleStandMat.dispose();
    this.triangleGeo?.dispose(); this.triangleStandGeo?.dispose();
  }
}

export interface TrafficVisual<K extends string = TrafficKind> {
  root: THREE.Group;
  body: THREE.Group;
  tail: THREE.Mesh;
  blinkL: THREE.Mesh;
  blinkR: THREE.Mesh;
  head?: THREE.Mesh;
  headGlow?: THREE.Group;
  axles: THREE.Group[];
  template: TrafficTemplate<K>;
  shadowCasters: THREE.Mesh[];
}
