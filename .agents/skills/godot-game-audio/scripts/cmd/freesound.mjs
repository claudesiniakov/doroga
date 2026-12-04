// freesound: OAuth2 (PKCE) login for downloading ORIGINAL files (search + HQ previews only need the API key).
//   audio freesound login            prints the authorize URL (needs FREESOUND_CLIENT_ID); Freesound shows a code
//   audio freesound code <code>      exchanges the code for a 24 h access token (stored in keys.json)
//   audio freesound status
// The verifier lives in %LOCALAPPDATA%/godot-game-audio/freesound-pkce.json for 10 minutes (code lifetime).
import { join } from 'node:path';
import { EXIT, die, say, cacheDir, readJson, writeJson } from '../lib/util.mjs';
import { getKey, keyExpiry } from '../lib/keys.mjs';
import { pkcePair, authorizeUrl, exchangeCode, DEFAULT_REDIRECT } from '../sources/freesound.mjs';

const pkceFile = () => join(cacheDir(), 'freesound-pkce.json');

export async function run(opt) {
  const [sub = 'status', code] = opt._;
  const clientId = getKey('FREESOUND_CLIENT_ID');
  if (sub === 'status') {
    say(`AUDIO freesound api key ${getKey('FREESOUND_API_KEY') ? 'set' : 'NOT set (audio keys set FREESOUND_API_KEY <key>)'}`);
    say(`AUDIO freesound client id ${clientId ? 'set' : 'NOT set (audio keys set FREESOUND_CLIENT_ID <id>, same credential page)'}`);
    say(`AUDIO freesound oauth ${getKey('FREESOUND_OAUTH_TOKEN') ? `token valid until ${keyExpiry('FREESOUND_OAUTH_TOKEN')}` : 'no valid token: downloads use HQ previews (audio freesound login)'}`);
    say('AUDIO RESULT PASS freesound status');
    return EXIT.OK;
  }
  if (!clientId) die(EXIT.SETUP, 'FREESOUND_CLIENT_ID not set: create API credentials at https://freesound.org/apiv2/apply/ (callback URL: the Freesound "show code" page), then audio keys set FREESOUND_CLIENT_ID <id>');
  if (sub === 'login') {
    const { verifier, challenge } = pkcePair();
    const state = Math.random().toString(36).slice(2, 12);
    const redirect = opt.redirect ?? DEFAULT_REDIRECT;
    writeJson(pkceFile(), { verifier, state, redirect, created: Date.now() });
    say(`AUDIO open this URL, log in, allow access, and copy the code Freesound shows:\n${authorizeUrl({ clientId, challenge, state, redirect })}`);
    say('AUDIO then: audio freesound code <code>   (the code expires in 10 minutes)');
    say('AUDIO RESULT PASS freesound login');
    return EXIT.OK;
  }
  if (sub === 'code') {
    if (!code) die(EXIT.ARGS, 'audio freesound code <code>');
    const p = readJson(pkceFile(), null);
    if (!p || Date.now() - p.created > 10 * 60 * 1000) die(EXIT.ARGS, 'no recent login: run audio freesound login again (codes live 10 minutes)');
    const r = await exchangeCode({ clientId, code, verifier: p.verifier, redirect: p.redirect, secret: opt.secret ? getKey('FREESOUND_API_KEY') : undefined });
    say(`AUDIO freesound OAuth token stored, valid until ${r.expires}: audio fetch now downloads originals (wav/ogg/mp3)`);
    say('AUDIO RESULT PASS freesound code');
    return EXIT.OK;
  }
  die(EXIT.ARGS, 'usage: audio freesound status | login | code <code>');
}
