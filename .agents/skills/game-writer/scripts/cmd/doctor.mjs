// doctor.mjs - surveys a game project for player-facing text sources and writing docs.
import { readdirSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { Checks, EXIT, line, posix } from '../lib/util.mjs';

const SKIP_DIRS = new Set(['.git', '.godot', 'addons', 'node_modules', 'bin', 'obj', 'dist', 'build', '.agents', '.gemini', 'tests', 'Tests']);

function walk(dir, counts) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !/\.Tests$/i.test(e.name)) walk(p, counts);
    } else {
      const n = e.name.toLowerCase();
      if (n.endsWith('.tutorial.json')) counts.tutorial++;
      else if (n.endsWith('.cutscene.json')) counts.cutscene++;
      else {
        const ext = extname(n);
        if (ext === '.cs') counts.cs++;
        else if (ext === '.gd') counts.gd++;
        else if (ext === '.tscn') counts.tscn++;
        else if (ext === '.csv') counts.csv++;
        else if (ext === '.po') counts.po++;
        else if (ext === '.json') counts.json++;
      }
    }
  }
}

export async function run(opt) {
  const root = String(opt.project ?? opt.path ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    line('RESULT', `FAIL project directory not found: ${root}`);
    return EXIT.ARGS;
  }

  const counts = { cs: 0, gd: 0, tscn: 0, tutorial: 0, cutscene: 0, csv: 0, po: 0, json: 0 };
  walk(root, counts);

  const checks = new Checks();
  line('INFO', `project=${posix(root)} node=${process.version}`);
  line('INFO', `sources: cs=${counts.cs} gd=${counts.gd} tscn=${counts.tscn} tutorial=${counts.tutorial} cutscene=${counts.cutscene} csv=${counts.csv} po=${counts.po} json=${counts.json}`);

  const totalSources = Object.values(counts).reduce((a, b) => a + b, 0);
  if (totalSources > 0) checks.pass('sources', `${totalSources} candidate file(s) found`);
  else checks.warn('sources', 'no standard code/scene/l10n files found (use --file or screenshot audit)');

  const biblePath = join(root, 'docs', 'writing', 'voice-bible.md');
  const glossaryPath = join(root, 'docs', 'writing', 'glossary.md');
  if (existsSync(biblePath)) checks.pass('voice_bible', posix(biblePath));
  else checks.warn('voice_bible', 'missing docs/writing/voice-bible.md (run `writer init` to scaffold)');

  if (existsSync(glossaryPath)) checks.pass('glossary', posix(glossaryPath));
  else checks.warn('glossary', 'missing docs/writing/glossary.md (run `writer init` to scaffold)');

  const rulesDoc = ['GEMINI.md', 'AGENTS.md'].find((f) => existsSync(join(root, f)));
  if (rulesDoc) checks.pass('project_rules', rulesDoc);

  return checks.finish(`doctor ${posix(root)}`);
}
