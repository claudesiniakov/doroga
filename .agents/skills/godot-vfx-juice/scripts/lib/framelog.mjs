// framelog.mjs - reads a JuiceFrameLog JSONL (godot-addon/juice_kit/runtime/frame_log.gd): frames, marks, meta.
import { readFileSync, existsSync } from 'node:fs';
import { die, EXIT } from './util.mjs';

export function readFrameLog(path, { skip = 2 } = {}) {
  if (!path || !existsSync(path)) die(EXIT.ARGS, `no frame log at ${path} (JuiceFrameLog.start("user://frames.jsonl"))`);
  let meta = {};
  let cap = 0;
  const frames = [];
  const marks = [];
  // The first frame row times the whole boot (ms ~ t * 1000): never a frame the player sees as a hitch
  // (Wanderer: a 3307 ms "stall" when the run started after --skip)
  let first = true;
  for (const l of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!l.trim()) continue;
    let o;
    try { o = JSON.parse(l); } catch { continue; }
    if (o.meta) meta = o.meta;
    else if (typeof o.cap === 'number') { if (o.cap > 0 || cap === 0) cap = o.cap; }
    else if (o.mark) marks.push(o);
    else if (typeof o.ms === 'number') {
      if (first) { first = false; continue; }
      if (o.t >= skip) frames.push(o);
    }
  }
  if (frames.length < 30) die(EXIT.ARGS, `${path}: only ${frames.length} frames after the first ${skip} s`);
  if (cap > 0) meta = { ...meta, cap };
  return { meta, frames, marks, seconds: frames.at(-1).t - frames[0].t };
}

export function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

/** The fps cap the player has: --cap, else the last cap the game set ({cap} rows), else the meta max_fps, else the
 * median frame snapped to a common refresh (a log started before the render settings set the cap said 0). */
export function capOf(opt, meta, frames = []) {
  if (opt.cap !== undefined && opt.cap !== true) return Number(opt.cap);
  if (meta.cap > 0) return meta.cap;
  if (meta.max_fps > 0) return meta.max_fps;
  if (frames.length) {
    const ms = frames.map((f) => f.ms).sort((a, b) => a - b);
    const fps = 1000 / ms[Math.floor(ms.length / 2)];
    return [30, 60, 90, 120, 144].reduce((a, b) => (Math.abs(b - fps) < Math.abs(a - fps) ? b : a));
  }
  return 60;
}
