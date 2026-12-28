#!/usr/bin/env node
/**
 * Generic 1:1 High-Resolution Schematic Module Crop Exporter.
 *
 * Usage:
 *   node schematic/scripts/render-module-crops.js <spec1.js|dir> [--out schematic/test/crops]
 */
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { LcedaBridge } from '../../packages/bridge/lceda-bridge.js';

async function loadSpecs(p) {
  const full = path.resolve(p);
  if (fs.statSync(full).isDirectory()) {
    const out = [];
    for (const f of fs.readdirSync(full).sort()) {
      if (/\.(m?js|json)$/i.test(f)) out.push(...(await loadSpecs(path.join(full, f))));
    }
    return out;
  }
  if (full.endsWith('.json')) {
    const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
    return Array.isArray(raw) ? raw : raw.sheets || raw.pages || [raw];
  }
  const mod = await import(pathToFileURL(full).href);
  const collected = [];
  for (const [k, v] of Object.entries(mod)) {
    if (/^get.*Spec$/i.test(k) && typeof v === 'function') collected.push(v());
  }
  return collected;
}

export async function renderModuleCrops(specInputs = [], outDirArg = 'schematic/test/crops') {
  if (!specInputs.length) {
    console.error('Usage: node schematic/scripts/render-module-crops.js <spec.js|dir> [--out <dir>]');
    process.exit(1);
  }
  const specs = [];
  for (const s of specInputs) specs.push(...(await loadSpecs(s)));

  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();
  const outDir = path.resolve(outDirArg);
  fs.mkdirSync(outDir, { recursive: true });

  const generated = [];
  for (const raw of specs) {
    const spec = raw.spec || raw;
    const pageTitle = spec.pageName || spec.name;
    for (const mod of spec.modules || []) {
      const slug = String(mod.name || 'module').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const res = await bridge.invoke(
        session.sessionId,
        `
        const pages = (await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo()) || [];
        const pg = pages.find(p => p.name === ${JSON.stringify(pageTitle)});
        if (!pg) return { ok: false, error: 'Page not found: ' + ${JSON.stringify(pageTitle)} };
        const tabId = await eda.dmt_EditorControl.openDocument(pg.uuid);
        if (tabId) await eda.dmt_EditorControl.activateDocument(tabId).catch(() => {});
        const bbox = ${JSON.stringify(mod.bbox || null)};
        const blob = bbox
          ? await eda.sch_Document.renderRegion(bbox.minX - 60, bbox.minY - 60, bbox.maxX + 60, bbox.maxY + 60, 1600, 'png')
          : await eda.dmt_EditorControl.getCurrentRenderedAreaImage();
        const ab = await blob.arrayBuffer();
        const u8 = new Uint8Array(ab);
        let bin = '';
        for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
        return { ok: true, b64: btoa(bin) };
      `
      );
      if (res.ok && res.value?.ok && res.value.b64) {
        const outPath = path.join(outDir, `${pageTitle}-${slug}.png`);
        fs.writeFileSync(outPath, Buffer.from(res.value.b64, 'base64'));
        generated.push(outPath);
      }
    }
  }
  console.log(`Rendered ${generated.length} crops into ${outDir}`);
  return generated;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outDir = outIdx !== -1 ? args[outIdx + 1] : 'schematic/test/crops';
  const inputs = args.filter((_, i) => i !== outIdx && i !== (outIdx !== -1 ? outIdx + 1 : -1));
  await renderModuleCrops(inputs, outDir);
}
