// keys: API keys stored per user (not in the skill, not in projects).
//   audio keys show                       which keys are set and where from (masked)
//   audio keys set <NAME> <value>         NAME: FREESOUND_API_KEY | FREESOUND_CLIENT_ID
//   audio keys unset <NAME>
import { EXIT, die, say } from '../lib/util.mjs';
import { KEY_NAMES, getKey, keySource, keyExpiry, setKey, mask } from '../lib/keys.mjs';

export async function run(opt) {
  const [sub = 'show', name, value] = opt._;
  if (sub === 'show') {
    for (const n of KEY_NAMES) {
      const exp = keyExpiry(n);
      say(`AUDIO key ${n.padEnd(24)} ${keySource(n) ? `${mask(getKey(n)) || '(expired)'} (${keySource(n)}${exp ? `, expires ${exp}` : ''})` : 'not set'}`);
    }
    say('AUDIO RESULT PASS keys');
    return EXIT.OK;
  }
  if (!KEY_NAMES.includes(name)) die(EXIT.ARGS, `key name must be one of ${KEY_NAMES.join(', ')}`);
  if (sub === 'set') {
    if (!value) die(EXIT.ARGS, 'audio keys set <NAME> <value>');
    say(`AUDIO key ${name} saved to ${setKey(name, value)} (${mask(value)})`);
    say('AUDIO RESULT PASS keys');
    return EXIT.OK;
  }
  if (sub === 'unset') { setKey(name, null); say(`AUDIO key ${name} removed`); say('AUDIO RESULT PASS keys'); return EXIT.OK; }
  die(EXIT.ARGS, 'usage: audio keys show | set <NAME> <value> | unset <NAME>');
}
