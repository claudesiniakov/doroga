// init.mjs - scaffolds docs/writing/voice-bible.md and glossary.md without overwriting.
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Checks, ensureDir, EXIT, line, posix } from '../lib/util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATES = resolve(HERE, '..', '..', 'templates');

export async function run(opt) {
  const root = String(opt.project ?? opt.path ?? process.cwd());
  const lang = String(opt.lang ?? 'ru').toLowerCase() === 'en' ? 'en' : 'ru';
  const outDir = join(root, String(opt.dir ?? 'docs/writing'));
  ensureDir(outDir);

  const checks = new Checks();
  const files = [
    { src: `voice-bible.${lang}.md`, dst: 'voice-bible.md' },
    { src: `glossary.${lang}.md`, dst: 'glossary.md' },
  ];

  for (const f of files) {
    const src = join(TEMPLATES, f.src);
    const dst = join(outDir, f.dst);
    if (!existsSync(src)) {
      line('RESULT', `FAIL template missing: ${src}`);
      return EXIT.ARGS;
    }
    if (existsSync(dst) && !opt.force) {
      checks.warn('exists', `kept existing ${posix(dst)} (pass --force to overwrite)`);
    } else {
      copyFileSync(src, dst);
      checks.pass('created', posix(dst));
    }
  }

  return checks.finish(`init (${lang})`);
}
