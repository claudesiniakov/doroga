// ref: Reference Game Audio Teardown Lab (quarantined cache in %LOCALAPPDATA%/godot-game-audio/refs/).
//   audio ref list
//   audio ref extract <apk|xapk|pck|dir> --as <slug> [--max 160] [--force]
//   audio ref extract --adb-pkg <package.name> [--serial emulator-5554] --as <slug> [--force]
//   audio ref add <file|dir> --as <slug> [--role ui_tap|reward|hit|music|...] [--force]
//   audio ref show <slug> [--role <role>]
//   audio ref bible <slug1> [slug2...] [--out docs/audio/sonic-bible.md]
//   audio ref remove <slug>
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXIT, die, say, num, slugify, posix, cacheDir } from '../lib/util.mjs';
import { findProject } from '../lib/project.mjs';
import { listRefs, loadRefProfile, refsRoot, detectRefTools, extractReference } from '../lib/ref_extract.mjs';

function pullApkFromAdb(pkg, serial, adbBin) {
  if (!adbBin) die(EXIT.SETUP, 'adb not found (install Android platform-tools or pass an APK path directly)');
  const baseArgs = serial ? ['-s', serial] : [];
  const p = spawnSync(adbBin, [...baseArgs, 'shell', 'pm', 'path', pkg], { encoding: 'utf8', timeout: 15000 });
  if (p.status !== 0 || !p.stdout.includes('package:')) {
    die(EXIT.SETUP, `package "${pkg}" not found on device${serial ? ` (${serial})` : ''}: ${(p.stderr || p.stdout).trim()}`);
  }
  const remotePaths = p.stdout.split(/\r?\n/).map((l) => l.replace(/^package:/, '').trim()).filter(Boolean);
  const outDir = join(cacheDir('refs'), `_adb_pull_${slugify(pkg, 32)}_${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  for (let i = 0; i < remotePaths.length; i++) {
    const dest = join(outDir, `split_${i}.apk`);
    const r = spawnSync(adbBin, [...baseArgs, 'pull', remotePaths[i], dest], { encoding: 'utf8', timeout: 120000 });
    if (r.status !== 0) {
      rmSync(outDir, { recursive: true, force: true });
      die(EXIT.SETUP, `adb pull failed: ${(r.stderr || r.stdout).trim()}`);
    }
  }
  return { outDir, count: remotePaths.length };
}

function buildBibleMarkdown(profiles) {
  const names = profiles.map((p) => p.slug).join(', ');
  const lines = [
    `# Sonic Bible & Reference Audio Teardown`,
    ``,
    `> Generated from quarantined reference study: **${names}** (never ship reference assets; use strictly for ear direction & A/B checks).`,
    ``,
    `## 1. Measured Reference Acoustic Matrix`,
    ``,
    `| Reference | Role | Clips | Median LUFS | Median Dur | Median Attack | Median Tail | Centroid | Phone Drop | Palette Reel |`,
    `|---|---|---:|---:|---:|---:|---:|---:|---:|---|`,
  ];
  for (const p of profiles) {
    for (const [role, st] of Object.entries(p.roleStats ?? {})) {
      const reel = p.reels?.[role]?.wav ?? '-';
      lines.push(`| ${p.slug} | \`${role}\` | ${st.count} | ${st.medianLufs != null ? st.medianLufs.toFixed(1) : '-'} | ${st.medianDurSec != null ? st.medianDurSec.toFixed(2) + 's' : '-'} | ${st.medianAttackMs != null ? st.medianAttackMs + 'ms' : '-'} | ${st.medianTailMs != null ? st.medianTailMs + 'ms' : '-'} | ${st.medianCentroidHz != null ? st.medianCentroidHz + 'Hz' : '-'} | ${st.medianPhoneDropLu != null ? '-' + st.medianPhoneDropLu.toFixed(1) + 'LU' : '-'} | \`${reel}\` |`);
    }
  }
  lines.push(
    ``,
    `## 2. Heard Sonic DNA (Fill After Listening to the Palette Reels via \`read_file\`)`,
    ``,
    `- **Production world / aesthetic:** _(e.g., warm stylized wood + ceramic foley, zero 8-bit buzz, dry close-mic)_`,
    `- **Room & tails:** _(e.g., dry UI <= 120 ms; shared light hall on gameplay impacts; no muddy room tone)_`,
    `- **UI grammar:** _(e.g., tap = soft woody click; confirm = ascending major 3rd; cancel = descending 2nd; window open/close = subtle parchment whoosh)_`,
    `- **Feedback & rewards:** _(e.g., coins sparkle with pitch climb on streaks; chest/level-up = whoosh bed + warm harp/bell chord >= UI tap + 6 LU)_`,
    `- **Hard avoids (what breaks immersion):** _(e.g., harsh metallic screech, realistic gore, chiptune square waves, bathroom reverb)_`,
    ``,
    `## 3. Genre Micro-Event Checklist (What Hits Actually Voice)`,
    ``,
    `- [ ] \`ui_tap\` (frequent, >= 3 takes)`,
    `- [ ] \`ui_confirm\` / \`ui_cancel\` / \`ui_error\``,
    `- [ ] \`ui_window_open\` / \`ui_window_close\``,
    `- [ ] \`tick\` (typing / counter roll / dialogue bubble, >= 3 LU under tap)`,
    `- [ ] \`coin_pickup\` / resource arrival (with streak pitch climb)`,
    `- [ ] \`reward_stinger\` / level-up (>= 4 LU over tap)`,
    `- [ ] Core gameplay action / hit / kill (>= 3-5 takes)`,
    `- [ ] \`music\` (looping, ducks under voice/guides) & \`ambience\` (>= 5 LU under tap)`,
    ``,
  );
  return lines.join('\n');
}

export async function run(opt) {
  const [sub = 'list', arg] = opt._;

  if (sub === 'list') {
    const refs = listRefs();
    if (!refs.length) {
      say('AUDIO ref (none) - run: audio ref extract <game.apk|dir> --as <slug>');
      say('AUDIO RESULT PASS ref list');
      return EXIT.OK;
    }
    for (const r of refs) {
      const roles = Object.entries(r.roleStats ?? {}).map(([k, v]) => `${k}(${v.count})`).join(', ');
      say(`AUDIO ref ${r.slug.padEnd(22)} ${String(r.analyzedCount).padStart(4)} clips  ${roles}`);
    }
    say('AUDIO RESULT PASS ref list');
    return EXIT.OK;
  }

  if (sub === 'remove') {
    if (!arg) die(EXIT.ARGS, 'usage: audio ref remove <slug>');
    const d = join(refsRoot(), slugify(arg, 64).replace(/_/g, '-'));
    if (!existsSync(d)) die(EXIT.ARGS, `no reference "${arg}"`);
    rmSync(d, { recursive: true, force: true });
    say(`AUDIO removed reference ${d}`);
    say('AUDIO RESULT PASS ref remove');
    return EXIT.OK;
  }

  if (sub === 'show') {
    if (!arg) die(EXIT.ARGS, 'usage: audio ref show <slug> [--role <role>]');
    const prof = loadRefProfile(arg);
    if (!prof) die(EXIT.ARGS, `reference "${arg}" not found (audio ref list)`);
    say(`AUDIO ref ${prof.slug} (${prof.analyzedCount} analyzed of ${prof.totalExtracted} extracted)`);
    for (const [role, st] of Object.entries(prof.roleStats ?? {})) {
      if (opt.role && opt.role !== role) continue;
      say(`AUDIO ROLE ${role.padEnd(11)} n=${String(st.count).padStart(3)} · med ${st.medianLufs != null ? st.medianLufs.toFixed(1) : '?'} LUFS · dur ${st.medianDurSec != null ? st.medianDurSec.toFixed(2) + 's' : '?'} · atk ${st.medianAttackMs ?? '?'}ms · cent ${st.medianCentroidHz ?? '?'}Hz`);
      if (prof.reels?.[role]) {
        say(`AUDIO REEL ${prof.reels[role].wav}`);
        say(`AUDIO REEL MAP ${prof.reels[role].map}`);
      }
      const sample = prof.clips.filter((c) => c.role === role).slice(0, opt.role ? 30 : 5);
      for (const c of sample) {
        say(`AUDIO CLIP ref:${prof.slug}/${c.key}  ${c.desc.duration}s  ${c.desc.momentaryMax ?? c.desc.integrated ?? '?'} LUFS  ${c.desc.centroidHz}Hz  "${c.file}"`);
      }
    }
    say(`AUDIO RESULT PASS ref show ${prof.slug}`);
    return EXIT.OK;
  }

  if (sub === 'bible') {
    const slugs = opt._.slice(1);
    if (!slugs.length) die(EXIT.ARGS, 'usage: audio ref bible <slug1> [slug2...] [--out docs/audio/sonic-bible.md]');
    const profiles = slugs.map((s) => {
      const p = loadRefProfile(s);
      if (!p) die(EXIT.ARGS, `reference "${s}" not found (audio ref list)`);
      return p;
    });
    const root = findProject(opt.project ?? process.cwd());
    const out = opt.out ? resolve(opt.out) : (root ? join(root, 'docs', 'audio', 'sonic-bible.md') : join(refsRoot(), `${slugs.join('_')}_sonic_bible.md`));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, buildBibleMarkdown(profiles), 'utf8');
    say(`AUDIO BIBLE ${posix(out)}`);
    for (const p of profiles) {
      for (const [role, reel] of Object.entries(p.reels ?? {})) {
        say(`AUDIO REEL [${p.slug}/${role}] ${reel.wav}`);
      }
    }
    say('AUDIO NOTE Listen to the palette reels via read_file, then complete section 2 of sonic-bible.md.');
    say(`AUDIO RESULT PASS ref bible`);
    return EXIT.OK;
  }

  if (sub === 'extract' || sub === 'add') {
    let source = arg;
    let pulledDir = null;
    if (opt['adb-pkg']) {
      const tools = detectRefTools();
      say(`AUDIO ref pulling APK for ${opt['adb-pkg']} via adb...`);
      const pulled = pullApkFromAdb(opt['adb-pkg'], opt.serial, tools.adb);
      pulledDir = pulled.outDir;
      // If a single APK was pulled, pass it directly; if split APKs, pack/scan directory via unpack
      source = pulled.count === 1 ? join(pulledDir, 'split_0.apk') : pulledDir;
    }
    if (!source) die(EXIT.ARGS, 'usage: audio ref extract <apk|xapk|pck|dir> --as <slug> [--force] | --adb-pkg <pkg>');
    const slug = opt.as ?? (opt['adb-pkg'] ? slugify(opt['adb-pkg'].split('.').pop(), 32) : undefined);
    try {
      const { profile } = await extractReference(source, {
        slug,
        godot: opt.godot,
        maxFiles: num(opt.max, 160),
        force: !!opt.force,
      });
      say(`AUDIO ref ${profile.slug}: ${profile.analyzedCount} clip(s) analyzed (direct=${profile.extractionStats.direct}, pck=${profile.extractionStats.pck}, carved=${profile.extractionStats.carved})`);
      const b = profile.extractionStats.banks;
      if (b && (b.fsb5 || b.wwise || b.unityfs)) {
        say(`AUDIO NOTE proprietary containers seen: FSB5=${b.fsb5}, Wwise=${b.wwise}, UnityFS=${b.unityfs} (vgmstream decoded=${b.decodedViaVgmstream})`);
      }
      for (const [role, reel] of Object.entries(profile.reels ?? {})) {
        say(`AUDIO REEL [${role}] ${reel.wav}`);
        say(`AUDIO REEL MAP ${reel.map}`);
      }
      say(`AUDIO NEXT Listen to the role reels via read_file; generate template: audio ref bible ${profile.slug}; A/B compare: audio listen ab --ref ref:${profile.slug}/<key> #1 #2 #3`);
      say(`AUDIO RESULT PASS ref ${sub} ${profile.slug}`);
      return EXIT.OK;
    } finally {
      if (pulledDir) rmSync(pulledDir, { recursive: true, force: true });
    }
  }

  die(EXIT.ARGS, 'usage: audio ref list | extract <apk|dir> --as <slug> | add <file|dir> --as <slug> | show <slug> | bible <slug...> | remove <slug>');
}
