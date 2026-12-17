#!/usr/bin/env node
/**
 * Product Design Director v2.0 — UI Visual QA, Legacy Purge, Figma Sheets & Blind Critic CLI.
 * Zero extra npm dependencies (uses Node stdlib + project's playwright-core).
 *
 * Commands:
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs inventory [--out docs/ui/screen-matrix.json]
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs figma-fetch --url "<figma_url>" --out docs/ui/figma-bench
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs legacy-check [--spec docs/ui/figma-spec.json]
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs capture --out .qa-ui [--port 4189] [--video] [--viewports desktop,portrait,landscape] [--screens all|<csv>] [--spec docs/ui/figma-spec.json]
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs sheets --shots .qa-ui [--figma docs/ui/figma-bench] [--matrix docs/ui/screen-matrix.json] --out .qa-ui/sheets
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs critic-init --dir .qa-ui [--figma docs/ui/figma-bench]
 *   node .agents/skills/product-design-director/scripts/ui-qa.mjs critic-check --dir .qa-ui
 */
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadEnvLocal,
  cmdFigmaDump,
  cmdFigmaAssets,
  cmdFrameCoverage,
  cmdNodeDiff,
  cmdPixelDiff,
  cmdTreeDiff,
} from './figma-fidelity-engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_DIR = path.resolve(__dirname, '..');
const ROOT = process.cwd();
loadEnvLocal(ROOT);

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

function opt(flag, fallback = '') {
  const i = args.indexOf(`--${flag}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
}
function hasFlag(flag) {
  return args.includes(`--${flag}`);
}

const CANONICAL_STATES = [
  { id: 'loading', screen: 'loading', group: 'boot', label: 'Загрузка / Splash' },
  { id: 'garage_insurance', screen: 'garage', group: 'home', label: 'Главная — Страховка (Год 1, белая GT)' },
  { id: 'garage_osago_selected', screen: 'garage', group: 'home', label: 'Главная — Выбран ОСАГО (зачёркнутый баланс)' },
  { id: 'menu_kasko', screen: 'garage', group: 'home', label: 'Главная — Выбрано Каско (нижнее свечение)' },
  { id: 'menu_both', screen: 'garage', group: 'home', label: 'Главная — Выбраны ОСАГО и Каско' },
  { id: 'menu_muted', screen: 'garage', group: 'home', label: 'Главная — Звук выключен' },
  { id: 'garage_black', screen: 'garage', group: 'home', label: 'Главная — Страховка (Год 1, чёрная GT)' },
  { id: 'garage_renewal_damaged', screen: 'garage', group: 'home', label: 'Главная — Продление (Год 2, ремонт под КАСКО)' },
  { id: 'garage_records_empty', screen: 'garage', group: 'home', label: 'Главная — Рекорды (пусто)' },
  { id: 'garage_records_full', screen: 'garage', group: 'home', label: 'Главная — Рекорды (Топ-100)' },
  { id: 'hud_summer', screen: 'hud', group: 'hud', label: 'HUD — Летняя трасса' },
  { id: 'hud_winter', screen: 'hud', group: 'hud', label: 'HUD — Зимняя трасса (снег)' },
  { id: 'hud_gas_mobile', screen: 'hud', group: 'hud', label: 'HUD — Тянем газ (мобилка 390×844)' },
  { id: 'hud_police_siren', screen: 'hud', group: 'hud', label: 'HUD — Пост ДПС и погоня' },
  { id: 'hud_service_soon', screen: 'hud', group: 'hud', label: 'HUD — Баннер «Скоро автосервис» (синий)' },
  { id: 'hud_service_enter', screen: 'hud', group: 'hud', label: 'HUD — Баннер «Автосервис — заезжаем»' },
  { id: 'hud_service_open', screen: 'hud', group: 'hud', label: 'HUD — Баннер «Нужно в автосервис» (красный)' },
  { id: 'hud_damage', screen: 'hud', group: 'hud', label: 'HUD — Баннер «Ущерб кузову» с монетами' },
  { id: 'hud_streak', screen: 'hud', group: 'hud', label: 'HUD — Баннер «Отличное вождение» (золото)' },
  { id: 'hud_toasts', screen: 'hud', group: 'hud', label: 'HUD — Стек микро-тостов (+6% заряда / +3 монеты)' },
  { id: 'hud_ctrl_hint', screen: 'hud', group: 'hud', label: 'HUD — Уведомление об управлении (86:855 / 86:972)' },
  { id: 'pause', screen: 'pause', group: 'modal', label: 'Пауза и настройки (звук включён)' },
  { id: 'pause_muted', screen: 'pause', group: 'modal', label: 'Пауза — звук выключен (без слайдера)' },
  { id: 'police_check', screen: 'policeCheck', group: 'modal', label: 'Проверка ДПС — выбор' },
  { id: 'police_ok', screen: 'policeOk', group: 'modal', label: 'Проверка ДПС — документы в порядке' },
  { id: 'protocol_normal', screen: 'protocol', group: 'modal', label: 'Протокол ДПС — обычный штраф' },
  { id: 'protocol_debt', screen: 'protocol', group: 'modal', label: 'Протокол ДПС — уход в долг' },
  { id: 'caught_fine', screen: 'caught', group: 'modal', label: 'Погоня — остановка со штрафами КоАП' },
  { id: 'caught_arrest', screen: 'caught', group: 'modal', label: 'Погоня — арест 15 суток (ст. 19.3)' },
  { id: 'station_default', screen: 'station', group: 'modal', label: 'Автосервис — базовый (Figma 19:2938)' },
  { id: 'station_nocoins', screen: 'station', group: 'modal', label: 'Автосервис — нет монет (Figma 19:3075)' },
  { id: 'station_repair_pvu', screen: 'station', group: 'modal', label: 'Автосервис — Ремонт + ПВУ' },
  { id: 'station_charge', screen: 'station', group: 'modal', label: 'Автосервис — Заряд' },
  { id: 'breakdown_paid', screen: 'breakdown', group: 'modal', label: 'Поломка — Платный эвакуатор' },
  { id: 'breakdown_kasko', screen: 'breakdown', group: 'modal', label: 'Поломка — Эвакуатор по КАСКО' },
  { id: 'over_default', screen: 'over', group: 'modal', label: 'Итоги заезда — базовый (Figma 19:2190)' },
  { id: 'over_nick_ok', screen: 'over', group: 'modal', label: 'Итоги заезда — корректный ник (Figma 19:2324)' },
  { id: 'over_nick_err', screen: 'over', group: 'modal', label: 'Итоги заезда — ошибка ника (Figma 19:2417)' },
  { id: 'over_total', screen: 'over', group: 'modal', label: 'Итоги заезда — Тотал и выплаты' },
  { id: 'over_record', screen: 'over', group: 'modal', label: 'Итоги заезда — Ввод ника в рекорды' },
  { id: 'year_report_debt', screen: 'yearReport', group: 'modal', label: 'Итоги года (365 дн.) + % по долгу ЦБ' },
  { id: 'kbm_lesson', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 1 (Базовый тариф)' },
  { id: 'kbm_kt', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 2 (КТ)' },
  { id: 'kbm_kbm', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 3 (КБМ)' },
  { id: 'kbm_kvs', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 4 (КВС)' },
  { id: 'kbm_km', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 5 (КМ)' },
  { id: 'kbm_ko', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 6 (КО)' },
  { id: 'kbm_ks', screen: 'kbm', group: 'modal', label: 'Урок ОСАГО — Шаг 7 (КС, финал)' },
  { id: 'kbm_why', screen: 'kbm', group: 'modal', label: 'Почему изменился КБМ' },
  { id: 'no_coins_modal', screen: 'noCoinsModal', group: 'modal', label: 'Не хватает денег на полис' },
];

const VIEWPORTS = {
  desktop: { name: 'desktop', width: 1280, height: 720, hasTouch: false, isMobile: false },
  portrait: { name: 'portrait', width: 390, height: 844, hasTouch: true, isMobile: true },
  landscape: { name: 'landscape', width: 844, height: 390, hasTouch: true, isMobile: true },
};

const KEY_RESPONSIVE_STATES = [
  'garage_insurance',
  'garage_osago_selected',
  'garage_black',
  'garage_renewal_damaged',
  'hud_summer',
  'hud_police_siren',
  'pause',
  'station_repair_pvu',
  'protocol_debt',
  'over_total',
  'year_report_debt',
  'kbm_lesson',
];

function loadPlaywright() {
  const req = createRequire(path.resolve(ROOT, 'package.json'));
  return req('playwright-core');
}

function findBrowser() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const roots = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(homedir(), '.cache', 'ms-playwright'),
    path.join(homedir(), 'Library', 'Caches', 'ms-playwright'),
  ];
  for (const base of roots) {
    if (!base || !fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      for (const rel of [
        'chrome-win64/chrome.exe',
        'chrome-win/chrome.exe',
        'chrome-linux64/chrome',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      ]) {
        const p = path.join(base, d, rel);
        if (fs.existsSync(p)) return p;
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
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chromium/Chrome executable not found. Set CHROME env var.');
}

function findFfmpeg() {
  if (process.env.FFMPEG && fs.existsSync(process.env.FFMPEG)) return process.env.FFMPEG;
  const roots = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(homedir(), '.cache', 'ms-playwright'),
  ];
  for (const base of roots) {
    if (!base || !fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base).filter((n) => n.startsWith('ffmpeg-')).sort().reverse()) {
      for (const rel of ['ffmpeg-win64.exe', 'ffmpeg-linux', 'ffmpeg-mac']) {
        const p = path.join(base, d, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return 'ffmpeg';
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (!exts || exts.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

function relPath(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function readJsonSafe(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function printUsage() {
  console.log([
    'Usage: node ui-qa.mjs <command> [options]',
    'Commands:',
    '  inventory [--out docs/ui/screen-matrix.json]',
    '  figma-fetch --url "<figma_url>" --out docs/ui/figma-bench',
    '  figma-specs --url "<figma_url>" --nodes "<csv>" [--out docs/ui/figma-nodes.json]',
    '  legacy-check [--spec docs/ui/figma-spec.json]',
    '  capture --out .qa-ui [--port 4189] [--video] [--viewports desktop,portrait,landscape] [--screens all|<csv>] [--spec docs/ui/figma-spec.json]',
    '  sheets --shots .qa-ui [--figma docs/ui/figma-bench] [--matrix docs/ui/screen-matrix.json] --out .qa-ui/sheets',
    '  critic-init --dir .qa-ui [--figma docs/ui/figma-bench]',
    '  critic-check --dir .qa-ui',
  ].join('\n'));
}

/* =========================== 1. INVENTORY =========================== */
async function cmdInventory() {
  const outPath = path.resolve(ROOT, opt('out', 'docs/ui/screen-matrix.json'));
  const htmlPath = path.join(ROOT, 'index.html');
  const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '';

  const sectionIds = [...html.matchAll(/<section\s+[^>]*id="([^"]+)"[^>]*class="[^"]*\bscreen\b/gi)].map((m) => m[1]);
  const inlineSvgs = (html.match(/<svg\b/gi) || []).length;

  const cssFiles = walkFiles(path.join(ROOT, 'src'), ['.css']).map((f) => ({
    path: relPath(f),
    bytes: fs.statSync(f).size,
  }));

  const iconsPath = path.join(ROOT, 'src', 'icons.ts');
  const iconKeys = fs.existsSync(iconsPath)
    ? [...fs.readFileSync(iconsPath, 'utf8').matchAll(/^\s*([a-zA-Z0-9_]+)\s*:\s*svg\(/gm)].map((m) => m[1])
    : [];

  const existing = readJsonSafe(outPath, null);
  const existingMap = new Map((existing?.states || []).map((s) => [s.id, s]));

  const states = CANONICAL_STATES.map((st) => {
    const prev = existingMap.get(st.id) || {};
    return {
      id: st.id,
      screen: st.screen,
      group: st.group,
      label: st.label,
      coverage: prev.coverage || 'UNCLASSIFIED',
      figmaNodeId: prev.figmaNodeId || null,
      figmaRef: prev.figmaRef || null,
      figmaRefMobile: prev.figmaRefMobile || null,
      anchorFrames: prev.anchorFrames || [],
      extrapolationRecipe: prev.extrapolationRecipe || '',
    };
  });

  // Add any newly discovered HTML sections not covered by CANONICAL_STATES
  const knownScreens = new Set(states.map((s) => s.screen));
  for (const sid of sectionIds) {
    if (!knownScreens.has(sid)) {
      states.push({
        id: sid,
        screen: sid,
        group: 'discovered',
        label: `Discovered section #${sid}`,
        coverage: 'UNCLASSIFIED',
        figmaNodeId: null,
        figmaRef: null,
        figmaRefMobile: null,
        anchorFrames: [],
        extrapolationRecipe: '',
      });
    }
  }

  const matrix = {
    generatedAt: new Date().toISOString(),
    htmlScreens: sectionIds,
    cssFiles,
    iconInventory: {
      iconsTsKeys: iconKeys,
      indexHtmlInlineSvgs: inlineSvgs,
    },
    summary: {
      totalStates: states.length,
      inFigma: states.filter((s) => s.coverage === 'IN_FIGMA').length,
      extrapolated: states.filter((s) => s.coverage === 'EXTRAPOLATED_FROM_FIGMA').length,
      unclassified: states.filter((s) => s.coverage === 'UNCLASSIFIED').length,
    },
    states,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(matrix, null, 2), 'utf8');
  console.log(`UI INVENTORY file=${relPath(outPath)} htmlScreens=${sectionIds.length} states=${states.length} cssFiles=${cssFiles.length} iconsTs=${iconKeys.length} inlineSvgs=${inlineSvgs}`);
  console.log(`UI INVENTORY COVERAGE inFigma=${matrix.summary.inFigma} extrapolated=${matrix.summary.extrapolated} unclassified=${matrix.summary.unclassified}`);
  console.log('UI INVENTORY RESULT PASS');
  return 0;
}

/* =========================== 2. FIGMA-FETCH (Tier-2 Fallback) =========================== */
async function cmdFigmaFetch() {
  const url = opt('url');
  const outDir = path.resolve(ROOT, opt('out', 'docs/ui/figma-bench'));
  const token = process.env.FIGMA_TOKEN;
  if (!url) {
    console.error('UI FIGMA-FETCH FAIL missing --url "<figma_url>"');
    return 3;
  }
  if (!token) {
    console.error('UI FIGMA-FETCH FAIL FIGMA_TOKEN env var is not set. Prefer Tier-1 Figma MCP (figma_figma:get_design_context + get_screenshot), or set $env:FIGMA_TOKEN for REST fallback.');
    return 2;
  }
  const m = url.match(/figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)/);
  if (!m) {
    console.error(`UI FIGMA-FETCH FAIL could not parse fileKey from URL: ${url}`);
    return 3;
  }
  const fileKey = m[1];
  const nodeMatch = url.match(/node-id=([0-9]+-[0-9]+)/);
  const nodeId = nodeMatch ? nodeMatch[1].replace('-', ':') : null;

  const headers = { 'X-Figma-Token': token };
  const endpoint = nodeId
    ? `https://api.figma.com/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`
    : `https://api.figma.com/v1/files/${fileKey}?depth=2`;

  const res = await fetch(endpoint, { headers });
  if (!res.ok) {
    console.error(`UI FIGMA-FETCH FAIL HTTP ${res.status}: ${await res.text()}`);
    return 2;
  }
  const data = await res.json();
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'figma-raw.json'), JSON.stringify(data, null, 2), 'utf8');

  const frames = [];
  const collectFrames = (node) => {
    if (!node) return;
    if (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') {
      frames.push({ id: node.id, name: node.name });
      return;
    }
    if (Array.isArray(node.children)) {
      for (const c of node.children) collectFrames(c);
    }
  };
  if (nodeId && data.nodes?.[nodeId]?.document) {
    const doc = data.nodes[nodeId].document;
    if (doc.type === 'FRAME') frames.push({ id: doc.id, name: doc.name });
    else collectFrames(doc);
  } else if (data.document) {
    collectFrames(data.document);
  }

  let downloaded = 0;
  if (frames.length) {
    const ids = frames.map((f) => f.id).join(',');
    const imgRes = await fetch(`https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(ids)}&format=png&scale=2`, { headers });
    const imgJson = await imgRes.json();
    const images = imgJson.images || {};
    for (const f of frames) {
      const imgUrl = images[f.id];
      if (!imgUrl) continue;
      const bin = await fetch(imgUrl);
      if (!bin.ok) continue;
      const safeName = f.name.toLowerCase().replace(/[^a-z0-9а-яё_-]+/gi, '_').replace(/^_+|_+$/g, '') || f.id.replace(':', '_');
      const pngPath = path.join(outDir, `${safeName}_${f.id.replace(':', '-')}.png`);
      fs.writeFileSync(pngPath, Buffer.from(await bin.arrayBuffer()));
      downloaded++;
      console.log(`UI FIGMA FRAME ${f.id} "${f.name}" -> ${relPath(pngPath)}`);
    }
  }
  console.log(`UI FIGMA-FETCH OK fileKey=${fileKey} frames=${frames.length} downloaded=${downloaded} out=${relPath(outDir)}`);
  return 0;
}

/* =========================== 2B. FIGMA-SPECS (Exact Node Tree Extractor) =========================== */
async function cmdFigmaSpecs() {
  const url = opt('url');
  const nodesArg = opt('nodes');
  const outPath = path.resolve(ROOT, opt('out', 'docs/ui/figma-nodes.json'));
  const token = process.env.FIGMA_TOKEN;
  if (!url) {
    console.error('UI FIGMA-SPECS FAIL missing --url "<figma_url>"');
    return 3;
  }
  if (!token) {
    console.error('UI FIGMA-SPECS FAIL FIGMA_TOKEN env var is not set.');
    return 2;
  }
  const m = url.match(/figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)/);
  if (!m) {
    console.error(`UI FIGMA-SPECS FAIL could not parse fileKey from URL: ${url}`);
    return 3;
  }
  const fileKey = m[1];
  let nodeIds = nodesArg ? nodesArg.split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (!nodeIds.length) {
    const matrix = readJsonSafe(path.resolve(ROOT, 'docs/ui/screen-matrix.json'), null);
    if (matrix?.states) {
      nodeIds = [...new Set(matrix.states.flatMap((s) => [s.figmaNodeId, ...(s.anchorFrames || [])]).filter(Boolean))];
    }
  }
  if (!nodeIds.length) {
    console.error('UI FIGMA-SPECS FAIL no --nodes provided and no figmaNodeId found in screen-matrix.json');
    return 3;
  }
  const res = await fetch(`https://api.figma.com/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeIds.join(','))}&depth=6`, {
    headers: { 'X-Figma-Token': token },
  });
  if (!res.ok) {
    console.error(`UI FIGMA-SPECS FAIL HTTP ${res.status}: ${await res.text()}`);
    return 2;
  }
  const data = await res.json();
  const fmtColor = (c, op = 1) => {
    if (!c) return null;
    const a = Number(((c.a ?? 1) * (op ?? 1)).toFixed(3));
    return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
  };
  const fmtPaints = (arr) =>
    (arr || [])
      .filter((f) => f.visible !== false)
      .map((f) => {
        if (f.type === 'SOLID') return { type: 'SOLID', color: fmtColor(f.color, f.opacity) };
        if (f.type === 'IMAGE') return { type: 'IMAGE', imageRef: f.imageRef, scaleMode: f.scaleMode };
        if (f.gradientStops) {
          return {
            type: f.type,
            stops: f.gradientStops.map((s) => ({ pos: Number(s.position.toFixed(2)), color: fmtColor(s.color, f.opacity ?? 1) })),
          };
        }
        return { type: f.type };
      });
  const compactNode = (node, rootBox, depth = 0) => {
    if (!node || node.visible === false || depth > 5) return null;
    const b = node.absoluteBoundingBox;
    const out = {
      id: node.id,
      type: node.type,
      name: node.name,
      box: b ? { x: Math.round(b.x - rootBox.x), y: Math.round(b.y - rootBox.y), w: Math.round(b.width), h: Math.round(b.height) } : undefined,
    };
    if (node.cornerRadius !== undefined) out.radius = Math.round(node.cornerRadius);
    else if (node.rectangleCornerRadii) out.radii = node.rectangleCornerRadii.map(Math.round);
    if (node.opacity !== undefined && node.opacity < 0.99) out.opacity = Number(node.opacity.toFixed(2));
    if (node.paddingLeft !== undefined) {
      out.padding = [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft].map((v) => Math.round(v || 0));
      out.gap = Math.round(node.itemSpacing || 0);
    }
    const fills = fmtPaints(node.fills);
    if (fills.length) out.fills = fills;
    const strokes = fmtPaints(node.strokes);
    if (strokes.length) {
      out.strokes = strokes;
      out.strokeWeight = node.strokeWeight;
    }
    const effects = (node.effects || []).filter((e) => e.visible !== false).map((e) => ({
      type: e.type,
      radius: Math.round(e.radius || 0),
      offset: e.offset ? [Math.round(e.offset.x), Math.round(e.offset.y)] : undefined,
      color: e.color ? fmtColor(e.color) : undefined,
    }));
    if (effects.length) out.effects = effects;
    if (node.type === 'TEXT') {
      out.text = node.characters;
      out.font = {
        family: node.style?.fontFamily,
        weight: node.style?.fontWeight,
        size: node.style?.fontSize,
        lineHeight: node.style?.lineHeightPx ? Math.round(node.style.lineHeightPx) : undefined,
      };
    }
    if (Array.isArray(node.children) && node.type !== 'VECTOR' && node.type !== 'BOOLEAN_OPERATION') {
      const kids = node.children.map((c) => compactNode(c, rootBox, depth + 1)).filter(Boolean);
      if (kids.length) out.children = kids;
    }
    return out;
  };
  const frames = {};
  for (const id of nodeIds) {
    const doc = data.nodes?.[id]?.document;
    if (!doc) continue;
    frames[id] = compactNode(doc, doc.absoluteBoundingBox || { x: 0, y: 0 }, 0);
  }
  const payload = {
    extractedAt: new Date().toISOString(),
    fileKey,
    figmaUrl: url,
    frameCount: Object.keys(frames).length,
    frames,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`UI FIGMA-SPECS OK fileKey=${fileKey} frames=${payload.frameCount} out=${relPath(outPath)}`);
  return 0;
}

/* =========================== 3. LEGACY-CHECK =========================== */
async function cmdLegacyCheck() {
  const specPath = opt('spec', 'docs/ui/figma-spec.json');
  const resolvedSpec = path.resolve(ROOT, specPath);
  const spec = readJsonSafe(resolvedSpec, null);

  const failures = [];
  const warnings = [];

  const cssFiles = walkFiles(path.join(ROOT, 'src'), ['.css']);
  const codeFiles = [
    path.join(ROOT, 'index.html'),
    ...cssFiles,
    ...walkFiles(path.join(ROOT, 'src'), ['.ts']),
  ].filter((f) => fs.existsSync(f));

  const stripCssComments = (txt) => txt.replace(/\/\*[\s\S]*?\*\//g, '');

  // 1. Check for temporary Figma asset URLs anywhere in project code
  const tempUrlRe = /https?:\/\/(?:figma-alpha-api\.s3|s3-alpha-sig\.figma\.com|www\.figma\.com\/file\/)/i;
  for (const f of codeFiles) {
    const text = fs.readFileSync(f, 'utf8');
    if (tempUrlRe.test(text)) {
      failures.push(`TEMPORARY_FIGMA_URL in ${relPath(f)} (download assets locally!)`);
    }
  }

  // 2. Check for raw emojis in index.html & src/icons.ts
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const f of [path.join(ROOT, 'index.html'), path.join(ROOT, 'src', 'icons.ts')]) {
    if (!fs.existsSync(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (emojiRe.test(line)) {
        warnings.push(`RAW_EMOJI ${relPath(f)}:${idx + 1}: ${line.trim().slice(0, 80)}`);
      }
    });
  }

  // 3. Check retiredLegacy rules from figma-spec.json (strict enforcement when spec exists)
  if (spec?.retiredLegacy) {
    const rl = spec.retiredLegacy;
    for (const retiredFile of rl.files || []) {
      const abs = path.resolve(ROOT, retiredFile);
      if (fs.existsSync(abs)) {
        failures.push(`RETIRED_FILE_EXISTS ${retiredFile}`);
      }
      const base = path.basename(retiredFile);
      for (const f of codeFiles) {
        const text = fs.readFileSync(f, 'utf8');
        if (text.includes(`'${retiredFile}'`) || text.includes(`./${base}`)) {
          failures.push(`RETIRED_IMPORT ${retiredFile} referenced in ${relPath(f)}`);
        }
      }
    }

    for (const token of rl.tokens || []) {
      const re = new RegExp(`(?<![a-zA-Z0-9_-])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_-])`);
      for (const f of [...cssFiles, path.join(ROOT, 'index.html')]) {
        if (!fs.existsSync(f)) continue;
        const clean = f.endsWith('.css') ? stripCssComments(fs.readFileSync(f, 'utf8')) : fs.readFileSync(f, 'utf8');
        if (re.test(clean)) {
          failures.push(`RETIRED_TOKEN ${token} found in ${relPath(f)}`);
        }
      }
    }

    for (const hex of rl.colors || []) {
      const re = new RegExp(hex.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      for (const f of [...cssFiles, path.join(ROOT, 'index.html')]) {
        if (!fs.existsSync(f)) continue;
        const clean = f.endsWith('.css') ? stripCssComments(fs.readFileSync(f, 'utf8')) : fs.readFileSync(f, 'utf8');
        if (re.test(clean)) {
          failures.push(`RETIRED_COLOR ${hex} found in ${relPath(f)}`);
        }
      }
    }

    for (const sel of rl.selectors || []) {
      const re = new RegExp(`(?<![a-zA-Z0-9_-])${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_-])`);
      for (const f of cssFiles) {
        const clean = stripCssComments(fs.readFileSync(f, 'utf8'));
        if (re.test(clean)) {
          failures.push(`RETIRED_SELECTOR ${sel} found in ${relPath(f)}`);
        }
      }
    }
  } else {
    // Baseline audit mode (before Figma spec is created)
    warnings.push(`NO_FIGMA_SPEC (${specPath} not found) — running baseline legacy audit only`);
    if (cssFiles.length >= 3) {
      warnings.push(`STACKED_CSS_LAYERS (${cssFiles.length} files: ${cssFiles.map(relPath).join(', ')})`);
    }
    const styleCss = path.join(ROOT, 'src', 'style.css');
    if (fs.existsSync(styleCss)) {
      const txt = fs.readFileSync(styleCss, 'utf8');
      if (/#ff8a3d|#ff7a2f/i.test(txt)) {
        warnings.push('LEGACY_ORANGE_THEME_GHOSTS detected in src/style.css (#ff8a3d/#ff7a2f)');
      }
    }
  }

  // 4. Verify HUD default-deny pointer-events rule exists in CSS
  const allCssText = cssFiles.map((f) => stripCssComments(fs.readFileSync(f, 'utf8'))).join('\n');
  if (!/#hud\.show\s*>\s*\*\s*\{[^}]*pointer-events\s*:\s*none/i.test(allCssText)) {
    failures.push('MISSING_HUD_DEFAULT_PASSTHROUGH (#hud.show > * { pointer-events: none; } required by L-037)');
  }

  for (const w of warnings) console.log(`UI LEGACY WARN ${w}`);
  for (const f of failures) console.log(`UI LEGACY FAIL ${f}`);
  const pass = failures.length === 0;
  console.log(`UI LEGACY SUMMARY cssFiles=${cssFiles.length} failures=${failures.length} warnings=${warnings.length} specLoaded=${Boolean(spec)}`);
  console.log(`UI LEGACY RESULT ${pass ? 'PASS' : 'FAIL'}`);
  return pass ? 0 : 2;
}

/* =========================== 4. CAPTURE =========================== */
async function startPreviewServer(port) {
  const viteBin = path.resolve(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 45; i++) {
    try {
      const r = await fetch(base);
      if (r.ok) return { server, base };
    } catch { /* waiting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  server.kill();
  throw new Error(`Vite preview failed to start on ${base}`);
}

const SUMMER_DATE_INIT = () => {
  try { localStorage.setItem('doroga.osagoLessonSeen', '1'); } catch {}
  const OrigDate = Date;
  class FixedDate extends OrigDate {
    constructor(...a) { super(...(a.length ? a : [2026, 6, 15, 12, 0, 0])); }
    static now() { return new OrigDate(2026, 6, 15, 12, 0, 0).getTime(); }
  }
  window.Date = FixedDate;
};

async function runDomAuditOnPage(page, { stateId, viewportName, isMobile, requiredFonts }) {
  return page.evaluate(({ stateId, isMobile, requiredFonts }) => {
    const issues = [];
    const warnings = [];

    // 1. Horizontal overflow
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    if (overflowX > 2) {
      issues.push(`HORIZONTAL_OVERFLOW (${overflowX}px)`);
    }

    // 2. Active screen check
    const activeScreens = [...document.querySelectorAll('.screen.show')];
    if (activeScreens.length === 0) {
      issues.push('NO_ACTIVE_SCREEN');
    }

    // 3. Primary CTA visibility & viewport clipping
    const topScreen = activeScreens[activeScreens.length - 1];
    if (topScreen && topScreen.id !== 'hud' && topScreen.id !== 'loading') {
      const ctas = [...topScreen.querySelectorAll('button.go, button[data-primary="true"]')].filter((el) => {
        const st = getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden' && !el.hasAttribute('hidden') && el.offsetParent !== null;
      });
      for (const cta of ctas) {
        const r = cta.getBoundingClientRect();
        if (r.width < 10 || r.height < 10) {
          issues.push(`CTA_COLLAPSED (#${cta.id || cta.className})`);
        } else if (r.bottom > window.innerHeight + 2 || r.top < -2 || r.left < -2 || r.right > window.innerWidth + 2) {
          issues.push(`CTA_CLIPPED (#${cta.id || cta.className}: top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} vh=${window.innerHeight})`);
        }
      }

      // Check panel itself isn't clipped horizontally, and critical drawer body content isn't clipped behind footer
      const panel = topScreen.querySelector('.panel, .paper, .drawer');
      if (panel) {
        const pr = panel.getBoundingClientRect();
        if (pr.left < -2 || pr.right > window.innerWidth + 2) {
          issues.push(`PANEL_HORIZONTAL_CLIP (left=${Math.round(pr.left)} right=${Math.round(pr.right)} vw=${window.innerWidth})`);
        }
        const body = topScreen.querySelector('.drawer-body');
        if (body) {
          const br = body.getBoundingClientRect();
          const criticalSels = ['#recordNickname', '#recordEmail', '#osagoNext', '#osagoSkip', '#stPvuBtn', '#stRepairBtn', '#stChargeBtn', '#caughtArticle', '#prFine .p-debt', '#shakeSeg', '#yrNextPreview'];
          for (const sel of criticalSels) {
            const el = body.querySelector(sel);
            if (!el) continue;
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
            const er = el.getBoundingClientRect();
            if (er.width < 2 || er.height < 2) continue;
            if (er.bottom > br.bottom + 3 || er.right > br.right + 3) {
              issues.push(`DRAWER_CONTENT_CLIPPED (${sel}: bot=${Math.round(er.bottom)}>${Math.round(br.bottom)} right=${Math.round(er.right)}>${Math.round(br.right)})`);
            }
          }
        }
      }
    }

    // 4. Touch targets & mobile blur ban on mobile viewports
    if (isMobile && topScreen) {
      const btns = [...topScreen.querySelectorAll('button, input[type="range"]')].filter((el) => {
        const st = getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden' && !el.hasAttribute('hidden') && el.offsetParent !== null;
      });
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        // Account for zero-layout-shift ::after touch hit-box extenders (v8.0)
        const aft = getComputedStyle(b, '::after');
        let effW = r.width;
        let effH = r.height;
        if (aft && aft.content && aft.content !== 'none' && aft.position === 'absolute') {
          const aw = parseFloat(aft.width);
          const ah = parseFloat(aft.height);
          if (Number.isFinite(aw) && aw > effW) effW = aw;
          if (Number.isFinite(ah) && ah > effH) effH = ah;
        }
        if (r.width > 0 && r.height > 0 && Math.min(effW, effH) < 30 && !b.classList.contains('car-swatch') && !b.classList.contains('kbm-why') && !b.classList.contains('osago-help') && !b.classList.contains('osago-skip') && !b.classList.contains('osago-factor')) {
          warnings.push(`SMALL_TOUCH_TARGET (#${b.id || b.className}: ${Math.round(effW)}x${Math.round(effH)})`);
        }
      }

      // Mobile backdrop-filter blur check on HUD (AGENTS.md)
      if (stateId.startsWith('hud_')) {
        const hudEls = [topScreen, ...topScreen.querySelectorAll('*')];
        for (const el of hudEls) {
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
          const bf = st.backdropFilter || st.webkitBackdropFilter || 'none';
          if (bf && bf !== 'none' && bf.includes('blur')) {
            warnings.push(`MOBILE_HUD_BLUR (#${el.id || el.className}: ${bf})`);
            break;
          }
        }
      }
    }

    // 5. HUD Overlaps & L-037 Touch Passthrough & L-041 Transparent Raster Chrome Purity
    let hudOverlaps = [];
    let touchCheck = null;
    if (stateId.startsWith('hud_')) {
      const HUD_SELECTORS = ['#fuelBox', '#hpBox', '#calendarPill', '#coinsBox', '#insChips', '#banner', '#toast', '#comboBadge', '#comboBadgeCoins', '#ctrlHint', '#touchHint', '.speedo', '#pedBrake', '#pedGas'];
      const rects = [];
      for (const sel of HUD_SELECTORS) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
        if (el.hasAttribute('hidden') || el.classList.contains('hide')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        rects.push({ sel, left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
      const unifiedDock = hud.dataset.dock === 'unified';
      const isIntentionalCompound = (a, b) => {
        if (!unifiedDock) return false;
        const pair = [a, b].sort().join('|');
        if (pair === '#calendarPill|.speedo') return true;
        if (isMobile && window.innerHeight > window.innerWidth) {
          if (pair === '#calendarPill|#pedBrake' || pair === '#calendarPill|#pedGas') return true;
          if (pair === '#pedBrake|.speedo' || pair === '#pedGas|.speedo') return true;
        }
        return false;
      };
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          if (isIntentionalCompound(a.sel, b.sel)) continue;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 2 && oy > 2) {
            hudOverlaps.push({ a: a.sel, b: b.sel, area: Math.round(ox * oy) });
          }
        }
      }
      if (hudOverlaps.length) {
        issues.push(`HUD_OVERLAP (${hudOverlaps.map((o) => `${o.a}x${o.b}`).join(', ')})`);
      }

      if (isMobile) {
        const touchEl = document.getElementById('touch');
        const pfEl = document.getElementById('policeFlash');
        const controls = ['#pedBrake', '#pedGas', '#muteHud', '#fsHud', '#pauseBtn'];
        const visibleControls = controls
          .map((sel) => ({ sel, el: document.querySelector(sel) }))
          .filter(({ el }) => el && getComputedStyle(el).display !== 'none' && !el.hasAttribute('hidden'));
        const controlRects = visibleControls
          .map(({ sel, el }) => ({ sel, el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 1 && r.height > 1);
        const inControl = (x, y) => controlRects.some(({ r }) => x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3);
        const prevHidden = pfEl ? pfEl.hidden : true;
        if (pfEl) pfEl.hidden = false;
        const blocked = [];
        const ys = [Math.max(4, innerHeight - 30), Math.max(4, innerHeight - 90), Math.max(4, innerHeight - 160), Math.round(innerHeight * 0.5)];
        for (const y of ys) {
          for (const xf of [0.16, 0.32, 0.5, 0.68, 0.84]) {
            const x = Math.round(innerWidth * xf);
            if (inControl(x, y)) continue;
            const hit = document.elementFromPoint(x, y);
            if (hit !== touchEl) {
              blocked.push({ x, y, hit: hit ? (hit.id ? `#${hit.id}` : hit.tagName.toLowerCase()) : 'null' });
            }
          }
        }
        const missingControls = [];
        for (const { sel, el, r } of controlRects) {
          const hit = document.elementFromPoint(Math.round((r.left + r.right) / 2), Math.round((r.top + r.bottom) / 2));
          if (!hit || (hit !== el && !el.contains(hit))) missingControls.push(sel);
        }
        if (pfEl) pfEl.hidden = prevHidden;
        touchCheck = { ok: blocked.length === 0 && missingControls.length === 0, blockedCount: blocked.length, missingControls };
        if (!touchCheck.ok) {
          issues.push(`HUD_TOUCH_PASSTHROUGH_FAIL (blocked=${blocked.length} missing=${missingControls.join(',')})`);
        }
      }
    }

    // 6. Font verification (if spec lists required font families)
    const loadedFonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
    for (const reqFont of requiredFonts) {
      if (!loadedFonts.some((lf) => lf.toLowerCase() === reqFont.toLowerCase())) {
        issues.push(`FONT_NOT_LOADED (${reqFont})`);
      }
    }

    // 7. L-041 Transparent Raster Chrome Gate (DOUBLE_BORDER_ASSET + STRETCHED_BG_ASSET)
    // Flags any visible element using Figma transparent raster chrome (banner-*.webp / speedo-*.webp)
    // that also paints an outer CSS background-color, border, or box-shadow, OR distorts the raster aspect ratio > 12%.
    const parseRgbaAlpha = (str) => {
      if (!str || str === 'transparent' || str === 'none') return 0;
      const m = str.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!m) return 1;
      return m[1] === undefined ? 1 : parseFloat(m[1]);
    };
    const CHROME_RE = /url\(["']?([^"')]+(?:banner-(?:micro|warn|ok)|speedo-(?:glass|glow))\.webp)["']?\)/i;
    const chromeUrls = [];
    for (const el of document.querySelectorAll('#hud .banner, #hud .toast, #hud .combo-badge, #hud .speedo')) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const bef = getComputedStyle(el, '::before');
      const selfM = st.backgroundImage.match(CHROME_RE);
      const befM = bef.backgroundImage.match(CHROME_RE);
      const m = selfM || befM;
      if (!m) continue;
      const bgAlpha = parseRgbaAlpha(st.backgroundColor);
      const maxBorder = Math.max(
        parseFloat(st.borderTopWidth) || 0,
        parseFloat(st.borderRightWidth) || 0,
        parseFloat(st.borderBottomWidth) || 0,
        parseFloat(st.borderLeftWidth) || 0,
      );
      const hasShadow = st.boxShadow && st.boxShadow !== 'none';
      if (bgAlpha > 0.02 || maxBorder > 0.1 || hasShadow) {
        issues.push(`DOUBLE_BORDER_ASSET (#${el.id || el.className}: bgA=${bgAlpha.toFixed(2)} bw=${maxBorder} shadow=${hasShadow})`);
      }
      let rw = r.width;
      let rh = r.height;
      if (befM && !selfM) {
        const bw = parseFloat(bef.width);
        const bh = parseFloat(bef.height);
        if (Number.isFinite(bw) && bw > 4 && Number.isFinite(bh) && bh > 4) {
          rw = bw;
          rh = bh;
        }
      }
      chromeUrls.push({
        label: `#${el.id || el.className}`,
        url: m[1],
        rw,
        rh,
      });
    }

    // 8. L-043 Multi-Format Parity, Strikethrough Balance, Single-Line Tabs, Nav Bounds & Landscape Pedals
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (stateId.startsWith('garage_')) {
      const origEl = document.getElementById('walletOrig');
      if (origEl && !origEl.hidden && origEl.getBoundingClientRect().width > 1) {
        const deco = getComputedStyle(origEl).textDecorationLine || '';
        if (!deco.includes('line-through')) {
          issues.push(`WALLET_ORIG_STRIKETHROUGH_MISSING (textDecorationLine="${deco}")`);
        }
      }
      const logoR = document.querySelector('#garage .brand-logo')?.getBoundingClientRect();
      const wtR = document.querySelector('#garage .wallet-top')?.getBoundingClientRect();
      const muteR = document.getElementById('muteBtn')?.getBoundingClientRect();
      if (logoR && wtR && logoR.right > wtR.left + 1) {
        issues.push(`NAV_OVERFLOW (logo.right=${Math.round(logoR.right)} > wallet.left=${Math.round(wtR.left)})`);
      }
      if (wtR && muteR && wtR.right > muteR.left + 1) {
        issues.push(`NAV_OVERFLOW (wallet.right=${Math.round(wtR.right)} > mute.left=${Math.round(muteR.left)})`);
      }
      if (muteR && muteR.right > vw + 1) {
        issues.push(`NAV_OVERFLOW (mute.right=${Math.round(muteR.right)} > vw=${vw})`);
      }
      const slidesR = document.getElementById('slides')?.getBoundingClientRect();
      for (const tabSel of ['#home-tab-0', '#home-tab-1']) {
        const tabEl = document.querySelector(tabSel);
        if (!tabEl || tabEl.offsetParent === null) continue;
        const range = document.createRange();
        range.selectNodeContents(tabEl);
        const lineRects = [...range.getClientRects()].filter((cr) => cr.width > 1 && cr.height > 1);
        const distinctYs = new Set(lineRects.map((cr) => Math.round(cr.top / 6)));
        if (distinctYs.size > 1) {
          issues.push(`TAB_WRAP_OR_CLIP (${tabSel} wrapped onto ${distinctYs.size} lines)`);
        }
        if (slidesR && lineRects.length) {
          const textBot = Math.max(...lineRects.map((cr) => cr.bottom));
          if (textBot > slidesR.top + 1) {
            issues.push(`TAB_WRAP_OR_CLIP (${tabSel} textBot=${Math.round(textBot)} > slides.top=${Math.round(slidesR.top)})`);
          }
        }
      }
      const goR = document.getElementById('go')?.getBoundingClientRect();
      if (goR && (goR.bottom > vh + 2 || goR.right > vw + 2)) {
        issues.push(`GO_CTA_CLIPPED (go=${Math.round(goR.right)}x${Math.round(goR.bottom)} > ${vw}x${vh})`);
      }
      // Blocker guards: never clip #kaskoRepairBtn or .osago-help inside #slides!
      if (slidesR) {
        const repBtn = document.getElementById('kaskoRepairBtn');
        if (repBtn && !repBtn.closest('[hidden]') && getComputedStyle(repBtn).display !== 'none') {
          const rr = repBtn.getBoundingClientRect();
          if (rr.height > 2 && (rr.bottom > slidesR.bottom + 2 || rr.right > slidesR.right + 2)) {
            issues.push(`KASKO_REPAIR_CLIPPED (btn.bottom=${Math.round(rr.bottom)} > slides.bottom=${Math.round(slidesR.bottom)})`);
          }
        }
        const helpEl = document.getElementById('kbmLink');
        if (helpEl && helpEl.offsetParent !== null) {
          const hr = helpEl.getBoundingClientRect();
          if (hr.width > 2 && hr.right > slidesR.right - 2) {
            issues.push(`OSAGO_BADGE_CLIPPED (help.right=${Math.round(hr.right)} > slides.right=${Math.round(slidesR.right)})`);
          }
        }
      }
    }

    if (stateId.startsWith('hud_')) {
      const fsHud = document.getElementById('fsHud');
      if (fsHud && !fsHud.hidden && getComputedStyle(fsHud).display !== 'none') {
        issues.push('NON_FIGMA_HUD_CONTROL (#fsHud visible on HUD)');
      }
      for (const bSel of ['#banner', '#toast']) {
        const bEl = document.querySelector(bSel);
        if (!bEl || !bEl.classList.contains('on')) continue;
        const sub = bEl.querySelector('.banner-sub');
        if (sub) {
          if (sub.scrollWidth > sub.clientWidth + 2) {
            issues.push(`BANNER_SUB_OVERFLOW (${bSel} .banner-sub scrollWidth=${sub.scrollWidth} > clientWidth=${sub.clientWidth})`);
          }
          const bRect = bEl.getBoundingClientRect();
          for (const gp of sub.querySelectorAll('.gold-pill')) {
            const gRect = gp.getBoundingClientRect();
            if (gRect.right > bRect.right - 4) {
              issues.push(`BANNER_SUB_OVERFLOW (${bSel} .gold-pill right=${Math.round(gRect.right)} > banner.right=${Math.round(bRect.right)})`);
            }
          }
        }
      }
      // L-058 & L-059 Code Gates: verify EVERY visible .btn-primary (drawer + renewal #go) keeps label & wheel strictly inside with >=8px clearance, AND every .drawer-title stays unclipped!
      const ctaVis = (e) => {
        if (!e) return false;
        if (e.closest('[hidden], .screen:not(.show)')) return false;
        const st = getComputedStyle(e);
        return st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0.05;
      };
      for (const btn of document.querySelectorAll('.btn-primary')) {
        if (!ctaVis(btn)) continue;
        const br = btn.getBoundingClientRect();
        if (br.width < 20 || br.height < 20) continue;
        const lbl = btn.querySelector('.btn-primary-label');
        const whl = btn.querySelector('.ico-wheel');
        const lr = lbl && ctaVis(lbl) ? lbl.getBoundingClientRect() : null;
        const wr = whl && ctaVis(whl) ? whl.getBoundingClientRect() : null;
        if (lr) {
          if (lr.right > br.right - 6 || lbl.scrollWidth > lbl.clientWidth + 3) {
            issues.push(`DRAWER_CTA_NO_CLIP (#${btn.id || 'cta'} label right=${Math.round(lr.right)} btnRight=${Math.round(br.right)} sw=${lbl.scrollWidth}/${lbl.clientWidth})`);
          }
          if (wr && lr.right > wr.left - 6) {
            issues.push(`DRAWER_CTA_NO_CLIP (#${btn.id || 'cta'} label overlaps wheel: lblRight=${Math.round(lr.right)} > wheelLeft-6=${Math.round(wr.left - 6)})`);
          }
          for (const ch of lbl.querySelectorAll('.coin, .gold-pill')) {
            const cr = ch.getBoundingClientRect();
            if (cr.right > br.right - 6) {
              issues.push(`DRAWER_CTA_NO_CLIP (#${btn.id || 'cta'} coin/pill right=${Math.round(cr.right)} > btnRight=${Math.round(br.right)})`);
            }
          }
        }
        if (wr) {
          if (wr.right > br.right - 8 || wr.left < br.left) {
            issues.push(`DRAWER_CTA_NO_CLIP (#${btn.id || 'cta'} wheel right=${Math.round(wr.right)} > btnRight-8=${Math.round(br.right - 8)})`);
          }
        }
      }
      for (const dt of document.querySelectorAll('.drawer .drawer-title')) {
        if (!ctaVis(dt)) continue;
        const dr = dt.closest('.drawer')?.getBoundingClientRect();
        const tr = dt.getBoundingClientRect();
        if (dt.scrollWidth > dt.clientWidth + 3 || (dr && tr.right > dr.right - 10)) {
          issues.push(`DRAWER_TITLE_NO_CLIP (${dt.id || dt.textContent?.trim().slice(0, 18)} sw=${dt.scrollWidth}/${dt.clientWidth} right=${Math.round(tr.right)}/${Math.round(dr?.right || 0)})`);
        }
      }
      if (isMobile && vw > vh) {
        for (const pSel of ['#pedBrake', '#pedGas']) {
          const pEl = document.querySelector(pSel);
          if (!pEl || getComputedStyle(pEl).display === 'none') continue;
          const pr = pEl.getBoundingClientRect();
          if (pr.width > 165) {
            issues.push(`LANDSCAPE_PEDAL_TOO_WIDE (${pSel}: width=${Math.round(pr.width)} > 165px in ${vw}x${vh} landscape)`);
          }
        }
      }
    }

    return { issues, warnings, hudOverlaps, touchCheck, overflowX, chromeUrls };
  }, { stateId, isMobile, requiredFonts });
}

async function cmdCapture() {
  const outDir = path.resolve(ROOT, opt('out', '.qa-ui'));
  const port = Number(opt('port', '4189'));
  const doVideo = hasFlag('video');
  const forceSoftware = hasFlag('software');
  const vpNames = opt('viewports', 'desktop,portrait,landscape').split(',').map((s) => s.trim()).filter((v) => VIEWPORTS[v]);
  const screensArg = opt('screens', 'all');
  const targetStates = screensArg === 'all'
    ? CANONICAL_STATES
    : CANONICAL_STATES.filter((s) => screensArg.split(',').map((x) => x.trim()).includes(s.id));

  const specPath = opt('spec', 'docs/ui/figma-spec.json');
  const spec = readJsonSafe(path.resolve(ROOT, specPath), null);
  const requiredFonts = [];
  if (spec?.fonts) {
    for (const f of Object.values(spec.fonts)) {
      if (f?.family && f?.source) requiredFonts.push(f.family);
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const { chromium } = loadPlaywright();
  const { server, base } = await startPreviewServer(port);
  const glArgs = forceSoftware
    ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : process.platform === 'win32'
      ? ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11']
      : ['--ignore-gpu-blocklist'];

  const browser = await chromium.launch({ executablePath: findBrowser(), args: glArgs });
  const report = {
    capturedAt: new Date().toISOString(),
    viewports: vpNames,
    shots: [],
    videos: [],
    failures: [],
    warnings: [],
    pass: true,
  };

  try {
    for (const vpName of vpNames) {
      const vp = VIEWPORTS[vpName];
      const vpDir = path.join(outDir, vpName);
      fs.mkdirSync(vpDir, { recursive: true });

      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.hasTouch,
        isMobile: vp.isMobile,
      });
      await ctx.addInitScript(SUMMER_DATE_INIT);
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(`PAGEERROR: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().includes('502 (Bad Gateway)')) errs.push(m.text());
      });

      // Boot ?shot=ui once per viewport, then switch cleanly across all states via window.__showUiState(id)
      const firstId = targetStates[0]?.id || 'garage_insurance';
      await page.goto(`${base}/?shot=ui&screen=${encodeURIComponent(firstId)}&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);

      for (const st of targetStates) {
        errs.length = 0;
        const okSwitch = await page.evaluate(async (id) => {
          if (typeof window.__showUiState === 'function') {
            await window.__showUiState(id);
            return true;
          }
          return false;
        }, st.id);

        if (!okSwitch) {
          await page.goto(`${base}/?shot=ui&screen=${encodeURIComponent(st.id)}&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
        }
        await page.waitForTimeout(160);

        const audit = await runDomAuditOnPage(page, {
          stateId: st.id,
          viewportName: vpName,
          isMobile: vp.isMobile,
          requiredFonts,
        });

        // L-041 STRETCHED_BG_ASSET: verify rendered aspect ratio vs naturalWidth/naturalHeight (<= 12% drift)
        if (Array.isArray(audit.chromeUrls) && audit.chromeUrls.length) {
          const aspectChecks = await page.evaluate(async (items) => {
            const out = [];
            for (const item of items) {
              const dims = await new Promise((res) => {
                const img = new Image();
                img.onload = () => res({ nw: img.naturalWidth, nh: img.naturalHeight });
                img.onerror = () => res(null);
                img.src = item.url;
              });
              if (!dims || !dims.nw || !dims.nh) continue;
              const nat = dims.nw / dims.nh;
              const ren = item.rw / item.rh;
              const drift = Math.abs(ren - nat) / nat;
              if (drift > 0.12) {
                out.push(`STRETCHED_BG_ASSET (${item.label}: rendered=${Math.round(item.rw)}x${Math.round(item.rh)} [${ren.toFixed(2)}] vs natural=${dims.nw}x${dims.nh} [${nat.toFixed(2)}], drift=${(drift * 100).toFixed(1)}%)`);
              }
            }
            return out;
          }, audit.chromeUrls);
          audit.issues.push(...aspectChecks);
        }

        const pngPath = path.join(vpDir, `${st.id}.png`);
        await page.screenshot({ path: pngPath, timeout: 60000 });

        // Automated Figma Start-Screen Hero Crop Gate (L-040 + L-042):
        // Prove central car, framing, AND full-height mobile lower sunlit road margins match Figma master
        if (vpName === 'desktop' && (st.id === 'garage_insurance' || st.id === 'garage_black')) {
          const refName = st.id === 'garage_black' ? 'menu_black_desktop.png' : 'menu_white_desktop.png';
          const figmaMenuPath = path.resolve(ROOT, 'docs/ui/figma-bench', refName);
          if (fs.existsSync(figmaMenuPath)) {
            const refUrl = `data:image/png;base64,${fs.readFileSync(figmaMenuPath).toString('base64')}`;
            const liveUrl = `data:image/png;base64,${fs.readFileSync(pngPath).toString('base64')}`;
            const cropDiff = await page.evaluate(async ({ refUrl, liveUrl }) => {
              const loadImg = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
              const [ri, li] = await Promise.all([loadImg(refUrl), loadImg(liveUrl)]);
              const toData = (img, w, h) => {
                const c = document.createElement('canvas'); c.width = w; c.height = h;
                const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
                return ctx.getImageData(0, 0, w, h).data;
              };
              const W = 640, H = 360;
              const rd = toData(ri, W, H), ld = toData(li, W, H);
              // Central hero car & highway region between left card (x>36%) and right dock (x<64%), y in [30%..84%]
              let sum = 0, n = 0;
              for (let y = Math.floor(H * 0.30); y < Math.floor(H * 0.84); y++) {
                for (let x = Math.floor(W * 0.36); x < Math.floor(W * 0.64); x++) {
                  const idx = (y * W + x) * 4;
                  sum += (Math.abs(rd[idx] - ld[idx]) + Math.abs(rd[idx + 1] - ld[idx + 1]) + Math.abs(rd[idx + 2] - ld[idx + 2])) / 3;
                  n++;
                }
              }
              return Number((sum / Math.max(1, n)).toFixed(2));
            }, { refUrl, liveUrl });
            if (cropDiff > 24) {
              audit.issues.push(`FIGMA_HERO_CROP_DRIFT (central car region delta=${cropDiff} > 24 vs ${refName})`);
            }
          }
        }
        if (vpName === 'portrait' && (st.id === 'garage_insurance' || st.id === 'garage_black')) {
          const refName = st.id === 'garage_black' ? 'menu-bg-black-mobile.webp' : 'menu_white_mobile.png';
          const figmaMobPath = st.id === 'garage_black'
            ? path.resolve(ROOT, 'public/ui/menu-bg-black-mobile.webp')
            : path.resolve(ROOT, 'docs/ui/figma-bench', refName);
          // Also ensure no non-Figma extra header controls (e.g. #fsBtn) appear in .home-nav .top-right
          const extraHeaderBtns = await page.evaluate(() => {
            const fsBtn = document.getElementById('fsBtn');
            return fsBtn && !fsBtn.hidden && getComputedStyle(fsBtn).display !== 'none';
          });
          if (extraHeaderBtns) {
            audit.issues.push('NON_FIGMA_MENU_HEADER_CONTROL (#fsBtn visible on #garage header)');
          }
          if (fs.existsSync(figmaMobPath)) {
            const refUrl = `data:image/png;base64,${fs.readFileSync(figmaMobPath).toString('base64')}`;
            const liveUrl = `data:image/png;base64,${fs.readFileSync(pngPath).toString('base64')}`;
            const mobCheck = await page.evaluate(async ({ refUrl, liveUrl }) => {
              const loadImg = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
              const [ri, li] = await Promise.all([loadImg(refUrl), loadImg(liveUrl)]);
              const toData = (img, w, h) => {
                const c = document.createElement('canvas'); c.width = w; c.height = h;
                const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
                return ctx.getImageData(0, 0, w, h).data;
              };
              const W = 390, H = 844;
              const rd = toData(ri, W, H), ld = toData(li, W, H);
              // 1) Car hero band between subtitle and card tabs: y in [28%..43%], x in [5%..95%]
              let sumCar = 0, nCar = 0;
              for (let y = Math.floor(H * 0.28); y < Math.floor(H * 0.43); y++) {
                for (let x = Math.floor(W * 0.05); x < Math.floor(W * 0.95); x++) {
                  const idx = (y * W + x) * 4;
                  sumCar += (Math.abs(rd[idx] - ld[idx]) + Math.abs(rd[idx + 1] - ld[idx + 1]) + Math.abs(rd[idx + 2] - ld[idx + 2])) / 3;
                  nCar++;
                }
              }
              // 2) Lower sunlit road margins along L/R edges beside cards (y in [48%..94%], x < 5.2% or x > 94.8%) — catches L-042 cut-off dark wall!
              let sumRoad = 0, nRoad = 0;
              const leftEnd = Math.floor(W * 0.052);
              const rightStart = Math.floor(W * 0.948);
              for (let y = Math.floor(H * 0.48); y < Math.floor(H * 0.94); y++) {
                for (let x = 0; x < W; x++) {
                  if (x >= leftEnd && x < rightStart) continue;
                  const idx = (y * W + x) * 4;
                  sumRoad += (Math.abs(rd[idx] - ld[idx]) + Math.abs(rd[idx + 1] - ld[idx + 1]) + Math.abs(rd[idx + 2] - ld[idx + 2])) / 3;
                  nRoad++;
                }
              }
              return {
                carDiff: Number((sumCar / Math.max(1, nCar)).toFixed(2)),
                roadDiff: Number((sumRoad / Math.max(1, nRoad)).toFixed(2)),
              };
            }, { refUrl, liveUrl });
            if (mobCheck.carDiff > 28) {
              audit.issues.push(`FIGMA_HERO_CROP_DRIFT_MOBILE (car band delta=${mobCheck.carDiff} > 28 vs ${refName})`);
            }
            if (mobCheck.roadDiff > 26) {
              audit.issues.push(`FIGMA_HERO_LOWER_ROAD_DRIFT_MOBILE (lower road margins delta=${mobCheck.roadDiff} > 26 vs ${refName} — check vertical bg coverage!)`);
            }
          }
        }

        const allIssues = [...errs, ...audit.issues];
        if (allIssues.length) {
          report.pass = false;
          report.failures.push({ viewport: vpName, state: st.id, issues: allIssues });
        }
        if (audit.warnings.length) {
          report.warnings.push({ viewport: vpName, state: st.id, warnings: audit.warnings });
        }
        report.shots.push({
          viewport: vpName,
          state: st.id,
          file: relPath(pngPath),
          issues: allIssues,
          warnings: audit.warnings,
          touchCheck: audit.touchCheck,
        });
        const badge = allIssues.length ? `[FAIL: ${allIssues.join('; ')}]` : (audit.warnings.length ? `[WARN: ${audit.warnings.join('; ')}]` : '[OK]');
        console.log(`UI SHOT ${vpName}/${st.id} ${badge}`);
      }

      await ctx.close();
    }

    // L-042 + L-043 Multi-Format Real-Device & Edge Viewport Sweep (320px narrow, 360x800 Android, 402x874 tall iPhone,
    // 667x375 SE landscape, 854x480 & 1024x471 tall landscape, 834x1194 iPad portrait, 1024x768 iPad landscape, 1440x900 desktop)
    if (vpNames.includes('portrait')) {
      const tallDir = path.join(outDir, 'tall_phone');
      const mfDir = path.join(outDir, 'multiformat');
      fs.mkdirSync(tallDir, { recursive: true });
      fs.mkdirSync(mfDir, { recursive: true });

      // 1) Real non-SHOT tall-phone check (402x874 DPR 3 — zero !SHOT chrome divergence!)
      const tctx = await browser.newContext({
        viewport: { width: 402, height: 874 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true,
      });
      await tctx.addInitScript(SUMMER_DATE_INIT);
      const tpage = await tctx.newPage();
      await tpage.goto(`${base}/?seed=1337`, { waitUntil: 'domcontentloaded' });
      await tpage.waitForFunction(() => document.querySelector('#garage')?.classList.contains('show'), null, { timeout: 60000 });
      await tpage.evaluate(() => document.fonts.ready);
      await tpage.waitForTimeout(300);
      const tallCheckWhite = await tpage.evaluate(() => {
        const fsBtn = document.getElementById('fsBtn');
        const fsHud = document.getElementById('fsHud');
        const fsVisible = Boolean(fsBtn && !fsBtn.hidden && getComputedStyle(fsBtn).display !== 'none');
        const fsHudVisible = Boolean(fsHud && !fsHud.hidden && getComputedStyle(fsHud).display !== 'none');
        const overflowX = document.documentElement.scrollWidth - window.innerWidth;
        const goRect = document.getElementById('go')?.getBoundingClientRect();
        const goClipped = !goRect || goRect.bottom > window.innerHeight + 2;
        return { fsVisible, fsHudVisible, overflowX, goClipped };
      });
      const whiteTallPng = path.join(tallDir, 'garage_white_402x874.png');
      await tpage.screenshot({ path: whiteTallPng, timeout: 60000 });
      const blackSw = tpage.locator('#carColorPicker [data-color="black"]');
      if (await blackSw.count()) {
        await blackSw.click();
        await tpage.waitForTimeout(380);
      }
      const blackTallPng = path.join(tallDir, 'garage_black_402x874.png');
      await tpage.screenshot({ path: blackTallPng, timeout: 60000 });
      const tallIssues = [];
      if (tallCheckWhite.fsVisible) tallIssues.push('NON_FIGMA_FS_BTN_REAL_MODE (#fsBtn visible outside ?shot=ui on 402x874)');
      if (tallCheckWhite.fsHudVisible) tallIssues.push('NON_FIGMA_FS_HUD_REAL_MODE (#fsHud visible outside ?shot=ui on 402x874)');
      if (tallCheckWhite.overflowX > 2) tallIssues.push(`HORIZONTAL_OVERFLOW_402x874 (${tallCheckWhite.overflowX}px)`);
      if (tallCheckWhite.goClipped) tallIssues.push('CTA_CLIPPED_402x874 (#go bottom outside 874px viewport)');
      if (tallIssues.length) {
        report.pass = false;
        report.failures.push({ viewport: 'tall_phone', state: 'garage_real_402x874', issues: tallIssues });
      }
      report.shots.push(
        { viewport: 'tall_phone', state: 'garage_white_402x874', file: relPath(whiteTallPng), issues: tallIssues, warnings: [] },
        { viewport: 'tall_phone', state: 'garage_black_402x874', file: relPath(blackTallPng), issues: [], warnings: [] },
      );
      console.log(`UI SHOT tall_phone/garage_402x874 ${tallIssues.length ? `[FAIL: ${tallIssues.join('; ')}]` : '[OK]'}`);
      await tctx.close();

      // 2) L-043 Multi-Format Edge Viewport Matrix (portrait narrow/tall/tablet + rotated landscape small/tall/tablet + desktop 1440)
      const MF_PROFILES = [
        { tag: 'narrow_320x700', w: 320, h: 700, touch: true, mobile: true, states: ['garage_osago_selected'] },
        { tag: 'android_360x800', w: 360, h: 800, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_damage'] },
        { tag: 'ipad_port_834x1194', w: 834, h: 1194, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_summer'] },
        { tag: 'land_se_667x375', w: 667, h: 375, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_damage'] },
        { tag: 'land_tall_854x480', w: 854, h: 480, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_damage'] },
        { tag: 'land_wide_1024x471', w: 1024, h: 471, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_damage', 'pause'] },
        { tag: 'ipad_land_1024x768', w: 1024, h: 768, touch: true, mobile: true, states: ['garage_osago_selected', 'hud_damage'] },
        { tag: 'desk_1440x900', w: 1440, h: 900, touch: false, mobile: false, states: ['garage_osago_selected'] },
        { tag: 'wide_1920x1080', w: 1920, h: 1080, touch: false, mobile: false, states: ['garage_insurance', 'garage_records_full', 'no_coins_modal', 'kbm_lesson', 'hud_summer'] },
      ];
      for (const mp of MF_PROFILES) {
        const mctx = await browser.newContext({ viewport: { width: mp.w, height: mp.h }, hasTouch: mp.touch, isMobile: mp.mobile });
        await mctx.addInitScript(SUMMER_DATE_INIT);
        const mpage = await mctx.newPage();
        await mpage.goto(`${base}/?shot=ui&screen=${encodeURIComponent(mp.states[0])}&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
        await mpage.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
        await mpage.evaluate(() => document.fonts.ready);
        for (const sid of mp.states) {
          await mpage.evaluate(async (id) => { await window.__showUiState?.(id); }, sid);
          await mpage.waitForTimeout(140);
          const maudit = await runDomAuditOnPage(mpage, { stateId: sid, viewportName: mp.tag, isMobile: mp.mobile, requiredFonts });
          const mPng = path.join(mfDir, `${mp.tag}_${sid}.png`);
          await mpage.screenshot({ path: mPng, timeout: 60000 });
          if (maudit.issues.length) {
            report.pass = false;
            report.failures.push({ viewport: mp.tag, state: sid, issues: maudit.issues });
          }
          report.shots.push({ viewport: mp.tag, state: sid, file: relPath(mPng), issues: maudit.issues, warnings: maudit.warnings });
          console.log(`UI SHOT multiformat/${mp.tag}_${sid} ${maudit.issues.length ? `[FAIL: ${maudit.issues.join('; ')}]` : '[OK]'}`);
        }
        await mctx.close();
      }
    }

    // Optional live UI flow video
    if (doVideo) {
      const rawVidDir = path.join(outDir, '_raw_vid');
      fs.mkdirSync(rawVidDir, { recursive: true });
      const vctx = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: rawVidDir, size: { width: 1280, height: 720 } },
      });
      await vctx.addInitScript(SUMMER_DATE_INIT);
      const vp = await vctx.newPage();
      const vErrs = [];
      vp.on('pageerror', (e) => vErrs.push(e.message));
      const video = vp.video();

      await vp.goto(`${base}/?seed=1337&q=med`, { waitUntil: 'domcontentloaded' });
      await vp.waitForFunction(() => document.querySelector('#garage')?.classList.contains('show'), null, { timeout: 60000 });
      await vp.waitForTimeout(700);
      // Toggle paint swatch, KASKO, Records tab, KBM modal, Launch -> HUD -> Pause -> Resume
      const blackSw = vp.locator('#carColorPicker [data-color="black"]');
      if (await blackSw.count()) { await blackSw.click(); await vp.waitForTimeout(450); }
      await vp.click('#insKasko');
      await vp.waitForTimeout(450);
      const tabs = vp.locator('#tabs button');
      if ((await tabs.count()) >= 2) {
        await tabs.nth(1).click();
        await vp.waitForTimeout(650);
        await tabs.nth(0).click();
        await vp.waitForTimeout(450);
      }
      await vp.click('#kbmLink');
      await vp.waitForTimeout(700);
      await vp.click('#kbmClose');
      await vp.waitForTimeout(400);
      await vp.click('#go');
      await vp.waitForFunction(() => document.querySelector('#hud')?.classList.contains('show'), null, { timeout: 60000 });
      await vp.waitForTimeout(4400);
      await vp.keyboard.press('ArrowLeft');
      await vp.waitForTimeout(850);
      await vp.click('#pauseBtn');
      await vp.waitForTimeout(800);
      await vp.click('#resume');
      await vp.waitForTimeout(700);

      await vp.close();
      const webmPath = await video.path();
      await vctx.close();

      const mp4Path = path.join(outDir, 'video_ui_flows.mp4');
      const ffmpegBin = findFfmpeg();
      const conv = spawnSync(ffmpegBin, [
        '-y', '-i', webmPath,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'fast', '-movflags', '+faststart',
        mp4Path,
      ], { stdio: 'pipe' });
      let finalPath = mp4Path;
      if (conv.status !== 0 || !fs.existsSync(mp4Path)) {
        finalPath = path.join(outDir, 'video_ui_flows.webm');
        fs.copyFileSync(webmPath, finalPath);
      }
      fs.rmSync(rawVidDir, { recursive: true, force: true });
      report.videos.push({ name: 'video_ui_flows', file: relPath(finalPath), errors: vErrs });
      if (vErrs.length) {
        report.pass = false;
        report.failures.push({ viewport: 'desktop', state: 'video_ui_flows', issues: vErrs });
      }
      console.log(`UI VIDEO -> ${relPath(finalPath)}${vErrs.length ? ` [ERR: ${vErrs.join('; ')}]` : ' [OK]'}`);
    }
  } finally {
    await browser.close();
    server.kill();
  }

  const reportPath = path.join(outDir, 'ui-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`UI CAPTURE SUMMARY shots=${report.shots.length} videos=${report.videos.length} failures=${report.failures.length} warnings=${report.warnings.length}`);
  console.log(`UI CAPTURE RESULT ${report.pass ? 'PASS' : 'FAIL'}`);
  return report.pass ? 0 : 2;
}

/* =========================== 5. SHEETS (Visual Contact Sheets) =========================== */
function fileToDataUrl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

async function renderSheetHtml(page, html, outPngPath, width = 1800) {
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(html, { waitUntil: 'load' });
  const height = await page.evaluate(() => Math.ceil(document.body.scrollHeight));
  await page.setViewportSize({ width, height: Math.max(400, Math.min(height, 14000)) });
  await page.screenshot({ path: outPngPath, fullPage: true });
  console.log(`UI SHEET -> ${relPath(outPngPath)}`);
}

function sheetShell(title, subtitle, bodyHtml) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; background: #10151d; color: #eef3f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 18px; border-bottom: 1px solid rgba(255,255,255,.12); padding-bottom: 12px; }
    .hdr h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -.02em; }
    .hdr span { font-size: 13px; color: #94a3b8; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; background: #18202c; border: 1px solid rgba(255,255,255,.1); border-radius: 14px; padding: 14px; }
    .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
    .grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
    .resp-row { display: grid; grid-template-columns: 1.85fr 0.65fr 1.35fr; gap: 14px; margin-bottom: 18px; background: #18202c; border: 1px solid rgba(255,255,255,.1); border-radius: 14px; padding: 14px; align-items: start; }
    .card { background: #18202c; border: 1px solid rgba(255,255,255,.1); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; }
    .card.anchor { border: 2px solid #38bdf8; }
    .cap { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 11px; font-size: 12px; font-weight: 700; background: rgba(0,0,0,.28); }
    .tag { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; padding: 2px 7px; border-radius: 999px; }
    .tag.figma { background: #0ea5e9; color: #051320; }
    .tag.build { background: #22c55e; color: #052010; }
    .tag.extra { background: #f59e0b; color: #241502; }
    .tag.vp { background: #334155; color: #e2e8f0; }
    .imgbox { background: #090d12; display: flex; align-items: center; justify-content: center; padding: 6px; }
    .imgbox img { display: block; width: 100%; max-width: 100%; height: auto; border-radius: 6px; }
    .sec-title { margin: 18px 0 10px; font-size: 14px; font-weight: 800; color: #38bdf8; text-transform: uppercase; letter-spacing: .08em; }
  </style></head><body>
    <div class="hdr"><h1>${title}</h1><span>${subtitle}</span></div>
    ${bodyHtml}
  </body></html>`;
}

async function cmdSheets() {
  const shotsDir = path.resolve(ROOT, opt('shots', '.qa-ui'));
  const figmaDir = path.resolve(ROOT, opt('figma', 'docs/ui/figma-bench'));
  const matrixPath = path.resolve(ROOT, opt('matrix', 'docs/ui/screen-matrix.json'));
  const outDir = path.resolve(ROOT, opt('out', path.join(shotsDir, 'sheets')));
  fs.mkdirSync(outDir, { recursive: true });

  const matrix = readJsonSafe(matrixPath, null);
  const states = matrix?.states || CANONICAL_STATES.map((s) => ({ ...s, coverage: 'UNCLASSIFIED' }));

  const findFigmaRef = (st, vp = 'desktop') => {
    const explicit = vp === 'portrait' ? st.figmaRefMobile : st.figmaRef;
    if (explicit) {
      const p = path.resolve(ROOT, explicit);
      if (fs.existsSync(p)) return p;
    }
    if (fs.existsSync(figmaDir)) {
      const candidates = vp === 'portrait'
        ? [`${st.id}_mobile.png`, `${st.id}_portrait.png`, `${st.screen}_mobile.png`]
        : [`${st.id}.png`, `${st.screen}.png`];
      for (const c of candidates) {
        const p = path.join(figmaDir, c);
        if (fs.existsSync(p)) return p;
      }
    }
    return null;
  };

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ executablePath: findBrowser(), args: ['--no-sandbox'] });
  const page = await browser.newPage();
  let sheetsBuilt = 0;

  try {
    // 1. Figma vs Build side-by-side pairs
    const figmaPairs = [];
    for (const st of states) {
      for (const vp of ['desktop', 'portrait']) {
        const ref = findFigmaRef(st, vp);
        const build = path.join(shotsDir, vp, `${st.id}.png`);
        if (ref && fs.existsSync(build)) {
          figmaPairs.push({ st, vp, ref, build });
        }
      }
    }
    for (let i = 0; i < figmaPairs.length; i += 4) {
      const chunk = figmaPairs.slice(i, i + 4);
      const html = chunk.map(({ st, vp, ref, build }) => `
        <div class="pair">
          <div class="card anchor"><div class="cap"><span>${st.id} (${vp})</span><span class="tag figma">FIGMA MASTER</span></div><div class="imgbox"><img src="${fileToDataUrl(ref)}"></div></div>
          <div class="card"><div class="cap"><span>${st.label}</span><span class="tag build">LIVE BUILD</span></div><div class="imgbox"><img src="${fileToDataUrl(build)}"></div></div>
        </div>`).join('');
      const idx = Math.floor(i / 4) + 1;
      await renderSheetHtml(page, sheetShell(`Figma Master vs Live Build (#${idx})`, `${chunk.length} paired comparisons`, html), path.join(outDir, `sheet_figma_vs_build_${idx}.png`));
      sheetsBuilt++;
    }

    // 2. Extrapolation Cohesion Sheets (In-Figma anchors + Extrapolated/All desktop screens)
    const deskShots = states
      .map((st) => ({ st, file: path.join(shotsDir, 'desktop', `${st.id}.png`) }))
      .filter((x) => fs.existsSync(x.file));

    const inFigmaAnchors = deskShots.filter((x) => x.st.coverage === 'IN_FIGMA').slice(0, 3);
    const otherScreens = inFigmaAnchors.length
      ? deskShots.filter((x) => x.st.coverage !== 'IN_FIGMA')
      : deskShots;

    const perPage = 9;
    for (let i = 0; i < otherScreens.length; i += perPage) {
      const chunk = otherScreens.slice(i, i + perPage);
      const anchorBlock = inFigmaAnchors.length ? `
        <div class="sec-title">Опорные экраны из Figma (IN_FIGMA Anchors)</div>
        <div class="grid3">${inFigmaAnchors.map(({ st, file }) => `
          <div class="card anchor"><div class="cap"><span>${st.id}</span><span class="tag figma">IN FIGMA</span></div><div class="imgbox"><img src="${fileToDataUrl(file)}"></div></div>`).join('')}
        </div>` : '';
      const otherTitle = inFigmaAnchors.length ? 'Экстраполированные экраны (должны выглядеть как 1 дизайнер с Figma)' : 'Полный каталог UI-состояний (Desktop 1280×720)';
      const otherBlock = `
        <div class="sec-title">${otherTitle}</div>
        <div class="grid3">${chunk.map(({ st, file }) => `
          <div class="card"><div class="cap"><span>${st.id} — ${st.label}</span><span class="tag ${st.coverage === 'IN_FIGMA' ? 'figma' : 'extra'}">${st.coverage === 'UNCLASSIFIED' ? 'SCREEN' : st.coverage.replace('_FROM_FIGMA', '')}</span></div><div class="imgbox"><img src="${fileToDataUrl(file)}"></div></div>`).join('')}
        </div>`;
      const idx = Math.floor(i / perPage) + 1;
      await renderSheetHtml(page, sheetShell(`UI Extrapolation & Cross-Screen Cohesion (#${idx})`, `${chunk.length} screens`, anchorBlock + otherBlock), path.join(outDir, `sheet_extrapolation_cohesion_${idx}.png`));
      sheetsBuilt++;
    }

    // 3. Responsive Matrix (Desktop vs Mobile Portrait vs Mobile Landscape)
    const respRows = KEY_RESPONSIVE_STATES
      .map((id) => ({
        id,
        d: path.join(shotsDir, 'desktop', `${id}.png`),
        p: path.join(shotsDir, 'portrait', `${id}.png`),
        l: path.join(shotsDir, 'landscape', `${id}.png`),
      }))
      .filter((r) => fs.existsSync(r.d) && (fs.existsSync(r.p) || fs.existsSync(r.l)));

    for (let i = 0; i < respRows.length; i += 5) {
      const chunk = respRows.slice(i, i + 5);
      const body = chunk.map((r) => `
        <div class="resp-row">
          <div class="card"><div class="cap"><span>${r.id}</span><span class="tag vp">1280×720</span></div><div class="imgbox"><img src="${fileToDataUrl(r.d)}"></div></div>
          <div class="card"><div class="cap"><span>Portrait</span><span class="tag vp">390×844</span></div><div class="imgbox">${fs.existsSync(r.p) ? `<img src="${fileToDataUrl(r.p)}">` : '<span>n/a</span>'}</div></div>
          <div class="card"><div class="cap"><span>Landscape</span><span class="tag vp">844×390</span></div><div class="imgbox">${fs.existsSync(r.l) ? `<img src="${fileToDataUrl(r.l)}">` : '<span>n/a</span>'}</div></div>
        </div>`).join('');
      const idx = Math.floor(i / 5) + 1;
      await renderSheetHtml(page, sheetShell(`Responsive Matrix (#${idx})`, 'Desktop vs Mobile Portrait vs Mobile Landscape', body), path.join(outDir, `sheet_responsive_matrix_${idx}.png`));
      sheetsBuilt++;
    }

    // 4. Native 1:1 Component Crop Sheet (L-041 — ZERO downscale! Shows borders, icons, glow bleed, typography at 100% scale)
    const CROP_SPECS = [
      { title: 'HUD — Синий баннер «Скоро автосервис» (1280×720)', vp: 'desktop', state: 'hud_service_soon', figma: 'hud_service_soon.png', box: { x: 0, y: 45, w: 500, h: 170 } },
      { title: 'HUD — Красный баннер «Впереди пост ДПС» (1280×720)', vp: 'desktop', state: 'hud_police_siren', figma: 'hud_dps_banner_desktop.png', box: { x: 0, y: 45, w: 500, h: 170 } },
      { title: 'HUD — Красный баннер «Нужно в автосервис» (1280×720)', vp: 'desktop', state: 'hud_service_open', figma: 'hud_service_open.png', box: { x: 0, y: 45, w: 500, h: 170 } },
      { title: 'HUD — Красный баннер «Ущерб кузову» (1280×720)', vp: 'desktop', state: 'hud_damage', figma: 'hud_damage_banner.png', box: { x: 0, y: 45, w: 500, h: 170 } },
      { title: 'HUD — Золотой баннер «Отличное вождение» (1280×720)', vp: 'desktop', state: 'hud_streak', figma: 'hud_streak_banner.png', box: { x: 0, y: 45, w: 500, h: 170 } },
      { title: 'HUD — Стек микро-тостов (+6% заряда / +3 монеты)', vp: 'desktop', state: 'hud_toasts', figma: 'hud_charge_toast.png', box: { x: 510, y: 0, w: 320, h: 150 } },
      { title: 'HUD — Телеметрия (заряд + кузов)', vp: 'desktop', state: 'hud_summer', figma: 'hud_desktop.png', box: { x: 0, y: 0, w: 470, h: 86 } },
      { title: 'HUD — Спидометр и календарь', vp: 'desktop', state: 'hud_summer', figma: 'hud_desktop.png', box: { x: 1000, y: 460, w: 280, h: 254 } },
      { title: 'Mobile Portrait — Баннер ДПС (390×844)', vp: 'portrait', state: 'hud_police_siren', figma: 'hud_dps_banner_mobile.png', box: { x: 0, y: 45, w: 390, h: 145 } },
      { title: 'Главное меню — Табы + карточка ОСАГО/Каско 1:1 (Desktop)', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
      { title: 'Главное меню — Лейбл цены ОСАГО 1:1 (Desktop)', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 80, y: 336, w: 340, h: 64 } },
      { title: 'Главное меню — Рейтинг и кубки 1:1 (Desktop)', vp: 'desktop', state: 'garage_records_full', figma: 'records_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
      { title: 'Главное меню — Шапка баланса (зачёркнуто) при выборе ОСАГО (Desktop)', vp: 'desktop', state: 'garage_osago_selected', figma: 'menu_osago_desktop.png', box: { x: 960, y: 0, w: 320, h: 80 } },
      { title: 'Главное меню — Табы GT + кнопка «Поехали» (Desktop)', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 820, y: 480, w: 440, h: 210 } },
      { title: 'Дровер — Не хватает денег на полис (Desktop)', vp: 'desktop', state: 'no_coins_modal', figma: 'menu_nocoins_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
      { title: 'Дровер — Как считается стоимость: Базовый тариф (Desktop)', vp: 'desktop', state: 'kbm_lesson', figma: 'kbm_bt_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
      { title: 'Дровер — Как считается стоимость: КС финал (Desktop)', vp: 'desktop', state: 'kbm_ks', figma: 'kbm_ks_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
      { title: 'Mobile Portrait 1:1 — Главная Белая (полный экран 390×844)', vp: 'portrait', state: 'garage_insurance', figma: 'menu_white_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
      { title: 'Mobile Portrait 1:1 — Главная Чёрная (полный экран 390×844)', vp: 'portrait', state: 'garage_black', figma: 'menu_black_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
    ];
    const cropRows = [];
    for (const c of CROP_SPECS) {
      const fPath = path.join(figmaDir, c.figma);
      const bPath = path.join(shotsDir, c.vp, `${c.state}.png`);
      if (!fs.existsSync(fPath) || !fs.existsSync(bPath)) continue;
      const [fCrop, bCrop] = await page.evaluate(async ({ fUrl, bUrl, box, vpW, vpH }) => {
        const load = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
        const crop = (img) => {
          const sx = img.naturalWidth / vpW;
          const sy = img.naturalHeight / vpH;
          const cv = document.createElement('canvas');
          cv.width = Math.round(box.w);
          cv.height = Math.round(box.h);
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, box.x * sx, box.y * sy, box.w * sx, box.h * sy, 0, 0, cv.width, cv.height);
          return cv.toDataURL('image/png');
        };
        const [fi, bi] = await Promise.all([load(fUrl), load(bUrl)]);
        return [crop(fi), crop(bi)];
      }, {
        fUrl: fileToDataUrl(fPath),
        bUrl: fileToDataUrl(bPath),
        box: c.box,
        vpW: c.vp === 'portrait' ? 390 : 1280,
        vpH: c.vp === 'portrait' ? 844 : 720,
      });
      cropRows.push(`
        <div class="pair">
          <div class="card anchor"><div class="cap"><span>${c.title}</span><span class="tag figma">FIGMA 1:1</span></div><div class="imgbox"><img style="width:auto;max-width:100%" src="${fCrop}"></div></div>
          <div class="card"><div class="cap"><span>${c.state} (${c.vp})</span><span class="tag build">LIVE 1:1</span></div><div class="imgbox"><img style="width:auto;max-width:100%" src="${bCrop}"></div></div>
        </div>`);
    }
    if (cropRows.length) {
      await renderSheetHtml(
        page,
        sheetShell('Native 1:1 Component Crops — Figma vs Live Build (L-041)', `${cropRows.length} unscaled 100% component inspections`, cropRows.join('')),
        path.join(outDir, 'sheet_component_crops.png'),
        1220,
      );
      sheetsBuilt++;
    }

    // 5. Multi-Format Edge Viewport Matrix Sheet (L-043 — narrow 320px, 360x800, 667x375 SE, 854x480, 1024x471, iPad portrait & landscape, 1440x900)
    const mfDir = path.join(shotsDir, 'multiformat');
    if (fs.existsSync(mfDir)) {
      const mfFiles = fs.readdirSync(mfDir).filter((f) => f.endsWith('.png')).sort();
      if (mfFiles.length) {
        const mfCards = mfFiles.map((f) => {
          const label = f.replace(/\.png$/, '');
          return `<div class="card"><div class="cap"><span>${label}</span><span class="tag vp">MULTI-FORMAT</span></div><div class="imgbox"><img src="${fileToDataUrl(path.join(mfDir, f))}"></div></div>`;
        }).join('');
        await renderSheetHtml(
          page,
          sheetShell('Multi-Format Responsive Matrix (L-043)', `${mfFiles.length} real-device & edge viewports (portrait, rotated landscape, tablets, desktop)`, `<div class="grid3">${mfCards}</div>`),
          path.join(outDir, 'sheet_multiformat_matrix.png'),
          1800,
        );
        sheetsBuilt++;
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`UI SHEETS OK built=${sheetsBuilt} out=${relPath(outDir)}`);
  return 0;
}

/* =========================== 6. CRITIC-INIT =========================== */
async function cmdCriticInit() {
  const dir = path.resolve(ROOT, opt('dir', '.qa-ui'));
  const figmaDir = path.resolve(ROOT, opt('figma', 'docs/ui/figma-bench'));
  const rubricPath = path.join(SKILL_DIR, 'references', 'figma-fidelity-critic.md');
  const sheetsDir = path.join(dir, 'sheets');

  const figmaFiles = fs.existsSync(figmaDir)
    ? fs.readdirSync(figmaDir).filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort().map((f) => path.join(figmaDir, f))
    : [];
  const sheetFiles = fs.existsSync(sheetsDir)
    ? fs.readdirSync(sheetsDir).filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort().map((f) => path.join(sheetsDir, f))
    : [];
  const videoFiles = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /\.(mp4|webm)$/i.test(f)).sort().map((f) => path.join(dir, f))
    : [];
  const visCasesDir = path.join(ROOT, 'docs', 'learning', 'visual-cases');
  const antiRefs = fs.existsSync(visCasesDir)
    ? fs.readdirSync(visCasesDir).filter((f) => /_bad\.(png|jpg|jpeg)$/i.test(f)).sort().slice(-6).map((f) => path.join(visCasesDir, f))
    : [];

  const diffDir = path.join(dir, 'diff');
  const diffFiles = fs.existsSync(diffDir)
    ? fs.readdirSync(diffDir).filter((f) => /^diff_.*\.png$/i.test(f)).sort().map((f) => path.join(diffDir, f))
    : [];
  const nodeDiffPath = path.join(dir, 'node-diff-report.json');
  const nodeDiffSummary = fs.existsSync(nodeDiffPath) ? relPath(nodeDiffPath) : null;
  const treeDiffPath = path.join(dir, 'tree-diff-report.json');
  const treeDiffSummary = fs.existsSync(treeDiffPath) ? relPath(treeDiffPath) : null;
  const covPath = path.join(dir, 'frame-coverage-report.json');
  const covSummary = fs.existsSync(covPath) ? relPath(covPath) : null;

  const prompt = [
    '# Задание для Независимого Слепого UI-Критика (Unprimed Blind Figma-Fidelity & UI Critic v8.0)',
    '',
    `1. Сначала ОБЯЗАТЕЛЬНО прочитай рубрику через \`read_file\`: \`${rubricPath}\``,
    '2. НЕ читай исходный код (`src/`, `index.html`), CSS, планы реализации или комментарии автора.',
    ...(covSummary ? [`2a. Проверь 100% покрытие всех 54 фреймов Figma и 3 COMPONENT_SET (\`read_file\`): \`${covPath}\` — если там не 54/54 или есть FAIL, вердикт НЕ МОЖЕТ быть SHIP!`] : []),
    ...(nodeDiffSummary ? [`2b. Проверь сводку численного гейта DOM↔Figma v8.0 (\`read_file\`): \`${nodeDiffPath}\` (Desktop 1280×714 + Mobile 390×844 + Wide 1920×1080 @1.5x + OPTICAL_INK_PARITY + TRANSITIONS_CHECK + Playwright hover/pressed/disabled) — если там есть FAIL, вердикт НЕ МОЖЕТ быть SHIP!`] : []),
    ...(treeDiffSummary ? [`2c. Проверь 100% рекурсивный Tree-Diff по ВСЕМ 54 фреймам обеих страниц (\`read_file\`): \`${treeDiffPath}\` — если там есть FAIL (fontFail/padFail/wipeFail > 0), вердикт НЕ МОЖЕТ быть SHIP!`] : []),
    '3. Посмотри 3-панельные тепловые карты 1:1 попиксельного diff (`FIGMA 1:1 | LIVE 1:1 | HEATMAP`) через `read_file`:',
    ...(diffFiles.length ? diffFiles.map((f) => `   - \`${f}\``) : ['   - (diff-карты отсутствуют — запусти ui-qa.mjs pixel-diff)']),
    '4. Посмотри через `read_file` эталонные макеты Figma (Master Visual Bench):',
    ...(figmaFiles.length ? figmaFiles.map((f) => `   - \`${f}\``) : ['   - (макеты Figma не приложены — оценивай цельность дизайн-системы, читаемость, адаптивность и отсутствие legacy-швов)']),
    '5. Посмотри ВСЕ сводные контакт-листы (включая `sheet_component_crops.png` и `sheet_multiformat_matrix.png` с `wide_1920x1080`) через `read_file`:',
    ...(sheetFiles.length ? sheetFiles.map((f) => `   - \`${f}\``) : ['   - (контакт-листы отсутствуют — запусти ui-qa.mjs sheets)']),
    '6. Посмотри живое видео переходов и HUD через `read_file`:',
    ...(videoFiles.length ? videoFiles.map((f) => `   - \`${f}\``) : ['   - (видео не приложено)']),
    '7. При необходимости приблизь любой подозрительный экран в полном разрешении из папок `desktop/`, `portrait/`, `landscape/`, `multiformat/` внутри:',
    `   - \`${dir}\``,
    '8. Учитывай прошлые забракованные анти-референсы (`read_file`):',
    ...(antiRefs.length ? antiRefs.map((f) => `   - \`${f}\``) : ['   - (нет)']),
    '',
    `9. Запиши подробный отчёт в \`${path.join(dir, 'critic-report.md')}\` и строгий JSON-вердикт в \`${path.join(dir, 'critic-verdict.json')}\`.`,
    '10. Вердикт `SHIP` разрешён ТОЛЬКО при `0` Blockers, `0` Majors и `score_10 >= 8.5`. Любое расхождение с макетом (двойной блюр в табах, съехавший кубок, непрозрачный бейдж цены, скачок высоты, не-колоночный мелкий масштаб на 1920×1080, просвечивание спидометра под календарём, ховер на крестике) = немедленный Major или Blocker!',
  ].join('\n');

  const promptPath = path.join(dir, 'critic-prompt.md');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(promptPath, prompt, 'utf8');
  console.log(`UI CRITIC-INIT prompt=${relPath(promptPath)} figmaRefs=${figmaFiles.length} sheets=${sheetFiles.length} videos=${videoFiles.length}`);
  return 0;
}

/* =========================== 7. CRITIC-CHECK =========================== */
async function cmdCriticCheck() {
  const dir = path.resolve(ROOT, opt('dir', '.qa-ui'));
  const verdictPath = path.join(dir, 'critic-verdict.json');
  if (!fs.existsSync(verdictPath)) {
    console.error(`UI CRITIC CHECK FAIL missing ${relPath(verdictPath)}`);
    return 2;
  }
  const v = JSON.parse(fs.readFileSync(verdictPath, 'utf8'));
  const blockers = Array.isArray(v.blockers) ? v.blockers.length : 0;
  const majors = Array.isArray(v.majors) ? v.majors.length : 0;
  const score = Number(v.score_10 ?? 0);
  const pass = v.verdict === 'SHIP' && blockers === 0 && majors === 0 && score >= 8.5;
  console.log(`UI CRITIC VERDICT=${v.verdict} score=${score}/10 blockers=${blockers} majors=${majors}`);
  console.log(`UI CRITIC RESULT ${pass ? 'PASS' : 'FAIL'}`);
  return pass ? 0 : 1;
}

/* =========================== MAIN =========================== */
async function main() {
  switch (cmd) {
    case 'inventory': return cmdInventory();
    case 'figma-fetch': return cmdFigmaFetch();
    case 'figma-specs': return cmdFigmaSpecs();
    case 'figma-dump': return cmdFigmaDump({ ROOT, opt, hasFlag, relPath });
    case 'figma-assets': return cmdFigmaAssets({ ROOT, opt, relPath });
    case 'frame-coverage': return cmdFrameCoverage({ ROOT, opt, relPath, readJsonSafe, canonicalStateIds: CANONICAL_STATES.map((s) => s.id) });
    case 'node-diff': return cmdNodeDiff({ ROOT, opt, relPath, readJsonSafe, loadPlaywright, findBrowser, startPreviewServer, SUMMER_DATE_INIT });
    case 'tree-diff': return cmdTreeDiff({ ROOT, opt, relPath, readJsonSafe, loadPlaywright, findBrowser, startPreviewServer, SUMMER_DATE_INIT });
    case 'pixel-diff': return cmdPixelDiff({ ROOT, opt, relPath, loadPlaywright, findBrowser, startPreviewServer, SUMMER_DATE_INIT, fileToDataUrl, renderSheetHtml, sheetShell });
    case 'legacy-check': return cmdLegacyCheck();
    case 'capture': return cmdCapture();
    case 'sheets': return cmdSheets();
    case 'critic-init': return cmdCriticInit();
    case 'critic-check': return cmdCriticCheck();
    default:
      printUsage();
      return cmd === 'help' ? 0 : 3;
  }
}

main().then((code) => process.exit(code)).catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
