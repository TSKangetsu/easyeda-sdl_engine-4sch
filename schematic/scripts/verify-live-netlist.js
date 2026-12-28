import { LcedaBridge } from '../../packages/bridge/lceda-bridge.js';

export async function verifyLiveNetlist() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log(`Connecting to EasyEDA session: ${session.sessionId} (${session.title})...`);

  // Step 1: Get all schematic pages info (auto-open first schematic page if currently on PCB tab)
  const pagesRes = await bridge.invoke(session.sessionId, `
    let curPages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo().catch(() => null);
    if (!curPages || curPages.length === 0) {
      const allPages = await eda.dmt_Schematic.getAllSchematicPagesInfo().catch(() => []);
      if (Array.isArray(allPages) && allPages.length > 0) {
        const firstUuid = allPages[0].uuid;
        const tabId = await eda.dmt_EditorControl.openDocument(firstUuid);
        if (tabId) {
          await eda.dmt_EditorControl.activateDocument(tabId);
          await new Promise(r => setTimeout(r, 500));
        }
        curPages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo().catch(() => allPages);
      }
    }
    return curPages;
  `, {}, 30000);

  if (!pagesRes.ok || !pagesRes.value || pagesRes.value.length === 0) {
    throw new Error('No schematic pages found in active session');
  }
  const pages = pagesRes.value;
  console.log(`Found ${pages.length} schematic pages.`);

  // Step 2: Audit electrical netlist
  console.log('Fetching and auditing electrical netlist...');
  const netlistRes = await bridge.invoke(session.sessionId, `
    const netlistRaw = await eda.sch_Netlist.getNetlist();
    return JSON.parse(netlistRaw);
  `, {}, 300000);

  if (!netlistRes.ok || !netlistRes.value) {
    throw new Error('Failed to retrieve electrical netlist: ' + JSON.stringify(netlistRes.error || netlistRes));
  }

  const netlist = netlistRes.value;
  const comps = netlist.components || {};

  const netToPins = {};
  const passiveFloatingPins = [];
  const passivePrefixes = ['R', 'C', 'L', 'F', 'Y', 'LED', 'KEY', 'TP', 'H', 'K'];

  for (const [uid, comp] of Object.entries(comps)) {
    const des = String(comp.props?.Designator || uid || '');
    const isPassive = passivePrefixes.some(pfx => des.startsWith(pfx));
    const pinMap = comp.pinInfoMap || {};

    for (const [pinNum, pInfo] of Object.entries(pinMap)) {
      const net = pInfo.net ? pInfo.net.trim() : '';
      const pName = pInfo.name || '';
      if (!net) {
        if (isPassive) {
          if (pInfo.noConnected || (des.startsWith('K') && (pinNum === '2' || pinNum === '3'))) {
            // Explicit NC pin on connector pad, permitted
          } else {
            passiveFloatingPins.push({ des, pin: pinNum, reason: 'Empty net' });
          }
        }
      } else {
        if (!netToPins[net]) netToPins[net] = [];
        netToPins[net].push({ des, pin: pinNum, name: pName, isPassive });
      }
    }
  }

  // Passives on single-pin nets (floating in mid-air)
  for (const [net, pinList] of Object.entries(netToPins)) {
    if (pinList.length === 1 && pinList[0].isPassive) {
      passiveFloatingPins.push({ des: pinList[0].des, pin: pinList[0].pin, net, reason: 'Single-pin net (dangling in mid-air)' });
    }
  }

  // Critical Net Separation & Ground Short Audit
  const netShortViolations = [];
  const powerNets = ['USB_VBUS', 'VIN', 'VCC5V0_SYS', 'VCC3V3_SYS', 'VDD_LOGIC', 'VDD_CPU', 'VCC_DDR', 'VDD_NPU', 'VCC_1V8', 'VCC0V8_PMU', 'VCC_3V3', 'VCC_RTC', 'VCC_SYS', 'VCC1V8_DDR', 'VCC_DDR_VDDQ'];

  // Check GND: GND must NEVER contain active power pins, BST pins, SW pins, or high-speed data pins
  for (const p of (netToPins['GND'] || [])) {
    const pn = p.name || '';
    if (pn.includes('BST') || pn.includes('LX') || (pn.includes('SW') && !pn.includes('VSS')) ||
        pn.includes('VBUS') || (pn.includes('VIN') && !pn.includes('VSS')) ||
        pn.includes('VDD') || (pn.includes('FB') && !pn.includes('VSS')) ||
        (pn.includes('VCC') && !['VCC_CPVSS', 'GNDREF'].includes(pn))) {
      netShortViolations.push({ net: 'GND', des: p.des, pin: p.pin, pinName: pn, reason: 'Illegal pin connected to GND net!' });
    }
  }

  // Check Power Nets: Power nets must NEVER contain GND/VSS pins or pins of other power nets
  for (const pNet of powerNets) {
    for (const p of (netToPins[pNet] || [])) {
      const pn = p.name || '';
      if (pn === 'GND' || pn === 'VSS' || pn === 'VSSQ' || pn === 'AVSS') {
        netShortViolations.push({ net: pNet, des: p.des, pin: p.pin, pinName: pn, reason: 'Ground pin connected to power net ' + pNet });
      }
    }
  }

  // Check across ALL nets that no signal net is merged into GND or power rail
  const signalPrefixes = ['UART', 'I2C', 'EMMC', 'DDR', 'USB_OTG', 'SPI', 'CLK', 'PMIC_'];
  const knownSignalPins = {
    'J1.2': 'UART2_RX',
    'J1.3': 'UART2_TX',
    'J2.2': 'I2C1_SDA',
    'J2.3': 'I2C1_SCL',
    'USB1.A6': 'USB_OTG0_DP',
    'USB1.B6': 'USB_OTG0_DP',
    'USB1.A7': 'USB_OTG0_DM',
    'USB1.B7': 'USB_OTG0_DM',
    'U1.H16': 'UART2_RX',
    'U1.G18': 'UART2_TX',
    'U1.W19': 'I2C1_SDA',
    'U1.Y21': 'I2C1_SCL',
    'U1.U6': 'USB_OTG_EXTR',
    'U1.W3': 'USB_OTG0_DP',
    'U1.W4': 'USB_OTG0_DM',
    'U1.E5': 'DDR_RZQ',
    'U1.M6': 'DDR_VREF',
    'U19.A5': 'LPDDR4_ZQ0',
    'U19.A8': 'LPDDR4_ZQ1',
    'R_RBIAS.1': 'USB_OTG_EXTR',
    'R_RZQ.1': 'DDR_RZQ',
    'R_ZQ0.1': 'LPDDR4_ZQ0',
    'R_ZQ1.1': 'LPDDR4_ZQ1',
    'C_VREF.1': 'DDR_VREF'
  };

  for (const [net, pinList] of Object.entries(netToPins)) {
    const isGnd = (net === 'GND' || net === 'VSS' || net === 'AVSS');
    const isPower = powerNets.includes(net) || (/^(VCC|VDD|VIN|VBAT|VBUS)/i.test(net) && !signalPrefixes.some(pfx => net.startsWith(pfx)));

    if (isGnd || isPower) {
      for (const p of pinList) {
        const pn = p.name || '';
        const pinKey = p.des + '.' + p.pin;
        const knownSignal = knownSignalPins[pinKey];
        if (knownSignal || signalPrefixes.some(pfx => pn.startsWith(pfx))) {
          if (['DDR_VDD', 'DDR_AVDD', 'DDR_VSS', 'DDR_AVSS'].includes(pn)) continue;
          netShortViolations.push({
            net,
            des: p.des,
            pin: p.pin,
            pinName: pn || knownSignal,
            reason: 'Signal pin ' + (knownSignal ? pinKey + ' (' + knownSignal + ')' : pn) + ' illegally merged into ' + (isGnd ? 'GND' : 'power net ' + net)
          });
        }
      }
    }
  }

  // Exact match check for known signal pins
  const sigKeys = Object.keys(knownSignalPins);
  for (let k = 0; k < sigKeys.length; k++) {
    const pinKey = sigKeys[k];
    const expNet = knownSignalPins[pinKey];
    const dotIdx = pinKey.indexOf('.');
    const des = pinKey.substring(0, dotIdx);
    const pNum = pinKey.substring(dotIdx + 1);
    let actualNet = null;
    for (const [n, pList] of Object.entries(netToPins)) {
      if (pList.some(p => p.des === des && p.pin === pNum)) {
        actualNet = n;
        break;
      }
    }
    if (!actualNet) {
      netShortViolations.push({ net: 'MISSING', des, pin: pNum, reason: 'Known signal pin ' + pinKey + ' (' + expNet + ') is not connected to any net!' });
    } else if (actualNet !== expNet) {
      netShortViolations.push({ net: actualNet, des, pin: pNum, reason: 'Known signal pin ' + pinKey + ' expected net ' + expNet + ', but got ' + actualNet });
    }
  }

  // Critical Power, Feedback, Control & Bus Pin Verification
  const criticalPinNets = {
    // PMIC RK809-2 Power & Feedback Pins
    'U14.64': 'VCC_3V3',
    'U14.59': 'VCC3V3_SYS',
    'U14.27': 'PMIC_FB3',
    'U14.60': 'PMIC_EXT_EN',
    'U12.4': 'PMIC_EXT_EN',
    'U14.13': 'VDD_LOGIC',
    'U14.8': 'VDD_CPU',
    'U14.26': 'VCC_DDR',
    'U14.23': 'PMIC_LDO1',
    'U14.21': 'PMIC_LDO2',
    'U14.20': 'PMIC_LDO3',
    'U14.28': 'PMIC_LDO4',
    // RV1126 eMMC Data & Control
    'U1.W2': 'EMMC_D0',
    'U1.W1': 'EMMC_D1',
    'U1.V4': 'EMMC_D2',
    'U1.V3': 'EMMC_D3',
    'U1.V2': 'EMMC_D4',
    'U1.V1': 'EMMC_D5',
    'U1.U4': 'EMMC_D6',
    'U1.U3': 'EMMC_D7',
    'U1.T4': 'EMMC_CMD',
    'U1.R3': 'EMMC_RSTn',
    'U1.Y8': 'FLASH_VOL_SEL',
    'U1.W10': 'PMIC_INT',
    'U1.Y10': 'PMIC_SLEEP',
    'U1.W7': 'PMIC_RESET_N',
    // eMMC Flash BGA153 Control Pins
    'U20.M5': 'EMMC_CMD',
    'U20.K5': 'EMMC_RSTn'
  };

  for (const [pinKey, expNet] of Object.entries(criticalPinNets)) {
    const dotIdx = pinKey.indexOf('.');
    const des = pinKey.substring(0, dotIdx);
    const pNum = pinKey.substring(dotIdx + 1);
    let actualNet = null;
    for (const [n, pList] of Object.entries(netToPins)) {
      if (pList.some(p => p.des === des && p.pin === pNum)) {
        actualNet = n;
        break;
      }
    }
    if (!actualNet) {
      netShortViolations.push({ net: 'MISSING', des, pin: pNum, reason: 'Critical pin ' + pinKey + ' (expected ' + expNet + ') is not connected to any net!' });
    } else if (actualNet !== expNet) {
      netShortViolations.push({ net: actualNet, des, pin: pNum, reason: 'Critical pin ' + pinKey + ' expected net ' + expNet + ', but got ' + actualNet });
    }
  }

  // Explicit check: VDD_NPU must NOT connect to U14 (RK809)
  const npuPins = netToPins['VDD_NPU'] || [];
  for (const p of npuPins) {
    if (p.des === 'U14') {
      netShortViolations.push({ net: 'VDD_NPU', des: p.des, pin: p.pin, reason: 'VDD_NPU is illegally connected to U14 (RK809)! NPU rail must be powered by U12 (SY8113)!' });
    }
  }

  // Explicit check: PMIC input decoupling capacitors must exist
  const requiredCaps = ['C_IN_V5A', 'C_IN_V5B', 'C_IN_V5C', 'C_IN_V5D', 'C_IN_V33A', 'C_IN_V33B', 'C_IN_V33C', 'C_IN_V33D'];
  for (const capId of requiredCaps) {
    const compFound = Object.values(comps).some(c => String(c.props?.Designator || '') === capId);
    if (!compFound) {
      netShortViolations.push({ net: 'MISSING_CAP', des: capId, pin: '1', reason: 'Required PMIC input decoupling capacitor ' + capId + ' is missing from schematic!' });
    }
  }

  // Check Signal Net Isolation: signal nets must not contain GND or power pins
  for (const [net, pinList] of Object.entries(netToPins)) {
    if (signalPrefixes.some(pfx => net.startsWith(pfx))) {
      for (const p of pinList) {
        const pn = p.name || '';
        if (pn === 'GND' || pn === 'VSS' || powerNets.includes(pn)) {
          netShortViolations.push({ net, des: p.des, pin: p.pin, pinName: pn, reason: 'Illegal pin on signal net ' + net });
        }
      }
    }
  }

  // Step 2b: Duplicate / Ghost Component & BOM Count Audit
  const ghostComponentViolations = [];
  const allDesignators = Object.values(comps).map(c => String(c.props?.Designator || '')).filter(Boolean);
  const knownGhostDesignators = [
    'U2', 'KEY4', 'C_EMMC5', 'C_EMMC6', 'C_EMMC7', 'C_EMMC8',
    'C_VDDI1', 'R_CMD_PU1', 'R_DS_PD1', 'R_MASK_SER1', 'TP_EMMC_1V1', 'TP_EMMC_3V1'
  ];

  for (const ghost of knownGhostDesignators) {
    if (allDesignators.includes(ghost)) {
      ghostComponentViolations.push({
        des: ghost,
        reason: `Disallowed ghost/duplicate component designator '${ghost}' found in netlist!`
      });
    }
  }

  // Check for auto-numbered ghost components ending with duplicate '1' (e.g. R_CMD_PU1 when R_CMD_PU exists)
  for (const des of allDesignators) {
    if (/(?:_PU1|_PD1|_SER1|_1V1|_3V1|VDDI1)$/.test(des)) {
      ghostComponentViolations.push({
        des,
        reason: `Auto-numbered duplicate suffix detected on component '${des}'!`
      });
    }
  }

  // Audit total component count
  const EXPECTED_TOTAL_COMPONENTS = 183;
  if (allDesignators.length !== EXPECTED_TOTAL_COMPONENTS) {
    ghostComponentViolations.push({
      des: 'TOTAL_COUNT',
      reason: `Expected exactly ${EXPECTED_TOTAL_COMPONENTS} components in live netlist, but found ${allDesignators.length}!`
    });
  }

  // Step 3: Per-Page Geometric, Sheet, Capacity & TitleBlock Canvas Audit
  console.log('Auditing geometric canvas, native sheet, capacity & TitleBlock page by page...');
  const EXPECTED_PAGE_ORDER = [
    '01_Power_PreReg',
    '02A_PMIC_Core_Control',
    '02B_PMIC_Power_Outputs',
    '03_RV1126_SYS_PMU',
    '04_RV1126_DDR_LPDDR4',
    '05_RV1126_eMMC_Boot',
    '06_Debug_Interfaces_TP'
  ];
  const pageOrderViolations = [];
  if (pages.length !== EXPECTED_PAGE_ORDER.length) {
    pageOrderViolations.push({
      expectedCount: EXPECTED_PAGE_ORDER.length,
      actualCount: pages.length,
      actualNames: pages.map(p => p.name),
      reason: `Expected ${EXPECTED_PAGE_ORDER.length} schematic pages, found ${pages.length}`
    });
  } else {
    for (let i = 0; i < EXPECTED_PAGE_ORDER.length; i++) {
      if (pages[i].name !== EXPECTED_PAGE_ORDER[i]) {
        pageOrderViolations.push({
          index: i + 1,
          expected: EXPECTED_PAGE_ORDER[i],
          actual: pages[i].name,
          reason: `Page #${i + 1} expected '${EXPECTED_PAGE_ORDER[i]}', got '${pages[i].name}'`
        });
      }
      const pNo = pages[i].titleBlockData?.['@Page No']?.value;
      if (pNo !== undefined && Number(pNo) !== i + 1) {
        pageOrderViolations.push({
          index: i + 1,
          pageName: pages[i].name,
          actualPageNo: pNo,
          reason: `Native TitleBlock @Page No on '${pages[i].name}' is ${pNo}, expected ${i + 1}`
        });
      }
    }
  }

  const pageAudits = [];
  const allCanvasPorts = new Set();
  const allCanvasFlags = new Set();
  let totalDanglingPassivePins = 0;
  let totalDanglingActivePins = 0;
  let totalWireThroughBodyViolations = 0;
  let totalColinearOverlapViolations = 0;
  let totalUnintendedShorts = 0;
  let totalSheetAndCapacityViolations = 0;

  for (let pi = 0; pi < pages.length; pi++) {
    const p = pages[pi];
    const pageT0 = Date.now();

    const pageCode = `
      try {
        const allPages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
        const p = allPages[${pi}];
        if (!p) return { error: 'Page not found at index ' + ${pi} };
        for (let openTry = 0; openTry < 3; openTry++) {
          const chkBefore = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => null);
          if (chkBefore && chkBefore.uuid === p.uuid) break;
          let tabId = null;
          try {
            const split = await eda.dmt_EditorControl.getSplitScreenTree();
            const hitTab = (split && Array.isArray(split.tabs))
              ? split.tabs.find(t => t && (t.data?.['data-model-sheet-uuid'] === p.uuid || String(t.tabId || '').startsWith(p.uuid + '@')))
              : null;
            if (hitTab && hitTab.tabId) tabId = hitTab.tabId;
          } catch(e) {}
          if (!tabId) {
            tabId = await Promise.race([
              eda.dmt_EditorControl.openDocument(p.uuid),
              new Promise(r => setTimeout(() => r(null), 3000))
            ]);
          }
          if (typeof tabId === 'string' && tabId) {
            await Promise.race([
              eda.dmt_EditorControl.activateDocument(tabId),
              new Promise(r => setTimeout(r, 1000))
            ]);
          }
          await new Promise(r => setTimeout(r, 250));
          const chk = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => null);
          if (chk && chk.uuid === p.uuid) break;
        }
        const curPage = await eda.dmt_Schematic.getCurrentSchematicPageInfo();

      const compIds = (await eda.sch_PrimitiveComponent.getAllPrimitiveId()) || [];
      const wireIds = (await eda.sch_PrimitiveWire.getAllPrimitiveId()) || [];

      const wires = [];
      const wireObjs = wireIds.length > 0 ? ((await eda.sch_PrimitiveWire.get(wireIds)) || []) : [];
      const wireList = Array.isArray(wireObjs) ? wireObjs : [wireObjs];
      for (const w of wireList) {
        if (!w) continue;
        const wid = w.getState_PrimitiveId ? w.getState_PrimitiveId() : w.primitiveId;
        const line = w.getState_Line ? w.getState_Line() : (w.line || []);
        const wNet = w.getState_Net ? w.getState_Net() : (w.net || '');
        if (Array.isArray(line) && line.length >= 4) {
          for (let i = 0; i <= line.length - 4; i += 4) {
            wires.push({
              id: wid,
              x1: Math.round(line[i]),
              y1: Math.round(line[i + 1]),
              x2: Math.round(line[i + 2]),
              y2: Math.round(line[i + 3]),
              net: wNet
            });
          }
        }
      }

      const compObjs = compIds.length > 0 ? ((await eda.sch_PrimitiveComponent.get(compIds)) || []) : [];
      const compList = Array.isArray(compObjs) ? compObjs : [compObjs];

      const allAttrIdLists = await Promise.all(compIds.map(cid => eda.sch_PrimitiveAttribute.getAllPrimitiveId(cid)));
      const flatAttrIds = allAttrIdLists.flat().filter(Boolean);
      const allAttrObjs = flatAttrIds.length > 0 ? ((await eda.sch_PrimitiveAttribute.get(flatAttrIds)) || []) : [];
      const allAttrList = Array.isArray(allAttrObjs) ? allAttrObjs : [allAttrObjs];
      const attrMap = {};
      for (const a of allAttrList) {
        if (a && a.getState_PrimitiveId) {
          attrMap[a.getState_PrimitiveId()] = a;
        }
      }

      const allPinsList = await Promise.all(compList.map(async (c, ci) => {
        try {
          return c.getAllPins ? (await c.getAllPins()) : ((await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(compIds[ci])) || []);
        } catch(e) {
          return [];
        }
      }));

      const components = [];
      const ports = [];
      const flags = [];
      const nonSheetPrimIds = [...wireIds];
      const sheetAndCapacityViolations = [];
      let sheetCount = 0;
      const bomDesSet = new Set();

      const pageSizeVal = String(curPage?.titleBlockData?.['Page Size']?.value || curPage?.titleBlockData?.Size?.value || '').trim().toUpperCase();
      if (pageSizeVal !== 'A2') {
        sheetAndCapacityViolations.push({ type: 'SHEET_SIZE_MISMATCH', expected: 'A2', actual: pageSizeVal });
      }
      const lingeringTextIds = (await eda.sch_PrimitiveText.getAllPrimitiveId().catch(() => [])) || [];
      if (lingeringTextIds.length > 0) {
        sheetAndCapacityViolations.push({ type: 'LINGERING_PRIMITIVE_TEXT', count: lingeringTextIds.length });
      }

      for (let ci = 0; ci < compList.length; ci++) {
        const c = compList[ci];
        if (!c) continue;
        const cid = compIds[ci];
        const cType = c.getState_ComponentType ? c.getState_ComponentType() : '';
        if (cType === 'sheet') {
          sheetCount++;
          continue;
        }
        nonSheetPrimIds.push(cid);

        const cAttrIds = allAttrIdLists[ci] || [];
        const attrList = cAttrIds.map(aid => attrMap[aid]).filter(Boolean);
        const des = String(attrList.find(a => a?.getState_Key?.() === 'Designator')?.getState_Value?.() || (c.getState_Designator ? c.getState_Designator() : '') || cid || '');
        const nameVal = String(attrList.find(a => a?.getState_Key?.() === 'Name')?.getState_Value?.() || (c.getState_Name ? c.getState_Name() : '') || '');
        const cx = Math.round(c.getState_X ? c.getState_X() : 0);
        const cy = Math.round(c.getState_Y ? c.getState_Y() : 0);

        if (cx >= 1740 && cx <= 2338 && cy >= 0 && cy <= 240) {
          sheetAndCapacityViolations.push({ type: 'TITLEBLOCK_INTRUSION', cType, des, name: nameVal, pos: [cx, cy] });
        }

        const pinObjs = allPinsList[ci] || [];
        const cRot = ((c.getState_Rotation ? c.getState_Rotation() : (c.rotation || 0)) % 360 + 360) % 360;
        if (cType === 'netport') {
          const px = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_X ? pinObjs[0].getState_X() : pinObjs[0].x) : cx;
          const py = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_Y ? pinObjs[0].getState_Y() : pinObjs[0].y) : cy;
          ports.push({ id: cid, net: nameVal, x: px, y: py, rot: cRot });
        } else if (cType === 'netflag') {
          const px = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_X ? pinObjs[0].getState_X() : pinObjs[0].x) : cx;
          const py = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_Y ? pinObjs[0].getState_Y() : pinObjs[0].y) : cy;
          const isGround = (nameVal === 'GND' || nameVal === 'VSS' || nameVal === 'AVSS');
          flags.push({ id: cid, net: nameVal, x: px, y: py, rot: cRot, isGround });
        } else {
          if (cType === 'part' && des) bomDesSet.add(des);
          const pins = [];
          for (const pin of pinObjs) {
            pins.push({
              num: String(pin.pinNumber || (pin.getState_PinNumber ? pin.getState_PinNumber() : '')),
              name: String(pin.pinName || (pin.getState_PinName ? pin.getState_PinName() : '')),
              x: Math.round(pin.getState_X ? pin.getState_X() : pin.x),
              y: Math.round(pin.getState_Y ? pin.getState_Y() : pin.y),
              noConnected: pin.getState_NoConnected ? Boolean(pin.getState_NoConnected()) : false
            });
          }
          components.push({ id: cid, des, pins, rot: cRot });
        }
      }

      if (sheetCount !== 1) {
        sheetAndCapacityViolations.push({ type: 'INVALID_SHEET_COUNT', sheetCount });
      }
      if (bomDesSet.size > 50) {
        sheetAndCapacityViolations.push({ type: 'BOM_REDLINE_EXCEEDED', bomCount: bomDesSet.size, limit: 50 });
      }

      for (const w of wires) {
        const minWx = Math.min(w.x1, w.x2), maxWx = Math.max(w.x1, w.x2);
        const minWy = Math.min(w.y1, w.y2), maxWy = Math.max(w.y1, w.y2);
        if (maxWx > 1740 && minWx < 2338 && maxWy > 0 && minWy < 240) {
          sheetAndCapacityViolations.push({ type: 'WIRE_IN_TITLEBLOCK', seg: [w.x1, w.y1, w.x2, w.y2] });
        }
      }

      // Check upright Power/Ground flags for vertical wire piercing through T-bar/ground-triangle & net label
      for (const fl of flags) {
        if (fl.rot !== 0) continue;
        for (const w of wires) {
          if (w.x1 !== w.x2 || w.x1 !== fl.x) continue;
          const minWy = Math.min(w.y1, w.y2);
          const maxWy = Math.max(w.y1, w.y2);
          if (!fl.isGround && minWy <= fl.y + 1 && maxWy > fl.y + 2) {
            sheetAndCapacityViolations.push({
              type: 'WIRE_PIERCES_POWER_FLAG',
              net: fl.net,
              pos: [fl.x, fl.y],
              seg: [w.x1, w.y1, w.x2, w.y2]
            });
          } else if (fl.isGround && maxWy >= fl.y - 1 && minWy < fl.y - 2) {
            sheetAndCapacityViolations.push({
              type: 'WIRE_PIERCES_GROUND_FLAG',
              net: fl.net,
              pos: [fl.x, fl.y],
              seg: [w.x1, w.y1, w.x2, w.y2]
            });
          }
        }
      }

      // Check horizontal & vertical NetPort overlap (SKILL.md Rule 3 & Rule 12)
      for (let i = 0; i < ports.length; i++) {
        for (let j = i + 1; j < ports.length; j++) {
          const p1 = ports[i];
          const p2 = ports[j];
          if (p1.x === p2.x && p1.y === p2.y) continue;
          const v1 = (p1.rot === 90 || p1.rot === 270);
          const v2 = (p2.rot === 90 || p2.rot === 270);
          if (v1 && v2 && Math.abs(p1.x - p2.x) < 16 && Math.abs(p1.y - p2.y) < 75) {
            sheetAndCapacityViolations.push({
              type: 'VERTICAL_PORT_OVERLAP',
              p1: p1.net,
              p2: p2.net,
              pos1: [p1.x, p1.y],
              pos2: [p2.x, p2.y]
            });
          } else if (!v1 && !v2 && Math.abs(p1.y - p2.y) < 16 && Math.abs(p1.x - p2.x) < 70) {
            sheetAndCapacityViolations.push({
              type: 'HORIZONTAL_PORT_OVERLAP',
              p1: p1.net,
              p2: p2.net,
              pos1: [p1.x, p1.y],
              pos2: [p2.x, p2.y]
            });
          }
        }
      }

      let canvasBBox = null;
      if (nonSheetPrimIds.length > 0 && eda.sch_Primitive && typeof eda.sch_Primitive.getPrimitivesBBox === 'function') {
        canvasBBox = await eda.sch_Primitive.getPrimitivesBBox(nonSheetPrimIds);
        if (canvasBBox) {
          if (canvasBBox.minX < 40 || canvasBBox.maxX > 2298 || canvasBBox.minY < 40 || canvasBBox.maxY > 1612) {
            sheetAndCapacityViolations.push({
              type: 'BBOX_MARGIN_OVERFLOW',
              bbox: [Math.round(canvasBBox.minX), Math.round(canvasBBox.maxX), Math.round(canvasBBox.minY), Math.round(canvasBBox.maxY)],
              allowed: [40, 2298, 40, 1612]
            });
          }
        }
      }

      // Check A: Colinear Overlaps
      const colinearOverlaps = [];
      for (let i = 0; i < wires.length; i++) {
        for (let j = i + 1; j < wires.length; j++) {
          const w1 = wires[i];
          const w2 = wires[j];
          if (w1.id === w2.id) continue;
          if (w1.x1 === w1.x2 && w2.x1 === w2.x2 && w1.x1 === w2.x1) {
            const min1 = Math.min(w1.y1, w1.y2);
            const max1 = Math.max(w1.y1, w1.y2);
            const min2 = Math.min(w2.y1, w2.y2);
            const max2 = Math.max(w2.y1, w2.y2);
            const overlap = Math.min(max1, max2) - Math.max(min1, min2);
            if (overlap > 1) {
              colinearOverlaps.push({ type: 'vertical', x: w1.x1, yRange1: [min1, max1], yRange2: [min2, max2], overlap });
            }
          }
          if (w1.y1 === w1.y2 && w2.y1 === w2.y2 && w1.y1 === w2.y1) {
            const min1 = Math.min(w1.x1, w1.x2);
            const max1 = Math.max(w1.x1, w1.x2);
            const min2 = Math.min(w2.x1, w2.x2);
            const max2 = Math.max(w2.x1, w2.x2);
            const overlap = Math.min(max1, max2) - Math.max(min1, min2);
            if (overlap > 1) {
              colinearOverlaps.push({ type: 'horizontal', y: w1.y1, xRange1: [min1, max1], xRange2: [min2, max2], overlap });
            }
          }
        }
      }

      // Check B: Wire Through Body
      const wireThroughBody = [];
      for (const comp of components) {
        if (!comp.pins || comp.pins.length === 0) continue;
        const compDes = String(comp.des || '');

        let bodyLeft, bodyRight, bodyBottom, bodyTop;
        if (comp.pins.length === 1 && compDes.startsWith('TP')) {
          const p = comp.pins[0];
          const cRot = (comp.rot !== undefined ? comp.rot : 0) % 360;
          if (cRot === 180) {
            bodyLeft = p.x - 30; bodyRight = p.x - 2; bodyBottom = p.y - 12; bodyTop = p.y + 12;
          } else if (cRot === 90) {
            bodyLeft = p.x - 12; bodyRight = p.x + 12; bodyBottom = p.y + 2; bodyTop = p.y + 30;
          } else if (cRot === 270) {
            bodyLeft = p.x - 12; bodyRight = p.x + 12; bodyBottom = p.y - 30; bodyTop = p.y - 2;
          } else {
            bodyLeft = p.x + 2; bodyRight = p.x + 30; bodyBottom = p.y - 12; bodyTop = p.y + 12;
          }
        } else if (comp.pins.length >= 3) {
          const xs = comp.pins.map(p => p.x);
          const ys = comp.pins.map(p => p.y);
          bodyLeft = Math.min(...xs);
          bodyRight = Math.max(...xs);
          bodyBottom = Math.min(...ys);
          bodyTop = Math.max(...ys);

          if (bodyRight < bodyLeft || bodyTop < bodyBottom) continue;

          const padX = (bodyRight - bodyLeft <= 10) ? 6 : 0;
          const padY = (bodyTop - bodyBottom <= 10) ? 6 : 0;

          for (const w of wires) {
            if (w.y1 === w.y2) {
              const segMinX = Math.min(w.x1, w.x2);
              const segMaxX = Math.max(w.x1, w.x2);
              if (w.y1 >= bodyBottom - padY && w.y1 <= bodyTop + padY && segMinX < bodyRight - 2 && segMaxX > bodyLeft + 2) {
                if ((bodyTop - bodyBottom > 10 && w.y1 > bodyBottom + 2 && w.y1 < bodyTop - 2) ||
                    (bodyRight - bodyLeft > 10 && segMinX < bodyRight - 5 && segMaxX > bodyLeft + 5) ||
                    (bodyTop - bodyBottom <= 10 && segMinX < bodyRight - 2 && segMaxX > bodyLeft + 2)) {
                  wireThroughBody.push({ comp: comp.des, seg: [w.x1, w.y1, w.x2, w.y2], bodyBox: [bodyLeft, bodyRight, bodyBottom, bodyTop] });
                }
              }
            } else if (w.x1 === w.x2) {
              const segMinY = Math.min(w.y1, w.y2);
              const segMaxY = Math.max(w.y1, w.y2);
              if (w.x1 >= bodyLeft - padX && w.x1 <= bodyRight + padX && segMinY < bodyTop - 2 && segMaxY > bodyBottom + 2) {
                if ((bodyTop - bodyBottom > 10) || (bodyRight - bodyLeft <= 10 && segMinY < bodyTop - 2 && segMaxY > bodyBottom + 2)) {
                  wireThroughBody.push({ comp: comp.des, seg: [w.x1, w.y1, w.x2, w.y2], bodyBox: [bodyLeft, bodyRight, bodyBottom, bodyTop] });
                }
              }
            }
          }
          continue;
        } else {
          continue;
        }

        if (bodyRight <= bodyLeft || bodyTop <= bodyBottom) continue;

        for (const w of wires) {
          if (w.y1 === w.y2) {
            const segMinX = Math.min(w.x1, w.x2);
            const segMaxX = Math.max(w.x1, w.x2);
            if (w.y1 >= bodyBottom && w.y1 <= bodyTop && segMaxX > bodyLeft && segMinX < bodyRight) {
              wireThroughBody.push({ comp: comp.des, seg: [w.x1, w.y1, w.x2, w.y2], bodyBox: [bodyLeft, bodyRight, bodyBottom, bodyTop] });
            }
          } else if (w.x1 === w.x2) {
            const segMinY = Math.min(w.y1, w.y2);
            const segMaxY = Math.max(w.y1, w.y2);
            if (w.x1 >= bodyLeft && w.x1 <= bodyRight && segMaxY > bodyBottom && segMinY < bodyTop) {
              wireThroughBody.push({ comp: comp.des, seg: [w.x1, w.y1, w.x2, w.y2], bodyBox: [bodyLeft, bodyRight, bodyBottom, bodyTop] });
            }
          }
        }
      }

      // Check C: Dangling Pins
      const danglingPassivePins = [];
      const danglingActivePins = [];
      const pPrefixes = ['R', 'C', 'L', 'F', 'Y', 'LED', 'KEY', 'TP', 'H', 'K'];

      for (const comp of components) {
        const compDes = String(comp.des || '');
        const isPassive = pPrefixes.some(pfx => compDes.startsWith(pfx));
        for (const pin of comp.pins) {
          if (pin.noConnected) continue;

          let connected = false;
          for (const w of wires) {
            if ((pin.x === w.x1 && pin.y === w.y1) || (pin.x === w.x2 && pin.y === w.y2)) { connected = true; break; }
            if (w.x1 === w.x2 && pin.x === w.x1 && pin.y >= Math.min(w.y1, w.y2) && pin.y <= Math.max(w.y1, w.y2)) { connected = true; break; }
            if (w.y1 === w.y2 && pin.y === w.y1 && pin.x >= Math.min(w.x1, w.x2) && pin.x <= Math.max(w.x1, w.x2)) { connected = true; break; }
          }
          if (!connected) {
            for (const port of ports) {
              if (pin.x === port.x && pin.y === port.y) { connected = true; break; }
            }
          }
          if (!connected) {
            for (const flag of flags) {
              if (pin.x === flag.x && pin.y === flag.y) { connected = true; break; }
            }
          }

          if (!connected) {
            if (isPassive) {
              danglingPassivePins.push({ comp: compDes, pin: pin.num, pos: [pin.x, pin.y] });
            } else {
              const pName = (pin.name || '').toUpperCase();
              const isNcPin = (
                pName === 'NC' || pName.startsWith('NC') || pName.startsWith('VSF') ||
                pName.includes('DNU') || pName === 'NU' || pName === 'RSVD' ||
                (compDes.startsWith('K') && (pin.num === '2' || pin.num === '3'))
              );
              const isProcessorGpio = (compDes === 'U1' || compDes.startsWith('U1') || comp.pins.length > 100);
              const isPmicLdo = ((compDes === 'U2' || compDes === 'U14') && (pName.includes('LDO') || pName.includes('VIO')));

              if (!isNcPin && !isProcessorGpio && !isPmicLdo) {
                danglingActivePins.push({ comp: compDes, pin: pin.num, name: pin.name, pos: [pin.x, pin.y] });
              }
            }
          }
        }
      }

      function pointOnSegment(px, py, x1, y1, x2, y2, tol = 1) {
        const minX = Math.min(x1, x2) - tol;
        const maxX = Math.max(x1, x2) + tol;
        const minY = Math.min(y1, y2) - tol;
        const maxY = Math.max(y1, y2) + tol;
        if (px < minX || px > maxX || py < minY || py > maxY) return false;
        if (x1 === x2) return Math.abs(px - x1) <= tol && py >= Math.min(y1, y2) - tol && py <= Math.max(y1, y2) + tol;
        if (y1 === y2) return Math.abs(py - y1) <= tol && px >= Math.min(x1, x2) - tol && px <= Math.max(x1, x2) + tol;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) return Math.hypot(px - x1, py - y1) <= tol;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
        const projX = x1 + t * dx;
        const projY = y1 + t * dy;
        return Math.hypot(px - projX, py - projY) <= tol;
      }

      // Check D: Union Find Net Shorts
      const parent = {};
      function find(i) {
        if (parent[i] === undefined) parent[i] = i;
        if (parent[i] === i) return i;
        parent[i] = find(parent[i]);
        return parent[i];
      }
      function union(i, j) {
        const r1 = find(i);
        const r2 = find(j);
        if (r1 !== r2) parent[r1] = r2;
      }

      for (let i = 0; i < wires.length; i++) {
        const w1 = wires[i];
        const k1 = w1.x1 + ',' + w1.y1;
        const k2 = w1.x2 + ',' + w1.y2;
        union(k1, k2);

        for (let j = i + 1; j < wires.length; j++) {
          const w2 = wires[j];
          if (pointOnSegment(w2.x1, w2.y1, w1.x1, w1.y1, w1.x2, w1.y2, 1)) union(k1, w2.x1 + ',' + w2.y1);
          if (pointOnSegment(w2.x2, w2.y2, w1.x1, w1.y1, w1.x2, w1.y2, 1)) union(k1, w2.x2 + ',' + w2.y2);
          if (pointOnSegment(w1.x1, w1.y1, w2.x1, w2.y1, w2.x2, w2.y2, 1)) union(k1, w2.x1 + ',' + w2.y1);
          if (pointOnSegment(w1.x2, w1.y2, w2.x1, w2.y1, w2.x2, w2.y2, 1)) union(k2, w2.x1 + ',' + w2.y1);
        }
      }

      for (const port of ports) {
        const pk = port.x + ',' + port.y;
        for (const w of wires) {
          if (pointOnSegment(port.x, port.y, w.x1, w.y1, w.x2, w.y2, 1)) union(pk, w.x1 + ',' + w.y1);
        }
      }
      for (const flag of flags) {
        const fk = flag.x + ',' + flag.y;
        for (const w of wires) {
          if (pointOnSegment(flag.x, flag.y, w.x1, w.y1, w.x2, w.y2, 1)) union(fk, w.x1 + ',' + w.y1);
        }
      }
      for (const comp of components) {
        for (const pin of comp.pins) {
          const pink = pin.x + ',' + pin.y;
          for (const w of wires) {
            if (pointOnSegment(pin.x, pin.y, w.x1, w.y1, w.x2, w.y2, 1)) union(pink, w.x1 + ',' + w.y1);
          }
        }
      }

      const compNets = {};
      for (const port of ports) {
        const r = find(port.x + ',' + port.y);
        if (!compNets[r]) compNets[r] = new Set();
        if (port.net) compNets[r].add(port.net);
      }
      for (const flag of flags) {
        const r = find(flag.x + ',' + flag.y);
        if (!compNets[r]) compNets[r] = new Set();
        if (flag.net) compNets[r].add(flag.net);
      }

      const netShorts = [];
      for (const [r, netSet] of Object.entries(compNets)) {
        if (netSet.size > 1) {
          netShorts.push({ root: r, conflictingNets: Array.from(netSet) });
        }
      }

        return {
          pageName: curPage?.name || "${p.name}",
          pageSize: pageSizeVal,
          pageNo: curPage?.titleBlockData?.['@Page No']?.value ?? null,
          lingeringTextCount: lingeringTextIds.length,
          bomCount: bomDesSet.size,
          canvasBBox,
          componentsCount: components.length,
          wiresCount: wires.length,
          portsCount: ports.length,
          flagsCount: flags.length,
          portsList: ports.map(pt => pt.net).filter(Boolean),
          flagsList: flags.map(fl => fl.net).filter(Boolean),
          danglingPassivePins,
          danglingActivePins,
          wireThroughBody,
          colinearOverlaps,
          netShorts,
          sheetAndCapacityViolations
        };
      } catch (e) {
        return { error: e.message, stack: e.stack };
      }
    `;

    const pageAuditRes = await bridge.invoke(session.sessionId, pageCode, {}, 180000);
    if (!pageAuditRes.ok || !pageAuditRes.value) {
      throw new Error(`Failed to audit page ${p.name}: ` + JSON.stringify(pageAuditRes.error || pageAuditRes));
    }
    const pa = pageAuditRes.value;
    if (pa.error) {
      throw new Error(`Page audit internal error on ${p.name}: ${pa.error}\n${pa.stack || ''}`);
    }
    const duration = Date.now() - pageT0;

    for (const portNet of (pa.portsList || [])) allCanvasPorts.add(portNet);
    for (const flagNet of (pa.flagsList || [])) allCanvasFlags.add(flagNet);

    totalDanglingPassivePins += pa.danglingPassivePins.length;
    totalDanglingActivePins += pa.danglingActivePins.length;
    totalWireThroughBodyViolations += pa.wireThroughBody.length;
    totalColinearOverlapViolations += pa.colinearOverlaps.length;
    totalUnintendedShorts += pa.netShorts.length;
    totalSheetAndCapacityViolations += (pa.sheetAndCapacityViolations || []).length;

    const bb = pa.canvasBBox ? `[${Math.round(pa.canvasBBox.minX)}..${Math.round(pa.canvasBBox.maxX)},${Math.round(pa.canvasBBox.minY)}..${Math.round(pa.canvasBBox.maxY)}]` : 'null';
    console.log(`  [${pi + 1}/${pages.length}] Page: ${pa.pageName} (#${pa.pageNo}, ${pa.pageSize}, BOM=${pa.bomCount}, Texts=${pa.lingeringTextCount}, BBox=${bb}) audited in ${duration}ms (DanglingPass: ${pa.danglingPassivePins.length}, DanglingAct: ${pa.danglingActivePins.length}, WireThroughBody: ${pa.wireThroughBody.length}, Overlaps: ${pa.colinearOverlaps.length}, Shorts: ${pa.netShorts.length}, SheetCapViol: ${(pa.sheetAndCapacityViolations || []).length})`);
    pageAudits.push(pa);
  }

  // Step 4: Single Component Isolated Net Check (including single-ended fake NetPorts)
  console.log('Auditing isolated nets across entire board...');
  const singleComponentIsolatedNets = [];
  for (const [net, pinList] of Object.entries(netToPins)) {
    if (net === 'GND' || net === 'VSS' || net === 'AVSS') continue;
    if (powerNets.includes(net) || /^(VCC|VDD|VIN|VBAT|VBUS)/i.test(net)) continue;
    if (allCanvasFlags.has(net)) continue;

    const compSet = new Set(pinList.map(p => p.des));
    if (compSet.size <= 1) {
      singleComponentIsolatedNets.push({
        net,
        des: pinList[0]?.des || 'UNKNOWN',
        pins: pinList.map(p => p.pin),
        hasNetPort: allCanvasPorts.has(net),
        reason: allCanvasPorts.has(net)
          ? 'Net has NetPort but connects to <=1 component across entire board (dangling / fake NetPort)'
          : 'Net only connects pins of a single component without connecting to GND, a power rail, or another component'
      });
    }
  }

  const isAllPass = (
    passiveFloatingPins.length === 0 &&
    singleComponentIsolatedNets.length === 0 &&
    netShortViolations.length === 0 &&
    ghostComponentViolations.length === 0 &&
    pageOrderViolations.length === 0 &&
    totalDanglingPassivePins === 0 &&
    totalDanglingActivePins === 0 &&
    totalWireThroughBodyViolations === 0 &&
    totalColinearOverlapViolations === 0 &&
    totalUnintendedShorts === 0 &&
    totalSheetAndCapacityViolations === 0
  );

  return {
    ok: isAllPass,
    summary: {
      electricalNetlistPassiveFloatingPins: passiveFloatingPins.length,
      electricalNetlistSingleComponentIsolatedNets: singleComponentIsolatedNets.length,
      electricalNetlistShortViolations: netShortViolations.length,
      ghostComponentViolations: ghostComponentViolations.length,
      pageOrderViolations: pageOrderViolations.length,
      canvasDanglingPassivePins: totalDanglingPassivePins,
      canvasDanglingActivePins: totalDanglingActivePins,
      canvasWireThroughBodyViolations: totalWireThroughBodyViolations,
      canvasColinearOverlapViolations: totalColinearOverlapViolations,
      canvasUnintendedNetShorts: totalUnintendedShorts,
      canvasSheetAndCapacityViolations: totalSheetAndCapacityViolations
    },
    passiveFloatingPins,
    singleComponentIsolatedNets,
    netShortViolations,
    ghostComponentViolations,
    pageOrderViolations,
    pageAudits
  };
}

if (process.argv[1] && process.argv[1].endsWith('verify-live-netlist.js')) {
  verifyLiveNetlist().then(res => {
    console.log('\n====================================================');
    console.log('GATE 1: LIVE EASYEDA ELECTRICAL NETLIST & GEOMETRIC AUDIT');
    console.log('====================================================');
    console.log('Overall Status:', res.ok ? 'PASS (0 FAILURES)' : 'FAIL');
    console.log('Summary:', JSON.stringify(res.summary, null, 2));

    if (res.passiveFloatingPins && res.passiveFloatingPins.length > 0) {
      console.error('\n[FATAL] Floating Passive Pins Found:');
      console.error(JSON.stringify(res.passiveFloatingPins, null, 2));
    }

    if (res.singleComponentIsolatedNets && res.singleComponentIsolatedNets.length > 0) {
      console.error('\n[FATAL] Single Component Isolated Nets Found:');
      console.error(JSON.stringify(res.singleComponentIsolatedNets, null, 2));
    }

    if (res.netShortViolations && res.netShortViolations.length > 0) {
      console.error('\n[FATAL] Electrical Net Short Violations:');
      console.error(JSON.stringify(res.netShortViolations, null, 2));
    }

    if (res.ghostComponentViolations && res.ghostComponentViolations.length > 0) {
      console.error('\n[FATAL] Ghost / Duplicate Components Found:');
      console.error(JSON.stringify(res.ghostComponentViolations, null, 2));
    }

    if (res.pageOrderViolations && res.pageOrderViolations.length > 0) {
      console.error('\n[FATAL] Page Order / @Page No Violations:');
      console.error(JSON.stringify(res.pageOrderViolations, null, 2));
    }

    if (res.pageAudits) {
      for (const pa of res.pageAudits) {
        if (pa.danglingPassivePins.length > 0 || pa.danglingActivePins.length > 0 ||
            pa.wireThroughBody.length > 0 || pa.colinearOverlaps.length > 0 || pa.netShorts.length > 0 ||
            (pa.sheetAndCapacityViolations || []).length > 0) {
          console.error(`\n--- Page: ${pa.pageName} (Comps: ${pa.componentsCount}, Wires: ${pa.wiresCount}, Ports: ${pa.portsCount}, Flags: ${pa.flagsCount}) ---`);
          if (pa.danglingPassivePins.length > 0) console.error(`  Dangling Passive Pins (${pa.danglingPassivePins.length}):`, pa.danglingPassivePins);
          if (pa.danglingActivePins.length > 0) console.error(`  Dangling Active Pins (${pa.danglingActivePins.length}):`, pa.danglingActivePins);
          if (pa.wireThroughBody.length > 0) console.error(`  Wire-Through-Body (${pa.wireThroughBody.length}):`, pa.wireThroughBody);
          if (pa.colinearOverlaps.length > 0) console.error(`  Colinear Overlaps (${pa.colinearOverlaps.length}):`, pa.colinearOverlaps);
          if (pa.netShorts.length > 0) console.error(`  Net Shorts (${pa.netShorts.length}):`, pa.netShorts);
          if ((pa.sheetAndCapacityViolations || []).length > 0) console.error(`  Sheet / Capacity / TitleBlock Violations (${pa.sheetAndCapacityViolations.length}):`, pa.sheetAndCapacityViolations);
        }
      }
    }

    if (!res.ok) {
      process.exit(1);
    }
  }).catch(err => {
    console.error('Fatal execution error:', err);
    process.exit(1);
  });
}
