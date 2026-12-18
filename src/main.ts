import * as THREE from 'three';
import './ui/tokens.css';
import './ui/base.css';
import './ui/home.css';
import './ui/hud.css';
import './ui/modals.css';
import cars from './cars.json';
import { Renderer, detectQuality, QualityName } from './render';
import type { CarConfig, CarModel, CarPaintPreset } from './loft';
import { buildVette, preloadKometaModel } from './car-vette';
import { preloadDpsModel, preloadDpsOfficerModel, preloadTrafficPack } from './traffic-models';
import { preloadMountainPanoramas, preloadFoliageKit, preloadEnvKit } from './props';
import { onBrandTexturesReady } from './brand/insurance-livery';
import { generateDriveTexturesAsync } from './textures';
import { KBM, KBM_START, loadKbm, saveKbm, osagoPrice, osagoFactors, kbmNext, fmtK, getOsagoBase } from './kbm';
import type { GarageScene } from './garage';
import type { DriveScene, SafeStreakEvent, CaughtOutcome } from './drive';
import type { PassByEvent } from './traffic';
import {
  START_COINS, YEAR_BONUS,
  calcDebtInterest, formatCbrRatePct, setCbrRatePct,
  loadRuntimeConfig, getKaskoStartPrice, getPoliceFine, getChargePrice, getRepairPriceBase,
  calcNextKaskoPrice, calcKaskoAggregateLimit,
} from './drive-rules';
import { loadCbrKeyRate } from './cbr';
import { getYearProfile } from './year-rules';
import { Input } from './input';
import { GameAudio, type OncomingHornEvent } from './audio';
import { ICON } from './icons';
import { OSAGO_LESSON } from './osago-lesson';
import {
  finishRecordRun, formatRecordDays, loadRecords, MAX_EMAIL_LENGTH,
  saveRecord, startRecordRun, type RunTelemetryPayload, type YearPolicyStat,
} from './records';
import { isValidEmail, maskEmail } from './email-mask';

type State = 'loading' | 'garage' | 'drive' | 'pause' | 'station' | 'over' | 'protocol' | 'renewal' | 'breakdown' | 'yearReport' | 'returningHome' | 'policeCheck' | 'policeOk' | 'caught';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmtCoins = (value: number) => (value < 0 ? `−${Math.abs(value)}` : String(value));
const coinAmount = (value: string | number) => {
  const amount = document.createElement('span');
  amount.className = 'coin-amount';
  const icon = document.createElement('span');
  icon.className = 'coin';
  icon.setAttribute('role', 'img');
  icon.setAttribute('aria-label', 'монет');
  amount.append(icon, String(value));
  return amount;
};
const coinPill = (value: string | number, inline = false) => {
  const pill = document.createElement('span');
  pill.className = inline ? 'gold-pill gold-pill-inline' : 'gold-pill';
  const icon = document.createElement('span');
  icon.className = 'coin';
  icon.setAttribute('aria-hidden', 'true');
  pill.append(icon, String(value));
  return pill;
};

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // служебный режим для автоматических снимков
if (SHOT) document.documentElement.classList.add('shot');

const screens = ['loading', 'garage', 'hud', 'pause', 'station', 'breakdown', 'over', 'kbm', 'protocol', 'yearReport', 'policeCheck', 'policeOk', 'caught', 'noCoinsModal'] as const;
const modalScreens = ['pause', 'station', 'breakdown', 'over', 'protocol', 'policeCheck', 'policeOk', 'caught'];
function show(...ids: string[]) {
  for (const s of screens) $(s).classList.toggle('show', ids.includes(s));
  $('hud').classList.toggle('has-modal', ids.some((id) => modalScreens.includes(id)));
  const garageModal = ids.includes('kbm') || ids.includes('noCoinsModal');
  $('garage').inert = !ids.includes('garage') || garageModal;
  $('kbm').inert = !ids.includes('kbm');
  $('noCoinsModal').inert = !ids.includes('noCoinsModal');
}
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function loadBar(_p: number, _text?: string) {
  /* скрытые текстовые статусы загрузки удалены по doroga-texts-new.docx */
}


async function main() {
  const canvas = $<HTMLCanvasElement>('gl');
  const quality: QualityName = detectQuality();
  const renderer = new Renderer(canvas, quality);
  const audio = new GameAudio(Boolean(SHOT));
  const vfxQualityOf = (q: QualityName) => (q === 'medium' ? 'mid' : q);

  // Иконки HUD и кнопок звука
  $('fuelIcon').innerHTML = ICON.battery;
  $('hpIcon').innerHTML = ICON.wrench;
  // Show focus outlines only during keyboard navigation (never on programmatic modal .focus() or touch)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      document.body.classList.add('kbd-nav');
    }
  }, true);
  window.addEventListener('pointerdown', () => {
    document.body.classList.remove('kbd-nav');
  }, true);

  const volSlider = $<HTMLInputElement>('volSlider');
  const volVal = $('volVal');
  const muteBtns = [$('muteBtn'), $('muteHud'), $('pauseMute')];
  const syncAudioUI = () => {
    const off = audio.muted || audio.volume <= 0.001;
    const pct = Math.round((audio.muted ? 0 : audio.volume) * 100);
    volSlider.value = String(Math.round(audio.volume * 100));
    volSlider.style.setProperty('--vol-pct', `${pct}%`);
    volVal.textContent = `${pct}%`;
    $('pauseAudioTitle').textContent = off ? 'Звук выключен' : 'Звук включён';
    $('pauseAudioCard').classList.toggle('is-muted', off);
    $('pauseVolWrap').hidden = off;
    $('pauseVolScale').hidden = off;
    for (const btn of muteBtns) {
      btn.innerHTML = off ? ICON.soundOff : ICON.soundOn;
      if (btn.id === 'pauseMute') btn.querySelector('img')?.classList.add('ico-muted');
      btn.classList.toggle('muted', off);
      btn.setAttribute('aria-pressed', String(off));
      btn.setAttribute('aria-label', off ? 'Включить звук' : 'Выключить звук');
    }
  };
  syncAudioUI();
  const unlockOnce = () => { audio.unlock(); };
  addEventListener('pointerdown', unlockOnce, { passive: true, once: true });
  addEventListener('keydown', unlockOnce, { passive: true, once: true });
  for (const btn of muteBtns) {
    btn.addEventListener('click', () => {
      audio.unlock();
      audio.toggleMute();
      syncAudioUI();
      if (!audio.muted) audio.playTap();
    });
  }
  volSlider.addEventListener('input', () => {
    audio.unlock();
    audio.setVolume(Number(volSlider.value) / 100);
    syncAudioUI();
  });
  // Мягкая встряска камеры (учитывает prefers-reduced-motion)
  let softShake = matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    const saved = localStorage.getItem('doroga.softShake');
    if (saved === '1' || saved === '0') softShake = saved === '1';
  } catch { /* нет хранилища */ }
  const markShake = () => {
    for (const b of $('shakeSeg').querySelectorAll('button')) {
      b.classList.toggle('on', (b as HTMLElement).dataset.s === (softShake ? 'soft' : 'full'));
    }
  };
  markShake();
  $('shakeSeg').addEventListener('click', (e) => {
    const mode = (e.target as HTMLElement).dataset.s;
    if (!mode) return;
    softShake = mode === 'soft';
    try { localStorage.setItem('doroga.softShake', softShake ? '1' : '0'); } catch { /* нет хранилища */ }
    drive?.setReducedMotion(softShake);
    markShake();
    audio.playTap();
  });

  // Деликатный клик на интерактивных кнопках меню
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.id === 'muteBtn' || btn.id === 'muteHud' || btn.id === 'pauseMute' || btn.id === 'stFull' || btn.id === 'stTen') return;
    audio.playTap();
  });

  let noticeTimer = 0;
  let toastTimer = 0;
  let comboTimer = 0;
  let comboCoinsTimer = 0;
  const SERVICE_SOON_DAYS = 9;
  const POLICE_SOON_DAYS = 5;
  let announcedPoliceS: number | null = null;
  let dismissedBannerKey = '';
  let activeBannerTag: '' | 'service-soon' = '';
  let activeBannerExitIndex: number | null = null;
  let dismissedServiceSoonExit: number | null = null;
  const hideDamagePill = () => {
    const pill = $('hudDmgPill');
    pill.hidden = true;
    pill.textContent = '';
  };
  const dismissToast = () => {
    clearTimeout(toastTimer);
    clearTimeout(noticeTimer);
    const toastEl = $('toast');
    toastEl.classList.remove('on', 'ok', 'is-chase', 'swiping');
    toastEl.style.removeProperty('--swipe-x');
    toastEl.style.removeProperty('--swipe-y');
    hideDamagePill();
  };
  const makeToastCloseBtn = (onClose: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-close';
    btn.setAttribute('aria-label', 'Закрыть уведомление');
    btn.textContent = '×';
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose();
    });
    return btn;
  };
  // Смахивание и закрытие уведомлений (#таска 4) — работает и на таче, и мышью, не блокируя трассу когда уведомление скрыто.
  const bindSwipeDismiss = (el: HTMLElement, onDismiss: () => void) => {
    let pid = -1;
    let sx = 0;
    let sy = 0;
    let moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (!el.classList.contains('on')) return;
      if ((e.target as HTMLElement | null)?.closest('.toast-close')) return;
      pid = e.pointerId;
      sx = e.clientX;
      sy = e.clientY;
      moved = false;
      try { el.setPointerCapture(pid); } catch { /* ignore */ }
      el.classList.add('swiping');
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx;
      const dy = Math.min(0, e.clientY - sy);
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      el.style.setProperty('--swipe-x', `${dx}px`);
      el.style.setProperty('--swipe-y', `${dy}px`);
    });
    const endSwipe = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      pid = -1;
      el.classList.remove('swiping');
      if (moved && (Math.abs(dx) > 42 || dy < -30)) {
        el.style.removeProperty('--swipe-x');
        el.style.removeProperty('--swipe-y');
        onDismiss();
      } else {
        el.style.removeProperty('--swipe-x');
        el.style.removeProperty('--swipe-y');
      }
    };
    el.addEventListener('pointerup', endSwipe);
    el.addEventListener('pointercancel', endSwipe);
  };
  bindSwipeDismiss($('toast'), dismissToast);
  bindSwipeDismiss($('banner'), () => {
    dismissedBannerKey = bannerKey;
    if (activeBannerTag === 'service-soon' && activeBannerExitIndex !== null) {
      dismissedServiceSoonExit = activeBannerExitIndex;
    }
    $('banner').classList.remove('on');
  });
  const clearTransientHud = () => {
    clearTimeout(toastTimer);
    clearTimeout(noticeTimer);
    clearTimeout(comboTimer);
    clearTimeout(comboCoinsTimer);
    dismissedBannerKey = '';
    activeBannerTag = '';
    activeBannerExitIndex = null;
    dismissedServiceSoonExit = null;
    hideDamagePill();
    $('hit').classList.remove('on');
    $('policeFlash').hidden = true;
    const toastEl = $('toast');
    toastEl.classList.remove('on', 'ok', 'is-chase', 'swiping');
    toastEl.style.removeProperty('--swipe-x');
    toastEl.style.removeProperty('--swipe-y');
    toastEl.replaceChildren();
    $('comboBadge').classList.remove('on', 'gold');
    $('comboBadgeCoins').classList.remove('on', 'gold');
    setBanner('');
  };
  const notify = (text: string) => {
    hideDamagePill();
    const toast = $('toast');
    toast.classList.remove('is-chase', 'ok', 'swiping');
    toast.style.removeProperty('--swipe-x');
    toast.style.removeProperty('--swipe-y');
    const row = document.createElement('div');
    row.className = 'toast-row';
    const content = document.createElement('div');
    content.className = 'banner-content';
    const line = document.createElement('div');
    line.className = 'banner-sub';
    line.textContent = text;
    content.append(line);
    row.append(content, makeToastCloseBtn(dismissToast));
    toast.replaceChildren(row);
    toast.classList.add('on');
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => toast.classList.remove('on'), 3600);
  };
  renderer.onContextLost = () => {
    if (state === 'drive') pause();
    notify('Игра на\u00A0паузе. Восстанавливаем изображение…');
  };
  renderer.onContextRestored = () => {
    garageBackdropDirty = true;
    renderer.resize();
    notify('Изображение восстановлено');
  };
  let pmrem: THREE.PMREMGenerator | undefined = new THREE.PMREMGenerator(renderer.gl);
  if (params.has('debug')) {
    const built = new Date(__BUILD_TIME__);
    const stamp = new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow',
    }).format(built);
    const buildTag = $('buildTag');
    buildTag.textContent = `${__BUILD_REV__} · ${stamp} МСК`;
    buildTag.title = `Сборка: ${built.toISOString()}`;
    buildTag.hidden = false;
  }
  loadBar(0.1, 'Собираем машину…');
  await nextFrame();

  const configs = cars as CarConfig[];
  const cfg = (SHOT && configs.find((config) => config.id === params.get('car'))) || configs[0];
  // Предвыбор полисов всегда сброшен при каждом новом заезде (#таска)
  const ins = { kasko: false, osago: false };
  try { localStorage.removeItem('doroga.ins'); } catch { /* нет хранилища */ }
  let carColor: CarPaintPreset = 'white';
  try {
    const savedCol = localStorage.getItem('doroga.carColor');
    if (savedCol === 'black' || savedCol === 'white') carColor = savedCol;
  } catch { /* нет хранилища */ }
  let car: CarModel | undefined;
  let carReady: Promise<CarModel> | undefined;
  const ensureCar = () => {
    if (car) return Promise.resolve(car);
    if (carReady) return carReady;
    carReady = (async () => {
      if (cfg.body === 'vette') {
        await Promise.all([
          preloadKometaModel(),
          preloadTrafficPack().catch(() => undefined),
          preloadDpsModel().catch(() => undefined),
          preloadDpsOfficerModel().catch(() => undefined),
          preloadMountainPanoramas(),
          preloadFoliageKit(),
          preloadEnvKit(),
        ]);
        car = buildVette({ ...cfg, sponsor: 'absolutins.ru' });
      } else {
        await Promise.all([
          preloadTrafficPack().catch(() => undefined),
          preloadMountainPanoramas(),
          preloadFoliageKit(),
          preloadEnvKit(),
        ]);
        const { buildPlayerCar } = await import('./player-car');
        car = buildPlayerCar(cfg);
      }
      car.setPaintColor?.(carColor);
      car.setLivery?.(ins.kasko || ins.osago);
      return car;
    })();
    return carReady;
  };
  if (SHOT) await ensureCar();
  if (params.has('cbrRate')) {
    const reqRate = Number(params.get('cbrRate'));
    if (Number.isFinite(reqRate) && reqRate > 0) setCbrRatePct(reqRate);
  } else if (!SHOT) {
    void loadCbrKeyRate();
  }

  let garage: GarageScene | undefined;
  if (SHOT) {
    const { GarageScene } = await import('./garage');
    garage = new GarageScene(pmrem, document.body);
    garage.attachCar(await ensureCar());
  }
  loadBar(0.35, 'Прокладываем трассу…');
  if (SHOT) await nextFrame();

  let drive: DriveScene;
  let driveReady: Promise<DriveScene> | undefined;
  const prepareDrive = () => {
    if (drive) return Promise.resolve(drive);
    if (driveReady) return driveReady;
    driveReady = (async () => {
      const [{ DriveScene }, precomputed] = await Promise.all([
        import('./drive'),
        generateDriveTexturesAsync(renderer.quality.textureSize, !SHOT),
      ]);
      const gen = pmrem ?? (pmrem = new THREE.PMREMGenerator(renderer.gl));
      const scene = new DriveScene(gen, renderer.quality.textureSize, renderer.anisotropy, Number(params.get('seed') || 1337), precomputed);
      if (!SHOT) {
        pmrem?.dispose();
        pmrem = undefined;
      }
      if (params.has('snow')) scene.setSnow(params.get('snow') !== '0');
      if (params.has('month')) {
        const mReq = Number(params.get('month'));
        const dReq = Number(params.get('day') || 15);
        if (Number.isFinite(mReq) && mReq >= 1 && mReq <= 12) {
          scene.setCalendarOverride(mReq - 1, Number.isFinite(dReq) ? dReq : 15, params.get('freezeSeason') === '1');
        }
      }
      if (params.has('seasonSpeed')) {
        const sp = Number(params.get('seasonSpeed'));
        if (Number.isFinite(sp) && sp > 0) scene.seasonSpeed = sp;
      }
      scene.setShadowMapSize(renderer.quality.shadowMap);
      scene.setVfxQuality(vfxQualityOf(renderer.quality.name));
      scene.setReducedMotion(softShake);
      scene.resize(innerWidth / innerHeight);
      Object.assign(scene, {
        onStation, onPolice, onPoliceCheck, onPoliceOk, onChase, onPolicePullUp, onCaught, onPickup, onDamage,
        onEmpty, onCrash, onYearEnd, onPassBy, onSafeStreak, onLaneShift, onOncomingWarn,
      });
      drive = scene;
      return scene;
    })().catch((error: unknown) => {
      driveReady = undefined;
      throw error;
    });
    return driveReady;
  };

  // ——— кошелёк, поездки, статистика (сохраняются между поездками) ———
  const lsNum = (k: string, d: number) => {
    try { const raw = localStorage.getItem(k); const v = Number(raw); return raw !== null && Number.isFinite(v) ? v : d; } catch { return d; }
  };
  const lsSet = (k: string, v: unknown) => { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* нет хранилища */ } };
  let wallet = lsNum('doroga.wallet', START_COINS);
  let trip = lsNum('doroga.trip', 1);
  let kaskoPrice = getKaskoStartPrice();
  const fmtKm = (km: number) => `${km.toFixed(1).replace('.', ',')} км`;
  const updateEconomyUI = () => {
    const cost = insCost();
    const remain = wallet - cost;
    $('walletTop').textContent = fmtCoins(remain);
    const origEl = $('walletOrig');
    origEl.hidden = cost <= 0;
    origEl.textContent = fmtCoins(wallet);
    document.querySelector('#garage .wallet-top')?.classList.toggle('debt', remain < 0);
    $('goLabel').textContent = state === 'renewal' ? 'Продолжить заезд' : 'Поехали';
  };

  const ownRecordKey = 'doroga.ownTimeRecords';
  const recordEmailKey = 'doroga.recordEmail';
  let lastRecordEmail = '';
  const ownRecords = new Set<number>();
  try { lastRecordEmail = localStorage.getItem(recordEmailKey) ?? ''; } catch { /* нет хранилища */ }
  try {
    const saved = JSON.parse(localStorage.getItem(ownRecordKey) ?? '[]');
    if (Array.isArray(saved)) {
      for (const key of saved) if (Number.isSafeInteger(key)) ownRecords.add(key);
    }
  } catch { /* нет хранилища */ }

  let lastOwnRecordId = lsNum('doroga.lastTimeRecord', 0);
  let recordSaved = false;
  let rankingRun: Promise<string | undefined> | undefined;
  let activeRunSeconds = 0;
  let runCrashes = 0;
  let runAtFaultCrashes = 0;
  let runYearStats: YearPolicyStat[] = [];
  let currentYearKbmStart = KBM_START;
  let kaskoCrashYears = 0;
  let pendingNextYear = 2;
  let rankedSummary: { durationMs: number; run: Promise<string | undefined>; finished: Promise<boolean>; telemetry: RunTelemetryPayload } | undefined;
  let savingRecord = false;
  let recordLoad = 0;
  const recordForm = $<HTMLFormElement>('recordForm');
  const recordEmail = $<HTMLInputElement>('recordEmail');
  const emailFieldWrap = $('emailFieldWrap');
  const ovAgain = $<HTMLButtonElement>('ovAgain');
  const ovGarage = $<HTMLButtonElement>('ovGarage');
  const recordStatus = $('recordStatus');
  recordEmail.maxLength = MAX_EMAIL_LENGTH;
  recordEmail.addEventListener('input', () => {
    emailFieldWrap.classList.remove('is-error');
    if (recordStatus.classList.contains('is-error')) {
      recordStatus.classList.remove('is-error');
      recordStatus.hidden = true;
    }
    const email = recordEmail.value.trim();
    if (isValidEmail(email) && email !== lastRecordEmail) {
      lastRecordEmail = email;
      lsSet(recordEmailKey, email);
    }
  });
  let latestRecordRow: HTMLElement | undefined;
  const scrollToLatestRecord = () => {
    const row = latestRecordRow;
    const box = $('recordsScroll');
    if (!row || box.hidden) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const top = box.scrollTop + (rowRect.top - boxRect.top) - box.clientHeight / 2 + rowRect.height / 2;
    box.scrollTop = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
  };
  const TROPHIES = ['./ui/trophy-gold.webp', './ui/trophy-silver.webp', './ui/trophy-bronze.webp'] as const;
  const renderRecordsList = (entries: { id: number; display: string; daysText: string }[]) => {
    ++recordLoad;
    const nodes = entries.slice(0, 50).map(({ id, display, daysText }, index) => {
      const rank = index + 1;
      const isLast = id > 0 && id === lastOwnRecordId;
      const isOwn = isLast || (id > 0 && ownRecords.has(id));
      if (rank <= 3) {
        const card = document.createElement('div');
        card.className = `podium-card rank-${rank}${isLast ? ' own-record last-record' : isOwn ? ' own-record' : ''}`;
        card.setAttribute('role', 'listitem');
        const img = document.createElement('img');
        img.className = 'podium-trophy';
        img.src = TROPHIES[rank - 1];
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        const nick = document.createElement('span');
        nick.className = 'podium-nick';
        nick.textContent = display;
        const days = document.createElement('span');
        days.className = 'podium-days';
        days.textContent = daysText;
        card.append(img, nick, days);
        return card;
      }
      const row = document.createElement('div');
      row.className = `record-row${isLast ? ' own-record last-record' : isOwn ? ' own-record' : ''}`;
      row.setAttribute('role', 'listitem');
      const rEl = document.createElement('span');
      rEl.className = 'record-rank';
      rEl.textContent = String(rank);
      const nEl = document.createElement('span');
      nEl.className = 'record-nick';
      nEl.textContent = display;
      const dEl = document.createElement('span');
      dEl.className = 'record-days';
      dEl.textContent = daysText;
      row.append(rEl, nEl, dEl);
      return row;
    });
    latestRecordRow = nodes.find((node) => node.classList.contains('last-record'));
    $('recordsBody').replaceChildren(...nodes);
  };
  const renderRecords = async () => {
    if (document.documentElement.classList.contains('shot')) return;
    const request = ++recordLoad;
    const status = $('recordsEmpty');
    status.textContent = 'Загружаем рейтинг…';
    status.hidden = false;
    const scroll = $('recordsScroll');
    scroll.hidden = true;
    try {
      const records = await loadRecords();
      if (request !== recordLoad) return;
      status.textContent = 'В\u00A0рейтинге пока пусто. Завершите заезд и\u00A0сохраните результат.';
      status.hidden = records.length > 0;
      scroll.hidden = records.length === 0;
      renderRecordsList(records.map(({ id, display, durationMs }) => ({
        id, display, daysText: formatRecordDays(durationMs),
      })));
      const slide = document.querySelector('#slides .slide[data-name="Рейтинг"]');
      if (slide?.classList.contains('active')) requestAnimationFrame(() => scrollToLatestRecord());
    } catch {
      if (request === recordLoad) status.textContent = 'Не\u00A0удалось загрузить рейтинг. Попробуйте позже.';
    }
  };
  const saveSummaryRecord = async () => {
    const summary = rankedSummary;
    const email = recordEmail.value.trim();
    if (!summary || recordSaved || recordEmail.disabled || !email) return true;
    recordStatus.hidden = false;
    recordStatus.classList.remove('is-error');
    emailFieldWrap.classList.remove('is-error');
    if (!isValidEmail(email)) {
      emailFieldWrap.classList.add('is-error');
      recordStatus.classList.add('is-error');
      recordStatus.textContent = 'Проверьте адрес почты или оставьте поле пустым.';
      recordEmail.focus();
      return false;
    }
    savingRecord = true;
    recordEmail.disabled = ovAgain.disabled = ovGarage.disabled = true;
    recordStatus.textContent = 'Сохраняем результат…';
    try {
      const run = await summary.run;
      if (!run) {
        recordStatus.textContent = 'При\u00A0старте не\u00A0было связи с\u00A0сервером. Этот заезд не\u00A0попадёт в\u00A0рейтинг.';
        return true;
      }
      if (!await summary.finished) await finishRecordRun(run, summary.durationMs, summary.telemetry);
      const res = await saveRecord(email, run, summary.telemetry);
      if (res.id > 0) {
        ownRecords.add(res.id);
        lsSet(ownRecordKey, [...ownRecords]);
        lastOwnRecordId = res.id;
        lsSet('doroga.lastTimeRecord', res.id);
      }
      lastRecordEmail = email;
      lsSet(recordEmailKey, email);
      recordSaved = true;
      const masked = res.display || maskEmail(email);
      recordStatus.textContent = res.delayed !== false
        ? `Результат сохранён (${masked}). Рейтинг обновится завтра в\u00A012:00\u00A0МСК.`
        : res.place && res.place <= 50
          ? `Результат сохранён (${masked}). Вы в\u00A0Топ-50! Ваше место — ${res.place}.`
          : `Результат сохранён (${masked}).${res.place ? ` Ваше место в\u00A0рейтинге — ${res.place}.` : ''}`;
      return true;
    } catch {
      emailFieldWrap.classList.add('is-error');
      recordStatus.classList.add('is-error');
      recordStatus.textContent = 'Не\u00A0удалось сохранить результат. Попробуйте ещё раз или очистите поле почты, чтобы продолжить без сохранения.';
      recordEmail.focus();
      return false;
    } finally {
      savingRecord = false;
      recordEmail.disabled = ovAgain.disabled = ovGarage.disabled = false;
    }
  };
  recordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    ovAgain.click();
  });

  let openInsuranceTab = () => {};
  let openRecordsTab = () => {};
  // Вкладки переключают панели; стрелки перемещают фокус между вкладками.
  {
    const slidesEl = $('slides');
    const slides = [...slidesEl.querySelectorAll<HTMLElement>('.slide')];
    const tabsEl = $('tabs');
    tabsEl.innerHTML = slides.map((slide, i) =>
      `<button type="button" id="home-tab-${i}" data-i="${i}" role="tab" aria-controls="home-slide-${i}"><span class="tab-label">${slide.dataset.name}</span></button>`).join('');
    const tabs = [...tabsEl.querySelectorAll('button')];
    slides.forEach((slide, i) => {
      slide.id = `home-slide-${i}`;
      slide.setAttribute('role', 'tabpanel');
      slide.setAttribute('aria-labelledby', tabs[i].id);
    });
    const markSlide = (index: number) => {
      tabs.forEach((tab, i) => {
        tab.classList.toggle('on', i === index);
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
        slides[i].inert = i !== index;
        slides[i].classList.toggle('active', i === index);
      });
    };
    const insuranceIndex = slides.findIndex((slide) => slide.dataset.name === 'Страховка на год');
    openInsuranceTab = () => markSlide(insuranceIndex >= 0 ? insuranceIndex : 0);
    openInsuranceTab();
    const recordsIndex = slides.findIndex((slide) => slide.dataset.name === 'Рейтинг');
    openRecordsTab = () => { markSlide(recordsIndex >= 0 ? recordsIndex : 1); requestAnimationFrame(() => scrollToLatestRecord()); };
    tabsEl.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button');
      if (!button) return;
      const index = Number(button.dataset.i);
      markSlide(index);
      if (index === recordsIndex) void renderRecords();
    });
    tabsEl.addEventListener('keydown', (event) => {
      const tab = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-i]');
      if (!tab) return;
      const current = Number(tab.dataset.i);
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : event.key === 'ArrowLeft' ? (current + tabs.length - 1) % tabs.length
          : event.key === 'ArrowRight' ? (current + 1) % tabs.length : current;
      if (current === index) return;
      event.preventDefault();
      markSlide(index);
      tabs[index].focus();
      if (index === recordsIndex) void renderRecords();
    });
  }

  const touchControls = matchMedia('(pointer: coarse)');
  const portrait = matchMedia('(orientation: portrait)');
  const input = new Input($('touch'), $('pedGas'), $('pedBrake'));
  let state: State = 'loading';
  const clock = new THREE.Timer();
  clock.connect(document);
  let time = 0;
  let hintTimer = 0;
  let hintSeen = false;
  try { hintSeen = localStorage.getItem('doroga.hintSeen') === '1'; } catch { /* нет хранилища */ }
  let renderedBackdrop: State | undefined;
  let garageBackdropDirty = true;
  onBrandTexturesReady(() => { garageBackdropDirty = true; });
  const desktopPreview = matchMedia('(pointer: fine) and (min-width: 900px)');
  const previewLeft = () => desktopPreview.matches
    ? (document.querySelector('.home-layout')!.getBoundingClientRect().right + 24) / innerWidth
    : undefined;

  // Адаптивный layoutHud (спидометр и календарь позиционируются через CSS-кластер Figma)
  const layoutHud = () => { /* чистая CSS-вёрстка без покадровых reflow */ };
  const resize = () => {
    renderedBackdrop = undefined;
    garageBackdropDirty = true;
    renderer.resize();
    garage?.resize(innerWidth / innerHeight);
    drive?.resize(innerWidth / innerHeight, previewLeft());
    if (state === 'drive') layoutHud();
  };
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(resize, 120);
  });
  resize();

  const fade = async (on: boolean) => {
    $('fade').classList.toggle('on', on);
    await sleep(SHOT ? 0 : 620);
  };

  const renderYearEscalation = (yearNo: number) => {
    const profile = getYearProfile(yearNo);
    $('homeTitleText').textContent = `${yearNo}-Й ГОД`;
    const sub = $('homeSubtitle');
    if (yearNo === 2) {
      sub.textContent = 'Машин станет больше. Осторожно, вас могут подрезать!';
    } else if (yearNo === 3) {
      sub.textContent = 'Впереди плотный поток и\u00A0частые проверки ДПС. Местами дорога сужается до\u00A0одной полосы в\u00A0каждую сторону.';
    } else {
      sub.textContent = `${profile.shortTitle}. Держите дистанцию.`;
    }
  };

  const enterGarage = (preserveSelection = false) => {
    audio.setPaused(true);
    drive?.stopChase();
    clearTransientHud();
    try { (screen.orientation as { unlock?: () => void })?.unlock?.(); } catch { /* ignore */ }
    if (!preserveSelection) {
      ins.kasko = false;
      ins.osago = false;
    }
    void renderRecords();
    if (car) {
      if (garage) garage.attachCar(car);
      else drive?.previewRoad(car, cfg, previewLeft());
    }
    garageBackdropDirty = true;
    $('garage').classList.remove('is-renewal', 'has-repair-bar');
    $('homeTitleText').textContent = 'АВТОГОД';
    $('homeSubtitle').textContent = 'Как страхование помогает водителю';
    openInsuranceTab();
    renderer.setExposure(garage ? 0.98 : 0.96);
    renderer.setBloom(0.14, 2.18, 0.45);
    renderer.setVignette(0.10);
    input.enabled = false;
    state = 'garage';
    renderIns();
    show('garage');
    $('fade').classList.remove('on');
  };

  let startingDrive = false;
  const startDrive = async (skipIntro = false, startS = 210) => {
    if (startingDrive) return;
    startingDrive = true;
    input.enabled = false;
    try {
      if (!SHOT) {
        state = 'loading';
        $('fade').classList.remove('on');
        $('loading').classList.add('starting-drive', 'wipe-in');
        loadBar(0.15, 'Готовим заезд…');
        show('loading');
        await nextFrame();
      }
      const [readyCar] = await Promise.all([ensureCar(), prepareDrive()]);
      drive.attachCar(readyCar, cfg);
      // Страховки оплачиваются только после успешной подготовки поездки.
      const startCoins = Math.max(0, wallet - insCost());
      drive.insurance = {
        ...ins,
        osagoPrice: osagoPrice(kbm),
        kaskoPrice,
        kaskoAggregateLimit: false,
        kaskoLimitTotal: 0,
        kaskoLimitLeft: 0,
      };
      drive.startCoins = startCoins;
      if (!SHOT) {
        loadBar(0.45, 'Прокладываем трассу…');
        await drive.resetAsync(skipIntro, startS, (p) => loadBar(0.45 + p * 0.35));
      } else {
        drive.reset(skipIntro, startS);
      }
      renderer.setExposure(0.96);
      renderer.setBloom(0.15, 2.18, 0.45);
      renderer.setVignette(0.09);
      if (!SHOT) {
        loadBar(0.85, 'Готовим первый кадр…');
        await nextFrame();
        if (renderer.gl.getContext().isContextLost()) throw new Error('Потерян контекст WebGL');
        renderer.gl.compile(drive.scene, drive.camera);
        renderer.render(drive.scene, drive.camera, time);
        if (renderer.gl.getContext().isContextLost()) throw new Error('Потерян контекст WebGL');
        loadBar(1, 'Заезд готов');
        await nextFrame();
      }
      wallet = startCoins;
      lsSet('doroga.wallet', wallet);
      clearTransientHud();
      runClosed = false;
      activeRunSeconds = 0;
      setOdo(0);
      runCrashes = 0;
      runAtFaultCrashes = 0;
      kaskoCrashYears = 0;
      runYearStats = [];
      currentYearKbmStart = kbm;
      rankingRun = startRecordRun().catch(() => undefined);
      state = 'drive';
      updateHud();
      show('hud');
      layoutHud();
      if (hintSeen) {
        $('ctrlHint').classList.add('hide');
        $('touchHint').classList.add('hide');
      } else {
        $('ctrlHint').classList.remove('hide');
        $('touchHint').classList.remove('hide');
        hintTimer = 0;
      }
      clock.update();
    } catch (error) {
      if (SHOT) throw error;
      console.error(error);
      enterGarage();
      $('goLabel').textContent = 'Попробовать снова';
    } finally {
      $('loading').classList.remove('starting-drive', 'wipe-in');
      startingDrive = false;
    }
  };

  // Скидка по КБМ начисляется только за безаварийный страховой период, завершившийся сменой года.
  let kbm = loadKbm();
  // Равные стартовые условия: старые сохранения кошелька, КБМ и цены КАСКО не используем.
  kbm = KBM_START;
  wallet = START_COINS;
  kaskoPrice = getKaskoStartPrice();
  saveKbm(kbm);
  lsSet('doroga.wallet', wallet);
  lsSet('doroga.kaskoPrice', kaskoPrice);
  let runClosed = true;
  let lastKbmChange: { from: number; to: number } | null = null;
  let lastKbmClaims = 0;
  let lastYearDebtInterest = 0;
  let renewalPrevHadKasko = false;
  let renewalRepairPrice = getRepairPriceBase();
  let lastTrip = { finished: false, km: 0, crashes: 0, reward: 0, num: 1 };
  const buildRunTelemetry = (endReason: RunTelemetryPayload['endReason']): RunTelemetryPayload => ({
    endReason,
    crashesTotal: runCrashes,
    atFaultCrashes: runAtFaultCrashes,
    avgSpeedKmh: drive?.avgSpeedKmh ?? 0,
    coinsCollected: drive?.totalCoinsCollected ?? 0,
    kbmStartClass: KBM[KBM_START].cls,
    kbmEndClass: KBM[kbm].cls,
    yearsCompleted: Math.max(0, (drive?.yearNo ?? 1) - 1),
    years: runYearStats.map((y) => ({ ...y })),
  });
  const finishRun = (renewing = false) => {
    if (runClosed) return;
    $('policeFlash').hidden = true;
    runClosed = true;
    // итог поездки: кошелёк и статистика
    const finished = drive.endReason === 'year';
    const km = drive.tripDone / 1000;
    lastTrip = { finished, km, crashes: drive.crashes, reward: 0, num: trip };
    runCrashes += drive.crashes;
    runAtFaultCrashes += drive.atFaultCrashes;
    if (finished) trip++;
    const kbmStartCls = KBM[currentYearKbmStart].cls;
    let kbmEndIdx = kbm;
    if (renewing) {
      // Год внутри заезда: долг переносится в новый год с процентом по ключевой ставке ЦБ РФ, КБМ и КАСКО пересчитываются.
      renewalPrevHadKasko = drive.insurance.kasko;
      renewalRepairPrice = drive.repairPrice;
      const afterBonus = drive.coins + YEAR_BONUS;
      lastYearDebtInterest = calcDebtInterest(afterBonus);
      wallet = afterBonus - lastYearDebtInterest;
      if (drive.insurance.osago) {
        const claims = drive.atFaultCrashes;
        const to = kbmNext(kbm, claims);
        lastKbmChange = { from: kbm, to };
        lastKbmClaims = claims;
        kbm = to;
        kbmEndIdx = to;
        saveKbm(kbm);
      } else {
        lastKbmChange = null;
      }
      // #таска 1 и #таска 2: +50 % (×1,5) к цене КАСКО за каждый год с ДТП; после 2 лет с ДТП — агрегатный лимит на 3-й год.
      if (drive.crashes > 0) {
        kaskoCrashYears++;
        kaskoPrice = calcNextKaskoPrice(kaskoPrice, drive.crashes);
      }
    }
    runYearStats.push({
      yearNo: drive.yearNo,
      hadOsago: drive.insurance.osago,
      hadKasko: drive.insurance.kasko,
      kaskoAggregateLimit: Boolean(drive.insurance.kaskoAggregateLimit),
      kaskoLimitCoins: drive.insurance.kaskoLimitTotal ?? 0,
      osagoPrice: drive.insurance.osagoPrice,
      kaskoPrice: drive.insurance.kaskoPrice ?? kaskoPrice,
      crashes: drive.crashes,
      atFaultCrashes: drive.atFaultCrashes,
      kbmClassStart: kbmStartCls,
      kbmClassEnd: KBM[kbmEndIdx].cls,
      avgSpeedKmh: drive.yearAvgSpeedKmh,
      coinsCollected: drive.coinsCollected,
    });
    currentYearKbmStart = kbm;
    if (!renewing) {
      // Заезд закончен: погоня, кошелёк, КБМ и КАСКО возвращаются к стартовым.
      drive?.stopChase();
      clearTransientHud();
      ins.kasko = false;
      ins.osago = false;
      wallet = START_COINS;
      kbm = KBM_START;
      kaskoPrice = getKaskoStartPrice();
      kaskoCrashYears = 0;
      lastKbmChange = null;
      lastYearDebtInterest = 0;
      renewalPrevHadKasko = false;
      saveKbm(kbm);
    }
    lsSet('doroga.wallet', wallet); lsSet('doroga.trip', trip);
    lsSet('doroga.kaskoPrice', kaskoPrice);
    renderIns();
  };

  const pause = () => {
    if (state !== 'drive') return;
    state = 'pause';
    input.enabled = false;
    audio.setPaused(true);
    show('hud', 'pause');
    markQuality();
    markShake();
    syncAudioUI();
  };
  const resume = () => {
    if (state !== 'pause') return;
    state = 'drive';
    input.clear();
    input.enabled = drive.phase === 'drive';
    show('hud');
    layoutHud();
    clock.update();
  };
  portrait.addEventListener('change', () => {
    setTimeout(resize, 80);
  });
  input.onCamera = () => drive?.toggleCamera();

  // ——— страховки (покупаются перед заездом из стартовых монет) ———
  function insCost() { return (ins.kasko ? kaskoPrice : 0) + (ins.osago ? osagoPrice(kbm) : 0); }
  // ливрея страховщика — при любой купленной страховке (видна сразу в гараже и в поездке)
  function applyLivery() {
    car?.setLivery?.(ins.kasko || ins.osago);
    garageBackdropDirty = true;
  }
  // цвет кузова (белый / чёрный)
  const applyCarColor = (preset: CarPaintPreset) => {
    carColor = preset;
    $('garage').dataset.carColor = preset;
    car?.setPaintColor?.(preset);
    garageBackdropDirty = true;
    for (const btn of $('carColorPicker').querySelectorAll<HTMLButtonElement>('.car-swatch')) {
      const on = btn.dataset.color === preset;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    try { localStorage.setItem('doroga.carColor', preset); } catch { /* нет хранилища */ }
  };
  applyCarColor(carColor);
  $('carColorPicker').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.car-swatch');
    const preset = btn?.dataset.color as CarPaintPreset | undefined;
    if (!preset || (preset !== 'white' && preset !== 'black')) return;
    applyCarColor(preset);
  });

  const openNoCoinsModal = (policyName: string, price: number) => {
    const remain = Math.max(0, wallet - insCost());
    $('noCoinsBody').replaceChildren(
      `${policyName} стоит `,
      coinPill(price, true),
      '. У\u00A0вас осталось ',
      coinPill(remain, true),
      '.',
    );
    show('garage', 'noCoinsModal');
    $('noCoinsGo').focus({ preventScroll: true });
  };
  const closeNoCoinsModal = () => {
    show('garage');
  };
  $('noCoinsClose').addEventListener('click', closeNoCoinsModal);
  $('noCoinsGo').addEventListener('click', () => {
    closeNoCoinsModal();
    $('go').click();
  });

  const isNextYearKaskoAggregate = () => state === 'renewal' && kaskoCrashYears >= 2;
  const nextYearAggregateLimit = () => {
    const nextYear = (drive?.yearNo ?? 1) + 1;
    const nextRepairRate = getRepairPriceBase() + (nextYear - 1);
    return calcKaskoAggregateLimit(nextRepairRate);
  };

  function renderIns() {
    const kaskoBlockedByDamage = state === 'renewal' && Boolean(drive) && drive.health < 100 && !renewalPrevHadKasko;
    if (kaskoBlockedByDamage && ins.kasko) ins.kasko = false;
    // не дороже кошелька: лишнее снимается
    if (insCost() > wallet && ins.osago) ins.osago = false;
    if (insCost() > wallet && ins.kasko) ins.kasko = false;
    const oPrice = osagoPrice(kbm);
    const osagoNeed = Math.max(0, insCost() + oPrice - wallet);
    const osagoLocked = !ins.osago && osagoNeed > 0;
    const kaskoNeed = Math.max(0, insCost() + kaskoPrice - wallet);
    const kaskoLocked = kaskoBlockedByDamage || (!ins.kasko && kaskoNeed > 0);
    const kaskoBtn = $('insKasko') as HTMLButtonElement;
    kaskoBtn.disabled = false;
    kaskoBtn.classList.toggle('locked', kaskoLocked);
    $('kaskoOption').classList.toggle('locked', kaskoLocked);
    const aggregateOn = isNextYearKaskoAggregate();
    const limitNote = $('kaskoLimitNote');
    limitNote.hidden = !aggregateOn;
    if (aggregateOn) {
      const lim = nextYearAggregateLimit();
      limitNote.textContent = `Агрегатный лимит каско: до\u00A0${lim}\u00A0монет (1\u00A0полный ремонт и\u00A01\u00A0эвакуация)`;
    }
    const repairBar = $('kaskoRepairBar');
    repairBar.hidden = !kaskoBlockedByDamage;
    $('garage').classList.toggle('has-repair-bar', kaskoBlockedByDamage || aggregateOn);
    if (kaskoBlockedByDamage) {
      const q = drive.renewalRepairQuote(renewalRepairPrice);
      $('kaskoRepairNote').textContent = q.pvuPct > 0 && q.cost === 0
        ? `Ремонт по\u00A0ОСАГО бесплатно (+${q.pvuPct}\u00A0%)`
        : 'Каско можно оформить после ремонта';
      const repBtn = $<HTMLButtonElement>('kaskoRepairBtn');
      const canRepair = wallet >= q.cost;
      repBtn.disabled = !canRepair;
      if (q.cost === 0) {
        repBtn.replaceChildren('Починить по\u00A0ОСАГО');
      } else if (canRepair) {
        repBtn.replaceChildren('Починить · ', coinAmount(q.cost));
      } else {
        repBtn.replaceChildren('На\u00A0ремонт нужно ', coinAmount(q.cost));
      }
    }
    $('kaskoPrice').textContent = String(kaskoPrice);
    $('insKasko').classList.toggle('on', ins.kasko);
    $('insOsago').classList.toggle('on', ins.osago);
    $('insOsago').classList.toggle('locked', osagoLocked);
    $('insKasko').setAttribute('aria-pressed', String(ins.kasko));
    $('insOsago').setAttribute('aria-pressed', String(ins.osago));
    $('slides').classList.toggle('has-selection', ins.osago || ins.kasko);
    $('slides').classList.toggle('has-osago', ins.osago);
    $('slides').classList.toggle('has-kasko', ins.kasko);
    $('osagoPrice').textContent = String(oPrice);
    $('osagoOption').classList.toggle('locked', osagoLocked);
    const change = lastKbmChange && lastKbmChange.from !== lastKbmChange.to ? lastKbmChange : null;
    $('kbmPillVal').textContent = `КБМ ${fmtK(KBM[kbm].k)}`;
    $('kbmPillCls').textContent = `КЛАСС ${KBM[kbm].cls}`;
    $('kbmWhy').hidden = !change;
    applyLivery();
    updateEconomyUI();
  }
  const lessonKey = 'doroga.osagoLessonSeen';
  let lessonSeen = false;
  try { lessonSeen = localStorage.getItem(lessonKey) === '1'; } catch { /* нет хранилища */ }
  let lessonIndex = 0;
  let kbmTrigger: HTMLElement | null = null;
  const lesson = $('osagoLesson');
  const kbmReference = $('osagoKbmTable');
  const lessonNext = $<HTMLButtonElement>('osagoNext');
  const formatFactor = (factor: number) => String(factor).replace('.', ',');

  const renderKbmTable = () => {
    $('kbmBody').innerHTML = KBM.map((r, i) =>
      `<tr class="${i === kbm ? 'cur' : ''}"><td class="c">${r.cls}</td><td>${fmtK(r.k)}</td>` +
      r.next.map((n) => `<td class="n">${KBM[n].cls}</td>`).join('') + '</tr>').join('');
  };

  const renderOsagoCard = () => {
    const card = OSAGO_LESSON[lessonIndex];
    const isFinal = lessonIndex === OSAGO_LESSON.length - 1;
    lesson.hidden = false;
    $('kbmTitle').textContent = 'КАК СЧИТАЕТСЯ СТОИМОСТЬ?';
    const baseStr = formatFactor(getOsagoBase());
    const startPrice = osagoPrice(KBM_START);
    $('osagoLead').textContent = `Для годового ОСАГО на\u00A0личную легковую машину страховая умножает базовую ставку на\u00A0шесть коэффициентов, которые утвердил ЦБ РФ. В\u00A0игре меняется только КБМ. На\u00A0старте ${baseStr}\u00A0×\u00A01,17\u00A0≈\u00A0${startPrice}\u00A0монет.`;
    const factors = document.createDocumentFragment();
    OSAGO_LESSON.forEach(({ factor }, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const stateCls = index === lessonIndex ? ' current' : (index < lessonIndex ? ' passed' : '');
      chip.className = `osago-factor${stateCls}`;
      chip.textContent = factor;
      chip.setAttribute('aria-current', String(index === lessonIndex));
      chip.addEventListener('click', () => {
        if (index === lessonIndex) return;
        lessonIndex = index;
        renderOsagoCard();
        document.querySelector<HTMLButtonElement>('#osagoFactors .osago-factor.current')?.focus({ preventScroll: true });
      });
      factors.append(chip);
      if (index < OSAGO_LESSON.length - 1) {
        const times = document.createElement('span');
        times.className = 'osago-times';
        times.textContent = '×';
        times.setAttribute('aria-hidden', 'true');
        factors.append(times);
      }
    });
    $('osagoFactors').replaceChildren(factors);
    $('osagoCardTitle').textContent = card.title;
    $('osagoExplanation').textContent = card.explanation;
    const example = formatFactor(osagoFactors(kbm)[lessonIndex]);
    const gv = $('osagoGameValue');
    const coinEl = Object.assign(document.createElement('span'), { className: 'coin' });
    coinEl.setAttribute('aria-hidden', 'true');
    if (card.factor === 'КБМ') {
      const kbmLabel = kbm === KBM_START ? `В\u00A0начале заезда — ${example}` : `Сейчас — ${example}`;
      gv.replaceChildren(coinEl, kbmLabel);
    } else if (card.factor === 'Базовый тариф') {
      gv.replaceChildren(coinEl, `В\u00A0игре — ${example}\u00A0монеты`);
    } else {
      gv.replaceChildren(coinEl, `В\u00A0игре — ${example}`);
    }
    const cardBox = document.querySelector<HTMLElement>('#kbm .osago-card-box');
    cardBox?.classList.toggle('is-final', isFinal);
    const actionsRow = document.querySelector<HTMLElement>('#kbm .osago-actions');
    if (actionsRow) actionsRow.hidden = isFinal;
    lessonNext.hidden = isFinal;
    lessonNext.textContent = 'Дальше';
    const skipRow = document.querySelector<HTMLElement>('#kbm .osago-skip-row');
    if (skipRow) skipRow.hidden = isFinal;
    $('osagoSkip').hidden = isFinal;
    $('osagoFinalFooter').hidden = !isFinal;
    kbmReference.hidden = true;
  };

  const startOsagoLesson = () => {
    lessonIndex = 0;
    renderOsagoCard();
    $('kbmTitle').focus({ preventScroll: true });
  };
  const markLessonSeen = () => {
    if (lessonSeen) return;
    lessonSeen = true;
    lsSet(lessonKey, '1');
  };
  const openKbmWhy = (trigger: HTMLElement) => {
    const change = lastKbmChange;
    const claims = lastKbmClaims;
    const reason = claims === 0
      ? 'За\u00A0год вы не\u00A0попали ни в\u00A0одно ДТП по\u00A0своей вине. Ваш класс вырос, а\u00A0ОСАГО стало дешевле.'
      : `За\u00A0год по\u00A0вашей вине произошло ${claims} ДТП. Ваш класс снизился, а\u00A0ОСАГО стало дороже.`;
    const body = $('kbmWhyBody');
    body.replaceChildren(reason);
    if (change) {
      const p1 = document.createElement('span');
      p1.className = 'kbm-why-line';
      const w1 = document.createElement('span');
      w1.className = 'nowrap-price';
      w1.append('ОСАГО ', coinPill(osagoPrice(change.from), true));
      p1.append(`Было: класс ${KBM[change.from].cls}, КБМ ${fmtK(KBM[change.from].k)}, `, w1);
      const p2 = document.createElement('span');
      p2.className = 'kbm-why-line';
      const w2 = document.createElement('span');
      w2.className = 'nowrap-price';
      w2.append('ОСАГО ', coinPill(osagoPrice(change.to), true));
      p2.append(`Стало: класс ${KBM[change.to].cls}, КБМ ${fmtK(KBM[change.to].k)}, `, w2);
      body.append(p1, p2);
    }
    const tail = document.createElement('span');
    tail.className = 'kbm-why-tail';
    tail.textContent = 'В\u00A0игре класс пересчитывается раз в\u00A0год по\u00A0таблице КБМ. Без ДТП по\u00A0вашей вине класс растёт, а\u00A0с\u00A0каждым таким ДТП снижается вплоть до\u00A0класса «М». Каждый новый заезд вы начинаете с\u00A0класса 3.';
    body.append(tail);
    kbmTrigger = trigger;
    renderKbmTable();
    show('garage', 'kbm');
    $('kbm').setAttribute('aria-labelledby', 'kbmWhyTitle');
    $('osagoLesson').hidden = true;
    $('kbmWhyPane').hidden = false;
    $('kbmTitle').hidden = true;
    $('kbmWhyTitle').focus({ preventScroll: true });
  };

  const openKbm = (trigger: HTMLElement | null) => {
    $('kbmWhyPane').hidden = true;
    $('kbmTitle').hidden = false;
    $('kbm').setAttribute('aria-labelledby', 'kbmTitle');
    kbmTrigger = trigger;
    renderKbmTable();
    show('garage', 'kbm');
    startOsagoLesson();
  };
  const closeKbm = () => {
    if (!$('osagoLesson').hidden) markLessonSeen();
    $('kbmWhyPane').hidden = true;
    $('kbmTitle').hidden = false;
    show('garage');
    kbmTrigger?.focus({ preventScroll: true });
  };
  $('insKasko').addEventListener('click', () => {
    const kaskoBlockedByDamage = state === 'renewal' && Boolean(drive) && drive.health < 100 && !renewalPrevHadKasko;
    if (kaskoBlockedByDamage) {
      $('kaskoRepairBtn').focus({ preventScroll: true });
      return;
    }
    if (ins.kasko) { ins.kasko = false; renderIns(); return; }
    if (insCost() + kaskoPrice > wallet) {
      openNoCoinsModal('Каско', kaskoPrice);
      return;
    }
    ins.kasko = true;
    renderIns();
  });
  $('kaskoRepairBtn').addEventListener('click', () => {
    if (state !== 'renewal' || !drive) return;
    const res = drive.applyRenewalRepair(wallet, renewalRepairPrice);
    if (!res.ok) return;
    wallet -= res.cost;
    lsSet('doroga.wallet', wallet);
    audio.playService();
    renderIns();
  });
  $('insOsago').addEventListener('click', () => {
    if (ins.osago) { ins.osago = false; renderIns(); return; }
    const oPrice = osagoPrice(kbm);
    if (insCost() + oPrice > wallet) {
      openNoCoinsModal('ОСАГО', oPrice);
      return;
    }
    ins.osago = true;
    renderIns();
  });
  $('kbmLink').addEventListener('click', () => openKbm($('kbmLink')));
  $('kbmWhy').addEventListener('click', () => openKbmWhy($('kbmWhy')));
  $('kbmWhyOk').addEventListener('click', closeKbm);
  $('osagoSkip').addEventListener('click', closeKbm);
  $('osagoDoneGo').addEventListener('click', closeKbm);
  lessonNext.addEventListener('click', () => {
    if (lessonIndex + 1 === OSAGO_LESSON.length) closeKbm();
    else { lessonIndex++; renderOsagoCard(); }
  });
  $('kbmClose').addEventListener('click', closeKbm);
  renderIns();

  // ——— автосервис: единый экран Заряд +10 % и Кузов +10 % ———
  const updateStation = () => {
    const canLeave = drive.fuel > 0 && drive.health > 0;
    const leave = $<HTMLButtonElement>('stLeave');
    leave.disabled = !canLeave;
    $('stLeaveLabel').textContent = canLeave ? 'Вернуться на\u00A0трассу'
      : drive.health <= 0 ? 'Сначала нужен ремонт' : 'Сначала нужна зарядка';
    $('stEnd').hidden = canLeave;
    const spendable = Math.max(0, drive.coins);
    $('stCoins').textContent = fmtCoins(drive.coins);

    // 1. Charge card (10% steps)
    const chargePrice = getChargePrice();
    const fuelPct = Math.round(drive.fuel);
    const chargeNeed = Math.max(0, 100 - drive.fuel);
    const canCharge = chargeNeed > 0 && spendable >= chargePrice;
    $('stChargePrice').textContent = String(chargePrice);
    $('stChargeBar').style.width = `${Math.min(100, Math.max(0, drive.fuel))}%`;
    const chPctEl = $('stChargePct');
    chPctEl.textContent = `${fuelPct}\u00A0%`;
    chPctEl.style.setProperty('--pct', `${Math.min(84, Math.max(0, fuelPct))}%`);
    const chargeBtn = $<HTMLButtonElement>('stChargeBtn');
    chargeBtn.hidden = chargeNeed <= 0 || !canCharge;
    chargeBtn.disabled = !canCharge;

    // 2. Repair card (10% steps + free PVU / KASKO + агрегатный лимит)
    const hpPct = Math.round(drive.health);
    const kasko = drive.insurance.kasko;
    const kaskoAgg = Boolean(kasko && drive.insurance.kaskoAggregateLimit);
    const kaskoLeft = drive.kaskoLimitRemaining;
    const kaskoTotal = drive.insurance.kaskoLimitTotal ?? 0;
    const kaskoFullFree = kasko && (!kaskoAgg || kaskoLeft >= drive.repairCost(100) + kaskoLeft && kaskoLeft >= Math.ceil((100 - drive.health) / 10 - 1e-6) * drive.repairPrice);
    const kaskoCoversStep = kasko && (!kaskoAgg || kaskoLeft + spendable >= drive.repairPrice);
    const pvuPct = Math.round(drive.availablePvuRepair);
    const repairNeed = Math.max(0, 100 - drive.health);
    const canRepair = repairNeed > 0 && (kaskoCoversStep || pvuPct > 0 || spendable >= drive.repairPrice);
    const kaskoHasFree = kasko && (!kaskoAgg || kaskoLeft > 0);
    $('stRepairLabel').textContent = kaskoHasFree
      ? (kaskoAgg ? 'Ремонт по\u00A0каско (по лимиту)' : 'Полный ремонт по\u00A0каско бесплатно')
      : 'Кузов +10\u00A0%';
    $('stRepairBadge').hidden = kaskoHasFree && !kaskoAgg;
    $('stRepairPrice').textContent = String(drive.repairPrice);
    $('stRepairBar').style.width = `${Math.min(100, Math.max(0, drive.health))}%`;
    const repPctEl = $('stRepairPct');
    repPctEl.textContent = `${hpPct}\u00A0%`;
    repPctEl.style.setProperty('--pct', `${Math.min(84, Math.max(0, hpPct))}%`);
    const repairBtn = $<HTMLButtonElement>('stRepairBtn');
    repairBtn.hidden = repairNeed <= 0 || !canRepair;
    repairBtn.disabled = !canRepair;
    repairBtn.textContent = 'Починить';

    const limEl = $('stKaskoLimit');
    limEl.hidden = !kaskoAgg;
    if (kaskoAgg) {
      limEl.textContent = kaskoLeft > 0
        ? `Остаток лимита каско: ${kaskoLeft} из\u00A0${kaskoTotal}\u00A0монет`
        : 'Лимит каско исчерпан — ремонт за\u00A0свой счёт';
    }

    const hasPvu = !(pvuPct <= 0 || (kasko && kaskoFullFree) || repairNeed <= 0);
    $('stPvuRow').hidden = !hasPvu;
    if (pvuPct > 0) $('stPvuVal').textContent = `${pvuPct}\u00A0% кузова`;

    // Coral danger glow when player needs service but cannot afford anything (Figma 19:3075)
    const blockedNoCoins = (chargeNeed > 0 && !canCharge) && (repairNeed > 0 ? !canRepair : true);
    $('stationDrawer').classList.toggle('glow-danger', blockedNoCoins);
    $('stationDrawer').classList.toggle('has-pvu', hasPvu || kaskoAgg);
    $('stWalletLine').hidden = blockedNoCoins && spendable <= 0;
  };
  const onStation: NonNullable<DriveScene['onStation']> = () => {
    state = 'station';
    input.enabled = false;
    updateStation();
    show('hud', 'station');
  };
  const buyService = (kind: 'repair' | 'charge', step: number) => {
    if (state !== 'station') return;
    const got = kind === 'repair' ? drive.repair(step) : drive.charge(step);
    if (got > 0) audio.playService();
    updateStation();
  };
  $('stChargeBtn').addEventListener('click', () => buyService('charge', 10));
  $('stRepairBtn').addEventListener('click', () => {
    const fullKasko = drive.insurance.kasko && !drive.insurance.kaskoAggregateLimit;
    buyService('repair', fullKasko ? 100 : 10);
  });
  $('stPvuBtn').addEventListener('click', () => {
    const pvuPct = Math.round(drive.availablePvuRepair);
    if (pvuPct > 0) buyService('repair', pvuPct);
  });
  $('stationClose').addEventListener('click', () => $('stLeave').click());
  // ——— ДПС: протокол за езду без ОСАГО ———
  const onPolice: NonNullable<DriveScene['onPolice']> = () => {
    state = 'protocol';
    input.enabled = false;
    const n = String(Math.floor(1000000 + Math.random() * 8999999));
    $('prNum').textContent = `77 ДР № ${n}`;
    $('prPlace').textContent = `трасса, ${(drive.odometer / 1000).toFixed(1).replace('.', ',')} км`;
    $('prCar').textContent = `${cfg.name}, госномер ${cfg.plate}`;
    $('protocolDrawer').classList.add('glow-danger');
    $('prTitle').textContent = 'ПРОТОКОЛ';
    $('prSub').textContent = 'об административном правонарушении';
    $('prViolation').textContent = 'езда без ОСАГО (ч. 2 ст. 12.37 КоАП РФ)';
    $('prFine').replaceChildren(coinPill(getPoliceFine(), true));
    $('prSignLabel').textContent = 'Вернуться на\u00A0трассу';
    show('hud', 'protocol');
  };
  const onPoliceCheck: NonNullable<DriveScene['onPoliceCheck']> = () => {
    state = 'policeCheck';
    input.enabled = false;
    audio.setPaused(true);
    $('policeNote').textContent = 'Инспектор проверит полис ОСАГО, и\u00A0вы сможете ехать дальше.';
    show('hud', 'policeCheck');
    $('policeStop').focus({ preventScroll: true });
  };
  const onCaught: NonNullable<DriveScene['onCaught']> = (outcome: CaughtOutcome) => {
    state = 'caught';
    input.enabled = false;
    audio.setPaused(true);
    clearTransientHud();
    updateHud();
    const caughtEl = $('caught');
    const finesList = $('caughtFines');
    const actionBtn = $<HTMLButtonElement>('caughtAction');
    const restartBtn = $<HTMLButtonElement>('caughtRestart');
    caughtEl.classList.toggle('is-fine', !outcome.arrested);

    if (!outcome.arrested) {
      $('caughtClose').hidden = false;
      $('caughtTitle').textContent = 'ПАТРУЛЬ ВАС ДОГНАЛ';
      $('caughtLead').textContent = outcome.catchNo === 1
        ? 'За\u00A0отказ остановиться вам выписали штраф. Погоня обошлась без ДТП, можно ехать дальше.'
        : 'Вы снова не\u00A0остановились по\u00A0требованию инспектора. За\u00A0повторное нарушение штраф выше.';
      const items: HTMLLIElement[] = [];
      const addFineRow = (name: string, art: string, sum: number) => {
        const li = document.createElement('li');
        li.className = 'caught-fine-item';
        const txt = document.createElement('div');
        txt.className = 'caught-fine-text';
        const n = document.createElement('span');
        n.className = 'caught-fine-name';
        n.textContent = name;
        const a = document.createElement('span');
        a.className = 'caught-fine-art';
        a.textContent = art;
        txt.append(n, a);
        li.append(txt, coinPill(sum));
        items.push(li);
      };
      addFineRow(
        outcome.catchNo === 1 ? 'Отказ остановиться по\u00A0требованию инспектора' : 'Повторный отказ остановиться',
        outcome.catchNo === 1 ? 'ч. 2 ст. 12.25 КоАП РФ' : 'ч. 4 ст. 12.25 КоАП РФ',
        outcome.chaseFine,
      );
      if (outcome.noOsagoFine > 0) {
        addFineRow('Езда без ОСАГО', 'ч. 2 ст. 12.37 КоАП РФ', outcome.noOsagoFine);
      }
      finesList.replaceChildren(...items);
      finesList.hidden = false;
      $('caughtArticle').textContent = outcome.catchNo === 1
        ? 'За\u00A0отказ остановиться по\u00A0требованию инспектора штраф составляет от\u00A07\u00A0000 до\u00A010\u00A0000\u00A0₽ (ч. 2 ст. 12.25 КоАП РФ). В\u00A0игре при\u00A0следующем задержании штраф вырастет. При\u00A0третьем задержании или ДТП в\u00A0погоне заезд закончится арестом на\u00A015 суток.'
        : 'За\u00A0повторное нарушение грозит штраф 10\u00A0000\u00A0₽ или лишение прав на\u00A04–6 месяцев (ч. 4 ст. 12.25 КоАП РФ). В\u00A0игре при\u00A0следующем задержании или ДТП в\u00A0погоне вас ждёт арест на\u00A015 суток.';
      actionBtn.hidden = false;
      $('caughtActionLabel').textContent = 'Вернуться на\u00A0трассу';
      restartBtn.hidden = true;
      show('hud', 'caught');
      actionBtn.focus({ preventScroll: true });
    } else {
      $('caughtClose').hidden = true;
      $('caughtTitle').textContent = 'АРЕСТ НА 15 СУТОК';
      $('caughtLead').textContent = outcome.reason === 'crash'
        ? 'Во время погони вы попали в\u00A0ДТП. По\u00A0правилам игры заезд окончен.'
        : 'Патруль догнал вас в\u00A0третий раз. По\u00A0правилам игры заезд окончен.';
      finesList.replaceChildren();
      finesList.hidden = true;
      $('caughtArticle').textContent = 'Арест назначает суд. За\u00A0неповиновение законному требованию полицейского возможны штраф от\u00A02\u00A0000 до\u00A04\u00A0000\u00A0₽, обязательные работы на\u00A040–120 часов или арест до\u00A015 суток (ч. 1 ст. 19.3 КоАП РФ).';
      actionBtn.hidden = true;
      restartBtn.hidden = false;
      show('hud', 'caught');
      restartBtn.focus({ preventScroll: true });
    }
  };
  const onPoliceOk: NonNullable<DriveScene['onPoliceOk']> = () => {
    state = 'policeOk';
    input.enabled = false;
    audio.setPaused(true);
    $('toast').classList.remove('on');
    show('hud', 'policeOk');
    $('policeOkGo').focus({ preventScroll: true });
  };
  $('policeOkGo').addEventListener('click', () => {
    if (state !== 'policeOk') return;
    drive.leavePolice();
    state = 'drive';
    input.enabled = true;
    show('hud');
  });
  $('policeStop').addEventListener('click', () => {
    if (state !== 'policeCheck') return;
    // Возвращаемся в заезд: машина сама плавно съедет на обочину и встанет.
    state = 'drive';
    input.enabled = true;
    show('hud');
    drive.stopAtPolice();
  });
  $('policeCheckClose').addEventListener('click', () => $('policeStop').click());
  $('caughtClose').addEventListener('click', () => {
    if (!$('caughtAction').hidden) $('caughtAction').click();
  });
  const showChaseBanner = (title = 'Вас преследует ДПС!', sub = 'Если замедлитесь, патруль вас догонит') => {
    hideDamagePill();
    const toast = $('toast');
    toast.classList.remove('ok', 'swiping');
    toast.style.removeProperty('--swipe-x');
    toast.style.removeProperty('--swipe-y');
    toast.innerHTML = `<div class="toast-row"><span class="banner-ic">${ICON.siren}</span><div class="banner-content"><div class="banner-title">${title}</div><div class="banner-sub">${sub}</div></div></div>`;
    toast.querySelector('.toast-row')?.append(makeToastCloseBtn(dismissToast));
    toast.classList.add('on', 'is-chase');
  };
  const onChase: NonNullable<DriveScene['onChase']> = () => {
    $('policeFlash').hidden = false;
    clearTimeout(toastTimer);
    showChaseBanner('Вас преследует ДПС!', 'Вы не\u00A0остановились по\u00A0требованию инспектора');
  };
  const onPolicePullUp: NonNullable<DriveScene['onPolicePullUp']> = () => {
    audio.playPoliceChirp();
  };
  $('policeFlee').addEventListener('click', () => {
    if (state !== 'policeCheck') return;
    state = 'drive';
    input.enabled = true;
    show('hud');
    drive.startChase();
  });
  $('caughtAction').addEventListener('click', () => {
    if (state !== 'caught') return;
    $('policeFlash').hidden = true;
    drive.resumeAfterCaught();
    state = 'drive';
    input.clear();
    input.enabled = true;
    show('hud');
    layoutHud();
    clock.update();
  });
  $('caughtRestart').addEventListener('click', () => {
    if (state !== 'caught') return;
    $('policeFlash').hidden = true;
    // #таска: арест даёт возможность зафиксировать себя в таблице рекордов!
    drive.endReason = 'arrest';
    showRunSummary();
  });
  $('prSign').addEventListener('click', () => {
    if (state !== 'protocol') return;
    drive.leavePolice();
    state = 'drive';
    input.clear();
    input.enabled = false;
    show('hud');
  });
  // ——— удары, подбор, обгоны и аудио-отклик ———
  let pulseCoinsTimer = 0;
  let pulseFuelTimer = 0;
  const comboBadge = $('comboBadge');
  const comboBadgeCoins = $('comboBadgeCoins');
  const coinsBox = $('coinsBox');
  const pulseEl = (el: HTMLElement, isCoins: boolean) => {
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    if (isCoins) {
      clearTimeout(pulseCoinsTimer);
      pulseCoinsTimer = window.setTimeout(() => el.classList.remove('pulse'), 320);
    } else {
      clearTimeout(pulseFuelTimer);
      pulseFuelTimer = window.setTimeout(() => el.classList.remove('pulse'), 360);
    }
  };
  const showCombo = (nodes: (string | Node)[], gold = false, ms = 1650) => {
    const el = gold ? comboBadgeCoins : comboBadge;
    const wrapped = nodes.map((n) => {
      if (typeof n !== 'string') {
        if (n instanceof HTMLElement && !n.classList.contains('coin')) n.classList.add('combo-ic');
        return n;
      }
      const sp = document.createElement('span');
      sp.className = 'combo-txt';
      sp.textContent = n;
      return sp;
    });
    el.replaceChildren(...wrapped);
    el.classList.toggle('gold', gold);
    el.classList.add('on');
    if (gold) {
      clearTimeout(comboCoinsTimer);
      comboCoinsTimer = window.setTimeout(() => el.classList.remove('on'), ms);
    } else {
      clearTimeout(comboTimer);
      comboTimer = window.setTimeout(() => el.classList.remove('on'), ms);
    }
  };
  const onPassBy = (e: PassByEvent) => {
    audio.playPassBy(e.side, e.relSpeed);
  };
  const onSafeStreak = (e: SafeStreakEvent) => {
    audio.playSafeStreak();
    pulseEl(coinsBox, true);
    showCombo([coinAmount(`+${e.bonus}`)], true, 2200);
    hideDamagePill();
    const t = $('toast');
    t.classList.remove('is-chase', 'swiping');
    t.style.removeProperty('--swipe-x');
    t.style.removeProperty('--swipe-y');
    t.innerHTML = `<div class="toast-row"><span class="banner-ic">${ICON.thumbsUp}</span><div class="banner-content"><div class="banner-title">${e.days} дней без ДТП</div><div class="banner-sub">Так держать!</div></div></div>`;
    t.querySelector('.toast-row')?.append(makeToastCloseBtn(dismissToast));
    t.classList.add('ok', 'on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { if (state !== 'drive' || !drive?.chase.active) t.classList.remove('on'); }, 3400);
  };
  const onLaneShift = (dir: number) => {
    audio.playLaneShift(dir);
  };
  const onOncomingWarn = (ev: OncomingHornEvent) => {
    audio.playOncomingHorn(ev);
  };
  const onPickup: NonNullable<DriveScene['onPickup']> = (kind, amount) => {
    if (kind === 'coin') {
      audio.playCoin(amount);
      pulseEl(coinsBox, true);
      if (amount >= 3) {
        showCombo([coinAmount(`+${amount}`)], true, 1700);
      }
      return;
    }
    audio.playBattery();
    pulseEl($('fuelBox'), false);
    const zapWrap = document.createElement('span');
    zapWrap.innerHTML = ICON.zap;
    showCombo([zapWrap, `Заряд +${amount}\u00A0%`], false, 1900);
  };
  const onDamage: NonNullable<DriveScene['onDamage']> = ({
    ownDamage,
    healthDamage,
    paidToVictim,
    covered,
    fault,
    pvuCredit,
    knockedMoto,
    headOn,
    debtAfter,
  }) => {
    const t = $('toast');
    t.classList.remove('is-chase', 'swiping');
    t.style.removeProperty('--swipe-x');
    t.style.removeProperty('--swipe-y');
    const row = document.createElement('div');
    row.className = 'toast-row';
    const ic = document.createElement('span');
    ic.className = 'banner-ic';
    ic.innerHTML = covered && !headOn ? ICON.zap : ICON.zapWarn;
    const content = document.createElement('div');
    content.className = 'banner-content';
    const head = document.createElement('div');
    head.className = 'banner-head';
    const title = document.createElement('span');
    title.className = 'banner-title';
    title.textContent = headOn
      ? 'Лобовое столкновение'
      : knockedMoto
        ? 'ДТП с\u00A0мотоциклистом'
        : fault === 'npc'
          ? 'Вас подрезали'
          : 'ДТП по\u00A0вашей вине';
    const pill = $('hudDmgPill');
    pill.textContent = headOn ? '−100%' : `−${ownDamage}%`;
    pill.hidden = false;
    head.append(title);
    const sub = document.createElement('div');
    sub.className = 'banner-sub';
    if (headOn) {
      if (covered) {
        sub.append('По ОСАГО ', coinPill(paidToVictim), ' · С\u00A0вас 0');
      } else {
        sub.append('Списано ', coinPill(paidToVictim));
        if (debtAfter > 0) sub.append(' · Долг ', coinPill(debtAfter));
      }
    } else if (fault === 'npc') {
      sub.textContent = pvuCredit > 0
        ? `Бесплатный ремонт по\u00A0ОСАГО в\u00A0сервисе +${pvuCredit}\u00A0%`
        : 'Нет ОСАГО. Ремонт за\u00A0ваш счёт';
    } else if (knockedMoto) {
      if (covered) {
        sub.append('По ОСАГО ', coinPill(paidToVictim), ' · С\u00A0вас 0');
      } else {
        sub.append('Вы заплатили ', coinPill(paidToVictim), ', из\u00A0них за\u00A0вред здоровью — ', coinPill(healthDamage));
      }
    } else if (covered) {
      sub.append('По ОСАГО ', coinPill(paidToVictim), ' · С\u00A0вас 0');
    } else if (debtAfter > 0) {
      sub.append('Списано ', coinPill(paidToVictim), ' · Долг ', coinPill(debtAfter));
    } else {
      sub.append('Без ОСАГО вы заплатили ', coinPill(paidToVictim));
    }
    content.append(head, sub);
    row.append(ic, content, makeToastCloseBtn(dismissToast));
    t.replaceChildren(row);
    t.classList.toggle('ok', covered && !headOn);
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (state === 'drive' && drive?.chase.active) showChaseBanner();
      else t.classList.remove('on');
      hideDamagePill();
    }, 4200);
  };
  $('stLeave').addEventListener('click', () => {
    if (state !== 'station' || !drive.leaveStation()) return;
    state = 'drive';
    input.clear();
    input.enabled = false;
    show('hud');
  });
  const showRunSummary = () => {
    const endReason: RunTelemetryPayload['endReason'] =
      drive.endReason === 'wreck' ? 'wreck'
        : drive.endReason === 'charge' ? 'charge'
          : drive.endReason === 'arrest' ? 'arrest'
            : 'quit';
    const isHeadOn = drive.endReason === 'wreck' && drive.isHeadOnWreck;
    finishRun();
    const telemetry = buildRunTelemetry(endReason);
    state = 'over';
    input.enabled = false;
    clearTransientHud();
    updateHud();
    $('ovEyebrow').hidden = !isHeadOn;
    $('ovEyebrow').textContent = isHeadOn ? 'Лобовое столкновение · кузов −100\u00A0%' : '';
    $('ovTitle').textContent = endReason === 'wreck' ? 'МАШИНА РАЗБИТА'
      : endReason === 'charge' ? 'БАТАРЕЯ РАЗРЯЖЕНА'
        : endReason === 'arrest' ? 'АРЕСТ НА 15 СУТОК'
          : 'ЗАЕЗД ЗАВЕРШЁН';
    const durationMs = Math.floor(activeRunSeconds * 1000);
    recordSaved = false;
    rankedSummary = undefined;
    recordForm.reset();
    emailFieldWrap.classList.remove('is-error');
    recordStatus.classList.remove('is-error');
    recordEmail.value = lastRecordEmail;
    recordEmail.disabled = false;
    recordForm.hidden = durationMs <= 0;
    recordStatus.hidden = true;
    if (durationMs > 0) {
      const run = rankingRun ?? Promise.resolve(undefined);
      const finished = run.then(async (token) => {
        if (!token) return false;
        await finishRecordRun(token, durationMs, telemetry);
        return true;
      }).catch(() => false);
      const summary = rankedSummary = { durationMs, run, finished, telemetry };
      void run.then((token) => {
        if (summary !== rankedSummary || state !== 'over' || savingRecord) return;
        if (!token) {
          recordEmail.disabled = true;
          recordStatus.hidden = false;
          recordStatus.textContent = 'При\u00A0старте не\u00A0было связи с\u00A0сервером. Этот заезд не\u00A0попадёт в\u00A0рейтинг.';
        }
      });
    }
    $('ovGarage').textContent = 'На\u00A0главную';
    $('ovDaysRow').hidden = false;
    $('ovDays').textContent = formatRecordDays(Math.max(durationMs, drive.totalDays * 1000));
    $('ovCrashes').textContent = String(runCrashes);
    const { osago, kasko, ownVictims, ownService, hadOsago, hadKasko } = drive.payouts;
    $('ovOsagoRow').hidden = !hadOsago || osago <= 0;
    $('ovKaskoRow').hidden = !hadKasko || kasko <= 0;
    $('ovOsago').replaceChildren(coinPill(osago));
    $('ovKasko').replaceChildren(coinPill(kasko));
    $('ovOwnVictims').replaceChildren(coinPill(ownVictims));
    $('ovOwnService').replaceChildren(coinPill(ownService));
    $('ovAgainLabel').textContent = 'Новый заезд';
    const ch = lastKbmChange;
    $('ovKbmRow').hidden = !ch;
    const hasExtraRows = !$('ovOsagoRow').hidden || !$('ovKaskoRow').hidden || !$('ovKbmRow').hidden;
    $('over').classList.toggle('is-compact', hasExtraRows);
    if (ch) $('ovKbm').replaceChildren(...(ch.from === ch.to ? [`класс ${KBM[ch.to].cls} (без изменений)`]
      : [`класс ${KBM[ch.from].cls} → ${KBM[ch.to].cls}`]));
    show('hud', 'over');
  };
  const onEmpty: NonNullable<DriveScene['onEmpty']> = () => {
    if (drive.endReason === 'wreck') {
      state = 'breakdown';
      input.enabled = false;
      clearTransientHud();
      updateHud();
      const cost = drive.assistanceCost;
      const minRepairCost = drive.repairCost(10);
      const minimum = drive.assistanceMinimumCost;
      const kaskoFree = cost === 0;
      const kaskoAgg = Boolean(drive.insurance.kasko && drive.insurance.kaskoAggregateLimit);
      $('breakdownDrawer').classList.toggle('glow-danger', !kaskoFree);
      $('towKaskoBanner').hidden = !kaskoFree;
      $('towKaskoBannerText').textContent = kaskoAgg
        ? 'Каско оплатит эвакуацию в\u00A0пределах лимита'
        : 'Каско оплатит эвакуацию и\u00A0ремонт';
      $('towEyebrow').textContent = drive.isHeadOnWreck ? 'Лобовое столкновение · кузов −100\u00A0%' : 'Поломка на\u00A0трассе';
      $('towWallet').textContent = fmtCoins(drive.coins);
      $('towWalletRow').classList.toggle('debt', drive.coins < 0);
      $('towPrice').replaceChildren(kaskoFree ? '0 по\u00A0каско' : coinPill(cost));
      $('towRepair').replaceChildren(minRepairCost === 0 && drive.insurance.kasko ? '0 по\u00A0каско' : coinPill(minRepairCost));
      const limRow = $('towKaskoLimitRow');
      limRow.hidden = !kaskoAgg;
      if (kaskoAgg) {
        $('towKaskoLimit').replaceChildren(coinPill(drive.kaskoLimitRemaining));
      }
      const call = $<HTMLButtonElement>('towCall');
      call.disabled = minimum > 0 && drive.coins < minimum;
      $('towCallLabel').replaceChildren(...(call.disabled ? ['На\u00A0эвакуацию и\u00A0ремонт нужно ', coinAmount(minimum)]
        : cost === 0 ? ['Вызвать эвакуатор по\u00A0каско'] : ['Вызвать эвакуатор · ', coinAmount(cost)]));
      show('hud', 'breakdown');
      call.disabled ? $('towEnd').focus() : call.focus();
      return;
    }
    showRunSummary();
  };
  const openRenewalFromYearReport = () => {
    if (state !== 'yearReport') return;
    const nextYear = pendingNextYear;
    state = 'renewal';
    ins.kasko = ins.osago = false;
    $('garage').classList.add('is-renewal');
    renderYearEscalation(nextYear);
    drive.setRenewalFraming(true);
    renderedBackdrop = undefined;
    openInsuranceTab();
    renderIns();
    show('garage');
  };
  $('yearReportContinue').addEventListener('click', openRenewalFromYearReport);
  const onYearEnd = () => {
    audio.setPaused(true);
    audio.playYearWin();
    $('policeFlash').hidden = true;
    const closedYear = drive.yearNo;
    const nextYear = closedYear + 1;
    pendingNextYear = nextYear;
    const nextProfile = getYearProfile(nextYear);
    finishRun(true);
    state = 'yearReport';
    input.enabled = false;
    $('yearReportEyebrow').textContent = `Год ${closedYear} · 365 из\u00A0365 дней`;
    $('yearReportTitle').textContent = `ГОД ${closedYear} ПРОЙДЕН!`;
    $('yearKm').textContent = fmtKm(lastTrip.km);
    $('yearCrashes').textContent = String(lastTrip.crashes);
    $('yearCoins').textContent = String(drive.coinsCollected);
    $('yearBonus').textContent = String(YEAR_BONUS);
    const debtRow = $('yearDebtInterestRow');
    debtRow.hidden = lastYearDebtInterest <= 0;
    if (lastYearDebtInterest > 0) {
      $('yearDebtInterestLabel').textContent = `Проценты по\u00A0долгу (ставка ЦБ ${formatCbrRatePct()}\u00A0%)`;
      $('yearDebtInterest').replaceChildren(coinAmount(`−${lastYearDebtInterest}`));
    }
    const change = lastKbmChange;
    $('yearKbmRow').hidden = !change;
    if (change) $('yearKbm').textContent = `${fmtK(KBM[change.from].k)} → ${fmtK(KBM[change.to].k)}`;
    const nextPreview = $('yearNextPreview');
    nextPreview.textContent = drive.chase.active
      ? `Дальше — год ${nextYear} · ${nextProfile.shortTitle} · Погоня продолжается`
      : `Дальше — год ${nextYear} · ${nextProfile.shortTitle}`;
    nextPreview.hidden = false;
    show('yearReport');
    $('yearReportContinue').focus({ preventScroll: true });
  };
  $('towCall').addEventListener('click', async () => {
    const call = $<HTMLButtonElement>('towCall');
    if (state !== 'breakdown' || call.disabled) return;
    call.disabled = true;
    const end = $<HTMLButtonElement>('towEnd');
    end.disabled = true;
    $('towCallLabel').textContent = 'Везём машину в\u00A0сервис…';
    try {
      await fade(true);
      drive.towToService();
    } finally {
      end.disabled = false;
      await fade(false);
    }
  });
  $('towEnd').addEventListener('click', () => {
    if (state === 'breakdown') showRunSummary();
  });
  $('stEnd').addEventListener('click', () => {
    if (state !== 'station' || (drive.health > 0 && drive.fuel > 0)) return;
    drive.endReason = drive.health <= 0 ? 'wreck' : 'charge';
    drive.phase = 'stopped';
    showRunSummary();
  });
  // Сохранение рекорда не должно блокировать выход с итогов.
  const leaveSummary = async (openRecords: boolean) => {
    if (state !== 'over' || savingRecord) return;
    const ok = await saveSummaryRecord().catch(() => false);
    if (!ok && recordEmail.value.trim()) return;
    if (state !== 'over') return;
    state = 'returningHome';
    await fade(true);
    enterGarage();
    await fade(false);
    if (openRecords && recordSaved) openRecordsTab();
  };
  ovAgain.addEventListener('click', () => { void leaveSummary(false); });
  ovGarage.addEventListener('click', () => { void leaveSummary(true); });
  $('overClose').addEventListener('click', () => { void leaveSummary(false); });
  const onCrash: NonNullable<DriveScene['onCrash']> = (e) => {
    audio.playCrash(e.severity, e.side, e.sideSign ?? 0);
    const hit = $('hit');
    hit.style.setProperty('--k', String(e.severity));
    hit.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => hit.classList.remove('on')));
    const activated = !('userActivation' in navigator) || navigator.userActivation.hasBeenActive;
    if (!SHOT && activated && navigator.vibrate) navigator.vibrate(e.side ? 60 : 120);
  };
  addEventListener('keydown', (e) => {
    if (!$('noCoinsModal').inert && e.code === 'Escape') {
      e.preventDefault();
      closeNoCoinsModal();
      return;
    }
    const osagoDialog = $('kbm');
    if (!osagoDialog.inert) {
      if (e.code === 'Escape') {
        e.preventDefault();
        closeKbm();
      } else if (e.key === 'Tab') {
        const controls = [...osagoDialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], summary, [tabindex="0"]')]
          .filter((control) => control.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        const active = document.activeElement;
        if (first && last && (!controls.some((control) => control === active) || active === (e.shiftKey ? first : last))) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
      return;
    }
    if ((state === 'drive' || state === 'pause') && (e.code === 'Escape' || e.code === 'KeyP')) {
      e.preventDefault();
      if (!e.repeat) {
        if (state === 'drive') pause();
        else resume();
      }
      return;
    }
    const focusedControl = e.target instanceof Element &&
      e.target.closest('button, a, input, select, textarea, [contenteditable]');
    if (state === 'station') {
      if (e.defaultPrevented || (focusedControl && e.code !== 'Escape')) return;
      if (e.code === 'Escape' || e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) $('stLeave').click();
      }
      return;
    }
    if (state === 'yearReport' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      openRenewalFromYearReport();
      return;
    }
    if (state === 'over' && e.code === 'Enter' && !focusedControl) {
      $('ovAgain').click();
    }
    if (state === 'protocol' && (e.code === 'Enter' || e.code === 'Space')) $('prSign').click();
    if (state === 'garage' || state === 'renewal') {
      if (focusedControl) return;
      if (e.code === 'Enter' || e.code === 'Space') $('go').click();
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ——— полный экран и веб-приложение ———
  const ua = navigator.userAgent;
  const isIosSafari = (/iP(hone|ad|od)/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua))
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
      && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(ua));
  const iosStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true
    || matchMedia('(display-mode: standalone)').matches;
  const landscape = matchMedia('(orientation: landscape)');
  const showIosHint = () => {
    if (!isIosSafari || iosStandalone || SHOT || lsNum('doroga.iosHintSeen', 0)) return;
    $('iosHint').hidden = !landscape.matches;
  };
  showIosHint();
  landscape.addEventListener('change', showIosHint);
  $('iosHintClose').addEventListener('click', () => {
    $('iosHint').hidden = true;
    lsSet('doroga.iosHintSeen', 1);
  });
  const docEl = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  const fsEnabled = !!(document.fullscreenEnabled || (document as any).webkitFullscreenEnabled);
  const isFs = () => !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
  const enterFs = async (landscape: boolean) => {
    if (!fsEnabled || isFs()) return;
    try {
      await (docEl.requestFullscreen ? docEl.requestFullscreen({ navigationUI: 'hide' }) : docEl.webkitRequestFullscreen?.());
      if (landscape) await (screen.orientation as any)?.lock?.('landscape').catch(() => undefined);
    } catch { /* браузер отказал — играем в окне */ }
  };
  // Главное меню (#garage) и HUD (#hud) строго по Figma: только монеты, звук и пауза (без лишних !SHOT-кнопок).
  $('fsBtn').hidden = true;
  $('fsHud').hidden = true;
  for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => setTimeout(resize, 50));
  if ('serviceWorker' in navigator && !SHOT && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .then((registration) => { void registration.update(); })
    .catch(() => undefined);
}

// Если вкладка открыта давно, она может работать на старой сборке.
// Сравниваем ревизию с build.txt и обновляемся, пока игрок в гараже.
const checkBuild = async () => {
  try {
    const response = await fetch('./build.txt', { cache: 'no-store' });
    if (!response.ok) return;
    const latest = (await response.text()).trim();
    if (!latest || latest === 'dev' || latest === __BUILD_REV__) return;
    if (state !== 'garage' && state !== 'loading') return;
    if (sessionStorage.getItem('doroga.reloadedFor') === latest) return;
    sessionStorage.setItem('doroga.reloadedFor', latest);
    location.reload();
  } catch { /* нет сети — остаёмся на текущей сборке */ }
};
if (!SHOT) {
  setTimeout(() => { void checkBuild(); }, 5000);
  setInterval(() => { void checkBuild(); }, 120000);
}

  $('go').addEventListener('click', () => {
    if (!$('kbm').inert) return;
    if (state === 'renewal') {
      drive.setRenewalFraming(false);
      const isAgg = isNextYearKaskoAggregate();
      const lim = isAgg ? nextYearAggregateLimit() : 0;
      wallet -= insCost();
      lsSet('doroga.wallet', wallet);
      drive.renewInsurance({
        ...ins,
        osagoPrice: osagoPrice(kbm),
        kaskoPrice,
        kaskoAggregateLimit: ins.kasko && isAgg,
        kaskoLimitTotal: ins.kasko && isAgg ? lim : 0,
        kaskoLimitLeft: ins.kasko && isAgg ? lim : 0,
      }, wallet);
      runClosed = false;
      state = 'drive';
      input.clear();
      input.enabled = true;
      clock.update();
      show('hud');
      layoutHud();
      if (drive.chase.active) {
        $('policeFlash').hidden = false;
        clearTimeout(toastTimer);
        showChaseBanner('Погоня продолжается!', 'Если замедлитесь, патруль вас догонит');
      }
      return;
    }
    if (state !== 'garage') return;
    // Не блокируем ориентацию экрана: игрок свободно играет и вертикально (портретный HUD), и горизонтально (landscape HUD).
    if (touchControls.matches) enterFs(false);
    startDrive();
  });
  $('pauseBtn').addEventListener('click', pause);
  let pendingQuality: QualityName | null = null;
  const applyPendingQualityAndResume = async () => {
    if (pendingQuality && pendingQuality !== renderer.quality.name) {
      const q = pendingQuality;
      pendingQuality = null;
      if (!SHOT) {
        $('loading').classList.add('wipe-in');
        loadBar(0.5, 'Применяем графику…');
        show('loading');
        await nextFrame();
      }
      renderer.setQuality(q);
      renderedBackdrop = undefined;
      garageBackdropDirty = true;
      drive?.setShadowMapSize(renderer.quality.shadowMap);
      drive?.setVfxQuality(vfxQualityOf(q));
      if (!SHOT) {
        renderer.render(drive.scene, drive.camera, time);
        await nextFrame();
        $('loading').classList.remove('wipe-in');
      }
    }
    resume();
  };
  $('resume').addEventListener('click', () => { void applyPendingQualityAndResume(); });
  $('pauseClose').addEventListener('click', () => { void applyPendingQualityAndResume(); });
  $('toGarage').addEventListener('click', () => {
    if (state !== 'pause') return;
    pendingQuality = null;
    drive.v = 0;
    drive.phase = 'stopped';
    showRunSummary();
  });

  const markQuality = () => {
    const cur = pendingQuality ?? renderer.quality.name;
    for (const b of $('qualitySeg').querySelectorAll('button')) {
      b.classList.toggle('on', (b as HTMLElement).dataset.q === cur);
    }
  };
  $('qualitySeg').addEventListener('click', (e) => {
    const q = (e.target as HTMLElement).dataset.q as QualityName | undefined;
    if (!q) return;
    pendingQuality = q;
    markQuality();
  });

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const SPEEDO_LEN = 295;
  const speedEl = $('speed'), arcEl = $('speedArc'), odoEl = $('odo'), speedBar = $('speedBar');
  const drums = [...odoEl.querySelectorAll<HTMLElement>('.drum')].reverse();
  const initialDrumCount = drums.length;
  const drumPos = drums.map(() => -1);
  const drumAnimations: (Animation | undefined)[] = [];
  let lastOdo = -1;
  function setOdo(value: number) {
    const v = Math.max(0, value);
    if (v === lastOdo) return;
    const animate = !SHOT && v === lastOdo + 1 && lastOdo >= 0 && !reducedMotion.matches;
    lastOdo = v;
    if (!SHOT) {
      if (v === 0) {
        for (const drum of drums.splice(initialDrumCount)) drum.remove();
        drumPos.length = drumAnimations.length = initialDrumCount;
      }
      while (v >= 10 ** drums.length) {
        const drum = drums[1].cloneNode(true) as HTMLElement;
        drum.style.setProperty('--p', '0');
        odoEl.prepend(drum);
        drums.push(drum);
        drumPos.push(0);
      }
      odoEl.setAttribute('aria-label', formatRecordDays(v * 1000));
    }
    const frac = v % 1;
    for (let i = 0; i < drums.length; i++) {
      const unit = 10 ** i;
      const digit = Math.floor(v / unit) % 10;
      const rolling = i === 0 ? frac : (v % unit) >= unit - 1 ? frac : 0;   // все младшие на «9» — переносим
      const p = Math.round((digit + rolling) * 100) / 100;
      const previous = drumPos[i];
      if (p === previous) continue;
      const drum = drums[i];
      drumAnimations[i]?.cancel();
      drum.style.setProperty('--p', String(p));
      if (animate) {
        // Последний ноль на ленте дублирует первый и даёт прокрутку вперёд через девятку.
        drumAnimations[i] = drum.animate(
          [{ '--p': String(previous) }, { '--p': String(previous === 9 && p === 0 ? 10 : p) }],
          { duration: 240, easing: 'ease-out' },
        );
      }
      drumPos[i] = p;
    }
  }
  setOdo(0);
  let lastSpeed = -1;

  const fuelBox = $('fuelBox'), fuelBar = $('fuelBar'), fuelL = $('fuelL'), coinsEl = $('coins'), banner = $('banner');
  const hpBox = $('hpBox'), hpBar = $('hpBar'), hpVal = $('hpVal'), hudNote = $('hudNote');
  const yearMiniBar = $('yearMiniBar');
  const months = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const dateLabel = $('calendarDate');
  const calMonthEl = $('calendarMonth');
  const calDaysEl = $('calendarDays');
  let chipsKey = '';
  let bannerKey = '';
  let lastFuelPct = -1;
  let lastFuelText = '';
  let lastFuelLow: boolean | undefined;
  let lastCoins = NaN;
  let lastHpPct = -1;
  let lastHpText = '';
  let lastHpLow: boolean | undefined;
  let lastHudNote = '';
  let lastYearPct = -1;
  let lastSeasonAccent = '';
  const setBanner = (
    html: string,
    warn = false,
    ok = false,
    tag: '' | 'service-soon' = '',
    exitIndex: number | null = null,
  ) => {
    const key = `${html}|${warn}|${ok}`;
    if (key === bannerKey && tag === activeBannerTag && exitIndex === activeBannerExitIndex) return;
    bannerKey = key;
    activeBannerTag = tag;
    activeBannerExitIndex = exitIndex;
    if (key !== dismissedBannerKey) dismissedBannerKey = '';
    const visible = !!html && key !== dismissedBannerKey;
    banner.classList.toggle('on', visible);
    banner.classList.toggle('warn', warn);
    banner.classList.toggle('ok', ok);
    if (html) banner.innerHTML = html;
  };
  const neonBanner = (iconHtml: string, title: string, sub = '', badge = '') =>
    `<span class="banner-ic">${iconHtml}</span><div class="banner-content"><div class="banner-head${badge && title.length > 18 ? ' is-compact' : ''}"><span class="banner-title">${title}</span>${badge ? `<span class="white-pill">${badge}</span>` : ''}</div>${sub ? `<div class="banner-sub">${sub}</div>` : ''}</div>`;
  const updateHud = () => {
    const f = drive.fuel / drive.tank;
    const fuelPct = Math.round(f * 1000) / 10;
    if (fuelPct !== lastFuelPct) {
      lastFuelPct = fuelPct;
      fuelBar.style.width = `${fuelPct}%`;
    }
    const fuelText = String(Math.ceil(drive.fuel));
    if (fuelText !== lastFuelText) {
      lastFuelText = fuelText;
      fuelL.textContent = fuelText;
    }
    const fuelLow = f < 0.2;
    if (fuelLow !== lastFuelLow) {
      lastFuelLow = fuelLow;
      fuelBox.classList.toggle('low', fuelLow);
    }
    if (drive.coins !== lastCoins) {
      lastCoins = drive.coins;
      coinsEl.textContent = fmtCoins(drive.coins);
      coinsBox.classList.toggle('debt', drive.coins < 0);
    }
    const yearStep = Math.round(drive.yearProgress * 200);
    if (yearStep !== lastYearPct) {
      lastYearPct = yearStep;
      yearMiniBar.style.transform = `scaleX(${(yearStep / 200).toFixed(3)})`;
    }
    const accent = drive.seasonAccent;
    if (accent !== lastSeasonAccent) {
      lastSeasonAccent = accent;
      yearMiniBar.style.background = accent;
    }
    const yearPrefix = drive.yearNo >= 2 ? `Г${drive.yearNo} · ` : '';
    const monthStr = `${yearPrefix}${months[drive.month]}`;
    const daysStr = `${drive.yearDay} / 365`;
    const curDate = `${monthStr} · ${daysStr}`;
    if (dateLabel.textContent !== curDate) {
      dateLabel.textContent = curDate;
      calMonthEl.textContent = monthStr;
      calDaysEl.textContent = daysStr;
    }
    setOdo(drive.totalDays);
    const hp = drive.health / 100;
    const hpPct = Math.round(hp * 1000) / 10;
    if (hpPct !== lastHpPct) {
      lastHpPct = hpPct;
      hpBar.style.width = `${hpPct}%`;
    }
    const hpText = String(Math.round(drive.health));
    if (hpText !== lastHpText) {
      lastHpText = hpText;
      hpVal.textContent = hpText;
    }
    const hpLow = hp < 0.35;
    if (hpLow !== lastHpLow) {
      lastHpLow = hpLow;
      hpBox.classList.toggle('low', hpLow);
    }
    const ck = `${drive.insurance.kasko}${drive.insurance.osago}`;
    if (ck !== chipsKey) {
      chipsKey = ck;
      $('insChips').innerHTML = (drive.insurance.kasko ? '<i>КАСКО</i>' : '') + (drive.insurance.osago ? '<i>ОСАГО</i>' : '');
    }
    const ph = drive.phase;
    const daysFor = (meters: number) => Math.max(1, Math.round((meters / Math.max(10, drive.v)) * drive.daysPerSecond));
    const inDaysBadge = (days: number) => {
      const mod100 = days % 100;
      const mod10 = days % 10;
      const word = mod100 >= 11 && mod100 <= 14 ? 'ДНЕЙ' : mod10 === 1 ? 'ДЕНЬ' : mod10 >= 2 && mod10 <= 4 ? 'ДНЯ' : 'ДНЕЙ';
      return `ЧЕРЕЗ ${days} ${word}`;
    };
    const nextEx = drive.world.path.nextExit(drive.s);
    const toExit = nextEx.s0 - drive.s, toStation = nextEx.sStop - drive.s;
    const toPolice = drive.policeS !== null && drive.policeFine === 0 && !drive.chase.offered ? drive.policeS - drive.s : Infinity;
    const pz = drive.policeZoneState;
    const toPoliceDays = Number.isFinite(toPolice) ? daysFor(toPolice) : Infinity;
    if (drive.policeS === null || pz === 'none') announcedPoliceS = null;
    else if (pz === 'approach' && toPolice > 0 && toPoliceDays <= POLICE_SOON_DAYS) announcedPoliceS = drive.policeS;
    if (pz === 'protocol' || ph === 'protocol') {
      setBanner(neonBanner(ICON.siren, 'Проверка ДПС', 'Инспектор проверяет документы'), true);
    } else if (pz === 'waiting_dps') {
      setBanner(neonBanner(ICON.siren, 'Ждём патруль ДПС', 'Патруль подъезжает для проверки'), true);
    } else if (pz === 'stopping_rear' || ph === 'policeIn') {
      setBanner(neonBanner(ICON.siren, 'Останавливаемся', 'Проверка документов ДПС'), true);
    } else if (ph === 'drive' && pz === 'in_zone_brake') {
      setBanner(neonBanner(
        ICON.siren,
        'Нажмите тормоз!',
        touchControls.matches ? 'Нажмите кнопку «СТОП»' : 'Нажмите S, ↓ или Пробел',
      ), false, true);
    } else if (ph === 'drive' && pz === 'near_off_shoulder') {
      setBanner(neonBanner(
        ICON.siren,
        'Остановитесь у\u00A0ДПС',
        'Перестройтесь на\u00A0правую обочину в\u00A0зону',
      ), true);
    } else if (ph === 'drive' && pz === 'approach' && toPolice > 0 && (toPoliceDays <= POLICE_SOON_DAYS || announcedPoliceS === drive.policeS)) {
      setBanner(neonBanner(
        ICON.siren,
        'Вас останавливает ДПС',
        'Съезжайте на\u00A0обочину и\u00A0тормозите',
        inDaysBadge(toPoliceDays),
      ), true);
    } else if (ph === 'pitIn' || (ph === 'drive' && drive.lane === 2)) {
      setBanner(neonBanner(ICON.zap, 'Заезжаем в\u00A0сервис', `${touchControls.matches ? 'Смахните влево' : 'Нажмите ←'}, чтобы вернуться на\u00A0обочину`), false);
    } else if (ph === 'refuel') {
      setBanner(neonBanner(ICON.zap, 'Вы в\u00A0автосервисе', 'Здесь можно зарядить и\u00A0починить машину'), false);
    } else if (drive.waitingToMerge) {
      setBanner(neonBanner(ICON.zap, 'Ждём, пока освободится полоса'), false);
    } else if (ph === 'pitOut' || ph === 'policeOut') {
      setBanner(neonBanner(ICON.zap, 'Возвращаемся на\u00A0трассу'), false);
    } else if (ph === 'empty') {
      setBanner(neonBanner(ICON.zapWarn, 'Батарея разряжена'), true);
    } else if (ph === 'wrecked') {
      setBanner(drive.isHeadOnWreck ? '' : neonBanner(ICON.zapWarn, 'Машина больше не\u00A0на\u00A0ходу'), true);
    } else if (ph === 'drive' && drive.onOncomingSide) {
      setBanner(neonBanner(ICON.siren, 'Вы на\u00A0встречной полосе!', 'Вернитесь на\u00A0свою сторону дороги'), true);
    } else if (ph === 'drive' && drive.upcomingTransition) {
      const tr = drive.upcomingTransition;
      if (tr.to === 'twoway4' && tr.from === 'oneway3') setBanner(neonBanner(ICON.siren, 'Впереди встречное движение', 'Держитесь правой стороны'), true);
      else if (tr.to === 'twoway2') setBanner(neonBanner(ICON.siren, 'Дорога сужается', 'Правая полоса заканчивается'), true);
      else setBanner(neonBanner(ICON.zap, 'Дорога расширяется', 'Впереди по\u00A0две полосы в\u00A0каждую сторону'), false);
    } else if (ph === 'drive' && toStation > 30) {
      const toExitDays = daysFor(Math.max(0, toExit));
      if (drive.exitOpen) {
        if (dismissedServiceSoonExit === nextEx.index) dismissedServiceSoonExit = null;
        const pvuPct = Math.round(drive.availablePvuRepair);
        const urgent = hp < 0.35 || f < 0.25;
        const onRightShoulder = drive.lane === 4;
        const enterSub = pvuPct > 0
          ? (onRightShoulder
            ? `${touchControls.matches ? 'Смахните вправо ещё раз' : 'Нажмите → ещё раз'}. Ремонт по\u00A0ОСАГО +${pvuPct}\u00A0%`
            : `Сверните вправо. Ремонт по\u00A0ОСАГО +${pvuPct}\u00A0%`)
          : (onRightShoulder
            ? `${touchControls.matches ? 'Смахните вправо ещё раз' : 'Нажмите → ещё раз'}`
            : 'Сверните на\u00A0правую обочину, затем ещё раз вправо');
        setBanner(neonBanner(
          urgent ? ICON.zapWarn : ICON.zap,
          urgent ? 'Пора на\u00A0сервис!' : 'Съезд в\u00A0сервис открыт',
          urgent
            ? (pvuPct > 0 ? `Сверните вправо. Ремонт по\u00A0ОСАГО +${pvuPct}\u00A0%` : 'Сверните на\u00A0правую обочину')
            : enterSub,
        ), urgent);
      } else if (toExit > -40 && toExitDays <= SERVICE_SOON_DAYS && dismissedServiceSoonExit !== nextEx.index) {
        const pvuPct = Math.round(drive.availablePvuRepair);
        const urgent = hp < 0.35 || f < 0.25;
        const soonSub = pvuPct > 0
          ? `Держитесь правее. Ремонт по\u00A0ОСАГО +${pvuPct}\u00A0%`
          : 'Чтобы заехать, держитесь правее';
        setBanner(neonBanner(
          urgent ? ICON.zapWarn : ICON.zap,
          'Скоро автосервис',
          soonSub,
          inDaysBadge(toExitDays),
        ), urgent, false, 'service-soon', nextEx.index);
      } else {
        setBanner('');
      }
    } else {
      setBanner('');
    }
    const pvuNotePct = Math.round(drive.availablePvuRepair);
    let note = '';
    let noteClass = '';
    if (ph === 'drive' && pvuNotePct > 0) {
      note = `Ремонт по\u00A0ОСАГО +${pvuNotePct}\u00A0%`;
      noteClass = 'pvu-ready';
    }
    const noteKey = `${note}|${noteClass}`;
    if (noteKey !== lastHudNote) {
      lastHudNote = noteKey;
      hudNote.textContent = note;
      hudNote.classList.toggle('goal-ready', noteClass === 'goal-ready');
      hudNote.classList.toggle('pvu-ready', noteClass === 'pvu-ready');
      hudNote.classList.toggle('debt-note', noteClass === 'debt-note');
    }
  };

  $('tripBar').parentElement!.hidden = true;
  odoEl.querySelector('.dot')?.remove();
  drums[0].classList.replace('tenth', 'units');
  $('odoGoal').textContent = 'дн.';
  const frame = (dt: number) => {
    time += dt;
    if (state === 'pause' || state === 'over' || state === 'yearReport' || state === 'renewal' || state === 'policeCheck' || state === 'caught') {
      if (audio.isDrivingActive) audio.setPaused(true);
      if (renderedBackdrop !== state || renderer.hasPendingResize()) {
        renderer.render(drive.scene, drive.camera, time);
        renderedBackdrop = state;
      }
      return;
    }
    renderedBackdrop = undefined;
    if (state === 'garage' || state === 'loading') {
      if (audio.isDrivingActive) audio.setPaused(true);
      if (startingDrive && state === 'loading') return;
      if (garage) {
        garage.update(dt);
        renderer.render(garage.scene, garage.camera, time);
      } else if (drive && (garageBackdropDirty || renderer.hasPendingResize())) {
        renderer.render(drive.scene, drive.camera, time);
        garageBackdropDirty = false;
      }
      return;
    }
    if (state === 'station' || state === 'protocol' || state === 'policeOk' || state === 'breakdown') {
      // мир живёт: трафик едет мимо, машина стоит
      audio.setPaused(true);
      drive.update(dt, { throttle: 0, brake: 0, laneShift: 0 }, time);
      updateHud();
    }
    if (state === 'drive') {
      // Тот же предел шага, что и у физики (50 мс), иначе просадка FPS разгоняет дни.
      if (drive.countingProgress && !drive.waitingToMerge) activeRunSeconds += Math.min(dt, 1 / 20) * drive.daysPerSecond;
      input.poll();
      drive.update(dt, { throttle: input.throttle, brake: input.brake, hardBrake: input.hardBrake, laneShift: input.take() }, time);
      // Перепроверяем state и phase ПОСЛЕ drive.update(): внутри могли сработать onYearEnd / onPoliceCheck / onStation!
      const stillDriving = state === 'drive' && (
        drive.phase === 'drive' || drive.phase === 'intro' ||
        drive.phase === 'pitIn' || drive.phase === 'pitOut' ||
        drive.phase === 'policeIn' || drive.phase === 'policeOut' ||
        drive.phase === 'empty' || drive.phase === 'wrecked' ||
        drive.phase === 'caught'
      );
      if (stillDriving) {
        audio.updateDrive(
          true,
          drive.v,
          input.throttle,
          drive.braking,
          drive.shoulderFactor,
          drive.snowFactor,
          drive.chase.active || drive.phase === 'caught',
          drive.lateralIntensity,
          drive.phase === 'empty',
          drive.hardBraking,
        );
        drive.syncSpatialAudio(audio, true);
      } else {
        audio.setPaused(true);
      }
      updateHud();
      if (drive.phase === 'drive' && !input.enabled) input.enabled = true;
      if (drive.phase === 'drive') hintTimer += dt;
      if (hintTimer > 7 && !hintSeen) {
        $('ctrlHint').classList.add('hide');
        $('touchHint').classList.add('hide');
        hintSeen = true;
        lsSet('doroga.hintSeen', 1);
      }
      // Нейтральная условная шкала темпа 0–100 (без км/ч и без «красной зоны» превышения)
      const paceFrac = Math.min(1, drive.speedKmh / Math.max(1, cfg.maxSpeedKmh));
      const pace = Math.round(paceFrac * 100);
      if (pace !== lastSpeed) {
        lastSpeed = pace;
        speedEl.textContent = String(pace);
        arcEl.style.strokeDashoffset = String(SPEEDO_LEN * (1 - paceFrac));
        speedBar.style.width = `${pace}%`;
      }
      setOdo(drive.totalDays);
      const yp = drive.yearNo >= 2 ? `Г${drive.yearNo} · ` : '';
      const mStr = `${yp}${months[drive.month]}`;
      const dStr = `${drive.yearDay} / 365`;
      const date = `${mStr} · ${dStr}`;
      if (dateLabel.textContent !== date) {
        dateLabel.textContent = date;
        calMonthEl.textContent = mStr;
        calDaysEl.textContent = dStr;
      }
    }
    renderer.render(drive.scene, drive.camera, time);
  };

  if (SHOT && garage) {
    const [{ runShot }, scene, readyCar] = await Promise.all([import('./shot'), prepareDrive(), ensureCar()]);
    scene.attachCar(readyCar, cfg);
    scene.reset(true);
    garage.attachCar(readyCar);
    const setTestWallet = (coins: number) => {
      wallet = coins;
      lsSet('doroga.wallet', wallet);
      renderIns();
    };
    const openTestRenewal = (nextYear: number, coins = 50, health = 100, prevHadKasko = false, crashYears = 0) => {
      wallet = coins;
      lsSet('doroga.wallet', wallet);
      drive.health = health;
      renewalPrevHadKasko = prevHadKasko;
      renewalRepairPrice = drive.repairPrice;
      kaskoCrashYears = crashYears;
      kaskoPrice = getKaskoStartPrice();
      for (let i = 0; i < crashYears; i++) kaskoPrice = calcNextKaskoPrice(kaskoPrice, 1);
      state = 'renewal';
      ins.kasko = ins.osago = false;
      $('garage').classList.add('is-renewal');
      renderYearEscalation(nextYear);
      drive.setRenewalFraming(true);
      renderedBackdrop = undefined;
      openInsuranceTab();
      renderIns();
      show('garage');
    };
    let uiDriveMode: '' | 'summer' | 'winter' = '';
    const ensureUiDrive = async (winter: boolean) => {
      const want = winter ? 'winter' : 'summer';
      if (uiDriveMode !== want) {
        await startDrive(true, winter ? 1200 : 260);
        scene.setCalendarOverride(winter ? 0 : 6, 15, true);
        scene.setSnow(winter);
        scene.v = 34;
        scene.fuel = 74;
        scene.health = 82;
        scene.coins = 48;
        scene.insurance.osago = true;
        scene.insurance.kasko = true;
        for (let i = 0; i < 8; i++) frame(1 / 60);
        uiDriveMode = want;
      } else {
        state = 'drive';
        show('hud');
      }
      $('policeFlash').hidden = true;
      $('toast').classList.remove('on', 'ok', 'is-chase');
      $('comboBadge').classList.remove('on');
      $('comboBadgeCoins').classList.remove('on');
      setBanner('');
      layoutHud();
      updateHud();
    };
    const showUiState = async (id: string) => {
      $('policeFlash').hidden = true;
      $('toast').classList.remove('on', 'ok', 'is-chase');
      $('comboBadge').classList.remove('on');
      $('comboBadgeCoins').classList.remove('on');
      setBanner('');
      if (id === 'loading') {
        state = 'loading';
        loadBar(0.68, 'Готовим трассу…');
        show('loading');
        return;
      }
      if (
        id === 'garage_insurance' || id === 'garage_osago_selected' || id === 'menu_kasko' || id === 'menu_both' || id === 'menu_muted'
        || id === 'garage_black' || id === 'garage_records_empty' || id === 'garage_records_full'
        || id === 'kbm_lesson' || id === 'kbm_kt' || id === 'kbm_kbm' || id === 'kbm_kvs' || id === 'kbm_km' || id === 'kbm_ko' || id === 'kbm_ks'
        || id === 'kbm_why' || id === 'no_coins_modal'
      ) {
        uiDriveMode = '';
        wallet = id === 'no_coins_modal' ? 2 : (id === 'menu_both' ? 100 : 40);
        kbm = KBM_START;
        ins.osago = id === 'garage_osago_selected' || id === 'menu_both';
        ins.kasko = id === 'menu_kasko' || id === 'menu_both';
        audio.setMuted(id === 'menu_muted');
        syncAudioUI();
        applyCarColor(id === 'garage_black' ? 'black' : 'white');
        enterGarage(true);
        applyLivery();
        renderIns();
        if (id === 'garage_insurance' || id === 'garage_osago_selected' || id === 'menu_kasko' || id === 'menu_both' || id === 'menu_muted' || id === 'garage_black') {
          openInsuranceTab();
        } else if (id === 'no_coins_modal') {
          openInsuranceTab();
          openNoCoinsModal('Каско', kaskoPrice);
        } else if (id === 'garage_records_empty') {
          openRecordsTab();
          $('recordsEmpty').hidden = false;
          $('recordsScroll').hidden = true;
        } else if (id === 'garage_records_full') {
          openRecordsTab();
          $('recordsEmpty').hidden = true;
          $('recordsScroll').hidden = false;
          renderRecordsList([
            { id: 1, display: maskEmail('98541527@KIASREPabsolutins.ru'), daysText: '1 831 день' },
            { id: 2, display: maskEmail('sergeich@absolutins.ru'), daysText: '990 дней' },
            { id: 3, display: maskEmail('driver.pro@mail.ru'), daysText: '701 день' },
            { id: 4, display: maskEmail('petr@yandex.ru'), daysText: '700 дней' },
            { id: 5, display: maskEmail('kometa.gt@gmail.com'), daysText: '604 дня' },
            { id: 6, display: maskEmail('ab@ins.ru'), daysText: '530 дней' },
            { id: 7, display: maskEmail('master.road@absolutins.ru'), daysText: '511 дней' },
          ]);
        } else if (id === 'kbm_lesson' || id === 'kbm_kt' || id === 'kbm_kbm' || id === 'kbm_kvs' || id === 'kbm_km' || id === 'kbm_ko' || id === 'kbm_ks') {
          openKbm(null);
          const stepMap: Record<string, number> = { kbm_lesson: 0, kbm_kt: 1, kbm_kbm: 2, kbm_kvs: 3, kbm_km: 4, kbm_ko: 5, kbm_ks: 6 };
          lessonIndex = stepMap[id] ?? 0;
          renderOsagoCard();
        } else if (id === 'kbm_why') {
          lastKbmChange = { from: 3, to: 1 };
          lastKbmClaims = 1;
          openKbmWhy($('kbmWhy'));
        }
        frame(1 / 60);
        return;
      }
      if (id === 'garage_renewal_damaged') {
        uiDriveMode = '';
        audio.setMuted(false);
        syncAudioUI();
        await ensureUiDrive(false);
        openTestRenewal(2, 55, 62, false);
        frame(1 / 60);
        return;
      }
      if (
        id === 'hud_summer' || id === 'hud_winter' || id === 'hud_gas_mobile' || id === 'hud_police_siren'
        || id === 'hud_service_soon' || id === 'hud_service_enter' || id === 'hud_service_open'
        || id === 'hud_damage' || id === 'hud_streak' || id === 'hud_toasts' || id === 'hud_ctrl_hint'
      ) {
        audio.setMuted(false);
        syncAudioUI();
        await ensureUiDrive(id === 'hud_winter');
        const showCtrlHint = id === 'hud_ctrl_hint';
        $('ctrlHint').classList.toggle('hide', !showCtrlHint);
        $('touchHint').classList.toggle('hide', !showCtrlHint);
        $('touchHint').classList.toggle('force-show', showCtrlHint);
        $('hudDmgPill').hidden = true;
        scene.policeS = null;
        scene.policeFine = 0;
        scene.chase.offered = false;
        scene.fuel = 90;
        scene.health = 100;
        frame(1 / 60);
        $('toast').classList.remove('on', 'ok', 'is-chase');
        $('comboBadge').classList.remove('on');
        $('comboBadgeCoins').classList.remove('on');
        const pedGas = $('pedGas');
        pedGas.classList.toggle('collapsed', id !== 'hud_gas_mobile');
        pedGas.classList.toggle('on', id === 'hud_gas_mobile');
        pedGas.style.setProperty('--g', id === 'hud_gas_mobile' ? '0.9' : '0');
        const gasFill = pedGas.querySelector<HTMLElement>('.gas-fill');
        if (gasFill) gasFill.style.height = id === 'hud_gas_mobile' ? '85%' : '0%';
        const gasNum = pedGas.querySelector<HTMLElement>('.gas-val b');
        if (gasNum) gasNum.textContent = id === 'hud_gas_mobile' ? '90' : '0';
        setBanner('');
        if (id === 'hud_police_siren') {
          $('policeFlash').hidden = false;
          setBanner(neonBanner(ICON.siren, 'Впереди пост ДПС', 'Приготовьте полис ОСАГО', 'ЧЕРЕЗ 14 ДНЕЙ'), true);
          showChaseBanner('Вас преследует ДПС!', 'Если замедлитесь, патруль вас догонит');
        } else if (id === 'hud_service_soon') {
          setBanner(neonBanner(ICON.zap, 'Скоро автосервис', 'Чтобы заехать, держитесь правее', 'ЧЕРЕЗ 14 ДНЕЙ'), false);
        } else if (id === 'hud_service_enter') {
          setBanner(neonBanner(ICON.zap, 'Заезжаем в\u00A0сервис', 'Нажмите ←, чтобы вернуться на\u00A0обочину'), false);
        } else if (id === 'hud_service_open') {
          setBanner(neonBanner(ICON.zapWarn, 'Пора на\u00A0сервис!', 'Сверните на\u00A0правую обочину'), true);
        } else if (id === 'hud_damage') {
          onDamage({
            ownDamage: 18,
            thirdPartyDamage: 12,
            healthDamage: 0,
            paidToVictim: 12,
            covered: false,
            fault: 'player',
            pvuCredit: 0,
            knockedMoto: false,
            headOn: false,
            debtAfter: 12,
          });
          clearTimeout(toastTimer);
        } else if (id === 'hud_streak') {
          const t = $('toast');
          t.classList.remove('is-chase');
          t.innerHTML = `<div class="toast-row"><span class="banner-ic">${ICON.thumbsUp}</span><div class="banner-content"><div class="banner-title">60 дней без ДТП</div><div class="banner-sub">Так держать!</div></div></div>`;
          t.querySelector('.toast-row')?.append(makeToastCloseBtn(dismissToast));
          t.classList.add('ok', 'on');
        } else if (id === 'hud_toasts') {
          const zapWrap = document.createElement('span');
          zapWrap.innerHTML = ICON.zap;
          showCombo([zapWrap, 'Заряд +6\u00A0%'], false, 60000);
          showCombo([coinAmount('+3')], true, 60000);
        }
        return;
      }
      audio.setMuted(id === 'pause_muted');
      syncAudioUI();
      await ensureUiDrive(false);
      if (id === 'pause' || id === 'pause_muted') {
        pause();
        audio.setMuted(id === 'pause_muted');
        syncAudioUI();
      } else if (id === 'police_check') {
        scene.insurance.osago = false;
        onPoliceCheck();
      } else if (id === 'police_ok') {
        scene.insurance.osago = true;
        onPoliceOk();
      } else if (id === 'protocol_normal' || id === 'protocol_debt') {
        scene.insurance.osago = false;
        scene.coins = id === 'protocol_debt' ? -5 : 32;
        scene.policePaid = id === 'protocol_debt' ? 3 : getPoliceFine();
        onPolice();
      } else if (id === 'caught_fine') {
        onCaught({ arrested: false, catchNo: 1, chaseFine: 10, noOsagoFine: 8, totalFine: 18, debtAfter: 0, chaseCrashes: 0, reason: 'first_fine' });
      } else if (id === 'caught_arrest') {
        onCaught({ arrested: true, catchNo: 3, chaseFine: 0, noOsagoFine: 0, totalFine: 0, debtAfter: 0, chaseCrashes: 1, reason: 'crash' });
      } else if (id === 'station_default' || id === 'station_nocoins' || id === 'station_repair_pvu' || id === 'station_charge') {
        scene.health = id === 'station_repair_pvu' ? 54 : 29;
        scene.fuel = id === 'station_repair_pvu' ? 38 : 29;
        scene.coins = (id === 'station_nocoins' || id === 'station_charge') ? 0 : 26;
        scene.insurance.kasko = false;
        scene.insurance.osago = id === 'station_repair_pvu';
        (scene as unknown as { osagoRepairCredit: number }).osagoRepairCredit = id === 'station_repair_pvu' ? 20 : 0;
        onStation('repair');
        updateStation();
      } else if (id === 'breakdown_paid' || id === 'breakdown_kasko') {
        scene.health = 0;
        scene.endReason = 'wreck';
        (scene as unknown as { headOnWreck: boolean }).headOnWreck = id === 'breakdown_paid';
        scene.insurance.kasko = id === 'breakdown_kasko';
        scene.coins = id === 'breakdown_kasko' ? 12 : 4;
        onEmpty();
      } else if (id === 'over_default' || id === 'over_nick_ok' || id === 'over_nick_err' || id === 'over_total' || id === 'over_record') {
        const isFigmaOver = id === 'over_default' || id === 'over_nick_ok' || id === 'over_nick_err';
        scene.endReason = id === 'over_total' ? 'wreck' : 'charge';
        (scene as unknown as { headOnWreck: boolean }).headOnWreck = id === 'over_total';
        scene.payouts.hadOsago = !isFigmaOver;
        scene.payouts.hadKasko = id === 'over_total';
        scene.payouts.osago = isFigmaOver ? 0 : 36;
        scene.payouts.kasko = id === 'over_total' ? 24 : 0;
        scene.payouts.ownVictims = isFigmaOver ? 30 : 12;
        scene.payouts.ownService = isFigmaOver ? 50 : 8;
        runCrashes = id === 'over_total' ? 2 : 0;
        activeRunSeconds = isFigmaOver ? 16 : (id === 'over_record' ? 142 : 0);
        lastKbmChange = isFigmaOver ? null : { from: 3, to: 2 };
        showRunSummary();
        if (isFigmaOver || id === 'over_record') {
          rankedSummary = undefined;
          if (isFigmaOver) $('ovTitle').textContent = 'ЗАЕЗД ЗАВЕРШЁН';
          recordForm.hidden = false;
          recordEmail.disabled = false;
          recordEmail.value = id === 'over_default' ? '' : (id === 'over_nick_err' ? 'bad-email' : 'driver@absolutins.ru');
          $('emailFieldWrap').classList.toggle('is-error', id === 'over_nick_err');
          if (id === 'over_nick_err') {
            recordStatus.textContent = 'Проверьте адрес почты или оставьте поле пустым.';
            recordStatus.classList.add('is-error');
            recordStatus.hidden = false;
          } else {
            recordStatus.classList.remove('is-error');
            recordStatus.hidden = true;
          }
        }
      } else if (id === 'year_report_debt') {
        state = 'yearReport';
        input.enabled = false;
        $('yearReportEyebrow').textContent = 'Год 1 · 365 из\u00A0365 дней';
        $('yearReportTitle').textContent = 'ГОД 1 ПРОЙДЕН!';
        $('yearKm').textContent = '148,5 км';
        $('yearCrashes').textContent = '1';
        $('yearCoins').textContent = '64';
        $('yearBonus').textContent = String(YEAR_BONUS);
        $('yearDebtInterestRow').hidden = false;
        $('yearDebtInterestLabel').textContent = `Проценты по\u00A0долгу (ставка ЦБ ${formatCbrRatePct()}\u00A0%)`;
        $('yearDebtInterest').replaceChildren(coinPill('−4'));
        $('yearKbmRow').hidden = false;
        $('yearKbm').textContent = '1,17 → 1,00';
        const nextPreview = $('yearNextPreview');
        nextPreview.textContent = `Дальше — год 2 · ${getYearProfile(2).shortTitle}`;
        nextPreview.hidden = false;
        show('yearReport');
      }
      frame(1 / 60);
    };
    await runShot(SHOT, { renderer, garage, drive: scene, audio, input, frame, startDrive, enterGarage, setTestWallet, openTestRenewal, showUiState });
    return;
  }

  // Главное меню открывается мгновенно со статичной ключевой иллюстрацией из Figma;
  // тяжёлая 3D-сцена загружается по нажатию «Поехали» через голубую шторку «ЗАГРУЗКА…».
  enterGarage();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && state === 'garage') {
      ins.kasko = false;
      ins.osago = false;
      renderIns();
    }
  });
  // Подгружаем настройки цен/штрафов из админки (при недоступности бэкенда остаются дефолты).
  if (!SHOT) {
    void loadRuntimeConfig().then(() => {
      if (state === 'garage') {
        kaskoPrice = getKaskoStartPrice();
        renderIns();
      }
    });
    void ensureCar().catch(() => undefined);
  }
  // Экспорт телеметрии рендера для авто-QA (draw calls, triangles, resolution, DRS).
  (window as unknown as { __perfStats?: () => ReturnType<Renderer['getStats']> }).__perfStats = () => renderer.getStats();
  // Плавный DRS (Dynamic Resolution Scaling) держит ~60 FPS; при долгой просадке < 32 FPS понижаем пресет на шаг.
  // Всегда вызывается ДО frame(), а фактический ресайз выполняется в начале renderer.render() — 0 чёрных вспышек!
  let fpsWindow = 0, fpsFrames = 0, slowSeconds = 0, fastSeconds = 0, drsCooldown = 0, qualityNoticeShown = false;
  const adaptQuality = (elapsed: number) => {
    if (SHOT || params.has('q') || !elapsed || state !== 'drive' || drive?.phase !== 'drive') return;
    drsCooldown = Math.max(0, drsCooldown - elapsed);
    fpsWindow += elapsed;
    fpsFrames++;
    if (fpsWindow < 0.75) return;
    const fps = fpsFrames / fpsWindow;
    fpsWindow = 0;
    fpsFrames = 0;
    if (fps < 46) {
      fastSeconds = 0;
      const curDrs = renderer.getDrsScale();
      if (drsCooldown <= 0 && curDrs > 0.70) {
        renderer.setDrsScale(curDrs - 0.06);
        drsCooldown = 2.5;
      }
      slowSeconds = fps < 32 ? slowSeconds + 1 : 0;
    } else if (fps > 58) {
      slowSeconds = 0;
      fastSeconds++;
      if (drsCooldown <= 0 && fastSeconds >= 4 && renderer.getDrsScale() < 1.0) {
        renderer.setDrsScale(renderer.getDrsScale() + 0.04);
        drsCooldown = 3.0;
        fastSeconds = 0;
      }
    } else {
      slowSeconds = 0;
      fastSeconds = 0;
    }
    if (slowSeconds < 4 || renderer.quality.name === 'low') return;
    const next: QualityName = renderer.quality.name === 'high' ? 'medium' : 'low';
    renderer.setQuality(next, false);
    drive?.setShadowMapSize(renderer.quality.shadowMap);
    drive?.setVfxQuality(vfxQualityOf(next));
    markQuality();
    slowSeconds = 0;
    if (!qualityNoticeShown) {
      qualityNoticeShown = true;
      notify('Мы снизили качество графики, чтобы игра не\u00A0тормозила');
    }
  };
  renderer.gl.setAnimationLoop((t) => {
    clock.update(t);
    const elapsed = Math.max(0, clock.getDelta());
    adaptQuality(elapsed);
    frame(Math.min(elapsed, 0.1));
  });

  // Выгрузка страницы: гасим цикл и освобождаем GPU-ресурсы (bfcache не трогаем).
  const teardown = () => {
    audio.dispose();
    renderer.gl.setAnimationLoop(null);
    pmrem?.dispose();
    pmrem = undefined;
    drive?.dispose();
    garage?.dispose();
    drive = undefined as unknown as DriveScene;
    renderer.dispose();
  };
  addEventListener('pagehide', (event) => {
    if ((event as PageTransitionEvent).persisted) return;
    teardown();
  });
}

main().catch((e) => {
  console.error(e);
  loadBar(1, 'Ошибка: ' + (e?.message || e));
});
