import * as THREE from 'three';
import { mulberry32 } from './noise';
import { ROAD_LAYOUTS, type RoadFrame, type RoadPath } from './road';

export type CoinDenom = 1 | 3 | 5;
export const ROAD_COIN_VALUE = 1;
/** Сколько процентов заряда даёт подобранная батарейка (скорректировано под шаг 160 м, чтобы запас заряда за год остался прежним). */
export const ROAD_BATTERY_AMOUNT = 6;

export type RoadPickupKind = 'coin' | 'battery';
export interface RoadPickup { kind: RoadPickupKind; amount: number; }

// Сбалансированный шаг спавна под номиналы 1 / 3 / 5 (среднее ~160 м → ~23–26 монет/год при 60% сборе, экономика сохранена!).
const MIN_GAP_M = 105;
const GAP_VARIATION_M = 110;
const CHAIN_STEP_M = 20;
const MAX_SLOTS = 3;

interface CoinProto {
  rimGeo: THREE.BufferGeometry;
  rimMat: THREE.Material;
  frontGeo: THREE.BufferGeometry;
  backGeo: THREE.BufferGeometry;
  faceMat: THREE.Material;
  haloGeo?: THREE.BufferGeometry;
  haloMat?: THREE.Material;
  halo2Geo?: THREE.BufferGeometry;
  halo2Mat?: THREE.Material;
}

interface PickupSlot {
  holder: THREE.Group;
  coinVisuals: Record<CoinDenom, THREE.Group>;
  batteryVisual: THREE.Group | null;
  active: boolean;
  kind: RoadPickupKind;
  denom: CoinDenom;
  at: number;
  lane: number;
  baseY: number;
  phase: number;
}

export class RoadCoins {
  readonly group = new THREE.Group();
  private readonly slots: PickupSlot[] = [];
  private readonly random: () => number;
  /** Доля батареек среди подборов; падает с каждым годом заезда. */
  batteryWeight = 0.32;
  private lastWasChain = false;
  private groupStartAt = 0;
  private groupVisDist = 260;
  private readonly frame: RoadFrame;

  constructor(private readonly path: RoadPath, seed: number) {
    this.random = mulberry32(seed * 137 + 37);
    this.frame = path.frame(0);

    // Общие геометрии и материалы для всех 3 слотов цепочки — 0 лишней видеопамяти и аллокаций в кадре.
    const protos: Record<CoinDenom, CoinProto> = {
      1: createCoinProto(1),
      3: createCoinProto(3),
      5: createCoinProto(5),
    };

    for (let i = 0; i < MAX_SLOTS; i++) {
      const holder = new THREE.Group();
      const coinVisuals: Record<CoinDenom, THREE.Group> = {
        1: instantiateCoin(protos[1]),
        3: instantiateCoin(protos[3]),
        5: instantiateCoin(protos[5]),
      };
      holder.add(coinVisuals[1], coinVisuals[3], coinVisuals[5]);
      // Батарейка всегда одиночная — достаточно одного экземпляра в слоте 0.
      const batteryVisual = i === 0 ? batteryMesh() : null;
      if (batteryVisual) holder.add(batteryVisual);
      holder.visible = false;
      this.group.add(holder);
      this.slots.push({
        holder,
        coinVisuals,
        batteryVisual,
        active: false,
        kind: 'coin',
        denom: 1,
        at: 0,
        lane: 0,
        baseY: 0.86,
        phase: i * 0.85,
      });
    }
    this.group.visible = false;
  }

  reset(s: number) {
    this.lastWasChain = false;
    this.scheduleGroup(s);
    this.group.visible = false;
  }

  private pickDenom(): CoinDenom {
    const r = this.random();
    if (r < 0.65) return 1;
    if (r < 0.90) return 3;
    return 5;
  }

  private placeSlot(slot: PickupSlot, kind: RoadPickupKind, denom: CoinDenom, at: number, lane: number) {
    slot.active = true;
    slot.kind = kind;
    slot.denom = denom;
    slot.at = at;
    slot.lane = lane;
    if (slot.batteryVisual) slot.batteryVisual.visible = kind === 'battery';
    slot.coinVisuals[1].visible = kind === 'coin' && denom === 1;
    slot.coinVisuals[3].visible = kind === 'coin' && denom === 3;
    slot.coinVisuals[5].visible = kind === 'coin' && denom === 5;
    const f = this.path.frame(at, this.frame);
    const hoverY = kind === 'coin' && denom === 5 ? 1.02 : kind === 'coin' && denom === 3 ? 0.94 : 0.86;
    slot.holder.position.copy(f.pos).addScaledVector(f.right, lane).addScaledVector(f.up, hoverY);
    slot.baseY = slot.holder.position.y;
    slot.holder.visible = true;
  }

  private hideSlot(slot: PickupSlot) {
    slot.active = false;
    slot.holder.visible = false;
  }

  /** Для визуальных QA-снимков: выстроить все 3 номинала (1, 3, 5) рядом впереди машины. */
  debugPlaceShowcase(s: number, centerLane: number) {
    this.groupStartAt = s;
    this.groupVisDist = 300;
    this.placeSlot(this.slots[0], 'coin', 1, s, centerLane - 1.35);
    this.placeSlot(this.slots[1], 'coin', 3, s, centerLane);
    this.placeSlot(this.slots[2], 'coin', 5, s, centerLane + 1.35);
    this.slots[0].phase = 0;
    this.slots[1].phase = 0;
    this.slots[2].phase = 0;
    for (const slot of this.slots) {
      slot.holder.rotation.set(0, 0, 0);
    }
    this.group.visible = true;
  }

  private scheduleGroup(s: number) {
    // После 3-монетной серии делаем чуть более спокойную паузу, чтобы не раздувать годовую экономику.
    const extraGap = this.lastWasChain ? 50 : 0;
    this.lastWasChain = false;
    const baseAt = s + MIN_GAP_M + extraGap + this.random() * GAP_VARIATION_M;
    const layout = this.path.layoutAt(baseAt);
    const spec = ROAD_LAYOUTS[layout.mode];
    const kind: RoadPickupKind = this.random() < this.batteryWeight ? 'battery' : 'coin';
    const pickLane = (allowOncoming: boolean) => {
      if (allowOncoming && spec.oncomingLanes.length > 0 && this.random() < 0.22) {
        return spec.oncomingLanes[Math.floor(this.random() * spec.oncomingLanes.length)];
      }
      return spec.forwardLanes[Math.floor(this.random() * spec.forwardLanes.length)];
    };
    const lane = pickLane(false);

    this.groupStartAt = baseAt;
    if (kind === 'battery') {
      this.groupVisDist = 260;
      this.placeSlot(this.slots[0], 'battery', 1, baseAt, lane);
      this.hideSlot(this.slots[1]);
      this.hideSlot(this.slots[2]);
      return;
    }

    const denom = this.pickDenom();
    const coinLane = denom === 5 ? pickLane(true) : lane;
    // С вероятностью 25% обычная единичка спавнит СРАЗУ всю цепочку из 3 монет вдоль одной полосы (1-1-1 или 1-1-3)!
    if (denom === 1 && this.random() < 0.25) {
      this.lastWasChain = true;
      const endWithThree = this.random() < 0.45;
      this.groupVisDist = 300;
      this.placeSlot(this.slots[0], 'coin', 1, baseAt, lane);
      this.placeSlot(this.slots[1], 'coin', 1, baseAt + CHAIN_STEP_M, lane);
      this.placeSlot(this.slots[2], 'coin', endWithThree ? 3 : 1, baseAt + CHAIN_STEP_M * 2, lane);
      return;
    }

    this.groupVisDist = denom >= 3 ? 295 : 260;
    this.placeSlot(this.slots[0], 'coin', denom, baseAt, coinLane);
    this.hideSlot(this.slots[1]);
    this.hideSlot(this.slots[2]);
  }

  update(from: number, to: number, d: number, time: number, canCollect: boolean): RoadPickup | null {
    let pickup: RoadPickup | null = null;
    let anyActive = false;

    for (let i = 0; i < MAX_SLOTS; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      const reach = slot.kind === 'coin' && slot.denom >= 3 ? 1.08 : 1.00;
      const collected = canCollect && to > from && to >= slot.at - 1.5 && from <= slot.at + 1.5
        && Math.abs(d - slot.lane) < reach;
      if (collected) {
        pickup = { kind: slot.kind, amount: slot.kind === 'coin' ? slot.denom : ROAD_BATTERY_AMOUNT };
        this.hideSlot(slot);
        continue;
      }
      if (to > slot.at + 10) {
        this.hideSlot(slot);
        continue;
      }
      anyActive = true;
    }

    if (!anyActive) {
      this.scheduleGroup(to);
    }

    // Вся цепочка из 3 монет становится видимой ОДНОВРЕМЕННО, как только её начало входит в дальность обзора.
    const visible = this.groupStartAt - to < this.groupVisDist;
    this.group.visible = visible;
    if (visible) {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const slot = this.slots[i];
        if (!slot.active) continue;
        const spinSpeed = slot.kind === 'coin' && slot.denom === 5 ? 2.8 : 3.4;
        slot.holder.rotation.y = time * spinSpeed + slot.phase;
        slot.holder.position.y = slot.baseY + Math.sin(time * 2.6 + slot.phase) * 0.08;
      }
    }
    return pickup;
  }
}

function makeCoinFaceTexture(denom: CoinDenom): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d')!;
  const styles: Record<CoinDenom, { outer: string; inner: string; rim: string; text: string; shine: string }> = {
    1: { outer: '#c97e2c', inner: '#f3be68', rim: '#8e4f12', text: '#5a2d05', shine: '#ffe9b0' },
    3: { outer: '#0b5aa8', inner: '#62c4ff', rim: '#083264', text: '#08264e', shine: '#d8f2ff' },
    5: { outer: '#d69000', inner: '#ffe047', rim: '#8f5200', text: '#5c2e00', shine: '#fff9cc' },
  };
  const st = styles[denom];

  // Фон диска
  const grad = g.createRadialGradient(S * 0.36, S * 0.32, 16, S * 0.5, S * 0.5, S * 0.5);
  grad.addColorStop(0, st.shine);
  grad.addColorStop(0.42, st.inner);
  grad.addColorStop(1, st.outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Рельефный ободок
  g.strokeStyle = st.rim;
  g.lineWidth = 14;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = st.shine;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(S / 2, S / 2, S * 0.37, 0, Math.PI * 2);
  g.stroke();

  // Чёткая крупная цифра номинала
  g.fillStyle = st.text;
  g.font = '900 132px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(denom), S / 2, S / 2 + 6);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCoinProto(denom: CoinDenom): CoinProto {
  const radius = denom === 5 ? 0.54 : denom === 3 ? 0.44 : 0.35;
  const thick = denom === 5 ? 0.13 : denom === 3 ? 0.11 : 0.095;

  const rimColors: Record<CoinDenom, { color: number; emissive: number; emI: number }> = {
    1: { color: 0xe6a145, emissive: 0x8a4808, emI: 0.45 },
    3: { color: 0x3ba8f7, emissive: 0x0b5eb8, emI: 0.72 },
    5: { color: 0xffd738, emissive: 0xd98a00, emI: 0.95 },
  };
  const rc = rimColors[denom];
  const rimMat = new THREE.MeshStandardMaterial({
    color: rc.color,
    emissive: rc.emissive,
    emissiveIntensity: rc.emI,
    metalness: 0.55,
    roughness: 0.26,
  });
  const faceTex = makeCoinFaceTexture(denom);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    emissiveMap: faceTex,
    emissive: new THREE.Color(denom === 5 ? 0xffd24d : denom === 3 ? 0x62c4ff : 0xc98a38),
    emissiveIntensity: denom === 5 ? 0.62 : denom === 3 ? 0.48 : 0.30,
    metalness: 0.35,
    roughness: 0.28,
  });

  // Открытый цилиндр-обод + два вертикально ориентированных диска (передний и задний):
  // в Three.js торцы CylinderGeometry после rotateX(PI/2) кладут UV набок на 90°, а CircleGeometry держит цифры строго вертикально!
  const rimGeo = new THREE.CylinderGeometry(radius, radius, thick, 24, 1, true).rotateX(Math.PI / 2);
  const frontGeo = new THREE.CircleGeometry(radius, 24).translate(0, 0, thick / 2);
  const backGeo = new THREE.CircleGeometry(radius, 24).rotateY(Math.PI).translate(0, 0, -thick / 2);
  const proto: CoinProto = { rimGeo, rimMat, frontGeo, backGeo, faceMat };

  // Аккуратный световой ореол-кольцо для редких номиналов 3 и 5 (читаются издалека!)
  if (denom >= 3) {
    proto.haloGeo = new THREE.TorusGeometry(radius * 1.24, denom === 5 ? 0.038 : 0.028, 8, 28);
    proto.haloMat = new THREE.MeshBasicMaterial({
      color: denom === 5 ? 0xffe46b : 0x74d1ff,
      transparent: true,
      opacity: denom === 5 ? 0.78 : 0.55,
    });
    if (denom === 5) {
      proto.halo2Geo = new THREE.TorusGeometry(radius * 1.44, 0.022, 8, 28);
      proto.halo2Mat = new THREE.MeshBasicMaterial({ color: 0xfff2a6, transparent: true, opacity: 0.45 });
    }
  }
  return proto;
}

function instantiateCoin(proto: CoinProto): THREE.Group {
  const group = new THREE.Group();
  const rim = new THREE.Mesh(proto.rimGeo, proto.rimMat);
  rim.userData.sharedGeo = true;
  const front = new THREE.Mesh(proto.frontGeo, proto.faceMat);
  front.userData.sharedGeo = true;
  const back = new THREE.Mesh(proto.backGeo, proto.faceMat);
  back.userData.sharedGeo = true;
  group.add(rim, front, back);
  if (proto.haloGeo && proto.haloMat) {
    const halo = new THREE.Mesh(proto.haloGeo, proto.haloMat);
    halo.userData.sharedGeo = true;
    group.add(halo);
  }
  if (proto.halo2Geo && proto.halo2Mat) {
    const halo2 = new THREE.Mesh(proto.halo2Geo, proto.halo2Mat);
    halo2.userData.sharedGeo = true;
    halo2.rotation.y = Math.PI / 2;
    group.add(halo2);
  }
  return group;
}

/** Батарейка: зелёный элемент питания в полупрозрачном шаре. */
function batteryMesh() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.5, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x35d06b, emissive: 0x0b5a2a, emissiveIntensity: 0.6, metalness: 0.35, roughness: 0.32 }),
  );
  const plus = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12),
    new THREE.MeshStandardMaterial({ color: 0x0e6b34, roughness: 0.45, metalness: 0.4 }),
  );
  plus.position.y = 0.29;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.27, 0.09, 0.27),
    new THREE.MeshBasicMaterial({ color: 0xd9ffe7 }),
  );
  stripe.position.y = 0.12;
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 24, 16),
    new THREE.MeshStandardMaterial({
      color: 0xc8ffdd, emissive: 0x2f8f52, emissiveIntensity: 0.1,
      transparent: true, opacity: 0.11, roughness: 0.08, metalness: 0,
      depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  group.add(shell, body, plus, stripe);
  group.scale.set(1.7, 2.0, 1.7);
  return group;
}
