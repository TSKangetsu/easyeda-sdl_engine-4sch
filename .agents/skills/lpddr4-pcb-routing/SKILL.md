---
name: lpddr4-pcb-routing
description: >-
  High-speed BGA and LPDDR4/LPDDR4x (plus point-to-point DDR4) PCB placement,
  SoC-first circular-arc fan routing, PDN reference-plane co-design, and
  under-BGA 0201 decoupling workflow for EasyEDA Pro. Use when designing,
  simulating, auditing, or routing LPDDR4/DDR4 or dense BGA subsystems in EasyEDA Pro.
---

# LPDDR4 / High-Density BGA Co-Design & Circular-Arc Fan Routing

## Protocol Scope: LPDDR4/4x vs. Standard DDR4
- **Default Target — LPDDR4 / LPDDR4x (200-Ball Dual-Channel Point-to-Point)**:
  - **12 Independent Timing Domains**: `6` differential pairs (`2× CK` + `4× DQS`), `4` independent Byte lanes (`DQ0..7 + DM/DMI` matched to own `DQS`), and `2` independent Command/Address channels (`CA_A → CK_A`, `CA_B → CK_B`); `RESET_N` untuned.
  - **ZQ Termination**: DRAM `ZQ0/ZQ1` (`240 Ω ±1%`) tie to **`VDDQ` (`VCC_DDR`)** per JEDEC JESD209-4; SoC `DDR_RZQ` ties to **`GND` or `VCC_DDR` strictly per the SoC datasheet/TRM** (never assume SoC and DRAM ZQ share the same rail).
- **Standard DDR4 Branch (78/96-Ball x8/x16)**:
  - **Unified CA/CK Domain**: All Address/Command/Control nets (`A0..A16, BG0..1, BA0..1, ACT_n, CKE, CS_n, ODT`) match to **one** shared differential `CK_t/CK_c` pair (Fly-by daisy-chain with `VTT` termination + `VREFCA` for multi-chip; point-to-point for single x16). Do **not** split DDR4 address lines into dual `CA_A/CA_B` domains.
  - **ZQ Termination**: DDR4 DRAM `ZQ` (`240 Ω ±1%`) MUST tie to **`GND` (`VSS`)**—NEVER `VCC_DDR`.

## Core Principles
1. **Pure Geometry First (Not Signal Names)**: Derive layer decomposition and escape topology from physical BGA ball coordinates and ring depth—not net names. Overlay only two electrical rules:
   - **Coupled Differential Ribbons (`Z_diff ≈ 85–100 Ω`)**: Route all differential pairs as inseparable symmetric ribbons (same layer, matched vias, target `3.5–4.0 mil` width at `7.5–9.5 mil` center-to-center pitch on JLC 8L `3313`/`7628`; hard audit ceiling `<= 12.0 mil` across `>= 95%` of corridor-trunk length on **all** signal layers including `L1`, excluding only BGA pad-field dogbones).
   - **Homogeneous-Medium Timing Domains**: Match flight time within each domain. **Do NOT mix `0`-via `L1` microstrip (`~5.9 ps/mm`) and `2`-via `L16/L19` stripline (`~7.0 ps/mm` + Z-via barrel delay) inside the same Byte** unless velocity + Z-via electrical length compensation (`L_eff = L_strip + 0.85 * L_micro + N_via * 1.2 mm`) is applied; keep all `DQ/DM/DQS` of a given Byte on the same layer type.
2. **Co-Design Order (NEVER Route Signals Before PDN & Decaps)**:
   - Lock **all BGA vias** (Signal + Power + GND, sharing adjacent same-net power/GND vias to prevent anti-pad starvation) on a **uniform BGA midpoint grid** (never mix staggered half-pitch outer vias).
   - Lock **under-BGA `0201` decoupling capacitors on `L2 (Bottom)`** + ZQ/RZQ resistors (`< 1–2 mm` from pins) + edge bulk caps before routing any signal track.
   - Lock a **Hard Keep-Out (`>= 15 mil`)** over all non-DDR SoC BGA pads (`VDD_CPU/NPU/LOGIC`, MIPI, eMMC, USB, etc.) on every signal layer so DDR traces never block non-DDR fanouts.
3. **100% G1-Tangent Circular Arcs & Human EDA DFM Discipline (Anti-Picasso Gate)**:
   - Convert every bend to native EasyEDA Pro `pcb_PrimitiveArc` (`startX, startY, endX, endY, arcAngle`; CCW positive in `+Y up`), hugging circular vias/pads concentrically (`0` sharp corners).
   - **Strict Octilinear Straight Trunks (`>= 94%` `0°/45°/90°/135°`, `L2 nonOcti === 0`)**: Collapse grid staircases into monotonic straight trunks (**Target `<= 8` arc-bends, Hard Gate `<= 10`, Hard Abort `> 12` per untuned net**, where each chamfered `90°` turn = two `45°` arcs; base trunk detour ratio `L_base / L_manhattan <= 1.65`), with **ZERO** triangular spikes, **ZERO** `2–4 mil` ECG micro-jogs, and **ZERO** acid traps.
   - **Quantized Standard EDA Arcs (`>= 98%` at `45°/90°/180°`; `0` `90°` Signal-Trunk Arcs of ANY Radius)**:
     - **High-speed DDR signal trunks (`DQ/DM/DQS/CA/CK/CTRL` on `L1/L16/L19/L2`)**: Standardize ALL trunk turns to **`45°` diagonal chamfers + two `45°` arcs (`R = 10–15 mil`)**—**ZERO `90°` quarter-circle turns of ANY radius (`TRUNK_90_ARC_FAIL = 0`)**! On high-speed nets, reserve `90°` arcs (`R >= 6.5 mil`) **strictly** for the entry/exit of `180°` rounded-U trombones.
     - **Short passive calibration/decap stubs (`ZQ/RZQ/VREF/0201`, `<= 2.5 mm`)**: Route strictly octilinear (`0°/45°/90°`); if a tight pad escape requires a `90°` stub turn, use a smooth `R >= 6.5 mil` `pcb_PrimitiveArc` (`0` sharp `90°` elbows), keeping vias `>= 15 mil` clear of silkscreen outlines.
   - **Bounded Orthogonal Rounded-U Length-Tuning (`<= 2.0 mm` Amplitude, `0` `45°` Diagonal Sawtooths)**:
     - Use uniform-pitch **EDA Rounded-U Trombones (`90° entry R >= 6.5 mil → straight leg H <= 60 mil → 180° semicircle R = 8.0–8.4 mil [>= 3W leg gap against broadside self-coupling] → straight leg H <= 60 mil → 90° exit`, peak-to-peak `<= 2.0 mm / 78 mil`)** strictly in via-free corridor/shoulder windows (**`0` `180°` meanders inside SoC/DRAM BGA via arrays [`BGA_FIELD_MEANDER_FAIL = 0`]**; **`0` `45°` diagonal sawtooths**; **`0` `> 2.0 mm` wide U-forks**).
   - **Hard Anti-Spaghetti, Anti-Fractal & Anti-3D-A* Gate**:
     - **FORBIDDEN ALGORITHM**: NEVER run an unconstrained per-net multi-layer 3D-A* / PathFinder solver that hops layers mid-corridor, splits differential pairs, dumps `> 12` signals onto `L2`, or flings detour wings outside the routing envelope.
     - **Single-Pass Tuning (`TUNED_SPAGHETTI_FAIL = 0`)**: Generate meanders in **one pass** on clean straight trunk segments ONLY—NEVER stack meander-on-meander. Tuned nets MUST stay **`nonMeanderBends <= 24`, `totalBends <= 90`, `segCount <= 110`**.
     - **Orientation-Adaptive Lateral Envelope**: Keep all DDR signal tracks within **`CA-side overhang <= 90 mil`** and **`Non-CA-side overhang <= 20 mil`** beyond the joint `SoC ∪ DRAM` BGA footprint (default `westOverhang <= 90 mil, eastOverhang <= 20 mil` when CA routes on the West shoulder).

## 5-Step Execution Workflow

### Step 1: SoC-First Placement, Ceiling Compression & Safe Pin-Swap
- Sweep orthogonal `0°/90°/180°/270°` DRAM placements (`<= 2.5 mm` body-to-body gap to SoC, e.g. `2.41 mm`; `45°` diamond NOT required) and select the orientation minimizing inter-Byte crossings (`0` same-layer crossings across 2 Byte layers) and total footprint (`mm²`).
- **Phase A Ceiling & Domain-Specific Spread Pre-Check (Before Any Meanders)**:
  - Compress outlier paths via layer/corridor assignment so **`Byte0..3` ceiling `<= 28.0 mm`** with **pre-tuning intra-Byte spread `max - min <= 6.0 mm`** (mandatory at `<= 2.5 mm` gap so meanders fit the facing corridor!), and **`CA_A/CA_B` ceiling `<= 30.0 mm`** with **pre-tuning intra-CA spread `max - min <= 14.0 mm`** (absorbed along the CA side shoulder).
- **Intra-Byte `DQ0..7` Pin-Swap (`DQS` & `DM/DMI` Strictly Fixed)**:
  - Solve optimal `8!` intra-Byte `DQ0..7` permutation for `0` DQ-DQ crossings.
  - **Schematic Sync Guard**: On an isolated test board (`Board_DDR_Test !== Board1`), sync the swap only to the isolated test schematic first; push back to the formal `Board1` schematic and call `eda.pcb_Document.importChanges(curPcb.uuid, true)` **only** when authorized in the formal PCB phase so `Netlist Error = 0` without polluting `Board1` prematurely.
- **LPDDR4 Timing Targets**: Do **not** match cross-Byte length (`7–15 mm` cross-Byte difference is normal); close **intra-diff-pair (`<= 0.10 mm`)**, **intra-Byte (`Target <= 0.50 mm, Hard Gate <= 0.80 mm` effective length)**, and **intra-CA (`<= 1.50 mm`)**.

### Step 2: 8-Layer Stackup, Continuous Reference Planes & `L2` `0201` Physics
- Standard 8-layer stackup (EasyEDA Pro layer IDs `1, 15..20, 2`):
  - `L1 (Top)`: `0`-via outer-ring direct signals + BGA dogbones + bounded `<= 2.0 mm` corridor meanders over solid `L15 GND2` (**`0` passives on `L1`**; do not split individual bits of a stripline Byte onto `L1` without flight-time compensation).
  - `L15 (GND2)` & `L18 (GND5)`: 100% solid uninterrupted `GND` planes (`0` signal tracks).
  - `L16 (SIG3)` & `L19 (SIG6)`: Primary stripline DDR layers (2 non-crossing Bytes per layer + side CA bus).
  - `L17 (VCC4)`: Solid `VCC_DDR` (`1.1V VDD2/VDDQ`) plane bridging DRAM and SoC DDR quadrant (`0` signal tracks).
  - `L20 (VCC7)`: **Continuous Reference Plane + Local `1.8V` Island** (`0` signal tracks)—pour `VCC1V8_DDR (VDD1)` strictly as a compact local island under DRAM `VDD1` balls/caps, and **fill the entire remaining `SoC ↔ DRAM` corridor on `L20` with solid `GND` (or `VCC_DDR`) copper stitched with `GND` vias** so `L19 (SIG6)` and `L2 (Bottom)` signals NEVER cross an unreferenced plane void or isolated `1.8V` boundary!
  - `L2 (Bottom)`: Under-BGA `0201` decoupling matrix + minimal overflow (`Target <= 8, Hard Gate <= 12` single-layer `CA/RESET` traces strictly outside the `0201` matrix and strictly over `L20`'s continuous `GND/VCC_DDR` pour, never crossing the `1.8V` `VDD1` island split).
- **Under-BGA `L2` `0201` Matrix, Courtyard Budget & Coordinate Law**:
  - **Realistic Through-Hole BGA Capacity (`28–36` `0201` Caps)**: Measured EasyEDA Pro `C0201` courtyard is **`60.1 × 36.8 mil`**; adding JLCPCB `0.15 mm (6.0 mil)` D2D clearance requires **`>= 66.1 mil` (long-axis) × `>= 42.8 mil` (short-axis)** center-to-center pitch. Inside a through-hole BGA grid (`0.80×0.65 mm` DRAM + `0.65 mm` SoC), target **`28–36` `0201` caps** (`22–28× VCC_DDR + 5–7× VCC1V8_DDR + 1× RESET_N` inside DRAM's center depopulated trench + merged power-via pockets; `40–66` applies only to HDI blind-via or micro-courtyard designs). Place `0402` bulk/ZQ/VREF passives on `L2` adjacent to BGA DDR edges (`0` passives on `L1`).
  - **Hard Under-BGA Containment Gate**: **`>= 80%`** of `L2` `0201` decaps MUST sit strictly inside **`DRAM ∪ SoC_DDR_quadrant`**, with the remaining **`<= 20%` within `<= 1.5 mm (60 mil)`** immediate DDR-edge perimeter—**`0` inside SoC's non-DDR core (`SOC_NONDDR_CORE_DECAP_FAIL = 0`)** and **`0` evicted to board margins (`EVICTED_MARGIN_DECAP_FAIL = 0`)**.
  - **`layer=2` World-Coordinate Law (Do NOT Blindly Negate `dx`)**: Although bottom-view rendering flips visually, in EasyEDA Pro V4.1.123+ world coordinates (`+Y up`) placing a standard 2-pin `0201` on `layer=2` **preserves local `(dx, dy)` offsets un-mirrored at `rot=0`** (e.g. `rot=0, layer=2`: Pad 1 = `(x - 10.8, y)`, Pad 2 = `(x + 10.8, y)`; `rot=90, layer=2`: Pad 1 = `(x, y - 10.8)`, Pad 2 = `(x, y + 10.8)`). Always read live `pad.x, pad.y, pad.net` after placement and wire `L2` stubs (`nonOcti === 0`) by **`pad.net`**, never by assumed pad index.
  - **Hide Bottom Silkscreen (`Layer 4`)**: Hide `Layer 4` designators on `L2` under-BGA passives via `eda.pcb_PrimitiveAttribute.modify(id, { keyVisible: false, valueVisible: false })`.

### Step 3: Deterministic Fan-Expansion Routing ("扇形内向外扩" — `<= 2` Vias/Net)
1. **Upfront Single-Layer Assignment & Hard Via Cap (`<= 2` Vias/Net + Companion-GND Bridge Rule)**:
   - Assign every net to ONE primary signal layer before routing: `L1` (`0` vias), `L16` (2 Bytes), `L19` (2 Bytes), `L2` (`<= 8` target / `<= 12` max overflow `CA/RESET`).
   - **Default Via Cap**: Every internal/bottom DDR signal uses **strictly `<= 2` vias total** (1 SoC escape via + 1 DRAM landing via; **`0` mid-corridor stitch vias**).
   - **L2 Whitelisted Bridge Exception**: ONLY when exhaustive `8!` intra-Byte search proves `0` legal `DQ` crossings remain AND JEDEC-fixed `DM/CA` nets are trapped by dual-layer diff walls (`base detour > 1.65`), an explicit L2 RFC whitelist may authorize **`<= 2–4` named nets** (`> 95%` of DDR signals still `<= 2` vias) to take one clean `4`-via `L1` corridor bridge—**provided each mid-corridor transition via has a companion `GND` return stitching via within `<= 45 mil`**.
2. **Route Coupled Differential Ribbons FIRST**: Route all differential pairs (`6` in LPDDR4; `3` or `5` in DDR4) as single virtual ribbons (`width = 2*W + gap`), then split into symmetric P/N tracks (`<= 0.10 mm` skew by construction, `>= 95%` corridor-trunk coupling, `0` fake U-fork padding).
3. **Clean-Sheet 3-Phase Convergence (NEVER Stack `> 5` Incremental Patches)**:
   - **Phase A (Topology & Ceiling Compression)**: `0` intra-Byte crossings, `DETOUR_RATIO_FAILS = 0`, `Byte max <= 28 mm` (spread `<= 6 mm` at `<= 2.5 mm` gap), `CA max <= 30 mm` (spread `<= 14 mm`), monotonic `45°` river-fan → **inspect solo-layer PNGs (`L1/L16/L19/L2`)**.
   - **Phase B (Single-Pass Inner-Pushes-Outer Length Tuning)**: Order each bus **from inside (shortest center-corridor) → outside**. Let inner shorter traces claim their orthogonal Rounded-U trombone belly (`H <= 60 mil`, `<= 2.0 mm` peak-to-peak) FIRST inside clean corridor/shoulder windows, wrapping each outer trace concentrically at uniform `7.5–8.0 mil` pitch so outer traces gain length naturally and the outermost trace stays smooth (`Target 0` bumps, `Hard Gate <= 6` micro-bumps on any layer) → **inspect solo-layer PNGs immediately**.
   - **Phase C (DFM Polish)**: Confirm `sameNetCross = 0`, `sharpCorners = 0`, `TRUNK_90_ARC_FAIL = 0`, `l2NonOcti = 0`, `quantizedArcPct >= 98%`.
4. **Transparent Timing Reporting**: Always report **all timing domains** (`12/12` in LPDDR4: `6` diff + `4` Byte + `2` CA, including effective flight-time check if any group spans microstrip + stripline).

### Step 4: Safety & Anti-Cheating Dual Verification Gates
- **Reference & Test-Board Isolation**: Clone reference PCBs first (`eda.dmt_Pcb.copyPcb`, assert `curPcb.uuid !== origUuid`). For risky DDR experiments, use an isolated test board (`newBoard !== Board1`) for zero-noise native DRC.
- **Hard Veto Before Live Commit** (all must pass simultaneously):
  1. `100%` net completion, `0` sharp corners, `0` signal-trunk `90°` arcs of any radius (`TRUNK_90_ARC_FAIL = 0`), `0` cross-net crossings, **`0` same-net pretzel loops (`>= 3.5 mil` non-adjacent same-net clearance)**;
  2. `0` physical DRC (`TT/TV/TP/VV/VP`, **`H2H >= 0.250 mm`** → `>= 16.0 mil` center-to-center for `5.91 mil` drills, **`C0201` courtyard `60.1×36.8 mil` + `6.0 mil` D2D clearance**), `<= 2` vias/net (`SEWING_MACHINE_VIA_FAIL = 0`, except `<= 4` companion-GND-stitched whitelisted nets), **`0` non-DDR SoC core trespass (`>= 15 mil` keep-out)**;
  3. **Under-BGA `0201` Containment**: `>= 80%` inside `DRAM ∪ SoC_DDR_quadrant`, remaining `<= 20%` within `<= 60 mil` DDR edge, `0` in SoC non-DDR core, `0` evicted to margins;
  4. **Anti-Fractal & SI**: `0` `45°` sawtooth meanders, `0` wide trombones (`H <= 60 mil`), `OUTER_EDGE_BUMPS_FAIL = 0` (`<= 6` on all layers incl. `L1`), `TUNED_SPAGHETTI_FAIL = 0`, `BGA_FIELD_MEANDER_FAIL = 0`, `Byte <= 28 mm / CA <= 30 mm` ceilings, `L2 <= 12` signals over continuous `L20` reference pour, adaptive overhang (`CA-side <= 90 mil, Non-CA-side <= 20 mil`), `>= 95%` corridor diff coupling (incl. `L1`), and **100% matched timing domains (`0` silently skipped domains)**;
  5. **True Solo-Layer Visual Veto**: Inspect solo-layer PNG renders (`L1`, `L16`, `L19`, `L2` with other layers hidden) after Phase A and Phase B.

### Step 5: EasyEDA Pro V4.1.93 / V4.1.123+ Live Commit & PDN Runbook
- **Copper Pour Y-Up Coordinates & Tie-Bridges**: `eda.pcb_MathPolygon.createPolygon(['R', minX, maxY, width, height, 0, 0])` takes **`(minX, maxY)` (TOP-LEFT)** extending down to `maxY - height` (`lineWidth >= 4–6 mil`). Add via-safe plane tie-bridges on `L15/L17/L18/L20` across dense BGA anti-pad channels so `ratlineCount === 0`.
- **Pour Rebuild & Device Search**: On **V4.1.123+**, call `await eda.pcb_PrimitivePour.rebuildAllCopperRegions()` before `eda.pcb_Drc.check(true, false, true)` (fall back to user `Shift + B` only on older V4.1.93), and use `eda.lib_Device.search(..., 'project')` to avoid library modal blocks.
- **Complete BGA Power-Ball Fanout**: Verify `100%` of SoC/DRAM `VCC_DDR` & `VCC1V8_DDR` BGA balls connect to same-net power vias (using measured pad radius `r ≈ 7.0–7.5 mil` on LPDDR4 BGA, never `5.9 mil`).
- **Local Node.js Compute & Readiness Polling**: Run all routing/DRC solvers in local Node.js (never inside `b.invoke()`), guard `copyPcb` against renderer OOM, and re-poll `listSessions()` + `getCurrentPcbInfo()` after opening projects/documents.

## References & Scripts
- **Quantitative Reference**: [references/lpddr4-empirical-laws.md](./references/lpddr4-empirical-laws.md) — LPDDR4 vs. DDR4 domain/ZQ matrix, `AcroPi V1.3` benchmarks, 200-ball BGA geometry, and continuous-reference 8-layer stackup.
- **Calibrated Offline Auditor**: [scripts/audit-ddr-v4126.mjs](./scripts/audit-ddr-v4126.mjs) — checks schematic DSL & 8-layer PCB patches (configurable `--soc/--dram/--ca-side/--protocol`, real `60.1×36.8 mil + 6 mil D2D` `C0201` matrix, SoC non-DDR core keep-out & decap ban, `H2H >= 0.250 mm`, all-layer diff coupling, flight-time skew, and non-silent 12/12 domain verification).
- **Legacy Patch Auditor**: [scripts/audit-ddr-patch.mjs](./scripts/audit-ddr-patch.mjs) — lightweight board-agnostic octilinear/pretzel/TT/TV checker.
- **Trunk-90° Bevel Post-Processor**: [scripts/bevel-90-corners.mjs](./scripts/bevel-90-corners.mjs) — DRC-safe converter from non-trombone `90°` signal-trunk arcs (any radius) to `45°` bevels + two `45°` `pcb_PrimitiveArc`s.
- **Live EasyEDA Pro DDR & PDN Inspector**: [scripts/check-live-ddr-drc.mjs](./scripts/check-live-ddr-drc.mjs) — runs native `eda.pcb_Drc.check`, verifies `L15/L17/L18/L20` pours, and audits `100%` BGA power-ball fanout coverage.
