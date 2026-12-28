/**
 * Continuous-Geometry Bus Routing Primitives (Protocol-Agnostic, Board-Agnostic).
 *
 * Usable for LPDDR4/DDR4, MIPI CSI/DSI, eMMC, RGMII, LVDS, and general high-speed buses.
 * Zero hardcoded component designators or net-name prefixes.
 *
 * Exports:
 *   1. Exact Analytic Geometry & Clearance Engine:
 *      - arcGeom, sampleArc, polyArcLengthMil
 *      - segToSegDist, ptToPadEdgeDist, segToPadEdgeDist, checkClearance
 *   2. Continuous Octilinear Smoother & Concentric 45-deg Arc Filleter:
 *      - collapseShortSegments, stringPullOctilinear, fitConcentric45Arcs
 *   3. In-Place Differential Ribbon Expander & Phase Compensator:
 *      - expandDiffRibbon
 *   4. Single-Pass Rounded-U & M-Rail Concentric Nested Trombone Generators:
 *      - buildRoundedUTrombone, buildNestedConcentricUTrombones
 *   5. Outward-Orthogonal 2-Pin SMD Passive Stub Router:
 *      - routePassive2PinStub
 *   6. Pure-Geometry Floating-Point BGA Escape & Perimeter Anchor Solver:
 *      - solveBgaEscapePlan
 *   7. Graph-Theory Planar Layer Split, Swappable-Pin Uncrossing & Wavefront Ordering:
 *      - planPlanarLayerSplitAndOrder
 *   8. Single-Layer 2D Continuous Obstacle-Field Wavefront & Inline Tuner:
 *      - routePlanarWavefront
 *   9. Localized Secondary-Rail Power Island Builder (Zero Split-Plane Crossings):
 *      - buildLocalizedPowerIslands
 *  10. Continuous Planar Homotopy & Concentric-Ribbon Bus Channel Router:
 *      - routeContinuousPlanarBus
 */

export const MIL_TO_MM = 0.0254;
export const MM_TO_MIL = 1 / MIL_TO_MM;

const r3 = (v) => +Number(v).toFixed(3);
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

function ptSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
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
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
      ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true;
  if (Math.abs(o1) <= eps && ptSegDist(x3, y3, x1, y1, x2, y2) <= eps) return true;
  if (Math.abs(o2) <= eps && ptSegDist(x4, y4, x1, y1, x2, y2) <= eps) return true;
  if (Math.abs(o3) <= eps && ptSegDist(x1, y1, x3, y3, x4, y4) <= eps) return true;
  if (Math.abs(o4) <= eps && ptSegDist(x2, y2, x3, y3, x4, y4) <= eps) return true;
  return false;
}

// ============================================================================
// 1. EXACT ANALYTIC GEOMETRY & CLEARANCE ENGINE
// ============================================================================

export function arcGeom(a) {
  const chord = dist(a.startX, a.startY, a.endX, a.endY);
  const rad = (Number(a.arcAngle) * Math.PI) / 180;
  const absRad = Math.abs(rad);
  if (chord < 1e-9 || absRad < 1e-6) {
    return {
      valid: false,
      r: Infinity,
      cx: (a.startX + a.endX) / 2,
      cy: (a.startY + a.endY) / 2,
      len: chord,
      a0: 0,
      startAng: 0,
      sweepRad: 0,
      rad: 0,
    };
  }
  const r = chord / (2 * Math.sin(absRad / 2));
  const mx = (a.startX + a.endX) / 2;
  const my = (a.startY + a.endY) / 2;
  const ux = (a.endX - a.startX) / chord;
  const uy = (a.endY - a.startY) / chord;
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));
  const sgn = a.arcAngle >= 0 ? 1 : -1;
  const side = absRad <= Math.PI ? sgn : -sgn;
  const cx = mx - uy * h * side;
  const cy = my + ux * h * side;
  const startAng = Math.atan2(a.startY - cy, a.startX - cx);
  return { valid: true, r, cx, cy, len: r * absRad, a0: startAng, startAng, sweepRad: rad, rad };
}

export function sampleArc(a, maxStepDeg = 6) {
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

export function polyArcLengthMil(prims) {
  let total = 0;
  for (const p of prims || []) {
    if (p.kind === 'Arc' || p.kind === 'arc' || Number.isFinite(p.arcAngle)) {
      total += arcGeom(p).len;
    } else {
      total += dist(p.startX, p.startY, p.endX, p.endY);
    }
  }
  return total;
}

export function segToSegDist(x1, y1, x2, y2, x3, y3, x4, y4) {
  if (segsIntersect(x1, y1, x2, y2, x3, y3, x4, y4)) return 0;
  return Math.min(
    ptSegDist(x1, y1, x3, y3, x4, y4),
    ptSegDist(x2, y2, x3, y3, x4, y4),
    ptSegDist(x3, y3, x1, y1, x2, y2),
    ptSegDist(x4, y4, x1, y1, x2, y2)
  );
}

function normPad(pad) {
  const rx = Number(pad.rx ?? (pad.pw ? pad.pw / 2 : (pad.width ? pad.width / 2 : (pad.w ? pad.w / 2 : (pad.diameter ? pad.diameter / 2 : 7.0)))));
  const ry = Number(pad.ry ?? (pad.ph ? pad.ph / 2 : (pad.height ? pad.height / 2 : (pad.h ? pad.h / 2 : (pad.diameter ? pad.diameter / 2 : rx)))));
  const layer = Number(pad.layer ?? 1);
  const compName = String(pad.component ?? pad.designator ?? pad.des ?? '');
  const rawShape = Array.isArray(pad.shape) ? pad.shape[0] : pad.shape;
  const up = String(rawShape || '').toUpperCase();
  const nonSquare = Math.abs(rx - ry) >= 0.05;
  const is2PinPassive = /^(?:C|R|L|FB)/i.test(compName) || (layer === 2 && !pad.isBga && nonSquare);
  let shape;
  if (is2PinPassive && (!up || up === 'OVAL' || (up === 'ELLIPSE' && nonSquare))) {
    shape = 'RECT';
  } else {
    shape = up || (nonSquare ? 'OVAL' : 'ELLIPSE');
  }
  const isRound = (shape === 'CIRCLE' || shape === 'ELLIPSE' || shape === 'OVAL') && Math.abs(rx - ry) < 0.1;
  const rotation = Number(pad.rotation ?? pad.rot ?? 0);
  return { x: Number(pad.x), y: Number(pad.y), rx, ry, shape, isRound, rotation, layer, isThrough: Boolean(pad.isThrough || layer === 11), net: pad.net || '' };
}

export function ptToPadEdgeDist(px, py, rawPad) {
  const pad = normPad(rawPad);
  const dx = px - pad.x, dy = py - pad.y;
  if (pad.isRound) return Math.hypot(dx, dy) - pad.rx;
  const rad = -(pad.rotation * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  if (pad.shape === 'RECT' || pad.shape === 'ROUNDRECT' || pad.shape === 'POLYGON') {
    const qx = Math.abs(lx) - pad.rx;
    const qy = Math.abs(ly) - pad.ry;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
  }
  if (pad.rx >= pad.ry) {
    const hs = Math.max(0, pad.rx - pad.ry);
    return Math.hypot(lx - Math.max(-hs, Math.min(hs, lx)), ly) - pad.ry;
  }
  const hs = Math.max(0, pad.ry - pad.rx);
  return Math.hypot(lx, ly - Math.max(-hs, Math.min(hs, ly))) - pad.rx;
}

/**
 * Exact analytic segment-to-pad-edge distance (including exact rotated-OBB RECT distance
 * so sharp 0201/0402 rectangular pad corners have zero OVAL approximation error).
 */
export function segToPadEdgeDist(x1, y1, x2, y2, rawPad) {
  const pad = normPad(rawPad);
  if (pad.isRound) return ptSegDist(pad.x, pad.y, x1, y1, x2, y2) - pad.rx;

  const rad = -(pad.rotation * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const ax = (x1 - pad.x) * cos - (y1 - pad.y) * sin;
  const ay = (x1 - pad.x) * sin + (y1 - pad.y) * cos;
  const bx = (x2 - pad.x) * cos - (y2 - pad.y) * sin;
  const by = (x2 - pad.x) * sin + (y2 - pad.y) * cos;

  if (pad.shape === 'RECT' || pad.shape === 'ROUNDRECT' || pad.shape === 'POLYGON') {
    const insideA = Math.abs(ax) <= pad.rx && Math.abs(ay) <= pad.ry;
    const insideB = Math.abs(bx) <= pad.rx && Math.abs(by) <= pad.ry;
    if (insideA || insideB) {
      return Math.min(ptToPadEdgeDist(x1, y1, pad), ptToPadEdgeDist(x2, y2, pad));
    }
    const rx = pad.rx, ry = pad.ry;
    const edges = [
      [-rx, -ry, rx, -ry],
      [rx, -ry, rx, ry],
      [rx, ry, -rx, ry],
      [-rx, ry, -rx, -ry],
    ];
    let best = Infinity;
    for (const [ex1, ey1, ex2, ey2] of edges) {
      const d = segToSegDist(ax, ay, bx, by, ex1, ey1, ex2, ey2);
      if (d < best) best = d;
      if (best === 0) return 0;
    }
    return best;
  }

  // Exact analytic OVAL / stadium distance: segment-to-spine minus minor radius
  if (pad.rx >= pad.ry) {
    const hs = Math.max(0, pad.rx - pad.ry);
    return segToSegDist(ax, ay, bx, by, -hs, 0, hs, 0) - pad.ry;
  }
  const hs = Math.max(0, pad.ry - pad.rx);
  return segToSegDist(ax, ay, bx, by, 0, -hs, 0, hs) - pad.rx;
}

function primToSegs(p) {
  if (p.kind === 'Arc' || p.kind === 'arc' || Number.isFinite(p.arcAngle)) {
    const pts = sampleArc(p, 6);
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) out.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    return out;
  }
  return [[p.startX, p.startY, p.endX, p.endY]];
}

function shareEndpoint(a, b, tol = 0.5) {
  return (
    dist(a.startX, a.startY, b.startX, b.startY) < tol ||
    dist(a.startX, a.startY, b.endX, b.endY) < tol ||
    dist(a.endX, a.endY, b.startX, b.startY) < tol ||
    dist(a.endX, a.endY, b.endX, b.endY) < tol
  );
}

export function checkClearance(prims, vias = [], pads = [], { minClrMil = 4.06, sameNetClrMil = 3.60 } = {}) {
  const violations = [];
  const items = (prims || []).map((p, idx) => {
    const segs = primToSegs(p);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x1, y1, x2, y2] of segs) {
      minX = Math.min(minX, x1, x2); maxX = Math.max(maxX, x1, x2);
      minY = Math.min(minY, y1, y2); maxY = Math.max(maxY, y1, y2);
    }
    return { p, idx, segs, hw: Number(p.width || 3.5) / 2, layer: Number(p.layer ?? 1), net: p.net || '', minX, maxX, minY, maxY };
  });

  // Track-to-Track (diff-net & same-net non-adjacent)
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (a.layer !== b.layer) continue;
      const req = a.net === b.net ? sameNetClrMil : minClrMil;
      const margin = a.hw + b.hw + req + 0.2;
      if (a.maxX + margin < b.minX || b.maxX + margin < a.minX || a.maxY + margin < b.minY || b.maxY + margin < a.minY) continue;
      if (a.net === b.net && shareEndpoint(a.p, b.p)) continue;
      let best = Infinity;
      for (const s1 of a.segs) {
        for (const s2 of b.segs) {
          const d = segToSegDist(...s1, ...s2);
          if (d < best) best = d;
        }
      }
      const clr = best - a.hw - b.hw;
      if (clr < req) {
        violations.push({
          kind: a.net === b.net ? 'SAME_NET_CLR' : 'TT_CLR',
          layer: a.layer,
          netA: a.net,
          netB: b.net,
          measuredMil: r3(clr),
          requiredMil: req,
        });
      }
    }
  }

  // Track-to-Via
  for (const a of items) {
    for (const v of vias || []) {
      if (v.net && v.net === a.net) continue;
      const vr = Number(v.diameter || v.outerDiameter || 10) / 2;
      const margin = a.hw + vr + minClrMil + 0.2;
      if (v.x < a.minX - margin || v.x > a.maxX + margin || v.y < a.minY - margin || v.y > a.maxY + margin) continue;
      let best = Infinity;
      for (const s of a.segs) best = Math.min(best, ptSegDist(v.x, v.y, ...s));
      const clr = best - a.hw - vr;
      if (clr < minClrMil) {
        violations.push({ kind: 'TV_CLR', layer: a.layer, netA: a.net, netB: v.net || '', measuredMil: r3(clr), requiredMil: minClrMil });
      }
    }
  }

  // Track-to-Pad
  for (const a of items) {
    for (const rawPad of pads || []) {
      const pad = normPad(rawPad);
      if (pad.net && pad.net === a.net) continue;
      if (!pad.isThrough && pad.layer !== a.layer) continue;
      const rMax = Math.max(pad.rx, pad.ry);
      const margin = a.hw + rMax + minClrMil + 0.2;
      if (pad.x < a.minX - margin || pad.x > a.maxX + margin || pad.y < a.minY - margin || pad.y > a.maxY + margin) continue;
      let best = Infinity;
      for (const s of a.segs) best = Math.min(best, segToPadEdgeDist(...s, pad));
      const clr = best - a.hw;
      if (clr < minClrMil) {
        violations.push({ kind: 'TP_CLR', layer: a.layer, netA: a.net, netB: pad.net, measuredMil: r3(clr), requiredMil: minClrMil });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

// ============================================================================
// 2. CONTINUOUS OCTILINEAR SMOOTHER & CONCENTRIC 45° ARC FILLETER
// ============================================================================

function compressPolyline(points) {
  const out = [];
  for (const p of points || []) {
    if (!out.length || dist(out[out.length - 1].x, out[out.length - 1].y, p.x, p.y) > 1e-4) {
      out.push({ x: r3(p.x), y: r3(p.y) });
    }
  }
  let changed = true;
  while (changed && out.length >= 3) {
    changed = false;
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      const l1 = dist(a.x, a.y, b.x, b.y), l2 = dist(b.x, b.y, c.x, c.y);
      if (l1 < 1e-4 || l2 < 1e-4) {
        out.splice(i, 1);
        changed = true;
        break;
      }
      const cross = ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) / (l1 * l2);
      const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (l1 * l2);
      if (Math.abs(cross) < 1e-3 && dot > 0) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

export function collapseShortSegments(points, { minSegMil = 9.5 } = {}) {
  let pts = compressPolyline(points);
  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    for (let i = 1; i < pts.length - 2; i++) {
      const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
      const segLen = dist(p1.x, p1.y, p2.x, p2.y);
      if (segLen >= minSegMil) continue;

      const l1 = dist(p0.x, p0.y, p1.x, p1.y);
      const l2 = dist(p2.x, p2.y, p3.x, p3.y);
      if (l1 < 1e-4 || l2 < 1e-4) continue;
      const d1x = (p1.x - p0.x) / l1, d1y = (p1.y - p0.y) / l1;
      const d2x = (p3.x - p2.x) / l2, d2y = (p3.y - p2.y) / l2;
      const det = d1x * (-d2y) - d1y * (-d2x);

      if (Math.abs(det) > 0.25) {
        // Non-parallel flanking rays: intersect them to eliminate the short middle segment
        const rx = p2.x - p1.x, ry = p2.y - p1.y;
        const t1 = (rx * (-d2y) - ry * (-d2x)) / det;
        const t2 = (d1x * ry - d1y * rx) / det;
        const vx = r3(p1.x + d1x * t1);
        const vy = r3(p1.y + d1y * t1);
        if (Math.abs(t1) <= minSegMil * 2.5 && Math.abs(t2) <= minSegMil * 2.5) {
          pts.splice(i, 2, { x: vx, y: vy });
          pts = compressPolyline(pts);
          changed = true;
          break;
        }
      } else {
        // Parallel flanking rays (micro-jog): snap p1/p2 onto the midpoint line or collapse into 45-deg transition
        const nx = -d1y, ny = d1x;
        const perp = (p2.x - p1.x) * nx + (p2.y - p1.y) * ny;
        if (Math.abs(perp) < minSegMil && l1 > minSegMil && l2 > minSegMil) {
          // Collapse micro-jog onto p0->p3's average parallel offset if near-collinear, or slide into 45° ramp
          const midShift = perp / 2;
          if (Math.abs(perp) < 1.5) {
            pts[i] = { x: r3(p1.x + nx * midShift), y: r3(p1.y + ny * midShift) };
            pts[i + 1] = { x: r3(p2.x - nx * midShift), y: r3(p2.y - ny * midShift) };
            pts = compressPolyline(pts);
            changed = true;
            break;
          }
        }
      }
    }
    if (!changed) break;
  }
  return compressPolyline(pts);
}

function isOctilinearSeg(a, b) {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  if (Math.hypot(dx, dy) < 1e-4) return true;
  const ang = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 360) % 180;
  const mod45 = Math.min(ang % 45, 45 - (ang % 45));
  return mod45 <= 1.5;
}

function octiDoglegs(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  const diag = Math.min(adx, ady);
  const m1 = { x: r3(a.x + sx * diag), y: r3(a.y + sy * diag) };
  const m2 = { x: r3(b.x - sx * diag), y: r3(b.y - sy * diag) };
  return [[a, m1, b], [a, m2, b]];
}

export function stringPullOctilinear(points, isPathClearFn = () => true) {
  const pts = compressPolyline(points);
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let bestJ = i + 1;
    let bestSub = [pts[i], pts[i + 1]];
    for (let j = pts.length - 1; j > i + 1; j--) {
      if (isOctilinearSeg(pts[i], pts[j]) && isPathClearFn([pts[i], pts[j]])) {
        bestJ = j;
        bestSub = [pts[i], pts[j]];
        break;
      }
      let foundDogleg = false;
      for (const cand of octiDoglegs(pts[i], pts[j])) {
        const clean = compressPolyline(cand);
        if (clean.length <= 3 && isPathClearFn(clean)) {
          bestJ = j;
          bestSub = clean;
          foundDogleg = true;
          break;
        }
      }
      if (foundDogleg) break;
    }
    for (let k = 1; k < bestSub.length; k++) out.push(bestSub[k]);
    i = bestJ;
  }
  return compressPolyline(out);
}

function bevelSharp90Corners(points, defaultCham = 12.0) {
  let pts = compressPolyline(points);
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 32) {
    changed = false;
    for (let i = 1; i < pts.length - 1; i++) {
      const p0 = pts[i - 1], v = pts[i], p2 = pts[i + 1];
      const l1 = dist(p0.x, p0.y, v.x, v.y), l2 = dist(v.x, v.y, p2.x, p2.y);
      if (l1 < 1e-4 || l2 < 1e-4) continue;
      const u1x = (p0.x - v.x) / l1, u1y = (p0.y - v.y) / l1;
      const u2x = (p2.x - v.x) / l2, u2y = (p2.y - v.y) / l2;
      const interior = Math.acos(Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y)));
      const turnDeg = 180 - (interior * 180) / Math.PI;
      if (turnDeg > 60) {
        const cham = Math.min(defaultCham, l1 * 0.35, l2 * 0.35);
        if (cham >= 2.0) {
          const b1 = { x: r3(v.x + u1x * cham), y: r3(v.y + u1y * cham) };
          const b2 = { x: r3(v.x + u2x * cham), y: r3(v.y + u2y * cham) };
          pts.splice(i, 1, b1, b2);
          changed = true;
          break;
        }
      }
    }
  }
  return compressPolyline(pts);
}

function makeArcAtVertex(P1, V, P2, R, layer, net, width, maxFrac1 = 0.49, maxFrac2 = 0.49) {
  const v1x = P1.x - V.x, v1y = P1.y - V.y, l1 = Math.hypot(v1x, v1y);
  const v2x = P2.x - V.x, v2y = P2.y - V.y, l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-4 || l2 < 1e-4) return null;
  const u1x = v1x / l1, u1y = v1y / l1, u2x = v2x / l2, u2y = v2y / l2;
  const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y));
  const interior = Math.acos(dot);
  const turnRad = Math.PI - interior;
  if (turnRad < 0.05) return null;
  const t = R / Math.tan(interior / 2);
  if (t > l1 * maxFrac1 || t > l2 * maxFrac2) return null;
  const T1 = { x: r3(V.x + u1x * t), y: r3(V.y + u1y * t) };
  const T2 = { x: r3(V.x + u2x * t), y: r3(V.y + u2y * t) };
  const cross = (-u1x) * u2y - (-u1y) * u2x;
  const sweepDeg = +(((turnRad * 180) / Math.PI) * (cross >= 0 ? 1 : -1)).toFixed(2);
  return {
    T1,
    T2,
    t,
    arc: { kind: 'Arc', layer, net, width, startX: T1.x, startY: T1.y, endX: T2.x, endY: T2.y, arcAngle: sweepDeg },
  };
}

export function fitConcentric45Arcs(
  points,
  { layer = 16, net = '', widthMil = 3.5, radiusMil = 10.5, maxRadiusMil = 80, isPrimSafeFn = null } = {}
) {
  const minGapBetweenArcs = widthMil + 3.8; // guarantees >= 3.8 mil same-net clearance (> 3.50 mil hard gate)
  const bevelCham = Math.max(
    16.0,
    radiusMil * 1.4,
    (2 * radiusMil * Math.tan(Math.PI / 8) + minGapBetweenArcs) / Math.SQRT2
  );
  const pts = bevelSharp90Corners(points, bevelCham);
  const lines = [];
  const arcs = [];
  const prims = [];
  if (pts.length < 2) return { lines, arcs, prims };

  let curPt = pts[0];
  let prevWasArc = false;
  for (let i = 1; i < pts.length - 1; i++) {
    const V = pts[i];
    const nextPt = pts[i + 1];
    const l1 = dist(curPt.x, curPt.y, V.x, V.y);
    const l2 = dist(V.x, V.y, nextPt.x, nextPt.y);
    const hasNextCorner = i < pts.length - 2;

    // Build candidate radii: try requested radiusMil (and optional expansion up to maxRadiusMil if isPrimSafeFn given), then fallback smaller
    const rCandidates = [];
    if (isPrimSafeFn && maxRadiusMil > radiusMil) {
      for (const r of [maxRadiusMil, Math.min(maxRadiusMil, radiusMil * 2), radiusMil, 10.0, 8.0, 6.5]) {
        if (!rCandidates.includes(r)) rCandidates.push(r);
      }
    } else {
      for (const r of [radiusMil, 10.0, 8.0, 6.5, 4.5]) {
        if (!rCandidates.includes(r)) rCandidates.push(r);
      }
    }

    const mf1 = prevWasArc ? 0.95 : 0.95;
    const mf2 = hasNextCorner ? 0.49 : 0.95;

    let chosen = null;
    for (const r of rCandidates) {
      const cand = makeArcAtVertex(curPt, V, nextPt, r, layer, net, widthMil, mf1, mf2);
      if (!cand) continue;
      // Preserve >= minGapBetweenArcs straight segment between consecutive arcs so sameNetClr >= 3.8 mil
      if (prevWasArc && l1 - cand.t > 0.05 && l1 - cand.t < minGapBetweenArcs) continue;
      if (hasNextCorner && l2 > minGapBetweenArcs + 1.0 && cand.t > (l2 - minGapBetweenArcs) / 2 + 0.05) continue;
      if (isPrimSafeFn && !isPrimSafeFn(cand.arc)) continue;
      chosen = cand;
      break;
    }

    if (chosen) {
      if (dist(curPt.x, curPt.y, chosen.T1.x, chosen.T1.y) > 0.05) {
        const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: chosen.T1.x, endY: chosen.T1.y };
        lines.push(ln);
        prims.push(ln);
      }
      arcs.push(chosen.arc);
      prims.push(chosen.arc);
      curPt = chosen.T2;
      prevWasArc = true;
    } else if (l1 > 0.05) {
      const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: V.x, endY: V.y };
      lines.push(ln);
      prims.push(ln);
      curPt = V;
      prevWasArc = false;
    }
  }

  const last = pts[pts.length - 1];
  if (dist(curPt.x, curPt.y, last.x, last.y) > 0.05) {
    const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: last.x, endY: last.y };
    lines.push(ln);
    prims.push(ln);
  }
  return { lines, arcs, prims };
}

// ============================================================================
// 3. IN-PLACE DIFFERENTIAL RIBBON EXPANDER & PHASE COMPENSATOR
// ============================================================================

function offsetPolyline(pts, offset) {
  const n = pts.length;
  if (n < 2) return pts.map((p) => ({ ...p }));
  const segDirs = [];
  for (let i = 0; i < n - 1; i++) {
    const l = dist(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) || 1;
    const ux = (pts[i + 1].x - pts[i].x) / l;
    const uy = (pts[i + 1].y - pts[i].y) / l;
    segDirs.push({ ux, uy, nx: -uy, ny: ux });
  }
  const out = [];
  out.push({ x: r3(pts[0].x + segDirs[0].nx * offset), y: r3(pts[0].y + segDirs[0].ny * offset) });
  for (let i = 1; i < n - 1; i++) {
    const d1 = segDirs[i - 1], d2 = segDirs[i];
    const bx = d1.nx + d2.nx, by = d1.ny + d2.ny;
    const bLen = Math.hypot(bx, by);
    if (bLen < 1e-4) {
      out.push({ x: r3(pts[i].x + d1.nx * offset), y: r3(pts[i].y + d1.ny * offset) });
    } else {
      const cosHalf = Math.max(0.25, (bx * d1.nx + by * d1.ny) / bLen);
      const scale = offset / cosHalf;
      out.push({ x: r3(pts[i].x + (bx / bLen) * scale), y: r3(pts[i].y + (by / bLen) * scale) });
    }
  }
  const lastD = segDirs[n - 2];
  out.push({ x: r3(pts[n - 1].x + lastD.nx * offset), y: r3(pts[n - 1].y + lastD.ny * offset) });
  return out;
}

function fitRailWithConcentricRadii(railPts, centerPts, sideSign, halfPitch, baseRadiusMil, layer, net, widthMil) {
  const lines = [], arcs = [], prims = [];
  let curPt = railPts[0];
  for (let i = 1; i < railPts.length - 1; i++) {
    const cPrev = centerPts[i - 1], cV = centerPts[i], cNext = centerPts[i + 1];
    const cross = (cV.x - cPrev.x) * (cNext.y - cV.y) - (cV.y - cPrev.y) * (cNext.x - cV.x);
    // If sideSign * cross > 0, this rail is on the INNER side of the turn; otherwise OUTER (+2*halfPitch)
    const isInner = sideSign * cross > 0;
    const targetR = isInner ? baseRadiusMil : baseRadiusMil + 2 * halfPitch;
    let chosen = makeArcAtVertex(curPt, railPts[i], railPts[i + 1], targetR, layer, net, widthMil);
    if (!chosen) chosen = makeArcAtVertex(curPt, railPts[i], railPts[i + 1], Math.min(targetR, 8.0), layer, net, widthMil);
    if (chosen) {
      if (dist(curPt.x, curPt.y, chosen.T1.x, chosen.T1.y) > 0.05) {
        const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: chosen.T1.x, endY: chosen.T1.y };
        lines.push(ln); prims.push(ln);
      }
      arcs.push(chosen.arc); prims.push(chosen.arc);
      curPt = chosen.T2;
    } else {
      const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: railPts[i].x, endY: railPts[i].y };
      lines.push(ln); prims.push(ln);
      curPt = railPts[i];
    }
  }
  const last = railPts[railPts.length - 1];
  if (dist(curPt.x, curPt.y, last.x, last.y) > 0.05) {
    const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: last.x, endY: last.y };
    lines.push(ln); prims.push(ln);
  }
  return { lines, arcs, prims };
}

function build45TrapBowRaw(seg, sCenter, h, flat, side, R = 9.5) {
  const dx = seg.endX - seg.startX, dy = seg.endY - seg.startY;
  const L = Math.hypot(dx, dy);
  if (L < 1e-4) return null;
  const ux = dx / L, uy = dy / L;
  const nx = -uy * side, ny = ux * side;
  const t = R * Math.tan(Math.PI / 8);
  const span = 2 * h + 4 * t + flat;
  const sStart = r3(sCenter - span / 2);
  if (sStart < 0.4 || sStart + span > L - 0.4) return null;
  if (h * Math.SQRT2 < 2 * t - 0.02) return null;
  if (h * Math.SQRT2 > 2 * t + 0.05 && h * Math.SQRT2 < 2 * t + 7.45) return null;
  if (flat > 0.05 && flat < 7.45) return null;

  const pt = (s, n) => ({ x: r3(seg.startX + ux * s + nx * n), y: r3(seg.startY + uy * s + ny * n) });
  const layer = seg.layer, net = seg.net, width = seg.width;
  const V1 = [sStart + t, 0];
  const V2 = [sStart + t + h, h];
  const V3 = [sStart + t + h + 2 * t + flat, h];
  const V4 = [sStart + t + 2 * h + 2 * t + flat, 0];
  const A1a = pt(V1[0] - t, 0), A1b = pt(V1[0] + t * Math.SQRT1_2, t * Math.SQRT1_2);
  const A2a = pt(V2[0] - t * Math.SQRT1_2, V2[1] - t * Math.SQRT1_2), A2b = pt(V2[0] + t, V2[1]);
  const A3a = pt(V3[0] - t, V3[1]), A3b = pt(V3[0] + t * Math.SQRT1_2, V3[1] - t * Math.SQRT1_2);
  const A4a = pt(V4[0] - t * Math.SQRT1_2, t * Math.SQRT1_2), A4b = pt(V4[0] + t, 0);

  const res = [];
  if (sStart > 0.2) res.push({ kind: 'Line', layer, net, width, startX: seg.startX, startY: seg.startY, endX: A1a.x, endY: A1a.y });
  res.push({ kind: 'Arc', layer, net, width, startX: A1a.x, startY: A1a.y, endX: A1b.x, endY: A1b.y, arcAngle: 45 * side });
  if (dist(A1b.x, A1b.y, A2a.x, A2a.y) > 0.25) res.push({ kind: 'Line', layer, net, width, startX: A1b.x, startY: A1b.y, endX: A2a.x, endY: A2a.y });
  res.push({ kind: 'Arc', layer, net, width, startX: A2a.x, startY: A2a.y, endX: A2b.x, endY: A2b.y, arcAngle: -45 * side });
  if (dist(A2b.x, A2b.y, A3a.x, A3a.y) > 0.25) res.push({ kind: 'Line', layer, net, width, startX: A2b.x, startY: A2b.y, endX: A3a.x, endY: A3a.y });
  res.push({ kind: 'Arc', layer, net, width, startX: A3a.x, startY: A3a.y, endX: A3b.x, endY: A3b.y, arcAngle: -45 * side });
  if (dist(A3b.x, A3b.y, A4a.x, A4a.y) > 0.25) res.push({ kind: 'Line', layer, net, width, startX: A3b.x, startY: A3b.y, endX: A4a.x, endY: A4a.y });
  res.push({ kind: 'Arc', layer, net, width, startX: A4a.x, startY: A4a.y, endX: A4b.x, endY: A4b.y, arcAngle: 45 * side });
  if (L - (sStart + span) > 0.2) res.push({ kind: 'Line', layer, net, width, startX: A4b.x, startY: A4b.y, endX: seg.endX, endY: seg.endY });
  return { prims: res, deltaMil: polyArcLengthMil(res) - L };
}

function applyMicroPhaseBump(rail, sideSign, deltaMil) {
  // Insert DRC-clean pure-45° trapezoid phase bow(s) (R >= 9.5 mil => 0 SAME_NET_CLR, 0 90°/180° arcs)
  // across the longest straight segment(s) on the shorter leg to match deltaMil precisely.
  const segIndices = [];
  for (let i = 0; i < rail.prims.length; i++) {
    const p = rail.prims[i];
    if (p.kind === 'Line') {
      const l = dist(p.startX, p.startY, p.endX, p.endY);
      if (l >= 32) segIndices.push({ idx: i, len: l });
    }
  }
  segIndices.sort((a, b) => b.len - a.len);
  if (segIndices.length === 0) return rail;

  const K_ARC = 4 * (Math.PI / 4 - Math.SQRT1_2); // ~0.313026 mil added per mil of R for pure tangent-to-tangent bow
  const K_DIAG = 2 * (Math.SQRT2 - 1); // ~0.828427 mil added per mil of h
  const R_MIN = 9.5;
  const T_MIN = R_MIN * Math.tan(Math.PI / 8);
  const H_TANGENT_MIN = (2 * T_MIN) / Math.SQRT2;
  const H_DIAG_MIN = (2 * T_MIN + 7.55) / Math.SQRT2;
  const DELTA_DIAG_MIN = K_ARC * R_MIN + 2 * 7.55 * (1 - Math.SQRT1_2);

  let remaining = deltaMil;
  const replacements = new Map();

  for (const { idx, len } of segIndices) {
    if (remaining <= 0.15) break;
    const seg = rail.prims[idx];
    let bow = null;

    if (remaining >= DELTA_DIAG_MIN - 0.05) {
      // Exact R=9.5 trapezoid bow with clean >= 7.55 mil 45° diagonal legs (flat=0)
      const extraOverTangent = remaining - K_ARC * R_MIN;
      const hTarget = Math.max(H_DIAG_MIN, H_TANGENT_MIN + extraOverTangent / K_DIAG);
      const maxH = (len - 4 * T_MIN - 1.2) / 2;
      if (maxH >= H_DIAG_MIN) {
        bow = build45TrapBowRaw(seg, len / 2, Math.min(hTarget, maxH), 0, sideSign, R_MIN);
      }
    }

    if (!bow && remaining >= K_ARC * R_MIN - 0.1) {
      // Pure tangent-to-tangent 4-arc 45° bow (flat=0): continuously covers [2.97, 7.4+] mil by scaling R >= 9.5
      const rNeeded = Math.max(R_MIN, remaining / K_ARC);
      const maxR = (len - 1.2) / (4 * (Math.tan(Math.PI / 8) * (1 + Math.SQRT1_2)));
      const rUse = Math.min(rNeeded, maxR);
      if (rUse >= R_MIN) {
        const hTangent = (2 * rUse * Math.tan(Math.PI / 8)) / Math.SQRT2;
        bow = build45TrapBowRaw(seg, len / 2, hTangent, 0, sideSign, rUse);
      }
    }

    if (bow && bow.deltaMil > 0.05) {
      replacements.set(idx, bow.prims);
      remaining -= bow.deltaMil;
    }
  }

  if (replacements.size === 0) return rail;
  const newPrims = [];
  for (let i = 0; i < rail.prims.length; i++) {
    if (replacements.has(i)) newPrims.push(...replacements.get(i));
    else newPrims.push(rail.prims[i]);
  }
  return {
    prims: newPrims,
    lines: newPrims.filter((p) => p.kind === 'Line'),
    arcs: newPrims.filter((p) => p.kind === 'Arc'),
  };
}

export function expandDiffRibbon(
  centerPoints,
  { layer = 16, pNet = 'DIFF_P', nNet = 'DIFF_N', widthMil = 3.5, gapMil = 4.5, baseRadiusMil = 10.5, targetSkewMm = 0.02 } = {}
) {
  const halfPitch = (widthMil + gapMil) / 2;
  const outerR = baseRadiusMil + 2 * halfPitch;
  const minDiffCham = Math.max(
    16.0,
    outerR * 1.4,
    (2 * outerR * Math.tan(Math.PI / 8) + widthMil + 3.8) / Math.SQRT2
  );
  const center = bevelSharp90Corners(centerPoints, minDiffCham);
  const pPts = offsetPolyline(center, +halfPitch);
  const nPts = offsetPolyline(center, -halfPitch);

  let pRail = fitRailWithConcentricRadii(pPts, center, +1, halfPitch, baseRadiusMil, layer, pNet, widthMil);
  let nRail = fitRailWithConcentricRadii(nPts, center, -1, halfPitch, baseRadiusMil, layer, nNet, widthMil);

  let pLenMil = polyArcLengthMil(pRail.prims);
  let nLenMil = polyArcLengthMil(nRail.prims);
  let skewMm = Math.abs(pLenMil - nLenMil) * MIL_TO_MM;

  if (skewMm > targetSkewMm) {
    const deltaMil = Math.abs(pLenMil - nLenMil);
    if (pLenMil < nLenMil) {
      pRail = applyMicroPhaseBump(pRail, +1, deltaMil);
    } else {
      nRail = applyMicroPhaseBump(nRail, -1, deltaMil);
    }
    pLenMil = polyArcLengthMil(pRail.prims);
    nLenMil = polyArcLengthMil(nRail.prims);
    skewMm = Math.abs(pLenMil - nLenMil) * MIL_TO_MM;
  }

  return {
    pPrims: pRail.prims,
    nPrims: nRail.prims,
    pLines: pRail.lines,
    pArcs: pRail.arcs,
    nLines: nRail.lines,
    nArcs: nRail.arcs,
    pLenMm: +(pLenMil * MIL_TO_MM).toFixed(4),
    nLenMm: +(nLenMil * MIL_TO_MM).toFixed(4),
    skewMm: +skewMm.toFixed(4),
  };
}

// ============================================================================
// 4. SINGLE-PASS ROUNDED-U & M-RAIL CONCENTRIC NESTED TROMBONE GENERATORS
// ============================================================================

function buildRoundedUArrayRaw(start, end, sStart, count, H, side, R_e, R_u, gap, layer, net, width, continuousSWave = true) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-4) return null;
  const ux = dx / L, uy = dy / L;
  const useSWave = continuousSWave && count >= 2;
  const R_v = R_e;
  const span = 2 * R_e + 2 * R_u;
  const totalSpan = useSWave ? count * (2 * R_e + 2 * R_u) : count * span + (count - 1) * gap;
  if (sStart < -0.02 || sStart + totalSpan > L + 0.02) return null;
  if (H < 0) return null;

  const nx = -uy * side, ny = ux * side;
  const pt = (s, n) => ({ x: r3(start.x + ux * s + nx * n), y: r3(start.y + uy * s + ny * n) });
  const prims = [];

  if (useSWave) {
    // Continuous G1-tangent alternating ±180° semicircle S-wave (╭╮╰╯╭╮, valley bottom flush at n=0, zero boxy 90° flat bottoms!)
    if (sStart > 0.1) {
      const A0 = pt(sStart, 0);
      prims.push({ kind: 'Line', layer, net, width, startX: r3(start.x), startY: r3(start.y), endX: A0.x, endY: A0.y });
    }
    const E0 = pt(sStart, 0);
    const E1 = pt(sStart + R_e, R_e);
    prims.push({ kind: 'Arc', layer, net, width, startX: E0.x, startY: E0.y, endX: E1.x, endY: E1.y, arcAngle: 90 * side });
    let curS = sStart + R_e;
    for (let k = 0; k < count; k++) {
      const U1 = pt(curS, R_e);
      const U2 = pt(curS, R_e + H);
      const P2 = pt(curS + 2 * R_u, R_e + H);
      const D2 = pt(curS + 2 * R_u, R_e);
      if (H > 0.1) {
        prims.push({ kind: 'Line', layer, net, width, startX: U1.x, startY: U1.y, endX: U2.x, endY: U2.y });
      }
      prims.push({ kind: 'Arc', layer, net, width, startX: U2.x, startY: U2.y, endX: P2.x, endY: P2.y, arcAngle: -180 * side });
      if (H > 0.1) {
        prims.push({ kind: 'Line', layer, net, width, startX: P2.x, startY: P2.y, endX: D2.x, endY: D2.y });
      }
      curS += 2 * R_u;
      if (k < count - 1) {
        const V2 = pt(curS + 2 * R_v, R_e);
        prims.push({ kind: 'Arc', layer, net, width, startX: D2.x, startY: D2.y, endX: V2.x, endY: V2.y, arcAngle: 180 * side });
        curS += 2 * R_v;
      }
    }
    const X0 = pt(curS, R_e);
    const X1 = pt(curS + R_e, 0);
    prims.push({ kind: 'Arc', layer, net, width, startX: X0.x, startY: X0.y, endX: X1.x, endY: X1.y, arcAngle: 90 * side });
    const endS = curS + R_e;
    if (L - endS > 0.1) {
      prims.push({ kind: 'Line', layer, net, width, startX: X1.x, startY: X1.y, endX: r3(end.x), endY: r3(end.y) });
    }
  } else {
    let curS = 0;
    for (let k = 0; k < count; k++) {
      const bStart = sStart + k * (span + gap);
      const A0 = pt(bStart, 0);
      const A1 = pt(bStart + R_e, R_e);
      const A2 = pt(bStart + R_e, R_e + H);
      const A3 = pt(bStart + R_e + 2 * R_u, R_e + H);
      const A4 = pt(bStart + R_e + 2 * R_u, R_e);
      const A5 = pt(bStart + span, 0);

      if (bStart - curS > 0.1) {
        const prev = curS === 0 ? { x: r3(start.x), y: r3(start.y) } : pt(curS, 0);
        prims.push({ kind: 'Line', layer, net, width, startX: prev.x, startY: prev.y, endX: A0.x, endY: A0.y });
      }
      prims.push({ kind: 'Arc', layer, net, width, startX: A0.x, startY: A0.y, endX: A1.x, endY: A1.y, arcAngle: 90 * side });
      if (H > 0.1) {
        prims.push({ kind: 'Line', layer, net, width, startX: A1.x, startY: A1.y, endX: A2.x, endY: A2.y });
      }
      prims.push({ kind: 'Arc', layer, net, width, startX: A2.x, startY: A2.y, endX: A3.x, endY: A3.y, arcAngle: -180 * side });
      if (H > 0.1) {
        prims.push({ kind: 'Line', layer, net, width, startX: A3.x, startY: A3.y, endX: A4.x, endY: A4.y });
      }
      prims.push({ kind: 'Arc', layer, net, width, startX: A4.x, startY: A4.y, endX: A5.x, endY: A5.y, arcAngle: 90 * side });
      curS = bStart + span;
    }
    if (L - curS > 0.1) {
      const last = pt(curS, 0);
      prims.push({ kind: 'Line', layer, net, width, startX: last.x, startY: last.y, endX: r3(end.x), endY: r3(end.y) });
    }
  }
  const newLen = polyArcLengthMil(prims);
  return {
    prims,
    lines: prims.filter((p) => p.kind === 'Line'),
    arcs: prims.filter((p) => p.kind === 'Arc'),
    deltaMil: newLen - L,
    count,
    legHeightMil: r3(H),
  };
}

export function buildRoundedUTrombone({
  start,
  end,
  normalSign = 1,
  targetExtraMil,
  widthMil = 3.5,
  pitchMil = 16.4,
  entryRadiusMil = 7.8,
  uRadiusMil = 8.2,
  maxLegMil = 56.0,
  layer = 16,
  net = '',
  continuousSWave = true,
  isPrimSafeFn = null,
}) {
  const L = dist(start.x, start.y, end.x, end.y);
  const R_u = uRadiusMil || pitchMil / 2;
  const R_e1 = entryRadiusMil;
  const R_eS = continuousSWave ? Math.max(entryRadiusMil, widthMil + 4.1) : entryRadiusMil;
  const gap = Math.max(7.6, widthMil * 2.2);
  const span1 = 2 * R_e1 + 2 * R_u;
  const spanS = 2 * R_eS + 2 * R_u;
  const maxCount = continuousSWave
    ? Math.max(L >= span1 - 0.02 ? 1 : 0, Math.floor((L + 0.02) / spanS))
    : Math.floor((L + gap - 1.0) / (span1 + gap));
  if (maxCount < 1 || targetExtraMil <= 0) return null;

  for (let count = 1; count <= maxCount; count++) {
    const useS = continuousSWave && count >= 2;
    const R_e = useS ? R_eS : R_e1;
    const baseToothDelta = (Math.PI - 2) * (R_e + R_u);
    const maxToothDelta = baseToothDelta + 2 * maxLegMil;
    if (count * maxToothDelta + 0.5 < targetExtraMil) continue;
    const totalSpan = useS ? count * (2 * R_e + 2 * R_u) : count * (2 * R_e + 2 * R_u) + (count - 1) * gap;
    if (totalSpan > L + 0.02) continue;
    const sStart = Math.max(0, (L - totalSpan) / 2);

    // Binary search H in [0, maxLegMil] to match targetExtraMil within 0.05 mil
    let lo = 0, hi = maxLegMil;
    let best = null;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      const res = buildRoundedUArrayRaw(start, end, sStart, count, mid, normalSign, R_e, R_u, gap, layer, net, widthMil, continuousSWave);
      if (!res) break;
      best = res;
      if (Math.abs(res.deltaMil - targetExtraMil) < 0.05) break;
      if (res.deltaMil < targetExtraMil) lo = mid;
      else hi = mid;
    }
    if (best && (!isPrimSafeFn || best.prims.every((p) => isPrimSafeFn(p)))) {
      return best;
    }
  }
  return null;
}

export function buildNestedConcentricUTrombones({
  railSegments,
  normalSign = 1,
  targetExtrasMil,
  railPitchMil = 8.0,
  widthMil = 3.5,
  entryRadiusMil = 6.8,
  uRadiusMil = 8.2,
  maxLegMil = 58.0,
  layer = 16,
  isPrimSafeFn = null,
}) {
  if (!Array.isArray(railSegments) || railSegments.length === 0) return null;
  const M = railSegments.length;
  const normSeg = (s) => ({
    start: s.start || { x: s.startX, y: s.startY },
    end: s.end || { x: s.endX, y: s.endY },
    net: s.net || '',
    layer: s.layer ?? layer,
  });
  const segs = railSegments.map(normSeg);
  const r0 = segs[0];
  const L0 = dist(r0.start.x, r0.start.y, r0.end.x, r0.end.y);
  if (L0 < 1e-4) return null;
  const ux = (r0.end.x - r0.start.x) / L0;
  const uy = (r0.end.y - r0.start.y) / L0;
  const nx = -uy * normalSign;
  const ny = ux * normalSign;

  // Anchor offs to the rail furthest in the +n (normalSign) direction so offs[k] >= 0 ALWAYS
  // regardless of whether railSegments is ordered inner-to-outer or outer-to-inner.
  const proj = segs.map((s) => s.start.x * nx + s.start.y * ny);
  const maxProj = Math.max(...proj);
  const allSameProj = proj.every((p) => Math.abs(p - maxProj) <= 0.1);
  const offs = segs.map((s, k) => (allSameProj ? k * railPitchMil : r3(maxProj - proj[k])));
  const maxOff = Math.max(...offs);
  const targetExtra = Array.isArray(targetExtrasMil) ? Number(targetExtrasMil[0]) : Number(targetExtrasMil);
  const gap = Math.max(7.8, widthMil * 2.2);
  const span = 2 * (entryRadiusMil + uRadiusMil + maxOff);
  const maxCount = Math.floor((L0 + gap - 1.0) / (span + gap));
  if (maxCount < 1 || targetExtra <= 0) return null;

  const baseToothDelta = (Math.PI - 2) * (entryRadiusMil + uRadiusMil + maxOff);
  const maxToothDelta = baseToothDelta + 2 * maxLegMil;

  for (let count = 1; count <= maxCount; count++) {
    if (count * maxToothDelta + 0.5 < targetExtra) continue;
    const totalSpan = count * span + (count - 1) * gap;
    const sStart0 = (L0 - totalSpan) / 2;

    let lo = 0, hi = maxLegMil;
    let bestH = 0;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      const delta = count * (baseToothDelta + 2 * mid);
      bestH = mid;
      if (Math.abs(delta - targetExtra) < 0.05) break;
      if (delta < targetExtra) lo = mid;
      else hi = mid;
    }

    const rails = [];
    const allPrims = [];
    let ok = true;
    for (let k = 0; k < M; k++) {
      const sk = segs[k];
      const R_e = r3(entryRadiusMil + offs[k]);
      const R_u = r3(uRadiusMil + (maxOff - offs[k]));
      const sOffK = (r0.start.x - sk.start.x) * ux + (r0.start.y - sk.start.y) * uy;
      const resK = buildRoundedUArrayRaw(sk.start, sk.end, r3(sStart0 + sOffK), count, bestH, normalSign, R_e, R_u, gap, sk.layer, sk.net, widthMil);
      if (!resK || (isPrimSafeFn && !resK.prims.every((p) => isPrimSafeFn(p)))) {
        ok = false;
        break;
      }
      rails.push({ net: sk.net, layer: sk.layer, ...resK });
      allPrims.push(...resK.prims);
    }
    if (ok) {
      return {
        rails,
        prims: allPrims,
        lines: allPrims.filter((p) => p.kind === 'Line'),
        arcs: allPrims.filter((p) => p.kind === 'Arc'),
        deltaMil: rails[0].deltaMil,
        count,
        legHeightMil: r3(bestH),
      };
    }
  }
  return null;
}

// ============================================================================
// 5. OUTWARD-ORTHOGONAL 2-PIN SMD PASSIVE STUB ROUTER
// ============================================================================

export function routePassive2PinStub({
  activePad,
  oppositePad,
  via,
  layer = 2,
  widthMil = 4.0,
  minOrthoExitMil = 9.0,
  r45Mil = 10.5,
  r90Mil = 6.5,
}) {
  const dxOpp = activePad.x - oppositePad.x;
  const dyOpp = activePad.y - oppositePad.y;
  // Snap outward direction strictly to cardinal axis away from oppositePad
  let ox = 0, oy = 0;
  if (Math.abs(dxOpp) >= Math.abs(dyOpp)) ox = dxOpp >= 0 ? 1 : -1;
  else oy = dyOpp >= 0 ? 1 : -1;

  const p0 = { x: r3(activePad.x), y: r3(activePad.y) };
  const pVia = { x: r3(via.x), y: r3(via.y) };
  const exitPt = {
    x: r3(activePad.x + ox * minOrthoExitMil),
    y: r3(activePad.y + oy * minOrthoExitMil),
  };

  const net = activePad.net || via.net || '';
  const filletPolyline = (rawPts) => {
    const clean = compressPolyline(rawPts);
    const lines = [], arcs = [], prims = [];
    let curPt = clean[0];
    for (let i = 1; i < clean.length - 1; i++) {
      const V = clean[i], nxt = clean[i + 1];
      const l1 = dist(curPt.x, curPt.y, V.x, V.y), l2 = dist(V.x, V.y, nxt.x, nxt.y);
      const u1x = (curPt.x - V.x) / (l1 || 1), u1y = (curPt.y - V.y) / (l1 || 1);
      const u2x = (nxt.x - V.x) / (l2 || 1), u2y = (nxt.y - V.y) / (l2 || 1);
      const interior = Math.acos(Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y)));
      const turnDeg = 180 - (interior * 180) / Math.PI;
      const baseR = turnDeg > 65 ? r90Mil : r45Mil;

      let chosen = null;
      const mf1 = i === 1 ? 0.95 : 0.49;
      const mf2 = i === clean.length - 2 ? 0.95 : 0.49;
      for (const r of [baseR, 6.5, 4.5, 3.0]) {
        chosen = makeArcAtVertex(curPt, V, nxt, r, layer, net, widthMil, mf1, mf2);
        if (chosen) break;
      }
      if (chosen) {
        if (dist(curPt.x, curPt.y, chosen.T1.x, chosen.T1.y) > 0.05) {
          const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: chosen.T1.x, endY: chosen.T1.y };
          lines.push(ln); prims.push(ln);
        }
        arcs.push(chosen.arc); prims.push(chosen.arc);
        curPt = chosen.T2;
      } else {
        const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: V.x, endY: V.y };
        lines.push(ln); prims.push(ln);
        curPt = V;
      }
    }
    const last = clean[clean.length - 1];
    if (dist(curPt.x, curPt.y, last.x, last.y) > 0.05) {
      const ln = { kind: 'Line', layer, net, width: widthMil, startX: curPt.x, startY: curPt.y, endX: last.x, endY: last.y };
      lines.push(ln); prims.push(ln);
    }
    return { prims, lines, arcs, exitPoint: exitPt };
  };

  // Build candidate outward-orthogonal paths (all strictly exit activePad along (ox, oy) >= minOrthoExitMil)
  const candidates = [];
  const projOut = (via.x - activePad.x) * ox + (via.y - activePad.y) * oy;
  const vx = via.x - exitPt.x;
  const vy = via.y - exitPt.y;

  if (Math.hypot(vx, vy) <= 0.1) {
    candidates.push([p0, pVia]);
  } else {
    // Candidate 1: Single-corner orthogonal L-bend when via is at least minOrthoExitMil outward
    if (projOut >= minOrthoExitMil - 0.05) {
      const cornerL = { x: r3(activePad.x + ox * projOut), y: r3(activePad.y + oy * projOut) };
      candidates.push([p0, cornerL, pVia]);
    }
    // Candidate 2 & 3: 45-deg doglegs from exitPt to via (ordered farthest from oppositePad first)
    const avx = Math.abs(vx), avy = Math.abs(vy);
    if (avx < 0.1 || avy < 0.1 || Math.abs(avx - avy) < 0.1) {
      candidates.push([p0, exitPt, pVia]);
    } else {
      const diag = Math.min(avx, avy);
      const sx = vx >= 0 ? 1 : -1, sy = vy >= 0 ? 1 : -1;
      const c1 = { x: r3(via.x - sx * diag), y: r3(via.y - sy * diag) };
      const c2 = { x: r3(exitPt.x + sx * diag), y: r3(exitPt.y + sy * diag) };
      if (dist(c1.x, c1.y, oppositePad.x, oppositePad.y) >= dist(c2.x, c2.y, oppositePad.x, oppositePad.y)) {
        candidates.push([p0, exitPt, c1, pVia], [p0, exitPt, c2, pVia]);
      } else {
        candidates.push([p0, exitPt, c2, pVia], [p0, exitPt, c1, pVia]);
      }
      // Candidate 4: Pure orthogonal step from exitPt (perp then parallel)
      const cOrtho = ox !== 0 ? { x: exitPt.x, y: pVia.y } : { x: pVia.x, y: exitPt.y };
      candidates.push([p0, exitPt, cOrtho, pVia]);
    }
  }

  let best = null;
  let bestScore = Infinity;
  for (const pts of candidates) {
    const built = filletPolyline(pts);
    const clr = checkClearance(built.prims, [], [oppositePad], { minClrMil: 4.15, sameNetClrMil: 3.60 });
    if (clr.ok) return built;
    const score = clr.violations.length * 100 + polyArcLengthMil(built.prims);
    if (score < bestScore) {
      bestScore = score;
      best = built;
    }
  }
  return best || filletPolyline([p0, exitPt, pVia]);
}

export const routeL2PassiveOrthogonalStub = routePassive2PinStub;

// ============================================================================
// 6. PURE-GEOMETRY FLOATING-POINT BGA ESCAPE & PERIMETER ANCHOR SOLVER
// ============================================================================

function clusterSortedCoords(vals, tol = 3.0) {
  if (!vals.length) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const groups = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const g = groups[groups.length - 1];
    if (sorted[i] - g[g.length - 1] <= tol) g.push(sorted[i]);
    else groups.push([sorted[i]]);
  }
  return groups.map((g) => r3(g.reduce((s, v) => s + v, 0) / g.length));
}

function medianPositive(arr) {
  const pos = arr.filter((v) => v > 1e-3).sort((a, b) => a - b);
  if (!pos.length) return 0;
  const m = pos.length >> 1;
  return pos.length % 2 ? pos[m] : (pos[m - 1] + pos[m]) / 2;
}

function segIntersectsBox(ax, ay, bx, by, box, pad = 0) {
  const minX = box.minX - pad, maxX = box.maxX + pad;
  const minY = box.minY - pad, maxY = box.maxY + pad;
  if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX || Math.max(ay, by) < minY || Math.min(ay, by) > maxY) {
    return false;
  }
  if (ax >= minX && ax <= maxX && ay >= minY && ay <= maxY) return true;
  if (bx >= minX && bx <= maxX && by >= minY && by <= maxY) return true;
  const edges = [
    [minX, minY, maxX, minY],
    [maxX, minY, maxX, maxY],
    [maxX, maxY, minX, maxY],
    [minX, maxY, minX, minY],
  ];
  for (const [ex1, ey1, ex2, ey2] of edges) {
    if (segsIntersect(ax, ay, bx, by, ex1, ey1, ex2, ey2)) return true;
  }
  return false;
}

function octiJoinPoints(a, b, horizFirst = false) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const adx = Math.abs(dx), ady = Math.abs(dy);
  if (adx < 0.05 || ady < 0.05 || Math.abs(adx - ady) < 0.05) return [a, b];
  const diag = Math.min(adx, ady);
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
  if (horizFirst) return [a, { x: r3(a.x + sx * (adx - diag)), y: r3(a.y) }, b];
  return [a, { x: r3(a.x), y: r3(a.y + sy * (ady - diag)) }, b];
}

export function solveBgaEscapePlan({
  bgaVias = [],
  targetNets = [],
  diffPairs = [],
  preferredDirs = {},
  targetPoints = {},
  keepoutBoxes = [],
  viaRadiusMil = 5.0,
  trackWMil = 3.5,
  diffGapMil = 4.5,
  minClrMil = 4.10,
  perimeterMarginMil = 16.0,
  allowCavityEscape = true,
  maxBacktrackRounds = 60,
}) {
  const targetSet = new Set(targetNets);
  const viaByNet = new Map();
  for (const v of bgaVias) {
    if (v.net && targetSet.has(v.net) && !viaByNet.has(v.net)) viaByNet.set(v.net, v);
  }

  const colXs = clusterSortedCoords(bgaVias.map((v) => v.x), 3.0);
  const rowYs = clusterSortedCoords(bgaVias.map((v) => v.y), 3.0);
  const colDiffs = [];
  for (let i = 0; i < colXs.length - 1; i++) colDiffs.push(colXs[i + 1] - colXs[i]);
  const rowDiffs = [];
  for (let i = 0; i < rowYs.length - 1; i++) rowDiffs.push(rowYs[i + 1] - rowYs[i]);
  const pitchX = r3(medianPositive(colDiffs) || 25.6);
  const pitchY = r3(medianPositive(rowDiffs) || 25.6);

  const bbox = {
    minX: colXs.length ? colXs[0] : 0,
    maxX: colXs.length ? colXs[colXs.length - 1] : 0,
    minY: rowYs.length ? rowYs[0] : 0,
    maxY: rowYs.length ? rowYs[rowYs.length - 1] : 0,
  };

  // Detect internal ball-free cavities/trenches & exact floating-point alley slots
  const verticalTrenches = [];
  const horizontalTrenches = [];
  const vAlleySlots = []; // exact floating-point X coordinates for vertical alleys
  const hAlleySlots = []; // exact floating-point Y coordinates for horizontal alleys

  const slotStep = trackWMil + minClrMil + 0.15;
  for (let i = 0; i < colXs.length - 1; i++) {
    const dx = colXs[i + 1] - colXs[i];
    if (dx >= 1.8 * pitchX) {
      verticalTrenches.push({ minX: r3(colXs[i] + viaRadiusMil + minClrMil), maxX: r3(colXs[i + 1] - viaRadiusMil - minClrMil), midX: r3((colXs[i] + colXs[i + 1]) / 2), widthMil: r3(dx) });
    }
    const usable = dx - 2 * viaRadiusMil - minClrMil;
    const cap = Math.max(0, Math.floor(usable / (trackWMil + minClrMil)));
    const mid = (colXs[i] + colXs[i + 1]) / 2;
    for (let m = 0; m < cap; m++) {
      vAlleySlots.push(r3(mid + (m - (cap - 1) / 2) * slotStep));
    }
  }
  for (let j = 0; j < rowYs.length - 1; j++) {
    const dy = rowYs[j + 1] - rowYs[j];
    if (dy >= 1.8 * pitchY) {
      horizontalTrenches.push({ minY: r3(rowYs[j] + viaRadiusMil + minClrMil), maxY: r3(rowYs[j + 1] - viaRadiusMil - minClrMil), midY: r3((rowYs[j] + rowYs[j + 1]) / 2), widthMil: r3(dy) });
    }
    const usable = dy - 2 * viaRadiusMil - minClrMil;
    const cap = Math.max(0, Math.floor(usable / (trackWMil + minClrMil)));
    const mid = (rowYs[j] + rowYs[j + 1]) / 2;
    for (let m = 0; m < cap; m++) {
      hAlleySlots.push(r3(mid + (m - (cap - 1) / 2) * slotStep));
    }
  }

  const hw = trackWMil / 2;
  const vClr = viaRadiusMil + hw + minClrMil;
  const ttClr = trackWMil + minClrMil;

  function isPathClearStatic(pts, ignoreNets) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const minX = Math.min(a.x, b.x) - vClr, maxX = Math.max(a.x, b.x) + vClr;
      const minY = Math.min(a.y, b.y) - vClr, maxY = Math.max(a.y, b.y) + vClr;
      for (const v of bgaVias) {
        if (ignoreNets.has(v.net)) continue;
        if (v.x < minX || v.x > maxX || v.y < minY || v.y > maxY) continue;
        const vr = (v.r ?? viaRadiusMil) + hw + minClrMil;
        if (ptSegDist(v.x, v.y, a.x, a.y, b.x, b.y) < vr) return false;
      }
      for (const box of keepoutBoxes) {
        if (segIntersectsBox(a.x, a.y, b.x, b.y, box, hw + 0.5)) return false;
      }
    }
    return true;
  }

  function pathsConflict(ptsA, ptsB, clr = ttClr) {
    for (let i = 0; i < ptsA.length - 1; i++) {
      const a1 = ptsA[i], a2 = ptsA[i + 1];
      for (let j = 0; j < ptsB.length - 1; j++) {
        const b1 = ptsB[j], b2 = ptsB[j + 1];
        if (segToSegDist(a1.x, a1.y, a2.x, a2.y, b1.x, b1.y, b2.x, b2.y) < clr) return true;
      }
    }
    return false;
  }

  function buildBoundaryTarget(v, dir) {
    if (dir === 'S') return { coord: r3(bbox.minY - perimeterMarginMil), side: 'S' };
    if (dir === 'N') return { coord: r3(bbox.maxY + perimeterMarginMil), side: 'N' };
    if (dir === 'W') return { coord: r3(bbox.minX - perimeterMarginMil), side: 'W' };
    if (dir === 'E') return { coord: r3(bbox.maxX + perimeterMarginMil), side: 'E' };
    if (dir === 'CAV_X' && verticalTrenches.length) {
      let best = verticalTrenches[0];
      for (const tr of verticalTrenches) if (Math.abs(tr.midX - v.x) < Math.abs(best.midX - v.x)) best = tr;
      return { coord: best.midX, side: v.x < best.midX ? 'CAV_E' : 'CAV_W', isCavity: true };
    }
    if (dir === 'CAV_Y' && horizontalTrenches.length) {
      let best = horizontalTrenches[0];
      for (const tr of horizontalTrenches) if (Math.abs(tr.midY - v.y) < Math.abs(best.midY - v.y)) best = tr;
      return { coord: best.midY, side: v.y < best.midY ? 'CAV_N' : 'CAV_S', isCavity: true };
    }
    return null;
  }

  function generateSeCandidates(net, v) {
    const tp = targetPoints[net] || null;
    const baseDirs = preferredDirs[net]
      ? [...preferredDirs[net]]
      : (() => {
          const all = ['S', 'N', 'W', 'E'];
          if (allowCavityEscape && verticalTrenches.length) all.push('CAV_X');
          if (allowCavityEscape && horizontalTrenches.length) all.push('CAV_Y');
          return all;
        })();
    if (allowCavityEscape) {
      if (verticalTrenches.length && !baseDirs.includes('CAV_X')) baseDirs.push('CAV_X');
      if (horizontalTrenches.length && !baseDirs.includes('CAV_Y')) baseDirs.push('CAV_Y');
    }

    const ignore = new Set([net]);
    const cands = [];
    const seenKey = new Set();
    const pushCand = (pts, dir, side) => {
      const clean = compressPolyline(pts);
      if (clean.length < 2) return;
      const key = clean.map((p) => `${p.x},${p.y}`).join(';');
      if (seenKey.has(key)) return;
      if (!isPathClearStatic(clean, ignore)) return;
      seenKey.add(key);
      const anchor = clean[clean.length - 1];
      let len = 0;
      for (let i = 0; i < clean.length - 1; i++) len += dist(clean[i].x, clean[i].y, clean[i + 1].x, clean[i + 1].y);
      const toDest = tp ? dist(anchor.x, anchor.y, tp.x, tp.y) : 0;
      const dirRank = baseDirs.indexOf(dir);
      const cost = len + toDest * 0.75 + (dirRank >= 0 ? dirRank * 18 : 60);
      cands.push({ pts: clean, anchor, dir, side, cost });
    };

    for (const dir of baseDirs) {
      const bt = buildBoundaryTarget(v, dir);
      if (!bt) continue;
      const isVert = dir === 'S' || dir === 'N' || dir === 'CAV_Y';
      const targetVal = bt.coord;
      if (isVert) {
        // 0-hop straight vertical
        pushCand([{ x: r3(v.x), y: r3(v.y) }, { x: r3(v.x), y: targetVal }], dir, bt.side);
        // 1-hop via nearby vertical alley slots (sorted by proximity to v.x)
        const nearV = vAlleySlots
          .filter((sx) => Math.abs(sx - v.x) <= 4.5 * pitchX)
          .sort((a, b) => Math.abs(a - v.x) - Math.abs(b - v.x));
        const signY = targetVal >= v.y ? 1 : -1;
        for (const sx of nearV) {
          const dx = Math.abs(sx - v.x);
          const p1 = { x: sx, y: r3(v.y + signY * dx) };
          if ((signY > 0 && p1.y <= targetVal) || (signY < 0 && p1.y >= targetVal)) {
            pushCand([{ x: r3(v.x), y: r3(v.y) }, p1, { x: sx, y: targetVal }], dir, bt.side);
          }
          // 2-hop via nearby horizontal alley to farther vertical alley
          const nearH = hAlleySlots.filter((sy) => Math.abs(sy - v.y) <= 2.2 * pitchY);
          for (const sy of nearH) {
            const dy = Math.abs(sy - v.y);
            const sxStep = sx >= v.x ? 1 : -1;
            const q1 = { x: r3(v.x + sxStep * dy), y: sy };
            const q2 = { x: sx, y: sy };
            if ((sxStep > 0 && q1.x <= sx) || (sxStep < 0 && q1.x >= sx)) {
              pushCand([{ x: r3(v.x), y: r3(v.y) }, q1, q2, { x: sx, y: targetVal }], dir, bt.side);
            }
          }
        }
      } else {
        // 0-hop straight horizontal
        pushCand([{ x: r3(v.x), y: r3(v.y) }, { x: targetVal, y: r3(v.y) }], dir, bt.side);
        const nearH = hAlleySlots
          .filter((sy) => Math.abs(sy - v.y) <= 4.5 * pitchY)
          .sort((a, b) => Math.abs(a - v.y) - Math.abs(b - v.y));
        const signX = targetVal >= v.x ? 1 : -1;
        for (const sy of nearH) {
          const dy = Math.abs(sy - v.y);
          const p1 = { x: r3(v.x + signX * dy), y: sy };
          if ((signX > 0 && p1.x <= targetVal) || (signX < 0 && p1.x >= targetVal)) {
            pushCand([{ x: r3(v.x), y: r3(v.y) }, p1, { x: targetVal, y: sy }], dir, bt.side);
          }
          const nearV = vAlleySlots.filter((sx) => Math.abs(sx - v.x) <= 2.2 * pitchX);
          for (const sx of nearV) {
            const dx = Math.abs(sx - v.x);
            const syStep = sy >= v.y ? 1 : -1;
            const q1 = { x: sx, y: r3(v.y + syStep * dx) };
            const q2 = { x: sx, y: sy };
            if ((syStep > 0 && q1.y <= sy) || (syStep < 0 && q1.y >= sy)) {
              pushCand([{ x: r3(v.x), y: r3(v.y) }, q1, q2, { x: targetVal, y: sy }], dir, bt.side);
            }
          }
        }
      }
    }
    cands.sort((a, b) => a.cost - b.cost);
    return cands.slice(0, 72);
  }

  // Group into atomic escape units (diffPairs first, then shallowest SE nets)
  const diffNetSet = new Set();
  const units = [];
  const diffPitch = trackWMil + diffGapMil;

  for (const dp of diffPairs) {
    if (!targetSet.has(dp.pNet) || !targetSet.has(dp.nNet)) continue;
    const vp = viaByNet.get(dp.pNet), vn = viaByNet.get(dp.nNet);
    if (!vp || !vn) continue;
    diffNetSet.add(dp.pNet);
    diffNetSet.add(dp.nNet);
    const pCands = generateSeCandidates(dp.pNet, vp);
    const nCands = generateSeCandidates(dp.nNet, vn);
    const pairedCands = [];
    for (const pc of pCands.slice(0, 24)) {
      for (const nc of nCands.slice(0, 24)) {
        if (pc.side !== nc.side) continue;
        if (pathsConflict(pc.pts, nc.pts, ttClr)) continue;
        const anchorSep = dist(pc.anchor.x, pc.anchor.y, nc.anchor.x, nc.anchor.y);
        if (anchorSep > Math.max(pitchX, pitchY) * 1.6) continue;
        // Converge P and N just past perimeter to exact diffPitch spacing
        const isVert = pc.dir === 'S' || pc.dir === 'N' || pc.dir === 'CAV_Y';
        const midX = r3((pc.anchor.x + nc.anchor.x) / 2);
        const midY = r3((pc.anchor.y + nc.anchor.y) / 2);
        const ext = Math.max(8.0, Math.abs(anchorSep - diffPitch) / 2 + 4.0);
        let pA, nA, center;
        if (isVert) {
          const sy = pc.dir === 'N' || pc.side === 'CAV_N' ? 1 : -1;
          const pLeft = pc.anchor.x <= nc.anchor.x ? -1 : 1;
          pA = { x: r3(midX + pLeft * diffPitch / 2), y: r3(midY + sy * ext) };
          nA = { x: r3(midX - pLeft * diffPitch / 2), y: r3(midY + sy * ext) };
          center = { x: midX, y: r3(midY + sy * ext) };
        } else {
          const sx = pc.dir === 'E' || pc.side === 'CAV_E' ? 1 : -1;
          const pBot = pc.anchor.y <= nc.anchor.y ? -1 : 1;
          pA = { x: r3(midX + sx * ext), y: r3(midY + pBot * diffPitch / 2) };
          nA = { x: r3(midX + sx * ext), y: r3(midY - pBot * diffPitch / 2) };
          center = { x: r3(midX + sx * ext), y: midY };
        }
        const pFull = compressPolyline([...pc.pts, ...octiJoinPoints(pc.anchor, pA, !isVert).slice(1)]);
        const nFull = compressPolyline([...nc.pts, ...octiJoinPoints(nc.anchor, nA, !isVert).slice(1)]);
        if (!isPathClearStatic(pFull, new Set([dp.pNet])) || !isPathClearStatic(nFull, new Set([dp.nNet]))) continue;
        if (pathsConflict(pFull, nFull, ttClr - 0.15)) continue;
        pairedCands.push({
          pPts: pFull,
          nPts: nFull,
          pAnchor: pA,
          nAnchor: nA,
          center,
          dir: pc.dir,
          side: pc.side,
          cost: pc.cost + nc.cost + anchorSep * 2.0,
        });
      }
    }
    pairedCands.sort((a, b) => a.cost - b.cost);
    units.push({ kind: 'diff', name: dp.name, pNet: dp.pNet, nNet: dp.nNet, cands: pairedCands.slice(0, 36), depth: 0 });
  }

  for (const net of targetNets) {
    if (diffNetSet.has(net)) continue;
    const v = viaByNet.get(net);
    if (!v) continue;
    const depth = Math.min(v.x - bbox.minX, bbox.maxX - v.x, v.y - bbox.minY, bbox.maxY - v.y);
    units.push({ kind: 'se', net, cands: generateSeCandidates(net, v), depth });
  }

  // Sort: fewest candidates first (MRV heuristic), then shallowest depth
  units.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'diff' ? -1 : 1;
    if (a.cands.length !== b.cands.length) return a.cands.length - b.cands.length;
    return a.depth - b.depth;
  });

  const assigned = new Array(units.length).fill(null);
  const unitPaths = (u, c) => (u.kind === 'diff' ? [c.pPts, c.nPts] : [c.pts]);

  function conflictsWithAssigned(idx, cand) {
    const myPaths = unitPaths(units[idx], cand);
    const hits = [];
    for (let j = 0; j < units.length; j++) {
      if (j === idx || !assigned[j]) continue;
      const otherPaths = unitPaths(units[j], assigned[j]);
      let hit = false;
      for (const p1 of myPaths) {
        for (const p2 of otherPaths) {
          if (pathsConflict(p1, p2, ttClr)) { hit = true; break; }
        }
        if (hit) break;
      }
      if (hit) hits.push(j);
    }
    return hits;
  }

  // Greedy pass + bounded rip-up / swap backtracking
  const ripHistory = new Int32Array(units.length);
  for (let i = 0; i < units.length; i++) {
    for (const c of units[i].cands) {
      if (conflictsWithAssigned(i, c).length === 0) {
        assigned[i] = c;
        break;
      }
    }
  }

  for (let round = 0; round < maxBacktrackRounds; round++) {
    const missing = [];
    for (let i = 0; i < units.length; i++) if (!assigned[i] && units[i].cands.length > 0) missing.push(i);
    if (!missing.length) break;
    let improved = false;
    for (const idx of missing) {
      let bestCand = null, bestHits = null, bestScore = Infinity;
      for (const c of units[idx].cands) {
        const hits = conflictsWithAssigned(idx, c);
        if (hits.length === 0) {
          assigned[idx] = c;
          improved = true;
          bestCand = null;
          break;
        }
        if (hits.length <= 2) {
          const score = hits.reduce((s, h) => s + 10 + ripHistory[h] * 25, 0) + c.cost * 0.01;
          if (score < bestScore) { bestScore = score; bestCand = c; bestHits = hits; }
        }
      }
      if (bestCand && bestHits) {
        const saved = bestHits.map((h) => [h, assigned[h]]);
        for (const [h] of saved) assigned[h] = null;
        assigned[idx] = bestCand;
        let allReassigned = true;
        for (const [h] of saved) {
          let found = null;
          for (const hc of units[h].cands) {
            if (conflictsWithAssigned(h, hc).length === 0) { found = hc; break; }
          }
          if (found) assigned[h] = found;
          else { allReassigned = false; break; }
        }
        if (allReassigned) {
          improved = true;
        } else {
          // If 1-step swap failed, allow probabilistic rip-up of single blocker on earlier rounds
          if (round < maxBacktrackRounds / 2 && bestHits.length === 1) {
            ripHistory[bestHits[0]]++;
            improved = true;
          } else {
            assigned[idx] = null;
            for (const [h, prev] of saved) assigned[h] = prev;
          }
        }
      }
    }
    if (!improved) break;
  }

  // 3rd-tier fallback: exact floating-point Alley-Intersection Lattice Dijkstra for any remaining unrouted SE pins
  const latticeXs = [r3(bbox.minX - perimeterMarginMil), ...vAlleySlots, r3(bbox.maxX + perimeterMarginMil)];
  const latticeYs = [r3(bbox.minY - perimeterMarginMil), ...hAlleySlots, r3(bbox.maxY + perimeterMarginMil)];
  const LX = latticeXs.length, LY = latticeYs.length;
  function escapeViaAlleyLattice(net, v) {
    const ignore = new Set([net]);
    const assignedPaths = [];
    for (let j = 0; j < units.length; j++) {
      if (assigned[j]) assignedPaths.push(...unitPaths(units[j], assigned[j]));
    }
    const edgeFree = (a, b) => {
      if (!isPathClearStatic([a, b], ignore)) return false;
      for (const p2 of assignedPaths) {
        if (pathsConflict([a, b], p2, ttClr)) return false;
      }
      return true;
    };
    const tp = targetPoints[net] || null;
    const distArr = new Float32Array(LX * LY).fill(1e30);
    const prevArr = new Int32Array(LX * LY).fill(-1);
    const vis = new Uint8Array(LX * LY);
    const entryNodePt = new Map();
    const q = [];
    // Seed adjacent lattice intersections directly reachable from via v
    for (let ix = 0; ix < LX; ix++) {
      if (Math.abs(latticeXs[ix] - v.x) > 1.5 * pitchX) continue;
      for (let iy = 0; iy < LY; iy++) {
        if (Math.abs(latticeYs[iy] - v.y) > 1.5 * pitchY) continue;
        const pt = { x: latticeXs[ix], y: latticeYs[iy] };
        const seg = octiJoinPoints({ x: r3(v.x), y: r3(v.y) }, pt, false);
        let ok = true;
        for (let k = 0; k < seg.length - 1; k++) {
          if (!edgeFree(seg[k], seg[k + 1])) { ok = false; break; }
        }
        if (ok) {
          const nid = iy * LX + ix;
          const d0 = dist(v.x, v.y, pt.x, pt.y);
          distArr[nid] = d0;
          entryNodePt.set(nid, seg);
          q.push([d0, nid]);
        }
      }
    }
    const isBoundary = (ix, iy) => ix === 0 || ix === LX - 1 || iy === 0 || iy === LY - 1;
    let bestGoal = -1, bestScore = Infinity;
    while (q.length > 0) {
      let bi = 0;
      for (let i = 1; i < q.length; i++) if (q[i][0] < q[bi][0]) bi = i;
      const [dCur, u] = q.splice(bi, 1)[0];
      if (vis[u]) continue;
      vis[u] = 1;
      const ix = u % LX, iy = (u - ix) / LX;
      if (isBoundary(ix, iy)) {
        const pt = { x: latticeXs[ix], y: latticeYs[iy] };
        const sc = dCur + (tp ? dist(pt.x, pt.y, tp.x, tp.y) * 0.6 : 0);
        if (sc < bestScore) { bestScore = sc; bestGoal = u; }
        continue;
      }
      const uPt = { x: latticeXs[ix], y: latticeYs[iy] };
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = ix + dx, ny = iy + dy;
        if (nx < 0 || nx >= LX || ny < 0 || ny >= LY) continue;
        const nid = ny * LX + nx;
        if (vis[nid]) continue;
        const nPt = { x: latticeXs[nx], y: latticeYs[ny] };
        if (!edgeFree(uPt, nPt)) continue;
        const nd = dCur + dist(uPt.x, uPt.y, nPt.x, nPt.y);
        if (nd < distArr[nid]) {
          distArr[nid] = nd;
          prevArr[nid] = u;
          q.push([nd, nid]);
        }
      }
    }
    if (bestGoal === -1) return null;
    const chain = [];
    for (let cur = bestGoal; cur !== -1; cur = prevArr[cur]) chain.push(cur);
    chain.reverse();
    const startSeg = entryNodePt.get(chain[0]) || [{ x: r3(v.x), y: r3(v.y) }];
    const pts = [...startSeg];
    for (let i = 1; i < chain.length; i++) {
      const ix = chain[i] % LX, iy = (chain[i] - ix) / LX;
      pts.push({ x: latticeXs[ix], y: latticeYs[iy] });
    }
    const clean = compressPolyline(pts);
    const anchor = clean[clean.length - 1];
    const gx = bestGoal % LX, gy = (bestGoal - gx) / LX;
    const dir = gy === 0 ? 'S' : (gy === LY - 1 ? 'N' : (gx === 0 ? 'W' : 'E'));
    return { pts: clean, anchor, dir, side: dir, cost: bestScore };
  }

  for (let i = 0; i < units.length; i++) {
    if (!assigned[i] && units[i].kind === 'se') {
      const v = viaByNet.get(units[i].net);
      if (v) {
        const lat = escapeViaAlleyLattice(units[i].net, v);
        if (lat) assigned[i] = lat;
      }
    }
  }

  const escapes = {};
  const diffAnchors = {};
  const unrouted = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i], c = assigned[i];
    if (u.kind === 'diff') {
      if (c) {
        escapes[u.pNet] = { pts: c.pPts, anchor: c.pAnchor, dir: c.dir, side: c.side, ok: true };
        escapes[u.nNet] = { pts: c.nPts, anchor: c.nAnchor, dir: c.dir, side: c.side, ok: true };
        diffAnchors[u.name] = { center: c.center, pAnchor: c.pAnchor, nAnchor: c.nAnchor, pPts: c.pPts, nPts: c.nPts, dir: c.dir, side: c.side, ok: true };
      } else {
        unrouted.push(u.pNet, u.nNet);
        escapes[u.pNet] = { pts: [], anchor: null, dir: null, side: null, ok: false };
        escapes[u.nNet] = { pts: [], anchor: null, dir: null, side: null, ok: false };
        diffAnchors[u.name] = { ok: false };
      }
    } else {
      if (c) {
        escapes[u.net] = { pts: c.pts, anchor: c.anchor, dir: c.dir, side: c.side, ok: true };
      } else {
        unrouted.push(u.net);
        escapes[u.net] = { pts: [], anchor: null, dir: null, side: null, ok: false };
      }
    }
  }

  return {
    escapes,
    diffAnchors,
    geometry: { bbox, pitchX, pitchY, colXs, rowYs, verticalTrenches, horizontalTrenches, vAlleySlots, hAlleySlots },
    unrouted,
    ok: unrouted.length === 0,
  };
}

// ============================================================================
// 7. GRAPH-THEORY PLANAR LAYER SPLIT, SWAPPABLE-PIN UNCROSSING & ORDERING
// ============================================================================

export function planPlanarLayerSplitAndOrder({
  connections = [],
  diffPairs = [],
  swappableGroups = [],
  layers = [16, 19],
  maxLayerImbalance = 0.25,
  maxGroupShare = 0.65,
  groupCohesionWeight = 0.6,
  balanceGroupTag = null,
  spineCoord = null,
  restarts = 24,
}) {
  // 0. Pre-partition intra-group swappable-pin uncrossing so crossing matrix reflects clean post-swap geometry
  const workingConns = connections.map((c) => ({ ...c }));
  const connByNet = new Map(workingConns.map((c) => [c.net, c]));
  for (const sg of swappableGroups) {
    const M = sg.nets ? sg.nets.length : 0;
    if (M < 2 || M > 8 || !sg.startPads || !sg.endPads || sg.startPads.length !== M || sg.endPads.length !== M) continue;
    let bestPerm = Array.from({ length: M }, (_, i) => i), bestScore = Infinity;
    const used = new Uint8Array(M), cur = new Array(M);
    const dfsPre = (d, curLen, curCross) => {
      if (curCross * 10000 + curLen >= bestScore) return;
      if (d === M) { bestScore = curCross * 10000 + curLen; bestPerm = [...cur]; return; }
      const s1 = sg.startPads[d];
      for (let k = 0; k < M; k++) {
        if (used[k]) continue;
        const e1 = sg.endPads[k];
        let addC = 0;
        for (let p = 0; p < d; p++) {
          const s2 = sg.startPads[p], e2 = sg.endPads[cur[p]];
          if (segsIntersect(s1.x, s1.y, e1.x, e1.y, s2.x, s2.y, e2.x, e2.y, 1e-4)) addC++;
        }
        used[k] = 1; cur[d] = k;
        dfsPre(d + 1, curLen + dist(s1.x, s1.y, e1.x, e1.y), curCross + addC);
        used[k] = 0;
      }
    };
    dfsPre(0, 0, 0);
    for (let i = 0; i < M; i++) {
      const c = connByNet.get(sg.nets[i]);
      if (c) c.end = sg.endPads[bestPerm[i]];
    }
  }
  const diffNetMap = new Map();
  for (const dp of diffPairs) {
    diffNetMap.set(dp.pNet, dp);
    diffNetMap.set(dp.nNet, dp);
  }

  // 1. Build atomic units (diff pairs merged into 1 unit so P/N always stay on the same layer)
  const units = [];
  const seenNets = new Set();
  for (const c of workingConns) {
    if (seenNets.has(c.net)) continue;
    const dp = diffNetMap.get(c.net);
    if (dp && connByNet.has(dp.pNet) && connByNet.has(dp.nNet)) {
      const cp = connByNet.get(dp.pNet), cn = connByNet.get(dp.nNet);
      seenNets.add(dp.pNet);
      seenNets.add(dp.nNet);
      units.push({
        id: dp.name,
        kind: 'diff',
        pNet: dp.pNet,
        nNet: dp.nNet,
        nets: [dp.pNet, dp.nNet],
        start: { x: r3((cp.start.x + cn.start.x) / 2), y: r3((cp.start.y + cn.start.y) / 2) },
        end: { x: r3((cp.end.x + cn.end.x) / 2), y: r3((cp.end.y + cn.end.y) / 2) },
        pStart: cp.start, nStart: cn.start, pEnd: cp.end, nEnd: cn.end,
        group: dp.group ?? cp.group ?? null,
        fixedLayer: cp.fixedLayer ?? cn.fixedLayer ?? null,
        isBalancedGroup: balanceGroupTag ? Boolean(balanceGroupTag(cp) || balanceGroupTag(cn)) : false,
        netCount: 2,
      });
    } else {
      seenNets.add(c.net);
      units.push({
        id: c.net,
        kind: 'se',
        net: c.net,
        nets: [c.net],
        start: c.start,
        end: c.end,
        group: c.group ?? null,
        fixedLayer: c.fixedLayer ?? null,
        isBalancedGroup: balanceGroupTag ? Boolean(balanceGroupTag(c)) : false,
        netCount: 1,
      });
    }
  }

  const N = units.length;
  const K = layers.length;

  // Compute global centroid for circular chord-crossing analysis
  let cx = 0, cy = 0;
  for (const u of units) { cx += u.start.x + u.end.x; cy += u.start.y + u.end.y; }
  if (N > 0) { cx /= 2 * N; cy /= 2 * N; }
  const ang = (pt) => {
    const a = Math.atan2(pt.y - cy, pt.x - cx);
    return a < 0 ? a + 2 * Math.PI : a;
  };
  const chords = units.map((u) => {
    const a1 = ang(u.start), a2 = ang(u.end);
    return a1 <= a2 ? [a1, a2] : [a2, a1];
  });

  // Compute global bounding span to distinguish compact spatial groups (e.g. a Byte bank) from wide-span buses
  const allEndXs = units.map((u) => u.end.x);
  const allEndYs = units.map((u) => u.end.y);
  const endSpan = N > 0
    ? Math.hypot(Math.max(...allEndXs) - Math.min(...allEndXs), Math.max(...allEndYs) - Math.min(...allEndYs))
    : 1;

  // Build weighted crossing conflict matrix W[i][j]
  const W = Array.from({ length: N }, () => new Float32Array(N));
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      let w = 0;
      const ui = units[i], uj = units[j];
      const sameGrp = ui.group && ui.group === uj.group;
      const endsClose = dist(ui.end.x, ui.end.y, uj.end.x, uj.end.y) <= 0.35 * endSpan;
      if (segsIntersect(ui.start.x, ui.start.y, ui.end.x, ui.end.y, uj.start.x, uj.start.y, uj.end.x, uj.end.y, 1e-4)) {
        w += (sameGrp && endsClose) ? 0.5 : 4.0;
      }
      const [a1, a2] = chords[i], [b1, b2] = chords[j];
      const interleave = (a1 < b1 && b1 < a2 && a2 < b2) || (b1 < a1 && a1 < b2 && b2 < a2);
      if (interleave) w += (sameGrp && endsClose) ? 0.25 : 2.0;
      // Co-locate non-crossing spatially compact same-group units (e.g. a Data Byte bank) on one layer
      if (sameGrp && endsClose && w <= 0.5) w -= groupCohesionWeight;
      W[i][j] = w;
      W[j][i] = w;
    }
  }

  // Deterministic PRNG for reproducible multi-start K-way crossing minimization
  let seed = 0x5f3759df;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const totalNets = units.reduce((s, u) => s + u.netCount, 0);
  const totalBalNets = units.reduce((s, u) => s + (u.isBalancedGroup ? u.netCount : 0), 0);

  function evalPartition(assign) {
    let crossCost = 0;
    const netCounts = new Array(K).fill(0);
    const balCounts = new Array(K).fill(0);
    for (let i = 0; i < N; i++) {
      const li = assign[i];
      netCounts[li] += units[i].netCount;
      if (units[i].isBalancedGroup) balCounts[li] += units[i].netCount;
      for (let j = i + 1; j < N; j++) {
        if (assign[j] === li) crossCost += W[i][j];
      }
    }
    let pen = 0;
    if (K === 2 && totalNets > 0) {
      const imb = Math.abs(netCounts[0] - netCounts[1]) / totalNets;
      if (imb > maxLayerImbalance) pen += (imb - maxLayerImbalance) * 2000;
    } else if (K > 2 && totalNets > 0) {
      const avg = totalNets / K;
      for (let l = 0; l < K; l++) {
        const imb = Math.abs(netCounts[l] - avg) / avg;
        if (imb > maxLayerImbalance) pen += (imb - maxLayerImbalance) * 1000;
      }
    }
    if (totalBalNets > 0) {
      for (let l = 0; l < K; l++) {
        const share = balCounts[l] / totalBalNets;
        if (share > maxGroupShare) pen += (share - maxGroupShare) * 2000;
      }
    }
    return crossCost + pen;
  }

  let bestAssign = new Int32Array(N);
  let bestObj = Infinity;

  for (let r = 0; r < restarts; r++) {
    const assign = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      const fl = units[i].fixedLayer;
      if (fl != null && layers.includes(fl)) assign[i] = layers.indexOf(fl);
      else assign[i] = r === 0 ? (i % K) : Math.floor(rand() * K);
    }
    let curObj = evalPartition(assign);
    // Single-move + group-move + pairwise-swap local search (Kernighan-Lin style)
    const compactGroups = [];
    const byGrp = new Map();
    for (let i = 0; i < N; i++) {
      const g = units[i].group;
      if (!g || units[i].fixedLayer != null) continue;
      if (!byGrp.has(g)) byGrp.set(g, []);
      byGrp.get(g).push(i);
    }
    for (const idxs of byGrp.values()) {
      if (idxs.length < 2) continue;
      const xs = idxs.map((i) => units[i].end.x), ys = idxs.map((i) => units[i].end.y);
      if (Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) <= 0.45 * endSpan) {
        compactGroups.push(idxs);
      }
    }

    let improved = true;
    for (let pass = 0; pass < 40 && improved; pass++) {
      improved = false;
      // Try atomic compact-group moves & pairwise compact-group swaps (escapes local minima!)
      const inCompactGroup = new Uint8Array(N);
      for (const grp of compactGroups) for (const i of grp) inCompactGroup[i] = 1;
      for (const grp of compactGroups) {
        const saved = grp.map((i) => assign[i]);
        let bestL = -1;
        for (let l = 0; l < K; l++) {
          for (const i of grp) assign[i] = l;
          const obj = evalPartition(assign);
          if (obj < curObj - 1e-6) { curObj = obj; bestL = l; improved = true; }
        }
        if (bestL >= 0) { for (const i of grp) assign[i] = bestL; }
        else { grp.forEach((i, k) => { assign[i] = saved[k]; }); }
      }
      if (K >= 2) {
        for (let ga = 0; ga < compactGroups.length; ga++) {
          for (let gb = ga + 1; gb < compactGroups.length; gb++) {
            const A = compactGroups[ga], B = compactGroups[gb];
            const la = assign[A[0]], lb = assign[B[0]];
            if (la === lb) continue;
            const sA = A.map((i) => assign[i]), sB = B.map((i) => assign[i]);
            for (const i of A) assign[i] = lb;
            for (const i of B) assign[i] = la;
            const obj = evalPartition(assign);
            if (obj < curObj - 1e-6) { curObj = obj; improved = true; }
            else {
              A.forEach((i, k) => { assign[i] = sA[k]; });
              B.forEach((i, k) => { assign[i] = sB[k]; });
            }
          }
        }
      }
      // Single-unit moves ONLY for non-compact (wide-span) units so compact lane banks stay whole!
      for (let i = 0; i < N; i++) {
        if (inCompactGroup[i]) continue;
        if (units[i].fixedLayer != null && layers.includes(units[i].fixedLayer)) continue;
        const orig = assign[i];
        let bestL = orig;
        for (let l = 0; l < K; l++) {
          if (l === orig) continue;
          assign[i] = l;
          const obj = evalPartition(assign);
          if (obj < curObj - 1e-6) { curObj = obj; bestL = l; improved = true; }
        }
        assign[i] = bestL;
      }
      if (!improved && K >= 2) {
        for (let i = 0; i < N; i++) {
          if (units[i].fixedLayer != null || inCompactGroup[i]) continue;
          for (let j = i + 1; j < N; j++) {
            if (units[j].fixedLayer != null || inCompactGroup[j] || assign[i] === assign[j]) continue;
            const li = assign[i], lj = assign[j];
            assign[i] = lj; assign[j] = li;
            const obj = evalPartition(assign);
            if (obj < curObj - 1e-6) { curObj = obj; improved = true; }
            else { assign[i] = li; assign[j] = lj; }
          }
        }
      }
    }
    if (curObj < bestObj) {
      bestObj = curObj;
      bestAssign = Int32Array.from(assign);
    }
  }

  const layerOfNet = {};
  for (let i = 0; i < N; i++) {
    const l = layers[bestAssign[i]];
    units[i].layer = l;
    for (const net of units[i].nets) layerOfNet[net] = l;
  }

  // 2. Exact swappable-pin permutation uncrossing (branch-and-bound for groups <= 8 pins)
  const pinSwaps = {};
  const terminalHookHints = [];
  for (const sg of swappableGroups) {
    const M = sg.nets ? sg.nets.length : 0;
    if (M < 2 || M > 8 || !sg.startPads || !sg.endPads || sg.startPads.length !== M || sg.endPads.length !== M) continue;
    const sgLayer = layerOfNet[sg.nets[0]];
    const fixedSameLayer = units.filter((u) => u.layer === sgLayer && !sg.nets.includes(u.net));

    const countPermCost = (perm) => {
      let cross = 0, lenSum = 0;
      for (let i = 0; i < M; i++) {
        const s1 = sg.startPads[i], e1 = sg.endPads[perm[i]];
        lenSum += dist(s1.x, s1.y, e1.x, e1.y);
        for (let j = i + 1; j < M; j++) {
          const s2 = sg.startPads[j], e2 = sg.endPads[perm[j]];
          if (segsIntersect(s1.x, s1.y, e1.x, e1.y, s2.x, s2.y, e2.x, e2.y, 1e-4)) cross++;
        }
        for (const fu of fixedSameLayer) {
          if (segsIntersect(s1.x, s1.y, e1.x, e1.y, fu.start.x, fu.start.y, fu.end.x, fu.end.y, 1e-4)) cross += 1.5;
        }
      }
      return { cross, score: cross * 10000 + lenSum };
    };

    const idPerm = Array.from({ length: M }, (_, i) => i);
    const before = countPermCost(idPerm);
    let bestPerm = idPerm, bestScore = before.score, bestCross = before.cross;
    const used = new Uint8Array(M);
    const cur = new Array(M);

    const dfs = (depth, curLen, curCross) => {
      if (curCross * 10000 + curLen >= bestScore) return;
      if (depth === M) {
        bestScore = curCross * 10000 + curLen;
        bestCross = curCross;
        bestPerm = [...cur];
        return;
      }
      const s1 = sg.startPads[depth];
      for (let k = 0; k < M; k++) {
        if (used[k]) continue;
        const e1 = sg.endPads[k];
        let addCross = 0;
        for (let prev = 0; prev < depth; prev++) {
          const s2 = sg.startPads[prev], e2 = sg.endPads[cur[prev]];
          if (segsIntersect(s1.x, s1.y, e1.x, e1.y, s2.x, s2.y, e2.x, e2.y, 1e-4)) addCross++;
        }
        for (const fu of fixedSameLayer) {
          if (segsIntersect(s1.x, s1.y, e1.x, e1.y, fu.start.x, fu.start.y, fu.end.x, fu.end.y, 1e-4)) addCross += 1.5;
        }
        const addLen = dist(s1.x, s1.y, e1.x, e1.y);
        used[k] = 1;
        cur[depth] = k;
        dfs(depth + 1, curLen + addLen, curCross + addCross);
        used[k] = 0;
      }
    };
    dfs(0, 0, 0);

    const mapping = {};
    for (let i = 0; i < M; i++) {
      mapping[sg.nets[i]] = { startPad: sg.startPads[i], assignedEndPad: sg.endPads[bestPerm[i]], endIndex: bestPerm[i] };
      const u = units.find((x) => x.net === sg.nets[i]);
      if (u) u.end = sg.endPads[bestPerm[i]];
    }
    pinSwaps[sg.group || `group_${Object.keys(pinSwaps).length}`] = {
      mapping,
      crossingsBefore: before.cross,
      crossingsAfter: bestCross,
    };
  }

  // Detect any remaining fixed-pin crossings and emit terminalHookHints
  for (const l of layers) {
    const lu = units.filter((u) => u.layer === l);
    for (let i = 0; i < lu.length; i++) {
      for (let j = i + 1; j < lu.length; j++) {
        const a = lu[i], b = lu[j];
        if (segsIntersect(a.start.x, a.start.y, a.end.x, a.end.y, b.start.x, b.start.y, b.end.x, b.end.y, 1e-4)) {
          if (a.kind === 'diff' || b.kind === 'diff') {
            const se = a.kind === 'diff' ? b : a;
            const df = a.kind === 'diff' ? a : b;
            terminalHookHints.push({
              layer: l,
              net: se.id,
              aroundDiff: df.id,
              aroundPoint: df.end,
              suggestion: 'end-around-terminal-via-hook',
            });
          }
        }
      }
    }
  }

  // 3. Law-5 Center-Split Planar Wavefront Order per layer
  const allXs = units.flatMap((u) => [u.start.x, u.end.x]).sort((a, b) => a - b);
  const autoSpineX = spineCoord != null ? spineCoord : (allXs.length ? allXs[allXs.length >> 1] : 0);

  const layerUnits = {};
  const perLayerCounts = {};
  const perLayerBal = {};
  let totalIntraLayerCrossings = 0;

  for (const l of layers) {
    const lu = units.filter((u) => u.layer === l);
    perLayerCounts[l] = lu.reduce((s, u) => s + u.netCount, 0);
    perLayerBal[l] = lu.reduce((s, u) => s + (u.isBalancedGroup ? u.netCount : 0), 0);
    for (let i = 0; i < lu.length; i++) {
      for (let j = i + 1; j < lu.length; j++) {
        if (segsIntersect(lu[i].start.x, lu[i].start.y, lu[i].end.x, lu[i].end.y, lu[j].start.x, lu[j].start.y, lu[j].end.x, lu[j].end.y, 1e-4)) {
          totalIntraLayerCrossings++;
        }
      }
    }
    // Center-split: distance from spine ascending, then shorter Manhattan span first (inner-to-outer!)
    lu.sort((a, b) => {
      const midA = (a.start.x + a.end.x) / 2;
      const midB = (b.start.x + b.end.x) / 2;
      const da = Math.abs(midA - autoSpineX);
      const db = Math.abs(midB - autoSpineX);
      const spanA = Math.abs(a.end.x - a.start.x) + Math.abs(a.end.y - a.start.y);
      const spanB = Math.abs(b.end.x - b.start.x) + Math.abs(b.end.y - b.start.y);
      return (da * 0.6 + spanA * 0.4) - (db * 0.6 + spanB * 0.4);
    });
    layerUnits[l] = lu;
  }

  const countVals = Object.values(perLayerCounts);
  const imbalanceRatio = countVals.length >= 2 && totalNets > 0
    ? r3((Math.max(...countVals) - Math.min(...countVals)) / totalNets)
    : 0;
  const balanceGroupMaxShare = totalBalNets > 0
    ? r3(Math.max(...Object.values(perLayerBal)) / totalBalNets)
    : 0;

  return {
    layerOfNet,
    layerUnits,
    pinSwaps,
    terminalHookHints,
    metrics: {
      totalIntraLayerCrossings,
      perLayerCounts,
      imbalanceRatio,
      balanceGroupMaxShare,
      spineX: r3(autoSpineX),
    },
  };
}

// ============================================================================
// 8. SINGLE-LAYER 2D CONTINUOUS OBSTACLE-FIELD WAVEFRONT & INLINE TUNER
// ============================================================================

class FastMinHeap {
  constructor(cap = 65536) {
    this.f = new Float32Array(cap);
    this.idx = new Int32Array(cap);
    this.n = 0;
  }
  reset() { this.n = 0; }
  push(fv, iv) {
    if (this.n >= this.f.length) {
      const nf = new Float32Array(this.f.length * 2); nf.set(this.f); this.f = nf;
      const ni = new Int32Array(this.idx.length * 2); ni.set(this.idx); this.idx = ni;
    }
    let i = this.n++;
    this.f[i] = fv;
    this.idx[i] = iv;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[p] <= this.f[i]) break;
      const tf = this.f[p]; this.f[p] = this.f[i]; this.f[i] = tf;
      const ti = this.idx[p]; this.idx[p] = this.idx[i]; this.idx[i] = ti;
      i = p;
    }
  }
  pop() {
    const top = this.idx[0];
    const last = --this.n;
    if (last > 0) {
      this.f[0] = this.f[last];
      this.idx[0] = this.idx[last];
      let i = 0;
      while (true) {
        const l = (i << 1) + 1, r = l + 1;
        let s = i;
        if (l < last && this.f[l] < this.f[s]) s = l;
        if (r < last && this.f[r] < this.f[s]) s = r;
        if (s === i) break;
        const tf = this.f[i]; this.f[i] = this.f[s]; this.f[s] = tf;
        const ti = this.idx[i]; this.idx[i] = this.idx[s]; this.idx[s] = ti;
        i = s;
      }
    }
    return top;
  }
}

export function routePlanarWavefront({
  layer = 16,
  units = [],
  vias = [],
  pads = [],
  keepoutBoxes = [],
  bgaKeepoutBoxes = [],
  envelope,
  trackWMil = 3.5,
  diffGapMil = 4.5,
  minClrMil = 4.10,
  sameNetClrMil = 3.60,
  gridStepMil = 2.0,
  baseArcRadiusMil = 10.5,
  wallHugWeight = 0.25,
  tuneDomains = {},
  enableSoftNegotiation = true,
  maxPathFinderIters = 120,
  preCommittedPrims = [],
}) {
  if (!envelope) throw new Error('routePlanarWavefront requires envelope { minX, maxX, minY, maxY }');
  const STEP = gridStepMil;
  const GX0 = envelope.minX, GY0 = envelope.minY;
  const GW = Math.ceil((envelope.maxX - envelope.minX) / STEP) + 1;
  const GH = Math.ceil((envelope.maxY - envelope.minY) / STEP) + 1;
  const GSIZE = GW * GH;
  const toGx = (x) => Math.max(0, Math.min(GW - 1, Math.round((x - GX0) / STEP)));
  const toGy = (y) => Math.max(0, Math.min(GH - 1, Math.round((y - GY0) / STEP)));
  const gxToX = (gx) => GX0 + gx * STEP;
  const gyToY = (gy) => GY0 + gy * STEP;

  const hwSE = trackWMil / 2;
  const diffHalfPitch = (trackWMil + diffGapMil) / 2;
  const seHaloMil = trackWMil + minClrMil + 0.45;
  const diffHaloMil = diffHalfPitch + hwSE + minClrMil + 0.55;

  // Static obstacles: keepouts + pads + vias
  const staticBlock = new Uint8Array(GSIZE);
  const viaCountSE = new Uint16Array(GSIZE);
  const viaCountDiff = new Uint16Array(GSIZE);
  const wallNear = new Uint8Array(GSIZE);

  function markBox(arr, box, pad, val = 1) {
    const x0 = Math.max(0, Math.floor((box.minX - pad - GX0) / STEP));
    const x1 = Math.min(GW - 1, Math.ceil((box.maxX + pad - GX0) / STEP));
    const y0 = Math.max(0, Math.floor((box.minY - pad - GY0) / STEP));
    const y1 = Math.min(GH - 1, Math.ceil((box.maxY + pad - GY0) / STEP));
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * GW;
      for (let gx = x0; gx <= x1; gx++) arr[row + gx] = val;
    }
  }
  function addDisk(arr, cx, cy, rad, delta) {
    const x0 = Math.max(0, Math.floor((cx - rad - GX0) / STEP));
    const x1 = Math.min(GW - 1, Math.ceil((cx + rad - GX0) / STEP));
    const y0 = Math.max(0, Math.floor((cy - rad - GY0) / STEP));
    const y1 = Math.min(GH - 1, Math.ceil((cy + rad - GY0) / STEP));
    const r2 = rad * rad;
    for (let gy = y0; gy <= y1; gy++) {
      const dy = gyToY(gy) - cy, row = gy * GW;
      for (let gx = x0; gx <= x1; gx++) {
        const dx = gxToX(gx) - cx;
        if (dx * dx + dy * dy <= r2) arr[row + gx] += delta;
      }
    }
  }

  for (const box of keepoutBoxes) markBox(staticBlock, box, hwSE + minClrMil * 0.5, 1);
  for (const p of pads) {
    if (p.layer != null && p.layer !== layer && p.layer !== 11) continue;
    const rx = (p.rx ?? (p.width ? p.width / 2 : 7.0)) + hwSE + minClrMil;
    const ry = (p.ry ?? (p.height ? p.height / 2 : 7.0)) + hwSE + minClrMil;
    markBox(staticBlock, { minX: p.x - rx, maxX: p.x + rx, minY: p.y - ry, maxY: p.y + ry }, 0, 1);
  }
  const viasByNet = new Map();
  for (const v of vias) {
    const vr = v.r ?? 5.0;
    addDisk(viaCountSE, v.x, v.y, vr + hwSE + minClrMil, 1);
    addDisk(viaCountDiff, v.x, v.y, vr + diffHalfPitch + hwSE + minClrMil, 1);
    if (v.net) {
      if (!viasByNet.has(v.net)) viasByNet.set(v.net, []);
      viasByNet.get(v.net).push(v);
    }
  }

  // Committed exact segments for continuous checkClearance & post-arc rasterization
  const committedSegs = []; // { x1, y1, x2, y2, hw, net }
  const committedGrid = new Uint16Array(GSIZE);
  const preCommittedGrid = new Uint16Array(GSIZE);
  const preCommittedSegs = [];

  function samplePrimToSegs(p) {
    const out = [];
    const hw = (p.width ?? trackWMil) / 2;
    if (p.kind === 'Arc') {
      const pts = sampleArc(p, 8);
      for (let i = 0; i < pts.length - 1; i++) {
        out.push({ x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], hw, net: p.net });
      }
    } else {
      out.push({ x1: p.startX, y1: p.startY, x2: p.endX, y2: p.endY, hw, net: p.net });
    }
    return out;
  }

  function rasterizeSegs(segs, arr, extraPad, delta = 1) {
    for (const s of segs) {
      const rad = s.hw + extraPad;
      const x0 = Math.max(0, Math.floor((Math.min(s.x1, s.x2) - rad - GX0) / STEP));
      const x1 = Math.min(GW - 1, Math.ceil((Math.max(s.x1, s.x2) + rad - GX0) / STEP));
      const y0 = Math.max(0, Math.floor((Math.min(s.y1, s.y2) - rad - GY0) / STEP));
      const y1 = Math.min(GH - 1, Math.ceil((Math.max(s.y1, s.y2) + rad - GY0) / STEP));
      for (let gy = y0; gy <= y1; gy++) {
        const py = gyToY(gy), row = gy * GW;
        for (let gx = x0; gx <= x1; gx++) {
          const px = gxToX(gx);
          const d = ptSegDist(px, py, s.x1, s.y1, s.x2, s.y2);
          if (d <= rad) arr[row + gx] += delta;
          else if (delta > 0 && d <= rad + STEP * 2.5) wallNear[row + gx] = 1;
        }
      }
    }
  }

  function isSegClearContinuous(ax, ay, bx, by, ignoreNets, extraHW = hwSE) {
    for (const box of keepoutBoxes) {
      if (segIntersectsBox(ax, ay, bx, by, box, extraHW + 0.5)) return false;
    }
    const padV = extraHW + minClrMil;
    for (const v of vias) {
      if (ignoreNets.has(v.net)) continue;
      const vr = (v.r ?? 5.0) + padV;
      if (ptSegDist(v.x, v.y, ax, ay, bx, by) < vr) return false;
    }
    for (const p of pads) {
      if (ignoreNets.has(p.net)) continue;
      if (p.layer != null && p.layer !== layer && p.layer !== 11) continue;
      if (segToPadEdgeDist(ax, ay, bx, by, p) < padV) return false;
    }
    for (const s of committedSegs) {
      if (ignoreNets.has(s.net)) continue;
      if (segToSegDist(ax, ay, bx, by, s.x1, s.y1, s.x2, s.y2) < extraHW + s.hw + minClrMil) return false;
    }
    return true;
  }

  function isPrimClearContinuous(prim, ignoreNets) {
    const segs = samplePrimToSegs(prim);
    for (const s of segs) {
      if (!isSegClearContinuous(s.x1, s.y1, s.x2, s.y2, ignoreNets, s.hw)) return false;
    }
    return true;
  }

  function isPolyClearContinuous(poly, ignoreNets, extraHW = hwSE) {
    for (let i = 0; i < poly.length - 1; i++) {
      if (!isSegClearContinuous(poly[i].x, poly[i].y, poly[i + 1].x, poly[i + 1].y, ignoreNets, extraHW)) return false;
    }
    return true;
  }

  // Clean 4-step polyline pipeline: stringPull -> collapseShort -> 45-deg bevel -> fitConcentric45Arcs + self-pinch cleanup
  function buildCleanSePrims(rawPts, net, ignoreNets) {
    let pts = stringPullOctilinear(rawPts, (poly) => isPolyClearContinuous(poly, ignoreNets, hwSE));
    pts = collapseShortSegments(pts, { minSegMil: 10.5 });
    for (const rTry of [baseArcRadiusMil, 10.0, 8.5, 6.5]) {
      const fitted = fitConcentric45Arcs(pts, {
        layer,
        net,
        widthMil: trackWMil,
        radiusMil: rTry,
        isPrimSafeFn: (p) => isPrimClearContinuous(p, ignoreNets),
      });
      if (checkClearance(fitted.prims, [], [], { minClrMil, sameNetClrMil }).ok) return fitted.prims;
    }
    // Greedy vertex drop if any micro-pinch remains
    let cur = [...pts];
    for (let pass = 0; pass < 6 && cur.length > 3; pass++) {
      let dropped = false;
      for (let i = 1; i < cur.length - 1; i++) {
        const cand = [...cur.slice(0, i), ...cur.slice(i + 1)];
        const f = fitConcentric45Arcs(cand, { layer, net, widthMil: trackWMil, radiusMil: baseArcRadiusMil });
        if (checkClearance(f.prims, [], [], { minClrMil, sameNetClrMil }).ok && f.prims.every((p) => isPrimClearContinuous(p, ignoreNets))) {
          cur = cand;
          dropped = true;
          break;
        }
      }
      if (!dropped) break;
    }
    return fitConcentric45Arcs(cur, { layer, net, widthMil: trackWMil, radiusMil: baseArcRadiusMil }).prims;
  }

  // 8-direction octilinear 2D A*
  const DIRS = [
    [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  const gScore = new Float32Array(GSIZE);
  const parentArr = new Int32Array(GSIZE);
  const closedArr = new Uint8Array(GSIZE);
  const heap = new FastMinHeap(65536);

  function astar2D(startPt, endPt, { isDiff = false, ignoreNets, useCounts = null, histArr = null, presentPen = 0, corridorBounds = null, blockBga = false, extraBlock = null } = {}) {
    const toggledVias = [];
    for (const n of ignoreNets) {
      for (const v of (viasByNet.get(n) || [])) {
        const vr = v.r ?? 5.0;
        addDisk(viaCountSE, v.x, v.y, vr + hwSE + minClrMil, -1);
        addDisk(viaCountDiff, v.x, v.y, vr + diffHalfPitch + hwSE + minClrMil, -1);
        toggledVias.push(v);
      }
    }

    const sx = toGx(startPt.x), sy = toGy(startPt.y);
    const ex = toGx(endPt.x), ey = toGy(endPt.y);
    const sIdx = sy * GW + sx, eIdx = ey * GW + ex;

    gScore.fill(1e30);
    closedArr.fill(0);
    parentArr.fill(-1);
    heap.reset();
    gScore[sIdx] = 0;
    const hVal = (gx, gy) => {
      const dx = Math.abs(gx - ex), dy = Math.abs(gy - ey);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };
    heap.push(hVal(sx, sy), sIdx);

    const vArr = isDiff ? viaCountDiff : viaCountSE;
    const bMinGx = corridorBounds ? toGx(corridorBounds.minX) : 0;
    const bMaxGx = corridorBounds ? toGx(corridorBounds.maxX) : GW - 1;
    const bMinGy = corridorBounds ? toGy(corridorBounds.minY) : 0;
    const bMaxGy = corridorBounds ? toGy(corridorBounds.maxY) : GH - 1;

    let found = false;
    while (heap.n > 0) {
      const u = heap.pop();
      if (closedArr[u]) continue;
      closedArr[u] = 1;
      if (u === eIdx) { found = true; break; }
      const ux = u % GW, uy = (u - ux) / GW;
      const gu = gScore[u];
      for (let d = 0; d < 8; d++) {
        const nx = ux + DIRS[d][0], ny = uy + DIRS[d][1];
        if (nx < bMinGx || nx > bMaxGx || ny < bMinGy || ny > bMaxGy) continue;
        const ni = ny * GW + nx;
        if (closedArr[ni]) continue;
        if (ni !== eIdx && ni !== sIdx) {
          if (staticBlock[ni] || vArr[ni] > 0 || committedGrid[ni] > 0 || (extraBlock && extraBlock[ni] > 0)) continue;
          if (blockBga && bgaKeepoutBoxes.length) {
            const px = gxToX(nx), py = gyToY(ny);
            let inB = false;
            for (const b of bgaKeepoutBoxes) {
              if (px >= b.minX && px <= b.maxX && py >= b.minY && py <= b.maxY) { inB = true; break; }
            }
            if (inB) continue;
          }
        }
        let stepCost = DIRS[d][2];
        if (wallHugWeight > 0 && wallNear[ni]) stepCost *= (1 - wallHugWeight);
        if (useCounts && presentPen > 0 && useCounts[ni] > 0) {
          stepCost += presentPen * useCounts[ni] * (1 + (histArr ? histArr[ni] : 0));
        }
        const ng = gu + stepCost;
        if (ng < gScore[ni]) {
          gScore[ni] = ng;
          parentArr[ni] = u;
          heap.push(ng + hVal(nx, ny) * 1.05, ni);
        }
      }
    }

    for (const v of toggledVias) {
      const vr = v.r ?? 5.0;
      addDisk(viaCountSE, v.x, v.y, vr + hwSE + minClrMil, 1);
      addDisk(viaCountDiff, v.x, v.y, vr + diffHalfPitch + hwSE + minClrMil, 1);
    }

    if (!found) return null;
    const indices = [];
    for (let cur = eIdx; cur !== -1; cur = parentArr[cur]) indices.push(cur);
    indices.reverse();
    const pts = [{ x: r3(startPt.x), y: r3(startPt.y) }];
    for (let i = 1; i < indices.length - 1; i++) {
      const gx = indices[i] % GW, gy = (indices[i] - gx) / GW;
      pts.push({ x: r3(gxToX(gx)), y: r3(gyToY(gy)) });
    }
    pts.push({ x: r3(endPt.x), y: r3(endPt.y) });
    return { pts: compressPolyline(pts), indices };
  }

  function commitUnitPrims(unit, unitPrims) {
    const allS = [];
    for (const p of unitPrims) allS.push(...samplePrimToSegs(p));
    committedSegs.push(...allS);
    rasterizeSegs(allS, committedGrid, hwSE + minClrMil + 0.35, 1);
  }

  const byNet = {};
  const deferredUnits = [];

  for (const p of preCommittedPrims || []) {
    const segs = samplePrimToSegs(p);
    preCommittedSegs.push(...segs);
    committedSegs.push(...segs);
    rasterizeSegs(segs, preCommittedGrid, hwSE + minClrMil + 0.35, 1);
    rasterizeSegs(segs, committedGrid, hwSE + minClrMil + 0.35, 1);
  }

  // Pre-register every unit's floating-point BGA escape segments so NO corridor net routes across another net's escape stubs!
  const escapeSegsByUnit = units.map((u) => {
    const segs = [];
    const addPts = (pts, net) => {
      if (!pts || pts.length < 2) return;
      for (let i = 0; i < pts.length - 1; i++) {
        segs.push({ x1: pts[i].x, y1: pts[i].y, x2: pts[i + 1].x, y2: pts[i + 1].y, hw: hwSE, net });
      }
    };
    if (u.kind === 'diff') {
      addPts(u.pEscapeStartPts, u.pNet);
      addPts(u.pEscapeEndPts, u.pNet);
      addPts(u.nEscapeStartPts, u.nNet);
      addPts(u.nEscapeEndPts, u.nNet);
    } else {
      addPts(u.escapeStartPts, u.net);
      addPts(u.escapeEndPts, u.net);
    }
    return segs;
  });
  const escapeBlockGrid = new Uint16Array(GSIZE);
  for (const segs of escapeSegsByUnit) {
    if (segs.length) rasterizeSegs(segs, escapeBlockGrid, hwSE + minClrMil, 1);
  }

  // Phase 1: Law-6 Sequential Wavefront + Post-Arc Commit
  for (let ui = 0; ui < units.length; ui++) {
    const u = units[ui];
    const isDiff = u.kind === 'diff';
    const ignoreNets = new Set(isDiff ? [u.pNet, u.nNet] : [u.net]);
    const hasEscapes = isDiff ? (u.pEscapeStartPts?.length >= 2 && u.pEscapeEndPts?.length >= 2) : (u.escapeStartPts?.length >= 2 && u.escapeEndPts?.length >= 2);
    const startPt = u.start;
    const endPt = u.end;
    if (escapeSegsByUnit[ui].length) rasterizeSegs(escapeSegsByUnit[ui], escapeBlockGrid, hwSE + minClrMil, -1);
    const res = astar2D(startPt, endPt, { isDiff, ignoreNets, corridorBounds: u.corridorBounds || null, blockBga: false, extraBlock: escapeBlockGrid });
    if (escapeSegsByUnit[ui].length) rasterizeSegs(escapeSegsByUnit[ui], escapeBlockGrid, hwSE + minClrMil, 1);
    if (!res) {
      deferredUnits.push(u);
      continue;
    }

    if (isDiff) {
      const pulled = stringPullOctilinear(res.pts, (poly) => isPolyClearContinuous(poly, ignoreNets, diffHalfPitch + hwSE));
      const collapsed = collapseShortSegments(pulled, { minSegMil: 11.0 });
      const exp = expandDiffRibbon(collapsed, {
        layer,
        pNet: u.pNet,
        nNet: u.nNet,
        widthMil: u.widthMil ?? trackWMil,
        gapMil: u.diffGapMil ?? diffGapMil,
        baseRadiusMil: baseArcRadiusMil,
        targetSkewMm: 0.04,
      });
      let pPrims = exp.pPrims, nPrims = exp.nPrims;
      if (u.pEscapeStartPts?.length >= 2) {
        const sLead = buildCleanSePrims([...u.pEscapeStartPts, { x: pPrims[0].startX, y: pPrims[0].startY }], u.pNet, ignoreNets);
        const eLead = buildCleanSePrims([{ x: pPrims[pPrims.length - 1].endX, y: pPrims[pPrims.length - 1].endY }, ...[...u.pEscapeEndPts].reverse()], u.pNet, ignoreNets);
        pPrims = [...sLead, ...pPrims, ...eLead];
      }
      if (u.nEscapeStartPts?.length >= 2) {
        const sLead = buildCleanSePrims([...u.nEscapeStartPts, { x: nPrims[0].startX, y: nPrims[0].startY }], u.nNet, ignoreNets);
        const eLead = buildCleanSePrims([{ x: nPrims[nPrims.length - 1].endX, y: nPrims[nPrims.length - 1].endY }, ...[...u.nEscapeEndPts].reverse()], u.nNet, ignoreNets);
        nPrims = [...sLead, ...nPrims, ...eLead];
      }
      byNet[u.pNet] = { prims: pPrims, lenMm: +(polyArcLengthMil(pPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
      byNet[u.nNet] = { prims: nPrims, lenMm: +(polyArcLengthMil(nPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
      commitUnitPrims(u, [...pPrims, ...nPrims]);
    } else {
      const fullRaw = hasEscapes
        ? [...u.escapeStartPts.slice(0, -1), ...res.pts, ...[...u.escapeEndPts].reverse().slice(1)]
        : res.pts;
      const prims = buildCleanSePrims(fullRaw, u.net, ignoreNets);
      byNet[u.net] = { prims, lenMm: +(polyArcLengthMil(prims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
      commitUnitPrims(u, prims);
    }
  }

  // Phase 2: Focused Soft-Start Negotiated PathFinder if any unit deferred or excessively detoured
  const unrouted = [];
  let hasExcessiveDetour = false;
  for (const u of units) {
    const netKey = u.kind === 'diff' ? u.pNet : u.net;
    const rec = byNet[netKey];
    if (rec && rec.ok) {
      const manhMm = (Math.abs(u.end.x - u.start.x) + Math.abs(u.end.y - u.start.y)) * MIL_TO_MM;
      if (rec.lenMm > Math.max(manhMm * 1.85 + 8.0, 32.0)) { hasExcessiveDetour = true; break; }
    }
  }
  const pfUnits = (deferredUnits.length > 0 || hasExcessiveDetour) ? units : [];
  let pfOverlapCells = 0;
  if (pfUnits.length > 0 && enableSoftNegotiation) {
    // Reset committedGrid/committedSegs so ALL units on this layer negotiate open corridors together!
    // Exact centerline-vs-clearance occupancy (NO 2x halo-on-halo double inflation!):
    //   occSE[c]   = # of nets whose clearance zone for an SE centerline covers cell c (SE: 8.1 mil, Diff: 12.1 mil)
    //   occDiff[c] = # of nets whose clearance zone for a Diff centerline covers cell c (SE: 12.1 mil, Diff: 16.1 mil)
    committedGrid.set(preCommittedGrid);
    committedSegs.length = 0;
    committedSegs.push(...preCommittedSegs);
    for (const k of Object.keys(byNet)) delete byNet[k];
    const occSE = new Uint16Array(GSIZE);
    const occDiff = new Uint16Array(GSIZE);
    const histArr = new Float32Array(GSIZE);
    const unitHalosSE = new Array(pfUnits.length).fill(null);
    const unitHalosDiff = new Array(pfUnits.length).fill(null);
    const unitResults = new Array(pfUnits.length).fill(null);

    const makeHaloOffsets = (radMil) => {
      const hr = Math.ceil(radMil / STEP);
      const offs = [];
      for (let dy = -hr; dy <= hr; dy++) {
        for (let dx = -hr; dx <= hr; dx++) {
          if (Math.hypot(dx * STEP, dy * STEP) <= radMil) offs.push([dx, dy]);
        }
      }
      return offs;
    };
    const rSE_SE = trackWMil + minClrMil + 0.5;
    const rSE_Diff = diffHalfPitch + trackWMil + minClrMil + 0.5;
    const rDiff_Diff = 2 * diffHalfPitch + trackWMil + minClrMil + 0.5;
    const offsSE_SE = makeHaloOffsets(rSE_SE);
    const offsSE_Diff = makeHaloOffsets(rSE_Diff);
    const offsDiff_Diff = makeHaloOffsets(rDiff_Diff);

    const expandHalo = (indices, offs) => {
      const s = new Set();
      for (const idx of indices) {
        const cx = idx % GW, cy = (idx - cx) / GW;
        for (const [dx, dy] of offs) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && nx < GW && ny >= 0 && ny < GH) s.add(ny * GW + nx);
        }
      }
      return Int32Array.from(s);
    };

    let presentPen = 12.0;
    for (let iter = 0; iter < maxPathFinderIters; iter++) {
      for (let i = 0; i < pfUnits.length; i++) {
        const u = pfUnits[i];
        const isDiff = u.kind === 'diff';
        if (unitHalosSE[i]) for (const c of unitHalosSE[i]) if (occSE[c] > 0) occSE[c]--;
        if (unitHalosDiff[i]) for (const c of unitHalosDiff[i]) if (occDiff[c] > 0) occDiff[c]--;
        const ignoreNets = new Set(isDiff ? [u.pNet, u.nNet] : [u.net]);
        const hasEscapes = isDiff ? (u.pEscapeStartPts?.length >= 2 && u.pEscapeEndPts?.length >= 2) : (u.escapeStartPts?.length >= 2 && u.escapeEndPts?.length >= 2);
        if (escapeSegsByUnit[i].length) rasterizeSegs(escapeSegsByUnit[i], escapeBlockGrid, hwSE + minClrMil, -1);
        const res = astar2D(u.start, u.end, {
          isDiff, ignoreNets,
          useCounts: isDiff ? occDiff : occSE,
          histArr, presentPen,
          corridorBounds: u.corridorBounds || null,
          blockBga: false,
          extraBlock: escapeBlockGrid,
        });
        if (escapeSegsByUnit[i].length) rasterizeSegs(escapeSegsByUnit[i], escapeBlockGrid, hwSE + minClrMil, 1);
        unitResults[i] = res;
        if (res) {
          const hSE = expandHalo(res.indices, isDiff ? offsSE_Diff : offsSE_SE);
          const hDf = expandHalo(res.indices, isDiff ? offsDiff_Diff : offsSE_Diff);
          unitHalosSE[i] = hSE;
          unitHalosDiff[i] = hDf;
          for (const c of hSE) occSE[c]++;
          for (const c of hDf) occDiff[c]++;
        } else {
          unitHalosSE[i] = null;
          unitHalosDiff[i] = null;
        }
      }
      // Count TRUE centerline overlaps only (legal 8.5 mil parallel tracks have occ === 1 on their own centerline!)
      let overlapCells = 0;
      for (let i = 0; i < pfUnits.length; i++) {
        const res = unitResults[i];
        if (!res) continue;
        const occ = pfUnits[i].kind === 'diff' ? occDiff : occSE;
        for (const idx of res.indices) {
          if (occ[idx] > 1) {
            overlapCells++;
            histArr[idx] += 3.0;
          }
        }
      }
      pfOverlapCells = overlapCells;
      if (overlapCells === 0) break;
      presentPen = Math.min(2000, presentPen * 1.15);
    }

    for (let i = 0; i < pfUnits.length; i++) {
      const u = pfUnits[i], res = unitResults[i];
      const isDiff = u.kind === 'diff';
      if (!res) {
        if (isDiff) unrouted.push(u.pNet, u.nNet);
        else unrouted.push(u.net);
        continue;
      }
      const ignoreNets = new Set(isDiff ? [u.pNet, u.nNet] : [u.net]);
      const hasEscapes = isDiff ? (u.pEscapeStartPts?.length >= 2 && u.pEscapeEndPts?.length >= 2) : (u.escapeStartPts?.length >= 2 && u.escapeEndPts?.length >= 2);
      if (isDiff) {
        const pulled = stringPullOctilinear(res.pts, (poly) => isPolyClearContinuous(poly, ignoreNets, diffHalfPitch + hwSE));
        const collapsed = collapseShortSegments(pulled, { minSegMil: 11.0 });
        const exp = expandDiffRibbon(collapsed, { layer, pNet: u.pNet, nNet: u.nNet, widthMil: u.widthMil ?? trackWMil, gapMil: u.diffGapMil ?? diffGapMil, baseRadiusMil: baseArcRadiusMil, targetSkewMm: 0.04 });
        let pPrims = exp.pPrims, nPrims = exp.nPrims;
        if (hasEscapes) {
          pPrims = [...buildCleanSePrims([...u.pEscapeStartPts, { x: pPrims[0].startX, y: pPrims[0].startY }], u.pNet, ignoreNets), ...pPrims, ...buildCleanSePrims([{ x: pPrims[pPrims.length - 1].endX, y: pPrims[pPrims.length - 1].endY }, ...[...u.pEscapeEndPts].reverse()], u.pNet, ignoreNets)];
          nPrims = [...buildCleanSePrims([...u.nEscapeStartPts, { x: nPrims[0].startX, y: nPrims[0].startY }], u.nNet, ignoreNets), ...nPrims, ...buildCleanSePrims([{ x: nPrims[nPrims.length - 1].endX, y: nPrims[nPrims.length - 1].endY }, ...[...u.nEscapeEndPts].reverse()], u.nNet, ignoreNets)];
        }
        byNet[u.pNet] = { prims: pPrims, lenMm: +(polyArcLengthMil(pPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
        byNet[u.nNet] = { prims: nPrims, lenMm: +(polyArcLengthMil(nPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
        commitUnitPrims(u, [...pPrims, ...nPrims]);
      } else {
        const fullRaw = hasEscapes ? [...u.escapeStartPts.slice(0, -1), ...res.pts, ...[...u.escapeEndPts].reverse().slice(1)] : res.pts;
        const prims = buildCleanSePrims(fullRaw, u.net, ignoreNets);
        byNet[u.net] = { prims, lenMm: +(polyArcLengthMil(prims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true };
        commitUnitPrims(u, prims);
      }
    }
  } else {
    for (const u of deferredUnits) {
      if (u.kind === 'diff') unrouted.push(u.pNet, u.nNet);
      else unrouted.push(u.net);
    }
  }

  // Phase 3: Single-Pass Obstacle-Verified Inline Rounded-U Tuning (outside bgaKeepoutBoxes)
  const inAnyBox = (x, y, boxes, pad = 0) => boxes.some((b) => x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad);
  for (const [domName, cfg] of Object.entries(tuneDomains || {})) {
    const domNets = Object.entries(byNet).filter(([, v]) => v.domain === domName && v.ok);
    if (!domNets.length) continue;
    const targetMm = cfg.targetMm === 'auto'
      ? Math.max(...domNets.map(([, v]) => v.lenMm))
      : Number(cfg.targetMm);
    if (!Number.isFinite(targetMm)) continue;

    for (const [net, entry] of domNets) {
      const deficitMm = targetMm - entry.lenMm;
      if (deficitMm <= 0.12) continue;
      const targetExtraMil = deficitMm * MM_TO_MIL;
      const ignoreNets = new Set([net]);
      // Candidate straight orthogonal segments strictly outside bgaKeepoutBoxes
      const segCandidates = [];
      entry.prims.forEach((p, idx) => {
        if (p.kind !== 'Line') return;
        const dx = Math.abs(p.endX - p.startX), dy = Math.abs(p.endY - p.startY);
        if (dx > 0.2 && dy > 0.2) return; // strictly orthogonal H/V only!
        const len = Math.hypot(dx, dy);
        if (len < 34.0) return;
        const mx = (p.startX + p.endX) / 2, my = (p.startY + p.endY) / 2;
        if (inAnyBox(mx, my, bgaKeepoutBoxes, 4.0)) return;
        const pref = cfg.preferBoxes && inAnyBox(mx, my, cfg.preferBoxes, 0) ? 1 : 0;
        segCandidates.push({ idx, p, len, pref });
      });
      segCandidates.sort((a, b) => (b.pref - a.pref) || (b.len - a.len));

      for (const sc of segCandidates) {
        let applied = false;
        for (const side of [1, -1]) {
          const trom = buildRoundedUTrombone({
            start: { x: sc.p.startX, y: sc.p.startY },
            end: { x: sc.p.endX, y: sc.p.endY },
            normalSign: side,
            targetExtraMil,
            widthMil: trackWMil,
            maxLegMil: cfg.maxLegMil ?? 58.0,
            layer,
            net,
            isPrimSafeFn: (tp) => {
              const pts = tp.kind === 'Arc' ? sampleArc(tp, 8) : [[tp.startX, tp.startY], [tp.endX, tp.endY]];
              for (const [px, py] of pts) {
                if (px < envelope.minX + 3 || px > envelope.maxX - 3 || py < envelope.minY + 3 || py > envelope.maxY - 3) return false;
                if (inAnyBox(px, py, bgaKeepoutBoxes, 2.0)) return false;
              }
              return isPrimClearContinuous(tp, ignoreNets);
            },
          });
          if (!trom) continue;
          const nextPrims = [...entry.prims.slice(0, sc.idx), ...trom.prims, ...entry.prims.slice(sc.idx + 1)];
          if (!checkClearance(nextPrims, [], [], { minClrMil, sameNetClrMil }).ok) continue;
          // Update committedSegs cleanly
          for (let k = committedSegs.length - 1; k >= 0; k--) {
            if (committedSegs[k].net === net) committedSegs.splice(k, 1);
          }
          const newSegs = nextPrims.flatMap(samplePrimToSegs);
          committedSegs.push(...newSegs);
          entry.prims = nextPrims;
          entry.lenMm = +(polyArcLengthMil(nextPrims) * MIL_TO_MM).toFixed(4);
          applied = true;
          break;
        }
        if (applied) break;
      }
    }
  }

  const prims = Object.values(byNet).flatMap((v) => v.prims);
  const lines = prims.filter((p) => p.kind === 'Line');
  const arcs = prims.filter((p) => p.kind === 'Arc');
  const layerVias = vias;
  const layerPads = pads.filter((p) => p.layer == null || p.layer === layer || p.layer === 11);
  const clr = checkClearance(prims, layerVias, layerPads, { minClrMil, sameNetClrMil });

  return {
    layer,
    lines,
    arcs,
    prims,
    byNet,
    unrouted,
    converged: pfOverlapCells === 0 && unrouted.length === 0,
    pfOverlapCells,
    clearanceSummary: {
      ok: clr.ok && unrouted.length === 0,
      violationCount: clr.violations.length,
      sample: clr.violations.slice(0, 12),
    },
  };
}

// ============================================================================
// 9. LOCALIZED SECONDARY-RAIL POWER ISLAND BUILDER (ZERO SPLIT CROSSINGS)
// ============================================================================

export function buildLocalizedPowerIslands({
  powerPoints = [],
  signalVias = [],
  layer = 20,
  net = 'PWR_AUX',
  islandMarginMil = 6.5,
  clusterRadiusMil = 38.0,
  minSignalClearMil = 4.5,
  lineWidthMil = 6.0,
}) {
  if (!powerPoints.length) return { pours: [], boxes: [] };
  const n = powerPoints.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));

  const bboxOf = (indices) => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const i of indices) {
      const p = powerPoints[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      minX: r3(minX - islandMarginMil),
      maxX: r3(maxX + islandMarginMil),
      minY: r3(minY - islandMarginMil),
      maxY: r3(maxY + islandMarginMil),
    };
  };

  const swallowsSignal = (box) => {
    for (const v of signalVias) {
      if (v.net === net) continue;
      if (
        v.x >= box.minX - minSignalClearMil && v.x <= box.maxX + minSignalClearMil &&
        v.y >= box.minY - minSignalClearMil && v.y <= box.maxY + minSignalClearMil
      ) {
        return true;
      }
    }
    return false;
  };

  // Single-linkage merge ONLY when the merged island hull traps ZERO non-same-net signal vias!
  const pairs = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = dist(powerPoints[i].x, powerPoints[i].y, powerPoints[j].x, powerPoints[j].y);
      if (d <= clusterRadiusMil) pairs.push([d, i, j]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);

  for (const [, i, j] of pairs) {
    const ri = find(i), rj = find(j);
    if (ri === rj) continue;
    const merged = [];
    for (let k = 0; k < n; k++) if (find(k) === ri || find(k) === rj) merged.push(k);
    if (!swallowsSignal(bboxOf(merged))) {
      parent[rj] = ri;
    }
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  }

  const boxes = [];
  const pours = [];
  for (const idxs of groups.values()) {
    const b = bboxOf(idxs);
    boxes.push(b);
    const w = r3(b.maxX - b.minX);
    const h = r3(b.maxY - b.minY);
    pours.push({
      layer,
      net,
      lineWidth: lineWidthMil,
      // EasyEDA Pro Y-up createPolygon(['R', minX, maxY, w, h, 0, 0]) uses TOP-LEFT (minX, maxY)
      polygon: ['R', b.minX, b.maxY, w, h, 0, 0],
    });
  }
  return { pours, boxes };
}

// ============================================================================
// 10. CONTINUOUS PLANAR HOMOTOPY & CONCENTRIC-RIBBON BUS CHANNEL ROUTER
// ============================================================================

export function routeContinuousPlanarBus({
  layer = 16,
  units = [],
  boxA,
  boxB,
  viasA = [],
  viasB = [],
  allVias = [],
  pads = [],
  keepoutBoxes = [],
  bgaKeepoutBoxes = [],
  envelope,
  trackWMil = 3.5,
  diffGapMil = 4.5,
  minClrMil = 4.10,
  sameNetClrMil = 3.60,
  lanePitchMil = 8.4,
  baseArcRadiusMil = 10.5,
  tuneDomains = {},
}) {
  if (!boxA || !boxB || !envelope) {
    throw new Error('routeContinuousPlanarBus requires boxA, boxB, and envelope');
  }
  const hwSE = trackWMil / 2;
  const diffPitch = trackWMil + diffGapMil;
  const diffHalfPitch = diffPitch / 2;
  const unitWidthMil = (u) => (u.kind === 'diff' ? (diffPitch + trackWMil) : trackWMil);
  const unitLaneStep = (u) => (u.kind === 'diff' ? (diffPitch + lanePitchMil) : lanePitchMil);

  // Determine vertical orientation (boxA North of boxB vs South of boxB)
  const aCenterY = (boxA.minY + boxA.maxY) / 2;
  const bCenterY = (boxB.minY + boxB.maxY) / 2;
  const aIsNorth = aCenterY >= bCenterY;
  const throatTopY = aIsNorth ? boxA.minY : boxB.minY;
  const throatBotY = aIsNorth ? boxB.maxY : boxA.maxY;
  const bMidY = bCenterY;
  const bMidX = (boxB.minX + boxB.maxX) / 2;

  // Detect internal trenches on boxB via BGA via point cloud (pure geometry)
  const colXsB = clusterSortedCoords(viasB.map((v) => v.x), 3.0);
  const rowYsB = clusterSortedCoords(viasB.map((v) => v.y), 3.0);
  const diffsXB = [];
  for (let i = 0; i < colXsB.length - 1; i++) diffsXB.push(colXsB[i + 1] - colXsB[i]);
  const diffsYB = [];
  for (let i = 0; i < rowYsB.length - 1; i++) diffsYB.push(rowYsB[i + 1] - rowYsB[i]);
  const pitchXB = medianPositive(diffsXB) || 31.5;
  const pitchYB = medianPositive(diffsYB) || 25.6;

  let vTrench = null;
  for (let i = 0; i < colXsB.length - 1; i++) {
    if (colXsB[i + 1] - colXsB[i] >= 1.8 * pitchXB) {
      vTrench = { minX: r3(colXsB[i] + 9.5), maxX: r3(colXsB[i + 1] - 9.5), midX: r3((colXsB[i] + colXsB[i + 1]) / 2) };
      break;
    }
  }
  let hTrench = null;
  for (let i = 0; i < rowYsB.length - 1; i++) {
    if (rowYsB[i + 1] - rowYsB[i] >= 1.8 * pitchYB) {
      hTrench = { minY: r3(rowYsB[i] + 9.5), maxY: r3(rowYsB[i + 1] - 9.5), midY: r3((rowYsB[i] + rowYsB[i + 1]) / 2) };
      break;
    }
  }

  // Corridor wall coordinates derived purely from boxA, boxB, envelope
  const leftWallX = r3(Math.min(boxA.minX, boxB.minX) - 10.0);
  const rightWallX = r3(boxB.maxX + 12.0); // includes under-shadow chamber beside narrower boxB!
  const leftCap = Math.max(1, Math.floor((leftWallX - (envelope.minX + 5.0)) / lanePitchMil));
  const rightCap = Math.max(1, Math.floor(((envelope.maxX - 5.0) - rightWallX) / lanePitchMil));
  const trenchCap = vTrench ? Math.max(0, Math.floor((vTrench.maxX - vTrench.minX) / lanePitchMil)) : 0;

  // 1. Classify each unit into its natural non-crossing corridor purely from geometry
  const buckets = { LEFT: [], RIGHT: [], TRENCH: [], DIRECT: [] };
  const unitCorridor = new Map();
  for (const u of units) {
    let cor = u.corridorHint || null;
    if (!cor) {
      const s = u.start, e = u.end;
      const startLeftFlank = aIsNorth
        ? (s.x <= boxA.minX + (boxA.maxX - boxA.minX) * 0.30 && s.y > throatTopY + pitchYB * 2.2)
        : (s.x <= boxA.minX + (boxA.maxX - boxA.minX) * 0.30 && s.y < throatBotY - pitchYB * 2.2);
      const endNearHalf = aIsNorth ? (e.y >= bMidY + pitchYB * 0.8) : (e.y <= bMidY - pitchYB * 0.8);
      if (startLeftFlank) {
        cor = 'LEFT';
      } else if (endNearHalf) {
        cor = 'DIRECT';
      } else if (s.x >= bMidX - 10 && e.x >= bMidX - 10 && buckets.RIGHT.length < rightCap) {
        cor = 'RIGHT';
      } else if (vTrench && buckets.TRENCH.length < trenchCap) {
        cor = 'TRENCH';
      } else if (e.x >= bMidX && buckets.RIGHT.length < rightCap) {
        cor = 'RIGHT';
      } else {
        cor = 'LEFT';
      }
    }
    buckets[cor].push(u);
    unitCorridor.set(u, cor);
  }

  // 2. Coupled BGA escape plan on boxA & boxB aligned to assigned corridors
  const layerNets = units.flatMap((u) => (u.kind === 'diff' ? [u.pNet, u.nNet] : [u.net]));
  const layerDiffs = units.filter((u) => u.kind === 'diff').map((u) => ({ name: u.id || u.name || `${u.pNet}_${u.nNet}`, pNet: u.pNet, nNet: u.nNet }));
  const prefA = {}, prefB = {}, targA = {}, targB = {};
  for (const u of units) {
    const cor = unitCorridor.get(u);
    const nets = u.kind === 'diff' ? [u.pNet, u.nNet] : [u.net];
    for (const net of nets) {
      targA[net] = u.end;
      targB[net] = u.start;
      if (cor === 'LEFT') {
        prefA[net] = ['W', aIsNorth ? 'S' : 'N'];
        prefB[net] = u.end.x > bMidX ? ['CAV_Y', 'CAV_X', 'W', 'S'] : ['W', 'CAV_Y', 'N'];
      } else if (cor === 'RIGHT') {
        prefA[net] = [aIsNorth ? 'S' : 'N', 'E'];
        prefB[net] = ['E', 'S', 'CAV_X'];
      } else if (cor === 'TRENCH') {
        prefA[net] = [aIsNorth ? 'S' : 'N', 'W'];
        prefB[net] = ['CAV_X', 'S', 'W'];
      } else {
        prefA[net] = [aIsNorth ? 'S' : 'N', 'W', 'E'];
        prefB[net] = [aIsNorth ? 'N' : 'S', 'CAV_X', 'W', 'E'];
      }
    }
  }

  const escA = viasA.length
    ? solveBgaEscapePlan({
        bgaVias: viasA, targetNets: layerNets, diffPairs: layerDiffs,
        preferredDirs: prefA, targetPoints: targA, keepoutBoxes,
        trackWMil, diffGapMil, minClrMil, perimeterMarginMil: 14.0, allowCavityEscape: false, maxBacktrackRounds: 100,
      })
    : { escapes: {}, diffAnchors: {}, unrouted: [], ok: true };

  const escB = viasB.length
    ? solveBgaEscapePlan({
        bgaVias: viasB, targetNets: layerNets, diffPairs: layerDiffs,
        preferredDirs: prefB, targetPoints: targB, keepoutBoxes,
        trackWMil, diffGapMil, minClrMil, perimeterMarginMil: 14.0, allowCavityEscape: true, maxBacktrackRounds: 100,
      })
    : { escapes: {}, diffAnchors: {}, unrouted: [], ok: true };

  // Helper to fetch coupled escape anchors for a unit
  function getUnitEndpoints(u) {
    if (u.kind === 'diff') {
      const name = u.id || u.name || `${u.pNet}_${u.nNet}`;
      const da = escA.diffAnchors[name], db = escB.diffAnchors[name];
      return {
        start: da?.ok ? da.center : u.start,
        end: db?.ok ? db.center : u.end,
        pStartPts: da?.ok ? da.pPts : null,
        nStartPts: da?.ok ? da.nPts : null,
        pEndPts: db?.ok ? db.pPts : null,
        nEndPts: db?.ok ? db.nPts : null,
      };
    }
    const ea = escA.escapes[u.net], eb = escB.escapes[u.net];
    return {
      start: ea?.ok ? ea.anchor : u.start,
      end: eb?.ok ? eb.anchor : u.end,
      startPts: ea?.ok ? ea.pts : null,
      endPts: eb?.ok ? eb.pts : null,
    };
  }

  // 3. Monotonic non-crossing lane allocation & concentric 45-deg analytical synthesis
  const committedSegs = [];
  const samplePrims = (prims) => {
    const out = [];
    for (const p of prims) {
      const hw = (p.width ?? trackWMil) / 2;
      if (p.kind === 'Arc') {
        const pts = sampleArc(p, 8);
        for (let i = 0; i < pts.length - 1; i++) out.push({ x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], hw, net: p.net });
      } else {
        out.push({ x1: p.startX, y1: p.startY, x2: p.endX, y2: p.endY, hw, net: p.net });
      }
    }
    return out;
  };
  const isPrimsClean = (prims, ignoreNets) => {
    if (!checkClearance(prims, [], [], { minClrMil, sameNetClrMil }).ok) return false;
    const segs = samplePrims(prims);
    for (const s of segs) {
      for (const box of keepoutBoxes) {
        if (segIntersectsBox(s.x1, s.y1, s.x2, s.y2, box, s.hw + 0.5)) return false;
      }
      for (const v of allVias) {
        if (ignoreNets.has(v.net)) continue;
        if (ptSegDist(v.x, v.y, s.x1, s.y1, s.x2, s.y2) < (v.r ?? 5.0) + s.hw + minClrMil) return false;
      }
      for (const p of pads) {
        if (ignoreNets.has(p.net)) continue;
        if (p.layer != null && p.layer !== layer && p.layer !== 11) continue;
        if (segToPadEdgeDist(s.x1, s.y1, s.x2, s.y2, p) < s.hw + minClrMil) return false;
      }
      for (const c of committedSegs) {
        if (ignoreNets.has(c.net)) continue;
        if (segToSegDist(s.x1, s.y1, s.x2, s.y2, c.x1, c.y1, c.x2, c.y2) < s.hw + c.hw + minClrMil) return false;
      }
    }
    return true;
  };

  function buildAnalyticalPath(ep, cor, laneX, yMid, idx) {
    const a = ep.start, b = ep.end;
    const pts = [a];
    if (cor === 'LEFT' || cor === 'RIGHT') {
      const sign = cor === 'LEFT' ? -1 : 1;
      const dxA = Math.abs(laneX - a.x);
      const dxB = Math.abs(laneX - b.x);
      const y1 = r3(a.y + (aIsNorth ? -1 : 1) * Math.min(dxA, Math.abs(b.y - a.y) * 0.45));
      const y2 = r3(b.y + (aIsNorth ? 1 : -1) * Math.min(dxB, Math.abs(b.y - a.y) * 0.45));
      if (yMid != null && Math.abs(a.x - laneX) > 15 && Math.abs(a.y - yMid) > 10) {
        pts.push(...octiJoinPoints(a, { x: laneX, y: yMid }, false).slice(1));
      } else {
        pts.push(...octiJoinPoints(a, { x: laneX, y: y1 }, true).slice(1));
      }
      if ((aIsNorth && y2 < pts[pts.length - 1].y) || (!aIsNorth && y2 > pts[pts.length - 1].y)) {
        pts.push({ x: laneX, y: y2 });
      }
      // If destination is on opposite side of boxB and hTrench exists, cross cleanly through hTrench!
      if (cor === 'LEFT' && b.x > bMidX && hTrench) {
        const yCross = r3(Math.max(hTrench.minY + 4, Math.min(hTrench.maxY - 4, hTrench.maxY - 6 - idx * lanePitchMil)));
        pts.push({ x: laneX, y: yCross });
        pts.push(...octiJoinPoints({ x: laneX, y: yCross }, b, true).slice(1));
      } else {
        pts.push(...octiJoinPoints(pts[pts.length - 1], b, false).slice(1));
      }
    } else if (cor === 'TRENCH') {
      pts.push(...octiJoinPoints(a, { x: laneX, y: r3(throatBotY + 8) }, false).slice(1));
      pts.push({ x: laneX, y: r3(b.y + (aIsNorth ? 14 : -14)) });
      pts.push(...octiJoinPoints(pts[pts.length - 1], b, false).slice(1));
    } else {
      pts.push(...octiJoinPoints(a, b, false).slice(1));
    }
    return compressPolyline(pts);
  }

  // Sort each bucket strictly for non-crossing monotonic stacking
  buckets.LEFT.sort((u1, u2) => (aIsNorth ? (u1.start.y - u2.start.y) : (u2.start.y - u1.start.y)));
  buckets.RIGHT.sort((u1, u2) => (aIsNorth ? (u2.end.y - u1.end.y) : (u1.end.y - u2.end.y)));
  buckets.TRENCH.sort((u1, u2) => u1.start.x - u2.start.x);
  buckets.DIRECT.sort((u1, u2) => Math.abs(u1.start.x - bMidX) - Math.abs(u2.start.x - bMidX));

  const byNet = {};
  const fallbackUnits = [];

  function processBucket(cor, list) {
    let curOffset = 0;
    list.forEach((u, idx) => {
      const ep = getUnitEndpoints(u);
      const step = unitLaneStep(u);
      const halfStep = unitWidthMil(u) / 2;
      let laneX = bMidX;
      let yMid = null;
      if (cor === 'LEFT') {
        laneX = r3(Math.max(envelope.minX + 6 + halfStep, leftWallX - curOffset - halfStep));
      } else if (cor === 'RIGHT') {
        laneX = r3(Math.min(envelope.maxX - 6 - halfStep, rightWallX + curOffset + halfStep));
        yMid = r3(aIsNorth ? (throatTopY - 12 - curOffset) : (throatBotY + 12 + curOffset));
      } else if (cor === 'TRENCH' && vTrench) {
        laneX = r3(Math.min(vTrench.maxX - halfStep, vTrench.minX + curOffset + halfStep));
      }
      curOffset += step;

      const rawMid = buildAnalyticalPath(ep, cor, laneX, yMid, idx);
      const ignoreNets = new Set(u.kind === 'diff' ? [u.pNet, u.nNet] : [u.net]);
      const rArc = r3(Math.min(60, baseArcRadiusMil + idx * 1.5));

      let prims = null;
      let pPrims = null, nPrims = null;
      if (u.kind === 'diff') {
        const collapsed = collapseShortSegments(rawMid, { minSegMil: 11.0 });
        const exp = expandDiffRibbon(collapsed, {
          layer, pNet: u.pNet, nNet: u.nNet,
          widthMil: u.widthMil ?? trackWMil, gapMil: u.diffGapMil ?? diffGapMil,
          baseRadiusMil: baseArcRadiusMil, targetSkewMm: 0.04,
        });
        pPrims = exp.pPrims;
        nPrims = exp.nPrims;
        if (ep.pStartPts?.length >= 2 && ep.pEndPts?.length >= 2) {
          const ps = fitConcentric45Arcs(collapseShortSegments([...ep.pStartPts, { x: pPrims[0].startX, y: pPrims[0].startY }], { minSegMil: 9.5 }), { layer, net: u.pNet, widthMil: trackWMil, radiusMil: baseArcRadiusMil }).prims;
          const pe = fitConcentric45Arcs(collapseShortSegments([{ x: pPrims[pPrims.length - 1].endX, y: pPrims[pPrims.length - 1].endY }, ...[...ep.pEndPts].reverse()], { minSegMil: 9.5 }), { layer, net: u.pNet, widthMil: trackWMil, radiusMil: baseArcRadiusMil }).prims;
          const ns = fitConcentric45Arcs(collapseShortSegments([...ep.nStartPts, { x: nPrims[0].startX, y: nPrims[0].startY }], { minSegMil: 9.5 }), { layer, net: u.nNet, widthMil: trackWMil, radiusMil: baseArcRadiusMil }).prims;
          const ne = fitConcentric45Arcs(collapseShortSegments([{ x: nPrims[nPrims.length - 1].endX, y: nPrims[nPrims.length - 1].endY }, ...[...ep.nEndPts].reverse()], { minSegMil: 9.5 }), { layer, net: u.nNet, widthMil: trackWMil, radiusMil: baseArcRadiusMil }).prims;
          pPrims = [...ps, ...pPrims, ...pe];
          nPrims = [...ns, ...nPrims, ...ne];
        }
        prims = [...pPrims, ...nPrims];
      } else {
        const fullPts = (ep.startPts?.length >= 2 && ep.endPts?.length >= 2)
          ? [...ep.startPts.slice(0, -1), ...rawMid, ...[...ep.endPts].reverse().slice(1)]
          : rawMid;
        prims = fitConcentric45Arcs(collapseShortSegments(fullPts, { minSegMil: 10.5 }), {
          layer, net: u.net, widthMil: u.widthMil ?? trackWMil, radiusMil: rArc,
        }).prims;
      }

      if (prims && prims.length > 0 && isPrimsClean(prims, ignoreNets)) {
        if (u.kind === 'diff') {
          byNet[u.pNet] = { prims: pPrims, lenMm: +(polyArcLengthMil(pPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true, mode: `analytical:${cor}` };
          byNet[u.nNet] = { prims: nPrims, lenMm: +(polyArcLengthMil(nPrims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true, mode: `analytical:${cor}` };
        } else {
          byNet[u.net] = { prims, lenMm: +(polyArcLengthMil(prims) * MIL_TO_MM).toFixed(4), domain: u.domain, ok: true, mode: `analytical:${cor}` };
        }
        committedSegs.push(...samplePrims(prims));
      } else {
        fallbackUnits.push({
          ...u,
          start: ep.start,
          end: ep.end,
          escapeStartPts: ep.startPts || null,
          escapeEndPts: ep.endPts || null,
          pEscapeStartPts: ep.pStartPts || null,
          nEscapeStartPts: ep.nStartPts || null,
          pEscapeEndPts: ep.pEndPts || null,
          nEscapeEndPts: ep.nEndPts || null,
        });
      }
    });
  }

  processBucket('DIRECT', buckets.DIRECT);
  processBucket('TRENCH', buckets.TRENCH);
  processBucket('LEFT', buckets.LEFT);
  processBucket('RIGHT', buckets.RIGHT);

  // 4. Obstacle-aware wavefront fallback ONLY for units that couldn't land cleanly via analytical concentric ribbons
  let unrouted = [];
  if (fallbackUnits.length > 0) {
    const analyticalPrims = Object.values(byNet).flatMap((v) => v.prims);
    const wf = routePlanarWavefront({
      layer,
      units: fallbackUnits,
      vias: allVias,
      pads,
      keepoutBoxes,
      bgaKeepoutBoxes,
      envelope,
      trackWMil,
      diffGapMil,
      minClrMil,
      sameNetClrMil,
      gridStepMil: 2.0,
      baseArcRadiusMil,
      tuneDomains: {},
      enableSoftNegotiation: true,
      maxPathFinderIters: 90,
      preCommittedPrims: analyticalPrims,
    });
    for (const [net, rec] of Object.entries(wf.byNet)) {
      byNet[net] = { ...rec, mode: 'wavefront-fallback' };
      committedSegs.push(...samplePrims(rec.prims));
    }
    unrouted = wf.unrouted;
  }

  // 5. Single-pass obstacle-verified Rounded-U tuning strictly outside bgaKeepoutBoxes
  const inAnyBox = (x, y, boxes, pad = 0) => boxes.some((b) => x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad);
  for (const [domName, cfg] of Object.entries(tuneDomains || {})) {
    const domNets = Object.entries(byNet).filter(([, v]) => v.domain === domName && v.ok);
    if (!domNets.length) continue;
    const targetMm = cfg.targetMm === 'auto' ? Math.max(...domNets.map(([, v]) => v.lenMm)) : Number(cfg.targetMm);
    if (!Number.isFinite(targetMm)) continue;

    for (const [net, entry] of domNets) {
      const deficitMm = targetMm - entry.lenMm;
      if (deficitMm <= 0.12) continue;
      const targetExtraMil = deficitMm * MM_TO_MIL;
      const ignoreNets = new Set([net]);
      const cands = [];
      entry.prims.forEach((p, idx) => {
        if (p.kind !== 'Line') return;
        const dx = Math.abs(p.endX - p.startX), dy = Math.abs(p.endY - p.startY);
        if (dx > 0.2 && dy > 0.2) return;
        const len = Math.hypot(dx, dy);
        if (len < 34.0) return;
        const mx = (p.startX + p.endX) / 2, my = (p.startY + p.endY) / 2;
        if (inAnyBox(mx, my, bgaKeepoutBoxes, 4.0)) return;
        cands.push({ idx, p, len });
      });
      cands.sort((a, b) => b.len - a.len);
      for (const sc of cands) {
        let done = false;
        for (const side of [1, -1]) {
          const trom = buildRoundedUTrombone({
            start: { x: sc.p.startX, y: sc.p.startY },
            end: { x: sc.p.endX, y: sc.p.endY },
            normalSign: side,
            targetExtraMil,
            widthMil: trackWMil,
            maxLegMil: cfg.maxLegMil ?? 58.0,
            layer,
            net,
            isPrimSafeFn: (tp) => {
              const pts = tp.kind === 'Arc' ? sampleArc(tp, 8) : [[tp.startX, tp.startY], [tp.endX, tp.endY]];
              for (const [px, py] of pts) {
                if (px < envelope.minX + 3 || px > envelope.maxX - 3 || py < envelope.minY + 3 || py > envelope.maxY - 3) return false;
                if (inAnyBox(px, py, bgaKeepoutBoxes, 2.0)) return false;
              }
              return isPrimsClean([tp], ignoreNets);
            },
          });
          if (!trom) continue;
          const nextPrims = [...entry.prims.slice(0, sc.idx), ...trom.prims, ...entry.prims.slice(sc.idx + 1)];
          if (!checkClearance(nextPrims, [], [], { minClrMil, sameNetClrMil }).ok) continue;
          for (let k = committedSegs.length - 1; k >= 0; k--) if (committedSegs[k].net === net) committedSegs.splice(k, 1);
          committedSegs.push(...samplePrims(nextPrims));
          entry.prims = nextPrims;
          entry.lenMm = +(polyArcLengthMil(nextPrims) * MIL_TO_MM).toFixed(4);
          done = true;
          break;
        }
        if (done) break;
      }
    }
  }

  const prims = Object.values(byNet).flatMap((v) => v.prims);
  const lines = prims.filter((p) => p.kind === 'Line');
  const arcs = prims.filter((p) => p.kind === 'Arc');
  const layerPads = pads.filter((p) => p.layer == null || p.layer === layer || p.layer === 11);
  const clr = checkClearance(prims, allVias, layerPads, { minClrMil, sameNetClrMil });

  return {
    layer,
    lines,
    arcs,
    prims,
    byNet,
    unrouted,
    analyticalCount: units.length - fallbackUnits.length,
    fallbackCount: fallbackUnits.length,
    escapes: { boxA: escA, boxB: escB },
    clearanceSummary: {
      ok: clr.ok && unrouted.length === 0,
      violationCount: clr.violations.length,
      sample: clr.violations.slice(0, 12),
    },
  };
}

// ============================================================================
// 11. LIGHTWEIGHT ASSISTED-MANUAL CAD DRAFTING PENS
//     (Concentric 45-deg Fan Ribbons + Smooth G1 Arcs + Continuous S-Wave Splice)
// ============================================================================

function octiConnectPoints(points, mode = 'diagFirst') {
  const raw = compressPolyline(points);
  if (raw.length <= 1) return raw;
  const out = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const a = out[out.length - 1], b = raw[i];
    if (isOctilinearSeg(a, b)) {
      out.push(b);
    } else {
      const [c1, c2] = octiDoglegs(a, b);
      const chosen = mode === 'orthoFirst' ? c2 : c1;
      for (let k = 1; k < chosen.length; k++) out.push(chosen[k]);
    }
  }
  return compressPolyline(out);
}

/**
 * CAD Pen #1: Smooth Octilinear + Genuine 45° Fan-Chord & Large-Radius Arc Track Pen.
 * Converts manual guide waypoints into 100% G1-tangent Line+Arc primitives with ZERO 90° trunk arcs
 * and ZERO 6-mil fake-45° square pipe-rack corners.
 */
export function drawSmoothTrack(
  guidePoints,
  {
    layer = 16,
    net = '',
    widthMil = 3.5,
    radiusMil = 22.0,
    fanChamferMil = 36.0,
    octiMode = 'diagFirst',
    skipBevel = false,
  } = {}
) {
  let pts = skipBevel ? compressPolyline(guidePoints) : octiConnectPoints(guidePoints, octiMode);
  if (!skipBevel) pts = bevelSharp90Corners(pts, Math.max(20.0, fanChamferMil));
  if (pts.length < 2) return { prims: [], lines: [], arcs: [], lenMm: 0 };

  const M = pts.length;
  const segLen = new Float64Array(M - 1);
  for (let i = 0; i < M - 1; i++) segLen[i] = dist(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);

  const tanHalf = new Float64Array(M);
  const turnDeg = new Float64Array(M);
  const sign = new Int8Array(M);
  const tArr = new Float64Array(M);
  for (let i = 1; i < M - 1; i++) {
    const l1 = segLen[i - 1], l2 = segLen[i];
    if (l1 < 0.15 || l2 < 0.15) continue;
    const u1x = (pts[i - 1].x - pts[i].x) / l1, u1y = (pts[i - 1].y - pts[i].y) / l1;
    const u2x = (pts[i + 1].x - pts[i].x) / l2, u2y = (pts[i + 1].y - pts[i].y) / l2;
    const turnRad = Math.PI - Math.acos(Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y)));
    if (turnRad < 0.05) continue;
    turnDeg[i] = (turnRad * 180) / Math.PI;
    tanHalf[i] = Math.tan(turnRad / 2);
    sign[i] = ((-u1x) * u2y - (-u1y) * u2x) >= 0 ? 1 : -1;
    const rWant = Array.isArray(radiusMil) ? (radiusMil[i] ?? 22.0) : radiusMil;
    tArr[i] = Math.max(10.5, rWant) * tanHalf[i];
  }

  const minStub = widthMil + 3.85;
  for (let pass = 0; pass < 16; pass++) {
    for (let i = 0; i < M - 1; i++) {
      const L = segLen[i], sum = tArr[i] + tArr[i + 1];
      if (sum > L) {
        const sc = L / sum;
        tArr[i] *= sc;
        tArr[i + 1] *= sc;
      } else if (tArr[i] > 0 && tArr[i + 1] > 0 && L - sum > 0.01 && L - sum < minStub) {
        // Avoid short non-adjacent same-net straight stub between two arcs: either expand radii to meet G1-tangently or trim slightly
        const gap = L - sum;
        const s1 = i === 0 ? 999 : Math.max(0, segLen[i - 1] - tArr[i - 1] - tArr[i]);
        const s2 = i + 1 === M - 1 ? 999 : Math.max(0, segLen[i + 1] - tArr[i + 1] - tArr[i + 2]);
        if (s1 + s2 >= gap - 0.05) {
          const a1 = Math.min(s1, gap / 2), a2 = Math.min(s2, gap - a1);
          tArr[i] += a1 + Math.min(s1 - a1, gap - a1 - a2);
          tArr[i + 1] += a2;
        } else {
          const m1 = 10.2 * tanHalf[i], m2 = 10.2 * tanHalf[i + 1];
          if (L - (m1 + m2) >= minStub) {
            tArr[i] = Math.min(tArr[i], m1);
            tArr[i + 1] = Math.min(tArr[i + 1], m2);
          }
        }
      }
    }
  }

  const prims = [];
  let cur = pts[0];
  for (let i = 1; i < M - 1; i++) {
    const V = pts[i], t = tArr[i];
    const R = tanHalf[i] > 1e-6 ? t / tanHalf[i] : 0;
    if (R >= 4.0) {
      const u1x = (pts[i - 1].x - V.x) / segLen[i - 1], u1y = (pts[i - 1].y - V.y) / segLen[i - 1];
      const u2x = (pts[i + 1].x - V.x) / segLen[i], u2y = (pts[i + 1].y - V.y) / segLen[i];
      let T1 = { x: r3(V.x + u1x * t), y: r3(V.y + u1y * t) };
      const T2 = { x: r3(V.x + u2x * t), y: r3(V.y + u2y * t) };
      if (dist(cur.x, cur.y, T1.x, T1.y) > 0.25) {
        prims.push({ kind: 'Line', layer, net, width: widthMil, startX: cur.x, startY: cur.y, endX: T1.x, endY: T1.y });
      } else {
        T1 = cur;
      }
      prims.push({ kind: 'Arc', layer, net, width: widthMil, startX: T1.x, startY: T1.y, endX: T2.x, endY: T2.y, arcAngle: +(turnDeg[i] * sign[i]).toFixed(2) });
      cur = T2;
    } else {
      if (dist(cur.x, cur.y, V.x, V.y) > 0.1) {
        prims.push({ kind: 'Line', layer, net, width: widthMil, startX: cur.x, startY: cur.y, endX: V.x, endY: V.y });
      }
      cur = V;
    }
  }
  const last = pts[M - 1];
  if (dist(cur.x, cur.y, last.x, last.y) > 0.1) {
    prims.push({ kind: 'Line', layer, net, width: widthMil, startX: cur.x, startY: cur.y, endX: last.x, endY: last.y });
  }
  return {
    prims,
    lines: prims.filter((p) => p.kind === 'Line'),
    arcs: prims.filter((p) => p.kind === 'Arc'),
    lenMm: +(polyArcLengthMil(prims) * MIL_TO_MM).toFixed(4),
  };
}

/**
 * CAD Pen #2: Multi-Lane Concentric 45° Fan-Arc Ribbon Pen (Interleaved Single-Ended + Diff Pairs).
 * Agent specifies 3-7 macro `spinePoints` for the bundle's centerline and ordered `lanes`;
 * automatically generates true 45° diagonal fan bevels and concentric growing radii `R_k = R_inner + offset_k`
 * (scaling smoothly from ~15 mil on the inside of a turn to 40-100+ mil on the outside).
 */
export function drawConcentricRibbon({
  layer = 16,
  spinePoints,
  lanes,
  clearanceMil = 4.5,
  baseInnerRadiusMil = 15.0,
  fanChamferMil = 44.0,
} = {}) {
  if (!Array.isArray(spinePoints) || spinePoints.length < 2 || !Array.isArray(lanes) || !lanes.length) {
    return { prims: [], byNet: {} };
  }
  // Compute lateral centerline offset d_k for each sub-rail (expanding diff pairs into P & N sub-rails at gapMil)
  const subRails = [];
  for (const ln of lanes) {
    if (ln.pNet && ln.nNet) {
      const w = ln.widthMil ?? 3.5;
      const g = ln.gapMil ?? 4.5;
      subRails.push({ net: ln.pNet, startPts: ln.pStartPts || [], endPts: ln.pEndPts || [], widthMil: w, nextGap: g, isDiffP: true, pair: ln });
      subRails.push({ net: ln.nNet, startPts: ln.nStartPts || [], endPts: ln.nEndPts || [], widthMil: w, nextGap: clearanceMil, isDiffN: true, pair: ln });
    } else {
      const w = ln.widthMil ?? 3.5;
      subRails.push({ net: ln.net, startPts: ln.startPts || [], endPts: ln.endPts || [], widthMil: w, nextGap: ln.gapAfterMil ?? clearanceMil });
    }
  }
  let totalWidth = 0;
  const centers = [0];
  for (let i = 0; i < subRails.length - 1; i++) {
    const step = (subRails[i].widthMil + subRails[i + 1].widthMil) / 2 + subRails[i].nextGap;
    totalWidth += step;
    centers.push(totalWidth);
  }
  let offsets = centers.map((c) => r3(totalWidth / 2 - c)); // +normal to -normal
  const maxHalfSpan = totalWidth / 2;

  // Chamfer spine with generous fan bevel so outer concentric arcs have full diagonal room
  let spine = octiConnectPoints(spinePoints, 'diagFirst');
  spine = bevelSharp90Corners(spine, Math.max(fanChamferMil, maxHalfSpan * 1.15 + 18.0));

  // Build candidate ribbon for flipSign in [+1, -1] using exact 45° ray-landing onto first/last spine segments,
  // and pick the non-crossing orientation automatically!
  const spineTurnSign = new Int8Array(spine.length);
  for (let i = 1; i < spine.length - 1; i++) {
    const v1x = spine[i].x - spine[i - 1].x, v1y = spine[i].y - spine[i - 1].y;
    const v2x = spine[i + 1].x - spine[i].x, v2y = spine[i + 1].y - spine[i].y;
    spineTurnSign[i] = (v1x * v2y - v1y * v2x) >= 0 ? 1 : -1;
  }
  const spineRadiusCenter = baseInnerRadiusMil + maxHalfSpan;

  const buildWithSign = (flipSign) => {
    const curOffsets = offsets.map((d) => r3(d * flipSign));
    const allPrims = [];
    const byNet = {};
    for (let k = 0; k < subRails.length; k++) {
      const sr = subRails[k];
      const d = curOffsets[k];
      const laneSpine = offsetPolyline(spine, d);
      let entryPt = laneSpine[0];
      if (sr.startPts.length && laneSpine.length >= 2) {
        const sLast = sr.startPts[sr.startPts.length - 1];
        const dx0 = laneSpine[1].x - laneSpine[0].x, dy0 = laneSpine[1].y - laneSpine[0].y;
        const l0 = Math.hypot(dx0, dy0) || 1;
        const ux0 = dx0 / l0, uy0 = dy0 / l0, nx0 = -uy0, ny0 = ux0;
        const along = (sLast.x - laneSpine[0].x) * ux0 + (sLast.y - laneSpine[0].y) * uy0;
        const perp = Math.abs((sLast.x - laneSpine[0].x) * nx0 + (sLast.y - laneSpine[0].y) * ny0);
        const tJoin = Math.min(l0 * 0.88, Math.max(-maxHalfSpan * 2.5, along + perp));
        entryPt = { x: r3(laneSpine[0].x + ux0 * tJoin), y: r3(laneSpine[0].y + uy0 * tJoin) };
      }
      let exitPt = laneSpine[laneSpine.length - 1];
      if (sr.endPts.length && laneSpine.length >= 2) {
        const eFirst = sr.endPts[0];
        const Ln = laneSpine.length;
        const dxE = laneSpine[Ln - 2].x - laneSpine[Ln - 1].x, dyE = laneSpine[Ln - 2].y - laneSpine[Ln - 1].y;
        const lE = Math.hypot(dxE, dyE) || 1;
        const uxE = dxE / lE, uyE = dyE / lE, nxE = -uyE, nyE = uxE;
        const along = (eFirst.x - laneSpine[Ln - 1].x) * uxE + (eFirst.y - laneSpine[Ln - 1].y) * uyE;
        const perp = Math.abs((eFirst.x - laneSpine[Ln - 1].x) * nxE + (eFirst.y - laneSpine[Ln - 1].y) * nyE);
        const tJoin = Math.min(lE * 0.88, Math.max(-maxHalfSpan * 2.5, along + perp));
        exitPt = { x: r3(laneSpine[Ln - 1].x + uxE * tJoin), y: r3(laneSpine[Ln - 1].y + uyE * tJoin) };
      }
      const prefix = sr.startPts.length ? bevelSharp90Corners(octiConnectPoints([...sr.startPts, entryPt], 'diagFirst'), 18.0) : [entryPt];
      const suffix = sr.endPts.length ? bevelSharp90Corners(octiConnectPoints([exitPt, ...sr.endPts], 'diagFirst'), 18.0) : [exitPt];
      const fullPts = compressPolyline([...prefix, ...laneSpine.slice(1, -1), ...suffix]);

      const radii = fullPts.map((pt) => {
        let bestR = 16.0, bestD = 1.5;
        for (let i = 1; i < laneSpine.length - 1; i++) {
          const dd = dist(pt.x, pt.y, laneSpine[i].x, laneSpine[i].y);
          if (dd < bestD) {
            bestD = dd;
            bestR = Math.max(11.5, spineRadiusCenter - spineTurnSign[i] * d);
          }
        }
        return bestR;
      });
      const res = drawSmoothTrack(fullPts, {
        layer,
        net: sr.net,
        widthMil: sr.widthMil,
        radiusMil: radii,
        skipBevel: true,
      });
      allPrims.push(...res.prims);
      byNet[sr.net] = res;
    }
    const clr = checkClearance(allPrims, [], [], { minClrMil: Math.min(4.02, clearanceMil - 0.05), sameNetClrMil: 3.5 });
    return { prims: allPrims, byNet, vCount: clr.violations.length };
  };

  const cPos = buildWithSign(1);
  if (cPos.vCount === 0 || subRails.length < 2) return { prims: cPos.prims, byNet: cPos.byNet };
  const cNeg = buildWithSign(-1);
  return cNeg.vCount < cPos.vCount ? { prims: cNeg.prims, byNet: cNeg.byNet } : { prims: cPos.prims, byNet: cPos.byNet };
}

/**
 * CAD Pen #3: Splice Continuous ±180° Semicircle S-Wave(s) onto Straight Corridor Window(s) of an Existing Track.
 * Returns `{ prims, rawMm, effMm, deficitMm }` so the Agent can see immediately if manual trunk diversion is needed.
 */
export function spliceSmoothWave(
  basePrims,
  {
    targetLengthMm,
    useEff = false,
    viaCount = 2,
    windows = [],
    widthMil = 3.5,
    maxLegMil = 52.0,
    uRadiusMil = 8.2,
    entryRadiusMil = 7.8,
  } = {}
) {
  if (!Array.isArray(basePrims) || !basePrims.length) return { prims: [], rawMm: 0, effMm: 0, deficitMm: targetLengthMm || 0 };
  const layer = basePrims[0].layer;
  const net = basePrims[0].net;
  const isMicro = layer === 1 || layer === 2;
  const calcMetrics = (ps) => {
    const rawMm = polyArcLengthMil(ps) * MIL_TO_MM;
    const effMm = isMicro ? rawMm * 0.85 : rawMm + 1.2 * viaCount;
    return { rawMm: +rawMm.toFixed(4), effMm: +effMm.toFixed(4), cur: useEff ? effMm : rawMm };
  };
  const m0 = calcMetrics(basePrims);
  if (!targetLengthMm || targetLengthMm - m0.cur <= 0.04) {
    return { prims: basePrims, rawMm: m0.rawMm, effMm: m0.effMm, deficitMm: +Math.max(0, (targetLengthMm || 0) - m0.cur).toFixed(4) };
  }

  let remCopperMil = ((targetLengthMm - m0.cur) / (useEff && isMicro ? 0.85 : 1.0)) * MM_TO_MIL;
  let curPrims = [...basePrims];

  // Auto-select longest straight line segments if windows omitted
  const specs = windows.length
    ? windows
    : curPrims
        .filter((p) => p.kind === 'Line' && dist(p.startX, p.startY, p.endX, p.endY) >= 48.0)
        .sort((a, b) => dist(b.startX, b.startY, b.endX, b.endY) - dist(a.startX, a.startY, a.endX, a.endY))
        .slice(0, 1)
        .map((p) => ({ start: { x: p.startX, y: p.startY }, end: { x: p.endX, y: p.endY }, normalSign: 1 }));

  for (let wIdx = 0; wIdx < specs.length && remCopperMil > 3.0; wIdx++) {
    const sp = specs[wIdx];
    const hitIdx = curPrims.findIndex(
      (p) =>
        p.kind === 'Line' &&
        ptSegDist(sp.start.x, sp.start.y, p.startX, p.startY, p.endX, p.endY) < 0.8 &&
        ptSegDist(sp.end.x, sp.end.y, p.startX, p.startY, p.endX, p.endY) < 0.8 &&
        dist(p.startX, p.startY, sp.start.x, sp.start.y) <= dist(p.startX, p.startY, sp.end.x, sp.end.y) + 0.5
    );
    if (hitIdx < 0) continue;
    const host = curPrims[hitIdx];
    const want = sp.maxDeltaMil ? Math.min(remCopperMil, sp.maxDeltaMil) : remCopperMil;
    const mk = (extra) =>
      buildRoundedUTrombone({
        start: sp.start,
        end: sp.end,
        normalSign: sp.normalSign ?? 1,
        targetExtraMil: extra,
        widthMil: sp.widthMil || widthMil,
        entryRadiusMil: sp.entryRadiusMil || entryRadiusMil,
        uRadiusMil: sp.uRadiusMil || uRadiusMil,
        maxLegMil: sp.maxLegMil || maxLegMil,
        continuousSWave: true,
        layer,
        net,
      });
    let tr = mk(want);
    if (!tr) {
      let lo = 3.0, hi = want;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        const cand = mk(mid);
        if (cand) { tr = cand; lo = mid; } else hi = mid;
      }
    }
    if (!tr) continue;
    const replacement = [];
    if (dist(host.startX, host.startY, sp.start.x, sp.start.y) > 0.1) {
      replacement.push({ kind: 'Line', layer, net, width: host.width, startX: host.startX, startY: host.startY, endX: r3(sp.start.x), endY: r3(sp.start.y) });
    }
    replacement.push(...tr.prims);
    if (dist(sp.end.x, sp.end.y, host.endX, host.endY) > 0.1) {
      replacement.push({ kind: 'Line', layer, net, width: host.width, startX: r3(sp.end.x), startY: r3(sp.end.y), endX: host.endX, endY: host.endY });
    }
    curPrims.splice(hitIdx, 1, ...replacement);
    remCopperMil -= tr.deltaMil;
  }

  // Merge collinear touching Line segments at splice joints so checkClearance sees 0 false SAME_NET_CLR
  const merged = [];
  for (const p of curPrims) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === 'Line' && p.kind === 'Line' && dist(prev.endX, prev.endY, p.startX, p.startY) < 0.08) {
      const l1 = dist(prev.startX, prev.startY, prev.endX, prev.endY);
      const l2 = dist(p.startX, p.startY, p.endX, p.endY);
      if (l1 > 0.05 && l2 > 0.05) {
        const cross = ((prev.endX - prev.startX) * (p.endY - p.startY) - (prev.endY - prev.startY) * (p.endX - p.startX)) / (l1 * l2);
        const dot = ((prev.endX - prev.startX) * (p.endX - p.startX) + (prev.endY - prev.startY) * (p.endY - p.startY)) / (l1 * l2);
        if (Math.abs(cross) < 1e-3 && dot > 0.99) {
          prev.endX = p.endX;
          prev.endY = p.endY;
          continue;
        }
      }
    }
    merged.push(p);
  }
  const mf = calcMetrics(merged);
  return {
    prims: merged,
    rawMm: mf.rawMm,
    effMm: mf.effMm,
    deficitMm: +Math.max(0, targetLengthMm - mf.cur).toFixed(4),
  };
}
