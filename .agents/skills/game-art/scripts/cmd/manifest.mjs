// manifest.mjs - register generated assets in docs/art/art-manifest.json and audit project art.
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { EXIT, die, say, Checks, findProjectDir, findProfilePath, readJson, writeJson, posix, asList } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { evaluateAssetGates } from '../lib/gates.mjs';

export async function run(opt) {
  const [sub = 'audit'] = opt._;
  const projectDir = findProjectDir(opt);
  const manifestPath = join(projectDir, 'docs', 'art', 'art-manifest.json');
  const profilePath = findProfilePath(projectDir, opt);
  const profile = (profilePath && existsSync(profilePath)) ? readJson(profilePath) : null;

  if (sub === 'register') {
    if (!opt.file || !opt.id) {
      die(EXIT.ARGS, 'usage: art register --id <slug> --file <asset.png> --type <t> [--raw <raw.png>] [--anchors a.png] [--prompt "..."] [--critic SHIP]');
    }
    const filePath = resolve(String(opt.file));
    if (!existsSync(filePath)) die(EXIT.ARGS, `Asset file not found: ${posix(filePath)}`);
    const img = loadImage(filePath);
    const manifest = existsSync(manifestPath) ? readJson(manifestPath) : { schemaVersion: 1, assets: [] };

    const entry = {
      id: String(opt.id),
      type: String(opt.type ?? 'icon'),
      file: posix(relative(projectDir, filePath)),
      width: img.width,
      height: img.height,
      raw: opt.raw ? posix(relative(projectDir, resolve(String(opt.raw)))) : null,
      anchors: asList(opt.anchors),
      promptSummary: opt.prompt ? String(opt.prompt) : null,
      criticVerdict: opt.critic ? String(opt.critic) : null,
      updatedAt: new Date().toISOString(),
    };

    const idx = manifest.assets.findIndex((a) => a.id === entry.id);
    if (idx >= 0) manifest.assets[idx] = entry;
    else manifest.assets.push(entry);

    writeJson(manifestPath, manifest);
    say(`REGISTERED ${entry.id} -> ${entry.file} (${entry.width}x${entry.height})`);
    say(`MANIFEST ${posix(manifestPath)}`);
    say('RESULT PASS');
    return EXIT.OK;
  }

  if (sub === 'audit') {
    const checks = new Checks();
    if (!profile) checks.warn('profile', 'No docs/art/art-profile.json found');
    else checks.pass('profile', `Loaded ${profile.style.family} (${profile.palette.anchors.length} palette anchors)`);

    if (!existsSync(manifestPath)) {
      checks.warn('manifest', 'No docs/art/art-manifest.json yet — register assets with art register');
      return checks.finish();
    }

    const manifest = readJson(manifestPath);
    const paletteAnchors = profile?.palette?.anchors ?? [];

    for (const a of manifest.assets ?? []) {
      const full = resolve(projectDir, a.file);
      if (!existsSync(full)) {
        checks.fail(`asset:${a.id}`, `Missing registered file: ${a.file}`);
        continue;
      }
      const img = loadImage(full);
      const subChecks = new Checks();
      evaluateAssetGates(img, { type: a.type, paletteAnchors }, subChecks);
      if (subChecks.fails > 0) checks.fail(`asset:${a.id}`, `${subChecks.fails} gate FAIL(s) on ${a.file}`);
      else if (subChecks.warns > 0) checks.warn(`asset:${a.id}`, `PASS with ${subChecks.warns} WARN(s) on ${a.file}`);
      else checks.pass(`asset:${a.id}`, `${a.file} (${img.width}x${img.height}) clean`);
    }
    return checks.finish();
  }

  die(EXIT.ARGS, `Unknown manifest subcommand '${sub}'`);
}
