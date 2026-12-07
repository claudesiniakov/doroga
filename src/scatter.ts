import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Chunk, RoadWorld } from './road';
import { EXIT_W } from './road';
import { ROAD } from './textures';
import { BiomeId } from './biomes';
import { PropId, BuildingParts, house, tower, repairShop, withColor } from './props';
import { mulberry32, fbm1, smoothstep, vnoise2 } from './noise';

const STEP = 2;

type ForestSpecies = 'pine' | 'spruce' | 'birch' | 'oak';

/** Правила растительности: плотность — штук на 100 м², полоса смещений, масштаб, где у моря. */
interface Rule {
  id: PropId; d: number; o: [number, number]; s: [number, number];
  sea?: 'land' | 'beach';
  species?: ForestSpecies;
}
const forestTrees: ForestSpecies[] = ['pine', 'spruce', 'birch', 'oak'];
const RULES: Record<BiomeId, Rule[]> = {
  forest: [
    // В северном лесу (Концепт #2 «Новоград») доминируют высокие пушистые ели и белоствольные берёзы + дубы (зонтичные пинии только на южном побережье!)
    { id: 'spruce', species: 'spruce', d: 1.45, o: [10.5, 68], s: [0.95, 1.62] },
    { id: 'spruceLo', species: 'spruce', d: 0.75, o: [68, 245], s: [1.10, 1.85] },
    { id: 'birch', species: 'birch', d: 0.95, o: [10.2, 58], s: [0.88, 1.42] },
    { id: 'birchLo', species: 'birch', d: 0.35, o: [58, 210], s: [0.95, 1.50] },
    { id: 'oak', species: 'oak', d: 0.38, o: [12, 62], s: [0.85, 1.38] },
    { id: 'oakLo', species: 'oak', d: 0.22, o: [62, 220], s: [0.95, 1.45] },
    { id: 'bush', d: 0.36, o: [9.4, 44], s: [0.75, 1.45] },
    { id: 'grassTuft', d: 0.78, o: [9.4, 22], s: [0.88, 1.50] },
    { id: 'rock', d: 0.055, o: [11.2, 42], s: [0.72, 1.65] },
  ],
  suburb: [
    { id: 'oak', d: 0.065, o: [11, 80], s: [0.8, 1.3] },
    { id: 'oakLo', d: 0.05, o: [80, 245], s: [0.9, 1.4] },
    { id: 'birch', d: 0.05, o: [11, 65], s: [0.82, 1.25] },
    { id: 'cypress', d: 0.055, o: [11, 42], s: [0.78, 1.18] },
    { id: 'pine', d: 0.04, o: [12, 70], s: [0.75, 1.15] },
    { id: 'pineLo', d: 0.03, o: [90, 245], s: [0.9, 1.4] },
    { id: 'bush', d: 0.11, o: [9.5, 60], s: [0.7, 1.25] },
    { id: 'grassTuft', d: 0.36, o: [9.4, 17], s: [0.75, 1.25] },
  ],
  city: [
    { id: 'oak', d: 0.025, o: [10, 20], s: [0.7, 1.0] },
    { id: 'bush', d: 0.05, o: [9.5, 20], s: [0.6, 1.0] },
  ],
  desert: [
    { id: 'bush', d: 0.02, o: [9.5, 90], s: [0.6, 1.3] },
    { id: 'dryBush', d: 0.11, o: [9.4, 130], s: [0.5, 1.2] },
    { id: 'rock', d: 0.035, o: [12.5, 160], s: [0.5, 1.8] },
    { id: 'redRock', d: 0.006, o: [40, 245], s: [3, 9] },
  ],
  coast: [
    { id: 'cypress', d: 0.18, o: [10.5, 42], s: [0.84, 1.30], sea: 'land' },
    { id: 'spruce', d: 0.07, o: [13.5, 58], s: [0.78, 1.22], sea: 'land' },
    { id: 'pine', d: 0.20, o: [13, 68], s: [0.75, 1.28], sea: 'land' },
    { id: 'pineLo', d: 0.14, o: [68, 220], s: [0.85, 1.45], sea: 'land' },
    // ~30% лиственных (дубы + берёзы) на сухих склонах побережья — весной цветущие и салатовые, осенью золотые и медные, в марте/ноябре голые!
    { id: 'oak', d: 0.15, o: [11.5, 56], s: [0.78, 1.24], sea: 'land' },
    { id: 'oakLo', d: 0.08, o: [56, 195], s: [0.85, 1.32], sea: 'land' },
    { id: 'birch', d: 0.12, o: [11.2, 48], s: [0.80, 1.22], sea: 'land' },
    { id: 'bush', d: 0.48, o: [9.4, 34], s: [0.78, 1.36], sea: 'land' },
    { id: 'grassTuft', d: 0.56, o: [10.2, 20], s: [0.68, 1.16], sea: 'land' },
    { id: 'grassTuft', d: 0.46, o: [10.8, 22], s: [0.64, 1.08], sea: 'beach' },
    { id: 'dryBush', d: 0.06, o: [10.4, 19], s: [0.55, 0.88], sea: 'beach' },
    { id: 'rock', d: 0.048, o: [12.0, 30], s: [0.68, 1.55], sea: 'beach' },
    { id: 'rock', d: 0.032, o: [12.0, 40], s: [0.58, 1.45], sea: 'land' },
  ],
};
export const NO_SHADOW = new Set<PropId>([
  'pineLo', 'spruceLo', 'oakLo', 'birchLo', 'rockLo', 'delineator', 'dryBush', 'festiveLights',
  'grassTuft', 'umbrella', 'pergola', 'sailboat', 'lighthouse', 'stoneWall',
]);
export const TREES = new Set<PropId>([
  ...forestTrees, 'pineLo', 'spruceLo', 'oakLo', 'birchLo', 'bush', 'dryBush', 'cypress', 'grassTuft',
]);

export type ChunkPropMap = Map<PropId, { matrices: Float32Array; colors: Float32Array; count: number }>;

function forestShare(species: ForestSpecies, s: number, offset: number, seed: number) {
  // Богатый смешанный хвойно-берёзовый лес с естественными просветами (ели + берёзы всегда присутствуют рядом с дорогой!)
  const deciduous = smoothstep(0.28, 0.72, vnoise2(s / 340, offset / 145, seed + 41));
  const cover = 0.36 + 0.64 * smoothstep(0.22, 0.56, vnoise2(s / 115, offset / 70, seed + 91));
  if (species === 'spruce') return cover * (0.45 + 0.55 * (1 - deciduous));
  if (species === 'birch') return cover * (0.35 + 0.65 * deciduous);
  if (species === 'oak') return cover * deciduous * 0.65;
  return cover * (1 - deciduous) * 0.45;
}

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _x = new THREE.Vector3(), _z = new THREE.Vector3();
const _pos = new THREE.Vector3(), _sc = new THREE.Vector3(), _basis = new THREE.Matrix4();
const _tmp = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _col = new THREE.Color();

function quatZ(z: THREE.Vector3, out = _q) {
  _z.copy(z).setY(0).normalize();
  _x.crossVectors(UP, _z).normalize();
  _basis.makeBasis(_x, UP, _z);
  return out.setFromRotationMatrix(_basis);
}

export function scatterChunk(
  world: RoadWorld,
  chunk: Chunk,
  k: number,
  i0: number,
  i1: number,
  origin: THREE.Vector3,
  group: THREE.Group,
): ChunkPropMap {
  const p = world.path, kit = world.kit, half = ROAD.half;
  const rnd = mulberry32((p.seed * 9301 + k * 49297 + 7) >>> 0);
  const inst = new Map<PropId, { m: number[]; c: number[] }>();
  const parts: BuildingParts = { wall: [], glass: [], solid: [] };
  const foot: { side: number; s0: number; s1: number; o0: number; o1: number }[] = [];
  const wires: THREE.BufferGeometry[] = [];
  const s0c = i0 * STEP, s1c = i1 * STEP;

  const fwd = (i: number, out: THREE.Vector3) => out.set(Math.sin(p.h[i]), 0, Math.cos(p.h[i]));
  const right = (i: number, out: THREE.Vector3) => out.set(-Math.cos(p.h[i]), 0, Math.sin(p.h[i]));
  const ground = (i: number, so: number, out: THREE.Vector3, sink = 0) => {
    p.point(i, so, 0, out);
    out.y = world.groundAt(i, so, chunk) - sink;
    return out;
  };
  const seaSideAt = (i: number) => {
    const seg = p.biomes.coastNear(i * STEP);
    return seg && !Number.isNaN(p.sea[i]) ? seg.seaSide : 0;
  };
  const put = (id: PropId, pos: THREE.Vector3, q: THREE.Quaternion, scale: number, cr = 1, cg = 1, cb = 1) => {
    let e = inst.get(id);
    if (!e) { e = { m: [], c: [] }; inst.set(id, e); }
    _m.compose(_pos.copy(pos).sub(origin), q, _sc.set(scale, scale, scale));
    const el = _m.elements;
    for (let t = 0; t < 16; t++) e.m.push(el[t]);
    e.c.push(cr, cg, cb);
  };
  const blocked = (side: number, s: number, o: number, margin: number) => {
    for (let fi = 0; fi < foot.length; fi++) {
      const ft = foot[fi];
      if (ft.side === side && s > ft.s0 - margin && s < ft.s1 + margin && o > ft.o0 - margin && o < ft.o1 + margin) return true;
    }
    return false;
  };
  const solidAt = (g: THREE.BufferGeometry, color: number, pos: THREE.Vector3, q: THREE.Quaternion) => {
    _m.compose(_pos.copy(pos).sub(origin), q, _sc.set(1, 1, 1));
    parts.solid.push(withColor(g, color, false).applyMatrix4(_m));
  };
  /** Сдвиг правой обочины на ширину полосы съезда. */
  const ex = (i: number, side: number) => (side > 0 ? p.extraAt(i * STEP) : 0);
  const halfAt = (i: number) => p.halfWidthAt(i * STEP);

  // ——— предпроход: освобождаем коридор левого рукава примыкания встречки (3 -> 2+2) от деревьев, домов, стенок и фонарей ———
  if (p.transitions.length) {
    for (let i = i0; i < i1; i += 2) {
      const s = i * STEP;
      const rp = p.leftRampAt(s);
      if (rp.active && rp.width > 0.12) {
        foot.push({
          side: -1,
          s0: s - 6,
          s1: s + 8,
          o0: 0,
          o1: -rp.oOuter + 14,
        });
      }
    }
  }

  // ——— вспомогательный генератор рекламных и социальных баннеров «Водитель, вас ждут дома» ———
  const placeBillboard = (i: number, side: -1 | 1, o: number, mat: THREE.Material, allowBeach = false) => {
    if (blocked(side, i * STEP, o, 4)) return false;
    if (!allowBeach && seaSideAt(i) === side) return false;
    fwd(i, _f); right(i, _r);
    const base = ground(i, side * o, _v1, 0.2);
    if (!Number.isNaN(p.sea[i]) && base.y < p.sea[i] + 0.5) return false;
    const dir = _v2.copy(_f).negate().multiplyScalar(Math.cos(0.42)).addScaledVector(_r, -side * Math.sin(0.42)).normalize();
    const q = quatZ(dir, _q2);
    for (const x of [-2.6, 2.6]) solidAt(new THREE.BoxGeometry(0.3, 5.2, 0.3).translate(x, 2.6, -0.2), 0x6b6f74, base, q);
    solidAt(new THREE.BoxGeometry(8.4, 3.4, 0.25).translate(0, 6.5, -0.15), 0x2a2d31, base, q);
    solidAt(new THREE.BoxGeometry(8.0, 0.12, 0.6).translate(0, 4.75, 0.15), 0x55595e, base, q);
    const ad = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 3.0), mat);
    ad.position.copy(base).sub(origin);
    ad.position.y += 6.5;
    ad.quaternion.copy(q);
    ad.castShadow = true;
    chunk.shadowCasters.push(ad);
    group.add(ad);
    // Резервируем чистый коридор обзора перед щитом, чтобы дома, стены и деревья не перекрывали надпись!
    foot.push({ side, s0: i * STEP - 26, s1: i * STEP + 10, o0: Math.max(0, o - 6.5), o1: o + 6.5 });
    return true;
  };
  let placedSafety = false;
  {
    // Гарантированные социальные баннеры «Водитель, вас ждут дома» на раннем участке (s ≈ 535 м) и далее каждые ~1056 м во всех биомах
    const safetyChunk = k === 5 || (k > 5 && (k - 5) % 11 === 0);
    if (safetyChunk) {
      const variantIdx = k === 5 ? 0 : Math.floor(((k - 5) / 11)) % kit.safetyAds.length;
      for (const frac of [0.58, 0.38, 0.76]) {
        const i = i0 + Math.floor((i1 - i0) * frac);
        const ss = seaSideAt(i);
        const prefSide: -1 | 1 = ss ? (-ss as -1 | 1) : (k % 2 === 0 ? 1 : -1);
        const o = halfAt(i) + 6.4 + ex(i, prefSide);
        if (placeBillboard(i, prefSide, o, kit.safetyAds[variantIdx])
          || placeBillboard(i, -prefSide as -1 | 1, halfAt(i) + 6.4 + ex(i, -prefSide), kit.safetyAds[variantIdx], true)) {
          placedSafety = true;
          break;
        }
      }
    }
    // Дополнительный баннер перед переходом на встречное движение
    if (!placedSafety) {
      for (const tr of p.transitions) {
        const bs = tr.sStart - 190;
        if (bs >= s0c + 8 && bs < s1c - 8) {
          const i = Math.round(bs / STEP);
          const ss = seaSideAt(i);
          const prefSide: -1 | 1 = ss ? (-ss as -1 | 1) : 1;
          placedSafety = placeBillboard(i, prefSide, halfAt(i) + 6.6 + ex(i, prefSide), kit.safetyAds[2])
            || placeBillboard(i, -prefSide as -1 | 1, halfAt(i) + 6.6 + ex(i, -prefSide), kit.safetyAds[2], true);
          break;
        }
      }
    }
  }

  // ——— предпроход: маяки на скалистых мысах (ставятся первыми, чтобы ни один зонтик/вышка не залез в буфер 28 м!) ———
  for (let i = i0; i < i1; i++) {
    const s = i * STEP;
    if (s > 100 && s % 760 === 410) {
      const ss = seaSideAt(i);
      const w = p.weightsAt(i);
      if (ss && w.coast > 0.55 && !Number.isNaN(p.sea[i])) {
        // Живописный мыс с маяком вдали в бухте (масштаб как в Концептах #1 и #3 — не нависает над пляжем!)
        const o = 112 + rnd() * 14;
        p.point(i, ss * o, 0, _tmp);
        _tmp.y = p.sea[i] - 0.75;
        _q2.setFromAxisAngle(UP, p.h[i] + 0.6);
        put('lighthouse', _tmp, _q2, 0.96);
        foot.push({ side: ss, s0: s - 32, s1: s + 32, o0: o - 32, o1: o + 32 });
      }
    }
  }

  // ——— пояс у дороги ———
  for (let i = i0; i < i1; i++) {
    const s = i * STEP;
    const w = p.weightsAt(i);
    const city = w.city, wires_ = w.suburb + w.desert;
    fwd(i, _f); right(i, _r);
    // сигнальные столбики каждые 50 м
    const inLeftRampMerge = p.transitions.length > 0 && p.leftRampAt(s).active && p.leftRampAt(s).joinT > 0.62;
    if (i % 25 === 0) {
      _v1.copy(_f).negate();
      quatZ(_v1, _q);
      for (const side of [-1, 1]) {
        if ((side < 0 && !inLeftRampMerge) || (side > 0 && p.stationFlat(s) < 0.02)) {
          put('delineator', ground(i, side * (halfAt(i) + 1.15 + ex(i, side)), _tmp, 0.05), _q, 1);
        }
      }
    }
    // фонари строго ЗА отбойником (+2.65 м от края дороги — никогда не пересекают отбойник!)
    if (i % 18 === 0 && city > 0.35) {
      const side = i % 36 === 0 ? -1 : 1;
      if (side > 0 || !inLeftRampMerge) {
        _v1.copy(_r).multiplyScalar(-side);          // вынос (локальный +X) — к дороге
        _v2.crossVectors(_v1, UP);
        put('lamp', ground(i, side * (halfAt(i) + 2.55 + ex(i, side)), _tmp, 0.1), quatZ(_v2), 1);
      }
    } else if (i % 36 === 0 && (w.coast > 0.45 || w.suburb > 0.45 || w.forest > 0.55)) {
      const ssLamp = seaSideAt(i);
      const side = ssLamp !== 0 ? -ssLamp : (i % 72 === 0 ? -1 : 1);
      if ((side < 0 && !inLeftRampMerge) || (side > 0 && p.stationFlat(s) < 0.02)) {
        _v1.copy(_r).multiplyScalar(-side);
        _v2.crossVectors(_v1, UP);
        put('lamp', ground(i, side * (halfAt(i) + 2.65 + ex(i, side)), _tmp, 0.1), quatZ(_v2), 1);
      }
    }
    // ЛЭП справа в пригороде и пустыне: опоры через 50 м, провода к следующей
    if (i % 25 === 12 && wires_ > 0.45) {
      const so = halfAt(i) + 8.5 + ex(i, 1);
      const base = ground(i, so, _v1, 0.2);
      put('powerPole', base, quatZ(_f), 1);
      const j = i + 25;
      p.ensure(j * STEP + STEP * 2);
      const wj = p.weightsAt(j);
      if (wj.suburb + wj.desert > 0.45) {
        const baseJ = ground(j, halfAt(j) + 8.5 + ex(j, 1), _v2, 0.2);
        const fj = fwd(j, _v3);
        for (const zo of [-1, 0, 1]) {
          const ax = base.x + _f.x * zo, ay = base.y + 9.62, az = base.z + _f.z * zo;
          const bx = baseJ.x + fj.x * zo, by = baseJ.y + 9.62, bz = baseJ.z + fj.z * zo;
          const pts: THREE.Vector3[] = [];
          for (let t = 0; t <= 10; t++) {
            const u = t / 10;
            pts.push(new THREE.Vector3(
              ax + (bx - ax) * u - origin.x,
              ay + (by - ay) * u - 1.1 * 4 * u * (1 - u) - origin.y,
              az + (bz - az) * u - origin.z,
            ));
          }
          wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.016, 3, false));
        }
      }
    }
    // заборы участков в пригороде
    if (i % 4 === 0 && w.suburb > 0.5 && fbm1(s / 260, 2, p.seed + 3) > -0.05) {
      for (const side of [-1, 1]) {
        if (fbm1(s / 140 + side * 7, 2, p.seed + 4) > 0.15) continue;
        if (p.stationFlat(s) > 0 && side > 0) continue;
        const fenceO = Math.max(12.5, halfAt(i) + 4.0) + ex(i, side);
        if (blocked(side, s, fenceO, 3)) continue;
        put('fence', ground(i, side * fenceO, _tmp, 0.05), quatZ(_f), 1);
        foot.push({ side, s0: s - 1, s1: s + 9, o0: fenceO - 0.5, o1: fenceO + 0.8 });
      }
    }
    // подпорные стенки, пляжные объекты с жёсткой защитой от пересечений
    const ss = seaSideAt(i);
    if (ss && w.coast > 0.55) {
      // 1) каменная подпорная стенка вдоль склона со стороны суши (строго с проверкой blocked — не заезжает на левый рукав и щиты!)
      if (i % 8 === 0 && fbm1(s / 180, 2, p.seed + 31) > -0.08) {
        const landSide = -ss;
        const wallO = halfAt(i) + 6.8 + ex(i, landSide);
        if ((landSide < 0 || p.stationFlat(s) < 0.02) && !blocked(landSide, s, wallO, 4.5)) {
          put('stoneWall', ground(i, landSide * wallO, _tmp, 0.2), quatZ(_f), 1);
          foot.push({ side: landSide, s0: s - 4, s1: s + 4, o0: wallO - 1.2, o1: wallO + 1.2 });
        }
      }
      // 3) вышка спасателей (с проверкой отсутствия перекрытий)
      if (i % 70 === 34 && rnd() < 0.7) {
        const o = 24 + rnd() * 4;
        if (!blocked(ss, s, o, 6)) {
          const g = ground(i, ss * o, _tmp, 0.3);
          if (g.y > p.sea[i] + 0.4) {
            _v1.copy(_r).multiplyScalar(ss);
            put('lifeguard', g, quatZ(_v1), 1);
            foot.push({ side: ss, s0: s - 8, s1: s + 8, o0: o - 7, o1: o + 7 });
          }
        }
      }
      // 4) деревянная пергола (разнесена от вышки и маяка)
      if (i % 100 === 62 && rnd() < 0.65) {
        const o = 19 + rnd() * 3.5;
        if (!blocked(ss, s, o, 6)) {
          const g = ground(i, ss * o, _tmp, 0.12);
          if (g.y > p.sea[i] + 0.45) {
            _v1.copy(_r).multiplyScalar(ss);
            put('pergola', g, quatZ(_v1), 1);
            foot.push({ side: ss, s0: s - 8, s1: s + 8, o0: o - 7, o1: o + 7 });
          }
        }
      }
      // 5) цветные пляжные зонтики (строго не пересекают вышки, перголы и маяк)
      if (i % 28 === 12 && rnd() < 0.7) {
        const baseO = 20 + rnd() * 5.5;
        if (!blocked(ss, s, baseO, 5.5)) {
          const count = 2 + Math.floor(rnd() * 2);
          for (let u = 0; u < count; u++) {
            const uo = baseO + (rnd() - 0.5) * 3.6;
            const us = s + u * 4.5;
            if (blocked(ss, us, uo, 3.5)) continue;
            const g = ground(i + u * 2, ss * uo, _tmp, 0.16);
            if (g.y > p.sea[i] + 0.35) {
              _q2.setFromAxisAngle(UP, rnd() * Math.PI * 2);
              const warmTint = u % 2 === 0 ? 1.0 : 0.94;
              put('umbrella', g, _q2, 0.84 + rnd() * 0.12, warmTint, u % 2 === 0 ? 1.0 : 0.76, u % 2 === 0 ? 1.0 : 0.64);
              foot.push({ side: ss, s0: us - 3, s1: us + 3, o0: uo - 3, o1: uo + 3 });
            }
          }
        }
      }
      // 6) белые парусники далеко в открытом море (не задевают мыс маяка!)
      if (i % 58 === 22 && !Number.isNaN(p.sea[i])) {
        const o = 115 + rnd() * 90;
        if (!blocked(ss, s, o, 14)) {
          p.point(i, ss * o, 0, _tmp);
          _tmp.y = p.sea[i] - 0.06;
          const yaw = p.h[i] + (rnd() - 0.5) * 1.1;
          _q2.setFromAxisAngle(UP, yaw);
          put('sailboat', _tmp, _q2, 0.92 + rnd() * 0.52);
        }
      }
    }
  }

  // ——— знаки ———
  const sign = (s: number, key: string, w: number, h: number, height: number) => {
    const i = Math.round(s / STEP);
    if (i < i0 || i >= i1) return;
    const hHere = halfAt(i);
    fwd(i, _f);
    const base = ground(i, hHere + 2.4 + ex(i, 1), _v1, 0.1);
    _v2.copy(_f).negate();
    const q = quatZ(_v2, _q2);
    solidAt(new THREE.CylinderGeometry(0.05, 0.05, height, 8).translate(0, height / 2, 0), 0x9aa0a6, base, q);
    solidAt(new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.04).translate(0, height + h / 2 - 0.1, 0.03), 0x8a8f94, base, q);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(w, h), kit.sign(key));
    board.position.copy(base).sub(origin).addScaledVector(_f, -0.06);
    board.position.y += height + h / 2 - 0.1;
    board.quaternion.copy(q);
    group.add(board);
    foot.push({ side: 1, s0: s - 3, s1: s + 3, o0: hHere + 1, o1: hHere + 4 });
  };
  /** Стойка со знаками ПДД (5.6, 1.21, 1.20.2, 5.15.3) на правой или левой обочине. */
  const pddSignPost = (s: number, side: -1 | 1, keys: readonly string[]) => {
    const i = Math.round(s / STEP);
    if (i < i0 || i >= i1) return;
    const hHere = halfAt(i);
    fwd(i, _f); right(i, _r);
    const lat = side * (hHere + 2.15 + ex(i, side));
    const base = ground(i, lat, _v1, 0.1);
    _v2.copy(_f).negate();
    const q = quatZ(_v2, _q2);
    const poleH = 2.6 + (keys.length > 1 ? 0.55 : 0);
    solidAt(new THREE.CylinderGeometry(0.055, 0.055, poleH, 8).translate(0, poleH / 2, 0), 0x9aa0a6, base, q);
    const sz = 1.18;
    keys.forEach((key, idx) => {
      const yOff = keys.length > 1 ? 2.15 + (1 - idx) * (sz + 0.12) : 2.35;
      const isTri = key.includes('1.21') || key.includes('1.20.1') || key.includes('1.20.2');
      if (!isTri) {
        solidAt(new THREE.BoxGeometry(sz + 0.04, sz + 0.04, 0.04).translate(0, yOff, 0.03), 0x8a8f94, base, q);
      }
      const board = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), kit.sign(key));
      board.position.copy(base).sub(origin).addScaledVector(_f, -0.06);
      board.position.y += yOff;
      board.quaternion.copy(q);
      group.add(board);
    });
    foot.push({ side, s0: s - 3, s1: s + 3, o0: hHere + 1, o1: hHere + 4 });
  };
  /** Стальной дорожный портал (арка над всей трассой + синий указатель, ферма слита в solid = 0 лишних draw calls). */
  const gantry = (s: number, key: string) => {
    const i = Math.round(s / STEP);
    if (i < i0 || i >= i1) return;
    const hHere = halfAt(i);
    fwd(i, _f); right(i, _r);
    const leftO = -(hHere + 1.9);
    const rightO = hHere + 1.9 + ex(i, 1);
    const span = rightO - leftO;
    const midO = (leftO + rightO) * 0.5;
    const center = p.point(i, midO, 0, _v1);
    const gL = ground(i, leftO, _v2, 0.2);
    const gR = ground(i, rightO, _v3, 0.2);
    const clearY = 6.3;
    const topY = clearY + 0.95;
    const colH_L = Math.max(4, center.y + topY - gL.y);
    const colH_R = Math.max(4, center.y + topY - gR.y);
    _v2.copy(_f).negate();
    const q = quatZ(_v2, _q2);
    const steel = 0x8e98a4;
    const steelDark = 0x67707b;
    // опоры слева и справа (в локальной СК портала: +X = влево по ходу, т.к. +Z = -fwd!)
    solidAt(new THREE.BoxGeometry(0.42, colH_L, 0.42).translate(span * 0.5, topY - colH_L * 0.5, 0), steelDark, center, q);
    solidAt(new THREE.BoxGeometry(0.42, colH_R, 0.42).translate(-span * 0.5, topY - colH_R * 0.5, 0), steelDark, center, q);
    // верхний и нижний пояса фермы
    solidAt(new THREE.BoxGeometry(span + 0.5, 0.22, 0.36).translate(0, clearY, 0), steel, center, q);
    solidAt(new THREE.BoxGeometry(span + 0.5, 0.22, 0.36).translate(0, topY, 0), steel, center, q);
    // вертикальные стойки фермы
    const bays = Math.max(6, Math.round(span / 2.2));
    for (let b = 0; b <= bays; b++) {
      const bx = -span * 0.5 + (b / bays) * span;
      solidAt(new THREE.BoxGeometry(0.12, 0.92, 0.28).translate(bx, clearY + 0.47, 0), steel, center, q);
    }
    // подложка и синий указатель трассы
    const bw = 7.4, bh = 1.85;
    solidAt(new THREE.BoxGeometry(bw + 0.16, bh + 0.16, 0.08).translate(0, clearY + 0.56, 0.2), 0x4b535c, center, q);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), kit.sign(key));
    board.position.copy(center).sub(origin).addScaledVector(_f, -0.26);
    board.position.y += clearY + 0.56;
    board.quaternion.copy(q);
    group.add(board);
    foot.push({ side: -1, s0: s - 3, s1: s + 3, o0: half + 1, o1: half + 3.5 });
    foot.push({ side: 1, s0: s - 3, s1: s + 3, o0: half + 1, o1: half + 4 + ex(i, 1) });
  };
  for (let s = Math.ceil(s0c / 50) * 50; s < s1c; s += 50) {
    const seg = p.biomes.segmentAt(s);
    // въезд в населённый пункт — у начала района (знак ограничения скорости убран под требования бренда ОСАГО)
    if (Math.abs(s - seg.start - 50) < 25 && seg.id !== 'desert' && seg.id !== 'forest') sign(s, `town:${seg.town}`, 2.2, 0.82, 1.8);
    if (s % 3000 === 1600) {
      const next = p.biomes.segmentAt(seg.end + 1);
      sign(s, `dir:${next.town}|${Math.max(1, Math.round((next.start - s) / 1000))} км`, 2.6, 0.95, 1.9);
    }
    // дорожные порталы каждые 450 м (первый на s = 350 — сразу на горизонте при старте; не ставим рядом с порталом перехода полос!)
    if (s >= 350 && (s - 350) % 450 === 0 && !p.transitions.some((tr) => Math.abs(s - (tr.sStart - 75)) < 180)) {
      const next = p.biomes.segmentAt(seg.end + 1);
      const kmLeft = Math.max(1, Math.round((seg.end - s) / 1000));
      const label = seg.id === 'coast' && s < seg.start + 1200 ? seg.town : next.town;
      gantry(s, `gantry:${label}|${kmLeft} км|↑`);
    }
  }

  // ——— знаки ПДД перехода полос (5.6, 1.21, 1.20.2, 5.15.3) + направляющие столбики в конусах ———
  for (const tr of p.transitions) {
    if (tr.sEnd < s0c - 20 || tr.sStart - 160 > s1c) continue;
    if (tr.from === 'oneway3' && tr.to === 'twoway4') {
      // По ПДД: заранее ставится предупреждающий знак 1.21 + портал, а на границе начала встречки — 5.6 + 1.21
      pddSignPost(tr.sStart - 125, 1, ['pdd:1.21']);
      pddSignPost(tr.sStart - 125, -1, ['pdd:1.21']);
      gantry(tr.sStart - 75, 'gantry:ДВУСТОРОННЕЕ ДВИЖЕНИЕ|2+2 · ВСТРЕЧНЫЙ ПОТОК|⇅');
      pddSignPost(tr.sStart - 12, 1, ['pdd:5.6', 'pdd:1.21']);
      // Направляющие столбики вдоль V-клина примыкания слева
      for (let ds = -44; ds <= -18; ds += 8) {
        const sPost = tr.sStart + ds;
        const idx = Math.round(sPost / STEP);
        if (idx < i0 || idx >= i1) continue;
        const rp = p.leftRampAt(sPost);
        if (!rp.active) continue;
        const gapMid = (-halfAt(idx) + rp.oInner) * 0.5;
        if (gapMid < -halfAt(idx) - 0.8) {
          fwd(idx, _f);
          _v1.copy(_f).negate();
          put('delineator', ground(idx, gapMid, _tmp, 0.04), quatZ(_v1, _q), 1.15);
        }
      }
    } else if (tr.to === 'twoway2') {
      // Сужение 2+2 -> 1+1: симметричный знак ГОСТ 1.20.1 заранее и 1.20.1 + 1.21 прямо перед воронкой сужения
      pddSignPost(tr.sStart - 125, 1, ['pdd:1.20.1']);
      pddSignPost(tr.sStart - 125, -1, ['pdd:1.20.1']);
      gantry(tr.sStart - 75, 'gantry:СУЖЕНИЕ ДОРОГИ|1+1 · ОБГОН ПО ВСТРЕЧКЕ|⇅');
      pddSignPost(tr.sStart - 12, 1, ['pdd:1.20.1', 'pdd:1.21']);
      pddSignPost(tr.sStart - 12, -1, ['pdd:1.20.1']);
      // Частые световозвращающие столбики вдоль воронки сужения с обеих сторон
      for (let sPost = tr.sStart + 4; sPost <= tr.sEnd - 4; sPost += 10) {
        const idx = Math.round(sPost / STEP);
        if (idx < i0 || idx >= i1) continue;
        fwd(idx, _f);
        _v1.copy(_f).negate();
        const q = quatZ(_v1, _q);
        for (const side of [-1, 1]) {
          put('delineator', ground(idx, side * (halfAt(idx) + 0.95 + ex(idx, side)), _tmp, 0.04), q, 1.15);
        }
      }
    } else if (tr.to === 'twoway4') {
      // Расширение 1+1 -> 2+2 (Год 5+): знак 5.15.3
      pddSignPost(tr.sStart - 110, 1, ['pdd:5.15.3', 'pdd:1.21']);
      gantry(tr.sStart - 60, 'gantry:РАСШИРЕНИЕ ДОРОГИ|2+2 ПОЛОСЫ|↑');
      pddSignPost(tr.sStart - 14, 1, ['pdd:5.15.3']);
    }
  }

  // ——— автосервис у съезда и знаки перед ним ———
  {
    const e = p.exitNear(s0c, 0) ?? p.exitNear(s1c - 1, 0) ?? p.exitNear(s0c, 800);
    if (e) {
      const title = 'АВТОСЕРВИС';
      sign(e.s0 - 500, `dir:${title}|500 м`, 2.6, 0.95, 1.9);
      gantry(e.s0 - 150, `gantry:${title}|150 м · съезд направо|↘`);
      sign(e.s0 - 30, `dir:${title}|↘`, 2.4, 0.95, 1.9);
      const hExit = p.halfWidthAt(e.sStop);
      foot.push({ side: 1, s0: e.s0, s1: e.sEnd, o0: 0, o1: hExit + EXIT_W + 3.5 });
      if (e.sStop >= s0c && e.sStop < s1c) {
        const i = Math.round(e.sStop / STEP);
        fwd(i, _f); right(i, _r);
        const c = p.point(i, hExit + EXIT_W / 2, 0, _v1);
        _basis.makeBasis(_f, UP, _r);
        _q.setFromRotationMatrix(_basis);
        _m.compose(_pos.copy(c).sub(origin), _q, _sc.set(1, 1, 1));
        {
          repairShop(parts, _m);
          // вывеска над воротами
          const sb = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), kit.sign('service'));
          sb.position.copy(c).sub(origin).addScaledVector(_r, 11.3);
          sb.position.y += 5.35;
          _v2.copy(_r).negate();
          sb.quaternion.copy(quatZ(_v2));
          group.add(sb);
        }
        foot.push({ side: 1, s0: e.sStop - 45, s1: e.sStop + 45, o0: 0, o1: hExit + 40 });
        // стела с вывеской
        const ps = ground(i - 22, hExit + EXIT_W + 4, _v1, 0.1);
        fwd(i - 22, _v3);
        _v2.copy(_v3).negate();
        const q = quatZ(_v2, _q2);
        solidAt(new THREE.BoxGeometry(0.5, 7, 0.5).translate(0, 3.5, 0), 0xdedede, ps, q);
        const board = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), kit.sign('service'));
        board.position.copy(ps).sub(origin).addScaledVector(_v3, -0.27);
        board.position.y += 6.4;
        board.quaternion.copy(q);
        group.add(board);
      }
    }
  }

  // ——— здания рядами ———
  for (const side of [-1, 1]) {
    const rows: { kind: 'tower' | 'house'; o: [number, number]; prob: (w: Record<BiomeId, number>, sea: boolean) => number; hMax: number }[] = [
      { kind: 'tower', o: [26, 34], prob: (w) => w.city * 0.95, hMax: 46 },
      { kind: 'tower', o: [66, 86], prob: (w) => w.city * 0.85, hMax: 85 },
      { kind: 'tower', o: [125, 165], prob: (w) => w.city * 0.7, hMax: 125 },
      { kind: 'house', o: [16, 23], prob: (w, sea) => w.suburb * 0.85 + (sea ? 0 : w.coast * 0.36) + w.desert * 0.05 + w.city * 0.1, hMax: 0 },
      { kind: 'house', o: [42, 58], prob: (w, sea) => w.suburb * 0.55 + (sea ? 0 : w.coast * 0.22), hMax: 0 },
    ];
    for (const row of rows) {
      let s = s0c + rnd() * 6;
      while (true) {
        const tw = row.kind === 'tower';
        const along = tw ? 16 + rnd() * 14 : 8 + rnd() * 5;
        const depth = tw ? 16 + rnd() * 12 : 7 + rnd() * 3;
        if (s + along > s1c) break;
        const sc = s + along / 2;
        const i = Math.round(sc / STEP);
        const sea = seaSideAt(i) === side;
        const w = p.weightsAt(i);
        const setback = row.o[0] + rnd() * (row.o[1] - row.o[0]);
        const o = setback + depth / 2;
        if (rnd() < row.prob(w, sea) && !blocked(side, sc, o, 2)) {
          right(i, _r);
          const c = ground(i, side * o, _v1, tw ? 0.3 : 0.5);
          if (Number.isNaN(p.sea[i]) || c.y > p.sea[i] + 0.8) {
            _v2.copy(_r).multiplyScalar(-side);
            if (tw) {
              _m.compose(_pos.copy(c).sub(origin), quatZ(_v2), _sc.set(1, 1, 1));
              tower(parts, _m, rnd, row.hMax * (0.55 + 0.45 * w.city), along, depth);
            } else if (kit.isEnvProp('villa')) {
              // Скульптурная средиземноморская вилла летом ↔ уютный зимний сруб со светящимися окнами зимой (1 draw call!)
              const vScale = 0.86 + rnd() * 0.28;
              const tint = 0.95 + rnd() * 0.08;
              put('villa', c, quatZ(_v2), vScale, tint, tint, tint);
            } else {
              _m.compose(_pos.copy(c).sub(origin), quatZ(_v2), _sc.set(1, 1, 1));
              house(parts, _m, rnd, along, depth);
            }
            foot.push({ side, s0: s, s1: s + along, o0: setback - 1, o1: setback + depth + 1 });
          }
        }
        s += along + (tw ? 5 + rnd() * 12 : 7 + rnd() * 16);
      }
    }
  }

  // ——— дополнительные рекламные и социальные щиты вдоль трассы ———
  if (!placedSafety) {
    const i = i0 + 8 + Math.floor(rnd() * (i1 - i0 - 16));
    const w = p.weightsAt(i);
    if (rnd() < (w.city + w.suburb + w.desert * 0.6) * 0.45) {
      const side: -1 | 1 = rnd() < 0.5 ? -1 : 1;
      const o = 20 + rnd() * 10;
      const mat = rnd() < 0.35
        ? kit.safetyAds[Math.floor(rnd() * kit.safetyAds.length)]
        : kit.ads[Math.floor(rnd() * kit.ads.length)];
      placeBillboard(i, side, o, mat);
    }
  }

  {
    // Одна подходящая площадка на группу чанков. Посев не зависит от порядка их загрузки.
    const blockSize = 20;
    const block = Math.floor(k / blockSize);
    const holidayRnd = mulberry32(p.seed * 743 + block * 1999 + 77);
    const treeChunk = block * blockSize + 4 + Math.floor(holidayRnd() * 12);
    if (k === treeChunk) {
      const i = Math.floor((i0 + i1) / 2), s = i * STEP;
      const offset = half + 6 + holidayRnd() * 3;
      const preferred = holidayRnd() < 0.5 ? -1 : 1;
      for (const side of [preferred, -preferred]) {
        if (seaSideAt(i) === side || blocked(side, s, offset, 3)) continue;
        const at = ground(i, side * offset, _tmp, 0.15);
        if (!Number.isNaN(p.sea[i]) && at.y < p.sea[i] + 0.35) continue;
        const scale = 0.56 + holidayRnd() * 0.13;
        _q2.setFromAxisAngle(UP, holidayRnd() * Math.PI * 2);
        put('spruce', at, _q2, scale);
        put('festiveLights', at, _q2, scale);
        foot.push({ side, s0: s - 2, s1: s + 2, o0: offset - 2, o1: offset + 2 });
        break;
      }
    }
  }

  // ——— растительность по правилам районов ———
  const len = s1c - s0c;
  for (const side of [-1, 1]) {
    for (const biome of Object.keys(RULES) as BiomeId[]) {
      // быстрый отсев: район вообще присутствует в чанке?
      const wa = p.weightsAt(i0)[biome], wb = p.weightsAt(i1 - 1)[biome], wm = p.weightsAt((i0 + i1) >> 1)[biome];
      if (wa + wb + wm < 0.01) continue;
      for (const rule of RULES[biome]) {
        const n = Math.round((len * (rule.o[1] - rule.o[0]) * rule.d) / 100);
        const isTree = TREES.has(rule.id);
        const isRock = rule.id.startsWith('rock') || rule.id === 'redRock';
        for (let a = 0; a < n; a++) {
          const i = i0 + Math.floor(rnd() * (i1 - i0));
          const o = rule.o[0] + rnd() * (rule.o[1] - rule.o[0]);
          const wgt = p.weightsAt(i)[biome];
          const share = rule.species ? forestShare(rule.species, i * STEP, side * o, p.seed) : 1;
          if (rnd() >= wgt * share) continue;
          const seaHere = seaSideAt(i) === side;
          if (rule.sea === 'beach' && !seaHere) continue;
          if (seaHere && (rule.sea === 'land' || (!rule.sea && o > 12))) continue;
          if (blocked(side, i * STEP, o, isTree ? 1.5 : 0.5)) continue;
          const sc = rule.s[0] + rnd() * (rule.s[1] - rule.s[0]);
          const g = ground(i, side * o, _tmp, isRock ? 0.3 * sc : 0.15);
          if (!Number.isNaN(p.sea[i]) && g.y < p.sea[i] + 0.35) continue;
          const ang = rnd() * Math.PI * 2;
          _v1.set(Math.sin(ang), 0, Math.cos(ang));
          const q = quatZ(_v1);
          const v = 0.85 + rnd() * 0.3;
          _col.setRGB(v * (0.95 + rnd() * 0.1), v * (0.95 + rnd() * 0.1), v * (0.92 + rnd() * 0.1));
          put(rule.id, g, q, sc, _col.r, _col.g, _col.b);
        }
      }
    }
  }

  // ——— редкие звери у отбойника снаружи ———
  {
    const wild = mulberry32((p.seed * 6607 + k * 811 + 13) >>> 0);
    if (wild() < 0.06) {
      const i = i0 + Math.floor(wild() * (i1 - i0));
      const side = wild() < 0.5 ? -1 : 1;
      const kind: PropId = wild() < 0.7 ? 'elk' : 'bear';
      const o = half + 1.4 + wild() * 3.2;
      const s = i * STEP;
      if (seaSideAt(i) !== side && !blocked(side, s, o, 2)) {
        const g = ground(i, side * o, _tmp, 0.04);
        if (Number.isNaN(p.sea[i]) || g.y > p.sea[i] + 0.4) {
          // Боком к дороге: водителю виден силуэт, а не хвост или морда в профиль.
          const facing = right(i, _r).multiplyScalar(-side);
          put(kind, g, quatZ(facing), 0.98 + wild() * 0.14);
        }
      }
    }
  }

  // ——— сборка данных для мирового PropBatch и склейка зданий ———
  const batchData: ChunkPropMap = new Map();
  for (const [id, e] of inst) {
    batchData.set(id, {
      matrices: new Float32Array(e.m),
      colors: new Float32Array(e.c),
      count: e.c.length / 3,
    });
  }
  const addMerged = (list: THREE.BufferGeometry[], mat: THREE.Material, shadow = true) => {
    if (!list.length) return;
    const g = mergeGeometries(list, false);
    for (const item of list) item.dispose();
    if (!g) return;
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    if (shadow) chunk.shadowCasters.push(m);
    group.add(m);
  };
  addMerged(parts.wall, kit.houseMat);
  addMerged(parts.glass, kit.towerMat);
  addMerged(parts.solid, kit.solidMat);
  addMerged(wires, kit.wireMat, false);
  return batchData;
}
