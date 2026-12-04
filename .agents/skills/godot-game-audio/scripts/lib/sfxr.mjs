// sfxr in Node: a port of DrPetter's sfxr synthesis loop and its seven generators (sfxr is MIT
// licensed, http://www.drpetter.se/project_sfxr.html; parameter names follow jsfxr). Deterministic: every
// random draw comes from a seeded PRNG, so a preset + seed always gives the same file.
// Output: Float32Array mono at 44100 Hz (sfxr's native rate; envelope lengths are in 44.1 kHz samples).

export const SAMPLE_RATE = 44100;

export function rng(seed = 1) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  const next = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, frnd: (r) => next() * r, rnd: (n) => Math.floor(next() * (n + 1)) };
}

export const WAVES = ['square', 'sawtooth', 'sine', 'noise'];

export function defaults() {
  return {
    wave_type: 0, p_base_freq: 0.3, p_freq_limit: 0, p_freq_ramp: 0, p_freq_dramp: 0, p_duty: 0, p_duty_ramp: 0,
    p_vib_strength: 0, p_vib_speed: 0, p_vib_delay: 0,
    p_env_attack: 0, p_env_sustain: 0.3, p_env_decay: 0.4, p_env_punch: 0,
    p_lpf_resonance: 0, p_lpf_freq: 1, p_lpf_ramp: 0, p_hpf_freq: 0, p_hpf_ramp: 0,
    p_pha_offset: 0, p_pha_ramp: 0, p_repeat_speed: 0, p_arp_speed: 0, p_arp_mod: 0,
    sound_vol: 0.5,
  };
}

// The seven sfxr generators, verbatim logic (frnd(x) = uniform [0,x), rnd(n) = integer 0..n).
export const GENERATORS = {
  pickupCoin(R) {
    const p = defaults();
    p.p_base_freq = 0.4 + R.frnd(0.5); p.p_env_attack = 0; p.p_env_sustain = R.frnd(0.1); p.p_env_decay = 0.1 + R.frnd(0.4); p.p_env_punch = 0.3 + R.frnd(0.3);
    if (R.rnd(1)) { p.p_arp_speed = 0.5 + R.frnd(0.2); p.p_arp_mod = 0.2 + R.frnd(0.4); }
    return p;
  },
  laserShoot(R) {
    const p = defaults();
    p.wave_type = R.rnd(2);
    if (p.wave_type === 2 && R.rnd(1)) p.wave_type = R.rnd(1);
    p.p_base_freq = 0.5 + R.frnd(0.5); p.p_freq_limit = p.p_base_freq - 0.2 - R.frnd(0.6);
    if (p.p_freq_limit < 0.2) p.p_freq_limit = 0.2;
    p.p_freq_ramp = -0.15 - R.frnd(0.2);
    if (R.rnd(2) === 0) { p.p_base_freq = 0.3 + R.frnd(0.6); p.p_freq_limit = R.frnd(0.1); p.p_freq_ramp = -0.35 - R.frnd(0.3); }
    if (R.rnd(1)) { p.p_duty = R.frnd(0.5); p.p_duty_ramp = R.frnd(0.2); } else { p.p_duty = 0.4 + R.frnd(0.5); p.p_duty_ramp = -R.frnd(0.7); }
    p.p_env_attack = 0; p.p_env_sustain = 0.1 + R.frnd(0.2); p.p_env_decay = R.frnd(0.4);
    if (R.rnd(1)) p.p_env_punch = R.frnd(0.3);
    if (R.rnd(2) === 0) { p.p_pha_offset = R.frnd(0.2); p.p_pha_ramp = -R.frnd(0.2); }
    if (R.rnd(1)) p.p_hpf_freq = R.frnd(0.3);
    return p;
  },
  explosion(R) {
    const p = defaults();
    p.wave_type = 3;
    if (R.rnd(1)) { p.p_base_freq = 0.1 + R.frnd(0.4); p.p_freq_ramp = -0.1 + R.frnd(0.4); } else { p.p_base_freq = 0.2 + R.frnd(0.7); p.p_freq_ramp = -0.2 - R.frnd(0.2); }
    p.p_base_freq *= p.p_base_freq;
    if (R.rnd(4) === 0) p.p_freq_ramp = 0;
    if (R.rnd(2) === 0) p.p_repeat_speed = 0.3 + R.frnd(0.5);
    p.p_env_attack = 0; p.p_env_sustain = 0.1 + R.frnd(0.3); p.p_env_decay = R.frnd(0.5);
    if (R.rnd(1) === 0) { p.p_pha_offset = -0.3 + R.frnd(0.9); p.p_pha_ramp = -R.frnd(0.3); }
    p.p_env_punch = 0.2 + R.frnd(0.6);
    if (R.rnd(1)) { p.p_vib_strength = R.frnd(0.7); p.p_vib_speed = R.frnd(0.6); }
    if (R.rnd(2) === 0) { p.p_arp_speed = 0.6 + R.frnd(0.3); p.p_arp_mod = 0.8 - R.frnd(1.6); }
    return p;
  },
  powerUp(R) {
    const p = defaults();
    if (R.rnd(1)) p.wave_type = 1; else p.p_duty = R.frnd(0.6);
    if (R.rnd(1)) { p.p_base_freq = 0.2 + R.frnd(0.3); p.p_freq_ramp = 0.1 + R.frnd(0.4); p.p_repeat_speed = 0.4 + R.frnd(0.4); }
    else { p.p_base_freq = 0.2 + R.frnd(0.3); p.p_freq_ramp = 0.05 + R.frnd(0.2); if (R.rnd(1)) { p.p_vib_strength = R.frnd(0.7); p.p_vib_speed = R.frnd(0.6); } }
    p.p_env_attack = 0; p.p_env_sustain = R.frnd(0.4); p.p_env_decay = 0.1 + R.frnd(0.4);
    return p;
  },
  hitHurt(R) {
    const p = defaults();
    p.wave_type = R.rnd(2);
    if (p.wave_type === 2) p.wave_type = 3;
    if (p.wave_type === 0) p.p_duty = R.frnd(0.6);
    p.p_base_freq = 0.2 + R.frnd(0.6); p.p_freq_ramp = -0.3 - R.frnd(0.4);
    p.p_env_attack = 0; p.p_env_sustain = R.frnd(0.1); p.p_env_decay = 0.1 + R.frnd(0.2);
    if (R.rnd(1)) p.p_hpf_freq = R.frnd(0.3);
    return p;
  },
  jump(R) {
    const p = defaults();
    p.wave_type = 0; p.p_duty = R.frnd(0.6); p.p_base_freq = 0.3 + R.frnd(0.3); p.p_freq_ramp = 0.1 + R.frnd(0.2);
    p.p_env_attack = 0; p.p_env_sustain = 0.1 + R.frnd(0.3); p.p_env_decay = 0.1 + R.frnd(0.2);
    if (R.rnd(1)) p.p_hpf_freq = R.frnd(0.3);
    if (R.rnd(1)) p.p_lpf_freq = 1 - R.frnd(0.6);
    return p;
  },
  blipSelect(R) {
    const p = defaults();
    p.wave_type = R.rnd(1);
    if (p.wave_type === 0) p.p_duty = R.frnd(0.6);
    p.p_base_freq = 0.2 + R.frnd(0.4); p.p_env_attack = 0; p.p_env_sustain = 0.1 + R.frnd(0.1); p.p_env_decay = R.frnd(0.2); p.p_hpf_freq = 0.1;
    return p;
  },
};

const BIPOLAR = new Set(['p_freq_ramp', 'p_freq_dramp', 'p_duty_ramp', 'p_pha_offset', 'p_pha_ramp', 'p_lpf_ramp', 'p_hpf_ramp', 'p_arp_mod']);
export function clampParams(p) {
  const out = { ...p };
  for (const [k, v] of Object.entries(out)) {
    if (!k.startsWith('p_')) continue;
    out[k] = BIPOLAR.has(k) ? Math.max(-1, Math.min(1, v)) : Math.max(0, Math.min(1, v));
  }
  return out;
}

// sfxr's "mutate": every parameter moves by +-amount/2 with probability 1/2. `keys` limits which
// parameters may move (variations of one event should keep its character: pitch, envelope, filter).
export const SAFE_MUTATE = ['p_base_freq', 'p_freq_ramp', 'p_duty', 'p_env_sustain', 'p_env_decay', 'p_env_punch', 'p_lpf_freq', 'p_hpf_freq', 'p_vib_speed'];
// Unlike sfxr's button, a variation always moves pitch and decay (otherwise a mutation can land only on
// parameters that do nothing for this sound and produce an identical copy). `k` alternates the pitch
// direction so variations spread around the base: base_freq +-0.012..0.03 is roughly +-0.7..1.8
// semitones at typical base_freq 0.4-0.6 (frequency ~ base_freq^2).
export function mutate(p, R, { amount = 0.1, keys = SAFE_MUTATE, k = 1 } = {}) {
  const out = { ...p };
  for (const key of keys) {
    if (key === 'p_base_freq') { const d = 0.012 + R.frnd(0.018); out[key] = (out[key] ?? 0) + (k % 2 ? d : -d) * (1 + Math.floor((k - 1) / 2) * 0.5); continue; }
    if (key === 'p_env_decay') { out[key] = (out[key] ?? 0) * (0.85 + R.frnd(0.3)); continue; }
    if (R.rnd(1)) out[key] = (out[key] ?? 0) + R.frnd(amount) - amount / 2;
  }
  return clampParams(out);
}

// The synthesis loop (ResetSample + SynthSample of sfxr).
export function synthesize(params, { seed = 1, maxSeconds = 5 } = {}) {
  const p = { ...defaults(), ...params };
  const R = rng(seed ^ 0x5f3759df);
  const out = [];
  const master_vol = 0.05;
  let fperiod, period, fmaxperiod, fslide, fdslide, square_duty, square_slide, arp_mod, arp_time, arp_limit;
  let fltp, fltdp, fltw, fltw_d, fltdmp, fltphp, flthp, flthp_d, vib_phase, vib_speed, vib_amp;
  let env_vol, env_stage, env_time, fphase, fdphase, iphase, ipp, rep_time, rep_limit;
  const env_length = [0, 0, 0];
  const phaser_buffer = new Float64Array(1024);
  const noise_buffer = new Float64Array(32);
  let phase = 0;
  const reset = (restart) => {
    if (!restart) phase = 0;
    fperiod = 100 / (p.p_base_freq * p.p_base_freq + 0.001);
    period = Math.floor(fperiod);
    fmaxperiod = 100 / (p.p_freq_limit * p.p_freq_limit + 0.001);
    fslide = 1 - Math.pow(p.p_freq_ramp, 3) * 0.01;
    fdslide = -Math.pow(p.p_freq_dramp, 3) * 0.000001;
    square_duty = 0.5 - p.p_duty * 0.5;
    square_slide = -p.p_duty_ramp * 0.00005;
    arp_mod = p.p_arp_mod >= 0 ? 1 - Math.pow(p.p_arp_mod, 2) * 0.9 : 1 + Math.pow(p.p_arp_mod, 2) * 10;
    arp_time = 0;
    arp_limit = Math.floor(Math.pow(1 - p.p_arp_speed, 2) * 20000 + 32);
    if (p.p_arp_speed === 1) arp_limit = 0;
    if (!restart) {
      fltp = 0; fltdp = 0;
      fltw = Math.pow(p.p_lpf_freq, 3) * 0.1;
      fltw_d = 1 + p.p_lpf_ramp * 0.0001;
      fltdmp = 5 / (1 + Math.pow(p.p_lpf_resonance, 2) * 20) * (0.01 + fltw);
      if (fltdmp > 0.8) fltdmp = 0.8;
      fltphp = 0;
      flthp = Math.pow(p.p_hpf_freq, 2) * 0.1;
      flthp_d = 1 + p.p_hpf_ramp * 0.0003;
      vib_phase = 0;
      vib_speed = Math.pow(p.p_vib_speed, 2) * 0.01;
      vib_amp = p.p_vib_strength * 0.5;
      env_vol = 0; env_stage = 0; env_time = 0;
      env_length[0] = Math.floor(p.p_env_attack * p.p_env_attack * 100000);
      env_length[1] = Math.floor(p.p_env_sustain * p.p_env_sustain * 100000);
      env_length[2] = Math.floor(p.p_env_decay * p.p_env_decay * 100000);
      fphase = Math.pow(p.p_pha_offset, 2) * 1020;
      if (p.p_pha_offset < 0) fphase = -fphase;
      fdphase = Math.pow(p.p_pha_ramp, 2);
      if (p.p_pha_ramp < 0) fdphase = -fdphase;
      iphase = Math.abs(Math.floor(fphase));
      ipp = 0;
      phaser_buffer.fill(0);
      for (let i = 0; i < 32; i++) noise_buffer[i] = R.frnd(2) - 1;
      rep_time = 0;
      rep_limit = Math.floor(Math.pow(1 - p.p_repeat_speed, 2) * 20000 + 32);
      if (p.p_repeat_speed === 0) rep_limit = 0;
    }
  };
  reset(false);
  let playing = true;
  const maxLen = Math.round(maxSeconds * SAMPLE_RATE);
  const wave = p.wave_type;
  for (let t = 0; t < maxLen && playing; t++) {
    rep_time++;
    if (rep_limit !== 0 && rep_time >= rep_limit) { rep_time = 0; reset(true); }
    arp_time++;
    if (arp_limit !== 0 && arp_time >= arp_limit) { arp_limit = 0; fperiod *= arp_mod; }
    fslide += fdslide;
    fperiod *= fslide;
    if (fperiod > fmaxperiod) { fperiod = fmaxperiod; if (p.p_freq_limit > 0) playing = false; }
    let rfperiod = fperiod;
    if (vib_amp > 0) { vib_phase += vib_speed; rfperiod = fperiod * (1 + Math.sin(vib_phase) * vib_amp); }
    period = Math.floor(rfperiod);
    if (period < 8) period = 8;
    square_duty += square_slide;
    if (square_duty < 0) square_duty = 0;
    if (square_duty > 0.5) square_duty = 0.5;
    env_time++;
    if (env_time > env_length[env_stage]) {
      env_time = 0; env_stage++;
      if (env_stage === 3) { playing = false; break; }
    }
    if (env_stage === 0) env_vol = env_length[0] ? env_time / env_length[0] : 1;
    if (env_stage === 1) env_vol = 1 + Math.pow(1 - env_time / Math.max(1, env_length[1]), 1) * 2 * p.p_env_punch;
    if (env_stage === 2) env_vol = 1 - env_time / Math.max(1, env_length[2]);
    fphase += fdphase;
    iphase = Math.abs(Math.floor(fphase));
    if (iphase > 1023) iphase = 1023;
    if (flthp_d !== 0) { flthp *= flthp_d; if (flthp < 0.00001) flthp = 0.00001; if (flthp > 0.1) flthp = 0.1; }
    let ssample = 0;
    for (let si = 0; si < 8; si++) {
      let sample = 0;
      phase++;
      if (phase >= period) {
        phase %= period;
        if (wave === 3) for (let i = 0; i < 32; i++) noise_buffer[i] = R.frnd(2) - 1;
      }
      const fp = phase / period;
      if (wave === 0) sample = fp < square_duty ? 0.5 : -0.5;
      else if (wave === 1) sample = 1 - fp * 2;
      else if (wave === 2) sample = Math.sin(fp * 2 * Math.PI);
      else sample = noise_buffer[Math.floor(phase * 32 / period)];
      const pp = fltp;
      fltw *= fltw_d;
      if (fltw < 0) fltw = 0;
      if (fltw > 0.1) fltw = 0.1;
      if (p.p_lpf_freq !== 1) { fltdp += (sample - fltp) * fltw; fltdp -= fltdp * fltdmp; } else { fltp = sample; fltdp = 0; }
      fltp += fltdp;
      fltphp += fltp - pp;
      fltphp -= fltphp * flthp;
      sample = fltphp;
      phaser_buffer[ipp & 1023] = sample;
      sample += phaser_buffer[(ipp - iphase + 1024) & 1023];
      ipp = (ipp + 1) & 1023;
      ssample += sample * env_vol;
    }
    ssample = ssample / 8 * master_vol;
    ssample *= 2 * p.sound_vol;
    out.push(Math.max(-1, Math.min(1, ssample)));
  }
  // 2 ms fade-out so a cut envelope never ends on a click
  const f = Float32Array.from(out);
  const fade = Math.min(f.length, Math.round(0.002 * SAMPLE_RATE));
  for (let i = 0; i < fade; i++) f[f.length - 1 - i] *= i / fade;
  return f;
}
