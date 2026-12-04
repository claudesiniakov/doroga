// device: play a build on an Android phone or emulator the way a player does, and keep what was seen - the source
// for an audit of your own APK and for studying shipped games (references/device-study.md).
//   design device list                                   connected devices / emulators
//   design device shot [--name n] [--dir d]              full frame <n>.png + half-size <n>.half.png (read this one)
//   design device tap <x> <y> | hold <x> <y> [--ms 1200] | swipe <x1> <y1> <x2> <y2> [--ms 300]   (full-res px)
//   design device key back|home|enter|menu | text "<ascii>"
//   design device install <dir|apk...>                   base + splits in one install-multiple
//   design device launch|stop|clear <pkg>                start the launcher activity / force-stop / wipe data
//   design device locale <ru-RU>                         system language (emulator: needs a rootable image)
//   design device record start --file <host.webm> [--limit 1800] | record stop   emulator screen recording
//   design device frames --video <f> --out <dir> [--fps 2] [--from s] [--to s] [--ffmpeg exe]   frames for reading
//   design device mark "<what happened>" --timeline <f.jsonl> [--video <f.webm>]   timestamped note, aligned to the
//                                                        recording; --timeline on shot/tap/... logs those too
//   design device logcat [--pkg p] [--out f] [--clear]    errors and crashes (level E and above)
//   design device gfx <pkg>                               frame stats from dumpsys gfxinfo
// Common: --serial <id> (default: the only device), --adb <exe> (default: $ANDROID_SDK_ROOT/platform-tools/adb).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, appendFileSync, statSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { EXIT, line, num, posix, readJson, writeJson } from '../lib/util.mjs';
import { readPng, downscale, writePng } from '../lib/png.mjs';

function adbExe(opt) {
  if (opt.adb) return String(opt.adb);
  for (const root of [process.env.ANDROID_SDK_ROOT, process.env.ANDROID_HOME, 'C:/ASDK']) {
    const exe = root && join(root, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
    if (exe && existsSync(exe)) return exe;
  }
  return 'adb';
}

function adb(opt, args, { binary = false, check = true } = {}) {
  const pre = opt.serial ? ['-s', String(opt.serial)] : [];
  const r = spawnSync(adbExe(opt), [...pre, ...args], { maxBuffer: 1 << 28, encoding: binary ? null : 'utf8' });
  if (check && r.status !== 0) {
    const err = binary ? String(r.stderr ?? '') : r.stderr || r.stdout;
    throw new Error(`adb ${args.join(' ')}: ${String(err).trim() || r.error?.message || 'failed'}`);
  }
  return r.stdout;
}

function list(opt) {
  const rows = String(adb(opt, ['devices', '-l'])).split(/\r?\n/).slice(1).filter((l) => l.trim());
  for (const r of rows) line('DEVICE', r.trim());
  line('RESULT', rows.length ? `PASS ${rows.length} device(s)` : 'FAIL no device: start an emulator or plug a phone');
  return rows.length ? EXIT.OK : EXIT.CHECKS;
}

let shotSeq = 0;
function shot(opt) {
  const dir = resolve(String(opt.dir ?? '.design/device'));
  mkdirSync(dir, { recursive: true });
  const name = String(opt.name ?? `${Date.now()}-${shotSeq++}`);
  const full = join(dir, `${name}.png`);
  writeFileSync(full, adb(opt, ['exec-out', 'screencap', '-p'], { binary: true }));
  const img = readPng(full);
  const half = join(dir, `${name}.half.png`);
  if (img) writePng(half, downscale(img, 2));
  line('SHOT', `${posix(full)} ${img ? `${img.w}x${img.h}` : '?'}`);
  if (img) line('READ', posix(half));
  if (opt.timeline) mark({ ...opt, _: ['mark', `shot ${name}`] });
  return EXIT.OK;
}

const KEYS = { back: 4, home: 3, enter: 66, menu: 82, power: 26 };
function input(opt, kind, a) {
  const n = (i) => String(Math.round(num(a[i])));
  if (kind === 'tap') adb(opt, ['shell', 'input', 'tap', n(0), n(1)]);
  else if (kind === 'hold') adb(opt, ['shell', 'input', 'swipe', n(0), n(1), n(0), n(1), String(num(opt.ms, 1200))]);
  else if (kind === 'swipe') adb(opt, ['shell', 'input', 'swipe', n(0), n(1), n(2), n(3), String(num(opt.ms, 300))]);
  else if (kind === 'key') adb(opt, ['shell', 'input', 'keyevent', String(KEYS[a[0]] ?? a[0])]);
  else if (kind === 'text') adb(opt, ['shell', 'input', 'text', String(a[0]).replace(/ /g, '%s')]);
  line('INPUT', `${kind} ${a.join(' ')}`);
  if (opt.timeline) mark({ ...opt, _: ['mark', `${kind} ${a.join(' ')}`] });
  return EXIT.OK;
}

function install(opt, paths) {
  const files = paths.flatMap((p) => (statSync(p).isDirectory()
    ? readdirSync(p).filter((f) => f.endsWith('.apk')).map((f) => join(p, f)) : [p]));
  if (!files.length) { line('RESULT', 'FAIL no .apk files'); return EXIT.ARGS; }
  const out = adb(opt, [files.length > 1 ? 'install-multiple' : 'install', '-r', '-g', ...files], { check: false });
  line('INSTALL', `${files.length} apk(s): ${String(out).trim().split(/\r?\n/).pop()}`);
  const ok = /Success/.test(String(out));
  line('RESULT', ok ? 'PASS installed' : 'FAIL install failed - see the line above');
  return ok ? EXIT.OK : EXIT.CHECKS;
}

function app(opt, kind, pkg) {
  if (!pkg) { line('RESULT', `FAIL ${kind} <pkg>`); return EXIT.ARGS; }
  if (kind === 'launch') adb(opt, ['shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1']);
  if (kind === 'stop') adb(opt, ['shell', 'am', 'force-stop', pkg]);
  if (kind === 'clear') adb(opt, ['shell', 'pm', 'clear', pkg]);
  line('APP', `${kind} ${pkg}`);
  if (opt.timeline) mark({ ...opt, _: ['mark', `${kind} ${pkg}`] });
  return EXIT.OK;
}

function locale(opt, tag) {
  adb(opt, ['root'], { check: false });
  adb(opt, ['wait-for-device']);
  adb(opt, ['shell', 'setprop', 'persist.sys.locale', tag]);
  adb(opt, ['shell', 'setprop', 'ctl.restart', 'zygote']);
  line('LOCALE', `${tag} (zygote restarted; wait for the launcher)`);
  return EXIT.OK;
}

function record(opt, kind) {
  if (kind === 'start') {
    const file = resolve(String(opt.file ?? '.design/device/record.webm'));
    mkdirSync(dirname(file), { recursive: true });
    adb(opt, ['emu', 'screenrecord', 'start', '--time-limit', String(num(opt.limit, 1800)), file]);
    writeJson(`${file}.start.json`, { file: posix(file), wall_ms: Date.now() });
    line('RECORD', `start ${posix(file)} (emulator only; a phone: adb shell screenrecord, 180 s chunks)`);
  } else {
    adb(opt, ['emu', 'screenrecord', 'stop']);
    line('RECORD', 'stop');
  }
  return EXIT.OK;
}

function ffmpegExe(opt) {
  if (opt.ffmpeg) return String(opt.ffmpeg);
  return process.env.FFMPEG || 'ffmpeg';
}

function frames(opt) {
  const video = resolve(String(opt.video ?? ''));
  if (!opt.video || !existsSync(video)) { line('RESULT', `FAIL --video not found: ${video}`); return EXIT.ARGS; }
  const out = resolve(String(opt.out ?? join(dirname(video), basename(video).replace(/\.\w+$/, ''))));
  mkdirSync(out, { recursive: true });
  const args = ['-hide_banner', '-loglevel', 'error'];
  if (opt.from !== undefined) args.push('-ss', String(opt.from));
  if (opt.to !== undefined) args.push('-to', String(opt.to));
  args.push('-i', video, '-vf', `fps=${num(opt.fps, 2)}`, join(out, 'f%05d.png'));
  const r = spawnSync(ffmpegExe(opt), args, { encoding: 'utf8' });
  if (r.status !== 0) {
    line('RESULT', `FAIL ffmpeg: ${(r.stderr || r.error?.message || '').trim()} (install ffmpeg or pass --ffmpeg)`);
    return EXIT.SETUP;
  }
  const n = readdirSync(out).filter((f) => f.endsWith('.png')).length;
  line('FRAMES', `${n} frame(s) at ${num(opt.fps, 2)} fps -> ${posix(out)} (f00001 = ${num(opt.from, 0)} s)`);
  return EXIT.OK;
}

function mark(opt) {
  const text = opt._.slice(1).join(' ');
  const log = resolve(String(opt.timeline ?? '.design/device/timeline.jsonl'));
  mkdirSync(dirname(log), { recursive: true });
  const startFile = opt.video ? `${resolve(String(opt.video))}.start.json` : null;
  const start = startFile && existsSync(startFile) ? readJson(startFile).wall_ms : null;
  const now = Date.now();
  appendFileSync(log, JSON.stringify({ wall_ms: now, t: start ? (now - start) / 1000 : null, note: text }) + '\n');
  line('MARK', `${start ? ((now - start) / 1000).toFixed(1) + ' s ' : ''}${text}`);
  return EXIT.OK;
}

function logcat(opt) {
  if (opt.clear) { adb(opt, ['logcat', '-c']); line('LOGCAT', 'cleared'); return EXIT.OK; }
  const text = String(adb(opt, ['logcat', '-d', '*:E']));
  const rows = text.split(/\r?\n/).filter((l) => l.trim() && (!opt.pkg || l.includes(String(opt.pkg))
    || /FATAL|AndroidRuntime|DEBUG\s*:/.test(l)));
  if (opt.out) writeFileSync(resolve(String(opt.out)), rows.join('\n'));
  const fatal = rows.filter((l) => /FATAL EXCEPTION|Fatal signal|ANR in/.test(l));
  for (const r of fatal.slice(0, 10)) line('CRASH', r.trim());
  line('RESULT', fatal.length ? `FAIL ${fatal.length} crash line(s)` : `PASS ${rows.length} error line(s), no crash`);
  return fatal.length ? EXIT.CHECKS : EXIT.OK;
}

function gfx(opt, pkg) {
  const text = String(adb(opt, ['shell', 'dumpsys', 'gfxinfo', pkg]));
  for (const key of ['Total frames rendered', 'Janky frames', '50th percentile', '90th percentile', '95th percentile',
    '99th percentile']) {
    const m = text.match(new RegExp(`${key}:\\s*([^\\n]+)`));
    if (m) line('GFX', `${key}: ${m[1].trim()}`);
  }
  return EXIT.OK;
}

export async function run(opt) {
  const [sub, ...a] = opt._;
  try {
    if (!sub || sub === 'list') return list(opt);
    if (sub === 'shot') return shot(opt);
    if (['tap', 'hold', 'swipe', 'key', 'text'].includes(sub)) return input(opt, sub, a);
    if (sub === 'install') return install(opt, a);
    if (['launch', 'stop', 'clear'].includes(sub)) return app(opt, sub, a[0]);
    if (sub === 'locale') return locale(opt, a[0] ?? 'ru-RU');
    if (sub === 'record') return record(opt, a[0] === 'stop' ? 'stop' : 'start');
    if (sub === 'frames') return frames(opt);
    if (sub === 'mark') return mark(opt);
    if (sub === 'logcat') return logcat(opt);
    if (sub === 'gfx') return gfx(opt, a[0]);
  } catch (e) {
    line('RESULT', `FAIL ${e.message}`);
    return EXIT.SETUP;
  }
  line('RESULT', `FAIL unknown device command "${sub}"`);
  return EXIT.ARGS;
}
