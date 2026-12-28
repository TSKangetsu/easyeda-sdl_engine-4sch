/**
 * PcbRouter - Deterministic 6-Layer Hardware-Grade DRC/SI/PI Maze & Diff-Pair Router for EasyEDA Pro
 *
 * Capabilities:
 *   - Dynamic per-net-class track widths (4 mil high-speed signals up to 28 mil power/SW trunks)
 *   - Coupled Differential Pair routing + 45°-mitered serpentine skew tuning (|Lp - Ln| <= 5 mil)
 *   - True 45° chamfered corners (`chamferSegments45`) + strict >= 90° junction check (0 acute acid traps)
 *   - Tiered DFM via sizing (0.25/0.45 mm standard board vias; 0.15/0.28 mm micro-vias inside fine-pitch BGAs)
 *   - Dynamic BGA & QFN exposed-pad keepout detection (zero hardcoded IC coordinates)
 *   - Multi-plane (`Inner3` + `Inner4`) power & `GND` collision-checked stitching
 */
export class PcbRouter {
  constructor(options = {}) {
    this.boardWidth = options.boardWidth || 4000;
    this.boardHeight = options.boardHeight || 3200;
    this.step = options.step || 4; // 4.0 mil = 0.1016 mm
    this.layers = options.layers || [1, 15, 16, 17, 18, 2];
    this.trackWidth = options.trackWidth || 4.0;          // 0.1016 mm standard signal width
    this.viaHole = options.viaHole || 5.91;               // 0.150 mm BGA micro-via drill
    this.viaDia = options.viaDia || 11.9;                 // 0.302 mm BGA micro-via pad (>= 0.075 mm JLCPCB ring!)
    this.stdViaHole = options.stdViaHole || 9.84;         // 0.250 mm standard board via drill
    this.stdViaDia = options.stdViaDia || 17.8;           // 0.452 mm standard board via pad
    this.minClearance = options.minClearance || 4.30;     // > 0.107 mm (4.213 mil AcroPi A Track-to-Track)
    this.pad2TrackMin = options.pad2TrackMin || 4.30;     // > 0.107 mm (4.213 mil AcroPi A Track-to-SMD)
    this.via2TrackMin = options.via2TrackMin || 4.26;     // > 0.107 mm (4.213 mil AcroPi A Track-to-Via)
    this.pad2ViaMin = options.pad2ViaMin || 5.15;         // > 0.127 mm (5.000 mil AcroPi A Via-to-SMD)
    this.hole2HoleMin = options.hole2HoleMin || 12.00;    // > 0.300 mm (11.811 mil AcroPi A Hole-to-Hole)
    this.hole2TrackMin = options.hole2TrackMin || 7.08;   // > 0.178 mm (7.008 mil JLCPCB Hole-to-Copper)
    this.viaPenalty = options.viaPenalty || 12.0;         // Grid-unit cost of placing a new layer-change via
    this.margin = options.margin || 36;                   // > 0.300 mm board outline clearance
    this.forbidPlanarLayers = new Set(options.forbidPlanarLayers || []);

    this.W = Math.floor(this.boardWidth / this.step) + 1;
    this.H = Math.floor(this.boardHeight / this.step) + 1;
    this.L = this.layers.length;
    this.layerToIdx = new Map(this.layers.map((id, idx) => [id, idx]));

    const area = this.W * this.H;
    const total = this.L * area;
    this.area = area;
    this.total = total;

    // Ownership arrays: 0 = free, >0 = reserved by netId, -1 = multi-net / hard blocked
    this.trackOwner = new Int16Array(total);
    this.viaOwner = new Int16Array(area);
    this.existingViaNet = new Int16Array(area);

    // Zero-GC A* buffers with in-place decrease-key indexed binary heap + closed set
    this.gScore = new Float32Array(total);
    this.visited = new Int32Array(total);
    this.closed = new Int32Array(total);
    this.parent = new Int32Array(total);
    this.inDir = new Uint8Array(total);
    this.stamp = 1;

    this.heapNodes = new Int32Array(total);
    this.heapPrio = new Float32Array(total);
    this.inHeap = new Int32Array(total);
    this.heapIdx = new Int32Array(total);

    this.netToId = new Map();
    this.nextNetId = 1;

    this.pads = [];
    this.lines = [];
    this.vias = [];
    this.holes = [];
    this.bgaBoxes = [];
    this.exposedThermalBoxes = [];
  }

  getNetId(net) {
    const n = (net || '').trim();
    if (!n) return -1;
    let id = this.netToId.get(n);
    if (!id) {
      id = this.nextNetId++;
      this.netToId.set(n, id);
    }
    return id;
  }

  claim(arr, idx, netId) {
    if (netId < 0) {
      arr[idx] = -1;
      return;
    }
    const cur = arr[idx];
    if (cur === 0) arr[idx] = netId;
    else if (cur !== netId) arr[idx] = -1;
  }

  static ptSegDistSq(px, py, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-8) return (px - ax) ** 2 + (py - ay) ** 2;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
    return (px - (ax + t * vx)) ** 2 + (py - (ay + t * vy)) ** 2;
  }

  static segSegDistSq(ax, ay, bx, by, cx, cy, dx, dy) {
    const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) =>
      (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
    const o1 = ccw(ax, ay, bx, by, cx, cy);
    const o2 = ccw(ax, ay, bx, by, dx, dy);
    const o3 = ccw(cx, cy, dx, dy, ax, ay);
    const o4 = ccw(cx, cy, dx, dy, bx, by);
    if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
      return 0;
    }
    return Math.min(
      PcbRouter.ptSegDistSq(ax, ay, cx, cy, dx, dy),
      PcbRouter.ptSegDistSq(bx, by, cx, cy, dx, dy),
      PcbRouter.ptSegDistSq(cx, cy, ax, ay, bx, by),
      PcbRouter.ptSegDistSq(dx, dy, ax, ay, bx, by)
    );
  }

  static ptRectDistSq(px, py, cx, cy, hw, hh) {
    const dx = Math.max(0, Math.abs(px - cx) - hw);
    const dy = Math.max(0, Math.abs(py - cy) - hh);
    return dx * dx + dy * dy;
  }

  /**
   * Load full board state and dynamically derive BGA & exposed thermal keepout regions.
   */
  loadBoardState({ pads = [], lines = [], vias = [], holes = [] }) {
    this.trackOwner.fill(0);
    this.viaOwner.fill(0);
    this.existingViaNet.fill(0);
    this.pads = [];
    this.lines = [];
    this.vias = [];
    this.holes = [];
    this.bgaBoxes = [];
    this.exposedThermalBoxes = [];

    const { W, H, L, step, margin, boardWidth, boardHeight } = this;

    // 1. Board edge margins
    for (let gy = 0; gy < H; gy++) {
      const y = gy * step;
      const yOut = y < margin || y > boardHeight - margin;
      for (let gx = 0; gx < W; gx++) {
        const x = gx * step;
        if (yOut || x < margin || x > boardWidth - margin) {
          const aIdx = gy * W + gx;
          this.viaOwner[aIdx] = -1;
          for (let l = 0; l < L; l++) {
            this.trackOwner[l * this.area + aIdx] = -1;
          }
        }
      }
    }

    // 2. Drill / thermal hole obstacles across all layers
    for (const h of holes) {
      this.addHoleObstacle(h);
    }

    // 3. Component pads
    const byDes = new Map();
    for (const p of pads) {
      this.addPadObstacle(p);
      if (p.des && !p.isTH) {
        if (!byDes.has(p.des)) {
          byDes.set(p.des, { des: p.des, cnt: 0, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
        }
        const g = byDes.get(p.des);
        g.cnt++;
        g.minX = Math.min(g.minX, p.x);
        g.maxX = Math.max(g.maxX, p.x);
        g.minY = Math.min(g.minY, p.y);
        g.maxY = Math.max(g.maxY, p.y);
      }
    }
    for (const g of byDes.values()) {
      if (g.cnt >= 48) {
        this.bgaBoxes.push(g);
      }
    }

    // 4. Existing routed tracks
    for (const l of lines) {
      this.addLineObstacle(l);
    }

    // 5. Existing vias
    for (const v of vias) {
      this.addViaObstacle(v);
    }
  }

  isInsideFinePitchZone(x, y, pad = 45) {
    for (const b of this.bgaBoxes) {
      if (x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad) {
        return true;
      }
    }
    return false;
  }

  isInsideExposedThermalBox(x, y, pad = 16) {
    for (const b of this.exposedThermalBoxes) {
      if (x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad) {
        return true;
      }
    }
    return false;
  }

  addHoleObstacle(h) {
    const netId = this.getNetId(h.net);
    const holeObj = { x: h.x, y: h.y, r: h.r || 8, net: (h.net || '').trim(), netId };
    this.holes.push(holeObj);

    const trackR = holeObj.r + this.trackWidth / 2 + this.hole2TrackMin;
    const viaR = holeObj.r + Math.max(this.viaDia / 2 + this.minClearance + 1.0, this.viaHole / 2 + this.hole2HoleMin);
    const maxR = Math.max(trackR, viaR);

    const gx0 = Math.max(0, Math.floor((holeObj.x - maxR) / this.step));
    const gx1 = Math.min(this.W - 1, Math.ceil((holeObj.x + maxR) / this.step));
    const gy0 = Math.max(0, Math.floor((holeObj.y - maxR) / this.step));
    const gy1 = Math.min(this.H - 1, Math.ceil((holeObj.y + maxR) / this.step));

    const trackRSq = trackR * trackR;
    const viaRSq = viaR * viaR;
    for (let gy = gy0; gy <= gy1; gy++) {
      const dy = gy * this.step - holeObj.y;
      for (let gx = gx0; gx <= gx1; gx++) {
        const dx = gx * this.step - holeObj.x;
        const d2 = dx * dx + dy * dy;
        const aIdx = gy * this.W + gx;
        if (d2 <= viaRSq) this.viaOwner[aIdx] = -1;
        if (d2 <= trackRSq) {
          for (let l = 0; l < this.L; l++) {
            this.claim(this.trackOwner, l * this.area + aIdx, netId);
          }
        }
      }
    }
  }

  addPadObstacle(p) {
    const netId = this.getNetId(p.net);
    const rot = (((p.rot || 0) % 180) + 180) % 180;
    const pw = Number(p.pw || 16);
    const ph = Number(p.ph || pw);
    const isTH = Boolean(p.isTH || p.layer === 12);
    const shape = String(p.shape || '').toUpperCase();
    const isRound = Boolean(isTH || shape === 'ELLIPSE' || shape === 'CIRCLE');
    let hw, hh;
    if (isRound) {
      const rMax = Math.max(pw / 2, ph / 2, p.holeRad || 0);
      hw = rMax;
      hh = rMax;
    } else if (Math.abs(rot - 90) < 10) {
      hw = ph / 2;
      hh = pw / 2;
    } else if (rot < 10 || rot > 170) {
      hw = pw / 2;
      hh = ph / 2;
    } else {
      hw = Math.hypot(pw, ph) / 2;
      hh = hw;
    }

    const isExposedThermalGnd = /^U\d+$/i.test(p.des || '') && p.net === 'GND' && Math.min(hw, hh) >= 45 && !isTH;
    if (isExposedThermalGnd) {
      this.exposedThermalBoxes.push({
        minX: p.x - hw,
        maxX: p.x + hw,
        minY: p.y - hh,
        maxY: p.y + hh
      });
    }

    const padObj = {
      id: p.id,
      des: p.des || '',
      padNum: String(p.padNum || ''),
      net: (p.net || '').trim(),
      netId,
      layer: p.layer ?? 1,
      x: p.x,
      y: p.y,
      hw,
      hh,
      isRound,
      isTH,
      isExposedThermalGnd
    };
    this.pads.push(padObj);

    const trackMargin = this.trackWidth / 2 + (isTH ? Math.max(this.hole2TrackMin, this.pad2TrackMin + 1.0) : this.pad2TrackMin);
    const viaMargin = Math.max(
      this.viaDia / 2 + (isTH ? Math.max(this.hole2TrackMin + 2.5, 10.5) : this.pad2ViaMin),
      this.viaHole / 2 + this.hole2TrackMin
    );
    const maxRx = Math.max(hw + viaMargin, hw + trackMargin);
    const maxRy = Math.max(hh + viaMargin, hh + trackMargin);

    const gx0 = Math.max(0, Math.floor((p.x - maxRx) / this.step));
    const gx1 = Math.min(this.W - 1, Math.ceil((p.x + maxRx) / this.step));
    const gy0 = Math.max(0, Math.floor((p.y - maxRy) / this.step));
    const gy1 = Math.min(this.H - 1, Math.ceil((p.y + maxRy) / this.step));

    const padLayerIdx = this.layerToIdx.get(padObj.layer);
    const tClrSq = trackMargin * trackMargin;
    const vClrSq = viaMargin * viaMargin;
    const holeOnPadMargin = this.viaDia / 2 + 3.0;
    const hopSq = holeOnPadMargin * holeOnPadMargin;

    for (let gy = gy0; gy <= gy1; gy++) {
      const py = gy * this.step;
      for (let gx = gx0; gx <= gx1; gx++) {
        const px = gx * this.step;
        let d2;
        if (isRound) {
          const distEdge = Math.max(0, Math.hypot(px - p.x, py - p.y) - hw);
          d2 = distEdge * distEdge;
        } else {
          d2 = PcbRouter.ptRectDistSq(px, py, p.x, p.y, hw, hh);
        }
        const aIdx = gy * this.W + gx;

        if (d2 <= hopSq || padObj.isTH || isExposedThermalGnd) {
          if (d2 <= vClrSq) this.viaOwner[aIdx] = -1;
        } else if (d2 <= vClrSq) {
          if (padObj.layer === 1 || padObj.layer === 2) {
            this.claim(this.viaOwner, aIdx, netId);
          }
        }

        if (d2 <= tClrSq) {
          if (padObj.isTH || isExposedThermalGnd) {
            for (let l = 0; l < this.L; l++) {
              this.claim(this.trackOwner, l * this.area + aIdx, netId);
            }
          } else if (padLayerIdx !== undefined) {
            this.claim(this.trackOwner, padLayerIdx * this.area + aIdx, netId);
          }
        }
      }
    }
  }

  addLineObstacle(l) {
    const netId = this.getNetId(l.net);
    const w = l.w || this.trackWidth;
    const lineObj = {
      id: l.id,
      net: (l.net || '').trim(),
      netId,
      layer: l.layer ?? 1,
      sx: l.sx,
      sy: l.sy,
      ex: l.ex,
      ey: l.ey,
      w
    };
    this.lines.push(lineObj);

    const lIdx = this.layerToIdx.get(lineObj.layer);
    const tClr = w / 2 + this.trackWidth / 2 + this.minClearance;
    const vClr = Math.max(w / 2 + this.viaDia / 2 + this.via2TrackMin, w / 2 + this.viaHole / 2 + this.hole2TrackMin);
    const maxR = Math.max(tClr, vClr);

    const gx0 = Math.max(0, Math.floor((Math.min(l.sx, l.ex) - maxR) / this.step));
    const gx1 = Math.min(this.W - 1, Math.ceil((Math.max(l.sx, l.ex) + maxR) / this.step));
    const gy0 = Math.max(0, Math.floor((Math.min(l.sy, l.ey) - maxR) / this.step));
    const gy1 = Math.min(this.H - 1, Math.ceil((Math.max(l.sy, l.ey) + maxR) / this.step));

    const tClrSq = tClr * tClr;
    const vClrSq = vClr * vClr;
    for (let gy = gy0; gy <= gy1; gy++) {
      const py = gy * this.step;
      for (let gx = gx0; gx <= gx1; gx++) {
        const px = gx * this.step;
        const d2 = PcbRouter.ptSegDistSq(px, py, l.sx, l.sy, l.ex, l.ey);
        const aIdx = gy * this.W + gx;
        if (d2 <= vClrSq) {
          this.claim(this.viaOwner, aIdx, netId);
        }
        if (lIdx !== undefined && d2 <= tClrSq) {
          this.claim(this.trackOwner, lIdx * this.area + aIdx, netId);
        }
      }
    }
  }

  addViaObstacle(v) {
    const netId = this.getNetId(v.net);
    const hole = v.hole || this.viaHole;
    const dia = v.dia || this.viaDia;
    const viaObj = {
      id: v.id,
      net: (v.net || '').trim(),
      netId,
      x: v.x,
      y: v.y,
      hole,
      dia
    };
    this.vias.push(viaObj);

    const tClr = Math.max(dia / 2 + this.trackWidth / 2 + this.via2TrackMin, hole / 2 + this.trackWidth / 2 + this.hole2TrackMin);
    const vHard = Math.max(
      hole / 2 + this.viaHole / 2 + this.hole2HoleMin,
      dia / 2 + this.viaDia / 2 + this.pad2ViaMin
    );
    const maxR = Math.max(tClr, vHard);

    const gx0 = Math.max(0, Math.floor((v.x - maxR) / this.step));
    const gx1 = Math.min(this.W - 1, Math.ceil((v.x + maxR) / this.step));
    const gy0 = Math.max(0, Math.floor((v.y - maxR) / this.step));
    const gy1 = Math.min(this.H - 1, Math.ceil((v.y + maxR) / this.step));

    const tClrSq = tClr * tClr;
    const vHardSq = vHard * vHard;
    const concentricSq = Math.max(1.0, (dia / 2 - this.trackWidth / 2 - 0.3) ** 2);
    for (let gy = gy0; gy <= gy1; gy++) {
      const py = gy * this.step;
      for (let gx = gx0; gx <= gx1; gx++) {
        const px = gx * this.step;
        const d2 = (px - v.x) ** 2 + (py - v.y) ** 2;
        const aIdx = gy * this.W + gx;
        if (d2 <= concentricSq && netId > 0) {
          this.existingViaNet[aIdx] = netId;
        }
        if (d2 <= vHardSq) {
          this.viaOwner[aIdx] = -1;
        }
        if (d2 <= tClrSq) {
          for (let l = 0; l < this.L; l++) {
            this.claim(this.trackOwner, l * this.area + aIdx, netId);
          }
        }
      }
    }
  }

  /**
   * Exact continuous clearance check for arbitrary-width / 45° segments.
   */
  isContinuousSegSafe(netId, layer, x1, y1, x2, y2, w = this.trackWidth) {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.05) return true;
    const hw = w / 2;
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
    if (minX < 28 + hw || maxX > this.boardWidth - 28 - hw || minY < 28 + hw || maxY > this.boardHeight - 28 - hw) {
      return false;
    }

    for (const h of this.holes) {
      if (h.netId === netId) continue;
      const clr = h.r + hw + this.hole2TrackMin;
      if (PcbRouter.ptSegDistSq(h.x, h.y, x1, y1, x2, y2) < clr * clr) return false;
    }
    const segLen = Math.hypot(x2 - x1, y2 - y1);
    const samples = Math.max(8, Math.min(48, Math.ceil(segLen / 3)));
    for (const p of this.pads) {
      if (p.netId === netId) continue;
      if (!p.isTH && !p.isExposedThermalGnd && p.layer !== layer) continue;
      const clr = hw + (p.isTH ? this.hole2TrackMin : this.pad2TrackMin);
      if (p.x + p.hw + clr < minX || p.x - p.hw - clr > maxX ||
          p.y + p.hh + clr < minY || p.y - p.hh - clr > maxY) continue;
      for (let k = 0; k <= samples; k++) {
        const sx = x1 + ((x2 - x1) * k) / samples;
        const sy = y1 + ((y2 - y1) * k) / samples;
        if (p.isRound) {
          const de = Math.max(0, Math.hypot(sx - p.x, sy - p.y) - p.hw);
          if (de * de < clr * clr) return false;
        } else {
          if (PcbRouter.ptRectDistSq(sx, sy, p.x, p.y, p.hw, p.hh) < clr * clr) return false;
        }
      }
    }
    for (const v of this.vias) {
      if (v.netId === netId) continue;
      const clr = Math.max(v.dia / 2 + hw + this.via2TrackMin, v.hole / 2 + hw + this.hole2TrackMin);
      if (PcbRouter.ptSegDistSq(v.x, v.y, x1, y1, x2, y2) < clr * clr) return false;
    }
    for (const l of this.lines) {
      if (l.netId === netId || l.layer !== layer) continue;
      const clr = l.w / 2 + hw + this.minClearance;
      if (Math.max(l.sx, l.ex) + clr < minX || Math.min(l.sx, l.ex) - clr > maxX ||
          Math.max(l.sy, l.ey) + clr < minY || Math.min(l.sy, l.ey) - clr > maxY) continue;
      if (PcbRouter.segSegDistSq(x1, y1, x2, y2, l.sx, l.sy, l.ex, l.ey) < clr * clr) return false;
    }
    return true;
  }

  /**
   * Exact continuous clearance check for placing a via of (hole, dia) at (vx, vy).
   */
  isContinuousViaSafe(netId, vx, vy, hole, dia) {
    const vr = dia / 2;
    if (vx < 32 + vr || vx > this.boardWidth - 32 - vr || vy < 32 + vr || vy > this.boardHeight - 32 - vr) {
      return false;
    }
    if (this.isInsideExposedThermalBox(vx, vy, vr + 8)) return false;

    for (const h of this.holes) {
      const clr = Math.max(h.r + hole / 2 + this.hole2HoleMin, h.r + vr + this.hole2TrackMin);
      if ((h.x - vx) ** 2 + (h.y - vy) ** 2 < clr * clr) return false;
    }
    for (const p of this.pads) {
      // STRICT NO-VIA-IN-PAD across ALL SMD, TH, same-net, and NC pads (eliminates Hole Falls on Pad!)
      const clr = (p.netId > 0 && p.netId === netId && !p.isTH)
        ? (vr + 3.0)
        : Math.max(vr + (p.isTH ? Math.max(this.hole2TrackMin + 2.5, 10.5) : this.pad2ViaMin), hole / 2 + this.hole2TrackMin);
      if (p.isRound) {
        const de = Math.max(0, Math.hypot(vx - p.x, vy - p.y) - p.hw);
        if (de < clr) return false;
      } else {
        if (PcbRouter.ptRectDistSq(vx, vy, p.x, p.y, p.hw, p.hh) < clr * clr) return false;
      }
    }
    for (const v of this.vias) {
      const clr = Math.max(
        v.hole / 2 + hole / 2 + this.hole2HoleMin,
        v.dia / 2 + vr + (v.netId === netId ? 2.5 : this.pad2ViaMin)
      );
      if ((v.x - vx) ** 2 + (v.y - vy) ** 2 < clr * clr) return false;
    }
    for (const l of this.lines) {
      if (l.netId === netId) continue;
      const clr = Math.max(l.w / 2 + vr + this.via2TrackMin, l.w / 2 + hole / 2 + this.hole2TrackMin);
      if (PcbRouter.ptSegDistSq(vx, vy, l.sx, l.sy, l.ex, l.ey) < clr * clr) return false;
    }
    return true;
  }

  /**
   * Choose standard 0.25/0.45mm via outside fine-pitch BGA zones, falling back to micro-via only if tight.
   */
  chooseSafeVia(netId, vx, vy) {
    if (!this.isInsideFinePitchZone(vx, vy, 45)) {
      if (this.isContinuousViaSafe(netId, vx, vy, this.stdViaHole, this.stdViaDia)) {
        return { hole: this.stdViaHole, dia: this.stdViaDia };
      }
    }
    if (this.isContinuousViaSafe(netId, vx, vy, this.viaHole, this.viaDia)) {
      return { hole: this.viaHole, dia: this.viaDia };
    }
    return null;
  }

  /**
   * Ensure segment (x1,y1)->(x2,y2) does NOT form an acute (< 88 deg) acid-trap junction
   * with any existing same-net segment on `layer` at either endpoint.
   */
  isJunctionAngleSafe(netId, layer, x1, y1, x2, y2, extraSegs = []) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.2) return true;
    const checkEndpoint = (px, py, outVx, outVy, seg) => {
      let otherVx = null, otherVy = null;
      const slen = Math.hypot(seg.ex - seg.sx, seg.ey - seg.sy);
      if (slen < 0.2) return true;
      if (Math.hypot(seg.sx - px, seg.sy - py) < 0.6) {
        otherVx = (seg.ex - seg.sx) / slen;
        otherVy = (seg.ey - seg.sy) / slen;
      } else if (Math.hypot(seg.ex - px, seg.ey - py) < 0.6) {
        otherVx = (seg.sx - seg.ex) / slen;
        otherVy = (seg.sy - seg.ey) / slen;
      } else if (PcbRouter.ptSegDistSq(px, py, seg.sx, seg.sy, seg.ex, seg.ey) < 0.36) {
        // Interior T-junction split: EasyEDA splits `seg` into BOTH directions, so `outV` must be perpendicular (90°)
        const ux = (seg.ex - seg.sx) / slen, uy = (seg.ey - seg.sy) / slen;
        return Math.abs(outVx * ux + outVy * uy) <= 0.052;
      }
      if (otherVx === null) return true;
      // Both rays leave (px, py); interior angle < 87 deg <=> dot > 0.052
      const dot = outVx * otherVx + outVy * otherVy;
      return dot <= 0.052;
    };

    const vxS = (x2 - x1) / len, vyS = (y2 - y1) / len;
    const vxE = -vxS, vyE = -vyS;
    const checkInteriorCross = (seg) => {
      const slen = Math.hypot(seg.ex - seg.sx, seg.ey - seg.sy);
      if (slen < 0.2) return true;
      if (Math.hypot(seg.sx - x1, seg.sy - y1) < 0.6 || Math.hypot(seg.ex - x1, seg.ey - y1) < 0.6 ||
          Math.hypot(seg.sx - x2, seg.sy - y2) < 0.6 || Math.hypot(seg.ex - x2, seg.ey - y2) < 0.6) {
        return true;
      }
      if (PcbRouter.segSegDistSq(x1, y1, x2, y2, seg.sx, seg.sy, seg.ex, seg.ey) < 0.36) {
        return Math.abs(vxS * (seg.ex - seg.sx) / slen + vyS * (seg.ey - seg.sy) / slen) <= 0.052;
      }
      return true;
    };
    for (const l of this.lines) {
      if (l.netId !== netId || l.layer !== layer) continue;
      if (!checkEndpoint(x1, y1, vxS, vyS, l)) return false;
      if (!checkEndpoint(x2, y2, vxE, vyE, l)) return false;
      if (!checkInteriorCross(l)) return false;
    }
    for (const l of extraSegs) {
      if (l.layer !== layer) continue;
      if (!checkEndpoint(x1, y1, vxS, vyS, l)) return false;
      if (!checkEndpoint(x2, y2, vxE, vyE, l)) return false;
      if (!checkInteriorCross(l)) return false;
    }
    return true;
  }

  /**
   * Build a clean 45°-beveled or orthogonal pad-to-grid entry stub without < 2 mil fragments or acute angles.
   */
  buildCleanEntryStub(netId, layerId, sx, sy, ax, ay, stubW) {
    const dist = Math.hypot(ax - sx, ay - sy);
    if (dist < 0.25) return [[sx, sy]];

    const dx = ax - sx;
    const dy = ay - sy;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const signX = dx >= 0 ? 1 : -1;
    const signY = dy >= 0 ? 1 : -1;

    const candidates = [];
    if (adx < 0.25 || ady < 0.25 || Math.abs(adx - ady) < 0.25) {
      candidates.push([[sx, sy], [ax, ay]]);
    } else {
      // True 45° + straight 2-segment bevel (eliminates 90° hooks AND tiny micro-stubs!)
      const diag = Math.min(adx, ady);
      // Option 1: 45° from pad/via, then straight onto grid
      candidates.push([[sx, sy], [sx + signX * diag, sy + signY * diag], [ax, ay]]);
      // Option 2: straight from pad/via, then 45° onto grid
      if (adx > ady) {
        candidates.push([[sx, sy], [ax - signX * diag, sy], [ax, ay]]);
      } else {
        candidates.push([[sx, sy], [sx, ay - signY * diag], [ax, ay]]);
      }
      // Option 3: orthogonal fallback only if both legs >= 2.5 mil
      if (adx >= 2.5 && ady >= 2.5) {
        candidates.push([[sx, sy], [ax, sy], [ax, ay]]);
        candidates.push([[sx, sy], [sx, ay], [ax, ay]]);
      }
    }

    for (const pts of candidates) {
      let ok = true;
      const built = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        if (Math.hypot(x2 - x1, y2 - y1) < 0.2) continue;
        if (!this.isContinuousSegSafe(netId, layerId, x1, y1, x2, y2, stubW)) { ok = false; break; }
        if (!this.isJunctionAngleSafe(netId, layerId, x1, y1, x2, y2, built)) { ok = false; break; }
        built.push({ layer: layerId, sx: x1, sy: y1, ex: x2, ey: y2 });
      }
      if (ok) return pts;
    }
    return null;
  }

  /**
   * Collect legal grid anchor states (l, gx, gy) across the connected copper island containing (px, py).
   */
  collectEndpointAnchors(netId, px, py, targetX = px, targetY = py, routeWidth = this.trackWidth, preferredLayers = null) {
    const netLines = this.lines.filter(l => l.netId === netId);
    const netVias = this.vias.filter(v => v.netId === netId);
    const usedLine = new Uint8Array(netLines.length);
    const usedVia = new Uint8Array(netVias.length);
    const seedPad = this.pads.find(p => p.netId === netId && Math.hypot(p.x - px, p.y - py) <= Math.max(4.5, p.hw, p.hh));
    const initLayer = seedPad ? (seedPad.isTH ? 'ALL' : seedPad.layer) : null;
    const initRad = seedPad ? Math.max(1.5, Math.min(seedPad.hw, seedPad.hh) * 0.85) : 1.5;
    const queue = [{ type: 'pt', x: px, y: py, r: initRad, layer: initLayer }];
    const seedPoints = [{ x: px, y: py, layer: initLayer, isOrigin: true }];

    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur.type === 'pt') {
        const tolSq = cur.r * cur.r;
        for (let i = 0; i < netVias.length; i++) {
          if (usedVia[i]) continue;
          const v = netVias[i];
          if ((v.x - cur.x) ** 2 + (v.y - cur.y) ** 2 <= (cur.r + v.dia / 2 - 0.3) ** 2) {
            usedVia[i] = 1;
            queue.push({ type: 'via', v });
            seedPoints.push({ x: v.x, y: v.y, layer: 'ALL', isVia: true });
          }
        }
        for (let i = 0; i < netLines.length; i++) {
          if (usedLine[i]) continue;
          const l = netLines[i];
          if (cur.layer !== null && cur.layer !== 'ALL' && l.layer !== cur.layer) continue;
          if (PcbRouter.ptSegDistSq(cur.x, cur.y, l.sx, l.sy, l.ex, l.ey) <= Math.max(tolSq, (l.w / 2 + 0.3) ** 2)) {
            usedLine[i] = 1;
            queue.push({ type: 'line', l });
            seedPoints.push({ x: l.sx, y: l.sy, layer: l.layer });
            seedPoints.push({ x: l.ex, y: l.ey, layer: l.layer });
            const len = Math.hypot(l.ex - l.sx, l.ey - l.sy);
            if (len > 32) {
              const steps = Math.min(8, Math.floor(len / 28));
              for (let k = 1; k < steps; k++) {
                seedPoints.push({
                  x: l.sx + ((l.ex - l.sx) * k) / steps,
                  y: l.sy + ((l.ey - l.sy) * k) / steps,
                  layer: l.layer
                });
              }
            }
          }
        }
      } else if (cur.type === 'via') {
        const v = cur.v;
        for (let i = 0; i < netLines.length; i++) {
          if (usedLine[i]) continue;
          const l = netLines[i];
          const rTouch = v.dia / 2 + l.w / 2 - 0.4;
          if (PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey) <= rTouch * rTouch) {
            usedLine[i] = 1;
            queue.push({ type: 'line', l });
            seedPoints.push({ x: l.sx, y: l.sy, layer: l.layer });
            seedPoints.push({ x: l.ex, y: l.ey, layer: l.layer });
          }
        }
      } else if (cur.type === 'line') {
        const l = cur.l;
        for (let i = 0; i < netVias.length; i++) {
          if (usedVia[i]) continue;
          const v = netVias[i];
          if (PcbRouter.ptSegDistSq(v.x, v.y, l.sx, l.sy, l.ex, l.ey) <= (v.dia / 2 + l.w / 2 - 0.4) ** 2) {
            usedVia[i] = 1;
            queue.push({ type: 'via', v });
            seedPoints.push({ x: v.x, y: v.y, layer: 'ALL', isVia: true });
          }
        }
        for (let i = 0; i < netLines.length; i++) {
          if (usedLine[i]) continue;
          const l2 = netLines[i];
          if (l2.layer !== l.layer) continue;
          if (PcbRouter.segSegDistSq(l.sx, l.sy, l.ex, l.ey, l2.sx, l2.sy, l2.ex, l2.ey) <= (l.w / 2 + l2.w / 2 - 0.3) ** 2) {
            usedLine[i] = 1;
            queue.push({ type: 'line', l: l2 });
            seedPoints.push({ x: l2.sx, y: l2.sy, layer: l2.layer });
            seedPoints.push({ x: l2.ex, y: l2.ey, layer: l2.layer });
            const len = Math.hypot(l2.ex - l2.sx, l2.ey - l2.sy);
            if (len > 32) {
              const steps = Math.min(8, Math.floor(len / 28));
              for (let k = 1; k < steps; k++) {
                seedPoints.push({
                  x: l2.sx + ((l2.ex - l2.sx) * k) / steps,
                  y: l2.sy + ((l2.ey - l2.sy) * k) / steps,
                  layer: l2.layer
                });
              }
            }
          }
        }
      }
    }

    seedPoints.sort((a, b) => {
      const da = Math.hypot(a.x - targetX, a.y - targetY) - (a.isVia ? 45 : 0);
      const db = Math.hypot(b.x - targetX, b.y - targetY) - (b.isVia ? 45 : 0);
      return da - db;
    });

    const anchors = [];
    const seenState = new Set();
    const extraCells = Math.max(0, Math.ceil((routeWidth - this.trackWidth) / (2 * this.step)));

    for (const sp of seedPoints.slice(0, 20)) {
      const gxCenter = Math.round(sp.x / this.step);
      const gyCenter = Math.round(sp.y / this.step);
      const padHit = this.pads.find(p => p.netId === netId && Math.hypot(p.x - sp.x, p.y - sp.y) <= Math.max(8, p.hw, p.hh));
      const onThPad = Boolean(padHit && padHit.isTH);

      // Taper short entry stub at fine-pitch SMD pads so wide power trunks enter 0603/SOT/QFN pins cleanly
      let stubW = routeWidth;
      if (padHit && !padHit.isTH) {
        const minDim = Math.min(padHit.hw, padHit.hh) * 2;
        stubW = Math.min(routeWidth, Math.max(this.trackWidth, minDim * 0.82));
      } else if (sp.isVia && this.isInsideFinePitchZone(sp.x, sp.y, 45)) {
        stubW = Math.min(routeWidth, 5.0);
      }

      const candidateLayers = [];
      if (sp.layer === 'ALL' || onThPad) {
        if (Array.isArray(preferredLayers) && preferredLayers.length > 0) {
          for (const lid of preferredLayers) {
            if (!this.forbidPlanarLayers.has(lid) && !candidateLayers.includes(lid)) candidateLayers.push(lid);
          }
        }
        for (const lid of [16, 18, 17, 2, 1, 15]) {
          if (!this.forbidPlanarLayers.has(lid) && !candidateLayers.includes(lid)) candidateLayers.push(lid);
        }
      } else if (typeof sp.layer === 'number') {
        if (!this.forbidPlanarLayers.has(sp.layer)) candidateLayers.push(sp.layer);
      } else if (padHit) {
        if (!this.forbidPlanarLayers.has(padHit.layer)) candidateLayers.push(padHit.layer);
      } else {
        candidateLayers.push(1);
      }

      let foundForSeed = 0;
      const thExtraR = onThPad && padHit ? Math.max(padHit.hw, padHit.hh) + 22 : 28;
      const maxSearchR = Math.max(5, Math.ceil(thExtraR / this.step));
      for (let r = 0; r <= maxSearchR && foundForSeed < 8; r++) {
        for (let dy = -r; dy <= r && foundForSeed < 8; dy++) {
          for (let dx = -r; dx <= r && foundForSeed < 8; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const gx = gxCenter + dx;
            const gy = gyCenter + dy;
            if (gx < 1 + extraCells || gx >= this.W - 1 - extraCells || gy < 1 + extraCells || gy >= this.H - 1 - extraCells) continue;
            const ax = gx * this.step;
            const ay = gy * this.step;
            const aIdx = gy * this.W + gx;

            for (const layerId of candidateLayers) {
              const lIdx = this.layerToIdx.get(layerId);
              if (lIdx === undefined) continue;
              const state = lIdx * this.area + aIdx;
              if (seenState.has(state)) continue;
              if (!this.isGridCellSafeForWidth(netId, lIdx, gx, gy, extraCells)) continue;

              const stubPts = this.buildCleanEntryStub(netId, layerId, sp.x, sp.y, ax, ay, stubW);
              if (stubPts) {
                seenState.add(state);
                anchors.push({
                  lIdx,
                  layerId,
                  gx,
                  gy,
                  state,
                  stubPts,
                  stubW,
                  dist: Math.hypot(ax - sp.x, ay - sp.y)
                });
                foundForSeed++;
              }
            }
          }
        }
      }
      if (anchors.length >= 44) break;
    }
    return anchors;
  }

  isGridCellSafeForWidth(netId, lIdx, gx, gy, extraCells) {
    const base = lIdx * this.area;
    // BGA / Fine-Pitch QFN Neck-Down Rule: neck down wide power trunks to standard signal width inside fine-pitch breakout rings
    if (extraCells <= 0 || this.isInsideFinePitchZone(gx * this.step, gy * this.step, 58)) {
      const own = this.trackOwner[base + gy * this.W + gx];
      return own === 0 || own === netId;
    }
    for (let oy = -extraCells; oy <= extraCells; oy++) {
      const row = base + (gy + oy) * this.W;
      for (let ox = -extraCells; ox <= extraCells; ox++) {
        const own = this.trackOwner[row + gx + ox];
        if (own !== 0 && own !== netId) return false;
      }
    }
    return true;
  }

  /**
   * Post-process orthogonal segments into crisp 45°-chamfered PCB traces while preserving 100% DRC & >= 90° junctions.
   */
  chamferSegments45(netId, segments) {
    if (segments.length < 2) return segments;
    let out = segments.map(s => ({ ...s }));

    for (let pass = 0; pass < 2; pass++) {
      const next = [];
      let i = 0;
      while (i < out.length) {
        if (i + 1 < out.length && out[i].layer === out[i + 1].layer && Math.abs(out[i].w - out[i + 1].w) < 0.2) {
          const s1 = out[i];
          const s2 = out[i + 1];
          if (Math.hypot(s1.ex - s2.sx, s1.ey - s2.sy) < 0.08) {
            const dx1 = s1.ex - s1.sx, dy1 = s1.ey - s1.sy;
            const dx2 = s2.ex - s2.sx, dy2 = s2.ey - s2.sy;
            const len1 = Math.hypot(dx1, dy1);
            const len2 = Math.hypot(dx2, dy2);
            const isOrtho1 = Math.abs(dx1) < 0.05 || Math.abs(dy1) < 0.05;
            const isOrtho2 = Math.abs(dx2) < 0.05 || Math.abs(dy2) < 0.05;
            const dot = dx1 * dx2 + dy1 * dy2;

            if (isOrtho1 && isOrtho2 && Math.abs(dot) < 1e-2 && len1 >= 6.0 && len2 >= 6.0) {
              const ux1 = dx1 / len1, uy1 = dy1 / len1;
              const ux2 = dx2 / len2, uy2 = dy2 / len2;
              const maxBev = Math.min(20, Math.floor(Math.min(len1, len2) * 0.45));
              let beveled = null;
              for (const bev of [20, 16, 12, 8, 5.5, 4]) {
                if (bev > maxBev) continue;
                const bx1 = s1.ex - ux1 * bev;
                const by1 = s1.ey - uy1 * bev;
                const bx2 = s2.sx + ux2 * bev;
                const by2 = s2.sy + uy2 * bev;
                if (this.isContinuousSegSafe(netId, s1.layer, bx1, by1, bx2, by2, s1.w) &&
                    this.isJunctionAngleSafe(netId, s1.layer, bx1, by1, bx2, by2, next)) {
                  beveled = { bx1, by1, bx2, by2 };
                  break;
                }
              }
              if (beveled) {
                if (Math.hypot(beveled.bx1 - s1.sx, beveled.by1 - s1.sy) >= 0.3) {
                  next.push({ ...s1, ex: beveled.bx1, ey: beveled.by1 });
                }
                next.push({ net: s1.net, layer: s1.layer, sx: beveled.bx1, sy: beveled.by1, ex: beveled.bx2, ey: beveled.by2, w: s1.w });
                out[i + 1] = { ...s2, sx: beveled.bx2, sy: beveled.by2 };
                i++;
                continue;
              }
            }
          }
        }
        if (Math.hypot(out[i].ex - out[i].sx, out[i].ey - out[i].sy) >= 0.3) {
          next.push(out[i]);
        }
        i++;
      }
      out = next;
    }
    return out;
  }

  /**
   * Route a single 2-terminal connection with configurable width, layer preference, and diff-pair guide corridor.
   */
  routeOneConnection(net, sx, sy, ex, ey, maxExpansions = 420000, opts = {}) {
    const netId = this.getNetId(net);
    if (netId <= 0) return null;

    const routeWidth = opts.trackWidth || this.trackWidth;
    const preferredLayers = opts.preferredLayers || null;
    const strictLayerPenalty = opts.strictLayerPenalty || 2.8;
    const guideBonusMap = opts.guideBonusMap || null; // Map<state, bonus>
    const coupleCorridor = opts.coupleCorridor || null; // { layerIdx, nearSet, strayPenalty }
    const ddrBounds = opts.ddrBounds || null;

    let starts = this.collectEndpointAnchors(netId, sx, sy, ex, ey, routeWidth, preferredLayers);
    let ends = this.collectEndpointAnchors(netId, ex, ey, sx, sy, routeWidth, preferredLayers);
    if (starts.length === 0 || ends.length === 0) {
      return null;
    }
    if (ends.length < starts.length) {
      const tmpA = starts; starts = ends; ends = tmpA;
      const tmpX = sx, tmpY = sy; sx = ex; sy = ey; ex = tmpX; ey = tmpY;
    }

    const dxArr = [1, -1, 0, 0];
    const dyArr = [0, 0, 1, -1];
    const stubPtsToSegs = (layerId, pts, w) => {
      const segs = [];
      if (pts) {
        for (let i = 0; i < pts.length - 1; i++) {
          const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
          if (Math.hypot(x2 - x1, y2 - y1) >= 0.2) {
            segs.push({ layer: layerId, sx: x1, sy: y1, ex: x2, ey: y2, w });
          }
        }
      }
      return segs;
    };

    const startOutMask = new Map();
    for (const s of starts) {
      const ax = s.gx * this.step, ay = s.gy * this.step;
      const sSegs = stubPtsToSegs(s.layerId, s.stubPts, s.stubW || routeWidth);
      let outMask = 0;
      for (let d = 0; d < 4; d++) {
        if (this.isJunctionAngleSafe(netId, s.layerId, ax, ay, ax + dxArr[d] * this.step, ay + dyArr[d] * this.step, sSegs)) {
          outMask |= (1 << d);
        }
      }
      startOutMask.set(s.state, (startOutMask.get(s.state) || 0) | outMask);
    }

    const endMap = new Map();
    const tgxRef = ends[0].gx;
    const tgyRef = ends[0].gy;
    for (const e of ends) {
      if (!endMap.has(e.state)) {
        const ax = e.gx * this.step, ay = e.gy * this.step;
        const eSegs = stubPtsToSegs(e.layerId, e.stubPts, e.stubW || routeWidth);
        let inMask = 0;
        for (let d = 0; d < 4; d++) {
          if (this.isJunctionAngleSafe(netId, e.layerId, ax - dxArr[d] * this.step, ay - dyArr[d] * this.step, ax, ay, eSegs)) {
            inMask |= (1 << d);
          }
        }
        e.inMask = inMask;
        endMap.set(e.state, e);
      }
    }
    const isDdr = /^DDR_/.test(net);
    const hWeight = isDdr ? 1.05 : (maxExpansions >= 1500000 ? 1.35 : 1.12);
    const extraCells = Math.max(0, Math.ceil((routeWidth - this.trackWidth) / (2 * this.step)));

    const stamp = ++this.stamp;
    const { W, H, L, area, trackOwner, viaOwner, existingViaNet, gScore, visited, closed, parent, inDir, heapNodes, heapPrio, inHeap, heapIdx } = this;
    let heapSize = 0;

    const netLinesByLayer = Array.from({ length: L }, (_, li) =>
      this.lines.filter(seg => seg.netId === netId && seg.layer === this.layers[li])
    );
    const isLocalJunctionSafe = (li, x1, y1, x2, y2) => {
      const segs = netLinesByLayer[li];
      if (segs.length === 0) return true;
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 0.2) return true;
      const vxS = (x2 - x1) / len, vyS = (y2 - y1) / len;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const slen = Math.hypot(s.ex - s.sx, s.ey - s.sy);
        if (slen < 0.2) continue;
        if (Math.hypot(s.sx - x1, s.sy - y1) < 0.6) {
          if (vxS * (s.ex - s.sx) / slen + vyS * (s.ey - s.sy) / slen > 0.052) return false;
        } else if (Math.hypot(s.ex - x1, s.ey - y1) < 0.6) {
          if (vxS * (s.sx - s.ex) / slen + vyS * (s.sy - s.ey) / slen > 0.052) return false;
        } else if (PcbRouter.ptSegDistSq(x1, y1, s.sx, s.sy, s.ex, s.ey) < 0.36) {
          if (Math.abs(vxS * (s.ex - s.sx) / slen + vyS * (s.ey - s.sy) / slen) > 0.052) return false;
        }
        if (Math.hypot(s.sx - x2, s.sy - y2) < 0.6) {
          if (-vxS * (s.ex - s.sx) / slen - vyS * (s.ey - s.sy) / slen > 0.052) return false;
        } else if (Math.hypot(s.ex - x2, s.ey - y2) < 0.6) {
          if (-vxS * (s.sx - s.ex) / slen - vyS * (s.sy - s.ey) / slen > 0.052) return false;
        } else if (PcbRouter.ptSegDistSq(x2, y2, s.sx, s.sy, s.ex, s.ey) < 0.36) {
          if (Math.abs(vxS * (s.ex - s.sx) / slen + vyS * (s.ey - s.sy) / slen) > 0.052) return false;
        } else if (PcbRouter.segSegDistSq(x1, y1, x2, y2, s.sx, s.sy, s.ex, s.ey) < 0.36) {
          if (Math.abs(vxS * (s.ex - s.sx) / slen + vyS * (s.ey - s.sy) / slen) > 0.052) return false;
        }
      }
      return true;
    };

    const siftUp = (i, node, prio) => {
      while (i > 0) {
        const p = (i - 1) >> 1;
        const pNode = heapNodes[p];
        const pPrio = heapPrio[p];
        if (pPrio <= prio) break;
        heapNodes[i] = pNode;
        heapPrio[i] = pPrio;
        heapIdx[pNode] = i;
        i = p;
      }
      heapNodes[i] = node;
      heapPrio[i] = prio;
      heapIdx[node] = i;
    };

    const push = (node, prio) => {
      if (inHeap[node] === stamp) {
        const curIdx = heapIdx[node];
        if (prio < heapPrio[curIdx]) {
          siftUp(curIdx, node, prio);
        }
        return;
      }
      inHeap[node] = stamp;
      siftUp(heapSize++, node, prio);
    };

    const pop = () => {
      const top = heapNodes[0];
      inHeap[top] = 0;
      heapSize--;
      if (heapSize > 0) {
        const lastN = heapNodes[heapSize];
        const lastP = heapPrio[heapSize];
        let i = 0;
        const half = heapSize >> 1;
        while (i < half) {
          let c = (i << 1) + 1;
          const r = c + 1;
          if (r < heapSize && heapPrio[r] < heapPrio[c]) c = r;
          if (lastP <= heapPrio[c]) break;
          const cNode = heapNodes[c];
          heapNodes[i] = cNode;
          heapPrio[i] = heapPrio[c];
          heapIdx[cNode] = i;
          i = c;
        }
        heapNodes[i] = lastN;
        heapPrio[i] = lastP;
        heapIdx[lastN] = i;
      }
      return top;
    };

    // Layer step costs:
    // When Layer 15 (GND2) is a pure unbroken reference plane (`forbidPlanarLayers.has(15)`),
    // SIG3 (16, H-biased) & SIG5 (18, V-biased) are the primary stripline routing layers, VCC4 (17) is secondary, Top(1)/Bot(2) are breakout/local.
    const gnd2Pure = this.forbidPlanarLayers.has(15);
    const hCost = gnd2Pure
      ? (isDdr ? [4.2, 99.0, 1.0, 2.8, 1.32, 4.6] : [3.8, 99.0, 1.0, 2.2, 1.65, 3.2])
      : (isDdr ? [4.8, 1.35, 1.0, 1.4, 5.5, 1.35] : [4.4, 2.0, 1.0, 2.4, 5.2, 2.0]);
    const vCost = gnd2Pure
      ? (isDdr ? [4.2, 99.0, 1.32, 2.6, 1.0, 4.6] : [3.8, 99.0, 1.65, 1.9, 1.0, 3.2])
      : (isDdr ? [4.8, 1.0, 1.35, 1.15, 5.5, 1.25] : [4.4, 1.0, 2.0, 1.3, 5.2, 2.0]);
    if (Array.isArray(preferredLayers) && preferredLayers.length > 0) {
      const prefSet = new Set(preferredLayers);
      for (let li = 0; li < L; li++) {
        if (!prefSet.has(this.layers[li])) {
          hCost[li] += strictLayerPenalty;
          vCost[li] += strictLayerPenalty;
        }
      }
    }

    for (const s of starts) {
      visited[s.state] = stamp;
      const layerPenalty = (s.layerId === 1 || s.layerId === 2) ? 2.6 : 0;
      gScore[s.state] = s.dist * 0.25 + layerPenalty;
      parent[s.state] = -1;
      inDir[s.state] = 0;
      const h = (Math.abs(s.gx - tgxRef) + Math.abs(s.gy - tgyRef)) * hWeight;
      push(s.state, gScore[s.state] + h);
    }

    const isForeignBgaInterior = (vx, vy) => {
      for (const b of this.bgaBoxes) {
        if (vx >= b.minX - 24 && vx <= b.maxX + 24 && vy >= b.minY - 24 && vy <= b.maxY + 24) {
          const dStartSq = (vx - sx) ** 2 + (vy - sy) ** 2;
          const dEndSq = (vx - ex) ** 2 + (vy - ey) ** 2;
          if (dStartSq > 44 * 44 && dEndSq > 44 * 44) return true;
        }
      }
      return false;
    };

    let hitEnd = null;
    let expansions = 0;

    while (heapSize > 0 && expansions < maxExpansions) {
      const u = pop();
      if (closed[u] === stamp) continue;
      closed[u] = stamp;
      if (endMap.has(u)) {
        hitEnd = endMap.get(u);
        break;
      }
      expansions++;

      const gu = gScore[u];
      const l = Math.floor(u / area);
      const rem = u - l * area;
      const gy = Math.floor(rem / W);
      const gx = rem - gy * W;
      const prevDir = inDir[u];

      // 1. Planar 4-neighbor moves (strictly skipped on forbidden reference planes such as GND2 Layer 15!)
      const sMask = parent[u] === -1 ? startOutMask.get(u) : undefined;
      if (!this.forbidPlanarLayers.has(this.layers[l])) {
        for (let d = 0; d < 4; d++) {
          if (sMask !== undefined && (sMask & (1 << d)) === 0) continue;
          const nx = gx + dxArr[d];
          const ny = gy + dyArr[d];
          if (nx < 1 + extraCells || nx >= W - 1 - extraCells || ny < 1 + extraCells || ny >= H - 1 - extraCells) continue;
          const na = ny * W + nx;
          const vState = l * area + na;
          if (closed[vState] === stamp) continue;
          const endEntry = endMap.get(vState);
          if (endEntry && (endEntry.inMask & (1 << d)) === 0) continue;
          if (!this.isGridCellSafeForWidth(netId, l, nx, ny, extraCells)) continue;
          if ((prevDir === 5 && existingViaNet[rem] === netId) || trackOwner[u] === netId || trackOwner[vState] === netId) {
            if (!isLocalJunctionSafe(l, gx * this.step, gy * this.step, nx * this.step, ny * this.step)) continue;
          }

          let stepCost = d < 2 ? hCost[l] : vCost[l];
          if (guideBonusMap) {
            const discount = guideBonusMap.get(vState);
            if (discount) stepCost = Math.max(0.85, stepCost - discount);
            else if (coupleCorridor && l === coupleCorridor.layerIdx && !coupleCorridor.nearSet.has(vState)) {
              stepCost += coupleCorridor.strayPenalty;
            }
          }
          if (ddrBounds && isDdr) {
            const px = nx * this.step, py = ny * this.step;
            if (px < ddrBounds.minX || px > ddrBounds.maxX || py < ddrBounds.minY || py > ddrBounds.maxY) {
              stepCost += 28.0;
            }
          }
          const bend = prevDir > 0 && prevDir <= 4 && prevDir !== d + 1 ? 0.65 : 0;
          const ng = gu + stepCost + bend;

          if (visited[vState] !== stamp || ng < gScore[vState]) {
            visited[vState] = stamp;
            gScore[vState] = ng;
            parent[vState] = u;
            inDir[vState] = d + 1;
            const h = (Math.abs(nx - tgxRef) + Math.abs(ny - tgyRef)) * hWeight;
            push(vState, ng + h);
          }
        }
      }

      // 2. Via transitions across layers at (gx, gy)
      const hasFreeSameVia = existingViaNet[rem] === netId;
      const vOwn = viaOwner[rem];
      const vxPhys = gx * this.step;
      const vyPhys = gy * this.step;
      let tooCloseToRecentPathVia = false;
      if (!hasFreeSameVia) {
        const minViaCellsSq = Math.ceil(Math.max(19.5, this.viaHole + this.hole2HoleMin + 1.5) / this.step) ** 2;
        const maxHop = Math.ceil(28 / this.step) + 4;
        let anc = u;
        for (let hop = 0; hop < maxHop && anc !== -1; hop++) {
          if (inDir[anc] === 5) {
            const aRem = anc % area;
            const agx = aRem % W;
            const agy = (aRem - agx) / W;
            if ((gx - agx) ** 2 + (gy - agy) ** 2 < minViaCellsSq) {
              tooCloseToRecentPathVia = true;
              break;
            }
          }
          anc = parent[anc];
        }
      }
      if (!tooCloseToRecentPathVia && (hasFreeSameVia || ((vOwn === 0 || vOwn === netId) && !isForeignBgaInterior(vxPhys, vyPhys) && !this.isInsideExposedThermalBox(vxPhys, vyPhys, 14)))) {
        const viaCost = hasFreeSameVia ? 1.5 : (this.viaPenalty || 12.0);
        for (let nl = 0; nl < L; nl++) {
          if (nl === l || this.forbidPlanarLayers.has(this.layers[nl])) continue;
          const vState = nl * area + rem;
          if (closed[vState] === stamp) continue;
          if (!this.isGridCellSafeForWidth(netId, nl, gx, gy, extraCells)) continue;
          const ng = gu + viaCost;
          if (visited[vState] !== stamp || ng < gScore[vState]) {
            visited[vState] = stamp;
            gScore[vState] = ng;
            parent[vState] = u;
            inDir[vState] = 5;
            const h = (Math.abs(gx - tgxRef) + Math.abs(gy - tgyRef)) * hWeight;
            push(vState, ng + h);
          }
        }
      }
    }

    if (!hitEnd) return null;

    const chain = [];
    let cur = hitEnd.state;
    while (cur !== -1) {
      chain.push(cur);
      cur = parent[cur];
    }
    chain.reverse();

    const hitStart = starts.find(s => s.state === chain[0]);
    const rawSegments = [];
    const outVias = [];

    const pushSeg = (layer, x1, y1, x2, y2, segW = routeWidth) => {
      if (Math.hypot(x2 - x1, y2 - y1) < 0.2) return;
      const last = rawSegments[rawSegments.length - 1];
      if (last && last.layer === layer && Math.abs(last.w - segW) < 0.15) {
        const dx1 = last.ex - last.sx, dy1 = last.ey - last.sy;
        const dx2 = x2 - x1, dy2 = y2 - y1;
        if (Math.hypot(last.ex - x1, last.ey - y1) < 0.08 &&
            Math.abs(dx1 * dy2 - dy1 * dx2) < 1e-2 &&
            dx1 * dx2 + dy1 * dy2 >= 0) {
          last.ex = x2;
          last.ey = y2;
          return;
        }
      }
      rawSegments.push({ net, layer, sx: x1, sy: y1, ex: x2, ey: y2, w: segW });
    };

    // Start stub
    if (hitStart && hitStart.stubPts) {
      for (let i = 0; i < hitStart.stubPts.length - 1; i++) {
        pushSeg(hitStart.layerId, hitStart.stubPts[i][0], hitStart.stubPts[i][1], hitStart.stubPts[i + 1][0], hitStart.stubPts[i + 1][1], hitStart.stubW || routeWidth);
      }
    }

    // Grid path segments & tiered vias
    for (let i = 0; i < chain.length - 1; i++) {
      const s1 = chain[i], s2 = chain[i + 1];
      const l1 = Math.floor(s1 / area), r1 = s1 - l1 * area;
      const l2 = Math.floor(s2 / area), r2 = s2 - l2 * area;
      const gx1 = r1 % W, gy1 = (r1 - gx1) / W;
      const gx2 = r2 % W, gy2 = (r2 - gx2) / W;

      if (l1 !== l2) {
        if (existingViaNet[r1] !== netId) {
          const vx = gx1 * this.step;
          const vy = gy1 * this.step;
          if (!outVias.some(v => Math.hypot(v.x - vx, v.y - vy) < 1)) {
            let vSpec = this.chooseSafeVia(netId, vx, vy) || { hole: this.viaHole, dia: this.viaDia };
            for (const prevV of outVias) {
              if (Math.hypot(prevV.x - vx, prevV.y - vy) < prevV.hole / 2 + vSpec.hole / 2 + this.hole2HoleMin + 1.5) {
                prevV.hole = this.viaHole;
                prevV.dia = this.viaDia;
                vSpec = { hole: this.viaHole, dia: this.viaDia };
              }
            }
            outVias.push({ net, x: vx, y: vy, hole: vSpec.hole, dia: vSpec.dia });
          }
        }
      } else {
        const x1 = gx1 * this.step, y1 = gy1 * this.step;
        const x2 = gx2 * this.step, y2 = gy2 * this.step;
        const segW = (routeWidth > this.trackWidth && (this.isInsideFinePitchZone(x1, y1, 58) || this.isInsideFinePitchZone(x2, y2, 58)))
          ? this.trackWidth
          : routeWidth;
        pushSeg(this.layers[l1], x1, y1, x2, y2, segW);
      }
    }

    // End stub
    if (hitEnd && hitEnd.stubPts) {
      const rev = [...hitEnd.stubPts].reverse();
      for (let i = 0; i < rev.length - 1; i++) {
        pushSeg(hitEnd.layerId, rev[i][0], rev[i][1], rev[i + 1][0], rev[i + 1][1], hitEnd.stubW || routeWidth);
      }
    }

    // Convert 90° grid corners into crisp 45°-chamfered PCB traces (unless caller defers chamfering until after length tuning)
    let outSegments = opts.skipChamfer ? rawSegments : this.chamferSegments45(netId, rawSegments);

    // Smooth any residual < 82° off-grid stub hairpins into 135° obtuse bevels
    for (let k = 0; k + 1 < outSegments.length; k++) {
      const a = outSegments[k], b = outSegments[k + 1];
      if (a.layer !== b.layer || Math.hypot(a.ex - b.sx, a.ey - b.sy) >= 0.6) continue;
      const la = Math.hypot(a.ex - a.sx, a.ey - a.sy);
      const lb = Math.hypot(b.ex - b.sx, b.ey - b.sy);
      if (la < 0.3 || lb < 0.3) continue;
      const dot = ((a.sx - a.ex) * (b.ex - b.sx) + (a.sy - a.ey) * (b.ey - b.sy)) / (la * lb);
      if (dot > 0.14) {
        const wMin = Math.min(a.w, b.w);
        const fixedPts = this.buildCleanEntryStub(netId, a.layer, a.sx, a.sy, b.ex, b.ey, wMin);
        if (fixedPts && fixedPts.length >= 2) {
          const rep = [];
          for (let m = 0; m < fixedPts.length - 1; m++) {
            const [x1, y1] = fixedPts[m], [x2, y2] = fixedPts[m + 1];
            if (Math.hypot(x2 - x1, y2 - y1) >= 0.25) {
              rep.push({ net, layer: a.layer, sx: x1, sy: y1, ex: x2, ey: y2, w: wMin });
            }
          }
          if (rep.length > 0) {
            outSegments.splice(k, 2, ...rep);
            k = Math.max(-1, k - 1);
          }
        }
      }
    }

    // If wide power trunk fails continuous check at a tight pinch point, fall back to standard signal width?
    // Wait: verify every wide segment if routeWidth > this.trackWidth; narrow only any pinched segment!
    if (routeWidth > this.trackWidth + 0.5) {
      for (const seg of outSegments) {
        if (seg.w > this.trackWidth && !this.isContinuousSegSafe(netId, seg.layer, seg.sx, seg.sy, seg.ex, seg.ey, seg.w)) {
          for (const tryW of [16, 12, 8, this.trackWidth]) {
            if (tryW < seg.w && this.isContinuousSegSafe(netId, seg.layer, seg.sx, seg.sy, seg.ex, seg.ey, tryW)) {
              seg.w = tryW;
              break;
            }
          }
        }
      }
    }

    for (const seg of outSegments) {
      this.addLineObstacle(seg);
    }
    for (const via of outVias) {
      this.addViaObstacle(via);
    }

    return { segments: outSegments, vias: outVias, chainStates: chain, expansions };
  }

  /**
   * Compute total routed copper length of `net` across the entire board.
   */
  getNetCopperLength(net) {
    const netId = this.getNetId(net);
    let total = 0;
    for (const l of this.lines) {
      if (l.netId === netId) {
        total += Math.hypot(l.ex - l.sx, l.ey - l.sy);
      }
    }
    return total;
  }

  /**
   * Build a tight parallel differential-pair attraction & stray-penalty corridor around `chainStates`
   * on the exact same inner reference-backed stripline layer (edge-to-edge ~5-8 mil -> center-to-center ~9-12 mil).
   */
  buildDiffPairGuideMap(chainStates, targetLayerIdx = -1) {
    const map = new Map();
    const nearSet = new Set();
    const { W, H, area } = this;
    // At 4.0 mil trace + >= 4.55 mil minClearance, minimum safe parallel center-to-center pitch is 9..12 mil -> 3 cells at step=4 (12 mil) or 5 cells at step=2 (10 mil)!
    const minPitch = Math.ceil((this.trackWidth + this.minClearance + 0.5) / this.step);
    const nearRad = Math.max(minPitch + 2, Math.ceil(22 / this.step));
    for (const st of chainStates) {
      const l = Math.floor(st / area);
      if (targetLayerIdx >= 0 && l !== targetLayerIdx) continue;
      const rem = st - l * area;
      const gy = Math.floor(rem / W);
      const gx = rem - gy * W;
      for (let oy = -nearRad; oy <= nearRad; oy++) {
        const ny = gy + oy;
        if (ny < 2 || ny >= H - 2) continue;
        for (let ox = -nearRad; ox <= nearRad; ox++) {
          const nx = gx + ox;
          if (nx < 2 || nx >= W - 2) continue;
          const dist = Math.hypot(ox, oy);
          if (dist > nearRad) continue;
          const ns = l * area + ny * W + nx;
          nearSet.add(ns);
          if (dist >= minPitch - 0.1 && dist <= minPitch + 1.2) {
            const bonus = dist <= minPitch + 0.35 ? 1.15 : 0.75;
            if (bonus > (map.get(ns) || 0)) map.set(ns, bonus);
          }
        }
      }
    }
    return { map, nearSet };
  }

  /**
   * Insert clean 45°-mitered trombone/serpentine length-matching waves into straight segments of `shorterSegments`
   * until |Lp - Ln| <= targetTolMil (default 5.0 mil = 0.127 mm < 0.254 mm DRC differential tolerance).
   */
  tuneSegmentsLength45(net, segments, deficitMil, targetTolMil = 5.0) {
    if (deficitMil <= targetTolMil || segments.length === 0) return segments;
    const netId = this.getNetId(net);

    // Temporarily remove old segments of this connection from `this.lines` while replacing with tuned segments?
    // Since same-net lines are ignored by `isContinuousSegSafe`, we can validate new detour waves directly!
    let remDeficit = deficitMil;
    const out = [];

    for (const seg of segments) {
      if (remDeficit <= targetTolMil) {
        out.push(seg);
        this.addLineObstacle(seg);
        continue;
      }
      const dx = seg.ex - seg.sx;
      const dy = seg.ey - seg.sy;
      const len = Math.hypot(dx, dy);
      const isH = Math.abs(dy) < 0.05 && len >= 20;
      const isV = Math.abs(dx) < 0.05 && len >= 20;
      if ((!isH && !isV) || seg.layer === 1 || seg.layer === 2 || this.forbidPlanarLayers.has(seg.layer)) {
        out.push(seg);
        this.addLineObstacle(seg);
        continue;
      }

      const ux = dx / len, uy = dy / len;
      const nxBase = -uy, nyBase = ux;

      let cursor = 3.0;
      let curX = seg.sx + ux * cursor;
      let curY = seg.sy + uy * cursor;
      const pts = [[seg.sx, seg.sy], [curX, curY]];
      let side = 1;

      while (remDeficit > targetTolMil && cursor + 19 <= len - 3) {
        const b = 3.0; // compact 45° bevel = 3 mil
        const topW = 4.0;
        const axisSpan = 4 * b + topW; // 16 mil along axis
        const baseExtra = 4 * b * (Math.SQRT2 - 1); // 4.9706 mil when h = 0
        let placedWave = false;

        for (const sgn of [side, -side]) {
          const nx = nxBase * sgn, ny = nyBase * sgn;
          const idealH = Math.max(0, Math.min(72, (remDeficit - baseExtra) / 2));
          const hCands = idealH > 1.5 ? [idealH, idealH * 0.7, 36, 24, 14, 8, 4, 0] : [Math.max(0, idealH), 0];
          for (const rawH of hCands) {
            const h = Math.round(rawH * 10) / 10;
            const extra = 2 * h + baseExtra;
            if (extra > remDeficit + targetTolMil * 0.9 && h > 0) continue;

            const p0 = [curX, curY];
            const p1 = [curX + ux * b + nx * b, curY + uy * b + ny * b];
            const p2 = [p1[0] + nx * h, p1[1] + ny * h];
            const p3 = [p2[0] + ux * b + nx * b, p2[1] + uy * b + ny * b];
            const p4 = [p3[0] + ux * topW, p3[1] + uy * topW];
            const p5 = [p4[0] + ux * b - nx * b, p4[1] + uy * b - ny * b];
            const p6 = [p5[0] - nx * h, p5[1] - ny * h];
            const p7 = [curX + ux * axisSpan, curY + uy * axisSpan];
            const wave = [p0, p1, p2, p3, p4, p5, p6, p7];

            let safe = true;
            const builtWave = [];
            for (let k = 0; k < wave.length - 1; k++) {
              if (Math.hypot(wave[k + 1][0] - wave[k][0], wave[k + 1][1] - wave[k][1]) < 0.1) continue;
              if (!this.isContinuousSegSafe(netId, seg.layer, wave[k][0], wave[k][1], wave[k + 1][0], wave[k + 1][1], seg.w) ||
                  !this.isJunctionAngleSafe(netId, seg.layer, wave[k][0], wave[k][1], wave[k + 1][0], wave[k + 1][1], [...out, ...builtWave])) {
                safe = false;
                break;
              }
              builtWave.push({ layer: seg.layer, sx: wave[k][0], sy: wave[k][1], ex: wave[k + 1][0], ey: wave[k + 1][1] });
            }
            if (safe) {
              for (let k = 1; k < wave.length; k++) {
                if (Math.hypot(wave[k][0] - pts[pts.length - 1][0], wave[k][1] - pts[pts.length - 1][1]) >= 0.2) {
                  pts.push(wave[k]);
                }
              }
              cursor += axisSpan + 2.0;
              curX = seg.sx + ux * cursor;
              curY = seg.sy + uy * cursor;
              pts.push([curX, curY]);
              remDeficit -= extra;
              side = -sgn;
              placedWave = true;
              break;
            }
          }
          if (placedWave) break;
        }
        if (!placedWave) {
          cursor += 6.0;
          curX = seg.sx + ux * cursor;
          curY = seg.sy + uy * cursor;
          pts.push([curX, curY]);
        }
      }

      if (Math.hypot(seg.ex - pts[pts.length - 1][0], seg.ey - pts[pts.length - 1][1]) >= 0.2) {
        pts.push([seg.ex, seg.ey]);
      }
      for (let k = 0; k < pts.length - 1; k++) {
        if (Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) >= 0.2) {
          const ns = { net, layer: seg.layer, sx: pts[k][0], sy: pts[k][1], ex: pts[k + 1][0], ey: pts[k + 1][1], w: seg.w };
          out.push(ns);
          this.addLineObstacle(ns);
        }
      }
    }
    return out;
  }

  /**
   * Route a true tightly-coupled parallel differential pair (pRat, nRat) on ONE dedicated inner stripline layer
   * (SIG3 or SIG5, never splitting P and N across different inner layers!) and equalize intra-pair skew <= 2.5 mil.
   */
  routeDifferentialPair(pRat, nRat, opts = {}) {
    const defaultPref = this.forbidPlanarLayers.has(15) ? [16, 18] : [15, 16];
    const prefLayers = opts.preferredLayers || defaultPref;
    const w = opts.trackWidth || 4.0;
    const maxExp = opts.maxExpansions || 1000000;
    const ddrBounds = opts.ddrBounds || null;

    // 1. Route P strictly on the primary single stripline layer (`prefLayers[0]`) first!
    const primaryLay = prefLayers[0];
    let pRes = this.routeOneConnection(pRat.net, pRat.start.x, pRat.start.y, pRat.end.x, pRat.end.y, maxExp, {
      trackWidth: w,
      preferredLayers: [primaryLay],
      strictLayerPenalty: 26.0,
      ddrBounds,
      skipChamfer: true
    });
    if (!pRes && prefLayers.length > 1) {
      pRes = this.routeOneConnection(pRat.net, pRat.start.x, pRat.start.y, pRat.end.x, pRat.end.y, maxExp, {
        trackWidth: w,
        preferredLayers: [prefLayers[1]],
        strictLayerPenalty: 26.0,
        ddrBounds,
        skipChamfer: true
      });
    }
    if (!pRes) return { ok: false, reason: 'P_FAILED' };

    // Determine the dominant inner stripline layer used by P so N stays on the EXACT SAME layer!
    const lenByInner = new Map();
    for (const s of pRes.segments) {
      if (s.layer !== 1 && s.layer !== 2 && !this.forbidPlanarLayers.has(s.layer)) {
        lenByInner.set(s.layer, (lenByInner.get(s.layer) || 0) + Math.hypot(s.ex - s.sx, s.ey - s.sy));
      }
    }
    const lockedLayer = [...lenByInner.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || primaryLay;
    const lockedLayerIdx = this.layerToIdx.get(lockedLayer) ?? -1;

    const { map: guideMap, nearSet } = this.buildDiffPairGuideMap(pRes.chainStates, lockedLayerIdx);
    const nRes = this.routeOneConnection(nRat.net, nRat.start.x, nRat.start.y, nRat.end.x, nRat.end.y, maxExp, {
      trackWidth: w,
      preferredLayers: [lockedLayer],
      strictLayerPenalty: 36.0,
      guideBonusMap: guideMap,
      coupleCorridor: { layerIdx: lockedLayerIdx, nearSet, strayPenalty: 16.0 },
      ddrBounds,
      skipChamfer: true
    });
    if (!nRes) return { ok: false, reason: 'N_FAILED', partialP: pRes };

    // Remove temporary orthogonal segments from `this.lines`, chamfer both cleanly, then equalize skew on straight legs!
    const pNetId = this.getNetId(pRat.net);
    const nNetId = this.getNetId(nRat.net);
    this.lines = this.lines.filter(l => !pRes.segments.some(s => l.net === s.net && l.layer === s.layer && Math.abs(l.sx - s.sx) < 0.05 && Math.abs(l.sy - s.sy) < 0.05 && Math.abs(l.ex - s.ex) < 0.05 && Math.abs(l.ey - s.ey) < 0.05));
    this.lines = this.lines.filter(l => !nRes.segments.some(s => l.net === s.net && l.layer === s.layer && Math.abs(l.sx - s.sx) < 0.05 && Math.abs(l.sy - s.sy) < 0.05 && Math.abs(l.ex - s.ex) < 0.05 && Math.abs(l.ey - s.ey) < 0.05));

    let pSegs = this.chamferSegments45(pNetId, pRes.segments);
    let nSegs = this.chamferSegments45(nNetId, nRes.segments);
    for (const s of pSegs) this.addLineObstacle(s);
    for (const s of nSegs) this.addLineObstacle(s);

    const lenP = this.getNetCopperLength(pRat.net);
    const lenN = this.getNetCopperLength(nRat.net);
    const diff = Math.abs(lenP - lenN);

    if (diff > 3.0) {
      if (lenP < lenN) {
        this.lines = this.lines.filter(l => !pSegs.some(s => l.net === s.net && l.layer === s.layer && Math.abs(l.sx - s.sx) < 0.05 && Math.abs(l.sy - s.sy) < 0.05 && Math.abs(l.ex - s.ex) < 0.05 && Math.abs(l.ey - s.ey) < 0.05));
        pSegs = this.tuneSegmentsLength45(pRat.net, pSegs, diff, 2.2);
      } else {
        this.lines = this.lines.filter(l => !nSegs.some(s => l.net === s.net && l.layer === s.layer && Math.abs(l.sx - s.sx) < 0.05 && Math.abs(l.sy - s.sy) < 0.05 && Math.abs(l.ex - s.ex) < 0.05 && Math.abs(l.ey - s.ey) < 0.05));
        nSegs = this.tuneSegmentsLength45(nRat.net, nSegs, diff, 2.2);
      }
    }

    const finalSkew = Math.abs(this.getNetCopperLength(pRat.net) - this.getNetCopperLength(nRat.net));
    return {
      ok: true,
      lockedLayer,
      segments: [...pSegs, ...nSegs],
      vias: [...pRes.vias, ...nRes.vias],
      finalSkewMil: Math.round(finalSkew * 10) / 10
    };
  }

  /**
   * Equalize intra-byte-lane lengths (e.g. LPDDR4 Byte0..Byte3 DQ/DM vs DQS) using clean 45°-mitered
   * serpentine tuning waves on inner stripline layers (SIG3 / SIG5).
   * Mutates `routedLines` in-place (returning the updated lines array and per-group spread metrics).
   */
  tuneByteLaneGroups45(routedLines, byteGroups, { targetSpreadMil = 90, tolMil = 22 } = {}) {
    let allLines = [...routedLines];
    const report = {};
    for (const grp of byteGroups) {
      const lenMap = new Map();
      for (const net of grp.nets) {
        lenMap.set(net, this.getNetCopperLength(net));
      }
      const dqsLens = (grp.dqsNets || []).map(n => lenMap.get(n) || 0).filter(v => v > 0);
      const allVals = [...lenMap.values()].filter(v => v > 0);
      if (allVals.length < 2) continue;
      const maxLen = Math.max(...allVals);
      const targetLen = Math.max(maxLen, ...(dqsLens.length ? dqsLens : [0]));

      // Tune every shorter net in the byte lane up toward targetLen (skip DQS diff pairs so we never break intra-pair skew!)
      const dqsSet = new Set(grp.dqsNets || []);
      const tunable = grp.nets
        .filter(n => !dqsSet.has(n))
        .map(n => ({ net: n, deficit: targetLen - (lenMap.get(n) || 0) }))
        .filter(x => x.deficit > targetSpreadMil * 0.5)
        .sort((a, b) => b.deficit - a.deficit);

      for (const item of tunable) {
        const netSegs = allLines.filter(l => l.net === item.net);
        if (netSegs.length === 0) continue;
        // Remove current segments of this net from both `this.lines` and `allLines`, then tune!
        const matchSeg = (a, b) =>
          a.net === b.net && a.layer === b.layer &&
          Math.abs(a.sx - b.sx) < 0.05 && Math.abs(a.sy - b.sy) < 0.05 &&
          Math.abs(a.ex - b.ex) < 0.05 && Math.abs(a.ey - b.ey) < 0.05;
        this.lines = this.lines.filter(l => !netSegs.some(s => matchSeg(l, s)));
        allLines = allLines.filter(l => !netSegs.some(s => matchSeg(l, s)));

        const tuned = this.tuneSegmentsLength45(item.net, netSegs, item.deficit, tolMil);
        allLines.push(...tuned);
      }

      const finalVals = grp.nets.map(n => Math.round(this.getNetCopperLength(n))).filter(v => v > 0);
      report[grp.name] = {
        min: Math.min(...finalVals),
        max: Math.max(...finalVals),
        spreadMil: Math.max(...finalVals) - Math.min(...finalVals)
      };
    }
    return { lines: allLines, report };
  }

  /**
   * Route an array of ratlines with hardware priority ordering:
   *   1. LPDDR4 single-ended signals (deepest BGA balls first, preferred on Inner1/Inner2)
   *   2. High-speed eMMC / Crystal clocks
   *   3. Wide Power / Buck SW trunks (using `netWidthFn(net)`)
   *   4. Remaining control / GPIO / debug signals
   */
  routeRatlines(ratlines, options = {}) {
    const skipGnd = options.skipGnd !== false;
    const zoneSkipFn = options.zoneSkipFn || null;
    const netWidthFn = options.netWidthFn || (() => this.trackWidth);
    const defaultDdrLayers = this.forbidPlanarLayers.has(15) ? [16, 18] : [15, 16, 17, 2];
    const netPrefLayersFn = options.netPrefLayersFn || ((net) => (/^DDR_/.test(net) ? defaultDdrLayers : null));

    const bgaInnerDepth = (pt) => {
      if (!pt) return 0;
      for (const b of this.bgaBoxes) {
        if (pt.x >= b.minX - 5 && pt.x <= b.maxX + 5 && pt.y >= b.minY - 5 && pt.y <= b.maxY + 5) {
          return Math.min(pt.x - b.minX, b.maxX - pt.x, pt.y - b.minY, b.maxY - pt.y);
        }
      }
      return 0;
    };

    const netPriorityTier = (net) => {
      if (/^DDR_|^VCC1V8_DDR$/.test(net)) return 0; // #1 ABSOLUTE PRIORITY: LPDDR4 memory bus & its tight BGA VDD1 pins!
      if (/^(EMMC_|XIN|XOUT|RTC_X)/.test(net)) return 1; // #2 Clocks & HS200 eMMC
      if (netWidthFn(net) >= 12) return 2; // #3 Thick power/SW trunks before small signals block wide channels
      if (/^(VIN|USB_VBUS|VCC|VDD|GND)/.test(net)) return 4;
      return 3; // #4 General control/debug signals
    };

    const ordered = [...ratlines]
      .filter(r => {
        const net = (r?.net || r?.netName || '').trim();
        if (!net) return false;
        if (skipGnd && net === 'GND') return false;
        if (zoneSkipFn && zoneSkipFn(r)) return false;
        return r.start && r.end;
      })
      .sort((a, b) => {
        const na = (a.net || a.netName || '').trim();
        const nb = (b.net || b.netName || '').trim();
        const ta = netPriorityTier(na);
        const tb = netPriorityTier(nb);
        if (ta !== tb) return ta - tb;
        const da = Math.max(bgaInnerDepth(a.start), bgaInnerDepth(a.end));
        const db = Math.max(bgaInnerDepth(b.start), bgaInnerDepth(b.end));
        if (Math.abs(da - db) > 12) return db - da;
        const la = a.length ?? Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y);
        const lb = b.length ?? Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y);
        return la - lb;
      });

    const baseRawState = {
      pads: this.pads.map(p => ({
        id: p.id, des: p.des, padNum: p.padNum, net: p.net, layer: p.layer,
        x: p.x, y: p.y, pw: p.hw * 2, ph: p.hh * 2, shape: p.isRound ? 'ELLIPSE' : 'RECT',
        holeRad: 0, rot: 0, isTH: p.isTH
      })),
      lines: this.lines.map(l => ({ ...l })),
      vias: this.vias.map(v => ({ ...v })),
      holes: this.holes.map(h => ({ ...h }))
    };

    let currentOrder = ordered;
    let bestResult = null;
    const everFailedKeys = new Set();
    const ratKey = r => `${(r.net || r.netName || '').trim()}@${Math.round(r.start.x)},${Math.round(r.start.y)}->${Math.round(r.end.x)},${Math.round(r.end.y)}`;
    const maxRetryPasses = ordered.length > 1 && ordered.length <= 420 ? 10 : 1;

    for (let pass = 0; pass < maxRetryPasses; pass++) {
      if (pass > 0) {
        this.loadBoardState(baseRawState);
      }
      const createdLines = [];
      const createdVias = [];
      const failed = [];
      const failedRats = [];
      const okRats = [];
      let routedCount = 0;

      for (const r of currentOrder) {
        const net = (r.net || r.netName || '').trim();
        const w = netWidthFn(net);
        const prefLayers = netPrefLayersFn(net);
        const res = this.routeOneConnection(
          net,
          r.start.x,
          r.start.y,
          r.end.x,
          r.end.y,
          options.maxExpansions || 500000,
          { trackWidth: w, preferredLayers: prefLayers, ddrBounds: options.ddrBounds || null }
        );
        if (res) {
          createdLines.push(...res.segments);
          createdVias.push(...res.vias);
          routedCount++;
          okRats.push(r);
        } else {
          failed.push({ net, start: r.start, end: r.end });
          failedRats.push(r);
          everFailedKeys.add(ratKey(r));
        }
      }

      const curRes = {
        totalAttempted: currentOrder.length,
        routedCount,
        failedCount: failed.length,
        failed,
        createdLines,
        createdVias,
        endState: {
          lines: this.lines.map(l => ({ ...l })),
          vias: this.vias.map(v => ({ ...v }))
        }
      };

      if (!bestResult || curRes.failedCount < bestResult.failedCount) {
        bestResult = curRes;
      }
      if (curRes.failedCount === 0 || curRes.failedCount > 16) {
        break;
      }
      // Sticky contention-set promotion: keep ALL previously contended nets right behind current failed nets so 2-net ping-pong cycles converge in 1 pass!
      const stickyOk = okRats.filter(r => everFailedKeys.has(ratKey(r)));
      const cleanOk = okRats.filter(r => !everFailedKeys.has(ratKey(r)));
      if (failedRats.length + stickyOk.length <= 18) {
        currentOrder = [...failedRats, ...stickyOk, ...cleanOk];
      } else {
        const isTier0 = r => netPriorityTier((r.net || r.netName || '').trim()) === 0;
        currentOrder = [
          ...failedRats.filter(isTier0),
          ...stickyOk.filter(isTier0),
          ...cleanOk.filter(isTier0),
          ...failedRats.filter(r => !isTier0(r)),
          ...stickyOk.filter(r => !isTier0(r)),
          ...cleanOk.filter(r => !isTier0(r))
        ];
      }
    }

    if (bestResult && bestResult.endState && this.lines.length !== bestResult.endState.lines.length) {
      this.loadBoardState({
        pads: baseRawState.pads,
        holes: baseRawState.holes,
        lines: bestResult.endState.lines,
        vias: bestResult.endState.vias
      });
    }

    return {
      totalAttempted: bestResult.totalAttempted,
      routedCount: bestResult.routedCount,
      failedCount: bestResult.failedCount,
      failed: bestResult.failed,
      createdLines: bestResult.createdLines,
      createdVias: bestResult.createdVias
    };
  }

  /**
   * Collision-checked plane-via stitcher for Inner3/Inner4 split-power pads, SMD GND pads, and board GND grid.
   * Uses manufacturing-friendly 0.25/0.45mm vias outside BGA packages!
   */
  stitchPlanePads({ splitZones = [] } = {}) {
    const zonesByNet = {};
    for (const z of splitZones) {
      if (!zonesByNet[z.net]) zonesByNet[z.net] = [];
      zonesByNet[z.net].push(z);
    }
    const findMatchingZone = (net, x, y) => {
      const list = zonesByNet[net] || [];
      return list.find(z => x >= z.minX + 16 && x <= z.maxX - 16 && y >= z.minY + 16 && y <= z.maxY - 16) || null;
    };

    const newLines = [];
    const newVias = [];
    let pwrStitchVias = 0, gndPadVias = 0, gndReused = 0, boardStitchVias = 0;

    const tryStitchPad = (p, net, zoneLimit = null, isPowerPad = false) => {
      const netId = this.getNetId(net);
      const padLayer = p.layer === 2 ? 2 : 1;
      const stubW = Math.min(isPowerPad ? 14 : 10, Math.max(this.trackWidth, Math.min(p.hw, p.hh) * 1.5));

      // 1. Reuse existing nearby same-net via if stub is safe
      for (const v of this.vias) {
        if (v.netId !== netId) continue;
        if (zoneLimit && !(v.x >= zoneLimit.minX + 14 && v.x <= zoneLimit.maxX - 14 && v.y >= zoneLimit.minY + 14 && v.y <= zoneLimit.maxY - 14)) continue;
        const d = Math.hypot(v.x - p.x, v.y - p.y);
        if (d <= 28) {
          const stubPts = this.buildCleanEntryStub(netId, padLayer, p.x, p.y, v.x, v.y, stubW);
          if (stubPts) {
            for (let k = 0; k < stubPts.length - 1; k++) {
              const seg = { net, layer: padLayer, sx: stubPts[k][0], sy: stubPts[k][1], ex: stubPts[k + 1][0], ey: stubPts[k + 1][1], w: stubW };
              if (Math.hypot(seg.ex - seg.sx, seg.ey - seg.sy) > 0.2) {
                newLines.push(seg);
                this.addLineObstacle(seg);
              }
            }
            return 'reused';
          }
        }
      }

      // 2. Place a clean standard 0.25/0.45mm via nearby
      const gx0 = Math.round(p.x / this.step);
      const gy0 = Math.round(p.y / this.step);
      const maxR = Math.ceil(72 / this.step);
      const minR = Math.max(2, Math.ceil((Math.max(p.hw, p.hh) + this.stdViaDia / 2 + 2.0) / this.step));

      for (let r = minR; r <= maxR; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const gx = gx0 + dx, gy = gy0 + dy;
            if (gx < 3 || gx >= this.W - 3 || gy < 3 || gy >= this.H - 3) continue;
            const vx = gx * this.step, vy = gy * this.step;
            if (zoneLimit && !(vx >= zoneLimit.minX + 16 && vx <= zoneLimit.maxX - 16 && vy >= zoneLimit.minY + 16 && vy <= zoneLimit.maxY - 16)) continue;

            const vSpec = this.chooseSafeVia(netId, vx, vy);
            if (!vSpec) continue;

            const stubPts = this.buildCleanEntryStub(netId, padLayer, p.x, p.y, vx, vy, stubW);
            if (stubPts) {
              const viaObj = { net, x: vx, y: vy, hole: vSpec.hole, dia: vSpec.dia };
              newVias.push(viaObj);
              this.addViaObstacle(viaObj);
              for (let k = 0; k < stubPts.length - 1; k++) {
                const seg = { net, layer: padLayer, sx: stubPts[k][0], sy: stubPts[k][1], ex: stubPts[k + 1][0], ey: stubPts[k + 1][1], w: stubW };
                if (Math.hypot(seg.ex - seg.sx, seg.ey - seg.sy) > 0.2) {
                  newLines.push(seg);
                  this.addLineObstacle(seg);
                }
              }
              return 'created';
            }
          }
        }
      }
      return null;
    };

    for (const p of this.pads) {
      if (p.isTH || !p.net) continue;
      if (/^(U1|U19|U20)$/.test(p.des)) continue;
      const z = findMatchingZone(p.net, p.x, p.y);
      if (!z) continue;
      if (this.vias.some(v => v.netId === p.netId && Math.hypot(v.x - p.x, v.y - p.y) <= 32)) continue;
      if (tryStitchPad(p, p.net, z, true) === 'created') pwrStitchVias++;
    }

    const gndId = this.getNetId('GND');
    for (const p of this.pads) {
      if (p.isTH || p.net !== 'GND' || p.isExposedThermalGnd) continue;
      if (/^(U1|U19|U20)$/.test(p.des)) continue;
      if (this.vias.some(v => v.netId === gndId && Math.hypot(v.x - p.x, v.y - p.y) <= 18)) continue;
      const r = tryStitchPad(p, 'GND', null, false);
      if (r === 'created') gndPadVias++;
      else if (r === 'reused') gndReused++;
    }

    // Perimeter & return-current GND stitching grid (standard 0.25/0.45mm vias, dynamically scaled to board dimensions)
    for (let sx = 280; sx <= this.boardWidth - 240; sx += 440) {
      for (let sy = 260; sy <= this.boardHeight - 240; sy += 420) {
        const gx = Math.round(sx / this.step), gy = Math.round(sy / this.step);
        const vx = gx * this.step, vy = gy * this.step;
        if (this.isInsideFinePitchZone(vx, vy, 50)) continue;
        if (this.isContinuousViaSafe(gndId, vx, vy, this.stdViaHole, this.stdViaDia)) {
          const viaObj = { net: 'GND', x: vx, y: vy, hole: this.stdViaHole, dia: this.stdViaDia };
          newVias.push(viaObj);
          this.addViaObstacle(viaObj);
          boardStitchVias++;
        }
      }
    }

    return {
      stitchStats: { pwrStitchVias, gndPadVias, gndReused, boardStitchVias },
      newLines,
      newVias
    };
  }
}
