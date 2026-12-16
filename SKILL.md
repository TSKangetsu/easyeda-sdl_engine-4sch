---
name: eda-declarative-schematic
description: 嘉立创EDA专业版（EasyEDA Pro）声明式原理图布局与正交连线引擎。当需要通过 AI Agent 自动绘制原理图、摆放元器件、连接电源轨与旁路滤波电容、串联电感/电阻、分压反馈网络、扇出折线（jog）、执行正交布线并导出渲染图自检时，必须使用此指南与编译器，严禁让大模型直接手算底层导线像素坐标。
---

# For AI: 嘉立创EDA专业版「声明式原理图」工作流指南 (Skill Guide)

你是一个驱动嘉立创EDA专业版（EasyEDA Pro Desktop Client）进行自动化硬件原理图设计的 AI Agent。
本工程提供了一套**符合前端直觉的高级声明式原理图编译引擎（`SchCompiler` + `SchRouter` + `LcedaBridge`）**，用于将高层的**声明式电路拓扑（JSON DSL）**自动编译为 100% 确定性的底层器件图元、正交导线（Manhattan Wires）、T型旁路分支、串联器件链、反馈分压网络与网络标签/端口。

---

## 一、 标准化研发闭环流程（原理图是单一真实源）

在任何电路研发与器件变更中，**原理图是全工程网络拓扑与器件定义的单一真实源（Single Source of Truth）**。严禁在 PCB 上直接进行飞线或修改封装！必须严格遵循以下研发闭环：

```text
[Step 1] 原理图器件与引脚探测 (Symbol & Pins Inspection)
    │
    ▼
[Step 1.5] 图纸容量预核算与分页规划 (Capacity & Bounding-Box Pre-Budgeting -> 超限强制拆页)
    │
    ▼
[Step 2] 声明式原理图编译与生成 (Schematic DSL -> Canvas Generation)
    │  ├─ Step 2a: 离线拓扑与容量预检 (audit-all-nets.js + SchCompiler.estimateCapacity，零悬空/零超载)
    │  └─ Step 2b: 实时网表审计 + 1:1 模块切片 + 含红框实景终审 (verify-live-netlist.js + render-module-crops.js)
    │
    ▼
[Step 3] 原理图到 PCB 的转换与同步 (仅在用户明确指令同步 PCB 时执行 eda.pcb_Document.importChanges)
    │
    ▼
[Step 4] 同步后真实物理焊盘探测与 DSL 更新 (Probe Synced Pads -> PCB DSL)
    │
    ▼
[Step 5] 声明式 PCB 编译、布线与闭环验证 (Compile -> Active DRC -> 2D/3D Visual Verification)
```

1. **Step 1: 原理图器件与引脚探测**：在修改电路或替换料号时，先查询符号的准确引脚编号与极性定义（例如公头与母头的针脚编号差异）。
2. **Step 1.5: 图纸容量预核算与分页规划**：动笔写坐标前，先按第 16 条铁律核算每页实体 BOM 器件数与模块包络面积（调用 `SchCompiler.estimateCapacity(spec)`），凡超红线（如 A2 单页实体器件 `> 50` 个或模块总面积占比 `> 50%`）必须提前拆分为独立图页并用 `NetPort` 跨页互联。
3. **Step 2: 声明式原理图编译生成**：更新 `circuitSpec` DSL，由 `SchCompiler` 编译并在 EasyEDA 原理图画布上生成图元，通过 DRC / 实时网表验证并审查渲染截图与含红框实景图。
4. **Step 3: 原理图到 PCB 同步**：通过 `await eda.pcb_Document.importChanges(undefined, true)` 将器件更新与网表改动推送到 PCB。
5. **Step 4: PCB 焊盘探测与 DSL 适配**：在 PCB 端检查器件物理焊盘编号，调整 PCB DSL 中的大电流连线与打孔。
6. **Step 5: PCB 编译与双重自检**：执行 PCB 布局布线，确保 Active DRC = 0、飞线 = 0，并完成 2D/3D 视觉审查。

---

## 二、 原理图设计核心铁律（严禁违反）

1. **严禁手算像素连线**：
   * 不要直接裸写 `eda.sch_PrimitiveWire.create([[x1,y1,x2,y2]])` 去猜引脚坐标。必须使用本项目的 `SchCompiler.compileToJs(circuitSpec)`，由编译器根据器件真实引脚坐标自动正交布线。
2. **严格遵守笛卡尔坐标系（Y 轴向上为正）**：
   * 嘉立创原理图坐标系与前端 HTML DOM 相反：
     * **`+X` = 向右（Right）**，**`-X` = 向左（Left）**
     * **`+Y` = 向上（Up）**，**`-Y` = 向下（Down）**
   * 所有接地符号（`GND`）引出线、旁路滤波电容的下沉支线，必须向 **`-Y`（数值减小方向）** 延伸！绝不能写成 `+Y`，否则导线会倒插穿透芯片本体造成短路。
3. **密集引脚强制扇出（Fan-out with `jog`）**：
   * 当芯片引脚间距极小（如 QFN/SOP 封装引脚间距仅 10 mil）时，并排引线会发生元件与文字重叠。必须在 `rails` 中配置 `jog: { dx, dy }` 错开 Y 轴高度（如每路间隔 40~50 mil），再横向延伸器件。
   * **不同引脚扇出时必须使用不同的 `dx`**（或沿引脚上下错开），防止多条折线的垂直段重叠在同一条垂线上导致短路！
4. **单点网络命名与网络端口方向/极性（NetPort Polarity & Orientation）**：
   * **严禁导线与端口/旗标重复命名（Zero Redundant Wire NetLabels）**：
     * 在嘉立创 EDA 中，只要导线末端挂载了 `NetPort`（`createNetPort`）或电源/接地 `NetFlag`（`createNetFlag`），该网络就已经自动获得电气网络名与可视化标签。
     * 此时调用 `eda.sch_PrimitiveWire.create(line)` 创建引出线（stub）或汇流母线（bus）时，**第 2 个参数 `net` 必须传 `undefined`**！若传入 `net` 字符串，嘉立创会在每根短短的引出线上额外生成一个蓝色网络标号，在密集引脚与 `pinGroups` 汇流排处造成严重的文字重叠。
   * `SchCompiler` 内部在 `createPort` 中强制将 `valueVisible` 置为 `true`，确保所有网络端口文本清晰可见。
   * **端口固有极性与四向正交旋转规律（NetPort Polarity & 4-Direction Rules）**:
     * `OUT` 与 `BI` 端口：
       * 水平向右（`direction: 'right'`）：引脚在左，本体朝右（+X），标准 `rotation: 0`。
       * 水平向左（`direction: 'left'`）：引脚在右，本体朝左（-X），标准 `rotation: 180`。
       * 垂直向上（`direction: 'up'`）：引脚在下，本体朝上（+Y），标准 `rotation: 270`。
       * 垂直向下（`direction: 'down'`）：引脚在上，本体朝下（-Y），标准 `rotation: 90`。
     * `IN` 端口（其引脚位于箭头尖端，物理极性与 OUT/BI 正好相差 180°）：
       * 水平向左（`direction: 'left'`）：引脚在右（指向电路内部），本体与文本向左延伸，标准 `rotation: 0`。
       * 水平向右（`direction: 'right'`）：引脚在左（指向电路内部），本体与文本向右延伸，标准 `rotation: 180`。
       * 垂直向上（`direction: 'up'`）：引脚在下（指向电路内部），本体与文本向上延伸，标准 `rotation: 90`。
       * 垂直向下（`direction: 'down'`）：引脚在上（指向电路内部），本体与文本向下延伸，标准 `rotation: 270`。
     * `SchCompiler` 内部会自动根据 `direction` 与 `portType` 计算标准旋转角度；若传入反向角度，编译器会自动矫正，杜绝导线穿身（wire piercing）与文本重叠。
   * 内置 `hideRedundantWireLabels()` 机制，自动隐藏导线自带的冗余标签。
5. **器件库防挂起安全机制（Project Library Priority & Modal Auto-Dismiss）**：
   * 嘉立创 EDA 在重复放置工程库已存在的器件时，会弹出 `<div id="noticeCompVUpdatedDlg">` 对话框，阻塞 API Promise 导致 60s 超时。
   * `SchCompiler` 内置 50ms DOM 自动应答监听器，并在 `resolveDevice` 中优先检索当前工程库（`eda.lib_LibrariesList.getProjectLibraryUuid()`），在创建时传入 `addIntoLibrary: false`，杜绝弹窗挂起。
6. **强制视觉自检闭环（Render & Verify）**：
   * 每次生成或修改原理图后，**必须**检查返回的 `results.screenshotBase64` 导出的 PNG 图像，并用 `view_file` 亲自审查：**无斜线、无意外红点短路（Accidental Junctions）、无文字重叠、无悬空引脚**。
7. **图框（TitleBlock Sheet）坐标范围铁律（严禁画在图框外）**：
   * **嘉立创原理图图框（Sheet）左下角永远位于 `(0, 0)`！**
   * 各标准图框范围与安全绘图区定义：
     * **A4 图框**：尺寸 `1170 × 825`，图框边界 `X ∈ [0, 1170], Y ∈ [0, 825]`（安全绘图区 `X ∈ [80, 1080], Y ∈ [120, 760]`）。
     * **A3 图框**：尺寸 `1652 × 1170`，图框边界 `X ∈ [0, 1652], Y ∈ [0, 1170]`（安全绘图区 `X ∈ [80, 1560], Y ∈ [120, 1100]`）。
     * **A2 图框**：尺寸 `2338 × 1652`，图框边界 `X ∈ [0, 2338], Y ∈ [0, 1652]`（安全绘图区 `X ∈ [100, 2220], Y ∈ [150, 1560]`）。
   * **严禁使用 `(3000, 3600)` 等大于图框宽高上限的坐标**，否则原理图元器件与导线必然画在图框外部空白处！
   * 复杂电路推荐设置 `pageSize: 'A2'`，所有模块基准原点 `origin` 严格规划在 **`X ∈ [250, 2050], Y ∈ [250, 1450]`** 图框安全区内，并将 `renderRegion` 设为 `{ minX: 0, minY: 0, maxX: 2338, maxY: 1652 }`，确保截图完整可见图框边框。
   * **必须使用嘉立创官方原生图框（`Drawing-Symbol_A2` / `cType === 'sheet'`），严禁私自手绘假边框或假标题文字**：
     * **严禁叠加手写标题文字**：原生图框已自动渲染工程名、原理图名、板名、图页名、页码与日期，**绝对禁止**调用 `sch_PrimitiveText.create` 或 `sch_PrimitiveRectangle.create` 额外绘制 `PROJECT:`、`TITLE:`、`SIZE:` 等冗余图元。
     * **图框尺寸强匹配（防默认 A4 残留）**：`createSchematicPage` 新建页默认自带 `Drawing-Symbol_A4`（`1170 × 825`）。清页检查 `sheet` 图元时，必须读取其 `Page Size` / `Size` 属性并与 `spec.pageSize` 比对；若不匹配（如期望 `A2` 实际为 `A4`）或坐标不在 `(0, 0)`，必须删除旧 `sheet` 后重新在 `(0, 0)` 加载对应官方原生图框（`A2`: `'6fd7efafc49e4f3896f12123eeccfba2'`，`A3`: `'0c5d0e47f9f04f14b0906112873b8a58'`，`A4`: `'bc676184ec9748d7b372ad543982403a'`）。**严禁向 `modifySchematicPageTitleBlock` 传入 `'Page Size'`、`Width`、`Height` 等非标键**，否则会破坏 `$xI1` 图框图元的 `Device`/`Symbol` 属性并触发 `[致命错误] : 保存失败`。多页工程生成完毕后，先比对当前顺序是否已一致，仅在顺序有变化时通过 `Promise.race` 超时保护调用 `await eda.dmt_Schematic.reorderSchematicPages(schUuid, orderedPageItems)`（**注意：① 第 2 参数必须传 `getCurrentSchematicAllSchematicPagesInfo()` 返回的完整 `ISchematicPageItem` 对象数组，传纯 UUID 字符串数组会返回 `false`；② V4.1.93 中若当前顺序已完全一致，直接调用会挂起不 resolve**）并等待约 `500ms`，保证原生 `@Page No` 页码严格递增。
     * **`sch_PrimitiveText.delete` 短路避坑**：`eda.sch_PrimitiveText.delete(ids)` 内部使用 `Array.prototype.every()`，批量传数组遇首项失败即中断！清理文本及其他残余图元时**必须逐个 ID 循环调用 `await eda.sch_PrimitiveText.delete(id)`**，并在保存前断言 `sch_PrimitiveText` 残留数为 `0`。
8. **高引脚数 BGA 性能与保存校验铁律（Pin Cache & Save Assertion）**：
   * **禁止在循环内重复调用 `getAllPinsByPrimitiveId`**：对于 200~409 脚的 BGA（如 `RV1126`、`LPDDR4`、`eMMC`），单次 `getAllPinsByPrimitiveId` 耗时可达数秒；处理 `ncPins` 或引脚映射时，**必须每个器件只调用 1 次并在内存中复用引脚列表**。
   * **强制校验 `await eda.sch_Document.save()` 返回值**：当画布存在属性损坏图元（如 `$3I1`）时，`save()` 不会抛出 JS 异常，而是返回 `false`。每次编译后必须断言 `saved === true`。
9. **主干轨长度与分支延伸铁律（Rail Length & Branches Auto-Extension）**：
   * 当 `rail.branches` 或 `rail.dividers` 存在时，主干轨长度必须覆盖最远分支（`maxBranchDist + 20`）。`SchCompiler` 会自动扩展 `totalLen`，禁止主干导线过短导致末端分支电容悬空在虚空中。
10. **反馈分压抽头节点铁律（Divider / branchesBefore Topology）**：
    * 芯片 FB 引脚是分压输入节点，下臂电阻必须在串联上臂电阻之前接入（使用 `branchesBefore`），严禁将下臂电阻连接在串联电阻之后导致下臂电阻挂在 VOUT 上。
11. **芯片真实引脚朝向与坐标审查铁律（Symbol Pin Side Inspection）**：
    * 在编写 `direction` 和 `jog` 之前，必须先通过 `getAllPinsByPrimitiveId` 探测器件真实左右引脚排布。左侧引脚必须向左（`-X`）发散，右侧引脚必须向右（`+X`）发散，严禁反向引线倒穿芯片。同侧引脚必须使用互斥的 `dx` 扇出通道，严禁垂直段共线重叠导致不同网络短路。
12. **定量防重叠几何间距预算铁律（Quantitative Anti-Overlap Clearance Budget）**：
    * 编写 `circuitSpec` 前必须按以下硬指标核算坐标，严禁凭感觉排布后再多轮返工：
      * **并联旁路电容水平间距**（`branches[].atDistance` 差值）：常规阻容 **`ΔX ≥ 70 mil`**；带耐压长文本（如 `22uF 10V`、`100nF 50V`）**`ΔX ≥ 85 mil`**。
      * **密集引脚 `NetPort` 排布**：`10 mil` 间距的芯片引脚严禁同 `X` 直接并排贴端口！必须奇偶交错 `stubLength`（如 `40 mil` / `125 mil`）或用 `jog` 拉开垂直间距 **`ΔY ≥ 22 mil`**。
      * **四面芯片（QFN/LQFP）上下垂直引脚扇出**：上下两侧 `10 mil` 间距引脚严禁直接挂载竖向（`up`/`down`）`NetPort`（竖向端口宽约 `24 mil`，并排必发生横向重叠且竖排文字难读）！必须按引脚中心线**左右中分**，先垂直引出阶梯高度（内侧高、外侧低，步进 **`ΔY ≥ 32 mil`**），再向左右两侧水平折出挂载水平 `NetPort`（`direction: 'left' | 'right'`）。
      * **相邻模块对向端口间距**：左右相对的两个 `NetPort` / `Flag` 引脚坐标间距 **`ΔX ≥ 150 mil`**（单个端口箭头+网络名延伸约 `65~95 mil`）。
      * **模块间安全走廊（Gutter）**：相邻模块外包络（含扇出导线与端口文字）水平与垂直净距 **`≥ 120 mil`**。
      * **A2 原生标题栏禁布区**：严禁任何器件、导线或文字落入右下角 **`X ∈ [1740, 2338], Y ∈ [0, 240]`** 区域。
13. **`jog.preferVertical` 与特殊符号防穿身铁律（Anti-Piercing Rules）**：
    * **扇出拐弯优先轴**：左右两侧水平引脚**必须设 `preferVertical: false`**（先水平离开芯片引脚列，再垂直拐弯），并按由内向外递增 `|dx|`（步进 `20 mil`）分配独立垂直通道；上下两侧垂直引脚才允许 `preferVertical: true`。
    * **单引脚测试点（`TP*`）与异形连接器（`K*`/`J*`/`USB*`）**：标准测试点 `rotation: 0` 时引脚在左、圆环本体在右 `[pin.x + 2, pin.x + 30]`，必须设 `direction: 'left'`（或旋转 `180°` 后向右出线）；连接器出线方向必须严格依据 `pin.x` 相对器件中心 `comp.x` 的方位向外发散。
    * **全图接地与电源符号朝向唯一性**：**100% 的 `GND` 旗标必须垂直朝下（`rotation: 0`）**，**100% 的 `Power` 旗标必须垂直朝上（`rotation: 0`）**。水平引出的接地脚必须先水平延伸 `25~40 mil` 避开本体，再向下（`direction: 'down'`, `stubLength: 20~25`）接 `rotation: 0` 的 `GND`。
      * **`pinGroups` 垂直汇流排接 `Power` 旗标防穿横杠**：当多引脚汇流母线向下延伸并挂载 `Power` 旗标（`rotation: 0`，横杠位于引脚上方 `+Y`）时，严禁从正上方直插旗标引脚（触发 `[WIRE-PIERCES-FLAG]`）！必须在 `pinGroups` 中配置 `stubDx`（如 `±35~40 mil`）先水平错开母线，再接入电源旗标。
14. **多子部件 BGA 与幽灵叠件防御铁律（Multi-Part & Ghost Prevention）**：
    * 多子部件芯片（如 `RV1126` 的 `U1.1`~`U1.5`）必须使用各子部件唯一的 `id`（如 `U1_PART1`..`U1_PART5`）配合统一 `designator: 'U1'` 及 `subPartName`。
    * 严禁在正式图页使用 `clearPage: false` 叠加运行脚本；实时网表审计必须强校验**预期器件总数**与自动编号重复后缀（如 `*_PU1`），杜绝同坐标隐形叠件导致 BOM 翻倍。
15. **器件选型“三合一”预检与多会话防污染铁律（Component & Session Hygiene）**：
    * **选型三合一**：凡入板器件（`addIntoPcb !== false`）必须同时确认：① 绑定真实 PCB 封装（严禁选用无封装纯符号）；② 耐压/额定电流匹配电源轨（如 `24V` 轨电容 `≥ 50V`、PPTC `≥ 36V`）；③ 外围关键阻容符合芯片手册（如晶振输出串联阻尼 `22Ω` 而非 `1MΩ`、LPDDR4 `ZQ = 240Ω 1%`）。
    * **会话隔离**：严禁在打开正式工程的客户端会话中运行 `examples/test-declarative-circuit.js` 等测试脚本；当桌面端 `lceda-pro` 保存云端工程后，提醒用户切勿在网页端 `pro.lceda.cn` 未刷新的旧缓存标签页按 `Ctrl+S` 反向覆盖。
16. **绘图前「图纸容量预核算与超限强制拆页」铁律（Pre-Layout Capacity & Mandatory Page-Splitting）**：
    * **严禁边写坐标边硬塞**！在确定图页数量与 `origin` 之前，必须先统计每页实体 BOM 器件数与各模块外包络面积 `W × H`（可离线调用 `SchCompiler.estimateCapacity(circuitSpec)` 自动核算）：
      | 图幅 | 物理尺寸 (mil) | 右下角标题栏禁布区 | 单页实体器件舒适上限 (硬红线) | 单页模块上限 |
      | :--- | :--- | :--- | :--- | :--- |
      | **A4** | `1170 × 825` | `X ∈ [580, 1170], Y ∈ [0, 240]` | **`≤ 12` 个**（红线 `15`） | `1 ~ 2` 个 |
      | **A3** | `1652 × 1170` | `X ∈ [1060, 1652], Y ∈ [0, 240]` | **`≤ 25` 个**（红线 `30`） | `2 ~ 4` 个 |
      | **A2** | `2338 × 1652` | `X ∈ [1740, 2338], Y ∈ [0, 240]` | **`≤ 45` 个**（红线 `50`） | `4 ~ 6` 个 |
    * **典型模块包络速算基准**：
      * 四面出线大芯片（如 68 脚 QFN 含阶梯端口）：`W ≈ 芯片宽 + 2 × (最大水平 stub + 95)`，`H ≈ 芯片高 + 2 × (最大垂直 stub + 95)`（通常约 `750 × 850 mil`）；
      * 单路 DCDC Buck 功率级（含输入/输出电容、电感、反馈）：约 `650 × 380 mil`；
      * 单路 LDO / 去耦滤波组（4 颗并联电容）：约 `420 × 180 mil`。
    * **超限强制拆页触发器（满足任一即必须在动笔前拆分为 2 页，用跨页 `NetPort` 互联）**：
      1. 单页预计实体器件数超过上表红线（例如 PMIC 主控 + 5 路 Buck + 6 路 LDO + 输入去耦共 71 个器件 > 50，**必须拆分为 `02A_PMIC_Core_Control` 与 `02B_PMIC_Power_Outputs` 两页**）；
      2. 所有模块外包络面积之和 **`∑(W_i × H_i) > 50% × 图框净可用面积`**；
      3. 网格试排后任意模块包络间距 `< 120 mil`，或落入右下角标题栏禁布区及四周边距（`< 80 mil`）。

---

## 三、 嘉立创 EDA V4.1.93 核心 API 速查表（禁止盲目试探）

所有工程与图页管理、图元创建与渲染必须直接使用经验证的确定性 API，严禁在运行时盲目试探不存在的 API：

| 功能分类 | 核心 API 签名 | 关键说明与避坑点 |
| :--- | :--- | :--- |
| **工程创建与打开** | `eda.dmt_Project.createProject(name, code, ...)` | 创建项目，返回 `projUuid` |
| | `eda.dmt_Project.openProject(projUuid)` | 打开项目 |
| | `eda.dmt_Project.getCurrentProjectInfo()` | 获取当前项目信息及所有板卡/原理图 |
| **板卡管理** | `eda.dmt_Board.createBoard()` | 创建板卡（默认包含原理图与PCB） |
| | `eda.dmt_Board.getAllBoardsInfo()` | 获取工程内所有板卡信息 |
| **图页管理** | `eda.dmt_Schematic.createSchematicPage(schUuid)` | 在指定原理图下创建新图页，返回 `pageUuid`，新图页默认自带合法图框 |
| | `eda.dmt_Schematic.modifySchematicPageName(pageUuid, name)` | 重命名原理图页 |
| | `eda.dmt_Schematic.getCurrentSchematicPageInfo()` | 获取当前激活图页的详细信息（包含 titleBlockData） |
| | `eda.dmt_Schematic.getCurrentSchematicAllSchematicPagesInfo()` | 获取当前原理图下所有图页列表 |
| | `eda.dmt_Schematic.reorderSchematicPages(schUuid, pageItemsArray)` | 重排图页顺序（**第 2 参数必须传 `ISchematicPageItem` 对象数组而非纯 UUID 数组**），使原生标题栏 `@Page No` 页码严格按序递增 |
| | `eda.dmt_Schematic.deleteSchematicPage(pageUuid)` | 删除无用图页 |
| **原生图框挂载与校验** | `await eda.dmt_Schematic.modifySchematicPageTitleBlock(true)` + 加载 `Drawing-Symbol_A2` (`6fd7efafc49e4f3896f12123eeccfba2`) 于 `(0, 0)` | **严禁向 `modifySchematicPageTitleBlock` 传入非标尺寸键值**；若已有 `sheet` 的 `Page Size` 与 `spec.pageSize` 不一致（如新建页默认 `A4`），必须先删旧 `sheet` 再挂载目标尺寸图框 |
| **器件查找与解析** | `eda.lib_Device.get(uuid)` | **按精确 UUID 直接获取器件定义**（最稳定、无弹窗、确定性最高） |
| | `eda.lib_Device.getByLcscIds([lcscId])` | 按立创商城编号获取器件定义（单次可查多个） |
| | `eda.lib_Device.search(keyword, libUuid)` | 模糊搜索器件库（优先传入工程库 UUID 避免版本冲突弹窗） |
| **编辑器聚焦与实景截图** | `(await eda.dmt_EditorControl.getSplitScreenTree()).tabs` + `activateDocument(tabId)` | 优先复用已打开标签的 `tabId`（`<pageUuid>@<projUuid>`），避免对已打开页重复调用 `openDocument` 触发超时 |
| | `eda.dmt_EditorControl.zoomToRegion(-30, 2368, 1682, -30)` + `getCurrentRenderedAreaImage()` | 笛卡尔参数顺序为 `(left, right, top, bottom[, tabId])` 且 **`top > bottom`**；严禁调用无参 `zoomToAllPrimitives()` |
| **器件、引脚与包围盒** | `eda.sch_PrimitiveComponent.create(dev, x, y, subPartName, rot, mirror, addBom, addPcb)` | 放置原理图器件或子部件 |
| | `eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(primId)` | 获取器件全部引脚的绝对坐标与属性 |
| | `eda.sch_Primitive.getPrimitivesBBox(primIds)` | 获取一组非图框图元的真实几何包围盒 `{ minX, minY, maxX, maxY }` |
| | `eda.sch_PrimitiveComponent.createNetPort(portType, net, x, y, rot, false)` | 创建网络端口 (IN/OUT/BI) |
| | `eda.sch_PrimitiveComponent.createNetFlag(type, net, x, y, rot, false)` | 创建电源/接地旗标（第 1 参数 `type` 为 `'Power'` 或 `'Ground'`，第 2 参数为 `net`） |
| **正交导线与文本清理** | `eda.sch_PrimitiveWire.create(lines, net)` | 创建正交导线段 `[[x1,y1,x2,y2], ...]` |
| | `for (const id of ids) await eda.sch_PrimitiveText.delete(id)` | 逐个删除文本图元（传数组会因内部 `every()` 首项 `false` 短路失败） |
| **区域截图渲染** | `eda.sch_Document.renderRegion({ projectId, schematicName, pageName, region: { minX, minY, maxX, maxY }, width, format: 'png' })` | 渲染指定区域高清电路截图（**注意：不渲染原生 `sheet` 红框与标题栏**） |

---

## 四、 抽象原理图组件化拓扑模型 (Mental Model)

在编写声明式 `circuitSpec` 时，按功能模块分块构建抽象电路：

```text
              VCC (Power Flag)
                 │
 (供电轨) ───────┴──────┬───────────┐ (jog 向上扇出，避开相邻引脚)
 direction:'right'      │           │
                      [C_DEC]     [Pin 7: VCC]
                       10uF         │
                        │       [ U_MAIN: 核心芯片/模块 ]
                        ▼           │
                      ╶─── GND    [Pin 6: OUT]
                                    │
 (输出轨) ──────────────┬───────────┘ (jog 向下扇出)
 direction:'right'      │
                      [L_FILTER] (串联器件 series)
                        │
                     (滤波轨) ──────┬──────────────┬──────── VOUT (Flag)
                                    │              │
                                  [C_OUT]        [R_TOP] (分压上臂)
                                   22uF            │
                                    │              ├──── [FB] Port (抽头端口)
                                    ▼              │
                                  ╶─── GND       [R_BOT] (分压下臂)
                                                   │
                                                   ▼
                                                 ╶─── GND
```

1. **核心芯片定位（`primaryComponents`）**：芯片位于模块基准原点 `origin: { x, y }`。
2. **多路走线扇出折线（`rails[].jog`）**：从引脚横向引出 `dx`，再纵向拐弯 `dy`，高度分层，避开相邻并排引线。
3. **主干电源轨与串联器件（`rails[].series`）**：沿走线方向串入二端器件（如串联滤波电感、电阻、隔直电容）。
4. **并联滤波旁路支路（`rails[].branches`）**：沿主干轨指定距离打 T 型节点，垂直挂接去耦电容并直达 `GND`。
5. **反馈分压网络（`rails[].divider`）**：自动生成分压上臂电阻 -> 中间抽头端口 -> 分压下臂电阻 -> `GND`。
6. **接地与端口（`groundPins` / `rail.port` / `rail.flag`）**：符号、标号与端口均由编译器自动对接和对齐。
7. **未连接引脚声明（`ncPins`）**：机械引脚或悬空引脚声明为 `ncPins`，自动添加打叉 NC 符号，防止 DRC 报未连接悬空引脚。

---

## 五、 抽象声明式 DSL Schema 规范 (`circuitSpec`)

```javascript
const circuitSpec = {
  name: 'Declarative_Schematic_Example',
  pageSize: 'A2', // 'A4' | 'A3' | 'A2', 默认 'A2'
  renderRegion: { minX: 0, minY: 0, maxX: 2338, maxY: 1652 },
  renderWidth: 2000,
  modules: [
    {
      name: 'Power_Supply_Module',
      origin: { x: 500, y: 800 },

      // 1. 核心器件
      primaryComponents: [
        {
          id: 'U1',
          keyword: 'CHIP_PART_NUMBER', // 库检索关键词 (优先工程库)
          lcsc: 'C123456',              // 建议提供确切 LCSC 编号
          name: 'CHIP_NAME',
          offset: { x: 0, y: 0 },
          rotation: 0,
          labelOffsets: {
            designator: { dx: 15, dy: 5 },
            name: { dx: 15, dy: 0 }
          }
        }
      ],

      // 2. 引脚主干轨与扇出拓扑
      rails: [
        // 供电输入轨 (并联去耦电容)
        {
          name: 'VCC_INPUT_RAIL',
          from: { comp: 'U1', pin: '1' },
          direction: 'left',
          jog: { dx: -60, dy: 50 },
          length: 150,
          flag: { type: 'Power', net: 'VCC_3V3', rotation: 0 },
          branches: [
            {
              atDistance: 50,
              component: { id: 'C1', keyword: '0603_CAP', value: '10uF', rotation: 90 },
              branchLength: 40,
              groundStub: 25
            }
          ]
        },

        // 信号输出轨 (串联电阻后输出 NetPort)
        {
          name: 'SIG_OUT_RAIL',
          from: { comp: 'U1', pin: '2' },
          direction: 'right',
          length: 100,
          series: [
            { component: { id: 'R1', keyword: '0603_RES', value: '22Ω', rotation: 0 }, wireLength: 30 }
          ],
          port: { portType: 'OUT', net: 'TX_DATA', direction: 'right' }
        }
      ],

      // 3. 直连接地引脚
      groundPins: [
        { comp: 'U1', pin: 'GND_PIN', direction: 'down', stubLength: 25, rotation: 0 }
      ],

      // 4. 未连接引脚 (自动加 NC 符号)
      ncPins: [
        { comp: 'U1', pin: 'NC_PIN' }
      ]
    }
  ]
};
```

---

## 六、 编译与执行范式 (Code Execution)

```javascript
import { LcedaBridge } from '../src/bridge/lceda-bridge.js';
import { SchCompiler } from '../src/compiler/sch-compiler.js';
import fs from 'fs';

const bridge = new LcedaBridge();
const session = await bridge.getActiveSession();

// 1. 编译为可执行 JavaScript
const compiledJs = SchCompiler.compileToJs(circuitSpec);

// 2. 注入 EasyEDA 会话执行
const res = await bridge.invoke(session.sessionId, compiledJs);

if (!res.ok || !res.value?.ok) {
  console.error('原理图生成失败:', res.value?.error || res.error);
  process.exit(1);
}

const r = res.value.results;
console.log(`原理图生成成功! 器件数: ${Object.keys(r.components).length}, 导线条数: ${r.wires.length}`);

// 3. 闭环截图自检
if (r.screenshotBase64) {
  fs.writeFileSync('test/output-schematic.png', Buffer.from(r.screenshotBase64, 'base64'));
}
```

---

## 七、 视觉审查清单 (QA Checklist)

生成截图后，使用 `view_file` 检查导出的原理图图像：
1. **电源/接地旗标方向**：
   * 所有电源符号（`VCC`, `VIN`, `5V` 等）必须垂直向上（`rotation: 0`）。
   * **所有 `GND` 旗标必须 100% 垂直朝下（`rotation: 0`）**，严禁出现 `90° / 180° / 270°` 横躺或倒立接地符号；水平引脚须先横向引出再折向下接 `GND`。
2. **走线间隙与文字防重叠**：
   * 同侧并排引脚必须通过 `jog` 错开 Y 轴高度。
   * 导线拐弯与器件之间必须满足第 12 条定量间距预算，严禁文本重叠或侵入右下角标题栏。
3. **零意外短路（Zero Accidental Junctions）**：
   * 导线十字交叉处绝不能出现意外连接红点。
4. **整页缩略图 vs 1:1 模块切片职责分离**：
   * A2 整页渲染图（`2400px` 宽，约 `1 px/mil`）仅用于检查宏观布局与右下角标题栏避让，**不可作为无重叠/无断线的最终依据**；终审必须逐张查看 `width: 1600`（约 `3~5 px/mil`）的模块特写切片。
5. **原生图框尺寸与零冗余文本实景核验（弥补 `renderRegion` 盲区）**：
   * `eda.sch_Document.renderRegion` 不会渲染原生 `sheet` 红框与标题栏表格！因此终审必须同时校验：① `getCurrentSchematicPageInfo().titleBlockData['Page Size'].value === spec.pageSize`；② 画布 `sch_PrimitiveText` 冗余标题文本数为 `0`；③ 非图框图元的真实包围盒 `eda.sch_Primitive.getPrimitivesBBox` 完全落在安全区内且不侵入右下角标题栏禁布区；④ 先通过 `(await eda.dmt_EditorControl.getSplitScreenTree()).tabs` 查找已打开标签的 `tabId`（避免对已打开标签重复调用 `openDocument` 触发 3s 超时与旧画布缓存）并调用 `activateDocument(tabId)` + `zoomToAllPrimitives(tabId)`（**严禁传 `undefined`/空参，否则会将相机缩放置为异常黑屏**）+ `getCurrentRenderedAreaImage()` 抽检含红色图框与标题栏的完整编辑器实景图，确认无任何图元溢出红框或压住标题栏。
   * **注意后台窗口 WebGL 帧缓存滞后**：当嘉立创桌面窗口处于最小化或被其他窗口完全遮挡时，Chromium 会暂停后台标签的 WebGL 交换链重绘，导致 `getCurrentRenderedAreaImage()` 可能返回切换前的旧相机帧；此时应以 ①~③ 的确定性 API 数据断言为主判据，或在前台激活对应标签后再采集视口实景图。

---

## 八、 双重硬质验证门禁（Mandatory Two-Gate Verification）

严禁仅靠审查静态 DSL 伪装已完成真实性验核！在任何原理图修改完成后，必须无条件执行并通过以下两道刚性检验门禁：

### Gate 1 — 真实 EasyEDA 电气网表与几何图元闭环验核 (`verify-live-netlist.js`)

运行 `node src/rv1126-debug/verify-live-netlist.js`，通过 `eda.sch_Netlist.getNetlist()` 提取真实工程电气网表，并结合画布导线几何拓扑（Union-Find 连通性分析）实现 **0 错误（0 Failures）** 强制断言：
1. **0 悬空引脚（Zero Dangling Passive Pins）**：所有无源阻容感器件（`R*`, `C*`, `L*`, `F*`, `Y*`, `LED*`, `KEY*`, `TP*`, `H*`, `K*`）以及非 NC 芯片引脚，物理引脚必须接触有效导线端点/T型节点/端口/旗标，且在电气网表中必须连接至至少 2 个器件焊盘（有效多引脚网络），严禁出现孤立单引脚网络（`Single-pin net`，即引脚悬空）！
2. **0 意外电气短路（Zero Unintended Net Shorts）**：同一连通导线图元分量绝不能接触两个不同名称的 NetPort 或 NetFlag（如 5V `USB_VBUS`、`USB_OTG0_DP`、`USB_OTG0_DM`、`GND`、`VCC5V0_SYS`、`VCC3V3_SYS` 必须严格属于互斥互不连通的分量），且同一侧引线折线（jog）严禁共用同一垂直通道坐标导致共线重叠短路。
3. **0 导线倒穿芯片本体（Zero Wire-Through-Body Penetrations）**：器件引脚出线必须向芯片外侧发散，严禁横穿芯片本体包围盒（`[minPinX + 5 .. maxPinX - 5, minPinY + 5 .. maxPinY - 5]`）造成引脚反插穿身与重叠。

### Gate 2 — 1:1 高分辨率模块特写视觉审查门禁 (`render-module-crops.js`)

运行 `node src/rv1126-debug/render-module-crops.js`，通过 `eda.sch_Document.renderRegion` 将各图页中的所有独立功能模块以高分辨率（width: 1600）裁剪并导出到 `test/crops/pageXX-<module>.png`。
审查员或 AI Worker 必须逐一调用 `read_file` 检查每一个模块特写截图，确保 100% 确认：无悬空接头、无倒穿本体导线、无异常红点交叉并接、无元器件文字重叠碰撞！

