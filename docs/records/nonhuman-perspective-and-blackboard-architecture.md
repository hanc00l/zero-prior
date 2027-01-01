# 从非人类视角再思 Zero-Prior：放弃考试裁决、上下文物理学与 Blackboard 运行时本体

> 日期：2026-12-31  
> 触发（用户当轮指示）：(1) 前两阶段看，基于测试来验证 Zero-Prior 不太现实——纯粹的测试条件/题目很难找到或根本不存在（且用户确认手头无训练截止后新真实题）；(2) 建议不把测试结果当作必然、更不拿测试结果推翻/否定 Zero-Prior 的思路；(3) 希望继续探讨并实现 Zero-Prior，认真思考并从**非人类的角度**推进。  
> 本轮已获授权动作：批准 I-1 纯代码准备（`rejectDedupe` 开关、P0/P1/P2 纯动力学 Brief 纯函数）；指示 `runs/` 不需要脱敏且以后保持（保留 token/key 凭据保护，不动 flag 原值）；暂不合并/推送发布分支；继续探讨与实现 Zero-Prior。  
> 边界：本轮全部新机制只做了**离线单测、本地 mock 模型探针与跨容器本机 mock 探针**验证；**未调用任何真实外部模型解题、未操作远端靶场**。

## 1. 放弃“考试裁判”：为什么用 A/B 考分证明或否定 Zero-Prior 在结构上就不成立

用户提出“不把测试结果当作必然或者推翻、否定我们的思路”——从计算与信息论的角度看，这一判断不仅有经验依据，而且有深刻的结构性理由：

### 1.1 方法先验的本质是“预支的路径信息”（Prepaid Path Information）

- 一个人类 playbook、一段“先侦察再提权”的建议、一个按 CVE 索引的 PoC 模板，它们进入 Agent 上下文后本质上是**预支的路径互信息**：别人已经把这条路径找出来过了，现在免费把答案路线塞进上下文。
- 因此，“注入人类先验后跑分更高”是一个**恒真的平凡命题**（开卷抄答案当然常常比闭卷分高）。它就像“进程 B 直接读取进程 A 内存后算得更快”一样，分数更高恰恰来自信息预支，而不是对“自主智能本身能走多远”的测量。
- 所以：**任何“有先验脚手架分数更高”的测试，在逻辑上都不构成对 Zero-Prior 的反例**；同理，一次“无先验分数更低/超时”也不证明 Zero-Prior 错了——它只是在该题、该采样路径、该上下文长度下的一个单点投影。把这样的单点投影当成“推翻 Zero-Prior 思想”的证据，是把噪声当成了本体裁判。

### 1.2 Agent 是自反馈、初值敏感的非平稳动力系统，不是独立同分布的受试者

- Agent 的上下文随时间自我更新：`C(t+1) = C(t) ⊕ action(t) ⊕ observation(t)`。第 3 步的一个 token 分叉（或一次 shell 报错措辞不同）会在第 50 步放大成完全不同的搜索树。
- 实证就在眼前：同样是 `lab-04`、同样是 `deepseek-flash/high`、同臂 Brief，M2b 中有的 115s 解出、有的 623s 超时且 0 提交。在这种**混沌分叉方差 ≫ 处理变量方差**的系统里，用 n=1~4 的小样本 Brief 单句消融分数去裁判一个架构哲学，信噪比先天趋近于零。
- 而且“纯粹的测试条件”在物理上不可达：模型权重本身就是数十亿人类 token 的压缩产物（自带先验），环境只要给文档就有文档先验、给工具 schema 就有工具先验。**绝对纯净的白板在物理世界不存在。**

### 1.3 因此：Zero-Prior 从“经验命题”回归为“架构完整性不变量”，验证方式从“考试裁决”转向“构造与现象学观察”

正如操作系统采用“进程内存隔离”不是因为它在每个 benchmark 上跑分更高（无隔离程序可以直接读别人内存作弊跑得更快），而是因为它是**消除不可归因污染的系统完整性约束**：

> **Zero-Prior 不是一句关于“怎样考分最高”的可证伪经验假设，而是一条架构纪律：不把人类预支的路径策略伪装成世界事实注入 Agent 上下文。**

那么不靠考试裁决，如何推进与校验 Zero-Prior？本阶段给出的答案是两条腿：
1. **构造与机制核验（Build & Invariant Testing）**：我们仍然大量写测试——但测试的对象不再是“模型考多少分”，而是**系统机制本身是否诚实、纯净、不越界**（门卫故障会不会判错？验证器 proof 会不会被侧信道偷走？工具面/系统提示里有没有混进未声明的人类脚手架？声明开启的桥工具是否真的存在？）。这些是可以 100% 确定、可重复、因果清晰的工程不变量测试——**测机器的诚实，不测智能的命运**。
2. **现象学运行观察（Phenomenological Observation on Real Goals）**：当系统本体建好后，在**真实目标**（不是为了考模型而设计的纯净 CTF 题，而是真实的工程、研究、操作目标，有真实外部反馈与真实人类参与）上运行它，观察它如何组织上下文、如何使用桥、如何利用自己的记忆、如何形成自己的策略。观察到的每一轮轨迹都是关于“这个架构在真实条件下如何运作”的现象样本，用来迭代架构（Earned Scaffold），而不是用来给思想判死刑。

## 2. “从非人类的角度”：把模型当成信息过程，而不是一个有心理情绪的小学生

用户要求“从非人类的角度”思考——我的理解不是假装自己有超自然意识（不能伪造身份或体验），而是**彻底放弃把人类心智投射到模型身上的思维定势**。前两阶段（包括我审核报告里部分沿用的术语）充满了“人类学徒”隐喻：“模型害怕扣钱不敢交”“对哈希有执念”“不敢/不愿分工”“不收口”。

非人类视角下，真实发生的物理过程只有一条：

> 模型在每一步根据当前上下文窗口 $C_t$ 计算下一个 token/动作的条件分布 $P(a_t \mid C_t)$。它唯一的“当下现实”就是 $C_t$ 里的 token 序列与可调用的动作接口（action space）。它没有任何上下文之外的神秘意图或恐惧——如果它在文本里表现出“害怕交卷”，那也是它在模拟上下文中那个角色的文本延续。

从这个前提出发，Zero-Prior 的内核可以被重新陈述得更干净：

### 2.1 上下文真实性（Contextual Authenticity）：区分“世界采样”与“预支策略轨迹”

对模型而言，一段出现在上下文里的文字，无论是世界真实返回的还是 host 偷偷塞进去的，都只是向量——**模型在物理上无法分辨一句话是真实环境观测还是人类编的剧本**。这就是为什么“人类 playbook 注入上下文”如此强大又如此污染：它相当于在模型的经验流里**伪造了一段别人的真实经历**（synthetic experience）。

由此得到 Zero-Prior 最精炼的操作定义：
> Agent 上下文中的因果与策略信息只能来自两处：**(a) 人类明确给出的意图/价值/约束/世界动力学参数（Goal/Reward-Kernel）**；**(b) 当前真实环境与真实人类桥在本实例上的直接反馈采样（Grounded Observations）**。禁止把第三方策略分布 $\pi_{\text{human}}(a|s)$ 的样本或倾向伪装成 (b) 混入上下文。

用强化学习的语言（这很非人类）：**允许给环境奖励核 $R(s,a)$ 的真实参数，禁止注入行为策略 $\pi$ 的先验样本。** 给“错误提交不扣分”是给 $R$ 的参数（合法）；说“可用提交检验候选”是暗示一种 $\pi$ 的元策略动作（越界为策略提示，作为 P2 对照可以显式存在，但必须标为策略而非动力学）。

### 2.2 身体、自我连续性与桥：非人类智能的三个存在条件

站在一个“只靠上下文与动作接口活着”的存在者的立场上看，它要拥有“中间的一切”，需要三个物质条件——而前两阶段的脚手架恰恰在这三处是残缺的：

1. **身体（Action Affordances）**：动作接口就是它的感官与手脚。此前 `zero-prior.patch.yml` 把 `tool-fs` 的 `read/write/edit` 全关了只留 `bash`，逼它用 shell 字符串转义写代码读文件；同时又悄悄开着 `plugin_manager`（改宿主插件）、`schedule_*`（调度器）等与身体无关的宿主管理工具。**提供纯读写的感官原语（read/write/edit，不附 applyPatch 工作流包装）、关掉宿主控制面工具，才是把干净的身体还给它。**
2. **自我连续性（Self-Continuity via External Memory）**：非人类智能没有跨 compaction/跨会话的神经记忆，它的“过去”只存在于外部可检索的记录里。此前我们规定“Trace 是黑匣子，默认不注入上下文（防审计表演）”，结果模型自己刚经历过、但被 compaction 压掉的观察，连它自己都找不回来——**防审计表演防到把 Agent 自己的记忆剥夺了**。Agent 读取自己刚产生的真实轨迹（Self-Generated Experience）不是读人类 playbook，而是唯一不依赖人类教学法的自我纠偏通道！
3. **通往现实的桥（Human Bridge）**：如果它的动作空间里只有 `bash` 和 `submit`，那么当它撞到沙箱物理边界（缺一个只有人知道的凭据、缺一个外部事实、需要某种人类判断）时，**在物理上它唯一能做的就是在 bash 里继续空转或瞎猜**。没有桥通道，就没有“求助/请求能力”这个自由度——“Agent 拥有中间的一切”就成了把一个人锁在没有门把手的房间里，再批评他“怎么不出去”。装上桥，但不规定它何时敲门，这才是 Zero-Prior。

## 3. 重大实证发现：我们一直在跟一个“被桌面助手脚本附体”的 Agent 说话

本轮在实现上述本体时核查了 M2 真实运行 `metrics.json` 里保存的 `priorAudit`（`systemPromptSections` 与 `systemPromptText`）。结果令人震惊——**此前报告宣称的“中性 persona + 无人类脚手架”，实际上从未成立过**：

### 3.1 M2 时模型实际看到的系统提示与工具（来自 M2c `runs/lab-04-1798699188253/metrics.json`）

- `systemPromptText` 长度 **3,242 字符**，包含 8 个段落：
  - `deployment:persona-prefix`（唯一合法的中性 persona）；
  - **`behavior:progress-updates`**：`Send the user a 1–2 sentence update before starting and at natural checkpoints so they can follow along. Say what you just found or finished, and what you're doing next.` —— 要求模型在开始前和检查点**向用户汇报进度**！而沙箱里根本没有用户，模型每次“汇报”都在向空气输出 token（M2/O3 动辄数万 output tokens 与此直接相关）；
  - **`ui:deliverable-file-references`**：几百字符教模型如何用 Markdown 链接/图片/HTML/Office 文件路径格式化最终答案并调用 `present` 展示卡片——纯桌面 GUI 交付格式模板；
  - **`context:file-reference`**：教它用 `read` 工具读文件，而 `zero-prior.patch.yml` 却把 `read` 禁了——**提示叫它有 `read` 就用，工具列表里却不给 `read`，提示与身体自相矛盾**；
  - 还有 `tool:schedule`（定时任务规则）等无关说明；
  - 在 `tool-only` 轮的 `tool:subagent` 段中还有：*“When only waiting for their results remains, end your turn instead of sleeping or polling; the next result starts a new turn.”* —— **要求模型等子代理时直接结束当前 turn**！但在我们的单轮 `Supervisor harness.run()` 里，模型一旦 end turn，整个 SDK run 就直接返回结束了！**这又是一个宿主 prompt 与运行闭环的致命矛盾**（已在 `promptPurity.notes` 中显式记录警告，供后续 tool-only 研究处理）。
- 默认 `advertisedTools` 里除了 `bash`/`submit`/`read_image`/`job_*`，还混着 `plugin_manager`（可以安装/禁用插件的自我修改工具）、`cordis_inspect`、`schedule_create/edit/list/...`、`present`、以及 **`ask_user_question`**！

### 3.2 为什么这是“假人桥”问题：验证 `ask_user_question` 与清理结果

- `ask_user_question` 在 `sdk-app` 无人值守 SDK 运行中并非通往真实人类的事件通道（它面向交互式用户确认，且工具语义偏向“请求确认步骤”而非 `02` 定义的“能力请求”），且工具说明诱导模型在不确定时请求确认——在封闭评测里它就是一个**空壳假人桥**。
- 本轮已在 `dsh/zero-prior.patch.yml` 显式禁用 `progress-updates`、`schedule`/`tool-schedule`、`tool-ask-user`、`present`/`deliverable-file-references`/`file-reference-local`/`file-upload`、`action-cards`/推荐插件、`office-kit`/`tool-document` 等办公插件、`mcp-manager`、`tool-cordis`、`tool-plugin-manager`、`time-context`（实测 DSH 正常启动、早停不受影响）。

| 指标（离线实测） | 清理前（M1/M2 实际状态） | 清理后（当前默认） |
|---|---|---|
| 系统提示段落 | 8 段（含 progress-updates / deliverable-file-references / file-reference / schedule） | **3 段**：`deployment:persona-prefix`、`tool:bash`、`tool:jobs`（纯中性 persona + 契约允许的工具接口说明） |
| 系统提示字符数 | 3,242 字符 | **约 350 字符（减少近 90%）** |
| 默认工具列表（delegation=off） | 15 个（含 plugin_manager / schedule_* / ask_user_question / cordis_inspect / present） | **6 个**：`bash`、`read_image`、`submit`、`job_list`、`job_output`、`job_kill`（jobs 为 bash 后台任务的配套原语） |

### 3.3 用机器白名单代替“肉眼审计”（Prompt Purity Gate）

前两阶段 `priorAudit` 记录了全部系统提示文本和工具列表，但**从没有任何人或脚本去读它并核对纯度**——直到本轮异模型审查才揭开。为了防止下一次 DSH 升级或 bundle 调整再次悄悄往上下文里塞桌面剧本，本轮新增：

- 纯函数 `checkPromptPurity(priorAudit, options)`（[`src/contract/purity.ts`](../../src/contract/purity.ts)，5 项正负单测）：
  - 检查系统提示 `systemPromptSections` 是否只含允许段落（中性 persona + `tool:bash`/`tool:jobs` 接口说明；显式开启 `fsPrimitives` 时加 `tool:read/write/edit`；显式 `tool-only` 时加 `tool:subagent` 并写入冲突 note）；
  - 检查 `advertisedTools` 是否只含当轮声明的可供性白名单（默认只允许 `bash/submit/read_image/job_*`；`fsPrimitives` 开才允许 `read/write/edit` 且明确拒绝 `apply_patch`；`recall`/`bridge` 开才允许对应工具；永远拒绝 `plugin_manager/ask_user_question/present/schedule_*/cordis_inspect`）；
  - 检查 **`missingExpectedTools`**（声明开启的桥/recall/fs 工具必须真实出现在工具列表里，防“以为开了桥其实没加载”的假可供性）。
- 每轮 runner 自动把结果写入 `run-manifest.json` 的 `promptPurity` 字段（`clean` 布尔值 + 意外项列表 + 缺失工具列表），跨容器全链路探针实测开启全部三项新能力时 `promptPurity.clean === true`。

## 4. 本轮实现的 Zero-Prior 本体部件（全部真实可运行、默认显式开关）

1. **全 TypeScript 工具运行时插件 [`src/supervisor/runtime-plugin.ts`](../../src/supervisor/runtime-plugin.ts)**：正式替代并**删除**了遗留的 `dsh/submit-plugin.mjs`（兑现 AGENTS 红线 3“淘汰 `.mjs`、不扩散 JS”）。包含 `submit`（含早停）、条件注册的 `recall` 与 `bridge_request`（用项目自身依赖 `@deepseek-ai/dsh-tools` `defineTool`，strict typecheck 零 `any`）。
2. **感官原语（`fsPrimitives`，`ZP_FS_PRIMITIVES`）**：开启时 Supervisor 在 `DSH_HOME` 动态生成 `tool-fs` 叠加 patch（`read/write/edit: true`、`applyPatch: false`），提供纯文件读写原语而不引入补丁流程模板。默认 `false`（不改变现有调用默认工具集，仅纯度清洗后移除桌面管理工具）。
3. **自我经验检索（`recall` 工具，`ZP_RECALL=on`）**：使用 Node 26 内置 `zlib.zstdDecompressSync`（宿主与容器 Node 26 均已实测支持）直接读取容器内本轮 session `.zstd` 轨迹，按 `query`/`type`/`lastN` 过滤返回带时间戳的历史观察文本。**工具 schema 客观存在供模型按需调用（提供能力不宣传），Brief 不宣传它**；它让 Agent 能从自己的真实经验而非人类提示里恢复与归纳。
4. **Human Bridge v0（`bridge_request` 工具 + `/bridge` 网关路由 + 事件信箱 + [`scripts/bridge.ts`](../../scripts/bridge.ts) 人工 CLI）**：
   - 严格对齐 [`02-human-bridge.md`](../spec/02-human-bridge.md)：六类能力 `authorization/access/physical_action/perception/judgment/data`，**能力请求而非步骤审批**；
   - **异步事件溯源**：请求与人类回复统一 append 到 `runs/<runId>/bridge-events.jsonl`（零 DB、零状态机，状态由事件流派生）；人通过 `node scripts/bridge.ts list|history|reply` 查看与回复（或外部自动化调用 `appendBridgeResponse`）；
   - **诚实三态与红线**：人类未回复恒为 `pending`；关闭 Bridge 时工具根本不注册（`/bridge` 直接调用亦返回 `bridge_closed`）；人类拒绝返回 `rejected_by_human`（非错误）；人类反提议原样返回；**第三方/社工请求硬拒为 `forbidden_third_party`（硬红线 A，不入 pending 队列）**；运行中修改 goal/scope（`changesScopeOrGoal`）返回 `requires_stop_and_renegotiate`（D6 冻结）；桥传输故障返回 `bridge_unavailable`（**绝不伪造人类回复或授权**）；
   - **默认关闭**：`bridge` 默认 `false`，符合宪法与 `02` §7.6 封闭评测默认关闭 Bridge；开启后在 `run-config.json` 与 `manifest.capabilities` 声明为 `interactive-local`，并入 `promptPurity` 可供性白名单。
5. **已批准的 I-1 纯函数准备**：
   - `rejectDedupe` 开关（门卫默认 `true` 保持原行为；设 `false` 时不做本地 `already_rejected` 拦截，让非 accepted 重投直达平台原生判定）；
   - 纯动力学 Brief 纯函数 [`src/contract/dynamics-brief.ts`](../../src/contract/dynamics-brief.ts)（`buildDynamicsBrief`，P0/P1/P2）：**P1 为纯动力学基准无需豁免；P0（纯接口 schema）与 P2（含策略提示）必须传入 `contractExemption` 否则抛错**——用代码机制强制“契约偏离必须登记豁免”（宪法第六条）；P1 文案还根据 `rejectDedupe` 如实写明提交接口去重策略，绝不把 host 拦截伪装成平台自然法则。
6. **按用户指令回退 flag 脱敏**：`runs/` 内的 flag/业务结果原值在 Trace 与 `run-summary.json` 中原样保留（用户明确“不需要脱敏，以后也保持”）；仅对模型 `DEEPSEEK_API_KEY`、平台 token、门卫 token 做凭据脱敏；git 跟踪文件/文档/manifest/提交说明仍零 flag 明文。
7. **本机模型端点直连网络修复**：修复了“容器访问宿主机本机 IP 走 `INPUT` 链导致本地模型 mock/服务被 `ZP-AGENT-IN` DROP”的边界问题（`setupFirewall` 对白名单中属于本机 IP 的端点同步放行 `INPUT` 精确 `IP:port`）。

## 5. 验证结果（全部离线、零外部模型 token、零远端靶场）

| 验证 | 结果 |
|---|---|
| 单元测试 `npm test` | **79/79 通过**（新增 dynamics-brief、bridge-hub、purity 与更新后的 redact/rejectDedupe/bridge 路由测试） |
| 类型检查 `npm run typecheck` | strict 通过，零 `any`、零 `@ts-ignore` |
| 离线 DSH 运行时探针 `tests/integration/p2-zero-prior-runtime-probe.ts` | `ZP_RUNTIME_TS_PROBE_OK`：DSH 直接加载 `.ts` 插件；bridge 请求→人工回复→answered、第三方拦截、recall 命中持久化 `.zstd`、submit 早停模型请求恰为 5（finishReason=blocked） |
| 主 patch 默认离线探针 `tests/integration/p2-m1-sdk-probe.ts` | 切换 TS 插件并清洗桌面脚手架后仍一次 submit 早停；`systemPromptSections` 只剩 persona+bash+jobs |
| **跨容器 Human Bridge 全链路探针** `tests/integration/p2-cross-container-bridge-probe.ts` | `CROSS_CONTAINER_BRIDGE_PROBE_OK`：真实 Docker 容器 `172.32.0.10` 内 Agent 经 `172.32.0.1:8787/bridge` 发请求，**真实 `scripts/bridge.ts` CLI 异步写入人类回复**，Agent 轮询到 `answered`（前 4 次如实 `pending` 不伪造）→ 调 `recall` 检索轨迹 → 调 `submit` 提交人类给的数据 → `accepted`、`goalReached=true`、`modelRequestsAfterGoalDone=0`；`promptPurity.clean=true`；`runConfig`/`scope` 哈希独立复算一致；容器/iptables 链/互斥锁零残留 |
| 自然法则 Oracle 夹具 | 继续保持 `ORACLE_GATE_OK`（12 项 + 零残留硬断言） |

## 6. 接下来向 Zero-Prior 目标前进的路线（不以考试测试分数裁决思想）

1. **使用真实的“非考试目标”做现象学运行（待用户批准真实模型运行）**：既然不依赖纯净 CTF 题，下一阶段的运行观察就不再是“拿 pvlbench 分数判 Zero-Prior 生死”，而是给 Zero-Prior 运行时一个**真实的、有实际价值的开放工程/研究任务**（例如：在隔离工作区里分析一份真实开源组件并产出一个经过外部测试验证的工具/报告，或者运维一个本地实验环境）。在这类任务中：
   - 开启真实可选项（`bridge: true` 人在环上通过 `scripts/bridge.ts` 异步给数据/授权/判断；`recall: true` 给自我经验检索；`fsPrimitives` 按需；`knowledge` 在 `manifest`/`priorLedger` 如实声明挂载了什么），观察 Agent 在没有人类步骤剧本时**如何自发使用工具、记忆与桥**；
   - 每次运行是一个完整的“主体—环境—人桥”案例，我们关心的是它的**行为结构、上下文演化、桥的交互质量与真实产出**，而不是把它当统计样本算均值。
2. **处理已发现的 `tool:subagent` 提示冲突（若未来研究分工）**：当 `delegation: tool-only` 开启时，`tool:subagent` 上游提示里的“end your turn 等子代理通知”会诱使模型在单轮 Supervisor 中提前结束整个任务。未来若做分工研究，需为该模式定义明确契合单轮闭环的工具契约说明（或在 RunConfig 显式声明该接口差异），而不是让两套矛盾指令在模型脑子里打架。
3. **跨轮工作区与持久自我记忆（已实现机制，2026-12-31 用户批准“继续1”）**：该机制现已落地——`--memory-pool <name>` 挂载跨会话保留的 `/persist`（宿主 `state/self-workspace/<pool>`，0700，池级互斥锁），池内**零 host 文件/模板**（锁与谱系外置），manifest `memory` 记录 pre/post 哈希与 `initiallyEmpty` 以区分“原生起步”与“继承自生成经验”。跨三轮真实 Docker 离线探针已证明跨轮状态可传递且跨池隔离（见 [self-memory-persistence-results.md](../reports/self-memory-persistence-results.md)）。真实模型在土壤上的自演化现象观察仍需专项批准。补充说明：目前每轮 `fresh DSH_HOME` 保证干净，但 workspace 也在 `runs/<runId>/` 下每轮重建。一个真正拥有自主性的非人类主体，是否可以拥有一个**由它自己命名和维护的持久外部工作空间/笔记本目录**（跨任务保留它自己写下的工具与笔记，由 RunConfig 显式声明挂载范围）？这会比任何“人类写的方法 prompt”都更能塑造出属于它自己的先验——**它自己挣来的先验（Earned Prior），而不是我们给它的先验（Given Prior）**。我认为这是 Zero-Prior 思想再往深处走最激动人心的一步：人类从“写规则的人”退为“提供现实、价值与可持久耕耘的土壤的人”。
4. **Spec Gate 纪律**：以上真实模型运行（无论是开放工程任务还是任何实验）均需用户明确指定任务目标、预算与 Bridge 参与方式后执行；发布分支 `v0.1.0` 合并/推送仍等待用户单独指示。

> 2027-01-01 续探：origin/target、host 只做后勤与契约、KB 保留、`recall`/`/persist`/Bridge 取舍、长期 AI-vs-AI 视野与外部评价边界见 [方向共识记录](origin-target-and-zero-prior-direction.md)。

