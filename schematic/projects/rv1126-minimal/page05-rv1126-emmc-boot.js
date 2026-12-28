import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const probedPinmaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'probed-pinmaps.json'), 'utf8'));

export function getPage05Spec() {
  const subPins = probedPinmaps.RV1126_4.pins;

  // Strict pin map for RV1126_4 (per RV1126 Datasheet Table 2-3 & Table 3-2)
  const part4NetMap = {
    // eMMC Control (T4, T1, R3)
    'T4': 'EMMC_CMD',
    'R3': 'EMMC_RSTn',
    // T1 (CLKO) is handled via series damping resistor R_EMMC_CLK
    'T1': false,

    // DDR Pins on Part 4
    'N1': 'DDR_DQS2N',
    'N2': 'DDR_DQS2P',
    'N3': 'DDR_DM0',
    'N4': 'DDR_DQ3',
    'P1': 'DDR_DQ23',
    'P2': 'DDR_DQ20',
    'P3': 'DDR_DQ7',
    'P4': 'DDR_DQ2',

    // Core & IO Power Rails (per Datasheet Table 3-2)
    'N12': 'VDD_CPU',
    'P12': 'VDD_CPU',
    'P13': 'VDD_CPU',
    'N8': 'VDD_VEPU',
    'N9': 'VDD_VEPU',
    'P10': 'VCC0V8_PMU', // PMUIO_VDD_0V8
    'P11': 'VCC0V8_PMU', // PLL_AVDD_0V8
    'R6': 'VCC0V8_PMU',  // USB_AVDD_0V8
    'R15': 'VCC0V8_PMU', // MIPI_CSI_RX1_AVDD_0V8
    'T15': 'VCC0V8_PMU', // MIPI_CSI_RX0_AVDD_0V8
    'P6': 'VCC_1V8',     // VCCIO1_VDD (eMMC 1.8V domain)
    'R10': 'VCC_1V8',    // PMUIO_VDD_1V8
    'R11': 'VCC_1V8',    // PLL_AVDD_1V8
    'R7': 'VCC_1V8',     // USB_AVDD_1V8
    'R16': 'VCC_1V8',    // MIPI_CSI_RX1_AVDD_1V8
    'T16': 'VCC_1V8',    // MIPI_CSI_RX0_AVDD_1V8
    'R8': 'VCC_3V3',     // PMUIO1_VDD
    'R9': 'VCC_3V3',     // PMUIO0_VDD
    'T7': 'VCC_3V3',     // USB_AVDD_3V3
    'T12': 'VCC_3V3',    // VCCIO7_VDD
    'T13': 'VCC_3V3',    // VCCIO2_VDD
    'P15': 'VCC_3V3'     // VCCIO4_VDD
  };

  const leftP = subPins.filter(p => p.relX < 0).sort((a, b) => b.relY - a.relY);
  const rightP = subPins.filter(p => p.relX > 0).sort((a, b) => b.relY - a.relY);

  const part4Ports = [];
  const part4Unused = [];

  leftP.forEach((p, idx) => {
    if (part4NetMap[p.number] === false) return;
    if (p.name === 'VSS' || p.name === 'AVSS' || p.name === 'TVSS') {
      part4Ports.push({
        comp: 'U1_PART4',
        pin: p.number,
        net: 'GND',
        portType: 'IN',
        direction: 'left',
        stubLength: 45 + (idx % 3) * 95
      });
      return;
    }
    const net = part4NetMap[p.number];
    if (net) {
      part4Ports.push({
        comp: 'U1_PART4',
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'left',
        stubLength: 45 + (idx % 3) * 95
      });
    } else {
      part4Unused.push({ comp: 'U1_PART4', pin: p.number });
    }
  });

  rightP.forEach((p, idx) => {
    if (part4NetMap[p.number] === false) return;
    if (p.name === 'VSS' || p.name === 'AVSS' || p.name === 'TVSS') {
      part4Ports.push({
        comp: 'U1_PART4',
        pin: p.number,
        net: 'GND',
        portType: 'IN',
        direction: 'right',
        stubLength: 45 + (idx % 3) * 95
      });
      return;
    }
    const net = part4NetMap[p.number];
    if (net) {
      part4Ports.push({
        comp: 'U1_PART4',
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'right',
        stubLength: 45 + (idx % 3) * 95
      });
    } else {
      part4Unused.push({ comp: 'U1_PART4', pin: p.number });
    }
  });

  // eMMC SDINBDG4-8G Pin Mapping (BGA153)
  const emmcPins = probedPinmaps.eMMC.pins;
  const emmcSignals = {
    'A3': 'EMMC_D0',
    'A4': 'EMMC_D1',
    'A5': 'EMMC_D2',
    'B2': 'EMMC_D3',
    'B3': 'EMMC_D4',
    'B4': 'EMMC_D5',
    'B5': 'EMMC_D6',
    'B6': 'EMMC_D7',
    'M5': 'EMMC_CMD',
    'M6': 'EMMC_CLK',
    'K5': 'EMMC_RSTn'
  };

  const emmcNetPorts = [];
  const emmcLeft = emmcPins.filter(p => p.relX < 0).sort((a, b) => b.relY - a.relY);
  const emmcRight = emmcPins.filter(p => p.relX > 0).sort((a, b) => b.relY - a.relY);

  emmcLeft.forEach((p, idx) => {
    if (p.number === 'H5' || p.number === 'C2') return; // Handled separately
    if (emmcSignals[p.number]) {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: emmcSignals[p.number], portType: 'BI', direction: 'left', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VCC') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'VCC_3V3', portType: 'IN', direction: 'left', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VCCQ') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'VCC_1V8', portType: 'IN', direction: 'left', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VSS' || p.name === 'VSSQ') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'GND', portType: 'IN', direction: 'left', stubLength: 45 + (idx % 3) * 95 });
    }
  });

  emmcRight.forEach((p, idx) => {
    if (p.number === 'H5' || p.number === 'C2') return;
    if (emmcSignals[p.number]) {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: emmcSignals[p.number], portType: 'BI', direction: 'right', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VCC') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'VCC_3V3', portType: 'IN', direction: 'right', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VCCQ') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'VCC_1V8', portType: 'IN', direction: 'right', stubLength: 45 + (idx % 3) * 95 });
    } else if (p.name === 'VSS' || p.name === 'VSSQ') {
      emmcNetPorts.push({ comp: 'U20', pin: p.number, net: 'GND', portType: 'IN', direction: 'right', stubLength: 45 + (idx % 3) * 95 });
    }
  });

  return {
    name: '05_RV1126_eMMC_Boot',
    pageName: '05_RV1126_eMMC_Boot',
    pageSize: 'A2',
    sheetNo: 6,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: RV1126 Subpart 4 (RV1126.4 - eMMC & DDR Part 4)
      // Corrected T4 (EMMC_CMD), T1 (EMMC_CLKO), R3 (EMMC_RSTn)
      // 10k pull-up on EMMC_CMD, 22Ω series damping on EMMC_CLK
      // Unused pins cleanly marked as noConnectPins
      // ==========================================
      {
        name: 'RV1126_PART4_EMMC_MODULE',
        origin: { x: 600, y: 950 },
        primaryComponents: [
          {
            id: 'U1_PART4',
            designator: 'U1',
            uuid: '507d300d2f77498ea585a150f68ac56b',
            keyword: 'RV1126',
            name: 'RV1126',
            subPartName: 'RV1126.4',
            offset: { x: 0, y: 0 },
            rotation: 0
          },
          // EMMC_CMD 10k pull-up to VCC_1V8 (placed above U1_PART4 in clear space)
          {
            id: 'R_CMD_PU',
            uuid: 'b948db94476e4027ac8953235755ec96',
            lcsc: 'C25804',
            name: '10kΩ',
            value: '10kΩ 1%',
            offset: { x: 0, y: 260 },
            rotation: 0
          }
        ],
        rails: [
          // Pin T1 (EMMC_CLKO): series damping resistor R_EMMC_CLK (22Ω) -> NetPort EMMC_CLK (jogs down 22mil into the 50mil empty NC gap R21..R17 below T1 so R_EMMC_CLK text never touches T4 wire!)
          {
            name: 'RV_EMMC_CLK_DAMP_RAIL',
            from: { comp: 'U1_PART4', pin: 'T1' },
            direction: 'right',
            jog: { dx: 55, dy: -22, preferVertical: false },
            series: [
              {
                component: { id: 'R_EMMC_CLK', uuid: 'dc350a4449fc446cb76492694e54aa4c', lcsc: 'C23345', value: '22Ω', rotation: 0 },
                wireLength: 30
              }
            ],
            port: { portType: 'OUT', net: 'EMMC_CLK', direction: 'right', stubLength: 25, rotation: 0 }
          },
          // EMMC_CMD 10k pull-up to VCC_1V8
          {
            name: 'EMMC_CMD_PU_SIG_RAIL',
            from: { comp: 'R_CMD_PU', pin: '1' },
            direction: 'left',
            length: 40,
            port: { portType: 'BI', net: 'EMMC_CMD', direction: 'left' }
          },
          {
            name: 'EMMC_CMD_PU_PWR_RAIL',
            from: { comp: 'R_CMD_PU', pin: '2' },
            direction: 'right',
            length: 40,
            flag: { type: 'Power', net: 'VCC_1V8', direction: 'right', rotation: 0 }
          }
        ],
        netPorts: part4Ports,
        noConnectPins: part4Unused
      },

      // ==========================================
      // MODULE 2: eMMC 8GB Flash (U20 SDINBDG4-8G)
      // C2 (VDDI) 1uF to GND (upgraded from 100nF per JEDEC)
      // H5 (RCLK/DS) pulled down to GND via 10k
      // ==========================================
      {
        name: 'EMMC_FLASH_MODULE',
        origin: { x: 1600, y: 950 },
        primaryComponents: [
          {
            id: 'U20',
            uuid: '725e09da641b4f0eba199918678f64be',
            name: 'SDINBDG4-8G',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { name: { dx: 0, dy: -60 } }
          }
        ],
        rails: [
          // Pin C2 (VDDI): 1uF capacitor to GND
          {
            name: 'EMMC_VDDI_CAP_RAIL',
            from: { comp: 'U20', pin: 'C2' },
            direction: 'left',
            jog: { dx: -70, dy: 60 },
            series: [
              {
                component: { id: 'C_VDDI', uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849', value: '1uF 50V', rotation: 0 },
                wireLength: 25
              }
            ],
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // Pin H5 (RCLK/DS): 10k pull-down to GND (jogs DOWN 55mil into open space below U20, extends right 35mil clear of 10kΩ text, then drops to GND)
          {
            name: 'EMMC_DS_PD_RAIL',
            from: { comp: 'U20', pin: 'H5' },
            direction: 'right',
            jog: { dx: 60, dy: -55 },
            series: [
              { component: { id: 'R_DS_PD', uuid: 'b948db94476e4027ac8953235755ec96', lcsc: 'C25804', value: '10kΩ 1%', rotation: 0 }, wireLength: 30 }
            ],
            length: 35,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ],
        netPorts: emmcNetPorts
      },

      // ==========================================
      // MODULE 3: MaskROM Boot Mode Button (KEY3)
      // Connected to EMMC_CLK through 47Ω series resistor
      // ==========================================
      {
        name: 'MASKROM_BOOT_STAGE',
        origin: { x: 1000, y: 360 },
        primaryComponents: [
          {
            id: 'KEY3',
            lcsc: 'C7587765',
            name: 'KEY_MASKROM',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { designator: { dx: 0, dy: 28 }, name: { dx: 0, dy: 35 } }
          }
        ],
        rails: [
          {
            name: 'KEY3_BOOT_RAIL',
            from: { comp: 'KEY3', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'R_MASK_SER', uuid: '30c556c386a243b7a67095bdcfdddb7e', lcsc: 'C23182', value: '47Ω', rotation: 0 }, wireLength: 25 }
            ],
            length: 40,
            port: { portType: 'OUT', net: 'EMMC_CLK', direction: 'left' }
          }
        ],
        groundPins: [
          { comp: 'KEY3', pin: '2', direction: 'down', stubLength: 25, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 4: eMMC Power Decoupling Capacitors
      // TP rotated 180 (pin 1 on right), zero body penetration!
      // Placed at origin x: 1360, y: 360 clear of U1.4 right-side ports & TitleBlock!
      // ==========================================
      {
        name: 'EMMC_POWER_FILTER_MODULE',
        origin: { x: 1360, y: 360 },
        primaryComponents: [
          { id: 'TP_EMMC_3V3', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_EMMC_VCC', offset: { x: 0, y: 80 }, rotation: 180 },
          { id: 'TP_EMMC_1V8', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_EMMC_VCCQ', offset: { x: 0, y: -80 }, rotation: 180 }
        ],
        rails: [
          // 3.3V filter caps
          {
            name: 'EMMC_3V3_RAIL',
            from: { comp: 'TP_EMMC_3V3', pin: '1' },
            direction: 'right',
            length: 230,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 85, component: { id: 'C_EMMC1', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 25, groundStub: 15 },
              { atDistance: 170, component: { id: 'C_EMMC2', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          },
          // 1.8V filter caps
          {
            name: 'EMMC_1V8_RAIL',
            from: { comp: 'TP_EMMC_1V8', pin: '1' },
            direction: 'right',
            length: 230,
            flag: { type: 'Power', net: 'VCC_1V8', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 85, component: { id: 'C_EMMC3', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 25, groundStub: 15 },
              { atDistance: 170, component: { id: 'C_EMMC4', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          }
        ]
      }
    ]
  };
}

async function main() {
  try {
    console.log('=== Compiling & Generating Page 05: RV1126 eMMC Boot ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage05Spec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 05 Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 05 Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page05.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch(e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page05-rv1126-emmc-boot.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
