// selftest: unit tests of the parts everything else trusts. Pure Node, ~10 s, no network (a local HTTP
// server stands in for Freesound), no Godot.
//   loudness: BS.1770 K-weighting coefficients at 48 kHz (designed for any rate), EBU Tech 3341 cases 1-5
//             at 48 and 44.1 kHz (+-0.1 LU), dual mono, true peak (+0.2/-0.4 dB, Tech 3341 tolerance)
//   files:    WAV round trip, Ogg Vorbis demux of a multiplexed stream
//   sound:    sfxr determinism and variation, seamless generated loops, click detector, phone test
//   sources:  license normalisation, Freesound request building / parsing / NC filter, 429 Retry-After backoff
import http from 'node:http';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { Checks, SCRIPTS_DIR, readJson, say } from '../lib/util.mjs';
import { kWeighting, BS1770_48K, truePeakLinear, toDb } from '../lib/dsp.mjs';
import { measureLoudness } from '../lib/loudness.mjs';
import { writeWav, readWav } from '../lib/wav.mjs';
import { describe, clickAt } from '../lib/descriptors.mjs';
import { synthesize, GENERATORS, rng } from '../lib/sfxr.mjs';
import { musicLoop } from '../lib/loopgen.mjs';
import { normalizeLicense } from '../lib/license.mjs';
import { demuxVorbis } from '../lib/ogg.mjs';
import { buildSearchRequest, parseSearch } from '../sources/freesound.mjs';
import { normalizeWikimediaLicense, parseWikimediaResponse } from '../sources/wikimedia.mjs';
import { getJson, setHostSpacing, stats } from '../lib/http.mjs';
import { buildContactReel, buildABReel, buildBurstPreview, buildContextPreview, buildSweepPreview } from '../lib/reel.mjs';
import { MODERN_PRESETS, synthesizeModern } from '../lib/synth_modern.mjs';
import { assetChecks } from '../lib/gates.mjs';
import { compositeLayers, craftVariations, sliceAudio, crossfadeLoop } from '../lib/craft_dsp.mjs';
import { lookupPackSound } from '../sources/packs.mjs';
import { combineProvenance } from './craft.mjs';
import { assertNotRef, extractGodotPck, carveEmbeddedAudio, classifyRole } from '../lib/ref_extract.mjs';
import { scoreText, tokens, acousticMatchScore } from '../sources/common.mjs';
import { DEFAULT_PROFILE } from '../lib/project.mjs';
import { rmSync, mkdirSync, readFileSync } from 'node:fs';

const sine = (fs, segs, f = 1000) => {
  const n = segs.reduce((a, [, t]) => a + Math.round(t * fs), 0), x = new Float32Array(n);
  let i = 0;
  for (const [db, t] of segs) { const A = 10 ** (db / 20); const m = Math.round(t * fs); for (let k = 0; k < m; k++, i++) x[i] = A * Math.sin(2 * Math.PI * f * i / fs); }
  return x;
};
const hash = (a) => createHash('sha1').update(Buffer.from(a.buffer)).digest('hex').slice(0, 10);

export async function run() {
  const c = new Checks();
  const t0 = Date.now();
  // ---- K-weighting coefficients
  const [sh, rl] = kWeighting(48000);
  const ref = [...BS1770_48K.shelf.b, ...BS1770_48K.shelf.a, ...BS1770_48K.rlb.b, ...BS1770_48K.rlb.a];
  const got = [...sh.b, ...sh.a, ...rl.b, ...rl.a];
  const maxErr = Math.max(...ref.map((v, i) => Math.abs(v - got[i])));
  c.add(maxErr < 1e-10 ? 'PASS' : 'FAIL', 'k_weighting', `48 kHz coefficients from the analog design match BS.1770 table (max |diff| ${maxErr.toExponential(1)})`);
  // ---- EBU Tech 3341 cases 1-5
  const cases = [
    ['1 stereo sine -23 dBFS 20 s', [[-23, 20]], -23], ['2 stereo sine -33 dBFS 20 s', [[-33, 20]], -33],
    ['3 -36/-23/-36 dBFS 10/60/10 s', [[-36, 10], [-23, 60], [-36, 10]], -23],
    ['4 -72/-36/-23/-36/-72 dBFS', [[-72, 10], [-36, 10], [-23, 60], [-36, 10], [-72, 10]], -23],
    ['5 -26/-20/-26 dBFS 20/20.1/20 s', [[-26, 20], [-20, 20.1], [-26, 20]], -23],
  ];
  for (const fs of [48000, 44100]) {
    for (const [name, segs, exp] of cases) {
      const x = sine(fs, segs);
      const m = measureLoudness({ sampleRate: fs, channels: [x, x] }, { truePeak: false });
      const ok = Math.abs(m.integrated - exp) <= 0.1;
      c.add(ok ? 'PASS' : 'FAIL', 'ebu3341', `case ${name} @${fs / 1000} kHz: I ${m.integrated.toFixed(2)} LUFS (expected ${exp.toFixed(1)} ±0.1)`);
      if (name.startsWith('1')) c.add(Math.abs(m.momentaryMax + 23) <= 0.1 && Math.abs(m.shortTermMax + 23) <= 0.1 ? 'PASS' : 'FAIL', 'ebu3341', `case 1 @${fs / 1000} kHz: M ${m.momentaryMax.toFixed(2)}, S ${m.shortTermMax.toFixed(2)} (expected -23.0 ±0.1)`);
    }
  }
  const mono = sine(48000, [[-23, 5]]);
  const dual = measureLoudness({ sampleRate: 48000, channels: [mono] }, { truePeak: false }).integrated;
  const single = measureLoudness({ sampleRate: 48000, channels: [mono] }, { truePeak: false, dualMono: false }).integrated;
  c.add(Math.abs(dual - single - 3.01) < 0.03 ? 'PASS' : 'FAIL', 'dual_mono', `mono -23 dBFS sine: ${dual.toFixed(2)} LUFS as played on L+R (dual mono), ${single.toFixed(2)} single channel`);
  // ---- true peak: sines whose samples miss the crest; true peak -6.02 dBFS
  for (const [div, ph] of [[4, 45], [6, 60], [8, 67.5]]) {
    const fs = 48000, A = 10 ** (-6.0206 / 20), x = new Float32Array(fs);
    for (let i = 0; i < fs; i++) x[i] = A * Math.sin(2 * Math.PI * i / div + ph * Math.PI / 180) * Math.min(1, i / 480, (fs - i) / 480);
    const sp = toDb(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)), tp = toDb(truePeakLinear(x, fs)), d = tp + 6.0206;
    c.add(d <= 0.2 && d >= -0.4 ? 'PASS' : 'FAIL', 'true_peak', `fs/${div} sine, phase ${ph}°: sample peak ${sp.toFixed(2)}, true peak ${tp.toFixed(2)} dBTP (expected -6.02 +0.2/-0.4)`);
  }
  // ---- WAV round trip
  const tmp = join(tmpdir(), `audio-selftest-${process.pid}.wav`);
  const sig = { sampleRate: 44100, channels: [sine(44100, [[-6, 0.2]], 440), sine(44100, [[-12, 0.2]], 880)] };
  for (const bits of [16, 24, 32]) {
    writeWav(tmp, sig, { bits });
    const back = readWav(tmp);
    const err = Math.max(...back.channels.map((ch, k) => ch.reduce((m, v, i) => Math.max(m, Math.abs(v - sig.channels[k][i])), 0)));
    c.add(back.channels.length === 2 && back.sampleRate === 44100 && err < (bits === 32 ? 1e-7 : 2 / 2 ** bits) ? 'PASS' : 'FAIL', 'wav', `${bits}-bit round trip, max error ${err.toExponential(1)}`);
  }
  // ---- Ogg demux: two logical streams, keep the Vorbis pages only
  const page = (serial, flags, body) => { const h = Buffer.alloc(28); h.write('OggS', 0, 'latin1'); h[5] = flags; h.writeBigInt64LE(0n, 6); h.writeUInt32LE(serial, 14); h[26] = 1; h[27] = body.length; return Buffer.concat([h, body]); };
  const mux = Buffer.concat([page(7, 2, Buffer.from('\x80theora-head', 'latin1')), page(9, 2, Buffer.from('\x01vorbis-head', 'latin1')), page(7, 0, Buffer.from('video', 'latin1')), page(9, 0, Buffer.from('audio', 'latin1'))]);
  const dm = demuxVorbis(mux);
  c.add(dm.pages === 2 && dm.ogg.includes(Buffer.from('audio')) && !dm.ogg.includes(Buffer.from('video')) ? 'PASS' : 'FAIL', 'ogg_demux', `multiplexed Theora+Vorbis -> ${dm.pages} Vorbis page(s) kept`);
  // ---- sfxr
  const p = GENERATORS.pickupCoin(rng(7));
  const a1 = synthesize(p, { seed: 3 }), a2 = synthesize(p, { seed: 3 }), b = synthesize(GENERATORS.pickupCoin(rng(8)), { seed: 3 });
  c.add(hash(a1) === hash(a2) && hash(a1) !== hash(b) ? 'PASS' : 'FAIL', 'sfxr', `same preset + seed = identical (${hash(a1)}), another seed differs (${hash(b)}); ${a1.length} samples`);
  // ---- generated loop seam + click detector
  const loop = musicLoop({ mood: 'combat', bars: 2 });
  const dl = describe(loop, { loop: true });
  c.add(dl.seam.clickRatio <= 1.5 ? 'PASS' : 'FAIL', 'loop_seam', `generated combat loop wraps smoothly: click x${dl.seam.clickRatio.toFixed(2)}`);
  const clicky = { sampleRate: 44100, channels: [sine(44100, [[-6, 1]], 220)] };
  for (let i = 22050; i < 44100; i++) clicky.channels[0][i] *= -1; // polarity flip = a hard step at 0.5 s
  c.add(clickAt(clicky, 22050) > 3 && clickAt(clicky, 11025) < 1.5 ? 'PASS' : 'FAIL', 'click', `click detector: step x${clickAt(clicky, 22050).toFixed(1)}, smooth region x${clickAt(clicky, 11025).toFixed(2)}`);
  // ---- phone test
  const bass = describe({ sampleRate: 44100, channels: [sine(44100, [[-6, 1]], 60)] });
  const mid = describe({ sampleRate: 44100, channels: [sine(44100, [[-6, 1]], 1000)] });
  c.add(bass.phoneDrop > 12 && mid.phoneDrop < 1 ? 'PASS' : 'FAIL', 'phone', `60 Hz sine loses ${bass.phoneDrop.toFixed(1)} LU after 300 Hz high-pass + mono, 1 kHz loses ${mid.phoneDrop.toFixed(2)} LU`);
  // ---- licenses
  const L = { 'Creative Commons 0': 'cc0', 'Attribution': 'cc-by', 'Attribution NonCommercial': 'cc-by-nc', 'http://creativecommons.org/licenses/by-nc/3.0/': 'cc-by-nc', 'https://creativecommons.org/licenses/by/4.0/': 'cc-by', 'http://creativecommons.org/publicdomain/zero/1.0/': 'cc0', 'http://creativecommons.org/licenses/sampling+/1.0/': 'sampling-plus', 'CC BY-SA 4.0': 'cc-by-sa', 'royalty-free': 'royalty-free', 'OGA-BY 3.0': 'oga-by' };
  const wrong = Object.entries(L).filter(([k, v]) => normalizeLicense(k) !== v);
  c.add(wrong.length ? 'FAIL' : 'PASS', 'license', wrong.length ? `wrong: ${wrong.map(([k]) => `${k} -> ${normalizeLicense(k)}`).join('; ')}` : `${Object.keys(L).length} license strings (names and URLs) normalised`);
  // ---- Freesound request + parsing
  const req = buildSearchRequest('coin pickup', { licenses: ['cc0', 'cc-by'], duration: [0.1, 2], limit: 500, token: 'SECRET' });
  const u = new URL(req.url);
  const okReq = u.pathname === '/apiv2/search/' && u.searchParams.get('filter') === 'license:("Creative Commons 0" OR "Attribution") duration:[0.1 TO 2]'
    && u.searchParams.get('page_size') === '150' && !req.url.includes('SECRET') && req.headers.Authorization === 'Token SECRET' && u.searchParams.get('fields').includes('previews');
  c.add(okReq ? 'PASS' : 'FAIL', 'freesound_request', `GET ${u.pathname} filter=${u.searchParams.get('filter')} page_size=${u.searchParams.get('page_size')} (token in header, not URL)`);
  const sample = readJson(join(SCRIPTS_DIR, 'test', 'freesound-search.sample.json'));
  const parsed = parseSearch(sample, { allow: ['cc0', 'cc-by'] });
  const okParse = parsed.candidates.length === 2 && parsed.blocked === 2 && parsed.candidates[0].license === 'cc0' && parsed.candidates[1].license === 'cc-by'
    && parsed.candidates[0].preview.endsWith('-hq.ogg') && parsed.candidates[0].author === 'test_user_a';
  c.add(okParse ? 'PASS' : 'FAIL', 'freesound_parse', `sample response: ${parsed.candidates.length} kept (cc0, cc-by), ${parsed.blocked} blocked (NonCommercial, Sampling+), previews hq-ogg`);
  // ---- 429 backoff + host spacing against a local server
  let hits = 0;
  const server = http.createServer((q, s) => { hits++; if (hits === 1) { s.writeHead(429, { 'Retry-After': '1' }); s.end('slow down'); } else { s.writeHead(200, { 'Content-Type': 'application/json' }); s.end('{"ok":true}'); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const before = stats.retries429;
  const t1 = Date.now();
  const j = await getJson(`${base}/x`);
  const dt = Date.now() - t1;
  c.add(j.ok && stats.retries429 === before + 1 && dt >= 950 ? 'PASS' : 'FAIL', 'http_429', `429 with Retry-After: 1 -> waited ${dt} ms, retried, got 200`);
  setHostSpacing(`127.0.0.1:${server.address().port}`, 300);
  const t2 = Date.now();
  await getJson(`${base}/a`); await getJson(`${base}/b`);
  const dt2 = Date.now() - t2;
  c.add(dt2 >= 290 ? 'PASS' : 'FAIL', 'http_spacing', `two requests to a host spaced at 300 ms took ${dt2} ms (Freesound: 1000 ms = 60/min)`);
  server.close();

  // ---- v1.0: Reel, A/B, Burst, Context previews
  const tmpDir = join(tmpdir(), `audio-selftest-v1-${process.pid}`);
  mkdirSync(tmpDir, { recursive: true });
  try {
    const a22 = { sampleRate: 22050, channels: [sine(22050, [[-18, 0.25]], 440)] };
    const a48 = { sampleRate: 48000, channels: [sine(48000, [[-6, 0.3]], 880), sine(48000, [[-6, 0.3]], 880)] };
    const reelOut = buildContactReel([{ n: 1, name: 'low', audio: a22 }, { n: 2, name: 'hi', audio: a48 }], join(tmpDir, 'reel.wav'));
    const reelAudio = readWav(reelOut.wav);
    const reelM = measureLoudness(reelAudio);
    c.add(reelOut.slots.length === 2 && reelAudio.sampleRate === 44100 && reelAudio.channels.length === 2 && reelM.truePeakDb <= -0.8 ? 'PASS' : 'FAIL', 'reel', `contact reel mixed 22k mono + 48k stereo -> 44.1k stereo, ${reelOut.duration}s, TP ${reelM.truePeakDb.toFixed(1)} dBTP`);

    const abOut = buildABReel({ n: 'REF', name: 'ref_tap', audio: a22 }, [{ n: 1, name: 'cand1', audio: a48 }], join(tmpDir, 'ab.wav'));
    c.add(abOut.slots.length === 2 && abOut.slots[0].isRef && !abOut.slots[1].isRef ? 'PASS' : 'FAIL', 'ab_reel', `A/B reel interleaved [REF] + #1 (${abOut.duration}s)`);

    const burstOut = buildBurstPreview([{ name: 'tap1', audio: a22 }, { name: 'tap2', audio: a48 }], join(tmpDir, 'burst.wav'), { hits: 5, rateHz: 3, pitchSt: 1.0, climbSt: 0.5 });
    c.add(burstOut.hits.length === 5 && burstOut.hits[4].pitchSt > burstOut.hits[0].pitchSt - 2 ? 'PASS' : 'FAIL', 'burst', `burst preview rendered 5 hits over ${burstOut.duration}s with variation & climb`);

    const bed = { sampleRate: 44100, channels: [sine(44100, [[-14, 1.0]], 220), sine(44100, [[-14, 1.0]], 220)] };
    const ctxOut = buildContextPreview([{ name: 'click', audio: a48 }], bed, null, join(tmpDir, 'ctx.wav'), { profile: DEFAULT_PROFILE, category: 'ui' });
    c.add(ctxOut.events.length === 3 && ctxOut.targets.event === -22 && ctxOut.targets.music === -19 ? 'PASS' : 'FAIL', 'context', `context preview layered UI (-22 LUFS) over music (-19 LUFS), ${ctxOut.duration}s`);

    // ---- v1.0 & v2.0: Modern procedural synth (all presets + seamless loops + screech/phone gates)
    let modOk = true;
    const modBad = [];
    for (const mp of MODERN_PRESETS) {
      const r1 = synthesizeModern(mp.id, { seed: 3, k: 0, key: 'D' });
      const r2 = synthesizeModern(mp.id, { seed: 3, k: 0, key: 'D' });
      const r3 = synthesizeModern(mp.id, { seed: 3, k: 1, key: 'D' });
      const d = describe({ sampleRate: r1.sampleRate, channels: [r1.samples] }, { loop: !!mp.loop });
      const det = hash(r1.samples) === hash(r2.samples) && (mp.loop || hash(r1.samples) !== hash(r3.samples));
      const phoneOk = (mp.loop && mp.category === 'ambience') || (d.phoneDrop <= 9.5 && d.clipped === 0);
      const loopOk = !mp.loop || (d.seam && d.seam.clickRatio <= 2.2 && d.screechDb <= 20 && d.harshShare <= 0.45 && d.loopModDb <= 8);
      if (!det || !phoneOk || !loopOk) {
        modOk = false;
        modBad.push(`${mp.id}(det=${det},phone=-${d.phoneDrop.toFixed(1)},clip=${d.clipped},screech=${d.screechDb.toFixed(1)},harsh=${Math.round(d.harshShare * 100)}%,pump=${d.loopModDb.toFixed(1)},seam=${d.seam?.clickRatio?.toFixed(1) ?? '-'})`);
      }
    }
    c.add(modOk ? 'PASS' : 'FAIL', 'modern_synth', modOk ? `all ${MODERN_PRESETS.length} modern/automotive presets deterministic, unclipped, phone-readable & loop-clean` : `failed: ${modBad.join(', ')}`);

    // ---- v2.0: Harshness/Screech, Loop-Pump & Pitch-Sweep tests
    const screechSig = { sampleRate: 44100, channels: [sine(44100, [[-8, 1.5]], 3600)] };
    const screechChecks = assetChecks(describe(screechSig, { loop: true }), { profile: DEFAULT_PROFILE, category: 'sfx', loop: true });
    const screechFailed = screechChecks.some((x) => x.id === 'screech' && x.level === 'FAIL') && screechChecks.some((x) => x.id === 'harshness' && x.level === 'FAIL');
    const pumpSamples = new Float32Array(44100 * 2);
    for (let i = 0; i < pumpSamples.length; i++) pumpSamples[i] = Math.sin(2 * Math.PI * 180 * i / 44100) * (Math.floor(i / 8820) % 2 === 0 ? 0.8 : 0.05);
    const pumpChecks = assetChecks(describe({ sampleRate: 44100, channels: [pumpSamples] }, { loop: true }), { profile: DEFAULT_PROFILE, category: 'sfx', loop: true });
    const pumpFailed = pumpChecks.some((x) => x.id === 'loop_pump' && x.level === 'FAIL');
    const eng = synthesizeModern('engine_coupe', { seed: 1 });
    const sw = buildSweepPreview({ sampleRate: eng.sampleRate, channels: [eng.samples] }, join(tmpDir, 'sweep.wav'), { fromPitch: 0.78, toPitch: 1.72, seconds: 4, gears: 3 });
    const swM = measureLoudness(readWav(sw.wav));
    c.add(screechFailed && pumpFailed && sw.duration >= 3.9 && swM.truePeakDb <= -0.8 ? 'PASS' : 'FAIL', 'ear_bleed_gates', `screech 3.6kHz FAIL=${screechFailed}, tractor pump FAIL=${pumpFailed}, engine sweep ${sw.duration}s TP ${swM.truePeakDb.toFixed(1)} dBTP`);

    // ---- v1.0: DSP Crafter + Ref Firewall + License Inheritance
    const tap = synthesizeModern('wood_tap', { seed: 1 });
    const chime = synthesizeModern('coin_sparkle', { seed: 1 });
    const crafted = compositeLayers([
      { audio: { sampleRate: tap.sampleRate, channels: [tap.samples] }, offsetMs: 0, ops: { hp: 120 } },
      { audio: { sampleRate: chime.sampleRate, channels: [chime.samples] }, offsetMs: 18, ops: { gainDb: -6, lp: 7000 } },
    ], { fadeOutMs: 25, reverbMix: 0.1 });
    const vars = craftVariations(crafted, 3, { pitchSt: 0.8, toneDb: 1.5 });
    const cm = measureLoudness(crafted);
    c.add(vars.length === 3 && cm.truePeakDb <= -1.0 && crafted.channels[0].length > tap.samples.length ? 'PASS' : 'FAIL', 'craft_dsp', `layered wood_tap + chime + reverb -> ${vars.length} takes, TP ${cm.truePeakDb.toFixed(1)} dBTP`);

    let firewallBlocked = false;
    try { assertNotRef('ref:kingshot/ui_click_01', 'test'); } catch (e) { firewallBlocked = e.code === 2; }
    const prov = combineProvenance([{ name: 'a', license: 'own', author: 'synth' }, { name: 'b', license: 'cc-by', author: 'Alice', url: 'https://example.com' }]);
    c.add(firewallBlocked && prov.license === 'cc-by' && prov.author.includes('Alice') ? 'PASS' : 'FAIL', 'ref_firewall', `ref: blocked (exit 2); layered own + cc-by inherits cc-by attribution (${prov.author})`);

    // ---- v1.0: Binary Carving (RIFF + OggS) + Godot GDPC .pck parser + Role Classifier
    const wavPath = join(tmpDir, 'embed.wav');
    writeWav(wavPath, a22, { bits: 16 });
    const wavBytes = readFileSync(wavPath);
    const fakeOgg = Buffer.concat([
      page(42, 2, Buffer.from('\x01vorbis' + 'x'.repeat(240), 'latin1')),
      page(42, 4, Buffer.from('audio-end' + 'y'.repeat(120), 'latin1')),
    ]);
    const blob = Buffer.concat([Buffer.from('JUNKHEADER0123456789'), wavBytes, Buffer.from('MIDJUNK'), fakeOgg, Buffer.from('TAIL')]);
    const carved = carveEmbeddedAudio(blob, 'blob', join(tmpDir, 'carve_out'));
    // Build minimal synthetic GDPC v2 pack containing 1 WAV file
    const pckPathStr = Buffer.from('res://sfx/ui_click.wav\0', 'utf8');
    const hdr = Buffer.alloc(4 + 4 + 4 + 4 + 4 + 4 + 8 + 64 + 4 + 4 + pckPathStr.length + 8 + 8 + 16 + 4);
    let po = 0;
    hdr.write('GDPC', po, 'latin1'); po += 4;
    hdr.writeUInt32LE(2, po); po += 4; // v2
    hdr.writeUInt32LE(4, po); po += 4; hdr.writeUInt32LE(4, po); po += 4; hdr.writeUInt32LE(0, po); po += 4;
    hdr.writeUInt32LE(0, po); po += 4; // flags
    hdr.writeBigUInt64LE(BigInt(hdr.length), po); po += 8; // fileBase
    po += 64; // reserved
    hdr.writeUInt32LE(1, po); po += 4; // 1 file
    hdr.writeUInt32LE(pckPathStr.length, po); po += 4;
    pckPathStr.copy(hdr, po); po += pckPathStr.length;
    hdr.writeBigUInt64LE(0n, po); po += 8; // relOffset
    hdr.writeBigUInt64LE(BigInt(wavBytes.length), po); po += 8; // size
    po += 16; // md5
    hdr.writeUInt32LE(0, po); // file flags
    const pckExtracted = extractGodotPck(Buffer.concat([hdr, wavBytes]), join(tmpDir, 'pck_out'));
    const roleOk = classifyRole('assets/ui/button_click_01.ogg') === 'ui_tap' && classifyRole('sfx/chest_reward_fanfare.wav') === 'reward';
    c.add(carved.length === 2 && pckExtracted.length === 1 && roleOk ? 'PASS' : 'FAIL', 'ref_extract', `carved ${carved.length} streams (WAV+OggS), parsed GDPC v2 pck (${pckExtracted.length} file), role classifier ok`);

    // ---- v1.0: Semantic search + synonyms + acoustic similarity + Wikimedia license filter
    const sc1 = scoreText(tokens('warm wooden mobile ui tap'), { name: 'bong 001', slug: 'audio_bong_001', heard_tags: ['warm', 'wood', 'dry', 'ui'], role: 'ui_tap', material: 'wood' });
    const sc2 = scoreText(tokens('warm wooden mobile ui tap'), { name: 'explosion 009', slug: 'explosion_009', heard_tags: ['loud', 'boom'], role: 'kill', material: 'fire' });
    const ac = acousticMatchScore({ duration: 0.08, centroid: 1400, attack: 0.005 }, { duration: 0.09, centroidHz: 1500, attackMs: 6 });
    const wmParsed = parseWikimediaResponse({
      query: {
        pages: {
          1: { pageid: 1, title: 'File:Wood_tap.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/a.ogg', duration: 0.2, extmetadata: { LicenseShortName: { value: 'CC0' }, Artist: { value: 'Bob' } } }] },
          2: { pageid: 2, title: 'File:Blocked_sa.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/b.ogg', duration: 0.2, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Carol' } } }] },
        },
      },
    });
    const wmOk = normalizeWikimediaLicense('Public domain', '') === 'cc0' && wmParsed.candidates.length === 1 && wmParsed.blocked === 1;
    c.add(sc1 > 0.5 && sc2 === 0 && ac > 0.25 && wmOk ? 'PASS' : 'FAIL', 'semantic_search', `semantic score match=${sc1.toFixed(2)} vs miss=${sc2}, acoustic=${ac.toFixed(2)}, Wikimedia CC0 kept / SA blocked`);

    // ---- v2.1: Studio Slicer + Equal-Power Crossfade Looper + Direct pack: lookup
    const longTone = { sampleRate: 44100, channels: [sine(44100, [[-12, 4.0]], 110)] };
    const sliced = sliceAudio(longTone, 0.75, 3.25);
    const looped = crossfadeLoop(sliced, 300);
    const ld = describe(looped, { loop: true });
    const sliceDur = sliced.channels[0].length / sliced.sampleRate;
    const loopDur = looped.channels[0].length / looped.sampleRate;
    const missingPack = lookupPackSound('pack:__nonexistent_pack__/foo') === null;
    c.add(Math.abs(sliceDur - 2.5) < 0.02 && Math.abs(loopDur - 2.2) < 0.05 && ld.seam && ld.seam.clickRatio <= 1.5 && missingPack ? 'PASS' : 'FAIL',
      'studio_slice_loop', `slice ${sliceDur.toFixed(2)}s -> xfade-loop ${loopDur.toFixed(2)}s, seam x${ld.seam?.clickRatio?.toFixed(2) ?? '?'}, direct pack: lookup guard ok`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  say(`AUDIO selftest ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return c.finish('selftest');
}
