// make: build an effect scene from a recipe.
//   fx make --list
//   fx make <recipe|res://spec.vfx.json|file.json> [--name n] [--2d|--3d] [--px-per-m 64] [--view side|top]
//           [--from-template --force] [--pixel] [--film] [--measure]
// The recipe (with its palette references) is copied to res://vfx/<name>.vfx.json - the source of truth:
// edit that spec and run `fx make <name>` again; never hand-edit the generated .tscn.
// Output: res://vfx/<name>.tscn (3D) and/or res://vfx/<name>_2d.tscn (2D).
import { existsSync } from 'node:fs';
import { EXIT, die, line, writeJson, readJson, posix, Checks } from '../lib/util.mjs';
import { resToAbs, workDir, guessDimension, budgetFor } from '../lib/project.mjs';
import { prepare, tool } from '../lib/ctx.mjs';
import { listRecipes, findRecipe, resolvePalette, validateRecipe, cleanRecipe } from '../lib/recipes.mjs';

export async function run(opt) {
  if (opt.list) {
    for (const r of listRecipes()) line('RECIPE', `${r.name.padEnd(16)} ${r.kind.padEnd(8)} ${r.dims.join('+').padEnd(6)} ${r.status === 'verified' ? '' : `[${r.status}] `}${r.title}${r.notes ? ' - ' + r.notes : ''}`);
    line('RESULT', `PASS ${listRecipes().length} recipes`);
    return EXIT.OK;
  }
  const ref = opt._[0];
  if (!ref) die(EXIT.ARGS, 'usage: fx make <recipe> [--name n] [--2d|--3d]  (fx make --list)');
  const ctx = await prepare(opt);
  const { info, profile } = ctx;
  const outDir = (profile.output?.dir ?? 'res://vfx').replace(/\/$/, '');
  const found = findRecipe(info.root, ref, outDir, { fromTemplate: !!opt['from-template'] });
  const raw = found.recipe;
  const problems = validateRecipe(cleanRecipe(raw));
  if (problems.length) die(EXIT.ARGS, `recipe ${ref}: ${problems.join('; ')}`);
  const baseName = String(opt.name && opt.name !== true ? opt.name : raw.name);
  // spec: the project's editable copy (palette references kept, so a palette change re-colours on rebuild)
  const specRes = `${outDir}/${baseName}.vfx.json`;
  const specAbs = resToAbs(info.root, specRes);
  if (!found.own) {
    if (existsSync(specAbs) && !opt.force) die(EXIT.ARGS, `${specRes} exists (the project's edited spec). Rebuild it with: fx make ${baseName}  - or overwrite from the template with --from-template --force`);
    writeJson(specAbs, { ...raw, name: baseName });
    line('SPEC', `${specRes} (edit this, then fx make ${baseName})`);
  } else line('SPEC', `building from ${posix(found.source)}`);
  const { recipe, missing } = resolvePalette(cleanRecipe({ ...raw, name: baseName }), profile.palette ?? {});
  if (missing.length) line('WARN', `palette keys not in the profile (white used): ${missing.join(', ')}`);
  // which dimensions
  const rdims = recipe.dims ?? ['3d', '2d'];
  let dims;
  if (opt['2d'] || opt['3d']) dims = [opt['3d'] && '3d', opt['2d'] && '2d'].filter(Boolean);
  else {
    let pd = profile.dimension && profile.dimension !== 'auto' ? profile.dimension : guessDimension(info.root);
    if (pd === 'unknown') pd = '3d';
    dims = pd === 'both' ? ['3d', '2d'] : [pd];
    dims = dims.filter((d) => rdims.includes(d));
    if (!dims.length) dims = [rdims[0]];
  }
  for (const d of dims) if (!rdims.includes(d)) die(EXIT.ARGS, `recipe ${recipe.name} is ${rdims.join('+')} only (asked for ${d})`);
  const resolvedFile = workDir(info.root, 'make', `${baseName}.resolved.json`);
  writeJson(resolvedFile, recipe);
  const renderer = profile.renderer && profile.renderer !== 'auto' ? profile.renderer : info.renderer;
  const budget = budgetFor(profile, info);
  const made = [];
  let worst = EXIT.OK;
  for (const d of dims) {
    const out = d === '2d' && !(opt.name && opt.name !== true && dims.length === 1) ? `${outDir}/${baseName}_2d.tscn` : `${outDir}/${baseName}.tscn`;
    const report = workDir(info.root, 'make', `${baseName}_${d}.report.json`);
    const args = ['--recipe', resolvedFile, '--out', out, '--dim', d, '--renderer', renderer, '--report', report,
      '--px-per-m', String(opt['px-per-m'] ?? profile.px_per_m ?? 64), '--view', String(opt.view ?? profile.view_2d ?? 'side'),
      '--textures', profile.textures?.dir ?? 'res://vfx/textures'];
    if (opt.pixel || profile.textures?.filter === 'nearest' || profile.style?.family === 'pixel') args.push('--pixel');
    const r = await tool(ctx, 'make', args, { opt });
    if (r.code !== 0) return r.code;
    made.push(out);
    // static budget gates (the real numbers come from fx measure)
    const rep = readJson(report, null);
    if (rep) {
      const c = new Checks();
      const ppe = budget.particles_per_effect ?? 400;
      c[rep.particles_total > ppe * 1.5 ? 'fail' : rep.particles_total > ppe ? 'warn' : 'pass']('budget.particles', `${rep.particles_total} particles max alive (budget ${ppe}, tier ${budget.tier})`);
      const lpe = budget.layers_per_effect ?? 8;
      c[rep.layer_count > lpe ? 'warn' : 'pass']('budget.layers', `${rep.layer_count} emitters = ${rep.draw_passes} draw call(s) + material changes (budget ${lpe})`);
      if (!rep.looping && (recipe.kind ?? 'one_shot') === 'one_shot') {
        const cat = recipe.category ?? '';
        const lim = ['hit', 'muzzle', 'pickup', 'ui', 'number'].includes(cat) ? budget.hit_duration_s ?? 0.6 : budget.big_duration_s ?? 2.5;
        c[rep.duration > lim * 1.5 ? 'warn' : 'pass']('timing.duration', `${rep.duration.toFixed(2)} s to the last particle (${cat || 'effect'} target <= ${lim} s: short effects keep the screen readable)`);
      }
      if (c.worst === 'FAIL') worst = EXIT.CHECKS;
    }
  }
  if (opt.film || opt.measure) {
    for (const m of made) {
      const sub = await import(opt.measure ? './measure.mjs' : './film.mjs');
      const code = await sub.run({ ...opt, _: [m] });
      if (code !== 0) worst = code;
    }
  }
  line('NEXT', `fx film ${made[0]}  (look at the sheet)  ->  fx measure ${made[0]}`);
  line('RESULT', `${worst === EXIT.OK ? 'PASS' : 'FAIL'} made ${made.join(', ')}`);
  return worst;
}
