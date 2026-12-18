import { KBM, loadKbm } from './kbm';
import { maskEmail } from './email-mask';
import {
  calcNextKaskoPrice, calcKaskoAggregateLimit, getTowPrice,
  secondsPerDayForPace, daysPerSecondForPace, chargePerKmForPace,
} from './drive-rules';
import * as THREE from 'three';
import type { DriveScene } from './drive';
import type { GarageScene } from './garage';
import type { Renderer } from './render';
import type { GameAudio } from './audio';
import type { Input } from './input';
import { TrafficAssets } from './traffic-models';

/** Детерминированные кадры для автоматических снимков (scripts/shot.mjs). */
export async function runShot(kind: string, ctx: {
  renderer: Renderer; garage: GarageScene; drive: DriveScene; audio?: GameAudio; input?: Input; frame: (dt: number) => void;
  startDrive: (skip?: boolean, s?: number) => Promise<void>; enterGarage: () => void;
  setTestWallet?: (coins: number) => void;
  openTestRenewal?: (nextYear: number, coins?: number, health?: number, prevHadKasko?: boolean, crashYears?: number) => void;
  showUiState?: (id: string) => Promise<void>;
}) {
  const p = new URLSearchParams(location.search);
  const steps = Number(p.get('steps') || 90);
  if (kind === 'ui') {
    const initial = p.get('screen') || 'garage_insurance';
    if (ctx.showUiState) {
      (window as any).__showUiState = async (id: string) => {
        await ctx.showUiState!(id);
      };
      await ctx.showUiState(initial);
    }
    (window as any).__ready = true;
    return;
  }
  if (kind === 'sim') (ctx.drive.world.constructor as any).stats = { base: [], scatter: [], far: [] };
  if (kind === 'nanall') {
    const d = ctx.drive, out: string[] = [];
    let t = 0;
    for (const at of [500, 1500, 4000, 6800, 8500, 11000]) {
      await ctx.startDrive(true, at);
      for (let i = 0; i < 260; i++) { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t); }
      let zero = 0, nan = 0;
      d.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        const n = m.isMesh ? m.geometry?.getAttribute('normal') : null;
        if (n) for (let k = 0; k < n.count; k++) { const q = n.getX(k) ** 2 + n.getY(k) ** 2 + n.getZ(k) ** 2; if (!Number.isFinite(q)) nan++; else if (q < 1e-10) zero++; }
      });
      out.push(`${at}м ${d.world.path.biomes.segmentAt(at).id}: нулевых ${zero}, NaN ${nan}`);
    }
    console.warn('NANALL ' + out.join(' | '));
  } else if (kind === 'nan') {
    const d = ctx.drive;
    await ctx.startDrive(true, 30);
    const ex = d.world.path.nextExit(0, 'repair');
    d.s = ex.s0 - 150;
    let t = 0;
    for (let i = 0; i < 200; i++) { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t); }
    let nanN = 0, zeroN = 0, nanP = 0, meshes = 0;
    d.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      meshes++;
      const n = m.geometry.getAttribute('normal'), p2 = m.geometry.getAttribute('position');
      let zHere = 0;
      if (n) for (let k = 0; k < n.count; k++) {
        const x = n.getX(k), y = n.getY(k), z = n.getZ(k);
        if (!Number.isFinite(x + y + z)) nanN++; else if (x * x + y * y + z * z < 1e-10) { zeroN++; zHere++; }
      }
      if (zHere) {
        const mat = m.material as any;
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox!;
        let ex = '';
        for (let k = 0; k < n.count && !ex; k++) if (n.getX(k) ** 2 + n.getY(k) ** 2 + n.getZ(k) ** 2 < 1e-10) ex = `${p2.getX(k).toFixed(2)},${p2.getY(k).toFixed(2)},${p2.getZ(k).toFixed(2)}`;
        console.warn('ZERO', zHere, n.count, 'map', !!mat.map, 'vc', !!mat.vertexColors, 'rough', mat.roughness, 'metal', mat.metalness, 'size', bb.max.clone().sub(bb.min).toArray().map((v: number) => v.toFixed(1)).join('x'), 'pos', ex, 'attrs', Object.keys(m.geometry.attributes).join(','));
      }
      if (p2) for (let k = 0; k < p2.count; k++) if (!Number.isFinite(p2.getX(k) + p2.getY(k) + p2.getZ(k))) nanP++;
    });
    // удар на 220 км/ч: наибольший наклон кузова
    d.s = ex.sEnd + 400; d.v = 61; d.lastV = 61;
    let maxPitch = 0, maxRoll = 0;
    (d as any).crash({ severity: 1, side: false });
    d.v = 27;
    for (let i = 0; i < 120; i++) { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t); maxPitch = Math.max(maxPitch, Math.abs((d as any).pitch)); maxRoll = Math.max(maxRoll, Math.abs((d as any).roll)); }
    {
      const A = d.traffic.assets as any;
      const zc = (g: THREE.BufferGeometry) => { const n = g.getAttribute('normal'); let z = 0; for (let k = 0; k < n.count; k++) if (n.getX(k) ** 2 + n.getY(k) ** 2 + n.getZ(k) ** 2 < 1e-10) z++; return z; };
      const out: string[] = [];
      for (const k of ['sedan', 'truck', 'van', 'tow', 'limo', 'classic']) {
        const t = A[k];
        for (const [key, g] of t.parts) { const z = zc(g); if (z) out.push(`${k}.${key}:${z}/${g.getAttribute('normal').count}`); }
        for (const key of ['tail', 'blinkL', 'blinkR']) { const z = zc(t[key]); if (z) out.push(`${k}.${key}:${z}`); }
        t.axles.forEach((a: any, i: number) => { const z = zc(a.rubber) + zc(a.rim); if (z) out.push(`${k}.axle${i}:${z}`); });
      }
      console.warn('ZEROPARTS', out.join(' '));
    }
    console.warn('NAN', JSON.stringify({ meshes, nanN, zeroN, nanP, maxPitchDeg: (maxPitch * 57.3).toFixed(1), maxRollDeg: (maxRoll * 57.3).toFixed(1) }));
  } else if (kind === 'exitsim') {
    const d = ctx.drive, log: string[] = [];
    let t = 0;
    for (const kind2 of ['repair'] as const) {
      for (const kmh of [90, 130, 170, 200]) {
        await ctx.startDrive(true, 30);
        d.policeS = null; d.fuel = 100; d.traffic.clear();
        const ex = d.world.path.nextExit(0, kind2);
        d.s = ex.s0 - 300; d.v = kmh / 3.6;
        let shiftStage = 0, result = 'проехал мимо';
        const t0 = t;
        while (t - t0 < 60) {
          t += 1 / 60;
          let sh = 0;
          if (d.exitOpen && d.phase === 'drive') {
            if (shiftStage === 0) { sh = 1; shiftStage = 1; }
            else if (shiftStage === 1) { sh = 1; shiftStage = 2; }
          }
          if (d.phase === 'drive' && shiftStage === 0) d.v = kmh / 3.6;
          d.update(1 / 60, { throttle: d.phase === 'drive' ? 1 : 0, brake: 0, laneShift: sh }, t);
          if (d.phase === 'refuel') { result = `встал у бокса (${(ex.sStop - d.s).toFixed(1)} м)`; break; }
          if (d.s > ex.sEnd + 20) break;
        }
        log.push(`${kind2} ${kmh} км/ч: ${result}`);
      }
    }
    console.warn('EXITSIM ' + log.join(' | '));
  } else if (kind === 'police') {
    ctx.setTestWallet?.(80);
    const d = ctx.drive, log: string[] = [];
    const osago = document.getElementById('insOsago')!;
    // с ОСАГО — патруля нет ни в одном заезде
    if (!osago.classList.contains('on')) osago.click();
    let withOsago = 0;
    for (let k = 0; k < 30; k++) { await ctx.startDrive(true, 300); if (d.policeS !== null) withOsago++; }
    log.push(`с ОСАГО: патрулей в 30 заездах = ${withOsago}`);
    osago.click(); // снять ОСАГО
    let without = 0;
    for (let k = 0; k < 30; k++) { await ctx.startDrive(true, 300); if (d.policeS !== null) without++; }
    log.push(`без ОСАГО: патрулей в 30 заездах = ${without}`);
    await ctx.startDrive(true, 300);
    d.policeS = d.s + 160;
    const c0 = d.coins;
    let t = 0;
    const step = () => {
      t += 1 / 60;
      const rel = d.policeS === null ? 0 : d.s - d.policeS;
      const shift = d.phase === 'drive' && rel > -80 && d.lane !== 4 ? 1 : 0;
      const brk = d.phase === 'drive' && rel >= -34 && rel <= -8 ? 1 : 0;
      d.update(1 / 60, { throttle: 0, brake: brk, laneShift: shift }, t);
    };
    while (d.phase !== 'protocol' && t < 60) step();
    const car = (d.scene.getObjectByName('car') as THREE.Object3D).position;
    const pf = d.world.path.frame(d.policeS!);
    log.push(`остановка: phase=${d.phase}, до патруля ${(d.policeS! - d.s).toFixed(1)} м, обочина d=${d.d.toFixed(2)}, списано ${c0 - d.coins}, протокол=${document.getElementById('protocol')!.classList.contains('show')}, видно патруль=${car.distanceTo(pf.pos) < 20}`);
    ctx.frame(1 / 60);
    if (p.get('stay')) { (window as any).__ready = true; return; }
    (document.getElementById('prSign') as HTMLElement).click();
    for (let i = 0; i < 60 * 12; i++) step();
    log.push(`после: phase=${d.phase}, полоса ${d.lane}, ${(d.v * 3.6).toFixed(0)} км/ч`);
    const c1 = d.coins;
    d.policeS = d.s + 400;   // повторная попытка в том же заезде
    for (let i = 0; i < 60 * 30; i++) step();
    log.push(`повторно в том же заезде: phase=${d.phase}, списано ${c1 - d.coins}`);
    console.warn('POLICE ' + log.join(' | '));
  } else if (kind === 'policestopdemo') {
    const d = ctx.drive;
    const mode = (p.get('mode') || 'front') as 'rear' | 'front' | 'miss' | 'banner';
    const winter = p.get('winter') === '1';
    const hideUi = p.get('hideui') === '1';
    const stay = p.get('stay') === '1';
    await ctx.startDrive(true, 420);
    (d as any).policeDays = [];
    d.setSnow(winter);
    d.traffic.clear();
    const ps = d.s + (mode === 'rear' ? 115 : mode === 'front' ? 95 : mode === 'banner' ? 150 : 85);
    d.policeS = ps;
    d.chase.offered = false;
    d.v = mode === 'rear' ? 24 : mode === 'front' ? 26 : mode === 'banner' ? 61 : 34;
    d.lane = 1;
    d.d = 3.5;
    if (ctx.input) ctx.input.enabled = true;
    const tapRight = () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
    };
    const setBrakeKey = (down: boolean) => {
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: 'ArrowDown' }));
    };
    let shiftedToShoulder = false;
    let brakeHeld = false;
    let demoT = 0;
    let phaseDoneT = 0;
    for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
    const loop = () => {
      demoT += 1 / 60;
      const rel = d.policeS === null ? 999 : d.s - d.policeS;
      if (mode === 'rear') {
        if (!shiftedToShoulder && rel > -68 && d.phase === 'drive') { shiftedToShoulder = true; tapRight(); }
        if (!brakeHeld && rel > -21 && d.phase === 'drive' && d.onRightShoulder) { brakeHeld = true; setBrakeKey(true); }
      } else if (mode === 'front') {
        if (!shiftedToShoulder && rel > 18 && d.phase === 'drive') { shiftedToShoulder = true; tapRight(); }
        if (!brakeHeld && rel > 46 && d.phase === 'drive' && d.onRightShoulder) { brakeHeld = true; setBrakeKey(true); }
      }
      if (brakeHeld && d.phase !== 'drive') { brakeHeld = false; setBrakeKey(false); }
      ctx.frame(1 / 60);
      if (hideUi && (d.phase === 'protocol' || d.phase === 'caught')) {
        for (const id of ['protocol', 'policeCheck', 'policeOk', 'caught']) document.getElementById(id)?.classList.remove('show');
      }
      if (stay && mode === 'rear' && d.policeZoneState === 'in_zone_brake') {
        (window as any).__ready = true;
        return;
      }
      if (d.phase === 'protocol' || (mode === 'miss' && d.chase.active)) {
        phaseDoneT += 1 / 60;
        if (phaseDoneT > 2.2) (window as any).__demoDone = true;
      }
      if (demoT < 18) requestAnimationFrame(loop);
      else (window as any).__demoDone = true;
    };
    (window as any).__demoState = () => ({
      mode,
      phase: d.phase,
      zone: d.policeZoneState,
      s: Number(d.s.toFixed(1)),
      policeS: d.policeS === null ? null : Number(d.policeS.toFixed(1)),
      v: Number(d.v.toFixed(1)),
      chase: d.chase.active,
      pullUp: { ...(d as any).dpsPullUp },
      done: Boolean((window as any).__demoDone),
    });
    if (stay) {
      await new Promise<void>((resolveStay) => {
        const stepStay = () => {
          demoT += 1 / 60;
          const rel = d.policeS === null ? 999 : d.s - d.policeS;
          if (mode === 'rear' && !shiftedToShoulder && rel > -68 && d.phase === 'drive') { shiftedToShoulder = true; tapRight(); }
          ctx.frame(1 / 60);
          const hitStay = mode === 'rear'
            ? (d.policeZoneState === 'in_zone_brake' && rel > -17)
            : mode === 'banner'
              ? Boolean(document.getElementById('banner')?.classList.contains('on'))
              : (rel > -32);
          if (hitStay || demoT > 8) {
            resolveStay();
            return;
          }
          requestAnimationFrame(stepStay);
        };
        requestAnimationFrame(stepStay);
      });
      (window as any).__ready = true;
      return;
    }
    (window as any).__ready = true;
    requestAnimationFrame(loop);
  } else if (kind === 'policedemo') {
    const d = ctx.drive;
    await ctx.startDrive(true, 420);
    d.setSnow(false);
    d.traffic.clear();
    const ps = d.s + 78;
    d.policeS = ps;
    d.v = 26;
    d.lane = 1;
    d.d = 3.5;
    d.stopAtPolice();
    // Подогреем пару кадров, чтобы патруль и инспектор точно встали в сцену
    for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
    if (p.get('closeup') === '1') {
      // Доводим до полной остановки protocol и наводим камеру крупно на инспектора ДПС у патрульного седана
      let guard = 0;
      while (d.phase !== 'protocol' && guard++ < 600) ctx.frame(1 / 60);
      for (let i = 0; i < 40; i++) ctx.frame(1 / 60);
      const policeRoot = (d as any).police?.vis?.root as THREE.Object3D | undefined;
      const officer = (d as any).police?.officer as THREE.Object3D | undefined;
      if (policeRoot && officer) {
        policeRoot.updateMatrixWorld(true);
        const op = new THREE.Vector3();
        officer.getWorldPosition(op);
        const pf = d.world.path.frame(ps);
        d.camera.position.copy(op).addScaledVector(pf.fwd, -3.1).addScaledVector(pf.right, -1.65).addScaledVector(pf.up, 1.38);
        d.camera.lookAt(op.x, op.y + 1.08, op.z);
        d.camera.fov = 40;
        d.camera.updateProjectionMatrix();
        for (const id of ['protocol', 'policeCheck', 'policeOk', 'hud']) document.getElementById(id)?.classList.remove('show');
        ctx.renderer.render(d.scene, d.camera, 1.0);
      }
      (window as any).__ready = true;
      return;
    }
    const stats = {
      minOfficerClearanceM: 999,
      minPatrolClearanceM: 999,
      dAtPatrolRearM: 999,
      dAtOfficerM: 999,
      leftProtocol: false,
      done: false,
    };
    (window as any).__policeStats = stats;
    (window as any).__policePhase = () => d.phase;
    (window as any).__leavePoliceNow = () => {
      const btn = document.getElementById('prSign') as HTMLElement | null;
      if (btn && document.getElementById('protocol')?.classList.contains('show')) {
        btn.click();
      } else {
        for (const id of ['protocol', 'policeCheck', 'policeOk']) document.getElementById(id)?.classList.remove('show');
        d.leavePolice();
      }
      stats.leftProtocol = true;
    };
    const carObj = d.scene.getObjectByName('car') as THREE.Object3D;
    const carPos = new THREE.Vector3();
    const offPos = new THREE.Vector3();
    const patPos = new THREE.Vector3();
    const loop = () => {
      // Держим дорогу чистой от случайного трафика во время демо-выезда, чтобы не мешать замеру объезда патруля
      if (d.phase === 'policeOut') d.traffic.clear();
      ctx.frame(1 / 60);
      if (d.phase === 'protocol' && p.get('hideui') === '1') {
        for (const id of ['protocol', 'policeCheck', 'policeOk']) document.getElementById(id)?.classList.remove('show');
      }
      const pol = (d as any).police;
      if (stats.leftProtocol && pol?.vis?.root && pol?.officer && carObj) {
        carObj.getWorldPosition(carPos);
        pol.officer.getWorldPosition(offPos);
        pol.vis.root.getWorldPosition(patPos);
        const dOff = Math.hypot(carPos.x - offPos.x, carPos.z - offPos.z);
        const dPat = Math.hypot(carPos.x - patPos.x, carPos.z - patPos.z);
        if (dOff < stats.minOfficerClearanceM) stats.minOfficerClearanceM = Number(dOff.toFixed(2));
        if (dPat < stats.minPatrolClearanceM) stats.minPatrolClearanceM = Number(dPat.toFixed(2));
        if (Math.abs(d.s - (ps - 4.15)) < 0.8) stats.dAtOfficerM = Number(d.d.toFixed(2));
        if (Math.abs(d.s - (ps - 2.48)) < 0.8) stats.dAtPatrolRearM = Number(d.d.toFixed(2));
        if (d.s > ps + 28) stats.done = true;
      }
      requestAnimationFrame(loop);
    };
    (window as any).__ready = true;
    requestAnimationFrame(loop);
    return;
  } else if (kind === 'kbmtest') {
    ctx.setTestWallet?.(100);
    // Досрочный перезапуск: без ДТП с ОСАГО → с 2 ДТП с ОСАГО → с 3 ДТП без ОСАГО.
    localStorage.removeItem('doroga.kbm');
    const log: string[] = [];
    const cls = () => KBM[loadKbm()].cls + ' (ОСАГО ' + document.getElementById('osagoPrice')!.textContent + ')';
    log.push('старт: класс ' + cls());
    const osago = document.getElementById('insOsago')!;
    if (osago.classList.contains('on')) osago.click();
    document.getElementById('kbmLink')!.click();
    log.push(`окно КБМ: ${document.getElementById('kbm')!.classList.contains('show')}, подсвечен класс ${document.querySelector('#kbmBody tr.cur td')!.textContent}`);
    document.getElementById('kbmClose')!.click();
    osago.click();
    for (const [crashes, withOsago] of [[0, true], [2, true], [3, false]] as const) {
      if (osago.classList.contains('on') !== withOsago) osago.click();
      await ctx.startDrive(true, 300);
      log.push(`заезд: ОСАГО=${withOsago}, взнос ${ctx.drive.insurance.osago ? ctx.drive.insurance.osagoPrice : 0}, монет на старте ${ctx.drive.coins}`);
      ctx.drive.crashes = crashes;
      await ctx.startDrive(true, 30);
      log.push(`  ДТП ${crashes} → класс ${cls()}`);
    }
    console.warn('KBM ' + log.join(' | '));
  } else if (kind === 'blink') {
    // левый поворотник должен быть слева по ходу: проверяем в мировых координатах
    const d = ctx.drive;
    await ctx.startDrive(true, 900);
    const tr = d.traffic;
    tr.clear();
    const out: string[] = [];
    for (const k of ['sedan', 'truck', 'van', 'tow', 'limo', 'classic'] as const) {
      tr.debugPlace(k, d.s + 30, 0, 90);
      const vis = (tr.group.children[tr.group.children.length - 1]) as THREE.Group;
      vis.updateMatrixWorld(true);
      const f = d.world.path.frame(d.s + 30);
      const centerOf = (name: 'blinkL' | 'blinkR') => {
        const m = (vis.children[0].children as THREE.Mesh[]).find((c) => c.geometry === (tr as any).assets[k][name]);
        const bb = new THREE.Box3().setFromObject(m!);
        return bb.getCenter(new THREE.Vector3()).sub(f.pos).dot(f.right);
      };
      const l = centerOf('blinkL'), r = centerOf('blinkR');
      out.push(`${k}: левый ${l < 0 ? 'слева ✓' : 'СПРАВА ✗'} (${l.toFixed(2)}), правый ${r > 0 ? 'справа ✓' : 'СЛЕВА ✗'} (${r.toFixed(2)})`);
    }
    console.warn('BLINK ' + out.join(' | '));
  } else if (kind === 'repair') {
    ctx.setTestWallet?.(100);
    const d = ctx.drive;
    const log: string[] = [];
    const ex = d.world.path.nextExit(0, 'repair');
    log.push(`сервис: s0=${Math.round(ex.s0)} kind=${ex.kind}`);
    let t = 0;
    const step = (shift = 0) => { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: shift }, t); };
    // страховки — как игрок: переключатели в гараже
    const setIns = (k: boolean, o: boolean) => {
      for (const [id, want] of [['insKasko', k], ['insOsago', o]] as const) {
        const b = document.getElementById(id)!;
        if (b.classList.contains('on') !== want) {
          b.click();
        }
      }
    };
    for (const kasko of [false, true]) {
      setIns(kasko, false);
      await ctx.startDrive(true, ex.s0 - 150);
      d.fuel = 100;
      log.push(`старт (КАСКО=${kasko}): монет ${d.coins}`);
      d.health = 40;
      const c0 = d.coins;
      while (!d.exitOpen && t < 400) step();
      step(1);
      step(1);
      while (d.phase !== 'refuel' && t < 600) step();
      log.push(`у бокса: phase=${d.phase} kind=${d.stationKind} панель=${document.querySelector('#station')!.classList.contains('show')} текст="${document.querySelector('#stRepairLabel')!.textContent}"`);
      const got = d.repair(100);
      log.push(`ремонт +${got}%: здоровье ${d.health}, списано ${c0 - d.coins}`);
      ctx.drive.leaveStation();
      (document.querySelector('#stLeave') as HTMLElement).click();
    }
    // удары: без ОСАГО и с ОСАГО — случайная езда до 6 ударов
    for (const osago of [false, true]) {
      setIns(false, osago);
      await ctx.startDrive(true, 300);
      d.fuel = 100;
      const payouts: number[] = [];
      d.onDamage = ({ paidToVictim }) => payouts.push(paidToVictim);
      let nextShift = 0;
      while (d.crashes < 6 && d.phase !== 'stopped' && t < 3000) {
        let sh = 0;
        if (t > nextShift) { sh = Math.random() < 0.5 ? -1 : 1; nextShift = t + 0.7 + Math.random(); }
        t += 1 / 60;
        d.update(1 / 60, { throttle: 1, brake: 0, laneShift: sh }, t);
      }
      log.push(`ОСАГО=${osago}: ударов ${d.crashes}, выплаты [${payouts.join(',')}], монет ${d.coins}, здоровье ${d.health}, phase=${d.phase}, причина=${d.endReason}`);
    }
    console.warn('REPAIR ' + log.join(' | '));
  } else if (kind === 'pit') {
    // сценарий сервиса: съезд → бокс → ремонт → выезд → пустой заряд
    const d = ctx.drive;
    // съезды строятся по ходу — берём ближайший сервис и подъезжаем к нему
    await ctx.startDrive(true, 30);
    const ex = d.world.path.nextExit(0, 'repair');
    d.s = ex.s0 - 200;
    const log: string[] = [`exit s0=${Math.round(ex.s0)} stop=${Math.round(ex.sStop)}`];
    d.fuel = 20;
    let t = 0;
    const step = (shift = 0) => { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: shift }, t); };
    for (let i = 0; i < 60 * 3; i++) step();
    log.push(`до съезда: lane=${d.lane} s=${Math.round(d.s)} extra=${d.world.path.extraAt(d.s + 12).toFixed(2)}`);
    step(1); // вправо до открытия съезда → на правую обочину (4), но не в сервис
    log.push(`рано вправо: lane=${d.lane}`);
    while (!d.exitOpen && t < 60) step();
    step(1); // с обочины в полосу автосервиса (2)
    log.push(`съезд открыт: lane=${d.lane} s=${Math.round(d.s)}`);
    while (d.phase !== 'refuel' && t < 90) step();
    {
      const path = d.world.path, ii = Math.round(ex.sStop / 2);
      const st = path.point(ii, 6.75 + 1.75, 0, new THREE.Vector3());
      const car = (d.scene.getObjectByName('car') as THREE.Object3D).position;
      log.push(`колонка↔машина: ${st.distanceTo(car).toFixed(2)} м`);
    }
    log.push(`у бокса: phase=${d.phase} s=${Math.round(d.s)} (stop ${Math.round(ex.sStop)}) v=${d.v.toFixed(2)} charge=${d.fuel.toFixed(1)} coins=${d.coins}`);
    for (let i = 0; i < 60 * 2; i++) step();
    log.push(`стоим: v=${d.v.toFixed(2)} phase=${d.phase}`);
    d.leaveStation();
    for (let i = 0; i < 60 * 15; i++) step();
    log.push(`после выезда: phase=${d.phase} lane=${d.lane} d=${d.d.toFixed(2)} v=${(d.v * 3.6).toFixed(0)} км/ч`);
    d.fuel = 0.02;
    while (d.phase !== 'stopped' && t < 200) step();
    log.push(`пустой бак: phase=${d.phase} v=${d.v.toFixed(2)} state=${document.querySelector('#over')!.classList.contains('show')}`);
    console.warn('PIT ' + log.join(' | '));
  } else if (kind === 'segs') {
    const b = ctx.drive.world.path.biomes;
    b.segmentAt(20000);
    const pth = ctx.drive.world.path;
    pth.ensure(60000);
    let minGap = Infinity, worstS = 0, coastSamples = 0;
    for (let i = 0; i < pth.y.length - 1; i++) {
      if (pth.weightsAt(i).coast < 0.02 || Number.isNaN(pth.sea[i])) continue;
      coastSamples++;
      const g = pth.y[i] - pth.sea[i];
      if (g < minGap) { minGap = g; worstS = i * 2; }
    }
    console.warn('SEAGAP', `точек у моря ${coastSamples}, мин. высота дороги над водой ${minGap.toFixed(2)} м (s=${worstS})`);
    console.warn('SEGS', b.segments.map((s) => `${s.id}:${Math.round(s.start)}-${Math.round(s.end)}:${s.seaSide}`).join(' '));
  } else if (kind === 'sim') {
    // логика без отрисовки: N секунд езды со случайными перестроениями
    await ctx.startDrive(true, Number(p.get('s') || 200));
    const d = ctx.drive;
    let tMax = 0, tSum = 0;
    const secs = Number(p.get('secs') || 120);
    let overlaps = 0, walls = 0, maxCount = 0, minV = 1e9, laneShift = 0, nextShift = 2;
    let tSim = 0;
    const stats = { sedan: 0, truck: 0, van: 0, tow: 0, limo: 0, classic: 0, kedr: 0, moto: 0, tiller: 0 };
    for (let i = 0; i < secs * 60; i++) {
      tSim += 1 / 60;
      if (tSim > nextShift) { laneShift = Math.random() < 0.5 ? -1 : 1; nextShift = tSim + 1 + Math.random() * 3; }
      const t0 = performance.now();
      d.update(1 / 60, { throttle: Math.random() < 0.3 ? 1 : 0, brake: 0, laneShift }, tSim);
      const dtu = performance.now() - t0; tSum += dtu; tMax = Math.max(tMax, dtu);
      laneShift = 0;
      const vs = d.traffic.vehicles;
      maxCount = Math.max(maxCount, vs.length);
      for (const a of vs) {
        minV = Math.min(minV, a.v);
        for (const b of vs) {
          if (a === b || b.s < a.s) continue;
          if (b.s - a.s < (a.length + b.length) / 2 && Math.abs(a.d - b.d) < (a.width + b.width) / 2 - 0.1) overlaps++;
        }
        const near = vs.filter((o) => Math.abs(o.s - a.s) < 6);
        if (new Set(near.map((o) => o.lane)).size >= 3) walls++;
      }
      if (i % 600 === 0) for (const a of vs) stats[a.kind]++;
    }
    const RW = (d.world.constructor as any).stats as Record<string, number[]>;
    const st = (a: number[]) => { const b = a.slice(-400).sort((x, y) => x - y); return b.length ? `n${b.length} med ${b[b.length >> 1].toFixed(1)} max ${b[b.length - 1].toFixed(1)}` : '-'; };
    console.warn('STAGES', 'base', st(RW.base), '| scatter', st(RW.scatter), '| far', st(RW.far));
    console.warn('SIM', JSON.stringify({ km: (d.odometer / 1000).toFixed(2), crashes: d.crashes, overlaps, walls, maxCount, minKmh: (minV * 3.6).toFixed(0), avgMs: (tSum / (secs * 60)).toFixed(2), maxMs: tMax.toFixed(1), now: d.traffic.count, stats }));
  } else if (kind === 'tex') {
    const map = (ctx.drive.world as any).mats.road.map as THREE.DataTexture;
    const { data, width, height } = map.image as { data: Uint8Array; width: number; height: number };
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    c.style.cssText = 'position:fixed;inset:0;height:100%;z-index:99;image-rendering:auto;background:#000';
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
    document.body.appendChild(c);
  } else if (kind === 'garage') {
    ctx.enterGarage();
    const tm = p.get('tm');
    if (tm === 'sedan' || tm === 'truck' || tm === 'van' || tm === 'tow' || tm === 'limo' || tm === 'classic') {
      const vis = new TrafficAssets().create(tm);
      const car = ctx.garage.scene.getObjectByName('car');
      if (car) car.visible = false;
      ctx.garage.scene.add(vis.root);
    }
    if (p.get('yaw')) ctx.garage.yaw = Number(p.get('yaw'));
    if (p.get('click')) document.getElementById(p.get('click')!)?.click();
    const slide = p.get('slide');
    if (slide !== null) document.querySelectorAll<HTMLButtonElement>('#tabs button')[Number(slide)]?.click();
    if (p.get('dbg') === 'gh') {
      // отладка: «аквариум» — красный кузов / зелёное стекло / синий пластик, обе стороны; задние грани — жёлтые
      ctx.garage.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && Array.isArray(m.material) && m.material.length === 3) {
          m.material = [0xff2020, 0x20ff40, 0x2040ff].map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.FrontSide }));
          const back = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ color: 0xffee00, side: THREE.BackSide }));
          m.add(back);
        }
      });
    }
    for (let i = 0; i < steps; i++) ctx.frame(1 / 60);
    const cv = p.get('cam');
    if (cv) {
      const cam = ctx.garage.camera;
      cam.clearViewOffset();
      const [x, y, z, tx, ty, tz] = cv === 'top' ? [0, 9, 0.001, 0, 0, 0] : cv.split('_').map(Number);
      cam.position.set(x, y, z);
      cam.lookAt(tx, ty, tz);
      cam.updateProjectionMatrix();
      ctx.renderer.render(ctx.garage.scene, cam, 0);
    }
  } else if (kind === 'oncoming') {
    // Комплексный тест и визуальная сцена Вехи 2: переходы 3 -> 2+2 (знаки 5.6 + 1.21) -> 1+1, 0 NaN нормалей, встречный поток и обгон!
    const d = ctx.drive;
    const mode = p.get('mode') || 'test';
    await ctx.startDrive(true, 400);
    d.setSnow(false);
    d.traffic.clear();
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 23 }, 60); // Год 2
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 20 }, 70); // Год 3 -> планирует переход oneway3 -> twoway4
    const tr3 = d.world.path.transitions[0];
    if (mode === 'signs') {
      // Статичный кадр прямо перед знаками 5.6 + 1.21 (граница перехода) и началом двойной сплошной + расширения 2+2
      d.s = tr3.sStart - 28;
      d.lane = 1; d.d = 3.5; d.v = 25;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.traffic.debugPlaceOncoming('sedan', tr3.sStart + 52, -1.75, 85);
      d.traffic.debugPlaceOncoming('truck', tr3.sStart + 108, -5.25, 76);
      for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
      (window as any).__ready = true;
      return;
    }
    if (mode === 'narrow_signs') {
      // Кадр сужения дороги 2+2 -> 1+1 в 4-м году (знаки 1.20.1 + 1.21 и чёткая 76-метровая воронка сужения отбойников и кромок)
      d.s = tr3.sEnd + 180;
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80);
      const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
      d.s = tr4.sStart - 28;
      d.lane = 1; d.d = 1.75; d.v = 27;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.traffic.debugPlaceOncoming('sedan', tr4.sStart + 72, -1.75, 84);
      for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
      (window as any).__ready = true;
      return;
    }
    if (mode === 'twoway4') {
      // Кадр на двусторонней трассе 2+2 с двойной сплошной и встречным потоком с яркими фарами
      d.s = tr3.sEnd + 110;
      d.lane = 3; d.d = 5.25; d.v = 28;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.traffic.debugPlace('sedan', d.s + 42, 0, 82);
      // поправляем попутную машину в правую полосу 2+2
      d.traffic.clear();
      d.traffic.debugPlaceOncoming('sedan', d.s + 38, -1.75, 88);
      d.traffic.debugPlaceOncoming('truck', d.s + 86, -5.25, 75);
      d.traffic.debugPlaceOncoming('van', d.s + 145, -1.75, 85);
      for (let i = 0; i < 8; i++) ctx.frame(1 / 60);
      (window as any).__ready = true;
      return;
    }
    if (mode === 'video_y3' || mode === 'video_y3_left_safe' || mode === 'video_y4' || mode === 'video_y4_narrow') {
      // Живая интерактивная запись видео: 3-й год (3 -> 2+2 со знаками 5.6 + 1.21), безопасный проход из левой полосы, 4-й год (сужение 2+2 -> 1+1) и обгон по встречке 1+1
      if (mode === 'video_y3' || mode === 'video_y3_left_safe') {
        d.s = mode === 'video_y3_left_safe' ? tr3.sStart - 85 : tr3.sStart - 155;
        if (mode === 'video_y3_left_safe') {
          d.lane = -1; d.d = -3.5; d.v = 33;
        } else {
          d.lane = 1; d.d = 3.5; d.v = 34;
        }
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        // Живой поток справа: в video_y3_left_safe машины идут рядом справа, проверяем что игрока НЕ впечатывает в них!
        if (mode === 'video_y3_left_safe') {
          d.traffic.debugPlace('sedan', d.s + 14, 0, 108);
          d.traffic.debugPlace('van', d.s + 38, 1, 104);
          d.traffic.debugPlace('classic', d.s + 78, 1, 98);
          d.traffic.debugPlaceOncoming('sedan', tr3.sStart + 280, -1.75, 86);
          d.traffic.debugPlaceOncoming('truck', tr3.sStart + 420, -5.25, 76);
        } else {
          d.traffic.debugPlace('classic', d.s + 68, 0, 96);
          d.traffic.debugPlace('van', d.s + 125, 1, 92);
          d.traffic.debugPlaceOncoming('sedan', tr3.sStart + 165, -1.75, 88);
          d.traffic.debugPlaceOncoming('truck', tr3.sStart + 250, -5.25, 76);
          d.traffic.debugPlaceOncoming('van', tr3.sStart + 335, -1.75, 86);
          d.traffic.debugPlaceOncoming('classic', tr3.sStart + 420, -5.25, 82);
        }
      } else if (mode === 'video_y4_narrow') {
        d.s = tr3.sEnd + 180;
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80);
        const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
        d.s = tr4.sStart - 102;
        d.lane = 3; d.d = 5.25; d.v = 30;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        // Попутная в крайнем правом ряду 2+2 заранее с левым поворотником уходит в 1.75 перед воронкой 1.20.1 и едет в темпе игрока!
        d.traffic.debugPlace('sedan', d.s + 58, 0, 114);
        const leadCar = (d.traffic as any).list[0];
        if (leadCar) { leadCar.laneX = leadCar.targetX = leadCar.d = 5.25; }
        d.traffic.debugPlaceOncoming('truck', tr4.sStart + 210, -1.75, 78);
        d.traffic.debugPlaceOncoming('sedan', tr4.sStart + 360, -1.75, 86);
      } else {
        d.s = tr3.sEnd + 180;
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80);
        const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
        d.s = tr4.sEnd + 60;
        d.lane = 1; d.d = 1.75; d.v = 34;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        // Медленный попутный фургон впереди (в правой полосе +1.75) + встречная машина в 230 м для зрелищного обгона!
        d.traffic.debugPlace('van', d.s + 38, 0, 68);
        const leadVan = (d.traffic as any).list[0];
        if (leadVan) { leadVan.laneX = leadVan.targetX = leadVan.d = 1.75; }
        d.traffic.debugPlaceOncoming('sedan', d.s + 265, -1.75, 84);
        d.traffic.debugPlaceOncoming('truck', d.s + 520, -1.75, 76);
      }
      let frameIdx = 0;
      const runLoop = () => {
        frameIdx++;
        let shift = 0;
        if (mode === 'video_y4') {
          if (frameIdx === 48) shift = -1; // Выход на встречку для обгона фургона
          if (frameIdx === 178) shift = 1; // Чёткий возврат в попутную полосу перед встречкой!
        } else if (mode === 'video_y4_narrow') {
          if (frameIdx === 55) shift = -1; // Игрок заранее перестраивается из правого ряда 2+2 в единый ряд 1+1
        } else if (mode === 'video_y3_left_safe') {
          // После спокойного входа в 2+2 по левой полосе и обгона попутного фургона игрок САМ уходит вправо в свободное окно
          if (frameIdx === 245) shift = 1;
        }
        d.update(1 / 60, { throttle: mode === 'video_y4_narrow' ? 0 : 0.35, brake: 0, laneShift: shift }, frameIdx / 60);
        ctx.frame(0);
        if (frameIdx < 420) requestAnimationFrame(runLoop);
      };
      (window as any).__ready = true;
      requestAnimationFrame(runLoop);
      return;
    }
    if (mode === 'twoway2') {
      // Год 4: узкая 1+1, игрок идёт на обгон по встречке навстречу автомобилю с мигающими фарами
      d.s = tr3.sEnd + 180;
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80); // Год 4 -> планирует twoway4 -> twoway2
      const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
      d.s = tr4.sEnd + 110;
      d.lane = 0; d.d = -1.75; d.v = 33;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.traffic.debugPlaceOncoming('sedan', d.s + 68, -1.75, 86);
      d.traffic.debugPlaceOncoming('truck', d.s + 185, -1.75, 74);
      for (let i = 0; i < 8; i++) ctx.frame(1 / 60);
      (window as any).__ready = true;
      return;
    }
    // Автоматический диагностический прогон: нормали на обоих переходах, встречка, мигание, обгон и лобовое
    const log: string[] = [];
    d.s = tr3.sStart - 40;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    let zeroN = 0, nanN = 0;
    const scanNormals = () => {
      zeroN = 0; nanN = 0;
      d.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        const n = m.isMesh ? m.geometry?.getAttribute('normal') : null;
        if (!n) return;
        for (let k = 0; k < n.count; k++) {
          const q = n.getX(k) ** 2 + n.getY(k) ** 2 + n.getZ(k) ** 2;
          if (!Number.isFinite(q)) nanN++; else if (q < 1e-10) zeroN++;
        }
      });
    };
    scanNormals();
    log.push(`Y3-переход(s=${tr3.sStart}..${tr3.sEnd}): half=${d.world.path.halfWidthAt(tr3.sEnd + 10)}, zeroN=${zeroN}, nanN=${nanN}`);

    // Проверка Года 4 (1+1) + нормали + мигание + обгон + бонус +3
    d.s = tr3.sEnd + 200;
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80); // Год 4
    const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = tr4.sEnd + 100;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    scanNormals();
    log.push(`Y4-переход(s=${tr4.sStart}..${tr4.sEnd}): half=${d.world.path.halfWidthAt(tr4.sEnd + 10)}, zeroN=${zeroN}, nanN=${nanN}`);

    // Обгон по встречке: вышли на встречку, встречная мигнула и просигналила, вернулись в правый ряд, бонуса +3 нет!
    d.traffic.clear();
    d.lane = 0; d.d = -1.75; d.v = 34;
    const coinsBeforeOvertake = d.coins;
    let warns = 0;
    d.onOncomingWarn = () => { warns++; };
    d.traffic.debugPlaceOncoming('sedan', d.s + 110, -1.75, 86);
    let t = 0;
    for (let i = 0; i < 45; i++) { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t); }
    // Возвращаемся в правую полосу
    d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 1 }, t);
    for (let i = 0; i < 150; i++) { t += 1 / 60; d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t); }
    const overtakeDelta = d.coins - coinsBeforeOvertake;
    log.push(`обгон-встречка: warns=${warns}, coinDelta=${overtakeDelta}, crashes=${d.crashes}, d=${d.d.toFixed(2)}`);

    // Проверка Года 5+ (смешанный режим): планируются чередующиеся переходы
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 17 }, 90);
    d.world.path.ensureMixedTransitions(d.s);
    log.push(`Y5-смешанный: transitions=${d.world.path.transitions.length}`);
    console.warn('ONCOMING ' + log.join(' | '));
  } else if (kind === 'renewal') {
    const nextYear = Math.max(2, Number(p.get('year') || 2));
    const coins = Number(p.get('coins') || 45);
    await ctx.startDrive(true, 400);
    ctx.frame(1 / 60);
    ctx.openTestRenewal?.(nextYear, coins);
    ctx.renderer.render(ctx.drive.scene, ctx.drive.camera, 0);
  } else if (kind === 'pvu') {
    const d = ctx.drive;
    const log: string[] = [];
    // 1. Проверка стартовой экономики 1-го года: 40 монет, КАСКО (40) и ОСАГО (10) доступны порознь, вместе нельзя
    ctx.enterGarage();
    const kaskoDisabled = (document.getElementById('insKasko') as HTMLButtonElement).disabled;
    const osagoLocked = document.getElementById('osagoOption')!.classList.contains('locked');
    log.push(`старт: kaskoDisabled=${kaskoDisabled}, osagoLocked=${osagoLocked}`);

    // 2. Проверка ПВУ во 2-м году с ОСАГО (без КАСКО): подрезание НПС → КБМ цел, направление = точно урон, ремонт бесплатный
    ctx.setTestWallet?.(60);
    const kaskoBtn = document.getElementById('insKasko')!;
    if (kaskoBtn.classList.contains('on')) kaskoBtn.click();
    const osagoBtn = document.getElementById('insOsago')!;
    if (!osagoBtn.classList.contains('on')) osagoBtn.click();
    const ex = d.world.path.nextExit(0, 'repair');
    await ctx.startDrive(true, Math.max(220, ex.s0 - 240));
    d.renewInsurance({ kasko: false, osago: true, osagoPrice: 23 }, 40);
    d.traffic.clear();
    d.lane = 0; d.d = 0; d.v = 26;
    const coinsBeforeCutIn = d.coins;
    let lastFault = '';
    let lastPvu = 0;
    const prevDamage = d.onDamage;
    d.onDamage = (info) => { lastFault = info.fault; lastPvu = info.pvuCredit; prevDamage?.(info); };
    d.traffic.debugPlaceCutIn('sedan', d.s + 2.2, 1, 0, 92);
    let t = 0;
    for (let i = 0; i < 180 && d.victimCrashes === 0; i++) {
      t += 1 / 60;
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t);
    }
    const lostHp = 100 - d.health;
    log.push(`ПВУ-подрезание: fault=${lastFault}, victim=${d.victimCrashes}, atFault=${d.atFaultCrashes}, lostHp=${lostHp}, credit=${d.osagoRepairCredit}, pvuEvent=${lastPvu}, coinsSpent=${coinsBeforeCutIn - d.coins}`);

    // Ремонт в Автосервисе: только по ОСАГО бесплатно
    const cBeforeRep = d.coins;
    const repaired = d.repair(d.osagoRepairCredit);
    log.push(`ремонт-ПВУ: repaired=${repaired}, health=${d.health}, creditLeft=${d.osagoRepairCredit}, coinsSpent=${cBeforeRep - d.coins}, osagoPayout=${d.payouts.osago}`);

    // 3. Проверка стоящей машины на аварийке на обочине во 2-м году
    d.traffic.clear();
    d.lane = 4; d.d = 6.75 - 0.85; d.v = 18;
    d.traffic.debugPlaceHazard('van', d.s + 14, 1);
    const atFaultBefore = d.atFaultCrashes;
    for (let i = 0; i < 120 && d.atFaultCrashes === atFaultBefore; i++) {
      t += 1 / 60;
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, t);
    }
    log.push(`аварийка-обочина: atFaultDelta=${d.atFaultCrashes - atFaultBefore}, fault=${lastFault}, pushedLane=${d.lane}`);
    // Показать красивый кадр со стоящей машиной на аварийке для визуальной проверки
    if (p.get('frame') === 'hazard') {
      d.traffic.clear();
      d.health = 100; d.lane = 1; d.d = 3.5; d.v = 25;
      d.traffic.debugPlaceHazard('sedan', d.s + 26, 1);
      ctx.frame(1 / 60);
    }
    console.warn('PVU ' + log.join(' | '));
  } else if (kind === 'fixes') {
    const d = ctx.drive;
    const log: string[] = [];
    const countOverlap = () => {
      let n = 0;
      for (const v of d.traffic.vehicles) {
        const ox = (v.length + 4.5) / 2 - Math.abs(v.s - d.s);
        const oy = (v.width + 1.9) / 2 - 0.12 - Math.abs(v.d - d.d);
        if (ox > 0 && oy > 0) n++;
      }
      return n;
    };

    // 1. Остановка ДПС в плотном трафике (сосед прямо справа + машина впереди в правой полосе)
    await ctx.startDrive(true, 400);
    d.traffic.clear();
    d.lane = 0; d.d = 0; d.v = 26;
    d.policeS = d.s + 120;
    d.traffic.debugPlace('sedan', d.s + 3, 1, 88);   // прямо справа от игрока!
    d.traffic.debugPlace('truck', d.s + 38, 1, 76);  // впереди в правой полосе!
    d.stopAtPolice();
    let policeOverlaps = 0;
    for (let i = 0; i < 600 && d.phase !== 'protocol'; i++) {
      ctx.frame(1 / 60);
      policeOverlaps += countOverlap();
    }
    const rightSh1 = d.world.path.layoutAt(d.s).shoulderOffset;
    log.push(`DPS: phase=${d.phase} overlaps=${policeOverlaps} d=${d.d.toFixed(2)}/${rightSh1.toFixed(2)}`);

    // 2. Пустой заряд в плотном трафике (сосед справа + машина прямо впереди) -> сам рулит на обочину без пересечений
    await ctx.startDrive(true, 900);
    d.traffic.clear();
    d.lane = 0; d.d = 0; d.v = 28;
    d.traffic.debugPlace('sedan', d.s + 2, 1, 85);   // справа рядом
    d.traffic.debugPlace('van', d.s + 32, 0, 72);    // прямо впереди
    d.fuel = 0.001;
    let emptyOverlaps = 0;
    for (let i = 0; i < 1200 && d.phase !== 'stopped'; i++) {
      ctx.frame(1 / 60);
      emptyOverlaps += countOverlap();
    }
    const rightSh2 = d.world.path.layoutAt(d.s).shoulderOffset;
    log.push(`EMPTY: phase=${d.phase} reason=${d.endReason} overlaps=${emptyOverlaps} d=${d.d.toFixed(2)}/${rightSh2.toFixed(2)}`);

    // 3. Конец года -> audio.isDrivingActive === false
    await ctx.startDrive(true, 1400);
    d.traffic.clear();
    d.fuel = 100; d.health = 100;
    (d as any).insuranceDays = 364.95;
    for (let i = 0; i < 20; i++) ctx.frame(1 / 60);
    log.push(`YEAR_AUDIO: phase=${d.phase} drivingAudio=${ctx.audio?.isDrivingActive ?? false}`);

    // 4. DRS ресайз (проверка что pendingResize чисто применяется в render без чёрного буфера)
    await ctx.startDrive(true, 500);
    ctx.renderer.setDrsScale(0.88);
    ctx.frame(1 / 60);
    ctx.renderer.setDrsScale(0.94);
    ctx.frame(1 / 60);
    ctx.renderer.setDrsScale(1.0);
    ctx.frame(1 / 60);
    const gl = ctx.renderer.gl.getContext();
    const px = new Uint8Array(4);
    gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const centerLuma = Math.round(0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]);
    log.push(`DRS_NO_BLACK: pending=${ctx.renderer.hasPendingResize()} centerLuma=${centerLuma}`);

    // 5. Встречка: 3D-координаты гудка + 0 бонуса +3 за обгон + реальная вспышка фар (Head + headGlow) на новых GLB
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80); // Год 2
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 18 }, 80); // Год 3 (2+2)
    const tr = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = tr.sEnd + 120;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.lane = 0; d.d = -1.75; d.v = 34;
    const coins0 = d.coins;
    let hornEv: { vehicleId: number; x: number; z: number } | null = null;
    d.onOncomingWarn = (ev) => { hornEv = { vehicleId: ev.vehicleId, x: ev.x, z: ev.z }; };
    d.traffic.debugPlaceOncoming('truck', d.s + 110, -1.75, 84);
    let sawHeadFlash = false;
    let sawHeadGlow = false;
    let maxGlowScale = 0;
    const assets5 = d.traffic.assets;
    for (let i = 0; i < 40; i++) {
      ctx.frame(1 / 60);
      const onc = (d.traffic as any).list.find((v: any) => v.dir < 0);
      if (onc) {
        if (onc.vis.head && onc.vis.head.material === assets5.headFlash) sawHeadFlash = true;
        if (onc.vis.headGlow?.visible) {
          sawHeadGlow = true;
          const sp = onc.vis.headGlow.children[0] as THREE.Sprite | undefined;
          if (sp) maxGlowScale = Math.max(maxGlowScale, sp.scale.x);
        }
      }
    }
    d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 1 }, 10);
    for (let i = 0; i < 120; i++) ctx.frame(1 / 60);
    log.push(`ONCOMING_3D: hornId=${hornEv ? (hornEv as any).vehicleId : 0} coinDelta=${d.coins - coins0} flash=${sawHeadFlash} glow=${sawHeadGlow} glowSx=${maxGlowScale.toFixed(2)}`);

    // 6. Разнообразие скоростей НПС (25–50 условных = 55–110 км/ч)
    await ctx.startDrive(true, 300);
    for (let i = 0; i < 180; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 20 + i / 60);
    const paces = d.traffic.vehicles.filter((v) => !v.hazard && v.dir > 0).map((v) => (v.v * 3.6 / 220) * 100);
    const minPace = paces.length ? Math.min(...paces) : 0;
    const maxPace = paces.length ? Math.max(...paces) : 0;
    const meanPace = paces.reduce((a, b) => a + b, 0) / Math.max(1, paces.length);
    const stdPace = Math.sqrt(paces.reduce((a, b) => a + (b - meanPace) ** 2, 0) / Math.max(1, paces.length));
    log.push(`NPC_SPEEDS: n=${paces.length} min=${minPace.toFixed(1)} max=${maxPace.toFixed(1)} spread=${(maxPace - minPace).toFixed(1)} std=${stdPace.toFixed(1)}`);

    // 7. Стартовая экономика 40 / ОСАГО 10 / КАСКО 40 — купить оба нельзя
    ctx.enterGarage();
    ctx.setTestWallet?.(40);
    const kaskoBtn = document.getElementById('insKasko') as HTMLButtonElement;
    const osagoBtn = document.getElementById('insOsago') as HTMLButtonElement;
    if (kaskoBtn.classList.contains('on')) kaskoBtn.click();
    if (osagoBtn.classList.contains('on')) osagoBtn.click();
    const initKaskoDis = kaskoBtn.disabled;
    const initOsagoLock = document.getElementById('osagoOption')!.classList.contains('locked');
    osagoBtn.click();
    const afterOsagoKaskoLock = document.getElementById('kaskoOption')!.classList.contains('locked');
    osagoBtn.click(); // снять ОСАГО
    kaskoBtn.click(); // выбрать КАСКО
    const afterKaskoOsagoLock = document.getElementById('osagoOption')!.classList.contains('locked');
    kaskoBtn.click(); // снять КАСКО
    log.push(`START_ECON: initDis=${initKaskoDis}/${initOsagoLock} afterOsagoLock=${afterOsagoKaskoLock} afterKaskoLock=${afterKaskoOsagoLock}`);

    // 8. ДПС и ДТП без ОСАГО списывают в минус + перенос долга со ставкой ЦБ 21 % + защита трат в долгу
    await ctx.startDrive(true, 400);
    d.traffic.clear();
    d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
    d.coins = 3;
    d.policeS = d.s + 100;
    d.stopAtPolice();
    for (let i = 0; i < 600 && d.phase !== 'protocol'; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 40 + i / 60);
    ctx.frame(1 / 60);
    const prFineText = document.getElementById('prFine')!.textContent ?? '';
    const coinsAfterDps = d.coins;
    const debtBeforeSign = d.policeDebt;
    const hudDebtCls = document.getElementById('coinsBox')!.classList.contains('debt');
    const hudCoinsTxt = document.getElementById('coins')!.textContent;
    // Проверка безопасности отрицательного баланса: ремонт за монеты в долгу запрещён, а ДТП без ОСАГО углубляет долг!
    d.health = 60;
    const repInDebt = d.repair(10);
    const coinsAfterRep = d.coins;
    (document.getElementById('prSign') as HTMLElement).click();
    for (let i = 0; i < 600 && d.phase !== 'drive'; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 55 + i / 60);
    d.traffic.clear();
    d.lane = 0; d.d = 0; d.v = 30;
    d.traffic.debugPlace('sedan', d.s + 8, 0, 50);
    for (let i = 0; i < 60 && d.crashes === 0; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 70 + i / 60);
    const coinsAfterDebtCrash = d.coins;
    const crashDebtToast = document.getElementById('toast')!.textContent ?? '';
    // Проверяем перенос долга на новый год со ставкой ЦБ 21 %: coins = -35 + 20 = -15 -> -3 (21%) -> wallet = -18
    d.coins = -35;
    d.health = 100;
    d.fuel = 100;
    (d as any).insuranceDays = 364.95;
    for (let i = 0; i < 20 && d.phase !== 'yearBreak'; i++) ctx.frame(1 / 60);
    const cbrRowHidden = document.getElementById('yearDebtInterestRow')!.hidden;
    const cbrRowText = document.getElementById('yearDebtInterest')!.textContent ?? '';
    const walletAfterCbr = Number(localStorage.getItem('doroga.wallet'));
    log.push(`CRASH_DEBT_CBR: dpsCoins=${coinsAfterDps} debt=${debtBeforeSign} hudDebt=${hudDebtCls}("${hudCoinsTxt}") fine="${prFineText}" repInDebt=${repInDebt} coinsAfterRep=${coinsAfterRep} afterCrash=${coinsAfterDebtCrash} toastHasDebt=${crashDebtToast.includes('Долг')} cbrHidden=${cbrRowHidden} cbrVal="${cbrRowText}" walletAfterCbr=${walletAfterCbr}`);

    // 9. Мотоциклист → возмещение за здоровье (без ОСАГО и с ОСАГО)
    await ctx.startDrive(true, 600);
    d.traffic.clear();
    d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
    d.coins = 40;
    d.lane = 0; d.d = 0; d.v = 30;
    let motoHealthDmg = 0, motoTotalDmg = 0;
    const prevDmg = d.onDamage;
    d.onDamage = (info) => { motoHealthDmg = info.healthDamage; motoTotalDmg = info.thirdPartyDamage; prevDmg?.(info); };
    await d.traffic.debugPlaceMoto(d.s + 12, 0, 60);
    for (let i = 0; i < 90 && d.crashes === 0; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 80 + i / 60);
    const motoToastNoOsago = document.getElementById('toast')!.textContent ?? '';
    const motoPaidOwn = 40 - d.coins;
    d.onDamage = prevDmg;
    log.push(`MOTO_HEALTH: healthDmg=${motoHealthDmg} totalDmg=${motoTotalDmg} paidOwn=${motoPaidOwn} toast="${motoToastNoOsago}"`);

    // 10. Встречка → снимает 100 % кузова, но открывает #breakdown с эвакуатором (не сразу #over!)
    await ctx.startDrive(true, 500);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40); // Год 2
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40); // Год 3 (2+2)
    (d as any).policeDays = [];
    d.policeS = null;
    const trTot = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = trTot.sEnd + 120;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 89);
    d.traffic.clear();
    d.lane = 0; d.d = -1.75; d.v = 30;
    d.traffic.debugPlaceOncoming('sedan', d.s + 18, -1.75, 80);
    for (let i = 0; i < 420 && d.phase !== 'stopped'; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 90 + i / 60);
    const overShown = document.getElementById('over')!.classList.contains('show');
    const breakdownShown = document.getElementById('breakdown')!.classList.contains('show');
    const towEyebrow = document.getElementById('towEyebrow')!.textContent ?? '';
    const kaskoBeforeTow = d.payouts.kasko;
    const towed = d.towToService();
    const kaskoAfterTow = d.payouts.kasko;
    log.push(`ONCOMING_TOW: hp=${d.health} reason=${d.endReason} breakdown=${breakdownShown} over=${overShown} eyebrow="${towEyebrow}" towed=${towed} phaseAfterTow=${d.phase} kasko=${kaskoBeforeTow}->${kaskoAfterTow}`);

    // 11. Блокировка КАСКО на повреждённом авто на экране продления + платный ремонт до 100 %
    await ctx.startDrive(true, 400);
    ctx.openTestRenewal?.(2, 55, 60, false);
    const kaskoBtnR = document.getElementById('insKasko') as HTMLButtonElement;
    const repBar = document.getElementById('kaskoRepairBar')!;
    const repBtn = document.getElementById('kaskoRepairBtn') as HTMLButtonElement;
    const lockedBeforeRep = kaskoBtnR.disabled && !repBar.hidden;
    const repBtnTxt = repBtn.textContent ?? '';
    repBtn.click();
    const hpAfterRep = d.health;
    const walletAfterRep = Number(localStorage.getItem('doroga.wallet'));
    const unlockedAfterRep = !kaskoBtnR.disabled && repBar.hidden;
    // Если в прошлом году уже было КАСКО — непрерывное продление не блокируется
    ctx.openTestRenewal?.(3, 55, 60, true);
    const continuousAllowed = !kaskoBtnR.disabled && repBar.hidden;
    log.push(`KASKO_DAMAGE_LOCK: locked=${lockedBeforeRep} btn="${repBtnTxt}" hpAfter=${hpAfterRep} walletAfter=${walletAfterRep} unlocked=${unlockedAfterRep} continuous=${continuousAllowed}`);

    // 12. Безопасный проход переходов 3 -> 2+2 (из левой полосы) и 2+2 -> 1+1 (сужение при занятой соседней): 0 столкновений!
    await ctx.startDrive(true, 400);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60); // Год 2
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60); // Год 3 -> 2+2
    (d as any).policeDays = [];
    d.policeS = null;
    const trY3 = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = trY3.sStart - 45;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.lane = -1; d.d = -3.5; d.v = 30;
    // Плотнейший попутный поток прямо справа от игрока!
    d.traffic.debugPlace('sedan', d.s + 2, 0, 108);
    d.traffic.debugPlace('van', d.s + 18, 1, 106);
    d.traffic.debugPlace('classic', d.s + 34, 0, 105);
    let y3Overlaps = 0;
    const crashesBeforeY3 = d.crashes;
    for (let i = 0; i < 360 && d.s < trY3.sEnd + 35; i++) {
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 200 + i / 60);
      y3Overlaps += countOverlap();
    }
    const y3Crashes = d.crashes - crashesBeforeY3;
    const y3FinalD = d.d;

    // Теперь 2+2 -> 1+1: игрок в крайнем правом ряду (+5.25), прямо слева в +1.75 едет машина!
    d.s = trY3.sEnd + 220;
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60); // Год 4 -> 1+1
    (d as any).policeDays = [];
    d.policeS = null;
    const trY4 = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = trY4.sStart - 25;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.lane = 3; d.d = 5.25; d.v = 28;
    d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 250);
    d.traffic.clear();
    d.traffic.debugPlace('sedan', d.s + 1, 0, 101);
    const sideCar = (d.traffic as any).list[0];
    if (sideCar) { sideCar.laneX = sideCar.targetX = sideCar.d = 1.75; }
    let y4Overlaps = 0;
    const crashesBeforeY4 = d.crashes;
    for (let i = 0; i < 360 && d.s < trY4.sEnd + 30; i++) {
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 260 + i / 60);
      y4Overlaps += countOverlap();
    }
    const y4Crashes = d.crashes - crashesBeforeY4;
    const y4FinalD = d.d;
    log.push(`TRANSITION_NO_YANK: y3Crashes=${y3Crashes} y3Overlaps=${y3Overlaps} y3D=${y3FinalD.toFixed(2)} y4Crashes=${y4Crashes} y4Overlaps=${y4Overlaps} y4D=${y4FinalD.toFixed(2)} y4Lane=${d.lane}`);

    // 13. Обочина отдельно от автосервиса + отмена заезда влево
    await ctx.startDrive(true, 30);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.fuel = 100;
    const exS = d.world.path.nextExit(0, 'repair');
    d.s = exS.s0 - 60;
    d.lane = 4; // правая обочина
    d.d = d.world.path.layoutAt(d.s).shoulderOffset;
    d.v = 15;
    let enteredPitOnShoulder = false;
    for (let i = 0; i < 2400 && d.s < exS.sEnd + 10; i++) {
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, i / 60);
      if (d.phase === 'pitIn' || d.phase === 'refuel') { enteredPitOnShoulder = true; break; }
    }
    // Теперь проверяем заезд → → в pitIn и отмену ← до бокса
    const exC = d.world.path.nextExit(d.s + 200, 'repair');
    d.s = exC.s0 - 30;
    d.lane = 1;
    d.d = 3.5;
    d.v = 25;
    let enteredPit = false, cancelledToShoulder = false, phaseAfterCancel = '';
    for (let i = 0; i < 3000 && d.s < exC.sEnd + 10; i++) {
      let sh = 0;
      if (!enteredPit && d.exitOpen && d.phase === 'drive') {
        sh = 1;
      } else if (enteredPit && !cancelledToShoulder && d.phase === 'pitIn' && exC.sStop - d.s < 110) {
        sh = -1;
      }
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: sh }, 100 + i / 60);
      if (d.phase === 'pitIn') enteredPit = true;
      if (enteredPit && sh === -1) {
        cancelledToShoulder = d.phase === 'drive' && d.lane === 4;
        phaseAfterCancel = `${d.phase}/lane${d.lane}`;
      }
    }
    const passedServiceAfterCancel = d.s >= exC.sEnd && d.phase === 'drive';
    log.push(`SHOULDER_PIT: shoulderAutoPit=${enteredPitOnShoulder} enteredPit=${enteredPit} cancelled=${cancelledToShoulder}(${phaseAfterCancel}) passedAfter=${passedServiceAfterCancel}(phase=${d.phase},s=${Math.round(d.s)}/${Math.round(exC.sEnd)})`);

    // 14. Торможение обычное vs двойное «в пол» (hardBrake): резкое замедление + клевок + следы шин
    await ctx.startDrive(true, 400);
    d.setSnow(false);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.v = 55; // ~198 км/ч
    const sStartNorm = d.s;
    for (let i = 0; i < 60; i++) d.update(1 / 60, { throttle: 0, brake: 1, hardBrake: false, laneShift: 0 }, 300 + i / 60);
    const vAfterNorm = d.v;
    const distNorm = d.s - sStartNorm;
    d.v = 55;
    const sStartHard = d.s;
    let maxHardPitch = 0;
    for (let i = 0; i < 60; i++) {
      d.update(1 / 60, { throttle: 0, brake: 1, hardBrake: true, laneShift: 0 }, 310 + i / 60);
      maxHardPitch = Math.max(maxHardPitch, (d as any).pitch ?? 0);
    }
    const vAfterHard = d.v;
    const distHard = d.s - sStartHard;
    const hardSkids = d.vfx.activeSkids;
    log.push(`HARD_BRAKE: vNorm=${vAfterNorm.toFixed(1)}(d=${distNorm.toFixed(1)}m) vHard=${vAfterHard.toFixed(1)}(d=${distHard.toFixed(1)}m) pitch=${maxHardPitch.toFixed(3)} skids=${hardSkids}`);

    // 15. Лобовое столкновение «лоб в лоб» БЕЗ бокового отскока (обе машины останавливаются нос к носу)
    await ctx.startDrive(true, 500);
    d.setSnow(false);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
    (d as any).policeDays = [];
    d.policeS = null;
    const trHo = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = trHo.sEnd + 140;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.lane = 0; d.d = -1.75; d.v = 32;
    d.traffic.debugPlaceOncoming('sedan', d.s + 16, -1.75, 80);
    let maxLatDeltaHo = 0;
    let debrisPeak = 0;
    for (let i = 0; i < 240 && d.phase !== 'stopped'; i++) {
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 320 + i / 60);
      maxLatDeltaHo = Math.max(maxLatDeltaHo, Math.abs(d.d - (-1.75)));
      debrisPeak = Math.max(debrisPeak, d.vfx.activeDebris);
    }
    const headOnCar = d.traffic.vehicles
      .filter((v) => v.dir < 0)
      .sort((a, b) => Math.abs(a.s - d.s) - Math.abs(b.s - d.s))[0];
    const noseGapHo = headOnCar ? (headOnCar.s - d.s) - (headOnCar.length + 4.48) * 0.5 : -99;
    log.push(`HEADON_LOCK: latDrift=${maxLatDeltaHo.toFixed(2)} playerV=${d.v.toFixed(2)} npcV=${headOnCar ? headOnCar.v.toFixed(2) : 'none'} noseGap=${noseGapHo.toFixed(2)} debris=${debrisPeak} breakdown=${document.getElementById('breakdown')!.classList.contains('show')}`);

    // 16. Полиция КоАП РФ (1-й -> штраф + отдельно ОСАГО, 2-й -> повторный, 3-й -> 15 суток; ДТП в погоне -> сразу 15 суток) + 0 перекрытий при обгоне патруля
    await ctx.startDrive(true, 450);
    d.setSnow(false);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
    d.coins = 40;
    const runCatchOnce = (simBaseT: number) => {
      d.v = 32;
      d.startChase();
      let minSep = 999;
      let sawOvertake = false;
      let sawStopping = false;
      for (let i = 0; i < 600 && !d.chase.done; i++) {
        // Сбавляем скорость после 0.3 с, чтобы патруль пошёл на обгон и остановку
        const brk = i > 18 && d.phase === 'drive' ? 1 : 0;
        d.update(1 / 60, { throttle: 0, brake: brk, laneShift: 0 }, simBaseT + i / 60);
        const cp = d.chaseCarPose;
        if (cp.stage === 'overtaking') sawOvertake = true;
        if (cp.stage === 'stopping') sawStopping = true;
        if (cp.visible && Math.abs(cp.s - d.s) < 4.4) {
          minSep = Math.min(minSep, Math.abs(cp.d - d.d));
        }
      }
      return { outcome: d.lastCaughtOutcome!, minSep, sawOvertake, sawStopping, finalGap: d.chaseCarPose.s - d.s };
    };
    const c1 = runCatchOnce(400);
    const coinsAfterC1 = d.coins;
    const c1Lead = document.getElementById('caughtLead')!.textContent ?? '';
    document.getElementById('caughtAction')!.click(); // Продолжить путь после 1-го задержания!
    const phaseAfterC1 = d.phase;
    for (let i = 0; i < 60; i++) d.update(1 / 60, { throttle: 0.3, brake: 0, laneShift: 0 }, 420 + i / 60);
    const c2 = runCatchOnce(440);
    const coinsAfterC2 = d.coins;
    document.getElementById('caughtAction')!.click(); // Продолжить путь после 2-го задержания!
    for (let i = 0; i < 60; i++) d.update(1 / 60, { throttle: 0.3, brake: 0, laneShift: 0 }, 460 + i / 60);
    const c3 = runCatchOnce(480);
    // Отдельно: 1-е задержание, но с ДТП в процессе ухода -> сразу 15 суток!
    await ctx.startDrive(true, 450);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.v = 32;
    d.startChase();
    d.chaseCrashes = 1;
    for (let i = 0; i < 600 && !d.chase.done; i++) {
      d.update(1 / 60, { throttle: 0, brake: i > 18 && d.phase === 'drive' ? 1 : 0, laneShift: 0 }, 520 + i / 60);
    }
    const cCrash = d.lastCaughtOutcome!;
    log.push(`POLICE_KOAP: c1=(arr=${c1.outcome.arrested},fine=${c1.outcome.chaseFine}+${c1.outcome.noOsagoFine},coins=${coinsAfterC1},overtake=${c1.sawOvertake}/${c1.sawStopping},minSep=${c1.minSep.toFixed(2)},gap=${c1.finalGap.toFixed(1)},resumed=${phaseAfterC1},lead="${c1Lead.slice(0, 28)}") c2=(arr=${c2.outcome.arrested},fine=${c2.outcome.chaseFine}+${c2.outcome.noOsagoFine},coins=${coinsAfterC2}) c3=(arr=${c3.outcome.arrested},reason=${c3.outcome.reason}) crash=(arr=${cCrash.arrested},reason=${cCrash.reason})`);

    // 17. Выбор цвета авто (белый / чёрный) + отсутствие попапа #osagoConfirm + прямой тумблер ОСАГО
    ctx.enterGarage();
    ctx.setTestWallet?.(40);
    const hasOldConfirm = document.getElementById('osagoConfirm') !== null;
    const osBtn2 = document.getElementById('insOsago')!;
    if (osBtn2.classList.contains('on')) osBtn2.click();
    osBtn2.click();
    const osDirectOn = osBtn2.classList.contains('on') && !document.getElementById('kbm')!.classList.contains('show');
    document.getElementById('kbmLink')!.click();
    const lessonOpens = document.getElementById('kbm')!.classList.contains('show') && !document.getElementById('osagoLesson')!.hidden;
    document.getElementById('kbmClose')!.click();
    const swBlack = document.querySelector<HTMLButtonElement>('#carColorPicker [data-color="black"]')!;
    const swWhite = document.querySelector<HTMLButtonElement>('#carColorPicker [data-color="white"]')!;
    swBlack.click();
    const blackOn = swBlack.classList.contains('on') && localStorage.getItem('doroga.carColor') === 'black';
    const playerMeshBlack = (ctx.garage.scene.getObjectByName('car') ?? ctx.drive.scene.getObjectByName('car')) as THREE.Object3D | undefined;
    let heroPaint: THREE.MeshPhysicalMaterial | undefined;
    playerMeshBlack?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!heroPaint && m.isMesh && m.material instanceof THREE.MeshPhysicalMaterial && m.material.customProgramCacheKey?.()?.includes('insurance-stripes')) {
        heroPaint = m.material;
      }
    });
    const blackMetal = heroPaint ? Number(heroPaint.metalness.toFixed(2)) : 0;
    const blackLuma = heroPaint ? Number((0.2126 * heroPaint.color.r + 0.7152 * heroPaint.color.g + 0.0722 * heroPaint.color.b).toFixed(3)) : 0;
    const blackCoat = heroPaint ? Number(heroPaint.clearcoat.toFixed(2)) : 0;
    swWhite.click();
    const whiteOn = swWhite.classList.contains('on') && localStorage.getItem('doroga.carColor') === 'white';
    const whiteMetal = heroPaint ? Number(heroPaint.metalness.toFixed(2)) : 0;
    const assets = ctx.drive.traffic.assets;
    const trDark = assets.paint('#4a515c');
    const trColor = assets.paint('#294678');
    const trWhite = assets.paint('#eef0f2');
    const trComm = assets.paint('#eef0f2', 'commercial');
    const metallicPass = blackMetal >= 0.75 && blackLuma >= 0.065 && blackCoat >= 0.95
      && whiteMetal >= 0.40 && trDark.metalness >= 0.75 && trColor.metalness >= 0.72
      && trWhite.metalness >= 0.38 && trComm.metalness >= 0.30 && Boolean(ctx.drive.scene.environment);
    const glbKinds = ['sedan', 'classic', 'van', 'kedr', 'limo', 'truck', 'tow'] as const;
    const glbLoaded = glbKinds.every((k) => {
      const tpl = assets[k];
      const hasHead = (tpl.parts.get('head')?.attributes.position?.count ?? 0) > 0;
      const hasTail = (tpl.tail.attributes.position?.count ?? 0) > 0;
      const hasBlink = (tpl.blinkL.attributes.position?.count ?? 0) > 0 && (tpl.blinkR.attributes.position?.count ?? 0) > 0;
      return tpl.axles.length === 2 && Boolean(tpl.parts.get('paint')) && Boolean(tpl.headGlowPos) && hasHead && hasTail && hasBlink;
    });

    // 18. Патруль ДПС после отпускания объезжает трафик (0 проходов сквозь машины!), имеет твёрдую коллизию с игроком,
    //     а активная погоня переносится в следующий страховой год (#таска)
    await ctx.startDrive(true, 450);
    d.setSnow(false);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.v = 26;
    d.startChase();
    // Симулируем поимку #1 и отпускание со штрафами -> stage='departing'
    for (let i = 0; i < 600 && !d.chase.done; i++) {
      d.update(1 / 60, { throttle: 0, brake: i > 12 && d.phase === 'drive' ? 1 : 0, laneShift: 0 }, 600 + i / 60);
    }
    d.resumeAfterCaught();
    // Ставим медленный седан ПРЯМО перед уезжающим патрулём в его полосе (как на видео владельца 00:05!)
    d.traffic.clear();
    const depInitD = d.chase.carD;
    d.traffic.debugPlace('classic', d.chase.carS + 16, Math.round(depInitD / 3.5), 42);
    let departOverlaps = 0;
    let departSteered = false;
    for (let i = 0; i < 220 && d.chase.stage === 'departing'; i++) {
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 620 + i / 60);
      departOverlaps += d.traffic.countPoliceOverlaps(d.chase.carS, d.chase.carD);
      if (Math.abs(d.chase.carD - depInitD) > 1.2) departSteered = true;
    }
    // Проверяем твёрдую коллизию игрока с уезжающим патрулём (0 прохода насквозь!)
    d.traffic.clear();
    d.v = 26;
    d.chase.stage = 'departing';
    d.chase.carS = d.s + 6.5;
    d.chase.carD = d.d;
    d.chase.carV = 8;
    (d as any).chaseCar.vis.root.visible = true;
    const crashesBeforePolHit = d.crashes;
    for (let i = 0; i < 45 && d.crashes === crashesBeforePolHit; i++) {
      d.update(1 / 60, { throttle: 1, brake: 0, laneShift: 0 }, 640 + i / 60);
    }
    const polCollisionHit = d.crashes > crashesBeforePolHit;
    const polMinGapAfterHit = Math.abs(d.chase.carS - d.s);

    // Проверяем перенос активной погони в следующий страховой год (#таска)
    await ctx.startDrive(true, 520);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.fuel = 100; d.health = 100;
    d.v = 34;
    d.startChase();
    (d as any).insuranceDays = 364.96;
    for (let i = 0; i < 20 && d.phase !== 'yearBreak'; i++) ctx.frame(1 / 60);
    const chaseKeptAtBreak = d.phase === 'yearBreak' && d.chase.active;
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 12 }, 60);
    const chaseKeptAfterRenew = d.yearNo === 2 && d.phase === 'drive' && d.chase.active && d.chaseCarPose.stage === 'pursuit' && d.chaseCarPose.visible;
    log.push(`POLICE_EDGE_AND_YEAR_CARRY: depOverlaps=${departOverlaps} depSteered=${departSteered} polHit=${polCollisionHit}(gap=${polMinGapAfterHit.toFixed(2)}) yearCarry=${chaseKeptAtBreak}/${chaseKeptAfterRenew}`);

    // 18b. L-044 + арест -> итоги и рейтинг: после ареста кнопка #caughtRestart открывает #over с #recordForm,
    // а рестарт 100% очищает погоню, патруль, мигалки и тост!
    await ctx.startDrive(true, 450);
    d.setSnow(false);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
    d.v = 32;
    // Накатываем несколько игровых дней через реальный игровой цикл, чтобы durationMs > 0
    for (let i = 0; i < 60; i++) ctx.frame(1 / 20);
    d.startChase();
    // Симулируем ДТП во время погони (запускает toastTimer в onDamage) и поимку -> арест
    d.onDamage?.({
      ownDamage: 18, thirdPartyDamage: 12, healthDamage: 0, paidToVictim: 12,
      covered: false, fault: 'player', pvuCredit: 0, knockedMoto: false, headOn: false, debtAfter: 0,
    });
    d.chaseCrashes = 1;
    for (let i = 0; i < 600 && !d.chase.done; i++) {
      d.update(1 / 60, { throttle: 0, brake: i > 14 && d.phase === 'drive' ? 1 : 0, laneShift: 0 }, 680 + i / 60);
    }
    const arrestedBeforeRestart = Boolean(d.lastCaughtOutcome?.arrested);
    const activeAfterArrest = d.chase.active;
    const caughtElArrest = document.getElementById('caught')!;
    const caughtRestartBtn = document.getElementById('caughtRestart') as HTMLButtonElement;
    const caughtShownOnArrest = caughtElArrest.classList.contains('show') && !caughtRestartBtn.hidden;
    caughtRestartBtn.click();
    const overElAfterArrest = document.getElementById('over')!;
    const recordFormAfterArrest = document.getElementById('recordForm')!;
    const ovDaysAfterArrest = document.getElementById('ovDays')?.textContent ?? '';
    const daysAfterArrest = parseInt(ovDaysAfterArrest.replace(/\D+/g, ''), 10) || 0;
    const arrestSummaryOk = caughtShownOnArrest
      && !caughtElArrest.classList.contains('show')
      && overElAfterArrest.classList.contains('show')
      && !recordFormAfterArrest.hidden
      && d.endReason === 'arrest'
      && daysAfterArrest >= 2
      && !d.chase.active && !d.chaseCarPose.visible;
    log.push(`ARREST_SUMMARY_RECORD: pass=${arrestSummaryOk} caughtShown=${caughtShownOnArrest} overShown=${overElAfterArrest.classList.contains('show')} formVis=${!recordFormAfterArrest.hidden} reason=${d.endReason} days="${ovDaysAfterArrest}"`);
    ctx.enterGarage();
    const chaseActiveInGarage = d.chase.active || d.chaseCarPose.visible;
    await ctx.startDrive(true, 450);
    const toastAfterNewRun = document.getElementById('toast')!;
    const pfAfterNewRun = document.getElementById('policeFlash')!;
    const chaseResetOk = arrestedBeforeRestart && !activeAfterArrest && !chaseActiveInGarage
      && !d.chase.active && d.chaseCarPose.stage === 'idle' && !d.chaseCarPose.visible
      && pfAfterNewRun.hidden && !toastAfterNewRun.classList.contains('is-chase') && !toastAfterNewRun.classList.contains('on');
    log.push(`CHASE_RESET_NEW_RUN: pass=${chaseResetOk} arrested=${arrestedBeforeRestart} activeAfterArrest=${activeAfterArrest} inGarage=${chaseActiveInGarage} newActive=${d.chase.active} stage=${d.chaseCarPose.stage} carVis=${d.chaseCarPose.visible} pfHidden=${pfAfterNewRun.hidden} toastChase=${toastAfterNewRun.classList.contains('is-chase')}`);

    log.push(`UI_COLOR_OSAGO: oldConfirm=${hasOldConfirm} directToggle=${osDirectOn} lessonOpens=${lessonOpens} black=${blackOn} white=${whiteOn}`);
    log.push(`METALLIC_PAINT: pass=${metallicPass} blackM=${blackMetal} blackLuma=${blackLuma} blackCoat=${blackCoat} whiteM=${whiteMetal} trDarkM=${trDark.metalness.toFixed(2)} trColM=${trColor.metalness.toFixed(2)} trWhiteM=${trWhite.metalness.toFixed(2)} trCommM=${trComm.metalness.toFixed(2)} glbTraffic=${glbLoaded}`);

    // 19. Сквозная проходимость касаний в HUD (зона мигалок #policeFlash, баннеры, тосты, бейдж комбо не блокируют рулёжку #touch)
    await ctx.startDrive(true, 560);
    const hudEl = document.getElementById('hud')!;
    const touchEl = document.getElementById('touch')!;
    const pfEl = document.getElementById('policeFlash')!;
    const bannerEl = document.getElementById('banner')!;
    const toastEl = document.getElementById('toast')!;
    const comboEl = document.getElementById('comboBadge')!;
    hudEl.classList.add('show');
    pfEl.hidden = false;
    bannerEl.classList.add('on');
    toastEl.classList.add('on');
    comboEl.classList.add('on');
    const pfStyle = getComputedStyle(pfEl).pointerEvents;
    const pfChildStyle = getComputedStyle(pfEl.querySelector('i')!).pointerEvents;
    const nonInteractiveSelectors = ['#policeFlash', '#policeFlash i', '#comboBadge', '.speedo', '.hud-top', '#ctrlHint', '#touchHint'];
    const nonInteractiveOk = nonInteractiveSelectors.every((sel) => {
      const el = document.querySelector(sel);
      return !el || getComputedStyle(el).pointerEvents === 'none';
    });
    const interactiveSelectors = ['#pedBrake', '#pedGas', '#muteHud', '#pauseBtn', '#toast.on', '#banner.on'];
    const controlsOk = ['#pedBrake', '#pedGas', '#muteHud', '#pauseBtn'].every((sel) => {
      const el = document.querySelector(sel);
      return !!el && getComputedStyle(el).pointerEvents === 'auto';
    });
    // 20. Проверка новых механик: КАСКО ×1.5, агрегатный лимит, сброс предвыбора, маска email, .brake-txt, закрытие тоста
    const k1 = calcNextKaskoPrice(40, 1);
    const k2 = calcNextKaskoPrice(k1, 2);
    const k0 = calcNextKaskoPrice(k2, 0);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10, kaskoPrice: k1 }, 50); // год 2
    const aggLim = calcKaskoAggregateLimit(4); // год 3: repairPrice=4 => 40 + 25 = 65
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10, kaskoPrice: k2, kaskoAggregateLimit: true, kaskoLimitTotal: aggLim, kaskoLimitLeft: aggLim }, 50); // год 3
    d.health = 0;
    d.endReason = 'wreck';
    d.phase = 'stopped';
    const towPaidBefore = d.coins;
    const aggTowed = d.towToService();
    const limAfterTow = d.kaskoLimitRemaining; // 65 - 25 = 40
    const repGot = d.repair(100); // 100% * 4 = 40 -> ровно исчерпает лимит 40, coins не тронуты!
    const limAfterFull = d.kaskoLimitRemaining;
    d.health = 80;
    const coinsBeforeExtra = d.coins;
    d.repair(20); // 20% = 8 монет уже из кармана игрока!
    const extraPaid = coinsBeforeExtra - d.coins;
    const kaskoAggOk = k1 === 60 && k2 === 90 && k0 === 90 && aggLim === 40 + getTowPrice()
      && aggTowed && limAfterTow === 40 && repGot === 100 && limAfterFull === 0 && d.coins === towPaidBefore - extraPaid && extraPaid > 0;
    log.push(`KASKO_CRASH_SCALING: pass=${kaskoAggOk} prices=40->${k1}->${k2}(noCrash=${k0}) aggLim=${aggLim} afterTow=${limAfterTow} afterFull=${limAfterFull} extraPaid=${extraPaid}`);

    const maskOk = maskEmail('98541527@KIASREPabsolutins.ru') === '98∙∙∙∙27@kiasrepabsolutins.ru'
      && maskEmail('abcd@TEST.RU') === 'ab∙∙∙∙@test.ru'
      && maskEmail('abc@test.ru') === 'ab∙∙∙∙@test.ru'
      && maskEmail('ab@test.ru') === 'a∙∙∙∙@test.ru'
      && maskEmail('a@test.ru') === 'a∙∙∙∙@test.ru';
    log.push(`EMAIL_MASK_RULES: pass=${maskOk}`);

    ctx.input?.poll();
    const brakeSpan = document.querySelector('#pedBrake .brake-txt');
    const brakeOk = Boolean(brakeSpan && brakeSpan.textContent === 'СТОП');
    log.push(`BRAKE_TXT_PRESERVED: pass=${brakeOk} text="${brakeSpan?.textContent ?? ''}"`);

    toastEl.classList.add('on');
    toastEl.innerHTML = '<div class="toast-row"><div class="banner-content"><div class="banner-title">Тест</div></div></div>';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'toast-close';
    closeBtn.onclick = () => toastEl.classList.remove('on');
    toastEl.querySelector('.toast-row')?.append(closeBtn);
    closeBtn.click();
    const toastClosedOk = !toastEl.classList.contains('on') && getComputedStyle(toastEl).pointerEvents === 'none';
    log.push(`TOAST_SWIPE_CLOSE: pass=${toastClosedOk}`);

    ctx.enterGarage();
    (document.getElementById('insOsago') as HTMLButtonElement).click();
    const selBeforeReset = document.getElementById('insOsago')!.classList.contains('on');
    ctx.enterGarage();
    const selAfterReset = document.getElementById('insOsago')!.classList.contains('on') || document.getElementById('insKasko')!.classList.contains('on');
    log.push(`PRE_SELECT_RESET: pass=${selBeforeReset && !selAfterReset} before=${selBeforeReset} after=${selAfterReset}`);

    // 19b. Баланс дней и расхода заряда по темпу HUD (20→2.5с, 40→2с, 60→1.5с, 80→1с, 100→0.5с)
    const pacesToCheck = [20, 40, 60, 80, 100];
    const expectedSec = [2.5, 2.0, 1.5, 1.0, 0.5];
    const gotSec = pacesToCheck.map((pc) => secondsPerDayForPace(pc));
    const gotDps = pacesToCheck.map((pc) => daysPerSecondForPace(pc));
    const gotCh = pacesToCheck.map((pc) => chargePerKmForPace(pc));
    const secOk = gotSec.every((v, i) => Math.abs(v - expectedSec[i]) < 1e-6);
    const dpsOk = gotDps.every((v, i) => Math.abs(v - 1 / expectedSec[i]) < 1e-6);
    const chMono = gotCh.every((v, i) => i === 0 || v > gotCh[i - 1]);
    log.push(`DAY_CHARGE_PACE: pass=${secOk && dpsOk && chMono} sec=${gotSec.join('/')} ch=${gotCh.map((v) => v.toFixed(1)).join('/')}`);

    // 19c. Сломанные машины на левой обочине при встречке (twoway4 и twoway2)
    await ctx.startDrive(true, 400);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 50); // Год 2
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 50); // Год 3 (twoway4)
    const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = tr4.sEnd + 160;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.traffic.debugPlaceHazard('sedan', d.s + 40, -1);
    const hz4 = (d.traffic as any).list.find((v: any) => v.hazard && v.d < 0);
    const hz4Ok = Boolean(hz4 && hz4.dir === -1 && Math.abs(hz4.d + 7.65) < 0.05 && !hz4.vis.headGlow?.visible);
    d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 50); // Год 4 (twoway2)
    const tr2 = d.world.path.transitions[d.world.path.transitions.length - 1];
    d.s = tr2.sEnd + 160;
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    d.traffic.clear();
    d.traffic.debugPlaceHazard('sedan', d.s + 40, -1);
    const hz2 = (d.traffic as any).list.find((v: any) => v.hazard && v.d < 0);
    const hz2Ok = Boolean(hz2 && hz2.dir === -1 && Math.abs(hz2.d + 4.02) < 0.05 && !hz2.vis.headGlow?.visible);
    log.push(`LEFT_HAZARD_TWOWAY: pass=${hz4Ok && hz2Ok} tw4=${hz4Ok}(d=${hz4?.d?.toFixed(2)},dir=${hz4?.dir}) tw2=${hz2Ok}(d=${hz2?.d?.toFixed(2)},dir=${hz2?.dir})`);

    // 19d. Оповещение об автосервисе за 9 дней и подавление после смахивания до открытия съезда
    await ctx.startDrive(true, 100);
    d.traffic.clear();
    d.policeS = null;
    d.v = 24.444; // pace ≈ 40 → 0.5 дн/с → 48.9 м/день
    const exTest = d.world.path.nextExit(d.s + 200);
    d.s = exTest.s0 - 650; // ~13 дней > 9
    ctx.frame(1 / 60);
    const hiddenAt13 = !bannerEl.classList.contains('on');
    d.s = exTest.s0 - 400; // ~8 дней <= 9
    ctx.frame(1 / 60);
    const shownAt8 = bannerEl.classList.contains('on') && (bannerEl.textContent ?? '').includes('Скоро автосервис');
    // Смахиваем баннер вверх
    bannerEl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, clientX: 200, clientY: 120, bubbles: true }));
    bannerEl.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: 200, clientY: 40, bubbles: true }));
    bannerEl.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, clientX: 200, clientY: 40, bubbles: true }));
    const hiddenAfterSwipe = !bannerEl.classList.contains('on');
    // Дни тикают (8 → 5) — баннер не должен всплывать снова
    d.s = exTest.s0 - 250; // ~5 дней
    ctx.frame(1 / 60);
    const staysHiddenAt5 = !bannerEl.classList.contains('on');
    // Открывается съезд — баннер «Съезд в сервис открыт» / «Пора на сервис!» должен появиться
    d.s = exTest.s0 + 35;
    ctx.frame(1 / 60);
    const shownAtOpen = bannerEl.classList.contains('on') && d.exitOpen && !(bannerEl.textContent ?? '').includes('Скоро автосервис');
    const svcBannerOk = hiddenAt13 && shownAt8 && hiddenAfterSwipe && staysHiddenAt5 && shownAtOpen;
    log.push(`SERVICE_BANNER_9D_SWIPE: pass=${svcBannerOk} h13=${hiddenAt13} s8=${shownAt8} sw=${hiddenAfterSwipe} h5=${staysHiddenAt5} open=${shownAtOpen}`);

    // 19e. Индикатор урона #hudDmgPill скрывается при новом заезде и в гараже
    const dmgPill = document.getElementById('hudDmgPill')!;
    d.onDamage?.({
      ownDamage: 16, thirdPartyDamage: 10, healthDamage: 0, paidToVictim: 10,
      covered: false, fault: 'player', pvuCredit: 0, knockedMoto: false, headOn: false, debtAfter: 0,
    });
    const pillShown = !dmgPill.hidden && dmgPill.textContent === '−16%';
    await ctx.startDrive(true, 560);
    const pillClearedOnStart = dmgPill.hidden && dmgPill.textContent === '';
    log.push(`DMG_PILL_RESET: pass=${pillShown && pillClearedOnStart} shown=${pillShown} cleared=${pillClearedOnStart}`);
    await ctx.startDrive(true, 560);
    hudEl.classList.add('show');
    pfEl.hidden = false;
    bannerEl.classList.remove('on');
    toastEl.classList.remove('on');
    comboEl.classList.add('on');
    const interactiveRects = interactiveSelectors
      .map((sel) => document.querySelector(sel))
      .filter((el): el is Element => !!el && getComputedStyle(el).display !== 'none' && !el.hasAttribute('hidden'))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 1 && r.height > 1);
    const inControl = (x: number, y: number) =>
      interactiveRects.some((r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2);
    let totalProbe = 0;
    let blockedProbe = 0;
    const sampleYs = [
      Math.max(4, innerHeight - 30),
      Math.max(4, innerHeight - 85),
      Math.max(4, innerHeight - 145),
      Math.max(4, innerHeight - 185),
      Math.round(innerHeight * 0.5),
      Math.round(innerHeight * 0.25),
    ];
    for (const y of sampleYs) {
      for (const xf of [0.15, 0.28, 0.42, 0.5, 0.58, 0.72, 0.85]) {
        const x = Math.round(innerWidth * xf);
        if (inControl(x, y)) continue;
        totalProbe++;
        const hit = document.elementFromPoint(x, y);
        if (hit !== touchEl) blockedProbe++;
      }
    }
    let tapL = 0, tapR = 0, swipeL = 0, swipeR = 0, afterCancel = 0;
    if (ctx.input) {
      ctx.input.enabled = true;
      ctx.input.clear();
      const fireTouch = (type: string, x: number, y: number, pointerId: number) => {
        const target = document.elementFromPoint(x, y);
        target?.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId, pointerType: 'touch', clientX: x, clientY: y,
        }));
      };
      const yLow = Math.max(8, innerHeight - 60);
      const yMid = Math.max(8, innerHeight - 145);
      const brakeRect = document.getElementById('pedBrake')!.getBoundingClientRect();
      const gasRect = document.getElementById('pedGas')!.getBoundingClientRect();
      const leftSafeX = brakeRect.width > 1
        ? Math.round((brakeRect.right + innerWidth * 0.5) * 0.5)
        : Math.round(innerWidth * 0.28);
      const rightSafeX = gasRect.width > 1
        ? Math.round((innerWidth * 0.5 + gasRect.left) * 0.5)
        : Math.round(innerWidth * 0.72);
      fireTouch('pointerdown', leftSafeX, yLow, 11);
      fireTouch('pointerup', leftSafeX, yLow, 11);
      tapL = ctx.input.take();
      fireTouch('pointerdown', rightSafeX, yLow, 12);
      fireTouch('pointerup', rightSafeX, yLow, 12);
      tapR = ctx.input.take();
      fireTouch('pointerdown', Math.round(innerWidth * 0.62), yMid, 13);
      fireTouch('pointermove', Math.round(innerWidth * 0.34), yMid, 13);
      fireTouch('pointerup', Math.round(innerWidth * 0.34), yMid, 13);
      swipeL = ctx.input.take();
      fireTouch('pointerdown', Math.round(innerWidth * 0.38), yMid, 14);
      fireTouch('pointermove', Math.round(innerWidth * 0.66), yMid, 14);
      fireTouch('pointerup', Math.round(innerWidth * 0.66), yMid, 14);
      swipeR = ctx.input.take();
      fireTouch('pointerdown', leftSafeX, yMid, 15);
      fireTouch('pointercancel', leftSafeX, yMid, 15);
      fireTouch('pointerdown', leftSafeX, yLow, 16);
      fireTouch('pointerup', leftSafeX, yLow, 16);
      afterCancel = ctx.input.take();
    }
    pfEl.hidden = true;
    bannerEl.classList.remove('on');
    toastEl.classList.remove('on');
    comboEl.classList.remove('on');
    const touchPass = nonInteractiveOk && controlsOk && blockedProbe === 0 && totalProbe >= 20
      && tapL === -1 && tapR === 1 && swipeL === -1 && swipeR === 1 && afterCancel === -1;
    log.push(`HUD_TOUCH_PASSTHROUGH: pass=${touchPass} pfPE=${pfStyle}/${pfChildStyle} blocked=${blockedProbe}/${totalProbe} controlsOk=${controlsOk} tap=${tapL}/${tapR} swipe=${swipeL}/${swipeR} afterCancel=${afterCancel}`);

    // 20. Самостоятельная остановка ДПС без попапов (задняя зона, передняя с доездом патруля, проезд мимо -> погоня, сброс)
    {
      const phaseOf = () => d.phase as string;
      const osBtn = document.getElementById('insOsago')!;
      if (osBtn.classList.contains('on')) osBtn.click(); // без ОСАГО — чтобы проверить полный цикл протокола
      // 20a0. Баннер приближения: скрыт при >5 днях (450 м на 61 м/с ≈ 15 дней) и появляется за <=5 дней с текстом «Вас останавливает ДПС»
      await ctx.startDrive(true, 1200);
      (d as any).policeDays = [];
      d.traffic.clear();
      d.lane = 0; d.d = 0; d.v = 61;
      d.policeS = d.s + 450;
      d.chase.offered = false;
      ctx.frame(1 / 60);
      const bEl = document.getElementById('banner')!;
      const bannerHiddenFar = !bEl.classList.contains('on') || !(bEl.textContent || '').includes('ДПС');
      d.policeS = d.s + 148;
      d.v = 61;
      ctx.frame(1 / 60);
      const bTextNear = bEl.textContent || '';
      const bannerShownNear = bEl.classList.contains('on') && bTextNear.includes('Вас останавливает ДПС') && bTextNear.includes('ЧЕРЕЗ 5 ДНЕЙ');
      // 20a. Задняя зона: съезд на обочину + тормоз -> protocol
      await ctx.startDrive(true, 1600);
      (d as any).policeDays = [];
      d.traffic.clear();
      d.lane = 1; d.d = 3.5; d.v = 22;
      const rearPs = d.s + 72;
      d.policeS = rearPs;
      d.chase.offered = false;
      let tM = 0;
      let rearZoneSeen = false;
      let rearPopupOpened = false;
      for (let i = 0; i < 600 && phaseOf() !== 'protocol'; i++) {
        tM += 1 / 60;
        const rel = d.s - rearPs;
        const shift = phaseOf() === 'drive' && rel > -48 && !d.onRightShoulder ? 1 : 0;
        const brk = phaseOf() === 'drive' && rel >= -21 && rel <= -9 && d.onRightShoulder ? 1 : 0;
        d.update(1 / 60, { throttle: 0, brake: brk, laneShift: shift }, tM);
        if (d.policeZoneState === 'in_zone_brake') rearZoneSeen = true;
        if (document.getElementById('policeCheck')?.classList.contains('show')) rearPopupOpened = true;
      }
      const rearGap = d.policeS === null ? -1 : d.policeS - d.s;
      const rearOk = phaseOf() === 'protocol' && rearGap >= 8.5 && rearGap <= 21 && !rearPopupOpened;
      // 20b. Передняя зона: проезд мимо патруля, съезд на обочину у +48м + тормоз -> патруль доезжает сзади
      await ctx.startDrive(true, 2200);
      (d as any).policeDays = [];
      d.traffic.clear();
      d.lane = 1; d.d = 3.5; d.v = 24;
      const frontPs = d.s + 40;
      d.policeS = frontPs;
      d.chase.offered = false;
      let sawOfficerHidden = false;
      let pullUpMaxV = 0;
      let frontPopupOpened = false;
      for (let i = 0; i < 900 && phaseOf() !== 'protocol'; i++) {
        tM += 1 / 60;
        const rel = d.s - frontPs;
        const shift = phaseOf() === 'drive' && rel > 18 && !d.onRightShoulder ? 1 : 0;
        const brk = phaseOf() === 'drive' && rel >= 46 && rel <= 74 && d.onRightShoulder ? 1 : 0;
        d.update(1 / 60, { throttle: 0, brake: brk, laneShift: shift }, tM);
        const pol = (d as any).police;
        const pu = (d as any).dpsPullUp;
        if (pu?.moving && !pu?.arrived && pol?.officer && !pol.officer.visible) sawOfficerHidden = true;
        if (pu?.maxV > pullUpMaxV) pullUpMaxV = pu.maxV;
        if (document.getElementById('policeCheck')?.classList.contains('show')) frontPopupOpened = true;
      }
      const frontGap = d.policeS === null ? -1 : d.s - d.policeS;
      const offAfter = (d as any).police?.officer;
      const offFrontOk = Boolean(offAfter && offAfter.visible && offAfter.position.z > 2.5);
      // Выезд после передней остановки
      if (phaseOf() === 'protocol') d.leavePolice();
      for (let i = 0; i < 360 && phaseOf() !== 'drive'; i++) {
        tM += 1 / 60;
        d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, tM);
      }
      const frontLeaveOk = phaseOf() === 'drive';
      const frontOk = frontGap >= 7.8 && frontGap <= 10.2 && sawOfficerHidden && pullUpMaxV >= 10 && offFrontOk && frontLeaveOk && !frontPopupOpened;
      // 20c. Проезд мимо без тормоза -> автоматическая погоня без попапа и без дубля патруля
      await ctx.startDrive(true, 2800);
      (d as any).policeDays = [];
      d.traffic.clear();
      d.lane = 0; d.d = 0; d.v = 34;
      const missPs = d.s + 30;
      d.policeS = missPs;
      d.chase.offered = false;
      let missPopup = false;
      for (let i = 0; i < 360 && !d.chase.active; i++) {
        tM += 1 / 60;
        d.update(1 / 60, { throttle: 0.4, brake: 0, laneShift: 0 }, tM);
        if (document.getElementById('policeCheck')?.classList.contains('show')) missPopup = true;
      }
      const dupParkedVis = Boolean((d as any).police?.vis?.root?.visible);
      const pfVisMiss = !document.getElementById('policeFlash')!.hidden;
      const missChased = d.chase.active;
      const missOk = missChased && !missPopup && !dupParkedVis && pfVisMiss && d.policeS === null;
      // 20d. Полный сброс при рестарте
      await ctx.startDrive(true, 300);
      const zoneVisReset = Boolean((d as any).policeZone?.group?.visible);
      const offResetZ = Number(((d as any).police?.officer?.position?.z ?? -4.15).toFixed(2));
      const resetOk = !zoneVisReset && d.policeS === null && d.policeZoneState === 'none' && !(d as any).dpsPullUp?.active && offResetZ < 0;
      const manualPass = bannerHiddenFar && bannerShownNear && rearOk && frontOk && missOk && resetOk;
      log.push(`MANUAL_POLICE_STOP: pass=${manualPass} banner=(farHid=${bannerHiddenFar},near5d=${bannerShownNear}) rear=(ok=${rearOk},gap=${rearGap.toFixed(1)},zSeen=${rearZoneSeen}) front=(ok=${frontOk},gap=${frontGap.toFixed(1)},maxV=${pullUpMaxV.toFixed(1)},offHid=${sawOfficerHidden},offFront=${offFrontOk},left=${frontLeaveOk}) miss=(ok=${missOk},chase=${missChased},pop=${missPopup},dup=${dupParkedVis},pf=${pfVisMiss}) reset=(ok=${resetOk},zVis=${zoneVisReset},offZ=${offResetZ})`);
    }

    console.warn('FIXES ' + log.join(' | '));
  } else if (kind === 'demo7') {
    // Новые визуальные кадры и видео-сцены для проверки всех 9 задач (?shot=demo7&frame=...)
    const frameKind = p.get('frame') || 'coins_closeup';
    const d = ctx.drive;
    if (frameKind === 'home_black' || frameKind === 'home_white') {
      ctx.enterGarage();
      ctx.setTestWallet?.(40);
      const sw = document.querySelector<HTMLButtonElement>(`#carColorPicker [data-color="${frameKind === 'home_black' ? 'black' : 'white'}"]`)!;
      sw.click();
      const osBtn = document.getElementById('insOsago')!;
      if (p.get('livery') === '1' && !osBtn.classList.contains('on')) osBtn.click();
      if (p.get('livery') === '0' && osBtn.classList.contains('on')) osBtn.click();
      ctx.frame(1 / 60);
    } else if (frameKind === 'first_launch_lesson') {
      ctx.enterGarage();
      document.getElementById('kbmLink')!.click();
      ctx.frame(1 / 60);
    } else if (frameKind === 'coins_closeup') {
      await ctx.startDrive(true, 420);
      d.setSnow(false);
      d.traffic.clear();
      d.lane = 0; d.d = 0; d.v = 0;
      d.debugShowCoins(8.5);
      ctx.frame(1 / 60);
      // Повторно ставим монеты ровно лицом к камере (rotation.y = 0)
      d.debugShowCoins(8.5);
      ctx.renderer.render(d.scene, d.camera, 0);
    } else if (frameKind === 'banner_home') {
      await ctx.startDrive(true, 495);
      d.setSnow(false);
      d.traffic.clear();
      d.lane = 0; d.d = 0; d.v = 25;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
    } else if (frameKind === 'junction_3to4' || frameKind === 'narrow_4to2') {
      await ctx.startDrive(true, 400);
      d.setSnow(false);
      d.traffic.clear();
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
      const tr3 = d.world.path.transitions[0];
      if (frameKind === 'junction_3to4') {
        d.s = tr3.sStart - 56;
        d.lane = 0; d.d = 0; d.v = 28;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        d.traffic.debugPlaceOncoming('sedan', tr3.sStart + 24, -1.75, 82);
        d.traffic.debugPlaceOncoming('truck', tr3.sStart - 22, -9.5, 76);
      } else {
        d.s = tr3.sEnd + 180;
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
        const tr4 = d.world.path.transitions[d.world.path.transitions.length - 1];
        d.s = tr4.sStart - 40;
        d.lane = 1; d.d = 1.75; d.v = 28;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        d.traffic.debugPlaceOncoming('sedan', tr4.sStart + 65, -1.75, 84);
      }
      for (let i = 0; i < 8; i++) ctx.frame(1 / 60);
    } else if (frameKind === 'video_hard_brake' || frameKind === 'video_headon' || frameKind === 'video_police_stop' || frameKind === 'video_junction') {
      await ctx.startDrive(true, 450);
      d.setSnow(false);
      d.traffic.clear();
      (d as any).policeDays = [];
      d.policeS = null;
      if (frameKind === 'video_hard_brake') {
        d.lane = 0; d.d = 0; d.v = 56;
        d.traffic.debugPlace('truck', d.s + 115, 0, 62);
      } else if (frameKind === 'video_headon') {
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
        (d as any).policeDays = []; d.policeS = null;
        const tr = d.world.path.transitions[0];
        d.s = tr.sEnd + 120;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        d.lane = 0; d.d = -1.75; d.v = 36;
        d.traffic.debugPlaceOncoming('sedan', d.s + 68, -1.75, 86);
      } else if (frameKind === 'video_police_stop') {
        d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
        d.coins = 40;
        d.lane = 0; d.d = 0; d.v = 33;
        d.startChase();
      } else if (frameKind === 'video_junction') {
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
        d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
        (d as any).policeDays = []; d.policeS = null;
        const tr = d.world.path.transitions[0];
        d.s = tr.sStart - 135;
        d.lane = 1; d.d = 3.5; d.v = 30;
        d.world.prime(d.s, d.world.path.frame(d.s).pos);
        d.traffic.clear();
        d.traffic.debugPlaceOncoming('sedan', tr.sStart + 120, -1.75, 86);
        d.traffic.debugPlaceOncoming('van', tr.sStart + 210, -5.25, 80);
      }
      let fIdx = 0;
      const runLoop = () => {
        fIdx++;
        if (frameKind === 'video_hard_brake') {
          const hb = fIdx >= 42 && fIdx <= 135;
          d.update(1 / 60, { throttle: fIdx < 42 ? 1 : 0, brake: hb ? 1 : 0, hardBrake: hb, laneShift: 0 }, fIdx / 60);
        } else if (frameKind === 'video_police_stop') {
          const brk = fIdx >= 35 && d.phase === 'drive' ? 1 : 0;
          d.update(1 / 60, { throttle: fIdx < 35 ? 0.5 : 0, brake: brk, laneShift: 0 }, fIdx / 60);
        } else {
          d.update(1 / 60, { throttle: 0.25, brake: 0, laneShift: 0 }, fIdx / 60);
        }
        ctx.frame(0);
        const maxFrames = frameKind === 'video_police_stop' ? 360 : 270;
        if (fIdx < maxFrames) requestAnimationFrame(runLoop);
      };
      (window as any).__ready = true;
      requestAnimationFrame(runLoop);
      return;
    }
    (window as any).__ready = true;
    return;
  } else if (kind === 'demo6') {
    // Визуальные кадры всех 6 новых состояний для проверки и слепого критика (?shot=demo6&frame=...)
    const frameKind = p.get('frame') || 'home_osago';
    const d = ctx.drive;
    if (frameKind === 'home_osago' || frameKind === 'home_kasko') {
      ctx.enterGarage();
      ctx.setTestWallet?.(40);
      const kaskoBtn = document.getElementById('insKasko') as HTMLButtonElement;
      const osagoBtn = document.getElementById('insOsago') as HTMLButtonElement;
      if (kaskoBtn.classList.contains('on')) kaskoBtn.click();
      if (osagoBtn.classList.contains('on')) osagoBtn.click();
      if (frameKind === 'home_osago') {
        osagoBtn.click();
      } else {
        kaskoBtn.click();
      }
      ctx.frame(1 / 60);
    } else if (frameKind === 'dps_debt') {
      await ctx.startDrive(true, 420);
      d.setSnow(false);
      d.traffic.clear();
      d.coins = 3;
      d.policeS = d.s + 110;
      d.stopAtPolice();
      for (let i = 0; i < 600 && d.phase !== 'protocol'; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, i / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'moto_toast') {
      await ctx.startDrive(true, 620);
      d.setSnow(false);
      d.traffic.clear();
      d.insurance = { kasko: false, osago: false, osagoPrice: 10 };
      d.coins = 40;
      d.lane = 0; d.d = 0; d.v = 30;
      await d.traffic.debugPlaceMoto(d.s + 10, 0, 60);
      for (let i = 0; i < 60 && d.crashes === 0; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, i / 60);
      for (let i = 0; i < 12; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 2 + i / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'crash_debt') {
      await ctx.startDrive(true, 540);
      d.setSnow(false);
      d.traffic.clear();
      d.insurance = { kasko: true, osago: false, osagoPrice: 10 };
      d.coins = 0;
      d.lane = 0; d.d = 0; d.v = 32;
      d.traffic.debugPlace('sedan', d.s + 9, 0, 58);
      for (let i = 0; i < 60 && d.crashes === 0; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, i / 60);
      for (let i = 0; i < 8; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 2 + i / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'headon_breakdown' || frameKind === 'total') {
      await ctx.startDrive(true, 500);
      d.setSnow(false);
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 40);
      (d as any).policeDays = [];
      d.policeS = null;
      const trTot = d.world.path.transitions[d.world.path.transitions.length - 1];
      d.s = trTot.sEnd + 120;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 0);
      d.traffic.clear();
      d.lane = 0; d.d = -1.75; d.v = 30;
      d.traffic.debugPlaceOncoming('sedan', d.s + 18, -1.75, 80);
      for (let i = 0; i < 420 && d.phase !== 'stopped'; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 1 + i / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'renewal_damaged') {
      await ctx.startDrive(true, 400);
      d.setSnow(false);
      ctx.frame(1 / 60);
      ctx.openTestRenewal?.(2, 55, 60, false);
      ctx.renderer.render(ctx.drive.scene, ctx.drive.camera, 0);
    } else if (frameKind === 'year_debt_cbr') {
      await ctx.startDrive(true, 420);
      d.setSnow(false);
      d.traffic.clear();
      d.coins = -35;
      d.health = 100;
      d.fuel = 100;
      (d as any).insuranceDays = 364.95;
      for (let i = 0; i < 20 && d.phase !== 'yearBreak'; i++) ctx.frame(1 / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'pit_banner') {
      await ctx.startDrive(true, 30);
      d.setSnow(false);
      d.traffic.clear();
      const ex = d.world.path.nextExit(0, 'repair');
      d.s = ex.s0 + 60;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.lane = 1; d.d = 3.5; d.v = 25;
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 1 }, 1);
      d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 1 }, 1.02);
      for (let i = 0; i < 40; i++) d.update(1 / 60, { throttle: 0, brake: 0, laneShift: 0 }, 1.1 + i / 60);
      ctx.frame(1 / 60);
    } else if (frameKind === 'oncoming_flash_live') {
      await ctx.startDrive(true, 450);
      d.setSnow(false);
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
      d.renewInsurance({ kasko: true, osago: true, osagoPrice: 10 }, 60);
      (d as any).policeDays = [];
      d.policeS = null;
      const trOn = d.world.path.transitions[d.world.path.transitions.length - 1];
      d.s = trOn.sEnd + 140;
      d.world.prime(d.s, d.world.path.frame(d.s).pos);
      d.traffic.clear();
      d.lane = 0; d.d = -1.75; d.v = 26;
      d.traffic.debugPlaceOncoming('sedan', d.s + 115, -1.75, 76);
      d.traffic.debugPlaceOncoming('truck', d.s + 185, -1.75, 72);
      d.traffic.debugPlaceOncoming('van', d.s + 150, -5.25, 78);
      ctx.frame(1 / 60);
      document.getElementById('loading')?.classList.remove('show');
      (window as any).__ready = true;
      let t0 = 0;
      let shifted = false;
      const step = (now: number) => {
        const dt = t0 ? Math.max(0, Math.min(0.05, (now - t0) / 1000)) : 1 / 60;
        t0 = now;
        const onc = d.traffic.vehicles.find((v) => v.dir < 0 && Math.abs(v.d - d.d) < 2.2 && v.s > d.s);
        if (!shifted && onc && onc.s - d.s < 28) {
          shifted = true;
          d.update(dt, { throttle: 0, brake: 0, laneShift: 1 }, now / 1000);
          ctx.renderer.render(d.scene, d.camera, dt);
        } else {
          ctx.frame(dt);
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    } else if (frameKind === 'police_depart_live') {
      await ctx.startDrive(true, 450);
      d.setSnow(false);
      d.traffic.clear();
      (d as any).policeDays = [];
      d.policeS = null;
      d.v = 24;
      d.startChase();
      for (let i = 0; i < 600 && !d.chase.done; i++) {
        d.update(1 / 60, { throttle: 0, brake: i > 10 && d.phase === 'drive' ? 1 : 0, laneShift: 0 }, 10 + i / 60);
      }
      const caughtBtn = document.getElementById('caughtAction');
      if (caughtBtn) caughtBtn.click();
      else d.resumeAfterCaught();
      d.traffic.clear();
      // Игрок едет чуть позади в левой полосе (~22 м/с), средняя свободна, патруль в правой догоняет медленную классику -> крупный план чистого объезда!
      d.lane = -1;
      d.d = -3.5;
      d.v = 22;
      d.chase.carS = d.s + 11;
      d.chase.carD = 3.5;
      d.chase.carV = 25;
      d.traffic.debugPlace('classic', d.chase.carS + 20, 1, 52);
      d.traffic.debugPlace('van', d.chase.carS + 64, 1, 56);
      // Подгоняем камеру сразу за машиной игрока (без облёта с пляжа)
      for (let i = 0; i < 6; i++) ctx.frame(1 / 60);
      document.getElementById('loading')?.classList.remove('show');
      (window as any).__ready = true;
      let t0 = 0;
      const step = (now: number) => {
        const dt = t0 ? Math.max(0, Math.min(0.05, (now - t0) / 1000)) : 1 / 60;
        t0 = now;
        ctx.frame(dt);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    } else if (frameKind === 'chase_year_carry_live') {
      await ctx.startDrive(true, 520);
      d.setSnow(false);
      d.traffic.clear();
      (d as any).policeDays = [];
      d.policeS = null;
      d.fuel = 100; d.health = 100;
      d.v = 34;
      d.startChase();
      (d as any).insuranceDays = 364.3;
      ctx.frame(1 / 60);
      document.getElementById('loading')?.classList.remove('show');
      (window as any).__ready = true;
      let t0 = 0;
      const step = (now: number) => {
        const dt = t0 ? Math.max(0, Math.min(0.05, (now - t0) / 1000)) : 1 / 60;
        t0 = now;
        if (d.phase === 'drive') ctx.frame(dt);
        else ctx.renderer.render(d.scene, d.camera, dt);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    }
    (window as any).__ready = true;
    return;
  } else if (kind === 'turntable' || kind === 'vehstill') {
    // 3D vehicle inspection & 360° turntable harness for vehicle-qa (replaces deleted /proto.html)
    const d = ctx.drive;
    const isWinter = p.get('snow') === '1';
    await ctx.startDrive(true, 460);
    d.setSnow(isWinter);
    d.traffic.clear();
    (d as any).policeDays = [];
    d.policeS = null;
    d.lane = 0;
    d.d = 0;
    d.v = 0;
    const car = (d as any).car;
    car.setLivery?.(p.get('livery') !== '0');
    const colorReq = p.get('color');
    if (colorReq === 'black' || colorReq === 'white') car.setPaintColor?.(colorReq);
    d.world.prime(d.s, d.world.path.frame(d.s).pos);
    ctx.frame(1 / 60);
    // Hide all HUD & overlays so 3D car is 100% unobstructed from every angle
    for (const id of ['hud', 'garage', 'loading', 'ctrlHint', 'touchHint']) {
      document.getElementById(id)?.classList.remove('show');
      document.getElementById(id)?.classList.add('hide');
    }
    const carRoot = car.root as THREE.Object3D;
    const cam = d.camera;
    const placeOrbit = (angleDeg: number, dist = 5.4, elev = 1.65, targetY = 0.68) => {
      const a = (angleDeg * Math.PI) / 180;
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(carRoot.quaternion);
      const left = new THREE.Vector3(1, 0, 0).applyQuaternion(carRoot.quaternion);
      const center = carRoot.position.clone().add(new THREE.Vector3(0, targetY, 0));
      const offset = forward.clone().multiplyScalar(Math.cos(a) * dist).add(left.clone().multiplyScalar(Math.sin(a) * dist));
      cam.position.copy(center).add(offset).add(new THREE.Vector3(0, elev - targetY, 0));
      cam.lookAt(center);
    };
    if (kind === 'vehstill') {
      const pose = p.get('pose') || 'rear_brake';
      car.setHeadlights?.(1);
      car.setBrake?.(0);
      car.setBlinker?.(0, false);
      if (pose === 'front_34') {
        placeOrbit(36, 5.2, 1.48);
      } else if (pose === 'right_34') {
        placeOrbit(248, 5.3, 1.50);
      } else if (pose === 'rear_cruise') {
        placeOrbit(180, 4.35, 1.38, 0.72);
      } else if (pose === 'rear_brake') {
        car.setBrake?.(1);
        placeOrbit(180, 4.35, 1.38, 0.72);
      } else if (pose === 'rear_hardbrake') {
        car.setEmergencyBrake?.(true, true);
        car.setBlinker?.(1, true);
        placeOrbit(186, 4.4, 1.40, 0.72);
      } else if (pose === 'winter_brake') {
        car.setBrake?.(1);
        placeOrbit(176, 4.4, 1.42, 0.72);
      } else {
        placeOrbit(180, 4.4, 1.4);
      }
      ctx.renderer.render(d.scene, cam, 0);
      ctx.renderer.render(d.scene, cam, 0);
      (window as any).__ready = true;
      return;
    }
    // Live 360° turntable + brake/blinker showcase (9 seconds: front -> left -> rear brake/blinker -> right -> front)
    car.setHeadlights?.(1);
    const startTs = performance.now();
    const loop = (now: number) => {
      const elapsed = (now - startTs) / 1000;
      const deg = 35 + Math.min(elapsed / 8.5, 1) * 360;
      const nearRear = deg >= 145 && deg <= 225;
      const brakeOn = nearRear && deg >= 162 && deg <= 215 ? 1 : 0;
      const essOn = nearRear && deg >= 192 && deg <= 215;
      const blinkOn = nearRear && Math.floor(elapsed * 4) % 2 === 0;
      car.setBrake?.(brakeOn);
      if (essOn) car.setEmergencyBrake?.(true, Math.floor(elapsed * 8) % 2 === 0);
      car.setBlinker?.(nearRear ? 1 : 0, blinkOn);
      placeOrbit(deg, 5.15, 1.50, 0.70);
      ctx.renderer.render(d.scene, cam, 1 / 60);
      requestAnimationFrame(loop);
    };
    (window as any).__ready = true;
    requestAnimationFrame(loop);
    return;
  } else {
    const intro = kind === 'intro';
    const colorReq = p.get('color');
    if (colorReq === 'black' || colorReq === 'white') {
      const sw = document.querySelector<HTMLButtonElement>(`#carColorPicker [data-color="${colorReq}"]`);
      if (sw && !sw.classList.contains('on')) sw.click();
    }
    if (p.get('livery') === '1') {
      const kaskoBtn = document.getElementById('insKasko');
      if (kaskoBtn && !kaskoBtn.classList.contains('on')) kaskoBtn.click();
    }
    let startAt = Number(p.get('s') || 200);
    const biomeReq = p.get('biome');
    if (biomeReq) {
      const bm = ctx.drive.world.path.biomes;
      for (let probe = 0; probe < 30000; probe += 400) {
        const seg = bm.segmentAt(probe);
        if (seg.id === biomeReq) {
          startAt = Math.round(seg.start + Math.min(480, (seg.end - seg.start) * 0.35));
          break;
        }
      }
    }
    await ctx.startDrive(!intro, startAt);
    if (p.has('month')) {
      const mReq = Number(p.get('month'));
      const dReq = Number(p.get('day') || 15);
      if (Number.isFinite(mReq) && mReq >= 1 && mReq <= 12) {
        ctx.drive.setCalendarOverride(mReq - 1, Number.isFinite(dReq) ? dReq : 15, true);
      }
    }
    if (p.get('cam') === 'far') ctx.drive.toggleCamera();
    const lane = Number(p.get('lane') || 1);
    ctx.drive.lane = lane;
    if (!intro) ctx.drive.d = lane * 3.5;
    const v = p.get('v');
    if (p.get('police')) ctx.drive.policeS = ctx.drive.s + Number(p.get('police'));
    if (p.get('at')) { ctx.drive.s = Number(p.get('at')); ctx.drive.policeS = null; }
    if (p.get('near')) {
      ctx.drive.traffic.clear();
      const s0 = ctx.drive.s;
      const nearS = Number(p.get('near'));
      ctx.drive.traffic.debugPlace('truck', s0 + 40, lane + (lane < 1 ? 1 : -1) * 1, 90);
      const requested = p.get('mk');
      const mk = requested === 'tow' || requested === 'limo' || requested === 'classic' ? requested : 'sedan';
      ctx.drive.traffic.debugPlace(mk, s0 + nearS, p.get('same') ? lane : lane + (lane < 1 ? 1 : -1) * 1, Number(p.get('mkv') || 88));
      ctx.drive.traffic.debugPlace('sedan', s0 + 60, lane === -1 ? 1 : -1, 90);
    }
    for (let i = 0; i < steps; i++) {
      if (v) ctx.drive.v = Number(v) / 3.6;
      ctx.frame(1 / 60);
    }
    const topH = Number(p.get('top') || 0);
    if (topH) {
      const cam = ctx.drive.camera, c = (ctx.drive.scene.getObjectByName('car') as THREE.Object3D).position;
      cam.position.set(c.x, c.y + topH, c.z - topH * 0.35);
      cam.lookAt(c.x, c.y, c.z + 4);
      ctx.renderer.render(ctx.drive.scene, cam, 0);
    }
  }
  (window as any).__ready = true;
}
