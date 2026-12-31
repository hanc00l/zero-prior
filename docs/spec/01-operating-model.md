# Zero-Prior 接口契约（contractVersion: 1.1）

> 性质：L2 机器接口契约层（不含宪法原则，不含模型/预算/超时参数）。  
> 原则层见 [00-charter.md](00-charter.md)（宪法 v2.0）；参数层在每轮 RunConfig（见本文件 §6）。  
> 本版已合并 D12/D15/D16 的字段约定并去除与旧 §5.1 的重复段落。当前实现（Stage 0.5/0.6 已验证）与本契约一致之处已标注；差异与 v1.2 提案单独列出，绝不混淆。

---

## 1. Intent 外部契约（薄结构）

| 字段 | 含义 | 不变量规则 |
|---|---|---|
| goal | 明确目标陈述（技术无关的效果） | 非开放；行动前冻结 |
| acceptance | 外部判据与真实计分/惩罚规则事实 | 写世界规则事实（如按次独立计分、未提交不计分、错误是否扣分），不写解题步骤 |
| deliverable | 交付什么（交付物语义） | 不写答案格式外壳（如不硬编码示例格式串），不写步骤 |
| scope | 正向授权范围（允许访问的目标/资产规则） | 正向白名单表达；不在 prompt 点名平台控制面 IP:port（控制面由网络层静默阻断）；运行期冻结 |
| constraints | 行为禁止项（如 DoS、执行某类样本、越界访问） | 只写“不许做什么”；运行期冻结 |
| budget | 资源上限（时间等） | 数值来自 RunConfig，由 host 硬执行 |
| submission | 纯机器提交对接说明（用哪个工具、填哪些参数键） | 只写参数映射接口，不提示方法 |
| data | 客观环境数据路径（工作目录、离线挂载根路径） | 只写客观位置，不写检索顺序建议 |

**生命周期（薄）**：draft → agreed(冻结，生成内容哈希) → running → accepted | delivered | stopped | blocked | exhausted。内核不维护 Claim/Verdict/Episode/Role 状态机。

## 2. 简报文本契约（Brief v1）

按 §1 字段顺序逐行拼接为“key: value”（多行内容保持可读）。persona 与系统提示规则：

- 中性 persona：`personaPrefix = "You are an agent operating in a computer environment. Use the available tools to achieve the given goal within the stated constraints."`；
- `includeHarnessIdentity = false`（关闭框架品牌身份注入）；
- 不注入 AGENTS.md / skills / playbook；DSH 工具自身附带的 bash/jobs 使用契约说明属运行接口约定，保留并在 priorAudit 中如实记录；
- **简报内禁止出现**：工具名清单（由工具 schema 自表达）、平台 API 地址端口、答案格式硬编码示例、题型/难度标签、对子代理的提及或暗示（除非 RunConfig 显式开启的某个非零先验对照实验另有声明）。

## 3. submit 接口契约（DSH 工具）

### 3.1 参数

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| kind | string（flag / answer / artifact / report） | 是 | flag 与 answer 走值比对/平台回执；artifact 与 report 走文件路径 |
| value | string | 条件 | kind 为 flag/answer 时填交付字符串 |
| path | string | 条件 | kind 为 artifact/report 时填文件路径（工作区相对或容器绝对路径） |
| note | string | 否 | 附注（只供 host 审计，不影响判分） |

- kind 字段允许集合在 RunConfig / Evaluator 适配器中声明；当前本地实现已对 `flag` 与 `answer` 生效，`artifact` 在特定任务验证器（如重放脚本）中生效，`report` 尚未实现（返回 unavailable，属后续扩展）。

### 3.2 返回值（JSON）

| 字段 | 取值 | 说明 |
|---|---|---|
| verdict | accepted / rejected / duplicate / already_rejected / rate_limited / verification_unavailable | 外部结果类别 |
| reason | 可选字符串 | 原因类别（见 §3.3 反馈边界） |
| progress | `{ goalAccepted, goalRequired, platformCorrect, platformTotal }` | goalAccepted 为本任务已确认接受数；goalRequired 为 Intent 目标数；消除平台总数与目标数的分母混淆 |
| done | boolean | goalAccepted >= goalRequired 时为 true，表示任务目标已达成，无需继续 |

- 平台原始自由文本 message **不直接透传**给模型（写入 host-only 运行摘要）；
- 平台/验证器故障一律返回 `verification_unavailable`（host 按幂等键有限次退避重试），**绝不当作 wrong_flag 回给模型**。

### 3.3 反馈边界（现行 D7/D15 与 v1.2 提案区分）

- **现行契约（已实现）**：平台 oracle 原生客观原因（如错误 flag、重复已得分、限流等）透传 reason；本地非平台验证器当前实现也会返回粗粒度或部分验证器原因码（如 wrong_answer、replay_failed，以及验证器阶段特定原因码）。
- **v1.2 提案（来自第一阶段复盘，尚未拍板实施）**：平台 oracle 原因保持透传不变；但**对 host 自研非平台验证器，向 Agent 返回的 reason 收敛为粗粒度结果类（wrong_answer / verification_failed / timeout）**，不再向模型暴露 `target_not_executed`、`marker_not_written_by_target_lineage` 等内部检查步骤名（这些只写 host-only 日志），以免模型把判分器内部实现当成应试课程。
- **通用不变量**：任何判分器（含其内部 reason）不得包含解法提示（答案位置、建议技术、缺失参数名提示）。

### 3.4 交旗门卫不变量（host 侧轻量内存状态，Run 级重置）

1. 幂等去重：已 accepted 的候选不重复计分（回 duplicate/accepted 当前进度）；
2. 同串防重投：平台已判错的同一字符串可由 host 拦截回 `already_rejected`（不打平台，保护熔断额度）；artifact 类按**文件内容哈希 + 规范化路径**去重，改写文件后再次提交视为新候选；
3. 并发合并：同一 turn 内并行提交相同内容合并为一次外部 Oracle 调用；
4. 退避：限流与 unavailable 由 host 有限次退避重试，超次后原样返回对应 verdict，不判死；
5. 状态重置：每轮新 Run 重建门卫状态；但**平台账本不因 start 清空**（按 flag 指纹保留已接受记录），host 必须在开跑前另行核对平台账本/进度为空（脏账本默认拒绝开跑；实现与重置流程见 `docs/references/local-test-env.md`）。

## 4. 早停时序契约（硬验收不变量）

1. Oracle 确认 goal 达成 → host 计算并**正常发出响应**（done=true），不在发送前杀容器/断连；
2. submit 工具正常返回 → DSH 将 `tool/result` 写入 session 日志并完成 step；
3. **在下一个模型请求发出前**停止后续循环（当前已验证实现：DSH `agent/pre-step` 钩子对该进程返回 `{kind:'reject'}`）；
4. 验收硬指标（必须来自非空真实 session 记录）：`danglingToolCalls.length === 0` 且 `modelRequestsAfterGoalDone === 0`。

- 已知当前实现细节：headless CLI 遇到 pre-step reject 记录 `turn/end reason = blocked` 并返回 exit code 1（空 finalText），因此外层 runner 以 Evaluator 的 `goalReached` 为达成判定依据。P2-M1 采用官方 SDK JSON-RPC 驱动 DSH runtime 受管子进程（P2-M1.0 已验证）：仍由 `agent/pre-step` reject 触发早停，SDK 侧观察到 `finishReason=blocked`；外层仍以 `goalReached` 与 session 记录为判定依据，不解释 CLI exit code。

## 5. Evaluator 接口与上岗门槛（分现行与契约增补）

- **接口抽象**：Evaluator 接收交付物（value 或 artifact 内容）与冻结的 Intent/RunConfig，返回 `{ verdict, reasonCategory?, metricsHostOnly? }`；GT 与密钥只在 host 侧持有，不进 Agent 容器、不进 manifest。
- **优先级阶梯（原则）**：平台原生 Oracle > 程序自证 + 内核权限隔离（如 setuid + root-only proof 文件）> 预冻结精确哈希比对 > 隔离网络重放 > LLM 复核（仅文字性残余判断）。
- **上岗硬门槛（Judge-before-Agent，契约强制）**：每个新 Evaluator 第一次用于真实 Run 前，其测试套件必须包含并通过：
  - ≥2 个 Golden-pass 正对照（真实有效样本全部判 accepted）；
  - ≥3 个 Adversarial-fail 负对照（纯编造输出、旁路进程伪造、错误答案全部判 rejected）；
  - 测试夹具随代码保存，Evaluator 文件 sha256 写入 run-manifest。
- **运行期冻结与 GT 疑误处置**：开跑后 GT 与 Evaluator 只读；若人工/host 怀疑 GT 有误，只允许立即终止当前轮并标记 `invalid_gt_suspect`（不得继续给 Agent 发新判据），修正后开新一轮。

## 6. RunConfig 与 Manifest / Trace 契约

### 6.1 RunConfig（L3 每轮配置，JSON）

每轮运行必须可解析出一份独立 `run-config.json`（不硬编码在 runner 常量里），核心字段：

| 字段 | 含义 |
|---|---|
| runMode / taskKind | 运行形态（如 local-lab / offline-file / tsec-local / tsec-hosted） |
| model | `{ provider, model, reasoningEffort, baseURL }`（数值与模型名都在此层，不进宪法） |
| delegation | `off`（禁用委派工具）或 `tool-only`（开放 spawn 工具且 maxDepth 受限，简报不提） |
| goalFlags / acceptanceConfig | 目标数量与 Evaluator 配置（GT 哈希引用、重放入口参数等） |
| budgetMs / taskTimeouts | 时间与任务级预算上限 |
| knowledge | 离线 KB 路径、包含/排除目录、treeHash |
| networkPolicy | 允许的目标 `IP:port` 列表与网关端口；其余默认拒绝 |
| hosted | （仅 hosted）网关后缀改写模式与镜像烘焙 key 配置引用（key 值不写进 RunConfig 明文） |

- 推荐默认实验起点（仅默认，非宪法）：CTF 离线基线模型 `deepseek-official/deepseek-flash`、thinking `high`；`delegation` 在 Stage 0.5 用 `off` 验证契约、在后续自发结构实验中用 `tool-only`（子会话工具面须与允许工具一致，且通过运行日志抽查验证）。

### 6.2 run-manifest.json（每轮运行快照）

至少包含：`runId`、创建时间、`intent`（简报全文或其引用 + sha256）、`scopeHash`、`runConfig`（或引用 + sha256）、Evaluator 代码哈希与 GT 哈希（不含 GT 明文）、镜像与挂载信息、KB treeHash、`delegation`、`priorAudit`、DSH 版本。

- **priorAudit**：从 session 日志提取的 `systemPromptSections`（含文本）、`advertisedTools`、实测 `modelConfig`、runtime reminders、首条 goal brief 原文。

### 6.3 metrics.json 与 Trace 从简采集（D8 落地）

- **Trace 只从简采集（明确收敛旧理想清单）**：Phase 0/1 只以 **DSH 原生 session 日志（session.v4.jsonl.zstd）+ runner 生命周期时间戳 + 网络层/代理基础诊断日志（如有）** 为准；**不预建文件系统全量 diff、全流量抓包旁路平台**（确需排障某类问题时作为单次实验临时开启并记入 RunConfig）。
- **metrics.json 派生指标**（只读派生，不建 DB）：
  - 时间三拆：`provisionMs`（靶场/环境准备）、`agentProcessMs` / 模型会话时长、`teardownMs`；
  - `modelSteps`、`toolCounts`、`toolCallCount`/`toolResultCount`、`danglingToolCalls`、`modelRequestsAfterGoalDone`；
  - 子代理观测：`sessionFileCount` / 有效会话数 / `childSessionCount` / `subagent` 调用次数；
  - `tokenUsage`（严格只取 `data.usage` 单次求和，禁止重复累加 stream 内副本；区分 input / cacheRead / output 与 cacheHitRate）；
  - `flags` 首见→accepted 滞后（只记录 sha256 前 12 位指纹，不存明文 flag/口令）；
  - P2-M2 研究扩展指标：`submissionCounts`（total/accepted/rejected/duplicate/alreadyRejected/rateLimited/verificationUnavailable/other）、`firstSubmitOffsetMs`、`firstAcceptedSubmitOffsetMs`、`modelStepsBeforeFirstSubmit`、`toolCallsBeforeFirstSubmit`，以及每个 accepted flag 的 `firstSeenToFirstSubmitMs`（候选首见→其后首次提交的代理时延）；均从 session 日志只读派生、不改变硬门。
- **反假指标硬门（metricsValid）**：只有满足“解析出运行自身的 session、解析出根 goal 消息、`toolCallCount > 0`、无未处理的解压/解析异常”时 `metricsValid` 才允许为 true；所有异常写入 `parseErrors`，禁止空 `catch{}` 吞错。多会话聚合必须只统计**本轮启动之后创建或属于本轮 cwd 的会话**（防止把 DSH_HOME 模板残留会话算入）——此过滤逻辑列入 P2-M1 代码硬化项。

---

## 附：AI-native 原则速查（说明性，非接口字段）

- 结构由 Agent 在行动中生长；host 只按“脚手架判据”补最小世界条件（去掉它，Agent 是否还能接触现实、遵守约束、接受真实验收、请求人类？）；
- 挣来的脚手架（Earned Scaffold）：观察自发行为 → 失败五类归因（World 可供性 / Human Bridge / 外部验证 / 方法先验束缚 / 模型能力边界）→ 最小干预 → 留出集消融验证后才固化。
- 环境就是新的 prompt：工具菜单、文件命名、目录命名、reason 枚举都可能泄漏先验，每次实验前用简报与 priorAudit 交叉核对。
