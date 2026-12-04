// inspect: descriptors + gates + a contact sheet for any sound: search numbers, ids, local files
// (.wav/.ogg/.mp3) or res:// files of the project.
//   audio inspect <n|id|file|res://...>... [--category sfx|ui|voice|music|ambience|stinger] [--loop] [--json]
// Works without a project for plain files (default profile).
import { basename, extname } from 'node:path';
import { EXIT, die, say } from '../lib/util.mjs';
import { findProject, loadProfile, resToAbs, isLoopCategory } from '../lib/project.mjs';
import { resolveRef, itemFile } from '../lib/items.mjs';
import { review } from '../lib/review.mjs';
import { loadManifest } from '../lib/manifest.mjs';
import { fetchOne } from './fetch.mjs';

const guessCategory = (p) => (/\/music\//.test(p) ? 'music' : /\/(ambience|amb)\//.test(p) ? 'ambience' : /\/ui\//.test(p) ? 'ui' : /\/voice\//.test(p) ? 'voice' : 'sfx');

export async function run(opt) {
  if (!opt._.length) die(EXIT.ARGS, 'usage: audio inspect <n|id|file|res://...>... [--category c] [--loop]');
  const root = findProject(opt.project ?? process.cwd());
  const { profile } = loadProfile(root, opt.profile);
  const manifest = root ? loadManifest(root, profile) : { assets: [] };
  const entries = [];
  let n = 0;
  for (const ref of opt._) {
    const r = resolveRef(root, ref);
    n++;
    if (r.kind === 'file' || r.kind === 'res' || r.kind === 'ref') {
      const file = r.kind === 'res' ? resToAbs(root, r.res) : r.file;
      const a = r.kind === 'res' ? manifest.assets.find((x) => x.res === r.res) : null;
      const category = opt.category ?? a?.category ?? (r.kind === 'ref' ? (r.role === 'music' || r.role === 'ambience' || r.role === 'voice' || r.role === 'tick' ? r.role : r.role?.startsWith('ui') ? 'ui' : 'sfx') : guessCategory(r.res ?? file));
      entries.push({ n, file, name: r.kind === 'ref' ? r.id : (r.res ?? basename(file)), category, loop: opt.loop ? true : isLoopCategory(category), license: r.kind === 'ref' ? undefined : a?.license, source: r.kind === 'ref' ? 'ref' : undefined });
      continue;
    }
    let item = r.item;
    if (!item) {
      if (!root) die(EXIT.ARGS, 'search candidates need a project (--project)');
      item = await fetchOne({ root }, profile, ref, opt);
    }
    const category = opt.category ?? item.category ?? 'sfx';
    entries.push({ n: r.candidate?.n ?? n, file: itemFile(item), name: item.candidate.name, category, loop: opt.loop ? true : item.loop ?? isLoopCategory(category), license: item.candidate.license, source: item.candidate.source, item });
  }
  const res = await review(root, profile, entries, { title: `inspect · ${profile.platform} · ${entries.length} sound(s)`, verbose: true, browser: opt.browser });
  if (opt.json) say(JSON.stringify(res.results.map((r) => ({ name: r.name, verdict: r.verdict, desc: r.desc, checks: r.checks })), null, 2));
  const bad = res.results.filter((r) => r.verdict === 'FAIL').length;
  const warn = res.results.filter((r) => r.verdict === 'WARN').length;
  say(`AUDIO RESULT ${bad ? 'FAIL' : warn ? 'WARN' : 'PASS'} inspect ${entries.length} sound(s)${bad ? `, ${bad} failing a gate` : ''}`);
  return bad ? EXIT.CHECKS : EXIT.OK;
}
export { extname };
