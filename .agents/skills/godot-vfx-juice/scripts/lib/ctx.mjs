// ctx.mjs - one place that turns CLI options into "project + Godot + addon ready", and runs addon tools.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, FxError, line, posix, timestamp } from './util.mjs';
import { requireProject, loadProfile, workDir, resToAbs } from './project.mjs';
import { requireGodot, ensureAddon, importProject, classesKnown, dropFsCache, runTool } from './godot.mjs';
import { ensureTextures, TEXTURE_NAMES } from './textures.mjs';

/** Project info + profile + godot, addon installed and its classes registered. */
export async function prepare(opt, { needGodot = true, importIfChanged = true } = {}) {
  const info = requireProject(opt);
  const prof = loadProfile(info.root, opt.profile);
  if (!needGodot) return { info, ...prof };
  const godot = requireGodot(info, opt.godot);
  const addon = ensureAddon(info.root, { force: !!opt['force-addon'] });
  if (addon.changed) line('SETUP', `addon ${addon.status} -> ${posix(join(info.root, 'addons', 'juice_kit'))}`);
  // textures every recipe may use (generated, never overwritten)
  const texDir = resToAbs(info.root, (prof.profile.textures?.dir ?? 'res://vfx/textures'));
  const tex = ensureTextures(texDir, TEXTURE_NAMES);
  if (tex.written.length) line('SETUP', `textures generated: ${tex.written.length} -> ${posix(texDir)}`);
  const cfg = writeJuiceConfig(info.root, prof.profile, { onlyIfMissing: true });
  if (cfg) line('SETUP', `wrote ${cfg}`);
  if ((addon.changed || tex.written.length || cfg || !classesKnown(info.root)) && importIfChanged) await reimport(info.root, godot);
  return { info, ...prof, godot, texDir };
}

export async function reimport(root, godot) {
  dropFsCache(root);
  const r = importProject(godot, root, { timeoutMs: 600000 });
  for (const e of r.errors.slice(0, 12)) line('GODOT', e);
  line('SETUP', `import ${r.ok ? 'ok' : 'FAILED'} (${r.seconds.toFixed(1)} s)`);
  if (!r.ok) throw new FxError(r.timedOut ? EXIT.TIMEOUT : EXIT.ENGINE, 'godot --import failed');
  if (!classesKnown(root)) throw new FxError(EXIT.SETUP, 'juice_kit classes not registered after import (see .godot/juice_kit/*.log)');
  return r;
}

/** Run an addon tool. windowed tools get --fixed-fps (exact frame timing) and optional --rendering-method. */
export async function tool(ctx, name, args, { windowed = false, fps = null, renderer = null, timeoutMs = 240000, echo = true, opt = {} } = {}) {
  const godotArgs = [];
  if (fps) godotArgs.push('--fixed-fps', String(fps));
  if (renderer) godotArgs.push('--rendering-method', renderer);
  return runTool(ctx.godot, ctx.info.root, name, args, {
    windowed, godotArgs, timeoutMs, echo, hideResult: true, verbose: !!opt.verbose,
    logFile: join(workDir(ctx.info.root, 'logs'), `${name}.log`),
  });
}

export const outDir = (ctx, kind, name) => {
  const d = workDir(ctx.info.root, kind, `${name}_${timestamp()}`);
  mkdirSync(d, { recursive: true });
  return d;
};

/** res:// path of an effect from a name or path ("hit_spark" -> res://vfx/hit_spark.tscn). */
export function resolveEffect(ctx, ref, { prefer2d = false } = {}) {
  if (!ref || ref === true) throw new FxError(EXIT.ARGS, 'which effect? pass a res:// scene path or a name in res://vfx/');
  const s = String(ref);
  if (s.startsWith('res://')) {
    if (!existsSync(resToAbs(ctx.info.root, s))) throw new FxError(EXIT.ARGS, `no such scene ${s}`);
    return s;
  }
  const dir = (ctx.profile.output?.dir ?? 'res://vfx').replace(/\/$/, '');
  const cands = prefer2d ? [`${dir}/${s}_2d.tscn`, `${dir}/${s}.tscn`] : [`${dir}/${s}.tscn`, `${dir}/${s}_2d.tscn`];
  for (const c of cands) if (existsSync(resToAbs(ctx.info.root, c))) return c;
  throw new FxError(EXIT.ARGS, `no effect "${s}" (looked for ${cands.join(', ')}); make it first: fx make ${s}`);
}

// ------------------------------------------------------------------ juice_config.tres from the profile
const fnum = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const gd = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
function gdColor(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(String(hex));
  if (!m) return 'Color(1, 1, 1, 1)';
  const c = [m[1], m[2], m[3]].map((h) => (parseInt(h, 16) / 255).toFixed(3));
  return `Color(${c.join(', ')}, 1)`;
}

/** Write res://vfx/juice_config.tres (the runtime-relevant part of the profile). */
export function writeJuiceConfig(root, profile, { onlyIfMissing = false } = {}) {
  const outRes = `${(profile.output?.dir ?? 'res://vfx').replace(/\/$/, '')}/juice_config.tres`;
  const abs = resToAbs(root, outRes);
  if (onlyIfMissing && existsSync(abs)) return null;
  const j = profile.juice ?? {};
  const sh = j.shake ?? {};
  const hs = j.hitstop ?? {};
  const acc = profile.accessibility ?? {};
  const presets = j.presets ?? {};
  const numbers = profile.numbers ?? {};
  const pal = profile.palette ?? {};
  const presetTxt = Object.entries(presets).map(([k, p]) =>
    `"${k}": {"trauma": ${gd(fnum(p.trauma, 0))}, "hitstop_frames": ${Math.round(fnum(p.hitstop_frames, 0))}, "flash": ${p.flash === false ? 'false' : 'true'}, "flash_duration": ${gd(fnum(p.flash_duration, 0.35))}, "knockback_px": ${gd(fnum(p.knockback_px, 0))}, "knockback_m": ${gd(fnum(p.knockback_m, 0))}}`).join(', ');
  const nc = { normal: pal.number_normal ?? '#fff7e0', crit: pal.number_crit ?? '#ff9e26', heal: pal.heal ?? '#73ff8c', player: pal.number_player ?? '#ff5a4d', xp: pal.number_xp ?? '#99ccff' };
  const ncTxt = Object.entries(nc).map(([k, v]) => `"${k}": ${gdColor(v)}`).join(', ');
  const txt = `[gd_resource type="Resource" script_class="JuiceConfig" load_steps=2 format=3]

[ext_resource type="Script" path="res://addons/juice_kit/runtime/juice_config.gd" id="1_cfg"]

[resource]
script = ExtResource("1_cfg")
shake_max_offset_px = ${gd(fnum(sh.max_offset_px, 18))}
shake_max_angle_deg = ${gd(fnum(sh.max_angle_deg, 2.5))}
shake_max_roll_deg = ${gd(fnum(sh.max_roll_deg, 3))}
shake_max_offset_m = ${gd(fnum(sh.max_offset_m, 0))}
shake_frequency = ${gd(fnum(sh.frequency_hz, 16))}
shake_decay = ${gd(fnum(sh.decay_per_s, 1.5))}
shake_exponent = ${gd(fnum(sh.exponent, 2))}
hitstop_time_scale = ${gd(fnum(hs.time_scale, 0.05))}
hitstop_max_ms = ${gd(fnum(hs.max_ms, 250))}
flash_max_per_s = ${Math.round(fnum(acc.flash_max_per_s, 3))}
flash_hold = ${gd(fnum(j.flash_hold, 0.1))}
screen_flash_max_alpha = ${gd(fnum(acc.screen_flash_max_alpha, 0.6))}
presets = {${presetTxt}}
default_shake_scale = ${gd(fnum(acc.shake_scale, 1))}
default_flash_scale = ${gd(fnum(acc.flash_scale, 1))}
default_reduce_motion = ${acc.reduce_motion ? 'true' : 'false'}
effects_dir = "${profile.output?.dir ?? 'res://vfx'}"
pool_size = ${Math.round(fnum(profile.runtime?.pool_size, 8))}
number_colors = {${ncTxt}}
number_font_size = ${Math.round(fnum(numbers.font_size, 40))}
number_rise = ${gd(fnum(numbers.rise_m, 0.9))}
number_duration = ${gd(fnum(numbers.duration_s, 0.75))}
`;
  mkdirSync(join(abs, '..'), { recursive: true });
  const prev = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  if (prev === txt) return null;
  writeFileSync(abs, txt, 'utf8');
  return outRes;
}
