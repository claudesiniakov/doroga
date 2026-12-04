// credits: regenerate the audio block of CREDITS.md from audio/assets.manifest.json (the manifest is the
// source of truth; text outside the markers is never touched).
import { say } from '../lib/util.mjs';
import { requireProject, loadProfile } from '../lib/project.mjs';
import { loadManifest, writeCredits } from '../lib/manifest.mjs';

export async function run(opt) {
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const m = loadManifest(info.root, profile);
  const f = writeCredits(info.root, profile, m);
  say(`AUDIO credits ${f} (${m.assets.length} file(s), ${m.assets.filter((a) => a.attributionRequired).length} need attribution)`);
  say('AUDIO RESULT PASS credits');
  return 0;
}
