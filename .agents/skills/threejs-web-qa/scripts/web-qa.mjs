#!/usr/bin/env node
/**
 * Cross-platform Playwright Video + Screenshot + HUD Overlap + Diagnostics QA runner for Three.js + Vite.
 * Usage: node .agents/skills/threejs-web-qa/scripts/web-qa.mjs [--out .qa-shots] [--port 4185] [--video] [--only-video] [--skip-tests] [--software]
 */
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argVal = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const outDir = resolve(argVal('--out', '.qa-shots'));
const port = Number(argVal('--port', '4185'));
const doVideo = args.includes('--video') || args.includes('--only-video');
const onlyVideo = args.includes('--only-video');
const skipTests = args.includes('--skip-tests') || onlyVideo;
const forceSoftware = args.includes('--software');

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core');

function findBrowser() {
  if (process.env.CHROME && existsSync(process.env.CHROME)) return process.env.CHROME;
  const roots = [
    join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    join(homedir(), '.cache', 'ms-playwright'),
    join(homedir(), 'Library', 'Caches', 'ms-playwright'),
  ];
  for (const base of roots) {
    if (!base || !existsSync(base)) continue;
    for (const d of readdirSync(base).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const p = join(base, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  for (const p of [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]) {
    if (existsSync(p)) return p;
  }
  throw new Error('Chromium/Chrome executable not found. Set CHROME env var.');
}

function findFfmpeg() {
  if (process.env.FFMPEG && existsSync(process.env.FFMPEG)) return process.env.FFMPEG;
  const roots = [
    join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    join(homedir(), '.cache', 'ms-playwright'),
  ];
  for (const base of roots) {
    if (!base || !existsSync(base)) continue;
    for (const d of readdirSync(base).filter((n) => n.startsWith('ffmpeg-')).sort().reverse()) {
      for (const rel of ['ffmpeg-win64.exe', 'ffmpeg-linux', 'ffmpeg-mac']) {
        const p = join(base, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  return 'ffmpeg';
}

const HUD_SELECTORS = [
  '#fuelBox', '#hpBox', '#calendarPill', '#coinsBox', '#banner',
  '#ctrlHint', '#touchHint', '.speedo', '#pedBrake', '#pedGas',
];

async function checkHudOverlaps(page) {
  return page.evaluate((selectors) => {
    const rects = [];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
      if (el.hasAttribute('hidden') || el.classList.contains('hide')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      rects.push({ sel, left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
    const hudEl = document.getElementById('hud');
    const unifiedDock = hudEl?.dataset.dock === 'unified';
    const isPortraitTouch = window.matchMedia('(pointer: coarse)').matches && window.innerHeight > window.innerWidth;
    const isIntentionalCompound = (a, b) => {
      if (!unifiedDock) return false;
      const pair = [a, b].sort().join('|');
      if (pair === '#calendarPill|.speedo') return true;
      if (isPortraitTouch) {
        if (pair === '#calendarPill|#pedBrake' || pair === '#calendarPill|#pedGas') return true;
        if (pair === '#pedBrake|.speedo' || pair === '#pedGas|.speedo') return true;
      }
      return false;
    };
    const overlaps = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (isIntentionalCompound(a.sel, b.sel)) continue;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 2 && oy > 2) {
          overlaps.push({ a: a.sel, b: b.sel, area: Math.round(ox * oy) });
        }
      }
    }
    return overlaps;
  }, HUD_SELECTORS);
}

async function checkHudTouchPassthrough(page) {
  return page.evaluate(() => {
    const touchEl = document.getElementById('touch');
    const pfEl = document.getElementById('policeFlash');
    const hudEl = document.getElementById('hud');
    if (!touchEl || !pfEl || !hudEl || !hudEl.classList.contains('show')) {
      return { ok: true, skipped: true, blocked: [], missingControls: [] };
    }
    const prevPfHidden = pfEl.hidden;
    pfEl.hidden = false;
    const controls = ['#pedBrake', '#pedGas', '#muteHud', '#pauseBtn'];
    const visibleControls = controls
      .map((sel) => ({ sel, el: document.querySelector(sel) }))
      .filter(({ el }) => el && getComputedStyle(el).display !== 'none' && !el.hasAttribute('hidden'));
    const controlRects = visibleControls
      .map(({ sel, el }) => ({ sel, el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 && r.height > 1);
    const inControl = (x, y) =>
      controlRects.some(({ r }) => x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3);
    const blocked = [];
    const ys = [
      Math.max(4, innerHeight - 30),
      Math.max(4, innerHeight - 85),
      Math.max(4, innerHeight - 145),
      Math.max(4, innerHeight - 185),
      Math.round(innerHeight * 0.5),
    ];
    for (const y of ys) {
      for (const xf of [0.16, 0.3, 0.5, 0.7, 0.84]) {
        const x = Math.round(innerWidth * xf);
        if (inControl(x, y)) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit !== touchEl) {
          const label = hit ? (hit.id ? `#${hit.id}` : `${hit.tagName.toLowerCase()}${hit.className ? '.' + String(hit.className).trim().replace(/\s+/g, '.') : ''}`) : 'null';
          blocked.push({ x, y, hit: label });
        }
      }
    }
    const missingControls = [];
    for (const { sel, el, r } of controlRects) {
      const cx = Math.round((r.left + r.right) / 2);
      const cy = Math.round((r.top + r.bottom) / 2);
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || (hit !== el && !el.contains(hit))) {
        missingControls.push({ sel, hit: hit ? hit.id || hit.tagName : 'null' });
      }
    }
    const pfPE = getComputedStyle(pfEl).pointerEvents;
    pfEl.hidden = prevPfHidden;
    return { ok: blocked.length === 0 && missingControls.length === 0 && pfPE === 'none', pfPE, blocked, missingControls };
  });
}

const SUMMER_INIT = () => {
  try { localStorage.setItem('doroga.osagoLessonSeen', '1'); } catch {}
  const OrigDate = Date;
  class FixedDate extends OrigDate {
    constructor(...a) { super(...(a.length ? a : [2026, 6, 15, 12, 0, 0])); }
    static now() { return new OrigDate(2026, 6, 15, 12, 0, 0).getTime(); }
  }
  window.Date = FixedDate;
};

const WINTER_INIT = () => {
  try { localStorage.setItem('doroga.osagoLessonSeen', '1'); } catch {}
  const OrigDate = Date;
  class FixedDate extends OrigDate {
    constructor(...a) { super(...(a.length ? a : [2026, 0, 15, 12, 0, 0])); }
    static now() { return new OrigDate(2026, 0, 15, 12, 0, 0).getTime(); }
  }
  window.Date = FixedDate;
};

mkdirSync(outDir, { recursive: true });
const rawVideoDir = join(outDir, '_raw_vid');
mkdirSync(rawVideoDir, { recursive: true });

const viteBin = resolve('node_modules', 'vite', 'bin', 'vite.js');
const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: 'ignore',
});
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(base);
    if (r.ok) break;
  } catch { /* waiting for preview server */ }
  await new Promise((r) => setTimeout(r, 150));
}

const glArgs = forceSoftware
  ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : process.platform === 'win32'
    ? ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11']
    : ['--ignore-gpu-blocklist'];

const browser = await chromium.launch({ executablePath: findBrowser(), args: glArgs });
const ffmpegBin = findFfmpeg();
const report = { shots: [], videos: [], perf: [], overlaps: [], touchChecks: [], tests: [], errors: [], pass: true };

async function measureFps(name, url, opts, { season = 'summer' } = {}) {
  const ctx = await browser.newContext(opts);
  if (season === 'summer') await ctx.addInitScript(SUMMER_INIT);
  else if (season === 'winter') await ctx.addInitScript(WINTER_INIT);
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#garage')?.classList.contains('show'), null, { timeout: 60000 });
  await page.click('#go');
  await page.waitForFunction(() => document.querySelector('#hud')?.classList.contains('show'), null, { timeout: 60000 });
  await page.waitForTimeout(4800); // wait through intro into live highway cruise
  const sample = await page.evaluate(() => new Promise((resolve) => {
    const dts = [];
    let last = performance.now();
    const start = last;
    const step = (now) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 250) dts.push(dt);
      if (now - start >= 3500) {
        dts.sort((a, b) => a - b);
        const avg = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
        const p95 = dts[Math.min(dts.length - 1, Math.floor(dts.length * 0.95))] || avg;
        const stats = typeof window.__perfStats === 'function' ? window.__perfStats() : null;
        resolve({
          frames: dts.length,
          avgMs: Number(avg.toFixed(2)),
          p95Ms: Number(p95.toFixed(2)),
          fps: Number((1000 / Math.max(0.1, avg)).toFixed(1)),
          stats,
        });
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }));
  await ctx.close();
  report.perf.push({ name, ...sample });
  const st = sample.stats;
  console.log(`QA PERF ${name}: ${sample.fps} FPS (avg ${sample.avgMs}ms, p95 ${sample.p95Ms}ms)${st ? ` [dc=${st.drawCalls} tris=${st.triangles} ${st.width}x${st.height} pr=${st.pixelRatio} drs=${st.drsScale}]` : ''}`);
}

async function capture(name, url, opts, { season = 'summer', waitFn, afterLoad, checkHud = false, checkTouch = false } = {}) {
  const ctx = await browser.newContext(opts);
  if (season === 'summer') await ctx.addInitScript(SUMMER_INIT);
  else if (season === 'winter') await ctx.addInitScript(WINTER_INIT);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('502 (Bad Gateway)')) errs.push(m.text());
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (waitFn) await page.waitForFunction(waitFn, null, { timeout: 60000 });
  if (afterLoad) await afterLoad(page);
  const hudOverlaps = checkHud ? await checkHudOverlaps(page) : [];
  const touchCheck = checkTouch ? await checkHudTouchPassthrough(page) : null;
  const perfStats = await page.evaluate(() => (typeof window.__perfStats === 'function' ? window.__perfStats() : null));
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file, timeout: 60000 });
  await ctx.close();
  report.shots.push({ name, file, errors: errs, hudOverlaps, touchCheck, perfStats });
  if (errs.length) { report.errors.push(...errs.map((e) => `${name}: ${e}`)); report.pass = false; }
  if (hudOverlaps.length) { report.overlaps.push({ name, hudOverlaps }); report.pass = false; }
  if (touchCheck && !touchCheck.ok) { report.touchChecks.push({ name, ...touchCheck }); report.pass = false; }
  const perfTag = perfStats ? ` [dc=${perfStats.drawCalls} tris=${perfStats.triangles} ${perfStats.width}x${perfStats.height} pr=${perfStats.pixelRatio}]` : '';
  const touchTag = touchCheck ? (touchCheck.ok ? ' [TOUCH PASS]' : ` [TOUCH FAIL: blocked=${touchCheck.blocked.length} missing=${touchCheck.missingControls.length} pfPE=${touchCheck.pfPE}]`) : '';
  console.log(`QA SHOT ${name} -> ${file}${perfTag}${touchTag}${hudOverlaps.length ? ' [OVERLAP FAIL: ' + JSON.stringify(hudOverlaps) + ']' : ''}${errs.length ? ' [ERR: ' + errs.join('; ') + ']' : ''}`);
}

async function recordClip(name, url, { season = 'summer', width = 1280, height = 720 }, scenario) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    recordVideo: { dir: rawVideoDir, size: { width, height } },
  });
  if (season === 'summer') await ctx.addInitScript(SUMMER_INIT);
  else if (season === 'winter') await ctx.addInitScript(WINTER_INIT);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('502 (Bad Gateway)')) errs.push(m.text());
  });
  const video = page.video();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await scenario(page);
  await page.close();
  const webmPath = await video.path();
  await ctx.close();

  const mp4Path = join(outDir, `${name}.mp4`);
  const webmOut = join(outDir, `${name}.webm`);
  const conv = spawnSync(ffmpegBin, [
    '-y', '-i', webmPath,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast', '-movflags', '+faststart',
    mp4Path,
  ], { stdio: 'pipe' });
  let finalPath = mp4Path;
  if (conv.status === 0 && existsSync(mp4Path)) {
    try { rmSync(webmPath); } catch { /* ignore */ }
  } else {
    try { renameSync(webmPath, webmOut); } catch { copyFileSync(webmPath, webmOut); }
    finalPath = webmOut;
  }
  report.videos.push({ name, file: finalPath, errors: errs });
  if (errs.length) { report.errors.push(...errs.map((e) => `${name}: ${e}`)); report.pass = false; }
  console.log(`QA VIDEO ${name} -> ${finalPath}${errs.length ? ' [ERR: ' + errs.join('; ') + ']' : ''}`);
}

try {
  const waitHome = () => document.querySelector('#garage')?.classList.contains('show');
  const waitReady = () => window.__ready === true;

  if (!onlyVideo) {
    await capture('home_desktop_summer', `${base}/?seed=1337&q=high`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitHome, afterLoad: (p) => p.waitForTimeout(800) });
    await capture('home_desktop_autumn', `${base}/?seed=1337&q=high&month=10&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitHome, afterLoad: (p) => p.waitForTimeout(800) });
    await capture('home_mobile_portrait', `${base}/?seed=1337&q=low`, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
      { season: 'summer', waitFn: waitHome, afterLoad: (p) => p.waitForTimeout(800) });
    await capture('drive_desktop_summer', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=high&month=7&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_desktop_forest', `${base}/?shot=drive&biome=forest&livery=1&steps=60&seed=1337&q=high&month=7&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_coast_march_thaw', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=high&month=3&day=12`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_coast_spring', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=high&month=5&day=5`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_forest_spring', `${base}/?shot=drive&biome=forest&livery=1&steps=60&seed=1337&q=high&month=5&day=5`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_coast_autumn', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=high&month=10&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_forest_autumn', `${base}/?shot=drive&biome=forest&livery=1&steps=60&seed=1337&q=high&month=10&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_forest_november', `${base}/?shot=drive&biome=forest&livery=1&steps=60&seed=1337&q=high&month=11&day=20`, { viewport: { width: 1280, height: 720 } },
      { season: 'summer', waitFn: waitReady, checkHud: true });
    await capture('drive_desktop_winter', `${base}/?shot=drive&s=1200&livery=1&steps=60&seed=1337&q=high&month=1&day=15`, { viewport: { width: 1280, height: 720 } },
      { season: 'winter', waitFn: waitReady, checkHud: true });
    await capture('drive_mobile_portrait', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=low&month=10&day=15`,
      { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, { season: 'summer', waitFn: waitReady, checkHud: true, checkTouch: true });
    await capture('drive_mobile_landscape', `${base}/?shot=drive&s=260&livery=1&steps=60&seed=1337&q=low&month=5&day=5`,
      { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, { season: 'summer', waitFn: waitReady, checkHud: true, checkTouch: true });
    await capture('proto_kometa', `${base}/proto.html?car=kometa&yaw=0.6&livery=1`, { viewport: { width: 1280, height: 720 } },
      { afterLoad: (p) => p.waitForTimeout(1200) });
    await measureFps('desktop_high_1280x720', `${base}/?seed=1337&q=high`, { viewport: { width: 1280, height: 720 } });
    await measureFps('desktop_medium_1920x1080', `${base}/?seed=1337&q=medium`, { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    await measureFps('mobile_low_390x844', `${base}/?seed=1337&q=low`, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  }

  if (doVideo) {
    // 1. Live summer highway drive: home -> start -> intro -> lane weaves at 90 km/h -> accelerate to ~180+ -> chicane -> brake
    await recordClip('video_drive_summer', `${base}/?seed=1337&q=high`, { season: 'summer', width: 1280, height: 720 }, async (p) => {
      await p.waitForFunction(waitHome, null, { timeout: 60000 });
      await p.waitForTimeout(900);
      // Enable KASKO so Absolut livery is visible on the hero car
      await p.click('#insKasko');
      await p.waitForTimeout(600);
      await p.click('#go');
      await p.waitForFunction(() => document.querySelector('#hud')?.classList.contains('show'), null, { timeout: 60000 });
      // Watch intro orbit + pull onto highway (~4.6s)
      await p.waitForTimeout(4800);
      // Cruise lane changes at ~90 km/h
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(1100);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(1100);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(1100);
      // Accelerate & weave fast!
      await p.keyboard.down('ArrowUp');
      await p.waitForTimeout(1800);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(900);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(450);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(1200);
      // Quick chicane + mid-change cancel test
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(320);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(1000);
      await p.keyboard.up('ArrowUp');
      // Hard brake check (see brake dive & brake lights)
      await p.keyboard.down('ArrowDown');
      await p.waitForTimeout(1200);
      await p.keyboard.up('ArrowDown');
      await p.waitForTimeout(700);
    });

    // 2. Live winter highway drive
    await recordClip('video_drive_winter', `${base}/?seed=1337&q=high`, { season: 'winter', width: 1280, height: 720 }, async (p) => {
      await p.waitForFunction(waitHome, null, { timeout: 60000 });
      await p.waitForTimeout(700);
      await p.click('#go');
      await p.waitForFunction(() => document.querySelector('#hud')?.classList.contains('show'), null, { timeout: 60000 });
      await p.waitForTimeout(4600);
      await p.keyboard.down('ArrowUp');
      await p.waitForTimeout(1400);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(1100);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(1100);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(1100);
      await p.keyboard.up('ArrowUp');
      await p.waitForTimeout(700);
    });

    // 3. Full 12-month continuous seasonal cycle video (Jan -> Feb -> March thaw -> Apr/May spring -> Summer -> Sep/Oct golden autumn -> Nov bare/frost -> Dec winter)
    await recordClip('video_seasons_cycle', `${base}/?seed=1337&q=high&month=1&day=20&seasonSpeed=9`, { season: 'winter', width: 1280, height: 720 }, async (p) => {
      await p.waitForFunction(waitHome, null, { timeout: 60000 });
      await p.click('#insKasko');
      await p.waitForTimeout(350);
      await p.click('#go');
      await p.waitForFunction(() => document.querySelector('#hud')?.classList.contains('show'), null, { timeout: 60000 });
      // Wait through intro (~4.4s) then cruise smoothly through a full 365-day cycle (~21s at seasonSpeed=9 -> ~378 days, ~1.7s/month so every transition beat is clearly visible!)
      await p.waitForTimeout(4400);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(6500);
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(7000);
      await p.keyboard.press('ArrowLeft');
      await p.waitForTimeout(8000);
    });

    // 4. Studio turntable showcase of Kometa GT (with & without Absolut livery, all angles)
    await recordClip('video_proto_turntable', `${base}/proto.html?car=kometa&yaw=0.55&livery=1`, { season: 'summer', width: 1280, height: 720 }, async (p) => {
      await p.waitForTimeout(1400);
      // Toggle camera angles via buttons if present
      const btns = await p.locator('button').all();
      for (const b of btns) {
        const txt = (await b.textContent()) || '';
        if (txt.includes('Сбоку') || txt.includes('Сзади') || txt.includes('Страховка')) {
          await b.click();
          await p.waitForTimeout(1200);
        }
      }
      await p.waitForTimeout(1000);
    });
  }

  if (!skipTests) {
    for (const testName of ['sim', 'nan', 'nanall', 'exitsim', 'blink', 'repair', 'pit']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const logs = [];
      page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') logs.push(m.text()); });
      await page.goto(`${base}/?shot=${testName}&seed=1337&q=medium`);
      await page.waitForFunction(waitReady, null, { timeout: 60000 });
      await page.close();
      const text = logs.join(' | ');
      let ok = true;
      if (testName === 'exitsim' && text.includes('проехал мимо')) ok = false;
      if (testName === 'blink' && text.includes('✗')) ok = false;
      if (testName === 'nan' && (!text.includes('"nanN":0') || !text.includes('"zeroN":0'))) ok = false;
      if (testName === 'nanall' && (!text.includes('NANALL') || /нулевых [1-9]|NaN [1-9]/.test(text))) ok = false;
      if (!ok) report.pass = false;
      report.tests.push({ testName, ok, output: text });
      console.log(`QA TEST ${testName} [${ok ? 'PASS' : 'FAIL'}]: ${text}`);
    }
  }
} finally {
  await browser.close();
  server.kill();
  try { rmSync(rawVideoDir, { recursive: true, force: true }); } catch { /* ignore */ }
}

writeFileSync(join(outDir, 'qa-report.json'), JSON.stringify(report, null, 2));
console.log(`QA RESULT ${report.pass ? 'PASS' : 'FAIL'} (${report.shots.length} shots, ${report.videos.length} videos, ${report.overlaps.length} overlap frames, ${report.tests.filter((t) => !t.ok).length} failed tests)`);
process.exit(report.pass ? 0 : 2);
