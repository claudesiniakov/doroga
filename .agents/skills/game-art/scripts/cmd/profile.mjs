// profile.mjs - initialize or inspect docs/art/art-profile.json and docs/art/art-bible.md.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EXIT, die, say, readJson, writeJson, findProjectDir, posix, asList } from '../lib/util.mjs';
import { STYLE_FAMILIES } from '../lib/profiles.mjs';
import { hexToRgb } from '../lib/color.mjs';

function extractHexesFromTokens(tokensPath) {
  try {
    const raw = JSON.stringify(readJson(tokensPath));
    const hits = raw.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    return [...new Set(hits.map((h) => h.toUpperCase()))].slice(0, 8);
  } catch {
    return [];
  }
}

function renderArtBible(profile) {
  const palList = profile.palette.anchors.map((h) => `- \`${h}\``).join('\n');
  const avoidList = profile.style.avoid.map((a) => `- ${a}`).join('\n');
  const anchorList = (profile.anchors?.length ? profile.anchors : ['(pending — generate Master Style Anchor first via image-generator!)'])
    .map((a) => `- \`${a}\``)
    .join('\n');

  return `# Art Bible — ${profile.gameName}

> Single source of truth for 2D game art generation (\`game-art\` skill). All \`image-generator\` briefs must inherit this document and chain the locked Style Anchor image(s).

## 1. World & Mood
- **Game:** ${profile.gameName}
- **Setting:** ${profile.setting}
- **Style Family:** \`${profile.style.family}\` (${profile.style.label})
- **Target Platform:** \`${profile.platform}\`
- **Mood Words:** ${profile.mood.join(' · ')}

## 2. Visual DNA (Non-Negotiable)
- **Rendering & Craft:** ${profile.style.rendering}
- **Linework:** ${profile.style.linework}
- **Lighting Lock:** ${profile.style.lighting}
- **Perspective Lock:** ${profile.style.perspective}
- **Pixel Grid:** ${profile.style.pixelGrid ? `${profile.style.pixelGrid}px native integer grid (nearest-neighbor only)` : 'N/A (painted/vector)'}

## 3. Palette Anchors
${palList}

## 4. Hard Avoids (Instant Reject)
${avoidList}
- Any baked-in text, gibberish runes/letters, watermarks, or signatures
- Fake grey/white transparency checkerboards
- Cropped silhouettes touching canvas borders
- Mismatched lighting direction or mixed art families

## 5. Locked Style Anchor References
${anchorList}
`;
}

export async function run(opt) {
  const [sub = 'show'] = opt._;
  const projectDir = findProjectDir(opt);
  const profilePath = join(projectDir, 'docs', 'art', 'art-profile.json');
  const biblePath = join(projectDir, 'docs', 'art', 'art-bible.md');

  if (sub === 'families' || sub === 'list') {
    for (const [id, f] of Object.entries(STYLE_FAMILIES)) {
      say(`FAMILY ${id} — ${f.label}`);
    }
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (sub === 'show') {
    if (!existsSync(profilePath)) die(EXIT.ARGS, `No art-profile.json at ${posix(profilePath)}. Run: art profile init --family hand-painted-rpg`);
    const p = readJson(profilePath);
    say(`PROFILE ${posix(profilePath)}`);
    say(`GAME "${p.gameName}" | family=${p.style.family} | platform=${p.platform}`);
    say(`PALETTE ${p.palette.anchors.join(' ')}`);
    say(`ANCHORS ${p.anchors?.length ? p.anchors.join(', ') : '(none locked yet)'}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (sub === 'set-anchor') {
    if (!existsSync(profilePath)) die(EXIT.ARGS, `No art-profile.json at ${posix(profilePath)}`);
    const anchors = asList(opt.anchor ?? opt._[1]);
    if (!anchors.length) die(EXIT.ARGS, 'usage: art profile set-anchor <path1,path2>');
    const p = readJson(profilePath);
    p.anchors = anchors.map(posix);
    writeJson(profilePath, p);
    writeFileSync(biblePath, renderArtBible(p), 'utf8');
    say(`ANCHORS_LOCKED ${p.anchors.join(', ')}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (sub === 'init') {
    const familyId = String(opt.family ?? 'hand-painted-rpg');
    const fam = STYLE_FAMILIES[familyId];
    if (!fam) {
      die(EXIT.ARGS, `Unknown family '${familyId}'. Available: ${Object.keys(STYLE_FAMILIES).join(', ')}`);
    }

    if (existsSync(profilePath) && !opt.force) {
      die(EXIT.ARGS, `${posix(profilePath)} already exists (pass --force to overwrite)`);
    }

    const tokensPath = join(projectDir, 'tokens.json');
    const customPalette = asList(opt.palette).filter((h) => hexToRgb(h)).map((h) => h.toUpperCase());
    const tokenPalette = (!customPalette.length && existsSync(tokensPath)) ? extractHexesFromTokens(tokensPath) : [];
    const anchorsPalette = customPalette.length ? customPalette : (tokenPalette.length >= 4 ? tokenPalette : fam.palette);

    const profile = {
      schemaVersion: 1,
      gameName: String(opt.game ?? opt.name ?? 'Untitled Game'),
      setting: String(opt.setting ?? 'Stylized original game world (describe world tone, era, and key materials here)'),
      platform: String(opt.platform ?? 'mobile'),
      mood: asList(opt.mood).length ? asList(opt.mood) : ['tactile', 'readable', 'cohesive', 'atmospheric'],
      style: {
        family: familyId,
        label: fam.label,
        rendering: String(opt.rendering ?? fam.rendering),
        linework: String(opt.linework ?? fam.linework),
        lighting: String(opt.lighting ?? fam.lighting),
        perspective: String(opt.perspective ?? 'consistent 3/4 heroic game camera angle'),
        pixelGrid: opt['pixel-grid'] ? Number(opt['pixel-grid']) : (familyId === 'pixel-art' ? 64 : 0),
        avoid: fam.avoid,
      },
      palette: {
        anchors: anchorsPalette,
        source: customPalette.length ? 'cli' : (tokenPalette.length >= 4 ? 'tokens.json' : familyId),
      },
      anchors: asList(opt.anchor).map(posix),
      chromaDefault: 'auto',
    };

    writeJson(profilePath, profile);
    mkdirSync(dirname(biblePath), { recursive: true });
    writeFileSync(biblePath, renderArtBible(profile), 'utf8');

    say(`WROTE ${posix(profilePath)}`);
    say(`WROTE ${posix(biblePath)}`);
    say(`PALETTE ${profile.palette.anchors.join(' ')}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  die(EXIT.ARGS, `Unknown profile subcommand '${sub}'. Use: init | show | set-anchor | list`);
}
