// flow: checks a screen graph the way a lead designer walks the menus: every built screen reachable,
// no dead ends, few taps from launch to play and from a result back to play, Android Back / Esc defined
// everywhere, modals not stacked deep, hubs not overloaded, unlocks inside the modelled horizon, and a closed
// core loop core -> result -> (hub ->)* core. Schema: templates/models/flow.example.json.
// Limits: the file's "limits", else the genre preset's "flow" block, else FLOW_DEFAULTS.
import { existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { renderFlow } from '../lib/flowchart.mjs';
import { EXIT, die, line, readJson, stripDocKeys, outDir, genrePreset, Checks } from '../lib/util.mjs';

export const FLOW_DEFAULTS = { taps_to_core: 3, result_to_core: 2, max_modal_depth: 2, max_hub_destinations: 6 };
export const KINDS = ['boot', 'hub', 'core', 'screen', 'modal', 'overlay', 'result', 'cutscene'];
const BACK_WORDS = new Set(['none', 'close', 'exit']);
// Edges only a new player takes (skipped when a returning player has another way in).
const FIRST_LAUNCH = new RegExp('first[ -]?(launch|start|run|time|session)|new player|fresh (save|install)'
  + '|перв\\S* (запуск|раз|сесси)|впервые', 'i');

export function flowLimits(model, genre) {
  const g = genre ?? model.genre;
  const pre = genrePreset(g, { strict: genre !== undefined && genre !== true });
  const src = [model.limits ? 'file' : null, pre?.flow ? `genre ${g}` : null, 'defaults'].filter(Boolean);
  return { L: { ...FLOW_DEFAULTS, ...(pre?.flow ?? {}), ...(model.limits ?? {}) }, src: src.join(' > ') };
}

// Graph: real edges (auto = 0 taps, else taps ?? 1) plus Back-to-a-named-screen as a 1-tap edge.
function build(model, L) {
  const screens = Array.isArray(model.screens) ? model.screens : [];
  const byId = new Map(screens.map((s) => [s.id, s]));
  const listed = Array.isArray(model.core) ? model.core : [];
  const core = new Set([...listed, ...screens.filter((s) => s.kind === 'core').map((s) => s.id)]);
  const raw = Array.isArray(model.edges) ? model.edges : [];
  const edges = raw.filter((e) => byId.has(e.from) && byId.has(e.to))
    .map((e) => ({ ...e, cost: e.auto ? 0 : Number(e.taps ?? 1) }));
  const backs = screens.filter((s) => s.back && !BACK_WORDS.has(s.back) && byId.has(s.back))
    .map((s) => ({ from: s.id, to: s.back, cost: 1, via: 'Back', back: true }));
  const nav = [...edges, ...backs];
  const out = (id, skip) => nav.filter((e) => e.from === id && !(skip && skip(e)));
  const kind = (id) => byId.get(id)?.kind;
  return { model, L, screens, byId, core, raw, edges, nav, out, kind, start: model.start };
}

// Dijkstra over taps; returns { cost, hops: [edge] } to the nearest target, or null.
function shortest(g, from, isTarget, skip) {
  const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let u = null;
    for (const [k, d] of dist) if (!done.has(k) && (u === null || d < dist.get(u))) u = k;
    if (u === null) return null;
    if (isTarget(u)) {
      const hops = [];
      for (let v = u; prev.has(v); v = prev.get(v).from) hops.unshift(prev.get(v));
      return { cost: dist.get(u), hops };
    }
    done.add(u);
    for (const e of g.out(u, skip)) {
      const nd = dist.get(u) + e.cost;
      if (!dist.has(e.to) || nd < dist.get(e.to)) { dist.set(e.to, nd); prev.set(e.to, e); }
    }
  }
}
// BFS path (ids) from -> first target, expanding only through nodes canPass allows.
function bfsPath(g, from, isTarget, canPass) {
  const prev = new Map([[from, null]]), queue = [from];
  while (queue.length) {
    const u = queue.shift();
    for (const e of g.out(u)) {
      if (prev.has(e.to)) continue;
      prev.set(e.to, u);
      if (isTarget(e.to)) {
        const path = [];
        for (let v = e.to; v !== null; v = prev.get(v)) path.unshift(v);
        return path;
      }
      if (canPass(e.to)) queue.push(e.to);
    }
  }
  return null;
}
const hopText = (e) => (e.auto ? ' →(auto) ' : e.via ? ` →[${e.via}] ` : ' → ');
const pathText = (from, r) => from + r.hops.map((e) => hopText(e) + e.to).join('');
const taps = (n) => `${n} tap${n === 1 ? '' : 's'}`;
const them = (n) => (n === 1 ? 'it' : 'them');

export function depths(g) {
  const d = new Map();
  if (!g.byId.has(g.start)) return d;
  d.set(g.start, 0);
  const queue = [g.start];
  while (queue.length) {
    const u = queue.shift();
    for (const e of g.out(u)) if (!d.has(e.to)) { d.set(e.to, d.get(u) + 1); queue.push(e.to); }
  }
  return d;
}

function checkSchema(g, checks) {
  let bad = 0;
  const f = (msg) => { bad++; checks.fail('schema', msg); };
  if (!g.start) f('no "start" screen');
  else if (!g.byId.has(g.start)) f(`start "${g.start}" is not a screen`);
  const seen = new Set();
  for (const s of g.screens) { if (seen.has(s.id)) f(`duplicate screen id "${s.id}"`); seen.add(s.id); }
  for (const s of g.screens) {
    if (KINDS.includes(s.kind)) continue;
    bad++;
    checks.warn('schema', `${s.id}: unknown kind "${s.kind}" (${KINDS.join('|')})`);
  }
  for (const e of g.raw) {
    for (const end of ['from', 'to']) {
      if (!g.byId.has(e[end])) f(`edge ${e.from} → ${e.to}: unknown screen "${e[end]}"`);
    }
  }
  for (const id of g.core) if (!g.byId.has(id)) f(`core "${id}" is not a screen`);
  if (!g.core.size) f('no core screen (core: [...] or a screen of kind core) — where is the game played?');
  if (bad) return;
  checks.pass('schema', `${g.screens.length} screens, ${g.raw.length} edges, core: ${[...g.core].join(', ')}`);
}

function checkReach(g, checks, depth) {
  if (!g.byId.has(g.start)) return;
  const lost = g.screens.filter((s) => !depth.has(s.id)).map((s) => s.id);
  if (!lost.length) { checks.pass('reach', `all ${g.screens.length} screens reachable from ${g.start}`); return; }
  checks.fail('reach', `built but never shown: ${lost.join(', ')} — no path from ${g.start} reaches`
    + ` ${them(lost.length)}; wire an entry or cut ${them(lost.length)}`);
}

function checkDeadEnds(g, checks) {
  let bad = 0;
  for (const s of g.screens) {
    if (g.core.has(s.id)) continue;
    const leaves = g.edges.some((e) => e.from === s.id);
    if (!leaves && (!s.back || s.back === 'none')) {
      bad++;
      checks.fail('dead_end', `${s.id} (${s.kind}): no edge leaves it and Back is ${s.back ?? 'missing'}`
        + ' — the player is stuck');
    }
    if (s.kind === 'result' && !g.edges.some((e) => e.from === s.id && g.core.has(e.to))) {
      bad++;
      checks.warn('dead_end', `result ${s.id} has no direct edge to a core screen (Next / Retry)`
        + ' — one tap back to play');
    }
  }
  if (!bad) checks.pass('dead_end', 'every screen has a way out; results lead straight back to play');
}

function checkTapsToCore(g, checks) {
  if (!g.byId.has(g.start)) return null;
  const isCore = (id) => g.core.has(id);
  const all = shortest(g, g.start, isCore);
  const ret = shortest(g, g.start, isCore, (e) => FIRST_LAUNCH.test(String(e.when ?? '')));
  const pick = ret ?? all;
  if (!pick) { checks.fail('taps_to_core', `no path from ${g.start} to any core screen`); return null; }
  if (ret && all && pathText(g.start, all) !== pathText(g.start, ret)) {
    line('FIRST-LAUNCH', `${pathText(g.start, all)}: ${taps(all.cost)}`);
  }
  const who = ret ? 'a returning player' : 'the player';
  const msg = `${taps(pick.cost)} from ${g.start} to play for ${who}: ${pathText(g.start, pick)}`
    + ` (limit ${g.L.taps_to_core})`;
  (pick.cost > g.L.taps_to_core ? checks.fail : checks.pass).call(checks, 'taps_to_core', msg);
  return pick.cost;
}

function checkResultToCore(g, checks) {
  const results = g.screens.filter((s) => s.kind === 'result');
  if (!results.length) {
    checks.warn('result_to_core', 'no screen of kind result — where does a run / level end?');
    return;
  }
  for (const s of results) {
    const r = shortest(g, s.id, (id) => g.core.has(id));
    if (!r) { checks.fail('result_to_core', `${s.id}: no way back to a core screen — the loop ends here`); continue; }
    const msg = `${s.id}: ${taps(r.cost)} back to play: ${pathText(s.id, r)} (limit ${g.L.result_to_core})`;
    (r.cost > g.L.result_to_core ? checks.warn : checks.pass).call(checks, 'result_to_core', msg);
  }
}

function checkBack(g, checks) {
  let bad = 0;
  const w = (msg) => { bad++; checks.warn('back', msg); };
  for (const s of g.screens) {
    const b = s.back;
    if (b === undefined || b === null || b === '') {
      if (['hub', 'screen', 'modal', 'result'].includes(s.kind)) {
        w(`${s.id} (${s.kind}): back missing — what do Android Back / Esc do here?`);
      }
      continue;
    }
    if (!BACK_WORDS.has(b) && !g.byId.has(b)) {
      bad++;
      checks.fail('back', `${s.id}: back goes to unknown screen "${b}"`);
      continue;
    }
    if (b === 'none' && ['screen', 'modal'].includes(s.kind)) {
      w(`${s.id} (${s.kind}): back "none" — Back is ignored on a non-blocking ${s.kind}; close it or go to its parent`);
    }
    if (s.kind === 'hub' && b !== 'exit' && b !== 'none') {
      w(`${s.id} (hub): back "${b}" — Back on a hub should ask to exit`);
    }
  }
  if (!bad) checks.pass('back', 'Back / Esc defined on every screen');
}

function checkModalDepth(g, checks) {
  let best = [];
  const dfs = (path) => {
    if (path.length > best.length) best = path;
    for (const e of g.edges) {
      if (e.from === path[path.length - 1] && g.kind(e.to) === 'modal' && !path.includes(e.to)) dfs([...path, e.to]);
    }
  };
  for (const s of g.screens) if (s.kind === 'modal') dfs([s.id]);
  const chain = best.length > 1 ? `: ${best.join(' → ')}` : '';
  const msg = `modals stack ${best.length} deep${chain} (limit ${g.L.max_modal_depth})`;
  (best.length > g.L.max_modal_depth ? checks.fail : checks.pass).call(checks, 'modal_depth', msg);
}

function checkHubs(g, checks) {
  let bad = 0;
  const hubs = g.screens.filter((s) => s.kind === 'hub');
  const max = g.L.max_hub_destinations;
  for (const h of hubs) {
    const dest = [...new Set(g.edges.filter((e) => e.from === h.id && !e.auto).map((e) => e.to))];
    if (dest.length <= max) continue;
    bad++;
    checks.warn('hub', `${h.id}: ${dest.length} tap destinations (${dest.join(', ')}); limit ${max}`
      + ' — group or unlock them over time');
  }
  if (!bad) checks.pass('hub', hubs.length ? `${hubs.length} hub(s) within ${max} destinations` : 'no hub screen');
}

function checkUnlock(g, checks, reach) {
  let bad = 0, n = 0;
  for (const s of g.screens) {
    if (!s.unlock) continue;
    n++;
    let reached = s.unlock.reached;
    const by = s.unlock.by;
    if (reach && by !== undefined && Object.prototype.hasOwnProperty.call(reach, by)) {
      reached = reach[by] !== null && reach[by] !== undefined;
      line('REACH', `${s.id}: "${by}" ${reached ? `reached at ${reach[by]} min` : 'never reached'} (--reach)`);
    } else if (reach) line('REACH', `${s.id}: "${by}" is not in the --reach map`);
    if (reached !== false) continue;
    bad++;
    checks.warn('unlock', `${s.id}: unlocked by "${by ?? '?'}", beyond the horizon the economy/pacing model covers`
      + ` — the player won't see ${s.id}`);
  }
  const msg = n ? `${n} unlock-gated screen(s) reached inside the modelled horizon` : 'no unlock-gated screens';
  if (!bad) checks.pass('unlock', msg);
}

function checkLoop(g, checks) {
  const results = g.screens.filter((s) => s.kind === 'result').map((s) => s.id);
  for (const c of g.core) {
    for (const r of results) {
      const p1 = bfsPath(g, c, (id) => id === r, (id) => !['hub', 'result'].includes(g.kind(id)));
      const p2 = p1 && bfsPath(g, r, (id) => g.core.has(id), (id) => g.kind(id) === 'hub');
      if (p2) { checks.pass('loop', `core loop closes: ${[...p1, ...p2.slice(1)].join(' → ')}`); return; }
    }
  }
  checks.fail('loop', `no cycle core → result → (hub →)* core${results.length ? '' : ' (no result screen)'}`
    + ' — the player has no way to go round again');
}

// Runs every flow check into `checks` (a Checks or a scope). reach: { unlockName: minutes|null }.
export function checkFlow(raw, checks, { genre, reach = null, file = '' } = {}) {
  const model = stripDocKeys(raw);
  const { L, src } = flowLimits(model, genre);
  const g = build(model, L);
  line('FLOW', `${model.name ?? file}: ${g.screens.length} screens, ${g.raw.length} edges, start ${g.start ?? '?'};`
    + ` limits from ${src} (taps to core ${L.taps_to_core}, result to core ${L.result_to_core},`
    + ` modal depth ${L.max_modal_depth}, hub ${L.max_hub_destinations})`);
  if (!g.screens.length) {
    checks.fail('schema', 'no "screens" array');
    return { summary: 'empty', g, depth: new Map() };
  }
  const depth = depths(g);
  checkSchema(g, checks);
  checkReach(g, checks, depth);
  checkDeadEnds(g, checks);
  const t = checkTapsToCore(g, checks);
  checkResultToCore(g, checks);
  checkBack(g, checks);
  checkModalDepth(g, checks);
  checkHubs(g, checks);
  checkUnlock(g, checks, reach);
  checkLoop(g, checks);
  return { summary: `${g.screens.length} screens, ${t === null ? 'no path' : taps(t)} to core`, g, depth };
}

export function flowChart(r, opt, dir) {
  const m = { name: r.g.model.name, start: r.g.start, screens: r.g.screens, core: r.g.core, edges: r.g.nav };
  return renderFlow(m, r.depth, join(dir, 'flow.png'), { browser: opt.browser });
}

export async function run(opt) {
  const file = opt._[0];
  if (!file || !existsSync(file)) {
    die(EXIT.ARGS, 'usage: design flow <flow.json> [--genre g] [--reach reach.json]'
      + ' (template: templates/models/flow.example.json)');
  }
  const reach = opt.reach ? stripDocKeys(readJson(opt.reach)) : null;
  const checks = new Checks();
  const raw = readJson(file);
  const r = checkFlow(raw, checks, { genre: opt.genre, reach, file: basename(file) });
  if (!opt['no-chart']) {
    const res = flowChart(r, opt, outDir(opt, 'flow'));
    line(res.ok ? 'CHART' : 'WARN', res.ok ? res.png : `chart not rendered (${res.why})`);
  }
  return checks.finish(r.summary);
}
