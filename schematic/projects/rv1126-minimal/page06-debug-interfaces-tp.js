import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';

export function getPage06Spec() {
  return {
    name: '06_Debug_Interfaces_TP',
    pageName: '06_Debug_Interfaces_TP',
    pageSize: 'A2',
    sheetNo: 7,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: DEBUG UART2 INTERFACE (J1 - SH1.0-4P)
      // All GND flags strictly rotation: 0 (pointing down)
      // J1.6 jogs UP and RIGHT clear of body before dropping to GND
      // ==========================================
      {
        name: 'UART2_DEBUG_CONNECTOR',
        origin: { x: 650, y: 1100 },
        primaryComponents: [
          {
            id: 'J1',
            uuid: 'b0e0d121da324abb980f317c8b9d8e46',
            lcsc: 'C2906270',
            name: 'UART2_DEBUG',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          // Pin 1: GND (jog left 30 & up 60 -> down to rotation: 0 GND, riser clear of Pin 2 wire)
          {
            name: 'J1_PIN1_GND',
            from: { comp: 'J1', pin: '1' },
            direction: 'left',
            jog: { dx: -30, dy: 60 },
            length: 30,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // Pin 2: UART2_RX (straight left, zero crossover with Pin 1)
          {
            name: 'J1_PIN2_RX',
            from: { comp: 'J1', pin: '2' },
            direction: 'left',
            length: 60,
            port: { portType: 'IN', net: 'UART2_RX', direction: 'left' }
          },
          // Pin 3: UART2_TX
          {
            name: 'J1_PIN3_TX',
            from: { comp: 'J1', pin: '3' },
            direction: 'left',
            jog: { dx: -50, dy: -15 },
            length: 30,
            port: { portType: 'OUT', net: 'UART2_TX', direction: 'left' }
          },
          // Pin 4: VCC_3V3
          {
            name: 'J1_PIN4_VCC',
            from: { comp: 'J1', pin: '4' },
            direction: 'left',
            jog: { dx: -25, dy: -55 },
            length: 40,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'left', stubLength: 20, rotation: 0 }
          },
          // Pin 6: Shield pad at top (relX: 10, relY: 35) rises UP first, then jogs RIGHT clear of body before dropping to GND
          {
            name: 'J1_PIN6_SHIELD',
            from: { comp: 'J1', pin: '6' },
            direction: 'up',
            jog: { dx: 45, dy: 45, preferVertical: true },
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ],
        groundPins: [
          // Pin 5: Shield pad at bottom (relX: 10, relY: -35) drops straight down
          { comp: 'J1', pin: '5', direction: 'down', stubLength: 35, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 2: UART1 / I2C1 EXTENSION INTERFACE (J2 - SH1.0-4P)
      // I2C1 SCL/SDA Pull-Up Resistors (2.2kΩ) added to VCC_3V3
      // All GND flags strictly rotation: 0
      // J2.6 jogs UP and RIGHT clear of body before dropping to GND
      // ==========================================
      {
        name: 'UART1_I2C1_EXT_CONNECTOR',
        origin: { x: 1550, y: 1100 },
        primaryComponents: [
          {
            id: 'J2',
            uuid: 'b0e0d121da324abb980f317c8b9d8e46',
            lcsc: 'C2906270',
            name: 'I2C1_UART1_EXT',
            offset: { x: 0, y: 0 },
            rotation: 0
          },
          // I2C1 Pull-Up Resistors spaced away from J2.1 GND flag
          { id: 'R_I2C1_SDA', uuid: '98df714a70bd4b05a6b4009c95d1c8aa', lcsc: 'C4190', name: '2.2kΩ', value: '2.2kΩ 1%', offset: { x: -360, y: 70 }, rotation: 0 },
          { id: 'R_I2C1_SCL', uuid: '98df714a70bd4b05a6b4009c95d1c8aa', lcsc: 'C4190', name: '2.2kΩ', value: '2.2kΩ 1%', offset: { x: -360, y: -70 }, rotation: 0 }
        ],
        rails: [
          // Pin 1: GND (jog left 30 & up 60 -> down to rotation: 0 GND, riser clear of Pin 2 wire)
          {
            name: 'J2_PIN1_GND',
            from: { comp: 'J2', pin: '1' },
            direction: 'left',
            jog: { dx: -30, dy: 60 },
            length: 30,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // Pin 2: I2C1_SDA (straight left, zero crossover with Pin 1)
          {
            name: 'J2_PIN2_SDA',
            from: { comp: 'J2', pin: '2' },
            direction: 'left',
            length: 60,
            port: { portType: 'BI', net: 'I2C1_SDA', direction: 'left' }
          },
          // Pin 3: I2C1_SCL
          {
            name: 'J2_PIN3_SCL',
            from: { comp: 'J2', pin: '3' },
            direction: 'left',
            jog: { dx: -50, dy: -15 },
            length: 30,
            port: { portType: 'BI', net: 'I2C1_SCL', direction: 'left' }
          },
          // Pin 4: VCC_3V3
          {
            name: 'J2_PIN4_VCC',
            from: { comp: 'J2', pin: '4' },
            direction: 'left',
            jog: { dx: -25, dy: -55 },
            length: 40,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'left', stubLength: 20, rotation: 0 }
          },
          // Pin 6: Shield pad at top (relX: 10, relY: 35) rises UP first, then jogs RIGHT clear of body before dropping to GND
          {
            name: 'J2_PIN6_SHIELD',
            from: { comp: 'J2', pin: '6' },
            direction: 'up',
            jog: { dx: 45, dy: 45, preferVertical: true },
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // I2C1 SDA Pull-Up Rail
          {
            name: 'I2C1_SDA_PU_SIG_RAIL',
            from: { comp: 'R_I2C1_SDA', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'I2C1_SDA', direction: 'left' }
          },
          {
            name: 'I2C1_SDA_PU_PWR_RAIL',
            from: { comp: 'R_I2C1_SDA', pin: '2' },
            direction: 'right',
            length: 65,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // I2C1 SCL Pull-Up Rail
          {
            name: 'I2C1_SCL_PU_SIG_RAIL',
            from: { comp: 'R_I2C1_SCL', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'I2C1_SCL', direction: 'left' }
          },
          {
            name: 'I2C1_SCL_PU_PWR_RAIL',
            from: { comp: 'R_I2C1_SCL', pin: '2' },
            direction: 'right',
            length: 65,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          }
        ],
        groundPins: [
          // Pin 5: Shield pad at bottom (relX: 10, relY: -35) drops straight down
          { comp: 'J2', pin: '5', direction: 'down', stubLength: 35, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 3: CORE TEST POINT MATRIX (TP1..TP10 + TP_NPU + TP_VEPU)
      // Zero wire penetration: Col 1 rot 0 with left rail, Col 2 rot 180 with right rail
      // ==========================================
      {
        name: 'TEST_POINT_MATRIX_MODULE',
        origin: { x: 650, y: 550 },
        primaryComponents: [
          // Column 1: Power inputs & outputs (rot 0, pin 1 on left)
          { id: 'TP1', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_VIN', offset: { x: -180, y: 225 }, rotation: 0 },
          { id: 'TP2', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_5V', offset: { x: -180, y: 135 }, rotation: 0 },
          { id: 'TP3', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_3V3', offset: { x: -180, y: 45 }, rotation: 0 },
          { id: 'TP_NPU', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_NPU', offset: { x: -180, y: -45 }, rotation: 0 },
          { id: 'TP4', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_CPU', offset: { x: -180, y: -135 }, rotation: 0 },
          { id: 'TP5', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_LOG', offset: { x: -180, y: -225 }, rotation: 0 },

          // Column 2: Memory, IO, PMU & Reset (rot 180, pin 1 on right)
          { id: 'TP6', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_DDR', offset: { x: 180, y: 225 }, rotation: 180 },
          { id: 'TP7', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_1V8', offset: { x: 180, y: 135 }, rotation: 180 },
          { id: 'TP8', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_PMU', offset: { x: 180, y: 45 }, rotation: 180 },
          { id: 'TP_VEPU', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_VEPU', offset: { x: 180, y: -45 }, rotation: 180 },
          { id: 'TP9', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_NPOR', offset: { x: 180, y: -135 }, rotation: 180 },
          { id: 'TP10', uuid: 'a0e59b8855a7442383da6e1a35112e6f', keyword: 'TP', name: 'TP_GND', offset: { x: 180, y: -225 }, rotation: 180 }
        ],
        rails: [
          // Column 1 (direction left away from body)
          { name: 'TP1_RAIL', from: { comp: 'TP1', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VIN', direction: 'left', stubLength: 25, rotation: 0 } },
          { name: 'TP2_RAIL', from: { comp: 'TP2', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 25, rotation: 0 } },
          { name: 'TP3_RAIL', from: { comp: 'TP3', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VCC_3V3', direction: 'left', stubLength: 25, rotation: 0 } },
          { name: 'TP_NPU_RAIL', from: { comp: 'TP_NPU', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VDD_NPU', direction: 'left', stubLength: 25, rotation: 0 } },
          { name: 'TP4_RAIL', from: { comp: 'TP4', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VDD_CPU', direction: 'left', stubLength: 25, rotation: 0 } },
          { name: 'TP5_RAIL', from: { comp: 'TP5', pin: '1' }, direction: 'left', length: 45, flag: { type: 'Power', net: 'VDD_LOGIC', direction: 'left', stubLength: 25, rotation: 0 } },

          // Column 2 (direction right away from body)
          { name: 'TP6_RAIL', from: { comp: 'TP6', pin: '1' }, direction: 'right', length: 45, flag: { type: 'Power', net: 'VCC_DDR', direction: 'right', stubLength: 25, rotation: 0 } },
          { name: 'TP7_RAIL', from: { comp: 'TP7', pin: '1' }, direction: 'right', length: 45, flag: { type: 'Power', net: 'VCC_1V8', direction: 'right', stubLength: 25, rotation: 0 } },
          { name: 'TP8_RAIL', from: { comp: 'TP8', pin: '1' }, direction: 'right', length: 45, flag: { type: 'Power', net: 'VCC0V8_PMU', direction: 'right', stubLength: 25, rotation: 0 } },
          { name: 'TP_VEPU_RAIL', from: { comp: 'TP_VEPU', pin: '1' }, direction: 'right', length: 45, flag: { type: 'Power', net: 'VDD_VEPU', direction: 'right', stubLength: 25, rotation: 0 } },
          { name: 'TP9_RAIL', from: { comp: 'TP9', pin: '1' }, direction: 'right', length: 45, port: { portType: 'IN', net: 'PMIC_RESET_N', direction: 'right', stubLength: 25 } },
          { name: 'TP10_RAIL', from: { comp: 'TP10', pin: '1' }, direction: 'right', length: 45, flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 25, rotation: 0 } }
        ]
      },

      // ==========================================
      // MODULE 4: REAL M2 SMT GROUNDING HOLES (H1..H4)
      // Standard M2 hardware nut/hole: BSMTSOM240BTR (C34373665)
      // ==========================================
      {
        name: 'M2_GROUNDING_HOLES_MODULE',
        origin: { x: 1550, y: 550 },
        primaryComponents: [
          { id: 'H1', uuid: 'b55a60952c7e4b56b6181197fb2189d8', lcsc: 'C34373665', name: 'HOLE_M2_1', offset: { x: -120, y: 100 }, rotation: 0 },
          { id: 'H2', uuid: 'b55a60952c7e4b56b6181197fb2189d8', lcsc: 'C34373665', name: 'HOLE_M2_2', offset: { x: 120, y: 100 }, rotation: 0 },
          { id: 'H3', uuid: 'b55a60952c7e4b56b6181197fb2189d8', lcsc: 'C34373665', name: 'HOLE_M2_3', offset: { x: -120, y: -100 }, rotation: 0 },
          { id: 'H4', uuid: 'b55a60952c7e4b56b6181197fb2189d8', lcsc: 'C34373665', name: 'HOLE_M2_4', offset: { x: 120, y: -100 }, rotation: 0 }
        ],
        rails: [
          { name: 'H1_GND_RAIL', from: { comp: 'H1', pin: '1' }, direction: 'down', length: 25, flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 } },
          { name: 'H2_GND_RAIL', from: { comp: 'H2', pin: '1' }, direction: 'down', length: 25, flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 } },
          { name: 'H3_GND_RAIL', from: { comp: 'H3', pin: '1' }, direction: 'down', length: 25, flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 } },
          { name: 'H4_GND_RAIL', from: { comp: 'H4', pin: '1' }, direction: 'down', length: 25, flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 } }
        ]
      }
    ]
  };
}

async function main() {
  try {
    console.log('=== Compiling & Generating Page 06: Debug Interfaces & TP ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage06Spec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 06 Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 06 Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page06.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch(e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page06-debug-interfaces-tp.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
