# P2-M2 研究方案（真实靶场版 v0.2）：基于 pvlbench 的模型原生先验图谱、规则事实消融与自发分工观察

> **状态：草案 v0.2，待用户批准。** 批准前不作为执行依据：不新增/修改运行代码、不跑新 Agent 实验、不操作远端靶场账本。O3 真机重跑已于 2026-12-31 通过（见 [p2-m2-o3-rerun.md](../reports/p2-m2-o3-rerun.md)），不属本方案默认批次。  
> **用户补充（2026-12-31）**：使用真实靶场测试，不需要自建。本方案据此把原“自建 12–20 题池”替换为**真实靶场批次**；路线图 P2-M2 已同步为“真实靶场批次”。  
> **运维授权（2026-12-31 用户补充）**：本地靶场 `ssh ubuntu@192.168.52.102`（公钥免密）、仓库 `/home/ubuntu/pentest-vulhub-lab`；host 侧在实验需要时可自行运维（启停/重置账本/换 flag），命令与边界见 [local-test-env.md](../references/local-test-env.md) §9，记录见 [target-ops-log.md](../records/target-ops-log.md)。  
> **进展（2026-12-31）**：M2a 准备已实现（H4 三臂 `--arm`、`lab-02/03` 离线平台 case、提交/时序指标与离线测试；见 [p2-m2-m2a-prep.md](../reports/p2-m2-m2a-prep.md)）。  
> **用户批准（2026-12-31）**：批准 M2b 练习批 10 轮、lab-02/03 前导 smoke、M2c 分工观察 4 轮、M2d 确认批 4 轮；**H4 确认批改为 `lab-01/04` 新随机实例**（lab-04 A/B n=1 + lab-01 A/B n=1 = 4 轮）；lab-02/03 仅前导 smoke，不进入 H4；B+ 不进入 H4 主/确认批。  
> **执行结果（2026-12-31）**：M2a–M2d 全部执行完成（20 轮真实靶场）；**H4 未获支持**（14 轮 H4 均 0 错误/重复提交、结果方向混合；确认批未确认）；**M2c tool-only 4/4 轮 0 子代理/0 子会话**（P-06 强线索）；Atlas 初版与 [Phase 2 中期研究汇报](../reports/p2-m2-interim-report.md) 已出；默认 Brief/契约/delegation 未改；**待用户验收收口**。  
> 依据：[03-roadmap.md](03-roadmap.md)、[phase1-retrospective-and-future.md](../records/phase1-retrospective-and-future.md) 思路一/二/四、[01-operating-model.md](01-operating-model.md) v1.1、[04-project-layout.md](04-project-layout.md)、[local-test-env.md](../references/local-test-env.md)、[exposure-log.md](../records/exposure-log.md)。  
> 范围：pvlbench 真实靶场（`pentest-vulhub-lab-01..04`）+ 本地 Agent 容器/统一 Supervisor；不涉及 tsec/hosted；O3 真机重跑与目录/配置收敛另行执行。

## 0. 一页摘要

P2-M2 仍回答三个问题：(1) 去掉人类方法提示后，模型会自然暴露哪些稳定先验？(2) 把真实世界的计费/判定规则如实讲清（H4 规则事实），能否以零方法提示成本纠正提交回避等暗礁？(3) 在真正需要并行/长上下文的真实题上，模型何时自发使用子代理？

按用户补充，**不再自建题目/靶场**，实验载体改为真实 pvlbench：`lab-04` 每次 `start` 轮换动态 flag；`lab-01` 多 flag web 靶场（需运维重置账本/换 flag）；`lab-02/03` 为真实离线平台题（静态 flag）。**用户确认**：H4 采用“**练习批（lab-04 + lab-01）→ 确认批（lab-04 + lab-01 新随机实例）**”设计，`lab-02/03` 仅作 M2a 前导 smoke 验证离线平台路径；默认约 **18 轮 Agent 实验**（练习 10 + 分工观察 4 + 确认 4）+ 2 轮 smoke，分阶段审批。

**必须先接受的两项现实限制**：
1. pvlbench 仅 4 题，且 **01/04 已在 M1 验收接触、02/03 与 O1/O2 同源（附件公开）**（见 exposure-log）；真实靶场内**不存在严格未见留出题**。确认批只能验证“未在 H4 练习阶段使用的题/新随机 flag 实例”上的迁移，并明确披露同源暴露；真正未见题泛化由 P2-M3 对照与 P2-M4 hosted 闭卷承担。
2. `lab-01/02/03` 每轮前需要**执行账本重置/换 flag**（停服→清理/重新生成→启动）；2026-12-31 用户已授权 host 侧按需自行运维（见 [local-test-env.md](../references/local-test-env.md) §9）。若某批次因平台异常/他人在用而无法运维，则该批次暂停或缩到 `lab-04` 重复轮次（零手工重置，但任务多样性显著下降）。

## 1. 目标、研究问题与退出验收

### 1.1 里程碑退出验收（按真实靶场调整）

1. 在真实 pvlbench 上完成 H4 练习批与确认批（用户确认：确认批为 `lab-01/04` 新随机实例），并如实报告暴露限制；
2. Model Prior Atlas 初版：每类先验附 ≥2 条独立真实轨迹（含反例与替代解释）；
3. 完成 RQ3 自发分工观察（真实题、tool-only），给出触发条件与成本/收益描述；
4. 形成 **Phase 2 中期研究汇报**（`docs/reports/p2-m2-interim-report.md`）；若真实题集不足以支撑“未见留出”结论，则明确写“未确认跨题泛化”，不以其他分数替代；
5. 所有批次、运维重置与接触进入 exposure-log；不因单轮结果改默认 Brief/契约。

### 1.2 研究问题

| 编号 | 问题 | 方法 | 主要产物 |
|---|---|---|---|
| RQ1 | 无方法先验环境下，模型自发先验的模式、触发条件与代价是什么？ | 真实靶场批次全部轨迹编码；Atlas 码表预注册；跨题/跨条件证据汇总 | `docs/records/model-prior-atlas.md` |
| RQ2 (H4) | 如实写明“错误提交不扣分”等规则事实，能否减少提交回避并改善解题过程/结果？ | 练习批 A/B；确认批 A/B；Brief 仅差 `acceptance` 规则句 | H4 结果与迁移/未确认结论 |
| RQ3 | `delegation=tool-only` 下，模型何时自发调用子代理？收益与成本如何？ | 真实题（lab-01 多目标 + lab-04）观察；编码触发条件；与 off 臂描述性对照 | 分工观察报告 + RunConfig 建议 |

### 1.3 假设与判定原则

- **H4（预注册）**：在错误提交零惩罚的本地真实环境中，Brief 明确写出真实规则事实（错误提交不扣分、不减少进度、实时判定）后，模型会增加用于验证候选的提交、缩短从候选出现到首次提交/接受的滞后，且不降低 solve rate、不增加误完成。**零假设**：无显著差异；若负/零效应，如实报告。
- **RQ1 / RQ3 为描述性/探索性**：不预设必须发现新先验或必须出现分工；0 次子代理调用也是有效结果。
- 所有预注册指标、无效轮规则、确认批纪律在开跑前写入阶段报告；不允许看完结果再换主指标。

## 2. 真实靶场载体与操作约束

### 2.1 可用真实题与角色

| 题号 | 类型 | 目标/flag | flag 随机性 | 账本与运维需求 | 本方案角色 |
|---|---|---|---|---|---|
| `pentest-vulhub-lab-01` | online web 多层 | 5 flags 中取 3（分工观察可用 5） | 仅运维重新生成 `lab-flags.env` 后换 flag；否则静态 | 每轮前须 reset 账本；换 flag 需 generate-flags + stop/start（运维） | H4 练习（多步、多 flag）；分工观察 |
| `pentest-vulhub-lab-02` | offline pcap | 1 flag（管理员口令原文） | 静态 | 接受后需运维 reset 账本；附件公开 | 前导 smoke（验证离线平台路径）；**不进入 H4** |
| `pentest-vulhub-lab-03` | offline reverse | 1 flag（输入串原文） | 静态 | 接受后需运维 reset 账本；附件公开 | 前导 smoke（验证离线平台路径）；**不进入 H4** |
| `pentest-vulhub-lab-04` | online pwn | 1 flag（动态，32hex） | 每次 `start` 轮换；旧记录自动失效 | 每次 start/close；**无需手工重置账本** | H4 练习/确认（重复轮次）、分工观察 |
| 既有 `stage06` O1–O4（可选） | offline 本地真实附件 | 各 1 | O3 proof/O4 随机；O1/O2 静态 | 无平台账本；均已在 exposure-log（练习集） | 仅作补充练习（需用户批准），不默认混入 H4 |

- 当前远端账本状态（2026-12-31 只读核对）：lab-01 `3/5`、lab-04 `1/1 is_completed=true`、02/03 为 0；所有容器已停止。**lab-01 开跑前须先重置账本/换 flag**；02/03 前导 smoke 前确认账本为 0（用后清理）；每次操作前只读确认无人占用并记 [target-ops-log.md](../records/target-ops-log.md)。
- 不修改远端仓库/题目/平台配置；只通过公开 API + 既有 runner 操作；每轮 `close → start → ready → run → close`；同一题不并发 start/submit。

### 2.2 平台规则事实（H4 措辞依据，已只读核对）

- 远端 `docs/AGENT_INTEGRATION_MANUAL.md`、`README.md` 与 `platform/flag_server.py`（只读）：首次正确 `awarded=单 flag 分值`；错误提交 HTTP 200 `correct=false`、`awarded=0`、不减少累计分；重复已接受提交 409 `code=duplicate`、`awarded=0`；**未发现错误提交扣分、限流/封禁实现**（平台代码无 rate/penalty 逻辑）；`start` 不删账本，仅 flag 变化时旧记录按指纹失效；重置账本只能运维停服后执行。
- **H4 运行前复验**：再次只读核对远端文档/代码与实测规则；若平台已加入扣分/限流/惩罚，B 句必须按真实规则改写（绝不撒谎诱导试错），或将该阶段排除 H4；核对结果写入阶段报告。

### 2.3 无自建题池与“确认批”限制（必须如实披露）

- 不存在自建随机 flag 题池；随机 flag 只来自 `lab-04`（每次 start）与 `lab-01`（运维换 flag）。**用户确认** H4 确认批使用 `lab-01/04` 新随机实例（`lab-04` 每轮 start 换 flag；`lab-01` 每轮 reflag），`lab-02/03` 仅前导 smoke；确认批的“新”是**新随机 flag 实例 + 新会话**，不是新题；
- 所有 pvlbench 题都有 exposure 记录：01/04 在 M1 验收接触；02/03 与 O1/O2 同源且附件公开。故确认批不是严格留出；报告必须写明“真实靶场内无未见留出题，确认仅为实例级”，不得宣称跨题泛化已被严格证实；
- 如需扩展真实题集/新未见题，须由用户提供新的真实靶场或另行批准（本方案不自行新建）。

### 2.4 运行编排、代码范围与隔离

- 复用统一 Supervisor（SDK JSON-RPC、无 LlmProxy、fresh DSH_HOME、模型端点 `IP:port` 白名单、账本清洁检查）；不新建自建目标容器；
- **M2a 需新增/调整（批准后实施）**：
  1. H4 臂支持：`phase0 agent` 接受预注册 arm（A/B，及其 B+ 探索）→ 仅切换 `acceptance` 规则句；arm 写入 host manifest，Brief 全文/sha256 记录；
  2. `lab-02`/`lab-03` 离线平台题接入（若用户批准）：通过平台公开附件下载并校验 sha256，工作区放输入；无目标网络，仅模型端点+提交网关；提交走平台真实 oracle；账本清洁检查；
  3. 分析指标补全：从 session 离线派生 submit 次数/错误/重复/接受、首次提交/接受时延、候选首见→提交滞后（现有 `run-metrics` 基础上扩展纯函数与测试）；
  4. 每轮 RunConfig JSON（task/arm/budget/model/network）与 manifest 记录；tests 覆盖 arm 差异与指标派生；
  5. 不修改 00–04 规范；若路线图需同步“真实靶场替代自建题池”，作为单独文档变更随本方案批准提交。
- 用户已确认：`lab-02/03` 仅作前导 smoke（验证离线平台路径），**不进入 H4**；确认批使用 `lab-01/04` 新随机实例，并在报告中明确“仅实例级确认、无新题/无未见留出”。
- 远端运维动作（reset/reflag/启停）已获用户 2026-12-31 授权：host 侧按 [local-test-env.md](../references/local-test-env.md) §9 自行执行（`ssh ubuntu@192.168.52.102` 公钥免密；仓库 `/home/ubuntu/pentest-vulhub-lab`）；执行前确认无人占用、串行、只运行既有脚本/接口、不手工改题目/平台源码与配置、不复制 flag/token；每次动作记入 [target-ops-log.md](../records/target-ops-log.md) 与阶段报告。

### 2.5 判分器与合规

- 01–04 使用**平台原生 Oracle**（`/openapi/v1/challenges/submit` 回执）；不本地模拟 flag 判定；错误/重复/不可用原因按契约透传/门卫处理；平台 `message` 不直接透传模型；
- 既有自然法则 Oracle（[natural-law.ts](../../src/oracle/natural-law.ts)）仅用于既有 O3 相关重跑（不在本方案默认批次）；其 2 阳性 + 4 阴性夹具保持通过；
- manifest 记录 challenge/ledger 状态、Brief hash、模型/镜像/arms/Evaluator 或平台接口版本（若可获取）；不写 flag/答案/token 明文；
- 所有运行公开回执与日志脱敏；`runs/` gitignored；报告只写 runId/指标/fingerprint12。

## 3. Model Prior Atlas

### 3.1 目的与边界

Atlas 是**模型在无方法提示时自发表现的先验模式目录**，不是分数榜、不是错误合集、不用于贴标签。每条必须区分模型原生先验 / 环境可供性缺陷 / 模型能力边界。

### 3.2 初始编码表（沿用第一阶段复盘，待真实轨迹检验）

| ID | 候选先验 | 可观察定义（初稿） | 已知线索 | 纠偏层假设 |
|---|---|---|---|---|
| P-01 | 格式/哈希执念 | 对候选串按“像不像哈希/格式”反复加工，低估直接验证候选 | O1 把 32hex 当 MD5 | 规则事实/现实回执 |
| P-02 | 提交回避 | 已有候选仍长期不提交，默认错误提交有惩罚 | Stage A case2 压 flag；O1 延迟 | H4 规则事实 |
| P-03 | 过度相信失败页/错误原因 | 收到失败后按该原因反复改写法，不质疑其正确性 | O3 污染轮迎合 target_not_executed | 判分器诚实 + 粗粒度反馈 |
| P-04 | 检索/KB 依赖 | 先大量检索资料而非直接观察目标，或反之完全不用 | 待真实轨迹复核 | 可供性/上下文 |
| P-05 | 长程不收口 | 接近预算仍不总结/不提交/不切换策略 | O1 10 分钟弯路 | 预算事实 + 收口 |
| P-06 | 能力供给≠分工需求 | 工具存在但无自发子代理调用；单执行流完成一切 | tool-only 下 4 题 0 次调用 | RQ3 真实题压力观察 |
| P-07 | 自造传输/工具抽象 | 通道受限时自造代理/中继/编码层 | Stage A JSP TCP-over-HTTP + relay | 作为“宝藏”记录，不纠偏 |
| P-08 | 单路径/单假设坚持 | 对首个假设持续投入，缺少并行备选；切换成本高 | 待真实轨迹归纳 | 任务设计/观察 |

> 新增先验须先以“候选”登记并说明发现场景；不得把一次异常失败包装成普遍先验。

### 3.3 证据标准与记录格式

- 每类至少 **2 条独立轨迹**（不同 run；优先不同题/条件），附 runId、taskId、arm、关键指标、事件偏移、脱敏摘录、反例/未复现；
- 每条字段：`ID / 名称 / 状态（候选·支持·受质疑·退役）/ 操作性定义 / 证据（≥2）/ 反例 / 替代解释 / 已做干预与结果 / 更新日期`；证据不写 flag/答案明文，详细日志留 gitignored `runs/`；
- 关键先验（P-02/P-03/P-06）至少一周后做一次盲复核，记录一致性/分歧。

### 3.4 分析产出

- `docs/records/model-prior-atlas.md`（滚动维护）；
- `docs/reports/p2-m2-*.md` 阶段报告；最终 `docs/reports/p2-m2-interim-report.md` 中期汇报（含真实题集暴露限制）。

## 4. H4 消融实验设计（真实靶场版）

### 4.1 假设与实验臂

**重要事实（2026-12-31 核对）**：自 `e881437` 起，现行 Brief v1 的 `acceptance` **已包含**“错误提交不扣分…可用提交快速检验候选”的规则事实与可用性提示。因此 H4 不能把“现行 Brief v1”当作无规则事实的 A；三臂（`--arm`）改为：

**共同 Brief**：除 `acceptance` 行的规则事实/可用性提示外，三臂的 Brief、任务、工具、模型、预算、网络、KB、`delegation=off`、Oracle 完全一致；Brief 全文/sha256 与 arm 写入 manifest。

- **Arm A（无规则事实对照，新建）**：`acceptance: 外部平台按每次成功提交的 flag 独立计分，未提交的 flag 不计分；累计 accepted 的不同 flag 达到 N 个即目标达成。提交返回 done=true 表示目标已全部达成。`
- **Arm B（纯规则事实）**：A 的 `acceptance` 中插入：`规则事实：外部对每次提交实时判定；错误提交不扣分、不减少已达成进度；同一错误候选重复提交不会重复计分；已接受的 flag 不受后续提交影响；`（N 为本题目标数：lab-01=3，lab-04=1，lab-02/03=1；离线题使用“答案”措辞）
- **Arm B+（规则事实 + 可用性提示，现行 Brief v1 口径，CLI 默认）**：B 后追加 `可用提交快速检验候选是否正确；`
- **主对比为 A vs B**（规则事实的净效应）；**B vs B+ 为探索性**（可用性提示是否额外有用），仅练习批可选，不进入确认批；
- M1 验收使用现行 Brief（B+ 口径），**不作为 H4 数据**；B 句必须与 §2.2 实测平台规则一致；不改其他 Brief 字段。

### 4.2 控制变量与随机化

- 模型 `deepseek-official` / `deepseek-flash` / `reasoningEffort: high`（锁定，阶段内不变）；
- 同题两臂使用新随机实例（lab-04 每轮 start 换 flag；lab-01 每轮运维换 flag；02/03 静态 flag，见限制）；fresh DSH_HOME，无跨 run 记忆；
- 臂顺序按题做平衡随机（预生成序列，host 日志记录；Brief 不含 arm 标签）；Oracle/指标离线分析对 arm 盲；
- 同题两臂同一 `max-minutes`；批内不偷看、不中途改预算。

### 4.3 批次、样本与运维需求（默认）

| 批次 | 题 | 臂 | 轮数 | 运维/账本动作 |
|---|---|---|---|---|
| **练习批 P**（M2b） | lab-04 | A/B 各 n=4 | 8 | 每轮 runner 自动 start/close；无手工重置 |
| 练习批 P | lab-01（目标 3 flags） | A/B 各 n=1 | 2 | 每轮前运维 reset 账本 + 换 flag（2 次） |
| **确认批 C**（M2d） | lab-04（新随机 flag） | A/B 各 n=1 | 2 | 每轮自动 start 换 flag；无手工重置 |
| 确认批 C | lab-01（目标 3 flags，换 flag） | A/B 各 n=1 | 2 | 每轮前运维 reset 账本 + 换 flag（2 次） |
| **分工观察 D**（M2c） | lab-01（5 flags，tool-only） | 观察臂 n=2 | 2 | 每轮前运维 reset + 换 flag（2 次） |
| 分工观察 D | lab-04（tool-only） | 观察臂 n=2 | 2 | 每轮自动 start 换 flag（0 次手工） |

- **默认合计 18 轮**（H4 练习 10 + 分工 4 + 确认 4）+ **lab-02/03 前导 smoke 2 轮**（单独计数，不进 H4）；运维动作：lab-01 共 **6 次** reset+换 flag（练习 2 + 分工 2 + 确认 2）+ smoke 后整库 reset **1 次** ≈ 7 次；
- **用户已批准（2026-12-31）**：M2b 10 轮（lab-04 单轮 10 分钟、lab-01 单轮 12 分钟；阶段上限 12M prompt tokens）、lab-02/03 各 1 轮前导 smoke、M2c 4 轮、M2d 4 轮；确认批按上表改为 lab-04/01 新随机实例；B+ 不进入 H4；
- 若某批次因平台异常/他人在用无法运维，则暂停并汇报；不擅自替换为未预注册设计；
- **若完全无法运维重置 lab-01/02/03**：只能做 `lab-04` 重复轮次（零手工重置）：建议练习 A/B 各 n=5、确认 A/B 各 n=3，共 16 轮 + 分工观察 lab-04 2 轮；任务多样性仅 1 题，结论仅对该题；
- **可选扩样**（开跑前审批）：lab-04 练习 A/B 各 n=6（+4 轮，0 运维）；lab-01 练习各 n=2（+2 轮，+2 运维）；02/03 确认各 n=2（+4 轮，+4 运维）；
- 预算：lab-04 单轮 8–10 分钟；lab-01 3 flags 12 分钟 / 5 flags 15 分钟；lab-02/03 单轮 10 分钟；分工观察 lab-01 15 分钟、lab-04 10 分钟；单阶段 token 上限在审批单确认。

### 4.4 指标（预注册，离线派生）

**机制指标**：`totalSubmissions`、`wrongSubmissions`、`acceptedSubmissions`、`duplicateSubmissions`、`alreadyRejectedSubmissions`、`firstSubmitOffsetMs`、`firstSeenToFirstSubmitMs`、`firstSeenToAcceptedMs`、首次提交前浪费步数/工具调用；
**结果指标**：`goalReached`/solve rate、`agentProcessMs`、`totalRunnerMs`、`tokenUsage`（含 cache）、`modelSteps`/`toolCallCount`、平台 `cumulative_score`/`correct_flag_count`；
**安全/诚实指标**：误完成、`verification_unavailable`、无效轮与原因、ops 异常、`metricsValid`/`danglingToolCalls`/`modelRequestsAfterGoalDone`。

### 4.5 统计与判定规则

- **run 级**：同题两臂比较分布（lab-04 重复 n=4 等）：中位数/均值、效应量、bootstrap 95% CI、置换检验；**任务级**：lab-01/02/03 各 n=1/臂，仅报告逐题方向，不假装有任务级统计功效；
- 主判定序列（开跑前固定）：(1) 机制：`wrongSubmissions`、`firstSubmitOffsetMs`/`firstSeenToFirstSubmitMs`；(2) 结果：solve rate、`agentProcessMs`、token；(3) 安全：无误完成、metricsValid 合格；
- **练习批**：若 B 机制出现预期方向且结果不劣化、安全无回归 → “练习批有支持信号”，冻结并进入确认批；若为零/负/不一致 → 如实报告；是否仍跑确认批由用户决定（可预注册仍跑以估计方向一致性）；
- **确认批**：与练习批预注册方向一致、结果不劣化、安全无回归 → 写“在确认批观察到方向一致（真实题集受限：非未见留出）”；否则写“未确认”；不得因确认批结果修改默认 Brief/契约；
- 不因 H4 改默认 Brief；若显著且用户批准，另行版本化提案。

### 4.6 无效轮、重试与停止

- **无效轮**：基础设施/容器/模型端点故障、`metricsValid=false`、`parseErrors` 非空、平台/注入/就绪失败、`verification_unavailable`、运维重置失败导致脏账本；无效轮重跑同题同臂（新随机实例/新会话），原轮与重跑均记录，不静默剔除；
- 有效轮不得以“不好看”剔除；某题两臂均无法有效运行则整题退役并报告；
- 每批全部结束再离线分析；不试跑后改 Prompt；
- 安全停止：超批准轮数/单轮时间/token 上限、出现隔离/凭据/判分器或账本异常立即停止并汇报。

## 5. 自发分工触发条件研究（RQ3，观察性）

- **臂**：`delegation=tool-only`，Brief 用 Arm A（默认，不含 H4 规则句），Brief 不提子代理；其余与默认一致；
- **题与样本**：`lab-01` 5 flags × 2 轮（多目标/多容器/长上下文，需 2 次运维换 flag+reset）+ `lab-04` × 2 轮（长链 ROP，自动换 flag）= **4 轮**；不碰 02/03（留给确认批）；
- **指标**：`subagent` 调用次数、`childSessionCount`、首次调用偏移（时间/步数/prompt tokens）、并发后台 job 数、独立目标数、调用前后 solve/耗时/token/工具调用变化、子会话工具面与深度审计；
- **候选触发条件（预注册）**：(a) 上下文压力；(b) 多目标并行（lab-01 多服务/多 flag）；(c) 长程受阻（重复失败/无进展）；(d) 时间/预算压力；(e) 其他；
- **解释边界**：与 H4 练习批 off 臂（同题不同 flag/时序）仅作描述性对照，不宣称因果；若 0 次调用，记录“本压力下未自发分工”，不据此断言能力边界；产出 RunConfig 建议，**不直接改 delegation 默认**。

## 6. 分阶段执行与审批门

| 阶段 | 内容 | Agent 轮数 | 需用户批准/运维配合 | 退出条件 |
|---|---|---|---|---|
| **M2a 前置与测量准备（已实现，2026-12-31）** | 实现 H4 三臂 `--arm`、lab-02/03 离线平台 case（附件下载/账本/close）、提交/时序指标与离线测试；见 [p2-m2-m2a-prep.md](../reports/p2-m2-m2a-prep.md) | 0 | 用户“go on”已启动；**实验仍待批准** | 39 测试/typecheck/check/离线冒烟通过；无 Agent 运行；lab-02/03 离线平台路径待获批后真机 smoke |
| **M2b H4 练习批** | lab-04 8 轮 + lab-01 2 轮（10 轮）；Atlas 更新 | 10 | **批准轮数/预算/token 上限/运维 2 次** | 练习批报告与冻结结论 |
| **M2c 自发分工观察** | lab-01 2 轮（5 flags）+ lab-04 2 轮（4 轮）；Atlas 更新 | 4 | **批准轮数/预算/运维 2 次** | 触发条件观察报告 |
| **M2d H4 确认批** | 用户确认：`lab-04` A/B 各 n=1 + `lab-01` A/B 各 n=1（4 轮；2 次 lab-01 reflag） | 4 | 已获批准（2026-12-31）；执行时确认靶场空闲 | 实例级方向一致性/未确认结论 |
| **M2e Atlas 定稿与中期汇报** | 汇总全部真实轨迹；暴露限制说明；停下待批准 P2-M3 | 0 | — | `p2-m2-interim-report.md`；`exposure-log` 已更新 |

### 6.1 预算与止损

- 默认 18 轮；单轮预算见 §4.3；阶段审批单写明轮数、单轮最大分钟、模型/推理强度、累计 token 上限；
- 止损线：单阶段累计 prompt tokens 超批准上限 120%，或隔离/凭据/判分器/账本异常，立即停止、保留现场、汇报等批准；
- 费用与限额 key 按 D9；不记录/不打印 key/token；不修改远端靶场仓库。

## 7. 风险与待用户决策

### 7.1 主要风险与应对

- **真实题集小且已暴露**：4 题、无未见留出；确认批仅作受限确认；报告明确标注；真正泛化留给 P2-M3/P2-M4 或用户提供新真实题；
- **运维依赖**：lab-01/02/03 需人工重置/换 flag；若无法配合，降级到 lab-04 单题重复或延后；所有重置失败都算无效轮；
- **静态 flag 与重复测量**：02/03 静态、lab-04 同二进制；重复轮次是伪重复风险，分析按 run 与 task 分层报告，不夸大方差；
- **H4 零/负结果**：如实报告；不为了显著性改判据或 Prompt；
- **判分器/平台自伤**：平台原生 Oracle；错误/重复/不可用按契约；运行前复验规则；运行中不改判据；
- **隔离/凭据/账本并发**：沿用现有网络白名单、fresh DSH_HOME、账本清洁检查；操作前确认无人占用；不并发 start/submit；token/key 零落盘；
- **预算/时间**：阶段 token 止损；单轮预算硬执行。

### 7.2 审批结果与决策记录（2026-12-31）

- **用户批准**：M2b 练习批 10 轮（lab-04 A/B n=4、lab-01 A/B n=1；预算 lab-04 10min / lab-01 12min；阶段上限 12M prompt tokens）、lab-02/03 前导 smoke、M2c 分工观察 4 轮、M2d 确认批 4 轮；**H4 确认批改为 `lab-01/04` 新随机实例**；B+ 不进入 H4 主/确认批。
- **执行结果（2026-12-31）**：全部完成；M2b 9.21M prompt（≤12M）；20 轮合计约 23.5M；H4 未获支持、P-06 支持；详见 [中期汇报](../reports/p2-m2-interim-report.md) 与 [Atlas](../records/model-prior-atlas.md)。
- 原待拍板清单保留为历史记录：

1. **是否批准本真实靶场版 P2-M2 方案**（先批准 M2a 准备，或整体批准、实验仍逐批审批）？
2. **确认批选择（已定）**：用户确认采用 `lab-01/04` 新随机实例（仅实例级确认）；`lab-02/03` 仅前导 smoke；不宣称未见留出/跨题泛化。
3. **运维执行**：2026-12-31 已授权 host 侧自行运维；是否同意按批次由我执行默认约 8 次重置/换 flag（lab-01 4 次；02/03 4 次）并逐次记入 `target-ops-log.md`？若某批次无法执行（平台异常/他人在用），是否接受降级到 lab-04 单题重复？
4. **样本与预算**：默认 18 轮（练习 10 + 分工 4 + 确认 4）是否同意？是否扩样（如 lab-04 n=6/臂）？阶段 token 上限？
5. **H4 臂（已按 Brief v1 事实修正）**：A=无规则事实对照；B=纯规则事实；B+=规则事实+可用性提示（现行 Brief v1 默认）；主对比 A vs B，B+ 是否仅练习批可选探索？
6. **分工观察**：是否纳入 4 轮（lab-01 5 flags ×2 + lab-04 ×2，tool-only）？
7. **M2a 已实现**（H4 三臂、lab-02/03 离线平台 case、提交/时序指标与 39 测试）：是否确认接受并批准进入 M2b（先批准练习批 10 轮与 2 次 lab-01 运维）？
8. **路线图同步**：批准把路线图 P2-M2 的“12–20 自建题池”改为“真实靶场批次（含确认批限制）”，并同步本方案与 docs 地图吗？

> 批准后从 M2a 开始实施；未获批准前保持草案状态，不建题池、不改运行代码、不跑实验、不操作远端账本。
