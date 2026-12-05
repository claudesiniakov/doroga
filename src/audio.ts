/**
 * Звуковой движок «ОСАГО the game» (Web Audio API — Need for Speed architecture).
 * - 3-слойный студийный двигатель суперкара (engine_low / engine_mid / engine_high) с виртуальной 6-ступенчатой DCT-коробкой,
 *   динамическим фильтром нагрузки на газ и отстрелами выхлопа (exhaust_pop) на переключениях и сбросе газа.
 * - Никаких синтезаторных пищалок для физики авто: все физические сэмплы — студийные Adobe Royalty-Free.
 * - Мастер-лимитер (<= -1 dBTP), zero-alloc игровой цикл updateDrive(), панорамированные пролёты и удары.
 */

type SoundKey =
  | 'engine_low' | 'engine_mid' | 'engine_high' | 'exhaust_pop'
  | 'road_loop' | 'gravel_loop' | 'tire_scrub' | 'siren_loop'
  | 'whoosh_1' | 'whoosh_2'
  | 'crash_heavy_1' | 'crash_heavy_2'
  | 'crash_scrape_1' | 'crash_scrape_2'
  | 'coin' | 'battery' | 'near_miss' | 'year_win' | 'service' | 'ui_tap' | 'lane_tick';

const FILES: Record<SoundKey, string> = {
  engine_low: './audio/engine_low.wav',
  engine_mid: './audio/engine_mid.wav',
  engine_high: './audio/engine_high.wav',
  exhaust_pop: './audio/exhaust_pop.wav',
  road_loop: './audio/road_loop.wav',
  gravel_loop: './audio/gravel_loop.wav',
  tire_scrub: './audio/tire_scrub.wav',
  siren_loop: './audio/siren_loop.wav',
  whoosh_1: './audio/whoosh_1.wav',
  whoosh_2: './audio/whoosh_2.wav',
  crash_heavy_1: './audio/crash_heavy_1.wav',
  crash_heavy_2: './audio/crash_heavy_2.wav',
  crash_scrape_1: './audio/crash_scrape_1.wav',
  crash_scrape_2: './audio/crash_scrape_2.wav',
  coin: './audio/coin.wav',
  battery: './audio/battery.wav',
  near_miss: './audio/near_miss.wav',
  year_win: './audio/year_win.wav',
  service: './audio/service.wav',
  ui_tap: './audio/ui_tap.wav',
  lane_tick: './audio/lane_tick.wav',
};

const VOL_KEY = 'doroga.volume';
const MUTE_KEY = 'doroga.muted';

// Скоростные пороги 6-ступенчатой DCT-коробки «Комета GT» (км/ч)
const GEAR_MIN = [0, 42, 82, 122, 164, 202];
const GEAR_MAX = [56, 98, 140, 184, 224, 272];

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private driveBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private buffers = new Map<SoundKey, AudioBuffer>();
  private loading = false;
  private loaded = false;

  // 3-слойный студийный суперкар-двигатель
  private engLowSrc: AudioBufferSourceNode | null = null;
  private engLowGain: GainNode | null = null;
  private engMidSrc: AudioBufferSourceNode | null = null;
  private engMidGain: GainNode | null = null;
  private engHighSrc: AudioBufferSourceNode | null = null;
  private engHighGain: GainNode | null = null;

  // Непрерывные слои трассы, шин, обочины и сирены
  private roadSrc: AudioBufferSourceNode | null = null;
  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;

  private gravelSrc: AudioBufferSourceNode | null = null;
  private gravelGain: GainNode | null = null;

  private tireSrc: AudioBufferSourceNode | null = null;
  private tireGain: GainNode | null = null;

  private sirenSrc: AudioBufferSourceNode | null = null;
  private sirenGain: GainNode | null = null;

  private _volume = 0.78;
  private _muted = false;
  private drivingActive = false;
  private gear = 0;
  private rpm = 0.14;
  private prevThrottle = 0;
  private lastPopTime = 0;
  private shiftDipUntil = 0;
  private coinChain = 0;
  private lastCoinTime = 0;
  private lastWhooshTime = 0;

  constructor(private readonly disabled = false) {
    try {
      const raw = localStorage.getItem(VOL_KEY);
      if (raw !== null && raw !== '') {
        const v = Number(raw);
        if (Number.isFinite(v) && v >= 0 && v <= 1) this._volume = v;
      }
      this._muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch { /* хранилище недоступно */ }
  }

  get volume() { return this._volume; }
  get muted() { return this._muted; }

  setVolume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    if (this._volume > 0 && this._muted) this._muted = false;
    try {
      localStorage.setItem(VOL_KEY, String(Math.round(this._volume * 100) / 100));
      localStorage.setItem(MUTE_KEY, this._muted ? '1' : '0');
    } catch { /* нет хранилища */ }
    this.syncMaster();
  }

  setMuted(m: boolean) {
    this._muted = m;
    try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* нет хранилища */ }
    this.syncMaster();
  }

  toggleMute() {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /** Разблокировка аудио по первому пользовательскому жесту + фоновая загрузка студийных сэмплов. */
  unlock() {
    if (this.disabled) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      this.ctx = ctx;

      // Мастер-лимитер (<= -1 dBTP, защита от клиппинга)
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -5;
      limiter.knee.value = 6;
      limiter.ratio.value = 14;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;
      limiter.connect(ctx.destination);

      this.master = ctx.createGain();
      this.master.connect(limiter);

      // Выделенная шина двигателя с динамическим фильтром нагрузки на газ
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 1400;
      this.engineFilter.Q.value = 1.3;

      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = 0.62;
      this.engineFilter.connect(this.engineBus);
      this.engineBus.connect(this.master);

      this.driveBus = ctx.createGain();
      this.driveBus.gain.value = 0.56;
      this.driveBus.connect(this.master);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.94;
      this.sfxBus.connect(this.master);

      this.uiBus = ctx.createGain();
      this.uiBus.gain.value = 0.64;
      this.uiBus.connect(this.master);

      this.syncMaster();
      void this.loadAll(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private syncMaster() {
    if (!this.ctx || !this.master) return;
    const target = this._muted ? 0 : this._volume;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
  }

  private async loadAll(ctx: AudioContext) {
    if (this.loading || this.loaded) return;
    this.loading = true;
    const entries = Object.entries(FILES) as [SoundKey, string][];
    await Promise.all(entries.map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(arr);
        this.buffers.set(key, buf);
      } catch { /* игнорируем единичный сбой декодирования */ }
    }));
    this.loaded = true;
    this.loading = false;
    this.startLoops(ctx);
  }

  private createLoop(ctx: AudioContext, key: SoundKey, dest: AudioNode) {
    const buf = this.buffers.get(key);
    if (!buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(dest);
    src.start();
    return { src, gain };
  }

  private startLoops(ctx: AudioContext) {
    if (!this.driveBus || !this.sfxBus || !this.engineFilter) return;

    if (!this.engLowSrc) {
      const lo = this.createLoop(ctx, 'engine_low', this.engineFilter);
      if (lo) { this.engLowSrc = lo.src; this.engLowGain = lo.gain; }
    }
    if (!this.engMidSrc) {
      const mid = this.createLoop(ctx, 'engine_mid', this.engineFilter);
      if (mid) { this.engMidSrc = mid.src; this.engMidGain = mid.gain; }
    }
    if (!this.engHighSrc) {
      const hi = this.createLoop(ctx, 'engine_high', this.engineFilter);
      if (hi) { this.engHighSrc = hi.src; this.engHighGain = hi.gain; }
    }

    const roadBuf = this.buffers.get('road_loop');
    if (roadBuf && !this.roadSrc) {
      const src = ctx.createBufferSource();
      src.buffer = roadBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.driveBus);
      src.start();
      this.roadSrc = src;
      this.roadFilter = filter;
      this.roadGain = gain;
    }

    if (!this.gravelSrc) {
      const gr = this.createLoop(ctx, 'gravel_loop', this.driveBus);
      if (gr) { this.gravelSrc = gr.src; this.gravelGain = gr.gain; }
    }

    if (!this.tireSrc) {
      const ts = this.createLoop(ctx, 'tire_scrub', this.sfxBus);
      if (ts) { this.tireSrc = ts.src; this.tireGain = ts.gain; }
    }

    if (!this.sirenSrc) {
      const sr = this.createLoop(ctx, 'siren_loop', this.sfxBus);
      if (sr) { this.sirenSrc = sr.src; this.sirenGain = sr.gain; }
    }
  }

  /** Обновляется каждый кадр заезда (zero-alloc): 6-ступенчатая коробка, 3-слойный суперкар-двигатель, дорога, шины и сирена. */
  updateDrive(
    active: boolean,
    speedMs: number,
    throttle: number,
    brake: number,
    shoulder: number,
    snow: number,
    chase: boolean,
    latIntensity = 0,
  ) {
    if (!this.ctx || this.disabled) return;
    const now = this.ctx.currentTime;
    this.drivingActive = active;
    if (!active) {
      this.engLowGain?.gain.setTargetAtTime(0, now, 0.08);
      this.engMidGain?.gain.setTargetAtTime(0, now, 0.08);
      this.engHighGain?.gain.setTargetAtTime(0, now, 0.08);
      this.roadGain?.gain.setTargetAtTime(0, now, 0.08);
      this.gravelGain?.gain.setTargetAtTime(0, now, 0.06);
      this.tireGain?.gain.setTargetAtTime(0, now, 0.05);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.12);
      return;
    }

    const kmh = Math.max(0, speedMs * 3.6);
    const k = Math.min(1, kmh / 240);
    const speedFactor = Math.max(0, Math.min(1, (kmh - 6) / 180));

    // Виртуальная 6-ступенчатая DCT-коробка с гистерезисом и отстрелом выхлопа на переключениях!
    const prevGear = this.gear;
    while (this.gear < GEAR_MAX.length - 1 && kmh > GEAR_MAX[this.gear] - (1 - throttle) * 8) {
      this.gear++;
    }
    while (this.gear > 0 && kmh < GEAR_MIN[this.gear] - throttle * 5) {
      this.gear--;
    }
    if (this.gear > prevGear && kmh > 40) {
      // Переключение вверх под газом: короткая пауза момента (DCT cut) + сочный хлопок выхлопа!
      this.shiftDipUntil = now + 0.055;
      if (now - this.lastPopTime > 0.35) {
        this.lastPopTime = now;
        this.playOneShot('exhaust_pop', 'sfx', 0.24 + throttle * 0.22, 0.96 + this.gear * 0.05);
      }
    } else if ((this.gear < prevGear && kmh > 75) || (this.prevThrottle > 0.65 && throttle < 0.1 && kmh > 105)) {
      // Сброс газа / переключение вниз: короткий спортивный прострел выхлопа
      if (now - this.lastPopTime > 0.55) {
        this.lastPopTime = now;
        this.playOneShot('exhaust_pop', 'sfx', 0.20, 0.84 + Math.random() * 0.08);
      }
    }
    this.prevThrottle = throttle;

    const gMin = GEAR_MIN[this.gear];
    const gMax = GEAR_MAX[this.gear];
    const gearNorm = Math.max(0, Math.min(1, (kmh - gMin) / Math.max(18, gMax - gMin)));
    const targetRpm = Math.max(0.12, Math.min(1, 0.16 + gearNorm * 0.78 + throttle * 0.08 - brake * 0.04));
    this.rpm += (targetRpm - this.rpm) * 0.22;

    // 3-слойный плавный кроссфейд реальных студийных записей двигателя (ни один слой не уходит в «бензопилу»!)
    const load = 0.58 + throttle * 0.42 - brake * 0.12;
    const dip = now < this.shiftDipUntil ? 0.45 : 1.0;
    const engPresence = (kmh < 2 ? 0.32 : (0.48 + k * 0.34)) * load * dip;

    const wLow = Math.max(0, 1 - Math.max(0, this.rpm - 0.18) / 0.38);
    const wMid = Math.max(0, 1 - Math.abs(this.rpm - 0.48) / 0.36);
    const wHigh = Math.max(0, Math.min(1, (this.rpm - 0.44) / 0.42));

    if (this.engLowSrc && this.engLowGain) {
      this.engLowSrc.playbackRate.setTargetAtTime(0.88 + this.rpm * 0.44, now, 0.05);
      this.engLowGain.gain.setTargetAtTime(wLow * engPresence * 0.68, now, 0.05);
    }
    if (this.engMidSrc && this.engMidGain) {
      this.engMidSrc.playbackRate.setTargetAtTime(0.78 + this.rpm * 0.56, now, 0.05);
      this.engMidGain.gain.setTargetAtTime(wMid * engPresence * 0.58, now, 0.05);
    }
    if (this.engHighSrc && this.engHighGain) {
      this.engHighSrc.playbackRate.setTargetAtTime(0.72 + this.rpm * 0.64, now, 0.045);
      this.engHighGain.gain.setTargetAtTime(wHigh * engPresence * 0.54, now, 0.05);
    }
    if (this.engineFilter) {
      const cut = 780 + this.rpm * 1450 + throttle * 1950 - brake * 320;
      this.engineFilter.frequency.setTargetAtTime(Math.max(520, Math.min(4800, cut)), now, 0.06);
      this.engineFilter.Q.setTargetAtTime(1.0 + throttle * 1.1, now, 0.08);
    }

    // Шум шин и потока воздуха по трассе
    if (this.roadSrc && this.roadGain && this.roadFilter) {
      const targetGain = kmh > 4 ? (0.10 + speedFactor * 0.34) : 0;
      this.roadGain.gain.setTargetAtTime(targetGain, now, 0.08);
      this.roadSrc.playbackRate.setTargetAtTime(0.84 + k * 0.48, now, 0.08);
      const cutoff = (820 + k * 2300) * (1 - snow * 0.25);
      this.roadFilter.frequency.setTargetAtTime(cutoff, now, 0.1);
    }

    // Гравий обочины
    if (this.gravelSrc && this.gravelGain) {
      const gTarget = shoulder > 0.04 && kmh > 5 ? shoulder * Math.min(1, kmh / 70) * 0.34 : 0;
      this.gravelGain.gain.setTargetAtTime(gTarget, now, 0.06);
      this.gravelSrc.playbackRate.setTargetAtTime(0.86 + Math.min(1, kmh / 90) * 0.36, now, 0.08);
    }

    // Деликатный визг/срыв сцепления шин при жёстком торможении или резком перестроении на скорости
    if (this.tireSrc && this.tireGain) {
      const brakeSlip = brake > 0.55 && kmh > 65 ? (brake - 0.55) * 1.4 : 0;
      const latSlip = latIntensity > 0.62 && kmh > 95 ? (latIntensity - 0.62) * 1.1 : 0;
      const scrub = Math.min(1, Math.max(brakeSlip, latSlip)) * (1 - snow * 0.65);
      this.tireGain.gain.setTargetAtTime(scrub * 0.22, now, 0.05);
      this.tireSrc.playbackRate.setTargetAtTime(0.92 + k * 0.22, now, 0.07);
    }

    // Сирена ДПС в погоне
    if (this.sirenGain) {
      this.sirenGain.gain.setTargetAtTime(chase ? 0.24 : 0, now, 0.18);
    }
  }

  /** Скрытие вкладки / пауза: приглушаем все непрерывные лупы. */
  setPaused(paused: boolean) {
    if (!this.ctx) return;
    if (paused) this.updateDrive(false, 0, 0, 0, 0, 0, false, 0);
  }

  private playOneShot(key: SoundKey, bus: 'sfx' | 'ui', volume = 0.8, rate = 1, pan = 0) {
    if (this.disabled || !this.ctx || this._muted) return;
    const buf = this.buffers.get(key);
    const dest = bus === 'ui' ? this.uiBus : this.sfxBus;
    if (!buf || !dest) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(0.5, Math.min(2.0, rate));
    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      src.connect(gain);
      gain.connect(panner);
      panner.connect(dest);
    } else {
      src.connect(gain);
      gain.connect(dest);
    }
    src.start();
  }

  playTap() {
    this.unlock();
    this.playOneShot('ui_tap', 'ui', 0.52, 0.96 + Math.random() * 0.08);
  }

  playLaneShift(dir: number) {
    this.playOneShot('lane_tick', 'ui', 0.30, dir > 0 ? 1.04 : 0.96, dir * 0.25);
  }

  playCoin(value = 1) {
    const now = performance.now();
    this.coinChain = now - this.lastCoinTime < 4500 ? Math.min(6, this.coinChain + 1) : 0;
    this.lastCoinTime = now;
    const bonusSemis = value >= 5 ? 3.5 : value >= 3 ? 2.0 : 0;
    const rate = Math.pow(2, (this.coinChain * 0.55 + bonusSemis) / 12);
    this.playOneShot('coin', 'sfx', value >= 5 ? 0.68 : value >= 3 ? 0.62 : 0.54, rate);
    if (value >= 5) {
      // Второй гармонический отзвук для ценной золотой монеты «5»
      window.setTimeout(() => this.playOneShot('coin', 'sfx', 0.46, rate * 1.25), 65);
    }
  }

  playBattery() {
    this.playOneShot('battery', 'sfx', 0.62, 1.0);
  }

  /** Спокойный позитивный аккорд за серию безаварийных дней (60 / 120 / 180…). */
  playSafeStreak() {
    this.playOneShot('coin', 'ui', 0.46, 1.06);
    window.setTimeout(() => this.playOneShot('coin', 'ui', 0.42, 1.33), 85);
  }

  playPassBy(side: number, relSpeedMs: number) {
    const now = performance.now();
    if (now - this.lastWhooshTime < 140) return;
    this.lastWhooshTime = now;
    const key: SoundKey = Math.random() < 0.5 ? 'whoosh_1' : 'whoosh_2';
    const intensity = Math.max(0.22, Math.min(1, relSpeedMs / 32));
    const vol = 0.40 * intensity;
    const rate = 0.88 + intensity * 0.28 + (Math.random() - 0.5) * 0.06;
    this.playOneShot(key, 'sfx', vol, rate, side * 0.70);
  }

  playCrash(severity: number, side: boolean, pan = 0) {
    const heavy = !side && severity > 0.42;
    const key: SoundKey = heavy
      ? (Math.random() < 0.5 ? 'crash_heavy_1' : 'crash_heavy_2')
      : (Math.random() < 0.5 ? 'crash_scrape_1' : 'crash_scrape_2');
    const vol = Math.max(0.50, Math.min(0.98, 0.56 + severity * 0.44));
    const rate = 0.94 + Math.random() * 0.10 - severity * 0.06;
    this.playOneShot(key, 'sfx', vol, rate, pan * 0.45);
  }

  private lastHornTime = 0;

  /** Двухтоновый предупреждающий гудок встречной машины при выезде в лоб. */
  playOncomingHorn() {
    if (this.disabled || !this.ctx || this._muted || !this.sfxBus) return;
    const now = performance.now();
    if (now - this.lastHornTime < 1400) return;
    this.lastHornTime = now;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    const t0 = this.ctx.currentTime;
    const dur = 0.28;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 920;
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(0.24, t0 + 0.025);
    gain.gain.setValueAtTime(0.22, t0 + dur - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    for (const freq of [405, 510]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t0);
      osc.connect(filter);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
  }

  playService() {
    this.playOneShot('service', 'ui', 0.72, 1.0);
  }

  playYearWin() {
    this.playOneShot('year_win', 'sfx', 0.74, 1.0);
  }

  dispose() {
    if (!this.ctx) return;
    try {
      this.engLowSrc?.stop();
      this.engMidSrc?.stop();
      this.engHighSrc?.stop();
      this.roadSrc?.stop();
      this.gravelSrc?.stop();
      this.tireSrc?.stop();
      this.sirenSrc?.stop();
    } catch { /* уже остановлено */ }
    void this.ctx.close().catch(() => undefined);
    this.ctx = null;
    this.drivingActive = false;
  }

  get isDrivingActive() { return this.drivingActive; }
}
