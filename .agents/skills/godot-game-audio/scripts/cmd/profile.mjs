// profile: the project's audio direction, machine-readable.
//   audio profile show                         resolved profile + the loudness target of every category
//   audio profile init [--platform mobile|handheld|pc|console|web] [--realism realistic|stylized|retro] [--force]
//        writes docs/audio/audio-profile.json (from templates/audio-profile.example.json) and an empty
//        docs/audio/sound-bank.json if there is none
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, die, say, readJson, writeJson, SKILL_DIR, fmtDb } from '../lib/util.mjs';
import { requireProject, loadProfile, PROFILE_CANDIDATES, PLATFORM_LUFS, targetFor, anchorLufs } from '../lib/project.mjs';
import { specPath, saveSpec } from '../lib/bankspec.mjs';

const REALISM_MODES = ['realistic', 'stylized', 'retro'];

export async function run(opt) {
  const sub = opt._[0] ?? 'show';
  const info = requireProject(opt);
  if (sub === 'init') {
    const platform = opt.platform ?? 'mobile';
    if (!(platform in PLATFORM_LUFS)) die(EXIT.ARGS, `--platform ${Object.keys(PLATFORM_LUFS).join('|')}`);
    const realism = opt.realism ? String(opt.realism).toLowerCase() : null;
    if (realism && !REALISM_MODES.includes(realism)) die(EXIT.ARGS, `--realism ${REALISM_MODES.join('|')}`);
    const target = join(info.root, opt.profile ?? PROFILE_CANDIDATES[0]);
    if (existsSync(target) && !opt.force) die(EXIT.ARGS, `${target} exists (edit it, or --force to overwrite)`);
    const p = readJson(join(SKILL_DIR, 'templates', 'audio-profile.example.json'));
    p.platform = platform;
    if (realism) {
      p.style = p.style ?? {};
      p.style.realism = realism;
    }
    p.$comment = 'Audio profile for the godot-game-audio skill (keys starting with $ are documentation). Missing keys fall back to the skill template.';
    if (opt.license) p.license.allow = String(opt.license).split(',');
    writeJson(target, p);
    const effRealism = p.style?.realism ?? 'stylized';
    say(`AUDIO wrote ${target} (${platform}: anchor ${PLATFORM_LUFS[platform]} LUFS integrated, true peak <= ${p.loudness.true_peak_dbtp} dBTP, realism=${effRealism})`);
    const { profile } = loadProfile(info.root, opt.profile);
    const sp = specPath(info.root, profile);
    if (!existsSync(sp)) { saveSpec(sp, { version: 1, out: profile.import?.bank ?? 'res://audio/sound_bank.tres', events: {}, music: {} }); say(`AUDIO wrote ${sp} (events are added by audio import)`); }
    if (effRealism === 'realistic') {
      say('AUDIO TIP realism=realistic -> bare synth is auto-excluded for SFX/ambience; install official Adobe studio packs via `audio pack catalog` & `audio pack install <id>`');
    }
    say('AUDIO next: fill style.keywords/avoid/notes with the owner (2-3 questions), then audio bus init');
    say('AUDIO RESULT PASS profile init');
    return EXIT.OK;
  }
  if (sub === 'show') {
    const { profile, path, exists } = loadProfile(info.root, opt.profile);
    say(`AUDIO profile ${exists ? path : '(none: skill defaults; audio profile init)'}`);
    say(`AUDIO platform ${profile.platform}: anchor ${fmtDb(anchorLufs(profile))} LUFS ±${profile.loudness?.tolerance_lu ?? 2}, true peak <= ${profile.loudness?.true_peak_dbtp ?? -1} dBTP`);
    say(`AUDIO style realism=${profile.style?.realism ?? 'stylized'}${(profile.style?.keywords?.length) ? ` · keywords=${profile.style.keywords.join(', ')}` : ''}`);
    for (const c of Object.keys(profile.loudness?.categories ?? {})) {
      const t = targetFor(profile, c);
      say(`AUDIO target ${c.padEnd(9)} ${fmtDb(t.lufs).padStart(6)} LUFS (${t.measure.replace('_', ' ')}) bus ${t.bus}`);
    }
    say(`AUDIO licenses ${(profile.license?.allow ?? []).join(', ')} · AI-generated: ${profile.license?.ai_generated ?? 'ask'}`);
    if (opt.json) say(JSON.stringify(profile, null, 2));
    say('AUDIO RESULT PASS profile');
    return EXIT.OK;
  }
  die(EXIT.ARGS, 'usage: audio profile show | init [--platform mobile|handheld|pc|console|web] [--realism realistic|stylized|retro] [--force]');
}
