# EDA-Skills Monorepo：嘉立创 EDA 专业版「原理图」与「PCB Layout」双域解耦工程

面向 AI Coding Agent 打造的嘉立创 EDA 专业版（EasyEDA Pro）自动化硬件研发 Monorepo。为彻底杜绝原理图与 PCB 布局布线规则、编译器及测试产物互相串扰，仓库内部严格二分为 **`schematic/`（声明式原理图域）** 与 **`pcb-layout/`（PCB 布局与高速 BGA/DDR 布线域）**，仅共享最底层 `2.6 KB` 的桌面客户端 RPC 通信桥 **`packages/bridge/`**。

---

## 目录架构（严格二分，零跨界引用）

```text
EDA-Skills/
├── AGENTS.md                                      # 根级最小公共红线与双域分流守则
├── package.json                                   # 严格按 sch:* 与 pcb:* 隔离的命令入口
│
├── .agents/skills/                                # 对称按需加载（Progressive Disclosure）的两大独立 Skill
│   ├── eda-declarative-schematic/                 # 【原理图 Skill】声明式 DSL、防重叠预算、容量预检与网表门禁
│   │   └── SKILL.md
│   └── lpddr4-pcb-routing/                        # 【高速 BGA/DDR PCB Skill】同心圆弧流线、PDN 去耦与 12 域飞行时间审计
│       ├── SKILL.md
│       ├── references/lpddr4-empirical-laws.md
│       └── scripts/                               # audit-ddr-v4126, render-solo-preview, check-live-ddr-drc, continuous-bus-primitives...
│
├── packages/bridge/                               # 【唯一共享底座】零业务逻辑的桌面端 RPC 桥接器
│   ├── index.js
│   └── lceda-bridge.js
│
├── schematic/                                     # 【域 1：纯原理图（0 PCB 依赖）】
│   ├── AGENTS.md                                  # 原理图域专属规则
│   ├── index.js                                   # 导出 { SchCompiler, SchRouter, LcedaBridge }
│   ├── compiler/sch-compiler.js                   # 声明式原理图编译器 + estimateCapacity 容量预检
│   ├── layout/sch-router.js                       # 曼哈顿正交避障连线器
│   ├── scripts/                                   # audit-all-nets.js / audit-spec.js / verify-live-netlist.js / render-module-crops.js
│   ├── examples/                                  # AMS1117 / MP9943 / PWM 单电路示例
│   ├── projects/rv1126-minimal/                   # RV1126 8 页原理图 DSL 源码与 probed-pinmaps.json
│   └── test/                                      # 原理图整页渲染与 crops/ 模块特写切片
│
├── pcb-layout/                                    # 【域 2：纯 PCB Layout（0 原理图编译器依赖）】
│   ├── AGENTS.md                                  # PCB / 高速 BGA / DDR 专属物理与多 Agent 规则
│   ├── index.js                                   # 导出 { PcbCompiler, PcbRouter, LcedaBridge }
│   ├── compiler/                                  # pcb-compiler.js + pcb-router.js（通用 6L 布局布线）
│   ├── scripts/verify-live-pcb.js                 # 整板实机 PCB 审计
│   ├── projects/rv1126-minimal/                   # RV1126 整板 PCB 与历史 DDR 路由实验脚本
│   └── test/                                      # PCB 渲染图、crops/ 切片与 DDR 独立测试板沙盒
│
└── easyeda-client-cli/                            # 底层桌面客户端桥接协议文档与子模块
```

---

## 常用命令（按 `sch:*` 与 `pcb:*` 彻底隔离）

### 1. 原理图域 (`sch:*`)
```bash
# 离线检查原理图 DSL 容量包络与跨页网络拓扑（无需连接客户端）
npm run sch:audit
npm run sch:audit-spec -- schematic/projects/rv1126-minimal/page04-rv1126-ddr-lpddr4.js

# 实机电气网表 + Union-Find 几何连通性与原生图框审计（只读）
npm run sch:verify

# 导出 1:1 高清功能模块切片至 schematic/test/crops/
npm run sch:crops

# 编译生成 RV1126 全页 / 单页原理图
npm run sch:rv1126:build
npm run sch:rv1126:page -- 02a
```

### 2. PCB Layout 与高速 DDR 域 (`pcb:*`)
```bash
# Phase-0 BGA 动态层容量预计算 / 8 层 DDR Patch 离线全检（10 项物理 DRC + 12/12 飞行时间）
npm run pcb:ddr:audit -- capacity <baseline.json>
npm run pcb:ddr:audit -- pcb --baseline <baseline.json> <ddr-patch.json> --timing-mode eff

# < 0.4s 零依赖高对比度单层矢量放大预览（自动归档 history/ 快照）
npm run pcb:ddr:preview -- <baseline.json> <ddr-patch.json> <outDir>

# 实机 8 层原生 DRC + 电源球扇出全检 & 无标记干净单层 PNG 导出
npm run pcb:ddr:drc-live
npm run pcb:ddr:export-solo -- <outDir> --layers 16,19,2,1

# RV1126 6 层整板通用 PCB 构建与校验
npm run pcb:rv1126:build
npm run pcb:rv1126:verify
```
