import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const probedPinmaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'probed-pinmaps.json'), 'utf8'));

export function getPage04Spec() {
  const lp = probedPinmaps.LPDDR4.pins;

  // LPDDR4 Signal Mapping
  const lpSignalMap = {
    // Channel A CA per TRM Table 1-2
    'CA0_A': 'DDR_A6',
    'CA1_A': 'DDR_A12',
    'CA2_A': 'DDR_A11',
    'CA3_A': 'DDR_A13',
    'CA4_A': 'DDR_A2',
    'CA5_A': 'DDR_A9',
    // Channel B CA per TRM Table 1-2
    'CA0_B': 'DDR_A15',
    'CA1_B': 'DDR_CKE',
    'CA2_B': 'DDR_CS0N',
    'CA3_B': 'DDR_ACTN',
    'CA4_B': 'DDR_ODT0',
    'CA5_B': 'DDR_A3',
    // Clocks per TRM Table 1-2
    'CK_t_A': 'DDR_A4',
    'CK_c_A': 'DDR_A10',
    'CK_t_B': 'DDR_CLKP',
    'CK_c_B': 'DDR_CLKN',
    // Clock Enable & Chip Select per TRM Table 1-2
    'CKE0_A': 'DDR_A8',
    'NC/CKE1_A': 'DDR_A0',
    'CKE0_B': 'DDR_A1',
    'NC/CKE1_B': 'DDR_BA1',
    'CS0_A': 'DDR_BA0',
    'NC/CS1_A': 'DDR_BG0',
    'CS0_B': 'DDR_A16',
    'NC/CS1_B': 'DDR_A14',
    // Control per TRM Table 1-2
    'ODT_CA_A': 'DDR_A7',
    'ODT_CA_B': 'DDR_A5',
    'RESET_n': 'DDR_RESETn',
    // Data Mask
    'DMI0_A': 'DDR_DM0', 'DMI1_A': 'DDR_DM1', 'DMI0_B': 'DDR_DM2', 'DMI1_B': 'DDR_DM3',
    // Channel A DQ (DQ0..15) — Intra-Byte Pin-Swap (90° South U19 optimal: 0 intra-Byte crossings, DM/DQS untouched!)
    'DQ0_A': 'DDR_DQ7', 'DQ1_A': 'DDR_DQ2', 'DQ2_A': 'DDR_DQ3', 'DQ3_A': 'DDR_DQ6',
    'DQ4_A': 'DDR_DQ1', 'DQ5_A': 'DDR_DQ4', 'DQ6_A': 'DDR_DQ0', 'DQ7_A': 'DDR_DQ5',
    'DQ8_A': 'DDR_DQ9', 'DQ9_A': 'DDR_DQ8', 'DQ10_A': 'DDR_DQ14', 'DQ11_A': 'DDR_DQ15',
    'DQ12_A': 'DDR_DQ13', 'DQ13_A': 'DDR_DQ12', 'DQ14_A': 'DDR_DQ10', 'DQ15_A': 'DDR_DQ11',
    // Channel B DQ (DQ16..31) — Intra-Byte Pin-Swap (90° South U19 optimal: 0 intra-Byte crossings, DM/DQS untouched!)
    'DQ0_B': 'DDR_DQ21', 'DQ1_B': 'DDR_DQ22', 'DQ2_B': 'DDR_DQ20', 'DQ3_B': 'DDR_DQ23',
    'DQ4_B': 'DDR_DQ16', 'DQ5_B': 'DDR_DQ17', 'DQ6_B': 'DDR_DQ18', 'DQ7_B': 'DDR_DQ19',
    'DQ8_B': 'DDR_DQ25', 'DQ9_B': 'DDR_DQ24', 'DQ10_B': 'DDR_DQ31', 'DQ11_B': 'DDR_DQ30',
    'DQ12_B': 'DDR_DQ29', 'DQ13_B': 'DDR_DQ26', 'DQ14_B': 'DDR_DQ28', 'DQ15_B': 'DDR_DQ27',
    // Differential Strobes
    'DQS0_t_A': 'DDR_DQS0P', 'DQS0_c_A': 'DDR_DQS0N',
    'DQS1_t_A': 'DDR_DQS1P', 'DQS1_c_A': 'DDR_DQS1N',
    'DQS0_t_B': 'DDR_DQS2P', 'DQS0_c_B': 'DDR_DQS2N',
    'DQS1_t_B': 'DDR_DQS3P', 'DQS1_c_B': 'DDR_DQS3N',
    // ZQ Calibration
    'NC/ZQ1': 'LPDDR4_ZQ1',
    'ZQ0': 'LPDDR4_ZQ0'
  };

  // Build LPDDR4 compact staggered NetPorts for signal pins on left side
  const excludedU19Pins = new Set();
  const lpNetPorts = [];
  const lpSignalPins = lp.filter(p => p.relX < 0 && lpSignalMap[p.name] && !excludedU19Pins.has(p.number));
  lpSignalPins.sort((a, b) => b.relY - a.relY);

  const lpStubs = [40, 115, 190];
  lpSignalPins.forEach((p, idx) => {
    lpNetPorts.push({
      comp: 'U19',
      pin: p.number,
      net: lpSignalMap[p.name],
      portType: 'BI',
      direction: 'left',
      stubLength: lpStubs[idx % lpStubs.length]
    });
  });

  // Power & Ground Pin Lists for LPDDR4
  const vssPins = ['AB10','AB8','AB5','AB3','Y12','Y8','Y5','Y1','W11','W9','W4','W2','V12','V8','V5','V1','T12','T10','T8','T5','T3','T1','P12','P10','P3','P1','N11','N9','N4','N2','K11','K9','K4','K2','J12','J10','J3','J1','G12','G10','G8','G5','G3','G1','E12','E8','E5','E1','D11','D9','D4','D2','C12','C8','C5','C1','A10','A3'];
  const vddqPins = ['AA10','AA8','AA5','AA3','W12','W8','W5','W1','U10','U3','F10','F3','D12','D8','D5','D1','B10','B8','B5','B3'];
  const vdd2Right = ['AB9','AB4','U8','U5','R12'];
  const vdd1Left = ['F1','F12','G4','G9','T4','T9','U1','U12'];
  const vdd2Left = ['A4','A9','F5','F8','H1','H5','H8','H12','K1','K3','K10','K12','N1','N3','N10','N12','R1','R5','R8'];

  // Helper to generate staggered NetPorts for an RV1126 subpart
  function buildRvNetPorts(compId, partKey, pinOverrides = {}, leftStubs = [40, 120, 200], rightStubs = [40, 115, 190]) {
    const subPins = probedPinmaps[partKey].pins;
    // Only process pins relevant to DDR, power, ground, or explicitly overridden
    const relevantPins = subPins.filter(p => {
      if (pinOverrides[p.number] === false) return false; // Handled separately (e.g. series resistor)
      if (pinOverrides[p.number] !== undefined) return true;
      if (p.name.startsWith('DDR_') || p.name.includes('DQ') || p.name.includes('DM') || p.name.includes('DQS')) return true;
      if (p.name.includes('VDD') || p.name.includes('AVDD') || p.name.includes('VCC') || p.name === 'VSS' || p.name === 'AVSS') return true;
      return false;
    });

    const leftP = relevantPins.filter(p => p.relX < 0).sort((a, b) => b.relY - a.relY);
    const rightP = relevantPins.filter(p => p.relX > 0).sort((a, b) => b.relY - a.relY);
    const ports = [];

    const mapNetName = (p) => {
      if (pinOverrides[p.number] !== undefined) return pinOverrides[p.number];
      let net = p.name;
      if (net === 'VSS' || net === 'AVSS' || net === 'DDR_AVSS') return 'GND';
      if (net === 'DDR_VDD') return 'VCC_DDR';
      if (net === 'LOGIC_VDD') return 'VDD_LOGIC';
      if (net === 'ARM_VDD') return 'VDD_CPU';
      if (net === 'NPU_VDD') return 'VDD_NPU';
      if (net === 'VEPU_VDD') return 'VDD_VEPU';
      if (['PMUIO_VDD_0V8', 'PLL_AVDD_0V8', 'USB_AVDD_0V8', 'MIPI_CSI_RX0_AVDD_0V8', 'MIPI_CSI_RX1_AVDD_0V8', 'MIPI_DSI_TX0_AVDD_0V8'].includes(net)) {
        return 'VCC0V8_PMU';
      }
      if (['PMUIO_VDD_1V8', 'VCCIO_VDD_1V8', 'PLL_AVDD_1V8', 'ADC_AVDD_1V8', 'USB_AVDD_1V8', 'MIPI_CSI_RX0_AVDD_1V8', 'MIPI_CSI_RX1_AVDD_1V8', 'MIPI_DSI_TX0_AVDD_1V8', 'VCCIO1_VDD'].includes(net)) {
        return 'VCC_1V8';
      }
      if (['PMUIO0_VDD', 'PMUIO1_VDD', 'USB_AVDD_3V3', 'VCCIO2_VDD', 'VCCIO3_VDD', 'VCCIO4_VDD', 'VCCIO5_VDD', 'VCCIO6_VDD', 'VCCIO7_VDD'].includes(net)) {
        return 'VCC_3V3';
      }
      return net;
    };

    leftP.forEach((p, idx) => {
      const net = mapNetName(p);
      ports.push({
        comp: compId,
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'left',
        stubLength: leftStubs[idx % leftStubs.length]
      });
    });

    rightP.forEach((p, idx) => {
      const net = mapNetName(p);
      ports.push({
        comp: compId,
        pin: p.number,
        net,
        portType: 'BI',
        direction: 'right',
        stubLength: rightStubs[idx % rightStubs.length]
      });
    });

    return ports;
  }

  // RV1126.1 ports
  const part1Ports = buildRvNetPorts('U1_PART1', 'RV1126_1', {
    'D11': false, // DDR_BG1 (ODT1_A in DDR4, unpopulated in LPDDR4 single-rank)
    'D10': false, // DDR_ODT1 (ODT1_B in DDR4, unpopulated in LPDDR4 single-rank)
    'D8': false   // DDR_CS1N (CS1_B in DDR4, unpopulated in LPDDR4 single-rank)
  }, [40, 120, 200], [40, 115, 190]);

  // RV1126.2 ports: Pin E5 (RZQ) -> NetPort DDR_RZQ
  const part2Ports = buildRvNetPorts('U1_PART2', 'RV1126_2', {
    'E5': 'DDR_RZQ',
    'E17': 'SARADC_IN0', // Recovery Key
    'G18': 'UART2_TX',   // Debug UART
    'H16': 'UART2_RX',   // Debug UART
    'F6': 'GND'          // DDR_AVSS -> GND per Datasheet Table 2-2
  }, [40, 120, 200], [40, 115, 190]);

  // RV1126.3 ports: Pin M6 (VREF) -> NetPort DDR_VREF
  const part3Ports = buildRvNetPorts('U1_PART3', 'RV1126_3', {
    'M6': 'DDR_VREF'
  }, [40, 115, 190], [40, 115, 190]);

  return {
    name: '04_RV1126_DDR_LPDDR4',
    pageName: '04_RV1126_DDR_LPDDR4',
    pageSize: 'A2',
    sheetNo: 5,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: RV1126 Subpart 1 (RV1126.1 - DDR Address/Control & Byte 1/3 DQ)
      // ==========================================
      {
        name: 'RV1126_PART1_DDR_MODULE',
        origin: { x: 550, y: 1180 },
        primaryComponents: [
          {
            id: 'U1_PART1',
            designator: 'U1',
            uuid: '507d300d2f77498ea585a150f68ac56b',
            keyword: 'RV1126',
            name: 'RV1126',
            subPartName: 'RV1126.1',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        netPorts: part1Ports,
        noConnectPins: [
          { comp: 'U1_PART1', pin: 'D11' },
          { comp: 'U1_PART1', pin: 'D10' },
          { comp: 'U1_PART1', pin: 'D8' }
        ]
      },

      // ==========================================
      // MODULE 2: RV1126 Subpart 2 (RV1126.2 - DDR Byte 1 DQ, DQS, RZQ & ADC/UART)
      // ==========================================
      {
        name: 'RV1126_PART2_DDR_MODULE',
        origin: { x: 550, y: 540 },
        primaryComponents: [
          {
            id: 'U1_PART2',
            designator: 'U1',
            uuid: '507d300d2f77498ea585a150f68ac56b',
            keyword: 'RV1126',
            name: 'RV1126',
            subPartName: 'RV1126.2',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        netPorts: part2Ports
      },

      // ==========================================
      // MODULE 3: RV1126 Subpart 3 (RV1126.3 - DDR Byte 0/2 DQ, DQS, VREF)
      // ==========================================
      {
        name: 'RV1126_PART3_DDR_MODULE',
        origin: { x: 1320, y: 1180 },
        primaryComponents: [
          {
            id: 'U1_PART3',
            designator: 'U1',
            uuid: '507d300d2f77498ea585a150f68ac56b',
            keyword: 'RV1126',
            name: 'RV1126',
            subPartName: 'RV1126.3',
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        netPorts: part3Ports
      },

      // ==========================================
      // MODULE 4: LPDDR4 200-Ball SDRAM (U19)
      // ==========================================
      {
        name: 'LPDDR4_SDRAM_200BALL_MODULE',
        origin: { x: 2070, y: 990 },
        primaryComponents: [
          {
            id: 'U19',
            uuid: '54068f8ca84d4703807f12b801bcaaa7',
            name: 'MT53E512M32D1ZW-046 WT:B',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { name: { dx: 0, dy: -60 } }
          }
        ],
        pinGroups: [
          // Left Side VDD2 Bus (19 pins at bottom relY -315..-495) - closer to chip at busOffset: -45, drops to y=335 & steps left (-35) so vertical bus never pierces Power flag!
          { comp: 'U19', pins: vdd2Left, busOffset: -45, net: 'VCC_DDR', flag: { type: 'Power', net: 'VCC_DDR', y: 335, stubDx: -35, rotation: 0 } },
          // Left Side VDD1 Bus (8 pins at top relY -235..-305) - further from chip at busOffset: -85, stops at y=415 & steps left (-35) with zero crossing!
          { comp: 'U19', pins: vdd1Left, busOffset: -85, net: 'VCC1V8_DDR', flag: { type: 'Power', net: 'VCC1V8_DDR', y: 415, stubDx: -35, rotation: 0 } },
          // Right Side VSS Ground Bus (58 pins at top relY -245..325) - extends cleanly DOWN to canvas y=335 with upright rotation: 0
          { comp: 'U19', pins: vssPins, busOffset: 45, net: 'GND', flag: { type: 'Ground', net: 'GND', y: 335, rotation: 0 } },
          // Right Side VCC_DDR Bus (combining all 20 VDDQ pins [-255..-445] and 5 VDD2 pins [-455..-495]) - stops at y=410 & steps right (+35) clear of VSS bus!
          { comp: 'U19', pins: [...vddqPins, ...vdd2Right], busOffset: 65, net: 'VCC_DDR', flag: { type: 'Power', net: 'VCC_DDR', y: 410, stubDx: 35, rotation: 0 } }
        ],
        netPorts: lpNetPorts,
        noConnectPins: [
          { comp: 'U19', pin: 'N8' },
          { comp: 'U19', pin: 'N5' },
          { comp: 'U19', pin: 'K8' },
          { comp: 'U19', pin: 'K5' },
          { comp: 'U19', pin: 'G11' },
          { comp: 'U19', pin: 'AB12' },
          { comp: 'U19', pin: 'AB11' },
          { comp: 'U19', pin: 'AB2' },
          { comp: 'U19', pin: 'AB1' },
          { comp: 'U19', pin: 'AA12' },
          { comp: 'U19', pin: 'AA1' },
          { comp: 'U19', pin: 'B12' },
          { comp: 'U19', pin: 'B1' },
          { comp: 'U19', pin: 'A12' },
          { comp: 'U19', pin: 'A11' },
          { comp: 'U19', pin: 'A2' },
          { comp: 'U19', pin: 'A1' }
        ]
      },

      // ==========================================
      // MODULE 5: VCC_DDR / VCC1V8_DDR Bypass Capacitors & DDR Tuning / Calibration
      // ==========================================
      {
        name: 'DDR_BYPASS_CAP_MODULE',
        origin: { x: 1320, y: 560 },
        primaryComponents: [
          { id: 'TP_DDR_PWR', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC_DDR_LOCAL', offset: { x: 0, y: 280 }, rotation: 0 },
          { id: 'TP_DDR_1V8', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC1V8_DDR_LOCAL', offset: { x: 0, y: 110 }, rotation: 0 },
          { id: 'R_RZQ', uuid: '70ad7c7d259c46308522db94f14f808c', lcsc: 'C22787', name: '120Ω 1%', value: '120Ω 1%', offset: { x: 0, y: -40 }, rotation: 0 },
          { id: 'R_ZQ0', uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613', name: '240Ω 1%', value: '240Ω 1%', offset: { x: 0, y: -110 }, rotation: 0 },
          { id: 'R_ZQ1', uuid: 'c1a2fa96d0c34731be5bfd6900656dbf', lcsc: 'C114613', name: '240Ω 1%', value: '240Ω 1%', offset: { x: 0, y: -180 }, rotation: 0 },
          { id: 'C_VREF', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', name: '100nF', value: '100nF', offset: { x: 0, y: -250 }, rotation: 0 }
        ],
        rails: [
          {
            name: 'VCC_DDR_CAP_RAIL',
            from: { comp: 'TP_DDR_PWR', pin: '1' },
            direction: 'left',
            length: 260,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'left', rotation: 0 },
            branches: [
              { atDistance: 80, component: { id: 'C_DDR_A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 }, branchLength: 50, groundStub: 25 },
              { atDistance: 155, component: { id: 'C_DDR_B', uuid: '20834de4f1bf4006afb9f8cb4ab594eb', lcsc: 'C15849', value: '1uF 50V', rotation: 90 }, branchLength: 50, groundStub: 25 },
              { atDistance: 230, component: { id: 'C_DDR_C', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 }, branchLength: 50, groundStub: 25 }
            ]
          },
          // Local VCC1V8_DDR bypass for U19.VDD1
          {
            name: 'VCC1V8_DDR_CAP_RAIL',
            from: { comp: 'TP_DDR_1V8', pin: '1' },
            direction: 'left',
            length: 210,
            flag: { type: 'Power', net: 'VCC1V8_DDR', direction: 'left', rotation: 0 },
            branches: [
              { atDistance: 85, component: { id: 'C_DDR18_A', uuid: '8a03e12dd24e42b397a88da04eff0476', lcsc: 'C307467', value: '4.7uF 16V', rotation: 0 }, branchLength: 50, groundStub: 25 },
              { atDistance: 175, component: { id: 'C_DDR18_B', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 }, branchLength: 50, groundStub: 25 }
            ]
          },
          // R_RZQ: Pin 1 left to NetPort DDR_RZQ, Pin 2 right to Power Flag VCC_DDR
          {
            name: 'R_RZQ_PORT_RAIL',
            from: { comp: 'R_RZQ', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'DDR_RZQ', direction: 'left' }
          },
          {
            name: 'R_RZQ_PWR_RAIL',
            from: { comp: 'R_RZQ', pin: '2' },
            direction: 'right',
            length: 30,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'right', rotation: 0 }
          },
          // R_ZQ0: Pin 1 left to NetPort LPDDR4_ZQ0, Pin 2 right to Power Flag VCC_DDR
          {
            name: 'R_ZQ0_PORT_RAIL',
            from: { comp: 'R_ZQ0', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'LPDDR4_ZQ0', direction: 'left' }
          },
          {
            name: 'R_ZQ0_PWR_RAIL',
            from: { comp: 'R_ZQ0', pin: '2' },
            direction: 'right',
            length: 30,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'right', rotation: 0 }
          },
          // R_ZQ1: Pin 1 left to NetPort LPDDR4_ZQ1, Pin 2 right to Power Flag VCC_DDR
          {
            name: 'R_ZQ1_PORT_RAIL',
            from: { comp: 'R_ZQ1', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'LPDDR4_ZQ1', direction: 'left' }
          },
          {
            name: 'R_ZQ1_PWR_RAIL',
            from: { comp: 'R_ZQ1', pin: '2' },
            direction: 'right',
            length: 30,
            flag: { type: 'Power', net: 'VCC_DDR', direction: 'right', rotation: 0 }
          },
          // C_VREF: Pin 1 left to NetPort DDR_VREF, Pin 2 right to Ground Flag GND
          {
            name: 'C_VREF_PORT_RAIL',
            from: { comp: 'C_VREF', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'DDR_VREF', direction: 'left' }
          },
          {
            name: 'C_VREF_GND_RAIL',
            from: { comp: 'C_VREF', pin: '2' },
            direction: 'down',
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
    console.log('=== Compiling & Generating Page 04: RV1126 DDR LPDDR4 ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage04Spec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs, {}, 600000);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 04 Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 04 Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page04.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch(e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page04-rv1126-ddr-lpddr4.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

