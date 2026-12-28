import { LcedaBridge } from '../../../packages/bridge/lceda-bridge.js';
import { SchCompiler } from '../../compiler/sch-compiler.js';

const CAP_0201_100NF = {
  uuid: '0cf82c752a4246efa5bf69aeff4120a6',
  lcsc: 'C307383',
  value: '100nF 0201'
};

const CAP_0201_1UF = {
  uuid: 'c9d5ef21aa964b0985c9baf5b84f7122',
  lcsc: 'C385023',
  value: '1uF 0201'
};

function makeCapBankModule({ name, origin, railNet, caps }) {
  const [first, ...rest] = caps;
  const step = 80;
  const railLen = rest.length * step + 50;
  return {
    name,
    origin,
    primaryComponents: [
      {
        id: first.id,
        uuid: first.part.uuid,
        lcsc: first.part.lcsc,
        value: first.part.value,
        offset: { x: 0, y: 0 },
        rotation: 0
      }
    ],
    rails: [
      {
        name: `${name}_GND_HEAD`,
        from: { comp: first.id, pin: '2' },
        direction: 'down',
        length: 30,
        flag: { type: 'Ground', net: 'GND', direction: 'down', rotation: 0 }
      },
      {
        name: `${name}_PWR_RAIL`,
        from: { comp: first.id, pin: '1' },
        direction: 'right',
        length: railLen,
        flag: { type: 'Power', net: railNet, direction: 'right', rotation: 0 },
        branches: rest.map((c, idx) => ({
          atDistance: (idx + 1) * step,
          component: {
            id: c.id,
            uuid: c.part.uuid,
            lcsc: c.part.lcsc,
            value: c.part.value,
            rotation: 0
          },
          branchLength: 40,
          groundStub: 25
        }))
      }
    ]
  };
}

export function getPage04bSpec() {
  // AcroPi_B density under-BGA L2 0201 decoupling array (32x 0201 caps):
  // - VCC_DDR (1.1V): 25x 0201 (19x 100nF + 6x 1uF) across 2 horizontal banks
  // - VCC1V8_DDR (1.8V): 6x 0201 (100nF)
  // - DDR_RESETn filter: 1x 0201 (100nF)
  const bankA = [
    { id: 'C_DDR_D1',  part: CAP_0201_1UF },
    { id: 'C_DDR_D2',  part: CAP_0201_100NF },
    { id: 'C_DDR_D3',  part: CAP_0201_100NF },
    { id: 'C_DDR_D4',  part: CAP_0201_100NF },
    { id: 'C_DDR_D5',  part: CAP_0201_1UF },
    { id: 'C_DDR_D6',  part: CAP_0201_100NF },
    { id: 'C_DDR_D7',  part: CAP_0201_100NF },
    { id: 'C_DDR_D8',  part: CAP_0201_100NF },
    { id: 'C_DDR_D9',  part: CAP_0201_1UF },
    { id: 'C_DDR_D10', part: CAP_0201_100NF },
    { id: 'C_DDR_D11', part: CAP_0201_100NF },
    { id: 'C_DDR_D12', part: CAP_0201_100NF },
    { id: 'C_DDR_D13', part: CAP_0201_100NF }
  ];

  const bankB = [
    { id: 'C_DDR_D14', part: CAP_0201_1UF },
    { id: 'C_DDR_D15', part: CAP_0201_100NF },
    { id: 'C_DDR_D16', part: CAP_0201_100NF },
    { id: 'C_DDR_D17', part: CAP_0201_100NF },
    { id: 'C_DDR_D18', part: CAP_0201_1UF },
    { id: 'C_DDR_D19', part: CAP_0201_100NF },
    { id: 'C_DDR_D20', part: CAP_0201_100NF },
    { id: 'C_DDR_D21', part: CAP_0201_100NF },
    { id: 'C_DDR_D22', part: CAP_0201_1UF },
    { id: 'C_DDR_D23', part: CAP_0201_100NF },
    { id: 'C_DDR_D24', part: CAP_0201_100NF },
    { id: 'C_DDR_D25', part: CAP_0201_100NF }
  ];

  const bank1v8 = [
    { id: 'C_DDR18_D1', part: CAP_0201_100NF },
    { id: 'C_DDR18_D2', part: CAP_0201_100NF },
    { id: 'C_DDR18_D3', part: CAP_0201_100NF },
    { id: 'C_DDR18_D4', part: CAP_0201_100NF },
    { id: 'C_DDR18_D5', part: CAP_0201_100NF },
    { id: 'C_DDR18_D6', part: CAP_0201_100NF }
  ];

  return {
    pageName: '04B_DDR_Decoupling_Array',
    pageSize: 'A2',
    clearPage: true,
    frame: {
      size: 'A2',
      title: 'RV1126 LPDDR4 Under-BGA 0201 Decoupling Array (AcroPi_B Density)',
      sheetNumber: '04B'
    },
    modules: [
      makeCapBankModule({
        name: 'VCC_DDR_0201_BANK_A',
        origin: { x: 260, y: 1260 },
        railNet: 'VCC_DDR',
        caps: bankA
      }),
      makeCapBankModule({
        name: 'VCC_DDR_0201_BANK_B',
        origin: { x: 260, y: 880 },
        railNet: 'VCC_DDR',
        caps: bankB
      }),
      makeCapBankModule({
        name: 'VCC1V8_DDR_0201_BANK',
        origin: { x: 260, y: 500 },
        railNet: 'VCC1V8_DDR',
        caps: bank1v8
      }),
      {
        name: 'DDR_RESETN_FILTER_MODULE',
        origin: { x: 1050, y: 500 },
        primaryComponents: [
          {
            id: 'C_DDR_RST',
            uuid: CAP_0201_100NF.uuid,
            lcsc: CAP_0201_100NF.lcsc,
            value: CAP_0201_100NF.value,
            offset: { x: 0, y: 0 },
            rotation: 0
          }
        ],
        rails: [
          {
            name: 'DDR_RST_PORT_RAIL',
            from: { comp: 'C_DDR_RST', pin: '1' },
            direction: 'left',
            length: 40,
            port: { portType: 'BI', net: 'DDR_RESETn', direction: 'left' }
          },
          {
            name: 'DDR_RST_GND_RAIL',
            from: { comp: 'C_DDR_RST', pin: '2' },
            direction: 'down',
            length: 30,
            flag: { type: 'Ground', net: 'GND', direction: 'down', rotation: 0 }
          }
        ]
      }
    ]
  };
}

async function main() {
  console.log('=== Compiling & Generating Page 04B: DDR 0201 Decoupling Array ===');
  const bridge = new LcedaBridge();
  const session = await bridge.getActiveSession();

  const spec = getPage04bSpec();
  const compiledJs = SchCompiler.compileToJs(spec);

  const t0 = Date.now();
  const res = await bridge.invoke(session.sessionId, compiledJs, {}, 600000);
  const t1 = Date.now();

  if (!res.ok || !res.value?.ok) {
    console.error('Page 04B Generation Failed:', res.value?.error || res.error);
    if (res.value?.stack) console.error(res.value.stack);
    process.exit(1);
  }

  const r = res.value.results;
  console.log(`Page 04B Generated in ${t1 - t0}ms!`);
  console.log(`- Components (${Object.keys(r.components).length}):`, Object.keys(r.components).join(', '));
  console.log(`- Wires (${r.wires.length}), Flags (${r.flags.length}), Ports (${r.ports.length})`);
  if (r.warnings && r.warnings.length > 0) console.log('- Warnings:', r.warnings);
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('page04b-ddr-decoupling.js')) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
