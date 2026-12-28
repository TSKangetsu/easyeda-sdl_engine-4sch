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
 *   - Optional --reset-drc-markers saves, closes, re-opens, and activates the active PCB tab to clear stale DRC markers.
 *   - Uses scalar setLayerVisible(lid) / setLayerInvisible(lid) calls and selectLayer(lyr).
 *   - Hides internal pour layers (15, 17, 18, 20), ratline layer, and any DRC/marker layers (unless explicitly targeted in solo-L<id>.png).
 *   - Zooms to --focus components via pcb_PrimitiveComponent + pcb_SelectControl + zoomToSelectedPrimitives (fallback: zoomToBoardOutline).
 *   - Captures Blob PNG via dmt_EditorControl.getCurrentRenderedAreaImage() -> arrayBuffer -> base64, failing fast (exit 2) if 0 PNGs exported.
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

const bridgeUrl = new URL('../../../../packages/bridge/lceda-bridge.js', import.meta.url).href;
const { LcedaBridge } = await import(bridgeUrl);

const b = new LcedaBridge();
const ss = await b.listSessions();
const s = (projectFilter ? ss.find((x) => x.status === 'alive' && x.title && x.title.includes(projectFilter)) : null)
  || ss.find((x) => x.status === 'alive');
if (!s) {
  console.error('No alive EasyEDA Pro session found.');
  process.exit(1);
}

// Optional PCB tab switch or DRC-marker reset (NEVER calls eda.pcb_Drc.check)
if (pcbFilter || resetDrcMarkers) {
  await b.invoke(s.sessionId, `
    const cur = await eda.dmt_Pcb.getCurrentPcbInfo().catch(() => null);
    const target = ${JSON.stringify(pcbFilter)};
    const doReset = ${JSON.stringify(resetDrcMarkers)};
    let uuid = cur ? cur.uuid : null;
    if (target && eda.dmt_Pcb.getAllPcbsInfo) {
      const all = (await eda.dmt_Pcb.getAllPcbsInfo()) || [];
      const hit = all.find(p => p && (
        p.uuid === target ||
        (p.name && p.name.includes(target)) ||
        (p.parentBoardName && p.parentBoardName.includes(target))
      ));
      if (hit) uuid = hit.uuid;
    }
    const split = (eda.dmt_EditorControl && eda.dmt_EditorControl.getSplitScreenTree)
      ? await eda.dmt_EditorControl.getSplitScreenTree().catch(() => null)
      : null;
    const hitTab = split && Array.isArray(split.tabs)
      ? split.tabs.find(t => t && uuid && String(t.tabId || '').startsWith(uuid + '@'))
      : null;

    if (doReset && uuid) {
      if (eda.pcb_Document && eda.pcb_Document.save) {
        await eda.pcb_Document.save().catch(() => {});
      }
      if (hitTab && hitTab.tabId && eda.dmt_EditorControl && eda.dmt_EditorControl.closeDocument) {
        await eda.dmt_EditorControl.closeDocument(hitTab.tabId).catch(() => {});
        await new Promise(r => setTimeout(r, 400));
      }
      if (eda.dmt_EditorControl && eda.dmt_EditorControl.openDocument) {
        const newTabId = await eda.dmt_EditorControl.openDocument(uuid).catch(() => null);
        if (newTabId && eda.dmt_EditorControl.activateDocument) {
          await eda.dmt_EditorControl.activateDocument(newTabId).catch(() => {});
        }
        await new Promise(r => setTimeout(r, 600));
      }
    } else if (uuid && eda.dmt_EditorControl) {
      const tabId = (hitTab && hitTab.tabId) || (eda.dmt_EditorControl.openDocument ? await eda.dmt_EditorControl.openDocument(uuid).catch(() => null) : null);
      if (tabId && eda.dmt_EditorControl.activateDocument) {
        await eda.dmt_EditorControl.activateDocument(tabId).catch(() => {});
        await new Promise(r => setTimeout(r, 500));
      }
    }
    return { uuid };
  `);
}

// Snapshot original layer visibilities
const origLayersRes = await b.invoke(s.sessionId, `
  const all = (await eda.pcb_Layer.getAllLayers()) || [];
  return all.map(l => ({
    id: Number(l.id ?? l.layerId),
    name: String(l.name || ''),
    visible: Boolean(l.layerStatus === 1 || l.visible === true || l.isVisible === true),
  })).filter(l => Number.isFinite(l.id));
`);
const origLayers = (origLayersRes && origLayersRes.ok && Array.isArray(origLayersRes.value)) ? origLayersRes.value : [];

const HIDE_ALWAYS = [15, 17, 18, 20];
const HIDE_ALWAYS_SET = new Set(HIDE_ALWAYS);
const compositeLayers = signalLayers.filter((id) => !HIDE_ALWAYS_SET.has(id));
const compositeShow = compositeLayers.length > 0 ? compositeLayers : signalLayers;
const exported = [];

async function saveCanvasPng(filePath) {
  const res = await b.invoke(s.sessionId, `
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
      if (typeof img.data === 'string') {
        const idx = img.data.indexOf('base64,');
        return idx >= 0 ? img.data.slice(idx + 7) : img.data;
      }
      return null;
    };

    let img = null;
    if (eda.dmt_EditorControl && eda.dmt_EditorControl.getCurrentRenderedAreaImage) {
      img = await eda.dmt_EditorControl.getCurrentRenderedAreaImage().catch(() => null);
    }
    if (!img && eda.dmt_EditorControl && eda.dmt_EditorControl.getCurrentDocumentImage) {
      img = await eda.dmt_EditorControl.getCurrentDocumentImage().catch(() => null);
    }
    return { base64: await toBase64(img) };
  `);
  const raw = res && res.ok && res.value && res.value.base64;
  if (raw) {
    const clean = raw.replace(/^data:image\/\w+;base64,/, '');
    fs.writeFileSync(filePath, Buffer.from(clean, 'base64'));
    exported.push(filePath);
  }
}

try {
  // Hide internal pour layers, ratlines, and DRC/marker layers; show composite signal layers; focus zoom
  await b.invoke(s.sessionId, `
    const all = (await eda.pcb_Layer.getAllLayers()) || [];
    const hideAlways = ${JSON.stringify(HIDE_ALWAYS)};
    const showIds = ${JSON.stringify(compositeShow)};
    const hideIds = [];
    for (const l of all) {
      const id = Number(l.id ?? l.layerId);
      if (!Number.isFinite(id)) continue;
      const name = String(l.name || '');
      if (hideAlways.includes(id) || /ratline|flyline|drc|error|marker/i.test(name)) {
        if (!showIds.includes(id)) hideIds.push(id);
      }
    }
    for (const lid of hideIds) {
      await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
    }
    if (showIds.length > 0 && eda.pcb_Layer.selectLayer) {
      const bounceLyr = showIds.find((id) => id !== showIds[0]) ?? (showIds[0] === 1 ? 2 : 1);
      await eda.pcb_Layer.selectLayer(bounceLyr).catch(() => {});
      await new Promise(r => setTimeout(r, 150));
      await eda.pcb_Layer.selectLayer(showIds[0]).catch(() => {});
    }
    for (const lid of showIds) {
      await eda.pcb_Layer.setLayerVisible(lid).catch(() => {});
    }

    const focus = ${JSON.stringify(focusComps)};
    let zoomed = false;
    if (focus.length > 0 && eda.pcb_PrimitiveComponent && eda.pcb_SelectControl && eda.dmt_EditorControl) {
      const allComps = (await eda.pcb_PrimitiveComponent.getAll()) || [];
      const idByDes = {};
      for (const comp of allComps) {
        if (comp && comp.getState_Designator && comp.getState_PrimitiveId) {
          idByDes[comp.getState_Designator()] = comp.getState_PrimitiveId();
        }
      }
      const ids = focus.map(d => idByDes[d]).filter(Boolean);
      await eda.pcb_SelectControl.clearSelected().catch(() => {});
      if (ids.length > 0) {
        await eda.pcb_SelectControl.doSelectPrimitives(ids).catch(() => {});
        await eda.dmt_EditorControl.zoomToSelectedPrimitives().catch(() => {});
        await eda.pcb_SelectControl.clearSelected().catch(() => {});
        zoomed = true;
      }
    }
    if (!zoomed && eda.pcb_Document && eda.pcb_Document.zoomToBoardOutline) {
      await eda.pcb_Document.zoomToBoardOutline().catch(() => {});
    }
    await new Promise(r => setTimeout(r, 500));
    return { zoomed, hideCount: hideIds.length, showIds };
  `);

  // 1. Export composite-signals.png
  await saveCanvasPng(path.join(outDir, 'composite-signals.png'));

  // 2. Export solo-L<id>.png for each requested layer (allowing explicit plane layers such as L20)
  for (const lyr of signalLayers) {
    const hideForSolo = [...new Set([...signalLayers, ...HIDE_ALWAYS])].filter((x) => x !== lyr);
    await b.invoke(s.sessionId, `
      const all = (await eda.pcb_Layer.getAllLayers()) || [];
      const hideIds = new Set(${JSON.stringify(hideForSolo)});
      for (const l of all) {
        const id = Number(l.id ?? l.layerId);
        const name = String(l.name || '');
        if (Number.isFinite(id) && id !== ${lyr} && /ratline|flyline|drc|error|marker/i.test(name)) {
          hideIds.add(id);
        }
      }
      for (const lid of hideIds) {
        await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
      }
      if (eda.pcb_Layer.selectLayer) {
        await eda.pcb_Layer.setLayerVisible(13).catch(() => {});
        await eda.pcb_Layer.selectLayer(13).catch(() => {});
        await new Promise(r => setTimeout(r, 200));
      }
      for (const lid of hideIds) {
        await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
      }
      await eda.pcb_Layer.setLayerVisible(${lyr}).catch(() => {});
      if (eda.pcb_Layer.selectLayer) {
        await eda.pcb_Layer.selectLayer(${lyr}).catch(() => {});
      }
      await new Promise(r => setTimeout(r, 800));
      if (eda.dmt_EditorControl && eda.dmt_EditorControl.getCurrentRenderedAreaImage) {
        await eda.dmt_EditorControl.getCurrentRenderedAreaImage().catch(() => null);
      }
      await new Promise(r => setTimeout(r, 300));
      return { active: ${lyr} };
    `);
    await saveCanvasPng(path.join(outDir, `solo-L${lyr}.png`));
  }
} finally {
  // Always restore original layer visibilities & zoom using scalar calls
  await b.invoke(s.sessionId, `
    const orig = ${JSON.stringify(origLayers)};
    const toShow = orig.filter(l => l.visible).map(l => l.id);
    const toHide = orig.filter(l => !l.visible).map(l => l.id);
    for (const lid of toShow) {
      await eda.pcb_Layer.setLayerVisible(lid).catch(() => {});
    }
    for (const lid of toHide) {
      await eda.pcb_Layer.setLayerInvisible(lid).catch(() => {});
    }
    if (eda.pcb_Document && eda.pcb_Document.zoomToBoardOutline) {
      await eda.pcb_Document.zoomToBoardOutline().catch(() => {});
    } else if (eda.dmt_EditorControl && eda.dmt_EditorControl.zoomToAllPrimitives) {
      await eda.dmt_EditorControl.zoomToAllPrimitives().catch(() => {});
    }
    return { restored: orig.length };
  `).catch(() => {});
}

console.log(JSON.stringify({ session: s.title, outDir, signalLayers, exported }, null, 2));
if (exported.length === 0) {
  console.error('ERROR: 0 PNGs were exported. Verify EasyEDA Pro active PCB tab and rendering API.');
  process.exit(2);
}
