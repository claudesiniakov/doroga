/**
 * Звуковой движок «ОСАГО the game» (Web Audio API — Realistic Tesla-style EV + 3D HRTF Spatial Traffic).
 * - 3-слойный реалистичный электропривод в духе Tesla (ev_hum_low / ev_drive_mid / ev_turbine_high):
 *   накатом и на круизе доминирует естественный шум шин по асфальту и потока воздуха (road_loop),
 *   а механический гул электромотора и редуктора мягко раскрывается от тяги педали газа и рекуперации.
 * - Непрерывный 6-голосый 3D-пул окружающего трафика (HRTF PannerNode + реальный Доплер + воздушный low-pass),
 *   синхронизированный с AudioListener камеры без покадровых аллокаций.
 * - Живые студийные гудки встречных авто (horn_car / horn_car_2 / horn_truck), привязанные к 3D-координатам
 *   и Доплеру конкретной встречной машины.
 * - Мастер-лимитер (<= -1 dBTP), zero-alloc игровой цикл updateDrive() / updateSpatial().
 */

export type TrafficAudioClass = 'car' | 'truck' | 'moto';

export interface SpatialTrafficSlot {
  id: number;
  kind: TrafficAudioClass;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  distSq: number;
}

export interface OncomingHornEvent {
  vehicleId: number;
  isTruck: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

type SoundKey =
  | 'ev_hum_low' | 'ev_drive_mid' | 'ev_turbine_high'
  | 'traffic_car_loop' | 'traffic_truck_loop' | 'traffic_moto_loop'
  | 'horn_car' | 'horn_car_2' | 'horn_truck'
  | 'road_loop' | 'gravel_loop' | 'tire_scrub' | 'siren_loop'
  | 'whoosh_1' | 'whoosh_2'
  | 'crash_heavy_1' | 'crash_heavy_2'
  | 'crash_scrape_1' | 'crash_scrape_2'
  | 'coin' | 'battery' | 'year_win' | 'service' | 'ui_tap' | 'lane_tick';

const FILES: Record<SoundKey, string> = {
  ev_hum_low: './audio/ev_hum_low.wav',
  ev_drive_mid: './audio/ev_drive_mid.wav',
  ev_turbine_high: './audio/ev_turbine_high.wav',
  traffic_car_loop: './audio/traffic_car_loop.wav',
  traffic_truck_loop: './audio/traffic_truck_loop.wav',
  traffic_moto_loop: './audio/traffic_moto_loop.wav',
  horn_car: './audio/horn_car.wav',
  horn_car_2: './audio/horn_car_2.wav',
  horn_truck: './audio/horn_truck.wav',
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
  year_win: './audio/year_win.wav',
  service: './audio/service.wav',
  ui_tap: './audio/ui_tap.wav',
  lane_tick: './audio/lane_tick.wav',
};

const VOL_KEY = 'doroga.volume';
const MUTE_KEY = 'doroga.muted';
const SPEED_OF_SOUND = 343;
const MAX_SPATIAL_VOICES = 6;

interface SpatialTrafficVoice {
  vehicleId: number;
  kind: TrafficAudioClass | null;
  src: AudioBufferSourceNode | null;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  basePitchOffset: number;
}

interface ActiveSpatialHorn {
  vehicleId: number;
  src: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  baseRate: number;
  endTime: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

function setParam(param: AudioParam | undefined, value: number, now: number, tc: number) {
  if (!param || !Number.isFinite(value)) return;
  param.setTargetAtTime(value, now, tc);
}

function setPannerPos(panner: PannerNode, x: number, y: number, z: number, now: number) {
  if ('positionX' in panner && panner.positionX) {
    panner.positionX.setTargetAtTime(x, now, 0.02);
    panner.positionY.setTargetAtTime(y, now, 0.02);
    panner.positionZ.setTargetAtTime(z, now, 0.02);
  } else {
    panner.setPosition(x, y, z);
  }
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private evBus: GainNode | null = null;
  private evFilter: BiquadFilterNode | null = null;
  private driveBus: GainNode | null = null;
  private trafficBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private uiBus: GainNode | null = null;
  private buffers = new Map<SoundKey, AudioBuffer>();
  private loading = false;
  private loaded = false;

  // 3-слойный футуристичный электропривод (без ДВС!)
  private evLowSrc: AudioBufferSourceNode | null = null;
  private evLowGain: GainNode | null = null;
  private evMidSrc: AudioBufferSourceNode | null = null;
  private evMidGain: GainNode | null = null;
  private evHighSrc: AudioBufferSourceNode | null = null;
  private evHighGain: GainNode | null = null;

  // Непрерывные слои дороги, обочины, шин и пространственной сирены
  private roadSrc: AudioBufferSourceNode | null = null;
  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;

  private gravelSrc: AudioBufferSourceNode | null = null;
  private gravelGain: GainNode | null = null;

  private tireSrc: AudioBufferSourceNode | null = null;
  private tireGain: GainNode | null = null;

  private sirenSrc: AudioBufferSourceNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPanner: PannerNode | null = null;

  // 6-голосый 3D HRTF-пул непрерывного окружающего трафика
  private spatialVoices: SpatialTrafficVoice[] = [];
  private activeHorns: ActiveSpatialHorn[] = [];
  private readonly voiceMatched = new Uint8Array(MAX_SPATIAL_VOICES);

  private _volume = 0.78;
  private _muted = false;
  private drivingActive = false;
  private evEnergy = 0;
  private coinChain = 0;
  private lastCoinTime = 0;
  private lastWhooshTime = 0;
  private lastHornTime = 0;
  private hornCount = 0;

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

      // Выделенная шина электропривода Tesla: естественный механический спад ВЧ без «космического» резонанса
      this.evFilter = ctx.createBiquadFilter();
      this.evFilter.type = 'lowpass';
      this.evFilter.frequency.value = 1050;
      this.evFilter.Q.value = 0.72;

      this.evBus = ctx.createGain();
      this.evBus.gain.value = 0.36;
      this.evFilter.connect(this.evBus);
      this.evBus.connect(this.master);

      this.driveBus = ctx.createGain();
      this.driveBus.gain.value = 0.68;
      this.driveBus.connect(this.master);

      // Отдельная шина 3D-трафика — даёт объём, ширину и чёткую читаемость проезжающих машин
      this.trafficBus = ctx.createGain();
      this.trafficBus.gain.value = 0.88;
      this.trafficBus.connect(this.master);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.94;
      this.sfxBus.connect(this.master);

      this.uiBus = ctx.createGain();
      this.uiBus.gain.value = 0.64;
      this.uiBus.connect(this.master);

      this.initSpatialPool(ctx);
      this.syncMaster();
      void this.loadAll(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  private initSpatialPool(ctx: AudioContext) {
    if (!this.trafficBus || this.spatialVoices.length > 0) return;
    for (let i = 0; i < MAX_SPATIAL_VOICES; i++) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 6.0;
      panner.maxDistance = 120;
      panner.rolloffFactor = 1.35;
      panner.coneInnerAngle = 360;
      panner.coneOuterAngle = 360;
      panner.coneOuterGain = 1;

      filter.connect(gain);
      gain.connect(panner);
      panner.connect(this.trafficBus);

      this.spatialVoices.push({
        vehicleId: -1,
        kind: null,
        src: null,
        filter,
        gain,
        panner,
        basePitchOffset: 0.94 + (i % 5) * 0.03,
      });
    }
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
    if (!this.driveBus || !this.sfxBus || !this.evFilter) return;

    if (!this.evLowSrc) {
      const lo = this.createLoop(ctx, 'ev_hum_low', this.evFilter);
      if (lo) { this.evLowSrc = lo.src; this.evLowGain = lo.gain; }
    }
    if (!this.evMidSrc) {
      const mid = this.createLoop(ctx, 'ev_drive_mid', this.evFilter);
      if (mid) { this.evMidSrc = mid.src; this.evMidGain = mid.gain; }
    }
    if (!this.evHighSrc) {
      const hi = this.createLoop(ctx, 'ev_turbine_high', this.evFilter);
      if (hi) { this.evHighSrc = hi.src; this.evHighGain = hi.gain; }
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

    const sirenBuf = this.buffers.get('siren_loop');
    if (sirenBuf && !this.sirenSrc) {
      const src = ctx.createBufferSource();
      src.buffer = sirenBuf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 9;
      panner.maxDistance = 120;
      panner.rolloffFactor = 1.1;
      src.connect(gain);
      gain.connect(panner);
      panner.connect(this.sfxBus);
      src.start();
      this.sirenSrc = src;
      this.sirenGain = gain;
      this.sirenPanner = panner;
    }
  }

  private bufferForTraffic(kind: TrafficAudioClass): AudioBuffer | undefined {
    if (kind === 'truck') return this.buffers.get('traffic_truck_loop');
    if (kind === 'moto') return this.buffers.get('traffic_moto_loop');
    return this.buffers.get('traffic_car_loop');
  }

  private bindVoiceBuffer(voice: SpatialTrafficVoice, kind: TrafficAudioClass) {
    if (!this.ctx) return;
    if (voice.kind === kind && voice.src) return;
    const buf = this.bufferForTraffic(kind);
    if (!buf) return;
    try { voice.src?.stop(); } catch { /* уже остановлен */ }
    voice.src?.disconnect();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(voice.filter);
    // Смещаем стартовую фазу, чтобы соседние авто не звучали синхронно
    const offset = (Math.random() * 0.85) * buf.duration;
    src.start(0, offset);
    voice.src = src;
    voice.kind = kind;
  }

  /** Обновляется каждый кадр заезда (zero-alloc): 3-слойный футуристичный электропривод, дорога, шины и сирена. */
  updateDrive(
    active: boolean,
    speedMs: number,
    throttle: number,
    brake: number,
    shoulder: number,
    snow: number,
    chase: boolean,
    latIntensity = 0,
    batteryEmpty = false,
    hardBrake = false,
  ) {
    if (!this.ctx || this.disabled) return;
    const now = this.ctx.currentTime;
    this.drivingActive = active;
    if (!active) {
      this.evLowGain?.gain.setTargetAtTime(0, now, 0.06);
      this.evMidGain?.gain.setTargetAtTime(0, now, 0.06);
      this.evHighGain?.gain.setTargetAtTime(0, now, 0.06);
      this.roadGain?.gain.setTargetAtTime(0, now, 0.06);
      this.gravelGain?.gain.setTargetAtTime(0, now, 0.05);
      this.tireGain?.gain.setTargetAtTime(0, now, 0.05);
      this.sirenGain?.gain.setTargetAtTime(0, now, 0.08);
      for (let i = 0; i < this.spatialVoices.length; i++) {
        this.spatialVoices[i].gain.gain.setTargetAtTime(0, now, 0.06);
      }
      for (let i = 0; i < this.activeHorns.length; i++) {
        this.activeHorns[i].gain.gain.setTargetAtTime(0, now, 0.05);
      }
      return;
    }

    const kmh = Math.max(0, speedMs * 3.6);
    const k = Math.min(1, kmh / 230);
    const speedFactor = Math.max(0, Math.min(1, (kmh - 6) / 180));

    // Реалистичный электропривод в духе Tesla:
    // - На месте (0 км/ч) тишина, никакого фонового «гудения НЛО».
    // - На круизе и накате мотор слышен очень деликатно — трассу задают шины по асфальту и воздух.
    // - Под газом механический вой электромотора и одноступенчатого редуктора линейно и чисто раскрывается.
    // - На торможении слышна мягкая рекуперация, плавно спадающая вместе со скоростью.
    const moving = kmh > 1.5;
    const regen = !batteryEmpty && brake > 0.10 && kmh > 12 ? Math.min(1, brake) : 0;
    const targetTorque = batteryEmpty || !moving ? 0 : Math.min(1, 0.22 + throttle * 0.78 + regen * 0.40);
    this.evEnergy += (targetTorque - this.evEnergy) * 0.14;

    const speedEnvelope = moving ? Math.min(1, (kmh - 1.5) / 22) * (0.42 + k * 0.58) : 0;
    const evPresence = batteryEmpty ? 0 : speedEnvelope * this.evEnergy;

    // 3-слойный бесступенчатый кроссфейд реального электромотора и редуктора:
    // low (2..85 км/ч) → mid (35..165 км/ч) → high (105..230 км/ч)
    const wLow = Math.max(0, 1 - Math.max(0, k - 0.10) / 0.34);
    const wMid = Math.max(0, 1 - Math.abs(k - 0.44) / 0.38) + regen * 0.32;
    const wHigh = Math.max(0, Math.min(1, (k - 0.38) / 0.44));

    if (this.evLowSrc && this.evLowGain) {
      this.evLowSrc.playbackRate.setTargetAtTime(0.76 + k * 0.72 + throttle * 0.04, now, 0.05);
      this.evLowGain.gain.setTargetAtTime(wLow * evPresence * 0.52, now, 0.06);
    }
    if (this.evMidSrc && this.evMidGain) {
      const regenShift = regen > 0 ? -0.05 * regen : 0;
      this.evMidSrc.playbackRate.setTargetAtTime(0.74 + k * 0.86 + throttle * 0.05 + regenShift, now, 0.05);
      this.evMidGain.gain.setTargetAtTime(Math.min(1, wMid) * evPresence * 0.58, now, 0.05);
    }
    if (this.evHighSrc && this.evHighGain) {
      this.evHighSrc.playbackRate.setTargetAtTime(0.78 + k * 0.66 + throttle * 0.04, now, 0.05);
      this.evHighGain.gain.setTargetAtTime(wHigh * evPresence * 0.50, now, 0.05);
    }
    if (this.evFilter) {
      const cut = 760 + k * 1050 + throttle * 1150 + regen * 280;
      this.evFilter.frequency.setTargetAtTime(Math.max(620, Math.min(2850, cut)), now, 0.06);
      this.evFilter.Q.setTargetAtTime(0.72 + throttle * 0.22 + regen * 0.18, now, 0.08);
    }

    // Основной фон реального электрокара на трассе: мягкий шум шин по асфальту и поток воздуха
    if (this.roadSrc && this.roadGain && this.roadFilter) {
      const targetGain = kmh > 4 ? (0.16 + speedFactor * 0.46) : 0;
      this.roadGain.gain.setTargetAtTime(targetGain, now, 0.08);
      this.roadSrc.playbackRate.setTargetAtTime(0.86 + k * 0.42, now, 0.08);
      const cutoff = (980 + k * 2400) * (1 - snow * 0.24);
      this.roadFilter.frequency.setTargetAtTime(cutoff, now, 0.1);
    }

    // Гравий обочины
    if (this.gravelSrc && this.gravelGain) {
      const gTarget = shoulder > 0.04 && kmh > 5 ? shoulder * Math.min(1, kmh / 70) * 0.34 : 0;
      this.gravelGain.gain.setTargetAtTime(gTarget, now, 0.06);
      this.gravelSrc.playbackRate.setTargetAtTime(0.86 + Math.min(1, kmh / 90) * 0.36, now, 0.08);
    }

    // Деликатный визг/срыв сцепления шин при жёстком торможении («в пол») или резком перестроении на скорости
    if (this.tireSrc && this.tireGain) {
      const hardSlip = hardBrake && kmh > 22 ? Math.min(1, 0.72 + (kmh / 180) * 0.28) : 0;
      const brakeSlip = brake > 0.55 && kmh > 65 ? (brake - 0.55) * 1.4 : 0;
      const latSlip = latIntensity > 0.62 && kmh > 95 ? (latIntensity - 0.62) * 1.1 : 0;
      const scrub = Math.min(1, Math.max(hardSlip, brakeSlip, latSlip)) * (1 - snow * 0.65);
      this.tireGain.gain.setTargetAtTime(scrub * (hardBrake ? 0.36 : 0.22), now, 0.04);
      this.tireSrc.playbackRate.setTargetAtTime((hardBrake ? 1.04 : 0.92) + k * 0.24, now, 0.06);
    }

    // Сирена ДПС в погоне (3D-позиция обновляется в updateSpatial)
    if (this.sirenGain) {
      this.sirenGain.gain.setTargetAtTime(chase ? 0.32 : 0, now, 0.18);
    }
  }

  /**
   * Непрерывный 3D-звук окружающего трафика + трекинг 3D-гудков встречных авто и сирены ДПС (zero-alloc!).
   */
  updateSpatial(
    active: boolean,
    camX: number, camY: number, camZ: number,
    fwdX: number, fwdY: number, fwdZ: number,
    upX: number, upY: number, upZ: number,
    camVx: number, camVy: number, camVz: number,
    slots: readonly SpatialTrafficSlot[],
    slotCount: number,
    lookupHorn?: (vehicleId: number, outPos: { x: number; y: number; z: number }, outVel: { x: number; y: number; z: number }) => boolean,
    chasePos?: { x: number; y: number; z: number } | null,
  ) {
    if (!this.ctx || this.disabled) return;
    const now = this.ctx.currentTime;

    // 1. Синхронизируем 3D-слушатель (AudioListener) с камерой
    const listener = this.ctx.listener;
    if ('positionX' in listener && listener.positionX) {
      listener.positionX.setTargetAtTime(camX, now, 0.015);
      listener.positionY.setTargetAtTime(camY, now, 0.015);
      listener.positionZ.setTargetAtTime(camZ, now, 0.015);
      listener.forwardX.setTargetAtTime(fwdX, now, 0.015);
      listener.forwardY.setTargetAtTime(fwdY, now, 0.015);
      listener.forwardZ.setTargetAtTime(fwdZ, now, 0.015);
      listener.upX.setTargetAtTime(upX, now, 0.015);
      listener.upY.setTargetAtTime(upY, now, 0.015);
      listener.upZ.setTargetAtTime(upZ, now, 0.015);
    } else {
      listener.setPosition(camX, camY, camZ);
      listener.setOrientation(fwdX, fwdY, fwdZ, upX, upY, upZ);
    }

    if (!active || !this.loaded) return;

    // 2. Обновляем 3D-позицию сирены погони
    if (this.sirenPanner) {
      if (chasePos) setPannerPos(this.sirenPanner, chasePos.x, chasePos.y, chasePos.z, now);
      else setPannerPos(this.sirenPanner, camX - fwdX * 14, camY, camZ - fwdZ * 14, now);
    }

    // 3. Привязываем до 6 ближайших машин трафика к 3D HRTF-слотам с сохранением ID (без дёргания голосов)
    this.voiceMatched.fill(0);
    const n = Math.min(slotCount, this.spatialVoices.length);

    // Проход А: сохраняем уже привязанные vehicleId
    for (let s = 0; s < n; s++) {
      const slot = slots[s];
      for (let vi = 0; vi < this.spatialVoices.length; vi++) {
        if (this.voiceMatched[vi]) continue;
        if (this.spatialVoices[vi].vehicleId === slot.id) {
          this.voiceMatched[vi] = 1;
          this.applySpatialVoice(this.spatialVoices[vi], slot, camX, camY, camZ, camVx, camVy, camVz, now);
          break;
        }
      }
    }

    // Проход Б: назначаем новые ближайшие машины в свободные слоты
    for (let s = 0; s < n; s++) {
      const slot = slots[s];
      let alreadyBound = false;
      for (let vi = 0; vi < this.spatialVoices.length; vi++) {
        if (this.voiceMatched[vi] && this.spatialVoices[vi].vehicleId === slot.id) {
          alreadyBound = true;
          break;
        }
      }
      if (alreadyBound) continue;
      for (let vi = 0; vi < this.spatialVoices.length; vi++) {
        if (this.voiceMatched[vi]) continue;
        const voice = this.spatialVoices[vi];
        voice.vehicleId = slot.id;
        this.voiceMatched[vi] = 1;
        this.applySpatialVoice(voice, slot, camX, camY, camZ, camVx, camVy, camVz, now);
        break;
      }
    }

    // Проход В: плавно гасим неиспользуемые слоты
    for (let vi = 0; vi < this.spatialVoices.length; vi++) {
      if (!this.voiceMatched[vi]) {
        const voice = this.spatialVoices[vi];
        voice.vehicleId = -1;
        voice.gain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // 4. Обновляем 3D-позиции и Доплер активных встречных гудков
    for (let i = this.activeHorns.length - 1; i >= 0; i--) {
      const h = this.activeHorns[i];
      if (now >= h.endTime) {
        this.activeHorns.splice(i, 1);
        continue;
      }
      if (lookupHorn) {
        lookupHorn(h.vehicleId, this._tmpPos, this._tmpVel);
        h.x = this._tmpPos.x; h.y = this._tmpPos.y; h.z = this._tmpPos.z;
        h.vx = this._tmpVel.x; h.vy = this._tmpVel.y; h.vz = this._tmpVel.z;
      }
      setPannerPos(h.panner, h.x, h.y, h.z, now);
      const dx = h.x - camX, dy = h.y - camY, dz = h.z - camZ;
      const dist = Math.max(1.5, Math.hypot(dx, dy, dz));
      const invD = 1 / dist;
      const vRad = (h.vx - camVx) * dx * invD + (h.vy - camVy) * dy * invD + (h.vz - camVz) * dz * invD;
      const doppler = Math.max(0.76, Math.min(1.36, SPEED_OF_SOUND / (SPEED_OF_SOUND + vRad * 0.72)));
      setParam(h.src.playbackRate, h.baseRate * doppler, now, 0.025);
      // Воздушное поглощение высоких частот на расстоянии (издалека глуше, вблизи звонче)
      const cut = Math.max(850, Math.min(5200, 5200 - dist * 34));
      setParam(h.filter.frequency, cut, now, 0.03);
    }
  }

  private _tmpPos = { x: 0, y: 0, z: 0 };
  private _tmpVel = { x: 0, y: 0, z: 0 };

  private applySpatialVoice(
    voice: SpatialTrafficVoice,
    slot: SpatialTrafficSlot,
    camX: number, camY: number, camZ: number,
    camVx: number, camVy: number, camVz: number,
    now: number,
  ) {
    this.bindVoiceBuffer(voice, slot.kind);
    if (!voice.src) return;

    setPannerPos(voice.panner, slot.x, slot.y, slot.z, now);

    const dx = slot.x - camX;
    const dy = slot.y - camY;
    const dz = slot.z - camZ;
    const dist = Math.max(1.8, Math.hypot(dx, dy, dz));
    const invD = 1 / dist;

    // Реальный эффект Доплера по радиальной скорости сближения/удаления
    const vRad = (slot.vx - camVx) * dx * invD + (slot.vy - camVy) * dy * invD + (slot.vz - camVz) * dz * invD;
    const doppler = Math.max(0.70, Math.min(1.44, SPEED_OF_SOUND / (SPEED_OF_SOUND + vRad * 0.78)));
    const speedNorm = Math.max(0, Math.min(1, slot.speed / 36));
    const baseRate = (0.84 + speedNorm * 0.34) * voice.basePitchOffset;
    setParam(voice.src.playbackRate, Math.max(0.55, Math.min(1.85, baseRate * doppler)), now, 0.04);

    // Воздушный low-pass фильтр: издалека машина звучит мягче и глуше, рядом — объёмно и ярко
    const cutoff = Math.max(480, Math.min(3600, 3600 - dist * 29));
    setParam(voice.filter.frequency, cutoff, now, 0.05);

    // Плавное затухание к границе 112 м, чтобы машины никогда не «включались» и не «обрывались» скачком
    const edgeFade = Math.max(0, Math.min(1, (112 - dist) / 28));
    const classWeight = slot.kind === 'truck' ? 0.92 : slot.kind === 'moto' ? 0.62 : 0.72;
    const targetGain = edgeFade * classWeight * (0.45 + speedNorm * 0.55);
    voice.gain.gain.setTargetAtTime(targetGain, now, 0.05);
  }

  /** Скрытие вкладки / пауза / конец года: приглушаем все непрерывные лупы и 3D-трафик. */
  setPaused(paused: boolean) {
    if (!this.ctx) return;
    if (paused) this.updateDrive(false, 0, 0, 0, 0, 0, false, 0, false);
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

  /** Деликатный воздушный акцент на очень быстром пролёте (основной объём даёт непрерывный 3D-пул трафика). */
  playPassBy(side: number, relSpeedMs: number) {
    if (relSpeedMs < 22) return;
    const now = performance.now();
    if (now - this.lastWhooshTime < 180) return;
    this.lastWhooshTime = now;
    const key: SoundKey = Math.random() < 0.5 ? 'whoosh_1' : 'whoosh_2';
    const intensity = Math.max(0.25, Math.min(1, (relSpeedMs - 16) / 36));
    const vol = 0.24 * intensity;
    const rate = 0.90 + intensity * 0.24 + (Math.random() - 0.5) * 0.05;
    this.playOneShot(key, 'sfx', vol, rate, side * 0.85);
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

  /**
   * Живой студийный 3D-гудок ВСТРЕЧНОЙ машины (HRTF PannerNode + Доплер + воздушный фильтр).
   * Звучит строго из 3D-позиции приближающегося встречного авто, а не из машины игрока!
   */
  playOncomingHorn(ev: OncomingHornEvent) {
    if (this.disabled || !this.ctx || this._muted || !this.sfxBus) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHornTime < 950 || this.activeHorns.length >= 2) return;
    const key: SoundKey = ev.isTruck
      ? 'horn_truck'
      : (++this.hornCount % 2 === 0 ? 'horn_car_2' : 'horn_car');
    const buf = this.buffers.get(key);
    if (!buf) return;
    this.lastHornTime = nowMs;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);

    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const baseRate = ev.isTruck ? (0.94 + Math.random() * 0.08) : (0.95 + Math.random() * 0.10);
    src.playbackRate.value = baseRate * 1.12; // встречное сближение — лёгкий доплеровский подъём с первого кадра

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2400;

    const gain = this.ctx.createGain();
    gain.gain.value = ev.isTruck ? 0.92 : 0.85;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 14;
    panner.maxDistance = 185;
    panner.rolloffFactor = 1.05;
    setPannerPos(panner, ev.x, ev.y, ev.z, t0);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.sfxBus);
    src.start(t0);

    this.activeHorns.push({
      vehicleId: ev.vehicleId,
      src,
      filter,
      gain,
      panner,
      baseRate,
      endTime: t0 + buf.duration + 0.12,
      x: ev.x,
      y: ev.y,
      z: ev.z,
      vx: ev.vx,
      vy: ev.vy,
      vz: ev.vz,
    });
  }

  /** Короткий мягкий сигнал сирены (~0,55 с), когда патруль ДПС начинает подъезжать к остановившемуся игроку. */
  playPoliceChirp() {
    if (this.disabled || !this.ctx || this._muted || !this.sfxBus) return;
    const buf = this.buffers.get('siren_loop');
    if (!buf) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(1.06, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.setValueAtTime(0.14, now + 0.36);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
    src.connect(gain);
    gain.connect(this.sfxBus);
    src.start(now, 0, 0.58);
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
      this.evLowSrc?.stop();
      this.evMidSrc?.stop();
      this.evHighSrc?.stop();
      this.roadSrc?.stop();
      this.gravelSrc?.stop();
      this.tireSrc?.stop();
      this.sirenSrc?.stop();
      for (const v of this.spatialVoices) {
        try { v.src?.stop(); } catch { /* уже остановлено */ }
      }
      for (const h of this.activeHorns) {
        try { h.src.stop(); } catch { /* уже остановлено */ }
      }
    } catch { /* уже остановлено */ }
    this.spatialVoices.length = 0;
    this.activeHorns.length = 0;
    void this.ctx.close().catch(() => undefined);
    this.ctx = null;
    this.drivingActive = false;
  }

  get isDrivingActive() { return this.drivingActive; }
}
