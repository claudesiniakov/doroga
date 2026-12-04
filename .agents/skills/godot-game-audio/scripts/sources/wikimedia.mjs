// Wikimedia Commons audio source (official MediaWiki API, zero API key required).
// Strictly filters for commercially unrestricted licenses (CC0, Public Domain, CC BY).
// Rejects CC BY-SA, CC BY-NC, GPL, and unknown licenses unless explicitly permitted in profile.
import { cachedJson, setHostSpacing } from '../lib/http.mjs';
import { normalizeLicense } from '../lib/license.mjs';
import { slugify } from '../lib/util.mjs';

export const API = 'https://commons.wikimedia.org/w/api.php';
const HEADERS = { 'User-Agent': 'godot-game-audio/1.0 (Godot 4 audio skill; commercial-safe CC0/CC-BY search)' };
setHostSpacing('commons.wikimedia.org', 1100);

export const meta = {
  id: 'wikimedia', name: 'Wikimedia Commons', key: null, offline: false,
  note: 'Free public API (no key needed) for CC0, Public Domain, and CC BY real-world audio & foley (NC and SA filtered out).',
};

export const available = () => ({ ok: true });

export function normalizeWikimediaLicense(shortName = '', url = '') {
  const s = `${shortName} ${url}`.toLowerCase();
  if (/cc0|public domain|^pd\b|pd-/.test(s)) return 'cc0';
  if (/noncommercial|nc/.test(s)) return 'cc-by-nc';
  if (/sa\b|share-alike|gpl|gfdl/.test(s)) return 'cc-by-sa';
  if (/cc[\s-]*by/.test(s)) return 'cc-by';
  return normalizeLicense(shortName || url);
}

const stripHtml = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

export function parseWikimediaResponse(json, { allow = ['cc0', 'cc-by'], duration = null } = {}) {
  const pages = Object.values(json?.query?.pages ?? {});
  const out = [];
  let blocked = 0;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const ii = p?.imageinfo?.[0];
    if (!ii || !ii.url) continue;
    const ext = (ii.url.split('.').pop() ?? '').toLowerCase().split('?')[0];
    if (!['wav', 'ogg', 'oga', 'mp3'].includes(ext)) continue;
    const em = ii.extmetadata ?? {};
    const licShort = stripHtml(em.LicenseShortName?.value ?? '');
    const licUrl = stripHtml(em.LicenseUrl?.value ?? '');
    const license = normalizeWikimediaLicense(licShort, licUrl);
    if (!allow.includes(license)) { blocked++; continue; }
    const dur = ii.duration != null ? Number(ii.duration) : null;
    if (duration && dur != null && (dur < duration[0] || dur > duration[1])) continue;
    const title = String(p.title ?? '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const author = stripHtml(em.Artist?.value ?? ii.user ?? 'Wikimedia contributor').slice(0, 80);
    out.push({
      id: `wikimedia:${p.pageid}`,
      source: 'wikimedia',
      sourceId: String(p.pageid),
      name: title,
      author,
      url: ii.descriptionurl ?? `https://commons.wikimedia.org/?curid=${p.pageid}`,
      downloadUrl: ii.url,
      ext: ext === 'oga' ? 'ogg' : ext,
      license,
      licenseLabel: licShort || license,
      duration: dur,
      tags: [],
      relevance: Math.max(0.2, 0.85 - i * 0.03),
    });
  }
  return { candidates: out, blocked };
}

export async function search(q, o = {}) {
  const limit = Math.min(30, Math.max(8, (o.limit ?? 9) * 3));
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} filetype:audio`,
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata|user|duration',
    format: 'json',
  });
  const url = `${API}?${params}`;
  const r = await cachedJson(url, 24 * 3600 * 1000, { headers: HEADERS, cacheKey: 'wm' });
  return parseWikimediaResponse(r.data, { allow: o.licenses ?? ['cc0', 'cc-by'], duration: o.duration }).candidates;
}

export async function resolve(c) {
  if (!c.downloadUrl) throw new Error(`missing downloadUrl for ${c.id}`);
  return {
    main: { url: c.downloadUrl, path: `${slugify(c.name)}.${c.ext ?? 'ogg'}` },
    headers: HEADERS,
    original: true,
  };
}

export async function check() {
  return { search: true, note: 'public API, no key required' };
}
