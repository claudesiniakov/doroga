// Screen graph as one PNG: columns = BFS depth from the start screen, a box per screen coloured by kind,
// arrows for edges (dashed = auto, grey = Back), screens never reached from start in a red last column.
// Built as inline SVG and rendered through renderHtml (same headless-browser path as the charts).
import { esc, renderHtml } from './chart.mjs';

export const KIND_COLORS = {
  boot: '#bab0ac', hub: '#4e79a7', core: '#59a14f', screen: '#76b7b2', modal: '#b07aa1',
  overlay: '#edc948', result: '#f28e2b', cutscene: '#9c755f',
};
const BW = 132, BH = 30, COL = 200, ROW = 46, PAD = 24, HEAD = 84;

// depth: Map id -> hops from start (unreached screens are absent).
function layout(screens, depth) {
  const cols = new Map();
  const orphanCol = Math.max(-1, ...depth.values()) + 1;
  for (const s of screens) {
    const c = depth.has(s.id) ? depth.get(s.id) : orphanCol;
    if (!cols.has(c)) cols.set(c, []);
    cols.get(c).push(s);
  }
  const pos = new Map();
  let rows = 1;
  for (const [c, list] of cols) {
    rows = Math.max(rows, list.length);
    list.forEach((s, i) => pos.set(s.id, { x: PAD + c * COL, y: HEAD + i * ROW, orphan: !depth.has(s.id) }));
  }
  return { pos, W: PAD * 2 + Math.max(...cols.keys(), 0) * COL + BW, H: HEAD + rows * ROW + PAD };
}

function edgePath(a, b) {
  const x1 = a.x + BW, y1 = a.y + BH / 2, x2 = b.x, y2 = b.y + BH / 2;
  if (b.x > a.x) return `M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2 - 2},${y2}`;
  // backward / same column: leave from the bottom, come into the bottom
  const sx = a.x + BW / 2, sy = a.y + BH, tx = b.x + BW / 2, ty = b.y + BH;
  const dip = Math.max(sy, ty) + 22 + Math.abs(sx - tx) * 0.08;
  return `M${sx},${sy} C${sx},${dip} ${tx},${dip} ${tx},${ty + 2}`;
}

function boxSvg(s, p, start, core) {
  const col = KIND_COLORS[s.kind] ?? '#999';
  const stroke = p.orphan ? '#d62728' : s.id === start ? '#111' : core.has(s.id) ? '#2c7a2c' : '#555';
  const sw = p.orphan || s.id === start || core.has(s.id) ? 2.5 : 1;
  const cx = p.x + BW / 2;
  return `<rect x="${p.x}" y="${p.y}" width="${BW}" height="${BH}" rx="5" fill="${col}" fill-opacity="0.28" `
    + `stroke="${stroke}" stroke-width="${sw}"/>`
    + `<text x="${cx}" y="${p.y + 13}" class="b" text-anchor="middle">${esc(s.id)}</text>`
    + `<text x="${cx}" y="${p.y + 25}" class="k" text-anchor="middle">${esc(s.kind ?? '?')}`
    + `${s.unlock?.reached === false ? ' · locked' : ''}</text>`;
}

// model: { name, start, screens, core:Set, edges:[{from,to,auto,back}] }
export function renderFlow(model, depth, outPng, { browser } = {}) {
  const { pos, W, H } = layout(model.screens, depth);
  const g = ['<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7"'
    + ' orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#555"/></marker></defs>'];
  for (const e of model.edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b || e.from === e.to) continue;
    const st = e.back ? 'stroke="#aaa" stroke-dasharray="2 3"'
      : e.auto ? 'stroke="#555" stroke-dasharray="6 4"' : 'stroke="#555"';
    g.push(`<path d="${edgePath(a, b)}" fill="none" ${st} stroke-width="1.3" marker-end="url(#ar)"/>`);
  }
  for (const s of model.screens) g.push(boxSvg(s, pos.get(s.id), model.start, model.core));
  let lx = PAD;
  for (const [k, c] of Object.entries(KIND_COLORS)) {
    g.push(`<rect x="${lx}" y="52" width="12" height="12" fill="${c}" fill-opacity="0.5" stroke="#555"/>`
      + `<text x="${lx + 16}" y="62" class="k">${k}</text>`);
    lx += 26 + k.length * 7;
  }
  const w = Math.max(W, lx + PAD, 680), h = H + 20;
  const html = `<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0}
  body{background:#fff;width:${w}px;height:${h}px;overflow:hidden;font:12px "Segoe UI",Arial,sans-serif}
  .t{font-size:15px;font-weight:600} .b{font-size:12px;font-weight:600;fill:#111} .k{font-size:10px;fill:#444}
  </style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <text x="${PAD}" y="22" class="t">${esc(`flow: ${model.name ?? ''}`)}</text>
  <text x="${PAD}" y="40" class="k">columns = steps from start · dashed = auto · dotted grey = Back`
    + ` · red border = never reached · thick black = start, thick green = core</text>${g.join('')}</svg>`;
  return renderHtml(html, outPng, { W: w, H: h, browser });
}
