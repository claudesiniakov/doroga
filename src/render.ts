import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

export type QualityName = 'low' | 'medium' | 'high';

export interface Quality {
  name: QualityName;
  pixelRatio: number;
  /** Жёсткий лимит пикселей рендера — уравнивает 60 FPS на 4K/Retina ПК и смартфонах. */
  maxPixels: number;
  shadowMap: number;
  bloom: boolean;
  msaa: number;
  textureSize: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', pixelRatio: 1.35, maxPixels: 780_000, shadowMap: 768, bloom: false, msaa: 0, textureSize: 512 },
  medium: { name: 'medium', pixelRatio: 1.5, maxPixels: 1_220_000, shadowMap: 1024, bloom: false, msaa: 0, textureSize: 1024 },
  high: { name: 'high', pixelRatio: 1.5, maxPixels: 2_080_000, shadowMap: 1536, bloom: true, msaa: 2, textureSize: 1024 },
};

export function detectQuality(): QualityName {
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  try {
    const saved = localStorage.getItem('doroga.quality');
    if (saved === 'low' || saved === 'medium' || saved === 'high') return saved;
  } catch { /* хранилище недоступно */ }
  const mobile = matchMedia('(pointer: coarse)').matches;
  return mobile ? 'low' : 'medium';
}

const sanitizeColor = /* glsl */ `
  vec4 sanitizeColor(vec4 c) {
    if (any(isnan(c)) || any(isinf(c))) return vec4(0.0, 0.0, 0.0, 1.0);
    return vec4(min(c.rgb, vec3(64.0)), c.a);
  }`;

const fullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Префильтр Dual-Kawase Bloom (1/4 разрешения): выделяет только честные emissive-акценты выше порога. */
const BloomPrefilterFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  uniform vec2 uTexel;
  varying vec2 vUv;
  ${sanitizeColor}
  vec3 sampleSafe(vec2 uv) { return sanitizeColor(texture2D(tDiffuse, uv)).rgb; }
  void main() {
    vec3 c = (
      sampleSafe(vUv + uTexel * vec2(-0.5, -0.5)) +
      sampleSafe(vUv + uTexel * vec2( 0.5, -0.5)) +
      sampleSafe(vUv + uTexel * vec2(-0.5,  0.5)) +
      sampleSafe(vUv + uTexel * vec2( 0.5,  0.5))
    ) * 0.25;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp((br - uThreshold * 0.85) / max(0.001, uThreshold * 0.35), 0.0, 1.0);
    float contrib = max(br - uThreshold, soft * soft * 0.15) / max(br, 0.0001);
    gl_FragColor = vec4(c * max(contrib, 0.0), 1.0);
  }`;

/** 5-выборочный Dual-Kawase blur (downsample/upsample — в 4× быстрее 5-мипового UnrealBloomPass). */
const KawaseBlurFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform float uSpread;
  varying vec2 vUv;
  void main() {
    vec2 o = uTexel * uSpread;
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 4.0;
    sum += texture2D(tDiffuse, vUv + vec2(-o.x, -o.y)).rgb;
    sum += texture2D(tDiffuse, vUv + vec2( o.x, -o.y)).rgb;
    sum += texture2D(tDiffuse, vUv + vec2(-o.x,  o.y)).rgb;
    sum += texture2D(tDiffuse, vUv + vec2( o.x,  o.y)).rgb;
    gl_FragColor = vec4(sum * 0.125, 1.0);
  }`;

/** Финальная цветокоррекция + мягкий Dual-Kawase Bloom + ACESFilmic + sRGB в один проход прямо в экран. */
const GradeOutputFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tBloom;
  uniform float uBloomStrength;
  uniform float uTime;
  uniform float uVignette;
  uniform float uAspect;
  uniform bool uSanitize;
  #include <tonemapping_pars_fragment>
  varying vec2 vUv;
  ${sanitizeColor}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec4 c = texture2D(tDiffuse, vUv);
    if (uSanitize) c = sanitizeColor(c);
    if (uBloomStrength > 0.001) {
      c.rgb += texture2D(tBloom, vUv).rgb * uBloomStrength;
    }
    vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
    float v = 1.0 - uVignette * smoothstep(0.42, 1.12, length(d));
    c.rgb *= v;
    float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    // деликатное разделение теней (холоднее) и светов (теплее)
    c.rgb = mix(c.rgb * vec3(0.95, 0.99, 1.05), c.rgb * vec3(1.04, 1.01, 0.95), smoothstep(0.06, 0.78, l));
    c.rgb += (hash(vUv * 1000.0 + uTime) - 0.5) * 0.010 * (0.3 + l);
    c.rgb = ACESFilmicToneMapping(c.rgb);
    gl_FragColor = sRGBTransferOETF(c);
  }`;

export interface RenderPerfStats {
  quality: QualityName;
  width: number;
  height: number;
  pixelRatio: number;
  drsScale: number;
  drawCalls: number;
  triangles: number;
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private sceneTarget!: THREE.WebGLRenderTarget;
  private bloomTargetA: THREE.WebGLRenderTarget | null = null;
  private bloomTargetB: THREE.WebGLRenderTarget | null = null;
  private prefilterQuad: FullScreenQuad;
  private prefilterMat: THREE.ShaderMaterial;
  private blurQuad: FullScreenQuad;
  private blurMat: THREE.ShaderMaterial;
  private gradeQuad: FullScreenQuad;
  private gradeMat: THREE.ShaderMaterial;
  private bloomStrength = 0.22;
  private bloomThreshold = 1.8;
  private bloomRadius = 1.35;
  private targetWidth = 0;
  private targetHeight = 0;
  private appliedPr = 0;
  private appliedCssW = 0;
  private appliedCssH = 0;
  private pendingResize = true;
  private drsScale = 1.0;
  private lastSceneCalls = 0;
  private lastSceneTris = 0;
  quality: Quality;
  exposure = 0.96;

  setExposure(e: number) {
    this.exposure = e;
    this.gl.toneMappingExposure = e;
    this.gradeMat.uniforms.toneMappingExposure.value = e;
  }

  /** Вызываются при потере/восстановлении WebGL-контекста (драйвер, сон, переключение GPU). */
  onContextLost?: () => void;
  onContextRestored?: () => void;
  private readonly canvas: HTMLCanvasElement;
  private readonly lost = (event: Event) => {
    event.preventDefault();
    this.onContextLost?.();
  };
  private readonly restored = () => { this.onContextRestored?.(); };

  constructor(canvas: HTMLCanvasElement, q: QualityName) {
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', this.lost, false);
    canvas.addEventListener('webglcontextrestored', this.restored, false);
    this.quality = QUALITY[q];
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    this.gl.debug.checkShaderErrors = import.meta.env.DEV;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 0.95;
    this.exposure = 0.95;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;

    this.prefilterMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uThreshold: { value: this.bloomThreshold },
        uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
      },
      vertexShader: fullscreenVertex,
      fragmentShader: BloomPrefilterFragment,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.prefilterQuad = new FullScreenQuad(this.prefilterMat);

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uTexel: { value: new THREE.Vector2(1 / 320, 1 / 180) },
        uSpread: { value: 1.5 },
      },
      vertexShader: fullscreenVertex,
      fragmentShader: KawaseBlurFragment,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.blurQuad = new FullScreenQuad(this.blurMat);

    this.gradeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tBloom: { value: null as THREE.Texture | null },
        uBloomStrength: { value: 0 },
        uTime: { value: 0 },
        uVignette: { value: 0.24 },
        uAspect: { value: 1 },
        uSanitize: { value: true },
        toneMappingExposure: { value: 0.95 },
      },
      vertexShader: fullscreenVertex,
      fragmentShader: GradeOutputFragment,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.gradeQuad = new FullScreenQuad(this.gradeMat);

    this.sceneTarget = this.createSceneTarget(1, 1, this.quality.msaa);
    this.applyQuality();
    this.flushResize();
  }

  private createSceneTarget(w: number, h: number, samples: number) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples,
      depthBuffer: true,
      stencilBuffer: false,
    });
  }

  private createBloomTarget(w: number, h: number) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 0,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  get anisotropy() {
    // 8× на ПК и 4× на мобильном визуально неотличимо от 16×, но заметно экономит полосу памяти текстур.
    const cap = this.quality.name === 'low' ? 4 : 8;
    return Math.min(cap, this.gl.capabilities.getMaxAnisotropy());
  }

  getDrsScale() { return this.drsScale; }
  hasPendingResize() { return this.pendingResize; }

  /** Плавное динамическое масштабирование разрешения (DRS) без скачка пресета качества и без чёрного кадра. */
  setDrsScale(scale: number) {
    const clamped = Math.max(0.68, Math.min(1.0, scale));
    if (Math.abs(clamped - this.drsScale) < 0.01) return;
    this.drsScale = clamped;
    this.pendingResize = true;
  }

  getStats(): RenderPerfStats {
    return {
      quality: this.quality.name,
      width: this.targetWidth,
      height: this.targetHeight,
      pixelRatio: Number(this.gl.getPixelRatio().toFixed(2)),
      drsScale: Number(this.drsScale.toFixed(2)),
      drawCalls: this.lastSceneCalls,
      triangles: this.lastSceneTris,
    };
  }

  /** persist=false — авто-понижение по FPS, выбор игрока не перезаписываем. */
  setQuality(q: QualityName, persist = true) {
    this.quality = QUALITY[q];
    this.drsScale = 1.0;
    if (persist) try { localStorage.setItem('doroga.quality', q); } catch { /* нет хранилища */ }
    this.applyQuality();
    this.resize();
  }

  private applyQuality() {
    this.gl.shadowMap.type = this.quality.name === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.gradeMat.uniforms.uSanitize.value = true;
    if (this.sceneTarget.samples !== this.quality.msaa) {
      this.sceneTarget.dispose();
      this.sceneTarget = this.createSceneTarget(this.targetWidth, this.targetHeight, this.quality.msaa);
    }
    if (this.quality.bloom) {
      const bw = Math.max(1, this.targetWidth >> 2);
      const bh = Math.max(1, this.targetHeight >> 2);
      if (!this.bloomTargetA) this.bloomTargetA = this.createBloomTarget(bw, bh);
      if (!this.bloomTargetB) this.bloomTargetB = this.createBloomTarget(Math.max(1, bw >> 1), Math.max(1, bh >> 1));
    } else {
      if (this.bloomTargetA) { this.bloomTargetA.dispose(); this.bloomTargetA = null; }
      if (this.bloomTargetB) { this.bloomTargetB.dispose(); this.bloomTargetB = null; }
    }
  }

  /** Помечает необходимость ресайза: фактический gl.setSize выполняется строго перед gl.render() в том же кадре (0 чёрных вспышек!). */
  resize() {
    this.pendingResize = true;
  }

  /** Применяет отложенный ресайз буферов строго в начале render() непосредственно перед отрисовкой сцены. */
  private flushResize() {
    this.pendingResize = false;
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    const budgetPr = Math.sqrt(this.quality.maxPixels / (w * h));
    const pr = Math.max(0.55, Math.min(devicePixelRatio || 1, this.quality.pixelRatio, budgetPr) * this.drsScale);
    const pw = Math.max(1, Math.floor(w * pr));
    const ph = Math.max(1, Math.floor(h * pr));
    if (pw === this.targetWidth && ph === this.targetHeight && w === this.appliedCssW && h === this.appliedCssH && Math.abs(pr - this.appliedPr) < 1e-4) {
      return;
    }
    this.appliedCssW = w;
    this.appliedCssH = h;
    this.appliedPr = pr;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(w, h, false);
    this.targetWidth = pw;
    this.targetHeight = ph;
    this.sceneTarget.setSize(pw, ph);
    const bw = Math.max(1, pw >> 2);
    const bh = Math.max(1, ph >> 2);
    this.bloomTargetA?.setSize(bw, bh);
    this.bloomTargetB?.setSize(Math.max(1, bw >> 1), Math.max(1, bh >> 1));
    this.prefilterMat.uniforms.uTexel.value.set(1 / Math.max(1, pw), 1 / Math.max(1, ph));
    this.gradeMat.uniforms.uAspect.value = w / h;
  }

  setBloom(strength: number, threshold: number, radius = 0.55) {
    this.bloomStrength = Math.min(strength, 0.35);
    this.bloomThreshold = Math.max(1.4, threshold);
    this.bloomRadius = Math.max(0.6, radius * 2.2);
    this.prefilterMat.uniforms.uThreshold.value = this.bloomThreshold;
  }

  setVignette(v: number) { this.gradeMat.uniforms.uVignette.value = v; }

  /** Полное освобождение контекста и цепочки постобработки (выгрузка страницы). */
  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.lost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.restored, false);
    this.sceneTarget.dispose();
    this.bloomTargetA?.dispose();
    this.bloomTargetA = null;
    this.bloomTargetB?.dispose();
    this.bloomTargetB = null;
    this.prefilterMat.dispose();
    this.prefilterQuad.dispose();
    this.blurMat.dispose();
    this.blurQuad.dispose();
    this.gradeMat.dispose();
    this.gradeQuad.dispose();
    this.gl.dispose();
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number) {
    if (this.pendingResize) this.flushResize();
    const gl = this.gl;
    // На low/medium рендерим напрямую в аппаратно-сглаженный backbuffer (1 проход, нативный MSAA).
    // Художественный тёпло-холодный split-tone встроен в материалы через stylized-lighting.ts!
    if (!this.quality.bloom && this.quality.msaa === 0) {
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      this.lastSceneCalls = gl.info.render.calls;
      this.lastSceneTris = gl.info.render.triangles;
      return;
    }

    // 1. Рендер 3D-сцены в единственный HDR-буфер с MSAA и глубиной.
    gl.setRenderTarget(this.sceneTarget);
    gl.render(scene, camera);
    this.lastSceneCalls = gl.info.render.calls;
    this.lastSceneTris = gl.info.render.triangles;

    // 2. Сверхбыстрый 3-проходный Dual-Kawase Bloom (1/4 → 1/8 → 1/4 разрешения) только для emissive-акцентов.
    let bloomActive = false;
    if (this.quality.bloom && this.bloomTargetA && this.bloomTargetB && this.bloomStrength > 0.005) {
      const bw = this.bloomTargetA.width, bh = this.bloomTargetA.height;
      const hw = this.bloomTargetB.width, hh = this.bloomTargetB.height;
      this.prefilterMat.uniforms.tDiffuse.value = this.sceneTarget.texture;
      gl.setRenderTarget(this.bloomTargetA);
      this.prefilterQuad.render(gl);

      this.blurMat.uniforms.tDiffuse.value = this.bloomTargetA.texture;
      this.blurMat.uniforms.uTexel.value.set(1 / Math.max(1, bw), 1 / Math.max(1, bh));
      this.blurMat.uniforms.uSpread.value = this.bloomRadius;
      gl.setRenderTarget(this.bloomTargetB);
      this.blurQuad.render(gl);

      this.blurMat.uniforms.tDiffuse.value = this.bloomTargetB.texture;
      this.blurMat.uniforms.uTexel.value.set(1 / Math.max(1, hw), 1 / Math.max(1, hh));
      this.blurMat.uniforms.uSpread.value = this.bloomRadius * 1.45;
      gl.setRenderTarget(this.bloomTargetA);
      this.blurQuad.render(gl);
      bloomActive = true;
    }

    // 3. Финальный грейдинг + Dual-Kawase Bloom + ACESFilmic + sRGB прямо на экран.
    this.gradeMat.uniforms.tDiffuse.value = this.sceneTarget.texture;
    this.gradeMat.uniforms.tBloom.value = bloomActive ? this.bloomTargetA!.texture : null;
    this.gradeMat.uniforms.uBloomStrength.value = bloomActive ? this.bloomStrength : 0;
    this.gradeMat.uniforms.uTime.value = time % 100;
    this.gradeMat.uniforms.toneMappingExposure.value = gl.toneMappingExposure;
    gl.setRenderTarget(null);
    this.gradeQuad.render(gl);
  }
}
