# LPDDR4 (& Point-to-Point DDR4) Empirical Routing, Timing & PDN Laws

Quantitative reference extracted from real `AcroPi V1.3` (`AcroPi_B`) human EDA routing dissection and verified against 8-layer `RV1126 + LPDDR4x` in EasyEDA Pro (`0` native DDR DRC errors).

---

## 1. JEDEC LPDDR4/4x vs. DDR4 Timing Domains, Pin-Swap & ZQ Matrix

### 1A. Default LPDDR4 / LPDDR4x (200-Ball Dual-Channel Point-to-Point — 12 Domains)

| Timing Domain | Member Nets | Legal Intra-Group Pin-Swap? | Target / Hard Gate Tolerance | Real `AcroPi V1.3` Empirical Benchmark |
| :--- | :--- | :--- | :--- | :--- |
| **Diff Clock (`CK_A`, `CK_B`)** | `CK_t_A / CK_c_A`, `CK_t_B / CK_c_B` | **NO** | `<= 0.10 mm` (`±2 mil`) | `0.013–0.050 mm` |
| **Diff Strobe (`DQS0..3`)** | `DQS0_t/c` .. `DQS3_t/c` | **NO** | `<= 0.10 mm` (`±2 mil`) | `0.015–0.075 mm` |
| **Data Byte (`Byte0..3`)** | `DQ0..7 + DMI0` → `DQS0` (repeat Bytes 1–3; **effective flight-time `L_eff`**) | **`DQ0..7` ONLY** (`DQS` & `DM/DMI` strictly fixed!) | Target `<= 0.50 mm` / Hard Gate `<= 0.80 mm` | `0.22–0.28 mm` |
| **Command/Addr (`CA_A`, `CA_B`)** | `CA0..5_A + CS/CKE(/ODT)_A` → `CK_A` (same for Ch B) | **NO** | `<= 1.50 mm` | `1.26–1.32 mm` |
| **Cross-Byte Spread** | `Byte0` vs `Byte1` vs `Byte2` vs `Byte3` | N/A | **Not required** (independent DQS training) | `7.67 mm` (`19.1–26.6 mm`) |
| **Reset (`DDR_RESETN`)** | `RESET_N` | **NO** | Untuned | Untuned |

### 1B. Protocol Delta When Routing Standard DDR4 (78/96-Ball x8/x16)

| Feature | LPDDR4 / LPDDR4x (200-Ball) | Standard DDR4 (78/96-Ball x8/x16) |
| :--- | :--- | :--- |
| **CA / Clock Topology** | **2 independent channels** (`CA_A → CK_A`, `CA_B → CK_B`) | **1 shared `CK_t/CK_c`** for all `A0..A16, BG, BA, ACT_n, CKE, CS_n, ODT` (Fly-by + `VTT` for multi-chip; P2P for single x16) |
| **DRAM `ZQ` (`240 Ω ±1%`)** | Tie to **`VDDQ` (`VCC_DDR`)** (JEDEC JESD209-4) | Tie to **`GND` (`VSS`)** — **NEVER `VCC_DDR`!** |
| **SoC `DDR_RZQ` (`240 Ω ±1%`)** | **Per SoC TRM / datasheet** (`GND` or `VCC_DDR`; verify per chip) | **Per SoC TRM / datasheet** (`GND` or `VCC_DDR`) |
| **External `VREF`** | None on DRAM (internal DQ/CA VREF; SoC PHY `VREF` cap only if pinned) | External **`VREFCA` (`0.5 × VDD`, `1%` divider + `0.1 uF` bypass)** on DRAM (`VREFDQ` internal in DDR4) |

> **Pin-Swap Sync Safety**: On an isolated test board (`Board_DDR_Test !== Board1`), apply intra-byte `DQ0..7` Pin-Swap to the isolated test schematic first. Sync back to formal `Board1` schematic and run `eda.pcb_Document.importChanges(curPcb.uuid, true)` only during authorized formal PCB integration.

---

## 2. Human EDA DFM & Signal-Integrity Metrics ("Anti-Picasso" Gate)

Derived from `acropi-ddr-only.json` (`1,859` lines, `1,235` native `pcb_PrimitiveArc`s):

| Metric | Target / Hard Gate | Real `AcroPi V1.3` Measured |
| :--- | :--- | :--- |
| **Octilinear straight trunks (`0°/45°/90°/135°`)** | `>= 94.0%` overall; **`L2 nonOcti === 0`** | `94.3%` |
| **Quantized standard EDA arcs (`45° / 90° / 180°`)** | `>= 98.0%` | `98.5%` (`45°`: `48.4%`, `90°`: `28.1%`, `180°`: `21.9%`) |
| **45° concentric fan-arc radius (`扇形外挤`)** | Collapse interior legs `< 9.0–9.5 mil` first; **`R_0 >= 10.0 mil`, concentric outward growth `R_k = R_{k-1} + (w_{k-1}+w_k)/2 + S` (up to `60–120+ mil`)**; `45°` axis shift `P * sqrt(2) ≈ 10.6–12.0 mil` (ban non-concentric Manhattan `0°` Z-pipe racks `PIPE_RACK_NON_CONCENTRIC_WARN`) | Concentric fan (`>= 10–15 mil` inner, growing outward) |
| **Signal-trunk 90° arcs of ANY radius (`TRUNK_90_ARC_FAIL`)** | **`0` across `L1/L16/L19/L2` DDR signal trunks** (uniform `45°` chamfer + two `45°` arcs) | `0` on main trunks |
| **Allowed 90° arc radius (trombone entry/exit & `<= 2.5 mm` passive stubs ONLY)** | `R >= 6.5 mil` (`0` sharp `90°` elbows) | Median `6.5 mil` |
| **180° Rounded-U trombone semicircle radius** | `8.0–8.4 mil` (`>= 12 mil` / `3W` edge-to-edge leg gap preventing ladder self-coupling) | Median `8.4 mil` |
| **Arc-bends per untuned net** | Target `<= 8`, Hard Gate `<= 10` (Hard Abort `> 12`; **base trunk detour ratio `<= 1.65`**) | `5–8` |
| **45° diagonal sawtooth meanders** | **`0`** (meanders strictly orthogonal H/V in straight corridors) | `0` |
| **Meander single-leg amplitude (`H`) & outer-wing serpentine ban** | **`H <= 60 mil`** (peak-to-peak `<= 2.0 mm / 78 mil`; `0` wide U-forks; `CK/DQS` reference pairs minimal-bend; across all 4 perimeter wings + East `SoC`-shadow outer corridor, cap `180°` arcs `R <= 25 mil` at **`<= 6` single-ended / `<= 4` `CK/DQS`**) | `<= 25–55 mil` |
| **Tuned-net anti-fractal bend cap (`TUNED_SPAGHETTI_FAIL`)** | **`nonMeanderBends <= 24`, `totalBends <= 90`, `segCount <= 110`** (one inline tuning pass per net inside Law 6's coupled wavefront; never meander-on-meander) | Clean single-pass |
| **BGA via-field meander ban (`BGA_FIELD_MEANDER_FAIL`)** | **`0` `180°` serpentine arcs inside populated `SoC` or `DRAM` ball/via banks** (**`DRAM` central ball-free trench unlocked** as Tier-1 inner meander chamber) | `0` in ball banks |
| **Domain ceiling & relative pre-melt fuse (`<= 2.5 mm` gap)** | Pure stripline raw copper: **`Byte0..3 <= 28.0 mm`**, **`CA_A/CA_B <= 30.0 mm`**; mixed-medium equivalent stripline ceiling **`L_eff <= 31.0 mm`** (`~35 mm` `0`-via `L1` copper). Pre-melt fuse: **`L_untuned <= L_min + 5.5 mm`** (Byte) / **`+ 12.0 mm`** (CA), **`<= 1.35 × L_median`**, `0` near-half South-wrap | `~19–27 mm` (Byte initial spread `2–5 mm`) |
| **Flight-time effective-length compensation (`L1` CA-first + stripline)** | Prioritize `L1` outer-peel for `CA/CTRL/RESET` (keeping all `4` Bytes homogeneous stripline `mixedMedium = false`); default **`--timing-mode eff`** gates mixed-medium domains **ONLY on `L_eff = L_strip + 0.85 * L_micro + 1.2 mm * N_via`** (`<= 0.80 mm` Byte / `<= 1.50 mm` CA) with equivalent ceiling **`L_eff <= 31.0 mm`** | Flight-time matched |
| **Diff-pair impedance & corridor coupling (incl. `L1`, excl. BGA dogbones)** | `Z_diff ≈ 85–100 Ω`: Target **`7.5–9.5 mil` center-to-center** (`3.5–4.0 mil` W); Hard Gate **`>= 95%` within `<= 12.0 mil`** | `~98%` |
| **Under-BGA `L2` `0201` count & containment** | **`28–36` caps** (through-hole BGA + `66.1×42.8 mil` pitch): **`>= 80%` inside `DRAM ∪ SoC_DDR_quadrant`**, remaining `<= 20%` within `<= 60 mil` DDR edge, **`0` in SoC non-DDR core**, **`0` evicted to margins**, **`0` passives on `L1`** | `66` (HDI/micro-courtyard separate `VDD2/VDDQ`); `32` on JLC 8L TH-via |
| **Non-DDR SoC core keep-out** | **`>= 15.0 mil`** clearance from all DDR signal tracks to non-DDR SoC BGA pads | `100%` clear |
| **Orientation-adaptive lateral & South envelope overhang** | **`CA-side <= 90 mil`, `Non-CA-side <= 60 mil` (`1.5 mm`), `DRAM-far-side (South) <= 65 mil`** beyond joint `SoC ∪ DRAM` BGA footprint | Compact projection (`<= 60 mil` East) |
| **Sharp corners / Diff-net crossings / Same-net pretzel loops** | **`0` / `0` / `0`** (non-adjacent same-net edge clearance `>= 3.5 mil`) | `0 / 0 / 0` |
| **Phase-0 dynamic 4-tier quotas & max vias/net** | **Run `audit-ddr-v4126.mjs capacity`**: `L1` outer-peel `N_L1` (`Ring 1..2 <= 58 mil`, `0` `Ring >= 3`, `0` vias, `L1_DEEP_BGA_ESCAPE_FAIL = 0`); `L16/L19` 2D chamber utilization `rho <= 0.75`, relative balance `|N16-N19|/(N16+N19) <= 0.25` (hard `<= 0.30`), `CA/CK/CTRL <= 65%` (hard `<= 68%`, `LAYER_IMBALANCE_FAIL = 0`); `L2` demand-driven outer-rim spillover (`0` when `rho <= 0.70`, `0` `DQ/DM/DQS/CK`, `0` decap-matrix intrusion, `0` `L19/L2` `L20` `1.8V` split crossing, `L2_HIGHWAY_FAIL = 0`, `L20_SPLIT_CROSSING_FAIL = 0`). Default `<= 2` vias/net (`<= 2–4` L2-whitelisted `4`-via bridges with `<= 45 mil` companion `GND` vias) | Dynamic geometry-derived quotas |
| **Hole-to-Hole (`H2H`, JLCPCB 8L `>= 0.250 mm`)** | **`0` violations** (`>= 16.0 mil` center-to-center for `5.91 mil` drills) | `0` |

---

## 3. 200-Ball LPDDR4 & 0.65 mm SoC BGA Geometry Budget

| Parameter | LPDDR4x 200-Ball (`DRAM`) | 0.65 mm SoC BGA (`SoC`) |
| :--- | :--- | :--- |
| **Ball Pitch (X × Y)** | `31.5 mil (0.80 mm) × 25.6 mil (0.65 mm)` | `25.6 mil (0.65 mm) × 25.6 mil (0.65 mm)` |
| **Measured SMD Pad Diameter / Radius** | `~14.0 mil` (`r ≈ 7.0–7.5 mil` — **do NOT underestimate as `5.9 mil`**) | `~12.5–13.0 mil` (`r ≈ 6.5–6.8 mil`) |
| **Clear X-Channel Gap on `L1`** | `31.5 - 14.0 = 17.5 mil` (fits `3.5 mil` trace + `7.0 mil` margin/side) | `25.6 - 13.0 = 12.6 mil` |
| **Standard Dogbone Via** | `5.91 / 10.0 mil` (`0.15 / 0.254 mm`) | `5.91 / 10.0 mil` (`0.15 / 0.254 mm`) |
| **Diagonal Midpoint Offset** | `(±15.75, ±12.8) mil` (`d = 20.29 mil >= 16.0 mil H2H`) | `(±12.8, ±12.8) mil` (`d = 18.10 mil >= 16.0 mil H2H`) |
| **Trace Width & Diff Pitch (JLC 8L `3313`)** | `3.5 mil` neckdown / `4.0 mil` corridor; diff pitch `7.5–9.5 mil` (`85–100 Ω`) | `3.5 mil` / `4.0 mil`; diff pitch `7.5–9.5 mil` |
| **JLC 8-Layer Copper Clearance Rule** | `>= 4.02 mil (0.102 mm)` (`TT >= 3.5–4.02 mil`, `TP/TV/VV >= 4.02 mil`) | `>= 4.02 mil (0.102 mm)` |
| **Inner-Layer Inter-Via Channel Capacity (`L16/L19`)** | `21.5 mil` gap → **strictly `<= 2` tracks** (`18.54 mil` req for `3.5 mil` W/TT + `4.02 mil` TV) | `15.6 mil` gap → **strictly `<= 1` track** (`11.54 mil` req); `L1` outer-peel strictly within `Ring 1..2 <= 58 mil` (`0` deep `Ring >= 3` trunks) |

---

## 4. Continuous-Reference 8-Layer PDN Stackup & Passive Hygiene

| Layer | Role | Net / Return-Path Discipline |
| :--- | :--- | :--- |
| `L1 (Top)` | **Tier 0**: Dynamic outer-peel (`N_L1`, `0` vias) + cavity-averse BGA dogbones (`0` passives) | Max non-crossing `Ring 1..2` (`<= 58 mil`) single-ended subset (`0` `Ring >= 3`, `0` `CK/DQS`); open-corridor `<= 2.0 mm` meanders + `L_eff` compensation |
| `L15 (GND2)` | Solid Reference Plane #1 | `100%` solid `GND` (`0` signal traces; pour `['R', minX, maxY, w, h, 0, 0]`, `6 mil` line) |
| `L16 (SIG3)` | **Tier 1**: Dynamic Stripline #1 (`rho <= 0.75`) | Scale-invariant balance (`|N16-N19|/(N16+N19) <= 0.25/0.30`, `CA/CK/CTRL <= 65%/68%`; between `L15 GND` & `L17 VCC_DDR`) |
| `L17 (VCC4)` | Solid DDR Core/IO Power Plane | Solid `VCC_DDR (1.1V)` across `SoC_DDR ∪ Corridor ∪ DRAM` (`0` signal traces) |
| `L18 (GND5)` | Solid Reference Plane #2 | `100%` solid `GND` (`0` signal traces) |
| `L19 (SIG6)` | **Tier 2**: Dynamic Stripline #2 (`rho <= 0.75`) | Scale-invariant balance (`|N16-N19|/(N16+N19) <= 0.25/0.30`, `CA/CK/CTRL <= 65%/68%`; between `L18 GND` & `L20`) |
| `L20 (VCC7)` | **Continuous Corridor Reference + Local `1.8V` Island** | Compact `VCC1V8_DDR (1.8V)` island **strictly under DRAM `VDD1` zone**, surrounded across the entire `SoC ↔ DRAM` corridor by **solid `GND` (or `VCC_DDR`) stitched with `GND` vias** (`0` split-plane crossings for `L19`/`L2` signals!) |
| `L2 (Bottom)` | **Tier 3**: Under-BGA `0201` Decap Array + Demand-Driven Outer Rim | `0` high-speed nets when inner `rho <= 0.70`; demand-driven outer-rim `CA/CTRL/RESET` spillover only when `rho > 0.75` (`0` `DQ/DM/DQS/CK`, `0` decap-matrix intrusion, `0` `1.8V` split crossing) |

### Calibration, Courtyard & Coordinate Rules
- **Calibration Passives & `L2` Outward-Orthogonal Exit (`< 1–2 mm` from pins, on `L2`)**: LPDDR4 DRAM `ZQ0/ZQ1` = `240 Ω ±1%` to `VCC_DDR` (DDR4 DRAM `ZQ` = `240 Ω ±1%` to `GND`; SoC `DDR_RZQ` per SoC TRM); `DDR_VREF` = `0.1 uF` to `GND` (or `1%` divider + `0.1 uF` for DDR4 `VREFCA`). Every `L2` `0201`/`0402` passive stub (`W = 4.0 mil`) MUST exit orthogonally (`0°/90°`) **outward AWAY from the opposite rectangular pad for `>= 8–10 mil`** before turning (`R45 >= 10.5 mil, R90 >= 6.5 mil`), keeping vias `>= 15 mil` clear of silkscreen.
- **Measured EasyEDA Pro `C0201` Courtyard + D2D Budget**: `C0201` courtyard bbox is **`60.1 × 36.8 mil`**; adding JLCPCB `0.15 mm (6.0 mil)` D2D clearance yields minimum center-to-center pitch **`>= 66.1 mil` (long axis) × `>= 42.8 mil` (short axis)**. Under through-hole BGAs, provision **`28–36` `0201` caps** (`22–28× VCC_DDR + 5–7× VCC1V8_DDR + 1× RESET_N`) in DRAM's center ball-free trench and merged power-via pockets.
- **`layer=2` World-Coordinate Law**: In EasyEDA Pro V4.1.123+ world coordinates (`+Y up`), placing standard 2-pin `0201` passives on `layer=2` **keeps local `(dx, dy)` un-mirrored at `rot=0`** (`Pad 1 = (x - 10.8, y), Pad 2 = (x + 10.8, y)`; `rot=90`: `Pad 1 = (x, y - 10.8), Pad 2 = (x, y + 10.8)`). Never blindly negate `dx` and never assume Pad 1/2 polarity—always route stubs from live `pad.x, pad.y, pad.net`.
- **LCSC `C0201` Schematic Symbol Orientation**: Standard LCSC `0201` symbols (`C307383`, `C385023`) are already vertical at `rotation: 0`; do not set `rotation: 90` on horizontal schematic cap-bank rails.
- **Pour Rebuild & Bottom Silkscreen**: On V4.1.123+, run `await eda.pcb_PrimitivePour.rebuildAllCopperRegions()` (use `Shift + B` only on V4.1.93), and hide `Layer 4` bottom passive texts via `eda.pcb_PrimitiveAttribute.modify(id, { keyVisible: false, valueVisible: false })`.

---

## 5. Historical Wide-Gap (`8.92 mm`) Archive Benchmark (`v81-final`, `Board_DDR_Test / PCB2`)

> [!NOTE]
> `v81-final` (`U19.y=580`, `8.92 mm` body gap) is retained strictly as a **historical wide-gap timing-closure regression fixture**. New layouts MUST use the **`<= 2.5 mm` compact orthogonal gap**, **`Byte` pre-tuning spread `<= 6.0 mm`**, **continuous `L20` corridor reference plane**, and **`0` passives on `L1`** defined in Sections 2 & 4.

Audited via `audit-ddr-v4126.mjs` (`428` vias, `3,183` lines, `2,755` arcs, `0` physical DRC, `sameNetCross = 0`, `sharpCorners = 0`, `TRUNK_90_ARC_FAIL = 0`, `wideTrombones = 0`, `outerEdgeBumps = 0`, `DETOUR_RATIO_FAILS = 0`, `underBga0201 = 32/32`, `l2SignalNets = 11`, `2/73` whitelisted `4`-via `L1` bridges `DDR_A1` & `DDR_DM1`):
- **6/6 Diff Pairs (`<= 0.10 mm`, `>= 95%` coupling)**: `DQS0` `0.031 mm / 97.6%`, `DQS1` `0.016 mm / 96.0%`, `DQS2` `0.018 mm / 99.1%`, `DQS3` `0.000 mm / 98.5%`, `CK_A` `0.077 mm / 95.7%`, `CK_B` `0.042 mm / 95.2%`.
- **4/4 Byte Lanes (`<= 0.80 mm`)**: `Byte0` `0.352 mm`, `Byte1` `0.558 mm`, `Byte2` `0.344 mm`, `Byte3` `0.626 mm`.
- **2/2 CA Groups (`<= 1.50 mm`)**: `CA_A` `0.764 mm`, `CA_B` `0.638 mm`.
