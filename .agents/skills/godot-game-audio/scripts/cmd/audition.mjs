// audition: an HTML page with numbered players for the OWNER (the agent uses numeric meters; taste is theirs).
//   audio audition [<n|id|file|res://>...] [--open] [--title "..."]      default: every candidate of the last search
// Same numbers and cards as the contact sheet; level-matched playback; keys 1-9 play, Space stops.
import { join, basename } from 'node:path';
import { spawn } from 'node:child_process';
import { EXIT, die, say, timestamp, cacheDir, fmtDb } from '../lib/util.mjs';
import { findProject, loadProfile, resToAbs, workDir, targetFor, isLoopCategory } from '../lib/project.mjs';
import { resolveRef, itemFile, loadLastSearch } from '../lib/items.mjs';
import { analyze } from '../lib/analysis.mjs';
import { levelFor } from '../lib/loudness.mjs';
import { makeAudition } from '../sheet/audition.mjs';
import { fetchOne } from './fetch.mjs';

export async function run(opt) {
  const root = findProject(opt.project ?? process.cwd());
  const { profile } = loadProfile(root, opt.profile);
  let refs = opt._;
  if (!refs.length) {
    const last = loadLastSearch(root);
    if (!last) die(EXIT.ARGS, 'nothing to audition: pass refs or run audio find / audio synth first');
    refs = last.candidates.map((c) => String(c.n));
  }
  const entries = [];
  for (const ref of refs) {
    const r = resolveRef(root, ref);
    if (r.kind === 'file' || r.kind === 'res') { const f = r.kind === 'res' ? resToAbs(root, r.res) : r.file; entries.push({ n: entries.length + 1, file: f, name: r.res ?? basename(f), category: opt.category ?? 'sfx' }); continue; }
    const item = r.item ?? await fetchOne({ root }, profile, ref, opt);
    entries.push({ n: r.candidate?.n ?? entries.length + 1, file: itemFile(item), name: item.candidate.name, category: item.category ?? 'sfx', license: item.candidate.license, source: `${item.candidate.source}${item.candidate.author ? ` · ${item.candidate.author}` : ''}${item.candidate.url ? ` · ${item.candidate.url}` : ''}`, loop: item.loop });
  }
  const an = await analyze(entries.map((e) => ({ file: e.file, loop: e.loop ?? isLoopCategory(e.category) })));
  const cards = entries.map((e, i) => {
    const d = an[i].desc;
    const t = targetFor(profile, e.category);
    const lvl = d ? levelFor(d, t.measure) : NaN;
    return {
      ...e, png: an[i].card, level: lvl,
      lines: d ? [`${d.duration < 1 ? Math.round(d.duration * 1000) + ' ms' : d.duration.toFixed(2) + ' s'} · ${d.channels === 1 ? 'mono' : 'stereo'} · ${fmtDb(lvl)} LUFS (${t.measure.replace('_', ' ')}) · TP ${fmtDb(d.truePeakDb)} dBTP`] : [an[i].error ?? 'not analysed'],
    };
  });
  const out = join(root ? workDir(root, 'audition') : cacheDir('audition'), timestamp(), 'index.html');
  makeAudition(cards, out, { title: opt.title ?? `Audition: ${entries.length} candidate(s)`, note: `Target for ${entries[0]?.category}: ${fmtDb(targetFor(profile, entries[0]?.category ?? 'sfx').lufs)} LUFS. Numbers match the contact sheet the agent inspected.` });
  say(`AUDIO AUDITION ${out}`);
  say('AUDIO ask the owner to open it, listen (headphones + phone speaker for mobile games) and answer with numbers');
  if (opt.open) {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', out], { detached: true, stdio: 'ignore' }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [out], { detached: true, stdio: 'ignore' }).unref();
  }
  say(`AUDIO RESULT PASS audition ${entries.length}`);
  return EXIT.OK;
}
