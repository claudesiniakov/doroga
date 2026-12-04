// profile: the project's VFX profile (docs/art/vfx-profile.json) and its runtime copy (juice_config.tres).
//   fx profile show                     resolved profile (template defaults + project file)
//   fx profile init [--style stylized|toon|pixel|realistic] [--tier desktop|mobile|web] [--force]
//   fx profile apply                    write res://vfx/juice_config.tres from the profile
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, die, line, say, readJson, writeJson, posix } from '../lib/util.mjs';
import { requireProject, loadProfile, PROFILE_CANDIDATES, PROFILE_TEMPLATE, guessDimension, discoverPalette } from '../lib/project.mjs';
import { writeJuiceConfig } from '../lib/ctx.mjs';

const STYLE = {
  stylized: {},
  toon: { juice: { shake: { frequency_hz: 18 } } },
  pixel: { textures: { filter: 'nearest' }, juice: { shake: { max_offset_px: 6, max_roll_deg: 0 } } },
  realistic: { juice: { shake: { max_angle_deg: 1.0, max_roll_deg: 1.0, frequency_hz: 12 } } },
};

export async function run(opt) {
  const sub = opt._[0] ?? 'show';
  const info = requireProject(opt);
  if (sub === 'show') {
    const { profile, path, exists } = loadProfile(info.root, opt.profile);
    line('PROFILE', exists ? posix(path) : '(none: template defaults; fx profile init)');
    say(JSON.stringify(profile, null, 2));
    line('RESULT', 'PASS profile show');
    return EXIT.OK;
  }
  if (sub === 'apply') {
    const { profile, exists } = loadProfile(info.root, opt.profile);
    if (!exists) line('WARN', 'no project profile - applying template defaults');
    const w = writeJuiceConfig(info.root, profile);
    line('APPLY', w ? `wrote ${w}` : 'juice_config.tres already up to date');
    line('RESULT', 'PASS profile apply');
    return EXIT.OK;
  }
  if (sub === 'init') {
    const style = String(opt.style ?? 'stylized');
    if (!STYLE[style]) die(EXIT.ARGS, `unknown style ${style}: ${Object.keys(STYLE).join(', ')} (pick the closest; describe the rest in style.notes)`);
    const target = join(info.root, opt.profile && opt.profile !== true ? opt.profile : PROFILE_CANDIDATES[0]);
    if (existsSync(target) && !opt.force) die(EXIT.ARGS, `${posix(target)} exists (edit it, or --force to overwrite)`);
    const tpl = readJson(PROFILE_TEMPLATE);
    const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object' && !Array.isArray(v)) a[k] = merge(a[k] ?? {}, v); else a[k] = v; } return a; };
    const p = merge(tpl, STYLE[style]);
    p.style.family = style;
    p.renderer = info.renderer;
    const dim = guessDimension(info.root);
    p.dimension = dim === 'unknown' ? 'auto' : dim;
    if (opt.tier) p.budgets.tier = String(opt.tier);
    else p.budgets.tier = info.renderer === 'forward_plus' ? 'desktop' : 'mobile';
    // colours other skills already decided: keep the gameplay-coded ones, add the art palette as accents
    const pal = discoverPalette(info.root);
    const used = [];
    for (const c of pal) {
      const k = c.name.toLowerCase();
      const map = [['enemy', 'enemy'], ['danger', 'enemy'], ['error', 'enemy'], ['friend', 'friendly'], ['ally', 'friendly'], ['heal', 'heal'], ['success', 'heal'], ['gold', 'gold'], ['coin', 'gold'], ['accent', 'accent'], ['primary', 'accent'], ['magic', 'magic'], ['mana', 'magic']];
      const hit = map.find(([needle]) => k.includes(needle));
      if (hit && !used.includes(hit[1])) { p.palette[hit[1]] = c.hex; used.push(hit[1]); line('PALETTE', `${hit[1]} = ${c.hex} (from ${c.from}: ${c.name})`); }
    }
    if (pal.length && !used.length) line('PALETTE', `${pal.length} project colour(s) found in ${pal[0].from}; none named for gameplay roles - map them by hand in palette`);
    delete p.$comment;
    p.$comment = 'VFX profile for the godot-vfx-juice skill. Every key optional (defaults: skill templates/vfx-profile.example.json). After editing: fx profile apply.';
    writeJson(target, p);
    line('WROTE', `${posix(target)} (style ${style}, renderer ${info.renderer}, dimension ${p.dimension}, tier ${p.budgets.tier})`);
    const w = writeJuiceConfig(info.root, loadProfile(info.root, opt.profile).profile);
    if (w) line('WROTE', w);
    line('RESULT', 'PASS profile init');
    return EXIT.OK;
  }
  die(EXIT.ARGS, 'usage: fx profile show | init [--style s] [--tier t] [--force] | apply');
}
