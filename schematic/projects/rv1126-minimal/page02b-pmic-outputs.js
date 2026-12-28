import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';

export function getPage02bSpec() {
  return {
    name: '02B_PMIC_Power_Outputs',
    pageName: '02B_PMIC_Power_Outputs',
    pageSize: 'A2',
    sheetNo: 3,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: BUCK 1: VDD_LOGIC (0.80V 2.5A)
      // Output capacitors: CL21A226KLFNNNE (22uF 10V 0805, LCSC C22467952)
      // ==========================================
      {
        name: 'BUCK1_VDD_LOGIC_MODULE',
        origin: { x: 400, y: 1380 },
        primaryComponents: [
          { id: 'R_ISO3', keyword: 'RT0603', name: '0Ω', value: '0Ω (0603)', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_LOGIC', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_LOGIC', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } }
        ],
        rails: [
          {
            name: 'BUCK1_SW_RAIL',
            from: { comp: 'R_ISO3', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'L4', lcsc: 'C375941', value: '470nH', rotation: 0 }, wireLength: 35 }
            ],
            port: { portType: 'IN', net: 'PMIC_SW1', direction: 'left', stubLength: 30 }
          },
          {
            name: 'BUCK1_OUT_RAIL',
            from: { comp: 'R_ISO3', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VDD_LOGIC', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_LOG1', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 115, component: { id: 'C_LOG2', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 2: BUCK 2: VDD_CPU (0.80V 2.5A)
      // ==========================================
      {
        name: 'BUCK2_VDD_CPU_MODULE',
        origin: { x: 400, y: 1160 },
        primaryComponents: [
          { id: 'R_ISO4', keyword: 'RT0603', name: '0Ω', value: '0Ω (0603)', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_CPU', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_CPU', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } }
        ],
        rails: [
          {
            name: 'BUCK2_SW_RAIL',
            from: { comp: 'R_ISO4', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'L5', lcsc: 'C375941', value: '470nH', rotation: 0 }, wireLength: 35 }
            ],
            port: { portType: 'IN', net: 'PMIC_SW2', direction: 'left', stubLength: 30 }
          },
          {
            name: 'BUCK2_OUT_RAIL',
            from: { comp: 'R_ISO4', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VDD_CPU', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_CPU1', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 115, component: { id: 'C_CPU2', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 3: BUCK 3: VCC_DDR (1.10V 1.5A for LPDDR4)
      // External Feedback Divider: R_FB3_T (30k 1%), R_FB3_B (80.6k 1%)
      // VOUT = 0.80V * (1 + 30 / 80.6) = 1.098V ~= 1.10V!
      // ==========================================
      {
        name: 'BUCK3_VCC_DDR_MODULE',
        origin: { x: 400, y: 940 },
        primaryComponents: [
          { id: 'R_ISO5', keyword: 'RT0603', name: '0Ω', value: '0Ω (0603)', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_DDR', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC_DDR', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } },
          { id: 'R_FB3_T', keyword: 'RT0603', name: '30kΩ 1%', value: '30kΩ 1%', offset: { x: 820, y: 0 }, rotation: 0 }
        ],
        rails: [
          {
            name: 'BUCK3_SW_RAIL',
            from: { comp: 'R_ISO5', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'L6', lcsc: 'C375941', value: '470nH', rotation: 0 }, wireLength: 35 }
            ],
            port: { portType: 'IN', net: 'PMIC_SW3', direction: 'left', stubLength: 30 }
          },
          {
            name: 'BUCK3_OUT_RAIL',
            from: { comp: 'R_ISO5', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_DDR1', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 115, component: { id: 'C_DDR2', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          {
            name: 'BUCK3_FB_DIVIDER_RAIL',
            from: { comp: 'R_FB3_T', pin: '1' },
            direction: 'left',
            length: 50,
            branchesBefore: [
              { leadLength: 50, component: { id: 'R_FB3_B', keyword: 'RT0603', value: '80.6kΩ 1%', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ],
            port: { portType: 'OUT', net: 'PMIC_FB3', direction: 'left' }
          },
          {
            name: 'BUCK3_FB_PWR_RAIL',
            from: { comp: 'R_FB3_T', pin: '2' },
            direction: 'right',
            length: 35,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'right', rotation: 0 }
          }
        ]
      },

      // ==========================================
      // MODULE 4: BUCK 4: VCC_3V3 (3.3V 1.5A for IO & Peripherals)
      // ==========================================
      {
        name: 'BUCK4_VCC_3V3_MODULE',
        origin: { x: 400, y: 720 },
        primaryComponents: [
          { id: 'R_ISO6', keyword: 'RT0603', name: '0Ω', value: '0Ω (0603)', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_3V3_BUCK', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC_3V3_BUCK', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } }
        ],
        rails: [
          {
            name: 'BUCK4_SW_RAIL',
            from: { comp: 'R_ISO6', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'L7', lcsc: 'C375941', value: '470nH', rotation: 0 }, wireLength: 35 }
            ],
            port: { portType: 'IN', net: 'PMIC_SW4', direction: 'left', stubLength: 30 }
          },
          {
            name: 'BUCK4_OUT_RAIL',
            from: { comp: 'R_ISO6', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_3V3_1', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 115, component: { id: 'C_3V3_2', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 5: BUCK 5: VCC3V3_SYS (3.3V 2.5A Seq 1)
      // Powers LDO inputs VCC5, VCC6, VCC7 to minimize thermal dissipation!
      // ==========================================
      {
        name: 'BUCK5_VCC3V3_SYS_MODULE',
        origin: { x: 400, y: 500 },
        primaryComponents: [
          { id: 'R_ISO7', keyword: 'RT0603', name: '0Ω', value: '0Ω (0603)', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_5V_BUCK', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC3V3_SYS', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } }
        ],
        rails: [
          {
            name: 'BUCK5_SW_RAIL',
            from: { comp: 'R_ISO7', pin: '1' },
            direction: 'left',
            series: [
              { component: { id: 'L8', lcsc: 'C375941', value: '470nH', rotation: 0 }, wireLength: 35 }
            ],
            port: { portType: 'IN', net: 'PMIC_SW5', direction: 'left', stubLength: 30 }
          },
          {
            name: 'BUCK5_OUT_RAIL',
            from: { comp: 'R_ISO7', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC3V3_SYS', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_5V1', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 115, component: { id: 'C_5V2', uuid: '132b5906daed4e4db59f57193e1a3847', lcsc: 'C22467952', value: '22uF 10V', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 6: LDO REGULATORS (LDO1..4 + LDO8/9)
      // Spacious single vertical column on right half (200mil pitch, minY >= 380 clear above TitleBlock!)
      // Note: C_LDO1..4 (8a03e12dd24e42b397a88da04eff0476, 4.7uF) symbol is natively vertical at rotation: 0
      // ==========================================
      {
        name: 'LDO_REGULATOR_ARRAY_MODULE',
        origin: { x: 1420, y: 1380 },
        primaryComponents: [
          { id: 'R_ISO8', keyword: 'RT0603', name: '0Ω', value: '0Ω', offset: { x: 260, y: 0 }, rotation: 0 },
          { id: 'TP_LDO1', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VDD_VEPU', offset: { x: 475, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } },

          { id: 'R_ISO9', keyword: 'RT0603', name: '0Ω', value: '0Ω', offset: { x: 260, y: -200 }, rotation: 0 },
          { id: 'TP_LDO2', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC1V8_DDR', offset: { x: 475, y: -200 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } },

          { id: 'R_ISO10', keyword: 'RT0603', name: '0Ω', value: '0Ω', offset: { x: 260, y: -400 }, rotation: 0 },
          { id: 'TP_LDO3', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC0V8_PMU', offset: { x: 475, y: -400 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } },

          { id: 'R_ISO11', keyword: 'RT0603', name: '0Ω', value: '0Ω', offset: { x: 260, y: -600 }, rotation: 0 },
          { id: 'TP_LDO4', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC_1V8', offset: { x: 475, y: -600 }, rotation: 0, labelOffsets: { designator: { dx: 28, dy: -20 }, name: { dx: 28, dy: -32 } } },

          { id: 'C_LDO8', uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849', name: '1uF 50V', value: '1uF 50V', offset: { x: 260, y: -800 }, rotation: 0 },
          { id: 'C_LDO9', uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849', name: '1uF 50V', value: '1uF 50V', offset: { x: 260, y: -960 }, rotation: 0 }
        ],
        rails: [
          // LDO 1 -> VDD_VEPU
          {
            name: 'LDO1_IN_RAIL',
            from: { comp: 'R_ISO8', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO1', direction: 'left' }
          },
          {
            name: 'LDO1_OUT_RAIL',
            from: { comp: 'R_ISO8', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VDD_VEPU', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_LDO1', keyword: 'CL10A', value: '4.7uF', rotation: 0 }, branchLength: 40, groundStub: 20 }
            ]
          },

          // LDO 2 -> VCC1V8_DDR
          {
            name: 'LDO2_IN_RAIL',
            from: { comp: 'R_ISO9', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO2', direction: 'left' }
          },
          {
            name: 'LDO2_OUT_RAIL',
            from: { comp: 'R_ISO9', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC1V8_DDR', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_LDO2', keyword: 'CL10A', value: '4.7uF', rotation: 0 }, branchLength: 40, groundStub: 20 }
            ]
          },

          // LDO 3 -> VCC0V8_PMU
          {
            name: 'LDO3_IN_RAIL',
            from: { comp: 'R_ISO10', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO3', direction: 'left' }
          },
          {
            name: 'LDO3_OUT_RAIL',
            from: { comp: 'R_ISO10', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC0V8_PMU', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_LDO3', keyword: 'CL10A', value: '4.7uF', rotation: 0 }, branchLength: 40, groundStub: 20 }
            ]
          },

          // LDO 4 -> VCC_1V8
          {
            name: 'LDO4_IN_RAIL',
            from: { comp: 'R_ISO11', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO4', direction: 'left' }
          },
          {
            name: 'LDO4_OUT_RAIL',
            from: { comp: 'R_ISO11', pin: '2' },
            direction: 'right',
            length: 175,
            flag: { type: 'Power', net: 'VCC_1V8', direction: 'up', stubLength: 20, rotation: 0 },
            branches: [
              { atDistance: 35, component: { id: 'C_LDO4', keyword: 'CL10A', value: '4.7uF', rotation: 0 }, branchLength: 40, groundStub: 20 }
            ]
          },

          // LDO 8 -> PMIC_LDO8 (3.3V) local stability cap to GND
          {
            name: 'LDO8_IN_RAIL',
            from: { comp: 'C_LDO8', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO8', direction: 'left' }
          },
          {
            name: 'LDO8_GND_RAIL',
            from: { comp: 'C_LDO8', pin: '2' },
            direction: 'right',
            length: 25,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },

          // LDO 9 -> PMIC_LDO9 (3.3V) local stability cap to GND
          {
            name: 'LDO9_IN_RAIL',
            from: { comp: 'C_LDO9', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'IN', net: 'PMIC_LDO9', direction: 'left' }
          },
          {
            name: 'LDO9_GND_RAIL',
            from: { comp: 'C_LDO9', pin: '2' },
            direction: 'right',
            length: 25,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ]
      }
    ]
  };
}

async function main() {
  try {
    console.log('=== Compiling & Generating Page 02B: PMIC Power Outputs ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage02bSpec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 02B Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 02B Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page02b.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch (e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page02b-pmic-outputs.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
