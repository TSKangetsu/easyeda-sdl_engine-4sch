#!/usr/bin/env node
/**
 * Live EasyEDA Pro DDR DRC, Pour & Power-Ball Fanout Inspector.
 *
 * Usage:
 *   node .agents/skills/lpddr4-pcb-routing/scripts/check-live-ddr-drc.mjs [projectTitleFilter]
 *
 * Connects to the active EasyEDA Pro PCB session via LcedaBridge and reports:
 *   1. Native EasyEDA Pro DRC Clearance Errors split into DDR vs Non-DDR
 *   2. DDR Connection Errors (signals, ZQ/RZQ/VREF calibration, VCC_DDR/VCC1V8_DDR)
 *   3. Internal copper pour definitions (L15/L17/L18/L20) & L20 continuous reference check
 *   4. BGA VCC_DDR / VCC1V8_DDR (VDD2/VDDQ/VDD1) ball fanout coverage on SoC & DRAM
 */

import path from 'path';
import { pathToFileURL } from 'url';

const filter = process.argv[2] || '';
const bridgeUrl = new URL('../../../../packages/bridge/lceda-bridge.js', import.meta.url).href;
const { LcedaBridge } = await import(bridgeUrl);

const b = new LcedaBridge();
const ss = await b.listSessions();
const s = (filter ? ss.find(x => x.status === 'alive' && x.title && x.title.includes(filter)) : null)
  || ss.find(x => x.status === 'alive');
if (!s) {
  console.error('No alive EasyEDA Pro session found.');
  process.exit(1);
}

const res = await b.invoke(s.sessionId, `
  const pours = ((await eda.pcb_PrimitivePour.getAll()) || []).map(p => ({
    name: p.getState_PourName ? p.getState_PourName() : null,
    net: p.getState_Net ? p.getState_Net() : null,
    layer: p.getState_Layer ? p.getState_Layer() : null,
    fill: p.getState_PourFillMethod ? p.getState_PourFillMethod() : null,
  }));

  const l20List = pours.filter(p => Number(p.layer) === 20);
  const l20Nets = [...new Set(l20List.map(p => String(p.net || '')).filter(Boolean))];
  const l20Pours = {
    count: l20List.length,
    nets: l20Nets,
    hasReferencePour: l20Nets.some(n => /^(GND|VCC_DDR|VDD2|VDDQ)$/i.test(n)),
    has1v8Island: l20Nets.some(n => /^(VCC1V8_DDR|VDD1)$/i.test(n)),
    pours: l20List,
  };

  // Query pads, vias, lines, and arcs for BGA power-ball fanout verification
  const rawPads = (await eda.pcb_PrimitivePad.getAll()) || [];
  const rawVias = (await eda.pcb_PrimitiveVia.getAll()) || [];
  const rawLines = (await eda.pcb_PrimitiveLine.getAll()) || [];
  const rawArcs = (await eda.pcb_PrimitiveArc.getAll()) || [];

  const isDdrPowerNet = (n) => /^(VCC_DDR|VCC1V8_DDR|VDD2|VDDQ|VDD1|VDD_DDR)/i.test(String(n || ''));
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  const ptSegDist = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };

  const bgaPowerPads = [];
  for (const p of rawPads) {
    const net = String((p.getState_Net ? p.getState_Net() : p.net) || '');
    if (!isDdrPowerNet(net)) continue;
    const layer = Number(p.getState_Layer ? p.getState_Layer() : (p.layer ?? 1));
    if (layer !== 1) continue;
    const padNum = String((p.getState_PadNumber ? p.getState_PadNumber() : p.padNumber) || '');
    const comp = String((p.getState_Component ? p.getState_Component() : p.component) || '');
    // Identify BGA balls by alphanumeric grid pin (e.g. A1, AA12)
    if (!/^[A-Z]{1,2}\\d{1,2}$/i.test(padNum)) continue;
    const x = Number(p.getState_X ? p.getState_X() : p.x);
    const y = Number(p.getState_Y ? p.getState_Y() : p.y);
    const padGeom = p.getState_Pad ? p.getState_Pad() : null;
    const padR = Array.isArray(padGeom) && Number(padGeom[1]) > 0 ? Number(padGeom[1]) / 2 : 7.2;
    bgaPowerPads.push({ component: comp, padNumber: padNum, net, x, y, r: padR });
  }

  const viasByNet = new Map();
  for (const v of rawVias) {
    const net = String((v.getState_Net ? v.getState_Net() : v.net) || '');
    if (!isDdrPowerNet(net)) continue;
    const x = Number(v.getState_X ? v.getState_X() : v.x);
    const y = Number(v.getState_Y ? v.getState_Y() : v.y);
    const diam = Number(v.getState_Diameter ? v.getState_Diameter() : (v.diameter || 10));
    if (!viasByNet.has(net)) viasByNet.set(net, []);
    viasByNet.get(net).push({ x, y, r: diam / 2 });
  }

  const l1CopperByNet = new Map();
  const pushCopper = (net, item) => {
    if (!l1CopperByNet.has(net)) l1CopperByNet.set(net, []);
    l1CopperByNet.get(net).push(item);
  };
  for (const l of rawLines) {
    const net = String((l.getState_Net ? l.getState_Net() : l.net) || '');
    const layer = Number(l.getState_Layer ? l.getState_Layer() : l.layer);
    if (!isDdrPowerNet(net) || layer !== 1) continue;
    const sx = Number(l.getState_StartX ? l.getState_StartX() : l.startX);
    const sy = Number(l.getState_StartY ? l.getState_StartY() : l.startY);
    const ex = Number(l.getState_EndX ? l.getState_EndX() : l.endX);
    const ey = Number(l.getState_EndY ? l.getState_EndY() : l.endY);
    const w = Number(l.getState_LineWidth ? l.getState_LineWidth() : (l.width || 4));
    pushCopper(net, { kind: 'line', sx, sy, ex, ey, hw: w / 2 });
  }
  for (const a of rawArcs) {
    const net = String((a.getState_Net ? a.getState_Net() : a.net) || '');
    const layer = Number(a.getState_Layer ? a.getState_Layer() : a.layer);
    if (!isDdrPowerNet(net) || layer !== 1) continue;
    const sx = Number(a.getState_StartX ? a.getState_StartX() : a.startX);
    const sy = Number(a.getState_StartY ? a.getState_StartY() : a.startY);
    const ex = Number(a.getState_EndX ? a.getState_EndX() : a.endX);
    const ey = Number(a.getState_EndY ? a.getState_EndY() : a.endY);
    const w = Number(a.getState_LineWidth ? a.getState_LineWidth() : (a.width || 4));
    pushCopper(net, { kind: 'arc', sx, sy, ex, ey, hw: w / 2 });
  }

  // BFS from same-net vias through L1 same-net copper chains
  const reachedCopperByNet = new Map();
  for (const [net, items] of l1CopperByNet.entries()) {
    const netVias = viasByNet.get(net) || [];
    const visited = new Array(items.length).fill(false);
    const queue = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const hitsVia = netVias.some(v => {
        const tol = v.r + it.hw + 1.5;
        return it.kind === 'line'
          ? ptSegDist(v.x, v.y, it.sx, it.sy, it.ex, it.ey) <= tol
          : (dist(v.x, v.y, it.sx, it.sy) <= tol || dist(v.x, v.y, it.ex, it.ey) <= tol);
      });
      if (hitsVia) {
        visited[i] = true;
        queue.push(i);
      }
    }
    while (queue.length > 0) {
      const cur = items[queue.shift()];
      for (let j = 0; j < items.length; j++) {
        if (visited[j]) continue;
        const nxt = items[j];
        const tol = Math.max(cur.hw, nxt.hw) + 1.5;
        const connected =
          dist(cur.sx, cur.sy, nxt.sx, nxt.sy) <= tol ||
          dist(cur.sx, cur.sy, nxt.ex, nxt.ey) <= tol ||
          dist(cur.ex, cur.ey, nxt.sx, nxt.sy) <= tol ||
          dist(cur.ex, cur.ey, nxt.ex, nxt.ey) <= tol;
        if (connected) {
          visited[j] = true;
          queue.push(j);
        }
      }
    }
    reachedCopperByNet.set(net, items.filter((_, idx) => visited[idx]));
  }

  let connectedCount = 0;
  const unconnected = [];
  for (const pad of bgaPowerPads) {
    const netVias = viasByNet.get(pad.net) || [];
    const reached = reachedCopperByNet.get(pad.net) || [];
    const directVia = netVias.some(v => dist(pad.x, pad.y, v.x, v.y) <= pad.r + v.r + 1.0);
    const viaChain = !directVia && reached.some(it => {
      const tol = pad.r + it.hw + 1.5;
      return it.kind === 'line'
        ? ptSegDist(pad.x, pad.y, it.sx, it.sy, it.ex, it.ey) <= tol
        : (dist(pad.x, pad.y, it.sx, it.sy) <= tol || dist(pad.x, pad.y, it.ex, it.ey) <= tol);
    });
    if (directVia || viaChain) {
      connectedCount++;
    } else {
      unconnected.push({
        component: pad.component,
        padNumber: pad.padNumber,
        net: pad.net,
        x: +pad.x.toFixed(1),
        y: +pad.y.toFixed(1),
      });
    }
  }

  const powerBallFanout = {
    total: bgaPowerPads.length,
    connected: connectedCount,
    unconnectedCount: unconnected.length,
    unconnectedSample: unconnected.slice(0, 15),
  };

  const drc = (await eda.pcb_Drc.check(true, false, true)) || [];
  const ddrClearance = [];
  const otherClearance = [];
  const ddrConn = [];

  for (const cat of drc) {
    if (cat.name === 'Clearance Error') {
      for (const sub of (cat.list || [])) {
        for (const e of (sub.list || [])) {
          const ed = e.explanation && e.explanation.errData;
          const txt = ed ? ((ed.obj1Suffix || '') + ' <-> ' + (ed.obj2Suffix || '') + ' (L' + (ed.layerIds || []).join(',') + ')') : sub.name;
          if (/DDR|ZQ|VREF|U19|U1_/i.test(txt)) ddrClearance.push(sub.name + ': ' + txt);
          else otherClearance.push(sub.name + ': ' + txt);
        }
      }
    } else if (cat.name === 'Connection Error') {
      for (const sub of (cat.list || [])) {
        if (/DDR|ZQ|VREF/i.test(sub.name)) {
          ddrConn.push(sub.name + '(' + (sub.list ? sub.list.length : 1) + ')');
        }
      }
    }
  }

  return {
    pours,
    l20Pours,
    powerBallFanout,
    ddrClearanceCount: ddrClearance.length,
    ddrClearanceSample: ddrClearance.slice(0, 12),
    otherClearanceCount: otherClearance.length,
    ddrConnectionErrors: ddrConn,
  };
`);

console.log(JSON.stringify({ session: s.title, ...res }, null, 2));
if (
  res.ok &&
  res.value &&
  (res.value.ddrClearanceCount > 0 ||
    (res.value.ddrConnectionErrors && res.value.ddrConnectionErrors.length > 0) ||
    (res.value.powerBallFanout && res.value.powerBallFanout.unconnectedCount > 0))
) {
  process.exit(2);
}
