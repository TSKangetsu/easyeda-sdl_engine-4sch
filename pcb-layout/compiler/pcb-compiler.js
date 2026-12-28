/**
 * Declarative PCB Compiler & Geometry Helper Engine for EasyEDA Pro
 *
 * Coordinate Systems:
 * - EasyEDA PCB Canvas & Primitives (Components, Pads, Vias, Lines, BBoxes):
 *   Cartesian in mil (+X RIGHT, +Y UP).
 * - `eda.pcb_MathPolygon.createPolygon(...)` source arrays:
 *   SVG coordinates (+X RIGHT, +Y DOWN), so Cartesian Y values must be negated.
 */

const MIL_PER_MM = 39.37007874;

/**
 * Normalize orthogonal or arbitrary degree rotation into [0, 360).
 */
function normalizeAngle(deg = 0) {
  const mod = Number(deg) % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Rotate a 2D relative vector (dx, dy) counter-clockwise by `rotationDeg` in Cartesian coordinates.
 */
function rotateVectorCCW(dx, dy, rotationDeg = 0) {
  const angle = normalizeAngle(rotationDeg);
  if (angle === 0) return { dx, dy };
  if (angle === 90) return { dx: -dy, dy: dx };
  if (angle === 180) return { dx: -dx, dy: -dy };
  if (angle === 270) return { dx: dy, dy: -dx };
  const rad = (angle * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    dx: dx * c - dy * s,
    dy: dx * s + dy * c
  };
}

/**
 * Compute world-space AABB for a placement entry using rotated relative bounds (preferred)
 * or symmetric width/height fallback.
 */
function getPlacementWorldBox(item) {
  const rel = item.bboxRel || {
    minDx: -(item.width || 60) / 2,
    maxDx: (item.width || 60) / 2,
    minDy: -(item.height || 60) / 2,
    maxDy: (item.height || 60) / 2
  };
  return {
    minX: item.x + rel.minDx,
    maxX: item.x + rel.maxDx,
    minY: item.y + rel.minDy,
    maxY: item.y + rel.maxDy
  };
}

export class PcbCompiler {
  /**
   * Convert millimeters to mils.
   * @param {number} mm
   * @returns {number}
   */
  static mmToMil(mm) {
    return Number(mm) * MIL_PER_MM;
  }

  /**
   * Convert mils to millimeters.
   * @param {number} mil
   * @returns {number}
   */
  static milToMm(mil) {
    return Number(mil) / MIL_PER_MM;
  }

  /**
   * Rotate a relative vector (dx, dy) counter-clockwise by `rotationDeg` in Cartesian coordinates.
   * @param {number} dx
   * @param {number} dy
   * @param {number} rotationDeg
   * @returns {{ dx: number, dy: number }}
   */
  static rotatePoint(dx, dy, rotationDeg = 0) {
    return rotateVectorCCW(dx, dy, rotationDeg);
  }

  /**
   * Inverse-rotate a relative vector from `rotationDeg` back to rotation = 0.
   * @param {number} dx
   * @param {number} dy
   * @param {number} rotationDeg
   * @returns {{ dx0: number, dy0: number }}
   */
  static toZeroRotationLocal(dx, dy, rotationDeg = 0) {
    const res = rotateVectorCCW(dx, dy, -Number(rotationDeg || 0));
    return { dx0: res.dx, dy0: res.dy };
  }

  /**
   * Transform a 0-degree Top-layer local vector `(dx0, dy0)` to world offset `(dx, dy)`
   * accounting for EasyEDA Pro's Bottom-layer (`layer === 2`) Y-axis mirror (`dy0 -> -dy0`)
   * applied prior to CCW `rotationDeg`.
   *
   * @param {number} dx0
   * @param {number} dy0
   * @param {number} [rotationDeg=0]
   * @param {number} [layer=1]
   * @returns {{ dx: number, dy: number }}
   */
  static localToWorldOffset(dx0, dy0, rotationDeg = 0, layer = 1) {
    const effDy0 = Number(layer) === 2 ? -dy0 : dy0;
    return rotateVectorCCW(dx0, effDy0, rotationDeg);
  }

  /**
   * Compute world-relative bounding box `{ minDx, maxDx, minDy, maxDy }` from a 0-degree Top-layer
   * relative bounding box `box0`, accounting for `layer === 2` Y-mirror + CCW `rotationDeg`.
   *
   * @param {{ minDx: number, maxDx: number, minDy: number, maxDy: number }} box0
   * @param {number} [rotationDeg=0]
   * @param {number} [layer=1]
   * @returns {{ minDx: number, maxDx: number, minDy: number, maxDy: number }}
   */
  static transformRelativeBBox(box0, rotationDeg = 0, layer = 1) {
    const src = Number(layer) === 2
      ? { minDx: box0.minDx, maxDx: box0.maxDx, minDy: -box0.maxDy, maxDy: -box0.minDy }
      : box0;
    return PcbCompiler.rotateRelativeBBox(src, rotationDeg);
  }

  /**
   * Compute rotated relative bounding box `{ minDx, maxDx, minDy, maxDy }`
   * from a 0-degree relative bounding box `{ minDx, maxDx, minDy, maxDy }`.
   * @param {{ minDx: number, maxDx: number, minDy: number, maxDy: number }} box0
   * @param {number} rotationDeg
   * @returns {{ minDx: number, maxDx: number, minDy: number, maxDy: number }}
   */
  static rotateRelativeBBox(box0, rotationDeg = 0) {
    const corners = [
      rotateVectorCCW(box0.minDx, box0.minDy, rotationDeg),
      rotateVectorCCW(box0.minDx, box0.maxDy, rotationDeg),
      rotateVectorCCW(box0.maxDx, box0.minDy, rotationDeg),
      rotateVectorCCW(box0.maxDx, box0.maxDy, rotationDeg)
    ];
    let minDx = Infinity;
    let maxDx = -Infinity;
    let minDy = Infinity;
    let maxDy = -Infinity;
    for (const c of corners) {
      if (c.dx < minDx) minDx = c.dx;
      if (c.dx > maxDx) maxDx = c.dx;
      if (c.dy < minDy) minDy = c.dy;
      if (c.dy > maxDy) maxDy = c.dy;
    }
    return {
      minDx: Math.round(minDx * 100) / 100,
      maxDx: Math.round(maxDx * 100) / 100,
      minDy: Math.round(minDy * 100) / 100,
      maxDy: Math.round(maxDy * 100) / 100
    };
  }

  /**
   * Build a `TPCB_PolygonSourceArray` for a Cartesian rectangle `[minX..maxX, minY..maxY]`
   * with optional corner rounding.
   *
   * Verified in EasyEDA Pro V4.1.93 via `pcb_Primitive.getPrimitivesBBox`:
   * `'R', x, y, width, height, 0, round` anchors top-left at Cartesian `(minX, maxY)`
   * and extends downward by `height` to `minY`.
   * Always verify created primitives with `eda.pcb_Primitive.getPrimitivesBBox`.
   *
   * @param {number} minX
   * @param {number} minY
   * @param {number} maxX
   * @param {number} maxY
   * @param {number} [radiusMil=0]
   * @returns {Array<string|number>}
   */
  static buildCartesianRoundedRectSource(minX, minY, maxX, maxY, radiusMil = 0) {
    const x1 = Math.min(minX, maxX);
    const x2 = Math.max(minX, maxX);
    const y1 = Math.min(minY, maxY);
    const y2 = Math.max(minY, maxY);
    const width = x2 - x1;
    const height = y2 - y1;
    const r = Math.max(0, Math.min(radiusMil || 0, width / 2, height / 2));
    return ['R', x1, y2, width, height, 0, r];
  }

  /**
   * Select the orthogonal rotation angle (from `candidateRotations`) that minimizes
   * total Manhattan distance between component pads and target peer coordinates by net.
   *
   * @param {Array<{ dx0?: number, dy0?: number, dx?: number, dy?: number, net?: string }>} compPads
   * @param {Record<string, { x: number, y: number } | Array<{ x: number, y: number }>>} peerPinCoordsByNet
   * @param {Array<number>} [candidateRotations=[0, 90, 180, 270]]
   * @param {{ x: number, y: number }} [compOrigin={ x: 0, y: 0 }]
   * @returns {{ rotation: number, score: number, matchedPins: number, scores: Array<{ rotation: number, score: number }> }}
   */
  static selectOptimalRotation(
    compPads,
    peerPinCoordsByNet,
    candidateRotations = [0, 90, 180, 270],
    compOrigin = { x: 0, y: 0 },
    layer = 1
  ) {
    const originX = Number(compOrigin?.x || 0);
    const originY = Number(compOrigin?.y || 0);
    const scores = [];
    let bestRotation = candidateRotations[0] ?? 0;
    let bestScore = Infinity;
    let bestMatched = 0;

    for (const rot of candidateRotations) {
      let totalDist = 0;
      let matchedPins = 0;

      for (const pad of compPads || []) {
        const net = pad.net ? String(pad.net).trim() : '';
        if (!net || !peerPinCoordsByNet || !peerPinCoordsByNet[net]) continue;

        const targetEntry = peerPinCoordsByNet[net];
        const targets = Array.isArray(targetEntry) ? targetEntry : [targetEntry];
        if (targets.length === 0) continue;

        const baseDx = pad.dx0 !== undefined ? pad.dx0 : (pad.dx || 0);
        const baseDy = pad.dy0 !== undefined ? pad.dy0 : (pad.dy || 0);
        const rotated = PcbCompiler.localToWorldOffset(baseDx, baseDy, rot, layer);
        const wx = originX + rotated.dx;
        const wy = originY + rotated.dy;

        let minNetDist = Infinity;
        for (const t of targets) {
          if (!t || !Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
          const d = Math.abs(wx - t.x) + Math.abs(wy - t.y);
          if (d < minNetDist) minNetDist = d;
        }
        if (Number.isFinite(minNetDist)) {
          totalDist += minNetDist;
          matchedPins += 1;
        }
      }

      const rounded = Math.round(totalDist * 100) / 100;
      scores.push({ rotation: rot, score: rounded, matchedPins });
      if (totalDist < bestScore - 1e-6) {
        bestScore = totalDist;
        bestRotation = rot;
        bestMatched = matchedPins;
      }
    }

    return {
      rotation: bestRotation,
      score: Math.round(bestScore * 100) / 100,
      matchedPins: bestMatched,
      scores
    };
  }

  /**
   * Detect and resolve courtyard AABB overlaps among PCB component placements while keeping
   * all items inside board boundaries `[minX + margin, maxX - margin] × [minY + margin, maxY - margin]`.
   *
   * @param {Array<{ id: string, x: number, y: number, rotation?: number, bboxRel?: { minDx: number, maxDx: number, minDy: number, maxDy: number }, width?: number, height?: number }>} placements
   * @param {Set<string>|Array<string>} fixedIds
   * @param {{ minX: number, minY: number, maxX: number, maxY: number, margin?: number }} bounds
   * @param {number} [minGapMil=24]
   * @param {number} [maxIterations=400]
   * @returns {{ placements: Array<any>, collisions: Array<any>, iterations: number }}
   */
  static resolveCourtyardCollisions(
    placements,
    fixedIds = new Set(),
    bounds = { minX: 0, minY: 0, maxX: 4000, maxY: 3200, margin: 40 },
    minGapMil = 24,
    maxIterations = 400
  ) {
    const fixedSet = fixedIds instanceof Set ? fixedIds : new Set(fixedIds || []);
    const margin = bounds.margin !== undefined ? bounds.margin : 40;
    const minBx = bounds.minX + margin;
    const maxBx = bounds.maxX - margin;
    const minBy = bounds.minY + margin;
    const maxBy = bounds.maxY - margin;

    const items = placements.map(p => ({ ...p }));

    const clampItem = item => {
      const box = getPlacementWorldBox(item);
      if (box.minX < minBx) item.x += minBx - box.minX;
      if (box.maxX > maxBx) item.x -= box.maxX - maxBx;
      if (box.minY < minBy) item.y += minBy - box.minY;
      if (box.maxY > maxBy) item.y -= box.maxY - maxBy;
      item.x = Math.round(item.x);
      item.y = Math.round(item.y);
    };

    for (const item of items) {
      if (!fixedSet.has(item.id)) clampItem(item);
    }

    let iterations = 0;
    for (let iter = 0; iter < maxIterations; iter++) {
      iterations = iter + 1;
      let movedAny = false;

      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          const sameSideOrTH = ((a.layer || 1) === (b.layer || 1)) || Boolean(a.hasTH) || Boolean(b.hasTH);
          if (!sameSideOrTH) continue;
          const aFixed = fixedSet.has(a.id);
          const bFixed = fixedSet.has(b.id);
          if (aFixed && bFixed) continue;

          const ba = getPlacementWorldBox(a);
          const bb = getPlacementWorldBox(b);

          const ovX = Math.min(ba.maxX, bb.maxX) - Math.max(ba.minX, bb.minX) + minGapMil;
          const ovY = Math.min(ba.maxY, bb.maxY) - Math.max(ba.minY, bb.minY) + minGapMil;
          if (ovX <= 0 || ovY <= 0) continue;

          const caX = (ba.minX + ba.maxX) / 2;
          const caY = (ba.minY + ba.maxY) / 2;
          const cbX = (bb.minX + bb.maxX) / 2;
          const cbY = (bb.minY + bb.maxY) / 2;

          // Choose minimum-penetration axis; fall back to orthogonal axis if boundary-blocked
          let pushAlongX = ovX <= ovY;
          const dirX = cbX >= caX ? 1 : -1;
          const dirY = cbY >= caY ? 1 : -1;
          const shiftX = Math.ceil(ovX) + 1;
          const shiftY = Math.ceil(ovY) + 1;

          const moveBlockedOnX =
            (aFixed && ((dirX > 0 && bb.maxX + shiftX > maxBx) || (dirX < 0 && bb.minX - shiftX < minBx))) ||
            (bFixed && ((dirX > 0 && ba.minX - shiftX < minBx) || (dirX < 0 && ba.maxX + shiftX > maxBx)));
          const moveBlockedOnY =
            (aFixed && ((dirY > 0 && bb.maxY + shiftY > maxBy) || (dirY < 0 && bb.minY - shiftY < minBy))) ||
            (bFixed && ((dirY > 0 && ba.minY - shiftY < minBy) || (dirY < 0 && ba.maxY + shiftY > maxBy)));

          if (pushAlongX && moveBlockedOnX && !moveBlockedOnY) {
            pushAlongX = false;
          } else if (!pushAlongX && moveBlockedOnY && !moveBlockedOnX) {
            pushAlongX = true;
          }

          const axis = pushAlongX ? 'x' : 'y';
          const dir = pushAlongX ? dirX : dirY;
          const shift = pushAlongX ? shiftX : shiftY;

          if (aFixed) {
            b[axis] += dir * shift;
          } else if (bFixed) {
            a[axis] -= dir * shift;
          } else {
            const half = Math.ceil(shift / 2);
            a[axis] -= dir * half;
            b[axis] += dir * (shift - half);
          }

          if (!aFixed) clampItem(a);
          if (!bFixed) clampItem(b);
          movedAny = true;
        }
      }

      if (!movedAny) break;
    }

    // Final audit of remaining collisions & boundary violations
    const collisions = [];
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      const ba = getPlacementWorldBox(a);
      if (ba.minX < bounds.minX || ba.maxX > bounds.maxX || ba.minY < bounds.minY || ba.maxY > bounds.maxY) {
        collisions.push({
          type: 'OUT_OF_BOUNDS',
          a: a.id,
          boxA: ba,
          bounds
        });
      }
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        const sameSideOrTH = ((a.layer || 1) === (b.layer || 1)) || Boolean(a.hasTH) || Boolean(b.hasTH);
        if (!sameSideOrTH) continue;
        const bb = getPlacementWorldBox(b);
        const ovX = Math.min(ba.maxX, bb.maxX) - Math.max(ba.minX, bb.minX) + minGapMil;
        const ovY = Math.min(ba.maxY, bb.maxY) - Math.max(ba.minY, bb.minY) + minGapMil;
        if (ovX > 0.5 && ovY > 0.5) {
          collisions.push({
            type: 'OVERLAP',
            a: a.id,
            b: b.id,
            layerA: a.layer || 1,
            layerB: b.layer || 1,
            overlapX: Math.round(ovX * 100) / 100,
            overlapY: Math.round(ovY * 100) / 100,
            boxA: ba,
            boxB: bb
          });
        }
      }
    }

    return { placements: items, collisions, iterations };
  }

  static resolveDoubleSidedCourtyards(placements, fixedIds, bounds, minGapMil = 10, maxIterations = 600) {
    return PcbCompiler.resolveCourtyardCollisions(placements, fixedIds, bounds, minGapMil, maxIterations);
  }
}
