// Review = analyse a set of sounds, run the gates, print one line per sound + its CHECK lines, draw
// a numbered contact sheet AND build a loudness-matched audio contact reel for direct ear inspection.
// Shared by synth, find, fetch, inspect, craft.
import { join } from 'node:path';
import { say, line, timestamp, fmtBytes } from './util.mjs';
import { analyze, loadAudioFiles } from './analysis.mjs';
import { summary } from './descriptors.mjs';
import { assetChecks, licenseChecks } from './gates.mjs';
import { isLoopCategory, workDir } from './project.mjs';
import { itemFile, saveItem } from './items.mjs';
import { makeSheet } from '../sheet/sheet.mjs';
import { buildContactReel, formatReelMap } from './reel.mjs';
import { cacheDir } from './util.mjs';

const worst = (cs) => (cs.some((c) => c.level === 'FAIL') ? 'FAIL' : cs.some((c) => c.level === 'WARN') ? 'WARN' : 'PASS');

// entries: [{ n, file, name, category, loop, license, source, item? }]
export async function review(root, profile, entries, { title = '', verbose = false, sheet = true, reel = true, godot, browser, allow } = {}) {
  const results = await analyze(entries.map((e) => ({ file: e.file, loop: e.loop ?? isLoopCategory(e.category ?? 'sfx'), title: `#${e.n} ${e.name}` })), { godot });
  const cards = [];
  const all = [];
  const validForReel = [];
  results.forEach((r, i) => {
    const e = entries[i];
    if (r.error) {
      say(`AUDIO #${e.n} ${e.name} LOAD-FAIL ${r.error}`);
      all.push({ ...e, verdict: 'FAIL', checks: [{ level: 'FAIL', id: 'load', msg: r.error }] });
      return;
    }
    const d = r.desc;
    const checks = [
      ...(e.license ? licenseChecks({ license: e.license }, allow ?? profile.license?.allow) : []),
      ...assetChecks(d, { profile, category: e.category ?? 'sfx', loop: e.loop, spatial: e.spatial }),
    ];
    const verdict = worst(checks);
    say(`AUDIO #${String(e.n).padEnd(2)} ${verdict.padEnd(4)} ${e.name} · ${e.category ?? 'sfx'} · ${summary(d)} · ${r.format} ${fmtBytes(r.bytes)}${d.decodedBy === 'godot' ? ' (decoded by Godot)' : ''}`);
    for (const c of checks) if (verbose || c.level === 'FAIL' || c.level === 'WARN') line('CHECK', `${c.level.padEnd(4)} #${e.n} ${c.id}: ${c.msg}`);
    if (e.item) { e.item.desc = d; e.item.card = r.card; e.item.verdict = verdict; saveItem(root, e.item); }
    const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-inf');
    const bad = checks.filter((c) => c.level !== 'PASS' && c.level !== 'NOTE').map((c) => c.id);
    cards.push({
      n: e.n, name: e.name, source: e.source ?? '', license: e.license, png: r.card, verdict, warn: bad.length > 0,
      lines: [
        `${d.duration < 1 ? Math.round(d.duration * 1000) + ' ms' : d.duration.toFixed(2) + ' s'} · ${d.channels === 1 ? 'mono' : 'stereo'} ${(d.sampleRate / 1000).toFixed(1)} kHz · ${r.format} ${fmtBytes(r.bytes)}`,
        `M max ${f(d.momentaryMax)} · I ${f(d.integrated)} LUFS · TP ${f(d.truePeakDb)} dBTP`,
        `attack ${Math.round(d.attack * 1000)} ms · tail ${Math.round(d.tail * 1000)} ms · head ${Math.round(d.headSilence * 1000)} ms`,
        `centroid ${Math.round(d.centroid)} Hz · <250 Hz ${Math.round(d.lowShare * 100)}% · phone -${f(d.phoneDrop)} LU${d.channels > 1 ? ` · corr ${d.correlation.toFixed(2)}` : ''}${d.seam ? ` · seam x${d.seam.clickRatio.toFixed(1)}` : ''}`,
        bad.length ? `! ${bad.join(', ')}` : 'gates ok',
      ],
    });
    validForReel.push({ n: e.n, name: e.name, file: e.file, category: e.category ?? 'sfx' });
    all.push({ ...e, desc: d, card: r.card, verdict, checks, sha256: r.sha256, bytes: r.bytes });
  });
  let sheetRes = null;
  if (sheet && cards.length) {
    const out = join(root ? workDir(root, 'sheets') : cacheDir('sheets'), `${timestamp()}_${Math.random().toString(36).slice(2, 6)}.png`);
    sheetRes = makeSheet(cards, out, { title, cols: cards.length <= 4 ? Math.min(cards.length, 2) : 3, browser });
    say(`AUDIO SHEET ${sheetRes.png}${sheetRes.via !== 'browser' ? ` (${sheetRes.via})` : ''}`);
  }
  let reelRes = null;
  if (reel && validForReel.length) {
    try {
      const audioMap = await loadAudioFiles(validForReel.map((v) => v.file), { godot });
      const reelEntries = validForReel
        .map((v) => ({ ...v, audio: audioMap.get(v.file) }))
        .filter((v) => v.audio && !v.audio.error);
      if (reelEntries.length) {
        const out = join(root ? workDir(root, 'reels') : cacheDir('reels'), `${timestamp()}_${Math.random().toString(36).slice(2, 6)}.wav`);
        reelRes = buildContactReel(reelEntries, out);
        say(`AUDIO REEL ${reelRes.wav}`);
        say(`AUDIO REEL MAP ${formatReelMap(reelRes.slots)}`);
      }
    } catch (err) {
      say(`AUDIO NOTE reel skipped: ${err.message}`);
    }
  }
  return { results: all, sheet: sheetRes?.png ?? null, reel: reelRes?.wav ?? null, reelSlots: reelRes?.slots ?? [] };
}

export { itemFile };
