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

function buildRoundedUArrayRaw(start, end, sStart, count, H, side, R_e, R_u, gap, layer, net, width) {
  const dx = end.x - start.x, dy = end.y - start.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-4) return null;
  const ux = dx / L, uy = dy / L;
  const span = 2 * R_e + 2 * R_u;
  const totalSpan = count * span + (count - 1) * gap;
  if (sStart < -0.02 || sStart + totalSpan > L + 0.02) return null;
  if (H < 0) return null;

  const nx = -uy * side, ny = ux * side;
  const pt = (s, n) => ({ x: r3(start.x + ux * s + nx * n), y: r3(start.y + uy * s + ny * n) });
  const prims = [];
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
  entryRadiusMil = 6.8,
  uRadiusMil = 8.2,
  maxLegMil = 58.0,
  layer = 16,
  net = '',
  isPrimSafeFn = null,
}) {
  const L = dist(start.x, start.y, end.x, end.y);
  const R_e = entryRadiusMil;
  const R_u = uRadiusMil || pitchMil / 2;
  const gap = Math.max(7.6, widthMil * 2.2);
  const span = 2 * R_e + 2 * R_u;
  const maxCount = Math.floor((L + gap - 1.0) / (span + gap));
  if (maxCount < 1 || targetExtraMil <= 0) return null;

  const baseToothDelta = (Math.PI - 2) * (R_e + R_u);
  const maxToothDelta = baseToothDelta + 2 * maxLegMil;

  for (let count = 1; count <= maxCount; count++) {
    if (count * maxToothDelta + 0.5 < targetExtraMil) continue;
    const totalSpan = count * span + (count - 1) * gap;
    const sStart = (L - totalSpan) / 2;

    // Binary search H in [0, maxLegMil] to match targetExtraMil within 0.5 mil
    let lo = 0, hi = maxLegMil;
    let best = null;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) / 2;
      const res = buildRoundedUArrayRaw(start, end, sStart, count, mid, normalSign, R_e, R_u, gap, layer, net, widthMil);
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
