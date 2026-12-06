import * as THREE from 'three';

export interface StylizedLightingUniforms {
  uStyleShadowTint: { value: THREE.Color };
  uStyleSunTint: { value: THREE.Color };
  uStyleStrength: { value: number };
  uStyleSnow: { value: number };
}

/**
 * Единые униформы стилизованного живописного освещения (работают на low, medium и high без пост-проходов).
 * Подкрашивают тени в чистый средиземноморский/альпийский синий и согревают освещённые солнцем грани.
 */
export const stylizedUniforms: StylizedLightingUniforms = {
  uStyleShadowTint: { value: new THREE.Color(0.94, 1.00, 1.14) },
  uStyleSunTint: { value: new THREE.Color(1.06, 1.02, 0.94) },
  uStyleStrength: { value: 0.65 },
  uStyleSnow: { value: 0 },
};

const SUMMER_SHADOW = new THREE.Color(0.94, 1.00, 1.14);
const WINTER_SHADOW = new THREE.Color(0.90, 0.99, 1.18);
const SUMMER_SUN = new THREE.Color(1.07, 1.02, 0.93);
const WINTER_SUN = new THREE.Color(1.03, 1.02, 1.00);

/** Плавно обновляет живописную палитру теней и света по полному состоянию сезона. */
export function updateStylizedSeason(
  snowAmount: number,
  shadowTint?: THREE.Color,
  sunTint?: THREE.Color,
) {
  stylizedUniforms.uStyleSnow.value = snowAmount;
  if (shadowTint && sunTint) {
    stylizedUniforms.uStyleShadowTint.value.copy(shadowTint);
    stylizedUniforms.uStyleSunTint.value.copy(sunTint);
  } else {
    stylizedUniforms.uStyleShadowTint.value.copy(SUMMER_SHADOW).lerp(WINTER_SHADOW, snowAmount);
    stylizedUniforms.uStyleSunTint.value.copy(SUMMER_SUN).lerp(WINTER_SUN, snowAmount);
  }
}

/**
 * Подключает лёгкий живописный тёпло-холодный split-tone (4 ALU-операции, 0 доп. текстур)
 * к любому MeshStandardMaterial / MeshPhysicalMaterial.
 */
export function applyStylizedShading(
  material: THREE.MeshStandardMaterial,
  strength = 1.0,
) {
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}-sty-${strength.toFixed(2)}`;
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    shader.uniforms.uStyleShadowTint = stylizedUniforms.uStyleShadowTint;
    shader.uniforms.uStyleSunTint = stylizedUniforms.uStyleSunTint;
    shader.uniforms.uStyleStrength = stylizedUniforms.uStyleStrength;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uStyleShadowTint;
        uniform vec3 uStyleSunTint;
        uniform float uStyleStrength;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `{
          float styLuma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float stySplit = smoothstep(0.06, 0.52, styLuma);
          vec3 styTint = mix(uStyleShadowTint, uStyleSunTint, stySplit);
          float styAmt = clamp(uStyleStrength * ${strength.toFixed(2)}, 0.0, 1.0);
          gl_FragColor.rgb *= mix(vec3(1.0), styTint, styAmt);
          // Деликатный небесный подъём самых глубоких теней (исключает провал в чёрный и делает картинку светлее на low/medium/high)
          gl_FragColor.rgb += vec3(0.024, 0.034, 0.052) * (1.0 - stySplit) * styAmt;
        }
        #include <dithering_fragment>`,
      );
  };
}
