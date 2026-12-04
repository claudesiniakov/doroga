import * as THREE from 'three';
import {
  ROAD,
  type DriveTextureBuffers,
  buildRoadBuffers,
  buildGroundBuffers,
  buildGravelBuffers,
  buildSandBuffers,
  buildWaterNormalBuffer,
  buildAllDriveTextureBuffers,
} from './texture-gen';

export { ROAD, type DriveTextureBuffers, buildAllDriveTextureBuffers };

export interface RoadTextures {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  grimeMap: THREE.Texture;
}

export interface DriveTextures {
  road: RoadTextures;
  ground: { map: THREE.Texture; normalMap: THREE.Texture };
  gravel: { map: THREE.Texture; normalMap: THREE.Texture };
  sand: { map: THREE.Texture; normalMap: THREE.Texture };
  waterNormal: THREE.Texture;
}

function dataTex(data: Uint8Array, w: number, h: number, srgb: boolean, repeat = true): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Полотно на всю ширину и один период разметки. */
export function makeRoadTextures(size = 1024, seed = 7): RoadTextures {
  const b = buildRoadBuffers(size, seed);
  return {
    map: dataTex(b.albedo, b.size, b.size, true, false),
    normalMap: dataTex(b.normal, b.size, b.size, false, false),
    roughnessMap: dataTex(b.rough, b.size, b.size, false, false),
    grimeMap: dataTex(b.grime, b.grimeW, b.grimeH, false, false),
  };
}

/** Бесшовная текстура травы/земли (цвет + нормаль). */
export function makeGroundTextures(size = 512) {
  const b = buildGroundBuffers(size);
  return { map: dataTex(b.albedo, b.size, b.size, true), normalMap: dataTex(b.normal, b.size, b.size, false) };
}

/** Щебёночная полоса за асфальтом. */
export function makeGravelTextures(size = 256, seed = 5) {
  const b = buildGravelBuffers(size, seed);
  return { map: dataTex(b.albedo, b.size, b.size, true), normalMap: dataTex(b.normal, b.size, b.size, false) };
}

/** Текстура номерного знака (оригинальный формат, не реальный). */
export function makePlateTexture(text: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 112;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f0';
  g.fillRect(0, 0, 512, 112);
  g.strokeStyle = '#111';
  g.lineWidth = 6;
  g.strokeRect(5, 5, 502, 102);
  g.fillStyle = '#121212';
  g.font = 'bold 76px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Песок: мелкая рябь от ветра + зерно (бесшовно). */
export function makeSandTextures(size = 512) {
  const b = buildSandBuffers(size);
  return { map: dataTex(b.albedo, b.size, b.size, true), normalMap: dataTex(b.normal, b.size, b.size, false) };
}

/** Нормали ряби на воде (бесшовно). */
export function makeWaterNormal(size = 512) {
  const b = buildWaterNormalBuffer(size);
  return dataTex(b.normal, b.size, b.size, false);
}

/** Преобразование сырых буферов (из воркера или синхронного расчёта) в THREE.DataTexture. */
export function driveTexturesFromBuffers(b: DriveTextureBuffers): DriveTextures {
  return {
    road: {
      map: dataTex(b.road.albedo, b.road.size, b.road.size, true, false),
      normalMap: dataTex(b.road.normal, b.road.size, b.road.size, false, false),
      roughnessMap: dataTex(b.road.rough, b.road.size, b.road.size, false, false),
      grimeMap: dataTex(b.road.grime, b.road.grimeW, b.road.grimeH, false, false),
    },
    ground: {
      map: dataTex(b.ground.albedo, b.ground.size, b.ground.size, true),
      normalMap: dataTex(b.ground.normal, b.ground.size, b.ground.size, false),
    },
    gravel: {
      map: dataTex(b.gravel.albedo, b.gravel.size, b.gravel.size, true),
      normalMap: dataTex(b.gravel.normal, b.gravel.size, b.gravel.size, false),
    },
    sand: {
      map: dataTex(b.sand.albedo, b.sand.size, b.sand.size, true),
      normalMap: dataTex(b.sand.normal, b.sand.size, b.sand.size, false),
    },
    waterNormal: dataTex(b.water.normal, b.water.size, b.water.size, false),
  };
}

/** Асинхронная генерация процедурных текстур в Web Worker (с синхронным фолбэком). */
export function generateDriveTexturesAsync(textureSize: number, useWorker = true): Promise<DriveTextures> {
  if (!useWorker || typeof Worker === 'undefined') {
    return Promise.resolve(driveTexturesFromBuffers(buildAllDriveTextureBuffers(textureSize)));
  }
  return new Promise<DriveTextures>((resolve) => {
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      resolve(driveTexturesFromBuffers(buildAllDriveTextureBuffers(textureSize)));
    };
    try {
      const worker = new Worker(new URL('./texture-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<DriveTextureBuffers>) => {
        if (settled) return;
        settled = true;
        worker.terminate();
        resolve(driveTexturesFromBuffers(event.data));
      };
      worker.onerror = () => {
        worker.terminate();
        fallback();
      };
      worker.postMessage({ textureSize });
    } catch {
      fallback();
    }
  });
}
