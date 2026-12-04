// Audition page for the OWNER: numbered <audio> players with the same cards and numbers the agent sees.
// The agent relies on numeric meters; taste is the owner's call. "Level-matched" turns louder candidates down to the
// quietest one (HTMLMediaElement.volume can only attenuate), so the owner judges the sound, not the
// volume. Keys 1-9 play candidate n; Space stops.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { esc, LIC_COLOR } from './sheet.mjs';

// cards: [{ n, name, file, png, license, source, level (LUFS), lines: [] }]
export function makeAudition(cards, outHtml, { title = 'Audition', note = '' } = {}) {
  mkdirSync(dirname(outHtml), { recursive: true });
  const levels = cards.map((c) => (Number.isFinite(c.level) ? c.level : null)).filter((v) => v !== null);
  const ref = levels.length ? Math.min(...levels) : 0;
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
:root{--bg:#f6f6f4;--card:#fff;--ink:#1d1f23;--mute:#5d636e;--line:#e3e3df;--accent:#2f6fd0}
@media (prefers-color-scheme:dark){:root{--bg:#18191c;--card:#232529;--ink:#ececef;--mute:#a4a9b3;--line:#34363c;--accent:#6ea0ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 "Segoe UI",system-ui,sans-serif}
header{padding:18px 16px 8px;max-width:1200px;margin:auto}h1{font-size:20px;margin:0 0 4px}header p{margin:4px 0;color:var(--mute)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px;padding:12px 16px 40px;max-width:1200px;margin:auto}
.c{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;position:relative}
.c.playing{outline:3px solid var(--accent)}
.n{display:inline-block;background:#ffd23f;color:#111;font-weight:800;border-radius:5px;padding:0 8px;margin-right:6px}
.lic{float:right;color:#fff;font-size:11px;font-weight:700;border-radius:4px;padding:2px 6px}
img{width:100%;border-radius:6px;margin:8px 0;background:#111}audio{width:100%}
.m{color:var(--mute);font-size:13px}label{user-select:none}
</style>
<header><h1>${esc(title)}</h1>
<p>Listen and tell the agent the numbers you like (e.g. "2 and 5, but 5 is too long"). Keys <b>1</b>-<b>9</b> play a candidate, <b>Space</b> stops. Use headphones <i>and</i> a phone speaker if the game ships on mobile.</p>
${note ? `<p>${esc(note)}</p>` : ''}
<p><label><input type="checkbox" id="lm" checked> Level-matched (louder candidates turned down to the quietest, ${ref.toFixed(1)} LUFS)</label></p></header>
<div class="grid">${cards.map((c) => `<div class="c" id="c${c.n}"><span class="n">${c.n}</span><b>${esc(c.name)}</b>
${c.license ? `<span class="lic" style="background:${LIC_COLOR[c.license] ?? '#c0392b'}">${esc(c.license.toUpperCase())}</span>` : ''}
${c.png ? `<img alt="waveform and spectrogram of ${esc(c.name)}" src="${pathToFileURL(c.png).href}">` : ''}
<audio controls preload="auto" data-level="${Number.isFinite(c.level) ? c.level : ''}" src="${pathToFileURL(c.file).href}"></audio>
${(c.lines ?? []).map((l) => `<div class="m">${esc(l)}</div>`).join('')}${c.source ? `<div class="m">${esc(c.source)}</div>` : ''}</div>`).join('\n')}</div>
<script>
const ref=${ref};const players=[...document.querySelectorAll('audio')];
function apply(){const on=document.getElementById('lm').checked;for(const a of players){const l=parseFloat(a.dataset.level);a.volume=on&&isFinite(l)?Math.min(1,Math.pow(10,(ref-l)/20)):1;}}
document.getElementById('lm').addEventListener('change',apply);apply();
for(const a of players){a.addEventListener('play',()=>{for(const b of players)if(b!==a){b.pause();b.currentTime=0;}document.querySelectorAll('.c').forEach(c=>c.classList.remove('playing'));a.closest('.c').classList.add('playing');});}
addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();players.forEach(p=>p.pause());return;}const k=parseInt(e.key,10);if(k>=1&&k<=players.length){const p=players[k-1];p.currentTime=0;p.play();}});
</script></html>`;
  writeFileSync(outHtml, html, 'utf8');
  return outHtml;
}
