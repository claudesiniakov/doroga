import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mulberry32, vnoise2, tfbm2, tnoise2, clamp, smoothstep } from './noise';
import { applyStylizedShading } from './stylized-lighting';

// ——— утилиты геометрии с цветом в вершинах ———
type Paint = number | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);
const _p = new THREE.Vector3(), _nn = new THREE.Vector3(), _c = new THREE.Color();

function prep(g: THREE.BufferGeometry, paint: Paint) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  const pos = out.getAttribute('position'), nor = out.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _nn.fromBufferAttribute(nor, i);
    const c = typeof paint === 'number' ? _c.set(paint) : paint(_p, _nn);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // нулевая нормаль (вырожденный треугольник) → «вверх»: normalize(0) в шейдере даёт NaN
  for (let i = 0; i < nor.count; i++) {
    if (nor.getX(i) ** 2 + nor.getY(i) ** 2 + nor.getZ(i) ** 2 < 1e-10) nor.setXYZ(i, 0, 1, 0);
  }
  return out;
}

function at(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s));
  return g.applyMatrix4(m);
}

function merge(list: THREE.BufferGeometry[]) {
  const g = mergeGeometries(list, false)!;
  g.computeBoundingSphere();
  return g;
}

/** Случайное смещение вершин по нормали (органичная форма), швы не расходятся — шум по позиции. */
function displace(g: THREE.BufferGeometry, amp: number, freq: number, seed: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    tmp.fromBufferAttribute(pos, i);
    const n = vnoise2(tmp.x * freq + tmp.z * 0.7 * freq, tmp.y * freq, seed) - 0.5;
    const len = tmp.length() || 1;
    tmp.multiplyScalar(1 + (n * amp) / len);
    pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
  }
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

const shade = (base: number, lo: number, hi: number, y0: number, y1: number, jitter = 0.06, seed = 1) =>
  (p: THREE.Vector3) => {
    const t = clamp((p.y - y0) / (y1 - y0), 0, 1);
    const k = lo + (hi - lo) * t + (vnoise2(p.x * 3.1 + p.z * 1.7, p.y * 2.3, seed) - 0.5) * jitter;
    return _c.set(base).multiplyScalar(k);
  };

// ——— растительность ———
function spruceTier(t: number, tiers: number, lo: boolean) {
  const progress = t / (tiers - 1);
  return { r: 2.3 - progress * 1.5, h: 3.4 - progress * 1.2, y: 2.2 + t * (lo ? 2.6 : 1.6) };
}

function conifer(parts: THREE.BufferGeometry[]) {
  const geometry = merge(parts);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const mask = new Float32Array(position.count);
  const trunk = parts[0].getAttribute('position').count;
  for (let i = trunk; i < position.count; i++) {
    const patch = vnoise2(position.getX(i) * 1.7 + position.getY(i), position.getZ(i) * 1.7, 91);
    mask[i] = smoothstep(0.18, 0.62, normal.getY(i) + (patch - 0.5) * 0.48) * (0.66 + patch * 0.34);
  }
  geometry.setAttribute('snowMask', new THREE.BufferAttribute(mask, 1));
  return geometry;
}

function spruce(lo: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.CylinderGeometry(0.11, 0.22, 3.4, lo ? 5 : 7), 0, 1.7, 0), 0x5c4230));
  const tiers = lo ? 4 : 6;
  for (let t = 0; t < tiers; t++) {
    const { r, h, y } = spruceTier(t, tiers, lo);
    let cone: THREE.BufferGeometry = new THREE.ConeGeometry(r * 1.06, h * 1.04, lo ? 6 : 8, lo ? 1 : 2);
    if (!lo) cone = displace(cone.toNonIndexed(), 0.42, 1.25, 7 + t);
    parts.push(prep(at(cone, 0, y + h / 2, 0, 0, t * 0.82), shade(0x35643d, 0.72, 1.32, y, y + h, 0.22, t)));
  }
  return conifer(parts);
}

function festiveLights() {
  const parts: THREE.BufferGeometry[] = [];
  const palette = [0xff483f, 0xffcd57, 0x48cfff, 0x61ef89, 0xff82da];
  const bulb = new THREE.IcosahedronGeometry(0.105, 0);
  for (let t = 0; t < 5; t++) {
    const { r, h, y } = spruceTier(t, 5, false);
    const count = 24 - t * 3;
    for (let n = 0; n < count; n++) {
      const angle = (n / count) * Math.PI * 2 + t * 0.52;
      const rise = 0.22 + 0.11 * Math.sin(angle * 3);
      const radius = r * (1 - rise / h) + 0.07;
      const color = new THREE.Color(palette[(n + t * 2) % palette.length]).multiplyScalar(2.4);
      parts.push(prep(bulb.clone().translate(Math.cos(angle) * radius, y + rise, Math.sin(angle) * radius), () => color));
    }
  }
  const star = new THREE.Shape();
  for (let n = 0; n < 10; n++) {
    const angle = Math.PI / 2 + n * Math.PI / 5;
    const radius = n % 2 ? 0.22 : 0.48;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    if (n === 0) star.moveTo(x, y); else star.lineTo(x, y);
  }
  star.closePath();
  const golden = new THREE.Color(0xffb839).multiplyScalar(2.3);
  for (const azimuth of [0, Math.PI / 2]) {
    parts.push(prep(new THREE.ShapeGeometry(star).rotateY(azimuth).translate(0, 11.0, 0), () => golden));
  }
  bulb.dispose();
  return merge(parts);
}

function pine(lo: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const h = 8.4;
  parts.push(prep(at(new THREE.CylinderGeometry(0.11, 0.26, h, lo ? 5 : 8), 0, h / 2, 0),
    shade(0x886145, 0.68, 1.22, 0, h)));
  if (!lo) {
    // Верхние раскидистые ветви придают живой силуэт средиземноморской/прибрежной сосне
    for (let b = 0; b < 3; b++) {
      const a = b * 2.1 + 0.4;
      parts.push(prep(at(new THREE.CylinderGeometry(0.05, 0.11, 2.2, 5), Math.cos(a) * 0.55, 7.2, Math.sin(a) * 0.55, Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55), 0x7c573c));
    }
  }
  const crowns = lo ? 4 : 6;
  for (let i = 0; i < crowns; i++) {
    const angle = i * 2.39996, y = 7.1 + (i / crowns) * 2.3;
    const spread = i >= crowns - 2 ? 0.25 : 1.05 + (i % 2) * 0.45;
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1.75 - i * 0.08, lo ? 0 : 1);
    if (!lo) g = displace(g, 0.34, 1.05, 51 + i);
    parts.push(prep(at(g, Math.cos(angle) * spread, y, Math.sin(angle) * spread, 0, angle, 0, [1.15, 0.56, 1.15]),
      shade(0x4b7742, 0.72, 1.35, y - 1.1, y + 1.1, 0.20, 51 + i)));
  }
  return conifer(parts);
}

function bareTree(lo: boolean, birch: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const random = mulberry32(birch ? 97 : 113);
  const bark = birch ? 0xe8e6df : 0x4a3a2a;
  const branch = (a: THREE.Vector3, b: THREE.Vector3, base: number, tip: number) => {
    const direction = b.clone().sub(a);
    const length = direction.length();
    const geometry = new THREE.CylinderGeometry(tip, base, length, lo ? 4 : 6)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()))
      .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(prep(geometry, birch
      ? (p) => _c.set(vnoise2(p.y * 5, (p.x + p.z) * 9, 3) > 0.74 ? 0x39342f : bark)
      : bark));
  };
  const joint = new THREE.Vector3(0.09, birch ? 4.2 : 3.2, 0);
  branch(new THREE.Vector3(), joint, birch ? 0.17 : 0.29, birch ? 0.085 : 0.15);
  branch(joint, new THREE.Vector3(0.21, birch ? 9.2 : 6.25, -0.17), birch ? 0.085 : 0.15, 0.018);
  const count = lo ? 4 : 7;
  for (let i = 0; i < count; i++) {
    const angle = i * 2.4, spread = (birch ? 1.4 : 2.25) * (0.7 + random() * 0.5);
    const height = joint.y + 0.2 + (i / count) * (birch ? 3.2 : 1.5);
    const root = new THREE.Vector3(0.1, height, 0);
    const tip = new THREE.Vector3(Math.cos(angle) * spread, height + 1.2 + random(), Math.sin(angle) * spread);
    branch(root, tip, birch ? 0.052 : 0.09, 0.014);
    if (!lo) {
      const fork = root.clone().lerp(tip, 0.54);
      for (const turn of [-0.58, 0.64]) {
        const end = fork.clone().add(new THREE.Vector3(Math.cos(angle + turn), 0.9 + random() * 0.5, Math.sin(angle + turn)));
        branch(fork, end, 0.031, 0.008);
      }
    }
  }
  return merge(parts);
}

type LeafPalettes = { spring: readonly number[]; autumn: readonly number[] };

function blobTree(trunkCol: number, leafCol: number, palettes: LeafPalettes, lo: boolean, slim = false) {
  const parts: THREE.BufferGeometry[] = [];
  const th = slim ? 4.2 : 3.2;
  parts.push(prep(at(new THREE.CylinderGeometry(slim ? 0.1 : 0.16, slim ? 0.16 : 0.28, th, lo ? 5 : 8), 0, th / 2, 0), slim
    ? (p: THREE.Vector3) => _c.set(vnoise2(p.y * 6, p.x * 20, 3) > 0.72 ? 0x222222 : 0xe8e6df)
    : trunkCol));
  if (!lo) {
    for (const [ry, rz] of [[0.3, 0.6], [2.4, 0.55], [4.4, 0.7]]) {
      parts.push(prep(at(new THREE.CylinderGeometry(0.05, 0.1, 1.8, 5), 0, th - 0.4, 0, 0, ry, rz).translate(0, 0, 0), trunkCol));
    }
  }
  const firstLeaf = parts.length;
  const rnd = mulberry32(slim ? 11 : 5);
  const blobs = lo ? 3 : 6;
  for (let b = 0; b < blobs; b++) {
    const r = (slim ? 1.0 : 1.7) + rnd() * 0.9;
    const a = (b / blobs) * Math.PI * 2;
    const spread = b === 0 ? 0 : (slim ? 0.7 : 1.4);
    const y = th + (slim ? 1.2 + b * 0.8 : 1.0 + rnd() * 1.6);
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, lo ? 0 : 2);
    if (!lo) g = displace(g, 0.45, 1.1, 20 + b);
    const yc = y;
    parts.push(prep(at(g, Math.cos(a) * spread, y, Math.sin(a) * spread, 0, 0, 0, [1, slim ? 1.45 : 0.82, 1]),
      shade(leafCol, 0.72, 1.32, yc - r, yc + r, 0.26, b)));
  }
  const summer = merge(parts);
  const leafGreen = new THREE.Color(leafCol).g;
  const recolor = (palette: readonly number[]) => {
    const variant = summer.clone();
    const colors = variant.getAttribute('color');
    const tint = new THREE.Color();
    let vertex = 0;
    parts.forEach((part, index) => {
      const end = vertex + part.getAttribute('position').count;
      if (index >= firstLeaf) {
        tint.set(palette[(index - firstLeaf) % palette.length]);
        for (; vertex < end; vertex++) {
          const shade = colors.getY(vertex) / leafGreen;
          colors.setXYZ(vertex, tint.r * shade, tint.g * shade, tint.b * shade);
        }
      }
      vertex = end;
    });
    return variant;
  };
  return { summer, spring: recolor(palettes.spring), autumn: recolor(palettes.autumn) };
}

function bush(col: number, lo: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.7 + b * 0.15, lo ? 0 : 1);
    if (!lo) g = displace(g, 0.3, 2, 40 + b);
    parts.push(prep(at(g, (b - 1) * 0.6, 0.45, (b % 2) * 0.4, 0, 0, 0, [1, 0.7, 1]), shade(col, 0.6, 1.15, 0, 1.2, 0.3, b)));
  }
  return merge(parts);
}

function elk() {
  const hide = 0x6d4a2e, dark = 0x3b2a1d, pale = 0x9a7a55, antler = 0xc9b98f;
  const parts: THREE.BufferGeometry[] = [];
  // туловище с горбом
  parts.push(prep(at(new THREE.SphereGeometry(0.52, 12, 8), 0, 1.28, 0, 0, 0, 0, [1.0, 0.86, 1.6]), hide));
  parts.push(prep(at(new THREE.SphereGeometry(0.34, 10, 7), 0, 1.62, 0.34, 0, 0, 0, [1.0, 0.9, 1.1]), hide));
  // шея, голова, морда
  parts.push(prep(at(new THREE.CylinderGeometry(0.17, 0.24, 0.85, 8), 0, 1.78, 0.72, 0.55), hide));
  parts.push(prep(at(new THREE.SphereGeometry(0.2, 10, 7), 0, 2.03, 0.98, 0, 0, 0, [0.85, 0.9, 1.35]), hide));
  parts.push(prep(at(new THREE.SphereGeometry(0.13, 8, 6), 0, 1.93, 1.16, 0, 0, 0, [0.9, 0.8, 1.2]), pale));
  for (const x of [-0.11, 0.11]) parts.push(prep(at(new THREE.ConeGeometry(0.05, 0.16, 5), x, 2.14, 0.9), dark));
  // ноги
  for (const [x, z] of [[-0.24, 0.52], [0.24, 0.52], [-0.24, -0.52], [0.24, -0.52]] as const) {
    parts.push(prep(at(new THREE.CylinderGeometry(0.062, 0.05, 1.24, 6), x, 0.62, z), dark));
  }
  // рога: ствол и отростки
  for (const side of [-1, 1]) {
    parts.push(prep(at(new THREE.CylinderGeometry(0.035, 0.045, 0.52, 5), side * 0.13, 2.24, 0.86, 0, 0, side * -0.45), antler));
    for (let t = 0; t < 3; t++) {
      parts.push(prep(at(new THREE.CylinderGeometry(0.016, 0.024, 0.3, 4), side * (0.24 + t * 0.06), 2.36 + t * 0.06, 0.84 - t * 0.06, 0, 0, side * (0.85 + t * 0.2)), antler));
    }
    parts.push(prep(at(new THREE.BoxGeometry(0.24, 0.14, 0.03), side * 0.42, 2.5, 0.8, 0, 0, side * 0.4), antler));
  }
  return merge(parts);
}

function bear() {
  const fur = 0x2e2620, fur2 = 0x3d332a, muzzle = 0x7a6754;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.SphereGeometry(0.52, 12, 8), 0, 0.98, 0, 0, 0, 0, [1.05, 0.86, 1.45]), fur));
  parts.push(prep(at(new THREE.SphereGeometry(0.3, 10, 8), 0, 1.32, 0.62, 0, 0, 0, [0.95, 0.9, 1.0]), fur2));
  parts.push(prep(at(new THREE.SphereGeometry(0.16, 8, 6), 0, 1.26, 0.88, 0, 0, 0, [0.9, 0.8, 1.1]), muzzle));
  for (const x of [-0.16, 0.16]) parts.push(prep(at(new THREE.SphereGeometry(0.07, 7, 5), x, 1.55, 0.6), fur2));
  for (const [x, z] of [[-0.3, 0.42], [0.3, 0.42], [-0.3, -0.42], [0.3, -0.42]] as const) {
    parts.push(prep(at(new THREE.CylinderGeometry(0.11, 0.09, 0.64, 7), x, 0.32, z), fur));
  }
  return merge(parts);
}

function rock(col: number, lo: boolean, seed: number) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, lo ? 1 : 3);
  g = displace(g, 0.55, 1.6, seed);
  at(g, 0, 0.35, 0, 0, 0, 0, [1.4, 0.75, 1.1]);
  return prep(g, (p, n) => _c.set(col).multiplyScalar(0.65 + 0.4 * clamp(n.y, 0, 1) + (vnoise2(p.x * 4, p.z * 4 + p.y * 3, seed) - 0.5) * 0.2));
}

// ——— дорожное оборудование ———
function delineator() {
  return merge([
    prep(at(new THREE.BoxGeometry(0.12, 1.05, 0.1), 0, 0.52, 0), (p) => _c.set(p.y > 0.78 && p.y < 0.94 ? 0x111111 : 0xf2f2f0)),
    prep(at(new THREE.BoxGeometry(0.13, 0.08, 0.03), 0, 0.86, 0.045), 0xff5a10),
  ]);
}

function lamp() {
  const parts: THREE.BufferGeometry[] = [];
  const metal = 0x8a8f94;
  parts.push(prep(at(new THREE.CylinderGeometry(0.07, 0.13, 9, 8), 0, 4.5, 0), metal));
  parts.push(prep(at(new THREE.CylinderGeometry(0.2, 0.24, 0.6, 8), 0, 0.3, 0), 0x55595e));
  // изогнутый вынос к дороге (вдоль +X)
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 8.6, 0), new THREE.Vector3(0.1, 9.6, 0), new THREE.Vector3(2.2, 9.5, 0));
  parts.push(prep(new THREE.TubeGeometry(curve, 10, 0.055, 6), metal));
  parts.push(prep(at(new THREE.BoxGeometry(0.75, 0.14, 0.32), 2.45, 9.45, 0, 0, 0, -0.06), 0x3a3d40));
  parts.push(prep(at(new THREE.BoxGeometry(0.6, 0.02, 0.24), 2.45, 9.37, 0, 0, 0, -0.06), 0xfff2d6));
  return merge(parts);
}

function powerPole() {
  const wood = 0x5b4632;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.CylinderGeometry(0.12, 0.17, 10, 7), 0, 5, 0), shade(wood, 0.8, 1.05, 0, 10, 0.2)));
  parts.push(prep(at(new THREE.BoxGeometry(0.12, 0.14, 2.4), 0, 9.3, 0), wood));
  for (const z of [-1.0, 0, 1.0]) parts.push(prep(at(new THREE.CylinderGeometry(0.05, 0.07, 0.25, 6), 0, 9.5, z), 0x6d8a9c));
  parts.push(prep(at(new THREE.BoxGeometry(0.06, 1.3, 0.06), 0, 8.7, 0.55, 0.8, 0, 0), wood));
  return merge(parts);
}

function lifeguard() {
  const parts: THREE.BufferGeometry[] = [];
  const white = 0xece8df, red = 0xc23a2a, wood = 0x8b6a48;
  for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) parts.push(prep(at(new THREE.BoxGeometry(0.14, 2.6, 0.14), x, 1.3, z), wood));
  parts.push(prep(at(new THREE.BoxGeometry(2.4, 0.12, 2.4), 0, 2.6, 0), wood));
  parts.push(prep(at(new THREE.BoxGeometry(2.0, 1.5, 1.8), 0, 3.4, -0.1), (p) => _c.set(Math.floor((p.x + 2) / 0.4) % 2 ? white : red)));
  parts.push(prep(at(new THREE.BoxGeometry(1.7, 0.6, 0.02), 0, 3.55, 0.81), 0x22303a));
  parts.push(prep(at(new THREE.ConeGeometry(1.9, 0.7, 4), 0, 4.5, -0.1, 0, Math.PI / 4, 0), red));
  parts.push(prep(at(new THREE.BoxGeometry(0.7, 0.06, 2.6), 0, 1.3, 1.9, -0.95, 0, 0), wood));
  return merge(parts);
}

function fence() {
  const parts: THREE.BufferGeometry[] = [];
  const wood = 0xcfc4b0;
  for (let i = 0; i < 4; i++) parts.push(prep(at(new THREE.BoxGeometry(0.1, 1.2, 0.1), 0, 0.6, i * 2), wood));
  for (const y of [0.45, 0.95]) parts.push(prep(at(new THREE.BoxGeometry(0.05, 0.1, 8), 0.06, y, 3), wood));
  return merge(parts);
}

/** Стройный средиземноморский кипарис: тёмная изумрудно-оливковая колонна с зимним инеем. */
function cypress() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.CylinderGeometry(0.09, 0.16, 2.0, 6), 0, 1.0, 0), 0x57412f));
  const tiers: [number, number, number, number][] = [
    [0.92, 3.0, 2.7, 21],
    [0.84, 3.1, 4.6, 22],
    [0.64, 2.9, 6.4, 23],
    [0.36, 2.4, 8.1, 24],
  ];
  for (const [r, h, y, seed] of tiers) {
    const cone = displace(new THREE.ConeGeometry(r, h, 8, 2).toNonIndexed(), 0.14, 1.8, seed);
    parts.push(prep(at(cone, 0, y, 0, 0, seed * 0.7), shade(0x28512f, 0.76, 1.28, y - h / 2, y + h / 2, 0.18, seed)));
  }
  return conifer(parts);
}

/** Пучок прибрежной травы / папоротника для ритма обочины (лёгкий, без теней, зимой в инее). */
function grassTuft() {
  const parts: THREE.BufferGeometry[] = [];
  const blades = 6;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + (i % 2) * 0.25;
    const tilt = 0.28 + (i % 3) * 0.14;
    const h = 0.72 + (i % 3) * 0.16;
    const g = new THREE.ConeGeometry(0.11, h, 3);
    const blade = at(g, Math.cos(a) * 0.14, h * 0.42, Math.sin(a) * 0.14, Math.sin(a) * tilt, a, -Math.cos(a) * tilt);
    parts.push(prep(blade, shade(0x557d36, 0.68, 1.32, 0, h, 0.14, 40 + i)));
  }
  const geo = merge(parts);
  const pos = geo.getAttribute('position');
  const mask = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) mask[i] = clamp(0.45 + pos.getY(i) * 0.65, 0.45, 0.92);
  geo.setAttribute('snowMask', new THREE.BufferAttribute(mask, 1));
  return geo;
}

/** Пляжный зонтик (полосатый купол, только лето). */
function umbrella() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.CylinderGeometry(0.04, 0.045, 2.45, 6), 0, 1.22, 0, 0, 0, 0.09), 0xc9b08a));
  const segs = 8;
  const r = 1.45, h = 0.48;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const g = new THREE.BufferGeometry();
    const verts = new Float32Array([
      0, h, 0,
      Math.cos(a0) * r, 0, Math.sin(a0) * r,
      Math.cos(a1) * r, 0, Math.sin(a1) * r,
      // нижняя сторона для видимости снизу
      0, h - 0.02, 0,
      Math.cos(a1) * r, -0.02, Math.sin(a1) * r,
      Math.cos(a0) * r, -0.02, Math.sin(a0) * r,
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    g.computeVertexNormals();
    const stripe = i % 2 === 0 ? 0x1c69c8 : 0xf7f5ef;
    parts.push(prep(at(g, -0.1, 2.26, 0, 0, 0, 0.09), stripe));
  }
  return merge(parts);
}

/** Деревянная пляжная пергола с теневым навесом (лёгкая, без теней). */
function pergola() {
  const parts: THREE.BufferGeometry[] = [];
  const wood = 0xa0754e, darkWood = 0x7e5a3b, fabric = 0xf4eee2;
  for (const [x, z] of [[-1.7, -1.2], [1.7, -1.2], [-1.7, 1.2], [1.7, 1.2]]) {
    parts.push(prep(at(new THREE.BoxGeometry(0.14, 2.55, 0.14), x, 1.27, z), darkWood));
  }
  for (const z of [-1.2, 1.2]) parts.push(prep(at(new THREE.BoxGeometry(3.8, 0.14, 0.14), 0, 2.52, z), wood));
  for (let i = -3; i <= 3; i++) {
    parts.push(prep(at(new THREE.BoxGeometry(0.12, 0.08, 2.8), i * 0.52, 2.62, 0), wood));
  }
  parts.push(prep(at(new THREE.BoxGeometry(3.1, 0.04, 2.1), 0, 2.68, 0), fabric));
  parts.push(prep(at(new THREE.BoxGeometry(3.8, 0.1, 2.6), 0, 0.05, 0), 0xb79067));
  return merge(parts);
}

/** Лёгкий белый парусник на море (без теней, только лето). */
function sailboat() {
  const parts: THREE.BufferGeometry[] = [];
  // корпус: заострённый нос вдоль +Z
  const hull = new THREE.BoxGeometry(2.3, 1.05, 8.2);
  const pos = hull.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i), y = pos.getY(i);
    if (z > 0) pos.setX(i, pos.getX(i) * 0.12);
    if (y < 0) pos.setX(i, pos.getX(i) * 0.68);
  }
  hull.computeVertexNormals();
  parts.push(prep(at(hull, 0, 0.42, 0), 0xf6f8fb));
  parts.push(prep(at(new THREE.BoxGeometry(2.36, 0.22, 6.2), 0, 0.65, -0.6), 0x1653a8));
  parts.push(prep(at(new THREE.BoxGeometry(1.5, 0.48, 3.0), 0, 1.12, -0.9), 0xedf1f6));
  // мачта и гик
  parts.push(prep(at(new THREE.CylinderGeometry(0.055, 0.08, 9.6, 6), 0, 5.2, 0.2), 0xd8dde3));
  parts.push(prep(at(new THREE.CylinderGeometry(0.04, 0.04, 3.8, 5), 0, 2.2, -1.7, Math.PI / 2), 0xcfd5dc));
  // треугольные паруса (двусторонние через парные треугольники)
  const makeSail = (v0: [number, number, number], v1: [number, number, number], v2: [number, number, number], color: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      ...v0, ...v1, ...v2,
      ...v0, ...v2, ...v1,
    ]), 3));
    g.computeVertexNormals();
    return prep(g, color);
  };
  parts.push(makeSail([0.08, 9.6, 0.15], [0.55, 2.25, -3.55], [0.05, 2.25, 0.15], 0xfffcf5));
  parts.push(makeSail([-0.06, 9.1, 0.3], [-0.04, 1.35, 3.85], [-0.35, 2.1, 0.3], 0xf6f2e8));
  return merge(parts);
}

/** Прибрежный красно-белый маяк на скалистом мысе с домиком смотрителя (зимой покрыт снегом). */
function lighthouse() {
  const parts: THREE.BufferGeometry[] = [];
  // массивный скалистый мыс из нескольких уступов (органичный полуостров, а не мелкий «блин»)
  const rockClusters: [number, number, number, number, [number, number, number], number][] = [
    [0, 0.8, 0, 5.8, [1.45, 0.55, 1.35], 73],
    [-4.8, 0.3, 2.2, 4.4, [1.25, 0.45, 1.15], 75],
    [4.4, 0.2, -2.5, 4.2, [1.2, 0.42, 1.25], 76],
    [-2.5, 0.1, -4.4, 3.8, [1.15, 0.38, 1.1], 77],
    [3.2, 0.1, 3.8, 3.6, [1.1, 0.35, 1.05], 78],
  ];
  for (const [x, y, z, r, sc, seed] of rockClusters) {
    const rk = displace(new THREE.DodecahedronGeometry(r, 1).toNonIndexed(), 0.85, 0.38, seed);
    parts.push(prep(at(rk, x, y, z, 0, seed, 0, sc), shade(0x6b6a67, 0.68, 1.16, -1.5, 3.6, 0.16, seed)));
  }
  // каменная терраса и небольшой домик смотрителя рядом с башней
  parts.push(prep(at(new THREE.CylinderGeometry(5.6, 6.2, 0.8, 12), 0, 2.6, 0), 0x8f8c85));
  parts.push(prep(at(new THREE.BoxGeometry(3.8, 2.4, 3.0), -2.8, 4.1, 1.2), 0xf3eee4));
  parts.push(prep(at(new THREE.ConeGeometry(2.8, 1.45, 4), -2.8, 6.0, 1.2, 0, Math.PI / 4), 0xb5442c));
  parts.push(prep(at(new THREE.BoxGeometry(0.75, 0.85, 0.12), -2.8, 4.2, 2.74), 0xffcf70));
  // полосатая башня (5 секций)
  const bands: [number, number, number, number, number][] = [
    [2.1, 1.88, 2.8, 4.4, 0xf4f0e8],
    [1.88, 1.66, 2.8, 7.2, 0xc8352a],
    [1.66, 1.44, 2.8, 10.0, 0xf4f0e8],
    [1.44, 1.22, 2.8, 12.8, 0xc8352a],
    [1.22, 1.04, 2.2, 15.3, 0xf4f0e8],
  ];
  for (const [rb, rt, h, y, col] of bands) {
    parts.push(prep(at(new THREE.CylinderGeometry(rt, rb, h, 12), 1.0, y, -0.4), col));
  }
  // галерея, фонарь и купол
  parts.push(prep(at(new THREE.CylinderGeometry(1.52, 1.38, 0.36, 12), 1.0, 16.55, -0.4), 0x2a313a));
  parts.push(prep(at(new THREE.CylinderGeometry(0.92, 0.92, 1.45, 10), 1.0, 17.45, -0.4), 0xffe49c));
  parts.push(prep(at(new THREE.ConeGeometry(1.16, 1.35, 10), 1.0, 18.8, -0.4), 0xb82c22));
  // добавляем snowMask только для скального мыса и крыши домика (сама полосатая башня остаётся яркой!)
  const geo = merge(parts);
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const mask = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 6.8 && nor.getY(i) > 0.35) mask[i] = smoothstep(0.35, 0.78, nor.getY(i));
  }
  geo.setAttribute('snowMask', new THREE.BufferAttribute(mask, 1));
  return geo;
}

/** Тёплая известняковая подпорная стенка вдоль прибрежных склонов. */
function stoneWall() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(at(new THREE.BoxGeometry(0.62, 1.38, 7.9), 0, 0.69, 0), shade(0xc6b79f, 0.84, 1.12, 0, 1.4, 0.16, 81)));
  parts.push(prep(at(new THREE.BoxGeometry(0.76, 0.16, 8.05), 0, 1.44, 0), 0xd9cdb8));
  for (const z of [-3.6, 0, 3.6]) {
    parts.push(prep(at(new THREE.BoxGeometry(0.78, 1.48, 0.42), 0, 0.74, z), 0xb8a890));
  }
  return merge(parts);
}

export type PropId =
  | 'pine' | 'pineLo' | 'spruce' | 'spruceLo' | 'festiveLights' | 'oak' | 'oakLo' | 'birch' | 'birchLo' | 'bush' | 'dryBush'
  | 'cypress' | 'grassTuft' | 'umbrella' | 'pergola' | 'sailboat' | 'lighthouse' | 'stoneWall' | 'villa'
  | 'rock' | 'rockLo' | 'redRock' | 'elk' | 'bear' | 'delineator' | 'lamp' | 'powerPole' | 'lifeguard' | 'fence';

// ——— текстуры фасадов ———
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/**
 * Плитка стены дома 4×3 м: штукатурка (альфа=1 — красится цветом дома) и окно (альфа=0 — своё).
 * Пары (цвет, шероховатость).
 */
function houseTile() {
  const S = 256;
  const color = canvasTex(S, S, (g) => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = (y * S + x) * 4;
      const n = 0.86 + tnoise2(x / 2, y / 2, S / 2, S / 2, 3) * 0.1 + tfbm2(x / 32, y / 32, S / 32, S / 32, 3, 4) * 0.06;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = n * 255; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // окно: рама, стекло с отражением неба, подоконник
    const wx = 80, wy = 60, ww = 96, wh = 120;
    g.fillStyle = 'rgba(245,245,240,1)'; g.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    const grd = g.createLinearGradient(0, wy, 0, wy + wh);
    grd.addColorStop(0, '#9fb6c8'); grd.addColorStop(0.45, '#4a6276'); grd.addColorStop(1, '#1d2834');
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = grd; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = '#f2f2ee'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(wx, wy + 44, ww, 5);
    g.fillStyle = '#d8d6d0'; g.fillRect(wx - 12, wy + wh + 8, ww + 24, 9);
  });
  // R — маска покраски (1 — штукатурка), G — шероховатость, B — маска стекла для тёплого свечения окон
  const rough = canvasTex(S, S, (g) => {
    g.fillStyle = '#ffe600'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#00d000'; g.fillRect(80 - 12, 60 - 8, 96 + 24, 120 + 25);
    g.fillStyle = '#0014ff'; g.fillRect(80, 60, 96, 120);
  }, false);
  return { color, rough };
}

/** Плитка стеклянного фасада 12×14 м (4 окна × 4 этажа): стекло своё, рамы/перекрытия красятся. */
function towerTile(seed: number) {
  const S = 512, cols = 4, rows = 4;
  const rnd = mulberry32(seed);
  const tints: string[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const v = rnd();
    tints.push(v < 0.15 ? '#c9b49a' : v < 0.5 ? '#3d5a6e' : v < 0.85 ? '#2c4354' : '#55788e');
  }
  const color = canvasTex(S, S, (g) => {
    g.fillStyle = '#b8bcc0'; g.fillRect(0, 0, S, S);
    const cw = S / cols, rh = S / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * cw + 6, y = r * rh + 22, w = cw - 12, h = rh - 30;
      const grd = g.createLinearGradient(x, y, x + w * 0.4, y + h);
      grd.addColorStop(0, tints[r * cols + c]); grd.addColorStop(1, '#16222c');
      g.fillStyle = grd; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x, y, w, h * 0.35);
      g.fillStyle = '#9da3a8'; g.fillRect(x + w / 2 - 2, y, 4, h);
    }
  });
  const rough = canvasTex(S, S, (g) => {
    g.fillStyle = '#ff8c00'; g.fillRect(0, 0, S, S);
    const cw = S / cols, rh = S / rows;
    g.fillStyle = '#000c00';
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) g.fillRect(c * cw + 6, r * rh + 22, cw - 12, rh - 30);
  }, false);
  return { color, rough };
}

/** Материал фасада: штукатурка/рамы окрашиваются цветом вершин, стекло — нет (+ мягкий тёплый свет в окнах). */
function facadeMaterial(
  tex: { color: THREE.Texture; rough: THREE.Texture },
  metal: number,
  env: number,
  windowGlow?: { value: number },
) {
  const m = new THREE.MeshStandardMaterial({ map: tex.color, roughnessMap: tex.rough, roughness: 1, metalness: metal, vertexColors: true, envMapIntensity: env });
  m.onBeforeCompile = (sh) => {
    if (windowGlow) sh.uniforms.uWindowGlow = windowGlow;
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        windowGlow ? '#include <common>\nuniform float uWindowGlow;' : '#include <common>',
      )
      .replace(
        '#include <map_fragment>',
        'vec4 texel = texture2D( map, vMapUv ); diffuseColor.rgb *= texel.rgb; vec3 roughMeta = texture2D( roughnessMap, vRoughnessMapUv ).rgb; float paintMask = roughMeta.r;',
      )
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, paintMask );');
    if (windowGlow) {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec2 winCell = floor(vMapUv);
        float winRnd = fract(sin(dot(winCell, vec2(12.9898, 78.233))) * 43758.5453);
        float winLit = step(0.28, winRnd) * roughMeta.b * uWindowGlow;
        totalEmissiveRadiance += vec3(1.18, 0.74, 0.28) * winLit * (0.7 + 0.35 * winRnd);`,
      );
    }
  };
  m.customProgramCacheKey = () => (windowGlow ? 'facade-warm-windows' : 'facade');
  return m;
}

// ——— здания (уникальные — склеиваются в один меш на чанк) ———
function boxUV(w: number, h: number, d: number, tileW: number, tileH: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, 0.004, 0.004);                   // крыша/низ — однотонный кусок плитки (рама/штукатурка)
    else uv.setXY(i, ((nx > 0.5 ? z : x) + 50) / tileW, (y + h / 2) / tileH);
  }
  return g;
}

export interface BuildingParts { wall: THREE.BufferGeometry[]; glass: THREE.BufferGeometry[]; solid: THREE.BufferGeometry[]; }

export function withColor(g: THREE.BufferGeometry, hex: number, keepUv: boolean) {
  const out = g;
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', ...(keepUv ? ['uv'] : [])].includes(k)) out.deleteAttribute(k);
  if (!out.index) {
    const count = out.getAttribute('position').count;
    const idx = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    out.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const c = new THREE.Color(hex);
  const arr = new Float32Array(out.getAttribute('position').count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  out.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return out;
}

const WALLS = [0xf5ebd6, 0xedd7b4, 0xdfe7ea, 0xf7f3ea, 0xebcca9, 0xd8dfd0, 0xf3dfd6];
const ROOFS = [0xb35232, 0x9c4227, 0x7a563a, 0x3e4b5e, 0x8d452e, 0x4b535e];
const TOWER_FRAMES = [0xb8bcc0, 0x8e949a, 0xd6cfc2, 0x5f666e];

/** Дом: стены с окнами (u — по 4 м, v — по 3 м), двускатная крыша, труба, крыльцо. Перед дома — +Z. */
export function house(out: BuildingParts, m: THREE.Matrix4, rnd: () => number, w: number, d: number) {
  const floors = rnd() < 0.55 ? 1 : 2, h = floors * 3;
  const wall = WALLS[Math.floor(rnd() * WALLS.length)], roofC = ROOFS[Math.floor(rnd() * ROOFS.length)];
  out.wall.push(withColor(boxUV(w, h, d, 4, 3), wall, true).translate(0, h / 2 - 0.4, 0).applyMatrix4(m));
  out.solid.push(withColor(new THREE.BoxGeometry(w + 0.2, 0.5, d + 0.2), 0x7d7a74, false).translate(0, -0.35, 0).applyMatrix4(m));
  // крыша: треугольная призма вдоль X со свесами
  const rh = 1.6 + rnd() * 1.2;
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2 - 0.5, 0), new THREE.Vector2(d / 2 + 0.5, 0), new THREE.Vector2(0, rh)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: w + 0.8, bevelEnabled: false });
  roof.rotateY(Math.PI / 2).translate(-(w + 0.8) / 2, h - 0.4, 0);
  out.solid.push(withColor(roof, roofC, false).applyMatrix4(m));
  if (rnd() < 0.7) out.solid.push(withColor(new THREE.BoxGeometry(0.6, 1.6, 0.6), 0x8a5a44, false).translate(w * 0.25, h + rh * 0.6, -d * 0.15).applyMatrix4(m));
  // дверь и крыльцо
  out.solid.push(withColor(new THREE.BoxGeometry(1.0, 2.1, 0.08), 0x5a3e2b, false).translate(-w * 0.2, 0.65, d / 2 + 0.02).applyMatrix4(m));
  out.solid.push(withColor(new THREE.BoxGeometry(2.0, 0.25, 1.2), 0x9a958c, false).translate(-w * 0.2, -0.3, d / 2 + 0.6).applyMatrix4(m));
}

/** Высотка: стеклянные фасады, парапет, техника на крыше, тёмный первый этаж. */
export function tower(out: BuildingParts, m: THREE.Matrix4, rnd: () => number, hMax: number, w: number, d: number) {
  const h = Math.round((18 + rnd() * (hMax - 18)) / 3.5) * 3.5;
  const frame = TOWER_FRAMES[Math.floor(rnd() * TOWER_FRAMES.length)];
  out.glass.push(withColor(boxUV(w, h, d, 12, 14), frame, true).translate(0, h / 2 + 4, 0).applyMatrix4(m));
  out.solid.push(withColor(new THREE.BoxGeometry(w + 0.6, 4.5, d + 0.6), 0x2a2e33, false).translate(0, 2.0, 0).applyMatrix4(m));
  out.solid.push(withColor(new THREE.BoxGeometry(w + 0.3, 1.0, d + 0.3), frame, false).translate(0, h + 4.4, 0).applyMatrix4(m));
  const units = 1 + Math.floor(rnd() * 3);
  for (let u = 0; u < units; u++) {
    const uw = 3 + rnd() * 5, ud = 3 + rnd() * 5, uh = 1.5 + rnd() * 3;
    out.solid.push(withColor(new THREE.BoxGeometry(uw, uh, ud), 0x7a7f85, false)
      .translate((rnd() - 0.5) * (w - uw - 2), h + 4 + uh / 2, (rnd() - 0.5) * (d - ud - 2)).applyMatrix4(m));
  }
  // ступенчатая верхушка у части башен
  if (h > 45 && rnd() < 0.5) {
    const h2 = 7 + rnd() * 10;
    out.glass.push(withColor(boxUV(w * 0.6, h2, d * 0.6, 12, 14), frame, true).translate(0, h + 4 + h2 / 2, 0).applyMatrix4(m));
  }
}


/** Автосервис у съезда: боксы с воротами, подъёмник, шины. */
export function repairShop(out: BuildingParts, m: THREE.Matrix4) {
  const S = (g: THREE.BufferGeometry, c: number) => out.solid.push(withColor(g, c, false).applyMatrix4(m));
  S(new THREE.BoxGeometry(64, 1.6, 24).translate(0, -0.79, 13.8), 0x6a6d70);
  S(new THREE.BoxGeometry(64, 0.02, 0.2).translate(0, 0.02, 2.0), 0xd8d6cf);
  // здание: два бокса, ворота к дороге
  const bz = 11.5;
  S(new THREE.BoxGeometry(20, 6.2, 11).translate(0, 3.1, bz + 5.5), 0xc9d2da);
  S(new THREE.BoxGeometry(20.4, 0.5, 11.4).translate(0, 6.4, bz + 5.5), 0x2f5f9e);
  S(new THREE.BoxGeometry(20.2, 0.6, 0.2).translate(0, 0.3, bz - 0.05), 0x8a9096);
  for (const x of [-5, 5]) {
    S(new THREE.BoxGeometry(7.4, 4.4, 0.12).translate(x, 2.2, bz - 0.06), 0x30353b);       // проём
    S(new THREE.BoxGeometry(7.8, 0.25, 0.25).translate(x, 4.5, bz - 0.12), 0x2f5f9e);      // перемычка
  }
  // левые ворота подняты: внутри подъёмник и тёмный бокс
  S(new THREE.BoxGeometry(7.2, 4.3, 6).translate(-5, 2.15, bz + 3), 0x1b1e22);
  for (const x of [-7.6, -2.4]) S(new THREE.BoxGeometry(0.35, 3.6, 0.35).translate(x, 1.8, bz + 2.5), 0xf2c21b);
  S(new THREE.BoxGeometry(5.6, 0.2, 2).translate(-5, 1.6, bz + 2.5), 0x8a8f94);
  // правые ворота опущены — рифлёные полосы
  for (let k = 0; k < 11; k++) S(new THREE.BoxGeometry(7.3, 0.06, 0.04).translate(5, 0.25 + k * 0.4, bz - 0.15), 0x9aa3ab);
  // шины в стопках, бочки, компрессор
  for (const [x, z, n] of [[9.5, 8.5, 4], [10.6, 8.6, 3], [-9.8, 9.0, 5]] as const) {
    for (let k = 0; k < n; k++) {
      const t = new THREE.TorusGeometry(0.34, 0.14, 8, 18).rotateX(Math.PI / 2);
      S(t.translate(x, 0.15 + k * 0.28, z), 0x161616);
    }
  }
  for (const [x, z] of [[12.5, 9.5], [13.3, 9.9]] as const) S(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 14).translate(x, 0.45, z), 0x2b5fa8);
  S(new THREE.BoxGeometry(1.0, 1.1, 0.7).translate(-12.5, 0.55, 9.6), 0xd2401f);
  // разметка места ремонта у полосы
  for (const x of [-3, 3]) S(new THREE.BoxGeometry(0.15, 0.02, 3.2).translate(x, 0.025, 3.6), 0xe8d24a);
}

export type TreeSeason = 'spring' | 'summer' | 'autumn' | 'winter';
type SeasonalTree = Record<TreeSeason, THREE.BufferGeometry>;

const FOLIAGE_PROP_IDS = new Set<PropId>([
  'pine', 'pineLo', 'spruce', 'spruceLo', 'cypress',
  'birch', 'birchLo', 'oak', 'oakLo', 'bush', 'dryBush', 'grassTuft',
]);

const ENV_TRIM_PROP_IDS = new Set<PropId>([
  'villa', 'stoneWall', 'rock', 'rockLo', 'redRock', 'pergola', 'lifeguard', 'lighthouse',
]);

let cachedFoliageGeos: Partial<Record<PropId, THREE.BufferGeometry>> | null = null;
let cachedFoliageAtlas: THREE.Texture | null = null;
let foliagePreloadPromise: Promise<void> | null = null;

let cachedEnvGeos: Partial<Record<PropId | 'cabin', THREE.BufferGeometry>> | null = null;
let cachedEnvTrimTex: THREE.Texture | null = null;
let envPreloadPromise: Promise<void> | null = null;

function extractEnvGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  const col = g.getAttribute('color');
  const pos = g.getAttribute('position');
  const fx = new Float32Array(pos.count);
  if (col) {
    const rgb = new Float32Array(pos.count * 3);
    const hasAlpha = col.itemSize >= 4;
    for (let i = 0; i < pos.count; i++) {
      rgb[i * 3] = col.getX(i);
      rgb[i * 3 + 1] = col.getY(i);
      rgb[i * 3 + 2] = col.getZ(i);
      fx[i] = hasAlpha ? col.getW(i) : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  } else {
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3));
  }
  g.setAttribute('envFxMask', new THREE.BufferAttribute(fx, 1));
  const nor = g.getAttribute('normal');
  if (nor) {
    for (let i = 0; i < nor.count; i++) {
      const q = nor.getX(i) ** 2 + nor.getY(i) ** 2 + nor.getZ(i) ** 2;
      if (!Number.isFinite(q) || q < 1e-10) nor.setXYZ(i, 0, 1, 0);
    }
  } else {
    g.computeVertexNormals();
  }
  g.computeBoundingSphere();
  return g;
}

/** Предзагрузка Blender-набора архитектуры, скал и береговых пропов (env-kit.glb + arch-trim-sheet.webp). */
export function preloadEnvKit(): Promise<void> {
  if (!envPreloadPromise) {
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();
    envPreloadPromise = Promise.all([
      gltfLoader.loadAsync('./models/env-kit.glb'),
      texLoader.loadAsync('./env/arch-trim-sheet.webp'),
    ]).then(([gltf, tex]) => {
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      cachedEnvTrimTex = tex;

      const map: Partial<Record<PropId | 'cabin', THREE.BufferGeometry>> = {};
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const key = mesh.name as PropId | 'cabin';
        if (key === 'cabin' || ENV_TRIM_PROP_IDS.has(key as PropId)) {
          map[key] = extractEnvGeo(mesh.geometry);
        }
      });
      cachedEnvGeos = map;
    }).catch((err) => {
      console.warn('env-kit preload fallback:', err);
    });
  }
  return envPreloadPromise;
}

function extractFoliageGeo(src: THREE.BufferGeometry, propId: PropId): THREE.BufferGeometry {
  const g = src.clone();
  // Разделяем 4-компонентный цвет Blender (RGBA) на RGB vertexColors + отдельный атрибут snowMask (A),
  // чтобы Three.js не включал USE_COLOR_ALPHA и не делал стволы (A=0) прозрачными!
  const col = g.getAttribute('color');
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const snow = new Float32Array(pos.count);
  const seasonClass = new Float32Array(pos.count);
  const isGrassOrDry = propId === 'grassTuft' || propId === 'dryBush';
  const leafClass =
    propId === 'birch' || propId === 'birchLo' ? 2.0
    : propId === 'oak' || propId === 'oakLo' ? 3.0
    : propId === 'bush' ? 4.0
    : isGrassOrDry ? 5.0
    : 1.0;

  if (col) {
    const rgb = new Float32Array(pos.count * 3);
    const hasAlpha = col.itemSize >= 4;
    for (let i = 0; i < pos.count; i++) {
      rgb[i * 3] = col.getX(i);
      rgb[i * 3 + 1] = col.getY(i);
      rgb[i * 3 + 2] = col.getZ(i);
      snow[i] = hasAlpha ? col.getW(i) : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  } else {
    const rgb = new Float32Array(pos.count * 3).fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }
  for (let i = 0; i < pos.count; i++) {
    if (isGrassOrDry) {
      seasonClass[i] = 5.0;
    } else if (uv && uv.getX(i) < 0.025 && uv.getY(i) < 0.025) {
      seasonClass[i] = 0.0; // ствол/кора — сезонный оттенок листвы не применяется
    } else {
      seasonClass[i] = leafClass;
    }
  }
  g.setAttribute('snowMask', new THREE.BufferAttribute(snow, 1));
  g.setAttribute('seasonClass', new THREE.BufferAttribute(seasonClass, 1));
  const nor = g.getAttribute('normal');
  if (nor) {
    for (let i = 0; i < nor.count; i++) {
      const q = nor.getX(i) ** 2 + nor.getY(i) ** 2 + nor.getZ(i) ** 2;
      if (!Number.isFinite(q) || q < 1e-10) nor.setXYZ(i, 0, 1, 0);
    }
  } else {
    g.computeVertexNormals();
  }
  g.computeBoundingSphere();
  return g;
}

/** Предзагрузка Blender-набора живописной растительности и атласа листвы (0 поп-ина на 1-м кадре). */
export function preloadFoliageKit(): Promise<void> {
  if (!foliagePreloadPromise) {
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();
    foliagePreloadPromise = Promise.all([
      gltfLoader.loadAsync('./models/foliage-kit.glb'),
      texLoader.loadAsync('./env/foliage-atlas.webp'),
    ]).then(([gltf, tex]) => {
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      cachedFoliageAtlas = tex;

      const map: Partial<Record<PropId, THREE.BufferGeometry>> = {};
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const key = mesh.name as PropId;
        if (FOLIAGE_PROP_IDS.has(key)) {
          map[key] = extractFoliageGeo(mesh.geometry, key);
        }
      });
      cachedFoliageGeos = map;
    }).catch((err) => {
      console.warn('foliage-kit preload fallback:', err);
    });
  }
  return foliagePreloadPromise;
}

export class PropKit {
  readonly geo: Record<PropId, THREE.BufferGeometry>;
  readonly mat: THREE.MeshStandardMaterial;
  readonly coniferMat: THREE.MeshStandardMaterial;
  readonly foliageMat: THREE.MeshStandardMaterial | null;
  readonly envTrimMat: THREE.MeshStandardMaterial | null;
  readonly seasonalTrees: Partial<Record<PropId, SeasonalTree>>;
  private readonly snowOnBranches = { value: 0 };
  private readonly seasonSpring = { value: 0 };
  private readonly seasonAutumn = { value: 0 };
  private readonly seasonLateAutumn = { value: 0 };
  private readonly leafCover = { value: 1 };
  private readonly foliageTime = { value: 0 };
  private readonly windowGlow = { value: 0.42 };

  setTreeSnow(amount: number) {
    this.snowOnBranches.value = amount;
    this.windowGlow.value = 0.42 + amount * 0.68;
  }

  setSeasonUniforms(snow: number, spring: number, autumn: number, lateAutumn: number, leafCover: number) {
    this.snowOnBranches.value = snow;
    this.seasonSpring.value = spring;
    this.seasonAutumn.value = autumn;
    this.seasonLateAutumn.value = lateAutumn;
    this.leafCover.value = leafCover;
    this.windowGlow.value = 0.42 + Math.max(snow, lateAutumn * 0.72) * 0.68;
  }

  setFoliageTime(t: number) {
    this.foliageTime.value = t;
  }

  isFoliageProp(id: PropId, bareDeciduous: boolean): boolean {
    if (!this.foliageMat || !cachedFoliageGeos?.[id]) return false;
    if (bareDeciduous && (id === 'oak' || id === 'oakLo' || id === 'birch' || id === 'birchLo')) return false;
    return true;
  }

  isEnvProp(id: PropId): boolean {
    return Boolean(this.envTrimMat && cachedEnvGeos?.[id]);
  }
  readonly festiveMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  readonly houseMat: THREE.MeshStandardMaterial;
  readonly towerMat: THREE.MeshStandardMaterial;
  readonly solidMat: THREE.MeshStandardMaterial;
  readonly wireMat: THREE.MeshStandardMaterial;
  readonly signs = new Map<string, THREE.Material>();
  readonly ads: THREE.Material[];
  readonly safetyAds: THREE.Material[];

  constructor() {
    const oakPalette = {
      spring: [0x86b84c, 0x9ac65c, 0x76a943, 0x9cbf57],
      autumn: [0xaf651e, 0xbb7f29, 0x9d4920, 0x95813a],
    };
    const birchPalette = {
      spring: [0xafd268, 0xc1da76, 0x96bd53, 0xaecb5d],
      autumn: [0xcc9c30, 0xe2b94c, 0xc38a26, 0xbfa644],
    };
    const fg = cachedFoliageGeos;
    const oakFallback = fg?.oak ? null : blobTree(0x5a4633, 0x52823b, oakPalette, false);
    const oakLoFallback = fg?.oakLo ? null : blobTree(0x5a4633, 0x52823b, oakPalette, true);
    const birchFallback = fg?.birch ? null : blobTree(0xedeae2, 0x7cb048, birchPalette, false, true);
    const birchLoFallback = fg?.birchLo ? null : blobTree(0xedeae2, 0x7cb048, birchPalette, true, true);

    const makeSeasonal = (
      id: 'oak' | 'oakLo' | 'birch' | 'birchLo',
      fallback: ReturnType<typeof blobTree> | null,
      lo: boolean,
      isBirch: boolean,
    ): SeasonalTree => {
      const base = fg?.[id];
      if (base) {
        // Для foliage-kit.glb сезонная окраска и редение кроны работают непрерывно в шейдере (0 лишних копий геометрии и 0 скачков!)
        return {
          summer: base,
          spring: base,
          autumn: base,
          winter: bareTree(lo, isBirch),
        };
      }
      return { ...fallback!, winter: bareTree(lo, isBirch) };
    };

    const oak = makeSeasonal('oak', oakFallback, false, false);
    const oakLo = makeSeasonal('oakLo', oakLoFallback, true, false);
    const birch = makeSeasonal('birch', birchFallback, false, true);
    const birchLo = makeSeasonal('birchLo', birchLoFallback, true, true);

    const eg = cachedEnvGeos;
    const villaFallback = prep(at(new THREE.BoxGeometry(8, 5, 6), 0, 2.5, 0), 0xf4eee0);
    const villaGeo = eg?.villa ?? villaFallback;
    const cabinGeo = eg?.cabin ?? villaGeo;

    const pineGeo = fg?.pine ?? pine(false);
    const pineLoGeo = fg?.pineLo ?? pine(true);
    const spruceGeo = fg?.spruce ?? spruce(false);
    const spruceLoGeo = fg?.spruceLo ?? spruce(true);
    const cypressGeo = fg?.cypress ?? cypress();

    this.seasonalTrees = {
      oak, oakLo, birch, birchLo,
      // Зимой средиземноморские зонтичные сосны и кипарисы автоматически сменяются на ярусные заснеженные альпийские ели (Концепт #3)!
      pine: { spring: pineGeo, summer: pineGeo, autumn: pineGeo, winter: spruceGeo },
      pineLo: { spring: pineLoGeo, summer: pineLoGeo, autumn: pineLoGeo, winter: spruceLoGeo },
      cypress: { spring: cypressGeo, summer: cypressGeo, autumn: cypressGeo, winter: spruceGeo },
      villa: { spring: villaGeo, summer: villaGeo, autumn: villaGeo, winter: cabinGeo },
    };
    this.geo = {
      pine: pineGeo, pineLo: pineLoGeo,
      oak: oak.summer, oakLo: oakLo.summer, birch: birch.summer, birchLo: birchLo.summer,
      bush: fg?.bush ?? bush(0x527d3b, false), dryBush: fg?.dryBush ?? bush(0x9a895d, true),
      cypress: cypressGeo, grassTuft: fg?.grassTuft ?? grassTuft(), umbrella: umbrella(),
      pergola: eg?.pergola ?? pergola(), sailboat: sailboat(),
      lighthouse: eg?.lighthouse ?? lighthouse(),
      stoneWall: eg?.stoneWall ?? stoneWall(),
      villa: villaGeo,
      spruce: spruceGeo, spruceLo: spruceLoGeo, festiveLights: festiveLights(),
      rock: eg?.rock ?? rock(0x8d8478, false, 3),
      rockLo: eg?.rockLo ?? rock(0x8d8478, true, 3),
      redRock: eg?.redRock ?? rock(0xa8633e, false, 9),
      elk: elk(), bear: bear(),
      delineator: delineator(), lamp: lamp(), powerPole: powerPole(),
      lifeguard: eg?.lifeguard ?? lifeguard(), fence: fence(),
    };
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 });
    // Общая сфера гарантирует корректное отсечение после смены сезона у готовых инстансов.
    for (const tree of Object.values(this.seasonalTrees)) {
      const bounds = tree.summer.boundingSphere!.union(tree.winter.boundingSphere!);
      for (const geometry of Object.values(tree)) geometry.boundingSphere!.copy(bounds);
    }
    this.coniferMat = this.mat.clone();
    this.coniferMat.customProgramCacheKey = () => 'snow-on-conifers';
    this.coniferMat.onBeforeCompile = (shader) => {
      shader.uniforms.branchSnow = this.snowOnBranches;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float snowMask;\nvarying float branchMask;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nbranchMask = snowMask;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float branchSnow;\nvarying float branchMask;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.79, 0.86, 0.94), branchSnow * branchMask);');
    };
    if (cachedFoliageAtlas) {
      const fm = new THREE.MeshStandardMaterial({
        map: cachedFoliageAtlas,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.55,
      });
      fm.customProgramCacheKey = () => 'painterly-foliage-cards-v2-seasons';
      fm.onBeforeCompile = (shader) => {
        shader.uniforms.branchSnow = this.snowOnBranches;
        shader.uniforms.uSpring = this.seasonSpring;
        shader.uniforms.uAutumn = this.seasonAutumn;
        shader.uniforms.uLateAutumn = this.seasonLateAutumn;
        shader.uniforms.uLeafCover = this.leafCover;
        shader.uniforms.uWindTime = this.foliageTime;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            attribute float snowMask;
            attribute float seasonClass;
            uniform float uWindTime;
            varying float branchMask;
            varying float vSeasonClass;
            varying float vTreeVar;
            varying vec2 vLeafCell;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            branchMask = snowMask;
            vSeasonClass = seasonClass;
            vLeafCell = position.xy + vec2(position.z * 0.73, position.z * -0.41);
            float swayW = smoothstep(1.2, 8.0, position.y) * step(0.03, uv.x + uv.y);
            #ifdef USE_INSTANCING
              float instPhase = instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
            #else
              float instPhase = 0.0;
            #endif
            vTreeVar = fract(sin(instPhase * 12.9898 + 4.1414) * 43758.5453);
            float gust = sin(uWindTime * 1.45 + instPhase + position.y * 0.45) * 0.11 * swayW;
            transformed.x += gust;
            transformed.z += gust * 0.45;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float branchSnow;
            uniform float uSpring;
            uniform float uAutumn;
            uniform float uLateAutumn;
            uniform float uLeafCover;
            varying float branchMask;
            varying float vSeasonClass;
            varying float vTreeVar;
            varying vec2 vLeafCell;`,
          )
          // КРИТИЧНО для DoubleSide bent-normal карточек листвы (метод Zelda BotW / Genshin):
          // запрещаем Three.js переворачивать гнутую нормаль вверх ногами на обратной стороне карточки (убирает тёмные пятна на кронах!).
          .replace(
            '#include <normal_fragment_begin>',
            THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            // 1. Живописное 4-сезонное hue-перекрашивание (сохраняет светлоту и штрихи атласа, не превращая осень в грязный оливковый!)
            if (vSeasonClass > 0.5) {
              float leafLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
              float tipLit = smoothstep(0.14, 0.48, leafLuma);

              if (uSpring > 0.004) {
                if (vSeasonClass > 1.5 && vSeasonClass < 2.5) {
                  // Берёза весной: сияющий светло-салатовый молодой лист (эталон Весенней Бухты!)
                  vec3 spr = leafLuma * vec3(0.92, 1.62, 0.28) + vec3(0.032, 0.088, 0.008) * tipLit;
                  diffuseColor.rgb = mix(diffuseColor.rgb, spr, uSpring * 0.95);
                } else if (vSeasonClass > 2.5 && vSeasonClass < 3.5) {
                  // Дуб весной: свежая сочная изумрудно-салатовая крона, а ~38% деревьев цветут нежным бело-розовым садом!
                  vec3 sprGreen = leafLuma * vec3(0.78, 1.54, 0.30) + vec3(0.022, 0.068, 0.008) * tipLit;
                  if (vTreeVar > 0.62) {
                    vec3 bloomCol = vTreeVar > 0.82
                      ? (leafLuma * vec3(1.55, 1.12, 1.24) + vec3(0.18, 0.08, 0.11) * tipLit)
                      : (leafLuma * vec3(1.48, 1.40, 1.44) + vec3(0.20, 0.18, 0.19) * tipLit);
                    vec3 spr = mix(sprGreen, bloomCol, smoothstep(0.08, 0.34, leafLuma));
                    diffuseColor.rgb = mix(diffuseColor.rgb, spr, uSpring * 0.94);
                  } else {
                    diffuseColor.rgb = mix(diffuseColor.rgb, sprGreen, uSpring * 0.92);
                  }
                } else if (vSeasonClass > 3.5 && vSeasonClass < 4.5) {
                  // Цветущий прибрежный куст: яркая весенняя зелень + пышные бело-розовые соцветия на верхушках!
                  float isFlower = smoothstep(0.86, 1.04, diffuseColor.r / max(diffuseColor.g, 0.01)) * smoothstep(0.14, 0.32, leafLuma);
                  float crownBloom = smoothstep(0.24, 0.44, leafLuma) * step(0.35, vTreeVar);
                  vec3 sprLeaf = leafLuma * vec3(0.72, 1.50, 0.32);
                  vec3 petalTint = vTreeVar > 0.68 ? vec3(1.42, 0.94, 1.08) : vec3(1.38, 1.34, 1.36);
                  vec3 sprBloom = max(diffuseColor.rgb * 1.22, vec3(leafLuma) * petalTint) + vec3(0.10, 0.06, 0.08);
                  diffuseColor.rgb = mix(diffuseColor.rgb, mix(sprLeaf, sprBloom, clamp(isFlower + crownBloom * 0.72, 0.0, 1.0)), uSpring * 0.92);
                } else if (vSeasonClass > 4.5) {
                  // Весенняя прибрежная трава: свежая яркая зелень вместо летней пожухлой соломы
                  vec3 sprGrass = leafLuma * vec3(0.62, 1.52, 0.28);
                  diffuseColor.rgb = mix(diffuseColor.rgb, sprGrass, uSpring * 0.92);
                } else {
                  // Хвойные весной: чуть более свежий и чистый хвойный тон
                  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.94, 1.08, 1.02), uSpring * 0.45);
                }
              }

              if (uAutumn > 0.004) {
                if (vSeasonClass > 1.5 && vSeasonClass < 2.5) {
                  // Берёза осенью: сияющее лимонное и медовое золото (эталон Золотой Бухты!)
                  vec3 bGold = mix(vec3(1.88, 1.46, 0.08), vec3(1.94, 1.08, 0.07), vTreeVar);
                  vec3 aut = leafLuma * bGold + vec3(0.115, 0.068, 0.002) * tipLit;
                  diffuseColor.rgb = mix(diffuseColor.rgb, aut, uAutumn * 0.98);
                } else if (vSeasonClass > 2.5 && vSeasonClass < 3.5) {
                  // Дуб осенью: разноцветный лес — янтарь, жжёный апельсин и огненная медь!
                  vec3 oTone = vTreeVar < 0.40 ? vec3(1.88, 1.00, 0.08)
                    : (vTreeVar < 0.78 ? vec3(1.84, 0.58, 0.07) : vec3(1.58, 0.36, 0.08));
                  vec3 aut = leafLuma * oTone + vec3(0.085, 0.030, 0.003) * tipLit;
                  diffuseColor.rgb = mix(diffuseColor.rgb, aut, uAutumn * 0.98);
                } else if (vSeasonClass > 3.5 && vSeasonClass < 4.5) {
                  // Кусты осенью: тёплая золотисто-бронзовая листва (весенние цветы приглушаются в тон!)
                  vec3 shTone = mix(vec3(1.66, 0.94, 0.12), vec3(1.54, 0.56, 0.11), vTreeVar);
                  vec3 aut = leafLuma * shTone + vec3(0.04, 0.016, 0.0) * tipLit;
                  diffuseColor.rgb = mix(diffuseColor.rgb, aut, uAutumn * 0.94);
                } else if (vSeasonClass > 4.5) {
                  // Трава осенью: тёплая золотисто-медная сухая осока
                  vec3 autGrass = leafLuma * vec3(1.56, 0.86, 0.15);
                  diffuseColor.rgb = mix(diffuseColor.rgb, autGrass, uAutumn * 0.88);
                } else {
                  // Хвойные осенью: глубокий благородный хвойный контраст на фоне золотых крон
                  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.94, 0.94, 0.90), uAutumn * 0.35);
                }
              }

              if (uLateAutumn > 0.004 && vSeasonClass > 1.5) {
                float curLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
                vec3 chilled = curLuma * vec3(1.10, 0.72, 0.40);
                diffuseColor.rgb = mix(diffuseColor.rgb, chilled, uLateAutumn * 0.62);
              }

              // Плавное редение крон в начале ноября и распускание почек в конце марта (до/после bareTree)
              if (uLeafCover < 0.99 && vSeasonClass > 1.5 && vSeasonClass < 3.5) {
                vec2 cl = floor(vLeafCell * 1.55);
                float clusterRnd = fract(sin(dot(cl, vec2(12.9898, 78.233)) + vTreeVar * 19.3) * 43758.5453);
                diffuseColor.a *= smoothstep(1.0 - uLeafCover, 1.0 - uLeafCover + 0.22, clusterRnd);
              }
            }

            // 2. Ярусный альпийский снег на елях (Концепт #3): сохраняет глубокую тёмно-зелёную хвою под белыми снежными лапами!
            float texLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            float boughLedge = smoothstep(0.18, 0.58, branchMask) * smoothstep(0.10, 0.34, texLuma);
            // Нижние затенённые лапы остаются сочно-хвойными, верхние залитые светом ветви покрываются пушистым белым снегом
            float snowCap = clamp(boughLedge * 1.15 + smoothstep(0.62, 0.92, branchMask) * 0.55, 0.0, 0.88) * branchSnow;
            diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.78, branchSnow), vec3(0.95, 0.98, 1.00), snowCap);`,
          );
      };
      applyStylizedShading(fm, 0.82);
      this.foliageMat = fm;
    } else {
      this.foliageMat = null;
    }
    if (cachedEnvTrimTex) {
      const em = new THREE.MeshStandardMaterial({
        map: cachedEnvTrimTex,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
        envMapIntensity: 0.60,
      });
      em.customProgramCacheKey = () => 'env-trim-sheet-v1';
      em.onBeforeCompile = (shader) => {
        shader.uniforms.branchSnow = this.snowOnBranches;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float envFxMask;\nvarying float vEnvFx;\nvarying float vEnvUp;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEnvFx = envFxMask;\nvEnvUp = normal.y;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float branchSnow;\nvarying float vEnvFx;\nvarying float vEnvUp;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            // Снежная шапка ложится СТРОГО на верхние грани камней и подпорных стенок (vEnvUp > 0.55) — вертикальная кладка остаётся камнем!
            float rockSnow = smoothstep(0.08, 0.36, vEnvFx) * (1.0 - step(0.65, vEnvFx)) * smoothstep(0.42, 0.78, vEnvUp) * branchSnow;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.97, 1.00), rockSnow * 0.92);`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            // Тёплое уютное золотое свечение окон зимних срубов и фонаря маяка (vEnvFx > 0.70)
            float glowMask = smoothstep(0.72, 0.92, vEnvFx);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.55, 1.05, 0.42) * glowMask;`,
          );
      };
      applyStylizedShading(em, 0.78);
      this.envTrimMat = em;
    } else {
      this.envTrimMat = null;
    }
    this.houseMat = facadeMaterial(houseTile(), 0, 0.6, this.windowGlow);
    this.towerMat = facadeMaterial(towerTile(5), 0.25, 1.3);
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.wireMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
    applyStylizedShading(this.mat, 0.85);
    applyStylizedShading(this.coniferMat, 0.85);
    applyStylizedShading(this.houseMat, 0.75);
    applyStylizedShading(this.solidMat, 0.80);
    this.ads = [
      ['ЛЕТО', 'кефир «Облако»', '#ff8a3d', '#1b2a4a'],
      ['ШИНЫ ГРИП', 'держат дорогу', '#111', '#f5c518'],
      ['МОТЕЛЬ 24', 'через 3 км направо', '#fff', '#2f6b4f'],
      ['МОРЕ БЛИЗКО', 'Солнечная Бухта · 12 км', '#0d3b66', '#f4d35e'],
      ['КОФЕ С СОБОЙ', 'на каждой остановке', '#fff', '#6b3e26'],
    ].map(([a, b, fg, bg]) => new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(1024, 384, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, 1024, 384);
      g.fillStyle = fg; g.globalAlpha = 0.18; g.beginPath(); g.arc(860, 300, 260, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      g.font = '900 130px "Arial Black", Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText(a, 50, 150);
      g.font = '600 56px Arial, sans-serif'; g.fillText(b, 56, 285);
    }) }));
    // Социальные дорожные баннеры безопасности «Водитель, вас ждут дома»
    this.safetyAds = [
      ['ВОДИТЕЛЬ,', 'ВАС ЖДУТ ДОМА!', 'Не торопитесь · берегите себя и близких', '#0b2c59', '#ffd447'],
      ['ВОДИТЕЛЬ,', 'ВАС ЖДУТ ДОМА!', 'Соблюдайте дистанцию и скоростной режим', '#103b66', '#56c2ff'],
      ['ВАС ЖДУТ ДОМА!', 'НЕ ВЫЕЗЖАЙТЕ НА ВСТРЕЧКУ', 'Безопасный обгон спасает жизни', '#8c181d', '#ffd966'],
    ].map(([top, main, sub, bg, accent]) => new THREE.MeshStandardMaterial({ roughness: 0.52, map: canvasTex(1024, 384, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, 1024, 384);
      // Тёплая декоративная рамка и акцентная полоса
      g.strokeStyle = 'rgba(255,255,255,0.88)';
      g.lineWidth = 10;
      g.strokeRect(18, 18, 988, 348);
      g.fillStyle = accent;
      g.fillRect(18, 18, 22, 348);
      // Силуэт уютного дома с тёплым окном справа
      g.save();
      g.translate(868, 212);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.beginPath(); g.arc(0, -14, 118, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(0, -96);
      g.lineTo(86, -24);
      g.lineTo(66, -24);
      g.lineTo(66, 62);
      g.lineTo(-66, 62);
      g.lineTo(-66, -24);
      g.lineTo(-86, -24);
      g.closePath();
      g.fill();
      // Тёплое светящееся окно с крестовиной
      g.fillStyle = accent;
      g.fillRect(-26, -8, 52, 46);
      g.fillStyle = bg;
      g.fillRect(-3, -8, 6, 46);
      g.fillRect(-26, 12, 52, 6);
      g.restore();
      // Крупная читаемая типографика
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = accent;
      g.font = '900 72px "Arial Black", Arial, sans-serif';
      g.fillText(top, 64, 96, 680);
      g.fillStyle = '#ffffff';
      g.font = '900 78px "Arial Black", Arial, sans-serif';
      g.fillText(main, 64, 196, 680);
      g.fillStyle = 'rgba(235, 245, 255, 0.92)';
      g.font = '700 36px Arial, sans-serif';
      g.fillText(sub, 64, 294, 680);
    }) }));
  }

  /** Знак по шаблону: 'speed:90', 'town:Сосновка', 'km:12', 'fuel', 'dir:Береговое|12'. */
  sign(key: string): THREE.Material {
    let m = this.signs.get(key);
    if (m) return m;
    const [kind, arg = ''] = key.split(':');
    const isTrianglePdd = kind === 'pdd' && (arg === '1.21' || arg === '1.20.1' || arg === '1.20.2');
    const drawTriangle = (g: CanvasRenderingContext2D) => {
      g.clearRect(0, 0, 256, 256);
      g.lineJoin = 'round';
      // Белая подложка треугольника
      g.beginPath();
      g.moveTo(128, 18);
      g.lineTo(240, 232);
      g.lineTo(16, 232);
      g.closePath();
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = 24;
      g.strokeStyle = '#d62020';
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = '#ffffff';
      g.stroke();
      // Внутренняя красная кромка ГОСТ
      g.beginPath();
      g.moveTo(128, 30);
      g.lineTo(228, 222);
      g.lineTo(28, 222);
      g.closePath();
      g.lineWidth = 18;
      g.strokeStyle = '#d62020';
      g.stroke();
    };
    const drawRoundedBlue = (g: CanvasRenderingContext2D) => {
      g.clearRect(0, 0, 256, 256);
      const r = 24;
      const rr = (x: number, y: number, w: number, h: number, rad: number) => {
        g.beginPath();
        g.moveTo(x + rad, y);
        g.arcTo(x + w, y, x + w, y + h, rad);
        g.arcTo(x + w, y + h, x, y + h, rad);
        g.arcTo(x, y + h, x, y, rad);
        g.arcTo(x, y, x + w, y, rad);
        g.closePath();
      };
      rr(8, 8, 240, 240, r);
      g.fillStyle = '#0d56ab';
      g.fill();
      rr(16, 16, 224, 224, r - 6);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 8;
      g.stroke();
    };
    const tex = kind === 'pdd'
      ? canvasTex(256, 256, (g) => {
        if (arg === '5.6') {
          // Знак 5.6 «Конец дороги с односторонним движением»
          drawRoundedBlue(g);
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.moveTo(128, 36);
          g.lineTo(176, 102);
          g.lineTo(148, 102);
          g.lineTo(148, 214);
          g.lineTo(108, 214);
          g.lineTo(108, 102);
          g.lineTo(80, 102);
          g.closePath();
          g.fill();
          // Красная диагональная перечёркивающая полоса
          g.save();
          g.beginPath();
          g.rect(18, 18, 220, 220);
          g.clip();
          g.strokeStyle = '#ffffff';
          g.lineWidth = 34;
          g.beginPath(); g.moveTo(22, 234); g.lineTo(234, 22); g.stroke();
          g.strokeStyle = '#d62020';
          g.lineWidth = 22;
          g.beginPath(); g.moveTo(22, 234); g.lineTo(234, 22); g.stroke();
          g.restore();
        } else if (arg === '1.21') {
          // Знак 1.21 «Двустороннее движение» (встречные стрелки ↓ ↑)
          drawTriangle(g);
          g.fillStyle = '#111111';
          // Левая стрелка вниз (встречный поток)
          g.beginPath();
          g.moveTo(102, 204);
          g.lineTo(78, 168);
          g.lineTo(93, 168);
          g.lineTo(93, 108);
          g.lineTo(111, 108);
          g.lineTo(111, 168);
          g.lineTo(126, 168);
          g.closePath();
          g.fill();
          // Правая стрелка вверх (попутный поток)
          g.beginPath();
          g.moveTo(154, 104);
          g.lineTo(178, 140);
          g.lineTo(163, 140);
          g.lineTo(163, 200);
          g.lineTo(145, 200);
          g.lineTo(145, 140);
          g.lineTo(130, 140);
          g.closePath();
          g.fill();
        } else if (arg === '1.20.1') {
          // Знак 1.20.1 «Сужение дороги с обеих сторон» (симметричное сужение 2+2 -> 1+1)
          drawTriangle(g);
          g.strokeStyle = '#111111';
          g.lineWidth = 14;
          g.lineCap = 'butt';
          g.beginPath(); g.moveTo(114, 102); g.lineTo(114, 144); g.lineTo(94, 174); g.lineTo(94, 206); g.stroke();
          g.beginPath(); g.moveTo(142, 102); g.lineTo(142, 144); g.lineTo(162, 174); g.lineTo(162, 206); g.stroke();
        } else if (arg === '1.20.2') {
          // Знак 1.20.2 «Сужение дороги слева»
          drawTriangle(g);
          g.strokeStyle = '#111111';
          g.lineWidth = 14;
          g.lineCap = 'butt';
          g.beginPath(); g.moveTo(156, 102); g.lineTo(156, 206); g.stroke();
          g.beginPath(); g.moveTo(112, 102); g.lineTo(112, 144); g.lineTo(92, 174); g.lineTo(92, 206); g.stroke();
        } else {
          // Знак 5.15.3 «Начало полосы» (расширение 1+1 -> 2+2)
          drawRoundedBlue(g);
          g.fillStyle = '#ffffff';
          g.fillRect(150, 82, 22, 130);
          g.beginPath(); g.moveTo(161, 44); g.lineTo(192, 92); g.lineTo(130, 92); g.closePath(); g.fill();
          g.strokeStyle = '#ffffff';
          g.lineWidth = 20;
          g.lineCap = 'round';
          g.beginPath(); g.moveTo(154, 204); g.quadraticCurveTo(96, 186, 94, 134); g.lineTo(94, 92); g.stroke();
          g.beginPath(); g.moveTo(94, 52); g.lineTo(122, 96); g.lineTo(66, 96); g.closePath(); g.fill();
        }
      })
      : kind === 'speed'
      ? canvasTex(256, 256, (g) => {
        g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
        g.strokeStyle = '#d0121b'; g.lineWidth = 30; g.beginPath(); g.arc(128, 128, 108, 0, 7); g.stroke();
        g.fillStyle = '#111'; g.font = 'bold 110px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(arg, 128, 136);
      })
      : kind === 'town'
        ? canvasTex(512, 192, (g) => {
          g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 192);
          g.strokeStyle = '#111'; g.lineWidth = 12; g.strokeRect(10, 10, 492, 172);
          g.fillStyle = '#111'; g.font = 'bold 72px "Arial Narrow", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(arg, 256, 100);
        })
        : kind === 'service'
          ? canvasTex(512, 128, (g) => {
            g.fillStyle = '#2f5f9e'; g.fillRect(0, 0, 512, 128);
            g.fillStyle = '#fff'; g.font = '900 64px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText('АВТОСЕРВИС', 290, 68);
            // гаечный ключ
            g.save(); g.translate(58, 64); g.rotate(-0.7);
            g.fillRect(-6, -34, 12, 54);
            g.beginPath(); g.arc(0, -36, 18, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#2f5f9e'; g.fillRect(-7, -60, 14, 26);
            g.restore();
          })
        : kind === 'fuel'
          ? canvasTex(512, 128, (g) => {
            g.fillStyle = '#d2401f'; g.fillRect(0, 0, 512, 128);
            g.fillStyle = '#fff'; g.font = '900 80px "Arial Black", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ТОПЛИВО 24', 256, 68);
          })
          : kind === 'gantry'
            ? canvasTex(1024, 256, (g) => {
              const [name, km, arrow = '↑'] = arg.split('|');
              g.fillStyle = '#0d56ab'; g.fillRect(0, 0, 1024, 256);
              g.strokeStyle = '#ffffff'; g.lineWidth = 12; g.strokeRect(16, 16, 992, 224);
              g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
              g.textAlign = 'center';
              g.font = '800 92px "Arial", sans-serif';
              g.fillText(name, 425, 98, 780);
              g.font = '700 58px "Arial", sans-serif'; g.fillStyle = '#e0f1ff';
              g.fillText(km, 425, 182, 780);
              // вертикальный разделитель и крупная стрелка направления
              g.fillStyle = 'rgba(255,255,255,0.35)';
              g.fillRect(835, 42, 6, 172);
              g.font = '900 124px "Arial", sans-serif'; g.fillStyle = '#ffffff';
              g.fillText(arrow, 922, 134);
            })
            : canvasTex(512, 192, (g) => {
              const [name, km] = arg.split('|');
              g.fillStyle = '#1d4fa3'; g.fillRect(0, 0, 512, 192);
              g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(12, 12, 488, 168);
              g.fillStyle = '#fff'; g.font = 'bold 60px "Arial Narrow", Arial'; g.textBaseline = 'middle';
              g.fillText(name, 40, 96); g.textAlign = 'right'; g.fillText(km, 470, 96);
            });
    m = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.42,
      transparent: isTrianglePdd,
      alphaTest: isTrianglePdd ? 0.45 : 0,
      side: isTrianglePdd ? THREE.DoubleSide : THREE.FrontSide,
    });
    this.signs.set(key, m);
    return m;
  }

  dispose() {
    const geos = new Set<THREE.BufferGeometry>(Object.values(this.geo));
    for (const tree of Object.values(this.seasonalTrees)) {
      if (!tree) continue;
      for (const g of Object.values(tree)) geos.add(g);
    }
    for (const g of geos) g.dispose();
    const disposeMat = (m: THREE.Material) => {
      const std = m as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.roughnessMap?.dispose();
      m.dispose();
    };
    disposeMat(this.mat);
    disposeMat(this.coniferMat);
    if (this.foliageMat) this.foliageMat.dispose();
    if (this.envTrimMat) this.envTrimMat.dispose();
    disposeMat(this.festiveMat);
    disposeMat(this.houseMat);
    disposeMat(this.towerMat);
    disposeMat(this.solidMat);
    disposeMat(this.wireMat);
    for (const m of this.signs.values()) disposeMat(m);
    for (const m of this.ads) disposeMat(m);
    for (const m of this.safetyAds) disposeMat(m);
  }
}

export interface MountainUniforms {
  uSummerMap: { value: THREE.Texture };
  uForestMap: { value: THREE.Texture };
  uWinterMap: { value: THREE.Texture };
  uSnow: { value: number };
  uSpring: { value: number };
  uAutumn: { value: number };
  uLateAutumn: { value: number };
  uForest: { value: number };
  uFogColor: { value: THREE.Color };
  uRepeatX: { value: number };
  uHaze: { value: number };
}

export interface CloudUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSnow: { value: number };
  uSpring: { value: number };
  uAutumn: { value: number };
  uLateAutumn: { value: number };
  uTime: { value: number };
}

export interface SkyDomeUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSnow: { value: number };
  uSpring: { value: number };
  uAutumn: { value: number };
  uLateAutumn: { value: number };
  uForest: { value: number };
}

/**
 * Сверхбыстрый живописный купол неба (заменяет тяжёлый физический Rayleigh/Mie Sky.js — экономия ~1.5 мс/кадр).
 * Даёт чистую 4-сезонную палитру: свежая весна, средиземноморское лето, медно-золотая осень, ноябрьское небо и альпийская зима.
 */
export function stylizedSkyDome(sunDir: THREE.Vector3, radius = 8500) {
  const geo = new THREE.SphereGeometry(radius, 32, 18);
  const uniforms: SkyDomeUniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uSnow: { value: 0 },
    uSpring: { value: 0 },
    uAutumn: { value: 0 },
    uLateAutumn: { value: 0 },
    uForest: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uSnow;
      uniform float uSpring;
      uniform float uAutumn;
      uniform float uLateAutumn;
      uniform float uForest;
      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);

        // Лето побережье (эталон): глубокое чистое средиземноморское небо + тёплый золотой горизонт
        vec3 sumZenith  = vec3(0.10, 0.36, 0.72);
        vec3 sumMid     = vec3(0.32, 0.62, 0.88);
        vec3 sumHoriz   = vec3(1.18, 0.82, 0.50);

        // Лес закат: чуть мягче бирюза + янтарно-кремовый горизонт
        vec3 forZenith  = vec3(0.14, 0.38, 0.64);
        vec3 forMid     = vec3(0.42, 0.64, 0.78);
        vec3 forHoriz   = vec3(1.25, 0.84, 0.48);

        // Весна (эталон Весенней Бухты): сочная чистая лазурь + прохладный светлый горизонт
        vec3 sprZenith  = vec3(0.06, 0.40, 0.88);
        vec3 sprMid     = vec3(0.32, 0.70, 0.98);
        vec3 sprHoriz   = vec3(1.00, 0.92, 0.84);

        // Золотая осень (эталон Золотой Бухты): глубокий кобальт-индиго + сияющий медно-абрикосовый закат
        vec3 autZenith  = vec3(0.06, 0.19, 0.52);
        vec3 autMid     = vec3(0.38, 0.46, 0.72);
        vec3 autHoriz   = vec3(1.36, 0.66, 0.28);

        // Поздняя осень (ноябрь): сдержанное серебристо-стальное небо + прохладный янтарный горизонт
        vec3 latZenith  = vec3(0.16, 0.34, 0.58);
        vec3 latMid     = vec3(0.46, 0.58, 0.74);
        vec3 latHoriz   = vec3(0.96, 0.84, 0.74);

        // Зима Альпы (эталон): кристально-голубой верх + чистый нежно-персиковый рассветный горизонт
        vec3 winZenith  = vec3(0.13, 0.38, 0.74);
        vec3 winMid     = vec3(0.45, 0.69, 0.92);
        vec3 winHoriz   = vec3(1.06, 0.88, 0.76);

        vec3 baseZen = mix(sumZenith, forZenith, uForest);
        vec3 baseMid = mix(sumMid, forMid, uForest);
        vec3 baseHor = mix(sumHoriz, forHoriz, uForest);

        baseZen = mix(baseZen, sprZenith, uSpring);
        baseMid = mix(baseMid, sprMid, uSpring);
        baseHor = mix(baseHor, sprHoriz, uSpring);

        baseZen = mix(baseZen, autZenith, uAutumn);
        baseMid = mix(baseMid, autMid, uAutumn);
        baseHor = mix(baseHor, autHoriz, uAutumn);

        baseZen = mix(baseZen, latZenith, uLateAutumn * 0.72);
        baseMid = mix(baseMid, latMid, uLateAutumn * 0.72);
        baseHor = mix(baseHor, latHoriz, uLateAutumn * 0.72);

        vec3 zenith = mix(baseZen, winZenith, uSnow);
        vec3 midSky = mix(baseMid, winMid, uSnow);
        vec3 horiz  = mix(baseHor, winHoriz, uSnow);

        vec3 col = mix(horiz, midSky, smoothstep(0.0, 0.24, h));
        col = mix(col, zenith, smoothstep(0.18, 0.78, h));

        // Закатное/весеннее сияние со стороны солнца (не слепит дорогу, красиво обрамляет горизонт)
        float glowWide = pow(sunCos, 4.0) * smoothstep(0.55, 0.0, h);
        float glowCore = pow(sunCos, 36.0) * smoothstep(0.45, 0.0, h);
        float sunDisc  = smoothstep(0.9991, 0.9997, sunCos) * smoothstep(0.0, 0.03, d.y);
        vec3 warmGlow = vec3(1.15, 0.68, 0.28);
        warmGlow = mix(warmGlow, vec3(1.04, 0.88, 0.66), uSpring);
        warmGlow = mix(warmGlow, vec3(1.30, 0.58, 0.18), uAutumn);
        vec3 glowCol = mix(warmGlow, vec3(1.05, 0.76, 0.58), uSnow);
        col += glowCol * glowWide * mix(0.48, 0.34, uSpring * 0.7 + uLateAutumn * 0.6);
        col += vec3(1.45, 1.08, 0.66) * glowCore * mix(0.65, 0.52, uSpring * 0.5 + uLateAutumn * 0.5);
        col += vec3(2.2, 1.85, 1.25) * sunDisc;

        // Нижняя полусфера для корректных отражений PMREM
        if (d.y < 0.0) {
          vec3 groundBounce = mix(vec3(0.32, 0.28, 0.22), vec3(0.46, 0.56, 0.68), uSnow);
          col = mix(horiz * 0.85, groundBounce, smoothstep(0.0, -0.25, d.y));
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -6;
  mesh.userData.skyUniforms = uniforms;
  return mesh;
}

let cachedMountainMaps: { summer: THREE.Texture; forest: THREE.Texture; winter: THREE.Texture } | null = null;
let mountainPreloadPromise: Promise<void> | null = null;

function configurePanoramaTex(tex: THREE.Texture) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function getMountainMaps() {
  if (!cachedMountainMaps) {
    const loader = new THREE.TextureLoader();
    cachedMountainMaps = {
      summer: configurePanoramaTex(loader.load('./env/mountains-summer.webp')),
      forest: configurePanoramaTex(loader.load('./env/mountains-forest.webp')),
      winter: configurePanoramaTex(loader.load('./env/mountains-winter.webp')),
    };
  }
  return cachedMountainMaps;
}

/** Предзагрузка 360° панорам гор и лесов на экране загрузки (0 поп-ина на первом кадре). */
export function preloadMountainPanoramas(): Promise<void> {
  if (!mountainPreloadPromise) {
    const loader = new THREE.TextureLoader();
    mountainPreloadPromise = Promise.all([
      loader.loadAsync('./env/mountains-summer.webp'),
      loader.loadAsync('./env/mountains-forest.webp'),
      loader.loadAsync('./env/mountains-winter.webp'),
    ]).then(([summer, forest, winter]) => {
      cachedMountainMaps = {
        summer: configurePanoramaTex(summer),
        forest: configurePanoramaTex(forest),
        winter: configurePanoramaTex(winter),
      };
    }).catch(() => undefined);
  }
  return mountainPreloadPromise;
}

/**
 * Дальний пояс: детализированная бесшовная 360° панорама (Средиземноморское побережье ↔ Лес+Город ↔ Зимние Альпы).
 * 1 draw call, 144 треугольника, 0 процедурного шума!
 */
export function mountainPanorama(
  radius: number,
  height: number,
  bottomY: number,
  fog: THREE.Color,
  repeatX = 3.0,
  haze = 0.24,
) {
  const maps = getMountainMaps();
  const geo = new THREE.CylinderGeometry(radius, radius, height, 72, 1, true);
  geo.translate(0, bottomY + height * 0.5, 0);

  const uniforms: MountainUniforms = {
    uSummerMap: { value: maps.summer },
    uForestMap: { value: maps.forest },
    uWinterMap: { value: maps.winter },
    uSnow: { value: 0 },
    uSpring: { value: 0 },
    uAutumn: { value: 0 },
    uLateAutumn: { value: 0 },
    uForest: { value: 0 },
    uFogColor: { value: fog.clone() },
    uRepeatX: { value: repeatX },
    uHaze: { value: haze },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSummerMap;
      uniform sampler2D uForestMap;
      uniform sampler2D uWinterMap;
      uniform float uSnow;
      uniform float uSpring;
      uniform float uAutumn;
      uniform float uLateAutumn;
      uniform float uForest;
      uniform vec3 uFogColor;
      uniform float uRepeatX;
      uniform float uHaze;
      varying vec2 vUv;

      void main() {
        vec2 uv = vec2(vUv.x * uRepeatX, clamp(vUv.y, 0.002, 0.998));
        vec2 uvForest = vec2(vUv.x * 2.0 + 0.18, clamp(vUv.y, 0.002, 0.998));
        vec4 sTex = texture2D(uSummerMap, uv);
        vec4 fTex = texture2D(uForestMap, uvForest);
        vec4 wTex = texture2D(uWinterMap, uv);

        // Премультиплированный кроссфейд: Побережье ↔ Лес+Город, затем ↔ Зимние Альпы (0 тёмных каёмок)
        float warmA = mix(sTex.a, fTex.a, uForest);
        vec3 warmRgb = (sTex.rgb * sTex.a * (1.0 - uForest) + fTex.rgb * fTex.a * uForest) / max(warmA, 0.001);

        // Сезонная цветокоррекция склонов (0 доп. текстур):
        // Весной — свежие весенние зелёные предгорья + прохладные альпийские скалы (а верхние пики — в чётких белых снежных шапках!)
        // Осенью — освещённые склоны уходят в тёплую медь/руду, а тени — в глубокий кобальт-индиго!
        float mLuma = dot(warmRgb, vec3(0.2126, 0.7152, 0.0722));
        float greenSlope = smoothstep(0.01, 0.10, warmRgb.g - warmRgb.b * 0.92)
          * smoothstep(-0.02, 0.08, warmRgb.g - warmRgb.r * 0.78);
        float warmFace = smoothstep(0.02, 0.18, warmRgb.r - warmRgb.b);
        if (uSpring > 0.004) {
          float foothill = (1.0 - smoothstep(0.14, 0.42, vUv.y));
          vec3 sprFoothill = mLuma * vec3(0.56, 1.18, 0.50);
          vec3 sprRock = mLuma * vec3(0.76, 0.90, 1.12);
          vec3 sprTarget = mix(sprRock, sprFoothill, clamp(foothill * 0.82 + greenSlope * 0.55, 0.0, 0.92));
          warmRgb = mix(warmRgb, sprTarget, uSpring * 0.86);
        }
        if (uAutumn > 0.004) {
          vec3 autSun = mLuma * vec3(1.42, 0.78, 0.28);
          vec3 autShade = mLuma * vec3(0.76, 0.80, 1.12);
          vec3 autTarget = mix(autShade, autSun, clamp(warmFace * 0.85 + greenSlope * 0.75, 0.0, 1.0));
          warmRgb = mix(warmRgb, autTarget, uAutumn * 0.82);
        }
        if (uLateAutumn > 0.004) {
          warmRgb = mix(warmRgb, vec3(mLuma) * vec3(0.92, 0.90, 0.95), uLateAutumn * 0.42);
        }

        // Весной при частичном mountainSnow (0.30..0.72) белые альпийские пики ярко и чётко читаются над зелёными предгорьями!
        float peakCap = smoothstep(0.20, 0.44, vUv.y) * smoothstep(0.10, 0.45, uSnow);
        float snowWeight = mix(clamp(peakCap * 0.95, 0.0, 0.95), uSnow, smoothstep(0.68, 0.92, uSnow));
        float a = mix(warmA, wTex.a, snowWeight);
        if (a < 0.03) discard;

        vec3 col = (warmRgb * warmA * (1.0 - snowWeight) + wTex.rgb * wTex.a * snowWeight) / max(a, 0.001);
        col *= mix(1.06, 1.04, snowWeight);

        // Мягкая воздушная перспектива и растворение подножия в горизонтной дымке
        float baseMist = 1.0 - smoothstep(0.0, 0.14, vUv.y);
        float aerial = clamp(uHaze * (1.0 - vUv.y * 0.45) + baseMist * 0.58, 0.0, 0.82);
        col = mix(col, uFogColor, aerial);

        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  mesh.userData.mountainUniforms = uniforms;
  return mesh;
}

/** Лёгкий купол выразительных стилизованных облаков (1 draw call, 2-октавный быстрый FBM). */
export function cloudDome(sunDir: THREE.Vector3) {
  const geo = new THREE.SphereGeometry(6800, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const uniforms: CloudUniforms = {
    uSunDir: { value: sunDir.clone().normalize() },
    uSnow: { value: 0 },
    uSpring: { value: 0 },
    uAutumn: { value: 0 },
    uLateAutumn: { value: 0 },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uSnow;
      uniform float uSpring;
      uniform float uAutumn;
      uniform float uLateAutumn;
      uniform float uTime;
      varying vec3 vDir;

      float hash2(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm2(vec2 p) {
        float a = vnoise2(p);
        float b = vnoise2(p * 2.18 + vec2(11.3, 6.7));
        return a * 0.66 + b * 0.34;
      }

      void main() {
        vec3 dir = normalize(vDir);
        if (dir.y < 0.015) discard;

        // Чёткие живописные скульптурные кучевые облака по 4 сезонам
        vec2 baseUv = dir.xz / (dir.y + 0.19) * 0.72;
        vec2 wind = vec2(uTime * 0.0022, uTime * 0.0008);
        vec2 stretch = mix(vec2(0.85, 1.12), vec2(1.55, 0.72), max(uSnow, uLateAutumn * 0.5));
        vec2 uv = baseUv * stretch + wind;

        float n = fbm2(uv);
        float puffs = vnoise2(uv * 2.45 - wind * 1.1);
        float billow = vnoise2(uv * 5.0 + vec2(3.1, -2.4));
        float shape = n * 0.64 + puffs * 0.27 + billow * 0.09;
        // Весной облака чуть воздушнее и реже (открывают чистую лазурь неба!), поздней осенью — чуть плотнее
        float edgeLo = mix(0.45, 0.48, uSnow) + uSpring * 0.055 - uLateAutumn * 0.04;
        float edgeHi = mix(0.54, 0.58, uSnow) + uSpring * 0.050 - uLateAutumn * 0.03;
        float density = smoothstep(edgeLo, edgeHi, shape);
        if (density < 0.01) discard;

        vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4)) * 0.24;
        float nSun = fbm2(uv + sunStep);
        float sunEdge = smoothstep(0.18, 0.76, (n - nSun) * 4.8 + 0.58);
        float sunHalo = pow(max(dot(dir, uSunDir), 0.0), 3.0);

        vec3 litBase = vec3(1.62, 1.32, 0.94);
        vec3 shdBase = vec3(0.62, 0.68, 0.90);
        // Весна: яркие белоснежные облака с чистой голубой тенью
        litBase = mix(litBase, vec3(1.60, 1.56, 1.50), uSpring);
        shdBase = mix(shdBase, vec3(0.58, 0.74, 0.98), uSpring);
        // Золотая осень: огненно-медные края и насыщенные индиго-тени
        litBase = mix(litBase, vec3(1.72, 1.12, 0.62), uAutumn);
        shdBase = mix(shdBase, vec3(0.48, 0.50, 0.78), uAutumn);
        // Поздняя осень (ноябрь): сдержанные жемчужно-стальные облака
        litBase = mix(litBase, vec3(1.28, 1.24, 1.24), uLateAutumn * 0.72);
        shdBase = mix(shdBase, vec3(0.56, 0.62, 0.74), uLateAutumn * 0.72);

        vec3 litWin = vec3(1.48, 1.24, 1.12);
        vec3 shdWin = vec3(0.58, 0.70, 0.94);

        vec3 col = mix(mix(shdBase, shdWin, uSnow), mix(litBase, litWin, uSnow), sunEdge);
        // Золотая/медная кромка облаков на просвет у солнца
        vec3 rimBase = vec3(1.15, 0.74, 0.34);
        rimBase = mix(rimBase, vec3(1.00, 0.92, 0.78), uSpring);
        rimBase = mix(rimBase, vec3(1.36, 0.62, 0.22), uAutumn);
        rimBase = mix(rimBase, vec3(0.88, 0.78, 0.70), uLateAutumn * 0.65);
        col += mix(rimBase, vec3(1.02, 0.70, 0.56), uSnow) * sunHalo * (0.48 + 0.52 * (1.0 - density * 0.5));

        float horizonFade = smoothstep(0.03, 0.11, dir.y) * smoothstep(0.92, 0.34, dir.y);
        float alpha = density * horizonFade * mix(0.98, 0.92, uSnow);
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -4;
  mesh.userData.cloudUniforms = uniforms;
  return mesh;
}
