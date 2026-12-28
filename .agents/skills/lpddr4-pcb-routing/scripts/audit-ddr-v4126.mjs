#!/usr/bin/env node
/**
 * High-Speed BGA / DDR PCB Read-Only Offline Auditor (`pcb` & Phase-0 `capacity`).
 *
 * Modes:
 *   1. Phase-0 geometric layer-capacity pre-computation:
 *      node audit-ddr-v4126.mjs capacity <baseline.json> [--soc U1] [--dram U19]
 *
 *   2. 8-Layer DDR PCB patch audit:
 *      node audit-ddr-v4126.mjs pcb [--baseline <snap.json>] [--timing-mode eff] [--json-out <out.json>] <patch.json>
 *      Checks:
 *        - Anti-Spaghetti Gate (untuned bends <= 10, hard FAIL > 12)
 *        - Octilinear >= 94% overall, AND L2 (Bottom) nonOcti === 0
 *        - Quantized 45/90/180 deg arcs >= 98%, 0 90-deg trunk arcs, 0 fake-45 box corners, 0 sharp corners
 *        - 0 cross-net crossings, 0 same-net pretzel loops (>= 3.5 mil)
 *        - Real pad-radius TT/TV/TP/VV/VP/H2H clearance against baseline snapshot
 *        - Independent LPDDR4 / DDR4 timing domains (default `--timing-mode eff`)
 *        - L2 0201 decoupling matrix & L20 continuous reference check
 */

import fs from 'fs';
import path from 'path';

const mode = process.argv[2];
const rest = process.argv.slice(3);

if (!mode || !['pcb', 'capacity'].includes(mode)) {
  console.error('Usage:');
  console.error('  node audit-ddr-v4126.mjs pcb [--baseline <snap.json>] [--soc U1] [--dram U19] [--ca-side west|east|north|south] [--protocol lpddr4|ddr4] [--timing-mode eff|raw|auto] [--d2d-clr 6.0] [--min-clr <mil>] [--json-out <out.json>] <patch.json>');
  console.error('  node audit-ddr-v4126.mjs capacity <baseline.json> [--soc U1] [--dram U19] [--ca-side west|east|north|south] [--protocol lpddr4|ddr4] [--track-w 3.5] [--min-clr 4.02] [--json-out <out.json>]');
  process.exit(1);
}

// Shared helper: split DRAM pads into populated ball-bank sub-boxes vs central ball-free trench (gap >= 60 mil)
function detectDramBallBanks(dramPads, margin = 15) {
  const bboxOf = (list, m) => {
    if (!list.length) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of list) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX: +(minX - m).toFixed(1), maxX: +(maxX + m).toFixed(1), minY: +(minY - m).toFixed(1), maxY: +(maxY + m).toFixed(1) };
  };
  if (!dramPads.length) return { banks: [], trenchBox: null, orientation: 'none', trenchWidthMil: 0 };
  const findLargestGap = (vals) => {
    const uniq = [...new Set(vals.map((v) => Math.round(v * 2) / 2))].sort((a, b) => a - b);
    let best = { gap: 0, lo: 0, hi: 0 };
    for (let i = 0; i < uniq.length - 1; i++) {
      const g = uniq[i + 1] - uniq[i];
      if (g > best.gap) best = { gap: g, lo: uniq[i], hi: uniq[i + 1] };
    }
    return best;
  };
  const gx = findLargestGap(dramPads.map((p) => p.x));
  const gy = findLargestGap(dramPads.map((p) => p.y));
  const raw = bboxOf(dramPads, 0);
  if (gx.gap >= 60 && gy.gap >= 60) {
    const midX = (gx.lo + gx.hi) / 2;
    const midY = (gy.lo + gy.hi) / 2;
    const banks = [
      bboxOf(dramPads.filter((p) => p.x < midX && p.y < midY), margin),
      bboxOf(dramPads.filter((p) => p.x >= midX && p.y < midY), margin),
      bboxOf(dramPads.filter((p) => p.x < midX && p.y >= midY), margin),
      bboxOf(dramPads.filter((p) => p.x >= midX && p.y >= midY), margin),
    ].filter(Boolean);
    const vTrench = { minX: +(gx.lo + margin).toFixed(1), maxX: +(gx.hi - margin).toFixed(1), minY: raw.minY, maxY: raw.maxY };
    const hTrench = { minX: raw.minX, maxX: raw.maxX, minY: +(gy.lo + margin).toFixed(1), maxY: +(gy.hi - margin).toFixed(1) };
    const primaryVert = gx.gap >= gy.gap;
    return {
      banks,
      trenchBox: primaryVert ? vTrench : hTrench,
      crossTrenchBox: primaryVert ? hTrench : vTrench,
      trenchBoxes: [vTrench, hTrench],
      orientation: primaryVert ? 'vertical+horizontal' : 'horizontal+vertical',
      trenchWidthMil: +Math.max(0, (primaryVert ? gx.gap : gy.gap) - 2 * margin).toFixed(1),
      crossTrenchWidthMil: +Math.max(0, (primaryVert ? gy.gap : gx.gap) - 2 * margin).toFixed(1),
    };
  }
  if (gx.gap >= 60 && gx.gap >= gy.gap) {
    const mid = (gx.lo + gx.hi) / 2;
    const left = dramPads.filter((p) => p.x < mid);
    const right = dramPads.filter((p) => p.x >= mid);
    const banks = [bboxOf(left, margin), bboxOf(right, margin)].filter(Boolean);
    const trenchBox = { minX: +(gx.lo + margin).toFixed(1), maxX: +(gx.hi - margin).toFixed(1), minY: raw.minY, maxY: raw.maxY };
    return { banks, trenchBox, orientation: 'vertical', trenchWidthMil: +Math.max(0, gx.gap - 2 * margin).toFixed(1) };
  }
  if (gy.gap >= 60) {
    const mid = (gy.lo + gy.hi) / 2;
    const bot = dramPads.filter((p) => p.y < mid);
    const top = dramPads.filter((p) => p.y >= mid);
    const banks = [bboxOf(bot, margin), bboxOf(top, margin)].filter(Boolean);
    const trenchBox = { minX: raw.minX, maxX: raw.maxX, minY: +(gy.lo + margin).toFixed(1), maxY: +(gy.hi - margin).toFixed(1) };
    return { banks, trenchBox, orientation: 'horizontal', trenchWidthMil: +Math.max(0, gy.gap - 2 * margin).toFixed(1) };
  }
  return { banks: [bboxOf(dramPads, margin)], trenchBox: null, orientation: 'none', trenchWidthMil: 0 };
}

// ============================================================================
// MODE 2: 8-LAYER DDR-ONLY PCB PATCH AUDIT
// ============================================================================
async function runPcbAudit(args) {
  const MIL_TO_MM = 0.0254;
  let baselinePath = null;
  let jsonOutPath = null;
  let cliMinClr = null;
  let cliMinWidth = null;
  let cliSameNetClr = 3.5;
  let socDes = 'U1';
  let dramDes = 'U19';
  let caSide = 'west';
  let protocol = 'lpddr4';
  let timingModeCli = null;
  let d2dClrMil = 6.0;
  let maxL2NetsCli = null;
  let legacyWideGap = false;
  let viaWhitelistRaw = '';
  const patchPaths = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--baseline') baselinePath = args[++i];
    else if (a.startsWith('--baseline=')) baselinePath = a.slice('--baseline='.length);
    else if (a === '--json-out') jsonOutPath = args[++i];
    else if (a.startsWith('--json-out=')) jsonOutPath = a.slice('--json-out='.length);
    else if (a === '--min-clr') cliMinClr = Number(args[++i]);
    else if (a.startsWith('--min-clr=')) cliMinClr = Number(a.slice('--min-clr='.length));
    else if (a === '--min-width') cliMinWidth = Number(args[++i]);
    else if (a.startsWith('--min-width=')) cliMinWidth = Number(a.slice('--min-width='.length));
    else if (a === '--same-net-clr') cliSameNetClr = Number(args[++i]);
    else if (a.startsWith('--same-net-clr=')) cliSameNetClr = Number(a.slice('--same-net-clr='.length));
    else if (a === '--soc') socDes = String(args[++i] || 'U1');
    else if (a.startsWith('--soc=')) socDes = a.slice('--soc='.length) || 'U1';
    else if (a === '--dram') dramDes = String(args[++i] || 'U19');
    else if (a.startsWith('--dram=')) dramDes = a.slice('--dram='.length) || 'U19';
    else if (a === '--ca-side') caSide = String(args[++i] || 'west').toLowerCase();
    else if (a.startsWith('--ca-side=')) caSide = a.slice('--ca-side='.length).toLowerCase() || 'west';
    else if (a === '--protocol') protocol = String(args[++i] || 'lpddr4').toLowerCase();
    else if (a.startsWith('--protocol=')) protocol = a.slice('--protocol='.length).toLowerCase() || 'lpddr4';
    else if (a === '--timing-mode') timingModeCli = String(args[++i] || '').toLowerCase();
    else if (a.startsWith('--timing-mode=')) timingModeCli = a.slice('--timing-mode='.length).toLowerCase();
    else if (a === '--d2d-clr') d2dClrMil = Number(args[++i]);
    else if (a.startsWith('--d2d-clr=')) d2dClrMil = Number(a.slice('--d2d-clr='.length));
    else if (a === '--max-l2-nets') maxL2NetsCli = Number(args[++i]);
    else if (a.startsWith('--max-l2-nets=')) maxL2NetsCli = Number(a.slice('--max-l2-nets='.length));
    else if (a === '--legacy-wide-gap') legacyWideGap = true;
    else if (a === '--via-whitelist') viaWhitelistRaw = String(args[++i] || '');
    else if (a.startsWith('--via-whitelist=')) viaWhitelistRaw = a.slice('--via-whitelist='.length);
    else if (!a.startsWith('--')) patchPaths.push(a);
  }
  if (!['west', 'east', 'north', 'south'].includes(caSide)) caSide = 'west';
  if (!['lpddr4', 'ddr4'].includes(protocol)) protocol = 'lpddr4';
  let timingMode = timingModeCli || (legacyWideGap ? 'auto' : 'eff');
  if (!['auto', 'raw', 'eff'].includes(timingMode)) timingMode = legacyWideGap ? 'auto' : 'eff';
  const D2D_CLR_MIL = Number.isFinite(d2dClrMil) ? d2dClrMil : 6.0;
  const MAX_L2_NETS = Number.isFinite(maxL2NetsCli) ? maxL2NetsCli : (legacyWideGap ? 12 : 2);

  if (patchPaths.length === 0) {
    console.error('Usage: node audit-ddr-v4126.mjs pcb [--baseline <snap.json>] [--soc U1] [--dram U19] [--ca-side west|east|north|south] [--protocol lpddr4|ddr4] [--d2d-clr 6.0] [--min-clr <mil>] <patch.json>');
    process.exit(1);
  }

  const baseline = baselinePath && fs.existsSync(baselinePath)
    ? JSON.parse(fs.readFileSync(baselinePath, 'utf8'))
    : null;

  const MIN_CLR = cliMinClr ?? (baseline?.drcRules?.minClearanceMil) ?? 4.02;
  const MIN_WIDTH = cliMinWidth ?? (baseline?.drcRules?.minTrackWidthMil) ?? 3.5;
  const SAME_NET_CLR = cliSameNetClr;

  function dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); }

  function arcGeom(a) {
    const chord = dist(a.startX, a.startY, a.endX, a.endY);
    const rad = (a.arcAngle * Math.PI) / 180;
    const absRad = Math.abs(rad);
    if (chord < 1e-9 || absRad < 1e-6) {
      return { valid: false, r: Infinity, cx: (a.startX + a.endX) / 2, cy: (a.startY + a.endY) / 2, len: chord, startAng: 0, rad: 0 };
    }
    const r = chord / (2 * Math.sin(absRad / 2));
    const mx = (a.startX + a.endX) / 2, my = (a.startY + a.endY) / 2;
    const ux = (a.endX - a.startX) / chord, uy = (a.endY - a.startY) / chord;
    const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));
    const sgn = a.arcAngle > 0 ? 1 : -1;
    const side = absRad <= Math.PI ? sgn : -sgn;
    const cx = mx - uy * h * side, cy = my + ux * h * side;
    const startAng = Math.atan2(a.startY - cy, a.startX - cx);
    return { valid: true, r, cx, cy, len: r * absRad, startAng, rad };
  }

  function sampleArc(a, maxStepDeg = 6) {
    const g = arcGeom(a);
    if (!g.valid) return [[a.startX, a.startY], [a.endX, a.endY]];
    const steps = Math.max(6, Math.ceil(Math.abs(a.arcAngle) / maxStepDeg));
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = g.startAng + (g.rad * i) / steps;
      pts.push([g.cx + g.r * Math.cos(t), g.cy + g.r * Math.sin(t)]);
    }
    pts[0] = [a.startX, a.startY];
    pts[pts.length - 1] = [a.endX, a.endY];
    return pts;
  }

  function ptSegClosest(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return { d: Math.hypot(px - x1, py - y1), x: x1, y: y1 };
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    const cx = x1 + t * dx, cy = y1 + t * dy;
    return { d: Math.hypot(px - cx, py - cy), x: cx, y: cy };
  }

  function ptSegDist(px, py, x1, y1, x2, y2) {
    return ptSegClosest(px, py, x1, y1, x2, y2).d;
  }

  function orient(ax, ay, bx, by, cx, cy) {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  }

  function segsIntersect(x1, y1, x2, y2, x3, y3, x4, y4, eps = 1e-7) {
    if (
      Math.max(x1, x2) < Math.min(x3, x4) - eps || Math.max(x3, x4) < Math.min(x1, x2) - eps ||
      Math.max(y1, y2) < Math.min(y3, y4) - eps || Math.max(y3, y4) < Math.min(y1, y2) - eps
    ) return false;
    const o1 = orient(x1, y1, x2, y2, x3, y3), o2 = orient(x1, y1, x2, y2, x4, y4);
    const o3 = orient(x3, y3, x4, y4, x1, y1), o4 = orient(x3, y3, x4, y4, x2, y2);
    return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
           ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
  }

  function segSegDistInfo(x1, y1, x2, y2, x3, y3, x4, y4) {
    if (segsIntersect(x1, y1, x2, y2, x3, y3, x4, y4)) {
      return { d: 0, x: (x1 + x2 + x3 + x4) / 4, y: (y1 + y2 + y3 + y4) / 4, cross: true };
    }
    const c1 = ptSegClosest(x1, y1, x3, y3, x4, y4);
    const c2 = ptSegClosest(x2, y2, x3, y3, x4, y4);
    const c3 = ptSegClosest(x3, y3, x1, y1, x2, y2);
    const c4 = ptSegClosest(x4, y4, x1, y1, x2, y2);
    let best = { d: c1.d, x: (x1 + c1.x) / 2, y: (y1 + c1.y) / 2, cross: false };
    if (c2.d < best.d) best = { d: c2.d, x: (x2 + c2.x) / 2, y: (y2 + c2.y) / 2, cross: false };
    if (c3.d < best.d) best = { d: c3.d, x: (x3 + c3.x) / 2, y: (y3 + c3.y) / 2, cross: false };
    if (c4.d < best.d) best = { d: c4.d, x: (x4 + c4.x) / 2, y: (y4 + c4.y) / 2, cross: false };
    return best;
  }

  function ptToPadEdgeDist(px, py, pad) {
    const dx = px - pad.x, dy = py - pad.y;
    if (pad.isRound) return Math.hypot(dx, dy) - pad.rx;
    const rad = -((pad.rotation || 0) * Math.PI) / 180;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
    if (pad.shape === 'RECT' || pad.shape === 'ROUNDRECT' || pad.shape === 'POLYGON') {
      const qx = Math.abs(lx) - pad.rx, qy = Math.abs(ly) - pad.ry;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
    }
    if (pad.rx >= pad.ry) {
      const hs = Math.max(0, pad.rx - pad.ry);
      return Math.hypot(lx - Math.max(-hs, Math.min(hs, lx)), ly) - pad.ry;
    } else {
      const hs = Math.max(0, pad.ry - pad.rx);
      return Math.hypot(lx, ly - Math.max(-hs, Math.min(hs, ly))) - pad.rx;
    }
  }

  function segToPadEdgeDist(x1, y1, x2, y2, pad) {
    if (pad.isRound) return ptSegDist(pad.x, pad.y, x1, y1, x2, y2) - pad.rMax;
    const closest = ptSegClosest(pad.x, pad.y, x1, y1, x2, y2);
    let best = Math.min(
      ptToPadEdgeDist(x1, y1, pad),
      ptToPadEdgeDist(x2, y2, pad),
      ptToPadEdgeDist(closest.x, closest.y, pad)
    );
    if (best < pad.rMax + 20) {
      const steps = Math.max(8, Math.min(48, Math.ceil(dist(x1, y1, x2, y2) / 1.0)));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const d = ptToPadEdgeDist(x1 + t * (x2 - x1), y1 + t * (y2 - y1), pad);
        if (d < best) best = d;
      }
    }
    return best;
  }

  // Load pads from baseline + apply component placement overrides from patches
  const origComps = new Map();
  if (baseline) {
    const baseComps = [...(Array.isArray(baseline.components) ? baseline.components : [])];
    if (baseline.u1 && typeof baseline.u1 === 'object') baseComps.push(baseline.u1);
    if (baseline.u19 && typeof baseline.u19 === 'object') baseComps.push(baseline.u19);
    for (const c of baseComps) {
      const des = c && (c.designator || c.des || c.name);
      if (des) origComps.set(des, c);
    }
  }

  const loadedPatches = patchPaths.map((pp) => ({
    path: pp,
    name: path.basename(pp),
    data: JSON.parse(fs.readFileSync(pp, 'utf8')),
  }));

  const compOverrides = new Map();
  for (const { data: d } of loadedPatches) {
    for (const m of [...(d.placements || []), ...(d.componentMoves || []), ...(d.components || []), ...(d.l2Caps || []), ...(d.decaps || [])]) {
      const des = m && (m.designator || m.des || m.name);
      if (des && Number.isFinite(m.x) && Number.isFinite(m.y)) {
        compOverrides.set(des, m);
      }
    }
  }

  function normShape(s, rx, ry, compName = '', layer = 1) {
    const raw = Array.isArray(s) ? s[0] : s;
    const up = String(raw || '').toUpperCase();
    const is2PinPassive = /^(?:C|R|L|FB)/i.test(compName) || (layer === 2 && compName && compName !== socDes && compName !== dramDes);
    if (is2PinPassive && (!up || up === 'OVAL' || (up === 'ELLIPSE' && Math.abs(rx - ry) >= 0.05))) {
      return 'RECT';
    }
    return up || (Math.abs(rx - ry) < 0.05 ? 'ELLIPSE' : 'OVAL');
  }

  const pads = [];
  if (baseline) {
    const rawList = Array.isArray(baseline.pads)
      ? baseline.pads
      : (baseline.components || []).flatMap((c) => (c.pads || []).map((p) => ({ ...p, component: c.designator || c.des || c.name || '' })));
    for (const p of rawList) {
      const rx = Number(p.rx ?? (p.pw ? p.pw / 2 : (p.w ? p.w / 2 : (p.width ? p.width / 2 : (p.diameter ? p.diameter / 2 : 7.0)))));
      const ry = Number(p.ry ?? (p.ph ? p.ph / 2 : (p.h ? p.h / 2 : (p.height ? p.height / 2 : (p.diameter ? p.diameter / 2 : rx)))));
      let layer = Number(p.layer ?? 1);
      const holeDiam = Number(p.holeDiameter ?? (p.holeRad ? Number(p.holeRad) * 2 : 0));
      const isThrough = layer === 11 || p.isTH === true || p.isThrough === true || holeDiam > 0;
      let px = Number(p.x);
      let py = Number(p.y);
      let prot = Number(p.rot ?? p.rotation ?? 0);

      const compName = p.component || p.designator || p.des || '';
      const shape = normShape(p.shape, rx, ry, compName, layer);
      const ov = compOverrides.get(compName);
      const oc = origComps.get(compName);
      if (ov && oc) {
        let dx = px - Number(oc.x);
        let dy = py - Number(oc.y);
        const origLayer = Number(oc.layer ?? 1);
        const newLayer = Number(ov.layer ?? origLayer);
        // Verified live on EasyEDA Pro V4.1.123 (#53): layer=2 keeps local (dx, dy) un-mirrored
        // (e.g. C_DDR_D14 rot=0 lay=2 => Pad1=(x-10.8,y), Pad2=(x+10.8,y); rot=90 lay=2 => Pad1=(x,y-10.8), Pad2=(x,y+10.8)).
        if (!isThrough && origLayer !== newLayer) {
          layer = newLayer;
        }
        const origRot = Number(oc.rot ?? oc.rotation ?? 0);
        const newRot = Number(ov.rot ?? ov.rotation ?? origRot);
        const dRot = ((newRot - origRot) * Math.PI) / 180;
        const cos = Math.cos(dRot);
        const sin = Math.sin(dRot);
        px = Number(ov.x) + dx * cos - dy * sin;
        py = Number(ov.y) + dx * sin + dy * cos;
        prot = (prot + (newRot - origRot)) % 360;
      }

      pads.push({
        component: compName,
        pin: p.padNumber || p.pNum || p.number || '',
        net: p.net || '',
        layer,
        isThrough,
        x: px,
        y: py,
        rx,
        ry,
        rMax: Math.max(rx, ry),
        rotation: prot,
        shape,
        isRound: (shape === 'CIRCLE' || shape === 'ELLIPSE' || shape === 'OVAL') && Math.abs(rx - ry) < 0.1,
      });
    }
  }

  // Load patch primitives
  const allLines = [];
  const allArcs = [];
  const allVias = [];
  const l2Caps = [];

  for (const { name: src, data: d } of loadedPatches) {
    for (const l of (d.lines || [])) {
      allLines.push({
        ...l,
        startX: Number(l.startX ?? l.x1 ?? 0),
        startY: Number(l.startY ?? l.y1 ?? 0),
        endX: Number(l.endX ?? l.x2 ?? 0),
        endY: Number(l.endY ?? l.y2 ?? 0),
        _src: src,
      });
    }
    for (const a of (d.arcs || [])) {
      allArcs.push({
        ...a,
        startX: Number(a.startX ?? a.x1 ?? 0),
        startY: Number(a.startY ?? a.y1 ?? 0),
        endX: Number(a.endX ?? a.x2 ?? 0),
        endY: Number(a.endY ?? a.y2 ?? 0),
        _src: src,
      });
    }
    for (const v of (d.vias || [])) {
      allVias.push({
        net: v.net || '',
        x: Number(v.x),
        y: Number(v.y),
        diameter: Number(v.diameter || v.outerDiameter || 10),
        holeDiameter: Number(v.holeDiameter || v.drillDiameter || 5.91),
        _src: src,
      });
    }
    for (const c of [...(d.l2Caps || []), ...(d.decaps || []), ...(d.placements || []), ...(d.components || [])]) {
      const des = c && (c.designator || c.des || c.name || '');
      if (Number(c.layer) === 2 && /^C/i.test(des) && !l2Caps.some((x) => x.designator === des)) {
        const oc = origComps.get(des);
        // Real C0201 courtyard from live EasyEDA Pro V4.1.123 (bbox 60.1x36.8 mil)
        const realW = oc && oc.bbox ? (oc.bbox.maxX - oc.bbox.minX) : 60.1;
        const realH = oc && oc.bbox ? (oc.bbox.maxY - oc.bbox.minY) : 36.8;
        l2Caps.push({
          designator: des,
          x: Number(c.x),
          y: Number(c.y),
          rotation: Number(c.rot ?? c.rotation ?? 0),
          w: Number(c.width || realW),
          h: Number(c.height || realH),
        });
      }
    }
  }

  // 1. Geometry & DFM
  let octiCount = 0;
  let l2LinesCount = 0;
  let l2NonOctiCount = 0;
  let quantArcCount = 0;
  let boxy90Arcs = 0;
  const nonOctiSamples = [];
  const l2NonOctiSamples = [];
  const netLenMil = new Map();
  const netL1LenMil = new Map();
  const netStripLenMil = new Map();
  const prims = [];

  for (const l of allLines) {
    const len = dist(l.startX, l.startY, l.endX, l.endY);
    const ang = ((Math.atan2(l.endY - l.startY, l.endX - l.startX) * 180) / Math.PI + 360) % 180;
    const mod45 = Math.min(ang % 45, 45 - (ang % 45));
    const isOcti = len < 0.2 || mod45 <= 2.5;
    if (isOcti) octiCount++;
    else if (nonOctiSamples.length < 15) {
      nonOctiSamples.push({ net: l.net, layer: l.layer, start: [+l.startX.toFixed(2), +l.startY.toFixed(2)], end: [+l.endX.toFixed(2), +l.endY.toFixed(2)], angleDeg: +ang.toFixed(2) });
    }
    if (Number(l.layer) === 2) {
      l2LinesCount++;
      if (!isOcti) {
        l2NonOctiCount++;
        if (l2NonOctiSamples.length < 15) {
          l2NonOctiSamples.push({ net: l.net, start: [+l.startX.toFixed(2), +l.startY.toFixed(2)], end: [+l.endX.toFixed(2), +l.endY.toFixed(2)], angleDeg: +ang.toFixed(2) });
        }
      }
    }
    netLenMil.set(l.net, (netLenMil.get(l.net) || 0) + len);
    if (Number(l.layer) === 1 || Number(l.layer) === 2) netL1LenMil.set(l.net, (netL1LenMil.get(l.net) || 0) + len);
    else netStripLenMil.set(l.net, (netStripLenMil.get(l.net) || 0) + len);
    prims.push({
      id: prims.length, kind: 'line', layer: Number(l.layer), net: l.net || '',
      hw: Number(l.width || 3.5) / 2, src: l._src, len,
      x1: Number(l.startX), y1: Number(l.startY), x2: Number(l.endX), y2: Number(l.endY),
      segs: [[Number(l.startX), Number(l.startY), Number(l.endX), Number(l.endY)]],
      minX: Math.min(l.startX, l.endX), maxX: Math.max(l.startX, l.endX),
      minY: Math.min(l.startY, l.endY), maxY: Math.max(l.startY, l.endY),
    });
  }

  for (const a of allArcs) {
    const g = arcGeom(a);
    const absDeg = Math.abs(Number(a.arcAngle));
    if (Math.abs(absDeg - 45) <= 3 || Math.abs(absDeg - 90) <= 3 || Math.abs(absDeg - 180) <= 3) quantArcCount++;
    if (Math.abs(absDeg - 90) <= 5 && g.r <= 8.5) boxy90Arcs++;
    netLenMil.set(a.net, (netLenMil.get(a.net) || 0) + g.len);
    if (Number(a.layer) === 1 || Number(a.layer) === 2) netL1LenMil.set(a.net, (netL1LenMil.get(a.net) || 0) + g.len);
    else netStripLenMil.set(a.net, (netStripLenMil.get(a.net) || 0) + g.len);
    const pts = sampleArc(a);
    const segs = [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < pts.length - 1; k++) {
      const [x1, y1] = pts[k], [x2, y2] = pts[k + 1];
      segs.push([x1, y1, x2, y2]);
      minX = Math.min(minX, x1, x2); maxX = Math.max(maxX, x1, x2);
      minY = Math.min(minY, y1, y2); maxY = Math.max(maxY, y1, y2);
    }
    prims.push({
      id: prims.length, kind: 'arc', layer: Number(a.layer), net: a.net || '',
      hw: Number(a.width || 3.5) / 2, src: a._src, len: g.len, arcAngle: Number(a.arcAngle), r: g.r,
      x1: Number(a.startX), y1: Number(a.startY), x2: Number(a.endX), y2: Number(a.endY),
      segs, minX, maxX, minY, maxY,
    });
  }

  // 2. Sharp Corners & Anti-Spaghetti Gate
  const isTunedDdr = (net) => !/RESET/i.test(net) && /^(?:LP)?DDR4?_(DQ\d+|DMI?\d+|DQS\d+_?[PNTC]|CK\d*_?[PNTC](?:_?[AB])?|CLK[PN]|A\d+|CA\d+(?:_?[AB])?|BA\d+|BG\d+|ACT_?N|CKE\d*(?:_?[AB])?|CS\d*_?N?(?:_?[AB])?|ODT\d*(?:_?[AB])?)/i.test(net);
  const byNetLayer = new Map();
  for (const p of prims) {
    const k = `${p.net}@@${p.layer}`;
    if (!byNetLayer.has(k)) byNetLayer.set(k, []);
    byNetLayer.get(k).push(p);
  }

  const sharpCorners = [];
  const netBends = new Map();

  for (const [k, list] of byNetLayer.entries()) {
    const [net, layerStr] = k.split('@@');
    const layer = Number(layerStr);
    if (!netBends.has(net)) {
      netBends.set(net, { net, tuned: isTunedDdr(net), totalBends: 0, nonMeanderBends: 0, segCount: 0, layers: new Set() });
    }
    const st = netBends.get(net);
    st.segCount += list.length;
    st.layers.add(layer);
    for (const p of list) {
      if (p.kind === 'arc') {
        st.totalBends++;
        if (Math.abs(Math.abs(p.arcAngle) - 180) > 10) st.nonMeanderBends++;
      }
    }
    const ptKey = (x, y) => `${Math.round(x * 4)},${Math.round(y * 4)}`;
    const adj = new Map();
    for (const p of list) {
      const k1 = ptKey(p.x1, p.y1), k2 = ptKey(p.x2, p.y2);
      if (!adj.has(k1)) adj.set(k1, []);
      if (!adj.has(k2)) adj.set(k2, []);
      adj.get(k1).push({ p, end: 1 });
      adj.get(k2).push({ p, end: 2 });
    }
    for (const inc of adj.values()) {
      if (inc.length !== 2) continue;
      const [e1, e2] = inc;
      if (e1.p.kind !== 'line' || e2.p.kind !== 'line' || e1.p.len < 0.3 || e2.p.len < 0.3) continue;
      const v1x = e1.end === 1 ? e1.p.x2 - e1.p.x1 : e1.p.x1 - e1.p.x2;
      const v1y = e1.end === 1 ? e1.p.y2 - e1.p.y1 : e1.p.y1 - e1.p.y2;
      const v2x = e2.end === 1 ? e2.p.x2 - e2.p.x1 : e2.p.x1 - e2.p.x2;
      const v2y = e2.end === 1 ? e2.p.y2 - e2.p.y1 : e2.p.y1 - e2.p.y2;
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y))));
      const turnDeg = 180 - (Math.acos(dot) * 180) / Math.PI;
      if (turnDeg > 5.0) {
        st.totalBends++;
        st.nonMeanderBends++;
        const vx = e1.end === 1 ? e1.p.x1 : e1.p.x2;
        const vy = e1.end === 1 ? e1.p.y1 : e1.p.y2;
        sharpCorners.push({ net, layer, x: +vx.toFixed(2), y: +vy.toFixed(2), turnDeg: +turnDeg.toFixed(1) });
      }
    }
  }

  const spaghettiFails = [];
  const spaghettiWarns = [];
  for (const st of netBends.values()) {
    if (st.net === 'GND' || /^VCC/i.test(st.net)) continue;
    if (!st.tuned) {
      if (st.totalBends > 12) spaghettiFails.push({ net: st.net, totalBends: st.totalBends, segCount: st.segCount, limit: 12 });
      else if (st.totalBends > 10) spaghettiWarns.push({ net: st.net, totalBends: st.totalBends, segCount: st.segCount, limit: 10 });
    } else if (st.nonMeanderBends > 24 || st.totalBends > 90 || st.segCount > 110) {
      spaghettiFails.push({
        net: st.net,
        tuned: true,
        kind: 'TUNED_SPAGHETTI_FAIL',
        totalBends: st.totalBends,
        nonMeanderBends: st.nonMeanderBends,
        segCount: st.segCount,
        limits: { nonMeanderBends: 24, totalBends: 90, segCount: 110 },
      });
    } else if (st.nonMeanderBends > 18 || st.totalBends > 70 || st.segCount > 90) {
      spaghettiWarns.push({ net: st.net, tuned: true, totalBends: st.totalBends, nonMeanderBends: st.nonMeanderBends, segCount: st.segCount });
    }
  }

  // 3. Same-net terminal lookup & Pairwise DRC (TT, Same-Net Pretzel, TV, TP, VV, VP)
  const sameNetTerms = new Map();
  for (const p of pads) {
    if (!p.net) continue;
    if (!sameNetTerms.has(p.net)) sameNetTerms.set(p.net, []);
    sameNetTerms.get(p.net).push({ x: p.x, y: p.y, r: p.rMax + 2.0, layer: p.layer, isThrough: p.isThrough });
  }
  for (const v of allVias) {
    if (!v.net) continue;
    if (!sameNetTerms.has(v.net)) sameNetTerms.set(v.net, []);
    sameNetTerms.get(v.net).push({ x: v.x, y: v.y, r: v.diameter / 2 + 2.0, layer: 11, isThrough: true });
  }
  const insideSameNetTerm = (net, layer, x, y) => {
    const list = sameNetTerms.get(net);
    if (!list) return false;
    for (const t of list) {
      if (!t.isThrough && t.layer !== layer) continue;
      if (dist(x, y, t.x, t.y) <= t.r) return true;
    }
    return false;
  };
  const shareEndpoint = (a, b, tol = 0.5) =>
    dist(a.x1, a.y1, b.x1, b.y1) < tol || dist(a.x1, a.y1, b.x2, b.y2) < tol ||
    dist(a.x2, a.y2, b.x1, b.y1) < tol || dist(a.x2, a.y2, b.x2, b.y2) < tol;

  const defects = { diffCross: [], ttClr: [], sameNetCross: [], sameNetClr: [], tvClr: [], tpClr: [], vvClr: [], h2hClr: [], vpClr: [], l2Matrix: [] };
  const pushD = (b, o) => { b._total = (b._total || 0) + 1; if (b.length < 30) b.push(o); };

  const byLayer = new Map();
  for (const p of prims) {
    if (!byLayer.has(p.layer)) byLayer.set(p.layer, []);
    byLayer.get(p.layer).push(p);
  }

  for (const [layer, list] of byLayer.entries()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const margin = a.hw + b.hw + Math.max(MIN_CLR, SAME_NET_CLR) + 0.5;
        if (a.maxX + margin < b.minX || b.maxX + margin < a.minX || a.maxY + margin < b.minY || b.maxY + margin < a.minY) continue;
        if (a.net === b.net) {
          if (shareEndpoint(a, b)) continue;
          let best = { d: Infinity, x: 0, y: 0, cross: false };
          for (const s1 of a.segs) {
            for (const s2 of b.segs) {
              const info = segSegDistInfo(...s1, ...s2);
              if (info.d < best.d) best = info;
              if (best.cross) break;
            }
            if (best.cross) break;
          }
          const edgeClr = best.d - a.hw - b.hw;
          if (best.cross) pushD(defects.sameNetCross, { net: a.net, layer, x: +best.x.toFixed(2), y: +best.y.toFixed(2) });
          else if (edgeClr < SAME_NET_CLR && !insideSameNetTerm(a.net, layer, best.x, best.y)) {
            pushD(defects.sameNetClr, { net: a.net, layer, x: +best.x.toFixed(2), y: +best.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: SAME_NET_CLR });
          }
        } else {
          let best = { d: Infinity, x: 0, y: 0, cross: false };
          for (const s1 of a.segs) {
            for (const s2 of b.segs) {
              const info = segSegDistInfo(...s1, ...s2);
              if (info.d < best.d) best = info;
              if (best.cross) break;
            }
            if (best.cross) break;
          }
          const edgeClr = best.d - a.hw - b.hw;
          if (best.cross) pushD(defects.diffCross, { netA: a.net, netB: b.net, layer, x: +best.x.toFixed(2), y: +best.y.toFixed(2) });
          else if (edgeClr < MIN_CLR) {
            pushD(defects.ttClr, { netA: a.net, netB: b.net, layer, x: +best.x.toFixed(2), y: +best.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: MIN_CLR });
          }
        }
      }
    }
  }

  // TV
  for (const p of prims) {
    for (const v of allVias) {
      if (v.net && v.net === p.net) continue;
      const vr = v.diameter / 2;
      const pad = p.hw + vr + MIN_CLR + 0.5;
      if (v.x < p.minX - pad || v.x > p.maxX + pad || v.y < p.minY - pad || v.y > p.maxY + pad) continue;
      let minD = Infinity;
      for (const s of p.segs) minD = Math.min(minD, ptSegDist(v.x, v.y, ...s));
      const edgeClr = minD - p.hw - vr;
      if (edgeClr < MIN_CLR) {
        pushD(defects.tvClr, { trackNet: p.net, viaNet: v.net, layer: p.layer, x: +v.x.toFixed(2), y: +v.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: MIN_CLR });
      }
    }
  }

  // TP
  const padsByLayer = new Map();
  const thPads = [];
  for (const pad of pads) {
    if (pad.isThrough) thPads.push(pad);
    else {
      if (!padsByLayer.has(pad.layer)) padsByLayer.set(pad.layer, []);
      padsByLayer.get(pad.layer).push(pad);
    }
  }
  for (const p of prims) {
    const checkPad = (pad) => {
      if (pad.net && pad.net === p.net) return;
      const margin = p.hw + pad.rMax + MIN_CLR + 0.5;
      if (pad.x < p.minX - margin || pad.x > p.maxX + margin || pad.y < p.minY - margin || pad.y > p.maxY + margin) return;
      let minEdge = Infinity;
      for (const s of p.segs) minEdge = Math.min(minEdge, segToPadEdgeDist(...s, pad));
      const edgeClr = minEdge - p.hw;
      if (edgeClr < MIN_CLR) {
        pushD(defects.tpClr, { trackNet: p.net, padNet: pad.net, pad: `${pad.component}.${pad.pin}`, layer: p.layer, x: +pad.x.toFixed(2), y: +pad.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: MIN_CLR });
      }
    };
    for (const pad of (padsByLayer.get(p.layer) || [])) checkPad(pad);
    for (const pad of thPads) checkPad(pad);
  }

  // VV (diff-net copper) & H2H (ALL via pairs hole-to-hole >= 0.250mm = 9.843 mil per JLCPCB 8L live DRC #53)
  const H2H_MIN_MIL = 0.250 / MIL_TO_MM; // 9.8425 mil
  for (let i = 0; i < allVias.length; i++) {
    const a = allVias[i];
    for (let j = i + 1; j < allVias.length; j++) {
      const b = allVias[j];
      const cc = dist(a.x, a.y, b.x, b.y);
      const h2h = cc - a.holeDiameter / 2 - b.holeDiameter / 2;
      if (h2h < H2H_MIN_MIL) {
        pushD(defects.h2hClr, {
          netA: a.net, netB: b.net,
          xA: +a.x.toFixed(2), yA: +a.y.toFixed(2),
          xB: +b.x.toFixed(2), yB: +b.y.toFixed(2),
          measuredMm: +(h2h * MIL_TO_MM).toFixed(3),
          requiredMm: 0.250,
        });
      }
      if (a.net && a.net === b.net) continue;
      const edgeClr = cc - a.diameter / 2 - b.diameter / 2;
      if (edgeClr < MIN_CLR) {
        pushD(defects.vvClr, { netA: a.net, netB: b.net, xA: +a.x.toFixed(2), yA: +a.y.toFixed(2), xB: +b.x.toFixed(2), yB: +b.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: MIN_CLR });
      }
    }
  }

  // VP
  for (const v of allVias) {
    const vr = v.diameter / 2;
    for (const pad of pads) {
      if (pad.net && pad.net === v.net) continue;
      if (Math.abs(v.x - pad.x) > vr + pad.rMax + MIN_CLR + 1 || Math.abs(v.y - pad.y) > vr + pad.rMax + MIN_CLR + 1) continue;
      const edgeClr = ptToPadEdgeDist(v.x, v.y, pad) - vr;
      if (edgeClr < MIN_CLR) {
        pushD(defects.vpClr, { viaNet: v.net, padNet: pad.net, pad: `${pad.component}.${pad.pin}`, layer: pad.layer, x: +v.x.toFixed(2), y: +v.y.toFixed(2), measuredMil: +edgeClr.toFixed(2), requiredMil: MIN_CLR });
      }
    }
  }

  // L2 0201 Matrix check (if l2Caps present)
  for (let i = 0; i < l2Caps.length; i++) {
    const a = l2Caps[i];
    const rotNorm = ((a.rotation % 360) + 360) % 360;
    const isVert = rotNorm === 90 || rotNorm === 270;
    const aw = isVert ? a.h : a.w;
    const ah = isVert ? a.w : a.h;
    for (let j = i + 1; j < l2Caps.length; j++) {
      const b = l2Caps[j];
      const bRot = ((b.rotation % 360) + 360) % 360;
      const bVert = bRot === 90 || bRot === 270;
      const bw = bVert ? b.h : b.w;
      const bh = bVert ? b.w : b.h;
      const minDx = (aw + bw) / 2 + D2D_CLR_MIL - 0.1;
      const minDy = (ah + bh) / 2 + D2D_CLR_MIL - 0.1;
      if (Math.abs(a.x - b.x) < minDx && Math.abs(a.y - b.y) < minDy) {
        pushD(defects.l2Matrix, { type: 'CAP_OVERLAP', capA: a.designator, capB: b.designator, x: +a.x.toFixed(1), y: +a.y.toFixed(1), minDxMil: +minDx.toFixed(1), minDyMil: +minDy.toFixed(1) });
      }
    }
  }

  // -------------------- 4. Anti-Cheating Gates (Under-BGA 0201, Layer Discipline, Envelope, 45° Sawtooth, Diff Coupling, Detour Ratio) --------------------
  const antiCheat = {
    underBga0201: { total: l2Caps.length, inside: 0, pct: 100, evicted: [], socNonDdrCore: [], marginEvicted: [] },
    socNonDdrTrespass: [],
    l1Meanders: [],
    l1EndToEndNets: [],
    l1DeepBgaEscapes: [],
    l2SignalNets: [],
    l2BannedHighSpeedNets: [],
    l2DecapIntrusions: [],
    l20Vdd1Island: null,
    l20SplitCrossings: [],
    layerBalance: { l16Count: 0, l19Count: 0, diff: 0, imbalanceRatio: 0, l16CaCount: 0, l19CaCount: 0, caMaxShare: 0 },
    domainOutliers: [],
    throatPipeRack: [],
    envelope: {
      caSide,
      bgaMinX: null, bgaMaxX: null, bgaMinY: null, bgaMaxY: null,
      westOverhangMil: 0, eastOverhangMil: 0, northOverhangMil: 0, southOverhangMil: 0,
      limitWestMil: caSide === 'west' ? 90 : (caSide === 'east' ? 60 : 65),
      limitEastMil: caSide === 'east' ? 90 : (caSide === 'west' ? 60 : 65),
      limitNorthMil: caSide === 'north' ? 90 : (caSide === 'south' ? 60 : 65),
      limitSouthMil: caSide === 'south' ? 90 : (caSide === 'north' ? 60 : 65),
      worstWest: null, worstEast: null, worstNorth: null, worstSouth: null,
    },
    diagSawtooth: { arcs180On45: 0, zigzags90On45: 0, samples: [] },
    wideTrombones: [],
    outerEdgeBumps: [],
    sewingMachineVias: [],
    unreferencedBridgeVias: [],
    boxy90Corners: [],
    fake45BoxCorners: [],
    flatPaperclips: [],
    bgaFieldMeanders: [],
    ceilingOverflows: [],
    diffCoupling: [],
    detourFails: [],
    warnings: [],
    failures: [],
  };

  // Compute SoC & DRAM placed BGA footprint bounding boxes (from transformed pads + 25 mil package margin)
  function padsBbox(padList, margin = 25) {
    if (!padList.length) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of padList) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX: minX - margin, maxX: maxX + margin, minY: minY - margin, maxY: maxY + margin };
  }
  function compPadBbox(compName, margin = 25) {
    return padsBbox(pads.filter((p) => p.component === compName), margin);
  }
  const isDdrDomainNet = (net) => /^(?:DDR_|LPDDR4_|VCC_DDR|VCC1V8_DDR)/i.test(net || '') || /(?:VDDQ|VDD2|VDD1)/i.test(net || '');
  const socPads = pads.filter((p) => p.component === socDes);
  const socDdrPads = socPads.filter((p) => isDdrDomainNet(p.net));
  const socNonDdrPads = socPads.filter((p) => p.net && p.net !== 'GND' && !isDdrDomainNet(p.net));

  const socBox = compPadBbox(socDes, 25);
  const dramBox = compPadBbox(dramDes, 25);
  const socRawBox = compPadBbox(socDes, 0);
  const dramRawBox = compPadBbox(dramDes, 0);
  const dramPads = pads.filter((p) => p.component === dramDes);
  const dramBankInfo = detectDramBallBanks(dramPads, 15);
  const dramBallBanks = dramBankInfo.banks;
  const socDdrBox = (socNonDdrPads.length > 0 && socDdrPads.length > 0) ? padsBbox(socDdrPads, 25) : socBox;

  if (pads.length > 0 && (!socBox || !dramBox)) {
    antiCheat.failures.push(`MISSING_BGA_FOOTPRINT: soc(${socDes})=${socBox ? 'ok' : 'missing'}, dram(${dramDes})=${dramBox ? 'ok' : 'missing'}`);
  }

  const inBox = (x, y, b) => b && x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
  const distToBox = (x, y, b) => {
    if (!b) return Infinity;
    const dx = Math.max(b.minX - x, 0, x - b.maxX);
    const dy = Math.max(b.minY - y, 0, y - b.maxY);
    return Math.hypot(dx, dy);
  };

  // Gate 1: Under-BGA L2 0201 containment >= 80% inside dramBox U socDdrBox + SoC non-DDR core ban + margin eviction gate
  const l2Decap0201 = l2Caps.filter((c) => /^C_DDR(?:18)?_D\d+/i.test(c.designator || '') || (c.footprint && /0201/i.test(String(c.footprint))));
  const decapList = l2Decap0201.length > 0 ? l2Decap0201 : l2Caps;
  antiCheat.underBga0201.total = decapList.length;
  if (decapList.length > 0 && (socDdrBox || dramBox)) {
    for (const c of decapList) {
      if (inBox(c.x, c.y, dramBox) || inBox(c.x, c.y, socDdrBox)) {
        antiCheat.underBga0201.inside++;
      } else {
        antiCheat.underBga0201.evicted.push({ designator: c.designator, x: +c.x.toFixed(1), y: +c.y.toFixed(1) });
      }
      if (socNonDdrPads.length > 0 && inBox(c.x, c.y, socBox) && distToBox(c.x, c.y, socDdrBox) > 15.0) {
        antiCheat.underBga0201.socNonDdrCore.push({ designator: c.designator, x: +c.x.toFixed(1), y: +c.y.toFixed(1) });
      }
      const dMin = Math.min(distToBox(c.x, c.y, dramBox), distToBox(c.x, c.y, socDdrBox));
      if (dMin > 60.0) {
        antiCheat.underBga0201.marginEvicted.push({ designator: c.designator, x: +c.x.toFixed(1), y: +c.y.toFixed(1), distMil: +dMin.toFixed(1) });
      }
    }
    antiCheat.underBga0201.pct = +((antiCheat.underBga0201.inside / decapList.length) * 100).toFixed(1);
    if (antiCheat.underBga0201.pct < 80.0) {
      antiCheat.failures.push(`UNDER_BGA_0201=${antiCheat.underBga0201.pct}%<80% (${antiCheat.underBga0201.inside}/${decapList.length} inside ${dramDes}/${socDes}_DDR)`);
    }
    if (antiCheat.underBga0201.socNonDdrCore.length > 0) {
      antiCheat.failures.push(`SOC_NONDDR_CORE_DECAP_FAIL=${antiCheat.underBga0201.socNonDdrCore.length} (${antiCheat.underBga0201.socNonDdrCore.map((c) => c.designator).slice(0, 5).join(',')})`);
    }
    if (antiCheat.underBga0201.marginEvicted.length > 0) {
      antiCheat.failures.push(`EVICTED_MARGIN_DECAP_FAIL=${antiCheat.underBga0201.marginEvicted.length} (${antiCheat.underBga0201.marginEvicted.map((c) => `${c.designator}:${c.distMil}mil`).slice(0, 5).join(',')})`);
    }
  }

  // Gate 1b: Non-DDR SoC Core Signal Keep-Out (>= 15.0 mil across all signal layers)
  const isPowerNet = (n) => !n || n === 'GND' || /^V(CC|DD|BUS|SYS|BAT)/i.test(n);
  if (socNonDdrPads.length > 0) {
    let trespassTotal = 0;
    for (const p of prims) {
      if (isPowerNet(p.net)) continue;
      for (const pad of socNonDdrPads) {
        const margin = p.hw + pad.rMax + 15.0 + 0.5;
        if (pad.x < p.minX - margin || pad.x > p.maxX + margin || pad.y < p.minY - margin || pad.y > p.maxY + margin) continue;
        let minEdge = Infinity;
        for (const s of p.segs) minEdge = Math.min(minEdge, segToPadEdgeDist(...s, pad));
        const edgeClr = minEdge - p.hw;
        if (edgeClr < 15.0) {
          trespassTotal++;
          if (antiCheat.socNonDdrTrespass.length < 30) {
            antiCheat.socNonDdrTrespass.push({
              trackNet: p.net,
              padNet: pad.net,
              pad: `${pad.component}.${pad.pin}`,
              layer: p.layer,
              measuredMil: +edgeClr.toFixed(2),
              requiredMil: 15.0,
            });
          }
        }
      }
    }
    if (trespassTotal > 0) {
      antiCheat.failures.push(`SOC_NONDDR_TRESPASS_FAIL=${trespassTotal} (first=${antiCheat.socNonDdrTrespass[0].trackNet}@L${antiCheat.socNonDdrTrespass[0].layer}->${antiCheat.socNonDdrTrespass[0].pad})`);
    }
  }

  // Gate 2: Layer discipline (Tier 3 L2 decap/calibration tier: 0 DQ/DM/DQS/CK, <= MAX_L2_NETS overflow)
  const isCalibNet = (n) => /^LPDDR4_ZQ|^DDR_(RZQ|VREF)$/i.test(n || '');
  const isHighSpeedL2Ban = (n) => /^(?:LP)?DDR4?_(?:DQ\d+|DMI?\d+|DQS\d+_?[PTNC]|CK\d*_?[PTNC](?:_?[AB])?|CLK[PN])$|^DDR_A(?:4|10)$/i.test(n || '');
  const l1ArcsByNet = new Map();
  const l2SigSet = new Set();
  const l16SigSet = new Set();
  const l19SigSet = new Set();
  for (const p of prims) {
    if (isPowerNet(p.net)) continue;
    if (p.layer === 1 && p.kind === 'arc') {
      if (!l1ArcsByNet.has(p.net)) l1ArcsByNet.set(p.net, { count: 0, has180: false });
      const e = l1ArcsByNet.get(p.net);
      e.count++;
      if (Math.abs(p.arcAngle) >= 150) e.has180 = true;
    }
    if (!isCalibNet(p.net)) {
      if (p.layer === 2) l2SigSet.add(p.net);
      else if (p.layer === 16) l16SigSet.add(p.net);
      else if (p.layer === 19) l19SigSet.add(p.net);
    }
  }
  for (const [net, info] of l1ArcsByNet.entries()) {
    if (info.has180 || info.count >= 8) {
      antiCheat.l1Meanders.push({ net, arcsOnL1: info.count, has180: info.has180 });
    }
  }
  antiCheat.l2SignalNets = [...l2SigSet].sort();
  antiCheat.l2BannedHighSpeedNets = antiCheat.l2SignalNets.filter((n) => isHighSpeedL2Ban(n));
  // Check L2 non-calibration DDR signal segments intruding into L2 0201 decap courtyards (inflated by MIN_CLR)
  const l2DecapBoxes = decapList.map((c) => {
    const rNorm = ((c.rotation % 360) + 360) % 360;
    const isVert = rNorm === 90 || rNorm === 270;
    const hw = (isVert ? c.h : c.w) / 2 + MIN_CLR;
    const hh = (isVert ? c.w : c.h) / 2 + MIN_CLR;
    return { des: c.designator, minX: c.x - hw, maxX: c.x + hw, minY: c.y - hh, maxY: c.y + hh };
  });
  if (l2DecapBoxes.length > 0) {
    for (const p of prims) {
      if (p.layer !== 2 || isPowerNet(p.net) || isCalibNet(p.net)) continue;
      for (const cb of l2DecapBoxes) {
        if (p.maxX < cb.minX || p.minX > cb.maxX || p.maxY < cb.minY || p.minY > cb.maxY) continue;
        if (antiCheat.l2DecapIntrusions.length < 30) {
          antiCheat.l2DecapIntrusions.push({ net: p.net, cap: cb.des, x: +((p.x1 + p.x2) / 2).toFixed(1), y: +((p.y1 + p.y2) / 2).toFixed(1) });
        }
        break;
      }
    }
  }
  const l2SanityMax = Math.max(10, Math.ceil((new Set([...prims.filter((p) => !isPowerNet(p.net)).map((p) => p.net)]).size) * 0.16));

  // Gate 2b: Offline L20 (layer 20) 1.8V (VCC1V8_DDR / VDD1) split-plane crossing check for L19 & L2 signals
  function extractPourPoly(pour) {
    if (!pour || typeof pour !== 'object') return null;
    const rawPoly = pour.polygon || pour.poly || pour.complexPolygon || pour.path || pour.points || pour.vertices;
    let ring = null;
    if (Array.isArray(rawPoly) && rawPoly.length >= 5 && rawPoly[0] === 'R') {
      const minX = Number(rawPoly[1]), maxY = Number(rawPoly[2]), w = Number(rawPoly[3]), h = Number(rawPoly[4]);
      if ([minX, maxY, w, h].every(Number.isFinite)) {
        ring = [[minX, maxY - h], [minX + w, maxY - h], [minX + w, maxY], [minX, maxY]];
      }
    } else if (Array.isArray(rawPoly) && rawPoly.length >= 3) {
      if (Array.isArray(rawPoly[0])) {
        ring = rawPoly.map((pt) => [Number(pt[0]), Number(pt[1])]).filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
      } else if (typeof rawPoly[0] === 'object' && rawPoly[0] !== null) {
        ring = rawPoly.map((pt) => [Number(pt.x), Number(pt.y)]).filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
      } else if (typeof rawPoly[0] === 'number' && rawPoly.length >= 6) {
        ring = [];
        for (let k = 0; k + 1 < rawPoly.length; k += 2) ring.push([Number(rawPoly[k]), Number(rawPoly[k + 1])]);
      }
    }
    if (!ring || ring.length < 3) {
      if (Array.isArray(pour.rect) && pour.rect.length >= 4 && pour.rect.slice(0, 4).every(Number.isFinite)) {
        const rx1 = Math.min(Number(pour.rect[0]), Number(pour.rect[2]));
        const rx2 = Math.max(Number(pour.rect[0]), Number(pour.rect[2]));
        const ry1 = Math.min(Number(pour.rect[1]), Number(pour.rect[3]));
        const ry2 = Math.max(Number(pour.rect[1]), Number(pour.rect[3]));
        ring = [[rx1, ry1], [rx2, ry1], [rx2, ry2], [rx1, ry2]];
      } else {
        const bb = pour.bbox || (Number.isFinite(pour.minX) && Number.isFinite(pour.maxX) ? pour : null);
        if (bb && [bb.minX, bb.maxX, bb.minY, bb.maxY].every(Number.isFinite)) {
          ring = [[Number(bb.minX), Number(bb.minY)], [Number(bb.maxX), Number(bb.minY)], [Number(bb.maxX), Number(bb.maxY)], [Number(bb.minX), Number(bb.maxY)]];
        }
      }
    }
    if (!ring || ring.length < 3) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    return { ring, bbox: { minX: +minX.toFixed(1), maxX: +maxX.toFixed(1), minY: +minY.toFixed(1), maxY: +maxY.toFixed(1) } };
  }
  function ptInPoly(px, py, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      const hit = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }
  function segCrossesPolyBoundary(x1, y1, x2, y2, poly) {
    const in1 = ptInPoly(x1, y1, poly.ring);
    const in2 = ptInPoly(x2, y2, poly.ring);
    if (in1 !== in2) return true;
    const r = poly.ring;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if (segsIntersect(x1, y1, x2, y2, r[j][0], r[j][1], r[i][0], r[i][1])) return true;
    }
    return false;
  }

  const rawPours = [];
  if (baseline) rawPours.push(...(baseline.pours || []), ...(baseline.copperRegions || []), ...(baseline.polygons || []));
  for (const { data: d } of loadedPatches) rawPours.push(...(d.pours || []), ...(d.copperRegions || []), ...(d.polygons || []));
  const l20ExplicitPolys = [];
  for (const pr of rawPours) {
    if (Number(pr.layer) === 20 && /1V8|VDD1/i.test(String(pr.net || ''))) {
      const parsed = extractPourPoly(pr);
      if (parsed) l20ExplicitPolys.push(parsed);
    }
  }
  let l20IslandSource = null;
  let l20IslandPolys = [];
  if (l20ExplicitPolys.length > 0) {
    l20IslandSource = 'explicit-pour';
    l20IslandPolys = l20ExplicitPolys;
  } else {
    const vdd1Pts = [];
    for (const p of pads) {
      if (/1V8|VDD1/i.test(p.net || '') && (p.component === dramDes || p.layer === 2)) vdd1Pts.push({ x: p.x, y: p.y });
    }
    for (const v of allVias) {
      if (/1V8|VDD1/i.test(v.net || '')) vdd1Pts.push({ x: v.x, y: v.y });
    }
    for (const c of l2Caps) {
      if (/18|VDD1/i.test(c.designator || '')) vdd1Pts.push({ x: c.x, y: c.y });
    }
    if (vdd1Pts.length >= 3) {
      const ib = padsBbox(vdd1Pts, 8);
      l20IslandSource = 'inferred-vdd1-cluster';
      l20IslandPolys = [{
        ring: [[ib.minX, ib.minY], [ib.maxX, ib.minY], [ib.maxX, ib.maxY], [ib.minX, ib.maxY]],
        bbox: { minX: +ib.minX.toFixed(1), maxX: +ib.maxX.toFixed(1), minY: +ib.minY.toFixed(1), maxY: +ib.maxY.toFixed(1) },
      }];
    }
  }
  if (l20IslandSource) {
    antiCheat.l20Vdd1Island = { source: l20IslandSource, count: l20IslandPolys.length, bboxes: l20IslandPolys.map((p) => p.bbox) };
    const seenSplit = new Set();
    for (const p of prims) {
      if ((p.layer !== 19 && p.layer !== 2) || isPowerNet(p.net) || isCalibNet(p.net)) continue;
      const key = `${p.net}@@${p.layer}`;
      if (seenSplit.has(key)) continue;
      let crossed = false;
      for (const poly of l20IslandPolys) {
        const bb = poly.bbox;
        if (p.maxX < bb.minX || p.minX > bb.maxX || p.maxY < bb.minY || p.minY > bb.maxY) continue;
        for (const s of p.segs) {
          if (segCrossesPolyBoundary(...s, poly)) { crossed = true; break; }
        }
        if (crossed) break;
      }
      if (crossed) {
        seenSplit.add(key);
        antiCheat.l20SplitCrossings.push({
          net: p.net,
          layer: p.layer,
          source: l20IslandSource,
          x: +((p.x1 + p.x2) / 2).toFixed(1),
          y: +((p.y1 + p.y2) / 2).toFixed(1),
        });
      }
    }
  }
  const l20SplitL2 = antiCheat.l20SplitCrossings.filter((c) => c.layer === 2);
  const l20SplitL19 = antiCheat.l20SplitCrossings.filter((c) => c.layer === 19);
  if (l20IslandSource === 'explicit-pour' && antiCheat.l20SplitCrossings.length > 0) {
    antiCheat.failures.push(`L20_SPLIT_CROSSING_FAIL=${antiCheat.l20SplitCrossings.length} (L2:${l20SplitL2.length}, L19:${l20SplitL19.length}, first=${antiCheat.l20SplitCrossings[0].net}@L${antiCheat.l20SplitCrossings[0].layer})`);
  } else if (l20IslandSource === 'inferred-vdd1-cluster' && l20SplitL19.length > 0) {
    antiCheat.warnings.push(`L20_SPLIT_CROSSING_WARN: ${l20SplitL19.length} L19 net(s) cross inferred VDD1 cluster (${l20SplitL19.map((c) => c.net).slice(0, 6).join(',')})`);
  }

  if (antiCheat.l2BannedHighSpeedNets.length > 0 || antiCheat.l2DecapIntrusions.length > 0 || l20SplitL2.length > 0 || antiCheat.l2SignalNets.length > l2SanityMax) {
    antiCheat.failures.push(`L2_HIGHWAY_FAIL: bannedHighSpeed=${antiCheat.l2BannedHighSpeedNets.length}, decapIntrusions=${antiCheat.l2DecapIntrusions.length}, l20SplitL2=${l20SplitL2.length}, l2Nets=${antiCheat.l2SignalNets.length} (max=${l2SanityMax})`);
  }

  // Gate 3a: Orientation-adaptive lateral envelope (CA-side <= 90 mil, opposite side <= 20 mil)
  if (socBox && dramBox) {
    const bgaMinX = Math.min(socBox.minX, dramBox.minX);
    const bgaMaxX = Math.max(socBox.maxX, dramBox.maxX);
    const bgaMinY = Math.min(socBox.minY, dramBox.minY);
    const bgaMaxY = Math.max(socBox.maxY, dramBox.maxY);
    antiCheat.envelope.bgaMinX = +bgaMinX.toFixed(1);
    antiCheat.envelope.bgaMaxX = +bgaMaxX.toFixed(1);
    antiCheat.envelope.bgaMinY = +bgaMinY.toFixed(1);
    antiCheat.envelope.bgaMaxY = +bgaMaxY.toFixed(1);
    for (const p of prims) {
      if (isPowerNet(p.net) || /^LPDDR4_ZQ|^DDR_(RZQ|VREF)$/i.test(p.net)) continue;
      const wOver = bgaMinX - p.minX;
      const eOver = p.maxX - bgaMaxX;
      const nOver = p.maxY - bgaMaxY;
      const sOver = bgaMinY - p.minY;
      if (wOver > antiCheat.envelope.westOverhangMil) {
        antiCheat.envelope.westOverhangMil = +wOver.toFixed(1);
        antiCheat.envelope.worstWest = { net: p.net, layer: p.layer, minX: +p.minX.toFixed(1) };
      }
      if (eOver > antiCheat.envelope.eastOverhangMil) {
        antiCheat.envelope.eastOverhangMil = +eOver.toFixed(1);
        antiCheat.envelope.worstEast = { net: p.net, layer: p.layer, maxX: +p.maxX.toFixed(1) };
      }
      if (nOver > antiCheat.envelope.northOverhangMil) {
        antiCheat.envelope.northOverhangMil = +nOver.toFixed(1);
        antiCheat.envelope.worstNorth = { net: p.net, layer: p.layer, maxY: +p.maxY.toFixed(1) };
      }
      if (sOver > antiCheat.envelope.southOverhangMil) {
        antiCheat.envelope.southOverhangMil = +sOver.toFixed(1);
        antiCheat.envelope.worstSouth = { net: p.net, layer: p.layer, minY: +p.minY.toFixed(1) };
      }
    }
    if (caSide === 'west' || caSide === 'east') {
      if (antiCheat.envelope.westOverhangMil > antiCheat.envelope.limitWestMil) {
        antiCheat.failures.push(`WEST_OVERHANG=${antiCheat.envelope.westOverhangMil}mil>${antiCheat.envelope.limitWestMil}mil (${antiCheat.envelope.worstWest?.net}@L${antiCheat.envelope.worstWest?.layer})`);
      }
      if (antiCheat.envelope.eastOverhangMil > antiCheat.envelope.limitEastMil) {
        antiCheat.failures.push(`EAST_OVERHANG=${antiCheat.envelope.eastOverhangMil}mil>${antiCheat.envelope.limitEastMil}mil (${antiCheat.envelope.worstEast?.net}@L${antiCheat.envelope.worstEast?.layer})`);
      }
      if (antiCheat.envelope.southOverhangMil > antiCheat.envelope.limitSouthMil) {
        antiCheat.failures.push(`SOUTH_OVERHANG=${antiCheat.envelope.southOverhangMil}mil>${antiCheat.envelope.limitSouthMil}mil (${antiCheat.envelope.worstSouth?.net}@L${antiCheat.envelope.worstSouth?.layer})`);
      }
    } else {
      if (antiCheat.envelope.northOverhangMil > antiCheat.envelope.limitNorthMil) {
        antiCheat.failures.push(`NORTH_OVERHANG=${antiCheat.envelope.northOverhangMil}mil>${antiCheat.envelope.limitNorthMil}mil (${antiCheat.envelope.worstNorth?.net}@L${antiCheat.envelope.worstNorth?.layer})`);
      }
      if (antiCheat.envelope.southOverhangMil > antiCheat.envelope.limitSouthMil) {
        antiCheat.failures.push(`SOUTH_OVERHANG=${antiCheat.envelope.southOverhangMil}mil>${antiCheat.envelope.limitSouthMil}mil (${antiCheat.envelope.worstSouth?.net}@L${antiCheat.envelope.worstSouth?.layer})`);
      }
    }
  }

  // Gate 3b: ZERO 45-deg diagonal sawtooth meanders
  for (const p of prims) {
    if (p.kind !== 'arc' || isPowerNet(p.net)) continue;
    const absDeg = Math.abs(p.arcAngle);
    if (absDeg >= 150 && absDeg <= 210) {
      const chordAng = ((Math.atan2(p.y2 - p.y1, p.x2 - p.x1) * 180) / Math.PI + 360) % 90;
      // Orthogonal H/V trombone has chord near 0° or 90°; 45° diagonal sawtooth has chord near 45° (20°..70°)
      if (chordAng >= 20 && chordAng <= 70) {
        antiCheat.diagSawtooth.arcs180On45++;
        if (antiCheat.diagSawtooth.samples.length < 15) {
          antiCheat.diagSawtooth.samples.push({ net: p.net, layer: p.layer, x: +((p.x1 + p.x2) / 2).toFixed(1), y: +((p.y1 + p.y2) / 2).toFixed(1), chordMod90: +chordAng.toFixed(1), arcAngle: p.arcAngle });
        }
      }
    }
  }
  if (antiCheat.diagSawtooth.arcs180On45 > 0) {
    antiCheat.failures.push(`DIAG_45_SAWTOOTH_ARCS=${antiCheat.diagSawtooth.arcs180On45}`);
  }

  // Gate 3d (computed before 3c so valid U-trombone detour can be subtracted from base trunk):
  // Hard Meander Amplitude Cap (paired parallel legs flanking a 180° arc <= 60 mil, total peak-to-peak <= 2.0 mm)
  const tromboneDetourByNet = new Map();
  for (const [k, list] of byNetLayer.entries()) {
    const [net, layerStr] = k.split('@@');
    const layer = Number(layerStr);
    if (isPowerNet(net)) continue;
    const arcs180List = list.filter((q) => q.kind === 'arc' && Math.abs(q.arcAngle) >= 150 && Math.abs(q.arcAngle) <= 210);
    const leg180RefCount = new Map();
    for (const a180 of arcs180List) {
      for (const q of list) {
        if (q.kind !== 'line') continue;
        if (
          dist(q.x1, q.y1, a180.x1, a180.y1) < 0.8 || dist(q.x2, q.y2, a180.x1, a180.y1) < 0.8 ||
          dist(q.x1, q.y1, a180.x2, a180.y2) < 0.8 || dist(q.x2, q.y2, a180.x2, a180.y2) < 0.8
        ) {
          leg180RefCount.set(q.id, (leg180RefCount.get(q.id) || 0) + 1);
        }
      }
    }
    for (const p of arcs180List) {
      // Find flanking straight line segments attached to start (x1,y1) and end (x2,y2)
      const leg1 = list.find((q) => q.kind === 'line' && (dist(q.x1, q.y1, p.x1, p.y1) < 0.8 || dist(q.x2, q.y2, p.x1, p.y1) < 0.8));
      const leg2 = list.find((q) => q.kind === 'line' && q.id !== leg1?.id && (dist(q.x1, q.y1, p.x2, p.y2) < 0.8 || dist(q.x2, q.y2, p.x2, p.y2) < 0.8));
      if (!leg1 || !leg2) continue;
      // Check if leg1 & leg2 are approximately parallel (trombone U-fork or continuous S-wave)
      const u1x = (leg1.x2 - leg1.x1) / (leg1.len || 1), u1y = (leg1.y2 - leg1.y1) / (leg1.len || 1);
      const u2x = (leg2.x2 - leg2.x1) / (leg2.len || 1), u2y = (leg2.y2 - leg2.y1) / (leg2.len || 1);
      if (Math.abs(u1x * u2x + u1y * u2y) > 0.9) {
        const legLen = Math.min(leg1.len, leg2.len);
        const w1 = leg1.len / Math.max(1, leg180RefCount.get(leg1.id) || 1);
        const w2 = leg2.len / Math.max(1, leg180RefCount.get(leg2.id) || 1);
        const arcAdded = Number.isFinite(p.r) ? Math.max(0, (Math.PI - 2) * p.r) : 0;
        tromboneDetourByNet.set(net, (tromboneDetourByNet.get(net) || 0) + w1 + w2 + arcAdded);
        if (legLen > 60.0) {
          antiCheat.wideTrombones.push({
            net,
            layer,
            x: +((p.x1 + p.x2) / 2).toFixed(1),
            y: +((p.y1 + p.y2) / 2).toFixed(1),
            legLenMil: +legLen.toFixed(1),
            limitMil: 60.0,
          });
        }
      }
    }
  }
  if (antiCheat.wideTrombones.length > 0) {
    const worst = antiCheat.wideTrombones.reduce((a, b) => (b.legLenMil > a.legLenMil ? b : a));
    antiCheat.failures.push(`WIDE_TROMBONE_FAIL=${antiCheat.wideTrombones.length} (worst=${worst.net}@L${worst.layer}:${worst.legLenMil}mil>60mil)`);
  }

  // Gate 3c: Base trunk detour ratio <= 1.65 across signal nets (subtracting verified U-trombone detour,
  // while permitting shorter pins inside a tuned Byte/CA domain to macro-divert smoothly up to their domain's 1.65-legal anchor)
  const detourDomainOf = (n) => {
    const up = String(n || '').toUpperCase();
    const mDq = up.match(/^(?:LP)?DDR4?_DQ(\d+)$/);
    if (mDq) return `Byte${Math.floor(Number(mDq[1]) / 8)}`;
    const mDm = up.match(/^(?:LP)?DDR4?_DMI?(\d+)$/);
    if (mDm) return `Byte${Number(mDm[1])}`;
    const mDqs = up.match(/^(?:LP)?DDR4?_DQS(\d+)_?[PTNC]$/);
    if (mDqs) return `Byte${Number(mDqs[1])}`;
    if (/RESET/i.test(up)) return null;
    if (protocol === 'ddr4') {
      return /^DDR4?_(?:A\d+|BG\d+|BA\d+|ACT_?N|CKE\d*|CS\d*_?N?|ODT\d*|RAS_?N|CAS_?N|WE_?N|PAR|CK0?_?[PTNC]|CLK[PN])$/i.test(up) ? 'CA' : null;
    }
    const caASet = new Set(['DDR_A6','DDR_A12','DDR_A11','DDR_A13','DDR_A2','DDR_A9','DDR_A8','DDR_A0','DDR_BA0','DDR_BG0','DDR_A7','DDR_A4','DDR_A10']);
    const caBSet = new Set(['DDR_A15','DDR_CKE','DDR_CS0N','DDR_ACTN','DDR_ODT0','DDR_A3','DDR_A1','DDR_BA1','DDR_A16','DDR_A14','DDR_A5','DDR_CLKP','DDR_CLKN']);
    if (caASet.has(up) || /^(?:LP)?DDR4?_(?:CA[0-5]|CS\d*|CKE\d*|ODT\d*|CK_?[PTNC])_?A$/i.test(up)) return 'CA_A';
    if (caBSet.has(up) || /^(?:LP)?DDR4?_(?:CA[0-5]|CS\d*|CKE\d*|ODT\d*|CK_?[PTNC])_?B$/i.test(up)) return 'CA_B';
    return null;
  };
  const netViaDelayMil = (n) => {
    let vc = 0;
    for (const v of allVias) if (v.net === n) vc++;
    return Math.min(vc, 4) * (1.2 / MIL_TO_MM);
  };
  const estBaseEffMilOf = (n, baseMil) => {
    const l1Frac = (netLenMil.get(n) || 0) > 0 ? ((netL1LenMil.get(n) || 0) / (netLenMil.get(n) || 1)) : 0;
    const factor = 1.0 - 0.15 * l1Frac;
    return baseMil * factor + netViaDelayMil(n);
  };
  const domLegalEffAnchor = new Map();
  for (const [net] of netLenMil.entries()) {
    if (isPowerNet(net)) continue;
    const dom = detourDomainOf(net);
    if (!dom) continue;
    const p1 = pads.find((p) => p.component === socDes && p.net === net);
    const p19 = pads.find((p) => p.component === dramDes && p.net === net);
    if (!p1 || !p19) continue;
    const manh = Math.abs(p1.x - p19.x) + Math.abs(p1.y - p19.y);
    const capMm = /^Byte/.test(dom) ? 28.0 : 31.0;
    const legalEff = Math.min(capMm / MIL_TO_MM, estBaseEffMilOf(net, 1.65 * manh));
    if (legalEff > (domLegalEffAnchor.get(dom) || 0)) domLegalEffAnchor.set(dom, legalEff);
  }
  for (const [net, totalMil] of netLenMil.entries()) {
    if (isPowerNet(net)) continue;
    const p1 = pads.find((p) => p.component === socDes && p.net === net);
    const p19 = pads.find((p) => p.component === dramDes && p.net === net);
    if (!p1 || !p19) continue;
    const manh = Math.abs(p1.x - p19.x) + Math.abs(p1.y - p19.y);
    if (manh < 150) continue;
    const trombMil = tromboneDetourByNet.get(net) || 0;
    const estBaseTrunkMil = Math.max(0, totalMil - trombMil);
    const ratio = +(estBaseTrunkMil / manh).toFixed(2);
    const dom = detourDomainOf(net);
    const domAnchor = dom ? (domLegalEffAnchor.get(dom) || 0) : 0;
    const baseEffMil = estBaseEffMilOf(net, estBaseTrunkMil);
    if (ratio > 1.65 && (!dom || baseEffMil > domAnchor + 31.5)) {
      antiCheat.detourFails.push({
        net,
        actualMil: +totalMil.toFixed(1),
        tromboneDetourMil: +trombMil.toFixed(1),
        estBaseTrunkMil: +estBaseTrunkMil.toFixed(1),
        manhattanMil: +manh.toFixed(1),
        ratio,
        limit: 1.65,
      });
    }
  }
  if (antiCheat.detourFails.length > 0) {
    antiCheat.failures.push(`DETOUR_RATIO_FAILS=${antiCheat.detourFails.length} (worst=${antiCheat.detourFails[0].net}:${antiCheat.detourFails[0].ratio})`);
  }

  // Gate 3e: 4-Sided Outer Wings + East Shadow Outer Wing + Reference CK/DQS Serpentine Check (incl. L1 & L2)
  const isRefDiffNet = (n) => /^(?:LP)?DDR4?_(?:DQS\d+_?[PTNC]|CK\d*_?[PTNC](?:_?[AB])?|CLK[PN])$|^DDR_A(?:4|10)$/i.test(n || '');
  if (socBox && dramBox) {
    const bgaMinX = Math.min(socBox.minX, dramBox.minX);
    const bgaMaxX = Math.max(socBox.maxX, dramBox.maxX);
    const bgaMinY = Math.min(socBox.minY, dramBox.minY);
    const bgaMaxY = Math.max(socBox.maxY, dramBox.maxY);
    for (const [k, list] of byNetLayer.entries()) {
      const [net, layerStr] = k.split('@@');
      const layer = Number(layerStr);
      if (isPowerNet(net) || isCalibNet(net)) continue;
      let netMinX = Infinity, netMaxX = -Infinity, netMinY = Infinity, netMaxY = -Infinity;
      let hasEastShadow = false;
      for (const p of list) {
        if (p.minX < netMinX) netMinX = p.minX;
        if (p.maxX > netMaxX) netMaxX = p.maxX;
        if (p.minY < netMinY) netMinY = p.minY;
        if (p.maxY > netMaxY) netMaxY = p.maxY;
        if (p.minY <= dramBox.maxY && p.maxY >= dramBox.minY && p.maxX > dramBox.maxX + 25) {
          hasEastShadow = true;
        }
      }
      const isWest = netMinX < bgaMinX - 15;
      const isEast = netMaxX > bgaMaxX + 10;
      const isNorth = netMaxY > bgaMaxY + 15;
      const isSouth = netMinY < bgaMinY - 15;
      const isOuter = isWest || isEast || isNorth || isSouth || hasEastShadow;
      if (!isOuter) continue;

      const isArcInEastShadow = (p) => p.minY <= dramBox.maxY && p.maxY >= dramBox.minY && p.maxX > dramBox.maxX + 25;
      const isArcOn4Sides = (p) => p.minX < bgaMinX - 15 || p.maxX > bgaMaxX + 10 || p.maxY > bgaMaxY + 15 || p.minY < bgaMinY - 15;
      const all180 = list.filter((p) => p.kind === 'arc' && Math.abs(p.arcAngle) >= 150 && p.r <= 25.0);
      const wing180 = (isWest || isEast || isNorth || isSouth)
        ? all180
        : all180.filter((p) => isArcInEastShadow(p) || isArcOn4Sides(p));
      // Count wave cycles/peaks (in a smooth continuous ±180° S-wave, peaks have one sweep sign and smooth valleys have the opposite)
      const posPeaks = wing180.filter((p) => p.arcAngle > 0).length;
      const negPeaks = wing180.filter((p) => p.arcAngle < 0).length;
      const wavePeakCount = Math.max(posPeaks, negPeaks);
      const isRef = isRefDiffNet(net);
      const failLimit = isRef ? 4 : 6;
      const warnMin = isRef ? 2 : 4;
      const side = isWest ? 'WEST' : (isEast ? 'EAST' : (hasEastShadow ? 'EAST_SHADOW' : (isNorth ? 'NORTH' : 'SOUTH')));
      if (wavePeakCount > failLimit) {
        antiCheat.outerEdgeBumps.push({
          net,
          layer,
          isRefDiff: isRef,
          tinyBumpCount: wavePeakCount,
          limit: failLimit,
          side,
          x: +(isWest ? netMinX : (isEast || hasEastShadow ? netMaxX : (netMinX + netMaxX) / 2)).toFixed(1),
          y: +(isSouth ? netMinY : (isNorth ? netMaxY : (netMinY + netMaxY) / 2)).toFixed(1),
        });
      } else if (wavePeakCount >= warnMin) {
        antiCheat.warnings.push(`OUTER_WING_SERPENTINE_WARN: ${net}@L${layer} (${side}${isRef ? ',ref' : ''}) has ${wavePeakCount} outer-wing 180-deg wave peaks (R<=25mil)`);
      }
    }
  }
  if (antiCheat.outerEdgeBumps.length > 0) {
    antiCheat.failures.push(`OUTER_EDGE_BUMPS_FAIL=${antiCheat.outerEdgeBumps.length} (${antiCheat.outerEdgeBumps.map((b) => `${b.net}@L${b.layer}:${b.tinyBumpCount}`).join(',')})`);
  }

  // Gate 3f: MAX_VIAS_PER_DDR_SIGNAL <= 2 & <= 1 non-L1 signal layer (with optional --via-whitelist=A,B up to 4 nets for single clean L1 bridge)
  const viaWhitelist = new Set(viaWhitelistRaw ? viaWhitelistRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 4) : []);
  const sigViasByNet = new Map();
  for (const v of allVias) {
    if (isPowerNet(v.net)) continue;
    sigViasByNet.set(v.net, (sigViasByNet.get(v.net) || 0) + 1);
  }
  const sigLayersByNet = new Map();
  for (const p of prims) {
    if (isPowerNet(p.net)) continue;
    if (!sigLayersByNet.has(p.net)) sigLayersByNet.set(p.net, new Set());
    sigLayersByNet.get(p.net).add(p.layer);
  }
  const allSigNets = new Set([...sigViasByNet.keys(), ...sigLayersByNet.keys()]);
  for (const net of allSigNets) {
    const viaCount = sigViasByNet.get(net) || 0;
    const layers = [...(sigLayersByNet.get(net) || [])].sort((a, b) => a - b);
    const nonL1Layers = layers.filter((l) => l !== 1);
    const maxAllowedVias = viaWhitelist.has(net) ? 4 : 2;
    if (viaCount > maxAllowedVias || nonL1Layers.length > 1) {
      antiCheat.sewingMachineVias.push({
        net,
        viaCount,
        maxVias: maxAllowedVias,
        layers,
        nonL1LayerCount: nonL1Layers.length,
      });
    }
  }
  antiCheat.sewingMachineVias.sort((a, b) => b.viaCount - a.viaCount || a.net.localeCompare(b.net));
  if (antiCheat.sewingMachineVias.length > 0) {
    const worst = antiCheat.sewingMachineVias[0];
    antiCheat.failures.push(`SEWING_MACHINE_VIA_FAIL=${antiCheat.sewingMachineVias.length} (worst=${worst.net}:${worst.viaCount}vias/L${worst.layers.join('+')})`);
  }

  // Gate 3f-1: L1_DEEP_BGA_ESCAPE_FAIL (dynamic: allow any outer-ring Ring 1..2 peeled L1 nets; fail ONLY if deep interior Ring >= 3 > 58 mil)
  const padDepthInBox = (p, b) => (!b ? 0 : Math.min(p.x - b.minX, b.maxX - p.x, p.y - b.minY, b.maxY - p.y));
  for (const net of allSigNets) {
    if (isCalibNet(net)) continue;
    const viaCount = sigViasByNet.get(net) || 0;
    const layers = [...(sigLayersByNet.get(net) || [])];
    const nonL1Layers = layers.filter((l) => l !== 1);
    if (viaCount === 0 && layers.includes(1) && nonL1Layers.length === 0) {
      antiCheat.l1EndToEndNets.push(net);
      for (const [comp, rawBox] of [[socDes, socRawBox], [dramDes, dramRawBox]]) {
        if (!rawBox) continue;
        const cp = pads.find((p) => p.component === comp && p.net === net);
        if (!cp) continue;
        const depth = padDepthInBox(cp, rawBox);
        if (depth > 58.0) {
          antiCheat.l1DeepBgaEscapes.push({ net, bga: comp, pin: cp.pin, depthMil: +depth.toFixed(1) });
        }
      }
    }
  }
  antiCheat.l1EndToEndNets.sort();
  if (antiCheat.l1DeepBgaEscapes.length > 0) {
    antiCheat.failures.push(`L1_DEEP_BGA_ESCAPE_FAIL: deepInnerBalls=${antiCheat.l1DeepBgaEscapes.length} (depth>58mil, l1EndToEndNets=${antiCheat.l1EndToEndNets.length})`);
  }

  // Gate 3f-1b: LAYER_IMBALANCE_FAIL (scale-invariant relative balance across L16 & L19)
  const isCaCkCtrl = (n) => /^(?:LP)?DDR4?_(?:CA\d+(?:_?[AB])?|A\d+|BA\d+|BG\d+|ACT_?N|CKE\d*(?:_?[AB])?|CS\d*_?N?(?:_?[AB])?|ODT\d*(?:_?[AB])?|CK\d*_?[PTNC](?:_?[AB])?|CLK[PN])$/i.test(n || '');
  if ((l16SigSet.size + l19SigSet.size) >= 16) {
    const l16Count = l16SigSet.size;
    const l19Count = l19SigSet.size;
    const totStrip = l16Count + l19Count;
    const diff = Math.abs(l16Count - l19Count);
    const imbalanceRatio = +(diff / totStrip).toFixed(3);
    const l16CaCount = [...l16SigSet].filter(isCaCkCtrl).length;
    const l19CaCount = [...l19SigSet].filter(isCaCkCtrl).length;
    const totCa = l16CaCount + l19CaCount;
    const caMaxShare = totCa > 0 ? +(Math.max(l16CaCount, l19CaCount) / totCa).toFixed(3) : 0;
    antiCheat.layerBalance = { l16Count, l19Count, diff, imbalanceRatio, l16CaCount, l19CaCount, caMaxShare };
    const caImbal = protocol === 'lpddr4' && totCa >= 10 && caMaxShare > 0.68;
    if (imbalanceRatio > 0.30 || caImbal) {
      antiCheat.failures.push(`LAYER_IMBALANCE_FAIL: L16=${l16Count}(CA=${l16CaCount}) vs L19=${l19Count}(CA=${l19CaCount}), ratio=${imbalanceRatio}, caMaxShare=${caMaxShare}`);
    }
  }

  // Gate 3f-1c: Fan-Outward-Squeeze vs Z-Pipe-Rack check (antiCheat.throatPipeRack)
  // Flags stripline layers (L16/L19) stacking >= 8 long (>= 80 mil) flat orthogonal bars across the SoC<->DRAM throat
  // without concentric 45-deg arc radius growth (maxR45 - minR45 < 12 mil).
  if (socRawBox && dramRawBox && socBox && dramBox) {
    const vertGap = socRawBox.minY > dramRawBox.maxY || dramRawBox.minY > socRawBox.maxY;
    const horizGap = socRawBox.minX > dramRawBox.maxX || dramRawBox.minX > socRawBox.maxX;
    if (vertGap || horizGap) {
      const gapBox = vertGap
        ? {
            minX: Math.min(socBox.minX, dramBox.minX) - 90,
            maxX: Math.max(socBox.maxX, dramBox.maxX) + 60,
            minY: Math.min(socRawBox.maxY, dramRawBox.maxY),
            maxY: Math.max(socRawBox.minY, dramRawBox.minY),
          }
        : {
            minX: Math.min(socRawBox.maxX, dramRawBox.maxX),
            maxX: Math.max(socRawBox.minX, dramRawBox.minX),
            minY: Math.min(socBox.minY, dramBox.minY) - 90,
            maxY: Math.max(socBox.maxY, dramBox.maxY) + 60,
          };
      const arcBox = { minX: gapBox.minX - 40, maxX: gapBox.maxX + 40, minY: gapBox.minY - 40, maxY: gapBox.maxY + 40 };
      for (const L of [16, 19]) {
        let flatSegCount = 0;
        const r45List = [];
        for (const p of prims) {
          if (p.layer !== L || isPowerNet(p.net) || isCalibNet(p.net)) continue;
          const mx = (p.x1 + p.x2) / 2;
          const my = (p.y1 + p.y2) / 2;
          if (p.kind === 'line' && p.len >= 80.0 && inBox(mx, my, gapBox)) {
            const isParallel = vertGap ? Math.abs(p.y2 - p.y1) <= 1.0 : Math.abs(p.x2 - p.x1) <= 1.0;
            if (isParallel) flatSegCount++;
          } else if (p.kind === 'arc' && Math.abs(Math.abs(p.arcAngle) - 45) <= 5 && Number.isFinite(p.r) && inBox(mx, my, arcBox)) {
            r45List.push(p.r);
          }
        }
        const minR45 = r45List.length ? Math.min(...r45List) : null;
        const maxR45 = r45List.length ? Math.max(...r45List) : null;
        const r45Spread = r45List.length ? +(maxR45 - minR45).toFixed(2) : 0;
        if (flatSegCount >= 8 && r45Spread < 12.0) {
          antiCheat.throatPipeRack.push({
            layer: L,
            flatSegCount,
            arcs45Count: r45List.length,
            minR45Mil: minR45 !== null ? +minR45.toFixed(2) : null,
            maxR45Mil: maxR45 !== null ? +maxR45.toFixed(2) : null,
            r45SpreadMil: r45Spread,
          });
          antiCheat.warnings.push(`PIPE_RACK_NON_CONCENTRIC_WARN: L${L} flatSegs=${flatSegCount}>=8, r45Spread=${r45Spread}mil<12mil (use concentric 45-deg fan-outward-squeeze R_k=R_0+k*P)`);
        }
      }
    }
  }

  // Gate 3f-2: Companion GND via check (<= 45 mil) for mid-corridor transition vias on whitelisted >2-via bridges
  const gndVias = allVias.filter((v) => v.net === 'GND');
  const gndPads = pads.filter((p) => p.net === 'GND');
  const gndRefs = [...gndVias, ...gndPads];
  for (const net of viaWhitelist) {
    if ((sigViasByNet.get(net) || 0) <= 2) continue;
    for (const v of allVias) {
      if (v.net !== net) continue;
      if (inBox(v.x, v.y, socBox) || inBox(v.x, v.y, dramBox)) continue;
      let nearestGnd = Infinity;
      for (const g of gndRefs) {
        const d = dist(v.x, v.y, g.x, g.y);
        if (d < nearestGnd) nearestGnd = d;
      }
      if (nearestGnd > 45.0) {
        antiCheat.unreferencedBridgeVias.push({
          net,
          x: +v.x.toFixed(1),
          y: +v.y.toFixed(1),
          nearestGndMil: Number.isFinite(nearestGnd) ? +nearestGnd.toFixed(1) : null,
          limitMil: 45.0,
        });
      }
    }
  }
  if (antiCheat.unreferencedBridgeVias.length > 0) {
    const msg = `UNREFERENCED_BRIDGE_VIAS=${antiCheat.unreferencedBridgeVias.length} (${antiCheat.unreferencedBridgeVias.map((v) => `${v.net}@(${v.x},${v.y})`).slice(0, 4).join(',')})`;
    if (gndVias.length === 0) antiCheat.warnings.push(`${msg} [no GND vias in patch/baseline]`);
    else antiCheat.failures.push(msg);
  }

  // Gate 3g: TRUNK_90_ARC_FAIL (ban sharp 90° elbows AND ANY 90° trunk arc of ANY radius on L1/L16/L19/L2 DDR signal trunks,
  // excluding ONLY true 90° entry/exit arcs directly forming a 180° rounded-U trombone!)
  const SIG_LAYERS = new Set([1, 2, 16, 19]);
  for (const sc of sharpCorners) {
    if (!isPowerNet(sc.net) && SIG_LAYERS.has(sc.layer) && sc.turnDeg >= 75) {
      antiCheat.boxy90Corners.push({ kind: 'SHARP_90', net: sc.net, layer: sc.layer, x: sc.x, y: sc.y, turnDeg: sc.turnDeg });
    }
  }
  for (const [k, list] of byNetLayer.entries()) {
    const [net, layerStr] = k.split('@@');
    const layer = Number(layerStr);
    if (isPowerNet(net) || !SIG_LAYERS.has(layer) || /^LPDDR4_ZQ|^DDR_(RZQ|VREF)$/i.test(net)) continue;
    const arcs180 = list.filter((q) => q.kind === 'arc' && Math.abs(q.arcAngle) >= 150 && Math.abs(q.arcAngle) <= 210);
    for (const p of list) {
      if (p.kind !== 'arc') continue;
      const absDeg = Math.abs(p.arcAngle);
      if (absDeg < 80 || absDeg > 100) continue; // ANY radius!
      // Exempt ONLY true 90° entry/exit directly attached to a 180° rounded-U trombone (opposite sweep sign)
      let isTromboneEntry = false;
      for (const a180 of arcs180) {
        const oppSign = (p.arcAngle > 0 && a180.arcAngle < 0) || (p.arcAngle < 0 && a180.arcAngle > 0);
        if (!oppSign) continue;
        if (
          dist(p.x1, p.y1, a180.x1, a180.y1) < 0.8 || dist(p.x1, p.y1, a180.x2, a180.y2) < 0.8 ||
          dist(p.x2, p.y2, a180.x1, a180.y1) < 0.8 || dist(p.x2, p.y2, a180.x2, a180.y2) < 0.8
        ) {
          isTromboneEntry = true;
          break;
        }
        // Check 1-hop straight trombone leg (<= 61 mil, <= 2.0mm total amplitude) connecting p to a180, where a180 also has a parallel return leg
        for (const l of list) {
          if (l.kind !== 'line' || l.len > 61) continue;
          const touchesP = dist(l.x1, l.y1, p.x1, p.y1) < 0.8 || dist(l.x1, l.y1, p.x2, p.y2) < 0.8 ||
                           dist(l.x2, l.y2, p.x1, p.y1) < 0.8 || dist(l.x2, l.y2, p.x2, p.y2) < 0.8;
          if (!touchesP) continue;
          const touches180End1 = dist(l.x1, l.y1, a180.x1, a180.y1) < 0.8 || dist(l.x2, l.y2, a180.x1, a180.y1) < 0.8;
          const touches180End2 = dist(l.x1, l.y1, a180.x2, a180.y2) < 0.8 || dist(l.x2, l.y2, a180.x2, a180.y2) < 0.8;
          if (touches180End1 || touches180End2) {
            // Confirm opposite end of a180 has a parallel return leg (true U-trombone, not a standalone step)
            const ox = touches180End1 ? a180.x2 : a180.x1;
            const oy = touches180End1 ? a180.y2 : a180.y1;
            const u1x = (l.x2 - l.x1) / (l.len || 1), u1y = (l.y2 - l.y1) / (l.len || 1);
            const hasReturn = list.some((l2) => {
              if (l2.kind !== 'line' || l2.id === l.id || l2.len > 61) return false;
              if (dist(l2.x1, l2.y1, ox, oy) >= 0.8 && dist(l2.x2, l2.y2, ox, oy) >= 0.8) return false;
              const u2x = (l2.x2 - l2.x1) / (l2.len || 1), u2y = (l2.y2 - l2.y1) / (l2.len || 1);
              return Math.abs(u1x * u2x + u1y * u2y) > 0.9;
            });
            if (hasReturn) { isTromboneEntry = true; break; }
          }
        }
        if (isTromboneEntry) break;
      }
      if (!isTromboneEntry) {
        antiCheat.boxy90Corners.push({
          kind: 'TRUNK_90_ARC',
          net,
          layer,
          x: +((p.x1 + p.x2) / 2).toFixed(1),
          y: +((p.y1 + p.y2) / 2).toFixed(1),
          rMil: +p.r.toFixed(2),
          arcAngle: p.arcAngle,
        });
      }
    }
  }
  if (antiCheat.boxy90Corners.length > 0) {
    const byLyr = {};
    for (const c of antiCheat.boxy90Corners) byLyr[`L${c.layer}`] = (byLyr[`L${c.layer}`] || 0) + 1;
    antiCheat.failures.push(`TRUNK_90_ARC_FAIL=${antiCheat.boxy90Corners.length} (${Object.entries(byLyr).map(([k, v]) => `${k}:${v}`).join(',')})`);
  }

  // Gate 3g-2: FAKE_45_BOX_CORNER_FAIL & FLAT_PAPERCLIP_LOOP_FAIL (Visual Curve-Flow Aesthetics Gates)
  const socPadField = socRawBox ? { minX: socRawBox.minX - 8, maxX: socRawBox.maxX + 8, minY: socRawBox.minY - 8, maxY: socRawBox.maxY + 8 } : null;
  const dramPadField = dramRawBox ? { minX: dramRawBox.minX - 8, maxX: dramRawBox.maxX + 8, minY: dramRawBox.minY - 8, maxY: dramRawBox.maxY + 8 } : null;
  const inAnyPadField = (x, y) => (socPadField && inBox(x, y, socPadField)) || (dramPadField && inBox(x, y, dramPadField));
  const isOrthoLine = (l) => l.kind === 'line' && (Math.abs(l.x2 - l.x1) < 1.0 || Math.abs(l.y2 - l.y1) < 1.0);
  const endpointsTouch = (a, b, tol = 0.8) =>
    dist(a.x1, a.y1, b.x1, b.y1) < tol || dist(a.x1, a.y1, b.x2, b.y2) < tol ||
    dist(a.x2, a.y2, b.x1, b.y1) < tol || dist(a.x2, a.y2, b.x2, b.y2) < tol;

  for (const [k, list] of byNetLayer.entries()) {
    const [net, layerStr] = k.split('@@');
    const layer = Number(layerStr);
    if (isPowerNet(net) || isCalibNet(net) || !SIG_LAYERS.has(layer)) continue;

    const arcs45Small = list.filter((p) => p.kind === 'arc' && Math.abs(Math.abs(p.arcAngle) - 45) <= 10 && p.r < 18.0);
    const longOrtho = list.filter((p) => isOrthoLine(p) && p.len >= 45.0);
    for (let i = 0; i < arcs45Small.length; i++) {
      const a1 = arcs45Small[i];
      const cx = (a1.x1 + a1.x2) / 2, cy = (a1.y1 + a1.y2) / 2;
      if (inAnyPadField(cx, cy)) continue;
      for (let j = i + 1; j < arcs45Small.length; j++) {
        const a2 = arcs45Small[j];
        if (a1.arcAngle * a2.arcAngle <= 0) continue;
        let diagGap = Infinity;
        if (endpointsTouch(a1, a2, 0.9)) {
          diagGap = 0;
        } else {
          const midLine = list.find((l) => l.kind === 'line' && l.len < 12.0 && endpointsTouch(l, a1, 0.9) && endpointsTouch(l, a2, 0.9));
          if (midLine) diagGap = midLine.len;
        }
        if (diagGap >= 12.0) continue;
        const lA = longOrtho.find((l) => endpointsTouch(l, a1, 0.9));
        const lB = longOrtho.find((l) => l.id !== lA?.id && endpointsTouch(l, a2, 0.9));
        if (!lA || !lB) continue;
        const lAHoriz = Math.abs(lA.y2 - lA.y1) < 1.0;
        const lBHoriz = Math.abs(lB.y2 - lB.y1) < 1.0;
        if (lAHoriz !== lBHoriz) {
          antiCheat.fake45BoxCorners.push({
            net,
            layer,
            x: +cx.toFixed(1),
            y: +cy.toFixed(1),
            rMil: +Math.max(a1.r, a2.r).toFixed(1),
            diagChordMil: +diagGap.toFixed(1),
          });
        }
      }
    }

    const veryLongOrtho = list.filter((p) => isOrthoLine(p) && p.len >= 75.0);
    for (let i = 0; i < veryLongOrtho.length; i++) {
      const s1 = veryLongOrtho[i];
      const s1H = Math.abs(s1.y2 - s1.y1) < 1.0;
      for (let j = i + 1; j < veryLongOrtho.length; j++) {
        const s2 = veryLongOrtho[j];
        const s2H = Math.abs(s2.y2 - s2.y1) < 1.0;
        if (s1H !== s2H) continue;
        const perpGap = s1H ? Math.abs((s1.y1 + s1.y2) / 2 - (s2.y1 + s2.y2) / 2) : Math.abs((s1.x1 + s1.x2) / 2 - (s2.x1 + s2.x2) / 2);
        if (perpGap < 10.0 || perpGap > 48.0) continue;
        const overlap = s1H
          ? Math.min(Math.max(s1.x1, s1.x2), Math.max(s2.x1, s2.x2)) - Math.max(Math.min(s1.x1, s1.x2), Math.min(s2.x1, s2.x2))
          : Math.min(Math.max(s1.y1, s1.y2), Math.max(s2.y1, s2.y2)) - Math.max(Math.min(s1.y1, s1.y2), Math.min(s2.y1, s2.y2));
        if (overlap < 75.0) continue;
        // Flag ONLY flat straight-bar rectangular box hairpins (perpendicular straight line end-cap >= 8 mil with tight <14 mil corners).
        // Smooth 180-deg semicircle U-foldbacks and concentric 45-deg fan foldbacks inside internal trenches/chambers are PERMITTED for high spatial utilization!
        const s1Min = s1H ? (s1.x1 <= s1.x2 ? [s1.x1, s1.y1] : [s1.x2, s1.y2]) : (s1.y1 <= s1.y2 ? [s1.x1, s1.y1] : [s1.x2, s1.y2]);
        const s1Max = s1H ? (s1.x1 > s1.x2 ? [s1.x1, s1.y1] : [s1.x2, s1.y2]) : (s1.y1 > s1.y2 ? [s1.x1, s1.y1] : [s1.x2, s1.y2]);
        const s2Min = s2H ? (s2.x1 <= s2.x2 ? [s2.x1, s2.y1] : [s2.x2, s2.y2]) : (s2.y1 <= s2.y2 ? [s2.x1, s2.y1] : [s2.x2, s2.y2]);
        const s2Max = s2H ? (s2.x1 > s2.x2 ? [s2.x1, s2.y1] : [s2.x2, s2.y2]) : (s2.y1 > s2.y2 ? [s2.x1, s2.y1] : [s2.x2, s2.y2]);
        const isPerpFlatCap = (cap) =>
          cap.kind === 'line' && cap.len >= 8.0 && isOrthoLine(cap) && ((Math.abs(cap.y2 - cap.y1) < 1.0) !== s1H);
        const minSideTurn = dist(s1Min[0], s1Min[1], s2Min[0], s2Min[1]) < perpGap + 24.0 &&
          list.some((cap) => cap.id !== s1.id && cap.id !== s2.id && isPerpFlatCap(cap) &&
            Math.min(dist(cap.x1, cap.y1, s1Min[0], s1Min[1]), dist(cap.x2, cap.y2, s1Min[0], s1Min[1])) < 14.0 &&
            Math.min(dist(cap.x1, cap.y1, s2Min[0], s2Min[1]), dist(cap.x2, cap.y2, s2Min[0], s2Min[1])) < 14.0);
        const maxSideTurn = dist(s1Max[0], s1Max[1], s2Max[0], s2Max[1]) < perpGap + 24.0 &&
          list.some((cap) => cap.id !== s1.id && cap.id !== s2.id && isPerpFlatCap(cap) &&
            Math.min(dist(cap.x1, cap.y1, s1Max[0], s1Max[1]), dist(cap.x2, cap.y2, s1Max[0], s1Max[1])) < 14.0 &&
            Math.min(dist(cap.x1, cap.y1, s2Max[0], s2Max[1]), dist(cap.x2, cap.y2, s2Max[0], s2Max[1])) < 14.0);
        if (minSideTurn || maxSideTurn) {
          antiCheat.flatPaperclips.push({
            net,
            layer,
            perpGapMil: +perpGap.toFixed(1),
            overlapMil: +overlap.toFixed(1),
            x: +((s1.x1 + s1.x2 + s2.x1 + s2.x2) / 4).toFixed(1),
            y: +((s1.y1 + s1.y2 + s2.y1 + s2.y2) / 4).toFixed(1),
          });
        }
      }
    }
  }
  if (antiCheat.fake45BoxCorners.length > 0) {
    const f0 = antiCheat.fake45BoxCorners[0];
    antiCheat.failures.push(`FAKE_45_BOX_CORNER_FAIL=${antiCheat.fake45BoxCorners.length} (first=${f0.net}@L${f0.layer} r=${f0.rMil}mil diag=${f0.diagChordMil}mil<12mil; use genuine >=20-60mil 45-deg fan bevels & concentric growing R>=18-90mil arcs!)`);
  }
  if (antiCheat.flatPaperclips.length > 0) {
    const p0 = antiCheat.flatPaperclips[0];
    antiCheat.failures.push(`FLAT_PAPERCLIP_LOOP_FAIL=${antiCheat.flatPaperclips.length} (first=${p0.net}@L${p0.layer} overlap=${p0.overlapMil}mil gap=${p0.perpGapMil}mil; use smooth ±180-deg semicircle S-waves instead of flat rectangular hairpins!)`);
  }

  // Gate 3h: BGA_FIELD_MEANDER_FAIL (ban 180° trombone arcs inside SoC pad array or populated DRAM ball banks; PERMIT DRAM central ball-free trench!)
  if (socBox || dramBallBanks.length > 0) {
    for (const p of prims) {
      if (p.kind !== 'arc' || isPowerNet(p.net)) continue;
      const absDeg = Math.abs(p.arcAngle);
      if (absDeg < 150 || absDeg > 210) continue;
      const mx = (p.x1 + p.x2) / 2;
      const my = (p.y1 + p.y2) / 2;
      const inDramBank = dramBallBanks.some((b) => inBox(mx, my, b));
      const where = inDramBank ? dramDes : (inBox(mx, my, socBox) ? socDes : null);
      if (where) {
        antiCheat.bgaFieldMeanders.push({
          net: p.net,
          layer: p.layer,
          bga: where,
          x: +mx.toFixed(1),
          y: +my.toFixed(1),
          rMil: +p.r.toFixed(2),
        });
      }
    }
    if (antiCheat.bgaFieldMeanders.length > 0) {
      antiCheat.failures.push(`BGA_FIELD_MEANDER_FAIL=${antiCheat.bgaFieldMeanders.length} (first=${antiCheat.bgaFieldMeanders[0].net}@L${antiCheat.bgaFieldMeanders[0].layer}:${antiCheat.bgaFieldMeanders[0].bga})`);
    }
  }

  // Gate 4: Signal-layer corridor-trunk diff-pair coupling (>= 95% on ALL signal layers incl. L1, excluding ONLY BGA pad fields)
  function sampleNetPoints(netName, stepMil = 4.0, corridorOnly = true) {
    const pts = [];
    for (const p of prims) {
      if (p.net !== netName) continue;
      for (const s of p.segs) {
        const len = dist(s[0], s[1], s[2], s[3]);
        const n = Math.max(1, Math.ceil(len / stepMil));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          const px = s[0] + t * (s[2] - s[0]);
          const py = s[1] + t * (s[3] - s[1]);
          if (corridorOnly && (inBox(px, py, socBox) || inBox(px, py, dramBox))) continue;
          pts.push({ x: px, y: py, layer: p.layer, w: len / n });
        }
      }
    }
    return pts;
  }
  function calcCoupledPct(netA, netB, maxGapMil = 12.0) {
    const ptsA = sampleNetPoints(netA, 4.0, true);
    const primsBByLayer = new Map();
    for (const p of prims) {
      if (p.net !== netB) continue;
      if (!primsBByLayer.has(p.layer)) primsBByLayer.set(p.layer, []);
      primsBByLayer.get(p.layer).push(p);
    }
    let totalW = 0, coupledW = 0;
    for (const pt of ptsA) {
      totalW += pt.w;
      const list = primsBByLayer.get(pt.layer) || [];
      let minD = Infinity;
      for (const pb of list) {
        if (pt.x < pb.minX - maxGapMil || pt.x > pb.maxX + maxGapMil || pt.y < pb.minY - maxGapMil || pt.y > pb.maxY + maxGapMil) continue;
        for (const s of pb.segs) {
          const d = ptSegDist(pt.x, pt.y, ...s);
          if (d < minD) minD = d;
        }
      }
      if (minD <= maxGapMil) coupledW += pt.w;
    }
    return totalW > 0 ? +((coupledW / totalW) * 100).toFixed(1) : 0;
  }

  // 5. Independent DDR Timing Domains (RV1126 muxed + standard JEDEC LPDDR4 + DDR4)
  const lenMm = (net) => +((netLenMil.get(net) || 0) * MIL_TO_MM).toFixed(3);
  const allNetNames = [...netLenMil.keys()];
  const timing = { protocol, diffPairs: [], bytes: {}, ca: {}, failures: [], warnings: [] };

  const diffSpecs = protocol === 'ddr4'
    ? [
        { name: 'DQS0', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS0_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS0_?[NC]$/i },
        { name: 'DQS1', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS1_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS1_?[NC]$/i },
        { name: 'DQS2', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS2_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS2_?[NC]$/i },
        { name: 'DQS3', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS3_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS3_?[NC]$/i },
        { name: 'CK', kind: 'ck', p: /^DDR4?_CK0?_?[PT]$|^DDR_CLKP$/i, n: /^DDR4?_CK0?_?[NC]$|^DDR_CLKN$/i },
      ]
    : [
        { name: 'DQS0', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS0_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS0_?[NC]$/i },
        { name: 'DQS1', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS1_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS1_?[NC]$/i },
        { name: 'DQS2', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS2_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS2_?[NC]$/i },
        { name: 'DQS3', kind: 'dqs', p: /^(?:LP)?DDR4?_DQS3_?[PT]$/i, n: /^(?:LP)?DDR4?_DQS3_?[NC]$/i },
        { name: 'CK_A(A4/A10)', kind: 'ck', p: /^DDR_A4$|^(?:LP)?DDR4?_CK0?_?[PT](?:_?A)?$|^(?:LP)?DDR4?_CK_?[PT]_?A$/i, n: /^DDR_A10$|^(?:LP)?DDR4?_CK0?_?[NC](?:_?A)?$|^(?:LP)?DDR4?_CK_?[NC]_?A$/i },
        { name: 'CK_B(CLKP/N)', kind: 'ck', p: /^DDR_CLKP$|^(?:LP)?DDR4?_CK1_?[PT](?:_?B)?$|^(?:LP)?DDR4?_CK_?[PT]_?B$/i, n: /^DDR_CLKN$|^(?:LP)?DDR4?_CK1_?[NC](?:_?B)?$|^(?:LP)?DDR4?_CK_?[NC]_?B$/i },
      ];
  let ckResolved = 0;
  let dqsResolved = 0;
  for (const ds of diffSpecs) {
    const np = allNetNames.find((n) => ds.p.test(n));
    const nn = allNetNames.find((n) => ds.n.test(n));
    if (np && nn) {
      if (ds.kind === 'ck') ckResolved++;
      if (ds.kind === 'dqs') dqsResolved++;
      const lp = lenMm(np), ln = lenMm(nn), skew = +Math.abs(lp - ln).toFixed(3);
      const cPN = calcCoupledPct(np, nn, 12.0);
      const cNP = calcCoupledPct(nn, np, 12.0);
      const coupledPct = Math.min(cPN, cNP);
      const tightCoupled9p5Pct = Math.min(calcCoupledPct(np, nn, 9.5), calcCoupledPct(nn, np, 9.5));
      antiCheat.diffCoupling.push({ pair: ds.name, pNet: np, nNet: nn, coupledPct, tightCoupled9p5Pct, limitPct: 95.0, scope: 'corridor-trunk(all-layers-excl-BGA)' });
      if (coupledPct < 95.0) {
        antiCheat.failures.push(`DIFF_UNCOUPLED ${ds.name}: ${coupledPct}%<95% (corridor-trunk)`);
      }
      timing.diffPairs.push({ pair: ds.name, pNet: np, nNet: nn, pMm: lp, nMm: ln, skewMm: skew, coupledPct, tightCoupled9p5Pct, limitMm: 0.10 });
      if (skew > 0.10) timing.failures.push(`DIFF_SKEW ${ds.name}: ${skew}mm > 0.10mm`);
    }
  }

  const netEffMm = (n) => {
    const outerMm = (netL1LenMil.get(n) || 0) * MIL_TO_MM;
    const stripMm = (netStripLenMil.get(n) || 0) * MIL_TO_MM;
    const vias = sigViasByNet.get(n) || 0;
    return +(stripMm + 0.85 * outerMm + vias * 1.2).toFixed(3);
  };
  const isGroupMixedMedium = (nets) => {
    let hasMicroDom = false, hasStripDom = false;
    for (const n of nets) {
      const outerMm = (netL1LenMil.get(n) || 0) * MIL_TO_MM;
      const stripMm = (netStripLenMil.get(n) || 0) * MIL_TO_MM;
      const tot = outerMm + stripMm;
      if (tot > 0.5) {
        if (outerMm / tot > 0.5) hasMicroDom = true;
        else hasStripDom = true;
      }
    }
    return hasMicroDom && hasStripDom;
  };

  const mediumBreakdown = (nets) => {
    let l1Count = 0, l2Count = 0, striplineCount = 0;
    for (const n of nets) {
      const ls = sigLayersByNet.get(n) || new Set();
      if (ls.has(16) || ls.has(19)) striplineCount++;
      else if (ls.has(2)) l2Count++;
      else if (ls.has(1)) l1Count++;
    }
    return { l1Count, l2Count, striplineCount };
  };

  for (let b = 0; b < 4; b++) {
    const members = [];
    for (let bit = b * 8; bit < (b + 1) * 8; bit++) {
      const dqPat = new RegExp(`^(?:LP)?DDR4?_DQ${bit}$`, 'i');
      const n = allNetNames.find((x) => dqPat.test(x));
      if (n) members.push({ net: n, mm: lenMm(n) });
    }
    for (const pat of [
      new RegExp(`^(?:LP)?DDR4?_DMI?${b}$`, 'i'),
      new RegExp(`^(?:LP)?DDR4?_DQS${b}_?[PT]$`, 'i'),
      new RegExp(`^(?:LP)?DDR4?_DQS${b}_?[NC]$`, 'i'),
    ]) {
      const n = allNetNames.find((x) => pat.test(x));
      if (n) members.push({ net: n, mm: lenMm(n) });
    }
    if (members.length) {
      const memberNets = members.map((m) => m.net);
      const vals = members.map((m) => m.mm);
      const minMm = Math.min(...vals), maxMm = Math.max(...vals), spanMm = +(maxMm - minMm).toFixed(3);
      const effVals = members.map((m) => netEffMm(m.net));
      const maxEffMm = Math.max(...effVals);
      const mixedMedium = isGroupMixedMedium(memberNets);
      const effectiveSpanMm = +(maxEffMm - Math.min(...effVals)).toFixed(3);
      const { l1Count, l2Count, striplineCount } = mediumBreakdown(memberNets);
      timing.bytes[`Byte${b}`] = { count: members.length, l1Count, l2Count, striplineCount, minMm, maxMm, spanMm, effectiveSpanMm, maxEffMm, mixedMedium, limitMm: 0.80 };
      if ((l16SigSet.size + l19SigSet.size) > 0 && (l1Count > 0 || l2Count > 0)) {
        antiCheat.failures.push(`BYTE_ON_OUTER_LAYER_FAIL Byte${b}: l1=${l1Count}, l2=${l2Count} (Data Bytes DQ/DM/DQS must stay 100% on inner striplines L16/L19)`);
      }
      const useEffCeiling = mixedMedium || l1Count > 0;
      const byteCeilingLimit = useEffCeiling ? 31.0 : 28.0;
      const byteCeilingVal = useEffCeiling ? maxEffMm : maxMm;
      if (byteCeilingVal > byteCeilingLimit) {
        const longest = members.reduce((a, c) => ((useEffCeiling ? netEffMm(c.net) : c.mm) > (useEffCeiling ? netEffMm(a.net) : a.mm) ? c : a));
        antiCheat.ceilingOverflows.push({ domain: `Byte${b}`, maxMm: byteCeilingVal, limitMm: byteCeilingLimit, metric: useEffCeiling ? 'L_eff' : 'raw', longestNet: longest.net });
      }
      // Relative untuned outlier warning (> minMm + 6.0 mm without 180-deg meanders)
      for (const m of members) {
        if ((tromboneDetourByNet.get(m.net) || 0) === 0 && m.mm > minMm + 6.0) {
          antiCheat.domainOutliers.push({ domain: `Byte${b}`, net: m.net, mm: m.mm, minMm, deltaMm: +(m.mm - minMm).toFixed(3) });
          antiCheat.warnings.push(`DOMAIN_OUTLIER_WARN Byte${b}: ${m.net}=${m.mm}mm > min(${minMm}mm)+6.0mm`);
        }
      }
      if (mixedMedium) {
        if (effectiveSpanMm > 0.80) timing.failures.push(`BYTE_FLIGHT_TIME_SKEW Byte${b}: effectiveSpan=${effectiveSpanMm}mm > 0.80mm (mixed L1/stripline)`);
        else if (effectiveSpanMm > 0.50) timing.warnings.push(`BYTE_FLIGHT_TIME_SKEW Byte${b}: effectiveSpan=${effectiveSpanMm}mm > 0.50mm target (mixed L1/stripline)`);
      } else {
        if (spanMm > 0.80) timing.failures.push(`BYTE_SKEW Byte${b}: ${spanMm}mm > 0.80mm`);
        else if (spanMm > 0.50) timing.warnings.push(`BYTE_SKEW Byte${b}: ${spanMm}mm > 0.50mm target`);
      }
    }
  }

  // CA domains: LPDDR4 dual-channel (CA_A / CA_B) vs DDR4 unified CA
  const evalCaGroup = (grpName, grpNets) => {
    if (!grpNets.length) return;
    const vals = grpNets.map((n) => lenMm(n));
    const minMm = Math.min(...vals), maxMm = Math.max(...vals), spanMm = +(maxMm - minMm).toFixed(3);
    const effVals = grpNets.map((n) => netEffMm(n));
    const maxEffMm = Math.max(...effVals);
    const effectiveSpanMm = +(maxEffMm - Math.min(...effVals)).toFixed(3);
    const mixedMedium = isGroupMixedMedium(grpNets);
    const { l1Count, l2Count, striplineCount } = mediumBreakdown(grpNets);
    timing.ca[grpName] = { count: grpNets.length, l1Count, l2Count, striplineCount, minMm, maxMm, spanMm, effectiveSpanMm, maxEffMm, mixedMedium, limitMm: 1.50 };
    const useEffCeiling = mixedMedium || l1Count > 0;
    const caCeilingLimit = useEffCeiling ? 31.0 : 30.0;
    const caCeilingVal = useEffCeiling ? maxEffMm : maxMm;
    if (caCeilingVal > caCeilingLimit) {
      const longestNet = grpNets.reduce((a, c) => ((useEffCeiling ? netEffMm(c) : lenMm(c)) > (useEffCeiling ? netEffMm(a) : lenMm(a)) ? c : a));
      antiCheat.ceilingOverflows.push({ domain: grpName, maxMm: caCeilingVal, limitMm: caCeilingLimit, metric: useEffCeiling ? 'L_eff' : 'raw', longestNet });
    }
    if (!mixedMedium) {
      if (spanMm > 1.50) timing.failures.push(`${grpName}_SKEW: ${spanMm}mm > 1.50mm`);
    } else if (timingMode === 'eff') {
      if (effectiveSpanMm > 1.50) timing.failures.push(`${grpName}_FLIGHT_TIME_SKEW: effectiveSpan=${effectiveSpanMm}mm > 1.50mm`);
    } else if (timingMode === 'raw') {
      if (spanMm > 1.50) timing.failures.push(`${grpName}_SKEW: ${spanMm}mm > 1.50mm`);
    } else {
      if (effectiveSpanMm <= 1.50) {
        // PASS on flight-time
      } else if (spanMm <= 1.50) {
        timing.warnings.push(`CA_FLIGHT_TIME_WARN ${grpName}: rawSpan=${spanMm}mm PASS, effectiveSpan=${effectiveSpanMm}mm > 1.50mm (mixed L1/L2/stripline)`);
      } else {
        timing.failures.push(`${grpName}_SKEW: rawSpan=${spanMm}mm & effectiveSpan=${effectiveSpanMm}mm > 1.50mm`);
      }
    }
  };
  if (protocol === 'ddr4') {
    const ddr4CaPat = /^DDR4?_(?:A\d+|BG\d+|BA\d+|ACT_?N|CKE\d*|CS\d*_?N?|ODT\d*|RAS_?N|CAS_?N|WE_?N|PAR|CK0?_?[PTNC]|CLK[PN])$/i;
    evalCaGroup('CA', allNetNames.filter((n) => ddr4CaPat.test(n)));
  } else {
    const CA_A_SET = new Set(['DDR_A6','DDR_A12','DDR_A11','DDR_A13','DDR_A2','DDR_A9','DDR_A8','DDR_A0','DDR_BA0','DDR_BG0','DDR_A7','DDR_A4','DDR_A10']);
    const CA_B_SET = new Set(['DDR_A15','DDR_CKE','DDR_CS0N','DDR_ACTN','DDR_ODT0','DDR_A3','DDR_A1','DDR_BA1','DDR_A16','DDR_A14','DDR_A5','DDR_CLKP','DDR_CLKN']);
    const CA_A_JEDEC = /^(?:LP)?DDR4?_(?:CA[0-5]|CS\d*|CKE\d*|ODT\d*|CK_?[PTNC])_?A$/i;
    const CA_B_JEDEC = /^(?:LP)?DDR4?_(?:CA[0-5]|CS\d*|CKE\d*|ODT\d*|CK_?[PTNC])_?B$/i;
    for (const [grpName, grpSet, jedecPat] of [['CA_A', CA_A_SET, CA_A_JEDEC], ['CA_B', CA_B_SET, CA_B_JEDEC]]) {
      evalCaGroup(grpName, allNetNames.filter((n) => grpSet.has(n.toUpperCase()) || jedecPat.test(n)));
    }
  }

  // Zero Silent False-PASS: fail if a real DDR patch (>= 10 signal nets) fails to resolve expected timing domains
  if (allSigNets.size >= 10) {
    const byteCount = Object.keys(timing.bytes).length;
    const caCount = Object.keys(timing.ca).length;
    if (protocol === 'lpddr4') {
      if (timing.diffPairs.length < 6 || byteCount < 4 || caCount < 2) {
        timing.failures.push(`MISSING_TIMING_DOMAINS: resolved diff=${timing.diffPairs.length}/6 bytes=${byteCount}/4 ca=${caCount}/2`);
      }
    } else if (protocol === 'ddr4') {
      if (ckResolved < 1 || dqsResolved < 2 || byteCount < 2 || caCount < 1) {
        timing.failures.push(`MISSING_TIMING_DOMAINS: resolved ck=${ckResolved}/1 dqs=${dqsResolved}/>=2 bytes=${byteCount}/>=2 ca=${caCount}/1`);
      }
    }
  }

  if (antiCheat.ceilingOverflows.length > 0) {
    antiCheat.failures.push(`CEILING_OVERFLOW=${antiCheat.ceilingOverflows.length} (${antiCheat.ceilingOverflows.map((c) => `${c.domain}:${c.longestNet}=${c.maxMm}mm>${c.limitMm}mm`).join(',')})`);
  }

  const octilinearPct = allLines.length ? +((octiCount / allLines.length) * 100).toFixed(2) : 100;
  const quantizedArcPct = allArcs.length ? +((quantArcCount / allArcs.length) * 100).toFixed(2) : 100;

  let narrowWidthCount = 0;
  const narrowWidthSamples = [];
  for (const l of allLines) {
    const w = Number(l.width ?? l.lineWidth ?? l.w ?? 3.5);
    if (w < MIN_WIDTH - 0.01) {
      narrowWidthCount++;
      if (narrowWidthSamples.length < 10) narrowWidthSamples.push({ kind: 'line', net: l.net, layer: l.layer, width: w, x: +l.startX.toFixed(1), y: +l.startY.toFixed(1) });
    }
  }
  for (const a of allArcs) {
    const w = Number(a.width ?? a.lineWidth ?? a.w ?? 3.5);
    if (w < MIN_WIDTH - 0.01) {
      narrowWidthCount++;
      if (narrowWidthSamples.length < 10) narrowWidthSamples.push({ kind: 'arc', net: a.net, layer: a.layer, width: w, x: +a.startX.toFixed(1), y: +a.startY.toFixed(1) });
    }
  }

  const hardFailures = [];
  if (narrowWidthCount > 0) hardFailures.push(`narrowWidth=${narrowWidthCount}(<${MIN_WIDTH}mil)`);
  if ((defects.diffCross._total || 0) > 0) hardFailures.push(`diffCross=${defects.diffCross._total}`);
  if ((defects.sameNetCross._total || 0) > 0) hardFailures.push(`sameNetCross=${defects.sameNetCross._total}`);
  if ((defects.sameNetClr._total || 0) > 0) hardFailures.push(`sameNetClr=${defects.sameNetClr._total}`);
  if ((defects.ttClr._total || 0) > 0) hardFailures.push(`ttClr=${defects.ttClr._total}`);
  if ((defects.tvClr._total || 0) > 0) hardFailures.push(`tvClr=${defects.tvClr._total}`);
  if ((defects.tpClr._total || 0) > 0) hardFailures.push(`tpClr=${defects.tpClr._total}`);
  if ((defects.vvClr._total || 0) > 0) hardFailures.push(`vvClr=${defects.vvClr._total}`);
  if ((defects.h2hClr._total || 0) > 0) hardFailures.push(`h2hClr=${defects.h2hClr._total}`);
  if ((defects.vpClr._total || 0) > 0) hardFailures.push(`vpClr=${defects.vpClr._total}`);
  if ((defects.l2Matrix._total || 0) > 0) hardFailures.push(`l2Matrix=${defects.l2Matrix._total}`);
  if (sharpCorners.length > 0) hardFailures.push(`sharpCorners=${sharpCorners.length}`);
  if (spaghettiFails.length > 0) hardFailures.push(`spaghettiFails=${spaghettiFails.length}`);
  if (octilinearPct < 94.0) hardFailures.push(`octilinearPct=${octilinearPct}%<94%`);
  if (l2NonOctiCount > 0) hardFailures.push(`l2NonOcti=${l2NonOctiCount}`);
  if (allArcs.length > 0 && quantizedArcPct < 98.0) hardFailures.push(`quantizedArcPct=${quantizedArcPct}%<98%`);
  if (timing.failures.length > 0) hardFailures.push(`timingFailures=${timing.failures.length}`);
  if (antiCheat.failures.length > 0) hardFailures.push(`antiCheatFailures=${antiCheat.failures.length}`);

  const report = {
    mode: 'pcb',
    verdict: hardFailures.length === 0 ? 'PASS' : 'FAIL',
    hardFailures,
    rules: {
      minClearanceMil: MIN_CLR,
      minTrackWidthMil: MIN_WIDTH,
      sameNetClearanceMil: SAME_NET_CLR,
      d2dClearanceMil: D2D_CLR_MIL,
      socDes,
      dramDes,
      caSide,
      protocol,
      timingMode,
      padsLoaded: pads.length,
    },
    counts: { lines: allLines.length, arcs: allArcs.length, vias: allVias.length, nets: netLenMil.size, l2Lines: l2LinesCount, l2Caps: l2Caps.length },
    dfm: {
      octilinearPct,
      l2NonOctiCount,
      quantizedArcPct,
      boxy90Arcs,
      narrowWidthCount,
      sharpCornersCount: sharpCorners.length,
      spaghettiFails,
      spaghettiWarns: spaghettiWarns.slice(0, 10),
      narrowWidthSamples,
      nonOctiSamples: nonOctiSamples.slice(0, 10),
      l2NonOctiSamples: l2NonOctiSamples.slice(0, 10),
      sharpCornersSample: sharpCorners.slice(0, 15),
    },
    drc: {
      diffCross: defects.diffCross._total || 0,
      sameNetCross: defects.sameNetCross._total || 0,
      sameNetClr: defects.sameNetClr._total || 0,
      ttClr: defects.ttClr._total || 0,
      tvClr: defects.tvClr._total || 0,
      tpClr: defects.tpClr._total || 0,
      vvClr: defects.vvClr._total || 0,
      h2hClr: defects.h2hClr._total || 0,
      vpClr: defects.vpClr._total || 0,
      l2Matrix: defects.l2Matrix._total || 0,
      samples: {
        diffCross: defects.diffCross.slice(0, 15),
        sameNetCross: defects.sameNetCross.slice(0, 15),
        sameNetClr: defects.sameNetClr.slice(0, 15),
        ttClr: defects.ttClr.slice(0, 15),
        tvClr: defects.tvClr.slice(0, 15),
        tpClr: defects.tpClr.slice(0, 15),
        vvClr: defects.vvClr.slice(0, 15),
        h2hClr: defects.h2hClr.slice(0, 15),
        vpClr: defects.vpClr.slice(0, 15),
        l2Matrix: defects.l2Matrix.slice(0, 15),
      },
    },
    timing,
    antiCheat,
  };

  if (jsonOutPath) {
    fs.mkdirSync(path.dirname(jsonOutPath), { recursive: true });
    fs.writeFileSync(jsonOutPath, JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
  if (hardFailures.length > 0) process.exit(2);
}

// ============================================================================
// MODE 3: PHASE-0 GEOMETRIC LAYER-CAPACITY PRE-COMPUTATION
// ============================================================================
async function runCapacityAudit(args) {
  const MIL_TO_MM = 0.0254;
  let baselinePath = null;
  let jsonOutPath = null;
  let socDes = 'U1';
  let dramDes = 'U19';
  let caSide = 'west';
  let protocol = 'lpddr4';
  let trackWMil = 3.5;
  let minClrMil = 4.02;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json-out') jsonOutPath = args[++i];
    else if (a.startsWith('--json-out=')) jsonOutPath = a.slice('--json-out='.length);
    else if (a === '--soc') socDes = String(args[++i] || 'U1');
    else if (a.startsWith('--soc=')) socDes = a.slice('--soc='.length) || 'U1';
    else if (a === '--dram') dramDes = String(args[++i] || 'U19');
    else if (a.startsWith('--dram=')) dramDes = a.slice('--dram='.length) || 'U19';
    else if (a === '--ca-side') caSide = String(args[++i] || 'west').toLowerCase();
    else if (a.startsWith('--ca-side=')) caSide = a.slice('--ca-side='.length).toLowerCase() || 'west';
    else if (a === '--protocol') protocol = String(args[++i] || 'lpddr4').toLowerCase();
    else if (a.startsWith('--protocol=')) protocol = a.slice('--protocol='.length).toLowerCase() || 'lpddr4';
    else if (a === '--track-w') trackWMil = Number(args[++i]);
    else if (a.startsWith('--track-w=')) trackWMil = Number(a.slice('--track-w='.length));
    else if (a === '--min-clr') minClrMil = Number(args[++i]);
    else if (a.startsWith('--min-clr=')) minClrMil = Number(a.slice('--min-clr='.length));
    else if (!a.startsWith('--') && !baselinePath) baselinePath = a;
  }

  if (!baselinePath || !fs.existsSync(baselinePath)) {
    console.error('Usage: node audit-ddr-v4126.mjs capacity <baseline.json> [--soc U1] [--dram U19] [--ca-side west] [--protocol lpddr4] [--track-w 3.5] [--min-clr 4.02] [--json-out <out.json>]');
    process.exit(1);
  }

  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const rawList = Array.isArray(baseline.pads)
    ? baseline.pads
    : (baseline.components || []).flatMap((c) => (c.pads || []).map((p) => ({ ...p, component: c.designator || c.des || c.name || '' })));
  const pads = rawList.map((p) => ({
    component: p.component || p.designator || p.des || '',
    pin: p.padNumber || p.pNum || p.number || '',
    net: p.net || '',
    x: Number(p.x),
    y: Number(p.y),
  }));

  const bboxOf = (list, m = 0) => {
    if (!list.length) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of list) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX: +(minX - m).toFixed(1), maxX: +(maxX + m).toFixed(1), minY: +(minY - m).toFixed(1), maxY: +(maxY + m).toFixed(1) };
  };

  const socPads = pads.filter((p) => p.component === socDes);
  const dramPads = pads.filter((p) => p.component === dramDes);
  const socRawBox = bboxOf(socPads, 0);
  const dramRawBox = bboxOf(dramPads, 0);
  const socBox = bboxOf(socPads, 25);
  const dramBox = bboxOf(dramPads, 25);
  const dramBankInfo = detectDramBallBanks(dramPads, 18);

  // Resolve real package body boxes (prefer explicit component bbox, fallback to pad bbox + 25 mil)
  const capComps = [...(Array.isArray(baseline.components) ? baseline.components : [])];
  if (baseline.u1 && typeof baseline.u1 === 'object') capComps.push(baseline.u1);
  if (baseline.u19 && typeof baseline.u19 === 'object') capComps.push(baseline.u19);
  const findCompBodyBox = (des, fallbackBox) => {
    const c = capComps.find((x) => x && (x.designator || x.des || x.name) === des);
    if (c && c.bbox && [c.bbox.minX, c.bbox.maxX, c.bbox.minY, c.bbox.maxY].every(Number.isFinite)) {
      return {
        minX: +Number(c.bbox.minX).toFixed(1),
        maxX: +Number(c.bbox.maxX).toFixed(1),
        minY: +Number(c.bbox.minY).toFixed(1),
        maxY: +Number(c.bbox.maxY).toFixed(1),
      };
    }
    return fallbackBox;
  };
  const socBodyBox = findCompBodyBox(socDes, socBox);
  const dramBodyBox = findCompBodyBox(dramDes, dramBox);

  const isPowerNet = (n) => !n || n === 'GND' || /^V(CC|DD|BUS|SYS|BAT)/i.test(n);
  const isCalibNet = (n) => /^LPDDR4_ZQ|^DDR_(RZQ|VREF)$/i.test(n || '');
  const isDiffNet = (n) => /^(?:LP)?DDR4?_(?:DQS\d+_?[PTNC]|CK\d*_?[PTNC](?:_?[AB])?|CLK[PN])$|^DDR_A(?:4|10)$/i.test(n || '');
  const padDepth = (p, b) => (!b ? Infinity : Math.min(p.x - b.minX, b.maxX - p.x, p.y - b.minY, b.maxY - p.y));

  // Find all shared DDR signal nets between SoC and DRAM
  const socByNet = new Map();
  for (const p of socPads) if (!isPowerNet(p.net) && !isCalibNet(p.net)) socByNet.set(p.net, p);
  const sharedNets = [];
  for (const p of dramPads) {
    if (!isPowerNet(p.net) && !isCalibNet(p.net) && socByNet.has(p.net)) {
      sharedNets.push({ net: p.net, soc: socByNet.get(p.net), dram: p });
    }
  }

  // L1 Outer-Peel: candidates with both pads within <= 58 mil of outer perimeter (Ring 1..2), excluding DQS/CK diff pairs
  const horizGap = socRawBox && dramRawBox && (socRawBox.minX > dramRawBox.maxX || dramRawBox.minX > socRawBox.maxX);
  const l1Candidates = sharedNets.filter((e) => !isDiffNet(e.net) && padDepth(e.soc, socRawBox) <= 58.0 && padDepth(e.dram, dramRawBox) <= 58.0);
  l1Candidates.sort((a, b) => (horizGap ? (a.soc.y - b.soc.y || a.dram.y - b.dram.y) : (a.soc.x - b.soc.x || a.dram.x - b.dram.x)));

  // Exact maximum non-crossing planar subset via LIS on DRAM coordinate
  const solveLis = (candList) => {
    const n = candList.length;
    const dp = new Array(n).fill(1);
    const prev = new Array(n).fill(-1);
    let bestLen = 0, bestEnd = -1;
    for (let i = 0; i < n; i++) {
      const vi = horizGap ? candList[i].dram.y : candList[i].dram.x;
      for (let j = 0; j < i; j++) {
        const vj = horizGap ? candList[j].dram.y : candList[j].dram.x;
        if (vj <= vi && dp[j] + 1 > dp[i]) {
          dp[i] = dp[j] + 1;
          prev[i] = j;
        }
      }
      if (dp[i] > bestLen) { bestLen = dp[i]; bestEnd = i; }
    }
    const res = [];
    for (let cur = bestEnd; cur !== -1; cur = prev[cur]) res.push(candList[cur].net);
    res.reverse();
    return res;
  };
  const isByteDataNet = (n) => /^(?:LP)?DDR4?_(?:DQ\d+|DMI?\d+)$/i.test(n || '');
  const caCandidates = l1Candidates.filter((e) => !isByteDataNet(e.net));
  const caFirstRecommendedNets = solveLis(caCandidates);
  const allOuterPeelNets = solveLis(l1Candidates);
  const recommendedNets = caFirstRecommendedNets.length > 0 ? caFirstRecommendedNets : allOuterPeelNets;

  // Min BGA pitch & VIPPO auto-selection
  const minPitchOf = (padList) => {
    const ux = [...new Set(padList.map((p) => Math.round(p.x * 2) / 2))].sort((a, b) => a - b);
    const uy = [...new Set(padList.map((p) => Math.round(p.y * 2) / 2))].sort((a, b) => a - b);
    let mp = Infinity;
    for (const arr of [ux, uy]) {
      for (let i = 0; i < arr.length - 1; i++) {
        const d = arr[i + 1] - arr[i];
        if (d >= 10 && d < mp) mp = d;
      }
    }
    return Number.isFinite(mp) ? +mp.toFixed(2) : 31.5;
  };
  const minBgaPitchMil = Math.min(minPitchOf(socPads), minPitchOf(dramPads));

  // Stripline 1D slot & 2D chamber capacity
  const pitch = trackWMil + minClrMil;
  const viaDia = 10.0;
  const uniqDramX = [...new Set(dramPads.map((p) => Math.round(p.x * 2) / 2))].sort((a, b) => a - b);
  let bankSlots = 0;
  for (let i = 0; i < uniqDramX.length - 1; i++) {
    const g = uniqDramX[i + 1] - uniqDramX[i];
    if (g >= 60) continue; // central trench counted separately
    const s = Math.floor((g - viaDia - 2 * minClrMil + minClrMil) / pitch);
    if (s > 0) bankSlots += s;
  }
  const trenchWidthMil = dramBankInfo.trenchWidthMil || 0;
  const trenchSlots = Math.floor(trenchWidthMil / pitch);
  const westWingMil = 90.0;
  const westSlots = Math.floor(westWingMil / pitch);
  const eastShadowMil = socBox && dramBox ? Math.max(0, socBox.maxX - dramBox.maxX) + 60.0 : 60.0;
  const eastShadowSlots = Math.floor(eastShadowMil / pitch);

  const mil2ToMm2 = MIL_TO_MM * MIL_TO_MM;
  const bodyGapMil = (socBodyBox && dramBodyBox)
    ? +(horizGap
        ? Math.max(0, Math.max(socBodyBox.minX - dramBodyBox.maxX, dramBodyBox.minX - socBodyBox.maxX))
        : Math.max(0, Math.max(socBodyBox.minY - dramBodyBox.maxY, dramBodyBox.minY - socBodyBox.maxY))
      ).toFixed(2)
    : 0;
  const bodyGapMm = +(bodyGapMil * MIL_TO_MM).toFixed(2);
  const throatH = socRawBox && dramRawBox
    ? (horizGap
        ? Math.max(0, Math.max(socRawBox.minX - dramRawBox.maxX, dramRawBox.minX - socRawBox.maxX))
        : Math.max(0, Math.max(socRawBox.minY - dramRawBox.maxY, dramRawBox.minY - socRawBox.maxY)))
    : 0;
  const throatW = socBox && dramBox
    ? (horizGap
        ? Math.max(socBox.maxY, dramBox.maxY) - Math.min(socBox.minY, dramBox.minY)
        : Math.max(socBox.maxX, dramBox.maxX) - Math.min(socBox.minX, dramBox.minX))
    : 0;
  const dramH = dramBox ? dramBox.maxY - dramBox.minY : 0;
  const throatMm2 = +(throatH * throatW * mil2ToMm2).toFixed(2);
  const dramTrenchMm2 = +(dramBankInfo.trenchBox ? (dramBankInfo.trenchBox.maxX - dramBankInfo.trenchBox.minX) * (dramBankInfo.trenchBox.maxY - dramBankInfo.trenchBox.minY) * mil2ToMm2 : 0).toFixed(2);
  const eastShadowMm2 = +(eastShadowMil * dramH * mil2ToMm2).toFixed(2);
  const westWingMm2 = +(westWingMil * dramH * mil2ToMm2).toFixed(2);
  const totalChamberMm2 = +(throatMm2 + dramTrenchMm2 + eastShadowMm2 + westWingMm2).toFixed(2);

  // L2 Outer-Rim capacity
  const baseComps = Array.isArray(baseline.components) ? baseline.components : [];
  const l2Decaps = baseComps.filter((c) => Number(c.layer) === 2 && /^C/i.test(c.designator || c.des || ''));
  const decapCoreBox = l2Decaps.length ? bboxOf(l2Decaps.map((c) => ({ x: Number(c.x), y: Number(c.y) })), 35) : dramBox;
  const maxOuterRimSlots = Math.max(4, Math.min(12, Math.floor(60.0 / pitch)));

  const totalDdrSignalNets = sharedNets.length;
  const remaining = Math.max(0, totalDdrSignalNets - recommendedNets.length);
  const l16Split = Math.ceil(remaining / 2);
  const l19Split = remaining - l16Split;

  const report = {
    mode: 'capacity',
    rules: { socDes, dramDes, caSide, protocol, trackWMil, minClrMil, padsLoaded: pads.length },
    dramGeometry: {
      dramBox,
      dramBodyBox,
      socBodyBox,
      bodyGapMil,
      bodyGapMm,
      minBgaPitchMil,
      dramBallBanks: dramBankInfo.banks,
      dramTrenchBox: dramBankInfo.trenchBox,
      trenchOrientation: dramBankInfo.orientation,
      trenchWidthMil,
    },
    l1OuterPeel: {
      candidateCount: l1Candidates.length,
      maxNonCrossingCount: recommendedNets.length,
      viaPillarsSaved: recommendedNets.length * 2,
      caFirstRecommendedNets,
      allOuterPeelNets,
      recommendedNets,
    },
    vippoRecommendation: (minBgaPitchMil <= 26.0 && bodyGapMil <= 100.0) ? 'both-vippo' : 'cavity-averse-dogbone',
    striplineCapacity: {
      bodyGapMil,
      bodyGapMm,
      bankInterViaSlots: bankSlots,
      trenchSlots,
      westWingSlots: westSlots,
      eastShadowSlots,
      totalPerStriplineSlots: bankSlots + trenchSlots + westSlots + eastShadowSlots,
      throatMm2,
      dramTrenchMm2,
      eastShadowMm2,
      westWingMm2,
      totalChamberMm2,
      targetMaxUtilizationRho: 0.75,
    },
    l2OuterRim: {
      decapCoreBox,
      maxOuterRimSlots,
      demandDriven: '0 nets when stripline rho <= 0.70; spill outer-rim CA/CTRL up to maxOuterRimSlots only when rho > 0.75',
    },
    recommendedLayerSplit: {
      totalDdrSignalNets,
      L1_outerPeel: recommendedNets.length,
      L16_stripline: l16Split,
      L19_stripline: l19Split,
      L2_demandDrivenRange: [0, maxOuterRimSlots],
    },
    dogbonePolarity: {
      socThroatEdge: 'inward_away_from_throat',
      dramThroatEdge: 'inward_away_from_throat',
      dramTrenchColumns: 'outward_away_from_trench',
    },
  };

  if (jsonOutPath) {
    fs.mkdirSync(path.dirname(jsonOutPath), { recursive: true });
    fs.writeFileSync(jsonOutPath, JSON.stringify(report, null, 2));
  }
  console.log(JSON.stringify(report, null, 2));
}

if (mode === 'capacity') await runCapacityAudit(rest);
else await runPcbAudit(rest);
