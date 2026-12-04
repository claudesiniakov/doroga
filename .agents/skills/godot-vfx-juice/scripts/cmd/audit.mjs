// audit: every effect scene in the project (headless inventory) against the profile budgets and the
// known traps, plus the lint rules. A table, the problems ranked, and what to measure next.
//   fx audit [--json]
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, line, readJson, posix, Checks } from '../lib/util.mjs';
import { budgetFor, walkProject, absToRes, workDir } from '../lib/project.mjs';
import { prepare, tool } from '../lib/ctx.mjs';

export async function run(opt) {
  const ctx = await prepare(opt);
  const { info, profile } = ctx;
  const budget = budgetFor(profile, info);
  const compat = info.renderer === 'gl_compatibility';
  const scenes = [];
  for (const f of walkProject(info.root, { exts: ['.tscn'] })) {
    try { if (statSync(f).size > 8 << 20) continue; } catch { continue; }
    if (/type="(GPUParticles2D|GPUParticles3D|CPUParticles2D|CPUParticles3D)"/.test(readFileSync(f, 'utf8'))) scenes.push(absToRes(info.root, f));
  }
  line('AUDIT', `${scenes.length} scene(s) with particles; tier ${budget.tier}, renderer ${info.renderer}`);
  const c = new Checks();
  if (scenes.length) {
    const out = workDir(info.root, 'audit.json');
    const r = await tool(ctx, 'audit', ['--scenes', scenes.join(','), '--out', out], { opt });
    if (r.code !== 0) return r.code;
    const data = readJson(out);
    const pad = (s, n) => String(s).padEnd(n).slice(0, n);
    line('TABLE', `${pad('scene', 34)} ${pad('emit', 4)} ${pad('parts', 5)} ${pad('life', 5)} ${pad('free', 9)} ${pad('vis', 7)} ${pad('tex', 4)} problems`);
    for (const s of data.scenes) {
      if (s.error) { c.fail('scene.load', `${s.scene}: ${s.error}`); continue; }
      const em = s.emitters;
      const parts = em.reduce((a, e) => a + e.amount, 0);
      const life = Math.max(0, ...em.map((e) => e.lifetime));
      const oneShot = em.some((e) => e.one_shot);
      const isFx = /vfx_effect_(2d|3d)\.gd$/.test(s.root_script);
      const free = isFx ? (s.looping ? 'loop' : 'auto') : s.finished_connected ? 'signal' : oneShot ? 'NONE' : 'loop?';
      const visDefault = em.filter((e) => e.visibility_default).length;
      const texMax = Math.max(0, ...em.map((e) => e.texture_px ?? 0));
      const probs = [];
      if (free === 'NONE') probs.push('one-shot never freed');
      if (parts > (budget.particles_per_effect ?? 400)) probs.push(`${parts} > ${budget.particles_per_effect} particles`);
      if (em.length > (budget.layers_per_effect ?? 8)) probs.push(`${em.length} emitters > ${budget.layers_per_effect}`);
      if (texMax > (budget.texture_max ?? 512)) probs.push(`texture ${texMax}px > ${budget.texture_max}`);
      if (visDefault) probs.push(`${visDefault} default visibility box`);
      if (compat && em.some((e) => e.trail)) probs.push('trails on Compatibility');
      if (em.some((e) => e.preprocess > 3)) probs.push('preprocess > 3 s');
      if (em.some((e) => e.cpu)) probs.push('CPUParticles');
      if (em.some((e) => e.emitting && e.one_shot)) probs.push('one-shot saved emitting=true (plays on instantiate)');
      line('TABLE', `${pad(s.scene.replace('res://', ''), 34)} ${pad(em.length, 4)} ${pad(parts, 5)} ${pad(life.toFixed(2), 5)} ${pad(free, 9)} ${pad(visDefault ? 'DEFAULT' : 'set', 7)} ${pad(texMax, 4)} ${probs.join('; ') || '-'}`);
      if (free === 'NONE') c.fail('cleanup.leak', `${s.scene}: one-shot emitters, no script, no finished connection - leaks a node per spawn`);
      if (compat && em.some((e) => e.trail)) c.fail('compat.trails', `${s.scene}: trail_enabled on Compatibility (not supported)`);
      if (parts > (budget.particles_per_effect ?? 400) * 1.5) c.fail('budget.particles', `${s.scene}: ${parts} particles`);
      else if (parts > (budget.particles_per_effect ?? 400)) c.warn('budget.particles', `${s.scene}: ${parts} particles`);
      if (texMax > (budget.texture_max ?? 512)) c.warn('budget.texture', `${s.scene}: ${texMax}px texture`);
      if (visDefault) c.warn('bounds.default', `${s.scene}: ${visDefault} emitter(s) with the default visibility box - fx measure ${s.scene} checks for pops`);
    }
  }
  // lint over the project (same rules as fx lint)
  const lint = await import('./lint.mjs');
  const origLog = console.log;
  const captured = [];
  console.log = (s) => captured.push(String(s));
  try { await lint.run({ ...opt, _: [] }); } finally { console.log = origLog; }
  for (const l of captured) {
    const m = l.match(/^FX LINT (ERROR|WARN|INFO) (\S+) (.*)$/);
    if (!m) continue;
    if (m[1] === 'ERROR') c.fail(`lint.${m[2]}`, m[3]);
    else if (m[1] === 'WARN') c.warn(`lint.${m[2]}`, m[3]);
    else c.info(`lint.${m[2]}`, m[3]);
  }
  if (!c.items.length) c.pass('audit', 'no problems found statically');
  line('NEXT', 'fx measure <scene> for each effect the player sees often (numbers: flashes, overdraw, compilations, leaks); fx film <scene> to look at them');
  return c.finish(`audit ${scenes.length} effect scene(s)`);
}
