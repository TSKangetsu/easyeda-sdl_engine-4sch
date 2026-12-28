import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const probedPinmaps = JSON.parse(fs.readFileSync(path.join(__dirname, 'probed-pinmaps.json'), 'utf8'));

export function getPage02aSpec() {
  // Only connect functional pins for RK809-2
  const connectedPins = [
    // I2C & Interrupt
    { pin: '1', net: 'I2C0_SCL_PMIC', type: 'IN' },
    { pin: '2', net: 'I2C0_SDA_PMIC', type: 'BI' },
    { pin: '7', net: 'PMIC_INT', type: 'OUT' },
    { pin: '49', net: 'PMIC_SLEEP', type: 'IN' },
    { pin: '60', net: 'PMIC_EXT_EN', type: 'OUT' },
    { pin: '67', net: 'PMIC_RESET_N', type: 'OUT' },
    { pin: '52', net: 'PWRON_KEY', type: 'IN' },
    { pin: '61', net: 'PMIC_VDC', type: 'IN' },

    // BUCK 1 (VDD_LOGIC 0.8V 2.5A)
    { pin: '11', net: 'VCC5V0_SYS', type: 'IN' }, // VCC1
    { pin: '12', net: 'PMIC_SW1', type: 'OUT' },
    { pin: '13', net: 'VDD_LOGIC', type: 'IN' }, // FB1

    // BUCK 2 (VDD_CPU 0.8V 2.5A)
    { pin: '10', net: 'VCC5V0_SYS', type: 'IN' }, // VCC2
    { pin: '8', net: 'VDD_CPU', type: 'IN' },    // FB2
    { pin: '9', net: 'PMIC_SW2', type: 'OUT' },

    // BUCK 3 (VCC_DDR 1.10V 1.5A)
    { pin: '24', net: 'VCC3V3_SYS', type: 'IN' }, // VCC3
    { pin: '25', net: 'PMIC_SW3', type: 'OUT' },
    { pin: '26', net: 'VCC_DDR', type: 'IN' },
    { pin: '27', net: 'PMIC_FB3', type: 'IN' },

    // BUCK 4 (VCC_3V3 3.3V 1.5A)
    { pin: '66', net: 'VCC5V0_SYS', type: 'IN' }, // VCC4
    { pin: '65', net: 'PMIC_SW4', type: 'OUT' },
    { pin: '64', net: 'VCC_3V3', type: 'IN' },   // FB4 (Feedback for BUCK4 3.3V)

    // BUCK 5 (VCC3V3_SYS 3.3V 2.5A Seq 1)
    { pin: '54', net: 'VCC5V0_SYS', type: 'IN' }, // VCC9
    { pin: '53', net: 'PMIC_SW5', type: 'OUT' },
    { pin: '59', net: 'VCC3V3_SYS', type: 'IN' }, // FB5 (Feedback for BUCK5 3.3V)
    { pin: '57', net: 'VCC5V0_SYS', type: 'IN' }, // VCC8

    // LDOs (Inputs from BUCK5 VCC3V3_SYS)
    { pin: '22', net: 'VCC3V3_SYS', type: 'IN' }, // VCC5 (LDO1/2/3 supply)
    { pin: '23', net: 'PMIC_LDO1', type: 'OUT' }, // VDD_VEPU 0.8V
    { pin: '21', net: 'PMIC_LDO2', type: 'OUT' }, // VCC1V8_DDR 1.8V
    { pin: '20', net: 'PMIC_LDO3', type: 'OUT' }, // VCC0V8_PMU 0.8V
    { pin: '30', net: 'VCC3V3_SYS', type: 'IN' }, // VCC6 (LDO4 supply)
    { pin: '28', net: 'PMIC_LDO4', type: 'OUT' }, // VCC_1V8 1.8V
    { pin: '4', net: 'VCC3V3_SYS', type: 'IN' },  // VCC7
    { pin: '5', net: 'PMIC_LDO8', type: 'OUT' },  // LDO8 3.3V
    { pin: '6', net: 'PMIC_LDO9', type: 'OUT' },  // LDO9 3.3V
    { pin: '33', net: 'VCC5V0_SYS', type: 'IN' }, // VCC_SPK_HP

    // Internal Decoupling & RTC
    { pin: '44', net: 'VCC_1P8A', type: 'OUT' },
    { pin: '45', net: 'VCC_RTC', type: 'OUT' },
    { pin: '46', net: 'PMIC_VREF', type: 'OUT' },
    { pin: '47', net: 'GND', type: 'IN' },
    { pin: '48', net: 'VCC_1P8D', type: 'OUT' },
    { pin: '50', net: 'RTC_XIN', type: 'IN' },
    { pin: '51', net: 'RTC_XOUT', type: 'OUT' },
    { pin: '68', net: 'PMU_CLK32K', type: 'OUT' },
    { pin: '38', net: 'VCC_CPVDD', type: 'IN' },

    // System Grounds
    { pin: '35', net: 'GND', type: 'IN' },
    { pin: '56', net: 'GND', type: 'IN' },
    { pin: '62', net: 'GND', type: 'IN' },
    { pin: '63', net: 'GND', type: 'IN' }
  ];

  const rkPins = probedPinmaps.RK809.pins;
  const rkPinMap = {};
  for (const pin of rkPins) {
    rkPinMap[pin.number] = pin;
  }

  // Symbol for RK809-2 (7dfb591503db45599d2ee50e1fb2f6af) has pins on all 4 sides:
  // - Left pins: rotation 180 (pins 1..17, relX = -105)
  // - Right pins: rotation 0 (pins 35..51, relX = 105)
  // - Top pins: rotation 90 (pins 52..68, relY = 155)
  // - Bottom pins: rotation 270 (pins 18..34, relY = -155)
  const leftPins = connectedPins.filter(p => rkPinMap[p.pin]?.rotation === 180);
  leftPins.sort((a, b) => rkPinMap[b.pin].relY - rkPinMap[a.pin].relY);

  const rightPins = connectedPins.filter(p => rkPinMap[p.pin]?.rotation === 0);
  rightPins.sort((a, b) => rkPinMap[b.pin].relY - rkPinMap[a.pin].relY);

  const topPins = connectedPins.filter(p => rkPinMap[p.pin]?.rotation === 90);
  topPins.sort((a, b) => rkPinMap[a.pin].relX - rkPinMap[b.pin].relX);

  const bottomPins = connectedPins.filter(p => rkPinMap[p.pin]?.rotation === 270);
  bottomPins.sort((a, b) => rkPinMap[a.pin].relX - rkPinMap[b.pin].relX);

  const rkNetPorts = [];
  const rkFanoutRails = [];
  const sideStubs = [45, 145, 245];

  leftPins.forEach((lp, idx) => {
    rkNetPorts.push({
      comp: 'U14',
      pin: lp.pin,
      net: lp.net,
      portType: lp.type,
      direction: 'left',
      stubLength: sideStubs[idx % sideStubs.length]
    });
  });

  rightPins.forEach((rp, idx) => {
    rkNetPorts.push({
      comp: 'U14',
      pin: rp.pin,
      net: rp.net,
      portType: rp.type,
      direction: 'right',
      stubLength: sideStubs[idx % sideStubs.length]
    });
  });

  // Non-crossing L-shaped horizontal fan-out for dense 10mil top/bottom QFN68 pins (24mil vertical pitch >= 20mil Rule 3)
  const topLeftPins = topPins.filter(tp => rkPinMap[tp.pin].relX < 0).sort((a, b) => rkPinMap[a.pin].relX - rkPinMap[b.pin].relX);
  topLeftPins.forEach((tp, idx) => {
    const relX = rkPinMap[tp.pin].relX;
    rkFanoutRails.push({
      name: `U14_TOP_L_${tp.pin}_RAIL`,
      from: { comp: 'U14', pin: tp.pin },
      direction: 'left',
      jog: { dx: -140 - relX, dy: 38 + idx * 24, preferVertical: true },
      length: 0,
      port: { portType: tp.type, net: tp.net, direction: 'left' }
    });
  });

  const topRightPins = topPins.filter(tp => rkPinMap[tp.pin].relX >= 0).sort((a, b) => rkPinMap[b.pin].relX - rkPinMap[a.pin].relX);
  topRightPins.forEach((tp, idx) => {
    const relX = rkPinMap[tp.pin].relX;
    rkFanoutRails.push({
      name: `U14_TOP_R_${tp.pin}_RAIL`,
      from: { comp: 'U14', pin: tp.pin },
      direction: 'right',
      jog: { dx: 140 - relX, dy: 38 + idx * 24, preferVertical: true },
      length: 0,
      port: { portType: tp.type, net: tp.net, direction: 'right' }
    });
  });

  const botLeftPins = bottomPins.filter(bp => rkPinMap[bp.pin].relX < 0).sort((a, b) => rkPinMap[a.pin].relX - rkPinMap[b.pin].relX);
  botLeftPins.forEach((bp, idx) => {
    const relX = rkPinMap[bp.pin].relX;
    rkFanoutRails.push({
      name: `U14_BOT_L_${bp.pin}_RAIL`,
      from: { comp: 'U14', pin: bp.pin },
      direction: 'left',
      jog: { dx: -140 - relX, dy: -(32 + idx * 24), preferVertical: true },
      length: 0,
      port: { portType: bp.type, net: bp.net, direction: 'left' }
    });
  });

  const botRightPins = bottomPins.filter(bp => rkPinMap[bp.pin].relX >= 0).sort((a, b) => rkPinMap[b.pin].relX - rkPinMap[a.pin].relX);
  botRightPins.forEach((bp, idx) => {
    const relX = rkPinMap[bp.pin].relX;
    rkFanoutRails.push({
      name: `U14_BOT_R_${bp.pin}_RAIL`,
      from: { comp: 'U14', pin: bp.pin },
      direction: 'right',
      jog: { dx: 140 - relX, dy: -(32 + idx * 24), preferVertical: true },
      length: 0,
      port: { portType: bp.type, net: bp.net, direction: 'right' }
    });
  });

  // Explicit unpopulated/unused pins on RK809-2 (pins 5, 6, 50, 51, 68 are connected)
  const rkUnusedPins = [
    '3', '14', '15', '16', '17', '18', '19',
    '29', '31', '32', '34', '36', '37', '39', '40', '41',
    '42', '43', '55', '58'
  ].map(p => ({ comp: 'U14', pin: p }));

  return {
    name: '02A_PMIC_Core_Control',
    pageName: '02A_PMIC_Core_Control',
    pageSize: 'A2',
    sheetNo: 2,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 1: PMIC Core QFN68 (U14 RK809-2)
      // Genuine RK809-2 UUID: 7dfb591503db45599d2ee50e1fb2f6af (C2940552)
      // ==========================================
      {
        name: 'PMIC_CORE_MODULE',
        origin: { x: 680, y: 880 },
        primaryComponents: [
          {
            id: 'U14',
            uuid: '7dfb591503db45599d2ee50e1fb2f6af',
            lcsc: 'C2940552',
            name: 'RK809-2',
            value: 'RK809-2',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { designator: { dx: 75, dy: -145 }, name: { dx: 75, dy: 155 } }
          }
        ],
        rails: [
          // Pin 69 EPAD Ground Rail: jogs UP and LEFT away from body (horizontal first), drops down to rotation: 0 GND flag
          {
            name: 'U14_EPAD_GND_RAIL',
            from: { comp: 'U14', pin: '69' },
            direction: 'left',
            jog: { dx: -45, dy: 35, preferVertical: false },
            length: 10,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 15, rotation: 0 }
          },
          ...rkFanoutRails
        ],
        netPorts: rkNetPorts,
        noConnectPins: rkUnusedPins
      },

      // ==========================================
      // MODULE 2: RK809-2 32.768kHz RTC Crystal (X1)
      // NX3215SA-32.768KHZ (C5136773) + 12pF loading caps C_RTC1, C_RTC2
      // ==========================================
      {
        name: 'RTC_CRYSTAL_STAGE',
        origin: { x: 310, y: 1460 },
        primaryComponents: [
          {
            id: 'X1',
            uuid: '4a505159ee5e4cff85cac37388dbac65',
            lcsc: 'C5136773',
            name: '32.768kHz',
            value: '32.768kHz',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { designator: { dx: 0, dy: 14 }, name: { dx: 0, dy: -16 } }
          }
        ],
        rails: [
          // Pin 1: RTC_XIN with 12pF loading cap to GND
          {
            name: 'RTC_XIN_RAIL',
            from: { comp: 'X1', pin: '1' },
            direction: 'left',
            length: 70,
            port: { portType: 'IN', net: 'RTC_XIN', direction: 'left' },
            branches: [
              { atDistance: 40, component: { id: 'C_RTC1', keyword: 'CL10A', value: '12pF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          // Pin 2: RTC_XOUT with 12pF loading cap to GND
          {
            name: 'RTC_XOUT_RAIL',
            from: { comp: 'X1', pin: '2' },
            direction: 'right',
            length: 70,
            port: { portType: 'OUT', net: 'RTC_XOUT', direction: 'right' },
            branches: [
              { atDistance: 40, component: { id: 'C_RTC2', keyword: 'CL10A', value: '12pF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 3: PMIC Power Input Decoupling Capacitors (VCC1..VCC9)
      // Required per RK809 Datasheet Fig. 1-2 (80mil branch spacing, minX >= 215, clear of TitleBlock!)
      // ==========================================
      {
        name: 'PMIC_INPUT_DECOUPLING_MODULE',
        origin: { x: 760, y: 290 },
        primaryComponents: [
          { id: 'TP_PMIC_IN_V5', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_VCC5_IN', offset: { x: -160, y: 0 }, rotation: 0 },
          { id: 'TP_PMIC_IN_V33', uuid: 'a0e59b8855a7442383da6e1a35112e6f', name: 'TP_V33_IN', offset: { x: 160, y: 0 }, rotation: 180 }
        ],
        rails: [
          // VCC5V0_SYS Input Decoupling Rail for VCC1, VCC2, VCC4, VCC9 (2x 10uF + 2x 100nF)
          {
            name: 'PMIC_VCC5_IN_RAIL',
            from: { comp: 'TP_PMIC_IN_V5', pin: '1' },
            direction: 'left',
            length: 340,
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 25, rotation: 0 },
            branches: [
              { atDistance: 55, component: { id: 'C_IN_V5A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF (0805)', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 135, component: { id: 'C_IN_V5B', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 215, component: { id: 'C_IN_V5C', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF (0805)', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 295, component: { id: 'C_IN_V5D', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          },
          // VCC3V3_SYS Input Decoupling Rail for VCC3, VCC5, VCC6, VCC7 (2x 10uF + 2x 100nF)
          {
            name: 'PMIC_V33_IN_RAIL',
            from: { comp: 'TP_PMIC_IN_V33', pin: '1' },
            direction: 'right',
            length: 340,
            flag: { type: 'Power', net: 'VCC3V3_SYS', direction: 'right', stubLength: 25, rotation: 0 },
            branches: [
              { atDistance: 55, component: { id: 'C_IN_V33A', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF (0805)', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 135, component: { id: 'C_IN_V33B', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 215, component: { id: 'C_IN_V33C', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF (0805)', rotation: 90 }, branchLength: 20, groundStub: 15 },
              { atDistance: 295, component: { id: 'C_IN_V33D', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF', rotation: 90 }, branchLength: 20, groundStub: 15 }
            ]
          }
        ]
      },

      // ==========================================
      // MODULE 4: PMIC Pull-ups, Power Key & VDC Auto Power-On Control
      // Spacious 3-row layout on upper-right half (300mil X-pitch, 150mil Y-pitch)
      // ==========================================
      {
        name: 'PMIC_CONTROL_BIAS_MODULE',
        origin: { x: 1510, y: 1360 },
        primaryComponents: [
          // Row 1 (y=0): Push button KEY1, I2C0 pull-ups, PMU_CLK32K pull-up
          { id: 'KEY1', lcsc: 'C7587765', name: 'KEY_PWRON', offset: { x: -250, y: 0 }, rotation: 0, labelOffsets: { designator: { dx: 0, dy: 28 }, name: { dx: 0, dy: 35 } } },
          { id: 'R_I2C0_SCL', keyword: 'RT0603', name: '2.2kΩ', value: '2.2kΩ 1%', offset: { x: 50, y: 0 }, rotation: 0 },
          { id: 'R_I2C0_SDA', keyword: 'RT0603', name: '2.2kΩ', value: '2.2kΩ 1%', offset: { x: 350, y: 0 }, rotation: 0 },
          { id: 'R_CLK32K', keyword: 'RT0603', name: '10kΩ', value: '10kΩ 1%', offset: { x: 650, y: 0 }, rotation: 0 },

          // Row 2 (y=-150): PMIC_RESET_N pull-up to VCC_3V3, PMIC_INT pull-up
          { id: 'R_PMIC_RST', keyword: 'RT0603', name: '10kΩ', value: '10kΩ 1%', offset: { x: -100, y: -150 }, rotation: 0 },
          { id: 'R_PMIC_INT', keyword: 'RT0603', name: '10kΩ', value: '10kΩ 1%', offset: { x: 200, y: -150 }, rotation: 0 },

          // Row 3 (y=-300): VDC Auto power-on divider
          { id: 'R_VDC_TOP', keyword: 'RT0603', name: '100kΩ', value: '100kΩ 1%', offset: { x: 50, y: -300 }, rotation: 0 }
        ],
        rails: [
          // KEY1: Pin 1 to NetPort PWRON_KEY, with 100nF debounce cap
          {
            name: 'PWRON_KEY_RAIL',
            from: { comp: 'KEY1', pin: '1' },
            direction: 'left',
            length: 65,
            port: { portType: 'IN', net: 'PWRON_KEY', direction: 'left' },
            branches: [
              { atDistance: 35, component: { id: 'C_PWRON', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          },
          // I2C0 SCL pull-up to VCC_3V3
          {
            name: 'I2C0_SCL_PU_RAIL',
            from: { comp: 'R_I2C0_SCL', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'I2C0_SCL_PMIC', direction: 'left' }
          },
          {
            name: 'I2C0_SCL_PWR_RAIL',
            from: { comp: 'R_I2C0_SCL', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // I2C0 SDA pull-up to VCC_3V3
          {
            name: 'I2C0_SDA_PU_RAIL',
            from: { comp: 'R_I2C0_SDA', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'BI', net: 'I2C0_SDA_PMIC', direction: 'left' }
          },
          {
            name: 'I2C0_SDA_PWR_RAIL',
            from: { comp: 'R_I2C0_SDA', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // PMU_CLK32K pull-up to VCC_3V3
          {
            name: 'CLK32K_PU_RAIL',
            from: { comp: 'R_CLK32K', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'OUT', net: 'PMU_CLK32K', direction: 'left' }
          },
          {
            name: 'CLK32K_PWR_RAIL',
            from: { comp: 'R_CLK32K', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // PMIC_RESET_N pull-up to VCC_3V3 with 100nF debounce
          {
            name: 'PMIC_RST_PU_RAIL',
            from: { comp: 'R_PMIC_RST', pin: '1' },
            direction: 'left',
            length: 110,
            port: { portType: 'OUT', net: 'PMIC_RESET_N', direction: 'left' },
            branches: [
              { atDistance: 75, component: { id: 'C_RST_PMIC', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ]
          },
          {
            name: 'PMIC_RST_PWR_RAIL',
            from: { comp: 'R_PMIC_RST', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // PMIC_INT pull-up to VCC_3V3
          {
            name: 'PMIC_INT_PU_RAIL',
            from: { comp: 'R_PMIC_INT', pin: '1' },
            direction: 'left',
            length: 30,
            port: { portType: 'OUT', net: 'PMIC_INT', direction: 'left' }
          },
          {
            name: 'PMIC_INT_PWR_RAIL',
            from: { comp: 'R_PMIC_INT', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', rotation: 0 }
          },
          // VDC Auto Power-On Divider per RK809 Datasheet Rev 2.7 (100k / 22k -> ~0.90V + 100nF cap)
          {
            name: 'PMIC_VDC_DIVIDER_RAIL',
            from: { comp: 'R_VDC_TOP', pin: '1' },
            direction: 'left',
            length: 110,
            branchesBefore: [
              { leadLength: 100, component: { id: 'R_VDC_BOT', keyword: 'RT0603', value: '22kΩ 1%', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ],
            branches: [
              { atDistance: 70, component: { id: 'C_VDC', keyword: 'CL10A', value: '100nF', rotation: 90 }, branchLength: 25, groundStub: 15 }
            ],
            port: { portType: 'IN', net: 'PMIC_VDC', direction: 'left', stubLength: 15 }
          },
          {
            name: 'PMIC_VDC_PWR_RAIL',
            from: { comp: 'R_VDC_TOP', pin: '2' },
            direction: 'right',
            length: 60,
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'right', rotation: 0 }
          }
        ],
        groundPins: [
          { comp: 'KEY1', pin: '2', direction: 'down', stubLength: 25, rotation: 0 }
        ]
      },

      // ==========================================
      // MODULE 5: PMIC Internal Regulators & RTC Decoupling
      // VREF (1uF), VCC_RTC (1uF), VCC_1P8A (1uF), VCC_1P8D (1uF), CPVDD (1uF)
      // Placed at origin x=1480, y=660 in open space well above TitleBlock!
      // ==========================================
      {
        name: 'PMIC_INTERNAL_DECOUPLING_MODULE',
        origin: { x: 1480, y: 660 },
        primaryComponents: [
          { id: 'C_VREF_PMIC', keyword: 'CL10A', name: '1uF', value: '1uF', offset: { x: 0, y: 0 }, rotation: 90 },
          { id: 'C_RTC_PMIC', keyword: 'CL10A', name: '1uF', value: '1uF', offset: { x: 130, y: 0 }, rotation: 90 },
          { id: 'C_1P8A_PMIC', keyword: 'CL10A', name: '1uF', value: '1uF', offset: { x: 260, y: 0 }, rotation: 90 },
          { id: 'C_1P8D_PMIC', keyword: 'CL10A', name: '1uF', value: '1uF', offset: { x: 390, y: 0 }, rotation: 90 },
          { id: 'C_CPVDD_PMIC', keyword: 'CL10A', name: '1uF', value: '1uF', offset: { x: 520, y: 0 }, rotation: 90 }
        ],
        rails: [
          { name: 'VREF_DECOUPLE_RAIL', from: { comp: 'C_VREF_PMIC', pin: '1' }, direction: 'up', length: 25, port: { portType: 'OUT', net: 'PMIC_VREF', direction: 'up' } },
          { name: 'RTC_DECOUPLE_RAIL', from: { comp: 'C_RTC_PMIC', pin: '1' }, direction: 'up', length: 25, port: { portType: 'OUT', net: 'VCC_RTC', direction: 'up' } },
          { name: '1P8A_DECOUPLE_RAIL', from: { comp: 'C_1P8A_PMIC', pin: '1' }, direction: 'up', length: 25, port: { portType: 'OUT', net: 'VCC_1P8A', direction: 'up' } },
          { name: '1P8D_DECOUPLE_RAIL', from: { comp: 'C_1P8D_PMIC', pin: '1' }, direction: 'up', length: 25, port: { portType: 'OUT', net: 'VCC_1P8D', direction: 'up' } },
          { name: 'CPVDD_DECOUPLE_RAIL', from: { comp: 'C_CPVDD_PMIC', pin: '1' }, direction: 'up', length: 25, port: { portType: 'IN', net: 'VCC_CPVDD', direction: 'up' } }
        ],
        groundPins: [
          { comp: 'C_VREF_PMIC', pin: '2', direction: 'down', stubLength: 20, rotation: 0 },
          { comp: 'C_RTC_PMIC', pin: '2', direction: 'down', stubLength: 20, rotation: 0 },
          { comp: 'C_1P8A_PMIC', pin: '2', direction: 'down', stubLength: 20, rotation: 0 },
          { comp: 'C_1P8D_PMIC', pin: '2', direction: 'down', stubLength: 20, rotation: 0 },
          { comp: 'C_CPVDD_PMIC', pin: '2', direction: 'down', stubLength: 20, rotation: 0 }
        ]
      }
    ]
  };
}

// Keep alias getPage02Spec -> getPage02aSpec for caller compatibility
export const getPage02Spec = getPage02aSpec;

async function main() {
  try {
    console.log('=== Compiling & Generating Page 02A: PMIC RK809-2 Core & Control ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage02aSpec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 02A Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 02A Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page02a.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch (e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page02-pmic-rk809.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
