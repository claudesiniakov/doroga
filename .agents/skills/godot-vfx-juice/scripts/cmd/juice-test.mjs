// juice-test: test stand for the Juice runtime with the project's numbers (headless, real time).
//   fx juice-test [--preset light|medium|heavy] [--trauma 0.4 --frames 6] [--2d]
//   fx juice-test --hitstop-fn res://path/to/script.gd:method [--fn-arg 6]   (the project's OWN hitstop)
// Checks: shake peak within the trauma^2 limit and decay time, camera restored, hitstop duration and
// time_scale during/after, overlap / pause / scene change / external time_scale changes, accessibility
// scales, hit-flash install/restore and the <= 3 per second limit. Chart: offset, trauma, time_scale.
import { EXIT, line, readJson, posix } from '../lib/util.mjs';
import { prepare, tool, outDir } from '../lib/ctx.mjs';
import { renderCharts } from '../lib/chart.mjs';

export async function run(opt) {
  const ctx = await prepare(opt);
  const dir = outDir(ctx, 'juice_test', String(opt.preset ?? (opt['hitstop-fn'] ? 'custom' : 'medium')));
  const args = ['--out', dir];
  for (const k of ['preset', 'trauma', 'frames', 'hitstop-fn', 'fn-arg']) if (opt[k] !== undefined && opt[k] !== true) args.push(`--${k}`, String(opt[k]));
  if (opt['2d']) args.push('--2d');
  const r = await tool(ctx, 'juice_test', args, { opt, timeoutMs: 120000, echo: false });
  for (const e of r.engineErrors) line('GODOT', e);
  for (const l of r.lines) if (!l.startsWith('FX RESULT')) console.log(l);
  const data = readJson(`${dir}/juice_test.json`, null);
  const cv = data?.curve;
  if (cv && cv.t?.length) {
    const pts = (k) => cv.t.map((t, i) => [t, cv[k][i]]);
    const unit = opt['2d'] ? 'px' : 'deg';
    const panels = [
      { title: `Camera shake offset (${opt['2d'] ? 'Camera2D.offset px' : 'yaw / pitch / roll degrees'})`, xLabel: 'real time, s', yLabel: unit,
        series: [{ name: opt['2d'] ? 'x' : 'yaw', points: pts('x') }, { name: opt['2d'] ? 'y' : 'pitch', points: pts('y') }, ...(opt['2d'] ? [] : [{ name: 'roll', points: pts('roll') }])] },
      { title: 'Trauma (linear decay) and Engine.time_scale (hitstop)', xLabel: 'real time, s', yMin: 0, yMax: 1.05,
        series: [{ name: 'trauma', points: pts('trauma') }, { name: 'shake = trauma^2', points: cv.t.map((t, i) => [t, cv.trauma[i] ** 2]), dash: true }, { name: 'time_scale', points: pts('time_scale'), type: 'step' }] },
    ];
    const png = `${dir}/juice_test.png`;
    const res = renderCharts(panels, png, { title: `juice-test ${opt.preset ?? 'medium'} ${opt['2d'] ? '2D' : '3D'}`, cols: 1, w: 820, h: 280 });
    line('SHEET', res.ok ? posix(res.png) : `${posix(res.html)} (${res.why})`);
  }
  const result = r.lines.find((l) => l.startsWith('FX RESULT'));
  if (result) console.log(result); else line('RESULT', 'FAIL juice-test: the tool crashed (see .godot/juice_kit/logs/juice_test.log)');
  return r.code;
}
