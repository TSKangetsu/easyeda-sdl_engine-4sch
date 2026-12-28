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
  { key: '01', fn: getPage01Spec, file: 'schematic/test/rv1126-page01.png' },
  { key: '02a', fn: getPage02aSpec, file: 'schematic/test/rv1126-page02a.png' },
  { key: '02b', fn: getPage02bSpec, file: 'schematic/test/rv1126-page02b.png' },
  { key: '03', fn: getPage03Spec, file: 'schematic/test/rv1126-page03.png' },
  { key: '04', fn: getPage04Spec, file: 'schematic/test/rv1126-page04.png' },
  { key: '05', fn: getPage05Spec, file: 'schematic/test/rv1126-page05.png' },
  { key: '06', fn: getPage06Spec, file: 'schematic/test/rv1126-page06.png' }
];

async function main() {
  const rawArg = String(process.argv[2] || '1').toLowerCase().trim();
  let entry = specs.find(s => s.key === rawArg || s.key === rawArg.padStart(2, '0'));
  if (!entry) {
    const idx = parseInt(rawArg, 10) - 1;
    entry = specs[idx];
  }
  if (!entry) {
    throw new Error(`Invalid page selector "${rawArg}". Use 1..7 or 01, 02a, 02b, 03, 04, 05, 06.`);
  }
  const { fn, file } = entry;
  const spec = fn();

  const bridge = new LcedaBridge();
  const sessions = await bridge.listSessions();
  const session = sessions.find(
    s => s.status === 'alive' && String(s.title || '').includes('RV1126') && !String(s.title || '').includes('AcroPi')
  );
  if (!session) {
    throw new Error('SAFETY ABORT: No alive RV1126 EasyEDA session found! Sessions: ' + JSON.stringify(sessions));
  }
  const projCheck = await bridge.invoke(session.sessionId, `
    const p = await eda.dmt_Project.getCurrentProjectInfo().catch(() => null);
    return p ? { uuid: p.uuid, name: p.name } : null;
  `, {}, 15000);
  if (!projCheck.ok || projCheck.value?.uuid !== '551dae8fe88f4304a4cbaa3ec9480980') {
    throw new Error('SAFETY ABORT: Active project UUID mismatch! got=' + JSON.stringify(projCheck.value || projCheck.error));
  }
  console.log(`Verified RV1126 EasyEDA Session ID: ${session.sessionId} (${session.title})`);
  console.log(`Generating Page (${entry.key}): ${spec.name}...`);

  const compiledJs = SchCompiler.compileToJs(spec);
  const t0 = Date.now();
  const res = await bridge.invoke(session.sessionId, compiledJs, {}, 600000);
  const duration = Date.now() - t0;

  if (!res.ok || !res.value?.ok) {
    console.error(`[ERROR] Page ${spec.name} failed:`, res.value?.error || res.error);
    if (res.value?.stack) console.error(res.value.stack);
    process.exit(1);
  }

  const result = res.value.results;
  console.log(`[SUCCESS] Page ${spec.name} compiled in ${duration}ms!`);
  console.log(`- Comps: ${Object.keys(result.components || {}).length}`);
  console.log(`- Wires: ${(result.wires || []).length}`);
  console.log(`- Flags: ${(result.flags || []).length}`);
  console.log(`- Ports: ${(result.ports || []).length}`);
  console.log(`- Collisions: ${(result.collisions || []).length}`);
  console.log(`- Sheet: ${result.verifiedSheetSize}, LingeringTexts: ${result.lingeringTextCount}, Saved: ${result.saved}`);
  if (result.warnings && result.warnings.length > 0) {
    console.warn(`- Warnings:`, result.warnings);
  }

  if (result.screenshotBase64) {
    const outPath = path.resolve(file);
    fs.writeFileSync(outPath, Buffer.from(result.screenshotBase64, 'base64'));
    console.log(`[Screenshot] Saved ${file} (${result.screenshotBase64.length} base64 chars)`);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
