#!/usr/bin/env node
/**
 * Clean Solo-Layer & Composite Signal PNG Exporter for EasyEDA Pro.
 *
 * Usage:
 *   node .agents/skills/lpddr4-pcb-routing/scripts/export-clean-solo-layers.mjs \
 *     --out-dir <dir> [--project <filter>] [--pcb <nameOrUuid>] \
 *     [--focus U1,U19] [--layers 1,16,19,2] [--reset-drc-markers]
 *
 * Features:
 *   - Connects via LcedaBridge; NEVER calls eda.pcb_Drc.check() (keeps canvas free of DRC markers).
 *   - Optional --reset-drc-markers closes & re-opens the active PCB tab to clear stale DRC markers.
 *   - Hides internal pour layers (15, 17, 18, 20), ratline layer, and any DRC/marker layers.
 *   - Zooms to --focus components (if specified), exports composite-signals.png and solo-L<id>.png.
 *   - Always restores original layer visibilities and zoom in finally.
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const args = process.argv.slice(2);
let outDir = '';
let projectFilter = '';
let pcbFilter = '';
let focusComps = [];
let signalLayers = [1, 16, 19, 2];
let resetDrcMarkers = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out-dir') outDir = args[++i] || '';
  else if (a === '--project') projectFilter = args[++i] || '';
  else if (a === '--pcb') pcbFilter = args[++i] || '';
  else if (a === '--focus') focusComps = (args[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
  else if (a === '--layers') signalLayers = (args[++i] || '').split(',').map((s) => Number(s.trim())).filter(Number.isFinite);
  else if (a === '--reset-drc-markers') resetDrcMarkers = true;
}

if (!outDir) {
  console.error('Usage: node export-clean-solo-layers.mjs --out-dir <dir> [--project <filter>] [--pcb <nameOrUuid>] [--focus U1,U19] [--layers 1,16,19,2] [--reset-drc-markers]');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const bridgeUrl = pathToFileURL(path.resolve('src/bridge/lceda-bridge.js')).href;
const { LcedaBridge } = await import(bridgeUrl);

const b = new LcedaBridge();
const ss = await b.listSessions();
const s = (projectFilter ? ss.find((x) => x.status === 'alive' && x.title && x.title.includes(projectFilter)) : null)
  || ss.find((x) => x.status === 'alive');
if (!s) {
  console.error('No alive EasyEDA Pro session found.');
  process.exit(1);
}

// Optional PCB tab switch or DRC-marker reset
if (pcbFilter || resetDrcMarkers) {
  await b.invoke(s.sessionId, `
    const cur = await eda.dmt_Pcb.getCurrentPcbInfo();
    const target = ${JSON.stringify(pcbFilter)};
    const doReset = ${JSON.stringify(resetDrcMarkers)};
    let uuid = cur ? cur.uuid : null;
    if (target && eda.dmt_Pcb.getAllPcbsInfo) {
      const all = (await eda.dmt_Pcb.getAllPcbsInfo()) || [];
      const hit = all.find(p => p.uuid === target || (p.name && p.name.includes(target)));
      if (hit) uuid = hit.uuid;
    }
    if (doReset && uuid && eda.dmt_EditorControl && eda.dmt_EditorControl.closeDocument) {
      await eda.dmt_EditorControl.closeDocument(uuid).catch(() => {});
      await new Promise(r => setTimeout(r, 400));
    }
    if (uuid && eda.dmt_EditorControl && eda.dmt_EditorControl.openDocument) {
      await eda.dmt_EditorControl.openDocument(uuid).catch(() => {});
      await new Promise(r => setTimeout(r, 600));
    }
    return { uuid };
  `);
}

// Snapshot original layer visibilities
const origLayersRes = await b.invoke(s.sessionId, `
  const all = (await eda.pcb_Layer.getAllLayers()) || [];
  return all.map(l => ({
    id: l.id ?? l.layerId,
    name: l.name || '',
    visible: Boolean(l.layerStatus === 1 || l.visible === true),
  }));
`);
const origLayers = (origLayersRes && origLayersRes.ok && Array.isArray(origLayersRes.value)) ? origLayersRes.value : [];

const HIDE_ALWAYS = new Set([15, 17, 18, 20]);
const exported = [];

async function saveCanvasPng(filePath) {
  const res = await b.invoke(s.sessionId, `
    if (eda.dmt_EditorControl && eda.dmt_EditorControl.getCurrentDocumentImage) {
      const img = await eda.dmt_EditorControl.getCurrentDocumentImage();
      return { base64: typeof img === 'string' ? img : (img && img.data) || null };
    }
    if (eda.pcb_Document && eda.pcb_Document.exportToImage) {
      const img = await eda.pcb_Document.exportToImage({ format: 'png' });
      return { base64: typeof img === 'string' ? img : (img && img.data) || null };
    }
    return { base64: null };
  `);
  const raw = res && res.ok && res.value && res.value.base64;
  if (raw) {
    const clean = raw.replace(/^data:image\/\w+;base64,/, '');
    fs.writeFileSync(filePath, Buffer.from(clean, 'base64'));
    exported.push(filePath);
  }
}

try {
  // Hide internal pour layers, ratlines, and DRC/marker layers; focus zoom
  await b.invoke(s.sessionId, `
    const all = (await eda.pcb_Layer.getAllLayers()) || [];
    const hideIds = [];
    const showIds = ${JSON.stringify(signalLayers)};
    for (const l of all) {
      const id = Number(l.id ?? l.layerId);
      const name = String(l.name || '');
      if (${JSON.stringify([...HIDE_ALWAYS])}.includes(id) || /ratline|flyline|drc|error|marker/i.test(name)) {
        hideIds.push(id);
      }
    }
    if (hideIds.length && eda.pcb_Layer.setLayerInvisible) {
      await eda.pcb_Layer.setLayerInvisible(hideIds);
    }
    if (showIds.length && eda.pcb_Layer.setLayerVisible) {
      await eda.pcb_Layer.setLayerVisible(showIds);
    }
    const focus = ${JSON.stringify(focusComps)};
    if (focus.length && eda.pcb_PrimitivePad && eda.dmt_EditorControl && eda.dmt_EditorControl.zoomToRegion) {
      const pads = (await eda.pcb_PrimitivePad.getAll()) || [];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pads) {
        const comp = String((p.getState_Component ? p.getState_Component() : p.component) || '');
        if (!focus.includes(comp)) continue;
        const x = Number(p.getState_X ? p.getState_X() : p.x);
        const y = Number(p.getState_Y ? p.getState_Y() : p.y);
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
      if (Number.isFinite(minX)) {
        await eda.dmt_EditorControl.zoomToRegion(minX - 120, maxX + 120, minY - 120, maxY + 120);
      }
    }
    return { ok: true };
  `);

  // 1. Export composite-signals.png
  await saveCanvasPng(path.join(outDir, 'composite-signals.png'));

  // 2. Export solo-L<id>.png for each requested signal layer
  for (const lyr of signalLayers) {
    const others = signalLayers.filter((x) => x !== lyr);
    await b.invoke(s.sessionId, `
      if (eda.pcb_Layer.setLayerInvisible) await eda.pcb_Layer.setLayerInvisible(${JSON.stringify(others)});
      if (eda.pcb_Layer.setLayerVisible) await eda.pcb_Layer.setLayerVisible([${lyr}]);
      return { active: ${lyr} };
    `);
    await saveCanvasPng(path.join(outDir, `solo-L${lyr}.png`));
  }
} finally {
  // Always restore original layer visibilities & zoom
  await b.invoke(s.sessionId, `
    const orig = ${JSON.stringify(origLayers)};
    const toShow = orig.filter(l => l.visible).map(l => l.id);
    const toHide = orig.filter(l => !l.visible).map(l => l.id);
    if (toShow.length && eda.pcb_Layer.setLayerVisible) await eda.pcb_Layer.setLayerVisible(toShow);
    if (toHide.length && eda.pcb_Layer.setLayerInvisible) await eda.pcb_Layer.setLayerInvisible(toHide);
    if (eda.dmt_EditorControl && eda.dmt_EditorControl.zoomToAllPrimitives) {
      await eda.dmt_EditorControl.zoomToAllPrimitives().catch(() => {});
    }
    return { restored: orig.length };
  `).catch(() => {});
}

console.log(JSON.stringify({ session: s.title, outDir, signalLayers, exported }, null, 2));
