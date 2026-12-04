// Safe extraction of user-supplied archives (zip/7z/tar) with the OS tar (bsdtar on Windows 10+).
// Downloads are untrusted: list first, refuse absolute paths and "..", extract into an empty folder,
// then walk the result: drop links and anything outside the allow-list, cap total size.
// (Copied from godot-3d-assets lib/archive.mjs; the allow-list is audio.)
import { spawnSync } from 'node:child_process';
import { readdirSync, lstatSync, rmSync, mkdirSync, realpathSync } from 'node:fs';
import { join, sep, extname } from 'node:path';

// Git Bash puts GNU tar first on PATH, and GNU tar cannot read zip. Use bsdtar explicitly.
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar';

// What an audio pack may legitimately contain. Everything else (scripts, executables, project files)
// is deleted after extraction. FLAC/AIFF are kept so the owner can convert them, but Godot imports
// only WAV, Ogg Vorbis and MP3.
export const ALLOWED = new Set(['.wav', '.ogg', '.mp3', '.flac', '.aif', '.aiff', '.txt', '.md', '.pdf', '.html', '.url', '.rtf', '.csv', '.json', '.png', '.jpg']);
export const AUDIO_EXT = ['.wav', '.ogg', '.mp3'];
const MAX_ENTRIES = 50000;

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

export function extractArchive(file, dest, { maxTotal = 4 * 1024 ** 3 } = {}) {
  const entries = listArchive(file);
  checkEntries(entries);
  mkdirSync(dest, { recursive: true });
  if (readdirSync(dest).length) throw new Error(`extraction target is not empty: ${dest}`);
  const r = spawnSync(TAR, ['-xf', file, '-C', dest], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  if (r.status !== 0) throw new Error(`extract failed: ${(r.stderr || '').trim().slice(0, 300)}`);
  return sanitizeTree(dest, { maxTotal });
}

export function makeZip(zipFile, dir, entries) {
  const r = spawnSync(TAR, ['-a', '-cf', zipFile, '-C', dir, ...entries], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error(`zip failed: ${(r.stderr || '').trim().slice(0, 300)}`);
  return zipFile;
}

// Removes symlinks/junctions, files with non-allowed extensions, anything whose real path is outside
// root. Returns { files: [relative paths], removed: [...], bytes }.
export function sanitizeTree(root, { maxTotal = 4 * 1024 ** 3 } = {}) {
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

export const isArchive = (name) => /\.(zip|7z|tar|tgz|tar\.gz)$/i.test(name);
export const isAudio = (name) => AUDIO_EXT.includes(extname(name).toLowerCase());
