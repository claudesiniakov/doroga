// Godot .import files for audio: write the parameters before the first import (Godot keeps them and
// fills in uid/path), parse existing ones. Keys verified on Godot 4.7.1:
//   wav: force/8_bit force/mono force/max_rate force/max_rate_hz edit/trim edit/normalize
//        edit/loop_mode (0 detect from WAV, 1 disabled, 2 forward, 3 ping-pong, 4 backward)
//        edit/loop_begin edit/loop_end (-1 = end) compress/mode (0 PCM, 1 IMA-ADPCM, 2 QOA = default)
//   oggvorbisstr / mp3: loop loop_offset (seconds) bpm beat_count bar_beats
import { existsSync, readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, extname } from 'node:path';

export const COMPRESS = { pcm: 0, ima_adpcm: 1, qoa: 2 };
const IMPORTER = { '.wav': ['wav', 'AudioStreamWAV'], '.ogg': ['oggvorbisstr', 'AudioStreamOggVorbis'], '.mp3': ['mp3', 'AudioStreamMP3'] };

export function importText(resPath, params) {
  const ext = extname(resPath).toLowerCase();
  const [importer, type] = IMPORTER[ext] ?? [];
  if (!importer) throw new Error(`not an audio file Godot imports: ${resPath}`);
  const lines = ['[remap]', '', `importer="${importer}"`, `type="${type}"`, '', '[deps]', '', `source_file="${resPath}"`, '', '[params]', ''];
  for (const [k, v] of Object.entries(params)) lines.push(`${k}=${typeof v === 'boolean' ? v : v}`);
  return lines.join('\n') + '\n';
}

// params for a file: { kind: 'wav'|'ogg'|'mp3', mono, trim, loop, compress, maxRate, loopOffset, bpm, beats, barBeats }
export function importParams(ext, o) {
  if (ext === '.wav') {
    return {
      'force/8_bit': false, 'force/mono': !!o.mono, 'force/max_rate': !!o.maxRate, 'force/max_rate_hz': o.maxRate ?? 44100,
      'edit/trim': !!o.trim, 'edit/normalize': false, 'edit/loop_mode': o.loop ? 2 : 1, 'edit/loop_begin': 0, 'edit/loop_end': -1,
      'compress/mode': COMPRESS[o.compress ?? 'qoa'] ?? 2,
    };
  }
  return { loop: !!o.loop, loop_offset: o.loopOffset ?? 0, bpm: o.bpm ?? 0, beat_count: o.beats ?? 0, bar_beats: o.barBeats ?? 4 };
}

export function parseImport(file) {
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8');
  const out = { params: {}, text };
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    const s = l.match(/^\[(\w+)\]$/);
    if (s) { section = s[1]; continue; }
    const kv = l.match(/^([\w/]+)=(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^".*"$/.test(v)) v = v.slice(1, -1);
    else if (v === 'true' || v === 'false') v = v === 'true';
    else if (/^-?\d+(\.\d+)?(e-?\d+)?$/.test(v)) v = Number(v);
    if (section === 'params') out.params[kv[1]] = v;
    else out[kv[1]] = v;
  }
  out.isLoop = out.importer === 'wav' ? [2, 3, 4].includes(out.params['edit/loop_mode']) : !!out.params.loop;
  return out;
}

// Rewrite only the [params] values given; returns true when something changed.
export function patchImport(file, changes) {
  const cur = parseImport(file);
  if (!cur) return false;
  let text = cur.text;
  let changed = false;
  for (const [k, v] of Object.entries(changes)) {
    const re = new RegExp(`^${k.replace(/[/]/g, '\\/')}=.*$`, 'm');
    const want = `${k}=${v}`;
    if (re.test(text)) { if (!new RegExp(`^${k.replace(/[/]/g, '\\/')}=${String(v).replace(/[.]/g, '\\.')}$`, 'm').test(text)) { text = text.replace(re, want); changed = true; } }
    else { text = text.replace(/\[params\]\s*\n/, `[params]\n\n${want}\n`); changed = true; }
  }
  if (changed) writeFileSync(file, text, 'utf8');
  return changed;
}

// Godot's filesystem cache can hide rewritten .import files from the next scan: drop it.
export function dropFsCache(root) {
  const dir = join(root, '.godot', 'editor');
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (/^filesystem_cache\d*$/.test(f)) { try { unlinkSync(join(dir, f)); } catch { /* in use */ } }
}

// Headless `godot --import` does NOT notice changed [params] in an existing .import (verified on 4.7.1:
// the artifact kept the old loop_offset even with the filesystem cache dropped). Deleting the imported
// artifact and its .md5 forces a re-import with the current params.
export function invalidateImport(root, absFile) {
  const cur = parseImport(absFile + '.import');
  if (!cur) return 0;
  const dests = [...String(cur.text.match(/^dest_files=\[(.*)\]$/m)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (cur.path && !dests.includes(cur.path)) dests.push(cur.path);
  let n = 0;
  for (const d of dests) {
    const abs = join(root, d.replace(/^res:\/\//, ''));
    for (const f of [abs, abs.replace(/\.[^.\/]+$/, '.md5')]) if (existsSync(f)) { try { unlinkSync(f); n++; } catch { /* locked */ } }
  }
  return n;
}
