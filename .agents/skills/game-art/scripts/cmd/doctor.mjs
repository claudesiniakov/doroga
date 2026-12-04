// doctor.mjs - check runtime environment, OS image decoder fallback, and existing project art docs.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Checks, findProjectDir, posix, say } from '../lib/util.mjs';
import { probeOsImageDecoder } from '../lib/pngdec.mjs';

export async function run(opt) {
  const checks = new Checks();
  const projectDir = findProjectDir(opt);
  const nodeMajor = Number(process.versions.node.split('.')[0]);

  if (nodeMajor >= 18) checks.pass('node', `Node.js ${process.versions.node} (pure-Node PNG/Lab/chroma ready)`);
  else checks.fail('node', `Node.js ${process.versions.node} < 18 required`);

  const osDec = probeOsImageDecoder();
  if (osDec.available) checks.pass('image_decoder', `Native PNG + fallback ${osDec.backend}`);
  else checks.warn('image_decoder', 'Native PNG only (no OS JPEG/BMP fallback detected)');

  const profilePath = join(projectDir, 'docs', 'art', 'art-profile.json');
  const biblePath = join(projectDir, 'docs', 'art', 'art-bible.md');
  const manifestPath = join(projectDir, 'docs', 'art', 'art-manifest.json');
  const tokensPath = join(projectDir, 'tokens.json');
  const asset3dPath = join(projectDir, 'docs', 'art', 'asset-profile.json');

  say(`PROJECT ${posix(projectDir)}`);
  say(`PROFILE ${existsSync(profilePath) ? posix(profilePath) : '(not initialized — run art profile init)'}`);
  say(`BIBLE ${existsSync(biblePath) ? posix(biblePath) : '(not initialized)'}`);
  say(`MANIFEST ${existsSync(manifestPath) ? posix(manifestPath) : '(none yet)'}`);
  if (existsSync(tokensPath)) say(`DETECTED tokens.json (${posix(tokensPath)}) — can seed art-profile palette`);
  if (existsSync(asset3dPath)) say(`DETECTED asset-profile.json (${posix(asset3dPath)}) — align style family`);

  return checks.finish();
}
