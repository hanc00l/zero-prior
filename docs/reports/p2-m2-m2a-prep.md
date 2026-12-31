# P2-M2 M2a 准备结果：H4 三臂、lab-02/03 离线平台接入与提交指标

> **勘误（2026-12-31 按文档规范补文首注记，正文不改）**：本报告 §4 原写“lab-02/03 离线平台路径尚未真机 smoke”与 `npm test` 39 项，为成文时点状态；随后已补 CLI 选项测试（**42/42 通过**），且 **lab-02/03 已于当日真机 smoke 各通过 1 轮（1 次提交 accepted）**，见 [p2-m2-smoke-results.md](p2-m2-smoke-results.md)。另 H4 三臂设计的构念问题请见 [独立审核报告](p2-m1-m2-audit-and-philosophy-review.md)。

> 日期：2026-12-31  
> 授权：用户确认“go on”，按 M2a 先做实现与离线测试（**未跑 Agent 实验、未操作远端账本/靶场**）。  
> 范围：H4 臂支持、`lab-02/03` 平台离线 case 接入、平台 `answer` 路由、提交/时序指标扩展；不改变既有 M1 运行路径行为（默认 arm=B+、默认配置不变）。

## 1. 关键事实修正：现行 Brief v1 已含规则事实

核对 `src/contract/cases.ts`（自 `e881437`）发现：现行 Brief v1 的 `acceptance` 已含“错误提交不扣分、不影响已达成分数，可用提交快速检验候选是否正确”。因此 H4 不能把“现行 Brief v1”当作无规则事实的 A。方案 [05-p2-m2-research-plan.md](../spec/05-p2-m2-research-plan.md) §4.1 已同步修正为三臂：

| 臂 | 定义 | 用途 |
|---|---|---|
| **A** | 仅基础计分规则（无规则事实、无可用性提示） | 对照（新建口径） |
| **B** | A + 纯规则事实句（实时判定、错误不扣分/不减进度、重复不重复计分、已接受不受影响） | H4 主对比 A vs B |
| **B+** | B + “可用提交快速检验候选是否正确” | 现行 Brief v1 口径、CLI 默认；B vs B+ 探索性 |

- 三臂只在 `acceptance` 行不同；Brief 其余字段逐字一致（单测断言）；
- M1 验收使用现行 Brief（B+ 口径），不作为 H4 数据；`--arm` 写入 manifest 的 `experiment.arm`，离线分析按此分组。

## 2. 实现内容

### 2.1 H4 臂与离线平台任务

- [`src/contract/cases.ts`](../../src/contract/cases.ts)：`RuleFactArm = 'A' | 'B' | 'B+'`、`buildAcceptance(goalFlags, arm, noun)`、离线 Brief（`pcap-password` / `reverse-input`）；`resolveCase` 支持 `mode/attachment/attachmentSha256/inputPath/briefKind`；
- [`src/cli/phase0.ts`](../../src/cli/phase0.ts)：`agent --arm A|B|B+`（默认 `B+`）；`lab-02/03` 走离线平台模式，启动后下载附件到 `workspace/input/data1.bin` 或 `input/data2.bin` 并校验 sha256；
- [`src/world/container.ts`](../../src/world/container.ts)：新增 `offline-platform` 生命周期 `close → start（开附件窗口）→ 账本核对 → 运行（下载附件/容器/提交/close）→ close`；离线平台题不开放目标网络（仅模型端点 + submit 网关）；manifest 记 `experiment.arm`；
- [`src/oracle/submit-gateway.ts`](../../src/oracle/submit-gateway.ts)：新增纯函数 `submitKindRoutesToPlatform`，平台题（有 target、无自研 evaluate）的 `kind=answer` 走平台原生 Oracle（`lab-02` 口令、`lab-03` 输入串）；
- [`configs/targets/local-lab.json`](../../configs/targets/local-lab.json)（及样例）：新增 `lab-02`/`lab-03` case（附件名/公开 sha256/输入路径/briefKind/networkAllow=[]）；
- 默认行为不变：`agent --case lab-01|lab-04` 仍走在线路径，默认 arm=B+（等价于现行 Brief 口径，但规则句措辞按三臂统一化）。

### 2.2 提交/时序指标（离线派生）

[`src/metrics/derive.ts`](../../src/metrics/derive.ts) 新增：

- `submissionCounts`：`total/accepted/rejected/duplicate/alreadyRejected/rateLimited/verificationUnavailable/other`；
- `firstSubmitOffsetMs`、`firstAcceptedSubmitOffsetMs`（相对 goal 时刻）；
- `modelStepsBeforeFirstSubmit`、`toolCallsBeforeFirstSubmit`；
- 每个 accepted flag 增加 `firstSeenToFirstSubmitMs`（候选首次出现在非 submit 工具输出→其后首次 submit 的代理时延）。

实现遵循既有 `metricsValid` 硬门；全部从 session 日志只读派生，无旁路采集。

### 2.3 测试增量

- `tests/unit/cases.test.ts`：+3（三臂仅改 acceptance/默认 B+；lab-02/03 离线 Brief；缺少/未知 briefKind 抛错）；
- `tests/unit/submit-gateway.test.ts`：+1（平台/非平台 `answer` 路由）；
- `tests/unit/run-metrics.test.ts`：+2（提交计数与首次提交时序；无提交空值）；
- `tests/unit/run-config.test.ts`：实际配置含 lab-02/03 断言；
- `tests/unit/cli-options.test.ts`：+3（`--arm`/`--delegation`/`--goal-flags` 解析；M2c 需要）；
- 合计 **42/42** 通过；其中 `src/cli/phase0.ts` 补 `--delegation off|tool-only` 与 `--goal-flags 1..5`（M2c `lab-01` 5 flags 用），main 加导入守卫以便测试。

## 3. 验证记录（2026-12-31）

| 检查 | 结果 |
|---|---|
| `npm test` | **42/42 通过** |
| `npm run typecheck` | 通过 |
| `npm run check` | 通过（文档链接 0 死链；密钥扫描 0 命中） |
| `npm run oracle:gate` | `ORACLE_GATE_OK`（未改判分器，仍 2 阳性 + 4 阴性） |
| `node src/cli/phase0.ts health` | 只读通过（新配置含 lab-02/03，不影响远端状态） |
| 公开附件下载（只读） | `phase0 attachment` 下载 `wireshark-1.zip`/`reverse-1.rar` 并校验 sha256，与 `configs/targets/local-lab.json` 记录一致（32776/12278 bytes）；未改变远端状态 |
| 单文件 ≤500 行 | `src/world/container.ts` 418 行、`src/cli/phase0.ts` 277 行、`src/contract/cases.ts` 122 行；`AGENTS.md` ≤200 行 |
| 远端靶场 | 本轮未启停/重置/换 flag；未产生任何 Agent 轨迹 |

## 4. 未验证与限制

- **未跑任何 Agent 实验**：H4 练习/确认批、分工观察均未开始；需用户批准轮数、预算与运维后执行；
- **`lab-02/03` 离线平台路径尚未真机 smoke**：`resolveCase`/Brief/配置/路由有单测，runner 生命周期 `close→start→账本→下载→运行→close` 仅通过静态检查与类型检查；首次使用前需在获批批次中验证（附件下载 sha 校验、账本重置、平台 submit 回执）；
- **指标新字段仅单测验证**：尚未在真实 session 日志上抽查；
- **完整 local run 未回归**：自目录/配置收敛后未重跑在线 Agent；下一次获批实验需同时确认 `--tmpfs`/`contract` 挂载、配置拆分、`B+` 默认 Brief 正常；
- 未操作远端账本；`lab-01` 仍为 3/5（需按运维流程重置/换 flag）；02/03 账本为 0。

## 5. 下一步：待用户批准实验批次

按 [05-p2-m2-research-plan.md](../spec/05-p2-m2-research-plan.md) 默认方案，先跑 **M2b 练习批（10 轮）**：

- `lab-04`：A/B 各 n=4（8 轮；自动 start/close 换 flag，无手工重置）；`--max-minutes` 建议 8–10；
- `lab-01`：A/B 各 n=1（2 轮；每轮前 host 侧 reset 账本+换 flag，2 次运维；`--max-minutes` 12，目标 3 flags）；
- 预算建议：上述 10 轮按 M1 历史 token 估算约 7–10M prompt tokens；建议批准阶段 token 上限；出现异常立即停止；
- 确认批（`lab-02/03` 各 A/B 1 轮 = 4 轮 + 4 次 reset）与分工观察（4 轮）另批审批；
- 可选：若希望先做 `lab-02/03` 的**单题冒烟**（非实验轮，确认离线平台路径与附件/账本/提交）再开 H4，请在批准中说明。
