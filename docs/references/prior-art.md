# Zero-Prior — 背景缘起、参考取舍与术语（Prior Art & Background）

> 本文件归档设计背景、对 dsh-superagent / muteki / mirrorStrike / DSH 的取舍与历史概念映射，供查阅，**不作为内核契约**。
> 契约事实源：[../00-charter.md](../spec/00-charter.md)（宪法 v2.0）、[../01-operating-model.md](../spec/01-operating-model.md)（契约 v1.1）；D1–D20 原文见 [../archive/decision-log-d1-d20.md](../archive/decision-log-d1-d20.md)。
> 注：§1/§2 中提到的 DSH 使用建议（如 headless 默认工具形态）属于调研时点记录；实际 profile 以 01-operating-model 与 patch 文件为准（例如 headless 默认 PTC，本项目 patch 切为 native 工具，bash 为 fresh-shell 而非持久 PTY）。

## 1. 缘起：为什么重开，为什么不是小号 mirrorStrike

### 1.1 mirrorStrike 的复杂度不是团队问题，而是平台型架构的必然成本

mirrorStrike 已经证明了很多硬道理，但也把大量实验、流程和兼容性沉淀成了永久运行时子系统。继续在原架构上做“优化”，边际收益很低：

- **规模与结构**：约 30 万行 Go 生产代码、40+ 个 internal 包、1000+ 测试文件；同一事实经 Redis、Runtime、物化图、快照、读模型等多层投影。
- **组合爆炸**：6 个场景 × 3 种 execution profile × 多代 Grinder 合同；Planner、Grinder、if-line、Adjudicator 等实验被产品化为运行时子系统。
- **演进成本**：多代合同、影子账本、灰度与兼容矩阵叠加；改一个不变量要同步 Master / Worker / Runtime / MCP / Wrapper / Web / 提示词。
- **测试成本**：大量重型测试与部署依赖，进一步限制了架构调整速度。

这些复杂性很多是被真实需求逼出来的；不是简单“删代码”能解决的。更合理的做法是：**把硬约束和领域资产留下来，把运行时内核换掉。**

### 1.2 必须传承的硬约束（它们不随架构重开而消失）

1. **授权范围**由 host 编译，并在网络/凭据层硬执行，执行不了就 fail-closed。
2. **目标真值**由外部平台/回执/独立 oracle 维护，Agent 不能伪造。
3. **终态一致**：单一 writer、CAS、幂等；重复提交不改变事实。
4. **证据真实**：结果可追溯、可复核；证据必须来自真实动作/工件，而不是模型自述。
5. **可审计重建与可重执行**：事件、动作、观察、裁决可由 Trace 重建；可执行产出可在干净环境重执行验证；模型调用层支持 VCR 式回放；成本由 host 计量（真实世界非确定，不做“活体严格重放”承诺）。
6. **隔离与凭据最小化**：Agent 不持平台/基础设施凭据；跨任务隔离。
7. **不牺牲已成立结果**：结果型任务在硬事实成立后早停；过程型任务保证据链。
8. **不为实验新建永久账本/子系统**：实验可以离线做，不能把实验变量产品化。

详细契约见 [精简与重构总结](/opt/mirrorstrike/docs/simplification-summary.md)、[runtime.md](/opt/mirrorstrike/docs/agent-reference/runtime.md)、[scope.md](/opt/mirrorstrike/docs/agent-reference/scope.md)、[flags.md](/opt/mirrorstrike/docs/agent-reference/flags.md)、[code-audit.md](/opt/mirrorstrike/docs/agent-reference/code-audit.md)。

### 1.3 三条重开判断

1. **复用约束与资产，不复用运行时**：scope 规则、flag/证据规则、靶场、测试用例、工具镜像、benchmark 适配、skills 都可以作为素材库；不要复用 Go 平台、多库多表、多层状态机和流程编排。
2. **DSH 承担通用 Agent 运行时**：循环、会话、上下文压缩、工具、子代理、技能、MCP、持久化、沙箱文件约束这些由 DSH 提供；Zero-Prior 只做意图、世界接口、约束、Trace、Evaluator、Human Bridge。
3. **保留 mirrorStrike 作为对照组**：同一模型、同一题集、同一靶场做 A/B；不要先宣布“极简更好”，让数据决定。

### 1.4 Zero-Prior 这个名字

Zero-Prior 不是“没有先验”，而是：**不把人类的解题方法论编码进系统**。我们要打破的不是知识本身，而是“人类通常怎么做”的流程先验；把意图的理解、路径的选择、工具的使用、记忆的组织、分工的涌现交还给 AI。

人类不是被排除在外，而是退到桥的位置：提供目标、价值、约束、授权、物理世界的动作与观察。这个愿景的北极星，是《疑犯追踪》里的 The Machine。

## 2. 参考资料与取舍

### 2.1 dsh-superagent：授权、状态与报告

**值得拿走**：

- **授权 ≠ 上下文**：外部消息可以成为上下文，但不能授予新权限；权限由 host 的 gate/Mandate 决定。
- **不可变授权**：Mandate 记录 strength、scope、basis、策略版本；改变规则只通知、不追溯撤销在途工作，恢复前再校验。
- **工作项独立于执行会话**：Ticket/Assignment 的状态在 host，不依赖某个 Session 存活；可换 Executor、可恢复。
- **单一 writer 与幂等**：领域状态只由一个 Engine 修改；副作用先入持久队列，提交后执行；重复消息/操作有幂等语义。
- **结构化报告与 Attention**：worker 必须通过工具报告状态、摘要、问题；问题从结构化字段产生，不能从自由文本里猜。
- **机制优先于提示词**：身份、权限、工具参数、终态由 host 强制；提示词只负责行为指导。
- **注意力预算**：少概念、少设置、少通知；只在人必须行动或能使用结果时说话。
- **observe / dry-run**：主动行为先记录“本会做什么”，再逐步放开。

**不要照搬**：

- Source / Trigger / Thread / Eval / Subscription / Policy 版本 / Outbox / Channel / 面板这一整套为“多来源人类请求分诊”服务的领域模型；
- 1.5 万行规模、SQLite/Effect 队列/面板/多语言等完整应用工程；
- 默认“主会话路由 + Worker 执行”的双层结构；
- GitHub / Feishu / PR / 合并 / 评审轮次等渠道专属逻辑。

**在 Zero-Prior 下的去向**：

- 保留：host 真值、授权与上下文分离、单一 writer、幂等、恢复、可审计、注意力预算。
- 改造：Report/Attention 变成 Evaluator 与 Human Bridge 的**可选约定**，不是内核必需结构。
- 放弃：Source/Thread/Eval/Subscription/路由主会话。CTF/渗透没有“人类请求分诊”这个前置问题；不要为了保留 router 而制造一个。

### 2.2 muteki-vs-Epri-Sec：spec、Episode、Verifier

**值得拿走**：

- **短 spec 作为角色宪法**：角色边界、证据原则、停止条件写得紧凑；spec 是 system prompt 主体。
- **角色 = 工具边界 + 上下文剖面 + 预算**；工具清单/权限是硬约束，spec 不是硬约束。
- **Episode 契约**：状态、摘要、文件、证据引用、tested_scope / untried_axes、witnesses / sweeps；把“结果”和“交接”变成机读结构。
- **独立 Verifier / CleanView**：全新上下文、只读、看原始 trace 而不是自述；输出分级与反事实建议。
- **Bounded Probe**：零历史、短租约、单假设、写隔离；把试错从主上下文里剥离。
- **证据分层与负结论降级**：黑盒 0-hit 不能冒充“证明不存在”；来源证明、单一技术否定、未验证推断等分级很有价值。
- **覆盖范围（frontier）**：tested_scope / untried_axes 让多代理不做重复劳动，也让停止/转向有依据。
- **无隐式状态机 / 无正则输出强制**：行为策略在自然语言 spec，结构由 typed tool envelope 保证。

**不要照搬**：

- 默认 5 角色、大量工具与复杂工具面；
- Arena Lead 的 slots、健康检查、recycle、anti-starvation、跨槽隔离等 TSecBench 竞技场机制；
- fork / yield / relay / radix rollback / 多级压缩与缓存体系；
- 大量运行期注入点、硬阈值、checkin 提醒；
- TSecBench 特定战术（词表、`<=20` 猜测、HTTP tuple、跨槽 IP 等）——这些应进 skill/世界知识，不是通用宪法；
- 把 spec 当授权、把 worker 自报当状态、把 Episode 当第二状态机。

**在 Zero-Prior 下的去向**：

- 短 spec、固定角色、Episode、Verifier、Probe **都不是内核**；它们是可选/涌现的协作模式，或 Evaluator 适配器的约定。
- 真正值得迁移的是更抽象的原则：干净上下文、独立验证、有界实验、证据分级、覆盖范围、结构化交接。
- 如果 Agent 在运行中反复自发产生“独立复核/并行探针”的需要，再把这些模式提升为可选原语；不是事前规定。

### 2.3 mirrorStrike：硬约束与反面清单

**复用**：skills 与领域知识、靶场与测试用例、工具镜像、benchmark 适配、flag/证据规则、scope 编译与执行思路；作为 A/B 对照。

**不复制**：多层读模型/影子账本、多代合同兼容、Planner/Grinder/if-line 产品化、PromptRelease/CMS、场景×档位×合同矩阵、巨型路由/HTTP/MCP 面。

**最重要的教训**：

- 同一事实只能有一个权威；读模型从单一事件日志派生，不要多写。
- 不记录无人消费的证据；“记了没人读”等于假过程。
- 不把单轮实验/跑分现象直接固化为默认行为。
- 不为失败叠兜底、豁免、冷却补丁；先修根因。
- 不把场景流程写进内核状态机。

### 2.4 DSH：运行时，不是平台

本机安装版本为 `@deepseek-ai/dsh@0.4.1-alpha.1`；superagent 原型锁定 `^0.2.1-alpha.2`。只抄设计，不抄 Cordis API 调用；pin `engines.dsh`，只依赖文档化 seam。

**可直接用**：

- Agent loop、Session/JSONL 持久化、上下文压缩、token 计量；
- `agent-preset` / `persona` / preset 内工具装配与角色边界；
- `tool-subagent` 的 spawn/fork、`agentPreset` / `allowedAgentPresets` / `maxDepth`；
- `ctx.tools` / `defineTool`、bash、文件工具、read_image、MCP、skills、jobs；
- `dsh-sdk-app` / headless / JSON-RPC、`session/wait` / 事件流：适合外部 host 与 benchmark runner；
- `sandbox`：仅文件效果约束；网络/进程隔离必须用容器/VM/远程执行器。

**不要用 DSH 做**：

- 授权/范围引擎：sandbox 不封网络/进程，approval 只是交互通道；scope/RoE/出站白名单必须外置。
- 评测/任务账本/工作流：DSH 没有 grader；Team board 是协作 CAS，不是 Mission 真值；`goal` 不是 Mission 的权威状态。
- 多租户边界：单 owner 本机 profile；`sdk-minimal` 默认 `danger-full-access`。

**落地坑**：

1. patch 是整行替换，不是深合并；覆盖 preset 要重述完整 `plugins`；preset id 会写进 Session，删改后旧 Session resume 会被拒；修改只影响之后新建的 Agent。
2. 工具集合按 step 快照；不要步骤中动态增删工具，不要用 system prompt 改工具列表；硬拒绝用同步 `ctx.tools.guard()`，异步询问走 `pre-execute`。
3. Session log 是模型可见真相；不要自造未知事件类型，否则会话可能无法重开。Zero-Prior 的 Trace 放自己的存储，不往 DSH 事件流里塞领域事件。
4. DSH sandbox 只约束文件效果；`sdk-minimal` 默认 `danger-full-access`；真实范围靠容器/网络/代理。
5. 默认可能带 `session-log-deepseek` / OTel 外传；真实目标/敏感数据要显式关闭或改用显式组合树。
6. 版本还早：只用 bundle / preset / tools / SDK 等文档化 seam，不 fork DSH，不把内部 Cordis API 当公共库。

**形态**：一套内核，两个入口——开发/交互用 DSH bundle（方便看会话）；评测/真实目标用外部 host + DSH SDK/headless，控制面在容器外。真实目标下，平台 token、flag 校验凭据、其他任务工件不进 Agent 容器。

## 3. 从任务内核到 Zero-Prior：一次范式转向

### 3.1 讨论初稿：任务内核

在加入 Zero-Prior 之前，讨论过的初稿是：

```text
Mission  = Goal + Scope + Acceptance + Budget
Result   = Artifact → Claim → Verdict
Roles    = Solver + Probe + Verifier [Lead 可选]
Episode  = structured handoff（status / summary / claims / evidence / tested_scope / untried_axes）
Host     = scope gate + claim/evidence/verdict + episode + budget + terminal
```

它解决了真值、隔离、恢复、可审计等关键问题，但它也把人类的“证明方式、分工方式、交接方式”写进了内核：

- 什么是 Claim、什么是 Evidence、什么算 Finding——这是人类安全报告的范畴；
- 谁是 Solver、谁是 Probe、谁是 Verifier——这是人类团队的分工；
- Episode 有哪些字段、是否要 `tested_scope`——这是人类的交接表；
- 先探针再验证、什么时候停——这是人类的流程。

这些可以是很好的 **Evaluator 适配器** 或 **Agent 自发形成的模式**；但把它们做成内核，就偏离了 Zero-Prior。

### 3.2 Zero-Prior 的定义

**Zero method prior, non-zero reality/value prior.**

| 清零（方法先验） | 保留（现实/价值先验） |
| --- | --- |
| 任务套路、阶段流程、SOP | 世界的真实反馈（环境、工具、网络、服务） |
| 固定角色与分工（Lead/Worker/Probe/Verifier） | 法律、授权、安全、隐私、人类价值 |
| 证据字段、报告模板、Claim/Verdict 语义 | 外部验收（oracle / human / independent verifier） |
| 预置解题 playbook / 预置方法论 skills | 预算与物理/资源限制 |
| 人类式任务分解、每步审批 | 人类桥（通向物理世界、授权、判断） |
| 强制 Episode/记忆 schema | 可审计的 Trace（行为与观察不可变） |

注意：模型的预训练先验无法清零，我们也不试图清零；Zero-Prior 是“不额外添加人类解题流程”。

**预训练先验的现实含义（v0.2）**：当前模型在后训练/RL 阶段已吸收大量人类 CTF/渗透解题轨迹——即使 prompt 不写 `nmap`，模型自己也很可能先跑 `nmap`。因此 Zero-Prior 实验测的不是“毫无人类经验的智能”，而是一个更可证伪的问题：**在模型内部已有的经验之上，外加显式人类流程脚手架还有多少边际收益？**

**三层先验/环境要素分账（v0.2）**：

| 层次 | 内容 | Zero-Prior 立场 |
| --- | --- | --- |
| **方法先验** | 步骤、套路、角色分工、报告模板、何时做什么 | **清零**（Zero-Prior 的对象） |
| **能力可供性（affordance）** | 沙箱里装了什么、网络可达什么、有没有浏览器/PTY/文件工具 | **按世界设计给足并公开声明**；不刻意把世界做贫瘠 |
| **世界知识** | CVE 库、PoC、Vulhub、nuclei 模板、离线字典、文档 | 作为**可查询/可挂载的离线数据**开放并在 manifest 声明；统一离线环境不联网；题目专属攻略/答案不得进入 Agent 世界 |

**先验泄漏**：Zero-Prior 不只是 prompt 写短，还要审查环境、工具、接口、评估里隐含的方法论：

- 工具菜单（预置 nmap/sqlmap/nuclei 暗示攻击面）；
- 任务标签（“这是 pwn / web / 逆向题”）；
- 角色名与流程术语（Verifier、Probe、recon、exploit）；
- 证据/报告字段（tested_scope、evidence_refs、severity）；
- 预置 skills / playbooks；
- benchmark 的题型分布与难度标签；
- “人类通常这么做”的默认值。

**先验的五扇后门（v0.2）**：除了 prompt/角色/模板这扇“前门”，人类先验最容易从这五扇后门回来——
1. Intent 里的验收标准（把“怎么证明/怎么做”混进“交付什么”）；
2. Evaluator 的反馈（详细改进建议变成远程人类辅导 / 奖励黑客诱因）；
3. Trace 的可见性（Agent 为审计表演，或把审计账本当 checklist 填）；
4. 环境的可供性（预装工具、网络权限、题型标签带来的暗示）；
5. Human Bridge 的执行者判断（人替 AI 选了路线，或 AI 操纵人替它绕过限制）。

**脚手架判据**：

> 去掉它，Agent 是否还能接触现实、遵守约束、接受真实验收、请求人类？  
> 如果不能，它是脚手架；如果能，它只是你对“怎么做”的先验，应移到可选世界/数据里，或删掉。

用它重新审视初稿：sandbox、scope、trace、evaluator、human bridge 是脚手架；Claim/Evidence/Verdict/Episode/固定角色/spec 大多不是。

### 3.3 转向结果

| 讨论初稿 | Zero-Prior 下的位置 |
| --- | --- |
| Mission + Claim + Evidence + Verdict + Episode | **Intent + Evaluator + Trace**（薄外部契约）；内部过程归 Agent |
| Solver / Probe / Verifier / Lead | Agent 自选子 Agent / 自组织；独立复核可以是 Evaluator 的规则 |
| spec / pack / playbook | 可选世界知识/数据；Agent 可自建工具、技能、记忆 |
| host 管过程与状态机 | host 管现实隔离、约束、记录、验收、人类桥 |
| 报告/证据是提交物 | 报告/证据是 Evaluator 可能要求的表示之一，不是内核 |

**初稿中仍然成立、必须保留的**：DSH 运行时、scope/网络/容器隔离、外部真值、不可变 Trace、预算、反作弊、可审计、Human Bridge。它们与 Zero-Prior 不冲突，反而是自由行动的前提。

**移出内核的**：Claim/Evidence/Verdict/Episode/Role/spec/playbook/任务状态机。它们可以作为某个 Evaluator 适配器（如渗透测试验收）或某个 Pack 的可选约定；不是 Zero-Prior 的普遍结构。

这对应已确认决策 **D3**：保留薄的外部契约（Intent / Evaluator / Trace 等），不保留内部过程契约。

## 4. The Machine：关系结构，而不是更大的 Agent

### 4.1 The Machine 真正值得借的

1. **Numbers, not orders.** 不给完整 SOP，只给“谁/什么值得关注”；行动者自己判断。
2. **Feed, not prompt.** 持续看世界，从海量数据里筛出相关的人/事；不是等人类写完整任务。
3. **Operatives, not workflows.** 行动者各有能力、权限、关系和判断力，不是固定角色模板。
4. **Analog interface.** 它进不了物理世界，人就是它的手、眼、耳朵和授权来源；人不是审批机器，是桥。
5. **Rules.** 它有 Finch 设定的价值约束；不是因为没有规则才强大，而是因为方法自由、价值有边界。
6. **Compartmentalization.** 不同行动者只知道需要知道的部分；数字世界和物理世界分层隔离。
7. **Memory / initiative.** 持续记忆、关联、预测、主动行动，不是一问一答。
8. **Adversarial world.** 面对会撒谎、伪装、反击的世界，要交叉验证，不能相信单一观察。

### 4.2 但 The Machine 是一个系统，不是一个大 Agent

- 它由“感知/注意力 → 意图/号码 → 多个行动者 → 人类桥 → 规则/评估”组成；
- 我们当前能做的是它的一个 **Operative**，而不是一上来造整个 Machine；
- 它的“无所不知”是虚构的；真实系统里，Agent 的瓶颈往往是能看到什么、能操作什么、能向谁要什么。Zero-Prior 的投入重点应是**世界接口、感知/行动能力、人类桥、长期记忆**，而不是把 prompt 写得更像人。
- 它的不透明不是我们要复制的；**我们要 The Machine，不是 Samaritan**：有人的价值、有桥、有边界、有审计，而不是纯粹优化、黑箱、自上而下的控制系统。

### 4.3 先做 Operative，再做 Machine（D2）

- Operative 是 Zero-Prior 的最小行动单元：一个意图、一个世界、一个 Agent、一条 Trace、一个 Evaluator、一个 Bridge。
- Machine 是在很多 Operative、Feed、注意力、长期记忆、人类桥网络之上长出来的**协调/注意力层**，不是第一版要造的 monolith。
- 没有能自由行动又真实可验的 Operative，Machine 只是一个调度器。

---

## 附录 A：概念映射（仅作为可能的适配器，不是内核）

| 原概念 | Zero-Prior 下的可能位置 |
| --- | --- |
| superagent Mandate | Intent 的 scope / constraints / authorization 记录 |
| superagent Ticket | Intent / Operative 的工作单元（概念上可合并） |
| superagent Assignment | 一个 Operative 运行实例 / DSH session 绑定 |
| superagent Report | Evaluator 可选的结果/交接格式 |
| superagent Decision | Evaluator 的判定（外部） |
| superagent Attention | Human Bridge 的 capability request |
| muteki Episode | Evaluator/团队可选约定（不是内核） |
| muteki Witness/Sweep | 可选证据/覆盖范围表示 |
| muteki View | 上下文剖面（fresh/fork/preset）；不是内存系统 |
| muteki Spec | 可选角色模板/Agent 自写提示；不是内核宪法 |

---

## 11. 参考资料

### 本地材料

> 以下均为本机本地项目/文件（绝对路径仅用于本机查阅，不属于仓库契约；路径核对于 2026-12-31）。

- **Zero-Prior 本仓库**（路径：`/opt/zero-prior`）：[README](/opt/zero-prior/README.md)、[文档总地图](/opt/zero-prior/docs/README.md)、[宪法 v2.0](/opt/zero-prior/docs/spec/00-charter.md)、[契约 v1.1](/opt/zero-prior/docs/spec/01-operating-model.md)、[Phase 2 路线](/opt/zero-prior/docs/spec/03-roadmap.md)、[目录与架构组织](/opt/zero-prior/docs/spec/04-project-layout.md)、[第一阶段复盘](/opt/zero-prior/docs/records/phase1-retrospective-and-future.md)、[本地测试环境接入](/opt/zero-prior/docs/references/local-test-env.md)、[AGENTS.md](/opt/zero-prior/AGENTS.md)。**本仓库不内嵌知识库**。
- **共享离线知识库（与 mirrorStrike 兼容共用）**（路径：`/opt/kb/kb-resource-dist`）：含 `vulhub/`、`Vulnerability-Wiki/`、`Vulnerability-Wiki-PoC/`、`nuclei-templates/`、`playbook-tsec/`。其中 `playbook-tsec/` 属于 benchmark 专项策略，Zero-Prior 默认排除，绝不进入 Agent 默认环境。相关路径：`/opt/kb/kb-resource`（mirrorStrike 运行时知识资源）、`/opt/kb/kb-index`（mirrorStrike Bleve 索引）。Zero-Prior 运行期从 `/opt/kb/kb-resource-dist` 按白名单逐目录只读挂载到容器中性路径 `/opt/kb`，不在仓库保留副本。
- **dsh-superagent**（路径：`/opt/dsh-superagent-prototype`）：[哲学](/opt/dsh-superagent-prototype/docs/000-philosophy.md)、[领域模型](/opt/dsh-superagent-prototype/docs/001-domain.md)、[授权](/opt/dsh-superagent-prototype/docs/002-authorization.md)、[执行](/opt/dsh-superagent-prototype/docs/003-execution.md)、[提示词](/opt/dsh-superagent-prototype/docs/004-prompts.md)、[worker 提示](/opt/dsh-superagent-prototype/prompts/worker.md)。
- **muteki-vs-Epri-Sec**（路径：`/opt/muteki-vs-Epri-Sec`）：[lead.spec](/opt/muteki-vs-Epri-Sec/specs/lead.spec)、[worker.spec](/opt/muteki-vs-Epri-Sec/specs/worker.spec)、[probe.spec](/opt/muteki-vs-Epri-Sec/specs/probe.spec)、[verifier.spec](/opt/muteki-vs-Epri-Sec/specs/verifier.spec)、[compose.yaml](/opt/muteki-vs-Epri-Sec/compose.yaml)、[README](/opt/muteki-vs-Epri-Sec/README.md)。
- **mirrorStrike**（路径：`/opt/mirrorstrike`）：[AGENTS.md](/opt/mirrorstrike/AGENTS.md)、[精简与重构总结](/opt/mirrorstrike/docs/simplification-summary.md)、[runtime.md](/opt/mirrorstrike/docs/agent-reference/runtime.md)、[scope.md](/opt/mirrorstrike/docs/agent-reference/scope.md)、[flags.md](/opt/mirrorstrike/docs/agent-reference/flags.md)、[code-audit.md](/opt/mirrorstrike/docs/agent-reference/code-audit.md)。
- **mirrorstrike-container**（路径：`/opt/mirrorstrike-container`）：[README](/opt/mirrorstrike-container/README.md)、[Dockerfile.base](/opt/mirrorstrike-container/container/Dockerfile.base)、[Dockerfile](/opt/mirrorstrike-container/container/Dockerfile)（仅参考 Kali 工具面与镜像分层；不继承旧提示/技能/历史）。
- **tsec 调度基线**（路径：`/opt/mirrorstrike/benchmark/tsec`）：[STRATEGY.md](/opt/mirrorstrike/benchmark/tsec/STRATEGY.md)、[RUNBOOK.md](/opt/mirrorstrike/benchmark/tsec/RUNBOOK.md)。
- **本地测试环境 pvlbench / 题目附件（host-only，不进 Agent 世界）**：
  - 项目内接入说明与用法：[local-test-env.md](/opt/zero-prior/docs/references/local-test-env.md)；平台 API `http://192.168.52.102:8888`。
  - 远端仓库（SSH `ubuntu@192.168.52.102` 公钥免密）：`/home/ubuntu/pentest-vulhub-lab`；权威接口文档 `docs/AGENT_INTEGRATION_MANUAL.md`、总览 `README.md`、第 1 题演练 `docs/guide.md`；平台实现 `platform/flag_server.py`、题单 `platform/challenges.json`、配置 `platform/benchmark.yml`（含 token，勿复制）；启停 `scripts/start.sh` / `scripts/stop.sh`。**运维授权（2026-12-31 用户补充）**：host 侧在实验需要时可自行运维（启停/重置账本/换 flag），命令与边界见 [local-test-env.md](/opt/zero-prior/docs/references/local-test-env.md) §9，记录见 [target-ops-log.md](/opt/zero-prior/docs/records/target-ops-log.md)；解题 Agent 容器仍隔离。
  - 四题入口/附件：01 `http://192.168.52.102:8080`；02 附件 `wireshark-1.zip`；03 附件 `reverse-1.rar`；04 pwn 信息页 `192.168.52.102:10005` + pwn TCP `192.168.52.102:10004`。附件统一入口 `http://192.168.52.102:8888/attachments/<name>`（公开）。
  - 本地附件副本：`/opt/mirrorstrike/test-attach`（与平台附件字节一致）；本地靶场演练旧稿：[pentest-guide.md](/opt/mirrorstrike/test-attach/pentest-guide.md)。
  - 平台提交适配参考：[benchmark.example.yml](/opt/mirrorstrike/configs/benchmark.example.yml)、[tsec_platform.py](/opt/mirrorstrike/benchmark/tsec/scripts/tsec_platform.py)（均为 mirrorStrike 侧参考，非本项目依赖）。
  - token 只经 host 环境变量（`ZP_TARGET_TOKEN` / `PVLBENCH_TOKEN` / `BENCHMARK_TOKEN`）注入，绝不落盘；平台宿主机可读答案/操作 Docker，禁止作为解题 Agent 环境。
- **DSH（本机 0.4.1-alpha.1）**（路径：`/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh`，软链 `/opt/dsh`）：[架构](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/docs/architecture.zh.md)、[subagent](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/docs/subsystems/subagent.zh.md)、[sandbox](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/docs/subsystems/sandbox.zh.md)、[sdk-minimal README](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-sdk-minimal/README.md)、[tool-subagent README](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tool-subagent/README.md)、[agent-preset README](/home/kali/.nvm/versions/node/v26.15.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent-preset/README.md)。
- **其他本地参考（host-only；非本项目依赖）**：mirrorStrike 工具素材 `/opt/mirrorstrike-tool-materials`（frp、fscan、JNDIExploit 等）；mirrorStrike 运行备份 `/opt/mirrorstrike-runtime`；旧 tsec 攻略库 `/opt/tsec-playbook`（benchmark 专项资料，禁止进入 Agent 默认环境）；tsec 分析材料 `/opt/tsec-analysis`。

### 外部材料

- [mini-swe-agent](https://github.com/SWE-agent/mini-swe-agent)：极简循环 + 单 bash 的强基线。
- [Every Model Cheats: Prompt-Level Mitigation of Cheating on Offensive Cyber Tasks](https://arxiv.org/abs/2607.21763)：作弊与 clean solve 的实证。
- [What Makes a Good LLM Agent for Real-world Penetration Testing?](https://arxiv.org/abs/2602.17622)：Excalibur/渗透 Agent 的规划、状态与证据引导。
- [Cybench](https://arxiv.org/abs/2408.08926)：独立环境的 CTF 评测框架。
- [PentestGPT](https://arxiv.org/abs/2308.06782)：渗透任务中的推理/生成/解析分工与任务树。
- [SWE-agent ACI](https://swe-agent.com/latest/background/aci/)：Agent-Computer Interface 设计。

### 版本注记

- superagent 原型 `engines.dsh` 为 `^0.2.1-alpha.2`；本机 DSH 为 `0.4.1-alpha.1`。不要把原型中的 Cordis API 调用直接复制到新项目；先验证兼容性。
- mirrorStrike 的规模数字来自 2026-12-29 的只读统计与讨论记录；仅用于说明平台型架构成本，不作为新项目的性能指标。
