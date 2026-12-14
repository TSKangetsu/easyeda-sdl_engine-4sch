#!/usr/bin/env node
/**
 * Board-agnostic Offline DDR Routing Patch Auditor.
 *
 * Usage:
 *   node .agents/skills/lpddr4-pcb-routing/scripts/audit-ddr-patch.mjs <patch.json> [minClearanceMil=3.95]
 *
 * Expected patch JSON shape:
 *   { lines: [{layer, net, width, startX, startY, endX, endY}],
 *     arcs:  [{layer, net, width, startX, startY, endX, endY, arcAngle}],
 *     vias?: [{net, x, y, holeDiameter?, diameter?}] }
 *
 * Checks:
 *   1. Octilinear ratio (0/45/90/135 deg), quantized arcs (45/90/180 deg), boxy 90-deg arcs (R <= 8.5 mil)
 *   2. Different-net crossings (TT) & clearance violations (TT, TV)
 *   3. Same-net self-intersections / pretzel loops ("0 麻花结", non-adjacent same-net clearance >= 3.5 mil)
 *   4. Per-domain LPDDR4 length summary (Diff pairs, Byte0..3, CA/CTRL)
 */

import fs from 'fs';

const patchPath = process.argv[2];
const MIN_CLR = Number(process.argv[3] || 3.95);
const SAME_NET_MIN_CLR = 3.5;
const MIL_TO_MM = 0.0254;

if (!patchPath) {
  console.error('Usage: node audit-ddr-patch.mjs <patch.json> [minClearanceMil=3.95]');
  process.exit(1);
}

const patch = JSON.parse(fs.readFileSync(patchPath, 'utf8'));
const lines = patch.lines || [];
const arcs = patch.arcs || [];
const vias = patch.vias || [];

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
  const cx = mx - uy * h * side;
  const cy = my + ux * h * side;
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

function ptSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function orient(ax, ay, bx, by, cx, cy) { return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); }

function segsIntersect(x1, y1, x2, y2, x3, y3, x4, y4, eps = 1e-7) {
  if (Math.max(x1, x2) < Math.min(x3, x4) - eps || Math.max(x3, x4) < Math.min(x1, x2) - eps ||
      Math.max(y1, y2) < Math.min(y3, y4) - eps || Math.max(y3, y4) < Math.min(y1, y2) - eps) return false;
  const o1 = orient(x1, y1, x2, y2, x3, y3), o2 = orient(x1, y1, x2, y2, x4, y4);
  const o3 = orient(x3, y3, x4, y4, x1, y1), o4 = orient(x3, y3, x4, y4, x2, y2);
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
         ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
}

function segSegDist(x1, y1, x2, y2, x3, y3, x4, y4) {
  if (segsIntersect(x1, y1, x2, y2, x3, y3, x4, y4)) return 0;
  return Math.min(
    ptSegDist(x1, y1, x3, y3, x4, y4), ptSegDist(x2, y2, x3, y3, x4, y4),
    ptSegDist(x3, y3, x1, y1, x2, y2), ptSegDist(x4, y4, x1, y1, x2, y2)
  );
}

// 1. DFM Geometry Metrics & Primitive Expansion
let octiCount = 0;
let quantArcCount = 0;
let boxy90Arcs = 0;
const netLenMil = new Map();
const prims = [];

for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  const len = dist(l.startX, l.startY, l.endX, l.endY);
  const ang = ((Math.atan2(l.endY - l.startY, l.endX - l.startX) * 180) / Math.PI + 360) % 180;
  const mod45 = Math.min(ang % 45, 45 - (ang % 45));
  if (len < 0.2 || mod45 <= 2.5) octiCount++;
  netLenMil.set(l.net, (netLenMil.get(l.net) || 0) + len);
  prims.push({
    id: prims.length, kind: 'line', layer: l.layer, net: l.net, hw: (l.width || 3.5) / 2,
    x1: l.startX, y1: l.startY, x2: l.endX, y2: l.endY,
    segs: [[l.startX, l.startY, l.endX, l.endY]],
    minX: Math.min(l.startX, l.endX), maxX: Math.max(l.startX, l.endX),
    minY: Math.min(l.startY, l.endY), maxY: Math.max(l.startY, l.endY),
  });
}

for (let i = 0; i < arcs.length; i++) {
  const a = arcs[i];
  const g = arcGeom(a);
  const absDeg = Math.abs(a.arcAngle);
  if (Math.abs(absDeg - 45) <= 3 || Math.abs(absDeg - 90) <= 3 || Math.abs(absDeg - 180) <= 3) quantArcCount++;
  if (Math.abs(absDeg - 90) <= 5 && g.r <= 8.5) boxy90Arcs++;
  netLenMil.set(a.net, (netLenMil.get(a.net) || 0) + g.len);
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
    id: prims.length, kind: 'arc', layer: a.layer, net: a.net, hw: (a.width || 3.5) / 2,
    x1: a.startX, y1: a.startY, x2: a.endX, y2: a.endY,
    segs, minX, maxX, minY, maxY,
  });
}

function shareEndpoint(a, b, tol = 0.5) {
  return dist(a.x1, a.y1, b.x1, b.y1) < tol || dist(a.x1, a.y1, b.x2, b.y2) < tol ||
         dist(a.x2, a.y2, b.x1, b.y1) < tol || dist(a.x2, a.y2, b.x2, b.y2) < tol;
}

// 2. Pairwise Same-Layer Check (Diff-Net Crossings + TT Clearance + Same-Net Pretzel Check)
const byLayer = new Map();
for (const p of prims) {
  if (!byLayer.has(p.layer)) byLayer.set(p.layer, []);
  byLayer.get(p.layer).push(p);
}

let diffCross = 0, ttClr = 0, sameNetCross = 0, sameNetClr = 0, tvClr = 0;
const sampleErrors = [];

for (const [layer, list] of byLayer.entries()) {
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const pad = a.hw + b.hw + Math.max(MIN_CLR, SAME_NET_MIN_CLR) + 0.5;
      if (a.maxX + pad < b.minX || b.maxX + pad < a.minX || a.maxY + pad < b.minY || b.maxY + pad < a.minY) continue;

      if (a.net === b.net) {
        if (shareEndpoint(a, b)) continue;
        let minD = Infinity, cross = false;
        for (const s1 of a.segs) {
          for (const s2 of b.segs) {
            if (segsIntersect(...s1, ...s2)) { cross = true; minD = 0; break; }
            minD = Math.min(minD, segSegDist(...s1, ...s2));
          }
          if (cross) break;
        }
        const edgeClr = minD - a.hw - b.hw;
        if (cross) {
          sameNetCross++;
          if (sampleErrors.length < 10) sampleErrors.push(`SAME_CROSS L${layer} ${a.net}`);
        } else if (edgeClr < SAME_NET_MIN_CLR) {
          sameNetClr++;
          if (sampleErrors.length < 10) sampleErrors.push(`SAME_CLR L${layer} ${a.net} (${edgeClr.toFixed(2)} mil)`);
        }
      } else {
        let minD = Infinity, cross = false;
        for (const s1 of a.segs) {
          for (const s2 of b.segs) {
            if (segsIntersect(...s1, ...s2)) { cross = true; minD = 0; break; }
            minD = Math.min(minD, segSegDist(...s1, ...s2));
          }
          if (cross) break;
        }
        const edgeClr = minD - a.hw - b.hw;
        if (cross) {
          diffCross++;
          if (sampleErrors.length < 10) sampleErrors.push(`DIFF_CROSS L${layer} ${a.net} <-> ${b.net}`);
        } else if (edgeClr < MIN_CLR) {
          ttClr++;
          if (sampleErrors.length < 10) sampleErrors.push(`TT_CLR L${layer} ${a.net} <-> ${b.net} (${edgeClr.toFixed(2)} mil)`);
        }
      }
    }
  }
}

// 3. Track-to-Via clearance
for (const p of prims) {
  for (const v of vias) {
    if (v.net === p.net) continue;
    const vr = (v.diameter || 10) / 2;
    const pad = p.hw + vr + MIN_CLR + 0.5;
    if (v.x < p.minX - pad || v.x > p.maxX + pad || v.y < p.minY - pad || v.y > p.maxY + pad) continue;
    let minD = Infinity;
    for (const s of p.segs) minD = Math.min(minD, ptSegDist(v.x, v.y, ...s));
    if (minD - p.hw - vr < MIN_CLR) tvClr++;
  }
}

// 4. Per-Domain Length Summary
const lenMm = (net) => +(((netLenMil.get(net) || 0) * MIL_TO_MM)).toFixed(3);
const bytes = {};
for (let b = 0; b < 4; b++) {
  const members = [];
  for (let bit = b * 8; bit < (b + 1) * 8; bit++) {
    const n = `DDR_DQ${bit}`;
    if (netLenMil.has(n)) members.push(lenMm(n));
  }
  for (const n of [`DDR_DM${b}`, `DDR_DQS${b}P`, `DDR_DQS${b}N`]) {
    if (netLenMil.has(n)) members.push(lenMm(n));
  }
  if (members.length) {
    bytes[`Byte${b}`] = { count: members.length, minMm: Math.min(...members), maxMm: Math.max(...members), spanMm: +(Math.max(...members) - Math.min(...members)).toFixed(3) };
  }
}

const report = {
  patch: patchPath,
  counts: { lines: lines.length, arcs: arcs.length, vias: vias.length, nets: netLenMil.size },
  dfm: {
    octilinearPct: lines.length ? +((octiCount / lines.length) * 100).toFixed(2) : 100,
    quantizedArcPct: arcs.length ? +((quantArcCount / arcs.length) * 100).toFixed(2) : 100,
    boxy90Arcs,
  },
  drc: { minClearanceMil: MIN_CLR, diffCross, ttClr, sameNetCross, sameNetClr, tvClr },
  bytes,
  sampleErrors,
};

console.log(JSON.stringify(report, null, 2));
if (diffCross > 0 || sameNetCross > 0 || ttClr > 0 || tvClr > 0) process.exit(2);
