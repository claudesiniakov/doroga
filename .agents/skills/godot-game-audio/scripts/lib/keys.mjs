// API keys: environment variable first, then the user's own keys file
// (%LOCALAPPDATA%\godot-game-audio\keys.json). Never stored in the skill or in a project (both get
// copied and committed). Set with: audio keys set FREESOUND_API_KEY <value>
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cacheDir, defaultUserCacheDir, readJson, writeJson } from './util.mjs';

export const KEY_NAMES = ['FREESOUND_API_KEY', 'FREESOUND_CLIENT_ID', 'FREESOUND_OAUTH_TOKEN', 'FREESOUND_REFRESH_TOKEN'];
const file = () => join(cacheDir(), 'keys.json');
function readMergedKeys() {
  const primary = file();
  const fallback = defaultUserCacheDir('keys.json');
  const base = (resolve(fallback) !== resolve(primary) && existsSync(fallback)) ? readJson(fallback, {}) : {};
  const cur = readJson(primary, {});
  return { ...base, ...cur };
}

export function getKey(name, ...aliases) {
  for (const n of [name, ...aliases]) if (process.env[n]) return process.env[n];
  const k = readMergedKeys();
  for (const n of [name, ...aliases]) {
    const v = k[n];
    if (v && typeof v === 'object') { if (!v.expires || Date.parse(v.expires) > Date.now()) return String(v.value); continue; }
    if (v) return String(v);
  }
  return '';
}

export function keySource(name) {
  if (process.env[name]) return 'env';
  if (readJson(file(), {})[name]) return 'keys.json';
  const fallback = defaultUserCacheDir('keys.json');
  if (resolve(fallback) !== resolve(file()) && existsSync(fallback) && readJson(fallback, {})[name]) return 'user keys.json';
  return null;
}

export function keyExpiry(name) {
  const v = readMergedKeys()[name];
  return v && typeof v === 'object' ? v.expires ?? null : null;
}

export function setKey(name, value, { expires } = {}) {
  const k = readJson(file(), {});
  if (value) k[name] = expires ? { value, expires } : value; else delete k[name];
  writeJson(file(), k);
  return file();
}

export const mask = (v) => (v ? (v.length > 10 ? `${v.slice(0, 4)}…${v.slice(-4)}` : '****') : '');
