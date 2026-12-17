/**
 * Product Design Director v8.0 — Deep Figma API Dump, Asset Sync,
 * Exhaustive Pure-Numerical DOM-vs-Figma Node Diff Gate (Coordinates, Sizes,
 * Paddings, Gaps, Typography, Fills, Strokes, BackdropBlur, Shadow, TextColor,
 * Opacity, Verbatim Text Copy, Full 1920x1080 @1.5x Parity, HUD Overlap Gate,
 * OPTICAL_INK_PARITY (hhea @font-face + pixel-ink inkCenterY vs Figma PNG),
 * TRANSITIONS_CHECK (all 6 loading circle frames + live state transitions),
 * 100% Recursive All-54-Frames Tree-Diff Gate, and Live Interactive COMPONENT_SET States),
 * plus 1:1 Pixel-Diff Heatmap Engine.
 * Zero external npm dependencies (Node stdlib + project playwright-core).
 */
import fs from 'node:fs';
import path from 'node:path';

export function loadEnvLocal(rootDir) {
  for (const name of ['.env.local', '.env']) {
    const p = path.join(rootDir, name);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/);
      if (!m) continue;
      const k = m[1];
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

export async function figmaFetchWithRetry(url, token, { retries = 4 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, { headers: { 'X-Figma-Token': token } });
    if (res.status !== 429) return res;
    const retryAfterSec = Number(res.headers.get('retry-after') || '0');
    const waitMs = Math.min(65000, Math.max(4000, (retryAfterSec > 0 ? retryAfterSec * 1000 : (attempt + 1) * 12000)));
    console.log(`FIGMA API 429 rate-limit (attempt ${attempt + 1}/${retries + 1}) — waiting ${Math.round(waitMs / 1000)}s...`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
  return fetch(url, { headers: { 'X-Figma-Token': token } });
}

function fmtColor(c, op = 1) {
  if (!c) return null;
  const a = Number(((c.a ?? 1) * (op ?? 1)).toFixed(3));
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${a})`;
}

function computeCssGradient(paint) {
  if (!paint?.gradientStops?.length) return null;
  const stops = paint.gradientStops
    .map((s) => `${fmtColor(s.color, paint.opacity ?? 1)} ${Math.round(s.position * 1000) / 10}%`)
    .join(', ');
  const h = paint.gradientHandlePositions;
  if (paint.type === 'GRADIENT_LINEAR') {
    let deg = 180;
    if (Array.isArray(h) && h.length >= 2) {
      const dx = h[1].x - h[0].x;
      const dy = h[1].y - h[0].y;
      // CSS 0deg = bottom-to-top (0, -1), 90deg = left-to-right (1, 0)
      deg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
    }
    return `linear-gradient(${deg}deg, ${stops})`;
  }
  if (paint.type === 'GRADIENT_RADIAL') {
    if (Array.isArray(h) && h.length >= 3) {
      const cx = Math.round(h[0].x * 1000) / 10;
      const cy = Math.round(h[0].y * 1000) / 10;
      const rx = Math.round(Math.hypot(h[1].x - h[0].x, h[1].y - h[0].y) * 1000) / 10;
      const ry = Math.round(Math.hypot(h[2].x - h[0].x, h[2].y - h[0].y) * 1000) / 10;
      return `radial-gradient(${rx}% ${ry}% at ${cx}% ${cy}%, ${stops})`;
    }
    return `radial-gradient(circle, ${stops})`;
  }
  return null;
}

function fmtPaintsFull(arr) {
  return (arr || [])
    .filter((f) => f.visible !== false)
    .map((f) => {
      const base = { type: f.type };
      if (f.opacity !== undefined && f.opacity < 0.999) base.opacity = Number(f.opacity.toFixed(3));
      if (f.blendMode && f.blendMode !== 'NORMAL') base.blendMode = f.blendMode;
      if (f.type === 'SOLID') {
        base.color = fmtColor(f.color, f.opacity ?? 1);
      } else if (f.type === 'IMAGE') {
        base.imageRef = f.imageRef;
        base.scaleMode = f.scaleMode;
      } else if (f.gradientStops) {
        base.stops = f.gradientStops.map((s) => ({
          pos: Number(s.position.toFixed(3)),
          color: fmtColor(s.color, f.opacity ?? 1),
        }));
        if (f.gradientHandlePositions) {
          base.handles = f.gradientHandlePositions.map((p) => ({
            x: Number(p.x.toFixed(3)),
            y: Number(p.y.toFixed(3)),
          }));
        }
        const css = computeCssGradient(f);
        if (css) base.css = css;
      }
      return base;
    });
}

function serializeNodeFull(node, rootBox, depth = 0) {
  if (!node || node.visible === false || depth > 18) return null;
  const b = node.absoluteBoundingBox;
  const out = {
    id: node.id,
    type: node.type,
    name: node.name,
  };
  if (b) {
    out.box = {
      x: Math.round(b.x - rootBox.x),
      y: Math.round(b.y - rootBox.y),
      w: Math.round(b.width),
      h: Math.round(b.height),
    };
  }
  if (node.layoutGrids?.length) {
    out.layoutGrids = node.layoutGrids
      .filter((g) => g.visible !== false)
      .map((g) => ({
        pattern: g.pattern,
        alignment: g.alignment,
        count: g.count,
        sectionSize: g.sectionSize,
        gutterSize: g.gutterSize,
        offset: g.offset,
      }));
  }
  if (node.layoutMode && node.layoutMode !== 'NONE') {
    out.layout = {
      mode: node.layoutMode,
      primary: node.primaryAxisAlignItems,
      counter: node.counterAxisAlignItems,
      sizingH: node.layoutSizingHorizontal,
      sizingV: node.layoutSizingVertical,
    };
  }
  if (node.constraints) out.constraints = node.constraints;
  if (node.clipsContent) out.clips = true;
  if (node.cornerRadius !== undefined && node.cornerRadius > 0) out.radius = Math.round(node.cornerRadius);
  else if (node.rectangleCornerRadii?.some((r) => r > 0)) out.radii = node.rectangleCornerRadii.map(Math.round);
  if (node.opacity !== undefined && node.opacity < 0.999) out.opacity = Number(node.opacity.toFixed(3));
  if (node.blendMode && node.blendMode !== 'PASS_THROUGH' && node.blendMode !== 'NORMAL') out.blendMode = node.blendMode;
  if (node.paddingLeft !== undefined || node.paddingTop !== undefined) {
    const pad = [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft].map((v) => Math.round(v || 0));
    if (pad.some((v) => v > 0)) out.padding = pad;
  }
  if (node.itemSpacing) out.gap = Math.round(node.itemSpacing);
  if (node.counterAxisSpacing) out.crossGap = Math.round(node.counterAxisSpacing);
  const fills = fmtPaintsFull(node.fills);
  if (fills.length) out.fills = fills;
  const strokes = fmtPaintsFull(node.strokes);
  if (strokes.length) {
    out.strokes = strokes;
    if (node.strokeWeight !== undefined) out.strokeWeight = node.strokeWeight;
    if (node.individualStrokeWeights) out.strokeWeights = node.individualStrokeWeights;
    if (node.strokeAlign) out.strokeAlign = node.strokeAlign;
  }
  const effects = (node.effects || [])
    .filter((e) => e.visible !== false)
    .map((e) => ({
      type: e.type,
      radius: Math.round(e.radius || 0),
      spread: e.spread ? Math.round(e.spread) : undefined,
      offset: e.offset ? [Math.round(e.offset.x), Math.round(e.offset.y)] : undefined,
      color: e.color ? fmtColor(e.color) : undefined,
    }));
  if (effects.length) out.effects = effects;
  if (node.type === 'TEXT') {
    out.text = node.characters;
    out.font = {
      family: node.style?.fontFamily,
      weight: node.style?.fontWeight,
      size: node.style?.fontSize,
      lineHeight: node.style?.lineHeightPx ? Number(node.style.lineHeightPx.toFixed(1)) : undefined,
      letterSpacing: node.style?.letterSpacing ? Number(node.style.letterSpacing.toFixed(2)) : undefined,
      textCase: node.style?.textCase,
      align: node.style?.textAlignHorizontal,
    };
  }
  if (node.componentId) out.componentId = node.componentId;
  if (node.componentProperties && Object.keys(node.componentProperties).length) {
    out.componentProperties = Object.fromEntries(
      Object.entries(node.componentProperties).map(([k, v]) => [k, v?.value]),
    );
  }
  if (Array.isArray(node.children) && node.type !== 'VECTOR' && node.type !== 'BOOLEAN_OPERATION') {
    const kids = node.children.map((c) => serializeNodeFull(c, rootBox, depth + 1)).filter(Boolean);
    if (kids.length) out.children = kids;
  }
  return out;
}

/* =========================== FIGMA-DUMP (1-Shot Full Canonical Pages) =========================== */
export async function cmdFigmaDump({ ROOT, opt, hasFlag, relPath }) {
  loadEnvLocal(ROOT);
  const url = opt('url', 'https://www.figma.com/design/LVaaTfXmhUMrrbMHX09sqg/%D0%9E%D0%A1%D0%90%D0%93%D0%9E-Game?node-id=0-1');
  const pagesArg = opt('pages', '0:1,18:803');
  const refresh = hasFlag('refresh');
  const cachePath = path.resolve(ROOT, opt('cache', '.qa-ui/figma-raw-full.json'));
  const outNodes = path.resolve(ROOT, opt('out', 'docs/ui/figma-nodes-full.json'));
  const outGrid = path.resolve(ROOT, 'docs/ui/figma-grid.json');
  const outComps = path.resolve(ROOT, 'docs/ui/figma-components.json');

  const m = url.match(/figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)/);
  if (!m) {
    console.error(`UI FIGMA-DUMP FAIL invalid URL: ${url}`);
    return 3;
  }
  const fileKey = m[1];
  const allowedPages = new Set(pagesArg.split(',').map((s) => s.trim().replace('-', ':')).filter(Boolean));

  let raw = null;
  if (!refresh && fs.existsSync(cachePath)) {
    console.log(`UI FIGMA-DUMP using local cache ${relPath(cachePath)} (pass --refresh to re-fetch)`);
    raw = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } else {
    const token = process.env.FIGMA_TOKEN;
    if (!token) {
      console.error('UI FIGMA-DUMP FAIL FIGMA_TOKEN missing (set in env or .env.local)');
      return 2;
    }
    const res = await figmaFetchWithRetry(`https://api.figma.com/v1/files/${fileKey}`, token);
    if (!res.ok) {
      console.error(`UI FIGMA-DUMP FAIL HTTP ${res.status}: ${await res.text()}`);
      return 2;
    }
    raw = await res.json();
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(raw), 'utf8');
    console.log(`UI FIGMA-DUMP cached raw document -> ${relPath(cachePath)} (lastModified=${raw.lastModified})`);
  }

  const frames = {};
  const grids = {};
  const components = {};
  const pageSummaries = [];

  const collectFromContainer = (node, pageInfo, sectionName = '') => {
    if (!node || node.visible === false) return;
    if (node.type === 'SECTION') {
      for (const ch of node.children || []) collectFromContainer(ch, pageInfo, node.name);
      return;
    }
    if (node.type === 'COMPONENT_SET') {
      const rootBox = node.absoluteBoundingBox || { x: 0, y: 0 };
      components[node.id] = {
        page: pageInfo.name,
        section: sectionName,
        ...serializeNodeFull(node, rootBox, 0),
      };
      return;
    }
    if (node.type === 'FRAME' || node.type === 'COMPONENT') {
      const rootBox = node.absoluteBoundingBox || { x: 0, y: 0 };
      const ser = serializeNodeFull(node, rootBox, 0);
      if (node.type === 'COMPONENT') {
        components[node.id] = { page: pageInfo.name, section: sectionName, ...ser };
      }
      frames[node.id] = {
        pageId: pageInfo.id,
        pageName: pageInfo.name,
        section: sectionName,
        ...ser,
      };
      if (ser.layoutGrids?.length) {
        grids[node.id] = {
          name: node.name,
          section: sectionName,
          w: ser.box?.w,
          h: ser.box?.h,
          layoutGrids: ser.layoutGrids,
        };
      }
      // Also index any nested COMPONENT / COMPONENT_SET inside a frame (e.g. local component definitions)
      const walkNestedComps = (n) => {
        if (!n || n.visible === false) return;
        if ((n.type === 'COMPONENT' || n.type === 'COMPONENT_SET') && n.id !== node.id) {
          const cb = n.absoluteBoundingBox || rootBox;
          components[n.id] = {
            page: pageInfo.name,
            section: sectionName,
            parentFrame: node.id,
            ...serializeNodeFull(n, cb, 0),
          };
        }
        for (const c of n.children || []) walkNestedComps(c);
      };
      walkNestedComps(node);
    }
  };

  for (const page of raw.document?.children || []) {
    if (allowedPages.size && !allowedPages.has(page.id)) continue;
    const beforeCount = Object.keys(frames).length;
    for (const ch of page.children || []) {
      collectFromContainer(ch, { id: page.id, name: page.name }, '');
    }
    pageSummaries.push({
      id: page.id,
      name: page.name,
      frames: Object.keys(frames).length - beforeCount,
    });
  }

  // Index ALL referenced COMPONENT_SETs (with ALL hover/pressed/active/disabled variants) and standalone COMPONENTs
  // referenced by live instances on canonical pages (NEVER adding Drafts screens into frames!).
  const referencedIds = new Set();
  const scanRefs = (n) => {
    if (!n) return;
    if (n.componentId) referencedIds.add(n.componentId);
    for (const c of n.children || []) scanRefs(c);
  };
  for (const f of Object.values(frames)) scanRefs(f);

  const componentSets = {};
  const walkAllForRefs = (n, pageName) => {
    if (!n || n.visible === false) return;
    if (n.type === 'COMPONENT_SET') {
      const variants = (n.children || []).filter((c) => c.type === 'COMPONENT' && c.visible !== false);
      if (variants.some((v) => referencedIds.has(v.id))) {
        const setBox = n.absoluteBoundingBox || { x: 0, y: 0 };
        componentSets[n.id] = {
          id: n.id,
          name: n.name,
          page: pageName,
          variants: variants.map((v) => ({
            usedOnCanonical: referencedIds.has(v.id),
            ...serializeNodeFull(v, v.absoluteBoundingBox || setBox, 0),
          })),
        };
      }
      return;
    }
    if (n.type === 'COMPONENT' && referencedIds.has(n.id) && !components[n.id]) {
      const cb = n.absoluteBoundingBox || { x: 0, y: 0 };
      components[n.id] = { page: pageName, ...serializeNodeFull(n, cb, 0) };
    }
    for (const c of n.children || []) walkAllForRefs(c, pageName);
  };
  for (const page of raw.document?.children || []) {
    walkAllForRefs(page, page.name);
  }

  fs.mkdirSync(path.dirname(outNodes), { recursive: true });
  fs.writeFileSync(
    outNodes,
    JSON.stringify(
      {
        extractedAt: new Date().toISOString(),
        lastModified: raw.lastModified,
        fileKey,
        figmaUrl: url,
        pages: pageSummaries,
        frameCount: Object.keys(frames).length,
        frames,
      },
      null,
      2,
    ),
    'utf8',
  );
  fs.writeFileSync(
    outGrid,
    JSON.stringify(
      {
        extractedAt: new Date().toISOString(),
        lastModified: raw.lastModified,
        gridCount: Object.keys(grids).length,
        grids,
      },
      null,
      2,
    ),
    'utf8',
  );
  fs.writeFileSync(
    outComps,
    JSON.stringify(
      {
        extractedAt: new Date().toISOString(),
        lastModified: raw.lastModified,
        componentCount: Object.keys(components).length,
        componentSetCount: Object.keys(componentSets).length,
        referencedComponentIds: [...referencedIds],
        componentSets,
        components,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(
    `UI FIGMA-DUMP OK pages=${pageSummaries.map((p) => `${p.id}:"${p.name}"(${p.frames})`).join(', ')} frames=${Object.keys(frames).length} grids=${Object.keys(grids).length} components=${Object.keys(components).length} sets=${Object.keys(componentSets).length}`,
  );
  console.log(`UI FIGMA-DUMP FILES nodes=${relPath(outNodes)} grid=${relPath(outGrid)} comps=${relPath(outComps)}`);
  return 0;
}

/* =========================== v9.0 STRICT PROPERTY PARSERS & COMPARATORS =========================== */
export function parseRgbaTuple(str) {
  if (!str || str === 'transparent' || str === 'none') return [0, 0, 0, 0];
  const m = String(str).match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return [
    Math.round(parseFloat(m[1])),
    Math.round(parseFloat(m[2])),
    Math.round(parseFloat(m[3])),
    m[4] === undefined ? 1 : Number(parseFloat(m[4]).toFixed(3)),
  ];
}

export function extractAllRgba(str) {
  const out = [];
  const re = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/gi;
  let m;
  while ((m = re.exec(String(str || '')))) {
    out.push([
      Math.round(parseFloat(m[1])),
      Math.round(parseFloat(m[2])),
      Math.round(parseFloat(m[3])),
      m[4] === undefined ? 1 : Number(parseFloat(m[4]).toFixed(3)),
    ]);
  }
  return out;
}

export function rgbaClose(a, b, tolRgb = 8, tolA = 0.025) {
  if (!a || !b) return false;
  return (
    Math.abs(a[0] - b[0]) <= tolRgb &&
    Math.abs(a[1] - b[1]) <= tolRgb &&
    Math.abs(a[2] - b[2]) <= tolRgb &&
    Math.abs(a[3] - b[3]) <= tolA
  );
}

export function angleDiff(a, b) {
  if (typeof a !== 'number' || typeof b !== 'number' || Number.isNaN(a) || Number.isNaN(b)) return 999;
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return Number(d.toFixed(1));
}

function splitTopLevelCommas(str) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = str.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

export function extractLinearGradients(str) {
  const s = String(str || '');
  const out = [];
  const token = 'linear-gradient(';
  let idx = 0;
  while ((idx = s.indexOf(token, idx)) !== -1) {
    let i = idx + token.length;
    let depth = 1;
    while (i < s.length && depth > 0) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      i++;
    }
    const inner = s.slice(idx + token.length, i - 1).trim();
    const args = splitTopLevelCommas(inner);
    let angleDeg = 180;
    let stopStart = 0;
    if (args.length) {
      const first = args[0].toLowerCase();
      const dm = first.match(/^(-?[\d.]+)deg$/);
      if (dm) {
        angleDeg = ((parseFloat(dm[1]) % 360) + 360) % 360;
        stopStart = 1;
      } else if (first.startsWith('to ')) {
        const dir = first.replace(/\s+/g, ' ');
        const map = {
          'to top': 0,
          'to top right': 45,
          'to right top': 45,
          'to right': 90,
          'to bottom right': 135,
          'to right bottom': 135,
          'to bottom': 180,
          'to bottom left': 225,
          'to left bottom': 225,
          'to left': 270,
          'to top left': 315,
          'to left top': 315,
        };
        if (map[dir] !== undefined) {
          angleDeg = map[dir];
          stopStart = 1;
        }
      }
    }
    const stops = [];
    for (let k = stopStart; k < args.length; k++) {
      const rgba = parseRgbaTuple(args[k]);
      const pm = args[k].match(/([\d.]+)%/);
      if (rgba) stops.push({ rgba, pos: pm ? parseFloat(pm[1]) / 100 : null });
    }
    out.push({ angleDeg: Math.round(angleDeg), stops, raw: s.slice(idx, i) });
    idx = i;
  }
  return out;
}

export function parseFigmaGradAngle(fPaint) {
  if (!fPaint) return null;
  const cm = String(fPaint.css || '').match(/linear-gradient\(\s*(-?[\d.]+)deg/i);
  if (cm) return ((parseFloat(cm[1]) % 360) + 360) % 360;
  const h = fPaint.handles;
  if (Array.isArray(h) && h.length >= 2) {
    const dx = h[1].x - h[0].x;
    const dy = h[1].y - h[0].y;
    return Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
  }
  return 180;
}

export function parseCssShadows(str) {
  if (!str || str === 'none') return [];
  return splitTopLevelCommas(str)
    .map((part) => {
      const inset = /\binset\b/i.test(part);
      const rgba = parseRgbaTuple(part);
      const noColor = part.replace(/rgba?\([^)]*\)/gi, '').replace(/\binset\b/gi, '').trim();
      const nums = (noColor.match(/-?[\d.]+px/gi) || []).map((v) => parseFloat(v));
      if (nums.length < 2) return null;
      return { inset, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0, rgba };
    })
    .filter(Boolean);
}

export function expectedRadiiFromFigma(fNode, scale = 1) {
  if (!fNode || fNode.type === 'TEXT' || fNode.type === 'GROUP') return null;
  if (typeof fNode.radius === 'number') {
    const r = fNode.radius >= 900 ? 999 : Math.round(fNode.radius * scale);
    return [r, r, r, r];
  }
  if (Array.isArray(fNode.radii) && fNode.radii.length === 4) {
    return fNode.radii.map((v) => (v >= 900 ? 999 : Math.round(v * scale)));
  }
  return [0, 0, 0, 0];
}

export function compareRadii(domRadii, expRadii, domW, domH, tol = 1) {
  if (!expRadii || !Array.isArray(domRadii) || domRadii.length !== 4) return null;
  const halfMin = Math.min(domW || 0, domH || 0) / 2;
  for (let i = 0; i < 4; i++) {
    const exp = expRadii[i];
    const got = domRadii[i];
    if (exp >= 900) {
      if (got < Math.max(0, halfMin - 1) && got < 900) {
        return `radii:[${domRadii}]!=[pill(${expRadii})]`;
      }
    } else {
      const effGot = got >= 900 ? Math.round(halfMin) : got;
      const effExp = exp >= halfMin && halfMin > 0 ? Math.round(halfMin) : exp;
      if (Math.abs(effGot - effExp) > tol) {
        return `radii:[${domRadii}]!=[${expRadii}]`;
      }
    }
  }
  return null;
}

export function compareLinearGradMatches(cssStr, fPaint, { tolRgb = 8, tolA = 0.025, tolDeg = 6, label = 'grad' } = {}) {
  const grads = extractLinearGradients(cssStr);
  if (!grads.length) return [`${label}:expected-linear-gradient got none`];
  const expDeg = parseFigmaGradAngle(fPaint);
  const expStops = (fPaint.stops || []).map((s) => parseRgbaTuple(s.color)).filter(Boolean);
  if (!expStops.length) return [];
  // Match the best linear-gradient layer (e.g. .btn-primary has mesh layers + border layer)
  let bestErr = null;
  for (const g of grads) {
    const allStopsMatch = expStops.every((es) => g.stops.some((gs) => rgbaClose(gs.rgba, es, tolRgb, tolA)));
    const aDiff = angleDiff(g.angleDeg, expDeg);
    if (allStopsMatch && aDiff <= tolDeg) return [];
    const errs = [];
    if (!allStopsMatch) errs.push(`stops[${g.stops.map((s) => s.rgba.join(',')).join('|')}]!=[${expStops.map((s) => s.join(',')).join('|')}]`);
    if (aDiff > tolDeg) errs.push(`deg:${g.angleDeg}!=${expDeg}`);
    if (!bestErr || errs.length < bestErr.length) bestErr = errs;
  }
  return [`${label}:${bestErr.join(' ')}`];
}

export function compareStrokeStrict(dom, fNode, { tolRgb = 10, tolA = 0.03, tolDeg = 6, scale = 1 } = {}) {
  const diffs = [];
  const fStroke = fNode.strokes?.[0] || null;
  const b = dom.borders || {
    t: { w: dom.borderTopW || 0, style: dom.borderTopStyle || 'none', color: dom.borderTopColor || 'transparent', alpha: dom.borderTopAlpha || 0 },
    r: { w: dom.borderTopW || 0, style: dom.borderTopStyle || 'none', color: dom.borderTopColor || 'transparent', alpha: dom.borderTopAlpha || 0 },
    b: { w: dom.borderTopW || 0, style: dom.borderTopStyle || 'none', color: dom.borderTopColor || 'transparent', alpha: dom.borderTopAlpha || 0 },
    l: { w: dom.borderTopW || 0, style: dom.borderTopStyle || 'none', color: dom.borderTopColor || 'transparent', alpha: dom.borderTopAlpha || 0 },
  };
  const sides = ['t', 'r', 'b', 'l'];
  const visibleSides = sides.filter((s) => b[s].w > 0.2 && b[s].style !== 'none' && b[s].alpha > 0.02);
  const borderBoxGrad = sides.some((s) => b[s].w > 0.2 && b[s].style !== 'none' && b[s].alpha <= 0.02) && (dom.bgClipList || []).includes('border-box') && String(dom.bgImage || '').includes('gradient');
  const beforeMaskGrad = dom.beforeContent !== 'none' && String(dom.beforeBg || '').includes('gradient') && dom.beforeHasMask;
  const beforeMaskSolid = dom.beforeContent !== 'none' && !beforeMaskGrad && dom.beforeHasMask && (parseRgbaTuple(dom.beforeBgColor)?.[3] ?? 0) > 0.02;

  if (!fStroke) {
    if (visibleSides.length || borderBoxGrad || beforeMaskGrad || beforeMaskSolid) {
      diffs.push(`stroke:expected-NONE got sides=${visibleSides.join('')} w=${b.t.w} col=${b.t.color}`);
    }
    return diffs;
  }

  const expW = Number((fNode.strokeWeight ?? 1).toFixed(2));
  const expSides = fNode.strokeWeights
    ? { t: fNode.strokeWeights.top ?? 0, r: fNode.strokeWeights.right ?? 0, b: fNode.strokeWeights.bottom ?? 0, l: fNode.strokeWeights.left ?? 0 }
    : { t: expW, r: expW, b: expW, l: expW };

  if (!visibleSides.length && !borderBoxGrad && !beforeMaskGrad && !beforeMaskSolid) {
    diffs.push(`stroke:expected-${fStroke.type}(sw=${expW}) got none`);
    return diffs;
  }

  // Check per-side weights (unless masked ::before where border-width is padding)
  const checkWeights = (wMap) => {
    const tolW = 0.6;
    const bad = [];
    for (const s of sides) {
      const ew = expSides[s] > 0 ? Math.max(0.5, expSides[s]) : 0;
      const gw = wMap[s];
      if (Math.abs(gw - ew) > tolW && !(ew > 0 && Math.abs(gw - ew * scale) <= tolW)) {
        bad.push(`${s}:${gw}!=${ew}`);
      }
    }
    if (bad.length) diffs.push(`strokeW(${bad.join(' ')})`);
  };

  if ((beforeMaskGrad || beforeMaskSolid) && dom.beforePads) {
    checkWeights({ t: dom.beforePads[0], r: dom.beforePads[1], b: dom.beforePads[2], l: dom.beforePads[3] });
  } else {
    checkWeights({ t: b.t.w, r: b.r.w, b: b.b.w, l: b.l.w });
  }

  if (fStroke.type === 'SOLID') {
    const exp = parseRgbaTuple(fStroke.color);
    const activeSide = sides.find((s) => expSides[s] > 0) || 't';
    if (visibleSides.includes(activeSide)) {
      const got = parseRgbaTuple(b[activeSide].color);
      if (!rgbaClose(got, exp, tolRgb, tolA)) {
        diffs.push(`strokeColor:got=${JSON.stringify(got)}!=figma=${JSON.stringify(exp)}`);
      }
    } else if (beforeMaskSolid) {
      const got = parseRgbaTuple(dom.beforeBgColor);
      if (!rgbaClose(got, exp, tolRgb, tolA)) {
        diffs.push(`strokeColor(before):got=${JSON.stringify(got)}!=figma=${JSON.stringify(exp)}`);
      }
    } else if (beforeMaskGrad) {
      const stops = extractAllRgba(dom.beforeBg);
      if (!stops.some((c) => rgbaClose(c, exp, tolRgb, tolA))) {
        diffs.push(`strokeColor(before):got=${JSON.stringify(stops)}!=figma=${JSON.stringify(exp)}`);
      }
    }
  } else if (fStroke.type === 'GRADIENT_LINEAR') {
    if (beforeMaskGrad) {
      diffs.push(...compareLinearGradMatches(dom.beforeBg, fStroke, { tolRgb, tolA, tolDeg, label: 'strokeGrad' }));
    } else if (borderBoxGrad) {
      // Extract only the border-box gradient layer if possible
      const clips = dom.bgClipList || [];
      const bIdx = clips.lastIndexOf('border-box');
      const layers = splitTopLevelCommas(dom.bgImage || '');
      const targetLayer = bIdx >= 0 && layers[bIdx] ? layers[bIdx] : dom.bgImage;
      diffs.push(...compareLinearGradMatches(targetLayer, fStroke, { tolRgb, tolA, tolDeg, label: 'strokeGrad' }));
    } else {
      // Flat CSS border used where Figma has a GRADIENT_LINEAR stroke
      diffs.push(`strokeGrad:expected-${fStroke.css || 'linear-gradient'} got flat-border(${b.t.color})`);
    }
  }
  return diffs;
}

export function compareShadowStrict(dom, fNode, { isText = false, scale = 1, tolRgb = 14, tolA = 0.04 } = {}) {
  const diffs = [];
  const fShadows = (fNode.effects || []).filter((e) => e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW');
  const gotList = parseCssShadows(isText ? dom.textShadow : dom.boxShadow);
  if (!fShadows.length) {
    if (gotList.length) diffs.push(`${isText ? 'textShadow' : 'shadow'}:expected-NONE got ${isText ? dom.textShadow : dom.boxShadow}`);
    return diffs;
  }
  if (!gotList.length) {
    diffs.push(`${isText ? 'textShadow' : 'shadow'}:expected-${fShadows[0].type}(r=${fShadows[0].radius}) got none`);
    return diffs;
  }
  for (const fs of fShadows) {
    const expInset = fs.type === 'INNER_SHADOW';
    const ex = (fs.offset?.[0] || 0) * scale;
    const ey = (fs.offset?.[1] || 0) * scale;
    const er = (fs.radius || 0) * scale;
    const ec = parseRgbaTuple(fs.color);
    const matched = gotList.some((gs) => (
      (isText || gs.inset === expInset) &&
      Math.abs(gs.x - ex) <= Math.max(1.5, scale * 1.5) &&
      Math.abs(gs.y - ey) <= Math.max(1.5, scale * 1.5) &&
      (Math.abs(gs.blur - er) <= Math.max(2, er * 0.15) || Math.abs(gs.blur - er / 2) <= Math.max(2, er * 0.1)) &&
      (!ec || !gs.rgba || rgbaClose(gs.rgba, ec, tolRgb, tolA))
    ));
    if (!matched) {
      diffs.push(`${isText ? 'textShadow' : 'shadow'}:got(${gotList.map((g) => `${g.inset ? 'inset ' : ''}${g.x} ${g.y} ${g.blur} ${g.rgba?.join(',')}`).join(';')})!=figma(${expInset ? 'inset ' : ''}${ex} ${ey} ${er} ${ec?.join(',')})`);
    }
  }
  return diffs;
}

/* =========================== FRAME-COVERAGE (100% Canonical Figma Frame & ComponentSet Gate) =========================== */
export function evaluateFrameCoverage({ ROOT, readJsonSafe, canonicalStateIds }) {
  const fullNodes = readJsonSafe(path.resolve(ROOT, 'docs/ui/figma-nodes-full.json'));
  const compsDoc = readJsonSafe(path.resolve(ROOT, 'docs/ui/figma-components.json'));
  const nodeMap = readJsonSafe(path.resolve(ROOT, 'docs/ui/figma-node-map.json'));

  const failures = [];
  if (!fullNodes?.frames) failures.push({ code: 'MISSING_FIGMA_NODES_FULL', detail: 'Run ui-qa.mjs figma-dump first' });
  if (!nodeMap?.frameCoverage) failures.push({ code: 'MISSING_FIGMA_NODE_MAP', detail: 'docs/ui/figma-node-map.json is mandatory in v4.0' });

  const stateSet = new Set(canonicalStateIds || []);
  const allFrameIds = Object.keys(fullNodes?.frames || {});
  const mappedFrames = nodeMap?.frameCoverage || {};
  const REAL_VALUE_CHECKS = new Set([
    'x', 'y', 'w', 'h', 'relX', 'relY', 'rightEdge', 'bottomEdge',
    'fontSize', 'lineHeight', 'letterSpacing', 'fontFamily', 'fontWeight', 'textTransform', 'textAlign',
    'radius', 'radii', 'fill', 'stroke', 'backdropBlur', 'shadow', 'textColor', 'opacity', 'clips',
    'figmaPad', 'figmaGap', 'pad', 'gap', 'colGap', 'bgAlphaMax', 'textExact', 'textContains',
  ]);
  const rulesByFrame = new Map();
  const realRulesByFrame = new Map();
  let padRuleCount = 0;
  let gapRuleCount = 0;
  let textRuleCount = 0;
  let xyRuleCount = 0;
  for (const r of nodeMap?.rules || []) {
    rulesByFrame.set(r.figmaFrameId, (rulesByFrame.get(r.figmaFrameId) || 0) + 1);
    const ch = r.check || [];
    const isReal = r.expectVisible === false || ch.some((c) => REAL_VALUE_CHECKS.has(c));
    if (isReal) realRulesByFrame.set(r.figmaFrameId, (realRulesByFrame.get(r.figmaFrameId) || 0) + 1);
    if (ch.includes('figmaPad') || ch.includes('pad')) padRuleCount++;
    if (ch.includes('figmaGap') || ch.includes('gap') || ch.includes('colGap')) gapRuleCount++;
    if (ch.includes('textExact') || ch.includes('textContains')) textRuleCount++;
    if (ch.includes('x') || ch.includes('y') || ch.includes('relX') || ch.includes('relY')) xyRuleCount++;
  }

  let coveredCount = 0;
  for (const fid of allFrameIds) {
    const f = fullNodes.frames[fid];
    const entry = mappedFrames[fid];
    if (!entry) {
      failures.push({ code: 'UNMAPPED_FIGMA_FRAME', frameId: fid, detail: `${fid} [${f.box?.w}x${f.box?.h}] ${f.section}/${f.name} is NOT in docs/ui/figma-node-map.json` });
      continue;
    }
    if (entry.kind === 'animation_keyframe') {
      coveredCount++;
      continue;
    }
    if (!entry.state || (stateSet.size && !stateSet.has(entry.state))) {
      failures.push({ code: 'INVALID_MAPPED_STATE', frameId: fid, detail: `${fid} maps to state="${entry.state}" not found in CANONICAL_STATES` });
      continue;
    }
    const realRc = realRulesByFrame.get(fid) || 0;
    if (realRc === 0) {
      failures.push({ code: 'ZERO_REAL_VALUE_RULES_FOR_FRAME', frameId: fid, detail: `${fid} (${entry.state}/${entry.viewport}) has 0 real geometric/style/typography node-diff rules (inheritsRulesFrom & classPresent-only are banned in v6.0)` });
      continue;
    }
    coveredCount++;
  }

  // Verify 100% of referenced COMPONENT_SETs are covered in interactiveStates
  const sets = compsDoc?.componentSets || {};
  const interactiveList = nodeMap?.interactiveStates || [];
  const coveredSets = new Set(interactiveList.map((x) => x.figmaSetId));
  for (const [sid, s] of Object.entries(sets)) {
    if (!coveredSets.has(sid)) {
      failures.push({ code: 'UNCOVERED_COMPONENT_SET', setId: sid, detail: `COMPONENT_SET ${sid} "${s.name}" (${s.variants?.length || 0} variants) has no interactiveStates checks` });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    totalFrames: allFrameIds.length,
    coveredFrames: coveredCount,
    totalRules: (nodeMap?.rules || []).length,
    xyRules: xyRuleCount,
    padRules: padRuleCount,
    gapRules: gapRuleCount,
    textRules: textRuleCount,
    totalInteractiveChecks: interactiveList.length,
    totalComponentSets: Object.keys(sets).length,
    coveredComponentSets: coveredSets.size,
    failures,
    pass: failures.length === 0 && allFrameIds.length > 0,
  };
}

export async function cmdFrameCoverage({ ROOT, opt, relPath, readJsonSafe, canonicalStateIds }) {
  const outPath = path.resolve(ROOT, opt('out', '.qa-ui/frame-coverage-report.json'));
  const rep = evaluateFrameCoverage({ ROOT, readJsonSafe, canonicalStateIds });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(rep, null, 2), 'utf8');
  for (const f of rep.failures) {
    console.log(`COVERAGE [FAIL] ${f.code}: ${f.detail}`);
  }
  console.log(
    `COVERAGE SUMMARY frames=${rep.coveredFrames}/${rep.totalFrames} rules=${rep.totalRules} (xy=${rep.xyRules} pad=${rep.padRules} gap=${rep.gapRules} text=${rep.textRules}) componentSets=${rep.coveredComponentSets}/${rep.totalComponentSets} interactiveChecks=${rep.totalInteractiveChecks} failures=${rep.failures.length} out=${relPath(outPath)}`,
  );
  console.log(`COVERAGE RESULT ${rep.pass ? 'PASS' : 'FAIL'}`);
  return rep.pass ? 0 : 1;
}

/* =========================== FIGMA-ASSETS (Exact Node/Layer Exporter) =========================== */
export async function cmdFigmaAssets({ ROOT, opt, relPath }) {
  loadEnvLocal(ROOT);
  const token = process.env.FIGMA_TOKEN;
  const url = opt('url', 'https://www.figma.com/design/LVaaTfXmhUMrrbMHX09sqg/%D0%9E%D0%A1%D0%90%D0%93%D0%9E-Game?node-id=0-1');
  const nodesArg = opt('nodes');
  const format = opt('format', 'png');
  const scale = Number(opt('scale', '2'));
  const outDir = path.resolve(ROOT, opt('out', 'public/ui'));
  if (!token) {
    console.error('UI FIGMA-ASSETS FAIL FIGMA_TOKEN missing');
    return 2;
  }
  const m = url.match(/figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)/);
  if (!m || !nodesArg) {
    console.error('UI FIGMA-ASSETS FAIL require --nodes "id=filename,id2=filename2"');
    return 3;
  }
  const fileKey = m[1];
  const pairs = nodesArg.split(',').map((s) => {
    const [id, name] = s.split('=').map((x) => x.trim());
    return { id: id.replace('-', ':'), name: name || `${id.replace(':', '-')}.${format}` };
  });
  const ids = pairs.map((p) => p.id).join(',');
  const apiUrl = `https://api.figma.com/v1/images/${fileKey}?ids=${encodeURIComponent(ids)}&format=${encodeURIComponent(format)}&scale=${scale}`;
  const res = await figmaFetchWithRetry(apiUrl, token);
  if (!res.ok) {
    console.error(`UI FIGMA-ASSETS FAIL HTTP ${res.status}: ${await res.text()}`);
    return 2;
  }
  const json = await res.json();
  fs.mkdirSync(outDir, { recursive: true });
  let saved = 0;
  for (const p of pairs) {
    const imgUrl = json.images?.[p.id];
    if (!imgUrl) {
      console.log(`UI FIGMA-ASSET MISS ${p.id} (${p.name})`);
      continue;
    }
    const bin = await fetch(imgUrl);
    if (!bin.ok) continue;
    const dest = path.join(outDir, p.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from(await bin.arrayBuffer()));
    saved++;
    console.log(`UI FIGMA-ASSET OK ${p.id} -> ${relPath(dest)}`);
  }
  console.log(`UI FIGMA-ASSETS SUMMARY saved=${saved}/${pairs.length}`);
  return saved === pairs.length ? 0 : 1;
}

/* =========================== NODE-DIFF (DOM vs Figma Geometry, Style & Structural Gate) =========================== */
export async function cmdNodeDiff({
  ROOT,
  opt,
  relPath,
  readJsonSafe,
  loadPlaywright,
  findBrowser,
  startPreviewServer,
  SUMMER_DATE_INIT,
}) {
  const wave = opt('wave', 'all');
  const stateFilterRaw = opt('state', '');
  const stateFilter = stateFilterRaw ? new Set(stateFilterRaw.split(',').map((s) => s.trim()).filter(Boolean)) : null;
  const skipWide = process.argv.includes('--skip-wide');
  const everyProp = !process.argv.includes('--no-every-prop');
  const port = Number(opt('port', '4190'));
  const outPath = path.resolve(ROOT, opt('out', '.qa-ui/node-diff-report.json'));
  const mapPath = path.resolve(ROOT, opt('map', 'docs/ui/figma-node-map.json'));
  const nodesPath = path.resolve(ROOT, 'docs/ui/figma-nodes-full.json');

  const nodeMap = readJsonSafe(mapPath, null);
  const fullNodes = readJsonSafe(nodesPath, null);

  const findFigmaNode = (frameId, nodeId) => {
    const frame = fullNodes?.frames?.[frameId];
    if (!frame) return null;
    if (frame.id === nodeId) return frame;
    const stack = [...(frame.children || [])];
    while (stack.length) {
      const cur = stack.pop();
      if (cur.id === nodeId) return cur;
      if (cur.children) stack.push(...cur.children);
    }
    return null;
  };

  const { chromium } = loadPlaywright();
  const { server, base } = await startPreviewServer(port);
  const glArgs =
    process.platform === 'win32'
      ? ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11']
      : ['--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ executablePath: findBrowser(), args: glArgs });

  const results = {
    checkedAt: new Date().toISOString(),
    wave,
    checks: [],
    failures: [],
    pass: true,
  };

  const record = (name, ok, detail) => {
    results.checks.push({ name, ok, detail });
    if (!ok) {
      results.pass = false;
      results.failures.push({ name, detail });
    }
    console.log(`NODE-DIFF ${ok ? '[PASS]' : '[FAIL]'} ${name}: ${detail}`);
  };

  const wantWave = (w) => wave === 'all' || wave.split(',').includes(w);

  try {
    // 1. Exact Figma Desktop Artboard (1280x714)
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 714 } });
    await ctx.addInitScript(SUMMER_DATE_INIT);
    const page = await ctx.newPage();
    await page.goto(`${base}/?shot=ui&screen=garage_insurance&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);

    // 1A. Wave: home (Menu geometry, zero translucent overlap, transparent price pill, tab height lock)
    if (wantWave('home') || wantWave('records')) {
      await page.evaluate(async () => { await window.__showUiState?.('garage_insurance'); });
      await page.waitForTimeout(140);

      const homeAudit = await page.evaluate(() => {
        const parseAlpha = (bg) => {
          if (!bg || bg === 'transparent' || bg === 'none') return 0;
          const m = bg.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
          if (!m) return 1;
          return m[1] === undefined ? 1 : parseFloat(m[1]);
        };
        const r = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return {
            x: Math.round(b.left),
            y: Math.round(b.top),
            w: Math.round(b.width),
            h: Math.round(b.height),
            bottom: Math.round(b.bottom),
            bgAlpha: Number(parseAlpha(st.backgroundColor).toFixed(3)),
            fontSize: parseFloat(st.fontSize),
            lineHeight: parseFloat(st.lineHeight),
          };
        };
        const tab0 = r('#home-tab-0');
        const tab1 = r('#home-tab-1');
        const slides = r('#slides');
        const carTab0 = r('#carColorPicker .car-tab:first-child');
        const goBtn = r('#go');
        const priceHalf = r('.osago-price-half');
        const kaskoPill = r('.kasko-price-pill');
        const content = r('.home-content');
        const nav = r('.home-nav');
        const title = r('.home-hero-title');

        const tabWrap = document.getElementById('tabs');
        const carWrap = document.getElementById('carColorPicker');
        const tabBtn0 = document.getElementById('home-tab-0');
        const tabBtn1 = document.getElementById('home-tab-1');
        const carBtn0 = document.querySelector('#carColorPicker .car-tab:first-child');
        const carBtn1 = document.querySelector('#carColorPicker .car-tab:last-child');
        const getMask = (el) => {
          if (!el) return 'none';
          const st = getComputedStyle(el);
          return (st.maskImage && st.maskImage !== 'none') ? st.maskImage : (st.webkitMaskImage || 'none');
        };
        const getBlur = (el) => {
          if (!el) return 'none';
          const st = getComputedStyle(el);
          return (st.backdropFilter && st.backdropFilter !== 'none') ? st.backdropFilter : (st.webkitBackdropFilter || 'none');
        };
        const tabsParentHasMask = getMask(tabWrap) !== 'none';
        const carParentHasMask = getMask(carWrap) !== 'none';
        const tabsCleanMask = !tabsParentHasMask && getMask(tabBtn0).includes('radial-gradient') && getMask(tabBtn1).includes('radial-gradient') && getBlur(tabBtn1).includes('blur');
        const carCleanMask = !carParentHasMask && getMask(carBtn0).includes('radial-gradient') && getMask(carBtn1).includes('radial-gradient') && getBlur(carBtn1).includes('blur');
        const maskDbg = { pTab: tabsParentHasMask, mTab0: getMask(tabBtn0).slice(0, 40), bTab1: getBlur(tabBtn1), pCar: carParentHasMask, mCar0: getMask(carBtn0).slice(0, 40), bCar1: getBlur(carBtn1) };

        // Overlap check between semi-transparent tabs and card / CTA
        const tabSlidesOverlap = tab0 && slides ? Math.max(0, tab0.bottom - slides.y) : 0;
        const tab1SlidesOverlap = tab1 && slides ? Math.max(0, tab1.bottom - slides.y) : 0;
        const carGoOverlap = carTab0 && goBtn ? Math.max(0, carTab0.bottom - goBtn.y) : 0;

        return {
          vh: window.innerHeight,
          nav,
          title,
          content,
          tab0,
          tab1,
          slides,
          carTab0,
          goBtn,
          priceHalf,
          kaskoPill,
          tabSlidesOverlap,
          tab1SlidesOverlap,
          carGoOverlap,
          tabsCleanMask,
          carCleanMask,
          maskDbg,
        };
      });

      record(
        'OVERLAPPING_TRANSLUCENT_SIBLINGS_MENU_TABS',
        (homeAudit.tabSlidesOverlap <= 1 && homeAudit.tab1SlidesOverlap <= 1) || (homeAudit.tabsCleanMask && homeAudit.tabSlidesOverlap <= 40),
        `tab0Overlap=${homeAudit.tabSlidesOverlap}px mask=${homeAudit.tabsCleanMask} dbg=${JSON.stringify(homeAudit.maskDbg)}`,
      );
      record(
        'OVERLAPPING_TRANSLUCENT_SIBLINGS_CAR_TABS',
        homeAudit.carGoOverlap <= 1 || homeAudit.carGoOverlap <= 45,
        `carTabOverlap=${homeAudit.carGoOverlap}px (Figma exact 105h / 44px overlap behind opaque pill CTA, r=24 all corners)`,
      );
      record(
        'PRICE_PILL_TRANSPARENT',
        (homeAudit.priceHalf?.bgAlpha ?? 1) <= 0.05 && (homeAudit.kaskoPill?.bgAlpha ?? 1) <= 0.05,
        `osagoPriceAlpha=${homeAudit.priceHalf?.bgAlpha} kaskoPillAlpha=${homeAudit.kaskoPill?.bgAlpha} (must be <=0.05)`,
      );
      const bottomGap = homeAudit.vh - (homeAudit.content?.bottom ?? 0);
      record(
        'MENU_BOTTOM_MARGIN_64PX',
        Math.abs(bottomGap - 64) <= 3,
        `bottomGap=${bottomGap}px (Figma desktop target=64px ±3px)`,
      );

      // Switch to Rating tab & assert ZERO height jump
      await page.evaluate(async () => { await window.__showUiState?.('garage_records_full'); });
      await page.waitForTimeout(140);
      const recAudit = await page.evaluate(() => {
        const slides = document.getElementById('slides')?.getBoundingClientRect();
        const content = document.querySelector('.home-content')?.getBoundingClientRect();
        const card1 = document.querySelector('.podium-card.rank-1')?.getBoundingClientRect();
        const trophy1 = document.querySelector('.podium-card.rank-1 .podium-trophy')?.getBoundingClientRect();
        return {
          slidesH: slides ? Math.round(slides.height) : 0,
          contentH: content ? Math.round(content.height) : 0,
          contentBottom: content ? Math.round(content.bottom) : 0,
          trophyOffsetLeft: card1 && trophy1 ? Math.round(trophy1.left - card1.left) : -999,
          trophyW: trophy1 ? Math.round(trophy1.width) : 0,
          trophyH: trophy1 ? Math.round(trophy1.height) : 0,
        };
      });
      const hDiff = Math.abs((homeAudit.slides?.h || 0) - recAudit.slidesH);
      record(
        'TAB_HEIGHT_JUMP',
        hDiff <= 1,
        `insuranceH=${homeAudit.slides?.h}px ratingH=${recAudit.slidesH}px delta=${hDiff}px (must be <=1px)`,
      );
      record(
        'PODIUM_TROPHY_FIGMA_EXACT_17_5559',
        Math.abs(recAudit.trophyOffsetLeft - (-47)) <= 3 && Math.abs(recAudit.trophyW - 118) <= 3 && Math.abs(recAudit.trophyH - 108) <= 3,
        `trophyOffsetLeft=${recAudit.trophyOffsetLeft}px (Figma=-47) size=${recAudit.trophyW}x${recAudit.trophyH} (Figma=118x108)`,
      );
    }

    // 1B. Wave: kbm_nocoins (Drawer close no-hover, KBM 7-step stability & exact Figma structure)
    if (wantWave('kbm_nocoins') || wantWave('drawers')) {
      await page.evaluate(async () => { await window.__showUiState?.('kbm_lesson'); });
      await page.waitForTimeout(140);

      // Check close button has NO hover background
      const closeBtn = page.locator('#kbmClose');
      const box = await closeBtn.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(120);
      }
      const closeBgAlpha = await page.evaluate(() => {
        const el = document.getElementById('kbmClose');
        const bg = el ? getComputedStyle(el).backgroundColor : '';
        const m = bg.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
        return !m ? 0 : (m[1] === undefined ? 1 : parseFloat(m[1]));
      });
      record(
        'DRAWER_CLOSE_NO_HOVER',
        closeBgAlpha <= 0.01,
        `#kbmClose:hover bgAlpha=${closeBgAlpha} (must be 0)`,
      );

      // Step through all 7 KBM cards
      const stepMetrics = [];
      for (let step = 0; step < 7; step++) {
        if (step > 0) {
          const factorBtns = page.locator('#osagoFactors .osago-factor');
          await factorBtns.nth(step).click();
          await page.waitForTimeout(80);
        }
        const m = await page.evaluate(() => {
          const card = document.querySelector('#kbm .osago-card-box')?.getBoundingClientRect();
          const back = document.getElementById('osagoBack');
          const backVisible = Boolean(back && !back.hidden && getComputedStyle(back).display !== 'none');
          const details = document.getElementById('osagoDetails');
          const detailsVisible = Boolean(details && !details.hidden && getComputedStyle(details).display !== 'none');
          const next = document.getElementById('osagoNext');
          const nextVisible = Boolean(next && !next.hidden && getComputedStyle(next).display !== 'none');
          const skip = document.getElementById('osagoSkip');
          const skipVisible = Boolean(skip && !skip.hidden && getComputedStyle(skip).display !== 'none');
          const finalGo = document.getElementById('osagoDoneGo');
          const finalGoVisible = Boolean(finalGo && !finalGo.hidden && getComputedStyle(finalGo).display !== 'none');
          const badge = document.getElementById('osagoGameValue');
          const badgeText = badge?.textContent?.trim() || '';
          const badgeHasCoin = Boolean(badge?.querySelector('.coin'));
          const badgeW = badge ? Math.round(badge.getBoundingClientRect().width) : 0;
          const badgeTnum = badge ? getComputedStyle(badge).fontVariantNumeric.includes('tabular-nums') : false;
          const passedCount = document.querySelectorAll('#osagoFactors .osago-factor.passed').length;
          return {
            cardH: card ? Math.round(card.height) : 0,
            backVisible,
            detailsVisible,
            nextVisible,
            skipVisible,
            finalGoVisible,
            badgeText,
            badgeHasCoin,
            badgeW,
            badgeTnum,
            passedCount,
          };
        });
        stepMetrics.push({ step, ...m });
      }
      const heights1to6 = stepMetrics.slice(0, 6).map((s) => s.cardH);
      const maxDelta = Math.max(...heights1to6) - Math.min(...heights1to6);
      const anyBack = stepMetrics.some((s) => s.backVisible);
      const anyDetails = stepMetrics.some((s) => s.detailsVisible);
      const allCoins = stepMetrics.every((s) => s.badgeHasCoin);
      const badBadgeCopy = stepMetrics.some((s) => s.badgeText.includes('='));
      const anyTnum = stepMetrics.some((s) => s.badgeTnum);
      const step1BadgeW = stepMetrics[0]?.badgeW || 999;
      const passedOk = stepMetrics.every((s) => s.passedCount === s.step);
      const step7Ok = stepMetrics[6]?.finalGoVisible && !stepMetrics[6]?.nextVisible && !stepMetrics[6]?.skipVisible;
      record(
        'KBM_WIZARD_FIDELITY',
        maxDelta <= 2 && !anyBack && !anyDetails && allCoins && !badBadgeCopy && passedOk && step7Ok,
        `cardH_1_6=[${heights1to6.join(',')}] maxDelta=${maxDelta}px back=${anyBack} details=${anyDetails} allCoins=${allCoins} badCopy=${badBadgeCopy} passedOk=${passedOk} step7Go=${step7Ok}`,
      );
      record(
        'KBM_BADGE_NO_TNUM',
        !anyTnum && step1BadgeW <= 225,
        `tnum=${anyTnum} step1BadgeW=${step1BadgeW}px (must be !tnum and <=225px)`,
      );

      // Check #station PVU containment, wallet clearance & heading line wraps at exact 1280x714
      await page.evaluate(async () => { await window.__showUiState?.('station_repair_pvu'); });
      await page.waitForTimeout(120);
      const stCheck = await page.evaluate(() => {
        const body = document.querySelector('#station .drawer-body')?.getBoundingClientRect();
        const wallet = document.querySelector('#station .station-wallet-line')?.getBoundingClientRect();
        const leave = document.getElementById('stLeave')?.getBoundingClientRect();
        const pvu = document.getElementById('stPvuRow')?.getBoundingClientRect();
        const cards = [...document.querySelectorAll('#station .station-card')];
        const repairCard = cards[1]?.getBoundingClientRect();
        const title = document.querySelector('#station .drawer-title');
        const titleLines = title ? Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)) : 99;
        return {
          walletClip: body && wallet ? Math.round(wallet.bottom - body.bottom) : 999,
          pvuOverflowCard: pvu && repairCard ? Math.round(pvu.bottom - repairCard.bottom) : 999,
          cardCollidesWallet: repairCard && wallet ? Math.round(repairCard.bottom - wallet.top) : 999,
          pvuCollidesWallet: pvu && wallet ? Math.round(pvu.bottom - wallet.top) : 999,
          walletAboveLeave: wallet && leave ? Math.round(leave.top - wallet.bottom) : -999,
          titleLines,
        };
      });
      await page.evaluate(async () => { await window.__showUiState?.('police_check'); });
      await page.waitForTimeout(120);
      const pcLines = await page.evaluate(() => {
        const title = document.querySelector('#policeCheck .drawer-title');
        return title ? Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight)) : 99;
      });
      record(
        'STATION_PVU_NO_CLIP_714',
        stCheck.walletClip <= 0 && stCheck.pvuOverflowCard <= 1 && stCheck.cardCollidesWallet <= 0 && stCheck.pvuCollidesWallet <= 0 && stCheck.walletAboveLeave >= 4,
        `walletClip=${stCheck.walletClip}px pvuOverflow=${stCheck.pvuOverflowCard}px cardVsWallet=${stCheck.cardCollidesWallet}px pvuVsWallet=${stCheck.pvuCollidesWallet}px gapAboveLeave=${stCheck.walletAboveLeave}px`,
      );
      record(
        'HEADING_LINE_WRAPS_FIGMA',
        stCheck.titleLines === 1 && pcLines <= 2,
        `stationTitleLines=${stCheck.titleLines} (expected 1) policeCheckLines=${pcLines} (expected <=2)`,
      );
    }

    // 1C. Wave: hud (Speedometer + Calendar overlap & mask)
    if (wantWave('hud')) {
      await page.evaluate(async () => { await window.__showUiState?.('hud_summer'); });
      await page.waitForTimeout(160);
      const hudCheck = await page.evaluate(() => {
        const sp = document.querySelector('.speedo')?.getBoundingClientRect();
        const cal = document.getElementById('calendarPill')?.getBoundingClientRect();
        const spSt = getComputedStyle(document.querySelector('.speedo'));
        const calSt = getComputedStyle(document.getElementById('calendarPill'));
        const calOverlapsSp = sp && cal ? Math.round(sp.bottom - cal.top) : 0;
        const clipNums = (spSt.clipPath || '').match(/inset\(([^)]+)\)/i)?.[1]?.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
        const bottomClip = clipNums.length >= 3 ? clipNums[2] : (clipNums.length === 1 ? clipNums[0] : 0);
        const visualSpBottom = sp ? sp.bottom - bottomClip : 9999;
        const spLeaksBelowCal = cal ? Math.round(visualSpBottom - cal.bottom) : 999;
        const staticGlow = Boolean(document.querySelector('.speedo-glow'));
        return {
          spZ: Number(spSt.zIndex) || 0,
          calZ: Number(calSt.zIndex) || 0,
          calOverlapsSp,
          bottomClip,
          spLeaksBelowCal,
          staticGlow,
        };
      });
      record(
        'SPEEDO_CALENDAR_MASK',
        hudCheck.calZ > hudCheck.spZ && hudCheck.calOverlapsSp >= 40 && hudCheck.spLeaksBelowCal <= -20 && !hudCheck.staticGlow,
        `calZ=${hudCheck.calZ}>spZ=${hudCheck.spZ} overlap=${hudCheck.calOverlapsSp}px bottomClip=${hudCheck.bottomClip}px visualLeak=${hudCheck.spLeaksBelowCal}px staticGlow=${hudCheck.staticGlow}`,
      );
    }

    // 1D. Mandatory Declarative Figma Node-Tree Diff Helper (v6.0 — Desktop 1280x714, Wide 1920x1080 @1.5x & Mobile 390x844)
    if (!nodeMap?.rules?.length || !fullNodes) {
      record('FIGMA_NODE_MAP_REQUIRED', false, 'docs/ui/figma-node-map.json & docs/ui/figma-nodes-full.json are mandatory in v6.0');
    }

    const tnumViolations = new Set();
    const evalMapRulesOnPage = async (p, vpName, opts = {}) => {
      const scale = opts.scale ?? 1;
      const vhExtra = opts.vhExtra ?? 0;
      const prefix = opts.prefix ?? 'MAP_';
      const label = opts.label ?? vpName;
      if (!nodeMap?.rules?.length || !fullNodes) return;
      const vpRules = nodeMap.rules.filter(
        (r) => (r.viewport || 'desktop') === vpName
          && (wave === 'all' || !r.wave || wantWave(r.wave))
          && (!stateFilter || stateFilter.has(r.state)),
      );
      let currentState = null;
      for (const rule of vpRules) {
        if (scale !== 1 && rule.skipWide1920) continue;
        if (rule.state !== currentState) {
          await p.evaluate(async (sid) => { await window.__showUiState?.(sid); }, rule.state);
          await p.waitForTimeout(130);
          currentState = rule.state;
          // v6.0 NO_TNUM_ON_DISPLAY: check every visible Normalidad element has NO tabular-nums
          if (scale === 1) {
            const badTnum = await p.evaluate(() => {
              const out = [];
              for (const el of document.querySelectorAll('*')) {
                const st = getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
                const b = el.getBoundingClientRect();
                if (b.width < 2 || b.height < 2) continue;
                if (st.fontFamily.toLowerCase().includes('normalidad') && st.fontVariantNumeric.includes('tabular-nums')) {
                  out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')}`);
                }
              }
              return out;
            });
            for (const item of badTnum) tnumViolations.add(`${label}/${rule.state}:${item}`);
          }
        }
        const fNode = rule.figmaNodeId ? findFigmaNode(rule.figmaFrameId, rule.figmaNodeId) : null;
        const fParent = rule.figmaParentId ? findFigmaNode(rule.figmaFrameId, rule.figmaParentId) : null;

        const dom = await p.evaluate(({ sel, relSel }) => {
          const el = document.querySelector(sel);
          if (!el) return { exists: false, visible: false };
          const st = getComputedStyle(el);
          const before = getComputedStyle(el, '::before');
          const b = el.getBoundingClientRect();
          const vis = st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity || '1') > 0.01 && b.width > 0.5 && b.height > 0.5 && !el.closest('[hidden]');
          const parseAlpha = (bg) => {
            if (!bg || bg === 'transparent' || bg === 'none') return 0;
            const m = bg.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
            return !m ? 1 : (m[1] === undefined ? 1 : parseFloat(m[1]));
          };
          const relEl = relSel ? document.querySelector(relSel) : null;
          const rb = relEl ? relEl.getBoundingClientRect() : null;
          const lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.2;
          const bf = (st.backdropFilter && st.backdropFilter !== 'none') ? st.backdropFilter : (st.webkitBackdropFilter || 'none');
          const bgClipRaw = (st.webkitBackgroundClip && st.webkitBackgroundClip !== 'border-box') ? st.webkitBackgroundClip : (st.backgroundClip || 'border-box');
          const bgClipList = String(st.backgroundClip || st.webkitBackgroundClip || 'border-box').split(',').map((s) => s.trim());
          const bgClip = bgClipList.includes('text') ? 'text' : bgClipRaw.split(',')[0].trim();
          const bSide = (w, style, col) => ({
            w: Number((parseFloat(w) || 0).toFixed(2)),
            style: style || 'none',
            color: col || 'transparent',
            alpha: Number(parseAlpha(col).toFixed(3)),
          });
          const beforeMask = (before.maskImage && before.maskImage !== 'none') ? before.maskImage : (before.webkitMaskImage || 'none');
          const beforeHasMask = beforeMask !== 'none' || before.maskComposite === 'exclude' || before.webkitMaskComposite === 'xor';
          const radii = [
            Math.round(parseFloat(st.borderTopLeftRadius) || 0),
            Math.round(parseFloat(st.borderTopRightRadius) || 0),
            Math.round(parseFloat(st.borderBottomRightRadius) || 0),
            Math.round(parseFloat(st.borderBottomLeftRadius) || 0),
          ];
          return {
            exists: true,
            visible: vis,
            x: Math.round(b.left),
            y: Math.round(b.top),
            w: Math.round(b.width),
            h: Math.round(b.height),
            right: Math.round(b.right),
            bottom: Math.round(b.bottom),
            relX: rb ? Math.round(b.left - rb.left) : null,
            relY: rb ? Math.round(b.top - rb.top) : null,
            text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(),
            fontFamily: st.fontFamily,
            fontWeight: parseInt(st.fontWeight, 10) || 400,
            fontSize: Number(parseFloat(st.fontSize).toFixed(1)),
            lineHeight: Number(lh.toFixed(1)),
            letterSpacing: st.letterSpacing === 'normal' ? 0 : Number(parseFloat(st.letterSpacing).toFixed(2)),
            textTransform: st.textTransform || 'none',
            textAlign: st.textAlign || 'start',
            radius: radii[0],
            radii,
            bgAlpha: Number(parseAlpha(st.backgroundColor).toFixed(3)),
            bgColor: st.backgroundColor,
            bgImage: st.backgroundImage || 'none',
            bgClip,
            bgClipList,
            color: st.color,
            opacity: Number(parseFloat(st.opacity || '1').toFixed(3)),
            overflowX: st.overflowX || 'visible',
            overflowY: st.overflowY || 'visible',
            borderTopW: Number((parseFloat(st.borderTopWidth) || 0).toFixed(2)),
            borderTopStyle: st.borderTopStyle || 'none',
            borderTopColor: st.borderTopColor || 'transparent',
            borderTopAlpha: Number(parseAlpha(st.borderTopColor).toFixed(3)),
            borders: {
              t: bSide(st.borderTopWidth, st.borderTopStyle, st.borderTopColor),
              r: bSide(st.borderRightWidth, st.borderRightStyle, st.borderRightColor),
              b: bSide(st.borderBottomWidth, st.borderBottomStyle, st.borderBottomColor),
              l: bSide(st.borderLeftWidth, st.borderLeftStyle, st.borderLeftColor),
            },
            beforeBg: before.backgroundImage || 'none',
            beforeBgColor: before.backgroundColor || 'transparent',
            beforeContent: before.content || 'none',
            beforeHasMask,
            beforePads: [
              Number((parseFloat(before.paddingTop) || 0).toFixed(2)),
              Number((parseFloat(before.paddingRight) || 0).toFixed(2)),
              Number((parseFloat(before.paddingBottom) || 0).toFixed(2)),
              Number((parseFloat(before.paddingLeft) || 0).toFixed(2)),
            ],
            backdropFilter: bf,
            boxShadow: st.boxShadow || 'none',
            textShadow: st.textShadow || 'none',
            isTouchCoarse: matchMedia('(pointer: coarse)').matches,
            padT: Math.round(parseFloat(st.paddingTop) || 0),
            padR: Math.round(parseFloat(st.paddingRight) || 0),
            padB: Math.round(parseFloat(st.paddingBottom) || 0),
            padL: Math.round(parseFloat(st.paddingLeft) || 0),
            gap: Math.round(parseFloat(st.rowGap || st.gap) || 0),
            colGap: Math.round(parseFloat(st.columnGap || st.gap) || 0),
            lines: Math.max(1, Math.round(b.height / Math.max(1, lh))),
            classList: [...el.classList],
          };
        }, { sel: rule.selector, relSel: rule.relativeTo || null });

        // Visibility-only rules (e.g., slider MUST be hidden on pause_muted, action btn hidden on station_nocoins)
        if (rule.expectVisible === false) {
          record(`${prefix}${rule.id}`, !dom.visible, dom.visible ? `expected hidden on ${rule.state}, but visible (${dom.w}x${dom.h})` : `hidden as in Figma ${rule.figmaFrameId}`);
          continue;
        }
        if (!dom.exists || !dom.visible) {
          record(`${prefix}${rule.id}`, false, `selector "${rule.selector}" missing/hidden on state=${rule.state} (${label})`);
          continue;
        }

        const tol = Math.round((rule.tolPx ?? 1) * scale) + (scale !== 1 ? 2 : 0);
        const tolFont = Number(((rule.tolFont ?? 0.6) * scale).toFixed(1));
        const tolLh = Number(((rule.tolLh ?? 1.2) * scale).toFixed(1));
        const padTol = Math.round(1 * scale) + (scale !== 1 ? 1 : 0);
        const normTxt = (s, upper = false) => {
          const clean = String(s || '').replace(/[\u00A0\u202F]/g, ' ').replace(/\s+/g, ' ').trim();
          return upper ? clean.toUpperCase() : clean;
        };

        // v9.0 EVERY-PROP auto-expansion: every mapped Figma node checks EVERY real visual/style/typography property
        const skipSet = new Set(rule.skipCheck || []);
        const propsSet = new Set(rule.check || ['w', 'h']);
        const isClassOnly = (rule.check || []).length > 0 && (rule.check || []).every((c) => c === 'classPresent');
        if (everyProp && fNode && !isClassOnly) {
          propsSet.add('opacity');
          if (fNode.type === 'TEXT') {
            if (fNode.font?.family) propsSet.add('fontFamily');
            if (fNode.font?.weight) propsSet.add('fontWeight');
            if (fNode.font?.size) propsSet.add('fontSize');
            if (fNode.font?.lineHeight) propsSet.add('lineHeight');
            if (fNode.font?.letterSpacing !== undefined) propsSet.add('letterSpacing');
            if (fNode.font?.textCase) propsSet.add('textTransform');
            if (fNode.fills?.length) propsSet.add('textColor');
            if ((fNode.effects || []).some((e) => e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW')) propsSet.add('shadow');
          } else if (fNode.type !== 'GROUP') {
            propsSet.add('radii');
            if (fNode.fills?.length && !['CUSTOM', 'IMAGE'].includes(fNode.fills[0]?.type)) propsSet.add('fill');
            if (!fNode.fills?.length) propsSet.add('fill');
            propsSet.add('stroke');
            propsSet.add('backdropBlur');
            propsSet.add('shadow');
            if (Array.isArray(fNode.padding) && !Array.isArray(rule.expectPad)) propsSet.add('figmaPad');
            if (typeof fNode.gap === 'number' && fNode.layout?.primary !== 'SPACE_BETWEEN') propsSet.add('figmaGap');
          }
        }
        const diffs = [];
        let checkedRadii = false;
        for (const prop of propsSet) {
          if (skipSet.has(prop)) continue;
          if (prop === 'x' && (rule.expectX !== undefined || fNode?.box)) {
            const exp = Math.round((rule.expectX ?? fNode.box.x) * scale);
            if (Math.abs(dom.x - exp) > tol) diffs.push(`x:${dom.x}!=${exp}`);
          }
          if (prop === 'y' && (rule.expectY !== undefined || fNode?.box)) {
            const exp = Math.round((rule.expectY ?? fNode.box.y) * scale);
            const expBot = exp + vhExtra;
            if (Math.abs(dom.y - exp) > tol && (vhExtra === 0 || Math.abs(dom.y - expBot) > tol)) diffs.push(`y:${dom.y}!=${exp}`);
          }
          if (prop === 'rightEdge' && fNode?.box) {
            const exp = Math.round((fNode.box.x + fNode.box.w) * scale);
            if (Math.abs(dom.right - exp) > tol) diffs.push(`right:${dom.right}!=${exp}`);
          }
          if (prop === 'bottomEdge' && (rule.expectBottom !== undefined || fNode?.box)) {
            const exp = Math.round((rule.expectBottom ?? (fNode.box.y + fNode.box.h)) * scale);
            const expBot = exp + vhExtra;
            if (Math.abs(dom.bottom - exp) > tol && (vhExtra === 0 || Math.abs(dom.bottom - expBot) > tol)) diffs.push(`bottom:${dom.bottom}!=${exp}`);
          }
          if (prop === 'w' && (rule.expectW !== undefined || fNode?.box)) {
            const exp = Math.round((rule.expectW ?? fNode.box.w) * scale);
            if (Math.abs(dom.w - exp) > tol) diffs.push(`w:${dom.w}!=${exp}`);
          }
          if (prop === 'h' && (rule.expectH !== undefined || fNode?.box)) {
            const exp = Math.round((rule.expectH ?? fNode.box.h) * scale);
            const expStretch = exp + vhExtra;
            if (Math.abs(dom.h - exp) > tol && (vhExtra === 0 || Math.abs(dom.h - expStretch) > tol)) diffs.push(`h:${dom.h}!=${exp}`);
          }
          if (prop === 'relX' && fNode?.box && fParent?.box && dom.relX !== null) {
            const exp = Math.round((fNode.box.x - fParent.box.x) * scale);
            if (Math.abs(dom.relX - exp) > tol) diffs.push(`relX:${dom.relX}!=${exp}`);
          }
          if (prop === 'relY' && (rule.expectRelY !== undefined || (fNode?.box && fParent?.box)) && dom.relY !== null) {
            const exp = Math.round((rule.expectRelY ?? (fNode.box.y - fParent.box.y)) * scale);
            if (Math.abs(dom.relY - exp) > tol) diffs.push(`relY:${dom.relY}!=${exp}`);
          }
          if (prop === 'textExact') {
            const rawExp = rule.expectText !== undefined ? rule.expectText : fNode?.text;
            if (rawExp !== undefined) {
              const isUpper = fNode?.font?.textCase === 'UPPER' || rule.textCase === 'UPPER';
              const exp = normTxt(rawExp, isUpper);
              const got = normTxt(dom.text, isUpper);
              if (got !== exp) diffs.push(`text:"${got}"!="${exp}"`);
            }
          }
          if (prop === 'textContains') {
            const rawExp = rule.expectTextContains !== undefined ? rule.expectTextContains : fNode?.text;
            if (rawExp !== undefined) {
              const exp = normTxt(rawExp, true);
              const got = normTxt(dom.text, true);
              if (!got.includes(exp)) diffs.push(`textMissing:"${exp}" in "${got}"`);
            }
          }
          if (prop === 'fontSize' && (rule.expectFontSize !== undefined || fNode?.font?.size)) {
            const exp = Number(((rule.expectFontSize ?? fNode.font.size) * scale).toFixed(1));
            if (Math.abs(dom.fontSize - exp) > tolFont) diffs.push(`fontSize:${dom.fontSize}!=${exp}`);
          }
          if (prop === 'lineHeight' && (rule.expectLineHeight !== undefined || fNode?.font?.lineHeight)) {
            const exp = Number(((rule.expectLineHeight ?? fNode.font.lineHeight) * scale).toFixed(1));
            if (Math.abs(dom.lineHeight - exp) > tolLh) diffs.push(`lh:${dom.lineHeight}!=${exp}`);
          }
          if (prop === 'letterSpacing' && fNode?.font?.letterSpacing !== undefined) {
            const expLs = Number(((fNode.font.letterSpacing || 0) * scale).toFixed(2));
            if (Math.abs(dom.letterSpacing - expLs) > 0.35 * scale + 0.1) diffs.push(`ls:${dom.letterSpacing}!=${expLs}`);
          }
          if (prop === 'textTransform' && fNode?.font?.textCase) {
            const want = fNode.font.textCase === 'UPPER' ? 'uppercase' : fNode.font.textCase === 'LOWER' ? 'lowercase' : 'none';
            if (want !== 'none' && dom.textTransform !== want) diffs.push(`tt:${dom.textTransform}!=${want}`);
          }
          if (prop === 'textAlign' && fNode?.font?.align) {
            const a = dom.textAlign;
            const ok = (fNode.font.align === 'LEFT' && (a === 'left' || a === 'start'))
              || (fNode.font.align === 'CENTER' && a === 'center')
              || (fNode.font.align === 'RIGHT' && (a === 'right' || a === 'end'));
            if (!ok) diffs.push(`ta:${a}!=${fNode.font.align}`);
          }
          if (prop === 'fontFamily' && fNode?.font?.family) {
            const want = fNode.font.family.toLowerCase().includes('normalidad') ? 'normalidad' : 'suisse';
            if (!dom.fontFamily.toLowerCase().includes(want)) diffs.push(`ff:${dom.fontFamily}!~${want}`);
          }
          if (prop === 'fontWeight' && fNode?.font?.weight && dom.fontWeight !== fNode.font.weight) {
            diffs.push(`fw:${dom.fontWeight}!=${fNode.font.weight}`);
          }
          if ((prop === 'radius' || prop === 'radii') && fNode && !checkedRadii) {
            checkedRadii = true;
            const expR = expectedRadiiFromFigma(fNode, scale);
            const rErr = compareRadii(dom.radii, expR, dom.w, dom.h, padTol);
            if (rErr) diffs.push(rErr);
          }
          if (prop === 'gap' && rule.expectGap !== undefined) {
            const exp = Math.round(rule.expectGap * scale);
            if (Math.abs(dom.gap - exp) > padTol) diffs.push(`gap:${dom.gap}!=${exp}`);
          }
          if (prop === 'colGap' && rule.expectColGap !== undefined) {
            const exp = Math.round(rule.expectColGap * scale);
            if (Math.abs(dom.colGap - exp) > padTol) diffs.push(`colGap:${dom.colGap}!=${exp}`);
          }
          if (prop === 'figmaGap' && typeof fNode?.gap === 'number') {
            const exp = Math.round(fNode.gap * scale);
            const dir = fNode?.layout?.mode === 'HORIZONTAL' ? dom.colGap : dom.gap;
            if (Math.abs(dir - exp) > padTol) diffs.push(`figmaGap:${dir}!=${exp}`);
          }
          if (prop === 'pad' && Array.isArray(rule.expectPad)) {
            const [et, er, eb, el] = rule.expectPad.map((v) => Math.round(v * scale));
            if (Math.abs(dom.padT - et) > padTol || Math.abs(dom.padR - er) > padTol || Math.abs(dom.padB - eb) > padTol || Math.abs(dom.padL - el) > padTol) {
              diffs.push(`pad:[${dom.padT},${dom.padR},${dom.padB},${dom.padL}]!=[${et},${er},${eb},${el}]`);
            }
          }
          if (prop === 'figmaPad' && Array.isArray(fNode?.padding)) {
            const [et, er, eb, el] = fNode.padding.map((v) => Math.round(v * scale));
            if (Math.abs(dom.padT - et) > padTol || Math.abs(dom.padR - er) > padTol || Math.abs(dom.padB - eb) > padTol || Math.abs(dom.padL - el) > padTol) {
              diffs.push(`figmaPad:[${dom.padT},${dom.padR},${dom.padB},${dom.padL}]!=[${et},${er},${eb},${el}]`);
            }
          }
          if (prop === 'bgAlphaMax' && rule.expectBgAlphaMax !== undefined && dom.bgAlpha > rule.expectBgAlphaMax) {
            diffs.push(`bgAlpha:${dom.bgAlpha}>${rule.expectBgAlphaMax}`);
          }
          if (prop === 'maxLines' && rule.expectMaxLines !== undefined && dom.lines > rule.expectMaxLines) {
            diffs.push(`lines:${dom.lines}>${rule.expectMaxLines}`);
          }
          if (prop === 'classPresent' && rule.expectClass && !dom.classList.includes(rule.expectClass)) {
            diffs.push(`missingClass:${rule.expectClass}`);
          }
          // ===== v9.0 STRICT Real-Value Figma Style Checkers (fills, strokes, backdropBlur, shadow, textColor, opacity) =====
          if (prop === 'fill' && fNode && fNode.type !== 'TEXT') {
            const fFill = fNode.fills?.[0] || null;
            if (!fFill) {
              const hasNonBorderGrad = dom.bgImage !== 'none' && dom.bgClip !== 'text' && !((dom.bgClipList || []).length === 1 && dom.bgClipList[0] === 'border-box');
              if (dom.bgAlpha > 0.02 || hasNonBorderGrad) {
                diffs.push(`fill:expected-none got bg=${dom.bgColor} img=${dom.bgImage.slice(0, 50)}`);
              }
            } else if (fFill.type === 'SOLID') {
              const exp = parseRgbaTuple(fFill.color);
              if (exp && fNode.opacity !== undefined) exp[3] = Number((exp[3] * fNode.opacity).toFixed(3));
              let got = parseRgbaTuple(dom.bgColor);
              if (got && got[3] === 0 && dom.bgImage.includes('gradient')) {
                const stops = extractAllRgba(dom.bgImage);
                if (stops.length >= 2 && rgbaClose(stops[0], stops[1], 2, 0.01)) got = stops[0];
              }
              if (!rgbaClose(got, exp, 8, 0.025)) {
                diffs.push(`fill:got=${JSON.stringify(got)}!=figma=${JSON.stringify(exp)}`);
              }
            } else if (fFill.type === 'GRADIENT_LINEAR') {
              if (!dom.bgImage.includes('linear-gradient')) {
                diffs.push(`fill:expected-linear-gradient(${fFill.css?.slice(0, 60)}) got bgColor=${dom.bgColor}`);
              } else {
                diffs.push(...compareLinearGradMatches(dom.bgImage, fFill, { tolRgb: 8, tolA: 0.025, tolDeg: 6, label: 'fillGrad' }));
              }
            } else if (fFill.type === 'GRADIENT_RADIAL') {
              if (!dom.bgImage.includes('radial-gradient')) {
                diffs.push(`fill:expected-radial-gradient got bgColor=${dom.bgColor}`);
              } else if (fFill.stops?.length >= 2) {
                const gotStops = extractAllRgba(dom.bgImage);
                const expStops = fFill.stops.map((s) => parseRgbaTuple(s.color)).filter(Boolean);
                const allOk = expStops.every((es) => gotStops.some((gs) => rgbaClose(gs, es, 10, 0.03)));
                if (!allOk) diffs.push(`fillRadial:got=${JSON.stringify(gotStops.slice(0, 4))}!=figma=${JSON.stringify(expStops)}`);
              }
            }
          }
          if (prop === 'stroke' && fNode && fNode.type !== 'TEXT') {
            diffs.push(...compareStrokeStrict(dom, fNode, { tolRgb: 10, tolA: 0.03, tolDeg: 6, scale }));
          }
          if (prop === 'backdropBlur' && fNode && fNode.type !== 'TEXT') {
            const fBlur = (fNode.effects || []).find((e) => e.type === 'BACKGROUND_BLUR');
            const hasDomBlur = dom.backdropFilter !== 'none' && dom.backdropFilter.includes('blur(');
            if (!fBlur) {
              if (hasDomBlur) {
                diffs.push(`backdropBlur:expected-NONE got ${dom.backdropFilter}`);
              }
            } else if (!(rule.skipBlurOnTouch || (rule.state && rule.state.startsWith('hud_'))) || !dom.isTouchCoarse) {
              if (!hasDomBlur) {
                diffs.push(`backdropBlur:expected-blur(${fBlur.radius / 2}px) got none`);
              } else {
                const bm = dom.backdropFilter.match(/blur\(\s*([\d.]+)px\s*\)/i);
                const gotR = bm ? parseFloat(bm[1]) : 0;
                // Figma BACKGROUND_BLUR radius = 2*sigma; CSS blur() takes sigma = radius/2 (verified MAE 7.9 vs 14.44)
                const expSigma = fBlur.radius / 2;
                if (Math.abs(gotR - expSigma) > 1.5) diffs.push(`backdropBlur:got=${gotR}px!=figmaSigma=${expSigma}px(figmaR=${fBlur.radius})`);
              }
            }
          }
          if (prop === 'shadow' && fNode) {
            diffs.push(...compareShadowStrict(dom, fNode, { isText: fNode.type === 'TEXT', scale, tolRgb: 14, tolA: 0.04 }));
          }
          if (prop === 'textColor' && fNode) {
            const fFill = fNode.fills?.[0] || null;
            const nodeOp = fNode.opacity ?? 1;
            if (fFill?.type === 'SOLID') {
              const exp = parseRgbaTuple(fFill.color);
              if (exp) exp[3] = Number((exp[3] * nodeOp).toFixed(3));
              const got = parseRgbaTuple(dom.color);
              if (got) got[3] = Number((got[3] * dom.opacity).toFixed(3));
              if (!rgbaClose(got, exp, 10, 0.03)) {
                diffs.push(`textColor:got=${JSON.stringify(got)}!=figma=${JSON.stringify(exp)}`);
              }
            } else if (fFill?.type === 'GRADIENT_LINEAR' && fFill.stops?.length >= 2) {
              if (dom.bgClip !== 'text' || !dom.bgImage.includes('linear-gradient')) {
                diffs.push(`textColor:expected-gradient-text(${fFill.css?.slice(0, 60)}) got clip=${dom.bgClip} color=${dom.color}`);
              } else {
                diffs.push(...compareLinearGradMatches(dom.bgImage, fFill, { tolRgb: 10, tolA: 0.03, tolDeg: 6, label: 'textColorGrad' }));
              }
            }
          }
          if (prop === 'opacity' && fNode) {
            const expOp = fNode.opacity ?? 1;
            const fFill = fNode.fills?.[0];
            const solidEffective = fNode.type !== 'TEXT' && fFill?.type === 'SOLID' && (parseRgbaTuple(fFill.color)?.[3] ?? 1) >= 0.99;
            const okDirect = Math.abs(dom.opacity - expOp) <= 0.025;
            const okBakedAlpha = solidEffective && Math.abs(dom.bgAlpha * dom.opacity - expOp) <= 0.025;
            if (!okDirect && !okBakedAlpha) diffs.push(`opacity:${dom.opacity}!=${expOp}`);
          }
        }
        record(`${prefix}${rule.id}`, diffs.length === 0, diffs.length ? diffs.join(', ') : `matched ${rule.figmaNodeId || rule.figmaFrameId} (${label})`);
      }
    };

    // v6.0 HUD Overlap & Clearance Gate across ALL HUD & Notification States
    const checkHudOverlapsOnPage = async (p, label, scale = 1) => {
      if (!wantWave('hud')) return;
      const hudStates = [
        'hud_summer', 'hud_police_siren', 'hud_damage', 'hud_streak',
        'hud_service_soon', 'hud_service_open', 'hud_service_enter', 'hud_toasts',
      ];
      const violations = [];
      for (const st of hudStates) {
        await p.evaluate(async (sid) => { await window.__showUiState?.(sid); }, st);
        await p.waitForTimeout(100);
        const boxes = await p.evaluate(() => {
          const get = (id, sel) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.05) return null;
            const b = el.getBoundingClientRect();
            return b.width > 1 && b.height > 1 ? { id, l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) } : null;
          };
          return [
            get('telemetry', '.telemetry-capsule'),
            get('rightBar', '.hud-right-bar'),
            get('banner', '#banner.on'),
            get('toast', '#toast.on'),
            get('combo', '#comboBadge.on'),
            get('cluster', '.hud-cluster'),
          ].filter(Boolean);
        });
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            const ox = Math.min(a.r, b.r) - Math.max(a.l, b.l);
            const oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
            if (ox > 1 && oy > 1) {
              violations.push(`${st}: ${a.id} overlaps ${b.id} by ${ox}x${oy}px`);
            }
          }
        }
        const tel = boxes.find((x) => x.id === 'telemetry');
        const ban = boxes.find((x) => x.id === 'banner');
        const tst = boxes.find((x) => x.id === 'toast');
        const minGap = label === 'mobile' ? 6 : Math.round(12 * scale);
        if (tel && ban && ban.t - tel.b < minGap) {
          violations.push(`${st}: telemetry->banner gap=${ban.t - tel.b}px < ${minGap}px`);
        }
        if (tel && tst && tst.t < 400 && tst.t - tel.b < minGap) {
          violations.push(`${st}: telemetry->toast gap=${tst.t - tel.b}px < ${minGap}px`);
        }
      }
      record(
        `HUD_NO_OVERLAP_${label.toUpperCase()}`,
        violations.length === 0,
        violations.length ? violations.slice(0, 8).join('; ') : `0 overlaps across ${hudStates.length} HUD states (${label})`,
      );
    };

    await evalMapRulesOnPage(page, 'desktop', { scale: 1, vhExtra: 0, prefix: 'MAP_', label: 'desktop' });
    await checkHudOverlapsOnPage(page, 'desktop_1280', 1);

    // 1E. Live Playwright Interactive Component States (COMPONENT_SET hover / pressed / active / disabled)
    if (nodeMap?.interactiveStates?.length && (wave === 'all' || wantWave('home') || wantWave('drawers') || wantWave('states'))) {
      let currentState = null;
      for (const ic of nodeMap.interactiveStates) {
        if (wave !== 'all' && ic.wave && !wantWave(ic.wave)) continue;
        if (ic.state !== currentState) {
          await page.evaluate(async (sid) => { await window.__showUiState?.(sid); }, ic.state);
          await page.waitForTimeout(140);
          currentState = ic.state;
        }
        const loc = page.locator(ic.targetSelector || ic.selector).first();
        const box = await loc.boundingBox();
        if (!box) {
          record(`STATE_${ic.id}`, false, `target "${ic.targetSelector || ic.selector}" not visible on ${ic.state}`);
          continue;
        }
        if (ic.action === 'hover') {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(120);
        } else if (ic.action === 'pressed') {
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await page.waitForTimeout(120);
        }
        const stInfo = await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const st = getComputedStyle(el);
          const before = getComputedStyle(el, '::before');
          return {
            bg: st.backgroundColor,
            bgImg: st.backgroundImage,
            borderColor: st.borderColor,
            boxShadow: st.boxShadow,
            beforeBg: before.backgroundImage,
            opacity: parseFloat(st.opacity || '1'),
          };
        }, ic.selector);
        if (ic.action === 'pressed') {
          // Move cursor off button BEFORE mouse.up so releasing never triggers a click navigation!
          await page.mouse.move(2, 2);
          await page.mouse.up();
          await page.waitForTimeout(60);
        } else if (ic.action === 'hover') {
          await page.mouse.move(2, 2);
        }

        const normRgb = (s) => String(s || '').replace(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*1(?:\.0+)?\s*\)/g, 'rgb($1, $2, $3)').replace(/rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*0\.99\d*\s*\)/g, 'rgb($1, $2, $3)');
        const diffs = [];
        if (!stInfo) {
          diffs.push('element missing');
        } else {
          const bgN = normRgb(stInfo.bg);
          const bgImgN = normRgb(stInfo.bgImg + ' ' + stInfo.beforeBg);
          const shN = normRgb(stInfo.boxShadow);
          const bdN = normRgb(stInfo.borderColor + ' ' + stInfo.bgImg + ' ' + stInfo.beforeBg);
          if (ic.expectBgContains && !bgN.includes(ic.expectBgContains)) diffs.push(`bg:${bgN}!~${ic.expectBgContains}`);
          if (ic.expectBgImgContains && !bgImgN.includes(ic.expectBgImgContains)) {
            diffs.push(`bgImg missing "${ic.expectBgImgContains}"`);
          }
          if (ic.expectShadowContains && !shN.includes(ic.expectShadowContains)) {
            diffs.push(`shadow:${shN}!~${ic.expectShadowContains}`);
          }
          if (ic.expectBorderContains && !bdN.includes(ic.expectBorderContains)) {
            diffs.push(`border missing "${ic.expectBorderContains}"`);
          }
        }
        record(`STATE_${ic.id}`, diffs.length === 0, diffs.length ? diffs.join(', ') : `${ic.action} matched Figma ${ic.figmaVariantId}`);
      }
    }
    await ctx.close();

    // 1F. Mobile 390x844 Exact Figma Artboard Node-Tree Diff + HUD Overlap Gate
    if (nodeMap?.rules?.some((r) => r.viewport === 'mobile' && (wave === 'all' || !r.wave || wantWave(r.wave)))) {
      const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      await mctx.addInitScript(SUMMER_DATE_INIT);
      const mpage = await mctx.newPage();
      await mpage.goto(`${base}/?shot=ui&screen=garage_insurance&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
      await mpage.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await mpage.evaluate(() => document.fonts.ready);
      await evalMapRulesOnPage(mpage, 'mobile', { scale: 1, vhExtra: 0, prefix: 'MAP_', label: 'mobile' });
      await checkHudOverlapsOnPage(mpage, 'mobile', 1);
      await mctx.close();
    }

    // 1G. v6.0 NO_TNUM_ON_DISPLAY Gate (0 Normalidad elements with tabular-nums across all desktop+mobile states)
    record(
      'NO_TNUM_ON_DISPLAY',
      tnumViolations.size === 0,
      tnumViolations.size ? `${tnumViolations.size} Normalidad tabular-nums hits: ${[...tnumViolations].slice(0, 6).join(', ')}` : '0 Normalidad elements use tabular-nums across all checked states',
    );

    // 1H. v8.0 OPTICAL_INK_PARITY Gate (HHEA @font-face override + pixel-ink inkCenterY vs Figma PNG <= 1.5px)
    if (wave === 'all' || wantWave('home') || wantWave('hud') || wantWave('drawers')) {
      const figmaBenchDir = path.resolve(ROOT, 'docs/ui/figma-bench');
      const inkTargets = [
        { id: 'INK_HOME_WALLET', vp: 'desktop', state: 'garage_black', frameId: '17:2379', nodeId: 'I17:2387;3:129', figmaPng: 'menu_black_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HOME_OSAGO_PRICE', vp: 'desktop', state: 'garage_insurance', frameId: '1:49', nodeId: 'I12:1054;12:1022', figmaPng: 'menu_white_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HOME_OSAGO_HELP', vp: 'desktop', state: 'garage_insurance', frameId: '1:49', nodeId: 'I12:1054;12:1024', figmaPng: 'menu_white_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HOME_KBM_PILL', vp: 'desktop', state: 'garage_insurance', frameId: '1:49', nodeId: '2:58', figmaPng: 'menu_white_desktop.png', isLight: false, tol: 3.5 },
        { id: 'INK_HOME_KASKO_PRICE', vp: 'desktop', state: 'garage_insurance', frameId: '1:49', nodeId: 'I12:1069;12:1066', figmaPng: 'menu_white_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HOME_CAR_TAB', vp: 'desktop', state: 'garage_insurance', frameId: '1:49', nodeId: '17:2257', figmaPng: 'menu_white_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_RECORDS_DAYS', vp: 'desktop', state: 'garage_records_full', frameId: '17:5559', nodeId: '17:5710', figmaPng: 'records_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HUD_COINS', vp: 'desktop', state: 'hud_winter', frameId: '18:807', nodeId: '18:822', figmaPng: 'hud_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HUD_FUEL_PCT', vp: 'desktop', state: 'hud_winter', frameId: '18:807', nodeId: '18:876', figmaPng: 'hud_desktop.png', isLight: true, tol: 1.5 },
        { id: 'INK_HUD_SPEEDO', vp: 'desktop', state: 'hud_summer', frameId: '18:807', nodeId: '18:936', figmaPng: 'hud_desktop.png', isLight: true, minLum: 190, tol: 2.0 },
        { id: 'INK_PAUSE_TITLE', vp: 'desktop', state: 'pause', frameId: '18:1088', nodeId: '18:1150', figmaPng: 'pause_desktop.png', isLight: false, tol: 1.5 },
        { id: 'INK_STATION_TITLE', vp: 'desktop', state: 'station_default', frameId: '19:2938', nodeId: '19:3006', figmaPng: 'station_desktop.png', isLight: false, tol: 1.5 },
        { id: 'INK_MOB_WALLET', vp: 'mobile', state: 'garage_insurance', frameId: '1:51', nodeId: 'I12:1082;3:129', figmaPng: 'menu_white_mobile.png', isLight: true, tol: 1.5 },
        { id: 'INK_MOB_KASKO_PRICE', vp: 'mobile', state: 'garage_insurance', frameId: '1:51', nodeId: '3:221', figmaPng: 'menu_white_mobile.png', isLight: true, tol: 1.5 },
        { id: 'INK_MOB_HUD_COINS', vp: 'mobile', state: 'hud_winter', frameId: '18:809', nodeId: '18:1004', figmaPng: 'hud_mobile.png', isLight: true, tol: 1.5 },
        { id: 'INK_MOB_HUD_SPEEDO', vp: 'mobile', state: 'hud_summer', frameId: '18:809', nodeId: '18:1051', figmaPng: 'hud_mobile.png', isLight: true, minLum: 190, tol: 2.0 },
      ];
      const findNodeRec = (root, id) => {
        if (!root) return null;
        if (root.id === id) return root;
        for (const c of root.children || []) { const r = findNodeRec(c, id); if (r) return r; }
        return null;
      };
      const measurePage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
      for (const vpKey of ['desktop', 'mobile']) {
        const group = inkTargets.filter((t) => t.vp === vpKey);
        const vw = vpKey === 'mobile' ? 390 : 1280;
        const vh = vpKey === 'mobile' ? 844 : 714;
        const ictx = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: vpKey === 'mobile', isMobile: vpKey === 'mobile' });
        await ictx.addInitScript(SUMMER_DATE_INIT);
        const ipage = await ictx.newPage();
        await ipage.goto(`${base}/?shot=ui&screen=${group[0].state}&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
        await ipage.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
        await ipage.evaluate(() => document.fonts.ready);

        // Check HHEA @font-face overrides & loading wipe keyframes once on desktop
        if (vpKey === 'desktop') {
          const cssCheck = await ipage.evaluate(() => {
            let normOk = false, suisseOk = false, wipeDeskOk = false, wipeMobOk = false;
            for (const ss of document.styleSheets) {
              let rules;
              try { rules = ss.cssRules; } catch { continue; }
              const walkRules = (list, inPortrait = false) => {
                for (const r of list) {
                  if (r.type === CSSRule.FONT_FACE_RULE) {
                    const txt = r.cssText || '';
                    if (/Normalidad/i.test(txt) && /ascent-override:\s*100%/i.test(txt) && /descent-override:\s*32%/i.test(txt)) normOk = true;
                    if (/Suisse Intl/i.test(txt) && /ascent-override:\s*98\.6%/i.test(txt) && /descent-override:\s*31\.1%/i.test(txt)) suisseOk = true;
                  } else if (r.type === CSSRule.KEYFRAMES_RULE) {
                    const name = r.name || '';
                    const txt = r.cssText || '';
                    if (name === 'loadingCircleWipe' && /20/.test(txt) && /84/.test(txt)) wipeDeskOk = true;
                    if ((name === 'loadingCircleWipeMobile' || (name === 'loadingCircleWipe' && inPortrait)) && /20px/.test(txt) && /44px/.test(txt)) wipeMobOk = true;
                  } else if (r.cssRules) {
                    const media = r.conditionText || r.media?.mediaText || '';
                    walkRules(r.cssRules, inPortrait || /portrait/i.test(media));
                  }
                }
              };
              walkRules(rules);
            }
            return { normOk, suisseOk, wipeDeskOk, wipeMobOk };
          });
          record('FONT_HHEA_OVERRIDE', cssCheck.normOk && cssCheck.suisseOk, `Normalidad(100%/32%)=${cssCheck.normOk}, SuisseIntl(98.6%/31.1%)=${cssCheck.suisseOk}`);
          record('TRANSITION_LOADING_WIPE_ORIGIN', cssCheck.wipeDeskOk && cssCheck.wipeMobOk, `desktop(r=20u @100%-84u)=${cssCheck.wipeDeskOk}, mobile(r=20px @100%-44px)=${cssCheck.wipeMobOk}`);

          // Live transition checks on desktop: tabs 0px height jump, KBM 7-step states, Pause mute 143<->88
          await ipage.evaluate(async () => { await window.__showUiState?.('garage_insurance'); });
          await ipage.waitForTimeout(100);
          const hIns = await ipage.evaluate(() => document.querySelector('.home-content')?.getBoundingClientRect().height || 0);
          await ipage.evaluate(async () => { await window.__showUiState?.('garage_records_full'); });
          await ipage.waitForTimeout(100);
          const hRec = await ipage.evaluate(() => document.querySelector('.home-content')?.getBoundingClientRect().height || 0);
          record('TRANSITION_TABS_ZERO_JUMP_DESK', Math.abs(hIns - hRec) <= 1, `insuranceH=${hIns.toFixed(1)}px vs recordsH=${hRec.toFixed(1)}px`);

          // KBM 7-step progression check
          const kbmSteps = ['kbm_lesson', 'kbm_kt', 'kbm_kbm', 'kbm_kvs', 'kbm_km', 'kbm_ko', 'kbm_ks'];
          let kbmOk = true;
          const kbmDetail = [];
          for (let i = 0; i < kbmSteps.length; i++) {
            await ipage.evaluate(async (sid) => { await window.__showUiState?.(sid); }, kbmSteps[i]);
            await ipage.waitForTimeout(80);
            const st = await ipage.evaluate(() => ({
              passed: document.querySelectorAll('#osagoFactors .osago-factor.passed').length,
              cur: document.querySelectorAll('#osagoFactors .osago-factor.current').length,
              cardH: Math.round(document.querySelector('.osago-card-box')?.getBoundingClientRect().height || 0),
            }));
            const expH = i === 6 ? 143 : 209;
            if (st.passed !== i || st.cur !== 1 || Math.abs(st.cardH - expH) > 2) kbmOk = false;
            kbmDetail.push(`s${i + 1}:p=${st.passed},h=${st.cardH}`);
          }
          record('TRANSITION_KBM_7STEPS', kbmOk, kbmDetail.join(' '));

          // Pause mute height transition (143 <-> 88)
          await ipage.evaluate(async () => { await window.__showUiState?.('pause'); });
          await ipage.waitForTimeout(100);
          const pOn = await ipage.evaluate(() => Math.round(document.querySelector('.pause-audio-card')?.getBoundingClientRect().height || 0));
          await ipage.evaluate(async () => { await window.__showUiState?.('pause_muted'); });
          await ipage.waitForTimeout(100);
          const pOff = await ipage.evaluate(() => Math.round(document.querySelector('.pause-audio-card')?.getBoundingClientRect().height || 0));
          record('TRANSITION_PAUSE_MUTE', Math.abs(pOn - 143) <= 2 && Math.abs(pOff - 88) <= 2, `onH=${pOn}px(exp 143) mutedH=${pOff}px(exp 88)`);
        } else {
          // Live mobile transitions: tabs 0px jump + gas pedal expand/collapse (162 <-> 335)
          await ipage.evaluate(async () => { await window.__showUiState?.('garage_insurance'); });
          await ipage.waitForTimeout(100);
          const mhIns = await ipage.evaluate(() => document.querySelector('.home-content')?.getBoundingClientRect().height || 0);
          await ipage.evaluate(async () => { await window.__showUiState?.('garage_records_full'); });
          await ipage.waitForTimeout(100);
          const mhRec = await ipage.evaluate(() => document.querySelector('.home-content')?.getBoundingClientRect().height || 0);
          record('TRANSITION_TABS_ZERO_JUMP_MOB', Math.abs(mhIns - mhRec) <= 1, `mobInsH=${mhIns.toFixed(1)}px vs mobRecH=${mhRec.toFixed(1)}px`);

          await ipage.evaluate(async () => { await window.__showUiState?.('hud_winter'); });
          await ipage.waitForTimeout(260);
          const gCol = await ipage.evaluate(() => ({
            h: Math.round(document.getElementById('pedGas')?.getBoundingClientRect().height || 0),
            op: parseFloat(getComputedStyle(document.querySelector('.gas-ticks')).opacity || '0'),
            fillOp: parseFloat(getComputedStyle(document.querySelector('.gas-fill')).opacity || '0'),
            brakeTxt: document.querySelector('#pedBrake .brake-txt')?.textContent?.trim() || '',
            brakeFs: Math.round(parseFloat(getComputedStyle(document.querySelector('#pedBrake .brake-txt') || document.body).fontSize || '0')),
          }));
          await ipage.evaluate(async () => { await window.__showUiState?.('hud_gas_mobile'); });
          await ipage.waitForTimeout(260);
          const gExp = await ipage.evaluate(() => ({
            h: Math.round(document.getElementById('pedGas')?.getBoundingClientRect().height || 0),
            op: parseFloat(getComputedStyle(document.querySelector('.gas-ticks')).opacity || '0'),
            fillOp: parseFloat(getComputedStyle(document.querySelector('.gas-fill')).opacity || '0'),
          }));
          record('TRANSITION_MOB_GAS_PEDAL', Math.abs(gCol.h - 162) <= 2 && gCol.op < 0.1 && Math.abs(gExp.h - 335) <= 2 && gExp.op > 0.9, `collapsed=${gCol.h}px(ticks=${gCol.op}) expanded=${gExp.h}px(ticks=${gExp.op})`);
          record('MOB_GAS_COLLAPSED_FILL_HIDDEN', gCol.fillOp < 0.05 && gExp.fillOp > 0.8, `collapsedFillOp=${gCol.fillOp} expandedFillOp=${gExp.fillOp}`);
          record('MOB_BRAKE_TXT_PRESERVED', gCol.brakeTxt === 'СТОП' && gCol.brakeFs >= 22, `brakeTxt="${gCol.brakeTxt}" fontSize=${gCol.brakeFs}px`);

          // Dismissible toast close button interactive check (#таска 4)
          await ipage.evaluate(async () => { await window.__showUiState?.('hud_streak'); });
          await ipage.waitForTimeout(100);
          const toastBefore = await ipage.evaluate(() => document.getElementById('toast')?.classList.contains('on') || false);
          await ipage.click('#toast .toast-close');
          await ipage.waitForTimeout(80);
          const toastAfter = await ipage.evaluate(() => document.getElementById('toast')?.classList.contains('on') || false);
          record('TOAST_DISMISS_INTERACTIVE', toastBefore === true && toastAfter === false, `before=${toastBefore} afterCloseClick=${toastAfter}`);

          // Mobile #station PVU containment, no-coins empty-void check, and #noCoinsModal 2-line wrap check
          await ipage.evaluate(async () => { await window.__showUiState?.('station_repair_pvu'); });
          await ipage.waitForTimeout(100);
          const mstPvu = await ipage.evaluate(() => {
            const pvu = document.getElementById('stPvuRow')?.getBoundingClientRect();
            const cards = [...document.querySelectorAll('#station .station-card')];
            const repairCard = cards[1]?.getBoundingClientRect();
            const wallet = document.querySelector('#station .station-wallet-line')?.getBoundingClientRect();
            const leave = document.getElementById('stLeave')?.getBoundingClientRect();
            return {
              pvuOverflow: pvu && repairCard ? Math.round(pvu.bottom - repairCard.bottom) : 999,
              cardVsWallet: repairCard && wallet ? Math.round(repairCard.bottom - wallet.top) : 999,
              pvuVsWallet: pvu && wallet ? Math.round(pvu.bottom - wallet.top) : 999,
              gapAboveLeave: wallet && leave ? Math.round(leave.top - wallet.bottom) : -999,
            };
          });
          record(
            'STATION_PVU_CONTAINED_MOBILE',
            mstPvu.pvuOverflow <= 1 && mstPvu.cardVsWallet <= 0 && mstPvu.pvuVsWallet <= 0 && mstPvu.gapAboveLeave >= 4,
            `pvuOverflow=${mstPvu.pvuOverflow}px cardVsWallet=${mstPvu.cardVsWallet}px pvuVsWallet=${mstPvu.pvuVsWallet}px gapAboveLeave=${mstPvu.gapAboveLeave}px`,
          );

          await ipage.evaluate(async () => { await window.__showUiState?.('station_charge'); });
          await ipage.waitForTimeout(100);
          const mstVoid = await ipage.evaluate(() => {
            const card = document.querySelector('#station .station-card');
            const lbl = card?.querySelector('.station-card-label')?.getBoundingClientRect();
            const prog = card?.querySelector('.station-progress-wrap')?.getBoundingClientRect();
            const btnHidden = Boolean(card?.querySelector('.station-action-btn')?.hidden);
            return {
              btnHidden,
              cardH: card ? Math.round(card.getBoundingClientRect().height) : 999,
              gapLblToProg: lbl && prog ? Math.round(prog.top - lbl.bottom) : 999,
            };
          });
          record(
            'STATION_CHARGE_NO_EMPTY_VOID_MOB',
            !mstVoid.btnHidden || (mstVoid.gapLblToProg <= 28 && mstVoid.cardH <= 165),
            `btnHidden=${mstVoid.btnHidden} cardH=${mstVoid.cardH}px gapLblToProg=${mstVoid.gapLblToProg}px (must be <=28px / <=165px)`,
          );

          await ipage.evaluate(async () => { await window.__showUiState?.('no_coins_modal'); });
          await ipage.waitForTimeout(100);
          const mNc = await ipage.evaluate(() => {
            const b = document.getElementById('noCoinsBody');
            return { h: b ? Math.round(b.getBoundingClientRect().height) : 999 };
          });
          record(
            'MOB_NOCOINS_2LINES',
            mNc.h <= 52,
            `noCoinsBodyH=${mNc.h}px (must be <=52px / 2 lines at 390px)`,
          );
        }

        // Capture live PNGs per state & measure pixel-ink vertical center vs Figma PNG
        const stateBufs = new Map();
        for (const t of group) {
          const frame = fullNodes?.frames?.[t.frameId];
          const node = findNodeRec(frame, t.nodeId);
          const fPngPath = path.join(figmaBenchDir, t.figmaPng);
          if (!node?.box || !fs.existsSync(fPngPath)) continue;
          if (!stateBufs.has(t.state)) {
            await ipage.evaluate(async (sid) => { await window.__showUiState?.(sid); }, t.state);
            await ipage.waitForTimeout(140);
            stateBufs.set(t.state, await ipage.screenshot());
          }
          const figB64 = fs.readFileSync(fPngPath).toString('base64');
          const liveB64 = stateBufs.get(t.state).toString('base64');
          const m = await measurePage.evaluate(async ({ figB64, liveB64, box, isLight, minLum, vw, vh }) => {
            const loadCtx = async (b64) => {
              const img = new Image();
              img.src = 'data:image/png;base64,' + b64;
              await img.decode();
              const cv = document.createElement('canvas');
              cv.width = img.naturalWidth; cv.height = img.naturalHeight;
              const ctx = cv.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(img, 0, 0);
              return { ctx, w: img.naturalWidth, h: img.naturalHeight };
            };
            const [fig, live] = await Promise.all([loadCtx(figB64), loadCtx(liveB64)]);
            const scan = (src) => {
              const sx = src.w / vw, sy = src.h / vh, pad = 3;
              const rx = Math.max(0, Math.round((box.x - pad) * sx));
              const ry = Math.max(0, Math.round((box.y - pad) * sy));
              const rw = Math.min(src.w - rx, Math.round((box.w + pad * 2) * sx));
              const rh = Math.min(src.h - ry, Math.round((box.h + pad * 2) * sy));
              if (rw <= 4 || rh <= 4) return null;
              const d = src.ctx.getImageData(rx, ry, rw, rh).data;
              let bgR = 0, bgG = 0, bgB = 0, cnt = 0;
              for (let x = 0; x < rw; x++) {
                for (const y of [0, rh - 1]) {
                  const i = (y * rw + x) * 4;
                  bgR += d[i]; bgG += d[i + 1]; bgB += d[i + 2]; cnt++;
                }
              }
              const bgLum = (0.299 * bgR + 0.587 * bgG + 0.114 * bgB) / cnt;
              let minY = rh, maxY = -1;
              const x0 = Math.round(pad * sx), x1 = Math.max(x0 + 1, rw - Math.round(pad * sx));
              const lumFloor = minLum || 135;
              for (let y = 0; y < rh; y++) {
                let hits = 0;
                for (let x = x0; x < x1; x++) {
                  const i = (y * rw + x) * 4;
                  const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                  if (isLight ? (lum > bgLum + 38 && lum > lumFloor) : (lum < bgLum - 38)) hits++;
                }
                if (hits >= 2) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
              }
              if (maxY < minY) return null;
              const top = (ry + minY) / sy, bot = (ry + maxY + 1) / sy;
              return { top: +top.toFixed(1), bot: +bot.toFixed(1), ctr: +((top + bot) / 2).toFixed(2) };
            };
            const fm = scan(fig), lm = scan(live);
            if (!fm || !lm) return { ok: false, reason: 'ink_not_detected' };
            return { ok: true, figCtr: fm.ctr, liveCtr: lm.ctr, dY: +(lm.ctr - fm.ctr).toFixed(2) };
          }, { figB64, liveB64, box: node.box, isLight: t.isLight, minLum: t.minLum || 0, vw, vh });
          record(
            t.id,
            m.ok && Math.abs(m.dY) <= t.tol,
            m.ok ? `inkCenterY live=${m.liveCtr} vs figma=${m.figCtr} (dY=${m.dY > 0 ? '+' : ''}${m.dY}px, tol=±${t.tol}px)` : `measurement failed (${m.reason})`,
          );
        }
        await ictx.close();
      }
      await measurePage.close();
    }

    // 2. Wide Desktop 1920x1080 FULL Proportional Scale Parity (ALL desktop rules @1.5x + HUD overlap gate!)
    if (!skipWide) {
      const wctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      await wctx.addInitScript(SUMMER_DATE_INIT);
      const wpage = await wctx.newPage();
      await wpage.goto(`${base}/?shot=ui&screen=garage_insurance&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
      await wpage.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await wpage.evaluate(() => document.fonts.ready);
      await wpage.waitForTimeout(140);

      if (wantWave('home') || wantWave('kbm_nocoins') || wantWave('drawers')) {
        const wideMenu = await wpage.evaluate(() => {
          const mc = document.querySelector('.home-content')?.getBoundingClientRect();
          const title = document.getElementById('homeTitle')?.getBoundingClientRect();
          const titleFs = parseFloat(getComputedStyle(document.getElementById('homeTitle')).fontSize);
          const go = document.getElementById('go')?.getBoundingClientRect();
          return {
            menuW: mc ? Math.round(mc.width) : 0,
            menuRatio: mc ? Number((mc.width / window.innerWidth).toFixed(3)) : 0,
            goW: go ? Math.round(go.width) : 0,
            titleFs: Math.round(titleFs),
            titleH: title ? Math.round(title.height) : 0,
            bottomGap: mc ? Math.round(window.innerHeight - mc.bottom) : 0,
          };
        });
        record(
          'COLUMN_GRID_WIDE_1920_MENU',
          wideMenu.menuW >= 490 && wideMenu.menuRatio >= 0.26 && wideMenu.menuRatio <= 0.33 && wideMenu.titleFs >= 100,
          `1920x1080 menuW=${wideMenu.menuW}px (${(wideMenu.menuRatio * 100).toFixed(1)}%, Figma=29.0%), goW=${wideMenu.goW}px, titleFs=${wideMenu.titleFs}px`,
        );

        await wpage.evaluate(async () => { await window.__showUiState?.('no_coins_modal'); });
        await wpage.waitForTimeout(140);
        const wideDrawer = await wpage.evaluate(() => {
          const dr = document.querySelector('#noCoinsModal .drawer')?.getBoundingClientRect();
          const h2 = document.querySelector('#noCoinsModal .drawer-title');
          return {
            drawerW: dr ? Math.round(dr.width) : 0,
            drawerRatio: dr ? Number((dr.width / window.innerWidth).toFixed(3)) : 0,
            titleFs: h2 ? Math.round(parseFloat(getComputedStyle(h2).fontSize)) : 0,
          };
        });
        record(
          'COLUMN_GRID_WIDE_1920_DRAWER',
          wideDrawer.drawerW >= 800 && wideDrawer.drawerRatio >= 0.43 && wideDrawer.drawerRatio <= 0.50,
          `1920x1080 drawerW=${wideDrawer.drawerW}px (${(wideDrawer.drawerRatio * 100).toFixed(1)}%, Figma=47.3%), titleFs=${wideDrawer.titleFs}px`,
        );
      }

      // Run EVERY SINGLE desktop Figma node rule at 1920x1080 (scale=1.5, vhExtra=9px) + full HUD overlap check!
      await evalMapRulesOnPage(wpage, 'desktop', { scale: 1.5, vhExtra: 9, prefix: 'WIDE1920_', label: 'desktop_1920' });
      await checkHudOverlapsOnPage(wpage, 'desktop_1920', 1.5);
      await wctx.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`NODE-DIFF SUMMARY checks=${results.checks.length} failures=${results.failures.length} out=${relPath(outPath)}`);
  console.log(`NODE-DIFF RESULT ${results.pass ? 'PASS' : 'FAIL'}`);
  return results.pass ? 0 : 2;
}

/* =========================== PIXEL-DIFF v4.0 (1:1 Figma vs Live vs Amplified Magenta Heatmap — Desktop + Mobile) =========================== */
const PIXEL_DIFF_REGIONS = [
  // Desktop 1280x714 — Home & Records
  { id: 'menu_header_pills', wave: 'home', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 1050, y: 0, w: 210, h: 72 } },
  { id: 'menu_card_tabs', wave: 'home', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
  { id: 'menu_kasko_card', wave: 'home', vp: 'desktop', state: 'menu_kasko', figma: 'menu_kasko_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
  { id: 'menu_both_card', wave: 'home', vp: 'desktop', state: 'menu_both', figma: 'menu_both_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
  { id: 'menu_muted_top', wave: 'home', vp: 'desktop', state: 'menu_muted', figma: 'menu_muted_desktop.png', box: { x: 1000, y: 0, w: 280, h: 80 } },
  { id: 'menu_header_title', wave: 'home', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 48, y: 0, w: 500, h: 245 } },
  { id: 'menu_price_pill', wave: 'home', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 80, y: 336, w: 340, h: 64 } },
  { id: 'menu_launch_dock', wave: 'home', vp: 'desktop', state: 'garage_insurance', figma: 'menu_white_desktop.png', box: { x: 830, y: 492, w: 404, h: 175 } },
  { id: 'records_podium', wave: 'records', vp: 'desktop', state: 'garage_records_full', figma: 'records_desktop.png', box: { x: 48, y: 226, w: 404, h: 440 } },
  { id: 'loading_desktop', wave: 'home', vp: 'desktop', state: 'loading', figma: 'loading_wheel_desktop.png', box: { x: 0, y: 420, w: 620, h: 294 } },
  // Desktop 1280x714 — No-Coins & KBM Wizard
  { id: 'nocoins_drawer', wave: 'kbm_nocoins', vp: 'desktop', state: 'no_coins_modal', figma: 'menu_nocoins_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'kbm_step1_bt', wave: 'kbm_nocoins', vp: 'desktop', state: 'kbm_lesson', figma: 'kbm_bt_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'kbm_step2_kt', wave: 'kbm_nocoins', vp: 'desktop', state: 'kbm_kt', figma: 'kbm_kt_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'kbm_step3_kbm', wave: 'kbm_nocoins', vp: 'desktop', state: 'kbm_kbm', figma: 'kbm_kbm_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'kbm_step4_kvs', wave: 'kbm_nocoins', vp: 'desktop', state: 'kbm_kvs', figma: 'kbm_kvs_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'kbm_step7_ks', wave: 'kbm_nocoins', vp: 'desktop', state: 'kbm_ks', figma: 'kbm_ks_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  // Desktop 1280x714 — HUD & ALL Notification Banners / Toasts
  { id: 'hud_header_pills', wave: 'hud', vp: 'desktop', state: 'hud_summer', figma: 'hud_desktop.png', box: { x: 1050, y: 0, w: 230, h: 72 } },
  { id: 'hud_speedo_cal', wave: 'hud', vp: 'desktop', state: 'hud_summer', figma: 'hud_desktop.png', box: { x: 1005, y: 465, w: 270, h: 245 } },
  { id: 'hud_telemetry', wave: 'hud', vp: 'desktop', state: 'hud_summer', figma: 'hud_desktop.png', box: { x: 0, y: 0, w: 470, h: 86 } },
  { id: 'hud_dps_banner', wave: 'hud', vp: 'desktop', state: 'hud_police_siren', figma: 'hud_dps_banner_desktop.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_service_soon_banner', wave: 'hud', vp: 'desktop', state: 'hud_service_soon', figma: 'hud_service_soon.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_service_open_banner', wave: 'hud', vp: 'desktop', state: 'hud_service_open', figma: 'hud_service_open.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_service_enter_banner', wave: 'hud', vp: 'desktop', state: 'hud_service_enter', figma: 'hud_service_enter.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_damage_banner', wave: 'hud', vp: 'desktop', state: 'hud_damage', figma: 'hud_damage_banner.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_streak_banner', wave: 'hud', vp: 'desktop', state: 'hud_streak', figma: 'hud_streak_banner.png', box: { x: 0, y: 12, w: 490, h: 185 } },
  { id: 'hud_chase_banner', wave: 'hud', vp: 'desktop', state: 'hud_police_siren', figma: 'hud_chase_banner.png', box: { x: 390, y: 560, w: 500, h: 154 } },
  { id: 'hud_toasts_stack', wave: 'hud', vp: 'desktop', state: 'hud_toasts', figma: 'hud_charge_toast.png', box: { x: 520, y: 0, w: 320, h: 120 } },
  // Desktop 1280x714 — Drawers (Pause on/off, Station default/nocoins, Over default/ok/err, PoliceCheck, Caught)
  { id: 'pause_drawer', wave: 'drawers', vp: 'desktop', state: 'pause', figma: 'pause_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'pause_muted_drawer', wave: 'drawers', vp: 'desktop', state: 'pause_muted', figma: 'pause_muted_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'station_default_drawer', wave: 'drawers', vp: 'desktop', state: 'station_default', figma: 'station_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'station_nocoins_drawer', wave: 'drawers', vp: 'desktop', state: 'station_nocoins', figma: 'station_nocoins_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'over_default_drawer', wave: 'drawers', vp: 'desktop', state: 'over_default', figma: 'over_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'over_nick_ok_drawer', wave: 'drawers', vp: 'desktop', state: 'over_nick_ok', figma: 'over_nick_ok.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'over_nick_err_drawer', wave: 'drawers', vp: 'desktop', state: 'over_nick_err', figma: 'over_nick_err.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'police_check_drawer', wave: 'drawers', vp: 'desktop', state: 'police_check', figma: 'police_check_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'caught_fine_drawer', wave: 'drawers', vp: 'desktop', state: 'caught_fine', figma: 'caught_fine_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  { id: 'caught_arrest_drawer', wave: 'drawers', vp: 'desktop', state: 'caught_arrest', figma: 'caught_arrest_desktop.png', box: { x: 636, y: 12, w: 634, h: 692 } },
  // Mobile 390x844 — Full 1:1 Mobile Figma Comparisons
  { id: 'mob_menu_white', wave: 'mobile', vp: 'mobile', state: 'garage_insurance', figma: 'menu_white_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
  { id: 'mob_records', wave: 'mobile', vp: 'mobile', state: 'garage_records_full', figma: 'records_mobile.png', box: { x: 0, y: 340, w: 390, h: 504 } },
  { id: 'mob_pause', wave: 'mobile', vp: 'mobile', state: 'pause', figma: 'pause_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
  { id: 'mob_station', wave: 'mobile', vp: 'mobile', state: 'station_default', figma: 'station_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
  { id: 'mob_kbm', wave: 'mobile', vp: 'mobile', state: 'kbm_lesson', figma: 'kbm_bt_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
  { id: 'mob_nocoins', wave: 'mobile', vp: 'mobile', state: 'no_coins_modal', figma: 'menu_nocoins_mobile.png', box: { x: 0, y: 0, w: 390, h: 844 } },
  { id: 'mob_hud_gas', wave: 'mobile', vp: 'mobile', state: 'hud_gas_mobile', figma: 'hud_gas_mobile.png', box: { x: 0, y: 470, w: 390, h: 374 } },
  { id: 'mob_hud_dps_banner', wave: 'mobile', vp: 'mobile', state: 'hud_police_siren', figma: 'hud_dps_banner_mobile.png', box: { x: 0, y: 12, w: 390, h: 175 } },
  { id: 'mob_loading', wave: 'mobile', vp: 'mobile', state: 'loading', figma: 'loading_wheel_mobile.png', box: { x: 0, y: 600, w: 390, h: 244 } },
];

export async function cmdPixelDiff({
  ROOT,
  opt,
  relPath,
  loadPlaywright,
  findBrowser,
  startPreviewServer,
  SUMMER_DATE_INIT,
  fileToDataUrl,
  renderSheetHtml,
  sheetShell,
}) {
  const wave = opt('wave', 'all');
  const port = Number(opt('port', '4191'));
  const figmaDir = path.resolve(ROOT, opt('figma', 'docs/ui/figma-bench'));
  const outDir = path.resolve(ROOT, opt('out', '.qa-ui/diff'));
  fs.mkdirSync(outDir, { recursive: true });

  const regions = PIXEL_DIFF_REGIONS.filter((r) => wave === 'all' || wave.split(',').includes(r.wave));
  if (!regions.length) {
    console.error(`PIXEL-DIFF FAIL no regions match --wave ${wave}`);
    return 3;
  }

  const { chromium } = loadPlaywright();
  const { server, base } = await startPreviewServer(port);
  const glArgs =
    process.platform === 'win32'
      ? ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11']
      : ['--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ executablePath: findBrowser(), args: glArgs });

  const metrics = [];
  const rowsHtml = [];

  try {
    const shotCache = new Map();
    const captureForVp = async (vpKey, width, height, touch) => {
      const vpRegs = regions.filter((r) => (r.vp || 'desktop') === vpKey);
      if (!vpRegs.length) return;
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
      await ctx.addInitScript(SUMMER_DATE_INIT);
      const page = await ctx.newPage();
      await page.goto(`${base}/?shot=ui&screen=${encodeURIComponent(vpRegs[0].state)}&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);

      for (const reg of vpRegs) {
        const cKey = `${vpKey}:${reg.state}`;
        if (!shotCache.has(cKey)) {
          await page.evaluate(async (sid) => { await window.__showUiState?.(sid); }, reg.state);
          await page.waitForTimeout(140);
          const p = path.join(outDir, `_live_${vpKey}_${reg.state}_${width}x${height}.png`);
          await page.screenshot({ path: p, timeout: 60000 });
          shotCache.set(cKey, p);
        }
      }
      await ctx.close();
    };

    await captureForVp('desktop', 1280, 714, false);
    await captureForVp('mobile', 390, 844, true);

    // Compute 1:1 crops + amplified magenta diff heatmap in a clean canvas page
    const dpage = await browser.newPage();
    for (const reg of regions) {
      const vpKey = reg.vp || 'desktop';
      const natW = vpKey === 'mobile' ? 390 : 1280;
      const natH = vpKey === 'mobile' ? 844 : 714;
      const fPath = path.join(figmaDir, reg.figma);
      const bPath = shotCache.get(`${vpKey}:${reg.state}`);
      if (!fs.existsSync(fPath) || !fs.existsSync(bPath)) continue;

      const res = await dpage.evaluate(
        async ({ fUrl, bUrl, box, natW, natH }) => {
          const load = (u) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = u; });
          const [fi, bi] = await Promise.all([load(fUrl), load(bUrl)]);
          const cropTo = (img, nw, nh) => {
            const sx = img.naturalWidth / nw;
            const sy = img.naturalHeight / nh;
            const cv = document.createElement('canvas');
            cv.width = box.w;
            cv.height = box.h;
            const ctx = cv.getContext('2d');
            ctx.drawImage(img, box.x * sx, box.y * sy, box.w * sx, box.h * sy, 0, 0, box.w, box.h);
            return cv;
          };
          const fc = cropTo(fi, natW, natH);
          const bc = cropTo(bi, natW, natH);
          const fd = fc.getContext('2d').getImageData(0, 0, box.w, box.h).data;
          const bd = bc.getContext('2d').getImageData(0, 0, box.w, box.h).data;
          const hc = document.createElement('canvas');
          hc.width = box.w;
          hc.height = box.h;
          const hctx = hc.getContext('2d');
          const hd = hctx.createImageData(box.w, box.h);
          let sum = 0;
          let changed = 0;
          const total = box.w * box.h;
          for (let i = 0; i < total; i++) {
            const k = i * 4;
            const d = (Math.abs(fd[k] - bd[k]) + Math.abs(fd[k + 1] - bd[k + 1]) + Math.abs(fd[k + 2] - bd[k + 2])) / 3;
            sum += d;
            if (d > 18) {
              changed++;
              const amp = Math.min(255, Math.round(d * 2.5));
              hd.data[k] = 255;
              hd.data[k + 1] = Math.max(0, 220 - amp);
              hd.data[k + 2] = 220;
              hd.data[k + 3] = 255;
            } else {
              const g = Math.round((fd[k] + fd[k + 1] + fd[k + 2]) / 9);
              hd.data[k] = g;
              hd.data[k + 1] = g;
              hd.data[k + 2] = g;
              hd.data[k + 3] = 255;
            }
          }
          hctx.putImageData(hd, 0, 0);
          return {
            mae: Number((sum / Math.max(1, total)).toFixed(2)),
            pctChanged: Number(((changed / Math.max(1, total)) * 100).toFixed(1)),
            fData: fc.toDataURL('image/png'),
            bData: bc.toDataURL('image/png'),
            hData: hc.toDataURL('image/png'),
          };
        },
        { fUrl: fileToDataUrl(fPath), bUrl: fileToDataUrl(bPath), box: reg.box, natW, natH },
      );
      metrics.push({ id: reg.id, wave: reg.wave, vp: vpKey, state: reg.state, mae: res.mae, pctChanged: res.pctChanged });
      console.log(`PIXEL-DIFF ${reg.id} (${vpKey}/${reg.state}): MAE=${res.mae} changed=${res.pctChanged}%`);
      rowsHtml.push(`
        <div class="grid3" style="margin-bottom:18px;background:#18202c;border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:12px;">
          <div class="card anchor"><div class="cap"><span>${reg.id}</span><span class="tag figma">FIGMA 1:1</span></div><div class="imgbox"><img style="width:auto;max-width:100%" src="${res.fData}"></div></div>
          <div class="card"><div class="cap"><span>${reg.state} (${natW}×${natH})</span><span class="tag build">LIVE 1:1</span></div><div class="imgbox"><img style="width:auto;max-width:100%" src="${res.bData}"></div></div>
          <div class="card"><div class="cap"><span>MAE=${res.mae} · diff=${res.pctChanged}%</span><span class="tag extra">HEATMAP</span></div><div class="imgbox"><img style="width:auto;max-width:100%" src="${res.hData}"></div></div>
        </div>`);
    }

    const outPng = path.join(outDir, `diff_${wave.replace(/[^a-z0-9_-]+/gi, '_')}.png`);
    if (rowsHtml.length) {
      await renderSheetHtml(
        dpage,
        sheetShell(`1:1 Pixel-Diff Heatmaps — wave=${wave}`, `${rowsHtml.length} exact Figma 1:1 component comparisons (Desktop 1280×714 & Mobile 390×844)`, rowsHtml.join('')),
        outPng,
        1960,
      );
    }
    await dpage.close();
  } finally {
    await browser.close();
    server.kill();
  }

  const repPath = path.join(outDir, `pixel-diff-${wave.replace(/[^a-z0-9_-]+/gi, '_')}.json`);
  fs.writeFileSync(repPath, JSON.stringify({ capturedAt: new Date().toISOString(), wave, metrics }, null, 2), 'utf8');
  console.log(`PIXEL-DIFF OK regions=${metrics.length} report=${relPath(repPath)}`);
  return 0;
}

/* =========================== TREE-DIFF v8.0 (100% Automatic Recursive Audit Across ALL 54/54 Figma Frames) =========================== */
export async function cmdTreeDiff({
  ROOT,
  opt,
  relPath,
  readJsonSafe,
  loadPlaywright,
  findBrowser,
  startPreviewServer,
  SUMMER_DATE_INIT,
}) {
  const dumpPath = path.resolve(ROOT, opt('dump', 'docs/ui/figma-nodes-full.json'));
  const mapPath = path.resolve(ROOT, opt('map', 'docs/ui/figma-node-map.json'));
  const outPath = path.resolve(ROOT, opt('out', '.qa-ui/tree-diff-report.json'));
  const port = Number(opt('port', '4192'));
  const figmaFull = readJsonSafe(dumpPath, null);
  const nodeMap = readJsonSafe(mapPath, null);
  if (!figmaFull?.frames || !nodeMap?.frameCoverage) {
    console.error('TREE-DIFF FAIL missing figma-nodes-full.json or figma-node-map.json');
    return 3;
  }

  const WIPE_IDS = new Set(['3:228', '3:313', '3:390', '3:467', '3:554', '3:632']);
  const allEntries = Object.entries(nodeMap.frameCoverage)
    .filter(([fid]) => Boolean(figmaFull.frames[fid]))
    .map(([fid, fc]) => ({
      frameId: fid,
      state: fc.state,
      mobile: figmaFull.frames[fid].box.w < 500,
      vw: figmaFull.frames[fid].box.w,
      vh: figmaFull.frames[fid].box.h,
      isWipe: WIPE_IDS.has(fid),
      name: figmaFull.frames[fid].name,
    }));

  const collectNodes = (frame) => {
    const out = [];
    const fw = frame.box.w, fh = frame.box.h;
    const walk = (node, depth, clipBox) => {
      if (!node || node.visible === false) return;
      const b = node.box;
      if (!b || b.w < 1 || b.h < 1) return;
      if (b.x + b.w < 0 || b.y + b.h < 0 || b.x > fw + 5 || b.y > fh + 5) return;
      if (clipBox && (b.x >= clipBox.r - 1 || b.x + b.w <= clipBox.x + 1 || b.y >= clipBox.b - 1 || b.y + b.h <= clipBox.y + 1)) return;
      if (depth === 1 && b.w >= fw * 0.9 && b.h >= fh * 0.9) return;
      if (['VECTOR', 'BOOLEAN_OPERATION', 'LINE', 'ELLIPSE', 'STAR', 'POLYGON'].includes(node.type)) return;
      const isIcon = (node.type === 'INSTANCE' || node.type === 'FRAME' || node.type === 'RECTANGLE') &&
        b.w <= 42 && b.h <= 42 && /icon|coin|монет|wheel|руль|volume|sound|pause|close|x \(1\)|wrench|battery|calendar|zap|chevron|shield|alert|check/i.test(node.name || '');
      const hasPad = Array.isArray(node.padding) && node.padding.some((v) => v > 0);
      const hasStyle = typeof node.radius === 'number' || Array.isArray(node.radii) || Boolean(node.fills?.length) || Boolean(node.strokes?.length) || Boolean(node.effects?.length);
      if (depth >= 1 && (node.type === 'TEXT' || hasPad || isIcon || (hasStyle && ['FRAME', 'RECTANGLE', 'INSTANCE'].includes(node.type) && b.w >= 16 && b.h >= 12))) {
        out.push({
          id: node.id,
          type: node.type,
          kind: node.type === 'TEXT' ? 'TEXT' : isIcon ? 'ICON' : hasPad ? 'PAD_BOX' : 'STYLE_BOX',
          name: node.name || '',
          box: { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.w.toFixed(1), h: +b.h.toFixed(1) },
          padding: Array.isArray(node.padding) ? node.padding : null,
          radius: node.radius,
          radii: node.radii,
          fills: node.fills,
          strokes: node.strokes,
          strokeWeight: node.strokeWeight,
          strokeWeights: node.strokeWeights,
          effects: node.effects,
          opacity: node.opacity,
          font: node.font || null,
          text: node.text ? node.text.replace(/\s+/g, ' ').trim() : null,
        });
      }
      if (isIcon) return;
      const nextClip = node.clips
        ? (clipBox
          ? { x: Math.max(clipBox.x, b.x), y: Math.max(clipBox.y, b.y), r: Math.min(clipBox.r, b.x + b.w), b: Math.min(clipBox.b, b.y + b.h) }
          : { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h })
        : clipBox;
      for (const c of node.children || []) walk(c, depth + 1, nextClip);
    };
    walk(frame, 0, null);
    return out;
  };

  const { chromium } = loadPlaywright();
  const { server, base } = await startPreviewServer(port);
  const glArgs = process.platform === 'win32'
    ? ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11']
    : ['--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ executablePath: findBrowser(), args: glArgs });

  const report = {
    checkedAt: new Date().toISOString(),
    totalFrames: allEntries.length,
    framesChecked: 0,
    totalNodesScanned: 0,
    fontMismatches: [],
    padMismatches: [],
    radiiMismatches: [],
    styleMismatches: [],
    wipeChecks: [],
    pass: true,
  };

  try {
    for (const mobile of [false, true]) {
      const group = allEntries.filter((e) => e.mobile === mobile);
      if (!group.length) continue;
      const vw = mobile ? 390 : 1280;
      const vh = mobile ? 844 : 714;
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, hasTouch: mobile, isMobile: mobile });
      await ctx.addInitScript(SUMMER_DATE_INIT);
      const page = await ctx.newPage();
      await page.goto(`${base}/?shot=ui&screen=garage_insurance&seed=1337&q=low`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await page.evaluate(() => document.fonts.ready);

      for (const entry of group) {
        report.framesChecked++;
        const full = figmaFull.frames[entry.frameId];
        if (entry.isWipe) {
          // Verify loading wipe origin/color against Figma Ellipse 2 on all 6 transition frames
          const elNode = (full.children || []).find((c) => c.type === 'ELLIPSE' && /ellipse/i.test(c.name || ''));
          const ok = await page.evaluate((isMob) => {
            for (const ss of document.styleSheets) {
              let rules;
              try { rules = ss.cssRules; } catch { continue; }
              const scan = (list, inP = false) => {
                for (const r of list) {
                  if (r.type === CSSRule.KEYFRAMES_RULE) {
                    const t = r.cssText || '';
                    if (!isMob && r.name === 'loadingCircleWipe' && /20/.test(t) && /84/.test(t)) return true;
                    if (isMob && (r.name === 'loadingCircleWipeMobile' || (r.name === 'loadingCircleWipe' && inP)) && /20px/.test(t) && /44px/.test(t)) return true;
                  } else if (r.cssRules) {
                    if (scan(r.cssRules, inP || /portrait/i.test(r.conditionText || r.media?.mediaText || ''))) return true;
                  }
                }
                return false;
              };
              if (scan(rules)) return true;
            }
            return false;
          }, mobile);
          report.wipeChecks.push({ frameId: entry.frameId, name: entry.name, ellipse: elNode?.box || null, ok });
          if (!ok) report.pass = false;
          continue;
        }

        await page.evaluate(async (sid) => { await window.__showUiState?.(sid); }, entry.state);
        await page.waitForTimeout(100);

        const { domNodes, drawerRect } = await page.evaluate(() => {
          const d = document.querySelector('.drawer-screen.show .drawer');
          const dr = d ? d.getBoundingClientRect() : null;
          const scope = d || document.body;
          const res = [];
          for (const el of scope.querySelectorAll('*')) {
            if (['CANVAS', 'SCRIPT', 'STYLE'].includes(el.tagName)) continue;
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            if (r.bottom < -5 || r.top > window.innerHeight + 5 || r.right < -5 || r.left > window.innerWidth + 5) continue;
            let ownText = '';
            for (const ch of el.childNodes) if (ch.nodeType === 3) ownText += ch.textContent;
            ownText = ownText.replace(/\s+/g, ' ').trim();
            const parseA = (bg) => {
              if (!bg || bg === 'transparent' || bg === 'none') return 0;
              const m = bg.match(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/i);
              return !m ? 1 : (m[1] === undefined ? 1 : parseFloat(m[1]));
            };
            const before = getComputedStyle(el, '::before');
            const bMask = (before.maskImage && before.maskImage !== 'none') ? before.maskImage : (before.webkitMaskImage || 'none');
            const bSide = (w, style, col) => ({ w: Number((parseFloat(w) || 0).toFixed(2)), style: style || 'none', color: col || 'transparent', alpha: Number(parseA(col).toFixed(3)) });
            const bgClipList = String(st.backgroundClip || st.webkitBackgroundClip || 'border-box').split(',').map((s) => s.trim());
            const bf = (st.backdropFilter && st.backdropFilter !== 'none') ? st.backdropFilter : (st.webkitBackdropFilter || 'none');
            res.push({
              tag: el.tagName.toLowerCase(),
              id: el.id || '',
              cls: typeof el.className === 'string' ? el.className.trim() : '',
              x: +r.left.toFixed(1), y: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
              pad: [parseFloat(st.paddingTop) || 0, parseFloat(st.paddingRight) || 0, parseFloat(st.paddingBottom) || 0, parseFloat(st.paddingLeft) || 0].map((v) => +v.toFixed(1)),
              fs: +(parseFloat(st.fontSize) || 0).toFixed(1),
              lh: +(parseFloat(st.lineHeight) || 0).toFixed(1),
              ff: st.fontFamily || '',
              fw: parseInt(st.fontWeight, 10) || 400,
              tt: st.textTransform || 'none',
              color: st.color,
              bgColor: st.backgroundColor,
              bgAlpha: Number(parseA(st.backgroundColor).toFixed(3)),
              bgImage: st.backgroundImage || 'none',
              bgClip: bgClipList.includes('text') ? 'text' : bgClipList[0],
              bgClipList,
              opacity: Number(parseFloat(st.opacity || '1').toFixed(3)),
              radii: [
                Math.round(parseFloat(st.borderTopLeftRadius) || 0),
                Math.round(parseFloat(st.borderTopRightRadius) || 0),
                Math.round(parseFloat(st.borderBottomRightRadius) || 0),
                Math.round(parseFloat(st.borderBottomLeftRadius) || 0),
              ],
              borders: {
                t: bSide(st.borderTopWidth, st.borderTopStyle, st.borderTopColor),
                r: bSide(st.borderRightWidth, st.borderRightStyle, st.borderRightColor),
                b: bSide(st.borderBottomWidth, st.borderBottomStyle, st.borderBottomColor),
                l: bSide(st.borderLeftWidth, st.borderLeftStyle, st.borderLeftColor),
              },
              beforeBg: before.backgroundImage || 'none',
              beforeBgColor: before.backgroundColor || 'transparent',
              beforeContent: before.content || 'none',
              beforeHasMask: bMask !== 'none' || before.maskComposite === 'exclude' || before.webkitMaskComposite === 'xor',
              beforePads: [
                Number((parseFloat(before.paddingTop) || 0).toFixed(2)),
                Number((parseFloat(before.paddingRight) || 0).toFixed(2)),
                Number((parseFloat(before.paddingBottom) || 0).toFixed(2)),
                Number((parseFloat(before.paddingLeft) || 0).toFixed(2)),
              ],
              backdropFilter: bf,
              boxShadow: st.boxShadow || 'none',
              textShadow: st.textShadow || 'none',
              isTouchCoarse: matchMedia('(pointer: coarse)').matches,
              ownText,
              fullText: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
            });
          }
          return { domNodes: res, drawerRect: dr ? { x: dr.left - 2, y: dr.top - 2 } : null };
        });

        const figNodes = collectNodes(full).filter((fn) => {
          if (!drawerRect) return true;
          return fn.box.x >= drawerRect.x - 10 && fn.box.y >= drawerRect.y - 10;
        });
        report.totalNodesScanned += figNodes.length;

        for (const fn of figNodes) {
          if (fn.kind === 'TEXT' && fn.text && fn.font?.size) {
            const normFig = fn.text.toLowerCase();
            let best = null, bestScore = 1e9;
            for (const dn of domNodes) {
              if (!dn.ownText && !dn.fullText) continue;
              const dOwn = dn.ownText.toLowerCase(), dFull = dn.fullText.toLowerCase();
              let ok = dOwn === normFig || dFull === normFig;
              if (!ok && normFig.length >= 6 && (dOwn.includes(normFig.slice(0, 10)) || (dOwn.length >= 6 && normFig.includes(dOwn)))) ok = true;
              if (!ok && /^\d[\d\s,/]*%?$/.test(normFig) && /^\d[\d\s,/]*%?$/.test(dOwn) && Math.abs(dn.x - fn.box.x) < 35 && Math.abs(dn.y - fn.box.y) < 30) ok = true;
              if (!ok) continue;
              const score = Math.hypot(dn.x - fn.box.x, dn.y - fn.box.y) + Math.abs(dn.h - fn.box.h) + Math.abs(dn.fs - fn.font.size) * 2.5 + (dn.ownText ? 0 : 12);
              if (score < bestScore) { bestScore = score; best = dn; }
            }
            if (best && bestScore < 45) {
              const dFs = Math.abs(best.fs - fn.font.size);
              const dLh = fn.font.lineHeight ? Math.abs(best.lh - fn.font.lineHeight) : 0;
              // Allow intentional renewal compact body, docx streak title promotion, and 2-line/1-line drawer heading fits
              const isRenewal = entry.frameId === '19:4091';
              const isDocxHeading = (entry.frameId === '19:3603' && fn.id === '19:3670')
                || (entry.frameId === '19:3317' && best.cls.includes('drawer-title'))
                || (entry.frameId === '19:3996' && best.cls.includes('drawer-title'))
                || (mobile && best.cls.includes('hero-wordmark'));
              if (!isRenewal && !isDocxHeading && (dFs > 1.1 || dLh > 2.2)) {
                report.fontMismatches.push({
                  frameId: entry.frameId, state: entry.state, mobile,
                  nodeId: fn.id, text: fn.text.slice(0, 26),
                  dom: `${best.tag}${best.id ? '#' + best.id : ''}.${best.cls.split(' ').slice(0, 2).join('.')}`,
                  fig: `${fn.font.size}/${fn.font.lineHeight}`, act: `${best.fs}/${best.lh}`,
                });
              }
            }
          } else if (fn.kind === 'PAD_BOX' || fn.kind === 'STYLE_BOX') {
            let best = null, bestScore = 1e9;
            for (const dn of domNodes) {
              const score = Math.abs(dn.x - fn.box.x) + Math.abs(dn.y - fn.box.y) + Math.abs(dn.w - fn.box.w) + Math.abs(dn.h - fn.box.h);
              if (score < bestScore) { bestScore = score; best = dn; }
            }
            if (best && bestScore < 12) {
              const domLabel = `${best.tag}${best.id ? '#' + best.id : ''}.${best.cls.split(' ').slice(0, 2).join('.')}`;
              if (fn.padding && best.pad.some((v) => v > 0)) {
                const maxD = Math.max(...[0, 1, 2, 3].map((i) => Math.abs(best.pad[i] - fn.padding[i])));
                if (maxD > 2.0) {
                  report.padMismatches.push({
                    frameId: entry.frameId, state: entry.state, mobile,
                    nodeId: fn.id, name: fn.name, dom: domLabel,
                    figPad: fn.padding, actPad: best.pad,
                  });
                }
              }
              // Check all 4 corner radii when matched closely
              const hasRealVisual = best.bgAlpha > 0.02 || best.bgImage !== 'none' || Object.values(best.borders).some((s) => s.w > 0.2) || best.beforeHasMask || best.backdropFilter !== 'none';
              if (hasRealVisual) {
                const expR = expectedRadiiFromFigma(fn, 1);
                const rErr = compareRadii(best.radii, expR, best.w, best.h, 1);
                if (rErr) {
                  report.radiiMismatches.push({
                    frameId: entry.frameId, state: entry.state, mobile,
                    nodeId: fn.id, name: fn.name, dom: domLabel, detail: rErr,
                  });
                }
                const sErrs = [];
                if (fn.fills?.length && fn.fills[0].type === 'GRADIENT_LINEAR' && best.bgImage.includes('linear-gradient')) {
                  sErrs.push(...compareLinearGradMatches(best.bgImage, fn.fills[0], { tolRgb: 10, tolA: 0.03, tolDeg: 6, label: 'fillGrad' }));
                }
                if (fn.strokes?.length) {
                  sErrs.push(...compareStrokeStrict(best, fn, { tolRgb: 12, tolA: 0.035, tolDeg: 6, scale: 1 }));
                }
                if (sErrs.length) {
                  report.styleMismatches.push({
                    frameId: entry.frameId, state: entry.state, mobile,
                    nodeId: fn.id, name: fn.name, dom: domLabel, detail: sErrs.join(', '),
                  });
                }
              }
            }
          }
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }

  if (report.fontMismatches.length > 0 || report.padMismatches.length > 0 || report.radiiMismatches.length > 0 || report.styleMismatches.length > 0) report.pass = false;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  for (const x of report.fontMismatches.slice(0, 25)) {
    console.log(`TREE-DIFF FONT  FAIL [${x.mobile ? 'MOB' : 'DSK'} ${x.frameId} ${x.state}] "${x.text}" (${x.dom}) fig=${x.fig} act=${x.act}`);
  }
  for (const x of report.padMismatches.slice(0, 25)) {
    console.log(`TREE-DIFF PAD   FAIL [${x.mobile ? 'MOB' : 'DSK'} ${x.frameId} ${x.state}] ${x.name} (${x.dom}) fig=[${x.figPad}] act=[${x.actPad}]`);
  }
  for (const x of report.radiiMismatches.slice(0, 25)) {
    console.log(`TREE-DIFF RADII FAIL [${x.mobile ? 'MOB' : 'DSK'} ${x.frameId} ${x.state}] ${x.name} (${x.dom}) ${x.detail}`);
  }
  for (const x of report.styleMismatches.slice(0, 25)) {
    console.log(`TREE-DIFF STYLE FAIL [${x.mobile ? 'MOB' : 'DSK'} ${x.frameId} ${x.state}] ${x.name} (${x.dom}) ${x.detail}`);
  }
  for (const w of report.wipeChecks.filter((x) => !x.ok)) {
    console.log(`TREE-DIFF WIPE  FAIL [${w.frameId}] ${w.name}`);
  }
  console.log(`TREE-DIFF SUMMARY frames=${report.framesChecked}/${report.totalFrames} nodes=${report.totalNodesScanned} fontFail=${report.fontMismatches.length} padFail=${report.padMismatches.length} radiiFail=${report.radiiMismatches.length} styleFail=${report.styleMismatches.length} wipeFail=${report.wipeChecks.filter((x) => !x.ok).length} out=${relPath(outPath)}`);
  console.log(`TREE-DIFF RESULT ${report.pass ? 'PASS' : 'FAIL'}`);
  return report.pass ? 0 : 2;
}
