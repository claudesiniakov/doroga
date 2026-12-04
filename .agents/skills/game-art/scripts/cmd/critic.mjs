// critic.mjs - Independent Blind Game Art Critic gate (prevents author confirmation bias).
// Modes:
//   A/B mode:        art critic init --spec <compare.json> --out <dir> [--context "..."] [--seed 7]
//   Standalone kit:  art critic init --files a.png,b.png --out <dir> [--context "..."]
//   Unblind / gate:  art critic check --dir <dir>
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { EXIT, die, say, readJson, writeJson, num, posix, asList, Checks } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { writePng } from '../lib/png.mjs';
import { buildCutoutProofSheet, buildLineupSheet } from './sheet.mjs';

function coinFlip(seed, id) {
  const h = createHash('sha256').update(`${seed}:${id}`).digest();
  return (h[0] & 1) === 0; // true => A=before, B=after; false => A=after, B=before
}

function buildABPrompt(outDir, context, items) {
  const lines = [
    `# Independent Blind Game Art Critic — A/B Evaluation Packet`,
    ``,
    `You are a **brutally honest, senior game Art Director and QA Critic**.`,
    `You had **ZERO** involvement in creating these images. You do **NOT** know which option is "before" and which is "after" — Option A and Option B have been randomly flipped per pair.`,
    ``,
    `## Game Context`,
    context || 'A commercial stylized game. Judge style consistency, silhouette readability at mobile/HUD scale, alpha cutout cleanliness, lighting consistency, craft quality, and absence of AI slop.',
    ``,
    `## Hard Rules`,
    `1. **ONLY** inspect the PNG files listed below using \`read_file\`. Do NOT inspect any other files, source code, or hidden files (like \`.answer_key.json\`).`,
    `2. Inspect **BOTH** Option A and Option B for EVERY pair at full resolution via \`read_file\`.`,
    `3. Look ruthlessly for real game-art defects: baked-in fake checkerboards, opaque square backgrounds on supposed icons/sprites, colored chroma halos/fringes, cropped edges, unreadable mud at 48-64px, style clash across a kit, inconsistent light direction, gibberish AI text, glossy generic mobile slop, or melted anatomy.`,
    `4. Rate each option's **ship_score** from \`1\` (unusable AI slop / broken cutout) to \`5\` (cohesive, ship-ready game asset).`,
    `5. Flag \`"slop_a"\` / \`"slop_b"\` (\`true\` if the image has severe AI slop, broken transparency/background, fake checkerboard, or major style mismatch).`,
    `6. Pick the blind winner: \`"A"\`, \`"B"\`, or \`"TIE"\`.`,
    ``,
    `## Pairs to Evaluate`,
    ``,
  ];

  for (const it of items) {
    lines.push(`### ${it.code} — ${it.title} (\`${it.id}\`)`);
    lines.push(`- **Option A:** \`${posix(it.fileA)}\``);
    lines.push(`- **Option B:** \`${posix(it.fileB)}\``);
    lines.push(``);
  }

  lines.push(
    `## Required Output`,
    `Write your verdict to \`${posix(join(outDir, 'verdict.json'))}\` using this exact JSON schema:`,
    ``,
    '```json',
    `{`,
    `  "summary": "2-3 sentence brutally honest overall impression",`,
    `  "pairs": [`,
    `    {`,
    `      "id": "<pair id>",`,
    `      "desc_a": "literal honest visual critique of Option A",`,
    `      "desc_b": "literal honest visual critique of Option B",`,
    `      "score_a": 2,`,
    `      "score_b": 5,`,
    `      "slop_a": true,`,
    `      "slop_b": false,`,
    `      "winner": "A" | "B" | "TIE",`,
    `      "reason": "concrete art-direction & game-readiness reason why the winner is better"`,
    `    }`,
    `  ]`,
    `}`,
    '```',
  );
  return lines.join('\n') + '\n';
}

function buildStandalonePrompt(outDir, context, items, gameContextFiles = []) {
  const ctxSection = gameContextFiles.length > 0
    ? [
        `## ACTUAL IN-GAME WORLD & PROTAGONIST SCREENSHOTS (INSPECT FIRST!)`,
        `These are real screenshots of the running game that these 2D assets will be placed into:`,
        ...gameContextFiles.map((g) => `- \`${g.id}\`: \`${posix(g.file)}\``),
        ``,
        `**CRITICAL COMMERCIAL FIT TEST:** Judge these 2D assets the way top-grossing stylized hits (*Vampire Survivors*, *Loop Hero*, *Backpack Brawl*, *Capybara Go!*, *Brotato*, *Dead Cells*, *Blasphemous*) unify their visual identity: do the icons, portraits, splash screen, and store icon speak the **EXACT SAME visual language, rendering style (e.g. pixel/ASCII/chibi/hand-painted), proportions, and mood** as the actual running game above — OR do they feel like generic pasted AI art from a different game? Any style/setting mismatch or wrong protagonist silhouette MUST drop \`game_world_fit\` below 2 and be listed as a blocker!`,
        ``,
      ]
    : [];

  const lines = [
    `# Independent Blind Game Art Critic — Kit Review Packet (v2.0 Anti-AI-Slop & Taste Gate)`,
    ``,
    `You are a **brutally honest, jaded indie & commercial Game Art Director** (think *Loop Hero*, *Inscryption*, *Blasphemous*, *Darkest Dungeon*, *World of Horror*, *Into the Breach*). You did NOT generate these assets, and you HATE generic AI fantasy slop.`,
    ``,
    `## Game Context`,
    context || 'A stylized game art kit. Evaluate artistic originality/taste, pixel authenticity, world fit against live gameplay, readability, cutout cleanliness, and zero generic AI slop.',
    ``,
    ...ctxSection,
    `## Hard Rules (Ruthless Anti-Slop Standard)`,
    `1. Inspect EVERY image below (starting with the in-game context screenshots if present) via \`read_file\`. Do NOT inspect project prompts or author notes.`,
    `2. Score the kit across **9 axes (0–2 each, max 18)**:`,
    `   - \`style_cohesion\`: Every asset looks drawn by the exact same human artist with one unified palette & line/pixel weight.`,
    `   - \`silhouette_readability\`: Unmistakable at 32–48px mobile HUD size without turning to mud.`,
    `   - \`cutout_alpha\`: Zero chroma halo, zero baked checkerboards, zero clipped borders.`,
    `   - \`lighting_perspective\`: Consistent light direction, stark value hierarchy, unified angle.`,
    `   - \`craft_anatomy\`: Clean shapes, zero melted anatomy, zero gibberish letters/symbols.`,
    `   - \`zero_ai_slop\`: **ZERO "AI smell"!** Explicitly REJECT fake hi-res AI pixel art ("too many tiny pixels", smooth 8-tone airbrushed gradients pretending to be pixel art, soft AA mush, mixels, glossy plastic fantasy sheen). Real indie pixel art uses chunky low-res intentional pixels (24–48px feel) and tight color restraint!`,
    `   - \`originality_taste\` (**MANDATORY 2/2 TO SHIP**): Would a player look at these portraits/icons and say *"damn, this has killer indie taste & unique personality"* — OR would they say *"generic AI RPG stock art (bearded hood wizard, antlered helmet, masked rogue, symmetric Jawa with 2 yellow dots — ask any AI for 4 fantasy characters and it spits out this exact slop)"*? Cliché designs, symmetrical lifeless mugshots, or bland stock art that dilutes a bold game world MUST score 0 or 1 and be listed as a BLOCKER!`,
    `   - \`game_context_fit\`: Fits mobile portrait UI containers, contrast on dark leather/charcoal panels, and gameplay role semantics.`,
    `   - \`game_world_fit\` (**MANDATORY 2/2 WHEN GAME CONTEXT PROVIDED**): Directly matches and ELEVATES the live running game's visual identity (pixel/ASCII/chibi/mood/palette) like top-grossing stylized indie hits.`,
    `3. List EVERY concrete blocker (generic AI cliché character designs, fake hi-res over-pixeled AI shading, style/medium clash with live game, cropped edges, chroma halo, letterbox bars on splash).`,
    ``,
    `## Generated Assets to Inspect`,
    ...items.map((it) => `- \`${it.id}\`: \`${posix(it.file)}\``),
    ``,
    `## Required Output`,
    `Write your verdict to \`${posix(join(outDir, 'verdict.json'))}\`:`,
    '```json',
    `{`,
    `  "summary": "2-3 sentence brutally honest artistic & commercial review (explicitly call out whether it feels genuinely authored or smells like generic AI)",`,
    `  "axes": {`,
    `    "style_cohesion": 2, "silhouette_readability": 2, "cutout_alpha": 2,`,
    `    "lighting_perspective": 2, "craft_anatomy": 2, "zero_ai_slop": 2,`,
    `    "originality_taste": 2, "game_context_fit": 2, "game_world_fit": 2`,
    `  },`,
    `  "blockers": [],`,
    `  "notes": ["concrete artistic & technical critique per asset"]`,
    `}`,
    '```',
  ];
  return lines.join('\n') + '\n';
}

export async function run(opt) {
  const [sub = 'init'] = opt._;

  if (sub === 'init') {
    if (!opt.out) die(EXIT.ARGS, 'usage: art critic init (--spec compare.json | --files a.png,b.png) --out <dir> [--context "..."] [--seed 7]');
    const outDir = resolve(String(opt.out));
    const imgDir = join(outDir, 'images');
    mkdirSync(imgDir, { recursive: true });
    const seed = num(opt.seed, 7);

    if (opt.spec) {
      const spec = readJson(resolve(String(opt.spec)));
      const rawPairs = [];
      if (spec.lineup?.before && spec.lineup?.after) {
        rawPairs.push({ id: 'kit_lineup', title: spec.lineup.title ?? 'Full Kit Style Consistency Lineup', before: spec.lineup.before, after: spec.lineup.after, isSheet: true });
      }
      for (const p of spec.pairs ?? []) rawPairs.push({ ...p, isSheet: Boolean(p.isSheet) });
      if (!rawPairs.length) die(EXIT.ARGS, 'compare spec has no lineup or pairs');

      const keyEntries = [];
      const promptItems = [];

      for (let i = 0; i < rawPairs.length; i++) {
        const p = rawPairs[i];
        const code = `pair_${String(i + 1).padStart(2, '0')}`;
        const beforeIsA = coinFlip(seed, p.id);
        const imgBefore = loadImage(resolve(p.before));
        const imgAfter = loadImage(resolve(p.after));
        // For cutouts, wrap in identical 4-background + small-scale proof sheets so alpha/edges are fairly exposed!
        const renderBefore = (!p.isSheet && p.cutout) ? buildCutoutProofSheet(imgBefore, `${code} OPTION`) : imgBefore;
        const renderAfter = (!p.isSheet && p.cutout) ? buildCutoutProofSheet(imgAfter, `${code} OPTION`) : imgAfter;

        const fileA = join(imgDir, `${code}_A.png`);
        const fileB = join(imgDir, `${code}_B.png`);
        writePng(fileA, beforeIsA ? renderBefore : renderAfter);
        writePng(fileB, beforeIsA ? renderAfter : renderBefore);

        keyEntries.push({
          id: p.id,
          title: p.title,
          code,
          aRole: beforeIsA ? 'before' : 'after',
          bRole: beforeIsA ? 'after' : 'before',
        });
        promptItems.push({ id: p.id, title: p.title, code, fileA, fileB });
      }

      writeJson(join(outDir, '.answer_key.json'), { mode: 'ab', seed, pairs: keyEntries });
      const promptPath = join(outDir, 'critic-prompt.md');
      writeFileSync(promptPath, buildABPrompt(outDir, opt.context ?? spec.context ?? '', promptItems), 'utf8');
      say(`CRITIC_MODE ab (${promptItems.length} randomized pairs)`);
      say(`PROMPT ${posix(promptPath)}`);
      say('NEXT Launch fresh isolated invoke_subagent(TypeName="self", Role="Blind Game Art Critic") with ONLY the prompt above.');
      say('RESULT PASS');
      return EXIT.OK;
    }

    // Standalone kit review mode
    const files = asList(opt.files ?? opt._[1]);
    if (!files.length) die(EXIT.ARGS, 'Provide --spec <compare.json> or --files <a.png,b.png>');
    const items = [];
    const loaded = [];
    for (let i = 0; i < files.length; i++) {
      const p = resolve(files[i]);
      if (!existsSync(p)) die(EXIT.ARGS, `File not found: ${posix(p)}`);
      const img = loadImage(p);
      const id = `asset_${String(i + 1).padStart(2, '0')}`;
      const dst = join(imgDir, `${id}.png`);
      writePng(dst, img);
      items.push({ id, file: dst });
      loaded.push({ label: id, img });
    }
    const lineupPath = join(imgDir, '00_lineup.png');
    writePng(lineupPath, buildLineupSheet(loaded, 'KIT LINEUP'));
    items.unshift({ id: 'kit_lineup', file: lineupPath });

    const gameCtxInput = asList(opt['game-context'] ?? '');
    const gameCtxFiles = [];
    for (let i = 0; i < gameCtxInput.length; i++) {
      const gp = resolve(gameCtxInput[i]);
      if (!existsSync(gp)) die(EXIT.ARGS, `Game context screenshot not found: ${posix(gp)}`);
      const gImg = loadImage(gp);
      const gid = `game_context_${String(i + 1).padStart(2, '0')}`;
      const gDst = join(imgDir, `${gid}.png`);
      writePng(gDst, gImg);
      gameCtxFiles.push({ id: gid, file: gDst });
    }

    writeJson(join(outDir, '.answer_key.json'), {
      mode: 'standalone',
      files: files.map((f) => basename(f)),
      hasGameContext: gameCtxFiles.length > 0,
    });
    const promptPath = join(outDir, 'critic-prompt.md');
    writeFileSync(promptPath, buildStandalonePrompt(outDir, opt.context ?? '', items, gameCtxFiles), 'utf8');
    say(`CRITIC_MODE standalone (${items.length} images incl. lineup, game_context=${gameCtxFiles.length})`);
    say(`PROMPT ${posix(promptPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (sub === 'check') {
    if (!opt.dir) die(EXIT.ARGS, 'usage: art critic check --dir <dir>');
    const dir = resolve(String(opt.dir));
    const keyPath = join(dir, '.answer_key.json');
    const verdictPath = join(dir, 'verdict.json');
    if (!existsSync(keyPath)) die(EXIT.ARGS, `Missing .answer_key.json in ${posix(dir)}`);
    if (!existsSync(verdictPath)) die(EXIT.CHECKS, `Missing verdict.json in ${posix(dir)} — run the Blind Art Critic subagent first.`);

    const key = readJson(keyPath);
    const verdict = readJson(verdictPath);
    const checks = new Checks();

    if (key.mode === 'ab') {
      const byKey = new Map();
      for (const p of verdict.pairs ?? []) {
        if (p.id) byKey.set(String(p.id).toLowerCase(), p);
        if (p.code) byKey.set(String(p.code).toLowerCase(), p);
      }
      let winsAfter = 0, winsBefore = 0, ties = 0, slopAfter = 0;
      const unblinded = [];

      for (const k of key.pairs) {
        const v = byKey.get(String(k.id).toLowerCase()) ?? byKey.get(String(k.code).toLowerCase());
        if (!v) {
          checks.fail(`pair:${k.id}`, 'Missing from verdict.json');
          continue;
        }
        const rawW = String(v.winner ?? '').toUpperCase();
        const winner = rawW === 'TIE' ? 'tie' : rawW === 'A' ? k.aRole : rawW === 'B' ? k.bRole : 'unknown';
        const beforeScore = k.aRole === 'before' ? v.score_a : v.score_b;
        const afterScore = k.aRole === 'after' ? v.score_a : v.score_b;
        const beforeDesc = k.aRole === 'before' ? v.desc_a : v.desc_b;
        const afterDesc = k.aRole === 'after' ? v.desc_a : v.desc_b;
        const afterSlop = Boolean(k.aRole === 'after' ? v.slop_a : v.slop_b);

        if (winner === 'after') winsAfter++;
        else if (winner === 'before') winsBefore++;
        else ties++;
        if (afterSlop) slopAfter++;

        unblinded.push({
          id: k.id, title: k.title, winner,
          beforeScore, afterScore, beforeDesc, afterDesc, afterSlop,
          reason: v.reason ?? '',
        });

        if (winner === 'before') {
          checks.fail(`pair:${k.id}`, `REGRESSION: Blind Critic picked BEFORE (${beforeScore}/5) over AFTER (${afterScore}/5) — ${v.reason}`);
        } else if (afterSlop || afterScore < 4) {
          checks.fail(`pair:${k.id}`, `AFTER quality too low (score=${afterScore}/5, slop=${afterSlop}) — ${v.reason}`);
        } else {
          checks.pass(`pair:${k.id}`, `Winner=${winner.toUpperCase()} (BEFORE ${beforeScore}/5 -> AFTER ${afterScore}/5)`);
        }
      }

      const finalVerdict = (winsBefore === 0 && slopAfter === 0 && checks.fails === 0) ? 'SHIP' : 'REJECT';
      const report = {
        mode: 'ab',
        verdict: finalVerdict,
        summary: verdict.summary ?? '',
        winsAfter, ties, winsBefore, slopAfter,
        pairs: unblinded,
      };
      const reportPath = join(dir, 'unblinded_report.json');
      writeJson(reportPath, report);
      say(`REPORT ${posix(reportPath)}`);
      say(`CRITIC_VERDICT ${finalVerdict} (after=${winsAfter}, ties=${ties}, before=${winsBefore}, slopAfter=${slopAfter})`);
      return checks.finish();
    }

    // Standalone check (supports v1.0 14pt, v1.2 16pt, and v2.0 18pt Anti-AI-Slop rubrics)
    const axes = verdict.axes ?? {};
    const total = Object.values(axes).reduce((s, v) => s + (Number(v) || 0), 0);
    const hasOrig = Object.prototype.hasOwnProperty.call(axes, 'originality_taste');
    const hasWorld = Object.prototype.hasOwnProperty.call(axes, 'game_world_fit');
    const maxScore = hasOrig ? 18 : hasWorld ? 16 : 14;
    const minPass = maxScore === 18 ? 15 : maxScore === 16 ? 13 : 11;
    const blockers = verdict.blockers ?? [];
    if (blockers.length > 0) checks.fail('blockers', `${blockers.length} blocker(s): ${blockers.join('; ')}`);
    else checks.pass('blockers', '0 blockers');

    if (hasOrig && Number(axes.originality_taste ?? 0) < 2) {
      checks.fail('originality_taste', `Originality/taste score ${axes.originality_taste ?? 0}/2 < 2 required (rejects generic AI cliché / fake hi-res pixel slop)`);
    } else if (hasOrig) {
      checks.pass('originality_taste', `Originality/taste ${axes.originality_taste}/2 — authored, non-cliché indie art direction`);
    }

    if (Number(axes.zero_ai_slop ?? 2) < 2 && hasOrig) {
      checks.fail('zero_ai_slop', `AI-slop check ${axes.zero_ai_slop}/2 < 2 required under v2.0 anti-slop standard`);
    }

    if (key.hasGameContext && Number(axes.game_world_fit ?? 0) < 2) {
      checks.fail('game_world_fit', `World/setting fit score ${axes.game_world_fit ?? 0}/2 < 2 required when live game context is provided`);
    } else if (hasWorld) {
      checks.pass('game_world_fit', `World/setting fit ${axes.game_world_fit}/2 matches running game`);
    }

    if (total < minPass) checks.fail('rubric_score', `Score ${total}/${maxScore} < ${minPass} required to SHIP`);
    else checks.pass('rubric_score', `Score ${total}/${maxScore} >= ${minPass}`);

    const finalVerdict = checks.fails === 0 ? 'SHIP' : 'REJECT';
    const reportPath = join(dir, 'unblinded_report.json');
    writeJson(reportPath, { mode: 'standalone', verdict: finalVerdict, total, maxScore, blockers, axes, summary: verdict.summary ?? '', notes: verdict.notes ?? [] });
    say(`REPORT ${posix(reportPath)}`);
    say(`CRITIC_VERDICT ${finalVerdict} (${total}/${maxScore}, blockers=${blockers.length})`);
    return checks.finish();
  }

  die(EXIT.ARGS, `Unknown critic subcommand '${sub}'. Use: init | check`);
}
