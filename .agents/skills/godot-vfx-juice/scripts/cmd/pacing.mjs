// pacing: frame pacing of REAL play as shipped, from a JuiceFrameLog (fps cap and vsync as the player has them).
//   fx pacing <frames.jsonl> [--cap 30] [--skip 2] [--max-hitches 2] [--slower K] [--json <out.json>] [--where "phone"]
// A bench that lifts the cap and turns vsync off measures another game: average fps hides the doubled frames a
// player feels as stutter. Reports p50/p95/p99/max frame time, hitches (> 1.5x the frame budget) per minute,
// uneven pacing (frames off the budget by > 25%) and the worst frame around each mark (fight start, zone change,
// town, cutscene). Thresholds: p99 <= 1.5x budget, hitches/min <= --max-hitches, every mark window <= 3x budget.
// Work (0.2.1): rows with w (main-thread physics + process ms), c (render CPU ms) and g (GPU ms) show how much of
// the budget each frame used, which a cap hides. --slower K projects them onto a device K times slower (a laptop log
// judging a phone, an estimate): a frame whose CPU (w + c) x K exceeds 1.5x budget counts as a projected hitch;
// p99 of CPU x K must fit the budget. GPU time is reported but not projected: under a cap a desktop GPU drops its
// clocks and the same frame reads 3-5x longer (Wanderer: 1.6 ms uncapped, 7 ms at 30 fps) - judge the GPU by an
// uncapped bench. The worst work spikes are listed with the nearest mark - they are what to spread over frames.
import { line, EXIT, writeJson, num, fmt } from '../lib/util.mjs';
import { readFrameLog, pct, capOf } from '../lib/framelog.mjs';

export async function run(opt) {
  const file = String(opt._?.[0] ?? opt.log ?? '');
  const { meta, frames, marks, seconds } = readFrameLog(file, { skip: num(opt.skip, 2) });
  const cap = capOf(opt, meta, frames);
  const budget = 1000 / cap;
  const ms = frames.map((f) => f.ms);
  const sorted = [...ms].sort((a, b) => a - b);
  const hitch = budget * 1.5;
  const hitches = ms.filter((m) => m > hitch).length;
  const perMin = hitches / (seconds / 60);
  const uneven = ms.filter((m) => Math.abs(m - budget) > budget * 0.25).length / ms.length;
  const res = {
    where: String(opt.where ?? `${meta.os ?? '?'} ${meta.model ?? ''}`.trim()), cap, vsync: meta.vsync,
    frames: ms.length, seconds: Number(fmt(seconds, 1)), p50_ms: pct(sorted, 0.5), p95_ms: pct(sorted, 0.95),
    p99_ms: pct(sorted, 0.99), max_ms: sorted.at(-1), hitches, hitches_per_min: Number(fmt(perMin, 2)),
    uneven_share: Number(fmt(uneven, 3)), marks: [],
  };
  line('PACING', `${res.where}: cap ${cap} fps (budget ${fmt(budget, 1)} ms), vsync ${meta.vsync ?? '?'}, ${res.frames} frames / ${res.seconds} s`);
  line('PACING', `p50 ${fmt(res.p50_ms, 1)} · p95 ${fmt(res.p95_ms, 1)} · p99 ${fmt(res.p99_ms, 1)} · max ${fmt(res.max_ms, 1)} ms · hitches > ${fmt(hitch, 0)} ms: ${hitches} (${fmt(perMin, 1)}/min) · uneven ${fmt(uneven * 100, 1)}%`);
  let fail = 0;
  let warn = 0;
  const check = (ok, id, msg, soft = false) => {
    line('CHECK', `${ok ? 'PASS' : soft ? 'WARN' : 'FAIL'} ${id}: ${msg}`);
    if (!ok) soft ? warn++ : fail++;
  };
  check(res.p99_ms <= budget * 1.5, 'p99', `${fmt(res.p99_ms, 1)} ms (<= ${fmt(budget * 1.5, 1)})`);
  check(perMin <= num(opt['max-hitches'], 2), 'hitches', `${fmt(perMin, 1)}/min (<= ${num(opt['max-hitches'], 2)})`);
  check(uneven <= 0.1, 'uneven', `${fmt(uneven * 100, 1)}% of frames off the ${fmt(budget, 1)} ms budget by > 25% (<= 10%): judder even at a good average`, true);
  workChecks(frames, marks, budget, opt, res, check);
  for (const m of marks) {
    const win = frames.filter((f) => f.t >= m.t - 0.2 && f.t <= m.t + 1.0);
    const worst = win.reduce((a, f) => Math.max(a, f.ms), 0);
    res.marks.push({ mark: m.mark, t: m.t, worst_ms: worst });
    check(worst <= budget * 3, `mark ${m.mark}`, `worst frame ${fmt(worst, 1)} ms at ${fmt(m.t, 1)} s (<= ${fmt(budget * 3, 0)})`);
  }
  // json is a boolean flag of fx.mjs: `--json out.json` leaves the path as the second positional (0.2.1 fix)
  const out = opt.json === true ? opt._?.[1] : opt.json;
  if (out) { writeJson(String(out), res); line('JSON', String(out).replace(/\\/g, '/')); }
  line('RESULT', `${fail ? 'FAIL' : warn ? 'WARN' : 'PASS'} pacing ${res.where}: p99 ${fmt(res.p99_ms, 1)} ms, ${fmt(perMin, 1)} hitches/min`);
  return fail ? EXIT.CHECKS : EXIT.OK;
}

/** Work per frame (w CPU, g GPU): p99 and spikes, projected onto a device --slower K times slower. */
function workChecks(frames, marks, budget, opt, res, check) {
  const rows = frames.filter((f) => typeof f.w === 'number');
  if (!rows.length) return;
  const work = (f) => f.w + (f.c ?? 0);
  const sorted = rows.map(work).sort((a, b) => a - b);
  const k = num(opt.slower, 1);
  const near = (t) => marks.reduce((a, m) => (m.t <= t + 0.05 && (!a || m.t > a.t) ? m : a), null);
  const spikes = [...rows].sort((a, b) => work(b) - work(a)).slice(0, 5)
    .map((f) => ({ t: f.t, cpu_ms: f.w + (f.c ?? 0), gpu_ms: f.g ?? 0, pipelines: f.pc ?? 0, after: near(f.t)?.mark ?? '-' }));
  const hitch = budget * 1.5;
  const projected = rows.filter((f) => work(f) * k > hitch).length;
  const perMin = projected / (Math.max(rows.at(-1).t - rows[0].t, 1) / 60);
  res.work = { slower: k, p50_ms: pct(sorted, 0.5), p99_ms: pct(sorted, 0.99), max_ms: sorted.at(-1),
    projected_hitches_per_min: Number(fmt(perMin, 2)), spikes };
  const gpu = rows.map((f) => f.g ?? 0).sort((a, b) => a - b);
  res.work_gpu = { p50_ms: pct(gpu, 0.5), p99_ms: pct(gpu, 0.99) };
  line('WORK', `GPU p50 ${fmt(res.work_gpu.p50_ms, 2)} · p99 ${fmt(res.work_gpu.p99_ms, 2)} ms (inflated under a cap by GPU power saving; judge the GPU by an uncapped bench)`);
  line('WORK', `CPU (main + render) per frame: p50 ${fmt(res.work.p50_ms, 2)} · p99 ${fmt(res.work.p99_ms, 2)} · max ${fmt(res.work.max_ms, 1)} ms; headroom ${fmt(budget / Math.max(res.work.p99_ms, 0.01), 1)}x at p99`);
  for (const s of spikes) line('SPIKE', `${fmt(s.t, 2)} s: cpu ${fmt(s.cpu_ms, 1)} ms, gpu ${fmt(s.gpu_ms, 1)} ms${s.pipelines ? `, ${s.pipelines} pipeline(s) compiled` : ''} (after mark ${s.after})`);
  const slow = frames.filter((f) => f.ms > budget * 1.5);
  for (const f of slow.slice(0, 8)) {
    const stall = f.w !== undefined && f.w + (f.c ?? 0) < f.ms / 3;
    const why = f.pc ? `, ${f.pc} pipeline(s) compiled - warm them up`
      : stall ? ' - not the CPU work of scripts: render/driver stall or loading' : '';
    line('HITCH', `${fmt(f.t, 2)} s: ${fmt(f.ms, 0)} ms frame, cpu ${fmt(f.w ?? 0, 1)} ms${why} (after mark ${near(f.t)?.mark ?? '-'})`);
  }
  if (k > 1) {
    check(res.work.p99_ms * k <= budget, 'work_p99', `p99 work ${fmt(res.work.p99_ms, 1)} ms x${k} = ${fmt(res.work.p99_ms * k, 1)} ms (<= ${fmt(budget, 1)}) - estimate for a device ${k}x slower`);
    check(perMin <= num(opt['max-hitches'], 2), 'work_spikes', `${projected} frame(s) would exceed ${fmt(hitch, 0)} ms at x${k}: ${fmt(perMin, 1)}/min (<= ${num(opt['max-hitches'], 2)}) - spread the spikes over frames`);
  }
}
