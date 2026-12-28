import { SchCompiler } from '../compiler/sch-compiler.js';
import { getPage01Spec } from '../projects/rv1126-minimal/page01-power-prereg.js';
import { getPage02aSpec } from '../projects/rv1126-minimal/page02-pmic-rk809.js';
import { getPage02bSpec } from '../projects/rv1126-minimal/page02b-pmic-outputs.js';
import { getPage03Spec } from '../projects/rv1126-minimal/page03-rv1126-sys-pmu.js';
import { getPage04Spec } from '../projects/rv1126-minimal/page04-rv1126-ddr-lpddr4.js';
import { getPage04bSpec } from '../projects/rv1126-minimal/page04b-ddr-decoupling.js';
import { getPage05Spec } from '../projects/rv1126-minimal/page05-rv1126-emmc-boot.js';
import { getPage06Spec } from '../projects/rv1126-minimal/page06-debug-interfaces-tp.js';

const pages = [
  { num: '01', spec: getPage01Spec() },
  { num: '02A', spec: getPage02aSpec() },
  { num: '02B', spec: getPage02bSpec() },
  { num: '03', spec: getPage03Spec() },
  { num: '04', spec: getPage04Spec() },
  { num: '04B', spec: getPage04bSpec() },
  { num: '05', spec: getPage05Spec() },
  { num: '06', spec: getPage06Spec() }
];

console.log('=== Step 1.5: Upfront Sheet Capacity & Envelope Pre-Check ===');
let totalCapacityViolations = 0;
const projectDesignators = new Set();

for (const { num, spec } of pages) {
  const cap = SchCompiler.estimateCapacity(spec);
  console.log(
    `[Page ${num}] ${spec.pageName} (${cap.pageSize}): BOM=${cap.bomCount} (prims=${cap.partPrimitivesCount}), ` +
    `Modules=${cap.moduleCount}, Ports=${cap.portCount}, Flags=${cap.flagCount}, AreaRatio=${cap.areaRatio}, Status=${cap.ok ? 'PASS' : 'FAIL'}`
  );
  for (const w of cap.warnings) {
    console.log(`  [Advisory] ${w}`);
  }
  for (const v of cap.violations) {
    console.error(`  [VIOLATION] ${v}`);
    totalCapacityViolations++;
  }
  for (const mod of spec.modules || []) {
    for (const c of mod.primaryComponents || []) {
      if (c.addIntoBom !== false) projectDesignators.add(String(c.designator || c.id));
    }
    for (const r of mod.rails || []) {
      for (const b of r.branchesBefore || []) if (b.component && b.component.addIntoBom !== false) projectDesignators.add(String(b.component.designator || b.component.id));
      for (const s of r.series || []) if (s.component && s.component.addIntoBom !== false) projectDesignators.add(String(s.component.designator || s.component.id));
      for (const b of r.branches || []) if (b.component && b.component.addIntoBom !== false) projectDesignators.add(String(b.component.designator || b.component.id));
      const divs = r.dividers || (r.divider ? [r.divider] : []);
      for (const d of divs) {
        if (d.topResistor) projectDesignators.add(String(d.topResistor.designator || d.topResistor.id));
        const bot = d.bottomResistor || d.bottomComponent;
        if (bot) projectDesignators.add(String(bot.designator || bot.id));
      }
    }
  }
}
console.log(`Total Unique Project BOM Designators: ${projectDesignators.size}`);

const compPinNets = {};
const netLocations = {};

function recordNet(net, pageNum, comp, pin, kind) {
  if (!net) return;
  if (!netLocations[net]) netLocations[net] = [];
  netLocations[net].push({ page: pageNum, comp, pin, kind });
  if (comp && pin) {
    if (!compPinNets[comp]) compPinNets[comp] = {};
    if (!compPinNets[comp][pin]) compPinNets[comp][pin] = new Set();
    compPinNets[comp][pin].add(net);
  }
}

for (const { num, spec } of pages) {
  for (const mod of spec.modules || []) {
    for (const np of mod.netPorts || []) {
      recordNet(np.net, num, np.comp, String(np.pin), `NetPort(${np.portType || np.type})`);
    }
    for (const gnd of [...(mod.grounds || []), ...(mod.groundPins || [])]) {
      recordNet('GND', num, gnd.comp, String(gnd.pin), 'Ground');
    }
    for (const pg of mod.pinGroups || []) {
      const net = pg.flag?.net || pg.port?.net || pg.net;
      for (const p of pg.pins || []) {
        recordNet(net, num, pg.comp, String(p), `PinGroup(${pg.flag ? 'Flag' : pg.port ? 'Port' : 'Bus'})`);
      }
    }
    for (const rail of mod.rails || []) {
      const endNet = rail.flag?.net || rail.port?.net || rail.net;
      if (!rail.series || rail.series.length === 0) {
        recordNet(endNet, num, rail.from.comp, String(rail.from.pin), `Rail(${rail.name})`);
      } else {
        let firstTap = rail.series[0]?.tapBefore?.port?.net || rail.series[0]?.tapBefore?.flag?.net;
        recordNet(firstTap || `SERIES_IN_${rail.name}`, num, rail.from.comp, String(rail.from.pin), `RailSeriesStart(${rail.name})`);
        for (const s of rail.series) {
          if (s.tapBefore?.port) recordNet(s.tapBefore.port.net, num, s.component.id, 'in', 'TapBeforePort');
          if (s.tapBefore?.flag) recordNet(s.tapBefore.flag.net, num, s.component.id, 'in', 'TapBeforeFlag');
          if (s.tapAfter?.port) recordNet(s.tapAfter.port.net, num, s.component.id, 'out', 'TapAfterPort');
          if (s.tapAfter?.flag) recordNet(s.tapAfter.flag.net, num, s.component.id, 'out', 'TapAfterFlag');
        }
        if (endNet) {
          const lastSeriesComp = rail.series[rail.series.length - 1].component.id;
          recordNet(endNet, num, lastSeriesComp, 'out', `RailSeriesEnd(${rail.name})`);
        }
      }
      if (rail.divider) {
        const tapPortNet = rail.divider.tapPort?.net;
        if (tapPortNet) {
          recordNet(tapPortNet, num, rail.from.comp, String(rail.from.pin), `DividerTap(${rail.name})`);
        }
      }
    }
  }
}

console.log('\n=== RV1126 Pin Counts ===');
for (const cid of ['U1_PART1', 'U1_PART2', 'U1_PART3', 'U1_PART4', 'U1_PART5', 'U14', 'U19', 'U20']) {
  const wiredCount = Object.keys(compPinNets[cid] || {}).length;
  console.log(`${cid}: wired=${wiredCount}`);
}

const singleNets = [];
const multiNets = [];
for (const [net, locs] of Object.entries(netLocations)) {
  if (net.startsWith('SERIES_IN_')) continue;
  if (locs.length === 1) {
    singleNets.push({ net, loc: locs[0] });
  } else {
    multiNets.push({ net, count: locs.length, pages: [...new Set(locs.map(l => l.page))] });
  }
}
console.log(`\nMulti-point connected nets: ${multiNets.length}`);
console.log(`Single-point nets: ${singleNets.length}`);

// Note: PMIC_LDO8 and PMIC_LDO9 connect U14.5 -> C_LDO8.1 and U14.6 -> C_LDO9.1 across 02A & 02B (2 points each)
// Check for any unexpected single-point nets (excluding test-only/local decouple if any)
if (singleNets.length > 0) {
  console.log('\n--- ALL Single-Point Nets ---');
  for (const s of singleNets) {
    console.log(`  [${s.loc.page}] ${s.net} (${s.loc.comp}.${s.loc.pin}, ${s.loc.kind})`);
  }
}

if (totalCapacityViolations > 0 || singleNets.length > 0) {
  console.error(`\n[AUDIT FAILED] Capacity violations=${totalCapacityViolations}, Single-point nets=${singleNets.length}`);
  process.exit(1);
}

// Automated edge-case unit tests for SchCompiler.estimateCapacity & strictCapacity
console.log('\n=== Running SchCompiler.estimateCapacity Edge-Case Unit Tests ===');
function assertCond(cond, msg) {
  if (!cond) {
    console.error(`[UNIT TEST FAIL] ${msg}`);
    process.exit(1);
  }
}

// 1. Null / non-object input
assertCond(SchCompiler.estimateCapacity(null).ok === false, 'null spec must return ok=false');
assertCond(SchCompiler.estimateCapacity(undefined).ok === false, 'undefined spec must return ok=false');

// 2. Empty modules array
const emptyRes = SchCompiler.estimateCapacity({ pageName: 'Empty_Sheet', pageSize: 'A2', modules: [] });
assertCond(emptyRes.ok === true && emptyRes.bomCount === 0 && emptyRes.areaRatio === 0, 'empty modules spec must pass with 0 BOM');

// 3. Unknown pageSize
const badSizeRes = SchCompiler.estimateCapacity({ pageName: 'Bad_Size', pageSize: 'A99', modules: [] });
assertCond(badSizeRes.ok === false && badSizeRes.violations.some(v => v.includes('[UNKNOWN_PAGE_SIZE]')), 'unknown pageSize must fail');

// 4. Overloaded >50 BOM A2 spec + strictCapacity throw
const overloadedSpec = {
  pageName: 'Overloaded_A2',
  pageSize: 'A2',
  strictCapacity: true,
  modules: [
    {
      name: 'HUGE_MOD',
      origin: { x: 800, y: 800 },
      primaryComponents: Array.from({ length: 55 }, (_, i) => ({
        id: `R_OV_${i + 1}`,
        value: '10kΩ',
        offset: { x: (i % 10) * 80, y: Math.floor(i / 10) * -80 }
      }))
    }
  ]
};
const overRes = SchCompiler.estimateCapacity(overloadedSpec);
assertCond(overRes.ok === false && overRes.bomCount === 55 && overRes.violations.some(v => v.includes('[BOM_REDLINE_EXCEEDED]')), '55 BOM on A2 must trigger BOM_REDLINE_EXCEEDED');
let threwStrict = false;
try {
  SchCompiler.compileToJs(overloadedSpec);
} catch (err) {
  threwStrict = err.message.includes('strictCapacity');
}
assertCond(threwStrict, 'compileToJs must throw when strictCapacity=true and capacity is violated');

// 5. TitleBlock intrusion & boundary overflow detection
const intrudingSpec = {
  pageName: 'Intruding_A2',
  pageSize: 'A2',
  modules: [
    {
      name: 'TB_INTRUDER',
      origin: { x: 1950, y: 120 },
      primaryComponents: [{ id: 'R_TB1', value: '1kΩ', offset: { x: 0, y: 0 } }]
    },
    {
      name: 'EDGE_OVERFLOW',
      origin: { x: 15, y: 800 },
      primaryComponents: [{ id: 'R_ED1', value: '1kΩ', offset: { x: 0, y: 0 } }]
    }
  ]
};
const intrudeRes = SchCompiler.estimateCapacity(intrudingSpec);
assertCond(intrudeRes.ok === false && intrudeRes.violations.some(v => v.includes('[TITLEBLOCK_INTRUSION]')), 'TitleBlock intrusion must be caught');
assertCond(intrudeRes.violations.some(v => v.includes('[BOUNDARY_OVERFLOW]')), 'Boundary margin overflow must be caught');

// 6. NetPort left-border overflow (Screenshot 2 failure mode), bare series rail TitleBlock intrusion, stacked module overlap & SHEET_SPECS sync
assertCond(
  SchCompiler.SHEET_SPECS.A4.redlineBom === 15 &&
  SchCompiler.SHEET_SPECS.A3.redlineBom === 30 &&
  SchCompiler.SHEET_SPECS.A2.comfortBom === 45 &&
  SchCompiler.SHEET_SPECS.A2.redlineBom === 50,
  'SHEET_SPECS must match SKILL.md Rule 16 BOM thresholds'
);

const netPortEdgeSpec = {
  pageName: 'NetPort_Left_Overflow',
  pageSize: 'A2',
  modules: [
    {
      name: 'LEFT_EDGE_MOD',
      origin: { x: 200, y: 900 },
      primaryComponents: [{ id: 'U_EDGE', offset: { x: 0, y: 0 } }],
      netPorts: [{ comp: 'U_EDGE', pin: '1', net: 'OVERFLOW_SIG', direction: 'left', stubLength: 180 }]
    }
  ]
};
const npEdgeRes = SchCompiler.estimateCapacity(netPortEdgeSpec);
assertCond(
  npEdgeRes.ok === false && npEdgeRes.violations.some(v => v.includes('[BOUNDARY_OVERFLOW]')),
  'NetPort extending past left sheet margin must trigger BOUNDARY_OVERFLOW'
);

const seriesTbSpec = {
  pageName: 'Series_TB_Intruder',
  pageSize: 'A2',
  modules: [
    {
      name: 'SERIES_TB_MOD',
      origin: { x: 1650, y: 120 },
      primaryComponents: [{ id: 'R_START', value: '1kΩ', offset: { x: 0, y: 0 } }],
      rails: [
        {
          name: 'BARE_TB_RAIL',
          from: { comp: 'R_START', pin: '2' },
          direction: 'right',
          series: [{ component: { id: 'R_MID_TB', value: '10kΩ' }, wireLength: 90 }],
          length: 80
        }
      ]
    }
  ]
};
const seriesTbRes = SchCompiler.estimateCapacity(seriesTbSpec);
assertCond(
  seriesTbRes.ok === false && seriesTbRes.violations.some(v => v.includes('[TITLEBLOCK_INTRUSION]')),
  'Series rail entering TitleBlock without end flag/port must trigger TITLEBLOCK_INTRUSION'
);

const stackedModsSpec = {
  pageName: 'Stacked_Modules',
  pageSize: 'A2',
  modules: [
    {
      name: 'MOD_ALPHA',
      origin: { x: 800, y: 800 },
      primaryComponents: [{ id: 'U_ALPHA', offset: { x: 0, y: 0 } }]
    },
    {
      name: 'MOD_BETA',
      origin: { x: 800, y: 800 },
      primaryComponents: [{ id: 'U_BETA', offset: { x: 0, y: 0 } }]
    }
  ]
};
const stackedRes = SchCompiler.estimateCapacity(stackedModsSpec);
assertCond(
  stackedRes.ok === false && stackedRes.violations.some(v => v.includes('[MODULE_OVERLAP]')),
  'Two modules stacked at identical origin must trigger MODULE_OVERLAP'
);

console.log('[UNIT TESTS PASSED] All 10 edge-case assertions verified!');
console.log('\n[AUDIT PASSED] 0 Capacity Violations, 0 Single-Point Nets!');
