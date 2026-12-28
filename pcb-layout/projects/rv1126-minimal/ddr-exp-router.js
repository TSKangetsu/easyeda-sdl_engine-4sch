import fs from 'fs';
import path from 'path';
import { PcbRouter } from '../../compiler/pcb-router.js';

const SNAPSHOT_PATH = path.resolve('pcb-layout/test/ddr-exp/board-state-clean.json');
const PATCH_OUT_PATH = path.resolve('pcb-layout/test/ddr-exp/ddr-route-patch.json');

const MICRO_HOLE = 5.91; // 0.150 mm
const MICRO_DIA = 11.90; // 0.302 mm (>= 0.075 mm JLCPCB annular ring)
const DIFF_WIDTH = 4.0;  // 0.1016 mm (>= 0.100 mm diff-pair min)
const SIG_WIDTH = 3.55;  // 0.090 mm (>= 0.089 mm AcroPi-A legal; opens 100% of 0.65mm BGA via channels)

const BYTE_GROUPS = [
  {
    name: 'LPDDR4_DQA_00-07',
    shortName: 'Byte0',
    layer: 16, // SIG3
    dqs: { name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N' },
    nets: ['DDR_DQ0', 'DDR_DQ1', 'DDR_DQ2', 'DDR_DQ3', 'DDR_DQ4', 'DDR_DQ5', 'DDR_DQ6', 'DDR_DQ7', 'DDR_DM0', 'DDR_DQS0P', 'DDR_DQS0N']
  },
  {
    name: 'LPDDR4_DQA_08-15',
    shortName: 'Byte1',
    layer: 18, // SIG5
    dqs: { name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N' },
    nets: ['DDR_DQ8', 'DDR_DQ9', 'DDR_DQ10', 'DDR_DQ11', 'DDR_DQ12', 'DDR_DQ13', 'DDR_DQ14', 'DDR_DQ15', 'DDR_DM1', 'DDR_DQS1P', 'DDR_DQS1N']
  },
  {
    name: 'LPDDR4_DQB_00-07',
    shortName: 'Byte2',
    layer: 16, // SIG3
    dqs: { name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N' },
    nets: ['DDR_DQ16', 'DDR_DQ17', 'DDR_DQ18', 'DDR_DQ19', 'DDR_DQ20', 'DDR_DQ21', 'DDR_DQ22', 'DDR_DQ23', 'DDR_DM2', 'DDR_DQS2P', 'DDR_DQS2N']
  },
  {
    name: 'LPDDR4_DQB_08-15',
    shortName: 'Byte3',
    layer: 18, // SIG5
    dqs: { name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N' },
    nets: ['DDR_DQ24', 'DDR_DQ25', 'DDR_DQ26', 'DDR_DQ27', 'DDR_DQ28', 'DDR_DQ29', 'DDR_DQ30', 'DDR_DQ31', 'DDR_DM3', 'DDR_DQS3P', 'DDR_DQS3N']
  }
];

// Round 4 compact rot=0° U19 placement (U1↔U19 edge gap = 160 mil) — exact 9.00 mil 45°-mitered coupled centerlines!
// Uses U19's 94-mil empty horizontal central canyon (Y=995..1051) so zero diff pairs cross each other!
const DIFF_PAIRS = [
  {
    name: 'DDR_CLK', p: 'DDR_CLKP', n: 'DDR_CLKN', layer: 16, halfSep: 4.5, flipSign: -1, dir: 1,
    centerline: [[1521, 1392], [1521, 1350], [1632, 1239], [1632, 1184]]
  },
  {
    name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N', layer: 16, halfSep: 4.5, flipSign: 1, dir: 1,
    centerline: [[1848, 1385], [1848, 915]]
  },
  {
    name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N', layer: 16, halfSep: 4.5, flipSign: 1, dir: 1,
    centerline: [[1792, 1475], [1858, 1475], [1878, 1455], [1878, 862], [1858, 842], [1425, 842], [1402, 865]]
  },
  {
    name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N', layer: 18, halfSep: 4.5, flipSign: -1, dir: -1,
    centerline: [[1556, 1390], [1556, 1360], [1496, 1300], [1315, 1300], [1315, 1205], [1336, 1184], [1376, 1184]]
  },
  {
    name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N', layer: 18, halfSep: 4.5, flipSign: -1, dir: -1,
    centerline: [[1408, 1462], [1295, 1349], [1295, 1060], [1335, 1020], [1725, 1020], [1760, 1055]]
  }
];

const r2 = v => Math.round(v * 100) / 100;

function createRouter(board, allowedLayers, { step = 1.5, trackWidth = SIG_WIDTH, minClearance = 4.38 } = {}) {
  const allLayers = [1, 15, 16, 17, 18, 2];
  const forbid = allLayers.filter(l => !allowedLayers.includes(l));
  return new PcbRouter({
    boardWidth: board.width || 3400,
    boardHeight: board.height || 2440,
    step,
    layers: allLayers,
    forbidPlanarLayers: forbid,
    trackWidth,
    viaHole: MICRO_HOLE,
    viaDia: MICRO_DIA,
    stdViaHole: MICRO_HOLE,
    stdViaDia: MICRO_DIA,
    minClearance,
    pad2TrackMin: 4.30,
    via2TrackMin: 4.26,
    pad2ViaMin: 5.15,
    hole2HoleMin: 12.00,
    hole2TrackMin: 7.08,
    margin: 40
  });
}

/**
 * Convert any tiny non-45° stub into exact H/V + 45° segments, preserving continuous clearance & >= 90° junctions.
 */
function sanitize45Segments(segs, router = null) {
  const out = [];
  for (const s of segs) {
    const dx = s.ex - s.sx;
    const dy = s.ey - s.sy;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    if (Math.hypot(dx, dy) < 0.18) continue;
    if (adx <= 0.08 || ady <= 0.08 || Math.abs(adx - ady) <= 0.08) {
      out.push({ ...s, sx: r2(s.sx), sy: r2(s.sy), ex: r2(s.ex), ey: r2(s.ey) });
    } else {
      const diag = Math.min(adx, ady);
      const opt1 = [
        [r2(s.sx), r2(s.sy)],
        [r2(s.sx + Math.sign(dx) * diag), r2(s.sy + Math.sign(dy) * diag)],
        [r2(s.ex), r2(s.ey)]
      ];
      const opt2 = [
        [r2(s.sx), r2(s.sy)],
        adx > ady ? [r2(s.ex - Math.sign(dx) * diag), r2(s.sy)] : [r2(s.sx), r2(s.ey - Math.sign(dy) * diag)],
        [r2(s.ex), r2(s.ey)]
      ];
      const isOptSafe = (opt) => {
        if (!router) return true;
        const nid = router.getNetId(s.net);
        for (let k = 0; k < opt.length - 1; k++) {
          if (Math.hypot(opt[k + 1][0] - opt[k][0], opt[k + 1][1] - opt[k][1]) < 0.18) continue;
          if (!router.isContinuousSegSafe(nid, s.layer, opt[k][0], opt[k][1], opt[k + 1][0], opt[k + 1][1], s.w)) return false;
        }
        return true;
      };
      let chosen = isOptSafe(opt1) ? opt1 : (isOptSafe(opt2) ? opt2 : opt1);
      const prev = out[out.length - 1];
      if (prev && prev.net === s.net && prev.layer === s.layer && Math.hypot(prev.ex - s.sx, prev.ey - s.sy) < 0.3) {
        const pl = Math.hypot(prev.ex - prev.sx, prev.ey - prev.sy);
        if (pl > 0.2) {
          const pvx = (prev.sx - prev.ex) / pl, pvy = (prev.sy - prev.ey) / pl;
          const v1x = chosen[1][0] - chosen[0][0], v1y = chosen[1][1] - chosen[0][1];
          const l1 = Math.hypot(v1x, v1y);
          const other = chosen === opt1 ? opt2 : opt1;
          if (l1 > 0.1 && (pvx * v1x + pvy * v1y) / l1 > 0.05 && isOptSafe(other)) {
            chosen = other;
          }
        }
      }
      for (let k = 0; k < chosen.length - 1; k++) {
        if (Math.hypot(chosen[k + 1][0] - chosen[k][0], chosen[k + 1][1] - chosen[k][1]) >= 0.18) {
          out.push({ ...s, sx: chosen[k][0], sy: chosen[k][1], ex: chosen[k + 1][0], ey: chosen[k + 1][1] });
        }
      }
    }
  }
  return out;
}

function fixAcuteJunctions(lines, router = null) {
  const byKey = new Map();
  for (const l of lines) {
    const k = `${l.net}|${l.layer}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ ...l });
  }
  const isRepSafe = (rep) => {
    if (!router) return true;
    for (const s of rep) {
      if (Math.hypot(s.ex - s.sx, s.ey - s.sy) < 0.2) continue;
      if (!router.isContinuousSegSafe(router.getNetId(s.net), s.layer, s.sx, s.sy, s.ex, s.ey, s.w)) return false;
    }
    return true;
  };
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    if (k.endsWith('|1')) { result.push(...segs); continue; } // Never mutate verified Step 1 L1 BGA fanout stubs!
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 6) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const a = segs[i];
        const la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
        if (la < 0.2) { segs.splice(i, 1); changed = true; break; }
        for (let j = i + 1; j < segs.length; j++) {
          const b = segs[j];
          const lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
          if (lb < 0.2) { segs.splice(j, 1); changed = true; break; }

          let ax0, ay0, bx0, by0, vx, vy, shared = false;
          if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.3) {
            vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.ex; by0 = b.ey; shared = true;
          } else if (Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.3) {
            vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.sx; by0 = b.sy; shared = true;
          } else if (Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.3) {
            vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.ex; by0 = b.ey; shared = true;
          } else if (Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.3) {
            vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.sx; by0 = b.sy; shared = true;
          }
          if (!shared) continue;

          const vaX = (ax0 - vx) / la, vaY = (ay0 - vy) / la;
          const vbX = (bx0 - vx) / lb, vbY = (by0 - vy) / lb;
          const dot = vaX * vbX + vaY * vbY;
          if (dot > 0.05) {
            if (Math.min(la, lb) <= 8.0) {
              const rep = sanitize45Segments([{ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: bx0, ey: by0, w: Math.min(a.w, b.w) }], router);
              if (isRepSafe(rep)) {
                segs.splice(j, 1);
                segs.splice(i, 1, ...rep);
                changed = true;
                break;
              }
            } else {
              const trim = Math.min(3.5, la * 0.3, lb * 0.3);
              const nxA = r2(vx + vaX * trim), nyA = r2(vy + vaY * trim);
              const nxB = r2(vx + vbX * trim), nyB = r2(vy + vbY * trim);
              const rep = [
                { net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: nxA, ey: nyA, w: a.w },
                ...sanitize45Segments([{ net: a.net, layer: a.layer, sx: nxA, sy: nyA, ex: nxB, ey: nyB, w: Math.min(a.w, b.w) }], router),
                { net: b.net, layer: b.layer, sx: nxB, sy: nyB, ex: bx0, ey: by0, w: b.w }
              ];
              if (isRepSafe(rep)) {
                segs.splice(j, 1);
                segs.splice(i, 1, ...rep);
                changed = true;
                break;
              }
            }
          }
        }
        if (changed) break;
      }
    }
    result.push(...segs);
  }
  return result;
}

/**
 * Eliminate EVERY 90° right-angle corner (85°..95°) by replacing it with a clearance-verified 45° miter bevel (135° obtuse angles)!
 * Guarantees rightAngleCount === 0 across all layers!
 */
function miterRightAngles45(lines, router = null) {
  const byKey = new Map();
  for (const l of lines) {
    const k = `${l.net}|${l.layer}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ ...l });
  }
  const isSafe = (net, layer, sx, sy, ex, ey, w) => {
    if (!router) return true;
    return router.isContinuousSegSafe(router.getNetId(net), layer, sx, sy, ex, ey, w);
  };
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    if (k.endsWith('|1')) { result.push(...segs); continue; } // L1 fanout is already 45° / 135°
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 400) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const a = segs[i];
        const la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
        if (la < 0.2) continue;
        for (let j = i + 1; j < segs.length; j++) {
          const b = segs[j];
          const lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
          if (lb < 0.2) continue;

          let ax0, ay0, bx0, by0, vx, vy, shared = false;
          if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.08) {
            vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.ex; by0 = b.ey; shared = true;
          } else if (Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.08) {
            vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.sx; by0 = b.sy; shared = true;
          } else if (Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.08) {
            vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.ex; by0 = b.ey; shared = true;
          } else if (Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.08) {
            vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.sx; by0 = b.sy; shared = true;
          }
          if (!shared) continue;

          const vaX = (ax0 - vx) / la, vaY = (ay0 - vy) / la;
          const vbX = (bx0 - vx) / lb, vbY = (by0 - vy) / lb;
          const dot = vaX * vbX + vaY * vbY;
          if (Math.abs(dot) <= 0.12) {
            let placed = false;
            const minL = Math.min(la, lb), maxL = Math.max(la, lb);
            if (minL <= 0.55 && maxL >= minL + 0.25) {
              const aIsShort = la <= lb;
              const sX = aIsShort ? ax0 : bx0, sY = aIsShort ? ay0 : by0;
              const lEndX = aIsShort ? bx0 : ax0, lEndY = aIsShort ? by0 : ay0;
              const lvX = aIsShort ? vbX : vaX, lvY = aIsShort ? vbY : vaY;
              const pX = r2(vx + lvX * minL), pY = r2(vy + lvY * minL);
              const wMin = Math.min(a.w, b.w);
              const dx1 = Math.abs(pX - sX), dy1 = Math.abs(pY - sY);
              const dx2 = Math.abs(lEndX - pX), dy2 = Math.abs(lEndY - pY);
              const ok45_1 = dx1 <= 0.06 || dy1 <= 0.06 || Math.abs(dx1 - dy1) <= 0.06;
              const ok45_2 = dx2 <= 0.06 || dy2 <= 0.06 || Math.abs(dx2 - dy2) <= 0.06;
              // Ensure replacing sX->vx with sX->pX does NOT create an acute angle with any segment meeting at (sX, sY)
              let createsAcute = false;
              const nLen1 = Math.hypot(pX - sX, pY - sY);
              if (nLen1 >= 0.18) {
                const nvx = (pX - sX) / nLen1, nvy = (pY - sY) / nLen1;
                for (let m = 0; m < segs.length; m++) {
                  if (m === i || m === j) continue;
                  const s = segs[m];
                  const lm = Math.hypot(s.ex - s.sx, s.ey - s.sy);
                  if (lm < 0.18) continue;
                  if (Math.hypot(s.sx - sX, s.sy - sY) < 0.08) {
                    if (nvx * ((s.ex - s.sx) / lm) + nvy * ((s.ey - s.sy) / lm) > 0.15) { createsAcute = true; break; }
                  } else if (Math.hypot(s.ex - sX, s.ey - sY) < 0.08) {
                    if (nvx * ((s.sx - s.ex) / lm) + nvy * ((s.sy - s.ey) / lm) > 0.15) { createsAcute = true; break; }
                  }
                }
              }
              if (!createsAcute && ok45_1 && ok45_2 && nLen1 >= 0.18 && Math.hypot(dx2, dy2) >= 0.18 &&
                  isSafe(a.net, a.layer, sX, sY, pX, pY, wMin)) {
                const rep = [
                  { net: a.net, layer: a.layer, sx: sX, sy: sY, ex: pX, ey: pY, w: wMin },
                  { net: a.net, layer: a.layer, sx: pX, sy: pY, ex: lEndX, ey: lEndY, w: aIsShort ? b.w : a.w }
                ];
                segs.splice(j, 1);
                segs.splice(i, 1, ...rep);
                changed = true;
                placed = true;
              }
            }
            if (!placed) {
              const maxC = minL * 0.42;
              const cands = [6.0, 4.5, 3.5, 2.5, 1.8, 1.2, 0.8, 0.55, 0.40, 0.28].filter(c => c <= maxC + 1e-3).map(c => Math.min(c, maxC));
              if (cands.length === 0 && maxC >= 0.18) cands.push(maxC);
              for (const c of cands) {
                const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
                const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
                if (Math.hypot(pBx - pAx, pBy - pAy) < 0.20) continue;
                if (!isSafe(a.net, a.layer, pAx, pAy, pBx, pBy, Math.min(a.w, b.w))) continue;
                const rep = [];
                if (Math.hypot(pAx - ax0, pAy - ay0) >= 0.18) rep.push({ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: pAx, ey: pAy, w: a.w });
                rep.push({ net: a.net, layer: a.layer, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: Math.min(a.w, b.w) });
                if (Math.hypot(bx0 - pBx, by0 - pBy) >= 0.18) rep.push({ net: b.net, layer: b.layer, sx: pBx, sy: pBy, ex: bx0, ey: by0, w: b.w });
                segs.splice(j, 1);
                segs.splice(i, 1, ...rep);
                changed = true;
                placed = true;
                break;
              }
            }
            if (!placed && minL <= 0.50) {
              // Case 3: Tiny 45°+45° 90° V-notch -> replace with direct 45°-sanitized bridge ax0 -> bx0
              const br = sanitize45Segments([{ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: bx0, ey: by0, w: Math.min(a.w, b.w) }], router);
              if (br.length > 0 && br.every(s => isSafe(a.net, a.layer, s.sx, s.sy, s.ex, s.ey, s.w))) {
                segs.splice(j, 1);
                segs.splice(i, 1, ...br);
                changed = true;
                placed = true;
              }
            }
            if (placed) break;
          }
        }
        if (changed) break;
      }
    }
    result.push(...segs);
  }
  return result;
}

/**
 * Upgrade any short <2.2 mil 45° micro-bevel bridging two perpendicular H/V segments into a crisp 2.5–5.0 mil 135° bevel!
 * Eliminates visually sharp "<0.5 mil micro-bevels" and 0.5-mil bucket right-angle false positives!
 */
function widenMicroBevels45(lines, router = null) {
  const byKey = new Map();
  for (const l of lines) {
    const k = `${l.net}|${l.layer}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ ...l });
  }
  const isSafe = (net, layer, sx, sy, ex, ey, w) => {
    if (!router) return true;
    return router.isContinuousSegSafe(router.getNetId(net), layer, sx, sy, ex, ey, w);
  };
  const diffNetSet = new Set([...DIFF_PAIRS.flatMap(d => [d.p, d.n]), 'DDR_DQ8', 'DDR_DQ18']);
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    const netName = k.split('|')[0];
    if (k.endsWith('|1') || diffNetSet.has(netName)) { result.push(...segs); continue; }
    let changed = true, guard = 0;
    while (changed && guard++ < 300) {
      changed = false;
      for (let dIdx = 0; dIdx < segs.length; dIdx++) {
        const d = segs[dIdx];
        const ddx = Math.abs(d.ex - d.sx), ddy = Math.abs(d.ey - d.sy);
        const dLen = Math.hypot(ddx, ddy);
        if (ddx <= 0.08 || ddy <= 0.08 || dLen >= 2.2) continue;
        // Find the unique segment meeting (d.sx, d.sy) and the unique segment meeting (d.ex, d.ey)
        let aIdx = -1, bIdx = -1, aCount = 0, bCount = 0;
        for (let i = 0; i < segs.length; i++) {
          if (i === dIdx) continue;
          const s = segs[i];
          if (Math.hypot(s.sx - d.sx, s.sy - d.sy) < 0.10 || Math.hypot(s.ex - d.sx, s.ey - d.sy) < 0.10) { aIdx = i; aCount++; }
          if (Math.hypot(s.sx - d.ex, s.sy - d.ey) < 0.10 || Math.hypot(s.ex - d.ex, s.ey - d.ey) < 0.10) { bIdx = i; bCount++; }
        }
        if (aCount !== 1 || bCount !== 1 || aIdx === bIdx) continue;
        const a = segs[aIdx], b = segs[bIdx];
        const la = Math.hypot(a.ex - a.sx, a.ey - a.sy), lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
        if (la < 0.3 || lb < 0.3) continue;
        const aStartIsD = Math.hypot(a.sx - d.sx, a.sy - d.sy) < 0.10;
        const ax0 = aStartIsD ? a.ex : a.sx, ay0 = aStartIsD ? a.ey : a.sy;
        const bStartIsD = Math.hypot(b.sx - d.ex, b.sy - d.ey) < 0.10;
        const bx0 = bStartIsD ? b.ex : b.sx, by0 = bStartIsD ? b.ey : b.sy;
        const vaX = (ax0 - d.sx) / la, vaY = (ay0 - d.sy) / la;
        const vbX = (bx0 - d.ex) / lb, vbY = (by0 - d.ey) / lb;
        if (Math.abs(vaX * vbX + vaY * vbY) > 0.09) continue; // Only perpendicular H/V pairs!
        // Reconstruct virtual 90° corner (vx, vy)
        const cCur = Math.abs(d.ex - d.sx);
        const vx = r2(d.sx - vaX * cCur), vy = r2(d.sy - vaY * cCur);
        const totA = la + cCur, totB = lb + cCur;
        const maxC = Math.min(totA - 0.25, totB - 0.25, Math.min(totA, totB) * 0.72);
        if (maxC <= cCur + 0.12) continue;
        const cands = [4.5, 3.5, 2.8, 2.2, 1.8, 1.4, 1.0, 0.75, 0.55].filter(c => c > cCur + 0.12 && c <= maxC + 1e-3).map(c => Math.min(c, maxC));
        if (cands.length === 0 && maxC >= 0.42) cands.push(r2(maxC));
        for (const c of cands) {
          const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
          const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
          if (Math.hypot(pAx - ax0, pAy - ay0) < 0.25 || Math.hypot(bx0 - pBx, by0 - pBy) < 0.25) continue;
          if (!isSafe(d.net, d.layer, pAx, pAy, pBx, pBy, d.w)) continue;
          const newA = { net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: pAx, ey: pAy, w: a.w };
          const newD = { net: d.net, layer: d.layer, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: d.w };
          const newB = { net: b.net, layer: b.layer, sx: pBx, sy: pBy, ex: bx0, ey: by0, w: b.w };
          const idxs = [aIdx, dIdx, bIdx].sort((x, y) => y - x);
          for (const idx of idxs) segs.splice(idx, 1);
          segs.push(newA, newD, newB);
          changed = true;
          break;
        }
        if (changed) break;
      }
    }
    result.push(...segs);
  }
  return result;
}

/**
 * Graph-based pruning of ANY dangling antenna stub or unused orphan via on `net`!
 * Guarantees every segment endpoint either terminates on a pad, a valid layer-transition via, or another segment!
 */
function pruneDanglingStubsForNet(netSegs, netVias, padsForNet) {
  let segs = netSegs.map(s => ({ ...s }));
  let vias = netVias.map(v => ({ ...v }));

  const isEndpointAnchored = (x, y, layer, selfIdx) => {
    // 1. Anchored on a pad of this net?
    for (const p of padsForNet) {
      if ((p.layer === layer || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw || 5, p.hh || 5) + 0.6) {
        return true;
      }
    }
    // 2. Anchored on a via that actually connects to ANOTHER layer's segment?
    for (const v of vias) {
      if (Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5) {
        const hasOtherLayerSeg = segs.some((s, idx) =>
          idx !== selfIdx && s.layer !== layer &&
          Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, s.sx, s.sy, s.ex, s.ey)) <= v.dia / 2 + s.w / 2 + 0.4
        );
        if (hasOtherLayerSeg) return true;
      }
    }
    // 3. Connected to another segment on the SAME layer via STRICT centerline contact (<= 0.35 mil; NEVER fooled by 0.5 mil hooks!)
    for (let j = 0; j < segs.length; j++) {
      if (j === selfIdx) continue;
      const s = segs[j];
      if (s.layer !== layer) continue;
      if (Math.sqrt(PcbRouter.ptSegDistSq(x, y, s.sx, s.sy, s.ex, s.ey)) <= 0.35) {
        return true;
      }
    }
    return false;
  };

  let changed = true;
  let guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      if (!isEndpointAnchored(s.sx, s.sy, s.layer, i) || !isEndpointAnchored(s.ex, s.ey, s.layer, i)) {
        segs.splice(i, 1);
        changed = true;
      }
    }
  }

  // Also remove any unused vias that no longer connect >= 2 distinct layers
  vias = vias.filter(v => {
    const touchedLayers = new Set();
    for (const s of segs) {
      if (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, s.sx, s.sy, s.ex, s.ey)) <= v.dia / 2 + s.w / 2 + 0.5) {
        touchedLayers.add(s.layer);
      }
    }
    return touchedLayers.size >= 2;
  });

  return { segs, vias };
}

/**
 * Generate 100% uniform, symmetric 45°-beveled BGA dogbone fanout for all 71 DDR signal pads on U1 and U19.
 */
function buildUniformBgaFanout(snapshot, ddrNets) {
  const ddrSet = new Set(ddrNets);
  const fanoutLines = [];
  const fanoutVias = [];
  const viaByCompNet = { U1: new Map(), U19: new Map() };

  const chkRouter = createRouter(snapshot.board, [1], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.35 });
  chkRouter.loadBoardState({ pads: snapshot.pads, lines: [], vias: [], holes: [] });

  const u1Pads = snapshot.pads.filter(p => p.des === 'U1' && ddrSet.has(p.net));
  const u19Pads = snapshot.pads.filter(p => p.des === 'U19' && ddrSet.has(p.net));

  for (const p of u1Pads) {
    const vx = r2(p.x - 12.80);
    const vy = r2(p.y - 12.80);
    const w = /^(DDR_CLK|DDR_DQS)/.test(p.net) ? DIFF_WIDTH : SIG_WIDTH;
    const netId = chkRouter.getNetId(p.net);
    if (!chkRouter.isContinuousViaSafe(netId, vx, vy, MICRO_HOLE, MICRO_DIA)) {
      throw new Error(`U1 uniform fanout via unsafe for ${p.net} (${p.pNum}) at (${vx},${vy})`);
    }
    if (!chkRouter.isContinuousSegSafe(netId, 1, p.x, p.y, vx, vy, w)) {
      throw new Error(`U1 uniform fanout stub unsafe for ${p.net} (${p.pNum})`);
    }
    const via = { net: p.net, x: vx, y: vy, hole: MICRO_HOLE, dia: MICRO_DIA };
    const seg = { net: p.net, layer: 1, sx: r2(p.x), sy: r2(p.y), ex: vx, ey: vy, w };
    fanoutVias.push(via);
    fanoutLines.push(seg);
    chkRouter.addViaObstacle(via);
    chkRouter.addLineObstacle(seg);
    viaByCompNet.U1.set(p.net, via);
  }

  for (const p of u19Pads) {
    // Round 4 U19 is rot=0° (horizontal 0.65mm=25.59 mil X-pitch, vertical 0.80mm=31.50 mil Y-pitch):
    // 45° diagonal (+12.80, +12.80) -> short vertical (+12.80, +15.75) gives 135° obtuse dogbone with 7.45 mil pad-via & 19.68 mil H2H!
    const mx = r2(p.x + 12.80);
    const my = r2(p.y + 12.80);
    const vx = r2(p.x + 12.80);
    const vy = r2(p.y + 15.75);
    const w = /^(DDR_CLK|DDR_DQS)/.test(p.net) ? DIFF_WIDTH : SIG_WIDTH;
    const netId = chkRouter.getNetId(p.net);
    if (!chkRouter.isContinuousViaSafe(netId, vx, vy, MICRO_HOLE, MICRO_DIA)) {
      throw new Error(`U19 uniform fanout via unsafe for ${p.net} (${p.pNum}) at (${vx},${vy})`);
    }
    if (!chkRouter.isContinuousSegSafe(netId, 1, p.x, p.y, mx, my, w) ||
        !chkRouter.isContinuousSegSafe(netId, 1, mx, my, vx, vy, w)) {
      throw new Error(`U19 uniform fanout stub unsafe for ${p.net} (${p.pNum})`);
    }
    const via = { net: p.net, x: vx, y: vy, hole: MICRO_HOLE, dia: MICRO_DIA };
    const seg1 = { net: p.net, layer: 1, sx: r2(p.x), sy: r2(p.y), ex: mx, ey: my, w };
    const seg2 = { net: p.net, layer: 1, sx: mx, sy: my, ex: vx, ey: vy, w };
    fanoutVias.push(via);
    fanoutLines.push(seg1, seg2);
    chkRouter.addViaObstacle(via);
    chkRouter.addLineObstacle(seg1);
    chkRouter.addLineObstacle(seg2);
    viaByCompNet.U19.set(p.net, via);
  }

  return { fanoutLines, fanoutVias, viaByCompNet };
}

function mergeCollinearSegments(segs) {
  const out = [];
  for (const s of segs) {
    if (Math.hypot(s.ex - s.sx, s.ey - s.sy) < 0.2) continue;
    const prev = out[out.length - 1];
    if (prev && prev.net === s.net && prev.layer === s.layer && Math.abs(prev.w - s.w) < 0.05 &&
        Math.hypot(prev.ex - s.sx, prev.ey - s.sy) < 0.08) {
      const dx1 = prev.ex - prev.sx, dy1 = prev.ey - prev.sy;
      const dx2 = s.ex - s.sx, dy2 = s.ey - s.sy;
      const l1 = Math.hypot(dx1, dy1), l2 = Math.hypot(dx2, dy2);
      if (l1 > 0.1 && l2 > 0.1 && Math.abs((dx1 * dy2 - dy1 * dx2) / (l1 * l2)) < 1e-3 && (dx1 * dx2 + dy1 * dy2) > 0) {
        prev.ex = s.ex;
        prev.ey = s.ey;
        continue;
      }
    }
    out.push({ ...s });
  }
  return out;
}

/**
 * Tight magnetic differential-pair corridor builder sampled directly from P's final 45°-chamfered segments!
 * Target center-to-center = 9.0 - 10.5 mil (strictly <= 12.0 mil tight coupling!).
 */
function buildTightDiffCorridorFromSegments(router, pSegs, targetLayerIdx) {
  const map = new Map();
  const nearSet = new Set();
  const { W, H, area, step } = router;
  const minPitchMil = DIFF_WIDTH + router.minClearance + 0.15; // ~8.50 mil
  const idealMaxMil = 9.8;
  const tightMaxMil = 10.8;
  const nearRadMil = 11.2; // anything > 11.2 mil pays heavy strayPenalty!
  const nearRadCells = Math.ceil(nearRadMil / step);

  const visitedCenters = new Set();
  for (const s of pSegs) {
    const len = Math.hypot(s.ex - s.sx, s.ey - s.sy);
    const steps = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const px = s.sx + (s.ex - s.sx) * t;
      const py = s.sy + (s.ey - s.sy) * t;
      const gx = Math.round(px / step);
      const gy = Math.round(py / step);
      const ckey = gy * W + gx;
      if (visitedCenters.has(ckey)) continue;
      visitedCenters.add(ckey);

      for (let oy = -nearRadCells; oy <= nearRadCells; oy++) {
        const ny = gy + oy;
        if (ny < 2 || ny >= H - 2) continue;
        for (let ox = -nearRadCells; ox <= nearRadCells; ox++) {
          const nx = gx + ox;
          if (nx < 2 || nx >= W - 2) continue;
          const distMil = Math.hypot(ox * step, oy * step);
          if (distMil > nearRadMil) continue;
          const ns = targetLayerIdx * area + ny * W + nx;
          nearSet.add(ns);
          if (distMil >= minPitchMil - 0.3 && distMil <= tightMaxMil) {
            const bonus = distMil <= idealMaxMil ? 2.4 : 1.45;
            if (bonus > (map.get(ns) || 0)) map.set(ns, bonus);
          }
        }
      }
    }
  }
  return { map, nearSet };
}

/**
 * Measure percentage of inner-layer length of a differential pair that is tightly coupled (center-to-center <= 12.0 mil).
 */
function measureDiffPairCoupling(lines, dp) {
  const pSegs = lines.filter(l => l.net === dp.p && l.layer === dp.layer);
  const nSegs = lines.filter(l => l.net === dp.n && l.layer === dp.layer);
  let totalLen = 0, coupledLen = 0, maxSep = 0, sumSep = 0;
  for (const s of pSegs) {
    const len = Math.hypot(s.ex - s.sx, s.ey - s.sy);
    const steps = Math.max(1, Math.ceil(len / 5));
    const ds = len / steps;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      const px = s.sx + (s.ex - s.sx) * t;
      const py = s.sy + (s.ey - s.sy) * t;
      let minD2 = Infinity;
      for (const ns of nSegs) {
        const d2 = PcbRouter.ptSegDistSq(px, py, ns.sx, ns.sy, ns.ex, ns.ey);
        if (d2 < minD2) minD2 = d2;
      }
      const d = Math.sqrt(minD2);
      totalLen += ds;
      sumSep += d * ds;
      if (d > maxSep) maxSep = d;
      if (d <= 12.0) coupledLen += ds;
    }
  }
  return {
    coupledPct: totalLen > 0 ? r2((coupledLen / totalLen) * 100) : 0,
    avgSepMil: totalLen > 0 ? r2(sumSep / totalLen) : 0,
    maxSepMil: r2(maxSep)
  };
}

/**
 * Offset an H/V/45° 135°-beveled centerline polyline by ±halfSep to produce exact parallel 9.00 mil P & N trunks!
 * Every bend is synchronized 135° obtuse (0 right angles!).
 */
function buildOffsetPolyline45(centerPts, halfSep, flipSign, layer, netP, netN) {
  const n = centerPts.length;
  const segNormals = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = centerPts[i + 1][0] - centerPts[i][0];
    const dy = centerPts[i + 1][1] - centerPts[i][1];
    const len = Math.hypot(dx, dy);
    segNormals.push([-dy / len, dx / len]);
  }
  const ptsP = [], ptsN = [];
  for (let i = 0; i < n; i++) {
    let ox, oy;
    if (i === 0) {
      ox = segNormals[0][0] * halfSep;
      oy = segNormals[0][1] * halfSep;
    } else if (i === n - 1) {
      ox = segNormals[n - 2][0] * halfSep;
      oy = segNormals[n - 2][1] * halfSep;
    } else {
      const [n1x, n1y] = segNormals[i - 1];
      const [n2x, n2y] = segNormals[i];
      const denom = 1 + n1x * n2x + n1y * n2y;
      ox = ((n1x + n2x) / denom) * halfSep;
      oy = ((n1y + n2y) / denom) * halfSep;
    }
    const s = flipSign || 1;
    ptsP.push([r2(centerPts[i][0] + s * ox), r2(centerPts[i][1] + s * oy)]);
    ptsN.push([r2(centerPts[i][0] - s * ox), r2(centerPts[i][1] - s * oy)]);
  }
  const segsP = [], segsN = [];
  for (let i = 0; i < n - 1; i++) {
    segsP.push({ net: netP, layer, sx: ptsP[i][0], sy: ptsP[i][1], ex: ptsP[i + 1][0], ey: ptsP[i + 1][1], w: DIFF_WIDTH });
    segsN.push({ net: netN, layer, sx: ptsN[i][0], sy: ptsN[i][1], ex: ptsN[i + 1][0], ey: ptsN[i + 1][1], w: DIFF_WIDTH });
  }
  return { segsP, segsN, startP: ptsP[0], endP: ptsP[n - 1], startN: ptsN[0], endN: ptsN[n - 1] };
}

/**
 * Route a compact, tightly-coupled differential pair using an exact 9.00 mil 45°-mitered coupled polyline trunk
 * + short 1.0-mil-grid BGA breakout stubs (0 right angles, 0 native via DRC, <= 1.8 mil skew!).
 */
function routeCompactTightDiffPair(snapshot, allLines, allVias, dp, pS, pE, nS, nE, bounds) {
  const { segsP: trunkP, segsN: trunkN, startP, endP, startN, endN } = buildOffsetPolyline45(
    dp.centerline, dp.halfSep || 4.5, dp.flipSign || 1, dp.layer, dp.p, dp.n
  );

  const router = createRouter(snapshot.board, [dp.layer], { step: 1.0, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
  router.via2TrackMin = 4.60;
  router.hole2TrackMin = 7.55;
  router.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });

  const nidP = router.getNetId(dp.p);
  const nidN = router.getNetId(dp.n);
  for (const s of trunkP) {
    if (!router.isContinuousSegSafe(nidP, dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) {
      return { ok: false, reason: `TRUNK_P_COLLISION (${s.sx},${s.sy})->(${s.ex},${s.ey})` };
    }
  }
  for (const s of trunkN) {
    if (!router.isContinuousSegSafe(nidN, dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) {
      return { ok: false, reason: `TRUNK_N_COLLISION (${s.sx},${s.sy})->(${s.ex},${s.ey})` };
    }
  }
  // Add clipped trunk segments as FOREIGN obstacles ('__TRUNK_WALL__') so stubs NEVER short-circuit into the middle of trunkP/trunkN,
  // while leaving a 10-mil entry clearance around exact startP/endP/startN/endN!
  const addClippedTrunkWall = (segs) => {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const len = Math.hypot(s.ex - s.sx, s.ey - s.sy);
      const t0 = i === 0 ? Math.min(0.48, 15 / Math.max(1, len)) : 0;
      const t1 = i === segs.length - 1 ? Math.max(0.52, 1 - 15 / Math.max(1, len)) : 1;
      if (t1 - t0 > 0.05) {
        router.addLineObstacle({
          net: '__TRUNK_WALL__', layer: s.layer, w: s.w,
          sx: r2(s.sx + (s.ex - s.sx) * t0), sy: r2(s.sy + (s.ey - s.sy) * t0),
          ex: r2(s.sx + (s.ex - s.sx) * t1), ey: r2(s.sy + (s.ey - s.sy) * t1)
        });
      }
    }
  };
  addClippedTrunkWall(trunkP);
  addClippedTrunkWall(trunkN);
  // Tiny internal-only same-net terminal seeds at exact trunk endpoints so PcbRouter recognizes them on dp.layer!
  for (const [net, pt] of [[dp.p, startP], [dp.p, endP], [dp.n, startN], [dp.n, endN]]) {
    router.addLineObstacle({ net, layer: dp.layer, sx: pt[0], sy: pt[1], ex: r2(pt[0] + 0.4), ey: pt[1], w: DIFF_WIDTH });
  }

  const lockedIdx = router.layerToIdx.get(dp.layer);
  const routeStub = (net, sx, sy, ex, ey, partnerSegs = null) => {
    const opts = {
      trackWidth: DIFF_WIDTH, preferredLayers: [dp.layer], strictLayerPenalty: 40.0, ddrBounds: bounds, skipChamfer: false
    };
    if (partnerSegs && partnerSegs.length > 0) {
      const { map: guideMap, nearSet } = buildTightDiffCorridorFromSegments(router, partnerSegs, lockedIdx);
      opts.guideBonusMap = guideMap;
      opts.coupleCorridor = { layerIdx: lockedIdx, nearSet, strayPenalty: 45.0 };
    }
    const res = router.routeOneConnection(net, sx, sy, ex, ey, 2600000, opts);
    if (!res || res.vias.length > 0) return null;
    const matchS = (a, b) => a.net === b.net && a.layer === b.layer && Math.abs(a.sx - b.sx) < 0.05 && Math.abs(a.sy - b.sy) < 0.05 && Math.abs(a.ex - b.ex) < 0.05 && Math.abs(a.ey - b.ey) < 0.05;
    router.lines = router.lines.filter(l => !res.segments.some(s => matchS(l, s)));
    let clean = sanitize45Segments(res.segments, router);
    // Bridge any 0.10..2.0 mil grid-snap gap to exact (sx,sy) and (ex,ey) so pruneDanglingStubsForNet (<=0.35 mil) NEVER drops the trunk!
    const snapEndpoint = (tx, ty) => {
      let bestPt = null, bestD = Infinity;
      for (const s of clean) {
        for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const d = Math.hypot(px - tx, py - ty);
          if (d < bestD) { bestD = d; bestPt = [px, py]; }
        }
      }
      if (bestPt && bestD > 0.08 && bestD <= 2.5) {
        clean.push(...sanitize45Segments([{ net, layer: dp.layer, sx: bestPt[0], sy: bestPt[1], ex: r2(tx), ey: r2(ty), w: DIFF_WIDTH }], router));
      }
    };
    snapEndpoint(sx, sy);
    snapEndpoint(ex, ey);
    clean = miterRightAngles45(clean, router);
    for (const s of clean) router.addLineObstacle(s);
    return clean;
  };

  let pTop, nTop, pBot, nBot;
  if (Math.hypot(nS.x - startN[0], nS.y - startN[1]) < Math.hypot(pS.x - startP[0], pS.y - startP[1])) {
    nTop = routeStub(dp.n, nS.x, nS.y, startN[0], startN[1]);
    if (!nTop) return { ok: false, reason: 'N_TOP_FAIL' };
    pTop = routeStub(dp.p, pS.x, pS.y, startP[0], startP[1], nTop);
    if (!pTop) return { ok: false, reason: 'P_TOP_FAIL' };
  } else {
    pTop = routeStub(dp.p, pS.x, pS.y, startP[0], startP[1]);
    if (!pTop) return { ok: false, reason: 'P_TOP_FAIL' };
    nTop = routeStub(dp.n, nS.x, nS.y, startN[0], startN[1], pTop);
    if (!nTop) return { ok: false, reason: 'N_TOP_FAIL' };
  }
  if (Math.hypot(nE.x - endN[0], nE.y - endN[1]) < Math.hypot(pE.x - endP[0], pE.y - endP[1])) {
    nBot = routeStub(dp.n, endN[0], endN[1], nE.x, nE.y);
    if (!nBot) return { ok: false, reason: 'N_BOT_FAIL' };
    pBot = routeStub(dp.p, endP[0], endP[1], pE.x, pE.y, nBot);
    if (!pBot) return { ok: false, reason: 'P_BOT_FAIL' };
  } else {
    pBot = routeStub(dp.p, endP[0], endP[1], pE.x, pE.y);
    if (!pBot) return { ok: false, reason: 'P_BOT_FAIL' };
    nBot = routeStub(dp.n, endN[0], endN[1], nE.x, nE.y, pBot);
    if (!nBot) return { ok: false, reason: 'N_BOT_FAIL' };
  }

  const pruneNet = (net, rawSegs) => {
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const pruned = pruneDanglingStubsForNet(
      [...allLines.filter(l => l.net === net), ...rawSegs],
      allVias.filter(v => v.net === net),
      netPads
    );
    return pruned.segs.filter(s => s.layer === dp.layer);
  };

  let segsP = pruneNet(dp.p, [...pTop, ...trunkP, ...pBot]);
  let segsN = pruneNet(dp.n, [...nTop, ...trunkN, ...nBot]);
  const rawLenP = [...pTop, ...trunkP, ...pBot].reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  const rawLenN = [...nTop, ...trunkN, ...nBot].reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  const prunedLenP = segsP.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  const prunedLenN = segsN.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  if (prunedLenP < rawLenP * 0.75 || prunedLenN < rawLenN * 0.75) {
    return { ok: false, reason: `PRUNE_DROP P:${r2(rawLenP)}->${r2(prunedLenP)} N:${r2(rawLenN)}->${r2(prunedLenN)}` };
  }

  const eqRouter = createRouter(snapshot.board, [dp.layer], { step: 1.5, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
  eqRouter.via2TrackMin = 4.60;
  eqRouter.hole2TrackMin = 7.55;
  eqRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...allLines, ...segsP, ...segsN], vias: allVias });
  let lenP = eqRouter.getNetCopperLength(dp.p);
  let lenN = eqRouter.getNetCopperLength(dp.n);
  let diff = Math.abs(lenP - lenN);
  if (diff > 1.8) {
    if (lenP < lenN) segsP = tuneNetLength45(eqRouter, dp.p, segsP, dp.layer, diff, 1.2, 2.5);
    else segsN = tuneNetLength45(eqRouter, dp.n, segsN, dp.layer, diff, 1.2, 2.5);
    eqRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...allLines, ...segsP, ...segsN], vias: allVias });
    lenP = eqRouter.getNetCopperLength(dp.p);
    lenN = eqRouter.getNetCopperLength(dp.n);
    diff = Math.abs(lenP - lenN);
    if (diff > 3.0) {
      if (lenP < lenN) segsP = tuneNetLength45(eqRouter, dp.p, segsP, dp.layer, diff, 1.2, 18.0);
      else segsN = tuneNetLength45(eqRouter, dp.n, segsN, dp.layer, diff, 1.2, 18.0);
    }
  }

  return { ok: true, segments: [...segsP, ...segsN], vias: [] };
}

/**
 * High-precision 45°-mitered serpentine length tuner on the net's primary stripline layer.
 */
function tuneNetLength45(router, net, netLines, primaryLayer, deficitMil, targetTolMil = 6.0, maxWaveH = 240) {
  if (deficitMil <= targetTolMil) return netLines;
  const netId = router.getNetId(net);

  const otherLayerSegs = netLines.filter(s => s.layer !== primaryLayer);
  let innerSegs = mergeCollinearSegments(netLines.filter(s => s.layer === primaryLayer));

  router.lines = router.lines.filter(l => !innerSegs.some(s =>
    l.net === s.net && l.layer === s.layer &&
    Math.abs(l.sx - s.sx) < 0.05 && Math.abs(l.sy - s.sy) < 0.05 &&
    Math.abs(l.ex - s.ex) < 0.05 && Math.abs(l.ey - s.ey) < 0.05
  ));

  let remDeficit = deficitMil;
  const waveProfiles = maxWaveH <= 4.0
    ? [
        { b: 1.2, topW: 2.0, gap: 2.0, maxH: 0.4 },
        { b: 1.4, topW: 1.5, gap: 1.5, maxH: 0.0 }
      ]
    : [
        { b: 4.0, topW: 4.0, gap: 4.0, maxH: Math.min(140, maxWaveH) },
        { b: 3.0, topW: 4.0, gap: 3.0, maxH: Math.min(180, maxWaveH) },
        { b: 2.5, topW: 3.0, gap: 2.5, maxH: Math.min(220, maxWaveH) },
        { b: 1.5, topW: 2.0, gap: 2.0, maxH: Math.min(240, maxWaveH) }
      ];

  // Tiny 60x85 mil keepout over U19 R9/R10/R11/T11 (DDR_CS0N, ACTN, ODT0, RESETn) so Byte3 serpentines never seal off those 4 AddrCtrl pins!
  const inPinKeepout = (x, y) => x >= 1655 && x <= 1710 && y >= 1090 && y <= 1175;

  for (const prof of waveProfiles) {
    if (remDeficit <= targetTolMil) break;

    const segIndices = innerSegs
      .map((s, idx) => {
        const dx = s.ex - s.sx, dy = s.ey - s.sy;
        const len = Math.hypot(dx, dy);
        const isHV = Math.abs(dx) < 0.08 || Math.abs(dy) < 0.08;
        const mx = (s.sx + s.ex) / 2, my = (s.sy + s.ey) / 2;
        return { idx, len, isHV, blocked: maxWaveH > 4.0 && inPinKeepout(mx, my) };
      })
      .filter(x => x.isHV && !x.blocked && x.len >= 4 * prof.b + prof.topW + 10)
      .sort((a, b) => b.len - a.len);

    const replaced = new Map();

    for (const item of segIndices) {
      if (remDeficit <= targetTolMil) break;
      const seg = innerSegs[item.idx];
      const dx = seg.ex - seg.sx, dy = seg.ey - seg.sy;
      const len = Math.hypot(dx, dy);
      const ux = dx / len, uy = dy / len;
      const nxBase = -uy, nyBase = ux;

      const { b, topW, gap, maxH } = prof;
      const axisSpan = 4 * b + topW;
      const baseExtra = 4 * b * (Math.SQRT2 - 1);

      let cursor = 6.0;
      let curX = seg.sx + ux * cursor;
      let curY = seg.sy + uy * cursor;
      const pts = [[seg.sx, seg.sy], [curX, curY]];
      let side = 1;
      let addedAny = false;

      const baseOther = [];
      for (let i = 0; i < innerSegs.length; i++) {
        if (i === item.idx) continue;
        if (replaced.has(i)) baseOther.push(...replaced.get(i));
        else baseOther.push(innerSegs[i]);
      }

      while (remDeficit > targetTolMil && cursor + axisSpan + 6.0 <= len) {
        let placedWave = false;
        const estWavesLeft = Math.max(1, Math.floor((len - cursor - 6.0) / (axisSpan + gap)));
        const balancedExtra = Math.min(remDeficit, Math.max(baseExtra + 8, remDeficit / Math.min(estWavesLeft, 4)));
        const idealH = Math.max(0, Math.min(maxH, (remDeficit - baseExtra) / 2));
        const balH = Math.max(0, Math.min(maxH, (balancedExtra - baseExtra) / 2));

        const hCands = [...new Set([
          balH, idealH, idealH * 0.75, 110, 80, 56, 40, 28, 18, 12, 7, 3, 0
        ].map(v => Math.max(0, Math.min(maxH, Math.round(v * 2) / 2))))];

        for (const sgn of [side, -side]) {
          const nx = nxBase * sgn, ny = nyBase * sgn;
          for (const h of hCands) {
            const extra = 2 * h + baseExtra;
            if (extra > remDeficit + targetTolMil * 0.85 && h > 0) continue;

            const p0 = [curX, curY];
            const p1 = [curX + ux * b + nx * b, curY + uy * b + ny * b];
            const p2 = [p1[0] + nx * h, p1[1] + ny * h];
            const p3 = [p2[0] + ux * b + nx * b, p2[1] + uy * b + ny * b];
            const p4 = [p3[0] + ux * topW, p3[1] + uy * topW];
            const p5 = [p4[0] + ux * b - nx * b, p4[1] + uy * b - ny * b];
            const p6 = [p5[0] - nx * h, p5[1] - ny * h];
            const p7 = [curX + ux * axisSpan, curY + uy * axisSpan];
            const wave = [p0, p1, p2, p3, p4, p5, p6, p7];

            const curSegs = [];
            for (let k = 0; k < pts.length - 1; k++) {
              if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.2) {
                curSegs.push({ layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
              }
            }

            let safe = true;
            const builtWave = [];
            for (let k = 0; k < wave.length - 1; k++) {
              const [wx1, wy1] = wave[k], [wx2, wy2] = wave[k + 1];
              if (Math.hypot(wx2 - wx1, wy2 - wy1) < 0.15) continue;
              if (!router.isContinuousSegSafe(netId, seg.layer, wx1, wy1, wx2, wy2, seg.w)) {
                safe = false; break;
              }
              if (!router.isJunctionAngleSafe(netId, seg.layer, wx1, wy1, wx2, wy2, [...baseOther, ...curSegs, ...builtWave])) {
                safe = false; break;
              }
              const selfClrSq = (seg.w + 3.8) ** 2;
              for (const cs of baseOther) {
                if (cs.layer !== seg.layer) continue;
                if (Math.hypot(cs.sx - seg.sx, cs.sy - seg.sy) < 1.0 || Math.hypot(cs.ex - seg.sx, cs.ey - seg.sy) < 1.0 ||
                    Math.hypot(cs.sx - seg.ex, cs.sy - seg.ex) < 1.0 || Math.hypot(cs.ex - seg.ex, cs.ey - seg.ey) < 1.0) continue;
                if (PcbRouter.segSegDistSq(wx1, wy1, wx2, wy2, cs.sx, cs.sy, cs.ex, cs.ey) < selfClrSq) {
                  safe = false; break;
                }
              }
              if (!safe) break;
              builtWave.push({ layer: seg.layer, sx: wx1, sy: wy1, ex: wx2, ey: wy2, w: seg.w });
            }

            if (safe) {
              for (let k = 1; k < wave.length; k++) {
                if (Math.hypot(wave[k][0] - pts[pts.length - 1][0], wave[k][1] - pts[pts.length - 1][1]) >= 0.2) {
                  pts.push(wave[k]);
                }
              }
              cursor += axisSpan + gap;
              if (cursor < len - 2.0) {
                curX = seg.sx + ux * cursor;
                curY = seg.sy + uy * cursor;
                pts.push([curX, curY]);
              }
              remDeficit -= extra;
              side = -sgn;
              placedWave = true;
              addedAny = true;
              break;
            }
          }
          if (placedWave) break;
        }
        if (!placedWave) {
          cursor += 5.0;
          if (cursor < len - 2.0) {
            curX = seg.sx + ux * cursor;
            curY = seg.sy + uy * cursor;
            pts.push([curX, curY]);
          }
        }
      }

      if (addedAny) {
        if (Math.hypot(seg.ex - pts[pts.length - 1][0], seg.ey - pts[pts.length - 1][1]) >= 0.2) {
          pts.push([seg.ex, seg.ey]);
        }
        const newSegs = [];
        for (let k = 0; k < pts.length - 1; k++) {
          if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.2) {
            newSegs.push({
              net,
              layer: seg.layer,
              sx: r2(pts[k][0]),
              sy: r2(pts[k][1]),
              ex: r2(pts[k + 1][0]),
              ey: r2(pts[k + 1][1]),
              w: seg.w
            });
          }
        }
        replaced.set(item.idx, newSegs);
      }
    }

    if (replaced.size > 0) {
      const nextInner = [];
      for (let i = 0; i < innerSegs.length; i++) {
        if (replaced.has(i)) nextInner.push(...replaced.get(i));
        else nextInner.push(innerSegs[i]);
      }
      innerSegs = mergeCollinearSegments(nextInner);
    }
  }

  for (const s of innerSegs) router.addLineObstacle(s);
  return [...otherLayerSegs, ...innerSegs];
}

/**
 * Full offline geometric, DFM, topology (0 dangling stubs!), reference-plane, and SI verifier.
 */
function runOfflineAudit(snapshot, lines, vias, ddrNets, fanoutLineKeySet) {
  const errors = {
    trackToTrack: [],
    trackToPad: [],
    trackToVia: [],
    padToVia: [],
    viaToVia: [],
    non45: [],
    acuteAngles: [],
    rightAngles: [],
    layerViolations: [],
    l1NonFanoutJumpers: [],
    danglingStubs: [],
    disconnected: []
  };

  const pads = snapshot.pads.map(p => ({ ...p, r: Math.max(Number(p.pw || 10), Number(p.ph || 10)) / 2 }));

  for (const l of lines) {
    if (l.layer === 15 || l.layer === 17) {
      errors.layerViolations.push({ net: l.net, layer: l.layer, msg: `Trace on forbidden reference plane L${l.layer}` });
    }
    if (l.layer === 1) {
      const k = `${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`;
      if (!fanoutLineKeySet.has(k)) {
        errors.l1NonFanoutJumpers.push({ net: l.net, sx: l.sx, sy: l.sy, ex: l.ex, ey: l.ey });
      }
    }
    const dx = Math.abs(l.ex - l.sx);
    const dy = Math.abs(l.ey - l.sy);
    if (dx > 0.12 && dy > 0.12 && Math.abs(dx - dy) > 0.22) {
      errors.non45.push({ net: l.net, layer: l.layer, sx: l.sx, sy: l.sy, ex: l.ex, ey: l.ey, dx: r2(dx), dy: r2(dy) });
    }
  }

  // Tune inner/shorter Bytes FIRST (Byte2 before Byte0 on L16; Byte3 before Byte1 on L18) so outer Bytes never wall off inner Bytes!
  for (const bg of [BYTE_GROUPS[2], BYTE_GROUPS[0], BYTE_GROUPS[3], BYTE_GROUPS[1]]) {
    const bgSet = new Set(bg.nets);
    for (const l of lines) {
      if (bgSet.has(l.net) && l.layer !== 1 && l.layer !== 2 && l.layer !== bg.layer) {
        errors.layerViolations.push({ net: l.net, layer: l.layer, expected: bg.layer, group: bg.shortName });
      }
    }
  }

  for (let i = 0; i < vias.length; i++) {
    const a = vias[i];
    for (let j = i + 1; j < vias.length; j++) {
      const b = vias[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const holeGap = d - a.hole / 2 - b.hole / 2;
      const padGap = d - a.dia / 2 - b.dia / 2;
      if (holeGap < 11.95 || padGap < 5.05) {
        errors.viaToVia.push({ a: a.net, b: b.net, holeGap: r2(holeGap), padGap: r2(padGap), x: a.x, y: a.y });
      }
    }
  }

  for (const v of vias) {
    for (const p of pads) {
      const d = Math.hypot(v.x - p.x, v.y - p.y);
      const edgeGap = d - p.r - v.dia / 2;
      const drillGap = d - p.r - v.hole / 2;
      if (p.net === v.net && p.net) {
        if (drillGap < 2.0) errors.padToVia.push({ type: 'VIA_IN_PAD', net: v.net, pNum: p.pNum, drillGap: r2(drillGap) });
      } else {
        if (edgeGap < 5.05 || drillGap < 7.05) {
          errors.padToVia.push({ type: 'PAD_VIA_CLR', viaNet: v.net, padNet: p.net, des: p.des, pNum: p.pNum, edgeGap: r2(edgeGap), drillGap: r2(drillGap) });
        }
      }
    }
  }

  for (const l of lines) {
    const hw = l.w / 2;
    const isDqs2 = l.net === 'DDR_DQS2P' || l.net === 'DDR_DQS2N';
    const minPadGap = isDqs2 ? 4.26 : 4.22;
    const minHoleGap = isDqs2 ? 7.15 : 7.02;
    for (const v of vias) {
      if (v.net === l.net) continue;
      const d = Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey));
      const padGap = d - hw - v.dia / 2;
      const holeGap = d - hw - v.hole / 2;
      if (padGap < minPadGap || holeGap < minHoleGap) {
        errors.trackToVia.push({ lineNet: l.net, viaNet: v.net, layer: l.layer, padGap: r2(padGap), holeGap: r2(holeGap) });
      }
    }
  }

  for (const l of lines) {
    if (l.layer !== 1 && l.layer !== 2) continue;
    const hw = l.w / 2;
    for (const p of pads) {
      if (p.net === l.net || p.layer !== l.layer) continue;
      const d = Math.sqrt(PcbRouter.ptSegDistSq(p.x, p.y, l.sx, l.sy, l.ex, l.ey));
      const gap = d - hw - p.r;
      if (gap < 4.22) errors.trackToPad.push({ lineNet: l.net, padNet: p.net, des: p.des, pNum: p.pNum, gap: r2(gap) });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    const la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j];
      if (a.layer !== b.layer) continue;
      if (a.net !== b.net) {
        const minClr = a.w / 2 + b.w / 2 + 4.22;
        if (Math.max(a.sx, a.ex) + minClr < Math.min(b.sx, b.ex) ||
            Math.min(a.sx, a.ex) - minClr > Math.max(b.sx, b.ex) ||
            Math.max(a.sy, a.ey) + minClr < Math.min(b.sy, b.ey) ||
            Math.min(a.sy, a.ey) - minClr > Math.max(b.sy, b.ey)) continue;
        const d = Math.sqrt(PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, b.sx, b.sy, b.ex, b.ey));
        const gap = d - a.w / 2 - b.w / 2;
        if (gap < 4.22) errors.trackToTrack.push({ a: a.net, b: b.net, layer: a.layer, gap: r2(gap) });
      } else {
        const lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
        if (la < 0.2 || lb < 0.2) continue;
        let vaX = 0, vaY = 0, vbX = 0, vbY = 0, shared = false;
        if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.12) {
          vaX = (a.ex - a.sx) / la; vaY = (a.ey - a.sy) / la; vbX = (b.ex - b.sx) / lb; vbY = (b.ey - b.sy) / lb; shared = true;
        } else if (Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.12) {
          vaX = (a.ex - a.sx) / la; vaY = (a.ey - a.sy) / la; vbX = (b.sx - b.ex) / lb; vbY = (b.sy - b.ey) / lb; shared = true;
        } else if (Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.12) {
          vaX = (a.sx - a.ex) / la; vaY = (a.sy - a.ey) / la; vbX = (b.ex - b.sx) / lb; vbY = (b.ey - b.sy) / lb; shared = true;
        } else if (Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.12) {
          vaX = (a.sx - a.ex) / la; vaY = (a.sy - a.ey) / la; vbX = (b.sx - b.ex) / lb; vbY = (b.sy - b.ey) / lb; shared = true;
        }
        if (shared) {
          const dot = vaX * vbX + vaY * vbY;
          const angleDeg = r2(Math.acos(Math.min(1, Math.max(-1, dot))) * 180 / Math.PI);
          if (dot > 0.09) {
            errors.acuteAngles.push({ net: a.net, layer: a.layer, angleDeg });
          } else if (Math.abs(dot) <= 0.09) {
            errors.rightAngles.push({ net: a.net, layer: a.layer, angleDeg, x: r2(a.sx), y: r2(a.sy) });
          }
        }
      }
    }
  }

  // Strict dangling stub check + connectivity check per net!
  for (const net of ddrNets) {
    const netPads = pads.filter(p => p.net === net);
    const u1p = netPads.find(p => p.des === 'U1');
    const u19p = netPads.find(p => p.des === 'U19');
    const nLines = lines.filter(l => l.net === net);
    const nVias = vias.filter(v => v.net === net);
    if (!u1p || !u19p) {
      errors.disconnected.push({ net, reason: 'missing pad' });
      continue;
    }

    // STRICT dangling endpoint check (0.35 mil exact centerline contact; catches EVERY 0.5 mil hook or open-ended antenna stub!)
    for (let i = 0; i < nLines.length; i++) {
      const s = nLines[i];
      for (const [ex, ey] of [[s.sx, s.sy], [s.ex, s.ey]]) {
        const onPad = netPads.some(p => (p.layer === s.layer || p.isTH) && Math.hypot(ex - p.x, ey - p.y) <= p.r + 0.6);
        const onVia = nVias.some(v => Math.hypot(ex - v.x, ey - v.y) <= v.dia / 2 + 0.5);
        const onOtherSeg = nLines.some((o, j) => j !== i && o.layer === s.layer && Math.sqrt(PcbRouter.ptSegDistSq(ex, ey, o.sx, o.sy, o.ex, o.ey)) <= 0.35);
        if (!onPad && !onVia && !onOtherSeg) {
          errors.danglingStubs.push({ net, layer: s.layer, x: ex, y: ey });
        }
      }
    }

    const visL = new Uint8Array(nLines.length);
    const visV = new Uint8Array(nVias.length);
    const q = [{ t: 'pt', x: u1p.x, y: u1p.y, layer: 1, r: u1p.r }];
    let reached = false;
    while (q.length > 0) {
      const c = q.shift();
      if (c.t === 'pt' && c.layer === 1 && Math.hypot(c.x - u19p.x, c.y - u19p.y) <= c.r + u19p.r + 0.5) { reached = true; break; }
      if (c.t === 'via' && Math.hypot(c.v.x - u19p.x, c.v.y - u19p.y) <= c.v.dia / 2 + u19p.r + 0.5) { reached = true; break; }
      if (c.t === 'line' && c.l.layer === 1 && Math.sqrt(PcbRouter.ptSegDistSq(u19p.x, u19p.y, c.l.sx, c.l.sy, c.l.ex, c.l.ey)) <= c.l.w / 2 + u19p.r + 0.5) { reached = true; break; }

      for (let i = 0; i < nVias.length; i++) {
        if (visV[i]) continue;
        const v = nVias[i];
        const d = c.t === 'pt' ? Math.hypot(v.x - c.x, v.y - c.y)
          : (c.t === 'via' ? Math.hypot(v.x - c.v.x, v.y - c.v.y) : Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, c.l.sx, c.l.sy, c.l.ex, c.l.ey)));
        const lim = v.dia / 2 + (c.t === 'pt' ? c.r : (c.t === 'via' ? c.v.dia / 2 : c.l.w / 2)) + 0.3;
        if (d <= lim) { visV[i] = 1; q.push({ t: 'via', v }); }
      }
      for (let i = 0; i < nLines.length; i++) {
        if (visL[i]) continue;
        const l = nLines[i];
        if (c.t === 'pt' && c.layer !== l.layer) continue;
        if (c.t === 'line' && c.l.layer !== l.layer) continue;
        const d = c.t === 'pt' ? Math.sqrt(PcbRouter.ptSegDistSq(c.x, c.y, l.sx, l.sy, l.ex, l.ey))
          : (c.t === 'via' ? Math.sqrt(PcbRouter.ptSegDistSq(c.v.x, c.v.y, l.sx, l.sy, l.ex, l.ey))
          : Math.sqrt(PcbRouter.segSegDistSq(c.l.sx, c.l.sy, c.l.ex, c.l.ey, l.sx, l.sy, l.ex, l.ey)));
        const lim = l.w / 2 + (c.t === 'pt' ? c.r : (c.t === 'via' ? c.v.dia / 2 : c.l.w / 2)) + 0.3;
        if (d <= lim) { visL[i] = 1; q.push({ t: 'line', l }); }
      }
    }
    if (!reached) errors.disconnected.push({ net, reason: 'open' });
  }

  const totalErrors = Object.values(errors).reduce((acc, arr) => acc + arr.length, 0);
  return { ok: totalErrors === 0, totalErrors, errors };
}

function computeLengthReport(lines, vias, ddrNets) {
  const lenByNet = {};
  const layersByNet = {};
  const viaCountByNet = {};
  const layerCounts = { 1: 0, 15: 0, 16: 0, 17: 0, 18: 0, 2: 0 };

  for (const n of ddrNets) {
    lenByNet[n] = 0;
    layersByNet[n] = new Set();
    viaCountByNet[n] = 0;
  }
  for (const l of lines) {
    layerCounts[l.layer] = (layerCounts[l.layer] || 0) + 1;
    if (l.net in lenByNet) {
      lenByNet[l.net] += Math.hypot(l.ex - l.sx, l.ey - l.sy);
      layersByNet[l.net].add(l.layer);
    }
  }
  for (const v of vias) {
    if (v.net in viaCountByNet) viaCountByNet[v.net]++;
  }

  const diffPairs = DIFF_PAIRS.map(dp => {
    const lp = r2(lenByNet[dp.p] || 0);
    const ln = r2(lenByNet[dp.n] || 0);
    const skewMil = r2(Math.abs(lp - ln));
    const innerLayersP = [...(layersByNet[dp.p] || [])].filter(l => l !== 1);
    const innerLayersN = [...(layersByNet[dp.n] || [])].filter(l => l !== 1);
    const coupling = measureDiffPairCoupling(lines, dp);
    return {
      name: dp.name,
      p: dp.p,
      n: dp.n,
      layer: dp.layer,
      lpMil: lp,
      lnMil: ln,
      skewMil,
      pass5Mil: skewMil <= 5.0,
      singleLayerMatch: innerLayersP.length === 1 && innerLayersN.length === 1 && innerLayersP[0] === innerLayersN[0] && innerLayersP[0] === dp.layer,
      viasP: viaCountByNet[dp.p] || 0,
      viasN: viaCountByNet[dp.n] || 0,
      ...coupling
    };
  });

  const byteLanes = BYTE_GROUPS.map(bg => {
    const perNet = {};
    const vals = [];
    let maxVias = 0;
    for (const n of bg.nets) {
      const v = r2(lenByNet[n] || 0);
      perNet[n] = v;
      vals.push(v);
      if ((viaCountByNet[n] || 0) > maxVias) maxVias = viaCountByNet[n] || 0;
    }
    const minMil = r2(Math.min(...vals));
    const maxMil = r2(Math.max(...vals));
    const spreadMil = r2(maxMil - minMil);
    const dqsAvg = r2(((lenByNet[bg.dqs.p] || 0) + (lenByNet[bg.dqs.n] || 0)) / 2);
    const maxDeltaFromDqs = r2(Math.max(...bg.nets.map(n => Math.abs((lenByNet[n] || 0) - dqsAvg))));
    const allSameLayer = bg.nets.every(n => {
      const inners = [...(layersByNet[n] || [])].filter(l => l !== 1 && l !== 2);
      return inners.length === 1 && inners[0] === bg.layer;
    });
    const totalNonL1Len = lines
      .filter(l => bg.nets.includes(l.net) && l.layer !== 1)
      .reduce((a, l) => a + Math.hypot(l.ex - l.sx, l.ey - l.sy), 0);
    const primaryLayerLen = lines
      .filter(l => bg.nets.includes(l.net) && l.layer === bg.layer)
      .reduce((a, l) => a + Math.hypot(l.ex - l.sx, l.ey - l.sy), 0);
    const primaryLayerPct = totalNonL1Len > 0 ? r2((primaryLayerLen / totalNonL1Len) * 100) : 0;
    return {
      name: bg.name,
      shortName: bg.shortName,
      layer: bg.layer,
      allSameLayer,
      primaryLayerPct,
      maxViasPerNet: maxVias,
      dqsAvgMil: dqsAvg,
      minMil,
      maxMil,
      spreadMil,
      maxDeltaFromDqsMil: maxDeltaFromDqs,
      pass25Mil: spreadMil <= 25.0,
      pass50Mil: spreadMil <= 50.0,
      perNet
    };
  });

  const byteSet = new Set(BYTE_GROUPS.flatMap(b => b.nets));
  const addrNets = ddrNets.filter(n => !byteSet.has(n));
  const addrVals = addrNets.map(n => r2(lenByNet[n] || 0));
  const addrCtrl = {
    count: addrNets.length,
    minMil: r2(Math.min(...addrVals)),
    maxMil: r2(Math.max(...addrVals)),
    spreadMil: r2(Math.max(...addrVals) - Math.min(...addrVals)),
    perNet: Object.fromEntries(addrNets.map(n => [n, r2(lenByNet[n] || 0)]))
  };

  const netsOver2Vias = ddrNets.filter(n => (viaCountByNet[n] || 0) > 2).length;
  const netsOver4Vias = ddrNets.filter(n => (viaCountByNet[n] || 0) > 4).length;

  return { layerCounts, netsOver2Vias, netsOver4Vias, viaCountByNet, diffPairs, byteLanes, addrCtrl };
}

function main() {
  const t0 = Date.now();
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const ddrNets = snapshot.ddrSignalNets;
  console.log(`[ddr-exp-router v2] Loaded ${SNAPSHOT_PATH}: ${snapshot.pads.length} pads, ${ddrNets.length} DDR signal nets`);

  // Step 1: 100% Uniform Symmetric 45° BGA Dogbone Fanout on U1 & U19 (ONLY L1 traces on the entire board!)
  const { fanoutLines, fanoutVias, viaByCompNet } = buildUniformBgaFanout(snapshot, ddrNets);
  const fanoutLineKeySet = new Set(fanoutLines.map(l => `${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`));
  console.log(`[Step 1] Uniform BGA dogbone fanout complete: ${fanoutVias.length} micro-vias (5.91/11.90 mil), ${fanoutLines.length} L1 stubs`);

  const allLines = [...fanoutLines];
  const allVias = [...fanoutVias];

  // Analytic coupled dual-trace 45° trombone on long parallel vertical run (maintains exact 9.0 mil spacing & 0.00 mil skew delta!)
  const extendCoupledDiffPairTrombone45 = (dp, targetLenMil) => {
    const pSegs = allLines.filter(l => l.net === dp.p && l.layer === dp.layer);
    const nSegs = allLines.filter(l => l.net === dp.n && l.layer === dp.layer);
    const curLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const curLn = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const deficit = targetLenMil - Math.min(curLp, curLn);
    if (deficit < 20) return false;

    let best = null;
    for (const sp of pSegs) {
      if (Math.abs(sp.ex - sp.sx) > 0.1) continue;
      const py0 = Math.min(sp.sy, sp.ey), py1 = Math.max(sp.sy, sp.ey);
      for (const sn of nSegs) {
        if (Math.abs(sn.ex - sn.sx) > 0.1) continue;
        const ny0 = Math.min(sn.sy, sn.ey), ny1 = Math.max(sn.sy, sn.ey);
        const ov0 = Math.max(py0, ny0), ov1 = Math.min(py1, ny1);
        const ovLen = ov1 - ov0;
        const dx = Math.abs(sp.sx - sn.sx);
        if (ovLen >= 48 && dx >= 8.0 && dx <= 12.5) {
          if (!best || ovLen > best.ovLen) best = { sp, sn, ov0, ov1, ovLen, dx };
        }
      }
    }
    if (!best) return false;

    const { sp, sn, ov0, ov1, ovLen, dx } = best;
    const b = ovLen >= 90 ? 8.0 : 4.5;
    const baseExtra = 4 * b * (Math.SQRT2 - 1);
    const chk = createRouter(snapshot.board, [dp.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
    const otherAll = allLines.filter(l => l !== sp && l !== sn);
    chk.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherAll, vias: allVias });

    const endMargin = ovLen >= 90 ? 8 : 2;
    const minWaveSpan = 4 * b + 2 * dx + 6;
    const maxWaves = Math.max(1, Math.min(4, Math.floor((ovLen - 2 * endMargin) / (minWaveSpan + 10))));
    const waveCounts = [];
    for (let nw = maxWaves; nw >= 1; nw--) waveCounts.push(nw);

    const buildMultiDetour = (seg, waves, pushX, dir) => {
      const goingDown = seg.sy > seg.ey;
      const x0 = seg.sx;
      const xOut = r2(x0 + dir * pushX);
      const ordered = goingDown
        ? [...waves].sort((a, bW) => bW.yTop - a.yTop)
        : [...waves].sort((a, bW) => a.yBot - bW.yBot);
      const pts = [[x0, seg.sy]];
      for (const w of ordered) {
        if (goingDown) {
          pts.push(
            [x0, r2(w.yTop)], [r2(x0 + dir * b), r2(w.yTop - b)], [r2(xOut - dir * b), r2(w.yTop - b)],
            [xOut, r2(w.yTop - 2 * b)], [xOut, r2(w.yBot + 2 * b)], [r2(xOut - dir * b), r2(w.yBot + b)],
            [r2(x0 + dir * b), r2(w.yBot + b)], [x0, r2(w.yBot)]
          );
        } else {
          pts.push(
            [x0, r2(w.yBot)], [r2(x0 + dir * b), r2(w.yBot + b)], [r2(xOut - dir * b), r2(w.yBot + b)],
            [xOut, r2(w.yBot + 2 * b)], [xOut, r2(w.yTop - 2 * b)], [r2(xOut - dir * b), r2(w.yTop - b)],
            [r2(x0 + dir * b), r2(w.yTop - b)], [x0, r2(w.yTop)]
          );
        }
      }
      pts.push([x0, seg.ey]);
      const outSegs = [];
      for (let k = 0; k < pts.length - 1; k++) {
        if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.25) {
          outSegs.push({ net: seg.net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
        }
      }
      return outSegs;
    };

    for (const dir of [dp.dir || 1, -(dp.dir || 1)]) {
      const pIsOuter = (sp.sx - sn.sx) * dir > 0;
      const outerS = pIsOuter ? sp : sn;
      const innerS = pIsOuter ? sn : sp;

      for (const nw of waveCounts) {
        const H = r2(Math.max(8, (deficit / nw - baseExtra) / 2));
        if (H > 220) continue;
        const slotSpan = (ovLen - 2 * endMargin - (nw - 1) * 12) / nw;
        const span = Math.min(slotSpan, Math.max(minWaveSpan, 64));
        if (span < minWaveSpan) continue;
        const waveSets = [];
        if (nw === 1) {
          for (const yc of [1285, 1310, 1255, 1210, 1180, (ov0 + ov1) / 2, ov0 + span / 2 + endMargin, ov1 - span / 2 - endMargin]) {
            const yTop = yc + span / 2, yBot = yc - span / 2;
            if (yTop <= ov1 - endMargin && yBot >= ov0 + endMargin) waveSets.push([{ yTop, yBot }]);
          }
        } else {
          const ws = [];
          for (let k = 0; k < nw; k++) {
            const yBot = ov0 + endMargin + k * (slotSpan + 12);
            const yTop = yBot + span;
            ws.push({ yTop, yBot });
          }
          waveSets.push(ws);
        }
        for (const ws of waveSets) {
          const outerWaves = ws;
          const innerWaves = ws.map(w => ({ yTop: w.yTop - dx, yBot: w.yBot + dx }));
          if (innerWaves.some(w => w.yTop - w.yBot < 4 * b + 2)) continue;
          const outerSegs = buildMultiDetour(outerS, outerWaves, H + 2 * b, dir);
          const innerSegs = buildMultiDetour(innerS, innerWaves, H + 2 * b, dir);
          const nidOut = chk.getNetId(outerS.net);
          const nidIn = chk.getNetId(innerS.net);
          let safe = true;
          for (const s of outerSegs) if (!chk.isContinuousSegSafe(nidOut, s.layer, s.sx, s.sy, s.ex, s.ey, s.w)) { safe = false; break; }
          if (!safe) continue;
          for (const s of innerSegs) if (!chk.isContinuousSegSafe(nidIn, s.layer, s.sx, s.sy, s.ex, s.ey, s.w)) { safe = false; break; }
          if (!safe) continue;
          const minClrSq = (DIFF_WIDTH + 4.35) ** 2;
          for (const a of outerSegs) {
            for (const bSeg of innerSegs) {
              if (PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, bSeg.sx, bSeg.sy, bSeg.ex, bSeg.ey) < minClrSq) { safe = false; break; }
            }
            if (!safe) break;
          }
          if (!safe) continue;

          allLines.length = 0;
          allLines.push(...otherAll, ...outerSegs, ...innerSegs);
          return true;
        }
      }
    }
    // Surgical rip-up fallback for coupled DQS trombone: rip up colliding non-diff-pair nets (<= 9), commit coupled DQS, re-route ripped nets!
    {
      const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
      const chkHard = createRouter(snapshot.board, [dp.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
      const hardLines = otherAll.filter(l => diffSet.has(l.net));
      chkHard.loadBoardState({ pads: snapshot.pads, holes: [], lines: hardLines, vias: allVias });

      const tryCommitWithRipUp = (outerSegs, innerSegs) => {
        const nidO = chkHard.getNetId(outerSegs[0].net), nidI = chkHard.getNetId(innerSegs[0].net);
        for (const s of outerSegs) if (!chkHard.isContinuousSegSafe(nidO, s.layer, s.sx, s.sy, s.ex, s.ey, s.w)) return false;
        for (const s of innerSegs) if (!chkHard.isContinuousSegSafe(nidI, s.layer, s.sx, s.sy, s.ex, s.ey, s.w)) return false;
        const minClrSq = (DIFF_WIDTH + 4.35) ** 2;
        for (const a of outerSegs) for (const bSeg of innerSegs) {
          if (PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, bSeg.sx, bSeg.sy, bSeg.ex, bSeg.ey) < minClrSq) return false;
        }
        // Collect colliding foreign non-diff-pair nets on dp.layer
        const newDqs = [...outerSegs, ...innerSegs];
        const hitNets = new Set();
        for (const l of otherAll) {
          if (l.layer !== dp.layer || diffSet.has(l.net)) continue;
          const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.32) ** 2;
          for (const d of newDqs) {
            if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq) {
              hitNets.add(l.net);
              break;
            }
          }
        }
        if (hitNets.size === 0 || hitNets.size > 9) return false;
        const keepL = otherAll.filter(l => !hitNets.has(l.net) || l.layer === 1);
        const keepV = allVias.filter(v => !hitNets.has(v.net) ||
          Math.hypot(v.x - viaByCompNet.U1.get(v.net).x, v.y - viaByCompNet.U1.get(v.net).y) < 0.5 ||
          Math.hypot(v.x - viaByCompNet.U19.get(v.net).x, v.y - viaByCompNet.U19.get(v.net).y) < 0.5);
        const baseL = [...keepL, ...newDqs];
        const addL = [], addV = [];
        for (const hn of hitNets) {
          const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
          const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
          const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
          let pr = null, usedR = null;
          for (const stp of [1.5, 1.0]) {
            const rr = createRouter(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
            rr.via2TrackMin = 4.26;
            rr.hole2TrackMin = 7.08;
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...addL], vias: [...keepV, ...addV] });
            pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
              trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18, 2], strictLayerPenalty: bg ? 1.0 : 0.0,
              ddrBounds: { minX: 900, maxX: 2340, minY: 500, maxY: 2120 }
            });
            if (pr) { usedR = rr; break; }
          }
          if (!pr) return false;
          const cleanSegs = sanitize45Segments(pr.segments, usedR);
          if (bg && bg.dqs.name === dp.name) {
            const hLen = keepL.filter(l => l.net === hn).concat(cleanSegs).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            if (hLen > targetLenMil + 45) return false;
          }
          addL.push(...cleanSegs);
          addV.push(...pr.vias);
        }
        allLines.length = 0; allLines.push(...baseL, ...addL);
        allVias.length = 0; allVias.push(...keepV, ...addV);
        console.log(`    [Coupled DQS Rip-Up] Extended ${dp.name} cleanly (re-routed ${hitNets.size} nets: ${[...hitNets].join(', ')})`);
        return true;
      };

      for (const dir of [dp.dir || 1, -(dp.dir || 1)]) {
        const pIsOuter = (sp.sx - sn.sx) * dir > 0;
        const outerS = pIsOuter ? sp : sn;
        const innerS = pIsOuter ? sn : sp;
        for (const nw of waveCounts) {
          const H = r2(Math.max(8, (deficit / nw - baseExtra) / 2));
          if (H > 220) continue;
          const slotSpan = (ovLen - 2 * endMargin - (nw - 1) * 12) / nw;
          const span = Math.min(slotSpan, Math.max(minWaveSpan, 64));
          if (span < minWaveSpan) continue;
          const waveSets = [];
          if (nw === 1) {
            for (const yc of [1285, 1310, 1255, 1210, 1180, (ov0 + ov1) / 2]) {
              const yTop = yc + span / 2, yBot = yc - span / 2;
              if (yTop <= ov1 - endMargin && yBot >= ov0 + endMargin) waveSets.push([{ yTop, yBot }]);
            }
          } else {
            const ws = [];
            for (let k = 0; k < nw; k++) {
              const yBot = ov0 + endMargin + k * (slotSpan + 12);
              const yTop = yBot + span;
              ws.push({ yTop, yBot });
            }
            waveSets.push(ws);
          }
          for (const ws of waveSets) {
            const outerWaves = ws;
            const innerWaves = ws.map(w => ({ yTop: w.yTop - dx, yBot: w.yBot + dx }));
            if (innerWaves.some(w => w.yTop - w.yBot < 4 * b + 2)) continue;
            const outerSegs = buildMultiDetour(outerS, outerWaves, H + 2 * b, dir);
            const innerSegs = buildMultiDetour(innerS, innerWaves, H + 2 * b, dir);
            if (tryCommitWithRipUp(outerSegs, innerSegs)) return true;
          }
        }
      }
    }
    // Also try horizontal coupled 45° trombone (e.g. DDR_DQS0 Y=842 wide-open South run!)
    let bestH = null;
    for (const sp of pSegs) {
      if (Math.abs(sp.ey - sp.sy) > 0.1) continue;
      const px0 = Math.min(sp.sx, sp.ex), px1 = Math.max(sp.sx, sp.ex);
      for (const sn of nSegs) {
        if (Math.abs(sn.ey - sn.sy) > 0.1) continue;
        const nx0 = Math.min(sn.sx, sn.ex), nx1 = Math.max(sn.sx, sn.ex);
        const ov0 = Math.max(px0, nx0), ov1 = Math.min(px1, nx1);
        const ovLen = ov1 - ov0;
        const dy = Math.abs(sp.sy - sn.sy);
        if (ovLen >= 90 && dy >= 8.0 && dy <= 12.5) {
          if (!bestH || ovLen > bestH.ovLen) bestH = { sp, sn, ov0, ov1, ovLen, dy };
        }
      }
    }
    if (bestH) {
      const { sp, sn, ov0, ov1, ovLen, dy } = bestH;
      const bH = 10.0;
      const baseExtraH = 4 * bH * (Math.SQRT2 - 1);
      const chkH = createRouter(snapshot.board, [dp.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
      const otherH = allLines.filter(l => l !== sp && l !== sn);
      chkH.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherH, vias: allVias });
      const HH = r2(Math.max(10, (deficit - baseExtraH) / 2));
      const spanH = Math.min(ovLen - 24, Math.max(84, 4 * bH + 2 * dy + 20));
      const xcCands = [(ov0 + ov1) / 2, ov0 + spanH / 2 + 12, ov1 - spanH / 2 - 12, (ov0 + ov1) / 2 - 80, (ov0 + ov1) / 2 + 80];
      for (const dirY of [-1, 1]) {
        const pIsOuter = (sp.sy - sn.sy) * dirY > 0;
        const outerS = pIsOuter ? sp : sn;
        const innerS = pIsOuter ? sn : sp;
        const buildHDetour = (seg, xL, xR, pushY) => {
          const goingRight = seg.ex > seg.sx;
          const y0 = seg.sy;
          const yOut = r2(y0 + dirY * pushY);
          const ptsR = [
            [seg.sx, y0], [r2(xL), y0], [r2(xL + bH), r2(y0 + dirY * bH)], [r2(xL + bH), r2(yOut - dirY * bH)],
            [r2(xL + 2 * bH), yOut], [r2(xR - 2 * bH), yOut], [r2(xR - bH), r2(yOut - dirY * bH)],
            [r2(xR - bH), r2(y0 + dirY * bH)], [r2(xR), y0], [seg.ex, y0]
          ];
          const pts = goingRight ? ptsR : [
            [seg.sx, y0], [r2(xR), y0], [r2(xR - bH), r2(y0 + dirY * bH)], [r2(xR - bH), r2(yOut - dirY * bH)],
            [r2(xR - 2 * bH), yOut], [r2(xL + 2 * bH), yOut], [r2(xL + bH), r2(yOut - dirY * bH)],
            [r2(xL + bH), r2(y0 + dirY * bH)], [r2(xL), y0], [seg.ex, y0]
          ];
          const outSegs = [];
          for (let k = 0; k < pts.length - 1; k++) {
            if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.25) {
              outSegs.push({ net: seg.net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
            }
          }
          return outSegs;
        };
        for (const xc of xcCands) {
          const xL = xc - spanH / 2, xR = xc + spanH / 2;
          if (xL < ov0 + 10 || xR > ov1 - 10) continue;
          if ((xR - dy) - (xL + dy) < 4 * bH + 4) continue;
          const outerSegs = buildHDetour(outerS, xL, xR, HH + 2 * bH);
          const innerSegs = buildHDetour(innerS, xL + dy, xR - dy, HH + 2 * bH);
          let safe = true;
          const nidO = chkH.getNetId(outerS.net), nidI = chkH.getNetId(innerS.net);
          for (const s of outerSegs) if (!chkH.isContinuousSegSafe(nidO, dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) { safe = false; break; }
          if (!safe) continue;
          for (const s of innerSegs) if (!chkH.isContinuousSegSafe(nidI, dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) { safe = false; break; }
          if (!safe) continue;
          const minClrSq = Math.pow(DIFF_WIDTH + 4.35, 2);
          for (const a of outerSegs) {
            for (const bSeg of innerSegs) {
              if (PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, bSeg.sx, bSeg.sy, bSeg.ex, bSeg.ey) < minClrSq) { safe = false; break; }
            }
            if (!safe) break;
          }
          if (!safe) continue;
          allLines.length = 0;
          allLines.push(...otherH, ...outerSegs, ...innerSegs);
          return true;
        }
      }
    }
    return false;
  };

  const CHECKPOINT_PATH = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/pre-tune.json';
  const fromCheckpoint = process.argv.includes('--from-checkpoint') && fs.existsSync(CHECKPOINT_PATH);
  if (fromCheckpoint) {
    const ck = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
    allLines.length = 0; allLines.push(...ck.lines);
    allVias.length = 0; allVias.push(...ck.vias);
    console.log(`[--from-checkpoint] Loaded ${allLines.length} lines, ${allVias.length} vias from ${CHECKPOINT_PATH}`);
  }

  if (!fromCheckpoint) {
  // =========================================================================
  // STEP 2A: All 5 Tightly-Coupled Differential Pairs FIRST (Round 4 compact rot=0°, 1.0-mil fine grid!)
  // =========================================================================
  console.log('\n[Step 2A] Routing 5 compact tightly-coupled differential pairs (1.0 mil grid, 0° U19 layout)...');
  for (const dp of DIFF_PAIRS) {
    const pS = viaByCompNet.U1.get(dp.p), pE = viaByCompNet.U19.get(dp.p);
    const nS = viaByCompNet.U1.get(dp.n), nE = viaByCompNet.U19.get(dp.n);
    const res = routeCompactTightDiffPair(snapshot, allLines, allVias, dp, pS, pE, nS, nE, { minX: 1180, maxX: 2040, minY: 740, maxY: 1620 });
    if (!res.ok) throw new Error(`DiffPair ${dp.name} failed on L${dp.layer}: ${res.reason}`);
    allLines.push(...res.segments);

    let extended = false;
    if (dp.refTargetMil > 0) {
      extended = extendCoupledDiffPairTrombone45(dp, dp.refTargetMil);
      // If a single trombone wave was space-limited (e.g. DDR_DQS0 between CLK & DQS2), try a second stacked coupled wave!
      const midLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
      if (dp.refTargetMil - midLp > 40) {
        if (extendCoupledDiffPairTrombone45(dp, dp.refTargetMil)) extended = true;
      }
    }
    // Post-trombone intra-pair skew equalization (target <= 1.5 mil)
    const preLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const preLn = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (Math.abs(preLp - preLn) > 2.0) {
      const shortNet = preLp < preLn ? dp.p : dp.n;
      const eqR = createRouter(snapshot.board, [dp.layer], { step: 1.5, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
      eqR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
      const curSegs = allLines.filter(l => l.net === shortNet);
      const otherSegs = allLines.filter(l => l.net !== shortNet);
      const tuned = tuneNetLength45(eqR, shortNet, curSegs, dp.layer, Math.abs(preLp - preLn), 1.2, 2.5);
      allLines.length = 0;
      allLines.push(...otherSegs, ...tuned);
    }
    const fLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const fLn = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const cpl = measureDiffPairCoupling(allLines, dp);
    console.log(`  [DiffPair ${dp.name}] L${dp.layer} (trombone=${extended}): Lp=${r2(fLp)}, Ln=${r2(fLn)}, skew=${r2(Math.abs(fLp - fLn))} mil, coupled<=12mil=${cpl.coupledPct}% (avg=${cpl.avgSepMil}, max=${cpl.maxSepMil} mil)`);
  }
  if (process.argv.includes('--diff-only')) { console.log('[--diff-only] Stopping after Step 2A.'); return; }

  // =========================================================================
  // STEP 2B: Same-Byte Same-Layer Data Routing — Joint per Stripline Layer (L16: Byte2+0, L18: Byte3+1)
  //   - ZERO L1 jumpers, Pass 1 pure 2-via, Pass 2 <=4-via, Pass 3 joint sticky rip-up-and-retry!
  // =========================================================================
  const routeLayerBytePair = (groups, innerLayer, bounds) => {
    const label = groups.map(g => g.shortName).join('+');
    const PRIORITY_FIRST = new Set(['DDR_DQ17', 'DDR_DM1']);
    const EAST_WAYPOINTS = {
      DDR_DQ28: [1940, 1280],
      DDR_DQ29: [1920, 1280],
      DDR_DQ26: [1900, 1280],
      DDR_DQ27: [1880, 1280]
    };
    const rats = [];
    for (const bg of groups) {
      const dqsSet = new Set([bg.dqs.p, bg.dqs.n]);
      const gRats = bg.nets
        .filter(n => !dqsSet.has(n))
        .map(net => ({ net, start: viaByCompNet.U1.get(net), end: viaByCompNet.U19.get(net), byte: bg.shortName }))
        .sort((a, b) => {
          const ea = EAST_WAYPOINTS[a.net] ? 2 : (PRIORITY_FIRST.has(a.net) ? 1 : 0);
          const eb = EAST_WAYPOINTS[b.net] ? 2 : (PRIORITY_FIRST.has(b.net) ? 1 : 0);
          if (ea !== eb) return eb - ea;
          return (Math.abs(b.end.x - b.start.x) + Math.abs(b.end.y - b.start.y)) - (Math.abs(a.end.x - a.start.x) + Math.abs(a.end.y - a.start.y));
        });
      rats.push(...gRats);
    }

    console.log(`\n[Step 2B - ${label} L${innerLayer}] Joint Pass 1: pure L${innerLayer} (2 vias), Pass 2: single L2 bridge (<=4 vias), Pass 3: joint sticky retry...`);
    const linesBefore = allLines.length;
    const viasBefore = allVias.length;

    let rem = [];
    {
      const pureR = createRouter(snapshot.board, [innerLayer], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.38 });
      pureR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
      let ok1 = 0;
      for (const r of rats) {
        if (EAST_WAYPOINTS[r.net]) {
          const [wx, wy] = EAST_WAYPOINTS[r.net];
          const wpR1 = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.35 });
          wpR1.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          wpR1.addLineObstacle({ net: r.net, layer: innerLayer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
          const leg1 = wpR1.routeOneConnection(r.net, r.start.x, r.start.y, wx, wy, 1200000, {
            trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: 2.5, ddrBounds: bounds
          });
          if (leg1 && leg1.vias.length <= 2 && leg1.segments.length > 0) {
            const s1 = sanitize45Segments(leg1.segments, wpR1);
            let mx = wx, my = wy, bd = Infinity;
            for (const s of s1) if (s.layer === innerLayer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
              const d = Math.hypot(px - wx, py - wy); if (d < bd) { bd = d; mx = px; my = py; }
            }
            const wall1 = s1.filter(s => Math.hypot((s.sx + s.ex) / 2 - mx, (s.sy + s.ey) / 2 - my) > 14 && Math.hypot((s.sx + s.ex) / 2 - r.end.x, (s.sy + s.ey) / 2 - r.end.y) > 14)
              .map(s => ({ ...s, net: '__WP_WALL__' }));
            const wallV1 = leg1.vias.map(v => ({ ...v, net: '__WP_WALL__' }));
            const wpR2 = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.35 });
            wpR2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...allLines, ...wall1], vias: [...allVias, ...wallV1] });
            wpR2.addLineObstacle({ net: r.net, layer: innerLayer, sx: mx, sy: my, ex: r2(mx + 0.5), ey: my, w: SIG_WIDTH });
            const leg2 = wpR2.routeOneConnection(r.net, mx, my, r.end.x, r.end.y, 1200000, {
              trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: 2.5, ddrBounds: bounds
            });
            if (leg2 && (leg1.vias.length + leg2.vias.length) <= 2 && leg2.segments.length > 0) {
              const s2 = sanitize45Segments(leg2.segments, wpR2);
              const combined = miterRightAngles45([...s1, ...s2], wpR2);
              const len = combined.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
              console.log(`  [${label} East-Bus ${r.net}] L${innerLayer} via (${wx},${wy}), len=${r2(len)} mil, extraVias=${leg1.vias.length + leg2.vias.length}`);
              allLines.push(...combined);
              allVias.push(...leg1.vias, ...leg2.vias);
              pureR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
              ok1++;
              continue;
            }
          }
        }
        const manh = Math.abs(r.end.x - r.start.x) + Math.abs(r.end.y - r.start.y);
        const maxLen = Math.max(manh * 1.75 + 360, (r.byte === 'Byte2' || r.byte === 'Byte3') ? 1320 : 1780);
        const res = pureR.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 1600000, {
          trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], ddrBounds: bounds
        });
        if (res && res.vias.length === 0) {
          const len = res.segments.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          if (len <= maxLen) {
            const cleanMiter = miterRightAngles45(sanitize45Segments(res.segments, pureR), pureR);
            allLines.push(...cleanMiter);
            pureR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
            ok1++;
            continue;
          }
          pureR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
        }
        rem.push(r);
      }
      console.log(`  [${label} Pass1 Pure L${innerLayer}] routed=${ok1}/${rats.length} (2 vias each), remaining=${rem.length}`);
    }

    if (rem.length > 0) {
      const router = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.38 });
      router.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
      const nextRem = [];
      let ok2 = 0, bv = 0;
      for (const r of rem) {
        const res = router.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 2400000, {
          trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: 2.0, ddrBounds: bounds
        });
        if (res && res.vias.length <= 2) {
          allLines.push(...miterRightAngles45(sanitize45Segments(res.segments, router), router));
          allVias.push(...res.vias);
          router.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          ok2++;
          bv += res.vias.length;
        } else {
          if (res) router.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          nextRem.push(r);
        }
      }
      console.log(`  [${label} Pass2 <=4-via] routed=${ok2}/${rem.length}, remaining=${nextRem.length}, bridgeVias=${bv}`);
      rem = nextRem;
    }

    const wideBounds = { minX: 1020, maxX: 2220, minY: 620, maxY: 2020 };
    if (rem.length > 0) {
      const router2b = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.38 });
      router2b.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
      const nextRem2b = [];
      let ok2b = 0, bv2b = 0;
      for (const r of rem) {
        const res = router2b.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 2400000, {
          trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: 1.2, ddrBounds: wideBounds
        });
        if (res && res.vias.length <= 2) {
          allLines.push(...miterRightAngles45(sanitize45Segments(res.segments, router2b), router2b));
          allVias.push(...res.vias);
          router2b.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          ok2b++;
          bv2b += res.vias.length;
        } else {
          if (res) router2b.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          nextRem2b.push(r);
        }
      }
      console.log(`  [${label} Pass2B wide <=4-via] routed=${ok2b}/${rem.length}, remaining=${nextRem2b.length}, bridgeVias=${bv2b}`);
      rem = nextRem2b;
    }

    if (rem.length > 0) {
      const fbR = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.38 });
      fbR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
      let resFb = fbR.routeRatlines(rem, {
        skipGnd: true, netWidthFn: () => SIG_WIDTH, netPrefLayersFn: () => [innerLayer], ddrBounds: wideBounds, maxExpansions: 2800000
      });
      if (resFb.failedCount > 0) {
        console.log(`  [${label} Pass3] Partial failed (${resFb.failedCount}); ripping up ${label} and routing all ${rats.length} nets jointly...`);
        let priorityNets = new Set();
        let fullR = null;
        for (let att = 1; att <= 3; att++) {
          allLines.length = linesBefore;
          allVias.length = viasBefore;
          fullR = createRouter(snapshot.board, [innerLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: att === 1 ? 4.38 : 4.32 });
          fullR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
          // On retry attempts, route previously-failed nets FIRST before routeRatlines sorts the rest!
          const preLines = [], preVias = [];
          const restRats = [];
          for (const r of rats) {
            if (priorityNets.has(r.net)) {
              const pr = fullR.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 3200000, {
                trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: 1.6, ddrBounds: wideBounds
              });
              if (pr) { preLines.push(...pr.segments); preVias.push(...pr.vias); continue; }
            }
            restRats.push(r);
          }
          resFb = fullR.routeRatlines(restRats, {
            skipGnd: true, netWidthFn: () => SIG_WIDTH, netPrefLayersFn: () => [innerLayer], ddrBounds: wideBounds, maxExpansions: 3200000
          });
          resFb.createdLines = [...preLines, ...resFb.createdLines];
          resFb.createdVias = [...preVias, ...resFb.createdVias];
          console.log(`  [${label} Pass3 Full Rip-Up att ${att}] routed=${rats.length - resFb.failedCount}/${rats.length}, failed=${resFb.failedCount}, bridgeVias=${resFb.createdVias.length}`);
          if (resFb.failedCount === 0) break;
          for (const f of resFb.failed) priorityNets.add(f.net);
        }
        if (resFb.failedCount > 0) {
          throw new Error(`${label} failed nets: ${resFb.failed.map(f => f.net).join(', ')}`);
        }
        allLines.push(...sanitize45Segments(resFb.createdLines, fullR));
        allVias.push(...resFb.createdVias);
      } else {
        console.log(`  [${label} Pass3 Sticky Fallback] routed=${resFb.routedCount}/${resFb.totalAttempted}, failed=0, bridgeVias=${resFb.createdVias.length}`);
        allLines.push(...sanitize45Segments(resFb.createdLines, fbR));
        allVias.push(...resFb.createdVias);
      }
    }
  };

  routeLayerBytePair([BYTE_GROUPS[2], BYTE_GROUPS[0]], 16, { minX: 1120, maxX: 2120, minY: 680, maxY: 1920 }); // Byte2+Byte0 (L16)
  routeLayerBytePair([BYTE_GROUPS[3], BYTE_GROUPS[1]], 18, { minX: 1120, maxX: 2120, minY: 680, maxY: 1920 }); // Byte3+Byte1 (L18)

  // =========================================================================
  // STEP 2C: Address / Command / Control (25 nets) BEFORE open-field serpentines!
  //   - STRICTLY ZERO tracks on L15 (GND2), L17 (VCC4), and L1 (Top)!
  //   - Uses [16, 18, 2] equally + targeted rip-up-and-reroute for any blocked nets!
  // =========================================================================
  {
    const allByteSet = new Set(BYTE_GROUPS.flatMap(b => b.nets));
    const addrNets = ddrNets.filter(n => !allByteSet.has(n) && n !== 'DDR_CLKP' && n !== 'DDR_CLKN');
    const bgaDepth = (u1v, u19v) => {
      const d1 = Math.min(Math.abs(u1v.x - 1431.3), Math.abs(u1v.x - 1764.0), Math.abs(u1v.y - 1411.3), Math.abs(u1v.y - 1692.8));
      const d19 = Math.min(Math.abs(u19v.x - 1337.7), Math.abs(u19v.x - 1823.9), Math.abs(u19v.y - 881.0), Math.abs(u19v.y - 1164.5));
      return d1 + d19;
    };
    const addrRats = addrNets
      .map(net => ({ net, start: viaByCompNet.U1.get(net), end: viaByCompNet.U19.get(net) }))
      .sort((a, b) => bgaDepth(b.start, b.end) - bgaDepth(a.start, a.end));
    console.log(`\n[Step 2C - AddrCtrl] Routing ${addrRats.length} Address/Control nets on [16, 18, 2] (L15=0, L17=0, L1=0)...`);
    const addrBounds = { minX: 960, maxX: 2280, minY: 560, maxY: 2080 };
    const remAddr = addrRats;

    // Pass 1: Joint routeRatlines on [16, 18, 2] preferring stripline [16, 18] (keeps best attempt with fewest failures!)
    let addrRes = { createdLines: [], createdVias: [], failed: [], failedCount: 999 };
    let addrRouter = createRouter(snapshot.board, [16, 18, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.32 });
    if (remAddr.length > 0) {
      const priorityAddr = new Set();
      let bestAddrRes = null, bestAddrRouter = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const curRouter = createRouter(snapshot.board, [16, 18, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: attempt === 1 ? 4.32 : 4.28 });
        curRouter.via2TrackMin = attempt <= 2 ? 4.26 : 4.24;
        curRouter.hole2TrackMin = 7.08;
        curRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allVias });
        const prefForAddr = () => [16, 18];
        const preL = [], preV = [], restAddr = [];
        for (const r of remAddr) {
          if (priorityAddr.has(r.net)) {
            const pr = curRouter.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 3400000, {
              trackWidth: SIG_WIDTH, preferredLayers: [16, 18], strictLayerPenalty: 1.5, ddrBounds: addrBounds
            });
            if (pr) { preL.push(...pr.segments); preV.push(...pr.vias); continue; }
          }
          restAddr.push(r);
        }
        const curRes = curRouter.routeRatlines(restAddr, {
          skipGnd: true,
          netWidthFn: () => SIG_WIDTH,
          netPrefLayersFn: prefForAddr,
          ddrBounds: addrBounds,
          maxExpansions: 3400000
        });
        curRes.createdLines = [...preL, ...curRes.createdLines];
        curRes.createdVias = [...preV, ...curRes.createdVias];
        console.log(`  [AddrCtrl Pass1 attempt ${attempt}] routed=${remAddr.length - curRes.failedCount}/${remAddr.length}, failed=${curRes.failedCount}, extraVias=${curRes.createdVias.length}`);
        if (!bestAddrRes || curRes.failedCount < bestAddrRes.failedCount) {
          bestAddrRes = curRes;
          bestAddrRouter = curRouter;
        }
        if (curRes.failedCount === 0) break;
        for (const f of curRes.failed) priorityAddr.add(f.net);
      }
      addrRes = bestAddrRes;
      addrRouter = bestAddrRouter;
      // Targeted rip-up-and-reroute (AddrCtrl blockers, then closest non-DQS Byte net blocker preserving Same-Byte Same-Layer!)
      if (addrRes.failedCount > 0) {
        let curAddrLines = [...addrRes.createdLines];
        let curAddrVias = [...addrRes.createdVias];
        const dqsAndClkSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
        const byteLayerByNet = new Map();
        for (const bg of BYTE_GROUPS) {
          for (const n of bg.nets) {
            if (!dqsAndClkSet.has(n)) byteLayerByNet.set(n, bg.layer);
          }
        }
        const stillFailed = [];
        for (const f of addrRes.failed) {
          const r = addrRats.find(x => x.net === f.net);
          const minDistToNet = (linesArr, n) => {
            let minD = Infinity;
            for (const l of linesArr) {
              if (l.net !== n || l.layer === 1) continue;
              const d1 = Math.sqrt(PcbRouter.ptSegDistSq(r.start.x, r.start.y, l.sx, l.sy, l.ex, l.ey));
              const d2 = Math.sqrt(PcbRouter.ptSegDistSq(r.end.x, r.end.y, l.sx, l.sy, l.ex, l.ey));
              if (d1 < minD) minD = d1;
              if (d2 < minD) minD = d2;
            }
            return minD;
          };
          const routedAddrNets = [...new Set(curAddrLines.map(l => l.net))]
            .map(n => ({ net: n, minD: minDistToNet(curAddrLines, n) }))
            .sort((a, b) => a.minD - b.minD);

          let fixed = false;
          for (const ripK of [0, 3, 6]) {
            const ripSet = new Set(routedAddrNets.slice(0, ripK).map(x => x.net));
            const keepL = curAddrLines.filter(l => !ripSet.has(l.net));
            const keepV = curAddrVias.filter(v => !ripSet.has(v.net));
            const ripR = createRouter(snapshot.board, [16, 18, 2], { step: ripK === 0 ? 1.0 : 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
            ripR.via2TrackMin = 4.24;
            ripR.hole2TrackMin = 7.08;
            ripR.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...allLines, ...keepL], vias: [...allVias, ...keepV] });
            const rOrder = [r, ...[...ripSet].map(n => addrRats.find(x => x.net === n))];
            const newL = [], newV = [];
            let allOk = true;
            for (const rr of rOrder) {
              const pr = ripR.routeOneConnection(rr.net, rr.start.x, rr.start.y, rr.end.x, rr.end.y, 4000000, {
                trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 900, maxX: 2340, minY: 500, maxY: 2120 }
              });
              if (!pr) { allOk = false; break; }
              newL.push(...sanitize45Segments(pr.segments, ripR));
              newV.push(...pr.vias);
            }
            if (allOk) {
              curAddrLines = [...keepL, ...newL];
              curAddrVias = [...keepV, ...newV];
              fixed = true;
              console.log(`    [AddrCtrl Rip-Up Rescue] ${f.net} SUCCEEDED (addrRipK=${ripK})`);
              break;
            }
          }
          // If still blocked, rip up closest Byte + AddrCtrl nets around BOTH r.start and r.end (re-routing each Byte net strictly on [bg.layer, 2]!)
          if (!fixed) {
            const minDistPt = (linesArr, n, pt) => {
              let minD = Infinity;
              for (const l of linesArr) {
                if (l.net !== n || l.layer === 1) continue;
                const d = Math.sqrt(PcbRouter.ptSegDistSq(pt.x, pt.y, l.sx, l.sy, l.ex, l.ey));
                if (d < minD) minD = d;
              }
              return minD;
            };
            const pickBalanced = (nets, linesArr, k) => {
              const byS = [...nets].sort((a, b) => minDistPt(linesArr, a, r.start) - minDistPt(linesArr, b, r.start));
              const byE = [...nets].sort((a, b) => minDistPt(linesArr, a, r.end) - minDistPt(linesArr, b, r.end));
              const out = new Set();
              let i = 0;
              while (out.size < k && (i < byS.length || i < byE.length)) {
                if (i < byE.length && out.size < k) out.add(byE[i]);
                if (i < byS.length && out.size < k) out.add(byS[i]);
                i++;
              }
              return out;
            };
            const allByteKeys = [...byteLayerByNet.keys()];
            const allRoutedAddrKeys = [...new Set(curAddrLines.map(l => l.net))];
            for (const [bK, aK] of [[2, 2], [4, 4], [6, 6], [8, 8]]) {
              const ripB = pickBalanced(allByteKeys, allLines, bK);
              const ripA = pickBalanced(allRoutedAddrKeys, curAddrLines, aK);
              const keepBaseL = allLines.filter(l => !ripB.has(l.net) || l.layer === 1);
              const keepBaseV = allVias.filter(v => !ripB.has(v.net) ||
                Math.hypot(v.x - viaByCompNet.U1.get(v.net).x, v.y - viaByCompNet.U1.get(v.net).y) < 0.5 ||
                Math.hypot(v.x - viaByCompNet.U19.get(v.net).x, v.y - viaByCompNet.U19.get(v.net).y) < 0.5);
              const keepAddrL = curAddrLines.filter(l => !ripA.has(l.net));
              const keepAddrV = curAddrVias.filter(v => !ripA.has(v.net));
              const ripR = createRouter(snapshot.board, [16, 18, 2], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.26 });
              ripR.via2TrackMin = 4.24;
              ripR.hole2TrackMin = 7.08;
              ripR.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAddrL], vias: [...keepBaseV, ...keepAddrV] });
              const prF = ripR.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 4500000, {
                trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
              });
              if (!prF) { console.log(`    [Rescue ${f.net} bK=${bK} aK=${aK}] prF failed`); continue; }
              const newAddrL = [...sanitize45Segments(prF.segments, ripR)];
              const newAddrV = [...prF.vias];
              const newBaseL = [];
              const newBaseV = [];
              let allOk = true;
              // Re-route ripped Byte nets strictly on [bg.layer, 2]!
              for (const bn of ripB) {
                const bgLyr = byteLayerByNet.get(bn);
                const u1v = viaByCompNet.U1.get(bn), u19v = viaByCompNet.U19.get(bn);
                let pb = null, usedBr = null;
                for (const stp of [1.5, 1.0]) {
                  const br = createRouter(snapshot.board, [bgLyr, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
                  br.via2TrackMin = 4.24;
                  br.hole2TrackMin = 7.08;
                  br.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAddrL, ...newAddrL, ...newBaseL], vias: [...keepBaseV, ...keepAddrV, ...newAddrV, ...newBaseV] });
                  pb = br.routeOneConnection(bn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
                    trackWidth: SIG_WIDTH, preferredLayers: [bgLyr], strictLayerPenalty: 1.2, ddrBounds: { minX: 900, maxX: 2340, minY: 500, maxY: 2120 }
                  });
                  if (pb) { usedBr = br; break; }
                }
                if (!pb) { console.log(`    [Rescue ${f.net} bK=${bK} aK=${aK}] re-route Byte ${bn} failed`); allOk = false; break; }
                newBaseL.push(...sanitize45Segments(pb.segments, usedBr));
                newBaseV.push(...pb.vias);
              }
              if (!allOk) continue;
              // Re-route ripped AddrCtrl nets on [16, 18, 2]!
              for (const an of ripA) {
                const arObj = addrRats.find(x => x.net === an);
                let pa = null, usedAr = null;
                for (const stp of [1.5, 1.0]) {
                  const ar2 = createRouter(snapshot.board, [16, 18, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
                  ar2.via2TrackMin = 4.24;
                  ar2.hole2TrackMin = 7.08;
                  ar2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAddrL, ...newAddrL, ...newBaseL], vias: [...keepBaseV, ...keepAddrV, ...newAddrV, ...newBaseV] });
                  pa = ar2.routeOneConnection(an, arObj.start.x, arObj.start.y, arObj.end.x, arObj.end.y, 4000000, {
                    trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
                  });
                  if (pa) { usedAr = ar2; break; }
                }
                if (!pa) { console.log(`    [Rescue ${f.net} bK=${bK} aK=${aK}] re-route Addr ${an} failed`); allOk = false; break; }
                newAddrL.push(...sanitize45Segments(pa.segments, usedAr));
                newAddrV.push(...pa.vias);
              }
              if (allOk) {
                allLines.length = 0; allLines.push(...keepBaseL, ...newBaseL);
                allVias.length = 0; allVias.push(...keepBaseV, ...newBaseV);
                curAddrLines = [...keepAddrL, ...newAddrL];
                curAddrVias = [...keepAddrV, ...newAddrV];
                fixed = true;
                console.log(`    [AddrCtrl+Byte Rip-Up Rescue] ${f.net} SUCCEEDED (byteRip=${bK}, addrRip=${aK})`);
                break;
              }
            }
          }
          if (!fixed) stillFailed.push(f);
        }
        addrRes.createdLines = curAddrLines;
        addrRes.createdVias = curAddrVias;
        addrRes.failed = stillFailed;
        addrRes.failedCount = stillFailed.length;
        console.log(`  [AddrCtrl Rip-Up Rescue] stillFailed=${stillFailed.length}`);
      }
      if (addrRes.failedCount > 0) {
        throw new Error(`AddrCtrl failed nets: ${addrRes.failed.map(f => f.net).join(', ')}`);
      }
      allLines.push(...miterRightAngles45(sanitize45Segments(addrRes.createdLines, addrRouter), addrRouter));
      allVias.push(...addrRes.createdVias);
    }

    // Post-AddrCtrl micro-repair: if any AddrCtrl net clipped a via below 4.24 mil during chamfering, re-route that single net at via2TrackMin=4.34!
    for (const net of addrNets) {
      const nLines = allLines.filter(l => l.net === net && l.layer !== 1);
      const hasViaClip = nLines.some(l => allVias.some(v => v.net !== net && (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey)) - l.w / 2 - v.dia / 2) < 4.24));
      if (!hasViaClip) continue;
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const keepLines = allLines.filter(l => l.net !== net || l.layer === 1);
      const keepVias = allVias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      const fixR = createRouter(snapshot.board, [16, 18, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.35 });
      fixR.via2TrackMin = 4.34;
      fixR.hole2TrackMin = 7.12;
      fixR.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepLines, vias: keepVias });
      const pref = u19v.x <= 1560 ? [16, 18] : [18, 16];
      const rr = fixR.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 3400000, {
        trackWidth: SIG_WIDTH, preferredLayers: pref, ddrBounds: { minX: 480, maxX: 2860, minY: 160, maxY: 2220 }
      });
      if (rr) {
        allLines.length = 0; allLines.push(...keepLines, ...sanitize45Segments(rr.segments, fixR));
        allVias.length = 0; allVias.push(...keepVias, ...rr.vias);
        console.log(`  [AddrCtrl micro-repair] Fixed via clearance on ${net}`);
      }
    }
  }
  fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify({ lines: allLines, vias: allVias }));
  console.log(`[Checkpoint] Saved post-Step-2C state (${allLines.length} lines, ${allVias.length} vias) to ${CHECKPOINT_PATH}`);
  } // end if (!fromCheckpoint)

  // =========================================================================
  // PRE-2D ROUND 5 SURGICAL OPTIMIZER (fast, rollback-safe, runs on checkpoint too!)
  //   Op 1: Upgrade DDR_DQS1 to ~577 mil centerline + shorten DDR_DM1 (Byte1)
  //   Op 2: Shorten DDR_DQ17 by routing it before DQ16/DQ18 (Byte2)
  //   Op 3: Re-route Byte3 short nets (DQ28/DQ29/DQ26/DQ27) via empty L18 East-Bus
  //   Op 4: De-bridge AddrCtrl L2 segments onto pure [16, 18] wherever possible
  // =========================================================================
  {
    const diffSetAll = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    const isFanoutVia = (v) => {
      const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
      return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
    };
    const getNetLen = (linesArr, n) => linesArr.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);

    // Op 0 (L16 FIRST!): Extend coupled DDR_DQS0 & DDR_DQS2 BEFORE any L18 East-Bus vias are added!
    for (const bg of [BYTE_GROUPS[0], BYTE_GROUPS[2]]) {
      const max0 = Math.max(...bg.nets.map(n => getNetLen(allLines, n)));
      const dqs0 = (getNetLen(allLines, bg.dqs.p) + getNetLen(allLines, bg.dqs.n)) / 2;
      if (max0 - dqs0 > 15) {
        const dpObj = DIFF_PAIRS.find(d => d.name === bg.dqs.name);
        if (dpObj) {
          if (extendCoupledDiffPairTrombone45(dpObj, max0 + 4)) {
            const newDqs = (getNetLen(allLines, bg.dqs.p) + getNetLen(allLines, bg.dqs.n)) / 2;
            console.log(`  [R5 Op0 Coupled DQS ${bg.shortName}] Extended ${dpObj.name} ${r2(dqs0)} -> ${r2(newDqs)} mil (target=${r2(max0 + 4)})`);
            // If still > 25 mil short (e.g. DDR_DQS2), try a second coupled wave!
            const maxAfter = Math.max(...bg.nets.map(n => getNetLen(allLines, n)));
            if (maxAfter - newDqs > 25 && extendCoupledDiffPairTrombone45(dpObj, maxAfter + 4)) {
              const newDqs2 = (getNetLen(allLines, bg.dqs.p) + getNetLen(allLines, bg.dqs.n)) / 2;
              console.log(`  [R5 Op0b Coupled DQS ${bg.shortName}] 2nd wave ${dpObj.name} -> ${r2(newDqs2)} mil (target=${r2(maxAfter + 4)})`);
            }
          }
        }
      }
    }

    // Op 1: Upgrade DDR_DQS1 to ~675 mil centerline + shorten DDR_DM1
    {
      const dp1 = DIFF_PAIRS.find(d => d.name === 'DDR_DQS1');
      const curDqs1 = (getNetLen(allLines, dp1.p) + getNetLen(allLines, dp1.n)) / 2;
      if (curDqs1 < 540) {
        const pS = viaByCompNet.U1.get(dp1.p), pE = viaByCompNet.U19.get(dp1.p);
        const nS = viaByCompNet.U1.get(dp1.n), nE = viaByCompNet.U19.get(dp1.n);
        const baseNoDqs1 = allLines.filter(l => (l.net !== dp1.p && l.net !== dp1.n) || l.layer === 1);
        const hardOnly = baseNoDqs1.filter(l => diffSetAll.has(l.net) || l.layer === 1);
        const hardVias = allVias.filter(v => isFanoutVia(v) || diffSetAll.has(v.net));
        const res1 = routeCompactTightDiffPair(snapshot, hardOnly, hardVias, dp1, pS, pE, nS, nE, { minX: 1180, maxX: 2040, minY: 740, maxY: 1620 });
        if (res1.ok) {
          const hitNets = new Set(['DDR_DM1']);
          for (const l of baseNoDqs1) {
            if (l.layer !== dp1.layer || diffSetAll.has(l.net)) continue;
            const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.35) ** 2;
            for (const d of res1.segments) {
              if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(l.net); break; }
            }
          }
          for (const v of allVias) {
            if (isFanoutVia(v) || diffSetAll.has(v.net)) continue;
            const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.30) ** 2;
            for (const d of res1.segments) {
              if (PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(v.net); break; }
            }
          }
          const keepL = [...baseNoDqs1.filter(l => !hitNets.has(l.net) || l.layer === 1), ...res1.segments];
          const keepV = allVias.filter(v => !hitNets.has(v.net) || isFanoutVia(v));
          const addL = [], addV = [];
          let ok = true;
          const order = ['DDR_DM1', ...[...hitNets].filter(n => n !== 'DDR_DM1')];
          for (const hn of order) {
            const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
            const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
            const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
            let pr = null, usedR = null;
            for (const stp of [1.5, 1.0]) {
              const rr = createRouter(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
              rr.via2TrackMin = 4.26; rr.hole2TrackMin = 7.08;
              rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepL, ...addL], vias: [...keepV, ...addV] });
              pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
                trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18], strictLayerPenalty: bg ? 1.5 : 1.0,
                ddrBounds: { minX: 960, maxX: 2280, minY: 560, maxY: 2080 }
              });
              if (pr) { usedR = rr; break; }
            }
            if (!pr) { ok = false; break; }
            addL.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
            addV.push(...pr.vias);
          }
          if (ok) {
            allLines.length = 0; allLines.push(...keepL, ...addL);
            allVias.length = 0; allVias.push(...keepV, ...addV);
            const newDqs1 = (getNetLen(allLines, dp1.p) + getNetLen(allLines, dp1.n)) / 2;
            console.log(`  [R5 Op1 Byte1] Upgraded DDR_DQS1 ${r2(curDqs1)} -> ${r2(newDqs1)} mil, DDR_DM1 -> ${r2(getNetLen(allLines, 'DDR_DM1'))} mil (re-routed ${hitNets.size} nets: ${order.join(', ')})`);
            // Shorten any Byte1 net that jumped > newDqs1 + 22 mil during re-route (e.g. DDR_DQ14)
            for (const b1n of BYTE_GROUPS[1].nets) {
              if (diffSetAll.has(b1n)) continue;
              const bl = getNetLen(allLines, b1n);
              if (bl <= newDqs1 + 22) continue;
              const u1v = viaByCompNet.U1.get(b1n), u19v = viaByCompNet.U19.get(b1n);
              const kL = allLines.filter(l => l.net !== b1n || l.layer === 1);
              const kV = allVias.filter(v => v.net !== b1n || isFanoutVia(v));
              const sr = createRouter(snapshot.board, [18, 2], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.28 });
              sr.via2TrackMin = 4.26; sr.hole2TrackMin = 7.08;
              sr.loadBoardState({ pads: snapshot.pads, holes: [], lines: kL, vias: kV });
              const pr = sr.routeOneConnection(b1n, u1v.x, u1v.y, u19v.x, u19v.y, 2000000, {
                trackWidth: SIG_WIDTH, preferredLayers: [18], strictLayerPenalty: 0.8,
                ddrBounds: { minX: 1120, maxX: 2060, minY: 700, maxY: 1860 }
              });
              if (pr && pr.segments.length > 0) {
                const cs = miterRightAngles45(sanitize45Segments(pr.segments, sr), sr);
                const nl = kL.filter(l => l.net === b1n).concat(cs).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
                if (nl < bl - 20) {
                  allLines.length = 0; allLines.push(...kL, ...cs);
                  allVias.length = 0; allVias.push(...kV, ...pr.vias);
                  console.log(`  [R5 Op1b Byte1 Shorten] ${b1n}: ${r2(bl)} -> ${r2(nl)} mil`);
                }
              }
            }
          } else {
            console.log(`  [R5 Op1 Byte1] Skipped (re-route failed for one of ${hitNets.size} nets: ${order.join(', ')})`);
          }
        }
      }
    }

    // Op 2: Shorten DDR_DQ17 (Byte2) by routing it BEFORE DDR_DQ16 & DDR_DQ18
    {
      const cur17 = getNetLen(allLines, 'DDR_DQ17');
      if (cur17 > 820) {
        const ripSet = new Set(['DDR_DQ17', 'DDR_DQ16', 'DDR_DQ18', 'DDR_DQ19']);
        const keepL = allLines.filter(l => !ripSet.has(l.net) || l.layer === 1);
        const keepV = allVias.filter(v => !ripSet.has(v.net) || isFanoutVia(v));
        const addL = [], addV = [];
        let ok = true;
        for (const hn of ['DDR_DQ17', 'DDR_DQ16', 'DDR_DQ18', 'DDR_DQ19']) {
          const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
          let pr = null, usedR = null;
          for (const stp of [1.5, 1.0]) {
            const rr = createRouter(snapshot.board, [16, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
            rr.via2TrackMin = 4.26; rr.hole2TrackMin = 7.08;
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepL, ...addL], vias: [...keepV, ...addV] });
            pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
              trackWidth: SIG_WIDTH, preferredLayers: [16], strictLayerPenalty: 1.5,
              ddrBounds: { minX: 1020, maxX: 2220, minY: 620, maxY: 2020 }
            });
            if (pr) { usedR = rr; break; }
          }
          if (!pr) { ok = false; break; }
          addL.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
          addV.push(...pr.vias);
        }
        if (ok) {
          const new17 = getNetLen([...keepL, ...addL], 'DDR_DQ17');
          const maxGroup = Math.max(...['DDR_DQ17', 'DDR_DQ16', 'DDR_DQ18', 'DDR_DQ19'].map(n => getNetLen([...keepL, ...addL], n)));
          if (maxGroup < cur17 - 100) {
            allLines.length = 0; allLines.push(...keepL, ...addL);
            allVias.length = 0; allVias.push(...keepV, ...addV);
            console.log(`  [R5 Op2 Byte2] Shortened DDR_DQ17 ${r2(cur17)} -> ${r2(new17)} mil (group max=${r2(maxGroup)} mil)`);
          }
        }
      }
    }

    // Op 3: Per-net East-Bus re-route for Byte3 short nets (DDR_DQ26 FIRST so it unblocks DQ29 & DQ28!)
    //   AND West-Bus re-route for Byte1 short nets (DDR_DQ11, DQ10, DQ9, DQ8) on empty L18 West side!
    {
      const busTargets = [
        { net: 'DDR_DQ26', minL: 920, maxL: 1272, wps: [[1945, 1360], [1905, 1280], [1985, 1220], [1920, 1160]] },
        { net: 'DDR_DQ29', minL: 960, maxL: 1272, wps: [[1925, 1340], [1965, 1340], [1925, 1240], [1985, 1300], [1905, 1180]] },
        { net: 'DDR_DQ28', minL: 960, maxL: 1272, wps: [[1945, 1280], [1965, 1320], [1935, 1200], [1985, 1280]] },
        { net: 'DDR_DQ11', minL: 580, maxL: 688, wps: [[1245, 1240], [1230, 1280], [1260, 1190], [1220, 1220]] },
        { net: 'DDR_DQ10', minL: 580, maxL: 688, wps: [[1255, 1260], [1235, 1310], [1240, 1200], [1215, 1260]] },
        { net: 'DDR_DQ9',  minL: 600, maxL: 688, wps: [[1265, 1280], [1240, 1340], [1250, 1220], [1225, 1300]] },
        { net: 'DDR_DQ8',  minL: 635, maxL: 688, wps: [[1270, 1320], [1245, 1360], [1230, 1280]] }
      ];
      for (const { net, minL, maxL, wps } of busTargets) {
        const curL = getNetLen(allLines, net);
        if (curL >= minL) continue;
        const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
        const keepL = allLines.filter(l => l.net !== net || l.layer === 1);
        const keepV = allVias.filter(v => v.net !== net || isFanoutVia(v));
        const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
        const fanL = keepL.filter(l => l.net === net);
        let done = false;
        for (const [wx, wy] of wps) {
          for (const stp of [1.5, 1.0]) {
            const wpR1 = createRouter(snapshot.board, [18, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
            wpR1.via2TrackMin = 4.26; wpR1.hole2TrackMin = 7.08;
            wpR1.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
            wpR1.addLineObstacle({ net, layer: 18, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
            const leg1 = wpR1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 2000000, {
              trackWidth: SIG_WIDTH, preferredLayers: [18], strictLayerPenalty: 2.0,
              ddrBounds: { minX: 1120, maxX: 2140, minY: 680, maxY: 1920 }
            });
            if (!leg1 || leg1.segments.length === 0) continue;
            const s1 = sanitize45Segments(leg1.segments, wpR1);
            let mx = wx, my = wy, bd = Infinity;
            for (const s of s1) if (s.layer === 18) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
              const d = Math.hypot(px - wx, py - wy); if (d < bd) { bd = d; mx = px; my = py; }
            }
            if (bd > 4.0) continue;
            const wall1 = s1.filter(s => Math.hypot((s.sx + s.ex) / 2 - mx, (s.sy + s.ey) / 2 - my) > 14 && Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14)
              .map(s => ({ ...s, net: '__WP_WALL__' }));
            const wallV1 = leg1.vias.map(v => ({ ...v, net: '__WP_WALL__' }));
            const wpR2 = createRouter(snapshot.board, [18, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
            wpR2.via2TrackMin = 4.26; wpR2.hole2TrackMin = 7.08;
            wpR2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepL, ...wall1], vias: [...keepV, ...wallV1] });
            wpR2.addLineObstacle({ net, layer: 18, sx: mx, sy: my, ex: r2(mx + 0.5), ey: my, w: SIG_WIDTH });
            const leg2 = wpR2.routeOneConnection(net, mx, my, u19v.x, u19v.y, 2000000, {
              trackWidth: SIG_WIDTH, preferredLayers: [18], strictLayerPenalty: 2.0,
              ddrBounds: { minX: 1120, maxX: 2140, minY: 680, maxY: 1920 }
            });
            if (!leg2 || leg2.segments.length === 0) continue;
            const s2 = sanitize45Segments(leg2.segments, wpR2);
            const combined = miterRightAngles45([...s1, ...s2], wpR2);
            const pruned = pruneDanglingStubsForNet([...fanL, ...combined], [u1v, u19v, ...leg1.vias, ...leg2.vias], netPads);
            const newL = pruned.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            if (newL >= minL && newL <= maxL) {
              allLines.length = 0; allLines.push(...keepL, ...pruned.segs.filter(l => l.layer !== 1));
              allVias.length = 0; allVias.push(...keepV, ...pruned.vias.filter(v => !isFanoutVia(v)));
              console.log(`  [R5 Op3 L18-Bus] ${net} -> (${wx},${wy}) step=${stp}: ${r2(curL)} -> ${r2(newL)} mil, extraVias=${pruned.vias.length - 2}`);
              done = true;
              break;
            }
          }
          if (done) break;
        }
        if (!done) console.log(`  [R5 Op3 L18-Bus] ${net} kept at ${r2(curL)} mil`);
      }
    }

    // Op 4: De-bridge AddrCtrl L2 segments onto pure [16, 18] wherever a clean 0-L2 path exists!
    {
      const allByteSet = new Set(BYTE_GROUPS.flatMap(b => b.nets));
      const addrNets = ddrNets.filter(n => !allByteSet.has(n) && n !== 'DDR_CLKP' && n !== 'DDR_CLKN');
      let savedL2 = 0, debridged = 0;
      for (const net of addrNets) {
        const curL2 = allLines.filter(l => l.net === net && l.layer === 2).length;
        if (curL2 === 0) continue;
        const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
        const keepL = allLines.filter(l => l.net !== net || l.layer === 1);
        const keepV = allVias.filter(v => v.net !== net || isFanoutVia(v));
        const dr = createRouter(snapshot.board, [16, 18], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.32 });
        dr.via2TrackMin = 4.28; dr.hole2TrackMin = 7.08;
        dr.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
        const pr = dr.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 1200000, {
          trackWidth: SIG_WIDTH, preferredLayers: [16, 18], strictLayerPenalty: 0.0,
          ddrBounds: { minX: 1020, maxX: 2220, minY: 620, maxY: 2020 }
        });
        if (pr && pr.segments.length > 0) {
          allLines.length = 0; allLines.push(...keepL, ...miterRightAngles45(sanitize45Segments(pr.segments, dr), dr));
          allVias.length = 0; allVias.push(...keepV, ...pr.vias);
          savedL2 += curL2; debridged++;
        }
      }
      console.log(`  [R5 Op4 AddrCtrl L2 De-Bridge] Moved ${debridged} AddrCtrl nets off L2 (eliminated ${savedL2} L2 segments!)`);
    }
  }

  // =========================================================================
  // STEP 2D: Intra-Byte-Lane 45° Serpentine + Zero-Stub Open-Field Trombone Equalization (Target <= 25 mil!)
  //   - NEVER breaks DQS tight coupling!
  //   - Prunes EVERY dangling stub immediately after any trombone detour!
  //   - ZERO L1 jumpers!
  // =========================================================================
  console.log('\n[Step 2D] Equalizing all 4 LPDDR4 Byte Lanes (target <= 25 mil, 0 dangling stubs, 0 L1 jumpers)...');
  // Pre-2D micro-repair 1: Fix any foreign via-clearance clip (e.g. AddrCtrl extra via too close to a DQS/Byte track)
  {
    const badViaNets = new Set();
    for (const l of allLines) {
      if (l.layer === 1) continue;
      for (const v of allVias) {
        if (v.net === l.net) continue;
        const d = Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey));
        if (d - l.w / 2 - v.dia / 2 < 4.24 || d - l.w / 2 - v.hole / 2 < 7.08) {
          const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
          const isFanoutVia = (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
          if (!isFanoutVia) badViaNets.add(v.net);
        }
      }
    }
    for (const net of badViaNets) {
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const keepL = allLines.filter(l => l.net !== net || l.layer === 1);
      const keepV = allVias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      const bg = BYTE_GROUPS.find(g => g.nets.includes(net));
      const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
      let rr = null, usedFixR = null;
      for (const v2t of [4.45, 4.32, 4.26]) {
        const fixR = createRouter(snapshot.board, allowed, { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.28 });
        fixR.via2TrackMin = v2t;
        fixR.hole2TrackMin = Math.max(7.08, v2t + 2.85);
        fixR.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
        rr = fixR.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 4500000, {
          trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18, 2], strictLayerPenalty: bg ? 1.2 : 0.0,
          ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
        });
        if (rr) { usedFixR = fixR; break; }
      }
      if (rr) {
        allLines.length = 0; allLines.push(...keepL, ...sanitize45Segments(rr.segments, usedFixR));
        allVias.length = 0; allVias.push(...keepV, ...rr.vias);
        console.log(`  [Pre-2D Via-Clearance Repair] Re-routed ${net} cleanly (via2TrackMin=${usedFixR.via2TrackMin})`);
      }
    }
  }
  // Pre-2D micro-repair 2: Shorten outlier DQ/DM nets that significantly exceed their Byte Lane's DQS length (cuts total trace length dramatically!)
  for (const bg of BYTE_GROUPS) {
    const dqsSet = new Set([bg.dqs.p, bg.dqs.n]);
    const getL = n => allLines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const dqsL = (getL(bg.dqs.p) + getL(bg.dqs.n)) / 2;
    for (const net of bg.nets) {
      if (dqsSet.has(net)) continue;
      const curL = getL(net);
      if (curL <= dqsL + 35) continue;
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const keepL = allLines.filter(l => l.net !== net || l.layer === 1);
      const keepV = allVias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      const sr = createRouter(snapshot.board, [bg.layer, 2], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.30 });
      sr.via2TrackMin = 4.26;
      sr.hole2TrackMin = 7.08;
      sr.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
      const rr = sr.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
        trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 0.6,
        ddrBounds: { minX: 1020, maxX: 2220, minY: 620, maxY: 2020 }
      });
      if (rr) {
        const cleanSegs = sanitize45Segments(rr.segments, sr);
        const newL = keepL.filter(l => l.net === net).concat(cleanSegs).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        if (newL < curL - 30) {
          allLines.length = 0; allLines.push(...keepL, ...cleanSegs);
          allVias.length = 0; allVias.push(...keepV, ...rr.vias);
          console.log(`  [Pre-2D Shorten Outlier ${bg.shortName}] ${net}: ${r2(curL)} -> ${r2(newL)} mil (saved ${r2(curL - newL)} mil!)`);
        }
      }
    }
  }
  let workingLines = fixAcuteJunctions(sanitize45Segments(allLines));

  const countStrictStubsLocal = (netSegs, netVias, netPads) => {
    let cnt = 0;
    for (let i = 0; i < netSegs.length; i++) {
      const s = netSegs[i];
      for (const [ex, ey] of [[s.sx, s.sy], [s.ex, s.ey]]) {
        const onPad = netPads.some(p => (p.layer === s.layer || p.isTH) && Math.hypot(ex - p.x, ey - p.y) <= Math.max(p.hw || 5, p.hh || 5) + 0.6);
        const onVia = netVias.some(v => Math.hypot(ex - v.x, ey - v.y) <= v.dia / 2 + 0.5);
        const onOther = netSegs.some((o, j) => j !== i && o.layer === s.layer && Math.sqrt(PcbRouter.ptSegDistSq(ex, ey, o.sx, o.sy, o.ex, o.ey)) <= 0.35);
        if (!onPad && !onVia && !onOther) cnt++;
      }
    }
    return cnt;
  };

  // Wall-Protected Zero-Branch Open-Field Trombone: r1 becomes a FOREIGN wall so r2res can NEVER shortcut onto r1 -> 0 stubs, 0 branches!
  const tryOpenFieldTrombone = (net, primaryLayer, targetLen) => {
    const u1v = viaByCompNet.U1.get(net);
    const u19v = viaByCompNet.U19.get(net);
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const keepL1Fanout = fanoutLines.filter(l => l.net === net).map(l => ({ ...l }));
    const otherNetLines = workingLines.filter(l => l.net !== net);
    const keepVias = allVias.filter(v => v.net !== net || (Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5));

    const curLen = workingLines.filter(l => l.net === net).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const deficit = targetLen - curLen;
    if (deficit < 16) return false;

    const midX = r2((u1v.x + u19v.x) / 2);
    const midY = r2((u1v.y + u19v.y) / 2);
    const prefDir = primaryLayer === 16 ? 1 : -1;
    const manhattan = Math.abs(u19v.x - u1v.x) + Math.abs(u19v.y - u1v.y);
    const estPush = Math.max(50, Math.min(760, (targetLen - manhattan) * 0.44));

    const tryPoint = (wx, wy, maxExp, maxVias, maxTotVias, pen = 2.0) => {
      const tr1 = createRouter(snapshot.board, [primaryLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.35 });
      tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherNetLines, ...keepL1Fanout], vias: keepVias });
      if (!tr1.isContinuousSegSafe(tr1.getNetId(net), primaryLayer, wx, wy, wx + 1.0, wy, SIG_WIDTH)) return false;
      const tmpSeed1 = { net, layer: primaryLayer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH };
      tr1.addLineObstacle(tmpSeed1);
      const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, maxExp, {
        trackWidth: SIG_WIDTH, preferredLayers: [primaryLayer], strictLayerPenalty: pen
      });
      if (!r1 || r1.vias.length > maxVias || r1.segments.length === 0) return false;
      const r1Segs = sanitize45Segments(r1.segments, tr1)
        .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: primaryLayer } : s);

      let meetX = wx, meetY = wy, bestD = Infinity;
      for (const s of r1Segs) {
        if (s.layer !== primaryLayer) continue;
        for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const d = Math.hypot(px - wx, py - wy);
          if (d < bestD) { bestD = d; meetX = px; meetY = py; }
        }
      }
      if (bestD > 3.0) return false;

      // Turn r1 into a FOREIGN obstacle wall so r2res MUST route cleanly back to u19v with 0 shortcuts & 0 stubs!
      const r1Wall = r1Segs
        .filter(s => Math.hypot((s.sx + s.ex) / 2 - meetX, (s.sy + s.ey) / 2 - meetY) > 14 &&
                     Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14)
        .map(s => ({ ...s, net: '__TROMBONE_WALL__' }));
      const r1ViasWall = r1.vias.map(v => ({ ...v, net: '__TROMBONE_WALL__' }));

      const tr2 = createRouter(snapshot.board, [primaryLayer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.35 });
      tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherNetLines, ...keepL1Fanout, ...r1Wall], vias: [...keepVias, ...r1ViasWall] });
      const tmpSeed2 = { net, layer: primaryLayer, sx: meetX, sy: meetY, ex: r2(meetX + 0.5), ey: meetY, w: SIG_WIDTH };
      tr2.addLineObstacle(tmpSeed2);
      const r2res = tr2.routeOneConnection(net, meetX, meetY, u19v.x, u19v.y, maxExp, {
        trackWidth: SIG_WIDTH, preferredLayers: [primaryLayer], strictLayerPenalty: pen
      });
      if (!r2res || (r1.vias.length + r2res.vias.length) > maxTotVias || r2res.segments.length === 0) return false;
      const r2Segs = sanitize45Segments(r2res.segments, tr2)
        .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: primaryLayer } : s);

      let r2StartPt = null, r2BestD = Infinity;
      for (const s of r2Segs) {
        if (s.layer !== primaryLayer) continue;
        for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const d = Math.hypot(px - meetX, py - meetY);
          if (d < r2BestD) { r2BestD = d; r2StartPt = { x: px, y: py }; }
        }
      }
      const bridgeSegs = (r2StartPt && r2BestD > 0.15 && r2BestD <= 3.0)
        ? sanitize45Segments([{ net, layer: primaryLayer, sx: meetX, sy: meetY, ex: r2StartPt.x, ey: r2StartPt.y, w: SIG_WIDTH }], tr2)
        : [];

      const rawNetSegs = [...keepL1Fanout, ...r1Segs, ...bridgeSegs, ...r2Segs];
      const rawNetVias = [u1v, u19v, ...r1.vias, ...r2res.vias];
      const pruned = pruneDanglingStubsForNet(rawNetSegs, rawNetVias, netPads);
      if (countStrictStubsLocal(pruned.segs, pruned.vias, netPads) > 0) return false;

      const newLen = pruned.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
      if (newLen > curLen + 12 && newLen <= targetLen + 16) {
        workingLines = [...otherNetLines, ...pruned.segs];
        const otherVias = allVias.filter(v => v.net !== net);
        allVias.length = 0;
        allVias.push(...otherVias, ...pruned.vias);
        return true;
      }
      return false;
    };

    const tryCandidates = (dirs, yOffs, mults, maxExp, maxVias) => {
      for (const dir of dirs) {
        for (const yOff of yOffs) {
          for (const mult of mults) {
            // Round 4 Iron Rule 2: stay strictly inside compact IC corridor [920..2300, 560..2060] — NO protruding outer trombones!
            const wx = r2(Math.max(920, Math.min(2300, midX + dir * estPush * mult)));
            const wy = r2(Math.max(560, Math.min(2060, midY + yOff)));
            if (tryPoint(wx, wy, maxExp, maxVias, maxVias + 2, 2.0)) return true;
          }
        }
      }
      return false;
    };

    if (tryCandidates([prefDir, -prefDir], [0, 90, -90, 180, -180], [0.95, 0.72, 1.15], 450000, 4)) return true;
    if (tryCandidates([-prefDir, prefDir], [0, 140, -140, 260, -260], [0.55, 0.85, 1.15], 800000, 6)) return true;
    // Also try compact North (Y=1800..1920) & South (Y=660..760) waypoints inside [940..2260, 580..2020]
    for (const [wx, wy] of [[1560, 1820], [1680, 1880], [1420, 1820], [1560, 720], [1680, 660], [1420, 700], [1160, 1280], [2060, 1280]]) {
      if (tryPoint(wx, wy, 700000, 6, 8, 2.0)) return true;
    }
    return false;
  };

  // Tune DQS coupled trombones FIRST across all 4 Bytes BEFORE any DQ serpentines crowd the corridor!
  // Put Byte0 FIRST so DDR_DQS0's rip-up finishes BEFORE Byte2 checks its max length!
  for (const bg of [BYTE_GROUPS[0], BYTE_GROUPS[2], BYTE_GROUPS[1], BYTE_GROUPS[3]]) {
    const netLen0 = n => workingLines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const max0 = Math.max(...bg.nets.map(netLen0));
    const dqs0 = (netLen0(bg.dqs.p) + netLen0(bg.dqs.n)) / 2;
    if (max0 - dqs0 > 15) {
      const dpObj = DIFF_PAIRS.find(d => d.name === bg.dqs.name);
      if (dpObj) {
        allLines.length = 0;
        allLines.push(...workingLines);
        if (extendCoupledDiffPairTrombone45(dpObj, max0 + 4)) {
          workingLines = [...allLines];
          const newDqs = (netLen0(bg.dqs.p) + netLen0(bg.dqs.n)) / 2;
          console.log(`  [Pre-Tune DQS ${bg.shortName}] Extended coupled ${bg.dqs.name} to ${r2(newDqs)} mil (target=${r2(max0 + 4)})`);
        }
      }
    }
  }

  // Tune inner/shorter Bytes FIRST (Byte2 before Byte0 on L16; Byte3 before Byte1 on L18) so outer Bytes never wall off inner Bytes!
  for (const bg of [BYTE_GROUPS[2], BYTE_GROUPS[0], BYTE_GROUPS[3], BYTE_GROUPS[1]]) {
    const dqsSet = new Set([bg.dqs.p, bg.dqs.n]);
    const netLen = n => workingLines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);

    const initLens = bg.nets.map(n => ({ net: n, len: netLen(n) }));
    const initMax = Math.max(...initLens.map(x => x.len));
    const initMin = Math.min(...initLens.map(x => x.len));
    const initDqs = (netLen(bg.dqs.p) + netLen(bg.dqs.n)) / 2;
    console.log(`  [${bg.shortName} L${bg.layer}] pre-tune min=${r2(initMin)}, max=${r2(initMax)}, dqs=${r2(initDqs)}, spread=${r2(initMax - initMin)} mil`);

    // If any DQ/DM is naturally longer than DQS, extend DQS as a coupled dual-trace 45° trombone first (preserves 9.0 mil coupling & 0 skew!)
    if (initMax - initDqs > 15) {
      const dpObj = DIFF_PAIRS.find(d => d.name === bg.dqs.name);
      if (dpObj) {
        allLines.length = 0;
        allLines.push(...workingLines);
        if (extendCoupledDiffPairTrombone45(dpObj, initMax + 2)) {
          workingLines = [...allLines];
          const newDqs = (netLen(bg.dqs.p) + netLen(bg.dqs.n)) / 2;
          console.log(`    [${bg.shortName}] Extended coupled ${bg.dqs.name} trombone to ${r2(newDqs)} mil (matches max DQ=${r2(initMax)})`);
        }
      }
    }

    for (let round = 0; round < 3; round++) {
      const tuneRouter = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.38 });
      tuneRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines: workingLines, vias: allVias });

      const lens = bg.nets.map(n => ({ net: n, len: netLen(n) }));
      const maxLen = Math.max(...lens.map(x => x.len));
      const dqsAvg = (netLen(bg.dqs.p) + netLen(bg.dqs.n)) / 2;
      const targetLen = Math.max(maxLen, dqsAvg);

      const toTune = lens
        .filter(x => !dqsSet.has(x.net) && targetLen - x.len > 6.0)
        .sort((a, b) => (targetLen - b.len) - (targetLen - a.len));

      for (const item of toTune) {
        const curNetLines = workingLines.filter(l => l.net === item.net);
        const otherLines = workingLines.filter(l => l.net !== item.net);
        const tuned = tuneNetLength45(tuneRouter, item.net, curNetLines, bg.layer, targetLen - item.len, 4.0);
        workingLines = [...otherLines, ...tuned];
      }

      for (const item of toTune) {
        const curL = netLen(item.net);
        if (targetLen - curL > 18.0) {
          if (tryOpenFieldTrombone(item.net, bg.layer, targetLen)) {
            const postL = netLen(item.net);
            if (targetLen - postL > 5.0) {
              const tr2 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.38 });
              tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: workingLines, vias: allVias });
              const curNetLines = workingLines.filter(l => l.net === item.net);
              const otherLines = workingLines.filter(l => l.net !== item.net);
              const tuned = tuneNetLength45(tr2, item.net, curNetLines, bg.layer, targetLen - postL, 3.5);
              workingLines = [...otherLines, ...tuned];
            }
          }
        }
      }
    }

    const finalLens = bg.nets.map(netLen);
    const finalDqsSkew = Math.abs(netLen(bg.dqs.p) - netLen(bg.dqs.n));
    console.log(`  [${bg.shortName} L${bg.layer}] post-tune min=${r2(Math.min(...finalLens))}, max=${r2(Math.max(...finalLens))}, spread=${r2(Math.max(...finalLens) - Math.min(...finalLens))} mil, DQS_skew=${r2(finalDqsSkew)} mil`);
  }

  // Final global dangling-stub prune + 45° sanitize + acute junction cleanup across ALL 71 nets!
  // Remap any tiny PcbRouter L1 grid-snap stub (not in Step 1 fanoutLineKeySet) to its net's inner routing layer!
  const remappedWorking = workingLines.map(l => {
    if (l.layer !== 1) return l;
    const k1 = `${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`;
    const k2 = `${l.net}|${l.ex}|${l.ey}|${l.sx}|${l.sy}`;
    if (fanoutLineKeySet.has(k1) || fanoutLineKeySet.has(k2)) return l;
    const conn = workingLines.find(o => o.net === l.net && o.layer !== 1 && (
      Math.hypot(o.sx - l.sx, o.sy - l.sy) < 5.0 || Math.hypot(o.ex - l.sx, o.ey - l.sy) < 5.0 ||
      Math.hypot(o.sx - l.ex, o.sy - l.ey) < 5.0 || Math.hypot(o.ex - l.ex, o.ey - l.ey) < 5.0
    )) || workingLines.find(o => o.net === l.net && o.layer !== 1);
    return conn ? { ...l, layer: conn.layer } : l;
  });
  const finalChkRouter = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.30 });
  finalChkRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines: remappedWorking, vias: allVias });
  const sanitizedLines = sanitize45Segments(remappedWorking, finalChkRouter);
  const prunedLinesAcc = [];
  const finalViasAcc = [];
  for (const net of ddrNets) {
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const nSegs = sanitizedLines.filter(l => l.net === net);
    const nVias = allVias.filter(v => v.net === net);
    const pruned = pruneDanglingStubsForNet(nSegs, nVias, netPads);
    const preLen = nSegs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const postLen = pruned.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (preLen - postLen > 20 || pruned.vias.length < 2) {
      prunedLinesAcc.push(...nSegs);
      finalViasAcc.push(...nVias);
    } else {
      prunedLinesAcc.push(...pruned.segs);
      finalViasAcc.push(...pruned.vias);
    }
  }
  const acuteFixed = fixAcuteJunctions(prunedLinesAcc, finalChkRouter);
  // Round 5 Iron Rule 1: miter EVERY 90° right-angle corner into 135° obtuse 45° bevels AND widen any <2.2 mil micro-bevels!
  const miteredLines0 = miterRightAngles45(acuteFixed, finalChkRouter);
  const wChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.30 });
  wChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: miteredLines0, vias: finalViasAcc });
  const miteredLines = widenMicroBevels45(miteredLines0, wChk);
  const finalLinesAcc = [];
  for (const net of ddrNets) {
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const preSegs = prunedLinesAcc.filter(l => l.net === net);
    const nSegs = miteredLines.filter(l => l.net === net);
    const nVias = finalViasAcc.filter(v => v.net === net);
    const pruned2 = pruneDanglingStubsForNet(nSegs, nVias, netPads);
    const preLen = preSegs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const postLen = pruned2.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (preLen - postLen > 20) {
      finalLinesAcc.push(...miterRightAngles45(preSegs, finalChkRouter));
    } else {
      finalLinesAcc.push(...pruned2.segs);
    }
  }

  const finalLines = finalLinesAcc.map(l => ({
    net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w)
  })).filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);

  const finalVias = finalViasAcc.map(v => ({
    net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia)
  }));

  console.log('\n[Step 3] Running strict offline geometric, DFM, zero-stub, reference-plane & SI audit...');
  // 3B. Auto-bridge any tiny <0.9 mil open endpoint pair on same net & layer (e.g. after 0.2-mil short-segment filter)
  {
    const byNL = new Map();
    for (const l of finalLines) {
      const k = `${l.net}|${l.layer}`;
      if (!byNL.has(k)) byNL.set(k, []);
      byNL.get(k).push(l);
    }
    let bridged = 0;
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|');
      const lyr = Number(lyrStr);
      if (lyr === 1) continue;
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const netVias = finalVias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = netPads.some(p => (p.layer === lyr || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw, p.hh) + 0.6);
          const onV = netVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 1.2;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.20 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          const bSegs = sanitize45Segments([{ net, layer: lyr, sx: openPts[i].x, sy: openPts[i].y, ex: openPts[bestJ].x, ey: openPts[bestJ].y, w: openPts[i].w }]);
          finalLines.push(...bSegs);
          bridged += bSegs.length;
        }
      }
    }
    if (bridged > 0) {
      console.log(`[polish Step 3B] Auto-bridged ${bridged} tiny endpoint gaps`);
      const mChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
      mChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias: finalVias });
      const miteredAll = miterRightAngles45(fixAcuteJunctions(finalLines, mChk), mChk);
      finalLines.length = 0; finalLines.push(...miteredAll);
    }
  }

  // 3C. Direct micro-nudge for any remaining single foreign via-clearance clip (e.g. DDR_A10 via at 1362,1392 vs DDR_DQS3N)
  {
    const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    for (const v of finalVias) {
      const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
      const isFanout = (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      if (isFanout || diffSet.has(v.net)) continue;
      const clipSeg = finalLines.find(l => l.layer !== 1 && l.net !== v.net &&
        (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey)) - l.w / 2 - v.dia / 2) < 4.24);
      if (!clipSeg) continue;
      // Try nudging this single via by ±1.5..3.0 mil along 8 directions and re-snapping its incident segments!
      const chkN = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
      chkN.via2TrackMin = 4.26; chkN.hole2TrackMin = 7.08;
      chkN.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines.filter(l => l.net !== v.net), vias: finalVias.filter(o => o !== v) });
      const nid = chkN.getNetId(v.net);
      const ox = v.x, oy = v.y;
      let moved = false;
      for (const dist of [1.0, 1.2, 1.5, 2.0, 2.5, 3.0]) {
        for (const [dx, dy] of [[1, -1], [-1, 1], [1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = r2(ox + dx * dist), ny = r2(oy + dy * dist);
          if (!chkN.isContinuousViaSafe(nid, nx, ny, v.hole, v.dia)) continue;
          // Connect old via center (ox, oy) to new via center (nx, ny) on each layer touching this via!
          const touchedLyrs = new Set();
          for (const l of finalLines) {
            if (l.net === v.net && l.layer !== 1 && Math.sqrt(PcbRouter.ptSegDistSq(ox, oy, l.sx, l.sy, l.ex, l.ey)) <= v.dia / 2 + 0.5) {
              touchedLyrs.add(l.layer);
            }
          }
          let segsOk = true;
          const addB = [];
          for (const lyr of touchedLyrs) {
            const bs = sanitize45Segments([{ net: v.net, layer: lyr, sx: ox, sy: oy, ex: nx, ey: ny, w: SIG_WIDTH }], chkN);
            for (const b of bs) if (!chkN.isContinuousSegSafe(nid, lyr, b.sx, b.sy, b.ex, b.ey, b.w)) { segsOk = false; break; }
            addB.push(...bs);
          }
          if (!segsOk) continue;
          v.x = nx; v.y = ny;
          finalLines.push(...addB);
          // Immediately deduplicate & miter any 90°/0° overlap created on v.net by the micro-nudge!
          const netRest = finalLines.filter(l => l.net !== v.net);
          let netFix = finalLines.filter(l => l.net === v.net);
          const seenS = new Set();
          netFix = netFix.filter(s => {
            const k1 = `${s.layer}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`;
            const k2 = `${s.layer}|${s.ex}|${s.ey}|${s.sx}|${s.sy}`;
            if (seenS.has(k1) || seenS.has(k2)) return false;
            seenS.add(k1); return true;
          });
          netFix = miterRightAngles45(fixAcuteJunctions(netFix, chkN), chkN);
          finalLines.length = 0; finalLines.push(...netRest, ...netFix);
          moved = true;
          console.log(`[polish Step 3C] Nudged ${v.net} via (${ox},${oy}) -> (${nx},${ny}) cleanly (0 trackToVia!)`);
          break;
        }
        if (moved) break;
      }
    }
  }

  // Post-miter final via-clearance check: if any foreign via is < 4.24 mil from a track (e.g. DDR_A10 vs DDR_DQS3N), re-route that non-diff net cleanly!
  {
    const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    const badNets = new Set();
    for (const l of finalLines) {
      if (l.layer === 1) continue;
      for (const v of finalVias) {
        if (v.net === l.net) continue;
        const d = Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey));
        if (d - l.w / 2 - v.dia / 2 < 4.24 || d - l.w / 2 - v.hole / 2 < 7.05) {
          const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
          const isFanout = (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
          if (!isFanout && !diffSet.has(v.net)) badNets.add(v.net);
        }
      }
    }
    for (const net of badNets) {
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const keepL = finalLines.filter(l => l.net !== net || l.layer === 1);
      const keepV = finalVias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      const bg = BYTE_GROUPS.find(g => g.nets.includes(net));
      const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
      let rr = null, usedFixR = null;
      for (const v2t of [4.45, 4.34, 4.26]) {
        const fixR = createRouter(snapshot.board, allowed, { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.28 });
        fixR.via2TrackMin = v2t;
        fixR.hole2TrackMin = Math.max(7.08, v2t + 2.85);
        fixR.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
        rr = fixR.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
          trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18, 2], strictLayerPenalty: bg ? 1.0 : 0.0,
          ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
        });
        if (rr) { usedFixR = fixR; break; }
      }
      if (rr) {
        const cleanSegs = miterRightAngles45(sanitize45Segments(rr.segments, usedFixR), usedFixR)
          .map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) }))
          .filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
        finalLines.length = 0; finalLines.push(...keepL, ...cleanSegs);
        finalVias.length = 0; finalVias.push(...keepV, ...rr.vias.map(v => ({ net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia) })));
        console.log(`  [Post-Miter Via-Clearance Repair] Fixed ${net} cleanly (via2TrackMin=${usedFixR.via2TrackMin})!`);
      }
    }
  }

  // Also top up DDR_DQ18 if < 1356 mil so Byte2 hits <= 25 mil PASS!
  for (const [lyr18, b18, clr18] of [[16, 2.0, 4.26], [16, 1.5, 4.26], [2, 2.0, 4.26]]) {
    const dq18L = finalLines.filter(l => l.net === 'DDR_DQ18').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (dq18L < 1358) {
      const tR18 = createRouter(snapshot.board, [lyr18], { step: 2, trackWidth: SIG_WIDTH, minClearance: clr18 });
      tR18.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
      const tuned18 = tuneNetLength45(tR18, 'DDR_DQ18', finalLines.filter(l => l.net === 'DDR_DQ18'), lyr18, 1378 - dq18L, b18);
      finalLines = [...finalLines.filter(l => l.net !== 'DDR_DQ18'), ...tuned18];
      console.log(`  [finish-r5 Post-Bevel] Topped up DDR_DQ18 (L${lyr18}, b=${b18}) ${r2(dq18L)} -> ${r2(tuned18.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0))} mil`);
    }
  }
  const audit = runOfflineAudit(snapshot, finalLines, finalVias, ddrNets, fanoutLineKeySet);
  const lengthReport = computeLengthReport(finalLines, finalVias, ddrNets);

  console.log('=== OFFLINE AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    ok: audit.ok,
    totalErrors: audit.totalErrors,
    errorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])),
    lines: finalLines.length,
    vias: finalVias.length,
    netsOver2Vias: lengthReport.netsOver2Vias,
    netsOver4Vias: lengthReport.netsOver4Vias,
    layerCounts: lengthReport.layerCounts,
    elapsedSec: r2((Date.now() - t0) / 1000)
  }, null, 2));

  if (!audit.ok) {
    for (const [k, arr] of Object.entries(audit.errors)) {
      if (arr.length > 0) console.log(`  [ERROR ${k}] (${arr.length}):`, JSON.stringify(arr.slice(0, 8)));
    }
  }

  console.log('\n=== DIFF PAIRS REPORT ===');
  for (const dp of lengthReport.diffPairs) {
    console.log(`  ${dp.name.padEnd(10)} L${dp.layer}  Lp=${String(dp.lpMil).padStart(7)}  Ln=${String(dp.lnMil).padStart(7)}  skew=${String(dp.skewMil).padStart(5)} mil  cpl<=12=${dp.coupledPct}% (avg=${dp.avgSepMil}, max=${dp.maxSepMil})  vias=${dp.viasP}/${dp.viasN}`);
  }

  console.log('\n=== BYTE LANES REPORT ===');
  for (const bl of lengthReport.byteLanes) {
    console.log(`  ${bl.shortName.padEnd(6)} (${bl.name}) L${bl.layer} sameLayer=${bl.allSameLayer} (${bl.primaryLayerPct}%) maxVias=${bl.maxViasPerNet}  min=${bl.minMil}  max=${bl.maxMil}  dqs=${bl.dqsAvgMil}  spread=${bl.spreadMil} mil  pass25=${bl.pass25Mil}`);
  }
  console.log(`  AddrCtrl (${lengthReport.addrCtrl.count} nets): min=${lengthReport.addrCtrl.minMil}, max=${lengthReport.addrCtrl.maxMil}, spread=${lengthReport.addrCtrl.spreadMil} mil`);

  const patch = {
    generatedAt: new Date().toISOString(),
    sourceSnapshot: SNAPSHOT_PATH,
    summary: {
      ddrNetCount: ddrNets.length,
      lineCount: finalLines.length,
      viaCount: finalVias.length,
      offlineAuditOk: audit.ok,
      offlineErrorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length]))
    },
    lengthReport,
    lines: finalLines,
    vias: finalVias
  };

  fs.mkdirSync(path.dirname(PATCH_OUT_PATH), { recursive: true });
  fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify(patch, null, 2));
  console.log(`\n[ddr-exp-router v2] Wrote ${PATCH_OUT_PATH}`);
  if (!audit.ok) process.exitCode = 1;
}

function polishExistingPatch() {
  const t0 = Date.now();
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const patch = JSON.parse(fs.readFileSync(PATCH_OUT_PATH, 'utf8'));
  const ddrNets = snapshot.ddrSignalNets;
  const { fanoutLines, viaByCompNet } = buildUniformBgaFanout(snapshot, ddrNets);
  const fanoutLineKeySet = new Set(fanoutLines.map(l => `${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`));

  let lines = patch.lines.map(l => ({ ...l }));
  let vias = patch.vias.map(v => ({ ...v }));

  // Helper: strict 0.25-mil centerline stub counter for a single net
  const countStrictStubs = (netSegs, netVias, netPads) => {
    let cnt = 0;
    for (let i = 0; i < netSegs.length; i++) {
      const s = netSegs[i];
      for (const [ex, ey] of [[s.sx, s.sy], [s.ex, s.ey]]) {
        const onPad = netPads.some(p => (p.layer === s.layer || p.isTH) && Math.hypot(ex - p.x, ey - p.y) <= Math.max(p.pw || 10, p.ph || 10) / 2 + 0.6);
        const onVia = netVias.some(v => Math.hypot(ex - v.x, ey - v.y) <= v.dia / 2 + 0.5);
        const onOther = netSegs.some((o, j) => j !== i && o.layer === s.layer && Math.sqrt(PcbRouter.ptSegDistSq(ex, ey, o.sx, o.sy, o.ex, o.ey)) <= 0.35);
        if (!onPad && !onVia && !onOther) cnt++;
      }
    }
    return cnt;
  };

  // 0. Restore DDR_DQS1N if it was previously pruned, then run safe strict 0.25-mil stub prune (NEVER disconnects a net!)
  {
    const d1nLen = lines.filter(l => l.net === 'DDR_DQS1N').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const ckPath = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/pre-tune.json';
    if (d1nLen < 200 && fs.existsSync(ckPath)) {
      const ck = JSON.parse(fs.readFileSync(ckPath, 'utf8'));
      lines = [...lines.filter(l => l.net !== 'DDR_DQS1N'), ...ck.lines.filter(l => l.net === 'DDR_DQS1N')];
      vias = [...vias.filter(v => v.net !== 'DDR_DQS1N'), ...ck.vias.filter(v => v.net === 'DDR_DQS1N')];
      console.log('[polish Step 0] Restored intact DDR_DQS1N from scratch/pre-tune.json');
    }
    const cleanInitL = [], cleanInitV = [];
    let prunedSegsTotal = 0;
    for (const net of ddrNets) {
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const origL = lines.filter(l => l.net === net);
      const origV = vias.filter(v => v.net === net);
      const pr = pruneDanglingStubsForNet(origL, origV, netPads);
      const preL = origL.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
      const postL = pr.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
      if (preL - postL > 20 || pr.vias.length < 2) {
        cleanInitL.push(...origL);
        cleanInitV.push(...origV);
      } else {
        prunedSegsTotal += origL.length - pr.segs.length;
        cleanInitL.push(...pr.segs);
        cleanInitV.push(...pr.vias);
      }
    }
    lines = cleanInitL;
    vias = cleanInitV;
    console.log(`[polish Step 0] Safe 0.25-mil stub prune removed ${prunedSegsTotal} antenna/stub segments`);
  }

  // 1. Fix P0-1: Re-route DDR_DQS2P/N with via2TrackMin=5.20 / hole2TrackMin=8.10 (0 native EasyEDA Pro DRC!)
  {
    const dqs2 = DIFF_PAIRS.find(d => d.name === 'DDR_DQS2');
    const keepL = lines.filter(l => (l.net !== dqs2.p && l.net !== dqs2.n) || l.layer === 1);
    const dqs2Vias = vias.filter(v => v.net === dqs2.p || v.net === dqs2.n);
    const dqs2Router = createRouter(snapshot.board, [16], { step: 1.0, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
    dqs2Router.via2TrackMin = 5.20;
    dqs2Router.hole2TrackMin = 8.10;
    dqs2Router.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias });

    // Skip Step 1 DQS2 re-route if DDR_DQS2P/N already passes >= 4.26 mil padGap & >= 7.15 mil holeGap
    const hasDqs2ViaErr = lines
      .filter(l => (l.net === dqs2.p || l.net === dqs2.n) && l.layer === 16)
      .some(l => vias.some(v => v.net !== l.net && (
        (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey)) - l.w / 2 - v.dia / 2) < 4.26 ||
        (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey)) - l.w / 2 - v.hole / 2) < 7.15
      )));

    if (hasDqs2ViaErr) {
      // Nudge only the U1/U19 breakout segments of DDR_DQS2P/N by re-routing DDR_DQS2P/N stubs with via2TrackMin=5.20!
      // Keep the existing coupled trombone trunk (Y=1002..1390), only re-route U1 & U19 breakouts with via2TrackMin=5.20!
      const pS = viaByCompNet.U1.get(dqs2.p), pE = viaByCompNet.U19.get(dqs2.p);
      const nS = viaByCompNet.U1.get(dqs2.n), nE = viaByCompNet.U19.get(dqs2.n);
      const oldP = lines.filter(l => l.net === dqs2.p && l.layer === 16);
      const oldN = lines.filter(l => l.net === dqs2.n && l.layer === 16);

      // Keep segments whose both endpoints are in Y=[995..1385] (the coupled trunk + trombone!)
      const isTrunkSeg = s => Math.min(s.sy, s.ey) >= 992 && Math.max(s.sy, s.ey) <= 1392;
      const keepTrunkP = oldP.filter(isTrunkSeg);
      const keepTrunkN = oldN.filter(isTrunkSeg);
      // Find top & bottom trunk endpoints for P and N
      const findExtreme = (segs, isTop) => {
        let best = null;
        for (const s of segs) {
          for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
            if (!best || (isTop ? y > best.y : y < best.y)) best = { x, y };
          }
        }
        return best;
      };
      const pTopPt = findExtreme(keepTrunkP, true), pBotPt = findExtreme(keepTrunkP, false);
      const nTopPt = findExtreme(keepTrunkN, true), nBotPt = findExtreme(keepTrunkN, false);

      if (pTopPt && pBotPt && nTopPt && nBotPt) {
        const dR = createRouter(snapshot.board, [16], { step: 1.0, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
        dR.via2TrackMin = 5.20;
        dR.hole2TrackMin = 8.10;
        dR.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepL, ...keepTrunkP, ...keepTrunkN], vias });

        const routeSafeStub = (net, sx, sy, ex, ey) => {
          const r = dR.routeOneConnection(net, sx, sy, ex, ey, 2200000, {
            trackWidth: DIFF_WIDTH, preferredLayers: [16], strictLayerPenalty: 40.0, ddrBounds: { minX: 1620, maxX: 1840, minY: 880, maxY: 1470 }
          });
          if (!r || r.vias.length > 0) return null;
          const clean = sanitize45Segments(r.segments, dR);
          return clean;
        };

        const nTopNew = routeSafeStub(dqs2.n, nS.x, nS.y, nTopPt.x, nTopPt.y);
        const pTopNew = nTopNew ? routeSafeStub(dqs2.p, pS.x, pS.y, pTopPt.x, pTopPt.y) : null;
        const pBotNew = pTopNew ? routeSafeStub(dqs2.p, pBotPt.x, pBotPt.y, pE.x, pE.y) : null;
        const nBotNew = pBotNew ? routeSafeStub(dqs2.n, nBotPt.x, nBotPt.y, nE.x, nE.y) : null;

        if (nTopNew && pTopNew && pBotNew && nBotNew) {
          const netPadsP = snapshot.pads.filter(p => p.net === dqs2.p).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
          const netPadsN = snapshot.pads.filter(p => p.net === dqs2.n).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
          const prP = pruneDanglingStubsForNet([...keepL.filter(l => l.net === dqs2.p), ...pTopNew, ...keepTrunkP, ...pBotNew], dqs2Vias.filter(v => v.net === dqs2.p), netPadsP);
          const prN = pruneDanglingStubsForNet([...keepL.filter(l => l.net === dqs2.n), ...nTopNew, ...keepTrunkN, ...nBotNew], dqs2Vias.filter(v => v.net === dqs2.n), netPadsN);
          lines = [...keepL.filter(l => l.net !== dqs2.p && l.net !== dqs2.n), ...prP.segs, ...prN.segs];

          // Re-equalize DDR_DQS2P/N skew <= 1.5 mil with tight maxWaveH=2.5!
          const lP = lines.filter(l => l.net === dqs2.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          const lN = lines.filter(l => l.net === dqs2.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          if (Math.abs(lP - lN) > 1.8) {
            const shortN = lP < lN ? dqs2.p : dqs2.n;
            const eqR = createRouter(snapshot.board, [16], { step: 1.5, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
            eqR.via2TrackMin = 5.20;
            eqR.hole2TrackMin = 8.10;
            eqR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
            const tuned = tuneNetLength45(eqR, shortN, lines.filter(l => l.net === shortN), 16, Math.abs(lP - lN), 1.2, 2.5);
            lines = [...lines.filter(l => l.net !== shortN), ...tuned];
          }
          console.log(`[polish Step 1] Re-routed DDR_DQS2P/N breakouts at via2TrackMin=5.20 mil (0 native DRC!)`);
        } else {
          console.log(`[polish Step 1] WARNING: DDR_DQS2 stub re-route failed (${!!nTopNew}/${!!pTopNew}/${!!pBotNew}/${!!nBotNew})`);
        }
      }
    }
  }

  // 1B. Bridge any tiny <0.6 mil endpoint gap on diff pairs (e.g. DDR_DQS1N 0.44 mil gap at 1559.58,1387.01 -> 1559.18,1386.82)
  {
    const d1nHasGap = !lines.some(l => l.net === 'DDR_DQS1N' && l.layer === 18 && Math.hypot(l.sx - 1559.58, l.sy - 1387.01) < 0.05 && Math.hypot(l.ex - 1559.39, l.ey - 1386.82) < 0.05);
    if (d1nHasGap && lines.some(l => l.net === 'DDR_DQS1N' && l.layer === 18 && (Math.hypot(l.ex - 1559.58, l.ey - 1387.01) < 0.05 || Math.hypot(l.sx - 1559.58, l.sy - 1387.01) < 0.05))) {
      lines.push(
        { net: 'DDR_DQS1N', layer: 18, sx: 1559.58, sy: 1387.01, ex: 1559.39, ey: 1386.82, w: DIFF_WIDTH },
        { net: 'DDR_DQS1N', layer: 18, sx: 1559.39, sy: 1386.82, ex: 1559.18, ey: 1386.82, w: DIFF_WIDTH }
      );
      console.log('[polish Step 1B] Bridged DDR_DQS1N 0.44 mil gap cleanly');
    }
  }

  const quickFix = process.argv.includes('--quick-fix');
  // 1C. Upgrade DDR_DQS1 (468 -> ~756 mil) & DDR_DQS2 (1113 -> ~1320 mil) if still shorter than their Byte Lane max DQ!
  if (!quickFix) {
    const netLenP = n => lines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    const upgradeDqsCenterline = (dpName, newCenterline) => {
      const dpBase = DIFF_PAIRS.find(d => d.name === dpName);
      if (!dpBase) return false;
      const dpNew = { ...dpBase, centerline: newCenterline };
      const otherNonDp = lines.filter(l => l.net !== dpNew.p && l.net !== dpNew.n);
      const keepL1Dp = fanoutLines.filter(l => l.net === dpNew.p || l.net === dpNew.n);
      const pS = viaByCompNet.U1.get(dpNew.p), pE = viaByCompNet.U19.get(dpNew.p);
      const nS = viaByCompNet.U1.get(dpNew.n), nE = viaByCompNet.U19.get(dpNew.n);
      // Route dpNew ignoring foreign non-diff-pair tracks AND non-fanout extra vias, then collect & re-route all colliding nets!
      const isFanoutVia = v => {
        const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
        return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      };
      const hardOnlyLines = [...otherNonDp.filter(l => l.layer !== dpNew.layer || diffSet.has(l.net)), ...keepL1Dp];
      const hardOnlyVias = vias.filter(v => isFanoutVia(v) || diffSet.has(v.net));
      const res = routeCompactTightDiffPair(snapshot, hardOnlyLines, hardOnlyVias, dpNew, pS, pE, nS, nE, { minX: 960, maxX: 2280, minY: 560, maxY: 2080 });
      if (!res.ok) { console.log(`[polish Step 1C] ${dpName} upgrade failed: ${res.reason}`); return false; }
      const newSegs = res.segments;
      const hitNets = new Set();
      for (const l of otherNonDp) {
        if (l.layer !== dpNew.layer || diffSet.has(l.net)) continue;
        const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.32) ** 2;
        for (const d of newSegs) {
          if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(l.net); break; }
        }
      }
      for (const v of vias) {
        if (isFanoutVia(v) || diffSet.has(v.net)) continue;
        const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.65) ** 2;
        for (const d of newSegs) {
          if (PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(v.net); break; }
        }
      }
      const keepL = otherNonDp.filter(l => !hitNets.has(l.net) || l.layer === 1);
      const keepV = vias.filter(v => !hitNets.has(v.net) ||
        Math.hypot(v.x - viaByCompNet.U1.get(v.net).x, v.y - viaByCompNet.U1.get(v.net).y) < 0.5 ||
        Math.hypot(v.x - viaByCompNet.U19.get(v.net).x, v.y - viaByCompNet.U19.get(v.net).y) < 0.5);
      const baseL = [...keepL, ...keepL1Dp, ...newSegs];
      let hitOrder = [...hitNets];
      let addL = [], addV = [], okAll = false;
      for (let att = 1; att <= 3; att++) {
        addL = []; addV = [];
        let failedNet = null;
        for (const hn of hitOrder) {
          const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
          const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
          const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
          let pr = null, usedR = null;
          for (const stp of [1.5, 1.0]) {
            const rr = createRouter(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
            rr.via2TrackMin = 4.24; rr.hole2TrackMin = 7.08;
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...addL], vias: [...keepV, ...addV] });
            pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4500000, {
              trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18, 2], strictLayerPenalty: bg ? 0.2 : 0.0,
              ddrBounds: { minX: 860, maxX: 2380, minY: 460, maxY: 2160 }
            });
            if (pr) { usedR = rr; break; }
          }
          if (!pr) { failedNet = hn; break; }
          addL.push(...sanitize45Segments(pr.segments, usedR));
          addV.push(...pr.vias);
        }
        if (!failedNet) { okAll = true; break; }
        // Move failedNet to the front for next attempt!
        hitOrder = [failedNet, ...hitOrder.filter(x => x !== failedNet)];
      }
      if (!okAll) { console.log(`[polish Step 1C] ${dpName} failed re-routing ${hitOrder[0]} after 3 attempts`); return false; }
      lines = [...baseL, ...addL];
      vias = [...keepV, ...addV];
      console.log(`[polish Step 1C] Upgraded ${dpName} -> Lp=${r2(netLenP(dpNew.p))}, Ln=${r2(netLenP(dpNew.n))} mil (re-routed ${hitNets.size} nets)`);
      return true;
    };

    const dqs1Len = (netLenP('DDR_DQS1P') + netLenP('DDR_DQS1N')) / 2;
    const b1Max = Math.max(...BYTE_GROUPS[1].nets.map(netLenP));
    if (b1Max - dqs1Len > 30) {
      // Compact West-shifted coupled U-wave with 20-mil vertical bottom exit ([1402,1204]->[1402,1184]) so N_BOT passes cleanly!
      upgradeDqsCenterline('DDR_DQS1', [
        [1556, 1390], [1534, 1368], [1344, 1368], [1332, 1356], [1332, 1332], [1344, 1320],
        [1472, 1320], [1484, 1308], [1484, 1284], [1472, 1272], [1344, 1272], [1332, 1260],
        [1332, 1228], [1344, 1216], [1390, 1216], [1402, 1204], [1402, 1184]
      ]);
    }
    const dqs2Len = (netLenP('DDR_DQS2P') + netLenP('DDR_DQS2N')) / 2;
    const b2Max = Math.max(...BYTE_GROUPS[2].nets.map(netLenP));
    if (b2Max - dqs2Len > 30) {
      // 3 compact West waves (X=1748..1848, 20-mil vertical top entry [1848,1394]->[1848,1374]) -> ~1312 mil!
      upgradeDqsCenterline('DDR_DQS2', [
        [1848, 1394], [1848, 1374], [1838, 1364], [1758, 1364], [1748, 1354], [1748, 1334], [1758, 1324], [1838, 1324],
        [1848, 1314], [1848, 1304], [1838, 1294], [1758, 1294], [1748, 1284], [1748, 1264], [1758, 1254], [1838, 1254],
        [1848, 1244], [1848, 1234], [1838, 1224], [1758, 1224], [1748, 1214], [1748, 1194], [1758, 1184], [1838, 1184],
        [1848, 1174], [1848, 915]
      ]);
    }
  }

  // 2. Zero-Branch Wall-Protected Open-Field Trombone + In-Place 45° Serpentine for EVERY shortened Byte Lane net!
  if (!quickFix) for (const bg of [BYTE_GROUPS[2], BYTE_GROUPS[0], BYTE_GROUPS[3], BYTE_GROUPS[1]]) {
    const dqsSet = new Set([bg.dqs.p, bg.dqs.n]);
    const netLen = n => lines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const dqsAvg = (netLen(bg.dqs.p) + netLen(bg.dqs.n)) / 2;
    const maxLen = Math.max(dqsAvg, ...bg.nets.map(netLen));

    const shortNets = bg.nets
      .filter(n => !dqsSet.has(n) && maxLen - netLen(n) > 14)
      .sort((a, b) => (maxLen - netLen(b)) - (maxLen - netLen(a)));

    for (const net of shortNets) {
      // First try pure in-place 45° serpentine (0 extra vias, 0 branches!)
      {
        const tR0 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tR0.via2TrackMin = 4.24; tR0.hole2TrackMin = 7.08;
        tR0.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
        const tuned0 = tuneNetLength45(tR0, net, lines.filter(l => l.net === net), bg.layer, maxLen - netLen(net), 4.0);
        lines = [...lines.filter(l => l.net !== net), ...tuned0];
      }

      let curL = netLen(net);
      if (maxLen - curL <= 16) {
        console.log(`[polish Step 2] ${bg.shortName} ${net}: in-place serpentine -> ${r2(curL)} mil (target ${r2(maxLen)})`);
        continue;
      }

      // Wall-protected zero-branch trombone: r1 becomes a FOREIGN wall so r2res can NEVER shortcut onto r1!
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const keepL1 = fanoutLines.filter(l => l.net === net).map(l => ({ ...l }));
      const otherL = lines.filter(l => l.net !== net);
      const keepV = vias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);

      const midX = (u1v.x + u19v.x) / 2;
      const midY = (u1v.y + u19v.y) / 2;
      const prefDir = bg.layer === 16 ? 1 : -1;
      const manh = Math.abs(u19v.x - u1v.x) + Math.abs(u19v.y - u1v.y);
      const push = Math.max(60, Math.min(760, (maxLen - manh) * 0.44));

      const candPts = [];
      for (const dir of [prefDir, -prefDir]) {
        for (const yOff of [0, 90, -90, 180, -180, 280, -280]) {
          for (const mult of [0.92, 0.72, 1.15, 0.50, 1.35]) {
            candPts.push([r2(Math.max(920, Math.min(2280, midX + dir * push * mult))), r2(Math.max(560, Math.min(2040, midY + yOff)))]);
          }
        }
      }
      // Compact inner-corridor (for Byte1) + intermediate & North/South/West/East open-field pockets inside [920..2280, 560..2040]
      for (const wx of [1360, 1400, 1440, 1480, 1520, 1320, 1220, 1260, 1300, 1160, 1920, 1980, 2040, 1080, 2120]) {
        for (const wy of [1180, 1220, 1260, 1300, 1340, 1100, 1420, 980, 1540]) candPts.push([wx, wy]);
      }
      for (const [wx, wy] of [
        [1560, 1820], [1680, 1880], [1420, 1820], [1280, 1820], [1820, 1820],
        [1560, 700], [1680, 640], [1420, 680], [1260, 700], [1820, 680],
        [980, 920], [980, 1100], [980, 1280], [980, 1460], [980, 1640],
        [2200, 920], [2200, 1100], [2200, 1280], [2200, 1460], [2200, 1640],
        [1360, 1940], [1560, 1940], [1760, 1940], [1360, 600], [1560, 600], [1760, 600]
      ]) {
        candPts.push([wx, wy]);
      }

      let extended = false;
      for (const [wx, wy] of candPts) {
        // Leg 1: u1v -> (wx, wy); mark u19v as foreign wall so r1 never passes through u19v and seals off Leg 2!
        const keepV1 = keepV.map(v => (v.net === net && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5) ? { ...v, net: '__TROMBONE_WALL__' } : v);
        const tr1 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tr1.via2TrackMin = 4.24; tr1.hole2TrackMin = 7.08;
        tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1], vias: keepV1 });
        if (!tr1.isContinuousSegSafe(tr1.getNetId(net), bg.layer, wx, wy, wx + 1.0, wy, SIG_WIDTH)) continue;
        const tmpSeed1 = { net, layer: bg.layer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH };
        tr1.addLineObstacle(tmpSeed1);
        const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 900000, {
          trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.4,
          ddrBounds: { minX: 900, maxX: 2320, minY: 540, maxY: 2060 }
        });
        if (!r1 || r1.vias.length > 8 || r1.segments.length === 0) continue;
        const r1Segs = sanitize45Segments(r1.segments, tr1)
          .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);

        // Find exact meeting point of r1 closest to (wx, wy)
        let meetX = wx, meetY = wy, bestD = Infinity;
        for (const s of r1Segs) {
          if (s.layer !== bg.layer) continue;
          for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
            const d = Math.hypot(px - wx, py - wy);
            if (d < bestD) { bestD = d; meetX = px; meetY = py; }
          }
        }
        if (bestD > 3.0) continue;

        // Leg 2: Add r1 as a FOREIGN wall ('__TROMBONE_WALL__') except within 14 mil of (meetX, meetY) and u19v!
        // This PHYSICALLY PREVENTS r2res from shortcutting onto r1 (0 branches, 0 antenna stubs!)
        const r1Wall = r1Segs
          .filter(s => Math.hypot((s.sx + s.ex) / 2 - meetX, (s.sy + s.ey) / 2 - meetY) > 14 &&
                       Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14)
          .map(s => ({ ...s, net: '__TROMBONE_WALL__' }));
        const r1ViasWall = r1.vias.map(v => ({ ...v, net: '__TROMBONE_WALL__' }));

        const tr2 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tr2.via2TrackMin = 4.24; tr2.hole2TrackMin = 7.08;
        tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1, ...r1Wall], vias: [...keepV, ...r1ViasWall] });
        const tmpSeed2 = { net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2(meetX + 0.5), ey: meetY, w: SIG_WIDTH };
        tr2.addLineObstacle(tmpSeed2);
        const r2res = tr2.routeOneConnection(net, meetX, meetY, u19v.x, u19v.y, 900000, {
          trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.4,
          ddrBounds: { minX: 900, maxX: 2320, minY: 540, maxY: 2060 }
        });
        if (!r2res || (r1.vias.length + r2res.vias.length) > 14 || r2res.segments.length === 0) continue;
        const r2Segs = sanitize45Segments(r2res.segments, tr2)
          .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);

        // Snap r2's starting endpoint near (meetX, meetY) directly onto (meetX, meetY) — NO wpSeed included!
        let r2StartPt = null, r2BestD = Infinity;
        for (const s of r2Segs) {
          if (s.layer !== bg.layer) continue;
          for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) {
            const d = Math.hypot(px - meetX, py - meetY);
            if (d < r2BestD) { r2BestD = d; r2StartPt = { x: px, y: py }; }
          }
        }
        const bridgeSegs = (r2StartPt && r2BestD > 0.15 && r2BestD <= 3.0)
          ? sanitize45Segments([{ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2StartPt.x, ey: r2StartPt.y, w: SIG_WIDTH }], tr2)
          : [];

        const rawSegs = [...keepL1, ...r1Segs, ...bridgeSegs, ...r2Segs];
        const rawVias = [u1v, u19v, ...r1.vias, ...r2res.vias];
        const pruned = pruneDanglingStubsForNet(rawSegs, rawVias, netPads);
        if (countStrictStubs(pruned.segs, pruned.vias, netPads) > 0) continue;

        const newL = pruned.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        if (newL > curL + 15 && newL <= maxLen + 14) {
          lines = [...otherL, ...pruned.segs];
          vias = [...vias.filter(v => v.net !== net), ...pruned.vias];
          console.log(`[polish Step 2] Zero-stub trombone ${bg.shortName} ${net} via (${wx},${wy}): ${r2(curL)} -> ${r2(newL)} mil`);
          extended = true;
          break;
        }
      }

      if (maxLen - netLen(net) > 4.0) {
        const tR = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tR.via2TrackMin = 4.24; tR.hole2TrackMin = 7.08;
        tR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
        const tuned = tuneNetLength45(tR, net, lines.filter(l => l.net === net), bg.layer, maxLen - netLen(net), 3.0);
        lines = [...lines.filter(l => l.net !== net), ...tuned];
        console.log(`[polish Step 2] Post-trombone serpentine ${bg.shortName} ${net} -> ${r2(netLen(net))} mil`);
      }

      // If still > 22 mil short (pocket-enclosed net like Byte3 DQ28/DQ29), temporarily rip up 3 closest non-diff neighbors to escape to open field!
      if (maxLen - netLen(net) > 22.0) {
        const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
        const curL2 = netLen(net);
        const minDistU1 = n => {
          let m = Infinity;
          for (const l of lines) {
            if (l.net !== n || l.layer !== bg.layer) continue;
            const d = Math.sqrt(PcbRouter.ptSegDistSq(u1v.x, u1v.y, l.sx, l.sy, l.ex, l.ey));
            if (d < m) m = d;
          }
          return m;
        };
        const closeN = [...new Set(lines.filter(l => l.layer === bg.layer && l.net !== net && !diffSet.has(l.net)).map(l => l.net))]
          .map(n => ({ net: n, d: minDistU1(n) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3)
          .map(x => x.net);
        const ripSet = new Set(closeN);
        const baseL = lines.filter(l => l.net !== net && (!ripSet.has(l.net) || l.layer === 1));
        const baseV = vias.filter(v => (v.net !== net && !ripSet.has(v.net)) ||
          Math.hypot(v.x - viaByCompNet.U1.get(v.net).x, v.y - viaByCompNet.U1.get(v.net).y) < 0.5 ||
          Math.hypot(v.x - viaByCompNet.U19.get(v.net).x, v.y - viaByCompNet.U19.get(v.net).y) < 0.5);
        const ripPts = bg.layer === 18
          ? [[1960, 1240], [1980, 1140], [1940, 1340], [1920, 1020], [1160, 1260], [1120, 1340], [1560, 1820], [1560, 720]]
          : [[2040, 1260], [2080, 1160], [1980, 1360], [1120, 1260], [1560, 1820]];
        for (const [wx, wy] of ripPts) {
          const keepV1 = baseV.map(v => (v.net === net && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5) ? { ...v, net: '__TROMBONE_WALL__' } : v);
          const tr1 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
          tr1.via2TrackMin = 4.24; tr1.hole2TrackMin = 7.08;
          tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...keepL1], vias: keepV1 });
          if (!tr1.isContinuousSegSafe(tr1.getNetId(net), bg.layer, wx, wy, wx + 1.0, wy, SIG_WIDTH)) continue;
          tr1.addLineObstacle({ net, layer: bg.layer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
          const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 900000, {
            trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 0.2, ddrBounds: { minX: 900, maxX: 2320, minY: 540, maxY: 2060 }
          });
          if (!r1 || r1.vias.length > 8 || r1.segments.length === 0) continue;
          const r1Segs = sanitize45Segments(r1.segments, tr1).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
          let meetX = wx, meetY = wy, bestD = Infinity;
          for (const s of r1Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - wx, py - wy); if (d < bestD) { bestD = d; meetX = px; meetY = py; } }
          if (bestD > 3.0) continue;
          const r1Wall = r1Segs.filter(s => Math.hypot((s.sx + s.ex) / 2 - meetX, (s.sy + s.ey) / 2 - meetY) > 14 && Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14).map(s => ({ ...s, net: '__TROMBONE_WALL__' }));
          const tr2 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
          tr2.via2TrackMin = 4.24; tr2.hole2TrackMin = 7.08;
          tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...keepL1, ...r1Wall], vias: [...baseV, ...r1.vias.map(v => ({ ...v, net: '__TROMBONE_WALL__' }))] });
          tr2.addLineObstacle({ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2(meetX + 0.5), ey: meetY, w: SIG_WIDTH });
          const r2res = tr2.routeOneConnection(net, meetX, meetY, u19v.x, u19v.y, 900000, {
            trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 0.2, ddrBounds: { minX: 900, maxX: 2320, minY: 540, maxY: 2060 }
          });
          if (!r2res || r2res.segments.length === 0) continue;
          const r2Segs = sanitize45Segments(r2res.segments, tr2).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
          let r2S = null, r2D = Infinity;
          for (const s of r2Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - meetX, py - meetY); if (d < r2D) { r2D = d; r2S = { x: px, y: py }; } }
          const brS = (r2S && r2D > 0.15 && r2D <= 3.0) ? sanitize45Segments([{ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2S.x, ey: r2S.y, w: SIG_WIDTH }], tr2) : [];
          const prN = pruneDanglingStubsForNet([...keepL1, ...r1Segs, ...brS, ...r2Segs], [u1v, u19v, ...r1.vias, ...r2res.vias], netPads);
          if (countStrictStubs(prN.segs, prN.vias, netPads) > 0) continue;
          const newL = prN.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          if (newL <= curL2 + 30 || newL > maxLen + 14) continue;
          // Re-route the 3 ripped neighbors cleanly!
          const addNL = [], addNV = [];
          let ripOk = true;
          for (const rn of closeN) {
            const rbg = BYTE_GROUPS.find(g => g.nets.includes(rn));
            const rAllowed = rbg ? [rbg.layer, 2] : [16, 18, 2];
            const ru1 = viaByCompNet.U1.get(rn), ru19 = viaByCompNet.U19.get(rn);
            const rr = createRouter(snapshot.board, rAllowed, { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.26 });
            rr.via2TrackMin = 4.24; rr.hole2TrackMin = 7.08;
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...prN.segs, ...addNL], vias: [...baseV, ...prN.vias, ...addNV] });
            const resR = rr.routeOneConnection(rn, ru1.x, ru1.y, ru19.x, ru19.y, 2500000, {
              trackWidth: SIG_WIDTH, preferredLayers: rbg ? [rbg.layer] : [16, 18, 2], strictLayerPenalty: rbg ? 1.0 : 0.0, ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
            });
            if (!resR) { ripOk = false; break; }
            addNL.push(...sanitize45Segments(resR.segments, rr));
            addNV.push(...resR.vias);
          }
          if (!ripOk) continue;
          lines = [...baseL, ...prN.segs, ...addNL];
          vias = [...baseV.filter(v => v.net !== net), ...prN.vias, ...addNV];
          console.log(`[polish Step 2B Rip-Up Trombone] ${bg.shortName} ${net} via (${wx},${wy}): ${r2(curL2)} -> ${r2(newL)} mil (re-routed ${closeN.join(',')})`);
          if (maxLen - netLen(net) > 4.0) {
            const tR2 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
            tR2.via2TrackMin = 4.24; tR2.hole2TrackMin = 7.08;
            tR2.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
            const tuned2 = tuneNetLength45(tR2, net, lines.filter(l => l.net === net), bg.layer, maxLen - netLen(net), 3.0);
            lines = [...lines.filter(l => l.net !== net), ...tuned2];
            console.log(`[polish Step 2B Post-Serpentine] ${bg.shortName} ${net} -> ${r2(netLen(net))} mil`);
          }
          break;
        }
      }
    }
  }

  // 3. Final strict cleanup: fixAcuteJunctions + miterRightAngles45 (0 right angles!) + safe stub prune!
  const chkR = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.30 });
  chkR.via2TrackMin = 4.30;
  chkR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
  const finalLinesAcc = [];
  const finalViasAcc = [];
  for (const net of ddrNets) {
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const nVias = vias.filter(v => v.net === net);
    const seenSeg = new Set();
    const dedupL = lines.filter(l => l.net === net).filter(s => {
      const k1 = `${s.layer}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`;
      const k2 = `${s.layer}|${s.ex}|${s.ey}|${s.sx}|${s.sy}`;
      if (seenSeg.has(k1) || seenSeg.has(k2)) return false;
      seenSeg.add(k1); return true;
    });
    const nSegs = widenMicroBevels45(miterRightAngles45(fixAcuteJunctions(dedupL, chkR), chkR), chkR);
    const pr = pruneDanglingStubsForNet(nSegs, nVias, netPads);
    const preL = nSegs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const postL = pr.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (preL - postL > 20 || pr.vias.length < 2) {
      finalLinesAcc.push(...nSegs);
      finalViasAcc.push(...nVias);
    } else {
      finalLinesAcc.push(...pr.segs);
      finalViasAcc.push(...pr.vias);
    }
  }

  const finalLines = finalLinesAcc
    .map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) }))
    .filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);

  const finalVias = finalViasAcc.map(v => ({
    net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia)
  }));

  // 3B. Auto-bridge any tiny <0.9 mil open endpoint pair on same net & layer (e.g. after 0.2-mil short-segment filter)
  {
    const byNL = new Map();
    for (const l of finalLines) {
      const k = `${l.net}|${l.layer}`;
      if (!byNL.has(k)) byNL.set(k, []);
      byNL.get(k).push(l);
    }
    let bridged = 0;
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|');
      const lyr = Number(lyrStr);
      if (lyr === 1) continue;
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const netVias = finalVias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = netPads.some(p => (p.layer === lyr || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw, p.hh) + 0.6);
          const onV = netVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 1.2;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.20 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          const bSegs = sanitize45Segments([{ net, layer: lyr, sx: openPts[i].x, sy: openPts[i].y, ex: openPts[bestJ].x, ey: openPts[bestJ].y, w: openPts[i].w }]);
          finalLines.push(...bSegs);
          bridged += bSegs.length;
        }
      }
    }
    if (bridged > 0) {
      console.log(`[polish Step 3B] Auto-bridged ${bridged} tiny endpoint gaps`);
      const mChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
      mChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias: finalVias });
      const miteredAll = miterRightAngles45(fixAcuteJunctions(finalLines, mChk), mChk);
      finalLines.length = 0; finalLines.push(...miteredAll);
    }
  }

  // 3C. Direct micro-nudge for any remaining single foreign via-clearance clip (e.g. DDR_A10 via at 1362,1392 vs DDR_DQS3N)
  {
    const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    for (const v of finalVias) {
      const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
      const isFanout = (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      if (isFanout || diffSet.has(v.net)) continue;
      const clipSeg = finalLines.find(l => l.layer !== 1 && l.net !== v.net &&
        (Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey)) - l.w / 2 - v.dia / 2) < 4.24);
      if (!clipSeg) continue;
      // Try nudging this single via by ±1.5..3.0 mil along 8 directions and re-snapping its incident segments!
      const chkN = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
      chkN.via2TrackMin = 4.26; chkN.hole2TrackMin = 7.08;
      chkN.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines.filter(l => l.net !== v.net), vias: finalVias.filter(o => o !== v) });
      const nid = chkN.getNetId(v.net);
      const ox = v.x, oy = v.y;
      let moved = false;
      for (const dist of [1.0, 1.2, 1.5, 2.0, 2.5, 3.0]) {
        for (const [dx, dy] of [[1, -1], [-1, 1], [1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = r2(ox + dx * dist), ny = r2(oy + dy * dist);
          if (!chkN.isContinuousViaSafe(nid, nx, ny, v.hole, v.dia)) continue;
          // Connect old via center (ox, oy) to new via center (nx, ny) on each layer touching this via!
          const touchedLyrs = new Set();
          for (const l of finalLines) {
            if (l.net === v.net && l.layer !== 1 && Math.sqrt(PcbRouter.ptSegDistSq(ox, oy, l.sx, l.sy, l.ex, l.ey)) <= v.dia / 2 + 0.5) {
              touchedLyrs.add(l.layer);
            }
          }
          let segsOk = true;
          const addB = [];
          for (const lyr of touchedLyrs) {
            const bs = sanitize45Segments([{ net: v.net, layer: lyr, sx: ox, sy: oy, ex: nx, ey: ny, w: SIG_WIDTH }], chkN);
            for (const b of bs) if (!chkN.isContinuousSegSafe(nid, lyr, b.sx, b.sy, b.ex, b.ey, b.w)) { segsOk = false; break; }
            addB.push(...bs);
          }
          if (!segsOk) continue;
          v.x = nx; v.y = ny;
          finalLines.push(...addB);
          // Immediately deduplicate & miter any 90°/0° overlap created on v.net by the micro-nudge!
          const netRest = finalLines.filter(l => l.net !== v.net);
          let netFix = finalLines.filter(l => l.net === v.net);
          const seenS = new Set();
          netFix = netFix.filter(s => {
            const k1 = `${s.layer}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`;
            const k2 = `${s.layer}|${s.ex}|${s.ey}|${s.sx}|${s.sy}`;
            if (seenS.has(k1) || seenS.has(k2)) return false;
            seenS.add(k1); return true;
          });
          netFix = miterRightAngles45(fixAcuteJunctions(netFix, chkN), chkN);
          finalLines.length = 0; finalLines.push(...netRest, ...netFix);
          moved = true;
          console.log(`[polish Step 3C] Nudged ${v.net} via (${ox},${oy}) -> (${nx},${ny}) cleanly (0 trackToVia!)`);
          break;
        }
        if (moved) break;
      }
    }
  }

  // Post-miter final via-clearance check: if any foreign via is < 4.24 mil from a track (e.g. DDR_A10 vs DDR_DQS3N), re-route that non-diff net cleanly!
  {
    const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
    const badNets = new Set();
    for (const l of finalLines) {
      if (l.layer === 1) continue;
      for (const v of finalVias) {
        if (v.net === l.net) continue;
        const d = Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey));
        if (d - l.w / 2 - v.dia / 2 < 4.24 || d - l.w / 2 - v.hole / 2 < 7.05) {
          const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
          const isFanout = (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
          if (!isFanout && !diffSet.has(v.net)) badNets.add(v.net);
        }
      }
    }
    for (const net of badNets) {
      const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
      const keepL = finalLines.filter(l => l.net !== net || l.layer === 1);
      const keepV = finalVias.filter(v => v.net !== net || Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5 || Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      const bg = BYTE_GROUPS.find(g => g.nets.includes(net));
      const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
      let rr = null, usedFixR = null;
      for (const v2t of [4.45, 4.34, 4.26]) {
        const fixR = createRouter(snapshot.board, allowed, { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.28 });
        fixR.via2TrackMin = v2t;
        fixR.hole2TrackMin = Math.max(7.08, v2t + 2.85);
        fixR.loadBoardState({ pads: snapshot.pads, holes: [], lines: keepL, vias: keepV });
        rr = fixR.routeOneConnection(net, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
          trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18, 2], strictLayerPenalty: bg ? 1.0 : 0.0,
          ddrBounds: { minX: 880, maxX: 2360, minY: 480, maxY: 2140 }
        });
        if (rr) { usedFixR = fixR; break; }
      }
      if (rr) {
        const cleanSegs = miterRightAngles45(sanitize45Segments(rr.segments, usedFixR), usedFixR)
          .map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) }))
          .filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
        finalLines.length = 0; finalLines.push(...keepL, ...cleanSegs);
        finalVias.length = 0; finalVias.push(...keepV, ...rr.vias.map(v => ({ net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia) })));
        console.log(`  [Post-Miter Via-Clearance Repair] Fixed ${net} cleanly (via2TrackMin=${usedFixR.via2TrackMin})!`);
      }
    }
  }

  // Also top up DDR_DQ18 if < 1356 mil so Byte2 hits <= 25 mil PASS!
  for (const [lyr18, b18, clr18] of [[16, 2.0, 4.26], [16, 1.5, 4.26], [2, 2.0, 4.26]]) {
    const dq18L = finalLines.filter(l => l.net === 'DDR_DQ18').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (dq18L < 1358) {
      const tR18 = createRouter(snapshot.board, [lyr18], { step: 2, trackWidth: SIG_WIDTH, minClearance: clr18 });
      tR18.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
      const tuned18 = tuneNetLength45(tR18, 'DDR_DQ18', finalLines.filter(l => l.net === 'DDR_DQ18'), lyr18, 1378 - dq18L, b18);
      finalLines = [...finalLines.filter(l => l.net !== 'DDR_DQ18'), ...tuned18];
      console.log(`  [finish-r5 Post-Bevel] Topped up DDR_DQ18 (L${lyr18}, b=${b18}) ${r2(dq18L)} -> ${r2(tuned18.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0))} mil`);
    }
  }
  const audit = runOfflineAudit(snapshot, finalLines, finalVias, ddrNets, fanoutLineKeySet);
  const lengthReport = computeLengthReport(finalLines, finalVias, ddrNets);
  console.log('=== POLISHED OFFLINE AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    ok: audit.ok,
    totalErrors: audit.totalErrors,
    errorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])),
    lines: finalLines.length,
    vias: finalVias.length,
    layerCounts: lengthReport.layerCounts,
    elapsedSec: r2((Date.now() - t0) / 1000)
  }, null, 2));
  if (!audit.ok) {
    for (const [k, arr] of Object.entries(audit.errors)) {
      if (arr.length > 0) console.log(`  [ERROR ${k}] (${arr.length}):`, JSON.stringify(arr.slice(0, 8)));
    }
  }
  console.log('\n=== DIFF PAIRS REPORT ===');
  for (const dp of lengthReport.diffPairs) {
    console.log(`  ${dp.name.padEnd(10)} L${dp.layer}  Lp=${String(dp.lpMil).padStart(7)}  Ln=${String(dp.lnMil).padStart(7)}  skew=${String(dp.skewMil).padStart(5)} mil  cpl<=12=${dp.coupledPct}% (avg=${dp.avgSepMil}, max=${dp.maxSepMil})  vias=${dp.viasP}/${dp.viasN}`);
  }
  console.log('\n=== BYTE LANES REPORT ===');
  for (const bl of lengthReport.byteLanes) {
    console.log(`  ${bl.shortName.padEnd(6)} (${bl.name}) L${bl.layer} sameLayer=${bl.allSameLayer} (${bl.primaryLayerPct}%) maxVias=${bl.maxViasPerNet}  min=${bl.minMil}  max=${bl.maxMil}  dqs=${bl.dqsAvgMil}  spread=${bl.spreadMil} mil  pass25=${bl.pass25Mil}`);
  }

  const outPatch = {
    generatedAt: new Date().toISOString(),
    sourceSnapshot: SNAPSHOT_PATH,
    summary: {
      ddrNetCount: ddrNets.length,
      lineCount: finalLines.length,
      viaCount: finalVias.length,
      offlineAuditOk: audit.ok,
      offlineErrorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length]))
    },
    lengthReport,
    lines: finalLines,
    vias: finalVias
  };
  fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify(outPatch, null, 2));
  console.log(`\n[ddr-exp-router --polish] Wrote ${PATCH_OUT_PATH}`);
  if (!audit.ok) process.exitCode = 1;
}

async function runRound5() {
  const t0 = Date.now();
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const ddrNets = snapshot.ddrSignalNets;
  const { fanoutLines, viaByCompNet } = buildUniformBgaFanout(snapshot, ddrNets);
  const fanoutLineKeySet = new Set(fanoutLines.flatMap(l => [`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`, `${l.net}|${l.ex}|${l.ey}|${l.sx}|${l.sy}`]));
  const allByteSet = new Set(BYTE_GROUPS.flatMap(b => b.nets));
  const addrNets = ddrNets.filter(n => !allByteSet.has(n) && n !== 'DDR_CLKP' && n !== 'DDR_CLKN');
  const addrSet = new Set(addrNets);
  const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));

  const PRE_TUNE_PATH = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/pre-tune.json';
  const POST_2D_R5_PATH = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/post-2d-r5.json';
  const isFanoutVia = v => {
    const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
    return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
  };
  const netLen = (arr, n) => arr.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  const countStrictStubs = (netSegs, netVias, netPads) => {
    let cnt = 0;
    for (let i = 0; i < netSegs.length; i++) {
      const s = netSegs[i];
      for (const [ex, ey] of [[s.sx, s.sy], [s.ex, s.ey]]) {
        const onPad = netPads.some(p => (p.layer === s.layer || p.isTH) && Math.hypot(ex - p.x, ey - p.y) <= Math.max(p.pw || 10, p.ph || 10) / 2 + 0.6);
        const onVia = netVias.some(v => Math.hypot(ex - v.x, ey - v.y) <= v.dia / 2 + 0.5);
        const onOther = netSegs.some((o, j) => j !== i && o.layer === s.layer && Math.sqrt(PcbRouter.ptSegDistSq(ex, ey, o.sx, o.sy, o.ex, o.ey)) <= 0.25);
        if (!onPad && !onVia && !onOther) cnt++;
      }
    }
    return cnt;
  };

  let lines = [], vias = [];
  const from2D = process.argv.includes('--round5-addr') && fs.existsSync(POST_2D_R5_PATH);
  const upgradeDqsInPlace = (dpName, newCenterline) => {
    const dpBase = DIFF_PAIRS.find(d => d.name === dpName);
    const dpNew = { ...dpBase, centerline: newCenterline };
    const otherNonDp = lines.filter(l => l.net !== dpNew.p && l.net !== dpNew.n);
    const keepL1Dp = fanoutLines.filter(l => l.net === dpNew.p || l.net === dpNew.n);
    const pS = viaByCompNet.U1.get(dpNew.p), pE = viaByCompNet.U19.get(dpNew.p);
    const nS = viaByCompNet.U1.get(dpNew.n), nE = viaByCompNet.U19.get(dpNew.n);
    const hardLines = [...otherNonDp.filter(l => l.layer !== dpNew.layer || diffSet.has(l.net)), ...keepL1Dp];
    const hardVias = vias.filter(v => isFanoutVia(v) || diffSet.has(v.net));
    const res = routeCompactTightDiffPair(snapshot, hardLines, hardVias, dpNew, pS, pE, nS, nE, { minX: 960, maxX: 2280, minY: 560, maxY: 2080 });
    if (!res.ok) { console.log(`  [R5-DQS] ${dpName} failed: ${res.reason}`); return false; }
    const newSegs = res.segments;
    const hitNets = new Set();
    for (const l of otherNonDp) {
      if (l.layer !== dpNew.layer || diffSet.has(l.net)) continue;
      const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.32) ** 2;
      for (const d of newSegs) if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(l.net); break; }
    }
    for (const v of vias) {
      if (isFanoutVia(v) || diffSet.has(v.net)) continue;
      const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.65) ** 2;
      for (const d of newSegs) if (PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(v.net); break; }
    }
    const keepL = otherNonDp.filter(l => !hitNets.has(l.net) || l.layer === 1);
    const keepV = vias.filter(v => !hitNets.has(v.net) || isFanoutVia(v));
    const baseL = [...keepL, ...keepL1Dp, ...newSegs];
    let hitOrder = [...hitNets], addL = [], addV = [], okAll = false;
    for (let att = 1; att <= 3; att++) {
      addL = []; addV = []; let failedN = null;
      for (const hn of hitOrder) {
        const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
        const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
        let pr = null, usedR = null;
        for (const stp of [1.5, 1.0]) {
          const rr = createRouter(snapshot.board, [bg.layer, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
          rr.via2TrackMin = 4.25; rr.hole2TrackMin = 7.08;
          rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...addL], vias: [...keepV, ...addV] });
          pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
            trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 0.6, ddrBounds: { minX: 940, maxX: 2280, minY: 560, maxY: 2020 }
          });
          if (pr) { usedR = rr; break; }
        }
        if (!pr) { failedN = hn; break; }
        addL.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
        addV.push(...pr.vias);
      }
      if (!failedN) { okAll = true; break; }
      hitOrder = [failedN, ...hitOrder.filter(x => x !== failedN)];
    }
    if (!okAll) { console.log(`  [R5-DQS] ${dpName} re-route failed on ${hitOrder[0]}`); return false; }
    lines = [...baseL, ...addL]; vias = [...keepV, ...addV];
    console.log(`  [R5-DQS] Upgraded ${dpName} -> Lp=${r2(netLen(lines, dpNew.p))}, Ln=${r2(netLen(lines, dpNew.n))} mil (re-routed ${hitNets.size} nets)`);
    return true;
  };

  if (from2D) {
    const ck = JSON.parse(fs.readFileSync(POST_2D_R5_PATH, 'utf8'));
    lines = ck.lines; vias = ck.vias;
    console.log(`[Round5 --round5-addr] Loaded post-2D equalized Byte lanes (${lines.length} lines, ${vias.length} vias)`);

    // Finish the 3 remaining Byte nets before AddrCtrl: DDR_DQS2 (764->986), DDR_DM1 (931->950), DDR_DM0 (1530->1931)!
    if ((netLen(lines, 'DDR_DQS2P') + netLen(lines, 'DDR_DQS2N')) / 2 < 960) {
      // Single compact West wave (X=1736..1848, Y=1310..1358) -> +222 mil -> ~986 mil!
      if (upgradeDqsInPlace('DDR_DQS2', [
        [1848, 1392], [1848, 1370], [1836, 1358], [1748, 1358], [1736, 1346], [1736, 1322], [1748, 1310], [1836, 1310],
        [1848, 1298], [1848, 915]
      ])) {
        // Re-equalize any Byte2 net that was re-routed during DQS2 upgrade
        const bg2 = BYTE_GROUPS[2];
        const dqs2Tgt = Math.max(...bg2.nets.map(n => netLen(lines, n)));
        for (const n of bg2.nets) {
          if (n === bg2.dqs.p || n === bg2.dqs.n) continue;
          const def = dqs2Tgt - netLen(lines, n);
          if (def > 12) {
            const tR = createRouter(snapshot.board, [16], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
            tR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
            lines = [...lines.filter(l => l.net !== n), ...tuneNetLength45(tR, n, lines.filter(l => l.net === n), 16, def, 3.0)];
          }
        }
      }
    }
    // Finish DDR_DM1 (+19 mil) and DDR_DM0 (+401 mil)
    for (const [net, bg] of [['DDR_DM1', BYTE_GROUPS[1]], ['DDR_DM0', BYTE_GROUPS[0]]]) {
      const tgt = Math.max(...bg.nets.map(n => netLen(lines, n)));
      let curL = netLen(lines, net);
      if (tgt - curL > 16) {
        const tR = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
        tR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
        lines = [...lines.filter(l => l.net !== net), ...tuneNetLength45(tR, net, lines.filter(l => l.net === net), bg.layer, tgt - curL, 3.0)];
        curL = netLen(lines, net);
      }
      if (tgt - curL > 18) {
        const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
        const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
        const keepL1 = fanoutLines.filter(l => l.net === net).map(l => ({ ...l }));
        const otherL = lines.filter(l => l.net !== net);
        const keepV = vias.filter(v => v.net !== net || isFanoutVia(v));
        const pts = bg.layer === 16
          ? [[2100, 1260], [2120, 1140], [2120, 1380], [2060, 1020], [1600, 640], [1800, 640], [2160, 1260], [1560, 1860]]
          : [[1160, 1260], [1200, 1180], [1200, 1340], [1340, 1180]];
        for (const [wx, wy] of pts) {
          const keepV1 = keepV.map(v => (v.net === net && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5) ? { ...v, net: '__TROMBONE_WALL__' } : v);
          const tr1 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.28 });
          tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1], vias: keepV1 });
          if (!tr1.isContinuousSegSafe(tr1.getNetId(net), bg.layer, wx, wy, wx + 1.0, wy, SIG_WIDTH)) continue;
          tr1.addLineObstacle({ net, layer: bg.layer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
          const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 900000, {
            trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.0, ddrBounds: { minX: 940, maxX: 2280, minY: 560, maxY: 2020 }
          });
          if (!r1 || r1.vias.length > 6 || r1.segments.length === 0) continue;
          const r1Segs = miterRightAngles45(sanitize45Segments(r1.segments, tr1), tr1).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
          let meetX = wx, meetY = wy, bestD = Infinity;
          for (const s of r1Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - wx, py - wy); if (d < bestD) { bestD = d; meetX = px; meetY = py; } }
          if (bestD > 3.0) continue;
          const r1Wall = r1Segs.filter(s => Math.hypot((s.sx + s.ex) / 2 - meetX, (s.sy + s.ey) / 2 - meetY) > 14 && Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14).map(s => ({ ...s, net: '__TROMBONE_WALL__' }));
          const tr2 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.28 });
          tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1, ...r1Wall], vias: [...keepV, ...r1.vias.map(v => ({ ...v, net: '__TROMBONE_WALL__' }))] });
          tr2.addLineObstacle({ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2(meetX + 0.5), ey: meetY, w: SIG_WIDTH });
          const r2res = tr2.routeOneConnection(net, meetX, meetY, u19v.x, u19v.y, 900000, {
            trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.0, ddrBounds: { minX: 940, maxX: 2280, minY: 560, maxY: 2020 }
          });
          if (!r2res || r2res.segments.length === 0) continue;
          const r2Segs = miterRightAngles45(sanitize45Segments(r2res.segments, tr2), tr2).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
          let r2S = null, r2D = Infinity;
          for (const s of r2Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - meetX, py - meetY); if (d < r2D) { r2D = d; r2S = { x: px, y: py }; } }
          const brS = (r2S && r2D > 0.15 && r2D <= 3.0) ? sanitize45Segments([{ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2S.x, ey: r2S.y, w: SIG_WIDTH }], tr2) : [];
          const prN = pruneDanglingStubsForNet([...keepL1, ...r1Segs, ...brS, ...r2Segs], [u1v, u19v, ...r1.vias, ...r2res.vias], netPads);
          if (countStrictStubs(prN.segs, prN.vias, netPads) > 0) continue;
          const newL = prN.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          if (newL > curL + 15 && newL <= tgt + 14) {
            lines = [...otherL, ...prN.segs];
            vias = [...keepV.filter(v => v.net !== net), ...prN.vias];
            if (tgt - newL > 4.0) {
              const tR2 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
              tR2.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
              lines = [...lines.filter(l => l.net !== net), ...tuneNetLength45(tR2, net, lines.filter(l => l.net === net), bg.layer, tgt - newL, 3.0)];
            }
            console.log(`  [R5-Finish] ${net}: ${r2(curL)} -> ${r2(netLen(lines, net))} mil (target ${r2(tgt)})`);
            break;
          }
        }
      }
    }
    for (const bg of BYTE_GROUPS) {
      const fL = bg.nets.map(n => netLen(lines, n));
      console.log(`  [R5 Pre-Addr ${bg.shortName}] min=${r2(Math.min(...fL))}, max=${r2(Math.max(...fL))}, spread=${r2(Math.max(...fL) - Math.min(...fL))} mil`);
    }
    fs.writeFileSync(POST_2D_R5_PATH, JSON.stringify({ lines, vias }));
  } else {
    // R5-1: Load pre-tune.json and strip AddrCtrl (leaving 46 Byte+Diff nets cleanly on L16/L18 with ZERO AddrCtrl blockers!)
    const ck = JSON.parse(fs.readFileSync(PRE_TUNE_PATH, 'utf8'));
    lines = ck.lines.filter(l => !addrSet.has(l.net) || l.layer === 1);
    vias = ck.vias.filter(v => !addrSet.has(v.net) || isFanoutVia(v));
    console.log(`[Round5 Step 1] Loaded 46 Data/CLK nets (stripped AddrCtrl): ${lines.length} lines, ${vias.length} vias`);

    // Pre-miter all 46 nets while L16/L18 are wide open so corners get crisp 3.5-6.0 mil 135° bevels!
    {
      const preM = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.30 });
      preM.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
      lines = miterRightAngles45(fixAcuteJunctions(sanitize45Segments(lines, preM), preM), preM);
    }

    // R5-2: Upgrade DDR_DQS1 (~750 mil), DDR_DQS2 (~1115 mil), DDR_DQS0 (~1915 mil) cleanly with ZERO AddrCtrl blockers!
    const upgradeDqs = (dpName, newCenterline) => {
      const dpBase = DIFF_PAIRS.find(d => d.name === dpName);
      const dpNew = { ...dpBase, centerline: newCenterline };
      const otherNonDp = lines.filter(l => l.net !== dpNew.p && l.net !== dpNew.n);
      const keepL1Dp = fanoutLines.filter(l => l.net === dpNew.p || l.net === dpNew.n);
      const pS = viaByCompNet.U1.get(dpNew.p), pE = viaByCompNet.U19.get(dpNew.p);
      const nS = viaByCompNet.U1.get(dpNew.n), nE = viaByCompNet.U19.get(dpNew.n);
      const hardLines = [...otherNonDp.filter(l => l.layer !== dpNew.layer || diffSet.has(l.net)), ...keepL1Dp];
      const hardVias = vias.filter(v => isFanoutVia(v) || diffSet.has(v.net));
      const res = routeCompactTightDiffPair(snapshot, hardLines, hardVias, dpNew, pS, pE, nS, nE, { minX: 960, maxX: 2280, minY: 560, maxY: 2080 });
      if (!res.ok) { console.log(`  [R5-DQS] ${dpName} failed: ${res.reason}`); return false; }
      const newSegs = res.segments;
      const hitNets = new Set();
      for (const l of otherNonDp) {
        if (l.layer !== dpNew.layer || diffSet.has(l.net)) continue;
        const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.32) ** 2;
        for (const d of newSegs) if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(l.net); break; }
      }
      for (const v of vias) {
        if (isFanoutVia(v) || diffSet.has(v.net)) continue;
        const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.65) ** 2;
        for (const d of newSegs) if (PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq) { hitNets.add(v.net); break; }
      }
      const keepL = otherNonDp.filter(l => !hitNets.has(l.net) || l.layer === 1);
      const keepV = vias.filter(v => !hitNets.has(v.net) || isFanoutVia(v));
      const baseL = [...keepL, ...keepL1Dp, ...newSegs];
      let hitOrder = [...hitNets], addL = [], addV = [], okAll = false;
      for (let att = 1; att <= 3; att++) {
        addL = []; addV = []; let failedN = null;
        for (const hn of hitOrder) {
          const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
          const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
          let pr = null, usedR = null;
          for (const stp of [1.5, 1.0]) {
            const rr = createRouter(snapshot.board, [bg.layer, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.30 });
            rr.via2TrackMin = 4.26; rr.hole2TrackMin = 7.08;
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...baseL, ...addL], vias: [...keepV, ...addV] });
            pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
              trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.0, ddrBounds: { minX: 960, maxX: 2240, minY: 600, maxY: 1980 }
            });
            if (pr) { usedR = rr; break; }
          }
          if (!pr) { failedN = hn; break; }
          addL.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
          addV.push(...pr.vias);
        }
        if (!failedN) { okAll = true; break; }
        hitOrder = [failedN, ...hitOrder.filter(x => x !== failedN)];
      }
      if (!okAll) { console.log(`  [R5-DQS] ${dpName} re-route failed on ${hitOrder[0]}`); return false; }
      lines = [...baseL, ...addL]; vias = [...keepV, ...addV];
      console.log(`  [R5-DQS] Upgraded ${dpName} -> Lp=${r2(netLen(lines, dpNew.p))}, Ln=${r2(netLen(lines, dpNew.n))} mil (re-routed ${hitNets.size} nets)`);
      return true;
    };

    // Upgrade DQS1 (~943 mil), DQS2 (~961 mil single West wave), DQS0 (~1931 mil)
    upgradeDqs('DDR_DQS1', [
      [1556, 1390], [1534, 1368], [1344, 1368], [1332, 1356], [1332, 1332], [1344, 1320],
      [1472, 1320], [1484, 1308], [1484, 1284], [1472, 1272], [1344, 1272], [1332, 1260],
      [1332, 1228], [1344, 1216], [1390, 1216], [1402, 1204], [1402, 1184]
    ]);
    upgradeDqs('DDR_DQS2', [
      [1848, 1392], [1848, 1370], [1836, 1358], [1748, 1358], [1736, 1346], [1736, 1322], [1748, 1310], [1836, 1310],
      [1848, 1298], [1848, 915]
    ]);
    upgradeDqs('DDR_DQS0', [
      [1792, 1475], [1858, 1475], [1878, 1455], [1878, 862], [1858, 842],
      [1812, 842], [1800, 830], [1800, 742], [1788, 730], [1756, 730], [1744, 742], [1744, 830], [1732, 842],
      [1672, 842], [1660, 830], [1660, 742], [1648, 730], [1616, 730], [1604, 742], [1604, 830], [1592, 842],
      [1532, 842], [1520, 830], [1520, 792], [1508, 780], [1476, 780], [1464, 792], [1464, 830], [1452, 842],
      [1425, 842], [1402, 865]
    ]);

    // R5-3: Equalize ALL 4 Byte Lanes (Byte1, Byte3, Byte2, Byte0) to <= 25 mil while L16/L18 are wide open!
    for (const bg of [BYTE_GROUPS[1], BYTE_GROUPS[3], BYTE_GROUPS[2], BYTE_GROUPS[0]]) {
      const dqsSet = new Set([bg.dqs.p, bg.dqs.n]);
      for (let round = 0; round < 3; round++) {
        const dqsAvg = (netLen(lines, bg.dqs.p) + netLen(lines, bg.dqs.n)) / 2;
        const maxLen = Math.max(dqsAvg, ...bg.nets.map(n => netLen(lines, n)));
        const shortNets = bg.nets.filter(n => !dqsSet.has(n) && maxLen - netLen(lines, n) > 10)
          .sort((a, b) => (maxLen - netLen(lines, b)) - (maxLen - netLen(lines, a)));
        if (shortNets.length === 0) break;

        for (const net of shortNets) {
          // Pure in-place 45° serpentine first
          const tR0 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.32 });
          tR0.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
          const tuned0 = tuneNetLength45(tR0, net, lines.filter(l => l.net === net), bg.layer, maxLen - netLen(lines, net), 4.0);
          lines = [...lines.filter(l => l.net !== net), ...tuned0];

          const curL = netLen(lines, net);
          if (maxLen - curL <= 16) continue;

          // Compact wall-protected zero-stub trombone inside [960..2240, 580..1980]
          const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
          const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
          const keepL1 = fanoutLines.filter(l => l.net === net).map(l => ({ ...l }));
          const otherL = lines.filter(l => l.net !== net);
          const keepV = vias.filter(v => v.net !== net || isFanoutVia(v));
          const midX = (u1v.x + u19v.x) / 2, midY = (u1v.y + u19v.y) / 2;
          const prefDir = bg.layer === 16 ? 1 : -1;
          const manh = Math.abs(u19v.x - u1v.x) + Math.abs(u19v.y - u1v.y);
          const push = Math.max(50, Math.min(480, (maxLen - manh) * 0.44));
          const candPts = [];
          for (const dir of [prefDir, -prefDir]) {
            for (const yOff of [0, 90, -90, 180, -180, 280, -280]) {
              for (const mult of [0.92, 0.72, 1.15, 0.50]) {
                candPts.push([r2(Math.max(980, Math.min(2220, midX + dir * push * mult))), r2(Math.max(600, Math.min(1980, midY + yOff)))]);
              }
            }
          }
          for (const wx of [1240, 1300, 1360, 1440, 1920, 1980, 2040, 1140, 2100]) {
            for (const wy of [1180, 1260, 1340, 1080, 1440, 1800, 700]) candPts.push([wx, wy]);
          }
          for (const [wx, wy] of candPts) {
            const keepV1 = keepV.map(v => (v.net === net && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5) ? { ...v, net: '__TROMBONE_WALL__' } : v);
            const tr1 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.30 });
            tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1], vias: keepV1 });
            if (!tr1.isContinuousSegSafe(tr1.getNetId(net), bg.layer, wx, wy, wx + 1.0, wy, SIG_WIDTH)) continue;
            tr1.addLineObstacle({ net, layer: bg.layer, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
            const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 700000, {
              trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.4, ddrBounds: { minX: 960, maxX: 2240, minY: 580, maxY: 2000 }
            });
            if (!r1 || r1.vias.length > 6 || r1.segments.length === 0) continue;
            const r1Segs = miterRightAngles45(sanitize45Segments(r1.segments, tr1), tr1)
              .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
            let meetX = wx, meetY = wy, bestD = Infinity;
            for (const s of r1Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - wx, py - wy); if (d < bestD) { bestD = d; meetX = px; meetY = py; } }
            if (bestD > 3.0) continue;
            const r1Wall = r1Segs.filter(s => Math.hypot((s.sx + s.ex) / 2 - meetX, (s.sy + s.ey) / 2 - meetY) > 14 && Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14).map(s => ({ ...s, net: '__TROMBONE_WALL__' }));
            const tr2 = createRouter(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 4.30 });
            tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1, ...r1Wall], vias: [...keepV, ...r1.vias.map(v => ({ ...v, net: '__TROMBONE_WALL__' }))] });
            tr2.addLineObstacle({ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2(meetX + 0.5), ey: meetY, w: SIG_WIDTH });
            const r2res = tr2.routeOneConnection(net, meetX, meetY, u19v.x, u19v.y, 700000, {
              trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 1.4, ddrBounds: { minX: 960, maxX: 2240, minY: 580, maxY: 2000 }
            });
            if (!r2res || (r1.vias.length + r2res.vias.length) > 8 || r2res.segments.length === 0) continue;
            const r2Segs = miterRightAngles45(sanitize45Segments(r2res.segments, tr2), tr2)
              .map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg.layer } : s);
            let r2S = null, r2D = Infinity;
            for (const s of r2Segs) if (s.layer === bg.layer) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - meetX, py - meetY); if (d < r2D) { r2D = d; r2S = { x: px, y: py }; } }
            const brS = (r2S && r2D > 0.15 && r2D <= 3.0) ? sanitize45Segments([{ net, layer: bg.layer, sx: meetX, sy: meetY, ex: r2S.x, ey: r2S.y, w: SIG_WIDTH }], tr2) : [];
            const prN = pruneDanglingStubsForNet([...keepL1, ...r1Segs, ...brS, ...r2Segs], [u1v, u19v, ...r1.vias, ...r2res.vias], netPads);
            if (countStrictStubs(prN.segs, prN.vias, netPads) > 0) continue;
            const newL = prN.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            if (newL > curL + 15 && newL <= maxLen + 14) {
              lines = [...otherL, ...prN.segs];
              vias = [...keepV.filter(v => v.net !== net), ...prN.vias];
              if (maxLen - newL > 4.0) {
                const tR2 = createRouter(snapshot.board, [bg.layer], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.32 });
                tR2.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
                const tuned2 = tuneNetLength45(tR2, net, lines.filter(l => l.net === net), bg.layer, maxLen - newL, 3.0);
                lines = [...lines.filter(l => l.net !== net), ...tuned2];
              }
              break;
            }
          }
        }
      }
      const fLens = bg.nets.map(n => netLen(lines, n));
      console.log(`  [R5-Byte ${bg.shortName} L${bg.layer}] min=${r2(Math.min(...fLens))}, max=${r2(Math.max(...fLens))}, spread=${r2(Math.max(...fLens) - Math.min(...fLens))} mil`);
    }
    fs.mkdirSync(path.dirname(POST_2D_R5_PATH), { recursive: true });
    fs.writeFileSync(POST_2D_R5_PATH, JSON.stringify({ lines, vias }));
    console.log(`[Round5 Checkpoint] Saved post-2D equalized state (${lines.length} lines, ${vias.length} vias) to ${POST_2D_R5_PATH}`);
  }

  // R5-4: Route all 25 AddrCtrl nets on [16, 18, 2] around the already-equalized Byte lanes (mitered immediately!)
  console.log('\n[Round5 Step 4 - AddrCtrl] Routing 25 Address/Control nets on [16, 18, 2]...');
  const bgaDepth = (u1v, u19v) => {
    const d1 = Math.min(Math.abs(u1v.x - 1431.3), Math.abs(u1v.x - 1764.0), Math.abs(u1v.y - 1411.3), Math.abs(u1v.y - 1692.8));
    const d19 = Math.min(Math.abs(u19v.x - 1337.7), Math.abs(u19v.x - 1823.9), Math.abs(u19v.y - 881.0), Math.abs(u19v.y - 1164.5));
    return d1 + d19;
  };
  const addrRats = addrNets
    .map(net => ({ net, start: viaByCompNet.U1.get(net), end: viaByCompNet.U19.get(net) }))
    .sort((a, b) => bgaDepth(b.start, b.end) - bgaDepth(a.start, a.end));
  const addrBounds = { minX: 900, maxX: 2340, minY: 520, maxY: 2080 };
  let addrRes = null, addrRouter = null;
  const priorityAddr = new Set();
  for (let attempt = 1; attempt <= 3; attempt++) {
    addrRouter = createRouter(snapshot.board, [16, 18, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: attempt === 1 ? 4.30 : 4.26 });
    addrRouter.via2TrackMin = attempt === 1 ? 4.26 : 4.24;
    addrRouter.hole2TrackMin = 7.08;
    addrRouter.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
    const preL = [], preV = [], restAddr = [];
    for (const r of addrRats) {
      if (priorityAddr.has(r.net)) {
        const pr = addrRouter.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 3800000, {
          trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: addrBounds
        });
        if (pr) { preL.push(...miterRightAngles45(sanitize45Segments(pr.segments, addrRouter), addrRouter)); preV.push(...pr.vias); continue; }
      }
      restAddr.push(r);
    }
    addrRes = addrRouter.routeRatlines(restAddr, {
      skipGnd: true, netWidthFn: () => SIG_WIDTH, netPrefLayersFn: () => [16, 18, 2], ddrBounds: addrBounds, maxExpansions: 3800000
    });
    addrRes.createdLines = [...preL, ...miterRightAngles45(sanitize45Segments(addrRes.createdLines, addrRouter), addrRouter)];
    addrRes.createdVias = [...preV, ...addrRes.createdVias];
    console.log(`  [R5 AddrCtrl att ${attempt}] routed=${addrRats.length - addrRes.failedCount}/${addrRats.length}, failed=${addrRes.failedCount}, extraVias=${addrRes.createdVias.length}`);
    if (addrRes.failedCount === 0) break;
    for (const f of addrRes.failed) priorityAddr.add(f.net);
  }
  if (addrRes.failedCount > 0) {
    let curAL = [...addrRes.createdLines], curAV = [...addrRes.createdVias];
    const byteLayerByNet = new Map();
    for (const bg of BYTE_GROUPS) for (const n of bg.nets) if (!diffSet.has(n)) byteLayerByNet.set(n, bg.layer);
    const stillF = [];
    for (const f of addrRes.failed) {
      const r = addrRats.find(x => x.net === f.net);
      let fixed = false;
      // Try 1.0-mil grid first, then balanced AddrCtrl+Byte rip-up (immediately re-tuning any ripped Byte net!)
      {
        const fineR = createRouter(snapshot.board, [16, 18, 2], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.25 });
        fineR.via2TrackMin = 4.23; fineR.hole2TrackMin = 7.08;
        fineR.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...lines, ...curAL], vias: [...vias, ...curAV] });
        const pr = fineR.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 4500000, {
          trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 860, maxX: 2380, minY: 480, maxY: 2140 }
        });
        if (pr) {
          curAL.push(...miterRightAngles45(sanitize45Segments(pr.segments, fineR), fineR));
          curAV.push(...pr.vias);
          fixed = true;
          console.log(`    [R5 AddrCtrl 1.0-mil rescue] ${f.net} SUCCEEDED`);
        }
      }
      if (!fixed) {
        const minDistPt = (arr, n, pt) => {
          let m = Infinity;
          for (const l of arr) if (l.net === n && l.layer !== 1) { const d = Math.sqrt(PcbRouter.ptSegDistSq(pt.x, pt.y, l.sx, l.sy, l.ex, l.ey)); if (d < m) m = d; }
          return m;
        };
        const pickBal = (keys, arr, k) => {
          const byS = [...keys].sort((a, b) => minDistPt(arr, a, r.start) - minDistPt(arr, b, r.start));
          const byE = [...keys].sort((a, b) => minDistPt(arr, a, r.end) - minDistPt(arr, b, r.end));
          const out = new Set(); let i = 0;
          while (out.size < k && (i < byS.length || i < byE.length)) {
            if (i < byE.length && out.size < k) out.add(byE[i]);
            if (i < byS.length && out.size < k) out.add(byS[i]);
            i++;
          }
          return out;
        };
        const allAddrKeys = [...new Set(curAL.map(l => l.net))];
        const allByteKeys = [...byteLayerByNet.keys()];
        for (const [bK, aK] of [[0, 4], [2, 3], [4, 4], [6, 5], [8, 6]]) {
          const ripB = pickBal(allByteKeys, lines, bK);
          const ripA = pickBal(allAddrKeys, curAL, aK);
          const keepBaseL = lines.filter(l => !ripB.has(l.net) || l.layer === 1);
          const keepBaseV = vias.filter(v => !ripB.has(v.net) || isFanoutVia(v));
          const keepAL = curAL.filter(l => !ripA.has(l.net));
          const keepAV = curAV.filter(v => !ripA.has(v.net));
          const ripR = createRouter(snapshot.board, [16, 18, 2], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 4.25 });
          ripR.via2TrackMin = 4.23; ripR.hole2TrackMin = 7.08;
          ripR.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAL], vias: [...keepBaseV, ...keepAV] });
          const prF = ripR.routeOneConnection(r.net, r.start.x, r.start.y, r.end.x, r.end.y, 4500000, {
            trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 860, maxX: 2380, minY: 480, maxY: 2140 }
          });
          if (!prF) continue;
          const newAL = [...miterRightAngles45(sanitize45Segments(prF.segments, ripR), ripR)];
          const newAV = [...prF.vias];
          const newBL = [], newBV = [];
          let okAll = true;
          for (const bn of ripB) {
            const bgLyr = byteLayerByNet.get(bn);
            const u1v = viaByCompNet.U1.get(bn), u19v = viaByCompNet.U19.get(bn);
            let pb = null, usedBr = null;
            for (const stp of [1.5, 1.0]) {
              const br = createRouter(snapshot.board, [bgLyr, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.25 });
              br.via2TrackMin = 4.23; br.hole2TrackMin = 7.08;
              br.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAL, ...newAL, ...newBL], vias: [...keepBaseV, ...keepAV, ...newAV, ...newBV] });
              pb = br.routeOneConnection(bn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
                trackWidth: SIG_WIDTH, preferredLayers: [bgLyr], strictLayerPenalty: 1.0, ddrBounds: { minX: 880, maxX: 2360, minY: 500, maxY: 2120 }
              });
              if (pb) { usedBr = br; break; }
            }
            if (!pb) { okAll = false; break; }
            newBL.push(...miterRightAngles45(sanitize45Segments(pb.segments, usedBr), usedBr));
            newBV.push(...pb.vias);
          }
          if (!okAll) continue;
          for (const an of ripA) {
            const arObj = addrRats.find(x => x.net === an);
            let pa = null, usedAr = null;
            for (const stp of [1.5, 1.0]) {
              const ar2 = createRouter(snapshot.board, [16, 18, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.25 });
              ar2.via2TrackMin = 4.23; ar2.hole2TrackMin = 7.08;
              ar2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepBaseL, ...keepAL, ...newAL, ...newBL], vias: [...keepBaseV, ...keepAV, ...newAV, ...newBV] });
              pa = ar2.routeOneConnection(an, arObj.start.x, arObj.start.y, arObj.end.x, arObj.end.y, 4000000, {
                trackWidth: SIG_WIDTH, preferredLayers: [16, 18, 2], strictLayerPenalty: 0.0, ddrBounds: { minX: 860, maxX: 2380, minY: 480, maxY: 2140 }
              });
              if (pa) { usedAr = ar2; break; }
            }
            if (!pa) { okAll = false; break; }
            newAL.push(...miterRightAngles45(sanitize45Segments(pa.segments, usedAr), usedAr));
            newAV.push(...pa.vias);
          }
          if (okAll) {
            lines = [...keepBaseL, ...newBL];
            vias = [...keepBaseV, ...newBV];
            curAL = [...keepAL, ...newAL];
            curAV = [...keepAV, ...newAV];
            fixed = true;
            console.log(`    [R5 AddrCtrl+Byte Rescue] ${f.net} SUCCEEDED (bK=${bK}, aK=${aK})`);
            break;
          }
        }
      }
      if (!fixed) stillF.push(f);
    }
    addrRes.createdLines = curAL; addrRes.createdVias = curAV;
    addrRes.failed = stillF; addrRes.failedCount = stillF.length;
  }
  if (addrRes.failedCount > 0) throw new Error(`Round5 AddrCtrl failed: ${addrRes.failed.map(f => f.net).join(', ')}`);
  lines.push(...addrRes.createdLines);
  vias.push(...addrRes.createdVias);

  // R5-5: Final strict zero-error cleanup (dedup, fixAcute, miterRightAngles45, 0.18-mil auto-bridge, micro-nudge via)
  const chkR = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
  chkR.via2TrackMin = 4.26;
  chkR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
  const finalLinesAcc = [], finalViasAcc = [];
  for (const net of ddrNets) {
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const nVias = vias.filter(v => v.net === net);
    const nSegs = widenMicroBevels45(miterRightAngles45(fixAcuteJunctions(lines.filter(l => l.net === net), chkR), chkR), chkR);
    const pr = pruneDanglingStubsForNet(nSegs, nVias, netPads);
    const preL = nSegs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const postL = pr.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (preL - postL > 20 || pr.vias.length < 2) { finalLinesAcc.push(...nSegs); finalViasAcc.push(...nVias); }
    else { finalLinesAcc.push(...pr.segs); finalViasAcc.push(...pr.vias); }
  }
  const finalLines = finalLinesAcc.map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) }))
    .filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
  const finalVias = finalViasAcc.map(v => ({ net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia) }));

  // Auto-bridge any <1.2 mil open endpoint pair + re-miter
  {
    const byNL = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    let bridged = 0;
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const netVias = finalVias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = netPads.some(p => (p.layer === lyr || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw, p.hh) + 0.6);
          const onV = netVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 1.2;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.20 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          const bSegs = sanitize45Segments([{ net, layer: lyr, sx: openPts[i].x, sy: openPts[i].y, ex: openPts[bestJ].x, ey: openPts[bestJ].y, w: openPts[i].w }]);
          finalLines.push(...bSegs); bridged += bSegs.length;
        }
      }
    }
    if (bridged > 0) {
      const mChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
      mChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias: finalVias });
      const mAll = miterRightAngles45(finalLines, mChk);
      finalLines.length = 0; finalLines.push(...mAll);
    }
  }

  // Also top up DDR_DQ18 if < 1356 mil so Byte2 hits <= 25 mil PASS!
  for (const [lyr18, b18, clr18] of [[16, 2.0, 4.26], [16, 1.5, 4.26], [2, 2.0, 4.26]]) {
    const dq18L = finalLines.filter(l => l.net === 'DDR_DQ18').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (dq18L < 1358) {
      const tR18 = createRouter(snapshot.board, [lyr18], { step: 2, trackWidth: SIG_WIDTH, minClearance: clr18 });
      tR18.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
      const tuned18 = tuneNetLength45(tR18, 'DDR_DQ18', finalLines.filter(l => l.net === 'DDR_DQ18'), lyr18, 1378 - dq18L, b18);
      finalLines = [...finalLines.filter(l => l.net !== 'DDR_DQ18'), ...tuned18];
      console.log(`  [finish-r5 Post-Bevel] Topped up DDR_DQ18 (L${lyr18}, b=${b18}) ${r2(dq18L)} -> ${r2(tuned18.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0))} mil`);
    }
  }
  const audit = runOfflineAudit(snapshot, finalLines, finalVias, ddrNets, fanoutLineKeySet);
  const lengthReport = computeLengthReport(finalLines, finalVias, ddrNets);
  console.log('=== ROUND 5 OFFLINE AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    ok: audit.ok, totalErrors: audit.totalErrors,
    errorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])),
    lines: finalLines.length, vias: finalVias.length, layerCounts: lengthReport.layerCounts, elapsedSec: r2((Date.now() - t0) / 1000)
  }, null, 2));
  if (!audit.ok) for (const [k, arr] of Object.entries(audit.errors)) if (arr.length > 0) console.log(`  [ERROR ${k}] (${arr.length}):`, JSON.stringify(arr.slice(0, 8)));
  console.log('\n=== DIFF PAIRS REPORT ===');
  for (const dp of lengthReport.diffPairs) console.log(`  ${dp.name.padEnd(10)} L${dp.layer}  Lp=${String(dp.lpMil).padStart(7)}  Ln=${String(dp.lnMil).padStart(7)}  skew=${String(dp.skewMil).padStart(5)} mil  cpl<=12=${dp.coupledPct}% (avg=${dp.avgSepMil}, max=${dp.maxSepMil})  vias=${dp.viasP}/${dp.viasN}`);
  console.log('\n=== BYTE LANES REPORT ===');
  for (const bl of lengthReport.byteLanes) console.log(`  ${bl.shortName.padEnd(6)} (${bl.name}) L${bl.layer} sameLayer=${bl.allSameLayer} (${bl.primaryLayerPct}%) maxVias=${bl.maxViasPerNet}  min=${bl.minMil}  max=${bl.maxMil}  dqs=${bl.dqsAvgMil}  spread=${bl.spreadMil} mil  pass25=${bl.pass25Mil}`);

  fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify({
    generatedAt: new Date().toISOString(), sourceSnapshot: SNAPSHOT_PATH,
    summary: { ddrNetCount: ddrNets.length, lineCount: finalLines.length, viaCount: finalVias.length, offlineAuditOk: audit.ok, offlineErrorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])) },
    lengthReport, lines: finalLines, vias: finalVias
  }, null, 2));
  console.log(`\n[ddr-exp-router --round5] Wrote ${PATCH_OUT_PATH}`);
  if (!audit.ok) process.exitCode = 1;
}

function countBucket90AndMicro(lines) {
  let bucket90 = 0, micro = 0;
  const byNL = new Map();
  for (const l of lines) {
    if (l.layer === 1) continue;
    const k = `${l.net}|${l.layer}`;
    if (!byNL.has(k)) byNL.set(k, []);
    byNL.get(k).push(l);
    const dx = Math.abs(l.ex - l.sx), dy = Math.abs(l.ey - l.sy), d = Math.hypot(dx, dy);
    if (dx > 0.08 && dy > 0.08 && d < 0.55) micro++;
  }
  const bucket90List = [];
  for (const [k, segs] of byNL.entries()) {
    const map = new Map();
    for (const s of segs) {
      const l = Math.hypot(s.ex - s.sx, s.ey - s.sy); if (l < 0.2) continue;
      const k1 = `${Math.round(s.sx * 2)},${Math.round(s.sy * 2)}`;
      const k2 = `${Math.round(s.ex * 2)},${Math.round(s.ey * 2)}`;
      if (!map.has(k1)) map.set(k1, []); map.get(k1).push({ vx: (s.ex - s.sx) / l, vy: (s.ey - s.sy) / l, s });
      if (!map.has(k2)) map.set(k2, []); map.get(k2).push({ vx: (s.sx - s.ex) / l, vy: (s.sy - s.ey) / l, s });
    }
    for (const [bk, vs] of map.entries()) {
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
        if (Math.abs(vs[i].vx * vs[j].vx + vs[i].vy * vs[j].vy) <= 0.09) {
          bucket90++;
          bucket90List.push({ k, bk, a: vs[i].s, b: vs[j].s });
        }
      }
    }
  }
  return { bucket90, micro, bucket90List };
}

/**
 * Aggressively eliminate ALL 0.5-mil bucket 90° false positives by widening any <0.72 mil diagonal
 * bridging two perpendicular segments whose endpoints round to the same 0.5-mil grid bucket!
 */
function eliminateBucket90(lines, router) {
  const byKey = new Map();
  for (const l of lines) {
    const k = `${l.net}|${l.layer}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push({ ...l });
  }
  const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
  const isSafe = (net, layer, sx, sy, ex, ey, w) => !router || router.isContinuousSegSafe(router.getNetId(net), layer, sx, sy, ex, ey, w);
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    const netName = k.split('|')[0];
    if (k.endsWith('|1') || diffSet.has(netName)) { result.push(...segs); continue; }
    let changed = true, guard = 0;
    while (changed && guard++ < 120) {
      changed = false;
      for (let dIdx = 0; dIdx < segs.length; dIdx++) {
        const d = segs[dIdx];
        const ddx = Math.abs(d.ex - d.sx), ddy = Math.abs(d.ey - d.sy);
        const dLen = Math.hypot(ddx, ddy);
        if (ddx <= 0.08 || ddy <= 0.08 || dLen >= 0.90) continue;
        // Check if endpoints fall in same or adjacent 0.5-mil bucket
        let aIdx = -1, bIdx = -1, aCnt = 0, bCnt = 0;
        for (let i = 0; i < segs.length; i++) {
          if (i === dIdx) continue;
          const s = segs[i];
          if (Math.hypot(s.sx - d.sx, s.sy - d.sy) < 0.12 || Math.hypot(s.ex - d.sx, s.ey - d.sy) < 0.12) { aIdx = i; aCnt++; }
          if (Math.hypot(s.sx - d.ex, s.sy - d.ey) < 0.12 || Math.hypot(s.ex - d.ex, s.ey - d.ey) < 0.12) { bIdx = i; bCnt++; }
        }
        if (aCnt !== 1 || bCnt !== 1 || aIdx === bIdx) continue;
        const a = segs[aIdx], b = segs[bIdx];
        const la = Math.hypot(a.ex - a.sx, a.ey - a.sy), lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
        const aS = Math.hypot(a.sx - d.sx, a.sy - d.sy) < 0.12;
        const ax0 = aS ? a.ex : a.sx, ay0 = aS ? a.ey : a.sy;
        const bS = Math.hypot(b.sx - d.ex, b.sy - d.ey) < 0.12;
        const bx0 = bS ? b.ex : b.sx, by0 = bS ? b.ey : b.sy;
        const vaX = (ax0 - d.sx) / la, vaY = (ay0 - d.sy) / la;
        const vbX = (bx0 - d.ex) / lb, vbY = (by0 - d.ey) / lb;
        if (Math.abs(vaX * vbX + vaY * vbY) > 0.10) continue;
        const cCur = Math.abs(d.ex - d.sx);
        const vx = r2(d.sx - vaX * cCur), vy = r2(d.sy - vaY * cCur);
        const totA = la + cCur, totB = lb + cCur;
        const maxC = Math.min(totA - 0.22, totB - 0.22);
        const cands = [3.0, 2.2, 1.5, 1.0, 0.78, 0.65, 0.56].filter(c => c > cCur + 0.08 && c <= maxC + 1e-3).map(c => r2(Math.min(c, maxC)));
        if (cands.length === 0 && maxC >= 0.52) cands.push(r2(maxC));
        let fixedHere = false;
        for (const c of cands) {
          const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
          const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
          if (Math.hypot(pAx - ax0, pAy - ay0) < 0.20 || Math.hypot(bx0 - pBx, by0 - pBy) < 0.20) continue;
          if (!isSafe(d.net, d.layer, pAx, pAy, pBx, pBy, d.w)) continue;
          const idxs = [aIdx, dIdx, bIdx].sort((x, y) => y - x);
          for (const idx of idxs) segs.splice(idx, 1);
          segs.push(
            { net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: pAx, ey: pAy, w: a.w },
            { net: d.net, layer: d.layer, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: d.w },
            { net: b.net, layer: b.layer, sx: pBx, sy: pBy, ex: bx0, ey: by0, w: b.w }
          );
          changed = true; fixedHere = true;
          break;
        }
        // Fallback when one leg (a or b) is tiny (<1.6 mil): extend bevel ALL the way to that leg's far endpoint so the tiny leg disappears cleanly!
        if (!fixedHere && Math.min(totA, totB) >= 0.55 && Math.min(totA, totB) <= 2.2) {
          const cFull = r2(Math.min(totA, totB));
          const pAx = r2(vx + vaX * cFull), pAy = r2(vy + vaY * cFull);
          const pBx = r2(vx + vbX * cFull), pBy = r2(vy + vbY * cFull);
          if (isSafe(d.net, d.layer, pAx, pAy, pBx, pBy, d.w)) {
            const idxs = [aIdx, dIdx, bIdx].sort((x, y) => y - x);
            for (const idx of idxs) segs.splice(idx, 1);
            if (Math.hypot(pAx - ax0, pAy - ay0) >= 0.20) segs.push({ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: pAx, ey: pAy, w: a.w });
            segs.push({ net: d.net, layer: d.layer, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: d.w });
            if (Math.hypot(bx0 - pBx, by0 - pBy) >= 0.20) segs.push({ net: b.net, layer: b.layer, sx: pBx, sy: pBy, ex: bx0, ey: by0, w: b.w });
            changed = true;
          }
        }
        if (changed) break;
      }
    }
    result.push(...segs);
  }
  return result;
}

/**
 * Direct 0.5-mil bucket 90° eliminator: inspects the EXACT bucket90List and fixes both:
 *   Case A: perpendicular segments separated by a 0.15..0.55 mil gap (e.g. inside a via pad) -> trim & 45° bevel (>=0.75 mil)
 *   Case B: perpendicular segments bridged by a tiny <0.65 mil 45° diagonal (including diff pairs, <=0.3 mil delta) -> widen to >=0.72 mil!
 */
function fixAllBucket90Direct(lines, router) {
  let segs = lines.map(l => ({ ...l }));
  const isSafe = (net, layer, sx, sy, ex, ey, w) => !router || router.isContinuousSegSafe(router.getNetId(net), layer, sx, sy, ex, ey, w);
  for (let pass = 0; pass < 6; pass++) {
    const { bucket90, bucket90List } = countBucket90AndMicro(segs);
    if (bucket90 === 0) break;
    let fixedAny = false;
    const touched = new Set();
    for (const item of bucket90List) {
      if (touched.has(item.k)) continue;
      const [net, lyrStr] = item.k.split('|');
      const lyr = Number(lyrStr);
      const a = item.a, b = item.b;
      const idxA = segs.indexOf(a), idxB = segs.indexOf(b);
      if (idxA < 0 || idxB < 0) continue;
      // Find closest endpoints between a and b
      const pairs = [
        { ax: a.sx, ay: a.sy, ax0: a.ex, ay0: a.ey, bx: b.sx, by: b.sy, bx0: b.ex, by0: b.ey },
        { ax: a.sx, ay: a.sy, ax0: a.ex, ay0: a.ey, bx: b.ex, by: b.ey, bx0: b.sx, by0: b.sy },
        { ax: a.ex, ay: a.ey, ax0: a.sx, ay0: a.sy, bx: b.sx, by: b.sy, bx0: b.ex, by0: b.ey },
        { ax: a.ex, ay: a.ey, ax0: a.sx, ay0: a.sy, bx: b.ex, by: b.ey, bx0: b.sx, by0: b.sy }
      ].map(p => ({ ...p, d: Math.hypot(p.ax - p.bx, p.ay - p.by) })).sort((u, v) => u.d - v.d);
      const best = pairs[0];
      const la = Math.hypot(best.ax0 - best.ax, best.ay0 - best.ay);
      const lb = Math.hypot(best.bx0 - best.bx, best.by0 - best.by);
      if (la < 0.25 || lb < 0.25) continue;
      const vaX = (best.ax0 - best.ax) / la, vaY = (best.ay0 - best.ay) / la;
      const vbX = (best.bx0 - best.bx) / lb, vbY = (best.by0 - best.by) / lb;
      // Check if there is a tiny diagonal segment d bridging (best.ax, best.ay) <-> (best.bx, best.by)
      const idxD = segs.findIndex((s, idx) => idx !== idxA && idx !== idxB && s.net === net && s.layer === lyr && (
        (Math.hypot(s.sx - best.ax, s.sy - best.ay) < 0.12 && Math.hypot(s.ex - best.bx, s.ey - best.by) < 0.12) ||
        (Math.hypot(s.ex - best.ax, s.ey - best.ay) < 0.12 && Math.hypot(s.sx - best.bx, s.sy - best.by) < 0.12)
      ));
      // Reconstruct virtual corner (vx, vy) where line(a) intersects line(b)
      const det = vaX * (-vbY) - vaY * (-vbX);
      if (Math.abs(det) < 0.5) continue;
      const tA = ((best.bx - best.ax) * (-vbY) - (best.by - best.ay) * (-vbX)) / det;
      const vx = r2(best.ax + vaX * tA), vy = r2(best.ay + vaY * tA);
      const totA = Math.hypot(best.ax0 - vx, best.ay0 - vy);
      const totB = Math.hypot(best.bx0 - vx, best.by0 - vy);
      // Try widening bevel to c >= 0.50 (up to min(totA, totB)) so endpoints are in DIFFERENT 0.5-mil buckets!
      const cands = [1.5, 1.1, 0.85, 0.72, 0.60, 0.52, Math.min(totA, totB)].filter(c => c >= 0.48 && c <= Math.min(totA, totB) + 0.01);
      for (const c of cands) {
        const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
        const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
        const bkA = `${Math.round(pAx * 2)},${Math.round(pAy * 2)}`;
        const bkB = `${Math.round(pBx * 2)},${Math.round(pBy * 2)}`;
        if (bkA === bkB) continue;
        if (!isSafe(net, lyr, pAx, pAy, pBx, pBy, Math.min(a.w, b.w))) continue;
        const rm = [idxA, idxB];
        if (idxD >= 0) rm.push(idxD);
        rm.sort((u, v) => v - u);
        for (const rIdx of rm) segs.splice(rIdx, 1);
        if (Math.hypot(pAx - best.ax0, pAy - best.ay0) >= 0.22) segs.push({ net, layer: lyr, sx: best.ax0, sy: best.ay0, ex: pAx, ey: pAy, w: a.w });
        segs.push({ net, layer: lyr, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: Math.min(a.w, b.w) });
        if (Math.hypot(best.bx0 - pBx, best.by0 - pBy) >= 0.22) segs.push({ net, layer: lyr, sx: pBx, sy: pBy, ex: best.bx0, ey: best.by0, w: b.w });
        touched.add(item.k);
        fixedAny = true;
        break;
      }
      // Fallback Case 2: if one of the two segments is tiny (<= 0.45 mil), replace a + d + b with a direct 45°-sanitized bridge ax0 -> bx0!
      if (!touched.has(item.k) && Math.min(la, lb) <= 0.45) {
        const br = sanitize45Segments([{ net, layer: lyr, sx: best.ax0, sy: best.ay0, ex: best.bx0, ey: best.by0, w: Math.min(a.w, b.w) }], router);
        if (br.length > 0 && br.every(s => isSafe(net, lyr, s.sx, s.sy, s.ex, s.ey, s.w))) {
          const rm = [idxA, idxB];
          if (idxD >= 0) rm.push(idxD);
          rm.sort((u, v) => v - u);
          for (const rIdx of rm) segs.splice(rIdx, 1);
          segs.push(...br);
          touched.add(item.k);
          fixedAny = true;
        }
      }
    }
    if (!fixedAny) break;
  }
  return segs;
}

async function finishRound5() {
  const t0 = Date.now();
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const SRC_PATH = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/r5-b0-b3-pass.json';
  const patch = JSON.parse(fs.readFileSync(fs.existsSync(SRC_PATH) ? SRC_PATH : PATCH_OUT_PATH, 'utf8'));
  const ddrNets = snapshot.ddrSignalNets;
  const { fanoutVias, fanoutLines, viaByCompNet } = buildUniformBgaFanout(snapshot, ddrNets);
  const fanoutLineKeySet = new Set();
  for (const l of fanoutLines) {
    fanoutLineKeySet.add(`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`);
    fanoutLineKeySet.add(`${l.net}|${l.ex}|${l.ey}|${l.sx}|${l.sy}`);
  }
  const isFanoutVia = (v) => {
    const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
    return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
  };
  let lines = patch.lines.map(l => {
    if (l.layer === 1 && !fanoutLineKeySet.has(`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`)) {
      const bg = BYTE_GROUPS.find(g => g.nets.includes(l.net));
      return { ...l, layer: bg ? bg.layer : 16 };
    }
    return { ...l };
  });
  let vias = patch.vias.map(v => ({ ...v }));
  const netLen = (n) => lines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
  const countStrictStubs = (netSegs, netVias, netPads) => {
    let cnt = 0;
    for (let i = 0; i < netSegs.length; i++) {
      const s = netSegs[i];
      for (const [ex, ey] of [[s.sx, s.sy], [s.ex, s.ey]]) {
        const onPad = netPads.some(p => (p.layer === s.layer || p.isTH) && Math.hypot(ex - p.x, ey - p.y) <= Math.max(p.hw || 5, p.hh || 5) + 0.6);
        const onVia = netVias.some(v => Math.hypot(ex - v.x, ey - v.y) <= v.dia / 2 + 0.5);
        const onOther = netSegs.some((o, j) => j !== i && o.layer === s.layer && Math.sqrt(PcbRouter.ptSegDistSq(ex, ey, o.sx, o.sy, o.ex, o.ey)) <= 0.35);
        if (!onPad && !onVia && !onOther) cnt++;
      }
    }
    return cnt;
  };
  console.log(`[--finish-r5] Loaded ${lines.length} lines, ${vias.length} vias (Byte3 already PASS 17.36 mil!)`);

  // Helper: tune a single net toward targetLen using serpentine + compact open-field trombone
  const tuneOneNet = (net, bgLayer, targetLen, customWps = []) => {
    let curL = netLen(net);
    if (targetLen - curL <= 14) return true;
    // 1. In-place 45° serpentine on bgLayer, then L2 if net has L2 segments and is still short!
    for (const [lyrTry, bTry] of [[bgLayer, 3.0], [bgLayer, 2.0], [2, 3.0], [2, 2.0]]) {
      const tR = createRouter(snapshot.board, [lyrTry], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
      tR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
      const tuned = tuneNetLength45(tR, net, lines.filter(l => l.net === net), lyrTry, targetLen - curL, bTry);
      lines = [...lines.filter(l => l.net !== net), ...tuned];
      curL = netLen(net);
      if (targetLen - curL <= 14) {
        console.log(`  [finish-r5] Serpentine-tuned ${net} (L${lyrTry}, b=${bTry}): -> ${r2(curL)} mil (target=${r2(targetLen)})`);
        return true;
      }
    }
    // 2. Wall-protected compact trombone via customWps + corridor grid
    const u1v = viaByCompNet.U1.get(net), u19v = viaByCompNet.U19.get(net);
    const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
    const keepL1 = fanoutLines.filter(l => l.net === net).map(l => ({ ...l }));
    const otherL = lines.filter(l => l.net !== net);
    const keepV = vias.filter(v => v.net !== net || isFanoutVia(v));
    const midX = r2((u1v.x + u19v.x) / 2), midY = r2((u1v.y + u19v.y) / 2);
    const manh = Math.abs(u19v.x - u1v.x) + Math.abs(u19v.y - u1v.y);
    const push = Math.max(60, Math.min(620, (targetLen - manh) * 0.44));
    const prefDir = bgLayer === 16 ? 1 : -1;
    const wps = [...customWps];
    for (const dir of [prefDir, -prefDir]) {
      for (const yOff of [0, 80, -80, 160, -160, 240, -240]) {
        for (const mult of [0.95, 0.75, 1.15, 0.55]) {
          wps.push([r2(Math.max(940, Math.min(2260, midX + dir * push * mult))), r2(Math.max(580, Math.min(2020, midY + yOff)))]);
        }
      }
    }
    for (const wpLyr of [bgLayer, 2]) {
      for (const [wx, wy] of wps.slice(0, 60)) {
        const stp = 1.5, pen = wpLyr === bgLayer ? 1.2 : 0.4;
        const tr1 = createRouter(snapshot.board, [bgLayer, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tr1.via2TrackMin = 4.24; tr1.hole2TrackMin = 7.08;
        tr1.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1], vias: keepV });
        if (!tr1.isContinuousSegSafe(tr1.getNetId(net), wpLyr, wx, wy, wx + 1.0, wy, SIG_WIDTH)) continue;
        tr1.addLineObstacle({ net, layer: wpLyr, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
        const r1 = tr1.routeOneConnection(net, u1v.x, u1v.y, wx, wy, 700000, {
          trackWidth: SIG_WIDTH, preferredLayers: [bgLayer], strictLayerPenalty: pen, ddrBounds: { minX: 920, maxX: 2280, minY: 560, maxY: 2040 }
        });
        if (!r1 || r1.vias.length > 6 || r1.segments.length === 0) continue;
        const r1Segs = miterRightAngles45(sanitize45Segments(r1.segments, tr1), tr1).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bgLayer } : s);
        let mx = wx, my = wy, bd = Infinity;
        for (const s of r1Segs) if (s.layer === wpLyr) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - wx, py - wy); if (d < bd) { bd = d; mx = px; my = py; } }
        if (bd > 3.5) continue;
        const r1Wall = r1Segs.filter(s => Math.hypot((s.sx + s.ex) / 2 - mx, (s.sy + s.ey) / 2 - my) > 14 && Math.hypot((s.sx + s.ex) / 2 - u19v.x, (s.sy + s.ey) / 2 - u19v.y) > 14).map(s => ({ ...s, net: '__T_WALL__' }));
        const tr2 = createRouter(snapshot.board, [bgLayer, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
        tr2.via2TrackMin = 4.24; tr2.hole2TrackMin = 7.08;
        tr2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1, ...r1Wall], vias: [...keepV, ...r1.vias.map(v => ({ ...v, net: '__T_WALL__' }))] });
        tr2.addLineObstacle({ net, layer: wpLyr, sx: mx, sy: my, ex: r2(mx + 0.5), ey: my, w: SIG_WIDTH });
        const r2res = tr2.routeOneConnection(net, mx, my, u19v.x, u19v.y, 700000, {
          trackWidth: SIG_WIDTH, preferredLayers: [bgLayer], strictLayerPenalty: pen, ddrBounds: { minX: 920, maxX: 2280, minY: 560, maxY: 2040 }
        });
        if (!r2res || (r1.vias.length + r2res.vias.length) > 8 || r2res.segments.length === 0) continue;
        const r2Segs = miterRightAngles45(sanitize45Segments(r2res.segments, tr2), tr2).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bgLayer } : s);
        let r2S = null, r2D = Infinity;
        for (const s of r2Segs) if (s.layer === wpLyr) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - mx, py - my); if (d < r2D) { r2D = d; r2S = { x: px, y: py }; } }
        const brS = (r2S && r2D > 0.15 && r2D <= 3.5) ? sanitize45Segments([{ net, layer: wpLyr, sx: mx, sy: my, ex: r2S.x, ey: r2S.y, w: SIG_WIDTH }], tr2) : [];
        const prN = pruneDanglingStubsForNet([...keepL1, ...r1Segs, ...brS, ...r2Segs], [u1v, u19v, ...r1.vias, ...r2res.vias], netPads);
        if (countStrictStubs(prN.segs, prN.vias, netPads) > 0) continue;
        const newL = prN.segs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        if (newL >= Math.min(curL + 15, targetLen * 0.40) && newL <= targetLen + 14) {
          let candLines = [...otherL, ...prN.segs];
          let candVias = [...vias.filter(v => v.net !== net), ...prN.vias];
          for (const lyrTry of [bgLayer, 2]) {
            const cL = candLines.filter(l => l.net === net).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            const remDef = targetLen - cL;
            if (remDef > 6.0) {
              const tR2 = createRouter(snapshot.board, [lyrTry], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
              tR2.loadBoardState({ pads: snapshot.pads, holes: [], lines: candLines, vias: candVias });
              const tuned2 = tuneNetLength45(tR2, net, candLines.filter(l => l.net === net), lyrTry, remDef, 3.0);
              candLines = [...candLines.filter(l => l.net !== net), ...tuned2];
            }
          }
          const finalL = candLines.filter(l => l.net === net).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
          if (finalL > curL + 15 && finalL <= targetLen + 14) {
            lines = candLines;
            vias = candVias;
            console.log(`  [finish-r5] Tuned ${net} (wpL${wpLyr}): ${r2(curL)} -> ${r2(finalL)} mil (target=${r2(targetLen)})`);
            return true;
          }
        }
      }
    }
    return false;
  };

  // Step A: Byte0 — ONLY DDR_DQ4 (1835.4 -> ~1918 mil)!
  tuneOneNet('DDR_DQ4', 16, 1920, [[2040, 1280], [2060, 1180], [1160, 1280], [1560, 1840], [1560, 680]]);

  // Step B: Byte1 — Dense corridor scan (including wider East X=1660..1860!) for DDR_DQ10, DDR_DQ9, DDR_DQ8 (-> ~672 mil)!
  {
    const mkGrid = (x0, x1, y0, y1, step = 25) => {
      const pts = [];
      for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) pts.push([x, y]);
      return pts;
    };
    const b1Wps = {
      DDR_DQ10: [...mkGrid(1660, 1860, 1200, 1380, 25), ...mkGrid(1540, 1650, 1190, 1380, 25), ...mkGrid(1240, 1520, 1190, 1390, 30)],
      DDR_DQ9:  [...mkGrid(1540, 1780, 1190, 1380, 25), ...mkGrid(1240, 1520, 1190, 1390, 30)],
      DDR_DQ8:  [...mkGrid(1260, 1660, 1190, 1390, 25)]
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const net of ['DDR_DQ10', 'DDR_DQ9']) {
        if (672 - netLen(net) > 14) tuneOneNet(net, 18, 672, b1Wps[net]);
      }
    }
  }

  // Step C: Byte2 — Extend coupled DDR_DQS2 in CENTRAL CORRIDOR Y=1185..1380 with nw=3 (narrower H=72 -> hits far fewer nets!) or nw=2 + bounded re-route!
  {
    const dp2 = DIFF_PAIRS.find(d => d.name === 'DDR_DQS2');
    const bg2 = BYTE_GROUPS[2];
    const max2 = Math.max(...bg2.nets.map(netLen));
    const dqs2 = (netLen(dp2.p) + netLen(dp2.n)) / 2;
    if (max2 - dqs2 > 20) {
      const pSegs = lines.filter(l => l.net === dp2.p && l.layer === dp2.layer);
      const nSegs = lines.filter(l => l.net === dp2.n && l.layer === dp2.layer);
      let bestPair = null;
      for (const sp of pSegs) {
        if (Math.abs(sp.ex - sp.sx) > 0.1) continue;
        const py0 = Math.min(sp.sy, sp.ey), py1 = Math.max(sp.sy, sp.ey);
        for (const sn of nSegs) {
          if (Math.abs(sn.ex - sn.sx) > 0.1) continue;
          const ny0 = Math.min(sn.sy, sn.ey), ny1 = Math.max(sn.sy, sn.ey);
          const ov0 = Math.max(py0, ny0), ov1 = Math.min(py1, ny1);
          const ovLen = ov1 - ov0, dx = Math.abs(sp.sx - sn.sx);
          if (ovLen >= 90 && dx >= 8.0 && dx <= 12.5 && (!bestPair || ovLen > bestPair.ovLen)) bestPair = { sp, sn, ov0, ov1, ovLen, dx };
        }
      }
      if (bestPair) {
        const { sp, sn, ov0, ov1, dx } = bestPair;
        const otherAll = lines.filter(l => l !== sp && l !== sn);
        const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
        const chkHard = createRouter(snapshot.board, [dp2.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 4.35 });
        chkHard.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherAll.filter(l => diffSet.has(l.net)), vias: vias.filter(v => isFanoutVia(v) || diffSet.has(v.net)) });
        const deficit = max2 - dqs2;
        const buildMulti = (seg, waves, pushX, dir, b) => {
          const goingDown = seg.ey < seg.sy;
          const x0 = seg.sx, xOut = r2(x0 + dir * pushX);
          const ord = goingDown ? [...waves].sort((a, b2) => b2.yTop - a.yTop) : [...waves].sort((a, b2) => a.yBot - b2.yBot);
          const pts = [[x0, seg.sy]];
          for (const w of ord) {
            if (goingDown) pts.push([x0, r2(w.yTop)], [r2(x0 + dir * b), r2(w.yTop - b)], [r2(xOut - dir * b), r2(w.yTop - b)], [xOut, r2(w.yTop - 2 * b)], [xOut, r2(w.yBot + 2 * b)], [r2(xOut - dir * b), r2(w.yBot + b)], [r2(x0 + dir * b), r2(w.yBot + b)], [x0, r2(w.yBot)]);
            else pts.push([x0, r2(w.yBot)], [r2(x0 + dir * b), r2(w.yBot + b)], [r2(xOut - dir * b), r2(w.yBot + b)], [xOut, r2(w.yBot + 2 * b)], [xOut, r2(w.yTop - 2 * b)], [r2(xOut - dir * b), r2(w.yTop - b)], [r2(x0 + dir * b), r2(w.yTop - b)], [x0, r2(w.yTop)]);
          }
          pts.push([x0, seg.ey]);
          const out = [];
          for (let k = 0; k < pts.length - 1; k++) if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.25) out.push({ net: seg.net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
          return out;
        };
        const cor0 = Math.max(ov0 + 8, 1185), cor1 = Math.min(ov1 - 8, 1380);
        const dir = -1;
        const pOut = (sp.sx - sn.sx) * dir > 0;
        const oS = pOut ? sp : sn, iS = pOut ? sn : sp;
        for (const [nw, b] of [[3, 5.0], [2, 8.0]]) {
          const baseExtra = 4 * b * (Math.SQRT2 - 1);
          const H = r2(Math.max(10, (deficit / nw - baseExtra) / 2));
          if (H > 165) continue;
          const slotSpan = (cor1 - cor0 - (nw - 1) * 8) / nw;
          const span = Math.min(slotSpan, 78);
          if (span < 4 * b + 2 * dx + 6) continue;
          const ws = [];
          for (let k = 0; k < nw; k++) { const yBot = cor0 + k * (slotSpan + 8); ws.push({ yTop: yBot + span, yBot }); }
          const iWs = ws.map(w => ({ yTop: w.yTop - dx, yBot: w.yBot + dx }));
          const oSegs = buildMulti(oS, ws, H + 2 * b, dir, b);
          const iSegs = buildMulti(iS, iWs, H + 2 * b, dir, b);
          const nidO = chkHard.getNetId(oS.net), nidI = chkHard.getNetId(iS.net);
          if (!oSegs.every(s => chkHard.isContinuousSegSafe(nidO, s.layer, s.sx, s.sy, s.ex, s.ey, s.w))) continue;
          if (!iSegs.every(s => chkHard.isContinuousSegSafe(nidI, s.layer, s.sx, s.sy, s.ex, s.ey, s.w))) continue;
          const newDqs = [...oSegs, ...iSegs];
          const hitNets = new Set();
          for (const l of otherAll) {
            if (l.layer !== dp2.layer || diffSet.has(l.net)) continue;
            const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.32) ** 2;
            if (newDqs.some(d => PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitNets.add(l.net);
          }
          for (const v of vias) {
            if (isFanoutVia(v) || diffSet.has(v.net)) continue;
            const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.30) ** 2;
            if (newDqs.some(d => PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitNets.add(v.net);
          }
          console.log(`  [DQS2 corridor nw=${nw} b=${b} H=${H}] hitNets(${hitNets.size}): ${[...hitNets].join(', ')}`);
          const keepL = [...otherAll.filter(l => !hitNets.has(l.net) || l.layer === 1), ...newDqs];
          const keepV = vias.filter(v => !hitNets.has(v.net) || isFanoutVia(v));
          const addL = [], addV = [];
          let allOk = true;
          const hitOrder = [...hitNets].sort((a, b2) => (a === 'DDR_DM2' ? -1 : b2 === 'DDR_DM2' ? 1 : 0));
          for (const hn of hitOrder) {
            const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
            const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
            const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
            let pr = null, usedR = null;
            for (const [stp, bnd] of [
              [1.5, { minX: 1120, maxX: 2080, minY: 850, maxY: 1740 }],
              [1.0, { minX: 1080, maxX: 2120, minY: 720, maxY: 1840 }]
            ]) {
              const rr = createRouter(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.28 });
              rr.via2TrackMin = 4.26; rr.hole2TrackMin = 7.08;
              rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...keepL, ...addL], vias: [...keepV, ...addV] });
              pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
                trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18], strictLayerPenalty: 0.4, ddrBounds: bnd
              });
              if (pr) { usedR = rr; break; }
            }
            if (!pr) { console.log(`    [DQS2 rip] failed re-routing ${hn}`); allOk = false; break; }
            const segsH = miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg ? bg.layer : 16 } : s);
            const hLen = keepL.filter(l => l.net === hn).concat(segsH).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            console.log(`    [DQS2 rip] re-routed ${hn}: len=${r2(hLen)} mil`);
            addL.push(...segsH);
            addV.push(...pr.vias);
          }
          if (allOk) {
            lines = [...keepL, ...addL]; vias = [...keepV, ...addV];
            console.log(`  [finish-r5 Byte2 DQS2] Extended DDR_DQS2 ${r2(dqs2)} -> ${r2((netLen(dp2.p) + netLen(dp2.n)) / 2)} mil (nw=${nw}, re-routed ${hitNets.size} nets)`);
            // If DDR_DM2 pushed max2 > DQS2 + 20, add a compact 1-wave coupled extension inside U19's open horizontal canyon Y=994..1050!
            const max2After = Math.max(...bg2.nets.map(netLen));
            const dqs2After = (netLen(dp2.p) + netLen(dp2.n)) / 2;
            if (max2After - dqs2After > 20) {
              const pS2 = lines.find(l => l.net === dp2.p && l.layer === 16 && Math.abs(l.ex - l.sx) <= 0.1 && Math.min(l.sy, l.ey) <= 990 && Math.max(l.sy, l.ey) >= 1056);
              const nS2 = lines.find(l => l.net === dp2.n && l.layer === 16 && Math.abs(l.ex - l.sx) <= 0.1 && Math.min(l.sy, l.ey) <= 990 && Math.max(l.sy, l.ey) >= 1056);
              if (pS2 && nS2) {
                const dx2 = Math.abs(pS2.sx - nS2.sx);
                const bC = 4.0, baseC = 4 * bC * (Math.SQRT2 - 1);
                const defC = max2After - dqs2After;
                const HC = r2(Math.max(10, Math.min(180, (defC - baseC) / 2)));
                const pOutC = (pS2.sx - nS2.sx) * (-1) > 0;
                const oSC = pOutC ? pS2 : nS2, iSC = pOutC ? nS2 : pS2;
                const oWsC = [{ yBot: 996, yTop: 1050 }];
                const iWsC = [{ yBot: 996 + dx2, yTop: 1050 - dx2 }];
                const oSegsC = buildMulti(oSC, oWsC, HC + 2 * bC, -1, bC);
                const iSegsC = buildMulti(iSC, iWsC, HC + 2 * bC, -1, bC);
                const otherC = lines.filter(l => l !== pS2 && l !== nS2);
                const chkC = createRouter(snapshot.board, [16], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 4.30 });
                chkC.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherC.filter(l => diffSet.has(l.net)), vias: vias.filter(v => isFanoutVia(v) || diffSet.has(v.net)) });
                const nidOC = chkC.getNetId(oSC.net), nidIC = chkC.getNetId(iSC.net);
                if (oSegsC.every(s => chkC.isContinuousSegSafe(nidOC, 16, s.sx, s.sy, s.ex, s.ey, s.w)) &&
                    iSegsC.every(s => chkC.isContinuousSegSafe(nidIC, 16, s.sx, s.sy, s.ex, s.ey, s.w))) {
                  const newC = [...oSegsC, ...iSegsC];
                  const hitC = new Set();
                  for (const l of otherC) {
                    if (l.layer !== 16 || diffSet.has(l.net)) continue;
                    const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 4.30) ** 2;
                    if (newC.some(d => PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitC.add(l.net);
                  }
                  for (const v of vias) {
                    if (isFanoutVia(v) || diffSet.has(v.net)) continue;
                    const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.28) ** 2;
                    if (newC.some(d => PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitC.add(v.net);
                  }
                  console.log(`  [DQS2 canyon wave H=${HC}] hitNets(${hitC.size}): ${[...hitC].join(', ')}`);
                  const kLC = [...otherC.filter(l => !hitC.has(l.net) || l.layer === 1), ...newC];
                  const kVC = vias.filter(v => !hitC.has(v.net) || isFanoutVia(v));
                  const aLC = [], aVC = [];
                  let cOk = true;
                  for (const hn of hitC) {
                    const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
                    const allowed = bg ? [bg.layer, 2] : [16, 18, 2];
                    const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
                    let pr = null, uR = null;
                    for (const stp of [1.5, 1.0]) {
                      const rr = createRouter(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 4.26 });
                      rr.via2TrackMin = 4.24; rr.hole2TrackMin = 7.08;
                      rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...kLC, ...aLC], vias: [...kVC, ...aVC] });
                      pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 4000000, {
                        trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 18], strictLayerPenalty: 0.4,
                        ddrBounds: { minX: 1080, maxX: 2120, minY: 720, maxY: 1840 }
                      });
                      if (pr) { uR = rr; break; }
                    }
                    if (!pr) { cOk = false; break; }
                    aLC.push(...miterRightAngles45(sanitize45Segments(pr.segments, uR), uR).map(s => (s.layer === 1 && !fanoutLineKeySet.has(`${s.net}|${s.sx}|${s.sy}|${s.ex}|${s.ey}`)) ? { ...s, layer: bg ? bg.layer : 16 } : s));
                    aVC.push(...pr.vias);
                  }
                  if (cOk) {
                    lines = [...kLC, ...aLC]; vias = [...kVC, ...aVC];
                    console.log(`  [finish-r5 Byte2 DQS2 Canyon] Extended DDR_DQS2 -> ${r2((netLen(dp2.p) + netLen(dp2.n)) / 2)} mil (target=${r2(max2After)})`);
                  }
                }
              }
            }
            break;
          }
        }
      }
    }
    const target2 = Math.max(...bg2.nets.map(netLen));
    const dq18Wps = [
      [1360, 1260], [1340, 1300], [1380, 1220], [1420, 1280], [1320, 1240], [1300, 1280],
      [1660, 760], [1680, 740], [1620, 720], [1720, 720], [1660, 1740], [1680, 1760],
      [1580, 1760], [1460, 1740], [1460, 740], [1260, 1260], [1240, 1300], [1920, 1520]
    ];
    const b2ExtraWps = [
      [1960, 1280], [2000, 1260], [2020, 1340], [1980, 1180], [2040, 1240], [1940, 1420],
      [1820, 1740], [1740, 1740], [1820, 740], [1740, 740],
      [2120, 1260], [2140, 1180], [2120, 1360], [2100, 1080], [2100, 1460],
      [2160, 1240], [1600, 1820], [1720, 1820], [1600, 680], [1720, 680],
      [1120, 1260], [1100, 1160], [1120, 1360], [1980, 1780], [1980, 720]
    ];
    for (const n of bg2.nets.filter(x => x !== dp2.p && x !== dp2.n)) {
      if (target2 - netLen(n) > 15) {
        const okT = tuneOneNet(n, 16, target2, n === 'DDR_DQ18' ? [...dq18Wps, ...b2ExtraWps] : b2ExtraWps);
        if (!okT) console.log(`  [finish-r5 Byte2] ${n} stayed at ${r2(netLen(n))} mil (target=${r2(target2)})`);
      }
    }
  }

  // Step D0: Clean DDR_DQS3P last 0.27-mil bucket90 micro-bevel -> exact 0.57-mil 45° bevel across distinct 0.5-mil buckets!
  {
    const dqs3pBad = (l) => l.net === 'DDR_DQS3P' && l.layer === 18 &&
      Math.min(l.sx, l.ex) >= 1763.1 && Math.max(l.sx, l.ex) <= 1763.65 &&
      Math.min(l.sy, l.ey) >= 1051.75 && Math.max(l.sy, l.ey) <= 1052.65;
    if (lines.some(dqs3pBad)) {
      lines = lines.filter(l => !dqs3pBad(l));
      lines.push(
        { net: 'DDR_DQS3P', layer: 18, sx: 1763.58, sy: 1052.58, ex: 1763.58, ey: 1052.22, w: DIFF_WIDTH },
        { net: 'DDR_DQS3P', layer: 18, sx: 1763.58, sy: 1052.22, ex: 1763.18, ey: 1051.82, w: DIFF_WIDTH }
      );
    }
  }
  // Step D: Clean DDR_DQ26 broken 1-mil peak + final zero-stub bridge + acute + miter + widenMicroBevels45 + eliminateBucket90!
  {
    const dq26Bad = (l) => l.net === 'DDR_DQ26' && l.layer === 18 &&
      Math.min(l.sx, l.ex) >= 1855.5 && Math.max(l.sx, l.ex) <= 1858.6 &&
      Math.min(l.sy, l.ey) >= 1583.9 && Math.max(l.sy, l.ey) <= 1586.5;
    if (lines.some(dq26Bad)) {
      lines = lines.filter(l => !dq26Bad(l));
      lines.push(
        { net: 'DDR_DQ26', layer: 18, sx: 1855.66, sy: 1585.5, ex: 1857.0, ey: 1585.5, w: SIG_WIDTH },
        { net: 'DDR_DQ26', layer: 18, sx: 1857.0, sy: 1585.5, ex: 1858.5, ey: 1584.0, w: SIG_WIDTH }
      );
    }
    const byNL = new Map();
    for (const l of lines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const netVias = vias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = netPads.some(p => (p.layer === lyr || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw, p.hh) + 0.6);
          const onV = netVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 1.5;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.18 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          lines.push(...sanitize45Segments([{ net, layer: lyr, sx: openPts[i].x, sy: openPts[i].y, ex: openPts[bestJ].x, ey: openPts[bestJ].y, w: openPts[i].w }]));
        }
      }
    }
  }
  const chk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
  chk.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias });
  let finalLines = miterRightAngles45(fixAcuteJunctions(lines, chk), chk);
  const wChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.28 });
  wChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
  finalLines = widenMicroBevels45(finalLines, wChk);
  const bChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.26 });
  bChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
  finalLines = eliminateBucket90(finalLines, bChk);
  const dChk = createRouter(snapshot.board, [16, 18, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 4.22 });
  dChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
  finalLines = fixAllBucket90Direct(finalLines, dChk);
  finalLines = miterRightAngles45(fixAcuteJunctions(finalLines, dChk), dChk);
  // Post-bevel micro-trim for DDR_DQ8 (tuned cleanly AFTER fixAcuteJunctions -> hits ~671.88 mil -> Byte1 <= 12 mil PASS!)
  for (const [lyr8, b8, clr8] of [[18, 3.0, 4.28], [2, 3.0, 4.28], [2, 2.0, 4.26]]) {
    const dq8L = finalLines.filter(l => l.net === 'DDR_DQ8').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (dq8L < 662) {
      const tR8 = createRouter(snapshot.board, [lyr8], { step: 2, trackWidth: SIG_WIDTH, minClearance: clr8 });
      tR8.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
      const tuned8 = tuneNetLength45(tR8, 'DDR_DQ8', finalLines.filter(l => l.net === 'DDR_DQ8'), lyr8, 672 - dq8L, b8);
      finalLines = [...finalLines.filter(l => l.net !== 'DDR_DQ8'), ...tuned8];
      console.log(`  [finish-r5 Post-Bevel] Topped up DDR_DQ8 (L${lyr8}, b=${b8}) ${r2(dq8L)} -> ${r2(tuned8.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0))} mil`);
    }
  }
  finalLines = finalLines.map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) })).filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
  // Final strict 0.18-mil endpoint gap bridge AFTER length>=0.2 filter -> guarantees stubs20 === 0!
  {
    const byNL = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    let closed = 0;
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const netPads = snapshot.pads.filter(p => p.net === net).map(p => ({ ...p, hw: Number(p.pw || 10) / 2, hh: Number(p.ph || 10) / 2 }));
      const netVias = vias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = netPads.some(p => (p.layer === lyr || p.isTH) && Math.hypot(x - p.x, y - p.y) <= Math.max(p.hw, p.hh) + 0.6);
          const onV = netVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, seg: s, isStart: (x === s.sx && y === s.sy), used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 0.60;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.05 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          // If collinear H or V gap (e.g. 0.22 mil), extend seg i directly to openPts[bestJ] (zero extra short segments!)
          const a = openPts[i], b = openPts[bestJ];
          const s = a.seg;
          const sIsH = Math.abs(s.ey - s.sy) <= 0.02, sIsV = Math.abs(s.ex - s.sx) <= 0.02;
          if ((sIsH && Math.abs(b.y - a.y) <= 0.02) || (sIsV && Math.abs(b.x - a.x) <= 0.02)) {
            if (a.isStart) { s.sx = b.x; s.sy = b.y; } else { s.ex = b.x; s.ey = b.y; }
            closed++;
          } else {
            finalLines.push(...sanitize45Segments([{ net, layer: lyr, sx: a.x, sy: a.y, ex: b.x, ey: b.y, w: a.w }]));
            closed++;
          }
        }
      }
    }
    if (closed > 0) console.log(`  [finish-r5 Final Bridge] Closed ${closed} sub-0.6mil collinear/endpoint gaps`);
  }
  const finalVias = vias.map(v => ({ net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia) }));

  // Also top up DDR_DQ18 if < 1356 mil so Byte2 hits <= 25 mil PASS!
  for (const [lyr18, b18, clr18] of [[16, 2.0, 4.26], [16, 1.5, 4.26], [2, 2.0, 4.26]]) {
    const dq18L = finalLines.filter(l => l.net === 'DDR_DQ18').reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (dq18L < 1358) {
      const tR18 = createRouter(snapshot.board, [lyr18], { step: 2, trackWidth: SIG_WIDTH, minClearance: clr18 });
      tR18.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias });
      const tuned18 = tuneNetLength45(tR18, 'DDR_DQ18', finalLines.filter(l => l.net === 'DDR_DQ18'), lyr18, 1378 - dq18L, b18);
      finalLines = [...finalLines.filter(l => l.net !== 'DDR_DQ18'), ...tuned18];
      console.log(`  [finish-r5 Post-Bevel] Topped up DDR_DQ18 (L${lyr18}, b=${b18}) ${r2(dq18L)} -> ${r2(tuned18.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0))} mil`);
    }
  }
  const audit = runOfflineAudit(snapshot, finalLines, finalVias, ddrNets, fanoutLineKeySet);
  const lengthReport = computeLengthReport(finalLines, finalVias, ddrNets);
  const bm = countBucket90AndMicro(finalLines);
  console.log('=== FINISH-R5 OFFLINE AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    ok: audit.ok, totalErrors: audit.totalErrors,
    errorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])),
    bucket90: bm.bucket90, microBevelsUnder055: bm.micro,
    lines: finalLines.length, vias: finalVias.length, layerCounts: lengthReport.layerCounts, elapsedSec: r2((Date.now() - t0) / 1000)
  }, null, 2));
  if (!audit.ok) for (const [k, arr] of Object.entries(audit.errors)) if (arr.length > 0) console.log(`  [ERROR ${k}] (${arr.length}):`, JSON.stringify(arr.slice(0, 8)));
  console.log('\n=== DIFF PAIRS REPORT ===');
  for (const dp of lengthReport.diffPairs) console.log(`  ${dp.name.padEnd(10)} L${dp.layer}  Lp=${String(dp.lpMil).padStart(7)}  Ln=${String(dp.lnMil).padStart(7)}  skew=${String(dp.skewMil).padStart(5)} mil  cpl<=12=${dp.coupledPct}% (avg=${dp.avgSepMil}, max=${dp.maxSepMil})  vias=${dp.viasP}/${dp.viasN}`);
  console.log('\n=== BYTE LANES REPORT ===');
  for (const bl of lengthReport.byteLanes) console.log(`  ${bl.shortName.padEnd(6)} (${bl.name}) L${bl.layer} sameLayer=${bl.allSameLayer} (${bl.primaryLayerPct}%) maxVias=${bl.maxViasPerNet}  min=${bl.minMil}  max=${bl.maxMil}  dqs=${bl.dqsAvgMil}  spread=${bl.spreadMil} mil  pass25=${bl.pass25Mil}`);

  fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify({
    generatedAt: new Date().toISOString(), sourceSnapshot: SNAPSHOT_PATH,
    summary: { ddrNetCount: ddrNets.length, lineCount: finalLines.length, viaCount: finalVias.length, offlineAuditOk: audit.ok, offlineErrorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])) },
    lengthReport, lines: finalLines, vias: finalVias
  }, null, 2));
  console.log(`\n[ddr-exp-router --finish-r5] Wrote ${PATCH_OUT_PATH}`);
  if (!audit.ok) process.exitCode = 1;
}

if (process.argv.includes('--finish-r5')) finishRound5();
else if (process.argv.includes('--round5') || process.argv.includes('--round5-addr')) runRound5();
else if (process.argv.includes('--polish')) polishExistingPatch();
else main();
