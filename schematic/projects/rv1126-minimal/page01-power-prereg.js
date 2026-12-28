import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';
import fs from 'fs';
import path from 'path';

export function getPage01Spec() {
  return {
    name: '01_Power_PreReg',
    pageName: '01_Power_PreReg',
    pageSize: 'A2',
    sheetNo: 1,
    strictCapacity: true,
    renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
    renderWidth: 2400,
    modules: [
      // ==========================================
      // MODULE 0: 12~24V DC Power Input, TVS & PPTC Fuse (K1, K2, F1, D_TVS)
      // K1/K2 rotated 180 so Pin 1 is at right (+20, 0), zero wire penetration!
      // F1 upgraded to 1812L200/36GR (36V 2A PPTC, LCSC C49196649)
      // ==========================================
      {
        name: 'DC_INPUT_STAGE',
        origin: { x: 180, y: 1220 },
        primaryComponents: [
          {
            id: 'K1',
            uuid: 'ef0e3a4b3bc942b1af34075e46c8eda8',
            name: 'VIN_12V_24V',
            offset: { x: 0, y: 180 },
            rotation: 180
          },
          {
            id: 'K2',
            uuid: 'ef0e3a4b3bc942b1af34075e46c8eda8',
            name: 'GND_PAD',
            offset: { x: 0, y: -80 },
            rotation: 180
          }
        ],
        rails: [
          // K1 (VIN Pad Pin 1, relX=+20) -> F1 (36V 2A PPTC) -> Power Flag VIN, with TVS diode to GND
          {
            name: 'K1_VIN_RAIL',
            from: { comp: 'K1', pin: '1' },
            direction: 'right',
            length: 40,
            series: [
              {
                component: { id: 'F1', uuid: '04d08575fddf41978ca48cb8ec4b1b69', lcsc: 'C49196649', value: '2A 36V PPTC', rotation: 0 },
                wireLength: 35
              }
            ],
            branches: [
              {
                atDistance: 25,
                component: { id: 'D_TVS', uuid: '8f095451dff1414cbf257e80ab2b479d', value: 'SMBJ24A', rotation: 90 },
                branchLength: 35,
                groundStub: 20
              }
            ],
            flag: { type: 'Power', net: 'VIN', direction: 'right', stubLength: 30, rotation: 0 }
          },
          // K2 (GND Pad Pin 1): goes right 60mil clear of body and text before dropping to GND
          {
            name: 'K2_GND_RAIL',
            from: { comp: 'K2', pin: '1' },
            direction: 'right',
            length: 60,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ],
        noConnectPins: [
          { comp: 'K1', pin: '2' },
          { comp: 'K1', pin: '3' },
          { comp: 'K2', pin: '2' },
          { comp: 'K2', pin: '3' }
        ]
      },

      // ==========================================
      // MODULE 1: MP9943 12~24V to 5V DCDC (U11)
      // C1 upgraded to 1206 10uF 50V (C13585), C2 upgraded to 100nF 50V (C1591)
      // Clean staggered left rails eliminate all wire-through-ground collisions
      // ==========================================
      {
        name: 'MP9943_5V_DCDC',
        origin: { x: 680, y: 1220 },
        primaryComponents: [
          {
            id: 'U11',
            keyword: 'MP9943GQ-Z',
            name: 'MP9943GQ-Z',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { name: { dx: 0, dy: -35 } }
          }
        ],
        rails: [
          // Pin 7 (IN): Input filter caps from VIN (1206 10uF 50V C13585 + 100nF 50V C1591)
          {
            name: 'U11_VIN_RAIL',
            from: { comp: 'U11', pin: '7' },
            direction: 'right',
            jog: { dx: 70, dy: 50 },
            length: 150,
            flag: { type: 'Power', net: 'VIN', rotation: 0 },
            branches: [
              {
                atDistance: 45,
                component: { id: 'C1', lcsc: 'C13585', value: '10uF 50V', rotation: 90 },
                branchLength: 30,
                groundStub: 20
              },
              {
                atDistance: 115,
                component: { id: 'C2', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 },
                branchLength: 30,
                groundStub: 20
              }
            ]
          },
          // Pin 6 (SW): L1 (10uH) -> R_ISO1 (0Ω) -> VCC5V0_SYS (output caps 0805 22uF spaced 85mil)
          {
            name: 'U11_SW_RAIL',
            from: { comp: 'U11', pin: '6' },
            direction: 'right',
            jog: { dx: 100, dy: -95 },
            length: 195,
            series: [
              {
                component: { id: 'L1', lcsc: 'C525695', value: '10uH', rotation: 0 },
                wireLength: 35,
                tapBefore: { port: { portType: 'BI', net: 'SW_BST_MP', direction: 'down', stubLength: 25 } }
              },
              {
                component: { id: 'R_ISO1', keyword: 'RT0603', value: '0Ω (0603)', rotation: 0 },
                wireLength: 35
              }
            ],
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'right', stubLength: 25, rotation: 0 },
            branches: [
              {
                atDistance: 45,
                component: { id: 'C5', uuid: '132b5906daed4e4db59f57193e1a3847', value: '22uF 10V', rotation: 90 },
                branchLength: 35,
                groundStub: 25
              },
              {
                atDistance: 130,
                component: { id: 'C6', uuid: '132b5906daed4e4db59f57193e1a3847', value: '22uF 10V', rotation: 90 },
                branchLength: 35,
                groundStub: 25
              }
            ]
          },
          // Pin 1 (FB): FB divider R3 (105k) to VCC5V0_SYS & R5 (20k) to GND
          // Jogs UP to y=1130 at x=550. R5 drops to GND at x=515
          // R3 continues left to x=465 with flag VCC5V0_SYS at x=445, 140mil clear of SMBJ24A!
          {
            name: 'U11_FB_RAIL',
            from: { comp: 'U11', pin: '1' },
            direction: 'left',
            jog: { dx: -70, dy: 115, preferVertical: false },
            branches: [
              {
                atDistance: 35,
                component: { id: 'R5', keyword: 'RT0603', value: '20kΩ 1%', rotation: 90 },
                branchLength: 25,
                groundStub: 15
              }
            ],
            series: [
              {
                component: { id: 'R3', keyword: 'RT0603', value: '105kΩ 1%', rotation: 0 },
                wireLength: 20
              }
            ],
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 15, rotation: 0 }
          },
          // Pin 2 (VCC): 1uF bypass to GND (jogs UP to y=1055 at x=525)
          {
            name: 'U11_VCC_RAIL',
            from: { comp: 'U11', pin: '2' },
            direction: 'left',
            jog: { dx: -45, dy: 50, preferVertical: false },
            series: [
              {
                component: { id: 'C3', keyword: 'CL10A', value: '1uF', rotation: 0 },
                wireLength: 30
              }
            ],
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 15, rotation: 0 }
          },
          // Pin 3 (EN/SYNC): 1M pull-up to VIN (jogs DOWN to y=945 at x=525)
          {
            name: 'U11_EN_RAIL',
            from: { comp: 'U11', pin: '3' },
            direction: 'left',
            jog: { dx: -45, dy: -50, preferVertical: false },
            series: [
              {
                component: { id: 'R1', keyword: 'RT0603', value: '1MΩ', rotation: 0 },
                wireLength: 30
              }
            ],
            flag: { type: 'Power', net: 'VIN', direction: 'left', stubLength: 25, rotation: 0 }
          },
          // Pin 4 (BST): Bootstrap capacitor C4 to SW_BST_MP (jogs DOWN to y=865 at x=500)
          {
            name: 'U11_BST_RAIL',
            from: { comp: 'U11', pin: '4' },
            direction: 'left',
            jog: { dx: -70, dy: -120, preferVertical: false },
            series: [
              {
                component: { id: 'C4', keyword: 'CL10A', value: '100nF', rotation: 0 },
                wireLength: 30
              }
            ],
            port: { portType: 'BI', net: 'SW_BST_MP', direction: 'left', stubLength: 25, rotation: 0 }
          }
        ],
        groundPins: [
          { comp: 'U11', pin: '5', direction: 'right', stubLength: 25, rotation: 0 }
        ],
        noConnectPins: [
          { comp: 'U11', pin: '8' }
        ]
      },

      // ==========================================
      // MODULE 2: USB Type-C 5V Input & OTG0 (USB1)
      // Genuine 16-pin USB Type-C device with verified footprint (C709357)
      // Clean orthogonal horizontal stubs with staggered ports eliminate all shorts & collisions
      // ==========================================
      {
        name: 'USB_TYPE_C_STAGE',
        origin: { x: 680, y: 580 },
        primaryComponents: [
          {
            id: 'USB1',
            uuid: '48a1c306e1f947709803cb5134994f02',
            lcsc: 'C709357',
            name: 'KH-TYPE-C-16P',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { name: { dx: -40, dy: -45 } }
          }
        ],
        rails: [
          // Left side VBUS: Pin A4 -> F2 (2A PPTC) -> D1 (SS34 Schottky SMA) -> VCC5V0_SYS
          // Tapped before D1 as USB_VBUS port (vertical jog at x=1235, separate from CC1 at x=1260)
          {
            name: 'USB_VBUS_POWER_RAIL',
            from: { comp: 'USB1', pin: 'A4' },
            direction: 'left',
            jog: { dx: -85, dy: 110, preferVertical: false },
            series: [
              {
                component: { id: 'F2', uuid: '7233b0e7331440b5bde019e04a1ddf36', lcsc: 'C2757931', value: '2A PPTC', rotation: 0 },
                wireLength: 45,
                tapBefore: {
                  port: { portType: 'BI', net: 'USB_VBUS', direction: 'up', stubLength: 25 }
                }
              },
              {
                component: {
                  id: 'D1',
                  uuid: '8f5432cbd8844407abbc4f3dfc4821ff',
                  lcsc: 'C8678',
                  value: 'SS34 (3A)',
                  rotation: 0
                },
                wireLength: 45
              }
            ],
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 30, rotation: 0 }
          },
          // Left side CC1: Pin A5 -> R_CC1 (5.1k) -> GND (flag points left at y=1065, clear of DP1 at y=990)
          {
            name: 'USB_CC1_RAIL',
            from: { comp: 'USB1', pin: 'A5' },
            direction: 'left',
            jog: { dx: -70, dy: 65, preferVertical: false },
            series: [
              {
                component: { id: 'R_CC1', keyword: 'RT0603', value: '5.1kΩ', rotation: 0 },
                wireLength: 25
              }
            ],
            flag: { type: 'Ground', net: 'GND', direction: 'left', stubLength: 25, rotation: 0 }
          },
          // Left side DP1: Pin A6 -> USB_OTG0_DP (straight left, 60 mil)
          {
            name: 'USB_DP1_RAIL',
            from: { comp: 'USB1', pin: 'A6' },
            direction: 'left',
            length: 60,
            port: { portType: 'BI', net: 'USB_OTG0_DP', direction: 'left' }
          },
          // Left side DN1: Pin A7 -> USB_OTG0_DM (straight left, 140 mil)
          {
            name: 'USB_DM1_RAIL',
            from: { comp: 'USB1', pin: 'A7' },
            direction: 'left',
            length: 140,
            port: { portType: 'BI', net: 'USB_OTG0_DM', direction: 'left' }
          },
          // Left side VBUS tie: Pin A9 -> USB_VBUS (straight left, 45 mil)
          {
            name: 'USB_A9_VBUS_RAIL',
            from: { comp: 'USB1', pin: 'A9' },
            direction: 'left',
            length: 45,
            port: { portType: 'BI', net: 'USB_VBUS', direction: 'left' }
          },
          // Right side VBUS tie: Pin B9 -> USB_VBUS (straight right, 60 mil)
          {
            name: 'USB_B9_VBUS_RAIL',
            from: { comp: 'USB1', pin: 'B9' },
            direction: 'right',
            length: 60,
            port: { portType: 'BI', net: 'USB_VBUS', direction: 'right' }
          },
          // Right side DN2: Pin B7 -> USB_OTG0_DM (straight right, 140 mil)
          {
            name: 'USB_DM2_RAIL',
            from: { comp: 'USB1', pin: 'B7' },
            direction: 'right',
            length: 140,
            port: { portType: 'BI', net: 'USB_OTG0_DM', direction: 'right' }
          },
          // Right side DP2: Pin B6 -> USB_OTG0_DP (straight right, 60 mil)
          {
            name: 'USB_DP2_RAIL',
            from: { comp: 'USB1', pin: 'B6' },
            direction: 'right',
            length: 60,
            port: { portType: 'BI', net: 'USB_OTG0_DP', direction: 'right' }
          },
          // Right side CC2: Pin B5 -> jogs down 45mil into open space -> R_CC2 (5.1k) -> GND
          {
            name: 'USB_CC2_RAIL',
            from: { comp: 'USB1', pin: 'B5' },
            direction: 'right',
            jog: { dx: 35, dy: -45, preferVertical: false },
            series: [
              {
                component: { id: 'R_CC2', keyword: 'RT0603', value: '5.1kΩ', rotation: 0 },
                wireLength: 20
              }
            ],
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // Right side VBUS tie: Pin B4 -> USB_VBUS (straight right, 80 mil, safely clear of U12)
          {
            name: 'USB_B4_VBUS_RAIL',
            from: { comp: 'USB1', pin: 'B4' },
            direction: 'right',
            length: 80,
            port: { portType: 'BI', net: 'USB_VBUS', direction: 'right' }
          },
          // USB1.B12 GND: jog up and right into open space, then drop down to GND with rotation 0
          {
            name: 'USB1_B12_GND_RAIL',
            from: { comp: 'USB1', pin: 'B12' },
            direction: 'right',
            jog: { dx: 30, dy: 30, preferVertical: false },
            length: 15,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          },
          // USB1.B1 GND: route right then down to GND with rotation 0
          {
            name: 'USB1_B1_GND_RAIL',
            from: { comp: 'USB1', pin: 'B1' },
            direction: 'right',
            length: 25,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 20, rotation: 0 }
          }
        ],
        pinGroups: [
          // Four shield pins tied to a single clean common ground flag, dropping 20mil below connector body
          { comp: 'USB1', pins: ['1', '2', '3', '4'], busOffsetY: -20, net: 'GND', flag: { type: 'Ground', net: 'GND', at: 'bottom', stubLength: 25 } }
        ],
        groundPins: [
          { comp: 'USB1', pin: 'A1', direction: 'left', stubLength: 25, rotation: 0 },
          { comp: 'USB1', pin: 'A12', direction: 'left', stubLength: 25, rotation: 0 }
        ],
        noConnectPins: [
          { comp: 'USB1', pin: 'A8' },
          { comp: 'USB1', pin: 'B8' }
        ]
      },

      // ==========================================
      // MODULE 3: SY8113BADC Dedicated 0.80V VDD_NPU DCDC (U12)
      // Input from VCC5V0_SYS, EN controlled by PMIC_EXT_EN
      // VFB = 0.60V: R7=3.3k 1%, R8=10k 1% -> VOUT = 0.60 * (1 + 3.3/10) = 0.798V ~= 0.80V 3A!
      // Output caps upgraded to 0805 22uF 10V
      // ==========================================
      {
        name: 'SY8113_VDD_NPU_DCDC',
        origin: { x: 1680, y: 1220 },
        primaryComponents: [
          {
            id: 'U12',
            lcsc: 'C78989',
            name: 'SY8113BADC',
            offset: { x: 0, y: 0 },
            rotation: 0,
            labelOffsets: { name: { dx: 0, dy: -30 } }
          }
        ],
        rails: [
          // Pin 5 (IN on LEFT): VCC5V0_SYS Rail with input caps (length 150 clears USB1, 80mil cap spacing)
          {
            name: 'U12_IN_RAIL',
            from: { comp: 'U12', pin: '5' },
            direction: 'left',
            jog: { dx: -50, dy: 60 },
            length: 150,
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 25 },
            branches: [
              {
                atDistance: 35,
                component: { id: 'C8', uuid: 'ac7072e4a0764739a31216c96ed3c9cc', lcsc: 'C1591', value: '100nF 50V', rotation: 90 },
                branchLength: 30,
                groundStub: 20
              },
              {
                atDistance: 115,
                component: { id: 'C7', uuid: 'b87d6144df464610811b18d80ec1c87c', lcsc: 'C15850', value: '10uF 25V', rotation: 90 },
                branchLength: 30,
                groundStub: 20
              }
            ]
          },
          // Pin 4 (EN on LEFT): PMIC_EXT_EN control with 100k pull-down (jogs down first to avoid Pin 2 GND)
          {
            name: 'U12_EN_RAIL',
            from: { comp: 'U12', pin: '4' },
            direction: 'left',
            jog: { dx: -50, dy: -80, preferVertical: true },
            branchesBefore: [
              {
                component: { id: 'R6', keyword: 'RT0603', value: '100kΩ', rotation: 90 },
                branchLength: 25,
                groundStub: 15
              }
            ],
            length: 25,
            port: { portType: 'IN', net: 'PMIC_EXT_EN', direction: 'left' }
          },
          // Pin 6 (LX on RIGHT): L2 (1.5uH 5A) -> R_ISO2 (0Ω) -> VDD_NPU (output caps spaced 85mil, fits cleanly in A2)
          {
            name: 'U12_LX_RAIL',
            from: { comp: 'U12', pin: '6' },
            direction: 'right',
            jog: { dx: 100, dy: 80, preferVertical: true },
            length: 180,
            series: [
              {
                component: { id: 'L2', uuid: '5933e6242b92431da692f63ba92e4d0c', lcsc: 'C408334', name: '1.5uH 5A', value: '1.5uH 5A', rotation: 0 },
                wireLength: 30,
                tapBefore: { port: { portType: 'BI', net: 'LX_BS_SY', direction: 'up', stubLength: 25 } }
              },
              {
                component: { id: 'R_ISO2', keyword: 'RT0603', value: '0Ω (0603)', rotation: 0 },
                wireLength: 30
              }
            ],
            flag: { type: 'Power', net: 'VDD_NPU', direction: 'right', stubLength: 25, rotation: 0 },
            branches: [
              {
                atDistance: 70,
                component: { id: 'C9', uuid: '132b5906daed4e4db59f57193e1a3847', value: '22uF 10V', rotation: 90 },
                branchLength: 35,
                groundStub: 25
              },
              {
                atDistance: 155,
                component: { id: 'C10', uuid: '132b5906daed4e4db59f57193e1a3847', value: '22uF 10V', rotation: 90 },
                branchLength: 35,
                groundStub: 25
              }
            ]
          },
          // Pin 1 (BS on RIGHT): Bootstrap capacitor C11 to LX
          {
            name: 'U12_BS_RAIL',
            from: { comp: 'U12', pin: '1' },
            direction: 'right',
            jog: { dx: 70, dy: 0 },
            series: [
              {
                component: { id: 'C11', keyword: 'CL10A', value: '100nF', rotation: 0 },
                wireLength: 25
              }
            ],
            port: { portType: 'BI', net: 'LX_BS_SY', direction: 'right', stubLength: 25, rotation: 0 }
          },
          // Pin 3 (FB on RIGHT): FB divider R7 (3.3k 1%) to VDD_NPU and R8 (10k 1%) to GND
          {
            name: 'U12_FB_RAIL',
            from: { comp: 'U12', pin: '3' },
            direction: 'right',
            jog: { dx: 50, dy: -60 },
            branchesBefore: [
              {
                component: { id: 'R8', keyword: 'RT0603', value: '10kΩ 1%', rotation: 90 },
                branchLength: 35,
                groundStub: 25
              }
            ],
            series: [
              {
                component: { id: 'R7', keyword: 'RT0603', value: '3.3kΩ 1%', rotation: 0 },
                wireLength: 25
              }
            ],
            flag: { type: 'Power', net: 'VDD_NPU', direction: 'right', stubLength: 25, rotation: 0 }
          },
          // Pin 2 (GND on LEFT): goes left 40 to (1710, 1000) then drops down to rotation: 0 GND flag
          {
            name: 'U12_GND_RAIL',
            from: { comp: 'U12', pin: '2' },
            direction: 'left',
            length: 40,
            flag: { type: 'Ground', net: 'GND', direction: 'down', stubLength: 25, rotation: 0 }
          }
        ]
      },

      // ==========================================
      // MODULE 4: Status Indicators & Power Test Points
      // LED cathodes straight down to rotation: 0 GND
      // Testpoints oriented leftwards (no body penetration)
      // ==========================================
      {
        name: 'POWER_STATUS_MODULE',
        origin: { x: 1250, y: 580 },
        primaryComponents: [
          {
            id: 'LED1',
            uuid: '17e44128d9844dfbbaa973c52676ba94',
            lcsc: 'C12624',
            name: 'LED-GREEN',
            value: 'LED-GREEN',
            offset: { x: 0, y: 0 },
            rotation: 0
          },
          {
            id: 'LED2',
            uuid: '17e44128d9844dfbbaa973c52676ba94',
            lcsc: 'C12624',
            name: 'LED-GREEN',
            value: 'LED-GREEN',
            offset: { x: 240, y: 0 },
            rotation: 0
          },
          {
            id: 'TP_V5',
            uuid: 'a0e59b8855a7442383da6e1a35112e6f',
            name: 'TP_5V0',
            offset: { x: 580, y: 0 },
            rotation: 0
          },
          {
            id: 'TP_V33',
            uuid: 'a0e59b8855a7442383da6e1a35112e6f',
            name: 'TP_3V3',
            offset: { x: 820, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          // 5V Status LED: Anode right -> series R_LED1 -> VCC5V0_SYS
          {
            name: 'LED1_RAIL',
            from: { comp: 'LED1', pin: 'A' },
            direction: 'right',
            series: [
              {
                component: { id: 'R_LED1', keyword: 'RT0603', value: '1kΩ', rotation: 0 },
                wireLength: 30
              }
            ],
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'right', stubLength: 45, rotation: 0 }
          },
          // 3.3V Status LED: Anode right -> series R_LED2 -> VCC_3V3
          {
            name: 'LED2_RAIL',
            from: { comp: 'LED2', pin: 'A' },
            direction: 'right',
            series: [
              {
                component: { id: 'R_LED2', keyword: 'RT0603', value: '1kΩ', rotation: 0 },
                wireLength: 30
              }
            ],
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'right', stubLength: 45, rotation: 0 }
          },
          // Test Point 5V0: pin 1 is on left, rail goes left to flag (no body penetration)
          {
            name: 'TP_5V0_RAIL',
            from: { comp: 'TP_V5', pin: '1' },
            direction: 'left',
            length: 45,
            flag: { type: 'Power', net: 'VCC5V0_SYS', direction: 'left', stubLength: 25, rotation: 0 }
          },
          // Test Point 3V3: pin 1 is on left, rail goes left to flag (no body penetration)
          {
            name: 'TP_3V3_RAIL',
            from: { comp: 'TP_V33', pin: '1' },
            direction: 'left',
            length: 45,
            flag: { type: 'Power', net: 'VCC_3V3', direction: 'left', stubLength: 25, rotation: 0 }
          }
        ],
        groundPins: [
          { comp: 'LED1', pin: 'K', direction: 'down', stubLength: 25, rotation: 0 },
          { comp: 'LED2', pin: 'K', direction: 'down', stubLength: 25, rotation: 0 }
        ]
      }
    ]
  };
}

async function main() {
  try {
    console.log('=== Compiling & Generating Page 01: Power PreReg ===');
    const bridge = new LcedaBridge();
    const session = await bridge.getActiveSession();

    const spec = getPage01Spec();
    const compiledJs = SchCompiler.compileToJs(spec);

    console.log('Invoking in session...');
    const t0 = Date.now();
    const res = await bridge.invoke(session.sessionId, compiledJs);
    const t1 = Date.now();

    if (!res.ok || !res.value?.ok) {
      console.error('Page 01 Generation Failed:', res.value?.error || res.error);
      if (res.value?.stack) console.error(res.value.stack);
      process.exit(1);
    }

    const r = res.value.results;
    console.log(`Page 01 Generated in ${t1 - t0}ms!`);
    console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
    console.log(`- Wires (${r.wires.length})`);
    console.log(`- Flags (${r.flags.length})`);
    console.log(`- Ports (${r.ports.length})`);
    if (r.warnings && r.warnings.length > 0) {
      console.log(`- Warnings (${r.warnings.length}):`, r.warnings);
    }

    if (r.screenshotBase64) {
      const outImg = path.resolve('schematic/test/rv1126-page01.png');
      fs.writeFileSync(outImg, Buffer.from(r.screenshotBase64, 'base64'));
      console.log(`Saved screenshot to: ${outImg}`);
    }
    process.exit(0);
  } catch(e) {
    console.error('Fatal execution error:', e);
    process.exit(1);
  }
}

if (process.argv[1] && process.argv[1].endsWith('page01-power-prereg.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
