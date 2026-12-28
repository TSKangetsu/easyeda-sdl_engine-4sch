import path from 'path';
import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { PcbCompiler } from '../../compiler/pcb-compiler.js';
import { PcbRouter } from '../../compiler/pcb-router.js';

const EXPECTED_PROJ_UUID = '551dae8fe88f4304a4cbaa3ec9480980';
const EXPECTED_SCH_UUID = 'dbb155f864f01e01';
const EXPECTED_PCB_NAME = 'PCB1';
const EXPECTED_BOARD_NAME = 'Board1';
const EXPECTED_COMP_COUNT = 183;

// V4 Clean-Slate AcroPi-A Compliant Compact Double-Sided Board: 3400 x 2440 mil (86.4 x 62.0 mm = 53.5 cm²)
const BOARD_WIDTH = 3400;
const BOARD_HEIGHT = 2440;
const BOARD_RADIUS = 95;
// AcroPi A 6-Layer Stackup: 1=Top, 15=GND2 (100% unbroken solid GND, 0 tracks!), 16=SIG3, 17=VCC4, 18=SIG5, 2=Bottom
const COPPER_LAYERS_6L = [1, 15, 16, 17, 18, 2];
const FORBID_PLANAR_LAYERS = [15]; // Strictly 0 signal traces on Layer 15 (GND2)!

// Dedicated single-layer stripline assignment for TRUE side-by-side coupled parallel differential pairs!
const DIFF_PAIRS_6 = [
  { name: 'DDR_CLK', p: 'DDR_CLKP', n: 'DDR_CLKN', prefLayers: [16, 18] },
  { name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N', prefLayers: [16, 18] },
  { name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N', prefLayers: [18, 16] },
  { name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N', prefLayers: [18, 16] },
  { name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N', prefLayers: [18, 16] },
  { name: 'USB_OTG0', p: 'USB_OTG0_DP', n: 'USB_OTG0_DM', prefLayers: [18, 16] }
];

const LPDDR4_BYTE_GROUPS = [
  {
    name: 'LPDDR4_DQA_00-07',
    color: { r: 0, g: 188, b: 212, alpha: 1 },
    dqsNets: ['DDR_DQS0P', 'DDR_DQS0N'],
    nets: ['DDR_DQ0', 'DDR_DQ1', 'DDR_DQ2', 'DDR_DQ3', 'DDR_DQ4', 'DDR_DQ5', 'DDR_DQ6', 'DDR_DQ7', 'DDR_DM0', 'DDR_DQS0P', 'DDR_DQS0N']
  },
  {
    name: 'LPDDR4_DQA_08-15',
    color: { r: 38, g: 166, b: 154, alpha: 1 },
    dqsNets: ['DDR_DQS1P', 'DDR_DQS1N'],
    nets: ['DDR_DQ8', 'DDR_DQ9', 'DDR_DQ10', 'DDR_DQ11', 'DDR_DQ12', 'DDR_DQ13', 'DDR_DQ14', 'DDR_DQ15', 'DDR_DM1', 'DDR_DQS1P', 'DDR_DQS1N']
  },
  {
    name: 'LPDDR4_DQB_00-07',
    color: { r: 66, g: 165, b: 245, alpha: 1 },
    dqsNets: ['DDR_DQS2P', 'DDR_DQS2N'],
    nets: ['DDR_DQ16', 'DDR_DQ17', 'DDR_DQ18', 'DDR_DQ19', 'DDR_DQ20', 'DDR_DQ21', 'DDR_DQ22', 'DDR_DQ23', 'DDR_DM2', 'DDR_DQS2P', 'DDR_DQS2N']
  },
  {
    name: 'LPDDR4_DQB_08-15',
    color: { r: 126, g: 87, b: 194, alpha: 1 },
    dqsNets: ['DDR_DQS3P', 'DDR_DQS3N'],
    nets: ['DDR_DQ24', 'DDR_DQ25', 'DDR_DQ26', 'DDR_DQ27', 'DDR_DQ28', 'DDR_DQ29', 'DDR_DQ30', 'DDR_DQ31', 'DDR_DM3', 'DDR_DQS3P', 'DDR_DQS3N']
  }
];

const EQUAL_LENGTH_GROUPS_6 = [
  ...LPDDR4_BYTE_GROUPS,
  {
    name: 'DDR_ADDR_CTRL',
    color: { r: 255, g: 202, b: 40, alpha: 1 },
    nets: ['DDR_A0', 'DDR_A1', 'DDR_A2', 'DDR_A3', 'DDR_A4', 'DDR_A5', 'DDR_A6', 'DDR_A7', 'DDR_A8', 'DDR_A9', 'DDR_A10', 'DDR_A11', 'DDR_A12', 'DDR_A13', 'DDR_A14', 'DDR_A15', 'DDR_A16', 'DDR_BA0', 'DDR_BA1', 'DDR_BG0', 'DDR_ACTN', 'DDR_CKE', 'DDR_CS0N', 'DDR_ODT0']
  },
  {
    name: 'EMMC_DATA_00-07',
    color: { r: 102, g: 187, b: 106, alpha: 1 },
    nets: ['EMMC_D0', 'EMMC_D1', 'EMMC_D2', 'EMMC_D3', 'EMMC_D4', 'EMMC_D5', 'EMMC_D6', 'EMMC_D7', 'EMMC_CMD']
  }
];

// Only the 6 inner-row 0.50mm BGA-153 eMMC fanout nets get the scoped EMMC_050_BGA Track-to-SMD-Pad rule (0.080 mm);
// 100% of the entire rest of the board stays locked at strict AcroPi A production rules (0.107/0.127/0.200/0.300 mm)!
const EMMC_050_BGA_NETS = ['EMMC_D3', 'EMMC_D4', 'EMMC_D5', 'EMMC_D6', 'EMMC_D7', '$7N3361'];

const MODAL_DISMISSER_SRC = `
  function clickVisibleConfirmModals() {
    let clicked = 0;
    const docs = [globalThis.document, globalThis.top?.document].filter(Boolean);
    for (const d of docs) {
      const modals = d.querySelectorAll('#lc-tips-modal-id, [id*="modal" i], [class*="lc_modal" i], #noticeCompVUpdatedDlg');
      for (const m of modals) {
        const st = d.defaultView?.getComputedStyle?.(m);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
        const txt = (m.textContent || '').trim();
        if (!txt) continue;
        if (txt.includes('未开启的层') || txt.includes('Mechanical') || txt.includes('工程库存在其他版本')) {
          const btns = [...m.querySelectorAll('button')].filter(
            b => (b.textContent || '').includes('确认') || (b.textContent || '').includes('确定') || (b.textContent || '').toLowerCase().includes('ok')
          );
          for (const b of btns) { b.click(); clicked++; }
        }
      }
    }
    return clicked;
  }
`;

/**
 * STRICT, UNCHEATED AcroPi A 6-Layer Production DRC Rules (JLCPCB-Legal):
 * - copperThickness1oz.status = 1 (explicitly ACTIVE — NEVER 0!)
 * - Track-to-Track / Track-to-SMD / Track-to-Via: 0.107 mm (4.21 mil — exact AcroPi A!)
 * - SMD/TH/Via to SMD/TH/Via: 0.127 mm (5.00 mil — exact AcroPi A!)
 * - Via-to-Via: 0.107 mm (4.21 mil — stricter than AcroPi A 3.54 mil!)
 * - Copper / Plane Zone Clearance: 0.200 mm (7.87 mil — exact AcroPi A!)
 * - Hole to Copper: 0.178 mm (7.00 mil — exact JLCPCB 6L!)
 * - Hole to Hole: 0.300 mm (11.81 mil — exact AcroPi A!)
 * - Board Outline to Copper: 0.300 mm (11.81 mil — exact JLCPCB 6L!)
 * - Device to Device: 0.200 mm (7.87 mil — NEVER 0!)
 * - TH to SMD: 0.250 mm (9.84 mil — NEVER 0!)
 * - Via Size: min 0.15 / 0.30 mm (annular ring >= 0.075 mm JLCPCB legal!), default 0.25 / 0.45 mm
 * - Copper Zone Pad Connection: DIRECT (connectMode = 1, clearance = 0.200 mm)
 * - Differential Pair: max skew 0.254 mm (10 mil), min width 0.102 mm, min spacing 0.102 mm
 * - Scoped Sub-Rule `EMMC_050_BGA`: Track-to-SMD = 0.080 mm ONLY for the 6 inner-row 0.50mm U20 eMMC nets!
 */
const ACROPI_A_STRICT_DRC_SRC = `
  async function applyAcroPiAStrict6LayerDrcRules(allNetArr = []) {
    for (const [lid, lname] of [[15, 'GND2'], [16, 'SIG3'], [17, 'VCC4'], [18, 'SIG5']]) {
      await eda.pcb_Layer.modifyLayer(lid, { name: lname }).catch(() => false);
    }

    const curRule = await eda.pcb_Drc.getCurrentRuleConfiguration();
    const cfg = curRule?.config ? JSON.parse(JSON.stringify(curRule.config)) : null;
    if (!cfg) return { ok: false, reason: 'No curRule.config' };

    const safeTbl = cfg?.Spacing?.['Safe Spacing'];
    if (safeTbl) {
      const c1 = safeTbl.copperThickness1oz;
      if (c1) {
        c1.status = 1;
        c1.isSetDefault = true;
        if (c1.tables?.['1']) c1.tables['1'].status = 1;
        const content = c1.tables?.['1']?.content || c1.table;
        if (Array.isArray(content)) {
          for (let r = 0; r < content.length; r++) {
            for (let c = 0; c < content[r].length; c++) {
              if (r === 7 || c === 7) {
                content[r][c] = 0.200; // Copper/Plane Zone = 7.87 mil (AcroPi A)
              } else if (r === 11 || c === 11) {
                content[r][c] = 0.300; // Board Outline = 0.30 mm (JLCPCB 6L)
              } else if (r === 12 || c === 12) {
                content[r][c] = 0.178; // Hole to Copper = 7.0 mil (JLCPCB 6L)
              } else if (r === 0 || c === 0 || (r === 5 && c === 5)) {
                content[r][c] = 0.107; // Track-Track, Track-Pad, Track-Via, Via-Via = 4.21 mil (AcroPi A)
              } else {
                content[r][c] = 0.127; // Pad-Pad, Pad-Via, etc. = 5.00 mil (AcroPi A)
              }
            }
          }
        }
        // Scoped sub-rule ONLY for the 6 inner-row 0.50mm BGA-153 eMMC fanout nets!
        const emmcSub = JSON.parse(JSON.stringify(c1));
        emmcSub.editName = 'EMMC_050_BGA';
        emmcSub.isSetDefault = false;
        emmcSub.status = 1;
        const emmcContent = emmcSub.tables?.['1']?.content || emmcSub.table;
        if (Array.isArray(emmcContent) && emmcContent[1]) {
          emmcContent[1][0] = 0.080; // Track to SMD Pad = 0.080 mm inside 0.50mm U20 BGA ONLY!
        }
        safeTbl['EMMC_050_BGA'] = emmcSub;
      }
      if (safeTbl.copperThickness2oz) {
        safeTbl.copperThickness2oz.isSetDefault = false;
      }
    }

    if (cfg?.Spacing?.['Other Spacing']?.otherClearance?.form) {
      const oForm = cfg.Spacing['Other Spacing'].otherClearance.form;
      oForm.device2device = 0.200; // STRICT >= 0.20 mm real physical assembly clearance (NEVER 0!)
      oForm.thru2Smd = 0.250;      // STRICT >= 0.25 mm TH-to-SMD clearance (NEVER 0!)
      oForm.hole2Hole = 0.300;     // STRICT >= 0.30 mm Hole-to-Hole (AcroPi A!)
    }

    const trackSec = cfg?.Physics?.Track;
    if (trackSec) {
      for (const tk of Object.keys(trackSec)) {
        const d1 = trackSec[tk]?.form?.data?.['1'];
        if (d1) {
          d1.minValue = 0.089;     // 3.5 mil min (for 0.50mm BGA neckdown)
          d1.defaultValue = 0.107; // 4.21 mil AcroPi A default
        }
        const f = trackSec[tk]?.form;
        if (f && 'strokeWidthMin' in f) {
          f.strokeWidthMin = 0.089;
          f.strokeWidthDefault = 0.107;
        }
      }
    }

    const dpForm = cfg?.Physics?.['Differential Pair']?.differentialPair?.form;
    if (dpForm) {
      if (dpForm.strokeWidthTables?.data?.['1']) {
        dpForm.strokeWidthTables.data['1'].minValue = 0.100;
        dpForm.strokeWidthTables.data['1'].defaultValue = 0.107;
      }
      if (dpForm.diffPairSpacingTables?.data?.['1']) {
        dpForm.diffPairSpacingTables.data['1'].minValue = 0.102;
        dpForm.diffPairSpacingTables.data['1'].defaultValue = 0.127;
      }
      dpForm.differentailPairLenTolerMax = 0.254;
    }

    const viaForm = cfg?.Physics?.['Via Size']?.viaSize?.form;
    if (viaForm) {
      viaForm.viaInnerdiameterMin = 0.15;
      viaForm.viaOuterdiameterMin = 0.30;      // STRICT >= 0.30 mm (annular ring >= 0.075 mm JLCPCB legal!)
      viaForm.viaInnerdiameterDefault = 0.25;
      viaForm.viaOuterdiameterDefault = 0.45;
    }

    const czForm = cfg?.Plane?.['Copper Zone']?.copperRegion?.form;
    if (czForm) {
      if (czForm.singleLayerPadModel?.data?.['1']) {
        czForm.singleLayerPadModel.data['1'].connectMode = 1; // DIRECT solid connection (AcroPi A)
        czForm.singleLayerPadModel.data['1'].lineClearance = 0.200;
        czForm.singleLayerPadModel.data['1'].lineWidth = 0.127;
      }
      if (czForm.multiLayerPadModel?.data?.['1']) {
        czForm.multiLayerPadModel.data['1'].connectMode = 1; // DIRECT solid connection (AcroPi A)
        czForm.multiLayerPadModel.data['1'].lineClearance = 0.200;
        czForm.multiLayerPadModel.data['1'].lineWidth = 0.127;
      }
    }
    if (cfg?.Plane?.['Plane Zone']?.innerPlane?.form?.data?.['1']) {
      cfg.Plane['Plane Zone'].innerPlane.form.data['1'].lineClearance = 0.200;
    }

    const smForm = cfg?.Expansion?.['Solder Mask Expansion']?.solderMaskExpansion?.form;
    if (smForm) {
      smForm.padToplayerExpansion = 0.050;
      smForm.padBottomlayerExpansion = 0.050;
    }

    const applied = await eda.pcb_Drc.overwriteCurrentRuleConfiguration(cfg);

    // Keep ALL nets strictly on default AcroPi A 0.107mm rule globally;
    // ONLY the U20_BGA_ROOM Region Rule on Layer 2 uses EMMC_050_BGA inside U20's 0.50mm footprint!
    const curNetRules = await eda.pcb_Drc.getNetRules().catch(() => null);
    let netRulesApplied = false;
    if (Array.isArray(curNetRules)) {
      const resetEntry = (entry) => {
        if (!entry || typeof entry !== 'object') return;
        if (entry.type === 'net' && entry['Safe Spacing'] === 'EMMC_050_BGA') {
          entry['Safe Spacing'] = 'default';
        }
        if (Array.isArray(entry.sub)) {
          for (const ch of entry.sub) resetEntry(ch);
        }
      };
      for (const nr of curNetRules) resetEntry(nr);
      netRulesApplied = await eda.pcb_Drc.overwriteNetRules(curNetRules).catch(() => false);
    }

    // Enable Real-Time DRC so the user immediately sees live DRC feedback in EasyEDA Pro!
    try { await eda.pcb_Drc.startRealTimeDrc?.(); } catch (_) {}

    const verifyCfg = await eda.pcb_Drc.getCurrentRuleConfiguration();
    const okVerify =
      verifyCfg?.config?.Spacing?.['Safe Spacing']?.copperThickness1oz?.status === 1 &&
      (verifyCfg?.config?.Spacing?.['Other Spacing']?.otherClearance?.form?.device2device ?? 0) >= 0.19 &&
      (verifyCfg?.config?.Spacing?.['Other Spacing']?.otherClearance?.form?.hole2Hole ?? 0) >= 0.29 &&
      (verifyCfg?.config?.Physics?.['Via Size']?.viaSize?.form?.viaOuterdiameterMin ?? 0) >= 0.295;

    return { ok: Boolean(applied && okVerify), applied, netRulesApplied, okVerify };
  }
`;

export async function activateBoardPcb(bridge, sessionId) {
  const res = await bridge.invoke(sessionId, `
    ${MODAL_DISMISSER_SRC}
    clickVisibleConfirmModals();

    let curProj = await eda.dmt_Project.getCurrentProjectInfo().catch(() => null);
    if (!curProj || !curProj.uuid) {
      await eda.dmt_Project.openProject(${JSON.stringify(EXPECTED_PROJ_UUID)});
      await Promise.race([
        eda.dmt_Project.waitForReady(${JSON.stringify(EXPECTED_PROJ_UUID)}, 25000).catch(() => {}),
        new Promise(r => setTimeout(r, 20000))
      ]);
      for (let w = 0; w < 15; w++) {
        const chk = await eda.dmt_Pcb.getAllPcbsInfo().catch(() => null);
        if (Array.isArray(chk) && chk.length > 0) break;
        await new Promise(r => setTimeout(r, 800));
      }
      clickVisibleConfirmModals();
    }

    const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    const targetPcb = (pcbs || []).find(
      p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)} && p.name === ${JSON.stringify(EXPECTED_PCB_NAME)}
    ) || (pcbs || []).find(p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)});
    if (!targetPcb) {
      throw new Error('Cannot find Board1 PCB in project: ' + JSON.stringify(pcbs));
    }

    const split = await eda.dmt_EditorControl.getSplitScreenTree();
    const hitTab = (split && Array.isArray(split.tabs))
      ? split.tabs.find(t => t && (
          String(t.tabId || '').startsWith(targetPcb.uuid + '@') ||
          (t.data?.doctype === 3 && t.data?.['real-title'] === targetPcb.name && String(t.tabId || '').includes(targetPcb.uuid))
        ))
      : null;

    let tabId = hitTab?.tabId || null;
    if (!tabId) {
      tabId = await eda.dmt_EditorControl.openDocument(targetPcb.uuid);
      await new Promise(r => setTimeout(r, 800));
    }
    if (tabId) {
      await eda.dmt_EditorControl.activateDocument(tabId);
      await new Promise(r => setTimeout(r, 500));
    }
    clickVisibleConfirmModals();
    if (eda.dmt_EditorControl.waitForDocumentReady) {
      await Promise.race([
        eda.dmt_EditorControl.waitForDocumentReady(targetPcb.uuid),
        new Promise(r => setTimeout(r, 1500))
      ]).catch(() => {});
    }

    const cur = await eda.dmt_Pcb.getCurrentPcbInfo();
    if (!cur || cur.uuid !== targetPcb.uuid) {
      throw new Error('Failed to activate target Board1 PCB! cur=' + JSON.stringify(cur) + ', expected=' + targetPcb.uuid);
    }

    const proj = await eda.dmt_Project.getCurrentProjectInfo();
    const sch = (await eda.dmt_Schematic.getCurrentSchematicInfo().catch(() => null)) || proj?.data?.[0]?.schematic;
    return { pcb: cur, tabId, schUuid: sch?.uuid || ${JSON.stringify(EXPECTED_SCH_UUID)} };
  `, {}, 60000);

  if (!res.ok || !res.value) {
    throw new Error('activateBoardPcb failed: ' + JSON.stringify(res.error || res));
  }
  return res.value;
}

/**
 * Normalize a probed component (`layer = 1` or `layer = 2`, arbitrary `rot`) back to canonical
 * Top-layer 0-degree local coordinates using its TRUE, UNCLAMPED physical footprint body bbox
 * (attributes are centered/hidden before probing so `realBBox` equals true package silkscreen + pad span!).
 */
function buildCompZeroModel(c) {
  const cx = c.x || 0;
  const cy = c.y || 0;
  const rot = c.rot || 0;
  const curLayer = c.layer || 1;
  const zeroPads = [];
  let minDx0 = Infinity, maxDx0 = -Infinity, minDy0 = Infinity, maxDy0 = -Infinity;

  for (const p of (c.padList || [])) {
    const dx = (p.x ?? cx + (p.dx || 0)) - cx;
    const dy = (p.y ?? cy + (p.dy || 0)) - cy;
    const unrot = PcbCompiler.toZeroRotationLocal(dx, dy, rot);
    const dx0 = unrot.dx0;
    const dy0 = curLayer === 2 ? -unrot.dy0 : unrot.dy0;

    const shape = Array.isArray(p.pad) ? p.pad : ['RECT', 20, 20, 0];
    let pw = Number(shape[1] || 20);
    let ph = Number(shape[2] || pw);
    if (shape[0] === 'OVAL' && pw < ph && c.padList.length === 3 && pw <= 5) {
      pw = Math.max(pw, 120);
    }
    const localPadRot = Number(p.rot || 0) - rot;
    const { dx: rx, dy: ry } = PcbCompiler.rotatePoint(pw / 2, ph / 2, localPadRot);
    const halfW = Math.max(Math.abs(rx), Math.abs(PcbCompiler.rotatePoint(pw / 2, -ph / 2, localPadRot).dx));
    const halfH = Math.max(Math.abs(ry), Math.abs(PcbCompiler.rotatePoint(pw / 2, -ph / 2, localPadRot).dy));

    if (dx0 - halfW < minDx0) minDx0 = dx0 - halfW;
    if (dx0 + halfW > maxDx0) maxDx0 = dx0 + halfW;
    if (dy0 - halfH < minDy0) minDy0 = dy0 - halfH;
    if (dy0 + halfH > maxDy0) maxDy0 = dy0 + halfH;

    zeroPads.push({ dx0, dy0, net: p.net || '', padNum: p.padNum });
  }

  // NEVER shrink realBBox below the true package silkscreen/courtyard outline!
  // Only clamp runaway detached text on TP* (whose round pad is exact) — for ALL other parts, take the FULL union of pads + realBBox!
  if (c.realBBox && Number.isFinite(minDx0)) {
    const relCur = {
      minDx: c.realBBox.minX - cx,
      maxDx: c.realBBox.maxX - cx,
      minDy: c.realBBox.minY - cy,
      maxDy: c.realBBox.maxY - cy
    };
    const relRot0 = PcbCompiler.rotateRelativeBBox(relCur, (360 - rot) % 360);
    const rel0 = curLayer === 2
      ? { minDx: relRot0.minDx, maxDx: relRot0.maxDx, minDy: -relRot0.maxDy, maxDy: -relRot0.minDy }
      : relRot0;
    if (/^TP/.test(c.des)) {
      const tpClamp = 12;
      minDx0 = Math.max(minDx0 - tpClamp, Math.min(minDx0, rel0.minDx));
      maxDx0 = Math.min(maxDx0 + tpClamp, Math.max(maxDx0, rel0.maxDx));
      minDy0 = Math.max(minDy0 - tpClamp, Math.min(minDy0, rel0.minDy));
      maxDy0 = Math.min(maxDy0 + tpClamp, Math.max(maxDy0, rel0.maxDy));
    } else {
      minDx0 = Math.min(minDx0, rel0.minDx);
      maxDx0 = Math.max(maxDx0, rel0.maxDx);
      minDy0 = Math.min(minDy0, rel0.minDy);
      maxDy0 = Math.max(maxDy0, rel0.maxDy);
    }
  }

  if (!Number.isFinite(minDx0)) {
    minDx0 = -30; maxDx0 = 30; minDy0 = -30; maxDy0 = 30;
  }

  // Real physical assembly margin on top of true unclamped package bbox (>= 0.20 mm device2device DRC!)
  const bodyMargin = /^(U1|U19|U20|U14)$/.test(c.des) ? 10 : 6;
  const box0 = {
    minDx: Math.round((minDx0 - bodyMargin) * 10) / 10,
    maxDx: Math.round((maxDx0 + bodyMargin) * 10) / 10,
    minDy: Math.round((minDy0 - bodyMargin) * 10) / 10,
    maxDy: Math.round((maxDy0 + bodyMargin) * 10) / 10
  };

  return { ...c, hasTH: Boolean(c.hasTH), zeroPads, box0 };
}

/**
 * V4 Clean-Slate AcroPi-A Double-Sided 6-Layer Floorplan (3400 x 2440 mil = 86.4 x 62.0 mm = 53.5 cm²):
 * - True unclamped package bboxes + >= 14 mil (0.36 mm >> 0.20 mm DRC) assembly clearance everywhere!
 * - Flush mechanical connectors: USB1 flush South edge, K1/K2 flush West edge (0 overhang), J1/J2 North edge.
 * - Top Layer (L1, 63 parts): U1 (RV1126), U19 (LPDDR4, 65 mil face-to-face South of U1 DDR PHY),
 *   Y1 (24MHz + R4/C12/C13), U11 (MP9943 + F1/D_TVS/C1/C2/L1/R_ISO1/C5/C6), J1/J2, USB1, K1/K2, KEY1..3, LED1..2, H1..4, 34 TH TPs.
 * - Bottom Layer (L2, 120 parts):
 *   1. Under-U1 Vertical Core Decoupling (10 caps right beneath U1 power core, >= 24 mil inter-cap gap)
 *   2. Under-U19 Vertical LPDDR4 Decoupling & ZQ (4 caps inside U19 horizontal ball-free channel + 5 South edge)
 *   3. U20 (eMMC BGA-153, true 540x485 mil body) + 9 eMMC passives strictly outside U20 body (>= 40 mil clear!)
 *   4. U14 (RK809-2 PMIC) + Radial L4..L8 + X1 (32.768kHz) + 49 Buck/LDO/Bias passives on Bottom East
 *   5. U12 (SY8113 NPU Buck) + L2 + passives on Bottom West adjacent to U1 VDD_NPU balls + IO passives
 */
function computeFloorplanPlacements(compList) {
  const models = {};
  for (const c of compList) {
    models[c.des] = buildCompZeroModel(c);
  }

  const placed = {};
  const fixedIds = new Set();

  const setPos = (des, x, y, rot = 0, layer = 1, isFixed = false) => {
    const m = models[des];
    if (!m) throw new Error(`Missing component designator in imported PCB: ${des}`);
    const effLayer = m.hasTH ? 1 : layer;
    placed[des] = {
      id: des,
      primId: m.id,
      layer: effLayer,
      hasTH: m.hasTH,
      x: Math.round(x),
      y: Math.round(y),
      rotation: ((rot % 360) + 360) % 360,
      bboxRel: PcbCompiler.transformRelativeBBox(m.box0, rot, effLayer)
    };
    if (isFixed) fixedIds.add(des);
  };

  const getPadCoordsByNet = (desList) => {
    const map = {};
    for (const d of desList) {
      const p = placed[d];
      const m = models[d];
      if (!p || !m) continue;
      for (const pad of m.zeroPads) {
        if (!pad.net || pad.net === 'GND') continue;
        const r = PcbCompiler.localToWorldOffset(pad.dx0, pad.dy0, p.rotation, p.layer);
        const wx = p.x + r.dx;
        const wy = p.y + r.dy;
        if (!map[pad.net]) map[pad.net] = [];
        map[pad.net].push({ x: wx, y: wy });
      }
    }
    return map;
  };

  const setPosOpt = (des, x, y, peerMap, layer = 1, isFixed = false, filterFn = null) => {
    const m = models[des];
    const pads = filterFn ? m.zeroPads.filter(filterFn) : m.zeroPads;
    const opt = PcbCompiler.selectOptimalRotation(pads, peerMap, [0, 90, 180, 270], { x, y }, layer);
    setPos(des, x, y, opt.rotation, layer, isFixed);
  };

  // =========================================================================
  // 1. 4 Corner Mounting Holes & 34 Perimeter Through-Hole Test Points (TH)
  // =========================================================================
  setPos('H1', 185, 185, 0, 1, true);
  setPos('H2', 3215, 185, 0, 1, true);
  setPos('H3', 185, 2255, 0, 1, true);
  setPos('H4', 3215, 2255, 0, 1, true);

  // East Perimeter Column (10 TPs at X = 3215, Y = 420..1860, pitch 160 mil)
  const tpEast = [
    'TP_V5', 'TP_V33', 'TP_PMIC_IN_V5', 'TP_PMIC_IN_V33',
    'TP_LOGIC', 'TP_CPU', 'TP_DDR', 'TP_3V3_BUCK', 'TP_5V_BUCK',
    'TP_LDO1'
  ];
  tpEast.forEach((tp, i) => setPos(tp, 3215, 420 + i * 160, 0, 1, true));

  // North-East Perimeter Row (5 TPs at Y = 2255, X = 2280..2940, pitch 165 mil)
  const tpNorthEast = ['TP_LDO3', 'TP_LDO4', 'TP_EMMC_3V3', 'TP_EMMC_1V8', 'TP_VEPU'];
  tpNorthEast.forEach((tp, i) => setPos(tp, 2280 + i * 165, 2255, 0, 1, true));

  // North-West Perimeter Row (6 TPs at Y = 2255, X = 400..1150, pitch 150 mil -> 74 mil clear of J1!)
  const tpNorthWest = ['TP_LOGIC_LOCAL', 'TP_CPU_LOCAL', 'TP_NPU_LOCAL', 'TP_VEPU_LOCAL', 'TP_VCC18_LOCAL', 'TP_NPU'];
  tpNorthWest.forEach((tp, i) => setPos(tp, 400 + i * 150, 2255, 0, 1, true));

  // West Perimeter Column (4 TPs at X = 205, Y = 430..925, pitch 165 mil)
  const tpWest = ['TP_DDR_PWR', 'TP_DDR_1V8', 'TP1', 'TP2'];
  tpWest.forEach((tp, i) => setPos(tp, 205, 430 + i * 165, 0, 1, true));

  // South-West Perimeter Strip (5 TPs at Y = 430, X = 430..1070, pitch 160 mil)
  const tpSouthWest = ['TP3', 'TP4', 'TP5', 'TP6', 'TP7'];
  tpSouthWest.forEach((tp, i) => setPos(tp, 430 + i * 160, 430, 0, 1, true));

  // South-East Perimeter Strip (4 TPs at Y = 195, X = 2475..2970, pitch 165 mil)
  const tpSouthEast = ['TP_LDO2', 'TP8', 'TP9', 'TP10'];
  tpSouthEast.forEach((tp, i) => setPos(tp, 2475 + i * 165, 195, 0, 1, true));

  // =========================================================================
  // 2. TOP LAYER (L1): Core SoC + Face-to-Face LPDDR4 + 24MHz + 5V Pre-Reg + Flush IO
  // =========================================================================
  setPos('U1', 1700, 1540, 0, 1, true);
  setPos('U19', 1600, 945, 0, 1, true); // 65 mil (1.65 mm) face-to-face South of U1 DDR PHY!
  const u1Peers = getPadCoordsByNet(['U1', 'U19']);

  // 24MHz Main Crystal right outside U1 East XIN/XOUT balls on Top Layer 1
  setPosOpt('Y1', 2165, 1480, u1Peers, 1, true);
  setPos('R4', 2165, 1300, 0, 1);
  setPos('C12', 2345, 1530, 90, 1);
  setPos('C13', 2345, 1345, 90, 1);

  // Flush Perimeter Connectors & Buttons on Top Layer 1
  setPos('J1', 1420, 2255, 180, 1, true);
  setPos('J2', 1960, 2255, 180, 1, true);

  setPos('KEY1', 640, 195, 0, 1, true);
  setPos('KEY2', 1060, 195, 0, 1, true);
  setPos('USB1', 1700, 225, 0, 1, true); // Flush with South board edge (minY = 20 mil, 0 overhang!)
  setPos('KEY3', 2260, 195, 0, 1, true);

  // Flush West 24V Terminal + Protection + MP9943 5V Pre-Reg Power Stage + Status LEDs on Top Layer 1
  setPos('K1', 270, 1780, 0, 1, true); // minX = 21 mil (> 12 mil board-edge DRC, flush West edge!)
  setPos('K2', 270, 1300, 0, 1, true);
  setPos('F1', 610, 1825, 0, 1);
  setPos('D_TVS', 610, 2020, 0, 1);
  setPos('U11', 880, 1805, 270, 1, true);
  const u11Peers = getPadCoordsByNet(['U11', 'F1']);
  for (const [d, cx, cy] of [['C1', 555, 1550], ['C2', 695, 1550]]) {
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, u11Peers, [90, 270], { x: cx, y: cy }, 1);
    setPos(d, cx, cy, opt.rotation, 1);
  }
  setPosOpt('L1', 1130, 1835, u11Peers, 1);
  setPos('R_ISO1', 1140, 2015, 0, 1);
  const v5OutPeers = getPadCoordsByNet(['R_ISO1']);
  for (const [d, cx, cy] of [['C5', 1005, 1560], ['C6', 1150, 1560]]) {
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, v5OutPeers, [90, 270], { x: cx, y: cy }, 1);
    setPos(d, cx, cy, opt.rotation, 1);
  }

  setPos('LED1', 440, 880, 0, 1);
  setPos('LED2', 440, 720, 0, 1);

  // =========================================================================
  // 3. BOTTOM LAYER (L2): Vertical Under-BGA Decoupling (U1 & U19)
  //    Generous >= 24 mil inter-cap gaps -> 0 Device-to-Device DRC errors!
  // =========================================================================
  const underU1Caps = [
    ['C_LOG_A', 1510, 1785],
    ['C_LOG_B', 1700, 1785],
    ['C_CPU_A', 1890, 1785],
    ['C_NPU_A', 1510, 1675],
    ['C_VEPU_A', 1700, 1675],
    ['C_CPU_B', 1890, 1675],
    ['C_NPU_B', 1510, 1565],
    ['C_VEPU_B', 1700, 1565],
    ['C_V18_A', 1890, 1565],
    ['C_V18_B', 1890, 1455]
  ];
  for (const [d, cx, cy] of underU1Caps) {
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, u1Peers, [0, 180], { x: cx, y: cy }, 2);
    setPos(d, cx, cy, opt.rotation, 2, true);
  }

  // 9 LPDDR4 Decoupling & ZQ Parts DIRECTLY UNDERNEATH U19 (1600, 945) inside ball-free center channel + South edge
  for (const [d, cx, cy] of [
    ['C_DDR_A', 1355, 945],
    ['C_DDR_B', 1545, 945],
    ['C_DDR_C', 1735, 945]
  ]) {
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, u1Peers, [0, 180], { x: cx, y: cy }, 2);
    setPos(d, cx, cy, opt.rotation, 2, true);
  }
  {
    const optVref = PcbCompiler.selectOptimalRotation(models['C_VREF'].zeroPads, u1Peers, [90, 270], { x: 1890, y: 945 }, 2);
    setPos('C_VREF', 1890, 945, optVref.rotation, 2, true);
  }

  for (const [d, cx, cy] of [
    ['R_RZQ', 1345, 695],
    ['R_ZQ0', 1460, 695],
    ['R_ZQ1', 1575, 695],
    ['C_DDR18_A', 1695, 695],
    ['C_DDR18_B', 1825, 695]
  ]) {
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, u1Peers, [90, 270], { x: cx, y: cy }, 2);
    setPos(d, cx, cy, opt.rotation, 2);
  }

  // =========================================================================
  // 4. BOTTOM LAYER (L2): U20 (eMMC BGA-153, true 540x485 mil body -> [2065..2605, 645..1130])
  //    ALL 9 passives strictly outside U20's true package outline (>= 40 mil clear!)
  // =========================================================================
  setPosOpt('U20', 2340, 880, u1Peers, 2, true, p => p.net.startsWith('EMMC_'));
  const u20Peers = getPadCoordsByNet(['U20', 'U1']);
  for (const [d, cx, cy, r] of [
    ['R_EMMC_CLK', 1985, 1085, 90],
    ['R_CMD_PU', 1985, 945, 90],
    ['R_VOL_SEL', 1985, 805, 90],
    ['R_DS_PD', 2690, 965, 90],
    ['C_VDDI', 2690, 815, 90],
    ['C_EMMC1', 2105, 535, 90],
    ['C_EMMC2', 2225, 535, 90],
    ['C_EMMC3', 2345, 535, 90],
    ['C_EMMC4', 2465, 535, 90]
  ]) {
    const cands = r === 90 ? [90, 270] : [0, 180];
    const opt = PcbCompiler.selectOptimalRotation(models[d].zeroPads, u20Peers, cands, { x: cx, y: cy }, 2);
    setPos(d, cx, cy, opt.rotation, 2);
  }

  // =========================================================================
  // 5. BOTTOM LAYER (L2): U12 (SY8113 NPU Buck) + U11/IO/USB/KEY Passives
  // =========================================================================
  setPos('U12', 935, 1280, 0, 2, true);
  const u12Peers = getPadCoordsByNet(['U12', 'U1', 'U11', 'USB1', 'J2', 'KEY1', 'KEY2', 'KEY3', 'LED1', 'LED2']);
  setPosOpt('L2', 1155, 1300, u12Peers, 2);
  for (const [d, cx, cy, r] of [
    ['C7', 755, 1375, 90],
    ['C8', 755, 1185, 90],
    ['R6', 755, 1055, 0],
    ['C11', 935, 1110, 0],
    ['R_ISO2', 1245, 1490, 90],
    ['C9', 1115, 1500, 90],
    ['C10', 1245, 1665, 90],
    ['R7', 935, 1445, 0],
    ['R8', 935, 1545, 0],
    // U11 MP9943 bias/feedback passives directly beneath U11 on Bottom L2
    ['C3', 880, 1985, 0],
    ['C4', 1035, 1805, 0],
    ['R1', 795, 1665, 0],
    ['R3', 955, 1665, 0],
    ['R5', 1115, 1665, 0],
    // LED / KEY / USB / I2C1 passives on Bottom L2 (strictly clear of TH rings & connectors!)
    ['R_LED1', 610, 880, 0],
    ['R_LED2', 610, 720, 0],
    ['C_PWRON', 640, 305, 0],
    ['R_RECOV_PU', 920, 305, 0],
    ['R_RECOV_SER', 1075, 305, 0],
    ['C_RECOV', 1230, 305, 0],
    ['R_MASK_SER', 2260, 325, 0],
    ['F2', 885, 720, 0],
    ['D1', 885, 895, 0],
    ['R_CC1', 1540, 495, 0],
    ['R_CC2', 1730, 495, 0],
    ['R_VBUS_TOP', 1350, 495, 0],
    ['R_VBUS_BOT', 1900, 495, 0],
    ['C_VBUS_FLT', 1190, 565, 90],
    ['R_RBIAS', 1965, 650, 90],
    ['R_I2C1_SDA', 1845, 2015, 0],
    ['R_I2C1_SCL', 2015, 2015, 0]
  ]) {
    setPos(d, cx, cy, r, 2);
  }

  // =========================================================================
  // 6. BOTTOM LAYER (L2): U14 (RK809-2 PMIC @ 2650, 1620, rot=90) + Radial L4..L8 + X1 + Passives
  //    Generous spacing (>= 14 mil gap) -> 0 Device-to-Device DRC errors!
  // =========================================================================
  setPos('U14', 2650, 1620, 90, 2, true);
  const u14Peers = getPadCoordsByNet(['U14', 'U1', 'U19', 'U20']);

  // 32.768kHz RTC Crystal right above U14 North RTC_XIN/XOUT pins on Layer 2
  setPosOpt('X1', 2755, 1925, u14Peers, 2);
  setPos('C_RTC1', 2625, 1930, 90, 2);
  setPos('C_RTC2', 2885, 1930, 90, 2);

  // Radial Buck Inductors (>= 55 mil clear of U14 QFN pads for clean PMIC_SW1..5 DIRECT pours!)
  setPosOpt('L6', 2360, 1605, u14Peers, 2); // West SW3 -> VCC_DDR
  setPosOpt('L4', 2555, 1345, u14Peers, 2); // South-West SW1 -> VDD_LOGIC
  setPosOpt('L5', 2715, 1345, u14Peers, 2); // South-East SW2 -> VDD_CPU
  setPosOpt('L8', 2930, 1720, u14Peers, 2); // East-North SW5 -> VCC3V3_SYS
  setPosOpt('L7', 2930, 1525, u14Peers, 2); // East-South SW4 -> VCC_3V3

  const pmicBuckAndLdoItems = [
    // SW3 (West -> VCC_DDR)
    ['R_ISO5', 2180, 1605, 0],
    ['C_DDR1', 2180, 1755, 90],
    ['C_DDR2', 2315, 1755, 90],
    ['C_IN_V5D', 2445, 1775, 90],
    ['R_FB3_T', 2335, 1465, 0],
    ['R_FB3_B', 2180, 1465, 0],
    // SW1 & SW2 (South -> VDD_LOGIC & VDD_CPU, strictly North of U20 maxY=1130!)
    ['R_ISO3', 2545, 1215, 0],
    ['C_LOG1', 2215, 1345, 0],
    ['C_LOG2', 2215, 1235, 0],
    ['R_ISO4', 2725, 1215, 0],
    ['C_CPU1', 2910, 1345, 0],
    ['C_CPU2', 2910, 1235, 0],
    ['C_IN_V5C', 2910, 1425, 0],
    // SW5 & SW4 (East -> VCC3V3_SYS & VCC_3V3, strictly clear of East TH TPs at X=3215!)
    ['R_ISO7', 3035, 1845, 90],
    ['C_5V1', 3015, 2005, 90],
    ['C_5V2', 2885, 2075, 90],
    ['C_IN_V5A', 2495, 1935, 90],
    ['R_ISO6', 3035, 1395, 90],
    ['C_3V3_1', 3045, 1555, 90],
    ['C_3V3_2', 3045, 1705, 90],
    ['C_IN_V5B', 3035, 1245, 90],
    // PMIC Bias & Control Array (North of U14, Y = 1930..2105)
    ['C_VREF_PMIC', 2170, 1935, 90],
    ['C_RTC_PMIC', 2280, 1935, 90],
    ['C_1P8A_PMIC', 2390, 1935, 90],
    ['C_1P8D_PMIC', 2170, 2085, 90],
    ['C_CPVDD_PMIC', 2280, 2085, 90],
    ['C_RST_PMIC', 2390, 2085, 90],
    ['R_I2C0_SCL', 2520, 2055, 0],
    ['R_I2C0_SDA', 2675, 2055, 0],
    ['R_CLK32K', 2520, 2135, 0],
    ['R_PMIC_RST', 2675, 2135, 0],
    ['R_PMIC_INT', 2820, 2135, 0],
    ['R_VDC_TOP', 1580, 1975, 0],
    ['R_VDC_BOT', 1730, 1975, 0],
    ['C_VDC', 1580, 2065, 0],
    ['C_IN_V33A', 1730, 2065, 0],
    ['C_IN_V33B', 1410, 1975, 0],
    ['C_IN_V33C', 1410, 2065, 0],
    ['C_IN_V33D', 1245, 2015, 0],
    // LDO Array South-East (X = 2815..3025, Y = 480..1080 — 100% clear of U20 East edge 2605 & East TPs 3215!)
    ['R_ISO8', 2835, 1085, 0],
    ['R_ISO9', 3005, 1085, 0],
    ['R_ISO10', 2835, 985, 0],
    ['R_ISO11', 3005, 985, 0],
    ['C_LDO1', 2835, 885, 0],
    ['C_LDO2', 3005, 885, 0],
    ['C_LDO3', 2835, 785, 0],
    ['C_LDO4', 3005, 785, 0],
    ['C_LDO8', 2835, 675, 0],
    ['C_LDO9', 3005, 675, 0]
  ];
  for (const [d, cx, cy, r] of pmicBuckAndLdoItems) {
    setPos(d, cx, cy, r, 2);
  }

  const list = Object.values(placed);
  const missing = Object.keys(models).filter(d => !placed[d]);
  if (missing.length > 0) {
    throw new Error(`Unplaced components detected (${missing.length}): ${missing.join(', ')}`);
  }

  // Enforce STRICT double-sided courtyard + TH collision solver (14 mil = 0.356 mm >> 0.20 mm device2device DRC!)
  const resolved = PcbCompiler.resolveDoubleSidedCourtyards(
    list,
    fixedIds,
    { minX: 0, minY: 0, maxX: BOARD_WIDTH, maxY: BOARD_HEIGHT, margin: 36 },
    14,
    900
  );
  if (resolved.collisions.length > 0) {
    throw new Error('Double-sided courtyard collision check failed:\n' + JSON.stringify(resolved.collisions.slice(0, 12), null, 2));
  }

  return resolved;
}

export async function generatePcb(options = {}) {
  const skipRouting = Boolean(options.skipRouting);
  const routeOnly = Boolean(options.routeOnly);
  const finishOnly = Boolean(options.finishOnly);
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log(`Connected to EasyEDA session: ${session.sessionId} (${session.title})`);

  const act = await activateBoardPcb(bridge, session.sessionId);
  console.log(`Activated Board1 PCB: uuid=${act.pcb.uuid}, name=${act.pcb.name}, schUuid=${act.schUuid}`);

  if (finishOnly) {
    console.log('\n[Phase 1 -finish-only] Jumping directly to Phase 4.3b targeted rip-up-and-reroute & final strict DRC...');
  } else if (routeOnly) {
    console.log('\n[Phase 1 -route-only] Cleaning traces/vias/pours & enforcing STRICT AcroPi A 6L DRC rules...');
    const roRes = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      ${ACROPI_A_STRICT_DRC_SRC}
      const timer = setInterval(clickVisibleConfirmModals, 300);
      try {
        clickVisibleConfirmModals();
        for (const apiName of ['pcb_PrimitivePour', 'pcb_PrimitivePoured', 'pcb_PrimitiveVia', 'pcb_PrimitiveLine', 'pcb_PrimitiveArc', 'pcb_PrimitiveString']) {
          const api = eda[apiName];
          if (!api || typeof api.getAllPrimitiveId !== 'function') continue;
          const rawIds = (await api.getAllPrimitiveId().catch(() => [])) || [];
          const ids = rawIds.filter(id => !(/^[0-9a-f]{16}e\\d+$/i.test(String(id))));
          if (ids.length > 0 && typeof api.delete === 'function') {
            await api.delete(ids).catch(async () => {
              for (const id of ids) await api.delete(id).catch(() => {});
            });
          }
        }
        await eda.pcb_Document.importChanges(${JSON.stringify(act.schUuid)}, true).catch(() => false);
        await new Promise(r => setTimeout(r, 600));
        clickVisibleConfirmModals();
        const layersOk = await eda.pcb_Layer.setTheNumberOfCopperLayers(6);
        const ruleRes = await applyAcroPiAStrict6LayerDrcRules();
        for (const dp of ${JSON.stringify(DIFF_PAIRS_6)}) {
          await eda.pcb_Drc.createDifferentialPair(dp.name, dp.p, dp.n).catch(() => false);
        }
        for (const eg of ${JSON.stringify(EQUAL_LENGTH_GROUPS_6)}) {
          await eda.pcb_Drc.createEqualLengthNetGroup(eg.name, eg.nets).catch(() => false);
        }
        await eda.pcb_PrimitiveString.create(3, 1455, 1985, 'RV1126 MIN-SYS V4.0 (ACROPI-A 6L)', 'default', 26, 4.2, 3, 0, false, 0, false, false).catch(() => null);
        await eda.pcb_PrimitiveString.create(4, 2110, 2195, 'BOT: RK809 + SY8113 + EMMC + BGA-CAP', 'default', 24, 4.0, 3, 0, true, 0, false, false).catch(() => null);
        return { ok: ruleRes.ok, layersOk, ruleRes };
      } finally {
        clearInterval(timer);
      }
    `, {}, 180000);
    if (!roRes.ok || !roRes.value?.ok) {
      throw new Error('Route-only init failed: ' + JSON.stringify(roRes.value || roRes.error || roRes));
    }
  } else {
    // Phase 1: Clean-slate sync schematic -> PCB, wipe all old traces/vias/pours/outlines,
    // restore STRICT AcroPi A 6L DRC rules (verified ACTIVE!), create 3400x2440 outline, and probe TRUE unclamped footprints!
    console.log('\n[Phase 1] Clean-slate sync, STRICT AcroPi-A 6L DRC rules (status=1, 0.107/0.127/0.200/0.300mm), 6 diff-pairs & 6 equal-length groups...');
    const p1Res = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      ${ACROPI_A_STRICT_DRC_SRC}
      const timer = setInterval(clickVisibleConfirmModals, 300);
      try {
        clickVisibleConfirmModals();
        const imported = await eda.pcb_Document.importChanges(${JSON.stringify(act.schUuid)}, true);
        await new Promise(r => setTimeout(r, 900));
        clickVisibleConfirmModals();
        if (imported !== true) {
          return { ok: false, stage: 'importChanges', imported };
        }

        for (const apiName of [
          'pcb_PrimitivePour',
          'pcb_PrimitivePoured',
          'pcb_PrimitiveVia',
          'pcb_PrimitiveLine',
          'pcb_PrimitiveArc',
          'pcb_PrimitivePolyline',
          'pcb_PrimitiveString',
          'pcb_PrimitiveFill',
          'pcb_PrimitiveRegion'
        ]) {
          const api = eda[apiName];
          if (!api || typeof api.getAllPrimitiveId !== 'function') continue;
          const rawIds = (await api.getAllPrimitiveId().catch(() => [])) || [];
          const ids = rawIds.filter(id => !(/^[0-9a-f]{16}e\\d+$/i.test(String(id))));
          if (ids.length > 0 && typeof api.delete === 'function') {
            await api.delete(ids).catch(async () => {
              for (const id of ids) await api.delete(id).catch(() => {});
            });
          }
        }

        const layersOk = await eda.pcb_Layer.setTheNumberOfCopperLayers(6);

        const outlineSrc = ['R', 0, ${BOARD_HEIGHT}, ${BOARD_WIDTH}, ${BOARD_HEIGHT}, 0, ${BOARD_RADIUS}];
        const outlinePoly = eda.pcb_MathPolygon.createPolygon(outlineSrc);
        const outlinePrim = await eda.pcb_PrimitivePolyline.create('', 11, outlinePoly, 10, false);
        const outlineId = outlinePrim?.getState_PrimitiveId?.() || outlinePrim?.primitiveId;
        const outlineBBox = outlineId ? await eda.pcb_Primitive.getPrimitivesBBox([outlineId]) : null;
        if (!outlineBBox || Math.abs(outlineBBox.minY) > 10 || Math.abs(outlineBBox.maxY - ${BOARD_HEIGHT}) > 10) {
          return { ok: false, stage: 'boardOutline', outlineBBox };
        }

        // First hide all detached component attributes so getPrimitivesBBox returns 100% TRUE package body bbox!
        const allAttrs = (await eda.pcb_PrimitiveAttribute.getAll().catch(() => [])) || [];
        for (const a of allAttrs) {
          await eda.pcb_PrimitiveAttribute.modify(a.getState_PrimitiveId(), {
            valueVisible: false,
            designatorVisible: false
          }).catch(() => {});
        }

        const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
        const compData = [];
        const allNets = new Set();
        for (const c of comps) {
          const id = c.getState_PrimitiveId();
          const des = c.getState_Designator();
          const name = c.getState_Name();
          const layer = c.getState_Layer() || 1;
          const x = c.getState_X();
          const y = c.getState_Y();
          const rot = c.getState_Rotation() || 0;
          const realBBox = await eda.pcb_Primitive.getPrimitivesBBox([id]).catch(() => null);
          const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)) || [];
          let hasTH = false;
          const padList = pads.map(p => {
            const net = p.getState_Net?.() || '';
            if (net) allNets.add(net);
            const pLay = p.getState_Layer?.() ?? 1;
            const holeArr = p.getState_Hole?.();
            if (pLay === 12 || (Array.isArray(holeArr) && Number(holeArr[1] || 0) > 0)) hasTH = true;
            return {
              padNum: p.getState_PadNumber?.(),
              x: p.getState_X?.(),
              y: p.getState_Y?.(),
              net,
              pad: p.getState_Pad?.(),
              rot: p.getState_Rotation?.() || 0
            };
          });
          compData.push({ id, des, name, layer, hasTH, x, y, rot, realBBox, padList });
        }

        const allNetArr = [...allNets];
        // Omit custom RGB color (passing alpha: 1 gets divided by 255 in EasyEDA Pro -> 0.39% invisible opacity!);
        // leaving color unset preserves crisp native per-layer colors across all 6 copper layers!
        await eda.pcb_Drc.createNetClass('PWR_RAILS', allNetArr.filter(n => /^(VIN|GND|VCC|VDD|USB_VBUS|PMIC_SW|SW_BST|LX_BS)/.test(n))).catch(() => false);
        await eda.pcb_Drc.createNetClass('DDR_LPDDR4', allNetArr.filter(n => n.startsWith('DDR_'))).catch(() => false);
        await eda.pcb_Drc.createNetClass('EMMC_HS200', allNetArr.filter(n => n.startsWith('EMMC_'))).catch(() => false);

        for (const dp of ${JSON.stringify(DIFF_PAIRS_6)}) {
          if (allNets.has(dp.p) && allNets.has(dp.n)) {
            await eda.pcb_Drc.createDifferentialPair(dp.name, dp.p, dp.n).catch(() => false);
          }
        }
        for (const eg of ${JSON.stringify(EQUAL_LENGTH_GROUPS_6)}) {
          const validNets = eg.nets.filter(n => allNets.has(n));
          if (validNets.length >= 2) {
            await eda.pcb_Drc.createEqualLengthNetGroup(eg.name, validNets).catch(() => false);
          }
        }

        const ruleRes = await applyAcroPiAStrict6LayerDrcRules(allNetArr);
        if (!ruleRes.ok) {
          return { ok: false, stage: 'applyAcroPiAStrict6LayerDrcRules', ruleRes };
        }

        return {
          ok: true,
          imported,
          layersOk,
          ruleRes,
          outlineBBox,
          compCount: comps.length,
          compData,
          allNets: allNetArr
        };
      } finally {
        clearInterval(timer);
      }
    `, {}, 180000);

    if (!p1Res.ok || !p1Res.value?.ok) {
      throw new Error('Phase 1 failed: ' + JSON.stringify(p1Res.value || p1Res.error || p1Res));
    }
    const p1 = p1Res.value;
    console.log(`Phase 1 OK: comps=${p1.compCount}, ruleRes=${JSON.stringify(p1.ruleRes)}, outlineBBox=${JSON.stringify(p1.outlineBBox)}`);
    if (p1.compCount !== EXPECTED_COMP_COUNT) {
      throw new Error(`Expected ${EXPECTED_COMP_COUNT} components, got ${p1.compCount}`);
    }

    // Phase 2: V4 Clean-Slate 3D Double-Sided Placement + Immediate Device-to-Device & Board-Edge Native DRC Gate!
    const { placements, iterations } = computeFloorplanPlacements(p1.compData);
    const topCount = placements.filter(p => p.layer === 1).length;
    const botCount = placements.filter(p => p.layer === 2).length;
    console.log(`\n[Phase 2] Placing ${placements.length} components across BOTH sides (Top=${topCount}, Bottom=${botCount}, solver=${iterations} iters, minGap=14mil)...`);

    const p2Res = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      const timer = setInterval(clickVisibleConfirmModals, 300);
      try {
        const items = ${JSON.stringify(placements.map(p => ({ des: p.id, primId: p.primId, layer: p.layer, x: p.x, y: p.y, rotation: p.rotation, bboxRel: p.bboxRel })))};
        for (const it of items) {
          await eda.pcb_PrimitiveComponent.modify(it.primId, {
            layer: it.layer,
            x: it.x,
            y: it.y,
            rotation: it.rotation
          });
        }

        // AcroPi High-Density Silkscreen Discipline:
        // Keep clean, readable Top (3) & Mirrored Bottom (4) silkscreen on Core ICs, Crystals, Inductors, Fuses, Connectors, Keys, LEDs, and Test Points!
        const itemMap = {};
        for (const it of items) itemMap[it.primId] = it;

        const showSilkRegex = /^(U\\d+|Y\\d+|X\\d+|L\\d+|F1|K\\d+|USB\\d+|J\\d+|KEY\\d+|LED\\d+|TP)/;
        const allAttrs = (await eda.pcb_PrimitiveAttribute.getAll()) || [];
        let styledTop = 0, styledBot = 0, hiddenPassive = 0;

        for (const a of allAttrs) {
          const aid = a.getState_PrimitiveId();
          const pName = String(a.getState_PropertyName?.() || a.getState_Key?.() || '');
          const parentId = a.getState_PrimitiveParentId?.() || a.getState_ParentPrimitiveId?.() || String(aid).replace(/e\\d+$/i, '');
          const item = itemMap[parentId];
          if (!item) continue;

          const txt = String(a.getState_Text?.() || a.getState_Value?.() || '');
          const isDesAttr = txt === item.des || pName.toLowerCase().includes('designator');

          if (isDesAttr && showSilkRegex.test(item.des)) {
            const isBot = item.layer === 2;
            const silkLayer = isBot ? 4 : 3;
            let fontSize = 22;
            let lineWidth = 3.8;
            let labelX = item.x - 18;
            let labelY = item.y + (item.bboxRel?.maxDy || 34) + 12;

            if (item.des === 'USB1') {
              labelX = item.x - 255;
              labelY = item.y + 15;
            } else if (item.des.startsWith('TP')) {
              fontSize = 15;
              lineWidth = 2.8;
              if (item.x > 3050) { labelX = item.x - 135; labelY = item.y - 6; }
              else if (item.x < 320) { labelX = item.x + 68; labelY = item.y - 6; }
              else if (item.y > 2100) { labelX = item.x - 28; labelY = item.y - 84; }
              else { labelX = item.x - 26; labelY = item.y + 66; }
            } else if (item.y > ${BOARD_HEIGHT - 240}) {
              labelY = item.y - Math.abs(item.bboxRel?.minDy || 75) - 28;
            } else if (item.y < 280) {
              labelY = item.y + Math.abs(item.bboxRel?.maxDy || 40) + 14;
            }

            const safeX = Math.max(48, Math.min(${BOARD_WIDTH - 110}, labelX));
            const safeY = Math.max(48, Math.min(${BOARD_HEIGHT - 55}, labelY));
            await eda.pcb_PrimitiveAttribute.modify(aid, {
              layer: silkLayer,
              mirror: isBot,
              x: safeX,
              y: safeY,
              fontSize,
              lineWidth,
              rotation: 0,
              designatorVisible: true,
              valueVisible: true
            }).catch(() => {});
            if (isBot) styledBot++; else styledTop++;
          } else {
            await eda.pcb_PrimitiveAttribute.modify(aid, {
              valueVisible: false,
              designatorVisible: false
            }).catch(() => {});
            if (isDesAttr) hiddenPassive++;
          }
        }

        await eda.pcb_PrimitiveString.create(3, 1455, 1985, 'RV1126 MIN-SYS V4.0 (ACROPI-A 6L)', 'default', 26, 4.2, 3, 0, false, 0, false, false).catch(() => null);
        await eda.pcb_PrimitiveString.create(4, 2110, 2195, 'BOT: RK809 + SY8113 + EMMC + BGA-CAP', 'default', 24, 4.0, 3, 0, true, 0, false, false).catch(() => null);

        // Create industry-standard BGA Room Region Rule strictly enclosing ONLY U20 (0.50mm BGA-153) on Layer 2!
        // Everywhere else on the board remains 100% locked to AcroPi A 0.107mm copperThickness1oz.
        let u20RoomOk = false;
        const u20Pl = items.find(it => it.des === 'U20');
        if (u20Pl) {
          const rx = Math.round(u20Pl.x - 280);
          const ry = Math.round(u20Pl.y + 255);
          const poly = eda.pcb_MathPolygon.createPolygon(['R', rx, ry, 550, 495, 0, 0]);
          const reg = await eda.pcb_PrimitiveRegion.create(2, poly, [9], 'U20_BGA_ROOM', 10, false).catch(() => null);
          if (reg?.getState_PrimitiveId) {
            const rr = await eda.pcb_Drc.getRegionRules().catch(() => []);
            for (const entry of (Array.isArray(rr) ? rr : [])) {
              if (entry.name === reg.getState_PrimitiveId()) entry['Safe Spacing'] = 'EMMC_050_BGA';
            }
            u20RoomOk = await eda.pcb_Drc.overwriteRegionRules(rr).catch(() => false);
          }
        }

        const saved = await eda.pcb_Document.save();
        clickVisibleConfirmModals();

        // HARD PLACEMENT DRC GATE: Catch ANY Device-to-Device (0.20mm), TH-to-SMD (0.25mm), or Board-Edge (0.30mm) violation IMMEDIATELY before routing!
        const placeDrc = await eda.pcb_Drc.check(true, false, true);
        const nonConnPlace = Array.isArray(placeDrc) ? placeDrc.filter(c => c && c.name !== 'Connection Error') : [];
        return {
          ok: true,
          placed: items.length,
          styledTop,
          styledBot,
          hiddenPassive,
          saved,
          placeDrcCount: nonConnPlace.length,
          placeDrcSample: nonConnPlace.map(c => ({ name: c.name, count: c.count, subs: (c.list || []).map(s => ({ name: s.name, count: s.count, first: s.list?.[0]?.explanation?.errData })) }))
        };
      } finally {
        clearInterval(timer);
      }
    `, {}, 180000);

    if (!p2Res.ok || !p2Res.value?.ok) {
      throw new Error('Phase 2 placement failed: ' + JSON.stringify(p2Res.value || p2Res.error || p2Res));
    }
    console.log('Phase 2 Double-Sided Placement OK:', {
      placed: p2Res.value.placed,
      styledTop: p2Res.value.styledTop,
      styledBot: p2Res.value.styledBot,
      saved: p2Res.value.saved,
      placeDrcCount: p2Res.value.placeDrcCount
    });
    if (p2Res.value.placeDrcCount > 0) {
      console.error('Phase 2 Placement DRC Violations:', JSON.stringify(p2Res.value.placeDrcSample, null, 2));
      throw new Error(`Aborting before routing: Phase 2 placement triggered ${p2Res.value.placeDrcCount} non-connection DRC category(ies)!`);
    }
  }

  if (skipRouting) {
    console.log('Skipping routing (--no-route).');
    return;
  }

  // Phase 2.5: Double-Sided AcroPi-A Compliant 45°/90° Pre-Escape
  //   - ALL micro-vias are JLCPCB-legal 0.15 / 0.302 mm (5.91 / 11.9 mil, annular ring = 0.076 mm >= 0.075 mm!)
  //   - ALL via-to-via spacing >= 18.5 mil (hole-to-hole >= 0.320 mm > 0.300 mm AcroPi A rule!)
  //   - STRICT zero via-in-pad & zero < 80° acute angles!
  if (!finishOnly) {
  console.log('\n[Phase 2.5] Running AcroPi-A compliant BGA/QFN pre-escape (0.15/0.302mm vias, >=0.30mm hole-to-hole, 0 acute)...');
  const p25Res = await bridge.invoke(session.sessionId, `
    ${MODAL_DISMISSER_SRC}
    const timer = setInterval(clickVisibleConfirmModals, 300);
    try {
      const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const compByDes = {};
      const allBoardPads = [];

      for (const c of comps) {
        const des = c.getState_Designator() || '';
        const cid = c.getState_PrimitiveId();
        const cLayer = c.getState_Layer() || 1;
        const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(cid)) || [];
        const padList = pads.map(p => {
          const shape = p.getState_Pad?.() || ['RECT', 14, 14];
          const pLay = p.getState_Layer?.() ?? cLayer;
          const holeArr = p.getState_Hole?.();
          const isTH = pLay === 12 || (Array.isArray(holeArr) && Number(holeArr[1] || 0) > 0);
          const rot = (((p.getState_Rotation?.() || 0) % 180) + 180) % 180;
          const pw = Number(shape[1] || 14);
          const ph = Number(shape[2] || pw);
          const shapeName = String(shape[0] || '').toUpperCase();
          const isRound = isTH || shapeName === 'ELLIPSE' || shapeName === 'CIRCLE';
          const hw = isRound ? Math.max(pw, ph) / 2 : (Math.abs(rot - 90) < 15 ? ph / 2 : pw / 2);
          const hh = isRound ? Math.max(pw, ph) / 2 : (Math.abs(rot - 90) < 15 ? pw / 2 : ph / 2);
          const obj = {
            des,
            num: String(p.getState_PadNumber?.() || ''),
            net: (p.getState_Net?.() || '').trim(),
            layer: pLay,
            isTH,
            isRound,
            x: p.getState_X(),
            y: p.getState_Y(),
            hw,
            hh,
            r: Math.max(hw, hh),
            pad: shape
          };
          allBoardPads.push(obj);
          return obj;
        });
        const padMap = Object.fromEntries(padList.map(p => [p.num, p]));
        compByDes[des] = { layer: cLayer, cx: c.getState_X(), cy: c.getState_Y(), pads: padList, padMap };
      }

      const padEdgeDist = (px, py, p) => {
        if (p.isRound) return Math.max(0, Math.hypot(px - p.x, py - p.y) - p.r);
        const dx = Math.max(0, Math.abs(px - p.x) - p.hw);
        const dy = Math.max(0, Math.abs(py - p.y) - p.hh);
        return Math.hypot(dx, dy);
      };
      const ptSegDist = (px, py, ax, ay, bx, by) => {
        const vx = bx - ax, vy = by - ay;
        const l2 = vx * vx + vy * vy;
        if (l2 < 1e-6) return Math.hypot(px - ax, py - ay);
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
        return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
      };

      const placedEscapeVias = [];
      const placedEscapeSegs = [];
      let createdLines = 0;
      let createdVias = 0;
      const r2 = v => Math.round(v * 100) / 100;
      const MICRO_HOLE = 5.91;  // 0.150 mm
      const MICRO_DIA = 11.90;  // 0.302 mm (>= 0.075 mm JLCPCB legal annular ring!)
      const MICRO_R = MICRO_DIA / 2;
      const emmc050NetSet = new Set(${JSON.stringify(EMMC_050_BGA_NETS)});

      const isViaSpotSafeAllLayers = (net, vx, vy, hole = MICRO_HOLE, dia = MICRO_DIA) => {
        const vr = dia / 2;
        if (vx < 44 || vx > ${BOARD_WIDTH - 44} || vy < 44 || vy > ${BOARD_HEIGHT - 44}) return false;
        // STRICT AcroPi A Hole-to-Hole >= 0.300 mm (11.81 mil): center-to-center >= hole + 12.40 mil = 18.31 mil!
        for (const v of placedEscapeVias) {
          const minCC = Math.max((v.hole + hole) / 2 + 12.40, (v.dia + dia) / 2 + (v.net === net ? 2.5 : 5.35));
          if (Math.hypot(v.x - vx, v.y - vy) < minCC) return false;
        }
        // Check EVERY pad on BOTH Layer 1 & Layer 2 (strictly prevents Via-in-Pad, Hole-Falls-on-Pad, & Via-to-SMD < 0.127mm!)
        for (const p of allBoardPads) {
          const reqClr = (p.net && p.net === net && !p.isTH)
            ? (vr + 3.0)
            : Math.max(vr + (p.isTH ? 10.8 : 5.45), hole / 2 + 7.45);
          if (padEdgeDist(vx, vy, p) < reqClr) return false;
        }
        for (const s of placedEscapeSegs) {
          if (s.net === net) continue;
          const reqClr = Math.max(vr + s.w / 2 + 4.65, hole / 2 + s.w / 2 + 7.45);
          if (ptSegDist(vx, vy, s.x1, s.y1, s.x2, s.y2) < reqClr) return false;
        }
        return true;
      };

      const isSameEp = (ax, ay, bx, by) =>
        (Math.round(r2(ax) * 2) === Math.round(r2(bx) * 2) && Math.round(r2(ay) * 2) === Math.round(r2(by) * 2)) ||
        Math.hypot(ax - bx, ay - by) < 0.55;

      const segsTouchOrCross = (a, b, tol = 0.55) => {
        if (Math.max(a.x1, a.x2) + tol < Math.min(b.x1, b.x2) || Math.max(b.x1, b.x2) + tol < Math.min(a.x1, a.x2)) return false;
        if (Math.max(a.y1, a.y2) + tol < Math.min(b.y1, b.y2) || Math.max(b.y1, b.y2) + tol < Math.min(a.y1, a.y2)) return false;
        const d1 = ptSegDist(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2);
        const d2 = ptSegDist(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2);
        const d3 = ptSegDist(b.x1, b.y1, a.x1, a.y1, a.x2, a.y2);
        const d4 = ptSegDist(b.x2, b.y2, a.x1, a.y1, a.x2, a.y2);
        if (Math.min(d1, d2, d3, d4) <= tol) return true;
        const ccw = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        const c1 = ccw(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
        const c2 = ccw(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
        const c3 = ccw(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
        const c4 = ccw(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
        return ((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) && ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0));
      };

      const is45StubSafeOnLayer = (net, layer, x1, y1, x2, y2, w, straightFirst = false, extraSameSegs = [], allow050PadClr = false) => {
        const dx = x2 - x1, dy = y2 - y1;
        const adx = Math.abs(dx), ady = Math.abs(dy);
        const sxSign = dx >= 0 ? 1 : -1, sySign = dy >= 0 ? 1 : -1;
        const dMin = Math.min(adx, ady);
        let pts;
        if (adx < 0.02 || ady < 0.02 || Math.abs(adx - ady) < 0.05) {
          pts = [[x1, y1], [x2, y2]];
        } else if (straightFirst) {
          pts = adx >= ady
            ? [[x1, y1], [x2 - sxSign * dMin, y1], [x2, y2]]
            : [[x1, y1], [x1, y2 - sySign * dMin], [x2, y2]];
        } else {
          pts = [[x1, y1], [x1 + sxSign * dMin, y1 + sySign * dMin], [x2, y2]];
        }

        // Strict AcroPi A clearances: 4.55 mil (> 4.21 mil) global; ONLY inside U20_BGA_ROOM Region Rule use 3.165 mil against U20 0.50mm round pads!
        const padClrRound = allow050PadClr ? 3.165 : 4.55;
        const padClrRect = 4.65;
        const viaClr = 4.65;
        const segClr = 4.55;

        const candSegs = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
          const segLen = Math.hypot(bx - ax, by - ay);
          if (segLen < 0.05) continue;
          candSegs.push({ x1: ax, y1: ay, x2: bx, y2: by, len: segLen });
          const samples = Math.max(6, Math.ceil(segLen / 4));
          for (const p of allBoardPads) {
            if (p.net && p.net === net) continue;
            if (!p.isTH && p.layer !== layer) continue;
            if (p.isRound) {
              const pClr = p.isTH ? 7.45 : (p.des === 'U20' ? padClrRound : 4.55);
              if (ptSegDist(p.x, p.y, ax, ay, bx, by) < p.r + w / 2 + pClr) return null;
            } else {
              for (let k = 0; k <= samples; k++) {
                const sx = ax + ((bx - ax) * k) / samples;
                const sy = ay + ((by - ay) * k) / samples;
                if (padEdgeDist(sx, sy, p) < w / 2 + padClrRect) return null;
              }
            }
          }
          for (const v of placedEscapeVias) {
            if (v.net === net) continue;
            const reqClr = Math.max(v.dia / 2 + w / 2 + viaClr, v.hole / 2 + w / 2 + 7.45);
            if (ptSegDist(v.x, v.y, ax, ay, bx, by) < reqClr) return null;
          }
          for (const s of placedEscapeSegs) {
            if (s.net === net || s.layer !== layer) continue;
            for (let k = 0; k <= samples; k++) {
              const sx = ax + ((bx - ax) * k) / samples;
              const sy = ay + ((by - ay) * k) / samples;
              if (ptSegDist(sx, sy, s.x1, s.y1, s.x2, s.y2) < w / 2 + s.w / 2 + segClr) return null;
            }
          }
        }

        const checkAcutePair = (a, b) => {
          if (a.len < 0.05 || b.len < 0.05) return false;
          if (!segsTouchOrCross(a, b, 0.55)) return false;
          const uax = (a.x2 - a.x1) / a.len, uay = (a.y2 - a.y1) / a.len;
          const ubx = (b.x2 - b.x1) / b.len, uby = (b.y2 - b.y1) / b.len;
          const absDot = Math.abs(uax * ubx + uay * uby);
          if (absDot <= 0.16 || absDot >= 0.995) return false;
          const pairs = [
            [a.x1, a.y1, uax, uay, b.x1, b.y1, ubx, uby],
            [a.x1, a.y1, uax, uay, b.x2, b.y2, -ubx, -uby],
            [a.x2, a.y2, -uax, -uay, b.x1, b.y1, ubx, uby],
            [a.x2, a.y2, -uax, -uay, b.x2, b.y2, -ubx, -uby]
          ];
          let bestPair = null, bestD = Infinity;
          for (const pr of pairs) {
            const d = Math.hypot(pr[0] - pr[4], pr[1] - pr[5]);
            if (d < bestD) { bestD = d; bestPair = pr; }
          }
          if (bestPair && isSameEp(bestPair[0], bestPair[1], bestPair[4], bestPair[5])) {
            return (bestPair[2] * bestPair[6] + bestPair[3] * bestPair[7]) > 0.16;
          }
          return true;
        };
        for (let i = 0; i < candSegs.length; i++) {
          for (const s of extraSameSegs) {
            if (checkAcutePair(candSegs[i], s)) return null;
          }
          for (const s of placedEscapeSegs) {
            if (s.net !== net || s.layer !== layer) continue;
            const slen = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
            if (checkAcutePair(candSegs[i], { ...s, len: slen })) return null;
          }
        }
        return pts;
      };

      const findSafe45Stub = (net, layer, x1, y1, x2, y2, w, preferStraight = false, extraSameSegs = [], allow050PadClr = false) => {
        const diff = Math.abs(Math.abs(x2 - x1) - Math.abs(y2 - y1));
        if (diff > 0.05 && diff < 1.8) {
          return is45StubSafeOnLayer(net, layer, x1, y1, x2, y2, w, true, extraSameSegs, allow050PadClr);
        }
        return is45StubSafeOnLayer(net, layer, x1, y1, x2, y2, w, preferStraight, extraSameSegs, allow050PadClr) ||
               is45StubSafeOnLayer(net, layer, x1, y1, x2, y2, w, !preferStraight, extraSameSegs, allow050PadClr);
      };

      const ptsToSegs = pts => {
        const out = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
          const len = Math.hypot(x2 - x1, y2 - y1);
          if (len >= 0.05) out.push({ x1, y1, x2, y2, len });
        }
        return out;
      };

      const addLine = async (net, layer, x1, y1, x2, y2, w) => {
        if (!net || Math.hypot(x2 - x1, y2 - y1) < 0.05) return null;
        const l = await eda.pcb_PrimitiveLine.create(net, layer, r2(x1), r2(y1), r2(x2), r2(y2), w, false).catch(() => null);
        if (l) {
          createdLines++;
          placedEscapeSegs.push({ net, layer, x1, y1, x2, y2, w });
        }
        return l;
      };
      const addPoly = async (net, layer, pts, w) => {
        for (let i = 0; i < pts.length - 1; i++) {
          await addLine(net, layer, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w);
        }
      };
      const addVia = async (net, x, y, hole = MICRO_HOLE, dia = MICRO_DIA) => {
        if (!net) return null;
        const v = await eda.pcb_PrimitiveVia.create(net, r2(x), r2(y), hole, dia, 0, null, null, false).catch(() => null);
        if (v) {
          createdVias++;
          placedEscapeVias.push({ net, x, y, hole, dia });
        }
        return v;
      };

      // 1. USB1 Top-Layer Bridges (DP/DM + VBUS + Shield GND)
      const usb1 = compByDes['USB1'];
      if (usb1) {
        const p = n => usb1.padMap[n];
        const a6 = p('A6'), b6 = p('B6'), a7 = p('A7'), b7 = p('B7');
        const a4 = p('A4'), b9 = p('B9'), b4 = p('B4'), a9 = p('A9');
        const a1 = p('A1'), b12 = p('B12'), b1 = p('B1'), a12 = p('A12');
        if (a6 && b6) {
          await addPoly(a6.net || b6.net, 1, [[a6.x, a6.y], [a6.x, a6.y + 34], [a6.x + 8, a6.y + 42], [b6.x - 8, b6.y + 42], [b6.x, b6.y + 34], [b6.x, b6.y]], 4.0);
        }
        if (b7 && a7) {
          await addPoly(b7.net || a7.net, 1, [[b7.x, b7.y], [b7.x, b7.y - 34], [b7.x + 8, b7.y - 42], [a7.x - 8, a7.y - 42], [a7.x, a7.y - 34], [a7.x, a7.y]], 4.0);
        }
        if (a4 && b9) await addLine(a4.net || b9.net, 1, a4.x, a4.y, b9.x, b9.y, 10.0);
        if (b4 && a9) await addLine(b4.net || a9.net, 1, b4.x, b4.y, a9.x, a9.y, 10.0);
        if (b9 && b4) {
          await addPoly(b9.net || b4.net, 1, [[b9.x, b9.y], [b9.x, b9.y - 56], [b9.x + 8, b9.y - 64], [b4.x - 8, b4.y - 64], [b4.x, b4.y - 56], [b4.x, b4.y]], 12.0);
        }
        if (a1 && b12) await addLine('GND', 1, a1.x, a1.y, b12.x, b12.y, 10.0);
        if (b1 && a12) await addLine('GND', 1, b1.x, b1.y, a12.x, a12.y, 10.0);
        const s1 = p('1'), s2 = p('2'), s3 = p('3'), s4 = p('4');
        if (s1 && s3) await addLine('GND', 1, s1.x, s1.y, s3.x, s3.y, 16.0);
        if (s2 && s4) await addLine('GND', 1, s2.x, s2.y, s4.x, s4.y, 16.0);
        if (s1 && a1) {
          const pts = findSafe45Stub('GND', 1, s1.x, s1.y, a1.x, a1.y, 8.0, true);
          if (pts) await addPoly('GND', 1, pts, 8.0);
        }
        if (s2 && a12) {
          const pts = findSafe45Stub('GND', 1, s2.x, s2.y, a12.x, a12.y, 8.0, true);
          if (pts) await addPoly('GND', 1, pts, 8.0);
        }
      }

      // 2. U14 (RK809-2 QFN-68 on Bottom Layer 2): Tie 9 native EP thermal vias + staggered escape (>= 0.30mm hole-to-hole!)
      const u14 = compByDes['U14'];
      const u14Lay = u14?.layer || 2;
      const u14Ep = u14?.padMap?.['69'];
      if (u14Ep && u14Ep.net === 'GND') {
        const d = 39.37;
        for (const off of [-d, 0, d]) {
          await addLine('GND', u14Lay, u14Ep.x - d, u14Ep.y + off, u14Ep.x + d, u14Ep.y + off, 12);
          await addLine('GND', u14Lay, u14Ep.x + off, u14Ep.y - d, u14Ep.x + off, u14Ep.y + d, 12);
        }
      }
      if (u14) {
        // Direct Bottom-layer Buck SW1 tie from U14_12 -> L4_1 (142 mil straight South!)
        const l4Comp = compByDes['L4'];
        const u14Sw1 = u14.pads.find(p => p.net === 'PMIC_SW1');
        const l4Sw1 = l4Comp?.pads?.find(p => p.net === 'PMIC_SW1');
        if (u14Sw1 && l4Sw1) {
          const exSw = u14Sw1.x, eySw = u14Sw1.y - 24;
          const s1 = findSafe45Stub('PMIC_SW1', u14Lay, u14Sw1.x, u14Sw1.y, exSw, eySw, 5.0, true);
          const s2 = s1 ? findSafe45Stub('PMIC_SW1', u14Lay, exSw, eySw, l4Sw1.x, l4Sw1.y, 8.0, false, ptsToSegs(s1)) : null;
          if (s1 && s2) {
            await addPoly('PMIC_SW1', u14Lay, s1, 5.0);
            await addPoly('PMIC_SW1', u14Lay, s2, 8.0);
          }
        }
        const u14Sorted = [...u14.pads]
          .filter(p => p.num !== '69' && p.net && p.net !== 'GND')
          .sort((a, b) => {
            const priA = (a.num === '26' || a.num === '13') ? 0 : 1;
            const priB = (b.num === '26' || b.num === '13') ? 0 : 1;
            if (priA !== priB) return priA - priB;
            return Number(a.num) - Number(b.num);
          });
        let staggerIdx = 0;
        for (const p of u14Sorted) {
          const dx = p.x - u14.cx;
          const dy = p.y - u14.cy;
          const isHorizSide = Math.abs(dx) > Math.abs(dy);
          const dir = isHorizSide ? Math.sign(dx) : Math.sign(dy);
          // 2-segment QFN-68 fanout: exit STRICTLY PERPENDICULAR 22 mil past the 0.40mm pad row FIRST so 45° fanout NEVER clips adjacent QFN pads!
          const ex = isHorizSide ? (p.x + dir * 22) : p.x;
          const ey = isHorizSide ? p.y : (p.y + dir * 22);
          const distOrder = staggerIdx % 2 === 0 ? [36, 52, 68, 86, 104, 124, 144] : [52, 36, 68, 86, 104, 124, 144];
          staggerIdx++;
          const stubW = /^(PMIC_SW|VCC5V0_SYS)/.test(p.net) ? 4.4 : 3.8;
          const leg1 = findSafe45Stub(p.net, u14Lay, p.x, p.y, ex, ey, stubW, true);
          const leg1Segs = leg1 ? ptsToSegs(leg1) : [];
          let u14Done = false;
          for (const outDist of distOrder) {
            if (u14Done) break;
            for (const latOff of [0, -10, 10, -18, 18, -26, 26, -34, 34, -44, 44]) {
              const vx = isHorizSide ? Math.round((p.x + dir * outDist) / 2) * 2 : Math.round((p.x + latOff) / 2) * 2;
              const vy = isHorizSide ? Math.round((p.y + latOff) / 2) * 2 : Math.round((p.y + dir * outDist) / 2) * 2;
              if (!isViaSpotSafeAllLayers(p.net, vx, vy)) continue;
              if (leg1) {
                const leg2 = findSafe45Stub(p.net, u14Lay, ex, ey, vx, vy, stubW, false, leg1Segs);
                if (leg2) {
                  await addPoly(p.net, u14Lay, leg1, stubW);
                  await addPoly(p.net, u14Lay, leg2, stubW);
                  await addVia(p.net, vx, vy, MICRO_HOLE, MICRO_DIA);
                  u14Done = true;
                  break;
                }
              }
              const directPts = findSafe45Stub(p.net, u14Lay, p.x, p.y, vx, vy, stubW, true);
              if (directPts) {
                await addPoly(p.net, u14Lay, directPts, stubW);
                await addVia(p.net, vx, vy, MICRO_HOLE, MICRO_DIA);
                u14Done = true;
                break;
              }
            }
          }
        }
      }

      // 3. U20 (eMMC BGA-153 on Bottom Layer 2): AcroPi-A Compliant 33/33 Escape (scoped 0.080mm ONLY on 6 inner-row EMMC nets!)
      const u20 = compByDes['U20'];
      let u20Escaped = 0;
      const u20Missed = [];
      if (u20) {
        const u20Lay = u20.layer || 2;
        const activeU20 = [...u20.pads]
          .filter(p => p.net)
          .sort((a, b) => {
            const ma = Math.max(Math.abs(a.x - u20.cx), Math.abs(a.y - u20.cy));
            const mb = Math.max(Math.abs(b.x - u20.cx), Math.abs(b.y - u20.cy));
            const ta = ma >= 118 ? 0 : (ma < 96 ? 1 : 2);
            const tb = mb >= 118 ? 0 : (mb < 96 ? 1 : 2);
            if (ta === 0 || tb === 0) {
              if (ta !== tb) return ta - tb;
              return Math.atan2(a.y - u20.cy, a.x - u20.cx) - Math.atan2(b.y - u20.cy, b.x - u20.cx);
            }
            const pwrA = /^(GND|VCC_)/.test(a.net) ? 1 : 0;
            const pwrB = /^(GND|VCC_)/.test(b.net) ? 1 : 0;
            if (pwrA !== pwrB) return pwrA - pwrB;
            if (ta !== tb) return ta - tb;
            const da = Math.hypot(a.x - u20.cx, a.y - u20.cy);
            const db = Math.hypot(b.x - u20.cx, b.y - u20.cy);
            return ta === 2 ? (db - da) : (da - db);
          });

        let tier0Stagger = 0;
        const escapedU20Targets = [];
        for (const p of activeU20) {
          const relX = p.x - u20.cx, relY = p.y - u20.cy;
          const maxAbs = Math.max(Math.abs(relX), Math.abs(relY));
          let escaped = false;
          const outerMinReach = maxAbs >= 118 ? ((tier0Stagger++ % 2 === 0) ? 168 : 196) : 0;
          const traceW = 3.50;
          const allow050 = true;

          // Strategy A: Direct 45°/90° stub to nearby safe micro-via (perpendicular exit for outer ring!)
          const cands = [];
          const minR = maxAbs >= 118 ? 36 : 16;
          const maxR = 104;
          const isHorizOuter = Math.abs(relX) >= Math.abs(relY);
          const idealOutX = maxAbs >= 118
            ? (isHorizOuter ? u20.cx + Math.sign(relX) * outerMinReach : p.x)
            : u20.cx + relX * 1.35;
          const idealOutY = maxAbs >= 118
            ? (isHorizOuter ? p.y : u20.cy + Math.sign(relY) * outerMinReach)
            : u20.cy + relY * 1.25;
          for (let r = minR; r <= maxR; r += 4) {
            for (let oy = -r; oy <= r; oy += 4) {
              for (let ox = -r; ox <= r; ox += 4) {
                if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
                const vx = Math.round((p.x + ox) / 4) * 4;
                const vy = Math.round((p.y + oy) / 4) * 4;
                if (maxAbs >= 118 && Math.max(Math.abs(vx - u20.cx), Math.abs(vy - u20.cy)) < outerMinReach) continue;
                if (maxAbs >= 96 && maxAbs < 118 && Math.max(Math.abs(vx - u20.cx), Math.abs(vy - u20.cy)) >= 118) continue;
                const dCenter = Math.hypot(vx - u20.cx, vy - u20.cy);
                const score = maxAbs >= 118
                  ? Math.hypot(vx - idealOutX, vy - idealOutY)
                  : (Math.hypot(vx - p.x, vy - p.y) + dCenter * 0.4);
                cands.push({ vx, vy, score });
              }
            }
          }
          cands.sort((a, b) => a.score - b.score);

          for (const c of cands) {
            const sameVia = placedEscapeVias.find(v => v.net === p.net && Math.hypot(v.x - c.vx, v.y - c.vy) < 4.5);
            if (sameVia) {
              const pts = findSafe45Stub(p.net, u20Lay, p.x, p.y, sameVia.x, sameVia.y, traceW, false, [], allow050);
              if (pts) {
                await addPoly(p.net, u20Lay, pts, traceW);
                escapedU20Targets.push({ net: p.net, x: p.x, y: p.y }, { net: p.net, x: sameVia.x, y: sameVia.y });
                escaped = true;
                u20Escaped++;
                break;
              }
              continue;
            }
            if (!isViaSpotSafeAllLayers(p.net, c.vx, c.vy)) continue;
            const pts = findSafe45Stub(p.net, u20Lay, p.x, p.y, c.vx, c.vy, traceW, maxAbs >= 118, [], allow050);
            if (pts) {
              await addPoly(p.net, u20Lay, pts, traceW);
              await addVia(p.net, c.vx, c.vy, MICRO_HOLE, MICRO_DIA);
              escapedU20Targets.push({ net: p.net, x: p.x, y: p.y }, { net: p.net, x: c.vx, y: c.vy });
              escaped = true;
              u20Escaped++;
              break;
            }
          }

          // Strategy B: 2nd-row & 3rd-row BGA half-pitch channel escape (outward to perimeter via ring OR inward into empty D/L moat & center cavity!)
          if (!escaped) {
            const axisOrder = Math.abs(relY) >= Math.abs(relX) ? [true, false] : [false, true];
            for (const dirMul of [1, -1]) {
              if (escaped) break;
              for (const isVertExit of axisOrder) {
                if (escaped) break;
                const signBase = (isVertExit ? Math.sign(relY) : Math.sign(relX)) || 1;
                const signStep = signBase * dirMul;
                for (const halfSgn of [-1, 1]) {
                  if (escaped) break;
                  const jx = isVertExit ? p.x + halfSgn * 9.8425 : p.x + signStep * 9.8425;
                  const jy = isVertExit ? p.y + signStep * 9.8425 : p.y + halfSgn * 9.8425;
                  const leg1 = findSafe45Stub(p.net, u20Lay, p.x, p.y, jx, jy, traceW, false, [], allow050);
                  if (!leg1) continue;
                  const leg1Segs = ptsToSegs(leg1);
                  const reaches = dirMul > 0 ? [148, 136] : [56, 36, 18];
                  for (const reach of reaches) {
                    if (escaped) break;
                    const ex = isVertExit ? jx : u20.cx + signBase * reach;
                    const ey = isVertExit ? u20.cy + signBase * reach : jy;
                    const leg2 = findSafe45Stub(p.net, u20Lay, jx, jy, ex, ey, traceW, false, leg1Segs, allow050);
                    if (!leg2) continue;
                    const leg12Segs = [...leg1Segs, ...ptsToSegs(leg2)];

                    const extras = dirMul > 0 ? [20, 36, 52, 68, 84, 100, 116] : [-8, -16, -24, -36];
                    for (const outExtra of extras) {
                      if (escaped) break;
                      for (const latOff of [0, -8, 8, -16, 16, -24, 24, -32, 32]) {
                        const vx = Math.round((isVertExit ? ex + latOff : ex + signBase * outExtra) / 4) * 4;
                        const vy = Math.round((isVertExit ? ey + signBase * outExtra : ey + latOff) / 4) * 4;
                        if (!isViaSpotSafeAllLayers(p.net, vx, vy)) continue;
                        const leg3 = findSafe45Stub(p.net, u20Lay, ex, ey, vx, vy, traceW, false, leg12Segs, allow050);
                        if (leg3) {
                          await addPoly(p.net, u20Lay, leg1, traceW);
                          await addPoly(p.net, u20Lay, leg2, traceW);
                          await addPoly(p.net, u20Lay, leg3, traceW);
                          await addVia(p.net, vx, vy, MICRO_HOLE, MICRO_DIA);
                          escapedU20Targets.push({ net: p.net, x: p.x, y: p.y }, { net: p.net, x: vx, y: vy });
                          escaped = true;
                          u20Escaped++;
                          break;
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          // Strategy C: Multi-pin power/GND bridge on Layer 2 to an already-escaped same-net U20 pad or via!
          if (!escaped) {
            const nearSame = escapedU20Targets
              .filter(t => t.net === p.net && Math.hypot(t.x - p.x, t.y - p.y) <= 140)
              .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
            for (const t of nearSame) {
              const pts = findSafe45Stub(p.net, u20Lay, p.x, p.y, t.x, t.y, traceW, false, [], allow050);
              if (pts) {
                await addPoly(p.net, u20Lay, pts, traceW);
                escapedU20Targets.push({ net: p.net, x: p.x, y: p.y });
                escaped = true;
                u20Escaped++;
                break;
              }
            }
          }
          // Strategy D: Exact half-pitch 45° (9.8425 mil) channel step into U20's ball-free center/NE cavity ([cx-96..cx+96, cy-96..cy+96])!
          if (!escaped) {
            const cavCands = [];
            for (let vy = Math.round((u20.cy - 96) / 4) * 4; vy <= u20.cy + 96; vy += 4) {
              for (let vx = Math.round((u20.cx - 96) / 4) * 4; vx <= u20.cx + 96; vx += 4) {
                cavCands.push({ vx, vy, d: Math.hypot(vx - p.x, vy - p.y) });
              }
            }
            cavCands.sort((a, b) => a.d - b.d);
            const hStep = 9.8425;
            const diagSteps = [
              [Math.sign(u20.cx - p.x) * hStep, Math.sign(p.y - u20.cy || 1) * hStep],
              [Math.sign(u20.cx - p.x) * hStep, -Math.sign(p.y - u20.cy || 1) * hStep],
              [-Math.sign(u20.cx - p.x) * hStep, Math.sign(p.y - u20.cy || 1) * hStep],
              [0, 0]
            ];
            for (const [dxD, dyD] of diagSteps) {
              if (escaped) break;
              const mx = p.x + dxD, my = p.y + dyD;
              const leg1 = (dxD === 0 && dyD === 0) ? null : findSafe45Stub(p.net, u20Lay, p.x, p.y, mx, my, traceW, false, [], true);
              if ((dxD !== 0 || dyD !== 0) && !leg1) continue;
              const leg1Segs = leg1 ? ptsToSegs(leg1) : [];
              // Also try straight horizontal channel exit (20 mil) to clear D3/D4 row BEFORE EMMC_D5 via!
              const midExitX = mx + Math.sign(u20.cx - p.x) * 20;
              const leg1b = (dxD !== 0 || dyD !== 0) ? findSafe45Stub(p.net, u20Lay, mx, my, midExitX, my, traceW, true, leg1Segs, true) : null;
              const startPts = leg1b ? [[midExitX, my, [...leg1Segs, ...ptsToSegs(leg1b)], [leg1, leg1b]], [mx, my, leg1Segs, leg1 ? [leg1] : []]] : [[mx, my, leg1Segs, leg1 ? [leg1] : []]];
              for (const [sxE, syE, baseSegs, basePolys] of startPts) {
                if (escaped) break;
                for (const c of cavCands) {
                  const sameVia = placedEscapeVias.find(v => v.net === p.net && Math.hypot(v.x - c.vx, v.y - c.vy) < 4.5);
                  if (sameVia) {
                    const leg2 = findSafe45Stub(p.net, u20Lay, sxE, syE, sameVia.x, sameVia.y, traceW, false, baseSegs, true);
                    if (leg2) {
                      for (const bp of basePolys) await addPoly(p.net, u20Lay, bp, traceW);
                      await addPoly(p.net, u20Lay, leg2, traceW);
                      escapedU20Targets.push({ net: p.net, x: p.x, y: p.y });
                      escaped = true;
                      u20Escaped++;
                      break;
                    }
                  }
                  if (!isViaSpotSafeAllLayers(p.net, c.vx, c.vy)) continue;
                  const leg2 = findSafe45Stub(p.net, u20Lay, sxE, syE, c.vx, c.vy, traceW, false, baseSegs, true);
                  if (leg2) {
                    for (const bp of basePolys) await addPoly(p.net, u20Lay, bp, traceW);
                    await addPoly(p.net, u20Lay, leg2, traceW);
                    await addVia(p.net, c.vx, c.vy, MICRO_HOLE, MICRO_DIA);
                    escapedU20Targets.push({ net: p.net, x: p.x, y: p.y }, { net: p.net, x: c.vx, y: c.vy });
                    escaped = true;
                    u20Escaped++;
                    break;
                  }
                }
              }
            }
          }
          if (!escaped) u20Missed.push(p.num + '(' + p.net + ')');
        }
      }

      // 4. U1 & U19 Signal-First 45°/90° Dogbone Escape on Top Layer 1
      //    Exact 2-mil precision interstitials (~25.6 mil pitch) -> 5.05 mil > 4.21 mil AcroPi-A Track-to-Via clearance!
      let bgaBars = 0;
      const bgaMissed = [];
      for (const [icDes, dxH, dyH] of [['U1', 12.795, 12.795], ['U19', 12.795, 15.75]]) {
        const ic = compByDes[icDes];
        if (!ic) continue;
        const icLay = ic.layer || 1;
        const escapedIcPads = [];
        const sortedPads = [...ic.pads].sort((a, b) => {
          const pa = /^(GND|VDD_|VCC)/.test(a.net || '') ? 1 : 0;
          const pb = /^(GND|VDD_|VCC)/.test(b.net || '') ? 1 : 0;
          if (pa !== pb) return pa - pb;
          return Math.hypot(a.x - ic.cx, a.y - ic.cy) - Math.hypot(b.x - ic.cx, b.y - ic.cy);
        });
        for (const p of sortedPads) {
          if (!p.net) continue;
          const sx0 = p.x >= ic.cx - 0.5 ? 1 : -1;
          const sy0 = p.y >= ic.cy - 0.5 ? 1 : -1;
          const offsetCands = [
            [sx0 * dxH, sy0 * dyH],
            [-sx0 * dxH, sy0 * dyH],
            [sx0 * dxH, -sy0 * dyH],
            [-sx0 * dxH, -sy0 * dyH],
            [sx0 * 17.5, 0],
            [0, sy0 * 17.5],
            [-sx0 * 17.5, 0],
            [0, -sy0 * 17.5],
            [sx0 * dxH, sy0 * 3 * dyH],
            [sx0 * 3 * dxH, sy0 * dyH],
            [-sx0 * dxH, sy0 * 3 * dyH],
            [sx0 * 3 * dxH, -sy0 * dyH],
            [sx0 * 25.6, 0],
            [0, sy0 * 25.6],
            [-sx0 * 25.6, 0],
            [0, -sy0 * 25.6],
            [sx0 * 3 * dxH, sy0 * 3 * dyH],
            [-sx0 * 3 * dxH, sy0 * 3 * dyH],
            [sx0 * 3 * dxH, -sy0 * 3 * dyH]
          ];
          const dogboneW = /^(VDD_|VCC|GND)/.test(p.net) ? 4.2 : 4.0;
          let placed = false;
          const isBulkPwr = /^(GND|VDD_|VCC)/.test(p.net);

          if (isBulkPwr) {
            for (const sv of placedEscapeVias) {
              if (sv.net !== p.net || Math.hypot(sv.x - p.x, sv.y - p.y) > 58) continue;
              const pts = findSafe45Stub(p.net, icLay, p.x, p.y, sv.x, sv.y, dogboneW)
                || findSafe45Stub(p.net, icLay, p.x, p.y, sv.x, sv.y, 3.6);
              if (pts) {
                await addPoly(p.net, icLay, pts, 3.6);
                escapedIcPads.push(p);
                bgaBars++;
                placed = true;
                break;
              }
            }
          }

          if (!placed) {
            // Exact 2-mil precision snap preserves true ~25.6 mil BGA interstitial spacing -> wide SIG3/SIG5 channels!
            for (const snap of [2, 4]) {
              if (placed) break;
              for (const [ox, oy] of offsetCands) {
                const vx = Math.round((p.x + ox) / snap) * snap;
                const vy = Math.round((p.y + oy) / snap) * snap;
                if (!isViaSpotSafeAllLayers(p.net, vx, vy)) continue;
                const pts = findSafe45Stub(p.net, icLay, p.x, p.y, vx, vy, dogboneW);
                if (!pts) continue;
                await addPoly(p.net, icLay, pts, dogboneW);
                await addVia(p.net, vx, vy, MICRO_HOLE, MICRO_DIA);
                escapedIcPads.push(p);
                bgaBars++;
                placed = true;
                break;
              }
            }
          }

          if (!placed) {
            const nearSamePad = escapedIcPads
              .filter(ep => ep.net === p.net && Math.hypot(ep.x - p.x, ep.y - p.y) <= 130)
              .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
            for (const ep of nearSamePad) {
              const pts = findSafe45Stub(p.net, icLay, p.x, p.y, ep.x, ep.y, 4.0);
              if (pts) {
                await addPoly(p.net, icLay, pts, 4.0);
                escapedIcPads.push(p);
                bgaBars++;
                placed = true;
                break;
              }
            }
          }
          if (!placed) bgaMissed.push(icDes + '_' + p.num + '(' + p.net + ')');
        }
      }

      // 5. Stitch Under-BGA Layer 2 Decoupling Caps directly to nearest same-net U1/U19 vias (< 55 mil low-ESL vertical loop!)
      let underBgaTies = 0;
      for (const capDes of [
        'C_NPU_A', 'C_NPU_B', 'C_LOG_A', 'C_LOG_B', 'C_VEPU_A', 'C_VEPU_B', 'C_CPU_A', 'C_CPU_B', 'C_V18_A', 'C_V18_B',
        'C_DDR_A', 'C_DDR_B', 'C_DDR_C', 'C_VREF', 'R_RZQ', 'R_ZQ0', 'R_ZQ1', 'C_DDR18_A', 'C_DDR18_B'
      ]) {
        const cap = compByDes[capDes];
        if (!cap) continue;
        for (const cp of cap.pads) {
          if (!cp.net) continue;
          const nearVias = placedEscapeVias
            .filter(v => v.net === cp.net && Math.hypot(v.x - cp.x, v.y - cp.y) <= 85)
            .sort((a, b) => Math.hypot(a.x - cp.x, a.y - cp.y) - Math.hypot(b.x - cp.x, b.y - cp.y));
          let tied = false;
          for (const nv of nearVias.slice(0, 4)) {
            const pts8 = findSafe45Stub(cp.net, 2, cp.x, cp.y, nv.x, nv.y, 8.0);
            const pts = pts8 || findSafe45Stub(cp.net, 2, cp.x, cp.y, nv.x, nv.y, 4.5);
            if (pts) {
              await addPoly(cp.net, 2, pts, pts8 ? 8.0 : 4.5);
              underBgaTies++;
              tied = true;
              break;
            }
          }
          if (!tied) {
            for (const [ox, oy] of [[0, 32], [0, -32], [36, 0], [-36, 0], [28, 28], [-28, 28], [28, -28], [-28, -28]]) {
              const vx = Math.round((cp.x + ox) / 4) * 4;
              const vy = Math.round((cp.y + oy) / 4) * 4;
              if (!isViaSpotSafeAllLayers(cp.net, vx, vy)) continue;
              const pts = findSafe45Stub(cp.net, 2, cp.x, cp.y, vx, vy, 5.0);
              if (pts) {
                await addPoly(cp.net, 2, pts, 5.0);
                await addVia(cp.net, vx, vy, MICRO_HOLE, MICRO_DIA);
                underBgaTies++;
                break;
              }
            }
          }
        }
      }

      await eda.pcb_Document.save().catch(() => {});
      const drcDetails = await eda.pcb_Drc.check(true, false, true);
      const nonConnDrc = Array.isArray(drcDetails)
        ? drcDetails.filter(cat => cat && cat.name !== 'Connection Error' && cat.name !== 'Differential Pair Error')
        : [];

      return {
        ok: true,
        createdLines,
        createdVias,
        u20Escaped,
        u20Missed,
        bgaBars,
        bgaMissed,
        underBgaTies,
        nonConnDrcCount: nonConnDrc.length,
        nonConnDrc
      };
    } finally {
      clearInterval(timer);
    }
  `, {}, 180000);

  if (!p25Res.ok || !p25Res.value?.ok) {
    throw new Error('Phase 2.5 pre-escape failed: ' + JSON.stringify(p25Res.value || p25Res.error || p25Res));
  }
  console.log('Phase 2.5 Pre-Escape OK:', {
    createdLines: p25Res.value.createdLines,
    createdVias: p25Res.value.createdVias,
    u20Escaped: p25Res.value.u20Escaped,
    u20Missed: p25Res.value.u20Missed,
    bgaBars: p25Res.value.bgaBars,
    bgaMissedCount: p25Res.value.bgaMissed?.length || 0,
    underBgaTies: p25Res.value.underBgaTies,
    nonConnDrcCount: p25Res.value.nonConnDrcCount
  });
  if (p25Res.value.nonConnDrcCount > 0) {
    console.log('Phase 2.5 Non-Conn DRC sample:', JSON.stringify(p25Res.value.nonConnDrc.slice(0, 5), null, 2));
  }
  if (options.escapeOnly) {
    console.log('Stopping after Phase 2.5 (--escape-only).');
    return;
  }
  } // end if (!finishOnly) Phase 2.5

  // VCC4 (Layer 17) Split Power Planes — strictly clear of U14's 3x3 GND EP thermal vias ([2578..2722, 1548..1692])!
  const SPLIT_POWER_ZONES = [
    { layer: 17, net: 'VDD_NPU', name: 'VCC4_VDD_NPU', minX: 780, maxX: 1690, minY: 1140, maxY: 1850, pri: 1 },
    { layer: 17, net: 'VDD_CPU', name: 'VCC4_VDD_CPU', minX: 1720, maxX: 2530, minY: 1320, maxY: 1860, pri: 2 },
    { layer: 17, net: 'VCC_DDR', name: 'VCC4_VCC_DDR', minX: 1220, maxX: 2450, minY: 560, maxY: 1295, pri: 3 },
    { layer: 17, net: 'VCC5V0_SYS', name: 'VCC4_VCC5V0_SYS', minX: 820, maxX: 3060, minY: 1890, maxY: 2150, pri: 4 }
  ];
  const DDR_CORRIDOR_BOUNDS = { minX: 1220, maxX: 2150, minY: 660, maxY: 1860 };
  const inFineBgaArray = (x, y) =>
    (x >= 1360 && x <= 2010 && y >= 1210 && y <= 1850) ||
    (x >= 1280 && x <= 1920 && y >= 700 && y <= 1170) ||
    (x >= 2050 && x <= 2620 && y >= 630 && y <= 1140);
  const inSameSplitZone = (net, ax, ay, bx, by) => {
    if (inFineBgaArray(ax, ay) || inFineBgaArray(bx, by)) return false;
    for (const z of SPLIT_POWER_ZONES) {
      if (z.net === net &&
          ax >= z.minX + 20 && ax <= z.maxX - 20 && ay >= z.minY + 20 && ay <= z.maxY - 20 &&
          bx >= z.minX + 20 && bx <= z.maxX - 20 && by >= z.minY + 20 && by <= z.maxY - 20) {
        return true;
      }
    }
    return false;
  };

  async function fetchBoardSnapshot(withRatlines = true) {
    const snap = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      clickVisibleConfirmModals();
      const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const pads = [];
      const holes = [];
      const highCurNets = new Set();
      const powerHeavyDes = new Set(['K1', 'K2', 'F1', 'F2', 'D_TVS', 'D1', 'L1', 'L2', 'L4', 'L5', 'L6', 'L7', 'L8', 'R_ISO1', 'R_ISO2', 'R_ISO3', 'R_ISO4', 'R_ISO5', 'R_ISO6', 'R_ISO7']);

      for (const c of comps) {
        const des = c.getState_Designator() || '';
        const cid = c.getState_PrimitiveId();
        const cPads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(cid)) || [];
        for (const p of cPads) {
          const shape = p.getState_Pad?.() || ['RECT', 16, 16, 0];
          const holeArr = p.getState_Hole?.();
          const pLayer = p.getState_Layer?.() ?? 1;
          const isTH = pLayer === 12 || (Array.isArray(holeArr) && Number(holeArr[1] || 0) > 0);
          const holeRad = Array.isArray(holeArr) ? Number(holeArr[1] || 0) / 2 : 0;
          const net = (p.getState_Net?.() || '').trim();
          const px = p.getState_X();
          const py = p.getState_Y();
          const pw = Number(shape[1] || 16);
          const ph = Number(shape[2] || pw);

          if (powerHeavyDes.has(des) && net && net !== 'GND') {
            highCurNets.add(net);
          }

          pads.push({
            id: p.getState_PrimitiveId?.(),
            des,
            padNum: String(p.getState_PadNumber?.() || ''),
            net,
            layer: pLayer,
            x: px,
            y: py,
            pw,
            ph,
            shape: shape[0],
            holeRad,
            rot: p.getState_Rotation?.() || 0,
            isTH
          });
          if (isTH && holeRad > 0) {
            holes.push({ x: px, y: py, r: holeRad, net });
          }
          if (des === 'U14' && String(p.getState_PadNumber?.() || '') === '69') {
            const step = 39.37;
            for (const ox of [-step, 0, step]) {
              for (const oy of [-step, 0, step]) {
                holes.push({ x: px + ox, y: py + oy, r: 5.91, net: 'GND' });
              }
            }
          }
        }
        // Keep all 6 copper layers clear of USB1's two NPTH mechanical positioning slots on Layer 12!
        if (des === 'USB1') {
          const ucx = c.getState_X(), ucy = c.getState_Y();
          for (const sxOff of [-114.2, 114.2]) {
            for (const syOff of [36, 49, 62]) {
              holes.push({ x: ucx + sxOff, y: ucy + syOff, r: 18.0, net: '' });
            }
          }
        }
      }

      const rawLines = (await eda.pcb_PrimitiveLine.getAll().catch(() => [])) || [];
      const lines = rawLines.map(l => ({
        id: l.getState_PrimitiveId?.(),
        net: (l.getState_Net?.() || '').trim(),
        layer: l.getState_Layer?.() ?? 1,
        sx: l.getState_StartX?.() ?? 0,
        sy: l.getState_StartY?.() ?? 0,
        ex: l.getState_EndX?.() ?? 0,
        ey: l.getState_EndY?.() ?? 0,
        w: l.getState_LineWidth?.() ?? 4.0
      }));

      const rawVias = (await eda.pcb_PrimitiveVia.getAll().catch(() => [])) || [];
      const vias = rawVias.map(v => ({
        id: v.getState_PrimitiveId?.(),
        net: (v.getState_Net?.() || '').trim(),
        x: v.getState_X?.() ?? 0,
        y: v.getState_Y?.() ?? 0,
        hole: v.getState_HoleDiameter?.() ?? 5.91,
        dia: v.getState_Diameter?.() ?? 11.9
      }));

      let ratlines = [];
      if (${JSON.stringify(withRatlines)}) {
        await eda.pcb_Document.startCalculatingRatline().catch(() => {});
        await new Promise(r => setTimeout(r, 900));
        let cursor = undefined;
        for (let page = 0; page < 60; page++) {
          const r = await eda.pcb_Document.getRatlines(cursor ? { cursor } : undefined);
          if (r && Array.isArray(r.items)) ratlines.push(...r.items);
          if (!r || !r.hasMore || !r.nextCursor) break;
          cursor = r.nextCursor;
        }
      }
      return { ok: true, pads, holes, lines, vias, ratlines, highCurNets: [...highCurNets] };
    `, {}, 180000);
    if (!snap.ok || !snap.value?.ok) {
      throw new Error('fetchBoardSnapshot failed: ' + JSON.stringify(snap.error || snap));
    }
    return snap.value;
  }

  async function commitPrimitives(newVias, newLines) {
    const createdIds = [];
    const r2 = v => Math.round(v * 100) / 100;
    const CHUNK = 450;
    for (let i = 0; i < newVias.length; i += CHUNK) {
      const slice = newVias.slice(i, i + CHUNK).map(v => [v.net, r2(v.x), r2(v.y), v.hole || 5.91, v.dia || 11.9]);
      const r = await bridge.invoke(session.sessionId, `
        const ids = [];
        for (const [net, x, y, h, d] of ${JSON.stringify(slice)}) {
          const pv = await eda.pcb_PrimitiveVia.create(net, x, y, h, d, 0, null, null, false).catch(() => null);
          if (pv) ids.push(pv.getState_PrimitiveId?.() || pv.primitiveId);
        }
        return ids;
      `, {}, 120000);
      if (Array.isArray(r.value)) createdIds.push(...r.value);
    }
    for (let i = 0; i < newLines.length; i += CHUNK) {
      const slice = newLines.slice(i, i + CHUNK).map(l => [l.net, l.layer, r2(l.sx), r2(l.sy), r2(l.ex), r2(l.ey), r2(l.w || 4.0)]);
      const r = await bridge.invoke(session.sessionId, `
        const ids = [];
        for (const [net, lay, x1, y1, x2, y2, w] of ${JSON.stringify(slice)}) {
          if (Math.hypot(x2 - x1, y2 - y1) < 0.2) continue;
          const pl = await eda.pcb_PrimitiveLine.create(net, lay, x1, y1, x2, y2, w, false).catch(() => null);
          if (pl) ids.push(pl.getState_PrimitiveId?.() || pl.primitiveId);
        }
        return ids;
      `, {}, 120000);
      if (Array.isArray(r.value)) createdIds.push(...r.value);
    }
    await bridge.invoke(session.sessionId, `await eda.pcb_Document.save().catch(() => false);`, {}, 60000);
    return createdIds;
  }

  const makeNetWidthFn = (highCurSet) => (net) => {
    if (highCurSet.has(net) || /^(VIN|USB_VBUS|VCC5V0_SYS|PMIC_SW|SW_BST|LX_BS)/.test(net)) {
      return 20.0;
    }
    if (/^(VDD_|VCC|PMIC_LDO)/.test(net)) {
      return 14.0;
    }
    if (/^(DDR_(CLK|DQS)|USB_OTG0_D)/.test(net)) {
      return 4.0; // >= 0.100 mm Differential Pair min width rule
    }
    return 3.55;  // 0.090 mm (>= 0.089 mm JLCPCB/AcroPi-A legal; opens 100% of 0.65mm BGA via channels on 2/4-mil grids!)
  };

  const makeAcroPiRouter = (step = 4, trackWidth = 3.55) => new PcbRouter({
    boardWidth: BOARD_WIDTH,
    boardHeight: BOARD_HEIGHT,
    step,
    layers: COPPER_LAYERS_6L,
    forbidPlanarLayers: FORBID_PLANAR_LAYERS,
    trackWidth,
    viaHole: 5.91,         // 0.150 mm
    viaDia: 11.90,         // 0.302 mm (>= 0.075 mm JLCPCB legal annular ring!)
    stdViaHole: 9.84,      // 0.250 mm
    stdViaDia: 17.80,      // 0.452 mm
    minClearance: 4.30,    // > 4.213 mil (0.107 mm AcroPi A Track-to-Track)
    pad2TrackMin: 4.30,    // > 4.213 mil (0.107 mm AcroPi A Track-to-SMD)
    via2TrackMin: 4.26,    // > 4.213 mil (0.107 mm AcroPi A Track-to-Via; 5.95+1.775+4.26=11.985 < 12.00!)
    pad2ViaMin: 5.15,      // > 5.000 mil (0.127 mm AcroPi A Via-to-SMD)
    hole2HoleMin: 12.00,   // > 11.811 mil (0.300 mm AcroPi A Hole-to-Hole)
    hole2TrackMin: 7.08,   // > 7.008 mil (0.178 mm JLCPCB Hole-to-Copper)
    margin: 36
  });

  const highCurSet = new Set();
  if (!finishOnly) {
    // Phase 3.1: TRUE Tightly-Coupled Parallel Differential Pairs on Dedicated Single Stripline Layers (SIG3 / SIG5, 0 on GND2!)
    // Uses 2.0 mil -> 1.5 mil grid so 4.0 mil (0.1016mm) differential traces pass cleanly down exact 0.65mm BGA via centerlines!
    console.log('\n[Phase 3.1] Routing 6 TRUE tightly-coupled parallel differential pairs on dedicated single stripline layers...');
    const snap31 = await fetchBoardSnapshot(true);
    for (const n of (snap31.highCurNets || [])) highCurSet.add(n);
    const diffLines = [];
    const diffVias = [];
    let diffRouter2 = makeAcroPiRouter(2, 4.0);
    diffRouter2.loadBoardState(snap31);
    let diffRouter15 = null;

    for (const dp of DIFF_PAIRS_6) {
      const pRat = snap31.ratlines.find(r => r.net === dp.p);
      const nRat = snap31.ratlines.find(r => r.net === dp.n);
      if (!pRat || !nRat) continue;
      let dpRes = diffRouter2.routeDifferentialPair(pRat, nRat, {
        preferredLayers: dp.prefLayers,
        trackWidth: 4.0,
        maxExpansions: 1600000,
        ddrBounds: dp.name.startsWith('DDR_') ? DDR_CORRIDOR_BOUNDS : null
      });
      if (!dpRes.ok) {
        diffRouter15 = makeAcroPiRouter(1.5, 4.0);
        diffRouter15.loadBoardState({
          pads: snap31.pads,
          holes: snap31.holes,
          lines: [...snap31.lines, ...diffLines],
          vias: [...snap31.vias, ...diffVias]
        });
        dpRes = diffRouter15.routeDifferentialPair(pRat, nRat, {
          preferredLayers: dp.prefLayers,
          trackWidth: 4.0,
          maxExpansions: 2800000,
          ddrBounds: dp.name.startsWith('DDR_') ? DDR_CORRIDOR_BOUNDS : null
        });
        if (dpRes.ok) {
          for (const s of dpRes.segments) diffRouter2.addLineObstacle(s);
          for (const v of dpRes.vias) diffRouter2.addViaObstacle(v);
        }
      }
      if (dpRes.ok) {
        diffLines.push(...dpRes.segments);
        diffVias.push(...dpRes.vias);
        console.log(`  [DiffPair ${dp.name}] Tightly coupled on Layer ${dpRes.lockedLayer}: skew=${dpRes.finalSkewMil} mil (<= 10.0 mil rule)`);
      } else {
        console.log(`  [DiffPair ${dp.name}] Fallback to multi-pass (${dpRes.reason})`);
      }
    }
    await commitPrimitives(diffVias, diffLines);
  }

  async function runMultiPassRouterOnList(label, board, targetRatlines, { skipGnd = true, zoneSkipFn = null, tuneDdrBytes = false, startAtFine = false, startAtUltra = false, useDdrBounds = true } = {}) {
    const t0 = Date.now();
    const netWidthFn = makeNetWidthFn(highCurSet);
    const activeDdrBounds = useDdrBounds ? DDR_CORRIDOR_BOUNDS : null;
    let allNewLines = [];
    const allNewVias = [];
    let finalFailed = targetRatlines;

    if (!startAtFine && !startAtUltra) {
      const router4 = makeAcroPiRouter(4, 3.55);
      router4.loadBoardState(board);
      const maxExp4 = targetRatlines.length <= 25 ? 3800000 : 950000;
      const res4 = router4.routeRatlines(targetRatlines, {
        skipGnd,
        zoneSkipFn,
        netWidthFn,
        ddrBounds: activeDdrBounds,
        maxExpansions: maxExp4
      });
      console.log(`  [${label} @4.0mil] attempted=${res4.totalAttempted}, routed=${res4.routedCount}, failed=${res4.failedCount} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      allNewLines = [...res4.createdLines];
      allNewVias.push(...res4.createdVias);
      finalFailed = res4.failed;
    }

    if (finalFailed.length > 0 && !startAtUltra) {
      const tFine = Date.now();
      const router2 = makeAcroPiRouter(2, 3.55);
      router2.loadBoardState({
        pads: board.pads,
        holes: board.holes,
        lines: [...board.lines, ...allNewLines],
        vias: [...board.vias, ...allNewVias]
      });
      const maxExp2 = startAtFine ? 1600000 : (finalFailed.length <= 25 ? 2400000 : 1200000);
      const fineWidthFn = n => (/^(VIN|USB_VBUS|VCC|VDD|PMIC_SW|SW_BST|LX_BS)/.test(n) ? 6.0 : (/^(DDR_(CLK|DQS)|USB_OTG0_D)/.test(n) ? 4.0 : 3.55));
      const res2 = router2.routeRatlines(finalFailed, {
        skipGnd: startAtFine ? skipGnd : false,
        netWidthFn: fineWidthFn,
        ddrBounds: activeDdrBounds,
        maxExpansions: maxExp2
      });
      console.log(`  [${label} @2.0mil] attempted=${res2.totalAttempted}, routed=${res2.routedCount}, failed=${res2.failedCount} (${((Date.now() - tFine) / 1000).toFixed(1)}s)`);
      allNewLines.push(...res2.createdLines);
      allNewVias.push(...res2.createdVias);
      finalFailed = res2.failed;
    }

    if (finalFailed.length > 0 && (startAtUltra || finalFailed.length <= 45)) {
      const tUltra = Date.now();
      const router15 = makeAcroPiRouter(1.5, 3.55);
      router15.loadBoardState({
        pads: board.pads,
        holes: board.holes,
        lines: [...board.lines, ...allNewLines],
        vias: [...board.vias, ...allNewVias]
      });
      const ultraWidthFn = n => (/^(DDR_(CLK|DQS)|USB_OTG0_D)/.test(n) ? 4.0 : 3.55);
      const res15 = router15.routeRatlines(finalFailed, {
        skipGnd: startAtUltra ? skipGnd : false,
        netWidthFn: ultraWidthFn,
        ddrBounds: activeDdrBounds,
        maxExpansions: startAtUltra ? 3600000 : 2800000
      });
      console.log(`  [${label} @1.5mil] attempted=${res15.totalAttempted}, routed=${res15.routedCount}, failed=${res15.failedCount} (${((Date.now() - tUltra) / 1000).toFixed(1)}s)`);
      allNewLines.push(...res15.createdLines);
      allNewVias.push(...res15.createdVias);
      finalFailed = res15.failed;
    }

    if (tuneDdrBytes && allNewLines.length > 0) {
      const tuneRouter = makeAcroPiRouter(2, 3.55);
      tuneRouter.loadBoardState({
        pads: board.pads,
        holes: board.holes,
        lines: [...board.lines, ...allNewLines],
        vias: [...board.vias, ...allNewVias]
      });
      const tuned = tuneRouter.tuneByteLaneGroups45(allNewLines, LPDDR4_BYTE_GROUPS, { targetSpreadMil: 95, tolMil: 18 });
      allNewLines = tuned.lines;
      console.log('  [LPDDR4 Intra-Byte-Lane Equalization]:', JSON.stringify(tuned.report));
    }

    const ids = await commitPrimitives(allNewVias, allNewLines);
    console.log(`  [${label}] Committed +${allNewLines.length} lines, +${allNewVias.length} vias (stillFailed=${finalFailed.length})`);
    return { linesAdded: allNewLines.length, viasAdded: allNewVias.length, createdIds: ids, failed: finalFailed };
  }

  const stitchCreatedIds = new Set();
  if (!finishOnly) {
    // Phase 3.2a: Route ALL LPDDR4 Single-Ended Nets FIRST on 2.0 mil -> 1.5 mil grid inside tight DDR corridor!
    console.log('\n[Phase 3.2a] Routing LPDDR4 bus FIRST on SIG3(16)/SIG5(18) @2.0->1.5mil inside tight DDR corridor...');
    const snap32a = await fetchBoardSnapshot(true);
    const ddrRats = snap32a.ratlines.filter(r => /^DDR_/.test((r?.net || '').trim()));
    await runMultiPassRouterOnList('Phase 3.2a LPDDR4', snap32a, ddrRats, {
      skipGnd: true,
      tuneDdrBytes: false,
      startAtFine: true
    });

    // Phase 3.2b: Route Remaining eMMC HS200, Clocks, Wide Power Trunks & IO/TP Signals (0 tracks on GND2!)
    console.log('\n[Phase 3.2b] Routing eMMC HS200, clocks, wide power trunks & IO/TP signals (0 tracks on GND2)...');
    const snap32b = await fetchBoardSnapshot(true);
    await runMultiPassRouterOnList('Phase 3.2b Rest', snap32b, snap32b.ratlines, {
      skipGnd: true,
      zoneSkipFn: r => {
        const net = (r?.net || '').trim();
        return Boolean(r.start && r.end && inSameSplitZone(net, r.start.x, r.start.y, r.end.x, r.end.y));
      }
    });

    // Phase 4.1: Collision-checked Plane-Via Stitching across BOTH Top (1) & Bottom (2) into GND2 / VCC4
    console.log('\n[Phase 4.1] Stitching Top & Bottom power/GND pads into GND2(15) & VCC4(17) planes...');
    const snap41 = await fetchBoardSnapshot(false);
    const stitchRouter = makeAcroPiRouter(4, 4.0);
    stitchRouter.loadBoardState(snap41);
    const stitchRes = stitchRouter.stitchPlanePads({ splitZones: SPLIT_POWER_ZONES });
    for (const id of await commitPrimitives(stitchRes.newVias, stitchRes.newLines)) stitchCreatedIds.add(id);
    console.log('  Stitching committed:', stitchRes.stitchStats);
  }

  // AcroPi-A Solid Copper Pour Architecture (0.200 mm clearance, DIRECT solid pad connection, dead copper removed!)
  async function recreateAndRebuildAllPours() {
    const res = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      const timer = setInterval(clickVisibleConfirmModals, 300);
      try {
        clickVisibleConfirmModals();
        for (const apiName of ['pcb_PrimitivePour', 'pcb_PrimitivePoured']) {
          const oldIds = (await eda[apiName]?.getAllPrimitiveId?.().catch(() => [])) || [];
          if (oldIds.length > 0) {
            await eda[apiName].delete(oldIds).catch(async () => {
              for (const id of oldIds) await eda[apiName].delete(id).catch(() => {});
            });
          }
        }

        const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
        const padsByLayerNet = [];
        for (const c of comps) {
          const des = c.getState_Designator() || '';
          const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())) || [];
          for (const p of pads) {
            const net = (p.getState_Net?.() || '').trim();
            if (!net) continue;
            padsByLayerNet.push({ des, net, layer: p.getState_Layer?.() ?? 1, x: p.getState_X(), y: p.getState_Y() });
          }
        }

        const buildPadBoxZone = (layer, net, name, pri, allowedDes, margin = 20) => {
          const set = new Set(allowedDes);
          const pts = padsByLayerNet.filter(p => p.net === net && (p.layer === layer || p.layer === 12) && set.has(p.des));
          if (pts.length < 2) return null;
          const minX = Math.max(40, Math.round(Math.min(...pts.map(p => p.x)) - margin));
          const maxX = Math.min(${BOARD_WIDTH - 40}, Math.round(Math.max(...pts.map(p => p.x)) + margin));
          const minY = Math.max(40, Math.round(Math.min(...pts.map(p => p.y)) - margin));
          const maxY = Math.min(${BOARD_HEIGHT - 40}, Math.round(Math.max(...pts.map(p => p.y)) + margin));
          if (maxX - minX < 24 || maxY - minY < 24) return null;
          return { layer, net, name, minX, maxX, minY, maxY, pri, rad: 14 };
        };

        const localOuterZones = [
          // Top Layer 1 Local Buck Pours (MP9943 24V -> 5V)
          buildPadBoxZone(1, 'VIN', 'L1_VIN_IN', 1, ['K1', 'F1', 'D_TVS', 'C1', 'C2', 'U11'], 22),
          buildPadBoxZone(1, 'SW_BST_MP', 'L1_MP9943_SW', 2, ['U11', 'L1'], 18),
          buildPadBoxZone(1, 'VCC5V0_SYS', 'L1_VCC5V0_OUT', 3, ['R_ISO1', 'C5', 'C6'], 20),
          // Bottom Layer 2 Local Buck Switching & Output Pours (RK809-2 SW1..5 & SY8113 LX/NPU)
          buildPadBoxZone(2, 'PMIC_SW1', 'L2_RK809_SW1', 1, ['U14', 'L4'], 16),
          buildPadBoxZone(2, 'PMIC_SW2', 'L2_RK809_SW2', 2, ['U14', 'L5'], 16),
          buildPadBoxZone(2, 'PMIC_SW3', 'L2_RK809_SW3', 3, ['U14', 'L6'], 16),
          buildPadBoxZone(2, 'PMIC_SW4', 'L2_RK809_SW4', 4, ['U14', 'L7'], 16),
          buildPadBoxZone(2, 'PMIC_SW5', 'L2_RK809_SW5', 5, ['U14', 'L8'], 16),
          buildPadBoxZone(2, 'LX_BS_SY', 'L2_SY8113_LX', 6, ['U12', 'L2'], 18),
          buildPadBoxZone(2, 'VDD_NPU', 'L2_VDD_NPU', 7, ['R_ISO2', 'C9', 'C10', 'C_NPU_A', 'C_NPU_B'], 20)
        ].filter(Boolean);

        const createdPours = [];
        for (const z of [...localOuterZones, ...${JSON.stringify(SPLIT_POWER_ZONES)}]) {
          const poly = eda.pcb_MathPolygon.createPolygon(['R', z.minX, z.maxY, z.maxX - z.minX, z.maxY - z.minY, 0, z.rad || 30]);
          const pour = await eda.pcb_PrimitivePour.create(z.net, z.layer, poly, 'solid', false, z.name, z.pri, 6, false).catch(() => null);
          if (pour) createdPours.push(pour);
        }

        const gndPoly = eda.pcb_MathPolygon.createPolygon(['R', 32, ${BOARD_HEIGHT - 32}, ${BOARD_WIDTH - 64}, ${BOARD_HEIGHT - 64}, 0, 80]);
        for (const layerId of ${JSON.stringify(COPPER_LAYERS_6L)}) {
          const gndPri = layerId === 15 ? 1 : 20;
          const gndName = layerId === 15 ? 'GND2_SOLID_REF' : ('GND_L' + layerId);
          const pour = await eda.pcb_PrimitivePour.create('GND', layerId, gndPoly, 'solid', false, gndName, gndPri, 6, false).catch(() => null);
          if (pour) createdPours.push(pour);
        }

        let rebuiltCount = 0;
        for (const p of createdPours) {
          if (typeof p.rebuildCopperRegion === 'function') {
            await p.rebuildCopperRegion();
            rebuiltCount++;
          }
        }
        await new Promise(r => setTimeout(r, 1200));
        await eda.pcb_Document.save().catch(() => false);
        await eda.pcb_Document.startCalculatingRatline().catch(() => {});
        await new Promise(r => setTimeout(r, 1500));

        const pouredIds = (await eda.pcb_PrimitivePoured.getAllPrimitiveId().catch(() => [])) || [];
        const ratlines = [];
        let cursor = undefined;
        for (let page = 0; page < 60; page++) {
          const r = await eda.pcb_Document.getRatlines(cursor ? { cursor } : undefined);
          if (r && Array.isArray(r.items)) ratlines.push(...r.items);
          if (!r || !r.hasMore || !r.nextCursor) break;
          cursor = r.nextCursor;
        }
        return { ok: true, poursCreated: createdPours.length, localOuterCount: localOuterZones.length, rebuiltCount, pouredCount: pouredIds.length, ratlines };
      } finally {
        clearInterval(timer);
      }
    `, {}, 240000);
    if (!res.ok || !res.value?.ok) {
      throw new Error('recreateAndRebuildAllPours failed: ' + JSON.stringify(res.error || res));
    }
    return res.value;
  }

  // Phase 4.2: Create & Rebuild ALL Solid DIRECT Copper Pours (0.200 mm AcroPi-A Clearance!)
  console.log('\n[Phase 4.2] Creating & rebuilding solid DIRECT copper pours (0.200 mm AcroPi-A clearance)...');
  let pourState = await recreateAndRebuildAllPours();
  console.log(`  Pours built: poursCreated=${pourState.poursCreated} (localBuck=${pourState.localOuterCount}), pouredCount=${pourState.pouredCount}, initialPostPourRatlines=${pourState.ratlines.length}`);

  // Phase 4.3: Close any isolated post-pour island ratlines (still enforcing 0 tracks on GND2!)
  for (let round = 1; round <= (finishOnly ? 0 : 3) && pourState.ratlines.length > 0; round++) {
    console.log(`\n[Phase 4.3 Round ${round}] Closing ${pourState.ratlines.length} remaining post-pour ratlines...`);
    const targetRats = pourState.ratlines;
    await bridge.invoke(session.sessionId, `
      for (const apiName of ['pcb_PrimitivePour', 'pcb_PrimitivePoured']) {
        const oldIds = (await eda[apiName]?.getAllPrimitiveId?.().catch(() => [])) || [];
        if (oldIds.length > 0) await eda[apiName].delete(oldIds).catch(() => {});
      }
      return true;
    `, {}, 60000);

    const snapRound = await fetchBoardSnapshot(false);
    const rOut = await runMultiPassRouterOnList(`Phase 4.3 R${round}`, snapRound, targetRats, { skipGnd: false });
    for (const id of rOut.createdIds) stitchCreatedIds.add(id);

    pourState = await recreateAndRebuildAllPours();
    console.log(`  After Round ${round} rebuild: pouredCount=${pourState.pouredCount}, postPourRatlines=${pourState.ratlines.length}`);
    if (rOut.linesAdded === 0 && rOut.viasAdded === 0) break;
  }

  // Phase 4.3b: BFS-Guided Targeted Signal Rip-Up-and-Reroute + U20_C4 Exact Cavity Escape (converges final stragglers to 0 ratlines!)
  // STRICTLY NEVER rips power rails (VCC/VDD/GND/VIN/PMIC_SW) or coupled differential pairs — ONLY 2-pin signal walls!
  const protectedDiffNets = new Set(DIFF_PAIRS_6.flatMap(dp => [dp.p, dp.n]));
  const isRippableSignal = (net, failedSet) =>
    Boolean(net) &&
    !protectedDiffNets.has(net) &&
    !failedSet.has(net) &&
    !(/^(GND|VCC|VDD|VIN|USB_VBUS|PMIC_SW|SW_BST|LX_BS|LPDDR4_ZQ)/.test(net));

  for (let rurRound = 1; rurRound <= 5 && pourState.ratlines.length > 0; rurRound++) {
    console.log(`\n[Phase 4.3b BFS Rip-Up-and-Reroute Round ${rurRound}] Unlocking ${pourState.ratlines.length} remaining ratline(s)...`);

    // 1. Ensure U20_C4 (GND) has its mathematically verified 0-DRC escape between Col D & Col E (x=2280.95 -> 45° to track-free via at (2304, 1080))!
    const c4Fix = await bridge.invoke(session.sessionId, `
      const lines = (await eda.pcb_PrimitiveLine.getAll()) || [];
      const vias = (await eda.pcb_PrimitiveVia.getAll()) || [];
      // Remove any old bad U20_C4 via/lines near (2308, 976) or (2280.95, 1036)
      const badLineIds = lines.filter(l => l.getState_Net?.() === 'GND' && l.getState_Layer?.() === 2 && (
        Math.hypot(l.getState_StartX() - 2308, l.getState_StartY() - 976) < 22 ||
        Math.hypot(l.getState_EndX() - 2308, l.getState_EndY() - 976) < 22 ||
        Math.hypot(l.getState_EndX() - 2280.95, l.getState_EndY() - 1036) < 3 ||
        Math.hypot(l.getState_StartX() - 2280.95, l.getState_StartY() - 1036) < 3
      )).map(l => l.getState_PrimitiveId());
      const badViaIds = vias.filter(v => v.getState_Net?.() === 'GND' && (
        Math.hypot(v.getState_X() - 2308, v.getState_Y() - 976) < 6 ||
        Math.hypot(v.getState_X() - 2280.95, v.getState_Y() - 1036) < 6
      )).map(v => v.getState_PrimitiveId());
      if (badLineIds.length) await eda.pcb_PrimitiveLine.delete(badLineIds).catch(() => {});
      if (badViaIds.length) await eda.pcb_PrimitiveVia.delete(badViaIds).catch(() => {});
      const hasGoodVia = vias.some(v => v.getState_Net?.() === 'GND' && Math.hypot(v.getState_X() - 2304, v.getState_Y() - 1080) < 4);
      let created = 0;
      const pts = [[2251.42, 948.90], [2261.26, 958.74], [2280.95, 958.74], [2280.95, 1056.95], [2304.00, 1080.00]];
      const badSet = new Set(badLineIds);
      for (let i = 0; i < pts.length - 1; i++) {
        const dup = lines.some(l => !badSet.has(l.getState_PrimitiveId()) && l.getState_Net?.() === 'GND' && l.getState_Layer?.() === 2 &&
          Math.hypot(l.getState_StartX() - pts[i][0], l.getState_StartY() - pts[i][1]) < 1 &&
          Math.hypot(l.getState_EndX() - pts[i+1][0], l.getState_EndY() - pts[i+1][1]) < 1);
        if (!dup) {
          await eda.pcb_PrimitiveLine.create('GND', 2, pts[i][0], pts[i][1], pts[i+1][0], pts[i+1][1], 3.5, false).catch(() => null);
          created++;
        }
      }
      if (!hasGoodVia) {
        await eda.pcb_PrimitiveVia.create('GND', 2304.0, 1080.0, 5.91, 11.90, 0, null, null, false).catch(() => null);
        created++;
      }
      return { fixed: created > 0, created, cleaned: badLineIds.length + badViaIds.length };
    `, {}, 30000);
    if (c4Fix.value?.fixed || c4Fix.value?.cleaned) {
      console.log('  [U20_C4 Col D/E Escape] Applied:', c4Fix.value);
    }

    // 2. Delete pours temporarily, run local BFS flood-fill from every failed ratline endpoint to find the EXACT blocking signal walls!
    await bridge.invoke(session.sessionId, `
      for (const apiName of ['pcb_PrimitivePour', 'pcb_PrimitivePoured']) {
        const oldIds = (await eda[apiName]?.getAllPrimitiveId?.().catch(() => [])) || [];
        if (oldIds.length > 0) await eda[apiName].delete(oldIds).catch(() => {});
      }
      return true;
    `, {}, 60000);

    const snapPreRip = await fetchBoardSnapshot(true);
    const failedNets = [...new Set(snapPreRip.ratlines.map(r => (r.net || '').trim()).filter(n => n && n !== 'GND'))];
    const failedNetSet = new Set(failedNets);

    const bfsRouter = makeAcroPiRouter(1.5, 3.55);
    bfsRouter.loadBoardState(snapPreRip);
    const idToNet = new Map();
    for (const [k, v] of bfsRouter.netToId.entries()) idToNet.set(v, k);

    const wallVotes = new Map();
    const voteWallFrom = (netId, anchors) => {
      const seen = new Set();
      const q = [];
      const localWalls = new Map();
      for (const a of anchors) { seen.add(a.state); q.push(a.state); }
      let qi = 0;
      while (qi < q.length && seen.size < 45000) {
        const u = q[qi++];
        const l = Math.floor(u / bfsRouter.area);
        const rem = u - l * bfsRouter.area;
        const gy = Math.floor(rem / bfsRouter.W), gx = rem - gy * bfsRouter.W;
        if (!bfsRouter.forbidPlanarLayers.has(bfsRouter.layers[l])) {
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = gx + dx, ny = gy + dy;
            if (nx < 1 || nx >= bfsRouter.W - 1 || ny < 1 || ny >= bfsRouter.H - 1) continue;
            const vs = l * bfsRouter.area + ny * bfsRouter.W + nx;
            if (seen.has(vs)) continue;
            const own = bfsRouter.trackOwner[vs];
            if (own === 0 || own === netId) { seen.add(vs); q.push(vs); }
            else if (own > 0) {
              const nm = idToNet.get(own);
              if (isRippableSignal(nm, failedNetSet)) {
                localWalls.set(nm, (localWalls.get(nm) || 0) + 1);
              }
            }
          }
        }
        if (bfsRouter.existingViaNet[rem] === netId || bfsRouter.viaOwner[rem] === 0) {
          for (let nl = 0; nl < bfsRouter.L; nl++) {
            if (nl === l || bfsRouter.forbidPlanarLayers.has(bfsRouter.layers[nl])) continue;
            const vs = nl * bfsRouter.area + rem;
            if (seen.has(vs)) continue;
            const own = bfsRouter.trackOwner[vs];
            if (own === 0 || own === netId) { seen.add(vs); q.push(vs); }
          }
        }
      }
      // Weight trapped pockets (reach < 45000) 4x higher than open pockets!
      const mult = seen.size < 45000 ? 4 : 1;
      for (const [nm, cnt] of localWalls.entries()) {
        wallVotes.set(nm, (wallVotes.get(nm) || 0) + cnt * mult);
      }
    };

    for (const r of snapPreRip.ratlines) {
      const net = (r.net || '').trim();
      if (!net || net === 'GND' || !r.start || !r.end) continue;
      const nid = bfsRouter.getNetId(net);
      voteWallFrom(nid, bfsRouter.collectEndpointAnchors(nid, r.start.x, r.start.y, r.end.x, r.end.y, 3.55, null));
      voteWallFrom(nid, bfsRouter.collectEndpointAnchors(nid, r.end.x, r.end.y, r.start.x, r.start.y, 3.55, null));
    }

    // Include any fragmented/0-length ratline nets directly in ripNets so their broken stubs & orphan vias are cleanly rebuilt!
    const fragmentedNets = [...new Set(
      snapPreRip.ratlines
        .filter(r => (r.length ?? 999) < 5.0 && isRippableSignal((r.net || '').trim(), new Set()))
        .map(r => (r.net || '').trim())
    )];
    const ripLimit = Math.min(10, 4 + rurRound * 2);
    const ripNets = [...new Set([
      ...fragmentedNets,
      ...[...wallVotes.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, ripLimit)
        .map(e => e[0])
    ])];

    const ripRes = await bridge.invoke(session.sessionId, `
      const ripSet = new Set(${JSON.stringify(ripNets)});
      const failedSet = new Set(${JSON.stringify(failedNets)});
      const lines = (await eda.pcb_PrimitiveLine.getAll()) || [];
      const vias = (await eda.pcb_PrimitiveVia.getAll()) || [];
      const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const padPts = [];
      for (const c of comps) {
        const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())) || [];
        for (const p of pads) padPts.push([p.getState_X(), p.getState_Y(), p.getState_Layer?.() ?? 1]);
      }
      const touchesPad = (x, y, lay) => padPts.some(([px, py, pl]) => (pl === lay || pl === 12) && Math.hypot(px - x, py - y) < 3.0);
      const delLineIds = [];
      const delLineSet = new Set();
      for (const l of lines) {
        const lay = l.getState_Layer?.() ?? 1;
        const net = (l.getState_Net?.() || '').trim();
        if (!ripSet.has(net)) continue;
        if (lay === 16 || lay === 17 || lay === 18) {
          const id = l.getState_PrimitiveId();
          delLineIds.push(id);
          delLineSet.add(id);
        } else if ((lay === 1 || lay === 2) && !touchesPad(l.getState_StartX(), l.getState_StartY(), lay) && !touchesPad(l.getState_EndX(), l.getState_EndY(), lay)) {
          const id = l.getState_PrimitiveId();
          delLineIds.push(id);
          delLineSet.add(id);
        }
      }
      // Collect outer-layer (L1/L2) surviving line endpoints so we preserve ONLY real BGA/QFN escape vias,
      // and DELETE all intermediate routing vias of ripSet (plus any orphan floating vias of failedSet)!
      const outerEndpointsByNet = new Map();
      const anySurvivingByNet = new Map();
      for (const l of lines) {
        const id = l.getState_PrimitiveId();
        if (delLineSet.has(id)) continue;
        const lay = l.getState_Layer?.() ?? 1;
        const net = (l.getState_Net?.() || '').trim();
        if (!net) continue;
        if (!anySurvivingByNet.has(net)) anySurvivingByNet.set(net, []);
        anySurvivingByNet.get(net).push([l.getState_StartX(), l.getState_StartY()], [l.getState_EndX(), l.getState_EndY()]);
        if (lay === 1 || lay === 2) {
          if (!outerEndpointsByNet.has(net)) outerEndpointsByNet.set(net, []);
          outerEndpointsByNet.get(net).push([l.getState_StartX(), l.getState_StartY()], [l.getState_EndX(), l.getState_EndY()]);
        }
      }
      const delViaIds = [];
      for (const v of vias) {
        const net = (v.getState_Net?.() || '').trim();
        if (!net || /^(GND|VCC|VDD|VIN|USB_VBUS|PMIC_SW|SW_BST|LX_BS)/.test(net)) continue;
        const vx = v.getState_X(), vy = v.getState_Y();
        const outerPts = outerEndpointsByNet.get(net) || [];
        const touchesOuter = outerPts.some(([px, py]) => Math.hypot(px - vx, py - vy) < 3.5);
        if (ripSet.has(net) && !touchesOuter) {
          delViaIds.push(v.getState_PrimitiveId());
        } else if (!touchesOuter) {
          const anyPts = anySurvivingByNet.get(net) || [];
          const touchesAny = anyPts.some(([px, py]) => Math.hypot(px - vx, py - vy) < 3.5);
          if (!touchesAny) delViaIds.push(v.getState_PrimitiveId());
        }
      }
      if (delLineIds.length > 0) {
        await eda.pcb_PrimitiveLine.delete(delLineIds).catch(async () => {
          for (const id of delLineIds) await eda.pcb_PrimitiveLine.delete(id).catch(() => {});
        });
      }
      if (delViaIds.length > 0) {
        await eda.pcb_PrimitiveVia.delete(delViaIds).catch(async () => {
          for (const id of delViaIds) await eda.pcb_PrimitiveVia.delete(id).catch(() => {});
        });
      }
      return { ripNets: [...ripSet], deletedLines: delLineIds.length, deletedVias: delViaIds.length };
    `, {}, 90000);
    console.log('  BFS-selected signal wall nets ripped:', ripRes.value);

    const snapRur = await fetchBoardSnapshot(true);
    const orderedRurRats = [
      ...snapRur.ratlines.filter(r => failedNetSet.has((r.net || '').trim())),
      ...snapRur.ratlines.filter(r => !failedNetSet.has((r.net || '').trim()) && (r.net || '').trim() !== 'GND')
    ];
    if (orderedRurRats.length > 0) {
      await runMultiPassRouterOnList(`Phase 4.3b RUR-${rurRound}`, snapRur, orderedRurRats, {
        skipGnd: true,
        startAtUltra: true,
        useDdrBounds: false
      });
    }

    pourState = await recreateAndRebuildAllPours();
    console.log(`  After RUR Round ${rurRound} rebuild: pouredCount=${pourState.pouredCount}, postPourRatlines=${pourState.ratlines.length}`);
  }

  // Phase 4.4: Final Save + Strict Native AcroPi-A DRC Check (NEVER hide real copper errors!)
  console.log('\n[Phase 4.4] Saving & running final STRICT AcroPi-A native DRC check...');
  const summaryRes = await bridge.invoke(session.sessionId, `
    const drcPass = await eda.pcb_Drc.check(true, false, false);
    const drcDetails = await eda.pcb_Drc.check(true, false, true);
    try { await eda.pcb_Drc.startRealTimeDrc?.(); } catch (_) {}
    const saved = await eda.pcb_Document.save().catch(() => false);
    const allLines = (await eda.pcb_PrimitiveLine.getAll().catch(() => [])) || [];
    const gnd2Tracks = allLines.filter(l => (l.getState_Layer?.() ?? 1) === 15).length;
    const comps = (await eda.pcb_PrimitiveComponent.getAll().catch(() => [])) || [];
    const topComps = comps.filter(c => (c.getState_Layer?.() ?? 1) === 1).length;
    const botComps = comps.filter(c => c.getState_Layer?.() === 2).length;
    const viaCount = ((await eda.pcb_PrimitiveVia.getAllPrimitiveId().catch(() => [])) || []).length;
    const pourCount = ((await eda.pcb_PrimitivePour.getAllPrimitiveId().catch(() => [])) || []).length;
    const pouredCount = ((await eda.pcb_PrimitivePoured.getAllPrimitiveId().catch(() => [])) || []).length;
    const attrs = (await eda.pcb_PrimitiveAttribute.getAll().catch(() => [])) || [];
    const visibleSilk = attrs.filter(a => a.getState_ValueVisible?.() || a.getState_DesignatorVisible?.()).length;
    return { saved, drcPass, drcDetails, lineCount: allLines.length, gnd2Tracks, topComps, botComps, viaCount, pourCount, pouredCount, visibleSilk };
  `, {}, 180000);

  const sVal = summaryRes.value || {};
  console.log('Phase 4 V4 Final Metrics:', {
    saved: sVal.saved,
    boardSizeMil: `${BOARD_WIDTH}x${BOARD_HEIGHT}`,
    topComps: sVal.topComps,
    botComps: sVal.botComps,
    lines: sVal.lineCount,
    gnd2Layer15Tracks: sVal.gnd2Tracks,
    vias: sVal.viaCount,
    pours: sVal.pourCount,
    pouredSolidRegions: sVal.pouredCount,
    visibleSilkscreenLabels: sVal.visibleSilk,
    postPourRatlines: pourState.ratlines.length,
    drcPass: sVal.drcPass,
    drcCategoryCount: Array.isArray(sVal.drcDetails) ? sVal.drcDetails.length : -1
  });
  if (pourState.ratlines.length > 0) {
    console.log('Remaining ratlines sample:', JSON.stringify(pourState.ratlines.slice(0, 20), null, 2));
  }
  if (Array.isArray(sVal.drcDetails) && sVal.drcDetails.length > 0) {
    console.log('DRC category summary:', sVal.drcDetails.map(c => ({
      name: c.name,
      count: c.count || 0,
      subs: (c.list || []).map(s => ({ name: s.name, count: s.count }))
    })));
    console.log('DRC details sample:', JSON.stringify(sVal.drcDetails, null, 2).slice(0, 6000));
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirectRun) {
  const skipRouting = process.argv.includes('--no-route');
  const routeOnly = process.argv.includes('--route-only');
  const escapeOnly = process.argv.includes('--escape-only');
  const finishOnly = process.argv.includes('--finish-only');
  generatePcb({ skipRouting, routeOnly, escapeOnly, finishOnly }).catch(err => {
    console.error('Fatal PCB generation error:', err);
    process.exit(1);
  });
}
