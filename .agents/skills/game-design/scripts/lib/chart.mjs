// Charts as inline SVG in an HTML page, screenshotted with headless Edge/Chrome into one PNG that the agent
// can inspect with read_file (same approach as the contact sheets in godot-3d-assets and mockup-shot in godot-mobile-ui).
// No browser -> the HTML is still written and its path printed.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function findBrowser(override) {
  if (override && override !== true) return override;
  for (const p of [`${process.env['ProgramFiles(x86)']}/Microsoft/Edge/Application/msedge.exe`, `${process.env.ProgramFiles}/Microsoft/Edge/Application/msedge.exe`,
    `${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`, `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'])
    if (p && !p.startsWith('undefined') && existsSync(p)) return p;
  return null;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#59a14f', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f', '#bab0ac'];

function niceTicks(lo, hi, n = 5) {
  if (!(hi > lo)) { hi = lo + 1; }
  const span = hi - lo;
  const step0 = Math.pow(10, Math.floor(Math.log10(span / n)));
  const err = (span / n) / step0;
  const step = step0 * (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}
const short = (v) => {
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(0) + 'k';
  if (a >= 1000) return (v / 1e3).toFixed(1) + 'k';
  return Number(v.toPrecision(3)).toString();
};

// panel: { title, xLabel, yLabel, logY, xMin, xMax, yMin, yMax, yTicks: [{ v, label }] (categorical rows), series: [{ name, points: [[x,y]], type: 'line'|'step'|'bar'|'dots', color, dash }],
//          markers: [{ x, label, color }], hlines: [{ y, label, color }], spans: [{ x0, x1, label, color }] }
function panelSvg(p, W, H) {
  const m = { l: p.yTicks ? 96 : 64, r: 16, t: 30, b: 42 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const pts = p.series.flatMap((s) => s.points).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  let xs = pts.map((q) => q[0]);
  for (const mk of p.markers ?? []) xs.push(mk.x);
  for (const sp of p.spans ?? []) xs.push(sp.x0, sp.x1);
  let ys = pts.map((q) => q[1]);
  for (const h of p.hlines ?? []) ys.push(h.y);
  if (p.logY) ys = ys.filter((y) => y > 0);
  let x0 = p.xMin ?? Math.min(...xs), x1 = p.xMax ?? Math.max(...xs);
  if (!Number.isFinite(x0)) { x0 = 0; x1 = 1; }
  if (x1 === x0) x1 = x0 + 1;
  let y0 = p.yMin ?? Math.min(0, ...ys), y1 = p.yMax ?? Math.max(...ys);
  if (p.logY) { y0 = p.yMin ?? Math.min(...ys); y1 = p.yMax ?? Math.max(...ys); }
  if (!Number.isFinite(y0)) { y0 = 0; y1 = 1; }
  if (y1 === y0) y1 = y0 + (Math.abs(y0) || 1);
  const ly = (v) => Math.log10(Math.max(v, 1e-12));
  const sx = (x) => m.l + ((x - x0) / (x1 - x0)) * iw;
  const sy = p.logY ? (y) => m.t + ih - ((ly(y) - ly(y0)) / (ly(y1) - ly(y0) || 1)) * ih : (y) => m.t + ih - ((y - y0) / (y1 - y0)) * ih;
  const g = [];
  g.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  g.push(`<text x="${m.l}" y="19" class="t">${esc(p.title ?? '')}</text>`);
  // grid + ticks
  const yt = p.yTicks ? p.yTicks.map((t) => t.v) : p.logY
    ? (() => { const out = []; for (let e = Math.floor(ly(y0)); e <= Math.ceil(ly(y1)); e++) out.push(Math.pow(10, e)); return out.filter((v) => v >= y0 * 0.999 && v <= y1 * 1.001); })()
    : niceTicks(y0, y1);
  for (const v of yt) {
    const y = sy(v);
    g.push(`<line x1="${m.l}" x2="${m.l + iw}" y1="${y}" y2="${y}" class="g"/><text x="${m.l - 6}" y="${y + 4}" class="a" text-anchor="end">${p.yTicks ? esc(p.yTicks.find((t) => t.v === v)?.label ?? '') : short(v)}</text>`);
  }
  for (const v of niceTicks(x0, x1, 8)) {
    const x = sx(v);
    g.push(`<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ih}" class="g"/><text x="${x}" y="${m.t + ih + 16}" class="a" text-anchor="middle">${short(v)}</text>`);
  }
  g.push(`<rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="none" stroke="#999"/>`);
  if (p.xLabel) g.push(`<text x="${m.l + iw / 2}" y="${H - 6}" class="a" text-anchor="middle">${esc(p.xLabel)}</text>`);
  if (p.yLabel) g.push(`<text transform="translate(14 ${m.t + ih / 2}) rotate(-90)" class="a" text-anchor="middle">${esc(p.yLabel)}${p.logY ? ' (log)' : ''}</text>`);
  for (const sp of p.spans ?? []) {
    const a = sx(sp.x0), b = sx(sp.x1);
    g.push(`<rect x="${a}" y="${m.t}" width="${Math.max(1, b - a)}" height="${ih}" fill="${sp.color ?? '#e15759'}" opacity="0.13"/>`);
    if (sp.label) g.push(`<text x="${a + 3}" y="${m.t + 12}" class="s" fill="${sp.color ?? '#c0392b'}">${esc(sp.label)}</text>`);
  }
  for (const h of p.hlines ?? []) {
    if (p.logY && h.y <= 0) continue;
    const y = sy(h.y);
    g.push(`<line x1="${m.l}" x2="${m.l + iw}" y1="${y}" y2="${y}" stroke="${h.color ?? '#555'}" stroke-dasharray="5 4"/>`);
    if (h.label) g.push(`<text x="${m.l + iw - 4}" y="${y - 4}" class="s" text-anchor="end" fill="${h.color ?? '#555'}">${esc(h.label)}</text>`);
  }
  p.series.forEach((s, i) => {
    const col = s.color ?? PALETTE[i % PALETTE.length];
    const ok = s.points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && (!p.logY || y > 0));
    if (!ok.length) return;
    if (s.type === 'bar') {
      const bw = Math.max(2, (iw / Math.max(ok.length, 1)) * 0.7);
      const base = p.logY ? sy(y0) : sy(Math.max(y0, 0));
      for (const [x, y] of ok) g.push(`<rect x="${sx(x) - bw / 2}" y="${Math.min(sy(y), base)}" width="${bw}" height="${Math.abs(base - sy(y))}" fill="${col}" opacity="0.85"/>`);
    } else if (s.type === 'dots') {
      for (const [x, y] of ok) g.push(`<circle cx="${sx(x)}" cy="${sy(y)}" r="3.5" fill="${col}"/>`);
    } else {
      let d = '';
      ok.forEach(([x, y], k) => {
        if (s.type === 'step' && k > 0) d += ` L${sx(x).toFixed(1)},${sy(ok[k - 1][1]).toFixed(1)}`;
        d += `${k ? ' L' : 'M'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`;
      });
      g.push(`<path d="${d}" fill="none" stroke="${col}" stroke-width="2"${s.dash ? ' stroke-dasharray="6 4"' : ''}/>`);
    }
  });
  for (const mk of p.markers ?? []) {
    const x = sx(mk.x);
    g.push(`<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ih}" stroke="${mk.color ?? '#333'}" stroke-dasharray="2 3"/>`);
    if (mk.label) g.push(`<text transform="translate(${x + 3} ${m.t + ih - 4}) rotate(-90)" class="s" fill="${mk.color ?? '#333'}">${esc(mk.label)}</text>`);
  }
  // legend
  let lx = m.l + 8;
  const legendY = m.t + 14;
  p.series.forEach((s, i) => {
    if (!s.name) return;
    const col = s.color ?? PALETTE[i % PALETTE.length];
    g.push(`<rect x="${lx}" y="${legendY - 8}" width="12" height="4" fill="${col}"/><text x="${lx + 16}" y="${legendY - 3}" class="s">${esc(s.name)}</text>`);
    lx += 24 + String(s.name).length * 6.5;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${g.join('')}</svg>`;
}

// Renders panels into one PNG. Returns { ok, png, html, why }.
export function renderCharts(panels, outPng, { title = '', cols = 1, w = 760, h = 320, browser, notes = [] } = {}) {
  const c = Math.min(cols, panels.length) || 1;
  const rows = Math.ceil(panels.length / c);
  const HEAD = title ? 34 : 0, NOTE = notes.length ? 16 * notes.length + 10 : 0, GAP = 10;
  const W = c * w + (c + 1) * GAP, H = HEAD + rows * h + (rows + 1) * GAP + NOTE;
  const html = `<!doctype html><meta charset="utf-8"><style>
  *{margin:0;padding:0;box-sizing:border-box} body{background:#eef0f3;width:${W}px;height:${H}px;overflow:hidden;font:12px "Segoe UI",Arial,sans-serif;color:#222}
  h1{font-size:16px;font-weight:600;height:${HEAD}px;line-height:${HEAD}px;padding:0 ${GAP + 2}px}
  .grid{display:grid;grid-template-columns:repeat(${c},${w}px);gap:${GAP}px;padding:${GAP}px}
  .n{padding:0 ${GAP + 2}px;color:#444;line-height:16px}
  svg .t{font-size:13px;font-weight:600} svg .a{font-size:11px;fill:#444} svg .s{font-size:11px} svg .g{stroke:#e3e3e3}
  </style>${title ? `<h1>${esc(title)}</h1>` : ''}<div class="grid">${panels.map((p) => panelSvg(p, w, h)).join('')}</div>
  ${notes.map((n) => `<div class="n">${esc(n)}</div>`).join('')}`;
  return renderHtml(html, outPng, { W, H, browser });
}

// Any HTML page (inline SVG, an <img> grid of frames) -> PNG of exactly W x H via headless Edge/Chrome.
// The HTML is written next to the PNG (same base name), so relative <img src> paths resolve.
// Returns { ok, png, html, why }.
export function renderHtml(html, outPng, { W, H, browser } = {}) {
  const htmlFile = outPng.replace(/\.png$/i, '.html');
  writeFileSync(htmlFile, html, 'utf8');
  const exe = findBrowser(browser);
  if (!exe) return { ok: false, html: htmlFile, why: 'no Edge/Chrome found (open the HTML instead)' };
  if (existsSync(outPng)) rmSync(outPng);
  spawnSync(exe, ['--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--hide-scrollbars',
    `--window-size=${Math.ceil(W)},${Math.ceil(H)}`, '--force-device-scale-factor=1', '--virtual-time-budget=3000',
    `--screenshot=${outPng}`, pathToFileURL(htmlFile).href], { timeout: 90000 });
  if (existsSync(outPng)) return { ok: true, png: outPng, html: htmlFile };
  return { ok: false, html: htmlFile, why: 'browser produced no image' };
}
