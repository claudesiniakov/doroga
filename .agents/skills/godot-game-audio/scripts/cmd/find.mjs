// find: every available source in parallel -> license filter -> ranking -> top N fetched (synth rendered,
// pack files copied, Freesound HQ previews downloaded) -> descriptors, gates, numbered contact sheet.
//   audio find "<what>" [--category sfx] [--sources synth,pack,freesound] [--license cc0,cc-by]
//              [--duration 0.1-2] [--limit 9] [--packs id,id] [--no-fetch]
// Query in English nouns + material/action ("sword hit metal", "footstep gravel", "ui click soft").
import { EXIT, die, say, warn, list, num, timestamp } from '../lib/util.mjs';
import { requireProject, loadProfile } from '../lib/project.mjs';
import { checkPolicy } from '../lib/license.mjs';
import { saveLastSearch, itemFile, resolveRef } from '../lib/items.mjs';
import { SOURCES } from '../sources/index.mjs';
import { fetchOne } from './fetch.mjs';
import { review } from '../lib/review.mjs';

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(`${what} timed out after ${ms / 1000}s`)), ms))]);

export async function run(opt) {
  const query = opt._.join(' ').trim();
  if (!query) die(EXIT.ARGS, 'usage: audio find "<what>" [--category sfx] [--sources a,b] [--license cc0,cc-by] [--duration 0.1-2] [--limit 9]');
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const licenses = list(opt.license).length ? list(opt.license) : (profile.license?.allow ?? ['cc0', 'cc-by']);
  const category = opt.category ?? 'sfx';
  const limit = num(opt.limit, 9);
  const isRealistic = String(profile.style?.realism ?? '').toLowerCase() === 'realistic'
    || (!profile.style?.realism && (profile.style?.keywords ?? []).some((k) => /^realistic$|^photoreal|^sim$/i.test(String(k).trim())));
  // Real studio foley recordings (e.g. Adobe Transportation / Crashes) are often 10-120s long and meant
  // to be sliced/looped via `audio craft --start --end --loop-xfade`; never silently drop them in realistic mode.
  const duration = opt.duration
    ? String(opt.duration).split('-').map(Number)
    : (['ui', 'tick'].includes(category) ? [0.05, 6] : (category === 'sfx' ? [0.05, isRealistic ? 180 : 20] : null));
  const wanted = list(opt.sources);
  const excluded = new Set(profile.sources?.exclude ?? []);
  // Genre Realism Guard: in "realistic" games, never suggest bare synth oscillators for SFX/ambience unless explicitly requested
  if (isRealistic && !wanted.length && ['sfx', 'ambience', 'voice'].includes(category)) {
    excluded.add('synth');
    say('AUDIO REALISM profile.style.realism=realistic -> excluding procedural synth for real foley/SFX (pass --sources synth only for HUD/telemetry)');
  }
  const active = Object.entries(SOURCES).filter(([id, s]) => {
    if (wanted.length && !wanted.includes(id)) return false;
    if (excluded.has(id)) return false;
    const a = s.available();
    if (!a.ok) { say(`AUDIO NOTE source ${id} off: ${a.why}`); return false; }
    return true;
  });
  if (!active.length) die(EXIT.SETUP, 'no source available (audio doctor)');
  let likeDesc = null;
  if (opt.like) {
    const lr = resolveRef(info.root, opt.like);
    likeDesc = lr.desc ?? lr.item?.desc ?? null;
    if (likeDesc) say(`AUDIO LIKE matching acoustic envelope of ${opt.like} (${likeDesc.duration ?? '?'}s, ${likeDesc.centroidHz ?? Math.round(likeDesc.centroid ?? 0)}Hz)`);
  }
  const sOpts = {
    licenses, duration, limit, packs: list(opt.packs), variations: 2,
    brightness: opt.brightness, tail: opt.tail, attack: opt.attack, likeDesc,
  };
  const results = await Promise.allSettled(active.map(([id, s]) => withTimeout(s.search(query, sOpts), 30000, id)));
  let all = [];
  const perSource = {};
  results.forEach((r, i) => {
    const id = active[i][0];
    if (r.status === 'rejected') { warn(`${id} search failed: ${r.reason?.message ?? r.reason}`); perSource[id] = 'error'; return; }
    perSource[id] = r.value.length;
    all.push(...r.value);
  });
  let blocked = 0;
  all = all.filter((c) => { if (checkPolicy(c.license, [...licenses, 'own']).ok) return true; blocked++; return false; });
  const prefer = new Set(profile.sources?.prefer ?? []);
  for (const c of all) {
    let s = Math.min(1, c.relevance ?? 0.5);
    if (prefer.has(c.source)) s += 0.15;
    if (duration && c.duration != null && c.duration >= duration[0] && c.duration <= duration[1]) s += 0.1;
    if (c.rating) s += 0.05 * Math.min(1, c.rating / 5);
    if (c.downloads) s += 0.05 * Math.min(1, Math.log10(1 + c.downloads) / 4);
    c.score = Math.round(s * 100) / 100;
  }
  all.sort((a, b) => b.score - a.score);
  // variety: one source may fill at most 2/3 of the sheet when others have results
  const cap = Math.max(3, Math.ceil(limit * 0.67));
  const count = {};
  const picked = [];
  for (const c of all) { if (picked.length >= limit) break; if ((count[c.source] = (count[c.source] ?? 0) + 1) <= cap) picked.push(c); }
  for (const c of all) { if (picked.length >= limit) break; if (!picked.includes(c)) picked.push(c); }
  picked.forEach((c, i) => { c.n = i + 1; c.category = c.category ?? category; });
  saveLastSearch(info.root, { query, ts: new Date().toISOString(), category, licenses, sources: perSource, blocked, candidates: picked });
  say(`AUDIO find "${query}" sources ${Object.entries(perSource).map(([k, v]) => `${k}=${v}`).join(' ')} · license-filtered ${blocked}`);
  for (const c of picked) say(`AUDIO #${String(c.n).padEnd(2)} ${c.id.padEnd(40)} ${String(c.license).padEnd(12)} ${c.duration != null ? c.duration.toFixed(2) + ' s' : ''} "${c.name}"${c.author ? ` by ${c.author}` : ''}`);
  if (!picked.length) { say('AUDIO nothing found: synonyms, a more generic noun, --sources one by one, audio synth <preset> for retro SFX'); say('AUDIO RESULT FAIL find 0 candidates'); return EXIT.CHECKS; }
  if (opt['no-fetch']) { say(`AUDIO RESULT PASS find ${picked.length} candidate(s) (not fetched)`); return EXIT.OK; }
  const items = [];
  for (const c of picked) {
    try { items.push({ c, it: await fetchOne(info, profile, c.id, opt) }); } catch (e) { say(`AUDIO FAIL #${c.n} ${c.id}: ${e.message}`); }
  }
  const r = await review(info.root, profile, items.map(({ c, it }) => ({ n: c.n, file: itemFile(it), name: c.name, category: c.category, loop: it.loop, license: c.license, source: c.source, item: it })),
    { title: `"${query}" · ${category} · ${profile.platform} · licenses ${licenses.join('/')} · ${timestamp()}`, verbose: !!opt.verbose, browser: opt.browser, reel: !opt['no-reel'] });
  say('AUDIO next: LISTEN to AUDIO REEL via read_file + inspect AUDIO SHEET; A/B vs ref with audio listen ab --ref ref:... #1 #2; or craft/import.');
  if (picked.some((c) => c.duration != null && c.duration > 6)) {
    say('AUDIO TIP long studio recording(s) (>6s) found: slice the cleanest segment with `audio craft <id> --start <s> --end <e> [--loop-xfade 350] --name <slug>`');
  }
  const nf = r.results.filter((x) => x.verdict === 'FAIL').length, nw = r.results.filter((x) => x.verdict === 'WARN').length;
  say(`AUDIO RESULT ${nf || nw ? 'WARN' : 'PASS'} find ${picked.length} candidate(s), ${nf} failing a gate, ${nw} with warnings`);
  return EXIT.OK;
}
