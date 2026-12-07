import * as THREE from 'three';

export interface CarConfig {
  id: string;
  name: string;
  tagline: string;
  color: string;
  maxSpeedKmh: number;
  accel: number;        // м/с²
  brake: number;        // м/с²
  laneChangeTime: number;
  plate: string;
  /** Ёмкость батареи, %. */
  tankL: number;
  body?: 'coupe' | 'suv' | 'van' | 'vette' | 'classic';
  /** Множитель крена/клевка кузова (мягкая подвеска > 1). */
  roll?: number;
  stats: { speed: number; accel: number; handling: number; brakes: number };
}

export type CarPaintPreset = 'white' | 'black';

export interface CarModel {
  root: THREE.Group;      // позиция/ориентация на дороге (точка — земля под центром)
  body: THREE.Group;      // крен/тангаж кузова
  wheels: { spin: THREE.Group; steer: THREE.Group; front: boolean }[];
  paint: THREE.MeshPhysicalMaterial;
  tailMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  setBrake(on: number): void;
  setHeadlights(on: number): void;
  /** Поворотники (-1 левый, 0 выкл, 1 правый, 2 аварийка) и фаза мигания. */
  setBlinker?(mode: -1 | 0 | 1 | 2, on: boolean): void;
  /** Ливрея страховки (если у машины есть). */
  setLivery?(on: boolean): void;
  /** Переключение цвета кузова (белый / чёрный). */
  setPaintColor?(preset: CarPaintPreset): void;
  /** Сигнал экстренного торможения ESS (пульсирующие яркие стоп-сигналы). */
  setEmergencyBrake?(on: boolean, flashOn?: boolean): void;
  length: number;
  width: number;
  wheelR: number;
}

/** Монотонная кубическая интерполяция (Фрич–Карлсон) по отсортированным x. */
export function spline(pts: [number, number][]) {
  const n = pts.length;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/**
 * Станции лофта по длине: гуще к торцам (синус) и очень густо у колёсных арок —
 * край арки почти вертикален, при редких сечениях он рисуется «лесенкой».
 */
export function bodyStations(halfLen: number, N: number, axles: number[], archR: number): number[] {
  const zs: number[] = [];
  for (let r = 0; r < N; r++) zs.push(halfLen * Math.sin(((-1 + (2 * r) / (N - 1)) * Math.PI) / 2) * 0.9995);
  for (const az of axles) {
    for (let z = az - archR - 0.06; z <= az + archR + 0.06; z += 0.012) zs.push(z);
  }
  zs.sort((a, b) => a - b);
  return zs.filter((z, i) => i === 0 || z - zs[i - 1] > 0.004);
}

/** Лофт: ряды (станции по z) × кольцо точек; материалы назначаются по квадам. */
export function loft(rows: THREE.Vector3[][], classify: (a: THREE.Vector3, r: number, c: number) => number, closed: boolean, ccw: boolean) {
  const R = rows.length, C = rows[0].length;
  const pos = new Float32Array(R * C * 3);
  let pi = 0;
  for (const row of rows) for (const p of row) { pos[pi++] = p.x; pos[pi++] = p.y; pos[pi++] = p.z; }
  const groups = new Map<number, number[]>();
  const mid = new THREE.Vector3();
  const cols = closed ? C : C - 1;
  for (let r = 0; r < R - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const c1 = (c + 1) % C;
      const a = r * C + c, b = r * C + c1, d = (r + 1) * C + c, e = (r + 1) * C + c1;
      mid.copy(rows[r][c]).add(rows[r][c1]).add(rows[r + 1][c]).add(rows[r + 1][c1]).multiplyScalar(0.25);
      const g = classify(mid, r, c);
      let list = groups.get(g);
      if (!list) { list = []; groups.set(g, list); }
      if (ccw) list.push(a, b, d, b, e, d);
      else list.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sorted = [...groups.entries()].sort((x, y) => x[0] - y[0]);
  let totalIdx = 0;
  for (const [, list] of sorted) totalIdx += list.length;
  const idx = R * C > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);
  let offset = 0;
  for (const [g, list] of sorted) {
    geo.addGroup(offset, list.length, g);
    idx.set(list, offset);
    offset += list.length;
  }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}
