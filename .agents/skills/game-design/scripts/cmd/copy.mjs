// copy: every player-facing text of a project through the copy rules (references/writing.md):
//   style (lib/copy.mjs): telegraph fragments, an instruction without a verb, dot-lists as sentences, CAPS,
//     placeholders, the same message in many places;
//   voice (lib/voice.mjs): "robotic" lines - the «сделай X, и Y» template, a button explained instead of one action,
//     a mentor reciting a rule, the hero in the third person inside a "ты" line, a cold self-introduction, a question
//     in an instruction, Latin names and maths signs in Russian text;
//   script (lib/script.mjs): the first session as a whole, in play order - one template for everything, no feeling,
//     a narrator telling the story, two near-identical names, a word used before it is taught or while its object is
//     not on screen, an instruction naming nothing on screen.
// Sources: tutorial specs (*.tutorial.json), cutscene lines (*.cutscene.json), Cyrillic string literals of C#/GDScript
// (outside addons/ and .godot/), and --script <file>: the first run as played (JSON lines / timeline.json / TSV with
// text, speaker, kind, on_screen, teaches). Thresholds come from 8 top-grossing games (writing.md §8).
//   design copy [--path <project>] [--script f1,f2] [--teach teach.json] [--hero "Имя,герой"] [--latin-ok "Brand"]
//               [--release] [--max 90] [--lang ru|en] [--only tutorial,cutscene,code] [--limit 40] [--skip <regex>]
//               [--json]
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, basename } from 'node:path';
import { lintLine, norm, words } from '../lib/copy.mjs';
import { lintVoice } from '../lib/voice.mjs';
import { loadScript, makeLine, lintScript, glossary } from '../lib/script.mjs';
import { EXIT, line, list, num, posix, writeJson, readJson, stripDocKeys, outDir, Checks } from '../lib/util.mjs';

const SKIP_DIRS = new Set(['.godot', 'addons', 'node_modules', '.git', 'bin', 'obj', '.shots', 'tests', 'Tests']);
const HARD = new Set(['tap', 'action', 'signal', 'condition', 'swipe', 'any_of', 'all_of']);
const NOISE = /\b(GD\.(Print|PushWarning|PushError|PrintErr)|print\(|push_warning|push_error|printerr|Log\(|Debug\.|throw |new \w*Exception|Assert|TutorialDev|FeelLog|Console\.)/;
const LIT = /\$?@?"((?:[^"\\]|\\.)*)"/g;
// Dev-only screens (previews, demo data, probes) are not shipped text; --skip replaces this pattern. Matched on the
// path inside the project: a dev file by its name, or any file of a dev project folder (Wanderer.Bench/CombatReport.cs
// prints console reports for the developer).
const DEV = /(Demo|Preview|Specimen|Probe|Debug|Bench|Swap|Dev)[A-Za-z.]*\.(cs|gd)$|(^|\/)[\w.]*\.(Bench|Tools|Dev)\//;
const STYLE_KIND = { narration: 'line', line: 'line', instruction: 'instruction', info: 'info', label: 'label' };

function walk(dir, exts, out = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    if (e.name.startsWith('.') && e.name !== '.') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !/\.Tests$/.test(e.name)) walk(p, exts, out); }
    else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

const textOf = (t) => (t && typeof t === 'object' ? String(t.default ?? '') : String(t ?? ''));
const speakerOf = (j, st) => (st.speaker ? String(j.meta?.speakers?.[st.speaker]?.name ?? st.speaker) : 'system');

// One script per tutorial file, in step order; gated step text = instruction.
function fromTutorials(root, items, scripts) {
  for (const f of walk(root, ['.tutorial.json'])) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    const max = Number(j.meta?.text_max ?? 90);
    const rel = posix(relative(root, f));
    const lines = [];
    for (const st of j.steps ?? []) {
      const gate = typeof st.gate === 'string' ? st.gate : st.gate?.type ?? 'tap_anywhere';
      const where = `${rel} ${st.id}`;
      const kind = HARD.has(gate) ? 'instruction' : 'info';
      const raw = { text: textOf(st.text), kind, speaker: speakerOf(j, st), id: st.id, teaches: st.teaches, where };
      items.push({ ...raw, max, src: 'tutorial' });
      lines.push(makeLine(raw, lines.length, rel));
      const extra = (w, text, k) => items.push({ where: where + w, text: textOf(text), kind: k, max, src: 'tutorial' });
      if (st.on_fail?.hint) extra('.hint', st.on_fail.hint, 'instruction');
      if (st.success?.text) extra('.success', st.success.text, 'info');
    }
    scripts.push({ name: rel, lines });
  }
}

function fromCutscenes(root, items, scripts) {
  for (const f of walk(root, ['.cutscene.json'])) {
    let j;
    try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    const rel = posix(relative(root, f));
    const lines = [];
    for (const l of j.lines ?? []) {
      const raw = { text: String(l.text ?? ''), speaker: String(l.speaker ?? 'narrator'), id: l.id ?? l.key ?? '',
        where: `${rel} ${l.id ?? l.key ?? ''}` };
      const ln = makeLine(raw, lines.length, rel);
      items.push({ ...raw, kind: ln.kind, sk: ln.sk, max: 0, src: 'cutscene' });
      lines.push(ln);
    }
    // Intros play first: they open the project script.
    scripts[/prologue|intro|opening/i.test(rel) ? 'unshift' : 'push']({ name: rel, lines });
  }
}

function fromCode(root, items, lang, skip) {
  const want = lang === 'en' ? (s) => words(s).length >= 2 && /[a-z]/.test(s) : (s) => /[А-Яа-яЁё]/.test(s);
  for (const f of walk(root, ['.cs', '.gd']).filter((p) => !skip.test(posix(relative(root, p))))) {
    const rows = readFileSync(f, 'utf8').split(/\r?\n/);
    rows.forEach((row, i) => {
      const code = row.replace(/\/\/.*$|#.*$/, (m) => (m.includes('"') && !/^\s*(\/\/|#)/.test(row) ? m : ''));
      if (/^\s*(\/\/|#|\*|\/\*)/.test(row) || NOISE.test(row)) return;
      for (const m of code.matchAll(LIT)) {
        // {x} interpolations, and one cut open by an inner quote ($"урон {v.ToString("0")}"), become a number.
        const s = m[1].replace(/\{[^}]*\}/g, '0').replace(/\{[^}]*$/, '0').replace(/\\n/g, ' ');
        if (!want(s)) continue;
        const kind = words(s).length <= 2 ? 'label' : 'info';
        items.push({ where: `${posix(relative(root, f))}:${i + 1}`, text: s, kind, max: 0, src: 'code', sk: 'system' });
      }
    });
  }
}

function fromScripts(files, items, scripts) {
  for (const f of files) {
    if (!existsSync(f)) throw new Error(`--script not found: ${f}`);
    const lines = loadScript(f);
    for (const l of lines) {
      items.push({ where: `${basename(f)}#${l.id || l.i + 1}`, text: l.text, kind: l.kind, speaker: l.speaker,
        sk: l.sk, kindGiven: l.kindGiven, max: 0, src: 'script' });
    }
    scripts.push({ name: basename(f), lines });
  }
}

// Line checks: style (copy.mjs) + voice (voice.mjs).
function lintItems(items, opt, ctx) {
  const bad = [];
  for (const it of items) {
    const style = { release: !!opt.release, max: it.max || num(opt.max, 0) };
    const res = lintLine(it.text, STYLE_KIND[it.kind] ?? 'info', style);
    const sk = it.sk ?? (/^system$/i.test(it.speaker ?? 'system') ? 'system' : 'character');
    res.push(...lintVoice(it.text, { kind: it.kind, kindGiven: it.kindGiven ?? it.src !== 'code', speakerKind: sk,
      heroes: ctx.heroes, latinOk: ctx.latinOk }));
    for (const r of res) bad.push({ ...it, ...r });
  }
  return bad;
}

function report(bad, checks, limit) {
  const byRule = new Map();
  for (const b of bad) byRule.set(`${b.level} ${b.id}`, (byRule.get(`${b.level} ${b.id}`) ?? 0) + 1);
  const fails = bad.filter((b) => b.level === 'FAIL');
  for (const b of fails.slice(0, limit)) line('LINE', `FAIL ${b.id} ${b.where} "${b.text}" - ${b.msg}`);
  if (fails.length > limit) line('LINE', `... ${fails.length - limit} more FAIL lines (--limit, --json)`);
  for (const b of bad.filter((x) => x.level === 'WARN').slice(0, Math.max(0, limit - fails.length))) {
    line('LINE', `WARN ${b.id} ${b.where} "${b.text}" - ${b.msg}`);
  }
  for (const [k, n] of [...byRule].sort()) {
    const [level, id] = k.split(' ');
    checks.add(level, id, `${n} text(s)`);
  }
}

function repeats(items, checks) {
  const seen = new Map();
  for (const it of items.filter((x) => words(x.text).length >= 2 && !/[{}()]/.test(x.text))) {
    const k = norm(it.text);
    seen.set(k, [...(seen.get(k) ?? []), it]);
  }
  const rep = [...seen.values()].filter((v) => new Set(v.map((x) => x.src + x.where.split(/[: ]/)[0])).size >= 3);
  for (const v of rep) {
    const at = v.slice(0, 3).map((x) => x.where).join(', ');
    checks.warn('repeat', `"${v[0].text}" in ${v.length} places (${at}): one message, one place`);
  }
}

// Set-level checks over the whole first session (scripts concatenated in play order).
function lintScripts(scripts, ctx, checks, problems) {
  const add = (level, id, l, msg) => {
    checks.add(level, id, `${l?.where ?? ''}: ${msg}`);
    problems.push({ level, id, where: l?.where ?? '', text: l?.text ?? '', msg, src: 'script' });
  };
  const all = scripts.flatMap((s) => s.lines);
  if (!all.length) return null;
  const stats = lintScript(all, { glossary: ctx.glossary }, add);
  line('SCRIPT', `${stats.lines} said lines: «X, и Y» ${stats.template}, with feeling ${stats.feeling}, «!» ${stats.shout}, narrator`
    + ` ${stats.narrator}, teaching lines with a face ${stats.faced}/${stats.teaching}`);
  return stats;
}

function context(opt) {
  const teach = opt.teach ? stripDocKeys(readJson(String(opt.teach))) : null;
  const heroes = [...list(opt.hero), ...(Array.isArray(teach?.hero) ? teach.hero : [])];
  return { glossary: glossary(teach), heroes, latinOk: list(opt['latin-ok']) };
}

function collect(opt, root, items, scripts) {
  const only = list(opt.only);
  const use = (k) => !only.length || only.includes(k);
  const files = list(opt.script);
  if (files.length) fromScripts(files, items, scripts);
  if (!root || (files.length && !opt.path && !opt.project)) return;
  if (use('cutscene')) fromCutscenes(root, items, scripts);
  if (use('tutorial')) fromTutorials(root, items, scripts);
  if (use('code')) fromCode(root, items, String(opt.lang ?? 'ru'), opt.skip ? new RegExp(String(opt.skip)) : DEV);
}

export async function run(opt) {
  const root = String(opt.path ?? opt.project ?? (list(opt.script).length ? '' : process.cwd()));
  if (root && (!existsSync(root) || !statSync(root).isDirectory())) {
    line('RESULT', `FAIL no project at ${root}`);
    return EXIT.ARGS;
  }
  const items = [];
  const scripts = [];
  try { collect(opt, root, items, scripts); } catch (e) { line('RESULT', `FAIL ${e.message}`); return EXIT.ARGS; }
  const ctx = context(opt);
  const checks = new Checks();
  const bad = lintItems(items, opt, ctx);
  report(bad, checks, num(opt.limit, 40));
  repeats(items, checks);
  const problems = [...bad];
  const stats = items.some((i) => /[А-Яа-яЁё]/.test(i.text)) ? lintScripts(scripts, ctx, checks, problems) : null;
  if (!problems.length) checks.pass('copy', `${items.length} texts, no style or voice problems`);
  if (opt.json) writeJson(join(outDir(opt), 'copy.json'), { items: items.length, script: stats, problems });
  const by = ['tutorial', 'cutscene', 'code', 'script'].map((s) => `${s} ${items.filter((i) => i.src === s).length}`);
  return checks.finish(`${items.length} texts (${by.join(', ')})`);
}
