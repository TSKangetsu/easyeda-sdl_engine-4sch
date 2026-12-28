import fs from 'fs';
import path from 'path';
import { PcbRouter } from '../../compiler/pcb-router.js';

const SNAPSHOT_PATH = path.resolve('pcb-layout/test/ddr-exp/board-state-clean.json');
const PATCH_OUT_PATH = path.resolve('pcb-layout/test/ddr-exp/ddr-route-patch.json');
const CK_PRE_TUNE_8L = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/pre-tune-8l.json';

// AcroPi_B V1.3 8-layer production craft rules (#23):
// L1: Top | L15: GND2 | L16: SIG3 | L17: VCC4 | L18: GND5 | L19: SIG6 | L20: VCC7 | L2: Bottom
// PcbRouter uses a compact layer index bitmask; only the 4 routable signal layers are passed to PcbRouter
// (all 4 plane layers L15/L17/L18/L20 remain 100% track-free!)
const ALL_LAYERS_8L = [1, 16, 19, 2];
const PLANE_LAYERS_8L = new Set([15, 17, 18, 20]);
const MICRO_HOLE = 5.91; // 0.150 mm (6 mil)
const MICRO_DIA = 9.84;  // 0.250 mm (10 mil)
const DIFF_WIDTH = 4.0;  // 0.1016 mm
const SIG_WIDTH = 3.55;  // 0.090 mm (AcroPi_B 3.5 mil inner stripline)

// U1 & U19 BGA projection footprints (strict L2 Bottom decap keepout!)
const BGA_DECAP_KEEPOUTS = [
  { name: 'U1',  minX: 1375, maxX: 1986, minY: 1365, maxY: 1966 },
  { name: 'U19', minX: 1263, maxX: 1864, minY: 784,  maxY: 1220 }
];

const BYTE_GROUPS = [
  {
    name: 'LPDDR4_DQA_00-07', shortName: 'Byte0', layer: 16, // SIG3
    dqs: { name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N' },
    nets: ['DDR_DQ0', 'DDR_DQ1', 'DDR_DQ2', 'DDR_DQ3', 'DDR_DQ4', 'DDR_DQ5', 'DDR_DQ6', 'DDR_DQ7', 'DDR_DM0', 'DDR_DQS0P', 'DDR_DQS0N']
  },
  {
    name: 'LPDDR4_DQA_08-15', shortName: 'Byte1', layer: 19, // SIG6
    dqs: { name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N' },
    nets: ['DDR_DQ8', 'DDR_DQ9', 'DDR_DQ10', 'DDR_DQ11', 'DDR_DQ12', 'DDR_DQ13', 'DDR_DQ14', 'DDR_DQ15', 'DDR_DM1', 'DDR_DQS1P', 'DDR_DQS1N']
  },
  {
    name: 'LPDDR4_DQB_00-07', shortName: 'Byte2', layer: 16, // SIG3
    dqs: { name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N' },
    nets: ['DDR_DQ16', 'DDR_DQ17', 'DDR_DQ18', 'DDR_DQ19', 'DDR_DQ20', 'DDR_DQ21', 'DDR_DQ22', 'DDR_DQ23', 'DDR_DM2', 'DDR_DQS2P', 'DDR_DQS2N']
  },
  {
    name: 'LPDDR4_DQB_08-15', shortName: 'Byte3', layer: 19, // SIG6
    dqs: { name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N' },
    nets: ['DDR_DQ24', 'DDR_DQ25', 'DDR_DQ26', 'DDR_DQ27', 'DDR_DQ28', 'DDR_DQ29', 'DDR_DQ30', 'DDR_DQ31', 'DDR_DM3', 'DDR_DQS3P', 'DDR_DQS3N']
  }
];

const CA_A_NETS = ['DDR_A0', 'DDR_A2', 'DDR_A6', 'DDR_A7', 'DDR_A8', 'DDR_A9', 'DDR_A11', 'DDR_A12', 'DDR_A13', 'DDR_BA0', 'DDR_BG0'];
const CA_B_NETS = ['DDR_A1', 'DDR_A3', 'DDR_A5', 'DDR_A14', 'DDR_A15', 'DDR_A16', 'DDR_ACTN', 'DDR_BA1', 'DDR_CKE', 'DDR_CS0N', 'DDR_ODT0', 'DDR_RESETn'];

// Round 8 Keep-In Box: U1+U19 union pad box [1294.3..1960.9, 833.8..1940.9] + <= 95 mil margin on ALL 4 sides!
const KEEP_IN_8L = { minX: 1200, maxX: 2055, minY: 740, maxY: 2035 };

// All 6 LPDDR4 Dual-Channel Differential Pairs (halfSep=4.0 -> 8.0 mil center pitch, 4.0 mil edge gap >= 3.50 mil!)
const DIFF_PAIRS = [
  {
    name: 'DDR_CK_A', p: 'DDR_A4', n: 'DDR_A10', layer: 16, halfSep: 4.0, flipSign: 1, dir: -1,
    centerline: [[1400, 1618], [1340, 1558], [1340, 1695], [1328, 1707], [1232, 1707], [1220, 1695], [1220, 1392], [1232, 1380], [1380, 1380], [1400, 1360], [1400, 1308], [1491, 1217]]
  },
  {
    name: 'DDR_CK_B', p: 'DDR_CLKP', n: 'DDR_CLKN', layer: 16, halfSep: 4.0, flipSign: 1, dir: 1,
    centerline: [
      [1521, 1388], [1521, 1216], [1527, 1210], [1535, 1210], [1541, 1216],
      [1541, 1372], [1547, 1378], [1555, 1378], [1561, 1372],
      [1561, 1216], [1567, 1210], [1575, 1210], [1581, 1216],
      [1581, 1372], [1587, 1378], [1595, 1378], [1601, 1372],
      [1601, 1216], [1607, 1210], [1615, 1210], [1621, 1216],
      [1621, 1372], [1627, 1378], [1635, 1378], [1641, 1372],
      [1641, 1214], [1619, 1192]
    ]
  },
  {
    name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N', layer: 16, halfSep: 4.0, flipSign: 1, dir: 1,
    centerline: [[1848, 1375], [1848, 905]]
  },
  {
    name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N', layer: 16, halfSep: 4.0, flipSign: 1, dir: 1,
    centerline: [[1792, 1475], [1858, 1475], [1878, 1455], [1878, 825], [1858, 805], [1388, 805]]
  },
  {
    name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N', layer: 19, halfSep: 4.0, flipSign: -1, dir: -1,
    centerline: [[1556, 1380], [1556, 1350], [1496, 1290], [1315, 1290], [1315, 1234], [1327, 1222], [1376, 1222]]
  },
  {
    name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N', layer: 19, halfSep: 4.0, flipSign: -1, dir: -1,
    centerline: [[1408, 1462], [1265, 1319], [1265, 1050], [1305, 1010], [1705, 1010]]
  }
];

const r2 = v => Math.round(v * 100) / 100;
const isPwrGndNet = n => /^(GND|VCC|VDD|VCCA|VDDA)/i.test(n || '');

function createRouter8L(board, allowedLayers, { step = 1.5, trackWidth = SIG_WIDTH, minClearance = 3.72 } = {}) {
  const forbid = ALL_LAYERS_8L.filter(l => !allowedLayers.includes(l));
  return new PcbRouter({
    boardWidth: board.width || 3400,
    boardHeight: board.height || 2440,
    step,
    layers: ALL_LAYERS_8L,
    forbidPlanarLayers: forbid,
    trackWidth,
    viaHole: MICRO_HOLE,
    viaDia: MICRO_DIA,
    stdViaHole: MICRO_HOLE,
    stdViaDia: MICRO_DIA,
    minClearance,
    pad2TrackMin: 4.15,
    via2TrackMin: 4.15,
    pad2ViaMin: 4.25,
    hole2HoleMin: 10.20,
    hole2TrackMin: 6.18,
    viaPenalty: 55,
    margin: 40
  });
}

function buildUniformBgaFanout8L(snapshot, ddrNets, skipViaNets = new Set()) {
  const ddrSet = new Set(ddrNets);
  const fanoutVias = [];
  const fanoutLines = [];
  const reservedPwrVias = [];
  const viaByCompNet = { U1: new Map(), U19: new Map() };

  for (const p of snapshot.pads) {
    if (p.des !== 'U1' && p.des !== 'U19') continue;
    const isDdr = ddrSet.has(p.net);
    const isPwr = !isDdr && isPwrGndNet(p.net);
    if (!isDdr && !isPwr) continue;
    if (isDdr && skipViaNets.has(p.net)) continue; // Routed directly on L1 Top (0 vias!)
    const dx = -12.8;
    // U19 northmost row (Y>=1180, Power/GND) fans NORTH (+15.75) so Y=1153.7 outer DDR row is 100% open for L1 Top 0-via direct routing!
    const dy = p.des === 'U1' ? -12.8 : (p.y >= 1180 && (p.x < 1500 || p.x > 1660) ? 15.75 : -15.75);
    const vx = r2(p.x + dx);
    const vy = r2(p.y + dy);

    if (isPwr) {
      // Virtual Power/GND fanout reservation (loaded as obstacle ONLY, NOT emitted in patch!)
      reservedPwrVias.push({ net: '__PWR_GND_RSV__', origNet: p.net, des: p.des, pNum: p.pNum, x: vx, y: vy, hole: MICRO_HOLE, dia: MICRO_DIA });
      continue;
    }

    const v = { net: p.net, x: vx, y: vy, hole: MICRO_HOLE, dia: MICRO_DIA };
    fanoutVias.push(v);
    viaByCompNet[p.des].set(p.net, v);

    const w = DIFF_PAIRS.some(d => d.p === p.net || d.n === p.net) ? DIFF_WIDTH : SIG_WIDTH;
    if (p.des === 'U1') {
      fanoutLines.push({ net: p.net, layer: 1, sx: r2(p.x), sy: r2(p.y), ex: vx, ey: vy, w });
    } else {
      // U19: pure 135° dogbone (45° diagonal -12.8,-12.8 + vertical 0,-2.95)
      const mx = r2(p.x - 12.8), my = r2(p.y - 12.8);
      fanoutLines.push({ net: p.net, layer: 1, sx: r2(p.x), sy: r2(p.y), ex: mx, ey: my, w });
      fanoutLines.push({ net: p.net, layer: 1, sx: mx, sy: my, ex: vx, ey: vy, w });
    }
  }
  return { fanoutVias, fanoutLines, reservedPwrVias, viaByCompNet };
}

function sanitize45Segments(segs, router = null) {
  const out = [];
  for (const s of segs) {
    const dx = s.ex - s.sx, dy = s.ey - s.sy;
    const adx = Math.abs(dx), ady = Math.abs(dy);
    if (Math.hypot(dx, dy) < 0.18) continue;
    if (adx <= 0.08 || ady <= 0.08 || Math.abs(adx - ady) <= 0.08) {
      out.push({ ...s, sx: r2(s.sx), sy: r2(s.sy), ex: r2(s.ex), ey: r2(s.ey) });
    } else {
      const diag = Math.min(adx, ady);
      const opt1 = [[r2(s.sx), r2(s.sy)], [r2(s.sx + Math.sign(dx) * diag), r2(s.sy + Math.sign(dy) * diag)], [r2(s.ex), r2(s.ey)]];
      const opt2 = [[r2(s.sx), r2(s.sy)], adx > ady ? [r2(s.ex - Math.sign(dx) * diag), r2(s.sy)] : [r2(s.sx), r2(s.ey - Math.sign(dy) * diag)], [r2(s.ex), r2(s.ey)]];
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
  for (const l of lines) { const k = `${l.net}|${l.layer}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push({ ...l }); }
  const isRepSafe = (rep) => !router || rep.every(s => Math.hypot(s.ex - s.sx, s.ey - s.sy) < 0.2 || router.isContinuousSegSafe(router.getNetId(s.net), s.layer, s.sx, s.sy, s.ex, s.ey, s.w));
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    if (k.endsWith('|1')) { result.push(...segs); continue; }
    let changed = true, guard = 0;
    while (changed && guard++ < 8) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const a = segs[i], la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
        if (la < 0.2) { segs.splice(i, 1); changed = true; break; }
        for (let j = i + 1; j < segs.length; j++) {
          const b = segs[j], lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
          if (lb < 0.2) { segs.splice(j, 1); changed = true; break; }
          let ax0, ay0, bx0, by0, vx, vy, shared = false;
          if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.3) { vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.ex; by0 = b.ey; shared = true; }
          else if (Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.3) { vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.sx; by0 = b.sy; shared = true; }
          else if (Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.3) { vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.ex; by0 = b.ey; shared = true; }
          else if (Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.3) { vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.sx; by0 = b.sy; shared = true; }
          if (!shared) continue;
          const vaX = (ax0 - vx) / la, vaY = (ay0 - vy) / la, vbX = (bx0 - vx) / lb, vbY = (by0 - vy) / lb;
          if (vaX * vbX + vaY * vbY > 0.05) {
            if (Math.min(la, lb) <= 8.0) {
              const rep = sanitize45Segments([{ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: bx0, ey: by0, w: Math.min(a.w, b.w) }], router);
              if (isRepSafe(rep)) { segs.splice(j, 1); segs.splice(i, 1, ...rep); changed = true; break; }
            } else {
              const trim = Math.min(3.5, la * 0.3, lb * 0.3);
              const nxA = r2(vx + vaX * trim), nyA = r2(vy + vaY * trim), nxB = r2(vx + vbX * trim), nyB = r2(vy + vbY * trim);
              const rep = [
                { net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: nxA, ey: nyA, w: a.w },
                ...sanitize45Segments([{ net: a.net, layer: a.layer, sx: nxA, sy: nyA, ex: nxB, ey: nyB, w: Math.min(a.w, b.w) }], router),
                { net: b.net, layer: b.layer, sx: nxB, sy: nyB, ex: bx0, ey: by0, w: b.w }
              ];
              if (isRepSafe(rep)) { segs.splice(j, 1); segs.splice(i, 1, ...rep); changed = true; break; }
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

function miterRightAngles45(lines, router = null) {
  const byKey = new Map();
  for (const l of lines) { const k = `${l.net}|${l.layer}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push({ ...l }); }
  const isSafe = (net, layer, sx, sy, ex, ey, w) => !router || router.isContinuousSegSafe(router.getNetId(net), layer, sx, sy, ex, ey, w);
  const result = [];
  for (const [k, segs] of byKey.entries()) {
    if (k.endsWith('|1')) { result.push(...segs); continue; }
    let changed = true, guard = 0;
    while (changed && guard++ < 400) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const a = segs[i], la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
        if (la < 0.2) continue;
        for (let j = i + 1; j < segs.length; j++) {
          const b = segs[j], lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
          if (lb < 0.2) continue;
          let ax0, ay0, bx0, by0, vx, vy, shared = false;
          if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.12) { vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.ex; by0 = b.ey; shared = true; }
          else if (Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.12) { vx = a.sx; vy = a.sy; ax0 = a.ex; ay0 = a.ey; bx0 = b.sx; by0 = b.sy; shared = true; }
          else if (Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.12) { vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.ex; by0 = b.ey; shared = true; }
          else if (Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.12) { vx = a.ex; vy = a.ey; ax0 = a.sx; ay0 = a.sy; bx0 = b.sx; by0 = b.sy; shared = true; }
          if (!shared) continue;
          const vaX = (ax0 - vx) / la, vaY = (ay0 - vy) / la, vbX = (bx0 - vx) / lb, vbY = (by0 - vy) / lb;
          if (Math.abs(vaX * vbX + vaY * vbY) <= 0.12) {
            const minL = Math.min(la, lb), maxC = minL * 0.45;
            const cands = [5.0, 4.0, 3.0, 2.2, 1.5, 1.0, 0.72, 0.55].filter(c => c <= maxC + 1e-3).map(c => Math.min(c, maxC));
            if (cands.length === 0 && maxC >= 0.20) cands.push(maxC);
            let placed = false;
            for (const c of cands) {
              const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
              const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
              if (Math.hypot(pBx - pAx, pBy - pAy) < 0.20) continue;
              if (!isSafe(a.net, a.layer, pAx, pAy, pBx, pBy, Math.min(a.w, b.w))) continue;
              const rep = [];
              if (Math.hypot(pAx - ax0, pAy - ay0) >= 0.18) rep.push({ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: pAx, ey: pAy, w: a.w });
              rep.push({ net: a.net, layer: a.layer, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: Math.min(a.w, b.w) });
              if (Math.hypot(bx0 - pBx, by0 - pBy) >= 0.18) rep.push({ net: b.net, layer: b.layer, sx: pBx, sy: pBy, ex: bx0, ey: by0, w: b.w });
              segs.splice(j, 1); segs.splice(i, 1, ...rep);
              changed = true; placed = true; break;
            }
            if (!placed && minL <= 0.55) {
              const br = sanitize45Segments([{ net: a.net, layer: a.layer, sx: ax0, sy: ay0, ex: bx0, ey: by0, w: Math.min(a.w, b.w) }], router);
              if (br.length > 0 && br.every(s => isSafe(a.net, a.layer, s.sx, s.sy, s.ex, s.ey, s.w))) {
                segs.splice(j, 1); segs.splice(i, 1, ...br); changed = true; placed = true;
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

function buildOffset45Polyline(centerPts, offset) {
  const segDirs = [];
  for (let i = 0; i < centerPts.length - 1; i++) {
    const dx = centerPts[i + 1][0] - centerPts[i][0];
    const dy = centerPts[i + 1][1] - centerPts[i][1];
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    segDirs.push({ sx: centerPts[i][0], sy: centerPts[i][1], ex: centerPts[i + 1][0], ey: centerPts[i + 1][1], ux: dx / len, uy: dy / len, nx: -dy / len, ny: dx / len });
  }
  if (segDirs.length === 0) return [];
  const pts = [[r2(segDirs[0].sx + segDirs[0].nx * offset), r2(segDirs[0].sy + segDirs[0].ny * offset)]];
  for (let i = 0; i < segDirs.length - 1; i++) {
    const a = segDirs[i], b = segDirs[i + 1];
    const p1x = a.sx + a.nx * offset, p1y = a.sy + a.ny * offset;
    const p2x = b.sx + b.nx * offset, p2y = b.sy + b.ny * offset;
    const det = a.ux * (-b.uy) - a.uy * (-b.ux);
    if (Math.abs(det) < 1e-6) pts.push([r2(a.ex + a.nx * offset), r2(a.ey + a.ny * offset)]);
    else {
      const t = ((p2x - p1x) * (-b.uy) - (p2y - p1y) * (-b.ux)) / det;
      pts.push([r2(p1x + a.ux * t), r2(p1y + a.uy * t)]);
    }
  }
  const last = segDirs[segDirs.length - 1];
  pts.push([r2(last.ex + last.nx * offset), r2(last.ey + last.ny * offset)]);
  return pts;
}

function routeCompactTightDiffPair8L(snapshot, allLines, allVias, reservedPwrVias, dp, pS, pE, nS, nE, bounds) {
  const halfSep = dp.halfSep || 4.0;
  const sgn = dp.flipSign || 1;
  const pPts = buildOffset45Polyline(dp.centerline, sgn * halfSep);
  const nPts = buildOffset45Polyline(dp.centerline, -sgn * halfSep);
  const pTrunk = [], nTrunk = [];
  for (let i = 0; i < pPts.length - 1; i++) pTrunk.push({ net: dp.p, layer: dp.layer, sx: pPts[i][0], sy: pPts[i][1], ex: pPts[i + 1][0], ey: pPts[i + 1][1], w: DIFF_WIDTH });
  for (let i = 0; i < nPts.length - 1; i++) nTrunk.push({ net: dp.n, layer: dp.layer, sx: nPts[i][0], sy: nPts[i][1], ex: nPts[i + 1][0], ey: nPts[i + 1][1], w: DIFF_WIDTH });

  const allObstaclesVias = [...allVias, ...reservedPwrVias];
  const chk = createRouter8L(snapshot.board, [dp.layer], { step: 1.0, trackWidth: DIFF_WIDTH, minClearance: 3.72 });
  chk.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: allObstaclesVias });
  for (const s of pTrunk) if (!chk.isContinuousSegSafe(chk.getNetId(dp.p), dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) return { ok: false, reason: `TRUNK_P_COLLISION (${s.sx},${s.sy})->(${s.ex},${s.ey})` };
  for (const s of nTrunk) if (!chk.isContinuousSegSafe(chk.getNetId(dp.n), dp.layer, s.sx, s.sy, s.ex, s.ey, DIFF_WIDTH)) return { ok: false, reason: `TRUNK_N_COLLISION (${s.sx},${s.sy})->(${s.ex},${s.ey})` };

  const routeEntry = (net, viaPt, trunkEndPt, trunkSegs, extraLines) => {
    const r = createRouter8L(snapshot.board, [dp.layer], { step: 1.0, trackWidth: DIFF_WIDTH, minClearance: 3.70 });
    const clippedWall = [];
    for (const ts of trunkSegs) {
      const len = Math.hypot(ts.ex - ts.sx, ts.ey - ts.sy);
      const dS = Math.hypot(ts.sx - trunkEndPt[0], ts.sy - trunkEndPt[1]);
      const dE = Math.hypot(ts.ex - trunkEndPt[0], ts.ey - trunkEndPt[1]);
      if (dS < 1.0 && len > 16) clippedWall.push({ ...ts, net: '__TRUNK_WALL__', sx: r2(ts.sx + (ts.ex - ts.sx) * (15 / len)), sy: r2(ts.sy + (ts.ey - ts.sy) * (15 / len)) });
      else if (dE < 1.0 && len > 16) clippedWall.push({ ...ts, net: '__TRUNK_WALL__', ex: r2(ts.ex + (ts.sx - ts.ex) * (15 / len)), ey: r2(ts.ey + (ts.sy - ts.ey) * (15 / len)) });
      else if (dS >= 1.0 && dE >= 1.0) clippedWall.push({ ...ts, net: '__TRUNK_WALL__' });
    }
    r.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...allLines, ...extraLines, ...clippedWall], vias: allObstaclesVias });
    const tSeg = trunkSegs.find(ts => Math.hypot(ts.sx - trunkEndPt[0], ts.sy - trunkEndPt[1]) < 1.0 || Math.hypot(ts.ex - trunkEndPt[0], ts.ey - trunkEndPt[1]) < 1.0);
    if (tSeg) {
      const len = Math.hypot(tSeg.ex - tSeg.sx, tSeg.ey - tSeg.sy) || 1;
      const dx = Math.hypot(tSeg.sx - trunkEndPt[0], tSeg.sy - trunkEndPt[1]) < 1.0 ? (tSeg.ex - tSeg.sx) / len : (tSeg.sx - tSeg.ex) / len;
      const dy = Math.hypot(tSeg.sx - trunkEndPt[0], tSeg.sy - trunkEndPt[1]) < 1.0 ? (tSeg.ey - tSeg.sy) / len : (tSeg.sy - tSeg.ey) / len;
      r.addLineObstacle({ net, layer: dp.layer, sx: trunkEndPt[0], sy: trunkEndPt[1], ex: r2(trunkEndPt[0] + dx * 0.4), ey: r2(trunkEndPt[1] + dy * 0.4), w: DIFF_WIDTH });
    }
    const res = r.routeOneConnection(net, viaPt.x, viaPt.y, trunkEndPt[0], trunkEndPt[1], 1600000, {
      trackWidth: DIFF_WIDTH, preferredLayers: [dp.layer], ddrBounds: bounds
    });
    if (!res || res.vias.length > 0) return null;
    return miterRightAngles45(sanitize45Segments(res.segments, r), r);
  };

  const pTop = routeEntry(dp.p, pS, pPts[0], pTrunk, [...nTrunk]);
  if (!pTop) return { ok: false, reason: 'P_TOP_FAIL' };
  const nTop = routeEntry(dp.n, nS, nPts[0], nTrunk, [...pTrunk, ...pTop]);
  if (!nTop) return { ok: false, reason: 'N_TOP_FAIL' };
  const pBot = routeEntry(dp.p, pE, pPts[pPts.length - 1], pTrunk, [...nTrunk, ...pTop, ...nTop]);
  if (!pBot) return { ok: false, reason: 'P_BOT_FAIL' };
  const nBot = routeEntry(dp.n, nE, nPts[nPts.length - 1], nTrunk, [...pTrunk, ...pTop, ...nTop, ...pBot]);
  if (!nBot) return { ok: false, reason: 'N_BOT_FAIL' };

  return { ok: true, segments: [...pTrunk, ...nTrunk, ...pTop, ...nTop, ...pBot, ...nBot] };
}

function measureDiffPairCoupling(lines, dp) {
  const pSegs = lines.filter(l => l.net === dp.p && l.layer === dp.layer);
  const nSegs = lines.filter(l => l.net === dp.n && l.layer === dp.layer);
  let samples = 0, coupled12 = 0, sumD = 0, maxD = 0;
  for (const s of pSegs) {
    const len = Math.hypot(s.ex - s.sx, s.ey - s.sy);
    const steps = Math.max(1, Math.floor(len / 4));
    for (let k = 0; k <= steps; k++) {
      const px = s.sx + (s.ex - s.sx) * (k / steps), py = s.sy + (s.ey - s.sy) * (k / steps);
      let best = Infinity;
      for (const ns of nSegs) {
        const d = Math.sqrt(PcbRouter.ptSegDistSq(px, py, ns.sx, ns.sy, ns.ex, ns.ey));
        if (d < best) best = d;
      }
      if (best < Infinity) { samples++; sumD += best; if (best > maxD) maxD = best; if (best <= 12.0) coupled12++; }
    }
  }
  return { coupledPct: samples ? r2(100 * coupled12 / samples) : 0, avgSepMil: samples ? r2(sumD / samples) : 0, maxSepMil: r2(maxD) };
}

function tuneNetLength45(router, net, netLines, layer, deficitMil, b = 3.0) {
  if (deficitMil <= 1.0 || layer === 2) return netLines; // NEVER add L2 serpentines!
  let segs = netLines.map(s => ({ ...s }));
  const nid = router.getNetId(net);
  let rem = deficitMil;
  const maxWavesPerSeg = 24;
  // Helper: strict same-net self-clearance (>= 3.65 mil edge-to-edge) to guarantee SAME_NET_SELF_CROSSINGS === 0!
  const isSelfClear = (outSegs, origSeg) => {
    const innerThrSq = 0.04; // wave itself is monotonic by construction; forbid any exact self-crossing!
    const outerThrSq = (origSeg.w + 3.2) ** 2;
    // 1. Check non-adjacent segments within outSegs itself (j >= i + 3 skips the 45° bevel-bridged corner pair!)
    for (let i = 0; i < outSegs.length; i++) {
      for (let j = i + 3; j < outSegs.length; j++) {
        const a = outSegs[i], b2 = outSegs[j];
        if (PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, b2.sx, b2.sy, b2.ex, b2.ey) < innerThrSq) return false;
      }
    }
    // 2. Check every NEW displaced segment (1..outSegs.length-2) against all OTHER same-layer segments of the same net
    for (const o of segs) {
      if (o === origSeg || o.layer !== layer) continue;
      const alreadyNear = PcbRouter.segSegDistSq(origSeg.sx, origSeg.sy, origSeg.ex, origSeg.ey, o.sx, o.sy, o.ex, o.ey) < outerThrSq;
      const thr = alreadyNear ? 0.04 : outerThrSq;
      for (let i = 1; i < outSegs.length - 1; i++) {
        const a = outSegs[i];
        if (PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, o.sx, o.sy, o.ex, o.ey) < thr) return false;
      }
    }
    return true;
  };
  for (let pass = 0; pass < 3 && rem > 1.5; pass++) {
    const cands = segs.map((s, idx) => ({ s, idx, len: Math.hypot(s.ex - s.sx, s.ey - s.sy) }))
      .filter(x => x.s.layer === layer && x.len >= 4 * b + 6 && (Math.abs(x.s.ex - x.s.sx) < 0.05 || Math.abs(x.s.ey - x.s.sy) < 0.05))
      .sort((a, b2) => b2.len - a.len);
    let progressed = false;
    for (const c of cands) {
      if (rem <= 1.5) break;
      const seg = c.s;
      const isV = Math.abs(seg.ex - seg.sx) < 0.05;
      const len = c.len;
      const waveSpan = 4 * b + 2.0;
      const nMax = Math.min(maxWavesPerSeg, Math.floor((len - 4.0) / (waveSpan + 2.0)));
      if (nMax < 1) continue;
      for (const dir of [1, -1]) {
        let bestAdd = 0, bestOut = null;
        for (let nw = nMax; nw >= 1; nw--) {
          const perWave = rem / nw;
          const H = r2(Math.min(48, Math.max(2.0, (perWave - 4 * b * (Math.SQRT2 - 1)) / 2)));
          const gain = nw * (2 * H + 4 * b * (Math.SQRT2 - 1));
          if (gain < 1.5 || gain > rem + 12) continue;
          const pts = [[seg.sx, seg.sy]];
          const stepAlong = (len - 4.0) / nw;
          const sgnAlong = isV ? Math.sign(seg.ey - seg.sy) : Math.sign(seg.ex - seg.sx);
          for (let k = 0; k < nw; k++) {
            const p0 = 2.0 + k * stepAlong;
            const dSign = (k % 2 === 0 ? dir : -dir);
            const push = H + 2 * b;
            const addPt = (along, perp) => isV ? [r2(seg.sx + dSign * perp), r2(seg.sy + sgnAlong * along)] : [r2(seg.sx + sgnAlong * along), r2(seg.sy + dSign * perp)];
            pts.push(
              addPt(p0, 0), addPt(p0 + b, b), addPt(p0 + b, push - b),
              addPt(p0 + 2 * b, push), addPt(p0 + 2 * b + 2.0, push),
              addPt(p0 + 3 * b + 2.0, push - b), addPt(p0 + 3 * b + 2.0, b), addPt(p0 + 4 * b + 2.0, 0)
            );
          }
          pts.push([seg.ex, seg.ey]);
          const out = [];
          for (let k = 0; k < pts.length - 1; k++) {
            if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.25)
              out.push({ net: seg.net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
          }
          if (out.every(o =>
            o.sx >= KEEP_IN_8L.minX + 3 && o.sx <= KEEP_IN_8L.maxX - 3 && o.ex >= KEEP_IN_8L.minX + 3 && o.ex <= KEEP_IN_8L.maxX - 3 &&
            o.sy >= KEEP_IN_8L.minY + 3 && o.sy <= KEEP_IN_8L.maxY - 3 && o.ey >= KEEP_IN_8L.minY + 3 && o.ey <= KEEP_IN_8L.maxY - 3 &&
            router.isContinuousSegSafe(nid, layer, o.sx, o.sy, o.ex, o.ey, o.w)
          ) && isSelfClear(out, seg)) {
            bestAdd = gain; bestOut = out; break;
          }
        }
        if (bestOut) {
          segs.splice(c.idx, 1, ...bestOut);
          for (const o of bestOut) router.addLineObstacle(o);
          rem -= bestAdd;
          progressed = true;
          break;
        }
      }
      if (progressed) break;
    }
    if (!progressed) break;
  }
  return segs;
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
      const k1 = `${Math.round(s.sx * 2)},${Math.round(s.sy * 2)}`, k2 = `${Math.round(s.ex * 2)},${Math.round(s.ey * 2)}`;
      if (!map.has(k1)) map.set(k1, []); map.get(k1).push({ vx: (s.ex - s.sx) / l, vy: (s.ey - s.sy) / l, s });
      if (!map.has(k2)) map.set(k2, []); map.get(k2).push({ vx: (s.sx - s.ex) / l, vy: (s.sy - s.ey) / l, s });
    }
    for (const [bk, vs] of map.entries()) {
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
        if (Math.abs(vs[i].vx * vs[j].vx + vs[i].vy * vs[j].vy) <= 0.09) {
          bucket90++; bucket90List.push({ k, bk, a: vs[i].s, b: vs[j].s });
        }
      }
    }
  }
  return { bucket90, micro, bucket90List };
}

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
      const [net, lyrStr] = item.k.split('|'); const lyr = Number(lyrStr);
      const a = item.a, b = item.b;
      const idxA = segs.indexOf(a), idxB = segs.indexOf(b);
      if (idxA < 0 || idxB < 0) continue;
      const pairs = [
        { ax: a.sx, ay: a.sy, ax0: a.ex, ay0: a.ey, bx: b.sx, by: b.sy, bx0: b.ex, by0: b.ey },
        { ax: a.sx, ay: a.sy, ax0: a.ex, ay0: a.ey, bx: b.ex, by: b.ey, bx0: b.sx, by0: b.sy },
        { ax: a.ex, ay: a.ey, ax0: a.sx, ay0: a.sy, bx: b.sx, by: b.sy, bx0: b.ex, by0: b.ey },
        { ax: a.ex, ay: a.ey, ax0: a.sx, ay0: a.sy, bx: b.ex, by: b.ey, bx0: b.sx, by0: b.sy }
      ].map(p => ({ ...p, d: Math.hypot(p.ax - p.bx, p.ay - p.by) })).sort((u, v) => u.d - v.d);
      const best = pairs[0];
      const la = Math.hypot(best.ax0 - best.ax, best.ay0 - best.ay), lb = Math.hypot(best.bx0 - best.bx, best.by0 - best.by);
      if (la < 0.25 || lb < 0.25) continue;
      const vaX = (best.ax0 - best.ax) / la, vaY = (best.ay0 - best.ay) / la;
      const vbX = (best.bx0 - best.bx) / lb, vbY = (best.by0 - best.by) / lb;
      const idxD = segs.findIndex((s, idx) => idx !== idxA && idx !== idxB && s.net === net && s.layer === lyr && (
        (Math.hypot(s.sx - best.ax, s.sy - best.ay) < 0.12 && Math.hypot(s.ex - best.bx, s.ey - best.by) < 0.12) ||
        (Math.hypot(s.ex - best.ax, s.ey - best.ay) < 0.12 && Math.hypot(s.sx - best.bx, s.sy - best.by) < 0.12)
      ));
      const det = vaX * (-vbY) - vaY * (-vbX);
      if (Math.abs(det) < 0.5) continue;
      const tA = ((best.bx - best.ax) * (-vbY) - (best.by - best.ay) * (-vbX)) / det;
      const vx = r2(best.ax + vaX * tA), vy = r2(best.ay + vaY * tA);
      const totA = Math.hypot(best.ax0 - vx, best.ay0 - vy), totB = Math.hypot(best.bx0 - vx, best.by0 - vy);
      const cands = [1.5, 1.1, 0.85, 0.72, 0.60, 0.52, Math.min(totA, totB)].filter(c => c >= 0.48 && c <= Math.min(totA, totB) + 0.01);
      for (const c of cands) {
        const pAx = r2(vx + vaX * c), pAy = r2(vy + vaY * c);
        const pBx = r2(vx + vbX * c), pBy = r2(vy + vbY * c);
        if (`${Math.round(pAx * 2)},${Math.round(pAy * 2)}` === `${Math.round(pBx * 2)},${Math.round(pBy * 2)}`) continue;
        if (!isSafe(net, lyr, pAx, pAy, pBx, pBy, Math.min(a.w, b.w))) continue;
        const rm = [idxA, idxB]; if (idxD >= 0) rm.push(idxD); rm.sort((u, v) => v - u);
        for (const rIdx of rm) segs.splice(rIdx, 1);
        if (Math.hypot(pAx - best.ax0, pAy - best.ay0) >= 0.22) segs.push({ net, layer: lyr, sx: best.ax0, sy: best.ay0, ex: pAx, ey: pAy, w: a.w });
        segs.push({ net, layer: lyr, sx: pAx, sy: pAy, ex: pBx, ey: pBy, w: Math.min(a.w, b.w) });
        if (Math.hypot(best.bx0 - pBx, best.by0 - pBy) >= 0.22) segs.push({ net, layer: lyr, sx: pBx, sy: pBy, ex: best.bx0, ey: best.by0, w: b.w });
        touched.add(item.k); fixedAny = true; break;
      }
      if (!touched.has(item.k) && Math.min(la, lb) <= 0.45) {
        const br = sanitize45Segments([{ net, layer: lyr, sx: best.ax0, sy: best.ay0, ex: best.bx0, ey: best.by0, w: Math.min(a.w, b.w) }], router);
        if (br.length > 0 && br.every(s => isSafe(net, lyr, s.sx, s.sy, s.ex, s.ey, s.w))) {
          const rm = [idxA, idxB]; if (idxD >= 0) rm.push(idxD); rm.sort((u, v) => v - u);
          for (const rIdx of rm) segs.splice(rIdx, 1);
          segs.push(...br); touched.add(item.k); fixedAny = true;
        }
      }
    }
    if (!fixedAny) break;
  }
  return segs;
}

function runOfflineAudit8L(snapshot, lines, vias, reservedPwrVias, ddrNets, fanoutLineKeySet, l1DirectNets = new Set()) {
  const errs = {
    trackToTrack: [], trackToPad: [], trackToVia: [], pwrGndViaConflict: [],
    viaToVia: [], non45: [], acuteAngles: [], rightAngles: [],
    planeLayerViolations: [], l1NonFanoutJumpers: [], l2UnderBga: [],
    sameNetSelfCrossings: [], exactStubs: [], keepInViolations: [],
    danglingStubs: [], disconnected: []
  };
  const allViasCheck = [...vias, ...reservedPwrVias];
  const byLayer = new Map();
  for (const l of lines) {
    if (PLANE_LAYERS_8L.has(l.layer)) errs.planeLayerViolations.push({ net: l.net, layer: l.layer });
    if (l.layer === 1 && !l1DirectNets.has(l.net) && !fanoutLineKeySet.has(`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`)) errs.l1NonFanoutJumpers.push({ net: l.net, sx: l.sx, sy: l.sy, ex: l.ex, ey: l.ey });
    if (l.sx < KEEP_IN_8L.minX - 0.5 || l.sx > KEEP_IN_8L.maxX + 0.5 || l.ex < KEEP_IN_8L.minX - 0.5 || l.ex > KEEP_IN_8L.maxX + 0.5 ||
        l.sy < KEEP_IN_8L.minY - 0.5 || l.sy > KEEP_IN_8L.maxY + 0.5 || l.ey < KEEP_IN_8L.minY - 0.5 || l.ey > KEEP_IN_8L.maxY + 0.5) {
      errs.keepInViolations.push({ net: l.net, layer: l.layer, sx: l.sx, sy: l.sy, ex: l.ex, ey: l.ey });
    }
    if (l.layer === 2) {
      const mx = (l.sx + l.ex) / 2, my = (l.sy + l.ey) / 2;
      if (BGA_DECAP_KEEPOUTS.some(b => mx >= b.minX && mx <= b.maxX && my >= b.minY && my <= b.maxY)) {
        errs.l2UnderBga.push({ net: l.net, sx: l.sx, sy: l.sy, ex: l.ex, ey: l.ey });
      }
    }
    const dx = Math.abs(l.ex - l.sx), dy = Math.abs(l.ey - l.sy);
    if (dx > 0.12 && dy > 0.12 && Math.abs(dx - dy) > 0.12) errs.non45.push({ net: l.net, layer: l.layer });
    if (!byLayer.has(l.layer)) byLayer.set(l.layer, []);
    byLayer.get(l.layer).push(l);
  }
  // Track-Track (>= 3.50 mil) & Same-Net Self-Crossing (0 crossings!)
  for (const [lyr, segs] of byLayer.entries()) {
    for (let i = 0; i < segs.length; i++) {
      const a = segs[i];
      for (let j = i + 1; j < segs.length; j++) {
        const b = segs[j];
        if (a.net === b.net) {
          if (lyr === 1) continue;
          const shareEnd =
            Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.25 || Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.25 ||
            Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.25 || Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.25;
          if (!shareEnd && PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, b.sx, b.sy, b.ex, b.ey) < 0.04) {
            errs.sameNetSelfCrossings.push({ layer: lyr, net: a.net, a: [a.sx, a.sy, a.ex, a.ey], b: [b.sx, b.sy, b.ex, b.ey] });
          }
          continue;
        }
        const d = Math.sqrt(PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, b.sx, b.sy, b.ex, b.ey)) - a.w / 2 - b.w / 2;
        if (d < 3.48) errs.trackToTrack.push({ layer: lyr, a: a.net, b: b.net, gap: r2(d) });
      }
    }
  }
  // Track-Via (>= 4.00 mil) & Track vs Reserved Power/GND Fanout Via
  for (const l of lines) {
    if (l.layer === 1) continue;
    for (const v of allViasCheck) {
      if (v.net === l.net) continue;
      const d = Math.sqrt(PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey));
      const pg = d - l.w / 2 - v.dia / 2;
      if (pg < 3.98) {
        if (v.net === '__PWR_GND_RSV__') errs.pwrGndViaConflict.push({ net: l.net, layer: l.layer, pwrNet: v.origNet, des: v.des, pNum: v.pNum, gap: r2(pg) });
        else errs.trackToVia.push({ net: l.net, viaNet: v.net, layer: l.layer, gap: r2(pg) });
      }
    }
  }
  // Via-Via (Hole-Hole >= 9.84 mil, Pad-Pad >= 4.00 mil)
  for (let i = 0; i < vias.length; i++) {
    for (let j = i + 1; j < vias.length; j++) {
      const d = Math.hypot(vias[i].x - vias[j].x, vias[i].y - vias[j].y);
      if (d - vias[i].hole / 2 - vias[j].hole / 2 < 9.80 || d - vias[i].dia / 2 - vias[j].dia / 2 < 3.98) {
        errs.viaToVia.push({ a: vias[i].net, b: vias[j].net, d: r2(d) });
      }
    }
    for (const rv of reservedPwrVias) {
      const d = Math.hypot(vias[i].x - rv.x, vias[i].y - rv.y);
      if (d - vias[i].hole / 2 - rv.hole / 2 < 9.80) {
        errs.pwrGndViaConflict.push({ viaNet: vias[i].net, pwrNet: rv.origNet, des: rv.des, pNum: rv.pNum, h2h: r2(d - MICRO_HOLE) });
      }
    }
  }
  // Connectivity + 0.20-mil stubs + exact acute/right angles
  for (const net of ddrNets) {
    const nLines = lines.filter(l => l.net === net);
    const nVias = vias.filter(v => v.net === net);
    const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
    // Point-to-segment BFS connectivity between U1 pad and U19 pad
    if (nPads.length >= 2) {
      const items = [
        ...nPads.map(p => ({ type: 'pad', x: p.x, y: p.y, lyr: p.layer })),
        ...nVias.map(v => ({ type: 'via', x: v.x, y: v.y, dia: v.dia })),
        ...nLines.map(l => ({ type: 'seg', ...l }))
      ];
      const vis = new Uint8Array(items.length);
      const q = [0]; vis[0] = 1;
      while (q.length) {
        const u = q.shift(), a = items[u];
        for (let v = 0; v < items.length; v++) {
          if (vis[v]) continue;
          const b = items[v];
          let conn = false;
          if (a.type === 'seg' && b.type === 'seg' && a.layer === b.layer) {
            const dMin = Math.min(
              PcbRouter.ptSegDistSq(a.sx, a.sy, b.sx, b.sy, b.ex, b.ey),
              PcbRouter.ptSegDistSq(a.ex, a.ey, b.sx, b.sy, b.ex, b.ey),
              PcbRouter.ptSegDistSq(b.sx, b.sy, a.sx, a.sy, a.ex, a.ey),
              PcbRouter.ptSegDistSq(b.ex, b.ey, a.sx, a.sy, a.ex, a.ey)
            );
            conn = dMin <= 0.25 * 0.25;
          } else if (a.type === 'via' && b.type === 'seg') {
            conn = Math.sqrt(PcbRouter.ptSegDistSq(a.x, a.y, b.sx, b.sy, b.ex, b.ey)) <= a.dia / 2 + 0.6;
          } else if (b.type === 'via' && a.type === 'seg') {
            conn = Math.sqrt(PcbRouter.ptSegDistSq(b.x, b.y, a.sx, a.sy, a.ex, a.ey)) <= b.dia / 2 + 0.6;
          } else if (a.type === 'pad' && b.type === 'seg' && a.lyr === b.layer) {
            conn = Math.sqrt(PcbRouter.ptSegDistSq(a.x, a.y, b.sx, b.sy, b.ex, b.ey)) <= 5.8;
          } else if (b.type === 'pad' && a.type === 'seg' && b.lyr === a.layer) {
            conn = Math.sqrt(PcbRouter.ptSegDistSq(b.x, b.y, a.sx, a.sy, a.ex, a.ey)) <= 5.8;
          }
          if (conn) { vis[v] = 1; q.push(v); }
        }
      }
      if (!vis[1]) errs.disconnected.push(net);
    }
    // Strict 0.20-mil openEndedStubs & exact angles
    const byL = new Map();
    for (const l of nLines) { if (!byL.has(l.layer)) byL.set(l.layer, []); byL.get(l.layer).push(l); }
    for (const [lyr, segs] of byL.entries()) {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6);
          const onV = nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.20);
          const onExactEnd = segs.some((o, j) => j !== i && (Math.hypot(x - o.sx, y - o.sy) <= 0.12 || Math.hypot(x - o.ex, y - o.ey) <= 0.12));
          if (!onP && !onV && !onS) errs.danglingStubs.push({ net, layer: lyr, x, y });
          if (lyr !== 1 && !onP && !onV && !onExactEnd) errs.exactStubs.push({ net, layer: lyr, x, y });
        }
        if (lyr === 1) continue;
        const la = Math.hypot(s.ex - s.sx, s.ey - s.sy); if (la < 0.2) continue;
        for (let j = i + 1; j < segs.length; j++) {
          const o = segs[j], lb = Math.hypot(o.ex - o.sx, o.ey - o.sy); if (lb < 0.2) continue;
          let ax0, ay0, bx0, by0, vx, vy, sh = false;
          if (Math.hypot(s.sx - o.sx, s.sy - o.sy) < 0.12) { vx = s.sx; vy = s.sy; ax0 = s.ex; ay0 = s.ey; bx0 = o.ex; by0 = o.ey; sh = true; }
          else if (Math.hypot(s.sx - o.ex, s.sy - o.ey) < 0.12) { vx = s.sx; vy = s.sy; ax0 = s.ex; ay0 = s.ey; bx0 = o.sx; by0 = o.sy; sh = true; }
          else if (Math.hypot(s.ex - o.sx, s.ey - o.sy) < 0.12) { vx = s.ex; vy = s.ey; ax0 = s.sx; ay0 = s.sy; bx0 = o.ex; by0 = o.ey; sh = true; }
          else if (Math.hypot(s.ex - o.ex, s.ey - o.ey) < 0.12) { vx = s.ex; vy = s.ey; ax0 = s.sx; ay0 = s.sy; bx0 = o.sx; by0 = o.sy; sh = true; }
          if (!sh) continue;
          const dot = ((ax0 - vx) / la) * ((bx0 - vx) / lb) + ((ay0 - vy) / la) * ((by0 - vy) / lb);
          if (dot > 0.10) errs.acuteAngles.push({ net, layer: lyr, x: vx, y: vy });
          else if (Math.abs(dot) <= 0.09) errs.rightAngles.push({ net, layer: lyr, x: vx, y: vy });
        }
      }
    }
  }
  const totalErrors = Object.entries(errs).filter(([k]) => k !== 'l2UnderBga').reduce((a, [, b]) => a + b.length, 0);
  return { ok: totalErrors === 0, totalErrors, l2UnderBga: errs.l2UnderBga.length, errors: errs };
}

function computeLengthReport8L(lines, vias, ddrNets) {
  const lenByNet = {};
  const layerCounts = { 1: 0, 2: 0, 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0 };
  for (const l of lines) {
    lenByNet[l.net] = (lenByNet[l.net] || 0) + Math.hypot(l.ex - l.sx, l.ey - l.sy);
    layerCounts[l.layer] = (layerCounts[l.layer] || 0) + 1;
  }
  const diffPairs = DIFF_PAIRS.map(dp => {
    const lp = r2(lenByNet[dp.p] || 0), ln = r2(lenByNet[dp.n] || 0);
    const cpl = measureDiffPairCoupling(lines, dp);
    return {
      name: dp.name, p: dp.p, n: dp.n, layer: dp.layer,
      lpMil: lp, lnMil: ln, skewMil: r2(Math.abs(lp - ln)),
      viasP: vias.filter(v => v.net === dp.p).length, viasN: vias.filter(v => v.net === dp.n).length,
      ...cpl, pass5Mil: Math.abs(lp - ln) <= 5.0
    };
  });
  const byteLanes = BYTE_GROUPS.map(bg => {
    const vals = bg.nets.map(n => lenByNet[n] || 0);
    const minMil = r2(Math.min(...vals)), maxMil = r2(Math.max(...vals));
    const dqsAvgMil = r2(((lenByNet[bg.dqs.p] || 0) + (lenByNet[bg.dqs.n] || 0)) / 2);
    const nonL1 = lines.filter(l => bg.nets.includes(l.net) && l.layer !== 1);
    const primLen = nonL1.filter(l => l.layer === bg.layer).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const totLen = nonL1.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0) || 1;
    const otherInner = nonL1.some(l => l.layer !== bg.layer && l.layer !== 2);
    return {
      name: bg.name, shortName: bg.shortName, layer: bg.layer,
      allSameLayer: !otherInner, primaryLayerPct: r2(100 * primLen / totLen),
      maxViasPerNet: Math.max(...bg.nets.map(n => vias.filter(v => v.net === n).length)),
      minMil, maxMil, dqsAvgMil, spreadMil: r2(maxMil - minMil),
      pass25Mil: (maxMil - minMil) <= 25.0, pass50Mil: (maxMil - minMil) <= 50.0
    };
  });
  const caA = CA_A_NETS.map(n => lenByNet[n] || 0);
  const caB = CA_B_NETS.map(n => lenByNet[n] || 0);
  return {
    layerCounts, diffPairs, byteLanes,
    caA: { ckAvgMil: r2(((lenByNet.DDR_A4 || 0) + (lenByNet.DDR_A10 || 0)) / 2), minMil: r2(Math.min(...caA)), maxMil: r2(Math.max(...caA)), spreadMil: r2(Math.max(...caA) - Math.min(...caA)) },
    caB: { ckAvgMil: r2(((lenByNet.DDR_CLKP || 0) + (lenByNet.DDR_CLKN || 0)) / 2), minMil: r2(Math.min(...caB)), maxMil: r2(Math.max(...caB)), spreadMil: r2(Math.max(...caB) - Math.min(...caB)) }
  };
}

async function main() {
  const t0 = Date.now();
  const snapshot = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const ddrNets = snapshot.ddrSignalNets;
  console.log(`[ddr-exp-router-8l] Loaded ${SNAPSHOT_PATH}: ${snapshot.pads.length} pads, ${ddrNets.length} DDR nets (8L AcroPi_B V1.3)`);

  // Step 1A: Round 8 AcroPi_B-style L1 (Top) Outer-Ring 0-Via Direct Routing!
  //   Test each outer-ring candidate at step=1.0 against ALL OTHER nets' fanout vias/stubs + 266 reservedPwrVias (0 collisions guaranteed!)
  const L1_DIRECT_CANDS = [
    'DDR_DQ14', 'DDR_DQ13', 'DDR_DQ12', 'DDR_DQ15',
    'DDR_A9', 'DDR_A2', 'DDR_A3', 'DDR_ODT0', 'DDR_A5', 'DDR_A15', 'DDR_A7',
    'DDR_DQ31', 'DDR_DQ25', 'DDR_DQ23', 'DDR_DQ20', 'DDR_DQ18', 'DDR_DQ16', 'DDR_DQ21'
  ];
  const fullFan = buildUniformBgaFanout8L(snapshot, ddrNets, new Set());
  const l1DirectNets = new Set();
  const l1DirectLines = [];
  for (const net of L1_DIRECT_CANDS) {
    const p1 = snapshot.pads.find(p => p.des === 'U1' && p.net === net);
    const p19 = snapshot.pads.find(p => p.des === 'U19' && p.net === net);
    if (!p1 || !p19) continue;
    const excl = new Set([...l1DirectNets, net]);
    const obsLines = [...fullFan.fanoutLines.filter(l => !excl.has(l.net)), ...l1DirectLines];
    const obsVias = [...fullFan.fanoutVias.filter(v => !excl.has(v.net)), ...fullFan.reservedPwrVias];
    const rL1 = createRouter8L(snapshot.board, [1], { step: 1.0, trackWidth: SIG_WIDTH, minClearance: 3.60 });
    rL1.loadBoardState({ pads: snapshot.pads, holes: [], lines: obsLines, vias: obsVias });
    const pr = rL1.routeOneConnection(net, p1.x, p1.y, p19.x, p19.y, 1400000, {
      trackWidth: SIG_WIDTH, preferredLayers: [1], ddrBounds: KEEP_IN_8L
    });
    if (pr && pr.vias.length === 0 && pr.segments.length > 0) {
      const clean = miterRightAngles45(sanitize45Segments(pr.segments, rL1), rL1);
      l1DirectNets.add(net);
      l1DirectLines.push(...clean);
    }
  }
  // Step 1B: Build BGA fanout ONLY for non-L1-direct nets + 266 Virtual Power/GND fanout reservations!
  const { fanoutVias, fanoutLines, reservedPwrVias, viaByCompNet } = buildUniformBgaFanout8L(snapshot, ddrNets, l1DirectNets);
  const fanoutLineKeySet = new Set(fanoutLines.flatMap(l => [`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`, `${l.net}|${l.ex}|${l.ey}|${l.sx}|${l.sy}`]));
  console.log(`[Step 1A] L1 (Top) 0-Via Outer-Ring Direct: ${l1DirectNets.size}/${L1_DIRECT_CANDS.length} nets (${[...l1DirectNets].join(', ')}), ${l1DirectLines.length} L1 segs (saved ${l1DirectNets.size * 2} fanout vias!)`);
  console.log(`[Step 1B] Uniform 6/10-mil BGA fanout: ${fanoutVias.length} DDR vias, ${fanoutLines.length} L1 stubs, + ${reservedPwrVias.length} VIRTUAL Power/GND fanout vias reserved!`);

  const allLines = [...fanoutLines, ...l1DirectLines];
  const allVias = [...fanoutVias];
  const diffSet = new Set(DIFF_PAIRS.flatMap(d => [d.p, d.n]));
  const isFanoutVia = v => {
    const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
    return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
  };

  const R6_MID_PATH = 'C:/Users/x4030/.gemini/antigravity/brain/2d723915-a4a9-4312-8307-7a6c77f3efce/scratch/r8-clean71.json';
  const polish8l = process.argv.includes('--polish-8l') && fs.existsSync(R6_MID_PATH);
  const fromCk = !polish8l && process.argv.includes('--from-checkpoint') && fs.existsSync(CK_PRE_TUNE_8L);
  if (polish8l) {
    const ck = JSON.parse(fs.readFileSync(R6_MID_PATH, 'utf8'));
    allLines.length = 0; allLines.push(...ck.lines);
    allVias.length = 0; allVias.push(...ck.vias);
    console.log(`[--polish-8l] Loaded ${allLines.length} lines, ${allVias.length} vias from ${R6_MID_PATH}`);
  } else if (fromCk) {
    const ck = JSON.parse(fs.readFileSync(CK_PRE_TUNE_8L, 'utf8'));
    allLines.length = 0; allLines.push(...ck.lines);
    allVias.length = 0; allVias.push(...ck.vias);
    console.log(`[--from-checkpoint] Loaded ${allLines.length} lines, ${allVias.length} vias from ${CK_PRE_TUNE_8L}`);
  } else {

  // Step 2A: All 6 Tightly-Coupled Differential Pairs (DDR_CK_A, DDR_CK_B, DDR_DQS0..3)
  console.log('\n[Step 2A] Routing 6 tightly-coupled differential pairs on L16 (SIG3) & L19 (SIG6)...');
  for (const dp of DIFF_PAIRS) {
    const pS = viaByCompNet.U1.get(dp.p), pE = viaByCompNet.U19.get(dp.p);
    const nS = viaByCompNet.U1.get(dp.n), nE = viaByCompNet.U19.get(dp.n);
    const res = routeCompactTightDiffPair8L(snapshot, allLines, allVias, reservedPwrVias, dp, pS, pE, nS, nE, KEEP_IN_8L);
    if (!res.ok) throw new Error(`DiffPair ${dp.name} failed on L${dp.layer}: ${res.reason}`);
    allLines.push(...res.segments);
    // Intra-pair skew trim <= 2.0 mil
    const lp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const ln = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    if (Math.abs(lp - ln) > 2.0) {
      for (const bSkew of [2.5, 2.0, 1.5]) {
        const curLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        const curLn = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        if (Math.abs(curLp - curLn) <= 2.0) break;
        const shortN = curLp < curLn ? dp.p : dp.n;
        const eqR = createRouter8L(snapshot.board, [dp.layer], { step: 1.5, trackWidth: DIFF_WIDTH, minClearance: 3.72 });
        eqR.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: [...allVias, ...reservedPwrVias] });
        const tuned = tuneNetLength45(eqR, shortN, allLines.filter(l => l.net === shortN), dp.layer, Math.abs(curLp - curLn), bSkew);
        const rest = allLines.filter(l => l.net !== shortN);
        allLines.length = 0; allLines.push(...rest, ...tuned);
      }
    }
    const fLp = allLines.filter(l => l.net === dp.p).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const fLn = allLines.filter(l => l.net === dp.n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
    const cpl = measureDiffPairCoupling(allLines, dp);
    console.log(`  [DiffPair ${dp.name.padEnd(8)}] L${dp.layer} Lp=${r2(fLp)}, Ln=${r2(fLn)}, skew=${r2(Math.abs(fLp - fLn))} mil, cpl<=12=${cpl.coupledPct}% (avg=${cpl.avgSepMil})`);
  }
  if (process.argv.includes('--diff-only')) { console.log('[--diff-only] All 6 diff pairs verified!'); return; }

  // Step 2B: Pure Single-Layer Stripline Byte Routing (L16: Byte2+Byte0, L19: Byte3+Byte1) — DEEPEST-BGA-FIRST, ZERO L2!
  const bgaDepth = (u1v, u19v) => {
    const d1 = Math.min(Math.abs(u1v.x - 1431.3), Math.abs(u1v.x - 1764.0), Math.abs(u1v.y - 1411.3), Math.abs(u1v.y - 1692.8));
    const d19 = Math.min(Math.abs(u19v.x - 1312.1), Math.abs(u19v.x - 1811.1), Math.abs(u19v.y - 854.5), Math.abs(u19v.y - 1138.0));
    return d1 + d19;
  };
  const routePureLayerBytes = (groups, innerLayer) => {
    const label = groups.map(g => g.shortName).join('+');
    const PRIORITY_EARLY = new Set(['DDR_DQ15', 'DDR_DQ11', 'DDR_DQ10', 'DDR_DQ9', 'DDR_DM1', 'DDR_DQ17']);
    const rats = [];
    for (const bg of groups) {
      const gRats = bg.nets.filter(n => !diffSet.has(n) && !l1DirectNets.has(n))
        .map(net => ({ net, start: viaByCompNet.U1.get(net), end: viaByCompNet.U19.get(net), byte: bg.shortName }))
        .sort((a, b) => (PRIORITY_EARLY.has(b.net) ? 1 : 0) - (PRIORITY_EARLY.has(a.net) ? 1 : 0) || bgaDepth(b.start, b.end) - bgaDepth(a.start, a.end));
      rats.push(...gRats);
    }
    console.log(`\n[Step 2B - ${label} PURE L${innerLayer} (0 L2, Deepest-BGA-First)] Routing ${rats.length} nets...`);
    const linesBefore = allLines.length, viasBefore = allVias.length;
    const priority = new Set();
    let bestL = null, bestFailed = null;
    for (let att = 1; att <= 3; att++) {
      allLines.length = linesBefore; allVias.length = viasBefore;
      const r = createRouter8L(snapshot.board, [innerLayer], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: att === 1 ? 3.68 : 3.56 });
      r.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: [...allVias, ...reservedPwrVias] });
      const ordered = [...rats.filter(x => priority.has(x.net)), ...rats.filter(x => !priority.has(x.net))];
      const createdL = [], failed = [];
      for (const rt of ordered) {
        const pr = r.routeOneConnection(rt.net, rt.start.x, rt.start.y, rt.end.x, rt.end.y, 2400000, {
          trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], ddrBounds: KEEP_IN_8L
        });
        if (pr && pr.segments.length > 0) {
          const clean = miterRightAngles45(sanitize45Segments(pr.segments, r), r);
          createdL.push(...clean);
          for (const s of clean) r.addLineObstacle(s);
        } else {
          failed.push(rt);
        }
      }
      console.log(`  [${label} Pure L${innerLayer} att ${att}] routed=${rats.length - failed.length}/${rats.length}, failed=${failed.length}${failed.length ? ' (' + failed.map(f => f.net).join(', ') + ')' : ''}`);
      if (!bestFailed || failed.length < bestFailed.length) { bestL = createdL; bestFailed = failed; }
      if (failed.length === 0) break;
      for (const f of failed) priority.add(f.net);
    }
    allLines.push(...bestL);
    if (bestFailed.length > 0) {
      // STRICT Same-Byte Same-Layer: rescue remaining nets ONLY on [innerLayer, 2] (NEVER invade the other stripline layer!)
      console.log(`  [${label}] Rescuing ${bestFailed.length} nets on [L${innerLayer}, L2] (strict Same-Byte Same-Layer, high L2 penalty)...`);
      const isFanVia = v => {
        const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
        return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      };
      // Build virtual L2 BGA decoupling keepout blockers (forces L2 tracks outside U1 & U19 BGA undersides!)
      const l2BgaBlockers = [];
      for (const bk of BGA_DECAP_KEEPOUTS) {
        for (let y = bk.minY + 18; y <= bk.maxY - 18; y += 16) {
          l2BgaBlockers.push({ net: '__L2_DECAP_KO__', layer: 2, sx: bk.minX + 18, sy: y, ex: bk.maxX - 18, ey: y, w: 8.0 });
        }
      }
      for (const rt of bestFailed) {
        let pr = null, usedR = null;
        // 1) Pure [innerLayer] at step=1.0 FIRST (0 L2!), 2) [innerLayer, 2] with L2 BGA Decap Keepout, 3) Last-resort unrestricted [innerLayer, 2]
        const rescuePasses = [
          { lyrs: [innerLayer], stp: 1.0, pen: 2.0, ko: false, clr: 3.53 },
          { lyrs: [innerLayer, 2], stp: 1.5, pen: 4.5, ko: false, clr: 3.56 },
          { lyrs: [innerLayer, 2], stp: 1.0, pen: 2.0, ko: false, clr: 3.54 },
          { lyrs: [innerLayer, 2], stp: 1.0, pen: 0.6, ko: false, clr: 3.52 }
        ];
        for (const cfg of rescuePasses) {
          const rr = createRouter8L(snapshot.board, cfg.lyrs, { step: cfg.stp, trackWidth: SIG_WIDTH, minClearance: cfg.clr });
          rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: cfg.ko ? [...allLines, ...l2BgaBlockers] : allLines, vias: [...allVias, ...reservedPwrVias] });
          pr = rr.routeOneConnection(rt.net, rt.start.x, rt.start.y, rt.end.x, rt.end.y, 2600000, {
            trackWidth: SIG_WIDTH, preferredLayers: [innerLayer], strictLayerPenalty: cfg.pen, ddrBounds: KEEP_IN_8L
          });
          if (pr) { usedR = rr; break; }
        }
        if (pr) {
          allLines.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
          allVias.push(...pr.vias);
          continue;
        }
        // Balanced start+end rip-up rescue across ALL non-diff routed Byte nets (re-routing each strictly on its own [bg.layer, 2]!)
        const allByteNonDiff = BYTE_GROUPS.flatMap(g => g.nets.filter(n => !diffSet.has(n)).map(n => ({ n, lyr: g.layer })));
        const routedByteSet = new Set(allLines.filter(l => l.layer !== 1).map(l => l.net));
        const candNets = allByteNonDiff.filter(x => routedByteSet.has(x.n));
        const minDistPt = (n, pt) => {
          let md = Infinity;
          for (const l of allLines) if (l.net === n && l.layer !== 1) md = Math.min(md, Math.sqrt(PcbRouter.ptSegDistSq(pt.x, pt.y, l.sx, l.sy, l.ex, l.ey)));
          return md;
        };
        const byS = [...candNets].sort((a, b) => minDistPt(a.n, rt.start) - minDistPt(b.n, rt.start));
        const byE = [...candNets].sort((a, b) => minDistPt(a.n, rt.end) - minDistPt(b.n, rt.end));
        let rescued = false;
        for (const ripK of [2, 4, 6, 8]) {
          const ripList = [];
          const ripSet = new Set();
          let idx = 0;
          while (ripSet.size < ripK && (idx < byS.length || idx < byE.length)) {
            if (idx < byE.length && !ripSet.has(byE[idx].n)) { ripSet.add(byE[idx].n); ripList.push(byE[idx]); }
            if (ripSet.size < ripK && idx < byS.length && !ripSet.has(byS[idx].n)) { ripSet.add(byS[idx].n); ripList.push(byS[idx]); }
            idx++;
          }
          const kL = allLines.filter(l => !ripSet.has(l.net) || l.layer === 1);
          const kV = allVias.filter(v => !ripSet.has(v.net) || isFanVia(v));
          const addL = [], addV = [];
          let ok = true;
          for (const item of [{ n: rt.net, lyr: innerLayer }, ...ripList]) {
            const u1v = viaByCompNet.U1.get(item.n), u19v = viaByCompNet.U19.get(item.n);
            let p2 = null, u2 = null;
            for (const [stp, pen] of [[1.5, 1.2], [1.0, 0.3]]) {
              const r2 = createRouter8L(snapshot.board, [item.lyr, 2], { step: stp, trackWidth: SIG_WIDTH, minClearance: 3.56 });
              r2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...kL, ...addL], vias: [...kV, ...addV, ...reservedPwrVias] });
              p2 = r2.routeOneConnection(item.n, u1v.x, u1v.y, u19v.x, u19v.y, 3200000, {
                trackWidth: SIG_WIDTH, preferredLayers: [item.lyr], strictLayerPenalty: pen, ddrBounds: KEEP_IN_8L
              });
              if (p2) { u2 = r2; break; }
            }
            if (!p2) { ok = false; break; }
            addL.push(...miterRightAngles45(sanitize45Segments(p2.segments, u2), u2));
            addV.push(...p2.vias);
          }
          if (ok) {
            allLines.length = 0; allLines.push(...kL, ...addL);
            allVias.length = 0; allVias.push(...kV, ...addV);
            console.log(`    [${label} Rip-Up Rescue] ${rt.net} SUCCEEDED (ripK=${ripK})`);
            rescued = true; break;
          }
        }
        if (!rescued) throw new Error(`${label} failed net: ${rt.net}`);
      }
    }
  };
  routePureLayerBytes([BYTE_GROUPS[3], BYTE_GROUPS[1]], 19); // SIG6 FIRST (0 clocks -> pure L19!)
  routePureLayerBytes([BYTE_GROUPS[2], BYTE_GROUPS[0]], 16); // SIG3 SECOND

  // Step 2C: 23 CA_A + CA_B nets on PURE [16, 19] (SIG3 + SIG6, ZERO L2! DDR_ODT0 first + Deepest-BGA-First!)
  const caNets = [...CA_A_NETS, ...CA_B_NETS].filter(n => !l1DirectNets.has(n));
  const CA_PRIO = new Set(['DDR_ODT0', 'DDR_CS0N', 'DDR_RESETn', 'DDR_ACTN']);
  const caRats = caNets.map(net => ({ net, start: viaByCompNet.U1.get(net), end: viaByCompNet.U19.get(net) }))
    .sort((a, b) => (CA_PRIO.has(b.net) ? 1 : 0) - (CA_PRIO.has(a.net) ? 1 : 0) || bgaDepth(b.start, b.end) - bgaDepth(a.start, a.end));
  console.log(`\n[Step 2C - CA_A+CA_B PURE [L16, L19] (0 L2, Deepest-BGA-First)] Routing ${caRats.length} nets...`);
  let bestCaL = null, bestCaV = null, bestCaFailed = null;
  const prioCa = new Set();
  for (let att = 1; att <= 3; att++) {
    const r = createRouter8L(snapshot.board, [16, 19], { step: att === 1 ? 1.5 : 1.0, trackWidth: SIG_WIDTH, minClearance: att === 1 ? 3.68 : 3.58 });
    r.loadBoardState({ pads: snapshot.pads, holes: [], lines: allLines, vias: [...allVias, ...reservedPwrVias] });
    const ordered = [...caRats.filter(x => prioCa.has(x.net)), ...caRats.filter(x => !prioCa.has(x.net))];
    const createdL = [], createdV = [], failed = [];
    for (const rt of ordered) {
      const pr = r.routeOneConnection(rt.net, rt.start.x, rt.start.y, rt.end.x, rt.end.y, 3200000, {
        trackWidth: SIG_WIDTH, preferredLayers: [16, 19], ddrBounds: KEEP_IN_8L
      });
      if (pr && pr.segments.length > 0) {
        const clean = miterRightAngles45(sanitize45Segments(pr.segments, r), r);
        createdL.push(...clean); createdV.push(...pr.vias);
        for (const s of clean) r.addLineObstacle(s);
        for (const v of pr.vias) r.addViaObstacle(v);
      } else {
        failed.push(rt);
      }
    }
    console.log(`  [CA Pure [16,19] att ${att}] routed=${caRats.length - failed.length}/${caRats.length}, failed=${failed.length}, extraVias=${createdV.length}${failed.length ? ' (' + failed.map(f => f.net).join(', ') + ')' : ''}`);
    if (!bestCaFailed || failed.length < bestCaFailed.length) { bestCaL = createdL; bestCaV = createdV; bestCaFailed = failed; }
    if (failed.length === 0) break;
    for (const f of failed) prioCa.add(f.net);
  }
  allLines.push(...bestCaL);
  allVias.push(...bestCaV);
  if (bestCaFailed.length > 0) {
    console.log(`  [CA] Rescuing ${bestCaFailed.length} CA nets on [16, 19, 2] (high L2 penalty)...`);
    const l2BgaBlockersCa = [];
    for (const bk of BGA_DECAP_KEEPOUTS) {
      for (let y = bk.minY + 18; y <= bk.maxY - 18; y += 16) {
        l2BgaBlockersCa.push({ net: '__L2_DECAP_KO__', layer: 2, sx: bk.minX + 18, sy: y, ex: bk.maxX - 18, ey: y, w: 8.0 });
      }
    }
    const stillCa = [];
    for (const rt of bestCaFailed) {
      let pr = null, usedR = null;
      const caPasses = [
        { lyrs: [16, 19], stp: 1.0, pen: 1.0, ko: false, clr: 3.54 },
        { lyrs: [16, 19, 2], stp: 1.5, pen: 4.0, ko: true, clr: 3.56 },
        { lyrs: [16, 19, 2], stp: 1.5, pen: 2.2, ko: false, clr: 3.56 },
        { lyrs: [16, 19, 2], stp: 1.0, pen: 0.8, ko: false, clr: 3.54 }
      ];
      for (const cfg of caPasses) {
        const rr = createRouter8L(snapshot.board, cfg.lyrs, { step: cfg.stp, trackWidth: SIG_WIDTH, minClearance: cfg.clr });
        rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: cfg.ko ? [...allLines, ...l2BgaBlockersCa] : allLines, vias: [...allVias, ...reservedPwrVias] });
        pr = rr.routeOneConnection(rt.net, rt.start.x, rt.start.y, rt.end.x, rt.end.y, 2600000, {
          trackWidth: SIG_WIDTH, preferredLayers: [16, 19], strictLayerPenalty: cfg.pen, ddrBounds: KEEP_IN_8L
        });
        if (pr) { usedR = rr; break; }
      }
      if (pr) {
        allLines.push(...miterRightAngles45(sanitize45Segments(pr.segments, usedR), usedR));
        allVias.push(...pr.vias);
        console.log(`    [CA Rescue] ${rt.net} OK (extraVias=${pr.vias.length})`);
      } else {
        stillCa.push(rt.net);
      }
    }
    if (stillCa.length > 0) {
      console.log(`  [CA] Balanced Rip-Up Rescue for ${stillCa.length} nets (${stillCa.join(', ')})...`);
      const isFanViaCa = v => {
        const u1v = viaByCompNet.U1.get(v.net), u19v = viaByCompNet.U19.get(v.net);
        return (u1v && Math.hypot(v.x - u1v.x, v.y - u1v.y) < 0.5) || (u19v && Math.hypot(v.x - u19v.x, v.y - u19v.y) < 0.5);
      };
      const byteLyrMap = new Map();
      for (const bg of BYTE_GROUPS) for (const n of bg.nets) if (!diffSet.has(n)) byteLyrMap.set(n, bg.layer);
      const finalFailCa = [];
      for (const fNet of stillCa) {
        const rt = caRats.find(x => x.net === fNet);
        const routedNonDiff = [...new Set(allLines.filter(l => l.layer !== 1 && !diffSet.has(l.net)).map(l => l.net))];
        const minDistPt = (n, pt) => {
          let md = Infinity;
          for (const l of allLines) if (l.net === n && l.layer !== 1) md = Math.min(md, Math.sqrt(PcbRouter.ptSegDistSq(pt.x, pt.y, l.sx, l.sy, l.ex, l.ey)));
          return md;
        };
        const byS = [...routedNonDiff].sort((a, b) => minDistPt(a, rt.start) - minDistPt(b, rt.start));
        const byE = [...routedNonDiff].sort((a, b) => minDistPt(a, rt.end) - minDistPt(b, rt.end));
        let fixed = false;
        for (const ripK of [4, 8, 12]) {
          const ripSet = new Set();
          let idx = 0;
          while (ripSet.size < ripK && (idx < byS.length || idx < byE.length)) {
            if (idx < byE.length) ripSet.add(byE[idx]);
            if (ripSet.size < ripK && idx < byS.length) ripSet.add(byS[idx]);
            idx++;
          }
          const kL = allLines.filter(l => !ripSet.has(l.net) || l.layer === 1);
          const kV = allVias.filter(v => !ripSet.has(v.net) || isFanViaCa(v));
          const addL = [], addV = [];
          let ok = true;
          for (const rn of [fNet, ...ripSet]) {
            const u1v = viaByCompNet.U1.get(rn), u19v = viaByCompNet.U19.get(rn);
            const bLyr = byteLyrMap.get(rn);
            const allowed = bLyr ? [bLyr, 2] : [16, 19, 2];
            const pref = bLyr ? [bLyr] : [16, 19];
            let p2 = null, u2 = null;
            for (const [stp, pen] of [[1.5, 1.0], [1.0, 0.2]]) {
              const r2 = createRouter8L(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 3.54 });
              r2.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...kL, ...addL], vias: [...kV, ...addV, ...reservedPwrVias] });
              p2 = r2.routeOneConnection(rn, u1v.x, u1v.y, u19v.x, u19v.y, 3500000, {
                trackWidth: SIG_WIDTH, preferredLayers: pref, strictLayerPenalty: pen, ddrBounds: KEEP_IN_8L
              });
              if (p2) { u2 = r2; break; }
            }
            if (!p2) { ok = false; break; }
            addL.push(...miterRightAngles45(sanitize45Segments(p2.segments, u2), u2));
            addV.push(...p2.vias);
          }
          if (ok) {
            allLines.length = 0; allLines.push(...kL, ...addL);
            allVias.length = 0; allVias.push(...kV, ...addV);
            console.log(`    [CA Rip-Up Rescue] ${fNet} SUCCEEDED (ripK=${ripK})`);
            fixed = true; break;
          }
        }
        if (!fixed) finalFailCa.push(fNet);
      }
      if (finalFailCa.length > 0) console.log(`  [CA] Still failed (${finalFailCa.length}): ${finalFailCa.join(', ')}`);
    }
  }

  fs.mkdirSync(path.dirname(CK_PRE_TUNE_8L), { recursive: true });
  fs.writeFileSync(CK_PRE_TUNE_8L, JSON.stringify({ lines: allLines, vias: allVias }));
  console.log(`\n[Checkpoint 8L] Saved pre-tune-8l.json (${allLines.length} lines, ${allVias.length} vias, elapsed=${r2((Date.now() - t0) / 1000)}s)`);
  } // end if (!fromCk)

  // =========================================================================
  // STEP 2D: Equalize all 4 Byte Lanes (target <= 25 mil, hard <= 50 mil)
  //   - Coupled DQS trombones FIRST (zero skew break, 2/2 vias)
  //   - Shorten any outlier DQ/DM > DQS + 25 before serpentine
  //   - 45° serpentine on bg.layer (preferred, NEVER adding L2 under BGA!) + compact trombone
  // =========================================================================
  console.log('\n[Step 2D] Equalizing all 4 Byte Lanes on L16 (SIG3) & L19 (SIG6)...');
  let lines = allLines.map(l => ({ ...l }));
  let vias = allVias.map(v => ({ ...v }));
  const netLen = n => lines.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);

  // 2D-0: Try shortening outlier DQ/DM nets that exceed their Byte Lane's DQS by > 40 mil
  for (const bg of BYTE_GROUPS) {
    const dqsAvg = (netLen(bg.dqs.p) + netLen(bg.dqs.n)) / 2;
    for (const n of bg.nets) {
      if (diffSet.has(n) || l1DirectNets.has(n)) continue;
      const curL = netLen(n);
      if (curL <= dqsAvg + 45) continue;
      const u1v = viaByCompNet.U1.get(n), u19v = viaByCompNet.U19.get(n);
      if (!u1v || !u19v) continue;
      const kL = lines.filter(l => l.net !== n || l.layer === 1);
      const kV = vias.filter(v => v.net !== n || isFanoutVia(v));
      const sr = createRouter8L(snapshot.board, [bg.layer, 2], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 3.58 });
      sr.loadBoardState({ pads: snapshot.pads, holes: [], lines: kL, vias: [...kV, ...reservedPwrVias] });
      const pr = sr.routeOneConnection(n, u1v.x, u1v.y, u19v.x, u19v.y, 1800000, {
        trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 2.5,
        ddrBounds: KEEP_IN_8L
      });
      if (pr && pr.segments.length > 0) {
        const cs = miterRightAngles45(sanitize45Segments(pr.segments, sr), sr);
        const nl = kL.filter(l => l.net === n).concat(cs).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
        if (nl < curL - 30) {
          lines = [...kL, ...cs]; vias = [...kV, ...pr.vias];
          console.log(`  [2D-0 Shorten ${bg.shortName}] ${n}: ${r2(curL)} -> ${r2(nl)} mil`);
        }
      }
    }
  }

  // 2D-0b: De-bridge L2 segments onto pure [16, 19] (CA) or [bg.layer] (Byte) wherever clean 0-L2 path exists!
  {
    let moved = 0, savedL2 = 0;
    for (const n of [...CA_A_NETS, ...CA_B_NETS]) {
      const cL2 = lines.filter(l => l.net === n && l.layer === 2).length;
      if (cL2 === 0) continue;
      const u1v = viaByCompNet.U1.get(n), u19v = viaByCompNet.U19.get(n);
      const kL = lines.filter(l => l.net !== n || l.layer === 1);
      const kV = vias.filter(v => v.net !== n || isFanoutVia(v));
      const dr = createRouter8L(snapshot.board, [16, 19], { step: 1.5, trackWidth: SIG_WIDTH, minClearance: 3.60 });
      dr.loadBoardState({ pads: snapshot.pads, holes: [], lines: kL, vias: [...kV, ...reservedPwrVias] });
      const pr = dr.routeOneConnection(n, u1v.x, u1v.y, u19v.x, u19v.y, 1200000, {
        trackWidth: SIG_WIDTH, preferredLayers: [16, 19], ddrBounds: KEEP_IN_8L
      });
      if (pr && pr.segments.length > 0) {
        lines = [...kL, ...miterRightAngles45(sanitize45Segments(pr.segments, dr), dr)];
        vias = [...kV, ...pr.vias];
        moved++; savedL2 += cL2;
      }
    }
    console.log(`  [2D-0b L2 De-Bridge] Moved ${moved} CA nets off L2 (eliminated ${savedL2} L2 segments!)`);
  }

  // 2D-0c: Trim ANY diff pair with skew > 3.5 mil (keeps all 6 diff pairs <= 3.5 mil!)
  const trimAllDiffSkews = () => {
    for (const dp of DIFF_PAIRS) {
      const lp = netLen(dp.p), ln = netLen(dp.n);
      if (Math.abs(lp - ln) > 3.5) {
        const shN = lp < ln ? dp.p : dp.n;
        const eq = createRouter8L(snapshot.board, [dp.layer], { step: 1.5, trackWidth: DIFF_WIDTH, minClearance: 3.70 });
        eq.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias: [...vias, ...reservedPwrVias] });
        lines = [...lines.filter(l => l.net !== shN), ...tuneNetLength45(eq, shN, lines.filter(l => l.net === shN), dp.layer, Math.abs(lp - ln), 2.5)];
        console.log(`  [2D-0c Diff Skew] ${shN} trimmed -> skew=${r2(Math.abs(netLen(dp.p) - netLen(dp.n)))} mil`);
      }
    }
  };
  trimAllDiffSkews();
  // 2D-1: Coupled DQS trombone for any Byte Lane where maxDQ > DQS + 18 mil
  const extendCoupledDqs8L = (dp, targetLen, yRange = null, prefDir = null) => {
    const curDqs = (netLen(dp.p) + netLen(dp.n)) / 2;
    const deficit = targetLen - curDqs;
    if (deficit < 16) return false;
    const pSegs = lines.filter(l => l.net === dp.p && l.layer === dp.layer);
    const nSegs = lines.filter(l => l.net === dp.n && l.layer === dp.layer);
    let bestPair = null;
    for (const sp of pSegs) {
      if (Math.abs(sp.ex - sp.sx) > 0.1) continue;
      const py0 = Math.min(sp.sy, sp.ey), py1 = Math.max(sp.sy, sp.ey);
      for (const sn of nSegs) {
        if (Math.abs(sn.ex - sn.sx) > 0.1) continue;
        const ny0 = Math.min(sn.sy, sn.ey), ny1 = Math.max(sn.sy, sn.ey);
        let ov0 = Math.max(py0, ny0), ov1 = Math.min(py1, ny1);
        if (yRange) { ov0 = Math.max(ov0, yRange[0]); ov1 = Math.min(ov1, yRange[1]); }
        const ovLen = ov1 - ov0, dx = Math.abs(sp.sx - sn.sx);
        if (ovLen >= 52 && dx >= 7.0 && dx <= 10.5 && (!bestPair || ovLen > bestPair.ovLen)) bestPair = { sp, sn, ov0, ov1, ovLen, dx };
      }
    }
    if (!bestPair) return false;
    const { sp, sn, ov0, ov1, ovLen, dx } = bestPair;
    const otherAll = lines.filter(l => l !== sp && l !== sn);
    const chkHard = createRouter8L(snapshot.board, [dp.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 3.72 });
    chkHard.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherAll.filter(l => diffSet.has(l.net)), vias: [...vias.filter(v => isFanoutVia(v) || diffSet.has(v.net)), ...reservedPwrVias] });
    const buildMulti = (seg, waves, pushX, dir, b) => {
      const goingDown = seg.ey < seg.sy, x0 = seg.sx, xOut = r2(x0 + dir * pushX);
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
    const dirs = prefDir ? [prefDir, -prefDir] : [dp.dir || 1, -(dp.dir || 1)];
    for (const dir of dirs) {
      const pOut = (sp.sx - sn.sx) * dir > 0;
      const oS = pOut ? sp : sn, iS = pOut ? sn : sp;
      for (const [nw, b] of [[2, 7.0], [1, 7.0], [1, 5.5], [1, 4.5], [3, 4.5], [1, 4.0]]) {
        const baseExtra = 4 * b * (Math.SQRT2 - 1);
        const H = r2(Math.max(8, (deficit / nw - baseExtra) / 2));
        if (H > 200) continue;
        const margin = yRange ? 1 : 10;
        const slotSpan = (ovLen - 2 * margin - (nw - 1) * 10) / nw;
        const span = Math.min(slotSpan, Math.max(4 * b + 2 * dx + 12, 62));
        if (span < 4 * b + 2 * dx + 4) continue;
        const ws = [];
        for (let k = 0; k < nw; k++) { const yBot = ov0 + margin + k * (slotSpan + 10); ws.push({ yTop: yBot + span, yBot }); }
        const iWs = ws.map(w => ({ yTop: w.yTop - dx, yBot: w.yBot + dx }));
        const oSegs = buildMulti(oS, ws, H + 2 * b, dir, b);
        const iSegs = buildMulti(iS, iWs, H + 2 * b, dir, b);
        const inKeepIn = s => s.sx >= KEEP_IN_8L.minX + 3 && s.sx <= KEEP_IN_8L.maxX - 3 && s.ex >= KEEP_IN_8L.minX + 3 && s.ex <= KEEP_IN_8L.maxX - 3 && s.sy >= KEEP_IN_8L.minY + 3 && s.sy <= KEEP_IN_8L.maxY - 3 && s.ey >= KEEP_IN_8L.minY + 3 && s.ey <= KEEP_IN_8L.maxY - 3;
        if (!oSegs.every(inKeepIn) || !iSegs.every(inKeepIn)) continue;
        const nidO = chkHard.getNetId(oS.net), nidI = chkHard.getNetId(iS.net);
        if (!oSegs.every(s => chkHard.isContinuousSegSafe(nidO, dp.layer, s.sx, s.sy, s.ex, s.ey, s.w))) continue;
        if (!iSegs.every(s => chkHard.isContinuousSegSafe(nidI, dp.layer, s.sx, s.sy, s.ex, s.ey, s.w))) continue;
        const newDqs = [...oSegs, ...iSegs];
        const hitNets = new Set();
        for (const l of otherAll) {
          if (l.layer !== dp.layer || diffSet.has(l.net)) continue;
          const thrSq = (l.w / 2 + DIFF_WIDTH / 2 + 3.70) ** 2;
          if (newDqs.some(d => PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitNets.add(l.net);
        }
        for (const v of vias) {
          if (isFanoutVia(v) || diffSet.has(v.net)) continue;
          const thrSq = (v.dia / 2 + DIFF_WIDTH / 2 + 4.15) ** 2;
          if (newDqs.some(d => PcbRouter.ptSegDistSq(v.x, v.y, d.sx, d.sy, d.ex, d.ey) < thrSq)) hitNets.add(v.net);
        }
        if (hitNets.size > 10) continue;
        const kL = [...otherAll.filter(l => !hitNets.has(l.net) || l.layer === 1), ...newDqs];
        const kV = vias.filter(v => !hitNets.has(v.net) || isFanoutVia(v));
        const aL = [], aV = [];
        let ok = true;
        for (const hn of hitNets) {
          const bg = BYTE_GROUPS.find(g => g.nets.includes(hn));
          const allowed = bg ? [bg.layer, 2] : [16, 19, 2];
          const u1v = viaByCompNet.U1.get(hn), u19v = viaByCompNet.U19.get(hn);
          let pr = null, uR = null;
          for (const stp of [1.5, 1.0]) {
            const rr = createRouter8L(snapshot.board, allowed, { step: stp, trackWidth: SIG_WIDTH, minClearance: 3.58 });
            rr.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...kL, ...aL], vias: [...kV, ...aV, ...reservedPwrVias] });
            pr = rr.routeOneConnection(hn, u1v.x, u1v.y, u19v.x, u19v.y, 3200000, {
              trackWidth: SIG_WIDTH, preferredLayers: bg ? [bg.layer] : [16, 19], strictLayerPenalty: bg ? 1.8 : 1.0,
              ddrBounds: KEEP_IN_8L
            });
            if (pr) { uR = rr; break; }
          }
          if (!pr) { ok = false; break; }
          aL.push(...miterRightAngles45(sanitize45Segments(pr.segments, uR), uR));
          aV.push(...pr.vias);
        }
        if (ok) {
          lines = [...kL, ...aL]; vias = [...kV, ...aV];
          console.log(`  [2D-1 Coupled DQS] Extended ${dp.name}: ${r2(curDqs)} -> ${r2((netLen(dp.p) + netLen(dp.n)) / 2)} mil (nw=${nw}, dir=${dir}, rip=${hitNets.size})`);
          return true;
        }
      }
    }
    return false;
  };

  for (const bg of [BYTE_GROUPS[0], BYTE_GROUPS[2], BYTE_GROUPS[1], BYTE_GROUPS[3]]) {
    const dp = DIFF_PAIRS.find(d => d.name === bg.dqs.name);
    const maxL = Math.max(...bg.nets.map(netLen));
    const dqsL = (netLen(dp.p) + netLen(dp.n)) / 2;
    if (maxL - dqsL > 18) {
      if (dp.name === 'DDR_DQS2') {
        extendCoupledDqs8L(dp, maxL + 4, [1185, 1370], -1);
        const dqsAfter = (netLen(dp.p) + netLen(dp.n)) / 2;
        const maxAfter = Math.max(...bg.nets.map(netLen));
        if (maxAfter - dqsAfter > 20) extendCoupledDqs8L(dp, maxAfter + 4, [992, 1052], -1);
      } else if (dp.name === 'DDR_DQS1') {
        extendCoupledDqs8L(dp, maxL + 1, [1213, 1281], -1);
        const dqsAfter = (netLen(dp.p) + netLen(dp.n)) / 2;
        const maxAfter = Math.max(...bg.nets.map(netLen));
        if (maxAfter - dqsAfter > 20) extendCoupledDqs8L(dp, maxAfter + 1, null, -1);
      } else {
        extendCoupledDqs8L(dp, maxL + 4);
        const dqsAfter = (netLen(dp.p) + netLen(dp.n)) / 2;
        const maxAfter = Math.max(...bg.nets.map(netLen));
        if (maxAfter - dqsAfter > 20) extendCoupledDqs8L(dp, maxAfter + 4);
        // Horizontal coupled trombone fallback (e.g. DDR_DQS0 South trunk Y=801/809, X=1390..1856!)
        const dqsAfter2 = (netLen(dp.p) + netLen(dp.n)) / 2;
        const maxAfter2 = Math.max(...bg.nets.map(netLen));
        if (maxAfter2 - dqsAfter2 > 18) {
          const def = maxAfter2 - dqsAfter2;
          const pSegs = lines.filter(l => l.net === dp.p && l.layer === dp.layer && Math.abs(l.ey - l.sy) <= 0.1);
          const nSegs = lines.filter(l => l.net === dp.n && l.layer === dp.layer && Math.abs(l.ey - l.sy) <= 0.1);
          let bp = null;
          for (const sp of pSegs) for (const sn of nSegs) {
            const ov0 = Math.max(Math.min(sp.sx, sp.ex), Math.min(sn.sx, sn.ex));
            const ov1 = Math.min(Math.max(sp.sx, sp.ex), Math.max(sn.sx, sn.ex));
            const dy = Math.abs(sp.sy - sn.sy);
            if (ov1 - ov0 >= 80 && dy >= 7.0 && dy <= 10.5 && (!bp || (ov1 - ov0) > bp.ovLen)) bp = { sp, sn, ov0, ov1, ovLen: ov1 - ov0, dy };
          }
          if (bp) {
            const { sp, sn, ov0, ov1, dy } = bp;
            const otherAll = lines.filter(l => l !== sp && l !== sn);
            const chkH = createRouter8L(snapshot.board, [dp.layer], { step: 2, trackWidth: DIFF_WIDTH, minClearance: 3.70 });
            chkH.loadBoardState({ pads: snapshot.pads, holes: [], lines: otherAll, vias: [...vias, ...reservedPwrVias] });
            const buildH = (seg, xL, xR, pushY, dirY, b) => {
              const goingLeft = seg.ex < seg.sx, y0 = seg.sy, yOut = r2(y0 + dirY * pushY);
              const pts = [[seg.sx, y0]];
              if (goingLeft) pts.push([xR, y0], [r2(xR - b), r2(y0 + dirY * b)], [r2(xR - b), r2(yOut - dirY * b)], [r2(xR - 2 * b), yOut], [r2(xL + 2 * b), yOut], [r2(xL + b), r2(yOut - dirY * b)], [r2(xL + b), r2(y0 + dirY * b)], [xL, y0]);
              else pts.push([xL, y0], [r2(xL + b), r2(y0 + dirY * b)], [r2(xL + b), r2(yOut - dirY * b)], [r2(xL + 2 * b), yOut], [r2(xR - 2 * b), yOut], [r2(xR - b), r2(yOut - dirY * b)], [r2(xR - b), r2(y0 + dirY * b)], [xR, y0]);
              pts.push([seg.ex, y0]);
              const out = [];
              for (let k = 0; k < pts.length - 1; k++) if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.25) out.push({ net: seg.net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w });
              return out;
            };
            const b = 6.0, H = r2(Math.max(8, (def - 4 * b * (Math.SQRT2 - 1)) / 2));
            for (const dirY of [-1, 1]) {
              const pOut = (sp.sy - sn.sy) * dirY > 0;
              const oS = pOut ? sp : sn, iS = pOut ? sn : sp;
              for (const xL of [ov0 + 25, ov0 + 100, ov0 + 180, ov0 + 260, ov0 + 320]) {
                const xR = xL + 64; if (xR > ov1 - 15) continue;
                const oSegs = buildH(oS, xL, xR, H + 2 * b, dirY, b);
                const iSegs = buildH(iS, xL + dy, xR - dy, H + 2 * b, dirY, b);
                if (oSegs.every(s => chkH.isContinuousSegSafe(chkH.getNetId(oS.net), dp.layer, s.sx, s.sy, s.ex, s.ey, s.w)) &&
                    iSegs.every(s => chkH.isContinuousSegSafe(chkH.getNetId(iS.net), dp.layer, s.sx, s.sy, s.ex, s.ey, s.w))) {
                  lines = [...otherAll, ...oSegs, ...iSegs];
                  console.log(`  [2D-1b Horiz Coupled DQS] Extended ${dp.name}: ${r2(dqsAfter2)} -> ${r2((netLen(dp.p) + netLen(dp.n)) / 2)} mil (dirY=${dirY}, xL=${r2(xL)}, rip=0)`);
                  break;
                }
              }
              if ((netLen(dp.p) + netLen(dp.n)) / 2 > dqsAfter2 + 10) break;
            }
          }
        }
      }
    }
  }

  // 2D-2: Equalize all DQ/DM nets in all 4 Byte Lanes (strictly inside KEEP_IN_8L, 0 L2 serpentines!)
  trimAllDiffSkews();
  for (const bg of BYTE_GROUPS) {
    const targetLen = Math.max(...bg.nets.map(netLen));
    for (const n of bg.nets) {
      if (diffSet.has(n)) continue;
      let curL = netLen(n);
      if (targetLen - curL <= 14) continue;
      const tryLyr = l1DirectNets.has(n) ? 1 : bg.layer;
      // 1. In-place 45° serpentine on tryLyr ONLY (NEVER add L2 serpentines!)
      for (const [lyrTry, bTry] of [[tryLyr, 3.0], [tryLyr, 2.0]]) {
        const tR = createRouter8L(snapshot.board, [lyrTry], { step: 2, trackWidth: SIG_WIDTH, minClearance: 3.68 });
        tR.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias: [...vias, ...reservedPwrVias] });
        const tuned = tuneNetLength45(tR, n, lines.filter(l => l.net === n), lyrTry, targetLen - curL, bTry);
        lines = [...lines.filter(l => l.net !== n), ...tuned];
        curL = netLen(n);
        if (targetLen - curL <= 14) break;
      }
      if (l1DirectNets.has(n)) continue;
      // 2. If still > 18 mil short, compact wall-protected trombone strictly on [bg.layer] inside KEEP_IN_8L!
      if (targetLen - curL > 18) {
        const u1v = viaByCompNet.U1.get(n), u19v = viaByCompNet.U19.get(n);
        if (!u1v || !u19v) continue;
        const otherL = lines.filter(l => l.net !== n);
        const keepL1 = fanoutLines.filter(l => l.net === n).map(l => ({ ...l }));
        const keepV = vias.filter(v => v.net !== n || isFanoutVia(v));
        const hasSelfCross = (segs) => {
          for (let i = 0; i < segs.length; i++) {
            const a = segs[i]; if (a.layer === 1) continue;
            for (let j = i + 1; j < segs.length; j++) {
              const b = segs[j]; if (b.layer !== a.layer) continue;
              const sh = Math.hypot(a.sx - b.sx, a.sy - b.sy) < 0.25 || Math.hypot(a.sx - b.ex, a.sy - b.ey) < 0.25 ||
                Math.hypot(a.ex - b.sx, a.ey - b.sy) < 0.25 || Math.hypot(a.ex - b.ex, a.ey - b.ey) < 0.25;
              if (!sh && PcbRouter.segSegDistSq(a.sx, a.sy, a.ex, a.ey, b.sx, b.sy, b.ex, b.ey) < 0.04) return true;
            }
          }
          return false;
        };
        const wps = [
          // Strictly inside KEEP_IN_8L [1200..2055, 740..2035]!
          [1230, 1280], [1260, 1280], [1300, 1280], [1360, 1280], [1420, 1280], [1480, 1280], [1700, 1280], [1780, 1280], [1860, 1280], [1940, 1280], [2015, 1280], [2035, 1280],
          [1230, 1220], [1230, 1340], [2015, 1220], [2015, 1340], [2035, 1180], [2035, 1400], [1230, 1140], [1230, 1440],
          [1560, 765], [1660, 765], [1460, 765], [1760, 765], [1560, 2005], [1660, 2005], [1460, 2005], [1760, 2005]
        ];
        let bestCand = null;
        for (const wpLyr of [bg.layer]) {
          for (const [wx, wy] of wps) {
            let tr1 = null, r1 = null;
            for (const stp of [1.5, 1.0]) {
              const t = createRouter8L(snapshot.board, [bg.layer], { step: stp, trackWidth: SIG_WIDTH, minClearance: stp === 1.0 ? 3.53 : 3.56 });
              t.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1], vias: [...keepV, ...reservedPwrVias] });
              if (!t.isContinuousSegSafe(t.getNetId(n), wpLyr, wx, wy, wx + 1.0, wy, SIG_WIDTH)) break;
              t.addLineObstacle({ net: n, layer: wpLyr, sx: wx, sy: wy, ex: r2(wx + 0.5), ey: wy, w: SIG_WIDTH });
              const res = t.routeOneConnection(n, u1v.x, u1v.y, wx, wy, stp === 1.5 ? 700000 : 1200000, {
                trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 2.0, ddrBounds: KEEP_IN_8L
              });
              if (res && res.vias.length === 0 && res.segments.length > 0) { tr1 = t; r1 = res; break; }
            }
            if (!r1) continue;
            const s1 = miterRightAngles45(sanitize45Segments(r1.segments, tr1), tr1);
            let mx = wx, my = wy, bd = Infinity;
            for (const s of s1) if (s.layer === wpLyr) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - wx, py - wy); if (d < bd) { bd = d; mx = px; my = py; } }
            if (bd > 3.5) continue;
            const wall1 = s1.filter(s => Math.sqrt(PcbRouter.ptSegDistSq(mx, my, s.sx, s.sy, s.ex, s.ey)) > 10 && Math.sqrt(PcbRouter.ptSegDistSq(u19v.x, u19v.y, s.sx, s.sy, s.ex, s.ey)) > 10).map(s => ({ ...s, net: '__T_WALL__' }));
            let tr2 = null, r2res = null;
            for (const stp of [1.5, 1.0]) {
              const t = createRouter8L(snapshot.board, [bg.layer], { step: stp, trackWidth: SIG_WIDTH, minClearance: stp === 1.0 ? 3.53 : 3.56 });
              t.loadBoardState({ pads: snapshot.pads, holes: [], lines: [...otherL, ...keepL1, ...wall1], vias: [...keepV, ...reservedPwrVias] });
              t.addLineObstacle({ net: n, layer: wpLyr, sx: mx, sy: my, ex: r2(mx + 0.5), ey: my, w: SIG_WIDTH });
              const res = t.routeOneConnection(n, mx, my, u19v.x, u19v.y, stp === 1.5 ? 700000 : 1200000, {
                trackWidth: SIG_WIDTH, preferredLayers: [bg.layer], strictLayerPenalty: 2.0, ddrBounds: KEEP_IN_8L
              });
              if (res && res.vias.length === 0 && res.segments.length > 0) { tr2 = t; r2res = res; break; }
            }
            if (!r2res) continue;
            const s2 = miterRightAngles45(sanitize45Segments(r2res.segments, tr2), tr2);
            let r2S = null, r2D = Infinity;
            for (const s of s2) if (s.layer === wpLyr) for (const [px, py] of [[s.sx, s.sy], [s.ex, s.ey]]) { const d = Math.hypot(px - mx, py - my); if (d < r2D) { r2D = d; r2S = { x: px, y: py }; } }
            if (!r2S || r2D > 3.5) continue;
            const brS = (r2S && r2D > 0.15 && r2D <= 3.5) ? sanitize45Segments([{ net: n, layer: wpLyr, sx: mx, sy: my, ex: r2S.x, ey: r2S.y, w: SIG_WIDTH }], tr2) : [];
            const candSegs = [...keepL1, ...s1, ...brS, ...s2];
            if (hasSelfCross(candSegs)) continue;
            const candLen = candSegs.reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
            if (candLen >= Math.min(curL + 15, targetLen * 0.45) && candLen <= targetLen + 14) {
              let candL = [...otherL, ...candSegs];
              let candV = [...keepV, ...r1.vias, ...r2res.vias];
              for (const [lyr2, b2] of [[bg.layer, 3.0], [bg.layer, 2.0]]) {
                const cNow = candL.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
                if (targetLen - cNow > 6.0) {
                  const tR2 = createRouter8L(snapshot.board, [lyr2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 3.68 });
                  tR2.loadBoardState({ pads: snapshot.pads, holes: [], lines: candL, vias: [...candV, ...reservedPwrVias] });
                  candL = [...candL.filter(l => l.net !== n), ...tuneNetLength45(tR2, n, candL.filter(l => l.net === n), lyr2, targetLen - cNow, b2)];
                }
              }
              const fL = candL.filter(l => l.net === n).reduce((a, s) => a + Math.hypot(s.ex - s.sx, s.ey - s.sy), 0);
              if (fL > curL + 15 && fL <= targetLen + 14) {
                if (!bestCand || fL > bestCand.fL) bestCand = { candL, candV, fL, wpLyr };
                if (targetLen - fL <= 18) break;
              }
            }
          }
          if (bestCand && targetLen - bestCand.fL <= 18) break;
        }
        if (bestCand) {
          lines = bestCand.candL; vias = bestCand.candV;
          console.log(`  [2D-2 Trombone ${bg.shortName}] ${n} (wpL${bestCand.wpLyr}): ${r2(curL)} -> ${r2(bestCand.fL)} mil (target=${r2(targetLen)})`);
        }
      }
    }
  }

  // =========================================================================
  // STEP 3: Zero-Acute + Zero-RightAngle (exact & 0.5-mil bucket) + Zero-Stub + Strict 8L Audit!
  // =========================================================================
  console.log('\n[Step 3] Running 8-layer AcroPi_B strict geometric, Power/GND reservation & SI audit...');
  // Remap any tiny PcbRouter L1 grid-snap stub (not in fanoutLineKeySet and not an L1 direct net) to its inner layer -> l1NonFanoutJumpers === 0!
  lines = lines.map(l => {
    if (l.layer !== 1 || l1DirectNets.has(l.net) || fanoutLineKeySet.has(`${l.net}|${l.sx}|${l.sy}|${l.ex}|${l.ey}`)) return l;
    const bg = BYTE_GROUPS.find(g => g.nets.includes(l.net));
    const conn = lines.find(o => o.net === l.net && o.layer !== 1);
    return { ...l, layer: bg ? bg.layer : (conn ? conn.layer : 16) };
  });
  const chk = createRouter8L(snapshot.board, [16, 19, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 3.60 });
  chk.loadBoardState({ pads: snapshot.pads, holes: [], lines, vias: [...vias, ...reservedPwrVias] });
  let finalLines = miterRightAngles45(fixAcuteJunctions(sanitize45Segments(lines, chk), chk), chk);
  // Bridge any diff-pair trunk-entry 0.25..2.0 mil gaps BEFORE bucket90 cleanup -> disconnected === 0, danglingStubs === 0!
  {
    const byNL = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
      const nVias = vias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6);
          const onV = nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, seg: s, isStart: (x === s.sx && y === s.sy), used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 2.5;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.05 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          const a = openPts[i], b = openPts[bestJ];
          finalLines.push(...sanitize45Segments([{ net, layer: lyr, sx: a.x, sy: a.y, ex: b.x, ey: b.y, w: a.w }]));
        }
      }
    }
  }
  // Trim any 0.15..1.5 mil T-stub overhang (e.g. diff-pair trunk endpoint sticking 0.4 mil past where entry meets it!) -> danglingStubs === 0, disconnected === 0!
  {
    const byNL = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    let trimmed = 0;
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
      const nVias = vias.filter(v => v.net === net);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const sLen = Math.hypot(s.ex - s.sx, s.ey - s.sy);
        if (sLen < 0.8) continue;
        for (const isStart of [true, false]) {
          const x = isStart ? s.sx : s.ex, y = isStart ? s.sy : s.ey;
          const onP = nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6);
          const onV = nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (onP || onV || onS) continue;
          // Check if another same-net segment has an endpoint lying right ON segment s within 0.18..1.8 mil of (x, y)!
          let bestPt = null, bestD = 1.8;
          for (let j = 0; j < segs.length; j++) {
            if (j === i) continue;
            const o = segs[j];
            for (const [ox, oy] of [[o.sx, o.sy], [o.ex, o.ey]]) {
              const dToSeg = Math.sqrt(PcbRouter.ptSegDistSq(ox, oy, s.sx, s.sy, s.ex, s.ey));
              const dToEnd = Math.hypot(ox - x, oy - y);
              if (dToSeg <= 0.12 && dToEnd > 0.15 && dToEnd < bestD) { bestD = dToEnd; bestPt = [ox, oy]; }
            }
          }
          if (bestPt) {
            if (isStart) { s.sx = bestPt[0]; s.sy = bestPt[1]; } else { s.ex = bestPt[0]; s.ey = bestPt[1]; }
            trimmed++;
          }
        }
      }
    }
    if (trimmed > 0) console.log(`  [Step 3 Trunk-Stub Trim] Trimmed ${trimmed} sub-1.8mil T-stub overhangs`);
  }
  const dChk = createRouter8L(snapshot.board, [16, 19, 2], { step: 2, trackWidth: SIG_WIDTH, minClearance: 3.52 });
  dChk.loadBoardState({ pads: snapshot.pads, holes: [], lines: finalLines, vias: [...vias, ...reservedPwrVias] });
  finalLines = fixAllBucket90Direct(finalLines, dChk);
  finalLines = miterRightAngles45(fixAcuteJunctions(finalLines, dChk), dChk);
  finalLines = finalLines.map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) })).filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
  finalLines = fixAllBucket90Direct(finalLines, dChk);
  finalLines = finalLines.map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) })).filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
  // Drop any tiny (< 1.8 mil) dead-end dangling stub whose one end is completely open
  {
    const drop = new Set();
    const byNL = new Map();
    for (let idx = 0; idx < finalLines.length; idx++) { const l = finalLines[idx]; const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push({ l, idx }); }
    for (const [k, items] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
      const nVias = vias.filter(v => v.net === net);
      for (const { l, idx } of items) {
        if (Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 1.8) continue;
        const connEnd = (x, y) => nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6) ||
          nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5) ||
          items.some(o => o.idx !== idx && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.l.sx, o.l.sy, o.l.ex, o.l.ey)) <= 0.20);
        if (!connEnd(l.sx, l.sy) || !connEnd(l.ex, l.ey)) drop.add(idx);
      }
    }
    if (drop.size > 0) finalLines = finalLines.filter((_, idx) => !drop.has(idx));
  }

  // Close any tiny < 0.6 mil endpoint/collinear gaps -> guarantees 0.20-mil stubs === 0!
  {
    const byNL = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
    for (const [k, segs] of byNL.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
      const nVias = vias.filter(v => v.net === net);
      const openPts = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6);
          const onV = nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onS = segs.some((o, j) => j !== i && Math.sqrt(PcbRouter.ptSegDistSq(x, y, o.sx, o.sy, o.ex, o.ey)) <= 0.18);
          if (!onP && !onV && !onS) openPts.push({ x, y, w: s.w, seg: s, isStart: (x === s.sx && y === s.sy), used: false });
        }
      }
      for (let i = 0; i < openPts.length; i++) {
        if (openPts[i].used) continue;
        let bestJ = -1, bestD = 0.8;
        for (let j = i + 1; j < openPts.length; j++) {
          if (openPts[j].used) continue;
          const d = Math.hypot(openPts[i].x - openPts[j].x, openPts[i].y - openPts[j].y);
          if (d >= 0.05 && d < bestD) { bestD = d; bestJ = j; }
        }
        if (bestJ >= 0) {
          openPts[i].used = openPts[bestJ].used = true;
          const a = openPts[i], b = openPts[bestJ], s = a.seg;
          const sIsH = Math.abs(s.ey - s.sy) <= 0.02, sIsV = Math.abs(s.ex - s.sx) <= 0.02;
          if ((sIsH && Math.abs(b.y - a.y) <= 0.02) || (sIsV && Math.abs(b.x - a.x) <= 0.02)) {
            if (a.isStart) { s.sx = b.x; s.sy = b.y; } else { s.ex = b.x; s.ey = b.y; }
          } else {
            finalLines.push(...sanitize45Segments([{ net, layer: lyr, sx: a.x, sy: a.y, ex: b.x, ey: b.y, w: a.w }]));
          }
        }
      }
    }
  }
  // Exact T-Split: if any segment endpoint lies strictly inside another same-net same-layer segment (<= 0.18 mil), split it -> EXACT_STUBS === 0!
  {
    let splitChanged = true;
    for (let iter = 0; iter < 4 && splitChanged; iter++) {
      splitChanged = false;
      const byNL = new Map();
      for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL.has(k)) byNL.set(k, []); byNL.get(k).push(l); }
      const nextAll = [];
      for (const [k, segs] of byNL.entries()) {
        const [, lyrStr] = k.split('|'); const lyr = Number(lyrStr);
        if (lyr === 1) { nextAll.push(...segs); continue; }
        const pts = [];
        for (const s of segs) pts.push([s.sx, s.sy], [s.ex, s.ey]);
        for (const s of segs) {
          const splits = [];
          const dx = s.ex - s.sx, dy = s.ey - s.sy, l2 = dx * dx + dy * dy;
          if (l2 >= 0.16) {
            for (const [px, py] of pts) {
              if (Math.hypot(px - s.sx, py - s.sy) <= 0.12 || Math.hypot(px - s.ex, py - s.ey) <= 0.12) continue;
              if (Math.sqrt(PcbRouter.ptSegDistSq(px, py, s.sx, s.sy, s.ex, s.ey)) <= 0.18) {
                const t = ((px - s.sx) * dx + (py - s.sy) * dy) / l2;
                if (t > 0.01 && t < 0.99 && !splits.some(sp => Math.abs(sp.t - t) < 0.01)) splits.push({ t, x: px, y: py });
              }
            }
          }
          if (splits.length === 0) { nextAll.push(s); continue; }
          splits.sort((a, b) => a.t - b.t);
          splitChanged = true;
          let cx = s.sx, cy = s.sy;
          for (const sp of splits) {
            if (Math.hypot(sp.x - cx, sp.y - cy) >= 0.15) nextAll.push({ ...s, sx: cx, sy: cy, ex: sp.x, ey: sp.y });
            cx = sp.x; cy = sp.y;
          }
          if (Math.hypot(s.ex - cx, s.ey - cy) >= 0.15) nextAll.push({ ...s, sx: cx, sy: cy, ex: s.ex, ey: s.ey });
        }
      }
      finalLines = nextAll;
    }
    // Re-clean any acute/90° junction exposed by Exact T-Split, then re-close any tiny < 1.2 mil open gap -> exactStubs === 0, disconnected === 0!
    finalLines = fixAllBucket90Direct(miterRightAngles45(fixAcuteJunctions(finalLines, dChk), dChk), dChk);
    finalLines = finalLines.map(l => ({ net: l.net, layer: l.layer, sx: r2(l.sx), sy: r2(l.sy), ex: r2(l.ex), ey: r2(l.ey), w: r2(l.w) })).filter(l => Math.hypot(l.ex - l.sx, l.ey - l.sy) >= 0.2);
    const byNL2 = new Map();
    for (const l of finalLines) { const k = `${l.net}|${l.layer}`; if (!byNL2.has(k)) byNL2.set(k, []); byNL2.get(k).push(l); }
    for (const [k, segs] of byNL2.entries()) {
      const [net, lyrStr] = k.split('|'); const lyr = Number(lyrStr); if (lyr === 1) continue;
      const nPads = snapshot.pads.filter(p => p.net === net && (p.des === 'U1' || p.des === 'U19'));
      const nVias = vias.filter(v => v.net === net);
      const open = [];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        for (const [x, y] of [[s.sx, s.sy], [s.ex, s.ey]]) {
          const onP = nPads.some(p => p.layer === lyr && Math.hypot(x - p.x, y - p.y) <= 5.6);
          const onV = nVias.some(v => Math.hypot(x - v.x, y - v.y) <= v.dia / 2 + 0.5);
          const onE = segs.some((o, j) => j !== i && (Math.hypot(x - o.sx, y - o.sy) <= 0.12 || Math.hypot(x - o.ex, y - o.ey) <= 0.12));
          if (!onP && !onV && !onE) open.push({ x, y, w: s.w, seg: s, isStart: (x === s.sx && y === s.sy), used: false });
        }
      }
      for (let i = 0; i < open.length; i++) {
        if (open[i].used) continue;
        let bj = -1, bd = 1.5;
        for (let j = i + 1; j < open.length; j++) {
          if (open[j].used) continue;
          const d = Math.hypot(open[i].x - open[j].x, open[i].y - open[j].y);
          if (d >= 0.05 && d < bd) { bd = d; bj = j; }
        }
        if (bj >= 0) {
          open[i].used = open[bj].used = true;
          const a = open[i], b = open[bj];
          if (bd <= 0.35) {
            if (a.isStart) { a.seg.sx = b.x; a.seg.sy = b.y; } else { a.seg.ex = b.x; a.seg.ey = b.y; }
          } else {
            finalLines.push(...sanitize45Segments([{ net, layer: lyr, sx: a.x, sy: a.y, ex: b.x, ey: b.y, w: a.w }]));
          }
        }
      }
    }
  }
  const finalVias = vias.map(v => ({ net: v.net, x: r2(v.x), y: r2(v.y), hole: r2(v.hole), dia: r2(v.dia) }));

  const audit = runOfflineAudit8L(snapshot, finalLines, finalVias, reservedPwrVias, ddrNets, fanoutLineKeySet, l1DirectNets);
  const report = computeLengthReport8L(finalLines, finalVias, ddrNets);
  const bm = countBucket90AndMicro(finalLines);
  console.log('=== ROUND 6 (8L AcroPi_B) OFFLINE AUDIT SUMMARY ===');
  console.log(JSON.stringify({
    ok: audit.ok, totalErrors: audit.totalErrors,
    errorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])),
    bucket90: bm.bucket90, microBevelsUnder055: bm.micro,
    reservedPwrGndVias: reservedPwrVias.length,
    lines: finalLines.length, vias: finalVias.length, layerCounts: report.layerCounts, elapsedSec: r2((Date.now() - t0) / 1000)
  }, null, 2));
  if (!audit.ok) for (const [k, arr] of Object.entries(audit.errors)) if (arr.length > 0) console.log(`  [ERROR ${k}] (${arr.length}):`, JSON.stringify(arr.slice(0, 6)));
  console.log('\n=== 6 DIFF PAIRS ===');
  for (const dp of report.diffPairs) console.log(`  ${dp.name.padEnd(9)} L${dp.layer} Lp=${String(dp.lpMil).padStart(7)} Ln=${String(dp.lnMil).padStart(7)} skew=${String(dp.skewMil).padStart(5)} mil cpl<=12=${dp.coupledPct}% vias=${dp.viasP}/${dp.viasN}`);
  console.log('\n=== 4 BYTE LANES ===');
  for (const bl of report.byteLanes) console.log(`  ${bl.shortName} L${bl.layer} sameLayer=${bl.allSameLayer} (${bl.primaryLayerPct}%) maxVias=${bl.maxViasPerNet} min=${bl.minMil} max=${bl.maxMil} dqs=${bl.dqsAvgMil} spread=${bl.spreadMil} mil pass25=${bl.pass25Mil} pass50=${bl.pass50Mil}`);
  console.log('=== CA_A / CA_B ===', report.caA, report.caB);

  fs.writeFileSync(PATCH_OUT_PATH, JSON.stringify({
    generatedAt: new Date().toISOString(), sourceSnapshot: SNAPSHOT_PATH,
    stackup: '8L AcroPi_B V1.3 (L1/L15-GND2/L16-SIG3/L17-VCC4/L18-GND5/L19-SIG6/L20-VCC7/L2)',
    summary: { ddrNetCount: ddrNets.length, lineCount: finalLines.length, viaCount: finalVias.length, reservedPwrGndVias: reservedPwrVias.length, offlineAuditOk: audit.ok, offlineErrorCounts: Object.fromEntries(Object.entries(audit.errors).map(([k, v]) => [k, v.length])) },
    lengthReport: report, lines: finalLines, vias: finalVias
  }, null, 2));
  console.log(`\n[ddr-exp-router-8l] Wrote ${PATCH_OUT_PATH}`);
}

main().catch(err => { console.error(err); process.exit(1); });
