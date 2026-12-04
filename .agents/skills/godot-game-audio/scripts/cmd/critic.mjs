// critic: Independent Blind Audio Critic gate (prevents author confirmation bias).
//   audio critic init --spec <compare.json> --out <dir> [--context "game description"] [--seed 7]
//   audio critic check --dir <dir>
// Copies BEFORE/AFTER pairs into anonymized clips (pair_01_A.wav / pair_01_B.wav) with randomized A/B
// assignment, generates critic-prompt.md for a fresh isolated subagent, then unblinds verdict.json
// against .answer_key.json and outputs SHIP (exit 0) or REJECT (exit 2).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { EXIT, die, say, readJson, writeJson, num, posix, Checks } from '../lib/util.mjs';
import { loadAudioFiles } from '../lib/analysis.mjs';
import { writeWav } from '../lib/wav.mjs';
import { toStereoRate, normalizeForListening } from '../lib/reel.mjs';

function coinFlip(seed, id) {
  const h = createHash('sha256').update(`${seed}:${id}`).digest();
  return (h[0] & 1) === 0; // true => A=before, B=after; false => A=after, B=before
}

function buildCriticPrompt(outDir, context, items, realism = 'auto') {
  const realismRule = realism === 'realistic'
    ? [
      `## HARD REALISM GATE (CRITICAL)`,
      `This is a **REALISTIC** game. Sounds for physical objects (car engines, ignitions, tire skids, crashes, metal scrapes, rain/asphalt, traffic pass-bys, footsteps, weapons) MUST sound like **REAL physical world recordings** — NOT computer synthesizers, sine/saw oscillators, or filtered white-noise generators!`,
      `For every pair, set \`"synth_a"\` and \`"synth_b"\` (\`true\` if the clip sounds synthetic/procedural/fake-oscillator/white-noise, \`false\` if it sounds like a genuine real-world recording). **A real-world recording ALWAYS beats a synthesizer in a realistic game unless the recording is broken/ear-bleeding.**`,
      ``,
    ]
    : [];
  const lines = [
    `# Independent Blind Audio Critic — Evaluation Packet`,
    ``,
    `You are a **brutally honest, independent game audio critic**.`,
    `You have **ZERO** involvement in creating these sounds. You do **NOT** know which clip is "before" and which is "after" — A and B have been randomly flipped per pair.`,
    ``,
    `## Game Context`,
    context || 'A commercial game. Evaluate fit, realism/style cohesion, ear comfort, and polish.',
    ``,
    ...realismRule,
    `## Hard Rules`,
    `1. **ONLY** read the audio files listed below via \`read_file\`. Do NOT inspect any other files, source code, or hidden files in this directory.`,
    `2. Listen to **BOTH** Clip A and Clip B for EVERY pair using \`read_file\`.`,
    `3. Describe **LITERALLY** what each clip sounds like to a human player's ears — be ruthless! Call out mosquito/chainsaw engine buzz, screaming-pig tire skids, hollow kitchen-pot clangs, bathroom reverb, cartoon blips in a realistic game, noisy hiss, or off-genre rock.`,
    `4. Rate ear fatigue / annoyance from \`1\` (smooth, pleasant, studio quality) to \`5\` (painful, irritating, would mute immediately).`,
    `5. Pick the blind winner: \`"A"\`, \`"B"\`, or \`"TIE"\`.`,
    ``,
    `## Pairs to Evaluate`,
    ``,
  ];
  for (const it of items) {
    lines.push(`### ${it.code} — ${it.title} (\`${it.id}\`)`);
    lines.push(`- **Clip A:** \`${posix(it.fileA)}\``);
    lines.push(`- **Clip B:** \`${posix(it.fileB)}\``);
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
    `      "desc_a": "literal honest description of Clip A",`,
    `      "desc_b": "literal honest description of Clip B",`,
    `      "fatigue_a": 2,`,
    `      "fatigue_b": 1,`,
    `      "synth_a": false,`,
    `      "synth_b": false,`,
    `      "winner": "A" | "B" | "TIE",`,
    `      "reason": "concrete reason why the winner sounds better for this game"`,
    `    }`,
    `  ]`,
    `}`,
    '```',
    ``,
  );
  return lines.join('\n');
}

export async function run(opt) {
  const [sub = 'init'] = opt._;

  if (sub === 'init') {
    if (!opt.spec || !opt.out) die(EXIT.ARGS, 'usage: audio critic init --spec <compare.json> --out <dir> [--context "..."] [--seed 7]');
    const spec = readJson(resolve(opt.spec));
    const outDir = resolve(opt.out);
    const clipsDir = join(outDir, 'clips');
    mkdirSync(clipsDir, { recursive: true });
    const seed = num(opt.seed, 7);

    const rawPairs = [];
    if (spec.mix?.before && spec.mix?.after) {
      rawPairs.push({ id: 'full_mix', title: spec.mix.title ?? 'Full Gameplay Mix', before: spec.mix.before, after: spec.mix.after, isMix: true });
    }
    for (const p of spec.pairs ?? []) rawPairs.push({ ...p, isMix: false });
    if (!rawPairs.length) die(EXIT.ARGS, 'spec has no mix or pairs to evaluate');

    const paths = [...new Set(rawPairs.flatMap((p) => [resolve(p.before), resolve(p.after)]))];
    const loaded = await loadAudioFiles(paths, { godot: opt.godot });
    const get = (p) => {
      const a = loaded.get(resolve(p));
      if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${p}: ${a?.error ?? 'unknown'}`);
      return a;
    };

    const keyEntries = [];
    const promptItems = [];
    for (let i = 0; i < rawPairs.length; i++) {
      const p = rawPairs[i];
      const code = `pair_${String(i + 1).padStart(2, '0')}`;
      const beforeIsA = coinFlip(seed, p.id);
      const bAud = p.isMix ? toStereoRate(get(p.before)) : normalizeForListening(toStereoRate(get(p.before)), { targetLufs: -18 }).audio;
      const aAud = p.isMix ? toStereoRate(get(p.after)) : normalizeForListening(toStereoRate(get(p.after)), { targetLufs: -18 }).audio;
      const fileA = join(clipsDir, `${code}_A.wav`);
      const fileB = join(clipsDir, `${code}_B.wav`);
      writeWav(fileA, beforeIsA ? bAud : aAud, { bits: 16 });
      writeWav(fileB, beforeIsA ? aAud : bAud, { bits: 16 });
      keyEntries.push({ id: p.id, title: p.title, code, aRole: beforeIsA ? 'before' : 'after', bRole: beforeIsA ? 'after' : 'before' });
      promptItems.push({ id: p.id, title: p.title, code, fileA, fileB });
    }

    const realism = String(opt.realism ?? spec.realism ?? 'auto').toLowerCase();
    writeJson(join(outDir, '.answer_key.json'), { seed, realism, createdAt: new Date().toISOString(), pairs: keyEntries });
    const promptPath = join(outDir, 'critic-prompt.md');
    writeFileSync(promptPath, buildCriticPrompt(outDir, opt.context ?? spec.subtitle ?? spec.title, promptItems, realism), 'utf8');
    say(`AUDIO CRITIC_PROMPT ${posix(promptPath)}`);
    say(`AUDIO NEXT Launch a fresh isolated subagent (Role="Blind Audio Critic") with ONLY ${posix(promptPath)}, then run: audio critic check --dir ${posix(outDir)}`);
    say(`AUDIO RESULT PASS critic init (${promptItems.length} blinded pair(s))`);
    return EXIT.OK;
  }

  if (sub === 'check') {
    const dir = resolve(opt.dir ?? opt._[1] ?? '');
    if (!dir || !existsSync(dir)) die(EXIT.ARGS, 'usage: audio critic check --dir <critic_dir>');
    const key = readJson(join(dir, '.answer_key.json'));
    const verdict = readJson(join(dir, 'verdict.json'));
    const checks = new Checks();

    let winsAfter = 0, winsBefore = 0, ties = 0;
    const unblinded = [];
    for (const k of key.pairs) {
      const v = (verdict.pairs ?? []).find((x) => x.id === k.id || x.id === k.code);
      if (!v) {
        checks.fail('missing_pair', `${k.id}: Blind Critic omitted this pair from verdict.json`);
        continue;
      }
      const wRaw = String(v.winner ?? '').toUpperCase();
      const winner = wRaw === 'A' ? k.aRole : wRaw === 'B' ? k.bRole : 'tie';
      const beforeDesc = k.aRole === 'before' ? v.desc_a : v.desc_b;
      const afterDesc = k.aRole === 'after' ? v.desc_a : v.desc_b;
      const beforeFatigue = Number(k.aRole === 'before' ? v.fatigue_a : v.fatigue_b) || 0;
      const afterFatigue = Number(k.aRole === 'after' ? v.fatigue_a : v.fatigue_b) || 0;
      const afterSynth = Boolean(k.aRole === 'after' ? v.synth_a : v.synth_b);

      if (winner === 'after') winsAfter++;
      else if (winner === 'before') winsBefore++;
      else ties++;

      unblinded.push({ id: k.id, title: k.title, winner, beforeDesc, afterDesc, beforeFatigue, afterFatigue, afterSynth, reason: v.reason ?? '' });
      if (winner === 'before') {
        checks.fail('regression', `${k.id}: BEFORE beat AFTER ("${afterDesc}" vs "${beforeDesc}") — ${v.reason}`);
      } else if (key.realism === 'realistic' && afterSynth && k.id !== 'start_lights' && !/^ui_/.test(k.id)) {
        checks.fail('synth_in_realistic', `${k.id}: AFTER still sounds synthetic/procedural in a realistic game ("${afterDesc}")`);
      } else if (afterFatigue >= 4) {
        checks.fail('fatigue', `${k.id}: AFTER rated high ear-fatigue ${afterFatigue}/5 ("${afterDesc}")`);
      } else {
        checks.pass('pair', `${k.id}: ${winner.toUpperCase()} (after fatigue ${afterFatigue}/5 vs before ${beforeFatigue}/5) — ${v.reason}`);
      }
    }

    const ship = checks.items.every((x) => x.level !== 'FAIL') && (winsAfter > 0 || ties === key.pairs.length);
    const report = {
      verdict: ship ? 'SHIP' : 'REJECT',
      winsAfter,
      ties,
      winsBefore,
      summary: verdict.summary ?? '',
      pairs: unblinded,
    };
    const reportPath = join(dir, 'unblinded_report.json');
    writeJson(reportPath, report);
    say(`AUDIO CRITIC_REPORT ${posix(reportPath)}`);
    say(`AUDIO CRITIC_VERDICT ${report.verdict} (after=${winsAfter}, tie=${ties}, before=${winsBefore})`);
    return checks.finish(`critic check ${report.verdict}`);
  }

  die(EXIT.ARGS, 'usage: audio critic init --spec <compare.json> --out <dir> | check --dir <dir>');
}
