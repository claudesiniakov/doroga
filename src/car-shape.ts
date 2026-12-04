import * as THREE from 'three';
import { clamp } from './noise';
import { bodyStations, spline } from './loft';

// ——— параметрический кузов по сечениям ———
export interface ShapeDef {
  halfLen: number;
  top: [number, number][];
  bottom: [number, number][];
  width: [number, number][];
  planFront: number; planRear: number;
  axles: number[]; wheelR: number; archR: number;
  archBlend?: number;
  /** Показатели суперэллипса сечения (низ/верх) и завал боковин к крыше. */
  seLow?: number; seHigh?: number; tumble?: number;
}

export class Shape {
  top: (z: number) => number;
  base: (z: number) => number;
  wraw: (z: number) => number;
  constructor(readonly d: ShapeDef) {
    this.top = spline(d.top);
    this.base = spline(d.bottom);
    this.wraw = spline(d.width);
  }
  bottom(z: number) {
    const base = this.base(z);
    let y = base;
    for (const az of this.d.axles) {
      const dz = Math.abs(z - az);
      const edge = this.d.archR - dz;
      if (edge <= 0) continue;
      const arch = this.d.wheelR + Math.sqrt(this.d.archR ** 2 - dz * dz);
      const t = this.d.archBlend ? Math.min(1, edge / this.d.archBlend) : 1;
      y = Math.max(y, base + (arch - base) * t * t * (3 - 2 * t));
    }
    return y;
  }
  halfW(z: number) {
    const u = z / this.d.halfLen;
    const p = u > 0 ? this.d.planFront : this.d.planRear;
    return this.wraw(z) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), p)), 1 / p);
  }
  private se(s: number) { return s < 0 ? (this.d.seLow ?? 7) : (this.d.seHigh ?? 3.2); }
  point(z: number, s: number, side: number) {
    const top = this.top(z), bot = Math.min(this.bottom(z), top - 0.05);
    const cy = (top + bot) / 2, hy = (top - bot) / 2;
    const e = this.se(s);
    const c = Math.sqrt(Math.max(0, 1 - s * s));
    let x = this.halfW(z) * Math.pow(c, 2 / e);
    x *= 1 - (this.d.tumble ?? 0.1) * Math.pow(Math.max(s, 0), 2);
    return new THREE.Vector3(side * x, cy + hy * Math.sign(s) * Math.pow(Math.abs(s), 2 / e), z);
  }
  xAt(z: number, y: number) {
    const top = this.top(z), bot = Math.min(this.bottom(z), top - 0.05);
    const cy = (top + bot) / 2, hy = (top - bot) / 2;
    const q = clamp((y - cy) / hy, -1, 1);
    const e = this.se(q);
    const s = Math.sign(q) * Math.pow(Math.abs(q), e / 2);
    const c = Math.sqrt(Math.max(0, 1 - s * s));
    return this.halfW(z) * Math.pow(c, 2 / e) * (1 - (this.d.tumble ?? 0.1) * Math.pow(Math.max(s, 0), 2));
  }
  surfaceZ(x: number, y: number, end: 1 | -1) {
    for (let m = this.d.halfLen; m > this.d.halfLen * 0.6; m -= 0.002) {
      if (this.xAt(end * m, y) >= Math.abs(x)) return end * m;
    }
    return end * this.d.halfLen * 0.6;
  }
  body(N: number, M: number) {
    const rows: THREE.Vector3[][] = [];
    for (const z of bodyStations(this.d.halfLen, N, this.d.axles, this.d.archR)) {
      const ring: THREE.Vector3[] = [];
      for (let k = 0; k < M; k++) ring.push(this.point(z, -1 + (2 * k) / (M - 1), 1));
      for (let k = M - 2; k > 0; k--) ring.push(this.point(z, -1 + (2 * k) / (M - 1), -1));
      rows.push(ring);
    }
    const cap = (ring: THREE.Vector3[]) => {
      const c = ring.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / ring.length);
      return [0.55, 0].map((k) => ring.map((p) => p.clone().sub(c).multiplyScalar(k).add(c)));
    };
    const [r1, r0] = cap(rows[0]);
    const [f1, f0] = cap(rows[rows.length - 1]);
    rows.unshift(r0, r1);
    rows.push(f1, f0);
    return rows;
  }
}
