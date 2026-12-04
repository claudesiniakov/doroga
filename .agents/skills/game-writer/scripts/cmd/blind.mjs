// blind.mjs - prepares & scores a fresh-player blind copy & AI-cringe test for invoke_subagent.
import { copyFileSync, existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Checks, ensureDir, EXIT, line, posix, readJson, writeJson } from '../lib/util.mjs';

const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function buildPrompt(frames, outDir, lang) {
  const frameList = frames.map((f) => `- \`${posix(join(outDir, 'frames', f.neutral))}\``).join('\n');
  if (lang === 'en') {
    return `# Blind Game Copy & Cringe Test

You are a **real player** opening this game for the first time. You know NOTHING about the author's design docs.
Read ONLY this file and the screenshot images listed below using \`read_file\`. Do NOT inspect any repository files or other folders.

## Screenshots (in play order)
${frameList}

## Task
For EACH screenshot, inspect the full image carefully and answer 4 brutally honest questions:
1. **screen_meaning**: In one sentence, what is this screen and what do the headers/location labels mean? Note any label that feels illogical or unexplained.
2. **ai_slop_lines**: List every exact line that sounds AI-generated, stiff, bureaucratic, over-explained, or like a developer debug string ("nobody talks like this!"). Empty array if all lines sound natural.
3. **redundant_or_cluttered**: List any text that duplicates an icon (e.g. words inside an icon bar), repeats another box on the same screen, or dumps unnecessary lists/formulas.
4. **next_action**: What would you tap next? Is anything confusing or locked with an unclear condition?

## Output
Write ONLY valid JSON to \`${posix(join(outDir, 'answers.json'))}\` with this exact shape:
\`\`\`json
{
  "frames": [
    {
      "file": "01.png",
      "screen_meaning": "...",
      "ai_slop_lines": [{ "text": "...", "why": "..." }],
      "redundant_or_cluttered": [{ "text": "...", "why": "..." }],
      "next_action": "...",
      "verdict": "clean | rough | slop"
    }
  ]
}
\`\`\`
`;
  }

  return `# Слепой тест игровых текстов (на живость, логику и «нейрослоп»)

Ты — **обычный игрок**, который впервые открыл эту игру. Ты НЕ знаешь замысла авторов и НЕ должен читать никакие файлы проекта.
Открой с помощью \`read_file\` ТОЛЬКО перечисленные ниже скриншоты (в порядке показа).

## Скриншоты
${frameList}

## Задача
Для КАЖДОГО скриншота честно и придирчиво ответь на 4 вопроса:
1. **screen_meaning**: Одним предложением — что это за экран и что означают его заголовки / названия мест? Отметь, если какая-то плашка кажется нелогичной или непонятно, при чём она тут.
2. **ai_slop_lines**: Выпиши все точные фразы, которые звучат «иишно», сухо, канцелярски, неестественно («ну кто так говорит?!»), пережёвывают очевидное или выглядят как дебаг-формат программиста. Если всё звучит живо — пустой массив \`[]\`.
3. **redundant_or_cluttered**: Выпиши тексты, которые дублируют иконку (например, лишние слова внутри шкалы с иконкой), повторяют соседнюю карточку на том же экране или перегружают экран ненужными списками/формулами.
4. **next_action**: Куда бы ты нажал дальше? Есть ли замки/цели, смысл которых вообще не понятен?

## Формат ответа
Запиши ТОЛЬКО валидный JSON в файл \`${posix(join(outDir, 'answers.json'))}\` в формате:
\`\`\`json
{
  "frames": [
    {
      "file": "01.png",
      "screen_meaning": "...",
      "ai_slop_lines": [{ "text": "...", "why": "..." }],
      "redundant_or_cluttered": [{ "text": "...", "why": "..." }],
      "next_action": "...",
      "verdict": "clean | rough | slop"
    }
  ]
}
\`\`\`
`;
}

function cmdInit(opt) {
  const srcDir = String(opt.frames ?? '');
  if (!srcDir || !existsSync(srcDir) || !statSync(srcDir).isDirectory()) {
    line('RESULT', 'FAIL pass --frames <directory-with-screenshots>');
    return EXIT.ARGS;
  }
  const lang = String(opt.lang ?? 'ru').toLowerCase() === 'en' ? 'en' : 'ru';
  const outDir = resolve(String(opt.out ?? join(srcDir, '..', 'blind-copy')));
  const framesDir = join(outDir, 'frames');
  ensureDir(framesDir);

  const files = readdirSync(srcDir)
    .filter((f) => IMG_EXT.has(extname(f).toLowerCase()))
    .sort();
  if (!files.length) {
    line('RESULT', `FAIL no PNG/JPG/WEBP screenshots found in ${srcDir}`);
    return EXIT.ARGS;
  }

  const mapping = files.map((f, idx) => {
    const ext = extname(f).toLowerCase();
    const neutral = `${String(idx + 1).padStart(2, '0')}${ext}`;
    copyFileSync(join(srcDir, f), join(framesDir, neutral));
    return { neutral, original: f };
  });

  writeJson(join(outDir, 'key.json'), { source: posix(resolve(srcDir)), frames: mapping });
  const promptPath = join(outDir, 'prompt.md');
  writeFileSync(promptPath, buildPrompt(mapping, outDir, lang), 'utf8');

  const checks = new Checks();
  checks.pass('blind_init', `${mapping.length} frame(s) copied under neutral names -> ${posix(promptPath)}`);
  line('INFO', `Next: invoke_subagent(TypeName="self", Role="Blind Game Copy Tester") with ONLY ${posix(promptPath)}`);
  return checks.finish(`blind init (${mapping.length} frames)`);
}

function cmdCheck(opt) {
  const dir = resolve(String(opt.dir ?? ''));
  const ansPath = join(dir, 'answers.json');
  const keyPath = join(dir, 'key.json');
  if (!existsSync(ansPath)) {
    line('RESULT', `FAIL answers.json not found in ${posix(dir)}`);
    return EXIT.ARGS;
  }

  const ans = readJson(ansPath);
  const key = existsSync(keyPath) ? readJson(keyPath) : { frames: [] };
  const origByNeutral = new Map((key.frames ?? []).map((x) => [x.neutral, x.original]));
  const checks = new Checks();

  const rows = Array.isArray(ans.frames) ? ans.frames : [];
  if (!rows.length) {
    checks.fail('empty', 'answers.json contains no frame entries');
    return checks.finish('blind check');
  }

  let slopTotal = 0;
  let bloatTotal = 0;
  for (const r of rows) {
    const orig = origByNeutral.get(r.file) ?? r.file;
    const slop = Array.isArray(r.ai_slop_lines) ? r.ai_slop_lines : [];
    const bloat = Array.isArray(r.redundant_or_cluttered) ? r.redundant_or_cluttered : [];
    slopTotal += slop.length;
    bloatTotal += bloat.length;
    for (const s of slop) {
      line('BLIND', `FAIL slop ${orig} "${s.text}" - ${s.why}`);
    }
    for (const b of bloat) {
      line('BLIND', `WARN bloat ${orig} "${b.text}" - ${b.why}`);
    }
    if (r.verdict === 'slop' || slop.length > 0) {
      checks.fail(`frame_${r.file}`, `${orig}: ${slop.length} AI-slop line(s), ${bloat.length} clutter issue(s)`);
    } else if (r.verdict === 'rough' || bloat.length > 0) {
      checks.warn(`frame_${r.file}`, `${orig}: rough (${bloat.length} clutter issue(s))`);
    } else {
      checks.pass(`frame_${r.file}`, `${orig}: clean to a fresh player`);
    }
  }

  return checks.finish(`blind check (${rows.length} frames, ${slopTotal} slop, ${bloatTotal} clutter)`);
}

export async function run(opt, pos) {
  const sub = pos[0];
  if (sub === 'init') return cmdInit(opt);
  if (sub === 'check') return cmdCheck(opt);
  line('RESULT', 'FAIL usage: writer blind init --frames <dir> [--lang ru|en] [--out <dir>] | writer blind check --dir <dir>');
  return EXIT.ARGS;
}
