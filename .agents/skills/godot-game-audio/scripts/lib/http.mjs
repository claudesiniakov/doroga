// HTTP with a neutral User-Agent, per-host request spacing, retries, 429 Retry-After backoff, size caps
// and a small disk cache (adapted from godot-3d-assets lib/http.mjs).
import { createWriteStream, existsSync, renameSync, rmSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { VERSION, cacheDir, sha1 } from './util.mjs';

export const UA = `godot-game-audio/${VERSION} (Antigravity skill)`;
export const MAX_DOWNLOAD = Number(process.env.AUDIO_MAX_DOWNLOAD_MB ?? 200) * (1 << 20);

export class HttpError extends Error {
  constructor(status, url, body) { super(`HTTP ${status} for ${redact(url)}${body ? `: ${String(body).slice(0, 200)}` : ''}`); this.status = status; this.url = url; }
}
export const redact = (u) => String(u).replace(/([?&](?:token|key|client_secret|code|signature)=)[^&]+/gi, '$1***');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Minimum spacing between requests to one host (ms). Freesound: 60 req/min -> 1000 ms.
const SPACING = new Map();
const LAST = new Map();
export function setHostSpacing(host, ms) { SPACING.set(host, ms); }
async function waitTurn(url) {
  const host = new URL(url).host;
  const ms = SPACING.get(host);
  if (!ms) return;
  const wait = (LAST.get(host) ?? 0) + ms - Date.now();
  LAST.set(host, Math.max(Date.now(), (LAST.get(host) ?? 0) + ms));
  if (wait > 0) await sleep(wait);
}

export const stats = { retries429: 0, waitsMs: 0 };

export async function request(url, { headers = {}, retries = 3, timeoutMs = 30000, method = 'GET', body, maxRetryAfter = 60 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await waitTurn(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { method, body, headers: { 'User-Agent': UA, ...headers }, signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after'));
        lastErr = new HttpError(res.status, url);
        if (attempt < retries) {
          if (res.status === 429) stats.retries429++;
          const ms = Number.isFinite(ra) && ra > 0 ? Math.min(ra, maxRetryAfter) * 1000 : 1000 * 2 ** attempt;
          stats.waitsMs += ms;
          await res.arrayBuffer().catch(() => {});
          await sleep(ms);
          continue;
        }
      }
      return res;
    } catch (e) {
      clearTimeout(timer);
      lastErr = e.name === 'AbortError' ? new Error(`timeout after ${timeoutMs / 1000}s: ${redact(url)}`) : e;
      if (attempt < retries) { await sleep(800 * 2 ** attempt); continue; }
    }
  }
  throw lastErr;
}

export async function getJson(url, opts = {}) {
  const res = await request(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, url, text);
  try { return JSON.parse(text); } catch { throw new Error(`not JSON from ${redact(url)}: ${text.slice(0, 120)}`); }
}

// JSON cached on disk for ttlMs (search results: saves the daily quota).
export async function cachedJson(url, ttlMs, opts = {}) {
  const file = join(cacheDir('http'), `${sha1(url + JSON.stringify(opts.cacheKey ?? ''))}.json`);
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < ttlMs) {
    try { return { data: JSON.parse(readFileSync(file, 'utf8')), cached: true }; } catch { /* refetch */ }
  }
  const data = await getJson(url, opts);
  writeFileSync(file, JSON.stringify(data));
  return { data, cached: false };
}

// Streams a file to disk with a hard size cap; returns { bytes, sha256, contentType }.
export async function download(url, dest, { headers = {}, maxBytes = MAX_DOWNLOAD, timeoutMs = 600000, retries = 2 } = {}) {
  mkdirSync(dirname(dest), { recursive: true });
  const res = await request(url, { headers, timeoutMs, retries });
  if (!res.ok) throw new HttpError(res.status, url, res.headers.get('content-type')?.includes('text') ? await res.text() : '');
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`refusing ${redact(url)}: ${declared} bytes > limit ${maxBytes} (AUDIO_MAX_DOWNLOAD_MB)`);
  const part = dest + '.part';
  const hash = createHash('sha256');
  let bytes = 0;
  const out = createWriteStream(part);
  try {
    for await (const chunk of res.body) {
      bytes += chunk.length;
      if (bytes > maxBytes) throw new Error(`download exceeded ${maxBytes} bytes, aborted: ${redact(url)}`);
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  } catch (e) {
    out.destroy();
    rmSync(part, { force: true });
    throw e;
  }
  if (existsSync(dest)) rmSync(dest, { force: true });
  renameSync(part, dest);
  return { bytes, sha256: hash.digest('hex'), contentType: res.headers.get('content-type') };
}
