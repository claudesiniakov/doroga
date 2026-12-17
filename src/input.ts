/** Клавиатура + касания. laneShift накапливается между кадрами и забирается take(). */
export class Input {
  throttle = 0;
  brake = 0;
  /** Экстренное торможение «в пол» — включается двойным/тройным нажатием тормоза (клавиши или педали). */
  hardBrake = false;
  private shift = 0;
  private keys = new Set<string>();
  private pedals = { gas: false, brake: false };
  private lastBrakeTapAt = 0;
  private hardBrakeHeld = false;
  private hardBrakeUntil = 0;
  private brakeEl: HTMLElement;
  private brakeTxtEl: HTMLElement;
  /** Ползунок газа на сенсорном экране: 0…1, остаётся где поставили; тормоз сбрасывает в 0. */
  private gasLevel = 0;
  private resetGas = () => {};
  private resetSteerTouch = () => {};
  onCamera?: () => void;
  enabled = false;

  constructor(touchLayer: HTMLElement, gas: HTMLElement, brake: HTMLElement) {
    this.brakeEl = brake;
    this.brakeTxtEl = brake.querySelector<HTMLElement>('.brake-txt') ?? brake;
    const registerBrakePress = () => {
      const now = performance.now();
      if (now - this.lastBrakeTapAt <= 380) {
        this.hardBrakeHeld = true;
        this.hardBrakeUntil = Math.max(this.hardBrakeUntil, now + 480);
      }
      this.lastBrakeTapAt = now;
    };

    addEventListener('keydown', (e) => {
      if (e.repeat) { if (this.enabled && this.isDriveKey(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      if (!this.enabled) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.shift -= 1;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') this.shift += 1;
      if (e.code === 'ArrowDown' || e.code === 'KeyS' || e.code === 'Space') registerBrakePress();
      if (e.code === 'KeyC') this.onCamera?.();
      if (this.isDriveKey(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (!this.isBrakeHeld()) this.hardBrakeHeld = false;
    });
    addEventListener('blur', () => {
      this.keys.clear();
      this.pedals.gas = this.pedals.brake = false;
      this.hardBrakeHeld = false;
      this.hardBrakeUntil = 0;
      this.resetSteerTouch();
    });

    // касание левой/правой половины экрана — смена полосы; свайп тоже
    let steerId = -1, sx = 0, sy = 0, st = 0, swiped = false;
    this.resetSteerTouch = () => {
      steerId = -1;
      st = 0;
      swiped = false;
    };
    touchLayer.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.pointerType === 'mouse' || steerId !== -1) return;
      steerId = e.pointerId;
      sx = e.clientX; sy = e.clientY; st = performance.now(); swiped = false;
    });
    touchLayer.addEventListener('pointermove', (e) => {
      if (!this.enabled || e.pointerType === 'mouse' || e.pointerId !== steerId || swiped || !st) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - sy)) {
        this.shift += Math.sign(dx);
        swiped = true;
      }
    });
    touchLayer.addEventListener('pointerup', (e) => {
      if (e.pointerId !== steerId) return;
      if (this.enabled && e.pointerType !== 'mouse' && st && !swiped && performance.now() - st < 350) {
        this.shift += e.clientX < innerWidth / 2 ? -1 : 1;
      }
      this.resetSteerTouch();
    });
    touchLayer.addEventListener('pointercancel', (e) => {
      if (e.pointerId === steerId) this.resetSteerTouch();
    });

    const hold = (el: HTMLElement, key: 'gas' | 'brake') => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch { /* нет захвата */ }
        this.pedals[key] = true;
        el.classList.add('on');
        if (key === 'brake') {
          this.resetGas();
          registerBrakePress();
        }
      });
      const off = () => {
        this.pedals[key] = false;
        el.classList.remove('on');
        if (key === 'brake' && !this.isBrakeHeld()) this.hardBrakeHeld = false;
      };
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
    };
    hold(brake, 'brake');

    // газ — вертикальный ползунок: где палец, столько и газа (низ 0 %, верх 100 %); значение остаётся, тормоз сбрасывает
    const fill = gas.querySelector<HTMLElement>('.gas-fill');
    const val = gas.querySelector<HTMLElement>('.gas-val b');
    const setGas = (v: number) => {
      this.gasLevel = v;
      const pct = Math.round(v * 100);
      if (fill) fill.style.height = `${pct}%`;
      if (val) val.textContent = String(pct);
      gas.setAttribute('aria-valuenow', String(pct));
      gas.classList.toggle('on', v > 0);
    };
    // свёрнут в кнопку, пока не трогают (больше места для свайпов); при касании раскрывается вверх.
    // Тянуть — относительно точки касания, чтобы значение не прыгало при раскрытии.
    const range = () => Math.min(230, innerHeight * 0.46) - 20;
    let active = -1, y0 = 0, v0 = 0;
    gas.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { gas.setPointerCapture(e.pointerId); } catch { /* нет захвата */ }
      active = e.pointerId; y0 = e.clientY; v0 = this.gasLevel;
      gas.classList.remove('collapsed');
    });
    gas.addEventListener('pointermove', (e) => {
      if (e.pointerId === active) setGas(Math.min(1, Math.max(0, v0 + (y0 - e.clientY) / range())));
    });
    const release = (e: PointerEvent) => { if (e.pointerId === active) { active = -1; gas.classList.add('collapsed'); } };
    this.resetGas = () => { if (this.gasLevel > 0) setGas(0); };
    gas.addEventListener('pointerup', release);
    gas.addEventListener('pointercancel', release);
    gas.addEventListener('lostpointercapture', release);
  }

  private isBrakeHeld() {
    const k = this.keys;
    return k.has('ArrowDown') || k.has('KeyS') || k.has('Space') || this.pedals.brake;
  }

  private isDriveKey(c: string) {
    return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(c);
  }

  poll() {
    const k = this.keys;
    const now = performance.now();
    const brakeHeld = this.enabled && this.isBrakeHeld();
    const hardPulse = this.enabled && now < this.hardBrakeUntil;
    this.hardBrake = this.enabled && ((brakeHeld && this.hardBrakeHeld) || hardPulse);
    this.brake = brakeHeld || this.hardBrake ? 1 : 0;
    this.throttle = !this.enabled || this.brake ? 0 : k.has('ArrowUp') || k.has('KeyW') ? 1 : this.gasLevel;
    if (this.brake) this.resetGas();
    this.brakeEl.classList.toggle('hard', this.hardBrake);
    const label = this.hardBrake ? 'В\u00A0ПОЛ' : 'СТОП';
    if (this.brakeTxtEl.textContent !== label) this.brakeTxtEl.textContent = label;
  }

  take(): number {
    const s = Math.sign(this.shift);
    this.shift = 0;
    return s;
  }

  /** Новый заезд/выход в гараж — газ в ноль. */
  clear() {
    this.shift = 0;
    this.keys.clear();
    this.hardBrake = false;
    this.hardBrakeHeld = false;
    this.hardBrakeUntil = 0;
    this.brakeEl.classList.remove('hard');
    this.brakeTxtEl.textContent = 'СТОП';
    this.resetSteerTouch();
    this.resetGas();
  }
}
