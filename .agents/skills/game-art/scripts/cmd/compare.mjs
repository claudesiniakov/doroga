// compare.mjs - build a standalone interactive Before vs After HTML Showcase
// with live Dark / Light / Checkerboard background toggle, 48/64/128/Full scale switcher,
// deterministic QA metrics, Style Anchor card, and unblinded Blind Art Critic verdict.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { EXIT, die, say, readJson, slugify, posix, Checks } from '../lib/util.mjs';
import { loadImage } from '../lib/pngdec.mjs';
import { evaluateAssetGates } from '../lib/gates.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function summarizeImage(filePath, type, paletteAnchors) {
  const img = loadImage(filePath);
  const c = new Checks();
  // Quietly capture checks without spamming stdout
  const origWrite = process.stdout.write;
  process.stdout.write = () => true;
  let res;
  try {
    res = evaluateAssetGates(img, { type, paletteAnchors }, c);
  } finally {
    process.stdout.write = origWrite;
  }
  return {
    width: img.width,
    height: img.height,
    verdict: c.verdict,
    fails: c.fails,
    warns: c.warns,
    checks: c.items,
    palette: res.palette.slice(0, 5).map((s) => s.hex),
  };
}

function copyAsset(srcPath, dstDir, name) {
  const ext = extname(srcPath) || '.png';
  const file = `${name}${ext}`;
  copyFileSync(srcPath, join(dstDir, file));
  return `assets/${file}`;
}

function renderMetrics(m) {
  if (!m) return '';
  const badgeCls = m.verdict === 'PASS' ? 'ok' : m.verdict === 'WARN' ? 'warn' : 'bad';
  const swatches = m.palette.map((h) => `<span class="sw" style="background:${esc(h)}" title="${esc(h)}"></span>`).join('');
  const list = m.checks
    .filter((x) => x.status !== 'PASS' || ['dimensions', 'transparency', 'alpha_halo', 'fill_ratio', 'palette_drift'].includes(x.name))
    .slice(0, 5)
    .map((x) => `<li class="st-${x.status.toLowerCase()}"><b>${esc(x.name)}:</b> ${esc(x.detail)}</li>`)
    .join('');
  return `<div class="metrics">
    <div class="m-top">
      <span class="pill ${badgeCls}">${esc(m.verdict)}</span>
      <span class="dim">${m.width}×${m.height}px</span>
      <span class="swatches">${swatches}</span>
    </div>
    <ul>${list}</ul>
  </div>`;
}

function renderHtml({ title, subtitle, setting, anchorRel, lineupBeforeRel, lineupAfterRel, contextRel, rows, critic }) {
  const criticBanner = critic
    ? `<section class="critic-banner ${critic.verdict === 'SHIP' ? 'ship' : 'reject'}">
        <div class="cb-row">
          <span class="pill ${critic.verdict === 'SHIP' ? 'ok' : 'bad'}">BLIND CRITIC: ${esc(critic.verdict)}</span>
          <span>ПОСЛЕ победил: <b>${critic.winsAfter}</b> · Ничьи: <b>${critic.ties}</b> · ДО победил: <b>${critic.winsBefore}</b></span>
        </div>
        ${critic.summary ? `<p class="cb-sum">${esc(critic.summary)}</p>` : ''}
      </section>`
    : '';

  const anchorBlock = anchorRel
    ? `<section class="card anchor-card">
        <div>
          <span class="tag">STYLE ANCHOR LOCK</span>
          <h2>Эталон стиля (Master Style Anchor)</h2>
          <p class="muted">${esc(setting || 'Сначала сгенерирован и зафиксирован эталон стиля, затем передан как reference-цепочка в каждый вызов image-generator.')}</p>
        </div>
        <img class="anchor-img" src="${esc(anchorRel)}" alt="Style Anchor" />
      </section>`
    : '';

  const lineupBlock = (lineupBeforeRel && lineupAfterRel)
    ? `<section class="card">
        <span class="tag">KIT COHESION</span>
        <h2>Общая консистентность набора: ДО vs ПОСЛЕ</h2>
        <div class="grid-2">
          <div class="pane">
            <div class="pane-head before">ДО — наивные промпты (без скилла)</div>
            <img class="sheet-img" src="${esc(lineupBeforeRel)}" alt="Lineup Before" />
          </div>
          <div class="pane">
            <div class="pane-head after">ПОСЛЕ — пайплайн game-art</div>
            <img class="sheet-img" src="${esc(lineupAfterRel)}" alt="Lineup After" />
          </div>
        </div>
      </section>`
    : '';

  const contextBlock = contextRel
    ? `<section class="card">
        <span class="tag">IN-GAME CONTEXT</span>
        <h2>Проверка в игровом контексте (Figure-Ground + HUD)</h2>
        <div class="ctx-wrap"><img class="ctx-img" src="${esc(contextRel)}" alt="In-game context" /></div>
      </section>`
    : '';

  const pairCards = rows.map((r) => {
    const cRow = r.critic
      ? `<div class="critic-note">
          <span class="pill ${r.critic.winner === 'after' ? 'ok' : r.critic.winner === 'tie' ? 'warn' : 'bad'}">Blind Winner: ${esc(r.critic.winner.toUpperCase())}</span>
          <span>ДО (${r.critic.beforeScore}/5): ${esc(r.critic.beforeDesc)}</span> ·
          <span>ПОСЛЕ (${r.critic.afterScore}/5): ${esc(r.critic.afterDesc)}</span>
        </div>`
      : '';
    return `<article class="card">
      <div class="card-head">
        <div>
          <span class="tag">${esc(r.type.toUpperCase())}</span>
          <h3>${esc(r.title)}</h3>
          ${r.notes ? `<p class="muted">${esc(r.notes)}</p>` : ''}
        </div>
      </div>
      <div class="grid-2">
        <div class="pane">
          <div class="pane-head before">ДО (наивный промпт)</div>
          <div class="stage bg-dark ${r.cutout ? 'cutout-stage' : ''}">
            <img class="art-img ${r.cutout ? 'scalable' : ''}" src="${esc(r.beforeRel)}" alt="Before" />
          </div>
          ${renderMetrics(r.beforeMetrics)}
        </div>
        <div class="pane">
          <div class="pane-head after">ПОСЛЕ (game-art скилл)</div>
          <div class="stage bg-dark ${r.cutout ? 'cutout-stage' : ''}">
            <img class="art-img ${r.cutout ? 'scalable' : ''}" src="${esc(r.afterRel)}" alt="After" />
          </div>
          ${renderMetrics(r.afterMetrics)}
        </div>
      </div>
      ${cRow}
    </article>`;
  }).join('\n');

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { --bg:#0b0f17; --panel:#131a27; --border:#263248; --text:#e8eef9; --muted:#95a4bf; --before:#f59e0b; --after:#22d3ee; --ok:#34d399; --warn:#fbbf24; --bad:#f87171; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.45; }
  .wrap { max-width:1120px; margin:0 auto; padding:28px 20px 72px; }
  h1 { margin:0 0 6px; font-size:28px; }
  h2 { margin:4px 0 10px; font-size:20px; }
  h3 { margin:4px 0 6px; font-size:18px; }
  .muted { color:var(--muted); margin:0; font-size:14px; }
  .toolbar { position:sticky; top:0; z-index:20; display:flex; flex-wrap:wrap; gap:12px; align-items:center; justify-content:space-between; background:rgba(11,15,23,.92); backdrop-filter:blur(8px); border:1px solid var(--border); border-radius:12px; padding:10px 14px; margin:18px 0 22px; }
  .btn-group { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  .btn-group span { font-size:12px; color:var(--muted); margin-right:4px; }
  button { background:#1b2436; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:6px 11px; font-size:12px; cursor:pointer; }
  button.active { background:#22d3ee; color:#09111d; border-color:#22d3ee; font-weight:700; }
  .card { background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:18px 20px; margin-bottom:18px; }
  .anchor-card { display:grid; grid-template-columns:1fr 280px; gap:18px; align-items:center; border-color:rgba(34,211,238,.35); }
  .anchor-img { width:100%; border-radius:10px; border:1px solid var(--border); }
  .tag { display:inline-block; font-size:11px; font-weight:700; letter-spacing:.06em; color:var(--after); background:rgba(34,211,238,.12); padding:2px 8px; border-radius:999px; }
  .critic-banner { padding:14px 18px; border-radius:12px; border:1px solid var(--border); margin-bottom:18px; background:var(--panel); }
  .critic-banner.ship { border-color:rgba(52,211,153,.5); background:rgba(16,185,129,.08); }
  .critic-banner.reject { border-color:rgba(248,113,113,.5); background:rgba(239,68,68,.08); }
  .cb-row { display:flex; gap:12px; align-items:center; flex-wrap:wrap; font-size:14px; }
  .cb-sum { margin:8px 0 0; color:var(--muted); font-size:13px; }
  .grid-2 { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:12px; }
  @media (max-width:780px) { .grid-2, .anchor-card { grid-template-columns:1fr; } }
  .pane { background:#0f1520; border:1px solid var(--border); border-radius:12px; overflow:hidden; display:flex; flex-direction:column; }
  .pane-head { padding:8px 12px; font-size:12px; font-weight:700; border-bottom:1px solid var(--border); }
  .pane-head.before { color:var(--before); background:rgba(245,158,11,.08); }
  .pane-head.after { color:var(--after); background:rgba(34,211,238,.08); }
  .stage { min-height:280px; display:flex; align-items:center; justify-content:center; padding:16px; transition:background .15s; }
  .stage.bg-dark { background:#141b29; }
  .stage.bg-light { background:#edf0f5; }
  .stage.bg-checker { background-image:linear-gradient(45deg,#888 25%,transparent 25%),linear-gradient(-45deg,#888 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#888 75%),linear-gradient(-45deg,transparent 75%,#888 75%); background-size:20px 20px; background-position:0 0,0 10px,10px -10px,-10px 0; background-color:#bbb; }
  .art-img { max-width:100%; max-height:360px; object-fit:contain; transition:width .15s, height .15s; }
  .sheet-img { width:100%; display:block; }
  .ctx-wrap { display:flex; justify-content:center; margin-top:10px; }
  .ctx-img { max-height:620px; max-width:100%; border-radius:10px; border:1px solid var(--border); }
  .metrics { padding:10px 12px 12px; border-top:1px solid var(--border); font-size:12px; }
  .m-top { display:flex; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap; }
  .dim { color:var(--muted); font-family:monospace; }
  .swatches { display:inline-flex; gap:3px; margin-left:auto; }
  .sw { width:14px; height:14px; border-radius:3px; border:1px solid rgba(255,255,255,.25); display:inline-block; }
  .metrics ul { margin:0; padding-left:16px; color:var(--muted); }
  .metrics li { margin:2px 0; }
  .st-fail { color:var(--bad); }
  .st-warn { color:var(--warn); }
  .st-pass { color:#a7f3d0; }
  .pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; }
  .pill.ok { background:rgba(52,211,153,.18); color:var(--ok); }
  .pill.warn { background:rgba(251,191,36,.18); color:var(--warn); }
  .pill.bad { background:rgba(248,113,113,.18); color:var(--bad); }
  .critic-note { margin-top:10px; padding:10px 12px; background:#0e1420; border:1px solid var(--border); border-radius:10px; font-size:12px; color:var(--muted); line-height:1.5; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${esc(title)}</h1>
    <p class="muted">${esc(subtitle)}</p>
  </header>

  <div class="toolbar">
    <div class="btn-group">
      <span>Фон проверки вырезки:</span>
      <button class="bg-btn active" onclick="setBg('bg-dark', this)">Тёмный игровой</button>
      <button class="bg-btn" onclick="setBg('bg-light', this)">Светлый</button>
      <button class="bg-btn" onclick="setBg('bg-checker', this)">Шахматка (альфа)</button>
    </div>
    <div class="btn-group">
      <span>Масштаб иконок/вырезок:</span>
      <button class="sc-btn active" onclick="setScale('full', this)">Full</button>
      <button class="sc-btn" onclick="setScale('128', this)">128px</button>
      <button class="sc-btn" onclick="setScale('64', this)">64px HUD</button>
      <button class="sc-btn" onclick="setScale('48', this)">48px Mobile</button>
    </div>
  </div>

  ${criticBanner}
  ${anchorBlock}
  ${lineupBlock}
  ${contextBlock}
  ${pairCards}
</div>
<script>
function setBg(cls, btn) {
  document.querySelectorAll('.bg-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.stage').forEach(s => {
    s.classList.remove('bg-dark','bg-light','bg-checker');
    s.classList.add(cls);
  });
}
function setScale(sz, btn) {
  document.querySelectorAll('.sc-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.art-img.scalable').forEach(img => {
    if (sz === 'full') { img.style.width = ''; img.style.height = ''; }
    else { img.style.width = sz + 'px'; img.style.height = sz + 'px'; }
  });
}
</script>
</body>
</html>`;
}

export async function run(opt) {
  if (!opt.spec || !opt.out) {
    die(EXIT.ARGS, 'usage: art compare --spec <compare.json> --out <dir>');
  }
  const spec = readJson(resolve(String(opt.spec)));
  const outDir = resolve(String(opt.out));
  const assetsDir = join(outDir, 'assets');
  mkdirSync(assetsDir, { recursive: true });

  const paletteAnchors = spec.paletteAnchors ?? [];
  const critic = (spec.criticReport && existsSync(resolve(spec.criticReport))) ? readJson(resolve(spec.criticReport)) : null;
  const criticById = new Map((critic?.pairs ?? []).map((p) => [p.id, p]));

  const anchorRel = (spec.anchor && existsSync(resolve(spec.anchor))) ? copyAsset(resolve(spec.anchor), assetsDir, '00_anchor') : null;
  const lineupBeforeRel = (spec.lineup?.before && existsSync(resolve(spec.lineup.before))) ? copyAsset(resolve(spec.lineup.before), assetsDir, '01_lineup_before') : null;
  const lineupAfterRel = (spec.lineup?.after && existsSync(resolve(spec.lineup.after))) ? copyAsset(resolve(spec.lineup.after), assetsDir, '01_lineup_after') : null;
  const contextRel = (spec.contextSheet && existsSync(resolve(spec.contextSheet))) ? copyAsset(resolve(spec.contextSheet), assetsDir, '02_context') : null;

  const rows = [];
  for (const p of spec.pairs ?? []) {
    const id = slugify(p.id, 32);
    const bPath = resolve(p.before);
    const aPath = resolve(p.after);
    const beforeRel = copyAsset(bPath, assetsDir, `${id}_before`);
    const afterRel = copyAsset(aPath, assetsDir, `${id}_after`);
    const type = p.type ?? 'icon';
    rows.push({
      id: p.id,
      title: p.title ?? p.id,
      type,
      cutout: Boolean(p.cutout),
      notes: p.notes ?? '',
      beforeRel,
      afterRel,
      beforeMetrics: summarizeImage(bPath, type, paletteAnchors),
      afterMetrics: summarizeImage(aPath, type, paletteAnchors),
      critic: criticById.get(p.id) ?? null,
    });
  }

  const html = renderHtml({
    title: opt.title ?? spec.title ?? 'Game Art — ДО vs ПОСЛЕ',
    subtitle: spec.subtitle ?? 'Сравнение наивной генерации и полного пайплайна game-art',
    setting: spec.setting ?? '',
    anchorRel,
    lineupBeforeRel,
    lineupAfterRel,
    contextRel,
    rows,
    critic,
  });

  const indexPath = join(outDir, 'index.html');
  writeFileSync(indexPath, html, 'utf8');
  say(`COMPARE ${posix(indexPath)}`);
  say('RESULT PASS');
  return EXIT.OK;
}
