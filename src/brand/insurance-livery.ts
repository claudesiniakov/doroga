import * as THREE from 'three';
import absolutLogo from './absolut-logo.svg?raw';

/**
 * Логотип страховщика (векторный, с сайта): знак «a.» — на двери, название в две строки — на корме.
 * В исходнике viewBox 0 0 279 61: знак занимает x 0…80, название — x 92…279.
 */
let textures: { mark: THREE.CanvasTexture; word: THREE.CanvasTexture; wordLight: THREE.CanvasTexture } | undefined;
let loaded = false;
const readyCallbacks: (() => void)[] = [];

/** Вызывает обработчик, когда векторный логотип отрисован в текстуры. */
export function onBrandTexturesReady(fn: () => void) {
  if (loaded) fn();
  else readyCallbacks.push(fn);
}

export function brandTextures() {
  if (textures) return textures;
  const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const markC = mk(1024, 1024), wordC = mk(2048, 460), wordLightC = mk(2048, 460);
  const mark = new THREE.CanvasTexture(markC), word = new THREE.CanvasTexture(wordC), wordLight = new THREE.CanvasTexture(wordLightC);
  for (const t of [mark, word, wordLight]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; }
  const img = new Image();
  img.onload = () => {
    const k = img.naturalWidth / 279;             // пикселей на единицу viewBox
    // дверь: знак «a.» в белом круге с тёмно-синим ободком (цвет логотипа)
    const g = markC.getContext('2d')!;
    g.beginPath(); g.arc(512, 512, 496, 0, Math.PI * 2); g.fillStyle = '#1D4382'; g.fill();
    g.beginPath(); g.arc(512, 512, 470, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
    const mw = 80 * k, mh = 61 * k, s = 600 / Math.max(mw, mh);
    g.drawImage(img, 0, 0, mw, mh, 512 - (mw * s) / 2, 512 - (mh * s) / 2, mw * s, mh * s);
    mark.needsUpdate = true;
    // корма: логотип целиком — знак «a.» + «Абсолют / Страхование», повышенный контраст подписи «Страхование» для chase-камеры
    const w = wordC.getContext('2d')!;
    const sw = 279 * k, sh = 61 * k, s2 = Math.min(1980 / sw, 440 / sh);
    const dx = 1024 - (sw * s2) / 2, dy = 230 - (sh * s2) / 2;
    w.drawImage(img, 0, 0, sw, sh, dx, dy, sw * s2, sh * s2);
    // Уплотняем нижнюю строку «Страхование» (x > 92, y > 30 в viewBox), чтобы уверенно читалась сзади в движении
    const darkImg = new Image();
    darkImg.onload = () => {
      w.clearRect(0, 0, wordC.width, wordC.height);
      w.drawImage(darkImg, 0, 0, sw, sh, dx, dy, sw * s2, sh * s2);
      word.needsUpdate = true;
    };
    const rearSvg = absolutLogo.replace(/id="Fill-(?:9|11|13|15|17|19|21|23|25|27|29)" fill="#3CB3E7"/g, (m) =>
      m.replace('#3CB3E7', '#006EBA') + ' stroke="#006EBA" stroke-width="0.9"'
    );
    darkImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(rearSvg);
    // Светлая версия логотипа для чёрного кузова (белый «Абсолют» + ярко-небесный «Страхование»)
    const wl = wordLightC.getContext('2d')!;
    const lightImg = new Image();
    lightImg.onload = () => {
      wl.clearRect(0, 0, wordLightC.width, wordLightC.height);
      wl.drawImage(lightImg, 0, 0, sw, sh, dx, dy, sw * s2, sh * s2);
      wordLight.needsUpdate = true;
    };
    const lightRearSvg = absolutLogo
      .replace(/fill="#1D4382"/gi, 'fill="#FFFFFF"')
      .replace(/fill="#3CB3E7"/gi, 'fill="#52C5FF" stroke="#52C5FF" stroke-width="0.6"');
    lightImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(lightRearSvg);
    word.needsUpdate = true;
    loaded = true;
    for (const fn of readyCallbacks.splice(0)) fn();
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(absolutLogo);
  return textures = { mark, word, wordLight };
}

/** Полосы ливреи в координатах кузова (+X — левый борт, +Y — вверх, +Z — вперёд). */
const LIVERY_GLSL = /* glsl */`
vec3 liveryColor(vec3 p, vec3 n, vec3 base, float darkPaint) {
  vec3 navy = mix(vec3(0.010, 0.042, 0.23), vec3(0.84, 0.89, 0.96), darkPaint);
  vec3 sky  = mix(vec3(0.032, 0.42, 0.88), vec3(0.12, 0.60, 0.98), darkPaint);
  const vec3 red  = vec3(0.84, 0.025, 0.032);
  float aa = 0.006;
  vec3 c = base;
  // продольные полосы сверху: непрерывная насыщенная полоса по всему покатому капоту до самой передней кромки, крыше и корме
  float wTop = smoothstep(0.05, 0.18, n.y) * (1.0 - smoothstep(2.14, 2.24, p.z)) * smoothstep(-2.04, -1.92, p.z);
  float ax = abs(p.x);
  vec3 t = base;
  t = mix(t, red,  1.0 - smoothstep(0.205, 0.205 + aa, ax));
  t = mix(t, base, 1.0 - smoothstep(0.185, 0.185 + aa, ax));
  t = mix(t, sky,  1.0 - smoothstep(0.175, 0.175 + aa, ax));
  t = mix(t, base, 1.0 - smoothstep(0.115, 0.115 + aa, ax));
  t = mix(t, navy, 1.0 - smoothstep(0.095, 0.095 + aa, ax));
  c = mix(c, t, wTop);
  // боковая «волна»: огибает утопленный чёрный боковой воздухозаборник (abs(p.x) > 0.89) и чисто заканчивается до бамперов
  float wSide = smoothstep(0.45, 0.72, abs(n.x)) * (1.0 - wTop) * smoothstep(0.865, 0.905, ax);
  float y0 = 0.51 + 0.12 * (1.0 - smoothstep(-1.55, 1.70, p.z));
  float y = p.y - y0;
  vec3 s = base;
  s = mix(s, navy, smoothstep(0.0, aa, y) * (1.0 - smoothstep(0.072, 0.072 + aa, y)));
  s = mix(s, sky,  smoothstep(0.088, 0.088 + aa, y) * (1.0 - smoothstep(0.136, 0.136 + aa, y)));
  s = mix(s, red,  smoothstep(0.152, 0.152 + aa, y) * (1.0 - smoothstep(0.174, 0.174 + aa, y)));
  s = mix(base, s, (1.0 - smoothstep(1.56, 1.76, p.z)) * smoothstep(-1.86, -1.66, p.z));
  c = mix(c, s, wSide);
  return c;
}`;

export function applyInsuranceStripes(paint: THREE.MeshPhysicalMaterial) {
  const livery = { value: 0 };
  const darkPaint = { value: 0 };
  paint.onBeforeCompile = (s) => {
    s.uniforms.uLivery = livery;
    s.uniforms.uDarkPaint = darkPaint;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjP;\nvarying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;\nvObjN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjP;\nvarying vec3 vObjN;\nuniform float uLivery;\nuniform float uDarkPaint;\n${LIVERY_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (uLivery > 0.5) diffuseColor.rgb = liveryColor(vObjP, normalize(vObjN), diffuseColor.rgb, uDarkPaint);');
  };
  paint.customProgramCacheKey = () => 'insurance-stripes-v2';

  const setLivery = (on: boolean) => { livery.value = on ? 1 : 0; };
  setLivery.setDark = (dark: boolean) => { darkPaint.value = dark ? 1 : 0; };
  return setLivery;
}
