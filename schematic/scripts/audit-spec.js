#!/usr/bin/env node
/**
 * Generic Offline Schematic DSL Capacity & Net-Topology Auditor.
 * Usage: node schematic/scripts/audit-spec.js <spec.js|spec.json>
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { SchCompiler } from '../compiler/sch-compiler.js';

// ============================================================================
// MODE 1: SCHEMATIC DSL AUDIT
// ============================================================================
async function runSchAudit(args) {
  const targetPath = args[0];
  if (!targetPath || !fs.existsSync(targetPath)) {
    console.error('Missing or nonexistent schematic spec path:', targetPath);
    process.exit(1);
  }

  

  let sheets = [];
  if (targetPath.endsWith('.json')) {
    const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    sheets = Array.isArray(raw) ? raw : (raw.sheets || raw.pages || [raw]);
  } else {
    const mod = await import(pathToFileURL(path.resolve(targetPath)).href);
    if (typeof mod.getDdrOnlySpecs === 'function') sheets = mod.getDdrOnlySpecs();
    else if (typeof mod.getSpecs === 'function') sheets = mod.getSpecs();
    else if (Array.isArray(mod.specs)) sheets = mod.specs;
    else if (Array.isArray(mod.default)) sheets = mod.default;
    else {
      // Fallback: collect all getPage*Spec functions
      for (const [k, v] of Object.entries(mod)) {
        if (/^get.*Spec$/i.test(k) && typeof v === 'function') {
          sheets.push(v());
        }
      }
    }
  }

  if (sheets.length === 0) {
    console.error('No schematic sheet specs found in', targetPath);
    process.exit(1);
  }

  const capacityReport = [];
  let totalCapacityViolations = 0;
  const netLocations = new Map();
  const compPinNets = new Map();
  const bomDesignators = new Map();
  const duplicateDesignators = [];
  const capOrientationIssues = [];
  const strayNonDdrNets = [];

  function recordNet(net, pageName, comp, pin, kind) {
    if (!net) return;
    if (!netLocations.has(net)) netLocations.set(net, []);
    netLocations.get(net).push({ page: pageName, comp, pin, kind });
    if (comp && pin) {
      const ck = `${comp}.${pin}`;
      if (!compPinNets.has(ck)) compPinNets.set(ck, new Set());
      compPinNets.get(ck).add(net);
    }
  }

  function registerComp(c, pageName, context) {
    if (!c) return;
    const des = String(c.designator || c.id || '');
    if (des && c.addIntoBom !== false && !/^U1(_PART\d+)?$/i.test(des)) {
      if (bomDesignators.has(des)) {
        duplicateDesignators.push({ designator: des, pages: [bomDesignators.get(des), pageName] });
      } else {
        bomDesignators.set(des, pageName);
      }
    }
    // Check 0201 capacitor rotation on horizontal cap-bank rails
    const is0201Cap =
      /^C/i.test(des) &&
      (/0201|CL03A104|GRM033C80|C307383|C385023/i.test(JSON.stringify(c)));
    if (is0201Cap && Number(c.rotation || 0) !== 0 && context === 'branch') {
      capOrientationIssues.push({
        page: pageName,
        designator: des,
        rotation: c.rotation,
        note: 'LCSC 0201 cap symbol is already vertical at rotation:0; rotation!=0 on horizontal rail risks COLINEAR-WIRE-OVERLAP',
      });
    }
  }

  for (const rawSheet of sheets) {
    const spec = rawSheet.spec || rawSheet;
    const pageName = spec.pageName || rawSheet.name || 'unnamed';
    const cap = SchCompiler.estimateCapacity(spec);
    totalCapacityViolations += cap.violations.length;
    capacityReport.push({
      pageName,
      pageSize: cap.pageSize,
      bomCount: cap.bomCount,
      moduleCount: cap.moduleCount,
      portCount: cap.portCount,
      flagCount: cap.flagCount,
      areaRatio: cap.areaRatio,
      ok: cap.ok,
      violations: cap.violations,
      warnings: cap.warnings,
    });

    for (const mod of spec.modules || []) {
      for (const c of mod.primaryComponents || []) registerComp(c, pageName, 'primary');
      for (const np of mod.netPorts || []) {
        recordNet(np.net, pageName, np.comp, String(np.pin), `NetPort(${np.portType || np.type || ''})`);
      }
      for (const gnd of [...(mod.grounds || []), ...(mod.groundPins || [])]) {
        recordNet('GND', pageName, gnd.comp, String(gnd.pin), 'Ground');
      }
      for (const pg of mod.pinGroups || []) {
        const net = pg.flag?.net || pg.port?.net || pg.net;
        for (const p of pg.pins || []) {
          recordNet(net, pageName, pg.comp, String(p), 'PinGroup');
        }
      }
      for (const rail of mod.rails || []) {
        const endNet = rail.flag?.net || rail.port?.net || rail.net;
        for (const b of [...(rail.branchesBefore || []), ...(rail.branches || [])]) {
          if (b.component) {
            registerComp(b.component, pageName, 'branch');
            recordNet(endNet || rail.name, pageName, b.component.designator || b.component.id, '1', 'Branch');
            if (b.toGround !== false) {
              recordNet('GND', pageName, b.component.designator || b.component.id, '2', 'BranchGND');
            }
          }
        }
        if (!rail.series || rail.series.length === 0) {
          if (rail.from) recordNet(endNet, pageName, rail.from.comp, String(rail.from.pin), `Rail(${rail.name})`);
        } else {
          for (const s of rail.series) {
            if (s.component) registerComp(s.component, pageName, 'series');
            if (s.tapBefore?.port) recordNet(s.tapBefore.port.net, pageName, s.component?.id, 'in', 'TapBeforePort');
            if (s.tapBefore?.flag) recordNet(s.tapBefore.flag.net, pageName, s.component?.id, 'in', 'TapBeforeFlag');
            if (s.tapAfter?.port) recordNet(s.tapAfter.port.net, pageName, s.component?.id, 'out', 'TapAfterPort');
            if (s.tapAfter?.flag) recordNet(s.tapAfter.flag.net, pageName, s.component?.id, 'out', 'TapAfterFlag');
          }
          if (endNet) {
            const last = rail.series[rail.series.length - 1];
            recordNet(endNet, pageName, last.component?.id, 'out', `RailSeriesEnd(${rail.name})`);
          }
        }
      }
    }
  }

  const singlePinNets = [];
  for (const [net, locs] of netLocations.entries()) {
    if (locs.length < 2) {
      singlePinNets.push({ net, locs });
    }
    
  }

  const pinConflicts = [];
  for (const [ck, nets] of compPinNets.entries()) {
    if (nets.size > 1) {
      pinConflicts.push({ pin: ck, nets: [...nets] });
    }
  }

  const hardFailures = [];
  if (totalCapacityViolations > 0) hardFailures.push(`capacityViolations=${totalCapacityViolations}`);
  if (singlePinNets.length > 0) hardFailures.push(`singlePinNets=${singlePinNets.length}`);
  if (pinConflicts.length > 0) hardFailures.push(`pinConflicts=${pinConflicts.length}`);
  if (duplicateDesignators.length > 0) hardFailures.push(`duplicateDesignators=${duplicateDesignators.length}`);
  if (capOrientationIssues.length > 0) hardFailures.push(`capOrientationIssues=${capOrientationIssues.length}`);

  const report = {
    mode: 'sch',
    verdict: hardFailures.length === 0 ? 'PASS' : 'FAIL',
    hardFailures,
    sheets: capacityReport,
    totalNets: netLocations.size,
    singlePinNets,
    pinConflicts,
    duplicateDesignators,
    capOrientationIssues,
    strayNonDdrNets,
  };

  console.log(JSON.stringify(report, null, 2));
  if (hardFailures.length > 0) process.exit(2);
}


await runSchAudit(process.argv.slice(2));
