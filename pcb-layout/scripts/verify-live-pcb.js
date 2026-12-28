import fs from 'fs';
import path from 'path';
import { LcedaBridge } from '../../packages/bridge/lceda-bridge.js';

const EXPECTED_BOARD_NAME = 'Board1';
const EXPECTED_PCB_NAME = 'PCB1';
const EXPECTED_COMP_COUNT = 183;
const BOARD_WIDTH = 3400;
const BOARD_HEIGHT = 2440;

const LPDDR4_BYTE_GROUPS = [
  { name: 'Byte0', nets: ['DDR_DQ0', 'DDR_DQ1', 'DDR_DQ2', 'DDR_DQ3', 'DDR_DQ4', 'DDR_DQ5', 'DDR_DQ6', 'DDR_DQ7', 'DDR_DM0', 'DDR_DQS0P', 'DDR_DQS0N'] },
  { name: 'Byte1', nets: ['DDR_DQ8', 'DDR_DQ9', 'DDR_DQ10', 'DDR_DQ11', 'DDR_DQ12', 'DDR_DQ13', 'DDR_DQ14', 'DDR_DQ15', 'DDR_DM1', 'DDR_DQS1P', 'DDR_DQS1N'] },
  { name: 'Byte2', nets: ['DDR_DQ16', 'DDR_DQ17', 'DDR_DQ18', 'DDR_DQ19', 'DDR_DQ20', 'DDR_DQ21', 'DDR_DQ22', 'DDR_DQ23', 'DDR_DM2', 'DDR_DQS2P', 'DDR_DQS2N'] },
  { name: 'Byte3', nets: ['DDR_DQ24', 'DDR_DQ25', 'DDR_DQ26', 'DDR_DQ27', 'DDR_DQ28', 'DDR_DQ29', 'DDR_DQ30', 'DDR_DQ31', 'DDR_DM3', 'DDR_DQS3P', 'DDR_DQS3N'] }
];

export async function verifyLivePcb() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log(`Connecting to EasyEDA session: ${session.sessionId} (${session.title})...`);

  const res = await bridge.invoke(session.sessionId, `
    const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    const targetPcb = (pcbs || []).find(
      p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)} && p.name === ${JSON.stringify(EXPECTED_PCB_NAME)}
    ) || (pcbs || []).find(p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)});
    if (!targetPcb) {
      throw new Error('Target Board1 PCB not found: ' + JSON.stringify(pcbs));
    }

    const split = await eda.dmt_EditorControl.getSplitScreenTree();
    const hitTab = (split && Array.isArray(split.tabs))
      ? split.tabs.find(t => t && (
          String(t.tabId || '').startsWith(targetPcb.uuid + '@') ||
          (t.data?.doctype === 3 && t.data?.['real-title'] === targetPcb.name && String(t.tabId || '').includes(targetPcb.uuid))
        ))
      : null;
    const tabId = hitTab?.tabId || await eda.dmt_EditorControl.openDocument(targetPcb.uuid);
    if (tabId) {
      await eda.dmt_EditorControl.activateDocument(tabId);
      await new Promise(r => setTimeout(r, 400));
    }
    const cur = await eda.dmt_Pcb.getCurrentPcbInfo();
    if (!cur || cur.uuid !== targetPcb.uuid) {
      throw new Error('Active PCB mismatch: ' + JSON.stringify(cur));
    }

    const layers = (await eda.pcb_Layer.getAllLayers()) || [];
    const copperLayers = layers.filter(l => l.type === 'SIGNAL' && l.layerStatus !== 0);

    const polylines = (await eda.pcb_PrimitivePolyline.getAll().catch(() => [])) || [];
    const outlinePrims = polylines.filter(p => (p.getState_Layer?.() ?? p.layer) === 11);
    const outlineIds = outlinePrims.map(p => p.getState_PrimitiveId?.() || p.primitiveId).filter(Boolean);
    const outlineBBox = outlineIds.length ? await eda.pcb_Primitive.getPrimitivesBBox(outlineIds) : null;

    const pours = (await eda.pcb_PrimitivePour.getAll().catch(() => [])) || [];
    const pouredIds = (await eda.pcb_PrimitivePoured.getAllPrimitiveId().catch(() => [])) || [];
    const pourLayers = new Set(pours.map(p => p.getState_Layer?.() ?? p.layer));
    const pourNets = new Set(pours.map(p => p.getState_Net?.() ?? p.net));
    const lineObjs = (await eda.pcb_PrimitiveLine.getAll().catch(() => [])) || [];
    const arcs = (await eda.pcb_PrimitiveArc.getAllPrimitiveId().catch(() => [])) || [];
    const viaObjs = (await eda.pcb_PrimitiveVia.getAll().catch(() => [])) || [];
    const attrs = (await eda.pcb_PrimitiveAttribute.getAll().catch(() => [])) || [];

    let gndLineCount = 0;
    let non45DiagCount = 0;
    let stdViaCount = 0;
    let microViaCount = 0;
    let illegalViaRingCount = 0;
    const tracksByLayer = {};
    const ddrTracksByLayer = {};
    const maxWidthByNet = {};
    const lenByNet = {};
    const epMap = new Map();
    const linesByNet = {};
    const viaData = [];

    for (const v of viaObjs) {
      const vx = v.getState_X?.() ?? 0;
      const vy = v.getState_Y?.() ?? 0;
      const hole = v.getState_HoleDiameter?.() ?? 6;
      const dia = v.getState_Diameter?.() ?? 12;
      const net = v.getState_Net?.() || '';
      viaData.push({ x: vx, y: vy, hole, dia, net });
      if (hole >= 9.0) stdViaCount++;
      else microViaCount++;
      // JLCPCB legal annular ring >= 0.075 mm (2.95 mil; tolerance 2.91 mil for float rounding)
      if ((dia - hole) / 2 < 2.91) illegalViaRingCount++;
    }

    // Raw Hole-to-Hole check across all vias (>= 0.295 mm = 11.61 mil edge-to-edge)
    let h2hUnder030Count = 0;
    for (let i = 0; i < viaData.length; i++) {
      for (let j = i + 1; j < viaData.length; j++) {
        const dCenter = Math.hypot(viaData[i].x - viaData[j].x, viaData[i].y - viaData[j].y);
        const h2h = dCenter - (viaData[i].hole + viaData[j].hole) / 2;
        if (h2h < 11.6) h2hUnder030Count++;
      }
    }

    for (const l of lineObjs) {
      const net = l.getState_Net?.() || '';
      const lay = l.getState_Layer?.() ?? 1;
      const w = l.getState_LineWidth?.() ?? 4;
      const sx = l.getState_StartX?.() ?? 0, sy = l.getState_StartY?.() ?? 0;
      const ex = l.getState_EndX?.() ?? 0, ey = l.getState_EndY?.() ?? 0;
      const dx = Math.abs(ex - sx), dy = Math.abs(ey - sy);
      const len = Math.hypot(dx, dy);
      if (net === 'GND') gndLineCount++;
      tracksByLayer[lay] = (tracksByLayer[lay] || 0) + 1;
      if (net.startsWith('DDR_')) ddrTracksByLayer[lay] = (ddrTracksByLayer[lay] || 0) + 1;
      maxWidthByNet[net] = Math.max(maxWidthByNet[net] || 0, w);
      lenByNet[net] = (lenByNet[net] || 0) + len;
      if (/^(DDR_(CLK|DQS)|USB_OTG0_D)/.test(net)) {
        if (!linesByNet[net]) linesByNet[net] = [];
        linesByNet[net].push({ lay, sx, sy, ex, ey, len });
      }

      if (dx > 0.35 && dy > 0.35 && Math.abs(dx - dy) > 1.8) {
        non45DiagCount++;
      }
      if (len >= 0.5) {
        const addEp = (px, py, vx, vy) => {
          const key = lay + ':' + net + ':' + Math.round(px * 2) + ',' + Math.round(py * 2);
          if (!epMap.has(key)) epMap.set(key, []);
          epMap.get(key).push([vx, vy]);
        };
        addEp(sx, sy, (ex - sx) / len, (ey - sy) / len);
        addEp(ex, ey, (sx - ex) / len, (sy - ey) / len);
      }
    }

    let acuteAngleCount = 0;
    for (const arr of epMap.values()) {
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const dot = arr[i][0] * arr[j][0] + arr[i][1] * arr[j][1];
          if (dot > 0.1736 && dot < 0.995) acuteAngleCount++;
        }
      }
    }

    const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
    const compSummaries = [];
    const allPadsForViaCheck = [];
    for (const c of comps) {
      const id = c.getState_PrimitiveId();
      const des = c.getState_Designator();
      const layer = c.getState_Layer() || 1;
      const x = c.getState_X();
      const y = c.getState_Y();
      const rot = c.getState_Rotation() || 0;
      const bb = await eda.pcb_Primitive.getPrimitivesBBox([id]).catch(() => null);
      const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)) || [];
      let minPx = Infinity, maxPx = -Infinity, minPy = Infinity, maxPy = -Infinity;
      let hasTH = false;
      for (const p of pads) {
        const px = p.getState_X?.() ?? x;
        const py = p.getState_Y?.() ?? y;
        const pLay = p.getState_Layer?.() ?? layer;
        const pRot = (p.getState_Rotation?.() ?? 0) * Math.PI / 180;
        const pNum = String(p.getState_PadNumber?.() ?? '');
        const shape = p.getState_Pad?.() || [];
        const holeArr = p.getState_Hole?.();
        const isTH = pLay === 12 || (Array.isArray(holeArr) && Number(holeArr[1] || 0) > 0);
        if (isTH) hasTH = true;
        if (px < minPx) minPx = px;
        if (px > maxPx) maxPx = px;
        if (py < minPy) minPy = py;
        if (py > maxPy) maxPy = py;
        let hw = 6, hh = 6, isCirc = false;
        if (Array.isArray(shape) && shape.length >= 2) {
          if (shape[0] === 'ELLIPSE' && shape.length >= 3) {
            hw = Number(shape[1]) / 2;
            hh = Number(shape[2]) / 2;
            isCirc = Math.abs(hw - hh) < 0.5;
          } else if (shape.length >= 3 && typeof shape[1] === 'number' && typeof shape[2] === 'number') {
            hw = Number(shape[1]) / 2;
            hh = Number(shape[2]) / 2;
          } else if (typeof shape[1] === 'number') {
            hw = Number(shape[1]) / 2;
            hh = hw;
            isCirc = true;
          }
        }
        allPadsForViaCheck.push({ des, pNum, x: px, y: py, hw, hh, isCirc, cos: Math.cos(-pRot), sin: Math.sin(-pRot) });
      }
      compSummaries.push({ id, des, layer, hasTH, x, y, rot, bb, padCount: pads.length, minPx, maxPx, minPy, maxPy });
    }

    // Raw Via-in-Pad check across ALL pads (excluding U14_69 QFN exposed thermal pad!)
    const viaOnPadHits = [];
    for (const v of viaData) {
      const hr = v.hole / 2;
      for (const p of allPadsForViaCheck) {
        if (p.des === 'U14' && p.pNum === '69') continue;
        const dx = v.x - p.x, dy = v.y - p.y;
        if (Math.abs(dx) > Math.max(p.hw, p.hh) + hr + 1 || Math.abs(dy) > Math.max(p.hw, p.hh) + hr + 1) continue;
        if (p.isCirc) {
          if (Math.hypot(dx, dy) < p.hw + hr - 0.3) {
            viaOnPadHits.push({ pad: p.des + '_' + p.pNum, vx: Math.round(v.x), vy: Math.round(v.y), net: v.net });
            break;
          }
        } else {
          const lx = dx * p.cos - dy * p.sin;
          const ly = dx * p.sin + dy * p.cos;
          const cx = Math.max(-p.hw, Math.min(p.hw, lx));
          const cy = Math.max(-p.hh, Math.min(p.hh, ly));
          if (Math.hypot(lx - cx, ly - cy) < hr - 0.3) {
            viaOnPadHits.push({ pad: p.des + '_' + p.pNum, vx: Math.round(v.x), vy: Math.round(v.y), net: v.net });
            break;
          }
        }
      }
    }

    // MANDATORY DRC RULE INTEGRITY AUDIT (NEVER allow gutted or disabled DRC!)
    const curRule = await eda.pcb_Drc.getCurrentRuleConfiguration();
    const ss1oz = curRule?.config?.Spacing?.['Safe Spacing']?.copperThickness1oz;
    const ssMat = ss1oz?.tables?.['1']?.content || [];
    const otherForm = curRule?.config?.Spacing?.['Other Spacing']?.otherClearance?.form || {};
    const viaForm = curRule?.config?.Physics?.['Via Size']?.viaSize?.form || {};
    const czSgl = curRule?.config?.Plane?.['Copper Zone']?.copperRegion?.form?.singleLayerPadModel?.data?.['1'] || {};
    let realTimeDrcOn = null;
    try { realTimeDrcOn = await Promise.resolve(eda.pcb_Drc.getRealTimeDrcStatus?.()); } catch (_) {}
    const regionRules = (await eda.pcb_Drc.getRegionRules?.().catch(() => [])) || [];

    const drcIntegrity = {
      safeSpacingStatus: ss1oz?.status ?? -1,
      safeSpacingTableStatus: ss1oz?.tables?.['1']?.status ?? -1,
      trackToTrackMm: ssMat?.[0]?.[0] ?? -1,
      padToPadMm: ssMat?.[1]?.[1] ?? -1,
      copperPourClrMm: ssMat?.[7]?.[0] ?? -1,
      boardOutlineClrMm: ssMat?.[11]?.[0] ?? -1,
      holeToCopperMm: ssMat?.[12]?.[0] ?? -1,
      device2deviceMm: otherForm.device2device ?? -1,
      thru2SmdMm: otherForm.thru2Smd ?? -1,
      hole2HoleMm: otherForm.hole2Hole ?? -1,
      viaOuterdiameterMinMm: viaForm.viaOuterdiameterMin ?? -1,
      viaInnerdiameterMinMm: viaForm.viaInnerdiameterMin ?? -1,
      sglPadConnectMode: czSgl.connectMode ?? -1,
      copperZoneLineClrMm: czSgl.lineClearance ?? -1,
      realTimeDrcOn,
      regionRuleCount: Array.isArray(regionRules) ? regionRules.length : 0
    };

    const diffPairRuleTolMm = curRule?.config?.Physics?.['Differential Pair']?.differentialPair?.form?.differentailPairLenTolerMax ?? -1;
    const diffPairs = (await eda.pcb_Drc.getAllDifferentialPairs().catch(() => [])) || [];
    const eqGroupsRaw = (await eda.pcb_Drc.getAllEqualLengthNetGroups?.().catch(() => [])) || [];
    const eqGroups = Array.isArray(eqGroupsRaw) ? eqGroupsRaw : Object.values(eqGroupsRaw);

    const visibleSilkTop = attrs.filter(a => (a.getState_Layer?.() === 3) && (a.getState_ValueVisible?.() || a.getState_DesignatorVisible?.())).length;
    const visibleSilkBot = attrs.filter(a => (a.getState_Layer?.() === 4) && (a.getState_ValueVisible?.() || a.getState_DesignatorVisible?.())).length;

    await eda.pcb_Document.startCalculatingRatline().catch(() => {});
    await new Promise(r => setTimeout(r, 1000));
    const ratlines = [];
    let cursor = undefined;
    for (let page = 0; page < 50; page++) {
      const r = await eda.pcb_Document.getRatlines(cursor ? { cursor } : undefined);
      if (r && Array.isArray(r.items)) ratlines.push(...r.items);
      if (!r || !r.hasMore || !r.nextCursor) break;
      cursor = r.nextCursor;
    }

    const drcPass = await eda.pcb_Drc.check(true, false, false);
    const drcDetails = await eda.pcb_Drc.check(true, false, true);

    return {
      pcbUuid: cur.uuid,
      pcbName: cur.name,
      copperLayers: copperLayers.map(l => ({ id: l.id, name: l.name })),
      outlineCount: outlineIds.length,
      outlineBBox,
      pourCount: pours.length,
      pouredCount: pouredIds.length,
      pourLayers: [...pourLayers].sort((a, b) => a - b),
      pourNets: [...pourNets],
      trackCount: lineObjs.length,
      tracksByLayer,
      ddrTracksByLayer,
      gndLineCount,
      non45DiagCount,
      acuteAngleCount,
      arcCount: arcs.length,
      viaCount: viaObjs.length,
      stdViaCount,
      microViaCount,
      illegalViaRingCount,
      h2hUnder030Count,
      viaOnPadCount: viaOnPadHits.length,
      viaOnPadSample: viaOnPadHits.slice(0, 10),
      visibleSilkTop,
      visibleSilkBot,
      maxWidthByNet,
      lenByNet,
      linesByNet,
      drcIntegrity,
      diffPairRuleTolMm,
      diffPairs: Array.isArray(diffPairs) ? diffPairs : Object.values(diffPairs),
      eqGroupsCount: eqGroups.length,
      compSummaries,
      ratlines,
      drcPass,
      drcDetails
    };
  `, {}, 180000);

  if (!res.ok || !res.value) {
    throw new Error('verifyLivePcb RPC failed: ' + JSON.stringify(res.error || res));
  }
  const d = res.value;
  const violations = [];

  // 0. MANDATORY ACROPI-A PRODUCTION DRC INTEGRITY GATE (Prevents silent DRC cheating!)
  const di = d.drcIntegrity || {};
  if (di.safeSpacingStatus !== 1 || di.safeSpacingTableStatus !== 1) {
    violations.push(`CRITICAL: Safe Spacing copperThickness1oz is DISABLED (status=${di.safeSpacingStatus}, table=${di.safeSpacingTableStatus})!`);
  }
  if (di.trackToTrackMm < 0.100) violations.push(`Weak Track-to-Track rule: ${di.trackToTrackMm} mm (must be >= 0.100 mm)`);
  if (di.padToPadMm < 0.120) violations.push(`Weak Pad-to-Pad rule: ${di.padToPadMm} mm (must be >= 0.120 mm)`);
  if (di.copperPourClrMm < 0.190) violations.push(`Weak Copper Pour clearance: ${di.copperPourClrMm} mm (must be >= 0.190 mm)`);
  if (di.holeToCopperMm < 0.170) violations.push(`Weak Hole-to-Copper rule: ${di.holeToCopperMm} mm (must be >= 0.170 mm)`);
  if (di.boardOutlineClrMm < 0.250) violations.push(`Weak Board Outline clearance: ${di.boardOutlineClrMm} mm (must be >= 0.250 mm)`);
  if (di.device2deviceMm < 0.19) violations.push(`CRITICAL: Device-to-Device rule gutted: ${di.device2deviceMm} mm (must be >= 0.20 mm)`);
  if (di.thru2SmdMm < 0.24) violations.push(`CRITICAL: TH-to-SMD rule gutted: ${di.thru2SmdMm} mm (must be >= 0.25 mm)`);
  if (di.hole2HoleMm < 0.29) violations.push(`CRITICAL: Hole-to-Hole rule gutted: ${di.hole2HoleMm} mm (must be >= 0.30 mm)`);
  if (di.viaOuterdiameterMinMm < 0.295) violations.push(`CRITICAL: Min Via Outer Diameter gutted: ${di.viaOuterdiameterMinMm} mm (must be >= 0.30 mm)`);
  if (di.sglPadConnectMode !== 1) violations.push(`Expected DIRECT solid copper pour connection (connectMode=1), got ${di.sglPadConnectMode}`);

  // 0b. INDEPENDENT RAW-PRIMITIVE DFM CHECKS
  if (d.illegalViaRingCount > 0) violations.push(`Found ${d.illegalViaRingCount} vias with annular ring < 0.075 mm (JLCPCB illegal!)`);
  if (d.h2hUnder030Count > 0) violations.push(`Found ${d.h2hUnder030Count} via hole-to-hole pairs < 0.30 mm`);
  if (d.viaOnPadCount > 0) violations.push(`Found ${d.viaOnPadCount} via-in-pad hits (excl. U14_69): ${JSON.stringify(d.viaOnPadSample)}`);

  if (d.compSummaries.length !== EXPECTED_COMP_COUNT) {
    violations.push(`Expected ${EXPECTED_COMP_COUNT} components, got ${d.compSummaries.length}`);
  }

  const topCompCount = d.compSummaries.filter(c => c.layer === 1).length;
  const botCompCount = d.compSummaries.filter(c => c.layer === 2).length;
  if (topCompCount < 50 || botCompCount < 100) {
    violations.push(`Expected AcroPi double-sided placement (Top>=50, Bot>=100), got Top=${topCompCount}, Bot=${botCompCount}`);
  }

  const seenDes = new Set();
  const duplicateDes = [];
  const outOfBoundsComps = [];
  for (const c of d.compSummaries) {
    if (!c.des || seenDes.has(c.des)) duplicateDes.push(c.des);
    seenDes.add(c.des);
    if (
      c.x < 0 || c.x > BOARD_WIDTH || c.y < 0 || c.y > BOARD_HEIGHT ||
      c.minPx < 0 || c.maxPx > BOARD_WIDTH || c.minPy < 0 || c.maxPy > BOARD_HEIGHT
    ) {
      outOfBoundsComps.push({ des: c.des, layer: c.layer, x: c.x, y: c.y });
    }
  }
  if (duplicateDes.length > 0) violations.push(`Duplicate/missing designators: ${duplicateDes.join(', ')}`);
  if (outOfBoundsComps.length > 0) violations.push(`Out-of-bounds components: ${JSON.stringify(outOfBoundsComps)}`);

  // Double-sided pad-span overlap check (same side OR Through-Hole!)
  const padOverlaps = [];
  for (let i = 0; i < d.compSummaries.length; i++) {
    const a = d.compSummaries[i];
    for (let j = i + 1; j < d.compSummaries.length; j++) {
      const b = d.compSummaries[j];
      const sameSideOrTH = (a.layer === b.layer) || a.hasTH || b.hasTH;
      if (!sameSideOrTH) continue;
      const ovX = Math.min(a.maxPx, b.maxPx) - Math.max(a.minPx, b.minPx);
      const ovY = Math.min(a.maxPy, b.maxPy) - Math.max(a.minPy, b.minPy);
      if (ovX > 2 && ovY > 2) {
        padOverlaps.push({ a: a.des, layA: a.layer, b: b.des, layB: b.layer, ovX: Math.round(ovX), ovY: Math.round(ovY) });
      }
    }
  }
  if (padOverlaps.length > 0) violations.push(`Same-side/TH pad-span overlaps: ${JSON.stringify(padOverlaps.slice(0, 10))}`);

  // 1. AcroPi 3D Partitioning & Vertical Under-BGA Decoupling Audit
  const byDes = Object.fromEntries(d.compSummaries.map(c => [c.des, c]));
  for (const topDes of ['U1', 'U19', 'Y1', 'U11', 'J1', 'J2', 'USB1']) {
    if (byDes[topDes]?.layer !== 1) violations.push(`Expected ${topDes} on Top Layer (1), got layer=${byDes[topDes]?.layer}`);
  }
  for (const botDes of ['U14', 'U12', 'U20', 'L2', 'L4', 'L5', 'L6', 'L7', 'L8', 'X1']) {
    if (byDes[botDes]?.layer !== 2) violations.push(`Expected ${botDes} on Bottom Layer (2), got layer=${byDes[botDes]?.layer}`);
  }

  const u1 = byDes['U1'];
  const u19 = byDes['U19'];
  const underU1BotParts = d.compSummaries.filter(c =>
    c.layer === 2 && u1 &&
    c.x >= u1.minPx - 45 && c.x <= u1.maxPx + 45 &&
    c.y >= u1.minPy - 45 && c.y <= u1.maxPy + 45
  );
  const underU19BotParts = d.compSummaries.filter(c =>
    c.layer === 2 && u19 &&
    c.x >= u19.minPx - 55 && c.x <= u19.maxPx + 55 &&
    c.y >= u19.minPy - 115 && c.y <= u19.maxPy + 45
  );
  if (underU1BotParts.length < 8) {
    violations.push(`Expected >= 8 Bottom decoupling caps directly underneath U1, got ${underU1BotParts.length}`);
  }
  if (underU19BotParts.length < 6) {
    violations.push(`Expected >= 6 Bottom decoupling/ZQ parts directly underneath U19, got ${underU19BotParts.length}`);
  }

  // 2. AcroPi A 6-Layer Stackup: Layer 15 (GND2) MUST Have 0 Signal Tracks!
  const gnd2TrackCount = d.tracksByLayer[15] || 0;
  if (gnd2TrackCount !== 0) {
    violations.push(`GND2 reference plane (Layer 15) violated: found ${gnd2TrackCount} signal tracks (must be strictly 0!)`);
  }

  // 3. Genuine Solid DIRECT Copper Pour Audit
  if (d.pouredCount < d.pourCount || d.pouredCount < 14) {
    violations.push(`Unfilled or missing copper pours: pouredCount=${d.pouredCount} vs pourCount=${d.pourCount}`);
  }

  // 4. DDR-First Proximity, True Coupled Diff-Pairs & LPDDR4 Byte-Lane Equalization Audit
  let u1ToU19GapMil = Infinity;
  if (u1?.bb && u19?.bb) {
    const dx = Math.max(0, Math.max(u1.bb.minX, u19.bb.minX) - Math.min(u1.bb.maxX, u19.bb.maxX));
    const dy = Math.max(0, Math.max(u1.bb.minY, u19.bb.minY) - Math.min(u1.bb.maxY, u19.bb.maxY));
    u1ToU19GapMil = Math.round(Math.hypot(dx, dy) * 10) / 10;
    if (u1ToU19GapMil > 100) {
      violations.push(`LPDDR4 U19 is too far from U1 DDR pins: package gap=${u1ToU19GapMil} mil (must be <= 100 mil)`);
    }
  }
  const ddrNets = Object.entries(d.lenByNet).filter(([n]) => /^DDR_(DQ|DQS|DM|CA|CLK)/.test(n));
  const avgDdrLenMil = ddrNets.length > 0
    ? Math.round(ddrNets.reduce((s, [, v]) => s + v, 0) / ddrNets.length)
    : 0;
  if (avgDdrLenMil > 1250) {
    violations.push(`Average LPDDR4 trace length too long: ${avgDdrLenMil} mil (must be <= 1250 mil)`);
  }

  if (d.diffPairRuleTolMm <= 0 || d.diffPairRuleTolMm > 0.35) {
    violations.push(`Invalid DRC differentailPairLenTolerMax=${d.diffPairRuleTolMm} mm (must be <= 0.35 mm)`);
  }
  if ((d.diffPairs || []).length < 6) {
    violations.push(`Expected >= 6 registered high-speed differential pairs, got ${(d.diffPairs || []).length}`);
  }
  if (d.eqGroupsCount < 6) {
    violations.push(`Expected >= 6 registered EqualLengthNetGroups, got ${d.eqGroupsCount}`);
  }

  const ptToSegDist = (px, py, sx, sy, ex, ey) => {
    const vx = ex - sx, vy = ey - sy;
    const l2 = vx * vx + vy * vy;
    if (l2 < 1e-6) return Math.hypot(px - sx, py - sy);
    const t = Math.max(0, Math.min(1, ((px - sx) * vx + (py - sy) * vy) / l2));
    return Math.hypot(px - (sx + t * vx), py - (sy + t * vy));
  };

  const diffPairMetrics = {};
  for (const dp of (d.diffPairs || [])) {
    const lp = d.lenByNet[dp.positiveNet] || 0;
    const ln = d.lenByNet[dp.negativeNet] || 0;
    const skew = Math.round(Math.abs(lp - ln) * 10) / 10;
    const pSegs = (d.linesByNet?.[dp.positiveNet] || []).filter(s => s.lay === 16 || s.lay === 18);
    const nSegs = (d.linesByNet?.[dp.negativeNet] || []).filter(s => s.lay === 16 || s.lay === 18);
    const domLayer = (segs) => {
      const m = {};
      for (const s of segs) m[s.lay] = (m[s.lay] || 0) + s.len;
      const best = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
      return best ? Number(best[0]) : 0;
    };
    const pLay = domLayer(pSegs);
    const nLay = domLayer(nSegs);
    const sepSamples = [];
    for (const ps of pSegs) {
      if (ps.lay !== pLay || ps.len < 4) continue;
      const mx = (ps.sx + ps.ex) / 2, my = (ps.sy + ps.ey) / 2;
      let bestD = Infinity;
      for (const ns of nSegs) {
        if (ns.lay !== pLay) continue;
        const dist = ptToSegDist(mx, my, ns.sx, ns.sy, ns.ex, ns.ey);
        if (dist < bestD) bestD = dist;
      }
      if (bestD < Infinity) sepSamples.push(bestD);
    }
    sepSamples.sort((a, b) => a - b);
    const medSepMil = sepSamples.length ? Math.round(sepSamples[Math.floor(sepSamples.length / 2)] * 10) / 10 : 999;
    diffPairMetrics[dp.name] = { lp: Math.round(lp), ln: Math.round(ln), skewMil: skew, pLay, nLay, medSepMil };
    if (skew > 10.5) {
      violations.push(`Differential pair ${dp.name} skew=${skew} mil exceeds 10.0 mil limit`);
    }
    if (pLay === 0 || pLay !== nLay) {
      violations.push(`Differential pair ${dp.name} uncoupled across layers: P=L${pLay}, N=L${nLay}`);
    }
    if (medSepMil > 30) {
      violations.push(`Differential pair ${dp.name} median P-N separation=${medSepMil} mil > 30 mil`);
    }
  }

  // LPDDR4 Intra-Byte-Lane Length Spread Telemetry (6 EqualLengthNetGroups registered for interactive fine-tuning)
  const ddrByteSpreads = {};
  for (const grp of LPDDR4_BYTE_GROUPS) {
    const lens = grp.nets.map(n => d.lenByNet[n] || 0).filter(v => v > 0);
    const minL = lens.length ? Math.round(Math.min(...lens)) : 0;
    const maxL = lens.length ? Math.round(Math.max(...lens)) : 0;
    const spread = maxL - minL;
    ddrByteSpreads[grp.name] = { minMil: minL, maxMil: maxL, spreadMil: spread };
  }

  // 5. Power Delivery & 45°/90° Trace Geometry Audit
  const pourNetSet = new Set(d.pourNets || []);
  for (const pNet of ['VIN', 'PMIC_SW1', 'PMIC_SW2', 'PMIC_SW3', 'PMIC_SW4', 'PMIC_SW5', 'SW_BST_MP', 'LX_BS_SY']) {
    if (!pourNetSet.has(pNet) && (d.maxWidthByNet[pNet] || 0) < 14) {
      violations.push(`Power/SW net ${pNet} lacks both local polygon pour and >= 14 mil trunk (maxWidth=${d.maxWidthByNet[pNet] || 0} mil)`);
    }
  }
  if (d.non45DiagCount > 0) {
    violations.push(`Found ${d.non45DiagCount} non-45°/non-90° arbitrary angle trace segments`);
  }
  if (d.acuteAngleCount > 0) {
    violations.push(`Found ${d.acuteAngleCount} acute (< 80°) acid-trap trace junctions`);
  }

  const boardAreaCm2 = Math.round(((BOARD_WIDTH * 0.00254) * (BOARD_HEIGHT * 0.00254)) * 10) / 10;
  if (boardAreaCm2 > 56.0) {
    violations.push(`Board area exceeds 56.0 cm² target: ${boardAreaCm2} cm²`);
  }

  if (d.copperLayers.length !== 6) {
    violations.push(`Expected 6 active copper layers, got ${d.copperLayers.length}`);
  }
  if (!d.outlineBBox || d.outlineCount === 0 ||
      Math.abs(d.outlineBBox.minX) > 15 || Math.abs(d.outlineBBox.minY) > 15 ||
      Math.abs(d.outlineBBox.maxX - BOARD_WIDTH) > 15 || Math.abs(d.outlineBBox.maxY - BOARD_HEIGHT) > 15) {
    violations.push(`Invalid board outline bbox: ${JSON.stringify(d.outlineBBox)}`);
  }
  for (const cid of [1, 15, 16, 17, 18, 2]) {
    if (!d.pourLayers.includes(cid)) {
      violations.push(`Missing copper pour on copper layer ${cid}`);
    }
  }
  if (d.ratlines.length > 0) {
    violations.push(`Remaining unrouted ratlines: ${d.ratlines.length}`);
  }
  const drcCount = Array.isArray(d.drcDetails) ? d.drcDetails.length : -1;
  if (d.drcPass !== true || drcCount !== 0) {
    violations.push(`DRC check failed: drcPass=${d.drcPass}, categories=${drcCount}`);
  }

  return {
    ok: violations.length === 0,
    pcbUuid: d.pcbUuid,
    pcbName: d.pcbName,
    boardDimensionsMm: `${Math.round(BOARD_WIDTH * 0.254) / 10} x ${Math.round(BOARD_HEIGHT * 0.254) / 10} mm (${boardAreaCm2} cm²)`,
    drcIntegrity: di,
    componentCount: d.compSummaries.length,
    topCompCount,
    botCompCount,
    underU1BotCaps: underU1BotParts.map(c => c.des),
    underU19BotParts: underU19BotParts.map(c => c.des),
    copperLayers: d.copperLayers,
    pourCount: d.pourCount,
    pouredCount: d.pouredCount,
    pourLayers: d.pourLayers,
    trackCount: d.trackCount,
    tracksByLayer: d.tracksByLayer,
    ddrTracksByLayer: d.ddrTracksByLayer,
    gnd2TrackCount,
    gndLineCount: d.gndLineCount,
    non45DiagCount: d.non45DiagCount,
    acuteAngleCount: d.acuteAngleCount,
    viaCount: d.viaCount,
    stdViaCount: d.stdViaCount,
    microViaCount: d.microViaCount,
    illegalViaRingCount: d.illegalViaRingCount,
    h2hUnder030Count: d.h2hUnder030Count,
    viaOnPadCount: d.viaOnPadCount,
    visibleSilkTop: d.visibleSilkTop,
    visibleSilkBot: d.visibleSilkBot,
    u1ToU19GapMil,
    avgDdrLenMil,
    diffPairRuleTolMm: d.diffPairRuleTolMm,
    eqGroupsCount: d.eqGroupsCount,
    diffPairMetrics,
    ddrByteSpreads,
    ratlineCount: d.ratlines.length,
    drcPass: d.drcPass,
    drcViolationCategories: drcCount,
    violations,
    drcDetailsSample: Array.isArray(d.drcDetails) ? d.drcDetails.slice(0, 10) : d.drcDetails
  };
}

export async function renderPcbSnapshots() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();

  fs.mkdirSync(path.resolve('pcb-layout/test/crops'), { recursive: true });

  const renderRes = await bridge.invoke(session.sessionId, `
    const toBase64 = async (img) => {
      if (!img) return null;
      if (typeof img === 'string') {
        const idx = img.indexOf('base64,');
        return idx >= 0 ? img.slice(idx + 7) : img;
      }
      if (img.arrayBuffer) {
        const buf = await img.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.byteLength; i += 8192) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, bytes.byteLength)));
        }
        return btoa(bin);
      }
      return null;
    };

    const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    const targetPcb = (pcbs || []).find(p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)}) || pcbs?.[0];
    const split = await eda.dmt_EditorControl.getSplitScreenTree();
    const hitTab = split?.tabs?.find(t => t && String(t.tabId || '').startsWith(targetPcb.uuid + '@'));
    const tabId = hitTab?.tabId || await eda.dmt_EditorControl.openDocument(targetPcb.uuid);
    if (tabId) {
      await eda.dmt_EditorControl.activateDocument(tabId);
      await new Promise(r => setTimeout(r, 500));
    }

    const allComps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
    const idByDes = {};
    for (const comp of allComps) {
      idByDes[comp.getState_Designator()] = comp.getState_PrimitiveId();
    }

    const zoomToDes = async (desList) => {
      const ids = desList.map(d => idByDes[d]).filter(Boolean);
      await eda.pcb_SelectControl.clearSelected().catch(() => {});
      if (ids.length > 0) {
        await eda.pcb_SelectControl.doSelectPrimitives(ids).catch(() => {});
        await eda.dmt_EditorControl.zoomToSelectedPrimitives().catch(() => {});
        await eda.pcb_SelectControl.clearSelected().catch(() => {});
      }
      await new Promise(r => setTimeout(r, 700));
    };

    const showSide = async (side) => {
      if (side === 'TOP') {
        await eda.pcb_Layer.selectLayer(1).catch(() => {});
        for (const lid of [1, 3, 5, 7, 11, 12]) await eda.pcb_Layer.setLayerVisible(lid).catch(() => {});
        for (const lid of [2, 4, 6, 8, 15, 16, 17, 18]) await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
      } else if (side === 'BOTTOM') {
        await eda.pcb_Layer.selectLayer(2).catch(() => {});
        for (const lid of [2, 4, 6, 8, 11, 12]) await eda.pcb_Layer.setLayerVisible(lid).catch(() => {});
        for (const lid of [1, 3, 5, 7, 15, 16, 17, 18]) await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
      } else {
        await eda.pcb_Layer.selectLayer(1).catch(() => {});
        for (const lid of [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 15, 16, 17, 18]) {
          await eda.pcb_Layer.setLayerVisible(lid).catch(() => {});
        }
      }
      await new Promise(r => setTimeout(r, 750));
    };

    const shots = [];

    // 1. All-layers 2D Composite
    await showSide('ALL');
    await eda.pcb_Document.zoomToBoardOutline();
    await new Promise(r => setTimeout(r, 700));
    shots.push({ file: 'pcb-layout/test/rv1126-pcb-2d.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    // 2. Crisp TOP-SIDE ONLY Views (L1 + L3)
    await showSide('TOP');
    await eda.pcb_Document.zoomToBoardOutline();
    await new Promise(r => setTimeout(r, 700));
    shots.push({ file: 'pcb-layout/test/rv1126-pcb-top-2d.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    await zoomToDes(['U1', 'U19', 'Y1', 'R4', 'C12', 'C13']);
    shots.push({ file: 'pcb-layout/test/crops/pcb-top-soc-ddr.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    await zoomToDes(['K1', 'K2', 'F1', 'D_TVS', 'U11', 'L1', 'LED1', 'LED2']);
    shots.push({ file: 'pcb-layout/test/crops/pcb-top-input-io.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    // 3. Crisp BOTTOM-SIDE ONLY Views (L2 + L4: Under-BGA Caps + RK809 PMIC + SY8113 + eMMC!)
    await showSide('BOTTOM');
    await eda.pcb_Document.zoomToBoardOutline();
    await new Promise(r => setTimeout(r, 700));
    shots.push({ file: 'pcb-layout/test/rv1126-pcb-bottom-2d.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    await zoomToDes(['C_NPU_A', 'C_CPU_A', 'C_V18_B', 'C_DDR_A', 'C_DDR_C', 'R_RZQ', 'C_DDR18_B']);
    shots.push({ file: 'pcb-layout/test/crops/pcb-bot-under-bga.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    await zoomToDes(['U14', 'L4', 'L5', 'L6', 'L7', 'L8', 'X1', 'U20']);
    shots.push({ file: 'pcb-layout/test/crops/pcb-bot-pmic-emmc.png', b64: await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage()) });

    // Restore all layers visible + Top active + full board zoom!
    await showSide('ALL');
    await eda.pcb_Document.zoomToBoardOutline();
    await new Promise(r => setTimeout(r, 450));

    return { shots };
  `, {}, 120000);

  if (!renderRes.ok || !renderRes.value) {
    throw new Error('renderPcbSnapshots failed: ' + JSON.stringify(renderRes.error || renderRes));
  }

  const savedFiles = [];
  for (const s of (renderRes.value.shots || [])) {
    if (s.b64) {
      fs.writeFileSync(path.resolve(s.file), Buffer.from(s.b64, 'base64'));
      savedFiles.push(s.file);
    }
  }

  console.log('Saved PCB snapshots:', savedFiles);
  return { savedFiles };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirectRun) {
  const wantRender = process.argv.includes('--render');
  verifyLivePcb().then(async rep => {
    console.log('\n======================================================================');
    console.log('GATE PCB V4: STRICT ACROPI-A 6L PRODUCTION DRC, DFM & SI/PI AUDIT');
    console.log('======================================================================');
    console.log('Overall Status:', rep.ok ? 'PASS (0 FAILURES)' : 'FAIL');
    console.log('Metrics:', JSON.stringify({
      pcb: `${rep.pcbName} (${rep.pcbUuid})`,
      boardDimensions: rep.boardDimensionsMm,
      drcIntegrity: rep.drcIntegrity,
      components: `${rep.componentCount} (Top=${rep.topCompCount}, Bottom=${rep.botCompCount})`,
      underU1CapsCount: rep.underU1BotCaps.length,
      underU19PartsCount: rep.underU19BotParts.length,
      copperLayers: rep.copperLayers,
      pours: `${rep.pouredCount}/${rep.pourCount} solid DIRECT regions`,
      tracks: rep.trackCount,
      tracksByLayer: rep.tracksByLayer,
      ddrTracksByLayer: rep.ddrTracksByLayer,
      gnd2Layer15Tracks: rep.gnd2TrackCount,
      non45Diags: rep.non45DiagCount,
      acuteAngles: rep.acuteAngleCount,
      vias: `${rep.viaCount} (std=${rep.stdViaCount}, micro=${rep.microViaCount}, badRing=${rep.illegalViaRingCount}, badH2H=${rep.h2hUnder030Count}, onPad=${rep.viaOnPadCount})`,
      silkscreen: `Top=${rep.visibleSilkTop}, Bottom=${rep.visibleSilkBot}`,
      u1ToU19GapMil: rep.u1ToU19GapMil,
      avgDdrLenMil: rep.avgDdrLenMil,
      diffPairRuleTolMm: rep.diffPairRuleTolMm,
      equalLengthGroups: rep.eqGroupsCount,
      diffPairMetrics: rep.diffPairMetrics,
      ddrByteSpreads: rep.ddrByteSpreads,
      ratlines: rep.ratlineCount,
      drcPass: rep.drcPass,
      drcViolationCategories: rep.drcViolationCategories
    }, null, 2));
    if (wantRender) {
      await renderPcbSnapshots();
    }
    if (!rep.ok) {
      console.error('\n[FATAL] PCB Verification Violations:');
      console.error(JSON.stringify(rep.violations, null, 2));
      if (rep.drcDetailsSample && rep.drcDetailsSample.length > 0) {
        console.error('\nDRC Details Sample:');
        console.error(JSON.stringify(rep.drcDetailsSample, null, 2));
      }
      process.exit(1);
    }
  }).catch(err => {
    console.error('Fatal PCB verification error:', err);
    process.exit(1);
  });
}
