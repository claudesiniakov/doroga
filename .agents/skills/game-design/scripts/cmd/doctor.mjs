// doctor: what this machine/project offers the skill - Node, a browser for charts, design docs, data snapshots.
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findBrowser, renderCharts } from '../lib/chart.mjs';
import { listMarkdown, readText, headings } from '../lib/md.mjs';
import { SKILL_DIR, VERSION, line, readJson, outDir, Checks } from '../lib/util.mjs';

export async function run(opt) {
  const checks = new Checks();
  line('SKILL', `game-design ${VERSION} at ${SKILL_DIR}`);
  const major = Number(process.versions.node.split('.')[0]);
  (major >= 18 ? checks.pass.bind(checks) : checks.fail.bind(checks))('node', `Node ${process.versions.node}${major < 18 ? ' (need 18+)' : ''}`);
  const browser = findBrowser(opt.browser);
  if (!browser) checks.warn('browser', 'no Edge/Chrome: charts are written as HTML only (pass --browser <exe>)');
  else {
    const r = renderCharts([{ title: 'doctor', series: [{ name: 'y=x²', points: [[0, 0], [1, 1], [2, 4], [3, 9]] }] }], join(outDir(opt, 'doctor'), 'doctor.png'), { browser });
    (r.ok ? checks.pass.bind(checks) : checks.warn.bind(checks))('charts', r.ok ? `charts render via ${browser}` : `browser found but no PNG (${r.why})`);
  }
  const root = resolve(opt.project && opt.project !== true ? opt.project : process.cwd());
  const kind = existsSync(join(root, 'project.godot')) ? 'Godot' : existsSync(join(root, 'package.json')) ? 'web/Node' : readdirSync(root).some((f) => f.endsWith('.uproject')) ? 'Unreal' : existsSync(join(root, 'ProjectSettings')) ? 'Unity' : 'unknown';
  line('PROJECT', `${root} (${kind})`);
  for (const d of ['docs', 'design', 'docs/design']) {
    const p = join(root, d);
    if (!existsSync(p)) continue;
    const md = listMarkdown(p, { maxDepth: 2 });
    const main = md.find((f) => /gdd|one[-_]?pager|pitch|design\.md/i.test(f)) ?? md.find((f) => headings(readText(f)).some((h) => /столп|pillar/i.test(h.text)));
    line('DOCS', `${d}/: ${md.length} Markdown file(s)${main ? `; main design doc ${main}` : ''}`);
  }
  if (existsSync(join(root, 'AGENTS.md'))) {
    const c = readText(join(root, 'AGENTS.md'));
    const rules = c.split(/\r?\n/).filter((l) => /баланс|balance|числ|number|утвержд|approv|дизайн|design/i.test(l)).slice(0, 6);
    for (const r of rules) line('PROJECT-RULE', r.trim().slice(0, 160));
  }
  for (const f of ['cases.json', 'patterns.json', 'market.json']) {
    const j = readJson(join(SKILL_DIR, 'data', f), null);
    if (!j) { checks.fail('data', `data/${f} missing`); continue; }
    const n = (j.cases ?? j.patterns ?? j.genres ?? []).length;
    line('DATA', `${f}: ${n} entries, snapshot ${j.snapshot ?? '?'} (verify freshness before quoting market numbers)`);
  }
  const presets = existsSync(join(SKILL_DIR, 'presets', 'genres')) ? readdirSync(join(SKILL_DIR, 'presets', 'genres')).filter((f) => f.endsWith('.json')) : [];
  line('PRESETS', `${presets.length} genre presets: ${presets.map((f) => f.replace('.json', '')).join(', ')}`);
  return checks.finish(`game-design ${VERSION}`);
}
