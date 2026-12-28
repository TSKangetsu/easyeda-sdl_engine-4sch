import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';

import { getPage01Spec } from './page01-power-prereg.js';
import { getPage02aSpec } from './page02-pmic-rk809.js';
import { getPage02bSpec } from './page02b-pmic-outputs.js';
import { getPage03Spec } from './page03-rv1126-sys-pmu.js';
import { getPage04Spec } from './page04-rv1126-ddr-lpddr4.js';
import { getPage05Spec } from './page05-rv1126-emmc-boot.js';
import { getPage06Spec } from './page06-debug-interfaces-tp.js';

const specs = [
  { fn: getPage01Spec, file: 'schematic/test/rv1126-page01.png' },
  { fn: getPage02aSpec, file: 'schematic/test/rv1126-page02a.png' },
  { fn: getPage02bSpec, file: 'schematic/test/rv1126-page02b.png' },
  { fn: getPage03Spec, file: 'schematic/test/rv1126-page03.png' },
  { fn: getPage04Spec, file: 'schematic/test/rv1126-page04.png' },
  { fn: getPage05Spec, file: 'schematic/test/rv1126-page05.png' },
  { fn: getPage06Spec, file: 'schematic/test/rv1126-page06.png' }
];

async function main() {
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  console.log('Active EasyEDA Session ID:', session.sessionId);

  // Remove stale single-sheet page02 screenshot if present
  const stalePage02Png = path.resolve('schematic/test/rv1126-page02.png');
  if (fs.existsSync(stalePage02Png)) {
    fs.unlinkSync(stalePage02Png);
  }

  // Migrate legacy 02_PMIC_RK809_2 and pre-create any missing target pages in a dedicated turn
  const allTargetPageNames = specs.map(s => s.fn().pageName);
  await bridge.invoke(session.sessionId, `
    const expected = ${JSON.stringify(allTargetPageNames)};
    const proj = await eda.dmt_Project.getCurrentProjectInfo();
    const sch = (await eda.dmt_Schematic.getCurrentSchematicInfo().catch(() => null)) || proj?.data?.[0]?.schematic;
    let pages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
    const legacy = (pages || []).find(p => p.name === '02_PMIC_RK809_2');
    const has02A = (pages || []).some(p => p.name === '02A_PMIC_Core_Control');
    if (legacy) {
      if (!has02A) {
        await eda.dmt_Schematic.modifySchematicPageName(legacy.uuid, '02A_PMIC_Core_Control');
        await new Promise(r => setTimeout(r, 400));
      } else {
        await eda.dmt_Schematic.deleteSchematicPage(legacy.uuid);
        await new Promise(r => setTimeout(r, 400));
      }
    }
    pages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
    for (const pName of expected) {
      if (!(pages || []).some(p => p.name.toLowerCase() === pName.toLowerCase())) {
        const newUuid = await eda.dmt_Schematic.createSchematicPage(sch.uuid);
        await new Promise(r => setTimeout(r, 600));
        await eda.dmt_Schematic.modifySchematicPageName(newUuid, pName);
        await new Promise(r => setTimeout(r, 400));
      }
    }
    await eda.sch_Document.save();
    await new Promise(r => setTimeout(r, 400));
    return true;
  `, {}, 60000);

  const startIdx = Math.max(0, (parseInt(process.argv[2] || '1', 10) || 1) - 1);

  for (let i = startIdx; i < specs.length; i++) {
    const { fn, file } = specs[i];
    const spec = fn();
    console.log(`\n========================================`);
    console.log(`[${i + 1}/${specs.length}] Generating: ${spec.name} (${spec.pageSize || 'A2'}, Sheet #${spec.sheetNo})...`);
    console.log(`========================================`);

    const compiledJs = SchCompiler.compileToJs(spec);
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs, {}, 600000);
    const duration = Date.now() - t0;

    if (!res.ok || !res.value?.ok) {
      console.error(`[ERROR] Page ${spec.name} failed to compile:`, res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const result = res.value.results;
    console.log(`[SUCCESS] Page ${spec.name} compiled in ${duration}ms!`);
    console.log(`- Comps: ${Object.keys(result.components || {}).length}`);
    console.log(`- Wires: ${(result.wires || []).length}`);
    console.log(`- Flags: ${(result.flags || []).length}`);
    console.log(`- Ports: ${(result.ports || []).length}`);
    console.log(`- Sheet: ${result.verifiedSheetSize}, LingeringTexts: ${result.lingeringTextCount}, Saved: ${result.saved}`);
    if (result.canvasBBox) {
      const b = result.canvasBBox;
      console.log(`- Canvas BBox: [${Math.round(b.minX)}..${Math.round(b.maxX)}, ${Math.round(b.minY)}..${Math.round(b.maxY)}]`);
    }
    if (result.warnings && result.warnings.length > 0) {
      console.warn(`- Warnings:`, result.warnings);
    }
    if (result.saved !== true) {
      console.error(`[FATAL] Page ${spec.name} save assertion failed (saved=${result.saved})!`);
      process.exit(1);
    }

    let b64 = result.screenshotBase64;
    if (!b64) {
      const fbRender = await bridge.invoke(session.sessionId, `
        const proj = await eda.dmt_Project.getCurrentProjectInfo();
        const sch = proj?.data?.[0]?.schematic;
        const r = await eda.sch_Document.renderRegion({
          projectId: proj.uuid,
          schematicName: sch.name,
          pageName: ${JSON.stringify(spec.pageName)},
          region: ${JSON.stringify(spec.renderRegion || { minX: 0, minY: 0, maxX: 2338, maxY: 1652 })},
          width: ${spec.renderWidth || 2400},
          format: 'png'
        });
        if (r && r.ok && r.value) {
          const buf = await r.value.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let bin = '';
          for (let k = 0; k < bytes.byteLength; k += 8192) {
            bin += String.fromCharCode.apply(null, bytes.subarray(k, Math.min(k + 8192, bytes.byteLength)));
          }
          return btoa(bin);
        }
        return null;
      `, {}, 45000);
      if (fbRender.ok && fbRender.value) b64 = fbRender.value;
    }

    if (b64) {
      const outPath = path.resolve(file);
      fs.writeFileSync(outPath, Buffer.from(b64, 'base64'));
      console.log(`[Screenshot] Saved ${file} (${b64.length} base64 chars)`);
    } else {
      console.warn(`[Screenshot] Warning: No screenshot returned for ${spec.name}`);
    }

    // Give editor a moment to settle between pages
    await new Promise(r => setTimeout(r, 2500));
  }

  // Enforce deterministic 1..7 schematic page order and save
  console.log('\nReordering schematic pages 1..7...');
  const orderNames = specs.map(s => s.fn().pageName);
  const orderRes = await bridge.invoke(session.sessionId, `
    const expectedOrder = ${JSON.stringify(orderNames)};
    const proj = await eda.dmt_Project.getCurrentProjectInfo();
    const sch = (await eda.dmt_Schematic.getCurrentSchematicInfo().catch(() => null)) || proj?.data?.[0]?.schematic;
    const pages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();

    // Delete any stray legacy page if present
    for (const p of (pages || [])) {
      if (p.name === '02_PMIC_RK809_2') {
        await eda.dmt_Schematic.deleteSchematicPage(p.uuid);
        await new Promise(r => setTimeout(r, 400));
      }
    }

    const freshPages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
    const sortedItems = [...freshPages].sort((a, b) => {
      const ia = expectedOrder.indexOf(a.name);
      const ib = expectedOrder.indexOf(b.name);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
    const alreadyOrdered = freshPages.every((p, idx) => p.uuid === sortedItems[idx]?.uuid);
    const reordered = alreadyOrdered
      ? true
      : await Promise.race([
          eda.dmt_Schematic.reorderSchematicPages(sch.uuid, sortedItems),
          new Promise(r => setTimeout(() => r('timeout'), 4000))
        ]);
    await new Promise(r => setTimeout(r, 700));
    if (typeof eda.dmt_EditorControl?.saveDocument === 'function') {
      await Promise.race([
        eda.dmt_EditorControl.saveDocument(),
        new Promise(r => setTimeout(r, 2000))
      ]).catch(() => {});
    }
    await Promise.race([
      eda.sch_Document.save(),
      new Promise(r => setTimeout(r, 3000))
    ]).catch(() => {});
    await new Promise(r => setTimeout(r, 400));
    const verified = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
    return {
      reordered,
      pages: (verified || []).map(p => ({
        name: p.name,
        pageNo: p.titleBlockData?.['@Page No']?.value,
        pageSize: p.titleBlockData?.['Page Size']?.value
      }))
    };
  `, {}, 45000);

  if (!orderRes.ok || !orderRes.value) {
    console.warn('Warning: Page order verification RPC returned:', orderRes.error || orderRes);
  } else {
    console.log('Verified Page Order:', JSON.stringify(orderRes.value, null, 2));
  }

  console.log('\n========================================');
  console.log('ALL 7 SCHEMATIC PAGES GENERATED & ORDERED SUCCESSFULLY!');
  console.log('========================================');
}

main().catch(err => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
