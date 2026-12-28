# Schematic Domain Rules (`schematic/`)

1. **强制遵循声明式原理图技能规范**：在 `schematic/` 下编写、修改或审查任何嘉立创 EDA 原理图代码前，必须完整阅读并严格遵守 [`../.agents/skills/eda-declarative-schematic/SKILL.md`](../.agents/skills/eda-declarative-schematic/SKILL.md) 中的笛卡尔坐标系铁律（`+Y` 向上，`GND` 旗标 100% `rotation: 0` 垂直朝下）、定量防重叠间距预算表与双重硬质验证门禁，**严禁让大模型直接手算底层导线像素坐标**。
2. **纯原理图域边界（零 PCB 耦合）**：本目录仅依赖 [`./compiler/sch-compiler.js`](./compiler/sch-compiler.js)、[`./layout/sch-router.js`](./layout/sch-router.js) 与共享桥接器 [`../packages/bridge/lceda-bridge.js`](../packages/bridge/lceda-bridge.js)。严禁在原理图脚本或测试中引用 `pcb-layout/`，亦严禁调用任何 `eda.pcb_*` 接口。
3. **容量预检与原生图框零叠字硬门禁**：
   - 新增或重构原理图页前，必须先运行 `SchCompiler.estimateCapacity`（如 `npm run sch:audit`）确认单页 BOM 器件数与包络面积占比未超红线（超限强制拆页并用 `NetPort` 跨页互联）；
   - 实机编译后必须运行双重门禁：`npm run sch:verify`（`verify-live-netlist.js`：确认挂载匹配的官方原生图框如 `Drawing-Symbol_A2`、`sch_PrimitiveText` 冗余文本数为 `0`、`0` 悬空单端引脚、`0` 意外短路、`0` 导线倒穿本体、无图元侵入右下角标题栏禁布区）+ `npm run sch:crops`（`render-module-crops.js`：`1:1` 高清模块特写切片视觉核验）。
4. **测试产物路径**：所有原理图整页渲染图与局部切片统一输出至 `schematic/test/` 与 `schematic/test/crops/`，严禁写入 `pcb-layout/` 或仓库根目录。
