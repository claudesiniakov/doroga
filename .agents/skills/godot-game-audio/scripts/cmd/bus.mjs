// bus: the project's audio bus layout.
//   audio bus init [--replace-limiter]   add missing buses (Music, SFX, UI, Voice, Ambience by profile), a
//                                        HardLimiter last on Master (ceiling = true peak target - 0.3 dB) and a
//                                        sidechain compressor ducking Music under Voice. Never deletes buses or
//                                        effects; backs the old layout up first.
//   audio bus check                      layout rules + every scene AudioStreamPlayer with its bus (no bus = Master)
import { existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { EXIT, die, say, posix, writeJson, readJson, Checks, timestamp } from '../lib/util.mjs';
import { requireProject, loadProfile, resToAbs, workDir } from '../lib/project.mjs';
import { prepareProject, runTool } from '../lib/godot.mjs';
import { scenePlayers, codePlayers } from '../lib/scan.mjs';

export function busSpec(profile, opt = {}) {
  const b = profile.buses ?? {};
  return {
    list: b.list ?? ['Music', 'SFX', 'UI', 'Voice', 'Ambience'],
    limiter: b.limiter !== false,
    ceiling_db: Math.round(((profile.loudness?.true_peak_dbtp ?? -1) - 0.3) * 10) / 10,
    duck: b.duck ?? null,
    replace_limiter: !!opt['replace-limiter'],
  };
}

// Node-side: scene players routed to Master (no bus) or to a bus that does not exist.
export function playerChecks(root, buses, checks) {
  const players = scenePlayers(root);
  for (const p of players) {
    const bus = p.bus ?? 'Master';
    if (bus === 'Master') checks.fail('master_player', `${p.res} ${p.node} (${p.type}) plays on Master: bypasses the Music/SFX volume sliders and ducking (set bus)`);
    else if (buses && !buses.includes(bus)) checks.fail('missing_bus', `${p.res} ${p.node} uses bus "${bus}" which is not in the layout (it silently falls back to Master)`);
  }
  for (const c of codePlayers(root)) checks.note('code_player', `${c.res}: creates ${c.created} player(s) in code, ${c.busAssignments} bus assignment(s) - check they do not default to Master (or use AudioKit.play)`);
  return players;
}

export async function run(opt) {
  const sub = opt._[0] ?? 'check';
  if (!['init', 'check'].includes(sub)) die(EXIT.ARGS, 'usage: audio bus init [--replace-limiter] | check');
  const info = requireProject(opt);
  const { profile } = loadProfile(info.root, opt.profile);
  const { godot } = prepareProject(info, opt);
  const spec = busSpec(profile, opt);
  const specFile = workDir(info.root, 'bus_spec.json');
  const report = workDir(info.root, 'bus_report.json');
  writeJson(specFile, spec);
  const layoutAbs = resToAbs(info.root, info.busLayout);
  if (sub === 'init' && existsSync(layoutAbs)) {
    const bk = workDir(info.root, 'backup');
    mkdirSync(bk, { recursive: true });
    const to = join(bk, `${basename(layoutAbs, '.tres')}.${timestamp()}.tres`);
    copyFileSync(layoutAbs, to);
    say(`AUDIO backup ${to}`);
  }
  const r = await runTool(godot, info.root, 'bus', ['--mode', sub, '--spec', posix(specFile), '--layout', info.busLayout, '--out', posix(report)]);
  const checks = new Checks({ echo: true });
  for (const l of r.lines) {
    const m = l.match(/^AUDIO CHECK (PASS|WARN|FAIL|NOTE)\s+(\w+): (.*)$/);
    if (m) checks.items.push({ level: m[1], id: m[2], msg: m[3] });
  }
  if (r.code === 1 || r.code === 4) checks.fail('engine', `bus.gd exit ${r.code} ${r.engineErrors.slice(0, 2).join(' | ')}`);
  const rep = readJson(report, { buses: [] });
  playerChecks(info.root, rep.buses.map((b) => b.name), checks);
  return checks.finish(`bus ${sub} (${rep.buses.length} buses)`);
}
