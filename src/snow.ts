import type * as THREE from 'three';
import { ROAD } from './textures';

const snowNoise = /* glsl */ `
  float snowHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float snowNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x),
      mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

const roadSnow = /* glsl */ `
  float lateral = (vMapUv.x * 2.0 - 1.0) * ${ROAD.half.toFixed(2)};
  float laneCenter = clamp(floor(lateral / ${ROAD.laneWidth.toFixed(1)} + 0.5), -1.0, 1.0)
    * ${ROAD.laneWidth.toFixed(1)};
  float wheelTrack = abs(abs(lateral - laneCenter) - 0.82);
  float cleared = 1.0 - smoothstep(0.16, 0.48, wheelTrack + (grain - 0.5) * 0.14);
  float shoulder = smoothstep(4.9, 6.05, abs(lateral));
  // В оттепель и первый снег (snowEnabled < 0.85) колеи оттаивают первыми, а снег держится по обочинам и межполосью
  float thawTrack = mix(smoothstep(0.32, 0.92, snowEnabled), snowEnabled, shoulder);
  float roadPatch = smoothstep(1.0 - snowEnabled * 1.24, 1.0 - snowEnabled * 1.24 + 0.24, drift * 0.65 + shoulder * 0.42 + (grain - 0.5) * 0.14);
  float fullWinter = smoothstep(0.82, 0.98, snowEnabled);
  float cover = mix(0.84 + drift * 0.14, 0.12 + drift * 0.14, cleared * (1.0 - shoulder));
  cover = mix(cover, 0.995, shoulder);
  float finalRoadSnow = mix(thawTrack * roadPatch * mix(0.55, 0.98, shoulder), snowEnabled * cover, fullWinter);
  // Снег оставляет читаемыми светлые линии и мокрый блеск раскатанных колей.
  float marking = smoothstep(0.14, 0.42, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, clamp(finalRoadSnow, 0.0, 1.0) * (1.0 - marking * 0.65));
  float wetTrack = cleared * (1.0 - shoulder);
`;

export function addSnowCover(
  road: THREE.MeshStandardMaterial[],
  gravel: THREE.MeshStandardMaterial,
  ground: THREE.MeshStandardMaterial,
) {
  const enabled = { value: 0 };
  const wetness = { value: 0 };
  const apply = (material: THREE.MeshStandardMaterial, surface: 'road' | 'ground' | 'gravel') => {
    const baseCompile = material.onBeforeCompile;
    const baseKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${baseKey}-snow-thaw-v2-${surface}`;
    material.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(material, shader, renderer);
      shader.uniforms.snowEnabled = enabled;
      shader.uniforms.uSurfaceWet = wetness;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 snowPosition;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nsnowPosition = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float snowEnabled;\nuniform float uSurfaceWet;\nvarying vec2 snowPosition;\n${snowNoise}`)
        .replace('#include <roughnessmap_fragment>', /* glsl */ `
          float wetTrack = 0.0;
          float snowMaskOut = 0.0;
          if (snowEnabled > 0.004) {
            float drift = snowNoise(snowPosition * 0.28);
            float grain = snowNoise(snowPosition * 6.5);
            float sparkle = smoothstep(0.93, 0.995, snowHash(floor(snowPosition * 28.0)));
            vec3 snowColor = vec3(0.86, 0.91, 0.97) * (0.90 + drift * 0.12 + grain * 0.05) + vec3(0.18, 0.20, 0.24) * sparkle;
            ${surface === 'road' ? `${roadSnow}\nsnowMaskOut = clamp(finalRoadSnow, 0.0, 1.0);` : `
              // Крупные естественные проталины весной (март) и первый неровный снег в ноябре;
              // при snowEnabled = 1.0 даёт 100% сплошной зимний покров (эталон зимы).
              float macroPatch = snowNoise(snowPosition * 0.048) * 0.62 + drift * 0.38;
              float thawEdge = 1.0 - snowEnabled * 1.18;
              float patchMask = smoothstep(thawEdge, thawEdge + 0.22, macroPatch + (grain - 0.5) * 0.12);
              float fullCover = smoothstep(0.84, 0.98, snowEnabled);
              float exposed = smoothstep(0.28, 0.64, drift + (grain - 0.5) * 0.18);
              snowMaskOut = mix(patchMask * (0.84 + exposed * 0.14), snowEnabled * (0.86 + exposed * 0.13), fullCover);
              diffuseColor.rgb = mix(diffuseColor.rgb, snowColor, clamp(snowMaskOut, 0.0, 1.0));
            `}
          }
          // Лёгкое потемнение влажного асфальта и грунта в оттепель и позднюю осень (там, где нет снега)
          if (uSurfaceWet > 0.004) {
            float dryHere = 1.0 - clamp(snowMaskOut, 0.0, 1.0);
            diffuseColor.rgb *= mix(1.0, ${surface === 'road' ? '0.82' : '0.88'}, uSurfaceWet * dryHere);
          }
          #include <roughnessmap_fragment>
          if (snowEnabled > 0.004) {
            roughnessFactor = mix(roughnessFactor, mix(0.88, 0.42, wetTrack), 0.78 * snowMaskOut);
          }
          if (uSurfaceWet > 0.004) {
            float dryHere = 1.0 - clamp(snowMaskOut, 0.0, 1.0);
            roughnessFactor = mix(roughnessFactor, ${surface === 'road' ? '0.34' : '0.68'}, uSurfaceWet * dryHere * ${surface === 'road' ? '0.65' : '0.35'});
          }
        `);
    };
  };
  for (const material of road) apply(material, 'road');
  apply(gravel, 'gravel');
  apply(ground, 'ground');

  const materials = [...road, gravel, ground].map((material) => ({ material, normalScale: material.normalScale.clone() }));
  return (amount: number, wet = 0) => {
    enabled.value = amount;
    wetness.value = wet;
    for (const { material, normalScale } of materials) {
      material.normalScale.copy(normalScale).multiplyScalar(1 - 0.56 * amount);
    }
  };
}
