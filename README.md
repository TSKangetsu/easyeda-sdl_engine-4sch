# EDA-Skills: 嘉立创EDA专业版声明式原理图与 PCB 引擎

面向 AI Coding Agent（Claude Code / Antigravity / Cursor / OpenCode）打造的**嘉立创EDA专业版（EasyEDA Pro）声明式布局与正交连线框架**（覆盖原理图 7 页生成审计与 6 层 PCB 自动布局布线闭环）。

> **AI Agent 提示词入口**：请直接阅读并遵循 [SKILL.md](./SKILL.md)。

## 核心目录结构

- [SKILL.md](./SKILL.md) — **AI Agent 专用系统提示词与工作流规范**（坐标系铁律、DSL Schema、引脚探测、视觉自检闭环）
- [src/index.js](./src/index.js) — 框架公共导出入口（`LcedaBridge`, `SchCompiler`, `PcbCompiler`, `SchRouter`）
- [src/bridge/lceda-bridge.js](./src/bridge/lceda-bridge.js) — 本地 CLI 桥接器（封装 `lceda-pro` 会话管理与脚本安全注入）
- [src/compiler/sch-compiler.js](./src/compiler/sch-compiler.js) — 声明式原理图编译器（主干轨、T型旁路分支、正交导线、去重标签、区域渲染）
- [src/compiler/pcb-compiler.js](./src/compiler/pcb-compiler.js) — 声明式 PCB 辅助编译器（单位换算、SVG-Y 边框构造、最优旋转角度寻优与 0 碰撞封装包围盒求解器）
- [src/layout/router.js](./src/layout/router.js) — 严格正交曼哈顿导线路由器
- [src/rv1126-debug/](./src/rv1126-debug/) — **RV1126 最小系统调试板（7 页工程级原理图 + 6 层 PCB 参考实现与审计套件）**
  - `page01-power-prereg.js`, `page02-pmic-rk809.js`, `page02b-pmic-outputs.js`, `page03-rv1126-sys-pmu.js` ~ `page06-debug-interfaces-tp.js` — 7 页声明式原理图源码（Pre-Reg、RK809-2 PMIC Core/Outputs 双页拆分、RV1126 SYS/PMU、LPDDR4、eMMC/Boot、Debug/TP）
  - `probed-pinmaps.json` — 芯片与器件引脚坐标/属性静态快照
  - `generate-all-6-pages.js` / `generate-one-page.js` — 整板 7 页批量编译重排与单页增量重绘工具
  - `verify-live-netlist.js` — 实时网表连通性、单端悬空、跨网短路、原生图框容量与几何穿透审计门禁
  - `generate-pcb.js` / `verify-live-pcb.js` — 6 层 RV1126 PCB 分区布局、作业式自动布线、多层覆铜与 DRC 零错误审计门禁
  - `audit-all-nets.js` — 离线 DSL 容量预核算（`SchCompiler.estimateCapacity`）与跨页网络拓扑检查脚本
  - `render-module-crops.js` — 按功能模块自动导出高清局部复核切片（输出至 `test/crops/`）
- [examples/test-declarative-circuit.js](./examples/test-declarative-circuit.js) — 最小端到端示例（AMS1117-3.3 稳压滤波电路自动绘制与渲染图导出）

## 常用命令

确保嘉立创EDA专业版桌面客户端（V4.1.70+）已打开对应工程后执行：

```bash
# 运行实时原理图网表与几何碰撞审计（只读校验）
npm test

# 离线检查 7 页 RV1126 DSL 容量包络与网络拓扑（无需连接客户端）
npm run audit:offline

# 重新编译生成 RV1126 全部 7 页原理图 / 单页原理图（支持 01, 02a, 02b, 03..06）
npm run rv1126:build
npm run rv1126:page -- 02a

# 导出全部模块高清局部切片至 test/crops/
npm run rv1126:crops

# 生成 RV1126 6 层 PCB 并执行实时 PCB 物理/飞线/DRC 审计
npm run pcb:build
npm run pcb:verify

# 在独立测试工程中运行 AMS1117 最小示例（注意：请勿在正式工程会话下运行）
npm run example:ams1117
```

