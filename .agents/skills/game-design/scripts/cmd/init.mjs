// init: lays out design-doc templates without overwriting anything. Adapts to an existing layout: if the
// project already has a main design doc (gdd.md, one-pager, a doc with Pillars), only missing pieces are added
// next to it. Language: --lang ru|en, else detected from the project's docs / AGENTS.md.
import { existsSync, readdirSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { listMarkdown, readText, headings } from '../lib/md.mjs';
import { SKILL_DIR, line, Checks } from '../lib/util.mjs';

export function detectLang(root) {
  let text = '';
  for (const f of ['AGENTS.md', 'README.md']) if (existsSync(join(root, f))) text += readFileSync(join(root, f), 'utf8').slice(0, 4000);
  for (const d of ['docs', 'design']) if (existsSync(join(root, d))) for (const f of listMarkdown(join(root, d), { maxDepth: 1 }).slice(0, 5)) text += readText(f).slice(0, 2000);
  const cyr = (text.match(/[а-яё]/gi) ?? []).length, lat = (text.match(/[a-z]/gi) ?? []).length;
  return cyr > lat * 0.4 ? 'ru' : 'en';
}

function findMain(root) {
  for (const d of ['docs', 'design', 'docs/design', '.']) {
    const p = join(root, d);
    if (!existsSync(p)) continue;
    const md = listMarkdown(p, { maxDepth: d === '.' ? 0 : 2 });
    const main = md.find((f) => /(^|[\\/])(gdd|one[-_]?pager|pitch|game[-_]?design)\.md$/i.test(f)) ?? md.find((f) => headings(readText(f)).some((h) => /столп|pillar/i.test(h.text)));
    if (main) return main;
  }
  return null;
}

export async function run(opt) {
  const root = resolve(opt.project && opt.project !== true ? opt.project : process.cwd());
  const lang = opt.lang === 'ru' || opt.lang === 'en' ? opt.lang : detectLang(root);
  const layout = opt.layout === 'one-page' ? 'one-page' : 'full';
  const checks = new Checks();
  const tdir = join(SKILL_DIR, 'templates');
  const main = opt.dir ? null : findMain(root);
  let dir;
  const plan = [];
  if (main) {
    dir = dirname(main);
    line('EXISTING', `main design doc ${relative(root, main)} — keeping its layout; adding only missing pieces next to it`);
    const sysDir = ['game', 'systems', 'mechanics'].map((d) => join(dir, d)).find(existsSync) ?? join(dir, 'systems');
    plan.push([join(tdir, 'docs', lang, 'system-spec.md'), join(sysDir, '_template.md')]);
    const hasDecisions = listMarkdown(dir, { maxDepth: 2 }).some((f) => /decision|решени/i.test(f));
    if (!hasDecisions) plan.push([join(tdir, 'docs', lang, 'decisions.md'), join(dir, 'decisions.md')]);
  } else {
    dir = resolve(root, opt.dir && opt.dir !== true ? opt.dir : 'docs/design');
    plan.push([join(tdir, 'docs', lang, 'one-pager.md'), join(dir, 'one-pager.md')]);
    plan.push([join(tdir, 'docs', lang, 'decisions.md'), join(dir, 'decisions.md')]);
    if (layout === 'full') plan.push([join(tdir, 'docs', lang, 'system-spec.md'), join(dir, 'systems', '_template.md')]);
  }
  if (layout === 'full') {
    plan.push([join(tdir, 'docs', lang, 'playtest-plan.md'), join(dir, 'playtest', 'plan.md')]);
    for (const f of readdirSync(join(tdir, 'models'))) plan.push([join(tdir, 'models', f), join(dir, 'models', f.replace('.example', ''))]);
  }
  for (const [src, dst] of plan) {
    if (existsSync(dst) && !opt.force) { line('KEEP', `${relative(root, dst)} (exists)`); continue; }
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    line('WROTE', relative(root, dst));
  }
  if (opt.genre) line('NEXT', `design comps --genre ${opt.genre} · design market --genre ${opt.genre} · presets/genres/ in the skill for loop lengths and targets`);
  line('NEXT', main ? 'copy systems/_template.md per new system; models/*.json feed design sim/curve/pacing; then `design lint`' : 'fill the one-pager (pitch, pillars, loops, comps with numbers), then `design lint`');
  checks.pass('init', `${lang} templates in ${relative(root, dir) || '.'}`);
  return checks.finish(layout);
}
