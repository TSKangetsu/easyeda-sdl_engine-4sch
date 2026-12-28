import { LcedaBridge } from '../../packages/bridge/lceda-bridge.js';
import fs from 'fs';
import path from 'path';

import { getPage01Spec } from '../projects/rv1126-minimal/page01-power-prereg.js';
import { getPage02aSpec } from '../projects/rv1126-minimal/page02-pmic-rk809.js';
import { getPage02bSpec } from '../projects/rv1126-minimal/page02b-pmic-outputs.js';
import { getPage03Spec } from '../projects/rv1126-minimal/page03-rv1126-sys-pmu.js';
import { getPage04Spec } from '../projects/rv1126-minimal/page04-rv1126-ddr-lpddr4.js';
import { getPage05Spec } from '../projects/rv1126-minimal/page05-rv1126-emmc-boot.js';
import { getPage06Spec } from '../projects/rv1126-minimal/page06-debug-interfaces-tp.js';

const pageSpecs = [
  { num: '01', fn: getPage01Spec },
  { num: '02a', fn: getPage02aSpec },
  { num: '02b', fn: getPage02bSpec },
  { num: '03', fn: getPage03Spec },
  { num: '04', fn: getPage04Spec },
  { num: '05', fn: getPage05Spec },
  { num: '06', fn: getPage06Spec }
];

export async function renderModuleCrops() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log('Connecting to EasyEDA session:', session.sessionId);

  const outDir = path.resolve('schematic/test/crops');
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  } else {
    for (const f of fs.readdirSync(outDir)) {
      if (f.startsWith('page02-')) {
        fs.unlinkSync(path.join(outDir, f));
      }
    }
  }

  const generatedCrops = [];

  for (const { num, fn } of pageSpecs) {
    const spec = fn();
    console.log(`\nProcessing Page ${num}: ${spec.name}...`);

    for (let mIdx = 0; mIdx < spec.modules.length; mIdx++) {
      const mod = spec.modules[mIdx];
      const modNameSlug = mod.name.toLowerCase().replace(/_/g, '-');
      const filename = `page${num}-${modNameSlug}.png`;
      const outPath = path.join(outDir, filename);

      console.log(`  Rendering module [${mIdx + 1}/${spec.modules.length}]: ${mod.name} -> ${filename}...`);

      const code = `
        const pages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
        const p = pages.find(p => p.name.includes('${spec.pageName || spec.name}'));
        if (!p) return { error: 'Page not found: ${spec.pageName || spec.name}' };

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
          await new Promise(r => setTimeout(r, 300));
          const chk = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => null);
          if (chk && chk.uuid === p.uuid) break;
        }

        const proj = await eda.dmt_Project.getCurrentProjectInfo();
        const sch = proj?.data?.[0]?.schematic;

        // Module component matchers (handles multi-part U1 via designator + expected coordinates)
        const primaryMatchers = ${JSON.stringify(
          (mod.primaryComponents || []).map(c => ({
            des: c.designator || c.id,
            hasSubPart: Boolean(c.subPartName),
            expX: (mod.origin?.x || 0) + (c.offset?.x || 0),
            expY: (mod.origin?.y || 0) + (c.offset?.y || 0)
          }))
        )};
        const extraCompIds = ${JSON.stringify(
          [
            ...(mod.secondaryComponents || []).map(c => c.designator || c.id),
            ...(mod.rails || []).flatMap(r => [
              ...(r.series || []).map(s => s.component?.designator || s.component?.id),
              ...(r.branches || []).map(b => b.component?.designator || b.component?.id),
              ...(r.branchesBefore || []).map(b => b.component?.designator || b.component?.id),
              ...(r.dividers || []).flatMap(dv => [dv.topResistor?.id, dv.bottomResistor?.id, dv.bottomComponent?.id]),
              r.divider?.topResistor?.id,
              r.divider?.bottomResistor?.id,
              r.divider?.bottomComponent?.id
            ])
          ].filter(Boolean)
        )};

        const allPrimIds = (await eda.sch_PrimitiveComponent.getAllPrimitiveId()) || [];
        const allWireIds = (await eda.sch_PrimitiveWire.getAllPrimitiveId()) || [];

        // Extract all wires
        const pageWires = [];
        for (const wid of allWireIds) {
          const w = await eda.sch_PrimitiveWire.get(wid);
          if (!w) continue;
          const line = w.getState_Line ? w.getState_Line() : (w.line || []);
          if (Array.isArray(line) && line.length >= 4) {
            for (let i = 0; i <= line.length - 4; i += 4) {
              pageWires.push({
                wid,
                x1: Math.round(line[i]),
                y1: Math.round(line[i + 1]),
                x2: Math.round(line[i + 2]),
                y2: Math.round(line[i + 3])
              });
            }
          }
        }

        // Extract ports and flags
        const pagePortsAndFlags = [];
        const modulePinPoints = [];
        const matchedPrimIdSet = new Set();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (const cid of allPrimIds) {
          const comp = await eda.sch_PrimitiveComponent.get(cid);
          if (!comp) continue;
          const cType = comp.getState_ComponentType ? comp.getState_ComponentType() : '';
          if (cType === 'sheet') continue;
          const pinObjs = (await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(cid)) || [];
          const cx = Math.round(comp.getState_X ? comp.getState_X() : 0);
          const cy = Math.round(comp.getState_Y ? comp.getState_Y() : 0);
          const px = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_X ? pinObjs[0].getState_X() : pinObjs[0].x) : cx;
          const py = pinObjs.length > 0 ? Math.round(pinObjs[0].getState_Y ? pinObjs[0].getState_Y() : pinObjs[0].y) : cy;

          if (cType === 'netport' || cType === 'netflag') {
            pagePortsAndFlags.push({ cid, x: px, y: py, type: cType });
            continue;
          }

          const attrIds = (await eda.sch_PrimitiveAttribute.getAllPrimitiveId(cid)) || [];
          const attrs = await eda.sch_PrimitiveAttribute.get(attrIds);
          const attrList = Array.isArray(attrs) ? attrs : [attrs];
          let des = '';
          for (const a of attrList) {
            if (a && a.getState_Key && a.getState_Key() === 'Designator') {
              des = a.getState_Value ? a.getState_Value() : '';
            }
          }

          const matchesPrimary = primaryMatchers.some(m =>
            m.des === des && (!m.hasSubPart || (Math.abs(cx - m.expX) <= 80 && Math.abs(cy - m.expY) <= 80))
          );
          const matchesExtra = extraCompIds.includes(des);

          if (matchesPrimary || matchesExtra) {
            matchedPrimIdSet.add(cid);
            for (const pin of pinObjs) {
              const x = Math.round(pin.getState_X ? pin.getState_X() : pin.x);
              const y = Math.round(pin.getState_Y ? pin.getState_Y() : pin.y);
              modulePinPoints.push({ x, y });
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minY = Math.min(minY, y);
              maxY = Math.max(maxY, y);
            }
            minX = Math.min(minX, cx - 25);
            maxX = Math.max(maxX, cx + 25);
            minY = Math.min(minY, cy - 25);
            maxY = Math.max(maxY, cy + 25);
          }
        }

        // Trace wires connected to module pins up to 4 hops
        let activePoints = [...modulePinPoints];
        const visitedWires = new Set();
        for (let hop = 0; hop < 4; hop++) {
          const nextPoints = [];
          for (let wIdx = 0; wIdx < pageWires.length; wIdx++) {
            if (visitedWires.has(wIdx)) continue;
            const w = pageWires[wIdx];
            const touches = activePoints.some(pt =>
              (pt.x === w.x1 && pt.y === w.y1) || (pt.x === w.x2 && pt.y === w.y2) ||
              (w.x1 === w.x2 && pt.x === w.x1 && pt.y >= Math.min(w.y1, w.y2) && pt.y <= Math.max(w.y1, w.y2)) ||
              (w.y1 === w.y2 && pt.y === w.y1 && pt.x >= Math.min(w.x1, w.x2) && pt.x <= Math.max(w.x1, w.x2))
            );
            if (touches) {
              visitedWires.add(wIdx);
              if (w.wid) matchedPrimIdSet.add(w.wid);
              minX = Math.min(minX, w.x1, w.x2);
              maxX = Math.max(maxX, w.x1, w.x2);
              minY = Math.min(minY, w.y1, w.y2);
              maxY = Math.max(maxY, w.y1, w.y2);
              nextPoints.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
            }
          }
          if (nextPoints.length === 0) break;
          activePoints = nextPoints;
        }

        // Include connected ports and flags (plus exact getPrimitivesBBox for full port/attribute text bounds!)
        for (const pf of pagePortsAndFlags) {
          const touches = Array.from(visitedWires).some(wIdx => {
            const w = pageWires[wIdx];
            return (pf.x === w.x1 && pf.y === w.y1) || (pf.x === w.x2 && pf.y === w.y2);
          }) || modulePinPoints.some(pt => pt.x === pf.x && pt.y === pf.y);
          if (touches) {
            if (pf.cid) matchedPrimIdSet.add(pf.cid);
            minX = Math.min(minX, pf.x - 45);
            maxX = Math.max(maxX, pf.x + 45);
            minY = Math.min(minY, pf.y - 45);
            maxY = Math.max(maxY, pf.y + 45);
          }
        }

        if (matchedPrimIdSet.size > 0 && eda.sch_Primitive && typeof eda.sch_Primitive.getPrimitivesBBox === 'function') {
          const exactBox = await eda.sch_Primitive.getPrimitivesBBox(Array.from(matchedPrimIdSet)).catch(() => null);
          if (exactBox && isFinite(exactBox.minX)) {
            minX = Math.min(minX, exactBox.minX);
            maxX = Math.max(maxX, exactBox.maxX);
            minY = Math.min(minY, exactBox.minY);
            maxY = Math.max(maxY, exactBox.maxY);
          }
        }

        // Fallback to origin if no comps found
        if (!isFinite(minX)) {
          const ox = ${mod.origin.x};
          const oy = ${mod.origin.y};
          minX = ox - 250;
          maxX = ox + 250;
          minY = oy - 250;
          maxY = oy + 250;
        }

        // Add padding around module
        const padX = 65;
        const padY = 65;
        const region = {
          minX: Math.round(minX - padX),
          minY: Math.round(minY - padY),
          maxX: Math.round(maxX + padX),
          maxY: Math.round(maxY + padY)
        };

        const renderRes = await eda.sch_Document.renderRegion({
          projectId: proj.uuid,
          schematicName: sch.name,
          pageName: p.name,
          region,
          width: 1600,
          format: 'png'
        });

        if (renderRes && renderRes.ok && renderRes.value) {
          const buf = await renderRes.value.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          const len = bytes.byteLength;
          const ch = 8192;
          for (let i = 0; i < len; i += ch) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + ch, len)));
          }
          return { ok: true, base64: btoa(bin), region };
        }
        return { ok: false, error: 'renderRegion returned no data', region };
      `;

      const res = await bridge.invoke(session.sessionId, code, {}, 120000);
      if (res.ok && res.value?.ok && res.value?.base64) {
        fs.writeFileSync(outPath, Buffer.from(res.value.base64, 'base64'));
        console.log(`    [Saved] ${outPath} (${res.value.base64.length} base64 chars, box: ${JSON.stringify(res.value.region)})`);
        generatedCrops.push({ file: outPath, page: num, module: mod.name, size: res.value.base64.length });
      } else {
        console.error(`    [Error] Failed to render crop for ${mod.name}:`, res.value?.error || res.error);
      }
    }
  }

  console.log(`\nSuccessfully rendered ${generatedCrops.length} module crops in schematic/test/crops/!`);
  return generatedCrops;
}

if (process.argv[1] && process.argv[1].endsWith('render-module-crops.js')) {
  renderModuleCrops().catch(err => {
    console.error('Fatal execution error:', err);
    process.exit(1);
  });
}
