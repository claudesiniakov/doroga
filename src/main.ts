import * as THREE from 'three';
import './style.css';
import './interface.css';
import './home.css';
import cars from './cars.json';
import { Renderer, detectQuality, QualityName } from './render';
import type { CarConfig, CarModel, CarPaintPreset } from './loft';
import { buildVette, preloadKometaModel } from './car-vette';
import { preloadDpsModel, preloadDpsOfficerModel, preloadTrafficPack } from './traffic-models';
import { preloadMountainPanoramas, preloadFoliageKit, preloadEnvKit } from './props';
import { onBrandTexturesReady } from './brand/insurance-livery';
import { generateDriveTexturesAsync } from './textures';
import { KBM, KBM_START, loadKbm, saveKbm, osagoPrice, osagoFactors, kbmNext, fmtK } from './kbm';
import type { GarageScene } from './garage';
import type { DriveScene, SafeStreakEvent, CaughtOutcome } from './drive';
import type { PassByEvent } from './traffic';
import { START_COINS, YEAR_BONUS, DAYS_PER_SECOND, CHARGE_PRICE, KASKO, POLICE_FINE, calcDebtInterest, formatCbrRatePct, setCbrRatePct } from './drive-rules';
import { loadCbrKeyRate } from './cbr';
import { getYearProfile } from './year-rules';
import { Input } from './input';
import { GameAudio, type OncomingHornEvent } from './audio';
import { ICON } from './icons';
import { OSAGO_LESSON } from './osago-lesson';
import { finishRecordRun, formatRecordDays, loadRecords, MAX_NICKNAME_LENGTH, saveRecord, startRecordRun } from './records';
import { checkNickname } from '../server/nickname-rules.mjs';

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
  amount.append(String(value), icon);
  return amount;
};

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // служебный режим для автоматических снимков
if (SHOT) document.documentElement.classList.add('shot');

const screens = ['loading', 'garage', 'hud', 'pause', 'station', 'breakdown', 'over', 'kbm', 'protocol', 'yearReport', 'policeCheck', 'policeOk', 'caught'] as const;
const modalScreens = ['pause', 'station', 'breakdown', 'over', 'protocol', 'policeCheck', 'policeOk', 'caught'];
function show(...ids: string[]) {
  for (const s of screens) $(s).classList.toggle('show', ids.includes(s));
  $('hud').classList.toggle('has-modal', ids.some((id) => modalScreens.includes(id)));
  $('garage').inert = !ids.includes('garage') || ids.includes('kbm');
  $('kbm').inert = !ids.includes('kbm');
}
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function loadBar(p: number, text?: string) {
  $('loadbar').style.width = `${Math.round(p * 100)}%`;
  if (text) $('loadtext').textContent = text;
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
  const volSlider = $<HTMLInputElement>('volSlider');
  const volVal = $('volVal');
  const muteBtns = [$('muteBtn'), $('muteHud'), $('pauseMute')];
  const syncAudioUI = () => {
    const off = audio.muted || audio.volume <= 0.001;
    const pct = Math.round((audio.muted ? 0 : audio.volume) * 100);
    volSlider.value = String(Math.round(audio.volume * 100));
    volVal.textContent = `${pct}%`;
    for (const btn of muteBtns) {
      btn.innerHTML = off ? ICON.soundOff : ICON.soundOn;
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
  const notify = (text: string) => {
    const toast = $('toast');
    const line = document.createElement('div');
    line.textContent = text;
    toast.replaceChildren(line);
    toast.classList.remove('ok');
    toast.classList.add('on');
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => toast.classList.remove('on'), 3200);
  };
  renderer.onContextLost = () => {
    if (state === 'drive') pause();
    notify('Графика перезапускается, игра поставлена на паузу');
  };
  renderer.onContextRestored = () => {
    garageBackdropDirty = true;
    renderer.resize();
    notify('Графика восстановлена');
  };
  let pmrem: THREE.PMREMGenerator | undefined = new THREE.PMREMGenerator(renderer.gl);
  if (!SHOT) {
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
  let car: CarModel;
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
    garage.attachCar(car);
  }
  loadBar(0.35, 'Прокладываем трассу…');
  await nextFrame();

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
        onStation, onPolice, onPoliceCheck, onPoliceOk, onCaught, onPickup, onDamage,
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
  let kaskoPrice = lsNum('doroga.kaskoPrice', KASKO);
  const fmtKm = (km: number) => `${km.toFixed(1).replace('.', ',')} км`;
  const updateEconomyUI = () => {
    $('walletTop').textContent = fmtCoins(wallet);
    $('walletCard').textContent = fmtCoins(wallet);
    document.querySelector('#garage .wallet-top')?.classList.toggle('debt', wallet < 0);
    document.querySelector('#garage .startcoins')?.classList.toggle('debt', wallet - insCost() < 0);
    $('go').textContent = state === 'renewal'
      ? (ins.osago || ins.kasko ? 'Продолжить путь' : 'Продолжить без страховки') : 'Поехать';
  };

  const ownRecordKey = 'doroga.ownTimeRecords';
  const recordNicknameKey = 'doroga.recordNickname';
  let lastRecordNickname = '';
  const ownRecords = new Set<number>();
  try { lastRecordNickname = localStorage.getItem(recordNicknameKey) ?? ''; } catch { /* нет хранилища */ }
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
  let rankedSummary: { durationMs: number; run: Promise<string | undefined>; finished: Promise<boolean> } | undefined;
  let savingRecord = false;
  let recordLoad = 0;
  const recordForm = $<HTMLFormElement>('recordForm');
  const recordNickname = $<HTMLInputElement>('recordNickname');
  const ovAgain = $<HTMLButtonElement>('ovAgain');
  const ovGarage = $<HTMLButtonElement>('ovGarage');
  const recordStatus = $('recordStatus');
  recordNickname.maxLength = MAX_NICKNAME_LENGTH;
  const isValidRecordNickname = (nickname: string) => checkNickname(nickname).ok;
  recordNickname.addEventListener('input', () => {
    const nickname = recordNickname.value.trim();
    if (!isValidRecordNickname(nickname) || nickname === lastRecordNickname) return;
    lastRecordNickname = nickname;
    lsSet(recordNicknameKey, nickname);
  });
  let latestRecordRow: HTMLTableRowElement | undefined;
  const scrollToLatestRecord = () => {
    const row = latestRecordRow;
    const box = $('recordsScroll');
    if (!row || box.hidden) return;
    const rowRect = row.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const top = box.scrollTop + (rowRect.top - boxRect.top) - box.clientHeight / 2 + rowRect.height / 2;
    box.scrollTop = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
  };
  const renderRecords = async () => {
    const request = ++recordLoad;
    const status = $('recordsEmpty');
    status.textContent = 'Загружаем общие рекорды…';
    status.hidden = false;
    const scroll = $('recordsScroll');
    scroll.hidden = true;
    try {
      const records = await loadRecords();
      if (request !== recordLoad) return;
      status.textContent = 'Здесь будут результаты завершённых заездов.';
      status.hidden = records.length > 0;
      scroll.hidden = records.length === 0;
      const rows = records.map(({ id, nickname, durationMs }, index) => {
        const row = document.createElement('tr');
        for (const cell of [String(index + 1), nickname, formatRecordDays(durationMs)]) {
          row.insertCell().textContent = cell;
        }
        if (id === lastOwnRecordId) {
          row.classList.add('own-record', 'last-record');
          const label = document.createElement('span');
          label.className = 'own-record-label';
          label.textContent = 'Ваш последний заезд';
          row.cells[1].append(' ', label);
        } else if (ownRecords.has(id)) {
          row.classList.add('own-record');
          const label = document.createElement('span');
          label.className = 'own-record-label';
          label.textContent = 'Ваш заезд';
          row.cells[1].append(' ', label);
        }
        return row;
      });
      latestRecordRow = rows.find((row) => row.classList.contains('last-record'));
      $('recordsBody').replaceChildren(...rows);
      const slide = document.querySelector('#slides .slide[data-name="Рекорды"]');
      if (slide?.classList.contains('active')) requestAnimationFrame(() => scrollToLatestRecord());
    } catch {
      if (request === recordLoad) status.textContent = 'Общие рекорды пока недоступны.';
    }
  };
  const saveSummaryRecord = async () => {
    const summary = rankedSummary;
    const nickname = recordNickname.value.trim();
    if (!summary || recordSaved || recordNickname.disabled || !nickname) return true;
    recordStatus.hidden = false;
    const verdict = checkNickname(nickname);
    if (!verdict.ok) {
      recordStatus.textContent = `${verdict.reason}. Придумайте другой ник.`;
      recordNickname.focus();
      return false;
    }
    savingRecord = true;
    recordNickname.disabled = ovAgain.disabled = ovGarage.disabled = true;
    recordStatus.textContent = 'Сохраняем результат…';
    try {
      const run = await summary.run;
      if (!run) {
        recordStatus.textContent = 'Сервер рекордов был недоступен при старте заезда.';
        return true;
      }
      if (!await summary.finished) await finishRecordRun(run, summary.durationMs);
      const { place, id } = await saveRecord(nickname, run);
      if (place <= 100) {
        ownRecords.add(id);
        lsSet(ownRecordKey, [...ownRecords]);
      }
      lastOwnRecordId = id;
      lsSet('doroga.lastTimeRecord', id);
      recordSaved = true;
      recordStatus.textContent = place <= 100 ? `Результат сохранён. Место №${place}.`
        : `Результат сохранён. Место №${place} в общем рейтинге.`;
      return true;
    } catch (error) {
      const reason = error instanceof Error && error.message ? error.message : '';
      recordStatus.textContent = reason
        ? `${reason}. Придумайте другой ник или очистите поле, чтобы выйти.`
        : 'Не удалось сохранить результат. Повторите попытку или очистите поле ника, чтобы выйти.';
      recordNickname.focus();
      return false;
    } finally {
      savingRecord = false;
      recordNickname.disabled = ovAgain.disabled = ovGarage.disabled = false;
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
      `<button type="button" id="home-tab-${i}" data-i="${i}" role="tab" aria-controls="home-slide-${i}">${slide.dataset.name}</button>`).join('');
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
    const insuranceIndex = slides.findIndex((slide) => slide.dataset.name === 'Страховка');
    openInsuranceTab = () => markSlide(insuranceIndex);
    openInsuranceTab();
    const recordsIndex = slides.findIndex((slide) => slide.dataset.name === 'Рекорды');
    openRecordsTab = () => { markSlide(recordsIndex); requestAnimationFrame(() => scrollToLatestRecord()); };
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

  // В альбомной ориентации спидометр-полоса ставится ровно между чипами и месяцем.
  const speedoEl = document.querySelector('.speedo') as HTMLElement;
  const landscapeHud = matchMedia('(max-height: 500px) and (orientation: landscape)');
  const layoutHud = () => {
    if (!landscapeHud.matches) {
      speedoEl.style.left = '';
      speedoEl.style.right = '';
      return;
    }
    const left = document.querySelector('.hud-left')!.getBoundingClientRect();
    const month = $('calendarPill').getBoundingClientRect();
    const pad = 12;
    speedoEl.style.left = `${Math.round(left.right + pad)}px`;
    speedoEl.style.right = `${Math.round(innerWidth - month.left + pad)}px`;
  };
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
    $('yearEscBadge').textContent = `Год ${profile.year}`;
    $('yearEscTitle').textContent = profile.shortTitle;
    const items = profile.bullets.map((b) => {
      const li = document.createElement('li');
      const ic = document.createElement('span');
      ic.className = 'year-esc-ic';
      ic.innerHTML = ICON[b.icon];
      const txt = document.createElement('span');
      txt.textContent = b.text;
      li.append(ic, txt);
      return li;
    });
    $('yearEscList').replaceChildren(...items);
  };

  const enterGarage = () => {
    audio.setPaused(true);
    void renderRecords();
    if (garage) garage.attachCar(car);
    else drive?.previewRoad(car, cfg, previewLeft());
    garageBackdropDirty = true;
    $('garage').classList.remove('is-renewal');
    $('homeMode').hidden = true;
    $('yearEscalation').hidden = true;
    $('yearGoalCard').hidden = false;
    $('insuranceHeading').textContent = 'Страховка на год';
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
        $('loading').classList.add('starting-drive');
        loadBar(0.15, 'Готовим заезд…');
        show('loading');
        await nextFrame();
      }
      await prepareDrive();
      drive.attachCar(car, cfg);
      // Страховки оплачиваются только после успешной подготовки поездки.
      const startCoins = Math.max(0, wallet - insCost());
      drive.insurance = { ...ins, osagoPrice: osagoPrice(kbm) };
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
      $('policeFlash').hidden = true;
      runClosed = false;
      activeRunSeconds = 0;
      setOdo(0);
      runCrashes = 0;
      rankingRun = startRecordRun().catch(() => undefined);
      state = 'drive';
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
      $('go').textContent = 'Повторить выезд';
    } finally {
      $('loading').classList.remove('starting-drive');
      startingDrive = false;
    }
  };

  // Скидка по КБМ начисляется только за безаварийный страховой период, завершившийся сменой года.
  let kbm = loadKbm();
  // Равные стартовые условия: старые сохранения кошелька, КБМ и цены КАСКО не используем.
  kbm = KBM_START;
  wallet = START_COINS;
  kaskoPrice = KASKO;
  saveKbm(kbm);
  lsSet('doroga.wallet', wallet);
  lsSet('doroga.kaskoPrice', kaskoPrice);
  let runClosed = true;
  let lastKbmChange: { from: number; to: number } | null = null;
  let lastKbmClaims = 0;
  let lastYearDebtInterest = 0;
  let renewalPrevHadKasko = false;
  let renewalRepairPrice = 2;
  let lastTrip = { finished: false, km: 0, crashes: 0, reward: 0, num: 1 };
  const finishRun = (renewing = false) => {
    if (runClosed) return;
    $('policeFlash').hidden = true;
    runClosed = true;
    // итог поездки: кошелёк и статистика
    const finished = drive.endReason === 'year';
    const km = drive.tripDone / 1000;
    lastTrip = { finished, km, crashes: drive.crashes, reward: 0, num: trip };
    runCrashes += drive.crashes;
    if (finished) trip++;
    if (renewing) {
      // Год внутри заезда: долг переносится в новый год с процентом по ключевой ставке ЦБ РФ, КБМ пересчитывается.
      renewalPrevHadKasko = drive.insurance.kasko;
      renewalRepairPrice = drive.repairPrice;
      const afterBonus = drive.coins + YEAR_BONUS;
      lastYearDebtInterest = calcDebtInterest(afterBonus);
      wallet = afterBonus - lastYearDebtInterest;
      if (drive.insurance.osago) {
        const claims = drive.atFaultCrashes;
        // Настоящая таблица КБМ: 0 ДТП по вашей вине — класс лучше, каждое виновное ДТП опускает по таблице.
        const to = kbmNext(kbm, claims);
        lastKbmChange = { from: kbm, to };
        lastKbmClaims = claims;
        kbm = to;
        saveKbm(kbm);
      } else lastKbmChange = null;
    } else {
      // Заезд закончен: кошелёк и КБМ возвращаются к стартовым.
      wallet = START_COINS;
      kbm = KBM_START;
      kaskoPrice = KASKO;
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
  portrait.addEventListener('change', (event) => {
    if (touchControls.matches && event.matches) pause();
  });
  input.onCamera = () => drive?.toggleCamera();

  // ——— страховки (покупаются перед заездом из стартовых монет) ———
  const ins = { kasko: false, osago: false };
  try { Object.assign(ins, JSON.parse(localStorage.getItem('doroga.ins') || '{}')); } catch { /* нет хранилища */ }
  function insCost() { return (ins.kasko ? kaskoPrice : 0) + (ins.osago ? osagoPrice(kbm) : 0); }
  // ливрея страховщика — при любой купленной страховке (видна сразу в гараже и в поездке)
  function applyLivery() {
    car.setLivery?.(ins.kasko || ins.osago);
    garageBackdropDirty = true;
  }
  // цвет кузова (белый / чёрный)
  let carColor: CarPaintPreset = 'white';
  try {
    const savedCol = localStorage.getItem('doroga.carColor');
    if (savedCol === 'black' || savedCol === 'white') carColor = savedCol;
  } catch { /* нет хранилища */ }
  const applyCarColor = (preset: CarPaintPreset) => {
    carColor = preset;
    car.setPaintColor?.(preset);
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
    kaskoBtn.disabled = kaskoLocked;
    kaskoBtn.classList.toggle('locked', kaskoLocked);
    $('kaskoOption').classList.toggle('locked', kaskoLocked);
    const kaskoBadge = $('kaskoNeedBadge');
    kaskoBadge.hidden = !kaskoLocked;
    if (kaskoBlockedByDamage) {
      kaskoBadge.textContent = `кузов ${Math.round(drive.health)} % · нужен ремонт`;
    } else if (kaskoLocked) {
      kaskoBadge.textContent = `нужно ещё ${kaskoNeed}`;
    }
    const repairBar = $('kaskoRepairBar');
    repairBar.hidden = !kaskoBlockedByDamage;
    if (kaskoBlockedByDamage) {
      const q = drive.renewalRepairQuote(renewalRepairPrice);
      $('kaskoRepairNote').textContent = q.pvuPct > 0 && q.cost === 0
        ? `Есть направление ОСАГО (+${q.pvuPct} %)`
        : 'КАСКО откроется после ремонта';
      const repBtn = $<HTMLButtonElement>('kaskoRepairBtn');
      const canRepair = wallet >= q.cost;
      repBtn.disabled = !canRepair;
      if (q.cost === 0) {
        repBtn.replaceChildren('Починить по ОСАГО');
      } else if (canRepair) {
        repBtn.replaceChildren('Починить · ', coinAmount(q.cost));
      } else {
        repBtn.replaceChildren('Нужно ', coinAmount(q.cost));
      }
    }
    $('kaskoPrice').textContent = String(kaskoPrice);
    $('insKasko').classList.toggle('on', ins.kasko);
    $('insOsago').classList.toggle('on', ins.osago);
    $('insKasko').setAttribute('aria-pressed', String(ins.kasko));
    $('insOsago').setAttribute('aria-pressed', String(ins.osago));
    $('osagoPrice').textContent = String(oPrice);
    $('osagoOption').classList.toggle('locked', osagoLocked);
    const needBadge = $('osagoNeedBadge');
    needBadge.hidden = !osagoLocked;
    if (osagoLocked) needBadge.textContent = `нужно ещё ${osagoNeed}`;
    const bundleCost = oPrice + kaskoPrice;
    const goalCard = $('yearGoalCard');
    const showGoal = state !== 'renewal';
    goalCard.hidden = !showGoal;
    if (showGoal) {
      const safeWallet = Math.max(0, wallet);
      const done = safeWallet >= bundleCost;
      goalCard.classList.toggle('done', done);
      $('yearGoalLabel').textContent = done ? 'Хватает на ОСАГО + КАСКО' : 'ОСАГО + КАСКО ко 2-му году';
      $('yearGoalVal').textContent = `${Math.min(safeWallet, bundleCost)} / ${bundleCost}`;
      $('yearGoalBar').style.width = `${Math.min(100, Math.round((safeWallet / Math.max(1, bundleCost)) * 100))}%`;
    }
    const change = lastKbmChange && lastKbmChange.from !== lastKbmChange.to ? lastKbmChange : null;
    $('kbmNow').replaceChildren('Ваш КБМ: ', String(fmtK(KBM[kbm].k)), ' · класс ', KBM[kbm].cls);
    if (change) {
      $('kbmNow').append(` · за год: ${fmtK(KBM[change.from].k)} → ${fmtK(KBM[change.to].k)}`);
    }
    $('kbmWhy').hidden = !change;
    $('startCoins').textContent = fmtCoins(wallet - insCost());
    applyLivery();
    updateEconomyUI();
    try { localStorage.setItem('doroga.ins', JSON.stringify({ kasko: ins.kasko, osago: ins.osago })); } catch { /* нет хранилища */ }
  }
  const lessonKey = 'doroga.osagoLessonSeen';
  let lessonSeen = false;
  try { lessonSeen = localStorage.getItem(lessonKey) === '1'; } catch { /* нет хранилища */ }
  let firstLaunchLessonOpened = false;
  let lessonIndex = 0;
  let kbmTrigger: HTMLElement | null = null;
  const lesson = $('osagoLesson');
  const kbmReference = $('osagoKbmTable');
  const referenceTable = $('osagoLessonTable');
  const lessonDetails = $<HTMLDetailsElement>('osagoDetails');
  const lessonBack = $<HTMLButtonElement>('osagoBack');
  const lessonNext = $<HTMLButtonElement>('osagoNext');
  const formatFactor = (factor: number) => String(factor).replace('.', ',');

  const renderKbmTable = () => {
    $('kbmBody').innerHTML = KBM.map((r, i) =>
      `<tr class="${i === kbm ? 'cur' : ''}"><td class="c">${r.cls}</td><td>${fmtK(r.k)}</td>` +
      r.next.map((n) => `<td class="n">${KBM[n].cls}</td>`).join('') + '</tr>').join('');
  };

  const renderOsagoCard = () => {
    const card = OSAGO_LESSON[lessonIndex];
    lesson.hidden = false;
    $('kbmTitle').textContent = 'Как рассчитывается стоимость ОСАГО?';
    $('osagoCount').textContent = `${lessonIndex + 1} / ${OSAGO_LESSON.length}`;
    const factors = document.createDocumentFragment();
    OSAGO_LESSON.forEach(({ factor }, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `osago-factor${index === lessonIndex ? ' current' : ''}`;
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
    $('osagoGameValue').replaceChildren('В игре · ', lessonIndex === 0 ? coinAmount(example) : `${card.factor} = ${example}`);
    lessonBack.disabled = lessonIndex === 0;
    lessonNext.textContent = lessonIndex === OSAGO_LESSON.length - 1 ? 'Понятно' : 'Далее';
    referenceTable.replaceChildren();
    lessonDetails.open = false;
    const isKbm = card.factor === 'КБМ';
    kbmReference.hidden = !isKbm;
    referenceTable.hidden = !card.table;
    lessonDetails.hidden = !isKbm && !card.table;
    if (isKbm) {
      $('osagoTableTitle').textContent = 'Таблица КБМ';
    } else if (card.table) {
      $('osagoTableTitle').textContent = card.table.title;
      const table = document.createElement('table');
      table.className = 'kbm-table';
      table.setAttribute('aria-label', card.table.title);
      const head = table.createTHead().insertRow();
      for (const label of card.table.headers) {
        const column = document.createElement('th');
        column.scope = 'col';
        column.textContent = label;
        head.append(column);
      }
      const body = table.createTBody();
      for (const values of card.table.rows) {
        const row = body.insertRow();
        for (const value of values) row.insertCell().textContent = value;
      }
      referenceTable.append(table);
    }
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
      ? 'За прошлый страховой год не было ДТП, поэтому класс стал лучше.'
      : `За прошлый год было ${claims} ДТП — класс изменился по таблице КБМ.`;
    const detail = change
      ? ` Было: класс ${KBM[change.from].cls}, КБМ ${fmtK(KBM[change.from].k)}, ОСАГО ${osagoPrice(change.from)}. Стало: класс ${KBM[change.to].cls}, КБМ ${fmtK(KBM[change.to].k)}, ОСАГО ${osagoPrice(change.to)}.`
      : '';
    $('kbmWhyBody').textContent = `${reason}${detail} КБМ пересчитывается раз в страховой год по таблице: без ДТП класс растёт, каждое ДТП опускает его по таблице (до класса «М»). Когда заезд заканчивается, КБМ сбрасывается к начальному классу 3.`;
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
  $('insKasko').addEventListener('click', () => { ins.kasko = !ins.kasko; renderIns(); });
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
    if (insCost() + osagoPrice(kbm) > wallet) return;
    ins.osago = true;
    renderIns();
  });
  $('kbmLink').addEventListener('click', () => openKbm($('kbmLink')));
  $('kbmWhy').addEventListener('click', () => openKbmWhy($('kbmWhy')));
  $('kbmWhyOk').addEventListener('click', closeKbm);
  $('osagoSkip').addEventListener('click', closeKbm);
  lessonBack.addEventListener('click', () => {
    lessonIndex--;
    renderOsagoCard();
    if (lessonBack.disabled) lessonNext.focus();
  });
  lessonNext.addEventListener('click', () => {
    if (lessonIndex + 1 === OSAGO_LESSON.length) closeKbm();
    else { lessonIndex++; renderOsagoCard(); }
  });
  $('kbmClose').addEventListener('click', closeKbm);
  renderIns();

  // ——— автосервис: ремонт и зарядка ———
  let stationService: 'repair' | 'charge' = 'repair';
  const updateStation = () => {
    const repair = stationService === 'repair';
    for (const [id, active] of [['stRepairTab', repair], ['stChargeTab', !repair]] as const) {
      const tab = $(id);
      tab.classList.toggle('on', active);
      tab.setAttribute('aria-pressed', String(active));
    }
    const canLeave = drive.fuel > 0 && drive.health > 0;
    const leave = $<HTMLButtonElement>('stLeave');
    leave.disabled = !canLeave;
    leave.textContent = canLeave ? 'Уехать'
      : drive.health <= 0 ? 'Для выезда нужен ремонт' : 'Для выезда нужен заряд';
    $('stEnd').hidden = canLeave;
    const full = $<HTMLButtonElement>('stFull'), ten = $<HTMLButtonElement>('stTen');
    const spendable = Math.max(0, drive.coins);
    $('stCoins').textContent = fmtCoins(drive.coins);
    $('stEyebrow').textContent = 'Автосервис';
    if (repair) {
      $('stTitle').textContent = 'Отремонтировать?';
      $('stTank').textContent = String(Math.round(drive.health));
      $('stUnit').textContent = '%';
      $('stTankBar').style.width = `${drive.health}%`;
      $('stBarWrap').classList.add('hp');
      const kasko = drive.insurance.kasko;
      const pvuPct = Math.round(drive.availablePvuRepair);
      $('stPvuRow').hidden = pvuPct <= 0;
      if (pvuPct > 0) $('stPvuVal').textContent = `+${pvuPct} % бесплатно`;
      $('stPrice').replaceChildren(...(kasko ? ['по КАСКО — бесплатно'] : [coinAmount(drive.repairPrice), ' за 10 %']));
      const need = Math.max(0, 100 - drive.health);
      const paidNeed = Math.max(0, need - pvuPct);
      const canPaidPct = kasko ? paidNeed : Math.min(paidNeed, Math.floor(spendable / drive.repairPrice) * 10);
      const canPct = Math.min(need, pvuPct + canPaidPct);
      const fullCost = drive.repairCost(canPct);
      full.disabled = canPct <= 0;
      full.replaceChildren(...(need <= 0 ? ['Машина целая']
        : canPct <= 0 ? ['Не хватает монет']
          : fullCost === 0
            ? [pvuPct > 0 && !kasko ? `По ОСАГО +${Math.round(canPct)} %` : 'Полный ремонт · бесплатно']
            : [canPct < need ? `Ремонт +${Math.round(canPct)} % · ` : 'Полный ремонт · ', coinAmount(fullCost)]));
      if (!kasko && pvuPct > 0 && canPaidPct > 0) {
        ten.disabled = false;
        ten.replaceChildren(`По ОСАГО +${pvuPct} %`);
        ten.style.display = '';
      } else {
        ten.disabled = canPct <= 0;
        ten.replaceChildren('+10 % · ', kasko || pvuPct >= 10 ? 'бесплатно' : coinAmount(drive.repairPrice));
        ten.style.display = need > 10 && canPct > 0 && !(pvuPct > 0 && !kasko && canPaidPct === 0) ? '' : 'none';
      }
    } else {
      $('stPvuRow').hidden = true;
      $('stTitle').textContent = 'Зарядить батарею?';
      $('stTank').textContent = String(Math.round(drive.fuel));
      $('stUnit').textContent = '%';
      $('stTankBar').style.width = `${drive.fuel}%`;
      $('stBarWrap').classList.remove('hp');
      $('stPrice').replaceChildren(coinAmount(CHARGE_PRICE), ' за 10 %');
      const need = Math.max(0, 100 - drive.fuel);
      const canPct = Math.min(need, Math.floor(spendable / CHARGE_PRICE) * 10);
      full.disabled = canPct <= 0;
      full.replaceChildren(...(need <= 0 ? ['Батарея полная']
        : canPct <= 0 ? ['Не хватает монет']
          : [canPct < need ? `Заряд · +${canPct} % за ` : 'Полный заряд · ', coinAmount(drive.chargeCost(canPct))]));
      ten.disabled = canPct <= 0;
      ten.replaceChildren('+10 % · ', coinAmount(CHARGE_PRICE));
      ten.style.display = need > 10 && canPct > 0 ? '' : 'none';
    }
  };
  const onStation: NonNullable<DriveScene['onStation']> = () => {
    stationService = drive.health <= 0 ? 'repair' : drive.fuel <= 0 ? 'charge' : 'repair';
    state = 'station';
    input.enabled = false;
    updateStation();
    show('hud', 'station');
  };
  const buyService = (full: boolean) => {
    if (state !== 'station') return;
    let got = 0;
    if (stationService === 'repair') {
      const pvuPct = Math.round(drive.availablePvuRepair);
      const stepPct = !full && !drive.insurance.kasko && pvuPct > 0 ? pvuPct : (full ? 100 : 10);
      got = drive.repair(stepPct);
    } else {
      got = drive.charge(full ? 100 : 10);
    }
    if (got > 0) audio.playService();
    updateStation();
  };
  $('stRepairTab').addEventListener('click', () => { stationService = 'repair'; updateStation(); });
  $('stChargeTab').addEventListener('click', () => { stationService = 'charge'; updateStation(); });
  $('stFull').addEventListener('click', () => buyService(true));
  $('stTen').addEventListener('click', () => buyService(false));
  // ——— ДПС: протокол за езду без ОСАГО ———
  const onPolice: NonNullable<DriveScene['onPolice']> = () => {
    state = 'protocol';
    input.enabled = false;
    const n = String(Math.floor(1000000 + Math.random() * 8999999));
    $('prNum').textContent = `77 ДР № ${n}`;
    $('prPlace').textContent = `трасса, ${(drive.odometer / 1000).toFixed(1).replace('.', ',')} км`;
    $('prCar').textContent = `${cfg.name}, г/н ${cfg.plate}`;
    if (drive.insurance.osago) {
      // Полис в порядке: протокол не составляется, штрафа нет.
      $('prTitle').textContent = 'ПРОВЕРКА';
      $('prSub').textContent = 'документов';
      $('prViolation').textContent = 'полис ОСАГО действует, нарушений нет';
      $('prFine').textContent = 'нет';
      $('prSign').replaceChildren('Продолжить');
    } else {
      $('prTitle').textContent = 'ПРОТОКОЛ';
      $('prSub').textContent = 'об административном правонарушении';
      $('prViolation').textContent = 'управление без полиса ОСАГО — ч. 2 ст. 12.37 КоАП РФ';
      const fine = $('prFine');
      fine.replaceChildren('штраф ', coinAmount(POLICE_FINE));
      if (drive.coins < 0) {
        if (drive.policePaid > 0) fine.append(' · списано ', coinAmount(drive.policePaid));
        const debtLine = document.createElement('span');
        debtLine.className = 'p-debt';
        debtLine.append('Нечем платить. Вы должны: ', coinAmount(Math.abs(drive.coins)));
        fine.append(debtLine);
      } else {
        fine.append(' · списано со счёта');
      }
      $('prSign').replaceChildren('Подписать протокол');
    }
    show('hud', 'protocol');
  };
  const onPoliceCheck: NonNullable<DriveScene['onPoliceCheck']> = () => {
    state = 'policeCheck';
    input.enabled = false;
    audio.setPaused(true);
    $('policeNote').textContent = drive.insurance.osago
      ? 'ОСАГО действует — инспектор проверит полис и пожелает счастливого пути.'
      : 'Полиса ОСАГО нет. Остановитесь для протокола — попытка уехать приведёт к погоне.';
    show('hud', 'policeCheck');
    $('policeStop').focus({ preventScroll: true });
  };
  const onCaught: NonNullable<DriveScene['onCaught']> = (outcome: CaughtOutcome) => {
    state = 'caught';
    input.enabled = false;
    audio.setPaused(true);
    $('policeFlash').hidden = true;
    $('toast').classList.remove('on');
    setBanner('');
    updateHud();
    const caughtEl = $('caught');
    const finesList = $('caughtFines');
    const actionBtn = $<HTMLButtonElement>('caughtAction');
    const restartBtn = $<HTMLButtonElement>('caughtRestart');
    caughtEl.classList.toggle('is-fine', !outcome.arrested);

    if (!outcome.arrested) {
      $('caughtEyebrow').textContent = `Задержание ${outcome.catchNo} из 3`;
      $('caughtTitle').textContent = 'Патруль остановил вас';
      $('caughtLead').textContent = outcome.catchNo === 1
        ? 'Полицейские приняли решение отпустить вас со штрафами (ДТП в погоне не было):'
        : 'Полицейские приняли решение отпустить вас с повышенным штрафом за повторное нарушение:';
      const items: HTMLLIElement[] = [];
      const liChase = document.createElement('li');
      const chaseLabel = outcome.catchNo === 1
        ? 'Неостановка по требованию инспектора (ч. 2 ст. 12.25 КоАП РФ): '
        : 'Повторная неостановка (ч. 4 ст. 12.25 КоАП РФ): ';
      liChase.append(chaseLabel, Object.assign(document.createElement('b'), { textContent: '' }));
      liChase.lastElementChild!.replaceChildren(coinAmount(outcome.chaseFine));
      items.push(liChase);
      if (outcome.noOsagoFine > 0) {
        const liOsago = document.createElement('li');
        liOsago.append('Отдельно — управление без полиса ОСАГО (ч. 2 ст. 12.37 КоАП РФ): ', Object.assign(document.createElement('b'), { textContent: '' }));
        liOsago.lastElementChild!.replaceChildren(coinAmount(outcome.noOsagoFine));
        items.push(liOsago);
      }
      if (outcome.debtAfter > 0) {
        const liDebt = document.createElement('li');
        const debtSpan = document.createElement('span');
        debtSpan.className = 'p-debt';
        debtSpan.append('Нечем платить. Долг на счёте: ', coinAmount(outcome.debtAfter));
        liDebt.append(debtSpan);
        items.push(liDebt);
      }
      finesList.replaceChildren(...items);
      finesList.hidden = false;
      $('caughtArticle').textContent = outcome.catchNo === 1
        ? 'По ч. 2 ст. 12.25 КоАП РФ за первичную неостановку без аварий назначают штраф 7 000–10 000 ₽. При повторном задержании штраф вырастет, а при 3-м или ДТП в погоне — арест 15 суток.'
        : 'По ч. 4 ст. 12.25 КоАП РФ за повторный отказ остановиться грозит штраф 10 000 ₽ или лишение прав на 4–6 мес. Следующее задержание (3-е) или любое ДТП в погоне — 15 суток и конец заезда.';
      actionBtn.hidden = false;
      actionBtn.textContent = 'Продолжить путь';
      restartBtn.hidden = true;
      show('hud', 'caught');
      actionBtn.focus({ preventScroll: true });
    } else {
      $('caughtEyebrow').textContent = outcome.reason === 'crash' ? 'ДТП в процессе ухода' : '3-е задержание за игру';
      $('caughtTitle').textContent = 'Административный арест — 15 суток';
      $('caughtLead').textContent = outcome.reason === 'crash'
        ? `В процессе ухода от погони произошло ДТП (${outcome.chaseCrashes}). Полиция назначила арест 15 суток — игра закончена.`
        : 'Вы попались полиции в 3-й раз за игру. Назначен административный арест 15 суток — игра закончена.';
      finesList.replaceChildren();
      finesList.hidden = true;
      $('caughtArticle').textContent = 'Ст. 19.3 КоАП РФ — неповиновение законному требованию сотрудника полиции при преследовании: штраф 2 000–4 000 ₽, обязательные работы 40–120 часов или административный арест до 15 суток.';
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
  $('policeFlee').addEventListener('click', () => {
    if (state !== 'policeCheck') return;
    state = 'drive';
    input.enabled = true;
    show('hud');
    drive.startChase();
    $('policeFlash').hidden = false;
    const toast = $('toast');
    const warn = document.createElement('div');
    warn.textContent = 'За вами погоня — держите скорость!';
    const chase = document.createElement('div');
    chase.textContent = 'Сбавите ход — патруль перекроет трассу';
    toast.replaceChildren(warn, chase);
    toast.classList.remove('ok');
    toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('on'), 4500);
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
  $('caughtRestart').addEventListener('click', async () => {
    if (state !== 'caught') return;
    $('policeFlash').hidden = true;
    finishRun();
    // Новый заезд тоже начинается с выбора страховки.
    state = 'returningHome';
    await fade(true);
    enterGarage();
    await fade(false);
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
  let toastTimer = 0;
  let comboTimer = 0;
  let pulseCoinsTimer = 0;
  let pulseFuelTimer = 0;
  const comboBadge = $('comboBadge');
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
    comboBadge.replaceChildren(...nodes);
    comboBadge.classList.toggle('gold', gold);
    comboBadge.classList.add('on');
    clearTimeout(comboTimer);
    comboTimer = window.setTimeout(() => comboBadge.classList.remove('on'), ms);
  };
  const onPassBy = (e: PassByEvent) => {
    audio.playPassBy(e.side, e.relSpeed);
  };
  const onSafeStreak = (e: SafeStreakEvent) => {
    audio.playSafeStreak();
    pulseEl(coinsBox, true);
    showCombo([`${e.days} дней без ДТП · +`, coinAmount(e.bonus)], true, 2100);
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
        showCombo(['+', coinAmount(amount)], amount >= 5, 1350);
      }
      return;
    }
    audio.playBattery();
    pulseEl($('fuelBox'), false);
    showCombo([`+${amount} % заряда`], false, 1900);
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
    const damage = document.createElement('div');
    const payout = document.createElement('div');
    if (headOn) {
      damage.textContent = 'Встречное столкновение · Кузов −100 %';
      payout.append(covered ? 'ОСАГО покрыло ущерб встречному: ' : 'Ущерб встречному из ваших: ', coinAmount(paidToVictim));
      if (!covered && debtAfter > 0) payout.append(' · Долг: ', coinAmount(debtAfter));
    } else if (fault === 'npc') {
      damage.textContent = `Кузов −${ownDamage} % (виновен сосед)`;
      payout.textContent = pvuCredit > 0
        ? `Направление ОСАГО: +${pvuCredit} % в сервисе`
        : 'Без ОСАГО нет направления в сервис';
    } else if (knockedMoto) {
      damage.textContent = `Сбит мотоциклист · Кузов −${ownDamage} %`;
      payout.append(
        covered ? 'ОСАГО покрыло байк и здоровье: ' : 'Байк и здоровье из ваших: ',
        coinAmount(paidToVictim),
      );
      if (!covered && debtAfter > 0) payout.append(' · Долг: ', coinAmount(debtAfter));
      else if (healthDamage > 0) payout.append(' (за здоровье: ', coinAmount(healthDamage), ')');
    } else {
      damage.textContent = `Кузов −${ownDamage} %`;
      payout.append(covered ? 'ОСАГО покрыло ущерб другому: ' : 'Ущерб другому из ваших: ', coinAmount(paidToVictim));
      if (!covered && debtAfter > 0) payout.append(' · Долг: ', coinAmount(debtAfter));
    }
    t.replaceChildren(damage, payout);
    t.classList.toggle('ok', covered && !headOn);
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('on'), 4200);
  };
  $('stLeave').addEventListener('click', () => {
    if (state !== 'station' || !drive.leaveStation()) return;
    state = 'drive';
    input.clear();
    input.enabled = false;
    show('hud');
  });
  const showRunSummary = () => {
    finishRun();
    state = 'over';
    input.enabled = false;
    $('toast').classList.remove('on');
    setBanner('');
    updateHud();
    const t = lastTrip;
    const isHeadOn = drive.endReason === 'wreck' && drive.isHeadOnWreck;
    $('ovEyebrow').hidden = !isHeadOn;
    $('ovEyebrow').textContent = isHeadOn ? 'Встречное столкновение · кузов −100 %' : `Страховой год №${t.num}`;
    $('ovTitle').textContent = drive.endReason === 'wreck' ? 'Машина разбита'
      : drive.endReason === 'charge' ? 'Заряд кончился' : 'Заезд завершён';
    const durationMs = Math.floor(activeRunSeconds * 1000);
    recordSaved = false;
    rankedSummary = undefined;
    recordForm.reset();
    recordNickname.value = lastRecordNickname;
    recordNickname.disabled = false;
    recordForm.hidden = durationMs <= 0;
    recordStatus.hidden = true;
    if (durationMs > 0) {
      const run = rankingRun ?? Promise.resolve(undefined);
      const finished = run.then(async (token) => {
        if (!token) return false;
        await finishRecordRun(token, durationMs);
        return true;
      }).catch(() => false);
      const summary = rankedSummary = { durationMs, run, finished };
      void run.then((token) => {
        if (summary !== rankedSummary || state !== 'over' || savingRecord) return;
        if (!token) {
          recordNickname.disabled = true;
          recordStatus.hidden = false;
          recordStatus.textContent = 'Сервер рекордов был недоступен при старте заезда.';
        }
      });
    }
    $('ovGarage').textContent = 'На главную';
    $('ovKmRow').hidden = true;
    $('ovKm').textContent = fmtKm(t.km);
    $('ovDaysRow').hidden = false;
    $('ovDays').textContent = formatRecordDays(Math.max(durationMs, drive.totalDays * 1000));
    $('ovRewardRow').style.display = 'none';
    $('ovCrashes').textContent = String(runCrashes);
    const { osago, kasko, ownVictims, ownService, hadOsago, hadKasko } = drive.payouts;
    $('ovOsagoRow').hidden = !hadOsago;
    $('ovKaskoRow').hidden = !hadKasko;
    $('ovOsago').replaceChildren(coinAmount(osago));
    $('ovKasko').replaceChildren(coinAmount(kasko));
    $('ovOwnVictims').replaceChildren(coinAmount(ownVictims));
    $('ovOwnService').replaceChildren(coinAmount(ownService));
    $('ovWalletRow').hidden = true;
    $('ovCoins').textContent = String(wallet);
    $('ovAgain').textContent = 'Начать новый заезд';
    const ch = lastKbmChange;
    $('ovKbmRow').hidden = !ch;
    if (ch) $('ovKbm').replaceChildren(...(ch.from === ch.to ? [`класс ${KBM[ch.to].cls} (без изменений)`]
      : [`класс ${KBM[ch.from].cls} → ${KBM[ch.to].cls} · ОСАГО `, coinAmount(osagoPrice(ch.from)), ' → ', coinAmount(osagoPrice(ch.to))]));
    show('hud', 'over');
  };
  const onEmpty: NonNullable<DriveScene['onEmpty']> = () => {
    if (drive.endReason === 'wreck') {
      state = 'breakdown';
      input.enabled = false;
      $('toast').classList.remove('on');
      setBanner('');
      updateHud();
      $('towEyebrow').textContent = drive.isHeadOnWreck ? 'Встречное столкновение · кузов −100 %' : 'Поломка на трассе';
      $('towWallet').textContent = fmtCoins(drive.coins);
      $('towWalletRow').classList.toggle('debt', drive.coins < 0);
      const cost = drive.assistanceCost;
      const minimum = drive.assistanceMinimumCost;
      $('towPrice').replaceChildren(coinAmount(cost));
      $('towRepair').replaceChildren(coinAmount(drive.repairCost(10)));
      const call = $<HTMLButtonElement>('towCall');
      call.disabled = minimum > 0 && drive.coins < minimum;
      call.replaceChildren(...(call.disabled ? ['Для выезда нужно ', coinAmount(minimum)]
        : cost === 0 ? ['Вызвать помощь по КАСКО'] : ['Вызвать помощь · ', coinAmount(cost)]));
      show('hud', 'breakdown');
      call.disabled ? $('towEnd').focus() : call.focus();
      return;
    }
    showRunSummary();
  };
  const YEAR_REPORT_MS = 3000;
  const onYearEnd = () => {
    audio.setPaused(true);
    audio.playYearWin();
    $('policeFlash').hidden = true;
    const closedYear = drive.yearNo;
    const nextYear = closedYear + 1;
    const nextProfile = getYearProfile(nextYear);
    finishRun(true);
    state = 'yearReport';
    input.enabled = false;
    $('yearReportEyebrow').textContent = `Год ${closedYear} · 365 дней позади`;
    $('yearReportTitle').textContent = `Страховой год ${closedYear} закрыт`;
    $('yearKm').textContent = fmtKm(lastTrip.km);
    $('yearCrashes').textContent = String(lastTrip.crashes);
    $('yearCoins').textContent = String(drive.coinsCollected);
    $('yearBonus').textContent = String(YEAR_BONUS);
    const debtRow = $('yearDebtInterestRow');
    debtRow.hidden = lastYearDebtInterest <= 0;
    if (lastYearDebtInterest > 0) {
      $('yearDebtInterestLabel').textContent = `Процент по долгу (ставка ЦБ ${formatCbrRatePct()} %)`;
      $('yearDebtInterest').replaceChildren(coinAmount(`−${lastYearDebtInterest}`));
    }
    const change = lastKbmChange;
    $('yearKbmRow').hidden = !change;
    if (change) $('yearKbm').textContent = `${fmtK(KBM[change.from].k)} → ${fmtK(KBM[change.to].k)}`;
    const nextPreview = $('yearNextPreview');
    nextPreview.textContent = drive.chase.active
      ? `Впереди Год ${nextYear} · ${nextProfile.shortTitle} · Погоня ДПС продолжится`
      : `Впереди Год ${nextYear} · ${nextProfile.shortTitle}`;
    nextPreview.hidden = false;
    show('yearReport');
    setTimeout(() => {
      if (state !== 'yearReport') return;
      state = 'renewal';
      ins.kasko = ins.osago = false;
      $('garage').classList.add('is-renewal');
      $('homeMode').hidden = false;
      $('homeMode').textContent = `Продление на ${nextYear}-й год`;
      $('insuranceHeading').textContent = `Страховка на ${nextYear}-й год`;
      renderYearEscalation(nextYear);
      $('yearEscalation').hidden = false;
      drive.setRenewalFraming(true);
      renderedBackdrop = undefined;
      openInsuranceTab();
      renderIns();
      show('garage');
    }, YEAR_REPORT_MS);
  };
  $('towCall').addEventListener('click', async () => {
    const call = $<HTMLButtonElement>('towCall');
    if (state !== 'breakdown' || call.disabled) return;
    call.disabled = true;
    const end = $<HTMLButtonElement>('towEnd');
    end.disabled = true;
    call.textContent = 'Эвакуируем к ближайшей остановке…';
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
    if (state !== 'station' || drive.health > 0) return;
    drive.endReason = 'wreck';
    drive.phase = 'stopped';
    showRunSummary();
  });
  // Сохранение рекорда не должно блокировать выход с итогов.
  const leaveSummary = async (openRecords: boolean) => {
    if (state !== 'over' || savingRecord) return;
    await saveSummaryRecord().catch(() => false);
    if (state !== 'over') return;
    state = 'returningHome';
    await fade(true);
    enterGarage();
    await fade(false);
    if (openRecords && recordSaved) openRecordsTab();
  };
  ovAgain.addEventListener('click', () => { void leaveSummary(false); });
  ovGarage.addEventListener('click', () => { void leaveSummary(true); });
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
      if (e.code === 'Enter' || e.code === 'Escape' || e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) $(e.code === 'Enter' ? 'stFull' : 'stLeave').click();
      }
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
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as any).standalone === true;
  const isFs = () => !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
  const enterFs = async (landscape: boolean) => {
    if (!fsEnabled || isFs()) return;
    try {
      await (docEl.requestFullscreen ? docEl.requestFullscreen({ navigationUI: 'hide' }) : docEl.webkitRequestFullscreen?.());
      if (landscape) await (screen.orientation as any)?.lock?.('landscape').catch(() => undefined);
    } catch { /* браузер отказал — играем в окне */ }
  };
  if (fsEnabled && !standalone && !SHOT) {
    $('fsBtn').hidden = false;
    $('fsBtn').addEventListener('click', () => (isFs() ? document.exitFullscreen?.() : enterFs(false)));
    // На телефоне кнопка полного экрана нужна и во время заезда — в обеих ориентациях.
    if (touchControls.matches) {
      $('fsHud').hidden = false;
      $('fsHud').addEventListener('click', () => (isFs() ? document.exitFullscreen?.() : enterFs(false)));
    }
  }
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
      wallet -= insCost();
      lsSet('doroga.wallet', wallet);
      drive.renewInsurance({ ...ins, osagoPrice: osagoPrice(kbm) }, wallet);
      runClosed = false;
      state = 'drive';
      input.clear();
      input.enabled = true;
      clock.update();
      show('hud');
      layoutHud();
      if (drive.chase.active) {
        $('policeFlash').hidden = false;
        const toast = $('toast');
        const warn = document.createElement('div');
        warn.textContent = 'Погоня ДПС продолжается в новом году!';
        const chase = document.createElement('div');
        chase.textContent = 'Сбавите ход — патруль перекроет трассу';
        toast.replaceChildren(warn, chase);
        toast.classList.remove('ok');
        toast.classList.add('on');
        clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toast.classList.remove('on'), 4500);
      }
      return;
    }
    if (state !== 'garage') return;
    // на телефоне — сразу на весь экран и горизонтально (нажатие — жест пользователя, браузер разрешит)
    if (touchControls.matches) enterFs(true);
    startDrive();
  });
  $('pauseBtn').addEventListener('click', pause);
  $('resume').addEventListener('click', resume);
  $('toGarage').addEventListener('click', () => {
    if (state !== 'pause') return;
    drive.v = 0;
    drive.phase = 'stopped';
    showRunSummary();
  });

  const markQuality = () => {
    for (const b of $('qualitySeg').querySelectorAll('button')) {
      b.classList.toggle('on', (b as HTMLElement).dataset.q === renderer.quality.name);
    }
  };
  $('qualitySeg').addEventListener('click', (e) => {
    const q = (e.target as HTMLElement).dataset.q as QualityName | undefined;
    if (!q) return;
    renderer.setQuality(q);
    renderedBackdrop = undefined;
    garageBackdropDirty = true;
    drive?.setShadowMapSize(renderer.quality.shadowMap);
    drive?.setVfxQuality(vfxQualityOf(q));
    markQuality();
  });

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const SPEEDO_LEN = 252;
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
  const setBanner = (html: string, warn = false) => {
    const key = html + warn;
    if (key === bannerKey) return;
    bannerKey = key;
    banner.classList.toggle('on', !!html);
    banner.classList.toggle('warn', warn);
    if (html) banner.innerHTML = html;
  };
  const icWrench = `<span class="banner-ic">${ICON.wrench}</span>`;
  const icPolice = `<span class="banner-ic">${ICON.police}</span>`;
  const icOncoming = `<span class="banner-ic">${ICON.oncoming}</span>`;
  const icAlert = `<span class="banner-ic">${ICON.alert}</span>`;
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
    const yearPrefix = drive.yearNo >= 2 ? (touchControls.matches ? `Г${drive.yearNo} · ` : `Год ${drive.yearNo} · `) : '';
    const curDate = `${yearPrefix}${months[drive.month]} · ${drive.yearDay}/365`;
    if (dateLabel.textContent !== curDate) {
      dateLabel.textContent = curDate;
      if (landscapeHud.matches) layoutHud();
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
      layoutHud();
    }
    const ph = drive.phase;
    // Игровое время: DAYS_PER_SECOND игровых дней в секунду.
    const daysFor = (meters: number) => Math.max(1, Math.round((meters / Math.max(10, drive.v)) * DAYS_PER_SECOND));
    const nextEx = drive.world.path.nextExit(drive.s);
    const toExit = nextEx.s0 - drive.s, toStation = nextEx.sStop - drive.s;
    const place = `${icWrench}Автосервис`;
    const toPlace = toStation;
    const toPolice = drive.policeS !== null && drive.policeFine === 0 && !drive.chase.offered ? drive.policeS - drive.s : Infinity;
    if (ph === 'policeIn' || ph === 'protocol') setBanner(`${icPolice}Остановка ДПС<small>проверка документов</small>`, true);
    else if (ph === 'drive' && toPolice > 0 && toPolice < 450) setBanner(`${icPolice}Впереди пост ДПС<small>через ${daysFor(toPolice)} дн. · ${drive.insurance.osago ? 'проверка полиса' : 'полиса ОСАГО нет'}</small>`, true);
    else if (ph === 'pitIn') setBanner(`${icWrench}Заезжаем в автосервис<small>${touchControls.matches ? 'свайп влево' : '←'} — отмена, на обочину</small>`);
    else if (ph === 'refuel') setBanner(`${icWrench}Автосервис`);
    else if (drive.waitingToMerge) setBanner('Ждём свободную полосу');
    else if (ph === 'pitOut' || ph === 'policeOut') setBanner('Выезжаем на трассу');
    else if (ph === 'empty') setBanner('Заряд кончился', true);
    else if (ph === 'wrecked') setBanner(drive.isHeadOnWreck ? '' : 'Машина разбита', true);
    else if (ph === 'drive' && drive.onOncomingSide) setBanner(`${icAlert}Встречная полоса!<small>вернитесь в правый ряд</small>`, true);
    else if (ph === 'drive' && drive.upcomingTransition) {
      const tr = drive.upcomingTransition;
      if (tr.to === 'twoway4' && tr.from === 'oneway3') setBanner(`${icOncoming}Двустороннее движение<small>держитесь правой стороны · знаки 5.6 и 1.21</small>`, true);
      else if (tr.to === 'twoway2') setBanner(`${icOncoming}Сужение дороги · 1+1<small>правая полоса заканчивается</small>`, true);
      else setBanner(`${icOncoming}Расширение дороги<small>2 полосы туда, 2 обратно</small>`);
    }
    else if (ph === 'drive' && drive.lane === 2) setBanner(`${place}<small>бокс через ${daysFor(toPlace)} дн. · ${touchControls.matches ? 'свайп влево' : '←'} — на обочину</small>`);
    else if (ph === 'drive' && toExit < 700 && toPlace > 30 && (drive.health < 85 || drive.fuel < 55 || drive.availablePvuRepair > 0 || drive.exitOpen)) {
      const pvuPct = Math.round(drive.availablePvuRepair);
      const urgent = hp < 0.35 || f < 0.25;
      const pvuHint = pvuPct > 0 ? ` · ремонт по ОСАГО +${pvuPct} %` : '';
      const alreadyRight = drive.d >= drive.world.path.halfWidthAt(drive.s) - 3.6;
      const openHint = drive.onRightShoulder
        ? `${touchControls.matches ? 'свайп вправо' : '→'} — заехать в сервис`
        : `${touchControls.matches ? '2 свайпа вправо' : '→ на обочину, затем → в сервис'}`;
      setBanner(!drive.exitOpen
        ? `${place} через ${daysFor(toExit)} дн.<small>${alreadyRight ? 'держитесь правой полосы' : 'перестройтесь в правую полосу'}${pvuHint}</small>`
        : `${place}: съезд открыт<small>${openHint}${pvuHint}</small>`, urgent);
    } else setBanner('');
    const pvuNotePct = Math.round(drive.availablePvuRepair);
    const bundleGoal = osagoPrice(kbm) + kaskoPrice;
    let note = '';
    let noteClass = '';
    if (ph === 'drive' && drive.coins < 0) {
      note = `Долг · ${Math.abs(drive.coins)}`;
      noteClass = 'debt-note';
    } else if (ph === 'drive' && hp < 0.35) {
      note = `Сервис через ${daysFor(toStation)} дн.`;
    } else if (ph === 'drive' && pvuNotePct > 0) {
      note = `Направление ОСАГО · +${pvuNotePct} %`;
      noteClass = 'pvu-ready';
    } else if (ph === 'drive' && drive.yearNo === 1 && (!drive.insurance.osago || !drive.insurance.kasko)) {
      if (drive.coins >= bundleGoal) {
        note = 'Хватает на ОСАГО + КАСКО';
        noteClass = 'goal-ready';
      } else {
        note = `ОСАГО + КАСКО · ${Math.max(0, drive.coins)}/${bundleGoal}`;
      }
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
    if (state === 'pause' || state === 'over' || state === 'yearReport' || state === 'renewal' || state === 'policeCheck' || state === 'policeOk' || state === 'caught') {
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
    if (state === 'station' || state === 'protocol' || state === 'breakdown') {
      // мир живёт: трафик едет мимо, машина стоит
      audio.setPaused(true);
      drive.update(dt, { throttle: 0, brake: 0, laneShift: 0 }, time);
      updateHud();
    }
    if (state === 'drive') {
      // Тот же предел шага, что и у физики (50 мс), иначе просадка FPS разгоняет дни.
      if (drive.countingProgress && !drive.waitingToMerge) activeRunSeconds += Math.min(dt, 1 / 20) * DAYS_PER_SECOND;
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
      const yp = drive.yearNo >= 2 ? (touchControls.matches ? `Г${drive.yearNo} · ` : `Год ${drive.yearNo} · `) : '';
      const date = `${yp}${months[drive.month]} · ${drive.yearDay}/365`;
      if (dateLabel.textContent !== date) {
        dateLabel.textContent = date;
        if (landscapeHud.matches) layoutHud();
      }
    }
    renderer.render(drive.scene, drive.camera, time);
  };

  if (SHOT && garage) {
    const [{ runShot }, scene] = await Promise.all([import('./shot'), prepareDrive()]);
    scene.attachCar(car, cfg);
    scene.reset(true);
    garage.attachCar(car);
    const setTestWallet = (coins: number) => {
      wallet = coins;
      lsSet('doroga.wallet', wallet);
      renderIns();
    };
    const openTestRenewal = (nextYear: number, coins = 50, health = 100, prevHadKasko = false) => {
      wallet = coins;
      lsSet('doroga.wallet', wallet);
      drive.health = health;
      renewalPrevHadKasko = prevHadKasko;
      renewalRepairPrice = drive.repairPrice;
      state = 'renewal';
      ins.kasko = ins.osago = false;
      $('garage').classList.add('is-renewal');
      $('homeMode').hidden = false;
      $('homeMode').textContent = `Продление на ${nextYear}-й год`;
      $('insuranceHeading').textContent = `Страховка на ${nextYear}-й год`;
      renderYearEscalation(nextYear);
      $('yearEscalation').hidden = false;
      drive.setRenewalFraming(true);
      renderedBackdrop = undefined;
      openInsuranceTab();
      renderIns();
      show('garage');
    };
    await runShot(SHOT, { renderer, garage, drive: scene, audio, input, frame, startDrive, enterGarage, setTestWallet, openTestRenewal });
    return;
  }

  // Держим брендированный загрузочный экран, пока 3D-трасса и первый кадр с «Кометой GT» полностью не отрисованы — никакого белого фона!
  if (!SHOT && !garage) {
    try {
      loadBar(0.55, 'Загружаем побережье…');
      const scene = await prepareDrive();
      loadBar(0.75, 'Готовим трассу…');
      await scene.previewRoadAsync(car, cfg, previewLeft(), (p) => loadBar(0.75 + p * 0.18));
      loadBar(0.95, 'Первый кадр…');
      renderer.setExposure(0.96);
      renderer.setBloom(0.14, 2.18, 0.45);
      renderer.setVignette(0.10);
      scene.precompileShaders(renderer.gl);
      renderer.render(scene.scene, scene.camera, time);
      loadBar(1, 'Готово');
      await nextFrame();
    } catch (error) {
      console.error(error);
    }
  }

  enterGarage();
  // При самом первом запуске приложения автоматически показываем 7-шаговый расчёт стоимости ОСАГО (без промежуточного попапа!)
  if (!lessonSeen && !SHOT && !firstLaunchLessonOpened) {
    firstLaunchLessonOpened = true;
    openKbm(null);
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
      notify('Графика снижена, чтобы заезд шёл плавно');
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
