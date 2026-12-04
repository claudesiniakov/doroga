// prompt.mjs - compile a structured, anti-slop Nano Banana (image-generator) brief
// using docs/art/art-profile.json, asset-type specs, style anchor refs, and smart chroma-key selection.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { EXIT, die, say, readJson, findProjectDir, findProfilePath, asList, posix, parseSize, num } from '../lib/util.mjs';
import { ASSET_SPECS, STYLE_FAMILIES } from '../lib/profiles.mjs';
import { pickBestChromaKey } from '../lib/color.mjs';

const CLICHE_PATTERNS = [
  { id: 'bearded_hood_wizard', rx: /\b(old|wise|bearded).{0,25}(wizard|mage|keeper|elder|sage).{0,25}(hood|robe|cloak)\b/i, hint: 'Replace generic bearded wizard with a bizarre unforgettable silhouette hook (e.g., melted wax-lantern mask, crooked brass cage, asymmetric relic).' },
  { id: 'antler_dark_knight', rx: /\b(antler|horned).{0,25}(helm|helmet|knight|warden|armor)\b/i, hint: 'Antlered dark-knight helmets are #1 AI fantasy cliché — invent a weirder world-rooted headpiece (e.g., cracked stone watchtower crown, welded brazier grate).' },
  { id: 'masked_rogue_back_sword', rx: /\b(hooded|masked).{0,25}(rogue|assassin|scout|thief)\b/i, hint: 'Generic hooded ninja/rogue — give an unmistakable broken posture, odd prop, or asymmetric scarred silhouette.' },
  { id: 'jawa_glowing_eyes', rx: /\b(hood|cloak).{0,35}(two|pair of|glowing).{0,20}(eyes|dots)\b/i, hint: 'Symmetric hood with 2 yellow glowing dots is stock AI cliché — add asymmetric distinctive details, worn textures, or stark shadow carving.' },
  { id: 'ai_buzzword_soup', rx: /\b(masterpiece|8k|hyperdetailed|trending on artstation|unreal engine|epic medieval fantasy)\b/i, hint: 'Remove AI buzzword soup — describe concrete silhouette, asymmetric flaw, limited color count, and pixel/ink craft.' },
];

export function detectClicheTropes(text = '') {
  const hits = [];
  for (const p of CLICHE_PATTERNS) {
    if (p.rx.test(text)) hits.push({ id: p.id, hint: p.hint });
  }
  return hits;
}

export function compilePromptBrief({ profile, type, subject, extra, anchors, keyOpt, sizeOpt, editSource, editFix, pixelGridOpt, maxColorsOpt }) {
  const spec = ASSET_SPECS[type];
  if (!spec) throw new Error(`Unknown asset type '${type}'. Available: ${Object.keys(ASSET_SPECS).join(', ')}`);

  const fam = STYLE_FAMILIES[profile?.style?.family] ?? STYLE_FAMILIES['hand-painted-rpg'];
  const style = profile?.style ?? { ...fam, family: 'hand-painted-rpg', perspective: 'consistent 3/4 game camera angle' };
  const palette = profile?.palette?.anchors ?? fam.palette;
  const allAnchors = [...new Set([...(profile?.anchors ?? []), ...anchors].filter(Boolean))];
  const targetSize = sizeOpt ? parseSize(sizeOpt) : { width: spec.defaultSize[0], height: spec.defaultSize[1] };

  let chroma = null;
  if (spec.cutout && keyOpt !== 'none') {
    if (!keyOpt || keyOpt === 'auto') {
      chroma = pickBestChromaKey(subject, palette);
    } else {
      const k = String(keyOpt).toLowerCase();
      const map = {
        magenta: { name: 'magenta', hex: '#FF00FF' },
        green: { name: 'green', hex: '#00FF00' },
        blue: { name: 'blue', hex: '#0000FF' },
        white: { name: 'pure white', hex: '#FFFFFF' },
        black: { name: 'pure black', hex: '#000000' },
      };
      chroma = map[k] ?? { name: k, hex: k.toUpperCase() };
    }
  }

  const lines = [];
  if (editSource) {
    lines.push(`# IMAGE-GENERATOR TARGETED EDIT BRIEF (${spec.label})`);
    lines.push(`Source image to edit: ${posix(editSource)}`);
    if (allAnchors.length) lines.push(`Style Anchor reference(s): ${allAnchors.map(posix).join(', ')}`);
    lines.push('');
    lines.push(`Edit instruction: Preserve the exact composition, silhouette, palette, brushwork, and lighting of the source image. ONLY fix: ${editFix || subject}.`);
  } else {
    lines.push(`# IMAGE-GENERATOR BRIEF — ${spec.label.toUpperCase()}`);
    if (allAnchors.length) {
      lines.push(`Style Anchor reference(s) to match strictly: ${allAnchors.map(posix).join(', ')}`);
      lines.push(`Reference instruction: Match the exact brushwork, linework weight, lighting direction, material rendering, saturation, and world craft of the attached Style Anchor reference image(s).`);
    } else if (type !== 'anchor') {
      lines.push(`WARNING: No Style Anchor locked yet! Generate a Master Style Anchor first (--type anchor) before batching assets.`);
    }
    lines.push('');
    lines.push(`Subject: ${subject}`);
    if (extra) lines.push(`Details: ${extra}`);
  }

  lines.push('');
  lines.push(`Game World & Style DNA:`);
  if (profile?.setting) lines.push(`- Setting: ${profile.setting}`);
  lines.push(`- Rendering: ${style.rendering}`);
  lines.push(`- Linework: ${style.linework}`);
  lines.push(`- Lighting: ${style.lighting}`);
  lines.push(`- Perspective: ${style.perspective}`);
  lines.push(`- Target Palette Anchors: ${palette.join(', ')}`);
  const pixelGrid = pixelGridOpt || style.pixelGrid || 0;
  const maxColors = maxColorsOpt || style.maxColors || 0;
  if (pixelGrid > 0) {
    lines.push(`- Low-Bit Pixel Economy (CRITICAL): Strictly ${pixelGrid}x${pixelGrid} chunky visible virtual pixels (large blocky hand-placed pixels like Loop Hero / Inscryption / Caves of Qud — NOT fake hi-res 128px AI pixel art!). Hard 1px ink-black shadows, crisp Bayer stipple dithering, zero smooth gradients, zero mixels.`);
  }
  if (maxColors > 0) {
    lines.push(`- Strict Palette Restraint: Use AT MOST ${maxColors} intentional flat colors total (deep ink-black negative space + 2-3 muted stone/ash tones + 1-2 stark signature accents). Zero rainbow bloat.`);
  }
  lines.push(`- Anti-Cliché Silhouette Rule: Asymmetric, weathered, unmistakable bespoke silhouette with a strange memorable focal motif. NEVER generate generic symmetrical AI RPG stock characters (no bearded hood wizard, no antlered knight helm, no glossy MMO plastic).`);

  lines.push('');
  lines.push(`Composition & Technical Contract:`);
  lines.push(`- Asset Class: ${type} (target aspect ratio ${spec.aspectRatio}, final game size ${targetSize.width}x${targetSize.height}px)`);
  lines.push(`- Framing: ${spec.framing}`);

  if (chroma) {
    lines.push(`- Background (CRITICAL FOR CLEAN CUTOUT): Place the subject on a completely flat, uniform, unlit solid ${chroma.name} (${chroma.hex}) chroma-key background with ZERO gradient, ZERO vignette, ZERO drop shadow, ZERO cast floor shadow, and ZERO bounce tint on the edges. Do NOT draw a transparency checkerboard.`);
  } else if (type === 'tile') {
    lines.push(`- Seamless Wrap (CRITICAL): All edges must wrap seamlessly horizontally and vertically with flat diffuse top-down light and zero corner darkening.`);
  }

  lines.push('');
  lines.push(`Hard Exclusions (NEVER include):`);
  lines.push(`- ZERO text, letters, numbers, runes, labels, watermarks, or signatures anywhere in the image.`);
  lines.push(`- ZERO decorative frames, UI borders, pedestals, floor discs, or fake grey-and-white checkerboards.`);
  lines.push(`- ZERO cropped limbs, weapons, handles, or edges touching the canvas border (keep comfortable margin on all 4 sides).`);
  for (const a of (style.avoid ?? [])) {
    lines.push(`- Avoid: ${a}`);
  }

  return {
    brief: lines.join('\n'),
    chroma,
    aspectRatio: spec.aspectRatio,
    targetSize,
    anchors: allAnchors,
  };
}

export async function run(opt) {
  const projectDir = findProjectDir(opt);
  const profilePath = findProfilePath(projectDir, opt);
  let profile = null;
  if (profilePath && existsSync(profilePath)) {
    profile = readJson(profilePath);
  } else if (opt.family && STYLE_FAMILIES[opt.family]) {
    const f = STYLE_FAMILIES[opt.family];
    profile = { style: { ...f, family: opt.family, perspective: 'consistent 3/4 game camera angle' }, palette: { anchors: f.palette }, anchors: [] };
  }

  const type = String(opt.type ?? 'icon');
  const subject = String(opt.subject ?? opt._[0] ?? '').trim();
  if (!subject && !opt.fix) {
    die(EXIT.ARGS, 'usage: art prompt --type icon|character|portrait|prop|bg_portrait|bg_landscape|tile|ui_frame|store_icon|anchor --subject "..." [--anchors a.png] [--key auto]');
  }

  const cliches = detectClicheTropes(`${subject} ${opt.details ?? opt.extra ?? ''}`);
  for (const c of cliches) {
    say(`WARN cliche_prompt [${c.id}]: ${c.hint}`);
  }

  const result = compilePromptBrief({
    profile,
    type,
    subject,
    extra: opt.details ?? opt.extra ?? '',
    anchors: asList(opt.anchors ?? opt.anchor),
    keyOpt: opt.key ?? profile?.chromaDefault ?? 'auto',
    sizeOpt: opt.size,
    editSource: opt.edit ? resolve(String(opt.edit)) : null,
    editFix: opt.fix ? String(opt.fix) : null,
    pixelGridOpt: num(opt['pixel-grid'], 0),
    maxColorsOpt: num(opt['max-colors'], 0),
  });

  if (opt.out) {
    const outPath = resolve(String(opt.out));
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, result.brief + '\n', 'utf8');
    say(`BRIEF ${posix(outPath)}`);
  }

  say(`TYPE ${type} | aspect=${result.aspectRatio} | target=${result.targetSize.width}x${result.targetSize.height} | chroma=${result.chroma ? `${result.chroma.name}(${result.chroma.hex})` : 'none (full-bleed)'}`);
  say(`ANCHORS ${result.anchors.length ? result.anchors.join(', ') : '(none)'}`);
  process.stdout.write('\n--- BEGIN IMAGE-GENERATOR BRIEF ---\n' + result.brief + '\n--- END IMAGE-GENERATOR BRIEF ---\n');
  say('RESULT PASS');
  return EXIT.OK;
}
