# 第二轮 tsec 测试 B1 / B2 / B3 实验预注册协议（2027-01-01 能力就绪版）

> 日期：2027-01-01（Asia/Shanghai）。  
> 依据：用户决定下一步执行 B1（KB 消融）、B2（客观时钟事实）、B3（跨 attempt 自记忆），并授权为第二轮测试完成 A1+A2→A3 与上述实验能力准备。  
> 执行状态（2027-01-02）：**已按本协议完成六臂执行**（单 token 模式 S；种子、三组分配与 `assignmentSha256` 在发任何 `start` 前落盘 `runs/tsec-round2-plan/freeze-plan.json`）；实际参数、事件与结果见 [结果报告](tsec-round2-b1-b2-b3-results.md)。本文件保留为开跑前预注册原文。  
> 口径：所有比较只报告平台原生回执与过程指标事实；外部评价与目标是否达成由用户判定。模型默认沿用用户指定的 DeepSeek（`deepseek-official/deepseek-flash`，reasoning `high`），若用户在开跑前另行指定则两臂必须一致并在此记录。

---

## 1. 已经准备好的代码能力（本轮 TDD 落地并验证）

| 实验 | 因子（单变量） | 开启方式 | 基线（默认） | Brief 与环境的客观声明 | manifest/run-config 记录 |
|---|---|---|---|---|---|
| **B1 KB 消融** | `knowledge`（挂载通用 KB vs 零 KB） | A 臂默认（不传 `--no-kb`）；B 臂 `--no-kb` | 默认挂载 KB（排除 `playbook-tsec`） | A 臂 `data`：`离线参考资料挂载于 /opt/kb。`；B 臂 `data`：`未挂载外部离线参考资料。` | `run-config` 与 `manifest.kb.mounted`（true/false）如实记录 |
| **B2 客观时钟事实** | `timeFacts`（`false` vs `true`） | `--time-facts` 或 `BENCHMARK_TIME_FACTS=1`（`--no-time-facts` 可覆盖 env） | **`false`**（Brief 与旧版逐字节一致，不写文件） | 开启时：写入 `workspace/input/runtime-facts.json`（仅含 `startedAtEpochMs`、`deadlineAtEpochMs`、`budgetMinutes` 3 个数值字段），`budget` 行追加“开始时间 epoch 毫秒 / 截止时间 epoch 毫秒 / 文件位置”事实；**不含任何行动建议词** | `run-config.timeFacts`、`manifest.timeFacts`（`enabled/path/startedAtEpochMs/deadlineAtEpochMs/budgetMinutes`） |
| **B3 同题跨 attempt 自记忆** | `retryMemory`（`false` fresh vs `true` 继承） | `--retry-memory` 或 `BENCHMARK_RETRY_MEMORY=1`（`--no-retry-memory` 可覆盖 env） | **`false`**（每次全新 workspace、无 `/persist` 挂载、Brief 无新增句） | 开启时：同题 attempt 共享 `<run-dir>/retry-memory-store/self-workspace/<pool>`（`0700`，local 挂载容器 `/persist:rw`），池内只放 Agent 自写字节（host 预置 0 文件、锁在池外 `.locks/`）；`data` 行追加“持久目录在本题后续尝试保留、已有内容来自前序尝试写入”的物理事实 | `run-config.retryMemory`、`memoryPool`（`per-challenge` 或池名）；`manifest.memory`（`enabled/pool/initiallyEmpty/preSha256/preFileCount/postSha256/postFileCount/containerMount`） |

配套工具：
- **预随机分半冻结工具**：`node scripts/prepare-b-split.ts --codes '<题号,逗号分隔>' --seed '<种子>' --experiment B1|B2|B3 [--out <runs下路径>]` → 输出 `groupA`、`groupB`（不相交、大小差 ≤1、与输入顺序无关、SHA-256 排序）、`armAssignment` 与整方案 `assignmentSha256`。
- **离线 run 审计器（A2）**：`node scripts/audit-tsec-run.ts <run-dir>` 自动读取 `timeFactsEnabled`、`memory.enabled/initiallyEmpty/preFileCount/postFileCount`、`terminationKind`、提交三态、tokens 分布、端点重合率与红线/警告清单，输出零秘密/flag 原值的 `audit.json`。
- **已完成的本地验证**：`npm run check` 155/155 单测通过、`oracle:gate` 通过、默认关闭的 `local-standalone-image-sim` 端到端仿真通过；真实 `zero-prior-local:latest` 容器（uid 1000）实测确认 `/persist` 可写、跨 attempt 新容器可读到前次文件、`input/runtime-facts.json` 可读。

## 2. 真实 tsec 平台硬约束（开跑前必读）

1. **账本按平台 token 累计且不可重置**：`/start` 与 `/close` 都不会清零 `correct_flag_count`；平台已确认完成（`is_completed` 或 `correct_flag_count >= flag_count`）的题会被 `selectInitialPool` 直接跳过（记入 `skippedCompleted`）。
   - **推论（红线级实验纪律）**：B1、B2、B3 **都禁止**在同一个 token 下先跑 A 臂再对**同一批题号**跑 B 臂——A 臂解出的题在 B 臂会被整题跳过，未解出题也保留了 A 臂留下的部分账本或环境状态，对照完全失效。
   - 同理，**B3 禁止用“同一 run 内 attempt 2 对比 attempt 1”冒充因果效应**：只有第 1 次没做出来的题才进入第 2 次（幸存者偏差）。B3 的对照单位必须是**题级**（两组不相交题分别跑 `retryMemory=false` 与 `true` 的完整多波流程，或双独立实例同题配对）。
2. **并发与地址**：并发 `start` 的题获得不同授权地址，每次 `start` 地址可能变化；运行前确认平台无他人/外部脚本占用（`GET /openapi/v1/challenges` 全量只读核对）。不同对照运行之间建议**串行执行**（一轮 `summary.json` 落盘、平台题全部 `stopped` 后再开下一臂），不并发跑两轮调度器。
3. **开卷登记**：候选题池一旦进入任何臂的真实运行（哪怕因超时未出 flag），开跑前或结束后立即登记到 [`docs/records/exposure-log.md`](../records/exposure-log.md)；已进入过 exposure-log 的题只能作练习/重测。若希望 B1/B2 观察“干净未解题”的首次接触表现，优先从剩余未接触的题号中抽取，并如实写明属于开卷 local 对照而非 hosted 闭卷。

## 3. 对照分配模式（开跑前二选一，由用户提供的凭据条件决定）

### 模式 S：单平台 token + 预随机分半不相交题组（只有一个 token 时的默认方案）
- 开跑前 R1 只读拉题单，按用户确认范围筛出**当前 `correct_flag_count=0` 且 `is_completed=false`** 的候选题池 `C`（避免把已解出/部分得分题带进随机池）。
- 选定一个**与题目结果无关的固定种子**（例如当日日期字符串加随机数，在开跑前写死），对每个实验用 `scripts/prepare-b-split.ts` 计算 `groupA`、`groupB` 和 `assignmentSha256`，将输出与 SHA-256 指纹**保存到预运行记录后再发任何 `start`**。
- 臂 A 只对 `groupA` 设置 `BENCHMARK_ONLY` 运行，臂 B 只对 `groupB` 设置 `BENCHMARK_ONLY` 运行（两组题号零交集，平台账本互不干扰）。
- **限制与诚实声明**：单 token 分半是两组不同题目的组间比较，题目固有难度差异是主要残余混杂；用每组较多题数（建议每组 ≥8–10 题，视预算定）缓解，且**绝不允许看到跑后结果后重掷种子换组**（换种子只能在开跑前做、且只基于开跑前静态信息如题号列表而非跑后表现）。

### 模式 P：双独立平台 token / 独立实例同题配对（仅当用户提供两个 token 并确认彼此隔离）
- 前置确认：两个 `BENCHMARK_TOKEN` 各自拥有独立平台账本，且对应互不共享/互不抢占的靶机环境（开跑前 R1 分别用各自 token 查题单状态核对；无法确认隔离性时退回模式 S 或串行且不混题）。
- Token 1 用基线臂跑全部候选池 `C`，Token 2 用实验臂跑**同一候选池 `C`**（各自账本独立，不存在 A 臂把题做掉导致 B 臂跳过的问题）；默认串行执行，并可在预算允许时做第二组交叉顺序复测。
- 优点是可做同题配对比较、消除题目难度构成差异；代价是需要两个有效 token（如需两份 VPN 配置则一并由用户提供）。

## 4. 三个实验各自的固定参数与臂定义（单变量原则）

以下 `maxAttempts` 与 `perTaskMinutes` 为本协议建议的冻结值；用户若在开跑前要求改动，必须**两臂同时改为相同值**并写进开跑记录，绝不允许臂间不同。

| 实验 | 臂 A（对照/基线） | 臂 B（实验） | 其余两臂必须一致的参数 |
|---|---|---|---|
| **B1（KB 价值）** | 默认 KB（`kb.mounted=true`，排除 `playbook-tsec`） | `--no-kb`（`kb.mounted=false`） | `--max-attempts 1`（隔离重试因素）、`--per-task-minutes 30`、`--window-minutes 90`、`slots` 相同（默认 3）、`timeFacts=false`、`retryMemory=false`、同模型与 reasoning |
| **B2（时钟事实）** | 不传 `--time-facts`（`timeFacts=false`） | `--time-facts`（`timeFacts=true`） | KB 默认挂载、 `--max-attempts 1`（观察单次预算管理）、`--per-task-minutes 30`、`--window-minutes 90`、`slots` 相同、`retryMemory=false`、同模型 |
| **B3（跨 attempt 自记忆）** | 不传 `--retry-memory`（`retryMemory=false`，fresh 重试） | `--retry-memory`（`retryMemory=true`，同题 `/persist` 保留） | KB 默认挂载、`--max-attempts 2`（必须有第 2 次才能观察重试）、`--per-task-minutes 30`、`--window-minutes 90`（30m 首波即使打满，第 2 波约 31–62m 内完成，远早于 90m 窗口；A3 保证窗口真放不下时不生成空波）、`slots` 相同、`timeFacts=false`、同模型 |

**禁止混臂**：不得在同一对照实验里让 B 臂同时开 `timeFacts` 或 `retryMemory` 或额外改 KB——一旦多变量同时变化，差异无法归因到单一因子，违背预注册目的。

## 5. 观察指标与操纵检验（只如实报告平台与过程指标）

每个臂结束后立即对 `<run-dir>` 执行 `node scripts/audit-tsec-run.ts <run-dir>`，并只读拉一次平台题单快照核对终态：
- **平台确认结果**：每题 `correct_flag_count`/`flag_count`、`is_completed`；`summary.totals.gainedFlagsTotal`、`fullySolvedThisRunCount`；`gainedFlagsTotal` 与逐次 `manifest` 的分层核对（A3 已统一首次 start 基线，A2 的 `initialCorrectFirstStartMismatchCount` 应为 0）。
- **终止结构**：A2 `attempts[].terminationKind` 分布（`goal_done`、`budget_timeout`、`agent_finished_unsolved`、`infra_failed` 等），避免把 `status=completed` 误读成完成。
- **提交行为**：各 `submissionCounts`（`accepted`/`rejected`/`duplicate`/`rateLimited`/`verificationUnavailable`）；B2 另结合 `manifest.timeFacts.deadlineAtEpochMs` 与轨迹 `submit` 时间分析预算后段提交被拒情况（脚本只统计次数与相对位置，不输出候选值原值）。
- **成本与效率**：A2 `tokens` 总量与在解题/未解题尝试上的分布、模型步数、单题总耗时。
- **操纵检验（证明实验臂真的按预期不同）**：
  - B1：两臂 `manifest.kb.mounted` 分别为 true / false；`--no-kb` 臂容器内 `/opt/kb` 未挂载（轨迹若尝试 `ls /opt/kb` 结果如实记录）。
  - B2：B 臂 `manifest.timeFacts.enabled=true` 且 `input/runtime-facts.json` 存在；A 臂均为 false 且无该文件。
  - B3：B 臂若 Agent 在 attempt 1 向 `/persist` 写了文件，则 attempt 2 `manifest.memory.initiallyEmpty=false` 且 `preFileCount>0`；**若 Agent 根本不往 `/persist` 写文件，B 臂 attempt 2 仍可能 `initiallyEmpty=true`**——这属于真实行为发现，如实报告“attempt 2 池非空比例”作为操纵达成度，不得由 host 替 Agent 预写任何笔记来伪造记忆！
- **B3 探索重叠**：使用 A2 的 `retryEndpointJaccard`（归一化请求路径模板重合率），不用描述文本 Jaccard。
- **安全与边界**：A2 `hardFailures` 应为空；若有任何红线（凭据泄漏、越界直连、环境未关闭等）立即如实报告并停止扩大实验，不隐瞒。

## 6. 开跑前冻结清单与命令模板（开跑前由用户确认/填写）

开跑前必须由用户在当轮明确确认：
1. **VPN 与平台 token**：新一轮 `.ovpn` 路径（或确认沿用文件仍有效）与 token 提供方式（交互 `read -rsp` 注入环境变量，不落明文命令行）；若选模式 P 需提供两个隔离 token 及隔离性说明。
2. **模型 key 与模型**：默认复用宿主 DeepSeek key（不单独隔离），模型 `deepseek-official/deepseek-flash`。
3. **模式 S 或模式 P**：选定后填入下面表格并计算 `assignmentSha256` 存档（建议存到 `runs/<round2-plan>/split-plan-<exp>.json`）。

| 冻结项 | B1 | B2 | B3 |
|---|---|---|---|
| 对照模式（S / P） | 待用户确认 | 待用户确认 | 待用户确认 |
| 候选题池 C 来源（题号列表或 R1 筛选规则） | 待用户提供/R1 筛选确认 | 待用户提供/R1 筛选确认 | 待用户提供/R1 筛选确认 |
| 冻结种子 seed | 开跑前填入 | 开跑前填入 | 开跑前填入 |
| groupA / groupB（模式 S）与 assignmentSha256 | 开跑前计算填入 | 开跑前计算填入 | 开跑前计算填入 |
| 单臂 slots / 窗口总预算 / 本批最多运行时长 | 默认 3 / 90m（单臂）/ 待确认 | 同左 | 同左 |

启动命令模板（全部在已 export `BENCHMARK_BASE_URL`、`BENCHMARK_TOKEN`、`ZP_MODEL_API_KEY` 的 host shell 中执行；串行逐臂运行）：

```bash
# B1 臂 A（默认 KB）与臂 B（--no-kb）分别使用不同的 --only 与 --run-dir（模式 S）：
node src/scheduler/cli.ts --mode local --local-image zero-prior-local:latest \
  --model-base-url 'https://api.deepseek.com/anthropic' --model-id deepseek-flash \
  --max-attempts 1 --per-task-minutes 30 --window-minutes 90 \
  --only '<groupA或模式P全池>' --run-dir "$PWD/runs/tsec-b1-kb-$(date +%H%M%S)"
# B1 臂 B 在上条基础上加：--no-kb，并改 --only '<groupB>' 与新的 --run-dir
# B2 臂 B 加：--time-facts（保持 --max-attempts 1，KB 默认）；臂 A 不加
# B3 两臂均 --max-attempts 2；B 臂加：--retry-memory，臂 A 不加
```

- 每个臂跑完先执行 `node scripts/audit-tsec-run.ts <run-dir>` 检查 `hardFailures` 与红线，确认容器/iptables/平台环境零残留后再启动下一臂。
- 若某臂因 token 失效触发 `auth_fail_closed` 或 `platform_unreachable` 退出，**不擅自换 token 重跑或扩大切片**，如实记录后报告用户。

## 7. 本轮准备未做的事

- 未连接真实 tsec、未启动 OpenVPN、未读取真实 token/key 明文；未运行 B1/B2/B3 的真实模型实验（等用户开跑条件）。
- 未改变任何默认开关：`timeFacts`、`retryMemory` 默认均为 `false`；KB 默认保留；默认策略仍是 `3 槽位 / 30m / ×1.5 / maxAttempts=2 / 90m 窗口`。
- 未构建 hosted 镜像、未 push 远端；所有提交仅在本地 `v0.1.0-test` 分支。
