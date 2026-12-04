// DSP building blocks: biquads (BS.1770 K-weighting for any sample rate, Butterworth high/low-pass),
// a radix-2 FFT, and a polyphase FIR upsampler for true-peak measurement. Double precision throughout.

// ---------------------------------------------------------------- biquads
// coef: { b: [b0, b1, b2], a: [1, a1, a2] } (direct form, a0 normalised to 1)
export function biquad(x, { b, a }, out = new Float64Array(x.length)) {
  const [b0, b1, b2] = b; const a1 = a[1], a2 = a[2];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
    out[i] = yi;
  }
  return out;
}
export const cascade = (x, stages) => stages.reduce((s, c) => biquad(s, c), x);

// ITU-R BS.1770 K-weighting, designed for an arbitrary sample rate. The analog prototype parameters
// (f0, gain, Q of the high shelf; f0, Q of the RLB high-pass) are the ones that reproduce the 48 kHz
// coefficient table of BS.1770 (same derivation as libebur128); the bilinear transform with
// pre-warping K = tan(pi f0 / fs) gives the coefficients for other rates. Verified by `audio selftest`
// against the published 48 kHz values.
export function kWeighting(fs) {
  let f0 = 1681.974450955533; const G = 3.999843853973347; let Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / fs);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = {
    b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0],
    a: [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0],
  };
  f0 = 38.13547087602444; Q = 0.5003270373238773;
  K = Math.tan(Math.PI * f0 / fs);
  a0 = 1 + K / Q + K * K;
  const rlb = { b: [1, -2, 1], a: [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, rlb];
}
export const BS1770_48K = {
  shelf: { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [1, -1.69065929318241, 0.73248077421585] },
  rlb: { b: [1, -2, 1], a: [1, -1.99004745483398, 0.99007225036621] },
};

// RBJ cookbook 2nd-order high/low-pass.
export function rbj(type, fs, f0, Q = Math.SQRT1_2) {
  const w = 2 * Math.PI * f0 / fs, c = Math.cos(w), al = Math.sin(w) / (2 * Q);
  const a0 = 1 + al;
  const b = type === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [(1 - c) / 2, 1 - c, (1 - c) / 2];
  return { b: b.map((v) => v / a0), a: [1, -2 * c / a0, (1 - al) / a0] };
}
// 4th-order Butterworth = two biquads with Q 0.5412 and 1.3066.
export const butter4 = (type, fs, f0) => [rbj(type, fs, f0, 0.5411961), rbj(type, fs, f0, 1.3065630)];

// ---------------------------------------------------------------- FFT
// In-place iterative radix-2 complex FFT. re/im: Float64Array of length 2^k.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}
export const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));

// Power spectra of frames of a mono signal: returns { frames: [Float64Array(n/2+1)], hop, size }.
export function stft(x, { size = 2048, hop = 1024, maxFrames = 4000 } = {}) {
  const w = hann(size);
  const frames = [];
  const total = Math.max(1, Math.ceil((x.length - size) / hop) + 1);
  const step = total > maxFrames ? Math.ceil(total / maxFrames) * hop : hop;
  const re = new Float64Array(size), im = new Float64Array(size);
  const starts = [];
  if (x.length <= size) starts.push(0);
  else for (let s = 0; s + size <= x.length; s += step) starts.push(s);
  for (const s of starts) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < size && s + i < x.length; i++) re[i] = x[s + i] * w[i];
    fft(re, im);
    const p = new Float64Array(size / 2 + 1);
    for (let k = 0; k <= size / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    frames.push(p);
  }
  return { frames, hop: step, size, starts };
}

// ---------------------------------------------------------------- true peak
// Polyphase interpolation filter: windowed sinc (Kaiser beta 8), `taps` per phase, DC gain 1 per phase.
function besselI0(x) { let s = 1, t = 1; for (let k = 1; k < 40; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-12 * s) break; } return s; }
const FIR_CACHE = new Map();
export function interpFilter(L, taps = 16, beta = 8) {
  const key = `${L}/${taps}/${beta}`;
  if (FIR_CACHE.has(key)) return FIR_CACHE.get(key);
  const N = L * taps;
  const h = new Float64Array(N);
  const mid = (N - 1) / 2;
  const fc = 0.5 / L * 0.98; // cutoff just below the original Nyquist
  for (let n = 0; n < N; n++) {
    const t = n - mid;
    const sinc = t === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t);
    const r = 2 * n / (N - 1) - 1;
    h[n] = sinc * besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / besselI0(beta);
  }
  const phases = Array.from({ length: L }, (_, p) => {
    const ph = new Float64Array(taps);
    for (let t = 0; t < taps; t++) ph[t] = h[p + L * t];
    const s = ph.reduce((a, b) => a + b, 0);
    for (let t = 0; t < taps; t++) ph[t] /= s;
    return ph;
  });
  FIR_CACHE.set(key, phases);
  return phases;
}

// Max |x| after L-times oversampling (BS.1770 Annex 2). L = 4 below 96 kHz, 2 below 192 kHz.
export function truePeakLinear(x, fs) {
  const L = fs < 96000 ? 4 : fs < 192000 ? 2 : 1;
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
  if (L === 1) return peak;
  const phases = interpFilter(L);
  const taps = phases[0].length;
  // Interpolated values only where the filter has full support: zero history before an abrupt first
  // sample would add a Gibbs overshoot that is an artefact of the padding, not of the signal.
  for (let i = taps - 1; i < x.length; i++) {
    for (let p = 0; p < L; p++) {
      const ph = phases[p];
      let acc = 0;
      for (let t = 0; t < taps; t++) acc += ph[t] * x[i - t];
      const a = acc < 0 ? -acc : acc;
      if (a > peak) peak = a;
    }
  }
  return peak;
}

export const toDb = (lin) => (lin > 0 ? 20 * Math.log10(lin) : -Infinity);
export const powToDb = (p) => (p > 0 ? 10 * Math.log10(p) : -Infinity);
