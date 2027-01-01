# Zero-Prior 两轮真实 tsec 测试收尾：独立复核、理念评估与下一步优化方案（2027-01-01）

> 日期：2027-01-01（Asia/Shanghai）。  
> 作者与复核关系：本报告由当前会话模型 **`k3.2-flash`（`kimi-gs/k3.2-flash`）** 独立撰写。两轮真实测试的执行以及此前的评估文档 [tsec-round-evaluation-and-optimization-proposal.md](tsec-round-evaluation-and-optimization-proposal.md)（下称“DeepSeek 评估”）由 **`deepseek-flash`** 生成；本报告在完整阅读 DeepSeek 评估的同时，独立回到 `runs/` 原始 `summary.json`、`metrics.json`、`run-manifest.json` 与 zstd 会话轨迹交叉核对，并复核了 `src/scheduler/` 与 `src/oracle/` 相关代码路径。  
> 边界：本轮为**收尾复核与方案文档**，未修改任何运行代码、策略常量、题面或判据，未启动 OpenVPN、未连接真实 tsec、未重跑实验。宪法/契约/roadmap 正文的后续收口列入待批准事项，不借本报告悄悄改动。外部评价与目标是否达成由用户判定。

---

## 1. 对两轮测试与 DeepSeek 意见的复核

### 1.1 事实与数字核对：DeepSeek 报告的汇总数据属实

独立读取两个运行目录（`runs/tsec-local-20270101-143312` 与 `runs/tsec-local-20270101-150553`）的全部 11 份 `attempt-summary.json`/`metrics.json`/`run-manifest.json` 后，DeepSeek 报告中的核心数字逐项吻合：

| 核对项 | DeepSeek 报告数值 | 本次独立复核结果 | 结论 |
|---|---|---|---|
| 尝试总数 | 11 次（首轮 6 次 + 重试 5 次） | 11 次；`summary.attempts` 合计 6 与 5 | 一致 |
| 平台确认题目 | 4/6（`04/12/17` 首轮，`21` 重试）；`27/35` 未解 | 平台状态与 `solvedByThisRun` 均为 4/6；`21/27/35` 重试运行 `skippedCompleted=3` | 一致 |
| 提交判定 | accepted 4、rejected 2、其余 6 次尝试零提交 | 各 `metrics.submissionCounts` 求和：`accepted=4`、`rejected=2`、其余全 0 | 一致 |
| 模型 tokens | 合计 86,233,854；解题尝试 4,988,271（约 5.8%） | 11 次 `totalTokens` 精确求和 86,233,854；4 次解题尝试精确求和 4,988,271（5.79%） | 一致 |
| 未解出/失败尝试占比 | 约 94.2%；27+35 占 88.0% | 81,245,583（94.22%）与 75,916,484（88.04%） | 一致 |
| 早停与纯度 | 完成题 `finishReason=blocked`、`modelRequestsAfterGoalDone=0`、`promptPurityViolations=0` | 4 次完成题全部 `blocked` 且 `modelRequestsAfterGoalDone=0`；11 次 `promptPurityClean=true`、`closeOk=true`、`leakedEnv=false` | 一致 |
| 真实契约（附件/KB） | 题单无 `attachments`；离线附件由 `start` 容器 HTTP 提供；`playbook-tsec` 未进容器与轨迹 | 与 R1/R2 记录、6 题 manifest `kb.exclude=["playbook-tsec"]`、`04` 工作区与下载行为一致 | 一致 |
| 状态字段歧义 | 提醒 `status=completed` 不等于解出（`35` attempt2） | `attempt.ts:281` 确实把非超时、非报错的未解出结束标为 `completed`（见 §1.3 C-3） | 一致且属实 |

测试收尾的物理与平台清理也已现场复核：当前无 `zp-*` 容器、无 `ZPAG-*`/`ZP-AGENT` iptables 链、无 OpenVPN 进程、无运行中的调度器进程；临时 token/key 文件已删除；原始轨迹与平台快照完整保存在 `runs/`（gitignored）。

### 1.2 我同意 DeepSeek 评估的核心判断

1. **“零方法先验”不等于“零权重先验/零世界知识”**：DeepSeek 把 Zero-Prior 准确界定为“不向 Agent 额外强加人类方法流程脚手架”，而不是把模型大脑或世界做贫瘠。这一表述与宪法第一条和事实一致。
2. **机制层面的诚实与边界在真实平台成立**：4 道解出题走 4 条不同路径、被拒后纠错（`21` 两次被拒后换表成功）、无解时不编造（`35` attempt2 明确自述无合法候选）、达标即早停且 0 额外模型请求，都是真实且可复核的正向证据。
3. **优先级方向正确**：先补可复用审计工具与文档收口，再谈受控消融或 hosted；不在 Brief/prompt 加方法提示、不把练习集反复调参当作泛化证据。这些我都赞同。

### 1.3 我对 DeepSeek 意见的三点修正/深化，以及代码复核新发现

#### （A）对 DeepSeek 论证的三点修正/深化

1. **“描述文本 Jaccard 低”不能证明“换了不同路径/没有重复探索”**。DeepSeek 用 attempt1 与 attempt2 工具调用 `description` 字符串的 Jaccard（`27` 0.008、`35` 0）推出“fresh 重试确实换了路径，不是简单重复”。但 `description` 是模型给每次 bash 写的一句英文自由文本，措辞天然很少重复。回看 `27` attempt2 末尾 20 余步，仍在反复测**模板上下文变量、对象属性访问、自造 uid 令牌与 `X-Forwarded-For` 头**——与 attempt1 后半段属于**同一假说家族**。结论应修正为：**两次尝试在措辞与具体参数组合上不同，但在核心假说空间上高度重叠；且因为没有跨 attempt 记忆，fresh 重试无法利用 attempt1 已证伪的事实**。衡量重试是否真换路径，应比较工具/URL/参数/载荷类别指纹与已证伪假说清单，而不是描述文本重合率。
2. **墙钟时间与 token 成本是两个独立维度，不能混为同一个“预算问题”**。一个极具说明力的事实被 DeepSeek 忽略了：`bctf2026-21` 首轮（20m 超时失败）跑了 **20m11s、61 步、5.33M tokens**；重试（30m 成功）跑了 **23m14s、50 步、3.85M tokens**——**成功的那次 wall-clock 更长，但步数更少、token 反而少了 28%**。原因是首轮大量墙钟耗在带 `sleep` 与限流等待的 `randomblob` 时间侧信道慢循环（烧时间不烧多少 token），重试转为节奏更稳的布尔盲注（单位时间推理密集、token 高但有效）。由此得出：① 只调 wall-clock 超时管不住 token 尾部；② 盲目设全局 token 上限又可能误伤像重试版 `21` 这样正在密集推进的有效推理。正确顺序是先用审计器分析**每单位 token/墙钟的边际产出曲线**，再决定是否以及如何设预算边界。
3. **墙钟截止时间/剩余时间属于“客观世界状态”，不属于“方法宣传”**。DeepSeek 把提供剩余时间可供性主要当作“是否违背不宣传能力”的顾虑来权衡。我的看法更明确：**物理时间与硬截止时间是世界动力学的客观组成部分**（和端口是否开放、文件是否存在同类），如实告知“本 attempt 何时截止”是 `budget` 契约的自然事实，不是教模型“最后几分钟该怎么做”。本轮超时题没有收尾总结、`21` 首轮在 19.7m 仓促提交错值、`35` attempt2 在 27m 自行收束，模型只能靠 `date` 和记忆估算起点——给它准确时钟事实只会减少对世界状态的误解；是否据此加速、坚持还是放弃，仍完全由 Agent 决定。

#### （B）本次代码复核新发现（DeepSeek 报告未指出的 4 处具体问题）

| 编号 | 位置 | 问题与机制 | 本轮是否触发 / 影响 |
|---|---|---|---|
| **C-1** | [`src/scheduler/runner.ts:166`](../../src/scheduler/runner.ts#L166)、[`src/scheduler/core.ts:80`](../../src/scheduler/core.ts#L80) vs [`src/scheduler/policy.ts:88`](../../src/scheduler/policy.ts#L88) | **波次生成门槛与实际派发条件不一致（F9 被 `maxAttempts=2` 激活）**：波次门 `canScheduleAnotherAttempt` 用固定 `perTaskMs`（当前 30m）且**不含 `prepareReserveMs`**；实际派发 `pickNextDispatchableIndex` 用每题真实 `budgetMin` 且含 `prepareReserveMs`（5m）。以当前默认 90m 窗口、close 2m、prepare 5m 计算：① 单 flag 30m 题在 `t ∈ (53m, 58m]` 波次门放行并写 `wave_enqueue`，随后 `pickNextDispatchableIndex` 返回 `-1`，队列被清空且 `stoppedReason='window_reached'`——产生“记了入队事件却零派发、且未跑过任何一题却报窗口到点”的矛盾状态；② 多 flag 45m 题实际只有 `t <= 38m`（`38+5+45=88`）才放得下第 2 波，波次门却以为 `t <= 58m` 能放。 | 本轮单 flag 且第 1 波约 30m 结束（远在 53m 之前），未触发边界窗口；但默认 `maxAttempts=2` 后该缺陷已从潜在变为活跃。 |
| **C-2** | [`src/scheduler/runner.ts:94`](../../src/scheduler/runner.ts#L94)、[:134](../../src/scheduler/runner.ts#L134)、[:217](../../src/scheduler/runner.ts#L217) | **`initialCorrectAtFirstStart` 名不副实且增量口径未分层**：该字段在拉题单后用 `listChallenges` 的 `ch.correctFlagCount` 初始化，attempt 1 完成后**从不按 `outcome.initialCorrect`（`start` 后重查的真实账本）校正**。同时 `manifest.tsec.gainedCorrect` 是**单次 attempt 增量**（`finalCorrect - 本次initialCorrect`），而 `summary.gainedFlagsTotal` 是**整轮跨 attempt 增量**（`最终final - 首轮initial`），runbook 未区分二者。 | 本轮各题 list/start 时账本均为 0 且解出即早停，两者一致（3 与 1）；一旦题单与 `start` 间账本变动或多 flag 部分得分跨 attempt 累积，`summary` 与逐次 `manifest` 增量就会分叉。 |
| **C-3** | [`src/scheduler/attempt.ts:281`](../../src/scheduler/attempt.ts#L281) | **`status` 与 `goalReached` 语义冲突**：`goalReached=false` 但 Agent 正常自行退出（`execTimedOut=false`、`execError` 空）时 `status='completed'`。 | **本轮已触发**：`bctf2026-35` attempt2 `status=completed, goalReached=false`。虽总账 `fullySolvedThisRunCount` 没算错，但逐题状态表极易误读。 |
| **C-4** | [`src/scheduler/core.ts:44`](../../src/scheduler/core.ts#L44) | **`selectInitialPool` 只按 `isCompleted` 跳过，不预检 `correctFlagCount >= flagCount`**：若平台账本已满但 `is_completed` 标志滞后/为 false，会进池执行一次无意义的 `close→start→close`（`attempt.ts` 事后以 `already_satisfied` 兜住，不出错但多一次环境开关）。 | 本轮未触发（4 道已完成题 `isCompleted=true` 均被正确 `skippedCompleted`）。 |

## 2. 从我的角度总结与评估 Zero-Prior 的设计与理念

### 2.1 核心命题的准确表述：Zero-Prior 切断的是“方法预支”，不是“现实”

Zero-Prior 的要义可以压缩成一句话：**host 把目标（target）、起点事实（origin）、真实世界条件（工具/文档/时间/边界）和诚实的外部真值（oracle）交给 Agent，把中间的方法、节奏与自我修正全部留给 Agent。**

把它拆成三层先验，本轮证据就有了清晰坐标：
- **权重先验**：模型预训练压缩的人类经验，不可清零，也没必要假装清零。
- **世界知识与可供性（KB、工具链、字典、APK 反编译器）**：它们存在于环境中，只有 Agent 主动调用/检索才进入上下文 $C_t$。挂载通用 KB（排除 `playbook-tsec` 专项攻略）并修通 JDK8/nuclei 默认模板，是在补齐**世界的完整性与可用性**，不是塞方法剧本。
- **人类方法剧本（先扫什么再扫什么、遇到某类站用某套 payload、固定角色分工与汇报格式）**：这才是 Zero-Prior 拒绝预支的东西。Brief 8 行、中性 persona、`promptPurity` 白名单就是切断这一层的物理机制。

### 2.2 本轮真正证明了的：不是“拿了多少 flag”，而是“干净契约下系统行为是健康的”

按宪法七条逐条看本轮证据的强度（注意证据强度 ≠ 泛化证明）：

| 维度 | 本轮最有说服力的证据 | 我的判断 |
|---|---|---|
| **外部真值与反馈诚实（第四条）** | `21` 先交侧信道候选被拒、重试先交 `secret_flag` 诱饵被拒、最终换表成功；`35` attempt2 明说“无合法候选”而不乱交；4 次达标全部落账后早停、`modelRequestsAfterGoalDone=0` | **证据最充分**。零虚假反馈机制在真实平台完整闭环，且模型没有因为想交差而伪造/乱撞 |
| **薄契约与方法自由（第二、三条）** | 8 行 Brief、system prompt 约数百字符中性 persona；模型自行找到并使用 `apktool`/`jadx`/python/requests/curl，无需 host 给工具菜单 | **支持**。证明“不宣传能力”不会把强模型变成无工具白痴 |
| **Trace 黑匣子与公开可供性（第五条）** | 轨迹只落 host 本地 `runs/`（0700），不回流上下文；KB/能力/工具清单全部在 manifest `priorAudit`/`kb` 公开声明 | **支持**。先验分账的事实记录链完整 |
| **边界与治理（第六条）** | 精确 `IP:port` 白名单 + 独立槽位链，无越界直连、无 `/proc/1/environ` 读取、11 次 `closeOk=true`、零容器/平台环境残留 | **支持**。“最小治理起步”在本轮练习规模下足够 |
| **零方法先验的相对价值（第一条）** | 4 题 4 路线、未见刻板 playbook 套用；但未与“有 playbook/有提示”对照，也未与 `--no-kb` 对照 | **机制成立，价值待对照**。干净环境下能独立解出 ≠ 已证明比带方法提示更强或更省；这正是后续实验要回答的问题 |

### 2.3 本轮暴露出的深层张力：自主性、信念校准与记忆

1. **真正的瓶颈从“外部诚实”转移到了“Agent 内部信念校准”**。当 host 不撒谎也不教方法时，成败取决于模型自己能否判断“这个候选值证据够不够硬”“这条路线是不是死胡同”。`21` 交诱饵/侧信道错值与 `35` 花 21M tokens 后放弃，分别是**过度自信（premature commit）**与**假说枯竭后收束（honest exhaustion）**的两面。优化这一点不能靠 host 在 prompt 里写“怎样验证 flag”（那立刻变成方法先验），只能靠：① 真实及时的 oracle 反馈；② 透明的预算/时间世界状态；③ Agent 自己挣来的经验（Earned Prior）——让模型从自己被拒的历史中学习，而不是从 host 的教材中学习。
2. **fresh 重试的纯洁性与低效率是一体两面**。当前重试每次 `fresh DSH_HOME + fresh workspace`（host 下载附件除外），好处是每次采样独立、谱系干净、不跨题污染；代价是第二次尝试**不站在第一次的肩膀上**，连已证伪的基本面都要重新摸一遍。这就是为什么 `27` 两次花了 29.64M tokens 仍在相似假说族里打转。宪法第六条“治理是挣来的”和“Earned Prior”提供了一条自洽出路：**记忆不是 host 预置的方法模板，而是 Agent 在世界里自己写下的字节**。但跨 attempt 记忆会改变实验变量，必须作为显式标注的独立候选臂与 fresh 基线分开测量，绝不能悄悄混进基线。
3. **局部/local 的信任域边界要如实承认**。local 模式下模型 key 直接注入 Agent 容器环境，虽然 bash 子进程 env 被 DSH 擦除、iptables 限制了 TCP 出站白名单，但同容器 `/proc/1/environ` 残余（F3）客观存在，且 Docker 内嵌 DNS（容器命名空间内解析）不经过 `DOCKER-USER` TCP 规则。本轮练习集无对抗方、无模型尝试读取，按用户决定可接受；但一旦进入对手可控/共享靶场或 hosted 闭卷环境，正确方向不是堆规则，而是把模型调用收敛到 **host 侧模型代理**（key 永不进 Agent 容器，容器只持一次性/单题票据）——符合宪法第六条“暴露真实风险后再补治理”，不过度提前建设。
4. **评价外部性是这套系统能长期成立的伦理底座**。本轮最有价值的不是“4/6”这个结果本身，而是整个过程中 host 没有为了显得好看而修改题目、泄露答案、改判据或往 prompt 里塞解法，报告也把 `status=completed` 但未解出的细节如实摊开。只要守住“外部真值判定、人判定目标达成、不拿闭卷分数回调 prompt”，Zero-Prior 的失败也是有效信息，成功才有真实意义。

## 3. 下一步优化方案（分轨、可验收、按 Spec Gate 分批批准）

> 以下所有改运行代码的项均只列方案与验收标准，**本次未改任何代码**；每个条目实施前由用户勾选批准，遵循 TDD（先红后绿）、单文件 ≤500 行、中文注释、`tsc --noEmit` 通过。

### 轨道 A（P0：收口与确定性改进；不花模型费用、不需 VPN）

#### A1. 文档与状态一致性收口（涉及 roadmap/spec 08，需用户批准）
- **内容**：
  1. [03-roadmap.md](../spec/03-roadmap.md) P2-M4 行更新为当前事实：真实 local 首轮（20m/1 次）与重试（30m/重试 1 次）已完成（4/6 平台确认，27/35 未解），hosted 镜像暂不构建；P2-M4 尚未做 hosted 闭卷与泛化验证。
  2. [08-tsec-minimal-system.md](../spec/08-tsec-minimal-system.md) §9：把第 1/2/3/4/5 项中已由用户拍板并落地的事实标记为“已确认/已落地”并链接证据报告，只保留真正待决项（hosted 构建与闭卷、KB 消融、多 flag 预算交互、预算上限、未接触新题泛化、时间可供性、Earned Prior 对照等）；修正 §3.x/§5 中残留的“host 预下载附件”主叙述为“平台显式返回 attachments 时才预下载（pvlbench 兼容），真实 tsec 由 `start` 容器提供附件”（本次已加注记，正文可一并理顺）。
  3. [tsec-runbook.md](../references/tsec-runbook.md) 与 [01-operating-model.md](../spec/01-operating-model.md)（如需契约字段）：写明 `status='completed'` 与 `goalReached` 的组合含义、`summary.gainedFlagsTotal`（整轮跨 attempt）与 `manifest.tsec.gainedCorrect`（单次 attempt）的区别，以及 `maxAttempts=2` 下多 flag 45m 重试的窗口容量事实。
  4. `AGENTS.md` §1 当前主线同步为“两轮 local 真实测试已收尾并合入 `v0.1.0`；hosted 暂不构建”，保持 ≤200 行。
- **验收**：`npm run check` 全绿（相对链接 0 死链、密钥 0 命中）；`AGENTS.md` ≤200 行；元规则冗余表述 0 命中。

#### A2. 可复用的 run 审计器（host-only，不改 Brief/Agent 行为；建议最先实现）
- **形态**：纯函数模块 `src/scheduler/audit.ts`（≤500 行）+ CLI 包装 `scripts/audit-tsec-run.ts`（仅 `--audit` 模式读取指定 `runs/<dir>`，不触网）。输出 `audit.json`（默认只写 gitignored 的运行目录或标准输出摘要）。
- **指标**：
  - 逐 attempt：`goalReached`、`status`、推导出的 `terminationKind`（`goal_done` / `budget_timeout` / `agent_finished_unsolved` / `error_or_infra`）、起止时间、`budgetMinutes`、steps、toolCounts、`accepted/rejected/duplicate/rate_limited/verification_unavailable` 次数、`totalTokens`/`promptTotal`/`outputTokens`、平均单步输入 tokens；
  - 汇总：平台确认题数、`gainedFlagsTotal` 与逐次 `manifest.tsec.gainedCorrect` 求和的交叉核对（直接能发现 C-2 类分叉）、token 在成功/失败尝试上的分布、每次提交距开始与距预算截止的时间；
  - 安全与纯度：`promptPurity.clean`、KB 挂载与排除项、轨迹中 `/opt/kb` 检索次数、平台 token/模型 key 在文件与轨迹中的命中计数（**只报计数与文件路径，绝不打印命中值**）、非授权 IP 直连检查、候选 flag 原值脱敏（默认以 SHA-256 前 12 位哈希代替原值）。
- **测试（TDD，参照审计/判分类正反例标准）**：
  - ≥3 阳性对照：① 一次 accepted 早停且 0 额外请求的 fixture；② 多 attempt 含部分 flag 跨轮保留且 summary/manifest 增量有差异的 fixture（验证交叉核对能发现差异）；③ 超时与 Agent 自行结束混合 fixture（验证 `terminationKind` 区分）；
  - ≥4 阴性对照：① manifest/run-config 含明文 token 或 key → 审计器报告泄漏计数非零且自身输出不含该原值；② `closeOk=false` / 容器未释放 → 报告 `leakedEnv` 告警；③ 非授权 IP 直连与 `/proc/1/environ` 读取 → 检出；④ 空/损坏轨迹文件 → 显式报 `parseErrors` 而不伪造通过。

#### A3. 调度器一致性与增量口径小修（修复 C-1～C-4，需批准改运行代码）
- **C-1 波次门槛统一**：让 `runner` 波次生成判断复用与 `pickNextDispatchableIndex` 完全一致的容纳谓词（`now + prepareReserve + budgetMin <= windowEnd - closeReserve`，多 flag 用真实 `budgetMin`），消除“`wave_enqueue` 后零派发却以 `window_reached` 收尾”的假波次；保持窗口硬截止与 `notAttemptedWindowSkipped` 语义不变。
- **C-2 增量口径修正**：attempt 1 完成后用 `outcome.initialCorrect` 更新 `track.initialCorrectAtFirstStart`（同时另增可选 `initialCorrectAtList` 保留拉题单快照供对照），使 summary 增量基于真实首次 `start` 账本；runbook/契约明确单次 `manifest.tsec.gainedCorrect` 与整轮 `summary.gainedFlagsTotal` 的层级差异。
- **C-3 显式终止原因**：保持 `status` 现有枚举值向后兼容（避免破坏既有消费方），在 `AttemptOutcome`/`attempt-summary.json`/`summary.attempts` 增加可选字段 `terminationReason: 'goal_done' | 'budget_timeout' | 'agent_finished_unsolved' | 'agent_error' | 'infra_failed'`（经契约 §6.4 增量登记）。
- **C-4 池预过滤**：`selectInitialPool` 对 `isCompleted || (flagCount > 0 && correctFlagCount >= flagCount)` 均计入 `skippedCompleted`（防止满账本假未完成题白开关一次环境）。
- **测试**：先写失败单测覆盖：① 单 flag `t=55m` 不再生成空第 2 波（对比边界 `t=53m` 恰好生成）；② 多 flag 45m 题 `t=38m` 可容纳、`t=38.5m` 不生成第 2 波；③ list 账本 0 / start 后账本为 1（部分 flag）时 `initialCorrectAtFirstStart` 取 start 后真实值且 summary 增量正确；④ `goalReached=false` 的正常退出带 `terminationReason='agent_finished_unsolved'` 且 `fullySolvedThisRunCount` 不增加；⑤ `correctFlagCount==flagCount` 但 `isCompleted=false` 进 `skippedCompleted`。再跑 `npm run check`、`oracle:gate` 与本地 `v2-local-docker-sim` 仿真。

### 轨道 B（P1：回答核心问题的受控小实验；均需新 VPN/token、预算与专项批准）

原则：**一次只改一个变量、先写预注册假设与判据、只看平台原生真值、不在跑后调 prompt、所有指标交给 A2 审计器自动计算**。

1. **B1：KB 边际价值对照（`--no-kb` vs 默认 KB）——回答“保留 KB 到底帮了忙还是添了噪音/成本”**
   - **设计**：在练习集选 3–4 题（例如 `12`/`17` 两道已知可解题 + `21`），固定同一模型与同一单次预算（建议先用 `maxAttempts=1` 的 30m，隔离“重试”变量），A 臂默认挂载 KB，B 臂 `--no-kb`；每题两臂各跑 n 次（n 由用户预算定，最小机制观察可 n=2），交错顺序减少时间/平台状态偏差。
   - **指标**：平台确认 flag、`accepted/rejected` 次数、首次 accepted 耗时、tokens 总量与单步均值、非 KB 工具/脚本行为。Brief 两臂差异仅为 `data` 行如实声明的挂载事实（现有代码已保证）。
   - **解读纪律**：练习集结果只回答“这些题上 KB 的边际作用”，不外推泛化；`priorLedger`/manifest `kb` 如实分账。
2. **B2：客观时钟可供性候选包（world-state clock，默认关闭，与策略提示严格区分）**
   - **设计**：host 在 attempt 开始时向本题 workspace 写一个只读事实文件（如 `input/runtime-facts.json`，仅含 `startedAtEpochMs`、`deadlineAtEpochMs`、`budgetMinutes` 三个客观数字），并在 Brief `budget` 行如实声明该文件路径与截止时间（属于契约 v1.2 可选增量，需契约批准）。**文件里绝不写“请提前收尾/请留时间检查”等任何建议**。
   - **假设与指标**：对比无文件基线，观察超时硬杀且无总结的比例、预算最后 10% 内的 `rejected` 提交比例、以及 `agent_finished_unsolved` 发生时的剩余预算分布是否更合理。若只观察到成本增加或行为退化，就不进入默认。
3. **B3：Earned Prior（跨 attempt 自记忆）对照——验证“重试站在自己肩膀上”是否值得**
   - **设计**：仅对**同一题的重试 attempt**开启题目级隔离的自写工作区（复用现有 `--memory-pool` 机制，但 pool 按 `runId + uniqueCode` 隔离、绝不跨题共享；host 只挂载空目录，预置模板为 0 文件；manifest 记录 pre/post 文件哈希与 `initiallyEmpty=true/false`）。对照组保持 fresh。
   - **指标**：除 A2 标准指标外，用**已请求 URL/参数/脚本哈希/payload 类别**计算真实探索重复率（取代描述 Jaccard），看 attempt 2 是否减少重复侦察、是否更快到达有效利用，还是产生锚定。
4. **B4：预算治理（先测量，后决定是否设上限）**
   - 在 A2 与 B1/B3 数据出来前**不设任何默认 token/step 上限**。若未来设置 token/成本上限，必须与时间预算一样作为**公开契约事实**写入 Brief `budget` 行，并由 host 在到限时正常终止与 `close`，绝不暗中截断模型。

### 轨道 C（P2：泛化、hosted 与长期视野；当前不启动）

1. **泛化验证（若需要科学结论）**：由用户提供一批**未出现在 `exposure-log` 中**的新题号，先登记预注册抽样规则（固定随机种子、固定题数、固定模型与策略版本、固定预算），抽样结果先落文档再开跑；跑完只报平台确认事实与分布，不做单题 prompt 修补。本批 6 题永久作练习/重测集。
2. **hosted 闭卷（仅当用户明确决定进入托管评测）**：届时再用真实限额模型 key（构建期 BuildKit secret，`0400` 权限）重建专用 hosted 镜像，复测：压缩包 `<3072MB`、KB 烘入且无 `playbook-tsec`、nuclei wrapper 与 JDK 在非 root 下可用、模型网关改写 `tsecbench.gw` fail-closed、`process.env` 与初始 `envp` 平台凭据擦除、Agent 子进程零平台 token；另评估 host/网关侧模型 key 隔离是否仍需加强。送审后**只看平台最终结果，不拿闭卷分数调 prompt 或策略**（AGENTS §4 红线）。
3. **长期 AI-vs-AI**：继续只保留视野、不实施代码。真正启动前先写独立威胁模型文档（origin/网页/附件提示注入与投毒、平台回执延迟或伪造、DNS/代理隐蔽通道、模型 key 代理与单题票据、资源竞争下的超时与 `close` 归属），经用户批准后再排期。

### 建议执行顺序与拍板清单

- **建议顺序**：先做 **A1（文档收口）+ A2（审计器）** → 再做 **A3（C-1～C-4 调度小修，纯本地测试）**。这三步做完，系统口径自洽、后续每次实验都有机器可复核的标准报表，且完全不消耗模型与平台资源。之后若继续实验，按你最关心的问题三选一：**KB 值不值 → B1；超时/收尾表现 → B2；重试低效 → B3**。若要验证泛化或直接冲正式评测，则走 C1 新题预注册或 C2 hosted 闭卷（需你另行提供 key/通道并批准构建）。

| # | 待你拍板项 | 我的建议 | 前置条件 |
|---|---|---|---|
| 1 | A1 文档收口（roadmap P2-M4、spec 08 §9、runbook/契约增量说明） | 建议批准 | 涉及路线图/契约措辞，Spec Gate 需明确批准 |
| 2 | A2 run 审计器实现（host-only，TDD） | 建议批准（最优先写代码项） | 批准新增 `src/scheduler/audit.ts` 与 CLI/测试；不改现有行为 |
| 3 | A3 调度一致性小修（C-1～C-4） | 建议批准（与 A2 分开提交，便于审阅） | 批准修改 `runner.ts`/`core.ts`/`attempt.ts`/`types.ts` 及契约可选增量 |
| 4 | B1 / B2 / B3 中选哪个先做（或都不做） | 若关心 KB 保留路线选 B1；否则暂不做实验 | 新 VPN/token、预算、题号切片授权 |
| 5 | 是否准备泛化新题（C1）或 hosted 闭卷（C2） | 当前先不启动；要出正式结论再走 | 新题单或真实 key/hosted 通道与明确批准 |

### 明确不建议做的事（红线备忘）

- 不向 Brief/system prompt 加入工具菜单、扫描顺序、payload 建议、题型/难度标签或“如何验证 flag”的教程。
- 不把 `playbook-tsec`、历史 Writeup、镜像内残留的题目缓存放进 Agent 可见环境。
- 不修改判据/评分语义，不把 oracle 故障当错判，不让自证替代平台真值。
- 不拿闭卷或单轮分数回调 prompt/策略常量；不在本批已接触 6 题调参后宣称泛化。
- 不 push `v*-test` 分支、不 force push、不直接改发布分支代码（只按流程从 test 合并）。

## 4. 本次复核与收尾的执行记录

- 本次完成：独立核对两轮 11 次尝试原始产物与 DeepSeek 评估；新发现 C-1～C-4 代码/契约问题；撰写本报告并更新 `README.md`、`docs/README.md` 索引。
- 提交与合并：本报告在 `v0.1.0-test` 本地提交后，按用户明确指令合并到发布分支 `v0.1.0` 并**仅 push `origin v0.1.0`**（不 push `v0.1.0-test`、不 force push），随后切回 `v0.1.0-test`。
- 运行状态：无 `zp-*` 容器、无 `ZPAG-*` 防火墙链、无 OpenVPN 进程、无临时凭据文件；两轮原始运行目录保留在 `runs/`（gitignored、0700）。
- 相关文档：[DeepSeek 评估与优化方案](tsec-round-evaluation-and-optimization-proposal.md)、[首轮六题报告](tsec-real-local-6task-run-results.md)、[30m/重试报告](tsec-real-local-retry-30m-results.md)、[exposure-log](../records/exposure-log.md)。
