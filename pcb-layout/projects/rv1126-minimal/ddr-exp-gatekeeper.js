import fs from 'fs';
import path from 'path';
import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { PcbCompiler } from '../../compiler/pcb-compiler.js';

const EXPECTED_PROJ_UUID = '551dae8fe88f4304a4cbaa3ec9480980';
const EXPECTED_PCB_NAME = 'PCB1';
const EXPECTED_BOARD_NAME = 'Board1';

const BOARD_WIDTH = 3400;
const BOARD_HEIGHT = 2440;
const BOARD_RADIUS = 95;
// AcroPi_B V1.3 8-Layer Stackup:
// 1=Top, 15=GND2, 16=SIG3, 17=VCC4, 18=GND5, 19=SIG6, 20=VCC7, 2=Bottom
const COPPER_LAYERS_8L = [1, 15, 16, 17, 18, 19, 20, 2];

const OUT_DIR = path.resolve('pcb-layout/test/ddr-exp');
const BRAIN_DIR = 'C:\\Users\\x4030\\.gemini\\antigravity\\brain\\f773e272-0d89-4b5a-ad2e-6c873f52a252';

const DDR_DIFF_PAIRS = [
  { name: 'DDR_CK_A', p: 'DDR_A4', n: 'DDR_A10' },
  { name: 'DDR_CK_B', p: 'DDR_CLKP', n: 'DDR_CLKN' },
  { name: 'DDR_DQS0', p: 'DDR_DQS0P', n: 'DDR_DQS0N' },
  { name: 'DDR_DQS1', p: 'DDR_DQS1P', n: 'DDR_DQS1N' },
  { name: 'DDR_DQS2', p: 'DDR_DQS2P', n: 'DDR_DQS2N' },
  { name: 'DDR_DQS3', p: 'DDR_DQS3P', n: 'DDR_DQS3N' }
];

const LPDDR4_BYTE_GROUPS = [
  {
    name: 'LPDDR4_DQA_00-07',
    shortName: 'Byte0',
    dqsNets: ['DDR_DQS0P', 'DDR_DQS0N'],
    nets: ['DDR_DQ0', 'DDR_DQ1', 'DDR_DQ2', 'DDR_DQ3', 'DDR_DQ4', 'DDR_DQ5', 'DDR_DQ6', 'DDR_DQ7', 'DDR_DM0', 'DDR_DQS0P', 'DDR_DQS0N']
  },
  {
    name: 'LPDDR4_DQA_08-15',
    shortName: 'Byte1',
    dqsNets: ['DDR_DQS1P', 'DDR_DQS1N'],
    nets: ['DDR_DQ8', 'DDR_DQ9', 'DDR_DQ10', 'DDR_DQ11', 'DDR_DQ12', 'DDR_DQ13', 'DDR_DQ14', 'DDR_DQ15', 'DDR_DM1', 'DDR_DQS1P', 'DDR_DQS1N']
  },
  {
    name: 'LPDDR4_DQB_00-07',
    shortName: 'Byte2',
    dqsNets: ['DDR_DQS2P', 'DDR_DQS2N'],
    nets: ['DDR_DQ16', 'DDR_DQ17', 'DDR_DQ18', 'DDR_DQ19', 'DDR_DQ20', 'DDR_DQ21', 'DDR_DQ22', 'DDR_DQ23', 'DDR_DM2', 'DDR_DQS2P', 'DDR_DQS2N']
  },
  {
    name: 'LPDDR4_DQB_08-15',
    shortName: 'Byte3',
    dqsNets: ['DDR_DQS3P', 'DDR_DQS3N'],
    nets: ['DDR_DQ24', 'DDR_DQ25', 'DDR_DQ26', 'DDR_DQ27', 'DDR_DQ28', 'DDR_DQ29', 'DDR_DQ30', 'DDR_DQ31', 'DDR_DM3', 'DDR_DQS3P', 'DDR_DQS3N']
  }
];

const EQUAL_LENGTH_GROUPS = [
  ...LPDDR4_BYTE_GROUPS,
  {
    name: 'DDR_ADDR_CTRL',
    shortName: 'AddrCtrl',
    nets: [
      'DDR_A0', 'DDR_A1', 'DDR_A2', 'DDR_A3', 'DDR_A4', 'DDR_A5', 'DDR_A6', 'DDR_A7',
      'DDR_A8', 'DDR_A9', 'DDR_A10', 'DDR_A11', 'DDR_A12', 'DDR_A13', 'DDR_A14', 'DDR_A15', 'DDR_A16',
      'DDR_BA0', 'DDR_BA1', 'DDR_BG0', 'DDR_ACTN', 'DDR_CKE', 'DDR_CS0N', 'DDR_ODT0', 'DDR_RESETN'
    ]
  }
];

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

// Exact AcroPi_B V1.3 8-Layer Production DRC Rules (from test/ddr-exp/acropi-b-reference.json)
const ACROPI_B_8L_DRC_SRC = `
  async function applyAcroPiB8LayerDrcRules() {
    const layersOk = await eda.pcb_Layer.setTheNumberOfCopperLayers(8);
    for (const [lid, lname] of [
      [15, 'GND2'],
      [16, 'SIG3'],
      [17, 'VCC4'],
      [18, 'GND5'],
      [19, 'SIG6'],
      [20, 'VCC7']
    ]) {
      await eda.pcb_Layer.modifyLayer(lid, { name: lname }).catch(() => false);
    }

    const curRule = await eda.pcb_Drc.getCurrentRuleConfiguration();
    const cfg = curRule?.config ? JSON.parse(JSON.stringify(curRule.config)) : null;
    if (!cfg) return { ok: false, reason: 'No curRule.config' };

    const refSpacing = [
      [0.0889],
      [0.1016, 0.1016],
      [0.1016, 0.1016, 0.1016],
      [0.1016, 0.1016, 0.1016, 0.1016],
      [0.1016, 0.1016, 0.1016, 0.1016, 0.1016],
      [0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.1016],
      [0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.1016],
      [0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127],
      [0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127],
      [0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127],
      [0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127, 0.127],
      [0.2032, 0.2032, 0.2032, 0.2032, 0.2032, 0.2032, 0.2032, 0.127, 0.2032, 0.2032, 0.2032],
      [0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.1016, 0.127, 0.127, 0.127, 0.127, 0.2032]
    ];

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
              const rr = Math.max(r, c);
              const cc = Math.min(r, c);
              if (refSpacing[rr] && typeof refSpacing[rr][cc] === 'number') {
                content[r][c] = refSpacing[rr][cc];
              } else if (r === 11 || c === 11) {
                content[r][c] = 0.2032;
              } else if (r === 7 || c === 7) {
                content[r][c] = 0.127;
              } else {
                content[r][c] = 0.1016;
              }
            }
          }
        }
      }
      if (safeTbl.copperThickness2oz) {
        safeTbl.copperThickness2oz.isSetDefault = false;
      }
    }

    if (cfg?.Spacing?.['Other Spacing']?.otherClearance?.form) {
      const oForm = cfg.Spacing['Other Spacing'].otherClearance.form;
      oForm.device2device = 0.200;
      oForm.thru2Smd = 0.250;
      oForm.hole2Hole = 0.250; // AcroPi_B 8L 6/10 mil micro-via compatible
    }

    const trackSec = cfg?.Physics?.Track;
    if (trackSec) {
      for (const tk of Object.keys(trackSec)) {
        const d1 = trackSec[tk]?.form?.data?.['1'];
        if (d1) {
          d1.minValue = 0.0889;     // 3.5 mil (AcroPi_B)
          d1.defaultValue = 0.1016; // 4.0 mil
        }
        const f = trackSec[tk]?.form;
        if (f && 'strokeWidthMin' in f) {
          f.strokeWidthMin = 0.0889;
          f.strokeWidthDefault = 0.1016;
        }
      }
    }

    const dpForm = cfg?.Physics?.['Differential Pair']?.differentialPair?.form;
    if (dpForm) {
      if (dpForm.strokeWidthTables?.data?.['1']) {
        dpForm.strokeWidthTables.data['1'].minValue = 0.0889;
        dpForm.strokeWidthTables.data['1'].defaultValue = 0.1016;
      }
      if (dpForm.diffPairSpacingTables?.data?.['1']) {
        dpForm.diffPairSpacingTables.data['1'].minValue = 0.0889;
        dpForm.diffPairSpacingTables.data['1'].defaultValue = 0.1016;
      }
      dpForm.differentailPairLenTolerMax = 0.254;
    }

    const viaForm = cfg?.Physics?.['Via Size']?.viaSize?.form;
    if (viaForm) {
      viaForm.viaInnerdiameterMin = 0.15;     // 5.91 mil (6 mil)
      viaForm.viaOuterdiameterMin = 0.25;     // 9.84 mil (10 mil — AcroPi_B 6/10 mil!)
      viaForm.viaInnerdiameterDefault = 0.15;
      viaForm.viaOuterdiameterDefault = 0.25;
    }

    const czForm = cfg?.Plane?.['Copper Zone']?.copperRegion?.form;
    if (czForm) {
      if (czForm.singleLayerPadModel?.data?.['1']) {
        czForm.singleLayerPadModel.data['1'].connectMode = 1;
        czForm.singleLayerPadModel.data['1'].lineClearance = 0.127;
        czForm.singleLayerPadModel.data['1'].lineWidth = 0.127;
      }
      if (czForm.multiLayerPadModel?.data?.['1']) {
        czForm.multiLayerPadModel.data['1'].connectMode = 1;
        czForm.multiLayerPadModel.data['1'].lineClearance = 0.127;
        czForm.multiLayerPadModel.data['1'].lineWidth = 0.127;
      }
    }
    if (cfg?.Plane?.['Plane Zone']?.innerPlane?.form?.data?.['1']) {
      cfg.Plane['Plane Zone'].innerPlane.form.data['1'].lineClearance = 0.127;
    }

    const smForm = cfg?.Expansion?.['Solder Mask Expansion']?.solderMaskExpansion?.form;
    if (smForm) {
      smForm.padToplayerExpansion = 0.050;
      smForm.padBottomlayerExpansion = 0.050;
    }

    const applied = await eda.pcb_Drc.overwriteCurrentRuleConfiguration(cfg);

    const curNetRules = await eda.pcb_Drc.getNetRules().catch(() => null);
    if (Array.isArray(curNetRules)) {
      const resetEntry = (entry) => {
        if (!entry || typeof entry !== 'object') return;
        if (entry.type === 'net' && entry['Safe Spacing'] && entry['Safe Spacing'] !== 'default') {
          entry['Safe Spacing'] = 'default';
        }
        if (Array.isArray(entry.sub)) {
          for (const ch of entry.sub) resetEntry(ch);
        }
      };
      for (const nr of curNetRules) resetEntry(nr);
      await eda.pcb_Drc.overwriteNetRules(curNetRules).catch(() => false);
    }

    try { await eda.pcb_Drc.startRealTimeDrc?.(); } catch (_) {}

    const verifyCfg = await eda.pcb_Drc.getCurrentRuleConfiguration();
    const okVerify =
      verifyCfg?.config?.Spacing?.['Safe Spacing']?.copperThickness1oz?.status === 1 &&
      (verifyCfg?.config?.Spacing?.['Other Spacing']?.otherClearance?.form?.device2device ?? 0) >= 0.19 &&
      (verifyCfg?.config?.Spacing?.['Other Spacing']?.otherClearance?.form?.hole2Hole ?? 0) >= 0.24 &&
      (verifyCfg?.config?.Physics?.['Via Size']?.viaSize?.form?.viaOuterdiameterMin ?? 0) >= 0.245;

    return { ok: Boolean(layersOk && applied && okVerify), layersOk, applied, okVerify };
  }
`;

function ensureDirs() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(BRAIN_DIR, { recursive: true });
}

function saveShot(filename, base64) {
  const buf = Buffer.from(base64, 'base64');
  const repoPath = path.join(OUT_DIR, filename);
  const brainPath = path.join(BRAIN_DIR, filename);
  fs.writeFileSync(repoPath, buf);
  fs.writeFileSync(brainPath, buf);
  return { repoPath, brainPath, bytes: buf.length };
}

/**
 * STRICT SAFETY GUARD: NEVER touch AcroPi_B or any other open EasyEDA window!
 * Strictly selects ONLY the alive session whose title includes 'RV1126' and does NOT include 'AcroPi'.
 */
async function getRv1126Session(bridge) {
  const sessions = await bridge.listSessions();
  const matches = sessions.filter(
    s => s.status === 'alive' && String(s.title || '').includes('RV1126') && !String(s.title || '').includes('AcroPi')
  );
  if (matches.length === 0) {
    throw new Error('SAFETY ABORT: No alive RV1126 EasyEDA session found! Available sessions: ' + JSON.stringify(sessions));
  }
  return matches[0];
}

async function activateBoardPcb(bridge, sessionId) {
  const res = await bridge.invoke(sessionId, `
    ${MODAL_DISMISSER_SRC}
    clickVisibleConfirmModals();

    const curProj = await eda.dmt_Project.getCurrentProjectInfo().catch(() => null);
    if (!curProj || curProj.uuid !== ${JSON.stringify(EXPECTED_PROJ_UUID)}) {
      throw new Error('SAFETY ABORT: Active project UUID mismatch! Expected ' + ${JSON.stringify(EXPECTED_PROJ_UUID)} + ', got ' + JSON.stringify(curProj));
    }

    const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
    const targetPcb = (pcbs || []).find(
      p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)} && p.name === ${JSON.stringify(EXPECTED_PCB_NAME)}
    ) || (pcbs || []).find(p => p && p.parentBoardName === ${JSON.stringify(EXPECTED_BOARD_NAME)});
    if (!targetPcb) {
      throw new Error('Cannot find Board1 PCB in RV1126 project: ' + JSON.stringify(pcbs));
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
      throw new Error('Failed to activate target Board1 PCB! cur=' + JSON.stringify(cur));
    }
    return { proj: { uuid: curProj.uuid, name: curProj.name }, pcb: cur, tabId };
  `, {}, 60000);

  if (!res.ok || !res.value) {
    throw new Error('activateBoardPcb failed: ' + JSON.stringify(res.error || res));
  }
  return res.value;
}

function isDdrSignalNet(net) {
  if (!net) return false;
  if (/^(GND|VCC|VDD|VIN|USB_VBUS|PMIC_|LPDDR4_ZQ|DDR_VREF)/.test(net)) return false;
  return net.startsWith('DDR_');
}

function countSegmentCrossings(segs) {
  const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
  let cross = 0;
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j];
      if (a.net === b.net) continue;
      if (
        ccw(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2) !== ccw(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2) &&
        ccw(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1) !== ccw(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2)
      ) {
        cross++;
      }
    }
  }
  return cross;
}

function buildZeroPads(c) {
  const cx = c.x || 0;
  const cy = c.y || 0;
  const rot = c.rot || 0;
  const curLayer = c.layer || 1;
  return (c.padList || []).map(p => {
    const dx = (p.x ?? cx) - cx;
    const dy = (p.y ?? cy) - cy;
    const unrot = PcbCompiler.toZeroRotationLocal(dx, dy, rot);
    return {
      dx0: unrot.dx0,
      dy0: curLayer === 2 ? -unrot.dy0 : unrot.dy0,
      net: p.net || '',
      pNum: p.pNum
    };
  });
}

function buildZeroBBox(c) {
  const cx = c.x || 0;
  const cy = c.y || 0;
  const rot = c.rot || 0;
  const curLayer = c.layer || 1;
  if (c.realBBox) {
    const relCur = {
      minDx: c.realBBox.minX - cx,
      maxDx: c.realBBox.maxX - cx,
      minDy: c.realBBox.minY - cy,
      maxDy: c.realBBox.maxY - cy
    };
    const relRot0 = PcbCompiler.rotateRelativeBBox(relCur, (360 - rot) % 360);
    return curLayer === 2
      ? { minDx: relRot0.minDx, maxDx: relRot0.maxDx, minDy: -relRot0.maxDy, maxDy: -relRot0.minDy }
      : relRot0;
  }
  return { minDx: -250, maxDx: 250, minDy: -250, maxDy: 250 };
}

export async function runReset({ importChanges = false } = {}) {
  ensureDirs();
  const bridge = new LcedaBridge();
  const session = await getRv1126Session(bridge);
  console.log(`[gatekeeper --reset] Verified RV1126 session ${session.sessionId} (${session.title})`);

  const act = await activateBoardPcb(bridge, session.sessionId);
  console.log(`[gatekeeper --reset] Verified project ${act.proj.uuid} -> ${act.pcb.name} (${act.pcb.uuid})`);

  // Step 1: Optionally import schematic changes (Pin-Swap sync), clear all routes/vias/pours/old outline; upgrade to AcroPi_B V1.3 8L stackup + DRC; rebuild outline
  const step1 = await bridge.invoke(session.sessionId, `
    ${MODAL_DISMISSER_SRC}
    ${ACROPI_B_8L_DRC_SRC}
    const timer = setInterval(clickVisibleConfirmModals, 300);
    try {
      clickVisibleConfirmModals();
      let imported = null;
      if (${JSON.stringify(Boolean(importChanges))}) {
        imported = await eda.pcb_Document.importChanges(undefined, true);
        await new Promise(r => setTimeout(r, 1200));
        clickVisibleConfirmModals();
      }
      const deletedCounts = {};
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
        deletedCounts[apiName] = ids.length;
        if (ids.length > 0 && typeof api.delete === 'function') {
          await api.delete(ids).catch(async () => {
            for (const id of ids) await api.delete(id).catch(() => {});
          });
        }
      }

      const ruleRes = await applyAcroPiB8LayerDrcRules();

      const outlineSrc = ['R', 0, ${BOARD_HEIGHT}, ${BOARD_WIDTH}, ${BOARD_HEIGHT}, 0, ${BOARD_RADIUS}];
      const outlinePoly = eda.pcb_MathPolygon.createPolygon(outlineSrc);
      const outlinePrim = await eda.pcb_PrimitivePolyline.create('', 11, outlinePoly, 10, false);
      const outlineId = outlinePrim?.getState_PrimitiveId?.() || outlinePrim?.primitiveId;
      const outlineBBox = outlineId ? await eda.pcb_Primitive.getPrimitivesBBox([outlineId]) : null;

      // Hide detached attributes so getPrimitivesBBox returns true physical package bounds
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
        const des = c.getState_Designator() || '';
        const name = c.getState_Name() || '';
        const layer = c.getState_Layer() || 1;
        const x = c.getState_X();
        const y = c.getState_Y();
        const rot = c.getState_Rotation() || 0;
        const realBBox = await eda.pcb_Primitive.getPrimitivesBBox([id]).catch(() => null);
        const pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)) || [];
        const padList = pads.map(p => {
          const net = (p.getState_Net?.() || '').trim();
          if (net) allNets.add(net);
          return {
            pNum: String(p.getState_PadNumber?.() || ''),
            x: p.getState_X?.(),
            y: p.getState_Y?.(),
            net,
            pad: p.getState_Pad?.(),
            rot: p.getState_Rotation?.() || 0,
            layer: p.getState_Layer?.() ?? layer
          };
        });
        compData.push({ id, des, name, layer, x, y, rot, realBBox, padList });
      }

      const allNetArr = [...allNets];
      await eda.pcb_Drc.createNetClass('DDR_LPDDR4', allNetArr.filter(n => n.startsWith('DDR_'))).catch(() => false);
      for (const dp of ${JSON.stringify(DDR_DIFF_PAIRS)}) {
        if (allNets.has(dp.p) && allNets.has(dp.n)) {
          await eda.pcb_Drc.createDifferentialPair(dp.name, dp.p, dp.n).catch(() => false);
        }
      }
      for (const eg of ${JSON.stringify(EQUAL_LENGTH_GROUPS)}) {
        const validNets = eg.nets.filter(n => allNets.has(n));
        if (validNets.length >= 2) {
          await eda.pcb_Drc.createEqualLengthNetGroup(eg.name, validNets).catch(() => false);
        }
      }

      return { ok: Boolean(ruleRes.ok), imported, deletedCounts, ruleRes, outlineBBox, compCount: comps.length, compData };
    } finally {
      clearInterval(timer);
    }
  `, {}, 180000);

  if (!step1.ok || !step1.value?.ok) {
    throw new Error('Step 1 reset failed: ' + JSON.stringify(step1.value || step1.error || step1));
  }
  const s1 = step1.value;
  console.log('[gatekeeper --reset] Cleared:', s1.deletedCounts, 'ruleRes:', s1.ruleRes, 'comps:', s1.compCount);

  // Step 2: Compact golden placement U1 (rot=0) + U19 (rot=0 landscape, ~155 mil edge gap)
  const u1Raw = s1.compData.find(c => c.des === 'U1');
  const u19Raw = s1.compData.find(c => c.des === 'U19');
  if (!u1Raw || !u19Raw) {
    throw new Error('Missing U1 or U19 on PCB!');
  }

  const u1ZeroPads = buildZeroPads(u1Raw);
  const u19ZeroPads = buildZeroPads(u19Raw);
  const u1Box0 = buildZeroBBox(u1Raw);
  const u19Box0 = buildZeroBBox(u19Raw);

  const u1DdrNets = new Set(u1ZeroPads.map(p => p.net).filter(isDdrSignalNet));
  const u19DdrNets = new Set(u19ZeroPads.map(p => p.net).filter(isDdrSignalNet));
  const sharedDdrNets = [...u1DdrNets].filter(n => u19DdrNets.has(n)).sort();
  console.log(`[gatekeeper --reset] Shared U1<->U19 DDR signal nets: ${sharedDdrNets.length}`);

  const u1Pos = { x: 1700, y: 1680, rot: 0, layer: 1 };
  const u1BoxW = PcbCompiler.transformRelativeBBox(u1Box0, u1Pos.rot, 1);
  const u1MinY = u1Pos.y + u1BoxW.minDy;

  const u1PadByNet = {};
  let sumU1DdrX = 0, cntU1Ddr = 0;
  for (const p of u1ZeroPads) {
    if (!sharedDdrNets.includes(p.net)) continue;
    const w = PcbCompiler.localToWorldOffset(p.dx0, p.dy0, u1Pos.rot, 1);
    const wx = u1Pos.x + w.dx;
    const wy = u1Pos.y + w.dy;
    u1PadByNet[p.net] = { x: wx, y: wy };
    sumU1DdrX += wx;
    cntU1Ddr++;
  }
  const u1DdrCenterX = cntU1Ddr > 0 ? sumU1DdrX / cntU1Ddr : u1Pos.x;

  const TARGET_GAP_MIL = 155; // AcroPi_B compact target: 150~160 mil edge gap
  const b19 = PcbCompiler.transformRelativeBBox(u19Box0, 0, 1);
  const y19 = Math.round(u1MinY - TARGET_GAP_MIL - b19.maxDy);
  let sum19Dx = 0, cnt19 = 0;
  for (const p of u19ZeroPads) {
    if (!sharedDdrNets.includes(p.net)) continue;
    const w = PcbCompiler.localToWorldOffset(p.dx0, p.dy0, 0, 1);
    sum19Dx += w.dx;
    cnt19++;
  }
  const x19 = Math.round(u1DdrCenterX - (cnt19 > 0 ? sum19Dx / cnt19 : 0));
  const u19Pos = { x: x19, y: y19, rot: 0, layer: 1 };

  const others = s1.compData
    .filter(c => c.des !== 'U1' && c.des !== 'U19')
    .sort((a, b) => a.des.localeCompare(b.des));

  const placeItems = [
    { id: u1Raw.id, des: 'U1', x: u1Pos.x, y: u1Pos.y, rot: u1Pos.rot, layer: 1 },
    { id: u19Raw.id, des: 'U19', x: u19Pos.x, y: u19Pos.y, rot: u19Pos.rot, layer: 1 }
  ];

  // Park non-experiment components outside board with generous 700x650 mil spacing (0 overlap!)
  const COLS = 10, START_X = 4000, START_Y = 250, PITCH_X = 700, PITCH_Y = 650;
  others.forEach((c, idx) => {
    placeItems.push({
      id: c.id,
      des: c.des,
      x: START_X + (idx % COLS) * PITCH_X,
      y: START_Y + Math.floor(idx / COLS) * PITCH_Y,
      rot: 0,
      layer: 1
    });
  });

  // Step 3: Apply placements, save, export clean snapshot & screenshot
  const step3 = await bridge.invoke(session.sessionId, `
    ${MODAL_DISMISSER_SRC}
    const timer = setInterval(clickVisibleConfirmModals, 300);
    try {
      const items = ${JSON.stringify(placeItems)};
      for (const it of items) {
        await eda.pcb_PrimitiveComponent.modify(it.id, {
          layer: it.layer,
          x: it.x,
          y: it.y,
          rotation: it.rot
        });
      }

      const allAttrs = (await eda.pcb_PrimitiveAttribute.getAll().catch(() => [])) || [];
      const u1Id = ${JSON.stringify(u1Raw.id)};
      const u19Id = ${JSON.stringify(u19Raw.id)};
      for (const a of allAttrs) {
        const aid = a.getState_PrimitiveId();
        const parentId = a.getState_PrimitiveParentId?.() || a.getState_ParentPrimitiveId?.() || String(aid).replace(/e\\d+$/i, '');
        const txt = String(a.getState_Text?.() || a.getState_Value?.() || '');
        const pName = String(a.getState_PropertyName?.() || a.getState_Key?.() || '');
        const isDes = pName.toLowerCase().includes('designator') || txt === 'U1' || txt === 'U19';
        if ((parentId === u1Id || parentId === u19Id) && isDes) {
          const isU1 = parentId === u1Id;
          await eda.pcb_PrimitiveAttribute.modify(aid, {
            layer: 3,
            mirror: false,
            x: isU1 ? ${u1Pos.x - 40} : ${u19Pos.x - 45},
            y: isU1 ? ${u1Pos.y + 330} : ${u19Pos.y - 255},
            fontSize: 36,
            lineWidth: 5,
            rotation: 0,
            designatorVisible: true,
            valueVisible: true
          }).catch(() => {});
        } else {
          await eda.pcb_PrimitiveAttribute.modify(aid, {
            valueVisible: false,
            designatorVisible: false
          }).catch(() => {});
        }
      }

      const saved = await eda.pcb_Document.save();
      clickVisibleConfirmModals();

      await eda.pcb_Document.startCalculatingRatline().catch(() => {});
      await new Promise(r => setTimeout(r, 1000));
      const ratlines = [];
      let cursor = undefined;
      for (let page = 0; page < 60; page++) {
        const r = await eda.pcb_Document.getRatlines(cursor ? { cursor } : undefined);
        if (r && Array.isArray(r.items)) ratlines.push(...r.items);
        if (!r || !r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }

      const comps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const targetComps = {};
      const pads = [];
      for (const c of comps) {
        const des = c.getState_Designator() || '';
        if (des !== 'U1' && des !== 'U19') continue;
        const cid = c.getState_PrimitiveId();
        const cLayer = c.getState_Layer() || 1;
        const cx = c.getState_X();
        const cy = c.getState_Y();
        const crot = c.getState_Rotation() || 0;
        const bbox = await eda.pcb_Primitive.getPrimitivesBBox([cid]).catch(() => null);
        const cPads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(cid)) || [];
        targetComps[des] = { id: cid, des, x: cx, y: cy, rot: crot, layer: cLayer, bbox, padCount: cPads.length };
        for (const p of cPads) {
          const shape = p.getState_Pad?.() || ['ELLIPSE', 14, 14];
          const holeArr = p.getState_Hole?.();
          const pLayer = p.getState_Layer?.() ?? cLayer;
          const isTH = pLayer === 12 || (Array.isArray(holeArr) && Number(holeArr[1] || 0) > 0);
          const holeRad = Array.isArray(holeArr) ? Number(holeArr[1] || 0) / 2 : 0;
          const pw = Number(shape[1] || 14);
          const ph = Number(shape[2] || pw);
          pads.push({
            id: p.getState_PrimitiveId?.(),
            des,
            pNum: String(p.getState_PadNumber?.() || ''),
            net: (p.getState_Net?.() || '').trim(),
            layer: pLayer,
            x: p.getState_X(),
            y: p.getState_Y(),
            pw,
            ph,
            rot: p.getState_Rotation?.() || 0,
            shape: String(shape[0] || 'ELLIPSE'),
            isTH,
            holeRad
          });
        }
      }

      const layers = (await eda.pcb_Layer.getAllLayers()) || [];
      const copperLayers = layers
        .filter(l => l.type === 'SIGNAL' && l.layerStatus !== 0)
        .map(l => ({ id: l.id, name: l.name }));

      await eda.pcb_Layer.setInactiveLayerTransparency(1).catch(() => {});
      await eda.pcb_Layer.selectLayer(1).catch(() => {});
      await eda.pcb_Layer.setLayerVisible([1, 2, 3, 4, 11, 12, 15, 16, 17, 18, 19, 20], false).catch(() => {});
      await eda.pcb_SelectControl.clearSelected().catch(() => {});
      await eda.pcb_SelectControl.doSelectPrimitives([u1Id, u19Id]).catch(() => {});
      await eda.dmt_EditorControl.zoomToSelectedPrimitives().catch(() => {});
      await eda.pcb_SelectControl.clearSelected().catch(() => {});
      await new Promise(r => setTimeout(r, 800));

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
      const cleanImgB64 = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      return { ok: true, saved, targetComps, pads, ratlines, copperLayers, cleanImgB64 };
    } finally {
      clearInterval(timer);
    }
  `, {}, 180000);

  if (!step3.ok || !step3.value?.ok) {
    throw new Error('Step 3 placement & snapshot failed: ' + JSON.stringify(step3.value || step3.error || step3));
  }
  const s3 = step3.value;

  const u1Info = s3.targetComps.U1;
  const u19Info = s3.targetComps.U19;
  const u1Pads = s3.pads.filter(p => p.des === 'U1');
  const u19Pads = s3.pads.filter(p => p.des === 'U19');
  const u1PadMinY = Math.min(...u1Pads.map(p => p.y));
  const u19PadMaxY = Math.max(...u19Pads.map(p => p.y));
  const padGapMil = Math.round((u1PadMinY - u19PadMaxY) * 100) / 100;
  const bboxGapMil = (u1Info.bbox && u19Info.bbox)
    ? Math.round((u1Info.bbox.minY - u19Info.bbox.maxY) * 100) / 100
    : padGapMil;

  const sharedSet = new Set(sharedDdrNets);
  const ddrRatlines = (s3.ratlines || []).filter(r => sharedSet.has((r.net || '').trim()));

  const byteNetSet = new Set(LPDDR4_BYTE_GROUPS.flatMap(g => g.nets));
  const addrCtrlNets = sharedDdrNets.filter(n => !byteNetSet.has(n));

  const snapshot = {
    generatedAt: new Date().toISOString(),
    projectUuid: EXPECTED_PROJ_UUID,
    pcbUuid: act.pcb.uuid,
    pcbName: act.pcb.name,
    board: {
      width: BOARD_WIDTH,
      height: BOARD_HEIGHT,
      radius: BOARD_RADIUS,
      outlineBBox: s1.outlineBBox
    },
    stackup: s3.copperLayers,
    drcRules: {
      profile: 'AcroPi_B V1.3 8L Production',
      copperThickness1ozStatus: 1,
      trackToTrackMm: 0.0889,
      trackToPadMm: 0.1016,
      trackToViaMm: 0.1016,
      viaToViaMm: 0.1016,
      padToViaMm: 0.1016,
      holeToCopperMm: 0.1016,
      holeToHoleMm: 0.250,
      boardOutlineClrMm: 0.2032,
      viaMinHoleMm: 0.15,
      viaMinDiaMm: 0.25,
      viaNominalMil: '6/10'
    },
    u1: u1Info,
    u19: u19Info,
    u1ToU19BboxGapMil: bboxGapMil,
    u1ToU19PadGapMil: padGapMil,
    parkedComponentCount: others.length,
    ddrSignalNetCount: sharedDdrNets.length,
    ddrSignalNets: sharedDdrNets,
    diffPairs: DDR_DIFF_PAIRS,
    byteGroups: LPDDR4_BYTE_GROUPS,
    addrCtrlNets,
    pads: s3.pads,
    ddrRatlines
  };

  const snapPath = path.join(OUT_DIR, 'board-state-clean.json');
  fs.writeFileSync(snapPath, JSON.stringify(snapshot, null, 2));
  console.log(`[gatekeeper --reset] Wrote 8L AcroPi_B snapshot: ${snapPath} (${s3.pads.length} pads, ${sharedDdrNets.length} DDR nets)`);

  let shotInfo = null;
  if (s3.cleanImgB64) {
    shotInfo = saveShot('01-clean-u1-u19.png', s3.cleanImgB64);
    console.log(`[gatekeeper --reset] Saved screenshot: ${shotInfo.repoPath} (${shotInfo.bytes} bytes)`);
  }

  console.log('\n=== RESET SUMMARY (AcroPi_B V1.3 8L) ===');
  console.log(JSON.stringify({
    stackup: s3.copperLayers,
    u1: { x: u1Info.x, y: u1Info.y, rot: u1Info.rot, layer: u1Info.layer, bbox: u1Info.bbox },
    u19: { x: u19Info.x, y: u19Info.y, rot: u19Info.rot, layer: u19Info.layer, bbox: u19Info.bbox },
    bboxGapMil,
    padGapMil,
    parkedComponents: others.length,
    ddrSignalNetCount: sharedDdrNets.length,
    ddrRatlinesCount: ddrRatlines.length,
    diffPairs: DDR_DIFF_PAIRS.map(d => `${d.name}(${d.p}/${d.n})`),
    snapshotPath: snapPath,
    screenshotBrainPath: shotInfo?.brainPath || null
  }, null, 2));
}

export async function runCommit(patchPathArg, { recheckOnly = false } = {}) {
  ensureDirs();
  const patchPath = path.resolve(patchPathArg || 'pcb-layout/test/ddr-exp/ddr-route-patch.json');
  let lines = [], vias = [];
  if (!recheckOnly) {
    if (!fs.existsSync(patchPath)) {
      throw new Error(`Patch file not found: ${patchPath}`);
    }
    const patch = JSON.parse(fs.readFileSync(patchPath, 'utf8'));
    lines = Array.isArray(patch.lines) ? patch.lines : [];
    vias = Array.isArray(patch.vias) ? patch.vias : [];
    console.log(`[gatekeeper --commit] Loaded patch ${patchPath}: ${lines.length} lines, ${vias.length} vias`);
  } else {
    console.log('[gatekeeper --recheck] Re-running 8L DRC & re-capturing 5 layered screenshots...');
  }

  const bridge = new LcedaBridge();
  const session = await getRv1126Session(bridge);
  console.log(`[gatekeeper --commit] Verified RV1126 session ${session.sessionId} (${session.title})`);

  const act = await activateBoardPcb(bridge, session.sessionId);
  console.log(`[gatekeeper --commit] Verified project ${act.proj.uuid} -> ${act.pcb.name} (${act.pcb.uuid})`);

  let viasCreated = 0, viaFailed = 0, linesCreated = 0, lineFailed = 0;

  if (!recheckOnly) {
    const clrRes = await bridge.invoke(session.sessionId, `
      ${MODAL_DISMISSER_SRC}
      const timer = setInterval(clickVisibleConfirmModals, 300);
      try {
        const deleted = {};
        for (const apiName of ['pcb_PrimitiveVia', 'pcb_PrimitiveLine', 'pcb_PrimitiveArc']) {
          const api = eda[apiName];
          if (!api || typeof api.getAllPrimitiveId !== 'function') continue;
          const rawIds = (await api.getAllPrimitiveId().catch(() => [])) || [];
          const ids = rawIds.filter(id => !(/^[0-9a-f]{16}e\\d+$/i.test(String(id))));
          deleted[apiName] = ids.length;
          if (ids.length > 0 && typeof api.delete === 'function') {
            await api.delete(ids).catch(async () => {
              for (const id of ids) await api.delete(id).catch(() => {});
            });
          }
        }
        return { ok: true, deleted };
      } finally {
        clearInterval(timer);
      }
    `, {}, 90000);
    if (!clrRes.ok || !clrRes.value?.ok) {
      throw new Error('Clear old routes failed: ' + JSON.stringify(clrRes.error || clrRes));
    }
    console.log('[gatekeeper --commit] Cleared old routes:', clrRes.value.deleted);

    const r2 = v => Math.round(Number(v) * 100) / 100;
    const CHUNK = 400;

    for (let i = 0; i < vias.length; i += CHUNK) {
      const slice = vias.slice(i, i + CHUNK).map(v => [
        String(v.net || ''),
        r2(v.x),
        r2(v.y),
        r2(v.hole ?? v.holeDiameter ?? 5.91),
        r2(v.dia ?? v.diameter ?? 10.0)
      ]);
      const r = await bridge.invoke(session.sessionId, `
        let ok = 0, fail = 0;
        for (const [net, x, y, h, d] of ${JSON.stringify(slice)}) {
          const pv = await eda.pcb_PrimitiveVia.create(net, x, y, h, d, 0, null, null, false).catch(() => null);
          if (pv) ok++; else fail++;
        }
        return { ok, fail };
      `, {}, 120000);
      viasCreated += r.value?.ok || 0;
      viaFailed += r.value?.fail || 0;
    }

    for (let i = 0; i < lines.length; i += CHUNK) {
      const slice = lines.slice(i, i + CHUNK).map(l => [
        String(l.net || ''),
        Number(l.layer ?? 1),
        r2(l.sx ?? l.x1),
        r2(l.sy ?? l.y1),
        r2(l.ex ?? l.x2),
        r2(l.ey ?? l.y2),
        r2(l.w ?? l.width ?? 4.0)
      ]);
      const r = await bridge.invoke(session.sessionId, `
        let ok = 0, fail = 0;
        for (const [net, lay, x1, y1, x2, y2, w] of ${JSON.stringify(slice)}) {
          if (Math.hypot(x2 - x1, y2 - y1) < 0.15) continue;
          const pl = await eda.pcb_PrimitiveLine.create(net, lay, x1, y1, x2, y2, w, false).catch(() => null);
          if (pl) ok++; else fail++;
        }
        return { ok, fail };
      `, {}, 120000);
      linesCreated += r.value?.ok || 0;
      lineFailed += r.value?.fail || 0;
    }
    console.log(`[gatekeeper --commit] Committed vias=${viasCreated} (fail=${viaFailed}), lines=${linesCreated} (fail=${lineFailed})`);
  }

  // Step 3: Save, run native DRC, compute 8L metrics, capture 5 HD screenshots
  const auditRes = await bridge.invoke(session.sessionId, `
    ${MODAL_DISMISSER_SRC}
    const timer = setInterval(clickVisibleConfirmModals, 300);
    try {
      const saved = await eda.pcb_Document.save().catch(() => false);
      clickVisibleConfirmModals();

      await eda.pcb_Document.startCalculatingRatline().catch(() => {});
      await new Promise(r => setTimeout(r, 1200));
      const ratlines = [];
      let cursor = undefined;
      for (let page = 0; page < 60; page++) {
        const r = await eda.pcb_Document.getRatlines(cursor ? { cursor } : undefined);
        if (r && Array.isArray(r.items)) ratlines.push(...r.items);
        if (!r || !r.hasMore || !r.nextCursor) break;
        cursor = r.nextCursor;
      }

      const drcPass = await eda.pcb_Drc.check(true, false, false);
      const drcDetails = await eda.pcb_Drc.check(true, false, true);

      const curRule = await eda.pcb_Drc.getCurrentRuleConfiguration();
      const ss1oz = curRule?.config?.Spacing?.['Safe Spacing']?.copperThickness1oz;
      const ssMat = ss1oz?.tables?.['1']?.content || [];
      const otherForm = curRule?.config?.Spacing?.['Other Spacing']?.otherClearance?.form || {};
      const viaForm = curRule?.config?.Physics?.['Via Size']?.viaSize?.form || {};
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
        viaInnerdiameterMinMm: viaForm.viaInnerdiameterMin ?? -1
      };

      const lineObjs = (await eda.pcb_PrimitiveLine.getAll().catch(() => [])) || [];
      const viaObjs = (await eda.pcb_PrimitiveVia.getAll().catch(() => [])) || [];

      const tracksByLayer = {};
      const lenByNet = {};
      const layersByNet = {};
      const viaCountByNet = {};
      let non45DiagCount = 0;
      const epMap = new Map();

      for (const l of lineObjs) {
        const net = (l.getState_Net?.() || '').trim();
        const lay = l.getState_Layer?.() ?? 1;
        const sx = l.getState_StartX?.() ?? 0, sy = l.getState_StartY?.() ?? 0;
        const ex = l.getState_EndX?.() ?? 0, ey = l.getState_EndY?.() ?? 0;
        const dx = Math.abs(ex - sx), dy = Math.abs(ey - sy);
        const len = Math.hypot(dx, dy);
        tracksByLayer[lay] = (tracksByLayer[lay] || 0) + 1;
        if (net) {
          lenByNet[net] = (lenByNet[net] || 0) + len;
          if (!layersByNet[net]) layersByNet[net] = {};
          layersByNet[net][lay] = (layersByNet[net][lay] || 0) + len;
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
      let rightAngleCount = 0;
      for (const arr of epMap.values()) {
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            const dot = arr[i][0] * arr[j][0] + arr[i][1] * arr[j][1];
            if (dot > 0.1736 && dot < 0.995) acuteAngleCount++;
            if (Math.abs(dot) <= 0.0872) rightAngleCount++;
          }
        }
      }

      const viaData = [];
      let illegalViaRingCount = 0;
      for (const v of viaObjs) {
        const vx = v.getState_X?.() ?? 0;
        const vy = v.getState_Y?.() ?? 0;
        const hole = v.getState_HoleDiameter?.() ?? 5.91;
        const dia = v.getState_Diameter?.() ?? 10.0;
        const net = (v.getState_Net?.() || '').trim();
        viaData.push({ x: vx, y: vy, hole, dia, net });
        if (net) viaCountByNet[net] = (viaCountByNet[net] || 0) + 1;
        // AcroPi_B 6/10 mil (0.15/0.25mm) -> annular ring >= 0.05mm (1.97 mil, tolerance 1.90 mil)
        if ((dia - hole) / 2 < 1.90) illegalViaRingCount++;
      }

      let h2hUnder025Count = 0;
      for (let i = 0; i < viaData.length; i++) {
        for (let j = i + 1; j < viaData.length; j++) {
          const dCenter = Math.hypot(viaData[i].x - viaData[j].x, viaData[i].y - viaData[j].y);
          const h2h = dCenter - (viaData[i].hole + viaData[j].hole) / 2;
          if (h2h < 9.75) h2hUnder025Count++;
        }
      }

      const allComps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const u1Comp = allComps.find(c => c.getState_Designator() === 'U1');
      const u19Comp = allComps.find(c => c.getState_Designator() === 'U19');
      const u1Id = u1Comp?.getState_PrimitiveId();
      const u19Id = u19Comp?.getState_PrimitiveId();
      const u1u19Pads = [];
      for (const c of [u1Comp, u19Comp].filter(Boolean)) {
        const des = c.getState_Designator();
        const cPads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())) || [];
        for (const p of cPads) {
          const shape = p.getState_Pad?.() || ['ELLIPSE', 14, 14];
          const hw = Number(shape[1] || 14) / 2;
          const hh = Number(shape[2] || shape[1] || 14) / 2;
          u1u19Pads.push({
            des,
            pNum: String(p.getState_PadNumber?.() || ''),
            x: p.getState_X(),
            y: p.getState_Y(),
            hw,
            hh
          });
        }
      }
      const viaOnPadHits = [];
      for (const v of viaData) {
        const hr = v.hole / 2;
        for (const p of u1u19Pads) {
          if (Math.hypot(v.x - p.x, v.y - p.y) < Math.max(p.hw, p.hh) + hr - 0.3) {
            viaOnPadHits.push({ pad: p.des + '_' + p.pNum, vx: Math.round(v.x * 10) / 10, vy: Math.round(v.y * 10) / 10, net: v.net });
            break;
          }
        }
      }

      // Render 5 HD layered screenshots (All, SIG3, SIG6, Fanout Closeup, Bottom Decap Zone)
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

      const zoomToPrims = async (ids) => {
        await eda.pcb_SelectControl.clearSelected().catch(() => {});
        if (ids.length > 0) {
          await eda.pcb_SelectControl.doSelectPrimitives(ids).catch(() => {});
          await eda.dmt_EditorControl.zoomToSelectedPrimitives().catch(() => {});
          await eda.pcb_SelectControl.clearSelected().catch(() => {});
        }
        await new Promise(r => setTimeout(r, 900));
      };

      const ALL_8L_VIS = [1, 2, 3, 4, 11, 12, 15, 16, 17, 18, 19, 20];
      const shots = {};

      // 02: U1 + U19 All 8 Layers
      await eda.pcb_Layer.setInactiveLayerTransparency(1).catch(() => {});
      await eda.pcb_Layer.selectLayer(1).catch(() => {});
      await eda.pcb_Layer.setLayerVisible(ALL_8L_VIS, true).catch(() => {});
      await zoomToPrims([u1Id, u19Id].filter(Boolean));
      await new Promise(r => setTimeout(r, 500));
      shots['02-ddr-all-layers.png'] = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      // 03: Pure SIG3 (Layer 16) isolated
      await eda.pcb_Layer.setInactiveLayerTransparency(0).catch(() => {});
      await eda.pcb_Layer.setLayerVisible([19, 12, 11, 3], true).catch(() => {});
      await eda.pcb_Layer.selectLayer(19).catch(() => {});
      await new Promise(r => setTimeout(r, 400));
      await eda.pcb_Layer.setLayerVisible([16, 12, 11, 3], true).catch(() => {});
      await eda.pcb_Layer.selectLayer(16).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      shots['03-ddr-sig3.png'] = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      // 04: Pure SIG6 (Layer 19) isolated (8-layer second signal layer!)
      await eda.pcb_Layer.setLayerVisible([19, 12, 11, 3], true).catch(() => {});
      await eda.pcb_Layer.selectLayer(19).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      shots['04-ddr-sig6.png'] = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      // 06: Pure Bottom (Layer 2) + pads/vias/silkscreen for BGA underside decoupling & power/GND keepout audit
      await eda.pcb_Layer.setLayerVisible([2, 12, 11, 3, 4], true).catch(() => {});
      await eda.pcb_Layer.selectLayer(2).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      shots['06-ddr-bottom-decap-zone.png'] = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      // 05: High-mag closeup of U1/U19 BGA fanout & diff pairs (L1 + L16 + L19 + vias + silk)
      const u1Y = u1Comp?.getState_Y() ?? 1680;
      const u19Y = u19Comp?.getState_Y() ?? 1007;
      const midY = (u1Y + u19Y) / 2;
      const bandIds = [];
      for (const v of viaObjs) {
        const vy = v.getState_Y();
        if (vy >= u19Y + 40 && vy <= u1Y - 40) {
          bandIds.push(v.getState_PrimitiveId());
        }
      }
      if (bandIds.length < 4) {
        for (const l of lineObjs) {
          const ly = (l.getState_StartY() + l.getState_EndY()) / 2;
          if (Math.abs(ly - midY) < 350) bandIds.push(l.getState_PrimitiveId());
        }
      }
      await eda.pcb_Layer.setInactiveLayerTransparency(1).catch(() => {});
      await eda.pcb_Layer.selectLayer(1).catch(() => {});
      await eda.pcb_Layer.setLayerVisible([1, 3, 11, 12, 16, 19], true).catch(() => {});
      await zoomToPrims(bandIds.length >= 2 ? bandIds.slice(0, 80) : [u19Id].filter(Boolean));
      await new Promise(r => setTimeout(r, 400));
      shots['05-ddr-fanout-closeup.png'] = await toBase64(await eda.dmt_EditorControl.getCurrentRenderedAreaImage());

      // Restore all layers visible at full opacity
      await eda.pcb_Layer.setInactiveLayerTransparency(1).catch(() => {});
      await eda.pcb_Layer.selectLayer(1).catch(() => {});
      await eda.pcb_Layer.setLayerVisible(ALL_8L_VIS, false).catch(() => {});
      await zoomToPrims([u1Id, u19Id].filter(Boolean));

      return {
        ok: true,
        saved,
        drcPass,
        drcDetails,
        drcIntegrity,
        ratlines,
        lineCount: lineObjs.length,
        viaCount: viaObjs.length,
        tracksByLayer,
        lenByNet,
        layersByNet,
        viaCountByNet,
        non45DiagCount,
        acuteAngleCount,
        rightAngleCount,
        illegalViaRingCount,
        h2hUnder025Count,
        viaOnPadCount: viaOnPadHits.length,
        viaOnPadSample: viaOnPadHits.slice(0, 15),
        shots
      };
    } finally {
      clearInterval(timer);
    }
  `, {}, 240000);

  if (!auditRes.ok || !auditRes.value?.ok) {
    throw new Error('Commit audit & render failed: ' + JSON.stringify(auditRes.value || auditRes.error || auditRes));
  }
  const a = auditRes.value;

  const savedShots = {};
  for (const [fname, b64] of Object.entries(a.shots || {})) {
    if (b64) {
      savedShots[fname] = saveShot(fname, b64);
      console.log(`[gatekeeper --commit] Saved screenshot: ${savedShots[fname].repoPath} (${savedShots[fname].bytes} bytes)`);
    }
  }

  const cleanSnapPath = path.join(OUT_DIR, 'board-state-clean.json');
  const cleanSnap = fs.existsSync(cleanSnapPath) ? JSON.parse(fs.readFileSync(cleanSnapPath, 'utf8')) : null;
  const ddrNetSet = new Set(cleanSnap?.ddrSignalNets || []);

  const ddrUnroutedRatlines = (a.ratlines || []).filter(r => {
    const net = (r.net || '').trim();
    return ddrNetSet.size > 0 ? ddrNetSet.has(net) : isDdrSignalNet(net);
  });

  const nonConnDrc = Array.isArray(a.drcDetails)
    ? a.drcDetails.filter(c => c && c.name !== 'Connection Error')
    : [];

  const diffPairReport = DDR_DIFF_PAIRS.map(dp => {
    const lp = Math.round((a.lenByNet[dp.p] || 0) * 100) / 100;
    const ln = Math.round((a.lenByNet[dp.n] || 0) * 100) / 100;
    const skewMil = Math.round(Math.abs(lp - ln) * 100) / 100;
    const pLayers = a.layersByNet[dp.p] || {};
    const nLayers = a.layersByNet[dp.n] || {};
    const dominantLayer = (obj) => {
      let bestL = null, bestLen = -1;
      for (const [lid, len] of Object.entries(obj)) {
        if (Number(lid) === 1 || Number(lid) === 2) continue;
        if (len > bestLen) { bestLen = len; bestL = Number(lid); }
      }
      return bestL;
    };
    const pMainLayer = dominantLayer(pLayers);
    const nMainLayer = dominantLayer(nLayers);
    return {
      name: dp.name,
      pNet: dp.p,
      nNet: dp.n,
      pLenMil: lp,
      nLenMil: ln,
      skewMil,
      pMainLayer,
      nMainLayer,
      sameStriplineLayer: pMainLayer !== null && pMainLayer === nMainLayer,
      viasP: a.viaCountByNet[dp.p] || 0,
      viasN: a.viaCountByNet[dp.n] || 0
    };
  });

  const byteLaneReport = LPDDR4_BYTE_GROUPS.map(grp => {
    const netStats = grp.nets.map(n => {
      const lMap = a.layersByNet[n] || {};
      let mainLayer = null, bestLen = -1;
      for (const [lid, len] of Object.entries(lMap)) {
        if (Number(lid) === 1 || Number(lid) === 2) continue;
        if (len > bestLen) { bestLen = len; mainLayer = Number(lid); }
      }
      return {
        net: n,
        lenMil: Math.round((a.lenByNet[n] || 0) * 100) / 100,
        mainLayer,
        vias: a.viaCountByNet[n] || 0
      };
    });
    const lens = netStats.map(s => s.lenMil).filter(v => v > 0);
    const minMil = lens.length ? Math.round(Math.min(...lens) * 100) / 100 : 0;
    const maxMil = lens.length ? Math.round(Math.max(...lens) * 100) / 100 : 0;
    const spreadMil = Math.round((maxMil - minMil) * 100) / 100;
    const uniqueMainLayers = [...new Set(netStats.map(s => s.mainLayer).filter(Boolean))];
    return {
      group: grp.shortName,
      name: grp.name,
      minMil,
      maxMil,
      spreadMil,
      mainLayers: uniqueMainLayers,
      sameLayer: uniqueMainLayers.length === 1,
      nets: netStats
    };
  });

  const planeTracks = {
    L15_GND2: a.tracksByLayer['15'] || a.tracksByLayer[15] || 0,
    L17_VCC4: a.tracksByLayer['17'] || a.tracksByLayer[17] || 0,
    L18_GND5: a.tracksByLayer['18'] || a.tracksByLayer[18] || 0,
    L20_VCC7: a.tracksByLayer['20'] || a.tracksByLayer[20] || 0
  };

  const report = {
    generatedAt: new Date().toISOString(),
    stackupProfile: 'AcroPi_B V1.3 8L',
    patchPath,
    committed: { viasCreated, viaFailed, linesCreated, lineFailed },
    saved: a.saved,
    drcPass: a.drcPass,
    drcIntegrity: a.drcIntegrity,
    nonConnectionDrcCount: nonConnDrc.reduce((acc, c) => acc + (c.count || 0), 0),
    nonConnectionDrcCategories: nonConnDrc,
    allDrcCategories: Array.isArray(a.drcDetails)
      ? a.drcDetails.map(c => ({ name: c.name, count: c.count || 0 }))
      : a.drcDetails,
    ddrUnroutedCount: ddrUnroutedRatlines.length,
    ddrUnroutedRatlines,
    totalRatlinesAllBoard: (a.ratlines || []).length,
    lineCount: a.lineCount,
    viaCount: a.viaCount,
    tracksByLayer: a.tracksByLayer,
    planeTracks,
    dfm: {
      non45DiagCount: a.non45DiagCount,
      acuteAngleCount: a.acuteAngleCount,
      rightAngleCount: a.rightAngleCount,
      illegalViaRingCount: a.illegalViaRingCount,
      h2hUnder025Count: a.h2hUnder025Count,
      viaOnPadCount: a.viaOnPadCount,
      viaOnPadSample: a.viaOnPadSample
    },
    diffPairReport,
    byteLaneReport,
    lenByNet: Object.fromEntries(
      Object.entries(a.lenByNet).map(([k, v]) => [k, Math.round(v * 100) / 100]).sort((x, y) => x[0].localeCompare(y[0]))
    ),
    screenshots: Object.fromEntries(
      Object.entries(savedShots).map(([k, v]) => [k, { repoPath: v.repoPath, brainPath: v.brainPath, bytes: v.bytes }])
    )
  };

  const reportPath = path.join(OUT_DIR, 'live-commit-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`[gatekeeper --commit] Wrote live commit report: ${reportPath}`);

  console.log('\n=== COMMIT SUMMARY (AcroPi_B V1.3 8L) ===');
  console.log(JSON.stringify({
    saved: report.saved,
    lines: report.lineCount,
    vias: report.viaCount,
    tracksByLayer: report.tracksByLayer,
    planeTracks: report.planeTracks,
    ddrUnroutedCount: report.ddrUnroutedCount,
    nonConnectionDrcCount: report.nonConnectionDrcCount,
    dfm: report.dfm,
    diffPairSkews: diffPairReport.map(d => `${d.name}: ${d.skewMil}mil (L${d.pMainLayer}/L${d.nMainLayer})`),
    byteLaneSpreads: byteLaneReport.map(b => `${b.group}: ${b.spreadMil}mil (layers=${JSON.stringify(b.mainLayers)})`)
  }, null, 2));
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirectRun) {
  const isReset = process.argv.includes('--reset');
  const isCommit = process.argv.includes('--commit');
  const isRecheck = process.argv.includes('--recheck');
  const doImport = process.argv.includes('--import-changes');
  const patchIdx = process.argv.indexOf('--patch');
  const patchArg = patchIdx >= 0 ? process.argv[patchIdx + 1] : null;

  if (!isReset && !isCommit && !isRecheck) {
    console.error('Usage: node pcb-layout/projects/rv1126-minimal/ddr-exp-gatekeeper.js --reset [--import-changes] | --commit [--patch path/to/patch.json] | --recheck');
    process.exit(1);
  }
  const fn = isReset ? () => runReset({ importChanges: doImport }) : () => runCommit(patchArg, { recheckOnly: isRecheck });
  fn().catch(err => {
    console.error('[gatekeeper FATAL]', err);
    process.exit(1);
  });
}
