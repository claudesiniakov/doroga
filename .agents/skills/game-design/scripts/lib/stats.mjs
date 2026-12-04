// Statistics helpers: seeded RNG, quantiles, harmonic numbers.

// mulberry32: small, fast, deterministic per seed - reproducible Monte Carlo runs.
export function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const finite = sorted.filter(Number.isFinite);
  if (finite.length < sorted.length * q) return Infinity; // more than (1-q) never reached
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}
export function summary(values) {
  const s = [...values].sort((a, b) => a - b);
  const finite = s.filter(Number.isFinite);
  const mean = finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : NaN;
  return { n: s.length, reached: finite.length, mean, p10: quantile(s, 0.1), p50: quantile(s, 0.5), p90: quantile(s, 0.9), p99: quantile(s, 0.99), min: s[0], max: s[s.length - 1] };
}
export const harmonic = (n) => { let h = 0; for (let k = 1; k <= n; k++) h += 1 / k; return h; };

// Percentile of a discrete distribution given as P(T = k) for k = 1..K (array index k-1).
export function distQuantile(pmf, q) {
  let c = 0;
  for (let k = 0; k < pmf.length; k++) { c += pmf[k]; if (c >= q - 1e-12) return k + 1; }
  return Infinity;
}
export const distMean = (pmf) => pmf.reduce((s, p, k) => s + p * (k + 1), 0);
export function convolve(a, b) {
  const out = new Array(a.length + b.length).fill(0);
  for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) out[i + j + 1] += a[i] * b[j];
  return out; // index i+j+1 because both arrays are 1-based in meaning (index 0 = value 1)
}

// Least squares with a tiny ridge for stability: X (n×m), y (n) -> w (m)
export function leastSquares(X, y, ridge = 1e-9) {
  const m = X[0].length;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const b = new Array(m).fill(0);
  for (let i = 0; i < X.length; i++) for (let r = 0; r < m; r++) {
    b[r] += X[i][r] * y[i];
    for (let c = 0; c < m; c++) A[r][c] += X[i][r] * X[i][c];
  }
  for (let r = 0; r < m; r++) A[r][r] += ridge;
  // Gauss-Jordan
  for (let col = 0; col < m; col++) {
    let piv = col;
    for (let r = col + 1; r < m; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]]; [b[col], b[piv]] = [b[piv], b[col]];
    const d = A[col][col];
    if (Math.abs(d) < 1e-15) continue;
    for (let c = col; c < m; c++) A[col][c] /= d;
    b[col] /= d;
    for (let r = 0; r < m; r++) if (r !== col && A[r][col]) {
      const f = A[r][col];
      for (let c = col; c < m; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  return b;
}
