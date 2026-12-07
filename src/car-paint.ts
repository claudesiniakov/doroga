import * as THREE from 'three';
import type { CarPaintPreset } from './loft';

/**
 * Профили реалистичного двухслойного автомобильного металлика (MeshPhysicalMaterial):
 * широкая металлическая база с микро-флейком (roughness 0.18–0.25, высокий metalness)
 * под стеклянным лаком (clearcoat 0.92–1.0, clearcoatRoughness 0.03–0.05).
 *
 * Важное правило PBR: для чёрного металлика НИКОГДА нельзя использовать near-zero albedo (#090b0f),
 * иначе F0 = mix(0.04, albedo, metalness) обнуляется и кузов проваливается в плоский силуэт.
 * Графитово-чёрный металлик (#4c535e) при metalness 0.85 даёт глубокую чёрную тень (diffuse ~0.013)
 * и выразительные графитово-стальные блики («чёрный металлик, ближе к серому») на гранях и арках.
 */
export type AutomotivePaintFinish = 'hero' | 'auto' | 'suv' | 'commercial';

export const KOMETA_BLACK_METALLIC_HEX = '#505864';
export const KOMETA_WHITE_METALLIC_HEX = '#f0f3f7';

const _tmpColor = new THREE.Color();
const _tmpSrgb = new THREE.Color();

export interface AutomotivePaintParams {
  color: THREE.Color;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
  sheen: number;
  sheenColor: number;
}

/** Вычисляет физически согласованные параметры автометаллика с учётом яркости базы и типа кузова. */
export function resolveAutomotivePaint(
  colorInput: THREE.ColorRepresentation,
  finish: AutomotivePaintFinish = 'auto',
  envIntensity = 1,
): AutomotivePaintParams {
  const color = _tmpColor.set(colorInput).clone();
  const luma = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  // Насыщенность считаем в sRGB, чтобы лёгкий холодный оттенок графита (#4c535e) не искажался гаммой
  _tmpSrgb.copy(color).convertLinearToSRGB();
  const maxS = Math.max(_tmpSrgb.r, _tmpSrgb.g, _tmpSrgb.b);
  const minS = Math.min(_tmpSrgb.r, _tmpSrgb.g, _tmpSrgb.b);
  const satSrgb = maxS > 1e-4 ? (maxS - minS) / maxS : 0;

  // Крашеный алюминий грузового фургона — сдержанный полуглянцевый металлик (не зеркальный куб)
  if (finish === 'commercial') {
    return {
      color,
      metalness: 0.36,
      roughness: 0.30,
      clearcoat: 0.55,
      clearcoatRoughness: 0.10,
      envMapIntensity: envIntensity * 1.25,
      sheen: 0.0,
      sheenColor: 0xffffff,
    };
  }

  // Внедорожник («Кедр 4×4»): практичный, но чётко читаемый заводской металлик
  if (finish === 'suv') {
    return {
      color,
      metalness: 0.68,
      roughness: 0.25,
      clearcoat: 0.92,
      clearcoatRoughness: 0.05,
      envMapIntensity: envIntensity * 1.44,
      sheen: 0.08,
      sheenColor: 0xd2e6ff,
    };
  }

  // Жемчужно-белый металлик: чистый яркий белый даже на теневом борту + чёткий металлический лак
  if (luma > 0.72 && satSrgb < 0.12) {
    return {
      color,
      metalness: finish === 'hero' ? 0.42 : 0.40,
      roughness: 0.185,
      clearcoat: 1.0,
      clearcoatRoughness: 0.030,
      envMapIntensity: envIntensity * (finish === 'hero' ? 1.48 : 1.40),
      sheen: 0.16,
      sheenColor: 0xdceeff,
    };
  }

  // Графитовый / чёрный / серебристый металлик (низкая sRGB-насыщенность)
  if (satSrgb < 0.26) {
    // Защита от провала тёмного металлика в плоскую черноту: минимальная база ~#4a525e
    if (luma < 0.065) {
      color.set('#4a525e');
    }
    const isDark = luma < 0.20;
    return {
      color,
      // 0.78 на тёмном графите сохраняет ~22% диффузного объёма на теневом борту (Home / mobile q=low)
      // и при этом даёт выраженный металлический блик под clearcoat=1.0
      metalness: isDark ? 0.78 : 0.86,
      roughness: isDark ? 0.24 : 0.20,
      clearcoat: 1.0,
      clearcoatRoughness: 0.032,
      envMapIntensity: envIntensity * (isDark ? 1.72 : 1.50),
      sheen: isDark ? 0.16 : 0.06,
      sheenColor: 0xb8c8de,
    };
  }

  // Цветной заводской металлик (глубокий синий, бордо, изумруд, шампань, золотистый, красный)
  return {
    color,
    metalness: 0.75,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.036,
    envMapIntensity: envIntensity * 1.50,
    sheen: 0.08,
    sheenColor: 0xd8ecff,
  };
}

/** Создаёт MeshPhysicalMaterial с откалиброванным двухслойным автометалликом. */
export function createAutomotivePaint(
  color: THREE.ColorRepresentation,
  finish: AutomotivePaintFinish = 'auto',
  envIntensity = 1,
): THREE.MeshPhysicalMaterial {
  const p = resolveAutomotivePaint(color, finish, envIntensity);
  return new THREE.MeshPhysicalMaterial({
    color: p.color,
    metalness: p.metalness,
    roughness: p.roughness,
    clearcoat: p.clearcoat,
    clearcoatRoughness: p.clearcoatRoughness,
    envMapIntensity: p.envMapIntensity,
    sheen: p.sheen,
    sheenColor: new THREE.Color(p.sheenColor),
  });
}

/** Применяет пресет белого (жемчужно-серебристого) или графитово-чёрного металлика к «Комете GT». */
export function applyKometaPaintPreset(
  material: THREE.MeshPhysicalMaterial,
  preset: CarPaintPreset,
  whiteFallback: THREE.ColorRepresentation = KOMETA_WHITE_METALLIC_HEX,
  envIntensity = 1,
): void {
  const isBlack = preset === 'black';
  const p = resolveAutomotivePaint(
    isBlack ? KOMETA_BLACK_METALLIC_HEX : whiteFallback,
    'hero',
    envIntensity,
  );
  material.color.copy(p.color);
  material.metalness = p.metalness;
  material.roughness = p.roughness;
  material.clearcoat = p.clearcoat;
  material.clearcoatRoughness = p.clearcoatRoughness;
  material.envMapIntensity = p.envMapIntensity;
  material.sheen = p.sheen;
  material.sheenColor.setHex(p.sheenColor);
  material.needsUpdate = true;
}
