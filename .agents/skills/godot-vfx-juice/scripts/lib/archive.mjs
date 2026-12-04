// Safe extraction of downloaded archives (zip/7z/tar) with the OS tar (bsdtar on Windows 10+).
// Downloads are untrusted: list first, refuse absolute paths and "..", extract into an empty folder,
// then walk the result: drop links and anything outside the allow-list, cap total size.
import { spawnSync } from 'node:child_process';
import { readdirSync, lstatSync, rmSync, mkdirSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, sep, extname } from 'node:path';

// Git Bash puts GNU tar first on PATH, and GNU tar cannot read zip. Use bsdtar explicitly.
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar';

// What a 3D asset may legitimately contain. Everything else (scripts, executables, .blend with
// embedded Python, project files) is deleted after extraction.
export const ALLOWED = new Set(['.glb', '.gltf', '.bin', '.png', '.jpg', '.jpeg', '.webp', '.ktx2', '.tga', '.bmp',
  '.fbx', '.obj', '.mtl', '.txt', '.md', '.pdf', '.html', '.url']);
export const MODEL_EXT = ['.glb', '.gltf', '.fbx', '.obj'];
const MAX_ENTRIES = 20000;

export function listArchive(file) {
  const r = spawnSync(TAR, ['-tf', file], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120000 });
  if (r.status !== 0) throw new Error(`cannot read archive ${file}: ${(r.stderr || '').trim().slice(0, 200)}`);
  return r.stdout.split(/\r?\n/).filter(Boolean);
}

export function checkEntries(entries) {
  if (entries.length > MAX_ENTRIES) throw new Error(`archive has ${entries.length} entries (> ${MAX_ENTRIES})`);
  for (const e of entries) {
    const n = e.replace(/\\/g, '/');
    if (/^([a-zA-Z]:|\/)/.test(n)) throw new Error(`archive entry with absolute path refused: ${e}`);
    if (n.split('/').includes('..')) throw new Error(`archive entry escaping the folder refused: ${e}`);
  }
}

export function extractArchive(file, dest, { maxTotal = 1 << 30 } = {}) {
  const entries = listArchive(file);
  checkEntries(entries);
  mkdirSync(dest, { recursive: true });
  if (readdirSync(dest).length) throw new Error(`extraction target is not empty: ${dest}`);
  const r = spawnSync(TAR, ['-xf', file, '-C', dest], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 600000 });
  if (r.status !== 0) throw new Error(`extract failed: ${(r.stderr || '').trim().slice(0, 300)}`);
  return sanitizeTree(dest, { maxTotal });
}

// Walks a folder: removes symlinks/junctions, files with non-allowed extensions, anything whose real
// path is outside root. Returns { files: [relative paths], removed: [...], bytes }.
export function sanitizeTree(root, { maxTotal = 1 << 30 } = {}) {
  const rootReal = realpathSync(root);
  const files = [];
  const removed = [];
  let bytes = 0;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = lstatSync(p);
      const rel = p.slice(root.length + 1).replace(/\\/g, '/');
      if (st.isSymbolicLink()) { rmSync(p, { force: true, recursive: true }); removed.push(`${rel} (link)`); continue; }
      const real = realpathSync(p);
      if (!(real + sep).startsWith(rootReal + sep) && real !== rootReal) { rmSync(p, { force: true, recursive: true }); removed.push(`${rel} (outside)`); continue; }
      if (st.isDirectory()) {
        if (name === '__MACOSX') { rmSync(p, { recursive: true, force: true }); continue; }
        walk(p);
        continue;
      }
      const ext = extname(name).toLowerCase();
      if (!ALLOWED.has(ext) || name.startsWith('._')) { rmSync(p, { force: true }); removed.push(rel); continue; }
      bytes += st.size;
      if (bytes > maxTotal) throw new Error(`extracted content exceeds ${maxTotal} bytes`);
      files.push(rel);
    }
  };
  walk(root);
  return { files, removed, bytes };
}

// Relative path from an API (e.g. Poly Haven "textures/x.jpg") must stay inside the item folder.
export function safeJoin(root, rel) {
  const n = String(rel).replace(/\\/g, '/');
  if (/^([a-zA-Z]:|\/)/.test(n) || n.split('/').includes('..')) throw new Error(`unsafe path from source: ${rel}`);
  const p = resolve(root, n);
  if (!(p + sep).startsWith(resolve(root) + sep)) throw new Error(`unsafe path from source: ${rel}`);
  if (!ALLOWED.has(extname(p).toLowerCase())) throw new Error(`file type not allowed: ${rel}`);
  return p;
}

export function findModels(root, files) {
  return files.filter((f) => MODEL_EXT.includes(extname(f).toLowerCase()));
}

export const isArchive = (name) => /\.(zip|7z|tar|tgz|tar\.gz|rar)$/i.test(name);
export { existsSync };
