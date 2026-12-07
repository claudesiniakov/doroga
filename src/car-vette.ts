import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type CarConfig, type CarModel, type CarPaintPreset } from './loft';
import { makePlateTexture } from './textures';
import { applyInsuranceStripes, brandTextures } from './brand/insurance-livery';

/**
 * «Комета GT — Absolut Edition»: среднемоторное купе из GLB (Blender 4.5, public/models/kometa-gt.glb)
 * с глубокими колёсными арками, широкой посадкой колёс, видимым салоном, солнечной панелью,
 * карбоновым диффузором и фирменной ливреей «Абсолют Страхование».
 */
export const VETTE = { R: 0.355, axF: 1.3218, axR: -1.4955, track: 0.806, halfLen: 2.26 };

let solarTex: THREE.CanvasTexture | undefined;
/** Солнечная панель: тёмно-синие фотоэлементы с сеткой и шинами. */
function solarTexture() {
  if (solarTex) return solarTex;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#07142b';
  g.fillRect(0, 0, 512, 512);
  const cols = 6, rows = 8, gap = 6;
  const cw = (512 - gap * (cols + 1)) / cols;
  const ch = (512 - gap * (rows + 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const x = gap + i * (cw + gap), y = gap + j * (ch + gap);
    const grd = g.createLinearGradient(x, y, x + cw, y + ch);
    grd.addColorStop(0, '#2a68c7');
    grd.addColorStop(0.5, '#143c7a');
    grd.addColorStop(1, '#265eb2');
    g.fillStyle = grd;
    g.fillRect(x, y, cw, ch);
    g.strokeStyle = 'rgba(210,235,255,.42)';
    g.lineWidth = 2;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo(x, y + (ch * k) / 4);
      g.lineTo(x + cw, y + (ch * k) / 4);
      g.stroke();
    }
  }
  g.strokeStyle = 'rgba(60,179,231,.45)';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, 509, 509);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return (solarTex = t);
}

let cachedGltf: Promise<GLTF> | undefined;
let resolvedGltf: GLTF | undefined;
const glbReadyCallbacks: (() => void)[] = [];

export function preloadKometaModel(): Promise<GLTF> {
  if (!cachedGltf) {
    const loader = new GLTFLoader();
    cachedGltf = loader.loadAsync('./models/kometa-gt.glb').then((gltf) => {
      resolvedGltf = gltf;
      for (const fn of glbReadyCallbacks.splice(0)) fn();
      return gltf;
    });
  }
  return cachedGltf;
}

export function onKometaModelReady(fn: () => void) {
  if (!cachedGltf) void preloadKometaModel();
  cachedGltf!.then(() => fn()).catch(() => undefined);
}

export function buildVette(cfg: CarConfig & { sponsor?: string }, envIntensity = 1): CarModel {
  const { R } = VETTE;
  const root = new THREE.Group();
  root.name = 'car';
  const body = new THREE.Group();
  body.name = 'BodyGroup';
  root.add(body);

  // Премиальные PBR-материалы кузова и оптики (подключаются к узлам GLB по имени материала)
  const paintBody = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(cfg.color),
    metalness: 0.20,
    roughness: 0.135,
    clearcoat: 1.0,
    clearcoatRoughness: 0.045,
    envMapIntensity: envIntensity * 1.28,
    sheen: 0.18,
    sheenColor: new THREE.Color(0xd8ecff),
  });
  const setStripes = applyInsuranceStripes(paintBody);

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x13161c,
    metalness: 0.18,
    roughness: 0.44,
    clearcoat: 0.40,
    clearcoatRoughness: 0.18,
    envMapIntensity: envIntensity * 0.85,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x0a0c10,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: envIntensity * 0.45,
  });
  const satinMat = new THREE.MeshStandardMaterial({
    color: 0xaab4c2,
    metalness: 0.90,
    roughness: 0.18,
    envMapIntensity: envIntensity * 1.2,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xb8b2a6,
    metalness: 0.94,
    roughness: 0.22,
    envMapIntensity: envIntensity * 1.3,
  });
  const headHousingMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0f17,
    metalness: 0.45,
    roughness: 0.18,
    clearcoat: 0.95,
    clearcoatRoughness: 0.04,
    envMapIntensity: envIntensity * 1.2,
  });
  const headGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1018,
    roughness: 0.02,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    envMapIntensity: envIntensity * 1.45,
  });
  const tailSmokeGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x160204,
    roughness: 0.015,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.01,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    envMapIntensity: envIntensity * 1.65,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x03060a,
    roughness: 0.02,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    transparent: true,
    opacity: 0.90,
    envMapIntensity: envIntensity * 1.45,
  });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.82, metalness: 0.0 });
  const absolutSkyMat = new THREE.MeshPhysicalMaterial({
    color: 0x3cb3e7,
    metalness: 0.35,
    roughness: 0.20,
    clearcoat: 0.9,
    clearcoatRoughness: 0.06,
    envMapIntensity: envIntensity * 1.1,
  });
  const absolutNavyMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d4382,
    metalness: 0.38,
    roughness: 0.22,
    clearcoat: 0.9,
    clearcoatRoughness: 0.06,
    envMapIntensity: envIntensity * 1.1,
  });
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0x2084df,
    metalness: 0.32,
    roughness: 0.25,
    clearcoat: 0.9,
    envMapIntensity: envIntensity,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x131416, roughness: 0.88, metalness: 0.0 });
  const rimDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e2229, metalness: 0.75, roughness: 0.28, envMapIntensity: envIntensity });
  const rimAlloyMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe8, metalness: 0.88, roughness: 0.17, envMapIntensity: envIntensity * 1.25 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x7a7e85, metalness: 0.92, roughness: 0.36, envMapIntensity: envIntensity });
  const solarMat = new THREE.MeshPhysicalMaterial({
    map: solarTexture(),
    roughness: 0.24,
    metalness: 0.25,
    clearcoat: 0.85,
    clearcoatRoughness: 0.06,
    envMapIntensity: envIntensity * 0.85,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe8f3ff,
    emissiveIntensity: 2.3,
    roughness: 0.16,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x7a0002,
    emissive: 0xd40004,
    emissiveIntensity: 1.35,
    roughness: 0.15,
  });
  const brakeLedMat = new THREE.MeshStandardMaterial({
    color: 0x1c0002,
    emissive: 0xe60004,
    emissiveIntensity: 0.0,
    roughness: 0.14,
  });
  const blinkLMat = new THREE.MeshStandardMaterial({
    color: 0x2b1600,
    emissive: 0xffaa00,
    emissiveIntensity: 0,
    roughness: 0.20,
  });
  const blinkRMat = new THREE.MeshStandardMaterial({
    color: 0x2b1600,
    emissive: 0xffaa00,
    emissiveIntensity: 0,
    roughness: 0.20,
  });
  const reverseMat = new THREE.MeshStandardMaterial({
    color: 0xdde4ee,
    roughness: 0.16,
    metalness: 0.15,
    envMapIntensity: envIntensity,
  });

  const materialMap: Record<string, THREE.Material> = {
    PaintBody: paintBody,
    CarbonAero: carbonMat,
    DarkTrim: darkMat,
    HeadlightHousing: headHousingMat,
    HeadlightGlass: headGlassMat,
    TailSmokeGlass: tailSmokeGlassMat,
    SatinMetal: satinMat,
    TitaniumExhaust: titaniumMat,
    CabinGlass: glassMat,
    InteriorSeat: seatMat,
    AbsolutSky: absolutSkyMat,
    AbsolutNavy: absolutNavyMat,
    BrakeCaliper: caliperMat,
    TireRubber: tireMat,
    RimDark: rimDarkMat,
    RimAlloy: rimAlloyMat,
    BrakeDisc: discMat,
    SolarDeck: solarMat,
    HeadlightLED: headMat,
    TaillightLED: tailMat,
    BrakeLED: brakeLedMat,
    BlinkerL: blinkLMat,
    BlinkerR: blinkRMat,
    ReverseLamp: reverseMat,
  };

  // 4 поворотных/вращающихся узла колёс (точные центры с расширенной спортивной посадкой)
  const wheelDefs: { name: string; front: boolean; side: number; z: number; track: number; r: number }[] = [
    { name: 'FL', front: true, side: 1, z: 1.3218, track: 0.8127, r: 0.3379 },
    { name: 'FR', front: true, side: -1, z: 1.3218, track: 0.8123, r: 0.3379 },
    { name: 'RL', front: false, side: 1, z: -1.4955, track: 0.8557, r: 0.3761 },
    { name: 'RR', front: false, side: -1, z: -1.4955, track: 0.8560, r: 0.3761 },
  ];
  const wheels: CarModel['wheels'] = [];
  const wheelByName = new Map<string, { steer: THREE.Group; spin: THREE.Group }>();
  for (const wd of wheelDefs) {
    const steer = new THREE.Group();
    steer.name = `WheelSteer_${wd.name}`;
    steer.position.set(wd.side * wd.track, wd.r, wd.z);
    const spin = new THREE.Group();
    spin.name = `WheelSpin_${wd.name}`;
    steer.add(spin);
    root.add(steer);
    wheels.push({ spin, steer, front: wd.front });
    wheelByName.set(wd.name, { steer, spin });
  }

  // Номерной знак поднят в чистую среднюю зону кормы (над карбоновым диффузором и двойным выхлопом!)
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.41, 0.095),
    new THREE.MeshStandardMaterial({ map: makePlateTexture(cfg.plate), roughness: 0.34, metalness: 0.15 }),
  );
  plateMesh.position.set(0, 0.695, -2.313);
  plateMesh.rotation.set(0.07, Math.PI, 0);
  body.add(plateMesh);

  // Логотипы «Абсолют Страхование» (видны при активной страховке)
  const logos = new THREE.Group();
  logos.visible = false;
  body.add(logos);
  const brand = brandTextures();
  const letterMat = new THREE.MeshStandardMaterial({
    map: brand.mark, transparent: true, roughness: 0.25, metalness: 0.1,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), letterMat);
    p.position.set(side * 0.946, 0.59, 0.24);
    p.rotation.y = side * Math.PI / 2;
    logos.add(p);
  }
  // Задний логотип «a. Абсолют Страхование» (показывается при активной страховке ОСАГО/КАСКО) — увеличен до 0.68 м для уверенной читаемости
  const rearBadgeMat = new THREE.MeshStandardMaterial({
    map: brand.word, transparent: true, roughness: 0.52, metalness: 0.0,
    polygonOffset: true, polygonOffsetFactor: -4,
  });
  const rearBadge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.68 * (460 / 2048)),
    rearBadgeMat,
  );
  rearBadge.position.set(0, 1.052, -2.142);
  rearBadge.rotation.set(0.16, Math.PI, 0);
  logos.add(rearBadge);

  // Плотная, реалистичная контактная тень под днищем и колёсами (убирает эффект «парения»)
  {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 512;
    const g = cv.getContext('2d')!;
    // Широкий мягкий ореол под кузовом
    g.save();
    g.scale(1, 2);
    const outer = g.createRadialGradient(128, 128, 30, 128, 128, 124);
    outer.addColorStop(0, 'rgba(5,8,14,0.88)');
    outer.addColorStop(0.55, 'rgba(5,8,14,0.62)');
    outer.addColorStop(0.82, 'rgba(5,8,14,0.22)');
    outer.addColorStop(1, 'rgba(5,8,14,0)');
    g.fillStyle = outer;
    g.fillRect(0, 0, 256, 256);
    g.restore();
    // Чёткие тёмные пятна контакта прямо под 4 шинами
    for (const [wx, wy] of [[52, 118], [204, 118], [48, 398], [208, 398]]) {
      const wg = g.createRadialGradient(wx, wy, 4, wx, wy, 36);
      wg.addColorStop(0, 'rgba(0,0,0,0.92)');
      wg.addColorStop(0.6, 'rgba(0,0,0,0.45)');
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = wg;
      g.fillRect(wx - 40, wy - 40, 80, 80);
    }
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(2.45, 5.15),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(cv),
        transparent: true,
        depthWrite: false,
        opacity: 0.92,
      }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.015;
    blob.renderOrder = 1;
    root.add(blob);
  }

  // Асинхронное монтирование GLB-сцены (предзагружается до первого кадра через preloadKometaModel)
  let liveryOn = false;
  let splitterAccentObj: THREE.Object3D | null = null;
  const mountGlb = (gltf: GLTF) => {
    const clone = gltf.scene.clone(true);
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const remap = (m: THREE.Material) => {
        const key = m.name.replace(/\.\d+$/, '');
        return materialMap[key] ?? m;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(remap) : remap(mesh.material);
      const isGlassOrEmissive = /Glass|Headlight|Taillight|TailOuterLens|Brake|Blink|Reverse|Interior/i.test(mesh.name);
      mesh.castShadow = !isGlassOrEmissive;
      mesh.receiveShadow = /Body|Hood|Bumper|Spoiler|Trunkdoor/i.test(mesh.name) && !/Glass/i.test(mesh.name);
      if (mesh.name.startsWith('FrontSplitterAccent')) {
        splitterAccentObj = mesh;
        mesh.visible = liveryOn;
      }
    });

    const bodyGroup = clone.getObjectByName('BodyGroup');
    if (bodyGroup) {
      while (bodyGroup.children.length) body.add(bodyGroup.children[0]);
    }
    for (const wd of wheelDefs) {
      const target = wheelByName.get(wd.name);
      const srcSteer = clone.getObjectByName(`WheelSteer_${wd.name}`);
      const srcSpin = clone.getObjectByName(`WheelSpin_${wd.name}`);
      if (target && srcSteer) {
        for (const ch of [...srcSteer.children]) {
          if (ch === srcSpin) continue;
          target.steer.add(ch);
        }
      }
      if (target && srcSpin) {
        while (srcSpin.children.length) target.spin.add(srcSpin.children[0]);
      }
    }
  };

  if (resolvedGltf) mountGlb(resolvedGltf);
  else void preloadKometaModel().then(mountGlb).catch((err) => console.error('kometa-gt.glb load error:', err));

  return {
    root,
    body,
    wheels,
    paint: paintBody,
    tailMat,
    headMat,
    length: 4.48,
    width: 2.00,
    wheelR: R,
    setBrake(on: number) {
      // Чистый глубокий рубиновый красный (G=0, умеренная яркость под ACES без ухода в оранжевый!): 3x площадь при торможении!
      tailMat.color.setHex(on > 0.15 ? 0xd40004 : 0x720002);
      tailMat.emissiveIntensity = 1.2 + on * 1.6;
      brakeLedMat.color.setHex(on > 0.15 ? 0xd80004 : 0x1c0002);
      brakeLedMat.emissiveIntensity = on * 3.1;
    },
    setHeadlights(on: number) { headMat.emissiveIntensity = 2.4 + on * 2.4; },
    setBlinker(mode: -1 | 0 | 1 | 2, on: boolean) {
      const leftOn = on && (mode === -1 || mode === 2);
      const rightOn = on && (mode === 1 || mode === 2);
      blinkLMat.color.setHex(leftOn ? 0xffd000 : 0x2b1600);
      blinkLMat.emissiveIntensity = leftOn ? 6.4 : 0;
      blinkRMat.color.setHex(rightOn ? 0xffd000 : 0x2b1600);
      blinkRMat.emissiveIntensity = rightOn ? 6.4 : 0;
    },
    setLivery(on: boolean) {
      liveryOn = on;
      setStripes(on);
      logos.visible = on;
      if (splitterAccentObj) splitterAccentObj.visible = on;
    },
    setPaintColor(preset: CarPaintPreset) {
      const isBlack = preset === 'black';
      if (isBlack) {
        paintBody.color.set('#090b0f');
        paintBody.metalness = 0.42;
        paintBody.roughness = 0.14;
        paintBody.clearcoat = 1.0;
        paintBody.clearcoatRoughness = 0.035;
        paintBody.envMapIntensity = envIntensity * 1.48;
        paintBody.sheen = 0.12;
        paintBody.sheenColor.set(0x88a4c4);
      } else {
        paintBody.color.set(cfg.color);
        paintBody.metalness = 0.20;
        paintBody.roughness = 0.135;
        paintBody.clearcoat = 1.0;
        paintBody.clearcoatRoughness = 0.045;
        paintBody.envMapIntensity = envIntensity * 1.28;
        paintBody.sheen = 0.18;
        paintBody.sheenColor.set(0xd8ecff);
      }
      setStripes.setDark(isBlack);
      rearBadgeMat.map = isBlack ? brand.wordLight : brand.word;
      rearBadgeMat.needsUpdate = true;
      paintBody.needsUpdate = true;
    },
    setEmergencyBrake(on: boolean, flashOn = true) {
      if (!on) return;
      const pulse = flashOn ? 1.0 : 0.35;
      tailMat.color.setHex(0xe60006);
      tailMat.emissiveIntensity = 1.8 + pulse * 2.8;
      brakeLedMat.color.setHex(0xff0008);
      brakeLedMat.emissiveIntensity = 1.6 + pulse * 4.4;
    },
  };
}
