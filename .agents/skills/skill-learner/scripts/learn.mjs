#!/usr/bin/env node
// Closed-Loop Self-Learning Engine CLI for «ОСАГО the game» (doroga) — adapted from dominions skill-learner v1.0
// Usage: node .agents/skills/skill-learner/scripts/learn.mjs <init|ingest|ingest-verdict|prove|compile|brief|audit> [options]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const cmd = args[0] || 'brief';

function opt(name, fallback = '') {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
}

function hasFlag(name) {
  return args.includes(`--${name}`);
}

function resolveProjectRoot() {
  const explicit = opt('project', '');
  if (explicit) return path.resolve(explicit);
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const candidate = path.resolve(here, '..', '..', '..', '..');
  if (fs.existsSync(path.join(candidate, '.agents'))) return candidate;
  return process.cwd();
}

const ROOT = resolveProjectRoot();
const LEARNING_DIR = path.join(ROOT, 'docs', 'learning');
const VISUAL_DIR = path.join(LEARNING_DIR, 'visual-cases');
const REGISTRY_PATH = path.join(LEARNING_DIR, 'lessons-registry.json');
const RULES_DIR = path.join(ROOT, '.agents', 'rules');
const VISUAL_DOMAINS = new Set(['vehicle', 'world', 'art', 'ui', 'video', 'copy', 'audio']);
const ENG_DOMAINS = new Set(['handling', 'perf', 'code', 'physics']);
const MAX_RULE_BYTES = 5800;

function ensureDirs() {
  fs.mkdirSync(LEARNING_DIR, { recursive: true });
  fs.mkdirSync(VISUAL_DIR, { recursive: true });
  fs.mkdirSync(RULES_DIR, { recursive: true });
}

function loadRegistry() {
  if (!fs.existsSync(REGISTRY_PATH)) {
    return { version: '1.0.0', updated_at: new Date().toISOString(), lessons: [] };
  }
  return JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
}

function saveRegistry(reg) {
  ensureDirs();
  reg.updated_at = new Date().toISOString();
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2), 'utf8');
}

function nextLessonId(lessons) {
  let max = 0;
  for (const l of lessons) {
    const m = /^L-(\d+)$/.exec(l.id || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `L-${String(max + 1).padStart(3, '0')}`;
}

function copyVisualAsset(srcPath, lessonId, kind) {
  if (!srcPath) return '';
  const abs = path.resolve(srcPath);
  if (!fs.existsSync(abs)) return srcPath.replace(/\\/g, '/');
  ensureDirs();
  const ext = path.extname(abs) || '.png';
  const name = `${lessonId}_${kind}${ext}`;
  const dst = path.join(VISUAL_DIR, name);
  fs.copyFileSync(abs, dst);
  return `docs/learning/visual-cases/${name}`;
}

function priorityScore(l) {
  const idNum = parseInt(String(l.id || '').replace(/\D+/g, ''), 10) || 0;
  const sevBoost = l.severity === 'blocker' ? 300 : l.severity === 'major' ? 50 : 0;
  if (l.status === 'RECURRED') return 1000 + sevBoost + Math.min(200, (l.recurrence_count || 2) * 10) + idNum * 0.1;
  if (l.status === 'ACTIVE') return 500 + sevBoost + Math.min(100, (l.recurrence_count || 1) * 5) + idNum;
  if (l.status === 'PROVEN' || l.status === 'PROVED') return 100 + idNum * 0.1;
  return 0;
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderRuleMarkdown(title, lessons) {
  const active = lessons.filter((l) => l.status !== 'ARCHIVED').sort((a, b) => priorityScore(b) - priorityScore(a));
  const lines = [
    `# ${title}`,
    '',
    `> Авто-скомпилировано \`skill-learner\` (${new Date().toISOString().slice(0, 10)}). Не редактируй вручную — используй \`learn.mjs\`.`,
    '',
  ];
  let included = 0;
  for (const l of active) {
    const badge = l.status === 'RECURRED'
      ? `**[RECURRED x${l.recurrence_count} — ТРЕБУЕТ CODE GATE]**`
      : `**[${l.status}]**`;
    const gateNote = l.automated_check ? ` _Гейт:_ \`${l.automated_check}\`.` : '';
    const visNote = (l.bad_image || l.good_image)
      ? ` _Визуал:_ ${l.bad_image ? `BAD=\`${l.bad_image}\`` : ''} ${l.good_image ? `GOOD=\`${l.good_image}\`` : ''}`.trim()
      : '';
    const block = `- **${l.id} (${l.domain}/${l.tag})** ${badge}: ${l.rule}${gateNote}${visNote ? ' ' + visNote : ''}`;
    const candidate = [...lines, block].join('\n') + '\n';
    if (Buffer.byteLength(candidate, 'utf8') > MAX_RULE_BYTES) {
      lines.push(`\n> *Ещё ${active.length - included} менее приоритетных уроков хранятся в \`docs/learning/lessons-registry.json\`.*`);
      break;
    }
    lines.push(block);
    included++;
  }
  return lines.join('\n') + '\n';
}

function renderVisualBoardHtml(lessons) {
  const cards = lessons
    .filter((l) => l.bad_image || l.good_image || l.status === 'RECURRED')
    .map((l) => {
      const badRel = l.bad_image ? path.basename(l.bad_image) : '';
      const goodRel = l.good_image ? path.basename(l.good_image) : '';
      return `
      <section class="card status-${l.status.toLowerCase()}">
        <header>
          <span class="id">${l.id}</span>
          <span class="domain">${l.domain} / ${l.tag}</span>
          <span class="badge">${l.status} (x${l.recurrence_count || 1})</span>
        </header>
        <p><strong>Симптом:</strong> ${escapeHtml(l.symptom)}</p>
        <p><strong>Правило:</strong> ${escapeHtml(l.rule)}</p>
        ${l.automated_check ? `<p><strong>Гейт:</strong> <code>${escapeHtml(l.automated_check)}</code></p>` : ''}
        <div class="pair">
          <div class="col bad"><h4>BAD (Забраковано)</h4>${badRel ? `<img src="${badRel}" alt="BAD">` : '<div class="empty">Нет кадра</div>'}</div>
          <div class="col good"><h4>GOOD (Эталон)</h4>${goodRel ? `<img src="${goodRel}" alt="GOOD">` : '<div class="empty">Ожидает prove</div>'}</div>
        </div>
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>ОСАГО the game — Wall of Shame vs Gold Standard</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0d1624; color: #edf3fa; margin: 24px; }
    h1 { color: #3cb3e7; margin-bottom: 8px; }
    .card { border: 1px solid #263c5a; background: #142235; border-radius: 10px; padding: 16px; margin-bottom: 18px; }
    .card.status-recurred { border-color: #e05a4f; }
    header { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
    .id { font-weight: 700; color: #3cb3e7; }
    .badge { padding: 2px 8px; border-radius: 4px; background: #1d3554; font-size: 12px; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
    .col { background: #0a121d; padding: 10px; border-radius: 6px; }
    .col.bad h4 { color: #f2746b; margin: 0 0 8px; }
    .col.good h4 { color: #67d68d; margin: 0 0 8px; }
    img { max-width: 100%; border-radius: 4px; display: block; }
    .empty { color: #7e94b0; font-style: italic; padding: 20px; text-align: center; }
  </style>
</head>
<body>
  <h1>Wall of Shame vs Gold Standard — Выученные уроки (doroga)</h1>
  <p>Всего уроков: ${lessons.length}. Обновлено: ${new Date().toISOString()}</p>
  ${cards || '<p>Пока нет визуальных пар BAD vs GOOD.</p>'}
</body>
</html>`;
}

function compileAll(reg) {
  ensureDirs();
  const visualLessons = reg.lessons.filter((l) => VISUAL_DOMAINS.has(l.domain));
  const engLessons = reg.lessons.filter((l) => ENG_DOMAINS.has(l.domain));
  const visMd = renderRuleMarkdown('Выученные уроки: 3D-модели, Мир, Визуал, UI и Видео', visualLessons);
  const engMd = renderRuleMarkdown('Выученные уроки: Физика, Управляемость, Перфоманс и Код', engLessons);
  const visPath = path.join(RULES_DIR, 'learned-visual.md');
  const engPath = path.join(RULES_DIR, 'learned-engineering.md');
  const boardPath = path.join(VISUAL_DIR, 'index.html');
  fs.writeFileSync(visPath, visMd, 'utf8');
  fs.writeFileSync(engPath, engMd, 'utf8');
  fs.writeFileSync(boardPath, renderVisualBoardHtml(reg.lessons), 'utf8');
  return { visPath, visBytes: Buffer.byteLength(visMd, 'utf8'), engPath, engBytes: Buffer.byteLength(engMd, 'utf8'), boardPath };
}

if (cmd === 'init') {
  ensureDirs();
  const reg = loadRegistry();
  saveRegistry(reg);
  const out = compileAll(reg);
  console.log(`LEARN INIT registry=${REGISTRY_PATH.replace(/\\/g, '/')} lessons=${reg.lessons.length}`);
  console.log(`LEARN COMPILE visual=${out.visBytes}B engineering=${out.engBytes}B board=${out.boardPath.replace(/\\/g, '/')}`);
  console.log('LEARN RESULT PASS');
  process.exit(0);
}

if (cmd === 'ingest') {
  const domain = opt('domain', '').toLowerCase();
  const tag = opt('tag', '').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const source = opt('source', 'critic');
  const symptom = opt('symptom', '');
  const cause = opt('cause', '');
  const rule = opt('rule', '');
  const badSrc = opt('bad', '');
  const goodSrc = opt('good', '');
  const gate = opt('gate', '');

  if (!domain || (!VISUAL_DOMAINS.has(domain) && !ENG_DOMAINS.has(domain))) {
    console.error('LEARN FAIL invalid --domain (expected: vehicle|world|art|ui|video|copy|audio|handling|perf|code|physics)');
    process.exit(3);
  }
  if (!tag || !rule) {
    console.error('LEARN FAIL --tag and --rule are required');
    process.exit(3);
  }
  const reg = loadRegistry();
  const existing = reg.lessons.find((l) => l.domain === domain && l.tag === tag);
  let target;
  if (existing) {
    existing.recurrence_count = (existing.recurrence_count || 1) + 1;
    existing.status = 'RECURRED';
    if (symptom) existing.symptom = symptom;
    if (cause) existing.cause = cause;
    existing.rule = rule;
    if (gate) existing.automated_check = gate;
    if (badSrc) existing.bad_image = copyVisualAsset(badSrc, existing.id, 'bad');
    if (goodSrc) existing.good_image = copyVisualAsset(goodSrc, existing.id, 'good');
    existing.updated_at = new Date().toISOString();
    target = existing;
    console.log(`LEARN RECURRED ${target.id} (${domain}/${tag}) count=${target.recurrence_count} -> ESCALATE_TO_CODE_GATE`);
  } else {
    const id = nextLessonId(reg.lessons);
    target = {
      id, domain, tag, source,
      symptom: symptom || 'Critic rejected output',
      cause: cause || 'Missing guardrail or reference check',
      rule,
      bad_image: copyVisualAsset(badSrc, id, 'bad'),
      good_image: copyVisualAsset(goodSrc, id, 'good'),
      automated_check: gate,
      status: 'ACTIVE',
      recurrence_count: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    reg.lessons.push(target);
    console.log(`LEARN ADDED ${target.id} (${domain}/${tag})`);
  }
  saveRegistry(reg);
  const out = compileAll(reg);
  console.log(`LEARN COMPILE visual=${out.visBytes}B engineering=${out.engBytes}B`);
  console.log(`LEARN RESULT PASS (${target.id} ${target.status})`);
  process.exit(0);
}

if (cmd === 'ingest-verdict') {
  const file = path.resolve(opt('file', ''));
  const domain = opt('domain', 'vehicle').toLowerCase();
  if (!file || !fs.existsSync(file)) {
    console.error(`LEARN FAIL verdict file not found: ${file}`);
    process.exit(3);
  }
  const v = JSON.parse(fs.readFileSync(file, 'utf8'));
  const findings = [
    ...(Array.isArray(v.blockers) ? v.blockers.map((x) => ({ ...x, sev: 'blocker' })) : []),
    ...(Array.isArray(v.majors) ? v.majors.map((x) => ({ ...x, sev: 'major' })) : []),
  ];
  const reg = loadRegistry();
  let added = 0, recurred = 0;
  for (const f of findings) {
    const rawTag = (f.category || f.axis || f.title || 'defect').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    const tag = `${f.sev}-${rawTag}`;
    const existing = reg.lessons.find((l) => l.domain === domain && l.tag === tag);
    const rule = f.fix || f.suggested_fix || `Не допускать: ${f.title || f.element || f.detail}`;
    if (existing) {
      existing.recurrence_count = (existing.recurrence_count || 1) + 1;
      existing.status = 'RECURRED';
      existing.updated_at = new Date().toISOString();
      recurred++;
    } else {
      const id = nextLessonId(reg.lessons);
      reg.lessons.push({
        id, domain, tag,
        source: `verdict:${path.basename(file)}`,
        symptom: `${f.title || f.element || ''}: ${f.detail || f.why || ''}`.trim(),
        cause: `Забраковано независимым критиком (${f.sev})`,
        rule,
        bad_image: f.evidence_image ? copyVisualAsset(f.evidence_image, id, 'bad') : '',
        good_image: '',
        automated_check: '',
        status: 'ACTIVE',
        recurrence_count: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      added++;
    }
  }
  saveRegistry(reg);
  compileAll(reg);
  console.log(`LEARN INGEST_VERDICT file=${path.basename(file)} added=${added} recurred=${recurred}`);
  console.log('LEARN RESULT PASS');
  process.exit(0);
}

if (cmd === 'prove') {
  const id = opt('id', '');
  const goodSrc = opt('good', '');
  const gate = opt('gate', '');
  const reg = loadRegistry();
  const target = reg.lessons.find((l) => l.id === id);
  if (!target) {
    console.error(`LEARN FAIL lesson not found: ${id}`);
    process.exit(2);
  }
  target.status = 'PROVEN';
  if (goodSrc) target.good_image = copyVisualAsset(goodSrc, target.id, 'good');
  if (gate) target.automated_check = gate;
  target.updated_at = new Date().toISOString();
  saveRegistry(reg);
  compileAll(reg);
  console.log(`LEARN PROVED ${target.id} (${target.domain}/${target.tag})`);
  console.log('LEARN RESULT PASS');
  process.exit(0);
}

if (cmd === 'compile') {
  const reg = loadRegistry();
  const out = compileAll(reg);
  console.log(`LEARN COMPILE visual=${out.visBytes}B/${MAX_RULE_BYTES}B engineering=${out.engBytes}B/${MAX_RULE_BYTES}B`);
  console.log('LEARN RESULT PASS');
  process.exit(0);
}

if (cmd === 'brief') {
  const reg = loadRegistry();
  const recurred = reg.lessons.filter((l) => l.status === 'RECURRED');
  const active = reg.lessons.filter((l) => l.status === 'ACTIVE');
  const summaryLines = [
    `[skill-learner] Активных уроков: ${active.length}, Рецидивов (RECURRED): ${recurred.length}.`,
    ...recurred.slice(0, 4).map((l) => `  ! RECURRED ${l.id} (${l.domain}/${l.tag}): ${l.rule}`),
    ...active.slice(0, 3).map((l) => `  - ACTIVE ${l.id} (${l.domain}/${l.tag}): ${l.rule}`),
  ];
  if (hasFlag('hook')) {
    process.stdout.write(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: summaryLines.join('\n') } }] }));
    process.exit(0);
  }
  console.log(summaryLines.join('\n'));
  console.log('LEARN RESULT PASS');
  process.exit(0);
}

if (cmd === 'audit') {
  const reg = loadRegistry();
  let fails = 0, warns = 0;
  for (const l of reg.lessons) {
    if (l.status === 'RECURRED' && !l.automated_check) {
      console.log(`LEARN AUDIT FAIL ${l.id} (${l.domain}/${l.tag}) recurred x${l.recurrence_count} with NO automated_check!`);
      fails++;
    }
    if (l.bad_image && !fs.existsSync(path.join(ROOT, l.bad_image))) {
      console.log(`LEARN AUDIT WARN ${l.id} missing bad_image ${l.bad_image}`);
      warns++;
    }
  }
  for (const p of [path.join(RULES_DIR, 'learned-visual.md'), path.join(RULES_DIR, 'learned-engineering.md')]) {
    if (!fs.existsSync(p)) { console.log(`LEARN AUDIT FAIL missing ${p}`); fails++; }
    else {
      const sz = fs.statSync(p).size;
      if (sz > 6144) { console.log(`LEARN AUDIT FAIL exceeds 6KB: ${p} (${sz}B)`); fails++; }
      else console.log(`LEARN AUDIT PASS ${path.basename(p)} (${sz}B <= 6144B)`);
    }
  }
  console.log(`LEARN RESULT ${fails > 0 ? 'FAIL' : warns > 0 ? 'WARN' : 'PASS'} (lessons=${reg.lessons.length}, fails=${fails}, warns=${warns})`);
  process.exit(fails > 0 ? 2 : 0);
}

console.error('Usage: learn.mjs <init|ingest|ingest-verdict|prove|compile|brief|audit>');
process.exit(3);
