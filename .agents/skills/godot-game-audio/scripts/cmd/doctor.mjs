// doctor: what works on this machine right now. Run it first in a new environment.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXIT, say, cacheDir, VERSION } from '../lib/util.mjs';
import { findProject, projectInfo, loadProfile, anchorLufs } from '../lib/project.mjs';
import { findGodot, godotVersion, versionAtLeast } from '../lib/godot.mjs';
import { findBrowser } from '../sheet/sheet.mjs';
import { SOURCES } from '../sources/index.mjs';
import { listPacks } from '../sources/packs.mjs';
import { listRefs, detectRefTools } from '../lib/ref_extract.mjs';
import { KEY_NAMES, keySource, getKey, mask } from '../lib/keys.mjs';
import { loadSpec } from '../lib/bankspec.mjs';

export async function run(opt) {
  let fail = 0, notes = 0;
  const line = (k, s) => say(`AUDIO ${k.padEnd(8)} ${s}`);
  line('doctor', `godot-game-audio ${VERSION}, node ${process.version}`);
  const root = findProject(opt.project ?? process.cwd());
  const info = root ? projectInfo(root) : null;
  if (info) {
    const { exists, path, profile } = loadProfile(root, opt.profile);
    line('project', `${info.root} "${info.name}" Godot ${info.version}${info.isCs ? ' C#' : ''}`);
    line('profile', exists ? `${path} (${profile.platform}, anchor ${anchorLufs(profile)} LUFS)` : 'none: defaults (mobile -16 LUFS). Create: audio profile init --platform mobile|pc|console|handheld|web');
    const marker = join(root, 'addons', 'audio_kit', '.installed-by-godot-game-audio');
    line('addon', existsSync(marker) ? `res://addons/audio_kit ${(readFileSync(marker, 'utf8').match(/version=(\S+)/) ?? [])[1]}` : 'not installed yet (audio import / bank / bus init install it)');
    line('buses', existsSync(join(root, info.busLayout.replace('res://', ''))) ? info.busLayout : `no ${info.busLayout} (audio bus init)`);
    const { spec, exists: hasSpec } = loadSpec(root, profile);
    line('bank', hasSpec ? `${Object.keys(spec.events).length} event(s), ${Object.keys(spec.music).length} music state(s) in the spec` : 'no docs/audio/sound-bank.json yet');
  } else line('project', 'none here (commands that touch a project need --project <dir>)');

  const godot = findGodot(info, opt.godot);
  if (godot && existsSync(godot)) {
    const v = godotVersion(godot);
    const ok = versionAtLeast(v, 4, 4);
    line('godot', `${godot} (${v ?? 'version ?'})${ok ? '' : ' - TOO OLD: decoding Ogg/MP3 for analysis needs Godot 4.4+ (AudioStreamPlayback.mix_audio)'}`);
    if (!ok) fail++;
  } else { line('godot', 'NOT FOUND: set GODOT_BIN or pass --godot <exe> (import/bank/mix/decoding need it)'); fail++; }
  const browser = findBrowser(opt.browser);
  line('browser', browser ?? 'not found: contact sheets fall back to a pure-Node raster sheet; audition pages open in any browser');
  const tools = detectRefTools();
  line('ref_tools', `adb=${tools.adb ? 'ok' : 'no'} · vgmstream=${tools.vgmstream ? 'ok' : 'no'} · ffmpeg=${tools.ffmpeg ? 'ok' : 'no'} · python=${tools.python ? (tools.unityPy ? 'ok+UnityPy' : 'ok') : 'no'} (pure-Node APK/PCK/WAV/Ogg carving always works)`);
  const refs = listRefs();
  line('refs', refs.length ? `${refs.length} reference game(s): ${refs.map((r) => `${r.slug}(${r.analyzedCount})`).join(', ')}` : 'none yet (audio ref extract <game.apk> --as <slug>)');
  line('cache', cacheDir());
  for (const n of KEY_NAMES) {
    const src = keySource(n);
    if (src) line('key', `${n} ${mask(getKey(n))} (${src})`);
  }
  for (const [id, src] of Object.entries(SOURCES)) {
    const a = src.available();
    let status = a.ok ? 'ok' : `off: ${a.why}`;
    if (a.ok && src.check && !opt.offline && id === 'freesound') {
      try { const c = await src.check(); status = c.search ? `ok (${c.token})` : `NOT ANSWERING ${c.why ?? ''}`; } catch (e) { status = `NOT ANSWERING: ${e.message}`; }
    } else if (a.ok && id === 'synth') status = `ok (${(await src.check()).presets} presets: modern + retro, offline)`;
    else if (a.ok && id === 'wikimedia') status = 'ok (public API, CC0/CC-BY, no key needed)';
    else if (id === 'pack') {
      const p = listPacks();
      const total = p.reduce((s, x) => s + x.count, 0);
      const tagged = p.reduce((s, x) => s + (x.tagged ?? 0), 0);
      status = p.length ? `${p.length} pack(s), ${total} sounds (${tagged} ear-tagged): ${p.map((x) => `${x.id}(${x.count})`).join(', ')}` : status;
    }
    if (!a.ok) notes++;
    line('source', `${id.padEnd(9)} ${status}`);
  }
  if (!getKey('FREESOUND_API_KEY')) line('NOTE', 'Freesound search is off until you add a key: audio keys set FREESOUND_API_KEY <key> (free at https://freesound.org/apiv2/apply/); originals also need FREESOUND_CLIENT_ID + audio freesound login');
  line('source', 'file      ok (adopt any local WAV/Ogg/MP3: audio fetch <file> --license --author --url)');
  say(`AUDIO RESULT ${fail ? 'FAIL' : 'PASS'}${notes ? ` (${notes} optional source(s) off)` : ''}`);
  return fail ? EXIT.SETUP : EXIT.OK;
}
