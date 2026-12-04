import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type QualityName = 'low' | 'medium' | 'high';

export interface Quality {
  name: QualityName;
  pixelRatio: number;
  shadowMap: number;
  bloom: boolean;
  msaa: number;
  textureSize: number;
}

export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', pixelRatio: 1.15, shadowMap: 512, bloom: false, msaa: 0, textureSize: 512 },
  medium: { name: 'medium', pixelRatio: 1.5, shadowMap: 1024, bloom: false, msaa: 0, textureSize: 1024 },
  high: { name: 'high', pixelRatio: 1.5, shadowMap: 2048, bloom: true, msaa: 2, textureSize: 1024 },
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

/** Финальная цветокоррекция + ACESFilmic tone mapping + sRGB в один проход прямо в экран. */
const GradeOutputFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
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
    vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
    float v = 1.0 - uVignette * smoothstep(0.35, 1.05, length(d));
    c.rgb *= v;
    float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    // тени — чуть холоднее, света — теплее
    c.rgb = mix(c.rgb * vec3(0.96, 0.99, 1.05), c.rgb * vec3(1.04, 1.0, 0.95), smoothstep(0.05, 0.8, l));
    c.rgb += (hash(vUv * 1000.0 + uTime) - 0.5) * 0.012 * (0.3 + l);
    c.rgb = ACESFilmicToneMapping(c.rgb);
    gl_FragColor = sRGBTransferOETF(c);
  }`;

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private sceneTarget!: THREE.WebGLRenderTarget;
  private hdrTarget: THREE.WebGLRenderTarget | null = null;
  private bloom: UnrealBloomPass | null = null;
  private sanitizeQuad: FullScreenQuad;
  private sanitizeMat: THREE.ShaderMaterial;
  private gradeQuad: FullScreenQuad;
  private gradeMat: THREE.ShaderMaterial;
  private bloomStrength = 0.32;
  private bloomThreshold = 1.6;
  private bloomRadius = 0.55;
  private targetWidth = 1;
  private targetHeight = 1;
  quality: Quality;
  exposure = 0.95;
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
    // В продакшене отключаем синхронную проверку getProgramInfoLog() — убирает 50+ мс фризы компиляции шейдеров посреди заезда!
    this.gl.debug.checkShaderErrors = import.meta.env.DEV;
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 0.95;
    this.exposure = 0.95;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;

    // страховка: NaN/Inf в HDR-кадре не должны попадать в свечение (оно размывает их в чёрные прямоугольники)
    this.sanitizeMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
      vertexShader: fullscreenVertex,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        ${sanitizeColor}
        void main() { gl_FragColor = sanitizeColor(texture2D(tDiffuse, vUv)); }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.sanitizeQuad = new FullScreenQuad(this.sanitizeMat);

    this.gradeMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        uTime: { value: 0 },
        uVignette: { value: 0.32 },
        uAspect: { value: 1 },
        uSanitize: { value: false },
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
    this.resize();
  }

  private createSceneTarget(w: number, h: number, samples: number) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples,
      depthBuffer: true,
      stencilBuffer: false,
    });
  }

  get anisotropy() { return Math.min(16, this.gl.capabilities.getMaxAnisotropy()); }

  /** persist=false — авто-понижение по FPS, выбор игрока не перезаписываем. */
  setQuality(q: QualityName, persist = true) {
    this.quality = QUALITY[q];
    if (persist) try { localStorage.setItem('doroga.quality', q); } catch { /* нет хранилища */ }
    this.applyQuality();
    this.resize();
  }

  private applyQuality() {
    this.gl.setPixelRatio(Math.min(devicePixelRatio || 1, this.quality.pixelRatio));
    this.gl.shadowMap.type = this.quality.name === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.gradeMat.uniforms.uSanitize.value = !this.quality.bloom;
    if (this.sceneTarget.samples !== this.quality.msaa) {
      this.sceneTarget.dispose();
      this.sceneTarget = this.createSceneTarget(this.targetWidth, this.targetHeight, this.quality.msaa);
    }
    if (this.quality.bloom) {
      if (!this.hdrTarget) {
        // Постобработка работает без MSAA и буфера глубины — MSAA резолвится ровно один раз из sceneTarget.
        this.hdrTarget = new THREE.WebGLRenderTarget(this.targetWidth, this.targetHeight, {
          type: THREE.HalfFloatType,
          samples: 0,
          depthBuffer: false,
          stencilBuffer: false,
        });
      }
      if (!this.bloom) {
        // Половинное разрешение bloom экономит ~75% fill-rate при мягком свечении.
        this.bloom = new UnrealBloomPass(
          new THREE.Vector2(Math.max(1, this.targetWidth >> 1), Math.max(1, this.targetHeight >> 1)),
          this.bloomStrength, this.bloomRadius, this.bloomThreshold,
        );
      }
    } else {
      if (this.hdrTarget) {
        this.hdrTarget.dispose();
        this.hdrTarget = null;
      }
      if (this.bloom) {
        this.bloom.dispose();
        this.bloom = null;
      }
    }
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.gl.setSize(w, h, false);
    const pr = this.gl.getPixelRatio();
    const pw = Math.max(1, Math.floor(w * pr));
    const ph = Math.max(1, Math.floor(h * pr));
    this.targetWidth = pw;
    this.targetHeight = ph;
    this.sceneTarget.setSize(pw, ph);
    this.hdrTarget?.setSize(pw, ph);
    this.bloom?.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1));
    this.gradeMat.uniforms.uAspect.value = w / h;
  }

  setBloom(strength: number, threshold: number, radius = 0.55) {
    this.bloomStrength = strength;
    this.bloomThreshold = threshold;
    this.bloomRadius = radius;
    if (this.bloom) {
      this.bloom.strength = strength;
      this.bloom.threshold = threshold;
      this.bloom.radius = radius;
    }
  }

  setVignette(v: number) { this.gradeMat.uniforms.uVignette.value = v; }

  /** Полное освобождение контекста и цепочки постобработки (выгрузка страницы). */
  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.lost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.restored, false);
    this.sceneTarget.dispose();
    this.hdrTarget?.dispose();
    this.hdrTarget = null;
    this.bloom?.dispose();
    this.bloom = null;
    this.sanitizeMat.dispose();
    this.sanitizeQuad.dispose();
    this.gradeMat.dispose();
    this.gradeQuad.dispose();
    this.gl.dispose();
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number) {
    const gl = this.gl;
    // На низком качестве (мобильные) рендерим напрямую в аппаратно-сглаженный backbuffer:
    // это даёт нативный MSAA без лесенок и экономит 2 полноэкранных прохода для стабильных 60 FPS.
    if (!this.bloom && this.quality.msaa === 0) {
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      return;
    }
    // 1. Рендер 3D-сцены в единственный HDR-буфер (с MSAA и глубиной).
    gl.setRenderTarget(this.sceneTarget);
    gl.render(scene, camera);

    let finalTexture = this.sceneTarget.texture;
    // 2. Если включён bloom — один резолв MSAA в не-MSAA HDR-буфер без глубины + свечение.
    if (this.bloom && this.hdrTarget) {
      this.sanitizeMat.uniforms.tDiffuse.value = this.sceneTarget.texture;
      gl.setRenderTarget(this.hdrTarget);
      this.sanitizeQuad.render(gl);
      this.bloom.render(gl, this.hdrTarget, this.hdrTarget, 0, false);
      finalTexture = this.hdrTarget.texture;
    }

    // 3. Финальный грейдинг + ACESFilmic + sRGB прямо на экран.
    this.gradeMat.uniforms.tDiffuse.value = finalTexture;
    this.gradeMat.uniforms.uTime.value = time % 100;
    this.gradeMat.uniforms.toneMappingExposure.value = gl.toneMappingExposure;
    gl.setRenderTarget(null);
    this.gradeQuad.render(gl);
  }
}
