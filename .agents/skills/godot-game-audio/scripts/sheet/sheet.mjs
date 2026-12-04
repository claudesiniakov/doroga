// Contact sheet of sound candidates: an HTML grid of waveform/spectrogram cards + descriptor captions,
// screenshotted with headless Edge/Chrome (same approach as godot-3d-assets sheet.mjs). One PNG the agent
// can inspect with read_file. Without a browser the sheet is drawn in pure Node (5x7 font), so a PNG always exists.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync, rmSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rasterSheet, writePng } from '../lib/plot.mjs';
import { decodePng } from './pngread.mjs';

export function findBrowser(override) {
  if (override && override !== true) return override;
  for (const p of [`${process.env['ProgramFiles(x86)']}/Microsoft/Edge/Application/msedge.exe`, `${process.env.ProgramFiles}/Microsoft/Edge/Application/msedge.exe`,
    `${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`, `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'])
    if (p && !p.startsWith('undefined') && existsSync(p)) return p;
  return null;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const LIC_COLOR = { 'cc0': '#2e9d5b', 'cc-by': '#2f6fd0', 'own': '#5a6b7d', 'royalty-free': '#7a6bd0', 'oga-by': '#2f6fd0', 'cc-by-sa': '#8a5cd0' };
const VERDICT_COLOR = { PASS: '#2e9d5b', WARN: '#c98a12', FAIL: '#c0392b' };

export function screenshot(htmlFile, outPng, W, H, browser) {
  const exe = findBrowser(browser);
  if (!exe) return { ok: false, why: 'no Edge/Chrome found' };
  if (existsSync(outPng)) rmSync(outPng);
  spawnSync(exe, ['--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--hide-scrollbars', '--mute-audio',
    `--window-size=${W},${H}`, '--force-device-scale-factor=1', '--virtual-time-budget=4000',
    `--screenshot=${outPng}`, pathToFileURL(htmlFile).href], { timeout: 90000 });
  return existsSync(outPng) ? { ok: true } : { ok: false, why: 'browser produced no image' };
}

// cards: [{ n, name, source, license, png, lines: [..], verdict, warn }]
export function makeSheet(cards, outPng, { title = '', cols = 3, browser, wide = false } = {}) {
  mkdirSync(dirname(outPng), { recursive: true });
  const IMG_W = wide ? 960 : 480, CARD_W = IMG_W + 20, IMG_H = 270, LINES = Math.max(3, ...cards.map((c) => (c.lines ?? []).length)), GAP = 10, HEAD = title ? 40 : 0;
  const CARD_H = IMG_H + 46 + LINES * 16;
  const rows = Math.ceil(cards.length / cols);
  const W = cols * (CARD_W + GAP) + GAP;
  const H = HEAD + rows * (CARD_H + GAP) + GAP;
  const html = `<!doctype html><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#1b1c1f;font:12.5px/1.28 "Segoe UI",Arial,sans-serif;color:#e8e8ea;width:${W}px;height:${H}px;overflow:hidden}
  h1{font-size:16px;font-weight:600;height:${HEAD}px;line-height:${HEAD}px;padding:0 ${GAP + 2}px;color:#cfd2d8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .grid{display:grid;grid-template-columns:repeat(${cols},${CARD_W}px);gap:${GAP}px;padding:${GAP}px}
  .c{width:${CARD_W}px;height:${CARD_H}px;background:#26282d;border-radius:6px;overflow:hidden;position:relative;padding:10px}
  .c img{width:${IMG_W}px;height:${IMG_H}px;display:block;border-radius:3px;background:#111;object-fit:fill}
  .n{position:absolute;left:4px;top:4px;background:#ffd23f;color:#111;font-weight:800;font-size:18px;min-width:30px;height:28px;line-height:28px;text-align:center;border-radius:4px;padding:0 5px}
  .l{position:absolute;right:14px;top:14px;color:#fff;font-weight:700;font-size:11px;padding:2px 6px;border-radius:3px}
  .v{position:absolute;right:14px;top:36px;color:#fff;font-weight:700;font-size:11px;padding:2px 6px;border-radius:3px}
  .t{font-weight:600;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px}
  .m{color:#b3b7c0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .w{color:#ff8a7a}
  </style>${title ? `<h1>${esc(title)}</h1>` : ''}<div class="grid">${cards.map((c) => `
  <div class="c"><img src="${pathToFileURL(c.png).href}">
  <div class="n">${c.n}</div>${c.license ? `<div class="l" style="background:${LIC_COLOR[c.license] ?? '#c0392b'}">${esc(c.license.toUpperCase())}</div>` : ''}
  ${c.verdict ? `<div class="v" style="background:${VERDICT_COLOR[c.verdict] ?? '#555'}">${esc(c.verdict)}</div>` : ''}
  <div class="t">${esc(c.name)}${c.source ? ` <span class="m">· ${esc(c.source)}</span>` : ''}</div>
  ${(c.lines ?? []).map((l, i) => `<div class="m ${c.warn && i === (c.lines.length - 1) ? 'w' : ''}">${esc(l)}</div>`).join('')}</div>`).join('')}</div>`;
  const htmlFile = outPng.replace(/\.png$/, '.html');
  writeFileSync(htmlFile, html, 'utf8');
  const shot = screenshot(htmlFile, outPng, W, H, browser);
  if (shot.ok) return { ok: true, png: outPng, html: htmlFile, via: 'browser' };
  // fallback: pure-Node raster sheet
  const rc = cards.map((c) => ({ n: c.n, img: decodePng(readFileSync(c.png)), lines: [c.name, ...(c.lines ?? [])].map((s) => String(s).slice(0, 78)), warn: !!c.warn }));
  writePng(outPng, rasterSheet(rc, { cols, title }));
  return { ok: true, png: outPng, html: htmlFile, via: `raster (${shot.why})` };
}
