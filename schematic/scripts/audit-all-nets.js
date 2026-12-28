#!/usr/bin/env node
/**
 * Generic Multi-Page Offline Schematic DSL Capacity & Cross-Sheet Net Auditor.
 *
 * Usage:
 *   node schematic/scripts/audit-all-nets.js <page01.js> [page02.js ...]
 *   node schematic/scripts/audit-all-nets.js --self-test
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { SchCompiler } from '../compiler/sch-compiler.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function runCapacitySelfTests() {
  console.log('=== Running SchCompiler.estimateCapacity Edge-Case Unit Tests ===');
  assert(
    SchCompiler.SHEET_SPECS.A4.redlineBom === 15 &&
      SchCompiler.SHEET_SPECS.A3.redlineBom === 30 &&
      SchCompiler.SHEET_SPECS.A2.redlineBom === 50,
    'SHEET_SPECS must match SKILL.md Rule 16 BOM thresholds'
  );

  const okSpec = {
    pageName: 'Test_OK_A4',
    pageSize: 'A4',
    modules: [
      {
        name: 'MOD_A',
        primaryComponents: [{ id: 'U1', keyword: 'AMS1117-3.3', x: 300, y: 500 }],
        rails: [],
      },
    ],
  };
  const rOk = SchCompiler.estimateCapacity(okSpec);
  assert(rOk.ok === true && rOk.violations.length === 0, 'Minimal valid A4 spec must pass');

  const overBomSpec = {
    pageName: 'Test_OverBOM_A4',
    pageSize: 'A4',
    modules: [
      {
        name: 'MOD_CROWDED',
        primaryComponents: Array.from({ length: 18 }, (_, i) => ({
          id: `R${i + 1}`,
          keyword: '0402_RES',
          x: 150 + (i % 6) * 120,
          y: 650 - Math.floor(i / 6) * 120,
        })),
      },
    ],
  };
  const rOver = SchCompiler.estimateCapacity(overBomSpec);
  assert(rOver.ok === false && rOver.violations.length > 0, 'Over-redline A4 BOM must report violation');
  console.log('[UNIT TESTS PASSED] SchCompiler.estimateCapacity assertions verified!');
}

async function loadSpecsFromPath(p) {
  const full = path.resolve(p);
  if (!fs.existsSync(full)) throw new Error(`Spec path not found: ${full}`);
  if (fs.statSync(full).isDirectory()) {
    const out = [];
    for (const f of fs.readdirSync(full).sort()) {
      if (/\.(m?js|json)$/i.test(f)) out.push(...(await loadSpecsFromPath(path.join(full, f))));
    }
    return out;
  }
  if (full.endsWith('.json')) {
    const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
    return Array.isArray(raw) ? raw : raw.sheets || raw.pages || [raw];
  }
  const mod = await import(pathToFileURL(full).href);
  if (typeof mod.getSpecs === 'function') return mod.getSpecs();
  if (Array.isArray(mod.specs)) return mod.specs;
  if (Array.isArray(mod.default)) return mod.default;
  const collected = [];
  for (const [k, v] of Object.entries(mod)) {
    if (/^get.*Spec$/i.test(k) && typeof v === 'function') collected.push(v());
  }
  return collected;
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--self-test')) {
  runCapacitySelfTests();
  if (args.filter((a) => a !== '--self-test').length === 0) process.exit(0);
}

const specs = [];
for (const a of args.filter((x) => !x.startsWith('--'))) {
  specs.push(...(await loadSpecsFromPath(a)));
}

let totalViolations = 0;
const netPins = new Map();
const record = (net, loc) => {
  if (!net) return;
  if (!netPins.has(net)) netPins.set(net, []);
  netPins.get(net).push(loc);
};

for (const raw of specs) {
  const spec = raw.spec || raw;
  const cap = SchCompiler.estimateCapacity(spec);
  console.log(
    `[${spec.pageName || 'Sheet'}] (${cap.pageSize}): BOM=${cap.bomCount}, Modules=${cap.moduleCount}, AreaRatio=${cap.areaRatio}, Status=${cap.ok ? 'PASS' : 'FAIL'}`
  );
  for (const v of cap.violations) {
    console.error(`  [VIOLATION] ${v}`);
    totalViolations++;
  }
  for (const mod of spec.modules || []) {
    for (const np of mod.netPorts || []) record(np.net, `${spec.pageName}:${np.comp}.${np.pin}`);
    for (const g of [...(mod.grounds || []), ...(mod.groundPins || [])]) record('GND', `${spec.pageName}:${g.comp}.${g.pin}`);
    for (const pg of mod.pinGroups || []) {
      const net = pg.flag?.net || pg.port?.net || pg.net;
      for (const pin of pg.pins || []) record(net, `${spec.pageName}:${pg.comp}.${pin}`);
    }
    for (const r of mod.rails || []) {
      const endNet = r.flag?.net || r.port?.net || r.net;
      if (r.from && endNet) record(endNet, `${spec.pageName}:${r.from.comp}.${r.from.pin}`);
      for (const b of [...(r.branchesBefore || []), ...(r.branches || [])]) {
        if (b.component) {
          record(endNet || r.name, `${spec.pageName}:${b.component.designator || b.component.id}.1`);
          if (b.toGround !== false) record('GND', `${spec.pageName}:${b.component.designator || b.component.id}.2`);
        }
      }
    }
  }
}

const singlePin = [...netPins.entries()].filter(([, locs]) => locs.length < 2);
console.log(`Connected multi-pin nets: ${netPins.size - singlePin.length}, Single-pin nets: ${singlePin.length}`);
if (totalViolations > 0 || singlePin.length > 0) {
  if (singlePin.length > 0) console.error('Single-pin nets:', singlePin.slice(0, 15));
  process.exit(2);
}
console.log('[AUDIT PASSED] 0 Capacity Violations, 0 Single-Pin Nets!');
