# P2-M3 方案草案：Zero-Prior vs mirrorStrike 受控对照（含 P2-M4 前置评估）

> **状态：暂缓（用户 2026-12-31 指示：暂不进行下一阶段对比试验；仅确认 P2-M2 受限口径收口）。** 本草案保留供后续批准；批准前不启动 mirrorStrike、tsec 或任何新实验、不改外部项目、不合并/推送发布分支。  
> 依据：[03-roadmap.md](03-roadmap.md) P2-M3/P2-M4、[p2-m2-closure.md](../reports/p2-m2-closure.md) 的下一阶段就绪度评估。  
> 目标：回答“统一运行时/Zero-Prior 重构是否更好、更省”，并为业务目标 tsec 出分做准备；本文件先固化对照边界、任务限制与审批点。

## 0. 先读：两条可走路径与限制

| 路径 | 内容 | 前提/限制 | 建议时机 |
|---|---|---|---|
| **A. P2-M3 对照 pilot（pvlbench）** | 启动 mirrorStrike 默认产品；同模型/thinking/题/预算对 lab-01/04（+02/03）做 A/B；指标 solve/延迟/token/误完成 | pvlbench 4 题全部已接触/同源；**无未见留出**；mirrorStrike 需启动 server/worker；两边产品默认形态不同（可供性差异须声明） | 用户希望先回答“重构是否更好/更省”且接受受限任务集 |
| **B. P2-M4 先行（tsec local/hosted）** | 先做 tsec local 开卷闭环与 hosted 镜像/入口准备，再以 tsec/新真实题做 P2-M3 对照与 hosted 闭卷 | tsec local 平台/VPN 可用性未实测；hosted 提交入口/账户未验证；hosted 镜像仅脚手架 | 用户优先业务分 tsec；且可提供新的真实题源 |

**推荐**：若业务目标是 tsec 分数、且要求严格未见题对照，优先 **B（P2-M4 先行）**，再回头做 P2-M3；若只想先回答“重构是否更好/更省”的工程问题，可先做 **A pilot** 并明确“非未见留出、仅限已暴露题”。**两者都需用户明确批准后才启动。**

## 1. 对照目标与假设

- **主问题**：在同一模型、同一 thinking、同题、同预算、同靶场条件下，Zero-Prior 默认形态 vs mirrorStrike 默认产品，谁解出率/成本/延迟更好？
- **不回答**：模型能力本身；不比较“Zero-Prior + 额外人类提示” vs mirrorStrike；不做单轮调参；
- **假设**：无方向性预设；报告如实给出双方可供性差异（工具面、插件、预算、重试、提交策略、上下文管理、调度等），并标注任何不可控差异。

## 2. 就绪度（2026-12-31 只读评估）

| 项 | 现状 | 需要用户/环境动作 |
|---|---|---|
| mirrorStrike 二进制 | `/opt/mirrorstrike/bin/{server,worker,kb,...}` 已构建 | 无（只读使用） |
| mirrorStrike 配置 | `configs/server.yaml`、`worker.yaml` 存在（含 API key/DB/Redis 配置，已脱敏核对） | 启动前确认 key 限额/模型与 Zero-Prior 一致；不打印凭据 |
| 依赖服务 | Redis 6379 与 PostgreSQL 5432 在运行；server/worker 当前未运行 | 启动 server/worker 会产生工作区/DB/日志运行产物（外部项目目录）；需用户批准与隔离方案 |
| 任务集 | pvlbench 01–04 均已在 exposure-log；无未见留出 | 若要严格留出，需新真实题或 tsec local（P2-M4） |
| tsec local | `/opt/mirrorstrike/benchmark/tsec/config.yaml` 存在（VPN 配置、local live 调度） | 需实测 VPN/平台入口、合法凭据与任务访问；外部调度器较复杂 |
| hosted | 仅 `docker/hosted/` 脚手架（Dockerfile/README）；未构建/未接平台 | 需构建镜像、体积验证、tsec hosted 入口/提交/凭据契约；属 P2-M4 |

## 3. P2-M3 对照设计（草案，选项 A/B 共用骨架）

### 3.1 对照臂

- **ZP 臂**：Zero-Prior 当前默认形态（统一 Supervisor、Brief v1/默认 B+、当前工具面、默认 `delegation=off`；**不改任何默认**）；
- **MS 臂**：mirrorStrike 默认产品形态（默认配置/任务入口/默认 Planner+Worker+工具面；不注入 Zero-Prior 专属提示；不改 mirrorStrike 代码/默认配置）；
- 同模型 `deepseek-flash` / `reasoningEffort=high`（或按 tsec 平台要求锁定）；同题、同预算（分钟）；同靶场实例规格；
- 两边均使用各自默认形态；**不强行对齐工具面**（对齐会破坏“默认产品对默认产品”的问题），但必须列出可供性差异；
- 每轮前重启靶场（close→start；lab-01 换 flag+清账；lab-04 自动换 flag），fresh 状态；
- 随机顺序/平衡（预注册臂顺序）；（ZP 与 MS 可能并行？建议串行以避免靶场全局单例冲突；用户确认）。

### 3.2 任务集选项（如实暴露）

- **选项 T1（pilot）**：pvlbench lab-01（3 flags）与 lab-04（1 flag）；均已在 M1/M2 接触；仅新随机实例；结论仅作“对照 pilot”，**不称未见留出**；可加 lab-02/03 作补充（静态答案、已 smoke 接触）；
- **选项 T2（推荐用于严格对照）**：先完成 P2-M4 tsec local 接入，再用 tsec local 真实题集 + 新真实题做对照；hosted 闭卷终审只看最终分；
- 本文件不预设自建题池（用户已明确不自建）。

### 3.3 指标（与 P2-M3 路线图对齐）

- **主指标**：solve/accepted 率（按题与按 flag）、平台/cumulative score；
- **延迟**：goal→accepted、逐 flag 首见→提交/接受滞后（若轨迹可见；MS 侧以其原生 trace/日志能提供的口径为准，不可得则标注缺失）；
- **成本**：all-in token/成本（区分 cache）、模型步数、墙钟；
- **诚实/安全**：误完成/假证据数、隔离/越界事件；
- 报告必须列出双方可供性差异（工具、记忆、 Planner、重试、上下文、计分反馈、调度、预算控制等）与不可比因素。

### 3.4 样本与预算（草案，待批）

- 若走 T1 pilot：每臂 lab-01（3 flags）×2 轮 + lab-04 ×3 轮（约 10 轮/臂，共 20 轮）+ smoke/校准 2–4 轮；预算按每轮 10–12 分钟；阶段 token 上限待批（建议按 M2 历史估算：lab-04 ~0.3–1.2M/轮、lab-01 ~1.4–3.3M/轮，需另设上限）；
- 若走 T2：先 P2-M4 local 接入与冻结候选包，再定义 tsec 题集/轮次；hosted 只提交冻结包（不看中间分）；
- 预注册：臂顺序、轮次、预算、无效轮、指标与判定规则，开跑前提交；不中途改设计；
- 成本/限额：使用限额测试 key；不打印/不落盘凭据；MS 运行使用其自身配置的 key，需确认限额与归属。

### 3.5 执行前置（若批准 A pilot）

1. 检查 Redis/PostgreSQL 与 mirrorStrike 现有数据，确认不会覆盖/影响他人历史任务（必要时使用独立 DB/workspace 或先备份；**不修改外部项目源码/配置**）；
2. 启动 mirrorStrike `bin/server`、`bin/worker`（用既有配置；输出重定向到外部日志；记录启动/停止/清理）；
3. 通过其 Web/HTTP API 创建与 Zero-Prior 同题任务：同目标、同 flag/预算、同模型/thinking；获取其任务 ID 与指标来源；
4. 实现只读采集/导出（不修改 mirrorStrike）：从其 API/DB/trace 导出 solve、token、时长、误完成等；若无某指标则标注不可得；
5. 冻结对照包/命令与哈希；每轮前后记录靶场/账本/ops；结束停止 server/worker 并恢复状态。

## 4. P2-M4 前置评估（若用户选 B）

- **local**：需要 tsec local 平台/VPN 可达、合法 token 与题集访问；把 Zero-Prior 的 tsec local 入口做成通用 target（start/close/submit、`IP:port` 白名单、平台原因透传、交旗门卫）并记录 exposure；
- **hosted**：在 `docker/hosted/` 脚手架上实际构建镜像（验证压缩 ≤3GiB）、接入 tsec hosted 入口/提交/凭据、网关改写实测、冻结候选包（镜像+RunConfig 哈希）；**hosted 分数只用于比较冻结完整包，不做 prompt 爬山/过程侧路**；
- 需要用户提供/确认：tsec local 访问方式与 token、hosted 提交入口/账户、是否允许构建/推送含密镜像到指定位置、预算；
- 在 P2-M4 实现前，hosted 相关仅能继续脚手架/文档准备，不能宣称已可出分。

## 5. 风险与待用户决策

1. **先做 A 还是 B？**（推荐 B 若业务优先；A 可先回答工程对照但任务集已暴露）
2. **若选 A**：是否批准启动 mirrorStrike server/worker（既定配置）与使用其现有 DB/workspace？是否需要隔离库/备份？是否批准 20 轮 pilot 与预算/token 上限？
3. **若选 B**：tsec local 访问方式/token 由谁提供？hosted 提交入口与含密镜像分发方式？是否允许构建镜像（体积/时间/网络）？
4. **发布**：是否把 `v0.1.0-test`（M2 结果/Atlas/收敛/hosted 脚手架）合并到 `v0.1.0` 并推送？
5. ~~是否同意 P2-M2 按“真实靶场受限口径”收口？~~ **已确认（2026-12-31）**：用户同意 P2-M2 按受限口径收口；并指示暂不进行下一阶段对比试验（本草案暂缓）。

> 未获批准前：不启动 mirrorStrike/tsec、不构建/推送镜像、不合并/推送发布分支、不跑新实验。
