#!/usr/bin/env node
/**
 * Mechanical DoD validator for the `arch-docs` skill.
 * Automates verifiable checklist items from:
 *   - .agents/skills/arch-docs/rules/чек-листы-готовности.md
 *   - .agents/skills/arch-docs/rules/соглашение-c4.md
 *   - .agents/skills/arch-docs/rules/правила-оформления-документов.md
 *
 * Usage:
 *   node .agents/skills/arch-docs/scripts/check-docs.mjs [--stage requirements|full] [--root <dir>]
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let stage = 'full';
let rootDir = process.cwd();

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--stage' && args[i + 1]) stage = args[++i];
  else if (args[i] === '--root' && args[i + 1]) rootDir = path.resolve(args[++i]);
}

const docsDir = path.join(rootDir, 'docs');
const errors = [];
const warnings = [];
const checks = [];

function ok(msg) { checks.push(`PASS: ${msg}`); }
function fail(msg) { errors.push(`FAIL: ${msg}`); }
function warn(msg) { warnings.push(`WARN: ${msg}`); }

function readText(relPath) {
  const full = path.join(rootDir, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

function listArchDocFiles() {
  const targets = [
    'docs/architecture-passport.md',
    'docs/approvals.md',
    'docs/committee-remarks.md',
  ];
  const dirs = ['docs/requirements', 'docs/adr', 'docs/recon'];
  const out = [];
  for (const t of targets) {
    const full = path.join(rootDir, t);
    if (fs.existsSync(full)) out.push(t);
  }
  for (const d of dirs) {
    const fullDir = path.join(rootDir, d);
    if (!fs.existsSync(fullDir)) continue;
    for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(path.posix.join(d, entry.name));
      }
    }
  }
  return out;
}

function stripCodeBlocks(md) {
  return md.replace(/```[\s\S]*?```/g, '');
}

function checkRelativeLinks(files) {
  let totalLinks = 0;
  let broken = 0;
  // Matches [text](<path>) or [text](path)
  const linkRe = /\[[^\]]+\]\((?:<([^>]+)>|([^)\s]+))\)/g;
  for (const rel of files) {
    const text = stripCodeBlocks(readText(rel) || '');
    const baseDir = path.dirname(path.join(rootDir, rel));
    let m;
    while ((m = linkRe.exec(text)) !== null) {
      let target = (m[1] || m[2] || '').trim();
      if (!target || /^(https?:|mailto:|#|file:)/i.test(target)) continue;
      target = target.split('#')[0];
      if (!target) continue;
      try { target = decodeURIComponent(target); } catch { /* keep raw */ }
      totalLinks++;
      const resolved = path.resolve(baseDir, target);
      if (!fs.existsSync(resolved)) {
        broken++;
        fail(`Битая ссылка в ${rel}: "${target}" -> ${path.relative(rootDir, resolved)}`);
      }
    }
  }
  if (broken === 0) ok(`Все относительные ссылки валидны (проверено ${totalLinks} в ${files.length} файлах)`);
}

function checkSequentialIds(text, pattern, label, fileRel) {
  const nums = [];
  let m;
  while ((m = pattern.exec(text)) !== null) {
    nums.push(parseInt(m[1], 10));
  }
  if (nums.length === 0) {
    warn(`В ${fileRel} не найдено идентификаторов ${label}`);
    return [];
  }
  const seen = new Set();
  const dups = [];
  for (const n of nums) {
    if (seen.has(n)) dups.push(n);
    seen.add(n);
  }
  if (dups.length > 0) {
    fail(`Дубли номеров ${label} в ${fileRel}: ${dups.join(', ')}`);
  }
  const sorted = [...seen].sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i <= sorted[sorted.length - 1]; i++) {
    if (!seen.has(i)) gaps.push(i);
  }
  if (gaps.length > 0) {
    fail(`Пропуски нумерации ${label} в ${fileRel}: ${gaps.join(', ')}`);
  } else if (dups.length === 0) {
    ok(`Сквозная нумерация ${label} в ${fileRel}: 1..${sorted[sorted.length - 1]} (${sorted.length} шт.)`);
  }
  return sorted;
}

function checkRequirementsStage() {
  const requiredFiles = [
    'docs/requirements/business-context.md',
    'docs/requirements/functional.md',
    'docs/requirements/non-functional.md',
    'docs/requirements/load-profile.md',
  ];
  for (const f of requiredFiles) {
    if (!readText(f)) fail(`Отсутствует обязательный файл требований: ${f}`);
    else ok(`Файл существует: ${f}`);
  }

  const bc = readText('docs/requirements/business-context.md');
  if (bc) {
    for (const h of ['Контекст и проблема', 'Цели', 'Границы', 'Ограничения', 'Критерии успеха', 'Источники']) {
      if (!new RegExp(`^##\\s+${h}`, 'm').test(bc)) {
        fail(`В business-context.md отсутствует раздел "## ${h}"`);
      }
    }
    checkSequentialIds(bc, /\|\s*Ц-(\d{2,})\s*\|/g, 'Ц-NN', 'docs/requirements/business-context.md');
  }

  const ft = readText('docs/requirements/functional.md');
  if (ft) {
    if (!/^##\s+Источники/m.test(ft)) fail('В functional.md отсутствует раздел "## Источники"');
    checkSequentialIds(ft, /^-\s*ФТ-(\d{2,})\s*:/gm, 'ФТ-NN', 'docs/requirements/functional.md');
  }

  const nft = readText('docs/requirements/non-functional.md');
  if (nft) {
    if (!/^##\s+Источники/m.test(nft)) fail('В non-functional.md отсутствует раздел "## Источники"');
    checkSequentialIds(nft, /\|\s*НФТ-(\d{2,})\s*\|/g, 'НФТ-NN', 'docs/requirements/non-functional.md');
  }

  const lp = readText('docs/requirements/load-profile.md');
  if (lp) {
    for (const h of ['Сценарии нагрузки', 'Объёмы данных и хранение', 'Ограничения на приём данных', 'Источники']) {
      if (!new RegExp(`^##\\s+${h}`, 'm').test(lp)) {
        fail(`В load-profile.md отсутствует раздел "## ${h}"`);
      }
    }
  }

  const oq = readText('docs/requirements/open-questions.md');
  if (oq) {
    for (const [prefix, label] of [['БА', 'БА-N'], ['СА', 'СА-N'], ['АРХ', 'АРХ-N']]) {
      const re = new RegExp(`\\|\\s*${prefix}-(\\d+)\\s*\\|`, 'g');
      if (re.test(oq)) {
        checkSequentialIds(oq, new RegExp(`\\|\\s*${prefix}-(\\d+)\\s*\\|`, 'g'), label, 'docs/requirements/open-questions.md');
      }
    }
  }
}

function checkFullStage() {
  // 1. Forbidden C4 stdlib or master URL across docs/
  const files = listArchDocFiles();
  for (const rel of files) {
    const text = readText(rel) || '';
    if (/!include\s+<C4\//i.test(text)) {
      fail(`Запрещённый stdlib include "!include <C4/" найден в ${rel}`);
    }
    if (/C4-PlantUML\/master\//i.test(text)) {
      fail(`Запрещённая ветка master в C4-PlantUML найдена в ${rel}`);
    }
  }
  ok('Проверка C4 includes: stdlib (!include <C4/) и master отсутствуют');

  // 2. Inventory & Decision plan
  const inv = readText('docs/recon/inventory.md');
  if (!inv) fail('Отсутствует docs/recon/inventory.md');
  else {
    for (const h of ['База данных', 'Бэкенд', 'Фронтенд', 'Инфраструктура и эксплуатация', 'Отклонения от корпоративного слоя']) {
      if (!new RegExp(`^#{2,3}\\s+${h}`, 'm').test(inv)) {
        fail(`В docs/recon/inventory.md отсутствует раздел "${h}"`);
      }
    }
    ok('docs/recon/inventory.md содержит все 4 слоя и отклонения от корпоративного слоя');
  }

  const plan = readText('docs/recon/decision-plan.md');
  if (!plan) {
    fail('Отсутствует docs/recon/decision-plan.md');
  } else {
    // Check deletion-test tautologies like "меняется ADR-001"
    const lines = plan.split(/\r?\n/);
    let inSelection = false;
    let tautologies = 0;
    for (const line of lines) {
      if (/^##\s+Отбор требований/.test(line)) { inSelection = true; continue; }
      if (/^##\s+/.test(line) && inSelection) { inSelection = false; continue; }
      if (inSelection && line.trim().startsWith('|') && !/^\|\s*---/.test(line) && !/Требование/.test(line)) {
        const cols = line.split('|').slice(1, -1).map(s => s.trim());
        if (cols.length >= 5) {
          const whatChanges = cols[2];
          if (/меняется\s+ADR-\d+|есть\s+в\s+ключе\s+ADR|решение\s+станет\s+неполным/i.test(whatChanges)) {
            tautologies++;
            fail(`Тавтология в отборе требований (${cols[0]}): "${whatChanges}"`);
          }
          if (!whatChanges) {
            tautologies++;
            fail(`Пустая колонка "Что изменится, если убрать" для ${cols[0]}`);
          }
        }
      }
    }
    if (tautologies === 0) ok('Отбор требований в decision-plan.md без тавтологий и пустых ячеек');
  }

  // 3. ADR files, required sections, no range placeholders, and Требования: map
  const adrDir = path.join(rootDir, 'docs/adr');
  const adrFiles = fs.existsSync(adrDir)
    ? fs.readdirSync(adrDir).filter(f => /^ADR-\d{3}-[a-z0-9-]+\.md$/.test(f)).sort()
    : [];

  if (adrFiles.length === 0) {
    fail('В docs/adr/ не найдено файлов ADR-###-краткий-слаг.md');
  } else {
    const nums = adrFiles.map(f => parseInt(f.slice(4, 7), 10));
    for (let i = 0; i < nums.length; i++) {
      if (nums[i] !== i + 1) {
        fail(`Нарушена сквозная нумерация ADR в docs/adr/: ожидался ADR-${String(i + 1).padStart(3, '0')}, найден ${adrFiles[i]}`);
        break;
      }
    }
    ok(`Найдено ${adrFiles.length} файлов ADR (ADR-001..ADR-${String(adrFiles.length).padStart(3, '0')})`);
  }

  const adrReqMap = new Map(); // reqId -> Set<ADR-###>
  const adrMeta = new Map();   // ADR-### -> { file, status, date }
  const requiredAdrSections = ['Метаданные', 'Контекст и проблема', 'Решение', 'Обоснование', 'Альтернативы', 'Последствия', 'Связи'];

  for (const fname of adrFiles) {
    const rel = `docs/adr/${fname}`;
    const id = fname.slice(0, 7);
    const text = readText(rel) || '';
    for (const sec of requiredAdrSections) {
      if (!new RegExp(`^##\\s+${sec}`, 'm').test(text)) {
        fail(`В ${rel} отсутствует обязательный раздел "## ${sec}"`);
      }
    }
    const statusMatch = text.match(/\|\s*Статус\s*\|\s*([^|]+?)\s*\|/);
    const dateMatch = text.match(/\|\s*Дата\s*\|\s*([^|]+?)\s*\|/);
    const status = statusMatch ? statusMatch[1].trim() : '';
    const date = dateMatch ? dateMatch[1].trim() : '';
    if (!['В РАБОТЕ', 'СОГЛАСОВАНО', 'ОТКЛОНЕНО'].includes(status)) {
      fail(`Некорректный статус "${status}" в ${rel}`);
    }
    adrMeta.set(id, { file: fname, status, date });

    // Extract Связи -> Требования:
    const svyaziIdx = text.search(/^##\s+Связи/m);
    if (svyaziIdx !== -1) {
      const svyazi = text.slice(svyaziIdx);
      const reqLines = svyazi.split(/\r?\n/).filter(l => /Требования:/i.test(l));
      for (const rl of reqLines) {
        if (/(?:ФТ|НФТ)-\d+\s*(?:…|\.\.\.|–|-)\s*(?:ФТ|НФТ)-\d+/i.test(rl)) {
          fail(`Запрещённый диапазон требований в ${rel}: "${rl.trim()}"`);
        }
        const ids = rl.match(/(?:ФТ|НФТ)-\d{2,}/g) || [];
        for (const reqId of ids) {
          if (!adrReqMap.has(reqId)) adrReqMap.set(reqId, new Set());
          adrReqMap.get(reqId).add(id);
        }
      }
    }
  }

  // 4. ADR Catalog docs/adr/README.md
  const catalog = readText('docs/adr/README.md');
  if (!catalog) {
    fail('Отсутствует каталог решений docs/adr/README.md');
  } else {
    let catErrors = 0;
    for (const [id, meta] of adrMeta.entries()) {
      if (!catalog.includes(`(${meta.file})`) && !catalog.includes(`(<${meta.file}>)`)) {
        fail(`В docs/adr/README.md нет ссылки на ${meta.file}`);
        catErrors++;
      }
      const rowRe = new RegExp(`\\|\\s*${id}\\s*\\|[^|]+\\|\\s*([^|]+?)\\s*\\|\\s*([^|]+?)\\s*\\|`);
      const m = catalog.match(rowRe);
      if (!m) {
        fail(`В docs/adr/README.md нет корректной строки таблицы для ${id}`);
        catErrors++;
      } else {
        if (m[1].trim() !== meta.status) {
          fail(`Расхождение статуса ${id}: в ADR "${meta.status}", в каталоге "${m[1].trim()}"`);
          catErrors++;
        }
        if (m[2].trim() !== meta.date) {
          fail(`Расхождение даты ${id}: в ADR "${meta.date}", в каталоге "${m[2].trim()}"`);
          catErrors++;
        }
      }
    }
    if (catErrors === 0) ok(`Каталог docs/adr/README.md полностью синхронизирован с ${adrMeta.size} ADR`);
  }

  // 5. Architecture Passport checks
  const passport = readText('docs/architecture-passport.md');
  if (!passport) {
    fail('Отсутствует docs/architecture-passport.md');
  } else {
    for (const sec of ['Метаданные', 'Бизнес-контекст и драйверы', 'Функциональные требования', 'Нефункциональные требования', 'Решение', 'Описание', 'Риски и компромиссы', 'Альтернативы']) {
      if (!new RegExp(`^##\\s+${sec}`, 'm').test(passport)) {
        fail(`В docs/architecture-passport.md отсутствует раздел "## ${sec}"`);
      }
    }
    if (!passport.includes('https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/v2.13.0/C4_Context.puml')) {
      fail('В паспорте отсутствует канонический URL C4_Context.puml (v2.13.0)');
    }
    if (!passport.includes('https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/v2.13.0/C4_Container.puml')) {
      fail('В паспорте отсутствует канонический URL C4_Container.puml (v2.13.0)');
    }
    ok('Паспорт содержит все разделы и канонические C4-PlantUML v2.13.0 includes (C1 и C2)');

    // Cross-check passport coverage vs ADR "Требования:" keys
    const ftSectionMatch = passport.match(/^##\s+Функциональные требования([\s\S]*?)^##\s+Нефункциональные требования/m);
    const nftSectionMatch = passport.match(/^##\s+Нефункциональные требования([\s\S]*?)^##\s+Решение/m);

    const passportReqAdrs = new Map();
    if (ftSectionMatch) {
      for (const line of ftSectionMatch[1].split(/\r?\n/)) {
        const m = line.match(/^-\s*(ФТ-\d{2,})\s*:/);
        if (!m) continue;
        const reqId = m[1];
        if (!/область влияния:/i.test(line)) fail(`В паспорте у ${reqId} не указана область влияния`);
        if (!/покрытие:/i.test(line)) fail(`В паспорте у ${reqId} не указано покрытие`);
        const adrs = line.match(/ADR-\d{3}/g) || [];
        passportReqAdrs.set(reqId, new Set(adrs));
      }
    }
    if (nftSectionMatch) {
      for (const line of nftSectionMatch[1].split(/\r?\n/)) {
        const m = line.match(/^\|\s*(НФТ-\d{2,})\s*\|/);
        if (!m) continue;
        const reqId = m[1];
        const cols = line.split('|').slice(1, -1).map(s => s.trim());
        const cov = cols[4] || '';
        if (!cov) fail(`В паспорте у ${reqId} пустая колонка "Покрытие решением"`);
        const adrs = cov.match(/ADR-\d{3}/g) || [];
        passportReqAdrs.set(reqId, new Set(adrs));
      }
    }

    let covMismatches = 0;
    for (const [reqId, pAdrs] of passportReqAdrs.entries()) {
      for (const adrId of pAdrs) {
        const actual = adrReqMap.get(reqId);
        if (!actual || !actual.has(adrId)) {
          fail(`Расхождение покрытия: паспорт указывает ${reqId} -> ${adrId}, но в ключе "Требования:" ${adrId} нет ${reqId}`);
          covMismatches++;
        }
      }
    }
    for (const [reqId, aAdrs] of adrReqMap.entries()) {
      if (!passportReqAdrs.has(reqId)) {
        fail(`Расхождение покрытия: в ключе "Требования:" (${[...aAdrs].join(', ')}) указан ${reqId}, которого нет в паспорте`);
        covMismatches++;
      } else {
        const pAdrs = passportReqAdrs.get(reqId);
        for (const adrId of aAdrs) {
          if (!pAdrs.has(adrId)) {
            fail(`Расхождение покрытия: ${adrId} указывает драйвер ${reqId}, но в паспорте у ${reqId} не указан ${adrId}`);
            covMismatches++;
          }
        }
      }
    }
    if (covMismatches === 0) {
      ok(`Машинная сверка покрытия паспорта и ключей "Требования:" ADR: 0 расхождений (${passportReqAdrs.size} требований)`);
    }
  }
}

// Run checks
if (!fs.existsSync(docsDir)) {
  fail('Каталог docs/ не существует');
} else {
  checkRequirementsStage();
  if (stage === 'full') checkFullStage();
  checkRelativeLinks(listArchDocFiles());
}

console.log(`=== arch-docs mechanical DoD check (stage: ${stage}) ===`);
for (const c of checks) console.log(`  [OK] ${c}`);
for (const w of warnings) console.log(`  [!!] ${w}`);
for (const e of errors) console.log(`  [XX] ${e}`);
console.log(`Summary: ${checks.length} passed, ${warnings.length} warnings, ${errors.length} failed.`);
process.exit(errors.length > 0 ? 1 : 0);
