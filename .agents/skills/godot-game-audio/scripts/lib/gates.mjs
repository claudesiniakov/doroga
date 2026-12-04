// Gates on a single sound, from its descriptors and the context it will be used in.
// Each returns [{ level: PASS|WARN|FAIL|NOTE, id, msg }]. Thresholds marked "heuristic" are starting
// points from practice, not standards (references/verification.md lists them with their sources).
import { targetFor, isLoopCategory, isOneShotCategory } from './project.mjs';
import { levelFor } from './loudness.mjs';
import { checkPolicy, LICENSES } from './license.mjs';

const fx = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-inf');

// ctx: { profile, category, loop, spatial, name }
export function assetChecks(d, ctx) {
  const out = [];
  const add = (level, id, msg) => out.push({ level, id, msg: ctx.name ? `${ctx.name}: ${msg}` : msg });
  const cat = ctx.category ?? 'sfx';
  const t = targetFor(ctx.profile, cat);
  const loop = ctx.loop ?? isLoopCategory(cat);
  const oneShot = !loop && isOneShotCategory(cat);

  // clipping and overs: a clipped source cannot be repaired by gain
  if (d.clipped > 0 || d.overFullScale > 0) add('FAIL', 'clipping', `${d.clipped} clipped sample(s) at full scale${d.overFullScale ? `, ${d.overFullScale} over 1.0` : ''}: pick another take or re-render it below 0 dBFS`);
  else add('PASS', 'clipping', 'no clipped samples');

  // level vs category target (gain is applied in the sound bank, so this is a WARN on the raw asset)
  const lvl = levelFor(d, t.measure);
  if (!Number.isFinite(lvl)) add('FAIL', 'silent', 'no signal above the -70 LUFS gate');
  else {
    const diff = lvl - t.lufs;
    const what = `${fx(lvl)} LUFS ${t.measure.replace('_', ' ')} vs ${cat} target ${fx(t.lufs)} ±${t.tol}`;
    if (Math.abs(diff) <= t.tol) add('PASS', 'loudness', what);
    else if (Math.abs(diff) <= 6) add('NOTE', 'loudness', `${what}: bank gain ${fx(-diff)} dB`);
    else add('WARN', 'loudness', `${what}: ${fx(Math.abs(diff))} dB too ${diff > 0 ? 'loud' : 'quiet'} - the bank will apply ${fx(-diff)} dB${diff > 0 ? ' (heavily compressed sources stay dense after turning down)' : ' (raises the noise floor)'}`);
  }

  // true peak after the bank gain would bring it to target
  const gainToTarget = Number.isFinite(lvl) ? t.lufs - lvl : 0;
  const tpAfter = d.truePeakDb + gainToTarget;
  if (tpAfter > t.ceiling + 0.05) add('WARN', 'true_peak', `true peak ${fx(d.truePeakDb)} dBTP -> ${fx(tpAfter)} dBTP at target level (ceiling ${t.ceiling}): too peaky for its loudness; the limiter will work hard`);

  // phone test (heuristic): what is left on a phone speaker (300 Hz high-pass, mono)
  const mobile = ['mobile', 'handheld', 'web'].includes(ctx.profile.platform);
  const crit = ['sfx', 'ui', 'tick', 'voice'].includes(cat);
  if (Number.isFinite(d.phoneDrop)) {
    const msg = `phone test: ${fx(d.phoneDrop)} LU quieter after 300 Hz high-pass + mono (${Math.round(d.lowShare * 100)}% of energy below 250 Hz)`;
    if (d.phoneDrop > 12) add(mobile && crit ? 'FAIL' : 'WARN', 'phone', `${msg}: the cue disappears on phone speakers - add upper harmonics / a click layer above 1 kHz`);
    else if (d.phoneDrop > 6) add('WARN', 'phone', `${msg}: thin on phones`);
    else add('PASS', 'phone', msg);
  }

  // DC, silence, format
  if (d.dc > 0.01) add('WARN', 'dc', `DC offset ${(d.dc * 100).toFixed(1)}% of full scale: clicks on start/stop and wastes headroom`);
  if (oneShot && d.headSilence > 0.02) add('WARN', 'head_silence', `${Math.round(d.headSilence * 1000)} ms of silence before the sound: it will feel late (import trims it: edit/trim)`);
  if (oneShot && d.tailSilence > 0.5) add('NOTE', 'tail_silence', `${d.tailSilence.toFixed(2)} s of trailing silence (trimmed on import)`);
  if (d.sampleRate > 48000) add('WARN', 'sample_rate', `${d.sampleRate} Hz: no audible benefit above 48 kHz, ${Math.round(d.sampleRate / 44100 * 10) / 10}x the memory (import force/max_rate)`);
  if (d.channels > 1 && d.correlation < 0) add('WARN', 'phase', `stereo correlation ${d.correlation.toFixed(2)}: channels cancel in mono (phones, mono speakers)`);
  if (d.channels > 1 && oneShot && d.correlation > 0.98) add('NOTE', 'mono', `stereo but correlation ${d.correlation.toFixed(2)}: effectively mono - import as mono (half the memory)`);
  if (d.channels > 1 && ctx.spatial === '3d') add('WARN', 'spatial_stereo', 'stereo source on a 3D event: positional players need mono for proper panning');
  if (oneShot && d.duration > (ctx.profile.budgets?.sfx_max_seconds ?? 4)) add('NOTE', 'long_sfx', `${d.duration.toFixed(1)} s one-shot: consider trimming or Ogg`);

  // loops & continuous ear-bleed protection (catches chainsaw buzz, screaming tire skids, tractor pumping)
  if (loop) {
    if (Number.isFinite(d.screechDb) && cat !== 'music') {
      const smsg = `narrowband screech +${fx(d.screechDb)} dB in 1.5-6 kHz (<=17 dB clean)`;
      if (d.screechDb > 21) add('FAIL', 'screech', `${smsg}: painful ear-piercing tonal screech/buzz (low-pass or replace source)`);
      else if (d.screechDb > 17) add('WARN', 'screech', `${smsg}: harsh tonal spike in upper mids`);
      else add('PASS', 'screech', smsg);
    }
    if (Number.isFinite(d.harshShare) && cat !== 'music') {
      const hmsg = `harsh 2.2-6 kHz energy ${Math.round(d.harshShare * 100)}% (<=45% comfortable for continuous loop)`;
      if (d.harshShare > 0.50) add('FAIL', 'harshness', `${hmsg}: fatiguing shrill/buzzy continuous loop`);
      else if (d.harshShare > 0.36) add('WARN', 'harshness', `${hmsg}: bright/tiring over time`);
      else add('PASS', 'harshness', hmsg);
    }
    if (Number.isFinite(d.loopModDb) && cat !== 'music' && d.duration >= 0.5) {
      const pmsg = `loop amplitude modulation ${fx(d.loopModDb)} dB (P95-P10 of 100 ms RMS)`;
      if (d.loopModDb > 10) add('FAIL', 'loop_pump', `${pmsg}: audible choppy/tractor pumping inside loop`);
      else if (d.loopModDb > 6) add('WARN', 'loop_pump', `${pmsg}: uneven loudness across loop cycle`);
      else add('PASS', 'loop_pump', pmsg);
    }
    if (!d.seam) add('WARN', 'loop', 'loop expected but no seam measured');
    else {
      const s = d.seam;
      // the click ratio is the test; a level jump only matters for steady beds (ambience): music
      // legitimately starts on a loud downbeat after a quiet bar end
      const bed = cat === 'ambience';
      const msg = `loop seam click x${s.clickRatio.toFixed(1)} of the material's own sharpest step (<=1.5 smooth), level jump ${s.levelDiffDb.toFixed(1)} dB`;
      if (s.clickRatio > 3 || (bed && s.levelDiffDb > 6)) add('FAIL', 'loop_seam', `${msg}: audible click/jump at the loop point`);
      else if (s.clickRatio > 1.5 || (bed && s.levelDiffDb > 3)) add('WARN', 'loop_seam', `${msg}: may be audible`);
      else add('PASS', 'loop_seam', msg);
    }
  }
  return out;
}

export function licenseChecks(c, allow, { name } = {}) {
  const pol = checkPolicy(c.license, allow);
  const L = LICENSES[c.license] ?? LICENSES.unknown;
  const who = name ? `${name}: ` : '';
  if (!pol.ok) return [{ level: 'FAIL', id: 'license', msg: `${who}${pol.reason}${L.commercial === false ? ' (non-commercial: cannot ship in a sold game)' : ''}` }];
  return [{ level: 'PASS', id: 'license', msg: `${who}${L.label}${L.attribution ? ' (attribution required)' : ''}` }];
}
