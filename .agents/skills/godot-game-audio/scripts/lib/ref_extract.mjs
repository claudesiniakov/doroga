// Reference Game Audio Teardown Lab (quarantined cache: %LOCALAPPDATA%/godot-game-audio/refs/<slug>/).
// Strictly for listening, acoustic profiling, sonic-bible creation and A/B comparison.
// NEVER copy or ship reference audio into a project: assertNotRef() enforces the legal firewall.
import { existsSync, readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { join, extname, basename, dirname, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXIT, AudioError, cacheDir, readJson, writeJson, slugify, posix, say } from './util.mjs';
import { extractArchive, listArchive, checkEntries } from './archive.mjs';
import { analyze, loadAudioFiles } from './analysis.mjs';
import { buildContactReel, formatReelMap } from './reel.mjs';

const TAR = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar';
const AUDIO_EXTS = new Set(['.wav', '.ogg', '.mp3']);

export const refsRoot = () => cacheDir('refs');

export function isInsideRefs(filePath) {
  if (!filePath) return false;
  try {
    const root = resolve(refsRoot()).toLowerCase();
    const target = resolve(String(filePath)).toLowerCase();
    return target === root || target.startsWith(root + sep);
  } catch {
    return false;
  }
}

export function assertNotRef(refOrPath, context = 'this command') {
  const s = String(refOrPath ?? '');
  if (/^ref:/i.test(s) || isInsideRefs(s)) {
    throw new AudioError(
      EXIT.CHECKS,
      `REF FIREWALL: "${s}" belongs to quarantined reference game audio (refs/) and is strictly forbidden in ${context}. Use references only for listening, sonic-bible analysis, and A/B comparison.`,
    );
  }
}

export function listRefs() {
  const root = refsRoot();
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => readJson(join(root, d.name, 'profile.json'), null))
    .filter(Boolean)
    .map((p) => ({ ...p, dir: join(root, p.slug) }));
}

export function loadRefProfile(slug) {
  const clean = slugify(slug, 64).replace(/_/g, '-');
  const dir = join(refsRoot(), clean);
  const p = readJson(join(dir, 'profile.json'), null);
  if (!p) return null;
  return { ...p, dir };
}

export function resolveRefAudio(refId) {
  const m = String(refId).match(/^ref:([^/]+)\/(.+)$/i);
  if (!m) return null;
  const [, slug, key] = m;
  const prof = loadRefProfile(slug);
  if (!prof) throw new AudioError(EXIT.ARGS, `unknown reference game "${slug}" (run audio ref list)`);
  const clip = prof.clips.find((c) => c.key === key || c.key.endsWith(key));
  if (!clip) throw new AudioError(EXIT.ARGS, `clip "${key}" not found in ref:${slug} (run audio ref show ${slug})`);
  const file = join(prof.dir, 'files', clip.file);
  if (!existsSync(file)) throw new AudioError(EXIT.SETUP, `reference clip missing on disk: ${file}`);
  return { kind: 'ref', id: `ref:${prof.slug}/${clip.key}`, slug: prof.slug, key: clip.key, file, name: `${prof.slug}/${clip.name}`, role: clip.role, desc: clip.desc };
}

// Discover optional external tools for ADB pulls and proprietary audio bank decoding.
export function detectRefTools() {
  const which = (name, fallbacks = []) => {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) {
      const first = r.stdout.split(/\r?\n/)[0].trim();
      if (first && !/WindowsApps\\python/i.test(first)) return first;
    }
    for (const f of fallbacks) if (f && existsSync(f)) return f;
    return null;
  };
  const adb = which('adb', [
    process.env.ANDROID_HOME && join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe'),
    process.env.ANDROID_SDK_ROOT && join(process.env.ANDROID_SDK_ROOT, 'platform-tools', 'adb.exe'),
    'C:/ASDK/platform-tools/adb.exe',
    join(process.env.LOCALAPPDATA || '', 'Android/Sdk/platform-tools/adb.exe'),
  ]);
  const vgmstream = which('vgmstream-cli', ['C:/tools/vgmstream/vgmstream-cli.exe']);
  const ffmpeg = which('ffmpeg');
  const python = which('python');
  let unityPy = false;
  if (python) {
    const r = spawnSync(python, ['-c', 'import UnityPy'], { encoding: 'utf8', timeout: 5000 });
    unityPy = r.status === 0;
  }
  return { adb, vgmstream, ffmpeg, python, unityPy };
}

// Pure-Node Godot .pck (GDPC v1/v2/v3) extractor for embedded audio files.
export function extractGodotPck(buf, outDir) {
  if (buf.length < 24 || buf.toString('latin1', 0, 4) !== 'GDPC') return [];
  const formatVer = buf.readUInt32LE(4);
  let pos = 16; // magic(4) + formatVer(4) + major(4) + minor(4) + patch(4) = 20
  pos = 20;
  let flags = 0;
  let fileBase = 0n;
  if (formatVer >= 2) {
    flags = buf.readUInt32LE(pos); pos += 4;
    fileBase = buf.readBigUInt64LE(pos); pos += 8;
  }
  if (formatVer >= 3) {
    pos += 8; // dir_base (uint64)
  }
  // 16 reserved uint32 (64 bytes)
  pos += 64;
  if (pos + 4 > buf.length) return [];
  if (flags & 1) return []; // encrypted directory
  const count = buf.readUInt32LE(pos); pos += 4;
  if (count > 200000) return [];
  const extracted = [];
  for (let i = 0; i < count && pos + 4 <= buf.length; i++) {
    const pathLen = buf.readUInt32LE(pos); pos += 4;
    if (pathLen === 0 || pathLen > 1024 || pos + pathLen > buf.length) break;
    const rawPath = buf.toString('utf8', pos, pos + pathLen).replace(/\0+$/, '');
    pos += pathLen;
    const relOffset = buf.readBigUInt64LE(pos); pos += 8;
    const size = buf.readBigUInt64LE(pos); pos += 8;
    pos += 16; // md5
    if (formatVer >= 2) pos += 4; // per-file flags
    const cleanPath = rawPath.replace(/^res:\/\//, '').replace(/\\/g, '/').replace(/^\/+/, '');
    const ext = extname(cleanPath).toLowerCase();
    if (!AUDIO_EXTS.has(ext)) continue;
    const absOff = Number(fileBase + relOffset);
    const byteSize = Number(size);
    if (absOff < 0 || byteSize <= 44 || absOff + byteSize > buf.length) continue;
    const relOut = posix(join('pck', cleanPath.replace(/\.\./g, '_')));
    const dest = join(outDir, relOut);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, buf.subarray(absOff, absOff + byteSize));
    extracted.push(relOut);
  }
  return extracted;
}

// Pure-Node binary stream carver: locates embedded RIFF...WAVE and complete OggS streams inside blobs.
export function carveEmbeddedAudio(buf, prefix, outDir, { maxClips = 80 } = {}) {
  const extracted = [];
  let idx = 0;

  // 1. RIFF...WAVE chunks
  let pos = 0;
  while (pos + 44 <= buf.length && extracted.length < maxClips) {
    const hit = buf.indexOf(Buffer.from('RIFF', 'latin1'), pos);
    if (hit < 0 || hit + 12 > buf.length) break;
    if (buf.toString('latin1', hit + 8, hit + 12) === 'WAVE') {
      const riffSize = buf.readUInt32LE(hit + 4);
      const total = riffSize + 8;
      if (total >= 128 && total <= 30 * 1024 * 1024 && hit + total <= buf.length) {
        const sub = buf.subarray(hit, hit + total);
        if (sub.includes(Buffer.from('fmt ', 'latin1')) && sub.includes(Buffer.from('data', 'latin1'))) {
          idx++;
          const relOut = posix(join('carved', `${slugify(prefix, 32)}_${String(idx).padStart(3, '0')}.wav`));
          const dest = join(outDir, relOut);
          mkdirSync(dirname(dest), { recursive: true });
          writeFileSync(dest, sub);
          extracted.push(relOut);
          pos = hit + total;
          continue;
        }
      }
    }
    pos = hit + 4;
  }

  // 2. OggS streams (BOS page flag 0x02 through matching serial EOS flag 0x04)
  pos = 0;
  while (pos + 28 <= buf.length && extracted.length < maxClips) {
    const hit = buf.indexOf(Buffer.from('OggS', 'latin1'), pos);
    if (hit < 0 || hit + 28 > buf.length) break;
    const ver = buf[hit + 4];
    const headerType = buf[hit + 5];
    if (ver === 0 && (headerType & 0x02)) {
      const serial = buf.readUInt32LE(hit + 14);
      let p = hit;
      let ok = false;
      let pages = 0;
      let isAudioCodec = false;
      while (p + 27 <= buf.length && pages < 50000) {
        if (buf.toString('latin1', p, p + 4) !== 'OggS' || buf[p + 4] !== 0) break;
        const hType = buf[p + 5];
        const ser = buf.readUInt32LE(p + 14);
        const segCount = buf[p + 26];
        if (p + 27 + segCount > buf.length) break;
        let bodyLen = 0;
        for (let s = 0; s < segCount; s++) bodyLen += buf[p + 27 + s];
        const pageEnd = p + 27 + segCount + bodyLen;
        if (pageEnd > buf.length) break;
        if (pages === 0) {
          const sig = buf.subarray(p + 27 + segCount, Math.min(pageEnd, p + 27 + segCount + 8));
          if (sig.includes(Buffer.from('vorbis', 'latin1')) || sig.includes(Buffer.from('OpusHead', 'latin1'))) {
            isAudioCodec = true;
          } else {
            break;
          }
        }
        pages++;
        p = pageEnd;
        if (ser === serial && (hType & 0x04)) { ok = true; break; }
        if (p - hit > 25 * 1024 * 1024) break;
      }
      if (ok && isAudioCodec && p - hit >= 256) {
        idx++;
        const relOut = posix(join('carved', `${slugify(prefix, 32)}_${String(idx).padStart(3, '0')}.ogg`));
        const dest = join(outDir, relOut);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, buf.subarray(hit, p));
        extracted.push(relOut);
        pos = p;
        continue;
      }
    }
    pos = hit + 4;
  }
  return extracted;
}

// Role classifier combining filename/path semantics with acoustic descriptors.
export function classifyRole(relPath, desc = null) {
  const s = String(relPath).toLowerCase();
  if (/(music|bgm|ost|theme|soundtrack|menu_loop|battle_loop|loading_music)/.test(s)) return 'music';
  if (/(ambience|ambient|amb_|forest|wind|rain|ocean|crowd|cavern|nature_loop|room_tone)/.test(s)) return 'ambience';
  if (/(voice|vo_|dialog|dialogue|speech|talk|narrat|grunt|scream|laugh|vocal)/.test(s)) return 'voice';
  if (/(tick|typing|typewriter|letter|bubble|text_blip|scroll_tick)/.test(s)) return 'tick';
  if (/(reward|level_up|levelup|victory|win|jingle|fanfare|chest|unlock|achievement|complete|quest|prize|loot|bonus|star)/.test(s)) return 'reward';
  if (/(coin|gold|gem|pickup|collect|crystal|orb|cash|money)/.test(s)) return 'coin';
  if (/(error|fail|deny|denied|wrong|invalid|locked|cancel|close|back|decline)/.test(s)) return 'ui_error';
  if (/(open|popup|modal|window|panel|\btab\b|tab_|_tab|page|swoosh|whoosh|swipe|slide|drawer)/.test(s)) return 'ui_window';
  if (/(ui|button|btn|click|tap|select|confirm|ok|press|hover|menu|switch|toggle)/.test(s)) return 'ui_tap';
  if (/(footstep|step_|walk|run_|boot|grass_step|stone_step)/.test(s)) return 'footstep';
  if (/(kill|death|die|defeat|explode|explosion|shatter|destroy|ko_)/.test(s)) return 'kill';
  if (/(hit|impact|punch|slap|slash|stab|sword|attack|atk_|shoot|shot|laser|damage|hurt|strike|block|parry|crit|clash)/.test(s)) return 'hit';

  // Acoustic fallback when filenames are opaque hashes (e.g. carved streams).
  if (desc) {
    if (desc.duration >= 18) return desc.integrated < -26 ? 'ambience' : 'music';
    if (desc.duration <= 0.14 && desc.attack <= 0.015) return 'ui_tap';
    if (desc.duration <= 0.7 && desc.lowShare >= 0.35) return 'hit';
  }
  return 'other';
}

function median(arr) {
  const s = arr.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

function walkAllFiles(dir, out = []) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) walkAllFiles(p, out);
    else out.push(p);
  }
  return out;
}

// Safely unpack APK/XAPK/ZIP into a temp scratch dir without stripping .assets/.pck/.bank/.resource.
function unpackArchiveRaw(archivePath, destDir) {
  const entries = listArchive(archivePath);
  checkEntries(entries);
  mkdirSync(destDir, { recursive: true });
  const r = spawnSync(TAR, ['-xf', archivePath, '-C', destDir], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 900000 });
  if (r.status !== 0) throw new AudioError(EXIT.SETUP, `unpack failed for ${archivePath}: ${(r.stderr || '').trim().slice(0, 240)}`);
}

// Detect proprietary audio banks inside unpacked files and optionally decode via vgmstream-cli.
function handleProprietaryBanks(unpackedFiles, filesDir, tools) {
  const detected = { fsb5: 0, wwise: 0, unityfs: 0, decodedViaVgmstream: 0 };
  const bankPaths = [];
  for (const f of unpackedFiles) {
    const ext = extname(f).toLowerCase();
    const st = statSync(f);
    if (st.size < 16) continue;
    let head = '';
    try {
      const fd = readFileSync(f).subarray(0, 16);
      head = fd.toString('latin1');
    } catch { continue; }
    if (head.startsWith('FSB5') || ext === '.fsb' || ext === '.bank') { detected.fsb5++; bankPaths.push(f); }
    else if (head.startsWith('BKHD') || head.startsWith('AKPK') || ext === '.wem' || ext === '.bnk') { detected.wwise++; bankPaths.push(f); }
    else if (head.startsWith('UnityFS')) { detected.unityfs++; }
  }
  if (tools.vgmstream && bankPaths.length) {
    const vgmOut = join(filesDir, 'vgmstream');
    mkdirSync(vgmOut, { recursive: true });
    for (const bp of bankPaths.slice(0, 40)) {
      const base = slugify(basename(bp, extname(bp)), 32);
      const outTpl = join(vgmOut, `${base}_?s.wav`);
      const r = spawnSync(tools.vgmstream, ['-S', '0', '-o', outTpl, bp], { encoding: 'utf8', timeout: 60000 });
      if (r.status === 0) detected.decodedViaVgmstream++;
    }
  }
  return detected;
}

// Main reference extraction & profiling pipeline.
export async function extractReference(sourcePath, { slug, godot, maxFiles = 160, force = false } = {}) {
  const src = resolve(sourcePath);
  if (!existsSync(src)) throw new AudioError(EXIT.ARGS, `source not found: ${src}`);
  const cleanSlug = slugify(slug || basename(src, extname(src)), 64).replace(/_/g, '-');
  const dir = join(refsRoot(), cleanSlug);
  if (existsSync(dir)) {
    if (!force) throw new AudioError(EXIT.ARGS, `reference "${cleanSlug}" already exists (pass --force to replace)`);
    rmSync(dir, { recursive: true, force: true });
  }
  const filesDir = join(dir, 'files');
  const reelsDir = join(dir, 'reels');
  const tmpDir = join(refsRoot(), `_tmp_${cleanSlug}_${Date.now()}`);
  mkdirSync(filesDir, { recursive: true });
  mkdirSync(reelsDir, { recursive: true });

  const tools = detectRefTools();
  const stats = { direct: 0, pck: 0, carved: 0, banks: { fsb5: 0, wwise: 0, unityfs: 0, decodedViaVgmstream: 0 } };

  try {
    let scanRoot = src;
    const isDir = statSync(src).isDirectory();
    const ext = extname(src).toLowerCase();
    if (!isDir && ['.apk', '.xapk', '.apkm', '.zip'].includes(ext)) {
      say(`AUDIO ref unpacking ${basename(src)}...`);
      unpackArchiveRaw(src, tmpDir);
      // If XAPK/APKM contains split APKs, unpack them too.
      for (const f of walkAllFiles(tmpDir)) {
        if (extname(f).toLowerCase() === '.apk') {
          const splitOut = join(tmpDir, '_split_' + slugify(basename(f, '.apk'), 24));
          try { unpackArchiveRaw(f, splitOut); } catch { /* skip corrupt split */ }
        }
      }
      scanRoot = tmpDir;
    } else if (!isDir && ext === '.pck') {
      const pckFiles = extractGodotPck(readFileSync(src), filesDir);
      stats.pck += pckFiles.length;
      scanRoot = null;
    } else if (!isDir && AUDIO_EXTS.has(ext)) {
      const dest = join(filesDir, basename(src));
      copyFileSync(src, dest);
      stats.direct++;
      scanRoot = null;
    }

    if (scanRoot) {
      const all = walkAllFiles(scanRoot);
      for (const f of all) {
        const fext = extname(f).toLowerCase();
        const rel = posix(f.slice(scanRoot.length + 1));
        if (AUDIO_EXTS.has(fext)) {
          const dest = join(filesDir, rel);
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(f, dest);
          stats.direct++;
        } else if (fext === '.pck') {
          try { stats.pck += extractGodotPck(readFileSync(f), filesDir).length; } catch { /* ignore */ }
        } else if (['.resource', '.ress', '.assets', '.obb', '.bin', '.bank', '.data'].includes(fext) && statSync(f).size <= 150 * 1024 * 1024) {
          try { stats.carved += carveEmbeddedAudio(readFileSync(f), basename(f, fext), filesDir, { maxClips: 50 }).length; } catch { /* ignore */ }
        }
      }
      stats.banks = handleProprietaryBanks(all, filesDir, tools);
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  const audioAbs = walkAllFiles(filesDir).filter((f) => AUDIO_EXTS.has(extname(f).toLowerCase())).sort();
  if (!audioAbs.length) {
    rmSync(dir, { recursive: true, force: true });
    const bankHint = (stats.banks.fsb5 || stats.banks.wwise || stats.banks.unityfs)
      ? ` Detected proprietary containers (FSB5=${stats.banks.fsb5}, Wwise=${stats.banks.wwise}, UnityFS=${stats.banks.unityfs}); install vgmstream-cli/UnityPy or capture gameplay audio via audio ref add <wav> --as ${cleanSlug}.`
      : '';
    throw new AudioError(EXIT.CHECKS, `no decodable audio extracted from ${basename(src)}.${bankHint}`);
  }

  // Cap analysis count deterministically if huge APK (preferring diverse folders & shorter SFX + a few music tracks).
  const chosen = audioAbs.length > maxFiles ? audioAbs.slice(0, maxFiles) : audioAbs;
  say(`AUDIO ref analysing ${chosen.length}${audioAbs.length > chosen.length ? ` of ${audioAbs.length}` : ''} clip(s)...`);
  const analyzed = await analyze(chosen.map((f) => ({ file: f })), { godot });

  const keys = new Set();
  const clips = [];
  for (let i = 0; i < chosen.length; i++) {
    const abs = chosen[i];
    const rel = posix(abs.slice(filesDir.length + 1));
    const an = analyzed[i];
    if (an.error || !an.desc) continue;
    let key = slugify(rel.replace(/\.[^.]+$/, ''), 72);
    while (keys.has(key)) key += '_';
    keys.add(key);
    const role = classifyRole(rel, an.desc);
    clips.push({
      key,
      name: basename(rel, extname(rel)).replace(/[_-]+/g, ' '),
      file: rel,
      role,
      desc: {
        duration: Number(an.desc.duration.toFixed(3)),
        momentaryMax: Number.isFinite(an.desc.momentaryMax) ? Number(an.desc.momentaryMax.toFixed(1)) : null,
        integrated: Number.isFinite(an.desc.integrated) ? Number(an.desc.integrated.toFixed(1)) : null,
        truePeakDb: Number.isFinite(an.desc.truePeakDb) ? Number(an.desc.truePeakDb.toFixed(1)) : null,
        attackMs: Math.round((an.desc.attack ?? 0) * 1000),
        tailMs: Math.round((an.desc.tail ?? 0) * 1000),
        centroidHz: Math.round(an.desc.centroid ?? 0),
        lowShare: Number((an.desc.lowShare ?? 0).toFixed(2)),
        phoneDropLu: Number((an.desc.phoneDrop ?? 0).toFixed(1)),
      },
    });
  }

  // Group by role, compute summary stats, and build per-role Reference Palette Reels (up to 10 clips per role).
  const byRole = {};
  for (const c of clips) (byRole[c.role] ??= []).push(c);
  const roleStats = {};
  const reels = {};

  for (const [role, list] of Object.entries(byRole)) {
    const isLong = ['music', 'ambience', 'voice'].includes(role);
    const levels = list.map((c) => (isLong ? c.desc.integrated : c.desc.momentaryMax));
    roleStats[role] = {
      count: list.length,
      medianLufs: median(levels),
      medianDurSec: median(list.map((c) => c.desc.duration)),
      medianAttackMs: median(list.map((c) => c.desc.attackMs)),
      medianTailMs: median(list.map((c) => c.desc.tailMs)),
      medianCentroidHz: median(list.map((c) => c.desc.centroidHz)),
      medianPhoneDropLu: median(list.map((c) => c.desc.phoneDropLu)),
    };
    const sampleClips = list.slice(0, 10);
    try {
      const audioMap = await loadAudioFiles(sampleClips.map((c) => join(filesDir, c.file)), { godot });
      const entries = sampleClips
        .map((c, idx) => ({ n: idx + 1, name: c.key, category: isLong ? role : 'sfx', audio: audioMap.get(join(filesDir, c.file)) }))
        .filter((e) => e.audio && !e.audio.error);
      if (entries.length) {
        const wavPath = join(reelsDir, `${role}.wav`);
        const r = buildContactReel(entries, wavPath, { maxSec: isLong ? 5.0 : 2.2 });
        reels[role] = { wav: posix(wavPath), duration: r.duration, slots: r.slots, map: formatReelMap(r.slots) };
      }
    } catch { /* skip reel error */ }
  }

  const profile = {
    slug: cleanSlug,
    source: posix(src),
    extractedAt: new Date().toISOString(),
    totalExtracted: audioAbs.length,
    analyzedCount: clips.length,
    extractionStats: stats,
    roleStats,
    reels,
    clips,
  };
  writeJson(join(dir, 'profile.json'), profile);
  return { profile, dir };
}
