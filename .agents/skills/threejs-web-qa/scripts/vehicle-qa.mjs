#!/usr/bin/env node
/**
 * 3D Vehicle QA & Unprimed Blind Critic Runner for «ОСАГО the game» (doroga).
 * Adopted from dominions web-video-qa + skill-learner closed-loop methodology.
 *
 * Commands:
 *   node .agents/skills/threejs-web-qa/scripts/vehicle-qa.mjs capture --out <dir> [--port 4205] [--video]
 *   node .agents/skills/threejs-web-qa/scripts/vehicle-qa.mjs critic-init --dir <dir>
 *   node .agents/skills/threejs-web-qa/scripts/vehicle-qa.mjs check --dir <dir>
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const cmd = args[0] || 'capture';
const opt = (flag, fallback = '') => {
  const i = args.indexOf(`--${flag}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const ROOT = process.cwd();
const outDir = path.resolve(opt('out', opt('dir', '.qa-vehicle')));
const port = Number(opt('port', '4205'));
const withVideo = args.includes('--video');

function findBrowser() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const roots = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(homedir(), '.cache', 'ms-playwright'),
  ];
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome']) {
        const p = path.join(r, d, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return undefined;
}

async function mockDate(ctx, isoDate) {
  await ctx.addInitScript((iso) => {
    try { localStorage.setItem('doroga.osagoLessonSeen', '1'); } catch {}
    const fixed = new Date(iso).getTime();
    const OrigDate = Date;
    class FakeDate extends OrigDate {
      constructor(...a) { super(...(a.length ? a : [fixed])); }
      static now() { return fixed; }
    }
    window.Date = FakeDate;
  }, isoDate);
}

async function recordHighwayClip(browser, port, outFile, snowFlag, selectInsurance) {
  const vidRaw = path.join(outDir, '_raw_vid');
  fs.mkdirSync(vidRaw, { recursive: true });
  const vctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: vidRaw, size: { width: 1280, height: 720 } },
  });
  await mockDate(vctx, snowFlag ? '2026-01-15T12:00:00Z' : '2026-07-15T12:00:00Z');
  const vp = await vctx.newPage();
  await vp.goto(`http://127.0.0.1:${port}/?seed=1337&snow=${snowFlag}&q=med`, { waitUntil: 'domcontentloaded' });
  await vp.waitForSelector('#go', { state: 'visible', timeout: 25000 });
  await vp.waitForTimeout(800);
  if (selectInsurance) {
    await vp.click('#insKasko');
    await vp.waitForTimeout(350);
  }
  await vp.click('#go');
  // Intro fly-around + acceleration + smooth lane changes + braking (brake lights!) + blinkers
  await vp.waitForTimeout(5200);
  await vp.keyboard.press('ArrowLeft');
  await vp.waitForTimeout(1400);
  await vp.keyboard.down('ArrowUp');
  await vp.waitForTimeout(1600);
  await vp.keyboard.press('ArrowLeft');
  await vp.waitForTimeout(1400);
  await vp.keyboard.up('ArrowUp');
  await vp.keyboard.down('ArrowDown'); // brake lights proof!
  await vp.waitForTimeout(1400);
  await vp.keyboard.up('ArrowDown');
  await vp.keyboard.press('ArrowRight');
  await vp.waitForTimeout(1500);
  await vp.keyboard.press('ArrowRight');
  await vp.waitForTimeout(1500);
  await vp.close();
  const rawPath = await vp.video().path();
  await vctx.close();
  fs.copyFileSync(rawPath, outFile);
  fs.rmSync(vidRaw, { recursive: true, force: true });
}

if (cmd === 'capture') {
  fs.mkdirSync(outDir, { recursive: true });
  const req = createRequire(path.resolve('package.json'));
  const { chromium } = req('playwright-core');
  const glbPath = path.join(ROOT, 'public', 'models', 'kometa-gt.glb');
  const glbSizeKb = fs.existsSync(glbPath) ? (fs.statSync(glbPath).size / 1024).toFixed(1) : '0';

  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const srv = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/proto.html`);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }

  let browser;
  const errors = [];
  const meshReport = { glbSizeKb: Number(glbSizeKb), checks: [] };

  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: findBrowser(),
      args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--no-sandbox'],
    });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await mockDate(ctx, '2026-07-15T12:00:00Z');
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('502')) errors.push(`console.error: ${m.text()}`);
    });

    // 1. Studio angles (/proto.html) with & without Absolut livery
    await page.goto(`http://127.0.0.1:${port}/proto.html?livery=1`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await page.locator('button', { hasText: 'Спереди' }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '01_studio_front34_livery.png') });

    await page.locator('button', { hasText: 'Сбоку' }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '02_studio_side_livery.png') });

    await page.locator('button', { hasText: 'Сзади' }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '03_studio_rear34_livery.png') });

    await page.locator('button', { hasText: 'Страховка' }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outDir, '04_studio_rear34_clean.png') });

    await page.locator('button', { hasText: 'Спереди' }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '05_studio_front34_clean.png') });

    // 2. REAL Home screen (/) in golden-hour summer with CASCO selected so hero car shows Absolut livery
    await page.goto(`http://127.0.0.1:${port}/?seed=1337&snow=0&q=high`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#go', { state: 'visible', timeout: 25000 });
    await page.waitForTimeout(1000);
    await page.click('#insKasko');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outDir, '06_home_desktop.png') });

    // 3. REAL Highway Rear Chase view WITH Absolut livery active!
    await page.click('#go');
    await page.waitForTimeout(5500); // wait for intro fly-around to settle squarely into rear chase cam!
    await page.screenshot({ path: path.join(outDir, '07_highway_rear_summer.png') });

    // 4. Mesh geometry sanity check via built-in shot=nan
    let nanMsg = '';
    page.on('console', (m) => { if (m.text().includes('NAN ')) nanMsg = m.text(); });
    await page.goto(`http://127.0.0.1:${port}/?shot=nan&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 25000 });
    meshReport.nan = nanMsg;
    await ctx.close();

    // 5. Full Live Videos: REAL 360° Studio Turntable + Summer Highway + Winter Highway
    if (withVideo) {
      const vidRaw = path.join(outDir, '_raw_vid');
      fs.mkdirSync(vidRaw, { recursive: true });
      const vctx = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: vidRaw, size: { width: 1280, height: 720 } },
      });
      const vp = await vctx.newPage();
      await vp.goto(`http://127.0.0.1:${port}/proto.html?livery=1`, { waitUntil: 'networkidle' });
      await vp.waitForTimeout(1000);
      // Smooth full 360° drag rotation around the car in studio!
      await vp.mouse.move(640, 360);
      await vp.mouse.down();
      for (let step = 0; step < 64; step++) {
        await vp.mouse.move(640 + (step + 1) * 16.5, 360, { steps: 2 });
        await vp.waitForTimeout(75);
      }
      await vp.mouse.up();
      await vp.waitForTimeout(400);
      // Toggle livery OFF for final clean rear/side pass
      await vp.locator('button', { hasText: 'Страховка' }).click();
      await vp.waitForTimeout(500);
      await vp.mouse.move(900, 360);
      await vp.mouse.down();
      for (let step = 0; step < 28; step++) {
        await vp.mouse.move(900 - (step + 1) * 18, 360, { steps: 2 });
        await vp.waitForTimeout(70);
      }
      await vp.mouse.up();
      await vp.waitForTimeout(400);
      await vp.close();
      const rawPath = await vp.video().path();
      await vctx.close();
      fs.copyFileSync(rawPath, path.join(outDir, 'video_studio_turntable.webm'));
      fs.rmSync(vidRaw, { recursive: true, force: true });

      // Live Summer Highway Video (with Absolut livery, lane changes, braking lights, turn signals)
      await recordHighwayClip(browser, port, path.join(outDir, 'video_highway_summer.webm'), 0, true);
      // Live Winter Highway Video (snow, slip, brake lights, turn signals)
      await recordHighwayClip(browser, port, path.join(outDir, 'video_highway_winter.webm'), 1, true);
    }

    meshReport.errors = errors;
    fs.writeFileSync(path.join(outDir, 'vehicle-metrics.json'), JSON.stringify(meshReport, null, 2));
    console.log(`VEHICLE CAPTURE OK out=${outDir} glb=${glbSizeKb}KB errors=${errors.length} nan=${nanMsg}`);
    process.exit(errors.length > 0 ? 1 : 0);
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }
}

if (cmd === 'critic-init') {
  const shots = fs.readdirSync(outDir).filter((f) => /\.(png|webm|mp4)$/i.test(f)).sort();
  const concept = path.join(ROOT, 'docs', 'references', 'visual-bench', 'kometa-gt-concept.jpg');
  const visCasesDir = path.join(ROOT, 'docs', 'learning', 'visual-cases');
  const antiRefs = fs.existsSync(visCasesDir)
    ? fs.readdirSync(visCasesDir).filter((f) => /_bad\.(png|jpg|jpeg)$/i.test(f)).map((f) => path.join(visCasesDir, f))
    : [];
  const rubricPath = path.join(ROOT, '.agents', 'skills', 'threejs-web-qa', 'references', 'vehicle-3d-critic.md');

  const prompt = [
    '# Задание для Независимого 3D-Критика Автомобиля (Unprimed)',
    '',
    `1. Сначала ОБЯЗАТЕЛЬНО прочитай рубрику через \`read_file\`: \`${rubricPath}\``,
    '2. НЕ читай исходный код, скрипты Blender или планы разработки.',
    '3. Посмотри через `read_file` концепт-эталон:',
    fs.existsSync(concept) ? `   - \`${concept}\`` : '   - (эталон не найден)',
    '4. Посмотри через `read_file` анти-референсы (забракованные ранее кадры):',
    ...(antiRefs.length ? antiRefs.map((p) => `   - \`${p}\``) : ['   - (нет)']),
    '5. Посмотри ВСЕ рендеры и видео проверяемой модели через `read_file`:',
    ...shots.map((f) => `   - \`${path.join(outDir, f)}\``),
    '',
    `6. Запиши отчёт в \`${path.join(outDir, 'critic-report.md')}\` и строгий JSON-вердикт в \`${path.join(outDir, 'critic-verdict.json')}\`.`,
    '7. Вердикт `SHIP` разрешён ТОЛЬКО при 0 Blockers и 0 Majors.',
  ].join('\n');

  const promptPath = path.join(outDir, 'critic-prompt.md');
  fs.writeFileSync(promptPath, prompt, 'utf8');
  console.log(`VEHICLE CRITIC-INIT prompt=${promptPath} assets=${shots.length} antiRefs=${antiRefs.length}`);
  process.exit(0);
}

if (cmd === 'check') {
  const verdictPath = path.join(outDir, 'critic-verdict.json');
  if (!fs.existsSync(verdictPath)) {
    console.error(`VEHICLE CHECK FAIL missing ${verdictPath}`);
    process.exit(2);
  }
  const v = JSON.parse(fs.readFileSync(verdictPath, 'utf8'));
  const blockers = Array.isArray(v.blockers) ? v.blockers.length : 0;
  const majors = Array.isArray(v.majors) ? v.majors.length : 0;
  const pass = v.verdict === 'SHIP' && blockers === 0 && majors === 0;
  console.log(`VEHICLE VERDICT=${v.verdict} score=${v.score_10}/10 blockers=${blockers} majors=${majors}`);
  console.log(`VEHICLE RESULT ${pass ? 'PASS' : 'FAIL'}`);
  process.exit(pass ? 0 : 1);
}
