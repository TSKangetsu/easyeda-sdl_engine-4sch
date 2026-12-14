#!/usr/bin/env node
/**
 * DRC-Safe Anti-Trunk-90° Post-Processor for DDR Routing Patches.
 *
 * Usage:
 *   node .agents/skills/lpddr4-pcb-routing/scripts/bevel-90-corners.mjs <in-patch.json> <out-patch.json> [minClearanceMil=4.1] [--max-radius=<mil>] [--strict]
 *
 * Scans chains per (net, layer) for non-trombone 90° signal-trunk arcs of ANY radius
 * (unless capped via --max-radius=<mil>) flanked by straight lines, replaces each safe
 * corner with a 45° diagonal bevel + two G1-tangent 45° pcb_PrimitiveArcs (R = 8..12 mil),
 * and automatically rolls back any corner whose bevel violates clearance against other-net
 * tracks/vias or same-net non-adjacent segments.
 *
 * Exempts:
 *   (a) True 90° entry/exit arcs of a 180° Rounded-U trombone
 *   (b) Short passive calibration/VREF nets (LPDDR4_ZQ*, DDR_RZQ, DDR_VREF) and power nets
 */

import fs from 'fs';

const positional = [];
let MAX_RADIUS = Infinity;
let STRICT = false;

for (const arg of process.argv.slice(2)) {
  if (arg === '--strict') {
    STRICT = true;
  } else if (arg.startsWith('--max-radius=')) {
    const val = Number(arg.slice('--max-radius='.length));
    if (!Number.isFinite(val) || val <= 0) {
      console.error('Invalid --max-radius value:', arg);
      process.exit(1);
    }
    MAX_RADIUS = val;
  } else {
    positional.push(arg);
  }
}

const inPath = positional[0];
const outPath = positional[1];
const MIN_CLR = Number(positional[2] || 4.1);

if (!inPath || !outPath) {
  console.error('Usage: node bevel-90-corners.mjs <in-patch.json> <out-patch.json> [minClearanceMil=4.1] [--max-radius=<mil>] [--strict]');
  process.exit(1);
}

const patch = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const vias = patch.vias || [];

const SIG_LAYERS = new Set([1, 2, 16, 19]);
const isPowerNet = (n) => !n || n === 'GND' || /^V(CC|DD|BUS|SYS|BAT)/i.test(n);
const isPassiveCalNet = (n) => /^LPDDR4_ZQ|^DDR_(RZQ|VREF)$/i.test(n || '');
const isExemptNet = (n) => isPowerNet(n) || isPassiveCalNet(n);

function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

function distPtSeg(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1, vy = y2 - y1, wx = px - x1, wy = py - y1, c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - x1, py - y1);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - x2, py - y2);
  const t = c1 / c2;
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function segCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) => (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(ax, ay, bx, by, cx, cy), d2 = ccw(ax, ay, bx, by, dx, dy);
  const d3 = ccw(cx, cy, dx, dy, ax, ay), d4 = ccw(cx, cy, dx, dy, bx, by);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
         ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function distSegSeg(ax, ay, bx, by, cx, cy, dx, dy) {
  if (segCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    distPtSeg(ax, ay, cx, cy, dx, dy), distPtSeg(bx, by, cx, cy, dx, dy),
    distPtSeg(cx, cy, ax, ay, bx, by), distPtSeg(dx, dy, ax, ay, bx, by)
  );
}

function arcGeom(a) {
  const dx = a.endX - a.startX, dy = a.endY - a.startY;
  const chord = Math.hypot(dx, dy);
  const sweepRad = (a.arcAngle * Math.PI) / 180;
  const half = Math.abs(sweepRad) / 2;
  if (chord < 1e-9 || half < 1e-6) {
    return { cx: (a.startX + a.endX) / 2, cy: (a.startY + a.endY) / 2, r: Infinity, a0: 0, sweepRad: 0, len: chord };
  }
  const r = chord / (2 * Math.sin(half));
  const h = r * Math.cos(half);
  const mx = (a.startX + a.endX) / 2, my = (a.startY + a.endY) / 2;
  const sgn = a.arcAngle >= 0 ? 1 : -1;
  const cx = mx + (-dy / chord) * sgn * h;
  const cy = my + (dx / chord) * sgn * h;
  const a0 = Math.atan2(a.startY - cy, a.startX - cx);
  return { cx, cy, r, a0, sweepRad, len: Math.abs(sweepRad) * r };
}

function makeArcFromCorner(P1, V, P2, R, layer, net, width) {
  const v1x = P1.x - V.x, v1y = P1.y - V.y, l1 = Math.hypot(v1x, v1y);
  const v2x = P2.x - V.x, v2y = P2.y - V.y, l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-4 || l2 < 1e-4) return null;
  const u1x = v1x / l1, u1y = v1y / l1, u2x = v2x / l2, u2y = v2y / l2;
  const interior = Math.acos(Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y)));
  const t = R / Math.tan(interior / 2);
  if (t > l1 * 0.49 || t > l2 * 0.49) return null;
  const T1 = { x: +(V.x + u1x * t).toFixed(3), y: +(V.y + u1y * t).toFixed(3) };
  const T2 = { x: +(V.x + u2x * t).toFixed(3), y: +(V.y + u2y * t).toFixed(3) };
  const cross = (-u1x) * u2y - (-u1y) * u2x;
  const sweepDeg = +((((Math.PI - interior) * 180) / Math.PI) * (cross >= 0 ? 1 : -1)).toFixed(2);
  return { T1, T2, arc: { kind: 'Arc', layer, net, width, startX: T1.x, startY: T1.y, endX: T2.x, endY: T2.y, arcAngle: sweepDeg } };
}

function flipPrim(p) {
  return p.kind === 'Line'
    ? { ...p, startX: p.endX, startY: p.endY, endX: p.startX, endY: p.startY }
    : { ...p, startX: p.endX, startY: p.endY, endX: p.startX, endY: p.startY, arcAngle: -p.arcAngle };
}

function primSegs(p) {
  if (p.kind === 'Line') return [[p.startX, p.startY, p.endX, p.endY]];
  const g = arcGeom(p);
  const steps = Math.max(4, Math.ceil(g.len / 2.0));
  const segs = [];
  let px = p.startX, py = p.startY;
  for (let i = 1; i <= steps; i++) {
    const ang = g.a0 + (g.sweepRad * i) / steps;
    const nx = g.cx + g.r * Math.cos(ang), ny = g.cy + g.r * Math.sin(ang);
    segs.push([px, py, nx, ny]);
    px = nx; py = ny;
  }
  return segs;
}

// Geometric 180-deg Rounded-U trombone entry/exit detection (matches audit-ddr-v4126.mjs)
function isTromboneEntryArc(p, netLayerPrims) {
  const arcs180 = netLayerPrims.filter((q) => q.kind === 'Arc' && Math.abs(q.arcAngle) >= 150 && Math.abs(q.arcAngle) <= 210);
  for (const a180 of arcs180) {
    const oppSign = (p.arcAngle > 0 && a180.arcAngle < 0) || (p.arcAngle < 0 && a180.arcAngle > 0);
    if (!oppSign) continue;
    if (
      dist(p.startX, p.startY, a180.startX, a180.startY) < 0.8 ||
      dist(p.startX, p.startY, a180.endX, a180.endY) < 0.8 ||
      dist(p.endX, p.endY, a180.startX, a180.startY) < 0.8 ||
      dist(p.endX, p.endY, a180.endX, a180.endY) < 0.8
    ) {
      return true;
    }
    for (const l of netLayerPrims) {
      if (l.kind !== 'Line') continue;
      const lLen = dist(l.startX, l.startY, l.endX, l.endY);
      if (lLen > 61) continue;
      const touchesP =
        dist(l.startX, l.startY, p.startX, p.startY) < 0.8 ||
        dist(l.startX, l.startY, p.endX, p.endY) < 0.8 ||
        dist(l.endX, l.endY, p.startX, p.startY) < 0.8 ||
        dist(l.endX, l.endY, p.endX, p.endY) < 0.8;
      if (!touchesP) continue;
      const touches180End1 =
        dist(l.startX, l.startY, a180.startX, a180.startY) < 0.8 ||
        dist(l.endX, l.endY, a180.startX, a180.startY) < 0.8;
      const touches180End2 =
        dist(l.startX, l.startY, a180.endX, a180.endY) < 0.8 ||
        dist(l.endX, l.endY, a180.endX, a180.endY) < 0.8;
      if (touches180End1 || touches180End2) {
        const ox = touches180End1 ? a180.endX : a180.startX;
        const oy = touches180End1 ? a180.endY : a180.startY;
        const u1x = (l.endX - l.startX) / (lLen || 1), u1y = (l.endY - l.startY) / (lLen || 1);
        const hasReturn = netLayerPrims.some((l2) => {
          if (l2.kind !== 'Line' || l2._id === l._id) return false;
          const l2Len = dist(l2.startX, l2.startY, l2.endX, l2.endY);
          if (l2Len > 61) return false;
          if (dist(l2.startX, l2.startY, ox, oy) >= 0.8 && dist(l2.endX, l2.endY, ox, oy) >= 0.8) return false;
          const u2x = (l2.endX - l2.startX) / (l2Len || 1), u2y = (l2.endY - l2.startY) / (l2Len || 1);
          return Math.abs(u1x * u2x + u1y * u2y) > 0.9;
        });
        if (hasReturn) return true;
      }
    }
  }
  return false;
}

// Build ordered chains per (net, layer)
const allPrims = [
  ...(patch.lines || []).map((l, i) => ({ ...l, kind: 'Line', _id: `L${i}` })),
  ...(patch.arcs || []).map((a, i) => ({ ...a, kind: 'Arc', _id: `A${i}` })),
];

const byKey = new Map();
for (const p of allPrims) {
  const k = `${p.net}@@${p.layer}`;
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(p);
}

const chains = [];
for (const [, list] of byKey.entries()) {
  const used = new Array(list.length).fill(false);
  const ptKey = (x, y) => `${Math.round(x * 5)},${Math.round(y * 5)}`;
  const deg = new Map();
  for (const p of list) {
    deg.set(ptKey(p.startX, p.startY), (deg.get(ptKey(p.startX, p.startY)) || 0) + 1);
    deg.set(ptKey(p.endX, p.endY), (deg.get(ptKey(p.endX, p.endY)) || 0) + 1);
  }
  const order = list.map((p, i) => ({ i, d: Math.min(deg.get(ptKey(p.startX, p.startY)), deg.get(ptKey(p.endX, p.endY))) }))
    .sort((a, b) => a.d - b.d).map(o => o.i);

  for (const si of order) {
    if (used[si]) continue;
    used[si] = true;
    let cur = { ...list[si] };
    if (deg.get(ptKey(cur.endX, cur.endY)) === 1 && deg.get(ptKey(cur.startX, cur.startY)) > 1) cur = flipPrim(cur);
    const ch = [cur];
    while (true) {
      const tail = ch[ch.length - 1];
      let found = -1, flip = false;
      for (let j = 0; j < list.length; j++) {
        if (used[j]) continue;
        const q = list[j];
        if (Math.hypot(q.startX - tail.endX, q.startY - tail.endY) < 0.35) { found = j; flip = false; break; }
        if (Math.hypot(q.endX - tail.endX, q.endY - tail.endY) < 0.35) { found = j; flip = true; break; }
      }
      if (found < 0) break;
      used[found] = true;
      ch.push(flip ? flipPrim(list[found]) : { ...list[found] });
    }
    chains.push(ch);
  }
}

function getNetLayerPrims(net, layer) {
  const res = [];
  for (const ch of chains) {
    if (ch.length && ch[0].net === net && ch[0].layer === layer) {
      for (const p of ch) res.push(p);
    }
  }
  return res;
}

// Check if a set of candidate replacement primitives on (layer, net) clears all other primitives & vias
function isReplacementSafe(cands, layer, net, skipIds) {
  const candSegs = cands.flatMap(p => primSegs(p).map(s => ({ s, hw: (p.width || 3.5) / 2 })));
  for (const v of vias) {
    if (v.net === net) continue;
    const vr = (v.diameter || 10) / 2;
    for (const cs of candSegs) {
      if (distPtSeg(v.x, v.y, ...cs.s) < cs.hw + vr + MIN_CLR) return false;
    }
  }
  for (const ch of chains) {
    for (const other of ch) {
      if (other.layer !== layer || skipIds.has(other._id)) continue;
      const oSegs = primSegs(other);
      const ohw = (other.width || 3.5) / 2;
      for (const cs of candSegs) {
        for (const os of oSegs) {
          const d = distSegSeg(...cs.s, ...os);
          const req = other.net === net ? 3.5 : MIN_CLR;
          if (d < cs.hw + ohw + req) return false;
        }
      }
    }
  }
  return true;
}

const CHAM_CANDIDATES = [24, 20, 18, 15, 12, 10, 8];
const ARC_R_CANDIDATES = [12, 10, 8];

let converted = 0;
for (const ch of chains) {
  if (!ch.length || isExemptNet(ch[0].net) || !SIG_LAYERS.has(Number(ch[0].layer))) continue;
  for (let i = 1; i < ch.length - 1; i++) {
    const prev = ch[i - 1], cur = ch[i], next = ch[i + 1];
    if (prev.kind !== 'Line' || cur.kind !== 'Arc' || next.kind !== 'Line') continue;
    const absDeg = Math.abs(cur.arcAngle);
    if (absDeg < 80 || absDeg > 100) continue;
    const g = arcGeom(cur);
    if (g.r > MAX_RADIUS) continue;

    // Exempt true 90-deg entry/exit arcs of a 180-deg Rounded-U trombone
    const netLayerPrims = getNetLayerPrims(cur.net, cur.layer);
    if (isTromboneEntryArc(cur, netLayerPrims)) continue;

    // Reconstruct sharp corner vertex V by intersecting prev & next line directions
    const u1x = prev.endX - prev.startX, u1y = prev.endY - prev.startY, l1 = Math.hypot(u1x, u1y);
    const u2x = next.endX - next.startX, u2y = next.endY - next.startY, l2 = Math.hypot(u2x, u2y);
    if (l1 < 1.0 || l2 < 1.0) continue;
    const d1x = u1x / l1, d1y = u1y / l1, d2x = u2x / l2, d2y = u2y / l2;
    const det = d1x * (-d2y) - d1y * (-d2x);
    if (Math.abs(det) < 0.5) continue;
    const rhsX = next.startX - prev.endX, rhsY = next.startY - prev.endY;
    const t1 = (rhsX * (-d2y) - rhsY * (-d2x)) / det;
    const V = { x: prev.endX + d1x * t1, y: prev.endY + d1y * t1 };

    const P1 = { x: prev.startX, y: prev.startY };
    const P2 = { x: next.endX, y: next.endY };
    const arm1 = Math.hypot(V.x - P1.x, V.y - P1.y);
    const arm2 = Math.hypot(P2.x - V.x, P2.y - V.y);
    const minArm = Math.min(arm1, arm2);

    let replaced = false;
    for (const cham of CHAM_CANDIDATES) {
      for (const arcR of ARC_R_CANDIDATES) {
        const tangentLen = arcR * Math.tan(Math.PI / 8); // R * tan(22.5°)
        if (cham + tangentLen + 0.5 > minArm) continue;
        const B1 = { x: +(V.x - d1x * cham).toFixed(3), y: +(V.y - d1y * cham).toFixed(3) };
        const B2 = { x: +(V.x + d2x * cham).toFixed(3), y: +(V.y + d2y * cham).toFixed(3) };
        const a1 = makeArcFromCorner(P1, B1, B2, arcR, cur.layer, cur.net, cur.width);
        const a2 = makeArcFromCorner(B1, B2, P2, arcR, cur.layer, cur.net, cur.width);
        if (!a1 || !a2) continue;

        const rep = [
          { kind: 'Line', layer: cur.layer, net: cur.net, width: prev.width, startX: P1.x, startY: P1.y, endX: a1.T1.x, endY: a1.T1.y, _id: `${cur._id}_0` },
          { ...a1.arc, _id: `${cur._id}_1` },
          { kind: 'Line', layer: cur.layer, net: cur.net, width: cur.width, startX: a1.T2.x, startY: a1.T2.y, endX: a2.T1.x, endY: a2.T1.y, _id: `${cur._id}_2` },
          { ...a2.arc, _id: `${cur._id}_3` },
          { kind: 'Line', layer: cur.layer, net: cur.net, width: next.width, startX: a2.T2.x, startY: a2.T2.y, endX: P2.x, endY: P2.y, _id: `${cur._id}_4` },
        ];
        const skip = new Set([prev._id, cur._id, next._id]);
        if (i >= 2) skip.add(ch[i - 2]._id);
        if (i + 2 < ch.length) skip.add(ch[i + 2]._id);

        if (isReplacementSafe(rep, cur.layer, cur.net, skip)) {
          ch.splice(i - 1, 3, ...rep);
          i += 2;
          converted++;
          replaced = true;
          break;
        }
      }
      if (replaced) break;
    }
  }
}

// Count any remaining non-exempt trunk 90-deg arcs on signal layers
const remainingByNetLayer = new Map();
for (const ch of chains) {
  for (const p of ch) {
    const k = `${p.net}@@${p.layer}`;
    if (!remainingByNetLayer.has(k)) remainingByNetLayer.set(k, []);
    remainingByNetLayer.get(k).push(p);
  }
}

const remainingTrunk90List = [];
for (const [k, list] of remainingByNetLayer.entries()) {
  const [net, layerStr] = k.split('@@');
  const layer = Number(layerStr);
  if (isExemptNet(net) || !SIG_LAYERS.has(layer)) continue;
  for (const p of list) {
    if (p.kind !== 'Arc') continue;
    const absDeg = Math.abs(p.arcAngle);
    if (absDeg < 80 || absDeg > 100) continue;
    if (isTromboneEntryArc(p, list)) continue;
    remainingTrunk90List.push({
      net,
      layer,
      x: +((p.startX + p.endX) / 2).toFixed(1),
      y: +((p.startY + p.endY) / 2).toFixed(1),
      rMil: +arcGeom(p).r.toFixed(2),
      arcAngle: p.arcAngle,
    });
  }
}

const outLines = [], outArcs = [];
for (const ch of chains) {
  for (const p of ch) {
    const clean = { ...p };
    delete clean._id;
    delete clean.kind;
    if (p.kind === 'Line') outLines.push(clean);
    else outArcs.push(clean);
  }
}

fs.writeFileSync(outPath, JSON.stringify({ ...patch, lines: outLines, arcs: outArcs }, null, 2));
console.log(JSON.stringify({
  inPath,
  outPath,
  maxRadiusMil: Number.isFinite(MAX_RADIUS) ? MAX_RADIUS : 'Infinity',
  convertedTrunk90: converted,
  remainingTrunk90Arcs: remainingTrunk90List.length,
  remainingTrunk90Sample: remainingTrunk90List.slice(0, 15),
  lines: outLines.length,
  arcs: outArcs.length,
}, null, 2));

if (STRICT && remainingTrunk90List.length > 0) {
  process.exit(2);
}
