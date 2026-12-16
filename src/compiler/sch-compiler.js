/**
 * Declarative Schematic Compiler for EasyEDA Pro
 * Compiles high-level component declarations into EasyEDA execution runtime
 * 
 * Coordinate System:
 * - EasyEDA Schematic: +X is RIGHT, -X is LEFT, +Y is UP, -Y is DOWN.
 */

export class SchCompiler {
  /**
   * Official EasyEDA Pro system sheet symbols, dimensions, capacity budgets, and TitleBlock forbidden zones
   */
  static SHEET_SPECS = {
    A4: {
      uuid: 'bc676184ec9748d7b372ad543982403a',
      width: 1170,
      height: 825,
      margin: 40,
      comfortBom: 12,
      redlineBom: 15,
      maxModules: 2,
      titleBlock: { minX: 580, maxX: 1170, minY: 0, maxY: 240 }
    },
    A3: {
      uuid: '0c5d0e47f9f04f14b0906112873b8a58',
      width: 1652,
      height: 1170,
      margin: 40,
      comfortBom: 25,
      redlineBom: 30,
      maxModules: 4,
      titleBlock: { minX: 1060, maxX: 1652, minY: 0, maxY: 240 }
    },
    A2: {
      uuid: '6fd7efafc49e4f3896f12123eeccfba2',
      width: 2338,
      height: 1652,
      margin: 40,
      comfortBom: 45,
      redlineBom: 50,
      maxModules: 6,
      titleBlock: { minX: 1740, maxX: 2338, minY: 0, maxY: 240 }
    },
    A1: {
      uuid: '510b08ce35694f9b887aceb56517bf87',
      width: 3307,
      height: 2338,
      margin: 50,
      comfortBom: 75,
      redlineBom: 95,
      maxModules: 10,
      titleBlock: { minX: 2700, maxX: 3307, minY: 0, maxY: 250 }
    },
    A0: {
      uuid: '6aaeb97ca4e949158e60a75122de3535',
      width: 4677,
      height: 3307,
      margin: 50,
      comfortBom: 120,
      redlineBom: 150,
      maxModules: 16,
      titleBlock: { minX: 4070, maxX: 4677, minY: 0, maxY: 260 }
    }
  };

  /**
   * Upfront offline capacity, area-ratio, boundary & TitleBlock intrusion estimator (SKILL.md Step 1.5 & Rule 16)
   * @param {Object} circuitSpec High-level declarative circuit spec
   * @returns {Object} Capacity report with ok, bomCount, areaRatio, moduleEnvelopes, warnings, violations
   */
  static estimateCapacity(circuitSpec) {
    if (!circuitSpec || typeof circuitSpec !== 'object') {
      return {
        ok: false,
        pageSize: null,
        bomCount: 0,
        partPrimitivesCount: 0,
        moduleCount: 0,
        portCount: 0,
        flagCount: 0,
        totalModuleArea: 0,
        usableSheetArea: 0,
        areaRatio: 0,
        moduleEnvelopes: [],
        warnings: [],
        violations: ['[INVALID_SPEC] circuitSpec must be a non-null object']
      };
    }

    const rawPageSize = String(circuitSpec.pageSize || 'A2').toUpperCase();
    const knownSheet = Boolean(SchCompiler.SHEET_SPECS[rawPageSize]);
    const sheet = SchCompiler.SHEET_SPECS[rawPageSize] || SchCompiler.SHEET_SPECS.A2;
    const warnings = [];
    const violations = [];

    if (!knownSheet) {
      violations.push(
        `[UNKNOWN_PAGE_SIZE] Unsupported pageSize "${circuitSpec.pageSize}" (supported: ${Object.keys(SchCompiler.SHEET_SPECS).join(', ')})`
      );
    }

    const tbArea = (sheet.titleBlock.maxX - sheet.titleBlock.minX) * (sheet.titleBlock.maxY - sheet.titleBlock.minY);
    const usableSheetArea = Math.max(
      1,
      (sheet.width - 2 * sheet.margin) * (sheet.height - 2 * sheet.margin) - tbArea
    );

    const bomDesignators = new Set();
    let partPrimitivesCount = 0;
    let portCount = 0;
    let flagCount = 0;

    function registerComp(compSpec) {
      if (!compSpec) return;
      partPrimitivesCount++;
      const addIntoBom = compSpec.addIntoBom !== undefined ? Boolean(compSpec.addIntoBom) : true;
      if (addIntoBom) {
        const des = String(compSpec.designator || compSpec.id || `ANON_${partPrimitivesCount}`);
        bomDesignators.add(des);
      }
    }

    function estimateSymbolHalfSize(compSpec) {
      const desOrId = String(compSpec?.designator || compSpec?.id || '').toUpperCase();
      const isIc = desOrId.startsWith('U');
      const tag = `${compSpec?.id || ''} ${compSpec?.name || ''} ${compSpec?.subPartName || ''} ${compSpec?.keyword || ''}`.toUpperCase();
      if (isIc && (tag.includes('MT53E') || tag.includes('LPDDR4') || desOrId === 'U19')) return { halfW: 60, halfH: 495 };
      if (isIc && tag.includes('RV1126')) return { halfW: 110, halfH: 205 };
      if (isIc && (tag.includes('SDINBDG4') || tag.includes('EMMC') || desOrId === 'U20')) return { halfW: 110, halfH: 310 };
      if (isIc && (tag.includes('RK809') || desOrId === 'U14')) return { halfW: 105, halfH: 155 };
      if (desOrId.startsWith('USB') || tag.includes('TYPE-C')) return { halfW: 60, halfH: 140 };
      if (isIc) return { halfW: 45, halfH: 55 };
      if (desOrId.startsWith('J')) return { halfW: 40, halfH: 50 };
      return { halfW: 25, halfH: 25 };
    }

    function dirVec(dir) {
      if (dir === 'left') return { dx: -1, dy: 0 };
      if (dir === 'up') return { dx: 0, dy: 1 };
      if (dir === 'down') return { dx: 0, dy: -1 };
      return { dx: 1, dy: 0 };
    }

    function rectOverlapsTitleBlock(minX, maxX, minY, maxY, tb) {
      return minX < tb.maxX && maxX > tb.minX && minY < tb.maxY && maxY > tb.minY;
    }

    const modules = Array.isArray(circuitSpec.modules) ? circuitSpec.modules : [];
    const moduleEnvelopes = [];
    let totalModuleArea = 0;

    for (const mod of modules) {
      const baseX = mod?.origin?.x ?? 600;
      const baseY = mod?.origin?.y ?? 500;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      const expand = (x, y, padX = 20, padY = 20) => {
        if (typeof x !== 'number' || typeof y !== 'number' || isNaN(x) || isNaN(y)) return;
        if (x - padX < minX) minX = x - padX;
        if (x + padX > maxX) maxX = x + padX;
        if (y - padY < minY) minY = y - padY;
        if (y + padY > maxY) maxY = y + padY;
      };

      const checkPointIntrusion = (x, y, desc) => {
        if (x >= sheet.titleBlock.minX && x <= sheet.titleBlock.maxX && y >= sheet.titleBlock.minY && y <= sheet.titleBlock.maxY) {
          violations.push(
            `[TITLEBLOCK_INTRUSION] Module "${mod.name}" ${desc} at (${Math.round(x)}, ${Math.round(y)}) intrudes ${rawPageSize} TitleBlock [${sheet.titleBlock.minX}..${sheet.titleBlock.maxX}, ${sheet.titleBlock.minY}..${sheet.titleBlock.maxY}]`
          );
        }
        if (x < sheet.margin || x > sheet.width - sheet.margin || y < sheet.margin || y > sheet.height - sheet.margin) {
          violations.push(
            `[BOUNDARY_OVERFLOW] Module "${mod.name}" ${desc} at (${Math.round(x)}, ${Math.round(y)}) violates ${rawPageSize} safe margin [${sheet.margin}..${sheet.width - sheet.margin}, ${sheet.margin}..${sheet.height - sheet.margin}]`
          );
        }
      };

      const compPos = {};
      for (const compSpec of (mod?.primaryComponents || [])) {
        registerComp(compSpec);
        const posX = baseX + (compSpec.offset?.x || 0);
        const posY = baseY + (compSpec.offset?.y || 0);
        const { halfW, halfH } = estimateSymbolHalfSize(compSpec);
        compPos[compSpec.id] = { x: posX, y: posY, halfW, halfH };
        expand(posX, posY, halfW, halfH);
        checkPointIntrusion(posX, posY, `component ${compSpec.id}`);
      }

      for (const np of (mod?.netPorts || [])) {
        portCount++;
        const c = compPos[np.comp] || { x: baseX, y: baseY, halfW: 30, halfH: 30 };
        const v = dirVec(np.direction || 'right');
        const stub = np.stubLength || 30;
        const px = c.x + v.dx * (c.halfW * Math.abs(v.dx) + stub * Math.abs(v.dx));
        const py = c.y + v.dy * (c.halfH * Math.abs(v.dy) + stub * Math.abs(v.dy));
        expand(px + v.dx * 35, py + v.dy * 20, 35, 15);
        checkPointIntrusion(px, py, `netPort ${np.net || ''}`);
      }

      for (const pg of (mod?.pinGroups || [])) {
        const c = compPos[pg.comp] || { x: baseX, y: baseY, halfW: 30, halfH: 30 };
        const bx = c.x + (pg.busOffset || 0);
        if (pg.flag) {
          flagCount++;
          const fy = pg.flag.y !== undefined ? pg.flag.y : (c.y - c.halfH - (pg.flag.stubLength || 25));
          const fx = bx + (pg.flag.stubDx || 0);
          expand(fx, fy, 25, 20);
          checkPointIntrusion(fx, fy, `pinGroup flag ${pg.flag.net || pg.net || ''}`);
        }
        if (pg.port) {
          portCount++;
          const py = pg.port.y !== undefined ? pg.port.y : c.y;
          expand(bx, py, 40, 20);
          checkPointIntrusion(bx, py, `pinGroup port ${pg.port.net || pg.net || ''}`);
        }
      }

      for (const gp of (mod?.groundPins || [])) {
        flagCount++;
        const c = compPos[gp.comp] || { x: baseX, y: baseY, halfW: 25, halfH: 25 };
        const v = dirVec(gp.direction || 'down');
        const stub = gp.stubLength || 35;
        const gx = c.x + v.dx * (c.halfW * Math.abs(v.dx) + stub);
        const gy = c.y + v.dy * (c.halfH * Math.abs(v.dy) + stub);
        expand(gx, gy, 20, 20);
        checkPointIntrusion(gx, gy, `groundPin ${gp.comp}.${gp.pin}`);
      }

      for (const rail of (mod?.rails || [])) {
        const src = compPos[rail.from?.comp] || { x: baseX, y: baseY, halfW: 20, halfH: 20 };
        const dir = rail.direction || 'right';
        const v = dirVec(dir);
        let cx = src.x + v.dx * Math.min(src.halfW, 25);
        let cy = src.y + v.dy * Math.min(src.halfH, 25);

        if (rail.jog) {
          cx += Math.round(rail.jog.dx || 0);
          cy += Math.round(rail.jog.dy || 0);
          expand(cx, cy, 15, 15);
          checkPointIntrusion(cx, cy, `rail jog ${rail.name || ''}`);
        }

        const extraSingleDiv = (rail.divider && (rail.divider.bottomComponent || rail.divider.bottomResistor) && !rail.divider.topResistor)
          ? [{
              component: rail.divider.bottomComponent || rail.divider.bottomResistor,
              branchLength: rail.divider.branchLength || 40,
              groundStub: rail.divider.groundStub || 25
            }]
          : [];

        for (const br of [...(rail.branchesBefore || []), ...extraSingleDiv]) {
          if (br.leadLength) {
            cx += v.dx * br.leadLength;
            cy += v.dy * br.leadLength;
          }
          registerComp(br.component);
          flagCount++;
          const dropY = cy - (br.branchLength || 40) - 40 - (br.groundStub || 25);
          expand(cx, dropY, 25, 15);
          checkPointIntrusion(cx, dropY, `branch ${br.component?.id || ''}`);
        }

        for (const sItem of (rail.series || [])) {
          if (sItem.tapBefore?.port) portCount++;
          if (sItem.tapBefore?.flag) flagCount++;
          registerComp(sItem.component);
          const wLen = sItem.wireLength !== undefined ? sItem.wireLength : 30;
          cx += v.dx * (wLen + 40);
          cy += v.dy * (wLen + 40);
          expand(cx, cy, 25, 25);
          checkPointIntrusion(cx, cy, `series ${sItem.component?.id || ''}`);
          if (sItem.tapAfter?.port) portCount++;
        }

        const divs = rail.dividers || (rail.divider && rail.divider.topResistor ? [rail.divider] : []);
        const maxBrDist = Math.max(
          0,
          ...(rail.branches || []).map(b => b.atDistance || 0),
          ...divs.map(d => d.atDistance || 0)
        );
        const totalLen = Math.max(rail.length || 0, maxBrDist > 0 ? maxBrDist + 20 : 0);
        const rx = cx;
        const ry = cy;
        cx += v.dx * totalLen;
        cy += v.dy * totalLen;
        expand(cx, cy, 20, 20);
        checkPointIntrusion(cx, cy, `rail end ${rail.name || ''}`);

        if (rail.flag) {
          flagCount++;
          const fv = dirVec(rail.flag.direction || dir);
          const fx = cx + fv.dx * (rail.flag.stubLength || 0);
          const fy = cy + fv.dy * (rail.flag.stubLength || 0);
          expand(fx, fy, 25, 20);
          checkPointIntrusion(fx, fy, `rail flag ${rail.flag.net || rail.net || ''}`);
        } else if (rail.port) {
          portCount++;
          const pv = dirVec(rail.port.direction || dir);
          const px = cx + pv.dx * (rail.port.stubLength || 0);
          const py = cy + pv.dy * (rail.port.stubLength || 0);
          expand(px, py, 35, 20);
          checkPointIntrusion(px, py, `rail port ${rail.port.net || rail.net || ''}`);
        }

        for (const br of (rail.branches || [])) {
          registerComp(br.component);
          flagCount++;
          const dist = br.atDistance || (totalLen / 2);
          const bx = rx + v.dx * dist;
          const by = ry + v.dy * dist - (br.branchLength || 40) - 40 - (br.groundStub || 25);
          expand(bx, by, 25, 15);
          checkPointIntrusion(bx, by, `branch ${br.component?.id || ''}`);
        }

        for (const div of divs) {
          registerComp(div.topResistor);
          registerComp(div.bottomResistor);
          flagCount++;
          if (div.tapPort) portCount++;
          const dist = div.atDistance || (totalLen / 2);
          const dx = rx + v.dx * dist;
          const dy = ry + v.dy * dist - (div.branchLength || 45) - (div.dividerSpacing || 45) - 45 - (div.groundStub || 25);
          expand(dx, dy, 30, 15);
          checkPointIntrusion(dx, dy, `divider ${div.bottomResistor?.id || ''}`);
        }
      }

      if (!isFinite(minX)) {
        minX = baseX - 30;
        maxX = baseX + 30;
        minY = baseY - 30;
        maxY = baseY + 30;
      }

      const outerW = Math.max(0, Math.round(maxX - minX));
      const outerH = Math.max(0, Math.round(maxY - minY));
      const area = outerW * outerH;
      totalModuleArea += area;

      const intrudesTb = rectOverlapsTitleBlock(minX, maxX, minY, maxY, sheet.titleBlock);
      if (intrudesTb && !violations.some(v => v.includes(`Module "${mod.name}"`) && v.includes('[TITLEBLOCK_INTRUSION]'))) {
        violations.push(
          `[TITLEBLOCK_INTRUSION] Module "${mod.name}" envelope [${Math.round(minX)}..${Math.round(maxX)}, ${Math.round(minY)}..${Math.round(maxY)}] overlaps ${rawPageSize} TitleBlock [${sheet.titleBlock.minX}..${sheet.titleBlock.maxX}, ${sheet.titleBlock.minY}..${sheet.titleBlock.maxY}]`
        );
      }

      const overflowsMargin = (
        minX < sheet.margin ||
        maxX > sheet.width - sheet.margin ||
        minY < sheet.margin ||
        maxY > sheet.height - sheet.margin
      );
      if (overflowsMargin && !violations.some(v => v.includes(`Module "${mod.name}"`) && v.includes('[BOUNDARY_OVERFLOW]'))) {
        violations.push(
          `[BOUNDARY_OVERFLOW] Module "${mod.name}" envelope [${Math.round(minX)}..${Math.round(maxX)}, ${Math.round(minY)}..${Math.round(maxY)}] violates ${rawPageSize} safe margin [${sheet.margin}..${sheet.width - sheet.margin}, ${sheet.margin}..${sheet.height - sheet.margin}]`
        );
      }

      moduleEnvelopes.push({
        name: mod.name,
        minX: Math.round(minX),
        maxX: Math.round(maxX),
        minY: Math.round(minY),
        maxY: Math.round(maxY),
        width: outerW,
        height: outerH,
        area
      });
    }

    for (let i = 0; i < moduleEnvelopes.length; i++) {
      for (let j = i + 1; j < moduleEnvelopes.length; j++) {
        const a = moduleEnvelopes[i];
        const b = moduleEnvelopes[j];
        const overlapW = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        const overlapH = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
        if (overlapW > 45 && overlapH > 45) {
          violations.push(
            `[MODULE_OVERLAP] Module "${a.name}" [${a.minX}..${a.maxX}, ${a.minY}..${a.maxY}] overlaps Module "${b.name}" [${b.minX}..${b.maxX}, ${b.minY}..${b.maxY}] by ${overlapW}x${overlapH} mil`
          );
        } else if (overlapW > 0 && overlapH > 0) {
          warnings.push(
            `[MODULE_GUTTER_TIGHT] Module "${a.name}" and "${b.name}" heuristic envelopes touch by ${overlapW}x${overlapH} mil`
          );
        }
      }
    }

    const bomCount = bomDesignators.size;
    const areaRatio = Number((totalModuleArea / usableSheetArea).toFixed(3));

    if (bomCount > sheet.redlineBom) {
      violations.push(
        `[BOM_REDLINE_EXCEEDED] Page "${circuitSpec.pageName || circuitSpec.name || 'unnamed'}" has ${bomCount} BOM components, exceeding ${rawPageSize} redline limit of ${sheet.redlineBom} (comfort <= ${sheet.comfortBom}). Split into A/B sub-sheets!`
      );
    } else if (bomCount > sheet.comfortBom) {
      warnings.push(
        `[BOM_ABOVE_COMFORT] Page "${circuitSpec.pageName || circuitSpec.name || 'unnamed'}" has ${bomCount} BOM components (comfort <= ${sheet.comfortBom}, redline <= ${sheet.redlineBom})`
      );
    }

    if (areaRatio > 0.50) {
      violations.push(
        `[AREA_RATIO_EXCEEDED] Page "${circuitSpec.pageName || circuitSpec.name || 'unnamed'}" module envelope area ratio ${areaRatio} exceeds 0.50 limit (${totalModuleArea} / ${usableSheetArea} sq.mil)`
      );
    }

    if (modules.length > sheet.maxModules) {
      warnings.push(
        `[MODULE_COUNT_HIGH] Page "${circuitSpec.pageName || circuitSpec.name || 'unnamed'}" defines ${modules.length} module blocks (recommended <= ${sheet.maxModules} major modules for ${rawPageSize})`
      );
    }

    return {
      ok: violations.length === 0,
      pageName: circuitSpec.pageName || circuitSpec.name || null,
      pageSize: rawPageSize,
      bomCount,
      partPrimitivesCount,
      moduleCount: modules.length,
      portCount,
      flagCount,
      totalModuleArea,
      usableSheetArea,
      areaRatio,
      moduleEnvelopes,
      warnings,
      violations
    };
  }

  /**
   * Build executable JavaScript source code to execute inside EasyEDA editor
   * @param {Object} circuitSpec High-level declarative circuit spec
   * @returns {string} JavaScript code to pass to lceda-pro invoke
   */
  static compileToJs(circuitSpec) {
    const capacityReport = SchCompiler.estimateCapacity(circuitSpec);
    if (circuitSpec && circuitSpec.strictCapacity === true && !capacityReport.ok) {
      throw new Error(
        `SchCompiler strictCapacity pre-check failed for "${circuitSpec.pageName || circuitSpec.name || 'unnamed'}":\n` +
        capacityReport.violations.map(v => `  - ${v}`).join('\n')
      );
    }

    const serializedSpec = JSON.stringify(circuitSpec);
    const serializedSheetSpecs = JSON.stringify(SchCompiler.SHEET_SPECS);
    const serializedCapacityReport = JSON.stringify(capacityReport);

    return `
      const spec = ${serializedSpec};
      const SHEET_SPECS = ${serializedSheetSpecs};
      const results = {
        components: {},
        wires: [],
        flags: [],
        ports: [],
        portsDetails: [],
        flagsDetails: [],
        titleBlockIntrusions: [],
        capacityReport: ${serializedCapacityReport},
        verifiedSheetSize: null,
        lingeringTextCount: 0,
        canvasBBox: null,
        warnings: [],
        errors: [],
        screenshotBase64: null
      };

      const pageSizeName = (spec.pageSize || 'A2').toUpperCase();
      const sheetDims = SHEET_SPECS[pageSizeName] || SHEET_SPECS.A2;

      function checkBounds(x, y, label = '') {
        if (typeof x === 'number' && typeof y === 'number' && !isNaN(x) && !isNaN(y)) {
          if (x < 0 || x > sheetDims.width || y < 0 || y > sheetDims.height) {
            const warnMsg = '[OUT OF BOUNDS WARNING] ' + (label || 'Element') + ' at (' + Math.round(x) + ', ' + Math.round(y) + ') is outside ' + pageSizeName + ' sheet [0..' + sheetDims.width + ', 0..' + sheetDims.height + ']!';
            results.warnings.push(warnMsg);
          }
          const tb = sheetDims.titleBlock;
          if (tb && x >= tb.minX && x <= tb.maxX && y >= tb.minY && y <= tb.maxY) {
            const tbMsg = '[TITLEBLOCK INTRUSION WARNING] ' + (label || 'Element') + ' at (' + Math.round(x) + ', ' + Math.round(y) + ') intrudes ' + pageSizeName + ' TitleBlock [' + tb.minX + '..' + tb.maxX + ', ' + tb.minY + '..' + tb.maxY + ']!';
            results.titleBlockIntrusions.push({ label: label || 'Element', x: Math.round(x), y: Math.round(y) });
            results.warnings.push(tbMsg);
          }
        }
      }

      const createdWireIds = [];
      const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      function updateBounds(x, y, radius = 40, label = '') {
        if (typeof x === 'number' && typeof y === 'number' && !isNaN(x) && !isNaN(y)) {
          if (x - radius < bounds.minX) bounds.minX = x - radius;
          if (x + radius > bounds.maxX) bounds.maxX = x + radius;
          if (y - radius < bounds.minY) bounds.minY = y - radius;
          if (y + radius > bounds.maxY) bounds.maxY = y + radius;
          checkBounds(x, y, label);
        }
      }

      // Auto-dismiss watcher for #noticeCompVUpdatedDlg ("工程库存在其他版本，请选择你需要进行的操作")
      let dialogWatcherId = null;
      const watcherDoc = globalThis.document || globalThis.top?.document;
      if (watcherDoc) {
        dialogWatcherId = setInterval(() => {
          try {
            const dlg = watcherDoc.getElementById('noticeCompVUpdatedDlg') ||
              Array.from(watcherDoc.querySelectorAll('[role="dialog"], .el-dialog, .ant-modal-content, .lceda-dialog'))
                .find(d => d.textContent && d.textContent.includes('工程库存在其他版本'));
            if (dlg) {
              const r1 = dlg.querySelector('input[type="radio"][value="1"]');
              if (r1 && !r1.checked) {
                r1.checked = true;
                r1.dispatchEvent(new Event('change', { bubbles: true }));
              }
              const btn = dlg.querySelector('button[data-test="Confirm"], button[title="确认"], button[title="确定"], .el-button--primary') ||
                Array.from(dlg.querySelectorAll('button')).find(b => b.textContent && (b.textContent.includes('确') || b.textContent.includes('OK')));
              if (btn) btn.click();
            }
          } catch(e) {}
        }, 350);
      }

      try {
        let targetPage = null;
        // Ensure schematic document is open & active before executing schematic APIs
        try {
          const proj = await eda.dmt_Project.getCurrentProjectInfo();
          const targetBoard = (spec.boardName && proj?.data)
            ? (proj.data.find(b => b.name === spec.boardName) || proj.data[0])
            : proj?.data?.[0];
          const sch = targetBoard?.schematic;

          if (sch) {
            let pages = [];
            try {
              pages = await eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo();
            } catch(e) {}
            if (!pages || pages.length === 0) {
              pages = sch.page || [];
            }

            if (spec.pageName) {
              const matched = pages.find(p => (p.name || '').toLowerCase() === spec.pageName.toLowerCase());
              if (matched) {
                targetPage = matched;
              } else if (pages.length === 1 && (pages[0].name === 'P1' || pages[0].name === 'Sheet_1')) {
                await eda.dmt_Schematic.modifySchematicPageName(pages[0].uuid, spec.pageName);
                pages[0].name = spec.pageName;
                targetPage = pages[0];
              } else {
                const newUuid = await eda.dmt_Schematic.createSchematicPage(sch.uuid);
                await new Promise(r => setTimeout(r, 800));
                await eda.dmt_Schematic.modifySchematicPageName(newUuid, spec.pageName);
                await new Promise(r => setTimeout(r, 500));
                targetPage = { uuid: newUuid, name: spec.pageName, parentSchematicUuid: sch.uuid };
              }
            } else {
              targetPage = pages[0];
            }

            if (targetPage) {
              for (let openTry = 0; openTry < 3; openTry++) {
                let tabId = null;
                try {
                  const split = await eda.dmt_EditorControl.getSplitScreenTree();
                  const hitTab = (split && Array.isArray(split.tabs))
                    ? split.tabs.find(t => t && (t.data?.['data-model-sheet-uuid'] === targetPage.uuid || String(t.tabId || '').startsWith(targetPage.uuid + '@')))
                    : null;
                  if (hitTab && hitTab.tabId) tabId = hitTab.tabId;
                } catch(e) {}
                if (!tabId) {
                  tabId = await Promise.race([
                    eda.dmt_EditorControl.openDocument(targetPage.uuid),
                    new Promise(r => setTimeout(() => r(null), 3000))
                  ]);
                }
                if (typeof tabId === 'string' && tabId) {
                  await Promise.race([
                    eda.dmt_EditorControl.activateDocument(tabId),
                    new Promise(r => setTimeout(r, 1000))
                  ]);
                }
                await new Promise(r => setTimeout(r, 350));
                const activeInfo = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => null);
                if (activeInfo && activeInfo.uuid === targetPage.uuid) break;
              }

              // Ensure EasyEDA Pro native default TitleBlock is enabled
              try {
                await eda.dmt_Schematic.modifySchematicPageTitleBlock(true);
                await new Promise(r => setTimeout(r, 100));
              } catch(tbErr) {
                results.titleBlockError = tbErr.message;
              }

              async function getSheetPageSize(sheetComp) {
                try {
                  const sPid = sheetComp.getState_PrimitiveId();
                  const sAttrIds = await eda.sch_PrimitiveAttribute.getAllPrimitiveId(sPid);
                  if (sAttrIds && sAttrIds.length > 0) {
                    const sAttrs = await eda.sch_PrimitiveAttribute.get(sAttrIds);
                    const list = Array.isArray(sAttrs) ? sAttrs : [sAttrs];
                    for (const a of list) {
                      if (!a || !a.getState_Key) continue;
                      const k = a.getState_Key();
                      if (k === 'Page Size' || k === 'Size') {
                        const v = a.getState_Value ? a.getState_Value() : '';
                        if (v) return String(v).trim().toUpperCase();
                      }
                    }
                  }
                } catch(e) {}
                try {
                  const info = await eda.dmt_Schematic.getCurrentSchematicPageInfo();
                  const val = info?.titleBlockData?.['Page Size']?.value || info?.titleBlockData?.Size?.value;
                  if (val) return String(val).trim().toUpperCase();
                } catch(e) {}
                return '';
              }

              async function clearCanvas() {
                for (let iter = 0; iter < 10; iter++) {
                  // Delete all non-sheet components AND any mismatched/displaced sheet component
                  const existingComps = await eda.sch_PrimitiveComponent.getAll();
                  const toDelComps = [];
                  let existingSheet = null;
                  for (const c of (existingComps || [])) {
                    const cType = (c.getState_ComponentType ? c.getState_ComponentType() : '');
                    if (cType === 'sheet') {
                      const sx = c.getState_X ? Math.round(c.getState_X()) : 0;
                      const sy = c.getState_Y ? Math.round(c.getState_Y()) : 0;
                      const sz = await getSheetPageSize(c);
                      if (!existingSheet && sx === 0 && sy === 0 && sz === pageSizeName) {
                        existingSheet = c;
                      } else {
                        toDelComps.push(c.getState_PrimitiveId());
                      }
                    } else {
                      toDelComps.push(c.getState_PrimitiveId());
                    }
                  }
                  if (toDelComps.length > 0) {
                    await eda.sch_PrimitiveComponent.delete(toDelComps);
                  }

                  // Delete all wires
                  const existingWires = await eda.sch_PrimitiveWire.getAllPrimitiveId();
                  if (existingWires && existingWires.length > 0) {
                    await eda.sch_PrimitiveWire.delete(existingWires);
                  }

                  // Delete all other primitives per-ID so sch_PrimitiveText.delete(id) never short-circuits on arrays
                  const otherPrims = ['Pin', 'Rectangle', 'Text', 'Bus', 'Circle', 'Arc', 'Polygon', 'NetFlag', 'NetPort', 'Port', 'Object'];
                  for (const pName of otherPrims) {
                    const cls = eda['sch_Primitive' + pName];
                    if (cls && typeof cls.getAllPrimitiveId === 'function' && typeof cls.delete === 'function') {
                      try {
                        const pIds = await cls.getAllPrimitiveId();
                        if (pIds && pIds.length > 0) {
                          for (const pid of pIds) {
                            try {
                              await cls.delete(pid);
                            } catch(delErr) {}
                          }
                        }
                      } catch(e) {}
                    }
                  }

                  await new Promise(r => setTimeout(r, 100));

                  // Verify state: ensure all non-sheet primitives are 100% deleted and getAllPrimitiveId() only has at most 1 matching sheet
                  const checkComps = await eda.sch_PrimitiveComponent.getAll();
                  const nonSheet = (checkComps || []).filter(c => (c.getState_ComponentType ? c.getState_ComponentType() : '') !== 'sheet');
                  const checkWires = await eda.sch_PrimitiveWire.getAllPrimitiveId();
                  let lingeringPrims = 0;
                  for (const pName of ['Pin', 'NetFlag', 'NetPort', 'Port', 'Rectangle', 'Text', 'Bus', 'Circle', 'Arc', 'Polygon']) {
                    const cls = eda['sch_Primitive' + pName];
                    if (cls && typeof cls.getAllPrimitiveId === 'function') {
                      try {
                        const ids = await cls.getAllPrimitiveId();
                        if (ids && ids.length > 0) lingeringPrims += ids.length;
                      } catch(e) {}
                    }
                  }
                  const compIds = await eda.sch_PrimitiveComponent.getAllPrimitiveId();
                  const compCountOk = (compIds && compIds.length <= 1);
                  if (nonSheet.length === 0 && (!checkWires || checkWires.length === 0) && lingeringPrims === 0 && compCountOk) {
                    break;
                  }
                }
              }

              // Clean page primitives if clearPage is not false, preserving valid matching native sheet component
              if (spec.clearPage !== false) {
                try {
                  await clearCanvas();
                } catch(cleanErr) {
                  results.clearPageError = cleanErr.message;
                }
              }

              // Ensure EasyEDA Pro native TitleBlock sheet matching spec.pageSize exists at (0, 0)
              try {
                const currentComps = await eda.sch_PrimitiveComponent.getAll();
                let sheetComp = currentComps.find(c => (c.getState_ComponentType ? c.getState_ComponentType() : '') === 'sheet');
                if (sheetComp) {
                  const currSz = await getSheetPageSize(sheetComp);
                  const sx = sheetComp.getState_X ? Math.round(sheetComp.getState_X()) : 0;
                  const sy = sheetComp.getState_Y ? Math.round(sheetComp.getState_Y()) : 0;
                  if (currSz !== pageSizeName || sx !== 0 || sy !== 0) {
                    await eda.sch_PrimitiveComponent.delete([sheetComp.getState_PrimitiveId()]);
                    sheetComp = null;
                  }
                }
                if (!sheetComp) {
                  const targetSheetUuid = sheetDims.uuid || '6fd7efafc49e4f3896f12123eeccfba2';
                  let sheetDev = null;
                  try {
                    const projLib = await eda.lib_LibrariesList.getProjectLibraryUuid();
                    if (projLib) {
                      sheetDev = await eda.lib_Device.get(targetSheetUuid, projLib).catch(() => null);
                      if (!sheetDev) {
                        const found = await eda.lib_Device.search('Drawing-Symbol_' + pageSizeName, projLib).catch(() => []);
                        if (found && found.length > 0) sheetDev = found[0];
                      }
                    }
                  } catch(e) {}
                  if (!sheetDev) {
                    sheetDev = await eda.lib_Device.get(targetSheetUuid);
                  }
                  sheetComp = await eda.sch_PrimitiveComponent.create(sheetDev, 0, 0, undefined, 0, false, false, false);
                }
                if (sheetComp) {
                  const sPid = sheetComp.getState_PrimitiveId();
                  const sAttrIds = await eda.sch_PrimitiveAttribute.getAllPrimitiveId(sPid);
                  if (sAttrIds && sAttrIds.length > 0) {
                    const sAttrs = await eda.sch_PrimitiveAttribute.get(sAttrIds);
                    const list = Array.isArray(sAttrs) ? sAttrs : [sAttrs];
                    for (const a of list) {
                      if (!a || !a.getState_Key) continue;
                      const k = a.getState_Key();
                      if (k === '@Page Name' && spec.pageName) {
                        await eda.sch_PrimitiveAttribute.modify(a.getState_PrimitiveId(), { value: String(spec.pageName) });
                      } else if (k === '@Page No' && spec.sheetNo) {
                        await eda.sch_PrimitiveAttribute.modify(a.getState_PrimitiveId(), { value: String(spec.sheetNo) });
                      }
                    }
                  }
                }
                // Verify getAllPrimitiveId() only has 1 sheet primitive left
                try {
                  const remainingCompIds = await eda.sch_PrimitiveComponent.getAllPrimitiveId();
                  results.initialCompCount = remainingCompIds ? remainingCompIds.length : 0;
                  if (remainingCompIds && remainingCompIds.length > 1) {
                    const allC = await eda.sch_PrimitiveComponent.getAll();
                    let sFound = false;
                    const cleanupIds = [];
                    for (const c of (allC || [])) {
                      const ct = (c.getState_ComponentType ? c.getState_ComponentType() : '');
                      if (ct === 'sheet' && !sFound) {
                        sFound = true;
                      } else {
                        cleanupIds.push(c.getState_PrimitiveId());
                      }
                    }
                    if (cleanupIds.length > 0) {
                      await eda.sch_PrimitiveComponent.delete(cleanupIds);
                    }
                  }
                } catch(e) {}
              } catch (sheetErr) {
                results.sheetError = sheetErr.message;
              }
            }
          }
        } catch(e) {
          results.pageInitError = e.message;
        }
        // Manhattan orthogonal wire generator (strictly orthogonal, no diagonals)
        function makeOrthogonalLine(x1, y1, x2, y2, preferVertical = false) {
          x1 = Math.round(x1);
          y1 = Math.round(y1);
          x2 = Math.round(x2);
          y2 = Math.round(y2);

          if (x1 === x2 && y1 === y2) return [];
          if (x1 === x2 || y1 === y2) return [[x1, y1, x2, y2]];

          if (preferVertical) {
            return [
              [x1, y1, x1, y2],
              [x1, y2, x2, y2]
            ];
          } else {
            return [
              [x1, y1, x2, y1],
              [x2, y1, x2, y2]
            ];
          }
        }

        function getDirectionVector(dir) {
          switch (dir) {
            case 'right': return { dx: 1, dy: 0 };
            case 'left':  return { dx: -1, dy: 0 };
            case 'up':    return { dx: 0, dy: 1 };
            case 'down':  return { dx: 0, dy: -1 };
            default:      return { dx: 1, dy: 0 };
          }
        }

        const allCreatedWireSegments = [];

        async function createWire(line, net) {
          if (!line || line.length === 0) return null;
          for (const seg of line) {
            updateBounds(seg[0], seg[1], 10);
            updateBounds(seg[2], seg[3], 10);
            allCreatedWireSegments.push({ seg: [seg[0], seg[1], seg[2], seg[3]], net });
          }
          try {
            const wire = await eda.sch_PrimitiveWire.create(line, net);
            if (wire) {
              const wid = wire.getState_PrimitiveId();
              createdWireIds.push(wid);
              return wire;
            }
          } catch(err) {
            throw new Error('createWire failed for line ' + JSON.stringify(line) + ' net: ' + net + ' - ' + err.message);
          }
          return null;
        }

        // Resolves port rotation according to port type and placement direction.
        // In EasyEDA Pro:
        // - OUT/BI ports: rot 0 has connection pin on the left, body extending right (+X).
        //   -> On rightward rails (dir='right'), rot 0 connects to wire on left.
        //   -> On leftward rails (dir='left'), rot 180 connects to wire on right.
        //   -> On upward rails (dir='up'), rot 270 connects to wire on bottom (-Y).
        //   -> On downward rails (dir='down'), rot 90 connects to wire on top (+Y).
        // - IN ports: rot 0 has connection pin on the right, body extending left (-X).
        //   -> On leftward rails (dir='left'), rot 0 connects to wire on right.
        //   -> On rightward rails (dir='right'), rot 180 connects to wire on left.
        //   -> On upward rails (dir='up'), rot 90 connects to wire on bottom (-Y).
        //   -> On downward rails (dir='down'), rot 270 connects to wire on top (+Y).
        function resolvePortRotation(portType, direction, explicitRot) {
          const pType = (portType || 'OUT').toUpperCase();
          const dir = direction;

          // Standard rotations for each orthogonal direction:
          // For OUT/BI: right: 0, left: 180, up: 270, down: 90
          // For IN:     left: 0,  right: 180, up: 90,  down: 270
          const standardRot = (pType === 'IN')
            ? (dir === 'left' ? 0 : dir === 'right' ? 180 : dir === 'up' ? 90 : dir === 'down' ? 270 : 0)
            : (dir === 'left' ? 180 : dir === 'right' ? 0 : dir === 'up' ? 270 : dir === 'down' ? 90 : 0);

          if (explicitRot !== undefined && explicitRot !== null) {
            // Auto-correct inverted port rotations when direction is known
            // Inverted means 180 degrees opposite to the standard connection orientation
            const invertedRot = (standardRot + 180) % 360;
            if (dir && explicitRot === invertedRot) {
              return standardRot;
            }
            return explicitRot;
          }

          return standardRot;
        }

        async function createPort(portType, net, x, y, rot = undefined, dir = undefined) {
          x = Math.round(x);
          y = Math.round(y);
          rot = resolvePortRotation(portType, dir, rot);
          updateBounds(x, y, 30);
          const port = await eda.sch_PrimitiveComponent.createNetPort(
            portType || 'OUT',
            net,
            x, y,
            rot,
            false
          );
          if (port) {
            results.portsDetails.push({ net, x, y, rot, type: portType || 'OUT', dir });
          }
          return port;
        }

        async function createFlag(type, net, x, y, rot = 0) {
          x = Math.round(x);
          y = Math.round(y);
          updateBounds(x, y, 30);
          const flag = await eda.sch_PrimitiveComponent.createNetFlag(
            type || 'Power',
            net,
            x, y,
            rot !== undefined ? rot : 0,
            false
          );
          if (flag) {
            const fId = flag.getState_PrimitiveId ? flag.getState_PrimitiveId() : null;
            results.flags.push({ type: type || 'Power', net, primitiveId: fId });
            results.flagsDetails.push({ net, x, y, rot: rot !== undefined ? rot : 0, type: type || 'Power' });
            return flag;
          }
          return null;
        }

        // In-memory cache for resolved device definitions
        const deviceCache = {};
        let cachedProjLibUuid = null;
        try {
          cachedProjLibUuid = await eda.lib_LibrariesList.getProjectLibraryUuid();
        } catch(e) {}

        const PASSIVE_PART_MAP = {
          // Resistors (all 0603)
          '0Ω': { uuid: 'fc38f436091b49a696be03a7955956ed', lcsc: 'C21189' },
          '0R': { uuid: 'fc38f436091b49a696be03a7955956ed', lcsc: 'C21189' },
          '0Ω (0603)': { uuid: 'fc38f436091b49a696be03a7955956ed', lcsc: 'C21189' },
          '22Ω': { uuid: 'dc350a4449fc446cb76492694e54aa4c', lcsc: 'C23345' },
          '22R': { uuid: 'dc350a4449fc446cb76492694e54aa4c', lcsc: 'C23345' },
          '47Ω': { uuid: '30c556c386a243b7a67095bdcfdddb7e', lcsc: 'C23182' },
          '47R': { uuid: '30c556c386a243b7a67095bdcfdddb7e', lcsc: 'C23182' },
          '100Ω': { uuid: '5303080f43d74b41ae76fc5142aa97e5', lcsc: 'C22775' },
          '100R': { uuid: '5303080f43d74b41ae76fc5142aa97e5', lcsc: 'C22775' },
          '120Ω 1%': { uuid: '70ad7c7d259c46308522db94f14f808c', lcsc: 'C22787' },
          '120R 1%': { uuid: '70ad7c7d259c46308522db94f14f808c', lcsc: 'C22787' },
          '120Ω': { uuid: '70ad7c7d259c46308522db94f14f808c', lcsc: 'C22787' },
          '200Ω 1%': { uuid: '0a1361bbfd14482fbf52e7c8730eecbc', lcsc: 'C8218' },
          '200R 1%': { uuid: '0a1361bbfd14482fbf52e7c8730eecbc', lcsc: 'C8218' },
          '200Ω': { uuid: '0a1361bbfd14482fbf52e7c8730eecbc', lcsc: 'C8218' },
          '240Ω': { uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613' },
          '240Ω 1%': { uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613' },
          '240R': { uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613' },
          '240R 1%': { uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613' },
          '1kΩ': { uuid: '18db11499a04403ba8c98e2f7a687fbc', lcsc: 'C21190' },
          '1kΩ 1%': { uuid: '18db11499a04403ba8c98e2f7a687fbc', lcsc: 'C21190' },
          '1k': { uuid: '18db11499a04403ba8c98e2f7a687fbc', lcsc: 'C21190' },
          '2.2kΩ': { uuid: '98df714a70bd4b05a6b4009c95d1c8aa', lcsc: 'C4190' },
          '2.2kΩ 1%': { uuid: '98df714a70bd4b05a6b4009c95d1c8aa', lcsc: 'C4190' },
          '2.2k': { uuid: '98df714a70bd4b05a6b4009c95d1c8aa', lcsc: 'C4190' },
          '3.3kΩ': { uuid: 'e66f59a8a7ac4591be48aeeea16ed055', lcsc: 'C22978' },
          '3.3kΩ 1%': { uuid: 'e66f59a8a7ac4591be48aeeea16ed055', lcsc: 'C22978' },
          '3.3k': { uuid: 'e66f59a8a7ac4591be48aeeea16ed055', lcsc: 'C22978' },
          '5.1kΩ': { uuid: 'b5d09b57bc354a60b86d6a6308651647', lcsc: 'C23186' },
          '5.1kΩ 1%': { uuid: 'b5d09b57bc354a60b86d6a6308651647', lcsc: 'C23186' },
          '10kΩ': { uuid: 'b948db94476e4027ac8953235755ec96', lcsc: 'C25804' },
          '10kΩ 1%': { uuid: 'b948db94476e4027ac8953235755ec96', lcsc: 'C25804' },
          '10k': { uuid: 'b948db94476e4027ac8953235755ec96', lcsc: 'C25804' },
          '18kΩ 1%': { uuid: '2975e436fde3422682097da90e8d720f', lcsc: 'C325642' },
          '18kΩ': { uuid: '2975e436fde3422682097da90e8d720f', lcsc: 'C325642' },
          '18k': { uuid: '2975e436fde3422682097da90e8d720f', lcsc: 'C325642' },
          '20kΩ 1%': { uuid: '2f6a23c7c5254d3a93d32faca978f2a0', lcsc: 'C4184' },
          '20kΩ': { uuid: '2f6a23c7c5254d3a93d32faca978f2a0', lcsc: 'C4184' },
          '22kΩ': { uuid: '860b47f43f2f42459c8bc67696d8e5b6', lcsc: 'C705960' },
          '22kΩ 0.5%': { uuid: '860b47f43f2f42459c8bc67696d8e5b6', lcsc: 'C705960' },
          '22kΩ 1%': { uuid: '860b47f43f2f42459c8bc67696d8e5b6', lcsc: 'C705960' },
          '30kΩ 1%': { uuid: '5a0729e57b954fd9a63041fbaa7c3e8a', lcsc: 'C22984' },
          '30kΩ': { uuid: '5a0729e57b954fd9a63041fbaa7c3e8a', lcsc: 'C22984' },
          '30k': { uuid: '5a0729e57b954fd9a63041fbaa7c3e8a', lcsc: 'C22984' },
          '80.6kΩ 1%': { uuid: 'd8ae3be03b9d453abe333c0eaeef2075', lcsc: 'C325719' },
          '80.6kΩ': { uuid: 'd8ae3be03b9d453abe333c0eaeef2075', lcsc: 'C325719' },
          '80.6k': { uuid: 'd8ae3be03b9d453abe333c0eaeef2075', lcsc: 'C325719' },
          '100kΩ': { uuid: '40ff282b3d594c33b798d1707d8406cb', lcsc: 'C25803' },
          '100kΩ 1%': { uuid: '40ff282b3d594c33b798d1707d8406cb', lcsc: 'C25803' },
          '100k': { uuid: '40ff282b3d594c33b798d1707d8406cb', lcsc: 'C25803' },
          '105kΩ 1%': { uuid: '34bdb712a4d744148bf6de6481d22df1', lcsc: 'C325596' },
          '105kΩ': { uuid: '34bdb712a4d744148bf6de6481d22df1', lcsc: 'C325596' },
          '105k': { uuid: '34bdb712a4d744148bf6de6481d22df1', lcsc: 'C325596' },
          '1MΩ': { uuid: 'c8993fdda28b43d3afd01c247153ec49', lcsc: 'C22935' },
          '1MΩ 1%': { uuid: 'c8993fdda28b43d3afd01c247153ec49', lcsc: 'C22935' },
          '1M': { uuid: 'c8993fdda28b43d3afd01c247153ec49', lcsc: 'C22935' },

          // Capacitors
          '12pF': { uuid: '358e9d7c7f65481a9483f43936f87eec', lcsc: 'C1853149' },
          '12pF 50V': { uuid: '358e9d7c7f65481a9483f43936f87eec', lcsc: 'C1853149' },
          '10nF': { uuid: '03a827702a5d447dbe9d3571f0aad427', lcsc: 'C1589' },
          '10nF 50V': { uuid: '03a827702a5d447dbe9d3571f0aad427', lcsc: 'C1589' },
          '100nF': { uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591' },
          '100nF 50V': { uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591' },
          '1uF': { uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849' },
          '1uF 50V': { uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849' },
          '2.2uF': { uuid: 'db8366754f7f4e5ba887679b91d24a77', lcsc: 'C23630' },
          '2.2uF 16V': { uuid: 'db8366754f7f4e5ba887679b91d24a77', lcsc: 'C23630' },
          '4.7uF': { uuid: '8a03e12dd24e42b397a88da04eff0476', lcsc: 'C307467' },
          '4.7uF 16V': { uuid: '8a03e12dd24e42b397a88da04eff0476', lcsc: 'C307467' },
          '10uF': { uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850' },
          '10uF (0805)': { uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850' },
          '10uF 25V': { uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850' },
          '10uF 50V': { uuid: '4c674e60febb4285bd6d15e7ecfbde42', lcsc: 'C13585' },
          '22uF': { uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952' },
          '22uF 10V': { uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952' },

          // Fuses / PPTCs
          '2A PPTC': { uuid: '7233b0e7331440b5bde019e04a1ddf36', lcsc: 'C2757931' },

          // LEDs (0603)
          'LED-GREEN': { uuid: '17e44128d9844dfbbaa973c52676ba94', lcsc: 'C12624' },
          'LED_GREEN': { uuid: '17e44128d9844dfbbaa973c52676ba94', lcsc: 'C12624' },
          'KT-0603G': { uuid: '17e44128d9844dfbbaa973c52676ba94', lcsc: 'C12624' }
        };

        // Helper: resolve device from query / keyword / LCSC, checking project library first
        async function resolveDevice(compDef) {
          // If already a valid device object with symbolUuid
          if (compDef.deviceObj && compDef.deviceObj.symbolUuid) return compDef.deviceObj;

          // Check standard passive value map if no explicit uuid/lcsc was supplied
          if (!compDef.uuid && !compDef.lcsc) {
            const valKey = compDef.value || compDef.name;
            if (valKey && PASSIVE_PART_MAP[valKey]) {
              compDef.uuid = PASSIVE_PART_MAP[valKey].uuid;
              compDef.lcsc = PASSIVE_PART_MAP[valKey].lcsc;
            }
          }

          const cacheKey = compDef.lcsc || compDef.uuid || compDef.keyword || compDef.name;
          if (cacheKey && deviceCache[cacheKey]) {
            return deviceCache[cacheKey];
          }

          let resolved = null;

          // 0. Direct lookup by UUID if provided (instant, 100% deterministic)
          if (compDef.uuid) {
            try {
              if (cachedProjLibUuid) {
                const projDev = await eda.lib_Device.get(compDef.uuid, cachedProjLibUuid).catch(() => null);
                if (projDev && (projDev.symbolUuid || projDev.uuid || projDev.association?.symbolUuid)) {
                  resolved = projDev;
                }
              }
              if (!resolved) {
                const dev = await eda.lib_Device.get(compDef.uuid);
                if (dev && (dev.symbolUuid || dev.uuid || dev.association?.symbolUuid)) {
                  if (!dev.libraryUuid && cachedProjLibUuid) dev.libraryUuid = cachedProjLibUuid;
                  resolved = dev;
                }
              }
            } catch(e) {}
          }

          // 1. When compDef.lcsc is provided, query eda.lib_Device.getByLcscIds([compDef.lcsc]) FIRST
          if (!resolved && compDef.lcsc) {
            try {
              const lcscList = Array.isArray(compDef.lcsc) ? compDef.lcsc : [compDef.lcsc];
              const devs = await eda.lib_Device.getByLcscIds(lcscList);
              if (devs && devs.length > 0 && devs[0]) {
                resolved = devs[0];
              }
            } catch(e) {}
          }

          // 2. Search Project Library FIRST for keyword/name/uuid to avoid "工程库存在其他版本" dialog
          const query = compDef.keyword || compDef.name || compDef.lcsc || compDef.uuid;
          if (!resolved && cachedProjLibUuid && query) {
            try {
              const projList = await eda.lib_Device.search(query, cachedProjLibUuid);
              if (projList && projList.length > 0) {
                if (compDef.uuid) {
                  const match = projList.find(d => d.uuid === compDef.uuid);
                  if (match) resolved = match;
                }
                if (!resolved) resolved = projList[0];
              }
            } catch(e) {}
          }

          // 3. Search System / Global Library
          if (!resolved && query) {
            try {
              const list = await eda.lib_Device.search(query);
              if (list && list.length > 0) {
                if (compDef.uuid) {
                  const match = list.find(d => d.uuid === compDef.uuid);
                  if (match) resolved = match;
                }
                if (!resolved) resolved = list[0];
              }
            } catch(e) {}
          }

          // 4. Fallback search by supplierId property
          if (!resolved && compDef.lcsc) {
            try {
              const res = await eda.lib_Device.searchByProperties({ supplierId: compDef.lcsc }, undefined, undefined, undefined, 5, 1);
              if (res && res.length > 0) {
                resolved = res[0];
              }
            } catch(e) {}
          }

          if (resolved) {
            if (cacheKey && !['RT0603', 'CL10A', 'TP', 'KEY', 'R', 'C'].includes(cacheKey)) deviceCache[cacheKey] = resolved;
            if (compDef.lcsc) deviceCache[compDef.lcsc] = resolved;
            if (compDef.uuid) deviceCache[compDef.uuid] = resolved;
            if (compDef.keyword && !['RT0603', 'CL10A', 'TP', 'KEY', 'R', 'C'].includes(compDef.keyword)) deviceCache[compDef.keyword] = resolved;
            return resolved;
          }

          throw new Error('Could not resolve device for: ' + JSON.stringify(compDef));
        }


        // Helper: retrieve pin map of a component
        async function getComponentPinMap(comp) {
          const primId = comp.getState_PrimitiveId();
          let pins = [];
          for (let attempt = 0; attempt < 5; attempt++) {
            try {
              if (comp.getAllPins) {
                pins = await comp.getAllPins();
              } else {
                pins = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(primId);
              }
              if (pins && pins.length > 0) break;
            } catch(e) {
              if (attempt === 4) {
                try {
                  pins = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(primId);
                } catch(e2) {
                  pins = [];
                }
              } else {
                await new Promise(r => setTimeout(r, 200 * (attempt + 1)));
              }
            }
          }

          const pinMap = {};
          const pinList = [];
          for (const p of pins) {
            const num = String(p.pinNumber || (p.getState_PinNumber ? p.getState_PinNumber() : '') || '');
            const name = String(p.pinName || (p.getState_PinName ? p.getState_PinName() : '') || '');
            const x = Math.round(p.getState_X ? p.getState_X() : p.x);
            const y = Math.round(p.getState_Y ? p.getState_Y() : p.y);
            const rot = p.getState_Rotation ? p.getState_Rotation() : (p.rotation || 0);
            
            const info = { id: p.getState_PrimitiveId ? p.getState_PrimitiveId() : '', num, name, x, y, rot };
            if (num) pinMap[num] = info;
            if (name) pinMap[name] = info;
            pinList.push(info);
          }
          return { pins: pinList, pinMap };
        }

        // Helper: set component Designator (e.g. U1, C1) and Value/Name (e.g. 10uF)
        async function applyComponentLabels(primId, designatorVal, valueLabel, labelOffsets, compRot = 0, compPins = []) {
          try {
            const attrIds = await eda.sch_PrimitiveAttribute.getAllPrimitiveId(primId);
            if (!attrIds || attrIds.length === 0) return;
            const attrs = await eda.sch_PrimitiveAttribute.get(attrIds);
            const list = Array.isArray(attrs) ? attrs : [attrs];
            for (const a of list) {
              if (!a) continue;
              const k = a.getState_Key ? a.getState_Key() : '';
              if (k === 'Designator' && designatorVal) {
                const modProps = { value: String(designatorVal) };
                const rawX = a.getState_X ? a.getState_X() : null;
                const rawY = a.getState_Y ? a.getState_Y() : null;
                const hasCoords = (rawX !== null && rawX !== undefined && rawY !== null && rawY !== undefined);
                if (labelOffsets?.designator) {
                  if (hasCoords && labelOffsets.designator.dx !== undefined) modProps.x = rawX + labelOffsets.designator.dx;
                  if (hasCoords && labelOffsets.designator.dy !== undefined) modProps.y = rawY + labelOffsets.designator.dy;
                  if (labelOffsets.designator.visible !== undefined) modProps.valueVisible = labelOffsets.designator.visible;
                } else if (hasCoords) {
                  // Default: offset Designator slightly UP to prevent collision with Name/Value below (only for horizontal components)
                  if (rawY && (compRot === 0 || compRot === 180)) modProps.y = rawY + 12;
                }
                await eda.sch_PrimitiveAttribute.modify(a.getState_PrimitiveId(), modProps);
              } else if ((k === 'Name' || k === 'Value') && valueLabel !== undefined) {
                const modProps = { value: String(valueLabel) };
                const rawX = a.getState_X ? a.getState_X() : null;
                const rawY = a.getState_Y ? a.getState_Y() : null;
                const hasCoords = (rawX !== null && rawX !== undefined && rawY !== null && rawY !== undefined);
                if (labelOffsets?.name) {
                  if (hasCoords && labelOffsets.name.dx !== undefined) modProps.x = rawX + labelOffsets.name.dx;
                  if (hasCoords && labelOffsets.name.dy !== undefined) modProps.y = rawY + labelOffsets.name.dy;
                  if (labelOffsets.name.visible !== undefined) modProps.valueVisible = labelOffsets.name.visible;
                } else if (hasCoords && String(designatorVal).startsWith('U')) {
                  // Place IC model name below bottom pins without pushing it into IC interior pins
                  const minPinY = (compPins && compPins.length > 0)
                    ? Math.min(...compPins.map(p => p.y))
                    : Infinity;
                  const minPinX = (compPins && compPins.length > 0)
                    ? Math.min(...compPins.map(p => p.x))
                    : Infinity;
                  if (rawY && rawX) {
                    if (rawY + 40 < minPinY - 12) {
                      modProps.y = rawY + 40;
                      modProps.x = rawX + 25;
                    } else if (isFinite(minPinY)) {
                      modProps.y = Math.min(rawY - 12, minPinY - 26);
                      if (isFinite(minPinX)) modProps.x = Math.max(rawX, minPinX + 25);
                    }
                  }
                } else if (hasCoords) {
                  // Default: offset Name/Value slightly DOWN to separate from Designator
                  if (rawY) modProps.y = rawY - 12;
                }
                await eda.sch_PrimitiveAttribute.modify(a.getState_PrimitiveId(), modProps);
              } else if (k === 'Manufacturer Part' && valueLabel !== undefined) {
                await eda.sch_PrimitiveAttribute.modify(a.getState_PrimitiveId(), { valueVisible: false });
              }
            }
          } catch(e) {}
        }

        // Helper: targeted wire-label hiding (batch inspecting via getAll to avoid per-wire RPC timeout)
        async function hideRedundantWireLabels() {
          return;
        }

        // Process each module in specification
        for (const mod of spec.modules) {
          const baseX = mod.origin?.x || 600;
          const baseY = mod.origin?.y || 500;
          updateBounds(baseX, baseY, 80, mod.name);

          // 1. Place Primary Components
          for (const compSpec of (mod.primaryComponents || [])) {
            const dev = await resolveDevice(compSpec);
            const posX = baseX + (compSpec.offset?.x || 0);
            const posY = baseY + (compSpec.offset?.y || 0);
            const rot = compSpec.rotation || 0;

            const addIntoBom = compSpec.addIntoBom !== undefined ? Boolean(compSpec.addIntoBom) : true;
            const addIntoPcb = compSpec.addIntoPcb !== undefined ? Boolean(compSpec.addIntoPcb) : true;
            const comp = await eda.sch_PrimitiveComponent.create(
              dev, posX, posY, compSpec.subPartName || undefined, rot, Boolean(compSpec.mirror), addIntoBom, addIntoPcb
            );

            const primId = comp.getState_PrimitiveId();
            const designatorToApply = compSpec.designator || compSpec.id;
            const pinData = await getComponentPinMap(comp);
            await applyComponentLabels(primId, designatorToApply, compSpec.value || compSpec.name, compSpec.labelOffsets, rot, pinData.pins);

            results.components[compSpec.id] = {
              id: compSpec.id,
              designator: designatorToApply,
              primitiveId: primId,
              x: posX,
              y: posY,
              rotation: rot,
              pins: pinData.pinMap
            };
            updateBounds(posX, posY, 60);
          }

          // 2. Process Ties (direct jumpers between pins on same/different component)
          for (const tie of (mod.ties || [])) {
            const compA = results.components[tie.from.comp];
            const compB = results.components[tie.to.comp];
            if (!compA || !compB) continue;

            const pinA = compA.pins[String(tie.from.pin)];
            const pinB = compB.pins[String(tie.to.pin)];
            if (!pinA || !pinB) continue;

            const wireLine = makeOrthogonalLine(pinA.x, pinA.y, pinB.x, pinB.y);
            if (wireLine.length > 0) {
              const wire = await createWire(wireLine, tie.net);
              results.wires.push({
                from: tie.from.comp + '.' + tie.from.pin,
                to: tie.to.comp + '.' + tie.to.pin,
                primitiveId: wire ? wire.getState_PrimitiveId() : null
              });
            }
          }

          // 2b. Process Pin Groups (parallel pin shorting for MOSFETs / multi-pin devices / power buses)
          for (const group of (mod.pinGroups || [])) {
            const comp = results.components[group.comp];
            if (!comp) continue;
            const pins = (group.pins || []).map(p => comp.pins[String(p)]).filter(Boolean);
            if (pins.length < 1) continue;

            // Never pass net name to createWire in pinGroups (prevents duplicate NetLabels in EasyEDA Pro)
            const busNet = undefined;

            if (group.busOffset !== undefined) {
              const busX = pins[0].x + group.busOffset;
              const minY = Math.min(...pins.map(p => p.y));
              const maxY = Math.max(...pins.map(p => p.y));

              // Horizontal stub from each pin to vertical bus (never label individual stubs)
              for (const p of pins) {
                const stub = makeOrthogonalLine(p.x, p.y, busX, p.y);
                if (stub.length > 0) {
                  await createWire(stub);
                }
              }

              // Vertical bus connecting all stubs, extending to flag/port if explicit y provided or auto-extended for top/bottom
              let busMinY = minY;
              let busMaxY = maxY;
              let flagY = (maxY + minY) / 2;
              if (group.flag) {
                if (group.flag.y !== undefined) {
                  flagY = group.flag.y;
                  busMinY = Math.min(busMinY, flagY);
                  busMaxY = Math.max(busMaxY, flagY);
                } else if (group.flag.at === 'bottom') {
                  busMinY -= 35;
                  flagY = busMinY;
                } else if (group.flag.at === 'top') {
                  busMaxY += 35;
                  flagY = busMaxY;
                }
              }

              let portY = (maxY + minY) / 2;
              if (group.port) {
                if (group.port.y !== undefined) {
                  portY = group.port.y;
                  busMinY = Math.min(busMinY, portY);
                  busMaxY = Math.max(busMaxY, portY);
                } else if (group.port.at === 'bottom') {
                  busMinY -= 35;
                  portY = busMinY;
                } else if (group.port.at === 'top') {
                  busMaxY += 35;
                  portY = busMaxY;
                }
              }

              if (busMinY !== busMaxY) {
                const busLine = [[busX, busMinY, busX, busMaxY]];
                await createWire(busLine, busNet);
              }

              // Optional Flag on the bus (with horizontal step-out when vertical bus extends +Y above an upright Power flag)
              if (group.flag) {
                const fType = group.flag.type || 'Power';
                const fRot = group.flag.rotation !== undefined ? group.flag.rotation : 0;
                const defaultStubDx = (fType === 'Power' && fRot === 0 && busMaxY > flagY)
                  ? (group.busOffset < 0 ? -35 : 35)
                  : 0;
                const stubDx = group.flag.stubDx !== undefined ? group.flag.stubDx : defaultStubDx;
                const fx = busX + stubDx;
                if (stubDx !== 0) {
                  await createWire([[busX, flagY, fx, flagY]], busNet);
                }
                await createFlag(fType, group.flag.net || group.net, fx, flagY, fRot);
              }

              // Optional Port on the bus
              if (group.port) {
                const port = await createPort(
                  group.port.portType || group.port.type || 'OUT',
                  group.port.net || group.net,
                  busX, portY,
                  group.port.rotation,
                  group.port.direction || (group.busOffset > 0 ? 'right' : 'left')
                );
                results.ports.push({ net: group.port.net || group.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                updateBounds(busX, portY, 30);
              }

              results.wires.push({
                from: group.comp + ' (pinGroup ' + group.pins.length + ' pins)',
                to: 'bus@' + busX,
                net: group.net
              });
              continue;
            }

            const sameX = pins.every(p => p.x === pins[0].x);
            const sameY = pins.every(p => p.y === pins[0].y);
            if (sameX) {
              const minY = Math.min(...pins.map(p => p.y));
              const maxY = Math.max(...pins.map(p => p.y));
              const line = [[pins[0].x, minY, pins[0].x, maxY]];
              const wire = await createWire(line, busNet);
              results.wires.push({
                from: group.comp + ' (pinGroup ' + group.pins.join(',') + ')',
                to: 'bus',
                primitiveId: wire ? wire.getState_PrimitiveId() : null
              });
              if (group.flag) {
                const fY = group.flag.y !== undefined ? group.flag.y : ((group.flag.at === 'top') ? maxY : ((group.flag.at === 'bottom') ? minY : Math.round((maxY + minY) / 2)));
                const stubLen = group.flag.stubLength || 25;
                const fDir = group.flag.direction || (group.flag.at === 'top' ? 'up' : (group.flag.at === 'bottom' ? 'down' : 'left'));
                const uFDir = getDirectionVector(fDir);
                const endX = pins[0].x + uFDir.dx * stubLen;
                const endY = fY + uFDir.dy * stubLen;
                if (stubLen > 0) {
                  await createWire([[pins[0].x, fY, endX, endY]]);
                }
                const fRot = group.flag.rotation !== undefined ? group.flag.rotation : (group.flag.type === 'Ground' ? 0 : 0);
                await createFlag(group.flag.type || 'Power', group.flag.net || group.net, endX, endY, fRot);
              }
              if (group.port) {
                const pY = group.port.y !== undefined ? group.port.y : ((group.port.at === 'top') ? maxY : ((group.port.at === 'bottom') ? minY : Math.round((maxY + minY) / 2)));
                const stubLen = group.port.stubLength || 30;
                const pDir = group.port.direction || 'left';
                const uPDir = getDirectionVector(pDir);
                const endX = pins[0].x + uPDir.dx * stubLen;
                const endY = pY + uPDir.dy * stubLen;
                if (stubLen > 0) {
                  await createWire([[pins[0].x, pY, endX, endY]]);
                }
                const port = await createPort(group.port.portType || group.port.type || 'OUT', group.port.net || group.net, endX, endY, group.port.rotation, pDir);
                results.ports.push({ net: group.port.net || group.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                updateBounds(endX, endY, 30);
              }
            } else if (sameY) {
              const busOffsetY = group.busOffsetY !== undefined ? group.busOffsetY : (group.busOffset !== undefined ? group.busOffset : 0);
              const busY = pins[0].y + busOffsetY;

              if (busOffsetY !== 0) {
                for (const p of pins) {
                  const stub = makeOrthogonalLine(p.x, p.y, p.x, busY);
                  if (stub.length > 0) {
                    await createWire(stub);
                  }
                }
              }

              const minX = Math.min(...pins.map(p => p.x));
              const maxX = Math.max(...pins.map(p => p.x));
              const line = [[minX, busY, maxX, busY]];
              const wire = await createWire(line, busNet);
              results.wires.push({
                from: group.comp + ' (pinGroup ' + group.pins.join(',') + ')',
                to: 'bus',
                primitiveId: wire ? wire.getState_PrimitiveId() : null
              });
              if (group.flag) {
                const fX = group.flag.x !== undefined ? group.flag.x : ((group.flag.at === 'left') ? minX : ((group.flag.at === 'right') ? maxX : Math.round((minX + maxX) / 2)));
                const stubLen = group.flag.stubLength || 25;
                const fDir = group.flag.direction || (group.flag.at === 'top' ? 'up' : 'down');
                const uFDir = getDirectionVector(fDir);
                const endX = fX + uFDir.dx * stubLen;
                const endY = busY + uFDir.dy * stubLen;
                if (stubLen > 0) {
                  await createWire([[fX, busY, endX, endY]]);
                }
                const fRot = group.flag.rotation !== undefined ? group.flag.rotation : (group.flag.type === 'Ground' ? 0 : 0);
                await createFlag(group.flag.type || 'Power', group.flag.net || group.net, endX, endY, fRot);
              }
              if (group.port) {
                const pX = group.port.x !== undefined ? group.port.x : ((group.port.at === 'left') ? minX : ((group.port.at === 'right') ? maxX : Math.round((minX + maxX) / 2)));
                const stubLen = group.port.stubLength || 30;
                const pDir = group.port.direction || 'down';
                const uPDir = getDirectionVector(pDir);
                const endX = pX + uPDir.dx * stubLen;
                const endY = busY + uPDir.dy * stubLen;
                if (stubLen > 0) {
                  await createWire([[pX, busY, endX, endY]]);
                }
                const port = await createPort(group.port.portType || group.port.type || 'OUT', group.port.net || group.net, endX, endY, group.port.rotation, pDir);
                results.ports.push({ net: group.port.net || group.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                updateBounds(endX, endY, 30);
              }
            } else {
              for (let i = 0; i < pins.length - 1; i++) {
                const line = makeOrthogonalLine(pins[i].x, pins[i].y, pins[i+1].x, pins[i+1].y);
                if (line.length > 0) {
                  const wire = await createWire(line, i === 0 ? busNet : undefined);
                  results.wires.push({
                    from: group.comp + '.' + group.pins[i],
                    to: group.comp + '.' + group.pins[i+1],
                    primitiveId: wire ? wire.getState_PrimitiveId() : null
                  });
                }
              }
            }
          }

          // 3. Process Rails (with jog, series components, branches, dividers, flags & ports)
          for (const rail of (mod.rails || [])) {
            const sourceComp = results.components[rail.from.comp];
            if (!sourceComp) continue;
            const startPin = sourceComp.pins[String(rail.from.pin)];
            if (!startPin) continue;

            const dir = rail.direction || 'right';
            const uDir = getDirectionVector(dir);

            let currX = startPin.x;
            let currY = startPin.y;
            updateBounds(currX, currY, 20);

            // 3a. Handle Jog
            if (rail.jog) {
              const jogDx = Math.round(rail.jog.dx || 0);
              const jogDy = Math.round(rail.jog.dy || 0);
              const jogTargetX = currX + jogDx;
              const jogTargetY = currY + jogDy;

              const jogWire = makeOrthogonalLine(currX, currY, jogTargetX, jogTargetY, !!rail.jog.preferVertical);
              if (jogWire.length > 0) {
                const wire = await createWire(jogWire);
                results.wires.push({
                  from: rail.from.comp + '.' + rail.from.pin,
                  to: 'JogEnd(' + jogTargetX + ',' + jogTargetY + ')',
                  primitiveId: wire ? wire.getState_PrimitiveId() : null
                });
              }
              currX = jogTargetX;
              currY = jogTargetY;
              updateBounds(currX, currY, 20);
            }

            // 3a.4. If rail specifies divider with bottomComponent/bottomResistor without topResistor, map to branchesBefore
            if (rail.divider && (rail.divider.bottomComponent || rail.divider.bottomResistor) && !rail.divider.topResistor) {
              const botComp = rail.divider.bottomComponent || rail.divider.bottomResistor;
              if (!rail.branchesBefore) rail.branchesBefore = [];
              rail.branchesBefore.push({
                component: botComp,
                branchLength: rail.divider.branchLength || 40,
                groundStub: rail.divider.groundStub || 25
              });
            }

            // 3a.5. Handle Branches before series components (e.g. divider tap before R_FB1)
            for (const branch of (rail.branchesBefore || [])) {
              if (branch.leadLength) {
                const nextX = currX + uDir.dx * branch.leadLength;
                const nextY = currY + uDir.dy * branch.leadLength;
                const leadLine = makeOrthogonalLine(currX, currY, nextX, nextY);
                if (leadLine.length > 0) {
                  await createWire(leadLine);
                }
                currX = nextX;
                currY = nextY;
                updateBounds(currX, currY, 20);
              }

              const tapX = currX;
              const tapY = currY;
              const branchLen = branch.branchLength || 40;
              const topPinTargetY = tapY - branchLen; // -Y is DOWN

              const dev = await resolveDevice(branch.component);
              const compRot = branch.component.rotation !== undefined ? branch.component.rotation : 90;
              const estCenterY = topPinTargetY - 20;

              const bAddIntoBom = branch.component.addIntoBom !== undefined ? Boolean(branch.component.addIntoBom) : true;
              const bAddIntoPcb = branch.component.addIntoPcb !== undefined ? Boolean(branch.component.addIntoPcb) : true;
              const comp = await eda.sch_PrimitiveComponent.create(
                dev, tapX, estCenterY, undefined, compRot, false, bAddIntoBom, bAddIntoPcb
              );
              const primId = comp.getState_PrimitiveId();
              await applyComponentLabels(primId, branch.component.id, branch.component.value || branch.component.name, branch.component.labelOffsets, compRot);
              const pinData = await getComponentPinMap(comp);

              const sortedPins = [...pinData.pins].sort((a, b) => b.y - a.y);
              const topPin = sortedPins[0];
              const bottomPin = sortedPins[sortedPins.length - 1];

              results.components[branch.component.id] = {
                id: branch.component.id,
                primitiveId: primId,
                x: tapX,
                y: estCenterY,
                pins: pinData.pinMap
              };
              updateBounds(tapX, estCenterY, 40);

              // Wire from tap to top pin
              const topWireLine = makeOrthogonalLine(tapX, tapY, topPin.x, topPin.y);
              if (topWireLine.length > 0) {
                await createWire(topWireLine);
              }

              // Ground stub from bottom pin
              const gndStubLen = branch.groundStub || 30;
              const gndEndY = bottomPin.y - gndStubLen;
              await createWire([[bottomPin.x, bottomPin.y, bottomPin.x, gndEndY]]);

              // Ground flag
              await createFlag('Ground', 'GND', bottomPin.x, gndEndY, 0);
            }

            // 3b. Handle Series Components along the rail
            for (const sItem of (rail.series || [])) {
              // Tap before series component
              if (sItem.tapBefore) {
                if (sItem.tapBefore.port) {
                  const pSpec = sItem.tapBefore.port;
                  let pX = currX;
                  let pY = currY;
                  const pDirName = pSpec.direction || (dir === 'left' ? 'left' : 'right');
                  if (pSpec.stubLength) {
                    const sDir = getDirectionVector(pDirName);
                    pX = currX + sDir.dx * pSpec.stubLength;
                    pY = currY + sDir.dy * pSpec.stubLength;
                    await createWire(makeOrthogonalLine(currX, currY, pX, pY));
                  }
                  const port = await createPort(
                    pSpec.portType || pSpec.type || 'BI',
                    pSpec.net,
                    pX, pY,
                    pSpec.rotation,
                    pDirName
                  );
                  results.ports.push({ net: pSpec.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                  updateBounds(pX, pY, 30);
                }
                if (sItem.tapBefore.flag) {
                  const fSpec = sItem.tapBefore.flag;
                  await createFlag(fSpec.type || 'Power', fSpec.net, currX, currY, fSpec.rotation);
                }
              }

              // Place series component
              const sCompSpec = sItem.component;
              const sDev = await resolveDevice(sCompSpec);
              const sRot = sCompSpec.rotation !== undefined ? sCompSpec.rotation : (uDir.dy !== 0 ? 90 : 0);
              const wireLen = sItem.wireLength !== undefined ? sItem.wireLength : 30;

              const estCenterX = currX + uDir.dx * (wireLen + 20);
              const estCenterY = currY + uDir.dy * (wireLen + 20);

              const sAddIntoBom = sCompSpec.addIntoBom !== undefined ? Boolean(sCompSpec.addIntoBom) : true;
              const sAddIntoPcb = sCompSpec.addIntoPcb !== undefined ? Boolean(sCompSpec.addIntoPcb) : true;
              const sComp = await eda.sch_PrimitiveComponent.create(
                sDev, estCenterX, estCenterY, undefined, sRot, false, sAddIntoBom, sAddIntoPcb
              );
              const sPrimId = sComp.getState_PrimitiveId();
              await applyComponentLabels(sPrimId, sCompSpec.id, sCompSpec.value || sCompSpec.name, sCompSpec.labelOffsets, sRot);
              const sPinData = await getComponentPinMap(sComp);

              // Sort pins along travel direction
              let pinIn, pinOut;
              if (uDir.dx > 0) { // Moving right
                const sorted = [...sPinData.pins].sort((a, b) => a.x - b.x);
                pinIn = sorted[0];
                pinOut = sorted[sorted.length - 1];
              } else if (uDir.dx < 0) { // Moving left
                const sorted = [...sPinData.pins].sort((a, b) => b.x - a.x);
                pinIn = sorted[0];
                pinOut = sorted[sorted.length - 1];
              } else if (uDir.dy > 0) { // Moving up
                const sorted = [...sPinData.pins].sort((a, b) => a.y - b.y);
                pinIn = sorted[0];
                pinOut = sorted[sorted.length - 1];
              } else { // Moving down
                const sorted = [...sPinData.pins].sort((a, b) => b.y - a.y);
                pinIn = sorted[0];
                pinOut = sorted[sorted.length - 1];
              }

              // Connect curr to pinIn
              const inWire = makeOrthogonalLine(currX, currY, pinIn.x, pinIn.y);
              if (inWire.length > 0) {
                await createWire(inWire);
              }

              results.components[sCompSpec.id] = {
                id: sCompSpec.id,
                primitiveId: sPrimId,
                x: estCenterX,
                y: estCenterY,
                pins: sPinData.pinMap
              };
              updateBounds(estCenterX, estCenterY, 40);

              // Update curr to pinOut
              currX = pinOut.x;
              currY = pinOut.y;

              // Tap after series component
              if (sItem.tapAfter) {
                if (sItem.tapAfter.port) {
                  const pSpec = sItem.tapAfter.port;
                  let pX = currX;
                  let pY = currY;
                  const pDirName = pSpec.direction || (dir === 'left' ? 'left' : 'right');
                  if (pSpec.stubLength) {
                    const sDir = getDirectionVector(pDirName);
                    pX = currX + sDir.dx * pSpec.stubLength;
                    pY = currY + sDir.dy * pSpec.stubLength;
                    await createWire(makeOrthogonalLine(currX, currY, pX, pY));
                  }
                  const port = await createPort(
                    pSpec.portType || pSpec.type || 'BI',
                    pSpec.net,
                    pX, pY,
                    pSpec.rotation,
                    pDirName
                  );
                  results.ports.push({ net: pSpec.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                  updateBounds(pX, pY, 30);
                }
              }
            }

            // 3c. Main Rail Extension
            const railStartX = currX;
            const railStartY = currY;
            const maxBranchDist = Math.max(
              0,
              ...(rail.branches || []).map(b => b.atDistance || 0),
              ...(rail.dividers || (rail.divider ? [rail.divider] : [])).map(d => d.atDistance || 0)
            );
            const totalLen = Math.max(rail.length || 0, maxBranchDist > 0 ? (maxBranchDist + 20) : 0);

            if (totalLen > 0) {
              const endX = railStartX + uDir.dx * totalLen;
              const endY = railStartY + uDir.dy * totalLen;

              const mainWireNet = (rail.flag || rail.port) ? undefined : (rail.net || undefined);
              const mainRailLine = makeOrthogonalLine(railStartX, railStartY, endX, endY);
              const railWire = await createWire(mainRailLine, mainWireNet);
              results.wires.push({
                name: rail.name,
                from: 'RailStart(' + railStartX + ',' + railStartY + ')',
                to: 'RailEnd(' + endX + ',' + endY + ')',
                primitiveId: railWire ? railWire.getState_PrimitiveId() : null
              });
              currX = endX;
              currY = endY;
              updateBounds(endX, endY, 30);
            }

            // 3d. Rail Termination: Flag or Port
            if (rail.flag) {
              let fX = currX;
              let fY = currY;
              if (rail.flag.stubLength) {
                const sDir = getDirectionVector(rail.flag.direction || dir);
                fX = currX + sDir.dx * rail.flag.stubLength;
                fY = currY + sDir.dy * rail.flag.stubLength;
                await createWire(makeOrthogonalLine(currX, currY, fX, fY));
              }
              await createFlag(
                rail.flag.type || 'Power',
                rail.flag.net || rail.net,
                fX,
                fY,
                rail.flag.rotation
              );
            } else if (rail.port) {
              let pX = currX;
              let pY = currY;
              const pDirName = rail.port.direction || dir;
              if (rail.port.stubLength) {
                const sDir = getDirectionVector(pDirName);
                pX = currX + sDir.dx * rail.port.stubLength;
                pY = currY + sDir.dy * rail.port.stubLength;
                await createWire(makeOrthogonalLine(currX, currY, pX, pY));
              }
              const port = await createPort(
                rail.port.portType || rail.port.type || 'OUT',
                rail.port.net || rail.net,
                pX,
                pY,
                rail.port.rotation,
                pDirName
              );
              results.ports.push({
                type: rail.port.portType || rail.port.type,
                net: rail.port.net,
                primitiveId: port ? port.getState_PrimitiveId() : null
              });
              updateBounds(pX, pY, 30);
            }

            // 3e. Branches (e.g. bypass capacitors hanging below the rail)
            for (const branch of (rail.branches || [])) {
              const branchDist = branch.atDistance || (totalLen / 2);
              const tapX = railStartX + uDir.dx * branchDist;
              const tapY = railStartY + uDir.dy * branchDist;

              const branchLen = branch.branchLength || 40;
              const topPinTargetY = tapY - branchLen; // -Y is DOWN

              const dev = await resolveDevice(branch.component);
              const compRot = branch.component.rotation !== undefined ? branch.component.rotation : 90;
              const estCenterY = topPinTargetY - 20;

              const bAddIntoBom = branch.component.addIntoBom !== undefined ? Boolean(branch.component.addIntoBom) : true;
              const bAddIntoPcb = branch.component.addIntoPcb !== undefined ? Boolean(branch.component.addIntoPcb) : true;
              const comp = await eda.sch_PrimitiveComponent.create(
                dev, tapX, estCenterY, undefined, compRot, false, bAddIntoBom, bAddIntoPcb
              );
              const primId = comp.getState_PrimitiveId();
              await applyComponentLabels(primId, branch.component.id, branch.component.value || branch.component.name, branch.component.labelOffsets, compRot);
              const pinData = await getComponentPinMap(comp);

              const sortedPins = [...pinData.pins].sort((a, b) => b.y - a.y);
              const topPin = sortedPins[0];
              const bottomPin = sortedPins[sortedPins.length - 1];

              results.components[branch.component.id] = {
                id: branch.component.id,
                primitiveId: primId,
                x: tapX,
                y: estCenterY,
                pins: pinData.pinMap
              };
              updateBounds(tapX, estCenterY, 40);

              // Wire from tap to top pin
              const topWireLine = makeOrthogonalLine(tapX, tapY, topPin.x, topPin.y);
              if (topWireLine.length > 0) {
                await createWire(topWireLine);
              }

              // Ground stub from bottom pin
              const gndStubLen = branch.groundStub || 30;
              const gndEndY = bottomPin.y - gndStubLen;
              await createWire([[bottomPin.x, bottomPin.y, bottomPin.x, gndEndY]]);

              // Ground flag
              await createFlag('Ground', 'GND', bottomPin.x, gndEndY, 0);
            }

            // 3f. Voltage Dividers
            const dividersList = rail.dividers || (rail.divider ? [rail.divider] : []);
            for (const div of dividersList) {
              const divDist = div.atDistance || (totalLen / 2);
              const divTapX = railStartX + uDir.dx * divDist;
              const divTapY = railStartY + uDir.dy * divDist;

              const branchLen = div.branchLength || 45;
              const spacing = div.dividerSpacing || 45;
              const gndStubLen = div.groundStub || 25;

              // Top Resistor
              const topDev = await resolveDevice(div.topResistor);
              const topRot = div.topResistor.rotation !== undefined ? div.topResistor.rotation : 90;
              const estTopCenterY = divTapY - branchLen;
              const tAddIntoBom = div.topResistor.addIntoBom !== undefined ? Boolean(div.topResistor.addIntoBom) : true;
              const tAddIntoPcb = div.topResistor.addIntoPcb !== undefined ? Boolean(div.topResistor.addIntoPcb) : true;
              const topComp = await eda.sch_PrimitiveComponent.create(
                topDev, divTapX, estTopCenterY, undefined, topRot, false, tAddIntoBom, tAddIntoPcb
              );
              const topPrimId = topComp.getState_PrimitiveId();
              await applyComponentLabels(topPrimId, div.topResistor.id, div.topResistor.value || div.topResistor.name, div.topResistor.labelOffsets, topRot);
              const topPinData = await getComponentPinMap(topComp);
              const topSorted = [...topPinData.pins].sort((a, b) => b.y - a.y);
              const topPin1 = topSorted[0]; // Higher Y
              const topPin2 = topSorted[topSorted.length - 1]; // Lower Y

              results.components[div.topResistor.id] = {
                id: div.topResistor.id,
                primitiveId: topPrimId,
                x: divTapX,
                y: estTopCenterY,
                pins: topPinData.pinMap
              };

              // Wire from rail tap to topPin1
              await createWire(makeOrthogonalLine(divTapX, divTapY, topPin1.x, topPin1.y));

              // Bottom Resistor
              const botDev = await resolveDevice(div.bottomResistor);
              const botRot = div.bottomResistor.rotation !== undefined ? div.bottomResistor.rotation : 90;
              const midY = topPin2.y;
              const estBotCenterY = midY - spacing;
              const botAddIntoBom = div.bottomResistor.addIntoBom !== undefined ? Boolean(div.bottomResistor.addIntoBom) : true;
              const botAddIntoPcb = div.bottomResistor.addIntoPcb !== undefined ? Boolean(div.bottomResistor.addIntoPcb) : true;
              const botComp = await eda.sch_PrimitiveComponent.create(
                botDev, divTapX, estBotCenterY, undefined, botRot, false, botAddIntoBom, botAddIntoPcb
              );
              const botPrimId = botComp.getState_PrimitiveId();
              await applyComponentLabels(botPrimId, div.bottomResistor.id, div.bottomResistor.value || div.bottomResistor.name, div.bottomResistor.labelOffsets, botRot);
              const botPinData = await getComponentPinMap(botComp);
              const botSorted = [...botPinData.pins].sort((a, b) => b.y - a.y);
              const botPin1 = botSorted[0]; // Higher Y
              const botPin2 = botSorted[botSorted.length - 1]; // Lower Y

              results.components[div.bottomResistor.id] = {
                id: div.bottomResistor.id,
                primitiveId: botPrimId,
                x: divTapX,
                y: estBotCenterY,
                pins: botPinData.pinMap
              };

              // Wire between top resistor bottom pin and bottom resistor top pin
              await createWire(makeOrthogonalLine(topPin2.x, topPin2.y, botPin1.x, botPin1.y));

              // Midpoint Tap Port
              if (div.tapPort) {
                const pSpec = div.tapPort;
                const stubLen = pSpec.stubLength !== undefined ? pSpec.stubLength : 30;
                const pDirName = pSpec.direction || 'right';
                const pDir = getDirectionVector(pDirName);
                const portX = divTapX + pDir.dx * stubLen;
                const portY = midY + pDir.dy * stubLen;
                if (stubLen > 0) {
                  await createWire(makeOrthogonalLine(divTapX, midY, portX, portY));
                }
                const port = await createPort(
                  pSpec.portType || pSpec.type || 'OUT',
                  pSpec.net,
                  portX, portY,
                  pSpec.rotation,
                  pDirName
                );
                results.ports.push({ net: pSpec.net, primitiveId: port ? port.getState_PrimitiveId() : null });
                updateBounds(portX, portY, 30);
              }

              // Ground stub from bottom resistor bottom pin
              const gndEndY = botPin2.y - gndStubLen;
              await createWire([[botPin2.x, botPin2.y, botPin2.x, gndEndY]]);
              await createFlag('Ground', 'GND', botPin2.x, gndEndY, 0);
            }
          }

          // 4. Ground Pins on Components (e.g. Pin 5 GND)
          for (const gndSpec of (mod.groundPins || [])) {
            const comp = results.components[gndSpec.comp];
            if (!comp) continue;
            const pin = comp.pins[String(gndSpec.pin)];
            if (!pin) continue;

            const gDir = gndSpec.direction || 'down';
            const uGDir = getDirectionVector(gDir);
            const stubLen = gndSpec.stubLength || 35;
            const gndEndX = pin.x + uGDir.dx * stubLen;
            const gndEndY = pin.y + uGDir.dy * stubLen;

            const defRot = gDir === 'right' ? 270 : (gDir === 'left' ? 90 : (gDir === 'up' ? 180 : 0));
            const flagRot = gndSpec.rotation !== undefined ? gndSpec.rotation : defRot;

            const wire = await createWire([[pin.x, pin.y, gndEndX, gndEndY]]);
            results.wires.push({
              from: gndSpec.comp + '.' + gndSpec.pin,
              to: 'GND(' + gndEndX + ',' + gndEndY + ')',
              primitiveId: wire ? wire.getState_PrimitiveId() : null
            });

            await createFlag('Ground', 'GND', gndEndX, gndEndY, flagRot);
          }

          // 5. Standalone Net Ports / Flags
          for (const np of (mod.netPorts || [])) {
            const comp = results.components[np.comp];
            if (!comp) continue;
            const pin = comp.pins[String(np.pin)];
            if (!pin) continue;

            const pDirName = np.direction || 'right';
            const pDir = getDirectionVector(pDirName);
            const stubLen = np.stubLength || 30;
            const portX = pin.x + pDir.dx * stubLen;
            const portY = pin.y + pDir.dy * stubLen;

            if (stubLen > 0) {
              await createWire(makeOrthogonalLine(pin.x, pin.y, portX, portY));
            }

            const port = await createPort(
              np.portType || np.type || 'OUT',
              np.net,
              portX, portY,
              np.rotation,
              pDirName
            );
            results.ports.push({
              type: np.portType || np.type,
              net: np.net,
              primitiveId: port ? port.getState_PrimitiveId() : null
            });
            updateBounds(portX, portY, 30);
          }

          // 6. No-Connect (NC) Pins on Components (cached raw pins lookup)
          const ncList = mod.ncPins || mod.noConnectPins || [];
          if (ncList.length > 0) {
            const rawPinsByComp = {};
            for (const ncSpec of ncList) {
              const comp = results.components[ncSpec.comp];
              if (!comp || !comp.primitiveId) continue;
              if (!rawPinsByComp[comp.primitiveId]) {
                try {
                  rawPinsByComp[comp.primitiveId] = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(comp.primitiveId);
                } catch(e) {}
              }
              const rawPins = rawPinsByComp[comp.primitiveId] || [];
              const targetPin = rawPins.find(p => {
                const pNum = String(p.pinNumber || (p.getState_PinNumber ? p.getState_PinNumber() : '') || '');
                const pName = String(p.pinName || (p.getState_PinName ? p.getState_PinName() : '') || '');
                return pNum === String(ncSpec.pin) || pName === String(ncSpec.pin);
              });
              if (targetPin) {
                try {
                  await eda.sch_PrimitivePin.modify(targetPin, { noConnected: true });
                } catch(e) {}
              }
            }
          }
        }

        // Law 3: Automatic Collision & Overlap Detector (orientation-aware for horizontal & vertical ports/flags)
        results.collisions = [];
        const allPorts = results.portsDetails || [];
        const allFlags = results.flagsDetails || [];

        function getPortBox(p) {
          const d = p.dir || 'right';
          if (d === 'up') return { minX: p.x - 8, maxX: p.x + 8, minY: p.y, maxY: p.y + 80 };
          if (d === 'down') return { minX: p.x - 8, maxX: p.x + 8, minY: p.y - 80, maxY: p.y };
          if (d === 'left') return { minX: p.x - 75, maxX: p.x, minY: p.y - 9, maxY: p.y + 9 };
          return { minX: p.x, maxX: p.x + 75, minY: p.y - 9, maxY: p.y + 9 };
        }

        function getFlagBox(f) {
          const isGnd = (f.type === 'Ground');
          if (isGnd) return { minX: f.x - 14, maxX: f.x + 14, minY: f.y - 25, maxY: f.y + 2 };
          return { minX: f.x - 28, maxX: f.x + 28, minY: f.y - 2, maxY: f.y + 30 };
        }

        function boxesOverlap(a, b) {
          return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
        }

        // Check Port vs Port collisions (including same-net visual overlaps unless identical coordinate)
        for (let i = 0; i < allPorts.length; i++) {
          for (let j = i + 1; j < allPorts.length; j++) {
            const p1 = allPorts[i];
            const p2 = allPorts[j];
            if (p1.x === p2.x && p1.y === p2.y) continue;
            if (boxesOverlap(getPortBox(p1), getPortBox(p2))) {
              const dx = Math.abs(p1.x - p2.x);
              const dy = Math.abs(p1.y - p2.y);
              const msg = '[COLLISION DETECTED] NetPort ' + p1.net + ' at (' + p1.x + ',' + p1.y + ',dir=' + (p1.dir || 'right') + ') overlaps NetPort ' + p2.net + ' at (' + p2.x + ',' + p2.y + ',dir=' + (p2.dir || 'right') + ')! (dx=' + dx + ', dy=' + dy + ')';
              results.warnings.push(msg);
              results.collisions.push({ type: 'PortVsPort', item1: p1, item2: p2, msg });
            }
          }
        }

        // Check Port vs Flag collisions
        for (const p of allPorts) {
          for (const f of allFlags) {
            if (p.x === f.x && p.y === f.y) continue;
            if (boxesOverlap(getPortBox(p), getFlagBox(f))) {
              const dx = Math.abs(p.x - f.x);
              const dy = Math.abs(p.y - f.y);
              const msg = '[COLLISION DETECTED] NetPort ' + p.net + ' at (' + p.x + ',' + p.y + ') overlaps Flag ' + f.net + ' at (' + f.x + ',' + f.y + ')! (dx=' + dx + ', dy=' + dy + ')';
              results.warnings.push(msg);
              results.collisions.push({ type: 'PortVsFlag', item1: p, item2: f, msg });
            }
          }
        }

        // Check Flag vs Flag collisions
        for (let i = 0; i < allFlags.length; i++) {
          for (let j = i + 1; j < allFlags.length; j++) {
            const f1 = allFlags[i];
            const f2 = allFlags[j];
            if (f1.x === f2.x && f1.y === f2.y) continue;
            if (boxesOverlap(getFlagBox(f1), getFlagBox(f2))) {
              const dx = Math.abs(f1.x - f2.x);
              const dy = Math.abs(f1.y - f2.y);
              const msg = '[COLLISION DETECTED] Flag ' + f1.net + ' at (' + f1.x + ',' + f1.y + ') overlaps Flag ' + f2.net + ' at (' + f2.x + ',' + f2.y + ')! (dx=' + dx + ', dy=' + dy + ')';
              results.warnings.push(msg);
              results.collisions.push({ type: 'FlagVsFlag', item1: f1, item2: f2, msg });
            }
          }
        }

        // Geometric Check 1: Wire passing through component bounding box
        for (const compId of Object.keys(results.components)) {
          const comp = results.components[compId];
          if (!comp || !comp.pins) continue;
          const pinList = Object.values(comp.pins);
          if (pinList.length < 4) continue; // ICs and multi-pin connectors
          const xs = pinList.map(p => p.x);
          const ys = pinList.map(p => p.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);

          const bodyLeft = minX + 5;
          const bodyRight = maxX - 5;
          const bodyBottom = minY + 5;
          const bodyTop = maxY - 5;

          if (bodyRight <= bodyLeft || bodyTop <= bodyBottom) continue;

          for (const item of allCreatedWireSegments) {
            const [x1, y1, x2, y2] = item.seg;
            const isHoriz = (y1 === y2);
            const isVert = (x1 === x2);

            if (isHoriz) {
              const segMinX = Math.min(x1, x2);
              const segMaxX = Math.max(x1, x2);
              if (y1 > bodyBottom && y1 < bodyTop && segMaxX > bodyLeft && segMinX < bodyRight) {
                const msg = '[WIRE-THROUGH-BODY] Component ' + compId + ' has horizontal wire segment [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] penetrating body interior!';
                results.warnings.push(msg);
              }
            } else if (isVert) {
              const segMinY = Math.min(y1, y2);
              const segMaxY = Math.max(y1, y2);
              if (x1 > bodyLeft && x1 < bodyRight && segMaxY > bodyBottom && segMinY < bodyTop) {
                const msg = '[WIRE-THROUGH-BODY] Component ' + compId + ' has vertical wire segment [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] penetrating body interior!';
                results.warnings.push(msg);
              }
            }
          }
        }

        // Geometric Check 2: Colinear wire overlaps
        for (let i = 0; i < allCreatedWireSegments.length; i++) {
          for (let j = i + 1; j < allCreatedWireSegments.length; j++) {
            const s1 = allCreatedWireSegments[i].seg;
            const s2 = allCreatedWireSegments[j].seg;
            // Vertical colinear overlap
            if (s1[0] === s1[2] && s2[0] === s2[2] && s1[0] === s2[0]) {
              const min1 = Math.min(s1[1], s1[3]);
              const max1 = Math.max(s1[1], s1[3]);
              const min2 = Math.min(s2[1], s2[3]);
              const max2 = Math.max(s2[1], s2[3]);
              const overlap = Math.min(max1, max2) - Math.max(min1, min2);
              if (overlap > 1) {
                const msg = '[COLINEAR-WIRE-OVERLAP] Vertical wire segments overlap at x=' + s1[0] + ': [' + min1 + '..' + max1 + '] and [' + min2 + '..' + max2 + '] (overlap=' + overlap + ')';
                results.warnings.push(msg);
              }
            }
            // Horizontal colinear overlap
            if (s1[1] === s1[3] && s2[1] === s2[3] && s1[1] === s2[1]) {
              const min1 = Math.min(s1[0], s1[2]);
              const max1 = Math.max(s1[0], s1[2]);
              const min2 = Math.min(s2[0], s2[2]);
              const max2 = Math.max(s2[0], s2[2]);
              const overlap = Math.min(max1, max2) - Math.max(min1, min2);
              if (overlap > 1) {
                const msg = '[COLINEAR-WIRE-OVERLAP] Horizontal wire segments overlap at y=' + s1[1] + ': [' + min1 + '..' + max1 + '] and [' + min2 + '..' + max2 + '] (overlap=' + overlap + ')';
                results.warnings.push(msg);
              }
            }
          }
        }

        // Geometric Check 3: Dangling Passive Component Pins
        const explicitNcSet = new Set();
        for (const mod of (spec.modules || [])) {
          for (const nc of (mod.noConnectPins || [])) {
            explicitNcSet.add(nc.comp + '.' + nc.pin);
          }
        }
        const passivePrefixes = ['R', 'C', 'L', 'F', 'Y', 'LED', 'KEY', 'TP', 'H', 'K'];
        for (const compId of Object.keys(results.components)) {
          const isPassive = passivePrefixes.some(pfx => compId.startsWith(pfx));
          if (!isPassive) continue;
          const comp = results.components[compId];
          if (!comp || !comp.pins) continue;
          for (const [pinNum, pin] of Object.entries(comp.pins)) {
            if (explicitNcSet.has(compId + '.' + pinNum)) continue;
            let touches = false;
            for (const item of allCreatedWireSegments) {
              const [x1, y1, x2, y2] = item.seg;
              if ((pin.x === x1 && pin.y === y1) || (pin.x === x2 && pin.y === y2)) {
                touches = true;
                break;
              }
              if (x1 === x2 && pin.x === x1 && pin.y >= Math.min(y1, y2) && pin.y <= Math.max(y1, y2)) {
                touches = true;
                break;
              }
              if (y1 === y2 && pin.y === y1 && pin.x >= Math.min(x1, x2) && pin.x <= Math.max(x1, x2)) {
                touches = true;
                break;
              }
            }
            if (!touches) {
              for (const p of allPorts) {
                if (p.x === pin.x && p.y === pin.y) { touches = true; break; }
              }
            }
            if (!touches) {
              for (const f of allFlags) {
                if (f.x === pin.x && f.y === pin.y) { touches = true; break; }
              }
            }
            if (!touches) {
              const msg = '[DANGLING-PIN] Passive component ' + compId + ' pin ' + pinNum + ' at (' + pin.x + ',' + pin.y + ') has no connected wire/flag/port!';
              results.warnings.push(msg);
            }
          }
        }

        // Geometric Check 4: Wire crossing an unassociated flag or port, OR piercing through an upright Power/Ground flag body
        for (const fp of [...allPorts, ...allFlags]) {
          for (const item of allCreatedWireSegments) {
            const [x1, y1, x2, y2] = item.seg;
            const isEndpoint = (fp.x === x1 && fp.y === y1) || (fp.x === x2 && fp.y === y2);
            if (isEndpoint) {
              if (x1 === x2 && fp.type === 'Power' && (fp.rot === 0 || fp.rot === undefined) && Math.max(y1, y2) > fp.y + 2) {
                results.warnings.push('[WIRE-PIERCES-FLAG] Vertical wire [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] extends +Y through Power flag (' + fp.net + ') at (' + fp.x + ',' + fp.y + ')!');
              } else if (x1 === x2 && fp.type === 'Ground' && (fp.rot === 0 || fp.rot === undefined) && Math.min(y1, y2) < fp.y - 2) {
                results.warnings.push('[WIRE-PIERCES-FLAG] Vertical wire [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] extends -Y through Ground flag (' + fp.net + ') at (' + fp.x + ',' + fp.y + ')!');
              }
              continue;
            }
            if (x1 === x2 && fp.x === x1 && fp.y > Math.min(y1, y2) && fp.y < Math.max(y1, y2)) {
              results.warnings.push('[WIRE-CROSS-FLAG] Wire [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] crosses flag/port (' + fp.net + ') at (' + fp.x + ',' + fp.y + ')');
            }
            if (y1 === y2 && fp.y === y1 && fp.x > Math.min(x1, x2) && fp.x < Math.max(x1, x2)) {
              results.warnings.push('[WIRE-CROSS-FLAG] Wire [(' + x1 + ',' + y1 + ')->(' + x2 + ',' + y2 + ')] crosses flag/port (' + fp.net + ') at (' + fp.x + ',' + fp.y + ')');
            }
          }
        }

        // Targeted hide redundant auto-generated Name labels on wire segments
        await hideRedundantWireLabels();

        // Post-compile live sheet size, zero-text, and actual primitive BBox verification
        try {
          const tIds = await eda.sch_PrimitiveText.getAllPrimitiveId().catch(() => []);
          results.lingeringTextCount = (tIds || []).length;
          if (results.lingeringTextCount > 0) {
            results.warnings.push('[LINGERING-TEXT-WARNING] Found ' + results.lingeringTextCount + ' unexpected sch_PrimitiveText primitives on canvas!');
          }

          const pageInfo = await eda.dmt_Schematic.getCurrentSchematicPageInfo().catch(() => null);
          results.verifiedSheetSize = pageInfo?.titleBlockData?.['Page Size']?.value || pageInfo?.titleBlockData?.Size?.value || null;
          if (results.verifiedSheetSize && String(results.verifiedSheetSize).trim().toUpperCase() !== pageSizeName) {
            results.warnings.push('[SHEET-SIZE-MISMATCH] Expected ' + pageSizeName + ' sheet, found ' + results.verifiedSheetSize);
          }

          const finalComps = await eda.sch_PrimitiveComponent.getAll().catch(() => []);
          const nonSheetIds = [];
          for (const fc of (finalComps || [])) {
            const ct = fc.getState_ComponentType ? fc.getState_ComponentType() : '';
            if (ct !== 'sheet') {
              nonSheetIds.push(fc.getState_PrimitiveId());
            }
          }
          const finalWires = await eda.sch_PrimitiveWire.getAllPrimitiveId().catch(() => []);
          const bboxTargetIds = [...nonSheetIds, ...(finalWires || [])];
          if (bboxTargetIds.length > 0 && eda.sch_Primitive && typeof eda.sch_Primitive.getPrimitivesBBox === 'function') {
            results.canvasBBox = await Promise.race([
              eda.sch_Primitive.getPrimitivesBBox(bboxTargetIds),
              new Promise(r => setTimeout(() => r(null), 10000))
            ]);
            if (results.canvasBBox) {
              const b = results.canvasBBox;
              if (b.minX < 0 || b.maxX > sheetDims.width || b.minY < 0 || b.maxY > sheetDims.height) {
                results.warnings.push(
                  '[CANVAS-BBOX-OUT-OF-BOUNDS] Actual primitives BBox [' +
                  Math.round(b.minX) + '..' + Math.round(b.maxX) + ', ' +
                  Math.round(b.minY) + '..' + Math.round(b.maxY) + '] overflows ' +
                  pageSizeName + ' [0..' + sheetDims.width + ', 0..' + sheetDims.height + ']!'
                );
              }
            }
          }
        } catch(verifyErr) {
          results.postVerifyError = verifyErr.message;
        }

        // Save and render the generated circuit region
        try {
          if (typeof eda.dmt_EditorControl?.saveDocument === 'function') {
            await eda.dmt_EditorControl.saveDocument();
          }
          const saveRes = await eda.sch_Document.save();
          results.saved = (saveRes === true || saveRes?.ok === true || saveRes === undefined);
          await new Promise(r => setTimeout(r, 400));
          const proj = await eda.dmt_Project.getCurrentProjectInfo();
          const targetBoard = (spec.boardName && proj?.data)
            ? (proj.data.find(b => b.name === spec.boardName) || proj.data[0])
            : proj?.data?.[0];
          const sch = targetBoard?.schematic;
          const activePage = targetPage || sch?.page?.[0];

          let renderBox = spec.renderRegion || null;
          if (!renderBox && isFinite(bounds.minX) && isFinite(bounds.maxX)) {
            const pad = 60;
            renderBox = {
              minX: Math.round(bounds.minX - pad),
              minY: Math.round(bounds.minY - pad),
              maxX: Math.round(bounds.maxX + pad),
              maxY: Math.round(bounds.maxY + pad)
            };
          }
          if (!renderBox) {
            renderBox = { minX: 0, minY: 0, maxX: sheetDims.width, maxY: sheetDims.height };
          }

          const renderWidth = spec.renderWidth || 1500;
          const renderRes = await Promise.race([
            eda.sch_Document.renderRegion({
              projectId: proj.uuid,
              schematicName: sch.name,
              pageName: activePage?.name || 'P1',
              region: renderBox,
              width: renderWidth,
              format: 'png'
            }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('renderRegion timed out after 20s')), 20000))
          ]);

          if (renderRes && renderRes.ok && renderRes.value) {
            const buf = await renderRes.value.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let bin = '';
            const len = bytes.byteLength;
            const ch = 8192;
            for (let i = 0; i < len; i += ch) {
              bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + ch, len)));
            }
            results.screenshotBase64 = btoa(bin);
          }
        } catch(e) {
          results.renderError = e.message;
        }

        return { ok: true, results };
      } catch (err) {
        return { ok: false, error: err.message, stack: err.stack, results };
      } finally {
        if (dialogWatcherId) {
          clearInterval(dialogWatcherId);
        }
      }
    `;
  }
}
