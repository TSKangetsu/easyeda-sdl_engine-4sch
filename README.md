# EDA-Skills Monorepo：嘉立创 EDA 专业版「原理图」与「PCB Layout」通用双域引擎

面向 AI Coding Agent 打造的与具体板卡解耦的嘉立创 EDA 专业版（EasyEDA Pro）通用研发框架。仓库内部严格二分为 **`schematic/`（声明式原理图域）** 与 **`pcb-layout/`（PCB 布局与高速 BGA/DDR 布线域）**，仅共享最底层 `2.6 KB` 的桌面客户端 RPC 通信桥 **`packages/bridge/`**，不包含特定工程业务代码。

---

## 目录架构（纯通用引擎与双域隔离）

```text
EDA-Skills/
├── AGENTS.md                                      # 根级最小公共红线与双域分流守则
├── package.json                                   # 严格按 sch:* 与 pcb:* 隔离的通用命令入口
│
├── .agents/skills/                                # 对称按需加载的两大独立通用 Skill
│   ├── eda-declarative-schematic/                 # 【原理图 Skill】声明式 DSL、防重叠预算、容量预检与网表门禁
│   │   └── SKILL.md
│   └── lpddr4-pcb-routing/                        # 【高速 BGA/DDR PCB Skill】连续同心圆弧求解、PDN 去耦与 12 域飞行时间审计
│       ├── SKILL.md
│       ├── references/lpddr4-empirical-laws.md
│       └── scripts/                               # audit-ddr-v4126, render-solo-preview, check-live-ddr-drc, continuous-bus-primitives...
│
├── packages/bridge/                               # 【唯一共享底座】零业务逻辑的桌面端 RPC 桥接器
│   ├── index.js
│   └── lceda-bridge.js
│
├── schematic/                                     # 【域 1：纯通用原理图引擎（0 PCB 依赖）】
│   ├── AGENTS.md                                  # 原理图域专属规则
│   ├── index.js                                   # 导出 { SchCompiler, SchRouter, LcedaBridge }
│   ├── compiler/sch-compiler.js                   # 声明式原理图编译器 + estimateCapacity 容量预检
│   ├── layout/sch-router.js                       # 曼哈顿正交避障连线器
│   ├── scripts/                                   # audit-all-nets.js / audit-spec.js / verify-live-netlist.js / render-module-crops.js
│   └── examples/                                  # 最小单模块电路示例
│
├── pcb-layout/                                    # 【域 2：纯通用 PCB Layout 引擎（0 原理图编译器依赖）】
│   ├── AGENTS.md                                  # PCB / 高速 BGA / DDR 专属物理与多 Agent 规则
│   ├── index.js                                   # 导出 { PcbCompiler, PcbRouter, LcedaBridge }
│   ├── compiler/                                  # pcb-compiler.js + pcb-router.js
│   └── scripts/verify-live-pcb.js                 # 实机 PCB 连通与 DRC 校验器
│
└── easyeda-client-cli/                            # 底层桌面客户端桥接协议文档与子模块
```

---

## 常用通用命令

```bash
# 原理图域：容量预检自测 / 指定原理图 DSL 离线审计 / 实机网表校验 / 模块切片导出
npm run audit:offline
npm run sch:audit -- <page01.js> [page02.js ...]
npm run sch:verify
npm run sch:crops -- <spec.js|dir>

# PCB 与高速 DDR 域：Phase-0 容量预计算 / 离线 Patch 全检 / <0.4s 矢量放大预览 / 实机 8L DRC & 干净单层导出
npm run pcb:ddr:audit -- capacity <baseline.json>
npm run pcb:ddr:audit -- pcb --baseline <baseline.json> <ddr-patch.json> --timing-mode eff
npm run pcb:ddr:preview -- <baseline.json> <ddr-patch.json> <outDir>
npm run pcb:ddr:drc-live
npm run pcb:ddr:export-solo -- <outDir> --layers 16,19,2,1
```
