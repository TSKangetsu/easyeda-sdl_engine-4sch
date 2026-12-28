# EDA-Skills Monorepo Workspace Rules（原理图与 PCB 严格二分）

1. **双域彻底物理隔离（严禁原理图与 PCB 串台）**：
   - **原理图任务（Schematic）**：仅在 [`schematic/`](./schematic/) 域内工作，动笔前必须完整阅读 [`schematic/AGENTS.md`](./schematic/AGENTS.md) 与 [`.agents/skills/eda-declarative-schematic/SKILL.md`](./.agents/skills/eda-declarative-schematic/SKILL.md)；严禁引用或修改 [`pcb-layout/`](./pcb-layout/) 下的任何文件，严禁擅自调用 `eda.pcb_Document.importChanges`。
   - **PCB 布局布线任务（PCB Layout / 高速 BGA & DDR）**：仅在 [`pcb-layout/`](./pcb-layout/) 域内工作，动笔前必须完整阅读 [`pcb-layout/AGENTS.md`](./pcb-layout/AGENTS.md)（高速 BGA/DDR 任务同时必读 [`.agents/skills/lpddr4-pcb-routing/SKILL.md`](./.agents/skills/lpddr4-pcb-routing/SKILL.md)）；严禁引用 `schematic/compiler/` 或擅自改动正式工程原理图（隔离测试板的合法 `DQ` 引脚换序仅限作用于克隆出的隔离测试板 `newBoard !== Board1`）。
   - **唯一共享通信层**：[`packages/bridge/lceda-bridge.js`](./packages/bridge/lceda-bridge.js) 仅负责嘉立创 EDA 桌面客户端 RPC 通信，严禁在 `packages/bridge/` 中塞入任何原理图或 PCB 业务逻辑。
2. **禁止污染正式工程会话**：当嘉立创 EDA 客户端当前打开的是正式硬件工程（如 `RV1126最小系统调试板`）时，严禁运行 `schematic/examples/test-declarative-circuit.js` 创建临时原理图页，亦严禁直接修改正式 `Board1` 或原始参考板 `PCB`（PCB 实验必须先克隆独立板卡并硬断言 UUID 不等于原板）。
3. **禁止未经授权跨界同步 `importChanges`**：仅在用户明确下达“从原理图更新/导入正式 PCB”指令时，方可调用 `eda.pcb_Document.importChanges(curPcb.uuid, true)`（必须传 `force = true` 防止弹窗阻塞桥接超时）。
4. **零临时文件残留**：一次性探测或调试脚本必须在任务结束前清理干净（或放入当前会话 `scratch/` 目录），保持仓库根目录、`packages/`、`schematic/` 与 `pcb-layout/` 整洁。
