# EDA-Skills Workspace Rules

1. **强制遵循声明式原理图技能规范**：在本仓库编写、修改或审查任何嘉立创 EDA 原理图代码前，必须先完整阅读并严格遵守 [SKILL.md](./SKILL.md) 中的坐标系铁律、定量防重叠间距预算表与双重硬质验证门禁。
2. **禁止污染正式工程会话**：当嘉立创 EDA 客户端当前打开的是正式硬件工程（如 `RV1126最小系统调试板`）时，严禁运行 `examples/test-declarative-circuit.js` 或创建临时测试图页。
3. **禁止未经授权改动 PCB**：原理图修改与审计阶段严禁擅自调用 `eda.pcb_Document.importChanges`（更新/导入 PCB），仅在用户明确下达进入 PCB 阶段的指令时执行；获授权同步时须传入 `force = true`（`eda.pcb_Document.importChanges(curPcb.uuid, true)`）以避免弹窗阻塞桥接超时。
4. **零临时文件残留**：一次性探测或调试脚本必须在任务结束前清理干净（或放入会话 scratch 目录），保持仓库根目录、`src/` 与 `test/` 整洁。
5. **容量预检与原生图框零叠字硬门禁**：新增或重构原理图页前，必须先运行 `SchCompiler.estimateCapacity`（如 `npm run audit:offline`）确认单页器件数与包络面积未超限（超限强制拆页）；实机编译后必须运行实时审计（如 `npm test`）确认全页挂载匹配的官方原生图框（如 `Drawing-Symbol_A2`）、`sch_PrimitiveText` 冗余文本数为 `0`、且无任何图元侵入右下角标题栏禁布区。
6. **高速 BGA / DDR PCB 协同设计与纯圆弧门禁**：在执行任何 DDR/LPDDR4 或高密度 BGA 的 PCB 布局、布线、电源模拟或参考板拆解前，必须先读取并严格遵循 [.agents/skills/lpddr4-pcb-routing/SKILL.md](./.agents/skills/lpddr4-pcb-routing/SKILL.md)——严禁修改原参考 PCB（必须先 `copyPcb` 克隆并断言 UUID）、严禁先走信号线再打电源/地孔与摆 `L2` 底层 `0201` 去耦电容、严禁 DDR 线侵入 SoC 非 DDR 核心区（`>= 15 mil` 禁布区），并严格执行以下边界与物理门禁：
   - **协议边界**：LPDDR4/4x 按 `12` 时序域（`6` 差分 + `4` Byte + `2` CA）管控，DRAM `ZQ -> VDDQ/VCC_DDR`，SoC `RZQ` 严格按芯片 TRM/数据手册；标准 DDR4 按统一 `CK/CA` 域管控，DRAM `ZQ -> GND`（严禁接 `VCC_DDR`）。
   - **BGA 底部 `L2` `0201` 去耦矩阵**：通孔 BGA 合理配置 `28–36` 颗 `0201`（`60.1×36.8 mil` courtyard + `6 mil` D2D => 中心距 `>= 66.1×42.8 mil`），其中 `>= 80%` 严格位于 `DRAM ∪ SoC_DDR_quadrant` 底部，其余 `<= 20%` 紧贴 DDR 外缘 `<= 1.5 mm (60 mil)` 内（`0` 颗外迁至板边、`0` 颗侵入 SoC 上半部非 DDR 核心区、`L1` 零无源器件）。
   - **过孔与连续回流/同介质 SI 门禁**：严禁逐线 3D-A* 跨层乱跳（默认每条 DDR 信号严格 `<= 2` 过孔、`0` 中途换层跳孔；仅当穷举证明组内 DQ 交叉为 `0` 且 JEDEC 禁换引脚的 DM/CA 被双层锁死时，方可经 L2 显式白名单审批允许极少数指定异常线 [`<= 2–4` 根，`> 95%` 其余信号仍严格 `<= 2` 过孔] 使用单次干净 `L1` 走廊桥接，且换层过孔 `<= 45 mil` 内必须配伴随 `GND` 回流缝合孔）；`L20` 局部 DRAM `1.8V (VDD1)` 铜岛外围必须铺满连续 `GND`（或 `VCC_DDR`）走廊铜皮（`L19/L2` 零跨分割）；同一 Byte 内严禁未经飞行时间/过孔延时补偿混走 `L1` 微带线与内层带状线。
   - **纯圆弧与 `90°` 弯弧门禁**：`L1/L16/L19/L2` 高速 DDR 信号主干禁止任意半径的 `90°` 弯弧（统一 `45°` 斜角 + 两段 `45°` 原生 `pcb_PrimitiveArc` 真圆弧，`0` 尖锐折角）；`90°` 圆弧（`R >= 6.5 mil`）仅限 `180°` Rounded-U 绕等长进出弯及短校准/去耦短桩（`<= 2.5 mm`）。
7. **隔离板卡验证与多 Agent 控盘铁律**：攻克高风险 DDR/BGA 子系统时，优先在当前工程内新建独立测试板卡（仅含目标子系统原理图与简易电源标签，硬断言 `newBoard !== Board1`）实现零噪声原生 DRC 验证；多 Agent / Swarm 协作时强制执行「单一实机写手（Single Live EDA Writer）+ 本地 Node.js 离线求解 + Worker 永不随意 Kill + **严禁未经用户明确批准擅自切换 Swarm Worker 模型** + 遇阻走 L0–L3 协商回退 RFC（严禁作弊刷 0 DRC）+ **严禁为强追 `0 DRC`/`12/12` 单一指标而无限叠加补丁导致分形退化**（须先压天花板、单轮干净绕等长，并通过逐层单层截图视觉否决门禁）」，汇报 DDR 进度时必须如实列出全部 12/12 时序域（6 差分 + 4 Byte + 2 CA）实测数据。
