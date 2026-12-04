// lint: VFX + juice traps in scripts (.gd/.cs) and scenes (.tscn/.tres), rule table like godot-lint.mjs.
//   fx lint [paths...] [--json]     default: the whole project (addons/ skipped)
// Lines: "FX LINT <level> <id> path:line: message", last line FX RESULT. Exit 2 when an error-level rule fires.
import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { EXIT, line, posix } from '../lib/util.mjs';
import { requireProject, loadProfile, budgetFor, walkProject } from '../lib/project.mjs';

// [id, level, lang ('gd'|'cs'|'*'|'tscn'), regex, message]  - line rules
const RULES = [
  ['emitting-restart', 'warn', 'gd', /\.emitting\s*=\s*true\b/, 'emitting = true does not restart a one-shot that already finished: call restart() (and wait for `finished` before restarting a live one)'],
  ['emitting-restart', 'warn', 'cs', /\.Emitting\s*=\s*true\b/, 'Emitting = true does not restart a one-shot that already finished: call Restart()'],
  ['amount-runtime', 'warn', 'gd', /\.amount\s*=(?!=)/, 'changing amount at runtime restarts the system (live particles vanish): use amount_ratio (4.2+)'],
  ['amount-runtime', 'warn', 'cs', /\.Amount\s*=(?!=)/, 'changing Amount at runtime restarts the system: use AmountRatio (4.2+)'],
  ['shake-white-noise', 'info', '*', /(offset|h_offset|v_offset|Offset)\s*[+]?=.*rand[fi]?_?range\s*\(|(offset|Offset)\s*=.*GD\.Randf/, 'per-frame random offset = white-noise jitter: use smooth noise + trauma^2 (Eiserloh) - Juice.shake()'],
  ['cpu-particles', 'info', '*', /\bCPUParticles(2D|3D)\.new\(\)|new\s+CPUParticles(2D|3D)\s*\(/, 'CPUParticles get no new features; use GPUParticles unless you target devices without GPU particle support'],
  ['raw-screen-flash', 'warn', '*', /(tween_property|TweenProperty)\(\s*[\w.$]*(flash|Flash|FLASH|whiteout|Whiteout)\w*\s*,\s*"(modulate:a|color:a|modulate|color)"/,'hand-made full-screen flash: rate-limit (<= 3/s), cap the luminance jump, avoid saturated red (WCAG 2.3.1) - or Juice.screen_flash()'],
];
const SCENE_RULES = [
  ['preprocess-huge', 'warn', /^preprocess\s*=\s*([\d.]+)/, (m) => Number(m[1]) > 3, (m) => `preprocess ${m[1]} s is simulated on every spawn/restart (expensive); prefer <= 2 s or a looping effect that is already running`],
];

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const budget = budgetFor(profile, info);
  const compat = info.renderer === 'gl_compatibility' || info.rendererMobile === 'gl_compatibility';
  const roots = opt._.length ? opt._.map((p) => (p.startsWith('res://') ? join(info.root, p.slice(6)) : p)) : [info.root];
  const files = [];
  for (const r of roots) {
    if (!existsSync(r)) { line('WARN', `not found: ${r}`); continue; }
    if (statSync(r).isDirectory()) for (const f of walkProject(r, { exts: ['.gd', '.cs', '.tscn', '.tres'] })) files.push(f);
    else files.push(r);
  }
  const findings = [];
  const add = (level, id, file, ln, msg) => findings.push({ level, id, file: posix(relative(info.root, file)), line: ln, msg });
  const projectText = { shake: [], shakeSetting: false, flash: [], flashSetting: false, particles: [], warmup: false, juiceUsed: false };
  for (const f of files) {
    let text;
    try { text = readFileSync(f, 'utf8'); } catch { continue; }
    const ext = extname(f);
    const lines = text.split(/\r?\n/);
    if (ext === '.gd' || ext === '.cs') {
      const lang = ext === '.gd' ? 'gd' : 'cs';
      lines.forEach((l, i) => {
        const code = lang === 'gd' ? l.replace(/#.*$/, '') : l.replace(/\/\/.*$/, '');
        if (!code.trim()) return;
        for (const [id, level, lg, re, msg] of RULES) if ((lg === '*' || lg === lang) && re.test(code)) add(level, id, f, i + 1, msg);
        if (compat && /\bemit_particle\s*\(|\.EmitParticle\s*\(/.test(code)) add('error', 'emit-particle-compat', f, i + 1, 'emit_particle() is Forward+/Mobile only - it does nothing on the Compatibility renderer');
      });
      // hitstop with a scaled timer: the classic "game stays frozen" bug
      const tsLow = lines.map((l, i) => [l, i]).filter(([l]) => /(Engine\.time_scale|Engine\.TimeScale)\s*=\s*0*\.?\d*/.test(l) && /=\s*(0(\.\d+)?|\.\d+)\s*;?\s*(#.*)?$/.test(l.replace(/\/\/.*$/, '')));
      if (tsLow.length) {
        lines.forEach((l, i) => {
          const m = l.match(/create_timer\s*\(([^()]*)\)/) || l.match(/CreateTimer\s*\(([^()]*)\)/);
          if (m && m[1].split(',').length < 4) add('error', 'time-scale-timer', f, i + 1, 'this timer is scaled by Engine.time_scale, which this file sets near 0: it fires late or never and the game stays frozen. Use create_timer(t, true, false, true) (ignore_time_scale) or Juice.hitstop()');
        });
        const restores = lines.some((l) => /(Engine\.time_scale|Engine\.TimeScale)\s*=\s*(1(\.0*)?\b|[A-Za-z_][\w.]*)/.test(l));
        if (!restores) add('warn', 'time-scale-no-restore', f, tsLow[0][1] + 1, 'sets Engine.time_scale below 1 but never sets it back in this file: guarantee the restore (pause, scene change, overlapping calls) or use Juice.hitstop()');
      }
      if (/\b(trauma|camera_shake|screen_shake|shake\s*\()/i.test(text) && !/addons[\\/]juice_kit/.test(f)) projectText.shake.push(posix(relative(info.root, f)));
      if (/Juice\.(shake|hit|hitstop|flash|spawn)/.test(text)) projectText.juiceUsed = true;
      if (/shake_?scale|reduce_?motion|JuiceSettings\.set_|screen_?shake_?enabled|camera_?shake_?enabled/i.test(text) && !/addons[\\/]juice_kit/.test(f)) projectText.shakeSetting = true;
      if (/screen_flash|ScreenFlash|Juice\.flash|flash_amount/.test(text) && !/addons[\\/]juice_kit/.test(f)) projectText.flash.push(posix(relative(info.root, f)));
      if (/flash_?scale|JuiceSettings\.set_flash|reduce_?flash|flashes_?enabled|photosensitiv/i.test(text) && !/addons[\\/]juice_kit/.test(f)) projectText.flashSetting = true;
      if (/VfxWarmup/.test(text) && !/addons[\\/]juice_kit/.test(f)) projectText.warmup = true;
    } else {
      const isParticles = /type="(GPUParticles2D|GPUParticles3D|CPUParticles2D|CPUParticles3D)"/.test(text);
      if (/VfxWarmup|vfx_warmup\.gd/.test(text)) projectText.warmup = true;
      if (!isParticles) continue;
      projectText.particles.push(posix(relative(info.root, f)));
      lines.forEach((l, i) => {
        for (const [id, level, re, cond, msg] of SCENE_RULES) { const m = l.match(re); if (m && cond(m)) add(level, id, f, i + 1, msg(m)); }
        if (compat && /^trail_enabled\s*=\s*true/.test(l)) add('error', 'trails-compat', f, i + 1, 'particle trails are not supported on the Compatibility renderer (renderers doc): the trail is silently missing');
        const am = l.match(/^amount\s*=\s*(\d+)/);
        if (am && Number(am[1]) > (budget.particles_per_effect ?? 400)) add('warn', 'amount-budget', f, i + 1, `amount ${am[1]} > ${budget.particles_per_effect} particles per effect (${budget.tier} budget)`);
        if (compat && /GPUParticlesCollisionSDF3D/.test(l)) add('error', 'sdf-collision-compat', f, i + 1, '3D SDF particle collision is not supported on Compatibility');
      });
      // one-shot root without a way to free itself
      const rootLine = lines.find((l) => /^\[node name="[^"]+" type="[^"]+"\]$/.test(l) && !/parent=/.test(l));
      if (rootLine && /type="GPUParticles(2D|3D)"/.test(rootLine)) {
        const rootBlock = text.split(/\n\[/)[0] + '\n' + (text.split(rootLine)[1] ?? '').split(/\n\[/)[0];
        const oneShot = /^one_shot\s*=\s*true/m.test(rootBlock);
        const hasScript = /^script\s*=/m.test(rootBlock);
        const freed = /\[connection signal="finished"/.test(text);
        const autostart = !/^emitting\s*=\s*false/m.test(rootBlock);
        if (oneShot && !hasScript && !freed) add('warn', 'one-shot-no-free', f, lines.indexOf(rootLine) + 1, 'one-shot particle scene with no script and no `finished` connection: every spawn leaks a node. Use a VfxEffect root (fx make) or connect finished -> queue_free');
        else if (oneShot && !hasScript && freed && autostart) add('warn', 'finished-autostart', f, lines.indexOf(rootLine) + 1, 'one-shot that auto-starts (emitting = true saved) with finished -> queue_free: in 4.7.1 `finished` is never emitted for an auto-started one-shot instanced at runtime, so it never frees. Save emitting = false and call restart() after add_child (VfxEffect does)');
      }
      for (const [i, l] of lines.entries()) {
        if (/type="GPUParticles3D"/.test(l)) {
          const block = lines.slice(i + 1, lines.findIndex((x, k) => k > i && x.startsWith('[')) >>> 0 || lines.length).join('\n');
          if (!/visibility_aabb\s*=/.test(block)) add('info', 'default-visibility-aabb', f, i + 1, 'default visibility_aabb (+-4 m): if particles travel further they cull/pop at screen edges - fx make generates one; fx measure checks it');
        }
      }
    }
  }
  // project-level rules
  if ((projectText.shake.length || projectText.juiceUsed) && !projectText.shakeSetting) add('warn', 'no-shake-setting', join(info.root, 'project.godot'), 0, `camera shake used (${projectText.shake.slice(0, 3).join(', ') || 'Juice'}) but no player setting to scale/disable it (XAG 117): wire JuiceSettings.set_shake_scale / set_reduce_motion to the options menu`);
  if ((projectText.flash.length || projectText.juiceUsed) && !projectText.flashSetting) add('warn', 'no-flash-setting', join(info.root, 'project.godot'), 0, 'flashes used but no player flash setting (XAG 118): wire JuiceSettings.set_flash_scale to the options menu');
  if (projectText.particles.length && !projectText.warmup) add('warn', 'no-warmup', join(info.root, 'project.godot'), 0, `${projectText.particles.length} particle scene(s) and no VfxWarmup: 2D drawing and script-spawned particles stutter on first use even with ubershaders (4.4) / shader baker (4.5) - warm them up during loading`);
  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level] || a.file.localeCompare(b.file) || a.line - b.line);
  if (opt.json) console.log(JSON.stringify(findings, null, 1));
  else for (const x of findings) line('LINT', `${x.level.toUpperCase()} ${x.id} ${x.file}${x.line ? ':' + x.line : ''}: ${x.msg}`);
  const n = (lv) => findings.filter((x) => x.level === lv).length;
  const res = n('error') ? 'FAIL' : n('warn') ? 'WARN' : 'PASS';
  line('RESULT', `${res} lint ${files.length} file(s): ${n('error')} error(s), ${n('warn')} warning(s), ${n('info')} info`);
  return n('error') ? EXIT.CHECKS : EXIT.OK;
}
