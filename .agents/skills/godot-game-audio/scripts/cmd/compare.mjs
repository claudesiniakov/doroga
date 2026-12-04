// compare: build an interactive Before vs After HTML Tech Demo + paired A/B comparison WAV reels.
//   audio compare --spec <compare.json> --out <dir> [--title "..."] [--open]
// Spec JSON format:
//   {
//     "title": "Project Audio — Before vs After",
//     "subtitle": "...",
//     "mix": { "title": "Full 20s Gameplay Mix", "before": "path/before.wav", "after": "path/after.wav", "notes": "..." },
//     "pairs": [ { "id": "engine", "title": "Engine Sweep", "before": "...", "after": "...", "notes": "...", "category": "sfx", "loop": false } ],
//     "criticReport": "path/to/unblinded_report.json"
//   }
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT, die, say, readJson, slugify, posix } from '../lib/util.mjs';
import { loadAudioFiles } from '../lib/analysis.mjs';
import { describe } from '../lib/descriptors.mjs';
import { writeWav } from '../lib/wav.mjs';
import { toStereoRate, normalizeForListening, buildABReel, formatReelMap } from '../lib/reel.mjs';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function metricLine(d) {
  if (!d) return '';
  const lvl = d.duration < 2.8 ? d.momentaryMax : d.integrated;
  const parts = [
    `${d.duration < 1 ? Math.round(d.duration * 1000) + ' ms' : d.duration.toFixed(1) + ' s'}`,
    `${Number.isFinite(lvl) ? lvl.toFixed(1) : '?'} LUFS`,
    `TP ${Number.isFinite(d.truePeakDb) ? d.truePeakDb.toFixed(1) : '?'} dBTP`,
    `phone -${Number.isFinite(d.phoneDrop) ? d.phoneDrop.toFixed(1) : '?'} LU`,
  ];
  if (Number.isFinite(d.screechDb)) parts.push(`screech +${d.screechDb.toFixed(0)} dB`);
  if (Number.isFinite(d.harshShare)) parts.push(`harsh ${Math.round(d.harshShare * 100)}%`);
  return parts.join(' · ');
}

function renderHtml({ title, subtitle, mix, rows, critic }) {
  const criticBadge = critic
    ? `<div class="critic-banner ${critic.verdict === 'SHIP' ? 'ship' : 'reject'}">
        <strong>Independent Blind Audio Critic:</strong> ${esc(critic.verdict)}
        — After wins: <b>${critic.winsAfter}</b> · Ties: <b>${critic.ties}</b> · Before wins: <b>${critic.winsBefore}</b>
        ${critic.summary ? `<div class="critic-sub">${esc(critic.summary)}</div>` : ''}
      </div>`
    : '';

  const mixSection = mix
    ? `<section class="hero-mix">
        <div class="hero-head">
          <div>
            <span class="tag">SYNCED A/B MIX SWITCHER</span>
            <h2>${esc(mix.title)}</h2>
            <p class="notes">${esc(mix.notes ?? '')}</p>
          </div>
          <div class="ab-toggle" data-sync-id="hero-mix">
            <button class="btn play-btn" onclick="toggleSyncPlay('hero-mix')">▶ Play Mix</button>
            <button class="btn tab-before active" onclick="setSyncTrack('hero-mix','before')">ДО (без скилла)</button>
            <button class="btn tab-after" onclick="setSyncTrack('hero-mix','after')">ПОСЛЕ (скилл v2.0)</button>
          </div>
        </div>
        <div class="scrubber-row">
          <span class="time" id="hero-mix-time">0:00 / 0:00</span>
          <input type="range" id="hero-mix-seek" min="0" max="1000" value="0" oninput="seekSync('hero-mix', this.value)" />
          <span class="live-badge before" id="hero-mix-badge">PLAYING: ДО</span>
        </div>
        <div class="metrics-grid">
          <div class="metric-box"><b>ДО:</b> ${esc(metricLine(mix.beforeDesc))}</div>
          <div class="metric-box after"><b>ПОСЛЕ:</b> ${esc(metricLine(mix.afterDesc))}</div>
        </div>
        <audio id="hero-mix-before" src="${esc(mix.beforeRel)}" preload="auto"></audio>
        <audio id="hero-mix-after" src="${esc(mix.afterRel)}" preload="auto"></audio>
      </section>`
    : '';

  const cards = rows.map((r) => {
    const id = `pair-${slugify(r.id, 32)}`;
    const cNote = r.critic
      ? `<div class="critic-row">Blind Critic: <span class="pill ${r.critic.winner === 'after' ? 'win' : r.critic.winner === 'tie' ? 'tie' : 'loss'}">${esc(r.critic.winner.toUpperCase())}</span>
          <span>ДО: "${esc(r.critic.beforeDesc)}" (fatigue ${r.critic.beforeFatigue}/5) · ПОСЛЕ: "${esc(r.critic.afterDesc)}" (fatigue ${r.critic.afterFatigue}/5)</span></div>`
      : '';
    return `<article class="card">
      <div class="card-head">
        <div>
          <h3>${esc(r.title)}</h3>
          <p class="notes">${esc(r.notes ?? '')}</p>
        </div>
        <div class="ab-toggle" data-sync-id="${id}">
          <button class="btn sm play-btn" onclick="playSolo('${id}','before')">▶ ДО</button>
          <button class="btn sm tab-after" onclick="playSolo('${id}','after')">▶ ПОСЛЕ</button>
          <button class="btn sm ghost" onclick="playSolo('${id}','ab')">A/B Reel</button>
        </div>
      </div>
      <div class="metrics-grid">
        <div class="metric-box"><b>ДО:</b> ${esc(metricLine(r.beforeDesc))}</div>
        <div class="metric-box after"><b>ПОСЛЕ:</b> ${esc(metricLine(r.afterDesc))}</div>
      </div>
      ${cNote}
      <audio id="${id}-before" src="${esc(r.beforeRel)}" preload="metadata"></audio>
      <audio id="${id}-after" src="${esc(r.afterRel)}" preload="metadata"></audio>
      <audio id="${id}-ab" src="${esc(r.abRel)}" preload="metadata"></audio>
    </article>`;
  }).join('\n');

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { --bg:#0b0e14; --panel:#131823; --panel2:#1a2130; --border:#273147; --text:#e8edf7; --muted:#93a1bc; --before:#f59e0b; --after:#22d3ee; --ok:#34d399; --bad:#f87171; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.45; }
  .wrap { max-width:980px; margin:0 auto; padding:28px 20px 64px; }
  header { margin-bottom:22px; }
  h1 { margin:0 0 6px; font-size:26px; letter-spacing:-0.02em; }
  .sub { color:var(--muted); margin:0; font-size:14px; }
  .critic-banner { margin:16px 0 22px; padding:12px 16px; border-radius:10px; background:var(--panel); border:1px solid var(--border); font-size:13px; }
  .critic-banner.ship { border-color:rgba(52,211,153,.5); background:rgba(16,185,129,.08); }
  .critic-banner.reject { border-color:rgba(248,113,113,.5); background:rgba(239,68,68,.08); }
  .critic-sub { color:var(--muted); margin-top:4px; }
  .hero-mix, .card { background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:18px 20px; margin-bottom:16px; }
  .hero-mix { border-color:rgba(34,211,238,.4); box-shadow:0 12px 36px rgba(0,0,0,.35); }
  .tag { display:inline-block; font-size:11px; font-weight:700; letter-spacing:.08em; color:var(--after); margin-bottom:4px; }
  .hero-head, .card-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; flex-wrap:wrap; }
  h2 { margin:0 0 4px; font-size:20px; }
  h3 { margin:0 0 4px; font-size:16px; }
  .notes { margin:0; color:var(--muted); font-size:13px; max-width:560px; }
  .ab-toggle { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  .btn { cursor:pointer; border:1px solid var(--border); background:var(--panel2); color:var(--text); padding:9px 14px; border-radius:9px; font-size:13px; font-weight:600; transition:.15s; }
  .btn.sm { padding:7px 12px; font-size:12px; }
  .btn:hover { filter:brightness(1.15); }
  .btn.play-btn { border-color:rgba(245,158,11,.5); }
  .btn.tab-before.active { background:var(--before); color:#111; border-color:var(--before); }
  .btn.tab-after { border-color:rgba(34,211,238,.55); color:var(--after); }
  .btn.tab-after.active, .btn.tab-after.playing { background:var(--after); color:#07131a; border-color:var(--after); }
  .btn.playing { background:var(--before); color:#111; border-color:var(--before); }
  .btn.ghost { color:var(--muted); }
  .scrubber-row { display:flex; align-items:center; gap:12px; margin:14px 0 10px; }
  .scrubber-row input { flex:1; accent-color:var(--after); }
  .time { font-variant-numeric:tabular-nums; font-size:12px; color:var(--muted); min-width:82px; }
  .live-badge { font-size:11px; font-weight:700; padding:4px 9px; border-radius:999px; }
  .live-badge.before { background:rgba(245,158,11,.18); color:var(--before); }
  .live-badge.after { background:rgba(34,211,238,.18); color:var(--after); }
  .metrics-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px; }
  .metric-box { background:var(--panel2); border-radius:8px; padding:8px 10px; font-size:12px; color:var(--muted); border-left:3px solid var(--before); }
  .metric-box.after { border-left-color:var(--after); }
  .metric-box b { color:var(--text); }
  .critic-row { margin-top:10px; font-size:12px; color:var(--muted); display:flex; gap:8px; align-items:baseline; flex-wrap:wrap; }
  .pill { font-size:10px; font-weight:700; padding:2px 7px; border-radius:999px; }
  .pill.win { background:rgba(52,211,153,.2); color:var(--ok); }
  .pill.tie { background:rgba(147,161,188,.2); color:var(--text); }
  .pill.loss { background:rgba(248,113,113,.2); color:var(--bad); }
  @media (max-width:680px) { .metrics-grid { grid-template-columns:1fr; } }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${esc(title)}</h1>
    <p class="sub">${esc(subtitle)}</p>
  </header>
  ${criticBadge}
  ${mixSection}
  <section class="pairs">
    ${cards}
  </section>
</div>
<script>
const syncState = {};
function fmt(s) { if (!isFinite(s)) return '0:00'; const m = Math.floor(s/60), r = Math.floor(s%60); return m + ':' + String(r).padStart(2,'0'); }
function stopAll(exceptId) {
  document.querySelectorAll('audio').forEach(a => {
    if (exceptId && a.id.startsWith(exceptId + '-')) return;
    a.pause(); a.currentTime = 0;
  });
  document.querySelectorAll('.btn.playing').forEach(b => b.classList.remove('playing'));
  for (const k of Object.keys(syncState)) {
    if (k !== exceptId && syncState[k].playing) {
      syncState[k].playing = false;
      const btn = document.querySelector('[data-sync-id="' + k + '"] .play-btn');
      if (btn) btn.textContent = '▶ Play Mix';
    }
  }
}
function ensureSync(id) {
  if (!syncState[id]) {
    const b = document.getElementById(id + '-before');
    const a = document.getElementById(id + '-after');
    syncState[id] = { b, a, active: 'before', playing: false };
    b.ontimeupdate = () => {
      const dur = Math.max(b.duration || 0, a.duration || 0);
      document.getElementById(id + '-time').textContent = fmt(b.currentTime) + ' / ' + fmt(dur);
      if (dur > 0) document.getElementById(id + '-seek').value = Math.round((b.currentTime / dur) * 1000);
    };
    b.onended = () => { syncState[id].playing = false; a.pause(); document.querySelector('[data-sync-id="' + id + '"] .play-btn').textContent = '▶ Play Mix'; };
  }
  return syncState[id];
}
function setSyncTrack(id, which) {
  const st = ensureSync(id);
  st.active = which;
  st.b.muted = (which !== 'before');
  st.a.muted = (which !== 'after');
  // Keep both tracks locked within 25 ms
  const master = which === 'before' ? st.b : st.a;
  const slave = which === 'before' ? st.a : st.b;
  if (Math.abs(master.currentTime - slave.currentTime) > 0.03) slave.currentTime = master.currentTime;
  const wrap = document.querySelector('[data-sync-id="' + id + '"]');
  wrap.querySelector('.tab-before').classList.toggle('active', which === 'before');
  wrap.querySelector('.tab-after').classList.toggle('active', which === 'after');
  const badge = document.getElementById(id + '-badge');
  badge.textContent = 'PLAYING: ' + (which === 'before' ? 'ДО' : 'ПОСЛЕ');
  badge.className = 'live-badge ' + which;
  if (!st.playing) toggleSyncPlay(id);
}
function toggleSyncPlay(id) {
  const st = ensureSync(id);
  const btn = document.querySelector('[data-sync-id="' + id + '"] .play-btn');
  if (st.playing) {
    st.b.pause(); st.a.pause(); st.playing = false;
    btn.textContent = '▶ Play Mix';
    return;
  }
  stopAll(id);
  st.b.muted = (st.active !== 'before');
  st.a.muted = (st.active !== 'after');
  st.a.currentTime = st.b.currentTime;
  st.b.play(); st.a.play();
  st.playing = true;
  btn.textContent = '⏸ Pause';
}
function seekSync(id, val) {
  const st = ensureSync(id);
  const dur = Math.max(st.b.duration || 0, st.a.duration || 0);
  if (dur > 0) { const t = (val / 1000) * dur; st.b.currentTime = t; st.a.currentTime = t; }
}
function playSolo(id, which) {
  stopAll();
  const el = document.getElementById(id + '-' + which);
  if (!el) return;
  el.muted = false;
  el.currentTime = 0;
  el.play();
}
</script>
</body>
</html>`;
}

export async function run(opt) {
  if (!opt.spec || !opt.out) die(EXIT.ARGS, 'usage: audio compare --spec <compare.json> --out <dir> [--title "..."]');
  const spec = readJson(resolve(opt.spec));
  const outDir = resolve(opt.out);
  const mediaDir = join(outDir, 'media');
  mkdirSync(mediaDir, { recursive: true });

  const allPaths = [];
  if (spec.mix?.before) allPaths.push(resolve(spec.mix.before));
  if (spec.mix?.after) allPaths.push(resolve(spec.mix.after));
  for (const p of spec.pairs ?? []) {
    allPaths.push(resolve(p.before));
    allPaths.push(resolve(p.after));
  }
  const loaded = await loadAudioFiles([...new Set(allPaths)], { godot: opt.godot });
  const getAudio = (p) => {
    const abs = resolve(p);
    const a = loaded.get(abs);
    if (!a || a.error) die(EXIT.CHECKS, `cannot decode ${abs}: ${a?.error ?? 'unknown'}`);
    return a;
  };

  let critic = null;
  if (spec.criticReport && existsSync(resolve(spec.criticReport))) {
    critic = readJson(resolve(spec.criticReport), null);
  }

  let mixData = null;
  if (spec.mix) {
    const ba = getAudio(spec.mix.before);
    const aa = getAudio(spec.mix.after);
    const bOut = join(mediaDir, 'mix_before.wav');
    const aOut = join(mediaDir, 'mix_after.wav');
    writeWav(bOut, toStereoRate(ba), { bits: 16 });
    writeWav(aOut, toStereoRate(aa), { bits: 16 });
    mixData = {
      ...spec.mix,
      beforeRel: 'media/mix_before.wav',
      afterRel: 'media/mix_after.wav',
      beforeDesc: describe(ba, { loop: false }),
      afterDesc: describe(aa, { loop: false }),
    };
  }

  const rows = [];
  for (const p of spec.pairs ?? []) {
    const ba = getAudio(p.before);
    const aa = getAudio(p.after);
    const id = slugify(p.id, 32);
    const bNorm = normalizeForListening(toStereoRate(ba), { targetLufs: -18 }).audio;
    const aNorm = normalizeForListening(toStereoRate(aa), { targetLufs: -18 }).audio;
    const bRel = `media/${id}_before.wav`;
    const aRel = `media/${id}_after.wav`;
    const abRel = `media/${id}_ab.wav`;
    writeWav(join(outDir, bRel), bNorm, { bits: 16 });
    writeWav(join(outDir, aRel), aNorm, { bits: 16 });
    buildABReel(
      { n: 'REF', name: `${p.id} BEFORE`, audio: ba },
      [{ n: 1, name: `${p.id} AFTER`, audio: aa }],
      join(outDir, abRel),
      { interleaved: false, maxSec: p.maxSec ?? 6.5 },
    );
    const cPair = critic?.pairs?.find((x) => x.id === p.id) ?? null;
    rows.push({
      ...p,
      beforeRel: bRel,
      afterRel: aRel,
      abRel,
      beforeDesc: describe(ba, { loop: !!p.loop }),
      afterDesc: describe(aa, { loop: !!p.loop }),
      critic: cPair,
    });
  }

  const htmlPath = join(outDir, 'index.html');
  writeFileSync(htmlPath, renderHtml({
    title: opt.title ?? spec.title ?? 'Before vs After Audio Tech Demo',
    subtitle: spec.subtitle ?? 'Loudness-matched side-by-side comparison (ДО vs ПОСЛЕ). Toggle live during playback.',
    mix: mixData,
    rows,
    critic,
  }), 'utf8');

  say(`AUDIO COMPARE ${posix(htmlPath)}`);
  say(`AUDIO RESULT PASS compare (${rows.length} pair(s)${mixData ? ' + synced full mix' : ''})`);
  return EXIT.OK;
}
