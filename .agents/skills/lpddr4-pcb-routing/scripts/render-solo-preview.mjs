#!/usr/bin/env node
/**
 * High-Contrast Zoomed Solo-Layer Vector PNG Previewer (< 0.4s, Zero External Dependencies).
 *
 * Renders BGA-cropped, domain-colored, clutter-free Solo PNGs (`preview-L1.png`, `preview-L16.png`,
 * `preview-L19.png`, `preview-L2.png`, `preview-composite.png`) from `<baseline.json>` + `<patch.json>`
 * so the Agent can visually self-inspect curve aesthetics, concentric 45-deg fan arcs, S-waves, and
 * clearance touches after every incremental routing stage.
 *
 * Usage:
 *   node .agents/skills/lpddr4-pcb-routing/scripts/render-solo-preview.mjs <baseline.json> <patch.json> <outDir> [--soc U1] [--dram U19]
 */

import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import { sampleArc, checkClearance } from './lib/continuous-bus-primitives.mjs';

// Minimal CRC32 & PNG encoder (pure Node zlib)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tb = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
  return Buffer.concat([len, tb, data, crc]);
}

function encodeRgbaPng(w, h, rgba) {
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * stride + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// 5x7 bitmap font for clean top-left layer title
const FONT = {
  S: [0x0e,0x11,0x10,0x0e,0x01,0x11,0x0e], O: [0x0e,0x11,0x11,0x11,0x11,0x11,0x0e],
  L: [0x10,0x10,0x10,0x10,0x10,0x10,0x1f], C: [0x0e,0x11,0x10,0x10,0x10,0x11,0x0e],
  M: [0x11,0x1b,0x15,0x15,0x11,0x11,0x11], P: [0x1e,0x11,0x11,0x1e,0x10,0x10,0x10],
  I: [0x0e,0x04,0x04,0x04,0x04,0x04,0x0e], T: [0x1f,0x04,0x04,0x04,0x04,0x04,0x04],
  E: [0x1f,0x10,0x10,0x1e,0x10,0x10,0x1f], ' ': [0,0,0,0,0,0,0],
  '1': [0x04,0x0c,0x04,0x04,0x04,0x04,0x0e], '2': [0x0e,0x11,0x01,0x06,0x08,0x10,0x1f],
  '6': [0x0e,0x10,0x10,0x1e,0x11,0x11,0x0e], '9': [0x0e,0x11,0x11,0x0f,0x01,0x01,0x0e],
};

function createCanvas(w, h, bg = [13, 17, 23, 255]) {
  const buf = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = bg[0]; buf[i * 4 + 1] = bg[1]; buf[i * 4 + 2] = bg[2]; buf[i * 4 + 3] = bg[3];
  }
  const blend = (x, y, r, g, b, a = 1) => {
    if (x < 0 || x >= w || y < 0 || y >= h || a <= 0) return;
    const idx = (y * w + x) * 4;
    if (a >= 0.999) {
      buf[idx] = r; buf[idx + 1] = g; buf[idx + 2] = b; buf[idx + 3] = 255;
    } else {
      const ia = 1 - a;
      buf[idx] = Math.round(buf[idx] * ia + r * a);
      buf[idx + 1] = Math.round(buf[idx + 1] * ia + g * a);
      buf[idx + 2] = Math.round(buf[idx + 2] * ia + b * a);
    }
  };
  const drawDisk = (cx, cy, rad, col, alpha = 1) => {
    const x0 = Math.max(0, Math.floor(cx - rad - 1)), x1 = Math.min(w - 1, Math.ceil(cx + rad + 1));
    const y0 = Math.max(0, Math.floor(cy - rad - 1)), y1 = Math.min(h - 1, Math.ceil(cy + rad + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad + 0.75) {
          const cov = d <= rad - 0.5 ? 1 : Math.max(0, (rad + 0.75 - d) / 1.25);
          blend(x, y, col[0], col[1], col[2], cov * alpha);
        }
      }
    }
  };
  const drawRing = (cx, cy, rOuter, rInner, col, alpha = 0.85) => {
    const x0 = Math.max(0, Math.floor(cx - rOuter - 1)), x1 = Math.min(w - 1, Math.ceil(cx + rOuter + 1));
    const y0 = Math.max(0, Math.floor(cy - rOuter - 1)), y1 = Math.min(h - 1, Math.ceil(cy + rOuter + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d >= rInner - 0.7 && d <= rOuter + 0.7) {
          const cOut = d <= rOuter - 0.4 ? 1 : Math.max(0, (rOuter + 0.7 - d) / 1.1);
          const cIn = d >= rInner + 0.4 ? 1 : Math.max(0, (d - (rInner - 0.7)) / 1.1);
          blend(x, y, col[0], col[1], col[2], cOut * cIn * alpha);
        }
      }
    }
  };
  const drawThickSeg = (x1, y1, x2, y2, halfW, col, alpha = 1) => {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2) - halfW - 1.5));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(x1, x2) + halfW + 1.5));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2) - halfW - 1.5));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(y1, y2) + halfW + 1.5));
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
        const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        if (d <= halfW + 0.75) {
          const cov = d <= halfW - 0.45 ? 1 : Math.max(0, (halfW + 0.75 - d) / 1.2);
          blend(x, y, col[0], col[1], col[2], cov * alpha);
        }
      }
    }
  };
  const drawRectOutline = (x1, y1, x2, y2, col, fillAlpha = 0, borderAlpha = 0.7) => {
    const xa = Math.max(0, Math.round(Math.min(x1, x2))), xb = Math.min(w - 1, Math.round(Math.max(x1, x2)));
    const ya = Math.max(0, Math.round(Math.min(y1, y2))), yb = Math.min(h - 1, Math.round(Math.max(y1, y2)));
    if (fillAlpha > 0) {
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) blend(x, y, col[0], col[1], col[2], fillAlpha);
    }
    for (let x = xa; x <= xb; x++) { blend(x, ya, col[0], col[1], col[2], borderAlpha); blend(x, yb, col[0], col[1], col[2], borderAlpha); }
    for (let y = ya; y <= yb; y++) { blend(xa, y, col[0], col[1], col[2], borderAlpha); blend(xb, y, col[0], col[1], col[2], borderAlpha); }
  };
  const drawLabel = (text, ox, oy, scale, col) => {
    let cx = ox;
    for (const ch of text.toUpperCase()) {
      const g = FONT[ch] || FONT[' '];
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if ((g[r] >> (4 - c)) & 1) {
            for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) blend(cx + c * scale + dx, oy + r * scale + dy, col[0], col[1], col[2], 1);
          }
        }
      }
      cx += 6 * scale;
    }
  };
  return { buf, drawDisk, drawRing, drawThickSeg, drawRectOutline, drawLabel };
}

function netColor(net, layer) {
  const up = String(net || '').toUpperCase();
  if (!up || up === 'GND' || /^V(CC|DD)/.test(up)) return [115, 201, 145]; // soft sage green for L2 power/GND stubs
  if (/ZQ|VREF/.test(up)) return [190, 210, 225];
  if (/RESET/.test(up)) return [186, 135, 255];
  if (/^(?:LP)?DDR4?_(?:CK|CLK)|^DDR_A(?:4|10)$/.test(up)) {
    return /[NC]$|^DDR_A10$/.test(up) ? [225, 232, 240] : [255, 218, 68];
  }
  const mDq = up.match(/DQ(\d+)$/);
  const mDm = up.match(/DMI?(\d+)$/);
  const mDqs = up.match(/DQS(\d+)/);
  if (mDqs) return [247, 89, 171]; // vibrant magenta for DQS strobes
  const bIdx = mDq ? Math.floor(Number(mDq[1]) / 8) : (mDm ? Number(mDm[1]) : -1);
  if (bIdx === 0) return [73, 230, 108];  // emerald green
  if (bIdx === 1) return [54, 215, 247];  // bright sky-cyan
  if (bIdx === 2) return [255, 156, 42];  // warm orange
  if (bIdx === 3) return [92, 148, 255];  // royal blue
  const caB = new Set(['DDR_A15','DDR_CKE','DDR_CS0N','DDR_ACTN','DDR_ODT0','DDR_A3','DDR_A1','DDR_BA1','DDR_A16','DDR_A14','DDR_A5']);
  if (layer !== 1 && caB.has(up)) return [245, 92, 184];
  return [250, 216, 56]; // warm gold for CA
}

// Parse CLI
const args = process.argv.slice(2);
let socDes = 'U1', dramDes = 'U19';
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--soc') socDes = args[++i];
  else if (args[i] === '--dram') dramDes = args[++i];
  else pos.push(args[i]);
}
if (pos.length < 3) {
  console.error('Usage: node render-solo-preview.mjs <baseline.json> <patch.json> <outDir> [--soc U1] [--dram U19]');
  process.exit(1);
}
const [basePath, patchPath, outDir] = pos;
const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
const patch = JSON.parse(fs.readFileSync(patchPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

// Apply component placement delta from patch.placements onto baseline pads if baseline was pre-placement
const compOrig = new Map((base.components || []).map((c) => [c.designator, c]));
const placeMap = new Map((patch.placements || []).map((c) => [c.designator, c]));
const pads = (base.pads || []).map((p) => {
  const pl = placeMap.get(p.component);
  const or = compOrig.get(p.component);
  if (!pl || !or) return { ...p };
  const dRot = (((pl.rotation ?? or.rotation ?? 0) - (or.rotation ?? 0)) * Math.PI) / 180;
  const dx = p.x - or.x, dy = p.y - or.y;
  const cos = Math.cos(dRot), sin = Math.sin(dRot);
  return {
    ...p,
    layer: pl.layer ?? p.layer,
    x: pl.x + dx * cos - dy * sin,
    y: pl.y + dx * sin + dy * cos,
  };
});

const bgaPads = pads.filter((p) => p.component === socDes || p.component === dramDes);
const bboxOf = (list, pad = 20) => {
  if (!list.length) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const q of list) {
    if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
  }
  return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };
};
const socBox = bboxOf(pads.filter((p) => p.component === socDes), 22);
const dramBox = bboxOf(pads.filter((p) => p.component === dramDes), 22);
const joint = bboxOf(bgaPads.length ? bgaPads : pads, 108);

const W = 1120;
const scale = (W - 64) / Math.max(100, joint.maxX - joint.minX);
const H = Math.min(2200, Math.max(900, Math.round((joint.maxY - joint.minY) * scale + 96)));
const sx = (wx) => 32 + (wx - joint.minX) * scale;
const sy = (wy) => 56 + (joint.maxY - wy) * scale; // Y-up world -> screen Y-down

const vias = patch.vias || base.vias || [];
const lines = (patch.lines || []).map((l) => ({ ...l, kind: 'Line', width: l.width ?? l.lineWidth ?? 3.5 }));
const arcs = (patch.arcs || []).map((a) => ({ ...a, kind: 'Arc', width: a.width ?? a.lineWidth ?? 3.5 }));
const allPrims = [...lines, ...arcs];

function renderLayer(title, targetLayers, fileName, showL2Bodies = false) {
  const cv = createCanvas(W, H, [13, 17, 23, 255]);
  // Subtle SoC & DRAM component outlines
  for (const b of [socBox, dramBox]) {
    if (b) cv.drawRectOutline(sx(b.minX), sy(b.maxY), sx(b.maxX), sy(b.minY), [68, 76, 88], 0, 0.55);
  }
  // L2 passive courtyard boxes ONLY on Solo L2 (zero green-box visual clutter on L1/L16/L19!)
  if (showL2Bodies) {
    for (const pl of patch.placements || []) {
      if (pl.designator === socDes || pl.designator === dramDes || (pl.layer && pl.layer !== 2)) continue;
      const is0201 = /^C_D\d|^C0201/i.test(pl.designator) || !/BULK|18_[AB]|0402|R_/i.test(pl.designator);
      const rot = ((pl.rotation || 0) % 180 + 180) % 180;
      const vert = rot >= 45 && rot <= 135;
      const cw = (vert ? (is0201 ? 36.8 : 44) : (is0201 ? 60.1 : 72)) / 2;
      const ch = (vert ? (is0201 ? 60.1 : 72) : (is0201 ? 36.8 : 44)) / 2;
      cv.drawRectOutline(sx(pl.x - cw), sy(pl.y + ch), sx(pl.x + cw), sy(pl.y - ch), [46, 160, 88], 0.14, 0.65);
    }
  }
  // Subtle BGA pad markers & clean grey via rings
  for (const p of bgaPads) {
    cv.drawDisk(sx(p.x), sy(p.y), Math.max(2.2, 4.2 * scale * 0.25), [46, 52, 62], 0.55);
  }
  for (const v of vias) {
    const rOut = Math.max(3.2, 5.0 * scale);
    const rIn = Math.max(1.5, 2.7 * scale);
    cv.drawRing(sx(v.x), sy(v.y), rOut, rIn, [138, 148, 160], 0.78);
  }
  // Draw tracks (lines + smooth sampled circular arcs)
  const layerPrims = allPrims.filter((p) => targetLayers.includes(Number(p.layer)));
  for (const p of layerPrims) {
    const col = netColor(p.net, Number(p.layer));
    const hw = Math.max(1.85, ((p.width || 3.5) / 2) * scale * 1.15);
    if (p.kind === 'Line') {
      cv.drawThickSeg(sx(p.startX), sy(p.startY), sx(p.endX), sy(p.endY), hw, col, 0.96);
    } else {
      const pts = sampleArc(p, 5);
      for (let i = 0; i < pts.length - 1; i++) {
        cv.drawThickSeg(sx(pts[i][0]), sy(pts[i][1]), sx(pts[i + 1][0]), sy(pts[i + 1][1]), hw, col, 0.96);
      }
    }
  }
  // Highlight any clearance violations on solo layers with bright red warning rings
  if (targetLayers.length === 1) {
    const L = targetLayers[0];
    const lPads = L === 1 ? bgaPads : (L === 2 ? pads.filter((p) => p.layer === 2) : []);
    const clr = checkClearance(layerPrims, L === 1 ? vias : vias, lPads, { minClrMil: 4.02, sameNetClrMil: 3.5 });
    for (const v of clr.violations.slice(0, 40)) {
      const hit = layerPrims.find((p) => p.net === v.netA);
      if (hit) cv.drawRing(sx((hit.startX + hit.endX) / 2), sy((hit.startY + hit.endY) / 2), 11, 8, [255, 77, 79], 0.95);
    }
  }
  cv.drawLabel(title, 20, 16, 2, [226, 232, 240]);
  const outPath = path.join(outDir, fileName);
  fs.writeFileSync(outPath, encodeRgbaPng(W, H, cv.buf));
  return outPath;
}

const t0 = Date.now();
const specs = [
  ['SOLO L1', [1], 'preview-L1.png', false],
  ['SOLO L16', [16], 'preview-L16.png', false],
  ['SOLO L19', [19], 'preview-L19.png', false],
  ['SOLO L2', [2], 'preview-L2.png', true],
  ['COMPOSITE', [2, 19, 16, 1], 'preview-composite.png', false],
];
const written = specs.map((s) => renderLayer(...s));

// Auto-archive every distinct visual iteration into `<outDir>/history/snap-NNN-HHMMSS/` so NO iteration render is ever lost!
try {
  const histRoot = path.join(outDir, 'history');
  fs.mkdirSync(histRoot, { recursive: true });
  const hashMap = {};
  for (const [, , fn] of specs) {
    const buf = fs.readFileSync(path.join(outDir, fn));
    hashMap[fn] = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  }
  const manifestPath = path.join(histRoot, 'manifest.jsonl');
  const prevLines = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, 'utf8').trim().split('\n').filter(Boolean) : [];
  const lastEntry = prevLines.length ? JSON.parse(prevLines[prevLines.length - 1]) : null;
  const changedFiles = specs.map((s) => s[2]).filter((fn) => !lastEntry || !lastEntry.hashes || lastEntry.hashes[fn] !== hashMap[fn]);
  if (changedFiles.length > 0) {
    const idx = String(prevLines.length + 1).padStart(3, '0');
    const now = new Date();
    const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map((v) => String(v).padStart(2, '0')).join('');
    const snapName = `snap-${idx}-${hhmmss}`;
    const snapDir = path.join(histRoot, snapName);
    fs.mkdirSync(snapDir, { recursive: true });
    for (const [, , fn] of specs) {
      fs.copyFileSync(path.join(outDir, fn), path.join(snapDir, fn));
    }
    const rec = {
      snap: snapName,
      isoTime: now.toISOString(),
      counts: { lines: lines.length, arcs: arcs.length, vias: vias.length },
      changedFiles,
      hashes: hashMap,
    };
    fs.appendFileSync(manifestPath, JSON.stringify(rec) + '\n');
  }
} catch (archErr) {
  console.warn('Preview history archive warning:', archErr.message);
}

console.log(`Rendered ${written.length} zoomed solo previews in ${Date.now() - t0}ms -> ${outDir}`);
