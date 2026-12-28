import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const probedPinmaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'probed-pinmaps.json'), 'utf8'));

export function getPage03Spec() {
  const subPins = probedPinmaps.RV1126_5.pins;

  // Exact Rockchip RV1126 Datasheet Table 2-3 & Table 3-2 pin mapping
  const part5NetMap = {
    // 8 eMMC Data Lines (VCCIO1 domain)
    'W2': 'EMMC_D0',
    'W1': 'EMMC_D1',
    'V4': 'EMMC_D2',
    'V3': 'EMMC_D3',
    'V2': 'EMMC_D4',
    'V1': 'EMMC_D5',
    'U4': 'EMMC_D6',
    'U3': 'EMMC_D7',

    // Hardware Strapping: FLASH_VOL_SEL (PMUIO1 3.3V domain)
    // Pulled up to 3.3V to select 1.8V eMMC mode for VCCIO1
    'Y8': 'FLASH_VOL_SEL',

    // USB 2.0 OTG0
    'U6': 'USB_OTG_EXTR',
    'V5': 'OTG_VBUS1V8',
    'W3': 'USB_OTG0_DP',
    'W4': 'USB_OTG0_DM',

    // 24MHz System Oscillator & PMIC Controls
    'AA9': 'XIN_24M',
    'Y9': 'XOUT_24M',
    'W7': 'PMIC_RESET_N',
    'W10': 'PMIC_INT',
    'Y10': 'PMIC_SLEEP',
    'AA3': 'PMU_CLK32K',

    // PMIC I2C0 (AA7/Y7)
    'AA7': 'I2C0_SCL_PMIC',
    'Y7': 'I2C0_SDA_PMIC',

    // Extension I2C1 (W19/Y21 to Page 06 J2)
    'W19': 'I2C1_SDA',
    'Y21': 'I2C1_SCL'
  };

  const leftP = subPins.filter(p => p.relX < 0).sort((a, b) => b.relY - a.relY);
  const rightP = subPins.filter(p => p.relX > 0).sort((a, b) => b.relY - a.relY);

  const part5Ports = [];
  const part5Unused = [];

  leftP.forEach((p, idx) => {
    if (p.name === 'VSS' || p.name === 'AVSS') {
      part5Ports.push({
        comp: 'U1_PART5',
        pin: p.number,
        net: 'GND',
        portType: 'IN',
        direction: 'left',
        stubLength: 45 + (idx % 3) * 95
      });
      return;
    }
    const net = part5NetMap[p.number];
    if (net) {
      part5Ports.push({
        comp: 'U1_PART5',
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'left',
        stubLength: 45 + (idx % 3) * 95
      });
    } else {
      part5Unused.push({ comp: 'U1_PART5', pin: p.number });
    }
  });

  rightP.forEach((p, idx) => {
    if (p.name === 'VSS' || p.name === 'AVSS') {
      part5Ports.push({
        comp: 'U1_PART5',
        pin: p.number,
        net: 'GND',
        portType: 'IN',
        direction: 'right',
        stubLength: 45 + (idx % 3) * 95
      });
      return;
    }
    const net = part5NetMap[p.number];
    if (net) {
      part5Ports.push({
        comp: 'U1_PART5',
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'right',
        stubLength: 45 + (idx % 3) * 95
      });
    } else {
      part5Unused.push({ comp: 'U1_PART5', pin: p.number });
    }
  });

  return {
    name: '03_RV1126_SYS_PMU',
    pageName: '03_RV1126_SYS_PMU',
    pageSize: 'A2',
    sheetNo: 4,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: RV1126 Subpart 5 (RV1126.5 - SYS / PMU / USB / OSC / GPIO0)
      // Corrected eMMC D0..D7 & Hardware strapping Y8 (FLASH_VOL_SEL)
      // All unused pins cleanly marked as noConnectPins
      // ==========================================
      {
        name: 'RV1126_PART5_SYS_MODULE',
        origin: { x: 620, y: 920 },
        primaryComponents: [
          {
            id: 'U1_PART5',
            designator: 'U1',
            uuid: '507d300d2f77498ea585a150f68ac56b',
            keyword: 'RV1126',
            name: 'RV1126',
            subPartName: 'RV1126.5',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        netPorts: part5Ports,
        noConnectPins: part5Unused
      },

      // ==========================================
      // MODULE 2: FLASH_VOL_SEL 1.8V Mode Hardware Strap
      // Pulls Y8 (FLASH_VOL_SEL, PMUIO1 3.3V domain) high to VCC_3V3
      // ==========================================
      {
        name: 'FLASH_VOL_SEL_STRAP_MODULE',
        origin: { x: 1350, y: 1450 },
        primaryComponents: [
          { id: 'R_VOL_SEL', keyword: 'RT0603', name: '10kΩ', value: '10kΩ', offset: { x: 0, y: 0 }, rotation: 0 }
        ],
        rails: [
          {
            name: 'VOL_SEL_PORT_RAIL',
            from: { comp: 'R_VOL_SEL', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'FLASH_VOL_SEL', direction: 'left' }
          },
          {
            name: 'VOL_SEL_PWR_RAIL',
            from: { comp: 'R_VOL_SEL', pin: '2' },
            direction: 'right',
            length: 50,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          }
        ]
      },

      // ==========================================
      // MODULE 3: 24MHz Main System Crystal (Y1)
      // ==========================================
      {
        name: 'SYS_24M_OSC_STAGE',
        origin: { x: 1350, y: 1270 },
        primaryComponents: [
          {
            id: 'Y1',
            uuid: 'fc08b716dd8048958a7ab59397b621c6',
            keyword: '24MHz',
            name: '24MHz',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          // Pin 1: XIN_24M (bottom-left) jogs down and left, with 12pF loading cap C12 to GND
          {
            name: 'XIN_24M_RAIL',
            from: { comp: 'Y1', pin: '1' },
            direction: 'left',
            jog: { dx: -45, dy: -30 },
            length: 60,
            port: { portType: 'IN', net: 'XIN_24M', direction: 'left' },
            branches: [
              { atDistance: 25, component: { id: 'C12', keyword: 'CL10A', value: '12pF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          },
          // Pin 4: GND (top-left) jogs up and left to rotation: 0 GND flag
          {
            name: 'Y1_PIN4_GND_RAIL',
            from: { comp: 'Y1', pin: '4' },
            direction: 'left',
            jog: { dx: -45, dy: 30 },
            length: 30,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // Pin 3: XOUT_24M (top-right) jogs up and right, with 12pF loading cap C13 to GND & series 22Ω damping resistor R4
          {
            name: 'XOUT_24M_RAIL',
            from: { comp: 'Y1', pin: '3' },
            direction: 'right',
            jog: { dx: 45, dy: 30 },
            length: 60,
            series: [
              { component: { id: 'R4', uuid: 'dc350a4449fc446cb76492694e54aa4c', lcsc: 'C23345', name: '22Ω 1%', value: '22Ω', rotation: 0 }, wireLength: 30 }
            ],
            port: { portType: 'OUT', net: 'XOUT_24M', direction: 'right' },
            branches: [
              { atDistance: 25, component: { id: 'C13', keyword: 'CL10A', value: '12pF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          }
        ],
        groundPins: [
          { comp: 'Y1', pin: '2', direction: 'down', stubLength: 25, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 4: Recovery Key (KEY2) -> SARADC_IN0
      // 10k pull-up to VCC_1V8 (eliminates false recovery boot!)
      // Series 100Ω and 10nF filter cap to GND
      // ==========================================
      {
        name: 'RECOVERY_BUTTON_STAGE',
        origin: { x: 1350, y: 1090 },
        primaryComponents: [
          {
            id: 'KEY2',
            lcsc: 'C7587765',
            name: 'KEY_RECOVERY',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { designator: { dx: 0, dy: 28 }, name: { dx: 0, dy: 35 } }
          },
          {
            id: 'R_RECOV_PU',
            keyword: 'RT0603',
            name: '10kΩ',
            value: '10kΩ',
            offset: { x: 180, y: 40 },
            rotation: 0
          }
        ],
        rails: [
          // KEY2 Pin 1 through 100Ω protection resistor to NetPort SARADC_IN0, with 10nF cap
          {
            name: 'KEY2_RECOVERY_RAIL',
            from: { comp: 'KEY2', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'R_RECOV_SER', keyword: 'RT0603', value: '100Ω', rotation: 0 }, wireLength: 30 }
            ],
            length: 100,
            port: { portType: 'OUT', net: 'SARADC_IN0', direction: 'left' },
            branches: [
              { atDistance: 50, component: { id: 'C_RECOV', keyword: 'CL10A', value: '10nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          // 10k pull-up from SARADC_IN0 to VCC_1V8
          {
            name: 'RECOV_PU_SIG_RAIL',
            from: { comp: 'R_RECOV_PU', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'SARADC_IN0', direction: 'left' }
          },
          {
            name: 'RECOV_PU_PWR_RAIL',
            from: { comp: 'R_RECOV_PU', pin: '2' },
            direction: 'right',
            length: 55,
            flag: { type: 'Power', net: 'VCC_1V8', direction: 'right', rotation: 0 }
          }
        ],
        groundPins: [
          { comp: 'KEY2', pin: '2', direction: 'down', stubLength: 25, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 5: USB OTG Calibration
      // R_RBIAS: exactly 200Ω 1% per Datasheet Table 2-4
      // ==========================================
      {
        name: 'USB_OTG_CAL_STAGE',
        origin: { x: 1350, y: 940 },
        primaryComponents: [
          {
            id: 'R_RBIAS',
            keyword: 'RT0603',
            name: '200Ω 1%',
            value: '200Ω 1%',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          {
            name: 'R_RBIAS_PORT_RAIL',
            from: { comp: 'R_RBIAS', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'USB_OTG_EXTR', direction: 'left' }
          },
          {
            name: 'R_RBIAS_GND_RAIL',
            from: { comp: 'R_RBIAS', pin: '2' },
            direction: 'right',
            length: 35,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ]
      },

      // ==========================================
      // MODULE 5b: USB VBUS Detection Divider
      // OTG_VBUS1V8: 30k / 18k resistive divider from USB_VBUS (5V) -> 1.875V
      // Spaced 75mil between R_VBUS_BOT and C_VBUS_FLT to eliminate overlap
      // ==========================================
      {
        name: 'USB_VBUS_DIVIDER_STAGE',
        origin: { x: 1350, y: 815 },
        primaryComponents: [
          {
            id: 'R_VBUS_TOP',
            keyword: 'RT0603',
            name: '30kΩ 1%',
            value: '30kΩ 1%',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          {
            name: 'VBUS_DIV_IN_RAIL',
            from: { comp: 'R_VBUS_TOP', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'USB_VBUS', direction: 'left' }
          },
          {
            name: 'VBUS_DIV_OUT_RAIL',
            from: { comp: 'R_VBUS_TOP', pin: '2' },
            direction: 'right',
            branchesBefore: [
              { leadLength: 35, component: { id: 'R_VBUS_BOT', keyword: 'RT0603', value: '18kΩ 1%', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ],
            length: 160,
            port: { portType: 'OUT', net: 'OTG_VBUS1V8', direction: 'right' },
            branches: [
              { atDistance: 110, component: { id: 'C_VBUS_FLT', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 6: Core & IO Decoupling Capacitors
      // Split into 2 side-by-side columns (3 + 2) so all GND flags stay >= 285mil above sheet bottom & TitleBlock!
      // ==========================================
      {
        name: 'SYS_CORE_DECOUPLING_MODULE',
        origin: { x: 1280, y: 635 },
        primaryComponents: [
          { id: 'TP_LOGIC_LOCAL', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_LOGIC_PMU', offset: { x: 0, y: 0 }, rotation: 180 },
          { id: 'TP_CPU_LOCAL', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_CPU_PMU', offset: { x: 0, y: -135 }, rotation: 180 },
          { id: 'TP_NPU_LOCAL', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_NPU_PMU', offset: { x: 0, y: -270 }, rotation: 180 },
          { id: 'TP_VEPU_LOCAL', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_VEPU_PMU', offset: { x: 480, y: 0 }, rotation: 180 },
          { id: 'TP_VCC18_LOCAL', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC_1V8_PMU', offset: { x: 480, y: -135 }, rotation: 180 }
        ],
        rails: [
          {
            name: 'LOCAL_VDD_LOGIC_RAIL',
            from: { comp: 'TP_LOGIC_LOCAL', pin: '1' },
            direction: 'right',
            length: 245,
            flag: { type: 'Power', net: 'VDD_LOGIC', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 95, component: { id: 'C_LOG_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 180, component: { id: 'C_LOG_B', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          {
            name: 'LOCAL_VDD_CPU_RAIL',
            from: { comp: 'TP_CPU_LOCAL', pin: '1' },
            direction: 'right',
            length: 245,
            flag: { type: 'Power', net: 'VDD_CPU', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 95, component: { id: 'C_CPU_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 180, component: { id: 'C_CPU_B', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          {
            name: 'LOCAL_VDD_NPU_RAIL',
            from: { comp: 'TP_NPU_LOCAL', pin: '1' },
            direction: 'right',
            length: 245,
            flag: { type: 'Power', net: 'VDD_NPU', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 95, component: { id: 'C_NPU_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 180, component: { id: 'C_NPU_B', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          {
            name: 'LOCAL_VDD_VEPU_RAIL',
            from: { comp: 'TP_VEPU_LOCAL', pin: '1' },
            direction: 'right',
            length: 245,
            flag: { type: 'Power', net: 'VDD_VEPU', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 95, component: { id: 'C_VEPU_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 180, component: { id: 'C_VEPU_B', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          {
            name: 'LOCAL_VCC18_RAIL',
            from: { comp: 'TP_VCC18_LOCAL', pin: '1' },
            direction: 'right',
            length: 245,
            flag: { type: 'Power', net: 'VCC_1V8', direction: 'right', rotation: 0 },
            branches: [
              { atDistance: 95, component: { id: 'C_V18_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 180, component: { id: 'C_V18_B', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      }
    ]
  };
}

async function main() {
  try {
    console.log('=== Compiling & Generating Page 03: RV1126 SYS PMU ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage03Spec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 03 Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 03 Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page03.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch(e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page03-rv1126-sys-pmu.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
