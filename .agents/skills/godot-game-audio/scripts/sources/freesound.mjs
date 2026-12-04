// Freesound APIv2 (https://freesound.org/docs/api/). Checked against the docs 2026-11-09:
//   - token auth: header "Authorization: Token <API key>" (read-only: search + previews)
//   - search: GET /apiv2/search/ (query, filter, sort, fields, page, page_size <= 150); the old
//     /apiv1/search/text is deprecated. Sound fields: license is a NAME ("Attribution",
//     "Attribution NonCommercial", "Creative Commons 0"); previews: preview-hq-ogg (~192 kbps) etc.
//   - originals: GET /apiv2/sounds/<id>/download/ needs OAuth2 ("Authorization: Bearer"); authorize at
//     /apiv2/oauth2/authorize/ with PKCE S256; Freesound can show the code on screen for apps without a
//     server; access tokens live 24 h (refresh_token flow).
//   - limits (dossier): 60 req/min, 2000/day; downloads 30/min, 500/day; HTTP 429 when throttled.
// Live search is UNTESTED without a key: request building, parsing, license filtering and 429 backoff
// are unit-tested by `audio selftest` against a saved sample response.
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { getJson, cachedJson, request, setHostSpacing, HttpError } from '../lib/http.mjs';
import { normalizeLicense } from '../lib/license.mjs';
import { getKey, setKey } from '../lib/keys.mjs';
import { cacheDir, readJson, writeJson, slugify } from '../lib/util.mjs';

export const API = 'https://freesound.org/apiv2';
export const FIELDS = 'id,name,username,license,duration,previews,tags,avg_rating,num_downloads,samplerate,channels,type,filesize,url,description';
export const LICENSE_NAMES = { 'cc0': 'Creative Commons 0', 'cc-by': 'Attribution', 'cc-by-nc': 'Attribution NonCommercial' };
export const DEFAULT_REDIRECT = 'https://freesound.org/home/app_permissions/permission_granted/';
const key = () => getKey('FREESOUND_API_KEY');
setHostSpacing('freesound.org', 1000); // 60 requests/minute

export const meta = {
  id: 'freesound', name: 'Freesound', key: 'FREESOUND_API_KEY', keyFor: 'search + HQ previews; originals need OAuth (audio freesound login)',
  note: '600k+ community sounds, CC0 / CC BY (NC filtered out). Previews are lossy Ogg ~192 kbps; originals via OAuth.',
};

export const available = () => (key() ? { ok: true, download: !!getKey('FREESOUND_OAUTH_TOKEN') || 'preview' } : { ok: false, why: 'no FREESOUND_API_KEY (free: https://freesound.org/apiv2/apply/ then audio keys set FREESOUND_API_KEY <key>)' });

// Daily quota bookkeeping (the API answers 429 anyway; this gives a clear message before that).
function quota(kind) {
  const f = join(cacheDir(), 'freesound-quota.json');
  const today = new Date().toISOString().slice(0, 10);
  const q = readJson(f, {});
  if (q.date !== today) { q.date = today; q.requests = 0; q.downloads = 0; }
  const limit = kind === 'downloads' ? 500 : 2000;
  if (q[kind] >= limit) throw new Error(`Freesound daily ${kind} limit (${limit}) reached; cached results still work, or wait until tomorrow (UTC)`);
  q[kind]++;
  writeJson(f, q);
}

// Pure: the request for a search (unit-tested). licenses: canonical ids; duration: [min, max] seconds.
export function buildSearchRequest(q, { licenses = ['cc0', 'cc-by'], duration = null, limit = 30, page = 1, token = '', sort = 'score' } = {}) {
  const names = licenses.map((l) => LICENSE_NAMES[l]).filter(Boolean);
  const filters = [];
  if (names.length === 1) filters.push(`license:"${names[0]}"`);
  else if (names.length > 1) filters.push(`license:(${names.map((n) => `"${n}"`).join(' OR ')})`);
  if (duration) filters.push(`duration:[${duration[0]} TO ${duration[1]}]`);
  const params = new URLSearchParams({ query: q, fields: FIELDS, page_size: String(Math.min(150, Math.max(1, limit))), page: String(page), sort });
  if (filters.length) params.set('filter', filters.join(' '));
  return { url: `${API}/search/?${params}`, headers: { Authorization: `Token ${token}` } };
}

// Pure: response -> candidates (unit-tested with scripts/test/freesound-search.sample.json).
export function parseSearch(json, { allow = ['cc0', 'cc-by'] } = {}) {
  const res = json.results ?? [];
  const out = [];
  let blocked = 0;
  res.forEach((s, i) => {
    const license = normalizeLicense(s.license);
    if (!allow.includes(license)) { blocked++; return; }
    out.push({
      id: `freesound:${s.id}`, source: 'freesound', sourceId: String(s.id),
      name: s.name, author: s.username ?? null,
      url: s.url ?? `https://freesound.org/people/${encodeURIComponent(s.username ?? '')}/sounds/${s.id}/`,
      license, licenseLabel: s.license ?? null,
      duration: s.duration ?? null, tags: s.tags ?? [], type: s.type ?? null,
      sampleRate: s.samplerate ?? null, channels: s.channels ?? null, filesize: s.filesize ?? null,
      rating: s.avg_rating ?? null, downloads: s.num_downloads ?? null,
      preview: s.previews?.['preview-hq-ogg'] ?? s.previews?.['preview-hq-mp3'] ?? null,
      relevance: 1 - i / Math.max(1, res.length),
    });
  });
  return { candidates: out, blocked, count: json.count ?? res.length };
}

export async function search(q, o = {}) {
  if (!key()) throw new Error('no FREESOUND_API_KEY');
  const req = buildSearchRequest(q, { licenses: o.licenses, duration: o.duration, limit: Math.min(150, (o.limit ?? 12) * 3), token: key() });
  quota('requests');
  let r;
  try {
    r = await cachedJson(req.url, 24 * 3600 * 1000, { headers: req.headers, cacheKey: 'fs' });
  } catch (e) {
    // an OR group the server does not accept: one request per license instead
    if (e instanceof HttpError && e.status === 400 && (o.licenses ?? []).length > 1) {
      const parts = [];
      for (const l of o.licenses) {
        const rq = buildSearchRequest(q, { ...o, licenses: [l], limit: Math.min(150, (o.limit ?? 12) * 2), token: key() });
        quota('requests');
        parts.push(...((await cachedJson(rq.url, 24 * 3600 * 1000, { headers: rq.headers, cacheKey: 'fs' })).data.results ?? []));
      }
      r = { data: { results: parts, count: parts.length } };
    } else throw e;
  }
  return parseSearch(r.data, { allow: o.licenses ?? ['cc0', 'cc-by'] }).candidates;
}

// Original (OAuth) when logged in and Godot can import the type; else the HQ Ogg preview.
export async function resolve(c) {
  const oauth = getKey('FREESOUND_OAUTH_TOKEN');
  const importable = ['wav', 'ogg', 'mp3'].includes(String(c.type ?? '').toLowerCase());
  if (oauth && importable) {
    quota('downloads');
    return { main: { url: `${API}/sounds/${c.sourceId}/download/`, path: `${slugify(c.name)}.${c.type.toLowerCase()}` }, headers: { Authorization: `Bearer ${oauth}` }, original: true };
  }
  if (!c.preview) throw new Error('no preview URL in the search result');
  const why = oauth ? `original is ${c.type} (Godot imports wav/ogg/mp3 only)` : 'originals need OAuth (audio freesound login)';
  return { main: { url: c.preview, path: `${slugify(c.name)}.ogg` }, headers: { Authorization: `Token ${key()}` }, original: false, note: `HQ preview, lossy Ogg ~192 kbps: ${why}` };
}

export async function check() {
  if (!key()) return { search: false, why: 'no key' };
  const req = buildSearchRequest('coin', { limit: 1, token: key() });
  const r = await getJson(req.url, { headers: req.headers, retries: 0 });
  return { search: Array.isArray(r.results), token: getKey('FREESOUND_OAUTH_TOKEN') ? 'oauth ok' : 'no oauth (previews only)' };
}

// ---------------------------------------------------------------- OAuth2 + PKCE (copy-the-code flow)
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function pkcePair() {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
export function authorizeUrl({ clientId, challenge, state, redirect = DEFAULT_REDIRECT }) {
  const p = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state });
  return `${API}/oauth2/authorize/?${p}`;
}
export async function exchangeCode({ clientId, code, verifier, redirect = DEFAULT_REDIRECT, secret }) {
  const body = new URLSearchParams({ client_id: clientId, grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
  if (secret) body.set('client_secret', secret);
  const res = await request(`${API}/oauth2/access_token/`, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, retries: 1 });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, `${API}/oauth2/access_token/`, text);
  const j = JSON.parse(text);
  const expires = new Date(Date.now() + (Number(j.expires_in ?? 86399) - 60) * 1000).toISOString();
  setKey('FREESOUND_OAUTH_TOKEN', j.access_token, { expires });
  if (j.refresh_token) setKey('FREESOUND_REFRESH_TOKEN', j.refresh_token);
  return { expires };
}
