import * as THREE from 'three';
import { CarModel } from './car';
import { damp } from './noise';
import { disposeObject } from './dispose';

/** Тёмный автомобильный шоурум для PMREM IBL: глубокий антрацитовый фон + узкие контрастные HDR-софтбоксы. */
function buildShowroomEnv(envGen: THREE.PMREMGenerator): THREE.Texture {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x0b0e14);

  // Тёмно-графитовые стены и потолок шоурума — не высветляют чёрный металлик в светло-серый
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(24, 12, 24),
    new THREE.MeshBasicMaterial({ color: 0x151a24, side: THREE.BackSide, toneMapped: false }),
  );
  shell.position.y = 5.0;
  env.add(shell);

  // Приглушённый пол шоурума с лёгким отражённым градиентом
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0x10141c, toneMapped: false }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.5;
  env.add(floor);

  const addSoftbox = (w: number, h: number, pos: [number, number, number], rot: [number, number, number], col: number, boost: number) => {
    const c = new THREE.Color(col).multiplyScalar(boost);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, toneMapped: false }),
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    env.add(m);
  };

  // 3 узких верхних HDR-софтбокса — рисуют чёткие белые световые ленты по капоту, крыше и аркам
  addSoftbox(1.1, 11.5, [0, 7.2, 0], [Math.PI / 2, 0, 0], 0xf4f8ff, 3.4);
  addSoftbox(0.85, 10.5, [-3.4, 6.8, 0], [Math.PI / 2, 0.18, 0], 0xdcecff, 2.5);
  addSoftbox(0.85, 10.5, [3.4, 6.8, 0], [Math.PI / 2, -0.18, 0], 0xfff0dc, 2.5);

  // 2 узких горизонтальных стрипа на боковых стенах — дают автомобильную «линию горизонта» на дверях и бортах
  addSoftbox(14.0, 0.55, [-9.5, 2.0, 0], [0, Math.PI / 2, 0], 0xd8ecff, 2.0);
  addSoftbox(14.0, 0.55, [9.5, 2.0, 0], [0, -Math.PI / 2, 0], 0xffebd6, 1.9);
  addSoftbox(12.0, 0.48, [0, 2.2, 9.5], [0, Math.PI, 0], 0xf0f6ff, 1.8);
  addSoftbox(12.0, 0.48, [0, 2.2, -9.5], [0, 0, 0], 0xe4f0ff, 1.6);

  const tex = envGen.fromScene(env, 0.02).texture;
  disposeObject(env);
  return tex;
}

/** Студия-гараж: подиум, световые панели, отражения. Камера медленно облетает машину, можно вращать. */
export class GarageScene {
  /** Толщина подиума: машина ставится на его верхнюю плоскость. */
  static readonly PLATE_H = 0.09;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  private turntable = new THREE.Group();
  private vehicle?: THREE.Object3D;
  yaw = -0.65;
  private yawVel = 0.12;
  private dragging = false;
  private lastX = 0;
  private idle = 0;

  constructor(envGen: THREE.PMREMGenerator, private dom: HTMLElement) {
    this.scene.name = 'garage';
    this.scene.background = new THREE.Color(0x0d111a);
    this.scene.fog = new THREE.Fog(0x0d111a, 16, 42);
    this.scene.environment = buildShowroomEnv(envGen);
    this.scene.environmentIntensity = 0.92;

    // пол: тёмный полуглянец
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 96),
      new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.55, metalness: 0.0, clearcoat: 0.5, clearcoatRoughness: 0.18 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // подиум с подсвеченной кромкой
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.45, GarageScene.PLATE_H, 128),
      new THREE.MeshPhysicalMaterial({ color: 0x101113, roughness: 0.38, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.1 }));
    plate.position.y = GarageScene.PLATE_H / 2;
    plate.receiveShadow = true;
    this.turntable.add(plate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.43, 0.012, 8, 160),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a8, emissiveIntensity: 2.2 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.075;
    this.scene.add(ring);
    this.turntable.position.y = 0; // подиум стоит на полу
    this.scene.add(this.turntable);

    // световые панели над машиной — мягкие, без засвета белого лака и карбона
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xeef5ff, emissiveIntensity: 0.95, side: THREE.DoubleSide });
    for (let i = -1; i <= 1; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 7), panelMat);
      p.rotation.x = Math.PI / 2;
      p.position.set(i * 1.3, 5.2, 0);
      this.scene.add(p);
    }

    const key = new THREE.SpotLight(0xfff6ec, 15, 30, 0.52, 0.95, 1.6);
    key.position.set(3.2, 7.6, 3.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 6;
    this.scene.add(key, key.target);
    const rimL = new THREE.SpotLight(0x88caff, 14, 30, 0.58, 0.92, 1.8);
    rimL.position.set(-6, 3.2, -5);
    this.scene.add(rimL, rimL.target);
    const rimR = new THREE.SpotLight(0xffd7b0, 12, 30, 0.58, 0.92, 1.8);
    rimR.position.set(6, 2.8, -4);
    this.scene.add(rimR, rimR.target);

    this.bindDrag();
  }

  private bindDrag() {
    const el = this.dom;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, .panel')) return;
      this.dragging = true;
      this.lastX = e.clientX;
      this.idle = 0;
    });
    addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.yawVel = dx * 0.35;
      this.yaw += dx * 0.006;
    });
    const stopDragging = () => { this.dragging = false; };
    addEventListener('pointerup', stopDragging);
    addEventListener('pointercancel', stopDragging);
  }

  attachCar(car: CarModel) {
    car.root.quaternion.identity();
    car.body.rotation.set(0, 0, 0);
    car.body.position.set(0, 0, 0);
    for (const w of car.wheels) { w.spin.rotation.x = 0; w.steer.rotation.y = w.front ? 0.28 : 0; }
    car.setBrake(0);
    this.attachVehicle(car.root);
  }

  attachVehicle(root: THREE.Object3D) {
    this.vehicle?.removeFromParent();
    this.vehicle = root;
    root.position.set(0, GarageScene.PLATE_H, 0);
    this.turntable.add(root);
  }

  update(dt: number, autoRotate = true) {
    this.idle += dt;
    if (!this.dragging && autoRotate) {
      const target = this.idle > 2 ? 0.12 : 0;
      this.yawVel = damp(this.yawVel, target, 2, dt);
      this.yaw += this.yawVel * dt;
    }
    this.turntable.rotation.y = this.yaw;
    // камера: чуть сверху, три четверти
    const t = performance.now() / 1000;
    // в портретной ориентации узкий горизонтальный обзор — камера дальше, чтобы машина влезала по ширине
    const aspect = innerWidth / innerHeight;
    const isShortLandscape = innerWidth > innerHeight && innerHeight < 480;
    const r = aspect < 1 ? Math.max(8.8, 8.4 / aspect) : isShortLandscape ? 10.0 : 8.6;
    this.camera.position.set(Math.sin(0.35) * r, 1.55 + Math.sin(t * 0.2) * 0.05, Math.cos(0.35) * r);
    this.camera.lookAt(0, 0.62, 0);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    // на любом горизонтальном экране машина правее центра — слева карточка страховки
    const w = innerWidth, h = innerHeight;
    if (w > h) {
      const shiftX = w > 900 ? -w * 0.14 : -w * 0.21;
      this.camera.setViewOffset(w, h, shiftX, 0, w, h);
    } else if (w > 900) {
      this.camera.clearViewOffset();
    } else {
      this.camera.setViewOffset(w, h, 0, h * 0.2, w, h);
    }
    this.camera.updateProjectionMatrix();
  }

  get hasCar() { return !!this.vehicle; }

  /** Освобождает геометрию, материалы и текстуры студии. */
  dispose() {
    disposeObject(this.scene);
    this.scene.clear();
  }
}
